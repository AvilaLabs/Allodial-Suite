//! Three rounds of three arrows at 30, 50 and 70 meters, with a wind that is another one for each arrow and the same for both.
//!
//! An arrow is sent as the place that the sight was on when the string was let go. Both phones work out the flight: it falls, the
//! air slows it down, and the wind takes it along. The arrows of a round are covered until both have shot all three.

use super::board::list;
use super::cover;
use super::eight::{Hit, Track, NOWHERE};
use super::fixed::*;
use super::{End, Rules, View};
use crate::seal::{hash, Key};

/// In millimetres.
const FAR: [i64; 3] = [30_000, 50_000, 70_000];
/// How much higher than the sight says the arrow starts, so that it comes down where the sight is when there is no wind. As a slope,
/// with 24 bits after the point.
const CLIMB: [i64; 3] = [657044, 1252877, 1857447];
const SPEED: i64 = mm(58_000);
const FALL: i64 = mm(9810);
/// How much of its speed the air takes, for each millimetre.
const AIR: i64 = 37;
/// The arrow leaves a little higher than the middle of the target.
const HAND: i64 = mm(200);
const RING: i64 = mm(61);
const THICK: i64 = mm(3);
/// Half the side of what the paper is fixed to, and how high its middle is.
const STRAW: i64 = mm(660);
const HIGH: i64 = mm(1300);
/// The strongest wind of each round, in tenths of a metre a second.
const WINDS: [u32; 3] = [30, 42, 50];
const ARROWS: usize = 3;
const LONG: usize = 4;

/// Where an arrow is: quarters of a millimetre from the middle of the target, to the right and up. Nothing for one that went past it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Arrow {
    at: Option<(i16, i16)>,
    points: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
struct Side {
    /// The arrows of this round, as they were sent.
    covered: Vec<Vec<u8>>,
    /// Those of the rounds that are over.
    shown: Vec<[Arrow; ARROWS]>,
    lied: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Archery {
    /// Tenths of a metre a second, to the right.
    winds: [i64; 9],
    sides: [Side; 2],
}

/// Where the sight was, in quarters of a millimetre on the target.
fn aim(m: &[u8]) -> Option<Two> {
    let m: [u8; LONG] = m.try_into().ok()?;
    let n = |a, b| i64::from(i16::from_be_bytes([a, b])) * ONE / 4;
    Some((n(m[0], m[1]), n(m[2], m[3])))
}

fn quarter(n: i64) -> i16 {
    (n >> 22).clamp(-32_000, 32_000) as i16
}

fn place(round: usize, k: usize) -> u8 {
    (round * ARROWS + k) as u8
}

/// One arrow on its way. A frame has its place in quarters of a millimetre to the side and up, and in four millimetres along the way,
/// and how it points.
fn fly(round: usize, wind: i64, climb: i64, aim: Two) -> (Track, Arrow) {
    let far = mm(FAR[round]);
    let slope = |n: i64| n / FAR[round];
    let (mut x, mut y, mut z) = (0, 0, HAND);
    let mut v = (mul(slope(aim.0), SPEED), SPEED, mul(slope(aim.1) + climb, SPEED));
    let wind = wind * mm(100);
    let mut t = Track::default();
    let frame = |x: i64, y: i64, z: i64, v: (i64, i64, i64)| {
        let lean = |n: i64| (div(n, v.1.max(ONE)) >> 10).clamp(-32_000, 32_000) as i16;
        vec![[quarter(x), (y >> 26).clamp(0, 32_000) as i16, quarter(z), lean(v.0), lean(v.2)]]
    };
    t.frames.push(frame(x, y, z, v));
    let mut end = Arrow { at: None, points: 0 };
    for i in 1..=4 * 1024u32 {
        let past = (v.0 - wind, v.1, v.2);
        let f = mul(length((length((past.0, past.1)), past.2)), AIR);
        v.0 -= mul(past.0, f) >> 10;
        v.1 -= mul(past.1, f) >> 10;
        v.2 -= (mul(past.2, f) + FALL) >> 10;
        let was = (x, y, z);
        x += v.0 >> 10;
        y += v.1 >> 10;
        z += v.2 >> 10;
        let now = (i >> 3) as u16;
        if was.1 < far && y >= far {
            // Exactly there, between two steps.
            let part = div(far - was.1, y - was.1);
            let (a, b) = (was.0 + mul(x - was.0, part), was.2 + mul(z - was.2, part));
            if a.abs() < STRAW && b.abs() < STRAW {
                let ring = (length((a, b)) - THICK).max(0) / RING;
                end = Arrow { at: Some((quarter(a), quarter(b))), points: 10 - ring.min(10) as u32 };
                t.events.push((now, Hit::Stick, 0, end.points as u8, 200));
                t.frames.push(frame(a, far, b, v));
                break;
            }
        }
        if i % 8 == 0 {
            t.frames.push(frame(x, y, z, v));
        }
        if z < -HIGH || y > far + mm(14_000) {
            t.events.push((now, Hit::Miss, 0, 0, 90));
            break;
        }
    }
    (t, end)
}

impl Archery {
    pub fn new(seed: &Key) -> Archery {
        let dice = hash("archery", &[seed]);
        let wind = |k: usize| {
            let n =
                u32::from_be_bytes([0, dice[3 * k], dice[3 * k + 1], dice[3 * k + 2]]) % (2 * WINDS[k / ARROWS] + 1);
            i64::from(n) - i64::from(WINDS[k / ARROWS])
        };
        Archery { winds: std::array::from_fn(wind), sides: Default::default() }
    }

    /// The round that is being shot. It is over when both have shown their arrows.
    fn round(&self) -> usize {
        self.sides.iter().map(|s| s.shown.len()).min().unwrap_or(0)
    }

    fn done(&self, who: usize) -> bool {
        self.sides[who].shown.len() > self.round() || self.sides[who].covered.len() == ARROWS
    }

    fn shoot(&self, round: usize, k: usize, m: &[u8]) -> Option<(Track, Arrow)> {
        Some(fly(round, *self.winds.get(round * ARROWS + k)?, CLIMB[round], aim(m)?))
    }

    fn points(&self, who: usize) -> (u32, usize) {
        let all = self.sides[who].shown.iter().flatten();
        (all.clone().map(|a| a.points).sum(), all.filter(|a| a.points == 10).count())
    }

    /// Our arrows of this round, from the copies that only we can read.
    fn own(&self, who: usize, own: &Key) -> Vec<Arrow> {
        let r = self.round();
        let c = self.sides[who].covered.iter().enumerate();
        c.filter_map(|(k, c)| Some(self.shoot(r, k, &cover::open(own, place(r, k), c)?)?.1)).collect()
    }
}

impl Rules for Archery {
    fn awaits(&self) -> [bool; 2] {
        let over = self.end().is_some();
        std::array::from_fn(|p| {
            !over && self.sides[p].shown.len() == self.round() && (!self.done(p) || self.done(1 - p))
        })
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let r = self.round();
        if !self.done(who) {
            if m.len() != cover::MORE + LONG {
                return false;
            }
            self.sides[who].covered.push(m.to_vec());
            return true;
        }
        if m.len() != ARROWS * cover::shown_long(LONG) {
            return false;
        }
        let mut all = [Arrow { at: None, points: 0 }; ARROWS];
        for (k, part) in m.chunks(cover::shown_long(LONG)).enumerate() {
            let Some((body, right)) = cover::check(place(r, k), &self.sides[who].covered[k], part) else {
                return false;
            };
            let Some((_, a)) = self.shoot(r, k, body) else { return false };
            all[k] = a;
            self.sides[who].lied |= !right;
        }
        self.sides[who].shown.push(all);
        self.sides[who].covered.clear();
        true
    }

    fn end(&self) -> Option<End> {
        let [a, b] = &self.sides;
        let r = self.round();
        if a.shown.len() == b.shown.len() && (a.lied || b.lied) {
            return Some(End { won: (a.lied != b.lied).then_some(usize::from(a.lied)), why: "changed" });
        }
        let (a, b) = (self.points(0), self.points(1));
        // With the same points, more tens win.
        (r == FAR.len()).then(|| End { won: (a != b).then_some(usize::from(b > a)), why: "points" })
    }

    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        if !self.awaits()[who] || !self.done(who) {
            return None;
        }
        let r = self.round();
        let c = self.sides[who].covered.iter().enumerate();
        c.map(|(k, c)| cover::show(own, place(r, k), c)).collect::<Option<Vec<_>>>().map(|v| v.concat())
    }

    fn cover(&self, who: usize, own: &Key, m: &[u8]) -> Vec<u8> {
        if self.done(who) || m.len() != LONG {
            return m.to_vec();
        }
        cover::cover(own, place(self.round(), self.sides[who].covered.len()), m)
    }

    /// An arrow of ours that isn't covered yet, or the three that were shown, one after the other.
    fn track(&self, who: usize, m: &[u8]) -> Option<Track> {
        let r = self.round();
        if m.len() == LONG {
            return Some(self.shoot(r, self.sides[who].covered.len().min(ARROWS - 1), m)?.0);
        }
        if r == FAR.len() || m.len() != ARROWS * cover::shown_long(LONG) {
            return None;
        }
        const PAUSE: usize = 80;
        let mut all = Track::default();
        let mut rest = vec![[NOWHERE, 0, 0, 0, 0]; ARROWS];
        for (k, part) in m.chunks(cover::shown_long(LONG)).enumerate() {
            let (t, _) = self.shoot(r, k, &part[cover::shown_long(0)..])?;
            let from = all.frames.len();
            all.events.extend(t.events.iter().map(|e| (e.0 + from as u16, e.1, k as u8, e.3, e.4)));
            for f in &t.frames {
                rest[k] = f[0];
                all.frames.push(rest.clone());
            }
            all.frames.extend(std::iter::repeat_n(rest.clone(), PAUSE));
        }
        Some(all)
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let r = self.round();
        let over = self.end().is_some();
        let phase = match () {
            () if over => "over",
            () if !self.done(me) => "shoot",
            () if !self.done(1 - me) => "wait",
            () => "show",
        };
        let arrow = |a: &Arrow| match a.at {
            Some((x, y)) => format!("{x},{y},{}", a.points),
            None => "0,0,-1".into(),
        };
        let row = |a: &[Arrow]| a.iter().map(arrow).collect::<Vec<_>>().join(" ");
        let rows = |who: usize, more: Vec<Arrow>| {
            let mut all: Vec<String> = self.sides[who].shown.iter().map(|a| row(a)).collect();
            if !more.is_empty() {
                all.push(row(&more));
            }
            all.join(";")
        };
        let k = (r * ARROWS + self.sides[me].covered.len().min(ARROWS - 1)).min(8);
        let other = if self.sides[1 - me].shown.len() > r { ARROWS } else { self.sides[1 - me].covered.len() };
        vec![
            ("phase", phase.into()),
            ("round", r.to_string()),
            ("far", list(FAR.map(|f| f / 1000))),
            ("wind", self.winds[k].to_string()),
            ("mine", rows(me, self.own(me, own))),
            ("theirs", rows(1 - me, vec![])),
            ("other", other.to_string()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: i64, z: i64) -> Vec<u8> {
        [((x * 4) as i16).to_be_bytes(), ((z * 4) as i16).to_be_bytes()].concat()
    }

    /// Where it arrives, in millimetres.
    fn hit(round: usize, wind: i64, climb: i64, x: i64, z: i64) -> (f64, f64, usize) {
        let (t, a) = fly(round, wind, climb, aim(&at(x, z)).unwrap());
        let (x, z) = a.at.unwrap_or((30_000, -30_000));
        (f64::from(x) / 4.0, f64::from(z) / 4.0, t.frames.len())
    }

    #[test]
    fn it_lands_where_the_sight_was() {
        for (r, climb) in CLIMB.into_iter().enumerate() {
            for (x, z) in [(0, 0), (300, 200), (-400, -400), (500, 0), (0, 500)] {
                let (a, b, n) = hit(r, 0, climb, x, z);
                assert!((a - x as f64).abs() < 6.0 && (b - z as f64).abs() < 6.0, "{r}: {x} {z} is {a} {b}");
                assert!((60..200).contains(&n));
            }
            let (left, right) = (hit(r, -30, climb, 0, 0), hit(r, 30, climb, 0, 0));
            assert!((left.0 + right.0).abs() < 2.0 && right.0 > [30.0, 120.0, 240.0][r], "{left:?} {right:?}");
        }
        // Anything is an arrow, however wild.
        for m in [[127, 255, 127, 255], [128, 0, 128, 0], [127, 255, 128, 0], [255; 4]] {
            for (r, climb) in CLIMB.into_iter().enumerate() {
                let (t, _) = fly(r, 50, climb, aim(&m).unwrap());
                assert!(t.frames.len() < 520);
            }
        }
        assert!(aim(&[1; 3]).is_none() && aim(&[1; 5]).is_none());
    }

    #[test]
    fn rounds() {
        let (a, b) = ([1; 32], [2; 32]);
        let mut g = Archery::new(&[5; 32]);
        for (k, w) in g.winds.iter().enumerate() {
            assert!(w.unsigned_abs() <= u64::from(WINDS[k / 3]));
        }
        for (round, climb) in CLIMB.into_iter().enumerate() {
            for k in 0..3 {
                assert_eq!(g.awaits(), [k < 3, true]);
                // The first one aims against the wind, and the other one doesn't.
                let drift = (-150..150).map(|n| n * 8).min_by_key(|x| {
                    let (_, e) = fly(round, g.winds[round * 3 + k], climb, aim(&at(*x, 0)).unwrap());
                    e.at.map_or(i32::MAX, |p| i32::from(p.0).abs())
                });
                let m = g.cover(0, &a, &at(drift.unwrap(), 0));
                assert!(m.len() == 36 && g.play(0, &m));
                let m = g.cover(1, &b, &at(0, 250));
                assert!(!g.play(1, &m[1..]) && !g.play(1, &at(0, 0)) && g.play(1, &m));
                assert_eq!(g.own(0, &a).last().unwrap().points, 10);
                let v = g.view(1, &b);
                assert!(!v
                    .iter()
                    .any(|(n, v)| *n == "theirs" && v.matches(';').count() == round && round > 0 && k > 0));
            }
            let (x, y) = (g.answer(0, &a).unwrap(), g.answer(1, &b).unwrap());
            assert!(!g.play(0, &x[1..]));
            assert_eq!(g.track(1, &y).unwrap().events.len(), 3);
            assert!(g.play(1, &y) && g.awaits() == [true, false] && g.play(0, &x));
        }
        assert_eq!(g.end(), Some(End { won: Some(0), why: "points" }));
        assert_eq!((g.points(0), g.awaits()), ((90, 9), [false; 2]));
    }

    #[test]
    fn a_changed_arrow() {
        let (a, b) = ([1; 32], [2; 32]);
        let mut g = Archery::new(&[5; 32]);
        for _ in 0..3 {
            for (p, own) in [&a, &b].into_iter().enumerate() {
                let m = g.cover(p, own, &at(9, 400));
                assert!(g.play(p, &m));
            }
        }
        let mut x = g.answer(0, &a).unwrap();
        x[19] ^= 5;
        assert!(g.play(0, &x) && g.end().is_none());
        let y = g.answer(1, &b).unwrap();
        assert!(g.play(1, &y));
        assert_eq!(g.end(), Some(End { won: Some(1), why: "changed" }));
    }

    #[test]
    fn an_arrow_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let (t, _) = fly(1, 27, CLIMB[1], aim(&at(-120, 33)).unwrap());
        let h = hash("test", &[&t.bytes()]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "0cb1b8534022");
    }
}
