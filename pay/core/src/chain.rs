//! The headers of the blocks, each with the work that was put into it. Nothing here is believed because somebody says it. A header
//! counts if it follows the rules, and of several chains the one with the most work counts.

use crate::net::{Net, NET};
use crate::tx::{twice, Hash};
use std::cmp::Ordering;
use std::collections::HashMap;
use suite_core::wire::{Reader, Writer};

/// A number of 256 bits, the lowest 64 first.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub(crate) struct Big([u64; 4]);

impl PartialOrd for Big {
    fn partial_cmp(&self, o: &Big) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl Ord for Big {
    fn cmp(&self, o: &Big) -> Ordering {
        self.0.iter().rev().cmp(o.0.iter().rev())
    }
}

impl Big {
    fn from_hash(h: &Hash) -> Big {
        Big(std::array::from_fn(|i| u64::from_le_bytes(h[8 * i..8 * i + 8].try_into().expect("eight"))))
    }

    /// The short way in which a header has its target. None for those that are no target.
    fn from_bits(bits: u32) -> Option<Big> {
        let (size, part) = (bits >> 24, u64::from(bits & 0x7f_ffff));
        if bits & 0x80_0000 != 0 || part == 0 {
            return None;
        }
        if size <= 3 {
            let v = part >> (8 * (3 - size));
            return (v != 0).then_some(Big([v, 0, 0, 0]));
        }
        let up = 8 * (size - 3);
        let top = 64 - part.leading_zeros();
        if up + top > 256 {
            return None;
        }
        let (word, bit) = ((up / 64) as usize, up % 64);
        let mut b = [0; 4];
        b[word] = part << bit;
        if bit > 0 && word < 3 {
            b[word + 1] = part >> (64 - bit);
        }
        Some(Big(b))
    }

    fn to_bits(self) -> u32 {
        let bits = (0..4).rev().find(|i| self.0[*i] != 0).map_or(0, |i| 64 * i as u32 + 64 - self.0[i].leading_zeros());
        let mut size = bits.div_ceil(8);
        let mut part =
            if size <= 3 { (self.0[0] << (8 * (3 - size))) as u32 } else { self.down(8 * (size - 3)).0[0] as u32 };
        if part & 0x80_0000 != 0 {
            part >>= 8;
            size += 1;
        }
        size << 24 | part
    }

    fn down(self, n: u32) -> Big {
        let (word, bit) = ((n / 64) as usize, n % 64);
        let at = |i: usize| self.0.get(i).copied().unwrap_or(0);
        Big(std::array::from_fn(|i| at(i + word) >> bit | if bit > 0 { at(i + word + 1) << (64 - bit) } else { 0 }))
    }

    fn plus(self, o: Big) -> Big {
        let mut carry = 0;
        Big(std::array::from_fn(|i| {
            let v = u128::from(self.0[i]) + u128::from(o.0[i]) + carry;
            carry = v >> 64;
            v as u64
        }))
    }

    /// Times one number and divided by another. The result has to fit, which it does for targets.
    fn scaled(self, times: u32, by: u32) -> Big {
        let mut wide = [0u64; 5];
        let mut carry = 0u128;
        for i in 0..4 {
            let v = u128::from(self.0[i]) * u128::from(times) + carry;
            wide[i] = v as u64;
            carry = v >> 64;
        }
        wide[4] = carry as u64;
        let mut rest = 0u128;
        for w in wide.iter_mut().rev() {
            let v = rest << 64 | u128::from(*w);
            *w = (v / u128::from(by)) as u64;
            rest = v % u128::from(by);
        }
        if wide[4] != 0 {
            return Big([u64::MAX; 4]);
        }
        Big([wide[0], wide[1], wide[2], wide[3]])
    }

    /// How many tries a block with this target takes: 2^256 / (target + 1).
    fn work(self) -> Big {
        // As Bitcoin Core has it: (not target) / (target + 1) + 1.
        let mut left = Big(self.0.map(|x| !x));
        let by = self.plus(Big([1, 0, 0, 0]));
        if by == Big::default() {
            return Big([1, 0, 0, 0]);
        }
        let not = |b: Big| Big(b.0.map(|x| !x));
        let (mut out, mut rest) = (Big::default(), Big::default());
        for _ in 0..256 {
            let top = rest.0[3] >> 63;
            rest = rest.plus(rest);
            rest.0[0] |= left.0[3] >> 63;
            left = left.plus(left);
            out = out.plus(out);
            if top == 1 || rest >= by {
                rest = rest.plus(not(by)).plus(Big([1, 0, 0, 0]));
                out.0[0] |= 1;
            }
        }
        out.plus(Big([1, 0, 0, 0]))
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Header(pub [u8; 80]);

impl Header {
    fn word(&self, at: usize) -> u32 {
        u32::from_le_bytes(self.0[at..at + 4].try_into().expect("four"))
    }
    pub fn before(&self) -> Hash {
        self.0[4..36].try_into().expect("32")
    }
    pub fn root(&self) -> Hash {
        self.0[36..68].try_into().expect("32")
    }
    pub fn time(&self) -> u32 {
        self.word(68)
    }
    pub fn bits(&self) -> u32 {
        self.word(72)
    }
    pub fn id(&self) -> Hash {
        twice(&self.0)
    }
}

#[derive(Clone, Copy)]
struct Known {
    header: Header,
    height: u32,
    /// Of this one and all before it.
    work: Big,
}

/// Why a header isn't taken.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Bad {
    /// The one before it isn't known. It may still come.
    Loose,
    /// It is from more than two hours ahead of this phone's clock. The clock could be wrong.
    Future,
    /// It breaks a rule, so whoever sent it is broken or lies.
    Wrong,
}

/// How far ahead of the phone's clock a block may be, in seconds. Bitcoin has the same.
pub const AHEAD: u64 = 7200;
/// Headers beside the best chain are forgotten when they are this deep.
const BESIDE: u32 = 1000;
/// How many headers are in one note.
pub(crate) const NOTE: u32 = 500;

pub struct Chain {
    net: Net,
    all: HashMap<Hash, Known>,
    /// The best chain, from where the phone began.
    best: Vec<Hash>,
    /// The lowest height that isn't in the notes as it is here.
    changed: u32,
}

impl Default for Chain {
    fn default() -> Chain {
        Chain::new(NET)
    }
}

impl Chain {
    fn new(net: Net) -> Chain {
        let (height, header) = (net.start.0, Header(net.start.1));
        let work = Big::from_bits(header.bits()).expect("a target").work();
        let id = header.id();
        Chain { net, all: HashMap::from([(id, Known { header, height, work })]), best: vec![id], changed: height }
    }

    pub fn start(&self) -> u32 {
        self.net.start.0
    }

    /// The height of the newest block.
    pub fn tip(&self) -> u32 {
        self.start() + self.best.len() as u32 - 1
    }

    pub fn at(&self, height: u32) -> Option<Hash> {
        self.best.get(height.checked_sub(self.start())? as usize).copied()
    }

    /// Where a block is in the best chain. None if it isn't there now.
    pub fn height(&self, block: &Hash) -> Option<u32> {
        let k = self.all.get(block)?;
        (self.at(k.height) == Some(*block)).then_some(k.height)
    }

    /// Of a block on any chain.
    pub fn header(&self, block: &Hash) -> Option<&Header> {
        self.all.get(block).map(|k| &k.header)
    }

    /// The same with its height, which it has whether or not it is in the best chain.
    pub fn place(&self, block: &Hash) -> Option<(u32, Hash)> {
        self.all.get(block).map(|k| (k.height, k.header.root()))
    }

    /// When the newest block was made, by the one who made it.
    pub fn time(&self) -> u32 {
        self.all[self.best.last().expect("never empty")].header.time()
    }

    /// The middle one of the last eleven times. The next block has to be later.
    fn middle(&self, mut at: Known) -> u32 {
        let mut t = vec![at.header.time()];
        while let Some(k) = self.all.get(&at.header.before()).filter(|_| t.len() < 11) {
            t.push(k.header.time());
            at = *k;
        }
        t.sort_unstable();
        t[t.len() / 2]
    }

    fn next_bits(&self, last: &Known) -> Option<u32> {
        let every = self.net.every;
        if every == 0 || (last.height + 1) % every != 0 {
            return Some(last.header.bits());
        }
        let mut first = last;
        for _ in 0..every - 1 {
            first = self.all.get(&first.header.before())?;
        }
        Some(adjusted(&self.net, last.header.bits(), first.header.time(), last.header.time()))
    }

    /// Takes one header. True if the best chain is another one now.
    pub fn add(&mut self, header: Header, now: u64) -> Result<bool, Bad> {
        let id = header.id();
        if self.all.contains_key(&id) {
            return Ok(false);
        }
        let last = *self.all.get(&header.before()).ok_or(Bad::Loose)?;
        let target = Big::from_bits(header.bits()).ok_or(Bad::Wrong)?;
        let easiest = Big::from_bits(self.net.easiest).expect("a target");
        if target > easiest || Big::from_hash(&id) > target || self.next_bits(&last) != Some(header.bits()) {
            return Err(Bad::Wrong);
        }
        if header.time() <= self.middle(last) {
            return Err(Bad::Wrong);
        }
        if u64::from(header.time()) > now + AHEAD {
            return Err(Bad::Future);
        }
        let known = Known { header, height: last.height + 1, work: last.work.plus(target.work()) };
        self.all.insert(id, known);
        let best = self.all[self.best.last().expect("never empty")];
        // Of two with the same work the first one that came stays, as everywhere in Bitcoin.
        if known.work <= best.work {
            return Ok(false);
        }
        self.lead(id);
        Ok(true)
    }

    fn lead(&mut self, id: Hash) {
        let (mut way, mut h) = (vec![], id);
        while self.height(&h).is_none() {
            way.push(h);
            h = self.all[&h].header.before();
        }
        let common = self.all[&h].height;
        self.best.truncate((common - self.start() + 1) as usize);
        self.best.extend(way.iter().rev());
        self.changed = self.changed.min(common + 1);
        if self.tip() % 100 == 0 {
            let old = self.tip().saturating_sub(BESIDE);
            let (start, best) = (self.start(), &self.best);
            self.all.retain(|h, k| k.height >= old || best[(k.height - start) as usize] == *h);
        }
    }

    /// Some of our blocks, close together at first and then further apart, so that somebody can say what comes after them.
    pub fn locator(&self) -> Vec<Hash> {
        let (mut out, mut back, mut step) = (vec![], 0, 1);
        while back < self.best.len() {
            out.push(self.best[self.best.len() - 1 - back]);
            if out.len() > 10 {
                step *= 2;
            }
            back += step;
        }
        if out.last() != self.best.first() {
            out.push(self.best[0]);
        }
        out
    }

    // ---- notes ----

    /// The notes that have to be written again. Headers can always be fetched again, so nothing waits for them.
    pub(crate) fn changes(&mut self) -> Vec<(u32, Vec<u8>)> {
        let from = (self.changed - self.start()) / NOTE;
        let last = (self.tip() - self.start()) / NOTE;
        let note = |n: u32| {
            let a = (n * NOTE) as usize;
            let part = &self.best[a..self.best.len().min(a + NOTE as usize)];
            (n, part.iter().flat_map(|h| self.all[h].header.0).collect())
        };
        let out = if self.changed > self.tip() { vec![] } else { (from..=last).map(note).collect() };
        self.changed = self.tip() + 1;
        out
    }

    /// What was read is checked like what somebody sent. If a note is missing or damaged the chain ends before it.
    pub(crate) fn open(notes: &[Vec<u8>]) -> Chain {
        let mut c = Chain::default();
        for h in notes.iter().flat_map(|n| n.as_chunks::<80>().0) {
            if c.add(Header(*h), u64::MAX / 2).is_err() {
                break;
            }
        }
        c.changed = c.tip() + 1;
        c
    }
}

/// The target after a stretch of blocks, from how long they took.
fn adjusted(net: &Net, bits: u32, first: u32, last: u32) -> u32 {
    let took = (i64::from(last) - i64::from(first)).clamp(i64::from(net.meant / 4), i64::from(net.meant) * 4) as u32;
    let easiest = Big::from_bits(net.easiest).expect("a target");
    let new = Big::from_bits(bits).unwrap_or_default().scaled(took, net.meant);
    new.min(easiest).to_bits()
}

/// The blocks from which something was looked at, so that the place can be found again after the chain has changed.
#[derive(Clone, Default, Debug, PartialEq, Eq)]
pub(crate) struct Trail(Vec<(u32, Hash)>);

impl Trail {
    /// The last block that is still in the best chain.
    pub fn at(&self, c: &Chain) -> Option<u32> {
        self.0.iter().rev().find(|(h, id)| c.at(*h) == Some(*id)).map(|(h, _)| *h)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Goes on to a block. Of the older ones fewer and fewer are kept.
    pub fn go(&mut self, height: u32, id: Hash, c: &Chain) {
        self.0.retain(|(h, i)| *h < height && c.at(*h) == Some(*i));
        self.0.push((height, id));
        // Every block for a while, then every second, then every fourth, and so on.
        self.0.retain(|(h, _)| u64::from(height - h) < 12 << h.trailing_zeros());
    }

    /// Goes back, to look at the last blocks once more.
    pub fn back(&mut self, blocks: u32) {
        let last = self.0.last().map_or(0, |l| l.0);
        while self.0.len() > 1 && self.0.last().is_some_and(|l| l.0 + blocks > last) {
            self.0.pop();
        }
    }

    pub fn write(&self, w: &mut Writer) {
        w.num(self.0.len() as u64);
        for (h, id) in &self.0 {
            w.num((*h).into());
            w.raw(id);
        }
    }

    pub fn read(r: &mut Reader) -> Option<Trail> {
        let n = r.num().filter(|n| *n < 1000)?;
        Some(Trail((0..n).map(|_| Some((r.num()?.try_into().ok()?, r.array()?))).collect::<Option<_>>()?))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::tx::shown;

    /// The next block after `on`, with the work of the test chain.
    pub fn mine(on: &Header, bits: u32, time: u32, root: Hash) -> Header {
        let mut h = [0; 80];
        h[..4].copy_from_slice(&0x2000_0000u32.to_le_bytes());
        h[4..36].copy_from_slice(&on.id());
        h[36..68].copy_from_slice(&root);
        h[68..72].copy_from_slice(&time.to_le_bytes());
        h[72..76].copy_from_slice(&bits.to_le_bytes());
        let target = Big::from_bits(bits).unwrap();
        for n in 0u32.. {
            h[76..].copy_from_slice(&n.to_le_bytes());
            if Big::from_hash(&twice(&h)) <= target {
                break;
            }
        }
        Header(h)
    }

    const LATER: u64 = 2_000_000_000;

    #[test]
    fn the_first_block() {
        let id = Header(NET.start.1).id();
        assert_eq!(shown(&id), "0f9188f13cb7b2c71f2a335e3a4fc328bf5beb436012afca590b1a11466e2206");
    }

    /// The four cases that Bitcoin Core tests its own rule with (src/test/pow_tests.cpp), and its cases for the short form.
    #[test]
    fn targets_as_in_bitcoin_core() {
        let net = Net { easiest: 0x1d00_ffff, every: 2016, meant: 1_209_600, ..NET };
        for (first, last, bits, next) in [
            (1_261_130_161, 1_262_152_739, 0x1d00_ffff, 0x1d00_d86a),
            (1_231_006_505, 1_233_061_996, 0x1d00_ffff, 0x1d00_ffff),
            (1_279_008_237, 1_279_297_671, 0x1c05_a3f4, 0x1c01_68fd),
            (1_263_163_443, 1_269_211_443, 0x1c38_7f6f, 0x1d00_e1fd),
        ] {
            assert_eq!(adjusted(&net, bits, first, last), next);
        }
        for bad in [0, 0x0100_3456, 0x0200_0056, 0x0480_0000, 0x04923456, 0xff12_3456, 0x2101_0000, 0x0192_3456] {
            assert_eq!(Big::from_bits(bad), None, "{bad:x}");
        }
        for b in
            [0x0112_0000, 0x0212_3400, 0x0312_3456, 0x0412_3456, 0x0500_9234, 0x2012_3456, 0x207f_ffff, 0x1d00_ffff]
        {
            assert_eq!(Big::from_bits(b).unwrap().to_bits(), b, "{b:x}");
        }
        // One block of the easiest kind on the real network takes 2^32 and a little more.
        assert_eq!(Big::from_bits(0x1d00_ffff).unwrap().work(), Big([0x1_0001_0001, 0, 0, 0]));
        assert_eq!(Big::from_bits(0x207f_ffff).unwrap().work(), Big([2, 0, 0, 0]));
        assert_eq!(Big([u64::MAX; 4]).work(), Big([1, 0, 0, 0]));
        assert_eq!(Big([0; 4]).work(), Big([0; 4]), "2^256 doesn't fit, and no header has that target");
    }

    #[test]
    fn the_chain_with_the_most_work_counts() {
        let mut c = Chain::default();
        let first = Header(NET.start.1);
        let t = first.time();
        let line = |on: Header, n: u32, mark: u8| {
            let (mut v, mut on) = (vec![], on);
            for _ in 0..n {
                on = mine(&on, NET.easiest, on.time() + 600, [mark; 32]);
                v.push(on);
            }
            v
        };
        let a = line(first, 5, 1);
        for h in &a {
            assert_eq!(c.add(*h, LATER), Ok(true));
            assert_eq!(c.add(*h, LATER), Ok(false));
        }
        assert_eq!((c.tip(), c.at(5)), (5, Some(a[4].id())));
        let b = line(a[1], 4, 2);
        assert_eq!(c.add(b[1], LATER), Err(Bad::Loose));
        for h in &b[..3] {
            assert_eq!(c.add(*h, LATER), Ok(false), "as long as it isn't longer");
        }
        assert_eq!(c.height(&a[4].id()), Some(5));
        assert_eq!(c.add(b[3], LATER), Ok(true));
        assert_eq!(
            (c.tip(), c.height(&a[4].id()), c.height(&b[0].id()), c.height(&a[1].id())),
            (6, None, Some(3), Some(2))
        );
        assert_eq!(c.place(&a[4].id()), Some((5, [1; 32])));
        // The notes bring the same chain back.
        let notes: Vec<Vec<u8>> = c.changes().into_iter().map(|n| n.1).collect();
        assert!(c.changes().is_empty());
        let d = Chain::open(&notes);
        assert_eq!((d.tip(), d.at(6)), (6, c.at(6)));
        let mut half = notes.clone();
        half[0][80 * 4 + 10] ^= 1;
        assert_eq!(Chain::open(&half).tip(), 3);
        // What breaks a rule.
        let tip = b[3];
        let mut none = mine(&tip, NET.easiest, tip.time() + 1, [3; 32]);
        while Big::from_hash(&none.id()) <= Big::from_bits(NET.easiest).unwrap() {
            none.0[76] = none.0[76].wrapping_add(1);
        }
        assert_eq!(c.add(none, LATER), Err(Bad::Wrong), "no work");
        assert_eq!(c.add(mine(&tip, 0x2070_0000, tip.time() + 1, [3; 32]), LATER), Err(Bad::Wrong), "another target");
        assert_eq!(c.add(mine(&tip, NET.easiest, t, [3; 32]), LATER), Err(Bad::Wrong), "older than the ones before");
        let ahead = mine(&tip, NET.easiest, tip.time() + 10_000, [3; 32]);
        assert_eq!(c.add(ahead, tip.time().into()), Err(Bad::Future));
        assert_eq!(c.add(ahead, u64::from(tip.time()) + 3000), Ok(true), "and it is taken when the clock is right");
    }

    /// A chain that adjusts its target every eight blocks, as the real one does every 2016.
    #[test]
    fn the_target_has_to_follow_the_time() {
        let net = Net { every: 8, meant: 8 * 600, ..NET };
        let (mut c, mut on) = (Chain::new(net), Header(net.start.1));
        let mut last = net.easiest;
        for i in 1..=40u32 {
            let bits = c.next_bits(&c.all[&on.id()]).unwrap();
            if i % 8 == 0 {
                // Blocks came four times too fast, or faster. So the next target is a quarter.
                assert_eq!(Big::from_bits(bits).unwrap().0[3] >> 40, Big::from_bits(last).unwrap().0[3] >> 42, "{i}");
                assert_eq!(c.add(mine(&on, last, on.time() + 60, [0; 32]), LATER), Err(Bad::Wrong));
            } else {
                assert_eq!(bits, last);
            }
            last = bits;
            on = mine(&on, bits, on.time() + 60, [0; 32]);
            assert_eq!(c.add(on, LATER), Ok(true));
        }
        assert!(c.all[&on.id()].work > Big([1000, 0, 0, 0]));
    }

    #[test]
    fn a_trail_finds_its_way_back() {
        let (mut c, mut t, mut on) = (Chain::default(), Trail::default(), Header(NET.start.1));
        for _ in 0..600 {
            on = mine(&on, NET.easiest, on.time() + 600, [1; 32]);
            c.add(on, LATER).unwrap();
            t.go(c.tip(), on.id(), &c);
        }
        assert!(t.0.len() < 60, "{}", t.0.len());
        assert_eq!(t.at(&c), Some(600));
        for (back, most) in [(1, 1), (5, 1), (40, 8), (300, 64)] {
            let mut d = Chain::open(&[c.best.iter().skip(1).flat_map(|h| c.all[h].header.0).collect()]);
            let mut on = *d.header(&d.at(600 - back).unwrap()).unwrap();
            for _ in 0..=back {
                on = mine(&on, NET.easiest, on.time() + 600, [2; 32]);
                d.add(on, LATER).unwrap();
            }
            let at = t.at(&d).unwrap();
            assert!(at <= 600 - back && at + most >= 600 - back, "{back}: {at}");
        }
        assert!(c.locator().len() < 25);
    }
}
