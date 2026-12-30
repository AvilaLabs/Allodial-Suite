//! What is known about the files: every version of every file, and where each file belongs.
//!
//! Knowledge only ever grows. A new version names the versions it was made from, and a version that no
//! other one was made from is a head. Deleting is a version too. Computers that know the same operations
//! agree on everything, in whatever order they learned them.

use crate::crypto::{th, Key, Proof, Seal};
use crate::wire::{Reader, Writer};
use std::collections::{BTreeMap, BTreeSet};

pub type Id = [u8; 16];
/// Bytes with '/' between the names, relative to the folder. Linux allows names that aren't text.
pub type Path = Vec<u8>;
/// A counter that is always above everything seen so far, then the computer.
pub type Stamp = (u64, u8);

/// The folder's own folder, which is never synced.
pub const META: &[u8] = b".allodial-drive";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileData {
    pub size: u64,
    pub hash: [u8; 32],
    pub executable: bool,
    pub modified: (i64, u32),
    /// What the pieces are sealed under: which key, as `which` says it, and the id theirs is made from.
    pub sealed: (u32, Id),
    pub parts: Vec<[u8; 32]>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Content {
    File(FileData),
    Folder,
    Deleted,
}

impl Content {
    /// The same to somebody looking at the folder.
    pub fn same(&self, other: &Content) -> bool {
        match (self, other) {
            (Content::File(a), Content::File(b)) => {
                a.size == b.size && a.hash == b.hash && a.executable == b.executable
            }
            (a, b) => a == b,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Version {
    pub id: Id,
    pub parents: Vec<Id>,
    pub stamp: Stamp,
    /// Seconds since 1970 by the host's clock, when it was recorded. Only for showing.
    pub when: u64,
    pub content: Content,
    /// Saved by itself while somebody went on writing, a moment after the version it was made from. So nobody will want
    /// that one back.
    pub goes_on: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Op {
    Version {
        file: Id,
        version: Version,
    },
    /// Where a file belongs, and since when by the host's clock.
    Place {
        file: Id,
        stamp: Stamp,
        when: u64,
        path: Path,
    },
    /// A computer couldn't get this version from the host. Whoever has it sends it again.
    Need {
        file: Id,
        version: Id,
    },
    /// It was sent again.
    Again {
        file: Id,
        version: Id,
    },
    /// The host spoiled the pieces of a version, so the same content was sealed again under other names.
    Sealed {
        file: Id,
        version: Id,
        stamp: Stamp,
        sealed: (u32, Id),
        parts: Vec<[u8; 32]>,
    },
    /// Somebody has moved to the next key. Nothing written under this one is heard by them any more.
    Over,
    /// How much of a computer's row under the last key still counts. What came after that may be a thief's.
    Cut {
        computer: u8,
        to: u64,
    },
    /// A stretch of another computer's row got lost, and what it said is said again here.
    Passed {
        computer: u8,
        from: u64,
        to: u64,
    },
    /// Two computers wrote under this number, and the one that still does has to say everything again under
    /// another one.
    Twice {
        computer: u8,
    },
    /// The host doesn't give what belongs to this part of a computer's row.
    Unread {
        computer: u8,
        from: u64,
        to: u64,
    },
    /// The files are at another host now, and `code` is how a program finds it. Whoever is still here can go along.
    At {
        stamp: Stamp,
        host: [u8; 32],
        code: String,
    },
    /// What the person calls a computer.
    Called {
        computer: u8,
        stamp: Stamp,
        name: String,
    },
    /// The computer that has this number since then had another one before, where it said its name at `before`.
    Was {
        stamp: Stamp,
        before: Stamp,
    },
    /// Nobody wants this old version any more, so its pieces can go. Or somebody does after all.
    Removed {
        file: Id,
        version: Id,
        stamp: Stamp,
        when: u64,
        gone: bool,
    },
    /// How many days old versions stay.
    Keep {
        stamp: Stamp,
        days: u32,
    },
}

/// Old versions and deleted files stay this many days, unless somebody chooses another number.
pub const KEEP: u32 = 30;
/// No number of days, so they stay.
pub const FOREVER: u32 = 0;
const DAY: u64 = 86_400;
/// Whoever hasn't saved anything for this long has stopped writing.
pub const PAUSE: u64 = 600;
/// Somebody who writes for longer than this gets a version for each hour.
const STRETCH: u64 = 3600;

pub fn valid_path(p: &[u8]) -> bool {
    !p.is_empty()
        && p.len() <= 4096
        && !p.contains(&0)
        && p.split(|&b| b == b'/').all(|n| !n.is_empty() && n.len() <= 255 && n != b"." && n != b"..")
        && p.split(|&b| b == b'/').next() != Some(META)
}

pub fn write_ops(ops: &[Op]) -> Vec<u8> {
    let mut w = Writer::default();
    for op in ops {
        match op {
            Op::Version { file, version: v } => {
                w.byte(1);
                w.raw(file);
                w.raw(&v.id);
                w.num(v.parents.len() as u64);
                v.parents.iter().for_each(|p| w.raw(p));
                w.num(v.stamp.0);
                w.byte(v.stamp.1);
                w.num(v.when);
                match &v.content {
                    Content::Deleted => w.byte(0),
                    Content::Folder => w.byte(1),
                    Content::File(f) => {
                        w.byte(2 + u8::from(f.executable) + 2 * u8::from(v.goes_on));
                        w.num(f.size);
                        w.raw(&f.hash);
                        w.raw(&f.modified.0.to_be_bytes());
                        w.num(f.modified.1.into());
                        w.num(f.sealed.0.into());
                        w.raw(&f.sealed.1);
                        w.num(f.parts.len() as u64);
                        f.parts.iter().for_each(|p| w.raw(p));
                    }
                }
            }
            Op::Place { file, stamp, when, path } => {
                w.byte(2);
                w.raw(file);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.num(*when);
                w.bytes(path);
            }
            Op::Need { file, version } => {
                w.byte(3);
                w.raw(file);
                w.raw(version);
            }
            Op::Again { file, version } => {
                w.byte(4);
                w.raw(file);
                w.raw(version);
            }
            Op::Sealed { file, version, stamp, sealed, parts } => {
                w.byte(5);
                w.raw(file);
                w.raw(version);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.num(sealed.0.into());
                w.raw(&sealed.1);
                w.num(parts.len() as u64);
                parts.iter().for_each(|p| w.raw(p));
            }
            Op::Over => w.byte(6),
            Op::Cut { computer, to } => {
                w.byte(7);
                w.byte(*computer);
                w.num(*to);
            }
            Op::Passed { computer, from, to } => {
                w.byte(8);
                w.byte(*computer);
                w.num(*from);
                w.num(*to);
            }
            Op::Twice { computer } => {
                w.byte(9);
                w.byte(*computer);
            }
            Op::Unread { computer, from, to } => {
                w.byte(10);
                w.byte(*computer);
                w.num(*from);
                w.num(*to);
            }
            Op::At { stamp, host, code } => {
                w.byte(15);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.raw(host);
                w.bytes(code.as_bytes());
            }
            Op::Called { computer, stamp, name } => {
                w.byte(11);
                w.byte(*computer);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.bytes(name.as_bytes());
            }
            Op::Was { stamp, before } => {
                w.byte(12);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.num(before.0);
                w.byte(before.1);
            }
            Op::Removed { file, version, stamp, when, gone } => {
                w.byte(13);
                w.raw(file);
                w.raw(version);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.num(*when);
                w.byte((*gone).into());
            }
            Op::Keep { stamp, days } => {
                w.byte(14);
                w.num(stamp.0);
                w.byte(stamp.1);
                w.num((*days).into());
            }
        }
    }
    w.0
}

pub fn read_ops(bytes: &[u8]) -> Option<Vec<Op>> {
    let mut r = Reader(bytes);
    let mut ops = Vec::new();
    while !r.is_empty() {
        ops.push(match r.byte()? {
            1 => {
                let file = r.array()?;
                let id = r.array()?;
                let parents = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
                let stamp = (r.num()?, r.byte()?);
                let when = r.num()?;
                let kind = r.byte()?;
                let content = match kind {
                    0 => Content::Deleted,
                    1 => Content::Folder,
                    2..=5 => Content::File(FileData {
                        size: r.num()?,
                        hash: r.array()?,
                        executable: kind & 1 == 1,
                        modified: (i64::from_be_bytes(r.array()?), r.num()?.try_into().ok()?),
                        sealed: (r.num()?.try_into().ok()?, r.array()?),
                        parts: (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?,
                    }),
                    _ => return None,
                };
                Op::Version { file, version: Version { id, parents, stamp, when, content, goes_on: kind > 3 } }
            }
            2 => {
                let (file, stamp) = (r.array()?, (r.num()?, r.byte()?));
                let (when, path) = (r.num()?, r.bytes()?.to_vec());
                if !valid_path(&path) {
                    return None;
                }
                Op::Place { file, stamp, when, path }
            }
            3 => Op::Need { file: r.array()?, version: r.array()? },
            4 => Op::Again { file: r.array()?, version: r.array()? },
            5 => Op::Sealed {
                file: r.array()?,
                version: r.array()?,
                stamp: (r.num()?, r.byte()?),
                sealed: (r.num()?.try_into().ok()?, r.array()?),
                parts: (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?,
            },
            6 => Op::Over,
            7 => Op::Cut { computer: r.byte()?, to: r.num()? },
            8 => Op::Passed { computer: r.byte()?, from: r.num()?, to: r.num()? },
            9 => Op::Twice { computer: r.byte()? },
            10 => Op::Unread { computer: r.byte()?, from: r.num()?, to: r.num()? },
            11 => Op::Called {
                computer: r.byte()?,
                stamp: (r.num()?, r.byte()?),
                name: String::from_utf8(r.bytes()?.to_vec()).ok()?,
            },
            13 => Op::Removed {
                file: r.array()?,
                version: r.array()?,
                stamp: (r.num()?, r.byte()?),
                when: r.num()?,
                gone: r.byte()? == 1,
            },
            15 => Op::At {
                stamp: (r.num()?, r.byte()?),
                host: r.array()?,
                code: String::from_utf8(r.bytes()?.to_vec()).ok()?,
            },
            14 => Op::Keep { stamp: (r.num()?, r.byte()?), days: r.num()?.try_into().ok()? },
            12 => Op::Was { stamp: (r.num()?, r.byte()?), before: (r.num()?, r.byte()?) },
            _ => return None,
        });
    }
    Some(ops)
}

#[derive(Default, Clone, PartialEq, Eq, Debug)]
pub struct File {
    pub place: Option<(Stamp, Path)>,
    /// Every place it ever had and since when, so that it can be found under an old name.
    pub places: BTreeMap<(Stamp, Path), u64>,
    pub versions: BTreeMap<Id, Version>,
    replaced: BTreeSet<Id>,
    resealed: BTreeMap<Id, Resealed>,
    /// What was last said about removing a version, and when.
    removed: BTreeMap<Id, (Stamp, u64, bool)>,
}

/// When, under which key, and the pieces.
type Resealed = (Stamp, (u32, Id), Vec<[u8; 32]>);

impl File {
    pub fn heads(&self) -> impl Iterator<Item = &Version> {
        self.versions.values().filter(|v| !self.replaced.contains(&v.id))
    }

    /// For each version, those that were made from it.
    pub fn next(&self) -> BTreeMap<Id, Vec<&Version>> {
        let mut next: BTreeMap<Id, Vec<&Version>> = BTreeMap::new();
        for v in self.versions.values() {
            v.parents.iter().for_each(|p| next.entry(*p).or_default().push(v));
        }
        next
    }

    /// If a version was only saved in the middle of writing, the one that was saved after it.
    pub fn goes_on_to<'a>(&self, next: &BTreeMap<Id, Vec<&'a Version>>, version: Id) -> Option<&'a Version> {
        match next.get(&version)?[..] {
            [one] if one.goes_on => Some(one),
            _ => None,
        }
    }

    /// Whether what is saved now, after `version`, belongs to the same stretch of writing: nobody paused for long, and it
    /// didn't begin more than an hour ago.
    pub fn same_stretch(&self, version: Id, now: u64) -> bool {
        let Some(mut v) = self.versions.get(&version) else { return false };
        if now.saturating_sub(v.when) >= PAUSE {
            return false;
        }
        while let Some(before) = v.parents.first().and_then(|p| self.versions.get(p)).filter(|_| v.goes_on) {
            v = before;
            if now.saturating_sub(v.when) >= STRETCH {
                return false;
            }
        }
        true
    }

    fn reseal(&mut self, version: Id) {
        if let (Some(v), Some((_, sealed, parts))) = (self.versions.get_mut(&version), self.resealed.get(&version)) {
            if let Content::File(f) = &mut v.content {
                (f.sealed, f.parts) = (*sealed, parts.clone());
            }
        }
    }

    /// An old version that was removed for good, and when. What is still in use never counts as that.
    pub fn removed(&self, version: Id) -> Option<u64> {
        let &(_, when, gone) = self.removed.get(&version)?;
        let living = |v: &Version| v.content != Content::Deleted && !self.replaced.contains(&v.id);
        (gone && !self.versions.get(&version).is_some_and(living)).then_some(when)
    }

    /// Which removal it was that a version is gone by.
    pub(crate) fn removed_by(&self, version: Id) -> Option<Stamp> {
        self.removed(version)?;
        self.removed.get(&version).map(|r| r.0)
    }

    /// Somebody removed it at some time, even if that was taken back.
    pub(crate) fn ever_removed(&self, version: Id) -> bool {
        self.removed.contains_key(&version)
    }

    /// Leaves only the versions from up to a moment.
    pub fn forget_after(&mut self, when: u64) {
        self.versions.retain(|_, v| v.when <= when);
        self.removed.retain(|_, r| r.1 <= when);
        self.replaced = self.versions.values().flat_map(|v| v.parents.iter().copied()).collect();
    }

    /// What can be seen of it, the newest first.
    pub fn living(&self) -> Vec<&Version> {
        let mut v: Vec<_> = self.heads().filter(|v| v.content != Content::Deleted).collect();
        v.sort_by_key(|v| std::cmp::Reverse((v.stamp, v.id)));
        v
    }
}

/// What should be at a path.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Want {
    /// Every file and head that this stands for. A change here is made from all of them.
    pub covers: Vec<(Id, Id)>,
    pub content: Content,
}

#[derive(Default, Clone, PartialEq, Eq, Debug)]
pub struct State {
    pub files: BTreeMap<Id, File>,
    pub counter: u64,
    /// Another computer uses the next key by now.
    pub over: bool,
    /// How much of each row under the last key counts.
    pub cut: BTreeMap<u8, u64>,
    /// What the computers are called, and since when. A number can go from one computer to another.
    pub called: BTreeMap<u8, BTreeMap<Stamp, String>>,
    /// Who the computer was that took a number then.
    pub was: BTreeMap<Stamp, Stamp>,
    /// How long old versions stay, if somebody has chosen that.
    pub keep: Option<(Stamp, u32)>,
    /// The host that somebody has gone to last, and how to find it.
    pub at: Option<(Stamp, [u8; 32], String)>,
}

impl State {
    pub fn apply(&mut self, op: &Op) {
        match op {
            Op::Version { file, version } => {
                self.counter = self.counter.max(version.stamp.0);
                let f = self.files.entry(*file).or_default();
                f.replaced.extend(version.parents.iter().copied());
                f.versions.entry(version.id).or_insert_with(|| version.clone());
                f.reseal(version.id);
            }
            Op::Place { file, stamp, when, path } => {
                self.counter = self.counter.max(stamp.0);
                let f = self.files.entry(*file).or_default();
                let new = (*stamp, path.clone());
                if f.place.as_ref().is_none_or(|old| *old < new) {
                    f.place = Some(new.clone());
                }
                // Two computers that took one number at the same time can say the same thing under one stamp.
                let since = f.places.entry(new).or_insert(*when);
                *since = (*since).min(*when);
            }
            Op::Sealed { file, version, stamp, sealed, parts } => {
                self.counter = self.counter.max(stamp.0);
                let f = self.files.entry(*file).or_default();
                let new = (*stamp, *sealed, parts.clone());
                if f.resealed.get(version).is_none_or(|old| *old < new) {
                    f.resealed.insert(*version, new);
                }
                f.reseal(*version);
            }
            Op::Removed { file, version, stamp, when, gone } => {
                self.counter = self.counter.max(stamp.0);
                let known = self.files.entry(*file).or_default().removed.entry(*version).or_default();
                *known = (*known).max((*stamp, *when, *gone));
            }
            Op::Keep { stamp, days } => {
                self.counter = self.counter.max(stamp.0);
                self.keep = self.keep.max(Some((*stamp, *days)));
            }
            Op::At { stamp, host, code } => {
                self.counter = self.counter.max(stamp.0);
                let new = Some((*stamp, *host, code.clone()));
                if self.at < new {
                    self.at = new;
                }
            }
            Op::Over => self.over = true,
            Op::Called { computer, stamp, name } => {
                self.counter = self.counter.max(stamp.0);
                let known = self.called.entry(*computer).or_default().entry(*stamp).or_default();
                *known = name.clone().max(std::mem::take(known));
            }
            Op::Was { stamp, before } => {
                self.counter = self.counter.max(stamp.0);
                let known = self.was.entry(*stamp).or_insert(*before);
                *known = (*known).min(*before);
            }
            Op::Cut { computer, to } => {
                let c = self.cut.entry(*computer).or_default();
                *c = (*c).max(*to);
            }
            Op::Need { .. } | Op::Again { .. } | Op::Passed { .. } | Op::Twice { .. } | Op::Unread { .. } => {}
        }
    }

    /// Who did something: the first number that computer had, and how many had it before.
    pub fn who(&self, stamp: Stamp) -> (u8, u32) {
        let mut stamp = stamp;
        loop {
            let names = self.called.get(&stamp.1);
            let since = names.and_then(|all| all.range(..=stamp).next_back()).map_or((0, stamp.1), |n| *n.0);
            // It says both at once.
            match self.was.get(&since) {
                Some(before) if *before < since => stamp = *before,
                _ => {
                    let before = names.map_or(0, |all| all.range(..=stamp).count().saturating_sub(1));
                    return (stamp.1, before as u32);
                }
            }
        }
    }

    /// Everything, as operations.
    pub fn dump(&self) -> Vec<Op> {
        let mut ops: Vec<Op> = self.cut.iter().map(|(&computer, &to)| Op::Cut { computer, to }).collect();
        if self.over {
            ops.push(Op::Over);
        }
        for (&computer, (stamp, name)) in self.called.iter().flat_map(|(c, all)| all.iter().map(move |n| (c, n))) {
            ops.push(Op::Called { computer, stamp: *stamp, name: name.clone() });
        }
        ops.extend(self.was.iter().map(|(&stamp, &before)| Op::Was { stamp, before }));
        ops.extend(self.keep.map(|(stamp, days)| Op::Keep { stamp, days }));
        ops.extend(self.at.iter().map(|(stamp, host, code)| Op::At { stamp: *stamp, host: *host, code: code.clone() }));
        for (id, f) in &self.files {
            for ((stamp, path), when) in &f.places {
                ops.push(Op::Place { file: *id, stamp: *stamp, when: *when, path: path.clone() });
            }
            for (version, (stamp, sealed, parts)) in &f.resealed {
                let (version, stamp, sealed, parts) = (*version, *stamp, *sealed, parts.clone());
                ops.push(Op::Sealed { file: *id, version, stamp, sealed, parts });
            }
            for (&version, &(stamp, when, gone)) in &f.removed {
                ops.push(Op::Removed { file: *id, version, stamp, when, gone });
            }
            ops.extend(f.versions.values().map(|v| Op::Version { file: *id, version: v.clone() }));
        }
        ops
    }

    /// How many days old versions stay. Anything shorter than usual would only help somebody who wants to destroy them.
    pub fn keeps(&self) -> u32 {
        self.keep.map_or(KEEP, |k| if k.1 == FOREVER { FOREVER } else { k.1.max(KEEP) })
    }

    /// The old versions that can go: those that were replaced or deleted long enough ago, and those that were only saved
    /// in the middle of writing a day ago. On the days in `left` some computer was on for the last time. It may have
    /// seen any of those, and when it comes back its changes are put together with the others by way of what it saw.
    ///
    /// Without that version, whatever both sides have since then would be in the result twice.
    pub fn not_needed(&self, now: u64, left: &BTreeSet<u64>) -> Vec<(Id, Id)> {
        let (days, mut out) = (u64::from(self.keeps()), Vec::new());
        if days == 0 {
            return out;
        }
        for (id, f) in &self.files {
            let next = f.next();
            for v in f.versions.values().filter(|v| matches!(v.content, Content::File(_)) && f.removed(v.id).is_none())
            {
                let Some(since) = next.get(&v.id).and_then(|n| n.iter().map(|c| c.when).max()) else { continue };
                let passed = now.saturating_sub(since);
                let seen = |c: &Version| left.range(v.when.min(c.when) / DAY..=c.when / DAY).next().is_some();
                let between = f.goes_on_to(&next, v.id).is_some_and(|c| passed >= DAY && !seen(c));
                if passed >= days * DAY || between {
                    out.push((*id, v.id));
                }
            }
        }
        out
    }

    /// What has to be recorded so that every path has one file. Both sides of a conflict stay: the newest
    /// keeps the name, and the other becomes a file of its own beside it.
    ///
    /// The ids come from the version that has to move, so two computers that do this separately record the
    /// same thing.
    pub fn settle(&self, me: u8, now: u64) -> Vec<Op> {
        let mut ops = Vec::new();
        let gone = |file: Id, id: Id, v: &Version| Op::Version {
            file,
            version: Version {
                id,
                parents: vec![v.id],
                stamp: v.stamp,
                when: v.when,
                content: Content::Deleted,
                goes_on: false,
            },
        };

        // Two versions of one file.
        for (id, f) in &self.files {
            let living = f.living();
            let Some((_, path)) = &f.place else { continue };
            let mut kept: Vec<&Content> = living.first().map(|v| &v.content).into_iter().collect();
            for v in living.iter().skip(1) {
                if v.content.same(kept[0]) {
                    continue;
                }
                if !kept.iter().any(|c| c.same(&v.content)) && v.content != Content::Folder {
                    kept.push(&v.content);
                    let file = made("split-file", v);
                    ops.push(Op::Place { file, stamp: v.stamp, when: v.when, path: beside(path, v, 0) });
                    let version =
                        Version { id: made("split-version", v), parents: vec![], goes_on: false, ..(*v).clone() };
                    ops.push(Op::Version { file, version });
                }
                ops.push(gone(*id, made("split-gone", v), v));
            }
        }
        if !ops.is_empty() {
            return ops;
        }

        // Two files at one path, or a file where a folder has to be.
        let mut folders = BTreeSet::new();
        let mut files = Vec::new();
        for (id, f) in &self.files {
            let (Some((_, path)), Some(&v)) = (&f.place, f.living().first()) else { continue };
            folders.extend(above(path).map(<[u8]>::to_vec));
            match v.content {
                Content::Folder => {
                    folders.insert(path.clone());
                }
                _ => files.push((id, path, v)),
            }
        }
        files.sort_by_key(|(id, path, v)| (path.to_vec(), std::cmp::Reverse((v.stamp, v.id)), **id));
        let mut taken: BTreeMap<Path, &Content> = BTreeMap::new();
        let mut moving = Vec::new();
        for (id, path, v) in files {
            match taken.get(path) {
                Some(c) if c.same(&v.content) => ops.push(gone(*id, made("twin-gone", v), v)),
                None if !folders.contains(path) => {
                    taken.insert(path.clone(), &v.content);
                }
                _ => moving.push((id, path, v)),
            }
        }
        for (id, path, v) in moving {
            let to = (0..).map(|n| beside(path, v, n)).find(|p| !folders.contains(p) && !taken.contains_key(p));
            let to = to.expect("there is always another name");
            taken.insert(to.clone(), &v.content);
            ops.push(Op::Place { file: *id, stamp: (self.counter.saturating_add(1), me), when: now, path: to });
        }
        ops
    }

    /// Of two files that are the same `settle` keeps one. When only a part of what was said counts, the one that was
    /// kept can be missing from it, and then the other has to come back.
    pub fn twins_come_back(&mut self) {
        let mut alone = Vec::new();
        for (id, f) in &self.files {
            for (gone, v) in f.heads().filter_map(|g| Some((g, f.versions.get(g.parents.first()?)?))) {
                let kept =
                    |(other, g): (&Id, &File)| other != id && g.versions.values().any(|o| o.content.same(&v.content));
                if gone.id == made("twin-gone", v) && !self.files.iter().any(kept) {
                    alone.push((*id, gone.id, v.id));
                }
            }
        }
        for (file, gone, v) in alone {
            let f = self.files.get_mut(&file).expect("just there");
            f.versions.remove(&gone);
            f.replaced.remove(&v);
        }
    }

    /// What the folder should look like. `settle` has to have nothing left to do.
    pub fn layout(&self) -> BTreeMap<Path, Want> {
        let mut all: BTreeMap<Path, Want> = BTreeMap::new();
        for (id, f) in &self.files {
            let Some((_, path)) = &f.place else { continue };
            for v in f.living() {
                let want =
                    all.entry(path.clone()).or_insert_with(|| Want { covers: vec![], content: v.content.clone() });
                if want.content.same(&v.content) {
                    want.covers.push((*id, v.id));
                }
            }
        }
        // A folder that was deleted on one computer while something was put in it on another.
        let missing: BTreeSet<Path> =
            all.keys().flat_map(|p| above(p)).filter(|p| !all.contains_key(*p)).map(<[u8]>::to_vec).collect();
        all.extend(missing.into_iter().map(|p| (p, Want { covers: vec![], content: Content::Folder })));
        all
    }
}

/// An id that follows from a version, for what `settle` does with it.
pub fn made(what: &str, v: &Version) -> Id {
    th(&format!("allodial-suite/v0/{what}"), &[&v.id])[..16].try_into().expect("sixteen")
}

/// The version that deletes a file because a folder it was in was deleted. It follows from the one that deletes
/// the folder, so they can be told to belong together and come back together.
pub fn gone_with(folder: Id, file: Id) -> Id {
    th("allodial-suite/v0/gone-with", &[&folder, &file])[..16].try_into().expect("sixteen")
}

/// The folders a path is in, from the top.
pub fn above(path: &[u8]) -> impl Iterator<Item = &[u8]> {
    path.iter().enumerate().filter(|(_, &b)| b == b'/').map(|(i, _)| &path[..i])
}

/// "notes.txt" becomes "notes (other version, 2026-12-27, 1a2b3c4d).txt".
fn beside(path: &[u8], v: &Version, attempt: u32) -> Path {
    let (y, m, d) = date(v.when);
    let mark: String = v.id[..4].iter().map(|b| format!("{b:02x}")).collect();
    let more = if attempt > 0 { format!(", {}", attempt + 1) } else { String::new() };
    with_note(path, &format!(" (other version, {y}-{m:02}-{d:02}, {mark}{more})"))
}

/// Puts a note before the ending of a name. A name that gets too long is cut short, and if the whole path
/// gets too long the file goes to the top of the folder, where there is room.
pub fn with_note(path: &[u8], note: &str) -> Path {
    let cut = path.iter().rposition(|&b| b == b'/').map_or(0, |i| i + 1);
    let (folder, name) = path.split_at(cut);
    let dot = name.iter().rposition(|&b| b == b'.').filter(|&i| i > 0 && name.len() - i <= 16).unwrap_or(name.len());
    let (stem, ending) = name.split_at(dot);
    let mut keep = stem.len().min(255 - note.len() - ending.len());
    while keep > 0 && keep < stem.len() && stem[keep] & 0xc0 == 0x80 {
        keep -= 1; // not in the middle of a letter
    }
    let name = [&stem[..keep], note.as_bytes(), ending].concat();
    if folder.len() + name.len() > 3000 {
        return name;
    }
    [folder, &name].concat()
}

/// Year, month and day in UTC.
pub fn date(seconds: u64) -> (u64, u64, u64) {
    let z = seconds / 86_400 + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + u64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1)
}

/// Tells the keys apart in everything that is sealed under one of them. It says nothing about the key.
pub fn which(root: &Key) -> u32 {
    u32::from_be_bytes(th("allodial-suite/v0/which", &[root])[..4].try_into().expect("four"))
}

fn root_of(roots: &[Key], sealed: (u32, Id)) -> Option<&Key> {
    roots.iter().rev().find(|r| which(r) == sealed.0)
}

/// The key of one file. Handing it over later shares that file and nothing else.
pub fn file_key(roots: &[Key], sealed: (u32, Id)) -> Option<Seal> {
    Some(Seal::new("file-key", root_of(roots, sealed)?, &sealed.1))
}

/// What the host has to see before it lets a piece of a file go.
pub fn file_proof(roots: &[Key], sealed: (u32, Id), hash: &[u8; 32]) -> Option<Proof> {
    Some(file_key(roots, sealed)?.proof("file-key", root_of(roots, sealed)?, &sealed.1, hash))
}

/// The versions that nobody gets to see, because something else stands for them. The side of a conflict that
/// became a file of its own is one, and so is one of two equal files at one path.
pub fn hidden(state: &State) -> Vec<(Id, &Version)> {
    let mut out = Vec::new();
    for (&id, f) in &state.files {
        let twin = |h: &Version| f.versions.values().any(|v| h.id == made("twin-gone", v));
        let all = f.living().is_empty() && f.heads().any(twin);
        out.extend(
            f.versions.values().filter(|v| all || f.versions.contains_key(&made("split-gone", v))).map(|v| (id, v)),
        );
    }
    out
}
