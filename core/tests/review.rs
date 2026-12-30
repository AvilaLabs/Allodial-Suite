//! Proofs from an independent review. Each test says what should be so. The ones that fail are faults.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{seal_salted, sha256, th, Key, Lane, Proof, BLOCK};
use suite_core::drive::{Drive, Outside};
use suite_core::host::{Blocks, By, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::keys::from_words;
use suite_core::{Fail, Result};

const DAY: u64 = 86_400;
/// The mark beside an old key that says a later one is in use.
const OVER: u8 = 255;

struct Place(PathBuf);

impl Place {
    fn new(name: &str) -> Place {
        let p = Path::new("/dev/shm").join(format!("allodial-review-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        Place(p)
    }
    fn dir(&self, n: &str) -> PathBuf {
        let p = self.0.join(n);
        fs::create_dir_all(&p).unwrap();
        p
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn host() -> Arc<MemoryHost> {
    let h = MemoryHost::default();
    *h.time.lock().unwrap() = 1_800_000_000;
    Arc::new(h)
}

fn with(h: &Arc<MemoryHost>, through: Arc<dyn Host>, salt: u64) -> Outside {
    let (time, mut n) = (h.clone(), salt << 32);
    Outside {
        numbers: 64,
        host: through,
        random: Box::new(move |b| {
            for c in b.chunks_mut(8) {
                n += 1;
                c.copy_from_slice(&sha256(&n.to_be_bytes())[..c.len()]);
            }
        }),
        clock: Box::new(move || *time.time.lock().unwrap()),
    }
}

fn outside(h: &Arc<MemoryHost>, salt: u64) -> Outside {
    with(h, h.clone(), salt)
}

fn keys(generations: u8) -> Vec<[u8; 32]> {
    (0..generations).map(|g| [g + 1; 32]).collect()
}

fn add(h: &Arc<MemoryHost>, dir: &Path, salt: u64) -> Drive {
    Drive::create(dir, keys(8), outside(h, salt)).unwrap().0
}

fn sync(h: &Arc<MemoryHost>, all: &mut [&mut Drive]) {
    for _ in 0..12 {
        for d in all.iter_mut() {
            d.round().unwrap();
            d.tick().unwrap();
            *h.time.lock().unwrap() += 10;
        }
    }
}

fn pass(h: &Arc<MemoryHost>, seconds: u64) {
    *h.time.lock().unwrap() += seconds;
}

fn show(dir: &Path) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let mut todo = vec![dir.to_path_buf()];
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(d).unwrap() {
            let p = e.unwrap().path();
            let name = p.strip_prefix(dir).unwrap().to_str().unwrap().to_string();
            if name == ".allodial-drive" {
            } else if p.is_dir() {
                todo.push(p);
            } else {
                out.insert(name, String::from_utf8_lossy(&fs::read(p).unwrap()).into_owned());
            }
        }
    }
    out
}

fn files(dir: &Path, n: usize) {
    for i in 0..n {
        fs::write(dir.join(format!("file{i:02}")), format!("content {i}")).unwrap();
    }
}

type Before = Box<dyn FnMut(&str, &Name) -> Option<Fail> + Send>;

/// Something happens just before a request arrives at the host, or the request fails.
struct Hook {
    real: Arc<MemoryHost>,
    before: Mutex<Before>,
}

impl Hook {
    fn new(h: &Arc<MemoryHost>, before: impl FnMut(&str, &Name) -> Option<Fail> + Send + 'static) -> Arc<Hook> {
        Arc::new(Hook { real: h.clone(), before: Mutex::new(Box::new(before)) })
    }
    fn go(&self, what: &str, name: &Name) -> Result<()> {
        (self.before.lock().unwrap())(what, name).map_or(Ok(()), Err)
    }
}

impl Host for Hook {
    fn now(&self) -> Result<u64> {
        self.go("now", &[0; 32])?;
        self.real.now()
    }
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.go("put_block", &lane)?;
        self.real.put_block(lane, by, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.go("get_blocks", &[0; 32])?;
        self.real.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.real.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.real.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.go("put_piece", &name)?;
        self.real.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.go("get_piece", &name)?;
        self.real.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.go("have", &[0; 32])?;
        self.real.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.real.leave(pieces, go)
    }
}

// ---- the journal and a full disk -------------------------------------------------------------------

extern "C" {
    fn setrlimit(what: i32, limit: *const [u64; 2]) -> i32;
    fn getrlimit(what: i32, limit: *mut [u64; 2]) -> i32;
    fn signal(what: i32, how: usize) -> usize;
}

/// No file can get larger than this. A write that goes over is done in part, as on a full disk.
fn largest_file(size: Option<u64>) {
    unsafe {
        signal(25, 1); // SIGXFSZ, ignored, so that write gives an error
        let mut l = [0; 2];
        getrlimit(1, &mut l);
        l[0] = size.unwrap_or(l[1]);
        assert_eq!(setrlimit(1, &l), 0);
    }
}

#[test]
fn a_full_disk_for_a_moment_and_a_restart_later() {
    in_its_own_program("a_full_disk_for_a_moment_and_a_restart_later", || full_disk(false));
}

#[test]
fn a_full_disk_and_a_second_computer() {
    in_its_own_program("a_full_disk_and_a_second_computer", || full_disk(true));
}

/// The limit on files counts for a whole program.
fn in_its_own_program(name: &str, f: impl FnOnce()) {
    if std::env::var("REVIEW_CHILD").is_ok() {
        return f();
    }
    let mut child = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", name, "--nocapture"])
        .env("REVIEW_CHILD", "1")
        .spawn()
        .unwrap();
    let r = child.wait().unwrap();
    // It can end without cleaning up.
    for e in fs::read_dir("/dev/shm").unwrap().flatten() {
        if e.file_name().to_string_lossy().starts_with(&format!("allodial-review-{}-", child.id())) {
            let _ = fs::remove_dir_all(e.path());
        }
    }
    assert!(r.success());
}

fn full_disk(second: bool) {
    let (p, h) = (Place::new("full"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 5);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    assert!(da.status.safe);

    fs::write(a.join("file05"), "written when the disk was full").unwrap();
    let journal = || fs::metadata(a.join(".allodial-drive/journal")).unwrap().len();
    let was = journal();
    largest_file(Some(was + 100));
    da.round().unwrap();
    largest_file(None);
    println!("{:?}, journal {was} -> {}", da.status.notes, journal());
    assert!(!da.status.notes.is_empty());

    // There is room again, and a week of work follows.
    sync(&h, &mut [&mut da, &mut db]);
    fs::write(a.join("file00"), "a week of work").unwrap();
    fs::write(a.join("file06"), "new this week").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    if second {
        fs::write(b.join("file01"), "work on b").unwrap();
        fs::write(b.join("from b"), "new on b").unwrap();
        sync(&h, &mut [&mut da, &mut db]);
    }
    assert!(da.status.safe && db.status.safe, "{:?}", da.status);
    let before = show(&a);
    assert_eq!(before, show(&b));

    let whole = journal();
    drop(da);
    let mut da = Drive::open(&a, &keys(8), outside(&h, 3)).unwrap();
    println!("opening it cuts the journal from {whole} to {}", journal());
    da.aside_kept = 0;
    da.round().unwrap();
    println!("after one round: {:?}\nsafe {}, notes {:?}", show(&a), da.status.safe, da.status.notes);
    sync(&h, &mut [&mut da, &mut db]);
    println!("later: a {:?}\nb {:?}\na safe {}, b safe {}", show(&a), show(&b), da.status.safe, db.status.safe);
    assert_eq!(show(&a), before);
    assert_eq!(show(&b), before);
}

// ---- cryptography ----------------------------------------------------------------------------------

/// Once a day it says it has no backup, takes the new one and gives it back.
struct Collector {
    real: Arc<MemoryHost>,
    backups: Vec<Name>,
    hide: AtomicBool,
    got: Mutex<HashMap<Name, Vec<Vec<u8>>>>,
}

impl Host for Collector {
    fn now(&self) -> Result<u64> {
        self.real.now()
    }
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.real.put_block(lane, by, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.real.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.real.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.real.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        if self.backups.contains(&name) {
            self.hide.store(false, Ordering::SeqCst);
            self.got.lock().unwrap().entry(name).or_default().push(body.to_vec());
            return Ok(Put::Stored);
        }
        self.real.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        if self.backups.contains(&name) {
            let hidden = self.hide.load(Ordering::SeqCst);
            return Ok(self.got.lock().unwrap().get(&name).filter(|_| !hidden).and_then(|b| b.last().cloned()));
        }
        self.real.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.real.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.real.leave(pieces, go)
    }
}

#[test]
fn no_two_messages_under_one_key() {
    let (p, h) = (Place::new("nonce"), host());
    let a = p.dir("a");
    let month: u64 = 2027 * 12 + 1;
    let backups = (1..=64u8)
        .map(|c| {
            let what: [&[u8]; 5] = [&[1; 32], &[c], &month.to_be_bytes(), &0u32.to_be_bytes(), &0u32.to_be_bytes()];
            th("allodial-suite/v0/backup-name", &what)
        })
        .collect();
    let host = Arc::new(Collector { real: h.clone(), backups, hide: AtomicBool::new(false), got: Mutex::default() });
    files(&a, 3);
    let mut da = Drive::create(&a, keys(1), with(&h, host.clone(), 1)).unwrap().0;
    let mut noticed = false;
    for day in 0..3 {
        for _ in 0..6 {
            da.round().unwrap();
            da.tick().unwrap();
            pass(&h, 10);
            noticed |= !da.status.notes.is_empty();
        }
        fs::write(a.join("file00"), format!("day {day}")).unwrap();
        host.hide.store(true, Ordering::SeqCst);
        pass(&h, DAY);
    }
    let got = host.got.lock().unwrap();
    let bodies = got.values().next().expect("a backup");
    println!("{} sealed backups under one name, noticed: {noticed}", bodies.len());
    for two in bodies.windows(2) {
        let same = two[0].iter().zip(&two[1]).filter(|(a, b)| a == b).count();
        // Chance would make one byte in 256 the same.
        println!("{same} of {} bytes are the same", two[0].len());
        assert!(same < two[0].len() / 100, "one keystream was used for two different backups");
    }
}

// ---- the host's clock ------------------------------------------------------------------------------

#[test]
fn the_hosts_clock_is_wrong_for_a_moment() {
    let (p, h) = (Place::new("clock"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 2);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);

    pass(&h, 400 * DAY);
    da.round().unwrap();
    da.tick().unwrap();
    *h.time.lock().unwrap() -= 400 * DAY;

    fs::write(a.join("from a"), "a").unwrap();
    fs::write(b.join("from b"), "b").unwrap();
    for _ in 0..5 {
        sync(&h, &mut [&mut da, &mut db]);
        pass(&h, DAY);
    }
    println!("a safe {} {:?}, b safe {} {:?}", da.status.safe, da.status.notes, db.status.safe, db.status.notes);
    assert_eq!(show(&a), show(&b));
}

/// Two computers hear from each other while the host's clock is far ahead. One of them is gone after that, and what it
/// had heard can't be found any more. Nobody waits for that until the wrong time has come.
#[test]
fn nobody_waits_for_a_time_that_was_wrong() {
    let (p, h) = (Place::new("clock3"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    pass(&h, 400 * DAY);
    files(&a, 2);
    let (mut da, mut db, mut dc) = (add(&h, &a, 1), add(&h, &b, 2), add(&h, &c, 3));
    sync(&h, &mut [&mut da, &mut db, &mut dc]);
    fs::write(c.join("more"), "more").unwrap();
    sync(&h, &mut [&mut da, &mut db, &mut dc]);
    drop(dc);
    *h.time.lock().unwrap() -= 400 * DAY;
    for _ in 0..12 {
        sync(&h, &mut [&mut da, &mut db]);
        pass(&h, 3600);
    }
    sync(&h, &mut [&mut da, &mut db]);
    println!("a safe {} {:?}, b safe {} {:?}", da.status.safe, da.status.notes, db.status.safe, db.status.notes);
    assert!(da.status.safe && db.status.safe);
    assert_eq!(show(&a), show(&b));
}

#[test]
fn safe_while_the_hosts_clock_was_wrong() {
    let (p, h) = (Place::new("clock2"), host());
    let (a, c) = (p.dir("a"), p.dir("c"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    pass(&h, 400 * DAY);
    da.round().unwrap();
    da.tick().unwrap();
    *h.time.lock().unwrap() -= 400 * DAY;
    fs::write(a.join("later"), "later").unwrap();
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    drop(da);
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut dc]);
    assert_eq!(show(&c), show(&a), "what was called safe doesn't come back");
}

#[test]
fn three_years_in_a_drawer() {
    let (p, h) = (Place::new("drawer"), host());
    let (a, c) = (p.dir("a"), p.dir("c"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    pass(&h, 1130 * DAY);
    let (mut dc, found) = Drive::create(&c, keys(8), outside(&h, 3)).unwrap();
    println!("{found:?}");
    sync(&h, &mut [&mut dc]);
    assert_eq!(show(&c), show(&a), "the host still has every byte");
}

/// B's block is on its way when midnight comes, and A, which is new, makes its backup right then.
#[test]
fn a_block_that_arrives_after_midnight() {
    let (p, h) = (Place::new("midnight"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    files(&b, 2);
    type Then = Arc<Mutex<Option<Box<dyn FnOnce() + Send>>>>;
    let then: Then = Arc::default();
    let t = then.clone();
    let hook = Hook::new(&h, move |what, _| {
        if what == "put_block" {
            if let Some(f) = t.lock().unwrap().take() {
                f();
            }
        }
        None
    });
    let mut db = Drive::create(&b, keys(8), with(&h, hook, 2)).unwrap().0;
    sync(&h, &mut [&mut db]);
    let midnight = (*h.time.lock().unwrap() / DAY + 1) * DAY;
    *h.time.lock().unwrap() = midnight - 60;
    let mut da = add(&h, &a, 1);
    while da.unsent() > 0 {
        da.tick().unwrap();
    }
    fs::write(b.join("late"), "written just before midnight").unwrap();
    *h.time.lock().unwrap() = midnight - 1;
    db.round().unwrap();
    let h2 = h.clone();
    *then.lock().unwrap() = Some(Box::new(move || {
        *h2.time.lock().unwrap() = midnight + 1;
        da.round().unwrap();
    }));
    db.tick().unwrap();
    db.round().unwrap();
    assert!(db.status.safe, "{:?}", db.status);
    drop(db); // and now this computer burns
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut dc]);
    assert_eq!(show(&c), show(&b), "what was called safe doesn't come back");
}

// ---- the next generation of the key ----------------------------------------------------------------

#[test]
fn burnt_right_after_the_next_generation() {
    let (p, h) = (Place::new("burnt"), host());
    let (a, c) = (p.dir("a"), p.dir("c"));
    files(&a, 10);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    da.next_generation(&keys(2)).unwrap();
    da.tick().unwrap();
    println!("{} bytes still to send", da.unsent());
    drop(da);
    let (mut dc, found) = Drive::create(&c, keys(8), outside(&h, 3)).unwrap();
    println!("{found:?}");
    sync(&h, &mut [&mut dc]);
    assert_eq!(show(&c), show(&a), "all of it had been called safe");
}

#[test]
fn a_computer_that_stays_behind_says_safe() {
    let (p, h) = (Place::new("behind"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    files(&a, 2);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    fs::write(b.join("from b"), "written on b").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    println!("b: safe {}, notes {:?}", db.status.safe, db.status.notes);
    if !db.status.safe {
        return;
    }
    drop(db);
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut da, &mut dc]);
    assert!(show(&c).contains_key("from b"), "b called it safe, and the words don't bring it back");
}

#[test]
fn a_thief_comes_along_with_the_second_computer() {
    let (p, h) = (Place::new("along"), host());
    let (a, b, t) = (p.dir("a"), p.dir("b"), p.dir("t"));
    files(&a, 2);
    let (mut da, mut db, mut dt) = (add(&h, &a, 1), add(&h, &b, 2), add(&h, &t, 3));
    sync(&h, &mut [&mut da, &mut db, &mut dt]);
    let before = show(&a);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    // Only after that the thief ruins something. B is then moved to the new key too.
    fs::write(t.join("file00"), "ruined").unwrap();
    fs::remove_file(t.join("file01")).unwrap();
    sync(&h, &mut [&mut dt]);
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut db, &mut da]);
    assert_eq!(show(&a), before);
}

/// Two computers add the same file, and a third one settles that by keeping one of them. The one it keeps was said too
/// late to count under the next key, so the other has to come back.
#[test]
fn a_twin_that_does_not_count() {
    let (p, h) = (Place::new("twin"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    files(&a, 2);
    let (mut da, mut db, mut dc) = (add(&h, &a, 1), add(&h, &b, 2), add(&h, &c, 3));
    sync(&h, &mut [&mut da, &mut db, &mut dc]);
    for (dir, d) in [(&a, &mut da), (&c, &mut dc)] {
        fs::write(dir.join("both"), "both").unwrap();
        if dir == &c {
            fs::write(dir.join("a first one"), "so what c says is newer").unwrap();
        }
        d.round().unwrap(); // recorded, not sent
    }
    da.next_generation(&keys(2)).unwrap();
    while dc.unsent() > 0 {
        dc.tick().unwrap();
    }
    db.round().unwrap();
    assert!(b.join("both").exists());
    println!("b: {:?}", db.state.files.values().filter(|f| f.place.as_ref().is_some_and(|p| p.1 == b"both")).count());
    drop(dc);
    sync(&h, &mut [&mut da]);
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a).get("both").map(String::as_str), Some("both"));
    assert_eq!(show(&a), show(&b));
}

/// A folder and a copy of it both have the same work in them that nobody has heard of yet. The copy says it first, but
/// too late, as the key is changed at that moment. When the first one follows, the work still counts, as it was there too.
#[test]
fn what_a_copy_said_first_is_ours_as_well() {
    let (p, h) = (Place::new("saidfirst"), host());
    let (a, copy, b) = (p.dir("a"), p.0.join("copy"), p.dir("b"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    let mut db = add(&h, &b, 2);
    sync(&h, &mut [&mut da, &mut db]);
    drop(da);
    assert!(std::process::Command::new("cp").arg("-a").args([&a, &copy]).status().unwrap().success());
    // It goes on with its number, so the copy needs another one.
    let mut da = Drive::open(&a, &keys(8), outside(&h, 4)).unwrap();
    fs::write(a.join("file01"), "later").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    drop(da);
    for d in [&a, &copy] {
        fs::write(d.join("file00"), "worked on it").unwrap();
        fs::write(d.join("new"), "made it").unwrap();
        fs::create_dir(d.join("empty")).unwrap();
    }
    let mut dc = Drive::open(&copy, &keys(8), outside(&h, 5)).unwrap();
    dc.round().unwrap();
    dc.round().unwrap();
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut db]);
    while dc.unsent() > 0 {
        dc.tick().unwrap();
    }
    drop(dc);
    let mut da = Drive::open(&a, &keys(8), outside(&h, 6)).unwrap();
    sync(&h, &mut [&mut da]);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    let now = show(&b);
    assert_eq!(now, show(&a));
    assert_eq!(now.get("file00").map(String::as_str), Some("worked on it"));
    assert_eq!(now.get("new").map(String::as_str), Some("made it"));
    assert!(b.join("empty").is_dir());
    assert_eq!(now.len(), 3);
}

/// The host's clock went back by 20 days. A new computer has never seen it right, so it goes along with that, and then it
/// is the first to change the key. What was said in the days that aren't there yet still counts, also if whoever said it
/// is gone.
#[test]
fn the_key_is_changed_while_the_hosts_clock_is_behind() {
    let (p, h) = (Place::new("behind"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    let from = *h.time.lock().unwrap();
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    let mut db = add(&h, &b, 2);
    sync(&h, &mut [&mut da, &mut db]);
    pass(&h, 20 * DAY);
    fs::write(b.join("kept"), "kept").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(da.status.safe && db.status.safe && a.join("kept").exists());
    drop((da, db));
    let right = *h.time.lock().unwrap();
    let mut out = outside(&h, 3);
    out.clock = Box::new(move || right);
    *h.time.lock().unwrap() = from + 1000;
    let mut dc = Drive::create(&c, keys(1), out).unwrap().0;
    dc.round().unwrap();
    dc.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut dc]);
    drop(dc);
    *h.time.lock().unwrap() = right;
    let mut da = Drive::open(&a, &keys(8), outside(&h, 4)).unwrap();
    let mut dc = Drive::open(&c, &keys(8), outside(&h, 5)).unwrap();
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut dc]);
    assert_eq!(show(&a).get("kept").map(String::as_str), Some("kept"), "it was safe, and the new key lost it");
    assert_eq!(show(&a), show(&c));
}

/// The host's clock was a day ahead for a while. A computer that was put back from an old copy doesn't get to read
/// at first. What it sends then would come before what it had said on that day.
#[test]
fn nothing_goes_out_before_everything_was_read() {
    let (p, h) = (Place::new("readfirst"), host());
    let (a, old, c) = (p.dir("a"), p.0.join("old"), p.dir("c"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    fs::write(a.join("file00"), "another").unwrap();
    sync(&h, &mut [&mut da]);
    drop(da);
    assert!(std::process::Command::new("cp").arg("-a").args([&a, &old]).status().unwrap().success());
    pass(&h, DAY);
    let mut da = Drive::open(&a, &keys(8), outside(&h, 5)).unwrap();
    fs::write(a.join("kept"), "kept").unwrap();
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    drop(da);
    *h.time.lock().unwrap() -= DAY;
    let bad = Arc::new(AtomicBool::new(true));
    let x = bad.clone();
    let hook = Hook::new(&h, move |what, _| {
        (what == "get_blocks" && x.load(Ordering::SeqCst)).then(|| Fail::Host("no answer".into()))
    });
    let mut da = Drive::open(&old, &keys(8), with(&h, hook, 6)).unwrap();
    da.round().unwrap();
    let v = da.history(b"file00").last().unwrap().clone();
    da.restore(v.0, v.1.id).unwrap();
    for _ in 0..100 {
        assert!(da.tick().is_err());
    }
    bad.store(false, Ordering::SeqCst);
    sync(&h, &mut [&mut da]);
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut da, &mut dc]);
    assert!(show(&c).contains_key("kept"), "it was safe, and is gone");
    assert_eq!(show(&old), show(&c));
}

/// A program that is being started holds the locks that were open here for a moment, also after they were let go.
#[test]
fn a_folder_opens_again_while_programs_are_started() {
    let p = Place::new("again");
    let (lock, stop) = (p.dir("a").join("lock"), Arc::new(AtomicBool::new(false)));
    let start = |_| {
        let stop = stop.clone();
        std::thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                std::process::Command::new("true").status().unwrap();
            }
        })
    };
    let starting: Vec<_> = (0..4).map(start).collect();
    let taken = (0..20_000).filter(|_| suite_core::disk::alone(&lock).unwrap().is_none()).count();
    stop.store(true, Ordering::SeqCst);
    starting.into_iter().for_each(|t| t.join().unwrap());
    assert_eq!(taken, 0, "nobody else had it");
    let _held = suite_core::disk::alone(&lock).unwrap().unwrap();
    assert!(suite_core::disk::alone(&lock).unwrap().is_none(), "two have it at once");
}

/// One computer says that the key is over and gets no further. Another one was put back from an old copy, and is the
/// first to move. What it said before that, and has forgotten, still counts.
#[test]
fn a_computer_from_an_old_copy_is_the_first_to_move() {
    let (p, h) = (Place::new("oldfirst"), host());
    let (a, b, old) = (p.dir("a"), p.dir("b"), p.0.join("old"));
    files(&a, 2);
    let (bad, mark) = (Arc::new(AtomicBool::new(true)), th("allodial-suite/v0/mark-name", &[&[2; 32]]));
    let x = bad.clone();
    let hook = Hook::new(&h, move |what, name| {
        let now = what == "put_piece" && *name == mark && x.load(Ordering::SeqCst);
        now.then(|| Fail::Host("no connection".into()))
    });
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    drop(da);
    assert!(std::process::Command::new("cp").arg("-a").args([&a, &old]).status().unwrap().success());
    let mut da = Drive::open(&a, &keys(8), outside(&h, 5)).unwrap();
    drop(add(&h, &b, 2));
    let mut db = Drive::open(&b, &keys(8), with(&h, hook, 6)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    fs::write(a.join("kept"), "kept").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(da.status.safe && db.status.safe && b.join("kept").exists());
    drop(da);
    assert!(db.next_generation(&keys(2)).is_err());
    let mut da = Drive::open(&old, &keys(8), outside(&h, 7)).unwrap();
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    bad.store(false, Ordering::SeqCst);
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(b.join("kept").exists(), "it was safe, and the new key lost it");
    assert_eq!(show(&old), show(&b));
}

/// The host has lost one piece, the mark that generation 1 is in use.
#[test]
fn the_mark_of_the_generation_is_lost() {
    let (p, h) = (Place::new("mark"), host());
    let (a, c) = (p.dir("a"), p.dir("c"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    da.next_generation(&keys(2)).unwrap();
    fs::write(a.join("after the theft"), "secret").unwrap();
    sync(&h, &mut [&mut da]);
    let mark = th("allodial-suite/v0/mark-name", &[&[2; 32]]);
    assert!(h.pieces.lock().unwrap().remove(&mark).is_some());
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut da, &mut dc]);
    println!("c: safe {}, notes {:?}", dc.status.safe, dc.status.notes);
    assert_eq!(dc.roots(), keys(2), "the new computer writes under the key the thief has");
    assert_eq!(show(&c), show(&a));
}

#[test]
fn the_next_generation_stopped_anywhere() {
    for stop in 0..60 {
        let (p, h) = (Place::new("stopgen"), host());
        let (a, c) = (p.dir("a"), p.dir("c"));
        files(&a, 20);
        let mut da = add(&h, &a, 1);
        sync(&h, &mut [&mut da]);
        fs::write(a.join("file00"), "not sent yet").unwrap();
        da.round().unwrap();
        let before = show(&a);
        da.stop_after = Some(stop);
        let r = da.next_generation(&keys(2));
        drop(da);
        let mut da = Drive::open(&a, &keys(8), outside(&h, 2)).unwrap();
        sync(&h, &mut [&mut da]);
        if da.unsent() > 0 {
            sync(&h, &mut [&mut da]);
        }
        assert_eq!(show(&a), before);
        let mut dc = add(&h, &c, 3);
        sync(&h, &mut [&mut da, &mut dc]);
        assert_eq!(show(&c), before, "stopped at {stop}");
        if r.is_ok() {
            println!("it takes {stop} steps");
            return;
        }
    }
}

/// The host fails once while everything is told under the new key, and then the person puts an old version back.
#[test]
fn something_is_put_back_before_everything_is_told() {
    let (p, h) = (Place::new("told"), host());
    let (a, c) = (p.dir("a"), p.dir("c"));
    files(&a, 20);
    // What says that the new key is in use, and what says so beside the old one.
    let marks =
        [th("allodial-suite/v0/mark-name", &[&[2; 32]]), th("allodial-suite/v0/mark-name", &[&[1; 32], &[OVER]])];
    let bad = Arc::new(AtomicBool::new(false));
    let b = bad.clone();
    let hook = Hook::new(&h, move |what, name| {
        (what == "put_piece" && !marks.contains(name) && b.load(Ordering::SeqCst))
            .then(|| Fail::Host("no connection".into()))
    });
    let mut da = Drive::create(&a, keys(1), with(&h, hook, 1)).unwrap().0;
    sync(&h, &mut [&mut da]);
    fs::write(a.join("file00"), "ruined").unwrap();
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);

    bad.store(true, Ordering::SeqCst);
    da.next_generation(&keys(2)).unwrap();
    bad.store(false, Ordering::SeqCst);
    let old = da.history(b"file00")[0].clone();
    da.restore(old.0, old.1.id).unwrap();
    sync(&h, &mut [&mut da]);
    println!("a: safe {}, notes {:?}", da.status.safe, da.status.notes);
    assert_eq!(show(&a).len(), 20);
    // Without a backup yet, as if it burnt before the first of the month. With one it is only a matter of
    // which computer looks: those already there read rows and not backups.
    let backups: Vec<Name> = (1..=64u8)
        .map(|c| {
            let what: [&[u8]; 5] =
                [&[2; 32], &[c], &(2027u64 * 12 + 1).to_be_bytes(), &0u32.to_be_bytes(), &0u32.to_be_bytes()];
            th("allodial-suite/v0/backup-name", &what)
        })
        .collect();
    let there = backups.iter().filter(|n| h.pieces.lock().unwrap().contains_key(*n)).count();
    println!("{there} backups under the new key");
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut dc]);
    println!("a new computer has {} files", show(&c).len());
    assert_eq!(show(&c), show(&a));
}

/// The same with a copied folder: what only this copy has is never told to the others.
#[test]
fn a_copy_that_puts_something_back_before_everything_is_told() {
    let (p, h) = (Place::new("told2"), host());
    let (a, b) = (p.dir("a"), p.0.join("b"));
    files(&a, 20);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    drop(da);
    assert!(std::process::Command::new("cp").arg("-a").args([&a, &b]).status().unwrap().success());
    let bad = Arc::new(AtomicBool::new(false));
    let x = bad.clone();
    let hook = Hook::new(&h, move |what, name| {
        let mark = th("allodial-suite/v0/mark-name", &[&[1; 32]]);
        (what == "put_piece" && *name != mark && x.load(Ordering::SeqCst)).then(|| Fail::Host("no connection".into()))
    });
    let mut da = Drive::open(&a, &keys(8), outside(&h, 5)).unwrap();
    let mut db = Drive::open(&b, &keys(8), with(&h, hook, 6)).unwrap();
    fs::write(b.join("only on b"), "only on b").unwrap();
    db.round().unwrap(); // recorded, not sent
    fs::write(a.join("only on a"), "only on a").unwrap();
    da.round().unwrap();
    da.tick().unwrap();
    bad.store(true, Ordering::SeqCst);
    db.round().unwrap(); // it sees the other copy and takes a new number
    bad.store(false, Ordering::SeqCst);
    let v = db.history(b"file00")[0].clone();
    db.restore(v.0, v.1.id).unwrap();
    for _ in 0..3 {
        sync(&h, &mut [&mut da, &mut db]);
    }
    println!("a safe {}, b safe {}", da.status.safe, db.status.safe);
    assert_eq!(show(&a), show(&b));
}

// ---- the folder ------------------------------------------------------------------------------------

#[test]
fn a_long_name_written_while_it_was_replaced() {
    let (p, h) = (Place::new("aside"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    let long = "n".repeat(230);
    fs::write(a.join(&long), "one").unwrap();
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let mut open = fs::File::options().append(true).open(b.join(&long)).unwrap();
    fs::write(a.join(&long), "two").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    open.write_all(b" and more").unwrap();
    db.aside_kept = 0; // ten minutes later
    fs::write(b.join("other"), "other").unwrap();
    let r: Vec<_> = (0..3).map(|_| db.round()).collect();
    println!("{r:?}");
    assert!(r.iter().all(|r| r.is_ok()), "every round fails from now on");
}

#[test]
fn one_read_only_folder_does_not_stop_the_rest() {
    let (p, h) = (Place::new("readonly"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    fs::create_dir(a.join("ro")).unwrap();
    fs::write(a.join("ro/x"), "x").unwrap();
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    fs::set_permissions(b.join("ro"), fs::Permissions::from_mode(0o555)).unwrap();
    fs::remove_file(a.join("ro/x")).unwrap();
    fs::write(a.join("something else"), "else").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    let (got, notes, waiting) = (show(&b), db.status.notes.clone(), db.status.waiting.clone());
    fs::set_permissions(b.join("ro"), fs::Permissions::from_mode(0o755)).unwrap();
    println!("{notes:?} {waiting:?}");
    assert!(got.contains_key("something else"), "nothing new arrives any more");
}

#[test]
fn a_private_file_stays_private() {
    let (p, h) = (Place::new("mode"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    fs::write(a.join("diary"), "one").unwrap();
    fs::set_permissions(a.join("diary"), fs::Permissions::from_mode(0o600)).unwrap();
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let mode = |d: &Path| fs::metadata(d.join("diary")).unwrap().permissions().mode() & 0o777;
    let first = mode(&b);
    fs::write(b.join("diary"), "two").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    println!("on b {first:o}, and on a after an edit on b {:o}", mode(&a));
    assert_eq!((mode(&a), first), (0o600, 0o600));
}

/// An editor saves by renaming over the file at the moment it is moved.
#[test]
fn a_save_during_a_move() {
    let p = Place::new("race");
    let (from, to, new) = (p.0.join("from"), p.0.join("to"), p.0.join("new"));
    let started = std::time::Instant::now();
    let turn = Arc::new(AtomicUsize::new(0));
    let done = Arc::new(AtomicUsize::new(0));
    let (t, d, f, n) = (turn.clone(), done.clone(), from.clone(), new.clone());
    let editor = std::thread::spawn(move || {
        let mut last = 0;
        loop {
            let now = t.load(Ordering::Acquire);
            if now == usize::MAX {
                return;
            }
            if now != last {
                last = now;
                for _ in 0..now % 97 {
                    std::hint::spin_loop();
                }
                fs::rename(&n, &f).unwrap();
                d.store(now, Ordering::Release);
            }
        }
    });
    let mut lost = None;
    for i in 1.. {
        if started.elapsed().as_secs() > 15 {
            break;
        }
        let _ = fs::remove_file(&to);
        fs::write(&from, "old").unwrap();
        fs::write(&new, "new").unwrap();
        turn.store(i, Ordering::Release);
        let _ = suite_core::disk::move_new(&from, &to);
        while done.load(Ordering::Acquire) != i {
            std::hint::spin_loop();
        }
        let is_new = |p: &Path| fs::read(p).is_ok_and(|b| b == b"new");
        if !is_new(&from) && !is_new(&to) {
            lost = Some(i);
            break;
        }
    }
    turn.store(usize::MAX, Ordering::Release);
    editor.join().unwrap();
    assert_eq!(lost, None, "what the editor saved is nowhere");
}

/// Two versions of a file whose path is almost as long as Linux allows.
#[test]
fn a_conflict_at_a_very_long_path() {
    let h = host();
    let root = |n: &str| Path::new("/dev/shm").join(format!("r{}{n}", std::process::id()));
    struct Clean(Vec<PathBuf>);
    impl Drop for Clean {
        fn drop(&mut self) {
            self.0.iter().for_each(|p| {
                let _ = fs::remove_dir_all(p);
            });
        }
    }
    let (a, b, c) = (root("a"), root("b"), root("c"));
    let _clean = Clean(vec![a.clone(), b.clone(), c.clone()]);
    for d in [&a, &b, &c] {
        fs::create_dir_all(d).unwrap();
    }
    let mut deep = String::new();
    while deep.len() + 202 + a.as_os_str().len() < 4080 {
        deep += &"d".repeat(200);
        deep.push('/');
    }
    let rest = 4094 - a.as_os_str().len() - 1 - deep.len();
    deep += &"e".repeat(rest);
    files(&a, 3);
    fs::create_dir_all(a.join(&deep).parent().unwrap()).unwrap();
    fs::write(a.join(&deep), "one").unwrap();
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    assert!(da.status.safe && db.status.safe, "{:?}", da.status);
    fs::write(a.join(&deep), "from a").unwrap();
    fs::write(b.join(&deep), "from b").unwrap();
    // Three years and a bit, with a backup in every month of them.
    for _ in 0..39 {
        for _ in 0..5 {
            for d in [&mut da, &mut db] {
                d.round().unwrap();
                d.tick().unwrap();
                pass(&h, 10);
            }
        }
        pass(&h, 30 * DAY);
    }
    println!("notes {:?}, {} waiting", da.status.notes, da.status.waiting.len());
    let known = da.state.layout().len();
    drop(da);
    let da = Drive::open(&a, &keys(8), outside(&h, 4)).unwrap();
    println!("known before a restart {known}, after it {}", da.state.layout().len());
    drop((da, db));
    let (mut dc, found) = Drive::create(&c, keys(8), outside(&h, 3)).unwrap();
    println!("from the words: {found:?}");
    sync(&h, &mut [&mut dc]);
    assert!(show(&c).contains_key("file00"), "one long name, and no backup can be read");
}

/// A person changes things while a file goes up or comes down.
#[test]
fn a_person_in_the_middle_of_a_round() {
    for (n, what) in ["put_piece", "get_piece"].iter().enumerate() {
        for act in 0..6 {
            let (p, h) = (Place::new(&format!("middle{n}{act}")), host());
            let (a, b) = (p.dir("a"), p.dir("b"));
            files(&a, 4);
            let armed = Arc::new(AtomicBool::new(false));
            let (on, dir) = (armed.clone(), b.clone());
            let hook = Hook::new(&h, move |w, _| {
                if w == *what && on.swap(false, Ordering::SeqCst) {
                    let f = dir.join("file00");
                    match act {
                        0 => fs::write(&f, "mine").unwrap(),
                        1 => fs::remove_file(&f).unwrap(),
                        2 => {
                            fs::remove_file(&f).unwrap();
                            fs::create_dir(&f).unwrap();
                            fs::write(f.join("mine"), "mine").unwrap();
                        }
                        3 => fs::rename(&f, dir.join("moved")).unwrap(),
                        4 => {
                            fs::write(dir.join("t"), "mine").unwrap();
                            fs::rename(dir.join("t"), &f).unwrap();
                        }
                        _ => fs::rename(dir.join("file01"), &f).unwrap(),
                    }
                }
                None
            });
            let mut da = add(&h, &a, 1);
            let mut db = Drive::create(&b, keys(8), with(&h, hook, 2)).unwrap().0;
            sync(&h, &mut [&mut da, &mut db]);
            if *what == "put_piece" {
                fs::write(b.join("file00"), "edit on b").unwrap();
            } else {
                fs::write(a.join("file00"), "edit on a").unwrap();
                da.round().unwrap();
                da.tick().unwrap();
            }
            armed.store(true, Ordering::SeqCst);
            db.round().unwrap();
            for _ in 0..3 {
                sync(&h, &mut [&mut da, &mut db]);
            }
            let (x, y) = (show(&a), show(&b));
            assert_eq!(x, y, "{what} {act}");
            let has = |s: &str| x.values().any(|v| v == s);
            assert!(!matches!(act, 0 | 2 | 4) || has("mine"), "{what} {act}: {x:?}");
            assert!(*what == "put_piece" || has("edit on a"), "{what} {act}: {x:?}");
            assert!(act != 5 || has("content 1"), "{what} {act}: {x:?}");
            assert!(da.status.safe && db.status.safe, "{what} {act}: {:?} {:?}", da.status, db.status);
        }
    }
}

// ---- putting things back ---------------------------------------------------------------------------

#[test]
fn a_thief_with_a_slow_clock() {
    let (p, h) = (Place::new("slow"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 3);
    let mut da = add(&h, &a, 1);
    let mut out = outside(&h, 2);
    let t = h.clone();
    out.clock = Box::new(move || *t.time.lock().unwrap() - 10 * DAY);
    let mut db = Drive::create(&b, keys(8), out).unwrap().0;
    sync(&h, &mut [&mut da, &mut db]);
    let before = show(&a);
    pass(&h, 5 * DAY);
    let when = *h.time.lock().unwrap();
    pass(&h, 1000);
    for f in before.keys() {
        fs::remove_file(b.join(f)).unwrap();
    }
    sync(&h, &mut [&mut db, &mut da]);
    println!("{} put back", da.rewind(when).unwrap());
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a), before);
}

#[test]
fn a_file_from_a_computer_with_a_fast_clock() {
    let (p, h) = (Place::new("fast"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    let mut da = add(&h, &a, 1);
    let mut out = outside(&h, 2);
    let t = h.clone();
    out.clock = Box::new(move || *t.time.lock().unwrap() + 365 * DAY);
    let mut db = Drive::create(&b, keys(8), out).unwrap().0;
    fs::write(b.join("old and good"), "good").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    pass(&h, 30 * DAY);
    let when = *h.time.lock().unwrap() - 600;
    da.rewind(when).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(show(&a).contains_key("old and good"), "it was there ten minutes ago");
}

#[test]
fn a_thief_renames_everything() {
    let (p, h) = (Place::new("rename"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 3);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let before = show(&a);
    let when = *h.time.lock().unwrap();
    pass(&h, 1000);
    for (i, f) in before.keys().enumerate() {
        fs::rename(b.join(f), b.join(format!("x{i}"))).unwrap();
    }
    sync(&h, &mut [&mut db, &mut da]);
    println!("{} put back, history of file00: {}", da.rewind(when).unwrap(), da.history(b"file00").len());
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a), before);
}

// ---- a host that loses or lies ---------------------------------------------------------------------

/// The last block of a computer that is gone is lost, and another computer had already read it.
#[test]
fn the_end_of_a_row_is_lost() {
    let (p, h) = (Place::new("tail"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    files(&a, 2);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let lane = Lane::new(&[1; 32], da.computer(), *h.time.lock().unwrap() / DAY).name;
    let from = h.lanes.lock().unwrap()[&lane].blocks.len() as u32;
    fs::write(a.join("last"), "last").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(show(&b).contains_key("last"));
    drop(da);
    h.lanes.lock().unwrap().get_mut(&lane).unwrap().blocks.retain(|n, _| *n < from);
    let mut dc = add(&h, &c, 3);
    for _ in 0..4 {
        sync(&h, &mut [&mut db, &mut dc]);
        pass(&h, DAY);
    }
    println!("b safe {} {:?}, c safe {} {:?}", db.status.safe, db.status.notes, dc.status.safe, dc.status.notes);
    assert!(show(&b) == show(&c) || !(db.status.safe && dc.status.safe), "both say safe and they differ");
}

/// Like the_host_damages_every_piece, with enough files that the list of them is a piece too.
#[test]
fn the_host_damages_a_list() {
    let (p, h) = (Place::new("list"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 30);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    h.pieces.lock().unwrap().values_mut().for_each(|b| b[100] ^= 1);
    pass(&h, DAY);
    let mut db = add(&h, &b, 2);
    for _ in 0..4 {
        sync(&h, &mut [&mut db, &mut da]);
        pass(&h, DAY);
    }
    println!("a {:?}\nb has {} files, {:?}", da.status.notes, show(&b).len(), db.status.notes);
    assert_eq!(show(&a), show(&b));
}

#[test]
fn a_file_that_does_not_arrive_costs_no_writing() {
    let (p, h) = (Place::new("stuck"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    let mut da = add(&h, &a, 1);
    fs::write(a.join("big"), vec![7; 3_000_000]).unwrap();
    sync(&h, &mut [&mut da]);
    drop(da);
    let small: Vec<Name> =
        h.pieces.lock().unwrap().iter().filter(|(_, b)| b.len() > 100_000).map(|(n, _)| *n).take(1).collect();
    h.pieces.lock().unwrap().remove(&small[0]);
    let down = Arc::new(AtomicUsize::new(0));
    let d = down.clone();
    let hook = Hook::new(&h, move |w, _| {
        d.fetch_add(usize::from(w == "get_piece"), Ordering::SeqCst);
        None
    });
    let mut db = Drive::create(&b, keys(8), with(&h, hook, 2)).unwrap().0;
    sync(&h, &mut [&mut db]);
    let len = || fs::metadata(b.join(".allodial-drive/journal")).unwrap().len();
    let index = || fs::metadata(b.join(".allodial-drive/index")).unwrap().modified().unwrap();
    let (before, i, n) = (len(), index(), down.load(Ordering::SeqCst));
    sync(&h, &mut [&mut db]);
    println!(
        "12 rounds: journal {before} -> {}, index written again: {}, pieces asked for: {}",
        len(),
        i != index(),
        down.load(Ordering::SeqCst) - n
    );
    assert_eq!(len(), before);
}

/// It always says there is more, and gives the same block.
struct Endless(Arc<MemoryHost>, AtomicUsize);

impl Host for Endless {
    fn now(&self) -> Result<u64> {
        self.0.now()
    }
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.0.put_block(lane, by, number, block)
    }
    fn get_blocks(&self, _: &[(Name, u32)]) -> Result<Blocks> {
        if self.1.fetch_add(1, Ordering::SeqCst) > 5000 {
            return Err(Fail::Host("the test ends here".into()));
        }
        Ok(Blocks { lanes: vec![vec![(0, vec![0; 1024])]], more: true })
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.0.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.0.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.0.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.0.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.0.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.0.leave(pieces, go)
    }
}

#[test]
fn an_answer_without_an_end() {
    let (p, h) = (Place::new("endless"), host());
    let a = p.dir("a");
    files(&a, 1);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    drop(da);
    let host = Arc::new(Endless(h.clone(), AtomicUsize::new(0)));
    let mut da = Drive::open(&a, &keys(8), with(&h, host.clone(), 2)).unwrap();
    da.round().unwrap();
    assert!(host.1.load(Ordering::SeqCst) < 5000, "a round never ends");
}

struct Clock(Arc<MemoryHost>);

impl Host for Clock {
    fn now(&self) -> Result<u64> {
        Ok(u64::MAX)
    }
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.0.put_block(lane, by, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.0.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.0.put_common(sheet, number, block)
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.0.get_common(sheets)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.0.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.0.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.0.have(names)
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.0.leave(pieces, go)
    }
}

#[test]
fn a_host_that_says_it_is_the_end_of_time() {
    in_its_own_program("a_host_that_says_it_is_the_end_of_time", || {
        let (p, h) = (Place::new("end"), host());
        let a = p.dir("a");
        let mut da = add(&h, &a, 1);
        sync(&h, &mut [&mut da]);
        drop(da);
        let mut da = Drive::open(&a, &keys(8), with(&h, Arc::new(Clock(h.clone())), 2)).unwrap();
        // It asks for petabytes at once, which fails right away and does no harm to this computer.
        da.round().unwrap();
    });
}

#[test]
fn the_sixty_fifth_computer() {
    let (p, h) = (Place::new("many"), host());
    let a = p.dir("a");
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe);
    for i in 0..63 {
        add(&h, &p.dir(&format!("x{i}")), 10 + i).tick().unwrap();
    }
    let r = Drive::create(&p.dir("c"), keys(8), outside(&h, 99));
    assert!(r.is_ok(), "the words bring nothing back: {:?}", r.err());
}

fn tree(dir: &Path) -> BTreeMap<PathBuf, Option<Vec<u8>>> {
    let mut out = BTreeMap::new();
    let mut todo = vec![dir.to_path_buf()];
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(d).unwrap() {
            let p = e.unwrap().path();
            let name = p.strip_prefix(dir).unwrap().to_path_buf();
            if name == Path::new(".allodial-drive") {
            } else if p.is_dir() {
                todo.push(p);
                out.insert(name, None);
            } else {
                out.insert(name, Some(fs::read(p).unwrap()));
            }
        }
    }
    out
}

#[test]
fn odd_names_links_and_folders_for_files() {
    use std::os::unix::ffi::OsStrExt;
    let (p, h) = (Place::new("odd"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    let long = "l".repeat(255);
    let names: Vec<&[u8]> = vec![
        b"Case",
        b"case",
        "\u{e9}".as_bytes(),
        "e\u{301}".as_bytes(),
        b"\xff\xfe",
        b"new\nline",
        b" ",
        b"...",
        long.as_bytes(),
    ];
    for (i, n) in names.iter().enumerate() {
        fs::write(a.join(std::ffi::OsStr::from_bytes(n)), format!("odd {i}")).unwrap();
    }
    fs::write(a.join("one"), "linked").unwrap();
    fs::hard_link(a.join("one"), a.join("two")).unwrap();
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(tree(&a), tree(&b));
    assert_eq!(tree(&a).len(), names.len() + 2);

    // Through one of the two names, on a, and a conflict at the longest name.
    fs::write(a.join("one"), "both change").unwrap();
    fs::write(a.join(&long), "a").unwrap();
    fs::write(b.join(&long), "b").unwrap();
    // A folder for a file on a, while b edits the file.
    fs::remove_file(a.join("Case")).unwrap();
    fs::create_dir(a.join("Case")).unwrap();
    fs::write(a.join("Case/in"), "in").unwrap();
    fs::write(b.join("Case"), "edited").unwrap();
    for _ in 0..2 {
        sync(&h, &mut [&mut da, &mut db]);
    }
    let all: Vec<Vec<u8>> = tree(&b).into_values().flatten().collect();
    for c in ["both change", "a", "b", "in", "edited"] {
        assert!(all.contains(&c.as_bytes().to_vec()), "{c} is gone");
    }
    // And back: a file for the folder, while b puts something in it.
    fs::remove_dir_all(a.join("Case")).unwrap();
    fs::write(a.join("Case"), "a file again").unwrap();
    fs::write(b.join("Case/more"), "more").unwrap();
    for _ in 0..2 {
        sync(&h, &mut [&mut da, &mut db]);
    }
    assert_eq!(tree(&a), tree(&b));
    let all: Vec<Vec<u8>> = tree(&b).into_values().flatten().collect();
    assert!(all.contains(&b"more".to_vec()) && all.contains(&b"a file again".to_vec()));
    assert!(da.status.safe && db.status.safe);
}

/// Every block and every piece is given back under another's name.
#[test]
fn a_host_that_mixes_things_up() {
    let (p, h) = (Place::new("mix"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 6);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    drop(da);
    let turn = |all: Vec<&mut Vec<u8>>| {
        let old: Vec<Vec<u8>> = all.iter().map(|b| b.to_vec()).collect();
        let n = old.len();
        all.into_iter().enumerate().for_each(|(i, b)| *b = old[(i + 1) % n].clone());
    };
    turn(h.pieces.lock().unwrap().values_mut().collect());
    h.lanes.lock().unwrap().values_mut().for_each(|l| turn(l.blocks.values_mut().collect()));
    let (mut db, found) = Drive::create(&b, keys(8), outside(&h, 2)).unwrap();
    println!("{found:?} {:?}", db.status);
    sync(&h, &mut [&mut db]);
    println!("{:?}", db.status);
    assert!(show(&b).is_empty(), "wrong content");
    assert!(
        !db.status.safe || !db.status.notes.is_empty(),
        "nothing the host gave could be opened, and nobody is told"
    );
}

/// B still works under the old key after A has moved, on a file that a third computer made in between.
#[test]
fn work_on_a_file_that_came_too_late() {
    let (p, h) = (Place::new("late"), host());
    let (a, b, t) = (p.dir("a"), p.dir("b"), p.dir("t"));
    let (mut da, mut db, mut dt) = (add(&h, &a, 1), add(&h, &b, 2), add(&h, &t, 3));
    sync(&h, &mut [&mut da, &mut db, &mut dt]);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    fs::write(t.join("late"), "made too late").unwrap();
    sync(&h, &mut [&mut dt, &mut db]);
    fs::write(b.join("late"), "work of a week").unwrap();
    sync(&h, &mut [&mut db]);
    assert!(!db.status.safe);
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(fs::read_to_string(b.join("late")).unwrap(), "work of a week");
    assert_eq!(show(&a), show(&b));
}

/// B goes back to a moment before it moved to the new key, when it had a file that came too late to count.
#[test]
fn back_to_before_the_key_was_changed() {
    let (p, h) = (Place::new("before"), host());
    let (a, b, t) = (p.dir("a"), p.dir("b"), p.dir("t"));
    let (mut da, mut db, mut dt) = (add(&h, &a, 1), add(&h, &b, 2), add(&h, &t, 3));
    sync(&h, &mut [&mut da, &mut db, &mut dt]);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    fs::write(t.join("late"), "made too late").unwrap();
    sync(&h, &mut [&mut dt, &mut db]);
    let (then, before) = (db.time(), show(&b));
    *h.time.lock().unwrap() += 100;
    db.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert!(!b.join("late").exists());
    db.rewind(then).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&b), before);
    assert_eq!(show(&a), before);
}

/// B is gone after its files were called safe. While the host's clock was behind, C came, and the host said nothing about
/// the days in which B wrote. C must not take the number of B, or what one of them said is never heard.
#[test]
fn a_new_computer_while_the_hosts_clock_was_behind() {
    for behind in [6, 20, 300_u64] {
        for off in [0, 9, -300_i64] {
            if behind as i64 == -off {
                continue; // both are wrong in the same way, and nobody can tell
            }
            let (p, h) = (Place::new(&format!("behind{behind}{off}")), host());
            pass(&h, 500 * DAY);
            let with_few = |salt: u64| Outside { numbers: 3, ..outside(&h, salt) };
            let mut db = Drive::create(&p.dir("b"), keys(8), with_few(2)).unwrap().0;
            fs::write(p.dir("b").join("from b"), "b").unwrap();
            sync(&h, &mut [&mut db]);
            assert!(db.status.safe);
            *h.time.lock().unwrap() -= behind * DAY;
            for salt in 3..9 {
                let time = h.clone();
                let clock = Box::new(move || {
                    (time.time.lock().unwrap().saturating_add_signed(off * DAY as i64)) + behind * DAY
                });
                let c = p.dir(&format!("c{salt}"));
                let dc = Drive::create(&c, keys(8), Outside { clock, ..with_few(salt) }).unwrap().0;
                assert_ne!(dc.computer(), db.computer(), "{behind} days behind, its own clock off by {off}");
            }
        }
    }
}

/// Every lane says from its first block on what lets it go. That is made from something only this computer has. It is in its notes and in
/// nothing that the host got, also not inside what is sealed there.
#[test]
fn what_lets_a_lane_go_never_leaves_the_computer() {
    let (p, h) = (Place::new("remover"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 3);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    for _ in 0..3 {
        sync(&h, &mut [&mut da, &mut db]);
        pass(&h, DAY);
    }
    let journals = [&a, &b].map(|d| fs::read(d.join(".allodial-drive/journal")).unwrap());
    let opens = |x: &[u8], name: &Name, goes: &[u8; 32]| {
        sha256(&th("allodial-suite/v0/lane-remover", &[x, name])) == *goes || sha256(x) == *goes
    };
    let (mut plain, mut seen) = (vec![], [0; 2]);
    let lanes = h.lanes.lock().unwrap();
    for (d, i) in [(&da, 0), (&db, 1)] {
        for day in 1_800_000_000 / DAY..1_800_000_000 / DAY + 4 {
            let lane = Lane::new(&[1; 32], d.computer(), day);
            let Some(l) = lanes.get(&lane.name) else { continue };
            seen[i] += 1;
            let here = |j: &Vec<u8>| j.windows(32).filter(|x| opens(x, &lane.name, &l.goes)).count();
            assert_eq!([here(&journals[i]), here(&journals[1 - i])], [1, 0], "in the notes of this computer, once");
            plain.extend(l.blocks.iter().map(|(n, b)| lane.open(*n, b).unwrap()));
            plain.extend(l.blocks.values().cloned());
        }
    }
    assert!(seen.iter().all(|n| *n > 1), "{seen:?}");
    plain.extend(h.pieces.lock().unwrap().values().cloned());
    let one = Lane::new(&[1; 32], da.computer(), 1_800_000_000 / DAY).name;
    let two = Lane::new(&[1; 32], db.computer(), 1_800_000_000 / DAY).name;
    for x in plain.iter().flat_map(|b| b.windows(32)) {
        assert!(!opens(x, &one, &lanes[&one].goes) && !opens(x, &two, &lanes[&two].goes));
    }
}

/// Somebody has the key from another computer and begins the lanes of the next days before their owner does.
#[test]
fn a_thief_who_begins_the_next_lanes_first() {
    for (name, secret, block) in
        [("begun", None, true), ("begun-rubbish", None, false), ("begun-other", Some([8; 32]), true)]
    {
        begun_by_a_thief(name, secret, block);
    }
}

fn begun_by_a_thief(name: &str, secret: Option<[u8; 32]>, right: bool) {
    let (p, h) = (Place::new(name), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 2);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let was = da.computer();
    for day in 1..5 {
        let lane = Lane::new(&[1; 32], was, *h.time.lock().unwrap() / DAY + day);
        let by = By { secret: secret.unwrap_or(lane.secret), goes: [9; 32] };
        let block = if right { lane.seal(0, [3; 24], b"") } else { vec![5; BLOCK] };
        h.put_block(lane.name, by, 0, &block).unwrap();
        // Once a computer has begun a lane, the thief can't add to it, whatever number they try.
        if day == 1 {
            let today = Lane::new(&[1; 32], was, *h.time.lock().unwrap() / DAY);
            assert_eq!(
                h.put_block(today.name, By { secret: today.secret, goes: [9; 32] }, 9999, &block),
                Ok(Put::Others)
            );
        }
    }
    for i in 0..4 {
        pass(&h, DAY);
        fs::write(a.join(format!("day{i}")), format!("day {i}")).unwrap();
        sync(&h, &mut [&mut da, &mut db]);
        assert_eq!(show(&a), show(&b), "on day {i}");
    }
    assert!(da.computer() != was && da.status.safe, "{:?}", da.status);
}

/// The same just before the key is replaced, which has to be said in a lane of the old one first.
#[test]
fn a_thief_who_begins_the_lane_in_which_the_key_is_replaced() {
    let (p, h) = (Place::new("begun-over"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 2);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    pass(&h, DAY);
    for c in [da.computer(), db.computer()] {
        let lane = Lane::new(&[1; 32], c, *h.time.lock().unwrap() / DAY);
        h.put_block(lane.name, By { secret: lane.secret, goes: [9; 32] }, 0, &[5; BLOCK]).unwrap();
    }
    da.next_generation(&keys(2)).unwrap();
    db.next_generation(&keys(2)).unwrap();
    fs::write(a.join("new"), "x").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!((show(&a), show(&b).len()), (show(&b), 3));
}

/// Where Drive notes the keys from before there is something else already. It takes the next place for that, and if there is none left,
/// nobody could open the older files with the new key alone.
#[test]
fn nothing_goes_over_if_the_keys_from_before_cant_be_noted() {
    let (p, h) = (Place::new("planted"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 2);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    let name = |n: u8| {
        let more = [n];
        let what: &[&[u8]] = if n == 0 { &[&[2; 32]] } else { &[&[2; 32], &more] };
        th("allodial-suite/v0/mark-name", what)
    };
    (0..OVER).for_each(|n| _ = h.put_piece(name(n), b"something else").unwrap());
    let e = da.next_generation(&keys(2)).unwrap_err();
    assert!(e.to_string().contains("keys from before"), "{e}");
    assert_eq!(da.roots(), &keys(1)[..], "it goes on under the old one");
    // Only the first one is taken now.
    (1..OVER).for_each(|n| _ = h.pieces.lock().unwrap().remove(&name(n)));
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    let mut db = Drive::create(&b, vec![[2; 32]], outside(&h, 2)).unwrap().0;
    sync(&h, &mut [&mut db]);
    assert_eq!(show(&a), show(&b));
}

/// Without a random source there would be a lane that anybody can have deleted.
#[test]
fn no_lane_begins_without_a_random_source() {
    let (p, h) = (Place::new("no-dice"), host());
    let mut out = outside(&h, 1);
    out.random = Box::new(|b| b.fill(7));
    let made = Drive::create(&p.dir("a"), keys(1), out);
    assert!(made.is_err() || h.lanes.lock().unwrap().is_empty());
    assert!(h.lanes.lock().unwrap().is_empty());
}

const WORDS: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

/// What `keys::from_app` makes of an answer with the generations up to `newest`, and what typed words give. That both have the same keys is
/// tested in keys.rs.
fn both_ways(newest: u32) -> [Vec<Key>; 2] {
    [newest, 15].map(|n| from_words(WORDS, n).unwrap().into_iter().map(|k| k.1).collect())
}

/// It makes no difference which way somebody came in, also after the everyday key was replaced.
#[test]
fn through_the_app_and_with_the_words() {
    for app_first in [true, false] {
        let (p, h) = (Place::new(if app_first { "app-first" } else { "words-first" }), host());
        let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
        files(&a, 3);
        let ways = |newest| {
            let [app, words] = both_ways(newest);
            if app_first {
                [app, words]
            } else {
                [words, app]
            }
        };
        let [one, other] = ways(0);
        let mut da = Drive::create(&a, one.clone(), outside(&h, 1)).unwrap().0;
        sync(&h, &mut [&mut da]);
        let mut db = Drive::create(&b, other, outside(&h, 2)).unwrap().0;
        sync(&h, &mut [&mut da, &mut db]);
        assert_eq!((show(&b).len(), show(&a)), (3, show(&b)));
        drop(da);
        // The folder itself opens with either as well.
        let mut da = Drive::open(&a, &ways(0)[1], outside(&h, 3)).unwrap();

        let later = &both_ways(1)[0];
        da.next_generation(later).unwrap();
        db.next_generation(later).unwrap();
        fs::write(a.join("new"), "under the later key").unwrap();
        sync(&h, &mut [&mut da, &mut db]);
        let mut dc = Drive::create(&c, ways(1)[1].clone(), outside(&h, 4)).unwrap().0;
        sync(&h, &mut [&mut da, &mut db, &mut dc]);
        assert_eq!((show(&c).len(), show(&c), show(&b)), (4, show(&a), show(&a)));
        assert_eq!(dc.roots().last(), Some(&later[1]));
    }
}

/// Somebody stole the everyday key of the first generation. With it they can make every key of that one, also one that was never used, as
/// from before a seed was added. They leave something at the host that says it is in use. The key was replaced, so nobody goes to theirs.
#[test]
fn a_key_of_an_earlier_generation_is_never_the_newest() {
    let (p, h) = (Place::new("earlier"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    files(&a, 2);
    let (first, theirs, later) = ([1; 32], [7; 32], [2; 32]);
    let mut da = Drive::create(&a, vec![first], outside(&h, 1)).unwrap().0;
    sync(&h, &mut [&mut da]);
    da.next_generation(&[first, later]).unwrap();
    sync(&h, &mut [&mut da]);
    let at = |what, k: &Key| th(what, &[k]);
    let says = seal_salted(&at("allodial-suite/v0/mark-key", &theirs), b"in use");
    h.put_piece(at("allodial-suite/v0/mark-name", &theirs), &says).unwrap();
    let mut db = Drive::create(&b, vec![first, theirs, later], outside(&h, 2)).unwrap().0;
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!((db.roots().last(), show(&b)), (Some(&later), show(&a)));
}

/// Notes from another version are named as that, and not as belonging to another key. Nothing is changed.
#[test]
fn notes_from_another_version() {
    let (p, h) = (Place::new("old-notes"), host());
    let a = p.dir("a");
    files(&a, 2);
    drop(add(&h, &a, 1));
    let key = a.join(".allodial-drive/key");
    let now = fs::read(&key).unwrap();
    for before in [&now[8..], b"", b"notes 1\n"] {
        fs::write(&key, before).unwrap();
        let e = Drive::open(&a, &keys(8), outside(&h, 2)).err().unwrap();
        assert!(e.to_string().contains("another version"), "{e}");
        assert_eq!(show(&a).len(), 2);
    }
    fs::write(&key, now).unwrap();
    Drive::open(&a, &keys(8), outside(&h, 2)).unwrap();
}
