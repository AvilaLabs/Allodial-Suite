//! Everything a host keeps, as files.
//!
//! A lane is one file: the hash of its writer's secret, the hash of the secret that lets it go, then its blocks in order, all of the
//! same size. A sheet of a common lane is such a file in `common`, with zeros in the place of both, since it has no writer. A piece is
//! one file too, with the SHA-256 of its bytes at the end, since the host can't tell a damaged one otherwise. None of them is ever changed.
//!
//! A piece that somebody lets go has a second file with the time of that, and both are deleted when it was long enough ago. One that was
//! stored for a short time has an empty file in `soon` until somebody says that it stays. A lane that is let go has its time in
//! `lanes-leaving`. When it is deleted an empty file stays in `lanes-gone`, so nobody can begin it again. A piece that didn't match its
//! SHA-256 when it was read has an empty file in `damaged`. It counts as not there from then on, so whoever has it sends it again.

use std::collections::HashMap;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{sha256, th, Proof, BLOCK};
use suite_core::disk::move_new;
use suite_core::drive::hex;
use suite_core::host::{
    common_refuses, Blocks, By, Have, Host, LaneIs, Name, Put, Room, Sheet, DELETED, LEAVING, LEAVING_SOON, NO_NUMBER,
    NUMBERS,
};
use suite_core::{Fail, Result};

const ENTRY: u64 = 4 + BLOCK as u64;
/// What stands before the blocks.
const HEAD: u64 = 64;
/// The folder has what this program writes. Until the first release, one from before isn't read.
const FORMAT: &[u8] = b"allodial-host 3\n";
/// The most blocks in one answer, about 4 MB.
const LIMIT: usize = 4096;

pub struct DiskHost {
    root: PathBuf,
    /// Two requests about one name take turns.
    turns: Mutex<HashMap<Name, Arc<Mutex<()>>>>,
    next: AtomicU64,
    /// When it last looked for pieces whose time has come.
    swept: AtomicU64,
    /// The time of the clock when it last looked, and this host's own time then.
    age: Mutex<(u64, u64)>,
    /// Only for the place of one key among others.
    room: Option<Count>,
    _alone: fs::File,
}

/// How many bytes are in use, and how many are in pieces that somebody let go.
#[derive(Default)]
struct Count {
    used: AtomicU64,
    leaving: AtomicU64,
    limit: Option<u64>,
}

/// This much of the disk stays free, so that lanes can grow and things can be removed when no more pieces fit: 5 percent, and 1 GB at most.
const RESERVE: u64 = 1_000_000_000;

/// A clock can jump, and what waits for its 30 days would be gone at once. So however far it went since the last look, this is the
/// most that counts. A computer that is off for long keeps such things longer.
const MOST: u64 = 86_400;

/// How many bytes are free on the disk that has this folder, and how many it has.
pub fn free(p: &Path) -> Result<(u64, u64)> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(p.as_os_str().as_bytes()).map_err(|_| Fail::Disk("not a path".into()))?;
    // SAFETY: the struct is only numbers, and the call fills it or says that it didn't.
    let s = unsafe {
        let mut s: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(path.as_ptr(), &mut s) != 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        s
    };
    #[allow(clippy::unnecessary_cast)] // they have other types on other systems
    let (size, free, all) = (s.f_frsize as u64, s.f_bavail as u64, s.f_blocks as u64);
    Ok((size * free, size * all))
}

/// Tells a full disk apart from other trouble with it.
fn full(e: std::io::Error) -> Fail {
    match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => Fail::Full("has no room left on its disk".into()),
        _ => e.into(),
    }
}

impl DiskHost {
    /// Counts what is in use, takes no pieces beyond the limit, and keeps some of the disk free.
    pub fn open_counted(root: &Path, limit: Option<u64>) -> Result<DiskHost> {
        let mut h = DiskHost::open(root)?;
        let all = bytes_in(&root.join("lanes"))? + bytes_in(&root.join("common"))? + bytes_in(&root.join("pieces"))?;
        let mut leaving = 0;
        for f in fs::read_dir(root.join("leaving"))? {
            let mark = f?;
            let Some(name) = mark.file_name().to_str().and_then(name_of) else { continue };
            if since(&mark.path())?.is_some() {
                leaving += size(&h.path("pieces", &name))?;
            }
        }
        h.room = Some(Count { used: (all - leaving).into(), leaving: leaving.into(), limit });
        Ok(h)
    }

    pub fn open(root: &Path) -> Result<DiskHost> {
        for d in ["lanes", "lanes-leaving", "lanes-gone", "common", "pieces", "leaving", "soon", "damaged", "tmp"] {
            fs::create_dir_all(root.join(d))?;
        }
        let alone = suite_core::disk::alone(&root.join("lock"))?;
        let alone = alone.ok_or_else(|| Fail::Disk("another host is using this folder".into()))?;
        let format = root.join("format");
        match fs::read(&format) {
            Ok(b) if b == FORMAT => {}
            Err(e) if e.kind() == ErrorKind::NotFound && is_new(root)? => {
                let mut f = fs::File::create(root.join("tmp/format"))?;
                f.write_all(FORMAT)?;
                f.sync_all()?;
                fs::rename(root.join("tmp/format"), format)?;
                suite_core::disk::sync_folder(root)?;
            }
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
            _ => {
                return Err(Fail::Disk(
                    "this folder is from another version of the program, and this one can't read it. Begin with a new folder".into(),
                ))
            }
        }
        for f in fs::read_dir(root.join("tmp"))? {
            fs::remove_file(f?.path())?; // cut off while it was arriving
        }
        Ok(DiskHost {
            root: root.to_path_buf(),
            turns: Mutex::default(),
            next: AtomicU64::new(0),
            swept: AtomicU64::new(0),
            age: Mutex::new(age(root)?),
            room: None,
            _alone: alone,
        })
    }

    fn path(&self, kind: &str, name: &Name) -> PathBuf {
        let n = hex(name);
        self.root.join(kind).join(&n[..2]).join(&n[2..])
    }

    fn in_turn<T>(&self, name: &Name, f: impl FnOnce() -> Result<T>) -> Result<T> {
        let turn = {
            let mut t = self.turns.lock().unwrap_or_else(|e| e.into_inner());
            if t.len() > 1000 {
                t.retain(|_, m| Arc::strong_count(m) > 1);
            }
            t.entry(*name).or_default().clone()
        };
        let _mine = turn.lock().unwrap_or_else(|e| e.into_inner());
        f()
    }

    /// This host's own time, by which things go. It follows the clock, but not where that jumps.
    pub fn age(&self, clock: u64) -> u64 {
        let mut a = self.age.lock().unwrap_or_else(|e| e.into_inner());
        a.1 = match *a {
            (0, 0) => clock,
            (0, last) => last,
            (then, age) => age.saturating_add(clock.saturating_sub(then).min(MOST)),
        };
        a.0 = clock;
        a.1
    }

    /// Deletes what was let go long enough ago, by this host's own time.
    pub fn sweep(&self, now: u64) -> Result<()> {
        for f in fs::read_dir(self.root.join("leaving"))? {
            let mark = f?;
            let Some(name) = mark.file_name().to_str().and_then(name_of) else { continue };
            self.in_turn(&name, || {
                // It may have been taken back a moment ago.
                let Some(since) = since(&mark.path())? else { return Ok(()) };
                let soon = self.soon(&name).is_file();
                if now < since.saturating_add(if soon { LEAVING_SOON } else { LEAVING }) {
                    return Ok(());
                }
                let p = self.path("pieces", &name);
                let n = size(&p)?;
                if n > 0 {
                    gone(fs::remove_file(&p))?;
                    self.count(|c| _ = c.leaving.fetch_sub(n, Relaxed));
                    suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
                }
                gone(fs::remove_file(self.soon(&name)))?;
                gone(fs::remove_file(self.beside("damaged", &name)))?;
                gone(fs::remove_file(mark.path()))
            })?;
        }
        for f in fs::read_dir(self.root.join("lanes-leaving"))? {
            let mark = f?;
            let Some(name) = mark.file_name().to_str().and_then(name_of) else { continue };
            self.in_turn(&name, || {
                let Some(since) = since(&mark.path())? else { return Ok(()) };
                if now < since.saturating_add(LEAVING) {
                    return Ok(());
                }
                // If it stops in between, the lane is gone already and the next time deletes the rest.
                fs::File::create(self.beside("lanes-gone", &name))?.sync_all()?;
                suite_core::disk::sync_folder(&self.root.join("lanes-gone"))?;
                let p = self.path("lanes", &name);
                let n = size(&p)?;
                gone(fs::remove_file(&p))?;
                self.count(|c| _ = c.used.fetch_sub(n, Relaxed));
                gone(fs::remove_file(mark.path()))
            })?;
        }
        Ok(())
    }

    fn count(&self, f: impl FnOnce(&Count)) {
        if let Some(c) = &self.room {
            f(c);
        }
    }

    fn beside(&self, folder: &str, name: &Name) -> PathBuf {
        self.root.join(folder).join(hex(name))
    }

    fn is_gone(&self, name: &Name) -> bool {
        self.beside("lanes-gone", name).is_file()
    }

    /// Whether this lane is there, and this is what lets it go.
    fn lets_go(&self, name: &Name, secret: &[u8; 32]) -> Result<bool> {
        let Some(f) = open_if_there(&self.path("lanes", name))? else { return Ok(false) };
        let mut goes = [0; 32];
        if self.is_gone(name) || f.metadata()?.len() < HEAD {
            return Ok(false);
        }
        f.read_exact_at(&mut goes, 32)?;
        Ok(goes == sha256(secret))
    }

    fn sheet(&self, (day, sheet): Sheet) -> PathBuf {
        self.root.join("common").join(day.to_string()).join(sheet.to_string())
    }

    /// `refuses` gets the number after the last one.
    fn put_at(
        &self,
        p: &Path,
        head: [[u8; 32]; 2],
        number: u32,
        block: &[u8],
        refuses: impl Fn(u32) -> Option<Fail>,
    ) -> Result<Put> {
        if block.len() != BLOCK {
            return Err(Fail::Host("a block has one size only".into()));
        }
        let old = open_if_there(p)?;
        let there = old.as_ref().map_or(Ok(0), count)?;
        let next = match (&old, there) {
            (Some(f), 1..) => number_at(f, there - 1)?.saturating_add(1),
            _ => 0,
        };
        if let Some(why) = refuses(next) {
            return Err(why);
        }
        drop(old);
        Self::new_folder(p)?;
        let mut f = fs::File::options().read(true).append(true).create(true).open(p).map_err(full)?;
        let before = f.metadata()?.len();
        if before < HEAD {
            f.set_len(0)?;
            f.write_all(&head.concat()).map_err(full)?;
            suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
        } else {
            let mut there = [[0; 32]; 2];
            f.read_exact_at(there.as_flattened_mut(), 0)?;
            if there != head {
                return Ok(Put::Others);
            }
        }
        if there > 0 && number < next {
            let i = find(&f, number)?;
            let mut b = vec![0; BLOCK];
            f.read_exact_at(&mut b, HEAD + i * ENTRY + 4)?;
            f.sync_data()?; // the program may have been stopped between writing it and this
            return Ok(if number_at(&f, i)? == number && b == block { Put::Stored } else { Put::Taken });
        }
        f.set_len(HEAD + there * ENTRY)?;
        let written = f.write_all(&[&number.to_be_bytes()[..], block].concat()).and_then(|()| f.sync_data());
        if written.is_err() {
            // Nobody was told that it is there, so it must not look like it.
            f.set_len(HEAD + there * ENTRY)?;
        }
        let after = f.metadata()?.len();
        self.count(|c| {
            c.used.fetch_add(after, Relaxed);
            c.used.fetch_sub(before, Relaxed);
        });
        written.map_err(full)?;
        Ok(Put::Stored)
    }

    fn get_from(&self, lanes: impl Iterator<Item = (PathBuf, u32)>) -> Result<Blocks> {
        let (mut out, mut room) = (Blocks::default(), LIMIT);
        for (p, from) in lanes {
            let mut lane = Vec::new();
            if let Some(f) = open_if_there(&p)? {
                let first = find(&f, from)?;
                let all = (count(&f)? - first) as usize;
                let n = all.min(room);
                out.more = n < all;
                room -= n;
                let mut b = vec![0; n * ENTRY as usize];
                f.read_exact_at(&mut b, HEAD + first * ENTRY)?;
                for e in b.as_chunks::<{ ENTRY as usize }>().0 {
                    lane.push((u32::from_be_bytes(e[..4].try_into().expect("four")), e[4..].to_vec()));
                }
            }
            out.lanes.push(lane);
            if out.more {
                break;
            }
        }
        Ok(out)
    }

    fn mark(&self, name: &Name) -> PathBuf {
        self.root.join("leaving").join(hex(name))
    }

    fn soon(&self, name: &Name) -> PathBuf {
        self.root.join("soon").join(hex(name))
    }

    /// It is a piece like all others from here on.
    fn stays(&self, name: &Name) -> Result<()> {
        self.unmark(name)?;
        gone(fs::remove_file(self.soon(name)))
    }

    /// Nobody wants it to go any more.
    fn unmark(&self, name: &Name) -> Result<()> {
        let mark = self.mark(name);
        let counted = self.room.is_some() && since(&mark)?.is_some();
        gone(fs::remove_file(mark))?;
        if counted {
            let n = size(&self.path("pieces", name))?;
            self.count(|c| {
                c.used.fetch_add(n, Relaxed);
                c.leaving.fetch_sub(n, Relaxed);
            });
        }
        Ok(())
    }

    /// The bytes of a piece, if they are what was stored.
    fn read_piece(&self, name: &Name) -> Result<Option<Vec<u8>>> {
        let Some(mut f) = open_if_there(&self.path("pieces", name))? else { return Ok(None) };
        let mut b = Vec::new();
        f.read_to_end(&mut b)?;
        let mark = self.beside("damaged", name);
        let good = b.len() >= 32 && sha256(&b[..b.len() - 32]) == b[b.len() - 32..];
        if good != !mark.is_file() {
            // It may only have been read wrongly, so the next time counts again.
            if good {
                gone(fs::remove_file(mark))?;
            } else {
                let _ = fs::write(mark, []); // if there is no room, the next time finds out again
            }
        }
        b.truncate(b.len().saturating_sub(32));
        Ok(good.then_some(b))
    }

    /// Whether there is room for so many bytes more. They count as used from then on.
    fn take_room(&self, n: u64) -> Result<()> {
        let Some(c) = &self.room else { return Ok(()) };
        let (free, all) = free(&self.root)?;
        if free < n + RESERVE.min(all / 20) {
            return Err(Fail::Full("has no room left on its disk".into()));
        }
        let used = c.used.fetch_add(n, Relaxed) + n;
        if c.limit.is_some_and(|l| used > l || used + c.leaving.load(Relaxed) > l + l / 4) {
            c.used.fetch_sub(n, Relaxed);
            return Err(Fail::Full("has no room left for this key".into()));
        }
        Ok(())
    }

    fn put(&self, name: Name, body: &[u8], soon: bool) -> Result<Put> {
        self.in_turn(&name, || {
            let p = self.path("pieces", &name);
            if let Some(there) = self.read_piece(&name)? {
                if there != body {
                    return Ok(Put::Taken);
                }
                if soon {
                    self.unmark(&name)?;
                } else {
                    self.stays(&name)?;
                }
                // The program may have been stopped before this the last time.
                suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
                return Ok(Put::Stored);
            }
            // A damaged one is replaced by what comes now, and until then it stays as it is.
            let (again, damaged) = (p.is_file(), size(&p)?);
            // Marks from before must not take the new one with them.
            self.stays(&name)?;
            let n = body.len() as u64 + 32;
            self.take_room(n)?;
            let tmp = self.root.join("tmp").join(self.next.fetch_add(1, Relaxed).to_string());
            let stored = self.store(&p, &tmp, name, body, soon, again);
            if stored.is_err() {
                self.count(|c| _ = c.used.fetch_sub(n, Relaxed));
                gone(fs::remove_file(&tmp))?; // or a full disk stays full
            } else if again {
                self.count(|c| _ = c.used.fetch_sub(damaged, Relaxed));
                gone(fs::remove_file(self.beside("damaged", &name)))?;
            }
            stored?;
            suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
            Ok(Put::Stored)
        })
    }

    fn store(&self, p: &Path, tmp: &Path, name: Name, body: &[u8], soon: bool, again: bool) -> Result<()> {
        if soon {
            fs::write(self.soon(&name), []).map_err(full)?;
        }
        Self::new_folder(p)?;
        let mut f = fs::File::create(tmp).map_err(full)?;
        f.write_all(body).and_then(|()| f.write_all(&sha256(body))).and_then(|()| f.sync_all()).map_err(full)?;
        match again {
            true => fs::rename(tmp, p).map_err(full),
            false => move_new(tmp, p).map(|_| ()),
        }
    }

    /// Deletes a copy at once. Only for pieces that are kept somewhere else, and somebody has to have made sure of that.
    pub(crate) fn drop_copy(&self, name: &Name) -> Result<u64> {
        self.in_turn(name, || {
            self.stays(name)?;
            let p = self.path("pieces", name);
            let n = size(&p)?;
            gone(fs::remove_file(p))?;
            self.count(|c| _ = c.used.fetch_sub(n, Relaxed));
            Ok(n)
        })
    }

    fn new_folder(p: &Path) -> Result<()> {
        let up = p.parent().expect("inside a folder");
        if !up.is_dir() {
            fs::create_dir_all(up).map_err(full)?;
            suite_core::disk::sync_folder(up.parent().expect("inside a folder"))?;
        }
        Ok(())
    }
}

/// Nothing was ever written there.
fn is_new(root: &Path) -> Result<bool> {
    for d in ["lanes", "common", "pieces"] {
        if fs::read_dir(root.join(d))?.next().is_some() {
            return Ok(false);
        }
    }
    Ok(true)
}

fn name_of(hex: &str) -> Option<Name> {
    let mut n = [0; 32];
    for (i, b) in n.iter_mut().enumerate() {
        *b = u8::from_str_radix(hex.get(2 * i..2 * i + 2)?, 16).ok()?;
    }
    (hex.len() == 64).then_some(n)
}

/// How long a file is, or 0 if it isn't there.
fn size(p: &Path) -> Result<u64> {
    match fs::metadata(p) {
        Ok(m) => Ok(m.len()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(0),
        Err(e) => Err(e.into()),
    }
}

/// What was written down of this host's own time. Without it that is the last time something was let go, so that nothing goes early.
fn age(root: &Path) -> Result<(u64, u64)> {
    if let Ok(Ok(b)) = fs::read(root.join("age")).map(<[u8; 16]>::try_from) {
        let half = |i: usize| u64::from_be_bytes(b[i..i + 8].try_into().expect("8 bytes"));
        return Ok((half(0), half(8)));
    }
    let mut last = 0;
    for d in ["leaving", "lanes-leaving"] {
        for f in fs::read_dir(root.join(d))? {
            last = last.max(since(&f?.path())?.unwrap_or(0));
        }
    }
    Ok((0, last))
}

/// All files in the folders of a folder.
fn bytes_in(p: &Path) -> Result<u64> {
    let mut n = 0;
    for d in fs::read_dir(p)? {
        for f in fs::read_dir(d?.path())? {
            n += f?.metadata()?.len();
        }
    }
    Ok(n)
}

/// Writes down since when something is let go. What was cut off doesn't stay.
fn write_since(mark: &Path, now: u64) -> Result<()> {
    fs::write(mark, now.to_be_bytes()).map_err(|e| {
        let _ = fs::remove_file(mark);
        full(e)
    })
}

/// When a piece was let go, if it was. A time that was cut off while it was written counts as no time.
fn since(mark: &Path) -> Result<Option<u64>> {
    match fs::read(mark) {
        Ok(b) => Ok(b.try_into().ok().map(u64::from_be_bytes)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// It doesn't matter if it wasn't there.
fn gone(r: std::io::Result<()>) -> Result<()> {
    match r {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// How many whole blocks a lane has. A block that was cut off while it was written doesn't count.
fn count(f: &fs::File) -> Result<u64> {
    Ok(f.metadata()?.len().saturating_sub(HEAD) / ENTRY)
}

fn number_at(f: &fs::File, i: u64) -> Result<u32> {
    let mut n = [0; 4];
    f.read_exact_at(&mut n, HEAD + i * ENTRY)?;
    Ok(u32::from_be_bytes(n))
}

/// The first block with this number or a later one.
fn find(f: &fs::File, number: u32) -> Result<u64> {
    let (mut low, mut high) = (0, count(f)?);
    while low < high {
        let mid = (low + high) / 2;
        if number_at(f, mid)? < number {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    Ok(low)
}

fn open_if_there(p: &Path) -> Result<Option<fs::File>> {
    match fs::File::open(p) {
        Ok(f) => Ok(Some(f)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

impl Host for DiskHost {
    fn how(&self) -> Result<Room> {
        let (free, all) = free(&self.root)?;
        let mut r = Room { time: self.now()?, free: Some(free), ..Default::default() };
        if let Some(c) = &self.room {
            (r.used, r.leaving, r.limit) = (c.used.load(Relaxed), c.leaving.load(Relaxed), c.limit);
            let free = free.saturating_sub(RESERVE.min(all / 20));
            // Somebody with a limit needn't know how much room the others have left.
            r.free = Some(r.limit.map_or(free, |l| free.min(l.saturating_sub(r.used))));
        }
        Ok(r)
    }

    fn now(&self) -> Result<u64> {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
        let now = t.map_err(|_| Fail::Host("the clock is wrong".into()))?.as_secs();
        if now.abs_diff(self.swept.load(Relaxed)) > 3600 && self.swept.swap(now, Relaxed) != now {
            let age = self.age(now);
            // A full disk can't take this, and still has to be swept.
            let _ =
                suite_core::disk::write_whole(&self.root.join("age"), &[now.to_be_bytes(), age.to_be_bytes()].concat());
            self.sweep(age)?;
        }
        Ok(now)
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.in_turn(&lane, || {
            if self.is_gone(&lane) {
                return Err(Fail::Host(DELETED.into()));
            }
            self.put_at(&self.path("lanes", &lane), [sha256(&by.secret), by.goes], number, block, |_| {
                (number >= NUMBERS).then(|| Fail::Host(NO_NUMBER.into()))
            })
        })
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.get_from(lanes.iter().map(|(name, from)| (self.path("lanes", name), *from)))
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        let now = self.now()?;
        self.in_turn(&th("allodial-suite/v0/common", &[&sheet.0.to_be_bytes(), &[sheet.1]]), || {
            self.put_at(&self.sheet(sheet), [[0; 32]; 2], number, block, |next| {
                common_refuses(now, sheet, number, next)
            })
        })
    }

    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.get_from(sheets.iter().map(|(s, from)| (self.sheet(*s), *from)))
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.put(name, body, false)
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.put(name, body, true)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.read_piece(&name)
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        let how = |n| match self.path("pieces", n).is_file() {
            true if self.beside("damaged", n).is_file() => Have::No,
            true if self.mark(n).is_file() => Have::Leaving,
            true if self.soon(n).is_file() => Have::Soon,
            true => Have::Yes,
            false => Have::No,
        };
        Ok(names.iter().map(how).collect())
    }

    fn shows(&self, salt: &[u8; 32], names: &[Name]) -> Result<Vec<Option<[u8; 32]>>> {
        let show = |n: &Name| {
            let there = self.read_piece(n)?.filter(|_| !self.mark(n).is_file());
            Ok(there.map(|b| sha256(&[&salt[..], &b].concat())))
        };
        names.iter().map(show).collect()
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        let now = self.age(self.now()?);
        for name in pieces.iter().map(Proof::name) {
            self.in_turn(&name, || {
                let mark = self.mark(&name);
                if !go {
                    return self.stays(&name);
                }
                let n = size(&self.path("pieces", &name))?;
                if n > 0 && since(&mark)?.is_none() {
                    write_since(&mark, now)?;
                    self.count(|c| {
                        c.used.fetch_sub(n, Relaxed);
                        c.leaving.fetch_add(n, Relaxed);
                    });
                }
                Ok(())
            })?;
        }
        suite_core::disk::sync_folder(&self.root.join("soon"))?;
        suite_core::disk::sync_folder(&self.root.join("leaving"))
    }

    fn leave_lanes(&self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
        let now = self.age(self.now()?);
        let mut may = Vec::new();
        for (name, secret) in lanes {
            may.push(self.in_turn(name, || {
                let mark = self.beside("lanes-leaving", name);
                if !self.lets_go(name, secret)? {
                    return Ok(false);
                }
                if !go {
                    gone(fs::remove_file(mark))?;
                } else if since(&mark)?.is_none() {
                    write_since(&mark, now)?;
                }
                Ok(true)
            })?);
        }
        suite_core::disk::sync_folder(&self.root.join("lanes-leaving"))?;
        Ok(may)
    }

    fn how_lanes(&self, names: &[Name]) -> Result<Vec<LaneIs>> {
        let now = self.now()?;
        let behind = now.saturating_sub(self.age(now)); // whoever asks goes by the clock
        let how = |n| {
            self.in_turn(n, || {
                Ok(if self.is_gone(n) {
                    LaneIs::Gone
                } else if !self.path("lanes", n).is_file() {
                    LaneIs::No
                } else {
                    since(&self.beside("lanes-leaving", n))?.map_or(LaneIs::There, |t| LaneIs::Leaving(t + behind))
                })
            })
        };
        names.iter().map(how).collect()
    }
}
