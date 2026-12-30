//! What somebody asks for in another terminal. Only one program may work on a folder, so it is left in the folder as a
//! file for the one that does. It stays there until it is done, also if the host can't be reached for a while.

use crate::now;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use suite_core::crypto::Key;
use suite_core::disk::write_whole;
use suite_core::drive::{hex, Drive};
use suite_core::model::Id;
use suite_core::{Fail, Result};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Wish {
    Restore(Id, Id),
    Rewind(u64),
    /// `to` is the generation it goes to. It is written down before the first try, or a second one would change the key
    /// again.
    NewKey {
        to: Option<u32>,
        when: Option<u64>,
    },
}

impl Wish {
    fn write(&self) -> String {
        match self {
            Wish::Restore(file, version) => format!("restore {} {}", hex(file), hex(version)),
            Wish::Rewind(when) => format!("rewind {when}"),
            Wish::NewKey { to, when } => {
                format!(
                    "new-key {} {}",
                    to.map_or("-".into(), |t| t.to_string()),
                    when.map_or("-".into(), |w| w.to_string())
                )
            }
        }
    }

    fn read(text: &str) -> Option<Wish> {
        let words: Vec<&str> = text.split(' ').collect();
        match words[..] {
            ["restore", file, version] => Some(Wish::Restore(id(file)?, id(version)?)),
            ["rewind", when] => Some(Wish::Rewind(when.parse().ok()?)),
            ["new-key", to, when] => {
                let to = if to == "-" { None } else { Some(to.parse().ok()?) };
                let when = if when == "-" { None } else { Some(when.parse().ok()?) };
                Some(Wish::NewKey { to, when })
            }
            _ => None,
        }
    }
}

fn id(hex: &str) -> Option<Id> {
    u128::from_str_radix(hex, 16).ok().filter(|_| hex.len() == 32).map(u128::to_be_bytes)
}

fn place(dir: &Path) -> PathBuf {
    dir.join(".allodial-drive/wishes")
}

pub fn leave(dir: &Path, w: &Wish) -> Result<()> {
    fs::create_dir_all(place(dir))?;
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    write_whole(&place(dir).join(format!("{n}.wish")), w.write().as_bytes())
}

/// Says what was done, and what couldn't be done yet, with the reason. What was asked for after that waits too.
pub fn carry_out(d: &mut Drive, dir: &Path, roots: &[Key]) -> Result<(Vec<String>, Option<String>)> {
    let Ok(entries) = fs::read_dir(place(dir)) else { return Ok((vec![], None)) };
    let mut all = BTreeMap::new();
    for e in entries {
        let p = e?.path();
        if p.extension().is_some_and(|x| x == "wish") {
            all.insert(p.clone(), fs::read_to_string(&p)?);
        }
    }
    let mut done = Vec::new();
    for (p, text) in all {
        let Some(mut w) = Wish::read(&text) else {
            fs::remove_file(p)?;
            continue;
        };
        if let Wish::NewKey { to: to @ None, .. } = &mut w {
            *to = Some(d.generation() + 1);
            write_whole(&p, w.write().as_bytes())?;
        }
        match one(d, &w, roots) {
            Err(Fail::Crash) => return Err(Fail::Crash),
            Err(e) if e.passes() || matches!(e, Fail::Host(_)) => return Ok((done, Some(e.to_string()))),
            r => done.push(r.unwrap_or_else(|e| e.to_string())),
        }
        fs::remove_file(p)?;
    }
    Ok((done, None))
}

fn one(d: &mut Drive, w: &Wish, roots: &[Key]) -> Result<String> {
    match *w {
        Wish::Restore(file, version) => d.restore(file, version).map(|()| "an old version is put back".into()),
        Wish::Rewind(when) => put_back(d, when),
        Wish::NewKey { to, when } => {
            let to = to.unwrap_or(d.generation() + 1);
            while d.generation() < to {
                // One at a time, as with words nobody knows which of the later ones another computer has taken.
                let at = roots.iter().position(|r| Some(r) == d.roots().last()).unwrap_or(0);
                let later = &roots[at..];
                let n = d.one_at_a_time(later)?;
                d.next_generation_and(&later[..n], later.get(n))?;
            }
            Ok(match when {
                Some(when) => format!("this folder has the new key, and {}", put_back(d, when)?),
                None => "this folder has the new key".into(),
            })
        }
    }
}

fn put_back(d: &mut Drive, when: u64) -> Result<String> {
    let then = d.time().saturating_sub(now().saturating_sub(when));
    d.rewind(then).map(|n| format!("{n} files and folders are put back to how they were"))
}
