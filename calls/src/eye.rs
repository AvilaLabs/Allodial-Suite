//! The picture as it comes in: parts become pictures, lost ones are repaired, and they go to the decoder in an order that it can use.

use crate::log::Log;
use crate::mend::Mender;
use crate::wire::Piece;
use crate::{Time, MS};
use std::collections::{BTreeMap, VecDeque};

/// The most pictures that wait for something.
const WAIT: usize = 90;

/// A picture for the decoder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shown {
    pub number: u32,
    pub key: bool,
    /// When it was taken, in milliseconds of the voice.
    pub time: u32,
    pub codec: u8,
    pub bytes: Vec<u8>,
}

struct Part {
    pieces: Vec<Option<Vec<u8>>>,
    left: usize,
    key: bool,
    spare: bool,
    back: u8,
    time: u32,
    codec: u8,
    since: Time,
}

#[derive(Default)]
pub struct Eye {
    mender: Mender,
    parts: BTreeMap<u32, Part>,
    /// The last picture that went to the decoder, and the last ones that others can build on.
    done: Option<u32>,
    bases: VecDeque<u32>,
    ready: VecDeque<Shown>,
    /// Nothing can be decoded before a whole one comes.
    blind: bool,
    pub taken: u64,
    /// Packets that only a repair brought.
    pub mended: u64,
    /// The newest packet so far, and when the last one came.
    newest: u32,
    now: Time,
    pub log: Log,
}

impl Eye {
    pub fn piece(&mut self, id: u32, bytes: &[u8], now: Time) {
        let got = self.mender.packet(id, bytes);
        self.mended += got.len().saturating_sub(1) as u64;
        let late = id < self.newest;
        self.newest = self.newest.max(id);
        self.place(got, now, late.into());
    }

    pub fn repair(&mut self, seed: u16, first: u32, count: u8, bytes: &[u8], now: Time) {
        let got = self.mender.repair(seed, first, count.into(), bytes);
        self.mended += got.len() as u64;
        self.place(got, now, 2);
    }

    fn place(&mut self, got: Vec<(u32, Vec<u8>)>, now: Time, how: u64) {
        self.now = now;
        for (i, (_, b)) in got.into_iter().enumerate() {
            let Some(p) = Piece::read(&b) else { continue };
            // What came too late, or claims to be from another time.
            if self.done.is_some_and(|d| p.picture <= d || (p.picture - d > 3000 && !p.key)) {
                continue;
            }
            let count = usize::from(p.count);
            let part = self.parts.entry(p.picture).or_insert_with(|| Part {
                pieces: vec![None; count],
                left: count,
                key: p.key,
                spare: p.spare,
                back: p.back,
                time: p.time,
                codec: p.codec,
                since: now,
            });
            if part.pieces.len() == count && part.pieces[usize::from(p.index)].is_none() {
                part.pieces[usize::from(p.index)] = Some(p.bytes);
                part.left -= 1;
                if part.left == 0 {
                    // The first is the packet itself, and what follows a repair has made.
                    let how = if i > 0 { 2 } else { how };
                    let bytes = part.pieces.iter().flatten().map(Vec::len).sum::<usize>() as u64;
                    let (number, first) = (p.picture.into(), part.since);
                    self.log.add('r', &[number, bytes, p.key.into(), p.back.into(), first, now, how]);
                }
            }
        }
        while self.parts.len() > WAIT {
            self.parts.pop_first();
        }
        self.advance();
    }

    fn advance(&mut self) {
        loop {
            let fits = |n: u32, p: &Part| {
                p.left == 0 && (p.key || n.checked_sub(p.back.into()).is_some_and(|b| self.bases.contains(&b)))
            };
            // The newest whole one saves the way through all before it.
            let key = self.parts.iter().rev().find(|(_, p)| p.key && p.left == 0).map(|(n, _)| *n);
            let Some(n) = key.or_else(|| self.parts.iter().find(|(n, p)| fits(**n, p)).map(|(n, _)| *n)) else {
                return;
            };
            let p = self.parts.remove(&n).expect("just found");
            let rest = self.parts.split_off(&n);
            for m in std::mem::replace(&mut self.parts, rest).into_keys() {
                self.log.why('x', &[m.into(), self.now], if p.key { 'n' } else { 'b' });
            }
            if p.key {
                self.bases.clear();
                self.blind = false;
                // Those that still wait for the decoder are older, and nothing builds on them any more.
                for s in self.ready.drain(..) {
                    self.log.why('x', &[s.number.into(), self.now], 'n');
                }
            }
            if !p.spare {
                self.bases.push_back(n);
                if self.bases.len() > 8 {
                    self.bases.pop_front();
                }
            }
            self.done = Some(n);
            self.taken += 1;
            let bytes = p.pieces.into_iter().flatten().flatten().collect();
            self.ready.push_back(Shown { number: n, key: p.key, time: p.time, codec: p.codec, bytes });
            // Nobody takes them out. Then a new beginning is cheaper than a full memory.
            if self.ready.len() > WAIT {
                self.broken();
            }
        }
    }

    /// Since when something is missing without which it can't go on.
    pub fn stuck(&self) -> Option<Time> {
        self.parts.values().filter(|p| !p.spare).map(|p| p.since).min()
    }

    /// The last picture that is whole here, if the sender should start again with a new one.
    pub fn lost(&self, now: Time, round: Time) -> Option<u32> {
        let wait = (3 * round).clamp(400 * MS, 1200 * MS);
        (self.blind || self.stuck().is_some_and(|s| now > s + wait)).then(|| self.done.unwrap_or(0))
    }

    pub fn front(&self) -> Option<&Shown> {
        self.ready.front()
    }

    pub fn waiting(&self) -> usize {
        self.ready.len()
    }

    pub fn take(&mut self) -> Option<Shown> {
        self.ready.pop_front()
    }

    /// The decoder has failed, and only a whole picture helps.
    pub fn broken(&mut self) {
        self.bases.clear();
        self.ready.clear();
        self.blind = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pieces(n: u32, count: u16, spare: bool, back: u8) -> Vec<Vec<u8>> {
        let one = |index| Piece {
            picture: n,
            index,
            count,
            key: back == 0,
            spare,
            back,
            time: n * 33,
            codec: 1,
            bytes: vec![n as u8; 10],
        };
        (0..count).map(|i| one(i).write()).collect()
    }

    fn numbers(e: &mut Eye) -> Vec<u32> {
        std::iter::from_fn(|| e.take()).map(|s| s.number).collect()
    }

    #[test]
    fn a_spare_one_holds_nothing_up() {
        let (mut e, mut id) = (Eye::default(), 0);
        let mut send = |e: &mut Eye, p: Vec<Vec<u8>>, without: usize| {
            for (i, b) in p.iter().enumerate() {
                if i != without {
                    e.piece(id, b, 0);
                }
                id += 1;
            }
        };
        send(&mut e, pieces(0, 3, false, 0), 9);
        send(&mut e, pieces(1, 2, true, 1), 0);
        send(&mut e, pieces(2, 2, false, 2), 9);
        assert_eq!(numbers(&mut e), [0, 2]);
        // This one is needed by the next, so that has to wait.
        send(&mut e, pieces(3, 2, false, 1), 1);
        send(&mut e, pieces(4, 2, false, 1), 9);
        assert_eq!(numbers(&mut e), []);
        assert!(e.stuck().is_some());
        e.piece(100, &pieces(3, 2, false, 1)[1], 0);
        assert_eq!(numbers(&mut e), [3, 4]);
        // A whole one ends all waiting.
        send(&mut e, pieces(5, 2, false, 1), 0);
        send(&mut e, pieces(6, 2, false, 0), 9);
        assert_eq!(numbers(&mut e), [6]);
        assert!(e.stuck().is_none());
    }

    #[test]
    fn a_whole_one_ends_the_line_before_the_decoder() {
        let mut e = Eye::default();
        for n in 0..12 {
            e.piece(n, &pieces(n, 1, false, u8::from(n > 0))[0], 0);
        }
        assert_eq!(e.waiting(), 12);
        e.piece(12, &pieces(12, 1, false, 0)[0], 0);
        e.piece(13, &pieces(13, 1, false, 1)[0], 0);
        assert_eq!(numbers(&mut e), [12, 13]);
    }

    #[test]
    fn rubbish_does_no_harm() {
        let mut e = Eye::default();
        let mut x = 3u64;
        for t in 0..30_000u64 {
            x = x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            let r = (x >> 32) as u32;
            let (picture, index, count) = (
                if r.is_multiple_of(50) { r } else { t as u32 / 9 + r % 40 },
                (r >> 7) as u16 % 6,
                (r >> 11) as u16 % 6,
            );
            let back = (r >> 15) as u8 % 4;
            let p = Piece {
                picture,
                index,
                count,
                key: back == 0,
                spare: r & 1 == 0,
                back,
                time: r,
                codec: 0,
                bytes: vec![1; 3],
            };
            e.piece(t as u32 + r % 3, &p.write(), t);
            if r.is_multiple_of(9) {
                e.repair(r as u16, t as u32, (r >> 9) as u8, &p.write(), t);
            }
            if r.is_multiple_of(64) {
                e.take();
            }
            assert!(e.parts.len() <= WAIT && e.ready.len() <= WAIT + 1);
        }
    }
}
