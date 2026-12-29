//! The notes of one phone in a folder. Each note is a file, sealed with a key that is kept somewhere else, and neither
//! the name nor the content can be read without it.
//!
//! Several notes that belong together are first written into one file, `batch`. If the program stops in the middle, the rest is
//! done at the next start.

use crate::random;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use suite_core::crypto::{open_note, seal_note, Key};
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};
use suite_messages::seal::hash;
use suite_messages::turn::{Change, Keep};

pub struct Folder {
    root: PathBuf,
    key: Key,
}

fn trouble(e: std::io::Error) -> Fail {
    Fail::Disk(e.to_string())
}

fn damaged() -> Fail {
    Fail::Lost("a note on this phone is damaged, or it belongs to another key".into())
}

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

impl Folder {
    pub fn open(root: &Path, key: Key) -> Result<Folder> {
        for d in ["n", "p"] {
            fs::create_dir_all(root.join(d)).map_err(trouble)?;
        }
        let f = Folder { root: root.to_path_buf(), key };
        match fs::read(f.root.join("batch")) {
            Ok(b) => {
                let plain = open_note(&f.key, b"batch", &b).ok_or_else(damaged)?;
                f.apply(&read_batch(&plain).ok_or_else(damaged)?)?;
                fs::remove_file(f.root.join("batch")).map_err(trouble)?;
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(trouble(e)),
        }
        Ok(f)
    }

    fn path(&self, name: &str) -> PathBuf {
        let folder = if name.starts_with("p/") { "p" } else { "n" };
        self.root.join(folder).join(hexed(&hash("note-name", &[&self.key, name.as_bytes()])[..20]))
    }

    pub fn there(&self, name: &str) -> bool {
        self.path(name).exists()
    }

    /// All notes that aren't pieces of files.
    pub fn all(&self) -> Result<BTreeMap<String, Vec<u8>>> {
        let mut paths = Vec::new();
        for e in fs::read_dir(self.root.join("n")).map_err(trouble)? {
            let path = e.map_err(trouble)?.path();
            if path.extension().is_some() {
                // Left over from a write that was cut off.
                let _ = fs::remove_file(&path);
                continue;
            }
            paths.push(path);
        }
        // Each message is a file, and there can be many thousands. The app shows nothing before they are read, so all processors help.
        let hands = std::thread::available_parallelism().map_or(1, |n| n.get()).min(8);
        let part = paths.len().div_ceil(hands).max(64);
        std::thread::scope(|s| {
            let all: Vec<_> = paths.chunks(part).map(|c| s.spawn(move || self.some(c))).collect();
            let mut out = BTreeMap::new();
            for t in all {
                out.extend(t.join().map_err(|_| damaged())??);
            }
            Ok(out)
        })
    }

    fn some(&self, paths: &[PathBuf]) -> Result<Vec<(String, Vec<u8>)>> {
        let one = |path: &PathBuf| {
            let (name, body) = self.read(path)?;
            (self.path(&name) == *path).then_some((name, body)).ok_or_else(damaged)
        };
        paths.iter().map(one).collect()
    }

    fn read(&self, path: &Path) -> Result<(String, Vec<u8>)> {
        let b = fs::read(path).map_err(trouble)?;
        let place = path.file_name().and_then(|n| n.to_str()).unwrap_or_default();
        let plain = open_note(&self.key, place.as_bytes(), &b).ok_or_else(damaged)?;
        let mut r = Reader(&plain);
        let name = r.bytes().and_then(|n| String::from_utf8(n.to_vec()).ok()).ok_or_else(damaged)?;
        Ok((name, r.0.to_vec()))
    }

    /// Written beside it first, so the old one or the new one is there, and never half of one.
    fn replace(&self, path: &Path, place: &str, plain: &[u8]) -> Result<()> {
        let mut salt = [0; 24];
        random(&mut salt);
        let tmp = path.with_extension("tmp");
        let mut f = File::create(&tmp).map_err(trouble)?;
        f.write_all(&seal_note(&self.key, place.as_bytes(), salt, plain)).map_err(trouble)?;
        f.sync_data().map_err(trouble)?;
        fs::rename(&tmp, path).map_err(trouble)
    }

    fn apply(&self, changes: &[Change]) -> Result<()> {
        for (name, body) in changes {
            let path = self.path(name);
            match body {
                Some(body) => {
                    let mut w = Writer::default();
                    w.bytes(name.as_bytes());
                    w.raw(body);
                    let place = path.file_name().and_then(|n| n.to_str()).unwrap_or_default();
                    self.replace(&path, place, &w.0)?;
                }
                None => match fs::remove_file(&path) {
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(trouble(e)),
                    _ => {}
                },
            }
        }
        // The names are safe on the disk only after their folders are.
        for d in ["n", "p"] {
            File::open(self.root.join(d)).and_then(|f| f.sync_all()).map_err(trouble)?;
        }
        Ok(())
    }
}

fn read_batch(b: &[u8]) -> Option<Vec<Change>> {
    let mut r = Reader(b);
    let mut out = vec![];
    while !r.is_empty() {
        let name = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        let body = if r.byte()? == 1 { Some(r.bytes()?.to_vec()) } else { None };
        out.push((name, body));
    }
    Some(out)
}

impl Keep for Folder {
    fn write(&self, changes: &[Change]) -> Result<()> {
        // Pieces are large and nothing depends on when they come, as long as they are there before what names them.
        let (pieces, rest): (Vec<Change>, Vec<Change>) =
            changes.iter().cloned().partition(|(k, v)| k.starts_with("p/") && v.is_some());
        if !pieces.is_empty() {
            self.apply(&pieces)?;
        }
        if rest.len() > 1 {
            let mut w = Writer::default();
            for (name, body) in &rest {
                w.bytes(name.as_bytes());
                w.byte(body.is_some().into());
                if let Some(b) = body {
                    w.bytes(b);
                }
            }
            self.replace(&self.root.join("batch"), "batch", &w.0)?;
            File::open(&self.root).and_then(|f| f.sync_all()).map_err(trouble)?;
        }
        self.apply(&rest)?;
        if rest.len() > 1 {
            fs::remove_file(self.root.join("batch")).map_err(trouble)?;
        }
        Ok(())
    }

    fn get(&self, key: &str) -> Result<Option<Vec<u8>>> {
        let path = self.path(key);
        if !path.exists() {
            return Ok(None);
        }
        let (name, body) = self.read(&path)?;
        if name != key {
            return Err(damaged());
        }
        Ok(Some(body))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_batch_is_all_or_nothing() {
        let root = std::env::temp_dir().join(format!("keep-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let f = Folder::open(&root, [1; 32]).unwrap();
        f.write(&[("a".into(), Some(vec![1])), ("b".into(), Some(vec![2])), ("p/x".into(), Some(vec![3]))]).unwrap();
        assert_eq!(f.all().unwrap().len(), 2);
        assert_eq!(f.get("p/x").unwrap(), Some(vec![3]));
        // The program stopped after the batch was written, and before all of it was done.
        let mut w = Writer::default();
        for (n, b) in [("a", Some(9)), ("b", None), ("c", Some(8))] {
            w.bytes(n.as_bytes());
            w.byte(b.is_some().into());
            b.iter().for_each(|b| w.bytes(&[*b]));
        }
        f.replace(&root.join("batch"), "batch", &w.0).unwrap();
        fs::write(root.join("n/half.tmp"), b"x").unwrap();
        let f = Folder::open(&root, [1; 32]).unwrap();
        let all = f.all().unwrap();
        assert_eq!((all.len(), &all["a"], &all["c"]), (2, &vec![9], &vec![8]));
        // Another key opens nothing.
        assert!(Folder::open(&root, [2; 32]).unwrap().all().is_err());
        // Two notes that somebody swapped are noticed.
        let (a, c) = (f.path("a"), f.path("c"));
        let x = fs::read(&a).unwrap();
        fs::copy(&c, &a).unwrap();
        fs::write(&c, x).unwrap();
        assert!(f.all().is_err());
        fs::remove_dir_all(&root).unwrap();
    }
}
