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

/// Lines from the app: `s` and a sentence, then what was hit for it: `t` with across and down for a letter, `w` where a word ended.
fn read(text: &str) -> Vec<Vec<Hits>> {
    let mut out = vec![];
    let mut now: Option<(&str, Vec<Vec<(f32, f32)>>)> = None;
    let mut close = |now: Option<(&str, Vec<Vec<(f32, f32)>>)>| {
        let Some((s, mut hit)) = now else { return };
        hit.retain(|h| !h.is_empty());
        let words: Vec<&str> = s.split_whitespace().map(|w| w.trim_matches(|c: char| !c.is_alphanumeric())).collect();
        let mut row = vec![];
        // With a word too many or too few, it can't be said what was meant for what.
        if words.len() == hit.len() {
            let mut before = String::new();
            for (w, at) in words.iter().zip(hit) {
                row.push(Hits { word: w.to_string(), before: before.clone(), at });
                before += w;
                before.push(' ');
            }
        }
        out.push(row);
    };
    for l in text.lines() {
        match l.split_once(' ') {
            Some(("s", s)) => close(now.replace((s, vec![vec![]]))),
            Some(("t", p)) => {
                let v: Vec<f32> = p.split(' ').filter_map(|n| n.parse().ok()).filter(|v: &f32| v.is_finite()).collect();
                if let (Some((_, w)), [x, y, ..]) = (&mut now, &v[..]) {
                    w.last_mut().unwrap().push((*x, *y));
                }
            }
            _ if l == "w" => {
                if let Some((_, w)) = &mut now {
                    w.push(vec![]);
                }
            }
            _ => {}
        }
    }
    close(now);
    out
}

/// Which touch belongs to which letter. Some letters are missing, and some touches are too many.
fn pairs(letters: &[u8], at: &[(f32, f32)], keys: &Keys) -> Vec<(u8, f32, f32)> {
    const GAP: f32 = 2.5;
    let far = |l: u8, p: (f32, f32)| {
        let k = keys.at[l as usize];
        (p.0 - k.0).powi(2) + (p.1 - k.1).powi(2)
    };
    let (n, m) = (letters.len(), at.len());
    let mut best = vec![vec![0.0f32; m + 1]; n + 1];
    for i in 0..=n {
        for j in 0..=m {
            best[i][j] = match (i, j) {
                (0, j) => j as f32 * GAP,
                (i, 0) => i as f32 * GAP,
                _ => (best[i - 1][j - 1] + far(letters[i - 1], at[j - 1]))
                    .min(best[i - 1][j] + GAP)
                    .min(best[i][j - 1] + GAP),
            };
        }
    }
    let (mut i, mut j, mut out) = (n, m, vec![]);
    while i > 0 && j > 0 {
        let d = far(letters[i - 1], at[j - 1]);
        if best[i][j] == best[i - 1][j - 1] + d {
            if d < GAP {
                out.push((letters[i - 1], at[j - 1].0, at[j - 1].1));
            }
            (i, j) = (i - 1, j - 1);
        } else if best[i][j] == best[i - 1][j] + GAP {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    out
}

fn learn(hand: &mut Hand, h: &Hits, keys: &Keys) {
    for (l, x, y) in pairs(&fold_all(&h.word), &h.at, keys) {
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
    let all = read(text);
    let (first, second) = all.split_at(all.len() / 2);
    let mut s = Study::default();
    for h in all.iter().flatten() {
        for (l, x, y) in pairs(&fold_all(&h.word), &h.at, keys) {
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
