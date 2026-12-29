//! Basketball against the clock. Both have the same 45 seconds: the hoop stands still, then it moves, then it moves faster, and the
//! ball always comes back to the same places. Each plays when it suits.
//!
//! The first move of each says that the round has begun, and the second one is their shots, covered. When both have sent that, each
//! shows them. A shot is when it was thrown, how far to the side and how hard. What became of it is worked out by both.
//!
//! Everything is in millimetres: x to the side, y away from us, and z up from the floor.

use super::cover;
use super::eight::{Hit, Track, NOWHERE};
use super::fixed::*;
use super::words::Round;
use super::{End, Rules, Timed, View};
use crate::seal::{hash, Key};

const BALL: i64 = mm(120);
/// The middle of the rim, how wide it is and how thick.
const AWAY: i64 = mm(3600);
const HIGH: i64 = mm(3050);
/// The wall behind it.
const WALL: i64 = mm(5600);
const RIM: i64 = mm(229);
const THICK: i64 = mm(9);
/// The board: how far behind the middle of the rim, half its width, its lower and upper edge, and how thick it is.
const BEHIND: i64 = mm(380);
const WIDE: i64 = mm(620);
const LOW: i64 = mm(2930);
const TOP: i64 = mm(3780);
const DEEP: i64 = mm(40);
/// Where the ball leaves the hand, and that it does so at 60 degrees.
const HAND: i64 = mm(1700);
const CLIMB: u32 = 715_827_883;
const FALL: i64 = mm(9810);

/// Steps a second, and how many of them until somebody can throw again.
const STEPS: i64 = 1024;
const TICKS: u32 = 128;
const TIME: u32 = 45 * TICKS;
const GAP: u32 = 112;
const LEAD: u64 = 3000;
const GRACE: u64 = 1500;
/// No more fit into the time.
const MOST: usize = 52;
const LONG: usize = 4 * MOST;
const FLIGHT: i64 = STEPS * 22 / 10;

/// From when on the hoop moves, how long it takes to and fro, both in steps, and how far.
const PARTS: [(i64, i64, i64); 2] = [(15 * STEPS, 5 * STEPS, mm(380)), (30 * STEPS, 3840, mm(520))];

/// A throw: when, in 128ths of a second, and how far to the side and how hard, both as small numbers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Shot {
    at: u32,
    side: u32,
    power: u32,
}

impl Shot {
    fn read(b: &[u8]) -> Option<Shot> {
        let n = u32::from_be_bytes(b.try_into().ok()?);
        let s = Shot { at: n >> 19, side: n >> 10 & 511, power: n & 1023 };
        (s.at < TIME).then_some(s)
    }
}

/// The shots of a round. Nothing if some of them can't have been thrown like that.
fn shots(all: &[u8]) -> Option<Vec<Shot>> {
    let mut out: Vec<Shot> = vec![];
    let mut done = false;
    for b in all.chunks(4) {
        if *b == [255; 4] {
            done = true;
            continue;
        }
        let s = Shot::read(b).filter(|s| !done && out.last().is_none_or(|l| s.at >= l.at + GAP))?;
        out.push(s);
    }
    Some(out)
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
struct Side {
    began: bool,
    covered: Option<Vec<u8>>,
    /// The shots, and the points of each.
    shown: Option<(Vec<Shot>, Vec<u8>)>,
    lied: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Basket {
    /// Where the ball lies for each throw.
    places: [i64; MOST],
    /// To which side the hoop goes first.
    first: i64,
    sides: [Side; 2],
}

struct Fly {
    at: Two,
    z: i64,
    v: Two,
    up: i64,
}

impl Fly {
    /// Bounces off something that is `far` away and may come no closer than `reach`. `n` leads from it to the ball.
    fn bounce(&mut self, n: (Two, i64), far: i64, reach: i64, moves: i64, back: i64) -> Option<i64> {
        let into = -(dot(sub(self.v, (moves, 0)), n.0) + mul(self.up, n.1));
        self.at = add(self.at, times(n.0, reach - far));
        self.z += mul(n.1, reach - far);
        if into <= 0 {
            return None;
        }
        let k = mul(into, back);
        self.v = add(self.v, times(n.0, k));
        self.up += mul(n.1, k);
        Some(into)
    }
}

impl Basket {
    pub fn new(seed: &Key) -> Basket {
        let dice = hash("basket", &[seed]);
        let place = |k: usize| {
            if k < 2 {
                return 0;
            }
            let h = hash("basket-place", &[seed, &[k as u8]]);
            // Not twice about the same place.
            let near = i64::from(u16::from_be_bytes([h[0], h[1]]) % 170) + 100;
            mm(if (k + usize::from(dice[1])).is_multiple_of(2) { near } else { -near })
        };
        Basket {
            places: std::array::from_fn(place),
            first: if dice[0] & 1 == 0 { 1 } else { -1 },
            sides: Default::default(),
        }
    }

    /// Where the middle of the hoop is, and how fast it moves.
    fn hoop(&self, step: i64) -> (i64, i64) {
        let Some((from, turn, far)) = PARTS.iter().rfind(|p| step >= p.0) else { return (0, 0) };
        let (c, s) = direction(((((step - from) % turn) << 32) / turn) as u32);
        // Two pi, with 24 bits after the point.
        let fast = div(105_414_357, div(mm(*turn), mm(STEPS)));
        (self.first * mul(s, *far), self.first * mul(mul(c, *far), fast))
    }

    /// How the ball flies that is thrown as number `k`, and what it is worth.
    fn fly(&self, k: usize, s: Shot) -> (Track, u8) {
        let speed = mm(5600) + i64::from(s.power) * (7 * ONE / 2);
        let way = direction(((i64::from(s.side) - 256) * 854_456) as u32);
        let (along, up) = direction(CLIMB);
        let flat = mul(along, speed);
        let mut b = Fly {
            at: (self.places[k % MOST], 0),
            z: HAND,
            v: (mul(way.1, flat), mul(way.0, flat)),
            up: mul(up, speed),
        };
        let mut t = Track::default();
        let frame = |b: &Fly| vec![[(b.at.0 >> 22) as i16, (b.at.1 >> 22) as i16, (b.z >> 22) as i16, 0, 0]];
        let hard = |v: i64| (v / mm(20)).clamp(1, 255) as u8;
        t.frames.push(frame(&b));
        let (mut points, mut touched) = (0, false);
        let from = i64::from(s.at) * STEPS / i64::from(TICKS);
        for i in 1..=FLIGHT {
            let (x, moves) = self.hoop(from + i);
            let now = (i >> 3) as u16;
            let was = b.z;
            b.up -= FALL >> 10;
            b.at = add(b.at, (b.v.0 >> 10, b.v.1 >> 10));
            b.z += b.up >> 10;
            let off = sub(b.at, (x, AWAY));
            // The rim, a ring as thick as a finger.
            if (b.z - HIGH).abs() < mm(140) && off.0.abs() < mm(370) && off.1.abs() < mm(370) {
                let l = length(off);
                let n = if l > 0 { unit(off) } else { (ONE, 0) };
                let (out, over) = (l - RIM, b.z - HIGH);
                let far = length((out, over));
                if far < BALL + THICK && far > 0 {
                    let n = (times(n, div(out, far)), div(over, far));
                    if let Some(v) = b.bounce(n, far, BALL + THICK, moves, thousandths(1560)) {
                        touched = true;
                        if v > mm(150) {
                            t.events.push((now, Hit::Cup, 0, 0, hard(v)));
                        }
                    }
                }
                if points == 0 && was >= HIGH && b.z < HIGH && l < RIM {
                    points = if touched { 2 } else { 3 };
                    t.events.push((now, Hit::In, 0, points, hard(-b.up)));
                    // The net takes most of what it had to the side.
                    b.v = add((moves / 2, 0), times(sub(b.v, (moves, 0)), thousandths(220)));
                    b.up = mul(b.up, thousandths(620));
                }
            }
            // The closest place of the board.
            let (bx, by) = (b.at.0 - x, b.at.1 - AWAY - BEHIND);
            if points == 0 && by.abs() < mm(300) {
                let near = (bx.clamp(-WIDE, WIDE), by.clamp(0, DEEP), b.z.clamp(LOW, TOP));
                let d = ((bx - near.0, by - near.1), b.z - near.2);
                let far = length((length(d.0), d.1));
                if far < BALL && far > 0 {
                    let n = (times(d.0, div(ONE, far)), div(d.1, far));
                    if let Some(v) = b.bounce(n, far, BALL, moves, thousandths(1660)) {
                        touched = true;
                        if v > mm(150) {
                            t.events.push((now, Hit::Cushion, 0, 0, hard(v)));
                        }
                    }
                }
            }
            // The wall of the hall throws it back.
            if b.at.1 > WALL - BALL && b.v.1 > 0 {
                t.events.push((now, Hit::Table, 0, 0, hard(b.v.1)));
                b.at.1 = WALL - BALL;
                b.v.1 = -mul(b.v.1, thousandths(620));
                touched = true;
            }
            if b.z < BALL && b.up < 0 {
                if b.up < mm(-300) {
                    t.events.push((now, Hit::Table, 0, 0, hard(-b.up)));
                }
                b.z = BALL;
                b.up = mul(-b.up, thousandths(720));
            }
            if i % 8 == 0 {
                t.frames.push(frame(&b));
            }
        }
        t.events.truncate(200);
        (t, points)
    }

    /// The first throws of a round, each as a ball of its own.
    fn first_ones(&self, all: &[Shot]) -> Option<Track> {
        const FEW: usize = 5;
        let from = all.first().map_or(0, |s| s.at);
        let few: Vec<_> = all.iter().take(FEW).take_while(|s| s.at < from + 6 * TICKS).enumerate().collect();
        let frames = vec![vec![[NOWHERE, 0, 0, 0, 0]; few.len().max(1)]; 1 + 9 * TICKS as usize];
        let mut t = Track { frames, ..Default::default() };
        for (k, s) in few {
            let (one, _) = self.fly(k, *s);
            let at = (s.at - from) as usize;
            for (i, f) in one.frames.iter().enumerate() {
                t.frames[at + i][k] = f[0];
            }
            t.events.extend(one.events.iter().map(|e| (e.0 + at as u16, e.1, k as u8, e.3, e.4)));
        }
        t.events.sort_by_key(|e| e.0);
        let last = t.frames.iter().rposition(|f| f.iter().any(|b| b[0] != NOWHERE)).unwrap_or(0);
        t.frames.truncate(last + 2);
        Some(t)
    }

    fn worth(&self, all: &[Shot]) -> Vec<u8> {
        all.iter().enumerate().map(|(k, s)| self.fly(k, *s).1).collect()
    }

    fn both_done(&self) -> bool {
        self.sides.iter().all(|s| s.covered.is_some())
    }

    fn points(&self, who: usize) -> u32 {
        self.sides[who].shown.iter().flat_map(|s| &s.1).map(|p| u32::from(*p)).sum()
    }

    /// Our own shots, also while the other side can't see them.
    fn mine(&self, who: usize, own: &Key) -> Option<(Vec<Shot>, Vec<u8>)> {
        let s = &self.sides[who];
        if s.shown.is_some() {
            return s.shown.clone();
        }
        let all = shots(&cover::open(own, 0, s.covered.as_ref()?)?)?;
        let worth = self.worth(&all);
        Some((all, worth))
    }
}

/// When each was thrown, and its points.
fn told(all: &Option<(Vec<Shot>, Vec<u8>)>) -> String {
    let Some((all, worth)) = all else { return String::new() };
    let one = |(s, w): (&Shot, &u8)| format!("{},{},{},{w}", s.at, s.side, s.power);
    all.iter().zip(worth).map(one).collect::<Vec<_>>().join(" ")
}

impl Timed for Basket {
    fn round(&self, now: u64) -> Round {
        Round { began: now, found: vec![] }
    }

    fn is_fresh(&self, who: usize) -> bool {
        !self.sides[who].began
    }

    fn is_on(&self, who: usize) -> bool {
        self.sides[who].began && self.sides[who].covered.is_none()
    }

    fn is_over(&self, r: &Round, now: u64, more: u64) -> bool {
        now < r.began || now >= r.began + LEAD + u64::from(TIME) * 1000 / u64::from(TICKS) + more
    }

    /// Notes a throw, given as hex, if it can follow the last one and it is the time that it says.
    fn note(&self, r: &mut Round, what: &str, now: u64) -> bool {
        let hex = what.len() == 8 && what.bytes().all(|b| b.is_ascii_hexdigit());
        let Some(n) = u32::from_str_radix(what, 16).ok().filter(|_| hex) else { return false };
        let Some(s) = Shot::read(&n.to_be_bytes()) else { return false };
        let at = r.began + LEAD + u64::from(s.at) * 1000 / u64::from(TICKS);
        let last = r.found.chunks(4).next_back().and_then(Shot::read);
        if now + 200 < at || now > at + GRACE || last.is_some_and(|l| s.at < l.at + GAP) || r.found.len() >= LONG {
            return false;
        }
        r.found.extend(n.to_be_bytes());
        true
    }

    fn done(&self, own: &Key, r: Option<&Round>) -> Vec<u8> {
        let mut all = r.map_or(vec![], |r| r.found.clone());
        all.resize(LONG, 255);
        cover::cover(own, 0, &all)
    }

    fn told(&self, r: &Round) -> String {
        let all = shots(&r.found).unwrap_or_default();
        let worth = self.worth(&all);
        told(&Some((all, worth)))
    }

    fn lead(&self) -> u64 {
        LEAD
    }
}

impl Rules for Basket {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| {
            let s = &self.sides[p];
            s.covered.is_none() || (self.both_done() && s.shown.is_none())
        })
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let s = &mut self.sides[who];
        if !s.began {
            s.began = *m == [1];
            return s.began;
        }
        let Some(covered) = &s.covered else {
            let good = m.len() == cover::MORE + LONG;
            s.covered = good.then(|| m.to_vec());
            return good;
        };
        if m.len() != cover::shown_long(LONG) {
            return false;
        }
        let Some((all, right)) = cover::check(0, covered, m) else { return false };
        let all = shots(all);
        let worth = all.as_ref().map_or(vec![], |a| self.worth(a));
        let s = &mut self.sides[who];
        s.lied = !right || all.is_none();
        s.shown = Some((all.unwrap_or_default(), worth));
        true
    }

    fn end(&self) -> Option<End> {
        let [a, b] = &self.sides;
        if a.shown.is_none() || b.shown.is_none() {
            return None;
        }
        if a.lied || b.lied {
            return Some(End { won: (a.lied != b.lied).then_some(usize::from(a.lied)), why: "changed" });
        }
        let (a, b) = (self.points(0), self.points(1));
        Some(End { won: (a != b).then_some(usize::from(b > a)), why: "baskets" })
    }

    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        if !self.both_done() || self.sides[who].shown.is_some() {
            return None;
        }
        cover::show(own, 0, self.sides[who].covered.as_ref()?)
    }

    fn timed(&self) -> Option<&dyn Timed> {
        Some(self)
    }

    /// A throw of a round that is going on: which one it is, and the throw. Of a whole round it gives the first few.
    fn track(&self, who: usize, m: &[u8]) -> Option<Track> {
        if m.len() == cover::shown_long(LONG) {
            return self.first_ones(&shots(&m[cover::shown_long(0)..])?);
        }
        let (k, s) = m.split_first().filter(|(k, _)| usize::from(**k) < MOST)?;
        let s = Shot::read(s).filter(|_| self.sides[who].began)?;
        Some(self.fly(usize::from(*k), s).0)
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let (mine, theirs) = (&self.sides[me], &self.sides[1 - me]);
        let phase = match () {
            () if !mine.began => "ready",
            () if mine.covered.is_none() => "play",
            () if !self.both_done() => "wait",
            () if self.end().is_none() => "show",
            () => "over",
        };
        let state = match () {
            () if theirs.covered.is_some() => "done",
            () if theirs.began => "play",
            () => "ready",
        };
        let ms = |n: i64| n * 1000 / STEPS;
        let path = PARTS.map(|p| format!("{},{},{}", ms(p.0), ms(p.1), self.first * (p.2 >> 24)));
        let places: Vec<_> = self.places.iter().map(|p| (p >> 24).to_string()).collect();
        let mut v = vec![
            ("phase", phase.into()),
            ("other", state.into()),
            ("time", (TIME * 1000 / TICKS).to_string()),
            ("path", path.join(" ")),
            ("places", places.join(" ")),
        ];
        if phase != "ready" && phase != "play" {
            v.push(("mine", told(&self.mine(me, own))));
        }
        if phase == "over" {
            v.push(("theirs", told(&theirs.shown)));
        }
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LANDS: f64 = 1.732_050_8;

    /// The throw that goes through the middle of the hoop, `long` further and `wide` to the side.
    fn to(g: &Basket, k: usize, at: u32, long: f64, wide: f64) -> Shot {
        // The hoop is met about a second later.
        let hoop = g.hoop(i64::from(at) * 8 + 1022).0;
        let x = ((hoop - g.places[k]) >> 24) as f64 + wide;
        let far = (3600.0 + long).hypot(x);
        let flat = far * (4905.0 / (far * LANDS - 1350.0)).sqrt();
        let power = ((flat * 2.0 - 5600.0) / 3.5).round() as u32;
        Shot { at, side: (256.0 + x.atan2(3600.0 + long) * 800.0).round() as u32, power }
    }

    fn hex(s: Shot) -> String {
        format!("{:08x}", s.at << 19 | s.side << 10 | s.power)
    }

    #[test]
    fn it_goes_in() {
        let g = Basket::new(&[3; 32]);
        for k in 0..45 {
            let (t, points) = g.fly(k, to(&g, k, k as u32 * TICKS, 0.0, 0.0));
            assert_eq!(points, 3, "{k}: {:?}", t.events);
            assert!(t.frames.len() == 282 && t.events.iter().any(|e| e.1 == Hit::In && e.3 == 3));
        }
        // Off the board, off the rim, and past everything.
        let of = |long: f64, wide: f64| g.fly(0, to(&g, 0, 0, long, wide));
        for (long, wide) in [(-900.0, 0.0), (0.0, 600.0), (1500.0, 0.0)] {
            assert_eq!(of(long, wide).1, 0, "{long} {wide}");
        }
        let mut n = [0; 4];
        for long in -30..50 {
            for wide in -16..=16 {
                let (t, p) = of(f64::from(long) * 10.0, f64::from(wide) * 15.0);
                n[usize::from(p)] += 1;
                assert!(p != 2 || t.events.iter().any(|e| matches!(e.1, Hit::Cup | Hit::Cushion)));
            }
        }
        println!("{n:?}");
        assert!(n[2] > 100 && n[3] > 100 && n[0] > 800 && n[1] == 0);
    }

    #[test]
    fn it_stays_small() {
        // Whatever somebody sends, it comes to an end and fits into the numbers.
        let g = Basket::new(&[9; 32]);
        for side in (0..512).step_by(37) {
            for power in (0..1024).step_by(41) {
                for at in [0, 2000, 5759] {
                    let (t, _) = g.fly(7, Shot { at, side, power });
                    let small = |f: &[i16; 5]| f[1].abs() < 32_000 && f[0].abs() < 32_000 && f[2] >= 0;
                    assert!(t.frames.iter().all(|f| small(&f[0])));
                }
            }
        }
    }

    #[test]
    fn only_what_can_be_thrown() {
        let s = |at: u32| (at << 19 | 256 << 10 | 500).to_be_bytes().to_vec();
        let all = |a: &[u32]| shots(&[a.iter().flat_map(|a| s(*a)).collect::<Vec<_>>(), vec![255; 8]].concat());
        assert_eq!(all(&[0, 112, 300]).unwrap().len(), 3);
        assert!(all(&[0, 111]).is_none() && all(&[300, 100]).is_none() && all(&[5760]).is_none());
        assert!(shots(&[vec![255; 4], s(9)].concat()).is_none() && shots(&[1, 2, 3]).is_none());
        assert_eq!(shots(&[]).unwrap().len(), 0);
        let last = (0..MOST as u32).map(|k| k * GAP).collect::<Vec<_>>();
        assert!(*last.last().unwrap() < TIME && TIME <= MOST as u32 * GAP);
        const { assert!(cover::MORE + LONG <= super::super::MOVE_MOST) };
    }

    #[test]
    fn a_round() {
        let mut g = Basket::new(&[3; 32]);
        let owns = [[1; 32], [2; 32]];
        assert!(g.is_fresh(0) && g.awaits() == [true, true] && !g.play(0, &[2]) && g.play(0, &[1]) && g.is_on(0));
        let mut r = g.round(1000);
        let clock = |at: u32| 1000 + LEAD + u64::from(at) * 1000 / 128 + 5;
        let (a, b) = (to(&g, 0, 100, 0.0, 0.0), to(&g, 1, 300, 0.0, 900.0));
        for bad in ["", "zz", "0", "+0000001", "00000000ff", &hex(Shot { at: 6000, ..a })] {
            assert!(!g.note(&mut r, bad, clock(100)), "{bad}");
        }
        assert!(!g.note(&mut r, &hex(a), 1000) && !g.note(&mut r, &hex(a), clock(500)), "at another time");
        assert!(g.note(&mut r, &hex(a), clock(100)) && !g.note(&mut r, &hex(a), clock(100)));
        assert!(g.note(&mut r, &hex(b), clock(300)));
        assert!(Timed::told(&g, &r).ends_with(",0") && Timed::told(&g, &r).contains(",3 "));
        assert!(
            !g.is_over(&r, 48_999, 0) && g.is_over(&r, 49_000, 0) && !g.is_over(&r, 49_000, 9) && g.is_over(&r, 9, 0)
        );
        let m = g.done(&owns[0], Some(&r));
        assert!(!g.play(0, &m[1..]) && g.play(0, &m) && !g.awaits()[0] && g.answer(0, &owns[0]).is_none());
        assert!(g.play(1, &[1]) && g.play(1, &g.done(&owns[1], None)));
        // What is said about it is only for us until both have shown it.
        assert!(g.view(0, &owns[0]).iter().any(|(k, v)| *k == "mine" && v.contains(",3 ")));
        assert!(!g.view(1, &owns[1]).iter().any(|(_, v)| v.contains(",3 ")));
        let shown = [0, 1].map(|p| g.answer(p, &owns[p]).unwrap());
        let mut lies = g.clone();
        assert!(g.play(0, &shown[0]) && g.end().is_none() && g.play(1, &shown[1]));
        assert_eq!((g.end(), g.awaits()), (Some(End { won: Some(0), why: "baskets" }), [false; 2]));
        // Another throw than the one that was covered.
        let mut other = shown[0].clone();
        other[19] ^= 1;
        assert!(!lies.play(0, &other[1..]) && lies.play(0, &other) && lies.play(1, &shown[1]));
        assert_eq!(lies.end(), Some(End { won: Some(1), why: "changed" }));
    }

    #[test]
    fn a_throw_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let g = Basket::new(&[3; 32]);
        let all: Vec<u8> = [(200, 270, 470), (2500, 240, 455), (5000, 300, 480)]
            .iter()
            .enumerate()
            .flat_map(|(k, s)| g.fly(k, Shot { at: s.0, side: s.1, power: s.2 }).0.bytes())
            .collect();
        let h = hash("test", &[&all]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "efe1480af0db");
    }
}
