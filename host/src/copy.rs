//! What a second copy of a server is given: the places and what is left of the ones that are gone, and nothing else.
//!
//! The door, the words and the secret of the copy itself never leave the server, so whoever breaks into the second computer
//! can't pose as the first. The copy reads its own folder with the same walk, so both see the same files.

use std::fs;
use std::io::ErrorKind;
use std::os::unix::fs::FileExt;
use std::path::Path;
use std::time::UNIX_EPOCH;
use suite_core::host::Filed;
use suite_core::Result;

/// The most files in one answer.
pub const FILES_MOST: usize = 5000;
/// The most bytes of a file in one answer.
pub const PART: usize = 1 << 20;
/// No path that is given out is longer.
pub const PATH_MOST: usize = 300;

/// Whether this path may be given out, and so also whether the copy may write there.
pub fn given(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    // A part that begins with a dot covers `.` and `..` as well.
    let plain = |p: &&str| {
        !p.is_empty() && !p.starts_with('.') && p.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'z' | b'.' | b'-'))
    };
    let top = match parts[..] {
        // A place whose name has a dot is half made or half removed.
        ["places", place, _, ..] => !place.contains('.'),
        ["was", _, ..] => true,
        _ => false,
    };
    // Locks and half-written files mean nothing anywhere else.
    top && path.len() <= PATH_MOST
        && parts.iter().all(plain)
        && !parts.iter().any(|p| matches!(*p, "lock" | "tmp"))
        && !path.ends_with(".new")
}

fn time_of(m: &fs::Metadata) -> u64 {
    let t = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok());
    t.map_or(0, |d| d.as_nanos() as u64)
}

/// The files whose path comes after `after`, in the order of their bytes, and whether there are more than `most`.
pub fn list(root: &Path, after: &str, most: usize) -> Result<(Vec<Filed>, bool)> {
    let mut out = vec![];
    for top in ["places/", "was/"] {
        // Links are never followed, also not here at the top.
        if fs::symlink_metadata(root.join(top.trim_end_matches('/'))).is_ok_and(|m| m.is_dir())
            && walk(root, top, after, most, &mut out)?
        {
            return Ok((out, true));
        }
    }
    Ok((out, false))
}

/// One folder at a time, so the whole tree is never in memory. True if it stopped because there are enough.
fn walk(root: &Path, folder: &str, after: &str, most: usize, out: &mut Vec<Filed>) -> Result<bool> {
    let mut all = vec![];
    let read = match fs::read_dir(root.join(folder)) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false), // removed just now
        r => r?,
    };
    for e in read {
        let e = e?;
        let Ok(name) = e.file_name().into_string() else { continue };
        let kind = match e.file_type() {
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            k => k?,
        };
        // With the slash, folders sort as the paths in them do.
        if kind.is_dir() {
            all.push((name + "/", e));
        } else if kind.is_file() {
            all.push((name, e));
        }
    }
    all.sort_by(|a, b| a.0.cmp(&b.0));
    for (name, e) in all {
        let path = format!("{folder}{name}");
        if name.ends_with('/') {
            let done = path.as_str() < after && !after.starts_with(&path);
            if !done && path.len() < PATH_MOST && walk(root, &path, after, most, out)? {
                return Ok(true);
            }
        } else if path.as_str() > after && given(&path) {
            let m = match e.metadata() {
                Err(e) if e.kind() == ErrorKind::NotFound => continue,
                m => m?,
            };
            if out.len() == most {
                return Ok(true);
            }
            out.push(Filed { path, size: m.len(), time: time_of(&m) });
        }
    }
    Ok(false)
}

/// At most `PART` bytes of a file from there on, and its size now. None if it isn't there or isn't given out.
pub fn part(root: &Path, path: &str, from: u64) -> Result<Option<(u64, Vec<u8>)>> {
    if !given(path) {
        return Ok(None);
    }
    let mut at = root.to_path_buf();
    let mut found = None;
    for name in path.split('/') {
        at.push(name);
        found = match fs::symlink_metadata(&at) {
            Ok(m) if !m.is_symlink() => Some(m),
            Ok(_) => return Ok(None),
            Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => return Ok(None),
            Err(e) => return Err(e.into()),
        };
    }
    if !found.is_some_and(|m| m.is_file()) {
        return Ok(None);
    }
    let f = match fs::File::open(&at) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        f => f?,
    };
    let size = f.metadata()?.len();
    let mut b = vec![0; size.saturating_sub(from).min(PART as u64) as usize];
    let mut have = 0;
    while have < b.len() {
        match f.read_at(&mut b[have..], from + have as u64)? {
            0 => break, // it got shorter just now
            n => have += n,
        }
    }
    b.truncate(have);
    Ok(Some((size, b)))
}
