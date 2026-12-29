//! Two people pay each other, and everything that can happen to a payment happens once.

mod common;
use common::*;
use suite_pay::chain::Chain;
use suite_pay::keys::Account;
use suite_pay::purse::{Asked, Over, Purse, Status};
use suite_pay::rail::{Bad, Cost, Level, Rail, State, Want, Why};
use suite_pay::wallet::Wallet;

fn state(p: &Person, id: &[u8; 16]) -> State {
    p.purse.rail.state(id).unwrap()
}

const WAITS: State = State::OnItsWay { checked: true, stuck: false };

#[test]
fn a_payment_from_beginning_to_end() {
    let mut t = Two::rich(100_000);
    assert_eq!((t.a.have(), t.b.have()), (100_000, 100_000));
    let q = t.a.purse.quote(&Want::Pay { who: 1, amount: 20_000 }, Some(2_000)).unwrap();
    assert_eq!((q.amount(), q.fee(), q.level(), q.change()), (20_000, 308, Level::Fine, 100_000 - 20_308));
    let id = t.a.pay(1, 20_000).unwrap();
    // Nothing goes anywhere before it is written down.
    assert!(t.a.purse.out().is_empty() && t.a.purse.sends().is_empty());
    assert_eq!(t.a.have(), 100_000 - 20_308);
    t.talk();
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (WAITS, WAITS));
    assert_eq!((t.b.have(), t.b.purse.rail.balance().coming), (100_000, 20_000), "not there yet");
    t.mine(1);
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::InBlock(1), State::InBlock(1)));
    assert_eq!(t.b.have(), 120_000);
    t.mine(2);
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::Settled, State::Settled));
    t.check();
}

/// Ben's phone has only the headers. What Ana tells is enough.
#[test]
fn a_proof_is_enough() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.w.mine(1);
    t.a.sync(&t.w);
    t.talk();
    assert_eq!(state(&t.b, &id), WAITS, "a proof for a block that isn't known yet has to wait");
    // Without `all` nothing is looked at besides the headers.
    t.b.purse.rail.headers(&headers(&t), t.w.time.into()).unwrap();
    assert_eq!(state(&t.b, &id), State::InBlock(1));
    assert_eq!(t.b.have(), 120_000);
    let asks = t.b.purse.rail.asks(false);
    assert_eq!((asks.filters, asks.block), (None, None));
}

fn headers(t: &Two) -> Vec<[u8; 80]> {
    let c = chain_of(&t.w);
    (1..=c.tip()).map(|h| c.header(&c.at(h).unwrap()).unwrap().0).collect()
}

/// Ana's phone is off after she has paid.
#[test]
fn the_receiver_finds_it_alone() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.w.mine(3);
    t.b.sync_with(&t.w, false);
    assert_eq!(state(&t.b, &id), State::Settled);
    // And if what she said never came, the money is found all the same.
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.b.sync(&t.w);
    let found: Vec<_> =
        t.b.purse.payments().filter(|p| p.1.found && p.1.who.is_some()).map(|(i, p)| (*i, p.clone())).collect();
    assert_eq!((found.len(), found[0].1.amount, found[0].1.who), (1, 20_000, Some(1)));
    assert_eq!(t.b.have(), 120_000);
    // When it comes after all, it is one payment and not two.
    t.talk();
    assert_eq!(state(&t.b, &id), State::InBlock(1));
    assert!(t.b.purse.payment(&found[0].0).is_none());
    assert_eq!(t.b.have(), 120_000);
    t.a.sync(&t.w);
    t.check();
}

/// The first one gets into a block, and the other phone only ever hears of the second.
#[test]
fn the_receiver_hears_only_of_a_later_version() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.a.purse.out().iter().for_each(|o| t.a.purse.handed(o.0));
    t.a.act(Want::Raise(id), 12_000, None).unwrap();
    t.b.sync(&t.w);
    assert_eq!(t.b.have(), 120_000);
    t.talk();
    assert_eq!((state(&t.b, &id), t.b.have()), (State::InBlock(1), 120_000));
    assert_eq!(t.b.purse.payments().filter(|p| p.1.who.is_some()).count(), 1);
    t.sync();
    t.check();
}

/// Coins from another wallet. The address stays until it is paid, and nobody in a conversation can say that it was theirs.
#[test]
fn coins_from_outside() {
    let mut t = Two::new();
    let one = t.a.purse.rail.outside().unwrap();
    assert_eq!(t.a.purse.rail.outside(), Some(one));
    t.w.fund(&one, 33_000);
    t.w.mine(1);
    t.a.sync(&t.w);
    assert_eq!(t.a.have(), 33_000);
    let two = t.a.purse.rail.outside().unwrap();
    assert_ne!(one, two);
    t.a.write();
    t.a.restart();
    assert_eq!(t.a.purse.rail.outside(), Some(two));
    let found: Vec<_> = t.a.purse.payments().map(|p| (p.1.who, p.1.found, p.1.amount)).collect();
    assert_eq!(found, [(None, true, 33_000)]);
}

/// The first version is in a block, the block goes, and the second gets into the next one. Only then Ben hears of any of it.
#[test]
fn two_versions_are_found_before_anybody_speaks() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.b.sync(&t.w);
    let first = t.w.all_txs().last().unwrap().id();
    t.w.reorganize(1, |x| x.id() == first);
    t.a.sync(&t.w);
    t.a.act(Want::Raise(id), 12_000, None).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.b.sync(&t.w);
    assert_eq!(t.b.have(), 120_000);
    t.talk();
    assert_eq!((state(&t.b, &id), t.b.have()), (State::InBlock(1), 120_000));
    assert_eq!(t.b.purse.payments().filter(|p| p.1.who.is_some()).count(), 1);
}

#[test]
fn asking_paying_and_declining() {
    let mut t = Two::rich(100_000);
    let id = t.b.ask(1, 15_000, "Dinner\u{202e}");
    let other = t.b.ask(1, 7_000, "");
    let third = t.b.ask(1, 8_000, "");
    t.talk();
    let q = t.a.purse.request(&id).unwrap();
    assert_eq!((q.amount, q.note.as_str(), q.mine), (15_000, "Dinner", false));
    assert_eq!(t.b.purse.decline(&id), Err(Why::Over), "one's own can only be withdrawn");
    let pay = Want::Pay { who: 1, amount: 15_000 };
    assert_eq!(t.a.act(Want::Pay { who: 1, amount: 14_000 }, 2_000, Some(id)), Err(Why::Changed));
    let p = t.a.act(pay.clone(), 2_000, Some(id)).unwrap();
    // Nobody can pay it twice, before and after it is written down, and after it has arrived.
    assert_eq!(t.a.act(pay.clone(), 2_000, Some(id)), Err(Why::Over));
    t.talk();
    t.a.restart();
    assert!(t.a.purse.quote_request(&id, None).is_err());
    assert_eq!((t.a.purse.asked(&id), t.b.purse.asked(&id)), (Some(Asked::Paid(p)), Some(Asked::Paid(p))));
    assert_eq!(t.b.purse.withdraw(&id), Err(Why::Over));
    t.mine(3);
    assert_eq!(t.a.act(pay, 2_000, Some(id)), Err(Why::Over));

    t.a.purse.decline(&other).unwrap();
    t.b.purse.withdraw(&third).unwrap();
    t.talk();
    assert_eq!(t.b.purse.request(&other).unwrap().over, Some(Over::Declined));
    assert_eq!(t.a.purse.asked(&third), Some(Asked::Withdrawn));
    assert!(t.a.purse.quote_request(&other, None).is_err() && t.a.purse.quote_request(&third, None).is_err());
    t.check();
}

/// Ben hasn't switched payments on.
#[test]
fn somebody_who_cannot_take_payments_yet() {
    let w = World::new();
    let mut a = Person::new("Ana", 0, &w);
    let mut b = Person::new("Ben", 1, &w);
    let mut r = a.random();
    a.purse.contact(1, false, &mut r);
    a.purse.tend(&mut r);
    let mut t = Two { w, a, b };
    let key = suite_pay::keys::Account::new(&seed(0), 0).address(false, 15);
    t.w.fund(&key, 90_000);
    t.w.mine(1);
    t.a.sync(&t.w);
    assert_eq!(t.a.purse.quote(&Want::Pay { who: 1, amount: 5_000 }, None), Err(Why::NotReady));
    let (one, two) = (
        t.a.purse.wish(1, 5_000, "Coffee", 1000, &mut r).unwrap(),
        t.a.purse.wish(1, 6_000, "", 1000, &mut r).unwrap(),
    );
    assert_eq!(t.a.purse.status(&one), Some(Status::Waiting));
    assert_eq!(t.a.have(), 90_000, "nothing is signed");
    t.a.write();
    let said = t.a.purse.out();
    b = Person::new("Ben", 1, &t.w);
    assert_eq!(b.heard(1, &said[0].2), Err(Why::Unknown));
    // The messenger keeps what came and gives it to the wallet when there is one.
    b.purse.contact(1, false, &mut r);
    t.b = b;
    t.talk();
    assert_eq!((t.a.purse.status(&one), t.b.purse.status(&one)), (Some(Status::Ready), Some(Status::Waiting)));
    t.a.purse.withdraw(&two).unwrap();
    assert_eq!(t.a.act(Want::Pay { who: 1, amount: 6_000 }, 2_000, Some(two)), Err(Why::Over));
    let id = t.a.act(Want::Pay { who: 1, amount: 5_000 }, 2_000, Some(one)).unwrap();
    assert_eq!(id, one);
    assert_eq!(t.a.act(Want::Pay { who: 1, amount: 5_000 }, 2_000, Some(one)), Err(Why::Over));
    t.talk();
    assert_eq!((t.b.purse.status(&one), t.b.purse.status(&two)), (Some(Status::Is(WAITS)), Some(Status::Cancelled)));
    assert_eq!(t.b.purse.payment(&one).unwrap().note, "Coffee");
}

#[test]
fn the_sender_raises_the_fee() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.w.floor = 10_000;
    t.mine(6);
    let stuck = State::OnItsWay { checked: true, stuck: true };
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (stuck, stuck));
    let q = t.a.purse.quote(&Want::Raise(id), Some(12_000)).unwrap();
    assert_eq!((q.amount(), q.fee(), q.more()), (20_000, 154 * 12, 154 * 12 - 308));
    t.a.act(Want::Raise(id), 12_000, None).unwrap();
    assert_eq!(t.a.have(), 80_000 - 154 * 12);
    t.talk();
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (WAITS, WAITS));
    assert_eq!(t.b.purse.rail.balance().coming, 20_000, "one payment and not two");
    t.mine(1);
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::InBlock(1), State::InBlock(1)));
    assert_eq!(t.a.purse.quote(&Want::Raise(id), None), Err(Why::Over));
    t.check();
}

/// The first one gets into a block although there is a second one that pays more.
#[test]
fn an_earlier_version_can_win() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.a.act(Want::Raise(id), 12_000, None).unwrap();
    t.a.write();
    // The network hasn't heard of the second one when the block comes.
    t.w.mine(1);
    t.talk();
    t.sync();
    t.talk();
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::InBlock(1), State::InBlock(1)));
    assert_eq!(t.a.have(), 100_000 - 20_308);
    t.check();
}

/// What came back from the first payment is in the second. So raising the first has to raise the second.
#[test]
fn a_row_of_payments_is_raised_at_its_end() {
    let mut t = Two::rich(100_000);
    t.w.floor = 8_000;
    let one = t.a.pay(1, 20_000).unwrap();
    t.talk();
    let two = t.a.pay(1, 30_000).unwrap();
    t.talk();
    assert!(t.w.pool.len() == 2);
    t.mine(1);
    assert_eq!((state(&t.a, &one), state(&t.a, &two)), (WAITS, WAITS));
    let before = t.a.have();
    let q = t.a.purse.quote(&Want::Raise(one), Some(9_000)).unwrap();
    t.a.act(Want::Raise(one), 9_000, None).unwrap();
    assert_eq!(before - t.a.have(), q.more());
    t.talk();
    t.mine(1);
    for p in [&t.a, &t.b] {
        assert_eq!((state(p, &one), state(p, &two)), (State::InBlock(1), State::InBlock(1)), "{}", p.name);
    }
    t.check();
}

#[test]
fn the_receiver_pulls_it_along() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.w.floor = 10_000;
    t.mine(2);
    let q = t.b.purse.quote(&Want::Raise(id), Some(10_000)).unwrap();
    // One coin and one output for the second, and what the first is short of.
    assert_eq!(q.fee(), (111 + 154) * 10 - 308);
    t.b.act(Want::Raise(id), 10_000, None).unwrap();
    t.talk();
    assert_eq!(t.b.have(), 100_000, "it isn't here before the block");
    // Once more, since it is still not enough.
    t.w.floor = 15_000;
    t.mine(1);
    t.b.act(Want::Raise(id), 16_000, None).unwrap();
    t.talk();
    t.mine(1);
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::InBlock(1), State::InBlock(1)));
    assert_eq!(t.b.have(), 120_000 - ((111 + 154) * 16 - 308));
    t.check();
}

#[test]
fn taking_back_what_is_stuck() {
    let mut t = Two::rich(100_000);
    let request = t.b.ask(1, 20_000, "");
    t.talk();
    t.w.floor = 10_000;
    let id = t.a.act(Want::Pay { who: 1, amount: 20_000 }, 2_000, Some(request)).unwrap();
    t.talk();
    assert_eq!(t.a.act(Want::TakeBack(id), 12_000, None), Err(Why::NotStuck));
    t.mine(6);
    t.a.act(Want::TakeBack(id), 12_000, None).unwrap();
    t.talk();
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::TakingBack, State::TakingBack));
    assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Over), "the first could still arrive");
    t.mine(1);
    let gone = |finally| State::TakenBack { finally };
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (gone(false), gone(false)));
    assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Over), "one block could go away again");
    t.mine(2);
    assert_eq!((state(&t.a, &id), state(&t.b, &id)), (gone(true), gone(true)));
    t.w.floor = 0;
    let again = t.a.act(Want::Pay { who: 1, amount: 20_000 }, 2_000, Some(request)).unwrap();
    t.talk();
    t.mine(3);
    assert_eq!((state(&t.b, &again), t.b.have()), (State::Settled, 120_000));
    t.check();
}

/// Ana's program is another one. It takes the money back and says nothing.
#[test]
fn taken_back_without_a_word() {
    let mut t = Two::rich(100_000);
    t.w.floor = 5_000;
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.mine(6);
    let q = Want::TakeBack(id);
    t.a.act(q, 12_000, None).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.b.sync(&t.w);
    assert_eq!(state(&t.b, &id), State::TakenBack { finally: false });
    assert_eq!((t.b.have(), t.b.purse.rail.balance().coming), (100_000, 0));
    // The block goes away, and the first payment is what gets into the next one.
    let back = t.w.all_txs().last().unwrap().id();
    t.w.reorganize(1, |x| x.id() == back);
    t.b.sync(&t.w);
    assert!(matches!(state(&t.b, &id), State::OnItsWay { .. }));
}

#[test]
fn a_chain_that_changes() {
    let mut t = Two::rich(100_000);
    let id = t.a.pay(1, 20_000).unwrap();
    t.talk();
    t.mine(2);
    assert_eq!(state(&t.b, &id), State::InBlock(2));
    let b = t.b.pay(1, 110_000).unwrap();
    t.talk();
    // Both blocks go, and what was in them isn't taken again at once.
    let kept: Vec<_> = t.w.all_txs();
    t.w.reorganize(2, |x| x.ins[0].sequence < u32::MAX);
    t.sync();
    assert!(matches!(state(&t.b, &id), State::OnItsWay { .. }));
    assert_eq!(t.b.have(), 0, "what it paid with isn't there, and neither is what came back");
    // Everybody gives it to the network again.
    t.talk();
    t.mine(1);
    assert_eq!(
        (state(&t.a, &id), state(&t.b, &id), state(&t.a, &b)),
        (State::InBlock(1), State::InBlock(1), State::InBlock(1))
    );
    assert!(kept.len() > 3);
    t.mine(2);
    t.check();
    assert_eq!(state(&t.b, &b), State::Settled);
}

/// The phone is gone, and there is nothing but the words.
#[test]
fn the_words_bring_the_money_back() {
    let mut t = Two::rich(100_000);
    t.b.pay(1, 30_000).unwrap();
    t.talk();
    t.mine(1);
    t.a.pay(1, 45_000).unwrap();
    t.talk();
    t.mine(3);
    let had = t.a.have();
    assert_eq!(had, t.a.truth(&t.w));
    let wallet = Wallet::restore(&seed(0), None, Chain::default());
    let mut n = Person::with("Ana", 0, wallet, 2);
    let mut r = n.random();
    n.purse.contact(1, true, &mut r);
    assert_eq!(n.purse.quote(&Want::Move { all: true }, None), Err(Why::Unsure));
    n.sync(&t.w);
    assert_eq!((n.have(), n.purse.rail.balance().old, n.purse.rail.generation()), (had, had, Some(1)));
    t.a = n;
    t.talk();
    // Nothing is known about whose the coins were, so they can go together. Ben is told the new addresses instead of the old ones.
    t.sync();
    assert!(t.a.purse.sure(), "Ben has answered");
    let q = t.a.purse.quote(&Want::Move { all: true }, Some(3_000)).unwrap();
    assert_eq!(q.amount() + q.fee(), had);
    t.a.act(Want::Move { all: true }, 3_000, None).unwrap();
    t.talk();
    let id = t.b.pay(1, 10_000).unwrap();
    t.talk();
    t.mine(1);
    assert_eq!(state(&t.a, &id), State::InBlock(1));
    assert_eq!(t.a.purse.rail.balance().old, 0);
    t.check();
    // The next one after that finds the second account.
    let mut m = Person::with("Ana", 0, Wallet::restore(&seed(0), None, Chain::default()), 3);
    m.sync(&t.w);
    assert_eq!((m.have(), m.purse.rail.generation()), (t.a.have(), Some(2)));
    m.write();
    m.restart();
    assert_eq!(m.have(), t.a.have());
}

/// Ben has a new phone. What Ana paid him is there again with her name and her note, whether it was in a block by then or not.
#[test]
fn a_new_phone_hears_what_was_paid_to_it() {
    for blocks in [0, 1, 4] {
        let mut t = Two::rich(100_000);
        let request = t.b.ask(1, 20_000, "Rent");
        t.talk();
        let id = t.a.act(Want::Pay { who: 1, amount: 20_000 }, 2_000, Some(request)).unwrap();
        t.talk();
        t.mine(blocks);
        t.b = new_phone("Ben", 1, 1);
        t.b.sync(&t.w);
        t.talk();
        t.sync();
        t.talk();
        let p = t.b.purse.payment(&id).expect("Ana's phone tells it again");
        assert_eq!((p.who, p.mine, p.amount, p.note.as_str(), p.found), (Some(1), false, 20_000, "Rent", false));
        assert_eq!(state(&t.b, &id), state(&t.a, &id));
        assert_eq!(t.b.purse.payments().filter(|p| p.1.amount == 20_000).count(), 1, "and it is there once");
        t.mine(3);
        assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::Settled, State::Settled));
        t.check();
    }
}

/// The same with more payments than one contact may have waiting.
#[test]
fn a_new_phone_hears_of_many_payments() {
    let mut t = Two::rich(500_000);
    let mut ids = vec![];
    for n in 0..60 {
        ids.push(t.a.pay(1, 2_000 + n).unwrap());
        t.talk();
        t.mine(1);
    }
    t.b = new_phone("Ben", 1, 1);
    t.talk();
    t.mine(3);
    for id in &ids {
        assert_eq!((t.b.purse.payment(id).map(|p| p.who), state(&t.b, id)), (Some(Some(1)), State::Settled));
    }
    t.check();
}

/// Ana still has an address from two phones ago that nobody has paid yet, and pays to it before she hears of a new one.
#[test]
fn an_address_from_two_phones_ago() {
    let mut t = Two::new();
    let key = Account::new(&seed(0), 0).address(false, 15);
    t.w.fund(&key, 100_000);
    t.mine(1);
    for generation in [1, 2] {
        t.b = new_phone("Ben", 1, generation);
        t.b.sync(&t.w);
    }
    t.a.pay(1, 45_000).unwrap();
    t.a.write();
    t.a.send(&mut t.w);
    t.w.mine(1);
    t.sync();
    assert_eq!((t.b.have(), t.b.truth(&t.w)), (45_000, 45_000));
    t.b.write();
    t.b.restart();
    t.talk();
    t.check();
}

/// Ana raises the fee and loses her phone before Ben hears of it. The new one hears of the first version from him, and the chain has the second.
#[test]
fn a_version_that_only_the_lost_phone_knew() {
    for in_a_block_first in [true, false] {
        let mut t = Two::rich(100_000);
        t.w.floor = 8_000;
        let id = t.a.pay(1, 20_000).unwrap();
        t.talk();
        t.a.act(Want::Raise(id), 9_000, None).unwrap();
        t.a.write();
        t.a.send(&mut t.w);
        t.a = new_phone("Ana", 0, 1);
        if in_a_block_first {
            t.w.mine(1);
        }
        t.sync();
        t.talk();
        t.mine(3);
        for p in [&t.a, &t.b] {
            assert_eq!(state(p, &id), State::Settled, "{}, {in_a_block_first}", p.name);
        }
        assert_eq!(t.a.purse.quote(&Want::Raise(id), Some(20_000)), Err(Why::Over));
        t.check();
    }
}

/// Everything goes to an address outside, with a higher fee later. Then a copy of the notes from in between is put back.
#[test]
fn everything_went_out_with_another_fee() {
    let mut t = Two::rich(100_000);
    t.w.floor = 8_000;
    let to = suite_pay::address::taproot(&Account::new(&seed(2), 0).address(false, 0));
    let id = t.a.act(Want::Out { to, amount: None }, 1_000, None).unwrap();
    t.a.write();
    let copy = t.a.disk.clone();
    t.a.act(Want::Raise(id), 9_000, None).unwrap();
    let amount = t.a.purse.rail.amount(&id);
    t.a.write();
    t.a.send(&mut t.w);
    t.a.disk = copy;
    t.a.restart();
    let mut r = t.a.random();
    t.a.purse.old_notes(&mut r);
    t.mine(3);
    assert_eq!((state(&t.a, &id), t.a.purse.rail.amount(&id)), (State::Settled, amount));
    t.check();
}

/// Three phones were lost. How long the fourth takes to start: `cargo test --release -p suite-pay --test two starts -- --nocapture`
#[test]
fn starts_after_three_lost_phones() {
    let mut t = Two::rich(100_000);
    for generation in 0..4 {
        if generation > 0 {
            t.b = new_phone("Ben", 1, generation);
        }
        t.sync();
        t.talk();
        let begin = std::time::Instant::now();
        t.b.restart();
        println!("after {generation} lost phones it starts in {:?}", begin.elapsed());
        // What it knows from the notes is what comes out of the words.
        for g in 0..=generation {
            let account = Account::new(&seed(1), g);
            for (change, most) in [(false, 20), (true, 20)] {
                let kept: Vec<u8> = (0..)
                    .map_while(|n| t.b.disk.get(&format!("pay/k/{g:04}/{}/{n:04}", u8::from(change))))
                    .flatten()
                    .copied()
                    .collect();
                assert!(kept.len() >= most * 32);
                assert!(kept.chunks(32).zip(0..).all(|(k, n)| k == account.address(change, n)));
            }
        }
    }
    assert_eq!((t.b.have(), t.b.purse.rail.generation()), (100_000, Some(3)));
}

/// Somebody's next phone, with nothing but the words.
fn new_phone(name: &'static str, words: usize, generation: u32) -> Person {
    let wallet = Wallet::restore(&seed(words), Some(generation), Chain::default());
    let mut n = Person::with(name, words, wallet, generation + 1);
    let mut r = n.random();
    n.purse.contact(1, true, &mut r);
    n.write();
    n
}

/// An old copy of the notes is put back after a payment for a request.
#[test]
fn old_notes_pay_nothing_twice() {
    for (blocks, told) in [(0, true), (1, true), (1, false), (4, true)] {
        let mut t = Two::rich(100_000);
        let request = t.b.ask(1, 20_000, "Rent");
        t.talk();
        let old = t.a.disk.clone();
        let id = t.a.act(Want::Pay { who: 1, amount: 20_000 }, 2_000, Some(request)).unwrap();
        t.talk();
        t.mine(blocks);
        t.a.disk = old;
        t.a.restart();
        assert_eq!(t.a.purse.asked(&request), Some(Asked::Open), "it has forgotten");
        let mut r = t.a.random();
        if told {
            // The messenger has noticed.
            t.a.purse.old_notes(&mut r);
        } else {
            // Nobody has, and the wallet finds its own payment in the chain.
            t.a.sync(&t.w);
        }
        assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Unsure));
        t.a.sync(&t.w);
        assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Unsure), "Ben hasn't answered");
        assert_eq!(t.a.purse.quote(&Want::Pay { who: 1, amount: 5_000 }, None), Err(Why::Unsure));
        t.talk();
        t.sync();
        assert!(t.a.purse.sure());
        assert_eq!(t.a.purse.asked(&request), Some(Asked::Paid(id)));
        assert_eq!(t.a.purse.payment(&id).unwrap().note, "Rent");
        t.mine(3);
        assert_eq!((state(&t.a, &id), state(&t.b, &id)), (State::Settled, State::Settled));
        // And it still works.
        t.a.pay(1, 5_000).unwrap();
        t.talk();
        t.mine(1);
        assert_eq!(t.b.have(), 125_000);
        t.check();
    }
}

/// Ben's notes are from before he gave out an address. The payment to it is still the one that Ana says it is.
#[test]
fn a_payment_to_an_address_that_was_forgotten() {
    let mut t = Two::rich(100_000);
    let old = t.b.disk.clone();
    for _ in 0..4 {
        t.a.pay(1, 5_000).unwrap();
        t.talk();
        t.mine(1);
    }
    let id = t.a.pay(1, 6_000).unwrap();
    t.a.send(&mut t.w);
    t.b.disk = old;
    t.b.restart();
    let mut r = t.b.random();
    t.b.purse.old_notes(&mut r);
    t.talk();
    // His headers are old too, so he can't see yet where the coins come from.
    let waits = State::OnItsWay { checked: false, stuck: false };
    assert_eq!(
        (state(&t.b, &id), t.b.purse.rail.balance().coming),
        (waits, 26_000),
        "with the four that he has forgotten too"
    );
    t.mine(1);
    assert_eq!((state(&t.b, &id), t.b.have()), (State::InBlock(1), 126_000));
}

/// Ben never answers. After a day it goes on, but what he asked for stays closed until he does.
#[test]
fn old_notes_and_nobody_answers() {
    let mut t = Two::rich(100_000);
    let request = t.b.ask(1, 20_000, "");
    t.talk();
    let mut r = t.a.random();
    t.a.purse.old_notes(&mut r);
    t.w.mine(143);
    t.a.sync(&t.w);
    assert!(!t.a.purse.sure());
    t.w.mine(1);
    t.a.sync(&t.w);
    assert!(t.a.purse.sure());
    assert_eq!(t.a.purse.quote_request(&request, None), Err(Why::Unsure));
    assert!(t.a.purse.quote(&Want::Pay { who: 1, amount: 5_000 }, None).is_ok());
    assert_eq!(t.a.purse.silent().len(), 1);
    t.talk();
    assert!(t.a.purse.quote_request(&request, None).is_ok());
}

#[test]
fn what_costs_too_much() {
    let t = &mut Two::rich(100_000);
    let pay = |amount| Want::Pay { who: 1, amount };
    let q = t.a.purse.quote(&pay(10_000), Some(10_000)).unwrap();
    assert_eq!((q.level(), q.small()), (Level::High, true));
    let q = t.a.purse.quote(&pay(5_000), Some(10_000)).unwrap();
    assert_eq!(q.level(), Level::TooHigh);
    let mut r = t.a.random();
    assert_eq!(t.a.purse.act(&pay(5_000), &q, None, "", false, 0, &mut r), Err(Why::FeeTooHigh));
    assert!(matches!(t.a.purse.quote(&pay(99_900), Some(1_000)), Err(Why::Short { .. })));
    assert_eq!(t.a.purse.quote(&pay(300), None), Err(Why::TooSmall));
    assert!(matches!(t.a.purse.quote(&pay(u64::MAX), None), Err(Why::Short { .. })));
    // What was shown is what is done. If something has changed since, it is shown again.
    let shown = t.a.purse.quote(&pay(5_000), Some(1_000)).unwrap();
    t.a.pay(1, 6_000).unwrap();
    assert_eq!(t.a.purse.act(&pay(5_000), &shown, None, "", true, 0, &mut r), Err(Why::Changed));
}

/// Everything goes out to an address, and its fee is raised.
#[test]
fn everything_goes_out() {
    let mut t = Two::rich(100_000);
    let to = suite_pay::address::parse(&suite_pay::address::show(
        &suite_pay::keys::Account::new(&seed(2), 0).address(false, 0),
    ))
    .unwrap();
    let out = Want::Out { to: to.clone(), amount: None };
    let id = t.a.act(out, 1_000, None).unwrap();
    t.a.send(&mut t.w);
    assert_eq!(t.a.have(), 0);
    let q = t.a.purse.quote(&Want::Raise(id), Some(5_000)).unwrap();
    assert_eq!(q.amount() + q.fee(), 100_000);
    t.a.act(Want::Raise(id), 5_000, None).unwrap();
    t.a.send(&mut t.w);
    t.w.mine(3);
    t.a.sync(&t.w);
    assert_eq!(state(&t.a, &id), State::Settled);
    let there: u64 = t.w.coins().values().filter(|o| o.script == to).map(|o| o.value).sum();
    assert_eq!(there, t.a.purse.payment(&id).unwrap().amount, "what the page says went out is what arrived");
}

#[test]
fn damaged_notes_are_not_opened() {
    let mut t = Two::rich(100_000);
    t.a.pay(1, 20_000).unwrap();
    t.a.ask(1, 5_000, "");
    t.talk();
    assert!(Purse::open(&t.a.disk).is_some());
    for k in t.a.disk.keys().filter(|k| !k.starts_with("pay/h/")) {
        let mut d = t.a.disk.clone();
        d.remove(k);
        assert!(Purse::open(&d).is_none(), "{k} is missing");
        let mut d = t.a.disk.clone();
        d.get_mut(k).unwrap().pop();
        assert!(Purse::open(&d).is_none(), "{k} is cut off");
    }
    assert_eq!(Why::Bad(Bad::Fee).to_string(), "The payment isn't right: the fee is too low.");
}
