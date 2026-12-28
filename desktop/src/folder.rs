//! The folder on this computer that has a full copy of everything. It goes on by itself on a thread of its own, also
//! while nobody looks at the window.

use allodial_drive::outside;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;
use suite_core::crypto::Key;
use suite_core::drive::{stop, Drive};
use suite_core::host::Host;
use suite_core::model::Content;
use suite_core::{Fail, Result};

/// Between two rounds.
const EVERY: Duration = Duration::from_secs(2);

pub enum Order {
    /// Begin with a folder, under these keys. The last one is in use.
    Keep(PathBuf, Vec<Key>),
    /// The page is open, or has gone on with a new key. The last one is in use. The folder can't do anything before, since
    /// it doesn't keep the key.
    Keys(Vec<Key>),
    /// Leave the folder as it is, and forget the key.
    Stop,
    /// The page has just begun, and hasn't heard how it is going.
    Hello,
}

pub struct Folder {
    /// What the app remembers, and where the host has its files.
    pub home: PathBuf,
    pub host: Arc<dyn Host>,
    pub name: String,
    /// Tells the page how it is going, as JSON.
    pub say: Box<dyn Fn(String) + Send>,
}

impl Folder {
    fn note(&self) -> PathBuf {
        self.home.join("folder")
    }

    /// Which folder it is, if there is one.
    pub fn at(&self) -> Option<PathBuf> {
        use std::os::unix::ffi::OsStringExt;
        fs::read(self.note()).ok().map(|b| std::ffi::OsString::from_vec(b).into())
    }

    pub fn run(self, orders: Receiver<Order>) {
        let (mut drive, mut said, mut trouble): (Option<Drive>, _, _) = (None, String::new(), None);
        let mut roots = Vec::new();
        let mut wait = Duration::ZERO;
        loop {
            match orders.recv_timeout(wait) {
                Ok(Order::Hello) => said.clear(),
                Ok(order) => trouble = self.follow(order, &mut drive, &mut roots).err().map(|e| e.to_string()),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            wait = EVERY;
            let now = match self.at() {
                None => self.none(trouble.as_deref()),
                Some(at) if roots.is_empty() => self.how(&at, None, trouble.as_deref()),
                Some(at) => match self.round(&at, &mut drive, &roots) {
                    Ok(more) => {
                        if more {
                            wait = Duration::ZERO;
                        }
                        self.how(&at, drive.as_ref(), trouble.as_deref())
                    }
                    Err(e) => {
                        drive = None;
                        self.how(&at, None, Some(&e.to_string()))
                    }
                },
            };
            if now != said {
                (self.say)(now.clone());
                said = now;
            }
        }
    }

    fn follow(&self, order: Order, drive: &mut Option<Drive>, known: &mut Vec<Key>) -> Result<()> {
        match order {
            Order::Keep(at, roots) => {
                if self.at().is_some() {
                    return Err(Fail::Disk("there is a folder already".into()));
                }
                let at = suitable(&at, &self.home)?;
                let mut d = if Drive::is_set_up(&at) {
                    // It was the folder before, or it is that of the program for the terminal.
                    Drive::open(&at, &roots, outside(self.host.clone()))?
                } else {
                    let first = roots.len() as u32 - 1;
                    Drive::create_from(&at, roots.clone(), first, outside(self.host.clone()))?.0
                };
                d.name = Some(self.name.clone());
                (*drive, *known) = (Some(d), roots);
                use std::os::unix::ffi::OsStrExt;
                suite_core::disk::write_whole(&self.note(), at.as_os_str().as_bytes())
            }
            Order::Keys(roots) => {
                *known = roots;
                Ok(())
            }
            Order::Hello => Ok(()),
            Order::Stop => {
                let Some(at) = self.at() else { return Ok(()) };
                *drive = None;
                if Drive::is_set_up(&at) {
                    stop(&at)?;
                } // otherwise somebody deleted the folder
                Ok(fs::remove_file(self.note())?)
            }
        }
    }

    /// Whether there is more to send right away.
    fn round(&self, at: &Path, drive: &mut Option<Drive>, roots: &[Key]) -> Result<bool> {
        if drive.is_none() {
            if !Drive::is_set_up(at) {
                return Err(Fail::Disk("the folder isn't there".into()));
            }
            let mut d = Drive::open(at, roots, outside(self.host.clone()))?;
            d.name = Some(self.name.clone());
            *drive = Some(d);
        }
        let d = drive.as_mut().expect("just opened");
        // The page may have gone on while the folder couldn't.
        if let Some(i) = roots.iter().position(|r| Some(r) == d.roots().last()).filter(|i| i + 1 < roots.len()) {
            d.next_generation(&roots[i..])?;
        }
        d.round()?;
        Ok(d.beat().unwrap_or(false))
    }

    fn none(&self, trouble: Option<&str>) -> String {
        format!("{{\"trouble\":{}}}", trouble.map_or("null".into(), quoted))
    }

    fn how(&self, at: &Path, d: Option<&Drive>, trouble: Option<&str>) -> String {
        let (mut files, mut bytes) = (0, 0);
        for w in d.iter().flat_map(|d| d.state.layout().into_values()) {
            if let Content::File(f) = &w.content {
                (files, bytes) = (files + 1, bytes + f.size);
            }
        }
        let waiting = d.and_then(|d| {
            let (path, why) = d.status.waiting.iter().next()?;
            Some(format!("{}: {why}", String::from_utf8_lossy(path)))
        });
        let note = trouble.map(str::to_string).or(waiting).or_else(|| d?.status.notes.first().cloned());
        format!(
            "{{\"at\":{},\"files\":{files},\"bytes\":{bytes},\"safe\":{},\"generation\":{},\"id\":{},\"trouble\":{}}}",
            quoted(&at.to_string_lossy()),
            d.is_some_and(|d| d.status.safe),
            d.map_or("null".into(), |d| d.generation().to_string()),
            d.map_or("null".into(), |d| {
                let (computer, before) = d.state.who((u64::MAX, d.number()));
                (before * 256 + u32::from(computer)).to_string()
            }),
            note.as_deref().map_or("null".into(), quoted),
        )
    }
}

/// Everything in the folder goes into Drive, so it can't be the whole home, nor have in it what Drive itself writes.
fn suitable(at: &Path, home: &Path) -> Result<PathBuf> {
    let (at, home) = (fs::canonicalize(at)?, fs::canonicalize(home)?);
    let refuse = |why: &str| Err(Fail::Disk(why.into()));
    if at.starts_with(&home) {
        return refuse("this folder is Drive's own");
    }
    if home.starts_with(&at) || std::env::var_os("HOME").is_some_and(|h| Path::new(&h).starts_with(&at)) {
        return refuse("everything in it would go into Drive, so pick a smaller folder");
    }
    if at.ancestors().skip(1).any(Drive::is_set_up) {
        return refuse("it is inside a folder that is kept already");
    }
    Ok(at)
}

pub fn quoted(s: &str) -> String {
    let mut out = String::from('"');
    for ch in s.chars() {
        match ch {
            '"' | '\\' => out.extend(['\\', ch]),
            // The last two end a line in JavaScript.
            ch if ch.is_control() || ch == '\u{2028}' || ch == '\u{2029}' => out += &format!("\\u{:04x}", ch as u32),
            ch => out.push(ch),
        }
    }
    out + "\""
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use suite_host::disk::DiskHost;

    fn empty(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("allodial-app-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn text_for_the_page() {
        assert_eq!(quoted("a\"\\\n\u{2028}é"), "\"a\\\"\\\\\\u000a\\u2028é\"");
    }

    #[test]
    fn which_folders() {
        let d = empty("which");
        let (home, good) = (d.join("app"), d.join("good"));
        fs::create_dir_all(home.join("host")).unwrap();
        fs::create_dir_all(&good).unwrap();
        assert_eq!(suitable(&good, &home).unwrap(), fs::canonicalize(&good).unwrap());
        for bad in [&d, &home, &home.join("host"), Path::new("/"), &d.join("nowhere")] {
            assert!(suitable(bad, &home).is_err(), "{}", bad.display());
        }
        if let Some(h) = std::env::var_os("HOME") {
            assert!(suitable(Path::new(&h), &home).is_err());
        }
        std::os::unix::fs::symlink(&home, d.join("link")).unwrap();
        assert!(suitable(&d.join("link"), &home).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    /// Begins, goes on after a new start, follows a new key, and stops without touching a file.
    #[test]
    fn from_beginning_to_end() {
        let d = empty("whole");
        let (home, at) = (d.join("app"), d.join("Files"));
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&at).unwrap();
        fs::write(at.join("a.txt"), "one").unwrap();
        let host: Arc<dyn Host> = Arc::new(DiskHost::open(&home.join("host")).unwrap());
        let begin = || {
            let ((orders, theirs), (say, said)) = (mpsc::channel(), mpsc::channel());
            let say = Box::new(move |s| drop(say.send(s)));
            let f = Folder { home: home.clone(), host: host.clone(), name: "Test".into(), say };
            let t = std::thread::spawn(move || f.run(theirs));
            (orders, said, t)
        };
        let until = |said: &mpsc::Receiver<String>, what: &str| loop {
            let s = said.recv_timeout(Duration::from_secs(20)).unwrap_or_else(|_| panic!("never said {what}"));
            if s.contains(what) {
                return s;
            }
        };
        let (orders, said, t) = begin();
        until(&said, "{\"trouble\":null}");
        orders.send(Order::Keep(home.clone(), vec![[1; 32]])).unwrap();
        until(&said, "Drive's own");
        orders.send(Order::Keep(at.clone(), vec![[1; 32]])).unwrap();
        let s = until(&said, "\"safe\":true");
        assert!(s.contains("\"files\":1,\"bytes\":3") && s.contains("\"generation\":0"), "{s}");
        orders.send(Order::Hello).unwrap();
        assert_eq!(until(&said, "\"safe\":true"), s);
        drop(orders);
        t.join().unwrap();

        fs::write(at.join("b.txt"), "two").unwrap();
        let (orders, said, t) = begin();
        // It knows the folder, and can't do anything before it has the key.
        assert!(said.recv_timeout(Duration::from_secs(20)).unwrap().contains("\"files\":0"));
        assert!(said.recv_timeout(Duration::from_secs(3)).is_err());
        orders.send(Order::Keys(vec![[7; 32]])).unwrap();
        until(&said, "another key");
        orders.send(Order::Keys(vec![[1; 32]])).unwrap();
        until(&said, "\"files\":2");
        orders.send(Order::Keys(vec![[1; 32], [2; 32], [3; 32]])).unwrap();
        until(&said, "\"generation\":1");
        orders.send(Order::Stop).unwrap();
        until(&said, "{\"trouble\":null}");
        let mut left: Vec<_> = fs::read_dir(&at).unwrap().map(|e| e.unwrap().file_name()).collect();
        left.sort();
        assert_eq!(left, ["a.txt", "b.txt"]);
        // Again, with the wrong key and then with the right one, for a folder that has everything already.
        orders.send(Order::Keep(at.clone(), vec![[3; 32]])).unwrap();
        let s = until(&said, "\"safe\":true");
        assert!(s.contains("\"files\":2"), "{s}");
        drop(orders);
        t.join().unwrap();
        fs::remove_file(home.join("folder")).unwrap();
        let (orders, said, t) = begin();
        orders.send(Order::Keep(at.clone(), vec![[9; 32]])).unwrap();
        until(&said, "another key");
        for f in fs::read_dir(at.join(".allodial-drive")).unwrap().map(|f| f.unwrap().path()).filter(|f| f.is_file()) {
            let there = fs::read(f).unwrap();
            assert!((1..4).all(|k| !there.windows(32).any(|w| w == [k; 32])));
        }
        drop(orders);
        t.join().unwrap();
        fs::remove_dir_all(d).unwrap();
    }
}
