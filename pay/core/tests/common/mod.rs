//! A small Bitcoin network in memory, and people with a wallet who use it. The network checks every transaction by itself: the coins have to be there,
//! the sums have to be right, and so do the signatures. Its own coins can be taken by anybody and are only there to give people something.
#![allow(dead_code)]

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Mutex;
use suite_pay::address::{key_of, taproot};
use suite_pay::block::{new_coins, root, Block};
use suite_pay::chain::{Chain, Header};
use suite_pay::filter;
use suite_pay::keys::{signed, Account};
use suite_pay::net::NET;
use suite_pay::purse::{Purse, LIMIT};
use suite_pay::rail::{Id, Notes, Rail, Want, Who, Why};
use suite_pay::tab::{Entry, Nr, Tab};
use suite_pay::tx::{sighash, Hash, In, Out, Point, Tx};
use suite_pay::wallet::Wallet;

pub const WORDS: [&str; 3] = [
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
    "legal winner thank year wave sausage worth useful legal winner thank yellow",
    "letter advice cage absurd amount doctor acoustic avoid letter advice cage above",
];

#[derive(Clone)]
pub struct Dice(pub u64);

impl Dice {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    pub fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }
    pub fn fill(&mut self, b: &mut [u8]) {
        for c in b.chunks_mut(8) {
            let v = self.next().to_be_bytes();
            c.copy_from_slice(&v[..c.len()]);
        }
    }
}

const ANYBODY: [u8; 1] = [0x51];

struct Made {
    block: Block,
    raw: Vec<u8>,
    filter: Vec<u8>,
}

pub struct World {
    made: HashMap<Hash, Made>,
    pub best: Vec<Hash>,
    pub pool: Vec<Tx>,
    pub time: u32,
    salt: u32,
    /// Blocks take only what pays at least this much for 1000 units of size.
    pub floor: u64,
}

impl World {
    pub fn new() -> World {
        let first = Header(NET.start.1);
        let block = Block { header: first, txs: vec![] };
        let made = HashMap::from([(first.id(), Made { block, raw: vec![], filter: vec![0] })]);
        let mut w = World { made, best: vec![first.id()], pool: vec![], time: first.time(), salt: 0, floor: 0 };
        w.mine(16);
        w
    }

    pub fn tip(&self) -> u32 {
        self.best.len() as u32 - 1
    }

    fn blocks(&self) -> impl Iterator<Item = &Block> {
        self.best[1..].iter().map(|h| &self.made[h].block)
    }

    /// Every coin there is in the best chain.
    pub fn coins(&self) -> BTreeMap<Point, Out> {
        let mut c = BTreeMap::new();
        for t in self.blocks().flat_map(|b| &b.txs) {
            t.ins.iter().for_each(|i| _ = c.remove(&i.from));
            let id = t.id();
            c.extend(t.outs.iter().enumerate().map(|(n, o)| (Point { tx: id, n: n as u32 }, o.clone())));
        }
        c
    }

    pub fn block(&self, height: u32) -> Block {
        Block::read(&self.made[&self.best[height as usize]].raw).unwrap()
    }

    pub fn filter(&self, height: u32) -> Vec<u8> {
        self.made[&self.best[height as usize]].filter.clone()
    }

    pub fn in_chain(&self, tx: &Hash) -> Option<u32> {
        (1..self.best.len())
            .find(|h| self.made[&self.best[*h]].block.txs.iter().any(|t| t.id() == *tx))
            .map(|h| h as u32)
    }

    pub fn all_txs(&self) -> Vec<Tx> {
        self.blocks().flat_map(|b| b.txs.clone()).collect()
    }

    fn fee(&self, t: &Tx, coins: &BTreeMap<Point, Out>) -> Option<u64> {
        let find = |p: &Point| {
            let waiting = || self.pool.iter().find(|t| t.id() == p.tx).and_then(|t| t.outs.get(p.n as usize)).cloned();
            coins.get(p).cloned().or_else(waiting)
        };
        let from = t.ins.iter().map(|i| find(&i.from)).collect::<Option<Vec<Out>>>()?;
        for (n, (i, c)) in t.ins.iter().zip(&from).enumerate() {
            if let Some(key) = key_of(&c.script) {
                let good = i.witness.len() == 1 && signed(&key, &sighash(t, &from, n, 0)?, &i.witness[0]);
                assert!(good, "somebody signed something wrong");
            } else if c.script != ANYBODY {
                return None;
            }
        }
        from.iter().map(|o| o.value).sum::<u64>().checked_sub(t.total())
    }

    /// What a node does with a transaction that somebody gives it. True if it is waiting for a block now.
    pub fn relay(&mut self, raw: &[u8]) -> bool {
        let t = Tx::read(raw).expect("a transaction");
        let (id, coins) = (t.id(), self.coins());
        if self.pool.iter().any(|p| p.id() == id) {
            return true;
        }
        let Some(fee) = self.fee(&t, &coins) else { return false };
        if t.lock > self.tip() {
            return false;
        }
        // It takes the place of others with the same coins, and of what depends on them, if it pays more than all of them.
        let mut out: BTreeSet<Hash> = BTreeSet::new();
        loop {
            let hit = |p: &&Tx| {
                !out.contains(&p.id())
                    && p.ins.iter().any(|i| out.contains(&i.from.tx) || t.ins.iter().any(|j| j.from == i.from))
            };
            let Some(p) = self.pool.iter().find(hit) else { break };
            out.insert(p.id());
        }
        if t.ins.iter().any(|i| out.contains(&i.from.tx)) {
            return false;
        }
        let gone: Vec<&Tx> = self.pool.iter().filter(|p| out.contains(&p.id())).collect();
        let paid: u64 = gone.iter().map(|p| self.fee(p, &coins).expect("it was taken")).sum();
        let direct = gone.iter().filter(|p| p.ins.iter().any(|i| t.ins.iter().any(|j| j.from == i.from)));
        let rate = |f: u64, t: &Tx| u128::from(f) * 4_000_000 / u128::from(t.weight());
        let better = direct.clone().all(|p| rate(fee, &t) > rate(self.fee(p, &coins).unwrap_or(0), p));
        if !out.is_empty() && (fee < paid + t.weight().div_ceil(4) || !better) {
            return false;
        }
        self.pool.retain(|p| !out.contains(&p.id()));
        self.pool.push(t);
        true
    }

    /// Whether it gets into a block at what is asked now, alone or because of what depends on it.
    fn pays(&self, t: &Tx, coins: &BTreeMap<Point, Out>) -> bool {
        let id = t.id();
        let one = |t: &Tx| (self.fee(t, coins).unwrap_or(0), t.weight());
        let (f, w) = one(t);
        let enough = |f: u64, w: u64| u128::from(f) * 4000 >= u128::from(self.floor) * u128::from(w);
        let with = |c: &&Tx| c.ins.iter().any(|i| i.from.tx == id);
        enough(f, w)
            || self.pool.iter().filter(with).any(|c| {
                let (g, x) = one(c);
                enough(f + g, w + x) || self.pays(c, coins) && enough(g, x) && enough(f + g, w + x)
            })
    }

    pub fn mine(&mut self, n: u32) {
        for _ in 0..n {
            let coins = self.coins();
            let mut have: BTreeSet<Point> = coins.keys().copied().collect();
            let (mut txs, mut fees, mut spent) = (vec![], 0, vec![]);
            for t in self.pool.clone() {
                if !t.ins.iter().all(|i| have.contains(&i.from)) || !self.pays(&t, &coins) {
                    continue;
                }
                fees += self.fee(&t, &coins).expect("it was taken");
                for i in &t.ins {
                    have.remove(&i.from);
                    let made = |x: &&Tx| x.id() == i.from.tx;
                    let own = || txs.iter().find(made).map(|x: &Tx| x.outs[i.from.n as usize].script.clone());
                    spent.push(coins.get(&i.from).map(|o| o.script.clone()).or_else(own).unwrap());
                }
                let id = t.id();
                have.extend((0..t.outs.len() as u32).map(|n| Point { tx: id, n }));
                txs.push(t);
            }
            let height = self.tip() + 1;
            self.salt += 1;
            let script = [&[4], &height.to_le_bytes()[..], &[4], &self.salt.to_le_bytes()].concat();
            let first =
                In { from: Point { tx: [0; 32], n: u32::MAX }, script, sequence: u32::MAX, witness: vec![vec![0; 32]] };
            let outs = vec![Out { value: new_coins(height) + fees, script: ANYBODY.to_vec() }];
            txs.insert(0, Tx { version: 2, ins: vec![first], outs, lock: 0 });
            self.time += 600;
            let mut h = [0; 80];
            h[0] = 4;
            h[4..36].copy_from_slice(self.best.last().unwrap());
            h[36..68].copy_from_slice(&root(&txs));
            h[68..72].copy_from_slice(&self.time.to_le_bytes());
            h[72..76].copy_from_slice(&NET.easiest.to_le_bytes());
            // Half of all numbers are enough on this chain.
            while Header(h).id()[31] >= 0x7f {
                h[76] += 1;
            }
            let block = Block { header: Header(h), txs };
            let id = block.header.id();
            self.pool.retain(|t| !block.txs.iter().any(|b| b.id() == t.id()));
            let (raw, filter) = (block.write(), filter::make(&block, &spent));
            self.made.insert(id, Made { block, raw, filter });
            self.best.push(id);
            // What can't be any more goes.
            let coins = self.coins();
            while let Some(n) = self.pool.iter().position(|t| self.fee(t, &coins).is_none()) {
                self.pool.remove(n);
            }
        }
    }

    /// The last blocks are gone, and what was in them waits again, unless `lose` says that it is lost.
    pub fn reorganize(&mut self, back: u32, lose: impl Fn(&Tx) -> bool) {
        let back = back.min(self.tip() - 1);
        let gone = self.best.split_off(self.best.len() - back as usize);
        let mut again: Vec<Tx> =
            gone.iter().flat_map(|h| self.made[h].block.txs[1..].to_vec()).filter(|t| !lose(t)).collect();
        again.append(&mut self.pool);
        let coins = self.coins();
        // In the order in which they can be, since some need others.
        loop {
            let left = again.len();
            let mut later = vec![];
            for t in again {
                if self.fee(&t, &coins).is_some() {
                    self.pool.push(t);
                } else {
                    later.push(t);
                }
            }
            if later.len() == left {
                break;
            }
            again = later;
        }
        self.mine(back + 1);
    }

    /// Gives somebody a coin from nowhere.
    pub fn fund(&mut self, key: &[u8; 32], value: u64) -> Hash {
        let waiting: BTreeSet<Point> = self.pool.iter().flat_map(|t| t.ins.iter().map(|i| i.from)).collect();
        let free = |(p, o): &(&Point, &Out)| o.script == ANYBODY && o.value > value + 10_000 && !waiting.contains(p);
        let (from, o) = self.coins().iter().find(free).map(|(p, o)| (*p, o.clone())).expect("the network is rich");
        let rest = Out { value: o.value - value - 10_000, script: o.script };
        let outs = vec![Out { value, script: taproot(key) }, rest];
        let t = Tx {
            version: 2,
            ins: vec![In { from, script: vec![], sequence: u32::MAX, witness: vec![] }],
            outs,
            lock: 0,
        };
        assert!(self.relay(&t.write()));
        t.id()
    }

    fn after(&self, locator: &[Hash]) -> Vec<[u8; 80]> {
        let common = locator.iter().find_map(|l| self.best.iter().position(|b| b == l)).unwrap();
        self.best[common + 1..].iter().map(|h| self.made[h].block.header.0).collect()
    }
}

pub struct Person {
    pub name: &'static str,
    pub words: usize,
    pub purse: Purse<Wallet>,
    pub disk: Notes,
    pub dice: Dice,
    /// All keys that belong to these words, to know the truth.
    pub keys: BTreeSet<[u8; 32]>,
}

pub fn seed(words: usize) -> [u8; 64] {
    suite_core::keys::seed(WORDS[words]).unwrap()
}

/// The keys of an account, by the words and the generation.
type Keys = BTreeMap<(usize, u32), Vec<[u8; 32]>>;

/// Every key that so many phones with these words could use here. It takes a while, so it is done once.
fn keys_of(words: usize, accounts: u32) -> BTreeSet<[u8; 32]> {
    static DONE: Mutex<Keys> = Mutex::new(BTreeMap::new());
    let one = |g: u32| {
        let mut done = DONE.lock().unwrap_or_else(|e| e.into_inner());
        let new = || {
            let a = Account::new(&seed(words), g);
            (0..300).flat_map(|i| [a.address(false, i), a.address(true, i)]).collect()
        };
        done.entry((words, g)).or_insert_with(new).clone()
    };
    (0..accounts).flat_map(one).collect()
}

pub fn chain_of(w: &World) -> Chain {
    let mut c = Chain::default();
    for h in &w.best[1..] {
        c.add(w.made[h].block.header, u64::MAX / 2).unwrap();
    }
    c
}

impl Person {
    pub fn new(name: &'static str, words: usize, w: &World) -> Person {
        let wallet = Wallet::new(Account::new(&seed(words), 0), chain_of(w));
        Person::with(name, words, wallet, 4)
    }

    pub fn with(name: &'static str, words: usize, wallet: Wallet, accounts: u32) -> Person {
        let keys = keys_of(words, accounts);
        let mut p = Person {
            name,
            words,
            purse: Purse::new(wallet, LIMIT),
            disk: Notes::new(),
            // Another phone has other random numbers, also with the same words.
            dice: Dice(77 + words as u64 + 1000 * u64::from(accounts)),
            keys,
        };
        p.write();
        p
    }

    pub fn write(&mut self) {
        let c = self.purse.changes();
        for (k, v) in &c {
            match v {
                Some(v) => _ = self.disk.insert(k.clone(), v.clone()),
                None => _ = self.disk.remove(k),
            }
        }
        self.purse.are_written(&c);
    }

    /// The program stops, and starts again with what is on the disk.
    pub fn restart(&mut self) {
        self.purse = Purse::open(&self.disk).expect("the notes are whole");
    }

    pub fn random(&mut self) -> impl FnMut(&mut [u8]) {
        let mut d = Dice(self.dice.next());
        move |b: &mut [u8]| d.fill(b)
    }

    pub fn sync(&mut self, w: &World) {
        self.sync_with(w, true)
    }

    pub fn sync_with(&mut self, w: &World, all: bool) {
        self.purse.rail.headers(&w.after(&self.purse.rail.asks(all).headers), w.time.into()).unwrap();
        self.purse.rail.no_more_headers();
        self.look(w, all);
        let mut r = self.random();
        self.purse.tend(&mut r);
    }

    fn look(&mut self, w: &World, all: bool) {
        loop {
            let asks = self.purse.rail.asks(all);
            if let Some(b) = asks.block {
                assert!(self.purse.rail.block(&w.made[&b].raw));
            } else if let Some((from, to)) = asks.filters {
                for h in from..=to {
                    let f = self.purse.rail.chain.at(h).map(|b| &w.made[&b].filter).unwrap();
                    if !self.purse.rail.filters(h, &[f]) {
                        break;
                    }
                }
            } else {
                break;
            }
        }
        for b in self.purse.rail.asks(all).fees {
            self.purse.rail.block(&w.made[&b].raw);
        }
    }

    /// What is on the chain for these words, whatever the program says.
    pub fn truth(&self, w: &World) -> u64 {
        let mine = |o: &Out| key_of(&o.script).is_some_and(|k| self.keys.contains(&k));
        w.coins().values().filter(|o| mine(o)).map(|o| o.value).sum()
    }

    pub fn have(&self) -> u64 {
        self.purse.rail.balance().have
    }

    pub fn heard(&mut self, who: Who, b: &[u8]) -> Result<(), Why> {
        let mut r = self.random();
        self.purse.heard(who, b, 1000, &mut r)
    }

    pub fn ask(&mut self, who: Who, amount: u64, note: &str) -> Id {
        let mut r = self.random();
        self.purse.ask(who, amount, note, 1000, &mut r).unwrap()
    }

    pub fn act(&mut self, want: Want, rate: u64, pays: Option<Id>) -> Result<Id, Why> {
        let q = self.purse.quote(&want, Some(rate))?;
        let mut r = self.random();
        self.purse.act(&want, &q, pays, "", true, 1000, &mut r)
    }

    pub fn pay(&mut self, who: Who, amount: u64) -> Result<Id, Why> {
        self.act(Want::Pay { who, amount }, 2_000, None)
    }

    /// Gets to know somebody by their words, which here stand for what stays the same for a person.
    pub fn meet(&mut self, who: Who, words: usize, again: bool) {
        let mut r = self.random();
        self.purse.contact(who, again, &mut r);
        self.purse.person(who, [words as u8 + 1; 32]);
    }

    pub fn limit(&mut self, who: Who, most: u64) -> Result<(), Why> {
        let mut r = self.random();
        self.purse.tab_limit(who, most, &mut r)
    }

    pub fn line(&mut self, who: Who, to_me: bool, amount: u64) -> Result<Nr, Why> {
        let mut r = self.random();
        self.purse.tab_line(who, to_me, amount, "Lunch", 1000, &mut r)
    }

    pub fn word(&mut self, who: Who, mine: bool, line: Nr, yes: bool) -> Result<(), Why> {
        let mut r = self.random();
        self.purse.tab_word(who, mine, line, yes, &mut r)
    }

    pub fn settle(&mut self, who: Who, amount: u64, rate: u64) -> Result<Id, Why> {
        let q = self.purse.quote(&Want::Pay { who, amount }, Some(rate))?;
        let seen = self.purse.tab(who).ok_or(Why::Unknown)?.ends()[1].0;
        let mut r = self.random();
        self.purse.settle(who, amount, seen, &q, true, 1000, &mut r)
    }

    pub fn next(&mut self, who: Who, left: i64) -> Result<(), Why> {
        let mut r = self.random();
        self.purse.tab_next(who, None, left, 50_000, &mut r)
    }

    /// Writes its notes and gives the network what it has for it.
    pub fn send(&mut self, w: &mut World) {
        self.write();
        for (_, t) in self.purse.sends() {
            w.relay(&t);
        }
    }
}

/// Two people who know each other as number 1, each on their own phone.
pub struct Two {
    pub w: World,
    pub a: Person,
    pub b: Person,
}

impl Two {
    pub fn new() -> Two {
        let w = World::new();
        let (mut a, mut b) = (Person::new("Ana", 0, &w), Person::new("Ben", 1, &w));
        for p in [&mut a, &mut b] {
            p.meet(1, 1 - p.words, false);
            let mut r = p.random();
            p.purse.tend(&mut r);
        }
        let mut t = Two { w, a, b };
        t.talk();
        t
    }

    /// Two people with a coin of this size each.
    pub fn rich(value: u64) -> Two {
        let mut t = Two::new();
        // The first address for the other one is as good as any to get the first coin at. Another number is used, so it stays free.
        for (n, p) in [&t.a, &t.b].into_iter().enumerate() {
            let k = Account::new(&seed(n), 0).address(false, 15);
            assert!(p.keys.contains(&k));
            t.w.fund(&k, value);
        }
        t.w.mine(3);
        t.sync();
        t.talk();
        t
    }

    /// Carries what they say to each other until nobody has anything to say.
    pub fn talk(&mut self) {
        loop {
            self.a.write();
            self.b.write();
            let (x, y) = (self.a.purse.out(), self.b.purse.out());
            if x.is_empty() && y.is_empty() {
                break;
            }
            for (n, who, r) in x {
                assert_eq!(who, 1);
                let _ = self.b.heard(1, &r);
                self.a.purse.handed(n);
            }
            for (n, _, r) in y {
                let _ = self.a.heard(1, &r);
                self.b.purse.handed(n);
            }
        }
        self.a.send(&mut self.w);
        self.b.send(&mut self.w);
    }

    pub fn sync(&mut self) {
        self.a.sync(&self.w);
        self.b.sync(&self.w);
    }

    /// Blocks come, and both hear of them and speak about them.
    pub fn mine(&mut self, n: u32) {
        for _ in 0..n {
            self.w.mine(1);
            self.sync();
            self.talk();
        }
    }

    /// Both show exactly what is there.
    pub fn check(&self) {
        for p in [&self.a, &self.b] {
            let b = p.purse.rail.balance();
            let waiting: bool = self
                .w
                .pool
                .iter()
                .any(|t| t.outs.iter().any(|o| key_of(&o.script).is_some_and(|k| p.keys.contains(&k))));
            if !waiting {
                assert_eq!(b.have, p.truth(&self.w), "{}", p.name);
                assert_eq!(b.coming, 0, "{}", p.name);
            }
        }
    }
}

/// What the lines come to, worked out another way than the program does it: every entry of both is looked at for each line.
pub fn oracle(t: &Tab) -> Option<i64> {
    let rows = [true, false].map(|m| t.entries(m).map(|(id, e)| (*id, e.clone())).collect::<Vec<_>>());
    let mut sum = 0;
    let befores = |s: usize| -> Vec<i64> {
        let own = |e: &(Nr, Entry)| match e.1 {
            Entry::Before { to_me, amount } => Some(if to_me == (s == 0) { amount as i64 } else { -(amount as i64) }),
            _ => None,
        };
        rows[s].iter().filter_map(own).collect()
    };
    let (a, b) = (befores(0), befores(1));
    if t.round > 0 {
        // In the storms nobody changes their mind after both have agreed.
        sum += *a.iter().find(|x| b.contains(x))?;
    }
    for side in 0..2 {
        'line: for (n, (id, e)) in rows[side].iter().enumerate() {
            let Entry::Line { to_me, amount, .. } = e else { continue };
            for (by, words) in rows.iter().enumerate() {
                let mut says = true;
                for (k, (_, w)) in words.iter().enumerate() {
                    let bound = |x: &(usize, &(Nr, Entry))| match x.1 .1 {
                        Entry::Through(m) => {
                            if by == side {
                                x.0 > n
                            } else {
                                m as usize > n
                            }
                        }
                        _ => false,
                    };
                    if let Entry::Word { mine, line, yes } = w {
                        if *mine == (by == side) && line == id && !words.iter().enumerate().take(k).any(|x| bound(&x)) {
                            says = *yes;
                        }
                    }
                }
                if !says {
                    continue 'line;
                }
            }
            sum += if *to_me == (side == 0) { *amount as i64 } else { -(*amount as i64) };
        }
    }
    Some(sum)
}
