//! Four in a row, on seven columns of six, and five in a row on a board of 15 by 15.

use super::board::{list, row};
use super::{End, Rules, View};
use crate::seal::Key;

const COLUMNS: usize = 7;
const ROWS: usize = 6;
const SIDE: usize = 15;

/// The columns, in the order they were played.
#[derive(Clone, Default, Debug, PartialEq, Eq)]
pub struct Four(Vec<u8>);

/// The places, in the order they were played.
#[derive(Clone, Default, Debug, PartialEq, Eq)]
pub struct Five(Vec<u8>);

fn turn(moves: usize, over: bool) -> [bool; 2] {
    std::array::from_fn(|p| !over && moves % 2 == p)
}

/// The one who moved last has won, or the board is full.
fn ended(line: Option<Vec<usize>>, moves: usize, most: usize) -> Option<End> {
    match line {
        Some(_) => Some(End { won: Some(1 - moves % 2), why: "row" }),
        None if moves == most => Some(End { won: None, why: "full" }),
        None => None,
    }
}

fn shown(moves: &[u8], line: Option<Vec<usize>>) -> View {
    vec![("moves", list(moves)), ("line", list(line.unwrap_or_default()))]
}

impl Four {
    /// 1 for the one who began and 2 for the other. Row 0 is at the bottom.
    fn board(&self) -> [u8; COLUMNS * ROWS] {
        let (mut b, mut high) = ([0; COLUMNS * ROWS], [0; COLUMNS]);
        for (i, c) in self.0.iter().map(|c| usize::from(*c)).enumerate() {
            b[high[c] * COLUMNS + c] = 1 + (i % 2) as u8;
            high[c] += 1;
        }
        b
    }
}

impl Rules for Four {
    fn awaits(&self) -> [bool; 2] {
        turn(self.0.len(), self.end().is_some())
    }

    fn play(&mut self, _: usize, m: &[u8]) -> bool {
        let [c] = *m else { return false };
        let fits = usize::from(c) < COLUMNS && self.0.iter().filter(|x| **x == c).count() < ROWS;
        if fits {
            self.0.push(c);
        }
        fits
    }

    fn end(&self) -> Option<End> {
        ended(row(&self.board(), COLUMNS, 4), self.0.len(), COLUMNS * ROWS)
    }

    fn view(&self, _: usize, _: &Key) -> View {
        shown(&self.0, row(&self.board(), COLUMNS, 4))
    }
}

impl Five {
    fn board(&self) -> [u8; SIDE * SIDE] {
        let mut b = [0; SIDE * SIDE];
        self.0.iter().enumerate().for_each(|(i, p)| b[usize::from(*p)] = 1 + (i % 2) as u8);
        b
    }
}

impl Rules for Five {
    fn awaits(&self) -> [bool; 2] {
        turn(self.0.len(), self.end().is_some())
    }

    fn play(&mut self, _: usize, m: &[u8]) -> bool {
        let [p] = *m else { return false };
        let fits = usize::from(p) < SIDE * SIDE && !self.0.contains(&p);
        if fits {
            self.0.push(p);
        }
        fits
    }

    fn end(&self) -> Option<End> {
        ended(row(&self.board(), SIDE, 5), self.0.len(), SIDE * SIDE)
    }

    fn view(&self, _: usize, _: &Key) -> View {
        shown(&self.0, row(&self.board(), SIDE, 5))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(g: &mut dyn Rules, moves: &[u8]) {
        for (i, m) in moves.iter().enumerate() {
            assert_eq!(g.awaits(), [i % 2 == 0, i % 2 == 1]);
            assert!(g.end().is_none() && g.play(i % 2, &[*m]), "{i}");
        }
    }

    #[test]
    fn rows() {
        let won = |moves: &[u8]| {
            let mut f = Four::default();
            play(&mut f, moves);
            f.end().map(|e| e.won)
        };
        assert_eq!(won(&[0, 1, 0, 1, 0, 1, 0]), Some(Some(0)));
        assert_eq!(won(&[0, 0, 1, 1, 2, 2, 3]), Some(Some(0)));
        assert_eq!(won(&[0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]), Some(Some(0)));
        assert_eq!(won(&[6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]), Some(Some(0)));
        assert_eq!(won(&[6, 0, 6, 0, 6, 0, 5, 0]), Some(Some(1)));
        // Not around the edge.
        assert_eq!(won(&[4, 0, 5, 1, 6, 0, 0]), None);
        let mut f = Four::default();
        play(&mut f, &[0, 0, 0, 0, 0, 0]);
        assert!(!f.play(0, &[0]) && !f.play(0, &[7]) && !f.play(0, &[]) && !f.play(0, &[1, 1]));
        // A full board that nobody won.
        let mut f = Four::default();
        for c in [[0, 1], [2, 3], [4, 5]] {
            // Two columns next to each other, filled so that no four come together.
            let [a, b] = c;
            play_on(&mut f, &[a, b, a, b, b, a, b, a, a, b, a, b]);
        }
        play_on(&mut f, &[6; 6]);
        assert_eq!(f.end(), Some(End { won: None, why: "full" }), "{f:?}");
    }

    fn play_on(f: &mut Four, moves: &[u8]) {
        for m in moves {
            assert!(f.end().is_none() && f.play(0, &[*m]), "{f:?}");
        }
    }

    #[test]
    fn five() {
        let mut f = Five::default();
        play(&mut f, &[0, 15, 1, 16, 2, 17, 3, 18]);
        assert!(!f.play(0, &[3]) && !f.play(0, &[225]) && f.play(0, &[4]));
        assert_eq!(f.end(), Some(End { won: Some(0), why: "row" }));
        assert!(f.view(0, &[0; 32]).contains(&("line", "0 1 2 3 4".into())));
        let mut f = Five::default();
        play(&mut f, &[14, 0, 28, 1, 42, 2, 56, 3, 70]);
        assert_eq!(f.end().map(|e| e.won), Some(Some(0)));
    }
}
