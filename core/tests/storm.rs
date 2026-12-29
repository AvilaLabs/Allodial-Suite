//! Several computers, one host, and everything that can go wrong at once.
//!
//! Somebody writes, edits, renames and deletes files on up to four computers. Meanwhile programs stop
//! in the middle of anything, the network fails before or after the host did its part, the host drops
//! blocks it said it stored, laptops are stolen, folders are copied and put back from old copies, and
//! months pass. The key is changed, old versions and old states of the folder are put back, clocks are
//! wrong, and the host loses or damages part of what it holds. Every content is unique, so at the end each one can be accounted for:
//!
//!   - whatever nobody replaced or deleted is in the folder, on every computer
//!   - whatever the program once called safe can be brought back, from the words alone
//!   - all computers show the same folder

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use suite_core::crypto::Proof;
use suite_core::drive::{Drive, Outside};
use suite_core::host::{Blocks, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::model::{Content, State};
use suite_core::{Fail, Result};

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
}

#[derive(Default)]
struct Trouble {
    fail: u64,
    drop_block: u64,
    /// By how much the host's clock is wrong, in seconds.
    wrong: i64,
}

struct BadHost {
    real: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    dice: Mutex<Dice>,
}

impl BadHost {
    fn through<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        let (p, a, b) = {
            let mut d = self.dice.lock().unwrap();
            (self.trouble.lock().unwrap().fail, d.next() % 1000, d.next() % 1000)
        };
        if a < p {
            return Err(Fail::Host("no connection".into()));
        }
        let r = f();
        if b < p {
            return Err(Fail::Host("no answer".into())); // it was done all the same
        }
        r
    }
}

impl Host for BadHost {
    fn now(&self) -> Result<u64> {
        let wrong = self.trouble.lock().unwrap().wrong;
        self.through(|| self.real.now()).map(|t| t.saturating_add_signed(wrong))
    }
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        let p = self.trouble.lock().unwrap().drop_block;
        if self.dice.lock().unwrap().next() % 1000 < p {
            return Ok(Put::Stored); // a lie
        }
        self.through(|| self.real.put_block(lane, secret, number, block))
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.through(|| self.real.get_blocks(lanes))
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.through(|| self.real.put_common(sheet, number, block))
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.through(|| self.real.get_common(sheets))
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.through(|| self.real.put_piece(name, body))
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.through(|| self.real.get_piece(name))
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.through(|| self.real.have(names))
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.through(|| self.real.leave(pieces, go))
    }
}

#[derive(Clone, Debug)]
struct Written {
    /// Nobody replaced or deleted it.
    wanted: bool,
    /// The program said so.
    safe: bool,
    /// Which folders it has been in.
    seen_in: BTreeSet<usize>,
    made_by: usize,
    /// Its maker didn't know yet that the key had been changed, so it only counts once they follow.
    late: bool,
}

/// What a folder shows, by path. Nothing for a folder.
type Shown = BTreeMap<Vec<u8>, Option<[u8; 32]>>;

fn shown(d: &Drive) -> Shown {
    shows(&d.state)
}

fn shows(state: &State) -> Shown {
    let hash = |c: &Content| if let Content::File(f) = c { Some(f.hash) } else { None };
    state.layout().into_iter().map(|(p, w)| (p, hash(&w.content))).collect()
}

struct Computer {
    number: usize,
    dir: PathBuf,
    drive: Option<Drive>,
    offline: bool,
    /// How wrong its own clock is.
    clock: Arc<AtomicI64>,
    /// What it showed at some moments.
    then: Vec<(u64, Shown)>,
}

struct World {
    /// How many numbers there are for computers. With few of them, those of the ones that are gone go around.
    most: u8,
    base: PathBuf,
    dice: Dice,
    host: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    computers: Vec<Computer>,
    written: HashMap<String, Written>,
    count: usize,
    contents: usize,
    /// The number each computer last wrote under.
    numbers: HashMap<usize, u8>,
    generations: HashMap<usize, u32>,
    roots: Vec<[u8; 32]>,
    log: Vec<String>,
    /// The generation of the key that everybody should use.
    generation: u32,
    names: HashMap<[u8; 32], String>,
    /// The host lost things for good, so old versions may be gone.
    damaged: bool,
    /// Since when nobody wants a content, by the right time. The days count again from when somebody puts it back.
    unwanted: HashMap<String, u64>,
    /// The host's clock was wrong at times, so nobody can count days.
    clocks: bool,
    /// Somebody removed these for good.
    removed: BTreeSet<[u8; 32]>,
}

fn walk(root: &Path) -> BTreeMap<String, Option<String>> {
    let mut out = BTreeMap::new();
    let mut todo = vec![root.to_path_buf()];
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(&d).unwrap() {
            let p = e.unwrap().path();
            let name = p.strip_prefix(root).unwrap().to_str().unwrap().to_string();
            if name == ".allodial-drive" {
                continue;
            }
            if p.is_dir() {
                todo.push(p);
                out.insert(name, None);
            } else {
                out.insert(name, Some(label(&fs::read(&p).unwrap())));
            }
        }
    }
    out
}

/// The unique part of a content, checking that the rest of it is as it was written.
fn label(b: &[u8]) -> String {
    let end = b.iter().position(|&c| c == b'\n').expect("a whole first line");
    let name = String::from_utf8(b[..end].to_vec()).unwrap();
    assert!(b == content(&name), "{name} was damaged");
    name
}

fn content(name: &str) -> Vec<u8> {
    let n: usize = name.split(' ').nth(1).unwrap().parse().unwrap();
    let mut b = format!("{name}\n").into_bytes();
    let mut d = Dice(n as u64);
    while b.len() < n {
        b.extend(d.next().to_le_bytes());
    }
    b
}

fn copy_all(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for e in fs::read_dir(from).unwrap() {
        let e = e.unwrap();
        let t = to.join(e.file_name());
        if e.path().is_dir() {
            copy_all(&e.path(), &t);
        } else {
            fs::copy(e.path(), &t).unwrap();
            let m = e.metadata().unwrap().modified().unwrap();
            fs::File::options().append(true).open(&t).unwrap().set_modified(m).unwrap();
        }
    }
}

impl World {
    fn new(seed: u64) -> World {
        let shm = Path::new("/dev/shm");
        let base = if shm.is_dir() { shm.to_path_buf() } else { std::env::temp_dir() };
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed); // the tests run side by side
        let base = base.join(format!("allodial-storm-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let limit = [1, 3, 20, 4096][seed as usize % 4];
        let host = Arc::new(MemoryHost { limit, ..Default::default() });
        *host.time.lock().unwrap() = 1_800_000_000;
        World {
            most: if seed.is_multiple_of(3) { 7 } else { 64 },
            base,
            dice: Dice(seed),
            host,
            trouble: Arc::default(),
            computers: vec![],
            written: HashMap::new(),
            count: 0,
            contents: 0,
            numbers: HashMap::new(),
            generations: HashMap::new(),
            roots: (0..3u8).map(|g| [g + 1; 32]).collect(),
            log: vec![],
            generation: 0,
            names: HashMap::new(),
            damaged: false,
            removed: BTreeSet::new(),
            unwanted: HashMap::new(),
            clocks: false,
        }
    }

    /// Whether nobody wanted it for this many days.
    fn old(&self, name: &str, days: u64) -> bool {
        let now = *self.host.time.lock().unwrap();
        self.unwanted.get(name).is_some_and(|t| self.clocks || now + 100 >= t + days * 86_400)
    }

    fn note(&mut self, s: String) {
        self.log.push(s);
    }

    fn outside(&mut self, clock: Arc<AtomicI64>) -> Outside {
        let mut dice = Dice(self.dice.next());
        let time = self.host.clone();
        Outside {
            numbers: self.most,
            host: Arc::new(BadHost {
                real: self.host.clone(),
                trouble: self.trouble.clone(),
                dice: Mutex::new(Dice(self.dice.next())),
            }),
            random: Box::new(move |b| b.iter_mut().for_each(|x| *x = dice.next() as u8)),
            clock: Box::new(move || time.time.lock().unwrap().saturating_add_signed(clock.load(Ordering::Relaxed))),
        }
    }

    fn add_computer(&mut self) {
        self.count += 1;
        let number = self.count;
        let dir = self.base.join(format!("c{number}"));
        fs::create_dir_all(&dir).unwrap();
        let clock = [0, 0, 0, 90, -700, 86_400 * 9, -86_400 * 300, 86_400 * 400][self.dice.below(8)];
        self.computers.push(Computer {
            number,
            dir,
            drive: None,
            offline: false,
            clock: Arc::new(AtomicI64::new(clock)),
            then: vec![],
        });
        let day = *self.host.time.lock().unwrap() / 86_400;
        self.note(format!("computer {number} added on day {day}"));
    }

    fn start(&mut self, i: usize) {
        let out = self.outside(self.computers[i].clock.clone());
        let dir = self.computers[i].dir.clone();
        let r = if Drive::is_set_up(&dir) {
            Drive::open(&dir, &self.roots, out)
        } else {
            Drive::create(&dir, self.roots.clone(), out).map(|d| d.0)
        };
        match r {
            Ok(mut d) => {
                d.aside_kept = 0;
                self.computers[i].drive = Some(d);
            }
            Err(Fail::Host(_)) => {}
            Err(e) => panic!("computer {} didn't start: {e}", self.computers[i].number),
        }
    }

    fn sync(&mut self, i: usize, crash: bool) {
        if self.computers[i].offline {
            return;
        }
        if self.computers[i].drive.is_none() {
            self.start(i);
        }
        let stop = crash.then(|| self.dice.below(40) as u32);
        let ticks = 1 + self.dice.below(4);
        let number = self.computers[i].number;
        if self.computers[i].drive.as_ref().is_some_and(|d| d.generation() < self.generation) && self.dice.chance(30) {
            self.change_key(i, false);
        }
        let Some(d) = self.computers[i].drive.as_mut() else { return };
        d.stop_after = stop;
        let mut r = d.round();
        for _ in 0..ticks {
            if r.is_ok() {
                r = match d.beat() {
                    Ok(_) | Err(Fail::Host(_)) => Ok(()),
                    Err(e) => Err(e),
                };
            }
        }
        d.stop_after = None;
        let as_number = d.computer();
        self.generations.insert(number, d.generation());
        if self.numbers.insert(number, as_number) != Some(as_number) {
            let day = *self.host.time.lock().unwrap() / 86_400;
            self.log.push(format!("computer {number} writes as {as_number} from day {day}"));
        }
        match r {
            Ok(()) => {
                let safe = d.status.safe;
                let dir = self.computers[i].dir.clone();
                for c in walk(&dir).into_values().flatten() {
                    let w = self.written.get_mut(&c).expect("nothing comes from nowhere");
                    w.seen_in.insert(number);
                    w.safe |= safe;
                }
                if self.dice.chance(20) && self.computers[i].drive.as_ref().unwrap().status.online {
                    let d = self.computers[i].drive.as_ref().unwrap();
                    // A conflict that isn't sorted out yet shows only one side, and going back brings both.
                    if d.state.settle(0, 0).is_empty() {
                        let then = (d.time(), shown(d));
                        self.computers[i].then.push(then);
                    }
                    self.pass(1);
                }
            }
            Err(Fail::Crash) => {
                self.computers[i].drive = None;
                self.note(format!("computer {number} stopped after {stop:?}"));
            }
            Err(e) => panic!("computer {number}: {e}"),
        }
    }

    fn fresh_content(&mut self, number: usize) -> String {
        let size = match self.dice.below(20) {
            0 => 1_100_000,
            1..=3 => 70_000,
            _ => self.dice.below(3000),
        };
        self.contents += 1;
        let name = format!("content{} {size}", self.contents);
        self.names.insert(suite_core::crypto::sha256(&content(&name)), name.clone());
        let late = self.late(number);
        let new = Written { wanted: true, safe: false, seen_in: BTreeSet::from([number]), made_by: number, late };
        self.written.insert(name.clone(), new);
        name
    }

    fn a_name(&mut self) -> String {
        let folder = ["", "", "a/", "b/", "a/c/", "b/c/"][self.dice.below(6)];
        format!("{folder}{}", ["one.txt", "two.txt", "three", "four.odt", "c"][self.dice.below(5)])
    }

    fn unwant(&mut self, c: &str) {
        self.written.get_mut(c).unwrap().wanted = false;
        // A computer that was off for long may do it again to something that has been gone for a while.
        self.unwanted.entry(c.into()).or_insert(*self.host.time.lock().unwrap());
    }

    /// Everything new goes under the next key. A computer that has moved doesn't hear the others any more.
    fn change_key(&mut self, i: usize, crash: bool) {
        let stop = crash.then(|| self.dice.below(40) as u32);
        let number = self.computers[i].number;
        let Some(d) = self.computers[i].drive.as_mut() else { return };
        let next = d.generation() as usize + 1;
        if next >= self.roots.len() {
            return;
        }
        self.generation = self.generation.max(next as u32);
        d.stop_after = stop;
        let r = d.next_generation(&self.roots[..=next]);
        d.stop_after = None;
        self.note(format!("computer {number} moves to key {next}: {r:?}"));
        match r {
            Ok(()) | Err(Fail::Host(_)) => {}
            Err(Fail::Crash) => self.computers[i].drive = None,
            Err(e) => panic!("computer {number} can't move: {e}"),
        }
    }

    /// Puts back an old version, or the whole folder as it was.
    fn put_back(&mut self, i: usize) {
        if self.computers[i].offline {
            return;
        }
        self.sync(i, false); // what is new in the folder isn't what this is about
        let (rewind, pick) = (self.dice.chance(50), self.dice.next() as usize);
        let gone: BTreeSet<String> = self.unwanted.keys().filter(|n| self.old(n, 60)).cloned().collect();
        let c = &mut self.computers[i];
        let Some(d) = c.drive.as_mut().filter(|d| d.time() > 0) else { return };
        c.then.retain(|t| t.0 < d.time()); // what follows is recorded in the same second
                                           // Going back is also about the side of a conflict that isn't shown yet.
        let mut all = d.state.clone();
        loop {
            let ops = all.settle(0, 0);
            if ops.is_empty() {
                break;
            }
            ops.iter().for_each(|o| all.apply(o));
        }
        let before = shows(&all);
        let as_it_was = shown(d);
        let what = if rewind {
            if c.then.is_empty() {
                return;
            }
            let (when, was) = c.then[pick % c.then.len()].clone();
            match d.rewind(when) {
                // The host is needed for it. All of it happens or nothing.
                Err(Fail::Host(_)) => return assert_eq!(shown(d), as_it_was),
                r => r.unwrap(),
            };
            // Old versions stay for 30 days, and the host has them for 30 more.
            let (now, number) = (shown(d), c.number);
            if was.values().flatten().all(|h| !self.removed.contains(h) && !gone.contains(&self.names[h])) {
                assert_eq!(now, was, "computer {number} doesn't show what it did at {when}");
            }
            format!("goes back to {when}")
        } else {
            let all: Vec<_> = d
                .state
                .files
                .iter()
                .filter(|(_, f)| f.place.is_some())
                .flat_map(|(id, f)| f.versions.values().filter(|v| f.removed(v.id).is_none()).map(move |v| (*id, v)))
                .filter_map(|(id, v)| if let Content::File(f) = &v.content { Some((id, v.id, f.hash)) } else { None })
                .collect();
            if all.is_empty() {
                return;
            }
            let (file, version, hash) = all[pick % all.len()];
            match d.restore(file, version) {
                Err(Fail::Lost(_)) => return, // removed for good, and the host has nothing left of it
                Err(Fail::Host(_)) => return assert_eq!(shown(d), as_it_was),
                r => r.unwrap(),
            }
            assert!(d.state.files[&file]
                .living()
                .iter()
                .any(|v| matches!(&v.content, Content::File(f) if f.hash == hash)));
            format!("puts {} back", self.names[&hash])
        };
        let now: BTreeSet<_> = shown(d).into_values().flatten().collect();
        let gone: Vec<String> =
            before.into_values().flatten().filter(|h| !now.contains(h)).map(|h| self.names[&h].clone()).collect();
        let number = c.number;
        let time = *self.host.time.lock().unwrap();
        for h in &now {
            self.unwanted.entry(self.names[h].clone()).and_modify(|t| *t = time);
        }
        gone.iter().for_each(|c| self.unwant(c));
        self.note(format!("computer {number} {what}, without {gone:?}"));
    }

    /// Removes some old versions for good, or takes that back.
    fn remove(&mut self, i: usize) {
        let gone = self.dice.chance(85);
        let c = &mut self.computers[i];
        let Some(d) = c.drive.as_mut().filter(|d| d.time() > 0 && d.computer() > 0) else { return };
        let some: Vec<_> = d.state.files.keys().copied().filter(|_| self.dice.chance(30)).collect();
        let n = d.remove(&some, gone).unwrap();
        for f in d.state.files.values() {
            for v in f.versions.values().filter(|v| f.removed(v.id).is_some()) {
                if let Content::File(data) = &v.content {
                    self.removed.insert(data.hash);
                    // It can still be in some folder, and stays there, but nobody promises to bring it back.
                    self.written.get_mut(&self.names[&data.hash]).unwrap().safe = false;
                }
            }
        }
        let number = c.number;
        self.note(format!("computer {number} removes {n} old versions of {} files: {gone}", some.len()));
    }

    /// The host loses or spoils part of what it holds, when every computer has everything.
    fn damage(&mut self) {
        let mut dice = self.dice.clone();
        // In order, so that the same seed does the same again.
        let mut pieces = self.host.pieces.lock().unwrap();
        for name in pieces.keys().copied().collect::<BTreeSet<_>>() {
            if dice.chance(8) {
                pieces.remove(&name);
            } else if dice.chance(8) {
                let b = pieces.get_mut(&name).unwrap();
                let at = dice.below(b.len());
                b[at] ^= 1;
            }
        }
        drop(pieces);
        let mut lanes = self.host.lanes.lock().unwrap();
        for name in lanes.keys().copied().collect::<BTreeSet<_>>() {
            lanes.get_mut(&name).unwrap().blocks.retain(|_, b| {
                if dice.chance(3) {
                    let at = dice.below(b.len());
                    b[at] ^= 1;
                }
                !dice.chance(3)
            });
        }
        drop(lanes);
        self.dice = dice;
        self.damaged = true;
        let there: BTreeSet<String> = walk(&self.computers[0].dir).into_values().flatten().collect();
        self.written.iter_mut().for_each(|(name, w)| w.safe &= there.contains(name));
        self.note("the host loses and spoils things".into());
        for _ in 0..6 {
            for i in 0..self.computers.len() {
                self.sync(i, false);
                self.pass(20_000);
            }
        }
    }

    /// What a person does.
    fn act(&mut self, i: usize) {
        let (dir, number) = (self.computers[i].dir.clone(), self.computers[i].number);
        let all = walk(&dir);
        let files: Vec<(String, String)> = all.iter().filter_map(|(p, c)| Some((p.clone(), c.clone()?))).collect();
        let what = self.dice.below(12);
        if what < 4 || files.is_empty() {
            let name = self.a_name();
            let p = dir.join(&name);
            if p.exists() || fs::create_dir_all(p.parent().unwrap()).is_err() {
                return;
            }
            let c = self.fresh_content(number);
            fs::write(&p, content(&c)).unwrap();
            self.note(format!("{number}: new {name} = {c}"));
            return;
        }
        let (name, old) = files[self.dice.below(files.len())].clone();
        let p = dir.join(&name);
        match what {
            4..=7 => {
                let c = self.fresh_content(number);
                if self.dice.chance(50) {
                    fs::write(&p, content(&c)).unwrap();
                } else {
                    // The way most editors save.
                    let t = dir.join(format!("{name}~"));
                    if t.exists() {
                        return self.unwant(&c);
                    }
                    fs::write(&t, content(&c)).unwrap();
                    fs::rename(&t, &p).unwrap();
                }
                self.unwant(&old);
                self.note(format!("{number}: {name} was {old}, now {c}"));
            }
            8 | 9 => {
                let to = self.a_name();
                let t = dir.join(&to);
                if !t.exists() && fs::create_dir_all(t.parent().unwrap()).is_ok() {
                    fs::rename(&p, &t).unwrap();
                    self.note(format!("{number}: {name} -> {to}"));
                }
            }
            10 => {
                fs::remove_file(&p).unwrap();
                self.unwant(&old);
                self.note(format!("{number}: deleted {name} = {old}"));
            }
            _ => {
                let folders: Vec<&String> = all.iter().filter(|(_, c)| c.is_none()).map(|(p, _)| p).collect();
                if folders.is_empty() {
                    return;
                }
                let f = folders[self.dice.below(folders.len())].clone();
                if self.dice.chance(50) {
                    for (p, c) in &files {
                        if p.starts_with(&format!("{f}/")) {
                            self.unwant(c);
                        }
                    }
                    fs::remove_dir_all(dir.join(&f)).unwrap();
                    self.note(format!("{number}: deleted folder {f}"));
                } else {
                    let to = format!("moved{}", self.dice.below(3));
                    if !dir.join(&to).exists() {
                        fs::rename(dir.join(&f), dir.join(&to)).unwrap();
                        self.note(format!("{number}: folder {f} -> {to}"));
                    }
                }
            }
        }
    }

    /// The disk is gone. What was only there and never called safe may be gone with it, and nothing else.
    fn lose_disk(&mut self, number: usize) {
        // What it said after another computer had moved to the next key isn't heard, unless it moves too.
        let late = self.late(number);
        for w in self.written.values_mut() {
            w.wanted &= w.safe || !(late || w.late) || w.made_by != number;
            w.seen_in.remove(&number);
            w.wanted &= w.safe || !w.seen_in.is_empty(); // it may still turn up, if it was already sent
        }
    }

    /// Going back to a moment can't be judged across a jump of the clock.
    fn set_clock(&mut self, wrong: i64) {
        self.trouble.lock().unwrap().wrong = wrong;
        self.clocks |= wrong != 0;
        self.computers.iter_mut().for_each(|c| c.then.clear());
    }

    fn late(&self, number: usize) -> bool {
        self.generations.get(&number).copied().unwrap_or(0) < self.generation
    }

    fn pass(&mut self, seconds: u64) {
        *self.host.time.lock().unwrap() += seconds;
    }

    /// No more trouble. Everybody goes on until nothing changes any more.
    fn calm(&mut self) {
        *self.trouble.lock().unwrap() = Trouble::default();
        for c in &mut self.computers {
            c.clock.store(0, Ordering::Relaxed);
            c.offline = false;
        }
        for n in 0.. {
            for i in 0..self.computers.len() {
                if self.computers[i].drive.as_ref().is_some_and(|d| d.generation() < self.generation) {
                    self.change_key(i, false);
                }
                self.sync(i, false);
                // What nobody can say again is waited for, for some hours.
                self.pass(if n < 60 { 10 } else { 120 });
            }
            // Without a number a computer can say nothing, and one gets free when another was gone for days.
            let none = |d: &Drive| d.computer() == 0 || d.generation() < self.generation;
            if n % 10 == 9 && self.computers.iter().any(|c| c.drive.as_ref().is_some_and(none)) {
                self.pass(86_400);
            }
            // The number of a computer that is gone stays its own if the host lost some of what it said. When too few
            // are left for everybody, only another key helps, or here some more numbers.
            if n == 200 && self.most < 64 {
                self.most = 64;
                self.computers.iter_mut().for_each(|c| c.drive = None);
            }
            let trees: Vec<_> = self.computers.iter().map(|c| walk(&c.dir)).collect();
            let done = self
                .computers
                .iter()
                .all(|c| c.drive.as_ref().is_some_and(|d| d.status.safe && d.unsent() == 0))
                && self.computers.iter().all(|c| c.drive.as_ref().is_some_and(|d| d.generation() == self.generation))
                && trees.windows(2).all(|w| w[0] == w[1]);
            let known: Vec<_> =
                self.computers.iter().filter_map(|c| c.drive.as_ref()).map(|d| &d.state.files).collect();
            if done && known.windows(2).all(|w| w[0] == w[1]) {
                return;
            }
            if n > 300 {
                for (i, a) in known.iter().enumerate().skip(1) {
                    for (id, f) in a.iter().filter(|(id, f)| known[0].get(*id) != Some(f)) {
                        println!("{i} differs from 0: {f:?}\n   {:?}", known[0].get(id));
                    }
                }
                for c in &self.computers {
                    let d = c.drive.as_ref();
                    println!("{}: {:?} unsent {:?}", c.number, d.map(|d| &d.status), d.map(|d| d.unsent()));
                    println!("   {:?}", walk(&c.dir));
                    for path in d.iter().flat_map(|d| d.status.waiting.keys()) {
                        if let Some(Some(hash)) = d.and_then(|d| shown(d).get(path).copied()) {
                            println!("  waits for {} at {}", self.names[&hash], String::from_utf8_lossy(path));
                            self.explain(c, hash);
                        }
                    }
                }
                panic!("they never agree");
            }
        }
    }

    /// Prints what became of a content, for whoever has to find out why.
    fn explain(&self, c: &Computer, hash: [u8; 32]) {
        for (id, f) in &c.drive.as_ref().unwrap().state.files {
            if !f.versions.values().any(|v| matches!(&v.content, Content::File(d) if d.hash == hash)) {
                continue;
            }
            let place = f.place.as_ref().map(|(s, p)| (s, String::from_utf8_lossy(p).into_owned()));
            println!("  file {:02x?} at {place:?}", &id[..3]);
            let mut all: Vec<_> = f.versions.values().collect();
            all.sort_by_key(|v| v.stamp);
            for v in all {
                let what = match &v.content {
                    Content::File(d) if d.hash == hash => "THIS".into(),
                    Content::File(d) => format!("a file of {}", d.size),
                    other => format!("{other:?}"),
                };
                let from: Vec<_> = v.parents.iter().map(|p| format!("{:02x?}", &p[..3])).collect();
                let removed = f.removed(v.id).map_or(String::new(), |t| format!(", removed at {t}"));
                println!("    {:02x?} {:?} at {} from {from:?}: {what}{removed}", &v.id[..3], v.stamp, v.when);
            }
        }
    }

    fn check(&mut self) {
        for c in &self.computers {
            let there: BTreeSet<String> = walk(&c.dir).into_values().flatten().collect();
            for (name, w) in &self.written {
                if w.wanted && !there.contains(name) {
                    self.explain(c, suite_core::crypto::sha256(&content(name)));
                    panic!("{name} is missing on computer {}: {w:?}", c.number);
                }
            }
        }
        // From the words alone, on a new computer.
        let before = self.computers.first().map(|c| walk(&c.dir));
        let old_versions: BTreeSet<_> = self.computers[0]
            .drive
            .as_ref()
            .unwrap()
            .state
            .files
            .values()
            .flat_map(|f| f.versions.keys().copied())
            .collect();
        self.add_computer();
        self.calm();
        let c = self.computers.last().unwrap();
        let now = walk(&c.dir);
        if let Some(b) = before.filter(|b| *b != now) {
            for (p, c) in b.iter().filter(|(p, c)| now.get(*p) != Some(c)) {
                println!("  before: {p} = {c:?}");
            }
            for (p, c) in now.iter().filter(|(p, c)| b.get(*p) != Some(c)) {
                println!("  now: {p} = {c:?}");
            }
            for (id, f) in &self.computers.last().unwrap().drive.as_ref().unwrap().state.files {
                for v in f.versions.values().filter(|v| !old_versions.contains(&v.id)) {
                    println!("  not known before: {:02x?} {:?} {:?}", &id[..3], v.stamp, v.when / 86_400);
                }
            }
            panic!("the new computer shows something else");
        }
        let there: BTreeSet<String> = now.into_values().flatten().collect();
        let d = c.drive.as_ref().unwrap();
        let mut kept = BTreeSet::new();
        let tmp = self.base.join("fetched");
        for f in d.state.files.values() {
            for v in f.versions.values().filter(|v| f.removed(v.id).is_none()) {
                if let Content::File(data) = &v.content {
                    match d.fetch(data, &tmp) {
                        // Somebody took it back while they had no connection, and that lasted too long.
                        Err(Fail::Lost(_)) if self.damaged || self.removed.contains(&data.hash) => continue,
                        Err(Fail::Lost(_)) if self.old(&self.names[&data.hash], 60) => continue,
                        r => r.unwrap(),
                    }
                    kept.insert(label(&fs::read(&tmp).unwrap()));
                }
            }
        }
        for (name, w) in &self.written {
            assert!(!w.wanted || there.contains(name), "{name} didn't come back: {w:?}");
            // If a computer that is behind removes something, and nobody else is there for a month, it is gone.
            let removed = self.removed.contains(&suite_core::crypto::sha256(&content(name)));
            let fine = !w.safe || removed || kept.contains(name) || !w.wanted && self.old(name, 30);
            if !fine {
                self.explain(self.computers.last().unwrap(), suite_core::crypto::sha256(&content(name)));
                panic!("{name} was called safe and can't be brought back: {w:?}");
            }
        }
    }
}

struct Mix {
    crash: u64,
    steal: u64,
    copies: u64,
    jump: u64,
    fail: u64,
    drop_block: u64,
    /// How often the key is changed, something is put back, and the host's clock goes wrong, in 1000 steps.
    keys: u64,
    back: u64,
    clock: u64,
    /// The same for removing old versions for good.
    remove: u64,
    damage: bool,
}

const CALM: Mix = Mix {
    crash: 0,
    steal: 0,
    copies: 0,
    jump: 0,
    fail: 0,
    drop_block: 0,
    keys: 0,
    back: 0,
    clock: 0,
    remove: 0,
    damage: false,
};

fn storm(seed: u64, steps: usize, mix: &Mix) {
    let mut w = World::new(seed);
    *w.trouble.lock().unwrap() = Trouble { fail: mix.fail, drop_block: mix.drop_block, wrong: 0 };
    for _ in 0..2 + w.dice.below(2) {
        w.add_computer();
    }
    let mut old_copy: Option<(PathBuf, usize, u64)> = None;
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        for step in 0..steps {
            let i = w.dice.below(w.computers.len());
            if w.dice.chance(45) {
                w.act(i);
            }
            if w.dice.chance(8) {
                w.computers[i].offline ^= true;
            }
            if w.dice.chance(70) {
                let crash = w.dice.chance(mix.crash);
                w.sync(i, crash);
            }
            let t = w.dice.below(60) as u64;
            w.pass(t);
            if w.dice.chance(mix.jump) {
                let days = [1, 3, 40][w.dice.below(3)];
                w.pass(days * 86_400);
                w.note(format!("{days} days pass"));
            }
            if w.dice.next() % 1000 < mix.steal {
                let c = w.computers.remove(i);
                w.note(format!("computer {} is stolen", c.number));
                w.lose_disk(c.number);
                while w.computers.len() < 2 {
                    w.add_computer();
                }
            }
            let i = w.dice.below(w.computers.len());
            if w.dice.next() % 1000 < mix.keys {
                let crash = w.dice.chance(mix.crash);
                w.change_key(i, crash);
            }
            if w.dice.next() % 1000 < mix.back {
                w.put_back(i);
            }
            if mix.remove > 0 && w.dice.next() % 1000 < mix.remove {
                w.remove(i);
            }
            if w.dice.next() % 1000 < mix.clock {
                let days = [-20, -2, -1, 1, 2, 30, 500][w.dice.below(7)];
                w.set_clock(days * 86_400);
                w.note(format!("the host's clock is wrong by {days} days"));
            } else if mix.clock > 0 && w.dice.chance(5) {
                w.set_clock(0);
            }
            if w.dice.next() % 1000 < mix.copies && w.computers.len() < 5 {
                // The whole folder is copied, with the program's own files, and both go on.
                let from = w.computers[i].dir.clone();
                let clock = w.computers[i].clock.clone();
                w.add_computer();
                let to = w.computers.last_mut().unwrap();
                to.clock = clock;
                let (dir, number) = (to.dir.clone(), to.number);
                copy_all(&from, &dir);
                let known = w.generations.get(&w.computers[i].number).copied();
                w.generations.extend(known.map(|g| (number, g)));
                for c in walk(&dir).into_values().flatten() {
                    w.written.get_mut(&c).unwrap().seen_in.insert(number);
                }
                w.note(format!("it is a copy of computer {}", w.computers[i].number));
            }
            if w.dice.next() % 1000 < mix.copies {
                match old_copy.take() {
                    None => {
                        let to = w.base.join(format!("image{step}"));
                        copy_all(&w.computers[i].dir, &to);
                        old_copy = Some((to, w.computers[i].number, step as u64));
                    }
                    Some((image, number, _)) => {
                        // A disk is put back from an old copy.
                        if let Some(i) = w.computers.iter().position(|c| c.number == number) {
                            w.computers[i].drive = None;
                            w.computers[i].then.clear();
                            w.lose_disk(number);
                            let dir = w.computers[i].dir.clone();
                            fs::remove_dir_all(&dir).unwrap();
                            copy_all(&image, &dir);
                            for c in walk(&dir).into_values().flatten() {
                                let known = Written {
                                    wanted: false,
                                    safe: false,
                                    seen_in: BTreeSet::new(),
                                    made_by: number,
                                    late: false,
                                };
                                w.written.entry(c).or_insert(known).seen_in.insert(number);
                            }
                            w.note(format!("computer {number} is put back from an old copy"));
                        }
                    }
                }
            }
        }
        w.note("calm".into());
        w.calm();
        if mix.damage {
            w.damage();
            w.calm();
        }
        w.check();
    }));
    let _ = fs::remove_dir_all(&w.base);
    if let Err(e) = r {
        println!("seed {seed}");
        w.log.iter().rev().take(200).rev().for_each(|l| println!("  {l}"));
        std::panic::resume_unwind(e);
    }
}

fn seeds() -> std::ops::Range<u64> {
    let get = |n: &str, d: u64| std::env::var(n).ok().and_then(|v| v.parse().ok()).unwrap_or(d);
    let from = get("STORM_FROM", 0);
    from..from + get("STORM_RUNS", 25)
}

#[test]
fn quiet() {
    seeds().for_each(|s| storm(s, 120, &CALM));
}

#[test]
fn stopped_anywhere() {
    let mix = Mix { crash: 40, jump: 2, ..CALM };
    seeds().for_each(|s| storm(s, 150, &mix));
}

#[test]
fn bad_network_and_forgetful_host() {
    let mix = Mix { jump: 2, fail: 30, drop_block: 100, ..CALM };
    seeds().for_each(|s| storm(s, 150, &mix));
}

#[test]
fn stolen_and_copied() {
    let mix = Mix { steal: 20, copies: 25, jump: 3, ..CALM };
    seeds().for_each(|s| storm(s, 200, &mix));
}

#[test]
fn new_keys() {
    let mix = Mix { crash: 15, steal: 15, copies: 10, jump: 2, keys: 15, ..CALM };
    seeds().for_each(|s| storm(s, 200, &mix));
}

#[test]
fn put_back() {
    let mix = Mix { crash: 5, jump: 2, keys: 5, back: 80, ..CALM };
    seeds().for_each(|s| storm(s, 150, &mix));
}

#[test]
fn removed_for_good() {
    let mix = Mix { crash: 10, steal: 5, jump: 4, fail: 10, keys: 5, back: 40, remove: 60, ..CALM };
    seeds().for_each(|s| storm(s, 150, &mix));
}

#[test]
fn wrong_clocks() {
    let mix = Mix { crash: 5, jump: 3, clock: 40, ..CALM };
    seeds().for_each(|s| storm(s, 150, &mix));
}

#[test]
fn a_host_that_spoils_things() {
    let mix = Mix { steal: 8, jump: 2, keys: 4, damage: true, ..CALM };
    seeds().for_each(|s| storm(s, 120, &mix));
}

#[test]
fn everything_at_once() {
    let mix = Mix {
        crash: 15,
        steal: 12,
        copies: 15,
        jump: 3,
        fail: 15,
        drop_block: 50,
        keys: 6,
        back: 15,
        clock: 6,
        remove: 20,
        damage: true,
    };
    seeds().for_each(|s| storm(s, 250, &mix));
}
