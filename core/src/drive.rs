//! One folder on one computer.
//!
//! Each round does the same things in the same order. It learns what the other computers did, looks at what
//! changed in the folder, records it, and then brings the folder in line. A round can be cut off anywhere
//! and the next one goes on from there.

use crate::crypto::{self, sha256, Key, Seal, PIECE_ROOM};
use crate::disk::{self, exists, join, move_new, stat, write_whole, Scan, Seen as OnDisk, Stat};
use crate::host::Name;
use crate::model::*;
use crate::rows::{checked, only_receives, read_journal, replay, unchecked, Event, Keep, Rows, DAY};
use crate::wire::{Reader, Writer};
use crate::{Fail, Result};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{Read, Write};
use std::ops::{Deref, DerefMut};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path as FsPath, PathBuf};

pub use crate::rows::{hex, history, Found, Outside, Random, Status};

#[derive(Clone, Debug, PartialEq, Eq)]
struct Entry {
    covers: Vec<(Id, Id)>,
    content: Content,
    stat: Stat,
}

pub struct Drive {
    rows: Rows,
    dir: PathBuf,
    meta: PathBuf,
    index: BTreeMap<Path, Entry>,
    /// Only one program at a time works on a folder.
    _alone: fs::File,
    asked: BTreeMap<(Id, Id), u64>,
    /// The index has something that can't be found again from the journal.
    index_ahead: bool,
    /// Paths that were being changed when the program was stopped, so what is there may not be the person's.
    brought: BTreeSet<Path>,
    /// What another computer had said already when it was found in the folder here.
    ours: Vec<(Id, Id)>,
    /// What is about to be changed. It is written down before the first change, if there is one.
    changing: Vec<Path>,
    /// Folders that something was moved in or out of, which the disk may not have written yet.
    touched: BTreeSet<PathBuf>,
    /// How long something that was moved out of the way is kept here, in seconds.
    pub aside_kept: u64,
    /// What the last check of the files here found.
    only_here: Option<OnlyHere>,
}

/// About a file that can't be brought here.
const NOBODY: &str =
    "doesn't have all of it, and no computer has sent it yet. One that is off may have it. If none does, delete the file";

/// Files that the host doesn't have, and that couldn't be sent.
struct OnlyHere {
    /// Which host was asked, and on which day.
    at: (Name, u64),
    /// When to try the next time.
    again: u64,
    hashes: BTreeSet<[u8; 32]>,
}

/// A folder is a computer among the others, and does what each of them does.
impl Deref for Drive {
    type Target = Rows;
    fn deref(&self) -> &Rows {
        &self.rows
    }
}

impl DerefMut for Drive {
    fn deref_mut(&mut self) -> &mut Rows {
        &mut self.rows
    }
}

/// The notes of a folder, in a folder inside of it.
struct OnThisDisk {
    meta: PathBuf,
    journal: fs::File,
}

impl Keep for OnThisDisk {
    fn entries(&self) -> Result<Vec<u8>> {
        Ok(fs::read(self.meta.join("journal"))?)
    }

    fn add(&mut self, bytes: &[u8]) -> Result<()> {
        self.journal.write_all(bytes)?;
        Ok(self.journal.sync_data()?)
    }

    fn cut(&mut self, len: u64) -> Result<()> {
        self.journal.set_len(len)?;
        Ok(self.journal.sync_all()?)
    }

    fn save(&mut self, name: &str, bytes: &[u8]) -> Result<()> {
        if name != "key" {
            return write_whole(&self.meta.join(name), bytes);
        }
        let new = self.meta.join("key.new");
        if exists(&new)? {
            fs::remove_file(&new)?;
        }
        write_private(&new, bytes)?;
        fs::rename(&new, self.meta.join(name))?;
        disk::sync_folder(&self.meta)
    }

    fn load(&self, name: &str) -> Result<Vec<u8>> {
        Ok(fs::read(self.meta.join(name))?)
    }
}

impl Drive {
    pub fn is_set_up(dir: &FsPath) -> bool {
        dir.join(".allodial-drive/ready").exists()
    }

    /// Sets up a folder. Whatever the host has under these keys is brought in, and what is already in the
    /// Sets up a folder. Whatever the host has under these keys is brought in, and what is already in the
    /// folder is kept. `roots` has the keys that may have been used, the oldest first.
    pub fn create(dir: &FsPath, roots: Vec<Key>, out: Outside) -> Result<(Drive, Found)> {
        Self::create_from(dir, roots, 0, out)
    }

    /// The same, and `first` says which one to begin with if none was used yet.
    pub fn create_from(dir: &FsPath, roots: Vec<Key>, first: u32, out: Outside) -> Result<(Drive, Found)> {
        let meta = dir.join(".allodial-drive");
        if Self::is_set_up(dir) {
            return Err(Fail::Disk("this folder is already set up".into()));
        }
        if exists(&meta)? {
            fs::remove_dir_all(&meta)?; // left over from a setup that was cut off
        }
        fs::create_dir_all(meta.join("tmp"))?;
        let alone = lock(&meta)?;
        fs::create_dir_all(meta.join("aside"))?;
        let journal = fs::File::options().append(true).create_new(true).open(meta.join("journal"))?;
        let keep = OnThisDisk { meta: meta.clone(), journal };
        let (rows, found) = Rows::start(Box::new(keep), roots, first, out)?;
        let mut d = Drive::on(dir, meta, rows, BTreeMap::new(), alone);
        d.start_fresh()?;
        d.save_index()?;
        d.save_places()?;
        d.point()?;
        write_whole(&d.meta.join("ready"), b"allodial-drive 0\n")?;
        Ok((d, found))
    }

    /// Goes on with a folder. The key isn't in it, so it has to be among these.
    pub fn open(dir: &FsPath, roots: &[Key], out: Outside) -> Result<Drive> {
        let meta = dir.join(".allodial-drive");
        if !Self::is_set_up(dir) {
            return Err(Fail::Disk("this folder isn't set up".into()));
        }
        let alone = lock(&meta)?;
        let journal = fs::File::options().append(true).open(meta.join("journal"))?;
        let keep = OnThisDisk { meta: meta.clone(), journal };
        let (from, mut index) = load_index(&meta)?.map_or((None, BTreeMap::new()), |(from, i)| (Some(from), i));
        let (mut unsure, mut brought) = (BTreeSet::new(), BTreeSet::new());
        let rows = Rows::open(Box::new(keep), roots, out, |end, event| match event {
            _ if from.is_none_or(|from| end <= from) => {}
            Event::Own { index: change, .. } => change_index(&mut index, change),
            Event::Changing { paths } => unsure.extend(paths.iter().cloned()),
            _ => {}
        })?;
        for path in unsure {
            let Some(e) = index.get(&path) else { continue };
            let at = join(dir, &path);
            let still = match e.content {
                Content::Folder => at.is_dir(),
                _ => stat(&at)?.is_some_and(|s| s.same_but_moved(&e.stat)),
            };
            if !still {
                // Neither an edit nor a deletion. If it turns out to be something else, it is a new file.
                index.remove(&path);
                brought.insert(path);
            }
        }
        for f in fs::read_dir(meta.join("tmp"))? {
            fs::remove_file(f?.path())?; // half downloaded
        }
        let mut d = Drive::on(dir, meta, rows, index, alone);
        d.brought = brought;
        Ok(d)
    }

    fn on(dir: &FsPath, meta: PathBuf, rows: Rows, index: BTreeMap<Path, Entry>, alone: fs::File) -> Drive {
        Drive {
            rows,
            dir: dir.to_path_buf(),
            meta,
            index,
            _alone: alone,
            asked: BTreeMap::new(),
            index_ahead: true,
            brought: BTreeSet::new(),
            ours: vec![],
            changing: vec![],
            touched: BTreeSet::new(),
            aside_kept: 600,
            only_here: None,
        }
    }

    pub fn round(&mut self) -> Result<()> {
        if !exists(&self.meta.join("ready"))? {
            // An unplugged disk or a deleted folder must never look like deleted files.
            return Err(Fail::Disk("the folder isn't there".into()));
        }
        self.status = Status::default();
        let r = self.follow().and_then(|()| self.receive());
        self.status.online = r.is_ok();
        self.keep_going(r, "receiving")?;
        if !self.status.online {
            // Nothing is decided without the host. What changed here is found again later.
            return self.list_changes();
        }
        if self.computer == 0 {
            return self.only_receive();
        }
        let r = self.say_everything().and_then(|()| self.introduce());
        if r.is_err() {
            return self.keep_going(r, "telling everything again");
        }
        let r = self.look();
        self.keep_going(r, "looking at the folder")?;
        // Before anything is taken away here, since it may be the only copy.
        let r = self.check_files();
        if r.is_err() {
            return self.keep_going(r, "checking what the host has");
        }
        let r = self.settle();
        self.keep_going(r, "settling")?;
        let r = self.arrange();
        self.keep_going(r, "changing the folder")?;
        let r = self.clear_aside();
        self.keep_going(r, "clearing up")?;
        let r = self.upkeep();
        self.keep_going(r, "upkeep")?;
        let me = self.confirmed();
        self.status.safe = self.status.notes.is_empty() && self.status.waiting.is_empty() && me >= self.end();
        Ok(())
    }

    /// Without a number of its own a computer can't say anything, and it can still get everything.
    fn only_receive(&mut self) -> Result<()> {
        if self.checked_day != self.unseen_from {
            let r = self.start_fresh();
            self.keep_going(r, "looking for a free number")?;
            self.checked_day = self.unseen_from;
        }
        if self.computer == 0 {
            let why = only_receives();
            self.status.notes.push(why);
        }
        let r = self.arrange();
        self.keep_going(r, "changing the folder")?;
        self.list_changes()
    }

    /// Trouble with one path is no reason to stop with the others.
    fn waits<T>(&mut self, path: &[u8], r: Result<T>) -> Result<Option<T>> {
        match r {
            Ok(t) => Ok(Some(t)),
            Err(Fail::Crash) => Err(Fail::Crash),
            Err(e) => {
                self.status.waiting.insert(path.to_vec(), e.to_string());
                Ok(None)
            }
        }
    }

    fn list_changes(&mut self) -> Result<()> {
        let scan = Scan::of(&self.dir)?;
        for (p, why) in &scan.unknown {
            self.status.waiting.insert(p.clone(), why.clone());
        }
        let why = if self.computer == 0 { "only here" } else { "waiting for the host" };
        for (p, s) in &scan.seen {
            let same = self.index.get(p).is_some_and(|e| match s {
                OnDisk::Folder => e.content == Content::Folder,
                OnDisk::File(st) => e.stat == *st,
            });
            if !same {
                self.status.waiting.insert(p.clone(), why.into());
            }
        }
        for p in self.index.keys().filter(|p| scan.missing(p)) {
            self.rows.status.waiting.insert(p.clone(), format!("deleted, {why}"));
        }
        Ok(())
    }

    // ---- what changed here --------------------------------------------------------------------

    /// Tells it, together with what it means for the index.
    fn tell_and_index(&mut self, ops: &[Op], gone: &[Path], new: &[(Path, Entry)]) -> Result<()> {
        let mut index = Writer::default();
        index.num(gone.len() as u64);
        gone.iter().for_each(|p| index.bytes(p));
        new.iter().for_each(|(p, e)| write_entry(&mut index, p, e));
        self.tell_with(ops, index.0)
    }

    fn look(&mut self) -> Result<()> {
        let scan = Scan::of(&self.dir)?;
        for (p, why) in &scan.unknown {
            self.status.waiting.insert(p.clone(), why.clone());
        }
        let want = self.state.layout();
        let mut missing: BTreeMap<Path, Entry> =
            self.index.iter().filter(|(p, _)| scan.missing(p)).map(|(p, e)| (p.clone(), e.clone())).collect();
        // Something else is there now: a folder where there was a file, or the other way round.
        for (p, s) in &scan.seen {
            if let Some(e) = self.index.get(p) {
                if (*s == OnDisk::Folder) != (e.content == Content::Folder) {
                    missing.insert(p.clone(), e.clone());
                }
            }
        }

        self.ours.clear();
        let mut found: Vec<(Path, Entry, Vec<Op>)> = Vec::new();
        let mut gone: Vec<Path> = Vec::new();
        for (path, s) in &scan.seen {
            if !valid_path(path) {
                self.status.waiting.insert(path.clone(), "the name is too long".into());
                continue;
            }
            let mut known = self.index.get(path).filter(|_| !missing.contains_key(path)).cloned();
            if let Some(e) = &mut known {
                // A file that belongs somewhere else by now, and is there too, isn't the one at this path.
                e.covers.retain(|(file, _)| match self.state.files.get(file).and_then(|f| f.place.as_ref()) {
                    Some((_, place)) => place == path || !scan.seen.contains_key(place),
                    // Named after another computer had moved to this key, so it doesn't count. If somebody here
                    // worked on it since, that is a new file.
                    None => false,
                });
            }
            let r = match s {
                OnDisk::Folder => Ok(self.look_at_folder(path, known, &want)),
                OnDisk::File(st) => self.look_at_file(path, *st, known, &want, &mut missing, &mut gone),
            };
            match r {
                Ok(Some((e, ops))) => found.push((path.clone(), e, ops)),
                Ok(None) => {}
                Err(Fail::Crash) => return Err(Fail::Crash),
                Err(e) => {
                    self.status.waiting.insert(path.clone(), e.to_string());
                }
            }
            if found.len() >= 500 {
                self.ours_as_well()?;
                self.record_found(&mut found, &mut gone)?;
            }
        }
        self.ours_as_well()?;
        self.record_found(&mut found, &mut gone)?;

        // What is left really was deleted.
        let mut ops = Vec::new();
        let mut folders: BTreeMap<&[u8], Id> = BTreeMap::new();
        for (path, e) in &missing {
            let with = above(path).find_map(|p| folders.get(p)).copied();
            let mut files: BTreeMap<Id, Vec<Id>> = BTreeMap::new();
            e.covers.iter().for_each(|&(file, head)| files.entry(file).or_default().push(head));
            for (file, heads) in files {
                // If it belongs somewhere else by now, it was moved and not deleted.
                let place = self.state.files.get(&file).and_then(|f| f.place.as_ref());
                if place.is_some_and(|p| p.1 != *path) {
                    continue;
                }
                let mut op = self.version_of(file, heads, Content::Deleted);
                if let (Op::Version { version, .. }, Some(folder)) = (&mut op, with) {
                    version.id = gone_with(folder, file);
                }
                if e.content == Content::Folder && with.is_none() {
                    folders.entry(path.as_slice()).or_insert(version_id(&op));
                }
                ops.push(op);
            }
        }
        // If something else is there by now, it has its own entry already.
        let gone: Vec<Path> =
            missing.into_iter().filter(|(p, e)| self.index.get(p) == Some(e)).map(|(p, _)| p).collect();
        self.tell_and_index(&ops, &gone, &[])?;
        self.index_ahead |= ops.is_empty() && !gone.is_empty();
        for p in gone {
            self.index.remove(&p);
        }
        self.save_index()
    }

    fn ours_as_well(&mut self) -> Result<()> {
        let ours = std::mem::take(&mut self.ours);
        self.rows.ours_as_well(&ours)
    }

    fn record_found(&mut self, found: &mut Vec<(Path, Entry, Vec<Op>)>, gone: &mut Vec<Path>) -> Result<()> {
        let mut ops = Vec::new();
        let mut new = Vec::new();
        for (path, e, o) in found.drain(..) {
            ops.extend(o);
            new.push((path, e));
        }
        self.tell_and_index(&ops, gone, &new)?;
        self.index_ahead |= ops.is_empty() && !(gone.is_empty() && new.is_empty());
        for p in gone.drain(..) {
            self.index.remove(&p);
        }
        self.index.extend(new);
        Ok(())
    }

    fn look_at_folder(
        &mut self,
        path: &Path,
        known: Option<Entry>,
        want: &BTreeMap<Path, Want>,
    ) -> Option<(Entry, Vec<Op>)> {
        if known.is_some() {
            return None;
        }
        let stat = Stat::default();
        if let Some(w) = want.get(path).filter(|w| w.content == Content::Folder) {
            if !self.brought.contains(path) {
                self.ours.extend(&w.covers);
            }
            return Some((Entry { covers: w.covers.clone(), content: Content::Folder, stat }, vec![]));
        }
        let file = self.id();
        let v = self.version_of(file, vec![], Content::Folder);
        let covers = vec![(file, version_id(&v))];
        Some((Entry { covers, content: Content::Folder, stat }, vec![self.place(file, path), v]))
    }

    fn look_at_file(
        &mut self,
        path: &Path,
        now: Stat,
        known: Option<Entry>,
        want: &BTreeMap<Path, Want>,
        missing: &mut BTreeMap<Path, Entry>,
        gone: &mut Vec<Path>,
    ) -> Result<Option<(Entry, Vec<Op>)>> {
        if known.as_ref().is_some_and(|e| e.stat == now) {
            return Ok(None);
        }
        let on_disk = join(&self.dir, path);
        disk::let_pass(&now);
        let mut data = FileData {
            size: now.size,
            hash: hash_file(&on_disk)?,
            executable: now.executable,
            modified: now.modified,
            sealed: (which(self.root()), [0; 16]),
            parts: vec![],
        };
        if stat(&on_disk)? != Some(now) {
            return Err(Fail::Disk("it is being changed right now".into()));
        }
        let same = |c: &Content| c.same(&Content::File(data.clone()));
        if let Some(e) = known.as_ref().filter(|e| same(&e.content)) {
            return Ok(Some((Entry { stat: now, ..e.clone() }, vec![])));
        }
        if let Some(w) = want.get(path).filter(|w| same(&w.content)) {
            if !self.brought.contains(path) {
                self.ours.extend(&w.covers);
            }
            return Ok(Some((Entry { covers: w.covers.clone(), content: w.content.clone(), stat: now }, vec![])));
        }
        if known.is_none() && now.size > 0 {
            // The same content was somewhere else a moment ago, so it was moved.
            let from = missing.iter().find(|(p, e)| *p != path && same(&e.content)).map(|(p, _)| p.clone());
            if let Some(from) = from {
                let e = missing.remove(&from).expect("just found");
                let ops = e.covers.iter().map(|&(file, _)| self.place(file, path)).collect();
                gone.push(from);
                return Ok(Some((Entry { stat: now, ..e }, ops)));
            }
        }

        // Something new. It goes to the host before anybody is told about it.
        data.sealed.1 = self.id();
        data.parts = self.send_file(&on_disk, &data)?;
        // If the power fails now, it must not look as if the file had been deleted or emptied.
        fs::File::open(&on_disk)?.sync_all()?;
        disk::sync_folder(on_disk.parent().expect("inside the folder"))?;
        if stat(&on_disk)? != Some(now) {
            return Err(Fail::Disk("it is being changed right now".into()));
        }
        let content = Content::File(data);
        let (ops, covers) = match known.filter(|e| !e.covers.is_empty()) {
            None => {
                let file = self.id();
                let v = self.version_of(file, vec![], content.clone());
                let covers = vec![(file, version_id(&v))];
                (vec![self.place(file, path), v], covers)
            }
            Some(e) => {
                let file = e.covers[0].0;
                let parents = e.covers.iter().filter(|c| c.0 == file).map(|c| c.1).collect();
                let v = self.version_of(file, parents, content.clone());
                let covers = vec![(file, version_id(&v))];
                let mut ops = vec![v];
                for &(other, head) in e.covers.iter().filter(|c| c.0 != file) {
                    ops.push(self.version_of(other, vec![head], Content::Deleted));
                }
                (ops, covers)
            }
        };
        Ok(Some((Entry { covers, content, stat: now }, ops)))
    }

    fn send_file(&mut self, from: &FsPath, data: &FileData) -> Result<Vec<[u8; 32]>> {
        let key = file_key(&self.roots, data.sealed).expect("our own generation");
        let mut f = fs::File::open(from)?;
        let mut whole = Sha256::new();
        let mut parts = Vec::new();
        loop {
            let mut part = Vec::new();
            (&mut f).take(PIECE_ROOM as u64).read_to_end(&mut part)?;
            if part.is_empty() {
                break;
            }
            whole.update(&part);
            self.put_part(&key, &part)?;
            parts.push(sha256(&part));
        }
        if whole.finalize()[..] != data.hash {
            return Err(Fail::Disk("it is being changed right now".into()));
        }
        Ok(parts)
    }

    // ---- bringing the folder in line ----------------------------------------------------------

    fn arrange(&mut self) -> Result<()> {
        if !self.state.settle(self.computer, self.time).is_empty() {
            if self.incomplete() {
                self.note("part of what the others said is missing, so nothing is changed here yet".into());
            }
            return Ok(()); // it couldn't be recorded yet, and has to be first
        }
        let want = self.state.layout();
        let differs = |path: &Path, w: &Want| self.index.get(path).is_none_or(|e| !e.content.same(&w.content));
        let mut paths: Vec<Path> = want.iter().filter(|(p, w)| differs(p, w)).map(|(p, _)| p.clone()).collect();
        paths.extend(self.index.keys().filter(|p| !want.contains_key(*p)).cloned());
        self.changing = paths;
        let r = self.arrange_to(&want);
        self.changing.clear();
        self.save_index()?;
        r
    }

    /// Called before anything in the folder is changed.
    fn touch(&mut self, path: &[u8]) -> Result<()> {
        if !self.changing.is_empty() {
            let paths = std::mem::take(&mut self.changing);
            if let Err(e) = self.write_event(Event::Changing { paths: paths.clone() }) {
                self.changing = paths;
                return Err(e);
            }
            self.index_ahead = true;
        }
        self.touched.insert(join(&self.dir, path).parent().expect("inside the folder").to_path_buf());
        self.point()
    }

    fn arrange_to(&mut self, want: &BTreeMap<Path, Want>) -> Result<()> {
        // Folders first, from the top.
        for (path, w) in want.iter().filter(|(_, w)| w.content == Content::Folder) {
            let at = join(&self.dir, path);
            if let Some(e) = self.index.get_mut(path).filter(|e| e.content == Content::Folder) {
                self.index_ahead |= e.covers != w.covers;
                e.covers = w.covers.clone();
                continue;
            }
            if self.index.contains_key(path) {
                let r = self.take_away(path);
                if self.waits(path, r)? != Some(true) {
                    continue;
                }
            }
            self.touch(path)?;
            match fs::DirBuilder::new().mode(0o700).create(&at) {
                Ok(()) => {
                    let e = Entry { covers: w.covers.clone(), content: Content::Folder, stat: Stat::default() };
                    self.index.insert(path.clone(), e);
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {} // the next look finds it
                Err(e) => {
                    self.status.waiting.insert(path.clone(), e.to_string());
                }
            }
        }

        // Files that only moved, without fetching them again.
        let mut leaving: BTreeMap<[u8; 32], Path> = BTreeMap::new();
        for (p, e) in &self.index {
            if let (Content::File(f), false) = (&e.content, want.contains_key(p)) {
                leaving.insert(f.hash, p.clone());
            }
        }
        for (path, w) in want {
            let Content::File(f) = &w.content else { continue };
            if self.index.contains_key(path) {
                continue;
            }
            let Some(from) = leaving.get(&f.hash).cloned() else { continue };
            let e = self.index[&from].clone();
            if !e.content.same(&w.content) || !stat(&join(&self.dir, &from)).is_ok_and(|s| s == Some(e.stat)) {
                continue;
            }
            self.touch(&from)?;
            self.touch(path)?;
            if let Ok(true) = move_new(&join(&self.dir, &from), &join(&self.dir, path)) {
                leaving.remove(&f.hash);
                self.index.remove(&from);
                let now = stat(&join(&self.dir, path)).ok().flatten();
                if let Some(now) = now.filter(|n| n.same_but_moved(&e.stat)) {
                    let e = Entry { covers: w.covers.clone(), content: w.content.clone(), stat: now };
                    self.index.insert(path.clone(), e);
                }
            }
        }

        // What shouldn't be there any more, from the bottom.
        let extra: Vec<Path> = self.index.keys().rev().filter(|p| !want.contains_key(*p)).cloned().collect();
        for path in extra {
            let r = self.take_away(&path);
            self.waits(&path, r)?;
        }

        // Files to add or replace.
        for (path, w) in want {
            let Content::File(f) = &w.content else { continue };
            if let Some(e) = self.index.get_mut(path) {
                if e.content.same(&w.content) {
                    self.index_ahead |= e.covers != w.covers || e.content != w.content;
                    e.covers = w.covers.clone();
                    e.content = w.content.clone();
                    continue;
                }
            }
            let r = self.bring(path, w, f);
            self.waits(path, r)?;
        }
        Ok(())
    }

    fn bring(&mut self, path: &Path, w: &Want, f: &FileData) -> Result<()> {
        let at = join(&self.dir, path);
        // Something there that hasn't been recorded yet is left alone. The next look finds it.
        match (self.index.get(path), stat(&at)?) {
            (Some(e), Some(now)) if e.stat == now => {}
            (Some(e), _) if e.content == Content::Folder => {}
            (_, None) if !exists(&at)? => {}
            _ => return Err(Fail::Disk("it changed here in the meantime".into())),
        }
        let which = w.covers.first().copied().unwrap_or_default();
        let before = self.retry.get(&which).copied().filter(|r| r.2 == f.sealed);
        if before.is_some_and(|r| self.time < r.0) {
            if self.removed_for_good(f) {
                return Ok(());
            }
            return Err(Fail::Lost(NOBODY.into()));
        }
        let tmp = self.meta.join("tmp").join(hex(&self.id()));
        let r = self.fetch(f, &tmp).and_then(|()| self.put_in_place(path, w, &tmp));
        if r != Err(Fail::Crash) && r.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        if let Err(Fail::Lost(_)) = &r {
            let wait = before.map_or(20, |r| (r.1 * 2).min(3600));
            self.rows.retry.insert(which, (self.rows.time + wait, wait, f.sealed));
            if self.asked.get(&which).is_none_or(|t| self.time < *t || self.time >= t + DAY) {
                self.tell(&[Op::Need { file: which.0, version: which.1 }])?;
                self.asked.insert(which, self.time);
            }
            if self.removed_for_good(f) {
                return Ok(());
            }
            return Err(Fail::Lost(NOBODY.into()));
        }
        r
    }

    /// Somebody removed an old version for good without knowing that a conflict had made a file of its own out of it.
    /// If no computer was there for the next month, the host has deleted what both are made of. The file stays in
    /// the list, as a computer that is off now may still have it, but nobody has to wait for it.
    fn removed_for_good(&self, f: &FileData) -> bool {
        let same = |v: &Version| matches!(&v.content, Content::File(d) if d.sealed == f.sealed);
        self.state.files.values().any(|g| g.versions.values().any(|v| g.ever_removed(v.id) && same(v)))
    }

    fn put_in_place(&mut self, path: &Path, w: &Want, tmp: &FsPath) -> Result<()> {
        let at = join(&self.dir, path);
        let changed = || Fail::Disk("it changed here in the meantime".into());
        if let Some(mode) = disk::mode(&at)?.filter(|_| self.index.contains_key(path)) {
            disk::set_mode(tmp, mode)?; // who may read it was decided here
        }
        let made = stat(tmp)?.ok_or_else(|| Fail::Disk("a file disappeared".into()))?;
        if self.index.contains_key(path) && !self.take_away(path)? {
            return Err(changed());
        }
        self.touch(path)?;
        if !move_new(tmp, &at)? {
            return Err(changed());
        }
        self.point()?;
        if let Some(now) = stat(&at)?.filter(|n| n.same_but_moved(&made)) {
            let e = Entry { covers: w.covers.clone(), content: w.content.clone(), stat: now };
            self.index.insert(path.clone(), e);
        }
        Ok(())
    }

    /// Downloads a version and checks every byte of it. Nobody else on this computer can read it.
    pub fn fetch(&self, f: &FileData, to: &FsPath) -> Result<()> {
        self.fetch_with(f, to, Rows::part)
    }

    fn fetch_with(
        &self,
        f: &FileData,
        to: &FsPath,
        part: fn(&Rows, &Seal, &[u8; 32]) -> Result<Vec<u8>>,
    ) -> Result<()> {
        let key =
            file_key(&self.roots, f.sealed).ok_or_else(|| Fail::Disk("sealed under a key we don't have".into()))?;
        let mut out = fs::File::options().write(true).create(true).truncate(true).mode(0o600).open(to)?;
        let mut whole = Sha256::new();
        for hash in &f.parts {
            let part = part(&self.rows, &key, hash)?;
            whole.update(&part);
            out.write_all(&part)?;
        }
        if whole.finalize()[..] != f.hash {
            return Err(Fail::Lost("gave back pieces that don't fit".into()));
        }
        let t = std::time::UNIX_EPOCH;
        let (s, n) = f.modified;
        let whole = std::time::Duration::from_secs(s.unsigned_abs());
        let t = if s >= 0 { t.checked_add(whole) } else { t.checked_sub(whole) };
        if let Some(t) = t.and_then(|t| t.checked_add(std::time::Duration::from_nanos(n.into()))) {
            out.set_modified(t)?;
        }
        disk::set_executable(to, f.executable)?;
        out.sync_all()?;
        Ok(())
    }

    /// Moves a file out of the folder, or removes an empty folder. The file stays aside for a while, in case
    /// a program still writes to it. False if it isn't what we thought.
    fn take_away(&mut self, path: &Path) -> Result<bool> {
        let at = join(&self.dir, path);
        let e = self.index[path].clone();
        self.touch(path)?;
        if e.content == Content::Folder {
            return Ok(match fs::remove_dir(&at) {
                Ok(()) => {
                    self.index.remove(path);
                    true
                }
                Err(_) => {
                    // Something in it isn't ours to remove, so it stays, as if it were new.
                    self.index.remove(path);
                    false
                }
            });
        }
        if stat(&at)? != Some(e.stat) {
            return Ok(false);
        }
        let Content::File(f) = &e.content else { return Ok(false) };
        if self.only_here.as_ref().is_some_and(|o| o.hashes.contains(&f.hash)) {
            return Err(Fail::Disk("the host doesn't have it yet, so it stays until then".into()));
        }
        let aside = self.meta.join("aside").join(format!("{}-{}", hex(&f.hash), hex(&self.id())));
        fs::rename(&at, &aside)?;
        write_whole(&aside.with_extension("name"), path)?;
        self.index.remove(path);
        self.point()?;
        Ok(true)
    }

    fn clear_aside(&mut self) -> Result<()> {
        let rows = &mut self.rows;
        for (path, r) in put_back(&self.dir, self.aside_kept, &mut || rows.point())? {
            self.waits(&path, r)?;
        }
        Ok(())
    }

    // ---- looking after what the host has ------------------------------------------------------

    fn upkeep(&mut self) -> Result<()> {
        for (file, version) in std::mem::take(&mut self.needs) {
            let r = self.send_again(file, version);
            self.keep_going(r, "sending a file again")?;
        }
        self.repeat()?;
        if self.new_day() {
            self.put_mark()?;
        }
        self.rows.upkeep()
    }

    /// Asks once a day whether the host still has the pieces of every file here, and sends what it lost. What can't be sent stays in the
    /// folder, and is tried again after a minute.
    fn check_files(&mut self) -> Result<()> {
        let now = (self.at(), self.unseen_from);
        if self.only_here.as_ref().is_some_and(|o| o.at == now && (o.hashes.is_empty() || self.time < o.again)) {
            return Ok(());
        }
        let files: Vec<(Id, Id)> = self
            .index
            .values()
            .filter(|e| matches!(e.content, Content::File(_)))
            .filter_map(|e| e.covers.first().copied())
            .collect();
        let mut again = BTreeSet::new();
        for some in files.chunks(200) {
            let mut names = Vec::new();
            for &(file, version) in some {
                let Some(Content::File(f)) = self.content_of(file, version) else { continue };
                let Some(key) = file_key(&self.roots, f.sealed) else { continue };
                names.extend(f.parts.iter().map(|h| (crypto::piece_name(&key, h), (file, version))));
            }
            let have = self.have(&names.iter().map(|n| n.0).collect::<Vec<_>>())?;
            again.extend(names.iter().zip(have).filter(|(_, h)| !h).map(|(n, _)| n.1));
        }
        // Having it isn't the same as having it undamaged, so a few are read back every day.
        for _ in 0..files.len().min(8) {
            let mut n = [0; 8];
            (self.out.random)(&mut n);
            let n = u64::from_be_bytes(n) as usize;
            let (file, version) = files[n % files.len()];
            let Some(Content::File(f)) = self.content_of(file, version) else { continue };
            let Some(key) = file_key(&self.roots, f.sealed) else { continue };
            if f.parts.is_empty() {
                continue;
            }
            if let Err(Fail::Lost(_)) = self.part_from_afar(&key, &f.parts[(n >> 32) % f.parts.len()]) {
                again.insert((file, version));
            }
        }
        let mut hashes = BTreeSet::new();
        for (file, version) in again {
            let hash = match self.content_of(file, version) {
                Some(Content::File(f)) => f.hash,
                _ => continue,
            };
            let r = self.send_again(file, version);
            if r.is_err() {
                hashes.insert(hash);
            }
            self.keep_going(r, "sending a file again")?;
        }
        self.only_here = Some(OnlyHere { at: now, again: self.time + 60, hashes });
        Ok(())
    }

    /// Sends a version again if it is in the folder here. If the host holds something else under the old
    /// names, it goes up under new ones.
    fn send_again(&mut self, file: Id, version: Id) -> Result<()> {
        let Some(Content::File(f)) = self.content_of(file, version) else { return Ok(()) };
        let here = self.index.iter().find(|(_, e)| matches!(&e.content, Content::File(g) if g.hash == f.hash));
        let Some((path, e)) = here.map(|(p, e)| (p.clone(), e.clone())) else { return Ok(()) };
        let at = join(&self.dir, &path);
        if stat(&at)? != Some(e.stat) {
            return Ok(());
        }
        let again = self.send_file(&at, &f);
        let tmp = self.meta.join("tmp").join(hex(&self.id()));
        let good = again.is_ok() && self.fetch_with(&f, &tmp, Rows::part_from_afar).is_ok();
        let _ = fs::remove_file(&tmp);
        match again {
            Err(Fail::Crash) => return Err(Fail::Crash),
            _ if good => return self.tell(&[Op::Again { file, version }]),
            _ => {}
        }
        let mut data = f;
        data.sealed = (which(self.root()), self.id());
        let parts = self.send_file(&at, &data)?;
        self.state.counter = self.state.counter.saturating_add(1);
        let stamp = (self.state.counter, self.computer);
        self.tell(&[Op::Sealed { file, version, stamp, sealed: data.sealed, parts }])
    }

    // ---- what is where ------------------------------------------------------------------------

    fn save_index(&mut self) -> Result<()> {
        if !self.index_ahead {
            return Ok(());
        }
        // What the index says is there has to survive a power failure if the index does.
        for p in std::mem::take(&mut self.touched) {
            if exists(&p)? {
                disk::sync_folder(&p)?;
            }
        }
        let mut w = Writer::default();
        for (p, e) in &self.index {
            write_entry(&mut w, p, e);
        }
        self.point()?;
        let whole = checked(&[&self.journal_len.to_be_bytes()[..], &w.0].concat());
        write_whole(&self.meta.join("index"), &whole)?;
        self.index_ahead = false;
        Ok(())
    }
}

/// Anything that changed after it was moved aside goes back into the folder, and the rest is removed after a while. Says
/// how it went with each.
fn put_back(dir: &FsPath, kept: u64, point: &mut dyn FnMut() -> Result<()>) -> Result<Vec<(Vec<u8>, Result<()>)>> {
    let mut all = Vec::new();
    for f in fs::read_dir(dir.join(".allodial-drive/aside"))? {
        let p = f?.path();
        if p.extension().is_some() {
            if !exists(&p.with_extension(""))? {
                fs::remove_file(&p)?;
            }
            continue;
        }
        // Its name file is as old as the moment it was moved.
        let Ok(since) = fs::metadata(p.with_extension("name")).and_then(|m| m.modified()) else {
            write_whole(&p.with_extension("name"), b"found again")?; // stopped in between
            continue;
        };
        let age = std::time::SystemTime::now().duration_since(since).map_or(0, |d| d.as_secs());
        if age >= kept {
            let path = fs::read(p.with_extension("name"))?;
            let r = put_one_back(dir, &p, &path, point);
            let r = r.and_then(|()| Ok(fs::remove_file(p.with_extension("name"))?));
            all.push((path, r));
        }
    }
    Ok(all)
}

fn put_one_back(dir: &FsPath, aside: &FsPath, path: &[u8], point: &mut dyn FnMut() -> Result<()>) -> Result<()> {
    let name = aside.file_name().unwrap_or_default().to_string_lossy().into_owned();
    if name.get(..64) == Some(&hex(&hash_file(aside)?)) {
        return Ok(fs::remove_file(aside)?);
    }
    let mark = name.get(65..73).unwrap_or("");
    let back = with_note(path, &format!(" (written while it was replaced, {mark})"));
    let to = join(dir, &back);
    fs::create_dir_all(to.parent().expect("inside the folder"))?;
    point()?;
    move_new(aside, &to)?;
    Ok(())
}

/// Leaves the folder as it is, and takes away the notes. That takes no key.
pub fn stop(dir: &FsPath) -> Result<()> {
    let meta = dir.join(".allodial-drive");
    let alone = lock(&meta)?;
    put_back(dir, 0, &mut || Ok(()))?; // what was changed there since goes back into the folder
    if fs::read_dir(meta.join("aside"))?.next().is_some() {
        return Err(Fail::Disk("a file that was moved out of the way can't be put back yet".into()));
    }
    fs::remove_file(meta.join("ready"))?; // first, so that half of it isn't taken for all
    drop(alone);
    Ok(fs::remove_dir_all(meta)?)
}

/// What is known about a folder, without starting to work on it. Another program may be doing that.
pub fn peek(dir: &FsPath) -> Result<State> {
    Ok(replay(read_journal(&fs::read(dir.join(".allodial-drive/journal"))?).0))
}

fn lock(meta: &FsPath) -> Result<fs::File> {
    let alone = disk::alone(&meta.join("lock"))?;
    alone.ok_or_else(|| Fail::Disk("another program is already looking after this folder".into()))
}

fn version_id(op: &Op) -> Id {
    match op {
        Op::Version { version, .. } => version.id,
        _ => unreachable!("only asked of versions"),
    }
}

fn write_entry(w: &mut Writer, path: &[u8], e: &Entry) {
    w.bytes(path);
    w.num(e.covers.len() as u64);
    for (f, v) in &e.covers {
        w.raw(f);
        w.raw(v);
    }
    let v =
        Version { id: [0; 16], parents: vec![], stamp: (0, 0), when: 0, content: e.content.clone(), goes_on: false };
    w.bytes(&write_ops(&[Op::Version { file: [0; 16], version: v }]));
    w.num(e.stat.inode);
    w.num(e.stat.size);
    for t in [e.stat.modified, e.stat.changed] {
        w.raw(&t.0.to_be_bytes());
        w.num(t.1.into());
    }
    w.byte(e.stat.executable.into());
}

fn read_entry(r: &mut Reader) -> Option<(Path, Entry)> {
    let path = r.bytes()?.to_vec();
    let covers = (0..r.num()?).map(|_| Some((r.array()?, r.array()?))).collect::<Option<_>>()?;
    let Op::Version { version, .. } = read_ops(r.bytes()?)?.pop()? else { return None };
    let mut stat = Stat { inode: r.num()?, size: r.num()?, ..Default::default() };
    for t in [&mut stat.modified, &mut stat.changed] {
        *t = (i64::from_be_bytes(r.array()?), r.num()?.try_into().ok()?);
    }
    stat.executable = r.byte()? == 1;
    Some((path, Entry { covers, content: version.content, stat }))
}

fn write_private(p: &FsPath, b: &[u8]) -> Result<()> {
    let mut f = fs::File::options().write(true).create_new(true).mode(0o600).open(p)?;
    f.write_all(b)?;
    f.sync_all()?;
    Ok(())
}

fn hash_file(p: &FsPath) -> Result<[u8; 32]> {
    let mut f = fs::File::open(p)?;
    let mut h = Sha256::new();
    let mut b = vec![0; 256 * 1024];
    loop {
        match f.read(&mut b)? {
            0 => return Ok(h.finalize().into()),
            n => h.update(&b[..n]),
        }
    }
}

/// How far the journal had come, and what was in the folder. Without it every file is looked at again, and
/// nothing counts as deleted.
fn load_index(meta: &FsPath) -> Result<Option<(u64, BTreeMap<Path, Entry>)>> {
    let bytes = fs::read(meta.join("index"))?;
    Ok((|| {
        let mut r = Reader(unchecked(&bytes)?);
        let from = u64::from_be_bytes(r.array()?);
        let mut index = BTreeMap::new();
        while !r.is_empty() {
            let (path, e) = read_entry(&mut r)?;
            index.insert(path, e);
        }
        Some((from, index))
    })())
}

fn change_index(index: &mut BTreeMap<Path, Entry>, change: &[u8]) {
    let mut r = Reader(change);
    for _ in 0..r.num().unwrap_or(0) {
        if let Some(p) = r.bytes() {
            index.remove(p);
        }
    }
    while let Some((path, e)) = read_entry(&mut r) {
        index.insert(path, e);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::MemoryHost;
    use std::sync::Arc;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    /// The same size and the same times, and written while the step of the clock that the first one fell into goes on.
    #[test]
    fn a_file_that_is_written_twice_in_one_step_of_the_clock_is_read_again() {
        let base = FsPath::new("/dev/shm").join(format!("allodial-step-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let host = Arc::new(MemoryHost::default());
        *host.time.lock().unwrap() = 1_800_000_000;
        let (time, mut n) = (host.clone(), 0u64);
        let outside = Outside {
            numbers: 64,
            host,
            random: Box::new(move |b| {
                for c in b.chunks_mut(8) {
                    n += 1;
                    c.copy_from_slice(&crate::crypto::sha256(&n.to_be_bytes())[..c.len()]);
                }
            }),
            clock: Box::new(move || *time.time.lock().unwrap()),
        };
        let mut drive = Drive::create(&base, vec![[1; 32]], outside).unwrap().0;
        let file = base.join("a");
        let write = |what: &str, at: Option<SystemTime>| {
            fs::write(&file, what).unwrap();
            at.inspect(|t| fs::File::options().write(true).open(&file).unwrap().set_modified(*t).unwrap());
        };
        write("----", None);
        drive.look().unwrap();
        for round in 0..20 {
            let (one, two) = (format!("1 {round:02}"), format!("2 {round:02}"));
            // Just after a step begins, so that there is time for both.
            let step = u64::from(disk::TEST_STEP);
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64;
            std::thread::sleep(Duration::from_nanos(step - now % step + 100_000));
            write(&one, None);
            let at = fs::metadata(&file).unwrap().modified().unwrap();
            drive.look().unwrap();
            write(&two, Some(at));
            drive.look().unwrap();
            let Content::File(f) = &drive.index[&b"a"[..]].content else { panic!("not a file") };
            assert_eq!(f.hash, crate::crypto::sha256(two.as_bytes()), "round {round}: what is there now wasn't read");
        }
        drop(drive);
        fs::remove_dir_all(&base).unwrap();
    }
}
