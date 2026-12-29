//! Crokinole on a round board: a hole in the middle, three rings around it and eight pegs. Each has eight discs, and they flick them
//! in turns from the outer line, each from their own quarter.
//!
//! While the other one has discs on the board, one of them has to be touched, by the disc that was flicked or by one that it set
//! moving. Otherwise that disc comes off, with all of the same color that were touched. What stops on the outer line or beyond it comes off
//! too. A disc in the hole is 20 points and is taken out at once. The others count at the end, and one that lies on a line
//! counts for the ring outside of it.

use super::eight::{Hit, Track, NOWHERE};
use super::fixed::*;
use super::{End, Rules, View};
use crate::seal::Key;

const EACH: usize = 8;
/// How large a disc is, and the edge of the wood.
const DISC: i64 = mm(20);
const EDGE: i64 = mm(330);
/// The rings of 15 and 10, and the outer line.
const RINGS: [i64; 3] = [mm(102), mm(203), mm(305)];
const HOLE: i64 = mm(22) + ONE / 2;
const PEG: i64 = mm(7);
/// What a disc loses while it slides, in a second.
const DRAG: i64 = mm(720);
const STEPS: i64 = 1024;
/// How far to each side of the middle of the quarter a disc may lie, and be aimed. A whole turn is 65,536.
const ASIDE: i16 = 7500;
const AROUND: i16 = 14_500;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Crokinole {
    /// The discs on the board. The first eight belong to who begins.
    discs: [Option<Two>; 2 * EACH],
    shots: usize,
    /// How many of each were in the hole.
    holes: [u32; 2],
}

impl Default for Crokinole {
    fn default() -> Crokinole {
        Crokinole { discs: [None; 2 * EACH], shots: 0, holes: [0; 2] }
    }
}

fn pegs() -> [Two; 8] {
    std::array::from_fn(|k| times(direction(((2 * k as u64 + 1) << 28) as u32), RINGS[0]))
}

/// What a place counts.
fn worth(at: Two) -> u32 {
    let out = length(at) + DISC;
    [15, 10, 5].into_iter().zip(RINGS).find(|(_, r)| out <= *r).map_or(0, |(n, _)| n)
}

/// Places all along somebody's part of the outer line. Only when none of them is free may a disc be put against another one.
fn line(who: usize) -> impl Iterator<Item = Two> {
    let one = move |place| flick(who, &[i16::to_be_bytes(place), [0; 2], i16::to_be_bytes(1000)].concat());
    (-ASIDE..=ASIDE).step_by(50).filter_map(one).map(|f| f.0)
}

/// Where it lies, which way it goes and how fast, as the one who begins sees it: their quarter is below the middle.
fn flick(who: usize, m: &[u8]) -> Option<(Two, Two)> {
    let m: [u8; 6] = m.try_into().ok()?;
    let n = |i: usize| i16::from_be_bytes([m[i], m[i + 1]]);
    let (place, aim, power) = (n(0), n(2), n(4));
    if !(-ASIDE..=ASIDE).contains(&place) || !(-AROUND..=AROUND).contains(&aim) || !(100..=3400).contains(&power) {
        return None;
    }
    // Below the middle is three quarters of a turn, and the other one sits across.
    let quarter: i64 = if who == 0 { 3 << 30 } else { 1 << 30 };
    let at = quarter + (i64::from(place) << 16);
    let way = at + (1 << 31) + (i64::from(aim) << 16);
    Some((times(direction(at as u32), RINGS[2]), times(direction(way as u32), mm(i64::from(power)))))
}

impl Crokinole {
    fn turn(&self) -> usize {
        self.shots % 2
    }

    /// The board after a flick. Nothing if it isn't allowed.
    fn slide(&self, m: &[u8]) -> Option<(Track, Crokinole)> {
        let who = self.turn();
        if self.shots >= 2 * EACH {
            return None;
        }
        let (from, way) = flick(who, m)?;
        let mut g = self.clone();
        let me = who * EACH + self.shots / 2;
        let lies = |p: Two, room: i64| self.discs.iter().flatten().any(|d| length(sub(*d, p)) < 2 * DISC + room);
        if lies(from, 0) && line(who).any(|p| !lies(p, mm(2))) {
            return None;
        }
        let mine = |i: usize| i / EACH == who;
        let had = g.discs.iter().enumerate().any(|(i, d)| !mine(i) && d.is_some());
        g.discs[me] = Some(from);
        let mut v = [(0, 0); 2 * EACH];
        v[me] = way;
        let mut touched = [false; 2 * EACH];
        let mut met = false;
        let pegs = pegs();
        let mut t = Track::default();
        let small = |n: i64| (n >> 18) as i16;
        let frame = |g: &Crokinole| {
            let one = |d: &Option<Two>| d.map_or([NOWHERE, 0, 0, 0, 0], |d| [small(d.0), small(d.1), 0, 0, 0]);
            g.discs.iter().map(one).collect::<Vec<_>>()
        };
        let hard = |v: i64| (v / mm(10)).clamp(1, 255) as u8;
        t.frames.push(frame(&g));
        for i in 1..=8 * STEPS {
            let now = (i >> 3) as u16;
            let mut still = true;
            for k in 0..2 * EACH {
                let Some(at) = g.discs[k].filter(|_| v[k] != (0, 0)) else { continue };
                still = false;
                let fast = length(v[k]);
                if fast <= DRAG / STEPS {
                    v[k] = (0, 0);
                    continue;
                }
                v[k] = sub(v[k], times(v[k], div(DRAG / STEPS, fast)));
                let mut at = add(at, (v[k].0 >> 10, v[k].1 >> 10));
                if at.0.abs() < mm(115) && at.1.abs() < mm(115) {
                    let off = length(at);
                    // A slow one falls in, a fast one slides over it.
                    let part = div(off, HOLE);
                    if off < HOLE && fast < mm(60) + mul(mm(850), ONE - mul(part, part)) {
                        t.events.push((now, Hit::Pocket, k as u8, 0, hard(fast)));
                        g.discs[k] = None;
                        g.holes[k / EACH] += 1;
                        v[k] = (0, 0);
                        continue;
                    }
                    for peg in &pegs {
                        let d = sub(at, *peg);
                        let far = length(d);
                        if far < DISC + PEG && far > 0 {
                            let n = unit(d);
                            at = add(at, times(n, DISC + PEG - far));
                            let into = -dot(v[k], n);
                            if into > 0 {
                                v[k] = add(v[k], times(n, mul(into, thousandths(1700))));
                                t.events.push((now, Hit::Cushion, k as u8, 0, hard(into)));
                            }
                        }
                    }
                }
                g.discs[k] = Some(at);
                if length(at) > EDGE {
                    t.events.push((now, Hit::Miss, k as u8, 0, hard(fast)));
                    g.discs[k] = None;
                    v[k] = (0, 0);
                    continue;
                }
                for o in 0..2 * EACH {
                    let Some(b) = g.discs[o].filter(|_| o != k) else { continue };
                    let a = g.discs[k].unwrap_or(at);
                    let d = sub(b, a);
                    if d.0.abs() >= 2 * DISC || d.1.abs() >= 2 * DISC {
                        continue;
                    }
                    let far = length(d);
                    if far >= 2 * DISC {
                        continue;
                    }
                    let n = if far > 0 { unit(d) } else { (ONE, 0) };
                    let part = (2 * DISC - far) / 2;
                    g.discs[k] = Some(sub(a, times(n, part)));
                    g.discs[o] = Some(add(b, times(n, part)));
                    let into = dot(sub(v[k], v[o]), n);
                    if into <= 0 {
                        continue;
                    }
                    let push = times(n, mul(into, thousandths(955)));
                    v[k] = sub(v[k], push);
                    v[o] = add(v[o], push);
                    (touched[k], touched[o]) = (true, true);
                    met |= mine(k) != mine(o);
                    if into > mm(8) {
                        t.events.push((now, Hit::Ball, k as u8, o as u8, hard(into)));
                    }
                }
            }
            if i % 8 == 0 {
                t.frames.push(frame(&g));
            }
            if still {
                break;
            }
        }
        t.events.truncate(480);
        // What has to come off now.
        let now = t.frames.len() as u16 + 20;
        let mut off = vec![];
        for (k, touched) in touched.iter().enumerate() {
            let wrong = had && !met && mine(k) && (*touched || k == me);
            if wrong && g.discs[k].is_none() && g.holes[who] > self.holes[who] && k == me {
                // It can't go into the hole either.
                g.holes[who] -= 1;
                off.push((now, Hit::Table, k as u8, 1, 60));
            }
            let Some(at) = g.discs[k] else { continue };
            let over = length(at) + DISC > RINGS[2];
            if wrong || over {
                off.push((now, Hit::Table, k as u8, u8::from(wrong), 60));
                g.discs[k] = None;
            }
        }
        if !off.is_empty() {
            let last = t.frames[t.frames.len() - 1].clone();
            t.frames.extend(std::iter::repeat_n(last, 21));
            t.frames.push(frame(&g));
            t.events.extend(off);
        }
        g.shots += 1;
        Some((t, g))
    }

    fn points(&self, who: usize) -> u32 {
        let on = self.discs[who * EACH..][..EACH].iter().flatten().map(|d| worth(*d)).sum::<u32>();
        20 * self.holes[who] + on
    }
}

impl Rules for Crokinole {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn() && self.shots < 2 * EACH)
    }

    fn play(&mut self, _: usize, m: &[u8]) -> bool {
        let Some((_, g)) = self.slide(m) else { return false };
        *self = g;
        true
    }

    fn end(&self) -> Option<End> {
        let (a, b) = (self.points(0), self.points(1));
        (self.shots == 2 * EACH).then(|| End { won: (a != b).then_some(usize::from(b > a)), why: "discs" })
    }

    fn track(&self, _: usize, m: &[u8]) -> Option<Track> {
        Some(self.slide(m)?.0)
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let discs = self.discs.iter().enumerate().filter_map(|(k, d)| {
            let d = (*d)?;
            Some(format!("{k},{},{},{}", d.0 >> 18, d.1 >> 18, worth(d)))
        });
        let left = |who: usize| EACH - (self.shots + 1 - who) / 2;
        vec![
            ("discs", discs.collect::<Vec<_>>().join(" ")),
            ("side", me.to_string()),
            ("mine", self.points(me).to_string()),
            ("theirs", self.points(1 - me).to_string()),
            ("holes", format!("{} {}", self.holes[me], self.holes[1 - me])),
            ("left", format!("{} {}", left(me), left(1 - me))),
            ("by", if self.turn() == me { "me" } else { "them" }.into()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(place: i16, aim: i16, power: i16) -> Vec<u8> {
        [place, aim, power].iter().flat_map(|n| n.to_be_bytes()).collect()
    }

    fn at(x: i64, y: i64) -> Option<Two> {
        Some((mm(x), mm(y)))
    }

    #[test]
    fn a_soft_one_goes_into_the_hole() {
        // Straight through the middle: too weak, right, and too strong.
        let g = Crokinole::default();
        let mut in_ = vec![];
        for power in (300..2000).step_by(10) {
            let (t, h) = g.slide(&hit(0, 0, power)).unwrap();
            assert_eq!(h.holes[0] == 1, t.events.iter().any(|e| e.1 == Hit::Pocket));
            if h.holes[0] == 1 {
                in_.push(power);
            }
        }
        println!("{:?} to {:?}", in_.first(), in_.last());
        assert!(in_.len() > 25 && in_.len() < 80 && in_.len() as i16 == (in_[in_.len() - 1] - in_[0]) / 10 + 1);
        let (_, h) = g.slide(&hit(0, 0, 400)).unwrap();
        assert_eq!((h.points(0), h.turn(), h.discs[0].is_some()), (5, 1, true));
        // Much too strong is over the edge on the other side.
        let (t, h) = g.slide(&hit(0, 0, 2000)).unwrap();
        assert!(h.discs == [None; 16] && t.events.iter().any(|e| e.1 == Hit::Miss));
    }

    #[test]
    fn it_has_to_touch() {
        let mut g = Crokinole { shots: 2, ..Default::default() };
        g.discs[8] = at(0, -150);
        g.discs[0] = at(120, -220);
        // It meets the other one's disc.
        let (t, h) = g.slide(&hit(0, 0, 1500)).unwrap();
        assert!(t.events.iter().any(|e| e.1 == Hit::Ball && (e.2, e.3) == (1, 8)) && h.discs[0].is_some());
        // Past everything, and it comes off, even out of the hole.
        let (t, h) = g.slide(&hit(3000, 0, 500)).unwrap();
        assert!(h.discs[1].is_none() && h.discs[0].is_some() && h.discs[8].is_some());
        assert!(t.events.iter().any(|e| (e.1, e.2, e.3) == (Hit::Table, 1, 1)));
        g.discs[8] = at(-200, -20);
        let (t, h) = g.slide(&hit(0, 0, 740)).unwrap();
        assert!(t.events.iter().any(|e| e.1 == Hit::Pocket) && h.holes == [0, 0] && h.points(0) == 5);
        // Only one of its own color: both come off.
        g.discs[0] = at(0, -150);
        let (_, h) = g.slide(&hit(0, 0, 900)).unwrap();
        assert!(h.discs[..8] == [None; 8] && h.discs[8].is_some());
        // One of its own color that touches the other: they stay.
        g.discs[8] = at(0, -100);
        let (_, h) = g.slide(&hit(0, 0, 900)).unwrap();
        assert!(h.discs[1].is_some());
    }

    #[test]
    fn rings_and_lines() {
        for (x, n) in [(0, 15), (82, 15), (83, 10), (183, 10), (184, 5), (285, 5), (286, 0)] {
            assert_eq!(worth((mm(x), 0)), n, "{x}");
            assert_eq!(worth((0, mm(-x))), n, "{x}");
        }
        for p in pegs() {
            assert!((length(p) - RINGS[0]).abs() < ONE / 100 && p.0.abs() > mm(30) && p.1.abs() > mm(30));
        }
        // What stops on the outer line comes off.
        let (t, h) = Crokinole::default().slide(&hit(0, 0, 100)).unwrap();
        assert!(h.discs[0].is_none() && t.events.iter().any(|e| (e.1, e.3) == (Hit::Table, 0)));
    }

    #[test]
    fn what_is_refused() {
        let g = Crokinole::default();
        for m in [vec![], vec![0; 5], vec![0; 6], hit(7600, 0, 900), hit(0, 15_000, 900), hit(0, 0, 3500), vec![255; 7]]
        {
            assert!(g.slide(&m).is_none());
        }
        let mut g = Crokinole::default();
        g.discs[3] = at(0, -285);
        assert!(g.slide(&hit(0, 0, 900)).is_none() && g.slide(&hit(3000, 0, 900)).is_some());
        // Seven that lie all along the line don't end the game.
        for k in 0..8 {
            let a = (k as f64 - 3.5) * 0.2;
            g.discs[8 + k] = at((284.0 * a.sin()) as i64, (-284.0 * a.cos()) as i64);
        }
        g.discs[3] = None;
        assert!(line(0).all(|p| g.discs.iter().flatten().any(|d| length(sub(*d, p)) < 2 * DISC + mm(2))));
        assert!(g.slide(&hit(0, 0, 900)).is_some());
    }

    #[test]
    fn everybody_has_eight() {
        let mut g = Crokinole::default();
        for k in 0..16 {
            assert!(g.end().is_none() && g.awaits()[k % 2]);
            let k = k as i16;
            let m = hit((k * 977) % 5000 - 2500, (k * 331) % 900 - 450, 700 + (k * 613) % 1900);
            let (t, _) = g.slide(&m).unwrap();
            assert!(t.frames.len() < 1100 && t.frames.iter().all(|f| f.len() == 16));
            // Nobody lies on somebody else.
            assert!(g.play(k as usize % 2, &m));
            let on: Vec<Two> = g.discs.iter().flatten().copied().collect();
            for (i, a) in on.iter().enumerate() {
                assert!(on[..i].iter().all(|b| length(sub(*a, *b)) > 2 * DISC - ONE), "{on:?}");
            }
        }
        println!("{:?}", g.view(0, &[0; 32]));
        assert!(g.end().is_some() && g.awaits() == [false; 2] && !g.play(0, &hit(0, 0, 900)));
    }

    #[test]
    fn a_flick_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let mut g = Crokinole { shots: 6, ..Default::default() };
        for (k, x, y) in [(0, 10, -90), (1, 60, 40), (8, -20, -140), (9, 5, 60), (10, -90, 30)] {
            g.discs[k] = at(x, y);
        }
        let h = crate::seal::hash("test", &[&g.slide(&hit(700, 120, 2600)).unwrap().0.bytes()]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "a7d436d081c2");
    }
}
