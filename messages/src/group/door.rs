//! The way back into a group for a phone that replaced another one, or that was away for longer than the host keeps anything. An
//! invitation link is the same with a door of its own.
//!
//! A door is a secret. Whoever knows it can put one block there that says who they are. Any member can answer with how the group is now,
//! and only the one who asked can open that. The one who asks knows the group, which is the hash of its first word, and every word after
//! that one is signed. So somebody else who knows the door can't show them another group. They could keep quiet about the last words, so
//! whoever came back goes on asking until they have heard more than half of the others.

use super::list::{Card, Cid, Mid};
use super::row::ROOM;
use crate::pool::DAY;
use crate::ratchet::Tag;
use crate::seal::{hash, open, pad, seal, signed, unpad, Key, Pair, Point, Random};
use crate::tree::Renewal;
use std::collections::{BTreeMap, HashSet};
use suite_core::crypto::BLOCK;
use suite_core::wire::{Reader, Writer};

/// So many names a knock can have on one day.
const SLOTS: u8 = 4;
const SALT: usize = 24;
/// An answer has at most this many slices.
pub const SLICES_MOST: usize = 4000;
const SLICE: usize = ROOM - 32 - 4;
/// The rest of a knock needs the room too. Slices behind these are just sent again.
const BITS_MOST: usize = 125;
/// How long until somebody knocks again, at first and at most.
const AGAIN: u64 = 1200;
const AGAIN_MOST: u64 = DAY / 2;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Who {
    /// A member. With a new phone, `proof` is the first of the two signatures for its key. The second one doesn't fit into a block. It comes with
    /// the first word that the new phone says, and before that it isn't in the list.
    Back { by: Mid, generation: u32, key: Point, box_key: Point, proof: Option<Renewal> },
    /// Somebody with a link asks to join.
    Ask(Card),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Knock {
    /// The answer is sealed for this.
    pub once: Point,
    pub who: Who,
    /// Whose answer they have a part of, and which slices of it, a bit for each.
    pub have: Option<(Point, Vec<u8>)>,
}

pub fn link_door(group: &Cid, secret: &Key) -> Key {
    hash("link-door", &[group, secret])
}

fn knock_tag(door: &Key, day: u64, slot: u8) -> Tag {
    hash("knock-tag", &[door, &day.to_be_bytes(), &[slot]])[..16].try_into().expect("16")
}

/// Under which names somebody can knock today, or could yesterday.
pub fn knock_tags(door: &Key, day: u64) -> Vec<Tag> {
    [day.saturating_sub(1), day].iter().flat_map(|d| (0..SLOTS).map(|s| knock_tag(door, *d, s))).collect()
}

fn block(tag: Tag, key: impl Fn(&[u8]) -> Key, plain: &[u8], random: Random) -> Vec<u8> {
    let mut salt = [0; SALT];
    random(&mut salt);
    let front = [&tag[..], &salt].concat();
    let sealed = seal(&key(&salt), &front, &pad(plain, ROOM + 2));
    debug_assert_eq!(front.len() + sealed.len(), BLOCK);
    [front, sealed].concat()
}

fn unblock(b: &[u8], key: impl Fn(&[u8]) -> Key) -> Option<Vec<u8>> {
    let (front, sealed) = b.split_at_checked(16 + SALT)?;
    let plain = open(&key(&front[16..]), front, sealed)?;
    unpad(&plain).map(<[u8]>::to_vec)
}

impl Knock {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.once);
        let (h, bits) = self.have.clone().unwrap_or_default();
        w.raw(&h);
        w.bytes(&bits);
        match &self.who {
            Who::Back { by, generation, key, box_key, proof } => {
                w.byte(0);
                w.raw(by);
                w.num((*generation).into());
                w.raw(key);
                w.raw(box_key);
                w.bytes(proof.as_ref().map_or(&[], |p| &p[..]));
            }
            Who::Ask(card) => {
                w.byte(1);
                card.write(&mut w);
            }
        }
        w.0
    }

    fn read(r: &mut Reader) -> Option<Knock> {
        let (once, h, bits) = (r.array()?, r.array()?, r.bytes()?.to_vec());
        let who = match r.byte()? {
            0 => Who::Back {
                by: r.array()?,
                generation: r.num()?.try_into().ok()?,
                key: r.array()?,
                box_key: r.array()?,
                proof: r.bytes()?.try_into().ok(),
            },
            1 => Who::Ask(Card::read(r)?),
            _ => return None,
        };
        Some(Knock { once, who, have: (h != [0; 32]).then_some((h, bits)) })
    }

    fn key(&self) -> &Point {
        match &self.who {
            Who::Back { key, .. } => key,
            Who::Ask(card) => &card.key,
        }
    }

    pub fn seal(&self, door: &Key, me: &Pair, now: u64, random: Random) -> (Tag, Vec<u8>) {
        let mut plain = self.write();
        plain.extend(me.sign(&hash("knock", &[door, &plain]), random));
        let mut slot = [0];
        random(&mut slot);
        let tag = knock_tag(door, now / DAY, slot[0] % SLOTS);
        (tag, block(tag, |salt| hash("knock-block", &[door, salt]), &plain, random))
    }

    /// What somebody says at this door, if it is signed with the key that they speak of.
    pub fn open(door: &Key, b: &[u8]) -> Option<Knock> {
        let plain = unblock(b, |salt| hash("knock-block", &[door, salt]))?;
        let mut r = Reader(&plain);
        let k = Knock::read(&mut r)?;
        let front = plain.len() - r.0.len();
        let signature = r.array()?;
        signed(k.key(), &hash("knock", &[door, &plain[..front]]), &signature).then_some(k)
    }
}

/// The names of the slices of an answer. Those who know the door can work them out too, and see that somebody has answered.
fn answer_tag(door: &Key, once: &Point, i: usize) -> Tag {
    hash("answer-tag", &[door, once, &(i as u16).to_be_bytes()])[..16].try_into().expect("16")
}

pub fn answer_tags(door: &Key, once: &Point) -> HashSet<Tag> {
    (0..SLICES_MOST).map(|i| answer_tag(door, once, i)).collect()
}

fn answer_key(door: &Key, once: &Point, salt: &[u8]) -> Key {
    hash("answer-block", &[door, once, salt])
}

fn two(n: usize) -> [u8; 2] {
    (n as u16).to_be_bytes()
}

/// Which slice it is, how many there are, and what it says.
fn parts(b: &[u8]) -> Option<(usize, usize, &[u8])> {
    let ([a, b, c, d], rest) = b.split_first_chunk()?;
    Some((u16::from_be_bytes([*a, *b]).into(), u16::from_be_bytes([*c, *d]).into(), rest))
}

/// An answer that a member gives, slice by slice.
#[derive(Clone, Debug)]
pub struct Answer {
    pub door: Key,
    pub once: Point,
    pub from: Point,
    slices: Vec<Vec<u8>>,
}

impl Answer {
    pub fn new(door: &Key, once: &Point, welcome: &[u8], random: Random) -> Option<Answer> {
        let mine = Pair::new(random);
        let key = hash("answer", &[door, &mine.shared(once)?, &mine.point, once]);
        let sealed = seal(&key, once, welcome);
        let slices: Vec<Vec<u8>> = sealed.chunks(SLICE).map(<[u8]>::to_vec).collect();
        (slices.len() <= SLICES_MOST).then_some(Answer { door: *door, once: *once, from: mine.point, slices })
    }

    pub fn len(&self) -> usize {
        self.slices.len()
    }

    pub fn is_empty(&self) -> bool {
        self.slices.is_empty()
    }

    pub fn block(&self, i: usize, random: Random) -> (Tag, Vec<u8>) {
        let tag = answer_tag(&self.door, &self.once, i);
        let plain = [&self.from[..], &two(i), &two(self.slices.len()), &self.slices[i]].concat();
        (tag, block(tag, |salt| answer_key(&self.door, &self.once, salt), &plain, random))
    }
}

/// Whose answer a slice belongs to, which one it is and how many there are.
pub fn answer_from(door: &Key, once: &Point, b: &[u8]) -> Option<(Point, usize, usize)> {
    let plain = unblock(b, |salt| answer_key(door, once, salt))?;
    let (from, rest) = plain.split_first_chunk()?;
    let (i, n, _) = parts(rest)?;
    Some((*from, i, n))
}

/// Which slices there are, and how many it takes.
type Got = (usize, BTreeMap<usize, Vec<u8>>);
/// Parts of so many answers are kept.
const ANSWERS_MOST: usize = 32;

/// The one who stands at the door and waits.
pub struct Caller {
    pub group: Cid,
    pub door: Key,
    pub who: Who,
    once: Pair,
    /// Under which names an answer comes.
    tags: HashSet<Tag>,
    next: u64,
    wait: u64,
    /// The last one that got something is at the end.
    got: Vec<(Point, Got)>,
}

impl Caller {
    pub fn new(group: Cid, door: Key, who: Who, random: Random) -> Caller {
        let once = Pair::new(random);
        let tags = answer_tags(&door, &once.point);
        Caller { group, door, who, once, tags, next: 0, wait: AGAIN, got: vec![] }
    }

    pub fn is_due(&self, now: u64) -> bool {
        self.next <= now
    }

    /// Whether nobody answered for almost a day.
    pub fn is_alone(&self, now: u64) -> bool {
        self.wait == AGAIN_MOST && self.is_due(now) && self.got.is_empty()
    }

    pub fn knock(&mut self, me: &Pair, now: u64, random: Random) -> (Tag, Vec<u8>) {
        let most = self.got.iter().max_by_key(|(h, g)| (g.1.len(), *h));
        let have = most.map(|(h, (n, got))| {
            let mut bits = vec![0; n.div_ceil(8).min(BITS_MOST)];
            got.keys().filter(|i| **i < BITS_MOST.min(n.div_ceil(8)) * 8).for_each(|i| bits[i / 8] |= 1 << (i % 8));
            (*h, bits)
        });
        let k = Knock { once: self.once.point, who: self.who.clone(), have };
        (self.next, self.wait) = (now + self.wait, (self.wait * 2).min(AGAIN_MOST));
        k.seal(&self.door, me, now, random)
    }

    pub fn knows(&self, tag: &Tag) -> bool {
        self.tags.contains(tag)
    }

    /// Takes a slice. When an answer is whole, it is what a member gave. Whether it is true has to be looked at.
    pub fn block(&mut self, b: &[u8]) -> Option<Vec<u8>> {
        let once = self.once.point;
        let plain = unblock(b, |salt| answer_key(&self.door, &once, salt))?;
        let (from, rest) = plain.split_first_chunk::<32>()?;
        let (i, n, slice) = parts(rest)?;
        if i >= n || n > SLICES_MOST {
            return None;
        }
        let at = self.got.iter().position(|(h, _)| h == from);
        let mut one = at.map_or_else(|| (*from, (n, BTreeMap::new())), |k| self.got.remove(k));
        // Somebody who knows the door can send anything, but not without end.
        if self.got.len() >= ANSWERS_MOST {
            self.got.remove(0);
        }
        let got = &mut one.1 .1;
        if one.1 .0 != n {
            return None;
        }
        got.entry(i).or_insert_with(|| slice.to_vec());
        if got.len() < n {
            self.got.push(one);
            return None;
        }
        let sealed: Vec<u8> = got.values().flatten().copied().collect();
        let key = hash("answer", &[&self.door, &self.once.shared(from)?, from, &once]);
        open(&key, &once, &sealed)
    }

    pub fn write(&self, w: &mut Writer) {
        let k = Knock { once: self.once.point, who: self.who.clone(), have: None };
        w.raw(&self.group);
        w.raw(&self.door);
        w.raw(&self.once.secret());
        w.bytes(&k.write());
        w.num(self.next);
        w.num(self.wait);
        w.num(self.got.len() as u64);
        for (from, (n, got)) in &self.got {
            w.raw(from);
            w.num(*n as u64);
            w.num(got.len() as u64);
            for (i, b) in got {
                w.num(*i as u64);
                w.bytes(b);
            }
        }
    }

    pub fn read(r: &mut Reader) -> Option<Caller> {
        let (group, door, once) = (r.array()?, r.array()?, Pair::from(&r.array()?)?);
        let k = Knock::read(&mut Reader(r.bytes()?))?;
        let (next, wait, mut got) = (r.num()?, r.num()?, vec![]);
        for _ in 0..r.num()? {
            let (from, n) = (r.array()?, r.num()? as usize);
            let slices = (0..r.num()?).map(|_| Some((r.num()? as usize, r.bytes()?.to_vec())));
            got.push((from, (n, slices.collect::<Option<_>>()?)));
        }
        let tags = answer_tags(&door, &once.point);
        Some(Caller { group, door, who: k.who, once, tags, next, wait, got })
    }
}

#[cfg(test)]
mod tests {
    use super::super::list::tests::Dice;
    use super::*;

    #[test]
    fn an_answer_comes_in_any_order_and_from_several() {
        let mut d = Dice(1);
        let me = Pair::new(&mut |b| d.fill(b));
        let who = Who::Back { by: [1; 8], generation: 2, key: me.point, box_key: [3; 32], proof: Some([4; 96]) };
        let mut c = Caller::new([7; 32], [8; 32], who, &mut |b| d.fill(b));
        let (tag, b) = c.knock(&me, 5 * DAY, &mut |b| d.fill(b));
        assert!(knock_tags(&[8; 32], 5).contains(&tag) && knock_tags(&[8; 32], 6).contains(&tag));
        let k = Knock::open(&[8; 32], &b).unwrap();
        assert_eq!((&k.who, &k.have), (&c.who, &None));
        assert_eq!(Knock::open(&[6; 32], &b), None);
        for i in 0..b.len() {
            let mut x = b.clone();
            x[i] ^= 1;
            assert_eq!(Knock::open(&[8; 32], &x), None);
        }
        let texts = [vec![1; 9000], vec![2; 5000]];
        let mut answers = vec![];
        for t in &texts {
            answers.push(Answer::new(&k_door(), &k.once, t, &mut |b| d.fill(b)).unwrap());
        }
        let mut all: Vec<(usize, usize)> = (0..2).flat_map(|a| (0..answers[a].len()).map(move |i| (a, i))).collect();
        for i in (1..all.len()).rev() {
            all.swap(i, d.below(i + 1));
        }
        let mut out = vec![];
        for (a, i) in all {
            let (tag, b) = answers[a].block(i, &mut |b| d.fill(b));
            assert!(c.knows(&tag));
            assert_eq!(answer_from(&k_door(), &k.once, &b), Some((answers[a].from, i, answers[a].len())));
            out.extend(c.block(&b));
            // The next knock says what is still missing.
            let k = Knock::open(&k_door(), &c.knock(&me, 5 * DAY, &mut |b| d.fill(b)).1).unwrap();
            assert!(k.have.is_none_or(|(_, b)| b.iter().map(|x| x.count_ones()).sum::<u32>() > 0));
            let mut w = Writer::default();
            c.write(&mut w);
            c = Caller::read(&mut Reader(&w.0)).unwrap();
        }
        out.sort();
        assert_eq!(out, texts);
    }

    #[test]
    fn somebody_asks_with_a_link() {
        let mut d = Dice(2);
        let [owner, me, boxes] = std::array::from_fn(|_| Pair::new(&mut |b| d.fill(b)));
        let name = "x".repeat(64);
        let card =
            Card::new(&[7; 32], (owner.point, [0; 32]), &me, "chat/group/1", &name, boxes.point, &mut |b| d.fill(b));
        let mut c = Caller::new([7; 32], k_door(), Who::Ask(card.clone()), &mut |b| d.fill(b));
        let (_, b) = c.knock(&me, 5 * DAY, &mut |b| d.fill(b));
        assert_eq!(Knock::open(&k_door(), &b).map(|k| k.who), Some(Who::Ask(card)));
    }

    fn k_door() -> Key {
        [8; 32]
    }
}
