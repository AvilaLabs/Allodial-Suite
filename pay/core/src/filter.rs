//! Compact block filters (BIP158). A filter says which scripts a block may have something to do with, about once in 800,000 wrongly and
//! never leaves one out. So the phone can look for itself, and whoever gives it the filter doesn't learn what it looked for.

use crate::block::Block;
use crate::tx::{put_size, size, twice, Hash};
use suite_core::wire::Reader;

const P: u32 = 19;
const M: u64 = 784_931;
/// More than any block can have.
const MOST: usize = 1 << 20;

/// SipHash-2-4 (Aumasson and Bernstein, 2012).
fn sip(key: &[u8; 16], b: &[u8]) -> u64 {
    let word = |b: &[u8]| u64::from_le_bytes(b.try_into().expect("eight"));
    let (k0, k1) = (word(&key[..8]), word(&key[8..]));
    let mut v = [
        k0 ^ 0x736f_6d65_7073_6575,
        k1 ^ 0x646f_7261_6e64_6f6d,
        k0 ^ 0x6c79_6765_6e65_7261,
        k1 ^ 0x7465_6462_7974_6573,
    ];
    let round = |v: &mut [u64; 4]| {
        v[0] = v[0].wrapping_add(v[1]);
        v[1] = v[1].rotate_left(13) ^ v[0];
        v[0] = v[0].rotate_left(32);
        v[2] = v[2].wrapping_add(v[3]);
        v[3] = v[3].rotate_left(16) ^ v[2];
        v[0] = v[0].wrapping_add(v[3]);
        v[3] = v[3].rotate_left(21) ^ v[0];
        v[2] = v[2].wrapping_add(v[1]);
        v[1] = v[1].rotate_left(17) ^ v[2];
        v[2] = v[2].rotate_left(32);
    };
    let (parts, rest) = b.as_chunks::<8>();
    let mut last = [0; 8];
    last[..rest.len()].copy_from_slice(rest);
    last[7] = b.len() as u8;
    for m in parts.iter().chain([&last]) {
        let m = u64::from_le_bytes(*m);
        v[3] ^= m;
        round(&mut v);
        round(&mut v);
        v[0] ^= m;
    }
    v[2] ^= 0xff;
    (0..4).for_each(|_| round(&mut v));
    v[0] ^ v[1] ^ v[2] ^ v[3]
}

fn places<'a>(block: &Hash, n: usize, scripts: impl Iterator<Item = &'a [u8]>) -> Vec<u64> {
    let key: [u8; 16] = block[..16].try_into().expect("half");
    let room = n as u64 * M;
    let mut v: Vec<u64> = scripts.map(|s| ((u128::from(sip(&key, s)) * u128::from(room)) >> 64) as u64).collect();
    v.sort_unstable();
    v
}

struct Bits<'a> {
    from: &'a [u8],
    at: usize,
}

impl Bits<'_> {
    fn one(&mut self) -> Option<u64> {
        let b = *self.from.get(self.at / 8)?;
        self.at += 1;
        Some(u64::from(b >> (7 - (self.at - 1) % 8) & 1))
    }

    fn number(&mut self) -> Option<u64> {
        let mut high = 0;
        while self.one()? == 1 {
            high += 1;
        }
        (0..P).try_fold(high, |v: u64, _| Some(v << 1 | self.one()?))
    }
}

/// Whether the block may have something to do with one of these scripts. None if this is no filter.
pub fn matches<'a>(filter: &[u8], block: &Hash, scripts: impl Iterator<Item = &'a [u8]>) -> Option<bool> {
    let mut r = Reader(filter);
    let n = size(&mut r).filter(|n| *n <= MOST)?;
    let want = places(block, n, scripts);
    let (mut bits, mut have, mut want, mut found) =
        (Bits { from: r.0, at: 0 }, 0u64, want.into_iter().peekable(), false);
    // It is read to its end, so that a filter that was cut off isn't taken for one without a match.
    for _ in 0..n {
        have += bits.number()?;
        while want.peek().is_some_and(|w| *w < have) {
            want.next();
        }
        found |= want.peek() == Some(&have);
    }
    Some(found)
}

/// Makes the filter of a block. `spent` are the scripts of the coins that it spends. The phone never does this. It is here
/// for tests and for a node that is made of this program.
pub fn make(block: &Block, spent: &[Vec<u8>]) -> Vec<u8> {
    let mut all: Vec<&[u8]> =
        block.txs.iter().flat_map(|t| &t.outs).map(|o| &o.script[..]).filter(|s| s.first() != Some(&0x6a)).collect();
    all.extend(spent.iter().map(|s| &s[..]));
    all.retain(|s| !s.is_empty());
    all.sort_unstable();
    all.dedup();
    let mut out = vec![];
    put_size(&mut out, all.len());
    let (mut last, mut have, mut n) = (0, 0u8, 0);
    let mut put = |bit: u64| {
        have = have << 1 | bit as u8;
        n += 1;
        if n == 8 {
            out.push(have);
            (have, n) = (0, 0);
        }
    };
    for v in places(&block.header.id(), all.len(), all.iter().copied()) {
        let d = v - last;
        last = v;
        (0..d >> P).for_each(|_| put(1));
        put(0);
        (0..P).rev().for_each(|i| put(d >> i & 1));
    }
    if n > 0 {
        out.push(have << (8 - n));
    }
    out
}

/// What BIP157 calls the hash of a filter. Several peers are asked for it, to see whether they say the same.
pub fn id(filter: &[u8]) -> Hash {
    twice(filter)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{hex, unhex};

    /// The first of the vectors in the paper, and one more length.
    #[test]
    fn sip_as_in_its_paper() {
        let key: [u8; 16] = std::array::from_fn(|i| i as u8);
        let b: Vec<u8> = (0..15).collect();
        assert_eq!(sip(&key, &b), 0xa129_ca61_49be_45e5);
        assert_eq!(sip(&key, &[]), 0x726f_db47_dd0e_0e31);
    }

    /// Blocks of the public test network with their filters. They are only read here, and there is no way to follow that network.
    #[test]
    fn filters_as_in_bip158() {
        let mut n = 0;
        for l in include_str!("../tests/vectors/bip158.txt").lines().skip(1) {
            let w: Vec<&str> = l.split(' ').collect();
            let b = Block::read(&unhex(w[2])).unwrap();
            assert_eq!(crate::tx::shown(&b.header.id()), w[1]);
            let spent: Vec<Vec<u8>> = if w[3] == "-" { vec![] } else { w[3].split(',').map(unhex).collect() };
            let f = make(&b, &spent);
            assert_eq!(hex(&f), w[5], "{}", w[0]);
            let back = |s: &str| unhex(s).into_iter().rev().collect::<Vec<u8>>();
            assert_eq!(twice(&[&id(&f)[..], &back(w[4])].concat()).to_vec(), back(w[6]));
            let block = b.header.id();
            let scripts = b.txs.iter().flat_map(|t| &t.outs).map(|o| &o.script).chain(&spent);
            for s in scripts.filter(|s| !s.is_empty() && s[0] != 0x6a) {
                assert_eq!(matches(&f, &block, [&s[..]].into_iter()), Some(true));
                let others = [&[1, 2, 3][..], s, &[4; 34]];
                assert_eq!(matches(&f, &block, others.into_iter()), Some(true));
            }
            let not: Vec<[u8; 34]> = (0..50u8).map(|i| [i; 34]).collect();
            assert_eq!(matches(&f, &block, not.iter().map(|s| &s[..])), Some(false));
            if f.len() > 5 {
                assert_eq!(matches(&f[..f.len() - 3], &block, not.iter().map(|s| &s[..])), None, "cut off");
            }
            n += 1;
        }
        assert_eq!(n, 10);
        assert_eq!(matches(&[], &[0; 32], std::iter::empty()), None);
        assert_eq!(matches(&[0xfe, 0xff, 0xff, 0xff, 0], &[0; 32], std::iter::empty()), None);
        assert_eq!(matches(&[0], &[0; 32], [&[1u8][..]].into_iter()), Some(false));
    }
}
