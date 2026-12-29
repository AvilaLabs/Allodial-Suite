//! The coins of one person on the Bitcoin chain, and the payments that move them.
//!
//! What is kept are facts: which transactions this phone knows, and in which blocks they were seen. Everything that is shown, such as the balance
//! or how far a payment is, is worked out from them and from the best chain each time. So a chain that changes needs no repair, and
//! nothing can stay marked as paid that isn't.

use crate::address::{key_of, taproot};
use crate::block::{Block, Proof, Shown};
use crate::chain::{Bad as BadHeader, Chain, Header, Trail};
use crate::choose::{choose, cost, Choice, Coin, Need, CHEAP, COIN, COINS_MOST, DUST, OUT};
use crate::keys::{is_key, same, signed, Account, Mark, Place, Random};
use crate::note::{note, Note};
use crate::rail::{Bad, Balance, Cost, Id, Level, Notes, Rail, State, Want, Who, Why};
use crate::tx::{sighash, Hash, In, Out, Point, Tx};
use crate::{filter, keys};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use suite_core::crypto::{th, Key};
use suite_core::wire::{Reader, Writer};

/// So many blocks deep a payment counts as settled.
pub const SETTLED: u32 = 3;
/// After so many blocks without it, a payment is called stuck.
pub const STUCK: u32 = 6;
/// Addresses to receive and for change that are never used further ahead than this, so that the words find them.
pub const AHEAD: [u32; 2] = [500, 100];
/// So many accounts after the last one in use are looked through when only the words are left.
pub const ACCOUNTS: u32 = 10;
/// The keys of so many accounts are made at the beginning of such a search, and those that turn out not to be needed are forgotten.
const ACCOUNTS_MOST: u32 = 100;
/// How many addresses a contact has in hand, and how many may be out there without a payment in a block.
const IN_HAND: usize = 4;
/// How many addresses lie together in the notes. Only the last of these pieces is written again when there are more.
const PIECE: usize = 64;
/// What the mark on an address is made with.
const GIVEN: &str = "allodial-suite/v0/pay/given";
const OPEN_MOST: usize = 12;
/// How many payments of one contact may be waiting, and how often one may be replaced.
const WAITING_MOST: usize = 40;
const VERSIONS_MOST: usize = 30;
/// The largest transaction that is taken from a contact, in bytes.
const TX_MOST: usize = 20_000;
/// What goes into one record.
const TELL_MOST: usize = 30_000;
/// The least that the network passes on, for 1000 units of size, and what we never go below or above ourselves.
const RELAY: u64 = 100;
pub const RATE_LEAST: u64 = 1_000;
pub const RATE_MOST: u64 = 1_000_000;
/// A transaction may be locked to a block that the other phone knows already and this one doesn't.
/// About a day, in blocks.
const DAY: u32 = 144;
const LATE: u32 = 12;

#[derive(Clone, PartialEq, Eq, Debug)]
struct Seen {
    height: u32,
    block: Hash,
    proof: Option<Proof>,
}

/// A transaction that has to do with us.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Known {
    tx: Tx,
    /// The coins it spends. Empty if nobody told us, as with one that was found in the chain.
    coins: Vec<Out>,
    seen: Vec<Seen>,
    /// All its coins are ours, so nobody else can take it back.
    ours: bool,
    /// The contacts who know that what comes back from it, or comes to us, is ours.
    known_by: BTreeSet<Who>,
    /// For each coin the block it was shown to be in.
    proven: Vec<Option<Hash>>,
    /// The one that was signed to take its place.
    replaced: Option<Hash>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Sent,
    Came,
    /// To our own account, or out to a place without a contact.
    Moved,
    /// Pulls a payment along that came.
    Pull(Id),
    /// Takes the place of a payment.
    Back(Id),
}

/// A payment, with all the transactions that were made for it. At most one of them can be in the chain.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Part {
    who: Option<Who>,
    kind: Kind,
    amount: u64,
    script: Vec<u8>,
    /// What the one who is paid gave out together with the address.
    mark: Mark,
    txs: Vec<Hash>,
    since: u32,
    back: bool,
    /// The block that the other side was told about, and the transaction whose coins were shown.
    told: Option<Hash>,
    shown: Option<Hash>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
struct Theirs {
    who: Who,
    mark: Mark,
    order: u64,
    used: bool,
}

/// What a payment would cost.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Quote {
    pub want: Want,
    amount: u64,
    pub rate: u64,
    choice: Choice,
    to: Option<Out>,
    /// The transaction whose place it takes, and what that one paid.
    over: Option<(Hash, u64)>,
    /// The payment that gets another version. Without one it is new.
    part: Option<Id>,
    kind: Kind,
    who: Option<Who>,
}

impl Quote {
    pub fn change(&self) -> u64 {
        self.choice.change.unwrap_or(0)
    }

    pub fn coins(&self) -> usize {
        self.choice.coins.len()
    }

    /// If fees get as high as we expect, a coin like this could cost more to spend than it holds.
    pub fn small(&self) -> bool {
        self.to.is_some() && self.amount < cost(COIN, crate::choose::LATER)
    }
}

impl Cost for Quote {
    fn amount(&self) -> u64 {
        self.amount
    }
    fn fee(&self) -> u64 {
        self.choice.fee
    }
    fn more(&self) -> u64 {
        self.choice.fee - self.over.map_or(0, |o| o.1)
    }
}

/// What the phone would like to have from Bitcoin's network.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Asks {
    /// Some of our blocks, to get the headers after them.
    pub headers: Vec<Hash>,
    /// Filters from one height to another.
    pub filters: Option<(u32, u32)>,
    /// A block in which there may be something of ours.
    pub block: Option<Hash>,
    /// The newest blocks, to see what is paid now.
    pub fees: Vec<Hash>,
}

pub struct Wallet {
    /// The oldest first.
    accounts: Vec<Account>,
    /// What the accounts after these make marks with, if only the words were left and an earlier phone may have used one.
    later: Vec<Key>,
    /// The generation that is used now. None while the chain is searched for the money of some words.
    now: Option<u32>,
    /// For each generation the next number to give out and the next for change.
    next: BTreeMap<u32, [u32; 2]>,
    /// One more than the last that was paid.
    paid: BTreeMap<u32, [u32; 2]>,
    restoring: bool,
    given: BTreeMap<[u8; 32], Who>,
    theirs: BTreeMap<[u8; 32], Theirs>,
    order: u64,
    txs: BTreeMap<Hash, Known>,
    parts: BTreeMap<Id, Part>,
    /// Who spent a coin of a payment that waits, in which block.
    rivals: BTreeMap<Point, Vec<(Hash, u32, Hash)>>,
    /// What a contact told about blocks that this phone doesn't know yet.
    early: Vec<(Who, Id, Vec<u8>)>,
    rates: BTreeMap<Hash, u64>,
    trail: Trail,
    /// Addresses that may have been given to somebody before older notes were put back, from one number to another.
    forgotten: (u32, u32),
    /// An address for coins from outside of any conversation. It stays the same until somebody has paid it.
    outside: Option<[u8; 32]>,
    /// Up to this height every block is looked at, since what this phone has forgotten can still get into one.
    wary: u32,
    strange: bool,
    found: Vec<(Option<Who>, Id, u64)>,
    pub chain: Chain,
    /// The addresses of each account, for receiving and for change, by their numbers. They are kept in the notes, since working them out takes long.
    known: BTreeMap<(u32, bool), Vec<[u8; 32]>>,
    /// The same the other way round.
    mine: HashMap<[u8; 32], Place>,
    /// A block that is needed before the search goes on.
    need: Option<Hash>,
    /// Peers had no further headers since the program started or since the notes were found to be old.
    newest: bool,
}

note!(Point { tx, n });
note!(Out { value, script });
note!(Part { who, kind, amount, script, mark, txs, since, back, told, shown });
note!(Theirs { who, mark, order, used });
note!(Seen { height, block, proof });
note!(Known { tx, coins, seen, ours, known_by, proven, replaced });

impl Note for Tx {
    fn put(&self, w: &mut Writer) {
        w.bytes(&self.write());
    }
    fn get(r: &mut Reader) -> Option<Tx> {
        Tx::read(r.bytes()?)
    }
}

impl Note for Proof {
    fn put(&self, w: &mut Writer) {
        self.write(&mut w.0);
    }
    fn get(r: &mut Reader) -> Option<Proof> {
        Proof::read(r)
    }
}

impl Note for Trail {
    fn put(&self, w: &mut Writer) {
        self.write(w);
    }
    fn get(r: &mut Reader) -> Option<Trail> {
        Trail::read(r)
    }
}

impl Note for Kind {
    fn put(&self, w: &mut Writer) {
        match self {
            Kind::Sent => w.byte(1),
            Kind::Came => w.byte(2),
            Kind::Moved => w.byte(3),
            Kind::Pull(id) => (4u8, *id).put(w),
            Kind::Back(id) => (5u8, *id).put(w),
        }
    }
    fn get(r: &mut Reader) -> Option<Kind> {
        Some(match r.byte()? {
            1 => Kind::Sent,
            2 => Kind::Came,
            3 => Kind::Moved,
            4 => Kind::Pull(r.array()?),
            5 => Kind::Back(r.array()?),
            _ => return None,
        })
    }
}

/// The id of a payment that nobody told us about.
pub fn found_id(tx: &Hash, n: u32) -> Id {
    th("allodial-suite/v0/pay/found", &[tx, &n.to_be_bytes()])[..16].try_into().expect("half")
}

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub(crate) fn write_body(tx: &Tx, coins: &[Out], mark: &Mark) -> Vec<u8> {
    let mut w = Writer::default();
    w.raw(mark);
    w.bytes(&tx.write());
    for c in coins {
        w.num(c.value);
        w.raw(&key_of(&c.script).expect("ours are all taproot"));
    }
    w.0
}

fn read_body(b: &[u8]) -> Option<(Tx, Vec<Out>, Mark)> {
    let mut r = Reader(b);
    let mark = r.array()?;
    let tx = Tx::read(r.bytes().filter(|b| b.len() <= TX_MOST)?)?;
    let coin = |_: &In| Some(Out { value: r.num()?, script: taproot(&r.array()?) });
    let coins = tx.ins.iter().map(coin).collect::<Option<Vec<_>>>()?;
    r.is_empty().then_some((tx, coins, mark))
}

/// Whether this could go into the next block, if its coins are what they are said to be. Our own payments go through this as well as those of others.
/// Gives the fee.
fn sound(tx: &Tx, coins: &[Out]) -> Result<u64, Bad> {
    let simple = |i: &In| i.script.is_empty() && i.witness.len() == 1 && i.witness[0].len() == 64;
    if tx.version != 2
        || tx.ins.len() > COINS_MOST
        || tx.outs.len() > 10
        || coins.len() != tx.ins.len()
        || !tx.ins.iter().all(simple)
    {
        return Err(Bad::Form);
    }
    // Neither the whole of it nor one of its coins may have to wait for something. A lock to a block that has passed would do no harm, but a phone
    // that was off can't know whether it has. So there are no locks at all.
    if tx.lock != 0 || tx.ins.iter().any(|i| i.sequence >> 31 == 0) {
        return Err(Bad::Later);
    }
    for (n, (i, c)) in tx.ins.iter().zip(coins).enumerate() {
        let hash = sighash(tx, coins, n, 0).ok_or(Bad::Form)?;
        let key = key_of(&c.script).ok_or(Bad::Form)?;
        if !signed(&key, &hash, &i.witness[0]) {
            return Err(Bad::Signature);
        }
    }
    let sum = coins.iter().try_fold(0u64, |a, c| a.checked_add(c.value)).filter(|s| *s <= crate::net::ALL_COINS);
    let fee = sum.and_then(|s| s.checked_sub(tx.total())).ok_or(Bad::Amount)?;
    if fee < cost(tx.weight(), RELAY) {
        return Err(Bad::Fee);
    }
    Ok(fee)
}

impl Known {
    fn fee(&self) -> u64 {
        self.coins.iter().map(|c| c.value).sum::<u64>().saturating_sub(self.tx.total())
    }

    fn new(tx: Tx, coins: Vec<Out>, ours: bool, known_by: BTreeSet<Who>) -> Known {
        Known { proven: vec![None; tx.ins.len()], tx, coins, seen: vec![], ours, known_by, replaced: None }
    }
}

/// How things are in the best chain as it is now.
struct View<'a> {
    w: &'a Wallet,
    depth: HashMap<Hash, u32>,
    /// Who has spent a coin in a block, and how deep that is.
    spent: HashMap<Point, (Hash, u32)>,
}

impl View<'_> {
    /// How many blocks deep, or 0.
    fn depth(&self, tx: &Hash) -> u32 {
        self.depth.get(tx).copied().unwrap_or(0)
    }

    /// It can never be in this chain, because a block that is so deep spends a coin of it in another way.
    fn dead(&self, tx: &Hash) -> Option<u32> {
        let k = self.w.txs.get(tx)?;
        if self.depth(tx) > 0 {
            return None;
        }
        let one = |i: &In| match self.spent.get(&i.from) {
            Some((by, d)) if by != tx => Some(*d),
            _ => self.dead(&i.from.tx),
        };
        k.tx.ins.iter().filter_map(one).max()
    }

    /// It is in a block, or it is the one that we expect to get there.
    fn live(&self, tx: &Hash) -> bool {
        let Some(k) = self.w.txs.get(tx) else { return false };
        let before = |i: &In| !self.w.txs.contains_key(&i.from.tx) || self.live(&i.from.tx);
        self.depth(tx) > 0
            || self.dead(tx).is_none()
                && k.replaced.is_none_or(|r| self.dead(&r).is_some())
                && k.tx.ins.iter().all(before)
    }

    /// Nobody but us could keep it out of a block.
    fn trusted(&self, tx: &Hash) -> bool {
        self.depth(tx) > 0
            || self.w.txs.get(tx).is_some_and(|k| k.ours && k.tx.ins.iter().all(|i| self.trusted(&i.from.tx)))
    }

    /// The coins that a transaction which waits has taken already.
    fn taken(&self) -> BTreeSet<Point> {
        let waits = |(id, _): &(&Hash, &Known)| self.depth(id) == 0 && self.live(id);
        self.w.txs.iter().filter(waits).flat_map(|(_, k)| k.tx.ins.iter().map(|i| i.from)).collect()
    }

    /// All coins of ours that nothing has spent: the coin, whose key it has, and whether it is really there.
    fn coins(&self) -> Vec<(Coin, Place, bool)> {
        let (taken, mut out) = (self.taken(), vec![]);
        for (id, k) in self.w.txs.iter().filter(|(id, _)| self.live(id)) {
            let depth = self.depth(id);
            if k.tx.is_coinbase() && depth < 100 {
                continue;
            }
            for (n, o) in k.tx.outs.iter().enumerate() {
                let at = Point { tx: *id, n: n as u32 };
                let Some(place) = key_of(&o.script).and_then(|key| self.w.mine.get(&key)) else { continue };
                if taken.contains(&at) || self.spent.contains_key(&at) {
                    continue;
                }
                let coin = Coin {
                    at,
                    value: o.value,
                    fresh: depth == 0,
                    old: Some(place.generation) != self.w.now,
                    known_by: k.known_by.clone(),
                };
                out.push((coin, *place, depth > 0 || self.trusted(id)));
            }
        }
        out
    }

    /// Those that a payment may use. The change of one that has replaced another isn't used before it is in a block, since the other could still
    /// get there first.
    fn usable(&self) -> Vec<Coin> {
        let replaced: BTreeSet<Hash> = self.w.txs.values().filter_map(|k| k.replaced).collect();
        let free = |(c, _, sure): &(Coin, Place, bool)| *sure && !(c.fresh && replaced.contains(&c.at.tx));
        self.coins().into_iter().filter(free).map(|c| c.0).collect()
    }

    /// Weight and fee of what waits before a transaction with these coins.
    fn carry(&self, coins: &[Point]) -> (u64, u64) {
        let (mut all, mut todo) = (BTreeSet::new(), coins.iter().map(|c| c.tx).collect::<Vec<_>>());
        while let Some(t) = todo.pop() {
            if let Some(k) = self.w.txs.get(&t).filter(|_| self.depth(&t) == 0) {
                if all.insert(t) {
                    todo.extend(k.tx.ins.iter().map(|i| i.from.tx));
                }
            }
        }
        all.iter().fold((0, 0), |a, t| {
            let k = &self.w.txs[t];
            (a.0 + k.tx.weight(), a.1 + k.fee())
        })
    }

    fn state(&self, p: &Part) -> State {
        let tip = self.w.chain.tip();
        match p.txs.iter().map(|t| self.depth(t)).max().unwrap_or(0) {
            0 => {}
            d if d < SETTLED => return State::InBlock(d),
            _ => return State::Settled,
        }
        let dead: Vec<Option<u32>> = p.txs.iter().map(|t| self.dead(t)).collect();
        if dead.iter().all(Option::is_some) {
            return State::TakenBack { finally: dead.iter().flatten().all(|d| *d >= SETTLED) };
        }
        if p.back {
            return State::TakingBack;
        }
        let k = &self.w.txs[p.txs.last().expect("never empty")];
        let known = |b: &Option<Hash>| b.is_some_and(|b| self.w.chain.height(&b).is_some());
        State::OnItsWay { checked: k.ours || k.proven.iter().all(known), stuck: tip >= p.since.saturating_add(STUCK) }
    }
}

impl Wallet {
    /// A new wallet for a new account. The chain has to be known up to now, since only what comes from here on is looked at.
    pub fn new(account: Account, chain: Chain) -> Wallet {
        let mut trail = Trail::default();
        trail.go(chain.tip(), chain.at(chain.tip()).expect("its own tip"), &chain);
        let now = Some(account.generation);
        Wallet::make_up(vec![account], now, false, trail, chain)
    }

    /// Brings the money back that was in the accounts before. The whole chain from the beginning of `chain` is looked through. With `now` it is
    /// said which generation this phone has. Without it there is nothing but the words, and it takes the one after the last that it finds.
    pub fn restore(seed: &[u8; 64], now: Option<u32>, chain: Chain) -> Wallet {
        let accounts = (0..=now.unwrap_or(ACCOUNTS_MOST)).map(|g| Account::new(seed, g)).collect();
        Wallet::make_up(accounts, now, true, Trail::default(), chain)
    }

    fn make_up(accounts: Vec<Account>, now: Option<u32>, restoring: bool, trail: Trail, chain: Chain) -> Wallet {
        let mut w = Wallet {
            accounts,
            later: vec![],
            now,
            next: BTreeMap::new(),
            paid: BTreeMap::new(),
            restoring,
            given: BTreeMap::new(),
            theirs: BTreeMap::new(),
            order: 0,
            txs: BTreeMap::new(),
            parts: BTreeMap::new(),
            rivals: BTreeMap::new(),
            early: vec![],
            rates: BTreeMap::new(),
            trail,
            forgotten: (0, 0),
            outside: None,
            wary: 0,
            strange: false,
            found: vec![],
            chain,
            mine: HashMap::new(),
            known: BTreeMap::new(),
            need: None,
            newest: false,
        };
        w.spread();
        w
    }

    /// Whether the search through the chain is still going on.
    pub fn restoring(&self) -> bool {
        self.restoring
    }

    pub fn generation(&self) -> Option<u32> {
        self.now
    }

    fn view(&self) -> View<'_> {
        let mut v = View { w: self, depth: HashMap::new(), spent: HashMap::new() };
        let tip = self.chain.tip();
        for (id, k) in &self.txs {
            let deep = k.seen.iter().find(|s| self.chain.at(s.height) == Some(s.block)).map(|s| tip - s.height + 1);
            if let Some(d) = deep {
                v.depth.insert(*id, d);
                v.spent.extend(k.tx.ins.iter().map(|i| (i.from, (*id, d))));
            }
        }
        for (at, by) in &self.rivals {
            if let Some((tx, h, _)) = by.iter().find(|(_, h, b)| self.chain.at(*h) == Some(*b)) {
                v.spent.entry(*at).or_insert((*tx, tip - h + 1));
            }
        }
        v
    }

    fn numbers(all: &mut BTreeMap<u32, [u32; 2]>, generation: u32) -> &mut [u32; 2] {
        all.entry(generation).or_default()
    }

    /// Works out the keys that the wallet looks for: those in use and some more. True if there are new ones.
    fn spread(&mut self) -> bool {
        let before = self.mine.len();
        // While only the words are known, the accounts come up one after another.
        let last = self.paid.iter().filter(|(_, p)| **p != [0, 0]).map(|(g, _)| *g + 1).max().unwrap_or(0);
        let most = self.now.unwrap_or(0).max(last + ACCOUNTS - 1);
        for a in self.accounts.iter().filter(|a| a.generation <= most) {
            let next = self.next.get(&a.generation).copied().unwrap_or_default();
            let paid = self.paid.get(&a.generation).copied().unwrap_or_default();
            let ahead = if Some(a.generation) == self.now && !self.restoring { [20, 20] } else { AHEAD };
            for i in 0..2 {
                let end = next[i].max(paid[i]) + ahead[i];
                let all = self.known.entry((a.generation, i == 1)).or_default();
                for number in all.len() as u32..end {
                    let place = Place { generation: a.generation, change: i == 1, number };
                    all.push(a.address(place.change, number));
                    self.mine.insert(all[number as usize], place);
                }
            }
        }
        self.mine.len() > before
    }

    // ---- what comes from Bitcoin's network ----

    /// Takes headers. Says why one wasn't taken, and the ones before it stay.
    pub fn headers(&mut self, headers: &[[u8; 80]], now: u64) -> Result<(), BadHeader> {
        let mut end = Ok(());
        for h in headers {
            if let Err(e) = self.chain.add(Header(*h), now) {
                end = Err(e);
                break;
            }
        }
        self.after_chain();
        self.tidy();
        end
    }

    /// Several peers were asked and have no more headers.
    pub fn no_more_headers(&mut self) {
        self.newest = true;
        self.after_chain();
    }

    fn at(&self) -> u32 {
        self.trail.at(&self.chain).unwrap_or(self.chain.start())
    }

    /// What is missing. Unless it is `all`, filters are only asked for when something waits or a day has passed.
    pub fn asks(&self, all: bool) -> Asks {
        let (at, tip) = (self.at(), self.chain.tip());
        let v = self.view();
        let waits = |p: &Part| {
            let early = p.kind == Kind::Came && tip <= p.since + 1;
            !early
                && matches!(
                    v.state(p),
                    State::OnItsWay { .. } | State::TakingBack | State::TakenBack { finally: false }
                )
        };
        // An earlier phone may have paid something that isn't in a block yet.
        let wary = tip <= self.wary || v.coins().iter().any(|c| c.0.old);
        let look = all || wary || self.restoring || tip - at >= DAY || self.parts.values().any(waits);
        let block = self.need.filter(|b| self.chain.at(at + 1) == Some(*b));
        let newest = (tip.saturating_sub(2).max(self.chain.start() + 1)..=tip).filter_map(|h| self.chain.at(h));
        Asks {
            headers: self.chain.locator(),
            filters: (look && at < tip && block.is_none()).then(|| (at + 1, tip.min(at + 500))),
            block,
            fees: newest.filter(|b| !self.rates.contains_key(b)).collect(),
        }
    }

    /// Takes the filters of the next block. There are several if peers don't agree, and then one that matches is enough to look into the
    /// block. So a peer that leaves something out gains nothing as long as another one is honest. True if the search can go on.
    pub fn filters(&mut self, height: u32, filters: &[&[u8]]) -> bool {
        let Some(block) = self.chain.at(height).filter(|_| height == self.at() + 1 && !filters.is_empty()) else {
            return false;
        };
        let v = self.view();
        let waits = self.txs.iter().filter(|(id, k)| !k.ours && v.depth(id) == 0).flat_map(|(_, k)| &k.coins);
        let scripts: Vec<Vec<u8>> = self.mine.keys().map(taproot).chain(waits.map(|c| c.script.clone())).collect();
        if filters.iter().any(|f| filter::matches(f, &block, scripts.iter().map(|s| &s[..])) != Some(false)) {
            self.need = Some(block);
            return false;
        }
        self.trail.go(height, block, &self.chain);
        self.after_chain();
        true
    }

    /// Takes a block that was asked for, whatever it was asked for. False if it isn't one that this phone knows.
    pub fn block(&mut self, b: &[u8]) -> bool {
        let Some(b) = Block::read(b) else { return false };
        let id = b.header.id();
        let Some(height) = self.chain.height(&id) else { return false };
        if height + 3 > self.chain.tip() {
            self.rates.insert(id, b.rate(height).unwrap_or(RATE_LEAST));
            self.rates.retain(|h, _| self.chain.height(h).is_some_and(|h| h + 3 > self.chain.tip()));
        }
        if height == self.at() + 1 && self.need == Some(id) {
            self.need = None;
            while self.look(&b, height) {}
            self.trail.go(height, id, &self.chain);
            self.after_chain();
        }
        true
    }

    /// Finds what has to do with us. True if new keys came up, so that it has to be done once more.
    fn look(&mut self, b: &Block, height: u32) -> bool {
        let block = b.header.id();
        let v = self.view();
        let watched: BTreeSet<Point> = self
            .txs
            .iter()
            .filter(|(id, _)| v.depth(id) == 0)
            .flat_map(|(_, k)| k.tx.ins.iter().map(|i| i.from))
            .collect();
        for (n, tx) in b.txs.iter().enumerate() {
            let id = tx.id();
            let seen = Seen { height, block, proof: Some(b.proof(n)) };
            if let Some(k) = self.txs.get_mut(&id) {
                k.see(seen);
                self.count(&id);
                continue;
            }
            let coin = |i: &In| self.txs.get(&i.from.tx).and_then(|k| k.tx.outs.get(i.from.n as usize));
            let own = |o: &Out| key_of(&o.script).is_some_and(|k| self.mine.contains_key(&k));
            let coins: Vec<Out> = tx.ins.iter().filter_map(coin).filter(|o| own(o)).cloned().collect();
            let ours = coins.len() == tx.ins.len();
            if !ours && !tx.outs.iter().any(own) && coins.is_empty() {
                for i in tx.ins.iter().filter(|i| watched.contains(&i.from)) {
                    let all = self.rivals.entry(i.from).or_default();
                    if !all.contains(&(id, height, block)) {
                        all.push((id, height, block));
                    }
                }
                continue;
            }
            self.strange |= !coins.is_empty() && !self.restoring;
            let mut known_by: BTreeSet<Who> = tx
                .ins
                .iter()
                .filter(|_| ours)
                .filter_map(|i| self.txs.get(&i.from.tx))
                .flat_map(|k| k.known_by.clone())
                .collect();
            for key in tx.outs.iter().filter_map(|o| key_of(&o.script)) {
                known_by.extend(self.given.get(&key));
                if let Some(t) = self.theirs.get_mut(&key).filter(|_| ours) {
                    known_by.insert(t.who);
                    t.used = true;
                }
            }
            let mut k = Known::new(tx.clone(), if ours { coins } else { vec![] }, ours, known_by);
            k.see(seen);
            self.txs.insert(id, k);
            if ours {
                self.went(&id);
            } else {
                self.came(&id);
            }
            self.count(&id);
        }
        self.spread()
    }

    /// A transaction of ours that this phone doesn't know, since an earlier one made it, or this one before older notes were put back. It can be
    /// another version of a payment that is known. Without this the payment would look as if it had been taken back.
    fn went(&mut self, tx: &Hash) {
        let k = &self.txs[tx].tx;
        let shares = |t: &Hash| self.txs[t].tx.ins.iter().any(|i| k.ins.iter().any(|j| i.from == j.from));
        let pays = |p: &Part| {
            // Without a contact it can be less than before, when everything goes out and the fee is raised.
            k.outs.iter().find(|o| o.script == p.script && (o.value == p.amount || p.who.is_none())).map(|o| o.value)
        };
        let part = self.parts.iter().filter(|(_, p)| matches!(p.kind, Kind::Sent | Kind::Moved) && !p.txs.contains(tx));
        let mut same = part.filter(|(_, p)| p.txs.iter().all(shares)).filter_map(|(id, p)| Some((*id, pays(p)?)));
        let Some((id, amount)) = same.next() else { return };
        let p = self.parts.get_mut(&id).expect("just seen");
        p.txs.push(*tx);
        p.amount = amount;
    }

    /// Makes a payment of each output that came to us without anybody saying so.
    fn came(&mut self, tx: &Hash) {
        let since = self.chain.tip();
        for (n, o) in self.txs[tx].tx.outs.iter().enumerate() {
            let Some(key) = key_of(&o.script).filter(|k| self.mine.contains_key(k)) else { continue };
            // A version of a payment that we have, but not this one.
            let ins: BTreeSet<Point> = self.txs[tx].tx.ins.iter().map(|i| i.from).collect();
            let shares = |t: &Hash| self.txs[t].tx.ins.iter().any(|i| ins.contains(&i.from));
            let same = |p: &&mut Part| {
                p.kind == Kind::Came && p.script == o.script && p.amount == o.value && p.txs.iter().all(shares)
            };
            if let Some(p) = self.parts.values_mut().find(same) {
                p.txs.push(*tx);
                continue;
            }
            let id = found_id(tx, n as u32);
            let who = self.given.get(&key).copied();
            let txs = vec![*tx];
            let p = Part {
                who,
                kind: Kind::Came,
                amount: o.value,
                script: o.script.clone(),
                // Whoever paid it still has to show the right one.
                mark: Mark::default(),
                txs,
                since,
                back: false,
                told: None,
                shown: None,
            };
            self.parts.insert(id, p);
            self.found.push((who, id, o.value));
        }
    }

    /// Remembers up to where the addresses have been paid.
    fn count(&mut self, tx: &Hash) {
        for o in &self.txs[tx].tx.outs {
            if let Some(p) = key_of(&o.script).and_then(|k| self.mine.get(&k)) {
                let i = usize::from(p.change);
                let paid = &mut Wallet::numbers(&mut self.paid, p.generation)[i];
                *paid = (*paid).max(p.number + 1);
                let next = &mut Wallet::numbers(&mut self.next, p.generation)[i];
                *next = (*next).max(p.number + 1);
            }
        }
    }

    fn after_chain(&mut self) {
        // What a contact said about blocks that weren't known. It is kept again if they still aren't.
        for (who, id, b) in std::mem::take(&mut self.early) {
            let _ = self.hear(who, &id, &b);
        }
        if self.restoring && self.caught_up() {
            let used: Vec<u32> = self.paid.iter().filter(|(_, p)| **p != [0, 0]).map(|(g, _)| *g).collect();
            let most = self.accounts.last().map_or(0, |a| a.generation);
            let now = self.now.unwrap_or_else(|| used.last().map_or(0, |l| (l + 1).min(most)));
            // Somebody may still pay to any account up to now, also to one that has never got anything. The keys of the later ones are forgotten.
            // If a phone has used one of them without getting money, its marks can still be told from false ones.
            let later = self.accounts.iter().filter(|a| a.generation > now);
            self.later = later.map(Account::marks).collect();
            self.accounts.retain(|a| a.generation <= now);
            self.known.retain(|k, _| k.0 <= now);
            self.mine.retain(|_, p| p.generation <= now);
            self.now = Some(now);
            self.restoring = false;
            self.wary = self.chain.tip() + DAY;
            self.spread();
        }
    }

    /// Lets go of proofs that nobody will ask for again.
    fn tidy(&mut self) {
        let v = self.view();
        let need: BTreeSet<Hash> = v.coins().iter().map(|c| c.0.at.tx).chain(v.taken().iter().map(|p| p.tx)).collect();
        let done: Vec<Hash> = self.txs.keys().filter(|t| v.depth(t) > 100 && !need.contains(*t)).copied().collect();
        for t in done {
            self.txs.get_mut(&t).expect("just seen").seen.iter_mut().for_each(|s| s.proof = None);
        }
    }

    /// What is usual now, for 1000 units of size: the middle one of the newest three blocks.
    pub fn rate(&self) -> u64 {
        let mut r: Vec<u64> = self.rates.values().copied().collect();
        r.sort_unstable();
        r.get(r.len() / 2).copied().unwrap_or(RATE_LEAST).clamp(RATE_LEAST, RATE_MOST)
    }

    /// The transactions that aren't in a block and should get there, those first that others need.
    pub fn sends(&self) -> Vec<(Hash, Vec<u8>)> {
        let v = self.view();
        let mut left: Vec<&Hash> = self.txs.keys().filter(|t| v.depth(t) == 0 && v.live(t)).collect();
        let mut out: Vec<(Hash, Vec<u8>)> = vec![];
        while !left.is_empty() {
            let (now, later): (Vec<&Hash>, Vec<&Hash>) =
                left.iter().partition(|t| self.txs[**t].tx.ins.iter().all(|i| !left.contains(&&i.from.tx)));
            out.extend(now.iter().map(|t| (**t, self.txs[*t].tx.write())));
            left = later;
        }
        out
    }

    /// Where somebody can send coins from another wallet. None while the wallet is brought back, or if too many addresses wait to be paid.
    pub fn outside(&mut self) -> Option<[u8; 32]> {
        let now = self.now.filter(|_| !self.restoring)?;
        let paid = |k: &[u8; 32]| self.txs.values().any(|t| t.tx.outs.iter().any(|o| key_of(&o.script) == Some(*k)));
        let old = |k: &[u8; 32]| self.mine.get(k).is_none_or(|p| p.generation != now);
        if let Some(k) = self.outside.filter(|k| !paid(k) && !old(k)) {
            return Some(k);
        }
        let last = self.settled(&self.view(), now);
        let next = &mut Wallet::numbers(&mut self.next, now)[0];
        if *next >= last + AHEAD[0] {
            return None;
        }
        let number = *next;
        *next += 1;
        self.spread();
        self.outside = Some(self.account(now).address(false, number));
        self.outside
    }

    /// One more than the last address that a settled payment went to. Only that counts for how far ahead addresses may be, since the rest can still
    /// go away.
    fn settled(&self, v: &View, now: u32) -> u32 {
        let deep = self.txs.iter().filter(|(id, _)| v.depth(id) >= SETTLED).flat_map(|(_, k)| &k.tx.outs);
        let places = deep.filter_map(|o| self.mine.get(&key_of(&o.script)?));
        places.filter(|p| p.generation == now && !p.change).map(|p| p.number + 1).max().unwrap_or(0)
    }

    /// Whether what is left in old accounts should move now without being asked, because it costs little.
    pub fn should_move(&self) -> bool {
        !self.restoring
            && !self.rates.is_empty()
            && self.rate() <= CHEAP
            && self.view().usable().iter().any(|c| c.old && !c.fresh && c.value > 2 * cost(COIN, self.rate()))
    }

    /// An address as a contact gets it.
    fn with_mark(&self, key: &[u8; 32]) -> Vec<u8> {
        let mark = self.account(self.mine[key].generation).mark(GIVEN, &[key]);
        [&key[..], &mark].concat()
    }

    // ---- making payments ----

    fn account(&self, generation: u32) -> &Account {
        self.accounts.iter().find(|a| a.generation == generation).expect("one of ours")
    }

    fn as_coins(&self, tx: &Hash) -> Vec<Coin> {
        let k = &self.txs[tx];
        let v = self.view();
        let one = |(i, c): (&In, &Out)| {
            let by = self.txs.get(&i.from.tx).map(|k| k.known_by.clone()).unwrap_or_default();
            let place = key_of(&c.script).and_then(|k| self.mine.get(&k));
            let old = place.is_none_or(|p| Some(p.generation) != self.now);
            Coin { at: i.from, value: c.value, fresh: v.depth(&i.from.tx) == 0, old, known_by: by }
        };
        k.tx.ins.iter().zip(&k.coins).map(one).collect()
    }

    /// The part a transaction belongs to.
    fn part_of(&self, tx: &Hash) -> Option<(&Id, &Part)> {
        self.parts.iter().find(|(_, p)| p.txs.contains(tx))
    }

    /// The last one of those that wait for each other, beginning with this one.
    fn end_of(&self, v: &View, tx: &Hash) -> Hash {
        let mut at = *tx;
        while let Some((next, _)) = self
            .txs
            .iter()
            .find(|(id, k)| v.depth(id) == 0 && k.ours && v.live(id) && k.tx.ins.iter().any(|i| i.from.tx == at))
        {
            at = *next;
        }
        at
    }

    /// The newest transaction of a payment, if something can still be done about it.
    fn waits(&self, v: &View, p: &Part) -> Result<Hash, Why> {
        match v.state(p) {
            State::OnItsWay { .. } => Ok(*p.txs.last().expect("never empty")),
            _ => Err(Why::Over),
        }
    }

    fn raise(&self, v: &View, id: &Id, rate: u64) -> Result<Quote, Why> {
        let p = self.parts.get(id).ok_or(Why::Unknown)?;
        let tx = self.waits(v, p)?;
        let short = |s: crate::choose::Short| Why::Short { by: s.by, fee: s.fee };
        if p.kind == Kind::Came {
            // Whoever gets the money can only pull it along.
            let n = self.txs[&tx].tx.outs.iter().position(|o| o.script == p.script).ok_or(Why::Unknown)?;
            let at = Point { tx, n: n as u32 };
            let pulls =
                self.txs.iter().find(|(t, k)| v.depth(t) == 0 && v.live(t) && k.tx.ins.iter().any(|i| i.from == at));
            if let Some((pull, _)) = pulls {
                return self.again(v, &self.end_of(v, pull), rate);
            }
            let coin = v.coins().into_iter().find(|c| c.0.at == at).ok_or(Why::Over)?.0;
            let need = Need { rate, carry: v.carry(&[at]), ..Need::default() };
            let choice = need.with(&[coin]).map_err(short)?;
            let kind = Kind::Pull(*id);
            return Ok(Quote {
                want: Want::Raise(*id),
                amount: p.amount,
                rate,
                choice,
                to: None,
                over: None,
                part: None,
                kind,
                who: None,
            });
        }
        self.again(v, &self.end_of(v, &tx), rate)
    }

    /// Another version of one of our transactions, with a higher fee.
    fn again(&self, v: &View, tx: &Hash, rate: u64) -> Result<Quote, Why> {
        let (id, p) = self.part_of(tx).ok_or(Why::Unknown)?;
        let k = &self.txs[tx];
        let mut to = k.tx.outs.iter().find(|o| o.script == p.script && !p.script.is_empty()).cloned();
        let points: Vec<Point> = k.tx.ins.iter().map(|i| i.from).collect();
        let need = Need {
            amount: to.as_ref().map_or(0, |o| o.value),
            outs: to.as_ref().map_or(0, weight_of),
            rate,
            carry: v.carry(&points),
            over: Some((k.fee(), k.tx.weight())),
        };
        let pool: Vec<Coin> = v.usable().into_iter().filter(|c| !c.fresh && c.at.tx != *tx).collect();
        let short = |s: crate::choose::Short| Why::Short { by: s.by, fee: s.fee };
        let (mut amount, fixed) = (p.amount, self.as_coins(tx));
        let choice = if let Some(o) = to.as_mut().filter(|_| p.kind == Kind::Moved && k.tx.outs.len() == 1) {
            // Everything went out, so a higher fee makes that less.
            let mut c = Need { amount: 0, outs: 0, ..need }.with(&fixed).map_err(short)?;
            amount = c.change.take().expect("there is nothing else");
            o.value = amount;
            c
        } else {
            choose(&need, &fixed, &pool).map_err(short)?
        };
        Ok(Quote {
            want: Want::Raise(*id),
            amount,
            rate,
            choice,
            to,
            over: Some((*tx, k.fee())),
            part: Some(*id),
            kind: p.kind,
            who: p.who,
        })
    }

    fn take_back(&self, v: &View, id: &Id, rate: u64) -> Result<Quote, Why> {
        let p = self.parts.get(id).filter(|p| p.kind == Kind::Sent).ok_or(Why::Unknown)?;
        let tx = self.waits(v, p)?;
        if !matches!(v.state(p), State::OnItsWay { stuck: true, .. }) {
            return Err(Why::NotStuck);
        }
        if self.end_of(v, &tx) != tx {
            return Err(Why::Used);
        }
        let k = &self.txs[&tx];
        let coins = self.as_coins(&tx);
        let points: Vec<Point> = coins.iter().map(|c| c.at).collect();
        let need = Need { rate, over: Some((k.fee(), k.tx.weight())), carry: v.carry(&points), ..Need::default() };
        let choice = need.with(&coins).map_err(|s| Why::Short { by: s.by, fee: s.fee })?;
        let over = Some((tx, k.fee()));
        Ok(Quote {
            want: Want::TakeBack(*id),
            amount: p.amount,
            rate,
            choice,
            to: None,
            over,
            part: None,
            kind: Kind::Back(*id),
            who: None,
        })
    }

    fn pay(&self, v: &View, want: &Want, who: Option<Who>, to: Out, rate: u64) -> Result<Quote, Why> {
        if to.value < DUST {
            return Err(Why::TooSmall);
        }
        if to.value > crate::net::ALL_COINS {
            return Err(Why::Short { by: to.value, fee: 0 });
        }
        let need = Need { amount: to.value, outs: weight_of(&to), rate, ..Need::default() };
        let mut pool = v.usable();
        // What waits has to be pulled along, so it is only used with what that costs. The simple way is to look at each by itself.
        let sure: Vec<Coin> = pool.iter().filter(|c| !c.fresh).cloned().collect();
        let choice = choose(&need, &[], &sure).or_else(|s| {
            pool.retain(|c| c.fresh);
            let with =
                |c: &Coin| choose(&Need { carry: v.carry(&[c.at]), ..need }, std::slice::from_ref(c), &sure).ok();
            pool.iter().filter_map(with).min_by_key(|c| (c.coins.len(), c.fee)).ok_or(s)
        });
        let choice = choice.map_err(|s| Why::Short { by: s.by, fee: s.fee })?;
        let kind = if who.is_some() { Kind::Sent } else { Kind::Moved };
        Ok(Quote {
            want: want.clone(),
            amount: to.value,
            rate,
            choice,
            to: Some(to),
            over: None,
            part: None,
            kind,
            who,
        })
    }

    /// Everything, or everything of the old accounts, into one output.
    fn sweep(&self, v: &View, want: &Want, to: Option<Vec<u8>>, rate: u64) -> Result<Quote, Why> {
        let mut coins: Vec<Coin> = v.usable().into_iter().filter(|c| !c.fresh && c.value > cost(COIN, rate)).collect();
        if to.is_none() {
            coins.retain(|c| c.old);
        }
        if let (Want::Move { all: false }, Some(first)) = (want, coins.first().map(|c| c.known_by.clone())) {
            coins.retain(|c| c.known_by == first);
        }
        coins.sort_by_key(|c| (std::cmp::Reverse(c.value), c.at));
        coins.truncate(COINS_MOST);
        if coins.is_empty() {
            return Err(Why::Nothing);
        }
        let sum: u64 = coins.iter().map(|c| c.value).sum();
        let out = to.as_ref().map(|s| weight_of(&Out { value: 0, script: s.clone() }));
        let fee = cost(crate::choose::EMPTY + COIN * coins.len() as u64 + out.unwrap_or(OUT), rate);
        let amount = sum
            .checked_sub(fee)
            .filter(|a| *a >= DUST)
            .ok_or(Why::Short { by: fee + DUST - sum.min(fee + DUST), fee })?;
        let change = out.is_none().then_some(amount);
        let to = to.map(|script| Out { value: amount, script });
        let choice = Choice { coins, change, fee };
        Ok(Quote { want: want.clone(), amount, rate, choice, to, over: None, part: None, kind: Kind::Moved, who: None })
    }

    /// The next address for change. It is never further ahead than the words look.
    fn for_change(&mut self) -> ([u8; 32], Place) {
        let generation = self.now.expect("checked by the caller");
        let paid = self.paid.get(&generation).map_or(0, |p| p[1]);
        let next = &mut Wallet::numbers(&mut self.next, generation)[1];
        let number = (*next).min(paid + AHEAD[1] - 1);
        *next = (*next).max(number + 1);
        let key = self.account(generation).address(true, number);
        self.spread();
        (key, Place { generation, change: true, number })
    }

    fn sign(&mut self, q: &Quote, random: Random) -> Result<Known, Why> {
        let mut outs: Vec<Out> = q.to.iter().cloned().collect();
        if let Some(value) = q.choice.change {
            let before = q.over.filter(|_| q.part.is_some()).and_then(|(tx, _)| {
                let own = |o: &&Out| key_of(&o.script).and_then(|k| self.mine.get(&k)).is_some_and(|p| p.change);
                self.txs[&tx].tx.outs.iter().find(own).map(|o| o.script.clone())
            });
            let script = before.unwrap_or_else(|| taproot(&self.for_change().0));
            let mut b = [0];
            random(&mut b);
            outs.insert(if b[0] & 1 == 1 { outs.len() } else { 0 }, Out { value, script });
        }
        let find = |c: &Coin| {
            let own = self.txs.get(&c.at.tx).and_then(|k| k.tx.outs.get(c.at.n as usize))?;
            let place = self.mine.get(&key_of(&own.script)?)?;
            (own.value == c.value).then(|| (own.clone(), *place))
        };
        let from = q.choice.coins.iter().map(find).collect::<Option<Vec<_>>>().ok_or(Why::Changed)?;
        let coins: Vec<Out> = from.iter().map(|f| f.0.clone()).collect();
        // Any of them can be replaced by one with a higher fee.
        let input = |c: &Coin| In { from: c.at, script: vec![], sequence: 0xffff_fffd, witness: vec![] };
        let mut tx = Tx { version: 2, ins: q.choice.coins.iter().map(input).collect(), outs, lock: 0 };
        for (n, (_, p)) in from.iter().enumerate() {
            let hash = sighash(&tx, &coins, n, 0).ok_or(Why::Changed)?;
            tx.ins[n].witness = vec![self.account(p.generation).sign(p.change, p.number, &hash, random).to_vec()];
        }
        // The same check that the other phone makes, and that it costs what was shown.
        let fee = sound(&tx, &coins).map_err(Why::Bad)?;
        if fee != q.choice.fee || q.to.iter().any(|o| !tx.outs.contains(o)) {
            return Err(Why::Changed);
        }
        let mut by: BTreeSet<Who> =
            q.choice.coins.iter().flat_map(|c| c.known_by.iter().copied()).chain(q.who).collect();
        by.extend(q.over.iter().flat_map(|(t, _)| &self.txs[t].known_by));
        let v = self.view();
        let ours = !matches!(q.kind, Kind::Pull(_)) && q.choice.coins.iter().all(|c| v.trusted(&c.at.tx));
        Ok(Known::new(tx, coins, ours, by))
    }

    fn records(&self) -> Notes {
        let mut out = Notes::new();
        let accounts: Vec<Vec<u8>> = self.accounts.iter().map(Account::write).collect();
        let mut w = Writer::default();
        w.byte(1);
        w.num(accounts.len() as u64);
        accounts.iter().for_each(|a| w.bytes(a));
        self.later.put(&mut w);
        self.now.put(&mut w);
        self.next.put(&mut w);
        self.paid.put(&mut w);
        self.restoring.put(&mut w);
        self.order.put(&mut w);
        self.rivals.put(&mut w);
        self.early.put(&mut w);
        self.rates.put(&mut w);
        self.trail.put(&mut w);
        self.wary.put(&mut w);
        self.outside.put(&mut w);
        self.forgotten.put(&mut w);
        self.strange.put(&mut w);
        self.found.put(&mut w);
        self.known.iter().map(|(k, all)| (*k, all.len() as u32)).collect::<Vec<_>>().put(&mut w);
        (self.txs.len() as u64).put(&mut w);
        (self.parts.len() as u64).put(&mut w);
        out.insert("pay/w".into(), w.0);
        for ((generation, change), all) in &self.known {
            let name = |n| format!("pay/k/{generation:04}/{}/{n:04}", u8::from(*change));
            out.extend(all.chunks(PIECE).enumerate().map(|(n, piece)| (name(n), piece.concat())));
        }
        out.insert("pay/a".into(), (self.given.clone(), self.theirs.clone()).to_bytes());
        out.extend(self.txs.iter().map(|(id, k)| (format!("pay/t/{}", hexed(id)), k.to_bytes())));
        out.extend(self.parts.iter().map(|(id, p)| (format!("pay/m/{}", hexed(id)), (*id, p.clone()).to_bytes())));
        out
    }

    /// None if something is missing or damaged. Then nothing may be written over it.
    pub fn open(notes: &Notes, chain: Chain) -> Option<Wallet> {
        let mut r = Reader(notes.get("pay/w")?);
        r.byte().filter(|v| *v == 1)?;
        let n = r.num().filter(|n| (1..=u64::from(keys::GENERATIONS)).contains(n))?;
        let accounts = (0..n).map(|_| Account::read(r.bytes()?)).collect::<Option<Vec<_>>>()?;
        let later = Note::get(&mut r)?;
        let mut w = Wallet::make_up(vec![], Note::get(&mut r)?, false, Trail::default(), chain);
        (w.accounts, w.later) = (accounts, later);
        w.next = Note::get(&mut r)?;
        w.paid = Note::get(&mut r)?;
        w.restoring = Note::get(&mut r)?;
        w.order = Note::get(&mut r)?;
        w.rivals = Note::get(&mut r)?;
        w.early = Note::get(&mut r)?;
        w.rates = Note::get(&mut r)?;
        w.trail = Note::get(&mut r)?;
        w.wary = Note::get(&mut r)?;
        w.outside = Note::get(&mut r)?;
        w.forgotten = Note::get(&mut r)?;
        w.strange = Note::get(&mut r)?;
        w.found = Note::get(&mut r)?;
        let known: Vec<((u32, bool), u32)> = Note::get(&mut r)?;
        for ((generation, change), long) in known {
            let mut all = vec![];
            for n in 0..(long as usize).div_ceil(PIECE) {
                let piece = notes.get(&format!("pay/k/{generation:04}/{}/{n:04}", u8::from(change)))?;
                (piece.len() % 32 == 0).then_some(())?;
                all.extend(piece.chunks(32).map(|k| <[u8; 32]>::try_from(k).expect("32 bytes")));
            }
            (all.len() == long as usize).then_some(())?;
            let place = |number| Place { generation, change, number };
            w.mine.extend(all.iter().zip(0..).map(|(k, n)| (*k, place(n))));
            w.known.insert((generation, change), all);
        }
        let (txs, parts): (u64, u64) = Note::get(&mut r)?;
        r.is_empty().then_some(())?;
        (w.given, w.theirs) = Note::from_bytes(notes.get("pay/a")?)?;
        for (name, b) in notes {
            if let Some(id) = name.strip_prefix("pay/t/") {
                let k = Known::from_bytes(b)?;
                (hexed(&k.tx.id()) == id).then_some(())?;
                w.txs.insert(k.tx.id(), k);
            } else if name.starts_with("pay/m/") {
                let (id, p) = <(Id, Part)>::from_bytes(b)?;
                w.parts.insert(id, p);
            }
        }
        let whole = w.txs.len() as u64 == txs && w.parts.len() as u64 == parts;
        let there = w.parts.values().all(|p| !p.txs.is_empty() && p.txs.iter().all(|t| w.txs.contains_key(t)));
        w.spread();
        (whole && there).then_some(w)
    }
}

impl Known {
    fn see(&mut self, s: Seen) {
        match self.seen.iter_mut().find(|o| o.block == s.block) {
            Some(o) => o.proof = o.proof.take().or(s.proof),
            None => self.seen.push(s),
        }
    }
}

fn weight_of(o: &Out) -> u64 {
    let mut w = vec![];
    o.write(&mut w);
    4 * w.len() as u64
}

impl Rail for Wallet {
    type Quote = Quote;
    const KIND: u8 = 1;

    fn give(&mut self, who: Who) -> Option<Vec<u8>> {
        let now = self.now.filter(|_| !self.restoring)?;
        let v = self.view();
        let mut touched = HashMap::new();
        for (id, k) in &self.txs {
            for key in k.tx.outs.iter().filter_map(|o| key_of(&o.script)) {
                let deep: &mut u32 = touched.entry(key).or_default();
                *deep = v.depth(id).max(*deep);
            }
        }
        let theirs: Vec<&[u8; 32]> =
            self.given.iter().filter(|(k, w)| **w == who && self.mine[*k].generation == now).map(|g| g.0).collect();
        let free = theirs.iter().filter(|k| !touched.contains_key(**k)).count();
        let open = theirs.iter().filter(|k| touched.get(**k).is_none_or(|d| *d == 0)).count();
        let last = self.settled(&v, now);
        let next = Wallet::numbers(&mut self.next, now)[0];
        let room = (last + AHEAD[0]).saturating_sub(next) as usize;
        let n = IN_HAND.saturating_sub(free).min(OPEN_MOST.saturating_sub(open)).min(room) as u32;
        if n == 0 {
            return None;
        }
        let keys: Vec<[u8; 32]> = (next..next + n).map(|i| self.account(now).address(false, i)).collect();
        Wallet::numbers(&mut self.next, now)[0] += n;
        self.spread();
        self.given.extend(keys.iter().map(|k| (*k, who)));
        Some(keys.iter().flat_map(|k| self.with_mark(k)).collect())
    }

    fn give_again(&mut self, who: Who) -> Vec<u8> {
        let touched: BTreeSet<[u8; 32]> =
            self.txs.values().flat_map(|k| &k.tx.outs).filter_map(|o| key_of(&o.script)).collect();
        let free = |(k, w): &(&[u8; 32], &Who)| {
            **w == who && !touched.contains(*k) && Some(self.mine[*k].generation) == self.now
        };
        self.given.iter().filter(free).flat_map(|(k, _)| self.with_mark(k)).collect()
    }

    fn given(&mut self, who: Who, b: &[u8], instead: bool) -> Result<(), Why> {
        let (keys, rest) = b.as_chunks::<40>();
        if !rest.is_empty() || keys.len() > OPEN_MOST {
            return Err(Why::Bad(Bad::Form));
        }
        if instead {
            self.theirs.values_mut().filter(|t| t.who == who).for_each(|t| t.used = true);
        }
        for one in keys {
            let (k, mark) = one.split_at(32);
            let (k, mark): (&[u8; 32], Mark) = (k.try_into().expect("32"), mark.try_into().expect("eight"));
            let open = self.theirs.values().filter(|t| t.who == who && !t.used).count();
            // One that is ours, that somebody else gave, or that nobody can have the key of.
            if open >= 2 * OPEN_MOST || self.mine.contains_key(k) || self.theirs.contains_key(k) || !is_key(k) {
                continue;
            }
            self.order += 1;
            self.theirs.insert(*k, Theirs { who, mark, order: self.order, used: false });
        }
        Ok(())
    }

    fn ready(&self, who: Who) -> bool {
        self.theirs.values().any(|t| t.who == who && !t.used)
    }

    fn quote(&self, want: &Want, rate: Option<u64>) -> Result<Quote, Why> {
        if self.restoring || self.now.is_none() {
            return Err(Why::Unsure);
        }
        let rate = rate.unwrap_or_else(|| self.rate()).clamp(RATE_LEAST, RATE_MOST);
        let v = self.view();
        match want {
            Want::Pay { who, amount } => {
                let key = self.theirs.iter().filter(|(_, t)| t.who == *who && !t.used).min_by_key(|(_, t)| t.order);
                let script = taproot(key.ok_or(Why::NotReady)?.0);
                self.pay(&v, want, Some(*who), Out { value: *amount, script }, rate)
            }
            Want::Raise(id) => self.raise(&v, id, rate).map(|q| Quote { want: want.clone(), ..q }),
            Want::TakeBack(id) => self.take_back(&v, id, rate),
            Want::Out { to, amount: Some(a) } => self.pay(&v, want, None, Out { value: *a, script: to.clone() }, rate),
            Want::Out { to, amount: None } => self.sweep(&v, want, Some(to.clone()), rate),
            Want::Move { .. } => self.sweep(&v, want, None, rate),
        }
    }

    fn make(&mut self, id: Id, q: &Quote, sure: bool, random: Random) -> Result<(), Why> {
        if self.parts.contains_key(&id) && q.part.is_none() {
            return Err(Why::Over);
        }
        // What the person saw has to be what comes out now.
        if self.quote(&q.want, Some(q.rate))? != *q {
            return Err(Why::Changed);
        }
        if q.level() == Level::TooHigh && !sure {
            return Err(Why::FeeTooHigh);
        }
        let k = self.sign(q, random)?;
        let (tx, since) = (k.tx.id(), self.chain.tip());
        if let Some((old, _)) = q.over {
            self.txs.get_mut(&old).ok_or(Why::Changed)?.replaced = Some(tx);
        }
        if let Kind::Back(p) = q.kind {
            self.parts.get_mut(&p).ok_or(Why::Changed)?.back = true;
        }
        self.txs.insert(tx, k);
        let script = q.to.as_ref().map(|o| o.script.clone()).unwrap_or_default();
        let mut mark = Mark::default();
        if let Some(t) = key_of(&script).and_then(|k| self.theirs.get_mut(&k)) {
            (t.used, mark) = (true, t.mark);
        }
        match q.part.and_then(|p| self.parts.get_mut(&p)) {
            Some(p) => {
                p.txs.push(tx);
                p.since = since;
                p.amount = q.amount;
            }
            None => {
                let txs = vec![tx];
                let p = Part {
                    who: q.who,
                    kind: q.kind,
                    amount: q.amount,
                    script,
                    mark,
                    txs,
                    since,
                    back: false,
                    told: None,
                    shown: None,
                };
                self.parts.insert(id, p);
            }
        }
        if let Some(p) = if let Want::Raise(id) = &q.want { self.parts.get_mut(id) } else { None } {
            p.since = since;
        }
        Ok(())
    }

    fn body(&self, id: &Id) -> Option<Vec<u8>> {
        // The last version of which the coins are known, too. Of one that was only seen in a block they aren't.
        let p = self.parts.get(id)?;
        let k = p.txs.iter().rev().map(|t| &self.txs[t]).find(|k| !k.coins.is_empty())?;
        Some(write_body(&k.tx, &k.coins, &p.mark))
    }

    fn take(&mut self, who: Who, id: Id, amount: u64, b: &[u8]) -> Result<(), Why> {
        let bad = |b: Bad| Err(Why::Bad(b));
        let Some((tx, coins, mark)) = read_body(b) else { return bad(Bad::Form) };
        let txid = tx.id();
        let old = self.parts.get(&id);
        if let Some(p) = old {
            if p.who != Some(who) || p.kind != Kind::Came {
                return bad(Bad::Form);
            }
            if p.txs.contains(&txid) {
                return Ok(());
            }
        }
        sound(&tx, &coins).map_err(Why::Bad)?;
        let own: Vec<(&Out, [u8; 32], Place)> = tx
            .outs
            .iter()
            .filter_map(|o| Some((o, key_of(&o.script)?)))
            .filter_map(|(o, k)| Some((o, k, *self.mine.get(&k)?)))
            .collect();
        let [(out, key, place)] = own[..] else { return bad(Bad::Address) };
        let theirs = match self.given.get(&key) {
            Some(w) => *w == who,
            // An address that an earlier phone of ours gave out, or this one before older notes were put back. The mark says that it was given to
            // the one who paid, or that they have it from them.
            None => {
                let forgotten = (self.forgotten.0..self.forgotten.1).contains(&place.number);
                !place.change && (Some(place.generation) != self.now || forgotten)
            }
        };
        // One that was found in the chain before anybody told us about it.
        // It may be another version of this one.
        let shares = |t: &Hash| self.txs[t].tx.ins.iter().any(|i| tx.ins.iter().any(|j| i.from == j.from));
        let was_found = |(i, p): &(&Id, &Part)| {
            let t = p.txs[0];
            let mut outs = 0..self.txs[&t].tx.outs.len() as u32;
            let same = p.kind == Kind::Came && p.script == out.script && p.txs.iter().all(shares);
            same && outs.any(|n| **i == found_id(&t, n))
        };
        let found = self.parts.iter().find(was_found).map(|(i, p)| (*i, p.txs.clone(), p.amount));
        let found_id = found.as_ref().map(|f| f.0);
        let used = |(i, p): (&Id, &Part)| p.script == out.script && *i != id && Some(*i) != found_id;
        let marked = same(&mark, &self.account(place.generation).mark(GIVEN, &[&key]));
        if !theirs || !marked || self.parts.iter().any(used) {
            return bad(Bad::Address);
        }
        if out.value != amount || amount < DUST || found.as_ref().is_some_and(|f| f.2 != amount) {
            return bad(Bad::Amount);
        }
        let v = self.view();
        let other = |(i, p): (&Id, &Part)| {
            *i != id && Some(*i) != found_id && p.txs.iter().any(|t| v.dead(t).is_none() && shares(t))
        };
        if self.parts.iter().any(other) {
            return bad(Bad::SameCoins);
        }
        if let Some(p) = old {
            if p.script != out.script || p.amount != amount || !p.txs.iter().all(shares) {
                return bad(Bad::Unrelated);
            }
            if v.state(p).arrived() {
                return Ok(());
            }
            if p.txs.len() >= VERSIONS_MOST {
                return bad(Bad::TooMany);
            }
        } else if self.given.contains_key(&key) {
            // For the ones that were forgotten there is no such end, since each needs another address with its mark.
            let open = |p: &&Part| p.who == Some(who) && p.kind == Kind::Came && !v.state(p).arrived();
            if self.parts.values().filter(open).count() >= WAITING_MOST {
                return bad(Bad::TooMany);
            }
        }
        let script = out.script.clone();
        let k = Known::new(tx, coins, false, BTreeSet::from([who]));
        match self.txs.get_mut(&txid) {
            // The chain has it already. Now its coins are known too.
            Some(have) => have.coins = k.coins,
            None => _ = self.txs.insert(txid, k),
        }
        let mut txs = vec![txid];
        if let Some((f, before, _)) = found {
            txs = before;
            if !txs.contains(&txid) {
                txs.push(txid);
            }
            self.parts.remove(&f);
            self.found.retain(|x| x.1 != f);
        }
        let since = self.chain.tip();
        if let Some(p) = self.parts.get_mut(&id) {
            let last = *p.txs.last().expect("never empty");
            p.txs.push(txid);
            p.since = since;
            p.back = false;
            self.txs.get_mut(&last).expect("one of ours").replaced = Some(txid);
        } else {
            let p = Part {
                who: Some(who),
                kind: Kind::Came,
                amount,
                script,
                mark,
                txs,
                since,
                back: false,
                told: None,
                shown: None,
            };
            self.parts.insert(id, p);
        }
        // Its coins could have been spent in a block that was looked at before anybody knew of them.
        self.trail.back(LATE);
        self.need = None;
        Ok(())
    }

    fn recall(&mut self, who: Who, id: Id, amount: u64, b: &[u8]) -> Result<(), Why> {
        let bad = |b: Bad| Err(Why::Bad(b));
        let Some((tx, coins, mark)) = read_body(b) else { return bad(Bad::Form) };
        let txid = tx.id();
        if self.parts.contains_key(&id) {
            return Ok(());
        }
        sound(&tx, &coins).map_err(Why::Bad)?;
        let own = |o: &Out| key_of(&o.script).is_some_and(|k| self.mine.contains_key(&k));
        // Only we could have signed for our own coins, so nobody can invent this.
        if !coins.iter().all(own) {
            return bad(Bad::Signature);
        }
        let Some(script) = tx.outs.iter().find(|o| o.value == amount && !own(o)).map(|o| o.script.clone()) else {
            return bad(Bad::Amount);
        };
        let Some(key) = key_of(&script) else { return bad(Bad::Address) };
        if self.parts.values().any(|p| p.txs.contains(&txid)) || self.theirs.get(&key).is_some_and(|t| t.who != who) {
            return bad(Bad::Address);
        }
        let v = self.view();
        let shares = |k: &Known| k.tx.ins.iter().any(|i| tx.ins.iter().any(|j| i.from == j.from));
        let instead = self.txs.iter().find(|(t, k)| **t != txid && v.depth(t) == 0 && shares(k)).map(|(t, _)| *t);
        let mut by: BTreeSet<Who> =
            tx.ins.iter().filter_map(|i| self.txs.get(&i.from.tx)).flat_map(|k| k.known_by.clone()).collect();
        by.insert(who);
        let places: Vec<Place> = tx.outs.iter().filter_map(|o| self.mine.get(&key_of(&o.script)?)).copied().collect();
        let mut k = Known::new(tx, coins.clone(), true, by);
        k.replaced = instead;
        let have = self.txs.entry(txid).or_insert(k);
        have.coins = coins;
        for p in places {
            let next = &mut Wallet::numbers(&mut self.next, p.generation)[usize::from(p.change)];
            *next = (*next).max(p.number + 1);
        }
        self.order += 1;
        self.theirs.insert(key, Theirs { who, mark, order: self.order, used: true });
        let since = self.chain.tip();
        let p = Part {
            who: Some(who),
            kind: Kind::Sent,
            amount,
            script,
            mark,
            txs: vec![txid],
            since,
            back: false,
            told: None,
            shown: None,
        };
        self.parts.insert(id, p);
        // The chain may have had another version before we heard of this one.
        let own: Vec<Hash> = self.txs.iter().filter(|(_, k)| k.ours && !k.seen.is_empty()).map(|(t, _)| *t).collect();
        own.iter().for_each(|t| self.went(t));
        self.spread();
        self.trail.back(LATE);
        self.need = None;
        Ok(())
    }

    fn taken_back(&mut self, who: Who, id: &Id) {
        if let Some(p) = self.parts.get_mut(id).filter(|p| p.who == Some(who) && p.kind == Kind::Came) {
            p.back = true;
        }
    }

    fn state(&self, id: &Id) -> Option<State> {
        self.parts.get(id).map(|p| self.view().state(p))
    }

    fn amount(&self, id: &Id) -> Option<u64> {
        self.parts.get(id).map(|p| p.amount)
    }

    fn tell(&mut self) -> Vec<(Who, Id, Vec<u8>)> {
        let v = self.view();
        let (mut out, mut told, mut shown) = (vec![], vec![], vec![]);
        for (id, p) in self.parts.iter().filter(|(_, p)| p.kind == Kind::Sent) {
            let Some(who) = p.who else { continue };
            let there = |t: &Hash| self.txs[t].seen.iter().find(|s| self.chain.at(s.height) == Some(s.block));
            if let Some(s) = p.txs.iter().find_map(there) {
                if p.told != Some(s.block) {
                    let mut b = vec![1];
                    s.proof.iter().for_each(|p| p.write(&mut b));
                    if b.len() > 1 && b.len() <= TELL_MOST {
                        out.push((who, *id, b));
                    }
                    told.push((*id, s.block));
                }
                continue;
            }
            let last = p.txs.last().expect("never empty");
            if p.shown == Some(*last) || v.dead(last).is_some() {
                continue;
            }
            let from: Vec<Option<&Proof>> =
                self.txs[last].tx.ins.iter().map(|i| there_proof(self, &i.from.tx)).collect();
            if from.iter().any(Option::is_none) {
                continue;
            }
            let mut b = vec![2];
            for (n, p) in from.into_iter().flatten().enumerate() {
                let mut one = vec![n as u8];
                p.write(&mut one);
                if b.len() + one.len() <= TELL_MOST {
                    b.extend(one);
                }
            }
            out.push((who, *id, b));
            shown.push((*id, *last));
        }
        for (id, b) in told {
            self.parts.get_mut(&id).expect("just seen").told = Some(b);
        }
        for (id, t) in shown {
            self.parts.get_mut(&id).expect("just seen").shown = Some(t);
        }
        out
    }

    fn mark(&self, what: &str, parts: &[&[u8]]) -> Mark {
        self.account(self.now.unwrap_or(0)).mark(what, parts)
    }

    fn ours(&self, what: &str, parts: &[&[u8]], mark: &Mark) -> bool {
        // An earlier phone may have made it.
        let accounts = self.accounts.iter().rev().map(Account::marks);
        accounts.chain(self.later.iter().copied()).any(|k| same(&keys::mark(&k, what, parts), mark))
    }

    fn tell_again(&mut self, id: &Id) {
        self.parts.get_mut(id).into_iter().for_each(|p| (p.told, p.shown) = (None, None));
    }

    fn hear(&mut self, who: Who, id: &Id, b: &[u8]) -> Result<(), Why> {
        let bad = Err(Why::Bad(Bad::Form));
        let Some(part) = self.parts.get(id).filter(|p| p.who == Some(who)) else { return Err(Why::Unknown) };
        let mut r = Reader(b);
        let mut early = false;
        match r.byte() {
            Some(1) => {
                let Some(p) = Proof::read(&mut r).filter(|_| r.is_empty()) else { return bad };
                match p.check(&self.chain) {
                    Shown::Wrong => return bad,
                    Shown::NotYet => early = true,
                    Shown::In(height) => {
                        let tx = p.tx().expect("it was checked");
                        let txid = tx.id();
                        if !part.txs.contains(&txid) {
                            // A version that we haven't heard of. It counts if it pays the same.
                            let pays = tx.outs.iter().any(|o| o.script == part.script && o.value == part.amount);
                            if part.kind != Kind::Came
                                || !pays
                                || self.txs.contains_key(&txid)
                                || part.txs.len() >= VERSIONS_MOST
                            {
                                return bad;
                            }
                            self.txs.insert(txid, Known::new(tx, vec![], false, BTreeSet::from([who])));
                            self.parts.get_mut(id).expect("just seen").txs.push(txid);
                        }
                        self.txs.get_mut(&txid).expect("just seen").see(Seen {
                            height,
                            block: p.block,
                            proof: Some(p),
                        });
                        self.count(&txid);
                        self.spread();
                    }
                }
            }
            Some(2) => {
                let last = *part.txs.last().expect("never empty");
                let k = &self.txs[&last];
                let mut proven = k.proven.clone();
                while !r.is_empty() {
                    let (Some(n), Some(p)) = (r.byte().map(usize::from), Proof::read(&mut r)) else { return bad };
                    let (Some(i), Some(c)) = (k.tx.ins.get(n), k.coins.get(n)) else { return bad };
                    let fits = p.tx().is_some_and(|t| t.id() == i.from.tx && t.outs.get(i.from.n as usize) == Some(c));
                    match p.check(&self.chain) {
                        Shown::In(_) if fits => proven[n] = Some(p.block),
                        Shown::NotYet if fits => early = true,
                        _ => return bad,
                    }
                }
                self.txs.get_mut(&last).expect("just seen").proven = proven;
            }
            _ => return bad,
        }
        if early {
            self.early.retain(|e| (e.0, e.1, e.2.first()) != (who, *id, b.first()));
            if self.early.iter().filter(|e| e.0 == who).count() < 10 {
                self.early.push((who, *id, b.to_vec()));
            }
        }
        Ok(())
    }

    fn found(&mut self) -> Vec<(Option<Who>, Id, u64)> {
        std::mem::take(&mut self.found)
    }

    fn balance(&self) -> Balance {
        let mut b = Balance::default();
        for (c, _, sure) in self.view().coins() {
            if sure {
                b.have += c.value;
                b.old += if c.old { c.value } else { 0 };
            } else {
                b.coming += c.value;
            }
        }
        b
    }

    fn time(&self) -> u32 {
        self.chain.tip()
    }

    fn caught_up(&self) -> bool {
        self.newest && self.at() == self.chain.tip()
    }

    fn searching(&self) -> bool {
        self.restoring
    }

    fn strange(&mut self) -> bool {
        std::mem::take(&mut self.strange)
    }

    fn old_notes(&mut self) {
        // Addresses that were given out or used since then aren't known here. So it goes on far enough after them.
        if let Some(now) = self.now {
            let paid = self.paid.get(&now).copied().unwrap_or_default();
            let next = Wallet::numbers(&mut self.next, now);
            let before = next[0];
            for i in 0..2 {
                next[i] = (next[i] + 40).min(paid[i] + AHEAD[i] - 1).max(next[i]);
            }
            let from = if self.forgotten.1 == 0 { before } else { self.forgotten.0.min(before) };
            self.forgotten = (from, next[0]);
            self.spread();
        }
        (self.strange, self.newest) = (false, false);
        self.wary = self.chain.tip() + DAY;
    }

    fn forget(&mut self, who: Who) {
        self.theirs.values_mut().filter(|t| t.who == who).for_each(|t| t.used = true);
        self.early.retain(|e| e.0 != who);
    }

    fn notes(&self) -> Notes {
        self.records()
    }
}

fn there_proof<'a>(w: &'a Wallet, tx: &Hash) -> Option<&'a Proof> {
    let k = w.txs.get(tx)?;
    k.seen.iter().find(|s| w.chain.at(s.height) == Some(s.block))?.proof.as_ref()
}
