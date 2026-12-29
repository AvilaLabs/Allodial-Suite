//! Darts from 301 down to exactly zero, three a turn. Any dart may be the last, and it needs no double. Whoever would get below
//! zero has the points back that they had before the turn.

use super::eight::{Hit, Track};
use super::fixed::*;
use super::{End, Rules, View};
use crate::seal::Key;

const START: u32 = 301;
/// From the hand to the board. Everything is measured from the hand, which is as high as the middle of the board.
const FAR: i64 = mm(2370);
const FALL: i64 = mm(9810);
/// Every dart leaves the hand at twelve degrees.
const CLIMB: u32 = 143_165_577;
/// The bulls, the triples, the doubles and the wood around them.
const RINGS: [i64; 7] = [mm(6) + ONE / 2, mm(16), mm(99), mm(107), mm(162), mm(170), mm(226)];
/// Clockwise from the top.
const NUMBERS: [u8; 20] = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/// A dart in the board: 8ths of a millimetre from its middle, the number, and how often that counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Dart {
    x: i16,
    z: i16,
    number: u8,
    times: u8,
}

impl Dart {
    fn points(&self) -> u32 {
        u32::from(self.number) * u32::from(self.times)
    }
}

/// The number at this place, and how often it counts.
fn worth(at: Two) -> (u8, u8) {
    let off = length(at);
    let ring = RINGS.iter().position(|r| off <= *r).unwrap_or(7);
    let times = match ring {
        0 => return (25, 2),
        1 => return (25, 1),
        3 => 3,
        5 => 2,
        2 | 4 => 1,
        _ => return (0, 0),
    };
    // The sector whose middle is closest to this direction.
    let near = |i: &usize| {
        let (up, right) = direction((*i as u64 * (1 << 32) / 20) as u32);
        dot(at, (right, up))
    };
    let i = (0..20).max_by_key(near).unwrap_or(0);
    (NUMBERS[i], times)
}

/// How far to the side it goes, in 65536ths of a radian, and how fast, in quarters of a millimetre a second.
fn throw(m: &[u8]) -> Option<(i64, i64)> {
    let m: [u8; 4] = m.try_into().ok()?;
    let side = i64::from(i16::from_be_bytes([m[0], m[1]]));
    let fast = i64::from(u16::from_be_bytes([m[2], m[3]]));
    (side.abs() <= 16_000 && (20_000..=60_000).contains(&fast)).then_some((side, fast))
}

fn fly(m: &[u8]) -> Option<(Track, Dart)> {
    let (side, fast) = throw(m)?;
    let (along, up) = direction(CLIMB);
    let speed = fast << 22;
    let way = direction(((side * 683_565_276) >> 16) as u32);
    let flat = mul(along, speed);
    let v = (mul(way.1, flat), mul(way.0, flat));
    let (mut at, mut z, mut rise) = ((0, 0), 0, mul(up, speed));
    let mut t = Track::default();
    let small = |n: i64| (n >> 21) as i16;
    t.frames.push(vec![[0; 5]]);
    for i in 1..=2048u32 {
        rise -= FALL >> 10;
        let (last, below) = (at, z);
        at = add(at, (v.0 >> 10, v.1 >> 10));
        z += rise >> 10;
        let there = at.1 >= FAR;
        if there {
            // It stops in the board and not behind it.
            let part = div(FAR - last.1, at.1 - last.1);
            z = below + mul(z - below, part);
            at = (last.0 + mul(at.0 - last.0, part), FAR);
        }
        if i % 8 == 0 || there {
            t.frames.push(vec![[small(at.0), small(at.1), small(z), 0, 0]]);
        }
        if there {
            let place = (at.0, z);
            let (number, times) = worth(place);
            let hit = if length(place) <= RINGS[6] { Hit::Stick } else { Hit::Miss };
            let hard = (speed / mm(50)).clamp(1, 255) as u8;
            t.events.push(((i >> 3) as u16, hit, number, times, hard));
            return Some((t, Dart { x: small(at.0), z: small(z), number, times }));
        }
    }
    None
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Darts {
    left: [u32; 2],
    turn: usize,
    /// What is in the board, whose darts those are, and what they had before.
    darts: Vec<Dart>,
    whose: usize,
    before: u32,
    /// The points of everybody's last whole turn, or nothing if it was too much.
    last: [Option<Option<u32>>; 2],
    end: Option<End>,
}

impl Default for Darts {
    fn default() -> Darts {
        Darts { left: [START; 2], turn: 0, darts: vec![], whose: 0, before: START, last: [None; 2], end: None }
    }
}

impl Rules for Darts {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && self.end.is_none())
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let Some((_, dart)) = fly(m) else { return false };
        if self.whose != who || self.darts.len() == 3 || self.last[who].is_some() && self.fresh() {
            self.darts.clear();
        }
        if self.darts.is_empty() {
            (self.whose, self.before) = (who, self.left[who]);
        }
        self.darts.push(dart);
        let left = self.left[who].checked_sub(dart.points());
        self.left[who] = left.unwrap_or(self.before);
        if left == Some(0) {
            self.end = Some(End { won: Some(who), why: "zero" });
        } else if left.is_none() || self.darts.len() == 3 {
            self.last[who] = Some(left.map(|n| self.before - n));
            self.turn = 1 - who;
        }
        true
    }

    fn end(&self) -> Option<End> {
        self.end
    }

    fn track(&self, _: usize, m: &[u8]) -> Option<Track> {
        Some(fly(m)?.0)
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let darts: Vec<_> = self.darts.iter().map(|d| format!("{},{},{},{}", d.x, d.z, d.number, d.times)).collect();
        let last = |who: usize| match self.last[who] {
            None => String::new(),
            Some(None) => "bust".into(),
            Some(Some(n)) => n.to_string(),
        };
        let thrown = if self.fresh() { 0 } else { self.darts.len() };
        vec![
            ("mine", self.left[me].to_string()),
            ("theirs", self.left[1 - me].to_string()),
            ("darts", darts.join(" ")),
            ("whose", if self.whose == me { "me" } else { "them" }.into()),
            ("left", (3 - thrown).to_string()),
            ("last", last(me)),
            ("their-last", last(1 - me)),
            ("by", if self.turn == me { "me" } else { "them" }.into()),
        ]
    }
}

impl Darts {
    /// Whether the darts in the board are still those of the turn before.
    fn fresh(&self) -> bool {
        self.darts.is_empty() || (self.whose != self.turn && self.end.is_none())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The throw that comes closest to a place, in millimetres from the middle.
    fn to(x: f64, z: f64) -> Vec<u8> {
        let (far, climb) = (2370f64.hypot(x), 12f64.to_radians());
        let flat = far * (9810.0 / 2.0 / (far * climb.tan() - z)).sqrt();
        let side = (x.atan2(2370.0) * 65_536.0).round() as i16;
        [side.to_be_bytes(), ((flat / climb.cos() * 4.0) as u16).to_be_bytes()].concat()
    }

    /// The middle of a number's ring.
    fn number(n: u8, times: u8) -> Vec<u8> {
        let i = NUMBERS.iter().position(|x| *x == n).unwrap_or(0) as f64;
        let r = [0.0, 60.0, 166.0, 103.0][usize::from(times)];
        let a = i * std::f64::consts::TAU / 20.0;
        to(a.sin() * r, a.cos() * r)
    }

    #[test]
    fn every_number_is_where_it_belongs() {
        for n in NUMBERS {
            for times in 1..=3 {
                let d = fly(&number(n, times)).unwrap().1;
                assert_eq!((d.number, d.times), (n, times), "{d:?}");
            }
        }
        for (x, z, what) in [(0.0, 0.0, (25, 2)), (11.0, 0.0, (25, 1)), (0.0, 190.0, (0, 0)), (260.0, 0.0, (0, 0))] {
            let (t, d) = fly(&to(x, z)).unwrap();
            assert_eq!((d.number, d.times), what);
            assert_eq!(t.events[0].1, if x < 200.0 { Hit::Stick } else { Hit::Miss });
            assert!((f64::from(d.x) / 8.0 - x).abs() < 2.5 && (f64::from(d.z) / 8.0 - z).abs() < 2.5, "{d:?}");
        }
    }

    #[test]
    fn only_what_a_hand_can_do() {
        for m in [vec![], vec![0; 3], vec![0; 4], vec![0; 5], vec![255; 4], [100, 0, 0x80, 0].to_vec()] {
            assert!(fly(&m).is_none() && !Darts::default().play(0, &m), "{m:?}");
        }
        for side in (-16_000..=16_000i16).step_by(1000) {
            for fast in (20_000..=60_000u16).step_by(1000) {
                let (t, _) = fly(&[side.to_be_bytes(), fast.to_be_bytes()].concat()).unwrap();
                assert!(t.frames.len() < 80);
            }
        }
    }

    #[test]
    fn turns() {
        let mut g = Darts::default();
        let past = to(0.0, 200.0);
        for _ in 0..3 {
            assert!(g.awaits() == [true, false] && g.play(0, &number(20, 3)));
        }
        assert_eq!((g.left, g.turn, g.last[0]), ([121, 301], 1, Some(Some(180))));
        assert!(g.fresh() && g.darts.len() == 3);
        assert!(g.play(1, &number(5, 1)) && !g.fresh() && g.darts.len() == 1);
        assert!(g.play(1, &past) && g.play(1, &past) && g.left == [121, 296] && g.turn == 0);
        // Below zero it is as before the turn, and the turn is over.
        assert!(g.play(0, &number(20, 3)) && g.play(0, &number(17, 3)) && g.left[0] == 10);
        assert!(g.play(0, &number(11, 1)));
        assert_eq!((g.left[0], g.turn, g.last[0]), (121, 1, Some(None)));
        for _ in 0..3 {
            assert!(g.play(1, &past));
        }
        // One is enough at the end, and it doesn't have to be a double.
        assert!(g.play(0, &number(20, 3)) && g.play(0, &number(20, 3)) && g.left[0] == 1 && g.end.is_none());
        assert!(g.play(0, &number(1, 1)));
        assert_eq!((g.end, g.awaits()), (Some(End { won: Some(0), why: "zero" }), [false; 2]));
    }

    #[test]
    fn too_much_with_the_first_dart() {
        let mut g = Darts { left: [5, 7], before: 301, ..Default::default() };
        assert!(g.play(0, &number(6, 1)) && g.left[0] == 5 && g.turn == 1 && g.fresh());
        assert!(g.play(1, &number(8, 1)) && g.left[1] == 7 && g.turn == 0 && g.fresh());
        assert!(g.play(0, &number(1, 1)) && g.darts.len() == 1 && g.whose == 0 && g.left[0] == 4 && !g.fresh());
    }

    #[test]
    fn a_dart_never_changes() {
        // If this fails, two versions would show different games: put VERSION up.
        let (t, _) = fly(&[0x02, 0x10, 0x78, 0x00]).unwrap();
        let h = crate::seal::hash("test", &[&t.bytes()]);
        assert_eq!(h[..6].iter().map(|b| format!("{b:02x}")).collect::<String>(), "34e101473f94");
    }
}
