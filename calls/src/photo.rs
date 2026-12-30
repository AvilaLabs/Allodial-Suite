//! A photo of both, on its way. Each of the two sends their own in chunks, and asks for the chunks that didn't come.
//! All of it may come from a hostile contact. docs/CALLS.md, section 10.

use crate::{Time, SECOND};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;

/// The most bytes of one photo, and how many are in each chunk but the last.
pub const MOST: usize = 2 << 20;
pub const CHUNK: usize = 1024;
/// The first byte of what two say about it. The second is the round: a new one for each question.
pub const ASK: u8 = 1;
pub const YES: u8 = 2;
pub const STOP: u8 = 3;
/// The count has been on this screen. Without this from both nothing is taken.
pub const SHOWN: u8 = 4;
/// A photo comes, with its size in four bytes and its SHA-256.
pub const COMES: u8 = 5;
pub const HERE: u8 = 6;
/// So many ranges of chunks are missing: the first one and how many, two bytes each.
pub const MISSING: u8 = 7;
pub const RANGES: usize = 30;
/// So often it is asked for them, not more than once a second, and then it is given up.
pub(crate) const QUESTIONS: u8 = 10;
/// Nothing new for this long, and all of it is dropped.
pub(crate) const PATIENCE: Time = 20 * SECOND;
/// So long nothing new has to come before it is asked what is missing.
pub(crate) const QUIET: Time = 2 * SECOND;

/// Whether what is said is as it has to be. The ranges are only held against the photo where it is known.
pub(crate) fn fits(b: &[u8]) -> bool {
    match *b {
        [ASK | STOP | SHOWN | HERE, _] => true,
        [YES, _, _, _] => true,
        [COMES, _, a, b, c, d, ref hash @ ..] => {
            let size = u32::from_be_bytes([a, b, c, d]) as usize;
            (1..=MOST).contains(&size) && hash.len() == 32
        }
        [MISSING, _, n, ref r @ ..] => (1..=RANGES).contains(&usize::from(n)) && r.len() == 4 * usize::from(n),
        _ => false,
    }
}

fn chunks(size: usize) -> usize {
    size.div_ceil(CHUNK)
}

/// The one that goes out.
pub(crate) struct Out {
    bytes: Vec<u8>,
    waits: VecDeque<u16>,
    queued: Vec<bool>,
    /// When the next chunk may go, when a question was last answered, and how many were.
    pub at: Time,
    answered: Option<Time>,
    questions: u8,
}

impl Out {
    pub fn new(bytes: Vec<u8>) -> Option<Out> {
        if !(1..=MOST).contains(&bytes.len()) {
            return None;
        }
        let n = chunks(bytes.len());
        let waits = (0..n as u16).collect();
        Some(Out { bytes, waits, queued: vec![true; n], at: 0, answered: None, questions: 0 })
    }

    /// What tells the other side of it, without the first two bytes.
    pub fn about(&self) -> Vec<u8> {
        let mut b = (self.bytes.len() as u32).to_be_bytes().to_vec();
        b.extend(Sha256::digest(&self.bytes));
        b
    }

    pub fn waits(&self) -> bool {
        !self.waits.is_empty()
    }

    pub fn next(&mut self) -> Option<(u16, Vec<u8>)> {
        let i = self.waits.pop_front()?;
        let at = usize::from(i) * CHUNK;
        self.queued[usize::from(i)] = false;
        Some((i, self.bytes[at..(at + CHUNK).min(self.bytes.len())].to_vec()))
    }

    /// The ranges of a question. Nothing of it counts if one of them is outside of the photo. False once too many have been asked.
    pub fn missing(&mut self, ranges: &[u8], now: Time) -> bool {
        let all: Vec<(usize, usize)> = ranges
            .as_chunks::<4>()
            .0
            .iter()
            .map(|r| (u16::from_be_bytes([r[0], r[1]]).into(), u16::from_be_bytes([r[2], r[3]]).into()))
            .collect();
        if all.iter().any(|&(first, n)| n == 0 || first + n > self.queued.len()) {
            return true;
        }
        if self.answered.is_some_and(|t| now < t + SECOND) {
            return true;
        }
        self.answered = Some(now);
        self.questions = self.questions.saturating_add(1);
        for i in all.iter().flat_map(|&(first, n)| first..first + n) {
            if !std::mem::replace(&mut self.queued[i], true) {
                self.waits.push_back(i as u16);
            }
        }
        self.questions <= QUESTIONS
    }
}

/// The one that comes in.
pub(crate) struct In {
    bytes: Vec<u8>,
    hash: [u8; 32],
    got: Vec<bool>,
    left: usize,
    /// When the last chunk came that wasn't there, when it was last asked, and how often.
    pub new: Time,
    asked: Time,
    questions: u8,
}

/// What became of a chunk.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Fit {
    Not,
    One,
    /// All of them, and they are what was told.
    All,
    /// All of them, and they are something else.
    Wrong,
}

impl In {
    /// From the size and the hash, as `fits` has seen them. This is where the memory for it is taken.
    pub fn new(about: &[u8], now: Time) -> Option<In> {
        let size = u32::from_be_bytes(about.get(..4)?.try_into().ok()?) as usize;
        let hash = about.get(4..)?.try_into().ok()?;
        if !(1..=MOST).contains(&size) {
            return None;
        }
        let n = chunks(size);
        Some(In { bytes: vec![0; size], hash, got: vec![false; n], left: n, new: now, asked: now, questions: 0 })
    }

    pub fn came(&mut self, index: u16, b: &[u8], now: Time) -> Fit {
        let i = usize::from(index);
        if i >= self.got.len() || self.got[i] {
            return Fit::Not;
        }
        let at = i * CHUNK;
        if b.len() != CHUNK.min(self.bytes.len() - at) {
            return Fit::Not;
        }
        self.bytes[at..at + b.len()].copy_from_slice(b);
        (self.got[i], self.new) = (true, now);
        self.left -= 1;
        match self.left {
            0 if Sha256::digest(&self.bytes)[..] == self.hash => Fit::All,
            0 => Fit::Wrong,
            _ => Fit::One,
        }
    }

    /// Whether it is time to ask.
    pub fn quiet(&self, now: Time) -> bool {
        self.left > 0 && now >= self.new.max(self.asked) + QUIET
    }

    /// The count and the ranges that are missing, or None once it has been asked often enough.
    pub fn ask(&mut self, now: Time) -> Option<Vec<u8>> {
        if self.questions >= QUESTIONS {
            return None;
        }
        (self.questions, self.asked) = (self.questions + 1, now);
        let mut ranges: Vec<(u16, u16)> = vec![];
        for (i, _) in self.got.iter().enumerate().filter(|g| !g.1) {
            let room = ranges.len() < RANGES;
            match ranges.last_mut() {
                Some((first, n)) if usize::from(*first) + usize::from(*n) == i => *n += 1,
                _ if room => ranges.push((i as u16, 1)),
                _ => break,
            }
        }
        let mut b = vec![ranges.len() as u8];
        for (first, n) in ranges {
            b.extend(first.to_be_bytes());
            b.extend(n.to_be_bytes());
        }
        Some(b)
    }

    pub fn take(self) -> Vec<u8> {
        self.bytes
    }
}

/// One round, from the yes of the person here on.
#[derive(Default)]
pub(crate) struct Photo {
    pub round: u8,
    /// The count has been on this screen, and on theirs.
    pub shown: (bool, bool),
    pub out: Option<Out>,
    pub inc: Option<In>,
    /// Theirs is complete, or was: there is only one in each round.
    pub had: bool,
    /// Theirs, until somebody here takes it.
    pub done: Option<Vec<u8>>,
    /// When something new of it went out or was asked for.
    pub sent: Time,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(first: u8, rest: &[u8]) -> Vec<u8> {
        [&[first, 9][..], rest].concat()
    }

    #[test]
    fn what_is_said_has_its_length() {
        for first in [ASK, STOP, SHOWN, HERE] {
            assert!(fits(&said(first, &[])) && !fits(&said(first, &[0])) && !fits(&[first]), "{first}");
        }
        assert!(fits(&said(YES, &[0, 1])) && !fits(&said(YES, &[1])) && !fits(&said(8, &[])) && !fits(&said(0, &[])));
        let comes = |size: u32, hash: usize| fits(&said(COMES, &[&size.to_be_bytes()[..], &vec![0; hash]].concat()));
        assert!(comes(1, 32) && comes(MOST as u32, 32));
        assert!(!comes(0, 32) && !comes(MOST as u32 + 1, 32) && !comes(u32::MAX, 32) && !comes(1, 31) && !comes(1, 33));
        let missing = |n: u8, bytes: usize| fits(&said(MISSING, &[&[n][..], &vec![0; bytes]].concat()));
        assert!(missing(1, 4) && missing(30, 120));
        assert!(!missing(0, 0) && !missing(31, 124) && !missing(2, 4) && !missing(1, 5));
    }

    #[test]
    fn it_arrives_with_some_lost() {
        let photo: Vec<u8> = (0..5000u32).map(|i| (i * 7) as u8).collect();
        let mut out = Out::new(photo.clone()).unwrap();
        let mut inc = In::new(&out.about(), 0).unwrap();
        while let Some((i, b)) = out.next() {
            if i != 1 && i != 4 {
                assert_eq!(inc.came(i, &b, 0), Fit::One);
                assert_eq!(inc.came(i, &b, 0), Fit::Not);
            }
        }
        assert!(!inc.quiet(SECOND) && inc.quiet(QUIET));
        let ranges = inc.ask(QUIET).unwrap();
        assert_eq!(ranges, [2, 0, 1, 0, 1, 0, 4, 0, 1]);
        assert!(out.missing(&ranges[1..], QUIET));
        let (a, b) = (out.next().unwrap(), out.next().unwrap());
        assert!(out.next().is_none());
        assert_eq!(inc.came(a.0, &a.1, QUIET), Fit::One);
        assert_eq!(inc.came(b.0, &b.1, QUIET), Fit::All);
        assert_eq!(inc.take(), photo);
    }

    #[test]
    fn chunks_that_dont_fit_are_left() {
        let mut inc = In::new(&Out::new(vec![3; 1500]).unwrap().about(), 0).unwrap();
        for (i, len) in [(0, 1023), (0, 476), (1, 1024), (1, 475), (2, 1), (u16::MAX, 1024), (0, 0)] {
            assert_eq!(inc.came(i, &vec![3; len], 0), Fit::Not, "{i} {len}");
        }
        assert_eq!(inc.came(0, &[3; 1024], 0), Fit::One);
        assert_eq!(inc.came(1, &[4; 476], 0), Fit::Wrong);
    }

    #[test]
    fn questions_have_an_end() {
        let mut out = Out::new(vec![0; 3000]).unwrap();
        let ranges = |first: u16, n: u16| [first.to_be_bytes(), n.to_be_bytes()].concat();
        while out.next().is_some() {}
        for outside in [ranges(3, 1), ranges(2, 2), ranges(0, 0), ranges(u16::MAX, u16::MAX)] {
            assert!(out.missing(&outside, SECOND) && !out.waits());
        }
        // Only one a second is answered.
        assert!(out.missing(&ranges(0, 3), SECOND));
        while out.next().is_some() {}
        assert!(out.missing(&ranges(0, 3), SECOND + 1) && !out.waits());
        for i in 2..=10 {
            assert!(out.missing(&ranges(0, 1), i * SECOND), "{i}");
        }
        assert!(!out.missing(&ranges(0, 1), 11 * SECOND));
        let mut inc = In::new(&out.about(), 0).unwrap();
        assert!((0..QUESTIONS).all(|_| inc.ask(0).is_some()) && inc.ask(0).is_none());
    }

    #[test]
    fn no_memory_for_what_is_too_large() {
        let about = |size: u32| [&size.to_be_bytes()[..], &[0; 32]].concat();
        assert!(In::new(&about(0), 0).is_none() && In::new(&about(MOST as u32 + 1), 0).is_none());
        assert!(Out::new(vec![]).is_none() && Out::new(vec![0; MOST + 1]).is_none());
    }
}
