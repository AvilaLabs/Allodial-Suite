//! What happens to a message after it was sent: another text, or taking it back. And what only this phone notes about a person.

use crate::phone::{Contact, Entry, Phone, Problem};
use crate::seal::Random;
use crate::what::{clean, Id, What, CHANGE_TIME, TEXT_MOST};
use std::ops::Bound;
use suite_core::wire::{Reader, Writer};

/// A text can be changed this many times.
pub const EDITS_MOST: usize = 10;
pub const FACE_MOST: usize = 64 * 1024;
const TOO_LATE: Problem = "That works for an hour after it was sent.";
const CLOCK_SECOND: u32 = 10;

/// What nobody else learns about somebody: where they are in the list, their picture, and what was begun and not sent.
#[derive(Clone, Default, Debug, PartialEq, Eq)]
pub struct Aside {
    /// Those with a number stand on top, in this order.
    pub pin: u32,
    pub muted: bool,
    /// New messages disappear after so many seconds, or 0.
    pub gone: u32,
    pub draft: String,
    pub reply: Option<Id>,
    /// Which of the drawn faces.
    pub drawn: u32,
    /// A picture that was chosen for them.
    pub face: Vec<u8>,
}

pub(crate) fn aside_key(n: u32) -> String {
    format!("a/{n:08x}")
}

impl Aside {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.num(self.pin.into());
        w.byte(self.muted.into());
        w.num(self.gone.into());
        w.bytes(self.draft.as_bytes());
        w.bytes(self.reply.as_ref().map_or(&[], |r| &r[..]));
        w.num(self.drawn.into());
        w.bytes(&self.face);
        w.0
    }

    pub(crate) fn read(b: &[u8]) -> Option<Aside> {
        let mut r = Reader(b);
        Some(Aside {
            pin: r.num()?.try_into().ok()?,
            muted: r.byte()? == 1,
            gone: r.num()?.try_into().ok()?,
            draft: String::from_utf8(r.bytes()?.to_vec()).ok()?,
            reply: r.bytes()?.try_into().ok(),
            drawn: r.num()?.try_into().ok()?,
            face: r.bytes()?.to_vec(),
        })
    }
}

impl Entry {
    /// What it says now.
    pub fn text(&self) -> Option<&str> {
        match self.what() {
            Some(What::Text { text, .. }) => Some(self.edits.last().map_or(text, |e| &e.1)),
            _ => None,
        }
    }

    /// Records that only change another one. They are kept so that they can be sent again, and never shown.
    pub fn hidden(&self) -> bool {
        self.changes().is_some()
    }

    fn changes(&self) -> Option<&Id> {
        match self.what() {
            Some(What::Edit { to, .. } | What::TakeBack { to }) => Some(to),
            _ => None,
        }
    }

    /// Until when it can be changed or taken back, by the clock of the messages.
    pub fn open_until(&self) -> u64 {
        (self.clock >> CLOCK_SECOND) + CHANGE_TIME
    }
}

fn in_time(e: &Entry, clock: u64) -> bool {
    clock.saturating_sub(e.clock) <= CHANGE_TIME << CLOCK_SECOND
}

impl Phone {
    pub fn edit(&mut self, n: u32, id: &Id, text: &str, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.at(n)?;
        let text = clean(text.trim_end(), true);
        if text.is_empty() {
            return Err("There is nothing left of it. Take it back if you don't want it.");
        }
        if text.len() > TEXT_MOST {
            return Err("This is too long for one message.");
        }
        let c = &mut self.contacts[i];
        let clock = c.tick(now);
        let e = c.entry_mut(id).filter(|e| e.mine && e.text().is_some()).ok_or("This message can't be changed.")?;
        if e.text() == Some(&text) {
            return Ok(());
        }
        if !in_time(e, clock) {
            return Err(TOO_LATE);
        }
        if e.edits.len() >= EDITS_MOST {
            return Err("It was changed ten times already.");
        }
        e.edits.push((now, text.clone()));
        self.keep(i, id);
        let r = self.push(i, What::Edit { to: *id, text }, now, random);
        self.insert(i, Entry::new(&r, true, now));
        Ok(())
    }

    /// It goes from both phones. Whoever has read it has read it.
    pub fn take_back(&mut self, n: u32, id: &Id, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.at(n)?;
        let c = &self.contacts[i];
        let clock = c.tick(now);
        let ours = |e: &&Entry| e.mine && matches!(e.what(), Some(What::Text { .. } | What::File { .. }));
        let e = c.entry(id).filter(ours).ok_or("This message can't be taken back.")?;
        if e.draft {
            // Nobody has heard of it yet.
            self.erase(i, id);
            return Ok(());
        }
        if !in_time(e, clock) {
            return Err(TOO_LATE);
        }
        self.empty(i, id);
        let r = self.push(i, What::TakeBack { to: *id }, now, random);
        self.insert(i, Entry::new(&r, true, now));
        Ok(())
    }

    /// Only its place stays.
    fn empty(&mut self, i: usize, id: &Id) {
        let Some(e) = self.contacts[i].entry(id).cloned() else { return };
        self.drop_file(&e);
        if e.mine && !e.edits.is_empty() {
            self.drop_edits(i, id);
        }
        if let Some(e) = self.contacts[i].entry_mut(id) {
            e.body = crate::phone::Body::Said(What::Taken);
            (e.edits, e.marks, e.wanted) = (vec![], Default::default(), false);
        }
        self.keep(i, id);
    }

    /// The other one has changed a message of theirs.
    pub(crate) fn edited(&mut self, i: usize, to: &Id, text: String, clock: u64, at: u64) {
        let good = |e: &&mut Entry| !e.mine && e.text().is_some() && e.edits.len() < EDITS_MOST && in_time(e, clock);
        if let Some(e) = self.contacts[i].entry_mut(to).filter(good) {
            if !text.is_empty() && e.text() != Some(&text) {
                e.edits.push((at, text));
                self.keep(i, to);
            }
        }
    }

    pub(crate) fn took_back(&mut self, i: usize, to: &Id, clock: u64) {
        let good = |e: &&Entry| {
            !e.mine && matches!(e.what(), Some(What::Text { .. } | What::File { .. })) && in_time(e, clock)
        };
        if self.contacts[i].entry(to).filter(good).is_some() {
            self.empty(i, to);
        }
    }

    /// The records that changed this one have its text in them.
    pub(crate) fn drop_edits(&mut self, i: usize, id: &Id) {
        let all = self.contacts[i].log.values().filter(|e| e.changes() == Some(id));
        for id in all.map(|e| e.id).collect::<Vec<_>>() {
            self.lift(i, &id);
        }
    }

    /// Nobody asks for them again after so long, and the message has the last text itself.
    pub(crate) fn drop_changes(&mut self, i: usize, before: u64) {
        let c = &self.contacts[i];
        let all = c.log.values().filter(|e| e.hidden() && e.taken < before && c.settled(e));
        for id in all.map(|e| e.id).collect::<Vec<_>>() {
            self.lift(i, &id);
        }
    }

    pub fn played(&mut self, n: u32, id: &Id) -> Result<(), Problem> {
        let i = self.at(n)?;
        if let Some(e) = self.contacts[i].entry_mut(id).filter(|e| !e.played) {
            e.played = true;
            self.keep(i, id);
        }
        Ok(())
    }

    /// As if it hadn't been looked at.
    pub fn unread(&mut self, n: u32) -> Result<(), Problem> {
        let i = self.at(n)?;
        self.contacts[i].unread = self.contacts[i].unread.max(1);
        self.touch(i);
        Ok(())
    }

    pub fn aside(&self, n: u32) -> Aside {
        self.asides.get(&n).cloned().unwrap_or_default()
    }

    pub fn set_aside(&mut self, n: u32, f: impl FnOnce(&mut Aside)) -> Result<(), Problem> {
        self.at(n)?;
        let mut a = self.aside(n);
        f(&mut a);
        if a.face.len() > FACE_MOST || a.draft.len() > 4 * TEXT_MOST {
            return Err("This is too large to keep.");
        }
        if a != self.aside(n) {
            self.changed.insert(aside_key(n), Some(a.write()));
            self.asides.insert(n, a);
            self.version += 1;
        }
        Ok(())
    }

    /// At the end of those that stand on top, or away from there.
    pub fn pin(&mut self, n: u32, on: bool) -> Result<(), Problem> {
        let last = self.asides.values().map(|a| a.pin).max().unwrap_or_default();
        self.set_aside(n, |a| match (on, a.pin) {
            (true, 0) => a.pin = last + 1,
            (true, _) => {}
            (false, _) => a.pin = 0,
        })
    }

    /// Messages that have all of these words, the newest first. Nothing leaves the phone for it.
    pub fn find(&self, words: &str, only: Option<u32>, most: usize) -> Vec<(u32, &Entry)> {
        let words: Vec<String> = words.split_whitespace().map(str::to_lowercase).collect();
        if words.is_empty() {
            return vec![];
        }
        let fits = |e: &Entry| {
            let file = e.file().filter(|f| f.picture.is_none() && f.voice.is_none()).map(|f| &f.name[..]);
            // What is hidden until somebody rubs it isn't given away here either.
            let covered = !e.mine && !e.played && matches!(e.what(), Some(What::Text { effect: 4, .. }));
            e.text().or(file).filter(|_| !covered).is_some_and(|t| {
                let t = t.to_lowercase();
                words.iter().all(|w| t.contains(w))
            })
        };
        let of = |c: &Contact| only.is_none_or(|n| n == c.n);
        let mut out: Vec<(u32, &Entry)> = (self.contacts.iter().filter(|c| of(c)))
            .flat_map(|c| c.log.values().rev().filter(|e| fits(e)).take(most).map(|e| (c.n, e)))
            .collect();
        let opened = |n: &u32| self.contact(*n).is_some_and(of);
        out.extend(self.shown.iter().filter(|(n, e)| opened(n) && fits(e)).map(|(n, e)| (*n, e)));
        out.sort_by_key(|(_, e)| std::cmp::Reverse(e.clock));
        out.truncate(most);
        out
    }
}

/// A part of a conversation, or what changed in it.
pub struct Rows<'a> {
    /// Nothing that was given before counts any more.
    pub all: bool,
    pub entries: Vec<&'a Entry>,
    pub lifted: Vec<Id>,
    /// There are more before these.
    pub more: bool,
}

impl Phone {
    /// What changed since a version, or the last `most` messages, and at least from `from` on.
    pub fn rows(&self, n: u32, since: u64, most: usize, from: Option<Id>) -> Option<Rows<'_>> {
        let c = self.contact(n)?;
        if since > 0 && since >= c.lifted.1 && since >= self.shown_since {
            let mut entries: Vec<&Entry> = (c.touched.iter())
                .filter(|(_, v)| **v > since)
                .filter_map(|(id, _)| c.entry(id).filter(|e| !e.hidden()))
                .collect();
            entries.sort_by_key(|e| (e.clock, e.id));
            let lifted = c.lifted.0.iter().filter(|(v, _)| *v > since).map(|(_, id)| *id).collect();
            return Some(Rows { all: false, entries, lifted, more: false });
        }
        let from = from.and_then(|f| c.entry(&f)).map(|e| (e.clock, e.id));
        let mut entries = vec![];
        // Some more above the one that is asked for, so that it doesn't stand at the edge.
        let mut above = 0;
        for (k, e) in c.log.iter().rev().filter(|(_, e)| !e.hidden()) {
            let past = from.is_none_or(|f| *k < f);
            if entries.len() >= most && past && (from.is_none() || above >= 40) {
                return Some(Rows { all: true, entries: turned(entries), lifted: vec![], more: true });
            }
            above += usize::from(past && from.is_some());
            entries.push(e);
        }
        Some(Rows { all: true, entries: turned(entries), lifted: vec![], more: false })
    }

    /// Those before one that is there.
    pub fn earlier(&self, n: u32, before: &Id, most: usize) -> Option<Rows<'_>> {
        let c = self.contact(n)?;
        let e = c.entry(before)?;
        let range = (Bound::Unbounded, Bound::Excluded((e.clock, e.id)));
        let mut all = c.log.range(range).rev().map(|(_, e)| e).filter(|e| !e.hidden());
        let entries: Vec<&Entry> = all.by_ref().take(most).collect();
        Some(Rows { all: false, entries: turned(entries), lifted: vec![], more: all.next().is_some() })
    }
}

fn turned(mut v: Vec<&Entry>) -> Vec<&Entry> {
    v.reverse();
    v
}
