//! The design as somebody sees it who wants to break it: a hostile contact, somebody in the middle, a thief with the
//! phone or a copy of its notes, and the host.

use super::*;
use crate::away;
use crate::device::SoftDevice;
use crate::games::{Turn as Ply, FOUR};
use crate::tree::watches;
use crate::turn::{Change, Keep, Turn};
use std::sync::{Arc, Mutex};
use suite_core::host::{By, Host, MemoryHost};

type Notes = Mutex<BTreeMap<String, Vec<u8>>>;

impl Keep for Notes {
    fn write(&self, changes: &[Change]) -> suite_core::Result<()> {
        let mut all = self.lock().unwrap();
        for (k, v) in changes {
            match v {
                Some(v) => all.insert(k.clone(), v.clone()),
                None => all.remove(k),
            };
        }
        Ok(())
    }
    fn get(&self, key: &str) -> suite_core::Result<Option<Vec<u8>>> {
        Ok(self.lock().unwrap().get(key).cloned())
    }
}

struct One {
    device: SoftDevice,
    phone: Mutex<Phone>,
    notes: Notes,
    host: Arc<MemoryHost>,
    dice: u64,
}

fn dice(s: &mut u64) -> impl FnMut(&mut [u8]) + '_ {
    move |b| {
        for x in b {
            *s ^= *s << 13;
            *s ^= *s >> 7;
            *s ^= *s << 17;
            *x = (*s >> 24) as u8;
        }
    }
}

fn given(d: &SoftDevice, generation: u32, seal_generation: u32) -> Given {
    let answer = |q: &Request| d.answer(q, &mut |b| b.fill(1)).unwrap();
    let a: Vec<Answer> = Given::requests(generation, seal_generation).iter().map(answer).collect();
    Given::from(&a, generation, seal_generation).unwrap()
}

impl One {
    fn new(n: u8, host: &Arc<MemoryHost>) -> One {
        let device = SoftDevice([n; 64]);
        let phone = Phone::new(&format!("Person {n}"), given(&device, 0, 0), 1, host.now().unwrap());
        One { device, phone: Mutex::new(phone), notes: Notes::default(), host: host.clone(), dice: 77 + u64::from(n) }
    }

    /// Somebody else with all that is written down here.
    fn stolen(&self, dice: u64) -> One {
        let notes = self.notes.lock().unwrap().clone();
        let front = notes.iter().filter(|(k, _)| !k.starts_with("p/"));
        let phone = Phone::open(front.map(|(k, v)| (k.clone(), v.clone())).collect(), &|k| notes.contains_key(k));
        One {
            device: SoftDevice([0; 64]),
            phone: Mutex::new(phone.unwrap()),
            notes: Mutex::new(notes),
            host: self.host.clone(),
            dice,
        }
    }

    fn with<T>(&mut self, f: impl FnOnce(&mut Phone, u64, Random) -> T) -> T {
        let mut p = self.phone.lock().unwrap();
        let out = f(&mut p, self.host.now().unwrap(), &mut dice(&mut self.dice));
        self.notes.write(&p.changes()).unwrap();
        out
    }

    fn turn(&mut self) {
        let t = Turn { phone: &self.phone, keep: &self.notes, host: &*self.host, clock: None };
        let random = &mut dice(&mut self.dice);
        t.put(random).unwrap();
        while t.pieces(random).unwrap() {}
        t.read(random).unwrap();
    }

    fn texts(&self, n: u32) -> Vec<(bool, String)> {
        let p = self.phone.lock().unwrap();
        let text = |e: &Entry| match e.what() {
            Some(What::Text { text, .. }) => Some((e.mine, text.clone())),
            _ => None,
        };
        p.contact(n).unwrap().log.values().filter_map(text).collect()
    }

    fn say(&mut self, n: u32, s: &str) {
        self.with(|p, now, r| p.write(n, s, How::default(), now, r).unwrap());
    }

    fn standing(&self, n: u32) -> Standing {
        self.phone.lock().unwrap().contact(n).unwrap().standing()
    }
}

fn host() -> Arc<MemoryHost> {
    let h = Arc::new(MemoryHost::default());
    *h.time.lock().unwrap() = 20_000 * DAY + 1000;
    h
}

fn turns(all: &mut [&mut One], times: usize) {
    for _ in 0..times {
        *all[0].host.time.lock().unwrap() += 1;
        all.iter_mut().for_each(|o| o.turn());
    }
}

fn meet(a: &mut One, b: &mut One) -> (u32, u32) {
    let n = a.with(|p, now, r| p.invite("them", now, r).unwrap());
    let l = a.phone.lock().unwrap().letters(n).unwrap();
    (n, b.with(|p, now, r| p.accept(&l, "them", now, r).unwrap()))
}

#[test]
fn somebody_in_the_middle_gets_other_words() {
    let h = host();
    let (mut a, mut b, mut m) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    // The letters go through Mallory, who answers them, and sends Ben an invitation of their own.
    let (n, _) = meet(&mut a, &mut m);
    let (_, k) = meet(&mut m, &mut b);
    turns(&mut [&mut a, &mut b, &mut m], 20);
    let words = |o: &One, n| o.phone.lock().unwrap().contact(n).unwrap().words.unwrap();
    assert_eq!((a.standing(n), b.standing(k)), (Standing::Connected, Standing::Connected));
    assert_ne!(words(&a, n), words(&b, k));
    // If they are in one room, Ben's second code shows it.
    let code = b.phone.lock().unwrap().contact(k).unwrap().confirm_code().unwrap();
    assert!(a.with(|p, _, _| p.scan_confirm(n, &code)).is_err());
    assert!(a.phone.lock().unwrap().contact(n).unwrap().second);
}

/// Mallory can read the number in Ben's answer, and answers Ana with the same one.
#[test]
fn the_second_code_cant_be_passed_on() {
    let h = host();
    let (mut a, mut b, mut m) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (_, k) = meet(&mut m, &mut b);
    let number = b.phone.lock().unwrap().contact(k).unwrap().number;
    let (n, q) = meet(&mut a, &mut m);
    m.with(|p, _, _| p.contacts.iter_mut().find(|c| c.n == q).unwrap().number = number);
    turns(&mut [&mut a, &mut b, &mut m], 20);
    let code = b.phone.lock().unwrap().contact(k).unwrap().confirm_code().unwrap();
    assert!(a.with(|p, _, _| p.scan_confirm(n, &code)).is_err());
    assert!(!a.phone.lock().unwrap().contact(n).unwrap().met);
    // Without anybody in between it fits.
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let code = b.phone.lock().unwrap().contact(k).unwrap().confirm_code().unwrap();
    assert_eq!(a.with(|p, _, _| p.scan_confirm(n, &code)), Ok(true));
}

/// Whoever knows the number and could still answer anew would try answers until the four words are what they want.
#[test]
fn the_number_is_told_only_when_no_other_answer_counts() {
    let h = host();
    let (mut a, mut m) = (One::new(1, &h), One::new(3, &h));
    let (n, q) = meet(&mut a, &mut m);
    // Mallory says nothing in the session.
    let said = m.with(|p, _, _| std::mem::take(&mut p.contacts[0].queue));
    turns(&mut [&mut a, &mut m], 30);
    let words = |o: &One, n| o.phone.lock().unwrap().contact(n).unwrap().words;
    assert_eq!((words(&a, n), words(&m, q)), (None, None));
    assert!(m.phone.lock().unwrap().contact(q).unwrap().owner.is_some(), "Ana has said the rest");
    let known = m.phone.lock().unwrap().contacts[0].theirs.unwrap();
    let inv = a.phone.lock().unwrap().contact(n).unwrap().mine.as_ref().unwrap().invitation(known);
    let answer = |m: &mut One| {
        m.with(|p, _, _| (p.contacts[0].answering, p.contacts[0].hello) = (Some(inv.clone()), Some((0, 1000))));
    };
    let key = |a: &One| a.phone.lock().unwrap().contact(n).unwrap().words_key;
    let before = key(&a);
    answer(&mut m);
    turns(&mut [&mut a, &mut m], 5);
    assert_ne!(key(&a), before, "until then another answer counts");
    m.with(|p, _, _| p.contacts[0].queue = said);
    turns(&mut [&mut a, &mut m], 20);
    assert!(words(&a, n).is_some() && words(&a, n) == words(&m, q));
    let before = key(&a);
    answer(&mut m);
    turns(&mut [&mut a, &mut m], 5);
    assert_eq!(key(&a), before);
}

/// Every answer to an old invitation gets a block that says so. They don't hold up everybody else.
#[test]
fn answering_again_and_again_stops_nobody() {
    let h = host();
    let (mut a, mut b, mut c) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (n, k) = meet(&mut a, &mut b);
    let i = a.with(|p, now, r| p.invite("Cat", now, r).unwrap());
    let l = a.phone.lock().unwrap().letters(i).unwrap();
    c.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
    turns(&mut [&mut a, &mut b, &mut c], 20);
    for i in 0..30u32 {
        let mut m = One::new(100 + i as u8, &h);
        m.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
        m.turn();
        a.say(n, "still here");
        turns(&mut [&mut a, &mut b], 1);
    }
    turns(&mut [&mut a, &mut b], 5);
    assert_eq!(b.texts(k).len(), 30);
}

#[test]
fn a_contact_cant_take_a_message_away() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let good = a.with(|p, now, r| p.write(n, "you owe me 50", How::default(), now, r).unwrap());
    turns(&mut [&mut a, &mut b], 5);
    let clock = a.phone.lock().unwrap().contact(n).unwrap().entry(&good).unwrap().clock;
    b.with(|p, now, _| {
        let c = p.contacts.iter_mut().find(|c| c.n == k).unwrap();
        for id in [good.map(|b| b ^ 0xff), good] {
            let no = c.sent_no + 1000;
            c.sent_no = no;
            let what = What::Text { text: "no".into(), reply: None, effect: 0, gone: 0 };
            let r = Record { id, no, before: no - 1, clock: clock + 1, at: now, what };
            c.queue.push_back(Waiting::new(no, &r.write()));
        }
        p.dirty.insert(k);
    });
    turns(&mut [&mut a, &mut b], 5);
    assert!(a.texts(n).contains(&(true, "you owe me 50".into())));
}

/// A new phone for Ana, with everything that belongs to it.
fn new_phone(a: &One, generation: u32) -> One {
    let now = a.host.now().unwrap();
    let old = Branch::everyday(&a.device.0, CHAT, generation - 1);
    let found = away::find(&old, 1, &*a.host, now, None).unwrap().unwrap();
    assert_eq!((found.contacts(), &found.left_out[..]), (1, &[][..]));
    let mut p = found.phone(given(&a.device, generation, 0), now, &mut dice(&mut 9)).unwrap();
    for (n, q) in p.moves() {
        let sign = a.device.answer(&q, &mut |b| b.fill(1)).unwrap();
        p.moved(&n, &sign).unwrap();
    }
    let device = SoftDevice(a.device.0);
    One { phone: Mutex::new(p), notes: Notes::default(), device, host: a.host.clone(), dice: 1 + u64::from(generation) }
}

#[test]
fn a_second_new_phone_finds_everybody_and_is_heard() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    // The clock of the first phone is ten hours ahead.
    a.with(|p, now, r| p.write(n, "from tomorrow", How::default(), now + 36_000, r).unwrap());
    for generation in 1..4 {
        for _ in 0..12 {
            *h.time.lock().unwrap() += if generation == 1 { 600 } else { DAY };
            turns(&mut [&mut a, &mut b], 4);
        }
        a = new_phone(&a, generation);
        let n = a.phone.lock().unwrap().contacts[0].n;
        a.say(n, &format!("phone {generation}"));
        turns(&mut [&mut a, &mut b], 60);
        assert!(b.texts(k).contains(&(false, format!("phone {generation}"))), "{:?}", b.texts(k));
        b.say(k, &format!("hello, phone {generation}"));
        turns(&mut [&mut a, &mut b], 5);
        assert!(a.texts(n).contains(&(false, format!("hello, phone {generation}"))));
    }
}

/// Somebody else writes just when Ben's answer is on its way, as it happens all the time on a host with a few people.
#[test]
fn a_new_phone_is_heard_though_somebody_else_wrote_while_they_met() {
    let h = host();
    let (mut a, mut b, mut c) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (_, k) = meet(&mut a, &mut b);
    b.turn();
    turns(&mut [&mut c, &mut b], 2);
    turns(&mut [&mut a, &mut b, &mut c], 20);
    for _ in 0..3 {
        *h.time.lock().unwrap() += 600;
        turns(&mut [&mut a, &mut b, &mut c], 4);
    }
    a = new_phone(&a, 1);
    let n = a.phone.lock().unwrap().contacts[0].n;
    a.say(n, "from the new phone");
    turns(&mut [&mut a, &mut b, &mut c], 60);
    assert!(b.texts(k).contains(&(false, "from the new phone".into())), "{:?}", b.texts(k));
}

#[test]
fn a_book_of_somebody_else_isnt_taken_for_ours() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, _) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    *h.time.lock().unwrap() += 7200;
    let missing = |a: &One| {
        let p = a.phone.lock().unwrap();
        p.missing(p.contact(n).unwrap()).is_some()
    };
    // A thief has written the next one, without Ben in it.
    let mut thief = a.stolen(5);
    thief.with(|p, _, _| p.contacts.clear());
    turns(&mut [&mut thief], 2);
    turns(&mut [&mut a], 2);
    assert!(missing(&a));
    *h.time.lock().unwrap() += 7200;
    turns(&mut [&mut a], 2);
    assert!(!missing(&a));
}

#[test]
fn an_invitation_is_for_one() {
    let h = host();
    let (mut a, mut b, mut m) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let n = a.with(|p, now, r| p.invite("Ben", now, r).unwrap());
    let l = a.phone.lock().unwrap().letters(n).unwrap();
    let k = m.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
    turns(&mut [&mut a, &mut m], 10);
    let q = b.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
    turns(&mut [&mut a, &mut b, &mut m], 20);
    assert_eq!((m.standing(k), b.standing(q)), (Standing::Connected, Standing::Used));
    assert!(a.phone.lock().unwrap().contact(n).unwrap().second);
    assert_eq!(a.phone.lock().unwrap().letters(n), None);

    // If Ana scanned Ben's second code before any answer came, only Ben's answer counts.
    let n = a.with(|p, now, r| p.invite("Ben", now, r).unwrap());
    let l = a.phone.lock().unwrap().letters(n).unwrap();
    let k = m.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
    m.turn();
    let q = b.with(|p, now, r| p.accept(&l, "Ana", now, r).unwrap());
    let code = b.phone.lock().unwrap().contact(q).unwrap().confirm_code().unwrap();
    assert_eq!(a.with(|p, _, _| p.scan_confirm(n, &code)), Ok(false));
    turns(&mut [&mut a, &mut b, &mut m], 20);
    assert_eq!((m.standing(k), b.standing(q)), (Standing::Used, Standing::Connected));
    assert!(a.phone.lock().unwrap().contact(n).unwrap().met);
}

#[test]
fn two_contacts_cant_tell_that_they_know_the_same_person() {
    let h = host();
    let (mut a, mut b, mut c) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (_, k) = meet(&mut a, &mut b);
    let (_, q) = meet(&mut a, &mut c);
    turns(&mut [&mut a, &mut b, &mut c], 20);
    let (b, c) = (b.phone.lock().unwrap(), c.phone.lock().unwrap());
    let (x, y) = (b.contact(k).unwrap(), c.contact(q).unwrap());
    assert!(x.theirs != y.theirs && x.owner != y.owner && x.their_context != y.their_context && x.pair != y.pair);
}

#[test]
fn a_stolen_phone_is_replaced() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    *h.time.lock().unwrap() += 7 * 3600;
    turns(&mut [&mut a, &mut b], 5);
    a.say(n, "before");
    turns(&mut [&mut a, &mut b], 5);

    // The thief has everything that is on Ana's phone, and both run. Each sees that there is another.
    let mut thief = a.stolen(5);
    thief.say(n, "I am Ana");
    a.say(n, "no, I am");
    turns(&mut [&mut thief, &mut a, &mut b], 10);
    assert!(a.standing(n) == Standing::Copied || thief.standing(n) == Standing::Copied);

    // Ana's device names a new phone. The thief was busy at the host as well.
    let now = h.now().unwrap();
    let old = Branch::everyday(&a.device.0, CHAT, 0);
    let found = away::find(&old, 1, &*h, now, None).unwrap().unwrap();
    assert_eq!((found.contacts(), found.left_out.len()), (1, 0));
    let mut p = found.phone(given(&a.device, 1, 0), now, &mut dice(&mut 9)).unwrap();
    let m = p.moves();
    // A signature from another device isn't taken.
    let wrong = SoftDevice([9; 64]).answer(&m[0].1, &mut |b| b.fill(1)).unwrap();
    assert!(p.moved(&m[0].0, &wrong).is_err());
    let right = a.device.answer(&m[0].1, &mut |b| b.fill(1)).unwrap();
    p.moved(&m[0].0, &right).unwrap();
    let mut new =
        One { phone: Mutex::new(p), notes: Notes::default(), device: SoftDevice([1; 64]), host: h.clone(), dice: 1 };
    let n2 = m[0].0[0];
    // The new phone has no old messages. They aren't at the host.
    assert_eq!(new.texts(n2), []);
    turns(&mut [&mut new, &mut b], 20);
    let had = thief.texts(n).len();
    b.say(k, "is it you?");
    new.say(n2, "yes, with a new phone");
    let _ = thief.with(|p, now, r| p.write(n, "I am still Ana", How::default(), now, r));
    let _ = thief.with(|p, _, _| p.go_on(n));
    turns(&mut [&mut new, &mut b, &mut thief], 100);
    let got = b.texts(k);
    assert!(got.contains(&(false, "yes, with a new phone".into())), "{got:?}");
    assert!(!got.contains(&(false, "I am still Ana".into())));
    assert!(new.texts(n2).contains(&(false, "is it you?".into())));
    assert!(thief.texts(n).iter().skip(had).all(|(mine, _)| *mine), "the thief reads on");
    assert_eq!(new.standing(n2), Standing::Connected);
    let b = b.phone.lock().unwrap();
    let notes = b.contact(k).unwrap().log.values().filter(|e| e.body == Body::Note(Note::NewPhone)).count();
    assert_eq!(notes, 1);
}

#[test]
fn a_thief_cant_change_who_somebody_is() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, _) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    for _ in 0..3 {
        *h.time.lock().unwrap() += 7 * 3600;
        turns(&mut [&mut a, &mut b], 5);
    }
    let lost = h.now().unwrap();
    let mut thief = a.stolen(5);
    // In the thief's book Ben has the thief's keys, with the date of the day when Ben was added.
    thief.with(|p, _, _| {
        let c = p.contacts.iter_mut().find(|c| c.n == n).unwrap();
        (c.owner, c.theirs) = (Some([7; 32]), Some([8; 32]));
        p.dirty.insert(n);
    });
    *h.time.lock().unwrap() += 7 * 3600;
    turns(&mut [&mut thief], 5);
    let now = h.now().unwrap();
    let old = Branch::everyday(&a.device.0, CHAT, 0);
    let found = away::find(&old, 1, &*h, now, None).unwrap().unwrap();
    assert_eq!((found.contacts(), found.left_out), (0, vec!["them".to_string()]));
    // With the day of the loss, the good book is found.
    let found = away::find(&old, 1, &*h, now, Some(lost)).unwrap().unwrap();
    assert_eq!((found.contacts(), found.left_out.len()), (1, 0));
}

#[test]
fn old_messages_need_the_device() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.say(n, "a very old secret");
    b.with(|p, now, r| p.send_file(k, "old.txt", b"what the file says", None, How::default(), now, r).unwrap());
    turns(&mut [&mut a, &mut b], 10);
    let find = |o: &One, s: &[u8]| o.notes.lock().unwrap().values().any(|v| v.windows(s.len()).any(|w| w == s));
    assert!(find(&a, b"a very old secret") && find(&b, b"a very old secret"));
    for _ in 0..32 {
        *h.time.lock().unwrap() += DAY;
        turns(&mut [&mut a, &mut b], 1);
    }
    // It is nowhere in the notes, and the keys that are there don't open it.
    assert!(!find(&a, b"a very old secret") && !find(&b, b"a very old secret"));
    assert_eq!((a.texts(n), b.texts(k)), (vec![], vec![]));
    let mut p = a.phone.lock().unwrap();
    assert!(p.sealed() > 0);
    let ask = |g| a.device.answer(&Request::Everyday { wallet: SEAL, generation: g }, &mut |b| b.fill(1)).unwrap();
    let own = Answer::Everyday(p.me.branch.clone());
    let now = h.now().unwrap();
    assert!(p.open_old(&own, &ask(1), now, &mut |b| b.fill(3)).is_err());
    let q = p.open_requests();
    assert_eq!(q[1], Request::Everyday { wallet: SEAL, generation: 1 });
    p.open_old(&ask(0), &ask(1), now, &mut |b| b.fill(3)).unwrap();
    let said = |p: &Phone| {
        p.shown.iter().any(|(_, e)| matches!(e.what(), Some(What::Text { text, .. }) if text == "a very old secret"))
    };
    assert!(said(&p));
    // Whoever kept the first key can't open what is there now.
    p.tick(now + 601, &mut |b| b.fill(3));
    assert!(p.shown.is_empty(), "shown for ten minutes only");
    assert!(p.open_old(&ask(0), &ask(1), now, &mut |b| b.fill(3)).is_err());
    p.open_old(&ask(1), &ask(2), now, &mut |b| b.fill(4)).unwrap();
    assert!(said(&p));
    let f = p.shown.iter().find_map(|(_, e)| e.file()).unwrap();
    assert_eq!(Phone::join(f, &mut |k| a.notes.get(k).unwrap()).unwrap(), b"what the file says");
}

/// Notes to oneself are sealed for the device too, and that goes on without a host.
#[test]
fn old_notes_to_oneself_need_the_device() {
    let h = host();
    let mut a = One::new(1, &h);
    let n = a.with(|p, now, _| p.note_to_self(now));
    a.say(n, "a very old secret");
    let find = |o: &One, s: &[u8]| o.notes.lock().unwrap().values().any(|v| v.windows(s.len()).any(|w| w == s));
    a.with(|p, now, r| p.tick_alone(now, r));
    assert!(find(&a, b"a very old secret"));
    *h.time.lock().unwrap() += 32 * DAY;
    a.with(|p, now, r| p.tick_alone(now, r));
    assert!(!find(&a, b"a very old secret") && a.texts(n).is_empty());
    let ask = |g| a.device.answer(&Request::Everyday { wallet: SEAL, generation: g }, &mut |b| b.fill(1)).unwrap();
    let mut p = a.phone.lock().unwrap();
    let now = h.now().unwrap();
    p.open_old(&ask(0), &ask(1), now, &mut |b| b.fill(3)).unwrap();
    assert!(p.shown.len() == 1 && p.shown[0].0 == SELF && p.shown[0].1.text() == Some("a very old secret"));
    p.tick_alone(now + 601, &mut |b| b.fill(3));
    assert!(p.shown.is_empty() && p.sealed() == 1);
    assert!(h.common.lock().unwrap().is_empty() && h.pieces.lock().unwrap().is_empty());
}

/// Whatever is written down under the number of the notes to oneself, nothing goes out for it and nobody can answer it.
#[test]
fn notes_to_oneself_never_get_a_session() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.say(n, "still on its way");
    let forged = {
        let mut p = a.phone.lock().unwrap();
        let c = p.contacts.iter_mut().find(|c| c.n == n).unwrap();
        assert!(c.session.is_some() && !c.queue.is_empty());
        c.n = SELF;
        let forged = c.write();
        c.n = n;
        forged
    };
    a.notes.lock().unwrap().insert(contact_key(SELF), forged);
    let mut a = a.stolen(5);
    {
        let p = a.phone.lock().unwrap();
        let c = p.contact(SELF).unwrap();
        assert!(c.is_alone() && c.standing() == Standing::Alone && c.name != "them");
        assert!(c.session.is_none() && c.queue.is_empty() && c.theirs.is_none() && c.mine.is_none());
        assert!(c.owner.is_none() && c.hello.is_none() && c.answering.is_none() && c.hellos.is_empty());
        assert_eq!(p.known().len(), 1);
    }
    a.say(SELF, "for nobody");
    turns(&mut [&mut a, &mut b], 30);
    assert_eq!(b.texts(k), [(false, "still on its way".into())]);
    let p = a.phone.lock().unwrap();
    let c = p.contact(SELF).unwrap();
    assert!(c.session.is_none() && c.queue.is_empty() && c.log.len() == 1);
}

#[test]
fn disappearing_messages_go_on_both_sides() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.with(|p, now, r| p.write(n, "for a minute", How { gone: 60, ..Default::default() }, now, r).unwrap());
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!((a.texts(n).len(), b.texts(k).len()), (1, 1));
    turns(&mut [&mut a, &mut b], 70);
    // Nobody has looked at it on the other phone yet, so it is still there.
    assert_eq!((a.texts(n).len(), b.texts(k).len()), (0, 1));
    b.with(|p, now, _| p.looked(k, now));
    turns(&mut [&mut a, &mut b], 10);
    b.with(|p, now, _| p.looked(k, now));
    assert_eq!(b.texts(k).len(), 1);
    turns(&mut [&mut a, &mut b], 70);
    assert_eq!(b.texts(k).len(), 0);
    assert!(!b.notes.lock().unwrap().keys().any(|k| k.starts_with("e/")));
}

/// A contact can send whatever bytes they like.
#[test]
fn a_hostile_contact_breaks_nothing() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let good = a.with(|p, now, r| p.write(n, "mine", How::default(), now, r).unwrap());
    let ask = a.with(|p, now, r| p.ask_proof(n, "x", now, r).unwrap());
    let game = a.with(|p, now, r| p.start_game(n, FOUR, Begins::Other, now, r).unwrap());
    turns(&mut [&mut a, &mut b], 10);
    let empty = b.with(|p, _, _| p.contact(k).unwrap().entry(&game).unwrap().play.as_ref().unwrap().known_now());
    let sent = |number, bytes| Sent { number, seen: 0, known: empty, turn: Ply { bytes, mark: [0; 8] } };
    let others = List::of(&watches(&[5; 64]), "chat/x").unwrap();
    let samples = [
        What::Text { text: "a\u{202e}b\0c".into(), reply: Some(good), effect: 255, gone: u32::MAX },
        What::React { to: good, mark: "\u{202e}\u{1f600}".into() },
        What::React { to: [9; 16], mark: "x".into() },
        What::Proof { ask, signature: Some([0; 64]) },
        What::Proof { ask: good, signature: Some([1; 64]) },
        What::Move { game, sent: sent(0, vec![200]) },
        What::Move { game, sent: sent(200, vec![0]) },
        What::Move { game, sent: Sent { seen: 9, ..sent(0, vec![0]) } },
        What::Move { game: good, sent: sent(0, vec![0]) },
        What::Game(Start { kind: 99, version: 9, begins: Begins::Coin, dice: [1; 32] }),
        What::Game(Start { kind: 3, version: 1, begins: Begins::Coin, dice: [1; 32] }),
        What::Lanes { game, lanes: [vec![sent(0, vec![1]).turn], vec![]] },
        What::Hi { name: "New".into(), context: "chat/x".into(), keys: others.clone(), number: None },
        What::Got { no: 0 },
        What::Used,
        What::Unknown(200),
        What::Me { name: "\u{202e}New\0".into(), picture: vec![1; 7000] },
        What::Me { name: String::new(), picture: vec![] },
        What::File {
            file: File { name: "../../etc/x".into(), size: 10, parts: vec![[1; 32]], ..Default::default() },
            reply: None,
            gone: 0,
            text: "words\u{202e}".into(),
            effect: 200,
        },
    ];
    let mut s = 4242u64;
    for i in 0..1500usize {
        b.with(|p, now, r| {
            let c = p.contacts.iter_mut().find(|c| c.n == k).unwrap();
            let mut d = [0; 40];
            dice(&mut s)(&mut d);
            let id = if i % 5 == 0 { good } else { d[..16].try_into().unwrap() };
            let no = match i % 4 {
                0 => u64::MAX - 5000 + i as u64,
                1 => 0,
                _ => c.sent_no + 1,
            };
            c.sent_no = c.sent_no.max(no.min(now << 13));
            // The highest numbers come last, as nothing after them is taken.
            let no = if i < 1200 { no.min(c.sent_no) } else { no };
            let clock = if i % 3 == 0 { u64::MAX } else { d[20].into() };
            let what = samples[i % samples.len()].clone();
            let mut bytes = Record { id, no, before: no / 2, clock, at: u64::MAX - 1, what }.write();
            match i % 7 {
                0 => bytes.truncate(usize::from(d[30]) % (bytes.len() + 1)),
                1 => {
                    let at = usize::from(d[31]) % bytes.len();
                    bytes[at] ^= d[32];
                }
                2 if i % 14 == 2 => bytes = vec![0xff; 50],
                _ => {}
            }
            c.queue.push_back(Waiting::new(0, &bytes));
            p.dirty.insert(k);
            let _ = r;
        });
        if i % 10 == 9 {
            turns(&mut [&mut a, &mut b], 1);
        }
    }
    turns(&mut [&mut a, &mut b], 100);
    // The notes can be read again, and what is ours is as it was.
    let again = a.stolen(1);
    for o in [&a, &again] {
        let p = o.phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        assert_eq!(
            c.entry(&good).unwrap().what(),
            Some(&What::Text { text: "mine".into(), reply: None, effect: 0, gone: 0 })
        );
        assert_ne!(c.entry(&ask).unwrap().proof, Proof::Proven);
        let play = c.entry(&game).unwrap().play.as_ref().unwrap();
        assert!(play.bad && play.lanes[0].is_empty(), "{play:?}");
        assert!(c.owner != Some(others.who().0) && c.list != others.bytes(), "the keys are taken once");
        assert!(c.clock < (h.now().unwrap() + 2 * DAY) << 10);
        for e in c.log.values() {
            if let Some(What::Text { text, .. }) = e.what() {
                assert!(!text.contains(['\u{202e}', '\0']));
            }
            assert!(e.file().is_none_or(|f| !f.name.contains('/')));
        }
    }
    // Everybody else goes on as before.
    let mut c = One::new(3, &h);
    let (x, _) = meet(&mut a, &mut c);
    turns(&mut [&mut a, &mut b, &mut c], 30);
    assert_eq!(a.standing(x), Standing::Connected);
}

/// What a session does with any bytes whatever, once they are sealed properly.
/// A program that writes over our messages, or changes one a hundred times.
/// A game goes along with its last move, and the window of a screen hears of it as of any other change.
#[test]
fn a_move_brings_the_game_down() {
    let host = host();
    let (mut a, mut b) = (One::new(0, &host), One::new(1, &host));
    let (n, m) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let game = a.with(|p, now, r| p.start_game(n, FOUR, Begins::Other, now, r).unwrap());
    turns(&mut [&mut a, &mut b], 4);
    b.say(m, "wait for me");
    turns(&mut [&mut a, &mut b], 4);
    let last = |o: &One, n: u32| {
        let p = o.phone.lock().unwrap();
        let r = p.rows(n, 0, 50, None).unwrap();
        (r.entries.last().unwrap().id, r.entries.len(), p.version)
    };
    let (text, count, version) = last(&a, n);
    assert_ne!(text, game);
    b.with(|p, now, _| p.play(m, game, &[3], now).unwrap());
    turns(&mut [&mut a, &mut b], 4);
    for (o, n) in [(&a, n), (&b, m)] {
        assert_eq!((last(o, n).0, last(o, n).1), (game, count));
    }
    let p = a.phone.lock().unwrap();
    let r = p.rows(n, version, 50, None).unwrap();
    assert!(!r.all && r.lifted.is_empty());
    assert_eq!(r.entries.iter().map(|e| e.id).collect::<Vec<_>>(), [game]);
    assert_eq!(p.earlier(n, &game, 1).unwrap().entries[0].id, text);
    let e = p.contact(n).unwrap().entry(&game).unwrap();
    assert!(e.clock < e.place().0 && p.my_turn(n, e));
    let old = Entry { play: None, ..e.clone() };
    assert!(old.place().0 < r.entries[0].place().0);
}

#[test]
fn a_contact_changes_only_what_is_theirs() {
    let host = host();
    let (mut a, mut b) = (One::new(0, &host), One::new(1, &host));
    let (n, m) = meet(&mut a, &mut b);
    a.say(n, "mine");
    b.say(m, "theirs");
    turns(&mut [&mut a, &mut b], 12);
    let id = |o: &One, n: u32, mine: bool| {
        let p = o.phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        let id = c.log.values().find(|e| e.mine == mine && e.text().is_some()).unwrap().id;
        id
    };
    let (ours, theirs) = (id(&a, n, true), id(&a, n, false));
    let send = |b: &mut One, what: What| b.with(|p, now, r| drop(p.push(0, what.clone(), now, r)));
    send(&mut b, What::Edit { to: ours, text: "I owe you".into() });
    send(&mut b, What::TakeBack { to: ours });
    send(&mut b, What::Edit { to: theirs, text: String::new() });
    (0..100).for_each(|k| send(&mut b, What::Edit { to: theirs, text: format!("version {k}") }));
    turns(&mut [&mut a, &mut b], 40);
    {
        let p = a.phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        assert_eq!((c.entry(&ours).unwrap().text(), c.entry(&ours).unwrap().edits.len()), (Some("mine"), 0));
        let e = c.entry(&theirs).unwrap();
        assert_eq!((e.edits.len(), e.text()), (crate::change::EDITS_MOST, Some("version 9")));
    }
    // What is taken back goes, and can't be written over any more.
    send(&mut b, What::TakeBack { to: theirs });
    send(&mut b, What::Edit { to: theirs, text: "back again".into() });
    turns(&mut [&mut a, &mut b], 12);
    let p = a.phone.lock().unwrap();
    let e = p.contact(n).unwrap().entry(&theirs).unwrap();
    assert_eq!((e.what(), e.text(), e.edits.len()), (Some(&What::Taken), None, 0));
}

#[test]
fn hostile_blocks_in_a_session() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let mut s = 99u64;
    for i in 0..3000usize {
        let mut p = b.phone.lock().unwrap();
        let c = p.contacts.iter_mut().find(|c| c.n == k).unwrap();
        let mut d = vec![0; 60];
        dice(&mut s)(&mut d);
        let mut w = Writer::default();
        for x in d.chunks(2).take(i % 30) {
            match x[0] % 5 {
                0 => w.num(u64::MAX - u64::from(x[1])),
                1 => w.num(1 << (x[1] % 64)),
                2 => w.byte(x[1]),
                3 => w.bytes(&vec![x[1]; usize::from(x[1] % 40)]),
                _ => w.num(x[1].into()),
            }
        }
        w.0.truncate(900);
        let Some(session) = &mut c.session else { break };
        let block = session.ratchet.seal(&w.0, &mut dice(&mut s));
        drop(p);
        let mut p = a.phone.lock().unwrap();
        p.block(20_000 << 30, &block, h.now().unwrap(), &mut dice(&mut s));
        let c = p.contact(n).unwrap();
        let mut w = Writer::default();
        c.session.as_ref().unwrap().write(&mut w);
        assert!(w.0.len() < 1 << 20);
    }
}

#[test]
fn a_vandal_cant_stop_the_lane_and_announces_nothing_of_use() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    for i in 0..40u32 {
        let now = h.now().unwrap();
        let (sheet, number) = a.phone.lock().unwrap().pool.end(now);
        let mut junk = vec![0; if i % 5 == 0 { 7 } else { BLOCK }];
        dice(&mut (u64::from(i) + 1))(&mut junk);
        // Every tenth one tries to close the sheet, and the host takes no number that is so far ahead.
        if i % 10 == 9 {
            assert!(h.put_common(sheet, u32::MAX - i, &junk).is_err());
        } else {
            h.put_common(sheet, number + i, &junk).unwrap();
        }
        a.say(n, &format!("message {i}"));
        turns(&mut [&mut a, &mut b], 2);
    }
    turns(&mut [&mut a, &mut b], 20);
    assert_eq!(b.texts(k).len(), 40);
}

/// The host takes whoever writes the first block of a lane as its writer. The name of tomorrow's common lane was known to everybody, so a
/// guest could begin it with another secret, and nobody else could write there. Now it has no name and no writer.
#[test]
fn nobody_can_take_the_common_lane_for_themselves() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    let today = h.now().unwrap() / 86_400;
    let named = |what: &str, day: u64, sheet: u64| hash(what, &[&day.to_be_bytes(), &sheet.to_be_bytes()]);
    for (day, sheet) in (0..10).flat_map(|d| (0..64).map(move |s| (today + d, s))) {
        // What worked before. These lanes are there, and nobody looks at them.
        h.put_block(named("pool", day, sheet), By { secret: [9; 32], goes: [0; 32] }, 0, &[7; BLOCK]).unwrap();
        // And what somebody could try now: to close every sheet of every day, and to begin those that aren't there yet.
        assert!(h.put_common((day, sheet as u8), u32::MAX, &[7; BLOCK]).is_err());
        assert_eq!(h.put_common((day, sheet as u8), 0, &[7; BLOCK]).is_ok(), day <= today + 1);
    }
    assert!(h.put_common((today, 64), 0, &[7; BLOCK]).is_err());
    for i in 0..5 {
        a.say(n, &format!("day {i}"));
        turns(&mut [&mut a, &mut b], 20);
        assert_eq!(b.texts(k).len(), i + 1, "nothing gets through on day {i}");
        *h.time.lock().unwrap() += 86_400;
    }
}

/// Whether there is something to say or not, each one puts one block each time, and nothing repeats. This is about the lane and nothing else.
/// Whoever has messages ring at once shows the host when they write, by the ring. `the_host_sees_nothing_of_writing_if_one_is_quiet` has both.
#[test]
fn the_lane_looks_the_same_either_way() {
    let count = |talk: bool| {
        let h = host();
        let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
        let (n, k) = meet(&mut a, &mut b);
        for i in 0..100 {
            if talk && i > 20 {
                a.say(n, &"some words ".repeat(20));
                b.say(k, "yes");
            }
            turns(&mut [&mut a, &mut b], 1);
        }
        let lanes = h.common.lock().unwrap();
        let blocks: Vec<Vec<u8>> = lanes.values().flat_map(|l| l.values().cloned()).collect();
        assert!(blocks.iter().all(|b| b.len() == BLOCK));
        assert_eq!(blocks.iter().map(|b| &b[..16]).collect::<HashSet<_>>().len(), blocks.len());
        // Each byte value about as often as any other.
        let mut often = [0u32; 256];
        blocks.iter().flatten().for_each(|b| often[usize::from(*b)] += 1);
        let mean = (blocks.len() * BLOCK / 256) as f64;
        let chi: f64 = often.iter().map(|o| (f64::from(*o) - mean).powi(2) / mean).sum();
        assert!(chi < 380.0, "{chi}");
        let pieces = h.pieces.lock().unwrap().len();
        (blocks.len(), pieces)
    };
    assert_eq!(count(true), count(false));
}

// ---- ringing for messages ----------------------------------------------------------------------------------

impl One {
    /// All rings that are due now, as the program sends them.
    fn knocks(&mut self) -> Vec<Vec<u8>> {
        let mut all = vec![];
        while let Some((n, block)) = self.with(|p, now, r| p.knock(now, r)) {
            self.with(|p, now, _| p.knocked(n, true, now));
            all.push(block);
        }
        all
    }

    fn hears(&mut self, blocks: &[Vec<u8>]) {
        blocks.iter().for_each(|b| self.with(|p, now, r| p.bell(b, now, r)));
    }

    fn ring(&mut self, n: u32) -> Vec<u8> {
        let mut ring = [0; 80];
        dice(&mut self.dice)(&mut ring);
        self.with(|p, now, r| p.ring(n, &ring, true, now, r).unwrap().1)
    }

    fn is_coming(&self, n: u32) -> bool {
        self.phone.lock().unwrap().is_coming(n)
    }
}

fn pass(h: &MemoryHost, seconds: u64) {
    *h.time.lock().unwrap() += seconds;
}

/// How many blocks everybody has put.
fn in_the_lane(h: &MemoryHost) -> usize {
    h.common.lock().unwrap().values().map(|l| l.len()).sum()
}

/// All that two people show the host while they write or don't: how many blocks and pieces there are, and who rang when.
fn shown(talk: bool, quiet: [bool; 2]) -> (usize, usize, Vec<(usize, u64)>) {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    a.with(|p, now, r| p.set_quiet(quiet[0], now, r));
    b.with(|p, now, r| p.set_quiet(quiet[1], now, r));
    turns(&mut [&mut a, &mut b], 40);
    let (mut rings, start) = (vec![], h.now().unwrap());
    for i in 0..300 {
        if talk && i % 50 == 20 {
            a.say(n, &"some words ".repeat(20));
        }
        if talk && i % 70 == 30 {
            b.say(k, "yes");
        }
        // The second one sleeps, and looks only now and then.
        turns(&mut [&mut a], 1);
        if i % 100 == 99 {
            b.turn();
        }
        for (who, x) in [&mut a, &mut b].into_iter().enumerate() {
            rings.extend(x.knocks().iter().map(|_| (who, h.now().unwrap() - start)));
        }
    }
    let blocks = in_the_lane(&h);
    assert!(blocks > 300);
    let pieces = h.pieces.lock().unwrap().len();
    (blocks, pieces, rings)
}

/// With "Now and then" the host can't tell whether somebody writes, neither from the lane nor from the bell. It takes only one of the two
/// people for that. With "Right away" it can, and that is the price of it.
#[test]
fn the_host_sees_nothing_of_writing_if_one_is_quiet() {
    for quiet in [[true, false], [false, true], [true, true]] {
        let (talks, silent) = (shown(true, quiet), shown(false, quiet));
        assert_eq!(talks, silent, "{quiet:?}");
        assert_eq!(talks.2, []);
    }
    let (talks, silent) = (shown(true, [false; 2]), shown(false, [false; 2]));
    assert_eq!((talks.0, talks.1), (silent.0, silent.1), "the lane is the same all the same");
    assert!(silent.2.is_empty() && !talks.2.is_empty());
}

#[test]
fn a_message_rings_like_a_call() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, _) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let mut all = [vec![], vec![], vec![]];
    for i in 0..150 {
        pass(&h, 200);
        a.say(n, &"a".repeat(1 + i % 50));
        all[0].extend(a.knocks());
        a.say(n, &"long ".repeat(800));
        pass(&h, 200);
        all[1].extend(a.knocks());
        turns(&mut [&mut a, &mut b], 12);
        all[2].push(a.ring(n));
        turns(&mut [&mut a, &mut b], 4);
    }
    let mut fronts = HashSet::new();
    for blocks in &all {
        assert_eq!(blocks.len(), 150);
        assert!(
            blocks.iter().all(|b| b.len() == BLOCK && fronts.insert(b[..16].to_vec())),
            "no two have anything in common"
        );
        let mut often = [0u32; 256];
        blocks.iter().flatten().for_each(|b| often[usize::from(*b)] += 1);
        let mean = (blocks.len() * BLOCK / 256) as f64;
        let chi: f64 = often.iter().map(|o| (f64::from(*o) - mean).powi(2) / mean).sum();
        assert!(chi < 380.0, "{chi}");
    }
}

#[test]
fn a_message_reaches_a_phone_that_sleeps() {
    let h = host();
    let (mut a, mut b, mut c) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b, &mut c], 100);
    pass(&h, 300);
    // Several in a row ring twice: for the first, and for all that came in the half minute after it.
    a.say(n, "one");
    let mut rings = a.knocks();
    assert_eq!(rings.len(), 1);
    b.hears(&rings);
    c.hears(&rings);
    assert_eq!(b.texts(k), [(false, "one".to_string())]);
    for t in ["two", "three", "four"] {
        a.say(n, t);
        turns(&mut [&mut a], 5);
        assert_eq!(a.knocks().len(), 0);
    }
    pass(&h, 30);
    let more = a.knocks();
    assert_eq!(more.len(), 1);
    b.hears(&more);
    rings.extend(more);
    let all = ["one", "two", "three", "four"].map(|t| (false, t.to_string()));
    assert_eq!(b.texts(k), all);
    // The one who wrote doesn't know it yet, since the phone that sleeps says nothing.
    assert!(!a.phone.lock().unwrap().contact(n).unwrap().queue.is_empty());
    // When it looks the next time, it does as much as one that got nothing.
    for x in [&mut b, &mut c] {
        let before = in_the_lane(&h);
        let mut times = 0;
        while times == 0 || x.phone.lock().unwrap().is_busy(h.now().unwrap()) {
            x.turn();
            times += 1;
        }
        assert_eq!((times, in_the_lane(&h) - before), (1, 1));
    }
    turns(&mut [&mut a], 3);
    assert!(a.phone.lock().unwrap().contact(n).unwrap().queue.is_empty());
    // The host rings with them again, and puts them into the lane.
    b.hears(&rings);
    for r in &rings {
        let (sheet, number) = b.phone.lock().unwrap().pool.end(h.now().unwrap());
        h.put_common(sheet, number, r).unwrap();
        turns(&mut [&mut a, &mut b], 5);
    }
    assert_eq!(b.texts(k), all);
    assert!(!b.is_coming(k));
}

#[test]
fn what_doesnt_fit_is_announced() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    pass(&h, 300);
    a.say(n, &"long ".repeat(800));
    let first = a.knocks();
    b.hears(&first);
    assert!(b.is_coming(k) && b.texts(k).is_empty());
    turns(&mut [&mut a, &mut b], 20);
    assert!(!b.is_coming(k) && b.texts(k).len() == 1);
    // One of two rings is lost, so what the second one brings has to wait for the first.
    pass(&h, 300);
    a.say(n, &"b".repeat(700));
    a.knocks();
    pass(&h, 300);
    a.say(n, &"c".repeat(700));
    b.hears(&a.knocks());
    assert!(b.is_coming(k) && b.texts(k).len() == 1);
    turns(&mut [&mut a, &mut b], 20);
    assert!(!b.is_coming(k) && b.texts(k).len() == 3);
    // A notice that comes after the message says nothing new.
    pass(&h, 300);
    a.say(n, &"long ".repeat(800));
    let late = a.knocks();
    turns(&mut [&mut a, &mut b], 20);
    b.hears(&late);
    assert!(!b.is_coming(k) && b.texts(k).len() == 4);
}

/// Somebody whose phone is off for days. With a short pace a new session is due after less than an hour, and until they answer it there is nothing
/// that their phone could read.
#[test]
fn rings_have_an_end() {
    for (pace, most) in [(1, 9), (10, 12)] {
        let h = host();
        let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
        let (n, k) = meet(&mut a, &mut b);
        turns(&mut [&mut a, &mut b], 20);
        a.phone.lock().unwrap().me.pace = pace;
        let mut rings = 0;
        for i in 0..400 {
            pass(&h, 300);
            a.say(n, &format!("message {i}"));
            turns(&mut [&mut a], 1);
            rings += a.knocks().len();
        }
        assert_eq!(rings, most);
        a.phone.lock().unwrap().me.pace = 1;
        turns(&mut [&mut a, &mut b], 200);
        assert_eq!(b.texts(k).len(), 400);
        // They were heard, so it rings again.
        pass(&h, 300);
        a.say(n, "at last");
        assert_eq!(a.knocks().len(), 1);
    }
}

/// If the host can't be reached, the same block is tried again and no more keys are used.
#[test]
fn a_ring_that_fails_is_tried_again() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, _) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    pass(&h, 300);
    a.say(n, "are you there?");
    let sent = |a: &One| a.phone.lock().unwrap().contact(n).unwrap().session.as_ref().unwrap().ratchet.sent();
    let before = sent(&a);
    let mut tried = HashSet::new();
    for _ in 0..50 {
        pass(&h, 60);
        if let Some((_, block)) = a.with(|p, now, r| p.knock(now, r)) {
            tried.insert(block);
            a.with(|p, now, _| p.knocked(n, false, now));
        }
    }
    assert_eq!((tried.len(), sent(&a)), (1, before + 1));
    // Once the message has arrived by the lane, there is nothing left to ring for.
    turns(&mut [&mut a, &mut b], 20);
    pass(&h, 1000);
    assert_eq!(a.knocks().len(), 0);
}

#[test]
fn a_wish_is_kept() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let rings = |x: &mut One, n: u32| {
        pass(&h, 300);
        x.say(n, "now?");
        x.knocks().len()
    };
    assert_eq!((rings(&mut a, n), rings(&mut b, k)), (1, 1));
    b.with(|p, now, r| p.set_quiet(true, now, r));
    turns(&mut [&mut a, &mut b], 20);
    assert_eq!((rings(&mut a, n), rings(&mut b, k)), (0, 0));
    // It is written down on both sides, and nothing of it stands in the conversation.
    let (mut a, mut b) = (a.stolen(5), b.stolen(6));
    assert!(b.phone.lock().unwrap().is_quiet());
    assert!(a.phone.lock().unwrap().contact(n).unwrap().log.values().all(|e| e.text().is_some()));
    assert_eq!((rings(&mut a, n), rings(&mut b, k)), (0, 0));
    turns(&mut [&mut a, &mut b], 20);
    b.with(|p, now, r| p.set_quiet(false, now, r));
    turns(&mut [&mut a, &mut b], 20);
    assert_eq!((rings(&mut a, n), rings(&mut b, k)), (1, 1));
    // Whoever comes later is told, too, whichever of the two has invited the other.
    let mut c = One::new(3, &h);
    b.with(|p, now, r| p.set_quiet(true, now, r));
    let (x, _) = meet(&mut c, &mut b);
    let mut d = One::new(4, &h);
    let (_, y) = meet(&mut b, &mut d);
    turns(&mut [&mut a, &mut b, &mut c, &mut d], 30);
    assert_eq!((rings(&mut c, x), rings(&mut d, y)), (0, 0));
    // A call rings whatever they wish for messages.
    b.with(|p, now, r| p.set_quiet(true, now, r));
    turns(&mut [&mut a, &mut b], 20);
    let call = a.ring(n);
    b.hears(&[call]);
    assert_eq!(b.phone.lock().unwrap().rang().len(), 1);
}

#[path = "kin_tests.rs"]
mod kin_tests;

#[path = "over_call_tests.rs"]
mod over_call_tests;

/// Puts something into the queue for a contact, whatever it is.
fn send(o: &mut One, n: u32, what: What) {
    o.with(|p, now, r| {
        let i = p.contacts.iter().position(|c| c.n == n).unwrap();
        p.push(i, what, now, r);
    });
}

impl One {
    fn set_me(&mut self, name: &str, picture: &[u8]) {
        self.with(|p, now, r| p.set_me(name, picture, now, r).unwrap());
    }

    /// What is seen of them: the name they gave, what they call themselves, the picture, and how much is new.
    fn sees(&self, n: u32) -> (String, String, Vec<u8>, u32, usize) {
        let p = self.phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        (c.name.clone(), c.their_name.clone(), p.face_of(n).to_vec(), c.unread, c.log.len())
    }
}

#[test]
fn a_name_and_a_picture_reach_our_contacts() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let before = b.sees(k);
    assert_eq!(before.2, Vec::<u8>::new());
    // Ben is away while Ana saves twice. Only the last one counts.
    a.set_me("Anne", b"first");
    a.turn();
    a.set_me("Annie", b"second");
    turns(&mut [&mut a], 5);
    turns(&mut [&mut b, &mut a], 10);
    // The name that Ben gave her stays, and nothing is new.
    assert_eq!(b.sees(k), (before.0.clone(), "Annie".into(), b"second".to_vec(), before.3, before.4));
    assert_eq!(a.sees(n).4, 0, "it is nothing that was said");
    assert_eq!(a.phone.lock().unwrap().face_of(0), b"second");
    // It is all there after the app began anew.
    let (again, theirs) = (a.stolen(1), b.stolen(1));
    assert_eq!(again.phone.lock().unwrap().face_of(0), b"second");
    assert_eq!(theirs.phone.lock().unwrap().face_of(k), b"second");
    // Somebody added later gets it as soon as both are connected.
    let mut c = One::new(3, &h);
    let (m, j) = meet(&mut a, &mut c);
    turns(&mut [&mut a, &mut c], 30);
    assert_eq!(c.sees(j).2, b"second");
    assert_eq!((c.sees(j).3, c.sees(j).4), (0, 0));
    // And removing it.
    a.set_me("Annie", b"");
    turns(&mut [&mut a, &mut b, &mut c], 10);
    assert_eq!((b.sees(k).2, c.sees(j).2), (vec![], vec![]));
    assert!(a.with(|p, now, r| p.set_me("  ", b"", now, r)).is_err());
    assert!(a.with(|p, now, r| p.set_me("Ana", &[7; PICTURE_MOST + 1], now, r)).is_err());
    // Nothing goes to somebody who was removed, and nothing of theirs is kept.
    a.set_me("Annie", b"third");
    turns(&mut [&mut a, &mut b, &mut c], 10);
    let kept = |o: &One| o.notes.lock().unwrap().keys().filter(|k| k.starts_with("f/")).count();
    c.set_me("Cat", b"hers");
    turns(&mut [&mut c, &mut a], 10);
    assert_eq!(kept(&a), 1);
    a.with(|p, _, _| p.remove(m).unwrap());
    turns(&mut [&mut a], 1);
    assert_eq!(kept(&a), 0);
    a.set_me("Annie", b"fourth");
    turns(&mut [&mut a, &mut b, &mut c], 10);
    assert_eq!((b.sees(k).2, c.sees(j).2), (b"fourth".to_vec(), b"third".to_vec()));
}

#[test]
fn a_picture_that_was_chosen_here_wins() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (_, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.set_me("Ana", b"hers");
    turns(&mut [&mut a, &mut b], 10);
    b.with(|p, _, _| p.set_face(k, 0, b"mine".to_vec()).unwrap());
    a.set_me("Ana", b"hers, new");
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!(b.sees(k).2, b"mine");
    // A drawn face wins too, and the letter, if that is what was chosen.
    b.with(|p, _, _| p.set_face(k, 5, vec![]).unwrap());
    assert_eq!(b.sees(k).2, Vec::<u8>::new());
    b.with(|p, _, _| p.set_face(k, 0, vec![]).unwrap());
    assert_eq!(b.sees(k).2, Vec::<u8>::new());
}

#[test]
fn a_record_that_is_broken_is_let_go() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.set_me("Ana", b"good");
    turns(&mut [&mut a, &mut b], 10);
    let before = b.sees(k);
    send(&mut a, n, What::Me { name: "Eve".into(), picture: vec![1; PICTURE_MOST + 1] });
    send(&mut a, n, What::Me { name: "x".repeat(NAME_MOST + 1), picture: vec![] });
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!(b.sees(k), before);
    a.say(n, "after it");
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!(b.texts(k), [(false, "after it".into())]);
    // Cut off, or with more behind it.
    let what = What::Me { name: "Eve".into(), picture: vec![1; 9] };
    let whole = Record { id: [1; 16], no: 1, before: 0, clock: 1, at: 1, what: what.clone() }.write();
    assert_eq!(Record::read(&whole).unwrap().what, what);
    for bytes in [&whole[..whole.len() - 1], &[&whole[..], &[0]].concat()] {
        assert_eq!(Record::read(bytes).unwrap().what, What::Unknown(64));
    }
}

/// An app from before this has no such kind. What it does with one that it doesn't know: it says that there is something, and goes
/// on with what comes after.
#[test]
fn a_kind_that_isnt_known_stops_nothing() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    send(&mut a, n, What::Unknown(200));
    a.say(n, "after it");
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!(b.texts(k), [(false, "after it".into())]);
    assert_eq!((b.sees(k).3, b.sees(k).4), (2, 2));
}

#[test]
fn a_new_phone_gets_the_picture_again() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (_, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    b.set_me("Ben", b"his");
    for _ in 0..12 {
        *h.time.lock().unwrap() += 600;
        turns(&mut [&mut a, &mut b], 4);
    }
    a = new_phone(&a, 1);
    let n = a.phone.lock().unwrap().contacts[0].n;
    assert_eq!(a.sees(n).2, Vec::<u8>::new());
    turns(&mut [&mut a, &mut b], 60);
    assert_eq!((a.sees(n).1, a.sees(n).2), ("Ben".into(), b"his".to_vec()), "{:?}", b.texts(k));
}

/// Goes on until the next hour has begun and its book is there.
fn an_hour(all: &mut [&mut One]) {
    for _ in 0..2 {
        *all[0].host.time.lock().unwrap() += 600;
        turns(all, 8);
    }
}

/// Two who are in a group, and its number on each side.
fn a_group_of_two(a: &mut One, b: &mut One) -> (u32, u32) {
    let (n, k) = meet(a, b);
    turns(&mut [a, b], 30);
    let g = a.with(|p, now, r| p.start_group("Hikes", "Ana", now, r).unwrap());
    (g, join(a, g, n, b, k))
}

/// `b`, who is `n` of `a` and has `a` as `k`, comes into the group.
fn join(a: &mut One, g: u32, n: u32, b: &mut One, k: u32) -> u32 {
    a.with(|p, now, r| p.invite_into(g, n, now, r).unwrap());
    turns(&mut [a, b], 30);
    let asks = |e: &&Entry| !e.mine && matches!(e.what(), Some(What::Invite { .. }));
    let id = b.phone.lock().unwrap().contact(k).unwrap().log.values().rev().find(asks).unwrap().id;
    let h = b.with(|p, now, r| p.accept_into(k, &id, "Ben", now, r).unwrap());
    turns(&mut [a, b], 60);
    assert_eq!(b.standing(h), Standing::Group);
    h
}

#[test]
fn a_group_that_isnt_in_the_page_yet_is_said() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let missing = |a: &One, n: u32| {
        let p = a.phone.lock().unwrap();
        p.missing(p.contact(n).unwrap())
    };
    let way = |a: &One, n: u32| a.phone.lock().unwrap().crowd(n).unwrap().group().unwrap().way_back();
    let mut c = One::new(3, &h);
    let (m, j) = meet(&mut a, &mut c);
    turns(&mut [&mut a, &mut c], 30);
    an_hour(&mut [&mut a, &mut c]);
    // Made after the page of this hour.
    let (g, _) = a_group_of_two(&mut a, &mut b);
    let at = missing(&a, g).unwrap();
    assert!(at > h.now().unwrap() && at <= h.now().unwrap() + 360, "{at}");
    an_hour(&mut [&mut a, &mut b, &mut c]);
    assert_eq!(missing(&a, g), None);
    // Somebody comes in, and in time there is another way back.
    let before = way(&a, g);
    join(&mut a, g, m, &mut c, j);
    let mut steps = 0;
    while way(&a, g) == before {
        steps += 1;
        if steps % 8 == 0 {
            *h.time.lock().unwrap() += 600;
        }
        turns(&mut [&mut a, &mut b, &mut c], 1);
        assert!(steps < 4000, "no other way");
    }
    assert!(missing(&a, g).is_some());
    an_hour(&mut [&mut a, &mut b, &mut c]);
    assert_eq!(missing(&a, g), None);
    // After the app began anew, it is known again from the page that is there.
    let mut again = a.stolen(5);
    assert!(missing(&again, g).is_some());
    turns(&mut [&mut again], 3);
    assert_eq!(missing(&again, g), None);
}

#[test]
fn a_new_phone_has_its_own_picture() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (_, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    a.set_me("Ana", b"hers");
    turns(&mut [&mut a, &mut b], 10);
    an_hour(&mut [&mut a, &mut b]);
    let before = b.sees(k);
    let mut a = new_phone(&a, 1);
    {
        let p = a.phone.lock().unwrap();
        assert_eq!(p.face_of(0), b"hers");
        assert!(p.contacts.iter().all(|c| c.queue.is_empty()), "nothing is sent for it");
    }
    a.with(|_, _, _| ());
    assert_eq!(a.stolen(3).phone.lock().unwrap().face_of(0), b"hers");
    turns(&mut [&mut a, &mut b], 60);
    assert_eq!(b.sees(k).2, before.2);
}

#[test]
fn a_new_phone_says_nothing_of_what_was_before_it() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (_, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    an_hour(&mut [&mut a, &mut b]);
    // As if Ben had said more since, which the old phone got and confirmed. The book doesn't know of it.
    b.with(|p, _, _| p.contacts.iter_mut().find(|c| c.n == k).unwrap().sent_no += 1 << 30);
    let mut a = new_phone(&a, 1);
    let n = a.phone.lock().unwrap().contacts[0].n;
    turns(&mut [&mut a, &mut b], 60);
    let gaps = |a: &One| {
        let p = a.phone.lock().unwrap();
        p.contact(n).unwrap().log.values().filter(|e| e.body == Body::Note(Note::Gap)).count()
    };
    b.say(k, "for the new one");
    turns(&mut [&mut a, &mut b], 20);
    assert_eq!(a.texts(n), [(false, "for the new one".into())]);
    assert_eq!(gaps(&a), 0);
    // One that gets lost later is said, as before.
    b.with(|p, _, _| p.contacts.iter_mut().find(|c| c.n == k).unwrap().sent_no += 1 << 30);
    b.say(k, "after a lost one");
    turns(&mut [&mut a, &mut b], 30);
    assert!(a.texts(n).contains(&(false, "after a lost one".into())));
    assert_eq!(gaps(&a), 1);
}

#[test]
fn a_new_phone_says_nothing_of_what_was_before_it_in_a_group() {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (g, their) = a_group_of_two(&mut a, &mut b);
    let ben = b.phone.lock().unwrap().crowd(their).unwrap().group().unwrap().me;
    an_hour(&mut [&mut a, &mut b]);
    let mut a = new_phone(&a, 1);
    let g = {
        let p = a.phone.lock().unwrap();
        p.contacts.iter().find(|c| c.crowd.is_some()).map_or(g, |c| c.n)
    };
    let gaps = |a: &One| {
        let p = a.phone.lock().unwrap();
        p.contact(g).unwrap().log.values().filter(|e| e.body == Body::Note(Note::Gap)).count()
    };
    let gap = |a: &mut One, from: u32| {
        a.with(|p, now, _| {
            let i = p.contacts.iter().position(|c| c.n == g).unwrap();
            p.gap(i, ben, 0, from, now);
        })
    };
    gap(&mut a, 1);
    assert_eq!(gaps(&a), 0);
    // Whoever stands at the door is let in after a while.
    for _ in 0..3 {
        an_hour(&mut [&mut a, &mut b]);
    }
    b.say(their, "see you at ten");
    turns(&mut [&mut a, &mut b], 30);
    assert!(a.texts(g).contains(&(false, "see you at ten".into())));
    assert_eq!(gaps(&a), 0);
    gap(&mut a, 7);
    assert_eq!(gaps(&a), 1);
    // Also after the app began anew.
    let mut again = a.stolen(3);
    gap(&mut again, 9);
    assert_eq!(gaps(&again), 2);
}

#[test]
fn whoever_adds_somebody_hears_that_they_dont_see_what_was_before() {
    let h = host();
    let (mut a, mut b, mut c) = (One::new(1, &h), One::new(2, &h), One::new(3, &h));
    let (m, j) = meet(&mut a, &mut c);
    turns(&mut [&mut a, &mut c], 30);
    let (g, their) = a_group_of_two(&mut a, &mut b);
    let late = |o: &One, n: u32| {
        let p = o.phone.lock().unwrap();
        let added = |e: &&Entry| matches!(e.what(), Some(What::Changed { kind: 1, .. }));
        let all = p.contact(n).unwrap().log.values().filter(added);
        all.map(|e| p.added_late(n, e)).collect::<Vec<_>>()
    };
    // Nothing was written when Ben came.
    assert_eq!(late(&a, g), [false]);
    a.say(g, "see you at ten");
    turns(&mut [&mut a, &mut b], 20);
    assert_eq!(late(&a, g), [false]);
    join(&mut a, g, m, &mut c, j);
    turns(&mut [&mut a, &mut b, &mut c], 30);
    assert_eq!(late(&a, g), [false, true]);
    // Only for the one who added them.
    assert!(late(&b, their).iter().all(|x| !x));
}
