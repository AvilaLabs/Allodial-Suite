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
    /// Milliseconds, for the rounds against the clock.
    clock: u64,
    /// Whether one of the two phones was replaced twice.
    twice: bool,
}

const OWNS: [Key; 2] = [[11; 32], [22; 32]];

fn two(kind: u8, begins: Begins, seed: u8) -> [Phone; 2] {
    let start = Start::new(kind, begins, &OWNS[0], [seed; 32]);
    [0, 1].map(|side| Phone {
        play: Play::new(start, 0, 0),
        side,
        own: OWNS[side],
        out: vec![],
        clock: 5000,
        twice: false,
    })
}

impl Phone {
    fn make(&mut self, m: Vec<u8>) -> bool {
        let s = self.play.make(self.side, m, &self.own);
        self.out.extend(s.clone().map(Said::Move));
        s.is_some()
    }

    fn answers(&mut self) {
        while let Some(m) = self.play.answer(self.side, &self.own) {
            assert!(self.make(m.clone()), "{} {m:?} {:?}", self.play.start.kind, self.play);
        }
    }

    fn hear(&mut self, s: Said, now: u64) {
        let lacks = match s {
            Said::Move(s) => self.play.take(1 - self.side, s) == Taken::Apart,
            Said::Lanes(l) => self.play.merge(self.side, &l, &self.own, self.twice).unwrap(),
        };
        self.answers();
        if lacks && self.play.may_sync(now) {
            self.out.push(Said::Lanes(self.play.all()));
        }
    }

    fn act(&mut self, d: &mut Dice) {
        self.answers();
        if !self.play.turn(self.side, &self.own) {
            return;
        }
        let v = self.play.view(self.side, &self.own, None);
        if has_rounds(self.play.start.kind) {
            return self.round(d, &v);
        }
        let hiding = v.iter().any(|(k, v)| *k == "phase" && v == "place");
        let m = if hiding {
            let f = || std::array::from_fn(|_| d.below(200) as u8);
            std::iter::repeat_with(f).find_map(|f| hidden(&self.own, &f)).unwrap()
        } else {
            any_move(self.play.start.kind, &v, &mut |n| d.below(n)).unwrap()
        };
        let m = self.play.cover(self.side, &self.own, m);
        assert!(self.make(m.clone()), "{} {m:?} {v:?}", self.play.start.kind);
    }
}

impl Phone {
    /// Begins a round, finds a word, or lets time pass.
    fn round(&mut self, d: &mut Dice, v: &View) {
        self.clock += 7000;
        if v.contains(&("phase", "ready".into())) {
            let s = self.play.begin_round(self.side, &self.own, self.clock).unwrap();
            self.out.push(Said::Move(s));
            return;
        }
        let what = any_find(v, self.clock, &mut |n| d.below(n));
        let _ = self.play.find(self.side, &what, self.clock);
        if let Some(m) = self.play.round_over(self.side, &self.own, self.clock, 0) {
            assert!(self.make(m));
        }
    }
}

fn same(p: &[Phone; 2]) {
    assert_eq!(p[0].play.lanes, p[1].play.lanes);
    assert_eq!((p[0].play.end(), p[0].play.first()), (p[1].play.end(), p[1].play.first()));
    assert_eq!(p[0].play.game, p[1].play.game);
}

#[rustfmt::skip]
const KINDS: [u8; 19] = [
    FOUR, EIGHT, SEA, CHESS, CUPS, DRAUGHTS, REVERSI, DOTS, FIVE, SIX, SEVEN, HUNT, BLOCKS,
    MANCALA,
    ARCHERY,
    DARTS,
    BASKET,
    GOLF,
    CROKINOLE,
];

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
                let m = q.step(k).unwrap().1;
                let rolls = (matches!(kind, EIGHT | CUPS | DARTS | GOLF | CROKINOLE) && k >= q.from() && !m.is_empty())
                    || (kind == ARCHERY && m.len() == 60)
                    || (kind == BASKET && m.len() == 224);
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
    for round in 0..std::env::var("ROUNDS").map_or(360, |n| n.parse().expect("a number")) {
        let kinds = KINDS.map(|k| if k == EIGHT { FOUR } else { k });
        let kind = kinds[round as usize % kinds.len()];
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
        for k in 0..20 {
            for i in 0..2 {
                p[i].answers();
                if k == 10 {
                    // A new session begins with the lanes.
                    let l = p[i].play.lanes.clone();
                    p[i].out.push(Said::Lanes(l));
                }
                let out = std::mem::take(&mut p[i].out);
                for s in std::mem::take(&mut lines[i]).into_iter().chain(out) {
                    p[1 - i].hear(s, (1 << 40) + 100 * k);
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
        assert_eq!(q.merge(0, &l, &OWNS[0], false), None);
        assert!(q.lanes == mine.lanes);
        l[0].pop();
        l[1].iter_mut().for_each(|t| t.bytes = vec![0]);
        assert_eq!(q.merge(0, &l, &OWNS[0], false), Some(true), "they don't get to change theirs afterwards");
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

/// Side 1 gets a third phone during a game, and side 0 still has the moves of the first.
#[test]
fn a_phone_replaced_twice() {
    for kind in KINDS {
        let mut d = Dice(u64::from(kind) + 40);
        let mut p = two(kind, [Begins::Other, Begins::Coin][usize::from(kind) % 2], 3);
        for _ in 0..3 {
            p[1].act(&mut d);
            talk(&mut p);
            p[0].act(&mut d);
            talk(&mut p);
        }
        assert!(p[0].play.end().is_none() && !p[0].play.lanes[1].is_empty(), "{kind}");
        let (before, start) = (p[0].play.clone(), p[0].play.start);
        let fresh = || Play::new(start, 0, 0);
        (p[1].play, p[1].own) = (fresh(), [33; 32]);

        // It could be a phone that was never replaced, and then such rows are a lie and change nothing.
        let mut q = fresh();
        assert_eq!(q.merge(1, &before.lanes, &[33; 32], false), None);
        assert!(!q.apart && q.lanes == fresh().lanes);
        let mut q = before.clone();
        assert_eq!(q.merge(0, &apart(), &OWNS[0], false), Some(false));
        assert!(!q.apart && q.end().is_none());

        p.iter_mut().for_each(|p| p.twice = true);
        let meet = |p: &mut [Phone; 2], now: u64| {
            for x in p.iter_mut() {
                x.answers();
                x.out.push(Said::Lanes(x.play.all()));
            }
            for _ in 0..4 {
                for i in 0..2 {
                    for s in std::mem::take(&mut p[i].out) {
                        p[1 - i].hear(s, now);
                    }
                }
            }
            assert!(p.iter().all(|p| p.out.is_empty()), "they don't go on about it");
            let end = Some(End { won: None, why: "apart" });
            assert_eq!([p[0].play.end(), p[1].play.end()], [end, end], "{kind}");
        };
        meet(&mut p, 100);
        for x in &mut p {
            assert!(!x.play.awaits(0) && !x.play.awaits(1) && !x.make(vec![]) && !x.play.bad);
            let again = Play::read(start, &x.play.write()).unwrap();
            assert!(again.apart && again.lanes == x.play.lanes && again.end() == x.play.end());
        }
        // Whoever loses their notes about it hears it again, also from somebody who has a new phone once more.
        p[0].play = before.clone();
        meet(&mut p, 200);
        (p[1].play, p[1].own) = (fresh(), [44; 32]);
        meet(&mut p, 300);
        // It can't take back a game that somebody has won.
        let mut q = before.clone();
        assert!(q.make(0, vec![], &OWNS[0]).is_some());
        assert_eq!(q.merge(0, &apart(), &OWNS[0], true), Some(false));
        assert_eq!(q.end(), Some(End { won: Some(1), why: "gave-up" }));
    }
}

#[test]
fn a_game_from_later() {
    let start = Start { kind: 77, version: 1, begins: Begins::Other, dice: [0; 32] };
    let mut p = Play::new(start, 0, 0);
    assert!(p.make(0, vec![1], &OWNS[0]).is_none() && p.end().is_none() && !p.awaits(0) && !p.awaits(1));
    let t = Turn { bytes: vec![1], mark: [0; 8] };
    p.take(1, Sent { number: 0, seen: 0, known: known(&p.lanes, [0, 0]), turn: t.clone() });
    assert_eq!(p.merge(0, &[vec![], vec![t]], &OWNS[0], false), None);
    assert!(p.lanes[1].is_empty());
}

// ---- rounds against the clock ---------------------------------------------------------------------------

fn get<'a>(v: &'a View, k: &str) -> &'a str {
    v.iter().find(|(n, _)| *n == k).map_or("", |(_, v)| v)
}

/// Two phones that have the letters.
fn mixed(kind: u8, seed: u8) -> [Phone; 2] {
    let mut p = two(kind, Begins::Sender, seed);
    p[1].answers();
    talk(&mut p);
    assert!(p.iter().all(|p| !p.play.tossing() && p.play.turn(p.side, &p.own)));
    p
}

fn talk(p: &mut [Phone; 2]) {
    while p.iter().any(|p| !p.out.is_empty()) {
        for i in 0..2 {
            for s in std::mem::take(&mut p[i].out) {
                p[1 - i].hear(s, 0);
            }
        }
    }
}

impl Phone {
    fn look(&self) -> View {
        self.play.view(self.side, &self.own, None)
    }

    fn begin(&mut self, now: u64) {
        let s = self.play.begin_round(self.side, &self.own, now).unwrap();
        self.out.push(Said::Move(s));
    }

    fn end(&mut self, now: u64) {
        let m = self.play.round_over(self.side, &self.own, now, 0).unwrap();
        assert!(self.make(m));
    }
}

#[test]
fn a_round_of_words() {
    for kind in SIX..=BLOCKS {
        let mut p = mixed(kind, 1);
        let long = if kind < HUNT { 60_000 } else { 80_000 };
        // Nobody sees the letters before their clock runs.
        assert_eq!((get(&p[0].look(), "phase"), get(&p[0].look(), "letters")), ("ready", ""));
        assert!(!p[0].play.find(0, "cat", 1000), "it hasn't begun");
        p[0].begin(1000);
        assert!(p[0].play.begin_round(0, &OWNS[0], 2000).is_none(), "there is no second try");
        let v = p[0].look();
        assert_eq!((get(&v, "phase"), get(&v, "began")), ("play", "2200"));
        let words: Vec<&str> = get(&v, "words").split(' ').collect();
        let (first, last) = (words[0], words[words.len() - 1]);
        assert!(p[0].play.find(0, last, 3000) && p[0].play.find(0, first, 4000) && p[0].play.find(0, first, 5000));
        for bad in ["", "ca", "qqq", "zzzzzzzzzzzzzzzzzz", "CAT", "\u{e9}t\u{e9}"] {
            assert!(!p[0].play.find(0, bad, 5000), "{bad}");
        }
        assert_eq!(get(&p[0].look(), "found"), format!("{first} {last}"), "each counts once");
        // The time ends, also for somebody who sets the clock back to before it began.
        assert!(!p[0].play.find(0, words[1], 999) && !p[0].play.find(0, words[1], 2200 + long + 1501));
        assert!(p[0].play.round_over(0, &OWNS[0], 2199 + long, 0).is_none());
        assert!(p[0].play.round_over(0, &OWNS[0], 999, 0).is_some());
        // It is written down as it is, and goes on after the program was stopped.
        p[0].play = Play::read(p[0].play.start, &p[0].play.write()).unwrap();
        assert_eq!(get(&p[0].look(), "found"), format!("{first} {last}"));
        p[0].end(2200 + long);
        assert!(!p[0].play.find(0, words[1], 2201 + long) && !p[0].play.turn(0, &OWNS[0]));
        // What the other phone has now doesn't change with the words, except for things that look like chance.
        talk(&mut p);
        let v = p[1].look();
        assert_eq!((get(&v, "phase"), get(&v, "other")), ("ready", "done"));
        assert!(p[1].play.turn(1, &OWNS[1]) && v.len() == 3, "{v:?}");
        let Some((0, hidden)) = p[1].play.step(3) else { panic!() };
        assert_eq!(hidden.len(), 32 + words.len().div_ceil(8));
        let none = p[0].play.clone();
        let none = none.after(3).round_over(0, &OWNS[0], 0, 0).unwrap();
        assert!(none.len() == hidden.len() && none != hidden);
        let mine = p[0].look();
        assert_eq!((get(&mine, "phase"), get(&mine, "mine")), ("wait", &format!("{first} {last}")[..]));
        // The other one has more.
        p[1].begin(77_000);
        for w in &words[..5] {
            assert!(p[1].play.find(1, w, 80_000));
        }
        p[1].end(500_000);
        talk(&mut p);
        same(&p);
        let (a, b) = (p[0].look(), p[1].look());
        assert_eq!((get(&a, "phase"), get(&b, "phase")), ("over", "over"));
        assert_eq!((get(&a, "mine"), get(&a, "theirs")), (get(&b, "theirs"), get(&b, "mine")));
        assert_eq!((get(&a, "points"), get(&b, "left")), (get(&b, "their_points"), get(&a, "left")));
        let points = |v: &View| get(v, "points").parse::<u32>().unwrap();
        let won = if points(&a) == points(&b) { None } else { Some(usize::from(points(&b) > points(&a))) };
        assert_eq!(p[0].play.end(), Some(End { won, why: "words" }));
        assert!(get(&a, "left").split(' ').all(|w| words.contains(&w) && !get(&b, "mine").split(' ').any(|x| x == w)));
        let worth: Vec<u32> = get(&a, "worth").split(' ').map(|n| n.parse().unwrap()).collect();
        assert_eq!(points(&b), words[..5].iter().map(|w| worth[w.len() - 3]).sum::<u32>());
    }
}

#[test]
fn somebody_cheats_with_words() {
    let hidden = |p: &Play, found: &[u8]| {
        let Some(Game::Words(w)) = &p.game else { panic!() };
        w.done(&OWNS[0], Some(&Round { began: 0, found: found.to_vec() }))
    };
    let done = |found: &dyn Fn(usize) -> Vec<u8>| {
        let mut p = mixed(HUNT, 9);
        p.iter_mut().for_each(|p| p.begin(0));
        let v = p[1].look();
        let first = get(&v, "words").split(' ').next().unwrap();
        assert!(p[1].play.find(1, first, 5000));
        let many = get(&v, "words").split(' ').count();
        let m = hidden(&p[0].play, &found(many));
        let s = p[0].play.clone().make(0, m, &OWNS[0]);
        p[1].end(1 << 40);
        (p, s, many)
    };
    // More words shown than were hidden: the hash doesn't fit, and whoever does that has lost.
    let (mut p, s, many) = done(&|n| vec![0; n.div_ceil(8)]);
    assert!(p[0].make(s.unwrap().turn.bytes));
    p[0].out.clear();
    let real = p[0].play.lanes[0].clone();
    p[1].hear(Said::Lanes([real, p[1].play.lanes[1].clone()]), 0);
    assert_eq!(get(&p[1].look(), "phase"), "show");
    let Some(Game::Words(w)) = &p[1].play.game else { panic!() };
    let mut game = w.clone();
    let mut lie = vec![9; 16];
    lie.extend(vec![255; many.div_ceil(8)]);
    assert!(game.awaits()[0] && !game.play(0, &lie[1..]) && !game.play(0, &[]) && game.play(0, &lie));
    assert!(!game.awaits()[0] && game.end().is_some_and(|e| e.won == Some(1) && e.why == "changed"));
    // Words that aren't there, behind the last one.
    let (mut p, s, many) = done(&|n| vec![255; n.div_ceil(8)]);
    if many % 8 != 0 {
        assert!(p[0].make(s.unwrap().turn.bytes));
        talk(&mut p);
        same(&p);
        assert_eq!(p[1].play.end(), Some(End { won: Some(1), why: "changed" }));
    }
    // The wrong length, a second round, and a round that never began.
    let (p, _, many) = done(&|n| vec![0; n.div_ceil(8)]);
    for m in [vec![1], vec![2], vec![0; 32], vec![0; 33 + many.div_ceil(8)], vec![0; 31 + many.div_ceil(8)]] {
        assert!(p[0].play.clone().make(0, m, &OWNS[0]).is_none());
    }
    assert!(mixed(SIX, 0)[0].play.make(0, vec![0; 40], &OWNS[0]).is_none());
}

/// Notes that are set back to before a round don't give another one, and those from the middle of it end it.
#[test]
fn no_second_round() {
    let mut p = mixed(SEVEN, 4);
    let fresh = p[0].play.clone();
    p[0].begin(0);
    let v = p[0].look();
    let word = get(&v, "words").split(' ').next().unwrap();
    assert!(p[0].play.find(0, word, 3000));
    p[0].end(70_000);
    talk(&mut p);
    let there = p[1].play.lanes.clone();
    // Before it hears from the other side, the program lets them play. What was sent first counts all the same.
    p[0].play = fresh.clone();
    p[0].begin(0);
    p[0].end(70_000);
    p[0].out.clear();
    p[0].hear(Said::Lanes(there.clone()), 0);
    assert_eq!(get(&p[0].look(), "mine"), word);
    assert!(p[0].play.lanes == there);
    // Only the beginning had arrived. The words are gone, and the round with them.
    p[0].play = fresh;
    p[0].hear(Said::Lanes([there[0][..2].to_vec(), there[1].clone()]), 0);
    assert!(p[0].play.begin_round(0, &OWNS[0], 0).is_none());
    p[0].end(0);
    assert_eq!((get(&p[0].look(), "phase"), get(&p[0].look(), "mine")), ("wait", ""));
}

#[test]
fn neither_chooses_the_letters() {
    let mut p = two(HUNT, Begins::Other, 5);
    assert!(p[0].play.tossing() && p[0].play.answer(0, &OWNS[0]).is_none(), "the other number comes first");
    assert!(p[0].look().is_empty() && p[0].play.begin_round(0, &OWNS[0], 0).is_none());
    p[1].answers();
    let s = p[1].out.remove(0);
    p[0].hear(s, 0);
    let Said::Move(mut s) = p[0].out.remove(0) else { panic!() };
    s.turn.bytes[3] ^= 1;
    assert_eq!(p[1].play.take(0, s), Taken::Wrong);
}
