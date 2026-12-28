//! One thing going wrong at a time.

use std::collections::BTreeMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use suite_core::drive::{Drive, Found, Outside};
use suite_core::host::MemoryHost;
use suite_core::Fail;

const DAY: u64 = 86_400;

struct Place(PathBuf);

impl Place {
    fn new(name: &str) -> Place {
        let shm = Path::new("/dev/shm");
        let base = if shm.is_dir() { shm.to_path_buf() } else { std::env::temp_dir() };
        let p = base.join(format!("allodial-case-{}-{name}", std::process::id()));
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

fn outside(h: &Arc<MemoryHost>, salt: u64) -> Outside {
    let (time, mut n) = (h.clone(), salt << 32);
    Outside {
        numbers: 64,
        host: h.clone(),
        random: Box::new(move |b| {
            for c in b.chunks_mut(8) {
                n += 1;
                c.copy_from_slice(&suite_core::crypto::sha256(&n.to_be_bytes())[..c.len()]);
            }
        }),
        clock: Box::new(move || *time.time.lock().unwrap()),
    }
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

fn show(dir: &Path) -> BTreeMap<String, Vec<u8>> {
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
                out.insert(name, fs::read(p).unwrap());
            }
        }
    }
    out
}

fn some_files(dir: &Path) {
    fs::create_dir_all(dir.join("letters")).unwrap();
    fs::write(dir.join("letters/one.txt"), "one").unwrap();
    fs::write(dir.join("letters/two.txt"), "two").unwrap();
    fs::write(dir.join("photo.jpg"), vec![7; 2_500_000]).unwrap();
    fs::write(dir.join("empty"), "").unwrap();
}

#[test]
fn a_thief_deletes_everything() {
    let (p, h) = (Place::new("thief"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let before = show(&a);
    assert_eq!(before.len(), 4);
    assert_eq!(before, show(&b));
    let when = *h.time.lock().unwrap();
    *h.time.lock().unwrap() += 1000;

    for f in before.keys() {
        fs::remove_file(b.join(f)).unwrap();
    }
    sync(&h, &mut [&mut db, &mut da]);
    assert!(show(&a).is_empty());

    assert_eq!(da.rewind(when).unwrap(), 4);
    da.next_generation(&keys(2)).unwrap();
    sync(&h, &mut [&mut da]);
    assert_eq!(show(&a), before);

    // The thief goes on, and nobody hears it.
    fs::write(b.join("letters/one.txt"), "ruined").unwrap();
    sync(&h, &mut [&mut db, &mut da]);
    assert_eq!(show(&a), before);

    // The other computers follow with the words, and a new one finds the right generation by itself.
    let c = p.dir("c");
    let mut dc = add(&h, &c, 3);
    sync(&h, &mut [&mut dc, &mut da]);
    assert_eq!(show(&c), before);
    fs::write(c.join("new"), "new").unwrap();
    sync(&h, &mut [&mut dc, &mut da]);
    assert_eq!(show(&a), show(&c));
    assert_eq!((da.roots(), dc.roots()), (&keys(2)[..], &keys(2)[..]));
    // Whoever finds the disk of one finds no key on it.
    for dir in [&a, &c] {
        for f in fs::read_dir(dir.join(".allodial-drive")).unwrap().map(|f| f.unwrap().path()).filter(|f| f.is_file()) {
            let there = fs::read(&f).unwrap();
            assert!(!there.windows(32).any(|w| keys(8).iter().any(|k| w == k)), "{f:?}");
        }
    }

    // It also survives a restart.
    drop(da);
    let mut da = Drive::open(&a, &keys(8), outside(&h, 4)).unwrap();
    fs::write(c.join("newer"), "newer").unwrap();
    sync(&h, &mut [&mut dc, &mut da]);
    assert_eq!(show(&a), show(&c));
}

#[test]
fn the_host_loses_pieces() {
    let (p, h) = (Place::new("pieces"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    assert!(da.status.safe, "{:?}", da.status);
    let all = h.pieces.lock().unwrap().clone();
    h.pieces.lock().unwrap().clear();
    *h.time.lock().unwrap() += DAY;
    sync(&h, &mut [&mut da]);
    let now = h.pieces.lock().unwrap().clone();
    let lost = all.keys().filter(|k| !now.contains_key(*k)).count();
    assert_eq!(lost, 0, "{lost} of {} pieces are still gone", all.len());
    let mut db = add(&h, &b, 2);
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a), show(&b));
}

#[test]
fn the_host_damages_every_piece() {
    let (p, h) = (Place::new("damage"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let mut da = add(&h, &a, 1);
    sync(&h, &mut [&mut da]);
    h.pieces.lock().unwrap().values_mut().for_each(|b| b[100] ^= 1);
    let mut db = add(&h, &b, 2);
    sync(&h, &mut [&mut db, &mut da]);
    assert_eq!(show(&a), show(&b), "{:?} {:?}", da.status, db.status);
    assert!(da.status.safe && db.status.safe);
}

#[test]
fn a_folder_that_cannot_be_read_is_not_a_deleted_one() {
    let (p, h) = (Place::new("unreadable"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let before = show(&b);
    let set = |mode| fs::set_permissions(a.join("letters"), fs::Permissions::from_mode(mode)).unwrap();
    set(0);
    if fs::read_dir(a.join("letters")).is_ok() {
        return set(0o755); // running as root, who can read everything
    }
    sync(&h, &mut [&mut da, &mut db]);
    let waiting = da.status.waiting.clone();
    set(0o755);
    assert_eq!(show(&b), before);
    assert!(!da.status.safe && waiting.contains_key(&b"letters"[..]), "{waiting:?}");
    sync(&h, &mut [&mut da, &mut db]);
    assert!(da.status.safe);
}

#[test]
fn a_disk_that_is_not_there_deletes_nothing() {
    let (p, h) = (Place::new("unplugged"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    let before = show(&b);
    fs::rename(&a, p.0.join("away")).unwrap();
    fs::create_dir(&a).unwrap(); // an empty mount point
    assert!(matches!(da.round(), Err(Fail::Disk(_))));
    fs::remove_dir(&a).unwrap();
    assert!(matches!(da.round(), Err(Fail::Disk(_))));
    sync(&h, &mut [&mut db]);
    assert_eq!(show(&b), before);
    fs::rename(p.0.join("away"), &a).unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a), before);
}

#[test]
fn both_edit_the_same_file() {
    let (p, h) = (Place::new("both"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    fs::write(a.join("letters/one.txt"), "from a").unwrap();
    fs::write(b.join("letters/one.txt"), "from b").unwrap();
    sync(&h, &mut [&mut da, &mut db]);
    assert_eq!(show(&a), show(&b));
    let all: Vec<Vec<u8>> = show(&a).into_values().collect();
    assert_eq!(show(&a).len(), 5);
    assert!(all.contains(&b"from a".to_vec()) && all.contains(&b"from b".to_vec()));
}

#[test]
fn an_old_version_comes_back() {
    let (p, h) = (Place::new("history"), host());
    let (a, b) = (p.dir("a"), p.dir("b"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    for text in ["second", "third"] {
        fs::write(a.join("letters/one.txt"), text).unwrap();
        sync(&h, &mut [&mut da, &mut db]);
    }
    let history = db.history(b"letters/one.txt");
    assert_eq!(history.len(), 3);
    db.restore(history[0].0, history[0].1.id).unwrap();
    sync(&h, &mut [&mut db, &mut da]);
    assert_eq!(fs::read(a.join("letters/one.txt")).unwrap(), b"one");
    assert_eq!(da.history(b"letters/one.txt").len(), 4);
}

#[test]
fn half_a_year_away_and_wrong_words() {
    let (p, h) = (Place::new("away"), host());
    let (a, b, c) = (p.dir("a"), p.dir("b"), p.dir("c"));
    some_files(&a);
    let (mut da, mut db) = (add(&h, &a, 1), add(&h, &b, 2));
    sync(&h, &mut [&mut da, &mut db]);
    for i in 0..180 {
        *h.time.lock().unwrap() += DAY;
        fs::write(a.join(format!("day{}", i % 20)), format!("{i}")).unwrap();
        for _ in 0..3 {
            da.round().unwrap();
            da.tick().unwrap();
        }
    }
    fs::write(b.join("meanwhile"), "on b").unwrap();
    sync(&h, &mut [&mut db, &mut da]);
    assert_eq!(show(&a), show(&b));
    assert!(show(&a).contains_key("meanwhile"));
    let (_, found) = Drive::create(&c, vec![[99; 32]], outside(&h, 3)).unwrap();
    assert_eq!(found, Found::Nothing);
}

#[test]
fn a_folder_is_let_go_right_after_files_were_replaced() {
    let (p, h) = (Place::new("letgo"), host());
    let (one, two) = (p.dir("one"), p.dir("two"));
    let (mut a, mut b) = (add(&h, &one, 1), add(&h, &two, 2));
    let names: Vec<String> = (0..20).map(|n| format!("{n}.txt")).collect();
    names.iter().for_each(|n| fs::write(one.join(n), format!("first {n}")).unwrap());
    sync(&h, &mut [&mut a, &mut b]);
    names.iter().for_each(|n| fs::write(one.join(n), format!("second {n}")).unwrap());
    sync(&h, &mut [&mut a, &mut b]);
    drop(b);
    suite_core::drive::stop(&two).unwrap();
    let left = show(&two);
    assert_eq!(left.len(), 20, "{:?}", left.keys());
    assert!(names.iter().all(|n| left[n] == format!("second {n}").as_bytes()));
    assert!(!two.join(".allodial-drive").exists());
}
