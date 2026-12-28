//! Everything a host keeps, as files.
//!
//! A lane is one file: the hash of its writer's secret, then its blocks in order, all of the same size. A
//! piece is one file too. Neither is ever changed or removed once it is there.

use std::collections::HashMap;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{sha256, BLOCK};
use suite_core::disk::move_new;
use suite_core::drive::hex;
use suite_core::host::{Blocks, Host, Name, Put};
use suite_core::{Fail, Result};

const ENTRY: u64 = 4 + BLOCK as u64;
/// The most blocks in one answer, about 4 MB.
const LIMIT: usize = 4096;

pub struct DiskHost {
    root: PathBuf,
    /// Two requests about one name take turns.
    turns: Mutex<HashMap<Name, Arc<Mutex<()>>>>,
    next: std::sync::atomic::AtomicU64,
    _alone: fs::File,
}

impl DiskHost {
    pub fn open(root: &Path) -> Result<DiskHost> {
        for d in ["lanes", "pieces", "tmp"] {
            fs::create_dir_all(root.join(d))?;
        }
        let alone = fs::File::create(root.join("lock"))?;
        alone.try_lock().map_err(|_| Fail::Disk("another host is using this folder".into()))?;
        for f in fs::read_dir(root.join("tmp"))? {
            fs::remove_file(f?.path())?; // cut off while it was arriving
        }
        Ok(DiskHost { root: root.to_path_buf(), turns: Mutex::default(), next: Default::default(), _alone: alone })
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

    fn new_folder(p: &Path) -> Result<()> {
        let up = p.parent().expect("inside a folder");
        if !up.is_dir() {
            fs::create_dir_all(up)?;
            suite_core::disk::sync_folder(up.parent().expect("inside a folder"))?;
        }
        Ok(())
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
        Ok(t.map_err(|_| Fail::Host("the clock is wrong".into()))?.as_secs())
    }

    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        if block.len() != BLOCK {
            return Err(Fail::Host("a block has one size only".into()));
        }
        self.in_turn(&lane, || {
            let p = self.path("lanes", &lane);
            Self::new_folder(&p)?;
            let mut f = fs::File::options().read(true).append(true).create(true).open(&p)?;
            let writer = sha256(&secret);
            let len = f.metadata()?.len();
            if len < 32 {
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
            let there = count(&f)?;
            if there > 0 && number <= number_at(&f, there - 1)? {
                let i = find(&f, number)?;
                let mut b = vec![0; BLOCK];
                f.read_exact_at(&mut b, 32 + i * ENTRY + 4)?;
                return Ok(if number_at(&f, i)? == number && b == block { Put::Stored } else { Put::Taken });
            }
            f.set_len(32 + there * ENTRY)?;
            f.write_all(&[&number.to_be_bytes()[..], block].concat())?;
            f.sync_data()?;
            Ok(Put::Stored)
        })
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        let (mut out, mut room) = (Blocks::default(), LIMIT);
        for (name, from) in lanes {
            let mut lane = Vec::new();
            if let Some(f) = open_if_there(&self.path("lanes", name))? {
                let first = find(&f, *from)?;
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

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.in_turn(&name, || {
            let p = self.path("pieces", &name);
            if let Some(mut f) = open_if_there(&p)? {
                let mut there = Vec::new();
                f.read_to_end(&mut there)?;
                return Ok(if there == body { Put::Stored } else { Put::Taken });
            }
            Self::new_folder(&p)?;
            let n = self.next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let tmp = self.root.join("tmp").join(n.to_string());
            let mut f = fs::File::create(&tmp)?;
            f.write_all(body)?;
            f.sync_all()?;
            move_new(&tmp, &p)?;
            suite_core::disk::sync_folder(p.parent().expect("inside a folder"))?;
            Ok(Put::Stored)
        })
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        let Some(mut f) = open_if_there(&self.path("pieces", &name))? else { return Ok(None) };
        let mut b = Vec::new();
        f.read_to_end(&mut b)?;
        Ok(Some(b))
    }

    fn have(&self, names: &[Name]) -> Result<Vec<bool>> {
        Ok(names.iter().map(|n| self.path("pieces", n).is_file()).collect())
    }
}
