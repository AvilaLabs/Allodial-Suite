//! Dots and boxes, with five boxes on a side. Who closes a box draws again.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::Key;

const N: usize = 5;
/// Lines that lie, and then those that stand.
const LYING: usize = N * (N + 1);
const LINES: usize = 2 * LYING;

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Dots {
    /// The lines, in the order they were drawn.
    moves: Vec<u8>,
    /// Who drew each.
    by: Vec<u8>,
    turn: usize,
    /// 1 or 2 for the one who closed it.
    boxes: [u8; N * N],
}

fn around(b: usize) -> [usize; 4] {
    let (x, y) = (b % N, b / N);
    [y * N + x, (y + 1) * N + x, LYING + y * (N + 1) + x, LYING + y * (N + 1) + x + 1]
}

impl Dots {
    fn count(&self, who: usize) -> usize {
        self.boxes.iter().filter(|b| usize::from(**b) == who + 1).count()
    }
}

impl Rules for Dots {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && self.moves.len() < LINES)
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let [line] = *m else { return false };
        if usize::from(line) >= LINES || self.moves.contains(&line) {
            return false;
        }
        self.moves.push(line);
        self.by.push(who as u8 + 1);
        let mut closed = false;
        for b in 0..N * N {
            let all = around(b).iter().all(|l| self.moves.contains(&(*l as u8)));
            if self.boxes[b] == 0 && all {
                (self.boxes[b], closed) = (who as u8 + 1, true);
            }
        }
        if !closed {
            self.turn = 1 - who;
        }
        true
    }

    /// There is an odd number of boxes, so somebody wins.
    fn end(&self) -> Option<End> {
        let won = usize::from(self.count(1) > self.count(0));
        (self.moves.len() == LINES).then_some(End { won: Some(won), why: "boxes" })
    }

    fn view(&self, _: usize, _: &Key) -> View {
        vec![("moves", list(&self.moves)), ("by", list(&self.by)), ("boxes", list(self.boxes))]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_goes_on() {
        let mut d = Dots::default();
        let [a, b, c, e] = around(12).map(|l| l as u8);
        assert!(d.play(0, &[a]) && d.play(1, &[b]) && d.play(0, &[c]) && d.awaits() == [false, true]);
        assert!(!d.play(1, &[a]) && !d.play(1, &[60]) && d.play(1, &[e]));
        assert_eq!((d.awaits(), d.boxes[12], d.count(1)), ([false, true], 2, 1));
        for l in 0..60 {
            let who = d.turn;
            let _ = d.play(who, &[l]);
        }
        assert!(d.awaits() == [false; 2] && d.end().is_some() && d.count(0) + d.count(1) == 25);
    }
}
