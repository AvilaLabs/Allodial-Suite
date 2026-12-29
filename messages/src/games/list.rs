//! The list of words, and letters that have enough of them.
//!
//! The list is a tree in which each letter is one byte, made by `messages/words/words.py`, which also says how to read it. Which
//! letters come up follows from a seed and the list with whole numbers alone, so two phones with the same list always get the same.

use crate::seal::{hash, Key};
use std::sync::{Arc, Mutex, OnceLock};

const PACKED: &[u8] = include_bytes!("../../words/packed.bin");
/// The list is a part of the rules. If it changes, `VERSION` goes up, and then this is its new hash.
#[cfg(test)]
const WORDS: &str = "45816348416be273";
const LONGEST: usize = 12;

/// The place of the next one that could stand here instead, and above that the letter and what `words.py` calls 32, 64 and
/// 128, with a star as one more.
const NEXT: u32 = (1 << 20) - 1;
const ENDS: u32 = 1 << 25;
const BELOW: u32 = 1 << 26;
const BESIDE: u32 = 1 << 27;
const STAR: u32 = 1 << 28;

fn tree() -> &'static [u32] {
    static TREE: OnceLock<Vec<u32>> = OnceLock::new();
    TREE.get_or_init(|| {
        let (count, rest) = PACKED.split_first_chunk().expect("our own file");
        let count = u32::from_be_bytes(*count) as usize;
        let (letters, stars) = rest.split_at(rest.len() - count.div_ceil(8));
        let mut out: Vec<u32> = letters.iter().map(|b| u32::from(*b) << 20).collect();
        // Those that wait for what stands beside them.
        let (mut open, mut n) = (vec![], 0);
        for i in 0..out.len() {
            if out[i] & ENDS != 0 {
                if stars[n / 8] >> (n % 8) & 1 == 1 {
                    out[i] |= STAR;
                }
                n += 1;
            }
            if out[i] & BESIDE != 0 {
                open.push(i);
            }
            if out[i] & BELOW == 0 {
                if let Some(o) = open.pop() {
                    out[o] |= i as u32 + 1;
                }
            }
        }
        out
    })
}

/// What stands at `at` and beside it: each letter from 0 to 25, with its place in the tree.
fn beside(at: usize) -> impl Iterator<Item = (u8, usize)> {
    std::iter::successors(Some(at), |i| {
        let t = tree()[*i];
        (t & BESIDE != 0).then_some((t & NEXT) as usize)
    })
    .map(|i| ((tree()[i] >> 20 & 31) as u8, i))
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Word {
    pub text: String,
    /// Most people know it.
    pub known: bool,
}

/// A row of letters that stands in the list, or could go on to something that does.
#[derive(Clone)]
struct Trail {
    /// Where the next letter is looked for. Without one there is nothing longer.
    below: Option<usize>,
    text: String,
}

impl Trail {
    fn new() -> Trail {
        Trail { below: Some(0), text: String::new() }
    }

    /// With one more letter, if there is any such word. A whole one goes to `out`.
    fn with(&self, letter: u8, out: &mut Vec<Word>) -> Option<Trail> {
        let (_, i) = beside(self.below?).find(|(l, _)| *l == letter)?;
        let t = tree()[i];
        let mut text = self.text.clone();
        text.push((b'a' + letter) as char);
        if t & ENDS != 0 {
            out.push(Word { text: text.clone(), known: t & STAR != 0 });
        }
        Some(Trail { below: (t & BELOW != 0).then_some(i + 1), text })
    }
}

/// All words of so many letters that most people know.
fn known(long: usize) -> &'static [String] {
    static KNOWN: OnceLock<Vec<Vec<String>>> = OnceLock::new();
    &KNOWN.get_or_init(|| {
        let mut out = vec![vec![]; LONGEST + 1];
        let mut text = String::new();
        // Where to go on, and how much of the text still counts there.
        let mut open = vec![(0, 0)];
        while let Some((i, deep)) = open.pop() {
            let t = tree()[i];
            text.truncate(deep);
            text.push((b'a' + (t >> 20 & 31) as u8) as char);
            if t & STAR != 0 {
                out[deep + 1].push(text.clone());
            }
            if t & BESIDE != 0 {
                open.push(((t & NEXT) as usize, deep));
            }
            if t & BELOW != 0 {
                open.push((i + 1, deep + 1));
            }
        }
        out
    })[long]
}

// ---- letters --------------------------------------------------------------------------------------------

/// How letters lie: in a row, in a square, or on tiles that are moved.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Row(usize),
    Grid,
    Tiles,
}

/// The side of the grid.
pub const GRID: usize = 4;
/// The side of the board on which tiles are moved.
pub const SIDE: usize = 8;
/// Single tiles, two that are joined across, and two that are joined down.
const SINGLE: usize = 5;
const ACROSS: usize = 3;
const DOWN: usize = 3;
/// So many words fit into a move.
const WORDS_MOST: usize = 1600;

/// One tile, or two that are joined.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tile {
    pub letters: String,
    pub down: bool,
    /// The square it lies on at first, or its upper or left half does.
    pub at: usize,
}

/// Letters, and all words that can be made from them, in the order of the alphabet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Board {
    pub letters: String,
    pub tiles: Vec<Tile>,
    pub words: Vec<Word>,
}

/// Chance that comes from a seed.
struct Dice {
    seed: Key,
    count: u64,
}

impl Dice {
    fn below(&mut self, n: usize) -> usize {
        self.count += 1;
        let h = hash("word-dice", &[&self.seed, &self.count.to_be_bytes()]);
        // Nobody can notice by how little the first ones are more likely.
        (u64::from_be_bytes(h[..8].try_into().expect("8")) % n as u64) as usize
    }

    fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            v.swap(i, self.below(i + 1));
        }
    }
}

/// The letters for a seed. Working them out takes a moment, so the last ones are kept.
pub fn board(shape: Shape, seed: &Key) -> Arc<Board> {
    type Kept = Vec<(Shape, Key, Arc<Board>)>;
    static KEPT: Mutex<Kept> = Mutex::new(vec![]);
    let kept = || KEPT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, _, b)) = kept().iter().find(|(s, k, _)| *s == shape && k == seed) {
        return b.clone();
    }
    let mut d = Dice { seed: *seed, count: 0 };
    let b = Arc::new(loop {
        let b = match shape {
            Shape::Row(n) => row(n, &mut d),
            Shape::Grid => grid(&mut d),
            Shape::Tiles => tiles(&mut d),
        };
        if let Some(b) = b.filter(|b| b.is_good(shape)) {
            break b;
        }
    });
    let mut k = kept();
    if k.len() >= 64 {
        k.remove(0);
    }
    k.push((shape, *seed, b.clone()));
    b
}

impl Board {
    fn new(letters: String, tiles: Vec<Tile>, mut words: Vec<Word>) -> Board {
        words.sort();
        words.dedup();
        Board { letters, tiles, words }
    }

    /// Enough to find for everybody, and not more than can be told.
    fn is_good(&self, shape: Shape) -> bool {
        let (least, long) = match shape {
            Shape::Row(6) => (16, 6),
            Shape::Row(n) => (28, n),
            Shape::Grid => (70, 6),
            Shape::Tiles => (160, 6),
        };
        let known = || self.words.iter().filter(|w| w.known);
        self.words.len() <= WORDS_MOST && known().count() >= least && known().any(|w| w.text.len() >= long)
    }
}

/// The letters of a word that most people know, mixed.
fn row(n: usize, d: &mut Dice) -> Option<Board> {
    let from = &known(n)[d.below(known(n).len())];
    let mut l: Vec<u8> = from.bytes().map(|b| b - b'a').collect();
    d.shuffle(&mut l);
    let mut words = vec![];
    fn go(left: &[u8], t: &Trail, out: &mut Vec<Word>) {
        for (i, c) in left.iter().enumerate() {
            if left[..i].contains(c) {
                continue;
            }
            if let Some(t) = t.with(*c, out) {
                let mut rest = left.to_vec();
                rest.remove(i);
                go(&rest, &t, out);
            }
        }
    }
    go(&l, &Trail::new(), &mut words);
    let letters: String = l.iter().map(|c| (b'a' + c) as char).collect();
    // Nobody has to be shown a word that they were to find.
    (!words.iter().any(|w| w.text == letters)).then(|| Board::new(letters, vec![], words))
}

/// How often each letter comes up in the grid. There is no Q, since it would need a U beside it.
const OFTEN: [u8; 26] =
    [80, 20, 32, 38, 112, 15, 24, 27, 72, 3, 13, 50, 30, 62, 68, 30, 0, 66, 58, 70, 36, 11, 14, 3, 20, 3];

fn vowels(l: &[u8]) -> usize {
    l.iter().filter(|c| matches!(**c, 0 | 4 | 8 | 14 | 20)).count()
}

fn grid(d: &mut Dice) -> Option<Board> {
    let all: usize = OFTEN.iter().map(|n| usize::from(*n)).sum();
    let mut one = || {
        let mut at = d.below(all);
        let c = OFTEN.iter().position(|n| {
            let here = at < usize::from(*n);
            at = at.wrapping_sub(usize::from(*n));
            here
        });
        c.expect("less than all") as u8
    };
    let l: Vec<u8> = (0..GRID * GRID).map(|_| one()).collect();
    if !(4..=7).contains(&vowels(&l)) || (0..26).any(|c| l.iter().filter(|x| **x == c).count() > 3) {
        return None;
    }
    fn go(l: &[u8], at: usize, been: u32, t: &Trail, out: &mut Vec<Word>) {
        let Some(t) = t.with(l[at], out) else { return };
        let been = been | 1 << at;
        for to in 0..l.len() {
            let near = (at % GRID).abs_diff(to % GRID) < 2 && (at / GRID).abs_diff(to / GRID) < 2;
            if near && been >> to & 1 == 0 {
                go(l, to, been, &t, out);
            }
        }
    }
    let mut words = vec![];
    (0..l.len()).for_each(|at| go(&l, at, 0, &Trail::new(), &mut words));
    Some(Board::new(l.iter().map(|c| (b'a' + c) as char).collect(), vec![], words))
}

/// Letters that often come together, taken out of words that most people know.
fn tiles(d: &mut Dice) -> Option<Board> {
    let mut some = |n: usize| {
        let of = known(4 + d.below(3));
        let w = &of[d.below(of.len())];
        let at = d.below(w.len() + 1 - n);
        w[at..at + n].to_string()
    };
    let mut all: Vec<(String, bool)> = (0..SINGLE).map(|_| (some(1), false)).collect();
    all.extend((0..ACROSS + DOWN).map(|i| (some(2), i >= ACROSS)));
    let letters: Vec<u8> = all.iter().flat_map(|(t, _)| t.bytes().map(|b| b - b'a')).collect();
    let same = |a: usize| all[..a].contains(&all[a]) && all[a].0.len() > 1;
    let often = |c| letters.iter().filter(|x| **x == c).count();
    if !(5..=8).contains(&vowels(&letters)) || (0..26).any(|c| often(c) > 3) || (0..all.len()).any(same) {
        return None;
    }
    // Across, those that are joined down give one of their letters, and the other way round.
    fn go(all: &[(String, bool)], down: bool, used: u32, t: &Trail, out: &mut Vec<Word>) {
        for (i, (text, d)) in all.iter().enumerate().filter(|(i, _)| used >> i & 1 == 0) {
            let used = used | 1 << i;
            let l: Vec<u8> = text.bytes().map(|b| b - b'a').collect();
            if l.len() == 1 || *d != down {
                for c in l {
                    t.with(c, out).inspect(|t| go(all, down, used, t, out));
                }
            } else if let Some(t) = t.with(l[0], &mut vec![]) {
                t.with(l[1], out).inspect(|t| go(all, down, used, t, out));
            }
        }
    }
    let mut words = vec![];
    for down in [false, true] {
        go(&all, down, 0, &Trail::new(), &mut words);
    }
    words.retain(|w| w.text.len() <= SIDE);
    let letters = all.iter().map(|(t, _)| &t[..]).collect();
    Some(Board::new(letters, lay(&all, d), words))
}

/// The squares under a tile, or nothing if it doesn't lie on the board.
pub fn under(long: usize, down: bool, at: usize) -> Option<Vec<usize>> {
    let along = if down { at / SIDE } else { at % SIDE };
    let fits = at < SIDE * SIDE && along + long <= SIDE;
    fits.then(|| (0..long).map(|k| at + k * if down { SIDE } else { 1 }).collect())
}

/// Puts tiles on the board so that none touches another.
fn lay(all: &[(String, bool)], d: &mut Dice) -> Vec<Tile> {
    'again: loop {
        let mut taken = [false; SIDE * SIDE];
        let mut out = vec![Tile { letters: String::new(), down: false, at: 0 }; all.len()];
        // The large ones first, while there is room.
        for (i, (letters, down)) in all.iter().enumerate().rev() {
            let free = |at: &usize| {
                let on = under(letters.len(), *down, *at)?;
                on.iter().all(|s| !taken[*s]).then_some((*at, on))
            };
            let places: Vec<_> = (0..SIDE * SIDE).filter_map(|at| free(&at)).collect();
            if places.is_empty() {
                continue 'again;
            }
            let (at, on) = &places[d.below(places.len())];
            for s in on {
                let (x, y) = (s % SIDE, s / SIDE);
                for (t, taken) in taken.iter_mut().enumerate() {
                    *taken |= (t % SIDE).abs_diff(x) + (t / SIDE).abs_diff(y) < 2;
                }
            }
            out[i] = Tile { letters: letters.clone(), down: *down, at: *at };
        }
        return out;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHAPES: [Shape; 4] = [Shape::Row(6), Shape::Row(7), Shape::Grid, Shape::Tiles];

    fn is_word(w: &str) -> Option<bool> {
        let mut out = vec![];
        w.bytes().try_fold(Trail::new(), |t, b| t.with(b - b'a', &mut out))?;
        out.last().filter(|x| x.text == w).map(|x| x.known)
    }

    #[test]
    fn the_list() {
        let h = suite_core::crypto::sha256(PACKED);
        let hex: String = h[..8].iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, WORDS, "a new list is a new version of the rules");
        let mut n = 0;
        for l in include_str!("../../words/list.txt").lines() {
            let w = l.trim_end_matches('*');
            assert_eq!(is_word(w), Some(w != l), "{l}");
            n += 1;
        }
        assert_eq!(n, u32::from_be_bytes(PACKED[..4].try_into().unwrap()));
        for w in ["", "a", "qzx", "cat s", "teh", "zzzzzz", "abandonmentss"] {
            let all_letters = w.bytes().all(|b| b.is_ascii_lowercase());
            assert!(!all_letters || is_word(w).is_none(), "{w}");
        }
        let quiet = include_str!("../../words/quiet.txt").lines().filter(|w| !w.starts_with('#'));
        assert!(quiet.filter(|w| is_word(w).is_some_and(|k| k)).count() == 0);
        assert!(known(6).len() > 5000 && known(6).iter().all(|w| w.len() == 6 && is_word(w) == Some(true)));
    }

    #[test]
    fn letters_have_enough_words() {
        for shape in SHAPES {
            let t = std::time::Instant::now();
            let (mut all, mut some) = (vec![], vec![]);
            for i in 0..150u8 {
                let b = board(shape, &[i; 32]);
                assert!(b.is_good(shape) && b.words.len() <= WORDS_MOST);
                all.push(b.words.len());
                some.push(b.words.iter().filter(|w| w.known).count());
                if i < 3 {
                    println!("{} {:?}", b.letters, b.tiles.iter().map(|t| (&t.letters[..], t.at)).collect::<Vec<_>>());
                }
            }
            all.sort();
            some.sort();
            let of = |v: &[usize]| [0, 15, 75, 135, 149].map(|i| v[i]);
            println!("{shape:?}: {:?} words, {:?} known, {:?} each", of(&all), of(&some), t.elapsed() / 150);
        }
    }

    /// Every phone has to get these, now and later.
    #[test]
    fn always_the_same() {
        let all = SHAPES.map(|s| {
            let b = board(s, &[7; 32]);
            let words: Vec<&str> = b.words.iter().map(|w| &w.text[..]).collect();
            let places: Vec<u8> = b.tiles.iter().map(|t| t.at as u8).collect();
            let h = hash("test", &[words.join(" ").as_bytes(), &places]);
            (b.letters.clone(), h[..4].iter().map(|b| format!("{b:02x}")).collect::<String>())
        });
        let all: Vec<_> = all.iter().map(|(l, h)| (&l[..], &h[..])).collect();
        let kept = [
            ("lsdaro", "ca6bae1e"),
            ("emsmtid", "86cbd787"),
            ("terfeyrotmawtgin", "49e5f7c5"),
            ("dacmufimaasewckil", "6b7b98af"),
        ];
        assert_eq!(all, kept, "other letters are a new version of the rules");
    }

    #[test]
    fn tiles_lie_apart() {
        for i in 0..60 {
            let b = board(Shape::Tiles, &[i; 32]);
            let mut on = vec![];
            for t in &b.tiles {
                on.push(under(t.letters.len(), t.down, t.at).unwrap());
            }
            for (i, a) in on.iter().enumerate() {
                for b in on[..i].iter().flatten() {
                    assert!(a.iter().all(|s| (s % SIDE).abs_diff(b % SIDE) + (s / SIDE).abs_diff(b / SIDE) > 1));
                }
            }
        }
        assert!(under(2, false, 7).is_none() && under(2, true, 56).is_none() && under(1, false, 64).is_none());
    }
}
