//! Reversi.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::Key;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reversi {
    /// 0 for nothing, 1 for the one who began.
    board: [u8; 64],
    turn: usize,
    last: Option<u8>,
    /// The one before had no move and was passed over.
    passed: bool,
}

impl Default for Reversi {
    fn default() -> Reversi {
        let mut board = [0; 64];
        (board[27], board[28], board[35], board[36]) = (2, 1, 1, 2);
        Reversi { board, turn: 0, last: None, passed: false }
    }
}

impl Reversi {
    /// What turns over if `who` puts a stone there.
    fn turned(&self, who: usize, at: usize) -> Vec<usize> {
        let (mine, mut out) = (who as u8 + 1, vec![]);
        if self.board[at] != 0 {
            return out;
        }
        let (x, y) = ((at % 8) as i32, (at / 8) as i32);
        for (dx, dy) in [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)] {
            let mut line = vec![];
            for k in 1..8 {
                let (x, y) = (x + dx * k, y + dy * k);
                if !(0..8).contains(&x) || !(0..8).contains(&y) {
                    break;
                }
                let i = (y * 8 + x) as usize;
                match self.board[i] {
                    0 => break,
                    s if s == mine => {
                        out.append(&mut line);
                        break;
                    }
                    _ => line.push(i),
                }
            }
        }
        out
    }

    fn can(&self, who: usize) -> Vec<usize> {
        (0..64).filter(|i| !self.turned(who, *i).is_empty()).collect()
    }

    fn count(&self, who: usize) -> usize {
        self.board.iter().filter(|b| usize::from(**b) == who + 1).count()
    }
}

impl Rules for Reversi {
    fn awaits(&self) -> [bool; 2] {
        let over = self.end().is_some();
        std::array::from_fn(|p| p == self.turn && !over)
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let [at] = *m else { return false };
        if at >= 64 {
            return false;
        }
        let turned = self.turned(who, at.into());
        if turned.is_empty() {
            return false;
        }
        turned.iter().chain([&usize::from(at)]).for_each(|i| self.board[*i] = who as u8 + 1);
        self.last = Some(at);
        // Who has no move is passed over.
        self.passed = self.can(1 - who).is_empty();
        self.turn = if self.passed { who } else { 1 - who };
        true
    }

    fn end(&self) -> Option<End> {
        if !self.can(self.turn).is_empty() {
            return None;
        }
        let (a, b) = (self.count(0), self.count(1));
        Some(End { won: (a != b).then_some(usize::from(b > a)), why: "stones" })
    }

    fn view(&self, _: usize, _: &Key) -> View {
        vec![
            ("board", list(self.board)),
            ("can", list(self.can(self.turn))),
            ("last", self.last.map(|l| l.to_string()).unwrap_or_default()),
            ("passed", u8::from(self.passed).to_string()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(r: &Reversi, deep: u32) -> u64 {
        if deep == 0 || r.end().is_some() {
            return 1;
        }
        let go = |at: usize| {
            let mut r = r.clone();
            assert!(r.play(r.turn, &[at as u8]));
            count(&r, deep - 1)
        };
        r.can(r.turn).into_iter().map(go).sum()
    }

    /// The number of games after so many moves is known. Up to here nobody is passed over.
    #[test]
    fn all_games() {
        let known = [1, 4, 12, 56, 244, 1396, 8200, 55092];
        for (deep, n) in known.into_iter().enumerate() {
            assert_eq!(count(&Reversi::default(), deep as u32), n, "{deep}");
        }
    }

    #[test]
    fn passing_and_ending() {
        let mut r = Reversi { board: [0; 64], turn: 0, last: None, passed: false };
        // 1 takes the row, and 2 has nothing left.
        (r.board[1], r.board[0]) = (2, 1);
        assert!(!r.play(0, &[3]) && !r.play(0, &[64]) && r.play(0, &[2]));
        assert_eq!((r.passed, r.end()), (true, Some(End { won: Some(0), why: "stones" })));
        let mut r = Reversi { board: [0; 64], turn: 0, last: None, passed: false };
        (r.board[0], r.board[1], r.board[8], r.board[9], r.board[10]) = (1, 2, 1, 2, 2);
        assert!(r.play(0, &[2]));
        // 2 can't move, so 1 goes on.
        assert_eq!((r.passed, r.turn, r.end()), (true, 0, None), "{r:?}");
    }
}
