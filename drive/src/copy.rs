//! The second copy of a server, on a computer at another company. It only ever reads there, so whoever breaks into the server
//! finds no way from it to here.
//!
//! The folder has the layout of a server, so putting it back is copying `places` and `was`. Beside them are a few files of its own:
//!
//! ```text
//!     gone       what isn't at the server any more, and on which counted day that was seen
//!     days       how many days were counted
//!     checked    the day on which pieces were last read again
//!     last       what the last round did
//! ```

use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};
use suite_core::crypto::{sha256, BLOCK};
use suite_core::disk::{sync_folder, write_whole};
use suite_core::host::{Filed, Host};
use suite_core::{Fail, Result};
use suite_host::copy::{given, list};
use suite_host::guard;
use suite_host::places::CopyCode;

/// How many counted days what is gone at the server stays here.
const KEPT: u64 = 30;
/// Each day one part in so many of the pieces is read again.
const PARTS: u64 = 30;
/// A server could say anything, so there is an end to what is believed.
const FILES_MOST: usize = 20_000_000;
const LARGEST_FILE: u64 = 1 << 36;

/// What a round did.
#[derive(Debug, Default)]
pub struct Done {
    /// Why nothing was removed or marked.
    pub refused: Option<String>,
    pub files: u64,
    pub bytes: u64,
    /// How many are gone at the server and still here.
    pub waiting: u64,
    pub damaged: u64,
    /// Files of which the server had lost a part, so the longer one stayed.
    pub kept: u64,
    pub failed: u64,
}

fn number(b: Option<&str>) -> u64 {
    b.and_then(|n| n.parse().ok()).unwrap_or(0)
}

/// Counts a day, at most one in each round and never the same one twice in a row. While it runs without end, it also takes 20 hours of
/// running since the last one, so that a clock that jumps removes nothing early. `ran` is how long it ran since the round before, and
/// None for a single round. Gives how many days were counted.
pub fn count(folder: &Path, today: u64, ran: Option<u64>) -> Result<u64> {
    let file = folder.join("days");
    let b = fs::read_to_string(&file).unwrap_or_default();
    let mut n = b.split_whitespace();
    let (mut days, mut last, mut since) = (number(n.next()), number(n.next()), number(n.next()));
    since = since.saturating_add(ran.unwrap_or(0));
    if today != last && (ran.is_none() || since >= 20 * 3600) {
        (days, last, since) = (days + 1, today, 0);
    }
    write_whole(&file, format!("{days} {last} {since}\n").as_bytes())?;
    Ok(days)
}

/// What a path is, by its parts.
fn kind(path: &str) -> &str {
    let mut parts = path.split('/');
    match (parts.next(), parts.nth(1)) {
        _ if path.contains(".before") => "",
        (Some("places"), Some(kind)) => kind,
        _ => "",
    }
}

/// Files that say that something is to go. They leave the copy as soon as they leave the server, or one that was taken back there
/// would still delete the piece after it was put back.
fn is_mark(path: &str) -> bool {
    matches!(kind(path), "leaving" | "lanes-leaving" | "soon" | "damaged")
}

/// A piece has the SHA-256 of its bytes at its end.
fn good(p: &Path) -> bool {
    fs::read(p).is_ok_and(|b| b.len() >= 32 && sha256(&b[..b.len() - 32]) == b[b.len() - 32..])
}

/// Whether the second file begins with so many bytes of the first.
fn begins(short: &Path, long: &Path, many: u64) -> Result<bool> {
    let (a, b) = (fs::File::open(short)?, fs::File::open(long)?);
    if a.metadata()?.len() < many || b.metadata()?.len() < many {
        return Ok(false);
    }
    let (mut a, mut b) = (a.take(many), b.take(many));
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    let mut left = many;
    while left > 0 {
        let n = left.min(1 << 16) as usize;
        a.read_exact(&mut x[..n])?;
        b.read_exact(&mut y[..n])?;
        if x[..n] != y[..n] {
            return Ok(false);
        }
        left -= n as u64;
    }
    Ok(true)
}

/// How much of a lane counts. A block that was cut off while it was written is dropped by the server itself.
fn whole(size: u64) -> u64 {
    let entry = 4 + BLOCK as u64;
    match size.checked_sub(64) {
        Some(blocks) => 64 + blocks / entry * entry,
        None => 0,
    }
}

/// Keeps what is here before something else takes its place. A file from before is only replaced by one that has all of it.
fn keep_before(here: &Path) -> Result<()> {
    let name = here.as_os_str();
    for i in 1.. {
        let mut to = name.to_os_string();
        to.push(if i == 1 { ".before".into() } else { format!(".before.{i}") });
        let to = PathBuf::from(to);
        if !to.exists() || begins(&to, here, fs::metadata(&to)?.len())? {
            fs::rename(here, to)?;
            break;
        }
    }
    Ok(())
}

struct Source {
    far: Arc<dyn Host>,
    secret: [u8; 32],
}

impl Source {
    /// All files of the server. A part of the list is never taken for all of it.
    fn tree(&self) -> Result<BTreeMap<String, Filed>> {
        let nonsense = || Fail::Host("gave a list that makes no sense".into());
        let (mut all, mut after) = (BTreeMap::new(), String::new());
        loop {
            let (files, more) = self.far.tree(&self.secret, &after)?;
            if more && files.is_empty() {
                return Err(nonsense());
            }
            for f in files {
                // These paths are written to, so they are held to the same rules as at the server.
                if !given(&f.path) || f.path <= after || f.size > LARGEST_FILE || all.len() == FILES_MOST {
                    return Err(nonsense());
                }
                after.clone_from(&f.path);
                all.insert(f.path.clone(), f);
            }
            if !more {
                return Ok(all);
            }
        }
    }

    /// Fetches a file beside its place, and puts it there if it is what it should be.
    fn fetch(&self, folder: &Path, f: &Filed, done: &mut Done) -> Result<()> {
        let here = folder.join(&f.path);
        let up = here.parent().expect("inside the folder");
        if !up.is_dir() {
            fs::create_dir_all(up)?;
            for d in up.ancestors().skip(1).take_while(|d| d.starts_with(folder)) {
                sync_folder(d)?;
            }
        }
        let tmp = PathBuf::from(format!("{}.new", here.display()));
        let r = self.fetch_to(&tmp, &here, f, done);
        if tmp.exists() {
            fs::remove_file(tmp)?;
        }
        match r {
            // The server answered, and only this file is the trouble.
            Err(Fail::Host(_)) => done.failed += 1,
            r => r?,
        }
        Ok(())
    }

    fn fetch_to(&self, tmp: &Path, here: &Path, f: &Filed, done: &mut Done) -> Result<()> {
        let mut out = fs::File::create(tmp)?;
        let (mut have, mut end) = (0, None);
        loop {
            // None if it went in the meantime, and the next round sees that.
            let Some((size, b)) = self.far.bytes(&self.secret, &f.path, have)? else { return Ok(()) };
            // It may grow while it is read, so it ends where it ended at first.
            let end = *end.get_or_insert(size.min(LARGEST_FILE));
            let n = (b.len() as u64).min(end.saturating_sub(have));
            out.write_all(&b[..n as usize])?;
            have += n;
            if have >= end {
                break;
            }
            if n == 0 {
                return Ok(()); // it got shorter, so the next round reads it again
            }
        }
        let piece = kind(&f.path) == "pieces";
        if piece && !good(tmp) {
            done.damaged += 1;
            return Ok(());
        }
        out.set_modified(UNIX_EPOCH + Duration::from_nanos(f.time))?;
        out.sync_all()?;
        let lane = kind(&f.path) == "lanes";
        if here.is_file() {
            if lane && !begins(here, tmp, whole(fs::metadata(here)?.len()))? {
                keep_before(here)?;
                done.kept += 1;
            } else if piece && good(here) && fs::metadata(here)?.len() != have {
                keep_before(here)?; // a piece never changes, so one of the two is wrong
            }
        }
        fs::rename(tmp, here)?;
        sync_folder(here.parent().expect("inside the folder"))?;
        done.files += 1;
        done.bytes += have;
        Ok(())
    }
}

/// Removes a file, and the folders that are empty after it. A server doesn't start with an empty folder where a place was.
fn remove(folder: &Path, path: &str) -> Result<()> {
    let p = folder.join(path);
    match fs::remove_file(&p) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    let tops = [folder.join("places"), folder.join("was")];
    for d in p.ancestors().skip(1).take_while(|d| !tops.iter().any(|t| t == d)) {
        if fs::remove_dir(d).is_err() {
            break;
        }
    }
    Ok(())
}

/// Whether so much would disappear that somebody has to say that it is right.
fn too_much(have: &[Filed], tree: &BTreeMap<String, Filed>, gone: &BTreeMap<String, u64>) -> Option<String> {
    let (mut pieces, mut pieces_lost, mut places, mut places_lost) = (0u64, 0u64, 0u64, 0u64);
    for f in have.iter().filter(|f| !gone.contains_key(&f.path)) {
        let lost = u64::from(!tree.contains_key(&f.path));
        match kind(&f.path) {
            "pieces" => (pieces, pieces_lost) = (pieces + 1, pieces_lost + lost),
            "place" => (places, places_lost) = (places + 1, places_lost + lost),
            _ => {}
        }
    }
    let empty = places > 0 && !tree.keys().any(|p| kind(p) == "place");
    let much = empty || pieces_lost * 10 > pieces || (places_lost > 1 && places_lost * 10 > places);
    much.then(|| {
        format!(
            "At the server {pieces_lost} of {pieces} pieces and {places_lost} of {places} places are gone, so nothing was removed \
             or marked. If that is right, run this once with --yes."
        )
    })
}

/// One round. `today` counts the days since 1970, and `ran` is as `count` takes it.
pub fn round(folder: &Path, code: &CopyCode, yes: bool, today: u64, ran: Option<u64>) -> Result<Done> {
    // In the folder of a running server this would remove its files.
    if folder.join("door").exists() {
        return Err(Fail::Disk(format!("{} is the folder of a server, so pick another one", folder.display())));
    }
    fs::create_dir_all(folder.join("places"))?;
    fs::create_dir_all(folder.join("was"))?;
    let alone = suite_core::disk::alone(&folder.join("lock"))?;
    let _alone = alone.ok_or_else(|| Fail::Disk("another program is keeping a copy in this folder".into()))?;
    let days = count(folder, today, ran)?;
    let far = guard::places_at(code.way.clone());
    let from = Source { far: Arc::new(far), secret: code.secret };
    let tree = from.tree()?;
    let have = list(folder, "", usize::MAX)?.0;

    let file = folder.join("gone");
    let text = match fs::read_to_string(&file) {
        Err(e) if e.kind() == ErrorKind::NotFound => String::new(),
        t => t?,
    };
    let lines = text.lines().filter_map(|l| l.split_once(' '));
    let mut gone: BTreeMap<String, u64> = lines.filter_map(|(p, d)| Some((p.into(), d.parse().ok()?))).collect();
    // What came back is wanted again.
    gone.retain(|p, _| !tree.contains_key(p));
    let mut done = Done { refused: too_much(&have, &tree, &gone).filter(|_| !yes), ..Done::default() };
    if done.refused.is_none() {
        for f in &have {
            // What was kept from before goes only with the file it belongs to.
            let base = f.path.split(".before").next().unwrap_or_default();
            if tree.contains_key(&f.path) || tree.contains_key(base) {
                gone.remove(&f.path);
            } else if is_mark(&f.path) {
                remove(folder, &f.path)?;
            } else {
                let since = *gone.entry(f.path.clone()).or_insert(days);
                if days.saturating_sub(since) >= KEPT {
                    remove(folder, &f.path)?;
                    gone.remove(&f.path);
                }
            }
        }
    }
    done.waiting = gone.len() as u64;
    let lines: String = gone.iter().map(|(p, d)| format!("{p} {d}\n")).collect();
    write_whole(&file, lines.as_bytes())?;

    let here: BTreeMap<&str, &Filed> = have.iter().map(|f| (f.path.as_str(), f)).collect();
    let mut wanted: Vec<&Filed> = tree
        .values()
        .filter(|f| match here.get(f.path.as_str()) {
            None => done.refused.is_none() || !is_mark(&f.path),
            // A server that lost much is not believed about what is here already.
            Some(_) if done.refused.is_some() => false,
            Some(h) => h.size != f.size || (kind(&f.path) != "pieces" && h.time != f.time),
        })
        .collect();
    // Without these a place can't be opened, so they come first in case this stops in between.
    wanted.sort_by_key(|f| match kind(&f.path) {
        "place" => 0,
        "format" => 1,
        "lanes" => 2,
        _ => 3,
    });
    for f in &wanted {
        from.fetch(folder, f, &mut done)?;
    }

    let checked = folder.join("checked");
    if number(fs::read_to_string(&checked).ok().as_deref().map(str::trim)) != today {
        for f in have.iter().filter(|f| kind(&f.path) == "pieces") {
            let part = sha256(f.path.as_bytes());
            let part = u32::from_be_bytes([part[0], part[1], part[2], part[3]]);
            let p = folder.join(&f.path);
            if u64::from(part) % PARTS != today % PARTS || !p.is_file() || good(&p) {
                continue;
            }
            done.damaged += 1;
            // It stays as it is unless a good one comes.
            if let Some(f) = tree.get(&f.path) {
                from.fetch(folder, f, &mut done)?;
            }
        }
        write_whole(&checked, today.to_string().as_bytes())?;
    }
    Ok(done)
}
