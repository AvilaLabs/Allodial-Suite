//! What a hostile contact, peer or program can try. In each case the money that is shown has to be there, and nothing is paid that nobody confirmed.

use crate::address::taproot;
use crate::block::{Block, Proof};
use crate::chain::{Chain, Header};
use crate::common::*;
use crate::keys::{Account, Mark, Random};
use crate::net::NET;
use crate::note::Note;
use crate::purse::{Asked, Status};
use crate::rail::{Bad, Id, Rail, State, Want, Why};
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
    (id, request, amount).put(&mut w);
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
