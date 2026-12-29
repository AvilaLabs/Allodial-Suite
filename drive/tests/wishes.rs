//! What was asked for from another terminal happens once, whatever the host does in the meantime.

use allodial_drive::wishes::{carry_out, leave, Wish};
use allodial_drive::{now, outside};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::Arc;
use suite_core::crypto::{Key, Proof};
use suite_core::drive::Drive;
use suite_core::host::{Blocks, Have, Host, MemoryHost, Name, Put, Sheet};
use suite_core::{Fail, Result};

/// Answers this many times more, and then not at all. Below 0 it always answers.
struct Tired {
    real: MemoryHost,
    left: AtomicI32,
}

impl Tired {
    fn through<T>(&self, f: impl FnOnce(&MemoryHost) -> Result<T>) -> Result<T> {
        match self.left.load(Ordering::SeqCst) {
            0 => return Err(Fail::Host("doesn't answer".into())),
            n if n > 0 => self.left.store(n - 1, Ordering::SeqCst),
            _ => {}
        }
        f(&self.real)
    }
}

impl Host for Tired {
    fn now(&self) -> Result<u64> {
        self.through(|h| h.now())
    }
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        self.through(|h| h.put_block(lane, secret, number, block))
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.through(|h| h.get_blocks(lanes))
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.through(|h| h.put_common(sheet, number, block))
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.through(|h| h.get_common(sheets))
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.through(|h| h.put_piece(name, body))
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.through(|h| h.get_piece(name))
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.through(|h| h.have(names))
    }
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.through(|h| h.leave(pieces, go))
    }
}

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let p = PathBuf::from("/dev/shm").join(format!("allodial-wishes-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        Folder(p)
    }
    fn text(&self, name: &str) -> String {
        fs::read_to_string(self.0.join(name)).unwrap()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// So many that what is said about them doesn't fit into the row and needs the host.
const FILES: usize = 120;

fn keys() -> Vec<Key> {
    (1..=8).map(|g| [g; 32]).collect()
}

fn sync(h: &Tired, d: &mut Drive) {
    for _ in 0..12 {
        d.round().unwrap();
        d.tick().unwrap();
        *h.real.time.lock().unwrap() += 1;
    }
}

/// The host stops answering after every possible number of questions. In the end there is one new key and not two, and
/// everything is as it was before the theft.
#[test]
fn a_new_key_and_everything_back() {
    let mut in_between = 0;
    for left in 0..400 {
        let h = Arc::new(Tired { real: MemoryHost::default(), left: AtomicI32::new(-1) });
        *h.real.time.lock().unwrap() = now() - 3600;
        let f = Folder::new("back");
        let write = |what: &str| (0..FILES).for_each(|i| fs::write(f.0.join(format!("plan{i}")), what).unwrap());
        write("good");
        let mut d = Drive::create(&f.0, keys(), outside(h.clone())).unwrap().0;
        sync(&h, &mut d);
        *h.real.time.lock().unwrap() = now();
        write("ruined");
        sync(&h, &mut d);
        assert_eq!(f.text("plan0"), "ruined");
        leave(&f.0, &Wish::NewKey { to: None, when: Some(now() - 1800) }).unwrap();
        h.left.store(left, Ordering::SeqCst);
        let (done, later) = carry_out(&mut d, &f.0, &keys()).unwrap();
        h.left.store(-1, Ordering::SeqCst);
        assert!(done.is_empty() == later.is_some());
        in_between += u32::from(later.is_some() && d.generation() == 1);
        if later.is_some() {
            // It may have been turned off in between too.
            drop(d);
            d = Drive::open(&f.0, &keys(), outside(h.clone())).unwrap();
            d.round().unwrap();
            let (done, later) = carry_out(&mut d, &f.0, &keys()).unwrap();
            assert!(done.len() == 1 && later.is_none(), "{done:?} {later:?}");
        }
        sync(&h, &mut d);
        assert_eq!(d.generation(), 1, "after {left} answers");
        (0..FILES).for_each(|i| assert_eq!(f.text(&format!("plan{i}")), "good", "after {left} answers"));
        assert!(carry_out(&mut d, &f.0, &keys()).unwrap().0.is_empty(), "it is done once");
        if later.is_none() {
            println!("it takes {left} answers, and {in_between} times it was between the two");
            assert!(in_between > 0);
            return;
        }
    }
    panic!("it never ends");
}
