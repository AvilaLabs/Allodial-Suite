//! A browser among computers with folders: what a person does in one has to be right in the other.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{seal_piece, sha256, Proof, PIECE_ROOM};
use suite_core::drive::{Drive, Outside};
use suite_core::host::{Blocks, By, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::model::{file_proof, which, Content, FileData, Id};
use suite_core::rows::{in_use, Keep};
use suite_core::web::{Change, New, Shown, Web};
use suite_core::{Fail, Result};

/// The storage of a browser. It is still there when the page is opened again.
#[derive(Clone, Default)]
struct Notes(Arc<Mutex<(Vec<u8>, Small)>>);

type Small = BTreeMap<String, Vec<u8>>;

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

/// A host whose line can be cut.
struct Line {
    host: MemoryHost,
    cut: Mutex<bool>,
    /// After this many more requests it is cut by itself.
    left: Mutex<Option<u32>>,
}

impl Line {
    fn up(&self) -> Result<&MemoryHost> {
        if let Some(n) = self.left.lock().unwrap().as_mut() {
            if *n == 0 {
                return Err(Fail::Host("no connection".into()));
            }
            *n -= 1;
        }
        if *self.cut.lock().unwrap() {
            Err(Fail::Host("no connection".into()))
        } else {
            Ok(&self.host)
        }
    }
}

impl Host for Line {
    fn now(&self) -> Result<u64> {
        self.up()?.now()
    }
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.up()?.put_block(lane, by, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.up()?.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.up()?.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.up()?.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.up()?.put_piece(name, body)
    }
    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.up()?.put_soon(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.up()?.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.up()?.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.up()?.leave(pieces, go)
    }
}

const START: u64 = 20_815 * 86_400 + 40_000;
static NEXT: AtomicU64 = AtomicU64::new(1);

thread_local!(static SALT: RefCell<u64> = const { RefCell::new(0) });

struct World {
    /// How often something was typed.
    count: std::cell::Cell<usize>,
    numbers: u8,
    line: Arc<Line>,
    dir: PathBuf,
}

impl World {
    fn new() -> World {
        let line = Line { host: MemoryHost::default(), cut: Mutex::new(false), left: Mutex::new(None) };
        *line.host.time.lock().unwrap() = START;
        let n = NEXT.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("allodial-web-test-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        World { count: Default::default(), numbers: 64, line: Arc::new(line), dir }
    }

    fn outside(&self) -> Outside {
        let salt = SALT.with(|s| {
            *s.borrow_mut() += 1;
            *s.borrow()
        });
        let (mut n, line) = (salt << 32, self.line.clone());
        Outside {
            numbers: self.numbers,
            host: self.line.clone(),
            random: Box::new(move |b| {
                for c in b.chunks_mut(32) {
                    n += 1;
                    c.copy_from_slice(&sha256(&n.to_be_bytes())[..c.len()]);
                }
            }),
            clock: Box::new(move || *line.host.time.lock().unwrap()),
        }
    }

    fn browser(&self, notes: &Notes) -> Web {
        let mut w = Web::open(Box::new(notes.clone()), vec![[1; 32], [2; 32]], 0, self.outside(), "Browser").unwrap();
        w.round().unwrap();
        w
    }

    fn folder(&self, name: &str) -> Drive {
        let dir = self.dir.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let mut d = Drive::create(&dir, vec![[1; 32], [2; 32]], self.outside()).unwrap().0;
        d.name = Some(name.into());
        d
    }

    fn wait(&self, seconds: u64) {
        *self.line.host.time.lock().unwrap() += seconds;
    }

    fn cut(&self, cut: bool) {
        *self.line.cut.lock().unwrap() = cut;
    }

    /// They all go on for a while.
    fn run(&self, webs: &mut [&mut Web], drives: &mut [&mut Drive]) {
        for _ in 0..12 {
            self.wait(1);
            for w in webs.iter_mut() {
                w.round().unwrap();
                while w.beat().unwrap() {}
            }
            for d in drives.iter_mut() {
                d.round().unwrap();
                while d.beat().unwrap() {}
            }
        }
    }

    /// The same, and in the end they all know the same and all of it is safe.
    fn sync(&self, webs: &mut [&mut Web], drives: &mut [&mut Drive]) {
        self.run(webs, drives);
        for w in webs.iter() {
            assert!(w.status().safe, "{:?}", w.status());
            assert!(w.show().iter().all(|f| !f.moving));
        }
        for d in drives.iter() {
            assert!(d.status.safe, "{:?}", d.status);
        }
        let states: Vec<_> =
            webs.iter().map(|w| w.state().dump()).chain(drives.iter().map(|d| d.state.dump())).collect();
        for (i, s) in states.iter().enumerate() {
            for op in s.iter().filter(|op| !states.iter().all(|t| t.contains(op))) {
                println!("only some know, and {i} does: {op:?}");
            }
        }
        assert!(states.windows(2).all(|s| s[0] == s[1]), "they don't know the same");
        for s in webs.iter() {
            check(s, webs[0].state().layout().into_iter().map(|(p, w)| (p, w.content)).collect());
        }
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// What the page shows has to be what a folder would have in it, found by walking up from every file.
fn check(w: &Web, layout: BTreeMap<Vec<u8>, Content>) {
    let all: BTreeMap<Id, Shown> = w.show().into_iter().map(|s| (s.id, s)).collect();
    let mut seen = BTreeMap::new();
    for s in all.values() {
        assert!(s.life.windows(2).all(|m| m[0].at < m[1].at));
        if let Some(path) = path_of(&all, s.id) {
            let v = &w.state().files[&s.id].versions[&s.life.last().unwrap().version];
            if seen.insert(path.clone().into_bytes(), v.content.clone()).is_some() {
                tell(w, &all);
                panic!("two at {path}");
            }
        }
    }
    let paths = |m: &BTreeMap<Vec<u8>, Content>| -> Vec<String> {
        m.keys().map(|p| String::from_utf8_lossy(p).into_owned()).collect()
    };
    if paths(&seen) != paths(&layout) {
        tell(w, &all);
    }
    assert_eq!(paths(&seen), paths(&layout));
    assert!(seen.iter().all(|(p, c)| c.same(&layout[p])));
}

/// For when it went wrong.
fn tell(w: &Web, all: &BTreeMap<Id, Shown>) {
    let short = |id: &Id| format!("{:02x}{:02x}", id[0], id[1]);
    for (id, f) in &w.state().files {
        println!("{} at {:?}", short(id), f.place.as_ref().map(|p| String::from_utf8_lossy(&p.1).into_owned()));
        for ((stamp, path), when) in &f.places {
            println!("     place {stamp:?} {} {}", when % 1000, String::from_utf8_lossy(path));
        }
        for v in f.versions.values() {
            let parents: Vec<String> = v.parents.iter().map(short).collect();
            let what = match &v.content {
                Content::File(f) => short(&f.hash[..16].try_into().unwrap()),
                c => format!("{c:?}"),
            };
            println!("     version {} {:?} {} {what} from {parents:?}", short(&v.id), v.stamp, v.when % 1000);
        }
        for m in all.get(id).iter().flat_map(|s| &s.life) {
            let folder = m.folder.as_ref().map(short);
            println!(
                "     shown {} by {:?} {} {} in {folder:?} gone {}",
                m.at % 1_000_000,
                m.by,
                m.what,
                m.name,
                m.gone
            );
        }
    }
}

fn path_of(all: &BTreeMap<Id, Shown>, id: Id) -> Option<String> {
    let m = all.get(&id)?.life.last()?;
    match m.folder {
        _ if m.gone => None,
        None => Some(m.name.clone()),
        Some(f) => Some(format!("{}/{}", path_of(all, f)?, m.name)),
    }
}

fn id(n: u8) -> Id {
    [n; 16]
}

fn send(w: &mut Web, line: &Line, body: &[u8]) -> New {
    send_for(w, line, body, false)
}

fn send_for(w: &mut Web, line: &Line, body: &[u8], soon: bool) -> New {
    let (sealed, key) = w.new_seal();
    let mut parts = vec![];
    for part in body.chunks(PIECE_ROOM) {
        let p = seal_piece(&key, part);
        let put = if soon { line.put_soon(p.name, &p.body) } else { line.put_piece(p.name, &p.body) };
        assert_eq!(put.unwrap(), Put::Stored);
        parts.push(sha256(part));
    }
    let size = body.len() as u64;
    New::File(FileData { size, hash: sha256(body), executable: false, modified: (0, 0), sealed, parts })
}

fn add(file: Id, folder: Option<Id>, name: &str, content: New) -> Change {
    Change { file, place: Some((folder, name.into())), content: Some(content), base: None, with: None, goes_on: false }
}

fn put(file: Id, folder: Option<Id>, name: &str) -> Change {
    Change { file, place: Some((folder, name.into())), content: None, base: None, with: None, goes_on: false }
}

fn become_(file: Id, content: New) -> Change {
    Change { file, place: None, content: Some(content), base: None, with: None, goes_on: false }
}

fn on_disk(d: &Path) -> BTreeMap<String, Option<String>> {
    let (mut all, mut todo) = (BTreeMap::new(), vec![d.to_path_buf()]);
    while let Some(at) = todo.pop() {
        for e in std::fs::read_dir(at).unwrap() {
            let p = e.unwrap().path();
            if p.ends_with(".allodial-drive") {
                continue;
            }
            let name = p.strip_prefix(d).unwrap().to_string_lossy().into_owned();
            if p.is_dir() {
                all.insert(name, None);
                todo.push(p);
            } else {
                all.insert(name, Some(std::fs::read_to_string(p).unwrap()));
            }
        }
    }
    all
}

fn names(d: &Path) -> Vec<String> {
    on_disk(d).into_keys().collect()
}

fn life(w: &Web, file: Id) -> Vec<&'static str> {
    w.show().into_iter().find(|s| s.id == file).map(|s| s.life.iter().map(|m| m.what).collect()).unwrap_or_default()
}

#[test]
fn a_browser_and_a_folder_show_the_same() {
    let w = World::new();
    let (mut b, mut d) = (w.browser(&Notes::default()), w.folder("Laptop"));
    let dir = w.dir.join("Laptop");
    assert_eq!(b.number(), 0, "it only looked, so it takes no number");
    std::fs::write(dir.join("from the laptop.txt"), "hello").unwrap();
    let note = send(&mut b, &w.line, b"one");
    b.change(&[add(id(1), None, "House", New::Folder), add(id(2), Some(id(1)), "note.txt", note)]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(on_disk(&dir)["House/note.txt"].as_deref(), Some("one"));
    assert!(b.show().iter().any(|s| s.life[0].name == "from the laptop.txt" && s.life[0].by.0 == d.computer()));
    let known: Vec<String> = b.computers().into_iter().map(|c| c.name).collect();
    assert!(known.contains(&"Laptop".to_string()) && known.contains(&"Browser".to_string()), "{known:?}");

    // A folder that is renamed takes everything along, and nothing in it seems to have moved.
    b.change(&[put(id(1), None, "Home")]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(names(&dir), ["Home", "Home/note.txt", "from the laptop.txt"]);
    assert_eq!(life(&b, id(1)), ["added", "renamed"]);
    assert_eq!(life(&b, id(2)), ["added"]);

    // The other way round.
    std::fs::rename(dir.join("Home/note.txt"), dir.join("note.txt")).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(life(&b, id(2)), ["added", "moved"]);
    std::fs::write(dir.join("note.txt"), "two").unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(life(&b, id(2)), ["added", "moved", "edited"]);

    // An old version comes back.
    let first = b.show().into_iter().find(|s| s.id == id(2)).unwrap().life[0].version;
    b.change(&[become_(id(2), New::Like(id(2), first))]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(on_disk(&dir)["note.txt"].as_deref(), Some("one"));
    assert_eq!(life(&b, id(2)), ["added", "moved", "edited", "put back"]);
}

#[test]
fn a_deleted_folder_comes_back_with_what_was_in_it() {
    let w = World::new();
    let (mut b, mut d) = (w.browser(&Notes::default()), w.folder("Laptop"));
    let dir = w.dir.join("Laptop");
    let (one, two) = (send(&mut b, &w.line, b"one"), send(&mut b, &w.line, b"two"));
    b.change(&[
        add(id(1), None, "House", New::Folder),
        add(id(2), Some(id(1)), "Papers", New::Folder),
        add(id(3), Some(id(2)), "lease.txt", one),
        add(id(4), Some(id(1)), "old.txt", two),
    ])
    .unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    // One is deleted before, so it isn't part of it.
    b.change(&[become_(id(4), New::Deleted)]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    for way in ["here", "in the folder"] {
        if way == "here" {
            b.change(&[become_(id(1), New::Deleted)]).unwrap();
        } else {
            std::fs::remove_dir_all(dir.join("House")).unwrap();
        }
        w.sync(&mut [&mut b], &mut [&mut d]);
        assert!(names(&dir).is_empty());
        let gone: Vec<Id> = b.show().iter().filter(|s| s.life.last().unwrap().gone).map(|s| s.id).collect();
        assert_eq!(gone, [id(1), id(4)], "deleted {way}");
        b.change(&[add(id(1), None, "House", New::Folder)]).unwrap();
        w.sync(&mut [&mut b], &mut [&mut d]);
        assert_eq!(names(&dir), ["House", "House/Papers", "House/Papers/lease.txt"], "deleted {way}");
        assert_eq!(life(&b, id(3)), ["added"]);
    }

    // Another folder with the same name isn't the old one.
    b.change(&[become_(id(1), New::Deleted)]).unwrap();
    w.wait(5);
    b.change(&[add(id(5), None, "House", New::Folder)]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(names(&dir), ["House"]);

    // Taken out of a folder in the same step in which the folder goes.
    b.change(&[add(id(1), None, "House 1", New::Folder)]).unwrap();
    w.wait(5);
    b.change(&[become_(id(1), New::Deleted), put(id(2), None, "Papers")]).unwrap();
    w.sync(&mut [&mut b], &mut [&mut d]);
    assert_eq!(names(&dir), ["House", "Papers", "Papers/lease.txt"]);
}

#[test]
fn both_edits_are_kept_and_one_is_chosen() {
    let w = World::new();
    let (mut a, mut b) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
    let one = send(&mut a, &w.line, b"one");
    let first = a.change(&[add(id(1), None, "plan.txt", one)]).unwrap()[0].1;
    w.sync(&mut [&mut a, &mut b], &mut []);
    // The second one was typing while the first one's change arrived.
    let two = send(&mut a, &w.line, b"two");
    a.change(&[Change { base: Some(first), ..become_(id(1), two) }]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut []);
    let three = send(&mut b, &w.line, b"three");
    b.change(&[Change { base: Some(first), ..become_(id(1), three.clone()) }]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut []);
    let all = a.show();
    let clash: Vec<&Shown> = all.iter().filter(|s| s.clash.is_some()).collect();
    assert_eq!((all.len(), clash.len(), clash[0].id), (2, 1, id(1)));
    assert_eq!((clash[0].base, clash[0].apart), (Some(first), false));
    let other = clash[0].clash.unwrap();
    // The other one is chosen: it goes on top, and its own file goes away.
    let theirs = all.iter().find(|s| s.id == other).unwrap().life[0].version;
    a.change(&[become_(id(1), New::Like(other, theirs)), become_(other, New::Deleted)]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut []);
    assert!(b.show().iter().all(|s| s.clash.is_none()));
    assert_eq!(b.state().layout().len(), 1);
}

/// More than two can change one at once. Each other version has a file, and all of them are named from the start, as a program
/// would take one that isn't for a file of its own.
#[test]
fn all_other_versions_are_named() {
    let w = World::new();
    let mut all = [w.browser(&Notes::default()), w.browser(&Notes::default()), w.browser(&Notes::default())];
    let one = send(&mut all[0], &w.line, b"one");
    let first = all[0].change(&[add(id(1), None, "plan.aldoc", one)]).unwrap()[0].1;
    let [a, b, c] = &mut all;
    w.sync(&mut [&mut *a, &mut *b, &mut *c], &mut []);
    for (t, text) in [(&mut *a, b"1"), (&mut *b, b"2"), (&mut *c, b"3")] {
        let new = send(t, &w.line, text);
        t.change(&[Change { base: Some(first), ..become_(id(1), new) }]).unwrap();
    }
    w.sync(&mut [&mut *a, &mut *b, &mut *c], &mut []);
    for t in [a, b, c] {
        let shown = t.show();
        let (f, others): (Vec<_>, Vec<_>) = shown.iter().partition(|s| s.id == id(1));
        let mut named = f[0].sides.clone();
        named.sort();
        let mut there: Vec<Id> = others.iter().map(|s| s.id).collect();
        there.sort();
        assert_eq!((there.len(), named), (2, there));
        assert_eq!(f[0].clash, f[0].sides.first().copied());
        assert!(others.iter().all(|s| s.sides.is_empty() && s.clash.is_none()));
    }
}

#[test]
fn both_sides_are_put_together_while_both_go_on() {
    let w = World::new();
    let (mut a, mut b) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
    let new = |b: &mut Web, base, with, text: &[u8]| {
        let c = send(b, &w.line, text);
        let mut list = vec![Change { base: Some(base), with, ..become_(id(1), c) }];
        list.extend(with.map(|side| become_(side, New::Deleted)));
        b.change(&list).unwrap()[0].1
    };
    let one = send(&mut a, &w.line, b"-");
    let first = a.change(&[add(id(1), None, "plan.aldoc", one)]).unwrap()[0].1;
    w.sync(&mut [&mut a, &mut b], &mut []);
    let (a1, b1) = (new(&mut a, first, None, b"a-"), new(&mut b, first, None, b"-b"));
    w.sync(&mut [&mut a, &mut b], &mut []);
    // Each of them puts both together for itself, and one goes on from its own edit before it hears of that.
    let clash = |b: &Web| b.show().into_iter().find(|s| s.clash.is_some()).unwrap();
    let (x, y) = (clash(&a), clash(&b));
    assert_eq!((x.base, y.base, x.clash), (Some(first), Some(first), y.clash));
    new(&mut a, x.head, x.clash, b"a-b");
    new(&mut b, y.head, y.clash, b"a-b");
    let a2 = new(&mut a, a1, None, b"aa-");
    w.sync(&mut [&mut a, &mut b], &mut []);
    // What is in both by now is not only the first version, or the edits since then would be there twice.
    let x = clash(&a);
    assert_eq!((x.base, x.clash.is_some()), (Some(a1), true), "{a2:?} {b1:?}");
    new(&mut a, x.head, x.clash, b"aa-b");
    w.sync(&mut [&mut a, &mut b], &mut []);
    for s in [a.show(), b.show()] {
        assert_eq!((s.len(), s[0].clash, s[0].apart), (1, None, false));
        assert!(!s[0].life.iter().any(|m| m.gone), "{:?}", s[0].life);
        assert!(s[0].life.len() >= 5, "all edits are in its history");
    }
    assert_eq!(a.state().layout().len(), 1);
}

#[test]
fn it_goes_on_from_its_notes_and_from_nothing() {
    let w = World::new();
    let notes = Notes::default();
    let mut b = w.browser(&notes);
    let one = send(&mut b, &w.line, b"one");
    b.change(&[add(id(1), None, "a.txt", one)]).unwrap();
    // Closed before anything was sent.
    drop(b);
    let mut b = w.browser(&notes);
    let number = b.number();
    assert!(number > 0 && !b.status().safe);
    w.sync(&mut [&mut b], &mut []);
    assert_eq!(b.number(), number);

    // Without a connection it still knows everything, and things can be moved around.
    drop(b);
    w.cut(true);
    let mut b = w.browser(&notes);
    assert!(!b.status().online);
    b.change(&[put(id(1), None, "b.txt")]).unwrap();
    assert_eq!(b.show()[0].life.last().unwrap().name, "b.txt");
    assert!(b.beat().is_err());
    drop(b);
    w.cut(false);
    let mut b = w.browser(&notes);
    w.sync(&mut [&mut b], &mut []);

    // The browser forgot its notes, or another one is used.
    let c = w.browser(&Notes::default());
    assert_eq!(c.show(), b.show());
    assert_eq!(c.number(), 0);
    let (key, f) = c.pieces(id(1), c.show()[0].head).unwrap();
    let body = w.line.get_piece(suite_core::crypto::piece_name(&key, &f.parts[0])).unwrap().unwrap();
    assert_eq!(suite_core::crypto::open_piece(&key, &f.parts[0], &body).unwrap(), b"one");
}

/// Tor Browser forgets everything each time it is closed. There are always enough numbers, and a computer whose
/// number went to another one takes a new one when it comes back.
#[test]
fn numbers_of_computers_that_are_gone_are_used_again() {
    let mut w = World::new();
    w.numbers = 8;
    let notes = Notes::default();
    let mut first = w.browser(&notes);
    let one = send(&mut first, &w.line, b"the first");
    first.change(&[add(id(200), None, "first.txt", one)]).unwrap();
    let mut d = w.folder("Laptop");
    w.sync(&mut [&mut first], &mut [&mut d]);
    let number = first.number();
    drop(first);
    let mut last = None;
    for i in 0..40u8 {
        let mut b = w.browser(&Notes::default());
        let what = send(&mut b, &w.line, &[b'0' + i]);
        b.change(&[add(id(i + 1), None, &format!("{i}.txt"), what)]).unwrap();
        w.sync(&mut [&mut b], &mut [&mut d]);
        assert!(b.status().safe && d.status.safe, "{i}: {:?} {:?}", b.status(), d.status);
        assert_ne!(b.number(), d.computer());
        assert_eq!(names(&w.dir.join("Laptop")).len(), i as usize + 2);
        last = Some(b);
        w.wait(86_400);
    }
    // The first one was away all the time. It was even used without a connection.
    let mut last = last.unwrap();
    w.cut(true);
    let mut first = w.browser(&notes);
    assert_eq!(first.number(), number);
    first.change(&[put(id(200), None, "still here.txt")]).unwrap();
    w.cut(false);
    w.sync(&mut [&mut first, &mut last], &mut [&mut d]);
    assert_ne!(first.number(), number);
    assert!(first.show().iter().find(|s| s.id == id(200)).unwrap().life.iter().all(|m| m.by == first.me()));
    w.sync(&mut [&mut first, &mut last], &mut [&mut d]);
    assert!(first.status().safe && last.status().safe && d.status.safe, "{:?} {:?}", first.status(), d.status);
    assert_eq!(names(&w.dir.join("Laptop")).len(), 41);
    assert!(names(&w.dir.join("Laptop")).contains(&"still here.txt".to_string()));
    let new = w.browser(&Notes::default());
    assert_eq!(new.show(), first.show());
    assert_eq!(last.show(), first.show());

    // What a computer did stays with its name, also when another one has its number.
    let mut phone = Web::open(Box::new(Notes::default()), vec![[1; 32], [2; 32]], 0, w.outside(), "Phone").unwrap();
    w.wait(20 * 86_400);
    w.sync(&mut [&mut phone], &mut [&mut d]);
    phone.change(&[put(id(1), None, "from the phone.txt")]).unwrap();
    w.sync(&mut [&mut phone], &mut [&mut d]);
    let by = |file: Id, n: usize| {
        let by = phone.show().into_iter().find(|s| s.id == file).unwrap().life[n].by;
        phone.computers().into_iter().find(|c| c.id == by).unwrap().name
    };
    assert_eq!((by(id(1), 0).as_str(), by(id(1), 1).as_str()), ("Browser", "Phone"));
    assert_eq!(phone.computers().into_iter().find(|c| c.id == phone.me()).unwrap().name, "Phone");
    drop(phone);

    // If all of them are in use there is no number, and the next one can only look.
    let mut many: Vec<Web> = Vec::new();
    loop {
        let mut b = w.browser(&Notes::default());
        if b.change(&[put(id(1), None, "x.txt")]).is_err() {
            break;
        }
        many.push(b);
        w.sync(&mut many.iter_mut().collect::<Vec<_>>(), &mut [&mut d]);
        assert!(many.len() < 8);
    }
    assert!(!many.is_empty());
}

/// The laptop is stolen, and whoever has it deletes and changes things. A browser locks it out and puts everything
/// back to how it was before.
#[test]
fn a_stolen_computer_is_locked_out() {
    let w = World::new();
    let roots = [[1; 32], [2; 32]];
    let (mine, other) = (Notes::default(), Notes::default());
    let (mut a, mut b, mut d) = (w.browser(&mine), w.browser(&other), w.folder("Laptop"));
    let dir = w.dir.join("Laptop");
    let one = send(&mut a, &w.line, b"one");
    a.change(&[add(id(1), None, "House", New::Folder), add(id(2), Some(id(1)), "plan.txt", one)]).unwrap();
    std::fs::write(dir.join("from the laptop.txt"), "hello").unwrap();
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    let two = send(&mut b, &w.line, b"two");
    b.change(&[add(id(3), None, "b.txt", two)]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    let before = a.state().layout();
    w.wait(100);
    let when = *w.line.host.time.lock().unwrap();
    w.wait(100);

    std::fs::remove_dir_all(dir.join("House")).unwrap();
    std::fs::write(dir.join("from the laptop.txt"), "ha ha").unwrap();
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    assert_ne!(a.state().layout(), before);
    // A browser that was only looking until now can do it as well.
    let mut c = w.browser(&Notes::default());
    for (i, wrong) in [vec![[1; 32]], vec![[3; 32], [2; 32]]].iter().enumerate() {
        assert!(c.next_key(wrong, None).is_err(), "{i}");
    }
    a.next_key(&roots, None).unwrap();
    // Without a connection it can only go back a little, and never halfway.
    let ruined = a.state().layout();
    *w.line.cut.lock().unwrap() = true;
    let r = a.go_back(when);
    *w.line.cut.lock().unwrap() = false;
    assert!(r.is_ok() || a.state().layout() == ruined);
    let n = r.unwrap_or_else(|_| a.go_back(when).unwrap());
    assert_eq!((n, a.generation()), (3, 1));
    let same = |x: &Web, y: &BTreeMap<Vec<u8>, suite_core::model::Want>| {
        let all = x.state().layout();
        all.len() == y.len() && all.iter().all(|(p, w)| y.get(p).is_some_and(|v| v.content.same(&w.content)))
    };
    assert!(same(&a, &before));

    // The thief goes on, and nobody who has moved hears of it. The others are told that they have to move.
    std::fs::write(dir.join("more.txt"), "more").unwrap();
    w.run(&mut [&mut a, &mut b, &mut c], &mut [&mut d]);
    assert!(a.status().safe && !b.status().safe && b.state().over && c.state().over);
    assert!(same(&a, &before));
    // What is written now stays here until there is a key that the thief doesn't have.
    let secret = send(&mut b, &w.line, b"secret");
    b.change(&[add(id(4), None, "secret.txt", secret)]).unwrap();
    w.run(&mut [&mut b], &mut [&mut d]);
    b = {
        drop(b);
        w.browser(&other)
    };
    w.run(&mut [&mut b], &mut [&mut d]);
    b.next_key(&roots, None).unwrap();
    c.next_key(&roots, None).unwrap();
    w.run(&mut [], &mut [&mut d]);
    w.sync(&mut [&mut a, &mut b, &mut c], &mut []);
    assert!(a.state().files.contains_key(&id(4)) && !d.state.files.contains_key(&id(4)));
    a.change(&[become_(id(4), New::Deleted)]).unwrap();
    w.sync(&mut [&mut a, &mut b, &mut c], &mut []);
    assert!(a.status().safe && b.status().safe, "{:?} {:?}", a.status(), b.status());
    for x in [&a, &b, &c] {
        assert!(same(x, &before) && !x.state().over);
    }
    let behind: Vec<String> = a.computers().into_iter().filter(|c| c.behind).map(|c| c.name).collect();
    assert_eq!(behind, ["Laptop"]);
    let by = a.show().into_iter().find(|s| s.id == id(2)).unwrap().life[0].by;
    assert_eq!(by, a.me(), "it is still the one that made this");

    // It goes on from its notes, and from nothing.
    drop((a, b));
    let (mut a, mut b) = (w.browser(&mine), w.browser(&Notes::default()));
    assert_eq!((a.generation(), b.generation()), (1, 1));
    assert!(same(&a, &before) && same(&b, &before));
    b.change(&[put(id(2), None, "plan.txt")]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut []);
    assert_eq!(a.show(), b.show());
}

/// After a month, the host has the pieces of everything that anybody can still get at, and no others.
fn pieces_are_right(w: &World, web: &Web) {
    let (state, mut wanted, mut others) = (web.state(), BTreeSet::new(), BTreeSet::new());
    let seen: BTreeSet<Id> = web.show().iter().flat_map(|s| s.life.iter().map(|m| m.version)).collect();
    for f in state.files.values() {
        for v in f.versions.values() {
            let Content::File(data) = &v.content else { continue };
            let gone = f.removed(v.id).is_some();
            assert!(!gone || !seen.contains(&v.id), "it was removed and still shows");
            for hash in &data.parts {
                let name = file_proof(&[[1; 32], [2; 32]], data.sealed, hash).unwrap().name();
                if gone { &mut others } else { &mut wanted }.insert(name);
            }
        }
    }
    let there = w.line.host.pieces.lock().unwrap();
    assert!(wanted.iter().all(|n| there.contains_key(n)), "something that is still wanted is gone");
    assert!(others.difference(&wanted).all(|n| !there.contains_key(n)), "something that was removed is still there");
}

fn month(w: &World, webs: &mut [&mut Web], drives: &mut [&mut Drive]) {
    for _ in 0..16 {
        w.wait(2 * 86_400);
        w.sync(webs, drives);
    }
}

#[test]
fn removed_for_good() {
    let w = World::new();
    let notes = Notes::default();
    let (mut a, mut b, mut d) = (w.browser(&notes), w.browser(&Notes::default()), w.folder("Laptop"));
    let texts = [b"one".as_slice(), b"two", b"three", b"four"];
    let [one, two, three, four] = texts.map(|t| send(&mut a, &w.line, t));
    let count = |w: &World| w.line.host.pieces.lock().unwrap().values().filter(|p| p.len() < 70_000).count();
    a.change(&[add(id(1), None, "a.txt", one), add(id(2), None, "b.txt", three), add(id(3), None, "c.txt", four)])
        .unwrap();
    let head = |x: &Web, n: u8| x.show().iter().find(|s| s.id == id(n)).unwrap().head;
    let first = head(&a, 1);
    w.wait(5);
    a.change(&[Change { base: Some(first), ..become_(id(1), two) }]).unwrap();
    a.change(&[become_(id(2), New::Deleted), become_(id(3), New::Deleted)]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    let before = count(&w);

    // Somebody who has no connection brings back a file that is removed meanwhile.
    let back = Change { base: None, ..add(id(3), None, "c.txt", New::Like(id(3), head(&b, 3))) };
    let version = b.state().files[&id(3)].versions.values().find(|v| v.content != Content::Deleted).unwrap().id;
    b.change(&[Change { content: Some(New::Like(id(3), version)), ..back }]).unwrap();
    assert_eq!(a.remove(&[id(1), id(2), id(3)], true).unwrap(), 3);
    assert_eq!(a.show().iter().map(|s| (s.id, s.life.len())).collect::<Vec<_>>(), [(id(1), 1)]);
    w.sync(&mut [&mut a], &mut []);
    assert_eq!(w.line.host.leaving.lock().unwrap().len(), 3);
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    assert_eq!(w.line.host.leaving.lock().unwrap().len(), 2);
    assert_eq!(b.show().len(), 2);

    // It can be taken back for a while.
    assert_eq!(b.remove(&[id(1)], false).unwrap(), 1);
    w.sync(&mut [&mut a, &mut b], &mut [&mut d]);
    assert_eq!((w.line.host.leaving.lock().unwrap().len(), a.show()[0].life.len()), (1, 2));
    b.remove(&[id(1)], true).unwrap();
    month(&w, &mut [&mut a, &mut b], &mut [&mut d]);
    pieces_are_right(&w, &a);
    assert!(count(&w) < before + 60, "{before} {}", count(&w));
    assert!(d.restore(id(2), version).is_err());
    assert_eq!(names(&w.dir.join("Laptop")), ["a.txt", "c.txt"]);
    // Whoever comes from the words doesn't see it either.
    let c = w.browser(&Notes::default());
    assert_eq!(c.show(), a.show());
    drop(a);
    assert_eq!(w.browser(&notes).show(), c.show());
}

/// Somebody types, and the program saves every now and then.
fn types(w: &World, a: &mut Web, file: Id, saves: usize, every: u64) {
    for _ in 0..saves {
        w.wait(every);
        a.round().unwrap();
        while a.beat().unwrap() {}
        let (n, head) = (w.count.get() + 1, a.show().iter().find(|s| s.id == file).unwrap().head);
        w.count.set(n);
        let c = send_for(a, &w.line, format!("text {n}").as_bytes(), true);
        a.change(&[Change { base: Some(head), goes_on: true, ..become_(file, c) }]).unwrap();
    }
}

fn versions(a: &Web, file: Id) -> usize {
    a.show().iter().find(|s| s.id == file).map_or(0, |s| s.life.len())
}

/// The name of the only piece that a version has.
fn piece(a: &Web, file: Id, version: Id) -> Name {
    let Content::File(f) = &a.state().files[&file].versions[&version].content else { panic!("not a file") };
    file_proof(&[[1; 32], [2; 32]], f.sealed, &f.parts[0]).unwrap().name()
}

const DAY: u64 = 86_400;

#[test]
fn writing_leaves_few_versions() {
    let w = World::new();
    let mut a = w.browser(&Notes::default());
    let blank = send_for(&mut a, &w.line, b"blank", true);
    a.change(&[add(id(1), None, "a.aldoc", blank)]).unwrap();
    // Fifty minutes, a break, a few more, another break, and then three hours.
    types(&w, &mut a, id(1), 100, 30);
    w.wait(700);
    types(&w, &mut a, id(1), 5, 30);
    w.wait(700);
    types(&w, &mut a, id(1), 36, 300);
    assert_eq!(versions(&a, id(1)), 142);
    let head = |a: &Web| a.show()[0].head;
    let last = piece(&a, id(1), head(&a));
    a.round().unwrap();
    assert_eq!(w.line.have(&[last]).unwrap(), [Have::Soon]);
    w.wait(700);
    w.sync(&mut [&mut a], &mut []);
    assert_eq!(w.line.have(&[last]).unwrap(), [Have::Yes], "the last one of a stretch stays");
    assert_eq!(versions(&a, id(1)), 142, "nothing goes on the same day");
    w.wait(DAY + 3600);
    w.sync(&mut [&mut a], &mut []);
    // One for each of the first two times, and one for each hour of the third.
    assert_eq!(versions(&a, id(1)), 5);
    let read = |a: &Web| -> Vec<u64> { a.show()[0].life.windows(2).map(|m| (m[1].at - m[0].at) / 60_000).collect() };
    assert!(read(&a)[2..].iter().all(|m| *m == 60 || *m == 55), "{:?}", read(&a));
    w.wait(DAY + 3600);
    w.sync(&mut [&mut a], &mut []);
    pieces_are_right(&w, &a);
    // After a month there is only the last one, and that one stays for good.
    w.wait(30 * DAY);
    w.sync(&mut [&mut a], &mut []);
    assert_eq!(versions(&a, id(1)), 1);
    w.wait(400 * DAY);
    w.sync(&mut [&mut a], &mut []);
    pieces_are_right(&w, &a);
    assert!(w.line.have(&[last]).unwrap() == [Have::Yes] && versions(&a, id(1)) == 1);
}

#[test]
fn old_versions_stay_as_long_as_somebody_wants() {
    for (days, after_a_month, after_a_year) in [(None, 1, 1), (Some(365), 2, 1), (Some(0), 22, 22), (Some(1), 1, 1)] {
        let w = World::new();
        let (mut a, mut b) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
        let blank = send(&mut a, &w.line, b"blank");
        a.change(&[add(id(1), None, "a.aldoc", blank)]).unwrap();
        types(&w, &mut a, id(1), 10, 30);
        w.wait(DAY / 2);
        types(&w, &mut a, id(1), 11, 30);
        let other = send(&mut a, &w.line, b"other");
        a.change(&[add(id(2), None, "b.txt", other)]).unwrap();
        a.change(&[become_(id(2), New::Deleted)]).unwrap();
        // The other computer sets it, and both go by it.
        w.sync(&mut [&mut a, &mut b], &mut []);
        days.into_iter().for_each(|d| b.keep_for(d).unwrap());
        w.sync(&mut [&mut a, &mut b], &mut []);
        assert_eq!(a.state().keeps(), days.map_or(30, |d| if d == 1 { 30 } else { d }));
        let brief = w.line.host.soon.lock().unwrap().len();
        assert!(if days == Some(0) { brief == 0 } else { brief > 0 }, "the host was told at once: {brief}");
        w.wait(29 * DAY);
        w.sync(&mut [&mut a, &mut b], &mut []);
        assert_eq!(versions(&a, id(2)), 2, "a deleted file is still there");
        w.wait(2 * DAY);
        w.sync(&mut [&mut a, &mut b], &mut []);
        assert_eq!(versions(&a, id(1)), after_a_month, "{days:?}");
        assert_eq!(versions(&a, id(2)) == 0, after_a_month == 1);
        w.wait(400 * DAY);
        w.sync(&mut [&mut a, &mut b], &mut []);
        assert_eq!(versions(&a, id(1)), after_a_year, "{days:?}");
        assert_eq!(a.show(), b.show());
        w.wait(31 * DAY);
        w.sync(&mut [&mut a, &mut b], &mut []);
        pieces_are_right(&w, &a);
    }
}

/// Its edits can only be put together with the others if the version it knew is still there.
#[test]
fn what_a_computer_saw_last_waits_for_it() {
    for (days, there) in [(3, true), (12, false)] {
        let w = World::new();
        let (mut a, mut b) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
        let blank = send(&mut a, &w.line, b"blank");
        a.change(&[add(id(1), None, "a.aldoc", blank)]).unwrap();
        types(&w, &mut a, id(1), 10, 30);
        w.sync(&mut [&mut a, &mut b], &mut []);
        types(&w, &mut b, id(1), 1, 30);
        w.sync(&mut [&mut a, &mut b], &mut []);
        let knew = b.show()[0].head;
        assert_eq!(a.show()[0].head, knew);
        // It goes on without a connection, and is off then.
        w.cut(true);
        let _ = b.round();
        w.cut(false);
        let c = send(&mut b, &w.line, b"mine");
        b.change(&[Change { base: Some(knew), goes_on: true, ..become_(id(1), c) }]).unwrap();
        types(&w, &mut a, id(1), 10, 30);
        for _ in 0..days {
            w.wait(DAY);
            w.sync(&mut [&mut a], &mut []);
        }
        w.sync(&mut [&mut a, &mut b], &mut []);
        let shown = a.show().into_iter().find(|s| s.clash.is_some()).expect("both are there");
        assert_eq!(shown.base, Some(knew));
        assert_eq!(w.line.get_piece(piece(&a, id(1), knew)).unwrap().is_some(), there, "after {days} days");
    }
}

/// A version from the middle of writing can be put back while it is there, and then it stays.
#[test]
fn one_from_the_middle_is_put_back() {
    let w = World::new();
    let (mut a, mut t) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
    let blank = send(&mut a, &w.line, b"blank");
    a.change(&[add(id(1), None, "a.aldoc", blank)]).unwrap();
    types(&w, &mut a, id(1), 20, 30);
    w.sync(&mut [&mut a, &mut t], &mut []);
    let life: Vec<Id> = a.show()[0].life.iter().map(|m| m.version).collect();
    let (one, two) = (life[5], life[9]);
    let name = piece(&a, id(1), one);
    a.change(&[become_(id(1), New::Like(id(1), one))]).unwrap();
    assert_eq!(w.line.have(&[name]).unwrap(), [Have::Yes], "at once, as this computer may be off a moment later");
    w.sync(&mut [&mut a, &mut t], &mut []);
    // Whoever stole a computer can ask for it to go, and that takes as long as for everything else.
    let Content::File(f) = &t.state().files[&id(1)].versions[&one].content else { panic!() };
    let proof = file_proof(&[[1; 32]], f.sealed, &f.parts[0]).unwrap();
    w.line.leave(&[proof], true).unwrap();
    w.wait(20 * DAY);
    w.line.now().unwrap();
    assert_eq!(w.line.have(&[name]).unwrap(), [Have::Leaving]);
    w.sync(&mut [&mut a], &mut []);
    assert_eq!(w.line.have(&[name]).unwrap(), [Have::Yes]);
    // The other one is gone by now, and nobody gets an empty file for it.
    w.wait(2 * DAY);
    w.sync(&mut [&mut a], &mut []);
    let before = a.show();
    assert!(a.change(&[become_(id(1), New::Like(id(1), two))]).is_err());
    assert_eq!(a.show(), before);
}

/// A thief can ask the host to delete everything. All of it is taken back in time, again and again.
#[test]
fn a_thief_removes_everything() {
    let w = World::new();
    let (mut a, mut t) = (w.browser(&Notes::default()), w.browser(&Notes::default()));
    let one = send(&mut a, &w.line, b"one");
    a.change(&[add(id(1), None, "a.txt", one)]).unwrap();
    let two = send(&mut a, &w.line, b"two");
    a.change(&[add(id(2), None, "b.txt", two)]).unwrap();
    w.sync(&mut [&mut a, &mut t], &mut []);
    let when = *w.line.host.time.lock().unwrap();
    w.wait(100);
    t.change(&[become_(id(1), New::Deleted), become_(id(2), New::Deleted)]).unwrap();
    assert_eq!(t.remove(&[id(1), id(2)], true).unwrap(), 2);
    w.sync(&mut [&mut a, &mut t], &mut []);
    assert!(a.show().is_empty());
    w.wait(20 * 86_400);
    a.next_key(&[[1; 32], [2; 32]], None).unwrap();
    a.go_back(when).unwrap();
    w.sync(&mut [&mut a], &mut []);
    assert_eq!((a.show().len(), w.line.host.leaving.lock().unwrap().len()), (2, 0));
    for _ in 0..20 {
        // The thief still has the old key, and every name.
        let state = a.state().clone();
        for v in state.files.values().flat_map(|f| f.versions.values()) {
            if let Content::File(f) = &v.content {
                let all: Vec<Proof> = f.parts.iter().map(|h| file_proof(&[[1; 32]], f.sealed, h).unwrap()).collect();
                w.line.leave(&all, true).unwrap();
            }
        }
        w.wait(5 * 86_400);
        w.sync(&mut [&mut a], &mut []);
    }
    pieces_are_right(&w, &a);
    assert_eq!(a.show().len(), 2);
}

/// Only the newest key is given, as an app that has replaced it a few times doesn't have the others any more. They are
/// found at the host, and with them the files from before.
#[test]
fn only_the_newest_key() {
    let w = World::new();
    let all = [[1; 32], [2; 32], [3; 32]];
    let start = |roots: &[[u8; 32]], first| {
        Web::open(Box::new(Notes::default()), roots.to_vec(), first, w.outside(), "Browser").unwrap()
    };
    let mut a = start(&all, 0);
    let one = send(&mut a, &w.line, b"one");
    a.change(&[add(id(1), None, "a.txt", one)]).unwrap();
    w.sync(&mut [&mut a], &mut []);
    a.next_key(&all[..2], None).unwrap();
    let two = send(&mut a, &w.line, b"two");
    a.change(&[add(id(2), None, "b.txt", two)]).unwrap();
    a.next_key(&all, None).unwrap();
    w.sync(&mut [&mut a], &mut []);
    let mut b = start(&all[2..], 0);
    assert_eq!((b.generation(), b.show()), (2, a.show()));
    assert_eq!(b.show().len(), 2);
    for s in b.show() {
        let (seal, f) = b.pieces(s.id, s.life[0].version).unwrap();
        assert_eq!(f.sealed.0, which(&all[usize::from(s.id == id(2))]));
        assert!(w.line.host.get_piece(suite_core::crypto::piece_name(&seal, &f.parts[0])).unwrap().is_some());
    }
    // It also goes on from there, if it is given what comes after the key it has.
    assert!(b.next_key(&[all[1], [4; 32]], None).is_err() && b.next_key(&all, None).is_err());
    b.next_key(&[all[2], [4; 32]], None).unwrap();
    w.sync(&mut [&mut b], &mut []);
    assert_eq!(start(&[[4; 32]], 0).show(), b.show());
    // One that has been off since the first key and hears only of the last gets those in between as well.
    a.next_key(&[all[2], [4; 32]], None).unwrap();
    // A key nobody has used says so, and nothing is looked for under those that aren't known.
    assert_eq!(in_use(&w.line.host, &[all[2], [5; 32]]).unwrap(), [true, false]);
    assert!(start(&[[5; 32]], 0).show().is_empty());
}

/// Somebody adds a seed. The key is another one after that, under the same number, and the app gives both.
/// A computer that was off meanwhile misses two of them.
#[test]
fn keys_that_came_and_went() {
    let w = World::new();
    let k = |n: u8| [n; 32];
    let open = |keep: &Notes, roots: &[[u8; 32]], first| {
        Web::open(Box::new(keep.clone()), roots.to_vec(), first, w.outside(), "Browser").unwrap()
    };
    let (mine, theirs) = (Notes::default(), Notes::default());
    let (mut a, mut b) = (open(&mine, &[k(1)], 0), open(&theirs, &[k(1)], 0));
    let one = send(&mut a, &w.line, b"one");
    a.change(&[add(id(1), None, "a.txt", one)]).unwrap();
    w.sync(&mut [&mut a, &mut b], &mut []);
    let late = send(&mut b, &w.line, b"late");
    b.change(&[add(id(9), None, "late.txt", late)]).unwrap();
    for (n, text) in [(2, b"two"), (3, b"six")] {
        a.next_key(&[k(n - 1), k(n)], None).unwrap();
        let c = send(&mut a, &w.line, text);
        a.change(&[add(id(n), None, &format!("{n}.txt"), c)]).unwrap();
        w.sync(&mut [&mut a], &mut []);
    }
    // The other one gets the newest and two that nobody used. It goes to the one that is in use.
    b.next_key(&[k(1), k(7), k(3), k(8)], None).unwrap();
    assert_eq!(b.roots().last(), Some(&k(3)));
    w.sync(&mut [&mut a, &mut b], &mut []);
    assert_eq!((a.show().len(), a.show() == b.show()), (4, true));
    for s in b.show() {
        let (seal, f) = b.pieces(s.id, s.life[0].version).unwrap();
        assert!(w.line.host.get_piece(suite_core::crypto::piece_name(&seal, &f.parts[0])).unwrap().is_some());
    }
    // The notes don't have a key in them, and need the one in use.
    let kept = mine.load("key").unwrap();
    assert!((1..9).all(|n| !kept.windows(32).any(|w| w == k(n))));
    drop((a, b));
    let again = |keep: &Notes, roots: &[[u8; 32]]| {
        Web::open(Box::new(keep.clone()), roots.to_vec(), 0, w.outside(), "Browser").map(|w| w.show())
    };
    assert!(again(&mine, &[k(1), k(2)]).is_err() && again(&mine, &[]).is_err());
    let all = again(&mine, &[k(3)]).unwrap();
    assert_eq!((all.len(), &again(&theirs, &[k(1), k(3)]).unwrap()), (4, &all));
}

/// The connection goes after each possible number of requests while the key changes, and the browser is closed right then.
/// It opens again with either key, or says which one it needs, and gets there in the end with nothing lost.
#[test]
fn a_change_of_key_stopped_anywhere() {
    let (old, new) = ([1; 32], [2; 32]);
    let mut whole = 0;
    for stop in 0.. {
        let w = World::new();
        let open = |keep: &Notes, roots: &[[u8; 32]]| {
            Web::open(Box::new(keep.clone()), roots.to_vec(), 0, w.outside(), "Browser")
        };
        let (mine, theirs) = (Notes::default(), Notes::default());
        let (mut a, mut b) = (open(&mine, &[old]).unwrap(), open(&theirs, &[old]).unwrap());
        let one = send(&mut a, &w.line, b"one");
        a.change(&[add(id(1), None, "a.txt", one)]).unwrap();
        w.sync(&mut [&mut a, &mut b], &mut []);
        // Something nobody has heard of yet, on both.
        let two = send(&mut a, &w.line, b"two");
        a.change(&[add(id(2), None, "b.txt", two)]).unwrap();
        let six = send(&mut b, &w.line, b"six");
        b.change(&[add(id(3), None, "c.txt", six)]).unwrap();
        *w.line.left.lock().unwrap() = Some(stop);
        let done = a.next_key(&[old, new], None).is_ok();
        drop(a);
        *w.line.left.lock().unwrap() = None;
        let note = mine.load("key").unwrap();
        assert!([old, new].iter().all(|k| !note.windows(32).any(|w| w == k)), "{stop}");
        // One of the two is always enough to open it, and the old one is as long as it didn't work.
        let with_old = open(&mine, &[old]);
        assert!(!done || with_old.is_err(), "{stop}");
        let mut a = with_old.or_else(|_| open(&mine, &[new])).unwrap();
        if a.roots().last() == Some(&old) {
            a.next_key(&[old, new], None).unwrap();
        }
        // The one that was off follows.
        b.next_key(&[old, new], None).unwrap();
        w.sync(&mut [&mut a, &mut b], &mut []);
        assert_eq!((a.show().len(), a.show() == b.show()), (3, true), "{stop}");
        assert_eq!(open(&Notes::default(), &[new]).unwrap().show(), a.show(), "{stop}");
        drop(a);
        assert_eq!(open(&mine, &[new]).unwrap().show().len(), 3, "{stop}");
        whole = stop;
        if done {
            break;
        }
    }
    assert!(whole > 5, "{whole}");
}

/// Somebody replaced their key a few times before they first used it for this. The keys from before may be known to
/// others, so nothing goes under them.
#[test]
fn begins_with_a_later_key() {
    let w = World::new();
    let roots = vec![[1; 32], [2; 32], [3; 32]];
    let open = |keep: &Notes| Web::open(Box::new(keep.clone()), roots.clone(), 2, w.outside(), "Browser").unwrap();
    let notes = Notes::default();
    let mut a = open(&notes);
    assert_eq!(a.generation(), 2);
    let one = send(&mut a, &w.line, b"one");
    a.change(&[add(id(1), None, "a.txt", one)]).unwrap();
    w.sync(&mut [&mut a], &mut []);
    let b = open(&Notes::default());
    assert_eq!((b.generation(), b.show()), (2, a.show()));
    assert_eq!(b.show().len(), 1);
    // Somebody with the older keys only sees nothing of it.
    let old = Web::open(Box::new(Notes::default()), roots[..2].to_vec(), 1, w.outside(), "Old").unwrap();
    assert!(old.show().is_empty());
    drop(a);
    assert_eq!(open(&notes).show(), b.show());
}

/// Many new files don't wait for one block after the other, and the host can't tell from the blocks how many
/// files the pieces were.
#[test]
fn a_block_for_each_piece() {
    let blocks = |names: &[&str], renamed: usize| {
        let w = World::new();
        let mut b = w.browser(&Notes::default());
        let count = || w.line.host.lanes.lock().unwrap().values().map(|l| l.blocks.len()).sum::<usize>();
        b.round().unwrap();
        let made: Vec<Change> = names
            .iter()
            .enumerate()
            .map(|(i, n)| add(id(i as u8 + 1), None, n, send(&mut b, &w.line, &[i as u8])))
            .collect();
        b.change(&made).unwrap();
        b.stored(40);
        let before = count();
        for i in 0..renamed {
            b.change(&[put(id(1), None, &format!("{i}"))]).unwrap();
        }
        let mut beats = 1;
        while b.beat().unwrap() {
            b.round().unwrap();
            beats += 1;
        }
        (beats, count() - before)
    };
    assert_eq!(blocks(&["a"], 0), (3, 43));
    assert_eq!(blocks(&["a", "b", "c", "a long name for a file that takes more room"], 30), (3, 43));
}

#[test]
fn what_makes_no_sense_changes_nothing() {
    let w = World::new();
    let mut b = w.browser(&Notes::default());
    b.change(&[add(id(1), None, "A", New::Folder), add(id(2), Some(id(1)), "B", New::Folder)]).unwrap();
    let before = b.state().layout();
    assert!(b.change(&[put(id(1), Some(id(2)), "A")]).is_err(), "a folder in itself");
    assert!(b.change(&[put(id(1), Some(id(1)), "A")]).is_err());
    assert!(b.change(&[put(id(9), None, "x")]).is_ok(), "a name for something that never came");
    for name in ["", ".", "..", "a//b", ".allodial-drive"] {
        assert!(b.change(&[put(id(2), None, name)]).is_err(), "{name}");
    }
    assert!(b.change(&[put(id(2), Some(id(77)), "B")]).is_err(), "a folder nobody knows");
    assert!(b.change(&[become_(id(2), New::Like(id(2), id(50)))]).is_err());
    assert_eq!(b.state().layout(), before);
    w.sync(&mut [&mut b], &mut []);
}

/// Two browsers and a folder do all kinds of things at the same time, and then have to agree.
#[test]
fn many_things_at_once() {
    let (from, runs) = (var("WEB_FROM", 1), var("WEB_RUNS", 12));
    for seed in from..from + runs {
        println!("seed {seed}");
        SALT.with(|s| *s.borrow_mut() = seed << 8); // so that a seed does the same again when it runs alone
        let w = World::new();
        let mut n = seed << 32;
        let mut roll = move |m: usize| {
            n += 1;
            u64::from_be_bytes(sha256(&n.to_be_bytes())[..8].try_into().unwrap()) as usize % m
        };
        let notes = [Notes::default(), Notes::default()];
        let mut webs = [w.browser(&notes[0]), w.browser(&notes[1])];
        let mut d = w.folder("Laptop");
        let dir = w.dir.join("Laptop");
        let mut next = 0u32;
        for _ in 0..60 {
            w.wait(roll(3) as u64);
            let k = roll(2);
            if roll(12) == 0 {
                webs[k] = w.browser(&notes[k]);
            }
            let b = &mut webs[k];
            let all: BTreeMap<Id, Shown> = b.show().into_iter().map(|s| (s.id, s)).collect();
            let some: Vec<&Shown> = all.values().collect();
            let live: Vec<&Shown> = some.iter().copied().filter(|s| path_of(&all, s.id).is_some()).collect();
            let folders: Vec<Id> = live.iter().filter(|s| s.is_folder).map(|s| s.id).collect();
            let folder = Some(roll(folders.len() + 1)).filter(|i| *i < folders.len()).map(|i| folders[i]);
            next += 1;
            let new = sha256(&(seed << 32 | u64::from(next)).to_be_bytes())[..16].try_into().unwrap();
            let name = format!("n{}", roll(6));
            let text = format!("text {}", roll(4));
            let one = |list: &[&Shown], n: usize| (!list.is_empty()).then(|| list[n % list.len()].clone());
            match roll(12) {
                11 => {
                    if let Some(s) = one(&some, roll(99)) {
                        b.remove(&[s.id], roll(5) > 0).unwrap();
                    }
                }
                0 => drop(b.change(&[add(new, folder, &name, New::Folder)]).unwrap()),
                1 | 2 => {
                    let c = send(b, &w.line, text.as_bytes());
                    b.change(&[add(new, folder, &name, c)]).unwrap();
                }
                3 => {
                    if let Some(s) = one(&live, roll(99)).filter(|s| !s.is_folder) {
                        let goes_on = roll(2) == 0;
                        let c = send_for(b, &w.line, text.as_bytes(), goes_on);
                        b.change(&[Change { base: Some(s.head), goes_on, ..become_(s.id, c) }]).unwrap();
                    }
                }
                4 | 5 => {
                    if let Some(s) = one(&live, roll(99)) {
                        let _ = b.change(&[put(s.id, folder, &name)]); // into itself is refused
                    }
                }
                6 => {
                    if let Some(s) = one(&live, roll(99)) {
                        b.change(&[become_(s.id, New::Deleted)]).unwrap();
                    }
                }
                7 => {
                    if let Some(s) = one(&some, roll(99)) {
                        let m = &s.life[roll(s.life.len())];
                        b.change(&[add(s.id, folder.filter(|f| *f != s.id), &name, New::Like(s.id, m.version))]).ok();
                    }
                }
                8 => {
                    let p = dir.join(&name);
                    if !p.is_dir() {
                        std::fs::write(p, &text).unwrap();
                    }
                }
                9 => {
                    let p = dir.join(&name);
                    let _ = if p.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) };
                }
                _ => drop(std::fs::rename(dir.join(&name), dir.join(format!("n{}", roll(6))))),
            }
            if roll(3) == 0 {
                webs[k].round().unwrap();
                let _ = webs[k].beat();
            }
            if roll(4) == 0 {
                d.round().unwrap();
                let _ = d.beat();
            }
        }
        let [a, b] = &mut webs;
        w.sync(&mut [a, b], &mut [&mut d]);
        let want: Vec<String> =
            a.state().layout().into_keys().map(|p| String::from_utf8_lossy(&p).into_owned()).collect();
        assert_eq!(names(&dir), want);
        assert_eq!(a.show(), b.show());
        if seed % 4 == 0 {
            // The old versions go after 30 days, and the host waits 30 more.
            for _ in 0..3 {
                month(&w, &mut [a, b], &mut [&mut d]);
            }
            pieces_are_right(&w, a);
        }
    }
}

fn var(name: &str, otherwise: u64) -> u64 {
    std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(otherwise)
}
