//! What happens to a message after it was sent: another text, or taking it back. And what only this phone notes about a person.

use crate::phone::{Body, Contact, Entry, Phone, Problem, SELF};
use crate::seal::Random;
use crate::what::{clean, File, Id, What, CHANGE_TIME, TAKE_TIME, TEXT_MOST};
use suite_core::wire::{Reader, Writer};

/// As a drawn face, this stands for the letter, chosen over the picture that they sent.
pub const LETTER: u32 = u32::MAX;
/// A text can be changed this many times.
pub const EDITS_MOST: usize = 10;
pub const FACE_MOST: usize = 64 * 1024;
const TOO_LATE: Problem = "You can only edit a message for an hour.";
const GONE_TOO_LONG: Problem = "You can only unsend a message for a day.";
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
    /// Files that go with the next message, in this order. Their parts are here, sealed, and nobody else has heard of them.
    pub tray: Vec<Attached>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Attached {
    pub id: Id,
    pub file: File,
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
        for t in &self.tray {
            w.raw(&t.id);
            t.file.write(&mut w);
        }
        w.0
    }

    pub(crate) fn read(b: &[u8]) -> Option<Aside> {
        let mut r = Reader(b);
        let mut a = Aside {
            pin: r.num()?.try_into().ok()?,
            muted: r.byte()? == 1,
            gone: r.num()?.try_into().ok()?,
            draft: String::from_utf8(r.bytes()?.to_vec()).ok()?,
            reply: r.bytes()?.try_into().ok(),
            drawn: r.num()?.try_into().ok()?,
            face: r.bytes()?.to_vec(),
            tray: vec![],
        };
        // Notes of the versions before end here.
        while !r.is_empty() {
            a.tray.push(Attached { id: r.array()?, file: File::read(&mut r)? });
        }
        Some(a)
    }
}

impl Entry {
    /// What it says now. A file only says something if somebody wrote to it.
    pub fn text(&self) -> Option<&str> {
        let now = |text| self.edits.last().map_or(text, |e: &(u64, String)| &e.1[..]);
        match self.what()? {
            What::Text { text, .. } => Some(now(text)),
            What::File { text, .. } => Some(now(text)).filter(|t| !t.is_empty()),
            _ => None,
        }
    }

    /// Whether it can get another text. That of a file can also be taken away, or be the first one.
    pub(crate) fn takes(&self, text: &str) -> bool {
        match self.what() {
            Some(What::Text { .. }) => !text.is_empty(),
            Some(What::File { file, .. }) => file.voice.is_none(),
            _ => false,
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

    /// Until when it can be changed, and until when it can be taken back, by the clock of the messages.
    pub fn open_until(&self) -> [u64; 2] {
        [CHANGE_TIME, TAKE_TIME].map(|t| (self.clock >> CLOCK_SECOND) + t)
    }
}

pub(crate) fn in_time(e: &Entry, clock: u64, most: u64) -> bool {
    clock.saturating_sub(e.clock) <= most << CLOCK_SECOND
}

impl Phone {
    /// Notes to oneself can always be changed. The first text of one stays, with the last few.
    pub fn edit(&mut self, n: u32, id: &Id, text: &str, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.here(n)?;
        let text = clean(text.trim_end(), true);
        if text.len() > TEXT_MOST {
            return Err("This message is too long.");
        }
        let c = &mut self.contacts[i];
        let clock = c.tick(now);
        let e = c.entry_mut(id).filter(|e| e.mine).ok_or("This message can’t be edited.")?;
        if !e.takes(&text) {
            return Err(match e.what() {
                Some(What::Text { .. }) => "A message can’t be empty. You can unsend it instead.",
                _ => "This message can’t be edited.",
            });
        }
        if e.text().unwrap_or_default() == text {
            return Ok(());
        }
        if let (true, Body::Said(What::File { text: first, .. })) = (e.draft, &mut e.body) {
            // Nobody has heard of it yet, so it goes out like this.
            *first = text;
            self.keep(i, id);
            return Ok(());
        }
        if n == SELF {
            if e.edits.len() >= EDITS_MOST {
                e.edits.remove(0);
            }
            e.edits.push((now, text));
            self.keep(i, id);
            return Ok(());
        }
        if !in_time(e, clock, CHANGE_TIME) {
            return Err(TOO_LATE);
        }
        if e.edits.len() >= EDITS_MOST {
            return Err("You can only edit a message ten times.");
        }
        e.edits.push((now, text.clone()));
        self.keep(i, id);
        let r = self.push(i, What::Edit { to: *id, text }, now, random);
        self.insert_change(i, id, &r, now);
        Ok(())
    }

    /// It goes from both phones. Whoever has read it has read it.
    pub fn take_back(&mut self, n: u32, id: &Id, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.with_others(n)?;
        let c = &self.contacts[i];
        let clock = c.tick(now);
        let ours = |e: &&Entry| e.mine && matches!(e.what(), Some(What::Text { .. } | What::File { .. }));
        let e = c.entry(id).filter(ours).ok_or("This message can’t be unsent.")?;
        if e.draft {
            // Nobody has heard of it yet.
            self.erase(i, id);
            return Ok(());
        }
        if !in_time(e, clock, TAKE_TIME) {
            return Err(GONE_TOO_LONG);
        }
        self.empty(i, id);
        let r = self.push(i, What::TakeBack { to: *id }, now, random);
        self.insert_change(i, id, &r, now);
        Ok(())
    }

    /// Only its place stays.
    pub(crate) fn empty(&mut self, i: usize, id: &Id) {
        self.forget(i, id);
        let Some(e) = self.contacts[i].entry(id).cloned() else { return };
        self.drop_file(&e);
        if e.mine && !e.edits.is_empty() {
            self.drop_edits(i, id);
        }
        if let Some(e) = self.contacts[i].entry_mut(id) {
            e.body = Body::Said(What::Taken);
            (e.edits, e.marks, e.wanted) = (vec![], Default::default(), false);
        }
        self.keep(i, id);
    }

    /// The other one has changed a message of theirs.
    pub(crate) fn edited(&mut self, i: usize, to: &Id, text: String, clock: u64, at: u64) {
        let good =
            |e: &&mut Entry| !e.mine && e.takes(&text) && e.edits.len() < EDITS_MOST && in_time(e, clock, CHANGE_TIME);
        if let Some(e) = self.contacts[i].entry_mut(to).filter(good) {
            if e.text().unwrap_or_default() != text {
                e.edits.push((at, text));
                self.keep(i, to);
            }
        }
    }

    pub(crate) fn took_back(&mut self, i: usize, to: &Id, clock: u64) {
        let good = |e: &&Entry| match e.what() {
            Some(What::Text { .. } | What::File { .. }) => !e.mine && in_time(e, clock, TAKE_TIME),
            // An invitation to a group can be taken back for as long as it isn't answered.
            Some(What::Invite { .. }) => !e.mine,
            _ => false,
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
        let i = self.with_others(n)?;
        if let Some(e) = self.contacts[i].entry_mut(id).filter(|e| !e.played) {
            e.played = true;
            self.keep(i, id);
        }
        Ok(())
    }

    /// As if it hadn't been looked at.
    pub fn unread(&mut self, n: u32) -> Result<(), Problem> {
        let i = self.with_others(n)?;
        self.contacts[i].unread = self.contacts[i].unread.max(1);
        self.touch(i);
        Ok(())
    }

    /// Where a conversation is that isn't with oneself.
    pub(crate) fn with_others(&self, n: u32) -> Result<usize, Problem> {
        if n == SELF {
            return self.at(n);
        }
        self.here(n)
    }

    pub fn aside(&self, n: u32) -> Aside {
        self.asides.get(&n).cloned().unwrap_or_default()
    }

    pub fn set_aside(&mut self, n: u32, f: impl FnOnce(&mut Aside)) -> Result<(), Problem> {
        self.here(n)?;
        let mut a = self.aside(n);
        f(&mut a);
        a.muted &= n != SELF;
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

    /// A picture or a drawn face for somebody, or with neither of them the letter.
    pub fn set_face(&mut self, n: u32, drawn: u32, face: Vec<u8>) -> Result<(), Problem> {
        // The letter has to be chosen over a picture of theirs, if they sent one.
        let theirs = self.contact(n).is_some_and(|c| !c.their_face.is_empty());
        let drawn = if drawn == 0 && face.is_empty() && theirs { LETTER } else { drawn };
        self.set_aside(n, |a| (a.drawn, a.face) = (drawn, face))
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
            let hides = matches!(e.what(), Some(What::Text { effect: 4, .. } | What::File { effect: 4, .. }));
            let all = [e.text(), file].iter().flatten().map(|t| t.to_lowercase()).collect::<Vec<_>>().join("\n");
            (e.mine || e.played || !hides) && words.iter().all(|w| all.contains(w))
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

impl Contact {
    /// All that can be seen, in order.
    pub fn in_order(&self) -> Vec<&Entry> {
        let mut all: Vec<&Entry> = self.log.values().filter(|e| !e.hidden()).collect();
        all.sort_by_key(|e| e.place());
        all
    }
}

impl Phone {
    /// What changed since a version, or the last `most` messages, and at least from `from` on.
    pub fn rows(&self, n: u32, since: u64, most: usize, from: Option<Id>) -> Option<Rows<'_>> {
        let c = self.contact(n)?;
        if since > 0 && since >= c.lifted.1 && since >= self.shown_since {
            let changed = c.touched.iter().filter(|(_, v)| **v > since);
            let entries = changed.filter_map(|(id, _)| c.entry(id).filter(|e| !e.hidden())).collect();
            let lifted = c.lifted.0.iter().filter(|(v, _)| *v > since).map(|(_, id)| *id).collect();
            return Some(Rows { all: false, entries, lifted, more: false });
        }
        let mut all = c.in_order();
        // Some more above the one that is asked for, so that it doesn't stand at the edge.
        let from = from.and_then(|f| all.iter().position(|e| e.id == f)).map_or(all.len(), |i| i.saturating_sub(40));
        let entries = all.split_off(from.min(all.len().saturating_sub(most)));
        Some(Rows { all: true, entries, lifted: vec![], more: !all.is_empty() })
    }

    /// Those before one that is there.
    pub fn earlier(&self, n: u32, before: &Id, most: usize) -> Option<Rows<'_>> {
        let c = self.contact(n)?;
        let e = c.entry(before)?.place();
        let mut all = c.in_order();
        all.truncate(all.partition_point(|x| x.place() < e));
        let entries = all.split_off(all.len().saturating_sub(most));
        Some(Rows { all: false, entries, lifted: vec![], more: !all.is_empty() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a version before attachments wrote down.
    #[test]
    fn a_draft_from_before_is_read() {
        let mut w = Writer::default();
        w.num(2);
        w.byte(1);
        w.num(3600);
        w.bytes(b"begun");
        w.bytes(&[8; 16]);
        w.num(12);
        w.bytes(b"face");
        let old = Aside {
            pin: 2,
            muted: true,
            gone: 3600,
            draft: "begun".into(),
            reply: Some([8; 16]),
            drawn: 12,
            face: b"face".to_vec(),
            tray: vec![],
        };
        assert_eq!((old.write(), Aside::read(&w.0)), (w.0.clone(), Some(old.clone())));
        let file = File { name: "a".into(), size: 1, parts: vec![[2; 32]], ..Default::default() };
        let new =
            Aside { tray: vec![Attached { id: [1; 16], file: file.clone() }, Attached { id: [2; 16], file }], ..old };
        assert_eq!(Aside::read(&new.write()), Some(new));
    }
}
