//! Mini golf on four holes that the numbers of both phones choose out of ten. Somebody plays a hole to its end, then the other
//! one plays that and the next, and so on, so that each sees how the other one did it, and nobody always goes first.
//!
//! A stroke is an angle, how hard it was, and where the moving parts were at that moment. Both phones work out where the ball goes.

use super::eight::{Hit, Track, NOWHERE};
use super::fixed::*;
use super::holes::{hole, Hole, Mover, KINDS, MANY};
use super::{End, Rules, View};
use crate::seal::{hash, Key};

const BALL: i64 = mm(21);
const CUP: i64 = mm(50);
const PIPE: i64 = mm(48);
/// What a ball loses in a second on grass and on sand.
const GRASS: i64 = mm(620);
const SAND: i64 = mm(2700);
const STEPS: i64 = 1024;
const LONGEST: i64 = 16 * STEPS;
/// After so many strokes a hole is over, and counts for one more.
const MOST: u8 = 7;
const HOLES: usize = 4;

/// Who plays which hole, one after the other.
const ORDER: [(usize, usize); 2 * HOLES] = [(0, 0), (1, 0), (1, 1), (0, 1), (0, 2), (1, 2), (1, 3), (0, 3)];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Golf {
    holes: [usize; HOLES],
    /// How far the order has come, and where the ball lies if it isn't on the tee.
    now: usize,
    ball: Option<Two>,
    strokes: u8,
    /// The strokes of each on every hole that is over.
    done: [Vec<u8>; 2],
}

/// How a stroke ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Rest {
    In,
    Water,
    At(Two),
}

/// The bars of what moves, at a time: from, to, half as thick, and how fast any place of it moves.
fn bars(m: &Mover, turn: i64, step: i64, mut each: impl FnMut(Two, Two, i64, &dyn Fn(Two) -> Two)) {
    let angle = (((step % (turn * 8)) << 32) / (turn * 8)) as u32;
    // Two pi through the time of one turn.
    let fast = div(105_414_357, div(mm(turn), mm(128)));
    match *m {
        Mover::Turn(x, y, n, long, wide, side) => {
            let at = (mm(x), mm(y));
            let angle = if side < 0 { angle.wrapping_neg() } else { angle };
            for k in 0..n {
                let way = times(direction(angle.wrapping_add(((k << 32) / n) as u32)), mm(long));
                each(at, add(at, way), mm(wide), &|p| {
                    let d = sub(p, at);
                    (-side * mul(d.1, fast), side * mul(d.0, fast))
                });
            }
        }
        Mover::Slide(a, b, c, d, long, wide) => {
            let (cos, sin) = direction(angle);
            let half = ((c - a) * ONE / 2, (d - b) * ONE / 2);
            let at = add((mm(a) + half.0, mm(b) + half.1), times(half, sin));
            let moves = times(times(half, cos), fast);
            let l = unit(half);
            let end = times(l, mm(long));
            each(sub(at, end), add(at, end), mm(wide), &|_| moves);
        }
    }
}

/// Whether something that moves can come to this place.
fn swept(h: &Hole, p: Two) -> bool {
    h.movers.iter().any(|m| match *m {
        Mover::Turn(x, y, _, long, wide, _) => length(sub(p, (mm(x), mm(y)))) < mm(long + wide + 2) + BALL,
        Mover::Slide(a, b, c, d, long, wide) => {
            let far = mm(long + wide + 2) + BALL;
            p.0 > mm(a.min(c)) - far && p.0 < mm(a.max(c)) + far && p.1 > mm(b.min(d)) - far && p.1 < mm(b.max(d)) + far
        }
    })
}

fn stroke(m: &[u8]) -> Option<(u32, i64, i64)> {
    let m: [u8; 6] = m.try_into().ok()?;
    let n = |i: usize| u16::from_be_bytes([m[i], m[i + 1]]);
    let power = i64::from(n(2));
    (60..=3300).contains(&power).then(|| (u32::from(n(0)) << 16, power, i64::from(n(4))))
}

fn roll(h: &Hole, from: Two, m: &[u8]) -> Option<(Track, Rest)> {
    let (angle, power, phase) = stroke(m).filter(|s| s.2 < h.turn)?;
    let (mut at, mut v) = (from, times(direction(angle), mm(power)));
    let mut t = Track::default();
    let small = |n: i64| (n >> 20) as i16;
    let hard = |v: i64| (v / mm(12)).clamp(1, 255) as u8;
    let frame = |at: Two| vec![[small(at.0), small(at.1), 0, 0, 0]];
    t.frames.push(frame(at));
    let (mut end, mut still, mut sandy, mut over, mut hidden) = (None, 0, false, false, 0);
    let mut was = from;
    for i in 1..=LONGEST {
        let now = (i >> 3) as u16;
        if hidden > 0 {
            // It is in the pipe.
            hidden -= 1;
            if i % 8 == 0 {
                t.frames.push(vec![[NOWHERE, 0, 0, 0, 0]]);
            }
            continue;
        }
        // What pulls at it, and what holds it.
        let mut pull = (0, 0);
        for (a, by) in &h.slopes {
            if a.has(at) {
                pull = add(pull, *by);
            }
        }
        for (m, r, by) in &h.domes {
            let d = sub(*m, at);
            if d.0.abs() < *r && d.1.abs() < *r {
                let far = length(d);
                if far < *r && far > ONE {
                    // Steepest halfway down.
                    let part = div(far, *r);
                    pull = add(pull, times(unit(d), mul(*by, 4 * mul(part, ONE - part))));
                }
            }
        }
        let off = sub(h.cup, at);
        let deep = if off.0.abs() < CUP && off.1.abs() < CUP { length(off) } else { CUP };
        if deep < CUP {
            let part = div(deep, CUP);
            if length(v) < mm(100) + mul(mm(1350), ONE - mul(part, part)) {
                t.events.push((now, Hit::In, 0, 0, hard(length(v))));
                t.frames.push(frame(at));
                end = Some(Rest::In);
                break;
            }
            // Over its edge a fast one is drawn in a little.
            pull = add(pull, times(unit(off), mm(6500)));
        }
        let on_sand = h.sand.iter().any(|a| a.has(at));
        if on_sand && !sandy {
            t.events.push((now, Hit::Table, 0, 0, hard(length(v))));
        }
        sandy = on_sand;
        v = add(v, (pull.0 >> 10, pull.1 >> 10));
        let (fast, less) = (length(v), if on_sand { SAND } else { GRASS } / STEPS);
        v = if fast <= less { (0, 0) } else { sub(v, times(v, div(less, fast))) };
        at = add(at, (v.0 >> 10, v.1 >> 10));
        if let Some([a, b, way]) = h.pipe {
            let far = length(sub(at, a));
            if far < PIPE && !over && length(v) < mm(2300) {
                t.events.push((now, Hit::Pocket, 0, 0, hard(length(v))));
                hidden = 40 * 8;
                v = times(way, (length(v) * 3 / 4).clamp(mm(420), mm(1300)));
                at = b;
                over = true;
                continue;
            }
            over = far < PIPE;
        }
        step(h, &mut at, &mut v, phase * 8 + i, |hit, v| t.events.push((now, hit, 0, 0, hard(v))));
        if h.water.iter().any(|a| a.has(at)) {
            t.events.push((now, Hit::Miss, 0, 0, hard(length(v))));
            t.frames.push(frame(at));
            end = Some(Rest::Water);
            break;
        }
        if i % 8 == 0 {
            t.frames.push(frame(at));
        }
        still = if v == (0, 0) { still + 1 } else { 0 };
        if i % 256 == 0 {
            // What leans against something on a slope never lies quite still.
            if length(sub(at, was)) < ONE && length(v) < mm(20) && !swept(h, at) {
                break;
            }
            was = at;
        }
        // Where something may still push it, it has to lie for a whole turn.
        if still > if swept(h, at) { h.turn * 8 } else { 0 } {
            break;
        }
    }
    t.events.truncate(400);
    // It can't leave the field. If it ever did, it would lie where it was.
    let lies = if h.edge.has(at) && !h.blocks.iter().any(|b| b.has(at)) { at } else { from };
    Some((t, end.unwrap_or(Rest::At(lies))))
}

/// Keeps it out of everything that is hard. Walls come last, so that nothing can push it through them.
fn step(h: &Hole, at: &mut Two, v: &mut Two, time: i64, mut said: impl FnMut(Hit, i64)) {
    let mut bounce = |at: &mut Two, v: &mut Two, from: Two, room: i64, moves: Two, back: i64, hit: Hit| {
        let d = sub(*at, from);
        if d.0.abs() >= room || d.1.abs() >= room {
            return;
        }
        let far = length(d);
        if far >= room || far == 0 {
            return;
        }
        let n = unit(d);
        *at = add(*at, times(n, room - far));
        let into = -dot(sub(*v, moves), n);
        if into > 0 {
            *v = add(*v, times(n, mul(into, ONE + back)));
            if into > mm(25) {
                said(hit, into);
            }
        }
    };
    for m in &h.movers {
        bars(m, h.turn, time, |a, b, wide, moves| {
            let way = sub(b, a);
            let part = div(dot(sub(*at, a), way), dot(way, way).max(1)).clamp(0, ONE);
            let near = add(a, times(way, part));
            bounce(at, v, near, BALL + wide, moves(near), thousandths(550), Hit::Ball);
        });
    }
    for (p, r) in &h.posts {
        bounce(at, v, *p, BALL + r, (0, 0), thousandths(920), Hit::Cup);
    }
    for w in &h.walls {
        if let Some(near) = w.near(*at) {
            bounce(at, v, near, BALL, (0, 0), thousandths(740), Hit::Cushion);
        }
    }
}

impl Golf {
    pub fn new(seed: &Key) -> Golf {
        let dice = hash("golf", &[seed]);
        let mut holes = [0; HOLES];
        for (k, kind) in KINDS.iter().enumerate() {
            holes[k] = kind[usize::from(dice[k]) % kind.len()];
        }
        // The last one is any of the others, but not another easy one.
        let left: Vec<usize> = (0..MANY).filter(|h| !holes[..3].contains(h) && !KINDS[0].contains(h)).collect();
        holes[3] = left[usize::from(dice[3]) % left.len()];
        for (k, h) in holes.iter_mut().enumerate() {
            *h += MANY * usize::from(dice[4] >> k & 1);
        }
        Golf { holes, now: 0, ball: None, strokes: 0, done: Default::default() }
    }

    fn hole(&self, k: usize) -> &'static Hole {
        hole(self.holes[k], BALL)
    }

    /// Who plays, and which hole.
    fn turn(&self) -> Option<(usize, usize)> {
        ORDER.get(self.now).copied()
    }

    fn sum(&self, who: usize) -> u32 {
        self.done[who].iter().map(|n| u32::from(*n)).sum()
    }
}

impl Rules for Golf {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| self.turn().is_some_and(|t| t.0 == p))
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let Some((_, k)) = self.turn().filter(|t| t.0 == who) else { return false };
        let h = self.hole(k);
        let from = self.ball.unwrap_or(h.tee);
        let Some((_, rest)) = roll(h, from, m) else { return false };
        self.strokes += 1;
        match rest {
            Rest::At(p) => self.ball = Some(p),
            // Back to where it was, and that costs one more.
            Rest::Water => self.strokes += 1,
            Rest::In => {}
        }
        if rest == Rest::In || self.strokes >= MOST {
            self.done[who].push(if rest == Rest::In { self.strokes } else { MOST + 1 });
            (self.now, self.ball, self.strokes) = (self.now + 1, None, 0);
        }
        true
    }

    fn end(&self) -> Option<End> {
        let (a, b) = (self.sum(0), self.sum(1));
        self.turn().is_none().then(|| End { won: (a != b).then_some(usize::from(b < a)), why: "strokes" })
    }

    fn track(&self, who: usize, m: &[u8]) -> Option<Track> {
        let (_, k) = self.turn().filter(|t| t.0 == who)?;
        let h = self.hole(k);
        Some(roll(h, self.ball.unwrap_or(h.tee), m)?.0)
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let k = self.turn().map_or(HOLES - 1, |t| t.1);
        let h = self.hole(k);
        let at = |p: &Two| format!("{},{}", p.0 >> 24, p.1 >> 24);
        let fine = |p: &Two| format!("{},{}", p.0 >> 20, p.1 >> 20);
        let row = |a: &[Two]| a.iter().map(fine).collect::<Vec<_>>().join(" ");
        let rows = |a: Vec<String>| a.join(";");
        let strokes = |who: usize| self.done[who].iter().map(|n| n.to_string()).collect::<Vec<_>>().join(" ");
        let pars = (0..HOLES).map(|k| self.hole(k).par.to_string()).collect::<Vec<_>>();
        let mover = |m: &Mover| match *m {
            Mover::Turn(a, b, c, d, e, f) => format!("turn,{a},{b},{c},{d},{e},{f}"),
            Mover::Slide(a, b, c, d, e, f) => format!("slide,{a},{b},{c},{d},{e},{f}"),
        };
        let slope = |s: &(super::holes::Area, Two)| format!("{}|{}", at(&s.1), row(&s.0.all));
        vec![
            ("by", if self.turn().is_some_and(|t| t.0 == me) { "me" } else { "them" }.into()),
            ("hole", k.to_string()),
            ("which", self.holes[k].to_string()),
            ("pars", pars.join(" ")),
            ("mine", strokes(me)),
            ("theirs", strokes(1 - me)),
            ("strokes", self.strokes.to_string()),
            ("most", MOST.to_string()),
            ("ball", if self.turn().is_none() { fine(&h.cup) } else { fine(&self.ball.unwrap_or(h.tee)) }),
            ("tee", fine(&h.tee)),
            ("cup", fine(&h.cup)),
            ("edge", row(&h.edge.all)),
            ("blocks", rows(h.blocks.iter().map(|a| row(&a.all)).collect())),
            ("sand", rows(h.sand.iter().map(|a| row(&a.all)).collect())),
            ("water", rows(h.water.iter().map(|a| row(&a.all)).collect())),
            ("slopes", rows(h.slopes.iter().map(slope).collect())),
            ("domes", rows(h.domes.iter().map(|d| format!("{},{},{}", at(&d.0), d.1 >> 24, d.2 >> 24)).collect())),
            ("posts", rows(h.posts.iter().map(|d| format!("{},{}", at(&d.0), d.1 >> 24)).collect())),
            ("movers", rows(h.movers.iter().map(mover).collect())),
            ("turn", h.turn.to_string()),
            ("pipe", h.pipe.map_or(String::new(), |p| p.iter().map(at).collect::<Vec<_>>().join(" "))),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(angle: u16, power: u16, phase: u16) -> Vec<u8> {
        [angle, power, phase].iter().flat_map(|n| n.to_be_bytes()).collect()
    }

    fn mid(p: Two) -> (f64, f64) {
        (p.0 as f64 / ONE as f64, p.1 as f64 / ONE as f64)
    }

    #[test]
    fn every_hole_can_be_played() {
        for (i, one) in ONES.iter().enumerate() {
            let h = hole(i, BALL);
            assert!(h.edge.has(h.tee) && h.edge.has(h.cup) && !swept(h, h.tee) && !swept(h, h.cup), "{i}");
            // Everything lies within the field, and the mirrored one is the same the other way around.
            assert!(h
                .edge
                .all
                .iter()
                .all(|p| (mm(60)..=mm(1140)).contains(&p.0) && (mm(60)..=mm(1740)).contains(&p.1)));
            let m = hole(i + MANY, BALL);
            assert_eq!((m.walls.len(), m.cup.0), (h.walls.len(), mm(1200) - h.cup.0));
            let mut d = 1_u32;
            for _ in 0..60 {
                d = d.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let m = hit(
                    (d >> 16) as u16,
                    60 + (d >> 8 & 0xfff) as u16 % 3240,
                    (i64::from(d >> 4 & 0xffff) % h.turn) as u16,
                );
                let (t, r) = roll(h, h.tee, &m).unwrap();
                assert!(t.frames.len() <= 2049);
                if let Rest::At(p) = r {
                    assert!(h.edge.has(p), "{i} {m:?}: {:?}", mid(p));
                }
            }
            // Every one can be done with one stroke.
            let (angle, power, phase) = *one;
            assert_eq!(roll(h, h.tee, &hit(angle, power, phase)).unwrap().1, Rest::In, "{i}");
        }
    }

    const ONES: [(u16, u16, u16); MANY] = [
        (43_680, 2500, 32),
        (43_862, 1900, 86),
        (40_404, 2900, 84),
        (60_606, 2900, 62),
        (23_842, 2500, 290),
        (38_948, 1500, 36),
        (25_116, 2700, 28),
        (38_948, 2300, 36),
        (9646, 2300, 46),
        (41_314, 2500, 610),
    ];

    /// How hard the holes are: which part of all strokes goes in at once. HOLES=0,4 for some of them.
    #[test]
    #[ignore = "prints how hard the holes are"]
    fn how_hard_they_are() {
        let some = std::env::var("HOLES").ok();
        for i in 0..MANY {
            if some.as_ref().is_some_and(|s| !s.split(',').any(|n| n.parse() == Ok(i))) {
                continue;
            }
            let h = hole(i, BALL);
            let (mut one, mut all, mut wet, mut long, mut which) = (0, 0, 0, 0, vec![]);
            for angle in (0..65_536).step_by(182) {
                for power in (500..3300).step_by(200) {
                    let m = (angle as u16, power, (angle as i64 % h.turn) as u16);
                    let (t, r) = roll(h, h.tee, &hit(m.0, m.1, m.2)).unwrap();
                    (all, long) = (all + 1, long.max(t.frames.len()));
                    wet += i32::from(r == Rest::Water);
                    if r == Rest::In {
                        one += 1;
                        which.push(m);
                    }
                }
            }
            println!(
                "hole {i}: {one} of {all} go in with one, {wet} into the water, {long} frames, {:?}",
                which.get(one / 2)
            );
        }
    }

    #[test]
    fn what_is_refused() {
        let h = hole(0, BALL);
        for m in [vec![], vec![0; 5], vec![0; 7], hit(0, 59, 0), hit(0, 3301, 0), hit(0, 900, 128), vec![255; 6]] {
            assert!(roll(h, h.tee, &m).is_none() && !Golf::new(&[1; 32]).play(0, &m));
        }
    }

    #[test]
    fn everybody_plays_every_hole() {
        let mut g = Golf::new(&[7; 32]);
        assert!(!g.play(1, &hit(0, 60, 0)));
        let mut order = vec![];
        while let Some((who, k)) = g.turn() {
            order.push((who, k));
            // Nobody gets it in with such small ones.
            for s in 0..MOST {
                assert_eq!((g.strokes, g.awaits()[who], g.awaits()[1 - who], g.end()), (s, true, false, None));
                assert!(g.play(who, &hit(49_152, 60, 0)));
            }
        }
        assert_eq!(order, ORDER);
        assert_eq!((g.sum(0), g.end()), (32, Some(End { won: None, why: "strokes" })));
        assert!(!g.play(0, &hit(0, 60, 0)) && g.track(0, &hit(0, 60, 0)).is_none());
    }

    #[test]
    fn they_are_chosen_by_both() {
        let mut seen = [false; 2 * MANY];
        for s in 0..=255 {
            let g = Golf::new(&[s; 32]);
            let mut plain = g.holes.map(|h| h % MANY);
            plain.sort_unstable();
            assert!(plain.windows(2).all(|w| w[0] < w[1]), "{plain:?}");
            g.holes.iter().for_each(|h| seen[*h] = true);
        }
        assert_eq!(seen, [true; 2 * MANY]);
    }

    #[test]
    fn water_puts_it_back() {
        let mut g = Golf::new(&[1; 32]);
        g.holes[0] = 3;
        // Straight ahead is the first pond.
        assert!(g.play(0, &hit(49_152, 1500, 0)));
        assert_eq!((g.strokes, g.ball), (2, None));
    }

    #[test]
    fn a_stroke_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let all: Vec<u8> = (0..2 * MANY)
            .flat_map(|i| {
                let h = hole(i, BALL);
                roll(h, h.tee, &hit(47_000 + 211 * i as u16, 2300, 40)).unwrap().0.bytes()
            })
            .collect();
        let h = hash("test", &[&all]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "7692dd541a37");
    }
}
