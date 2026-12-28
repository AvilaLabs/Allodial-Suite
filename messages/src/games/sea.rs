//! Sea battle on ten by ten squares, with five ships and three shots at a time.
//!
//! Both hide their ships at the same moment, by sending the hash of where they are with a random number. From then on each phone
//! answers the shots by itself. At the end both show where the ships were, and the other phone checks that against the hash
//! and against every answer. Whoever answered wrong has lost.
//!
//! With the hash goes a copy that only its writer can read, so that nothing else has to be kept secret on the phone.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::{hash, Key};

const N: usize = 10;
pub const LENGTHS: [usize; 5] = [5, 4, 3, 3, 2];
const HITS: usize = 17;
const SHOTS: usize = 3;

/// The first square of each ship, with 100 added if it lies down the board.
type Fleet = [u8; 5];

fn squares(ship: usize, place: u8) -> Option<Vec<usize>> {
    let (down, at) = (place >= 100, usize::from(place % 100));
    let along = if down { at / N } else { at % N };
    let ok = place < 200 && along + LENGTHS.get(ship)? <= N;
    ok.then(|| (0..LENGTHS[ship]).map(|k| at + k * if down { N } else { 1 }).collect())
}

/// Where each ship is: 0 for water, and otherwise the ship and one.
fn map(f: &Fleet) -> Option<[u8; N * N]> {
    let mut m = [0; N * N];
    for (i, p) in f.iter().enumerate() {
        for s in squares(i, *p)? {
            if m[s] != 0 {
                return None;
            }
            m[s] = i as u8 + 1;
        }
    }
    Some(m)
}

/// One side's part of the sea.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
struct Water {
    hidden: Option<(Key, Fleet)>,
    /// Each square that was shot at, with 0 for water, 1 for a hit and 2 for a ship that went down.
    shots: Vec<(u8, u8)>,
    sunk: Vec<(u8, u8)>,
    shown: Option<Fleet>,
    lied: bool,
}

impl Water {
    fn hits(&self) -> usize {
        self.shots.iter().filter(|s| s.1 > 0).count()
    }

    fn hit(&self, s: usize) -> bool {
        self.shots.iter().any(|(c, r)| usize::from(*c) == s && *r > 0)
    }

    /// Our own ships, from the copy that only we can read.
    fn fleet(&self, own: &Key) -> Option<(Fleet, [u8; 16])> {
        let (h, c) = self.hidden?;
        let f = mask(own, &h, c);
        let salt = salt(own, &f);
        (map(&f).is_some() && hide(&f, &salt) == h).then_some((f, salt))
    }
}

fn salt(own: &Key, f: &Fleet) -> [u8; 16] {
    hash("sea-salt", &[own, f])[..16].try_into().expect("16")
}

fn hide(f: &Fleet, salt: &[u8; 16]) -> Key {
    hash("sea-hidden", &[salt, f])
}

fn mask(own: &Key, hidden: &Key, mut f: Fleet) -> Fleet {
    let k = hash("sea-copy", &[own, hidden]);
    f.iter_mut().zip(k).for_each(|(a, b)| *a ^= b);
    f
}

/// The move that hides a fleet, or nothing if the ships don't fit.
pub fn hidden(own: &Key, f: &Fleet) -> Option<Vec<u8>> {
    map(f)?;
    let h = hide(f, &salt(own, f));
    Some([&h[..], &mask(own, &h, *f)].concat())
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Sea {
    water: [Water; 2],
    turn: usize,
    /// Shots that wait for an answer.
    flying: Vec<u8>,
    /// How many squares the last answer was about.
    fresh: usize,
    won: Option<usize>,
}

impl Sea {
    fn salvo(&self) -> usize {
        SHOTS.min(N * N - self.water[1 - self.turn].shots.len())
    }

    fn fire(&mut self, m: &[u8]) -> bool {
        let w = &self.water[1 - self.turn];
        let new =
            |i: usize| usize::from(m[i]) < N * N && !m[..i].contains(&m[i]) && !w.shots.iter().any(|s| s.0 == m[i]);
        let ok = m.len() == self.salvo() && (0..m.len()).all(new);
        if ok {
            self.flying = m.to_vec();
        }
        ok
    }

    fn answered(&mut self, who: usize, m: &[u8]) -> bool {
        let mut w = self.water[who].clone();
        let mut m = m.iter().copied();
        for s in &self.flying {
            let Some(r @ 0..=2) = m.next() else { return false };
            w.shots.push((*s, r));
            if r < 2 {
                continue;
            }
            let (Some(ship), Some(place)) = (m.next(), m.next()) else { return false };
            let Some(on) = squares(ship.into(), place) else { return false };
            let good =
                on.contains(&usize::from(*s)) && on.iter().all(|s| w.hit(*s)) && w.sunk.iter().all(|x| x.0 != ship);
            if !good {
                return false;
            }
            w.sunk.push((ship, place));
        }
        if m.next().is_some() || w.hits() > HITS {
            return false;
        }
        if w.hits() == HITS {
            self.won = Some(1 - who);
        } else if w.shots.len() == N * N {
            // Every square was shot at, and they say that something is still afloat.
            (w.lied, self.won) = (true, Some(1 - who));
        }
        self.fresh = self.flying.len();
        self.flying.clear();
        self.water[who] = w;
        self.turn = who;
        true
    }

    fn show(&mut self, who: usize, m: &[u8]) -> bool {
        let Some((salt, f)) = m.split_first_chunk::<16>() else { return false };
        let Ok(f) = Fleet::try_from(f) else { return false };
        let w = &mut self.water[who];
        let right = map(&f).is_some_and(|m| {
            let ship = |c: u8| m[usize::from(c)];
            let hit = w.shots.iter().all(|(c, r)| (ship(*c) > 0) == (*r > 0));
            let named = w.sunk.iter().all(|(s, p)| f[usize::from(*s)] == *p);
            // Whoever loses a ship has to say so.
            let down = (0..5).all(|i| {
                let all = squares(i, f[i]).is_some_and(|s| s.iter().all(|s| w.hit(*s)));
                !all || w.sunk.iter().any(|x| usize::from(x.0) == i)
            });
            hit && named && down
        });
        w.lied |= !right || w.hidden.is_none_or(|h| h.0 != hide(&f, salt));
        w.shown = Some(f);
        true
    }
}

impl Rules for Sea {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| {
            if self.water.iter().any(|w| w.hidden.is_none()) {
                self.water[p].hidden.is_none()
            } else if self.won.is_some() {
                self.water[p].shown.is_none()
            } else if self.flying.is_empty() {
                self.turn == p
            } else {
                self.turn != p
            }
        })
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        if self.water[who].hidden.is_none() {
            let Some((h, f)) = m.split_first_chunk::<32>() else { return false };
            let Ok(f) = f.try_into() else { return false };
            self.water[who].hidden = Some((*h, f));
            return true;
        }
        if self.won.is_some() {
            self.show(who, m)
        } else if self.flying.is_empty() {
            self.fire(m)
        } else {
            self.answered(who, m)
        }
    }

    fn end(&self) -> Option<End> {
        let won = self.won?;
        Some(match [self.water[0].lied, self.water[1].lied] {
            [false, false] => End { won: Some(won), why: "sunk" },
            [true, true] => End { won: None, why: "lied" },
            [a, _] => End { won: Some(usize::from(a)), why: "lied" },
        })
    }

    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        let w = &self.water[who];
        w.hidden?;
        if self.won.is_none() && self.flying.is_empty() {
            return None;
        }
        let (f, salt) = w.fleet(own)?;
        if self.won.is_some() {
            return Some([&salt[..], &f].concat());
        }
        let m = map(&f)?;
        let (mut w, mut out) = (w.clone(), vec![]);
        for s in &self.flying {
            let ship = m[usize::from(*s)];
            w.shots.push((*s, ship.min(1)));
            let Some(i) = ship.checked_sub(1) else {
                out.push(0);
                continue;
            };
            if squares(i.into(), f[usize::from(i)])?.iter().all(|s| w.hit(*s)) {
                out.extend([2, i, f[usize::from(i)]]);
            } else {
                out.push(1);
            }
        }
        Some(out)
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let (mine, theirs) = (&self.water[me], &self.water[1 - me]);
        let pairs = |v: &[(u8, u8)]| v.iter().map(|(a, b)| format!("{a}-{b}")).collect::<Vec<_>>().join(" ");
        let fleet = mine.fleet(own).map(|f| f.0).or(mine.shown);
        let phase = if mine.hidden.is_none() {
            "place"
        } else if theirs.hidden.is_none() {
            "wait"
        } else if self.won.is_some() {
            "over"
        } else {
            "fire"
        };
        vec![
            ("phase", phase.into()),
            ("ships", fleet.map(list).unwrap_or_default()),
            ("mine", pairs(&mine.shots)),
            ("theirs", pairs(&theirs.shots)),
            ("mine_sunk", pairs(&mine.sunk)),
            ("theirs_sunk", pairs(&theirs.sunk)),
            ("theirs_ships", theirs.shown.map(list).unwrap_or_default()),
            ("flying", list(&self.flying)),
            ("flying_at", if self.turn == me { "them" } else { "me" }.into()),
            ("fresh", self.fresh.to_string()),
            ("salvo", if self.won.is_some() { "0".into() } else { self.salvo().to_string() }),
            ("checked", u8::from(theirs.shown.is_some() && !theirs.lied).to_string()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: Key = [1; 32];
    const B: Key = [2; 32];
    const FA: Fleet = [0, 10, 20, 30, 40];
    const FB: Fleet = [100, 101, 102, 103, 104];

    fn ready() -> Sea {
        let mut s = Sea::default();
        assert_eq!(s.awaits(), [true; 2]);
        assert!(s.play(1, &hidden(&B, &FB).unwrap()) && s.awaits() == [true, false]);
        assert!(s.play(0, &hidden(&A, &FA).unwrap()) && s.awaits() == [true, false]);
        s
    }

    #[test]
    fn a_whole_game() {
        assert!(hidden(&A, &[0, 1, 20, 30, 40]).is_none() && hidden(&A, &[6, 10, 20, 30, 40]).is_none());
        let mut s = ready();
        assert_eq!(s.water[0].fleet(&A).unwrap().0, FA);
        assert!(s.water[0].fleet(&B).is_none(), "nobody else can read it");
        assert!(!s.play(0, &[1, 1, 2]) && !s.play(0, &[1, 2]) && !s.play(0, &[1, 2, 100]));
        let on: Vec<u8> = (0..5).flat_map(|i| squares(i, FB[i]).unwrap()).map(|s| s as u8).collect();
        let (mut mine, mut water) = (on.chunks(3), (50..100u8).collect::<Vec<_>>());
        while s.end().is_none() {
            let m = if s.turn == 0 {
                let mut m = mine.next().unwrap().to_vec();
                (m.len()..3).for_each(|i| m.push(99 - i as u8));
                m
            } else {
                water.drain(..3).collect()
            };
            let (who, key) = if s.turn == 0 { (1, B) } else { (0, A) };
            assert!(s.play(s.turn, &m), "{m:?}");
            let a = s.answer(who, &key).unwrap();
            assert!(!s.play(who, &[0]) && s.play(who, &a), "{a:?}");
        }
        assert_eq!((s.end().unwrap().won, s.water[1].sunk.len(), s.awaits()), (Some(0), 5, [true; 2]));
        let (a, b) = (s.answer(0, &A).unwrap(), s.answer(1, &B).unwrap());
        assert!(s.play(0, &a) && s.play(1, &b) && s.awaits() == [false; 2]);
        assert_eq!(s.end(), Some(End { won: Some(0), why: "sunk" }));
    }

    #[test]
    fn a_liar_loses() {
        // Player 1 calls every shot water, until there is nothing left to shoot at.
        let mut s = ready();
        for i in 0..34u8 {
            let of = |i: u8| (3 * i..(3 * i + 3).min(100)).collect::<Vec<_>>();
            assert!(s.play(0, &of(i)) && s.play(1, &vec![0; of(i).len()]));
            if i < 33 {
                assert!(s.play(1, &of(i).iter().map(|x| 99 - x).collect::<Vec<_>>()));
                let a = s.answer(0, &A).unwrap();
                assert!(s.play(0, &a));
            }
            if s.end().is_some() {
                break;
            }
        }
        assert_eq!(s.end(), Some(End { won: Some(0), why: "lied" }));
        // Player 1 does the same and wins before that. It takes the check at the end to find it.
        let mut s = ready();
        let on: Vec<u8> = (0..5).flat_map(|i| squares(i, FA[i]).unwrap()).map(|s| s as u8).chain([99]).collect();
        for m in on.chunks(3) {
            let low = 3 * (s.water[1].shots.len() / 3) as u8;
            assert!(s.play(0, &[100, 101, 102].map(|x| x - 100 + low)) && s.play(1, &[0; 3]) && s.play(1, m));
            let a = s.answer(0, &A).unwrap();
            assert!(s.play(0, &a));
        }
        assert_eq!(s.end(), Some(End { won: Some(1), why: "sunk" }));
        let (a, b) = (s.answer(0, &A).unwrap(), s.answer(1, &B).unwrap());
        assert!(s.play(1, &b) && s.play(0, &a));
        assert_eq!(s.end(), Some(End { won: Some(0), why: "lied" }));
        // Other ships than the hidden ones.
        let mut s = ready();
        s.won = Some(1);
        let f = s.answer(0, &A).unwrap();
        let mut other = f.clone();
        other[20] = 41;
        assert!(s.clone().play(0, &f) && s.play(0, &other));
        assert!(s.water[0].lied);
        // A ship that isn't where the hits are.
        let mut s = ready();
        assert!(s.play(0, &[0, 10, 20]) && !s.play(1, &[1, 1, 2, 4, 100]) && !s.play(1, &[1, 1, 2, 9, 0]));
        assert!(!s.play(1, &[1, 1, 3]) && !s.play(1, &[]) && !s.play(1, &[1, 1, 1, 1]));
    }
}
