//! What one computer tells the others, as one long row of bytes cut into records.
//!
//! Each block says where in the row its bytes belong and where the first record in it starts. A block that
//! went missing leaves a hole, the records after it can still be read, and the hole is asked for again.
//!
//! When a new computer takes over the number of one that is long gone, it goes on far behind the end of that
//! one's row and says everything again there. Each block says where its writer began, so whoever sees a later
//! beginning than it knows goes there and leaves the rest.

use crate::crypto::{sha256, BLOCK_ROOM};
use crate::wire::{Reader, Writer};
use std::collections::{BTreeMap, BTreeSet};

pub const HEAD: usize = 4 + 8;
const RECORD_MAX: usize = 1 << 20;
/// How far behind the end of the last writer's row the next one begins. Nobody ever writes that much.
pub const APART: u64 = 1 << 40;

pub fn record(payload: &[u8]) -> Vec<u8> {
    assert!(payload.len() <= RECORD_MAX);
    let mut r = (payload.len() as u32).to_be_bytes().to_vec();
    r.extend_from_slice(&sha256(payload)[..8]);
    r.extend_from_slice(payload);
    r
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub struct Seen {
    pub computer: u8,
    /// Everything before this has arrived.
    pub have: u64,
    /// The furthest anything has been seen. If it is more than `have`, there is a hole.
    pub top: u64,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Message {
    /// Where in the row its writer began.
    pub base: u64,
    pub at: u64,
    pub start: Option<usize>,
    pub bytes: Vec<u8>,
    pub seen: Vec<Seen>,
}

impl Message {
    /// The next message from `row`, which begins at `base`. This one begins at `at`, and `starts` are where
    /// records begin.
    pub fn next(row: &[u8], base: u64, starts: &BTreeSet<u64>, at: u64, seen: &[Seen]) -> Vec<u8> {
        let mut w = Writer::default();
        w.num(base);
        w.num(at - base);
        // A computer that hasn't been heard for long can be left out.
        let seen = &seen[..seen.len().min(12)];
        w.byte(seen.len() as u8);
        for s in seen {
            w.byte(s.computer);
            w.num(s.have);
            w.num(s.top);
        }
        let room = BLOCK_ROOM - w.0.len() - 2;
        let from = (at - base) as usize;
        let bytes = &row[from..row.len().min(from + room)];
        let start = starts.range(at..at + bytes.len() as u64).next().map_or(0, |s| s - at + 1);
        w.raw(&(start as u16).to_be_bytes());
        w.raw(bytes);
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Message> {
        let mut r = Reader(b);
        let base = r.num()?;
        let at = base.checked_add(r.num()?)?;
        let seen = (0..r.byte()?)
            .map(|_| Some(Seen { computer: r.byte()?, have: r.num()?, top: r.num()? }))
            .collect::<Option<_>>()?;
        let start = u16::from_be_bytes(r.array()?);
        at.checked_add(r.0.len() as u64)?;
        Some(Message { base, at, start: (start > 0).then(|| start as usize - 1), bytes: r.0.to_vec(), seen })
    }
}

/// Puts another computer's row together again.
#[derive(Clone, Default)]
pub struct Incoming {
    /// Everything in the lanes before this day has been read.
    pub day: u64,
    /// Stretches whose records have been used, in order and not touching.
    done: Vec<(u64, u64)>,
    waiting: BTreeMap<u64, Vec<u8>>,
    starts: BTreeSet<u64>,
    top: u64,
}

impl Incoming {
    pub fn new(day: u64, base: u64) -> Self {
        let done = if base > 0 { vec![(0, base)] } else { vec![] };
        Incoming { day, done, starts: BTreeSet::from([base]), top: base, ..Default::default() }
    }

    /// Somebody else writes here now, and says everything again from `base` on.
    pub fn go_to(&mut self, base: u64) {
        *self = Incoming::new(self.day, base);
    }

    pub fn feed(&mut self, m: &Message) {
        let end = m.at + m.bytes.len() as u64;
        self.top = self.top.max(end);
        if m.bytes.is_empty() || self.is_done(m.at, end) {
            return;
        }
        if let Some(s) = m.start {
            let s = m.at + s as u64;
            if !self.is_done(s, s + 1) {
                self.starts.insert(s);
            }
        }
        // Two copies of a folder can write different things at one place. What came first counts, since the
        // host may already have confirmed it.
        let low = m.at.saturating_sub(BLOCK_ROOM as u64);
        let known: Vec<(u64, u64)> = self.waiting.range(low..end).map(|(s, b)| (*s, s + b.len() as u64)).collect();
        let mut at = m.at;
        for (from, to) in known.into_iter().chain([(end, end)]) {
            if from > at {
                let part = &m.bytes[(at - m.at) as usize..(from - m.at) as usize];
                self.waiting.insert(at, part.to_vec());
            }
            at = at.max(to);
        }
    }

    /// Records that are complete, with where they begin and end. They stay until `used`.
    pub fn ready(&mut self) -> Vec<(u64, u64, Vec<u8>)> {
        let mut out = Vec::new();
        let mut look: Vec<u64> = self.starts.iter().copied().collect();
        while let Some(s) = look.pop() {
            let Some(head) = self.gather(s, HEAD) else { continue };
            let len = u32::from_be_bytes(head[..4].try_into().expect("four")) as usize;
            if len > RECORD_MAX {
                self.starts.remove(&s);
                continue;
            }
            let Some(all) = self.gather(s, HEAD + len) else { continue };
            if sha256(&all[HEAD..])[..8] != head[4..] {
                self.starts.remove(&s);
                continue;
            }
            let end = s + all.len() as u64;
            out.push((s, end, all[HEAD..].to_vec()));
            if !self.is_done(end, end + 1) && self.starts.insert(end) {
                look.push(end);
            }
        }
        out
    }

    pub fn used(&mut self, from: u64, to: u64) {
        self.starts.remove(&from);
        self.top = self.top.max(to);
        self.starts.insert(to);
        self.done.push((from, to));
        self.done.sort_unstable();
        let mut joined: Vec<(u64, u64)> = Vec::new();
        for &(a, b) in &self.done {
            match joined.last_mut() {
                Some(l) if a <= l.1 => l.1 = l.1.max(b),
                _ => joined.push((a, b)),
            }
        }
        self.done = joined;
        let old = std::mem::take(&mut self.waiting);
        self.waiting = old.into_iter().filter(|(a, b)| !self.is_done(*a, a + b.len() as u64)).collect();
        let starts = std::mem::take(&mut self.starts);
        self.starts = starts.into_iter().filter(|&s| !self.is_done(s, s + 1)).collect();
    }

    /// The record that begins here was said again, so it isn't needed.
    pub fn skip(&mut self, from: u64) {
        if let Some(head) = self.gather(from, HEAD) {
            let len = u32::from_be_bytes(head[..4].try_into().expect("four")) as u64;
            self.used(from, from + HEAD as u64 + len);
        }
    }

    fn is_done(&self, a: u64, b: u64) -> bool {
        self.done.iter().any(|&(x, y)| x <= a && b <= y)
    }

    fn gather(&self, from: u64, len: usize) -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity(len);
        while out.len() < len {
            let at = from + out.len() as u64;
            let low = at.saturating_sub(BLOCK_ROOM as u64);
            let (s, b) = self.waiting.range(low..=at).rev().find(|(s, b)| **s + b.len() as u64 > at)?;
            let b = &b[(at - s) as usize..];
            out.extend_from_slice(&b[..b.len().min(len - out.len())]);
        }
        Some(out)
    }

    /// Everything before this has been used.
    pub fn used_to(&self) -> u64 {
        self.done.first().filter(|d| d.0 == 0).map_or(0, |d| d.1)
    }

    /// Everything before this has arrived, used or not.
    pub fn have(&self) -> u64 {
        let mut at = self.used_to();
        loop {
            let low = at.saturating_sub(BLOCK_ROOM as u64);
            let part = self.waiting.range(low..=at).map(|(s, b)| s + b.len() as u64).max();
            let used = self.done.iter().filter(|d| d.0 <= at).map(|d| d.1).max();
            let next = part.max(used).unwrap_or(at);
            if next <= at {
                return at;
            }
            at = next;
        }
    }

    pub fn top(&self) -> u64 {
        self.top
    }

    /// Nothing is half read, so this is a place to start from after a restart.
    pub fn clean(&self) -> bool {
        self.waiting.is_empty() && self.done.len() <= 1 && self.used_to() == self.top
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_came_first_counts() {
        let starts = BTreeSet::from([0]);
        let first = [record(&[1; 300]), record(&[2; 1500])].concat();
        let other = [record(&[1; 300]), record(&[3; 1700])].concat();
        let mut i = Incoming::new(0, 0);
        let mut at = 0;
        while at < first.len() as u64 {
            let m = Message::read(&Message::next(&first, 0, &starts, at, &[])).unwrap();
            at += m.bytes.len() as u64;
            i.feed(&m);
            for from in [0, 200, 312, 900] {
                if from < at {
                    i.feed(&Message::read(&Message::next(&other[..at as usize], 0, &starts, from, &[])).unwrap());
                }
            }
        }
        let got: Vec<Vec<u8>> = i.ready().into_iter().map(|r| r.2).collect();
        assert_eq!(got, [vec![1; 300], vec![2; 1500]]);
    }

    #[test]
    fn a_hole_is_noticed_and_filled() {
        let mut row = Vec::new();
        let mut starts = BTreeSet::new();
        let payloads: Vec<Vec<u8>> = (0..40u8).map(|i| vec![i; 40 + i as usize * 60]).collect();
        for p in &payloads {
            starts.insert(row.len() as u64);
            row.extend(record(p));
        }
        let (mut at, mut messages) = (0, Vec::new());
        while at < row.len() as u64 {
            let m = Message::read(&Message::next(&row, 0, &starts, at, &[])).unwrap();
            at += m.bytes.len() as u64;
            messages.push(m);
        }
        for lost in 0..messages.len() {
            let mut i = Incoming::new(0, 0);
            let mut got = BTreeMap::new();
            let take = |i: &mut Incoming, got: &mut BTreeMap<u64, Vec<u8>>| {
                for (a, b, p) in i.ready() {
                    got.insert(a, p);
                    i.used(a, b);
                }
            };
            for (n, m) in messages.iter().enumerate() {
                if n != lost {
                    i.feed(m);
                    take(&mut i, &mut got);
                }
            }
            if lost + 1 < messages.len() {
                assert!(got.len() < 40 && i.have() < i.top(), "hole {lost} not noticed");
                assert_eq!(i.have(), messages[lost].at);
            }
            i.feed(&messages[lost]);
            take(&mut i, &mut got);
            assert_eq!(got.into_values().collect::<Vec<_>>(), payloads);
            assert!(i.clean());
        }
    }
}
