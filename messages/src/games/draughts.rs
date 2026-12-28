//! Draughts on eight by eight, as it is played in Britain and America: taking is a must, a man that reaches the far side becomes a
//! king and stops there, and kings go one step in any direction.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::Key;

const MAN: u8 = 1;
const KING: u8 = 3;

/// Moves without taking anything and without moving a man, of both together, until nobody wins.
const QUIET: u8 = 80;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Draughts {
    /// 1 and 2 are the men of the two, 3 and 4 the kings. The one who began goes up, towards row 0.
    board: [u8; 64],
    turn: usize,
    quiet: u8,
    /// Positions since something changed for good.
    past: Vec<[u8; 64]>,
    last: Vec<u8>,
    end: Option<End>,
}

impl Default for Draughts {
    fn default() -> Draughts {
        let dark = |i: usize| (i % 8 + i / 8) % 2 == 1;
        let board = std::array::from_fn(|i| match i / 8 {
            0..=2 if dark(i) => MAN + 1,
            5..=7 if dark(i) => MAN,
            _ => 0,
        });
        Draughts { board, turn: 0, quiet: 0, past: vec![], last: vec![], end: None }
    }
}

fn step(at: usize, dx: i32, dy: i32, far: i32) -> Option<usize> {
    let (x, y) = ((at % 8) as i32 + dx * far, (at / 8) as i32 + dy * far);
    ((0..8).contains(&x) && (0..8).contains(&y)).then_some((y * 8 + x) as usize)
}

fn owner(piece: u8) -> Option<usize> {
    piece.checked_sub(1).map(|p| usize::from(p % 2))
}

impl Draughts {
    fn ways(piece: u8) -> impl Iterator<Item = (i32, i32)> {
        let up = if owner(piece) == Some(0) { -1 } else { 1 };
        let king = piece >= KING;
        [(-1, up), (1, up), (-1, -up), (1, -up)].into_iter().take(if king { 4 } else { 2 })
    }

    fn jumps(&self, board: &[u8; 64], path: &mut Vec<usize>, piece: u8, out: &mut Vec<Vec<usize>>) {
        let at = path[path.len() - 1];
        let mut any = false;
        for (dx, dy) in Self::ways(piece) {
            let (Some(over), Some(to)) = (step(at, dx, dy, 1), step(at, dx, dy, 2)) else { continue };
            if owner(board[over]) != Some(1 - self.turn) || board[to] != 0 {
                continue;
            }
            any = true;
            let mut b = *board;
            (b[at], b[over], b[to]) = (0, 0, piece);
            path.push(to);
            if piece < KING && to / 8 == if self.turn == 0 { 0 } else { 7 } {
                out.push(path.clone());
            } else {
                self.jumps(&b, path, piece, out);
            }
            path.pop();
        }
        if !any && path.len() > 1 {
            out.push(path.clone());
        }
    }

    /// Every move as the squares it goes over.
    fn moves(&self) -> Vec<Vec<usize>> {
        let mine = (0..64).filter(|i| owner(self.board[*i]) == Some(self.turn));
        let mut out = vec![];
        for i in mine.clone() {
            self.jumps(&self.board, &mut vec![i], self.board[i], &mut out);
        }
        if out.is_empty() {
            for i in mine {
                let to = Self::ways(self.board[i]).filter_map(|(dx, dy)| step(i, dx, dy, 1));
                out.extend(to.filter(|t| self.board[*t] == 0).map(|t| vec![i, t]));
            }
        }
        out
    }

    fn go(&mut self, m: &[usize]) {
        let (from, to) = (m[0], m[m.len() - 1]);
        let piece = std::mem::take(&mut self.board[from]);
        let mut taken = false;
        for w in m.windows(2) {
            if w[0].abs_diff(w[1]) > 9 {
                (self.board[(w[0] + w[1]) / 2], taken) = (0, true);
            }
        }
        let far = to / 8 == if self.turn == 0 { 0 } else { 7 };
        self.board[to] = if far && piece < KING { piece + 2 } else { piece };
        if taken || piece < KING {
            self.quiet = 0;
            self.past.clear();
        } else {
            self.quiet += 1;
        }
        self.turn = 1 - self.turn;
        self.last = m.iter().map(|s| *s as u8).collect();
    }
}

impl Rules for Draughts {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == self.turn && self.end.is_none())
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        let m: Vec<usize> = m.iter().map(|s| usize::from(*s)).collect();
        if !self.moves().contains(&m) {
            return false;
        }
        self.go(&m);
        self.past.push(self.board);
        // The one to move is the same in every second position.
        let same = self.past.iter().rev().step_by(2).filter(|b| **b == self.board).count();
        self.end = if self.moves().is_empty() {
            Some(End { won: Some(who), why: "no-move" })
        } else if same >= 3 {
            Some(End { won: None, why: "again" })
        } else if self.quiet >= QUIET {
            Some(End { won: None, why: "quiet" })
        } else {
            None
        };
        true
    }

    fn end(&self) -> Option<End> {
        self.end
    }

    fn view(&self, _: usize, _: &Key) -> View {
        let can = if self.end.is_some() { vec![] } else { self.moves() };
        let can: Vec<String> = can.iter().map(|m| list(m).replace(' ', "-")).collect();
        vec![("board", list(self.board)), ("can", can.join(" ")), ("last", list(&self.last))]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(d: &Draughts, deep: u32) -> u64 {
        let moves = d.moves();
        if deep == 1 {
            return moves.len() as u64;
        }
        let go = |m: &Vec<usize>| {
            let mut d = d.clone();
            d.go(m);
            count(&d, deep - 1)
        };
        moves.iter().map(go).sum()
    }

    /// The number of games after so many moves is known.
    #[test]
    fn all_games() {
        let known = [7, 49, 302, 1469, 7361, 36768, 179_740, 845_931];
        for (i, n) in known.into_iter().enumerate() {
            assert_eq!(count(&Draughts::default(), i as u32 + 1), n, "{i}");
        }
    }

    #[test]
    fn taking_and_ending() {
        // A man that takes two and becomes a king there doesn't go on, although it could take one more.
        let mut d = Draughts { board: [0; 64], ..Default::default() };
        (d.board[33], d.board[26], d.board[12], d.board[14], d.board[46]) = (1, 2, 2, 2, 1);
        assert_eq!(d.moves(), [vec![33, 19, 5]]);
        assert!(!d.play(0, &[46, 37]) && !d.play(0, &[33, 19]) && !d.play(0, &[]), "all of it is a must");
        assert!(d.play(0, &[33, 19, 5]) && d.board[5] == 3 && d.board[26] == 0 && d.board[14] == 2);
        // Kings that go to and fro come to nothing.
        let mut d = Draughts { board: [0; 64], ..Default::default() };
        (d.board[56], d.board[7]) = (3, 4);
        for (i, m) in [[56, 49], [7, 14], [49, 56], [14, 7]].iter().cycle().enumerate() {
            assert!(i < 20);
            if d.end.is_some() {
                break;
            }
            assert!(d.play(i % 2, m), "{i}");
        }
        assert_eq!(d.end, Some(End { won: None, why: "again" }));
        // Without a move it is lost.
        let mut d = Draughts { board: [0; 64], ..Default::default() };
        (d.board[14], d.board[7]) = (3, 0);
        d.board[5] = 2;
        assert_eq!(d.moves(), [vec![14, 7], vec![14, 21], vec![14, 23]]);
        d.board[5] = 0;
        d.board[21] = 2;
        assert!(d.play(0, &[14, 28]) && d.end == Some(End { won: Some(0), why: "no-move" }));
    }
}
