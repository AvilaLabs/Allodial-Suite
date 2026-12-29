//! The key of a group and what is made from it. Whoever makes a new one writes it once for each member, in a row of boxes. From it each
//! member gets a row of keys of their own to write with, and it is forgotten.
//!
//! All members can work out all rows, so a block doesn't show who of them wrote it. The signatures in it do.

use super::chain::{Cid, Mid, State};
use crate::ratchet::Tag;
use crate::seal::{hash, open, pad, seal, unpad, Key, Pair, Point, Random};
use suite_core::crypto::BLOCK;
use suite_core::wire::{Reader, Writer};

const SALT: usize = 24;
/// What fits in a block.
pub const ROOM: usize = BLOCK - 16 - SALT - 16 - 2;
/// So many blocks in a row can be missed, and the next one is still recognized.
pub const AHEAD: u32 = 64;
/// So many keys stay behind the last one, for blocks that were lost at the host and put again.
pub const BEHIND: u32 = 32;

/// A key of the group, by the start of its hash.
pub type Eid = [u8; 8];

/// What goes along with a change, or alone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Boxes {
    pub once: Point,
    /// The hash of the key, so that nobody can be given another one without noticing.
    pub sum: [u8; 32],
    /// One for each member, in the order of the list.
    pub boxes: Vec<[u8; 32]>,
}

fn sum(group: &Cid, key: &Key) -> [u8; 32] {
    hash("group-key-sum", &[group, key])
}

fn mask(group: &Cid, at: &Cid, shared: &Key, once: &Point, to: &Point, i: usize) -> Key {
    hash("group-box", &[group, at, shared, once, to, &[i as u8]])
}

fn xor(a: &Key, b: &Key) -> Key {
    std::array::from_fn(|i| a[i] ^ b[i])
}

impl Boxes {
    /// `at` is the change that the list comes from, or the one before it. Whoever has a box key that isn't one gets a box that nobody can
    /// open, so that they can't keep the others from a new key.
    pub fn new(group: &Cid, at: &Cid, to: &[Point], random: Random) -> (Boxes, Key) {
        let mut key = [0; 32];
        random(&mut key);
        let once = Pair::new(random);
        let of = |(i, p): (usize, &Point)| {
            let shared = once.shared(p).unwrap_or_else(|| hash("no-box", &[&once.secret(), &[i as u8]]));
            xor(&key, &mask(group, at, &shared, &once.point, p, i))
        };
        let boxes = to.iter().enumerate().map(of).collect();
        (Boxes { once: once.point, sum: sum(group, &key), boxes }, key)
    }

    pub fn open(&self, group: &Cid, at: &Cid, i: usize, mine: &Pair) -> Option<Key> {
        let key = xor(self.boxes.get(i)?, &mask(group, at, &mine.shared(&self.once)?, &self.once, &mine.point, i));
        (sum(group, &key) == self.sum).then_some(key)
    }

    pub fn fits(&self, group: &Cid, key: &Key) -> bool {
        sum(group, key) == self.sum
    }

    pub fn id(&self) -> Eid {
        self.sum[..8].try_into().expect("8")
    }

    /// What the change signs.
    pub fn hash(&self) -> [u8; 32] {
        let mut w = Writer::default();
        self.write(&mut w);
        hash("group-boxes", &[&w.0])
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.once);
        w.raw(&self.sum);
        w.byte(self.boxes.len() as u8);
        self.boxes.iter().for_each(|b| w.raw(b));
    }

    pub fn read(r: &mut Reader) -> Option<Boxes> {
        let (once, sum, n) = (r.array()?, r.array()?, r.byte()?);
        Some(Boxes { once, sum, boxes: (0..n).map(|_| r.array()).collect::<Option<_>>()? })
    }
}

/// The keys that one member writes with, from some number on.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub who: Mid,
    pub generation: u32,
    key: Key,
    /// The number of `key`, and the one that comes next.
    from: u32,
    pub next: u32,
}

fn step(key: &Key) -> Key {
    hash("row-next", &[key])
}

fn tag_of(key: &Key) -> Tag {
    hash("row-tag", &[key])[..16].try_into().expect("16")
}

impl Row {
    fn new(group: &Cid, key: &Key, who: Mid, generation: u32, point: &Point) -> Row {
        Row { who, generation, key: hash("row", &[key, group, point]), from: 0, next: 0 }
    }

    fn at(&self, n: u32) -> Option<Key> {
        (self.from..=self.next + AHEAD).contains(&n).then(|| (self.from..n).fold(self.key, |k, _| step(&k)))
    }

    /// The tags that are looked for, so many ahead.
    pub fn tags(&self, ahead: u32) -> Vec<(Tag, u32)> {
        let mut key = self.key;
        (self.from..self.next + ahead.min(AHEAD))
            .map(|n| {
                let t = (tag_of(&key), n);
                key = step(&key);
                t
            })
            .collect()
    }

    /// This one is surely from its writer. The keys long before it are gone from now on.
    ///
    /// Any member can work out this row and put something under a later tag of it. So it only goes on for a block that the writer has
    /// signed as a whole, and until then the keys stay where they are.
    pub fn used(&mut self, n: u32, behind: u32) {
        self.next = self.next.max(n + 1);
        while self.from + behind < self.next {
            self.key = step(&self.key);
            self.from += 1;
        }
    }

    pub fn seal(&self, n: u32, plain: &[u8], random: Random) -> Option<Vec<u8>> {
        let key = self.at(n)?;
        let mut salt = [0; SALT];
        random(&mut salt);
        let mut block = [&tag_of(&key)[..], &salt].concat();
        block.extend(seal(&hash("row-block", &[&key, &salt]), &block, &pad(plain, ROOM + 2)));
        debug_assert_eq!(block.len(), BLOCK);
        Some(block)
    }

    pub fn open(&self, n: u32, block: &[u8]) -> Option<Vec<u8>> {
        let (front, sealed) = block.split_at_checked(16 + SALT)?;
        let plain = open(&hash("row-block", &[&self.at(n)?, &front[16..]]), front, sealed)?;
        unpad(&plain).map(<[u8]>::to_vec)
    }

    fn write(&self, w: &mut Writer) {
        w.raw(&self.who);
        w.num(self.generation.into());
        w.raw(&self.key);
        w.num(self.from.into());
        w.num(self.next.into());
    }

    fn read(r: &mut Reader) -> Option<Row> {
        Some(Row {
            who: r.array()?,
            generation: r.num()?.try_into().ok()?,
            key: r.array()?,
            from: r.num()?.try_into().ok()?,
            next: r.num()?.try_into().ok()?,
        })
    }
}

/// What is left of one key of the group.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Epoch {
    pub id: Eid,
    /// The change that says who has it. Zero for the one that a new phone speaks with before it is let in.
    pub roster: Cid,
    pub clock: u64,
    /// When this phone got it.
    pub since: u64,
    pub rows: Vec<Row>,
    /// Something was written under it.
    pub used: bool,
}

impl Epoch {
    pub fn new(group: &Cid, key: &Key, id: Eid, roster: Cid, s: &State, clock: u64, now: u64) -> Epoch {
        let rows = s.members.iter().map(|m| Row::new(group, key, m.id, m.generation, &m.key)).collect();
        Epoch { id, roster, clock, since: now, rows, used: false }
    }

    /// The secret by which somebody finds the group again.
    pub fn door(group: &Cid, key: &Key) -> Key {
        hash("group-door", &[group, key])
    }

    /// For a phone that knocked at a door. Everybody who knows the door can read what it says.
    pub fn at_door(group: &Cid, door: &Key, who: Mid, generation: u32, point: &Point, now: u64) -> Epoch {
        let key = hash("door-key", &[door, point]);
        let id = hash("door-epoch", &[door, point])[..8].try_into().expect("8");
        let rows = vec![Row::new(group, &key, who, generation, point)];
        Epoch { id, roster: [0; 32], clock: 0, since: now, rows, used: false }
    }

    pub fn row(&self, who: &Mid, generation: u32) -> Option<usize> {
        self.rows.iter().position(|r| r.who == *who && r.generation == generation)
    }

    pub fn has(&self, who: &Mid) -> bool {
        self.rows.iter().any(|r| r.who == *who)
    }

    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.id);
        w.raw(&self.roster);
        w.num(self.clock);
        w.num(self.since);
        w.byte(self.used.into());
        self.rows.iter().for_each(|r| r.write(&mut w));
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Epoch> {
        let mut r = Reader(b);
        let (id, roster) = (r.array()?, r.array()?);
        let (clock, since, used) = (r.num()?, r.num()?, r.byte()? == 1);
        let mut rows = vec![];
        while !r.is_empty() {
            rows.push(Row::read(&mut r)?);
        }
        Some(Epoch { id, roster, clock, since, rows, used })
    }
}

#[cfg(test)]
mod tests {
    use super::super::chain::tests::Dice;
    use super::*;

    #[test]
    fn everybody_opens_their_own_box_and_no_other() {
        let mut d = Dice(1);
        let pairs: Vec<Pair> = (0..5).map(|_| Pair::new(&mut |b| d.fill(b))).collect();
        let to: Vec<Point> = pairs.iter().map(|p| p.point).collect();
        let (group, at) = ([1; 32], [2; 32]);
        let (b, key) = Boxes::new(&group, &at, &to, &mut |b| d.fill(b));
        for (i, p) in pairs.iter().enumerate() {
            for k in 0..6 {
                assert_eq!(b.open(&group, &at, k, p), (i == k).then_some(key));
            }
            assert_eq!(b.open(&[3; 32], &at, i, p), None);
            assert_eq!(b.open(&group, &[3; 32], i, p), None);
        }
        let mut w = Writer::default();
        b.write(&mut w);
        assert_eq!(Boxes::read(&mut Reader(&w.0)), Some(b.clone()));
        // A wrong box is noticed by the one it is for, and only the change that signed it fits.
        let mut bad = b.clone();
        bad.boxes[2][0] ^= 1;
        assert_eq!(bad.open(&group, &at, 2, &pairs[2]), None);
        assert_ne!(bad.hash(), b.hash());
        // Somebody with a broken key is left out, and the others aren't.
        let (b, key) = Boxes::new(&group, &at, &[[0xff; 32], to[1]], &mut |b| d.fill(b));
        assert_eq!((b.open(&group, &at, 0, &pairs[0]), b.open(&group, &at, 1, &pairs[1])), (None, Some(key)));
    }

    #[test]
    fn a_row_goes_only_forward() {
        let mut d = Dice(2);
        let mut row = Row::new(&[1; 32], &[2; 32], [3; 8], 0, &[4; 32]);
        let mut reader = row.clone();
        for n in 0..400u32 {
            let block = row.seal(n, b"something", &mut |b| d.fill(b)).unwrap();
            row.used(n, 0);
            // One in three gets lost.
            if d.chance(33) {
                continue;
            }
            assert!(reader.tags(AHEAD).iter().any(|(t, i)| t[..] == block[..16] && *i == n));
            assert_eq!(reader.open(n, &block).unwrap(), b"something");
            for i in [0, 20, 41, 1023] {
                let mut b = block.clone();
                b[i] ^= 1;
                assert_eq!(reader.open(n, &b), None);
            }
            reader.used(n, BEHIND);
            // Whoever takes the row now can't open what was long before.
            assert_eq!(reader.at(n.saturating_sub(BEHIND)).is_some(), n < BEHIND);
            assert!(reader.at(n + 1 - BEHIND.min(n + 1)).is_some());
        }
        assert!(reader.seal(reader.next + AHEAD + 1, b"", &mut |b| d.fill(b)).is_none());
    }

    /// Two copies of the same notes write under the same number, and still with different keys.
    #[test]
    fn a_number_can_be_used_twice() {
        let mut d = Dice(3);
        let row = Row::new(&[1; 32], &[2; 32], [3; 8], 0, &[4; 32]);
        let (a, b) =
            (row.seal(0, b"one", &mut |b| d.fill(b)).unwrap(), row.seal(0, b"two", &mut |b| d.fill(b)).unwrap());
        assert_eq!(a[..16], b[..16]);
        let same = a[40..].iter().zip(&b[40..]).filter(|(x, y)| x == y).count();
        assert!(same < 30, "{same} bytes are the same");
        let mut reader = row.clone();
        assert_eq!(reader.open(0, &a).unwrap(), b"one");
        reader.used(0, BEHIND);
        assert_eq!(reader.open(0, &b).unwrap(), b"two");
    }
}
