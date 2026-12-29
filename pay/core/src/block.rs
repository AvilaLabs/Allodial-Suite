//! Whole blocks, and the proof that a transaction is in one.

use crate::chain::{Chain, Header};
use crate::net::NET;
use crate::tx::{bytes, put_bytes, size, twice, Hash, Tx};
use suite_core::wire::Reader;

/// The most a block can have, with the signatures.
pub const BLOCK_MOST: usize = 4_000_000;
/// A tree with so many levels has room for more transactions than fit into a block.
const DEEP: usize = 17;

pub struct Block {
    pub header: Header,
    pub txs: Vec<Tx>,
}

fn pair(a: &Hash, b: &Hash) -> Hash {
    let mut both = [0; 64];
    both[..32].copy_from_slice(a);
    both[32..].copy_from_slice(b);
    twice(&both)
}

impl Block {
    /// Reads a block, and checks that its transactions are the ones that its header names.
    pub fn read(b: &[u8]) -> Option<Block> {
        if b.len() > BLOCK_MOST {
            return None;
        }
        let mut r = Reader(b);
        let header = Header(r.array()?);
        let n = size(&mut r)?;
        let mut txs = Vec::with_capacity(n.min(10_000));
        for _ in 0..n {
            txs.push(Tx::take(&mut r)?);
        }
        if !r.is_empty() || !txs.first()?.is_coinbase() || txs[1..].iter().any(Tx::is_coinbase) {
            return None;
        }
        // Two equal ones side by side would give the same root as a block without the second (CVE-2012-2459).
        let mut row: Vec<Hash> = txs.iter().map(Tx::id).collect();
        while row.len() > 1 {
            if row.as_chunks::<2>().0.iter().any(|[a, b]| a == b) {
                return None;
            }
            row = row.chunks(2).map(|c| pair(&c[0], c.last().expect("one or two"))).collect();
        }
        (row[0] == header.root()).then_some(Block { header, txs })
    }

    pub fn write(&self) -> Vec<u8> {
        let mut w = self.header.0.to_vec();
        crate::tx::put_size(&mut w, self.txs.len());
        self.txs.iter().for_each(|t| w.extend(t.write()));
        w
    }

    /// The average that was paid in this block for 1000 units of size, in satoshis. None if it is nearly empty, since that says nothing.
    pub fn rate(&self, height: u32) -> Option<u64> {
        let size: u64 = self.txs[1..].iter().map(Tx::weight).sum::<u64>() / 4;
        let fees = self.txs[0].total().saturating_sub(new_coins(height));
        (size >= 1000).then(|| fees.saturating_mul(1000) / size)
    }

    pub fn proof(&self, at: usize) -> Proof {
        Proof {
            block: self.header.id(),
            at: at as u32,
            tx: self.txs[at].bare(),
            way: way(&self.txs, at),
            first: self.txs[0].bare(),
            first_way: way(&self.txs, 0),
        }
    }
}

/// The root of a tree over these.
pub fn root(txs: &[Tx]) -> Hash {
    let mut row: Vec<Hash> = txs.iter().map(Tx::id).collect();
    while row.len() > 1 {
        row = row.chunks(2).map(|c| pair(&c[0], c.last().expect("one or two"))).collect();
    }
    row[0]
}

fn way(txs: &[Tx], mut at: usize) -> Vec<Hash> {
    let (mut row, mut out): (Vec<Hash>, _) = (txs.iter().map(Tx::id).collect(), vec![]);
    while row.len() > 1 {
        out.push(*row.get(at ^ 1).unwrap_or(&row[at]));
        row = row.chunks(2).map(|c| pair(&c[0], c.last().expect("one or two"))).collect();
        at /= 2;
    }
    out
}

pub fn new_coins(height: u32) -> u64 {
    50_0000_0000u64.checked_shr(height / NET.halving).unwrap_or(0)
}

/// Shows that a transaction is in a block. The first transaction of the block goes along, since it shows how deep the tree is. Without that somebody
/// could pass off a transaction of 64 bytes as two hashes, and hang one under it that isn't there.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Proof {
    pub block: Hash,
    pub at: u32,
    pub tx: Vec<u8>,
    way: Vec<Hash>,
    first: Vec<u8>,
    first_way: Vec<Hash>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Shown {
    /// It is in this block, which is at this height. Whether the block is in the best chain is another question.
    In(u32),
    /// This phone doesn't know the block yet.
    NotYet,
    Wrong,
}

impl Proof {
    fn leads(leaf: Hash, mut at: u32, way: &[Hash]) -> Option<Hash> {
        let mut h = leaf;
        for w in way {
            h = if at & 1 == 1 { pair(w, &h) } else { pair(&h, w) };
            at >>= 1;
        }
        (at == 0).then_some(h)
    }

    /// The transaction, without its signatures.
    pub fn tx(&self) -> Option<Tx> {
        Tx::read(&self.tx)
    }

    pub fn check(&self, chain: &Chain) -> Shown {
        let Some((height, root)) = chain.place(&self.block) else { return Shown::NotYet };
        let sound = |b: &[u8]| b.len() != 64 && Tx::read(b).is_some_and(|t| t.bare() == b);
        let first = Tx::read(&self.first).is_some_and(|t| t.is_coinbase());
        let good = first
            && sound(&self.first)
            && sound(&self.tx)
            && self.way.len() == self.first_way.len()
            && Proof::leads(twice(&self.tx), self.at, &self.way) == Some(root)
            && Proof::leads(twice(&self.first), 0, &self.first_way) == Some(root);
        if good {
            Shown::In(height)
        } else {
            Shown::Wrong
        }
    }

    pub fn write(&self, w: &mut Vec<u8>) {
        w.extend(self.block);
        w.extend(self.at.to_le_bytes());
        for (tx, way) in [(&self.tx, &self.way), (&self.first, &self.first_way)] {
            put_bytes(w, tx);
            w.push(way.len() as u8);
            way.iter().for_each(|h| w.extend(h));
        }
    }

    pub fn read(r: &mut Reader) -> Option<Proof> {
        let (block, at) = (r.array()?, u32::from_le_bytes(r.array()?));
        let one = |r: &mut Reader| {
            let tx = bytes(r)?;
            let n = usize::from(r.byte()?);
            if n > DEEP {
                return None;
            }
            Some((tx, (0..n).map(|_| r.array()).collect::<Option<Vec<Hash>>>()?))
        };
        let ((tx, way), (first, first_way)) = (one(r)?, one(r)?);
        Some(Proof { block, at, tx, way, first, first_way })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chain::tests::mine;
    use crate::tx::{In, Out, Point};

    pub fn coinbase(height: u32, value: u64) -> Tx {
        let from = Point { tx: [0; 32], n: u32::MAX };
        let script = [&[4], &height.to_le_bytes()[..]].concat();
        let ins = vec![In { from, script, sequence: u32::MAX, witness: vec![vec![0; 32]] }];
        Tx { version: 2, ins, outs: vec![Out { value, script: vec![0x51] }], lock: 0 }
    }

    fn some(n: u8) -> Tx {
        let i = In { from: Point { tx: [n; 32], n: 0 }, script: vec![], sequence: 0, witness: vec![vec![n; 64]] };
        Tx {
            version: 2,
            ins: vec![i],
            outs: vec![Out { value: 9, script: crate::address::taproot(&[n; 32]) }],
            lock: 0,
        }
    }

    fn block(on: &Header, txs: Vec<Tx>) -> Block {
        Block { header: mine(on, NET.easiest, on.time() + 600, root(&txs)), txs }
    }

    #[test]
    fn a_proof_for_every_place() {
        let mut chain = Chain::default();
        let mut on = Header(NET.start.1);
        for n in 1..=17u8 {
            let txs: Vec<Tx> = [coinbase(n.into(), 50)].into_iter().chain((1..n).map(some)).collect();
            let b = block(&on, txs);
            let early = b.proof(0).check(&chain);
            assert_eq!(early, Shown::NotYet);
            chain.add(b.header, u64::MAX / 2).unwrap();
            on = b.header;
            let again = Block::read(&b.write()).unwrap();
            assert_eq!(again.txs, b.txs);
            for at in 0..usize::from(n) {
                let p = b.proof(at);
                assert_eq!(p.check(&chain), Shown::In(n.into()), "{n} {at}");
                let mut w = vec![];
                p.write(&mut w);
                assert_eq!(Proof::read(&mut Reader(&w)), Some(p.clone()));
                // Every byte counts, or it can't be read.
                for i in (0..w.len()).step_by(7) {
                    let mut bad = w.clone();
                    bad[i] ^= 1;
                    let mut r = Reader(&bad);
                    let good = Proof::read(&mut r)
                        .filter(|_| r.is_empty())
                        .is_some_and(|q| matches!(q.check(&chain), Shown::In(_)));
                    // Only a last one without a neighbor may say something else about its place.
                    assert!(!good, "{n} {at} {i}");
                }
            }
        }
    }

    /// A transaction that looks like two hashes, the second of which is the name of an invented one.
    #[test]
    fn nothing_hangs_under_a_transaction_of_64_bytes() {
        let fake = some(9);
        let mut small = vec![2, 0, 0, 0, 1];
        small.extend([5; 27]);
        small.extend(&fake.id()[..]);
        assert_eq!(small.len(), 64);
        let first = coinbase(1, 50);
        // The tree of a block with the first one and the small one, as if a miner had taken it.
        let top = pair(&first.id(), &twice(&small));
        let header = mine(&Header(NET.start.1), NET.easiest, 1_300_000_000, top);
        let mut chain = Chain::default();
        chain.add(header, u64::MAX / 2).unwrap();
        let left: Hash = small[..32].try_into().unwrap();
        let mut p = Proof {
            block: header.id(),
            at: 3,
            tx: fake.bare(),
            way: vec![left, first.id()],
            first: first.bare(),
            first_way: vec![twice(&small)],
        };
        assert_eq!(Proof::leads(fake.id(), 3, &p.way), Some(top), "the hashes are right");
        assert_eq!(p.check(&chain), Shown::Wrong, "and the first one shows that the tree isn't that deep");
        p.first_way = vec![[0; 32], twice(&small)];
        assert_eq!(p.check(&chain), Shown::Wrong);
    }

    #[test]
    fn a_block_with_something_twice() {
        let on = Header(NET.start.1);
        let b = block(&on, vec![coinbase(1, 50), some(1), some(2)]);
        assert!(Block::read(&b.write()).is_some());
        // The same root as before.
        let more = Block { header: b.header, txs: vec![b.txs[0].clone(), some(1), some(2), some(2)] };
        assert_eq!(root(&more.txs), root(&b.txs));
        assert!(Block::read(&more.write()).is_none());
        let other = Block { header: b.header, txs: vec![b.txs[0].clone(), some(1)] };
        assert!(Block::read(&other.write()).is_none());
        assert!(Block::read(&b.write()[..200]).is_none());
    }

    #[test]
    fn what_was_paid_in_a_block() {
        assert_eq!(
            (new_coins(0), new_coins(149), new_coins(150), new_coins(9600)),
            (50_0000_0000, 50_0000_0000, 25_0000_0000, 0)
        );
        let txs: Vec<Tx> = (0..20).map(|n| if n == 0 { coinbase(1, 50_0000_0000 + 20_000) } else { some(n) }).collect();
        let size: u64 = txs[1..].iter().map(Tx::weight).sum::<u64>() / 4;
        let b = block(&Header(NET.start.1), txs);
        assert_eq!(b.rate(1), Some(20_000_000 / size));
        assert_eq!(block(&b.header, vec![coinbase(2, 50_0000_0000)]).rate(2), None);
    }
}
