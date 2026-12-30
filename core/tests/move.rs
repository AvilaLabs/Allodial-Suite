//! Going from one host to another while everything goes on.
//!
//! Folders and browsers with the same key begin at two hosts that know nothing of each other. The first number that is free is always
//! taken, so both hosts have a computer 1, and what each of them says bears the same stamps. Files are written, renamed and deleted
//! everywhere, the network fails, programs stop in the middle of anything, and every computer goes over to the other host and back
//! when it likes. In the end all are at one of them. Every content is unique, so it can be checked that
//!
//!   - whatever nobody replaced or deleted is there, in every folder and from the words alone
//!   - whatever was once called safe can still be had
//!   - all computers know the same

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{open_piece, piece_name, seal_piece, sha256, Proof, PIECE_ROOM};
use suite_core::drive::{Drive, Outside};
use suite_core::host::{Blocks, By, Have, Host, LaneIs, MemoryHost, Name, Put, Sheet};
use suite_core::model::{file_key, Content, FileData, Id, State};
use suite_core::rows::Keep;
use suite_core::web::{Change, New, Web};
use suite_core::{Fail, Result};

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

/// A host whose line fails now and then, before or after it did its part.
struct Line {
    host: MemoryHost,
    /// Of a thousand requests.
    fail: AtomicU64,
    dice: Mutex<Dice>,
    /// It takes no blocks and no pieces any more.
    closed: AtomicBool,
}

impl Line {
    fn new(which: u8, limit: usize) -> Arc<Line> {
        let host = MemoryHost { which: [which; 32], limit, ..Default::default() };
        *host.time.lock().unwrap() = START;
        Arc::new(Line {
            host,
            fail: AtomicU64::new(0),
            dice: Mutex::new(Dice(which.into())),
            closed: AtomicBool::new(false),
        })
    }

    fn through<T>(&self, f: impl FnOnce(&MemoryHost) -> Result<T>) -> Result<T> {
        let (a, b) = {
            let mut d = self.dice.lock().unwrap();
            (d.next() % 1000, d.next() % 1000)
        };
        let p = self.fail.load(Ordering::Relaxed);
        if a < p {
            return Err(Fail::Host("no connection".into()));
        }
        let r = f(&self.host);
        if b < p {
            return Err(Fail::Host("no answer".into()));
        }
        r
    }
}

macro_rules! passed_on {
    ($self:ident, $to:expr) => {
        fn now(&$self) -> Result<u64> {
            $to(&|h: &dyn Host| h.now())
        }
        fn put_block(&$self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
            $to(&|h: &dyn Host| h.put_block(lane, by, number, block))
        }
        fn get_blocks(&$self, lanes: &[(Name, u32)]) -> Result<Blocks> {
            $to(&|h: &dyn Host| h.get_blocks(lanes))
        }
        fn put_common(&$self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
            $to(&|h: &dyn Host| h.put_common(sheet, number, block))
        }
        fn get_common(&$self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
            $to(&|h: &dyn Host| h.get_common(sheets))
        }
        fn put_piece(&$self, name: Name, body: &[u8]) -> Result<Put> {
            $to(&|h: &dyn Host| h.put_piece(name, body))
        }
        fn put_soon(&$self, name: Name, body: &[u8]) -> Result<Put> {
            $to(&|h: &dyn Host| h.put_soon(name, body))
        }
        fn get_piece(&$self, name: Name) -> Result<Option<Vec<u8>>> {
            $to(&|h: &dyn Host| h.get_piece(name))
        }
        fn have(&$self, names: &[Name]) -> Result<Vec<Have>> {
            $to(&|h: &dyn Host| h.have(names))
        }
        fn leave(&$self, pieces: &[Proof], go: bool) -> Result<()> {
            $to(&|h: &dyn Host| h.leave(pieces, go))
        }
        fn leave_lanes(&$self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
            $to(&|h: &dyn Host| h.leave_lanes(lanes, go))
        }
        fn how_lanes(&$self, names: &[Name]) -> Result<Vec<LaneIs>> {
            $to(&|h: &dyn Host| h.how_lanes(names))
        }
    };
}

impl Host for Line {
    fn which(&self) -> Name {
        self.host.which
    }
    passed_on!(self, |f: &dyn Fn(&dyn Host) -> _| self.through(|h| match self.closed.load(Ordering::Relaxed) {
        true => f(&Closed(h)),
        false => f(h),
    }));
}

struct Closed<'a>(&'a MemoryHost);

impl Host for Closed<'_> {
    fn which(&self) -> Name {
        self.0.which
    }
    fn now(&self) -> Result<u64> {
        self.0.now()
    }
    fn put_block(&self, _: Name, _: By, _: u32, _: &[u8]) -> Result<Put> {
        Err(Fail::Closed("takes nothing new".into()))
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.0.get_blocks(lanes)
    }
    fn put_common(&self, _: Sheet, _: u32, _: &[u8]) -> Result<Put> {
        Err(Fail::Closed("takes nothing new".into()))
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.0.get_common(sheets)
    }
    fn put_piece(&self, _: Name, _: &[u8]) -> Result<Put> {
        Err(Fail::Closed("takes nothing new".into()))
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.0.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.0.have(names)
    }
    fn leave(&self, _: &[Proof], _: bool) -> Result<()> {
        Err(Fail::Closed("takes nothing new".into()))
    }
}

/// What a computer talks to, which can be another one from one moment to the next.
#[derive(Clone)]
struct Switch(Arc<Mutex<usize>>, [Arc<Line>; 2]);

impl Switch {
    fn now_at(&self) -> Arc<Line> {
        self.1[*self.0.lock().unwrap()].clone()
    }
}

impl Host for Switch {
    fn which(&self) -> Name {
        self.now_at().which()
    }
    fn way(&self) -> Option<String> {
        Some(format!("code of {}", self.which()[0]))
    }
    fn place(&self, at: &Name, _: &[u8; 32]) -> Result<Option<Arc<dyn Host>>> {
        let one = self.1.iter().find(|h| h.which() == *at);
        one.map(|h| Some(h.clone() as Arc<dyn Host>)).ok_or_else(|| Fail::Elsewhere("nobody knows that one".into()))
    }
    passed_on!(self, |f: &dyn Fn(&dyn Host) -> _| f(&*self.now_at()));
}

/// The storage of a browser.
#[derive(Clone, Default)]
struct Notes(Arc<Mutex<Kept>>);

/// The journal, and what is beside it.
type Kept = (Vec<u8>, BTreeMap<String, Vec<u8>>);

impl Keep for Notes {
    fn entries(&self) -> Result<Vec<u8>> {
        Ok(self.0.lock().unwrap().0.clone())
    }
    fn add(&mut self, b: &[u8]) -> Result<()> {
        self.0.lock().unwrap().0.extend_from_slice(b);
        Ok(())
    }
    fn cut(&mut self, len: u64) -> Result<()> {
        self.0.lock().unwrap().0.truncate(len as usize);
        Ok(())
    }
    fn save(&mut self, name: &str, b: &[u8]) -> Result<()> {
        self.0.lock().unwrap().1.insert(name.into(), b.to_vec());
        Ok(())
    }
    fn load(&self, name: &str) -> Result<Vec<u8>> {
        self.0.lock().unwrap().1.get(name).cloned().ok_or_else(|| Fail::Disk("not there".into()))
    }
}

const START: u64 = 20_815 * 86_400 + 40_000;
const ROOTS: [[u8; 32]; 3] = [[1; 32], [2; 32], [3; 32]];

fn outside(host: Arc<dyn Host>, time: Arc<Line>, seed: u64) -> Outside {
    let mut dice = Dice(seed);
    Outside {
        host,
        // One byte is only ever asked for to choose among the free numbers.
        random: Box::new(move |b| match b.len() {
            1 => b[0] = 0,
            _ => b.iter_mut().for_each(|x| *x = dice.next() as u8),
        }),
        clock: Box::new(move || *time.host.time.lock().unwrap()),
        numbers: 64,
    }
}

#[allow(clippy::large_enum_variant)] // there are only a few
enum Kind {
    Folder(PathBuf, Option<Drive>),
    Browser(Notes, Option<Web>),
}

struct Computer {
    kind: Kind,
    talks_to: Switch,
}

#[derive(Clone, Debug)]
struct Written {
    wanted: bool,
    safe: bool,
}

struct World {
    dice: Dice,
    base: PathBuf,
    hosts: [Arc<Line>; 2],
    computers: Vec<Computer>,
    written: BTreeMap<String, Written>,
    names: BTreeMap<[u8; 32], String>,
    /// The first host can't be reached any more.
    gone: bool,
    /// What Drive said that it couldn't bring from there.
    missing: BTreeSet<(Id, Id)>,
    log: Vec<String>,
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

fn label(b: &[u8]) -> String {
    let end = b.iter().position(|&c| c == b'\n').expect("a whole first line");
    let name = String::from_utf8(b[..end].to_vec()).unwrap();
    assert!(b == content(&name), "{name} was damaged");
    name
}

fn walk(root: &Path) -> BTreeMap<String, String> {
    let (mut out, mut todo) = (BTreeMap::new(), vec![root.to_path_buf()]);
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(&d).unwrap() {
            let p = e.unwrap().path();
            if p.ends_with(".allodial-drive") {
                continue;
            }
            if p.is_dir() {
                todo.push(p);
            } else {
                let name = p.strip_prefix(root).unwrap().to_str().unwrap().to_string();
                out.insert(name, label(&fs::read(&p).unwrap()));
            }
        }
    }
    out
}

fn files_in(s: &State) -> BTreeMap<String, [u8; 32]> {
    let all = s.layout().into_iter();
    all.filter_map(|(p, w)| match w.content {
        Content::File(f) => Some((String::from_utf8(p).unwrap(), f.hash)),
        _ => None,
    })
    .collect()
}

impl World {
    fn new(seed: u64) -> World {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let shm = Path::new("/dev/shm");
        let base = if shm.is_dir() { shm.to_path_buf() } else { std::env::temp_dir() };
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let base = base.join(format!("allodial-move-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let limit = [1, 3, 20, 4096][seed as usize % 4];
        World {
            dice: Dice(seed),
            base,
            hosts: [Line::new(7, limit), Line::new(8, limit)],
            computers: vec![],
            written: BTreeMap::new(),
            names: BTreeMap::new(),
            gone: false,
            missing: BTreeSet::new(),
            log: vec![format!("seed {seed}")],
        }
    }

    fn add(&mut self, browser: bool, at: usize) -> usize {
        let n = self.computers.len();
        let kind = match browser {
            true => Kind::Browser(Notes::default(), None),
            false => Kind::Folder(self.base.join(format!("c{n}")), None),
        };
        self.computers.push(Computer { kind, talks_to: Switch(Arc::new(Mutex::new(at)), self.hosts.clone()) });
        self.log.push(format!("{n} is {} at {at}", if browser { "a browser" } else { "a folder" }));
        n
    }

    fn pass(&mut self, seconds: u64) {
        self.hosts.iter().for_each(|h| *h.host.time.lock().unwrap() += seconds);
    }

    fn outside(&mut self, i: usize) -> Outside {
        outside(Arc::new(self.computers[i].talks_to.clone()), self.hosts[1].clone(), self.dice.next())
    }

    /// Starts the program if it isn't running.
    fn open(&mut self, i: usize) -> bool {
        let out = self.outside(i);
        let r = match &mut self.computers[i].kind {
            Kind::Folder(dir, d @ None) => {
                fs::create_dir_all(&dir).unwrap();
                let new = match Drive::is_set_up(dir) {
                    true => Drive::open(dir, &ROOTS[..1], out),
                    false => Drive::create(dir, ROOTS[..1].to_vec(), out).map(|d| d.0),
                };
                new.map(|mut new| {
                    new.aside_kept = 0;
                    *d = Some(new);
                })
            }
            Kind::Browser(notes, w @ None) => {
                Web::open(Box::new(notes.clone()), ROOTS[..1].to_vec(), 0, out, "Browser").map(|new| *w = Some(new))
            }
            _ => Ok(()),
        };
        match r {
            Ok(()) => true,
            Err(Fail::Host(_)) => false,
            Err(e) => panic!("{i} didn't start: {e}\n{:#?}", self.log),
        }
    }

    fn close(&mut self, i: usize) {
        match &mut self.computers[i].kind {
            Kind::Folder(_, d) => *d = None,
            Kind::Browser(_, w) => *w = None,
        }
    }

    /// One round of the program, which goes over first if it finds that it talks to another host by now.
    fn round(&mut self, i: usize, stop: Option<u32>) {
        if !self.open(i) {
            return;
        }
        let gone = |at: Name| self.gone && at == [7; 32];
        let (mut went, mut lacks) = (false, vec![]);
        let r = match &mut self.computers[i].kind {
            Kind::Folder(_, Some(d)) => {
                d.stop_after = stop;
                let mut r = Ok(());
                if d.is_elsewhere() {
                    let at = d.at();
                    r = d.go_to(gone(at)).map(|missing| lacks = missing);
                    went = true;
                }
                let r = r.and_then(|()| d.round()).and_then(|()| d.beat());
                d.stop_after = None;
                r.map(|_| d.status.safe)
            }
            Kind::Browser(_, Some(w)) => {
                let mut r = Ok(());
                if w.is_elsewhere() {
                    let at = w.at();
                    r = w.go_to(gone(at)).map(|missing| lacks = missing);
                    went = true;
                }
                r.and_then(|()| w.round()).and_then(|()| w.beat()).map(|_| w.status().safe)
            }
            _ => unreachable!("just opened"),
        };
        assert!(self.gone || lacks.is_empty(), "{lacks:?}");
        self.missing.extend(lacks);
        if went {
            let to = self.computers[i].talks_to.which()[0];
            self.log
                .push(format!("{i} goes to {to}, stopped after {stop:?}: {:?}", r.as_ref().map_err(|e| e.to_string())));
        }
        match r {
            Ok(true) => {
                for c in self.has(i) {
                    self.written.get_mut(&c).unwrap().safe = true;
                }
            }
            Ok(false) | Err(Fail::Host(_) | Fail::Lost(_) | Fail::Closed(_)) => {}
            Err(Fail::Crash) => self.close(i),
            Err(e) => panic!("{i}: {e}\n{:#?}", self.log),
        }
    }

    /// What somebody sees there.
    fn has(&self, i: usize) -> BTreeSet<String> {
        match &self.computers[i].kind {
            Kind::Folder(dir, _) => walk(dir).into_values().collect(),
            Kind::Browser(_, w) => {
                let w = w.as_ref().unwrap();
                files_in(w.state()).into_values().map(|h| self.names[&h].clone()).collect()
            }
        }
    }

    fn new_content(&mut self) -> String {
        let size = [10, 900, 3000, 70_000, 1_100_000][self.dice.below(33) / 8];
        let name = format!("content{} {size}", self.written.len());
        self.names.insert(sha256(&content(&name)), name.clone());
        self.written.insert(name.clone(), Written { wanted: true, safe: false });
        name
    }

    /// A person does something.
    fn work(&mut self, i: usize) {
        let what = self.dice.below(10);
        let pick = self.dice.next() as usize;
        let name = ["one.txt", "two.txt", "a/one.txt", "a/three", "b/c/four"][self.dice.below(5)];
        if let Kind::Folder(dir, _) = &self.computers[i].kind {
            let dir = dir.clone();
            if !dir.exists() {
                return;
            }
            let there = walk(&dir);
            let to = dir.join(name);
            match there.iter().nth(pick % there.len().max(1)) {
                Some((path, was)) if what < 2 => {
                    self.log.push(format!("{i} deletes {path}, {was}"));
                    fs::remove_file(dir.join(path)).unwrap();
                    self.written.get_mut(was).unwrap().wanted = false;
                }
                Some((path, _)) if what < 4 && !there.contains_key(name) => {
                    self.log.push(format!("{i} moves {path} to {name}"));
                    if fs::create_dir_all(to.parent().unwrap()).is_ok() {
                        fs::rename(dir.join(path), to).unwrap();
                    }
                }
                _ if to.is_dir() || fs::create_dir_all(to.parent().unwrap()).is_err() => {}
                _ => {
                    if let Some(was) = there.get(name) {
                        self.written.get_mut(was).unwrap().wanted = false;
                    }
                    let new = self.new_content();
                    self.log.push(format!("{i} writes {name}, {new}"));
                    fs::write(to, content(&new)).unwrap();
                }
            }
            return;
        }
        if !self.open(i) {
            return;
        }
        let (new, id) = (self.new_content(), std::array::from_fn(|_| self.dice.next() as u8));
        let body = content(&new);
        let Kind::Browser(_, Some(w)) = &mut self.computers[i].kind else { unreachable!() };
        let Some(host) = self.hosts.iter().find(|h| h.which() == w.at()) else { unreachable!() };
        let (sealed, key) = w.new_seal();
        let mut parts = vec![];
        for part in body.chunks(PIECE_ROOM) {
            let p = seal_piece(&key, part);
            if host.put_piece(p.name, &p.body).is_err() {
                self.written.remove(&new);
                return;
            }
            parts.push(sha256(part));
        }
        let size = body.len() as u64;
        let f = FileData { size, hash: sha256(&body), executable: false, modified: (0, 0), sealed, parts };
        let all: Vec<_> = w.show().into_iter().filter(|s| !s.is_folder && !s.life.last().unwrap().gone).collect();
        let old = all.get(pick % (all.len() + 1));
        let change = match old {
            Some(s) => Change {
                file: s.id,
                place: None,
                content: Some(New::File(f)),
                base: Some(s.head),
                with: None,
                goes_on: false,
            },
            None => Change {
                file: id,
                place: Some((None, name.replace('/', "-").into_bytes())),
                content: Some(New::File(f)),
                base: None,
                with: None,
                goes_on: false,
            },
        };
        let was = old.map(|s| s.life.last().unwrap().hash);
        match w.change(&[change]) {
            Ok(_) => {
                if let Some(was) = was {
                    self.written.get_mut(&self.names[&was]).unwrap().wanted = false;
                }
            }
            Err(Fail::Host(_)) => _ = self.written.remove(&new),
            Err(e) => panic!("{i} can't change anything: {e}\n{:#?}", self.log),
        }
    }

    fn send(&mut self, i: usize, to: usize) {
        *self.computers[i].talks_to.0.lock().unwrap() = to;
    }

    /// For when it went wrong.
    fn tell(&self, content_: &str) {
        let hash = sha256(&content(content_));
        for i in 0..self.computers.len() {
            let (state, status) = match &self.computers[i].kind {
                Kind::Folder(_, Some(d)) => (&d.state, &d.status),
                Kind::Browser(_, Some(w)) => (w.state(), w.status()),
                _ => continue,
            };
            println!("{i} has it: {}, {status:?}", self.has(i).contains(content_));
            for (id, f) in state.files.iter() {
                if f.versions.values().any(|v| matches!(&v.content, Content::File(f) if f.hash == hash)) {
                    println!(
                        "    {:02x} at {:?}",
                        id[0],
                        f.place.as_ref().map(|p| String::from_utf8_lossy(&p.1).into_owned())
                    );
                    for v in f.versions.values() {
                        let what = match &v.content {
                            Content::File(f) => self.names[&f.hash].clone(),
                            c => format!("{c:?}"),
                        };
                        let parents: Vec<_> = v.parents.iter().map(|p| p[0]).collect();
                        println!("        {:02x} {:?} {what} from {parents:02x?}", v.id[0], v.stamp);
                    }
                }
            }
        }
    }

    /// The versions whose contents the second host doesn't have.
    fn tell_what_is_missing(&self) {
        let mut seen = BTreeSet::new();
        for c in &self.computers {
            let Kind::Folder(_, Some(d)) = &c.kind else { continue };
            for v in d.state.files.values().flat_map(|f| f.versions.values()) {
                let Content::File(f) = &v.content else { continue };
                let key = file_key(d.roots(), f.sealed).unwrap();
                let names: Vec<_> = f.parts.iter().map(|h| piece_name(&key, h)).collect();
                if self.hosts[1].host.have(&names).unwrap().contains(&Have::No) && seen.insert(f.hash) {
                    println!("the host lacks {}", self.names[&f.hash]);
                    self.tell(&self.names[&f.hash]);
                }
            }
        }
    }

    /// Only the first host had these, since somebody deleted the file in the folder just before. If another computer gave it another name in
    /// the same moment, it stays. Drive says which ones they are, and is done once somebody deletes them.
    fn delete_what_nobody_has(&mut self) {
        let mut named = BTreeMap::new();
        for c in &self.computers {
            let Kind::Folder(_, Some(d)) = &c.kind else { panic!("only folders here") };
            for (path, why) in &d.status.waiting {
                let w = &d.state.layout()[path];
                let Content::File(f) = &w.content else { panic!("{path:?} waits: {why}") };
                assert!(why.contains("If none does, delete"), "{why}");
                assert!(!self.written[&self.names[&f.hash]].wanted, "{path:?} is lost");
                assert!(
                    w.covers.iter().any(|c| self.missing.contains(c)),
                    "it was never said that {path:?} is missing"
                );
                assert!(!d.status.safe);
                named.insert(path.clone(), w.covers.clone());
            }
        }
        if named.is_empty() {
            return;
        }
        println!("{}: nobody has {} of them", self.log[0], named.len());
        let b = self.add(true, 1);
        for _ in 0..3 {
            self.pass(5);
            self.round(b, None);
        }
        let Kind::Browser(_, Some(w)) = &mut self.computers[b].kind else { unreachable!() };
        let first = String::from_utf8(named.keys().next().unwrap().clone()).unwrap();
        assert!(!w.status().safe && w.status().notes[0].contains(&first), "{:?}", w.status());
        let gone = |&(file, head): &(Id, Id)| Change {
            file,
            place: None,
            content: Some(New::Deleted),
            base: Some(head),
            with: None,
            goes_on: false,
        };
        w.change(&named.values().flatten().map(gone).collect::<Vec<_>>()).unwrap();
        for _ in 0..4 {
            self.pass(5);
            (0..=b).for_each(|i| self.round(i, None));
        }
    }

    /// Everybody is at the second host, and nothing fails any more.
    fn end(mut self) {
        self.hosts[1].fail.store(0, Ordering::Relaxed);
        if !self.gone {
            self.hosts[0].fail.store(0, Ordering::Relaxed);
        }
        let all = 0..self.computers.len();
        all.clone().for_each(|i| self.send(i, 1));
        for turn in 0..30 {
            self.pass(if turn % 6 == 5 { 3700 } else { 5 });
            all.clone().for_each(|i| self.round(i, None));
        }
        if self.gone {
            self.delete_what_nobody_has();
        }
        let all = 0..self.computers.len();
        let before = self.written.iter().filter(|w| w.1.wanted).map(|w| w.0.clone()).collect::<BTreeSet<_>>();
        let mut dumps = vec![];
        let mut numbers = BTreeSet::new();
        for i in all {
            let has = self.has(i);
            let lost: Vec<_> = before.difference(&has).collect();
            if !lost.is_empty() {
                self.tell(lost[0]);
            }
            assert!(lost.is_empty(), "{i} doesn't have {lost:?}\n{:#?}", self.log);
            let (state, status, number) = match &self.computers[i].kind {
                Kind::Folder(_, Some(d)) => (&d.state, &d.status, d.number()),
                Kind::Browser(_, Some(w)) => (w.state(), w.status(), w.number()),
                _ => panic!("{i} isn't on"),
            };
            if !status.safe {
                self.tell_what_is_missing();
            }
            assert!(status.safe, "{i}: {status:?}\n{:#?}", self.log);
            assert!(number == 0 || numbers.insert(number), "two write as {number}\n{:#?}", self.log);
            dumps.push(state.dump());
        }
        for (i, d) in dumps.iter().enumerate() {
            let only: Vec<_> = d.iter().filter(|op| !dumps[0].contains(op)).collect();
            assert!(only.is_empty() && d.len() == dumps[0].len(), "{i} knows {only:?}\n{:#?}", self.log);
        }

        // From the words alone, without the first host.
        self.hosts[0].fail.store(1000, Ordering::Relaxed);
        let dir = self.base.join("new");
        fs::create_dir_all(&dir).unwrap();
        let out = outside(self.hosts[1].clone(), self.hosts[1].clone(), 1 << 40);
        let mut d = Drive::create(&dir, ROOTS[..1].to_vec(), out).unwrap().0;
        for _ in 0..3 {
            d.round().unwrap();
        }
        let has: BTreeSet<String> = walk(&dir).into_values().collect();
        let lost: Vec<_> = before.difference(&has).collect();
        assert!(lost.is_empty(), "the words don't bring {lost:?}\n{:#?}", self.log);
        if self.gone {
            return;
        }
        let mut can_be_had = BTreeSet::new();
        for v in d.state.files.values().flat_map(|f| f.versions.values()) {
            let Content::File(f) = &v.content else { continue };
            let key = file_key(d.roots(), f.sealed).unwrap();
            let mut body = vec![];
            for h in &f.parts {
                let sealed = self.hosts[1].host.get_piece(piece_name(&key, h)).unwrap();
                body.extend(open_piece(&key, h, &sealed.expect("a piece is missing")).unwrap());
            }
            can_be_had.insert(label(&body));
        }
        for (c, w) in self.written.iter().filter(|(c, _)| !can_be_had.contains(*c)) {
            assert!(!w.safe, "{c} was safe once and is gone\n{:#?}", self.log);
        }
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn seeds() -> std::ops::Range<u64> {
    let get = |n: &str, d: u64| std::env::var(n).ok().and_then(|v| v.parse().ok()).unwrap_or(d);
    let from = get("MOVE_FROM", 0);
    from..from + get("MOVE_RUNS", 40)
}

/// Runs of everything together. `back` says whether they may also return to the first host.
fn run(seed: u64, stops: u64, fail: u64, back: bool) {
    let mut w = World::new(seed);
    for at in [0, 1, 0, 1, 0] {
        let browser = w.computers.len() > 1 && w.dice.chance(50);
        w.add(browser, at);
    }
    if w.dice.chance(30) {
        w.computers.retain(|c| c.talks_to.which() == [7; 32]); // the second one is empty
    }
    let all = w.computers.len();
    for turn in 0..60 {
        let i = w.dice.below(all);
        let seconds = [1, 1, 1, 30, 4000][w.dice.below(5)];
        w.pass(seconds);
        let p = if w.dice.chance(50) { fail } else { 0 };
        w.hosts.iter().for_each(|h| h.fail.store(p, Ordering::Relaxed));
        match w.dice.below(10) {
            0..4 => w.work(i),
            4 if turn > 10 => {
                let to = if back { w.dice.below(2) } else { 1 };
                w.send(i, to);
            }
            5 => w.close(i),
            _ => {}
        }
        let stop = w.dice.chance(stops).then(|| w.dice.below(30) as u32);
        w.round(i, stop);
    }
    w.end();
}

#[test]
fn both_had_the_same_numbers() {
    seeds().for_each(|s| run(s, 0, 0, false));
}

#[test]
fn stopped_anywhere_and_a_bad_line() {
    seeds().for_each(|s| run(1000 + s, 40, 40, false));
}

#[test]
fn there_and_back() {
    seeds().for_each(|s| run(2000 + s, 25, 20, true));
}

/// Whoever goes says at the old host where to, and the others hear of it and may go along.
#[test]
fn it_says_where_it_went() {
    let mut w = World::new(20);
    let all: Vec<usize> = [false, true, true].into_iter().map(|browser| w.add(browser, 0)).collect();
    let settle = |w: &mut World| {
        for _ in 0..12 {
            for &i in &all {
                w.pass(5);
                w.round(i, None);
            }
        }
    };
    let gone_on = |w: &World, i: usize| match &w.computers[i].kind {
        Kind::Folder(_, d) => d.as_ref().unwrap().gone_on().map(String::from),
        Kind::Browser(_, b) => b.as_ref().unwrap().gone_on().map(String::from),
    };
    (0..5).for_each(|_| all.iter().for_each(|&i| w.work(i)));
    settle(&mut w);
    assert!(all.iter().all(|&i| gone_on(&w, i).is_none()));
    // The folder goes, and a browser goes along later. The third one stays for now and goes on hearing of it after a new start.
    w.send(0, 1);
    settle(&mut w);
    let to = Some("code of 8".to_string());
    assert_eq!([gone_on(&w, 0), gone_on(&w, 1), gone_on(&w, 2)], [None, to.clone(), to.clone()]);
    w.send(1, 1);
    w.work(2);
    settle(&mut w);
    w.close(2);
    w.open(2);
    assert_eq!([gone_on(&w, 0), gone_on(&w, 1), gone_on(&w, 2)], [None, None, to]);
    // Back again, and the ones at the second host hear where to. The one that never left has nothing to do.
    w.send(0, 0);
    settle(&mut w);
    assert_eq!([gone_on(&w, 0), gone_on(&w, 1), gone_on(&w, 2)], [None, Some("code of 7".into()), None]);
    w.send(1, 0);
    settle(&mut w);
    assert!(all.iter().all(|&i| gone_on(&w, i).is_none()));

    // A host that takes nothing new keeps nobody from leaving.
    w.hosts[0].closed.store(true, Ordering::Relaxed);
    w.send(0, 1);
    settle(&mut w);
    assert_eq!(gone_on(&w, 1), None);
    match &w.computers[0].kind {
        Kind::Folder(_, d) => assert!(!d.as_ref().unwrap().is_elsewhere() && d.as_ref().unwrap().status.safe),
        _ => unreachable!(),
    }
}

/// The first host is gone for good, so each computer brings what it has.
#[test]
fn the_old_one_is_gone() {
    for s in seeds() {
        let mut w = World::new(3000 + s);
        [0, 1, 0, 1].into_iter().for_each(|at| _ = w.add(false, at));
        for _ in 0..40 {
            let i = w.dice.below(4);
            w.pass(5);
            if w.dice.chance(40) {
                w.work(i);
            }
            w.round(i, None);
        }
        w.gone = true;
        w.hosts[0].fail.store(1000, Ordering::Relaxed);
        for _ in 0..20 {
            let i = w.dice.below(4);
            w.pass(5);
            w.work(i);
            if w.dice.chance(40) {
                w.send(i, 1);
            }
            let stop = w.dice.chance(40).then(|| w.dice.below(30) as u32);
            w.round(i, stop);
        }
        w.end();
    }
}
