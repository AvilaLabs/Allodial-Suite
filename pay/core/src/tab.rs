//! A list that two people keep together about who owes whom. It never moves money.
//!
//! Each of the two has a row. Only its owner adds to it, and nothing in it is changed or taken out. Both phones have both rows, and the sum is
//! worked out from them and from the payments in the chain each time. No rule asks which of two things came first when they were written by
//! different people, so it doesn't matter when something arrives.
//!
//! What goes to whom and how a payment for the tab is made is in `purse`.

use crate::keys::Mark;
use crate::note::Note;
use std::collections::{BTreeMap, BTreeSet};
use suite_core::crypto::{sha256, th};
use suite_core::wire::{Reader, Writer};

/// When a row has so many entries, a new tab begins. There is a little room after that to say no and to settle.
pub const ROW_MOST: usize = 20_000;
const END: usize = ROW_MOST + 200;
/// In bytes, for one line.
pub const NOTE_MOST: usize = 120;
pub const LINE_MOST: u64 = 100_000_000;
/// How many entries lie together in the notes. Only the last of these pieces is written again when something is added.
const PIECE: usize = 64;
/// The largest part of a row that goes into one record.
const PART_MOST: usize = 30_000;

/// A random number for each entry, so that it counts once when it had to move.
pub type Nr = [u8; 8];

/// What is in a row. The words are those of the one whose row it is.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Entry {
    /// "I'm fine with up to so much, each way."
    Limit(u64),
    /// "You owe me so much", or "I owe you", if it isn't `to_me`.
    Line { to_me: bool, amount: u64, note: String, at: u64 },
    /// "I don't agree to that line", which is mine or yours, or "I do after all".
    Word { mine: bool, line: Nr, yes: bool },
    /// "I've been through both lists, and through yours up to here." After that it's too late for a word about what was there.
    Through(u32),
    /// "This is what was left on the tab before this one."
    Before { to_me: bool, amount: u64 },
    /// From a program that is newer than this one.
    Other(u8, Vec<u8>),
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) struct One {
    pub id: Nr,
    pub what: Entry,
    /// Only the one who wrote it can make and check it.
    pub mark: Mark,
    /// When this phone got it. The other side doesn't have this.
    pub got: u64,
}

impl One {
    /// What both sides have of it, without the mark.
    fn bytes(&self) -> Vec<u8> {
        let mut b = Writer::default();
        let kind = match &self.what {
            Entry::Limit(most) => {
                most.put(&mut b);
                1
            }
            Entry::Line { to_me, amount, note, at } => {
                (*to_me, *amount, *at).put(&mut b);
                note.put(&mut b);
                2
            }
            Entry::Word { mine, line, yes } => {
                (*mine, *line, *yes).put(&mut b);
                3
            }
            Entry::Through(n) => {
                n.put(&mut b);
                4
            }
            Entry::Before { to_me, amount } => {
                (*to_me, *amount).put(&mut b);
                5
            }
            Entry::Other(kind, body) => {
                b.raw(body);
                *kind
            }
        };
        let mut w = Writer::default();
        w.byte(kind);
        w.raw(&self.id);
        w.bytes(&b.0);
        w.0
    }

    fn write(&self, w: &mut Writer) {
        w.raw(&self.bytes());
        w.raw(&self.mark);
    }

    /// There is only one way to write an entry. So two phones that have the same one have the same hash.
    fn read(r: &mut Reader) -> Option<One> {
        let all = r.0;
        let (kind, id) = (r.byte()?, r.array()?);
        let body = r.bytes().filter(|b| b.len() <= 1_000)?;
        let long = all.len() - r.0.len();
        let mut b = Reader(body);
        let what = match kind {
            1 => Entry::Limit(Note::get(&mut b)?),
            2 => {
                let (to_me, amount, at) = Note::get(&mut b)?;
                let note: String = Note::get(&mut b)?;
                if !(1..=LINE_MOST).contains(&amount) || note.len() > NOTE_MOST {
                    return None;
                }
                Entry::Line { to_me, amount, note, at }
            }
            3 => {
                let (mine, line, yes) = Note::get(&mut b)?;
                Entry::Word { mine, line, yes }
            }
            4 => Entry::Through(Note::get(&mut b)?),
            5 => {
                let (to_me, amount) = Note::get(&mut b)?;
                if amount > 2 * ROW_MOST as u64 * LINE_MOST {
                    return None;
                }
                Entry::Before { to_me, amount }
            }
            k => Entry::Other(k, std::mem::take(&mut b.0).to_vec()),
        };
        let one = One { id, what, mark: r.array()?, got: 0 };
        (b.is_empty() && one.bytes() == all[..long]).then_some(one)
    }
}

/// Entries as they go through the conversation.
#[cfg(test)]
pub(crate) fn write_some(ones: &[One]) -> Vec<u8> {
    let mut w = Writer::default();
    ones.iter().for_each(|o| o.write(&mut w));
    w.0
}

pub(crate) fn read_some(b: &[u8]) -> Option<Vec<One>> {
    let mut r = Reader(b);
    let mut out = vec![];
    while !r.is_empty() {
        out.push(One::read(&mut r)?);
    }
    Some(out)
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) struct Row {
    ones: Vec<One>,
    /// The hash of the first so many entries, beginning with none.
    hashes: Vec<[u8; 32]>,
}

impl Row {
    fn new(round: u32) -> Row {
        Row { ones: vec![], hashes: vec![th("allodial-suite/v0/pay/tab", &[&round.to_be_bytes()])] }
    }

    pub fn len(&self) -> usize {
        self.ones.len()
    }

    /// How long it is, and its hash.
    pub fn end(&self) -> (u32, [u8; 32]) {
        (self.len() as u32, self.hashes[self.len()])
    }

    pub fn hash(&self, n: u32) -> Option<&[u8; 32]> {
        self.hashes.get(n as usize)
    }

    fn push(&mut self, one: One) {
        self.hashes.push(sha256(&[&self.hashes[self.len()][..], &one.bytes(), &one.mark].concat()));
        self.ones.push(one);
    }

    fn cut(&mut self, n: usize) -> Vec<One> {
        self.hashes.truncate(n + 1);
        self.ones.split_off(n)
    }

    /// From one entry on, in parts that fit into records: where each begins, the hash of what is before it, and the entries.
    pub fn parts(&self, from: u32) -> Vec<(u32, [u8; 32], Vec<u8>)> {
        let mut out: Vec<(u32, [u8; 32], Vec<u8>)> = vec![];
        for n in (from as usize).min(self.len())..self.len() {
            let mut w = Writer::default();
            self.ones[n].write(&mut w);
            match out.last_mut().filter(|p| p.2.len() + w.0.len() <= PART_MOST) {
                Some(p) => p.2.extend(w.0),
                None => out.push((n as u32, self.hashes[n], w.0)),
            }
        }
        out
    }

    fn last<T>(&self, f: impl Fn(&Entry) -> Option<T>) -> Option<T> {
        self.ones.iter().rev().find_map(|o| f(&o.what))
    }
}

/// Makes and checks the marks of this phone. The parts are everything that a mark says.
pub(crate) trait Marks {
    fn mark(&self, parts: &[&[u8]]) -> Mark;
    fn ours(&self, parts: &[&[u8]], mark: &Mark) -> bool;
}

/// What came of something that the other side sent.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Came {
    /// So many entries that weren't there before.
    New(usize),
    /// Something is missing before it.
    Gap,
    /// It doesn't go together with what is there, from this entry on.
    Differs(u32),
    /// They say that we wrote it, and we didn't.
    NotOurs,
    TooMany,
}

/// A line as it is shown.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Line {
    pub mine: bool,
    pub id: Nr,
    /// They owe it to us.
    pub to_me: bool,
    pub amount: u64,
    pub note: String,
    /// When it was written, as the one says who wrote it, and when this phone got it if it is theirs.
    pub at: u64,
    pub got: u64,
    /// We said no to it, and they did.
    pub no: [bool; 2],
    /// It is too late for us to say something about it.
    pub fixed: bool,
    /// It is theirs, and we haven't looked at it. Or it is ours, and their phone hasn't said that it has it.
    pub new: bool,
}

impl Line {
    pub fn counts(&self) -> bool {
        self.no == [false, false]
    }

    /// What it changes for us.
    pub fn worth(&self) -> i64 {
        if self.to_me {
            self.amount as i64
        } else {
            -(self.amount as i64)
        }
    }
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Tab {
    /// The first tab with somebody is 0. A new one begins when a row is full, or when both have lost their phones.
    pub round: u32,
    pub(crate) mine: Row,
    pub(crate) theirs: Row,
    /// How much of our row they have, as they say, and how much of it was sent to them.
    pub(crate) has: u32,
    pub(crate) told: u32,
    /// How much of their row the person has looked at.
    pub looked: u32,
}

impl Tab {
    pub(crate) fn new(round: u32) -> Tab {
        Tab { round, mine: Row::new(round), theirs: Row::new(round), has: 0, told: 0, looked: 0 }
    }

    /// How long our row and theirs are, with their hashes. On the other phone it is the other way round.
    pub fn ends(&self) -> [(u32, [u8; 32]); 2] {
        [self.mine.end(), self.theirs.end()]
    }

    /// Everything in a row, in its order.
    pub fn entries(&self, mine: bool) -> impl Iterator<Item = (&Nr, &Entry)> {
        self.row(mine).ones.iter().map(|o| (&o.id, &o.what))
    }

    fn row(&self, mine: bool) -> &Row {
        if mine {
            &self.mine
        } else {
            &self.theirs
        }
    }

    fn mark(&self, k: &impl Marks, who: &[u8; 32], n: usize, one: &One) -> Mark {
        k.mark(&[who, &self.round.to_be_bytes(), &(n as u32).to_be_bytes(), &self.mine.hashes[n], &one.bytes()])
    }

    /// `who` is what stays the same for this person on every phone. Without it a line for one could be shown to us by another.
    pub(crate) fn add(&mut self, k: &impl Marks, who: &[u8; 32], id: Nr, what: Entry) {
        let mut one = One { id, what, mark: Mark::default(), got: 0 };
        one.mark = self.mark(k, who, self.mine.len(), &one);
        self.mine.push(one);
    }

    pub(crate) fn full(&self) -> bool {
        self.mine.len().max(self.theirs.len()) >= ROW_MOST
    }

    pub(crate) fn has_room(&self) -> bool {
        self.mine.len() < END
    }

    /// Something of their row. What came first counts, so nothing takes the place of an entry that is there.
    pub(crate) fn hear(&mut self, from: u32, before: &[u8; 32], ones: Vec<One>, now: u64) -> Came {
        match self.theirs.hash(from) {
            None => return Came::Gap,
            Some(h) if h != before => return Came::Differs(0),
            Some(_) => {}
        }
        let mut new = 0;
        for (n, mut one) in (from as usize..).zip(ones) {
            if let Some(have) = self.theirs.ones.get(n) {
                one.got = have.got;
                if *have != one {
                    return Came::Differs(n as u32);
                }
            } else if n >= END {
                return Came::TooMany;
            } else {
                one.got = now;
                self.theirs.push(one);
                new += 1;
            }
        }
        Came::New(new)
    }

    /// They give back something of our row, which this phone may have forgotten. It only takes what has our mark at this place. If both went on
    /// from the same entry, theirs comes first, since they have it already, and what only we have goes to the end.
    pub(crate) fn back(
        &mut self,
        k: &impl Marks,
        who: &[u8; 32],
        from: u32,
        before: &[u8; 32],
        ones: Vec<One>,
    ) -> Came {
        match self.mine.hash(from) {
            None => return Came::Gap,
            Some(h) if h != before => return Came::Differs(0),
            Some(_) => {}
        }
        let (mut tail, mut new, mut end) = (vec![], 0, from);
        let mut wrong = None;
        for (n, one) in (from as usize..).zip(ones) {
            if self.mine.ones.get(n) != Some(&one) {
                let parts: &[&[u8]] =
                    &[who, &self.round.to_be_bytes(), &(n as u32).to_be_bytes(), &self.mine.hashes[n], &one.bytes()];
                if n >= END || !k.ours(parts, &one.mark) {
                    wrong = Some(Came::NotOurs);
                    break;
                }
                if n < self.mine.len() {
                    tail = self.mine.cut(n);
                }
                self.mine.push(one);
                new += 1;
            }
            end = n as u32 + 1;
        }
        if new > 0 {
            self.has = end;
            self.told = end;
            let have: BTreeSet<Nr> = self.mine.ones.iter().map(|o| o.id).collect();
            for one in tail {
                // What they had gone through was another list.
                if !have.contains(&one.id) && !matches!(one.what, Entry::Through(_)) && self.has_room() {
                    self.add(k, who, one.id, one.what);
                }
            }
        }
        self.has = self.has.max(end);
        wrong.unwrap_or(Came::New(new))
    }

    /// The limits of both. The tab goes on as long as both have said one.
    pub fn limits(&self) -> [Option<u64>; 2] {
        [true, false].map(|m| self.row(m).last(|e| if let Entry::Limit(l) = e { Some(*l) } else { None }))
    }

    pub fn limit(&self) -> Option<u64> {
        let [a, b] = self.limits();
        Some(a?.min(b?))
    }

    /// What each has said about the tab before, as it is for us: the last word of both.
    pub fn said_before(&self) -> [Option<i64>; 2] {
        [true, false].map(|m| self.befores(m).last().map(|b| b.1))
    }

    /// Where it is, how much it is for us, and its number.
    fn befores(&self, mine: bool) -> Vec<(usize, i64, Nr)> {
        let one = |(n, o): (usize, &One)| match o.what {
            Entry::Before { to_me, amount } => Some((n, if to_me == mine { 1 } else { -1 } * amount as i64, o.id)),
            _ => None,
        };
        self.row(mine).ones.iter().enumerate().filter_map(one).collect()
    }

    /// What was left before, once both have said the same. If they agreed more than once, the first time counts, so nobody can change it alone.
    fn before(&self) -> Option<i64> {
        let theirs = self.befores(false);
        let pairs = self.befores(true).into_iter().flat_map(|a| {
            let same = theirs.iter().filter(move |b| b.1 == a.1);
            same.map(move |b| ((a.0.max(b.0), a.0.min(b.0), a.2.min(b.2)), a.1))
        });
        pairs.min().map(|p| p.1)
    }

    /// Both have agreed to it.
    pub fn open(&self) -> bool {
        self.limit().is_some() && (self.round == 0 || self.before().is_some())
    }

    /// All lines, as both see them. None if one of the two uses something that this program doesn't know. Then a sum could be wrong.
    pub fn lines(&self) -> Option<Vec<Line>> {
        let mut out: Vec<Line> = vec![];
        // By whose it is and its number. If somebody uses one twice, the first counts.
        let mut at: BTreeMap<(bool, Nr), (usize, usize)> = BTreeMap::new();
        for mine in [true, false] {
            for (n, o) in self.row(mine).ones.iter().enumerate() {
                match &o.what {
                    Entry::Other(..) => return None,
                    Entry::Line { to_me, amount, note, at: when } => {
                        if at.contains_key(&(mine, o.id)) {
                            continue;
                        }
                        at.insert((mine, o.id), (n, out.len()));
                        out.push(Line {
                            mine,
                            id: o.id,
                            to_me: *to_me == mine,
                            amount: *amount,
                            note: crate::purse::clean(note),
                            at: *when,
                            got: o.got,
                            no: [false; 2],
                            fixed: false,
                            new: n >= if mine { self.has } else { self.looked } as usize,
                        });
                    }
                    _ => {}
                }
            }
        }
        for by in [true, false] {
            // How far they are bound, in their own row and in the other one.
            let (mut own, mut other) = (0, 0);
            for (n, o) in self.row(by).ones.iter().enumerate() {
                match o.what {
                    Entry::Through(k) => (own, other) = (n, other.max(k as usize)),
                    Entry::Word { mine, line, yes } => {
                        let Some((place, i)) = at.get(&(by == mine, line)) else { continue };
                        if *place >= if mine { own } else { other } {
                            out[*i].no[usize::from(!by)] = !yes;
                        }
                    }
                    _ => {}
                }
            }
            if by {
                for ((mine, _), (n, i)) in &at {
                    out[*i].fixed = *n < if *mine { own } else { other };
                }
            }
        }
        Some(out)
    }

    /// What they owe us by the lines, without the payments. Below zero we owe them.
    pub fn sum(&self) -> Option<i64> {
        let lines = self.lines()?;
        Some(self.before().unwrap_or(0) + lines.iter().filter(|l| l.counts()).map(Line::worth).sum::<i64>())
    }

    // ---- notes ----

    pub(crate) fn notes(&self, name: &str) -> Vec<(String, Vec<u8>)> {
        let mut w = Writer::default();
        w.byte(1);
        (self.has, self.told, self.looked).put(&mut w);
        let ((a, b), (c, d)) = (self.mine.end(), self.theirs.end());
        (a, b).put(&mut w);
        (c, d).put(&mut w);
        let mut out = vec![(format!("pay/b/{name}"), w.0)];
        for (side, row) in [("a", &self.mine), ("b", &self.theirs)] {
            for (n, piece) in row.ones.chunks(PIECE).enumerate() {
                let mut w = Writer::default();
                for o in piece {
                    o.write(&mut w);
                    w.num(o.got);
                }
                out.push((format!("pay/r/{name}/{side}/{n:03}"), w.0));
            }
        }
        out
    }

    pub(crate) fn read(notes: &BTreeMap<String, Vec<u8>>, name: &str, round: u32) -> Option<Tab> {
        let mut t = Tab::new(round);
        let mut r = Reader(notes.get(&format!("pay/b/{name}"))?);
        r.byte().filter(|v| *v == 1)?;
        (t.has, t.told, t.looked) = Note::get(&mut r)?;
        let ends: [(u32, [u8; 32]); 2] = [Note::get(&mut r)?, Note::get(&mut r)?];
        r.is_empty().then_some(())?;
        for (side, end) in [("a", ends[0]), ("b", ends[1])] {
            let row = if side == "a" { &mut t.mine } else { &mut t.theirs };
            for n in 0..(end.0 as usize).div_ceil(PIECE) {
                let mut r = Reader(notes.get(&format!("pay/r/{name}/{side}/{n:03}"))?);
                while !r.is_empty() {
                    let mut one = One::read(&mut r)?;
                    one.got = r.num()?;
                    row.push(one);
                }
            }
            (row.end() == end).then_some(())?;
        }
        Some(t)
    }
}

/// What the sealed list at the server keeps about a tab, in 40 bytes. It shows after a lost phone whether the other side has given everything back.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Listed {
    pub round: u32,
    /// How many entries were in our row and in theirs, and the beginning of the hash of each.
    pub long: [u32; 2],
    pub hash: [[u8; 8]; 2],
    pub sum: i64,
    pub at: u32,
}

impl Listed {
    pub fn write(&self) -> [u8; 40] {
        let mut b = vec![];
        b.extend(self.round.to_be_bytes());
        self.long.iter().for_each(|n| b.extend(n.to_be_bytes()));
        self.hash.iter().for_each(|h| b.extend(h));
        b.extend(self.sum.to_be_bytes());
        b.extend(self.at.to_be_bytes());
        b.try_into().expect("40 bytes")
    }

    pub fn read(b: &[u8; 40]) -> Listed {
        let n = |i: usize| u32::from_be_bytes(b[i..i + 4].try_into().expect("four"));
        let h = |i: usize| b[i..i + 8].try_into().expect("eight");
        Listed { round: n(0), long: [n(4), n(8)], hash: [h(12), h(20)], sum: i64::from_be_bytes(h(28)), at: n(36) }
    }

    /// Whether our row and theirs still have all that they had then.
    pub fn whole(&self, t: Option<&Tab>) -> [bool; 2] {
        let one = |mine: bool| {
            let (n, h) = (self.long[usize::from(!mine)], self.hash[usize::from(!mine)]);
            match t.filter(|t| t.round == self.round) {
                Some(t) => t.row(mine).hash(n).is_some_and(|x| x[..8] == h),
                None => n == 0,
            }
        };
        [one(true), one(false)]
    }
}

pub(crate) fn listed(t: &Tab, sum: i64, at: u32) -> Listed {
    let ((a, x), (b, y)) = (t.mine.end(), t.theirs.end());
    let short = |h: [u8; 32]| h[..8].try_into().expect("eight");
    Listed { round: t.round, long: [a, b], hash: [short(x), short(y)], sum, at }
}
