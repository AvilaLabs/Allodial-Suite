//! A computer without a folder, which is what a browser is.
//!
//! It knows every file and every version, and gets what is inside of one only when it is opened. Changes are
//! asked for by a person here, so nothing has to be looked for.

use crate::crypto::{Key, Seal};
use crate::host::{Host, Name};
use crate::model::*;
use crate::rows::{Keep, Outside, Rows, Status};
use crate::{Fail, Result};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

pub struct Web {
    rows: Rows,
    /// Where in our row the last change of a file ends. Once the host has given that back, it is safe.
    said: BTreeMap<Id, u64>,
}

/// What a file should become.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum New {
    Folder,
    Deleted,
    /// Its pieces are at the host already.
    File(FileData),
    /// What is in this version of a file, which can be another one.
    Like(Id, Id),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Change {
    /// A new file gets its id from whoever asks for it.
    pub file: Id,
    /// The folder it goes into and its name there.
    pub place: Option<(Option<Id>, Vec<u8>)>,
    pub content: Option<New>,
    /// The version somebody was looking at when they changed it. If there is a newer one by now, both are kept.
    pub base: Option<Id>,
    /// The file with the other version, if this puts the two sides of a conflict together.
    pub with: Option<Id>,
    /// It was saved by itself while somebody went on writing after the last time.
    pub goes_on: bool,
}

/// One moment in the life of a file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Moment {
    /// Milliseconds since 1970, and always later than the one before.
    pub at: u64,
    /// Which of the known computers.
    pub by: (u8, u32),
    pub what: &'static str,
    pub name: String,
    pub folder: Option<Id>,
    pub gone: bool,
    /// The version that has the content.
    pub version: Id,
    pub size: u64,
    pub hash: [u8; 32],
    /// Under what its pieces are sealed. An old version that is put back has the same, and one that was only saved again
    /// has another one.
    pub sealed: (u32, Id),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shown {
    pub id: Id,
    pub is_folder: bool,
    pub life: Vec<Moment>,
    /// What an edit made now is based on.
    pub head: Id,
    /// It was changed in two places, and this file has the other version.
    pub clash: Option<Id>,
    /// All files like that one, as more than two may have changed it. They are put together one after the other.
    pub sides: Vec<Id>,
    /// The newest version that both sides of that were made from.
    pub base: Option<Id>,
    /// Two versions count, and that isn't sorted out yet.
    pub apart: bool,
    /// The host hasn't given back the last change yet.
    pub moving: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Known {
    /// Its number, and how many had that before it under another name.
    pub id: (u8, u32),
    pub name: String,
    /// Seconds since 1970. It is only exact to the day if that is all there is.
    pub seen: u64,
    /// It has written nothing under the key that is used now, so it was locked out or has to be given that key.
    pub behind: bool,
}

impl Web {
    /// Goes on from the notes if there are any, and `roots` has to have their key. Otherwise it gets everything from the host. Until something is
    /// changed here it takes no number, since there are only so many and browsers forget easily. If the host has nothing
    /// yet, it begins under the key at `first`.
    pub fn open(keep: Box<dyn Keep>, roots: Vec<Key>, first: u32, out: Outside, name: &str) -> Result<Web> {
        let mut rows = match keep.entries()?.is_empty() {
            true => {
                let mut rows = Rows::start(keep, roots, first, out)?.0;
                rows.save_places()?; // the page may be closed before its first round
                rows
            }
            false => Rows::open(keep, &roots, out, |_, _| {})?,
        };
        rows.name = Some(name.to_string());
        Ok(Web { rows, said: BTreeMap::new() })
    }

    pub fn status(&self) -> &Status {
        &self.rows.status
    }

    pub fn state(&self) -> &State {
        &self.rows.state
    }

    pub fn number(&self) -> u8 {
        self.rows.computer()
    }

    /// Which of the known computers this one is.
    pub fn me(&self) -> (u8, u32) {
        self.rows.state.who((u64::MAX, self.number()))
    }

    /// Something that differs whenever there may be something new to show.
    pub fn mark(&self) -> (u64, u64, bool) {
        (self.rows.journal_len, self.rows.confirmed(), self.rows.status.online)
    }

    /// Learns what the others did and looks after what was said here.
    pub fn round(&mut self) -> Result<()> {
        let before = self.number();
        let r = self.all();
        if self.number() != before {
            self.all_said_again(); // under a new number, which it had to take
        }
        let confirmed = self.rows.confirmed();
        self.said.retain(|_, at| *at > confirmed);
        let whole = confirmed >= self.rows.end();
        let s = &mut self.rows.status;
        s.safe = r.is_ok() && s.online && s.notes.is_empty() && whole;
        r
    }

    fn all(&mut self) -> Result<()> {
        let rows = &mut self.rows;
        rows.status = Status::default();
        let was = rows.at();
        let r = rows.follow().and_then(|()| rows.receive());
        if rows.at() != was {
            self.all_said_again();
        }
        let rows = &mut self.rows;
        rows.status.online = r.is_ok();
        rows.keep_going(r, "receiving")?;
        if !rows.status.online {
            return Ok(());
        }
        if rows.computer() == 0 {
            let r = rows.look_through().and_then(|()| rows.name_what_is_lacking());
            return rows.keep_going(r, "asking for what is missing");
        }
        let r = rows.say_everything().and_then(|()| rows.introduce());
        if r.is_err() {
            return rows.keep_going(r, "telling everything again");
        }
        let r = rows.settle();
        rows.keep_going(r, "settling")?;
        let r = self.name_folders();
        let rows = &mut self.rows;
        rows.keep_going(r, "settling")?;
        let mark = if rows.new_day() { rows.put_mark() } else { Ok(()) };
        let r = mark.and_then(|()| rows.repeat()).and_then(|()| rows.upkeep());
        rows.keep_going(r, "upkeep")?;
        // Only somebody with the file can send it again, so here it is said that it isn't whole.
        let r = rows.name_what_is_lacking();
        rows.keep_going(r, "asking for what is missing")
    }

    /// The page has stored this many pieces.
    pub fn stored(&mut self, pieces: u64) {
        self.rows.owe(pieces);
    }

    /// Sends what is due, as `Rows::beat` says.
    pub fn beat(&mut self) -> Result<bool> {
        self.rows.beat()
    }

    /// A folder that was deleted on one computer while something was put in it on another is there without
    /// being anybody's. Here it has to be a real one, so that it can be renamed or deleted.
    fn name_folders(&mut self) -> Result<()> {
        if self.rows.incomplete() {
            return Ok(());
        }
        let layout = self.rows.state.layout();
        let mut ops = Vec::new();
        for path in layout.iter().filter(|(_, w)| w.covers.is_empty()).map(|(p, _)| p) {
            let file = self.rows.id();
            ops.push(self.rows.place(file, path));
            ops.push(self.rows.version_of(file, vec![], Content::Folder));
        }
        self.rows.tell(&ops)
    }

    // ---- after a computer was stolen ---------------------------------------------------------------

    /// The keys so far. The last one is in use.
    pub fn roots(&self) -> &[crate::crypto::Key] {
        self.rows.roots()
    }

    /// What the person sees as the name of their key, in hex. It is a hash of the first key, so it stays the same when the key is
    /// replaced, and it tells nobody anything about any key.
    pub fn who(&self) -> String {
        let first = self.roots().first().expect("there is always one");
        crate::crypto::th("allodial-suite/v0/who", &[first])[..20].iter().map(|b| format!("{b:02x}")).collect()
    }

    pub fn generation(&self) -> u32 {
        self.rows.generation()
    }

    /// Goes on under a later key, which the stolen computer doesn't have. `roots` has the one in use and what comes after it,
    /// as `Rows::next_generation` wants them. Another computer that has moved already is followed the same way.
    /// `after` is the key that comes after those, if it is at hand.
    pub fn next_key(&mut self, roots: &[Key], after: Option<&Key>) -> Result<()> {
        // The host may not know the key in use any more, and then a later one has to do.
        let known = match self.rows.receive() {
            Err(Fail::Stranger(_)) => false,
            r => r.map(|_| true)?,
        };
        if known && self.number() == 0 && !self.rows.state.over {
            self.take_number()?;
        }
        self.rows.next_generation_and(roots, after)?;
        self.all_said_again();
        Ok(())
    }

    /// The same from words, which lead to every later key. See `Rows::one_at_a_time`.
    pub fn next_key_of(&mut self, later: &[Key]) -> Result<()> {
        let n = self.rows.one_at_a_time(later)?;
        self.next_key(&later[..n], later.get(n))
    }

    /// Takes everything over to the host that is to be used by now, as `Rows::go_to` says. A round does so by itself, unless the old host is
    /// gone for good.
    pub fn go_to(&mut self, gone: bool) -> Result<Vec<(Id, Id)>> {
        let missing = self.rows.go_to(gone);
        self.all_said_again();
        missing
    }

    pub fn is_elsewhere(&self) -> bool {
        self.rows.is_elsewhere()
    }

    /// The host that the notes belong to.
    pub fn at(&self) -> Name {
        self.rows.at()
    }

    /// See `Rows::lacking_at`.
    pub fn lacking_at(&self, at: &Name) -> Result<Vec<String>> {
        self.rows.lacking_at(&*self.host_at(at)?)
    }

    /// See `Rows::gone_on`.
    pub fn gone_on(&self) -> Option<&str> {
        self.rows.gone_on()
    }

    /// Every piece there is, for bringing them to another host.
    pub fn all_pieces(&self) -> Vec<(Seal, [u8; 32])> {
        self.rows.all_pieces().0.into_iter().map(|(key, hash, _)| (key, hash)).collect()
    }

    /// Another host, for the place of the key in use.
    pub fn host_at(&self, at: &Name) -> Result<Arc<dyn Host>> {
        self.rows.host_for(at, self.rows.root())
    }

    /// Puts everything back to how it was at a moment, and says how much that was.
    pub fn go_back(&mut self, when: u64) -> Result<usize> {
        let n = self.rows.rewind(when)?;
        self.all_said_again();
        Ok(n)
    }

    fn all_said_again(&mut self) {
        let end = self.rows.end();
        self.said.values_mut().for_each(|at| *at = end);
    }

    fn take_number(&mut self) -> Result<()> {
        self.rows.start_fresh()?;
        if self.number() == 0 {
            return Err(Fail::Disk(
                "there are as many computers as one key can have, so this one can only look".into(),
            ));
        }
        self.rows.introduce()
    }

    // ---- changing something ------------------------------------------------------------------------

    /// The id and the key for a new version. Its pieces are sealed under it before anybody hears of it.
    pub fn new_seal(&mut self) -> ((u32, Id), Seal) {
        let sealed = (which(self.rows.root()), self.rows.id());
        (sealed, file_key(&self.rows.roots, sealed).expect("our own generation"))
    }

    /// Everything in the list happens together or not at all. Gives the new version of each file.
    pub fn change(&mut self, list: &[Change]) -> Result<Vec<(Id, Id)>> {
        self.rows.guess_time();
        if self.number() == 0 {
            self.take_number()?;
        }
        let ops = self.plan(list)?;
        self.rows.tell(&ops)?;
        if list.iter().any(|c| matches!(c.content, Some(New::File(_)))) {
            self.rows.stays_soon();
        }
        if list.iter().any(|c| matches!(c.content, Some(New::Like(..)))) {
            self.rows.hold_on()?;
        }
        let end = self.rows.end();
        let mut new = Vec::new();
        for op in &ops {
            match op {
                Op::Version { file, version } => {
                    self.said.insert(*file, end);
                    new.push((*file, version.id));
                }
                Op::Place { file, .. } => {
                    self.said.insert(*file, end);
                }
                _ => {}
            }
        }
        Ok(new)
    }

    /// Removes the old versions of these files for good, and all of a file that is deleted. Or takes that back.
    pub fn remove(&mut self, files: &[Id], gone: bool) -> Result<usize> {
        self.rows.guess_time();
        if self.number() == 0 {
            self.take_number()?;
        }
        self.rows.remove(files, gone)
    }

    /// How many days old versions and deleted files stay on all computers, or 0 for ever.
    pub fn keep_for(&mut self, days: u32) -> Result<()> {
        self.rows.guess_time();
        if self.number() == 0 {
            self.take_number()?;
        }
        self.rows.keep_for(days)
    }

    fn plan(&mut self, list: &[Change]) -> Result<Vec<Op>> {
        let layout = self.rows.state.layout();
        let mut all: BTreeMap<Id, Change> = list.iter().map(|c| (c.file, c.clone())).collect();
        // Two files that look like one from outside are changed as one.
        for c in list {
            let Some(path) = self.path(c.file) else { continue };
            let as_one = layout.get(path).filter(|w| w.covers.iter().any(|w| w.0 == c.file));
            for &(twin, _) in as_one.iter().flat_map(|w| &w.covers) {
                let content = match &c.content {
                    Some(New::Folder | New::Like(..)) | None => None,
                    _ => Some(New::Deleted),
                };
                let place = c.place.clone().filter(|_| content.is_none());
                all.entry(twin).or_insert(Change {
                    file: twin,
                    place,
                    content,
                    base: None,
                    with: None,
                    goes_on: false,
                });
            }
        }
        // Two computers may have put the same side aside, each for itself, and then all of those are settled.
        for c in list {
            let (Some(side), Some(f)) = (c.with, self.rows.state.files.get(&c.file)) else { continue };
            for file in sides(f, side).map(|v| made("split-file", v)) {
                let living = |f: &File| !f.living().is_empty() && f.versions.len() == 1;
                if self.rows.state.files.get(&file).is_some_and(living) {
                    let content = Some(New::Deleted);
                    all.entry(file).or_insert(Change {
                        file,
                        place: None,
                        content,
                        base: None,
                        with: None,
                        goes_on: false,
                    });
                }
            }
        }
        let folders: BTreeMap<Path, Id> = layout
            .iter()
            .filter(|(_, w)| w.content == Content::Folder)
            .filter_map(|(p, w)| Some((p.clone(), w.covers.first()?.0)))
            .collect();
        self.take_along(&mut all, &folders);
        let mut todo: Vec<(Path, Id)> = Vec::new();
        let ids: BTreeSet<Id> = self.rows.state.files.keys().chain(all.keys()).copied().collect();
        let moves = all.values().any(|c| c.place.is_some());
        for id in ids {
            if all.contains_key(&id) || (moves && self.path(id).is_some()) {
                todo.push((self.target(id, &all, &folders, 0)?, id));
            }
        }
        todo.sort(); // folders come before what is in them

        let (mut ops, mut gone) = (Vec::new(), BTreeMap::new());
        for (path, id) in todo {
            if self.path(id) != Some(&path) {
                if !valid_path(&path) {
                    return Err(Fail::Disk("that name can't be used".into()));
                }
                ops.push(self.rows.place(id, &path));
            }
            let Some(Change { content: Some(new), base, with, goes_on, .. }) = all.get(&id) else { continue };
            let heads: Vec<Id> = self.rows.state.files.get(&id).iter().flat_map(|f| f.heads()).map(|v| v.id).collect();
            let content = match new {
                New::Folder => Content::Folder,
                New::Deleted => Content::Deleted,
                New::File(f) => Content::File(f.clone()),
                New::Like(file, version) => {
                    let content = self.rows.content_of(*file, *version);
                    let content = content.ok_or_else(|| Fail::Disk("there is no such version".into()))?;
                    self.rows.still_there(*file, *version, &content)?;
                    content
                }
            };
            let known = |b: &Id| self.rows.state.files.get(&id).is_some_and(|f| f.versions.contains_key(b));
            let mut parents = base.filter(known).map_or(heads, |b| vec![b]);
            if let Some((f, was)) = self.rows.state.files.get(&id).and_then(|f| Some((f, f.versions.get(&(*base)?)?))) {
                // Another computer may have written the very same, and this goes on from that too.
                parents.extend(f.heads().filter(|h| h.id != was.id && h.content.same(&was.content)).map(|h| h.id));
            }
            if let (Some(side), Some(f)) = (with, self.rows.state.files.get(&id)) {
                parents.extend(sides(f, *side).map(|v| made("split-gone", v)));
            }
            let same = |f: &File| matches!(parents[..], [p] if f.same_stretch(p, self.rows.time));
            let goes_on = *goes_on && self.rows.state.files.get(&id).is_some_and(same);
            let mut op = self.rows.version_of(id, parents, content);
            if let Op::Version { version, .. } = &mut op {
                version.goes_on = goes_on;
            }
            if *new == New::Deleted {
                // By the topmost folder, as that is the one somebody deleted.
                let top = self.folders_after(id, &all, &folders).into_iter().rev().find_map(|f| gone.get(&f));
                if let Op::Version { version, .. } = &mut op {
                    version.id = top.map_or(version.id, |&folder| gone_with(folder, id));
                    gone.insert(id, version.id);
                }
            }
            ops.push(op);
        }
        Ok(ops)
    }

    fn path(&self, id: Id) -> Option<&Path> {
        Some(&self.rows.state.files.get(&id)?.place.as_ref()?.1)
    }

    /// The folder a file will be in, and the rest of its path from there.
    fn folder_after(
        &self,
        id: Id,
        all: &BTreeMap<Id, Change>,
        folders: &BTreeMap<Path, Id>,
    ) -> Option<(Option<Id>, Path)> {
        if let Some((folder, name)) = all.get(&id).and_then(|c| c.place.clone()) {
            return Some((folder, name));
        }
        let path = self.path(id)?;
        let above: Vec<&[u8]> = above(path).collect();
        let known = above.into_iter().rev().find_map(|p| Some((*folders.get(p).filter(|f| **f != id)?, p.len() + 1)));
        Some(known.map_or((None, path.clone()), |(folder, cut)| (Some(folder), path[cut..].to_vec())))
    }

    /// All the folders it will be in, from the inside out.
    fn folders_after(&self, id: Id, all: &BTreeMap<Id, Change>, folders: &BTreeMap<Path, Id>) -> Vec<Id> {
        let mut up = Vec::new();
        while let Some((Some(f), _)) = self.folder_after(*up.last().unwrap_or(&id), all, folders) {
            if up.contains(&f) {
                break;
            }
            up.push(f);
        }
        up
    }

    /// Where a file will be once all of the list is done. What isn't in it goes where its folder goes.
    fn target(&self, id: Id, all: &BTreeMap<Id, Change>, folders: &BTreeMap<Path, Id>, deep: u32) -> Result<Path> {
        if deep > 1000 {
            return Err(Fail::Disk("a folder can't be inside of itself".into()));
        }
        match self.folder_after(id, all, folders) {
            None => Err(Fail::Disk("nothing is known about that file or its folder".into())),
            Some((None, rest)) => Ok(rest),
            Some((Some(folder), rest)) => {
                Ok([&self.target(folder, all, folders, deep + 1)?, &b"/"[..], &rest].concat())
            }
        }
    }

    /// What is in a folder is deleted with it, and comes back with it.
    fn take_along(&self, all: &mut BTreeMap<Id, Change>, folders: &BTreeMap<Path, Id>) {
        let state = &self.rows.state;
        let is_folder = |f: &File| f.versions.values().any(|v| v.content == Content::Folder);
        let (mut gone, mut back) = (BTreeSet::new(), Vec::new());
        for c in all.values() {
            let Some(f) = state.files.get(&c.file).filter(|f| is_folder(f)) else { continue };
            match &c.content {
                Some(New::Deleted) => {
                    gone.insert(c.file);
                }
                Some(_) => back.extend(f.heads().filter(|v| v.content == Content::Deleted).map(|v| v.id)),
                None => {}
            }
        }
        let mut more = Vec::new();
        for (&id, f) in &state.files {
            if all.get(&id).is_some_and(|c| c.content.is_some()) {
                continue;
            }
            if f.living().is_empty() {
                let with = f.heads().find(|v| back.iter().any(|&folder| v.id == gone_with(folder, id)));
                more.extend(with.and_then(|v| v.parents.first()).map(|&v| (id, New::Like(id, v))));
            } else if !gone.is_empty() && self.folders_after(id, all, folders).iter().any(|f| gone.contains(f)) {
                more.push((id, New::Deleted));
            }
        }
        for (id, content) in more {
            all.entry(id)
                .or_insert(Change { file: id, place: None, content: None, base: None, with: None, goes_on: false })
                .content = Some(content);
        }
    }

    /// The key of a version and what it is made of.
    pub fn pieces(&self, file: Id, version: Id) -> Option<(Seal, FileData)> {
        match self.rows.content_of(file, version)? {
            Content::File(f) => Some((file_key(&self.rows.roots, f.sealed)?, f)),
            _ => None,
        }
    }

    // ---- showing it --------------------------------------------------------------------------------

    pub fn computers(&self) -> Vec<Known> {
        let state = &self.rows.state;
        let blocks = self.rows.last_blocks().into_iter().map(|(c, seen)| (state.who((u64::MAX, c)), seen));
        let mut seen: BTreeMap<(u8, u32), u64> = blocks.collect();
        for v in state.files.values().flat_map(|f| f.versions.values()) {
            let s = seen.entry(state.who(v.stamp)).or_default();
            *s = v.when.max(*s);
        }
        let name = |id: (u8, u32)| {
            let name = state.called.get(&id.0).and_then(|all| all.values().nth(id.1 as usize));
            name.cloned().unwrap_or(format!("Computer {}", id.0))
        };
        let heard = self.rows.incoming.iter().filter(|(_, i)| i.top() > 0).map(|(&c, _)| c);
        let there: BTreeSet<(u8, u32)> = heard.chain([self.number()]).map(|c| state.who((u64::MAX, c))).collect();
        let behind = |id: &(u8, u32)| self.generation() > 0 && !there.contains(id);
        let known = seen.into_iter().filter(|s| s.0 .0 > 0);
        known.map(|(id, seen)| Known { id, name: name(id), seen, behind: behind(&id) }).collect()
    }

    /// Every file with its whole life, as a person would tell it.
    pub fn show(&self) -> Vec<Shown> {
        let state = &self.rows.state;
        let mut story = Story::default();
        let mut events: Vec<(Stamp, u8, u32, Id, Id, Event)> = Vec::new();
        let mut together = BTreeSet::new();
        for (&id, f) in &state.files {
            // One of two equal files at one path. The other one stands for both.
            let twin = |h: &Version| f.versions.values().any(|v| h.id == made("twin-gone", v));
            if f.living().is_empty() && f.heads().any(twin) {
                continue;
            }
            for ((stamp, path), &when) in &f.places {
                events.push((*stamp, 0, 0, id, id, Event::Place(path, when)));
            }
            let joined = |gone: Id| f.versions.values().any(|v| v.parents.contains(&gone));
            for v in f.versions.values() {
                // The side of a conflict that became a file of its own is told there, unless both were put together.
                let aside = Some(made("split-gone", v)).is_some_and(|g| f.versions.contains_key(&g) && !joined(g));
                if !aside && f.versions.contains_key(&made("split-gone", v)) {
                    together.insert(made("split-file", v));
                    story.stands.insert(made("split-gone", v), v.id);
                }
                let kind = if self.is_split_gone(f, v) { 2 } else { 1 };
                events.push((
                    v.stamp,
                    kind,
                    after(f, v),
                    v.id,
                    id,
                    if aside || kind == 2 { Event::Aside(v) } else { Event::Version(v) },
                ));
            }
        }
        events.sort_by_key(|e| (e.0, e.1, e.2, e.3, e.4));
        events.retain(|e| !story.stands.contains_key(&e.3));
        for (stamp, _, _, _, file, e) in &events {
            let by = state.who(*stamp);
            if story.by != by {
                story.end_of_step();
                story.by = by;
            }
            story.next(*stamp, *file, e);
        }
        story.end_of_step();
        story.finish();

        let twins = story.twins();
        let mut out = Vec::new();
        for (id, t) in story.told {
            let f = &state.files[&id];
            if t.life.is_empty() || twins.contains(&id) || (together.contains(&id) && f.living().is_empty()) {
                continue;
            }
            let life = without_removed(f, t.life);
            if life.is_empty() {
                continue;
            }
            let living = f.living();
            let head = living.first().copied().or_else(|| f.heads().next()).map_or(id, |v| v.id);
            let mut aside = f.versions.values().map(|v| (made("split-file", v), v)).filter(|(other, _)| {
                let other = state.files.get(other);
                !living.is_empty()
                    && other.is_some_and(|o| !o.living().is_empty() && o.versions.len() == 1 && o.places.len() == 1)
            });
            let clash = aside.next();
            let sides = clash.into_iter().chain(aside).map(|c| c.0).collect();
            let base = clash.and_then(|(_, side)| both_from(f, head, side.id));
            let apart = living.iter().any(|v| !v.content.same(&living[0].content));
            let clash = clash.map(|c| c.0);
            let moving = self.said.contains_key(&id);
            out.push(Shown { id, is_folder: t.is_folder, life, head, clash, sides, base, apart, moving });
        }
        out
    }

    fn is_split_gone(&self, f: &File, v: &Version) -> bool {
        v.content == Content::Deleted
            && v.parents.iter().filter_map(|p| f.versions.get(p)).any(|p| made("split-gone", p) == v.id)
    }
}

/// The versions of this file with the same content as the one that became the file `side`, and that were put aside too.
fn sides(f: &File, side: Id) -> impl Iterator<Item = &Version> {
    let one = f.versions.values().find(|v| made("split-file", v) == side);
    let aside = |v: &&Version| f.versions.contains_key(&made("split-gone", v));
    f.versions.values().filter(aside).filter(move |v| one.is_some_and(|o| o.content.same(&v.content)))
}

/// The newest version that two others were made from, even if it was removed. With an older one, what both have since then
/// would be there twice, so if the host doesn't have it any more, somebody has to choose. Two computers may have put the same two sides together, each for
/// itself, so versions with the same content count as one.
fn both_from(f: &File, one: Id, other: Id) -> Option<Id> {
    let hash = |v: &Version| if let Content::File(d) = &v.content { Some(d.hash) } else { None };
    let mut same: BTreeMap<[u8; 32], Vec<Id>> = BTreeMap::new();
    for v in f.versions.values() {
        hash(v).into_iter().for_each(|h| same.entry(h).or_default().push(v.id));
    }
    let before = |id: Id| {
        let (mut all, mut look) = (BTreeSet::from([id]), vec![id]);
        while let Some(v) = look.pop() {
            let Some(v) = f.versions.get(&v) else { continue };
            let twins = hash(v).and_then(|h| same.get(&h)).into_iter().flatten();
            look.extend(v.parents.iter().chain(twins).filter(|p| all.insert(**p)));
        }
        all
    };
    let (one, other) = (before(one), before(other));
    let both = one.intersection(&other).filter_map(|id| f.versions.get(id));
    both.filter(|v| hash(v).is_some()).max_by_key(|v| (v.stamp, v.id)).map(|v| v.id)
}

enum Event<'a> {
    Place(&'a Path, u64),
    Version(&'a Version),
    /// One that counts, and that nobody is told about.
    Aside(&'a Version),
}

#[derive(Default)]
struct Told {
    path: Path,
    is_folder: bool,
    /// The versions that no other one was made from by then, the newest one last.
    heads: Vec<(Id, Content)>,
    /// What is in it, and the version in which that was first seen.
    content: Option<(Id, Content)>,
    /// It was deleted together with this folder.
    with: Option<Id>,
    life: Vec<Moment>,
}

/// Goes through everything in the order it happened. What one computer did within one second is one step, so
/// that a folder and what is in it move together.
#[derive(Default)]
struct Story {
    told: BTreeMap<Id, Told>,
    /// The folders that ever were at a path, the first one first.
    folders: BTreeMap<Path, Vec<Id>>,
    /// What is directly in a folder.
    inside: BTreeMap<Path, BTreeSet<Id>>,
    step: (u64, u8),
    by: (u8, u32),
    touched: BTreeSet<Id>,
    versions: BTreeSet<Id>,
    /// The end of a side that was put aside, and that side, if both were put together later.
    stands: BTreeMap<Id, Id>,
    /// Where a folder was before this step.
    left: BTreeSet<Path>,
}

/// Leaves out what was removed for good. A deletion stays if there is something left that was deleted.
fn without_removed(f: &File, all: Vec<Moment>) -> Vec<Moment> {
    let mut life: Vec<Moment> = Vec::new();
    for mut m in all {
        if f.removed(m.version).is_some() {
            // The same contents may be there in a version that stays.
            let was = f.versions.get(&m.version);
            let mut others = f.versions.values().filter(|v| f.removed(v.id).is_none());
            if let Some(other) = was.and_then(|w| others.find(|v| v.content.same(&w.content))) {
                m.version = other.id;
            } else {
                match life.last() {
                    Some(last) if m.gone && !last.gone => {
                        (m.version, m.size, m.hash, m.sealed) = (last.version, last.size, last.hash, last.sealed);
                    }
                    _ => continue,
                }
            }
        }
        if !m.gone || !life.is_empty() {
            life.push(m);
        }
    }
    life
}

/// How many versions with the same stamp this one comes after. A version made to settle something has the stamp
/// of the one it was made from.
fn after(f: &File, v: &Version) -> u32 {
    let (mut n, mut v) = (0, v);
    while let Some(p) = v.parents.iter().filter_map(|p| f.versions.get(p)).find(|p| p.stamp == v.stamp) {
        (n, v) = (n + 1, p);
        if n as usize > f.versions.len() {
            break; // only somebody who cheats has versions that come after themselves
        }
    }
    n
}

fn split(path: &[u8]) -> (&[u8], &[u8]) {
    match path.iter().rposition(|&b| b == b'/') {
        Some(i) => (&path[..i], &path[i + 1..]),
        None => (&[], path),
    }
}

impl Story {
    fn next(&mut self, stamp: Stamp, file: Id, e: &Event) {
        let when = match e {
            Event::Place(_, when) => *when,
            Event::Version(v) => v.when,
            Event::Aside(v) => {
                let t = self.told.entry(file).or_default();
                t.heads.retain(|h| !v.parents.contains(&h.0));
                if v.content == Content::Deleted {
                    t.heads.push((v.id, Content::Deleted));
                }
                return;
            }
        };
        let again = matches!(e, Event::Version(_)) && self.versions.contains(&file);
        if self.step != (when, stamp.1) || again {
            self.end_of_step();
            self.step = (when, stamp.1);
        }
        self.touched.insert(file);
        match e {
            Event::Aside(_) => {}
            Event::Place(path, _) => {
                let old = std::mem::replace(&mut self.told.entry(file).or_default().path, path.to_vec());
                if let Some(kids) = self.inside.get_mut(split(&old).0) {
                    kids.remove(&file);
                }
                self.inside.entry(split(path).0.to_vec()).or_default().insert(file);
                if self.told[&file].is_folder {
                    self.left.insert(old.clone());
                    self.folders.entry(old).or_default().retain(|f| *f != file);
                    self.folders.entry(path.to_vec()).or_default().push(file);
                }
            }
            Event::Version(v) => {
                self.versions.insert(file);
                let path = self.told.get(&file).map(|t| t.path.clone()).unwrap_or_default();
                let mut with = None;
                if v.content == Content::Deleted {
                    let mut above = above(&path).filter_map(|p| self.folders.get(p)).flatten();
                    with = above.find(|f| self.told[*f].heads.iter().any(|h| gone_with(h.0, file) == v.id)).copied();
                }
                let t = self.told.entry(file).or_default();
                t.with = with;
                let stands = &self.stands;
                t.heads.retain(|h| !v.parents.iter().any(|p| *p == h.0 || stands.get(p) == Some(&h.0)));
                t.heads.push((v.id, v.content.clone()));
                // If it was deleted on one computer and edited on another, the edit is there.
                if let Some(living) = t.heads.iter().rfind(|h| h.1 != Content::Deleted) {
                    // The same content keeps the version it was first seen in, so nothing seems to have changed.
                    if !t.content.as_ref().is_some_and(|c| c.1.same(&living.1)) {
                        t.content = Some(living.clone());
                    }
                }
                if v.content == Content::Folder && !t.is_folder {
                    t.is_folder = true;
                    self.folders.entry(path).or_default().push(file);
                }
            }
        }
    }

    fn is_there(&self, id: &Id) -> bool {
        self.told[id].heads.iter().any(|h| h.1 != Content::Deleted)
    }

    /// The folder at a path. If there is more than one, the first that is still there.
    fn folder(&self, path: &[u8]) -> Option<Id> {
        let all = self.folders.get(path)?;
        all.iter().find(|f| self.is_there(f)).or(all.last()).copied()
    }

    fn end_of_step(&mut self) {
        self.versions.clear();
        let mut touched = std::mem::take(&mut self.touched);
        // If there is another folder at a path now, or none, that changes what is in it as well.
        let mut paths = std::mem::take(&mut self.left);
        paths.extend(touched.iter().map(|id| &self.told[id]).filter(|t| t.is_folder).map(|t| t.path.clone()));
        for path in paths {
            let now = self.folder(&path);
            let kids = self.inside.get(&path).into_iter().flatten().filter(|k| self.is_there(k));
            touched.extend(kids.filter(|k| self.told[*k].life.last().is_some_and(|m| m.folder != now)));
        }
        for id in touched {
            self.look_at(id);
        }
    }

    fn look_at(&mut self, id: Id) {
        let t = &self.told[&id];
        if t.path.is_empty() {
            return; // its name comes right after
        }
        let (dir, name) = split(&t.path);
        let Some((version, content)) = t.content.clone() else { return };
        let with_folder = t.with.is_some() && !self.is_there(&id);
        if with_folder && !t.life.is_empty() {
            return; // it stays in its folder, wherever that was
        }
        // A folder that isn't known yet is skipped, and what is in it is shown above.
        let mut up = dir;
        let folder = loop {
            match self.folder(up) {
                _ if up.is_empty() => break None,
                Some(f) => break Some(f),
                None => up = split(up).0,
            }
        };
        let gone = !self.is_there(&id) && !with_folder;
        let name = String::from_utf8_lossy(name).into_owned();
        let what = match t.life.last() {
            None => "added",
            Some(m) if gone && !m.gone => "deleted",
            Some(m) if !gone && m.gone => "brought back",
            Some(m) if m.version != version => {
                let same = |m: &Moment| matches!(&content, Content::File(f) if f.sealed == m.sealed);
                let before = t.life.iter().any(|m| !t.is_folder && same(m));
                if before {
                    "put back"
                } else {
                    "edited"
                }
            }
            Some(m) if m.folder != folder => "moved",
            Some(m) if m.name != name => "renamed",
            Some(_) => return,
        };
        let file = if let Content::File(f) = &content { Some((f.size, f.hash, f.sealed)) } else { None };
        let (size, hash, sealed) = file.unwrap_or_default();
        let at = (self.step.0 * 1000).max(t.life.last().map_or(0, |m| m.at + 1));
        let m = Moment { at, by: self.by, what, name, folder, gone, version, size, hash, sealed };
        self.told.get_mut(&id).expect("just seen").life.push(m);
    }

    /// Something that was deleted with its folder isn't shown as deleted itself, as long as that folder is
    /// gone. If it came back without this, or another one took its place, it is.
    fn finish(&mut self) {
        let mut hidden: Vec<Id> = self.told.keys().filter(|id| !self.is_there(id)).copied().collect();
        hidden.sort_by_key(|id| self.told[id].path.len()); // folders before what is in them
        for id in hidden {
            let mut up = Some(id);
            let mut steps = 0;
            while let Some(m) = up.and_then(|u| self.told[&u].life.last()).filter(|m| !m.gone && steps < 1000) {
                (up, steps) = (m.folder, steps + 1);
            }
            if up.is_some() {
                continue; // something above it is gone
            }
            let t = self.told.get_mut(&id).expect("just seen");
            if let Some(m) = t.life.last().cloned() {
                t.life.push(Moment { at: m.at + 1, what: "deleted", gone: true, ..m });
            }
        }
    }

    /// Folders that are at the same path as another one, which stands for them.
    fn twins(&self) -> BTreeSet<Id> {
        let mut twins = BTreeSet::new();
        for path in self.folders.keys() {
            let there = self.folders[path].iter().filter(|f| self.is_there(f));
            twins.extend(there.filter(|f| self.folder(path) != Some(**f)));
        }
        twins
    }
}
