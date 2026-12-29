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
use suite_pay::purse::{Asked, Purpose, Purse, Status};
use suite_pay::rail::{Bad, Id, Notes, Rail, State, Want, Why};
use suite_pay::tab::{Entry, Listed, Nr};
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
    lines: usize,
    words: usize,
    settled: usize,
    tabs: usize,
    gone: usize,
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
    /// The newest list at the server, for each of the three.
    listed: [Vec<(u32, Listed)>; 3],
    /// Who had to begin again from words or an old copy.
    hurt: [bool; 3],
    /// Whose line it was, with its number.
    lines: BTreeSet<(usize, usize, Nr)>,
    claims: BTreeSet<Vec<u8>>,
    d: Dice,
    c: Count,
}

impl Storm {
    fn new(n: u64) -> Storm {
        let mut w = World::new();
        let mut p: Vec<Person> = (0..3).map(|i| Person::new(NAMES[i], i, &w)).collect();
        for (i, x) in p.iter_mut().enumerate() {
            x.dice = Dice(n * 31 + i as u64);
            for j in (0..3).filter(|j| *j != i) {
                x.meet(j as u32, j, false);
            }
            let mut r = x.random();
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
            listed: Default::default(),
            hurt: [false; 3],
            lines: BTreeSet::new(),
            claims: BTreeSet::new(),
            d: Dice(n),
            c: Count::default(),
        };
        for i in 0..3 {
            s.p[i].sync(&s.w);
            for j in (0..3).filter(|j| *j != i && !n.is_multiple_of(4)) {
                s.p[i].limit(j as u32, 60_000).unwrap();
            }
            s.flush(i, 0);
        }
        s
    }

    fn remember(&mut self, i: usize) {
        for (id, y) in self.p[i].purse.payments().filter(|(_, y)| y.mine) {
            if let Some(b) = self.p[i].purse.rail.body(id) {
                let mut r = suite_core::wire::Reader(&b[8..]);
                let tx = Tx::read(r.bytes().unwrap()).unwrap();
                self.made.insert(tx.id(), (*id, if let Purpose::Request(r) = y.purpose { Some(r) } else { None }, i));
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
            let mut id = [0; 16];
            self.d.fill(&mut id);
            w.raw(&id);
            w.raw(&[0; 9]);
            w.num(o.value);
            w.bytes(b"");
            w.bytes(&body.0);
            self.c.claimed += 1;
            self.claims.insert(w.0.clone());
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
        if stop == 0 || self.d.chance(30) {
            // Everything that is in it has left the phone.
            self.listed[i] = self.p[i].purse.listed();
        }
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
                let r = self.p[i].heard(j as u32, &b);
                if self.claims.contains(&b) {
                    let no = matches!(r, Err(Why::Bad(Bad::Address | Bad::TooMany)));
                    assert!(no, "a claim that is well made and false: {r:?}");
                }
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
        if self.d.chance(55) {
            for _ in 0..=self.d.below(4) {
                let amount = 600 + self.d.below(9_000) as u64;
                self.do_something_on_the_tab(i, other, amount, rate);
            }
            return;
        }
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

    fn do_something_on_the_tab(&mut self, i: usize, who: u32, amount: u64, rate: u64) {
        let p = &mut self.p[i];
        if p.purse.tab(who).is_none_or(|t| t.limits()[0].is_none()) || self.d.chance(3) {
            let _ = p.limit(who, [30_000, 60_000, 90_000][self.d.below(3)]);
            return;
        }
        let owed = p.purse.owed(who);
        match self.d.below(20) {
            0..=9 => {
                if let Ok(n) = p.line(who, self.d.chance(50), amount) {
                    self.lines.insert((i, who as usize, n));
                    self.c.lines += 1;
                }
            }
            10..=13 => {
                let lines = p.purse.tab(who).and_then(|t| t.lines()).unwrap_or_default();
                if !lines.is_empty() {
                    let l = &lines[self.d.below(lines.len())];
                    self.c.words += usize::from(p.word(who, l.mine, l.id, self.d.chance(40)).is_ok());
                }
            }
            14..=17 => {
                if let Some(o) = owed.filter(|o| *o < 0) {
                    let more = if self.d.chance(10) { 700 } else { 0 };
                    self.c.settled += usize::from(p.settle(who, o.unsigned_abs() + more, rate).is_ok());
                }
            }
            _ => {
                // What they have said, or else what this phone thinks.
                let said = p.purse.next_tab(who).and_then(|t| t.said_before()[1]);
                if let Some(left) = said.or(owed.filter(|_| self.d.chance(15))) {
                    self.c.tabs += usize::from(p.next(who, left).is_ok());
                }
            }
        }
    }

    /// Both have the same rows, and the sum is what an own count of them and of the chain gives.
    fn check_tabs(&mut self, before: &BTreeSet<(usize, usize, u32, Nr)>) {
        for (i, j) in [(0, 1), (0, 2), (1, 2)] {
            let (a, b) = (&self.p[i].purse, &self.p[j].purse);
            let (x, y) = (a.tab(j as u32), b.tab(i as u32));
            let (Some(x), Some(y)) = (x, y) else {
                assert!(x.is_none() && y.is_none(), "only one of them has a tab");
                continue;
            };
            assert_eq!(x.round, y.round);
            let (p, q) = (x.ends(), y.ends());
            assert_eq!(p, [q[1], q[0]], "{} and {} have other rows", NAMES[i], NAMES[j]);
            let ids: Vec<(usize, Nr)> =
                [(i, true), (j, false)].iter().flat_map(|(w, m)| x.entries(*m).map(|e| (*w, *e.0))).collect();
            assert_eq!(ids.len(), ids.iter().collect::<BTreeSet<_>>().len(), "a line is there twice");
            for (w, o, round, id) in before.iter().filter(|l| l.2 == x.round && [(i, j), (j, i)].contains(&(l.0, l.1)))
            {
                assert!(ids.contains(&(*w, *id)), "a line of {} to {} on {round} is gone", NAMES[*w], NAMES[*o]);
            }
            self.c.gone += self
                .lines
                .iter()
                .filter(|l| [(i, j), (j, i)].contains(&(l.0, l.1)) && !before.iter().any(|b| (b.0, b.1, b.3) == **l))
                .count();
            if !x.open() {
                assert!(!y.open() && a.owed(j as u32).is_none() && b.owed(i as u32).is_none());
                continue;
            }
            // Each payment for this tab that is in the chain, once, whoever still knows of it.
            let mut paid: BTreeMap<Id, (bool, i64)> = BTreeMap::new();
            for (mine, v) in [(true, a.paid_for(j as u32, x.round)), (false, b.paid_for(i as u32, x.round))] {
                for (id, y, s) in v.filter(|(_, _, s)| s.arrived()) {
                    assert_eq!(s, State::Settled);
                    let by = y.mine == mine;
                    assert!(paid.insert(*id, (by, y.amount as i64)).is_none_or(|o| o == (by, y.amount as i64)));
                }
            }
            let paid: i64 = paid.values().map(|(by_a, n)| if *by_a { *n } else { -n }).sum();
            assert_eq!(a.owed(j as u32), oracle(x).map(|s| s + paid), "{} and {}", NAMES[i], NAMES[j]);
            assert_eq!(a.owed(j as u32), b.owed(i as u32).map(|s| -s), "{} and {} have other sums", NAMES[i], NAMES[j]);
            for (me, other, now) in [(i, j, a), (j, i, b)] {
                assert!(!now.gave_wrong(other as u32), "an honest phone gives back what isn't ours");
                if let Some((_, l)) = self.listed[me].iter().find(|l| l.0 == other as u32).filter(|_| !self.hurt[other])
                {
                    assert_eq!(now.whole(other as u32, l), [true, true], "{} misses what was in the list", NAMES[me]);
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
                        self.hurt[i] = true;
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
        self.hurt[i] = true;
        self.generation[i] += 1;
        self.copy[i] = None;
        let known = self.d.chance(70).then_some(self.generation[i]);
        let wallet = Wallet::restore(&seed(i), known, Chain::default());
        let (dice, keys) = (self.p[i].dice.clone(), self.p[i].keys.clone());
        let mut n =
            Person { purse: Purse::new(wallet, 200_000), disk: Notes::new(), name: NAMES[i], words: i, dice, keys };
        for j in (0..3).filter(|j| *j != i) {
            n.meet(j as u32, j, true);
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

    /// Every line that some phone has now.
    fn on_phones(&self) -> BTreeSet<(usize, usize, u32, Nr)> {
        let mut out = BTreeSet::new();
        for i in 0..3 {
            for j in (0..3).filter(|j| *j != i) {
                for t in self.p[i].purse.tab(j as u32).into_iter().chain(self.p[i].purse.next_tab(j as u32)) {
                    let lines = |mine| t.entries(mine).filter(|e| matches!(e.1, Entry::Line { .. })).map(|e| *e.0);
                    out.extend(lines(true).map(|n| (i, j, t.round, n)));
                    out.extend(lines(false).map(|n| (j, i, t.round, n)));
                }
            }
        }
        out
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
            assert!(
                p.purse.payments().all(|(_, y)| y.purpose != Purpose::Unclear),
                "an honest phone can show what it was for"
            );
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
            let before = s.on_phones();
            s.calm();
            s.check();
            s.check_tabs(&before);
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
            (&mut all.lines, c.lines),
            (&mut all.words, c.words),
            (&mut all.settled, c.settled),
            (&mut all.tabs, c.tabs),
            (&mut all.gone, c.gone),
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
