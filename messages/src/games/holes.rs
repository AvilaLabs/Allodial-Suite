//! The holes of the mini golf. Everything is in millimetres, on a field of 1,200 by 1,800, with y towards us. A corner is a place
//! and how round it is.

use super::fixed::*;
use std::sync::OnceLock;

type Corner = (i64, i64, i64);
type Shape = &'static [Corner];

/// Something that moves, as one or more thick bars.
#[derive(Clone, Copy, Debug)]
pub enum Mover {
    /// Arms around a middle: x, y, how many, how long and half as thick as they are. The direction is 1 or -1.
    Turn(i64, i64, i64, i64, i64, i64),
    /// From one place to another and back: x, y, x, y, half its length and half its thickness.
    Slide(i64, i64, i64, i64, i64, i64),
}

struct Plan {
    par: u8,
    tee: (i64, i64),
    cup: (i64, i64),
    edge: Shape,
    blocks: &'static [Shape],
    sand: &'static [Shape],
    water: &'static [Shape],
    /// Slopes, and how much a ball gains on them in a second to the right and down.
    slopes: &'static [(Shape, i64, i64)],
    /// Round hollows that pull to their middle, or hills that push away from it.
    domes: &'static [(i64, i64, i64, i64)],
    posts: &'static [Corner],
    movers: &'static [Mover],
    /// How long the movers take for once around, in 128ths of a second.
    turn: i64,
    /// Where a pipe begins and ends, and which way it leads out.
    pipe: Option<[(i64, i64); 3]>,
}

const PLAIN: Plan = Plan {
    par: 3,
    tee: (600, 1580),
    cup: (600, 300),
    edge: &[],
    blocks: &[],
    sand: &[],
    water: &[],
    slopes: &[],
    domes: &[],
    posts: &[],
    movers: &[],
    turn: 128,
    pipe: None,
};

const PLANS: [Plan; 10] = [
    // Around the corner, with a round bank.
    Plan {
        par: 2,
        tee: (290, 1580),
        cup: (940, 300),
        edge: &[(80, 80, 330), (1120, 80, 60), (1120, 520, 60), (500, 520, 30), (500, 1720, 60), (80, 1720, 60)],
        sand: &[&[(610, 385, 50), (800, 385, 50), (800, 520, 1), (610, 520, 1)]],
        ..PLAIN
    },
    // Up a hill, and not too fast.
    Plan {
        par: 2,
        cup: (600, 360),
        edge: &[(230, 80, 120), (970, 80, 120), (970, 1720, 60), (230, 1720, 60)],
        sand: &[&[(300, 130, 40), (900, 130, 40), (900, 215, 40), (300, 215, 40)]],
        slopes: &[(&[(230, 700, 1), (970, 700, 1), (970, 1120, 1), (230, 1120, 1)], 0, 1500)],
        ..PLAIN
    },
    // A turnstile before a gate.
    Plan {
        cup: (760, 300),
        edge: &[(180, 80, 80), (1020, 80, 80), (1020, 1720, 60), (180, 1720, 60)],
        blocks: &[
            &[(181, 760, 1), (460, 760, 25), (460, 840, 25), (181, 840, 1)],
            &[(740, 760, 25), (1019, 760, 1), (1019, 840, 1), (740, 840, 25)],
        ],
        sand: &[&[(240, 480, 60), (440, 480, 60), (440, 690, 60), (240, 690, 60)]],
        movers: &[Mover::Turn(600, 1040, 4, 235, 13, 1)],
        turn: 5 * 128,
        ..PLAIN
    },
    // Between two ponds.
    Plan {
        tee: (420, 1580),
        cup: (800, 250),
        edge: &[(80, 80, 140), (1120, 80, 140), (1120, 1720, 140), (80, 1720, 140)],
        water: &[
            &[(81, 930, 1), (700, 930, 130), (700, 1230, 130), (81, 1230, 1)],
            &[(500, 450, 120), (1119, 450, 1), (1119, 700, 1), (500, 700, 120)],
        ],
        ..PLAIN
    },
    // A hill in the way, and a gate that goes to and fro.
    Plan {
        cup: (600, 290),
        edge: &[(80, 80, 80), (1120, 80, 80), (1120, 1720, 120), (80, 1720, 120)],
        blocks: &[
            &[(81, 520, 1), (400, 520, 25), (400, 600, 25), (81, 600, 1)],
            &[(800, 520, 25), (1119, 520, 1), (1119, 600, 1), (800, 600, 25)],
        ],
        domes: &[(600, 1080, 210, -1500)],
        movers: &[Mover::Slide(490, 690, 710, 690, 100, 18)],
        turn: 4 * 128,
        ..PLAIN
    },
    // A bowl, with a post before the hole.
    Plan {
        par: 2,
        cup: (600, 520),
        edge: &[
            (160, 80, 440),
            (1040, 80, 440),
            (1040, 960, 250),
            (740, 960, 40),
            (740, 1720, 60),
            (460, 1720, 60),
            (460, 960, 40),
            (160, 960, 250),
        ],
        domes: &[(600, 520, 420, 740)],
        posts: &[(600, 790, 40)],
        ..PLAIN
    },
    // Posts that throw the ball back.
    Plan {
        par: 2,
        cup: (600, 270),
        edge: &[(160, 80, 200), (1040, 80, 200), (1040, 1720, 80), (160, 1720, 80)],
        posts: &[(395, 1130, 48), (805, 1130, 48), (600, 900, 48), (395, 670, 48), (805, 670, 48), (600, 460, 48)],
        ..PLAIN
    },
    // The long way around, or through the pipe.
    Plan {
        par: 2,
        tee: (310, 1580),
        cup: (890, 1500),
        edge: &[(80, 80, 240), (1120, 80, 240), (1120, 1720, 100), (80, 1720, 100)],
        blocks: &[&[(550, 480, 45), (650, 480, 45), (650, 1719, 1), (550, 1719, 1)]],
        sand: &[&[(700, 700, 60), (1070, 700, 60), (1070, 880, 60), (700, 880, 60)]],
        slopes: &[],
        domes: &[(310, 1130, 120, -1100)],
        pipe: Some([(310, 760), (890, 1010), (0, 1)]),
        ..PLAIN
    },
    // Three lanes, and a bank at every end.
    Plan {
        tee: (270, 1500),
        cup: (260, 470),
        edge: &[
            (80, 240, 90),
            (1120, 240, 330),
            (1120, 1720, 330),
            (80, 1720, 90),
            (80, 1270, 60),
            (640, 1270, 95),
            (640, 710, 95),
            (80, 710, 60),
        ],
        sand: &[&[(420, 580, 60), (600, 580, 60), (600, 709, 1), (420, 709, 1)]],
        ..PLAIN
    },
    // A round place with a long bar that turns.
    Plan {
        tee: (600, 1600),
        cup: (600, 210),
        edge: &[
            (450, 80, 90),
            (750, 80, 90),
            (750, 420, 50),
            (1100, 420, 300),
            (1100, 1380, 300),
            (740, 1380, 50),
            (740, 1720, 60),
            (460, 1720, 60),
            (460, 1380, 50),
            (100, 1380, 300),
            (100, 420, 300),
            (450, 420, 50),
        ],
        movers: &[Mover::Turn(600, 900, 2, 360, 20, 1)],
        turn: 6 * 128,
        ..PLAIN
    },
];

/// Those that are easy, those with something in the way, and those with something that moves.
pub const KINDS: [&[usize]; 3] = [&[0, 1, 8], &[3, 5, 6, 7], &[2, 4, 9]];
pub const MANY: usize = PLANS.len();

/// A piece of a wall.
#[derive(Clone, Copy, Debug)]
pub struct Wall {
    pub from: Two,
    pub way: Two,
    long: i64,
    low: Two,
    high: Two,
}

impl Wall {
    fn new(a: Two, b: Two, room: i64) -> Wall {
        let way = sub(b, a);
        Wall {
            from: a,
            way,
            long: dot(way, way).max(1),
            low: (a.0.min(b.0) - room, a.1.min(b.1) - room),
            high: (a.0.max(b.0) + room, a.1.max(b.1) + room),
        }
    }

    /// The place on it that is closest, if that can be close enough.
    pub fn near(&self, p: Two) -> Option<Two> {
        if p.0 < self.low.0 || p.0 > self.high.0 || p.1 < self.low.1 || p.1 > self.high.1 {
            return None;
        }
        let t = div(dot(sub(p, self.from), self.way), self.long).clamp(0, ONE);
        Some(add(self.from, times(self.way, t)))
    }
}

/// An area with straight sides.
#[derive(Clone, Debug)]
pub struct Area {
    pub all: Vec<Two>,
    low: Two,
    high: Two,
}

impl Area {
    fn new(all: Vec<Two>) -> Area {
        let by = |f: fn(&Two) -> i64| (all.iter().map(f).min().unwrap_or(0), all.iter().map(f).max().unwrap_or(0));
        let (x, y) = (by(|p| p.0), by(|p| p.1));
        Area { all, low: (x.0, y.0), high: (x.1, y.1) }
    }

    pub fn has(&self, p: Two) -> bool {
        if p.0 < self.low.0 || p.0 > self.high.0 || p.1 < self.low.1 || p.1 > self.high.1 {
            return false;
        }
        let mut inside = false;
        let mut b = self.all[self.all.len() - 1];
        for a in &self.all {
            if (a.1 > p.1) != (b.1 > p.1) && p.0 < a.0 + mul(b.0 - a.0, div(p.1 - a.1, b.1 - a.1)) {
                inside = !inside;
            }
            b = *a;
        }
        inside
    }
}

/// A hole, worked out.
#[derive(Debug)]
pub struct Hole {
    pub par: u8,
    pub tee: Two,
    pub cup: Two,
    pub edge: Area,
    pub blocks: Vec<Area>,
    pub walls: Vec<Wall>,
    pub sand: Vec<Area>,
    pub water: Vec<Area>,
    pub slopes: Vec<(Area, Two)>,
    pub domes: Vec<(Two, i64, i64)>,
    pub posts: Vec<(Two, i64)>,
    pub movers: Vec<Mover>,
    pub turn: i64,
    pub pipe: Option<[Two; 3]>,
}

fn root(n: i64) -> i64 {
    ((n.max(0) as u128) << 24).isqrt() as i64
}

/// The corners, with the round ones as many small ones.
fn round(shape: &[Corner], mirrored: bool) -> Area {
    let at = |c: &Corner| (mm(if mirrored { 1200 - c.0 } else { c.0 }), mm(c.1));
    let n = shape.len();
    let mut all = vec![];
    for (i, c) in shape.iter().enumerate() {
        let (p, r) = (at(c), mm(c.2));
        if c.2 <= 1 {
            all.push(p);
            continue;
        }
        let (a, b) = (unit(sub(at(&shape[(i + n - 1) % n]), p)), unit(sub(at(&shape[(i + 1) % n]), p)));
        // How far from the corner the bend begins, and where its middle is.
        let cos = dot(a, b);
        let from = mul(r, root(div(ONE + cos, ONE - cos)));
        let (s, e) = (add(p, times(a, from)), add(p, times(b, from)));
        let m = add(p, times(unit(add(a, b)), root(mul(from, from) + mul(r, r))));
        let steps = if c.2 > 100 { 14 } else { 6 };
        for k in 0..=steps {
            let mid = add(times(sub(s, m), ONE * (steps - k) / steps), times(sub(e, m), ONE * k / steps));
            all.push(add(m, times(unit(mid), r)));
        }
    }
    Area::new(all)
}

fn build(p: &Plan, mirrored: bool, room: i64) -> Hole {
    let x = |x: i64| if mirrored { 1200 - x } else { x };
    let at = |q: (i64, i64)| (mm(x(q.0)), mm(q.1));
    let areas = |all: &[Shape]| all.iter().map(|s| round(s, mirrored)).collect::<Vec<_>>();
    let (edge, blocks) = (round(p.edge, mirrored), areas(p.blocks));
    let mut walls = vec![];
    for a in std::iter::once(&edge).chain(&blocks) {
        let n = a.all.len();
        let far = |i: &usize| length(sub(a.all[*i], a.all[(i + 1) % n])) > ONE / 4;
        walls.extend((0..n).filter(far).map(|i| Wall::new(a.all[i], a.all[(i + 1) % n], room)));
    }
    let side = if mirrored { -1 } else { 1 };
    let moved = |m: &Mover| match *m {
        Mover::Turn(a, b, n, l, w, s) => Mover::Turn(x(a), b, n, l, w, s * side),
        Mover::Slide(a, b, c, d, l, w) => Mover::Slide(x(a), b, x(c), d, l, w),
    };
    Hole {
        par: p.par,
        tee: at(p.tee),
        cup: at(p.cup),
        edge,
        blocks,
        walls,
        sand: areas(p.sand),
        water: areas(p.water),
        slopes: p.slopes.iter().map(|s| (round(s.0, mirrored), (mm(side * s.1), mm(s.2)))).collect(),
        domes: p.domes.iter().map(|d| (at((d.0, d.1)), mm(d.2), mm(d.3))).collect(),
        posts: p.posts.iter().map(|c| (at((c.0, c.1)), mm(c.2))).collect(),
        movers: p.movers.iter().map(moved).collect(),
        turn: p.turn,
        pipe: p.pipe.map(|q| [at(q[0]), at(q[1]), (mm(side * q[2].0), mm(q[2].1))]),
    }
}

/// Every hole, and then all of them mirrored.
pub fn hole(i: usize, room: i64) -> &'static Hole {
    static ALL: OnceLock<Vec<Hole>> = OnceLock::new();
    &ALL.get_or_init(|| (0..2 * MANY).map(|i| build(&PLANS[i % MANY], i >= MANY, room)).collect())[i % (2 * MANY)]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bends of two corners next to each other must have room between them, or the wall would cross itself.
    #[test]
    fn the_corners_have_room() {
        for (i, p) in PLANS.iter().enumerate() {
            for s in std::iter::once(&p.edge).chain(p.blocks).chain(p.sand).chain(p.water) {
                let n = s.len();
                let far = |a: Corner, b: Corner| ((a.0 - b.0) as f64).hypot((a.1 - b.1) as f64);
                let bend = |k: usize| {
                    let (a, c, b) = (s[(k + n - 1) % n], s[k], s[(k + 1) % n]);
                    let dot = ((a.0 - c.0) * (b.0 - c.0) + (a.1 - c.1) * (b.1 - c.1)) as f64;
                    c.2 as f64 / ((dot / far(a, c) / far(b, c)).acos() / 2.0).tan()
                };
                for k in 0..n {
                    let room = far(s[k], s[(k + 1) % n]);
                    assert!(bend(k) + bend((k + 1) % n) <= room + 0.5, "hole {i}: {:?}", s[k]);
                }
            }
        }
    }
}
