//! Mancala, by the rules that are also called Kalah: six pits on each side with four stones in each, and a store.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::Key;

const PITS: usize = 6;
/// The pits of player 0, their store, the pits of player 1 and theirs, in the order the stones go.
const ALL: usize = 2 * (PITS + 1);
const EACH: usize = 4;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mancala {
    /// The stones in each, in the order they fell. Every stone has a number, so that it can be followed around the board.
    pits: [Vec<u8>; ALL],
    turn: usize,
    /// Whoever moved last has another turn.
    again: bool,
    over: bool,
}

impl Default for Mancala {
    fn default() -> Mancala {
        let mut n = 0..;
        let mut fill = |i: usize| n.by_ref().take(if i % (PITS + 1) == PITS { 0 } else { EACH }).collect();
        Mancala { pits: std::array::from_fn(&mut fill), turn: 0, again: false, over: false }
    }
}

fn side(who: usize) -> std::ops::Range<usize> {
    let from = who * (PITS + 1);
    from..from + PITS
}

fn store(who: usize) -> usize {
    side(who).end
}

impl Mancala {
    fn move_all(&mut self, from: usize, to: usize) {
        let all = std::mem::take(&mut self.pits[from]);
        self.pits[to].extend(all);
    }
}

impl Rules for Mancala {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && !self.over)
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let [pit] = *m else { return false };
        let mut at = side(who).start + usize::from(pit);
        if usize::from(pit) >= PITS || self.pits[at].is_empty() {
            return false;
        }
        for stone in std::mem::take(&mut self.pits[at]) {
            at = (at + 1) % ALL;
            if at == store(1 - who) {
                at = (at + 1) % ALL;
            }
            self.pits[at].push(stone);
        }
        let across = 2 * PITS - at.min(2 * PITS);
        if side(who).contains(&at) && self.pits[at].len() == 1 && !self.pits[across].is_empty() {
            self.move_all(at, store(who));
            self.move_all(across, store(who));
        }
        self.again = at == store(who);
        if !self.again {
            self.turn = 1 - who;
        }
        if (0..2).any(|p| side(p).all(|i| self.pits[i].is_empty())) {
            for p in 0..2 {
                side(p).for_each(|i| self.move_all(i, store(p)));
            }
            (self.over, self.again) = (true, false);
        }
        true
    }

    fn end(&self) -> Option<End> {
        let [a, b] = [0, 1].map(|p| self.pits[store(p)].len());
        self.over.then_some(End { won: (a != b).then_some(usize::from(b > a)), why: "stores" })
    }

    fn view(&self, me: usize, _: &Key) -> View {
        let pit = |p: &Vec<u8>| p.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(".");
        let can = side(me).filter(|i| !self.pits[*i].is_empty()).map(|i| i - side(me).start);
        vec![
            ("pits", self.pits.iter().map(pit).collect::<Vec<_>>().join(",")),
            ("can", list(can)),
            ("again", u8::from(self.again).to_string()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(counts: [usize; ALL], turn: usize) -> Mancala {
        let mut n = 0..;
        let pits = counts.map(|c| n.by_ref().take(c).collect());
        Mancala { pits, turn, again: false, over: false }
    }

    fn counts(m: &Mancala) -> [usize; ALL] {
        std::array::from_fn(|i| m.pits[i].len())
    }

    #[test]
    fn sowing() {
        let mut m = Mancala::default();
        assert_eq!(counts(&m), [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0]);
        assert!(!m.play(0, &[6]) && !m.play(0, &[]) && !m.play(0, &[255]));
        // The last one lands in the store, so it goes on.
        assert!(m.play(0, &[2]) && m.awaits() == [true, false] && m.again);
        assert_eq!(counts(&m), [4, 4, 0, 5, 5, 5, 1, 4, 4, 4, 4, 4, 4, 0]);
        assert!(!m.play(0, &[2]), "it is empty");
        assert!(m.play(0, &[5]) && m.awaits() == [false, true] && !m.again);
        assert_eq!(counts(&m), [4, 4, 0, 5, 5, 0, 2, 5, 5, 5, 5, 4, 4, 0]);
        assert_eq!(m.pits[7], [24, 25, 26, 27, 21], "a stone keeps its number");
    }

    #[test]
    fn capturing() {
        let mut m = with([1, 0, 3, 0, 0, 0, 5, 1, 1, 1, 6, 1, 2, 7], 0);
        assert!(m.play(0, &[0]));
        assert_eq!(counts(&m), [0, 0, 3, 0, 0, 0, 5 + 1 + 1, 1, 1, 1, 6, 0, 2, 7], "with the one across");
        // Nothing across, so the stone stays.
        let mut m = with([1, 0, 3, 0, 0, 0, 5, 1, 1, 1, 6, 0, 2, 7], 0);
        assert!(m.play(0, &[0]));
        assert_eq!(counts(&m), [0, 1, 3, 0, 0, 0, 5, 1, 1, 1, 6, 0, 2, 7]);
        // Not on the other side.
        let mut m = with([1, 0, 0, 0, 0, 2, 0, 0, 3, 0, 0, 0, 0, 0], 0);
        assert!(m.play(0, &[5]));
        assert_eq!(counts(&m)[6..9], [1, 1, 3]);
        // Once around: past the store of the other one, and into the pit where it began.
        let mut m = with([1, 0, 0, 13, 0, 0, 0, 1, 1, 1, 1, 1, 1, 9], 0);
        assert!(m.play(0, &[3]));
        assert_eq!(counts(&m), [2, 1, 1, 0, 1, 1, 1 + 1 + 2, 2, 2, 0, 2, 2, 2, 9]);
        // The same for the other player.
        let mut m = with([1, 1, 1, 1, 1, 9, 9, 1, 0, 0, 1, 0, 8, 0], 1);
        assert!(m.play(1, &[0]));
        assert_eq!(counts(&m), [1, 1, 1, 1, 0, 9, 9, 0, 0, 0, 1, 0, 8, 2]);
    }

    #[test]
    fn the_rest_goes_to_its_owner() {
        let mut m = with([0, 0, 0, 0, 0, 1, 20, 1, 2, 0, 0, 0, 3, 21], 0);
        assert!(m.play(0, &[5]) && m.awaits() == [false; 2] && !m.again);
        assert_eq!(counts(&m), [0, 0, 0, 0, 0, 0, 21, 0, 0, 0, 0, 0, 0, 27]);
        assert_eq!(m.end(), Some(End { won: Some(1), why: "stores" }));
        let mut m = with([0, 0, 0, 0, 0, 1, 23, 1, 2, 0, 0, 0, 0, 21], 0);
        assert!(m.play(0, &[5]));
        assert_eq!(m.end(), Some(End { won: None, why: "stores" }));
        assert_eq!(m.pits.iter().flatten().count(), 48);
    }
}
