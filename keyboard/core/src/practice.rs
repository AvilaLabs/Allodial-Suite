//! Learns a person's thumbs from sentences that were given to them, and says what that was worth.
//!
//! The first half of the sentences is what the thumbs are learned from, and the second half is read again twice, once as if nobody were
//! known and once with what the first half has taught. So both numbers come from the very same touches, none of which was learned from.

use crate::board::Board;
use crate::own::Own;
use crate::touch::{Hand, Keys};
use crate::words::{fold_all, Words};

/// One word as it was hit: the touches, and what it had to be.
struct Hits {
    word: String,
    before: String,
    at: Vec<(f32, f32)>,
}

#[derive(Default, Debug, PartialEq)]
pub struct Study {
    pub letters: u32,
    /// outside of the key that was meant
    pub missed: u32,
    /// words in the second half
    pub words: u32,
    /// wrong if nothing were corrected, with the correction for everybody, and with the one for this person
    pub drawn: u32,
    pub everybody: u32,
    pub fitted: u32,
}

/// A touch on a letter, or a space.
type Hit = Option<(f32, f32)>;

/// What it costs to leave out a letter or a touch. A touch farther away than that wasn't meant for the letter.
const GAP: f32 = 2.5;

/// Lines from the app: `s` and a sentence, then what was hit for it: `t` with across and down for a letter, `w` for a space.
fn read(text: &str, keys: &Keys) -> Vec<Vec<Hits>> {
    let mut all: Vec<(&str, Vec<Hit>)> = vec![];
    for l in text.lines() {
        match (l.split_once(' '), all.last_mut()) {
            (Some(("s", s)), _) => all.push((s, vec![])),
            (Some(("t", p)), Some(now)) => {
                let v: Vec<f32> = p.split(' ').filter_map(|n| n.parse().ok()).filter(|v: &f32| v.is_finite()).collect();
                if let [x, y, ..] = v[..] {
                    now.1.push(Some((x, y)));
                }
            }
            (None, Some(now)) if l == "w" => now.1.push(None),
            _ => {}
        }
    }
    all.iter().map(|(s, hit)| split(s, hit, keys)).collect()
}

/// Which touches belong to which word. Somebody may have hit the space bar in the middle of one, or not at all between two.
fn split(sentence: &str, hit: &[Hit], keys: &Keys) -> Vec<Hits> {
    let words = sentence.split_whitespace().map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()));
    // Many put a space after the last word too.
    let hit = &hit[..hit.iter().rposition(|h| h.is_some()).map_or(0, |i| i + 1)];
    let mut out: Vec<Hits> = vec![];
    // Every letter with its word, and None for the spaces
    let mut meant: Vec<(Option<u8>, usize)> = vec![];
    let mut before = String::new();
    for w in words.filter(|w| !fold_all(w).is_empty()) {
        if !out.is_empty() {
            meant.push((None, out.len()));
        }
        meant.extend(fold_all(w).iter().map(|l| (Some(*l), out.len())));
        out.push(Hits { word: w.to_string(), before: before.clone(), at: vec![] });
        before += w;
        before.push(' ');
    }
    let mut whole = vec![true; out.len()];
    let letters: Vec<Option<u8>> = meant.iter().map(|m| m.0).collect();
    let pairs = pairs(&letters, hit, keys);
    // What has no partner belongs where its neighbor before it does.
    let (mut now, mut next) = (0, 0);
    for (j, h) in hit.iter().enumerate() {
        if let Some(p) = pairs.get(next).filter(|p| p.1 == j) {
            now = meant[p.0].1;
            next += 1;
            if h.is_none() {
                continue;
            }
        }
        match (h, out.get_mut(now)) {
            (Some(at), Some(o)) => o.at.push(*at),
            (None, Some(_)) => whole[now] = false,
            _ => {}
        }
    }
    let mut whole = whole.into_iter();
    out.retain(|h| whole.next().unwrap() && !h.at.is_empty());
    out
}

/// The letter and the touch that belong together, by their numbers.
fn pairs(letters: &[Option<u8>], hit: &[Hit], keys: &Keys) -> Vec<(usize, usize)> {
    let far = |l: Option<u8>, p: Hit| match (l, p) {
        (Some(l), Some(p)) => {
            let k = keys.at[l as usize];
            (p.0 - k.0).powi(2) + (p.1 - k.1).powi(2)
        }
        (None, None) => 0.0,
        _ => 2.0 * GAP,
    };
    let (n, m) = (letters.len(), hit.len());
    let mut best = vec![vec![0.0f32; m + 1]; n + 1];
    for i in 0..=n {
        for j in 0..=m {
            best[i][j] = match (i, j) {
                (0, j) => j as f32 * GAP,
                (i, 0) => i as f32 * GAP,
                _ => (best[i - 1][j - 1] + far(letters[i - 1], hit[j - 1]))
                    .min(best[i - 1][j] + GAP)
                    .min(best[i][j - 1] + GAP),
            };
        }
    }
    let (mut i, mut j, mut out) = (n, m, vec![]);
    while i > 0 && j > 0 {
        let d = far(letters[i - 1], hit[j - 1]);
        if best[i][j] == best[i - 1][j - 1] + d {
            if d < GAP {
                out.push((i - 1, j - 1));
            }
            (i, j) = (i - 1, j - 1);
        } else if best[i][j] == best[i - 1][j] + GAP {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    out.reverse();
    out
}

/// The letters of a word with where they were hit.
fn matched(h: &Hits, keys: &Keys) -> Vec<(u8, f32, f32)> {
    let letters: Vec<Option<u8>> = fold_all(&h.word).into_iter().map(Some).collect();
    let hit: Vec<Hit> = h.at.iter().map(|p| Some(*p)).collect();
    pairs(&letters, &hit, keys).iter().map(|(i, j)| (letters[*i].unwrap(), h.at[*j].0, h.at[*j].1)).collect()
}

fn learn(hand: &mut Hand, h: &Hits, keys: &Keys) {
    for (l, x, y) in matched(h, keys) {
        let k = keys.at[l as usize];
        hand.learn(l, x - k.0, y - k.1);
    }
}

fn wrong(words: &Words, hand: Hand, keys: &Keys, h: &[&Hits]) -> u32 {
    let mut own = Own::default();
    own.hand = hand;
    let mut b = Board::new(words, own);
    b.keys(keys.clone());
    b.learn = false;
    h.iter()
        .filter(|h| {
            b.start(&h.before);
            for p in &h.at {
                b.tap(p.0, p.1, false);
            }
            // An apostrophe isn't one of the letters, and is put there by itself or not at all.
            fold_all(&b.finish()) != fold_all(&h.word)
        })
        .count() as u32
}

/// Learns all of it into `hand` in the end.
pub fn study(words: &Words, keys: &Keys, hand: &mut Hand, text: &str) -> Study {
    let all = read(text, keys);
    let (first, second) = all.split_at(all.len() / 2);
    let mut s = Study::default();
    for h in all.iter().flatten() {
        for (l, x, y) in matched(h, keys) {
            s.letters += 1;
            s.missed += (keys.nearest(x, y) != l) as u32;
        }
    }
    let mut half = Hand::default();
    first.iter().flatten().for_each(|h| learn(&mut half, h, keys));
    let rest: Vec<&Hits> = second.iter().flatten().collect();
    s.words = rest.len() as u32;
    let drawn = |h: &&&Hits| h.at.iter().map(|p| keys.nearest(p.0, p.1)).collect::<Vec<u8>>() != fold_all(&h.word);
    s.drawn = rest.iter().filter(drawn).count() as u32;
    s.everybody = wrong(words, Hand::default(), keys, &rest);
    s.fitted = wrong(words, half, keys, &rest);
    all.iter().flatten().for_each(|h| learn(hand, h, keys));
    s
}
