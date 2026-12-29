//! Everything a host keeps, as files.
//!
//! A lane is one file: the hash of its writer's secret, then its blocks in order, all of the same size. A sheet of a common lane is
//! such a file in `common`, with zeros in the place of the hash, since it has no writer. A
//! piece is one file too. Neither is ever changed. A piece that somebody lets go has a second file with the time of
//! that, and both are deleted when it was long enough ago. One that was stored for a short time has an empty file in
//! `soon` until somebody says that it stays.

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
use suite_core::host::{common_refuses, Blocks, Have, Host, Name, Put, Sheet, LEAVING, LEAVING_SOON};
use suite_core::{Fail, Result};

const ENTRY: u64 = 4 + BLOCK as u64;
/// The most blocks in one answer, about 4 MB.
const LIMIT: usize = 4096;

pub struct DiskHost {
    root: PathBuf,
    /// Two requests about one name take turns.
    turns: Mutex<HashMap<Name, Arc<Mutex<()>>>>,
    next: AtomicU64,
    /// When it last looked for pieces whose time has come.
    swept: AtomicU64,
    _alone: fs::File,
}

impl DiskHost {
    pub fn open(root: &Path) -> Result<DiskHost> {
        for d in ["lanes", "common", "pieces", "leaving", "soon", "tmp"] {
            fs::create_dir_all(root.join(d))?;
        }
        let alone = fs::File::create(root.join("lock"))?;
        alone.try_lock().map_err(|_| Fail::Disk("another host is using this folder".into()))?;
        for f in fs::read_dir(root.join("tmp"))? {
            fs::remove_file(f?.path())?; // cut off while it was arriving
        }
        Ok(DiskHost {
            root: root.to_path_buf(),
            turns: Mutex::default(),
            next: AtomicU64::new(0),
            swept: AtomicU64::new(0),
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

    /// Deletes what was let go long enough ago.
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
                gone(fs::remove_file(&p))?;
                suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
                gone(fs::remove_file(self.soon(&name)))?;
                gone(fs::remove_file(mark.path()))
            })?;
        }
        Ok(())
    }

    fn sheet(&self, (day, sheet): Sheet) -> PathBuf {
        self.root.join("common").join(day.to_string()).join(sheet.to_string())
    }

    /// `refuses` gets the number after the last one.
    fn put_at(
        &self,
        p: &Path,
        writer: [u8; 32],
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
        let mut f = fs::File::options().read(true).append(true).create(true).open(p)?;
        if f.metadata()?.len() < 32 {
            f.set_len(0)?;
            f.write_all(&writer)?;
            suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
        } else {
            let mut w = [0; 32];
            f.read_exact_at(&mut w, 0)?;
            if w != writer {
                return Err(Fail::Host("not the writer of this lane".into()));
            }
        }
        if there > 0 && number < next {
            let i = find(&f, number)?;
            let mut b = vec![0; BLOCK];
            f.read_exact_at(&mut b, 32 + i * ENTRY + 4)?;
            return Ok(if number_at(&f, i)? == number && b == block { Put::Stored } else { Put::Taken });
        }
        f.set_len(32 + there * ENTRY)?;
        f.write_all(&[&number.to_be_bytes()[..], block].concat())?;
        f.sync_data()?;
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
                f.read_exact_at(&mut b, 32 + first * ENTRY)?;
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
        gone(fs::remove_file(self.mark(name)))?;
        gone(fs::remove_file(self.soon(name)))
    }

    fn put(&self, name: Name, body: &[u8], soon: bool) -> Result<Put> {
        self.in_turn(&name, || {
            let p = self.path("pieces", &name);
            if let Some(mut f) = open_if_there(&p)? {
                let mut there = Vec::new();
                f.read_to_end(&mut there)?;
                if there != body {
                    return Ok(Put::Taken);
                }
                if soon {
                    gone(fs::remove_file(self.mark(&name)))?;
                } else {
                    self.stays(&name)?;
                }
                return Ok(Put::Stored);
            }
            // Marks from before must not take the new one with them.
            self.stays(&name)?;
            if soon {
                fs::write(self.soon(&name), [])?;
            }
            Self::new_folder(&p)?;
            let n = self.next.fetch_add(1, Relaxed);
            let tmp = self.root.join("tmp").join(n.to_string());
            let mut f = fs::File::create(&tmp)?;
            f.write_all(body)?;
            f.sync_all()?;
            move_new(&tmp, &p)?;
            suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
            Ok(Put::Stored)
        })
    }

    fn new_folder(p: &Path) -> Result<()> {
        let up = p.parent().expect("inside a folder");
        if !up.is_dir() {
            fs::create_dir_all(up)?;
            suite_core::disk::sync_folder(up.parent().expect("inside a folder"))?;
        }
        Ok(())
    }
}

fn name_of(hex: &str) -> Option<Name> {
    let mut n = [0; 32];
    for (i, b) in n.iter_mut().enumerate() {
        *b = u8::from_str_radix(hex.get(2 * i..2 * i + 2)?, 16).ok()?;
    }
    (hex.len() == 64).then_some(n)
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
    Ok(f.metadata()?.len().saturating_sub(32) / ENTRY)
}

fn number_at(f: &fs::File, i: u64) -> Result<u32> {
    let mut n = [0; 4];
    f.read_exact_at(&mut n, 32 + i * ENTRY)?;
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
    fn now(&self) -> Result<u64> {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
        let now = t.map_err(|_| Fail::Host("the clock is wrong".into()))?.as_secs();
        if now.abs_diff(self.swept.load(Relaxed)) > 3600 && self.swept.swap(now, Relaxed) != now {
            self.sweep(now)?;
        }
        Ok(now)
    }

    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        self.in_turn(&lane, || self.put_at(&self.path("lanes", &lane), sha256(&secret), number, block, |_| None))
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.get_from(lanes.iter().map(|(name, from)| (self.path("lanes", name), *from)))
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        let now = self.now()?;
        self.in_turn(&th("allodial-suite/v0/common", &[&sheet.0.to_be_bytes(), &[sheet.1]]), || {
            self.put_at(&self.sheet(sheet), [0; 32], number, block, |next| common_refuses(now, sheet, number, next))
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
        let Some(mut f) = open_if_there(&self.path("pieces", &name))? else { return Ok(None) };
        let mut b = Vec::new();
        f.read_to_end(&mut b)?;
        Ok(Some(b))
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        let how = |n| match self.path("pieces", n).is_file() {
            true if self.mark(n).is_file() => Have::Leaving,
            true if self.soon(n).is_file() => Have::Soon,
            true => Have::Yes,
            false => Have::No,
        };
        Ok(names.iter().map(how).collect())
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        let now = self.now()?;
        for name in pieces.iter().map(Proof::name) {
            self.in_turn(&name, || {
                let mark = self.mark(&name);
                if !go {
                    return self.stays(&name);
                }
                if self.path("pieces", &name).is_file() && since(&mark)?.is_none() {
                    fs::write(mark, now.to_be_bytes())?;
                }
                Ok(())
            })?;
        }
        suite_core::disk::sync_folder(&self.root.join("soon"))?;
        suite_core::disk::sync_folder(&self.root.join("leaving"))
    }
}
