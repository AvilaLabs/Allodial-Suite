//! The tab between two people, with two phones and a chain.

mod common;
use common::*;
use std::collections::BTreeSet;
use suite_pay::chain::Chain;
use suite_pay::purse::Purpose;
use suite_pay::purse::Purse;
use suite_pay::rail::{Id, Rail, State, Want, Why};
use suite_pay::tab::{Entry, Listed, Nr};
use suite_pay::wallet::Wallet;

/// Both have a coin of 200,000 and a tab up to 50,000.
fn two() -> Two {
    let mut t = Two::rich(200_000);
    t.a.limit(1, 50_000).unwrap();
    t.talk();
    assert!(t.a.purse.tab(1).unwrap().limit().is_none() && t.a.purse.owed(1).is_none(), "it takes two");
    t.b.limit(1, 80_000).unwrap();
    t.talk();
    t
}

/// What Ben owes Ana, on both phones.
fn owed(t: &Two) -> i64 {
    let (a, b) = (t.a.purse.owed(1).unwrap(), t.b.purse.owed(1).unwrap());
    assert_eq!(a, -b);
    let (x, y) = (t.a.purse.tab(1).unwrap().ends(), t.b.purse.tab(1).unwrap().ends());
    assert_eq!(x, [y[1], y[0]], "both have the same rows");
    a
}

fn new_phone(t: &Two, words: usize, generation: u32) -> Person {
    let name = ["Ana", "Ben"][words];
    let mut n =
        Person::with(name, words, Wallet::restore(&seed(words), Some(generation), Chain::default()), generation + 1);
    n.meet(1, 1 - words, true);
    n.sync(&t.w);
    n
}

#[test]
fn a_line_counts_until_somebody_says_no() {
    let mut t = two();
    assert_eq!(t.a.purse.tab(1).unwrap().limit(), Some(50_000));
    let lunch = t.a.line(1, true, 6_200).unwrap();
    assert_eq!(t.a.purse.owed(1), Some(6_200));
    assert!(t.a.purse.tab(1).unwrap().lines().unwrap()[0].new, "Ben hasn't got it");
    t.talk();
    assert!(!t.a.purse.tab(1).unwrap().lines().unwrap()[0].new);
    let fuel = t.b.line(1, true, 1_000).unwrap();
    t.b.line(1, false, 500).unwrap();
    t.talk();
    assert_eq!(owed(&t), 5_700);
    t.b.word(1, false, lunch, false).unwrap();
    t.talk();
    assert_eq!(owed(&t), -500);
    assert_eq!(t.a.purse.tab(1).unwrap().lines().unwrap()[0].no, [false, true]);
    // Ana agreeing to it doesn't change what Ben said.
    t.a.word(1, true, lunch, true).unwrap();
    t.a.word(1, false, fuel, false).unwrap();
    t.talk();
    assert_eq!(owed(&t), 500);
    t.b.word(1, false, lunch, true).unwrap();
    t.a.word(1, false, fuel, true).unwrap();
    t.talk();
    assert_eq!(owed(&t), 5_700);
    t.a.restart();
    t.b.restart();
    assert_eq!(owed(&t), 5_700);
}

#[test]
fn how_far_it_goes() {
    let mut t = two();
    assert_eq!(t.a.line(1, true, 50_001), Err(Why::Limit));
    assert_eq!(t.a.line(1, true, 0), Err(Why::TooSmall));
    t.a.line(1, true, 50_000).unwrap();
    t.talk();
    assert_eq!(t.a.line(1, true, 1), Err(Why::Limit));
    // The other way there is room for both.
    t.b.line(1, true, 100_000).unwrap();
    t.talk();
    assert_eq!(owed(&t), -50_000);
    // Two that cross can go over it. Both count.
    t.a.line(1, true, 60_000).unwrap();
    t.b.line(1, false, 60_000).unwrap();
    t.talk();
    assert_eq!(owed(&t), 70_000);
    // Either can lower it. What is there stays, and only what makes it smaller goes.
    t.b.limit(1, 0).unwrap();
    t.talk();
    assert_eq!(t.a.line(1, true, 1), Err(Why::Limit));
    assert_eq!(t.a.line(1, false, 70_001), Err(Why::Limit));
    t.a.line(1, false, 69_900).unwrap();
    t.a.line(1, false, 100).unwrap();
    t.talk();
    assert_eq!(owed(&t), 0);
    // Raising it takes both.
    t.b.limit(1, 1_000_000).unwrap();
    t.talk();
    assert_eq!(t.b.purse.tab(1).unwrap().limit(), Some(50_000));
}

#[test]
fn settling_counts_once_a_block_has_it() {
    let mut t = two();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    assert_eq!(t.a.settle(1, 20_000, 2_000), Err(Why::Over), "Ana doesn't owe anything");
    // Something came after the page was shown.
    let q = t.b.purse.quote(&Want::Pay { who: 1, amount: 20_000 }, Some(2_000)).unwrap();
    let mut r = t.b.random();
    assert_eq!(t.b.purse.settle(1, 20_000, 1, &q, true, 0, &mut r), Err(Why::Changed));
    let id = t.b.settle(1, 20_000, 2_000).unwrap();
    assert_eq!((t.b.purse.owed(1), t.b.purse.settling(1)), (Some(-20_000), Some(id)));
    assert_eq!(t.b.settle(1, 20_000, 2_000), Err(Why::Over), "not twice");
    t.talk();
    assert_eq!(owed(&t), 20_000);
    // Ben is bound, and Ana isn't.
    let lunch = t.b.purse.tab(1).unwrap().lines().unwrap()[0].clone();
    assert!(lunch.fixed && !lunch.new);
    assert_eq!(t.b.word(1, false, lunch.id, false), Err(Why::Over));
    // The fee goes up, and it is still one payment.
    t.b.act(Want::Raise(id), 9_000, None).unwrap();
    t.talk();
    t.mine(1);
    assert_eq!((owed(&t), t.b.purse.settling(1)), (0, None));
    // The block falls out of the chain, and the transaction with it. It comes into another one later.
    let raw = t.w.all_txs();
    t.w.reorganize(1, |x| x.outs.iter().any(|o| o.value == 20_000));
    t.sync();
    t.talk();
    assert_eq!(owed(&t), 20_000);
    assert_eq!(t.b.purse.settling(1), Some(id));
    assert!(raw.len() > t.w.all_txs().len() - 2);
    t.mine(3);
    assert_eq!(owed(&t), 0);
    // Ana takes the line back after that. Then she owes it.
    t.a.word(1, true, lunch.id, false).unwrap();
    t.talk();
    assert_eq!(owed(&t), -20_000);
    t.check();
}

#[test]
fn a_settlement_that_is_taken_back() {
    let mut t = two();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    t.w.floor = 5_000;
    let id = t.b.settle(1, 20_000, 1_000).unwrap();
    t.talk();
    t.mine(7);
    assert_eq!(state(&t.b, &id), State::OnItsWay { checked: true, stuck: true });
    t.b.act(Want::TakeBack(id), 9_000, None).unwrap();
    t.talk();
    t.mine(1);
    assert_eq!(owed(&t), 20_000);
    assert_eq!(t.b.settle(1, 20_000, 9_000), Err(Why::Over), "it could still come back");
    t.mine(3);
    t.b.settle(1, 20_000, 9_000).unwrap();
    t.talk();
    t.mine(3);
    assert_eq!(owed(&t), 0);
    t.check();
}

fn state(p: &Person, id: &Id) -> State {
    p.purse.rail.state(id).unwrap()
}

/// Lines cross, and both settle what they see.
#[test]
fn both_settle_at_once() {
    let mut t = two();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    t.a.line(1, false, 30_000).unwrap();
    t.b.settle(1, 20_000, 2_000).unwrap();
    t.a.settle(1, 10_000, 2_000).unwrap();
    t.talk();
    t.mine(3);
    // 20,000 less 30,000 is 10,000 for Ben. Ana has paid that, and Ben has paid 20,000 on top.
    assert_eq!(owed(&t), -20_000);
    t.a.settle(1, 20_000, 2_000).unwrap();
    t.talk();
    t.mine(1);
    assert_eq!(owed(&t), 0);
    t.check();
}

/// Only what was said to be for the tab counts for it.
#[test]
fn another_payment_is_not_for_the_tab() {
    let mut t = two();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    let id = t.b.pay(1, 20_000).unwrap();
    t.talk();
    t.mine(3);
    assert_eq!(owed(&t), 20_000);
    assert_eq!(t.a.purse.payment(&id).unwrap().purpose, Purpose::Nothing);
}

#[test]
fn a_lost_phone() {
    for who in [0, 1] {
        let mut t = two();
        t.a.line(1, true, 20_000).unwrap();
        t.b.line(1, true, 3_000).unwrap();
        t.talk();
        let id = t.b.settle(1, 17_000, 2_000).unwrap();
        t.talk();
        t.mine(1);
        t.a.line(1, true, 4_000).unwrap();
        t.b.line(1, false, 700).unwrap();
        t.talk();
        assert_eq!(owed(&t), 4_700);
        let list = [&t.a, &t.b][who].purse.listed()[0].1;
        assert_eq!((Listed::read(&list.write()), list.sum.abs()), (list, 4_700));
        let mut n = new_phone(&t, who, 1);
        assert_eq!(n.purse.whole(1, &list), [false, false]);
        assert_eq!(n.limit(1, 10_000), Err(Why::Unsure), "there may be one already");
        if who == 0 {
            t.a = n;
        } else {
            t.b = n;
        }
        t.talk();
        t.sync();
        t.talk();
        assert_eq!(owed(&t), 4_700);
        assert_eq!([&t.a, &t.b][who].purse.whole(1, &list), [true, true]);
        for p in [&t.a, &t.b] {
            assert_eq!(p.purse.payment(&id).unwrap().purpose, Purpose::Tab(0));
            assert!(!p.purse.gave_wrong(1));
        }
        // It goes on from there, and a second phone after that knows what both of the others wrote.
        t.a.line(1, true, 300).unwrap();
        t.b.line(1, true, 1_000).unwrap();
        t.talk();
        let n = new_phone(&t, who, 2);
        if who == 0 {
            t.a = n;
        } else {
            t.b = n;
        }
        t.talk();
        assert_eq!(owed(&t), 4_000);
        t.sync();
        t.talk();
        t.b.settle(1, 4_000, 2_000).unwrap();
        t.talk();
        t.mine(3);
        assert_eq!(owed(&t), 0);
        t.check();
    }
}

/// An old copy comes back, nobody notices, and the person goes on writing.
#[test]
fn an_old_copy() {
    let mut t = two();
    t.a.line(1, true, 1_000).unwrap();
    t.talk();
    let old = t.a.disk.clone();
    t.a.line(1, true, 2_000).unwrap();
    t.a.line(1, true, 3_000).unwrap();
    t.b.line(1, true, 100).unwrap();
    t.talk();
    t.a.disk = old;
    t.a.restart();
    assert_eq!(t.a.purse.owed(1), Some(1_000));
    t.a.line(1, true, 10_000).unwrap();
    t.a.line(1, false, 400).unwrap();
    t.b.line(1, true, 200).unwrap();
    t.talk();
    assert_eq!(owed(&t), 1_000 + 2_000 + 3_000 + 10_000 - 400 - 100 - 200);
    assert_eq!(t.a.purse.tab(1).unwrap().lines().unwrap().len(), 7);
    t.a.restart();
    assert_eq!(owed(&t), 15_300);
}

/// More than fits into one record, after a lost phone and after an old copy.
#[test]
fn a_long_row() {
    let mut t = two();
    let mut old = None;
    for n in 0..1_500 {
        t.a.line(1, n % 2 == 0, 1_000).unwrap();
        t.b.line(1, n % 2 == 0, 1_000).unwrap();
        if n == 700 {
            t.talk();
            old = Some(t.a.disk.clone());
        }
    }
    t.talk();
    assert_eq!(owed(&t), 0);
    t.a.disk = old.unwrap();
    t.a.restart();
    t.a.line(1, true, 77).unwrap();
    t.talk();
    assert_eq!(owed(&t), 77);
    t.b = new_phone(&t, 1, 1);
    t.talk();
    assert_eq!(owed(&t), 77);
    assert_eq!(t.b.purse.tab(1).unwrap().lines().unwrap().len(), 3_001);
}

/// The rows are gone on both sides. The lists at the server have the sum, and both have to agree to it.
#[test]
fn both_phones_are_lost() {
    let mut t = two();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    let (x, y) = (t.a.purse.listed()[0].1, t.b.purse.listed()[0].1);
    assert_eq!((x.sum, y.sum, x.round), (20_000, -20_000, 0));
    let (a, b) = (new_phone(&t, 0, 1), new_phone(&t, 1, 1));
    (t.a, t.b) = (a, b);
    t.talk();
    assert!(t.a.purse.tab(1).is_none() && t.b.purse.tab(1).is_none());
    let mut r = t.a.random();
    t.a.purse.tab_next(1, Some(x.round), x.sum, 50_000, &mut r).unwrap();
    t.talk();
    assert_eq!((t.b.purse.owed(1), t.b.purse.tab(1).unwrap().said_before()), (None, [None, Some(-20_000)]));
    t.b.purse.tab_next(1, Some(y.round), y.sum, 50_000, &mut r).unwrap();
    t.talk();
    assert_eq!((owed(&t), t.a.purse.tab(1).unwrap().round), (20_000, 1));
    t.sync();
    t.talk();
    t.b.settle(1, 20_000, 2_000).unwrap();
    t.talk();
    t.mine(3);
    assert_eq!(owed(&t), 0);
    t.check();
}

/// Ana writes on the tab with three phones, one after the other, and nobody has paid anything. The third knows which one it is, or it doesn't.
#[test]
fn three_phones_and_no_payment() {
    for third in [Some(2), None] {
        let mut t = Two::new();
        t.a.limit(1, 50_000).unwrap();
        t.b.limit(1, 50_000).unwrap();
        t.talk();
        t.a.line(1, true, 20_000).unwrap();
        t.talk();
        for (accounts, now) in [(2, Some(1)), (3, third)] {
            let mut n = Person::with("Ana", 0, Wallet::restore(&seed(0), now, Chain::default()), accounts);
            n.meet(1, 1, true);
            n.sync(&t.w);
            n.write();
            n.restart();
            t.a = n;
            t.talk();
            t.sync();
            t.talk();
            assert!(!t.a.purse.gave_wrong(1), "Ben has only given back what Ana wrote");
            t.a.line(1, true, 1_000).unwrap();
            t.talk();
        }
        assert_eq!(owed(&t), 22_000);
    }
}

/// Only the rows, without payments. Here old copies also come back without anybody noticing, which with payments can pay a request twice.
struct Rows {
    w: World,
    p: Vec<Person>,
    /// What is on its way to each.
    mail: [Vec<Vec<u8>>; 2],
    copy: [Option<suite_pay::rail::Notes>; 2],
    generation: [u32; 2],
    d: Dice,
    lines: usize,
    hurt: usize,
}

impl Rows {
    fn new(n: u64) -> Rows {
        let w = World::new();
        let p = (0..2).map(|i| {
            let mut p = Person::new(["Ana", "Ben"][i], i, &w);
            p.dice = Dice(n * 7 + i as u64);
            p.meet(1, 1 - i, false);
            p.write();
            p
        });
        let p = p.collect();
        Rows { w, p, mail: Default::default(), copy: [None, None], generation: [0; 2], d: Dice(n), lines: 0, hurt: 0 }
    }

    /// Everything goes out, or the program stops somewhere on the way.
    fn flush(&mut self, i: usize, stop: u64) {
        if self.d.chance(stop) {
            return self.p[i].restart();
        }
        self.p[i].write();
        for (n, _, b) in self.p[i].purse.out() {
            self.mail[1 - i].push(b);
            if self.d.chance(stop) {
                return self.p[i].restart();
            }
            self.p[i].purse.handed(n);
        }
        self.p[i].write();
    }

    /// The messenger keeps what was read until it is written down, so nothing is read and forgotten here.
    fn read(&mut self, i: usize, all: bool) {
        let n = if all { self.mail[i].len() } else { self.d.below(self.mail[i].len() + 1) };
        for b in self.mail[i].drain(..n).collect::<Vec<_>>() {
            let _ = self.p[i].heard(1, &b);
            if self.d.chance(10) {
                let _ = self.p[i].heard(1, &b);
            }
            self.p[i].write();
        }
    }

    fn step(&mut self) {
        let i = self.d.below(2);
        let amount = 1 + self.d.below(5_000) as u64;
        let p = &mut self.p[i];
        match self.d.below(24) {
            0..=8 => {
                if p.purse.tab(1).is_none_or(|t| t.limits()[0].is_none()) || self.d.chance(5) {
                    let _ = p.limit(1, [20_000, 1_000_000][self.d.below(2)]);
                }
                self.lines += usize::from(p.line(1, self.d.chance(50), amount).is_ok());
            }
            9..=11 => {
                let lines = p.purse.tab(1).and_then(|t| t.lines()).unwrap_or_default();
                if !lines.is_empty() {
                    let l = &lines[self.d.below(lines.len())];
                    let _ = p.word(1, l.mine, l.id, self.d.chance(40));
                }
            }
            12 => {
                let said = p.purse.next_tab(1).and_then(|t| t.said_before()[1]);
                if let Some(left) = said.or(p.purse.owed(1).filter(|_| self.d.chance(20))) {
                    let _ = p.next(1, left);
                }
            }
            13..=19 => self.read(i, false),
            20 => self.copy[i] = Some(p.disk.clone()),
            21 if self.d.chance(40) => {
                if let Some(c) = self.copy[i].take() {
                    self.hurt += 1;
                    p.disk = c;
                    p.restart();
                    if self.d.chance(30) {
                        let mut r = p.random();
                        p.purse.old_notes(&mut r);
                        p.write();
                    }
                }
            }
            22 if self.generation[i] < 3 && self.d.chance(15) => {
                self.hurt += 1;
                self.generation[i] += 1;
                self.copy[i] = None;
                let wallet = Wallet::restore(&seed(i), Some(self.generation[i]), Chain::default());
                let (dice, keys) = (p.dice.clone(), p.keys.clone());
                *p = Person {
                    purse: Purse::new(wallet, 200_000),
                    disk: Default::default(),
                    name: p.name,
                    words: i,
                    dice,
                    keys,
                };
                p.meet(1, 1 - i, true);
                p.sync(&self.w);
                p.write();
            }
            _ => {}
        }
        self.flush(i, 5);
    }

    /// Every line that is on some phone.
    fn on_phones(&self) -> BTreeSet<(usize, u32, Nr)> {
        let mut out = BTreeSet::new();
        for i in 0..2 {
            for t in self.p[i].purse.tab(1).into_iter().chain(self.p[i].purse.next_tab(1)) {
                for mine in [true, false] {
                    let whose = if mine { i } else { 1 - i };
                    let lines = t.entries(mine).filter(|e| matches!(e.1, Entry::Line { .. }));
                    out.extend(lines.map(|e| (whose, t.round, *e.0)));
                }
            }
        }
        out
    }

    fn end(&mut self) {
        let before = self.on_phones();
        for n in 0..4 {
            for _ in 0..40 {
                for i in 0..2 {
                    self.read(i, true);
                    self.flush(i, 0);
                }
                if self.mail.iter().all(Vec::is_empty) {
                    break;
                }
            }
            assert!(self.mail.iter().all(Vec::is_empty), "they never stop talking");
            // Time goes on, and each writes something. So the other one can notice that its own copy is old.
            // A question whose answer went to a copy that is forgotten now is asked again after a day.
            let waits = self.p.iter().any(|p| !p.purse.silent().is_empty());
            self.w.mine(if waits { 150 } else { 1 });
            for p in &mut self.p {
                p.sync(&self.w);
                if n < 2 {
                    let _ = p.limit(1, 1_000_000);
                }
            }
        }
        let (a, b) = (&self.p[0].purse, &self.p[1].purse);
        let (x, y) = (a.tab(1).unwrap(), b.tab(1).unwrap());
        assert_eq!((x.round, x.ends()), (y.round, [y.ends()[1], y.ends()[0]]), "both have the same rows");
        assert!(!a.gave_wrong(1) && !b.gave_wrong(1));
        assert_eq!(a.owed(1), oracle(x).filter(|_| x.open()));
        assert_eq!(a.owed(1), b.owed(1).map(|s| -s));
        let ids: Vec<(usize, Nr)> =
            [true, false].iter().flat_map(|m| x.entries(*m).map(move |e| (usize::from(!m), *e.0))).collect();
        let once: BTreeSet<&(usize, Nr)> = ids.iter().collect();
        assert_eq!(once.len(), ids.len(), "a line is there twice");
        for (whose, _, id) in before.iter().filter(|l| l.1 == x.round) {
            assert!(once.contains(&(*whose, *id)), "a line that somebody had is gone");
        }
    }
}

fn rows(from: u64, to: u64) {
    let (mut lines, mut hurt) = (0, 0);
    for n in from..to {
        let r = std::panic::catch_unwind(|| {
            let mut s = Rows::new(n);
            (0..200).for_each(|_| s.step());
            s.end();
            (s.lines, s.hurt)
        });
        let (l, h) = r.unwrap_or_else(|_| panic!("storm number {n}"));
        (lines, hurt) = (lines + l, hurt + h);
    }
    println!("{} storms of rows: {lines} lines, {hurt} lost phones and old copies", to - from);
}

#[test]
fn rows_in_a_storm() {
    rows(0, 12);
}

/// STORMS=1000-4000 cargo test --release -p suite-pay --test tabs many_rows -- --include-ignored --nocapture
#[test]
#[ignore]
fn many_rows() {
    let s = std::env::var("STORMS").unwrap_or("100-400".into());
    let (a, b) = s.split_once('-').unwrap();
    rows(a.parse().unwrap(), b.parse().unwrap());
}
