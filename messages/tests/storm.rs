//! Four people, one host, and everything that can go wrong at once.
//!
//! They write, react, play and send files. Meanwhile programs stop in the middle of anything, the network fails before
//! or after the host did its part, the host loses, repeats, swaps and holds back blocks, phones are off for days, their notes
//! are put back from an older copy, and phones are replaced with the help of the device. Every message is unique, so at
//! the end each can be accounted for:
//!
//!   - nobody has a message twice, or one that wasn't sent to them, or two in the wrong order
//!   - what a program called arrived is there, unless the notes there were set back or the phone replaced afterwards
//!   - everything else arrived too, or a line in the conversation says that something is missing
//!   - both show the messages in the same order

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{sha256, Proof as Remover};
use suite_core::host::{Blocks, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::{Fail, Result};
use suite_messages::away;
use suite_messages::device::{Answer, Request, SoftDevice};
use suite_messages::games::{has_rounds, Begins, Play};
use suite_messages::phone::{piece_key, Body, Given, How, Note, Phone, Proof, Standing, State, SELF};
use suite_messages::pool::DAY;
use suite_messages::tree::CHAT;
use suite_messages::turn::{Change, Keep, Turn};
use suite_messages::what::{File, Id, What, TEXT_MOST};

include!("common/moves.rs");

#[derive(Clone)]
struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }
    fn fill(&mut self, b: &mut [u8]) {
        for c in b.chunks_mut(8) {
            let v = self.next().to_be_bytes();
            c.copy_from_slice(&v[..c.len()]);
        }
    }
}

#[derive(Default, Clone, Copy)]
struct Trouble {
    fail: u64,
    lose: u64,
    swap: u64,
    hide: u64,
    crash: u64,
}

/// The host as one of them sees it.
struct BadHost {
    real: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    dice: Mutex<Dice>,
    who: usize,
    /// Everything that anybody ever asked of the host, in this order, as one number.
    asked: Arc<Mutex<[u8; 32]>>,
}

impl BadHost {
    fn hears(&self, what: std::fmt::Arguments, body: &[u8]) {
        let mut all = self.asked.lock().unwrap();
        *all = sha256(&[&all[..], format!("{} {what} ", self.who).as_bytes(), body].concat());
    }

    fn through<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        let (p, a, b) = {
            let mut d = self.dice.lock().unwrap();
            (self.trouble.lock().unwrap().fail, d.chance(100) && d.next() % 100 < 50, d.next() % 100)
        };
        if b < p && a {
            return Err(Fail::Host("before".into()));
        }
        let r = f()?;
        if b < p {
            return Err(Fail::Host("after".into()));
        }
        Ok(r)
    }
}

impl Host for BadHost {
    fn now(&self) -> Result<u64> {
        self.hears(format_args!("now"), &[]);
        self.through(|| self.real.now())
    }
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        self.real.put_block(lane, secret, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.real.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.hears(format_args!("put {sheet:?} {number}"), block);
        let (lose, t) = (self.trouble.lock().unwrap().lose, self.dice.lock().unwrap().next() % 100);
        if t < lose {
            return Ok(Put::Stored);
        }
        self.through(|| self.real.put_common(sheet, number, block))
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.hears(format_args!("get {sheets:?}"), &[]);
        let t = *self.trouble.lock().unwrap();
        let mut b = self.through(|| self.real.get_common(sheets))?;
        let mut d = self.dice.lock().unwrap();
        for l in &mut b.lanes {
            if d.chance(t.hide) && !l.is_empty() {
                let i = d.below(l.len());
                l.remove(i);
            }
            if d.chance(t.swap) && l.len() > 1 {
                let i = d.below(l.len() - 1);
                let x = l[i].1.clone();
                l[i].1 = std::mem::replace(&mut l[i + 1].1, x);
            }
            if d.chance(t.swap) && !l.is_empty() {
                // One of them again, in the place of another.
                let (i, k) = (d.below(l.len()), d.below(l.len()));
                l[i].1 = l[k].1.clone();
            }
        }
        Ok(b)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.hears(format_args!("put {name:?}"), body);
        self.through(|| self.real.put_piece(name, body))
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.hears(format_args!("get {name:?}"), &[]);
        self.through(|| self.real.get_piece(name))
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.hears(format_args!("have {names:?}"), &[]);
        self.through(|| self.real.have(names))
    }
    fn leave(&self, pieces: &[Remover], go: bool) -> Result<()> {
        self.hears(format_args!("leave {pieces:?} {go}"), &[]);
        self.through(|| self.real.leave(pieces, go))
    }
}

struct Notes {
    all: Mutex<BTreeMap<String, Vec<u8>>>,
    trouble: Arc<Mutex<Trouble>>,
    dice: Mutex<Dice>,
}

impl Keep for Notes {
    fn write(&self, changes: &[Change]) -> Result<()> {
        let (a, b) = {
            let mut d = self.dice.lock().unwrap();
            let p = self.trouble.lock().unwrap().crash;
            (d.chance(p), d.chance(p))
        };
        if a {
            return Err(Fail::Crash);
        }
        let mut all = self.all.lock().unwrap();
        for (k, v) in changes {
            match v {
                Some(v) => all.insert(k.clone(), v.clone()),
                None => all.remove(k),
            };
        }
        if b {
            return Err(Fail::Crash);
        }
        Ok(())
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>> {
        Ok(self.all.lock().unwrap().get(key).cloned())
    }
}

fn open(notes: &Notes) -> Phone {
    let all = notes.all.lock().unwrap();
    let front = all.iter().filter(|(k, _)| !k.starts_with("p/")).map(|(k, v)| (k.clone(), v.clone()));
    Phone::open(front.collect(), &|k| all.contains_key(k)).expect("the notes")
}

struct Person {
    device: SoftDevice,
    phone: Mutex<Phone>,
    notes: Notes,
    host: BadHost,
    dice: Dice,
    /// Older copies of the notes.
    copies: Vec<BTreeMap<String, Vec<u8>>>,
    off_until: u64,
    /// The number of the contact for each of the others.
    who: HashMap<usize, u32>,
    /// When the notes were last set back, or the phone replaced.
    broken: u64,
    replaced: u64,
}

/// One that was written: from, to, the text, when.
struct Sent {
    from: usize,
    to: usize,
    text: String,
    at: u64,
    taken: bool,
}

struct World {
    real: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    people: Vec<Person>,
    sent: Vec<Sent>,
    /// Pairs in which a message was called arrived, and when that was seen.
    arrived: HashMap<String, u64>,
    count: usize,
    games: Games,
    asked: Arc<Mutex<[u8; 32]>>,
    /// If messages ring. It has dice of its own, so the storms without it stay what they were.
    bell: Option<Dice>,
    /// All that has rung, and how many messages were there because of it.
    rang: Vec<Vec<u8>>,
    early: usize,
}

/// Which games they play. A seed only means the same storm again as long as this stays the same.
#[derive(Clone, Copy)]
struct Games {
    kinds: usize,
    /// Every game begins with a toss.
    toss: bool,
}

const PACE: u64 = 2;

fn given(device: &SoftDevice, requests: &[Request], random: &mut dyn FnMut(&mut [u8])) -> Vec<Answer> {
    requests.iter().map(|q| device.answer(q, random).unwrap()).collect()
}

fn give(a: Vec<Answer>, generation: u32, seal_generation: u32) -> Given {
    let [Answer::Watch(watch), Answer::Everyday(branch), Answer::Everyday(seal)] = &a[..] else { panic!() };
    Given {
        watch: watch.clone(),
        branch: branch.clone(),
        generation,
        old: None,
        seal: Given::seal(seal),
        seal_generation,
    }
}

fn games_of(p: &Person, n: u32) -> HashMap<Id, Play> {
    let p = p.phone.lock().unwrap();
    let log = &p.contact(n).unwrap().log;
    let bad = log.values().find(|e| e.play.as_ref().is_some_and(|p| p.bad));
    assert!(bad.is_none(), "nobody cheated: {bad:?}");
    log.values().filter_map(|e| Some((e.id, Play::clone(e.play.as_ref()?)))).collect()
}

impl World {
    fn new(seed: u64, people: usize) -> World {
        let mut dice = Dice(seed);
        let real = Arc::new(MemoryHost { limit: 50, ..Default::default() });
        *real.time.lock().unwrap() = 20_000 * DAY + 80_000;
        let trouble = Arc::new(Mutex::new(Trouble::default()));
        let asked = Arc::new(Mutex::new([0; 32]));
        let people = (0..people)
            .map(|who| {
                let mut s = [0; 64];
                dice.fill(&mut s);
                let device = SoftDevice(s);
                let mut d = Dice(dice.next());
                let g = give(given(&device, &Given::requests(0, 0), &mut |b| d.fill(b)), 0, 0);
                let phone = Phone::new("Somebody", g, PACE, real.now().unwrap());
                Person {
                    device,
                    phone: Mutex::new(phone),
                    notes: Notes {
                        all: Mutex::default(),
                        trouble: trouble.clone(),
                        dice: Mutex::new(Dice(dice.next())),
                    },
                    host: BadHost {
                        real: real.clone(),
                        trouble: trouble.clone(),
                        dice: Mutex::new(Dice(dice.next())),
                        who,
                        asked: asked.clone(),
                    },
                    dice: d,
                    copies: vec![],
                    off_until: 0,
                    who: HashMap::new(),
                    broken: 0,
                    replaced: 0,
                }
            })
            .collect();
        World {
            real,
            trouble,
            people,
            sent: vec![],
            arrived: HashMap::new(),
            count: 0,
            games: ALL,
            asked,
            bell: None,
            rang: vec![],
            early: 0,
        }
    }

    fn now(&self) -> u64 {
        self.real.now().unwrap()
    }

    fn pass(&self, seconds: u64) {
        *self.real.time.lock().unwrap() += seconds;
    }

    /// Does something with a phone and writes it down, as the screen does it.
    fn with<T>(&mut self, i: usize, f: impl FnOnce(&mut Phone, u64, &mut dyn FnMut(&mut [u8])) -> T) -> T {
        let now = self.now();
        let p = &mut self.people[i];
        let mut phone = p.phone.lock().unwrap();
        let d = &mut p.dice;
        let out = f(&mut phone, now, &mut |b| d.fill(b));
        let c = phone.changes();
        let mut all = p.notes.all.lock().unwrap();
        for (k, v) in c {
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
        let p = &mut self.people[i];
        let d = &mut p.dice;
        let r = {
            let t = Turn { phone: &p.phone, keep: &p.notes, host: &p.host, clock: None };
            t.put(&mut |b| d.fill(b)).and_then(|()| {
                for _ in 0..3 {
                    t.pieces(&mut |b| d.fill(b))?;
                }
                t.read(&mut |b| d.fill(b))
            })
        };
        if let Err(Fail::Crash) = r {
            *p.phone.lock().unwrap() = open(&p.notes);
        }
    }

    fn all_turn(&mut self, times: usize) {
        for _ in 0..times {
            self.pass(1);
            for i in 0..self.people.len() {
                self.turn(i);
            }
            if let Some(mut d) = self.bell.take() {
                self.knocks(&mut d);
                self.bell = Some(d);
            }
        }
    }

    /// The program writes down that it rings, or stops there. The host loses some, repeats others later, also in the lane, and hands them to
    /// everybody whose phone is on.
    fn knocks(&mut self, d: &mut Dice) {
        let (now, t) = (self.now(), *self.trouble.lock().unwrap());
        for i in 0..self.people.len() {
            if self.people[i].off_until > now {
                continue;
            }
            if d.chance(1) && d.chance(30) {
                let quiet = d.chance(40);
                self.with(i, |p, now, r| p.set_quiet(quiet, now, r));
            }
            while let Some((n, block)) = self.with(i, |p, now, r| p.knock(now, r)) {
                self.people[i].host.hears(format_args!("ring"), &block);
                if d.chance(t.crash) {
                    *self.people[i].phone.lock().unwrap() = open(&self.people[i].notes);
                    self.with(i, |p, now, _| p.wake_knocks(now));
                    break;
                }
                let (there, known) = (!d.chance(t.fail), !d.chance(t.fail));
                self.with(i, |p, now, _| p.knocked(n, there && known, now));
                if there {
                    self.rang.push(block);
                }
                if !there || d.chance(t.lose) {
                    continue;
                }
                let again = (d.chance(t.swap)).then(|| self.rang[d.below(self.rang.len())].clone());
                for b in again.into_iter().chain(self.rang.last().cloned()) {
                    if d.chance(t.swap) {
                        // Into the lane, where it doesn't belong.
                        let lane =
                            self.real.lanes.lock().unwrap().iter().max_by_key(|l| l.1.blocks.len()).map(|l| *l.0);
                        if let Some(l) = lane {
                            let mut lanes = self.real.lanes.lock().unwrap();
                            let blocks = &mut lanes.get_mut(&l).unwrap().blocks;
                            if let Some(x) = blocks.values_mut().next_back() {
                                *x = b.clone();
                            }
                        }
                    }
                    for k in 0..self.people.len() {
                        if self.people[k].off_until <= now && !d.chance(t.hide) {
                            let has = |w: &World| {
                                let p = w.people[k].phone.lock().unwrap();
                                p.contacts.iter().map(|c| c.log.len()).sum::<usize>()
                            };
                            let before = has(self);
                            self.with(k, |p, now, r| p.bell(&b, now, r));
                            self.early += has(self) - before;
                        }
                    }
                }
            }
        }
    }

    fn meet(&mut self, a: usize, b: usize) {
        let n = self.with(a, |p, now, r| p.invite("friend", now, r).unwrap());
        let letters = self.people[a].phone.lock().unwrap().letters(n).unwrap();
        let m = self.with(b, |p, now, r| p.accept(&letters, "friend", now, r).unwrap());
        self.people[a].who.insert(b, n);
        self.people[b].who.insert(a, m);
    }

    fn write(&mut self, a: usize, b: usize) {
        self.count += 1;
        let long = if self.count.is_multiple_of(9) { "x".repeat(self.count * 37 % 9000) } else { String::new() };
        let text = format!("{a} to {b}, number {}.{long}", self.count);
        let n = self.people[a].who[&b];
        let how = How { effect: 1, ..Default::default() };
        self.with(a, |p, now, r| p.write(n, &text, how, now, r).unwrap());
        self.sent.push(Sent { from: a, to: b, text, at: self.now(), taken: false });
    }

    /// Everybody writes down what they have. If `d` is there, some of them also do something with their notes to themselves, by
    /// dice of their own, so nothing else may go differently.
    fn beside(&mut self, mut d: Option<&mut Dice>) {
        for i in 0..self.people.len() {
            self.with(i, |_, _, _| ());
            let Some(d) = d.as_mut() else { continue };
            if !d.chance(30) {
                continue;
            }
            let (what, size, later) = (d.below(14), 1 + d.below(9000), d.next() % DAY);
            let now = self.now();
            let p = &self.people[i];
            let mut phone = p.phone.lock().unwrap();
            let n = phone.note_to_self(now);
            let last = phone.contact(n).unwrap().log.values().next_back().map(|e| e.id);
            let how = How { reply: last, effect: 1, gone: if d.chance(20) { 600 } else { 0 } };
            let r: &mut dyn FnMut(&mut [u8]) = &mut |b| d.fill(b);
            let mut parts = vec![];
            match (what, last) {
                (0, _) => phone.remove(n).unwrap(),
                (1 | 2, _) => _ = phone.send_as(n, File::default(), &vec![7; size], "a file", how, now, r).unwrap(),
                (3, Some(id)) => phone.react(n, id, "\u{2764}", now, r).unwrap(),
                (4, Some(id)) => phone.edit(n, &id, "something else", now, r).unwrap(),
                (5, Some(id)) => phone.delete(n, &id).unwrap(),
                (6, _) => {
                    phone.looked(n, now);
                    phone.tick_alone(now + later, r);
                }
                (7, _) => phone.set_aside(n, |a| (a.draft, a.gone, a.muted) = ("begun".into(), 600, true)).unwrap(),
                (8, _) => phone.pin(n, size % 2 == 0).unwrap(),
                (9 | 10, _) => {
                    let (file, cut) = Phone::cut(File::default(), &vec![8; size], r).unwrap();
                    parts = cut;
                    let id = phone.attach(n, file, r).unwrap();
                    if what == 9 {
                        phone.send_tray(n, &[id], "attached", how, now).unwrap();
                    }
                }
                _ => _ = phone.write(n, "only for me", how, now, r).unwrap(),
            }
            let parts = parts.into_iter().map(|(name, body)| (piece_key(&name), Some(body)));
            let mut all = p.notes.all.lock().unwrap();
            for (k, v) in parts.chain(phone.changes()) {
                assert!(k.contains("7fffffff") || k.starts_with("p/"), "{k}");
                match v {
                    Some(v) => all.insert(k, v),
                    None => all.remove(&k),
                };
            }
        }
    }

    fn something(&mut self) {
        let mut d = Dice(self.people[0].dice.next());
        let (a, b) = (d.below(self.people.len()), d.below(self.people.len()));
        let Some(&n) = self.people[a].who.get(&b) else { return };
        let last = self.people[a].phone.lock().unwrap().contact(n).unwrap().log.values().last().map(|e| e.id);
        match d.below(16) {
            12 | 13 => {
                // One of the last of our own gets another text, or is taken back.
                let mine: Vec<(suite_messages::what::Id, String)> = {
                    let p = self.people[a].phone.lock().unwrap();
                    let c = p.contact(n).unwrap();
                    let it = c.log.values().rev().filter(|e| e.mine);
                    it.filter_map(|e| {
                        if let Some(What::Text { text, .. }) = e.what() {
                            Some((e.id, text.clone()))
                        } else {
                            None
                        }
                    })
                    .take(4)
                    .collect()
                };
                if mine.is_empty() {
                    return;
                }
                let (id, text) = &mine[d.below(mine.len())];
                if d.chance(60) {
                    let new = format!("{text} changed {}", d.below(1000));
                    let _ = self.with(a, |p, now, r| p.edit(n, id, &new, now, r));
                } else if self.with(a, |p, now, r| p.take_back(n, id, now, r)).is_ok() {
                    self.sent.iter_mut().filter(|s| s.text == *text).for_each(|s| s.taken = true);
                }
            }
            0 => {
                if let Some(id) = last {
                    let _ = self.with(a, |p, now, r| p.react(n, id, "\u{2764}", now, r));
                }
            }
            1 | 3..=5 => self.play(a, n, &mut d),
            2 if self.count.is_multiple_of(5) => {
                let mut body = vec![0; 2000];
                d.fill(&mut body);
                let _ = self.with(a, |p, now, r| p.send_file(n, "a.bin", &body, None, How::default(), now, r));
            }
            _ => self.write(a, b),
        }
    }

    /// Makes a move in a game that waits for one, or starts another.
    fn play(&mut self, a: usize, n: u32, d: &mut Dice) {
        let open: Vec<_> = {
            let p = self.people[a].phone.lock().unwrap();
            let log = &p.contact(n).unwrap().log;
            let mine = log.values().filter(|e| p.my_turn(n, e));
            mine.map(|e| (e.id, e.play.as_ref().unwrap().start.kind, p.view(n, e, None))).collect()
        };
        if open.is_empty() || d.below(12) == 0 {
            let begins = Begins::from(d.below(3) as u8).filter(|_| !self.games.toss).unwrap_or(Begins::Coin);
            let kind = 1 + d.below(self.games.kinds) as u8;
            self.with(a, |p, now, r| p.start_game(n, kind, begins, now, r).unwrap());
            return;
        }
        let (id, kind, view) = &open[d.below(open.len())];
        if has_rounds(*kind) {
            // The program ends a round by itself when the time is over, also if nobody looks at it.
            return self.with(a, |p, now, _| {
                p.rounds_over(now, now * 1000, false);
                if view.contains(&("phase", "ready".into())) {
                    return p.begin_round(n, *id, now, now * 1000).unwrap();
                }
                let what = any_find(view, now * 1000, &mut |n| d.below(n));
                p.find_word(n, *id, &what, now * 1000).unwrap();
            });
        }
        self.with(a, |p, now, _| {
            if view.contains(&("phase", "place".into())) {
                return p.hide(n, *id, [d.below(6) as u8, 10, 20, 30, 40 + d.below(9) as u8], now).unwrap();
            }
            let m = any_move(*kind, view, &mut |n| d.below(n)).unwrap();
            p.play(n, *id, &m, now).unwrap();
        });
    }

    /// Both phones have the same moves of every game that both have, or it has ended on both. Gives how many are the same, and
    /// how many ended because they couldn't be finished.
    fn compare_games(&self) -> (usize, usize) {
        let (mut same, mut apart) = (0, 0);
        for a in &self.people {
            let who = |b: &usize| a.who[b];
            for b in a.who.keys() {
                let mine: HashMap<_, _> = games_of(a, who(b));
                let me = self.people.iter().position(|p| std::ptr::eq(p, a)).unwrap();
                let theirs = games_of(&self.people[*b], self.people[*b].who[&me]);
                for (x, y) in mine.iter().filter_map(|(id, x)| Some((x, theirs.get(id)?))) {
                    if x.apart || y.apart {
                        assert!(x.end().is_some() && y.end().is_some(), "{me} and {b}: {x:?} {y:?}");
                        let twice = |p: &Person| p.phone.lock().unwrap().generation() >= 2;
                        assert!(twice(a) || twice(&self.people[*b]), "{me} and {b}: nobody was replaced twice");
                        apart += 1;
                    } else {
                        assert_eq!(x.lanes, y.lanes, "{me} and {b}");
                        same += 1;
                    }
                }
            }
        }
        (same, apart)
    }

    /// The device names a new phone, for all contacts.
    fn replace(&mut self, i: usize) {
        let now = self.now();
        // If two of them each get two new phones before a book is written, neither knows a key that the other still has.
        // They have to meet again then.
        if self.people.iter().any(|p| p.replaced + 1800 > now) {
            return;
        }
        let p = &mut self.people[i];
        let g = p.phone.lock().unwrap().generation();
        let d = &mut p.dice;
        let mut random = |b: &mut [u8]| d.fill(b);
        let Answer::Everyday(old) =
            p.device.answer(&Request::Everyday { wallet: CHAT, generation: g }, &mut random).unwrap()
        else {
            panic!()
        };
        let Some(found) = away::find(&old, PACE, &*self.real, now, None).unwrap() else { return };
        assert_eq!(found.left_out, Vec::<String>::new());
        let a = given(&p.device, &found.requests(g + 1), &mut random);
        let s = found.book.seal_generation;
        let mut phone = found.phone(give(a, g + 1, s), now, &mut random).unwrap();
        for (n, q) in phone.moves() {
            let a = p.device.answer(&q, &mut random).unwrap();
            phone.moved(n, &a).unwrap();
        }
        // Contacts whose keys came after the last book aren't in it. Here everybody knows everybody long before.
        assert_eq!(phone.contacts.len(), p.who.len());
        let old = p.phone.lock().unwrap();
        for n in p.who.values_mut() {
            let context = &old.contact(*n).unwrap().context;
            *n = phone.contacts.iter().find(|c| c.context == *context).unwrap().n;
        }
        drop(old);
        p.copies.clear();
        p.notes.all.lock().unwrap().clear();
        (p.broken, p.replaced) = (now, now);
        *p.phone.lock().unwrap() = phone;
        self.with(i, |_, _, _| ());
    }

    fn set_back(&mut self, i: usize) {
        let now = self.now();
        let p = &mut self.people[i];
        if p.copies.is_empty() {
            return;
        }
        let k = p.dice.below(p.copies.len());
        *p.notes.all.lock().unwrap() = p.copies[k].clone();
        p.copies.truncate(k + 1);
        *p.phone.lock().unwrap() = open(&p.notes);
        p.broken = now;
    }

    fn note_arrivals(&mut self) {
        let now = self.now();
        for p in &self.people {
            let p = p.phone.lock().unwrap();
            for c in &p.contacts {
                for e in c.log.values().filter(|e| e.mine && c.state(e) == State::Arrived) {
                    if let Some(What::Text { text, .. }) = e.what() {
                        self.arrived.entry(text.clone()).or_insert(now);
                    }
                }
            }
        }
    }

    fn texts(&self, i: usize, with: usize) -> Vec<String> {
        let p = self.people[i].phone.lock().unwrap();
        let c = p.contact(self.people[i].who[&with]).unwrap();
        c.log
            .values()
            .filter_map(|e| if let Some(What::Text { text, .. }) = e.what() { Some(text.clone()) } else { None })
            .collect()
    }

    /// Everything two of them have, for finding out what went wrong.
    fn tell(&self, a: usize, b: usize) {
        for (x, y) in [(a, b), (b, a)] {
            let p = self.people[x].phone.lock().unwrap();
            let c = p.contact(self.people[x].who[&y]).unwrap();
            eprintln!("{x} with {y}, broken {}: {}", self.people[x].broken, c.inside());
            for e in c.log.values() {
                let mut what = format!("{:?}", e.body);
                what.truncate(60);
                eprintln!("  {} no {} before {} at {} {:?} {what}", e.mine, e.no, e.before, e.at, c.state(e));
            }
        }
    }

    fn check(&mut self, seed: u64) {
        self.note_arrivals();
        if let Ok(t) = std::env::var("TELL") {
            let (a, b) = t.split_once(',').unwrap();
            self.tell(a.parse().unwrap(), b.parse().unwrap());
        }
        for a in 0..self.people.len() {
            for (&b, &n) in &self.people[a].who {
                let p = self.people[b].phone.lock().unwrap();
                let m = self.people[b].who[&a];
                let c = p.contact(m).unwrap();
                assert_eq!(c.standing(), Standing::Connected, "{seed}: {a} {b}");
                let got: Vec<&str> = (c.log.values())
                    .filter(|e| !e.mine)
                    .filter_map(|e| if let Some(What::Text { text, .. }) = e.what() { Some(&text[..]) } else { None })
                    .collect();
                let missing_line = c.log.values().any(|e| matches!(e.body, Body::Note(_)));
                let all: Vec<&Sent> = self.sent.iter().filter(|s| (s.from, s.to) == (a, b)).collect();
                let place: HashMap<&str, usize> = all.iter().enumerate().map(|(i, s)| (&s.text[..], i)).collect();
                let order: Vec<usize> = got.iter().map(|t| *place.get(t).expect("sent to somebody else")).collect();
                assert_eq!(order.iter().collect::<HashSet<_>>().len(), order.len(), "{seed}: twice");
                assert!(order.windows(2).all(|w| w[0] < w[1]), "{seed}: {a} to {b} in the wrong order {order:?}");
                let got: HashSet<&str> = got.into_iter().collect();
                for s in all.iter().filter(|s| s.taken) {
                    let there = got.contains(&s.text[..]);
                    assert!(!there || s.at <= self.people[a].broken, "{seed}: {a} took back {} and {b} has it", s.text);
                }
                for s in all.iter().filter(|s| !s.taken && !got.contains(&s.text[..])) {
                    let (from, to) = (self.people[a].broken, self.people[b].broken);
                    // Somebody who was off may read the confirmation of the old phone after there is a new one.
                    if let Some(at) = self.arrived.get(&s.text) {
                        assert!(s.at <= to, "{seed}: {a} to {b}, called arrived at {at} and isn't there: {}", s.text);
                    }
                    assert!(
                        missing_line || s.at <= from,
                        "{seed}: {a} to {b}, missing without a word: {} (now {}, sent {}, broken {from} {to})",
                        s.text,
                        self.now(),
                        s.at
                    );
                }
                let here = got.len();
                if self.people[a].broken == 0 {
                    let q = self.people[a].phone.lock().unwrap();
                    let from = q.contact(n).unwrap();
                    for e in c.log.values().filter(|e| !e.mine && e.text().is_some()) {
                        let said = from.entry(&e.id).expect("the writer has it");
                        assert_eq!(e.text(), said.text(), "{seed}: {a} to {b}, changed differently");
                        assert_eq!(e.edits.len(), said.edits.len(), "{seed}: {a} to {b}");
                    }
                }
                drop(p);
                if self.people[a].broken == 0 && self.people[b].broken == 0 {
                    assert_eq!(here, all.iter().filter(|s| !s.taken).count(), "{seed}: {a} to {b}");
                    assert_eq!(self.texts(a, b), self.texts(b, a), "{seed}: not the same order");
                }
                let p = self.people[a].phone.lock().unwrap();
                let c = p.contact(n).unwrap();
                let open = |e: &&suite_messages::phone::Entry| !matches!(c.state(e), State::Arrived | State::Theirs);
                if let Some(e) = c.log.values().find(open) {
                    let (from, to) = (self.people[a].broken, self.people[b].broken);
                    let q = self.people[b].phone.lock().unwrap();
                    eprintln!(
                        "{}\n{}\nnow {}",
                        c.inside(),
                        q.contact(self.people[b].who[&a]).unwrap().inside(),
                        self.now()
                    );
                    panic!("{seed}: {a} to {b}, {:?} at {}: {:?} (broken {from} {to})", c.state(e), e.at, e.what());
                }
            }
        }
    }
}

const ALL: Games = Games { kinds: 21, toss: false };

/// Gives how many games couldn't be finished.
fn storm(seed: u64, breaks: bool, games: Games) -> usize {
    storm_with(seed, breaks, games, None, false).0
}

/// And everything that the host was asked. `alone` says whether they write to themselves meanwhile.
fn storm_with(seed: u64, breaks: bool, games: Games, alone: Option<bool>, rings: bool) -> (usize, [u8; 32]) {
    let mut w = World { games, bell: rings.then_some(Dice(seed ^ 0xbe11)), ..World::new(seed, 4) };
    let mut d = Dice(seed ^ 0xabcdef);
    let mut own = Dice(seed ^ 0x5e1f);
    let mut beside = |w: &mut World| {
        if let Some(alone) = alone {
            w.beside(alone.then_some(&mut own));
        }
    };
    beside(&mut w);
    for (a, b) in [(0, 1), (0, 2), (1, 2), (3, 0)] {
        w.meet(a, b);
    }
    w.all_turn(60);
    // A book that has everybody.
    w.pass(7 * 3600);
    w.all_turn(10);
    for _ in 0..12 {
        *w.trouble.lock().unwrap() = Trouble {
            fail: d.next() % 40,
            lose: d.next() % 20,
            swap: d.next() % 15,
            hide: d.next() % 15,
            crash: d.next() % 6,
        };
        for _ in 0..30 {
            if d.chance(50) {
                w.something();
            }
            let i = d.below(4);
            match d.below(100) {
                0..=3 => w.people[i].off_until = w.now() + d.next() % (3 * DAY),
                4..=5 => w.pass(d.next() % DAY),
                6..=20 if breaks => {
                    let copy = w.people[i].notes.all.lock().unwrap().clone();
                    w.people[i].copies.push(copy);
                }
                21..=22 if breaks => w.set_back(i),
                23 if breaks && d.chance(50) => w.replace(i),
                _ => {}
            }
            beside(&mut w);
            w.all_turn(1);
            w.note_arrivals();
        }
    }
    // Then everything works again for a while.
    *w.trouble.lock().unwrap() = Trouble::default();
    w.people.iter_mut().for_each(|p| p.off_until = 0);
    for _ in 0..8 {
        // Now and then something is lost still, and then both must find out that they don't understand each other.
        beside(&mut w);
        w.all_turn(60);
        w.pass(DAY / 3);
        // Something new from everybody, so that nobody waits for a sign of life.
        for (a, b) in [(0, 1), (0, 2), (1, 2), (3, 0), (1, 0), (2, 0), (2, 1), (0, 3)] {
            w.write(a, b);
        }
        for i in 0..4 {
            let copied: Vec<u32> = {
                let p = w.people[i].phone.lock().unwrap();
                p.contacts.iter().filter(|c| c.copied).map(|c| c.n).collect()
            };
            // A host that hides blocks and shows them later looks like a copy that is at work now.
            assert!(copied.is_empty() || w.people[i].broken > 0, "{seed}: a copy was seen that doesn't exist");
            copied.iter().for_each(|n| w.with(i, |p, _, _| p.go_on(*n).unwrap()));
        }
    }
    w.all_turn(200);
    w.check(seed);
    let (same, apart) = w.compare_games();
    println!("{seed}: {same} games are the same on both sides, {apart} couldn't be finished");
    if alone == Some(true) {
        let there = |p: &Person| p.phone.lock().unwrap().contact(SELF).is_some_and(|c| !c.log.is_empty());
        assert!(w.people.iter().any(there), "{seed}: nobody has written to themselves");
    }
    if rings {
        println!("{seed}: {} rings brought {} messages", w.rang.len(), w.early);
        assert!(w.early > 0);
    }
    let asked = *w.asked.lock().unwrap();
    (apart, asked)
}

/// Whether somebody writes to themselves makes no difference to anything that the host is asked: not to what, not to how much and
/// not to when. The storm goes the same way too.
#[test]
fn nobody_can_see_notes_to_oneself() {
    for (seed, breaks, rings) in [(1, false, false), (2, false, true), (103, true, false), (107, true, true)] {
        let [no, yes] = [false, true].map(|alone| storm_with(seed, breaks, ALL, Some(alone), rings));
        assert_eq!(no, yes, "{seed}");
    }
}

#[test]
fn weather() {
    let apart: usize = (0..12).map(|s| storm(s, false, ALL)).sum();
    assert_eq!(apart, 0, "nobody has lost anything");
}

/// The same while messages ring at once, and some ask that they don't.
#[test]
fn storms_with_a_bell() {
    let apart: usize = (0..8).map(|s| storm_with(s, false, ALL, None, true).0).sum();
    assert_eq!(apart, 0, "nobody has lost anything");
    (100..110).for_each(|s| _ = storm_with(s, true, ALL, None, true));
}

#[test]
fn storms() {
    (100..112).for_each(|s| _ = storm(s, true, ALL));
}

/// In each of these somebody got a second new phone while a game was on. The other one still has the moves of the first
/// phone, which the third one can't know. Such a game stayed open for ever, with another board on each side.
#[test]
fn replaced_twice_during_a_game() {
    let old = Games { kinds: 9, toss: true };
    for (seed, games) in [(269, Games { kinds: 13, toss: false }), (1561, old), (1715, old), (2003, old)] {
        assert!(storm(seed, true, games) > 0, "{seed}: this isn't the storm that it was");
    }
}

/// Here somebody's notes were set back, and the stream from the other one no longer fitted to them. A message between two others
/// was skipped, and the writer heard that it had arrived.
#[test]
fn nothing_is_skipped_after_an_old_copy() {
    storm(272, true, Games { kinds: 14, toss: false });
}

#[test]
#[ignore = "for a long run: STORMS=from-to, and TOSS=1 for the first nine games with a toss"]
fn many_storms() {
    let v = std::env::var("STORMS").expect("STORMS=from-to");
    let (a, b) = v.split_once('-').unwrap();
    let games = if std::env::var("TOSS").is_ok() { Games { kinds: 9, toss: true } } else { ALL };
    (a.parse().unwrap()..b.parse().unwrap()).for_each(|s| _ = storm(s, s % 3 != 0, games));
}

/// The longest text arrives whole, also if it isn't English. One letter more is refused, and nothing of it is kept.
#[test]
fn the_longest_text() {
    let mut w = World::new(11, 2);
    w.meet(0, 1);
    w.all_turn(10);
    let (n, m) = (w.people[0].who[&1], w.people[1].who[&0]);
    let count = |w: &World| w.people[0].phone.lock().unwrap().contact(n).unwrap().log.len();
    let before = count(&w);
    let longest = "\u{4e01}".repeat(TEXT_MOST / 3) + &"x".repeat(TEXT_MOST % 3);
    let more = format!("{longest}y");
    assert!(w.with(0, |p, now, r| p.write(n, &more, How::default(), now, r)).is_err());
    assert_eq!(count(&w), before);
    let id = w.with(0, |p, now, r| p.write(n, &longest, How::default(), now, r).unwrap());
    w.all_turn(60);
    let p = w.people[1].phone.lock().unwrap();
    let there = p.contact(m).unwrap().entry(&id).and_then(|e| e.what());
    assert!(matches!(there, Some(What::Text { text, .. }) if *text == longest));
}

/// What a file, a proof, a game and four words look like when nothing goes wrong.
#[test]
fn a_quiet_day() {
    let mut w = World::new(7, 3);
    w.meet(0, 1);
    w.meet(1, 2);
    w.all_turn(20);
    let (n, m) = (w.people[0].who[&1], w.people[1].who[&0]);
    let words = |w: &World, i: usize, n: u32| w.people[i].phone.lock().unwrap().contact(n).unwrap().words;
    assert!(words(&w, 0, n).is_some());
    assert_eq!(words(&w, 0, n), words(&w, 1, m));
    // The second code fits, and any other doesn't.
    let code = w.people[1].phone.lock().unwrap().contact(m).unwrap().confirm_code().unwrap();
    let other = w.people[2].phone.lock().unwrap().contacts[0].confirm_code().unwrap();
    assert!(w.with(0, |p, _, _| p.scan_confirm(n, &other)).is_err());
    assert_eq!(w.with(0, |p, _, _| p.scan_confirm(n, &code)), Ok(true));

    let ask = w.with(0, |p, now, r| p.ask_proof(n, "the new account number", now, r).unwrap());
    let no = w.with(0, |p, now, r| p.ask_proof(n, "something else", now, r).unwrap());
    let small = w.with(0, |p, now, r| {
        p.send_file(n, "a.txt", &[7; 5000], None, How::default(), now, r).unwrap();
        p.start_game(n, 1, Begins::Other, now, r).unwrap()
    });
    w.all_turn(20);
    let q = w.people[1].phone.lock().unwrap().proof_request(m, &ask).unwrap();
    let wrong = w.people[1].phone.lock().unwrap().proof_request(m, &no).unwrap();
    assert!(q.screen()[1].starts_with("Prove that it is you. About: \"the new account number\". Code "));
    let (a, b) = {
        let p = &mut w.people[1];
        let d = &mut p.dice;
        (p.device.answer(&q, &mut |b| d.fill(b)).unwrap(), p.device.answer(&wrong, &mut |b| d.fill(b)).unwrap())
    };
    assert!(w.with(1, |p, now, r| p.prove(m, &ask, Some(&b), now, r)).is_err());
    w.with(1, |p, now, r| p.prove(m, &ask, Some(&a), now, r).unwrap());
    w.with(1, |p, now, r| p.prove(m, &no, None, now, r).unwrap());
    assert!(w.with(0, |p, now, _| p.play(n, small, &[3], now)).is_err(), "the other one begins");
    w.with(1, |p, now, _| p.play(m, small, &[3], now).unwrap());
    w.all_turn(20);
    w.with(0, |p, now, _| p.play(n, small, &[3], now).unwrap());
    let p = w.people[0].phone.lock().unwrap();
    let c = p.contact(n).unwrap();
    assert_eq!(c.entry(&ask).unwrap().proof, Proof::Proven);
    assert_eq!(c.entry(&no).unwrap().proof, Proof::No);
    assert_eq!(c.entry(&small).unwrap().play.as_ref().unwrap().order, [1, 0]);
    drop(p);
    let p = w.people[1].phone.lock().unwrap();
    let c = p.contact(m).unwrap();
    let f = c.log.values().find_map(|e| e.file()).unwrap();
    assert!(p.whole(f), "the announced file was fetched by itself");
    let notes = &w.people[1].notes;
    assert_eq!(Phone::join(f, &mut |k| notes.get(k).unwrap()).unwrap(), [7; 5000]);
    assert!(!c.log.values().any(|e| matches!(e.body, Body::Note(Note::Gap))));
}

/// Another text, taking back, and what this phone alone notes. The windows of the app see each change once.
#[test]
fn changing_and_taking_back() {
    let mut w = World::new(5, 2);
    w.meet(0, 1);
    w.all_turn(20);
    let (n, m) = (w.people[0].who[&1], w.people[1].who[&0]);
    let how = How::default();
    let id = w.with(0, |p, now, r| p.write(n, "at sevn", how, now, r).unwrap());
    let gone = w.with(0, |p, now, r| p.write(n, "not for you", how, now, r).unwrap());
    let file = w.with(0, |p, now, r| {
        let like = File { name: "v".into(), voice: Some((2500, vec![1, 200, 9])), ..Default::default() };
        p.send_as(n, like, &[5; 9000], "", how, now, r).unwrap()
    });
    w.all_turn(20);
    let seen = |w: &World, i: usize, n: u32, since: u64| {
        let p = w.people[i].phone.lock().unwrap();
        let r = p.rows(n, since, 50, None).unwrap();
        let of = |e: &&suite_messages::phone::Entry| (e.id, e.text().map(str::to_string));
        (r.all, r.entries.iter().map(of).collect::<Vec<_>>(), r.lifted, p.version)
    };
    let (all, rows, _, version) = seen(&w, 1, m, 0);
    assert!(all && rows.len() == 3);
    let voice = {
        let p = w.people[1].phone.lock().unwrap();
        let e = p.contact(m).unwrap().log.values().find(|e| e.file().is_some()).cloned().unwrap();
        assert_eq!(e.file().unwrap().voice, Some((2500, vec![1, 200, 9])));
        assert!(p.whole(e.file().unwrap()));
        e
    };
    // The other one can't change it, and nobody can change what isn't a text.
    assert!(w.with(1, |p, now, r| p.edit(m, &id, "at nine", now, r)).is_err());
    assert!(w.with(1, |p, now, r| p.take_back(m, &id, now, r)).is_err());
    assert!(w.with(0, |p, now, r| p.edit(n, &file, "x", now, r)).is_err());
    assert!(w.with(0, |p, now, r| p.edit(n, &id, "  ", now, r)).is_err());
    w.with(0, |p, now, r| p.edit(n, &id, "at seven", now, r).unwrap());
    w.with(0, |p, now, r| p.edit(n, &id, "at eight", now, r).unwrap());
    w.with(0, |p, now, r| p.take_back(n, &gone, now, r).unwrap());
    w.with(0, |p, now, r| p.take_back(n, &voice.id, now, r).unwrap());
    w.all_turn(20);
    let (all, rows, _, version) = seen(&w, 1, m, version);
    assert!(!all && rows.len() == 3, "{rows:?}");
    assert!(rows.contains(&(id, Some("at eight".into()))) && rows.contains(&(gone, None)));
    assert_eq!(seen(&w, 1, m, version).1, vec![]);
    for (i, n) in [(0, n), (1, m)] {
        let p = w.people[i].phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        let e = c.entry(&id).unwrap();
        assert_eq!(e.edits.iter().map(|e| &e.1[..]).collect::<Vec<_>>(), ["at seven", "at eight"]);
        assert!(matches!(e.what(), Some(What::Text { text, .. }) if text == "at sevn"));
        assert_eq!(c.entry(&gone).unwrap().what(), Some(&What::Taken));
        // Its parts are gone from both phones, and nothing here has the words any more.
        let notes = w.people[i].notes.all.lock().unwrap();
        assert!(!notes.keys().any(|k| k.starts_with("p/")));
        let has = |s: &str| notes.values().any(|v| v.windows(s.len()).any(|w| w == s.as_bytes()));
        assert!(has("at sevn") && !has("not for you"));
        assert_eq!(p.find("EIGHT at", None, 9).len(), 1);
        assert_eq!(p.find("seven", Some(n), 9).len(), 0);
        drop(notes);
        let again = open(&w.people[i].notes);
        assert_eq!(again.contact(n).unwrap().entry(&id), Some(e));
        assert_eq!(p.rows(n, 0, 2, None).unwrap().entries.len(), 2);
        assert_eq!(p.earlier(n, &gone, 9).unwrap().entries.len(), 1);
        assert_eq!(p.rows(n, 0, 1, Some(id)).unwrap().entries.len(), 3);
    }
    // A reaction can't come back to what was taken away, and an hour later nothing can be changed.
    assert!(w.with(1, |p, now, r| p.react(m, gone, "x", now, r)).is_err());
    w.pass(4000);
    w.all_turn(5);
    assert!(w.with(0, |p, now, r| p.edit(n, &id, "at ten", now, r)).is_err());
    // It could still be unsent for a day.
    w.pass(83_000);
    w.all_turn(5);
    assert!(w.with(0, |p, now, r| p.take_back(n, &id, now, r)).is_err());
    // Deleting it takes the records that changed it along.
    w.with(0, |p, _, _| p.delete(n, &id).unwrap());
    let has = |w: &World, s: &str| {
        w.people[0].notes.all.lock().unwrap().values().any(|v| v.windows(s.len()).any(|w| w == s.as_bytes()))
    };
    assert!(!has(&w, "at eight") && !has(&w, "at seven"));

    w.with(0, |p, _, _| {
        p.pin(n, true).unwrap();
        p.set_aside(n, |a| (a.draft, a.muted) = ("begun".into(), true)).unwrap();
    });
    let again = open(&w.people[0].notes);
    assert_eq!((again.aside(n).pin, &again.aside(n).draft[..], again.aside(n).muted), (1, "begun", true));
    w.with(0, |p, _, _| p.remove(n).unwrap());
    assert!(!has(&w, "begun"));
}

/// What is attached stays here until it is sent, and then goes as one message with what was written to it.
#[test]
fn files_with_words() {
    let mut w = World::new(6, 2);
    w.meet(0, 1);
    w.all_turn(20);
    let (n, m) = (w.people[0].who[&1], w.people[1].who[&0]);
    let file = |name: &str| File { name: name.into(), ..Default::default() };
    let parts = |w: &World, i: usize| {
        w.people[i].notes.all.lock().unwrap().keys().filter(|k| k.starts_with("p/")).cloned().collect::<Vec<_>>()
    };
    let attach = |w: &mut World, name: &str, body: &[u8]| {
        w.with(0, |p, _, r| {
            let (f, parts) = Phone::cut(file(name), body, r).unwrap();
            let id = p.attach(n, f, r).unwrap();
            (id, parts)
        })
    };
    let mut ids = vec![];
    for (name, body) in [("a.jpg", [1; 5000]), ("b.pdf", [2; 5000]), ("c.txt", [3; 5000])] {
        let (id, cut) = attach(&mut w, name, &body);
        let cut: Vec<Change> = cut.into_iter().map(|(k, b)| (suite_messages::phone::piece_key(&k), Some(b))).collect();
        w.people[0].notes.write(&cut).unwrap();
        ids.push(id);
    }
    w.with(0, |p, _, _| p.set_aside(n, |a| a.draft = "Both of".into()).unwrap());
    // Nothing of it went out, not even a part.
    let there = w.real.pieces.lock().unwrap().len();
    w.all_turn(20);
    assert_eq!(w.real.pieces.lock().unwrap().len(), there);
    assert!(w.people[1].phone.lock().unwrap().contact(m).unwrap().log.values().all(|e| e.file().is_none()));
    // It is still there after the program was stopped, and taking one out takes its parts along.
    let again = open(&w.people[0].notes);
    let tray = again.aside(n).tray;
    assert_eq!(tray.iter().map(|t| t.id).collect::<Vec<_>>(), ids);
    assert!(tray.iter().all(|t| again.whole(&t.file)));
    let before = parts(&w, 0).len();
    w.with(0, |p, _, _| p.detach(n, &ids[2]).unwrap());
    assert!(parts(&w, 0).len() < before);

    // All of it or nothing.
    let how = How { effect: 2, ..Default::default() };
    let long = "x".repeat(suite_messages::what::TEXT_MOST + 1);
    for (ids, text) in [(&ids[..], "gone"), (&ids[..2], &long[..]), (&[], "nothing")] {
        assert!(w.with(0, |p, now, _| p.send_tray(n, ids, text, how, now)).is_err());
        let p = w.people[0].phone.lock().unwrap();
        assert!(p.aside(n).tray.len() == 2 && p.contact(n).unwrap().log.values().all(|e| e.file().is_none()));
    }
    w.with(0, |p, now, _| p.send_tray(n, &ids[..2], "Both of them \n", how, now).unwrap());
    assert!(w.people[0].phone.lock().unwrap().aside(n).tray.is_empty());
    assert!(w.with(0, |p, now, _| p.send_tray(n, &ids[..2], "", how, now)).is_err());
    w.all_turn(30);
    let of = |w: &World, i: usize, n: u32| {
        let p = w.people[i].phone.lock().unwrap();
        let all = p.contact(n).unwrap().log.values().filter(|e| e.file().is_some()).cloned().collect::<Vec<_>>();
        assert!(all.iter().all(|e| p.whole(e.file().unwrap())));
        all
    };
    for (i, n) in [(0, n), (1, m)] {
        let all = of(&w, i, n);
        assert_eq!(all.iter().map(|e| e.id).collect::<Vec<_>>(), ids[..2]);
        assert_eq!(all.iter().map(|e| e.text()).collect::<Vec<_>>(), [None, Some("Both of them")]);
        assert!(matches!(all[1].what(), Some(What::File { effect: 2, .. })));
        assert!(matches!(all[0].what(), Some(What::File { effect: 0, .. })));
        let notes = &w.people[i].notes;
        assert_eq!(Phone::join(all[1].file().unwrap(), &mut |k| notes.get(k).unwrap()).unwrap(), [2; 5000]);
        // The name and the words are looked for together.
        let p = w.people[i].phone.lock().unwrap();
        assert_eq!(p.find("both PDF", None, 9).iter().map(|(_, e)| e.id).collect::<Vec<_>>(), [ids[1]]);
        assert_eq!(p.find("jpg", Some(n), 9).len(), 1);
    }

    // What is hidden is hidden as a whole.
    let how = How { effect: 4, ..Default::default() };
    let secret = [attach(&mut w, "x", &[6; 9]), attach(&mut w, "y", &[7; 9])].map(|(id, cut)| {
        let cut: Vec<Change> = cut.into_iter().map(|(k, b)| (suite_messages::phone::piece_key(&k), Some(b))).collect();
        w.people[0].notes.write(&cut).unwrap();
        id
    });
    w.with(0, |p, now, _| p.send_tray(n, &secret, "look", how, now).unwrap());
    w.all_turn(20);
    assert_eq!(w.people[1].phone.lock().unwrap().find("x", None, 9).len(), 0);
    for id in secret {
        w.with(1, |p, _, _| p.played(m, &id).unwrap());
    }
    assert_eq!(w.people[1].phone.lock().unwrap().find("look", None, 9).len(), 1);
    for id in secret {
        w.with(0, |p, now, r| p.take_back(n, &id, now, r).unwrap());
    }
    w.all_turn(20);

    // The words can change, come later and go again. The file stays.
    w.with(0, |p, now, r| p.edit(n, &ids[0], "The first", now, r).unwrap());
    w.with(0, |p, now, r| p.edit(n, &ids[1], "", now, r).unwrap());
    assert!(w.with(1, |p, now, r| p.edit(m, &ids[1], "mine", now, r)).is_err());
    w.all_turn(20);
    for (i, n) in [(0, n), (1, m)] {
        assert_eq!(of(&w, i, n).iter().map(|e| e.text()).collect::<Vec<_>>(), [Some("The first"), None]);
        assert_eq!(w.people[i].phone.lock().unwrap().find("them", None, 9).len(), 0);
        let again = open(&w.people[i].notes);
        assert_eq!(again.contact(n).unwrap().entry(&ids[0]).unwrap().text(), Some("The first"));
    }

    // Before the file is at the host, nobody has heard of the words, and they go out as they are then.
    let early = w.with(0, |p, now, r| p.send_as(n, file("d"), &[4; 5000], "first", How::default(), now, r).unwrap());
    w.with(0, |p, now, r| p.edit(n, &early, "second", now, r).unwrap());
    w.all_turn(20);
    for (i, n) in [(0, n), (1, m)] {
        let e = of(&w, i, n).pop().unwrap();
        assert!(e.edits.is_empty() && e.text() == Some("second"));
    }

    // Unsending takes the file and the words, on both sides.
    let has = |w: &World, i: usize, s: &str| {
        let notes = w.people[i].notes.all.lock().unwrap();
        notes.values().any(|v| v.windows(s.len()).any(|w| w == s.as_bytes()))
    };
    assert!(has(&w, 0, "The first") && has(&w, 1, "The first"));
    for id in [ids[0], ids[1], early] {
        w.with(0, |p, now, r| p.take_back(n, &id, now, r).unwrap());
    }
    w.all_turn(20);
    for i in [0, 1] {
        assert!(!has(&w, i, "The first") && !has(&w, i, "Both of them") && parts(&w, i).is_empty());
    }

    // With the person, what is attached goes too.
    let (_, cut) = attach(&mut w, "e", &[5; 5000]);
    let cut: Vec<Change> = cut.into_iter().map(|(k, b)| (suite_messages::phone::piece_key(&k), Some(b))).collect();
    w.people[0].notes.write(&cut).unwrap();
    w.with(0, |p, _, _| p.remove(n).unwrap());
    assert!(parts(&w, 0).is_empty());
}

/// Notes to oneself have what any conversation has, and nothing that takes another person. There is no host here at all, until a
/// new phone is set up, which begins without them.
#[test]
fn notes_to_oneself() {
    let mut w = World::new(8, 2);
    w.meet(0, 1);
    w.all_turn(20);
    let friend = w.people[0].who[&1];
    w.with(0, |p, _, _| p.set_seal_days(0));
    let n = w.with(0, |p, now, _| p.note_to_self(now));
    assert_eq!((n, w.with(0, |p, now, _| p.note_to_self(now))), (SELF, SELF));
    {
        let p = w.people[0].phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        assert!(p.contacts.len() == 2 && c.is_alone() && !c.begun() && c.standing() == Standing::Alone);
        assert_eq!((c.words, c.confirm_code(), p.letters(n)), (None, None, None));
    }
    let asked = *w.asked.lock().unwrap();
    let how = How { effect: 3, ..Default::default() };
    let milk = w.with(0, |p, now, r| p.write(n, "buy milk", how, now, r).unwrap());
    let like = File { name: "plan.pdf".into(), ..Default::default() };
    let how = How { reply: Some(milk), effect: 4, gone: 0 };
    let plan = w.with(0, |p, now, r| p.send_as(n, like, &[5; 70_000], "the plan", how, now, r).unwrap());
    let like = File { name: "v".into(), voice: Some((2500, vec![1, 200, 9])), ..Default::default() };
    let voice = w.with(0, |p, now, r| p.send_as(n, like, &[6; 900], "", How::default(), now, r).unwrap());
    w.with(0, |p, now, r| p.react(n, milk, "\u{2764}", now, r).unwrap());
    let tray = w.with(0, |p, _, r| {
        let (file, parts) = Phone::cut(File::default(), &[9; 20], r).unwrap();
        (p.attach(n, file, r).unwrap(), parts)
    });
    let parts: Vec<Change> = tray.1.into_iter().map(|(k, b)| (piece_key(&k), Some(b))).collect();
    w.people[0].notes.write(&parts).unwrap();
    w.with(0, |p, now, _| p.send_tray(n, &[tray.0], "from the tray", How::default(), now).unwrap());
    {
        let p = w.people[0].phone.lock().unwrap();
        let c = p.contact(n).unwrap();
        assert!(c.begun() && p.uploads().is_none() && c.log.len() == 4 && c.unread == 0);
        assert!(c.log.values().all(|e| e.mine && !e.draft && e.file().is_none_or(|f| p.whole(f))));
        // There is nobody for whom it could be played, or who has to rub it free.
        assert!(matches!(c.entry(&milk).unwrap().what(), Some(What::Text { effect: 0, .. })));
        assert!(matches!(c.entry(&plan).unwrap().what(), Some(What::File { effect: 0, .. })));
        assert_eq!(c.entry(&milk).unwrap().marks[0], "\u{2764}");
        assert_eq!(p.find("PLAN the", None, 9).iter().map(|(n, e)| (*n, e.id)).collect::<Vec<_>>(), [(n, plan)]);
        let notes = &w.people[0].notes;
        let f = c.entry(&plan).unwrap().file().unwrap();
        assert_eq!(Phone::join(f, &mut |k| notes.get(k).unwrap()).unwrap(), [5; 70_000]);
        let again = open(notes);
        assert!(again.contact(n).unwrap().log == c.log && again.contact(n).unwrap().begun());
    }

    // It can be changed a month later, and as often as somebody likes. What it said first stays, with the last few.
    w.pass(30 * DAY);
    for i in 0..15 {
        w.with(0, |p, now, r| p.edit(n, &milk, &format!("buy {i} milks"), now, r).unwrap());
    }
    w.with(0, |p, now, r| p.edit(n, &plan, "", now, r).unwrap());
    assert!(w.with(0, |p, now, r| p.edit(n, &milk, " ", now, r)).is_err());
    {
        let again = open(&w.people[0].notes);
        let e = again.contact(n).unwrap().entry(&milk).unwrap();
        assert!(e.text() == Some("buy 14 milks") && e.edits.len() == 10);
        assert!(matches!(e.what(), Some(What::Text { text, .. }) if text == "buy milk"));
        assert_eq!(again.contact(n).unwrap().entry(&plan).unwrap().text(), None);
    }

    // Everything that takes another person is refused, and nothing comes of it.
    let was = w.people[0].notes.all.lock().unwrap().clone();
    let id = milk;
    let no: Vec<(&str, bool)> = w.with(0, |p, now, r| {
        vec![
            ("take back", p.take_back(n, &id, now, r).is_err()),
            ("ask", p.ask_proof(n, "who", now, r).is_err()),
            ("prove", p.prove(n, &id, None, now, r).is_err() && p.proof_request(n, &id).is_none()),
            ("game", p.start_game(n, 1, Begins::Coin, now, r).is_err()),
            ("move", p.play(n, id, &[3], now).is_err() && p.hide(n, id, [0; 5], now).is_err()),
            ("round", p.begin_round(n, id, now, now).is_err() && p.find_word(n, id, "word", now).is_err()),
            ("scan", p.scan_confirm(n, "letters").is_err()),
            ("compare", p.compared(n, true).is_err()),
            ("seen", p.seen(n).is_err()),
            ("rename", p.rename(n, "Ben").is_err()),
            ("unread", p.unread(n).is_err()),
            ("want", p.want(n, &id).is_err()),
            ("go on", p.go_on(n).is_err()),
            ("moves", p.moves().is_empty()),
        ]
    });
    assert!(no.iter().all(|n| n.1), "{no:?}");
    assert_eq!(*w.people[0].notes.all.lock().unwrap(), was);

    // What disappears does so without a host, and takes its parts along.
    w.with(0, |p, _, _| p.set_aside(n, |a| (a.gone, a.muted) = (60, true)).unwrap());
    assert!(!w.people[0].phone.lock().unwrap().aside(n).muted);
    let how = How { gone: 60, ..Default::default() };
    let count = |w: &World| w.people[0].notes.all.lock().unwrap().len();
    let before = count(&w);
    w.with(0, |p, now, r| p.write(n, "for a minute", how, now, r).unwrap());
    w.with(0, |p, now, r| p.send_as(n, File::default(), &[1; 9], "", how, now, r).unwrap());
    assert_eq!(count(&w), before + 3);
    w.pass(59);
    w.with(0, |p, now, r| p.tick_alone(now, r));
    assert_eq!(count(&w), before + 3);
    w.pass(2);
    w.with(0, |p, now, r| p.tick_alone(now, r));
    assert_eq!(count(&w), before);
    w.with(0, |p, _, _| p.delete(n, &voice).unwrap());
    w.with(0, |p, _, _| p.pin(n, true).unwrap());
    assert_eq!(open(&w.people[0].notes).aside(n).pin, 1);
    assert_eq!(*w.asked.lock().unwrap(), asked, "nobody was asked for anything");

    // The friend has heard nothing, and a new phone has the friend and not the notes.
    w.all_turn(20);
    let texts = w.texts(1, 0);
    assert_eq!(texts, Vec::<String>::new());
    w.pass(7 * 3600);
    w.all_turn(20);
    w.replace(0);
    assert!(w.people[0].replaced > 0 && w.people[0].who[&1] > 0 && friend > 0);
    {
        let p = w.people[0].phone.lock().unwrap();
        assert!(p.contacts.len() == 1 && p.contact(SELF).is_none());
        assert!(!w.people[0].notes.all.lock().unwrap().keys().any(|k| k.contains("7fffffff")));
    }
    // Deleted, nothing of it stays.
    let n = w.with(0, |p, now, _| p.note_to_self(now));
    let before = w.people[0].notes.all.lock().unwrap().clone();
    w.with(0, |p, now, r| p.send_as(n, File::default(), &[1; 9], "again", How::default(), now, r).unwrap());
    w.with(0, |p, _, _| p.set_aside(n, |a| a.draft = "begun".into()).unwrap());
    w.with(0, |p, _, _| p.remove(n).unwrap());
    let after = w.people[0].notes.all.lock().unwrap().clone();
    assert!(before.keys().filter(|k| !k.contains("7fffffff")).eq(after.keys()));
    assert!(w.people[0].phone.lock().unwrap().contact(n).is_none());
}
