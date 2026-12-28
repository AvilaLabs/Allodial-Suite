//! The Double Ratchet with sealed headers (Perrin and Marlinspike, 2016, section 4), with secp256k1 and
//! HMAC-SHA512. The names in there are given in brackets.
//!
//! Three things are different. The keys of a block also depend on 24 random bytes in it, so two copies of one state can't
//! use one key for two things. And a tag stands in front, made from the header key and the number, so that a reader can look
//! it up. And the first turn also mixes in the key that the one who began is known by, so nobody else can go on for them. That
//! is why the one who answers speaks first. To the host all of a block looks like random bytes.

use crate::seal::{halves, hash, open, pad, seal, unpad, Key, Pair, Point, Random};
use std::collections::{HashMap, HashSet};
use suite_core::crypto::BLOCK;
use suite_core::wire::{Reader, Writer};

pub type Tag = [u8; 16];
pub const SALT: usize = 24;
const HEAD: usize = 32 + 4 + 4 + 16;
const BODY: usize = BLOCK - 16 - SALT - HEAD - 16;
/// What fits in a block.
pub const ROOM: usize = BODY - 2;

/// So many blocks in a row can be lost, and the next one is still recognized. The writer never has more than half of this
/// on the way without having seen them at the host.
pub const WINDOW: u32 = 256;
/// Keys of blocks that were passed over are kept this long, in seconds, and no more than this many.
const KEEP: u64 = 30 * 86_400;
const KEEP_MOST: usize = 1000;
/// How far ahead of us a tag of our own is recognized.
const AHEAD: u32 = 32;

pub fn tag(head: &Key, n: u32) -> Tag {
    hash("tag", &[head, &n.to_be_bytes()])[..16].try_into().expect("16")
}

#[derive(Clone)]
struct Chain {
    key: Key,
    head: Key,
    n: u32,
}

impl Chain {
    fn next(&mut self) -> Key {
        let (chain, message) = halves(&self.key, &[1]);
        self.key = chain;
        self.n += 1;
        message
    }
}

/// A key that was passed over, for a block that may still come.
#[derive(Clone)]
struct Passed {
    tag: Tag,
    head: Key,
    key: Key,
    at: u64,
}

/// The tags that may come next in one chain.
#[derive(Clone, Default)]
struct Window {
    tags: HashMap<Tag, u32>,
    from: u32,
    to: u32,
}

impl Window {
    fn slide(&mut self, head: &Key, from: u32) {
        for n in self.from..from.min(self.to) {
            self.tags.remove(&tag(head, n));
        }
        for n in self.to.max(from)..from + WINDOW {
            self.tags.insert(tag(head, n), n);
        }
        (self.from, self.to) = (from, from + WINDOW);
    }

    fn new(head: &Key, from: u32) -> Window {
        let mut w = Window { from, to: from, ..Default::default() };
        w.slide(head, from);
        w
    }
}

/// What both sides have after a first exchange.
pub struct Start {
    pub root: Key,
    /// The header keys of the first chains, of the one who begins and of the one who answers.
    pub heads: [Key; 2],
}

#[derive(Clone)]
pub struct Ratchet {
    /// (RK)
    root: Key,
    /// (DHs)
    mine: Pair,
    /// (DHr)
    theirs: Point,
    /// (CKs, HKs, Ns)
    send: Chain,
    /// (CKr, HKr, Nr)
    recv: Option<Chain>,
    /// How many were sent in the chain before. (PN)
    before: u32,
    /// (NHKs, NHKr)
    next_send: Key,
    next_recv: Key,
    /// (MKSKIPPED)
    passed: Vec<Passed>,
    now: Window,
    next: Window,
    /// Our own next tags. If somebody else uses one, there is a copy of this state.
    ours: HashSet<Tag>,
    /// The key that we are known by, until our first turn has shown that we have it.
    known: Option<Pair>,
}

fn turn(root: &Key, secret: &Key) -> (Key, Key, Key) {
    let (root, chain) = halves(root, secret);
    let next = hash("next-head", &[&root, &chain]);
    (hash("root", &[&root]), chain, next)
}

/// What goes into the first turn: a secret between two keys made for this once, and one between the new key of the
/// one who answers and the known key of the one who began.
fn first_secret(once: Key, known: Key) -> Key {
    hash("first-turn", &[&once, &known])
}

impl Ratchet {
    /// The one who begins, and waits for the other one to speak. `theirs` is the key the other one is known by, `mine`
    /// was sent along, and `known` is the key we are known by.
    pub fn begin(s: &Start, mine: Pair, theirs: Point, known: &Pair) -> Option<Ratchet> {
        let (root, key, next_send) = turn(&s.root, &mine.shared(&theirs)?);
        let send = Chain { key, head: s.heads[0], n: 0 };
        let next = Window::new(&s.heads[1], 0);
        let (next_recv, now, passed) = (s.heads[1], Window::default(), vec![]);
        let ours = ours(&send, &next_send);
        let known = Some(known.clone());
        Some(Ratchet {
            root,
            mine,
            theirs,
            send,
            recv: None,
            before: 0,
            next_send,
            next_recv,
            passed,
            now,
            next,
            ours,
            known,
        })
    }

    /// The one who answers, with the key the other one began with and the one they are known by. It does its first turn right
    /// away and speaks first. Nothing is taken from the other one before they did theirs, since whoever has our own keys
    /// could have written it.
    pub fn answer(s: &Start, me: &Pair, theirs: Point, known: &Point, random: Random) -> Option<Ratchet> {
        let (root, _, next_recv) = turn(&s.root, &me.shared(&theirs)?);
        let mine = Pair::new(random);
        let (root, key, next_send) = turn(&root, &first_secret(mine.shared(&theirs)?, mine.shared(known)?));
        let send = Chain { key, head: s.heads[1], n: 0 };
        let (now, next) = (Window::default(), Window::new(&next_recv, 0));
        let (passed, ours) = (vec![], ours(&send, &next_send));
        Some(Ratchet {
            root,
            mine,
            theirs,
            send,
            recv: None,
            before: 0,
            next_send,
            next_recv,
            passed,
            now,
            next,
            ours,
            known: None,
        })
    }

    pub fn seal(&mut self, plain: &[u8], random: Random) -> Vec<u8> {
        let (n, head) = (self.send.n, self.send.head);
        let key = self.send.next();
        self.ours.remove(&tag(&head, n));
        self.ours.insert(tag(&head, n + AHEAD));
        let mut salt = [0; SALT];
        random(&mut salt);
        let header = [&self.mine.point[..], &self.before.to_be_bytes(), &n.to_be_bytes()].concat();
        let mut block = [&tag(&head, n)[..], &salt].concat();
        block.extend(seal(&hash("header", &[&head, &salt]), &block, &header));
        block.extend(seal(&hash("body", &[&key, &salt]), &block, &pad(plain, BODY)));
        debug_assert_eq!(block.len(), BLOCK);
        block
    }

    /// Whether this tag is one that the other side may use now.
    pub fn knows(&self, t: &Tag) -> bool {
        self.now.tags.contains_key(t) || self.next.tags.contains_key(t) || self.passed.iter().any(|p| p.tag == *t)
    }

    /// Whether it is one that we would use next. If somebody has used it already, there is another copy of this state,
    /// and it is further than we are.
    pub fn would_be_ours(&self, t: &Tag) -> bool {
        self.ours.contains(t)
    }

    /// Opens a block. Nothing changes here if it can't be opened.
    pub fn open(&mut self, block: &[u8], at: u64, random: Random) -> Option<Vec<u8>> {
        if block.len() != BLOCK {
            return None;
        }
        let t: Tag = block[..16].try_into().expect("16");
        let salt = &block[16..16 + SALT];
        let header = |head: &Key| -> Option<(Point, u32, u32)> {
            let h = open(&hash("header", &[head, salt]), &block[..16 + SALT], &block[16 + SALT..16 + SALT + HEAD])?;
            let mut r = Reader(&h);
            Some((r.array()?, u32::from_be_bytes(r.array()?), u32::from_be_bytes(r.array()?)))
        };
        let body = |key: &Key| {
            let (with, sealed) = block.split_at(16 + SALT + HEAD);
            unpad(&open(&hash("body", &[key, salt]), with, sealed)?).map(<[u8]>::to_vec)
        };
        if let Some(i) = self.passed.iter().position(|p| p.tag == t) {
            header(&self.passed[i].head)?;
            let plain = body(&self.passed[i].key)?;
            self.passed.remove(i);
            return Some(plain);
        }
        if let Some(&n) = self.now.tags.get(&t) {
            let mut chain = self.recv.clone()?;
            let (point, _, said) = header(&chain.head)?;
            if said != n || point != self.theirs {
                return None;
            }
            let mut passed = vec![];
            pass_over(&mut chain, n, at, &mut passed);
            let plain = body(&chain.next())?;
            self.now.slide(&chain.head, chain.n);
            self.recv = Some(chain);
            self.keep(passed, at);
            return Some(plain);
        }
        let &n = self.next.tags.get(&t)?;
        let (point, before, said) = header(&self.next_recv)?;
        if said != n {
            return None;
        }
        let mut passed = vec![];
        if let Some(old) = &mut self.recv.clone() {
            // They can't have sent more in there than we would have recognized.
            if before > old.n.saturating_add(WINDOW) {
                return None;
            }
            pass_over(old, before, at, &mut passed);
        }
        let mut secret = self.mine.shared(&point)?;
        if let Some(known) = &self.known {
            secret = first_secret(secret, known.shared(&point)?);
        }
        let (root, key, next_recv) = turn(&self.root, &secret);
        let mut chain = Chain { key, head: self.next_recv, n: 0 };
        pass_over(&mut chain, n, at, &mut passed);
        let plain = body(&chain.next())?;

        let mine = Pair::new(random);
        let (root, key, next_send) = turn(&root, &mine.shared(&point)?);
        self.before = self.send.n;
        self.send = Chain { key, head: self.next_send, n: 0 };
        (self.root, self.mine, self.theirs) = (root, mine, point);
        (self.next_send, self.next_recv) = (next_send, next_recv);
        self.now = Window::new(&chain.head, chain.n);
        self.next = Window::new(&next_recv, 0);
        (self.recv, self.known) = (Some(chain), None);
        self.ours = ours(&self.send, &self.next_send);
        self.keep(passed, at);
        Some(plain)
    }

    fn keep(&mut self, new: Vec<Passed>, at: u64) {
        self.passed.extend(new);
        self.passed.retain(|p| p.at + KEEP > at);
        let too_many = self.passed.len().saturating_sub(KEEP_MOST);
        self.passed.drain(..too_many);
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.root);
        w.raw(&self.mine.secret());
        w.raw(&self.theirs);
        for c in [Some(&self.send), self.recv.as_ref()] {
            w.byte(c.is_some().into());
            if let Some(c) = c {
                w.raw(&c.key);
                w.raw(&c.head);
                w.num(c.n.into());
            }
        }
        w.num(self.before.into());
        w.raw(&self.next_send);
        w.raw(&self.next_recv);
        w.num(self.passed.len() as u64);
        for p in &self.passed {
            w.raw(&p.tag);
            w.raw(&p.head);
            w.raw(&p.key);
            w.num(p.at);
        }
        w.bytes(&self.known.as_ref().map_or(vec![], |k| k.secret().to_vec()));
    }

    pub fn read(r: &mut Reader) -> Option<Ratchet> {
        let (root, mine, theirs) = (r.array()?, Pair::from(&r.array()?)?, r.array()?);
        let mut chain = || -> Option<Option<Chain>> {
            Some(if r.byte()? == 1 {
                Some(Chain { key: r.array()?, head: r.array()?, n: r.num()?.try_into().ok()? })
            } else {
                None
            })
        };
        let (send, recv) = (chain()??, chain()?);
        let (before, next_send, next_recv) = (r.num()?.try_into().ok()?, r.array()?, r.array()?);
        let passed = (0..r.num()?)
            .map(|_| Some(Passed { tag: r.array()?, head: r.array()?, key: r.array()?, at: r.num()? }))
            .collect::<Option<_>>()?;
        let known = r.bytes()?.try_into().ok().and_then(|k| Pair::from(&k));
        let now = recv.as_ref().map_or_else(Window::default, |c| Window::new(&c.head, c.n));
        let next = Window::new(&next_recv, 0);
        let ours = ours(&send, &next_send);
        Some(Ratchet { root, mine, theirs, send, recv, before, next_send, next_recv, passed, now, next, ours, known })
    }

    /// How many were sent since the last turn.
    pub fn sent(&self) -> u32 {
        self.send.n
    }
}

fn ours(send: &Chain, next: &Key) -> HashSet<Tag> {
    (send.n..send.n + AHEAD).map(|n| tag(&send.head, n)).chain((0..AHEAD).map(|n| tag(next, n))).collect()
}

fn pass_over(c: &mut Chain, to: u32, at: u64, out: &mut Vec<Passed>) {
    while c.n < to {
        let t = tag(&c.head, c.n);
        out.push(Passed { tag: t, head: c.head, key: c.next(), at });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dice(mut s: u64) -> impl FnMut(&mut [u8]) {
        move |b| {
            for x in b {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                *x = (s >> 24) as u8;
            }
        }
    }

    fn two(random: Random) -> (Ratchet, Ratchet) {
        let s = Start { root: [1; 32], heads: [[2; 32], [3; 32]] };
        let (first, known, other) = (Pair::new(random), Pair::new(random), Pair::new(random));
        let mut a = Ratchet::begin(&s, first.clone(), known.point, &other).unwrap();
        // Somebody who has b's keys can begin in a's name, and can't go on.
        let mut thief = Ratchet::begin(&s, first.clone(), known.point, &known).unwrap();
        let mut b = Ratchet::answer(&s, &known, first.point, &other.point, random).unwrap();
        assert_eq!(b.open(&thief.seal(b"I am a", random), 0, random), None);
        let hello = b.seal(b"hello", random);
        assert_eq!(thief.open(&hello, 0, random), None);
        a = copy(&a);
        assert_eq!(a.open(&hello, 0, random).unwrap(), b"hello");
        (a, b)
    }

    fn copy(r: &Ratchet) -> Ratchet {
        let mut w = Writer::default();
        r.write(&mut w);
        let mut read = Reader(&w.0);
        let out = Ratchet::read(&mut read).unwrap();
        assert!(read.is_empty());
        out
    }

    #[test]
    fn any_order_with_losses_and_restarts() {
        for seed in 1..60 {
            let mut random = dice(seed * 7919);
            let (mut a, mut b) = two(&mut random);
            let mut way: [Vec<(u32, Vec<u8>)>; 2] = [vec![], vec![]];
            let (mut n, mut got) = (0u32, 0);
            for _ in 0..400 {
                let mut d = [0; 3];
                random(&mut d);
                let side = usize::from(d[0] & 1);
                match d[1] % 5 {
                    0 | 1 => {
                        n += 1;
                        let who = if side == 0 { &mut a } else { &mut b };
                        way[side].push((n, who.seal(&n.to_be_bytes(), &mut random)));
                    }
                    2 | 3 if !way[side].is_empty() => {
                        let i = usize::from(d[2]) % way[side].len();
                        let (n, block) = way[side].remove(i);
                        let who = if side == 0 { &mut b } else { &mut a };
                        assert!(who.knows(&block[..16].try_into().unwrap()));
                        // A damaged one changes nothing.
                        let mut bad = block.clone();
                        bad[usize::from(d[2]) * 4] ^= 1;
                        assert_eq!(who.open(&bad, 0, &mut random), None);
                        assert_eq!(who.open(&block, 0, &mut random).unwrap(), n.to_be_bytes());
                        assert_eq!(who.open(&block, 0, &mut random), None, "twice");
                        got += 1;
                    }
                    _ if d[2] < 40 => {
                        way[side].pop();
                    }
                    _ => (a, b) = (copy(&a), copy(&b)),
                }
            }
            assert!(got > 50);
        }
    }

    #[test]
    fn a_stolen_state_reads_nothing_older_and_heals() {
        let mut random = dice(5);
        let (mut a, mut b) = two(&mut random);
        let mut seen = vec![];
        for i in 0..6u8 {
            let (from, to) = if i % 2 == 0 { (&mut a, &mut b) } else { (&mut b, &mut a) };
            let block = from.seal(&[i], &mut random);
            to.open(&block, 0, &mut random).unwrap();
            seen.push(block);
        }
        let (mut thief_a, mut thief_b) = (copy(&a), copy(&b));
        for block in &seen {
            assert!(thief_a.open(block, 0, &mut random).is_none() && thief_b.open(block, 0, &mut random).is_none());
        }
        // With b's state the thief reads on until both have written.
        let one = a.seal(b"one", &mut random);
        assert!(thief_b.clone().open(&one, 0, &mut random).is_some());
        thief_b.open(&one, 0, &mut random);
        b.open(&one, 0, &mut random).unwrap();
        let two = b.seal(b"two", &mut random);
        a.open(&two, 0, &mut random).unwrap();
        let three = a.seal(b"three", &mut random);
        assert!(thief_b.open(&three, 0, &mut random).is_none());
        assert_eq!(b.open(&three, 0, &mut random).unwrap(), b"three");
    }

    #[test]
    fn two_copies_never_seal_with_one_key() {
        let mut random = dice(9);
        let (mut a, _) = two(&mut random);
        let mut twin = copy(&a);
        let (x, y) = (a.seal(b"same", &mut random), twin.seal(b"same", &mut random));
        assert_eq!(x[..16], y[..16]);
        assert!(x[40..].chunks(16).zip(y[40..].chunks(16)).all(|(p, q)| p != q));
        let mut old = copy(&twin);
        a.seal(b"", &mut random);
        assert!(old.would_be_ours(&a.seal(b"", &mut random)[..16].try_into().unwrap()));
        assert!(!old.would_be_ours(&x[..16].try_into().unwrap()));
        old.seal(b"", &mut random);
    }
}
