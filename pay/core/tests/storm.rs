//! Three people, one chain, and everything that can go wrong at once.
//!
//! They pay, ask, decline, raise fees and take back what is stuck. Meanwhile programs stop between any two steps, records come late and twice, fees go up and down,
//! blocks are replaced by others, phones are off, old copies of the notes are put back, and phones are lost and replaced from the words. At the end the
//! network calms down, and then
//!
//!   - everybody's balance is exactly what is on the chain for their keys
//!   - no request and no payment is on the chain twice
//!   - no address was paid twice
//!   - both sides say the same about every payment
//!   - nobody ever showed more money than there was

mod common;
use common::*;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use suite_pay::chain::Chain;
use suite_pay::purse::{Asked, Purse, Status};
use suite_pay::rail::{Id, Notes, Rail, State, Want};
use suite_pay::tx::{Hash, Tx};
use suite_pay::wallet::Wallet;

const NAMES: [&str; 3] = ["Ana", "Ben", "Cleo"];

#[derive(Default, Debug)]
struct Count {
    paid: usize,
    requests: usize,
    raised: usize,
    back: usize,
    lost: usize,
    old: usize,
    stops: usize,
    changed: usize,
    claimed: usize,
}

struct Storm {
    w: World,
    p: Vec<Person>,
    off: [u32; 3],
    /// What is on its way from one to another, in order.
    mail: BTreeMap<(usize, usize), Vec<Vec<u8>>>,
    /// What somebody has read and not written down yet. The messenger keeps it until then.
    read: [Vec<(usize, Vec<u8>)>; 3],
    /// An old copy of somebody's notes.
    copy: Vec<Option<Notes>>,
    generation: [u32; 3],
    /// Which payment each transaction was made for, which request that was for, and who made it.
    made: HashMap<Hash, (Id, Option<Id>, usize)>,
    d: Dice,
    c: Count,
}

impl Storm {
    fn new(n: u64) -> Storm {
        let mut w = World::new();
        let mut p: Vec<Person> = (0..3).map(|i| Person::new(NAMES[i], i, &w)).collect();
        for (i, x) in p.iter_mut().enumerate() {
            x.dice = Dice(n * 31 + i as u64);
            let mut r = x.random();
            for j in (0..3).filter(|j| *j != i) {
                x.purse.contact(j as u32, false, &mut r);
            }
            x.purse.tend(&mut r);
            for number in 10..13 {
                let k = suite_pay::keys::Account::new(&seed(i), 0).address(true, number);
                w.fund(&k, 40_000 + 30_000 * u64::from(number - 9));
            }
        }
        // Deep enough that no storm takes away where the coins came from.
        w.mine(9);
        let copy = vec![None, None, None];
        let (mail, made) = (BTreeMap::new(), HashMap::new());
        let mut s = Storm {
            w,
            p,
            off: [0; 3],
            mail,
            read: Default::default(),
            copy,
            generation: [0; 3],
            made,
            d: Dice(n),
            c: Count::default(),
        };
        for i in 0..3 {
            s.p[i].sync(&s.w);
            s.flush(i, 0);
        }
        s
    }

    fn remember(&mut self, i: usize) {
        for (id, y) in self.p[i].purse.payments().filter(|(_, y)| y.mine) {
            if let Some(b) = self.p[i].purse.rail.body(id) {
                let mut r = suite_core::wire::Reader(&b[8..]);
                let tx = Tx::read(r.bytes().unwrap()).unwrap();
                self.made.insert(tx.id(), (*id, y.request, i));
            }
        }
    }

    /// Somebody looks at the chain and says that a payment of somebody else was theirs.
    fn claim(&mut self, i: usize) {
        let all = self.w.all_txs();
        let from = |t: &Tx| -> Option<Vec<_>> {
            let one =
                |x: &suite_pay::tx::In| all.iter().find(|a| a.id() == x.from.tx)?.outs.get(x.from.n as usize).cloned();
            t.ins.iter().map(one).collect()
        };
        let others = |t: &&Tx| self.made.get(&t.id()).is_some_and(|m| m.2 != i);
        let some: Vec<&Tx> = all.iter().filter(others).collect();
        if some.is_empty() {
            return;
        }
        let t = some[self.d.below(some.len())];
        for (j, o) in (0..3).filter(|j| *j != i).flat_map(|j| t.outs.iter().map(move |o| (j, o))) {
            let key = o.script[2..].try_into().ok();
            if key.is_none_or(|k: [u8; 32]| !self.p[j].keys.contains(&k)) {
                continue;
            }
            // Exactly as an honest phone writes it. Only the mark is a guess.
            let mut body = suite_core::wire::Writer(vec![self.d.below(256) as u8; 8]);
            body.bytes(&t.write());
            for c in from(t).into_iter().flatten() {
                body.num(c.value);
                body.raw(&c.script[2..]);
            }
            let mut w = suite_core::wire::Writer(vec![6, 1]);
            w.raw(&[self.d.below(256) as u8; 16]);
            w.byte(0);
            w.num(o.value);
            w.bytes(b"");
            w.bytes(&body.0);
            self.c.claimed += 1;
            self.mail.entry((i, j)).or_default().push(w.0);
        }
    }

    /// Writes down and sends, and may stop anywhere in between.
    fn flush(&mut self, i: usize, stop: u64) {
        if self.d.chance(stop) {
            return self.stop(i);
        }
        self.p[i].write();
        self.read[i].clear();
        self.remember(i);
        if self.d.chance(stop) {
            return self.stop(i);
        }
        for (n, who, b) in self.p[i].purse.out() {
            let to = self.mail.entry((i, who as usize)).or_default();
            to.push(b.clone());
            if self.d.chance(stop) {
                // The messenger has it, and the wallet doesn't know that.
                return self.stop(i);
            }
            self.p[i].purse.handed(n);
        }
        self.p[i].write();
        for (_, t) in self.p[i].purse.sends() {
            if !self.d.chance(stop) {
                self.w.relay(&t);
            }
        }
    }

    fn stop(&mut self, i: usize) {
        self.c.stops += 1;
        for (j, b) in std::mem::take(&mut self.read[i]).into_iter().rev() {
            self.mail.entry((j, i)).or_default().insert(0, b);
        }
        self.p[i].restart();
    }

    fn sync(&mut self, i: usize, all: bool) {
        self.p[i].sync_with(&self.w, all);
        let (have, there) = (self.p[i].have(), self.p[i].truth(&self.w));
        assert!(have <= there, "{} shows {have} and has {there}", self.p[i].name);
        for (id, y) in self.p[i].purse.payments().filter(|(_, y)| !y.mine) {
            if self.p[i].purse.rail.state(id).is_some_and(State::arrived) {
                let there = self.w.all_txs().iter().any(|t| t.outs.iter().any(|o| o.value == y.amount));
                assert!(there, "{} shows a payment that isn't there", self.p[i].name);
            }
        }
    }

    fn read(&mut self, i: usize, all: bool) {
        for j in 0..3 {
            let Some(m) = self.mail.get_mut(&(j, i)) else { continue };
            let n = if all { m.len() } else { self.d.below(m.len() + 1) };
            let some: Vec<Vec<u8>> = m.drain(..n).collect();
            for b in some {
                let _ = self.p[i].heard(j as u32, &b);
                if self.d.chance(10) {
                    let _ = self.p[i].heard(j as u32, &b);
                }
                self.read[i].push((j, b));
            }
        }
    }

    fn do_something(&mut self, i: usize) {
        let other = [1, 2, 0, 1][i + self.d.below(2)] as u32;
        let rate = [1_000, 2_000, 5_000, 9_000][self.d.below(4)];
        let amount = [600, 3_000, 9_000, 20_000, 45_000][self.d.below(5)] + self.d.below(500) as u64;
        let ids: Vec<Id> = self.p[i].purse.payments().map(|(i, _)| *i).collect();
        let one = (!ids.is_empty()).then(|| ids[self.d.below(ids.len())]);
        let open = |(id, q): &(&Id, &suite_pay::purse::Request), mine: bool| {
            q.mine == mine && self.p[i].purse.asked(id) == Some(Asked::Open)
        };
        let theirs = self.p[i].purse.requests().find(|x| open(x, false)).map(|(id, q)| (*id, q.clone()));
        let mine = self.p[i].purse.requests().find(|x| open(x, true)).map(|x| *x.0);
        match self.d.below(12) {
            0..=2 => {
                let r = self.p[i].act(Want::Pay { who: other, amount }, rate, None);
                self.c.paid += usize::from(r.is_ok());
            }
            3 => _ = self.p[i].ask(other, amount, "for that"),
            4..=6 => {
                if let Some((id, q)) = theirs {
                    let r = self.p[i].act(Want::Pay { who: q.who, amount: q.amount }, rate, Some(id));
                    self.c.requests += usize::from(r.is_ok());
                }
            }
            7 => _ = theirs.map(|(id, _)| self.p[i].purse.decline(&id).unwrap()),
            8 => _ = mine.map(|id| self.p[i].purse.withdraw(&id).unwrap()),
            9 | 10 => {
                if let Some(id) = one {
                    self.c.raised += usize::from(self.p[i].act(Want::Raise(id), rate * 2, None).is_ok());
                }
            }
            _ => {
                if let Some(id) = one {
                    self.c.back += usize::from(self.p[i].act(Want::TakeBack(id), rate, None).is_ok());
                }
                if self.p[i].purse.rail.should_move() {
                    let _ = self.p[i].act(Want::Move { all: false }, 1_000, None);
                }
            }
        }
    }

    fn step(&mut self) {
        let i = self.d.below(3);
        if self.off[i] > 0 {
            self.off[i] -= 1;
        } else {
            match self.d.below(20) {
                0..=5 => self.do_something(i),
                6..=11 => self.read(i, false),
                12 | 14 | 15 => {
                    let all = self.d.chance(50);
                    self.sync(i, all);
                }
                13 if self.d.chance(25) => self.claim(i),
                16 => self.off[i] = self.d.below(25) as u32,
                17 if self.d.chance(30) => self.copy[i] = Some(self.p[i].disk.clone()),
                18 if self.d.chance(25) => {
                    if let Some(c) = self.copy[i].take() {
                        self.c.old += 1;
                        self.p[i].disk = c;
                        self.p[i].restart();
                        let mut r = self.p[i].random();
                        self.p[i].purse.old_notes(&mut r);
                        // The messenger says so again at each start until this is written down.
                        self.p[i].write();
                    }
                }
                19 if self.generation[i] < 3 && self.d.chance(12) => self.lose(i),
                _ => {}
            }
            self.flush(i, 4);
        }
        match self.d.below(30) {
            0..=4 => self.w.mine(1),
            5 => self.w.floor = [0, 0, 2_000, 4_000, 8_000, 12_000][self.d.below(6)],
            6 if self.d.chance(40) => {
                self.c.changed += 1;
                let (back, lose) = (1 + self.d.below(4) as u32, self.d.chance(30));
                self.w.reorganize(back, |t| lose && t.ins[0].sequence < u32::MAX);
            }
            _ => {}
        }
    }

    /// The phone is gone. Another one begins with the words.
    fn lose(&mut self, i: usize) {
        self.c.lost += 1;
        self.generation[i] += 1;
        self.copy[i] = None;
        let known = self.d.chance(70).then_some(self.generation[i]);
        let wallet = Wallet::restore(&seed(i), known, Chain::default());
        let (dice, keys) = (self.p[i].dice.clone(), self.p[i].keys.clone());
        let mut n =
            Person { purse: Purse::new(wallet, 200_000), disk: Notes::new(), name: NAMES[i], words: i, dice, keys };
        let mut r = n.random();
        for j in (0..3).filter(|j| *j != i) {
            n.purse.contact(j as u32, true, &mut r);
        }
        n.write();
        self.p[i] = n;
    }

    /// Calm at last. Everything that can still get into a block does.
    fn calm(&mut self) {
        self.w.floor = 0;
        for n in 0..24 {
            if n == 12 {
                if self.p.iter().all(|p| p.purse.sure()) {
                    break;
                }
                // Somebody answered a phone whose notes were replaced by older ones after that. Later it asks again.
                self.w.mine(40);
            }
            for i in 0..3 {
                self.sync(i, true);
                self.read(i, true);
                self.sync(i, true);
                self.flush(i, 0);
            }
            self.w.mine(1);
        }
        for i in 0..3 {
            self.sync(i, true);
        }
    }

    fn check(&self) {
        for p in &self.p {
            let b = p.purse.rail.balance();
            assert_eq!((b.have, b.coming), (p.truth(&self.w), 0), "{}", p.name);
            assert!(p.purse.sure(), "{} still waits for {:?}", p.name, p.purse.silent());
        }
        let (mut payments, mut requests, mut keys) = (BTreeSet::new(), BTreeSet::new(), BTreeSet::new());
        for t in self.w.all_txs() {
            if let Some((id, request, _)) = self.made.get(&t.id()) {
                assert!(payments.insert(*id), "a payment is there twice");
                assert!(request.is_none_or(|r| requests.insert(r)), "a request was paid twice");
            }
            for o in t.outs.iter().filter(|o| o.script.len() == 34) {
                assert!(keys.insert(o.script.clone()), "an address was paid twice");
            }
        }
        for p in &self.p {
            for (id, y) in p.purse.payments().filter(|(_, y)| !y.mine && y.who.is_some()) {
                let Some(b) = p.purse.rail.body(id).filter(|_| p.purse.status(id) == Some(Status::Is(State::Settled)))
                else {
                    continue;
                };
                let tx = Tx::read(suite_core::wire::Reader(&b[8..]).bytes().unwrap()).unwrap();
                assert_eq!(
                    y.who,
                    self.made.get(&tx.id()).map(|m| m.2 as u32),
                    "{} thinks it is from somebody else",
                    p.name
                );
            }
        }
        for (i, p) in self.p.iter().enumerate() {
            for (id, y) in p.purse.payments().filter(|(_, y)| y.mine && !y.wish) {
                let Some(j) = y.who else { continue };
                let other = &self.p[j as usize].purse;
                let state = p.purse.status(id).unwrap();
                let Status::Is(s) = state else { panic!("{state:?}") };
                assert!(matches!(s, State::Settled | State::TakenBack { finally: true }), "{} {s:?}", p.name);
                match other.payment(id) {
                    Some(o) => {
                        assert_eq!((o.who, o.amount), (Some(i as u32), y.amount));
                        assert!(
                            other.status(id) == Some(state) || s != State::Settled,
                            "{:?} {state:?}",
                            other.status(id)
                        );
                    }
                    // Whoever has forgotten it has asked, and this phone knows it.
                    None => assert_ne!(s, State::Settled, "{} has forgotten what {} paid", other_name(j), p.name),
                }
            }
        }
    }
}

fn other_name(j: u32) -> &'static str {
    NAMES[j as usize]
}

fn run(from: u64, to: u64, steps: usize) {
    let mut all = Count::default();
    for n in from..to {
        let r = std::panic::catch_unwind(|| {
            let mut s = Storm::new(n);
            (0..steps).for_each(|_| s.step());
            s.calm();
            s.check();
            s.c
        });
        let c = r.unwrap_or_else(|_| panic!("storm number {n}"));
        for (a, b) in [
            (&mut all.paid, c.paid),
            (&mut all.requests, c.requests),
            (&mut all.raised, c.raised),
            (&mut all.back, c.back),
            (&mut all.lost, c.lost),
            (&mut all.old, c.old),
            (&mut all.stops, c.stops),
            (&mut all.changed, c.changed),
            (&mut all.claimed, c.claimed),
        ] {
            *a += b;
        }
    }
    println!("{} storms: {all:?}", to - from);
}

#[test]
fn a_few() {
    run(0, 12, 250);
}

/// STORMS=1000-1400 cargo test --release -p suite-pay --test storm many -- --include-ignored --nocapture
#[test]
#[ignore]
fn many() {
    let s = std::env::var("STORMS").unwrap_or("100-160".into());
    let (a, b) = s.split_once('-').unwrap();
    run(a.parse().unwrap(), b.parse().unwrap(), 400);
}
