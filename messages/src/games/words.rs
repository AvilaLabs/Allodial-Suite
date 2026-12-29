//! Words against the clock: anagrams of six or seven letters, a grid with paths through it, and tiles that are moved.
//!
//! Both get the same letters, and each plays a round of their own, whenever they want. The first move of each says that the round has
//! begun. The second one is the hash of the words that were found, with a random number. When both have sent that, each shows
//! the words, and the other phone checks them against the hash. So nobody has seen anything of the other's before they were done.
//!
//! Every phone works out all words that can be made from the letters. What somebody found is told as one bit for each of those, so
//! a word that isn't there, or the same one twice, can't even be said. How many points they are is worked out by both.
//!
//! With the hash goes a copy that only its writer can read, as in sea battle. What was found so far is only on this phone until
//! the time is over, and is kept in `Round`.

use super::list::{board, Board, Shape};
use super::{End, Rules, Timed, View};
use crate::seal::{hash, Key};
use std::sync::Arc;

/// The letters turn over before the clock runs, and a word that was on its way still counts. In milliseconds.
const LEAD: u64 = 1200;
pub const GRACE: u64 = 1500;

/// A round that is going on here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Round {
    /// By the clock of this phone, in milliseconds.
    pub began: u64,
    pub found: Vec<u8>,
}

/// What one side did.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
struct Side {
    began: bool,
    hidden: Option<(Key, Vec<u8>)>,
    shown: Option<Vec<u8>>,
    points: u32,
    lied: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Words {
    shape: Shape,
    seed: Key,
    sides: [Side; 2],
}

fn salt(own: &Key, found: &[u8]) -> [u8; 16] {
    hash("words-salt", &[own, found])[..16].try_into().expect("16")
}

fn hide(found: &[u8], salt: &[u8; 16]) -> Key {
    hash("words-hidden", &[salt, found])
}

fn mask(own: &Key, hidden: &Key, found: &[u8]) -> Vec<u8> {
    let part = |i: usize| hash("words-copy", &[own, hidden, &[i as u8]]);
    found
        .chunks(32)
        .enumerate()
        .flat_map(|(i, c)| c.iter().zip(part(i)).map(|(a, b)| a ^ b).collect::<Vec<_>>())
        .collect()
}

fn has(found: &[u8], i: usize) -> bool {
    found.get(i / 8).is_some_and(|b| b >> (i % 8) & 1 == 1)
}

impl Words {
    pub fn new(shape: Shape, seed: &Key) -> Words {
        Words { shape, seed: *seed, sides: Default::default() }
    }

    fn board(&self) -> Arc<Board> {
        board(self.shape, &self.seed)
    }

    /// How long a round is, in milliseconds.
    fn time(&self) -> u64 {
        if matches!(self.shape, Shape::Row(_)) {
            60_000
        } else {
            80_000
        }
    }

    /// What a word of so many letters is worth.
    fn worth(&self, long: usize) -> u32 {
        let many = match self.shape {
            Shape::Row(_) => [100, 400, 1200, 2000, 3000],
            _ => [100, 400, 800, 1400, 1800],
        };
        many.get(long - 3).copied().unwrap_or_else(|| 1800 + 400 * (long as u32 - 7))
    }

    fn points(&self, b: &Board, found: &[u8]) -> u32 {
        b.words.iter().enumerate().filter(|(i, _)| has(found, *i)).map(|(_, w)| self.worth(w.text.len())).sum()
    }

    /// The words that most people know.
    pub fn known(&self) -> impl Iterator<Item = String> {
        let b = self.board();
        (0..b.words.len())
            .filter(|i| b.words[*i].known)
            .map(|i| b.words[i].text.clone())
            .collect::<Vec<_>>()
            .into_iter()
    }

    /// Our own words, from the copy that only we can read.
    fn found(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        let s = &self.sides[who];
        if s.shown.is_some() {
            return s.shown.clone();
        }
        let (h, c) = s.hidden.as_ref()?;
        let f = mask(own, h, c);
        (hide(&f, &salt(own, &f)) == *h).then_some(f)
    }

    fn both_done(&self) -> bool {
        self.sides.iter().all(|s| s.hidden.is_some())
    }
}

impl Timed for Words {
    /// A round that is just beginning.
    fn round(&self, now: u64) -> Round {
        Round { began: now, found: vec![0; self.board().words.len().div_ceil(8)] }
    }

    fn is_fresh(&self, who: usize) -> bool {
        !self.sides[who].began
    }

    /// Whether this side has begun and isn't done.
    fn is_on(&self, who: usize) -> bool {
        self.sides[who].began && self.sides[who].hidden.is_none()
    }

    /// Whether the clock has run out, `more` milliseconds ago. If it was set back to before the beginning, it has too.
    fn is_over(&self, r: &Round, now: u64, more: u64) -> bool {
        now < r.began || now >= r.began + LEAD + self.time() + more
    }

    /// Notes a word, if it is one that can be made and there is time.
    fn note(&self, r: &mut Round, word: &str, now: u64) -> bool {
        if now < r.began || now > r.began + LEAD + self.time() + GRACE {
            return false;
        }
        let b = self.board();
        let Ok(i) = b.words.binary_search_by(|w| w.text.as_str().cmp(word)) else { return false };
        let Some(byte) = r.found.get_mut(i / 8) else { return false };
        *byte |= 1 << (i % 8);
        true
    }

    /// The move that says what was found, without telling it. Without a round nothing was.
    fn done(&self, own: &Key, r: Option<&Round>) -> Vec<u8> {
        let found = r.map_or_else(|| self.round(0).found, |r| r.found.clone());
        let h = hide(&found, &salt(own, &found));
        [&h[..], &mask(own, &h, &found)].concat()
    }

    /// The words of a round so far.
    fn told(&self, r: &Round) -> String {
        let b = self.board();
        let found = b.words.iter().enumerate().filter(|(i, _)| has(&r.found, *i));
        found.map(|(_, w)| &w.text[..]).collect::<Vec<_>>().join(" ")
    }

    fn lead(&self) -> u64 {
        LEAD
    }
}

impl Rules for Words {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| {
            let s = &self.sides[p];
            s.hidden.is_none() || (self.both_done() && s.shown.is_none())
        })
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        if !self.sides[who].began {
            self.sides[who].began = *m == [1];
            return self.sides[who].began;
        }
        let b = self.board();
        let long = b.words.len().div_ceil(8);
        if self.sides[who].hidden.is_none() {
            let Some((h, c)) = m.split_first_chunk::<32>().filter(|(_, c)| c.len() == long) else { return false };
            self.sides[who].hidden = Some((*h, c.to_vec()));
            return true;
        }
        let Some((salt, f)) = m.split_first_chunk::<16>().filter(|(_, f)| f.len() == long) else { return false };
        let points = self.points(&b, f);
        let s = &mut self.sides[who];
        let right = s.hidden.as_ref().is_some_and(|h| h.0 == hide(f, salt));
        let more = (b.words.len()..8 * long).any(|i| has(f, i));
        (s.shown, s.points, s.lied) = (Some(f.to_vec()), points, !right || more);
        true
    }

    fn end(&self) -> Option<End> {
        let [a, b] = &self.sides;
        if a.shown.is_none() || b.shown.is_none() {
            return None;
        }
        Some(match [a.lied, b.lied] {
            [false, false] if a.points == b.points => End { won: None, why: "words" },
            [false, false] => End { won: Some(usize::from(b.points > a.points)), why: "words" },
            [true, true] => End { won: None, why: "changed" },
            [a, _] => End { won: Some(usize::from(a)), why: "changed" },
        })
    }

    fn timed(&self) -> Option<&dyn Timed> {
        Some(self)
    }

    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        if !self.both_done() || self.sides[who].shown.is_some() {
            return None;
        }
        let f = self.found(who, own)?;
        Some([&salt(own, &f)[..], &f].concat())
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let (mine, theirs) = (&self.sides[me], &self.sides[1 - me]);
        let phase = match () {
            () if !mine.began => "ready",
            () if mine.hidden.is_none() => "play",
            () if !self.both_done() => "wait",
            () if self.end().is_none() => "show",
            () => "over",
        };
        let state = match () {
            () if theirs.hidden.is_some() => "done",
            () if theirs.began => "play",
            () => "ready",
        };
        let mut v = vec![("phase", phase.into()), ("other", state.into()), ("time", self.time().to_string())];
        if phase == "ready" {
            // The letters are shown when the clock runs.
            return v;
        }
        let b = self.board();
        let row = |w: Vec<&str>| w.join(" ");
        let of = |f: &Option<Vec<u8>>| -> Vec<&str> {
            let Some(f) = f else { return vec![] };
            b.words.iter().enumerate().filter(|(i, _)| has(f, *i)).map(|(_, w)| &w.text[..]).collect()
        };
        v.push(("letters", b.letters.clone()));
        let tile = |t: &super::list::Tile| format!("{}-{}-{}", t.letters, u8::from(t.down), t.at);
        v.push(("tiles", b.tiles.iter().map(tile).collect::<Vec<_>>().join(" ")));
        v.push(("worth", super::board::list((3..=12).map(|n| self.worth(n)))));
        if phase == "play" {
            v.push(("words", row(b.words.iter().map(|w| &w.text[..]).collect())));
            return v;
        }
        let f = self.found(me, own);
        v.push(("mine", row(of(&f))));
        v.push(("points", f.map_or(0, |f| self.points(&b, &f)).to_string()));
        if phase == "over" {
            v.push(("theirs", row(of(&theirs.shown))));
            v.push(("their_points", theirs.points.to_string()));
            let nobody = |i: usize| self.sides.iter().all(|s| !s.shown.as_ref().is_some_and(|f| has(f, i)));
            let mut left: Vec<&str> =
                b.words.iter().enumerate().filter(|(i, w)| w.known && nobody(*i)).map(|(_, w)| &w.text[..]).collect();
            left.sort_by_key(|w| std::cmp::Reverse(w.len()));
            left.truncate(12);
            v.push(("left", row(left)));
            v.push(("count", b.words.len().to_string()));
        }
        v
    }
}
