//! What a member writes: a record, signed with the key they have in this group. A long one is cut into slices. Each slice has the hash of the
//! next, and the first is covered by the signature, so every slice can be checked on its own and any member can pass them on.
//!
//! The signature covers only the hash of what the record says. If that is gone, or somebody may not read it, the rest still shows that there
//! was a record.

use super::list::{Cid, Mid};
use super::row::ROOM;
use crate::seal::{hash, signed, Pair, Point, Random};
use crate::what::{Id, RECORD_MOST};
use suite_core::wire::{Reader, Writer};

/// The start of the hash that is signed.
pub type Digest = [u8; 16];

const FRONT: usize = 8 + 4 + 4 + 7 + 5 + 8 + 8;
/// How much of the text is in the first slice, and how much in each of the others.
const FIRST: usize = ROOM - 1 - 64 - FRONT - 2 - 32;
const NEXT: usize = ROOM - 1 - 16 - 1 - 2 - 32;

/// Every phone of every member counts its records from 1 on. The number 0 is for what stands for itself and isn't counted.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Spot {
    pub by: Mid,
    pub generation: u32,
    pub no: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Front {
    pub spot: Spot,
    pub clock: u64,
    pub at: u64,
    /// Who was in the group when it was written, by the start of the hash of the list.
    pub list: [u8; 8],
    pub nonce: [u8; 8],
}

/// The number of a message has the one who wrote it in it, so nobody can take one that somebody else has used.
pub fn id_of(group: &Cid, by: &Mid, nonce: &[u8; 8]) -> Id {
    let h = hash("group-id", &[group, by, nonce]);
    std::array::from_fn(|i| if i < 8 { nonce[i] } else { h[i - 8] })
}

impl Front {
    fn bytes(&self) -> Vec<u8> {
        let mut w = self.spot.by.to_vec();
        w.extend(self.spot.generation.to_be_bytes());
        w.extend(self.spot.no.to_be_bytes());
        w.extend(&self.clock.to_be_bytes()[1..]);
        w.extend(&self.at.to_be_bytes()[3..]);
        w.extend(self.list);
        w.extend(self.nonce);
        debug_assert_eq!(w.len(), FRONT);
        w
    }

    fn read(r: &mut Reader) -> Option<Front> {
        let four = |r: &mut Reader| r.array().map(u32::from_be_bytes);
        let (by, generation, no) = (r.array()?, four(r)?, four(r)?);
        let long = |b: &[u8]| b.iter().fold(0, |n, b| n << 8 | u64::from(*b));
        let (clock, at) = (long(r.raw(7)?), long(r.raw(5)?));
        Some(Front { spot: Spot { by, generation, no }, clock, at, list: r.array()?, nonce: r.array()? })
    }

    pub fn id(&self, group: &Cid) -> Id {
        id_of(group, &self.spot.by, &self.nonce)
    }

    fn hash(&self, group: &Cid, size: usize, body: &[u8; 32]) -> [u8; 32] {
        hash("record", &[group, &self.bytes(), &(size as u16).to_be_bytes(), body])
    }
}

/// Why a record comes without what it says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    /// It was deleted or disappeared.
    Gone,
    /// It is from before somebody joined.
    Before,
    /// It was written with a key that somebody lost.
    Lost,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    Whole(Vec<u8>),
    Hash([u8; 32], Why),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signed {
    pub front: Front,
    pub size: usize,
    pub body: Body,
    signature: [u8; 64],
}

fn slices(size: usize) -> usize {
    1 + size.saturating_sub(FIRST).div_ceil(NEXT)
}

fn cut(size: usize, i: usize) -> std::ops::Range<usize> {
    let from = if i == 0 { 0 } else { FIRST + (i - 1) * NEXT };
    from..(FIRST + i * NEXT).min(size)
}

fn slice_hash(part: &[u8], next: &[u8; 32]) -> [u8; 32] {
    hash("slice", &[part, next])
}

/// The hash of each slice from the last one to the first, which stands for all of it.
fn hashes(b: &[u8]) -> Vec<[u8; 32]> {
    let mut out = vec![[0; 32]];
    for i in (0..slices(b.len())).rev() {
        out.push(slice_hash(&b[cut(b.len(), i)], out.last().expect("not empty")));
    }
    out.reverse();
    out
}

impl Signed {
    pub fn new(group: &Cid, front: Front, body: Vec<u8>, me: &Pair, random: Random) -> Signed {
        assert!(body.len() <= RECORD_MOST);
        let signature = me.sign(&front.hash(group, body.len(), &hashes(&body)[0]), random);
        Signed { front, size: body.len(), body: Body::Whole(body), signature }
    }

    fn sum(&self) -> [u8; 32] {
        match &self.body {
            Body::Whole(b) => hashes(b)[0],
            Body::Hash(h, _) => *h,
        }
    }

    pub fn digest(&self, group: &Cid) -> Digest {
        self.front.hash(group, self.size, &self.sum())[..16].try_into().expect("16")
    }

    pub fn slices(&self) -> usize {
        match self.body {
            Body::Whole(_) => slices(self.size),
            Body::Hash(..) => 1,
        }
    }

    /// Without what it says.
    pub fn bare(&self, why: Why) -> Signed {
        Signed { body: Body::Hash(self.sum(), why), ..self.clone() }
    }

    /// One slice as it stands in a block.
    pub fn frame(&self, group: &Cid, i: usize) -> Vec<u8> {
        let mut w = Writer::default();
        let first = |w: &mut Writer, kind: u8| {
            w.byte(kind);
            w.raw(&self.signature);
            w.raw(&self.front.bytes());
            w.raw(&(self.size as u16).to_be_bytes());
        };
        match &self.body {
            Body::Hash(h, why) => {
                first(&mut w, STUB + *why as u8);
                w.raw(h);
            }
            Body::Whole(b) => {
                let (all, part) = (hashes(b), &b[cut(b.len(), i)]);
                if i == 0 {
                    first(&mut w, FIRST_SLICE);
                } else {
                    w.byte(NEXT_SLICE);
                    w.raw(&self.digest(group));
                    w.byte(i as u8);
                    w.raw(&(part.len() as u16).to_be_bytes());
                }
                w.raw(part);
                if i + 1 < slices(b.len()) {
                    w.raw(&all[i + 1]);
                } else if i > 0 {
                    w.raw(&[0; 32]);
                }
            }
        }
        debug_assert!(w.0.len() <= ROOM);
        w.0
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.signature);
        w.raw(&self.front.bytes());
        w.num(self.size as u64);
        match &self.body {
            Body::Whole(b) => {
                w.byte(0);
                w.bytes(b);
            }
            Body::Hash(h, why) => {
                w.byte(1 + *why as u8);
                w.raw(h);
            }
        }
    }

    pub fn read(r: &mut Reader) -> Option<Signed> {
        let (signature, front, size) = (r.array()?, Front::read(r)?, r.num()? as usize);
        let body = match r.byte()? {
            0 => Body::Whole(r.bytes().filter(|b| b.len() == size && size <= RECORD_MOST)?.to_vec()),
            k => Body::Hash(r.array()?, why(k - 1)?),
        };
        Some(Signed { front, size, body, signature })
    }

    /// For one that comes in a welcome and not in slices.
    pub fn holds(&self, group: &Cid, key: &Point) -> bool {
        signed(key, &self.front.hash(group, self.size, &self.sum()), &self.signature)
    }
}

fn why(k: u8) -> Option<Why> {
    [Why::Gone, Why::Before, Why::Lost].get(usize::from(k)).copied()
}

// ---- in a block -----------------------------------------------------------------------------------------

const FIRST_SLICE: u8 = 1;
const NEXT_SLICE: u8 = 2;
/// And the two after it.
const STUB: u8 = 3;
const NEWS: u8 = 6;
const SUMS: u8 = 7;
const MARK: u8 = 8;
/// How long a mark is.
pub const MARK_ROOM: usize = 65;

/// A block is a row of these.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Frame {
    /// The first slice, or all there is.
    First(Part),
    Slice {
        of: Digest,
        i: u8,
        part: Vec<u8>,
        next: [u8; 32],
    },
    /// How far somebody is. The bytes are what is signed.
    News {
        signature: [u8; 64],
        bytes: Vec<u8>,
    },
    /// What somebody has of one phone, from some number on. Two who have something different find out where.
    Sums {
        by: Mid,
        generation: u32,
        from: u32,
        sums: Vec<[u8; 8]>,
    },
    /// The last thing in a block, by the one whose row it is: that this block is theirs. `upto` is where it stands.
    Mark {
        signature: [u8; 64],
        upto: usize,
    },
}

/// A record of which not all slices are here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Part {
    pub front: Front,
    size: usize,
    signature: [u8; 64],
    /// The hash of all of it, from the first slice.
    sum: [u8; 32],
    bare: Option<Why>,
    have: Vec<u8>,
    /// How many slices are here, and the hash that the next one must have.
    n: usize,
    next: [u8; 32],
    /// Slices that came before the ones in front of them. They can't be checked yet, so there can be several for one place.
    early: Vec<(u8, Vec<u8>, [u8; 32])>,
}

const EARLY_MOST: usize = 128;

impl Part {
    pub fn digest(&self, group: &Cid) -> Digest {
        self.front.hash(group, self.size, &self.sum)[..16].try_into().expect("16")
    }

    pub fn holds(&self, group: &Cid, key: &Point) -> bool {
        signed(key, &self.front.hash(group, self.size, &self.sum), &self.signature)
    }

    pub fn slices(&self) -> usize {
        slices(self.size)
    }

    /// Takes a slice. False if it is known already, or surely wrong.
    pub fn add(&mut self, i: u8, part: Vec<u8>, next: [u8; 32]) -> bool {
        let place = usize::from(i);
        if place < self.n || place >= self.slices() || part.len() != cut(self.size, place).len() {
            return false;
        }
        if place > self.n {
            let s = (i, part, next);
            if self.early.len() >= EARLY_MOST || self.early.contains(&s) {
                return false;
            }
            self.early.push(s);
            return true;
        }
        if slice_hash(&part, &next) != self.next {
            return false;
        }
        self.have.extend(part);
        (self.n, self.next) = (self.n + 1, next);
        let ready: Vec<_> = self.early.iter().filter(|s| usize::from(s.0) == self.n).cloned().collect();
        self.early.retain(|s| usize::from(s.0) != place + 1);
        for (i, part, next) in ready {
            if self.add(i, part, next) {
                break;
            }
        }
        true
    }

    /// The whole record, if nothing is missing.
    pub fn whole(&self) -> Option<Signed> {
        let body = match self.bare {
            Some(why) => Body::Hash(self.sum, why),
            None => Body::Whole(self.have.clone()),
        };
        let done = self.bare.is_some() || self.n == self.slices();
        done.then(|| Signed { front: self.front.clone(), size: self.size, body, signature: self.signature })
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.signature);
        w.raw(&self.front.bytes());
        w.num(self.size as u64);
        w.raw(&self.sum);
        w.bytes(&self.have);
        w.num(self.n as u64);
        w.raw(&self.next);
        w.num(self.early.len() as u64);
        for (i, part, next) in &self.early {
            w.byte(*i);
            w.bytes(part);
            w.raw(next);
        }
    }

    pub fn read(r: &mut Reader) -> Option<Part> {
        let (signature, front, size, sum) = (r.array()?, Front::read(r)?, r.num()? as usize, r.array()?);
        let (have, n, next) = (r.bytes()?.to_vec(), r.num()? as usize, r.array()?);
        let early = (0..r.num()?).map(|_| Some((r.byte()?, r.bytes()?.to_vec(), r.array()?))).collect::<Option<_>>()?;
        Some(Part { front, size, signature, sum, bare: None, have, n, next, early })
    }
}

pub fn write_sums(by: &Mid, generation: u32, from: u32, sums: &[[u8; 8]]) -> Vec<u8> {
    let mut w = Writer::default();
    w.byte(SUMS);
    w.raw(by);
    w.num(generation.into());
    w.num(from.into());
    w.byte(sums.len() as u8);
    sums.iter().for_each(|s| w.raw(s));
    w.0
}

/// What a mark signs: the place in the row, and all that stands before it.
pub fn mark_hash(group: &Cid, epoch: &[u8; 8], n: u32, plain: &[u8]) -> [u8; 32] {
    hash("group-mark", &[group, epoch, &n.to_be_bytes(), plain])
}

pub fn write_mark(plain: &mut Vec<u8>, group: &Cid, epoch: &[u8; 8], n: u32, me: &Pair, random: Random) {
    let s = me.sign(&mark_hash(group, epoch, n, plain), random);
    plain.push(MARK);
    plain.extend(s);
}

pub fn news_hash(group: &Cid, bytes: &[u8]) -> [u8; 32] {
    hash("group-news", &[group, bytes])
}

pub fn write_news(group: &Cid, bytes: &[u8], me: &Pair, random: Random) -> Vec<u8> {
    let mut w = Writer::default();
    w.byte(NEWS);
    w.raw(&me.sign(&news_hash(group, bytes), random));
    w.bytes(bytes);
    w.0
}

/// Everything in a block, up to where it makes no sense any more.
pub fn read_frames(plain: &[u8]) -> Vec<Frame> {
    let (mut r, mut out) = (Reader(plain), vec![]);
    while !r.is_empty() {
        let upto = plain.len() - r.0.len();
        let Some(f) = read_frame(&mut r, upto) else { break };
        out.push(f);
    }
    out
}

fn read_frame(r: &mut Reader, upto: usize) -> Option<Frame> {
    let two = |r: &mut Reader| r.array().map(|b| usize::from(u16::from_be_bytes(b)));
    Some(match r.byte()? {
        k @ (FIRST_SLICE | STUB..=5) => {
            let (signature, front, size) = (r.array()?, Front::read(r)?, two(r)?);
            if size > RECORD_MOST {
                return None;
            }
            let mut p = Part {
                front,
                size,
                signature,
                sum: [0; 32],
                bare: None,
                have: vec![],
                n: 1,
                next: [0; 32],
                early: vec![],
            };
            if k == FIRST_SLICE {
                p.have = r.raw(cut(size, 0).len())?.to_vec();
                if slices(size) > 1 {
                    p.next = r.array()?;
                }
                p.sum = slice_hash(&p.have, &p.next);
            } else {
                (p.bare, p.sum) = (why(k - STUB), r.array()?);
            }
            Frame::First(p)
        }
        NEXT_SLICE => {
            let (of, i, n) = (r.array()?, r.byte()?, two(r)?);
            Frame::Slice { of, i, part: r.raw(n)?.to_vec(), next: r.array()? }
        }
        MARK => Frame::Mark { signature: r.array()?, upto },
        NEWS => Frame::News { signature: r.array()?, bytes: r.bytes()?.to_vec() },
        SUMS => {
            let (by, generation, from) = (r.array()?, r.num()?.try_into().ok()?, r.num()?.try_into().ok()?);
            let n = r.byte()?;
            Frame::Sums { by, generation, from, sums: (0..n).map(|_| r.array()).collect::<Option<_>>()? }
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::super::list::tests::Dice;
    use super::*;

    fn some(size: usize, d: &mut Dice) -> (Signed, Pair) {
        let me = Pair::new(&mut |b| d.fill(b));
        let mut body = vec![0; size];
        d.fill(&mut body);
        let spot = Spot { by: [1; 8], generation: 3, no: 70_000 };
        let front = Front { spot, clock: 1 << 50, at: 1 << 33, list: [2; 8], nonce: [3; 8] };
        (Signed::new(&[9; 32], front, body, &me, &mut |b| d.fill(b)), me)
    }

    fn frames(s: &Signed) -> Vec<Frame> {
        (0..s.slices())
            .map(|i| {
                let b = s.frame(&[9; 32], i);
                assert!(b.len() <= ROOM);
                let mut f = read_frames(&[&b[..], &[0; 3]].concat());
                assert_eq!(f.len(), 1);
                f.remove(0)
            })
            .collect()
    }

    #[test]
    fn slices_come_in_any_order_and_a_wrong_one_does_nothing() {
        let mut d = Dice(1);
        for size in [0, 1, FIRST, FIRST + 1, FIRST + NEXT, FIRST + NEXT + 1, 12_000, RECORD_MOST] {
            let (s, me) = some(size, &mut d);
            let mut f = frames(&s);
            assert_eq!(f.len(), slices(size));
            let Frame::First(mut p) = f.remove(0) else { panic!() };
            assert!(p.holds(&[9; 32], &me.point) && !p.holds(&[8; 32], &me.point));
            assert_eq!(p.digest(&[9; 32]), s.digest(&[9; 32]));
            for i in (1..f.len()).rev() {
                f.swap(i, d.below(i + 1));
            }
            for x in &f {
                let Frame::Slice { of, i, part, next } = x else { panic!() };
                assert_eq!(*of, s.digest(&[9; 32]));
                assert!(p.whole().is_none());
                // Somebody sends rubbish for this place first.
                let mut bad = part.clone();
                bad[0] ^= 1;
                p.add(*i, bad, *next);
                p.add(*i, part.clone(), *next);
                let mut w = Writer::default();
                p.write(&mut w);
                p = Part::read(&mut Reader(&w.0)).unwrap();
            }
            assert_eq!(p.whole().unwrap(), s);
            let mut w = Writer::default();
            s.write(&mut w);
            assert_eq!(Signed::read(&mut Reader(&w.0)), Some(s));
        }
    }

    #[test]
    fn every_byte_is_covered() {
        let mut d = Dice(2);
        let (s, me) = some(300, &mut d);
        let b = s.frame(&[9; 32], 0);
        for i in 0..b.len() {
            let mut c = b.clone();
            c[i] ^= 1;
            let good = |f: &Frame| matches!(f, Frame::First(p) if p.holds(&[9; 32], &me.point) && p.bare.is_none());
            assert!(!read_frames(&c).iter().any(good), "byte {i}");
        }
    }

    #[test]
    fn without_its_text_it_is_still_the_same_record() {
        let mut d = Dice(3);
        let (s, me) = some(5000, &mut d);
        let bare = s.bare(Why::Before);
        assert_eq!((bare.slices(), bare.digest(&[9; 32])), (1, s.digest(&[9; 32])));
        let b = bare.frame(&[9; 32], 0);
        let Frame::First(p) = &read_frames(&b)[0] else { panic!() };
        assert!(p.holds(&[9; 32], &me.point));
        assert_eq!(p.whole().unwrap(), bare);
        assert!(bare.holds(&[9; 32], &me.point));
    }

    #[test]
    fn several_fit_into_a_block() {
        let mut d = Dice(4);
        let (a, b) = (some(40, &mut d).0, some(60, &mut d).0);
        let me = Pair::new(&mut |b| d.fill(b));
        let sums = write_sums(&[1; 8], 5, 6, &[[7; 8], [8; 8]]);
        let news = write_news(&[9; 32], b"news", &me, &mut |b| d.fill(b));
        let all = [a.frame(&[9; 32], 0), sums, news, b.frame(&[9; 32], 0)].concat();
        let f = read_frames(&all);
        assert_eq!(f.len(), 4);
        assert_eq!(f[1], Frame::Sums { by: [1; 8], generation: 5, from: 6, sums: vec![[7; 8], [8; 8]] });
        let Frame::News { signature, bytes } = &f[2] else { panic!() };
        assert!(signed(&me.point, &news_hash(&[9; 32], bytes), signature) && bytes == b"news");
        // Rubbish after them is left alone.
        assert_eq!(read_frames(&[&all[..], &[99, 1, 2]].concat()).len(), 4);
    }
}
