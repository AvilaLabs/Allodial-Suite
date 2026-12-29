//! A few moves of each game, for the little drawings that show what it is.

use super::*;

const A: Key = [1; 32];
const B: Key = [2; 32];

/// Each move, and from which one on it is worth watching.
fn script(kind: u8) -> (Vec<Vec<u8>>, usize) {
    let ones = |m: &[u8]| m.iter().map(|c| vec![*c]).collect::<Vec<_>>();
    match kind {
        FOUR => (ones(&[3, 2, 2, 3, 3, 2, 1, 4, 4, 2, 2, 4, 4]), 6),
        FIVE => {
            (ones(&[112, 97, 96, 128, 80, 64, 111, 126, 110, 113, 109, 108, 125, 95, 81, 66, 82, 83, 68, 54, 124]), 14)
        }
        // An old trap: the queen is given away, and it is mate.
        CHESS => {
            let m = [
                "e2e4", "e7e5", "g1f3", "d7d6", "f1c4", "c8g4", "b1c3", "g7g6", "f3e5", "g4d1", "c4f7", "e8e7", "c3d5",
            ];
            let at = |s: &[u8]| s[0] - b'a' + 8 * (b'8' - s[1]);
            (m.iter().map(|m| vec![at(&m.as_bytes()[..2]), at(&m.as_bytes()[2..]), 0]).collect(), 8)
        }
        EIGHT => {
            let shot = |angle: u32, power: u16, up: i8| {
                [&angle.to_be_bytes()[..], &power.to_be_bytes(), &[0, up as u8]].concat()
            };
            (vec![shot(0xbff5_09f4, 62_000, 0), shot(0x962f_c420, 24_000, 0)], 0)
        }
        SEA => {
            let shots = [[12, 47, 71], [55, 22, 8], [13, 14, 88], [35, 60, 91], [15, 16, 40], [36, 37, 3]];
            (shots.iter().map(|s| s.to_vec()).collect(), 6)
        }
        CUPS => {
            let throw = |side: i16, far: u16| [side.to_be_bytes(), far.to_be_bytes()].concat();
            (vec![throw(0, 1850 * 16), throw(1580, 1950 * 16), throw(60, 2012 * 16)], 0)
        }
        // Another turn, and then a full pit is taken.
        MANCALA => (ones(&[2, 4, 0, 0]), 0),
        LIAR => ([[2, 4], [3, 4], [4, 5]].iter().map(|b| b.to_vec()).chain([vec![0]]).collect(), 4),
        SKETCH => (sketch::demo(), 0),
        DARTS => {
            let dart = |side: i16, fast: u16| [side.to_be_bytes(), fast.to_be_bytes()].concat();
            (vec![dart(30, 31_500), dart(-20, 30_250), dart(-300, 30_000)], 0)
        }
        CROKINOLE => {
            let flick = |n: [i16; 3]| n.iter().flat_map(|n| n.to_be_bytes()).collect::<Vec<_>>();
            (vec![flick([300, -60, 560]), flick([-500, 90, 640]), flick([0, 0, 1300])], 0)
        }
        _ => (vec![], 0),
    }
}

/// A game to look at, and the first move of it that is worth it.
pub fn demo(kind: u8) -> Option<(Play, usize)> {
    let start = Start { kind, version: VERSION, begins: Begins::Sender, dice: [6; 32] };
    let start = if kind == EIGHT { Start { begins: Begins::Other, ..start } } else { start };
    if has_rounds(kind) {
        return round(kind);
    }
    if is_shared(kind) {
        return shared(kind);
    }
    let mut p = Play::new(start, 0, 0);
    let owns = [&A, &B];
    let first = p.first()?;
    if kind == SEA {
        for (s, f) in [[1, 20, 34, 156, 81], [12, 135, 160, 6, 97]].iter().enumerate() {
            p.make(s, hidden(owns[s], f)?, owns[s])?;
        }
    }
    let (moves, from) = script(kind);
    let from = match kind {
        DRAUGHTS => 8,
        REVERSI => 9,
        DOTS => 34,
        _ => from,
    };
    let put = |p: &mut Play, m: Vec<u8>| -> Option<()> {
        let s = (0..2).find(|s| p.turn(*s, owns[*s]))?;
        p.make(s, m, owns[s])?;
        while let Some((s, m)) = (0..2).find_map(|s| Some((s, p.answer(s, owns[s])?))) {
            p.make(s, m, owns[s])?;
        }
        Some(())
    };
    if kind == LIAR {
        while let Some((s, m)) = (0..2).find_map(|s| Some((s, p.answer(s, owns[s])?))) {
            p.make(s, m, owns[s])?;
        }
    }
    for m in moves {
        put(&mut p, m)?;
    }
    // The others make some moves that are allowed.
    for k in 0..if from > 0 { from + 5 } else { 0 } {
        let mut all: Vec<Vec<u8>> = match kind {
            DOTS => (0..60u32).map(|l| vec![((l * 37 + 11) % 60) as u8]).collect(),
            DRAUGHTS | REVERSI => {
                let v = p.view(first, owns[first], None);
                let can = &v.iter().find(|(n, _)| *n == "can")?.1;
                can.split(' ').map(|m| m.split('-').filter_map(|s| s.parse().ok()).collect()).collect()
            }
            _ => break,
        };
        if kind != DOTS {
            let n = (k * 5 + 3) % all.len();
            all.rotate_left(n);
        }
        all.into_iter().find_map(|m| put(&mut p, m))?;
    }
    p.seen = p.order.len();
    Some((p, from))
}

/// A round in which a few words are found, that are long and that everybody knows.
fn round(kind: u8) -> Option<(Play, usize)> {
    let secret = [DEMO.get(usize::from(kind - SIX)).copied().unwrap_or(1); 32];
    let mut p = Play::new(Start::new(kind, Begins::Sender, &secret, secret), 0, 0);
    p.make(1, p.answer(1, &B)?, &B)?;
    p.make(0, p.answer(0, &secret)?, &secret)?;
    p.begin_round(1, &B, 0)?;
    p.make(1, p.round_over(1, &B, 1 << 20, 0)?, &B)?;
    p.begin_round(0, &secret, 0)?;
    if kind == BASKET {
        // The third is thrown from the side.
        let place: i32 =
            p.view(0, &secret, None).iter().find(|v| v.0 == "places")?.1.split(' ').nth(2)?.parse().ok()?;
        for (k, (side, power)) in [(256, 461), (258, 440), (256 - place * 2 / 9, 461)].into_iter().enumerate() {
            let shot = (128 * k as u32) << 19 | (side as u32) << 10 | power;
            p.find(0, &format!("{shot:08x}"), 3000 + 1000 * k as u64);
        }
        p.make(0, p.round_over(0, &secret, 1 << 20, 0)?, &secret)?;
        p.make(1, p.answer(1, &B)?, &B)?;
        p.make(0, p.answer(0, &secret)?, &secret)?;
        p.seen = p.order.len();
        let from = p.order.len() - 1;
        return Some((p, from));
    }
    let mut words: Vec<String> = {
        let Some(Game::Words(w)) = &p.game else { return None };
        w.known().filter(|w| (4..=6).contains(&w.len())).collect()
    };
    words.sort_by_key(|w| std::cmp::Reverse(w.len()));
    // Not two of the same kind, like a word with an S behind it.
    let mut some: Vec<String> = vec![];
    for w in words {
        if some.len() < 3 && !some.iter().any(|s| s[..3] == w[..3] || s[1..4] == w[1..4]) {
            some.push(w);
        }
    }
    for w in &some {
        p.find(0, w, 5000);
    }
    p.make(0, p.round_over(0, &secret, 1 << 20, 0)?, &secret)?;
    p.seen = p.order.len();
    let from = p.order.len() - 1;
    Some((p, from))
}

/// Both have done their part, and what the other one did is shown last.
fn shared(kind: u8) -> Option<(Play, usize)> {
    let mut p = Play::new(Start::new(kind, Begins::Sender, &A, A), 0, 0);
    let owns = [&A, &B];
    p.make(1, p.answer(1, &B)?, &B)?;
    p.make(0, p.answer(0, &A)?, &A)?;
    if kind == GOLF {
        // Around the corner and in.
        for m in [[0xaa, 0xa0, 0x09, 0xc4, 0, 32]; 2] {
            let s = (0..2).find(|s| p.turn(*s, owns[*s]))?;
            p.make(s, m.to_vec(), owns[s])?;
        }
        p.seen = p.order.len();
        return Some((p, 2));
    }
    let arrows = [[(150, -60), (-500, 330), (40, 420)], [(-260, -330), (330, -180), (-90, 60)]];
    for (s, all) in arrows.iter().enumerate() {
        for (x, z) in all {
            let m = [i16::to_be_bytes(*x), i16::to_be_bytes(*z)].concat();
            p.make(s, p.cover(s, owns[s], m), owns[s])?;
        }
    }
    for (s, own) in owns.into_iter().enumerate() {
        p.make(s, p.answer(s, own)?, own)?;
    }
    p.seen = p.order.len();
    let from = p.order.len() - 1;
    Some((p, from))
}

/// Seeds with letters that look good in a small drawing.
const DEMO: [u8; 4] = [1; 4];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_are_there() {
        for kind in FOUR..=CROKINOLE {
            let (p, from) = demo(kind).unwrap_or_else(|| panic!("{kind}"));
            assert!(from < p.order.len(), "{kind}");
            println!("{kind}: {} moves, {:?}", p.order.len(), p.end());
            if kind == LIAR {
                println!("{:?}\n{:?}", p.view(0, &A, Some(4)), p.view(0, &A, None));
            }
            if (SIX..=BLOCKS).contains(&kind) {
                let v = p.view(0, &[DEMO[usize::from(kind - SIX)]; 32], None);
                let of = |k| &v.iter().find(|(n, _)| *n == k).unwrap().1;
                println!("{} {}", of("letters"), of("mine"));
                assert_eq!(of("mine").split(' ').count(), 3);
            }
        }
        assert_eq!(demo(CHESS).unwrap().0.end().unwrap().why, "mate");
        assert_eq!(demo(FOUR).unwrap().0.end().unwrap().why, "row");
        assert_eq!(demo(FIVE).unwrap().0.end().unwrap().why, "row");
        let last = demo(EIGHT).unwrap().0.view(1, &A, None);
        assert!(last.contains(&("foul", String::new())), "{last:?}");
    }
}
