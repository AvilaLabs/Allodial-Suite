//! Ten cups at each end of a long table, and a light ball. Each has two throws, and gets both balls back if both go in. When six,
//! three or one are left, they are put together again. If the one who began clears the table, the other one still has
//! their two throws.

use super::board::list;
use super::eight::{Hit, Track};
use super::fixed::*;
use super::{End, Rules, View};
use crate::seal::Key;

pub const RADIUS: i64 = mm(20);
const HIGH: i64 = mm(118);
const RIM: i64 = mm(46);
const FOOT: i64 = mm(31);
const TABLE: Two = (mm(305), mm(2400));
/// The place of the front cup, and how far they are apart.
const FRONT: i64 = mm(1850);
const APART: i64 = mm(94);
const FALL: i64 = mm(9810);
/// Where the ball leaves the hand.
const HAND: (Two, i64) = ((0, 0), mm(320));

const PLACES: [(i64, i64); 10] = [(0, 0), (-1, 1), (1, 1), (-2, 2), (0, 2), (2, 2), (-3, 3), (-1, 3), (1, 3), (3, 3)];

#[derive(Clone, Debug, PartialEq, Eq)]
struct Rack {
    /// How many there were when they were last put together, and which of those are left.
    of: usize,
    left: Vec<u8>,
}

impl Rack {
    fn new(of: usize) -> Rack {
        Rack { of, left: (0..of as u8).collect() }
    }

    /// The middle of a cup. A smaller triangle stands with its middle where the large one had it.
    fn at(&self, i: u8) -> Two {
        let (x, y) = PLACES[usize::from(i) % 10];
        let rows = match self.of {
            10 => 0,
            6 => 1,
            3 => 2,
            _ => 3,
        };
        (x * APART / 2, FRONT + mul(APART * (2 * y + rows) / 2, thousandths(866)))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cups {
    /// The cups that each of them throws at.
    racks: [Rack; 2],
    turn: usize,
    thrown: u8,
    sunk: u8,
    /// The one who began has cleared the table, and the other one throws for the last time.
    last: bool,
    end: Option<End>,
}

impl Default for Cups {
    fn default() -> Cups {
        Cups { racks: [Rack::new(10), Rack::new(10)], turn: 0, thrown: 0, sunk: 0, last: false, end: None }
    }
}

/// Where a throw goes, as the way to the side in 65536ths of a radian and how far it is meant to go in 16ths of a millimetre.
fn throw(m: &[u8]) -> Option<(i64, i64)> {
    let m: [u8; 4] = m.try_into().ok()?;
    let side = i64::from(i16::from_be_bytes([m[0], m[1]]));
    let far = i64::from(u16::from_be_bytes([m[2], m[3]]));
    (side.abs() <= 16_000 && (8_000..=48_000).contains(&far)).then_some((side, far))
}

struct Fly {
    at: Two,
    z: i64,
    v: Two,
    up: i64,
}

impl Cups {
    fn fly(&self, m: &[u8]) -> Option<(Track, Option<u8>)> {
        let (side, far) = throw(m)?;
        let rack = &self.racks[self.turn];
        // At 45 degrees it falls by the way squared, times gravity, through the speed along the table squared.
        let along = far << 20;
        let high = HAND.1 - HIGH;
        let squared = mul(FALL, div(mul(along, along), 2 * (along + high)));
        let speed = ((squared as u128) << 24).isqrt() as i64;
        let turn = ((side * 683_565_276) >> 16) as u32;
        let way = direction(turn);
        let mut b = Fly { at: HAND.0, z: HAND.1, v: (mul(way.1, speed), mul(way.0, speed)), up: speed };
        let mut t = Track::default();
        let frame = |b: &Fly| vec![[(b.at.0 >> 21) as i16, (b.at.1 >> 21) as i16, (b.z >> 21) as i16, 0, 0]];
        let hard = |v: i64| (v / mm(16)).clamp(1, 255) as u8;
        t.frames.push(frame(&b));
        for i in 1..=6 * 1024u32 {
            b.up -= FALL >> 10;
            b.at = add(b.at, (b.v.0 >> 10, b.v.1 >> 10));
            b.z += b.up >> 10;
            let now = (i >> 3) as u16;
            for c in &rack.left {
                let d = sub(b.at, rack.at(*c));
                if d.0.abs() > mm(80) || d.1.abs() > mm(80) || b.z > HIGH + RADIUS {
                    continue;
                }
                let off = length(d);
                if b.z < HIGH - RADIUS / 4 && off < RIM - RADIUS / 2 {
                    t.events.push((now, Hit::In, *c, 0, hard(b.up.abs())));
                    t.frames.push(frame(&b));
                    return Some((t, Some(*c)));
                }
                let n = if off > 0 { unit(d) } else { (ONE, 0) };
                let speed = |b: &Fly, n: Two, z: i64| dot(b.v, n) + mul(b.up, z);
                // The rim, and under it the wall.
                let (out, up) = if b.z >= HIGH { (off - RIM, b.z - HIGH) } else { (off - RIM, 0) };
                let wall = b.z < HIGH && off > RIM - RADIUS / 2;
                let (far, reach) = if wall {
                    let r = FOOT + mul(RIM - FOOT, div(b.z.max(0), HIGH));
                    (off - r, RADIUS)
                } else {
                    (length((out, up)), RADIUS)
                };
                if far >= reach || far <= 0 {
                    continue;
                }
                let (nx, nz) = if wall { (n, 0) } else { (times(n, div(out, far)), div(up, far)) };
                let into = -speed(&b, nx, nz);
                b.at = add(b.at, times(nx, reach - far));
                b.z += mul(nz, reach - far);
                if into > 0 {
                    let back = mul(into, thousandths(1480));
                    b.v = add(b.v, times(nx, back));
                    b.up += mul(nz, back);
                    t.events.push((now, Hit::Cup, *c, 0, hard(into)));
                }
            }
            let over = b.at.0.abs() <= TABLE.0 && b.at.1 >= 0 && b.at.1 <= TABLE.1;
            if over && b.z < RADIUS && b.z > mm(-20) && b.up < 0 {
                t.events.push((now, Hit::Table, 0, 0, hard(-b.up)));
                b.z = RADIUS;
                b.up = mul(-b.up, thousandths(740));
                b.v = times(b.v, thousandths(880));
            }
            if i % 8 == 0 {
                t.frames.push(frame(&b));
            }
            let rests = b.z <= RADIUS + mm(1) && b.up < mm(130) && over;
            if b.z < mm(-700) || b.at.1 > mm(3600) || (rests && i > 512) {
                break;
            }
        }
        t.events.truncate(500);
        Some((t, None))
    }

    pub fn track(&self, m: &[u8]) -> Option<Track> {
        Some(self.fly(m)?.0)
    }
}

impl Rules for Cups {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && self.end.is_none())
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let Some((_, cup)) = self.fly(m) else { return false };
        self.thrown += 1;
        let r = &mut self.racks[who];
        if let Some(c) = cup {
            r.left.retain(|x| *x != c);
            self.sunk += 1;
        }
        let clear = r.left.is_empty();
        let more = self.thrown < 2 || self.sunk == 2;
        if clear {
            if who == 0 {
                (self.last, self.turn, self.thrown, self.sunk) = (true, 1, 0, 0);
            } else {
                let won = if self.last { None } else { Some(1) };
                self.end = Some(End { won, why: if self.last { "both-clear" } else { "clear" } });
            }
            return true;
        }
        if self.thrown == 2 {
            // The balls are back, or it is the other one's turn. Before that the cups are put together.
            if r.of > r.left.len() && [6, 3, 1].contains(&r.left.len()) {
                *r = Rack::new(r.left.len());
            }
            (self.thrown, self.sunk) = (0, 0);
            if !more {
                if self.last {
                    self.end = Some(End { won: Some(0), why: "clear" });
                }
                self.turn = 1 - who;
            }
        }
        true
    }

    fn end(&self) -> Option<End> {
        self.end
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let rack = |r: &Rack| {
            let at = |c: &u8| (r.at(*c).0 >> 24, r.at(*c).1 >> 24);
            r.left.iter().map(|c| format!("{c},{},{}", at(c).0, at(c).1)).collect::<Vec<_>>().join(" ")
        };
        vec![
            ("mine", rack(&self.racks[me])),
            ("theirs", rack(&self.racks[1 - me])),
            ("left", list([2 - self.thrown.min(2)])),
            ("sunk", self.sunk.to_string()),
            ("last", u8::from(self.last).to_string()),
            ("by", if self.turn == me { "me" } else { "them" }.into()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(side: i16, far: i64) -> Vec<u8> {
        [side.to_be_bytes(), ((far * 16) as u16).to_be_bytes()].concat()
    }

    /// The throw that lands in the middle of a cup.
    fn into(c: &Cups, cup: u8) -> Vec<u8> {
        let (x, y) = c.racks[c.turn].at(cup);
        let (x, y) = (x as f64 / ONE as f64, y as f64 / ONE as f64);
        at((x.atan2(y) * 65_536.0) as i16, x.hypot(y) as i64)
    }

    #[test]
    fn it_lands_where_it_was_meant_to() {
        let c = Cups::default();
        for cup in 0..10 {
            assert_eq!(c.fly(&into(&c, cup)).unwrap().1, Some(cup));
        }
        // Between and beyond them it doesn't, and everything comes to an end.
        let (mut in_, mut all) = (0, 0);
        for side in (-3000..3000).step_by(97) {
            for far in (600..2900).step_by(13) {
                let (t, cup) = c.fly(&at(side, far)).unwrap();
                (in_, all) = (in_ + usize::from(cup.is_some()), all + 1);
                assert!(t.frames.len() < 780);
            }
        }
        println!("{in_} of {all} go in");
        assert!(in_ * 100 / all > 5 && in_ * 100 / all < 30);
        assert!(c.fly(&at(0, 100)).is_none() && c.fly(&at(20_000, 1800)).is_none() && c.fly(&[1, 2, 3]).is_none());
    }

    #[test]
    fn turns() {
        let mut c = Cups::default();
        let (miss, a, b) = (at(3000, 1000), into(&c, 0), into(&c, 5));
        assert!(c.play(0, &a) && c.play(0, &b) && c.turn == 0 && c.thrown == 0, "both go in, and they come back");
        assert!(!c.play(0, &[]) && c.play(0, &miss) && c.play(0, &miss) && c.turn == 1);
        assert!(c.play(1, &miss) && c.play(1, &miss) && c.turn == 0);
        // Down to nothing. They are put together at six, three and one.
        let mut of = vec![];
        while !c.last {
            let i = c.racks[0].left[0];
            assert!(c.play(0, &into(&c, i)));
            of.push(c.racks[0].of);
        }
        of.dedup();
        assert_eq!((of, c.turn), (vec![10, 6], 1));
        let mut lost = c.clone();
        assert!(lost.play(1, &miss) && lost.play(1, &miss));
        assert_eq!(lost.end, Some(End { won: Some(0), why: "clear" }));
        for (n, of) in [(10, vec![9, 10]), (4, vec![3, 3]), (2, vec![1, 1])] {
            let mut c = Cups { racks: [Rack::new(n), Rack::new(10)], ..Default::default() };
            assert!(c.play(0, &into(&c, 0)) && c.play(0, &miss));
            assert_eq!((c.racks[0].left.len(), c.racks[0].of), (of[0], of[1]));
        }
        c.racks[1] = Rack::new(1);
        assert!(c.play(1, &into(&c, 0)));
        assert_eq!(c.end, Some(End { won: None, why: "both-clear" }));
    }

    #[test]
    fn a_throw_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let (t, _) = Cups::default().fly(&at(350, 1799)).unwrap();
        let h = crate::seal::hash("test", &[&t.bytes()]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "a4cb9ce485c9");
    }
}
