//! Chess with all its rules. The same position for the third time and fifty moves without a pawn or a piece taken end it in a
//! draw by themselves, as nobody is there to ask.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::Key;

const PAWN: u8 = 1;
const KNIGHT: u8 = 2;
const BISHOP: u8 = 3;
const ROOK: u8 = 4;
const QUEEN: u8 = 5;
const KING: u8 = 6;
const BLACK: u8 = 8;

/// Goes with a move to offer a draw. The other one takes it with a move of its own.
const OFFER: u8 = 0x80;
const AGREE: [u8; 1] = [255];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Position {
    /// From a8 to h1, with 8 added for black.
    board: [u8; 64],
    turn: u8,
    /// The rooks that may still castle: white's on h and a, black's on h and a.
    castle: u8,
    /// Where a pawn went over, if one may be taken there.
    over: Option<u8>,
}

type Move = (u8, u8, u8);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Chess {
    now: Position,
    /// Positions since something changed for good.
    past: Vec<Position>,
    quiet: u8,
    last: Option<Move>,
    offered: bool,
    end: Option<End>,
}

impl Default for Chess {
    fn default() -> Chess {
        let now = Position::from("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", 0, 15);
        Chess { now, past: vec![now], quiet: 0, last: None, offered: false, end: None }
    }
}

const JUMPS: [(i32, i32); 8] = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)];
/// First the ways of a rook, then those of a bishop.
const WAYS: [(i32, i32); 8] = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)];

fn step(at: u8, dx: i32, dy: i32) -> Option<u8> {
    let (x, y) = (i32::from(at % 8) + dx, i32::from(at / 8) + dy);
    ((0..8).contains(&x) && (0..8).contains(&y)).then_some((y * 8 + x) as u8)
}

fn ways(kind: u8) -> &'static [(i32, i32)] {
    match kind {
        ROOK => &WAYS[..4],
        BISHOP => &WAYS[4..],
        _ => &WAYS,
    }
}

impl Position {
    fn from(rows: &str, turn: u8, castle: u8) -> Position {
        let mut board = [0; 64];
        let mut i = 0;
        for c in rows.chars().filter(|c| *c != '/') {
            if let Some(n) = c.to_digit(10) {
                i += n as usize;
                continue;
            }
            let kind = " pnbrqk".find(c.to_ascii_lowercase()).unwrap_or(0) as u8;
            board[i] = kind | if c.is_lowercase() { BLACK } else { 0 };
            i += 1;
        }
        Position { board, turn, castle, over: None }
    }

    fn at(&self, i: u8) -> u8 {
        self.board[usize::from(i)]
    }

    fn is(&self, i: u8, kind: u8, side: u8) -> bool {
        self.at(i) == kind + side * BLACK
    }

    fn free(&self, i: u8) -> bool {
        self.at(i) == 0
    }

    fn of(&self, i: u8, side: u8) -> bool {
        !self.free(i) && self.at(i) / BLACK == side
    }

    fn attacked(&self, i: u8, by: u8) -> bool {
        let up = if by == 0 { 1 } else { -1 };
        let is = |to: Option<u8>, kind| to.is_some_and(|t| self.is(t, kind, by));
        if is(step(i, -1, up), PAWN) || is(step(i, 1, up), PAWN) {
            return true;
        }
        if JUMPS.iter().any(|(dx, dy)| is(step(i, *dx, *dy), KNIGHT)) {
            return true;
        }
        WAYS.iter().enumerate().any(|(n, (dx, dy))| {
            let slider = if n < 4 { ROOK } else { BISHOP };
            if is(step(i, *dx, *dy), KING) {
                return true;
            }
            let hit = (1..8).map_while(|k| step(i, dx * k, dy * k)).find(|t| !self.free(*t));
            is(hit, slider) || is(hit, QUEEN)
        })
    }

    fn check(&self, side: u8) -> bool {
        (0..64).find(|i| self.is(*i, KING, side)).is_some_and(|k| self.attacked(k, 1 - side))
    }

    fn after(&self, (from, to, promote): Move) -> Position {
        let mut p = *self;
        let (piece, side) = (self.at(from), self.turn);
        p.board[usize::from(from)] = 0;
        p.board[usize::from(to)] = if promote == 0 { piece } else { promote + side * BLACK };
        p.over = None;
        match piece % BLACK {
            PAWN if Some(to) == self.over => {
                let taken = if side == 0 { to + 8 } else { to - 8 };
                p.board[usize::from(taken)] = 0;
            }
            PAWN if from.abs_diff(to) == 16 => {
                let mid = (from + to) / 2;
                // Only if somebody could: otherwise it is the same position without it.
                let near = [step(to, -1, 0), step(to, 1, 0)];
                if near.iter().flatten().any(|n| self.is(*n, PAWN, 1 - side)) {
                    p.over = Some(mid);
                }
            }
            KING if from.abs_diff(to) == 2 => {
                let (rook, there) = if to > from { (to + 1, to - 1) } else { (to - 2, to + 1) };
                p.board[usize::from(there)] = p.board[usize::from(rook)];
                p.board[usize::from(rook)] = 0;
            }
            _ => {}
        }
        for (bit, squares) in [(1, [60, 63]), (2, [60, 56]), (4, [4, 7]), (8, [4, 0])] {
            if squares.contains(&from) || squares.contains(&to) {
                p.castle &= !bit;
            }
        }
        p.turn = 1 - side;
        p
    }

    fn moves(&self) -> Vec<Move> {
        let (side, mut out) = (self.turn, vec![]);
        for from in (0..64).filter(|i| self.of(*i, side)) {
            let kind = self.at(from) % BLACK;
            let mut put = |to: Option<u8>| {
                let ok = to.is_some_and(|t| !self.of(t, side));
                out.extend(to.filter(|_| ok).map(|t| (from, t, 0)));
                ok && to.is_some_and(|t| self.free(t))
            };
            match kind {
                PAWN => {
                    let up = if side == 0 { -1 } else { 1 };
                    let mut to = vec![];
                    let one = step(from, 0, up).filter(|t| self.free(*t));
                    to.extend(one);
                    if one.is_some() && from / 8 == if side == 0 { 6 } else { 1 } {
                        to.extend(step(from, 0, 2 * up).filter(|t| self.free(*t)));
                    }
                    let takes = |t: &u8| self.of(*t, 1 - side) || Some(*t) == self.over;
                    to.extend([step(from, -1, up), step(from, 1, up)].into_iter().flatten().filter(takes));
                    for t in to {
                        if t / 8 == 0 || t / 8 == 7 {
                            out.extend([QUEEN, ROOK, BISHOP, KNIGHT].map(|p| (from, t, p)));
                        } else {
                            out.push((from, t, 0));
                        }
                    }
                }
                KNIGHT => {
                    for (dx, dy) in JUMPS {
                        put(step(from, dx, dy));
                    }
                }
                KING => {
                    for (dx, dy) in WAYS {
                        put(step(from, dx, dy));
                    }
                    let (short, long) = if side == 0 { (1, 2) } else { (4, 8) };
                    let safe = |s: [u8; 3]| s.iter().all(|i| !self.attacked(*i, 1 - side));
                    let empty = |s: &[u8]| s.iter().all(|i| self.free(*i));
                    if self.castle & short != 0 && empty(&[from + 1, from + 2]) && safe([from, from + 1, from + 2]) {
                        out.push((from, from + 2, 0));
                    }
                    if self.castle & long != 0
                        && empty(&[from - 1, from - 2, from - 3])
                        && safe([from, from - 1, from - 2])
                    {
                        out.push((from, from - 2, 0));
                    }
                }
                _ => {
                    for (dx, dy) in ways(kind) {
                        (1..8).take_while(|k| put(step(from, dx * k, dy * k))).count();
                    }
                }
            }
        }
        out.retain(|m| !self.after(*m).check(side));
        out
    }

    /// Nobody can mate any more, whatever they do.
    fn bare(&self) -> bool {
        let left = |i: &u8| !self.free(*i) && self.at(*i) % BLACK != KING;
        let rest: Vec<u8> = (0..64).filter(left).collect();
        let minor = |i: &u8| matches!(self.at(*i) % BLACK, KNIGHT | BISHOP);
        let color = |i: &u8| (i % 8 + i / 8) % 2;
        match rest[..] {
            [] => true,
            [a] => minor(&a),
            _ => rest.iter().all(|i| self.at(*i) % BLACK == BISHOP && color(i) == color(&rest[0])),
        }
    }
}

impl Rules for Chess {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| p == usize::from(self.now.turn) && self.end.is_none())
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        if m == AGREE && self.offered {
            self.end = Some(End { won: None, why: "agreed" });
            return true;
        }
        let [from, to, with] = *m else { return false };
        let m = (from, to, with & !OFFER);
        if !self.now.moves().contains(&m) {
            return false;
        }
        let for_good = self.now.at(from) % BLACK == PAWN || !self.now.free(to);
        let next = self.now.after(m);
        if for_good || next.castle != self.now.castle {
            self.past.clear();
        }
        self.quiet = if for_good { 0 } else { self.quiet + 1 };
        (self.now, self.last, self.offered) = (next, Some(m), with & OFFER != 0);
        self.past.push(next);
        let draw = |why| Some(End { won: None, why });
        self.end = if next.moves().is_empty() {
            if next.check(next.turn) {
                Some(End { won: Some(who), why: "mate" })
            } else {
                draw("stalemate")
            }
        } else if next.bare() {
            draw("bare")
        } else if self.past.iter().filter(|p| **p == next).count() >= 3 {
            draw("again")
        } else if self.quiet >= 100 {
            draw("quiet")
        } else {
            None
        };
        true
    }

    fn end(&self) -> Option<End> {
        self.end
    }

    fn view(&self, _: usize, _: &Key) -> View {
        let p = &self.now;
        let name = |b: &u8| char::from(b".PNBRQK..pnbrqk"[usize::from(*b).min(14)]);
        let can = if self.end.is_some() { vec![] } else { p.moves() };
        let king = (0..64).find(|i| p.is(*i, KING, p.turn)).filter(|_| p.check(p.turn));
        vec![
            ("board", p.board.iter().map(name).collect()),
            ("can", can.iter().map(|(a, b, c)| format!("{a}-{b}-{c}")).collect::<Vec<_>>().join(" ")),
            ("last", self.last.map(|(a, b, _)| list([a, b])).unwrap_or_default()),
            ("check", king.map(|k| k.to_string()).unwrap_or_default()),
            ("offered", u8::from(self.offered && self.end.is_none()).to_string()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(p: &Position, deep: u32) -> u64 {
        let moves = p.moves();
        if deep == 1 {
            return moves.len() as u64;
        }
        moves.iter().map(|m| count(&p.after(*m), deep - 1)).sum()
    }

    /// Positions that are used to test chess programs, with the known number of games after so many moves.
    #[test]
    fn all_games() {
        let mut fifth = Position::from("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R", 0, 3);
        fifth.over = None;
        let all: [(Position, &[u64]); 5] = [
            (Chess::default().now, &[20, 400, 8902, 197_281]),
            (Position::from("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R", 0, 15), &[48, 2039, 97_862]),
            (Position::from("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8", 0, 0), &[14, 191, 2812, 43_238]),
            (Position::from("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1", 0, 12), &[6, 264, 9467]),
            (fifth, &[44, 1486, 62_379]),
        ];
        for (p, known) in all {
            for (i, n) in known.iter().enumerate() {
                assert_eq!(count(&p, i as u32 + 1), *n, "{i} {p:?}");
            }
        }
    }

    fn square(s: &str) -> u8 {
        let b = s.as_bytes();
        (b[0] - b'a') + (b'8' - b[1]) * 8
    }

    fn play(c: &mut Chess, moves: &str) {
        for m in moves.split(' ') {
            let who = usize::from(c.now.turn);
            assert!(c.play(who, &[square(&m[..2]), square(&m[2..4]), 0]), "{m}");
        }
    }

    #[test]
    fn endings() {
        let mut c = Chess::default();
        play(&mut c, "f2f3 e7e5 g2g4 d8h4");
        assert_eq!((c.end, c.awaits()), (Some(End { won: Some(1), why: "mate" }), [false; 2]));
        // The knights go out and back: the same position for the third time.
        let mut c = Chess::default();
        play(&mut c, "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1");
        assert_eq!(c.end, None);
        play(&mut c, "f6g8");
        assert_eq!(c.end, Some(End { won: None, why: "again" }));
        let from = |rows: &str, turn| {
            let now = Position::from(rows, turn, 0);
            Chess { now, past: vec![now], ..Default::default() }
        };
        let mut c = from("7k/5Q2/8/8/8/8/8/K7", 0);
        play(&mut c, "f7g6");
        assert_eq!(c.end, Some(End { won: None, why: "stalemate" }));
        let mut c = from("7k/8/8/8/8/8/1p6/K6B", 0);
        play(&mut c, "a1b2");
        assert_eq!(c.end, Some(End { won: None, why: "bare" }));
        let mut c = from("7k/8/8/8/8/8/R7/K7", 0);
        c.quiet = 99;
        play(&mut c, "a2b2");
        assert_eq!(c.end, Some(End { won: None, why: "quiet" }));
        // A draw is only there if it was offered with the last move.
        let mut c = Chess::default();
        assert!(!c.play(0, &AGREE) && c.play(0, &[52, 36, OFFER]) && c.clone().play(1, &AGREE));
        assert!(c.play(1, &[12, 28, 0]) && !c.play(0, &AGREE));
    }

    #[test]
    fn odd_moves() {
        // Taking in passing is only there right away.
        let mut c = Chess::default();
        play(&mut c, "e2e4 a7a6 e4e5 d7d5");
        let mut later = c.clone();
        play(&mut c, "e5d6");
        assert!(c.now.free(square("d5")));
        play(&mut later, "a2a3 a6a5");
        assert!(!later.play(0, &[square("e5"), square("d6"), 0]));
        // A pawn has to become something, and not a king.
        let now = Position::from("7k/P7/8/8/8/8/8/K7", 0, 0);
        let mut c = Chess { now, past: vec![now], ..Default::default() };
        for bad in [0, PAWN, KING, 7, 9] {
            assert!(!c.play(0, &[8, 0, bad]));
        }
        assert!(!c.play(0, &[8, 200, 5]) && !c.play(0, &[255, 0, 5]) && !c.play(0, &[8, 0]));
        assert!(c.play(0, &[8, 0, KNIGHT]) && c.now.at(0) == KNIGHT);
    }
}
