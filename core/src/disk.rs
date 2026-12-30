//! Looking at the folder and changing it without ever destroying something nobody has a copy of.

use crate::model::{Path, META};
use crate::Result;
use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fs;
use std::io::{ErrorKind, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path as FsPath, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// If none of these changed, the content didn't.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Stat {
    pub inode: u64,
    pub size: u64,
    pub modified: (i64, u32),
    pub changed: (i64, u32),
    pub executable: bool,
}

impl Stat {
    pub fn of(m: &fs::Metadata) -> Stat {
        Stat {
            inode: m.ino(),
            size: m.len(),
            modified: (m.mtime(), m.mtime_nsec() as u32),
            changed: changed(m),
            executable: m.permissions().mode() & 0o100 != 0,
        }
    }

    /// The same, except that it may have been renamed in between.
    pub fn same_but_moved(&self, o: &Stat) -> bool {
        (self.inode, self.size, self.modified, self.executable) == (o.inode, o.size, o.modified, o.executable)
    }
}

#[cfg(not(test))]
fn changed(m: &fs::Metadata) -> (i64, u32) {
    (m.ctime(), m.ctime_nsec() as u32)
}

/// A clock that goes in steps, like the ones of many file systems, whatever this one here has.
#[cfg(test)]
pub(crate) const TEST_STEP: u32 = 10_000_000;
#[cfg(test)]
fn changed(m: &fs::Metadata) -> (i64, u32) {
    (m.ctime(), m.ctime_nsec() as u32 / TEST_STEP * TEST_STEP)
}

/// Many file systems have a clock that goes in steps of up to 10 ms, and FAT has one of two seconds. Two changes in one step get the
/// same time. So a file that was just changed is only read when that step is over. If somebody writes it after that, it has another time.
pub fn let_pass(s: &Stat) {
    let step = if s.changed.1 == 0 { Duration::from_secs(2) } else { Duration::from_millis(20) };
    let changed = UNIX_EPOCH + Duration::new(s.changed.0.max(0) as u64, s.changed.1);
    // A time that is still to come isn't given again soon either.
    if let Some(rest) = SystemTime::now().duration_since(changed).ok().and_then(|age| step.checked_sub(age)) {
        std::thread::sleep(rest);
    }
}

pub fn stat(p: &FsPath) -> Result<Option<Stat>> {
    match fs::symlink_metadata(p) {
        Ok(m) if m.is_file() => Ok(Some(Stat::of(&m))),
        Ok(_) => Ok(None),
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn exists(p: &FsPath) -> Result<bool> {
    match fs::symlink_metadata(p) {
        Ok(_) => Ok(true),
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// Takes a folder for this program alone, for as long as the file stays open. `None` if another one has it.
///
/// The lock belongs to the open file. A program that is just being started has everything that was open here until it
/// gets going, so a lock can stay for some milliseconds after it was let go. That's why this tries for a moment.
pub fn alone(lock: &FsPath) -> Result<Option<fs::File>> {
    let f = fs::File::create(lock)?;
    for _ in 0..50 {
        match f.try_lock() {
            Ok(()) => return Ok(Some(f)),
            Err(fs::TryLockError::WouldBlock) => std::thread::sleep(std::time::Duration::from_millis(10)),
            Err(fs::TryLockError::Error(e)) => return Err(e.into()),
        }
    }
    Ok(None)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    Folder,
    File(Stat),
}

#[derive(Default)]
pub struct Scan {
    pub seen: BTreeMap<Path, Seen>,
    /// Couldn't be looked at, or isn't a file or a folder. What was known below it still counts as there.
    pub unknown: BTreeMap<Path, String>,
}

impl Scan {
    pub fn of(root: &FsPath) -> Result<Scan> {
        let mut scan = Scan::default();
        let disk = fs::metadata(root)?.dev();
        let mut todo: Vec<Path> = vec![vec![]];
        while let Some(at) = todo.pop() {
            let entries = match fs::read_dir(join(root, &at)) {
                Ok(e) => e,
                Err(e) if at.is_empty() => return Err(e.into()),
                Err(e) => {
                    scan.unknown.insert(at, e.to_string());
                    continue;
                }
            };
            for e in entries {
                let e = match e {
                    Ok(e) => e,
                    Err(e) if at.is_empty() => return Err(e.into()),
                    Err(e) => {
                        scan.unknown.insert(at.clone(), e.to_string());
                        break;
                    }
                };
                let name = e.file_name().into_vec();
                if at.is_empty() && name == META {
                    continue;
                }
                let path = if at.is_empty() { name } else { [&at[..], b"/", &name].concat() };
                match fs::symlink_metadata(e.path()) {
                    // While it isn't plugged in there is an empty folder, and that would look like deleted files.
                    Ok(m) if m.is_dir() && m.dev() != disk => {
                        scan.unknown.insert(path, "another disk, and those aren't synced".into());
                    }
                    Ok(m) if m.is_dir() => {
                        todo.push(path.clone());
                        scan.seen.insert(path, Seen::Folder);
                    }
                    Ok(m) if m.is_file() => {
                        scan.seen.insert(path, Seen::File(Stat::of(&m)));
                    }
                    Ok(m) if m.is_symlink() => {
                        scan.unknown.insert(path, "a link, and links aren't synced".into());
                    }
                    Ok(_) => {
                        scan.unknown.insert(path, "not a file or a folder".into());
                    }
                    Err(e) if e.kind() == ErrorKind::NotFound => {}
                    Err(e) => {
                        scan.unknown.insert(path, e.to_string());
                    }
                }
            }
        }
        Ok(scan)
    }

    /// Gone for certain, and not just out of sight.
    pub fn missing(&self, path: &[u8]) -> bool {
        !self.seen.contains_key(path)
            && !self.unknown.contains_key(path)
            && !crate::model::above(path).any(|a| self.unknown.contains_key(a))
            && !self.unknown.contains_key(&b""[..])
    }
}

pub fn join(root: &FsPath, path: &[u8]) -> PathBuf {
    if path.is_empty() {
        root.to_path_buf()
    } else {
        root.join(OsStr::from_bytes(path))
    }
}

/// Renames, unless something is already there. False if it is.
///
/// It is one step for the system, so whatever another program does at the same moment happens before it or
/// after it, and nothing gets lost in between.
pub fn move_new(from: &FsPath, to: &FsPath) -> Result<bool> {
    match rename_new(from, to) {
        Ok(()) => return Ok(true),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => return Ok(false),
        // Some kinds of disks can't do it.
        Err(e) if matches!(e.raw_os_error(), Some(22 | 38 | 95)) => {}
        Err(e) => return Err(e.into()),
    }
    if exists(to)? {
        return Ok(false);
    }
    fs::rename(from, to)?;
    Ok(true)
}

#[cfg(all(target_os = "linux", target_env = "gnu"))]
fn rename_new(from: &FsPath, to: &FsPath) -> std::io::Result<()> {
    use std::ffi::{c_char, c_int, c_uint, CString};
    extern "C" {
        fn renameat2(a: c_int, from: *const c_char, b: c_int, to: *const c_char, flags: c_uint) -> c_int;
    }
    const HERE: c_int = -100;
    const NOREPLACE: c_uint = 1;
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both are strings that end with a zero and live until the call is over.
    match unsafe { renameat2(HERE, from.as_ptr(), HERE, to.as_ptr(), NOREPLACE) } {
        0 => Ok(()),
        _ => Err(std::io::Error::last_os_error()),
    }
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
fn rename_new(_: &FsPath, _: &FsPath) -> std::io::Result<()> {
    Err(std::io::Error::from_raw_os_error(95))
}

pub fn sync_folder(p: &FsPath) -> Result<()> {
    fs::File::open(p)?.sync_all()?;
    Ok(())
}

/// Replaces one of our own files completely or not at all.
pub fn write_whole(p: &FsPath, bytes: &[u8]) -> Result<()> {
    let tmp = p.with_extension("new");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    fs::rename(&tmp, p)?;
    sync_folder(p.parent().expect("a file is in a folder"))
}

/// Who may do what with a file, if there is one.
pub fn mode(p: &FsPath) -> Result<Option<u32>> {
    Ok(match fs::symlink_metadata(p) {
        Ok(m) if m.is_file() => Some(m.permissions().mode() & 0o777),
        _ => None,
    })
}

/// Gives a new file the rights of the one it replaces, apart from whether it is a program.
pub fn set_mode(p: &FsPath, mode: u32) -> Result<()> {
    let program = fs::metadata(p)?.permissions().mode() & 0o100 != 0;
    fs::set_permissions(p, fs::Permissions::from_mode(mode & !0o111))?;
    set_executable(p, program)
}

pub fn set_executable(p: &FsPath, yes: bool) -> Result<()> {
    let mode = fs::metadata(p)?.permissions().mode();
    let new = if yes { mode | ((mode & 0o444) >> 2) } else { mode & !0o111 };
    if new != mode {
        fs::set_permissions(p, fs::Permissions::from_mode(new))?;
    }
    Ok(())
}
