//! Files, and one of them in trouble. Everything else goes on meanwhile, and the one in trouble is tried again by itself.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};
use suite_core::crypto::Proof;
use suite_core::host::{Blocks, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::{Fail, Result};
use suite_messages::device::{Answer, Request, SoftDevice};
use suite_messages::phone::{Given, How, Phone, State};
use suite_messages::pool::DAY;
use suite_messages::turn::{Change, Keep, Turn};
use suite_messages::what::{Id, What};

/// What a host does wrong with the pieces.
#[derive(Default)]
struct Sick {
    /// Its disk can't read these.
    broken: HashSet<Name>,
    /// It has no room for pieces.
    full: bool,
    /// It says so many times that something else is there under that name.
    taken: usize,
}

struct Away {
    real: Arc<MemoryHost>,
    sick: Arc<Mutex<Sick>>,
    /// The network of this one is gone.
    gone: Mutex<bool>,
    /// How often this one asked for each piece.
    asked: Mutex<HashMap<Name, usize>>,
}

impl Away {
    fn through(&self) -> Result<()> {
        if *self.gone.lock().unwrap() {
            return Err(Fail::Host("doesn't answer".into()));
        }
        Ok(())
    }
}

fn trouble<T>() -> Result<T> {
    Err(Fail::Host("the host has trouble with its disk".into()))
}

impl Host for Away {
    fn now(&self) -> Result<u64> {
        self.through()?;
        self.real.now()
    }
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        self.through()?;
        self.real.put_block(lane, secret, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.through()?;
        self.real.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.through()?;
        self.real.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.through()?;
        self.real.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.through()?;
        let mut s = self.sick.lock().unwrap();
        if s.full {
            return trouble();
        }
        if s.taken > 0 {
            s.taken -= 1;
            return Ok(Put::Taken);
        }
        self.real.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.through()?;
        *self.asked.lock().unwrap().entry(name).or_default() += 1;
        let s = self.sick.lock().unwrap();
        if s.broken.contains(&name) {
            return trouble();
        }
        self.real.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.through()?;
        self.real.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.real.leave(pieces, go)
    }
}

#[derive(Default)]
struct Notes(Mutex<BTreeMap<String, Vec<u8>>>);

impl Keep for Notes {
    fn write(&self, changes: &[Change]) -> Result<()> {
        let mut all = self.0.lock().unwrap();
        for (k, v) in changes {
            match v {
                Some(v) => all.insert(k.clone(), v.clone()),
                None => all.remove(k),
            };
        }
        Ok(())
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
}

struct Person {
    phone: Mutex<Phone>,
    notes: Notes,
    host: Away,
    dice: u64,
    /// The turn before which nothing is done, and how long it waits if that one fails too.
    rest: (u64, u64),
}

fn fill(dice: &mut u64, b: &mut [u8]) {
    for c in b {
        *dice = dice.wrapping_mul(0x5851_f42d_4c95_7f2d).wrapping_add(0x1405_7b7e_f767_814f);
        *c = (*dice >> 56) as u8;
    }
}

struct World {
    real: Arc<MemoryHost>,
    sick: Arc<Mutex<Sick>>,
    people: Vec<Person>,
}

impl World {
    /// The first one knows all others, by the numbers 1, 2 and so on, and is number 1 to each of them.
    fn new(people: usize) -> World {
        let real = Arc::new(MemoryHost::default());
        *real.time.lock().unwrap() = 20_000 * DAY + 80_000;
        let sick = Arc::new(Mutex::new(Sick::default()));
        let mut w = World { real: real.clone(), sick: sick.clone(), people: vec![] };
        for who in 0..people {
            let mut dice = 77 + who as u64;
            let mut s = [0; 64];
            fill(&mut dice, &mut s);
            let device = SoftDevice(s);
            let a: Vec<Answer> = Given::requests(0, 0)
                .iter()
                .map(|q: &Request| device.answer(q, &mut |b| fill(&mut dice, b)).unwrap())
                .collect();
            let [Answer::Watch(watch), Answer::Everyday(branch), Answer::Everyday(seal)] = &a[..] else { panic!() };
            let g = Given {
                watch: watch.clone(),
                branch: branch.clone(),
                generation: 0,
                old: None,
                seal: Given::seal(seal),
                seal_generation: 0,
            };
            w.people.push(Person {
                phone: Mutex::new(Phone::new("Somebody", g, 2, real.now().unwrap())),
                notes: Notes::default(),
                host: Away { real: real.clone(), sick: sick.clone(), gone: Mutex::default(), asked: Mutex::default() },
                dice,
                rest: (0, 1),
            });
        }
        for b in 1..people {
            let n = w.with(0, |p, now, r| p.invite("friend", now, r).unwrap());
            let letters = w.people[0].phone.lock().unwrap().letters(n).unwrap();
            let m = w.with(b, |p, now, r| p.accept(&letters, "friend", now, r).unwrap());
            assert_eq!((n, m), (b as u32, 1));
        }
        w.turns(60);
        w
    }

    fn with<T>(&mut self, i: usize, f: impl FnOnce(&mut Phone, u64, &mut dyn FnMut(&mut [u8])) -> T) -> T {
        let now = self.real.now().unwrap();
        let p = &mut self.people[i];
        let mut phone = p.phone.lock().unwrap();
        let out = f(&mut phone, now, &mut |b| fill(&mut p.dice, b));
        p.notes.write(&phone.changes()).unwrap();
        out
    }

    /// Everybody has so many turns, a second apart. As in the program, a block goes only now and then, what fails ends the turn,
    /// and the next one waits longer each time.
    fn turns(&mut self, times: usize) {
        for _ in 0..times {
            *self.real.time.lock().unwrap() += 1;
            let now = self.real.now().unwrap();
            for p in self.people.iter_mut().filter(|p| p.rest.0 <= now) {
                let d = &mut p.dice;
                let t = Turn { phone: &p.phone, keep: &p.notes, host: &p.host, clock: None };
                let r: Result<u64> = (|| {
                    if now.is_multiple_of(3) {
                        t.put(&mut |b| fill(d, b))?;
                    }
                    for _ in 0..8 {
                        if !t.pieces(&mut |b| fill(d, b))? {
                            break;
                        }
                    }
                    t.read(&mut |b| fill(d, b))
                })();
                p.rest = if r.is_ok() { (0, 1) } else { (now + p.rest.1, (p.rest.1 * 2).min(30)) };
            }
        }
    }

    fn text(&mut self, a: usize, n: u32, text: &str) {
        self.with(a, |p, now, r| p.write(n, text, How::default(), now, r).unwrap());
    }

    fn file(&mut self, a: usize, n: u32, name: &str, size: usize) -> Id {
        let mut body = vec![0; size];
        fill(&mut 5, &mut body);
        self.with(a, |p, now, r| p.send_file(n, name, &body, None, How::default(), now, r).unwrap())
    }

    fn has_text(&self, a: usize, n: u32, text: &str) -> bool {
        let p = self.people[a].phone.lock().unwrap();
        let mut all = p.contact(n).unwrap().log.values();
        all.any(|e| !e.mine && matches!(e.what(), Some(What::Text { text: t, .. }) if t == text))
    }

    /// How often a file is there with every byte of it.
    fn has_file(&self, a: usize, n: u32, name: &str, size: usize) -> usize {
        let mut body = vec![0; size];
        fill(&mut 5, &mut body);
        let p = self.people[a].phone.lock().unwrap();
        let files = p.contact(n).unwrap().log.values().filter(|e| !e.mine).filter_map(|e| e.file());
        let whole = files.filter(|f| f.name == name && p.whole(f));
        whole.filter(|f| Phone::join(f, &mut |k| self.people[a].notes.get(k).unwrap()).unwrap() == body).count()
    }

    fn names(&self, a: usize, n: u32, id: &Id) -> Vec<Name> {
        let p = self.people[a].phone.lock().unwrap();
        let f = p.contact(n).unwrap().entry(id).unwrap().file().unwrap();
        f.parts.iter().map(|h| suite_core::crypto::piece_name(&f.seal(), h)).collect()
    }

    fn state(&self, a: usize, n: u32, id: &Id) -> State {
        let p = self.people[a].phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        c.state(c.entry(id).unwrap())
    }
}

const SMALL: usize = 40_000;

/// The disk of the host can't read one picture. Whoever fetches it still gets every text and every other picture, and can send some.
#[test]
fn a_piece_that_the_host_cant_read() {
    let mut w = World::new(3);
    let id = w.file(0, 1, "bad.jpg", SMALL);
    w.sick.lock().unwrap().broken = w.names(0, 1, &id).into_iter().collect();
    let name = w.names(0, 1, &id)[0];
    while !w.people[1].host.asked.lock().unwrap().contains_key(&name) {
        w.turns(1);
    }
    w.text(0, 1, "hello");
    w.file(0, 1, "good.jpg", SMALL);
    w.file(1, 1, "back.jpg", SMALL);
    w.text(0, 2, "to somebody who has nothing to do with it");
    w.turns(20);
    assert!(w.has_text(1, 1, "hello"));
    assert!(w.has_text(2, 1, "to somebody who has nothing to do with it"));
    assert_eq!(w.has_file(1, 1, "good.jpg", SMALL), 1);
    assert_eq!(w.has_file(0, 1, "back.jpg", SMALL), 1);
    // It isn't asked for all the time.
    w.turns(600);
    let asked = |w: &World, i: usize| w.people[i].host.asked.lock().unwrap()[&name];
    assert!((5..20).contains(&asked(&w, 1)), "asked {} times", asked(&w, 1));
    // The host sees no difference between the one it is for and somebody else.
    assert_eq!(asked(&w, 1), asked(&w, 2));
    // The disk is well again.
    w.sick.lock().unwrap().broken.clear();
    w.turns(1200);
    assert_eq!(w.has_file(1, 1, "bad.jpg", SMALL), 1);
}

/// A sealed part is gone from the phone. That file can't go, and all others do.
#[test]
fn a_part_that_is_gone_from_the_phone() {
    let mut w = World::new(3);
    let id = w.file(0, 1, "bad.jpg", SMALL);
    let key = suite_messages::phone::piece_key(&w.names(0, 1, &id)[0]);
    let part = w.people[0].notes.0.lock().unwrap().remove(&key).unwrap();
    w.file(0, 1, "good.jpg", SMALL);
    w.file(0, 2, "other.mp4", 3_000_000);
    w.turns(30);
    assert_eq!(w.has_file(1, 1, "good.jpg", SMALL), 1);
    assert_eq!(w.state(0, 1, &id), State::OnItsWay);
    let there = |w: &World| {
        let p = w.people[2].phone.lock().unwrap();
        let there = p.contact(1).unwrap().log.values().any(|e| e.file().is_some_and(|f| f.name == "other.mp4"));
        there
    };
    assert!(there(&w));
    // If it comes back, the file goes.
    w.people[0].notes.0.lock().unwrap().insert(key, part);
    w.turns(700);
    assert_eq!(w.has_file(1, 1, "bad.jpg", SMALL), 1);
}

/// The host has no room for a while. Texts go on at once in both directions, and the file goes when there is room.
#[test]
fn a_full_host() {
    let mut w = World::new(2);
    w.sick.lock().unwrap().full = true;
    let id = w.file(0, 1, "a.jpg", SMALL);
    w.turns(1);
    for k in 0..20 {
        w.text(0, 1, &format!("to {k}"));
        w.text(1, 1, &format!("back {k}"));
        w.turns(12);
        assert!(w.has_text(1, 1, &format!("to {k}")) && w.has_text(0, 1, &format!("back {k}")), "{k}");
    }
    assert_eq!(w.state(0, 1, &id), State::OnItsWay);
    w.sick.lock().unwrap().full = false;
    w.turns(300);
    assert_eq!(w.has_file(1, 1, "a.jpg", SMALL), 1);
}

/// When the network was gone and is back, nothing waits any longer.
#[test]
fn back_from_a_tunnel() {
    let mut w = World::new(2);
    w.sick.lock().unwrap().full = true;
    w.file(0, 1, "a.jpg", SMALL);
    w.turns(900);
    *w.people[0].host.gone.lock().unwrap() = true;
    w.turns(20);
    w.sick.lock().unwrap().full = false;
    *w.people[0].host.gone.lock().unwrap() = false;
    w.turns(40);
    assert_eq!(w.has_file(1, 1, "a.jpg", SMALL), 1);
}

/// The host says that something else is stored under the name of a part. The file goes under other names, and it isn't called there before.
#[test]
fn something_else_under_that_name() {
    for size in [SMALL, 3_000_000] {
        let mut w = World::new(3);
        let id = w.file(0, 1, "a.jpg", size);
        let first = w.names(0, 1, &id);
        w.sick.lock().unwrap().taken = 2;
        for _ in 0..200 {
            w.turns(1);
            let there = w.names(0, 1, &id).iter().all(|n| w.real.pieces.lock().unwrap().contains_key(n));
            assert!(there || w.state(0, 1, &id) == State::OnItsWay);
        }
        assert_eq!(w.state(0, 1, &id), State::Arrived);
        assert!(w.names(0, 1, &id).iter().all(|n| !first.contains(n)));
        assert_eq!(w.has_file(1, 1, "a.jpg", size), 1);
        let p = w.people[0].phone.lock().unwrap();
        let e = p.contact(1).unwrap().entry(&id).unwrap().clone();
        assert!(p.whole(e.file().unwrap()), "the sender can still open it");
        // Nothing of the first try is left on the phone.
        let notes = w.people[0].notes.0.lock().unwrap();
        assert!(first.iter().all(|n| !notes.contains_key(&suite_messages::phone::piece_key(n))));
    }
}

/// The host says that a picture isn't there, and has it. It is asked again, by everybody in the same way.
#[test]
fn not_there_and_there_after_all() {
    let mut w = World::new(3);
    let id = w.file(0, 1, "a.jpg", SMALL);
    let name = w.names(0, 1, &id)[0];
    let body = loop {
        w.turns(1);
        if let Some(b) = w.real.pieces.lock().unwrap().remove(&name) {
            break b;
        }
    };
    w.turns(120);
    assert_eq!(w.has_file(1, 1, "a.jpg", SMALL), 0);
    let asked = |w: &World, i: usize| w.people[i].host.asked.lock().unwrap().get(&name).copied().unwrap_or(0);
    assert!((2..12).contains(&asked(&w, 1)), "asked {} times", asked(&w, 1));
    assert_eq!(asked(&w, 1), asked(&w, 2));
    w.real.pieces.lock().unwrap().insert(name, body);
    w.turns(240);
    assert_eq!(w.has_file(1, 1, "a.jpg", SMALL), 1);
    assert_eq!(asked(&w, 1), asked(&w, 2));
}
