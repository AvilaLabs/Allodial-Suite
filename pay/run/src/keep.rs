//! The notes of a wallet in a folder. Each is a file, and neither its name nor its content can be read without the key, which is kept elsewhere.
//!
//! Changes that belong together are written into one file first, `batch`. When that is safe, they are done one by one, and then it goes. If the
//! program stops before it is safe, nothing has happened. If it stops after, the rest is done at the next start.

use std::fs::{self, File};
use std::io::{Error, ErrorKind, Result, Write};
use std::path::{Path, PathBuf};
use suite_core::crypto::{open_note, seal_note, sha256, th, Key};
use suite_core::wire::{Reader, Writer};
use suite_pay::rail::Notes;

pub type Change = (String, Option<Vec<u8>>);

pub struct Folder {
    root: PathBuf,
    key: Key,
    /// Only for tests: how many more times something is written before the program would stop.
    pub stop: Option<u32>,
}

fn damaged() -> Error {
    Error::new(ErrorKind::InvalidData, "a note of the wallet is damaged, or it belongs to another key")
}

impl Folder {
    pub fn open(root: &Path, key: Key) -> Result<Folder> {
        fs::create_dir_all(root.join("n"))?;
        let mut f = Folder { root: root.into(), key, stop: None };
        f.finish()?;
        Ok(f)
    }

    fn finish(&mut self) -> Result<()> {
        let b = match fs::read(self.root.join("batch")) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
            b => b?,
        };
        let plain = open_note(&self.key, b"batch", &b).ok_or_else(damaged)?;
        let changes = read_batch(&plain).ok_or_else(damaged)?;
        self.apply(&changes)
    }

    fn step(&mut self) -> Result<()> {
        match &mut self.stop {
            Some(0) => Err(Error::other("stopped here")),
            Some(n) => {
                *n -= 1;
                Ok(())
            }
            None => Ok(()),
        }
    }

    fn name(&self, name: &str) -> String {
        let h = sha256(&[&th("allodial/pay/note-name", &[&self.key])[..], name.as_bytes()].concat());
        h[..20].iter().map(|b| format!("{b:02x}")).collect()
    }

    /// Everything there is.
    pub fn all(&self) -> Result<Notes> {
        let mut out = Notes::new();
        for e in fs::read_dir(self.root.join("n"))? {
            let path = e?.path();
            if path.extension().is_some() {
                // Left over from a write that was cut off.
                continue;
            }
            let place = path.file_name().and_then(|n| n.to_str()).ok_or_else(damaged)?.to_string();
            let plain = open_note(&self.key, place.as_bytes(), &fs::read(&path)?).ok_or_else(damaged)?;
            let mut r = Reader(&plain);
            let name = r.bytes().and_then(|n| String::from_utf8(n.to_vec()).ok()).ok_or_else(damaged)?;
            if self.name(&name) != place {
                return Err(damaged());
            }
            out.insert(name, r.0.to_vec());
        }
        Ok(out)
    }

    /// Written beside it first, so the old one or the new one is there, and never half of one.
    fn replace(&mut self, path: &Path, place: &str, plain: &[u8]) -> Result<()> {
        let mut salt = [0; 24];
        crate::random(&mut salt);
        let tmp = path.with_extension("tmp");
        self.step()?;
        let mut f = File::create(&tmp)?;
        f.write_all(&seal_note(&self.key, place.as_bytes(), salt, plain))?;
        f.sync_data()?;
        self.step()?;
        fs::rename(&tmp, path)
    }

    /// Returns only when it is on the disk.
    pub fn write(&mut self, changes: &[Change]) -> Result<()> {
        if changes.is_empty() {
            return Ok(());
        }
        let mut w = Writer::default();
        for (name, body) in changes {
            w.bytes(name.as_bytes());
            w.byte(body.is_some().into());
            w.bytes(body.as_deref().unwrap_or(&[]));
        }
        self.replace(&self.root.join("batch"), "batch", &w.0)?;
        File::open(&self.root)?.sync_all()?;
        self.apply(changes)
    }

    fn apply(&mut self, changes: &[Change]) -> Result<()> {
        for (name, body) in changes {
            let place = self.name(name);
            let path = self.root.join("n").join(&place);
            match body {
                Some(body) => {
                    let mut w = Writer::default();
                    w.bytes(name.as_bytes());
                    w.raw(body);
                    self.replace(&path, &place, &w.0)?;
                }
                None => match fs::remove_file(&path) {
                    Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
                    _ => self.step()?,
                },
            }
        }
        File::open(self.root.join("n"))?.sync_all()?;
        self.step()?;
        fs::remove_file(self.root.join("batch"))?;
        File::open(&self.root)?.sync_all()
    }
}

fn read_batch(b: &[u8]) -> Option<Vec<Change>> {
    let mut r = Reader(b);
    let mut out = vec![];
    while !r.is_empty() {
        let name = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        let there = r.byte()? == 1;
        let body = r.bytes()?.to_vec();
        out.push((name, there.then_some(body)));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// It stops at each place where it can stop. After that all changes are there or none.
    #[test]
    fn all_or_nothing() {
        let root = std::env::temp_dir().join(format!("pay-keep-{}", std::process::id()));
        let note = |k: &str, v: &str| (k.to_string(), Some(v.as_bytes().to_vec()));
        let mut seen = [0, 0];
        for stop in 0..12 {
            let _ = fs::remove_dir_all(&root);
            let mut f = Folder::open(&root, [7; 32]).unwrap();
            f.write(&[note("a", "1"), note("b", "1"), note("c", "1")]).unwrap();
            let before = f.all().unwrap();
            f.stop = Some(stop);
            let end = f.write(&[note("a", "2"), ("b".into(), None), note("d", "2")]);
            let after = Folder::open(&root, [7; 32]).unwrap().all().unwrap();
            let done = after != before;
            if done {
                assert_eq!(after.keys().map(|k| k.as_str()).collect::<String>(), "acd");
                assert_eq!((&after["a"][..], &after["d"][..]), (&b"2"[..], &b"2"[..]));
            }
            assert!(done || end.is_err());
            seen[usize::from(done)] += 1;
        }
        assert!(seen[0] == 2 && seen[1] == 10, "{seen:?}");
        // Nobody without the key can read it, and a file in the place of another is noticed.
        assert!(Folder::open(&root, [8; 32]).unwrap().all().is_err());
        let f = Folder::open(&root, [7; 32]).unwrap();
        fs::copy(root.join("n").join(f.name("a")), root.join("n").join(f.name("c"))).unwrap();
        assert!(f.all().is_err());
        fs::remove_dir_all(&root).unwrap();
    }
}
