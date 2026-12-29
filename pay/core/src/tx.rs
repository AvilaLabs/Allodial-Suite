//! Transactions: reading, writing, their names, their size, and the hash that a taproot signature signs (BIP341).
//! Reading never panics, whatever it is given, and takes only what would be written again in the same way.

use crate::net::ALL_COINS;
use suite_core::crypto::{sha256, th};
use suite_core::wire::Reader;

pub type Hash = [u8; 32];

/// Bitcoin's hash for blocks and transactions.
pub fn twice(b: &[u8]) -> Hash {
    sha256(&sha256(b))
}

/// One coin: which transaction made it, and which of its outputs it is.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Hash)]
pub struct Point {
    pub tx: Hash,
    pub n: u32,
}

#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Out {
    pub value: u64,
    pub script: Vec<u8>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct In {
    pub from: Point,
    pub script: Vec<u8>,
    pub sequence: u32,
    pub witness: Vec<Vec<u8>>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Tx {
    pub version: u32,
    pub ins: Vec<In>,
    pub outs: Vec<Out>,
    pub lock: u32,
}

/// Bitcoin's way to write a length.
pub(crate) fn put_size(w: &mut Vec<u8>, n: usize) {
    match n {
        0..=0xfc => w.push(n as u8),
        0xfd..=0xffff => {
            w.push(0xfd);
            w.extend((n as u16).to_le_bytes());
        }
        _ => {
            w.push(0xfe);
            w.extend((n as u32).to_le_bytes());
        }
    }
}

/// Only the shortest way to write a length is taken, as Bitcoin does.
pub(crate) fn size(r: &mut Reader) -> Option<usize> {
    let (n, least) = match r.byte()? {
        0xfd => (u64::from(u16::from_le_bytes(r.array()?)), 0xfd),
        0xfe => (u64::from(u32::from_le_bytes(r.array()?)), 0x1_0000),
        0xff => (u64::from_le_bytes(r.array()?), 0x1_0000_0000),
        n => (n.into(), 0),
    };
    // Nothing that comes in is as large as this.
    (n >= least && n <= 32 << 20).then_some(n as usize)
}

pub(crate) fn put_bytes(w: &mut Vec<u8>, b: &[u8]) {
    put_size(w, b.len());
    w.extend(b);
}

pub(crate) fn bytes(r: &mut Reader) -> Option<Vec<u8>> {
    let n = size(r)?;
    Some(r.raw(n)?.to_vec())
}

/// Reads as many things as were announced, without believing the number before they are there.
fn many<T>(r: &mut Reader, f: impl Fn(&mut Reader) -> Option<T>) -> Option<Vec<T>> {
    let n = size(r)?;
    let mut out = Vec::with_capacity(n.min(1024));
    for _ in 0..n {
        out.push(f(r)?);
    }
    Some(out)
}

impl Out {
    fn read(r: &mut Reader) -> Option<Out> {
        Some(Out { value: u64::from_le_bytes(r.array()?), script: bytes(r)? })
    }

    pub(crate) fn write(&self, w: &mut Vec<u8>) {
        w.extend(self.value.to_le_bytes());
        put_bytes(w, &self.script);
    }
}

impl Point {
    fn write(&self, w: &mut Vec<u8>) {
        w.extend(self.tx);
        w.extend(self.n.to_le_bytes());
    }

    fn read(r: &mut Reader) -> Option<Point> {
        Some(Point { tx: r.array()?, n: u32::from_le_bytes(r.array()?) })
    }

    fn is_nothing(&self) -> bool {
        self.tx == [0; 32] && self.n == u32::MAX
    }
}

impl Tx {
    /// Reads one and leaves what comes after it.
    pub(crate) fn take(r: &mut Reader) -> Option<Tx> {
        let version = u32::from_le_bytes(r.array()?);
        let input = |r: &mut Reader| {
            let (from, script) = (Point::read(r)?, bytes(r)?);
            Some(In { from, script, sequence: u32::from_le_bytes(r.array()?), witness: vec![] })
        };
        let mut ins = many(r, input)?;
        let segwit = ins.is_empty();
        if segwit {
            // What looked like an empty list was the mark of BIP144.
            if r.byte()? != 1 {
                return None;
            }
            ins = many(r, input)?;
        }
        let outs = many(r, Out::read)?;
        if segwit {
            for i in &mut ins {
                i.witness = many(r, bytes)?;
            }
            if ins.iter().all(|i| i.witness.is_empty()) {
                return None;
            }
        }
        let tx = Tx { version, ins, outs, lock: u32::from_le_bytes(r.array()?) };
        tx.is_sound().then_some(tx)
    }

    pub fn read(b: &[u8]) -> Option<Tx> {
        let mut r = Reader(b);
        Tx::take(&mut r).filter(|_| r.is_empty())
    }

    /// What every transaction has to be, whatever chain it is on.
    fn is_sound(&self) -> bool {
        let mut sum = 0u64;
        let amounts = self.outs.iter().all(|o| {
            sum = sum.saturating_add(o.value);
            o.value <= ALL_COINS && sum <= ALL_COINS
        });
        let mut from: Vec<Point> = self.ins.iter().map(|i| i.from).collect();
        from.sort_unstable();
        let twice = from.windows(2).any(|w| w[0] == w[1]);
        let coinbase = self.is_coinbase();
        !self.ins.is_empty()
            && !self.outs.is_empty()
            && amounts
            && !twice
            && (coinbase || self.ins.iter().all(|i| !i.from.is_nothing()))
    }

    pub fn is_coinbase(&self) -> bool {
        self.ins.len() == 1 && self.ins[0].from.is_nothing()
    }

    fn put(&self, segwit: bool) -> Vec<u8> {
        let mut w = self.version.to_le_bytes().to_vec();
        if segwit {
            w.extend([0, 1]);
        }
        put_size(&mut w, self.ins.len());
        for i in &self.ins {
            i.from.write(&mut w);
            put_bytes(&mut w, &i.script);
            w.extend(i.sequence.to_le_bytes());
        }
        put_size(&mut w, self.outs.len());
        self.outs.iter().for_each(|o| o.write(&mut w));
        if segwit {
            for i in &self.ins {
                put_size(&mut w, i.witness.len());
                i.witness.iter().for_each(|b| put_bytes(&mut w, b));
            }
        }
        w.extend(self.lock.to_le_bytes());
        w
    }

    pub fn write(&self) -> Vec<u8> {
        self.put(self.ins.iter().any(|i| !i.witness.is_empty()))
    }

    /// Without the signatures. The name comes from this.
    pub fn bare(&self) -> Vec<u8> {
        self.put(false)
    }

    pub fn id(&self) -> Hash {
        twice(&self.bare())
    }

    /// The name with the signatures in it (BIP141).
    pub fn full_id(&self) -> Hash {
        twice(&self.write())
    }

    /// Four for each byte, and one for each byte of the signatures.
    pub fn weight(&self) -> u64 {
        (3 * self.bare().len() + self.write().len()) as u64
    }

    pub fn total(&self) -> u64 {
        self.outs.iter().map(|o| o.value).sum()
    }
}

/// How a name is shown everywhere: backwards.
pub fn shown(h: &Hash) -> String {
    h.iter().rev().map(|b| format!("{b:02x}")).collect()
}

/// What the signature for one coin signs, when it is spent with the key alone. `coins` are all the coins that are spent, in order.
/// The program itself only signs with `how` 0, which covers everything. None if there is no such thing.
pub fn sighash(tx: &Tx, coins: &[Out], at: usize, how: u8) -> Option<Hash> {
    let (input, anybody) = (tx.ins.get(at)?, how & 0x80 != 0);
    if coins.len() != tx.ins.len() || !matches!(how, 0 | 1 | 2 | 3 | 0x81 | 0x82 | 0x83) {
        return None;
    }
    let of = |f: &dyn Fn(&mut Vec<u8>)| {
        let mut w = vec![];
        f(&mut w);
        sha256(&w)
    };
    let mut m = vec![0, how];
    m.extend(tx.version.to_le_bytes());
    m.extend(tx.lock.to_le_bytes());
    if !anybody {
        m.extend(of(&|w| tx.ins.iter().for_each(|i| i.from.write(w))));
        m.extend(of(&|w| coins.iter().for_each(|c| w.extend(c.value.to_le_bytes()))));
        m.extend(of(&|w| coins.iter().for_each(|c| put_bytes(w, &c.script))));
        m.extend(of(&|w| tx.ins.iter().for_each(|i| w.extend(i.sequence.to_le_bytes()))));
    }
    if how & 3 < 2 {
        m.extend(of(&|w| tx.outs.iter().for_each(|o| o.write(w))));
    }
    // Spent with the key, and nothing added.
    m.push(0);
    if anybody {
        input.from.write(&mut m);
        coins[at].write(&mut m);
        m.extend(input.sequence.to_le_bytes());
    } else {
        m.extend((at as u32).to_le_bytes());
    }
    if how & 3 == 3 {
        let o = tx.outs.get(at)?;
        m.extend(of(&|w| o.write(w)));
    }
    Some(th("TapSighash", &[&m]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::unhex;

    fn one() -> Tx {
        let from = Point { tx: [7; 32], n: 1 };
        let i = In { from, script: vec![], sequence: 0xffff_fffd, witness: vec![vec![1; 64]] };
        let o = Out { value: 5000, script: crate::address::taproot(&[3; 32]) };
        Tx { version: 2, ins: vec![i], outs: vec![o.clone(), o], lock: 9 }
    }

    #[test]
    fn sizes_are_those_of_the_document() {
        let mut t = one();
        assert_eq!(t.weight(), 616, "154 units of size");
        t.ins.push(In { from: Point { tx: [8; 32], n: 0 }, ..t.ins[0].clone() });
        assert_eq!(t.weight(), 616 + 230, "and 57.5 more");
    }

    #[test]
    fn only_one_way_to_write_it() {
        let t = one();
        let b = t.write();
        assert_eq!(Tx::read(&b), Some(t.clone()));
        assert_eq!(Tx::read(&t.bare()).unwrap().id(), t.id());
        assert_ne!(t.id(), t.full_id());
        for n in 0..b.len() {
            assert_eq!(Tx::read(&b[..n]), None);
        }
        assert_eq!(Tx::read(&[&b[..], &[0]].concat()), None, "something after it");
        // A length that is written longer than it has to be.
        let mut long = b[..6].to_vec();
        long.extend([0xfd, 1, 0]);
        long.extend(&b[7..]);
        assert_eq!(Tx::read(&long), None);
    }

    #[test]
    fn what_no_transaction_can_be() {
        let bad = |f: &dyn Fn(&mut Tx)| {
            let mut t = one();
            f(&mut t);
            assert_eq!(Tx::read(&t.write()), None);
        };
        bad(&|t| t.outs.clear());
        bad(&|t| t.outs[0].value = ALL_COINS + 1);
        bad(&|t| t.outs.iter_mut().for_each(|o| o.value = ALL_COINS));
        bad(&|t| t.outs.iter_mut().for_each(|o| o.value = u64::MAX));
        bad(&|t| t.ins.push(t.ins[0].clone()));
        bad(&|t| {
            t.ins.push(t.ins[0].clone());
            t.ins[1].from = Point { tx: [0; 32], n: u32::MAX };
        });
        // Says that there are 32 million inputs.
        assert_eq!(Tx::read(&[2, 0, 0, 0, 0xfe, 0, 0, 0, 2]), None);
    }

    /// The first payment there ever was, in block 170, which every description of Bitcoin shows. Its name is known.
    #[test]
    fn a_known_name() {
        let b = "0100000001c997a5e56e104102fa209c6a852dd90660a20b2d9c352423edce25857fcd3704000000004847304402204e45e16932b8af51\
                 4961a1d3a1a25fdf3f4f7732e9d624c6c61548ab5fb8cd410220181522ec8eca07de4860a4acdd12909d831cc56cbbac4622082221a876\
                 8d1d0901ffffffff0200ca9a3b00000000434104ae1a62fe09c5f51b13905f07f06b99a2f7159b2225f374cd378d71302fa28414e7aab3\
                 7397f554a7df5f142c21c1b7303b8a0626f1baded5c72a704f7e6cd84cac00286bee0000000043410411db93e1dcdb8a016b49840f8c53\
                 bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3ac00000000";
        let t = Tx::read(&unhex(b)).unwrap();
        assert_eq!(shown(&t.id()), "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16");
        assert_eq!(t.write(), unhex(b));
    }
}
