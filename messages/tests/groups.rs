//! Groups, through whole programs. On a calm day everything that people do in a group is looked at once. Then come the storms of
//! `storm.rs`, with groups: programs that stop, a host that loses, repeats, swaps and holds back, phones that are off for days, older
//! notes, and phones that are replaced. At the end everybody in the group has the same list, the same messages in the same order,
//! and the same reactions, votes and edits.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{sha256, Proof as Remover};
use suite_core::host::{Blocks, By, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::{Fail, Result};
use suite_messages::away;
use suite_messages::crowd::{is_group, mention, Link, EVERYONE};
use suite_messages::device::{Answer, Request, SoftDevice};
use suite_messages::games::Begins;
use suite_messages::group::list::{may, Act, Mid};
use suite_messages::phone::{piece_key, Body, Entry, Given, How, Note, Phone, Standing, State};
use suite_messages::pool::DAY;
use suite_messages::tree::CHAT;
use suite_messages::turn::{Change, Keep, Turn};
use suite_messages::what::{File, Id, What};

include!("common/people.rs");

struct Person {
    device: SoftDevice,
    phone: Mutex<Phone>,
    notes: Notes,
    host: BadHost,
    dice: Dice,
    copies: Vec<BTreeMap<String, Vec<u8>>>,
    off_until: u64,
    who: HashMap<usize, u32>,
    /// When the notes were last set back, or the phone replaced.
    broken: u64,
    replaced: u64,
    /// When they last left, by their own hand.
    left: Option<u64>,
    /// When they last had a connection.
    online: u64,
    /// When somebody removed them, and when they had last had a connection by then.
    removed: Vec<(u64, u64)>,
    /// Whether they ever got old notes, and who they are in the group if that phone was replaced later.
    old: bool,
    double: Option<Mid>,
    /// Since when they are in the group, by their own phone.
    since: u64,
    /// They don't say yes by themselves.
    shy: bool,
}

struct Sent {
    by: usize,
    /// Who they were in the group then. Somebody who was removed and doesn't know it yet writes to nobody.
    me: Mid,
    at: u64,
    /// The members that the writer knew.
    to: Vec<Mid>,
    /// It was taken back, or an admin deleted it.
    /// Who deleted it, and when.
    gone: Option<(usize, u64)>,
    /// Which message it is, and how many records of the one who deleted it there were before that. None as soon as nobody can hear of it any
    /// more, because their phone went back to notes from before it, and nobody had a later record of theirs.
    before: Option<(Id, u32)>,
}

struct World {
    real: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    people: Vec<Person>,
    sent: BTreeMap<String, Sent>,
    count: usize,
}

impl World {
    fn new(seed: u64, people: usize) -> World {
        let mut dice = Dice(seed);
        let real = Arc::new(MemoryHost { limit: 50, ..Default::default() });
        *real.time.lock().unwrap() = 20_000 * DAY + 80_000;
        let trouble = Arc::new(Mutex::new(Trouble::default()));
        let asked = Arc::new(Mutex::new([0; 32]));
        let one = |who| {
            let mut s = [0; 64];
            dice.fill(&mut s);
            let device = SoftDevice(s);
            let mut d = Dice(dice.next());
            let g = give(given(&device, &Given::requests(0, 0), &mut |b| d.fill(b)), 0, 0);
            let phone = Phone::new(&format!("Person {who}"), g, PACE, real.now().unwrap());
            let notes = Notes { all: Mutex::default(), trouble: trouble.clone(), dice: Mutex::new(Dice(dice.next())) };
            let host = BadHost {
                real: real.clone(),
                trouble: trouble.clone(),
                dice: Mutex::new(Dice(dice.next())),
                who,
                asked: asked.clone(),
            };
            Person {
                device,
                phone: Mutex::new(phone),
                notes,
                host,
                dice: d,
                copies: vec![],
                off_until: 0,
                who: HashMap::new(),
                broken: 0,
                replaced: 0,
                left: None,
                online: 0,
                removed: vec![],
                old: false,
                double: None,
                since: 0,
                shy: false,
            }
        };
        let people = (0..people).map(one).collect();
        World { real, trouble, people, sent: BTreeMap::new(), count: 0 }
    }

    fn now(&self) -> u64 {
        self.real.now().unwrap()
    }

    fn pass(&self, seconds: u64) {
        *self.real.time.lock().unwrap() += seconds;
    }

    fn with<T>(&mut self, i: usize, f: impl FnOnce(&mut Phone, u64, &mut dyn FnMut(&mut [u8])) -> T) -> T {
        let now = self.now();
        let p = &mut self.people[i];
        let mut phone = p.phone.lock().unwrap();
        let d = &mut p.dice;
        let out = f(&mut phone, now, &mut |b| d.fill(b));
        let mut all = p.notes.all.lock().unwrap();
        for (k, v) in phone.changes() {
            match v {
                Some(v) => all.insert(k, v),
                None => all.remove(&k),
            };
        }
        out
    }

    fn turn(&mut self, i: usize) {
        if self.people[i].off_until > self.now() {
            return;
        }
        let now = self.now();
        let p = &mut self.people[i];
        p.online = now;
        let d = &mut p.dice;
        let t = Turn { phone: &p.phone, keep: &p.notes, host: &p.host, clock: None };
        let r = t.put(&mut |b| d.fill(b)).and_then(|()| {
            for _ in 0..3 {
                t.pieces(&mut |b| d.fill(b))?;
            }
            t.read(&mut |b| d.fill(b))
        });
        if let Err(Fail::Crash) = r {
            *p.phone.lock().unwrap() = open(&p.notes);
        }
        self.say_yes(i);
    }

    /// Everybody says yes to every invitation into a group that is new.
    fn say_yes(&mut self, i: usize) {
        if self.people[i].shy {
            return;
        }
        let now = self.now();
        let open: Vec<(u32, Id)> = {
            let p = self.people[i].phone.lock().unwrap();
            // Whoever still waits for the welcome of one can say yes to another.
            let waits = |c: &suite_messages::phone::Contact| c.crowd.as_ref().is_some_and(|w| w.waits_for().is_some());
            let busy = |c: &suite_messages::phone::Contact| {
                is_group(c.n) && !waits(c) && c.standing() != Standing::Out && c.standing() != Standing::NeedsDevice
            };
            if p.contacts.iter().any(busy) {
                return;
            }
            let asks = |e: &&Entry| !e.mine && matches!(e.what(), Some(What::Invite { .. })) && e.at + 600 > now;
            let of = |c: &suite_messages::phone::Contact| Some((c.n, c.log.values().rev().find(asks)?.id));
            p.contacts.iter().filter(|c| !is_group(c.n)).filter_map(of).collect()
        };
        for (n, id) in open.into_iter().take(1) {
            let name = format!("Person {i}");
            let _ = self.with(i, |p, now, r| p.accept_into(n, &id, &name, now, r));
        }
    }

    fn all_turn(&mut self, times: usize) {
        for _ in 0..times {
            self.pass(PACE);
            (0..self.people.len()).for_each(|i| self.turn(i));
        }
        self.note_since();
    }

    fn note_since(&mut self) {
        let now = self.now();
        for i in 0..self.people.len() {
            match self.group(i) {
                Some(_) if self.people[i].since == 0 => self.people[i].since = now,
                None if !self.waits(i) => self.people[i].since = 0,
                _ => {}
            }
        }
    }

    fn waits(&self, i: usize) -> bool {
        let p = self.people[i].phone.lock().unwrap();
        let of = |c: &suite_messages::phone::Contact| is_group(c.n) && c.standing() != Standing::Out;
        p.contacts.iter().any(of)
    }

    fn meet(&mut self, a: usize, b: usize) {
        let n = self.with(a, |p, now, r| p.invite(&format!("Friend {b}"), now, r).unwrap());
        let letters = self.people[a].phone.lock().unwrap().letters(n).unwrap();
        let m = self.with(b, |p, now, r| p.accept(&letters, &format!("Friend {a}"), now, r).unwrap());
        self.people[a].who.insert(b, n);
        self.people[b].who.insert(a, m);
    }

    /// The number of the group that they are in.
    fn group(&self, i: usize) -> Option<u32> {
        let p = self.people[i].phone.lock().unwrap();
        p.contacts.iter().find(|c| c.standing() == Standing::Group).map(|c| c.n)
    }

    fn g(&self, i: usize) -> u32 {
        self.group(i).unwrap_or_else(|| panic!("{i} is in no group: {}", self.inside(i)))
    }

    fn me(&self, i: usize) -> Mid {
        let n = self.g(i);
        self.people[i].phone.lock().unwrap().crowd(n).unwrap().group().unwrap().me
    }

    fn inside(&self, i: usize) -> String {
        let p = self.people[i].phone.lock().unwrap();
        let of = |c: &suite_messages::phone::Contact| {
            let g = c.crowd.as_ref().and_then(|w| w.group()).map(|g| g.inside());
            format!("\n   {} {:?} {g:?}", c.n, c.standing())
        };
        p.contacts.iter().filter(|c| is_group(c.n)).map(of).collect()
    }

    /// Who is in the list that `i` knows, as people.
    fn members(&self, i: usize) -> Vec<Mid> {
        let n = self.g(i);
        let p = self.people[i].phone.lock().unwrap();
        p.crowd(n).unwrap().group().unwrap().state().members.iter().map(|m| m.id).collect()
    }

    fn write(&mut self, i: usize, reply: Option<Id>) -> Option<Id> {
        let n = self.group(i)?;
        self.count += 1;
        let long = if self.count.is_multiple_of(9) { "x".repeat(self.count * 37 % 9000) } else { String::new() };
        let text = format!("{i} says {}.{long}", self.count);
        let (to, me) = (self.members(i), self.me(i));
        let how = How { reply, ..Default::default() };
        let id = self.with(i, |p, now, r| p.write(n, &text, how, now, r)).ok()?;
        self.sent.insert(text, Sent { by: i, me, at: self.now(), to, gone: None, before: None });
        Some(id)
    }

    fn see<T>(&self, i: usize, id: &Id, f: impl FnOnce(&Entry) -> T) -> T {
        let n = self.g(i);
        let p = self.people[i].phone.lock().unwrap();
        f(p.contact(n).unwrap().entry(id).unwrap_or_else(|| panic!("{i} doesn't have it")))
    }

    /// Four people who know the first one, and are in a group.
    fn calm(seed: u64, people: usize) -> World {
        let mut w = World::new(seed, people);
        (1..people).for_each(|i| w.meet(0, i));
        w.all_turn(60);
        let n = w.with(0, |p, now, r| p.start_group("The group", "Person 0", now, r).unwrap());
        for i in 1..people {
            let who = w.people[0].who[&i];
            w.with(0, |p, now, r| p.invite_into(n, who, now, r).unwrap());
        }
        let all = |w: &World| (0..people).all(|i| w.group(i).is_some() && w.members(i).len() == people);
        let mut minutes = 0;
        while !all(&w) {
            w.all_turn(30);
            minutes += 1;
            assert!(minutes < 40, "{:?}", (0..people).map(|i| w.inside(i)).collect::<Vec<_>>());
        }
        println!("{seed}: all {people} are in it after {minutes} minutes");
        w
    }
}

#[test]
fn what_people_do_in_a_group() {
    let mut w = World::calm(1, 4);
    let at: Vec<u32> = (0..4).map(|i| w.g(i)).collect();
    // A message, and who has it.
    let id = w.write(1, None).unwrap();
    w.all_turn(5);
    assert!((0..4).all(|i| w.see(i, &id, |e| e.text().unwrap().starts_with("1 says"))));
    w.all_turn(200);
    {
        let p = w.people[1].phone.lock().unwrap();
        let c = p.contact(at[1]).unwrap();
        let e = c.entry(&id).unwrap();
        assert_eq!((c.state(e), e.among.as_ref().unwrap().had.len()), (State::Arrived, 3));
    }
    assert_eq!(w.people[2].phone.lock().unwrap().contact(at[2]).unwrap().unread, 1);
    // Names are those that we gave them, if they are our contacts.
    let me: Vec<Mid> = (0..4).map(|i| w.me(i)).collect();
    let name = |w: &World, i: usize, k: usize| w.people[i].phone.lock().unwrap().name_of(at[i], &me[k]);
    w.all_turn(600);
    assert_eq!(name(&w, 0, 2), ("Friend 2".into(), Some(w.people[0].who[&2])));
    assert_eq!(name(&w, 2, 0), ("Friend 0".into(), Some(w.people[2].who[&0])));
    assert_eq!(name(&w, 2, 1), ("Person 1".into(), None));
    // An answer, reactions, and another text.
    let answer = w.write(2, Some(id)).unwrap();
    w.with(3, |p, now, r| p.react(at[3], id, "\u{2764}", now, r).unwrap());
    w.with(0, |p, now, r| p.react(at[0], id, "+", now, r).unwrap());
    w.with(1, |p, now, r| p.edit(at[1], &id, "something else", now, r).unwrap());
    assert!(w.with(2, |p, now, r| p.edit(at[2], &id, "not mine", now, r)).is_err());
    w.all_turn(30);
    w.with(0, |p, now, r| p.react(at[0], id, "", now, r).unwrap());
    w.all_turn(30);
    for i in 0..4 {
        w.see(i, &id, |e| {
            assert_eq!(e.text(), Some("something else"), "{i}");
            let marks = e.among.as_ref().unwrap().marks();
            assert_eq!(marks, [(me[3], "\u{2764}")], "{i}");
        });
        assert!(w.see(i, &answer, |e| matches!(e.what(), Some(What::Text { reply: Some(r), .. }) if *r == id)));
    }
    // An answer to somebody and a mention call them, and only them. Only an admin can call everybody.
    let called = |w: &World, i: usize| w.people[i].phone.lock().unwrap().crowd(at[i]).unwrap().called;
    assert_eq!((0..4).map(|i| called(&w, i)).collect::<Vec<_>>(), [0, 1, 0, 0]);
    let text = format!("look, {}!", mention(&me[3]));
    w.with(1, |p, now, r| p.write(at[1], &text, How::default(), now, r).unwrap());
    let text = format!("{} from somebody", mention(&EVERYONE));
    w.with(2, |p, now, r| p.write(at[2], &text, How::default(), now, r).unwrap());
    w.all_turn(20);
    assert_eq!((0..4).map(|i| called(&w, i)).collect::<Vec<_>>(), [0, 1, 0, 1]);
    let spoken =
        w.people[2].phone.lock().unwrap().spoken(at[2], &format!("{} and {}", mention(&me[0]), mention(&me[1])));
    assert_eq!(spoken, "@Friend 0 and @Person 1");
    w.with(0, |p, now, r| p.write(at[0], &mention(&EVERYONE), How::default(), now, r).unwrap());
    w.all_turn(20);
    assert_eq!((0..4).map(|i| called(&w, i)).collect::<Vec<_>>(), [0, 2, 1, 2]);
    (0..4).for_each(|i| w.with(i, |p, now, _| p.looked(at[i], now)));
    assert_eq!((0..4).map(|i| called(&w, i)).collect::<Vec<_>>(), [0; 4]);
    // Somebody takes back what they wrote, and an admin deletes what somebody else wrote.
    w.with(1, |p, now, r| p.take_back(at[1], &id, now, r).unwrap());
    assert!(w.with(1, |p, now, r| p.remove_message(at[1], &answer, now, r)).is_err());
    w.with(0, |p, now, r| p.remove_message(at[0], &answer, now, r).unwrap());
    w.all_turn(30);
    for i in 0..4 {
        assert_eq!(w.see(i, &id, |e| e.what().cloned()), Some(What::Taken), "{i}");
        w.see(i, &answer, |e| {
            assert_eq!((e.what(), e.among.as_ref().unwrap().removed), (Some(&What::Taken), Some(me[0])), "{i}")
        });
        // Nothing of it is left in the notes.
        let notes = w.people[i].notes.all.lock().unwrap();
        let there = |t: &str| notes.values().any(|v| v.windows(t.len()).any(|x| x == t.as_bytes()));
        assert!(!there("something else") && !there("2 says"), "{i}");
    }
}

/// Everybody's phone gets the block of a ring, and one that sleeps knows what was written before it looks into the lane.
#[test]
fn a_message_rings_for_the_whole_group() {
    let mut w = World::calm(3, 4);
    w.all_turn(300);
    let at: Vec<u32> = (0..4).map(|i| w.g(i)).collect();
    let how = || How { reply: None, effect: 0, gone: 0 };
    let read = |w: &World, i: usize, id: &Id| {
        let p = w.people[i].phone.lock().unwrap();
        let text = p.contact(at[i]).unwrap().entry(id).and_then(|e| e.text().map(str::len));
        (text, p.is_coming(at[i]))
    };
    let mut rings = vec![];
    let mut say = |w: &mut World, text: &str| {
        let id = w.with(0, |p, now, r| p.write(at[0], text, how(), now, r).unwrap());
        for _ in 0..200 {
            w.pass(1);
            w.turn(0);
            if let Some((n, block)) = w.with(0, |p, now, r| p.knock(now, r)) {
                assert_eq!((n, block.len()), (at[0], 1024));
                w.with(0, |p, now, _| p.knocked(n, true, now));
                rings.push(block.clone());
                return (id, block);
            }
        }
        panic!("nobody rang");
    };
    let ring = |w: &mut World, i: usize, b: &[u8]| w.with(i, |p, now, r| p.bell(b, now, r));
    // Two that sleep. The one who rang gets it back like everybody else.
    let (one, block) = say(&mut w, "hello");
    (0..3).for_each(|i| ring(&mut w, i, &block));
    assert_eq!((read(&w, 1, &one), read(&w, 2, &one)), ((Some(5), false), (Some(5), false)));
    assert_eq!(w.people[1].phone.lock().unwrap().contact(at[1]).unwrap().unread, 1);
    assert_eq!(read(&w, 3, &one), (None, false));
    // One that has it through the lane already learns nothing new, and neither does one that hears the same ring again.
    w.turn(3);
    assert_eq!(read(&w, 3, &one).0, Some(5));
    [1, 3].into_iter().for_each(|i| ring(&mut w, i, &block));
    assert_eq!((read(&w, 1, &one), read(&w, 3, &one)), ((Some(5), false), (Some(5), false)));
    assert_eq!(w.people[1].phone.lock().unwrap().contact(at[1]).unwrap().unread, 1);
    // Of a long one the ring only says that it is there.
    let (two, block) = say(&mut w, &"long ".repeat(700));
    ring(&mut w, 1, &block);
    assert_eq!(read(&w, 1, &two), (None, true));
    // Everything comes through the lane as well, once.
    w.all_turn(120);
    for (i, n) in at.iter().enumerate() {
        assert_eq!((read(&w, i, &one), read(&w, i, &two)), ((Some(5), false), (Some(3499), false)), "{i}");
        let p = w.people[i].phone.lock().unwrap();
        assert_eq!(p.contact(*n).unwrap().log.values().filter(|e| e.text().is_some()).count(), 2);
    }
    // When everybody has it, nobody is rung for it again, also not after a new start.
    w.with(0, |p, now, _| p.wake_knocks(now));
    assert!(w.with(0, |p, now, r| p.knock(now, r)).is_none());
    // One that isn't in the group can do nothing with it, and a changed one is nothing.
    let mut bad = block.clone();
    bad[500] ^= 1;
    ring(&mut w, 2, &bad);
    assert!(!read(&w, 2, &two).1);
    // Whoever doesn't want rings makes none.
    w.with(0, |p, now, r| p.set_quiet(true, now, r));
    w.with(0, |p, now, r| p.write(at[0], "quietly", how(), now, r).unwrap());
    for _ in 0..100 {
        w.pass(1);
        w.turn(0);
        assert!(w.with(0, |p, now, r| p.knock(now, r)).is_none());
    }
}

#[test]
fn polls_pins_and_files() {
    let mut w = World::calm(2, 4);
    let at: Vec<u32> = (0..4).map(|i| w.g(i)).collect();
    let me: Vec<Mid> = (0..4).map(|i| w.me(i)).collect();
    let answers = ["One".to_string(), " ".into(), "Two".into(), "Three".into()];
    let id = w.with(1, |p, now, r| p.poll(at[1], "Which?", &answers, false, now, r).unwrap());
    w.all_turn(10);
    for (i, k) in [(0, 0), (1, 2), (2, 2), (3, 1)] {
        w.with(i, |p, now, r| p.vote(at[i], &id, &[k], now, r).unwrap());
    }
    assert!(w.with(0, |p, now, r| p.vote(at[0], &id, &[0, 1], now, r)).is_err());
    assert!(w.with(0, |p, now, r| p.vote(at[0], &id, &[3], now, r)).is_err());
    w.all_turn(10);
    w.with(3, |p, now, r| p.vote(at[3], &id, &[0], now, r).unwrap());
    w.all_turn(10);
    assert!(w.with(2, |p, now, r| p.end_poll(at[2], &id, now, r)).is_err());
    w.with(1, |p, now, r| p.end_poll(at[1], &id, now, r).unwrap());
    w.all_turn(10);
    assert!(w.with(0, |p, now, r| p.vote(at[0], &id, &[1], now, r)).is_err());
    let mut both = vec![me[0], me[3]];
    both.sort();
    let mut two = vec![me[1], me[2]];
    two.sort();
    for i in 0..4 {
        w.see(i, &id, |e| assert_eq!(e.among.as_ref().unwrap().tally(3), [both.clone(), vec![], two.clone()], "{i}"));
    }
    // On top for everybody, at most three at a time.
    let ids: Vec<Id> = (0..4).map(|i| w.write(i, None).unwrap()).collect();
    w.all_turn(10);
    for id in &ids {
        w.with(2, |p, now, r| p.pin_message(at[2], id, true, now, r).unwrap());
        w.all_turn(3);
    }
    w.with(3, |p, now, r| p.pin_message(at[3], &ids[2], false, now, r).unwrap());
    w.all_turn(5);
    for (i, n) in at.iter().enumerate() {
        let p = w.people[i].phone.lock().unwrap();
        assert_eq!(p.crowd(*n).unwrap().pinned(), [ids[3], ids[1], ids[0]], "{i}");
    }
    // A picture with words, which everybody gets without asking.
    let bytes: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
    let like = File { name: "a.jpg".into(), picture: Some((800, 600, vec![7; 6000])), ..Default::default() };
    let (file, parts) = Phone::cut(like, &bytes, &mut |b| b.fill(3)).unwrap();
    w.people[1].notes.all.lock().unwrap().extend(parts.into_iter().map(|(n, b)| (piece_key(&n), b)));
    let id = w.with(1, |p, now, r| p.send_cut(at[1], file, "Look at this", How::default(), now, r).unwrap());
    w.all_turn(60);
    for i in 0..4 {
        let file = w.see(i, &id, |e| {
            assert_eq!(e.text(), Some("Look at this"), "{i}");
            e.file().unwrap().clone()
        });
        assert_eq!(file.picture, Some((800, 600, vec![])));
        let notes = w.people[i].notes.all.lock().unwrap();
        assert_eq!(Phone::join(&file, &mut |k| notes.get(k).cloned()), Some(bytes.clone()), "{i}");
    }
    // One that is too large says so before anything is sent.
    let (file, _) = Phone::cut(File::default(), &vec![0; 17 << 20], &mut |b| b.fill(4)).unwrap();
    let r = w.with(1, |p, now, r| p.send_cut(at[1], file, "", How::default(), now, r));
    assert!(r.unwrap_err().contains("16 MB"));
    // What is only for two.
    assert!(w.with(1, |p, now, r| p.start_game(at[1], 1, Begins::Coin, now, r)).is_err());
    assert!(w.with(1, |p, now, r| p.ask_proof(at[1], "x", now, r)).is_err());
}

#[test]
fn how_a_group_is_run() {
    let mut w = World::calm(3, 5);
    let at: Vec<u32> = (0..5).map(|i| w.g(i)).collect();
    let me: Vec<Mid> = (0..5).map(|i| w.me(i)).collect();
    // Everybody can name it. Only admins can say who may write.
    w.with(2, |p, now, _| p.change_group(at[2], Act::Name("Another name".into()), now).unwrap());
    assert!(w.with(2, |p, now, _| p.change_group(at[2], Act::May(may::PIN), now)).is_err());
    w.with(0, |p, now, _| p.change_group(at[0], Act::Admin { who: me[1], on: true }, now).unwrap());
    w.all_turn(30);
    w.with(1, |p, now, _| p.change_group(at[1], Act::May(may::NAME | may::PIN), now).unwrap());
    w.all_turn(30);
    for (i, n) in at.iter().enumerate() {
        assert_eq!(w.people[i].phone.lock().unwrap().contact(*n).unwrap().name, "Another name", "{i}");
    }
    assert!(w.write(2, None).is_none() && w.write(1, None).is_some());
    let e = w.with(2, |p, now, r| p.write(at[2], "no", How::default(), now, r));
    assert_eq!(e, Err("Only admins can write in this group."));
    // The changes are lines in the conversation.
    let lines = |w: &World, i: usize| {
        let p = w.people[i].phone.lock().unwrap();
        let c = p.contact(at[i]).unwrap();
        let of = |e: &Entry| if let Some(What::Changed { kind, .. }) = e.what() { Some(*kind) } else { None };
        c.log.values().filter_map(of).collect::<Vec<_>>()
    };
    // Two at the same moment go in one order for everybody.
    assert_eq!((lines(&w, 0).len(), lines(&w, 0).last()), (8, Some(&11)));
    (1..5).for_each(|i| assert!(lines(&w, 0).ends_with(&lines(&w, i)), "{i}"));
    w.with(1, |p, now, _| p.change_group(at[1], Act::May(may::FIRST), now).unwrap());
    // Messages disappear after an hour, once everybody has them.
    w.with(0, |p, now, _| p.change_group(at[0], Act::Gone(3600), now).unwrap());
    w.all_turn(30);
    let id = w.write(3, None).unwrap();
    w.all_turn(300);
    (0..5).for_each(|i| w.with(i, |p, now, _| p.looked(at[i], now)));
    // Until then the text is in the conversation and among the records that are kept for the others. It leaves both at once, though records
    // otherwise stay a day longer than everybody needs them.
    let kept = |w: &World, i: usize| {
        let notes = w.people[i].notes.all.lock().unwrap();
        let with = notes.iter().filter(|(_, v)| v.windows(6).any(|x| x == b"3 says"));
        with.map(|(k, _)| k.starts_with("g/")).collect::<std::collections::HashSet<bool>>().len()
    };
    (0..5).for_each(|i| assert_eq!(kept(&w, i), 2, "{i}"));
    w.pass(3700);
    w.all_turn(5);
    (0..5).for_each(|i| assert_eq!(kept(&w, i), 0, "{i}"));
    for (i, n) in at.iter().enumerate() {
        let p = w.people[i].phone.lock().unwrap();
        assert!(p.contact(*n).unwrap().entry(&id).is_none(), "{i}");
        let notes = w.people[i].notes.all.lock().unwrap();
        assert!(!notes.values().any(|v| v.windows(6).any(|x| x == b"3 says")), "{i}");
    }
    w.with(0, |p, now, _| p.change_group(at[0], Act::Gone(0), now).unwrap());
    w.all_turn(30);
    // Two members who didn't know each other become contacts.
    let n = w.with(3, |p, now, r| p.ask_member(at[3], &me[4], now, r).unwrap());
    w.all_turn(30);
    let offers = |w: &World, i: usize| {
        let p = w.people[i].phone.lock().unwrap();
        let of = |e: &Entry| match e.what() {
            Some(What::Offer { letters, group }) => Some((*group, letters.clone())),
            _ => None,
        };
        p.contact(at[i]).unwrap().log.values().filter_map(of).collect::<Vec<_>>()
    };
    let theirs = offers(&w, 4);
    assert_eq!((theirs.len(), theirs[0].0, offers(&w, 2).len()), (1, false, 0));
    let m = w.with(4, |p, now, r| p.accept(&theirs[0].1, "Friend 3", now, r).unwrap());
    w.all_turn(30);
    assert_eq!(w.people[3].phone.lock().unwrap().contact(n).unwrap().standing(), Standing::Connected);
    // Soon the group shows who it is.
    w.pass(7 * 3600);
    w.all_turn(60);
    assert_eq!(w.people[4].phone.lock().unwrap().name_of(at[4], &me[3]), ("Friend 3".into(), Some(m)));
    // Somebody is removed. They keep what they have and can't write, and hear nothing more.
    assert!(w.with(1, |p, now, _| p.change_group(at[1], Act::Remove(me[0]), now)).is_err());
    w.with(1, |p, now, _| p.change_group(at[1], Act::Remove(me[3]), now).unwrap());
    w.all_turn(30);
    let after = w.write(2, None).unwrap();
    w.all_turn(30);
    {
        let p = w.people[3].phone.lock().unwrap();
        let c = p.contact(at[3]).unwrap();
        assert_eq!((c.standing(), c.entry(&after).is_none(), c.log.len() > 5), (Standing::Out, true, true));
    }
    assert_eq!(
        w.with(3, |p, now, r| p.write(at[3], "still here?", How::default(), now, r)),
        Err("You’re not in this group.")
    );
    // Somebody leaves, and their texts and the keys of the group are gone at once. Only sealed blocks are left until the host has them.
    assert_eq!(w.with(2, |p, _, _| p.remove(at[2])), Err("Leave the group first."));
    assert!(!w.with(2, |p, _, _| p.asks_who_follows(at[2])) && w.with(0, |p, _, _| p.asks_who_follows(at[0])));
    w.with(2, |p, now, r| p.leave(at[2], None, now, r).unwrap());
    assert!(w.people[2].phone.lock().unwrap().contact(at[2]).unwrap().log.is_empty());
    let notes = |w: &World| {
        let all = w.people[2].notes.all.lock().unwrap();
        all.keys().filter(|k| k.starts_with("g/")).map(|k| k[11..].to_string()).collect::<Vec<_>>()
    };
    assert_eq!(notes(&w), ["crowd"]);
    w.all_turn(60);
    assert!(w.people[2].phone.lock().unwrap().contact(at[2]).is_none());
    assert_eq!(notes(&w), Vec::<String>::new());
    let mut left = vec![me[0], me[1], me[4]];
    left.sort();
    for i in [0, 1, 4] {
        let mut now = w.members(i);
        now.sort();
        assert_eq!(now, left, "{i}");
    }
}

/// Somebody taps to leave without a connection, and is back a week later. Until then the others can't know. Nothing is sealed before that, since
/// they keep no key for so long.
#[test]
fn leaving_without_a_connection() {
    let mut w = World::calm(9, 4);
    let (at, me) = (w.g(2), w.me(2));
    w.pass(600);
    w.with(2, |p, now, r| p.leave(at, None, now, r).unwrap());
    assert_eq!(w.people[2].phone.lock().unwrap().contact(at).unwrap().standing(), Standing::Out);
    for _ in 0..7 * 24 {
        w.pass(3600);
        [0, 1, 3].into_iter().for_each(|i| w.turn(i));
    }
    assert!([0, 1, 3].iter().all(|i| w.members(*i).contains(&me)));
    w.all_turn(90);
    assert!([0, 1, 3].iter().all(|i| w.members(*i).len() == 3 && !w.members(*i).contains(&me)));
    assert!(w.people[2].phone.lock().unwrap().contact(at).is_none());
    assert!(!w.people[2].notes.all.lock().unwrap().keys().any(|k| k.starts_with("g/")));
}

#[test]
fn with_a_link_and_again_without_somebody() {
    let mut w = World::calm(4, 4);
    w.people.push(World::new(77, 1).people.pop().unwrap());
    w.people[4].host = BadHost {
        real: w.real.clone(),
        trouble: w.trouble.clone(),
        dice: Mutex::new(Dice(5)),
        who: 4,
        asked: Arc::new(Mutex::new([0; 32])),
    };
    let at: Vec<u32> = (0..4).map(|i| w.g(i)).collect();
    let me: Vec<Mid> = (0..4).map(|i| w.me(i)).collect();
    w.with(0, |p, now, r| p.open_link(at[0], now, r).unwrap());
    w.all_turn(30);
    let link = w.people[1].phone.lock().unwrap().link(at[1]).unwrap().letters();
    assert_eq!(Link::read(&link).unwrap().title, "The group");
    let mut wrong = link.clone().into_bytes();
    wrong[40] = if wrong[40] == b'q' { b'p' } else { b'q' };
    assert!(w.with(4, |p, now, r| p.ask_into(std::str::from_utf8(&wrong).unwrap(), "Five", now, r)).is_err());
    let n = w.with(4, |p, now, r| p.ask_into(&link, "Five", now, r).unwrap());
    assert!(w.with(4, |p, now, r| p.ask_into(&link, "Five", now, r)).is_err());
    w.all_turn(30);
    let asking = |w: &World, i: usize| {
        let p = w.people[i].phone.lock().unwrap();
        p.crowd(at[i]).unwrap().group().unwrap().asking()
    };
    assert_eq!((asking(&w, 0).len(), asking(&w, 1).len()), (1, 0));
    assert_eq!(w.people[4].phone.lock().unwrap().contact(n).unwrap().standing(), Standing::Waiting);
    let (once, name) = asking(&w, 0).remove(0);
    assert_eq!(name, "Five");
    w.with(0, |p, now, _| p.let_in(at[0], &once, true, now).unwrap());
    w.all_turn(100);
    assert_eq!((w.g(4), w.members(4).len(), w.members(2).len()), (n, 5, 5));
    let id = w.write(4, None).unwrap();
    w.all_turn(10);
    assert!((0..5).all(|i| w.see(i, &id, |e| e.text().unwrap().starts_with("4 says"))));
    // A link ends by itself.
    w.pass(15 * DAY);
    w.all_turn(100);
    assert!(w.people[1].phone.lock().unwrap().link(at[1]).is_none());
    // One of them, who isn't an admin, begins again without the one who started it.
    let new = w.with(1, |p, now, r| p.start_again(at[1], Some(&me[0]), now, r).unwrap());
    w.all_turn(30);
    let offer = |w: &World, i: usize, n: u32| {
        let p = w.people[i].phone.lock().unwrap();
        let of = |e: &Entry| match e.what() {
            Some(What::Offer { group: true, letters }) => Some(letters.clone()),
            _ => None,
        };
        p.contact(n).unwrap().log.values().find_map(of)
    };
    assert_eq!(offer(&w, 0, at[0]), None);
    let theirs = offer(&w, 2, at[2]).unwrap();
    let n = w.with(2, |p, now, r| p.ask_into(&theirs, "Person 2", now, r).unwrap());
    w.all_turn(30);
    let once = w.people[1].phone.lock().unwrap().crowd(new).unwrap().group().unwrap().asking()[0].0;
    w.with(1, |p, now, _| p.let_in(new, &once, true, now).unwrap());
    w.all_turn(100);
    let p = w.people[2].phone.lock().unwrap();
    assert_eq!((p.contact(n).unwrap().standing(), &p.contact(n).unwrap().name[..]), (Standing::Group, "The group"));
}

/// Somebody says yes and is let in. Then their notes are from before that, and nobody has the keys any more that the group knows them by.
#[test]
fn whoever_says_yes_again_takes_their_own_place() {
    let mut w = World::calm(5, 3);
    let (n, who) = (w.g(0), w.people[0].who[&2]);
    w.pass(700);
    w.all_turn(30);
    w.with(0, |p, now, _| {
        let m = *p.crowd(n).unwrap().known.iter().find(|k| *k.1 == who).unwrap().0;
        p.change_group(n, Act::Remove(m), now).unwrap()
    });
    w.all_turn(60);
    assert!(w.group(2).is_none() && w.members(0).len() == 2);
    // The copy is from when the invitation was there, and they hadn't said yes.
    w.with(0, |p, now, r| p.invite_into(n, who, now, r).unwrap());
    let mut copy = None;
    while w.group(2).is_none() {
        let before = w.people[2].notes.all.lock().unwrap().clone();
        w.all_turn(1);
        if w.waits(2) && copy.is_none() {
            copy = Some(before);
        }
    }
    w.all_turn(60);
    let first = w.me(2);
    assert!(w.members(0).contains(&first));
    let p = &mut w.people[2];
    *p.notes.all.lock().unwrap() = copy.unwrap();
    *p.phone.lock().unwrap() = open(&p.notes);
    assert!(w.group(2).is_none() && !w.waits(2));
    for _ in 0..40 {
        if w.group(2).is_some() {
            break;
        }
        let copied: Vec<u32> =
            w.people[2].phone.lock().unwrap().contacts.iter().filter(|c| c.copied).map(|c| c.n).collect();
        copied.iter().for_each(|n| w.with(2, |p, _, _| p.go_on(*n).unwrap()));
        w.all_turn(60);
    }
    w.all_turn(60);
    let now = w.me(2);
    assert!(now != first);
    for i in 0..3 {
        let list = w.members(i);
        assert!(list.len() == 3 && list.contains(&now) && !list.contains(&first), "{i}: {list:?}");
    }
    let id = w.write(2, None).unwrap();
    w.all_turn(30);
    w.see(0, &id, |e| assert_eq!(e.among.as_ref().unwrap().by, now));
}

/// The first one knows the others, and starts a group. Nobody says yes by themselves.
fn shy_ones(seed: u64) -> (World, u32, Vec<u32>) {
    let mut w = World::new(seed, 4);
    (1..4).for_each(|i| w.meet(0, i));
    w.meet(1, 2);
    w.all_turn(60);
    (0..4).for_each(|i| w.people[i].shy = true);
    let n = w.with(0, |p, now, r| p.start_group("The group", "Person 0", now, r).unwrap());
    let who = (0..4).map(|i| if i == 0 { 0 } else { w.people[0].who[&i] }).collect();
    (w, n, who)
}

impl World {
    fn waiting(&self, i: usize, n: u32) -> Vec<u32> {
        self.people[i].phone.lock().unwrap().waiting(n)
    }

    /// The invitation to a group that `i` has from `from`, if it is still there.
    fn invitation(&self, i: usize, from: usize) -> Option<(u32, Id)> {
        let p = self.people[i].phone.lock().unwrap();
        let n = self.people[i].who[&from];
        let asks = |e: &&Entry| !e.mine && matches!(e.what(), Some(What::Invite { .. }));
        p.contact(n).unwrap().log.values().rev().find(asks).map(|e| (n, e.id))
    }

    fn yes(&mut self, i: usize, from: usize) {
        let (n, id) = self.invitation(i, from).expect("an invitation");
        self.with(i, |p, now, r| p.accept_into(n, &id, "Somebody", now, r).unwrap());
        self.all_turn(60);
    }
}

/// Only the one who invited knows who hasn't come yet, and it is over once they came, also if they are out again.
#[test]
fn who_is_invited_and_not_there_yet() {
    let (mut w, n, who) = shy_ones(11);
    assert!(w.waiting(0, n).is_empty());
    for k in &who[1..3] {
        w.with(0, |p, now, r| p.invite_into(n, *k, now, r).unwrap());
    }
    assert_eq!(w.waiting(0, n), [who[1], who[2]]);
    // A message that has nobody to go to is sent, and not delivered.
    let text = "anybody here?";
    let id = w.with(0, |p, now, r| p.write(n, text, How::default(), now, r).unwrap());
    w.all_turn(20);
    assert_eq!(w.see(0, &id, |e| e.among.as_ref().unwrap().had.len()), 0);
    {
        let p = w.people[0].phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        assert_eq!(c.state(c.entry(&id).unwrap()), State::AtHost);
    }
    // One says no, which nobody hears of.
    let (from, invitation) = w.invitation(2, 0).unwrap();
    w.with(2, |p, _, _| p.played(from, &invitation).unwrap());
    w.all_turn(30);
    assert_eq!(w.waiting(0, n), [who[1], who[2]]);
    // One says yes. They don't see what was written before.
    w.yes(1, 0);
    assert_eq!(w.waiting(0, n), [who[2]]);
    let g = w.g(1);
    assert!(w.waiting(1, g).is_empty(), "only the one who invited knows");
    assert!(!w.people[1].phone.lock().unwrap().contact(g).unwrap().log.values().any(|e| e.text() == Some(text)));
    // Somebody else brings in the other one.
    let (one, me) = (w.me(1), w.me(0));
    assert!(one != me);
    w.with(0, |p, now, _| p.change_group(n, Act::Admin { who: one, on: true }, now).unwrap());
    w.all_turn(60);
    let two = w.people[1].who[&2];
    w.with(1, |p, now, r| p.invite_into(g, two, now, r).unwrap());
    w.all_turn(30);
    w.yes(2, 1);
    assert_eq!(w.members(0).len(), 3);
    assert!(w.waiting(0, n).is_empty());
    // Removed, they aren't invited any more.
    let theirs = w.me(2);
    w.with(0, |p, now, _| p.change_group(n, Act::Remove(theirs), now).unwrap());
    w.all_turn(60);
    assert_eq!(w.members(0).len(), 2);
    assert!(w.waiting(0, n).is_empty(), "{:?}", w.waiting(0, n));
    // Nor is somebody who left.
    let g = w.g(1);
    w.with(1, |p, now, r| p.leave(g, None, now, r).unwrap());
    w.all_turn(90);
    assert!(w.waiting(0, n).is_empty(), "{:?}", w.waiting(0, n));
    // Until they are asked again.
    w.with(0, |p, now, r| p.invite_into(n, who[1], now, r).unwrap());
    assert_eq!(w.waiting(0, n), [who[1]]);
}

/// A cancelled invitation can't be answered, and a yes to it doesn't count.
#[test]
fn an_invitation_that_is_cancelled() {
    let (mut w, n, who) = shy_ones(12);
    w.with(0, |p, now, r| p.invite_into(n, who[1], now, r).unwrap());
    w.with(0, |p, now, r| p.invite_into(n, who[2], now, r).unwrap());
    w.all_turn(30);
    // Twice asked is once waiting, and both messages go when it is cancelled.
    w.with(0, |p, now, r| p.invite_into(n, who[1], now, r).unwrap());
    w.all_turn(900);
    let (from, id) = w.invitation(1, 0).unwrap();
    w.with(0, |p, now, r| p.cancel_invite(n, who[1], now, r).unwrap());
    assert_eq!(w.waiting(0, n), [who[2]]);
    w.all_turn(30);
    assert!(w.invitation(1, 0).is_none());
    assert!(w.with(1, |p, now, r| p.accept_into(from, &id, "Somebody", now, r)).is_err());
    // The other one says yes while it is cancelled and hasn't heard of that.
    let (from, id) = w.invitation(2, 0).unwrap();
    w.with(0, |p, now, r| p.cancel_invite(n, who[2], now, r).unwrap());
    w.with(2, |p, now, r| p.accept_into(from, &id, "Somebody", now, r).unwrap());
    w.all_turn(200);
    assert_eq!(w.members(0).len(), 1);
    assert!(w.group(2).is_none() && w.waiting(0, n).is_empty());
}

// ---- storms ---------------------------------------------------------------------------------------------

impl World {
    /// The device names a new phone, and gives back what the book at the host knows.
    fn replace(&mut self, i: usize) {
        let now = self.now();
        if self.people.iter().any(|p| p.replaced + 2 * 3600 > now) || self.group(i).is_none() {
            return;
        }
        let most = self.heard_of(i);
        let p = &mut self.people[i];
        let g = p.phone.lock().unwrap().generation();
        let d = &mut p.dice;
        let mut random = |b: &mut [u8]| d.fill(b);
        let ask = Request::Everyday { wallet: CHAT, generation: g };
        let Answer::Everyday(old) = p.device.answer(&ask, &mut random).unwrap() else { panic!() };
        let Some(found) = away::find(&old, PACE, &*self.real, now, None).unwrap() else { return };
        if found.groups() == 0 {
            return;
        }
        let a = given(&p.device, &found.requests(g + 1), &mut random);
        let s = found.book.seal_generation;
        let mut phone = found.phone(give(a, g + 1, s), now, &mut random).unwrap();
        for (n, q) in phone.moves() {
            let a = p.device.answer(&q, &mut random).unwrap();
            phone.moved(&n, &a).unwrap();
        }
        let old = p.phone.lock().unwrap();
        // Somebody whom they met after the last book isn't in it.
        p.who.retain(|_, n| {
            let context = &old.contact(*n).unwrap().context;
            let now = phone.contacts.iter().find(|c| c.context == *context).map(|c| c.n);
            *n = now.unwrap_or_default();
            now.is_some()
        });
        let me = old.contacts.iter().find_map(|c| c.crowd.as_ref()?.group().map(|g| g.me));
        drop(old);
        p.copies.clear();
        p.notes.all.lock().unwrap().clear();
        (p.broken, p.replaced, p.double) = (now, now, p.double.or(me.filter(|_| p.old)));
        tell(|| format!("{now} {i} has a new phone"));
        *p.phone.lock().unwrap() = phone;
        self.with(i, |_, _, _| ());
        // What they deleted without a connection was only on the phone that is gone.
        for s in self.sent.values_mut().filter(|s| s.gone.is_some_and(|g| g.0 == i)) {
            s.before = s.before.filter(|(_, n)| most > *n);
        }
    }

    fn set_back(&mut self, i: usize) {
        let now = self.now();
        if self.people[i].copies.is_empty() {
            return;
        }
        let p = &mut self.people[i];
        let k = p.dice.below(p.copies.len());
        *p.notes.all.lock().unwrap() = p.copies[k].clone();
        p.copies.truncate(k + 1);
        *p.phone.lock().unwrap() = open(&p.notes);
        (p.broken, p.old) = (now, true);
        self.lose(i);
        tell(|| format!("{now} {i} has old notes"));
    }

    fn something(&mut self, d: &mut Dice) {
        let i = d.below(self.people.len());
        let Some(n) = self.group(i) else { return };
        let some: Vec<(Id, bool, Option<String>, u8)> = {
            let p = self.people[i].phone.lock().unwrap();
            let kind = |e: &Entry| match e.what() {
                Some(What::Text { .. }) => 1,
                Some(What::Poll { .. }) => 2,
                _ => 0,
            };
            let of = |e: &Entry| (e.id, e.mine, e.text().map(String::from), kind(e));
            p.contact(n).unwrap().log.values().rev().map(of).filter(|e| e.3 > 0).take(8).collect()
        };
        let any = (!some.is_empty()).then(|| some[d.below(some.len())].clone());
        let me = self.me(i);
        match (d.below(24), any) {
            (0..=3, Some((id, ..))) => {
                let mark = ["\u{2764}", "+", ""][d.below(3)];
                let _ = self.with(i, |p, now, r| p.react(n, id, mark, now, r));
            }
            (4 | 5, Some((id, true, Some(text), 1))) => {
                let new = format!("{text} changed {}", d.below(1000));
                let _ = self.with(i, |p, now, r| p.edit(n, &id, &new, now, r));
            }
            (6, Some((id, true, Some(text), 1))) => {
                if self.with(i, |p, now, r| p.take_back(n, &id, now, r)).is_ok() {
                    self.gone(i, &id, &text);
                }
            }
            (7, Some((id, false, Some(text), 1))) => {
                if self.with(i, |p, now, r| p.remove_message(n, &id, now, r)).is_ok() {
                    self.gone(i, &id, &text);
                }
            }
            (8, _) => {
                let answers = ["One".to_string(), "Two".into(), "Three".into()];
                let _ = self.with(i, |p, now, r| p.poll(n, "Which?", &answers, true, now, r));
            }
            (9..=11, Some((id, _, _, 2))) => {
                let picks: Vec<u8> = (0..3).filter(|_| d.chance(50)).collect();
                let _ = self.with(i, |p, now, r| p.vote(n, &id, &picks, now, r));
            }
            (12, Some((id, ..))) => {
                let on = d.chance(70);
                let _ = self.with(i, |p, now, r| p.pin_message(n, &id, on, now, r));
            }
            (13, _) => {
                let mut body = vec![0; 2000];
                d.fill(&mut body);
                let _ = self.with(i, |p, now, r| p.send_file(n, "a.bin", &body, None, How::default(), now, r));
            }
            (14, _) if d.chance(50) => {
                let name = format!("Named {}", d.below(1000));
                let _ = self.with(i, |p, now, _| p.change_group(n, Act::Name(name), now));
            }
            (15, _) if d.chance(40) => {
                let all = self.members(i);
                let who = all[d.below(all.len())];
                let act = match d.below(3) {
                    0 => Act::Remove(who),
                    k => Act::Admin { who, on: k == 1 },
                };
                if who != me {
                    let removes = matches!(act, Act::Remove(_));
                    let done = self.with(i, |p, now, _| p.change_group(n, act, now)).is_ok();
                    let k = (0..self.people.len()).find(|k| self.group(*k).is_some() && self.me(*k) == who);
                    if let Some(k) = k.filter(|_| done && removes) {
                        let (now, p) = (self.now(), &mut self.people[k]);
                        p.removed.push((now, p.online));
                    }
                }
            }
            (16 | 17, _) => {
                // Somebody of our contacts who isn't in it.
                let out: Vec<usize> = (0..self.people.len()).filter(|k| !self.waits(*k)).collect();
                for k in out {
                    if let Some(&c) = self.people[i].who.get(&k) {
                        let _ = self.with(i, |p, now, r| p.invite_into(n, c, now, r));
                    }
                }
            }
            (18, _) if d.chance(10) => {
                // Whoever has nobody above them says who follows.
                let others: Vec<Mid> = self.members(i).into_iter().filter(|m| *m != me).collect();
                let asks = self.with(i, |p, _, _| p.asks_who_follows(n));
                let next = (asks && !others.is_empty()).then(|| others[d.below(others.len())]);
                if self.with(i, |p, now, r| p.leave(n, next.as_ref(), now, r)).is_ok() {
                    self.people[i].left = Some(self.now());
                    tell(|| format!("{} {i} leaves, {next:?} follows", self.now()));
                }
                self.people[i].since = 0;
            }
            (_, any) => {
                let reply = any.filter(|_| d.chance(30)).map(|a| a.0);
                self.write(i, reply);
            }
        }
    }

    /// Invites those again who still wait for the welcome of somebody who is in the group.
    fn again(&mut self) {
        let mut any = false;
        for i in (0..self.people.len()).filter(|i| self.group(*i).is_none()).collect::<Vec<_>>() {
            let from = {
                let p = self.people[i].phone.lock().unwrap();
                let from = p.contacts.iter().filter_map(|c| c.crowd.as_ref()?.waits_for()).next();
                from
            };
            let who = |n: u32| self.people[i].who.iter().find(|w| *w.1 == n).map(|w| *w.0);
            let Some(k) = from.and_then(who) else { continue };
            let (Some(n), Some(&c)) = (self.group(k), self.people[k].who.get(&i)) else { continue };
            any |= self.with(k, |p, now, r| p.invite_into(n, c, now, r)).is_ok();
        }
        for _ in 0..if any { 8 } else { 0 } {
            self.all_turn(60);
            self.pass(DAY / 4);
        }
    }

    fn gone(&mut self, i: usize, id: &Id, text: &str) {
        let now = self.now();
        let first = text.split(" changed ").next().expect("one");
        let before = self.known_of(i, i).unwrap_or(0);
        let s = self.sent.get_mut(first).expect("sent");
        (s.gone, s.before) = (Some((i, now)), Some((*id, before)));
    }

    /// How many records of `k` are known to `i`.
    fn known_of(&self, i: usize, k: usize) -> Option<u32> {
        let of = |i: usize| self.people[i].phone.lock().unwrap();
        let me = of(k).contacts.iter().find_map(|c| c.crowd.as_ref()?.group().map(|g| g.me))?;
        let p = of(i);
        let known = p.contacts.iter().find_map(|c| c.crowd.as_ref()?.group().map(|g| g.known_of(&me)));
        known
    }

    /// How many records of `k` somebody else has.
    fn heard_of(&self, k: usize) -> u32 {
        (0..self.people.len()).filter(|i| *i != k).filter_map(|i| self.known_of(i, k)).max().unwrap_or(0)
    }

    /// After the phone of `k` went back to old notes: what they deleted since then and nobody else has heard of is lost with that.
    fn lose(&mut self, k: usize) {
        let most = self.heard_of(k);
        let p = self.people[k].phone.lock().unwrap();
        let taken = |id: &Id| {
            p.contacts.iter().filter_map(|c| c.entry(id)).any(|e| matches!(e.what(), Some(What::Taken) | None))
        };
        for s in self.sent.values_mut().filter(|s| s.gone.is_some_and(|g| g.0 == k)) {
            s.before = s.before.filter(|(id, n)| most > *n || taken(id));
        }
    }

    /// What somebody sees of each message: the text, the reactions, the votes, and so on.
    /// Without what those in `skip` wrote, marked or voted.
    fn view(&self, i: usize, since: u64, skip: &[Mid]) -> Vec<(Id, String)> {
        let n = self.g(i);
        let p = self.people[i].phone.lock().unwrap();
        let of = |e: &Entry| {
            let a = e.among.as_ref().filter(|a| e.clock >> 10 > since && !skip.contains(&a.by))?;
            if !matches!(e.what(), Some(What::Text { .. } | What::File { .. } | What::Poll { .. } | What::Taken)) {
                return None;
            }
            let marks: Vec<_> =
                a.marks().into_iter().filter(|m| !skip.contains(&m.0)).map(|(m, x)| (m[0], x)).collect();
            let tally: Vec<Vec<_>> =
                a.tally(3).into_iter().map(|v| v.into_iter().filter(|m| !skip.contains(m)).collect()).collect();
            let what = if matches!(e.what(), Some(What::Taken)) { "taken" } else { e.text().unwrap_or("") };
            Some((e.id, format!("{what:.60} by {} {marks:?} {tally:?} {}", a.by[0], e.edits.len())))
        };
        p.contact(n).unwrap().log.values().filter_map(of).collect()
    }

    fn check(&self, seed: u64, breaks: bool) -> Vec<String> {
        let mut out = vec![];
        // Whoever is in no group has left or was removed, and doesn't wait for anything. If the one whose welcome they wait for is gone
        // too, nobody can give it to them any more, and they have to be invited again. So has whoever got notes back from before they said yes.
        let lost = |i: usize| {
            let p = self.people[i].phone.lock().unwrap();
            let from = p.contacts.iter().filter_map(|c| c.crowd.as_ref()?.waits_for()).next();
            drop(p);
            from.map(|n| self.people[i].who.iter().find(|w| *w.1 == n).is_none_or(|w| self.group(*w.0).is_none()))
        };
        let out_of_it = || (0..self.people.len()).filter(|i| self.group(*i).is_none());
        // Everybody has a new phone that asks to be let back in, or has left. Nobody is there any more who could answer.
        let gone = |i: usize| !self.waits(i) || self.people[i].replaced > 0;
        if out_of_it().count() == self.people.len() && out_of_it().all(gone) {
            println!("{seed}: all phones were replaced, and the group is gone");
            return out;
        }
        // Nobody who is left knows the door that they know, because all the others got old notes or new phones too. So nobody can hear them.
        let unknown = |i: usize| {
            let of = |p: &Phone| p.contacts.iter().filter_map(|c| c.crowd.as_ref()?.asks_at()).next();
            let Some(known) = of(&self.people[i].phone.lock().unwrap()) else { return false };
            let has = |k: &usize| {
                let n = self.g(*k);
                self.people[*k].phone.lock().unwrap().crowd(n).unwrap().group().unwrap().knows_door(&known)
            };
            let mut left = (0..self.people.len()).filter(|k| self.group(*k).is_some());
            let all_hit = self.people.iter().all(|p| p.broken > 0);
            all_hit && !left.any(|k| has(&k))
        };
        for i in out_of_it().filter(|i| self.waits(*i) && unknown(*i)) {
            println!("{seed}: {i} can't be let in, because nobody who is left knows their door");
        }
        for i in out_of_it().filter(|i| self.waits(*i) && lost(*i) != Some(true) && !unknown(*i)) {
            out.push(format!("{seed}: {i} still waits, {}", self.inside(i)));
        }
        let ghosts = out_of_it().filter(|i| lost(*i) == Some(true) || self.people[*i].broken > 0).count();
        let inside: Vec<usize> = (0..self.people.len()).filter(|i| self.group(*i).is_some()).collect();
        let head = |i: usize| {
            let n = self.g(i);
            self.people[i].phone.lock().unwrap().crowd(n).unwrap().group().unwrap().words.head()
        };
        let most = inside.iter().copied().max_by_key(|i| inside.iter().filter(|k| head(**k) == head(*i)).count());
        let Some(a) = most else { return out };
        let list = self.members(a);
        for &i in &inside {
            if head(i) != head(a) {
                out.push(format!("{seed}: {i} has another list than {a}"));
            }
        }
        if list.len() < inside.len() || list.len() > inside.len() + ghosts {
            out.push(format!("{seed}: {} are in the list and {} are there", list.len(), inside.len()));
            (0..self.people.len()).for_each(|i| out.push(self.inside(i)));
        }
        if !out.is_empty() {
            return out;
        }
        let gaps = |c: &suite_messages::phone::Contact| {
            // The last that somebody wrote before they were removed can be lost on the way, and nobody sends it again.
            let here = |e: &Entry| e.among.as_ref().is_none_or(|a| list.contains(&a.by));
            c.log.values().any(|e| matches!(e.body, Body::Note(Note::Gap | Note::Missed)) && here(e))
        };
        let whole = |i: &&usize| {
            let p = self.people[**i].phone.lock().unwrap();
            !gaps(p.contact(self.g_of(&p)).unwrap())
        };
        let miss = inside.len() - inside.iter().filter(whole).count();
        println!("{seed}: {miss} of {} say that something is missing", inside.len());
        if miss > 0 && !breaks {
            out.push(format!("{seed}: {miss} say that something is missing"));
        }
        let me: HashMap<usize, Mid> = inside.iter().map(|i| (*i, self.me(*i))).collect();
        // How many records of each the others have.
        let most = |k| inside.iter().filter(|i| **i != k).filter_map(|i| self.known_of(*i, k)).max();
        let heard: Vec<Option<u32>> = (0..self.people.len()).map(most).collect();
        for &i in &inside {
            let p = self.people[i].phone.lock().unwrap();
            let c = p.contact(self.g_of(&p)).unwrap();
            let texts: BTreeSet<&str> =
                c.log.values().filter_map(Entry::text).map(|t| t.split(" changed ").next().expect("one")).collect();
            let gap = gaps(c);
            for (text, s) in &self.sent {
                let (writer, reader) = (&self.people[s.by], &self.people[i]);
                let have = texts.contains(&text[..]);
                let there = s.to.contains(&me[&i]) && reader.since <= s.at && reader.replaced < s.at;
                let back = |p: &Person| p.broken >= s.at;
                // Somebody left and got notes from before that. What they delete then doesn't count for whoever knows that they left.
                let outside =
                    |(k, at): (usize, u64)| !inside.contains(&k) && self.people[k].left.is_some_and(|l| l <= at);
                // Somebody deleted it without a connection and was removed before they had one again, so nobody has a later record of them.
                let unheard = |(k, at): (usize, u64)| {
                    let before = s.before.map_or(0, |b| b.1);
                    !inside.contains(&k)
                        && self.people[k].removed.iter().any(|(when, online)| *when > at && *online < at)
                        && heard[k].is_some_and(|n| n <= before)
                };
                let counts = |g| !outside(g) && !unheard(g);
                let gone = s.gone.filter(|g| have && counts(*g) && !back(writer));
                if let (Some(gone), Some((_, before))) = (gone, s.before) {
                    out.push(format!(
                        "{seed}: {i} still has {text:.20}, which {gone:?} deleted after {before} records, and the others have {:?}",
                        heard[gone.0]
                    ));
                }
                // Not even what was still on its way when they came in.
                if have && !s.to.contains(&me[&i]) {
                    out.push(format!("{seed}: {i} came later and has {text:.20}, sent at {}", s.at));
                }
                if s.gone.is_none()
                    && !have
                    && there
                    && !back(writer)
                    && !back(reader)
                    && !gap
                    && me.get(&s.by) == Some(&s.me)
                {
                    out.push(format!("{seed}: {i} doesn't have {text:.20}, sent at {}", s.at));
                }
            }
            for e in c.log.values().filter(|e| e.mine && !e.draft) {
                if c.state(e) == State::OnItsWay && e.among.is_some() {
                    out.push(format!("{seed}: {i} still has {:.20?} on its way", e.text()));
                }
            }
        }
        let mut full = 0;
        // The same of what both have, in the same order.
        for &i in &inside {
            // A new phone may get something from before, if somebody still has it, and not all that was done to it.
            let since = self.people[i].replaced.max(self.people[a].replaced);
            // Of two records with one number, because somebody went on with an old copy, one can be missing if that phone was replaced soon
            // after. So a difference counts if it is still there without what such a person did.
            let old = self.people[i].old || self.people[a].old;
            let skip: Vec<Mid> = self.people.iter().filter(|_| old).filter_map(|p| p.double).collect();
            let differ = |skip: &[Mid]| {
                let (x, y) = (self.view(i, since, skip), self.view(a, since, skip));
                let there = |o: &[(Id, String)], id: &Id| o.iter().any(|e| e.0 == *id);
                let both = |v: &[(Id, String)], o: &[(Id, String)]| -> Vec<_> {
                    v.iter().filter(|e| there(o, &e.0)).cloned().collect()
                };
                both(&x, &y) != both(&y, &x)
            };
            let excused = !skip.is_empty() && whole(&&i) && whole(&&a) && differ(&[]) && !differ(&skip);
            if excused {
                println!("{seed}: {i} and {a} differ only in what somebody with two copies did");
            }
            let skip = if excused { skip } else { vec![] };
            let (x, y) = (&self.view(i, since, &skip), &self.view(a, since, &skip));
            let both = |v: &[(Id, String)], o: &[(Id, String)]| {
                let there: BTreeSet<Id> = o.iter().map(|e| e.0).collect();
                v.iter().filter(|e| there.contains(&e.0)).cloned().collect::<Vec<_>>()
            };
            let (x, y) = (both(x, y), both(y, x));
            // Somebody who is told that something is missing may lack a reaction, a vote or an edit, and not a different message.
            // Here it counts whoever it was from, also somebody who is gone.
            let told = [i, a].iter().any(|k| {
                let p = self.people[*k].phone.lock().unwrap();
                let c = p.contact(self.g_of(&p)).unwrap();
                c.log.values().any(|e| matches!(e.body, Body::Note(Note::Gap | Note::Missed)))
            });
            let first = |v: String| v.split([' ', '.']).take(3).collect::<Vec<_>>().join(" ");
            let short = |v: Vec<(Id, String)>| v.into_iter().map(|(id, t)| (id, if told { first(t) } else { t }));
            let taken =
                |v: &[(Id, String)]| v.iter().filter(|e| e.1.starts_with("taken")).map(|e| e.0).collect::<Vec<_>>();
            let gone = [taken(&x), taken(&y)].concat();
            let (x, y): (Vec<_>, Vec<_>) = (short(x).collect(), short(y).collect());
            let (x, y) = if told {
                let keep = |v: Vec<(Id, String)>| v.into_iter().filter(|e| !gone.contains(&e.0)).collect::<Vec<_>>();
                (keep(x), keep(y))
            } else {
                full += usize::from(i != a);
                (x, y)
            };
            for (p, q) in x.iter().zip(&y).filter(|(p, q)| p != q).take(2) {
                out.push(format!("{seed}: {i} and {a} see something else: {} / {}", p.1, q.1));
                for k in [i, a] {
                    let of = |e: &Entry| {
                        format!("{seed}: {k} has it since {}, {:?}", e.at, e.among.as_ref().map(|a| a.acts()))
                    };
                    tell(|| self.see(k, &p.0, of));
                }
            }
        }
        println!("{seed}: {full} of {} compared in everything", inside.len() - 1);
        out
    }

    fn g_of(&self, p: &Phone) -> u32 {
        p.contacts.iter().find(|c| c.standing() == Standing::Group).expect("in a group").n
    }
}

fn tell(f: impl Fn() -> String) {
    if std::env::var("TELL").is_ok() {
        println!("{}", f());
    }
}

fn storm(seed: u64, breaks: bool, people: usize) -> Vec<String> {
    let mut w = World::calm(seed, people);
    // Some know others too, so an admin who isn't the first one can invite somebody back.
    w.meet(1, 2);
    w.meet(2, 3);
    w.pass(7 * 3600);
    w.all_turn(20);
    let mut d = Dice(seed ^ 0xabcdef);
    for _ in 0..10 {
        *w.trouble.lock().unwrap() = Trouble {
            fail: d.next() % 40,
            lose: d.next() % 20,
            swap: d.next() % 15,
            hide: d.next() % 15,
            crash: d.next() % 6,
        };
        for _ in 0..40 {
            if d.chance(70) {
                w.something(&mut d);
            }
            let i = d.below(people);
            match d.below(100) {
                0..=2 => w.people[i].off_until = w.now() + d.next() % (2 * DAY),
                3 | 4 => w.pass(d.next() % (DAY / 2)),
                5..=20 if breaks => {
                    let copy = w.people[i].notes.all.lock().unwrap().clone();
                    w.people[i].copies.push(copy);
                }
                21 | 22 if breaks => w.set_back(i),
                23 | 24 if breaks => w.replace(i),
                _ => {}
            }
            w.all_turn(3);
        }
    }
    *w.trouble.lock().unwrap() = Trouble::default();
    w.people.iter_mut().for_each(|p| p.off_until = 0);
    for _ in 0..16 {
        for i in 0..people {
            let copied: Vec<u32> = {
                let p = w.people[i].phone.lock().unwrap();
                p.contacts.iter().filter(|c| c.copied).map(|c| c.n).collect()
            };
            copied.iter().for_each(|n| w.with(i, |p, _, _| p.go_on(*n).unwrap()));
        }
        w.all_turn(60);
        w.pass(DAY / 4);
    }
    // Whoever said yes and then got old notes back is invited once more. That has to be enough.
    w.again();
    let mut out = w.check(seed, breaks);
    for _ in 0..10 {
        if out.is_empty() {
            break;
        }
        w.all_turn(60);
        out = w.check(seed, breaks);
    }
    if !out.is_empty() || (0..people).all(|i| w.group(i).is_none()) {
        for i in 0..people {
            let p = &w.people[i];
            let me = w.group(i).map(|_| w.me(i)[0]);
            tell(|| {
                format!(
                    "{seed}: {i} is {me:?}, old notes {}, new phone {}, in it since {}",
                    p.broken, p.replaced, p.since
                )
            });
            tell(|| w.inside(i).replace("\n", &format!("\n{seed}: ")));
            let notes = |c: &suite_messages::phone::Contact| {
                let of = |e: &&Entry| matches!(e.body, Body::Note(Note::Gap | Note::Missed));
                let of = |e: &Entry| {
                    of(&e).then(|| (e.clock >> 10, e.at, e.among.as_ref().map(|a| (a.by[0], a.generation, a.no))))
                };
                c.log.values().filter_map(of).collect::<Vec<_>>()
            };
            let p = p.phone.lock().unwrap();
            tell(|| {
                format!(
                    "{seed}: {i} misses {:?}",
                    p.contacts.iter().filter(|c| is_group(c.n)).map(notes).collect::<Vec<_>>()
                )
            });
        }
    }
    let here = (0..people).filter(|i| w.group(*i).is_some()).count();
    println!("{seed}: {} texts, {here} of {people} are in the group", w.sent.len());
    out
}

fn storms(seeds: std::ops::Range<u64>, breaks: bool) {
    let some: Option<Vec<u64>> =
        std::env::var("SEED").ok().map(|s| s.split(',').filter_map(|s| s.parse().ok()).collect());
    let times: u64 = std::env::var("TIMES").ok().and_then(|n| n.parse().ok()).unwrap_or(1);
    let all = seeds.start..seeds.start + (seeds.end - seeds.start) * times;
    let all = Mutex::new(all.filter(|n| some.as_ref().is_none_or(|s| s.contains(n))).collect::<Vec<_>>().into_iter());
    let bad = Mutex::new(vec![]);
    let work = || loop {
        let next = all.lock().unwrap().next();
        let Some(seed) = next else { break };
        let out =
            std::panic::catch_unwind(|| storm(seed, breaks, 5)).unwrap_or_else(|_| vec![format!("{seed}: it stopped")]);
        if !out.is_empty() {
            println!("{}", out[..out.len().min(8)].join("\n"));
            bad.lock().unwrap().push(seed);
        }
    };
    // One after the other, unless somebody asks for more at once.
    let many: usize = std::env::var("AT_ONCE").ok().and_then(|n| n.parse().ok()).unwrap_or(1);
    std::thread::scope(|s| (0..many).for_each(|_| drop(s.spawn(work))));
    let bad = bad.into_inner().unwrap();
    assert!(bad.is_empty(), "seeds {bad:?}");
}

#[test]
fn weather_in_a_group() {
    storms(0..3, false);
}

#[test]
fn storms_in_a_group() {
    storms(100..103, true);
}
