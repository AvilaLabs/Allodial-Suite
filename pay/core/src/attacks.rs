//! What a hostile contact, peer or program can try. In each case the money that is shown has to be there, and nothing is paid that nobody confirmed.

use crate::address::taproot;
use crate::block::{Block, Proof};
use crate::chain::{Chain, Header};
use crate::common::*;
use crate::keys::{Account, Mark, Random};
use crate::net::NET;
use crate::note::Note;
use crate::purse::{Asked, Purpose, Status};
use crate::rail::{Bad, Id, Rail, State, Want, Why};
use crate::tab::{read_some, write_some, Entry, Marks, One, Tab, ROW_MOST};
use crate::tx::{put_bytes, sighash, Hash, In, Out, Point, Tx};
use crate::wallet::{write_body, Wallet};
use suite_core::wire::Writer;

/// Mallory writes everything by hand, with keys that are nobody else's.
struct Mallory {
    account: Account,
    n: u32,
}

impl Mallory {
    fn new() -> Mallory {
        Mallory { account: Account::new(&seed(2), 0), n: 0 }
    }

    fn key(&self, n: u32) -> [u8; 32] {
        self.account.address(false, n)
    }

    /// A transaction that spends these coins of Mallory's, which may not exist, with signatures that fit.
    fn tx(&mut self, coins: &[(Point, u64, u32)], outs: Vec<Out>, f: impl Fn(&mut Tx)) -> (Tx, Vec<Out>) {
        let input = |c: &(Point, u64, u32)| In { from: c.0, script: vec![], sequence: 0xffff_fffd, witness: vec![] };
        let mut tx = Tx { version: 2, ins: coins.iter().map(input).collect(), outs, lock: 0 };
        f(&mut tx);
        let from: Vec<Out> = coins.iter().map(|c| Out { value: c.1, script: taproot(&self.key(c.2)) }).collect();
        for (n, c) in coins.iter().enumerate() {
            let hash = sighash(&tx, &from, n, 0).unwrap();
            tx.ins[n].witness = vec![self.account.sign(false, c.2, &hash, &mut |b| b.fill(3)).to_vec()];
        }
        (tx, from)
    }

    fn nothing(&mut self) -> Point {
        self.n += 1;
        Point { tx: crate::tx::twice(&self.n.to_le_bytes()), n: 0 }
    }
}

/// With the mark that Ben gave out for the first address in it.
fn body(tx: &Tx, coins: &[Out]) -> Vec<u8> {
    write_body(tx, coins, &mark_of(&tx.outs[0].script[2..]))
}

fn mark_of(key: &[u8]) -> Mark {
    Account::new(&seed(1), 0).mark("allodial-suite/v0/pay/given", &[key])
}

fn payment(kind: u8, id: Id, request: Option<Id>, amount: u64, body: &[u8]) -> Vec<u8> {
    let mut w = Writer::default();
    w.raw(&[kind, 1]);
    (id, (request.map_or(Purpose::Nothing, Purpose::Request), Mark::default()), amount).put(&mut w);
    (String::new(), body.to_vec()).put(&mut w);
    w.0
}

fn more(id: Id, body: Vec<u8>) -> Vec<u8> {
    let mut w = Writer::default();
    w.raw(&[7, 1]);
    (id, body).put(&mut w);
    w.0
}

fn addresses(keys: &[[u8; 32]]) -> Vec<u8> {
    let mut w = Writer::default();
    w.raw(&[1, 1]);
    let body: Vec<u8> = keys.iter().flat_map(|k| [&k[..], &[7; 8]].concat()).collect();
    (false, body).put(&mut w);
    w.0
}

/// Ana paid Ben, and then Ben lost the phone. Anybody can see her payment in the chain, but only she can say that it was hers.
#[test]
fn a_payment_of_somebody_else_after_a_lost_phone() {
    for blocks in [1, 4] {
        let mut t = Two::rich(100_000);
        let id = t.a.pay(1, 20_000).unwrap();
        t.talk();
        t.mine(blocks);
        let tx = t.w.all_txs().into_iter().find(|t| t.outs.iter().any(|o| o.value == 20_000)).unwrap();
        let from =
            |i: &In| t.w.all_txs().into_iter().find(|t| t.id() == i.from.tx).unwrap().outs[i.from.n as usize].clone();
        let coins: Vec<Out> = tx.ins.iter().map(from).collect();
        let wallet = Wallet::restore(&seed(1), Some(1), Chain::default());
        t.b = Person::with("Ben", 1, wallet, 2);
        let mut r = t.b.random();
        t.b.purse.contact(1, true, &mut r);
        t.b.purse.contact(2, true, &mut r);
        t.b.sync(&t.w);
        // Mallory is faster than Ana.
        for (n, mark) in
            [[0; 8], Account::new(&seed(2), 0).mark("allodial-suite/v0/pay/given", &[&tx.outs[0].script[2..]])]
                .into_iter()
                .enumerate()
        {
            let claim = payment(6, [n as u8; 16], None, 20_000, &write_body(&tx, &coins, &mark));
            assert_eq!(t.b.heard(2, &claim), Err(Why::Bad(Bad::Address)));
        }
        assert!(t.b.purse.payments().all(|p| p.1.who != Some(2) || p.1.refused.is_some()));
        t.b.write();
        for (n, who, b) in t.b.purse.out() {
            if who == 1 {
                let _ = t.a.heard(1, &b);
            }
            t.b.purse.handed(n);
        }
        t.talk();
        t.sync();
        assert_eq!(t.b.purse.payment(&id).map(|p| p.who), Some(Some(1)));
        assert_eq!(t.b.have(), t.b.truth(&t.w));
    }
}

/// Ben's wallet, and the addresses that he gave to Mallory, who is number 1, and to Cleo, who is number 2.
fn ben() -> (World, Person, Vec<[u8; 32]>, Vec<[u8; 32]>) {
    let w = World::new();
    let mut b = Person::new("Ben", 1, &w);
    let mut r = b.random();
    b.purse.contact(1, false, &mut r);
    b.purse.contact(2, false, &mut r);
    b.purse.tend(&mut r);
    b.write();
    let a = Account::new(&seed(1), 0);
    let keys: Vec<[u8; 32]> = (0..8).map(|n| a.address(false, n)).collect();
    let out = b.purse.out();
    assert_eq!((out[0].1, out[1].1), (1, 2));
    let ends = |n: usize, k: &[u8; 32]| out[n].2.ends_with(&[&k[..], &mark_of(k)].concat());
    assert!(ends(0, &keys[3]) && ends(1, &keys[7]));
    (w, b, keys[..4].to_vec(), keys[4..].to_vec())
}

fn to(key: &[u8; 32], value: u64) -> Out {
    Out { value, script: taproot(key) }
}

#[test]
fn money_that_does_not_exist() {
    let (mut w, mut b, mine, _) = ben();
    let mut m = Mallory::new();
    let coin = (m.nothing(), 50_000, 0);
    let (tx, from) = m.tx(&[coin], vec![to(&mine[0], 40_000)], |_| ());
    b.heard(1, &payment(6, [1; 16], None, 40_000, &body(&tx, &from))).unwrap();
    let not = |stuck| Some(Status::Is(State::OnItsWay { checked: false, stuck }));
    assert_eq!(b.purse.status(&[1; 16]), not(false), "it can't be told apart yet, and that is said");
    assert_eq!(b.have(), 0);
    w.mine(6);
    b.sync(&w);
    assert_eq!((b.purse.status(&[1; 16]), b.have()), (not(true), 0));
    // A real transaction that isn't the one with the coin is no proof for it.
    let id = w.fund(&m.key(9), 50_000);
    w.mine(1);
    b.sync(&w);
    let block = block_with(&w, &id);
    let mut p = vec![2, 0];
    block.proof(1).write(&mut p);
    assert!(b.heard(1, &more([1; 16], p)).is_err());
    let mut p = vec![1];
    block.proof(1).write(&mut p);
    assert!(b.heard(1, &more([1; 16], p)).is_err(), "it doesn't pay Ben");
    assert_eq!((b.purse.status(&[1; 16]), b.have()), (not(true), 0));
}

fn block_with(w: &World, tx: &Hash) -> Block {
    let h = w.in_chain(tx).unwrap();
    w.block(h)
}

#[test]
fn payments_that_are_wrong() {
    let (w, mut b, mine, cleo) = ben();
    let mut m = Mallory::new();
    let mut n = 0u8;
    let mut try_it = |amount: u64, tx: &Tx, from: &[Out], why: Bad| {
        n += 1;
        let r = b.heard(1, &payment(6, [n; 16], None, amount, &body(tx, from)));
        assert_eq!(r, Err(Why::Bad(why)), "number {n}");
        assert_eq!(b.purse.status(&[n; 16]), Some(Status::Refused(why)));
        assert_eq!((b.have(), b.purse.rail.balance().coming), (0, 0));
    };
    let c = (m.nothing(), 50_000, 0);
    let out = vec![to(&mine[0], 40_000)];
    let (tx, from) = m.tx(&[c], out.clone(), |_| ());
    try_it(45_000, &tx, &from, Bad::Amount);
    try_it(39_999, &tx, &from, Bad::Amount);
    // A lie about the coins makes the signature wrong.
    try_it(40_000, &tx, &[to(&m.key(0), 60_000)], Bad::Signature);
    try_it(40_000, &tx, &[to(&m.key(1), 50_000)], Bad::Signature);
    let mut other = tx.clone();
    other.outs[0].value = 41_000;
    try_it(41_000, &other, &from, Bad::Signature);
    // Somebody else's address, one of nobody, two at once, and one for change.
    let change = Account::new(&seed(1), 0).address(true, 0);
    for outs in [
        vec![to(&cleo[0], 40_000)],
        vec![to(&m.key(5), 40_000)],
        vec![to(&mine[0], 20_000), to(&mine[1], 20_000)],
        vec![to(&change, 40_000)],
    ] {
        let (tx, from) = m.tx(&[c], outs, |_| ());
        try_it(40_000, &tx, &from, Bad::Address);
    }
    // It can't be final for a long time.
    let tip = w.tip();
    for f in [
        &(|t: &mut Tx| t.lock = tip + 1) as &dyn Fn(&mut Tx),
        &|t| t.lock = 1,
        &|t| t.lock = 1_900_000_000,
        &|t| t.ins[0].sequence = 144,
        &|t| t.ins[0].sequence = 1 << 22 | 5,
    ] {
        let (tx, from) = m.tx(&[c], out.clone(), f);
        try_it(40_000, &tx, &from, Bad::Later);
    }
    let (tx, from) = m.tx(&[c], out.clone(), |t| t.version = 1);
    try_it(40_000, &tx, &from, Bad::Form);
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 49_999)], |_| ());
    try_it(49_999, &tx, &from, Bad::Fee);
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 60_000)], |_| ());
    try_it(60_000, &tx, &from, Bad::Amount);
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 200)], |_| ());
    try_it(200, &tx, &from, Bad::Amount);
    // Something added to the signature.
    let (mut tx, from) = m.tx(&[c], out, |_| ());
    tx.ins[0].witness.push(vec![0x50, 1]);
    try_it(40_000, &tx, &from, Bad::Form);
}

#[test]
fn one_payment_shown_as_two() {
    let (_, mut b, mine, _) = ben();
    let mut m = Mallory::new();
    let (c, d) = ((m.nothing(), 50_000, 0), (m.nothing(), 50_000, 0));
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 40_000)], |_| ());
    b.heard(1, &payment(6, [1; 16], None, 40_000, &body(&tx, &from))).unwrap();
    b.heard(1, &payment(6, [1; 16], None, 40_000, &body(&tx, &from))).unwrap();
    let mut try_it = |id: u8, amount: u64, tx: &Tx, from: &[Out], why: Bad| {
        assert_eq!(b.heard(1, &payment(6, [id; 16], None, amount, &body(tx, from))), Err(Why::Bad(why)));
        assert_eq!(b.purse.rail.balance().coming, 40_000);
    };
    try_it(2, 40_000, &tx, &from, Bad::Address);
    let (tx, from) = m.tx(&[c], vec![to(&mine[1], 40_000)], |_| ());
    try_it(3, 40_000, &tx, &from, Bad::SameCoins);
    let (tx, from) = m.tx(&[d], vec![to(&mine[0], 40_000)], |_| ());
    try_it(4, 40_000, &tx, &from, Bad::Address);
    // A new version with other coins, with another amount, or to another address.
    try_it(1, 40_000, &tx, &from, Bad::Unrelated);
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 30_000)], |_| ());
    try_it(1, 30_000, &tx, &from, Bad::Unrelated);
    let (tx, from) = m.tx(&[c], vec![to(&mine[1], 40_000)], |_| ());
    try_it(1, 40_000, &tx, &from, Bad::Unrelated);
    // Somebody else can't touch it.
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 40_000)], |t| t.ins[0].sequence -= 1);
    assert!(b.heard(2, &payment(6, [1; 16], None, 40_000, &body(&tx, &from))).is_err());
    let mut back = vec![9];
    back.extend([1; 16]);
    b.heard(2, &back).unwrap();
    assert!(matches!(b.purse.status(&[1; 16]), Some(Status::Is(State::OnItsWay { .. }))));
}

/// The headers of the chain don't come from contacts. So a block that Mallory made up proves nothing, however good it looks.
#[test]
fn a_block_that_somebody_made_up() {
    let (w, mut b, mine, _) = ben();
    let mut m = Mallory::new();
    let c = (m.nothing(), 50_000, 0);
    let (tx, from) = m.tx(&[c], vec![to(&mine[0], 40_000)], |_| ());
    b.heard(1, &payment(6, [1; 16], None, 40_000, &body(&tx, &from))).unwrap();
    let first = w.block(w.tip()).txs[0].clone();
    let txs = vec![first, tx];
    let tip = w.block(w.tip()).header;
    let header = crate::chain::tests::mine(&tip, NET.easiest, tip.time() + 1, crate::block::root(&txs));
    let mut p = vec![1];
    Block { header, txs }.proof(1).write(&mut p);
    for _ in 0..20 {
        b.heard(1, &more([1; 16], p.clone())).unwrap();
    }
    assert!(matches!(b.purse.status(&[1; 16]), Some(Status::Is(State::OnItsWay { checked: false, .. }))));
    assert_eq!(b.have(), 0);
    b.write();
    assert!(b.disk["pay/w"].len() < 3_000, "and it doesn't pile up");
}

#[test]
fn addresses_that_are_not_theirs() {
    let (_, mut b, mine, _) = ben();
    let m = Mallory::new();
    b.heard(2, &addresses(&[m.key(7)])).unwrap();
    // Ben's own, one that Cleo gave, one that is no point, and one that is right.
    let mut off = [0; 32];
    off[31] = 5;
    b.heard(1, &addresses(&[mine[0], m.key(7), off])).unwrap();
    assert!(!b.purse.rail.ready(1) && b.purse.rail.ready(2));
    b.heard(1, &addresses(&[m.key(1)])).unwrap();
    assert!(b.purse.rail.ready(1));
    assert!(b.heard(1, &addresses(&vec![m.key(2); 13])).is_err());
    let mut half = addresses(&[m.key(3)]);
    half.pop();
    assert!(b.heard(1, &half).is_err());
}

#[test]
fn more_than_anybody_can_read() {
    let (_, mut b, mine, _) = ben();
    let mut m = Mallory::new();
    let ask = |n: u8| {
        let mut w = Writer::default();
        w.byte(2);
        ([n; 16], 1_000u64, "x".repeat(5_000)).put(&mut w);
        w.0
    };
    let good = (0..40).filter(|n| b.heard(1, &ask(*n)).is_ok()).count();
    assert_eq!(good, 20);
    assert!(b.purse.requests().all(|(_, q)| q.note.len() == 200));
    // Cleo still can ask.
    b.heard(2, &ask(200)).unwrap();
    let c = m.nothing();
    for n in 0..200u8 {
        let (tx, from) = m.tx(&[(c, 50_000, 0)], vec![to(&mine[1], 40_000)], |_| ());
        let _ = b.heard(1, &payment(6, [n; 16], None, 40_000 + u64::from(n), &body(&tx, &from)));
    }
    assert_eq!(b.purse.payments().count(), 40);
    // Asking what Ben knows, again and again.
    b.write();
    let before = b.purse.out().len();
    for n in 0..50 {
        let _ = b.heard(1, &[&[10][..], &[n; 16]].concat());
    }
    b.write();
    assert!(b.purse.out().len() < before + 20);
    // The addresses don't run out either.
    assert!(b.purse.rail.asks(true).filters.is_none());
}

/// Mallory pays with coins that don't exist, to get new addresses again and again.
#[test]
fn addresses_do_not_run_out() {
    let (_, mut b, mine, _) = ben();
    let mut m = Mallory::new();
    let mut keys = mine;
    let mut got = 0;
    let mut used = std::collections::BTreeSet::new();
    while let Some(k) = keys.pop() {
        got += 1;
        used.insert(k);
        let c = (m.nothing(), 50_000, 0);
        let (tx, from) = m.tx(&[c], vec![to(&k, 40_000)], |_| ());
        b.heard(1, &payment(6, [got; 16], None, 40_000, &body(&tx, &from))).unwrap();
        b.write();
        for (n, who, r) in b.purse.out() {
            if who == 1 && r[0] == 1 && got > 0 {
                let each =
                    r[r.len() % 40..].as_chunks::<40>().0.iter().map(|k| -> [u8; 32] { k[..32].try_into().unwrap() });
                keys.extend(each.filter(|k| b.keys.contains(k) && !used.contains(k)));
            }
            b.purse.handed(n);
        }
        keys.sort_unstable();
        keys.dedup();
        assert!(got < 50);
    }
    assert!(got <= 16, "{got}");
}

/// A payment says which request it is for. It has to be one that was made to them, and as much as was asked for.
#[test]
fn a_small_payment_for_a_large_request() {
    let (_, mut b, mine, cleo) = ben();
    let mut m = Mallory::new();
    let request = b.ask(1, 20_000, "");
    let mut pay = |b: &mut Person, id: u8, who: u32, key: &[u8; 32], amount: u64| {
        let c = (m.nothing(), 50_000, 0);
        let (tx, from) = m.tx(&[c], vec![to(key, amount)], |_| ());
        b.heard(who, &payment(6, [id; 16], Some(request), amount, &body(&tx, &from))).unwrap();
    };
    pay(&mut b, 1, 1, &mine[0], 330);
    pay(&mut b, 2, 2, &cleo[0], 20_000);
    assert_eq!(b.purse.asked(&request), Some(Asked::Open));
    pay(&mut b, 3, 1, &mine[1], 20_000);
    assert_eq!(b.purse.asked(&request), Some(Asked::Paid([3; 16])));
    pay(&mut b, 4, 1, &mine[2], 20_000);
    assert!(b.purse.payment(&[4; 16]).unwrap().double && !b.purse.payment(&[3; 16]).unwrap().double);
}

/// Mallory says that Ben has paid.
#[test]
fn a_contact_who_invents_what_we_paid() {
    let mut t = Two::rich(100_000);
    let request = t.b.ask(1, 20_000, "");
    t.talk();
    let mut m = Mallory::new();
    let c = (m.nothing(), 50_000, 0);
    let (tx, from) = m.tx(&[c], vec![to(&m.key(1), 20_000)], |_| ());
    let r = t.a.heard(1, &payment(11, [7; 16], Some(request), 20_000, &body(&tx, &from)));
    assert_eq!(r, Err(Why::Bad(Bad::Signature)));
    assert_eq!(t.a.purse.asked(&request), Some(Asked::Open));
    assert!(t.a.purse.payment(&[7; 16]).is_none());
    // A payment of ours that they refuse although it is right can't be paid again.
    let id = t.a.act(Want::Pay { who: 1, amount: 20_000 }, 2_000, Some(request)).unwrap();
    let mut no = vec![8];
    no.extend(id);
    no.push(4);
    t.a.heard(1, &no).unwrap();
    assert_eq!(t.a.purse.payment(&id).unwrap().refused, Some(Bad::Signature));
    assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Over));
    // Nor can they put something of theirs under the number of our payment, or say that ours was taken back.
    let theirs = body(&tx, &from);
    assert!(t.a.heard(1, &payment(6, id, None, 20_000, &theirs)).is_err());
    t.a.heard(1, &[&[9][..], &id].concat()).unwrap();
    assert!(matches!(t.a.purse.status(&id), Some(Status::Is(State::OnItsWay { .. }))));
}

/// One of two peers leaves out what is Ben's, or sends something else.
#[test]
fn a_peer_that_hides_something() {
    let (mut w, mut b, _, _) = ben();
    let k = Account::new(&seed(1), 0).address(false, 2);
    let id = w.fund(&k, 30_000);
    w.mine(1);
    let tip = w.tip();
    b.purse.rail.headers(&[w.block(tip).header.0], u64::MAX / 2).unwrap();
    let empty: &[u8] = &[0];
    let right = w.filter(tip);
    assert!(!b.purse.rail.filters(tip + 1, &[empty]) && !b.purse.rail.filters(tip, &[]));
    assert!(!b.purse.rail.filters(tip, &[empty, &right]), "one honest peer is enough");
    let asks = b.purse.rail.asks(true);
    assert_eq!((asks.block, asks.filters), (Some(w.best[tip as usize]), None));
    // The block has to be the right one, with all that is in it.
    let mut raw = block_with(&w, &id).write();
    assert!(!b.purse.rail.block(&w.block(1).write()[..90]));
    let last = raw.len() - 5;
    raw[last] ^= 1;
    assert!(!b.purse.rail.block(&raw));
    let mut less = block_with(&w, &id);
    less.txs.pop();
    assert!(!b.purse.rail.block(&less.write()));
    assert_eq!(b.have(), 0);
    assert!(b.purse.rail.block(&block_with(&w, &id).write()));
    assert_eq!(b.have(), 30_000);
    // Rubbish instead of a filter costs a look into the block, and hides nothing.
    w.mine(1);
    b.purse.rail.headers(&[w.block(tip + 1).header.0], u64::MAX / 2).unwrap();
    assert!(!b.purse.rail.filters(tip + 1, &[&[0xfd, 1]]));
    assert!(b.purse.rail.asks(true).block.is_some());
    // Headers without work, or that belong to nothing.
    let mut h = w.block(tip + 1).header;
    h.0[72] = 0;
    assert!(b.purse.rail.headers(&[h.0], u64::MAX / 2).is_err());
    assert!(b.purse.rail.headers(&[[7; 80]], u64::MAX / 2).is_err());
    assert_eq!(b.purse.rail.chain.tip(), tip + 1);
}

/// Whatever comes, nothing stops the program, and no money appears or goes.
#[test]
fn rubbish_from_a_contact() {
    let mut t = Two::rich(100_000);
    let ask = t.b.ask(1, 9_000, "Tea");
    t.talk();
    t.a.pay(1, 20_000).unwrap();
    t.a.write();
    let mut all: Vec<Vec<u8>> = t.a.purse.out().into_iter().map(|o| o.2).collect();
    t.talk();
    t.w.mine(1);
    t.a.sync(&t.w);
    t.a.write();
    all.extend(t.a.purse.out().into_iter().map(|o| o.2));
    all.extend((1..13u8).map(|k| [&[k][..], &ask, &[1; 40]].concat()));
    assert!(all.len() > 13, "{}", all.len());
    let have = (t.a.have(), t.b.have());
    let mut d = Dice(5);
    for n in 0..6_000 {
        let mut b = all[d.below(all.len())].clone();
        for _ in 0..1 + d.below(3) {
            match d.below(4) {
                0 => b.truncate(d.below(b.len() + 1)),
                1 => b.push(d.next() as u8),
                _ if b.is_empty() => {}
                _ => {
                    let i = d.below(b.len().min(if n % 2 == 0 { 40 } else { 9_999 }));
                    b[i] = d.next() as u8;
                }
            }
        }
        let p = if n % 3 == 0 { &mut t.a } else { &mut t.b };
        let _ = p.heard(1, &b);
        assert!(b == all[0] || t.a.have() == have.0 && t.b.have() == have.1, "{n}");
    }
    t.b.restart();
    t.b.purse.are_written(&[]);
    let mut r = t.b.random();
    let random: Random = &mut r;
    t.b.purse.tend(random);
    let mut raw = vec![];
    put_bytes(&mut raw, &[1]);
    assert!(Proof::read(&mut suite_core::wire::Reader(&raw)).is_none());
    assert_ne!(Header([0; 80]).id(), [0; 32]);
}

// ---- the tab ----

/// A part of a row, written by hand.
fn row(round: u32, yours: bool, from: u32, before: [u8; 32], ones: &[One]) -> Vec<u8> {
    let mut w = Writer::default();
    (13u8, round, yours).put(&mut w);
    (false, from, before).put(&mut w);
    write_some(ones).put(&mut w);
    w.0
}

fn one(n: u8, what: Entry) -> One {
    One { id: [n; 8], what, mark: [n; 8], got: 0 }
}

fn debt(n: u8, amount: u64) -> One {
    one(n, Entry::Line { to_me: true, amount, note: "Lunch".into(), at: 5 })
}

fn empty(round: u32) -> [u8; 32] {
    Tab::new(round).mine.end().1
}

/// Ben, who has said that up to 50,000 are fine with Mallory, and with Cleo.
fn ben_with_tabs() -> Person {
    let (_, mut b, _, _) = ben();
    b.purse.person(1, [1; 32]);
    b.purse.person(2, [3; 32]);
    b.limit(1, 50_000).unwrap();
    b.limit(2, 50_000).unwrap();
    for who in [1, 2] {
        b.heard(who, &row(0, false, 0, empty(0), &[one(0, Entry::Limit(50_000))])).unwrap();
    }
    b
}

fn after(b: &Person, who: u32) -> (u32, [u8; 32]) {
    b.purse.tab(who).unwrap().ends()[1]
}

fn next(b: &mut Person, ones: &[One]) -> Result<(), Why> {
    let (n, h) = after(b, 1);
    b.heard(1, &row(0, false, n, h, ones))
}

#[test]
fn lines_that_are_wrong() {
    let mut b = ben_with_tabs();
    next(&mut b, &[debt(1, 4_000)]).unwrap();
    assert_eq!(b.purse.owed(1), Some(-4_000));
    let was = after(&b, 1);
    let long = Entry::Line { to_me: true, amount: 5, note: "x".repeat(121), at: 5 };
    for bad in [debt(2, 0), debt(2, 100_000_001), one(2, long), one(2, Entry::Before { to_me: true, amount: u64::MAX })]
    {
        assert_eq!(next(&mut b, &[bad]), Err(Why::Bad(Bad::Form)));
    }
    // The same line written in another way would have another hash. Here the number 1 has a byte too many.
    let mut w = Writer(row(0, false, was.0, was.1, &[]));
    w.0.pop();
    [&[4u8][..], &[2; 8], &[2, 0x81, 0], &[2; 8]].concat().put(&mut w);
    let raw = w.0;
    assert_eq!(b.heard(1, &raw), Err(Why::Bad(Bad::Form)));
    // Something cut off, and something added.
    let good = row(0, false, was.0, was.1, &[debt(2, 700)]);
    for n in 0..good.len() {
        assert!(b.heard(1, &good[..n]).is_err());
    }
    assert!(b.heard(1, &[&good[..], &[0]].concat()).is_err());
    assert_eq!((after(&b, 1), b.purse.owed(1)), (was, Some(-4_000)));
    // The same number for two lines, and a line that takes the place of the first.
    next(&mut b, &[debt(1, 9_000)]).unwrap();
    assert_eq!(b.purse.owed(1), Some(-4_000));
    b.heard(1, &row(0, false, 1, *b.purse.tab(1).unwrap().theirs.hash(1).unwrap(), &[debt(1, 30_000)])).unwrap();
    assert_eq!(b.purse.owed(1), Some(-4_000));
    // Mallory's lines are Mallory's. They aren't in Cleo's tab, and Ben can still say no.
    assert_eq!(b.purse.owed(2), Some(0));
    b.word(1, false, [1; 8], false).unwrap();
    assert_eq!(b.purse.owed(1), Some(0));
    // Whoever says "gone through" is bound by it alone.
    next(&mut b, &[debt(3, 40_000), one(4, Entry::Through(100))]).unwrap();
    b.word(1, false, [3; 8], false).unwrap();
    assert_eq!(b.purse.owed(1), Some(0));
}

#[test]
fn a_newer_program() {
    let mut b = ben_with_tabs();
    next(&mut b, &[debt(1, 4_000)]).unwrap();
    next(&mut b, &[one(2, Entry::Other(77, vec![1, 2, 3]))]).unwrap();
    assert_eq!((b.purse.owed(1), b.purse.tab(1).unwrap().lines()), (None, None));
    assert_eq!(b.line(1, true, 5), Err(Why::Unsure));
    b.write();
    b.restart();
    assert_eq!(b.purse.owed(1), None);
    assert!(b.purse.listed().iter().all(|l| l.0 != 1), "no sum goes into the list");
}

#[test]
fn tabs_out_of_nowhere() {
    let mut b = ben_with_tabs();
    for round in [2, 5, 999, u32::MAX] {
        assert!(b.heard(1, &row(round, false, 0, empty(round), &[one(1, Entry::Limit(5))])).is_err());
    }
    // The next one is only a wish until Ben agrees, and there is no second one after it.
    next(&mut b, &[debt(1, 4_000)]).unwrap();
    let wish = [one(1, Entry::Before { to_me: true, amount: 45_000 }), one(2, Entry::Limit(50_000))];
    b.heard(1, &row(1, false, 0, empty(1), &wish)).unwrap();
    assert!(b.heard(1, &row(2, false, 0, empty(2), &wish)).is_err());
    assert_eq!((b.purse.tab(1).unwrap().round, b.purse.owed(1)), (0, Some(-4_000)));
    assert_eq!(b.next(1, -45_000), Err(Why::Changed), "Ben's own number is another");
    b.line(1, true, 1_000).unwrap();
    // Mallory agrees to the right one, and changes it afterwards.
    b.next(1, -3_000).unwrap();
    let (n, h) = b.purse.next_tab(1).unwrap().ends()[1];
    b.heard(1, &row(1, false, n, h, &[one(3, Entry::Before { to_me: true, amount: 3_000 })])).unwrap();
    assert_eq!((b.purse.tab(1).unwrap().round, b.purse.owed(1)), (1, Some(-3_000)));
    let (n, h) = after(&b, 1);
    b.heard(1, &row(1, false, n, h, &[one(4, Entry::Before { to_me: true, amount: 45_000 })])).unwrap();
    assert_eq!(b.purse.owed(1), Some(-3_000));
}

/// Mallory has other rows each time, to make Ben send his again and again.
#[test]
fn rows_again_and_again() {
    let mut b = ben_with_tabs();
    for n in 0..200 {
        b.line(1, n % 2 == 0, 1_000).unwrap();
    }
    b.write();
    b.purse.out().into_iter().for_each(|o| b.purse.handed(o.0));
    let mut have = Writer::default();
    (14u8, 0u32, true).put(&mut have);
    ((1u32, [7u8; 32]), (1u32, [7u8; 32])).put(&mut have);
    for _ in 0..1_000 {
        let _ = b.heard(1, &have.0);
        let _ = b.heard(1, &row(0, false, 0, [8; 32], &[]));
        let _ = b.heard(1, &row(0, true, 900, [8; 32], &[]));
    }
    b.write();
    assert!(b.purse.out().len() < 200, "{}", b.purse.out().len());
    assert_eq!(b.purse.owed(1), Some(0));
    // More than fits.
    let many: Vec<One> = (0..250).map(|n| debt(n as u8, 1)).collect();
    let mut all = Ok(());
    for _ in 0..100 {
        all = next(&mut b, &many);
    }
    assert_eq!(all, Err(Why::Bad(Bad::TooMany)));
    assert!(after(&b, 1).0 <= 20_200);
}

/// Ben has a new phone, and Mallory gives back what Ben wrote, with changes.
#[test]
fn a_row_that_is_given_back() {
    let mut b = ben_with_tabs();
    for n in 1..5 {
        b.line(1, true, n * 1_000).unwrap();
    }
    b.line(2, false, 9_000).unwrap();
    let ones = |b: &Person, who: u32| {
        let t = b.purse.tab(who).unwrap();
        read_some(&t.mine.parts(0)[0].2).unwrap()
    };
    let (mine, cleo) = (ones(&b, 1), ones(&b, 2));
    let list = b.purse.listed()[0].1;
    let try_it = |who: u32, round: u32, ones: &[One]| {
        let mut n = Person::with("Ben", 1, Wallet::restore(&seed(1), Some(1), Chain::default()), 2);
        n.meet(1, 0, true);
        n.meet(2, 2, true);
        n.purse.person(1, [1; 32]);
        n.sync(&World::new());
        let r = n.heard(who, &row(round, true, 0, empty(round), ones));
        let have = n.purse.tab(who).map_or(0, |t| t.ends()[0].0);
        assert_eq!(n.purse.gave_wrong(who), r.is_err());
        (have, r.is_ok(), n.purse.whole(who, &list)[0])
    };
    assert_eq!(try_it(1, 0, &mine), (5, true, true));
    let mut other = mine.clone();
    other[2].what = Entry::Line { to_me: false, amount: 2_000, note: "Lunch".into(), at: 1000 };
    assert_eq!(try_it(1, 0, &other), (2, false, false), "a line was changed");
    let mut other = mine.clone();
    other.remove(2);
    assert_eq!(try_it(1, 0, &other), (2, false, false), "a line was left out");
    let mut other = mine.clone();
    other.swap(1, 2);
    assert_eq!(try_it(1, 0, &other), (1, false, false), "another order");
    let mut other = mine.clone();
    other.push(debt(9, 40_000));
    assert_eq!(try_it(1, 0, &other), (5, false, true), "one that Ben never wrote");
    assert_eq!(try_it(1, 1, &mine), (0, false, false), "it was another tab");
    assert_eq!(try_it(2, 0, &mine), (0, false, false), "it was with somebody else");
    assert_eq!(try_it(1, 0, &cleo).0, 0);
    // Only at the end nobody can see it from the rows, and the list shows it.
    assert_eq!(try_it(1, 0, &mine[..3]), (3, true, false));
}

/// What a payment was for is said once.
#[test]
fn what_a_payment_was_for() {
    let mut t = Two::rich(200_000);
    t.a.limit(1, 50_000).unwrap();
    t.b.limit(1, 50_000).unwrap();
    t.talk();
    t.a.line(1, true, 20_000).unwrap();
    t.talk();
    let record = |p: &mut Person| {
        p.write();
        p.purse.out().into_iter().map(|o| o.2).find(|r| r[0] == 6).unwrap()
    };
    let id = t.b.settle(1, 20_000, 2_000).unwrap();
    let mut said = record(&mut t.b);
    t.talk();
    t.mine(1);
    assert_eq!(t.a.purse.owed(1), Some(0));
    // The kind of the record and of the rail, and 16 bytes of the number. Then what it is for.
    assert_eq!(said[18..20], [2, 0], "for the first tab");
    said.splice(18..20, [0]);
    t.a.heard(1, &said).unwrap();
    assert_eq!(t.a.purse.owed(1), Some(0), "the first word counts");
    // Ben loses the phone, and Ana says it was for nothing.
    let mut n = Person::with("Ben", 1, Wallet::restore(&seed(1), Some(1), Chain::default()), 2);
    n.meet(1, 0, true);
    n.sync(&t.w);
    said[0] = 11;
    n.heard(1, &said).unwrap();
    assert_eq!(n.purse.payment(&id).unwrap().purpose, Purpose::Unclear);
}

impl Marks for Account {
    fn mark(&self, parts: &[&[u8]]) -> Mark {
        Account::mark(self, "allodial-suite/v0/pay/line", parts)
    }
    fn ours(&self, _: &[&[u8]], _: &Mark) -> bool {
        false
    }
}

/// A row is full. A new tab begins with what is left, when both say the same.
#[test]
fn a_full_row() {
    let mut t = Two::new();
    // Ana's row as she would have written it, given back to her and to Ben.
    let (ana, ben) = (Account::new(&seed(0), 0), [2; 32]);
    let mut full = Tab::new(0);
    full.add(&ana, &ben, [0; 8], Entry::Limit(50_000));
    for n in 1..ROW_MOST as u64 {
        full.add(&ana, &ben, n.to_be_bytes(), Entry::Line { to_me: true, amount: 1, note: "Lunch".into(), at: n });
    }
    let begin = std::time::Instant::now();
    for (from, before, body) in full.mine.parts(0) {
        let ones = read_some(&body).unwrap();
        t.a.heard(1, &row(0, true, from, before, &ones)).unwrap();
        t.b.heard(1, &row(0, false, from, before, &ones)).unwrap();
    }
    println!("two phones take {ROW_MOST} entries: {:?}", begin.elapsed());
    t.b.limit(1, 50_000).unwrap();
    t.talk();
    let begin = std::time::Instant::now();
    let sum = t.a.purse.owed(1).unwrap();
    println!("the sum: {:?}", begin.elapsed());
    let begin = std::time::Instant::now();
    t.a.write();
    println!("looking for what has changed: {:?}", begin.elapsed());
    assert_eq!((sum, t.b.purse.owed(1)), (ROW_MOST as i64 - 1, Some(-sum)));
    assert_eq!((t.a.line(1, true, 5), t.b.line(1, true, 5)), (Err(Why::Over), Err(Why::Over)));
    assert_eq!(t.a.next(1, sum + 1), Err(Why::Changed));
    t.a.next(1, sum).unwrap();
    t.talk();
    assert_eq!(t.a.purse.owed(1), Some(sum), "until Ben agrees nothing changes");
    // Ben says no to one line. Then the number isn't right any more, and he says another.
    t.b.word(1, false, 3u64.to_be_bytes(), false).unwrap();
    assert_eq!(t.b.next(1, -sum), Err(Why::Changed));
    t.b.next(1, 1 - sum).unwrap();
    assert_eq!(t.b.word(1, false, 4u64.to_be_bytes(), false), Err(Why::Over));
    t.talk();
    assert_eq!(t.a.purse.tab(1).unwrap().round, 0);
    t.a.next(1, sum - 1).unwrap();
    t.talk();
    for _ in 0..2 {
        assert_eq!((t.a.purse.tab(1).unwrap().round, t.b.purse.tab(1).unwrap().round), (1, 1));
        assert_eq!((t.a.purse.owed(1), t.b.purse.owed(1)), (Some(sum - 1), Some(1 - sum)));
        t.a.restart();
        t.b.restart();
    }
    t.a.line(1, false, 5).unwrap();
    t.talk();
    assert_eq!(t.b.purse.owed(1), Some(6 - sum));
}
