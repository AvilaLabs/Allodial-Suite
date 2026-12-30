//! One session with one person: the ratchet, and on top of it a row of bytes in each direction that arrives whole.
//!
//! The bytes are records, each with its length in front. A block says where its bytes belong, up to where we have
//! theirs, and up to where we have read the lane. Bytes are sent again if the host doesn't show their block, or if the other one has
//! read past the block and doesn't have them. As a last resort they are sent again after a long time.

use crate::pool::Place;
use crate::ratchet::{Ratchet, Tag, ROOM, WINDOW};
use crate::seal::{hash, Random};
use crate::what::RECORD_MOST;
use std::collections::{BTreeMap, VecDeque};
use suite_core::slhdsa;
use suite_core::wire::{Reader, Writer};

/// How many blocks may be on the way before the first of them is confirmed.
const FLYING: usize = WINDOW as usize / 2;
/// How much may wait for a missing part.
const HELD_MOST: usize = 256 * 1024;
/// Send again without evidence after this many times the usual pause between blocks, doubled each time.
const SLOW: u64 = 360;
/// After so many of these it may be that the two sides don't understand each other any more, and a new session is due.
const STALE: u8 = 3;

/// A record that the other one hasn't confirmed. `no` is 0 for one that only concerns the session.
#[derive(Clone)]
pub struct Waiting {
    pub no: u64,
    /// With the length in front.
    pub bytes: Vec<u8>,
}

impl Waiting {
    pub fn new(no: u64, record: &[u8]) -> Waiting {
        let mut w = Writer::default();
        w.bytes(record);
        Waiting { no, bytes: w.0 }
    }

    /// Whether this is the row that says who has signed for our key. Nothing else that isn't numbered is as long.
    pub fn is_row(&self) -> bool {
        self.no == 0 && self.bytes.len() > slhdsa::SIGNATURE
    }
}

#[derive(Clone)]
struct Fly {
    tag: Tag,
    from: u64,
    len: u64,
    at: u64,
    tries: u8,
    seen: Option<Place>,
}

#[derive(Clone)]
pub struct Session {
    pub ratchet: Ratchet,
    /// We heard them in this session, so they have it too.
    pub sure: bool,
    /// Where the first record that waits begins, and what they have.
    first: u64,
    have: u64,
    next: u64,
    again: Vec<(u64, u64, u8)>,
    flying: Vec<Fly>,
    /// Up to where we have theirs, the unfinished record before that, and what came too early.
    got: u64,
    part: Vec<u8>,
    held: BTreeMap<u64, Vec<u8>>,
    /// They don't know yet what we have.
    pub owe: bool,
    /// Something is missing in what they send here, so nothing more of it is taken. A new session puts it right.
    pub skewed: bool,
    peer_read: Place,
    /// Up to where they were rung for in this session. It isn't written down.
    rang: u64,
    /// A running hash of all records before `first`, and of all of theirs that are complete.
    sent_sum: Sum,
    got_sum: Sum,
}

type Sum = [u8; 8];

fn sum(before: &Sum, record: &[u8]) -> Sum {
    hash("stream", &[before, record])[..8].try_into().expect("eight")
}

/// What a block brought.
#[derive(Default)]
pub struct Brought {
    pub records: Vec<Vec<u8>>,
    /// Up to this record they have everything.
    pub confirmed: Option<u64>,
    /// They have something else than we sent. There was another copy of our notes, and this session is of no use any more.
    pub split: bool,
    /// Somebody calls. This isn't part of the row.
    pub bell: Option<Vec<u8>>,
}

impl Session {
    pub fn new(ratchet: Ratchet, sure: bool) -> Session {
        Session {
            ratchet,
            sure,
            first: 0,
            have: 0,
            next: 0,
            again: vec![],
            flying: vec![],
            got: 0,
            part: vec![],
            held: BTreeMap::new(),
            owe: sure,
            skewed: false,
            peer_read: 0,
            rang: 0,
            sent_sum: [0; 8],
            got_sum: [0; 8],
        }
    }

    /// Up to where it may be sent. What stands after our row waits until they have it. They don't take anything from a key that they can't check
    /// yet, and would confirm it all the same.
    fn end(&self, queue: &VecDeque<Waiting>) -> u64 {
        let upto = queue.iter().position(Waiting::is_row).map_or(queue.len(), |i| i + 1);
        self.first + queue.iter().take(upto).map(|w| w.bytes.len() as u64).sum::<u64>()
    }

    /// Whether nothing was sent yet, so that something can still go in front.
    pub fn is_fresh(&self) -> bool {
        self.next == 0
    }

    /// Whether there is something to send, and whether more than a confirmation.
    pub fn wants(&self, queue: &VecDeque<Waiting>) -> bool {
        self.owe || self.has_more(queue)
    }

    /// Whether there is something to send that isn't only a confirmation.
    pub fn has_more(&self, queue: &VecDeque<Waiting>) -> bool {
        self.flying.len() < FLYING && (!self.again.is_empty() || self.next < self.end(queue))
    }

    pub fn seal(&mut self, queue: &VecDeque<Waiting>, read: Place, now: u64, random: Random) -> (Tag, Vec<u8>) {
        let mut w = self.front(read);
        let n = self.ratchet.sent();
        let mut parts = vec![];
        while self.flying.len() + parts.len() < FLYING {
            // An offset and a length take 11 bytes at most, as nobody sends 2^56 bytes.
            let room = ROOM.saturating_sub(w.0.len() + 11) as u64;
            if room == 0 {
                break;
            }
            let (from, len, tries) = if let Some((from, len, tries)) = self.again.pop() {
                // They may have a part of it from a ring.
                let has = self.have.saturating_sub(from).min(len);
                let (from, len) = (from + has, len - has);
                if len == 0 {
                    continue;
                }
                if len > room {
                    self.again.push((from + room, len - room, tries));
                }
                (from, len.min(room), tries)
            } else {
                let len = (self.end(queue) - self.next).min(room);
                self.next += len;
                (self.next - len, len, 0)
            };
            if len == 0 {
                break;
            }
            w.num(from);
            w.bytes(&self.slice(queue, from, len));
            parts.push((from, len, tries));
        }
        self.owe = false;
        let block = self.ratchet.seal(&w.0, random);
        debug_assert_eq!(self.ratchet.sent(), n + 1);
        let tag: Tag = block[..16].try_into().expect("16");
        self.flying.extend(parts.iter().map(|(from, len, tries)| Fly {
            tag,
            from: *from,
            len: *len,
            at: now,
            tries: *tries,
            seen: None,
        }));
        (tag, block)
    }

    /// What each block begins with: what we have of theirs.
    fn front(&self, read: Place) -> Writer {
        let mut w = Writer::default();
        w.num(self.got);
        w.num(self.part.len() as u64);
        w.raw(&self.got_sum);
        w.num(read);
        let held: Vec<(u64, u64)> = self.held.iter().take(4).map(|(o, b)| (*o, b.len() as u64)).collect();
        w.num(held.len() as u64);
        for (o, len) in held {
            w.num(o - self.got);
            w.num(len);
        }
        w
    }

    /// A block that hands them all they haven't confirmed, or what came since the last ring, or if neither fits, `notice`. It doesn't go through
    /// the lane, so all of it is still sent there.
    pub fn ring(&mut self, queue: &VecDeque<Waiting>, read: Place, notice: &[u8], random: Random) -> Vec<u8> {
        let (mut w, end) = (self.front(read), self.end(queue));
        let room = ROOM.saturating_sub(w.0.len() + 11) as u64;
        let fits = |from: &u64| (self.first..end).contains(from) && end - from <= room;
        let from = [self.have, self.rang].into_iter().find(fits);
        if let Some(from) = from {
            w.num(from);
            w.bytes(&self.slice(queue, from, end - from));
            // They may confirm it before it was in the lane.
            if self.next < end {
                self.again.push((self.next, end - self.next, 0));
                self.again.sort_by_key(|a| std::cmp::Reverse(a.0));
                self.next = end;
            }
        }
        self.rang = end;
        self.ratchet.seal(if from.is_some() { &w.0 } else { notice }, random)
    }

    /// Whether there is something of theirs here that makes no whole yet, because a part is missing.
    pub(crate) fn lacks(&self) -> bool {
        !self.held.is_empty() || !self.part.is_empty()
    }

    fn slice(&self, queue: &VecDeque<Waiting>, from: u64, len: u64) -> Vec<u8> {
        let (mut at, mut out) = (self.first, vec![]);
        for w in queue {
            let end = at + w.bytes.len() as u64;
            let (a, b) = (from.max(at), (from + len).min(end));
            if a < b {
                out.extend_from_slice(&w.bytes[(a - at) as usize..(b - at) as usize]);
            }
            at = end;
        }
        out
    }

    /// One of our own blocks was read back.
    pub fn seen(&mut self, tag: &Tag, at: Place) -> bool {
        let mut any = false;
        for f in self.flying.iter_mut().filter(|f| f.tag == *tag) {
            f.seen.get_or_insert(at);
            any = true;
        }
        any
    }

    /// After all of the lane was read. What the host doesn't show by now is lost, except for a block that
    /// is still being put there.
    pub fn look(&mut self, putting: Option<&Tag>, now: u64, pace: u64) -> bool {
        let (again, have, read) = (&mut self.again, self.have, self.peer_read);
        let before = again.len();
        self.flying.retain(|f| {
            if f.from + f.len <= have {
                return false;
            }
            let lost = match f.seen {
                None => putting != Some(&f.tag),
                Some(p) => read > p || now > f.at.saturating_add((SLOW * pace.max(1)) << f.tries.min(6)),
            };
            if lost {
                let slow = f.seen.is_some_and(|p| read <= p);
                again.push((f.from, f.len, f.tries.saturating_add(slow.into())));
            }
            !lost
        });
        again.sort_by_key(|a| std::cmp::Reverse(a.0));
        again.len() != before
    }

    /// Nothing was confirmed for hours, although it was at the host.
    pub fn stale(&self) -> bool {
        self.sure && self.again.iter().any(|a| a.2 >= STALE)
    }

    pub fn open(&mut self, block: &[u8], now: u64, queue: &mut VecDeque<Waiting>, random: Random) -> Option<Brought> {
        let plain = self.ratchet.open(block, now, random)?;
        let mut out = Brought::default();
        // It is really from them. If it makes no sense, their program is broken, and there is nothing to do about it.
        self.sure = true;
        if let Some(b) = plain.strip_prefix(&crate::bell::MARK) {
            out.bell = Some(b.to_vec());
            return Some(out);
        }
        let _ = self.take(&plain, queue, &mut out);
        Some(out)
    }

    fn take(&mut self, plain: &[u8], queue: &mut VecDeque<Waiting>, out: &mut Brought) -> Option<()> {
        let mut r = Reader(plain);
        let (have, part, their_sum, read) = (r.num()?, r.num()?, r.array::<8>()?, r.num()?);
        let whole = have.checked_sub(part)?;
        // What an older block says is known already.
        if whole >= self.first {
            let (mut n, mut at, mut s) = (0, self.first, self.sent_sum);
            while at < whole && n < queue.len() {
                s = sum(&s, &queue[n].bytes);
                at += queue[n].bytes.len() as u64;
                n += 1;
            }
            if at != whole || s != their_sum || have > self.next {
                out.split = true;
                return None;
            }
            (self.first, self.sent_sum) = (at, s);
            for w in queue.drain(..n).filter(|w| w.no > 0) {
                out.confirmed = Some(w.no);
            }
        }
        self.peer_read = self.peer_read.max(read);
        self.have = self.have.max(have);
        for _ in 0..r.num()?.min(4) {
            let (from, len) = (have.checked_add(r.num()?)?, r.num()?);
            let to = from.checked_add(len)?;
            self.flying.retain(|f| f.from < from || f.from + f.len > to);
        }
        let done = self.have;
        self.flying.retain(|f| f.from + f.len > done);
        self.again.retain(|a| a.0 + a.1 > done);
        while !r.is_empty() {
            let (from, bytes) = (r.num()?, r.bytes()?);
            self.owe = true;
            self.hold(from, bytes, &mut out.records)?;
        }
        Some(())
    }

    fn hold(&mut self, from: u64, bytes: &[u8], records: &mut Vec<Vec<u8>>) -> Option<()> {
        let end = from.checked_add(bytes.len() as u64)?;
        if end <= self.got {
            return Some(());
        }
        let skip = self.got.saturating_sub(from);
        let (from, bytes) = (from + skip, &bytes[skip as usize..]);
        if from > self.got {
            let held: usize = self.held.values().map(Vec::len).sum();
            if from - self.got < HELD_MOST as u64 && held + bytes.len() <= HELD_MOST {
                let old = self.held.entry(from).or_default();
                if old.len() < bytes.len() {
                    *old = bytes.to_vec();
                }
            }
            return Some(());
        }
        self.part.extend_from_slice(bytes);
        self.got = end;
        while let Some((from, bytes)) = self.held.pop_first() {
            if from > self.got {
                self.held.insert(from, bytes);
                break;
            }
            let skip = (self.got - from) as usize;
            if skip < bytes.len() {
                self.part.extend_from_slice(&bytes[skip..]);
                self.got += (bytes.len() - skip) as u64;
            }
        }
        loop {
            let mut r = Reader(&self.part);
            let Some(len) = r.num() else {
                // 10 bytes are enough for any number.
                return (self.part.len() < 10).then_some(());
            };
            if len > RECORD_MOST as u64 {
                // Nothing that comes after it can be found any more. It is taken, and leads nowhere.
                self.part.clear();
                return None;
            }
            let Some(record) = r.raw(len as usize) else { return Some(()) };
            records.push(record.to_vec());
            let used = self.part.len() - r.0.len();
            self.got_sum = sum(&self.got_sum, &self.part[..used]);
            self.part.drain(..used);
        }
    }

    /// Whether the host shows all of this record and of those before it.
    pub fn reached(&self, queue: &VecDeque<Waiting>, no: u64) -> bool {
        let upto: u64 = queue.iter().take_while(|w| w.no <= no).map(|w| w.bytes.len() as u64).sum();
        upto <= self.at_host()
    }

    /// The last record of the queue for which `reached` holds.
    pub fn host_has(&self, queue: &VecDeque<Waiting>) -> Option<u64> {
        let (mut upto, there) = (0, self.at_host());
        let with = |w: &&Waiting| {
            upto += w.bytes.len() as u64;
            upto <= there
        };
        queue.iter().take_while(with).last().map(|w| w.no)
    }

    /// Up to which byte of the queue the host has everything.
    fn at_host(&self) -> u64 {
        let open = self.flying.iter().filter(|f| f.seen.is_none()).map(|f| f.from).min();
        [open, self.again.last().map(|a| a.0)].into_iter().flatten().fold(self.next, u64::min) - self.first
    }

    pub fn write(&self, w: &mut Writer) {
        self.ratchet.write(w);
        w.byte(self.sure.into());
        w.byte(self.owe.into());
        w.raw(&self.sent_sum);
        w.raw(&self.got_sum);
        for n in [self.first, self.have, self.next, self.got, self.peer_read] {
            w.num(n);
        }
        w.num(self.again.len() as u64);
        for (a, b, c) in &self.again {
            w.num(*a);
            w.num(*b);
            w.byte(*c);
        }
        w.num(self.flying.len() as u64);
        for f in &self.flying {
            w.raw(&f.tag);
            for n in [f.from, f.len, f.at, f.seen.map_or(0, |p| p + 1)] {
                w.num(n);
            }
            w.byte(f.tries);
        }
        w.bytes(&self.part);
        w.num(self.held.len() as u64);
        for (o, b) in &self.held {
            w.num(*o);
            w.bytes(b);
        }
    }

    pub fn read(r: &mut Reader) -> Option<Session> {
        let mut s = Session::new(Ratchet::read(r)?, r.byte()? == 1);
        s.owe = r.byte()? == 1;
        (s.sent_sum, s.got_sum) = (r.array()?, r.array()?);
        for n in [&mut s.first, &mut s.have, &mut s.next, &mut s.got, &mut s.peer_read] {
            *n = r.num()?;
        }
        s.again = (0..r.num()?).map(|_| Some((r.num()?, r.num()?, r.byte()?))).collect::<Option<_>>()?;
        for _ in 0..r.num()? {
            let (tag, from, len, at, seen) = (r.array()?, r.num()?, r.num()?, r.num()?, r.num()?);
            s.flying.push(Fly { tag, from, len, at, tries: r.byte()?, seen: seen.checked_sub(1) });
        }
        s.part = r.bytes()?.to_vec();
        s.held = (0..r.num()?).map(|_| Some((r.num()?, r.bytes()?.to_vec()))).collect::<Option<_>>()?;
        Some(s)
    }
}
