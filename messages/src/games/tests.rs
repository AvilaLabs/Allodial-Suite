//! Two phones that play, with a line between them that loses, doubles and holds back, and one that wants to cheat.

use super::*;

include!("../../tests/common/moves.rs");

struct Dice(u64);

impl Dice {
    fn below(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) % n as u64) as usize
    }
}

#[derive(Clone)]
enum Said {
    Move(Sent),
    Lanes(Lanes),
}

struct Phone {
    play: Play,
    side: usize,
    own: Key,
    out: Vec<Said>,
}

const OWNS: [Key; 2] = [[11; 32], [22; 32]];

fn two(kind: u8, begins: Begins, seed: u8) -> [Phone; 2] {
    let start = Start::new(kind, begins, &OWNS[0], [seed; 32]);
    [0, 1].map(|side| Phone { play: Play::new(start, 0, 0), side, own: OWNS[side], out: vec![] })
}

impl Phone {
    fn make(&mut self, m: Vec<u8>) -> bool {
        let s = self.play.make(self.side, m, &self.own);
        self.out.extend(s.clone().map(Said::Move));
        s.is_some()
    }

    fn answers(&mut self) {
        while let Some(m) = self.play.answer(self.side, &self.own) {
            assert!(self.make(m));
        }
    }

    fn hear(&mut self, s: Said, now: u64) {
        let lacks = match s {
            Said::Move(s) => self.play.take(1 - self.side, s) == Taken::Apart,
            Said::Lanes(l) => self.play.merge(self.side, &l, &self.own).unwrap(),
        };
        self.answers();
        if lacks && self.play.may_sync(now) {
            self.out.push(Said::Lanes(self.play.lanes.clone()));
        }
    }

    fn act(&mut self, d: &mut Dice) {
        self.answers();
        if !self.play.turn(self.side, &self.own) {
            return;
        }
        let v = self.play.view(self.side, &self.own, None);
        let hiding = v.iter().any(|(k, v)| *k == "phase" && v == "place");
        let m = if hiding {
            let f = || std::array::from_fn(|_| d.below(200) as u8);
            std::iter::repeat_with(f).find_map(|f| hidden(&self.own, &f)).unwrap()
        } else {
            any_move(self.play.start.kind, &v, &mut |n| d.below(n)).unwrap()
        };
        assert!(self.make(m.clone()), "{} {m:?} {v:?}", self.play.start.kind);
    }
}

fn same(p: &[Phone; 2]) {
    assert_eq!(p[0].play.lanes, p[1].play.lanes);
    assert_eq!((p[0].play.end(), p[0].play.first()), (p[1].play.end(), p[1].play.first()));
    assert_eq!(p[0].play.game, p[1].play.game);
}

const KINDS: std::ops::RangeInclusive<u8> = FOUR..=FIVE;

#[test]
fn every_game_comes_to_an_end() {
    let mut ends = std::collections::BTreeMap::<(u8, &str), usize>::new();
    let mut most = 0;
    for kind in KINDS {
        for seed in 0..if kind == EIGHT { 5 } else { 24u8 } {
            let begins = [Begins::Other, Begins::Sender, Begins::Coin][usize::from(seed) % 3];
            let mut p = two(kind, begins, seed);
            let mut d = Dice(u64::from(seed) * 77 + u64::from(kind));
            for round in 0.. {
                assert!(round < 1300, "{kind}");
                for i in 0..2 {
                    p[i].act(&mut d);
                    for s in std::mem::take(&mut p[i].out) {
                        if let Said::Move(m) = &s {
                            // It is sent like a short text, in one block of the same size as every other.
                            let mut w = Writer::default();
                            crate::what::What::Move { game: [9; 16], sent: m.clone() }.write(&mut w);
                            most = most.max(w.0.len());
                        }
                        p[1 - i].hear(s, 0);
                    }
                }
                let quiet = p.iter().all(|p| p.out.is_empty() && !p.play.awaits(p.side));
                if p[0].play.end().is_some() && quiet {
                    break;
                }
                if round == 400 && kind != EIGHT {
                    assert!(p[0].make(vec![]) || p[0].play.end().is_some());
                }
            }
            same(&p);
            assert!(!p[0].play.bad && !p[1].play.bad);
            *ends.entry((kind, p[0].play.end().unwrap().why)).or_default() += 1;
            // Read again it is the same, and every move can be watched again.
            let q = Play::read(p[0].play.start, &p[0].play.write()).unwrap();
            assert_eq!(q.lanes, p[0].play.lanes);
            assert_eq!((&q.game, q.end(), &q.begins), (&p[0].play.game, p[0].play.end(), &p[0].play.begins));
            for k in [0, q.order.len() / 2, q.order.len() - 1] {
                let v = q.view(0, &OWNS[0], Some(k));
                assert!(k < q.from() || !v.is_empty());
                let rolls = matches!(kind, EIGHT | CUPS) && k >= q.from() && !q.step(k).unwrap().1.is_empty();
                assert_eq!(q.track(k).is_some(), rolls);
            }
        }
    }
    println!("{ends:?}, a move takes {most} bytes at most");
    assert!(most < 512, "{most}");
}

/// Records come twice or not at all, and notes are set back. At the end both show the same.
#[test]
fn a_bad_line() {
    for round in 0..240u64 {
        let kind = [FOUR, SEA, CHESS, CUPS, DRAUGHTS, REVERSI, DOTS, FIVE][round as usize % 8];
        let mut d = Dice(round * 31 + 5);
        let mut p = two(kind, [Begins::Other, Begins::Sender, Begins::Coin][round as usize % 3], round as u8);
        let mut copies: [Vec<Play>; 2] = Default::default();
        let mut lines: [Vec<Said>; 2] = Default::default();
        let quiet_from = 40 + d.below(60) as u64;
        for t in 0..quiet_from + 200 {
            for i in 0..2 {
                let bad = t < quiet_from;
                if d.below(3) > 0 {
                    p[i].act(&mut d);
                }
                if bad && d.below(60) == 0 {
                    p[i].make(vec![]);
                }
                if bad && d.below(12) == 0 {
                    copies[i].push(p[i].play.clone());
                }
                if bad && d.below(25) == 0 && !copies[i].is_empty() {
                    // What was sent before stays sent. The other side is told that something is lost, and sends its lanes.
                    let k = d.below(copies[i].len());
                    p[i].play = copies[i][k].clone();
                    let l = p[1 - i].play.lanes.clone();
                    p[1 - i].out.push(Said::Lanes(l));
                }
                let out = std::mem::take(&mut p[i].out);
                lines[i].extend(out);
                while !lines[i].is_empty() && d.below(3) > 0 {
                    let k = if bad && d.below(6) == 0 { d.below(lines[i].len()) } else { 0 };
                    let s = if bad && d.below(6) == 0 { lines[i][k].clone() } else { lines[i].remove(k) };
                    if !bad || d.below(12) > 0 {
                        p[1 - i].hear(s, t * 7);
                    }
                }
            }
            if t == quiet_from {
                // A lost one is noticed by the layer below, which then has the lanes sent.
                for x in &mut p {
                    let l = x.play.lanes.clone();
                    x.out.push(Said::Lanes(l));
                }
            }
        }
        for _ in 0..20 {
            for i in 0..2 {
                p[i].answers();
                let out = std::mem::take(&mut p[i].out);
                for s in std::mem::take(&mut lines[i]).into_iter().chain(out) {
                    p[1 - i].hear(s, 1 << 40);
                }
            }
        }
        same(&p);
        assert!(!p[0].play.bad && !p[1].play.bad, "{round}: nobody cheated");
    }
}

#[test]
fn somebody_cheats() {
    for kind in KINDS {
        let mut d = Dice(u64::from(kind));
        let mut p = two(kind, Begins::Other, 3);
        for _ in 0..4 {
            for i in 0..2 {
                p[i].act(&mut d);
                for s in std::mem::take(&mut p[i].out) {
                    p[1 - i].hear(s, 0);
                }
            }
        }
        while p.iter().any(|p| !p.out.is_empty()) {
            for i in 0..2 {
                for s in std::mem::take(&mut p[i].out) {
                    p[1 - i].hear(s, 0);
                }
            }
        }
        same(&p);
        let mine = p[0].play.clone();
        // Whatever comes: nothing changes unless it is the next move, and nothing breaks.
        for n in 0..3000usize {
            let mut q = mine.clone();
            let bytes: Vec<u8> = (0..d.below(70)).map(|_| d.below(256) as u8).collect();
            let turn = Turn { bytes, mark: [n as u8; 8] };
            let len = q.lanes[1].len();
            let number = if n % 3 == 0 { d.below(65_536) } else { len } as u16;
            let seen = if n % 5 == 0 { d.below(65_536) } else { q.lanes[0].len() } as u16;
            let whole = known(&q.lanes, [q.lanes[0].len(), len]);
            let known = if n % 7 == 0 { [1; 8] } else { whole };
            let s = Sent { number, seen, known, turn };
            let t = q.take(1, s);
            assert_eq!(q.lanes[0], mine.lanes[0]);
            assert_eq!(q.lanes[1][..len], mine.lanes[1][..]);
            assert_eq!(q.lanes[1].len() > len, t == Taken::Yes);
            assert!(t != Taken::Yes || mine.awaits(1) || q.gave_up == Some(1));
        }
        // Lanes with moves of ours that we never made.
        let mut q = mine.clone();
        let mut l = mine.lanes.clone();
        l[0].last_mut().unwrap().bytes.push(1);
        assert_eq!(q.merge(0, &l, &OWNS[0]), None);
        assert!(q.lanes == mine.lanes);
        l[0].pop();
        l[1].iter_mut().for_each(|t| t.bytes = vec![0]);
        assert_eq!(q.merge(0, &l, &OWNS[0]), Some(true), "they don't get to change theirs afterwards");
        assert_eq!(q.lanes, mine.lanes);
    }
}

#[test]
fn the_toss() {
    // The one who started it can't tell another number than the one that was hidden, and the other one's is needed first.
    let mut p = two(CHESS, Begins::Coin, 0);
    assert!(p[0].play.tossing() && p[0].play.answer(0, &OWNS[0]).is_none());
    p[1].answers();
    let s = p[1].out.remove(0);
    p[0].hear(s, 0);
    let Said::Move(mut s) = p[0].out.remove(0) else { panic!() };
    s.turn.bytes[0] ^= 1;
    assert_eq!(p[1].play.take(0, s.clone()), Taken::Wrong);
    s.turn.bytes[0] ^= 1;
    assert_eq!(p[1].play.take(0, s.clone()), Taken::Yes);
    assert_eq!(p[1].play.take(0, s), Taken::Before);
    same(&p);
    // It is fair.
    let one = |i: u32| {
        let start = Start::new(FOUR, Begins::Coin, &hash("test", &[&i.to_be_bytes()]), [0; 32]);
        let mut a = Play::new(start, 0, 0);
        assert!(a.make(1, vec![7; 16], &OWNS[1]).is_some());
        assert!(a.make(0, number(&hash("test", &[&i.to_be_bytes()])).to_vec(), &OWNS[0]).is_some());
        a.first().unwrap()
    };
    let n: usize = (0..2000).map(one).sum();
    assert!((900..1100).contains(&n), "{n}");
}

#[test]
fn giving_up() {
    let mut p = two(FOUR, Begins::Other, 0);
    // Both at the same moment: a move, and giving up.
    assert!(p[1].make(vec![3]) && p[0].make(vec![]) && !p[0].make(vec![]) && !p[0].make(vec![2]));
    let (a, b) = (p[0].out.remove(0), p[1].out.remove(0));
    p[0].hear(b, 0);
    p[1].hear(a, 0);
    same(&p);
    assert_eq!(p[0].play.end(), Some(End { won: Some(1), why: "gave-up" }));
    assert_eq!(p[0].play.order, [1, 0]);
    // Both give up.
    let mut p = two(FOUR, Begins::Other, 0);
    assert!(p[0].make(vec![]) && p[1].make(vec![]));
    let (a, b) = (p[0].out.remove(0), p[1].out.remove(0));
    p[0].hear(b, 0);
    p[1].hear(a, 0);
    same(&p);
    assert!(!p[0].play.bad && !p[1].play.bad && p[0].play.end().unwrap().won == Some(0));
}

#[test]
fn a_game_from_later() {
    let start = Start { kind: 77, version: 1, begins: Begins::Other, dice: [0; 32] };
    let mut p = Play::new(start, 0, 0);
    assert!(p.make(0, vec![1], &OWNS[0]).is_none() && p.end().is_none() && !p.awaits(0) && !p.awaits(1));
    let t = Turn { bytes: vec![1], mark: [0; 8] };
    p.take(1, Sent { number: 0, seen: 0, known: known(&p.lanes, [0, 0]), turn: t.clone() });
    assert_eq!(p.merge(0, &[vec![], vec![t]], &OWNS[0]), None);
    assert!(p.lanes[1].is_empty());
}
