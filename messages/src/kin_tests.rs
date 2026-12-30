//! Somebody who wants to be taken for a contact in another app, or who sends more about other apps than anybody needs.

use super::*;
use crate::kin::{context_in, Card, Fits, Held, Row, Taken as Took, ASK_DAYS};
use crate::rows;
use suite_core::keys::{FILE, PAY};

const BEN: &str = "chat/ben/k7q2m4xa";

fn seed(n: u8) -> [u8; 64] {
    [n; 64]
}

/// The key of a generation in an app, signed by the owner of this seed. `named` is what they call their keys in Messages. Signing takes long, so
/// each is made once.
fn row(by: u8, wallet: u32, named: &str, generation: u32) -> Both {
    static MADE: Mutex<BTreeMap<(u8, String, u32), Both>> = Mutex::new(BTreeMap::new());
    let context = context_in(wallet, named).unwrap();
    let mut made = MADE.lock().unwrap();
    let new = || {
        rows::all(&seed(by), wallet, generation, std::slice::from_ref(&context), &mut |b| b.fill(2)).unwrap().remove(0)
    };
    made.entry((by, context.clone(), generation)).or_insert_with(new).clone()
}

fn new(b: &Both) -> Row {
    Row::New(Box::new(b.clone()))
}

fn first_key(by: u8, wallet: u32, named: &str) -> Point {
    Branch::everyday(&seed(by), wallet, 0).at(&context_in(wallet, named).unwrap()).point
}

/// What our Pay has of Ben from the first day.
fn ben() -> Held {
    Held::new(PAY, &List::of(&watches(&seed(2)), BEN).unwrap(), BEN).unwrap()
}

#[test]
fn a_false_introduction_is_put_right() {
    let mut h = ben();
    assert_eq!(h.introduced(&[7; 32], 0), Took::Yes);
    let s = row(2, PAY, BEN, 1);
    assert_eq!((h.row(&new(&s)), h.key()), (Took::Yes, Some(s.key)));
    // Also if nobody signs in Pay, but Ben has a new phone, and asks again from there.
    let mut h = ben();
    h.introduced(&[7; 32], 0);
    assert_eq!(h.introduced(&[8; 32], 0), Took::No);
    assert_eq!((h.introduced(&[8; 32], 1), h.key()), (Took::Yes, Some([8; 32])));
    assert_eq!(h.introduced(&[7; 32], 1), Took::No);
}

#[test]
fn another_owner_key_is_refused() {
    let mut h = ben();
    assert_eq!(h.row(&new(&row(3, PAY, BEN, 1))), Took::Wrong);
    // Neither is one that Ben has signed for another app, for somebody else, or as another generation.
    assert_eq!(h.row(&new(&row(2, FILE, BEN, 1))), Took::Wrong);
    assert_eq!(h.row(&new(&row(2, PAY, "chat/ben/another1", 1))), Took::Wrong);
    assert_eq!(h.row(&new(&Both { generation: 2, ..row(2, PAY, BEN, 1) })), Took::Wrong);
    assert_eq!(h.present, kin::Present::None);
}

#[test]
fn an_old_signature_does_nothing() {
    let mut h = ben();
    let [one, two] = [1, 2].map(|g| row(2, PAY, BEN, g));
    assert_eq!(h.row(&new(&one)), Took::Yes);
    assert_eq!(h.row(&new(&two)), Took::Yes);
    assert_eq!((h.row(&new(&one)), h.row(&new(&two)), h.key()), (Took::No, Took::Same, Some(two.key)));
}

#[test]
fn an_introduction_never_beats_a_signature() {
    let mut h = ben();
    let s = row(2, PAY, BEN, 1);
    h.row(&new(&s));
    assert_eq!((h.introduced(&[7; 32], 1000), h.introduced(&s.key, 0)), (Took::No, Took::Same));
    assert_eq!(h.present, kin::Present::Signed(s.key, 1));
    // The key that was introduced counts as signed once it is.
    let mut h = ben();
    h.introduced(&s.key, 0);
    assert_eq!((h.row(&new(&s)), h.introduced(&[7; 32], 5)), (Took::Yes, Took::No));
}

/// A row is right or it isn't one. Nobody can hide a second half behind the first, or send the first alone and have it count.
#[test]
fn half_of_a_row_is_never_enough() {
    let b = row(2, PAY, BEN, 1).write();
    assert!(matches!(Row::read(&b), Some(Row::New(s)) if s.write() == b));
    for n in (0..200).chain(b.len() - 200..b.len()) {
        assert_eq!(Row::read(&b[..n]), None);
    }
    // One that has the first signature alone, as a version before this one made it, is worth nothing.
    assert_eq!(Row::read(&[&[1], &b[1..67], &[5; 64][..]].concat()), None);
    assert_eq!(Row::read(&[&b[..], &[0]].concat()), None);
    assert_eq!(Row::read(&[&[3], &b[1..]].concat()), Some(Row::Later(3)));
    for generation in [0, 1024] {
        assert_eq!(Row::read(&Both { generation, ..row(2, PAY, BEN, 1) }.write()), None);
    }
}

/// Every order of the things that can come, with a thief who has Ben's phone of the first day and of the second one.
#[test]
fn no_order_of_things_ends_badly() {
    let good = [1, 2].map(|g| row(2, PAY, BEN, g));
    let stolen = [first_key(2, PAY, BEN), good[0].key];
    // Each is a number for: a row of Ben's, the thief's own key by introduction, a row that the thief makes.
    let step = |h: &mut Held, i: u32| match i {
        0 | 1 => h.row(&new(&good[i as usize])),
        2 | 3 => h.introduced(&stolen[i as usize - 2], i - 2),
        4 => h.introduced(&[7; 32], 0),
        _ => h.row(&new(&row(3, PAY, BEN, 9))),
    };
    for order in 0..6u32.pow(5) {
        let (mut h, mut n, mut last) = (ben(), order, 0);
        for _ in 0..5 {
            step(&mut h, n % 6);
            if n % 6 < 2 {
                last = last.max(n % 6 + 1);
            }
            n /= 6;
            // Once Ben has signed a key it is that one or a later one, whatever else comes.
            if last > 0 {
                assert_eq!(h.key(), Some(good[last as usize - 1].key), "{order}");
            }
        }
    }
}

// ---- between two phones ----------------------------------------------------------------------------------------

/// An invitation of the app at Ben's side, by this key.
fn asks(wallet: u32, known: Point) -> Vec<u8> {
    let i = Mine::new([0; 8], &mut |b| b.fill(5)).invitation(known);
    Invitation { wallet, ..i }.bytes()
}

/// Two who know each other, and what each calls their keys for the other one.
fn two(h: &Arc<MemoryHost>) -> (One, One, u32, u32, String) {
    let (mut a, mut b) = (One::new(1, h), One::new(2, h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let named = b.phone.lock().unwrap().contact(k).unwrap().context.clone();
    (a, b, n, k, named)
}

fn cards(o: &One, n: u32) -> Vec<Card> {
    o.phone.lock().unwrap().contact(n).unwrap().kin.cards().cloned().collect()
}

fn sends(o: &mut One, n: u32, what: What) {
    o.with(|p, now, r| {
        let i = p.here(n).unwrap();
        p.push(i, what, now, r);
    });
}

#[test]
fn somebody_asks_and_the_answer_stays_here() {
    let h = host();
    let (mut a, mut b, n, k, named) = two(&h);
    let i = asks(PAY, first_key(2, PAY, &named));
    let ask = |b: &mut One| b.with(|p, now, r| p.introduce(k, PAY, (&i, b"the way"), None, now, r));
    assert_eq!(ask(&mut b), Ok(()));
    assert!(ask(&mut b).is_err(), "once in two weeks");
    turns(&mut [&mut a, &mut b], 5);
    let c = &cards(&a, n)[0];
    assert_eq!((c.wallet, c.fits, &c.invitation, &c.way[..]), (PAY, Fits::Yes, &i, &b"the way"[..]));
    let p = a.phone.lock().unwrap().person(n).unwrap();
    assert_eq!((p.name.as_str(), kin::Person::read(&p.write()).as_ref()), ("them", Some(&p)), "our name for them");
    // The other app has the owner key from the first day, and takes the word of Messages for the key.
    let mut held = p.held(PAY).unwrap();
    assert_eq!(held.introduced(&Invitation::of(PAY, &c.invitation).unwrap().known, p.generation), Took::Yes);
    // It is still there after a new start, and nobody hears that it went.
    let again = a.stolen(3);
    assert_eq!(cards(&again, n), cards(&a, n));
    let before = a.phone.lock().unwrap().contact(n).unwrap().sent_no;
    assert!(a.with(|p, _, _| p.card_over(n, PAY)).unwrap().is_some());
    assert_eq!(a.phone.lock().unwrap().contact(n).unwrap().sent_no, before);
    assert_eq!((cards(&a, n).len(), a.phone.lock().unwrap().contact(n).unwrap().unread), (0, 0));
}

#[test]
fn a_question_runs_out() {
    let h = host();
    let (mut a, mut b, n, k, named) = two(&h);
    let i = asks(FILE, first_key(2, FILE, &named));
    b.with(|p, now, r| p.introduce(k, FILE, (&i, b""), None, now, r)).unwrap();
    turns(&mut [&mut a, &mut b], 5);
    assert_eq!(cards(&a, n).len(), 1);
    *h.time.lock().unwrap() += ASK_DAYS * DAY;
    a.with(|p, now, r| p.tick(now, r));
    assert_eq!(cards(&a, n), []);
    assert!(b.with(|p, now, r| p.introduce(k, FILE, (&i, b""), None, now, r)).is_ok());
}

/// Ben has changed the key in Pay. Whoever still has the old one can ask, and sees nothing of it.
#[test]
fn a_question_by_the_old_key_doesnt_fit() {
    let h = host();
    let (mut a, mut b, n, k, named) = two(&h);
    let (old, new) = (asks(PAY, first_key(2, PAY, &named)), row(2, PAY, &named, 1));
    b.with(|p, now, r| p.introduce(k, PAY, (&old, b""), None, now, r)).unwrap();
    turns(&mut [&mut a, &mut b], 50);
    assert_eq!(cards(&a, n)[0].fits, Fits::Yes);
    // A key that the device hasn't signed for isn't passed on.
    let false_row = row(3, PAY, &named, 1);
    assert!(b.with(|p, now, r| p.tell_row(k, PAY, false_row.clone(), now, r)).is_err());
    b.with(|p, now, r| p.tell_row(k, PAY, new.clone(), now, r)).unwrap();
    turns(&mut [&mut a, &mut b], 50);
    assert_eq!(cards(&a, n)[0].fits, Fits::No, "the question that is there is by the old one");
    let ask = |i: &[u8], row: Vec<u8>| What::Introduce { wallet: PAY, invitation: i.into(), way: vec![], row };
    sends(&mut b, k, ask(&asks(PAY, new.key), vec![]));
    turns(&mut [&mut a, &mut b], 50);
    assert_eq!(cards(&a, n)[0].fits, Fits::Yes);
    // The same key with a signature of somebody else, and one that nobody can read.
    for bad in [false_row.write(), vec![1, 2, 3], vec![0]] {
        sends(&mut b, k, ask(&asks(PAY, new.key), bad));
        turns(&mut [&mut a, &mut b], 50);
        assert_eq!(cards(&a, n)[0].fits, Fits::No);
    }
    let p = a.phone.lock().unwrap().person(n).unwrap();
    assert_eq!((p.rows.clone(), p.held(PAY).unwrap().key()), (vec![(PAY, new.clone())], Some(new.key)));
}

#[test]
fn a_later_kind_asks_for_an_update() {
    let h = host();
    let (mut a, mut b, n, k, named) = two(&h);
    let one = row(2, PAY, &named, 1);
    sends(&mut b, k, What::Rows(vec![(PAY, one.write())]));
    let later = [&[3], &row(2, PAY, &named, 7).write()[1..]].concat();
    sends(&mut b, k, What::Rows(vec![(PAY, later)]));
    turns(&mut [&mut a, &mut b], 50);
    let state = |a: &One| {
        let p = a.phone.lock().unwrap();
        let k = &p.contact(n).unwrap().kin;
        (k.rows.get(&PAY).cloned(), k.newer.contains(&PAY))
    };
    assert_eq!(state(&a), (Some(one), true), "the key stays, and the generation isn’t noted");
    let two = row(2, PAY, &named, 2);
    sends(&mut b, k, What::Rows(vec![(PAY, two.write())]));
    turns(&mut [&mut a, &mut b], 50);
    assert_eq!(state(&a), (Some(two), false));
}

/// A new phone has only the mark of the list. It hears the list and the rows again, and nobody has to do anything for that.
#[test]
fn a_new_phone_hears_the_rows_again() {
    let h = host();
    let (mut a, mut b, _, k, named) = two(&h);
    let new = row(2, PAY, &named, 1);
    b.with(|p, now, r| p.tell_row(k, PAY, new.clone(), now, r)).unwrap();
    for _ in 0..12 {
        *h.time.lock().unwrap() += 600;
        turns(&mut [&mut a, &mut b], 4);
    }
    let mut a = new_phone(&a, 1);
    let n = a.phone.lock().unwrap().contacts[0].n;
    assert!(a.phone.lock().unwrap().person(n).unwrap().held(PAY).is_none(), "not checked yet");
    turns(&mut [&mut a, &mut b], 100);
    let p = a.phone.lock().unwrap().person(n).unwrap();
    assert_eq!(p.held(PAY).unwrap().key(), Some(new.key));
}

#[test]
fn a_contact_fills_nothing() {
    let h = host();
    let (mut a, mut b, n, k, named) = two(&h);
    let size = |a: &One| {
        let p = a.phone.lock().unwrap();
        p.contact(n).unwrap().kin.write().len()
    };
    let known = first_key(2, PAY, &named);
    for i in 0..50u32 {
        let wallet = [PAY, FILE, CHAT, 5, 1000 + i][i as usize % 5];
        let good = row(2, PAY, &named, i % 3 + 1).write();
        sends(&mut b, k, What::Introduce { wallet, invitation: asks(wallet, known), way: vec![1; 326], row: vec![] });
        if i % 5 == 0 {
            sends(&mut b, k, What::Rows((0..2).map(|j| ([PAY, FILE][j], good.clone())).collect()));
        }
        if i % 10 == 9 {
            turns(&mut [&mut a, &mut b], 60);
        }
    }
    turns(&mut [&mut a, &mut b], 400);
    let all = cards(&a, n);
    assert_eq!(all.iter().map(|c| c.wallet).collect::<Vec<_>>(), [0, PAY, FILE]);
    assert!(all[0].invitation.is_empty() && all[0].way.is_empty());
    assert!(size(&a) < 1500, "{}", size(&a));
    assert!(a.phone.lock().unwrap().contact(n).unwrap().log.values().all(|e| matches!(e.body, Body::Note(_))));
    // An hour later it is looked at again.
    *h.time.lock().unwrap() += 3600;
    let last = row(2, PAY, &named, 5);
    sends(&mut b, k, What::Rows(vec![(PAY, last.write())]));
    turns(&mut [&mut a, &mut b], 50);
    assert_eq!(a.phone.lock().unwrap().contact(n).unwrap().kin.rows.get(&PAY), Some(&last));
}
