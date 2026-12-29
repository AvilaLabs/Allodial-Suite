//! Eight ball on a table of 1980 by 990 mm.
//!
//! A ball slides until its spin fits its speed, and then it rolls. Where balls touch each other or a cushion there is
//! friction too, so side spin turns the way a ball leaves the cushion. All of it is worked out with whole numbers.
//!
//! The rules are the usual ones of a friendly game: any pocket counts, and after a foul the other one puts the white ball
//! where they like. The eight goes back on its spot if it falls with the first shot.

use super::fixed::*;
use super::{End, Rules, View};
use crate::seal::Key;
use suite_core::wire::{Reader, Writer};

pub const WIDE: i64 = mm(990);
pub const LONG: i64 = mm(1980);
pub const RADIUS: i64 = thousandths(28_575);
/// How far the cushions are open, from the corner and from the middle.
const CORNER: i64 = mm(88);
const MIDDLE: i64 = mm(66);
const FAST: i64 = mm(7200);

const SLIDE: i64 = mm(1962);
const ROLL: i64 = mm(140);
const TWIST: i64 = mm(330);
const BOUNCE: i64 = thousandths(950);
const BALL_RUB: i64 = thousandths(55);
const CUSHION: i64 = thousandths(860);
const CUSHION_RUB: i64 = thousandths(190);

/// The middle of each pocket and its radius.
const POCKETS: [(Two, i64); 6] = [
    ((mm(-12), mm(-12)), mm(58)),
    ((WIDE + mm(12), mm(-12)), mm(58)),
    ((mm(-36), LONG / 2), mm(51)),
    ((WIDE + mm(36), LONG / 2), mm(51)),
    ((mm(-12), LONG + mm(12)), mm(58)),
    ((WIDE + mm(12), LONG + mm(12)), mm(58)),
];

type Wall = (Two, Two);

/// A quarter of the table's cushions, turned over for the others.
fn walls() -> [Wall; 18] {
    let (a, b) = ((mm(47), mm(37)), (mm(12), mm(48)));
    let quarter: [Wall; 4] = [
        // The jaw at the short side, the jaw at the long side, and the one in the middle.
        ((CORNER, 0), (CORNER - a.0, -a.1)),
        ((0, CORNER), (-a.1, CORNER - a.0)),
        ((0, LONG / 2 - MIDDLE), (-b.1, LONG / 2 - MIDDLE + b.0)),
        ((0, CORNER), (0, LONG / 2 - MIDDLE)),
    ];
    let mut out = [((0, 0), (0, 0)); 18];
    for (i, w) in out.iter_mut().take(16).enumerate() {
        let turn = |p: Two| {
            let x = if i / 4 % 2 == 0 { p.0 } else { WIDE - p.0 };
            (x, if i / 8 == 0 { p.1 } else { LONG - p.1 })
        };
        let (a, b) = quarter[i % 4];
        *w = (turn(a), turn(b));
    }
    out[16] = ((CORNER, 0), (WIDE - CORNER, 0));
    out[17] = ((CORNER, LONG), (WIDE - CORNER, LONG));
    out
}

#[derive(Clone, Copy, Debug, Default)]
struct Ball {
    at: Two,
    /// Its speed.
    v: Two,
    /// The speed it would have if it rolled the way it turns.
    w: Two,
    /// Turning about the upright axis, as the speed of its side.
    z: i64,
    on: bool,
}

impl Ball {
    fn still(&self) -> bool {
        self.v == (0, 0) && self.w == (0, 0) && self.z == 0
    }

    /// `h` says how small the step is: a second has 2^h of them.
    fn move_on(&mut self, h: u32) {
        let slip = sub(self.v, self.w);
        let s = length(slip);
        if s > (SLIDE * 7 / 2) >> h {
            let push = times(unit(slip), SLIDE >> h);
            self.v = sub(self.v, push);
            self.w = add(self.w, (push.0 * 5 / 2, push.1 * 5 / 2));
        } else {
            self.v = sub(self.v, (slip.0 * 2 / 7, slip.1 * 2 / 7));
            let speed = length(self.v);
            let less = ROLL >> h;
            self.v = if speed <= less { (0, 0) } else { sub(self.v, times(unit(self.v), less)) };
            self.w = self.v;
        }
        let less = TWIST >> h;
        self.z = if self.z.abs() <= less { 0 } else { self.z - less * self.z.signum() };
        self.at = add(self.at, (self.v.0 >> h, self.v.1 >> h));
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hit {
    Ball = 0,
    Cushion = 1,
    Pocket = 2,
    /// The same three in the cup game: a cup, the table, and in.
    Cup = 3,
    Table = 4,
    In = 5,
    /// An arrow or a dart that stays where it arrived, and one that doesn't arrive.
    Stick = 6,
    Miss = 7,
}

/// What happened, and where everything was meanwhile. Times are in 128ths of a second.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Track {
    /// When, what, which ball, the other ball or the pocket, and how hard, up to 255.
    pub events: Vec<(u16, Hit, u8, u8, u8)>,
    /// For each moment and ball: the place in 16ths of a millimetre, and how it turns, in millimetres a second.
    pub frames: Vec<Vec<[i16; 5]>>,
}

impl Track {
    pub fn bytes(&self) -> Vec<u8> {
        let mut out = vec![];
        let mut put = |n: u16| out.extend(n.to_be_bytes());
        put(self.events.len() as u16);
        put(self.frames.len() as u16);
        put(self.frames.first().map_or(0, Vec::len) as u16);
        for (t, h, a, b, hard) in &self.events {
            put(*t);
            put(u16::from(*h as u8) << 8 | u16::from(*a));
            put(u16::from(*b) << 8 | u16::from(*hard));
        }
        self.frames.iter().flatten().flatten().for_each(|n| put(*n as u16));
        out
    }
}

pub const NOWHERE: i16 = i16::MIN;

fn small(n: i64, bits: u32) -> i16 {
    (n >> bits).clamp(-32_767, 32_767) as i16
}

/// What the rules want to know about a shot.
#[derive(Default)]
struct Told {
    first: Option<usize>,
    potted: Vec<usize>,
    /// Something touched a cushion after the white ball met another one.
    cushion: bool,
}

struct Table {
    balls: [Ball; 16],
    walls: [Wall; 18],
    time: u64,
    told: Told,
    track: Track,
}

impl Table {
    fn event(&mut self, h: Hit, a: usize, b: usize, hard: i64) {
        if self.track.events.len() < 2000 {
            let at = (self.time >> 9).min(65_535) as u16;
            self.track.events.push((at, h, a as u8, b as u8, (hard / mm(12)).clamp(1, 255) as u8));
        }
    }

    fn meet(&mut self, a: usize, b: usize) {
        let (p, q) = (self.balls[a], self.balls[b]);
        let d = sub(q.at, p.at);
        if d.0.abs() >= 2 * RADIUS || d.1.abs() >= 2 * RADIUS || length(d) >= 2 * RADIUS {
            return;
        }
        let close = sub(p.v, q.v);
        // Back to the moment they touched.
        let small = |t: Two| (i128::from(t.0 >> 8), i128::from(t.1 >> 8));
        let ((dx, dy), (vx, vy)) = (small(d), small(close));
        let r = i128::from(RADIUS >> 7);
        let (aa, bb, cc) = (vx * vx + vy * vy, dx * vx + dy * vy, dx * dx + dy * dy - r * r);
        if bb <= 0 || aa == 0 {
            // They lie in each other and don't come closer.
            let n = unit(if d == (0, 0) { (ONE, 0) } else { d });
            let half = (2 * RADIUS - length(d)) / 2 + 256;
            self.balls[a].at = sub(p.at, times(n, half));
            self.balls[b].at = add(q.at, times(n, half));
            return;
        }
        let root = ((bb * bb - aa * cc).max(0) as u128).isqrt() as i128;
        // With 32 bits after the point, and never longer than the step was.
        let t = (((root - bb) << 32) / aa).clamp(0, 1 << 22) as i64;
        let back = |v: Two| -> Two {
            (((i128::from(v.0) * i128::from(t)) >> 32) as i64, ((i128::from(v.1) * i128::from(t)) >> 32) as i64)
        };
        let (pa, qa) = (sub(p.at, back(p.v)), sub(q.at, back(q.v)));
        let n = unit(sub(qa, pa));
        let hard = dot(close, n);
        if hard <= 0 {
            return;
        }
        let push = mul(hard, (ONE + BOUNCE) / 2);
        let side = (-n.1, n.0);
        let slip = dot(close, side) + p.z + q.z;
        let rub = mul(push, BALL_RUB).min(slip.abs() / 7) * slip.signum();
        let give = add(times(n, push), times(side, rub));
        let (x, y) = (&mut self.balls[a], sub(p.v, give));
        x.v = y;
        x.z -= rub * 5 / 2;
        x.at = add(pa, back(y));
        let (x, y) = (&mut self.balls[b], add(q.v, give));
        x.v = y;
        x.z -= rub * 5 / 2;
        x.at = add(qa, back(y));
        if a == 0 && self.told.first.is_none() {
            self.told.first = Some(b);
        }
        self.event(Hit::Ball, a, b, hard);
    }

    fn cushion(&mut self, i: usize) {
        let b = self.balls[i];
        let inside = |v: i64, most: i64| v >= RADIUS && v <= most - RADIUS;
        if inside(b.at.0, WIDE) && inside(b.at.1, LONG) {
            return;
        }
        for k in 0..self.walls.len() {
            let b = self.balls[i];
            let (from, to) = self.walls[k];
            let (along, d) = (sub(to, from), sub(b.at, from));
            let whole = length(along);
            let u = unit(along);
            let p = add(from, times(u, dot(d, u).clamp(0, whole)));
            let out = sub(b.at, p);
            let far = length(out);
            if far >= RADIUS || far == 0 {
                continue;
            }
            let n = unit(out);
            let ball = &mut self.balls[i];
            ball.at = add(p, times(n, RADIUS));
            let hard = -dot(b.v, n);
            if hard <= 0 {
                continue;
            }
            // It takes more from a fast ball.
            let bounce = CUSHION - mul(thousandths(160), div(hard, FAST).min(ONE));
            let up = mul(hard, bounce);
            let side = (-n.1, n.0);
            let slip = dot(b.v, side) - b.z;
            let rub = mul(hard + up, CUSHION_RUB).min(slip.abs() * 2 / 7) * slip.signum();
            ball.v = add(times(n, up), times(side, dot(b.v, side) - rub));
            ball.z += rub * 5 / 2;
            // The cushion touches it above its middle and takes most of the roll towards it.
            ball.w = add(times(n, up / 5), times(side, dot(b.w, side)));
            if self.told.first.is_some() {
                self.told.cushion = true;
            }
            if hard > mm(15) {
                self.event(Hit::Cushion, i, k, hard);
            }
        }
    }

    fn pocket(&mut self, i: usize) {
        let at = self.balls[i].at;
        let near = |v: i64, most: i64| v < mm(45) || v > most - mm(45);
        if !near(at.0, WIDE) || !(near(at.1, LONG) || (at.1 - LONG / 2).abs() < mm(90)) {
            return;
        }
        let gone = at.0 < mm(-20) || at.0 > WIDE + mm(20) || at.1 < mm(-20) || at.1 > LONG + mm(20);
        let far = |k: &usize| length(sub(at, POCKETS[*k].0)) - POCKETS[*k].1;
        let k = (0..6).min_by_key(far).expect("six");
        if far(&k) < 0 || gone {
            let hard = length(self.balls[i].v);
            self.balls[i] = Ball { at, ..Default::default() };
            self.told.potted.push(i);
            self.event(Hit::Pocket, i, k, hard);
        }
    }

    fn frame(&mut self) {
        let f = self.balls.iter().map(|b| {
            if b.on {
                [small(b.at.0, 20), small(b.at.1, 20), small(b.w.0, 24), small(b.w.1, 24), small(b.z, 24)]
            } else {
                [NOWHERE, 0, 0, 0, 0]
            }
        });
        self.track.frames.push(f.collect());
    }

    /// Until everything lies still. A minute is far more than any shot takes.
    fn run(&mut self) {
        self.frame();
        while self.time < 60 << 16 {
            let moving = |b: &Ball| b.on && !b.still();
            let fastest = self.balls.iter().filter(|b| b.on).map(|b| b.v.0.abs().max(b.v.1.abs())).max().unwrap_or(0);
            if !self.balls.iter().any(moving) {
                break;
            }
            // Fast balls go in shorter steps.
            let h = if fastest > mm(1200) { 12 } else { 10 };
            for b in self.balls.iter_mut().filter(|b| moving(b)) {
                b.move_on(h);
            }
            for a in 0..16 {
                for b in a + 1..16 {
                    let (x, y) = (&self.balls[a], &self.balls[b]);
                    if x.on && y.on && (!x.still() || !y.still()) {
                        self.meet(a, b);
                    }
                }
            }
            for i in 0..16 {
                if moving(&self.balls[i]) {
                    self.cushion(i);
                    self.pocket(i);
                    if self.told.potted.contains(&i) {
                        self.balls[i].on = false;
                    }
                }
            }
            let before = self.time >> 9;
            self.time += 1 << (16 - h);
            if self.time >> 9 != before {
                self.frame();
            }
        }
        self.frame();
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shot {
    pub angle: u32,
    pub power: u16,
    /// Where the cue touches the ball, to the side and up, from -100 to 100 for as far out as it goes without slipping.
    pub side: i8,
    pub up: i8,
    /// Where the white ball was put, in 16ths of a millimetre.
    pub put: Option<(u16, u16)>,
}

impl Shot {
    pub fn read(m: &[u8]) -> Option<Shot> {
        let mut r = Reader(m);
        let angle = u32::from_be_bytes(r.array()?);
        let power = u16::from_be_bytes(r.array()?);
        let [side, up] = r.array::<2>()?.map(|b| b as i8);
        let two = |r: &mut Reader| Some(u16::from_be_bytes(r.array()?));
        let put = if r.is_empty() { None } else { Some((two(&mut r)?, two(&mut r)?)) };
        let round = i32::from(side).pow(2) + i32::from(up).pow(2) <= 10_100;
        (r.is_empty() && power > 0 && round).then_some(Shot { angle, power, side, up, put })
    }

    #[cfg(test)]
    pub fn write(&self) -> Vec<u8> {
        let mut out = [&self.angle.to_be_bytes()[..], &self.power.to_be_bytes()].concat();
        out.extend([self.side as u8, self.up as u8]);
        if let Some((x, y)) = self.put {
            out.extend(x.to_be_bytes());
            out.extend(y.to_be_bytes());
        }
        out
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Eight {
    /// Nothing for one that is in a pocket.
    balls: [Option<Two>; 16],
    turn: usize,
    /// 1 for the full ones, 2 for the striped ones, as soon as it is settled.
    groups: [u8; 2],
    hand: bool,
    broken: bool,
    /// What was wrong with the last shot.
    foul: &'static str,
    /// In the order they fell.
    potted: Vec<u8>,
    end: Option<End>,
}

const FOULS: [&str; 5] = ["", "white", "nothing", "wrong", "cushion"];
const WHYS: [&str; 2] = ["eight", "eight-early"];

fn group(ball: usize) -> u8 {
    match ball {
        1..=7 => 1,
        9..=15 => 2,
        _ => 0,
    }
}

impl Eight {
    pub fn new(seed: &Key) -> Eight {
        let mut order: Vec<usize> = (1..16).filter(|b| *b != 8).collect();
        let mut dice = seed.iter().copied().cycle();
        let mut next = move || u32::from(dice.next().expect("endless"));
        for i in (1..order.len()).rev() {
            order.swap(i, (next() * 256 + next()) as usize % (i + 1));
        }
        order.insert(4, 8);
        // One of each kind in the corners.
        if group(order[10]) == group(order[14]) {
            let k =
                (0..15).find(|k| *k != 4 && *k != 10 && group(order[*k]) != group(order[14])).expect("seven of each");
            order.swap(10, k);
        }
        let mut balls = [None; 16];
        balls[0] = Some((WIDE / 2, LONG * 3 / 4));
        let (gap, mut k) = (2 * RADIUS + thousandths(500), 0);
        for row in 0..5i64 {
            for i in 0..=row {
                // Nobody racks them perfectly, so no two games open the same.
                let mut off = || thousandths(i64::from(next()) * 400 / 255 - 200);
                let x = WIDE / 2 + gap * (2 * i - row) / 2 + off();
                balls[order[k]] = Some((x, LONG / 4 - mul(gap * row, thousandths(866)) + off()));
                k += 1;
            }
        }
        Eight { balls, turn: 0, groups: [0; 2], hand: false, broken: false, foul: "", potted: vec![], end: None }
    }

    fn left(&self, group_: u8) -> usize {
        (1..16).filter(|b| group(*b) == group_ && self.balls[*b].is_some()).count()
    }

    fn free(&self, at: Two) -> bool {
        let others = self.balls[1..].iter().flatten();
        let inside = |v: i64, most: i64| v >= RADIUS && v <= most - RADIUS;
        inside(at.0, WIDE) && inside(at.1, LONG) && others.into_iter().all(|b| length(sub(*b, at)) >= 2 * RADIUS)
    }

    fn shoot(&self, s: &Shot) -> Option<Table> {
        let white = match s.put {
            Some((x, y)) if self.hand => Some((i64::from(x) << 20, i64::from(y) << 20)).filter(|at| self.free(*at)),
            None if !self.hand => self.balls[0],
            _ => None,
        }?;
        let mut t = Table {
            balls: self.balls.map(|b| Ball { at: b.unwrap_or_default(), on: b.is_some(), ..Default::default() }),
            walls: walls(),
            time: 0,
            told: Told::default(),
            track: Track::default(),
        };
        let way = direction(s.angle);
        let speed = FAST / 65_535 * i64::from(s.power);
        // The cue touches it at most half a radius off its middle.
        let spin = |n: i8| speed / 80 * i64::from(n);
        t.balls[0] = Ball { at: white, v: times(way, speed), w: times(way, spin(s.up)), z: -spin(s.side), on: true };
        t.run();
        Some(t)
    }

    pub fn track(&self, m: &[u8]) -> Option<Track> {
        Some(self.shoot(&Shot::read(m)?)?.track)
    }

    fn judge(&mut self, t: &Table) {
        let me = self.turn;
        let told = &t.told;
        let opening = !self.broken;
        let mine = self.groups[me];
        let on_eight = mine != 0 && self.left(mine) == 0;
        let good_first = |b: usize| match (opening, mine) {
            (true, _) => true,
            (_, 0) => b != 8,
            (_, g) => group(b) == g || (b == 8 && on_eight),
        };
        for b in 0..16 {
            // A little is rounded off, so a table is the same whether it was just played or read again.
            self.balls[b] = t.balls[b].on.then_some((t.balls[b].at.0 >> 14 << 14, t.balls[b].at.1 >> 14 << 14));
        }
        self.broken = true;
        self.foul = match told.first {
            _ if told.potted.contains(&0) => "white",
            None => "nothing",
            Some(b) if !good_first(b) => "wrong",
            _ if !told.cushion && told.potted.is_empty() => "cushion",
            _ => "",
        };
        let foul = !self.foul.is_empty();
        if told.potted.contains(&8) {
            if opening {
                self.balls[8] = Some(self.spot());
            } else {
                let won = on_eight && !foul;
                let why = if won { "eight" } else { "eight-early" };
                self.end = Some(End { won: Some(if won { me } else { 1 - me }), why });
            }
        }
        self.potted.extend(told.potted.iter().filter(|b| group(**b) != 0).map(|b| *b as u8));
        let fell = told.potted.iter().map(|b| group(*b)).find(|g| *g != 0);
        if let (Some(g), false, false, 0) = (fell, opening, foul, mine) {
            self.groups[me] = g;
            self.groups[1 - me] = 3 - g;
        }
        let mine = self.groups[me];
        let again = told.potted.iter().any(|b| group(*b) != 0 && (mine == 0 || group(*b) == mine));
        if foul || !again {
            self.turn = 1 - me;
        }
        self.hand = foul;
        if foul {
            self.balls[0] = None;
        }
    }

    /// The first free place from the spot towards the short side.
    fn spot(&self) -> Two {
        let at = |i: i64| (WIDE / 2, LONG / 4 - mm(i));
        (0..460)
            .map(at)
            .find(|p| self.free(*p) && self.balls[0].is_none_or(|w| length(sub(w, *p)) >= 2 * RADIUS))
            .unwrap_or(at(0))
    }

    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        for b in &self.balls {
            w.num(b.map_or(0, |b| b.0 as u64 + 1));
            w.num(b.map_or(0, |b| b.1 as u64));
        }
        let flags = [self.turn == 1, self.hand, self.broken];
        w.byte(flags.iter().enumerate().map(|(i, f)| u8::from(*f) << i).sum());
        w.raw(&self.groups);
        w.byte(FOULS.iter().position(|f| *f == self.foul).unwrap_or(0) as u8);
        w.bytes(&self.potted);
        let e = self.end.map_or(0, |e| 1 + e.won.unwrap_or(0) as u8 + if e.why == WHYS[1] { 2 } else { 0 });
        w.byte(e);
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Eight> {
        let mut r = Reader(b);
        let mut balls = [None; 16];
        for b in &mut balls {
            let (x, y) = (r.num()?, r.num()?);
            *b = x.checked_sub(1).map(|x| (x as i64, y as i64));
        }
        let flags = r.byte()?;
        let groups = r.array()?;
        let foul = FOULS.get(usize::from(r.byte()?))?;
        let potted = r.bytes()?.to_vec();
        let e = r.byte()?.checked_sub(1);
        let end = e.map(|e| End { won: Some(usize::from(e & 1)), why: WHYS[usize::from(e >> 1 & 1)] });
        let turn = usize::from(flags & 1);
        Some(Eight { balls, turn, groups, hand: flags & 2 != 0, broken: flags & 4 != 0, foul, potted, end })
    }
}

impl Rules for Eight {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && self.end.is_none())
    }

    fn play(&mut self, _who: usize, m: &[u8]) -> bool {
        let Some(t) = Shot::read(m).and_then(|s| self.shoot(&s)) else { return false };
        self.judge(&t);
        true
    }

    fn end(&self) -> Option<End> {
        self.end
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let place = |b: &Option<Two>| match b {
            Some((x, y)) => format!("{},{}", x >> 20, y >> 20),
            None => "-".into(),
        };
        vec![
            ("balls", self.balls.iter().map(place).collect::<Vec<_>>().join(" ")),
            ("group", self.groups[me].to_string()),
            ("hand", u8::from(self.hand).to_string()),
            ("broken", u8::from(self.broken).to_string()),
            ("foul", self.foul.into()),
            ("potted", self.potted.iter().map(u8::to_string).collect::<Vec<_>>().join(" ")),
            ("by", if self.turn == me { "me" } else { "them" }.into()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(balls: &[(usize, i64, i64)]) -> Eight {
        let mut e = Eight::new(&[3; 32]);
        e.balls = [None; 16];
        balls.iter().for_each(|(b, x, y)| e.balls[*b] = Some((mm(*x), mm(*y))));
        e.broken = true;
        e
    }

    fn shot(degrees: f64, power: u16, side: i8, up: i8) -> Shot {
        Shot { angle: (degrees / 360.0 * 4_294_967_296.0) as i64 as u32, power, side, up, put: None }
    }

    #[test]
    fn balls_do_what_balls_do() {
        // Straight into each other: with a little speed the white one rolls after, with draw it comes back, and hit under
        // its middle just so it stays about there.
        let e = table(&[(0, 495, 1400), (1, 495, 1300)]);
        let go = |up| f64::from(e.shoot(&shot(270.0, 16_000, 0, up)).unwrap().track.frames[110][0][1]) / 16.0 - 1357.0;
        let (follow, plain, draw) = (go(90), go(0), go(-90));
        println!("follow {follow}, plain {plain}, draw {draw}");
        assert!(follow < -200.0 && draw > 150.0 && plain < -10.0 && plain > follow / 2.0, "{follow} {plain} {draw}");
        // Half a ball: they part at about a right angle at first, and nothing is won.
        let e = table(&[(0, 495, 1500), (1, 523, 1200)]);
        let t = e.shoot(&shot(270.0, 20_000, 0, 0)).unwrap();
        let hit = t.track.events.iter().find(|e| e.1 == Hit::Ball).unwrap();
        let (f, g) = (&t.track.frames[usize::from(hit.0) + 1], &t.track.frames[usize::from(hit.0) + 5]);
        let way = |b: usize| (f64::from(g[b][0] - f[b][0]), f64::from(g[b][1] - f[b][1]));
        let (a, b) = (way(0), way(1));
        let angle = ((a.0 * b.0 + a.1 * b.1) / a.0.hypot(a.1) / b.0.hypot(b.1)).acos().to_degrees();
        assert!((60.0..95.0).contains(&angle), "{angle}");
        // Side spin turns the way off a cushion.
        let e = table(&[(0, 495, 1000), (1, 40, 1940)]);
        let x = |side| {
            let t = e.shoot(&shot(270.0, 24_000, side, 0)).unwrap();
            let after = t.track.events.iter().find(|e| e.1 == Hit::Cushion).unwrap().0;
            f64::from(t.track.frames[usize::from(after) + 40][0][0]) / 16.0 - 495.0
        };
        let (right, none, left) = (x(80), x(0), x(-80));
        assert!(right > 25.0 && none.abs() < 1.0 && (right + left).abs() < 2.0, "{right} {none} {left}");
        // Straight into every pocket.
        for (k, (p, _)) in POCKETS.iter().enumerate() {
            let p = (p.0 as f64 / ONE as f64, p.1 as f64 / ONE as f64);
            let (dx, dy) = (495.0 - p.0, 990.0 + if p.1 < 500.0 { -300.0 } else { 300.0 } - p.1);
            let (dx, dy) = if k == 2 || k == 3 { (495.0 - p.0, 0.0) } else { (dx, dy) };
            let l = dx.hypot(dy);
            let on = |far: f64| ((p.0 + dx / l * far) as i64, (p.1 + dy / l * far) as i64);
            let (one, white) = (on(l * 0.45), on(l * 0.9));
            let e = table(&[(0, white.0, white.1), (1, one.0, one.1)]);
            let t = e.shoot(&shot((-dy).atan2(-dx).to_degrees(), 14_000, 0, -40)).unwrap();
            assert_eq!(t.told.potted, [1], "pocket {k}");
        }
    }

    #[test]
    fn nothing_leaves_and_everything_ends() {
        let mut seconds = vec![];
        for i in 0..60u32 {
            let mut e = Eight::new(&[i as u8; 32]);
            for k in 0..12u32 {
                let mix = i.wrapping_mul(0x9e37_79b9).wrapping_add(k.wrapping_mul(0x85eb_ca6b));
                let mut s = Shot {
                    angle: if k == 0 { 0xc000_0000 + (mix >> 12) } else { mix },
                    power: 65_535 - (mix >> 17) as u16,
                    side: (mix >> 3 & 127) as i8 - 64,
                    up: (mix >> 9 & 127) as i8 - 64,
                    put: None,
                };
                if e.hand {
                    let mut spots = (0..300u16).map(|n| (1600 + n * 41, 1600 + n * 90));
                    s.put = spots.find(|(x, y)| e.free((i64::from(*x) << 20, i64::from(*y) << 20)));
                }
                let t = e.shoot(&s).unwrap();
                assert!(t.balls.iter().filter(|b| b.on).all(Ball::still));
                seconds.push(t.track.frames.len() / 128);
                let on: Vec<Two> = t.balls.iter().filter(|b| b.on).map(|b| b.at).collect();
                for (n, a) in on.iter().enumerate() {
                    assert!(a.0 > mm(-20) && a.0 < WIDE + mm(20) && a.1 > mm(-20) && a.1 < LONG + mm(20));
                    assert!(on[..n].iter().all(|b| length(sub(*a, *b)) > 2 * RADIUS - mm(1)), "{i} {k}");
                }
                e.judge(&t);
                assert_eq!(Eight::read(&e.write()), Some(e.clone()));
                if e.end.is_some() {
                    break;
                }
            }
        }
        seconds.sort_unstable();
        println!("the longest shots take {:?} seconds", &seconds[seconds.len() - 5..]);
        assert!(*seconds.last().unwrap() < 30);
    }

    #[test]
    fn a_shot_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let e = Eight::new(&[7; 32]);
        let t = e.shoot(&Shot { angle: 0xc001_0000, power: 60_000, side: 20, up: 30, put: None }).unwrap();
        let h = crate::seal::hash("test", &[&t.track.bytes()]);
        println!("potted {:?}, first {:?}, {} frames", t.told.potted, t.told.first, t.track.frames.len());
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "8a80b5a62b5b");
    }

    #[test]
    fn the_rules() {
        // A full one falls: the group is taken and the same one goes on.
        let mut e = table(&[(0, 300, 300), (1, 160, 160), (9, 500, 1500), (8, 700, 1500)]);
        assert!(e.play(0, &shot(225.0, 12_000, 0, -60).write()));
        assert_eq!((e.groups, e.turn, e.hand, e.foul), ([1, 2], 0, false, ""), "{e:?}");
        // The eight, after the last of the group.
        let mut e = table(&[(0, 300, 300), (8, 160, 160), (9, 500, 1500)]);
        e.groups = [1, 2];
        assert!(e.play(0, &shot(225.0, 12_000, 0, -60).write()));
        assert_eq!(e.end, Some(End { won: Some(0), why: "eight" }));
        assert_eq!(e.awaits(), [false; 2]);
        // Too early.
        let mut e = table(&[(0, 300, 300), (8, 160, 160), (1, 500, 1500), (9, 200, 1500)]);
        e.groups = [1, 2];
        assert!(e.play(0, &shot(225.0, 12_000, 0, -60).write()));
        assert_eq!(e.end, Some(End { won: Some(1), why: "eight-early" }));
        // Nothing touched: the other one has the white ball in hand, and only there where it is free.
        let mut e = table(&[(0, 300, 300), (8, 160, 160), (1, 500, 1500), (9, 200, 1500)]);
        assert!(e.play(0, &shot(0.0, 3_000, 0, 0).write()));
        assert_eq!((e.turn, e.hand, e.foul), (1, true, "nothing"));
        assert!(!e.play(1, &shot(0.0, 3_000, 0, 0).write()));
        let put = |x: u16, y: u16| Shot { put: Some((x * 16, y * 16)), ..shot(270.0, 9_000, 0, 0) }.write();
        assert!(!e.play(1, &put(505, 1500)) && !e.play(1, &put(10, 900)) && !e.play(1, &put(980, 900)));
        assert!(e.play(1, &put(500, 1700)));
        for bad in [&[][..], &[0; 7], &[0; 8], &[1; 9], &[1, 1, 1, 1, 1, 1, 100, 100]] {
            assert!(Shot::read(bad).is_none(), "{bad:?}");
        }
    }
}
