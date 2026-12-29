//! Finds the word that a finger was drawn over the letters for.
//!
//! First come the words that begin and end where the finger did and whose way is about as long. Their straight way from key to key is laid
//! next to the drawn one, and the best few go on. For them, the points where the drawn way passes each letter are looked for, in their order,
//! so that nothing between two of them is far from the straight line that connects them. What the language makes likely counts here too.

use crate::own::{Own, OWN};
use crate::search::{Found, Search};
use crate::touch::Keys;
use crate::words::NONE;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
    /// milliseconds
    pub t: f32,
}

/// What counts how much. `measure tune-glide` found them with real swipes that aren't among the ones in the report.
#[derive(Clone, Debug)]
pub struct Glide {
    /// how much longer than wide a key is
    pub tall: f32,
    /// how exactly people begin and end, and how exactly they pass the letters between
    pub ends: f32,
    pub pass: f32,
    /// how far the way may be from a straight line between two letters
    pub line: f32,
    /// what counts for the whole way at first sight
    pub shape: f32,
    pub length: f32,
    pub language: f32,
    /// each letter that the way stops or turns at without need, and each word for being longer
    pub letter: f32,
    /// a turn of the way that no letter of the word explains
    pub turn: f32,
}

impl Default for Glide {
    fn default() -> Self {
        Glide {
            tall: 1.35,
            ends: 0.37,
            pass: 0.43,
            line: 1.18,
            shape: 0.63,
            length: 2.0,
            language: 1.0,
            letter: 0.0,
            turn: 4.43,
        }
    }
}

/// So many points the way is brought to: at first sight, and for a close look.
const FEW: usize = 20;
const MANY: usize = 44;
const CLOSE: usize = 160;

type P = (f32, f32);

fn far(a: P, b: P) -> f32 {
    ((a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1)).sqrt()
}

/// The same way with `n` points at equal distances.
fn even(way: &[P], n: usize, out: &mut Vec<P>) {
    out.clear();
    let all: f32 = way.windows(2).map(|w| far(w[0], w[1])).sum();
    if all < 1e-4 {
        out.resize(n, way[0]);
        return;
    }
    let step = all / (n - 1) as f32;
    let (mut done, mut i, mut at) = (0.0, 1, way[0]);
    out.push(at);
    while out.len() < n - 1 && i < way.len() {
        let d = far(at, way[i]);
        if done + d >= step {
            let f = (step - done) / d.max(1e-9);
            at = (at.0 + (way[i].0 - at.0) * f, at.1 + (way[i].1 - at.1) * f);
            out.push(at);
            done = 0.0;
        } else {
            done += d;
            at = way[i];
            i += 1;
        }
    }
    out.resize(n, *way.last().unwrap());
}

/// Sums over the first points, so that a line can be laid through any part of the way without going over it again.
#[derive(Clone, Copy, Default)]
struct Sums {
    x: f32,
    y: f32,
    xx: f32,
    yy: f32,
    xy: f32,
}

impl Glide {
    pub fn find(&self, s: &Search, own: &Own, keys: &Keys, way: &[Point]) -> Vec<Found> {
        if way.len() < 2 {
            return vec![];
        }
        let raw: Vec<P> = way.iter().map(|p| (p.x, p.y * self.tall)).collect();
        let at: Vec<P> = keys.at.iter().map(|k| (k.0, k.1 * self.tall)).collect();
        let (first, last) = (raw[0], *raw.last().unwrap());
        let long: f32 = raw.windows(2).map(|w| far(w[0], w[1])).sum();
        let mut few = vec![];
        even(&raw, FEW, &mut few);

        // At first sight
        let mut near: Vec<(f32, u32, u32)> = vec![];
        let mut stack: Vec<(u32, f32, usize)> = vec![];
        let mut letters: Vec<u8> = vec![];
        let begin = |l: u8| far(at[l as usize], first);
        let close = 1.75;
        let mut roots: Vec<(u32, u8)> = s.words.children(0).map(|n| (n, s.words.letter(n))).collect();
        roots.extend(own.children(OWN));
        let (mut line, mut mine) = (vec![], vec![]);
        for (n, l) in roots {
            if begin(l) > close {
                continue;
            }
            stack.push((n, 0.0, 1));
            while let Some((n, len, depth)) = stack.pop() {
                let l = if n & OWN != 0 { own.letter(n) } else { s.words.letter(n) };
                letters.truncate(depth - 1);
                letters.push(l);
                let any =
                    if n & OWN != 0 { own.at(n).iter().any(|w| own.known(*w)) } else { !s.words.at(n).is_empty() };
                if any && depth > 1 && far(at[l as usize], last) < close {
                    let off = (len - long).abs();
                    if off < 1.5 + 0.35 * long {
                        line.clear();
                        line.extend(letters.iter().map(|l| at[*l as usize]));
                        even(&line, FEW, &mut mine);
                        let d: f32 = few.iter().zip(&mine).map(|(a, b)| far(*a, *b)).sum::<f32>() / FEW as f32;
                        let hope = if n & OWN != 0 { 9.0 } else { s.words.best(n) };
                        let cost = d * d / (2.0 * self.shape * self.shape)
                            + self.length * (off / (1.0 + 0.2 * long)).powi(2)
                            + 0.3 * self.language * hope;
                        near.push((cost, n, 0));
                    }
                }
                if len > long * 1.5 + 2.5 {
                    continue;
                }
                let mut push = |c: u32, k: u8| stack.push((c, len + far(at[l as usize], at[k as usize]), depth + 1));
                if n & OWN != 0 {
                    own.children(n).for_each(|(c, k)| push(c, k));
                } else {
                    s.words.children(n).for_each(|c| push(c, s.words.letter(c)));
                }
            }
        }
        if near.len() > CLOSE {
            near.select_nth_unstable_by(CLOSE, |a, b| a.0.total_cmp(&b.0));
            near.truncate(CLOSE);
        }

        // A close look
        let mut many = vec![];
        even(&raw, MANY, &mut many);
        let mut sums = vec![Sums::default(); MANY + 1];
        for (i, p) in many.iter().enumerate() {
            let s = sums[i];
            sums[i + 1] =
                Sums { x: s.x + p.0, y: s.y + p.1, xx: s.xx + p.0 * p.0, yy: s.yy + p.1 * p.1, xy: s.xy + p.0 * p.1 };
        }
        let step = long / (MANY - 1) as f32;
        let turns = turns(&many);
        let mut out: Vec<Found> = vec![];
        let mut path: Vec<u8> = vec![];
        for (_, n, _) in near {
            let ids: Vec<u32> = if n & OWN != 0 {
                own.at(n).iter().copied().filter(|w| own.known(*w)).collect()
            } else {
                s.words.at(n).filter(|w| !s.words.hushed(*w)).collect()
            };
            let Some(any) = ids.first() else { continue };
            path.clear();
            path.extend(crate::words::fold_all(if any & OWN != 0 { own.text(*any) } else { s.words.text(*any) }));
            // Two equal letters are one place.
            path.dedup();
            let cost = self.close(&path, &at, &many, &sums, step, &turns);
            for (i, id) in ids.iter().enumerate() {
                let mark = if i > 0 { 0.1 } else { 0.0 };
                out.push(Found {
                    word: *id,
                    first: NONE,
                    cost: cost + mark + self.language * s.word_cost(own, *id),
                    longer: false,
                });
            }
        }
        out.sort_by(|a, b| a.cost.total_cmp(&b.cost));
        out.dedup_by_key(|f| f.word);
        out.truncate(24);
        out
    }

    /// The cheapest way to say where the letters were passed.
    fn close(&self, path: &[u8], at: &[P], many: &[P], sums: &[Sums], step: f32, turns: &[f32; MANY]) -> f32 {
        let (pass, ends) = (0.5 / (self.pass * self.pass), 0.5 / (self.ends * self.ends));
        let line = 0.5 / (self.line * self.line);
        let mut row = [f32::MAX; MANY];
        let key = |l: u8| at[l as usize];
        let d2 = |a: P, b: P| (a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1);
        row[0] = ends * d2(many[0], key(path[0])) - self.turn * turns[0];
        if path.len() == 1 {
            // The finger stayed on one key, or came back to it.
            let far = many.iter().map(|p| d2(*p, key(path[0]))).sum::<f32>() / MANY as f32;
            return row[0] + 4.0 * pass * far;
        }
        for (k, w) in path.windows(2).enumerate() {
            let (a, b) = (key(w[0]), key(w[1]));
            let dist = far(a, b).max(1e-3);
            // The distance of a point from the straight line is `u * x + v * y + c`.
            let (u, v) = ((b.1 - a.1) / dist, -(b.0 - a.0) / dist);
            let c = -(u * a.0 + v * a.1);
            let end = k + 2 == path.len();
            let mut new = [f32::MAX; MANY];
            let (least, most) = (
                ((dist * 0.45 - 0.9) / step.max(1e-3)).max(1.0) as usize,
                ((dist * 1.7 + 2.2) / step.max(1e-3)) as usize + 1,
            );
            for (j, to) in new.iter_mut().enumerate().skip(k + 1) {
                if end != (j == MANY - 1) && end {
                    continue;
                }
                let here = if end { ends * d2(many[j], b) } else { pass * d2(many[j], b) } - self.turn * turns[j];
                for i in j.saturating_sub(most)..=j.saturating_sub(least) {
                    if row[i] == f32::MAX {
                        continue;
                    }
                    let (s, e) = (sums[i], sums[j + 1]);
                    let n = (j + 1 - i) as f32;
                    let (x, y) = (e.x - s.x, e.y - s.y);
                    let off = u * u * (e.xx - s.xx)
                        + v * v * (e.yy - s.yy)
                        + 2.0 * u * v * (e.xy - s.xy)
                        + 2.0 * c * (u * x + v * y)
                        + n * c * c;
                    // How long the way between them is, against how long it had to be
                    let more = (j - i) as f32 * step - dist;
                    let cost = row[i] + here + line * off.max(0.0) * step + 0.15 * more * more;
                    if cost < *to {
                        *to = cost;
                    }
                }
            }
            row = new;
        }
        let r = row[MANY - 1];
        if r == f32::MAX {
            return 60.0;
        }
        // What the turns are worth that no letter was found at
        r + self.turn * turns.iter().sum::<f32>() + self.letter * path.len() as f32
    }
}

/// How sharply the way turns at each point: 0 for straight on, 1 for back.
fn turns(p: &[P]) -> [f32; MANY] {
    let mut out = [0.0; MANY];
    for i in 2..p.len() - 2 {
        let (a, b, c) = (p[i - 2], p[i], p[i + 2]);
        let (u, v) = ((b.0 - a.0, b.1 - a.1), (c.0 - b.0, c.1 - b.1));
        let n = (u.0 * u.0 + u.1 * u.1).sqrt() * (v.0 * v.0 + v.1 * v.1).sqrt();
        if n > 1e-6 {
            let t = (1.0 - (u.0 * v.0 + u.1 * v.1) / n) / 2.0;
            out[i] = if t > 0.15 { t } else { 0.0 };
        }
    }
    // Only the sharpest point of each turn
    for i in 2..p.len() - 2 {
        if out[i] < out[i - 1] || out[i] < out[i + 1] {
            out[i] = -out[i];
        }
    }
    out.iter_mut().for_each(|t| *t = t.max(0.0));
    out
}
