//! Draw and guess. One draws one of three things, the other one watches how it came to be and guesses it from twelve letters.
//! Then it is the other way around. Whoever needed fewer guesses wins.
//!
//! What was drawn goes along with the drawing, so that a guess is answered at once and nobody has to wait for the other phone.
//! It isn't in what the screen is told until it was found.
//!
//! A drawing is a row of strokes on a field of 256 by 256. Each is its color and thickness, how many points it has, how long it took, where
//! it begins, and small steps from there.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::{hash, Key};

/// From what is easy to draw to what isn't, a line for each.
const THINGS: &str = include_str!("things.txt");
/// A drawing comes in moves of this kind, and the last one says what it is.
const PART: u8 = 1;
const LAST: u8 = 2;
const GUESS: u8 = 3;
const PASS: u8 = 4;
/// Moves for one drawing, which is some two thousand points.
const PARTS: usize = 16;
const TRIES: usize = 5;
const LETTERS: usize = 12;
/// Eight colors and the paper, and three brushes.
const COLORS: u8 = 9;
const BRUSHES: u8 = 3;

/// What one of the two has drawn, and how the other one got on with it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Drawing {
    ink: Vec<u8>,
    parts: usize,
    thing: Option<usize>,
    guesses: Vec<String>,
    /// Whether it was found, once that is over.
    found: Option<bool>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Sketch {
    /// The first is drawn by whoever begins.
    drawings: [Drawing; 2],
}

fn things() -> impl Iterator<Item = &'static str> {
    THINGS.split_ascii_whitespace()
}

fn thing(n: usize) -> &'static str {
    things().nth(n).unwrap_or_default()
}

/// Three to choose from, one from each line.
fn choices(own: &Key) -> [usize; 3] {
    let h = hash("game-sketch", &[own]);
    let mut before = 0;
    let mut lines = THINGS.lines().map(|l| l.split_ascii_whitespace().count());
    std::array::from_fn(|i| {
        let many = lines.next().unwrap_or(1);
        let n = before + usize::from(u16::from_be_bytes([h[2 * i], h[2 * i + 1]])) % many;
        before += many;
        n
    })
}

/// Whether these are whole strokes that stay on the paper.
fn is_ink(mut b: &[u8]) -> bool {
    while !b.is_empty() {
        let [look, n, _time, x, y, rest @ ..] = b else { return false };
        let steps = 2 * usize::from(*n).saturating_sub(1);
        if *n == 0 || look & 15 >= COLORS || look >> 4 >= BRUSHES || rest.len() < steps {
            return false;
        }
        let mut at = [i16::from(*x), i16::from(*y)];
        for (i, d) in rest[..steps].iter().enumerate() {
            at[i % 2] += i16::from(*d as i8);
            if !(0..256).contains(&at[i % 2]) {
                return false;
            }
        }
        b = &rest[steps..];
    }
    true
}

impl Drawing {
    fn is_over(&self) -> bool {
        self.found.is_some()
    }

    fn word(&self) -> &'static str {
        self.thing.map_or("", thing)
    }

    /// The letters of the word among others, in an order that says nothing.
    fn letters(&self) -> String {
        let seed = hash("game-sketch-letters", &[&self.ink, self.word().as_bytes()]);
        let mut all: Vec<u8> = self.word().bytes().collect();
        // As often as they are in words.
        let common = b"eeeeaaaiiooottnnrrsslldcumpghbyfwkv";
        all.extend(seed.iter().map(|b| common[usize::from(*b) % common.len()]).take(LETTERS.saturating_sub(all.len())));
        let place = |i: usize| hash("game-sketch-place", &[&seed, &[i as u8]]);
        let mut order: Vec<usize> = (0..all.len()).collect();
        order.sort_by_key(|i| place(*i));
        order.iter().map(|i| char::from(all[*i])).collect()
    }

    fn draw(&mut self, m: &[u8]) -> bool {
        let (ink, thing) = match m {
            [PART, ink @ ..] if !ink.is_empty() && self.parts + 1 < PARTS => (ink, None),
            [LAST, a, b, ink @ ..] => (ink, Some(usize::from(u16::from_be_bytes([*a, *b])))),
            _ => return false,
        };
        let known = thing.is_none_or(|n| n < things().count() && !(ink.is_empty() && self.ink.is_empty()));
        if !known || !is_ink(ink) {
            return false;
        }
        self.ink.extend_from_slice(ink);
        self.parts += 1;
        self.thing = thing;
        true
    }

    fn guess(&mut self, m: &[u8]) -> bool {
        let word = match m {
            [PASS] => {
                self.found = Some(false);
                return true;
            }
            [GUESS, word @ ..] => word,
            _ => return false,
        };
        let mut left = self.letters().into_bytes();
        let there = |c: &u8| left.iter().position(|l| l == c).map(|i| left.swap_remove(i)).is_some();
        if word.len() != self.word().len() || !word.iter().all(there) {
            return false;
        }
        let word: String = word.iter().map(|b| char::from(*b)).collect();
        if self.guesses.contains(&word) {
            return false;
        }
        let right = word == self.word();
        self.guesses.push(word);
        if right || self.guesses.len() == TRIES {
            self.found = Some(right);
        }
        true
    }

    /// Fewer is better.
    fn needed(&self) -> usize {
        if self.found == Some(true) {
            self.guesses.len()
        } else {
            TRIES + 1
        }
    }
}

impl Sketch {
    /// Whose drawing it is about now.
    fn round(&self) -> Option<usize> {
        self.drawings.iter().position(|d| !d.is_over())
    }
}

impl Rules for Sketch {
    fn awaits(&self) -> [bool; 2] {
        let who = self.round().map(|r| if self.drawings[r].thing.is_none() { r } else { 1 - r });
        [0, 1].map(|p| who == Some(p))
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let Some(r) = self.round().filter(|_| self.awaits()[who]) else { return false };
        if r == who {
            self.drawings[r].draw(m)
        } else {
            self.drawings[r].guess(m)
        }
    }

    fn end(&self) -> Option<End> {
        // The second drawing was guessed by whoever made the first.
        let [b, a] = [0, 1].map(|r| self.drawings[r].needed());
        let won = if a == b { None } else { Some(usize::from(b < a)) };
        self.round().is_none().then_some(End { won, why: "sketch" })
    }

    fn answer(&self, _: usize, _: &Key) -> Option<Vec<u8>> {
        None
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let phase = match self.round() {
            None => "over",
            Some(r) if self.drawings[r].thing.is_none() => "draw",
            Some(_) => "guess",
        };
        let mut v = vec![("phase", phase.into()), ("drawer", u8::from(self.round() == Some(me)).to_string())];
        if phase == "draw" && self.round() == Some(me) {
            v.push(("choices", list(choices(own).map(|n| format!("{n}-{}", thing(n))))));
            v.push(("parts", (PARTS - self.drawings[me].parts).to_string()));
        }
        let names = [
            ["my_ink", "my_word", "my_letters", "my_guesses", "my_found"],
            ["their_ink", "their_word", "their_letters", "their_guesses", "their_found"],
        ];
        for (d, [ink, word, letters, guesses, found], mine) in
            [(&self.drawings[me], names[0], true), (&self.drawings[1 - me], names[1], false)]
        {
            // Whoever draws sees what they have sent already.
            if d.thing.is_some() || (mine && d.parts > 0) {
                v.push((ink, d.ink.iter().map(|b| format!("{b:02x}")).collect()));
            }
            if d.thing.is_none() {
                continue;
            }
            // Until it is found, only how long it is.
            let secret = !mine && !d.is_over();
            v.push((word, if secret { "?".repeat(d.word().len()) } else { d.word().into() }));
            v.push((letters, d.letters()));
            v.push((guesses, list(&d.guesses)));
            if let Some(f) = d.found {
                v.push((found, u8::from(f).to_string()));
            }
        }
        v
    }
}

/// A house, and how it was guessed.
pub fn demo() -> Vec<Vec<u8>> {
    let mut ink = vec![];
    let mut stroke = |look: u8, time: u8, points: &[[u8; 2]]| {
        ink.extend([look, points.len() as u8, time, points[0][0], points[0][1]]);
        for w in points.windows(2) {
            ink.extend([w[1][0].wrapping_sub(w[0][0]), w[1][1].wrapping_sub(w[0][1])]);
        }
    };
    let line = |a: [u8; 2], b: [u8; 2]| [a, [a[0] / 2 + b[0] / 2, a[1] / 2 + b[1] / 2], b];
    stroke(0x24, 20, &[[14, 214], [90, 210], [170, 212], [240, 209]]);
    stroke(0x10, 9, &line([66, 208], [68, 118]));
    stroke(0x10, 9, &line([190, 208], [188, 118]));
    stroke(0x11, 9, &line([48, 128], [128, 56]));
    stroke(0x11, 9, &line([128, 56], [208, 128]));
    stroke(0x10, 8, &line([68, 118], [188, 118]));
    stroke(0x17, 12, &[[110, 206], [110, 180], [110, 158], [126, 156], [140, 158], [140, 182], [140, 206]]);
    stroke(0x15, 8, &[[156, 140], [156, 160], [176, 160], [176, 140], [156, 140]]);
    stroke(0x23, 10, &[[214, 34], [226, 40], [226, 52], [214, 58], [203, 52], [203, 40], [214, 34]]);
    let n = things().position(|t| t == "house").unwrap_or(0) as u16;
    let [a, b] = n.to_be_bytes();
    let guess = [&[GUESS][..], thing(n.into()).as_bytes()].concat();
    vec![[&[LAST, a, b][..], &ink].concat(), guess]
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: [Key; 2] = [[1; 32], [2; 32]];
    /// A line, and a dot.
    const INK: [u8; 14] = [0, 3, 9, 100, 100, 20, 0, 0, 236, 0x28, 1, 0, 255, 0];

    fn last(thing: usize, ink: &[u8]) -> Vec<u8> {
        [&[LAST, (thing >> 8) as u8, thing as u8][..], ink].concat()
    }

    fn guess(w: &str) -> Vec<u8> {
        [&[GUESS][..], w.as_bytes()].concat()
    }

    /// Other words from the same letters.
    fn wrong(d: &Drawing) -> Vec<String> {
        let l = d.letters();
        let n = d.word().len();
        let all = (0..LETTERS).map(|i| l.chars().cycle().skip(i).take(n).collect::<String>());
        let mut all: Vec<_> = all.filter(|w| w != d.word()).collect();
        all.sort();
        all.dedup();
        all
    }

    fn see(g: &Sketch, who: usize, what: &str) -> Option<String> {
        g.view(who, &OWN[who]).into_iter().find(|(k, _)| *k == what).map(|(_, v)| v)
    }

    #[test]
    fn the_demo() {
        let mut g = Sketch::default();
        let all = demo();
        assert!(all.iter().all(|m| m.len() <= super::super::MOVE_MOST));
        assert!(g.play(0, &all[0]) && g.play(1, &all[1]) && g.drawings[0].found == Some(true));
    }

    #[test]
    fn the_list() {
        let all: Vec<_> = things().collect();
        assert_eq!(THINGS.lines().count(), 3);
        assert!(all.iter().all(|w| (3..=9).contains(&w.len()) && w.bytes().all(|b| b.is_ascii_lowercase())));
        let mut once = all.clone();
        once.sort_unstable();
        once.dedup();
        assert_eq!(once.len(), all.len());
        for i in 0..50 {
            let c = choices(&[i; 32]);
            assert!(c[0] < c[1] && c[1] < c[2] && c[2] < all.len());
        }
    }

    #[test]
    fn both_draw_and_guess() {
        let mut g = Sketch::default();
        let thing = choices(&OWN[0])[1];
        assert_eq!(g.awaits(), [true, false]);
        assert!(!g.play(1, &guess("abc")) && !g.play(0, &guess("abc")) && !g.play(0, &last(thing, &[])));
        assert!(g.play(0, &[&[PART][..], &INK].concat()) && g.awaits() == [true, false]);
        assert!(see(&g, 1, "their_ink").is_none(), "it isn't finished");
        assert_eq!(see(&g, 0, "my_ink").unwrap().len(), 2 * INK.len());
        assert!(g.play(0, &last(thing, &INK)) && g.awaits() == [false, true]);
        let word = super::thing(thing);
        // The other side sees the drawing and the letters, but not the word.
        assert_eq!(see(&g, 1, "their_ink").unwrap().len(), 4 * INK.len());
        assert_eq!(see(&g, 1, "their_word").unwrap(), "?".repeat(word.len()));
        assert_eq!(see(&g, 0, "my_word").unwrap(), word);
        assert_eq!(see(&g, 1, "their_letters").unwrap().len(), LETTERS);
        let bad = wrong(&g.drawings[0]);
        assert!(g.play(1, &guess(&bad[0])) && !g.play(1, &guess(&bad[0])) && !g.play(1, &guess(&word[1..])));
        assert!(!g.play(1, &guess(&"z".repeat(word.len()))));
        assert!(g.play(1, &guess(word)) && see(&g, 1, "their_word").unwrap() == word);
        // Whoever has guessed draws next.
        assert!(g.awaits() == [false, true] && g.end().is_none());
        let thing = choices(&OWN[1])[0];
        assert!(g.play(1, &last(thing, &INK)) && g.play(0, &guess(super::thing(thing))));
        assert_eq!((g.end().unwrap().won, g.awaits()), (Some(0), [false; 2]), "one guess is better than two");
    }

    #[test]
    fn five_guesses_or_none() {
        let mut g = Sketch::default();
        let thing = choices(&OWN[0])[2];
        assert!(g.play(0, &last(thing, &INK)));
        for (i, w) in wrong(&g.drawings[0]).iter().take(TRIES).enumerate() {
            assert!(!g.drawings[0].is_over(), "{i}");
            assert!(g.play(1, &guess(w)));
        }
        assert!(g.drawings[0].found == Some(false) && see(&g, 1, "their_word").unwrap() == super::thing(thing));
        assert!(g.play(1, &last(thing, &INK)) && g.play(0, &[PASS]));
        assert_eq!(g.end().unwrap().won, None);
    }

    #[test]
    fn strange_bytes() {
        let all = things().count();
        for bad in [
            &[][..],
            &[0],
            &[PART],
            &[LAST, 0],
            &[LAST, 0, 0],
            &[PART, 0, 0, 0, 5, 5],
            &[PART, 9, 1, 0, 5, 5],
            &[PART, 0x30, 1, 0, 5, 5],
            &[PART, 0, 2, 0, 5, 5, 1],
            &[PART, 0, 1, 0, 5, 5, 1],
            &[PART, 0, 2, 0, 5, 5, 250, 0],
            &[PART, 0, 2, 0, 250, 5, 6, 0],
            &last(all, &INK),
            &last(65535, &INK),
        ] {
            let mut g = Sketch::default();
            assert!(!g.play(0, bad) && g == Sketch::default(), "{bad:?}");
        }
        // It has to come to an end.
        let mut g = Sketch::default();
        let part = [&[PART][..], &INK].concat();
        for _ in 1..PARTS {
            assert!(g.play(0, &part));
        }
        assert!(!g.play(0, &part) && g.play(0, &last(0, &INK)));
        // Any bytes at all, from both.
        let mut g = Sketch::default();
        for i in 0..20000u32 {
            let h = hash("test", &[&i.to_be_bytes()]);
            let m = [&[h[0] % 6][..], &h[2..2 + usize::from(h[1]) % 30]].concat();
            g.play(usize::from(h[31] & 1), &m);
            assert!(g.drawings.iter().all(|d| is_ink(&d.ink) && d.parts <= PARTS && d.guesses.len() <= TRIES));
        }
    }
}
