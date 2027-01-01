//! The address book at the host, and how a new phone comes back with it.
//!
//! The book is written every hour, whether or not something changed, as one piece of 64 KB. Its name and key come from the
//! everyday branch, so the device can give a new phone what it needs to find it. A piece at the host can't be replaced,
//! so somebody with a stolen phone can add books and can't change those that are there.
//!
//! A second page has the way back into each group, and our own picture if there is room behind them. Every phone writes it, in a
//! group or not, so the host learns nothing from it.

use crate::crowd::{Way, GROUPS_MOST};
use crate::device::Request;
use crate::group::list::PICTURE_MOST;
use crate::phone::{Contact, Given, Known, Me, Phone, CONTACTS_MOST};
use crate::seal::{hash, open, pad_large, seal, unpad_large, Key, Random};
use crate::tree::{is_context, renews, Branch};
use crate::what::{clean, NAME_MOST};
use suite_core::crypto::PIECE_SMALL;
use suite_core::host::{Have, Name};
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

/// The time between two books, for each second between two blocks. That is an hour at the usual pace.
const SLOT: u64 = 360;
/// How far back a book is looked for, in seconds.
const BACK: u64 = 90 * 86_400;
/// The first byte of the first page.
const VERSION: u8 = 1;
const ROOM: usize = PIECE_SMALL - 24 - 16;

fn name_of(b: &Branch, slot: u64) -> Name {
    hash("book-name", &[&b.key, &b.chain, &slot.to_be_bytes()])
}

fn key_of(b: &Branch, slot: u64, salt: &[u8]) -> Key {
    hash("book-key", &[&b.key, &b.chain, &slot.to_be_bytes(), salt])
}

fn page_name(b: &Branch, slot: u64) -> Name {
    hash("page-name", &[&b.key, &b.chain, &slot.to_be_bytes()])
}

fn page_key(b: &Branch, slot: u64, salt: &[u8]) -> Key {
    hash("page-key", &[&b.key, &b.chain, &slot.to_be_bytes(), salt])
}

pub struct Book {
    name: String,
    pace: u64,
    pub seal_generation: u32,
    seal_days: u32,
    known: Vec<Known>,
}

fn write_known(k: &Known, w: &mut Writer) {
    for s in [&k.name, &k.their_name, &k.context, &k.their_context] {
        w.bytes(s.as_bytes());
    }
    w.byte(u8::from(k.first) | u8::from(k.met) << 1 | u8::from(k.compared) << 2 | u8::from(k.many) << 3);
    w.raw(&k.owner);
    w.raw(&k.theirs);
    w.num(k.their_generation.into());
    w.bytes(k.replaced.as_ref().map_or(&[], |s| &s[..]));
    w.raw(&k.pair);
    w.num(k.got_no);
    w.num(k.added);
    w.raw(&k.person);
    w.raw(&k.mark);
}

fn read_known(r: &mut Reader) -> Option<Known> {
    let mut text = || String::from_utf8(r.bytes()?.to_vec()).ok().filter(|t| t.len() <= NAME_MOST);
    let (name, their_name, context, their_context) = (text()?, text()?, text()?, text()?);
    let flags = r.byte()?;
    Some(Known {
        name,
        their_name,
        context,
        their_context,
        first: flags & 1 != 0,
        met: flags & 2 != 0,
        compared: flags & 4 != 0,
        many: flags & 8 != 0,
        owner: r.array()?,
        theirs: r.array()?,
        their_generation: r.num()?.try_into().ok()?,
        replaced: r.bytes()?.try_into().ok(),
        pair: r.array()?,
        got_no: r.num()?,
        added: r.num()?,
        person: r.array()?,
        mark: r.array()?,
    })
}

impl Phone {
    fn slot(&self, now: u64) -> u64 {
        now / (SLOT * self.me.pace.max(1))
    }

    /// If a contact or a group isn't in a book yet and so wouldn't come back on a new phone, the time from which on they will.
    pub fn missing(&self, c: &Contact) -> Option<u64> {
        // A book of the same hour may have been written before they were added.
        let slot = self.slot(c.added);
        let from = |last: u64| (last + 1) * SLOT * self.me.pace.max(1);
        if c.crowd.is_some() {
            let way = self.way_of(c)?;
            return (!self.paged.contains(&mark(&way))).then(|| from(slot.max(self.page_slot).max(self.page_tried)));
        }
        (c.owner.is_some() && slot >= self.book_slot).then(|| from(slot.max(self.book_tried)))
    }

    /// What is at the host for this hour, whether we stored it or it was there already. Of the second page it is noted which
    /// groups are in it. This comes before `book_done` or `book_failed`.
    pub fn book_there(&mut self, now: u64, body: &[u8]) {
        let slot = self.slot(now);
        if !self.book_over(slot) {
            return;
        }
        let ways = read_page(&self.me.branch, slot, body).map_or(vec![], |p| p.0);
        let paged = ways.iter().map(mark).collect();
        if self.paged != paged {
            self.paged = paged;
            self.version += 1;
        }
    }

    /// The book to store now, or None if the one for this hour is there already.
    pub fn book(&self, now: u64, random: Random) -> Option<(Name, Vec<u8>)> {
        let slot = self.slot(now);
        if !self.caught_up() {
            return None;
        }
        if self.book_over(slot) {
            return self.page(slot, random);
        }
        let known = self.known();
        let mut w = Writer::default();
        w.byte(VERSION);
        w.bytes(self.me.name.as_bytes());
        for n in [self.me.pace, self.me.seal_generation.into(), self.me.seal_days.into(), known.len() as u64] {
            w.num(n);
        }
        known.iter().for_each(|k| write_known(k, &mut w));
        let mut salt = [0; 24];
        random(&mut salt);
        let name = name_of(&self.me.branch, slot);
        let sealed = seal(&key_of(&self.me.branch, slot, &salt), &name, &pad_large(&w.0, ROOM));
        Some((name, [&salt[..], &sealed].concat()))
    }

    /// Whether the first page of this hour is there, or can't be.
    fn book_over(&self, slot: u64) -> bool {
        slot == self.book_slot || slot == self.book_tried
    }

    fn page(&self, slot: u64, random: Random) -> Option<(Name, Vec<u8>)> {
        if slot == self.page_slot || slot == self.page_tried {
            return None;
        }
        let plain = write_page(&self.ways(), self.face_of(0));
        let mut salt = [0; 24];
        random(&mut salt);
        let name = page_name(&self.me.branch, slot);
        let sealed = seal(&page_key(&self.me.branch, slot, &salt), &name, &pad_large(&plain, ROOM));
        Some((name, [&salt[..], &sealed].concat()))
    }

    pub fn book_done(&mut self, now: u64) {
        let slot = self.slot(now);
        if self.book_over(slot) {
            self.page_slot = slot;
            return;
        }
        self.book_slot = slot;
        self.version += 1;
    }

    /// Whether this one, which was already there, does as well as the one for now. After a restart it is our own from a
    /// few minutes ago. Somebody with a copy of the phone could have put another one there.
    pub fn book_will_do(&self, now: u64, body: &[u8]) -> bool {
        let slot = self.slot(now);
        if self.book_over(slot) {
            let Some((there, _)) = read_page(&self.me.branch, slot, body) else { return false };
            return self.ways().iter().all(|k| there.iter().any(|o| o.context == k.context));
        }
        let Ok(Some(book)) = read_book(&self.me.branch, slot, body) else { return false };
        let old = self.known().into_iter().filter(|k| self.slot(k.added) < slot);
        old.into_iter().all(|k| book.known.iter().any(|o| same(o, &k)))
    }

    /// Nothing more is tried for this hour, and the page of each contact goes on to say what is missing.
    pub fn book_failed(&mut self, now: u64) {
        let slot = self.slot(now);
        if self.book_over(slot) {
            self.page_tried = slot;
            return;
        }
        self.book_tried = slot;
        self.book_slot = 0;
        self.version += 1;
    }
}

/// What can't change about a contact, except for their key when they get a new phone.
fn same(a: &Known, b: &Known) -> bool {
    let of = |k: &Known| (k.context.clone(), k.their_context.clone(), k.owner, k.many, k.first, k.added, k.pair);
    of(a) == of(b) && (a.person, a.mark) == (b.person, b.mark)
}

fn write_way(k: &Way, w: &mut Writer) {
    w.bytes(k.title.as_bytes());
    w.bytes(k.context.as_bytes());
    w.raw(&k.way.0);
    w.raw(&k.way.1);
    w.raw(&k.way.2);
}

/// Which group, and by which way. A page with another way doesn't have what has to be there.
fn mark(k: &Way) -> Key {
    hash("way", &[k.context.as_bytes(), &k.way.0, &k.way.1, &k.way.2])
}

/// The groups, and behind them our picture, if it fits into what is left.
fn write_page(ways: &[Way], face: &[u8]) -> Vec<u8> {
    let mut w = Writer::default();
    w.num(ways.len() as u64);
    ways.iter().for_each(|k| write_way(k, &mut w));
    if !face.is_empty() {
        let mut f = Writer::default();
        f.bytes(face);
        // Four bytes say how long it all is.
        if w.0.len() + f.0.len() + 4 <= ROOM {
            w.raw(&f.0);
        }
    }
    w.0
}

/// The groups and the picture, which is empty if there is none or something is wrong with it.
fn read_page(b: &Branch, slot: u64, body: &[u8]) -> Option<(Vec<Way>, Vec<u8>)> {
    let (salt, sealed) = body.split_at_checked(24)?;
    let plain = open(&page_key(b, slot, salt), &page_name(b, slot), sealed)?;
    let mut r = Reader(unpad_large(&plain)?);
    let mut all = vec![];
    for _ in 0..r.num()? {
        let title = clean(std::str::from_utf8(r.bytes()?).ok().filter(|t| t.len() <= NAME_MOST)?, false);
        let context = String::from_utf8(r.bytes()?.to_vec()).ok().filter(|c| is_context(c))?;
        all.push(Way { title, context, way: (r.array()?, r.array()?, r.array()?) });
    }
    let face = r.bytes().filter(|p| p.len() <= PICTURE_MOST).unwrap_or_default().to_vec();
    // The device is asked about each, so it has to be one of ours and only once.
    all.retain(|k| k.context.starts_with("chat/group/"));
    let mut seen = std::collections::HashSet::new();
    all.retain(|k| seen.insert(k.context.clone()));
    all.truncate(GROUPS_MOST);
    Some((all, face))
}

/// None if somebody else wrote it, or if there is something wrong with it. A version that isn't known yet is an error, or an older book
/// would come back without a word.
fn read_book(b: &Branch, slot: u64, body: &[u8]) -> Result<Option<Book>> {
    let open = || {
        let (salt, sealed) = body.split_at_checked(24)?;
        Some(unpad_large(&open(&key_of(b, slot, salt), &name_of(b, slot), sealed)?)?.to_vec())
    };
    let Some(plain) = open() else { return Ok(None) };
    if plain.first().is_some_and(|v| *v > VERSION) {
        return Err(Fail::Host("Your contacts were saved by a newer version. Update this app first".into()));
    }
    let read = || {
        let mut r = Reader(&plain);
        r.byte().filter(|v| *v == VERSION)?;
        let name = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        // Somebody with a copy of the phone could have written it, so nothing in it is taken as it comes.
        let (pace, seal_generation) = (r.num()?.clamp(1, 60), r.num()?.try_into().ok()?);
        let seal_days = r.num()?.try_into().ok()?;
        let count = r.num()?;
        if count > CONTACTS_MOST as u64 {
            return None;
        }
        let known = (0..count).map(|_| read_known(&mut r)).collect::<Option<Vec<_>>>()?;
        Some(Book { name, pace, seal_generation, seal_days, known })
    };
    Ok(read())
}

/// The part of a host that is needed here.
pub trait Pieces {
    fn have(&self, names: &[Name]) -> Result<Vec<bool>>;
    fn get(&self, name: Name) -> Result<Option<Vec<u8>>>;
}

impl<H: suite_core::host::Host + ?Sized> Pieces for H {
    fn have(&self, names: &[Name]) -> Result<Vec<bool>> {
        Ok(suite_core::host::Host::have(self, names)?.into_iter().map(|h| h != Have::No).collect())
    }
    fn get(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.get_piece(name)
    }
}

/// The first books from a slot on.
fn books<P: Pieces + ?Sized>(b: &Branch, h: &P, slots: &[u64], most: usize) -> Result<Vec<(u64, Book)>> {
    let mut out = vec![];
    for some in slots.chunks(500) {
        let there = h.have(&some.iter().map(|s| name_of(b, *s)).collect::<Vec<_>>())?;
        for (slot, _) in some.iter().zip(there).filter(|(_, there)| *there) {
            let Some(body) = h.get(name_of(b, *slot))? else { continue };
            if let Some(book) = read_book(b, *slot, &body)? {
                out.push((*slot, book));
                if out.len() == most {
                    return Ok(out);
                }
            }
        }
    }
    Ok(out)
}

pub struct Found {
    old: Branch,
    pub book: Book,
    /// Contacts whose entry doesn't agree with the book of the day they were added.
    pub left_out: Vec<String>,
    groups: Vec<Way>,
    face: Vec<u8>,
}

/// The newest book, or the newest one from before the phone was lost. The pace has to be the one of the old phone.
pub fn find<P: Pieces + ?Sized>(old: &Branch, pace: u64, h: &P, now: u64, lost: Option<u64>) -> Result<Option<Found>> {
    let length = SLOT * pace.max(1);
    let back = BACK / length;
    let end = lost.map_or(now, |l| l.min(now)) / length;
    let slots: Vec<u64> = (end.saturating_sub(back)..=end).rev().collect();
    let Some((newest, mut book)) = books(old, h, &slots, 1)?.pop() else { return Ok(None) };
    let (mut left_out, mut good) = (vec![], vec![]);
    for mut k in std::mem::take(&mut book.known) {
        let added = k.added / length;
        let first = books(old, h, &(added..=newest.min(added.saturating_add(back))).collect::<Vec<_>>(), 2)?;
        // The first book may have been written a little before the contact was added.
        let was = first.iter().find_map(|(_, b)| b.known.iter().find(|o| o.context == k.context));
        let fits = was.is_some_and(|o| {
            same(o, &k)
                && match &k.replaced {
                    None => o.theirs == k.theirs,
                    Some(r) => !k.many && renews(&k.owner, &k.their_context, k.their_generation, &k.theirs, r),
                }
        });
        if fits {
            // A name can be changed later, by you or by somebody who has the old phone. So the first one is in front.
            if let Some(o) = was.filter(|o| o.name != k.name && !o.name.is_empty()) {
                let both = clean(&format!("{} ({})", o.name, k.name), false);
                k.name = both.chars().take(NAME_MOST / 4).collect();
            }
            good.push(k);
        } else {
            left_out.push(k.name);
        }
    }
    book.known = good;
    // The second page is written a moment after the first, so the last one may be from the hour before.
    let (mut groups, mut face) = (vec![], vec![]);
    for some in slots.chunks(500) {
        let there = h.have(&some.iter().map(|s| page_name(old, *s)).collect::<Vec<_>>())?;
        let mut found = None;
        for (slot, _) in some.iter().zip(there).filter(|(_, there)| *there) {
            found = h.get(page_name(old, *slot))?.and_then(|body| read_page(old, *slot, &body));
            if found.is_some() {
                break;
            }
        }
        if let Some(f) = found {
            (groups, face) = f;
            break;
        }
    }
    Ok(Some(Found { old: old.clone(), book, left_out, groups, face }))
}

impl Found {
    pub fn contacts(&self) -> usize {
        self.book.known.len()
    }

    pub fn groups(&self) -> usize {
        self.groups.len()
    }

    /// What the device has to give for the new phone, after the old branch.
    pub fn requests(&self, generation: u32) -> Vec<Request> {
        Given::requests(generation, self.book.seal_generation)
    }

    /// The new phone. Its contacts wait for the device to sign for each of them.
    pub fn phone(self, given: Given, now: u64, random: Random) -> Result<Phone> {
        if given.branch == self.old {
            return Err(Fail::Lost("the new phone needs a new key".into()));
        }
        let me = Me {
            name: self.book.name,
            watches: given.watches,
            branch: given.branch,
            generation: given.generation,
            old: Some(self.old),
            seal: given.seal,
            seal_generation: given.seal_generation,
            pace: self.book.pace,
            next_contact: 1,
            seal_days: self.book.seal_days,
        };
        let mut p = Phone::restored(me, now);
        for k in self.book.known {
            p.restore(k, now, random);
        }
        for k in self.groups {
            p.restore_group(k, now, random);
        }
        p.restore_face(self.face, now);
        Ok(p)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kin::CONTEXT_MOST;

    #[test]
    fn a_full_book_fits() {
        let long = "x".repeat(NAME_MOST);
        let k = Known {
            name: long.clone(),
            their_name: long,
            context: "x".repeat(CONTEXT_MOST),
            their_context: "x".repeat(CONTEXT_MOST),
            first: true,
            owner: [1; 32],
            theirs: [2; 32],
            their_generation: u32::MAX,
            replaced: Some([3; 96]),
            pair: [4; 32],
            got_no: u64::MAX,
            added: u64::MAX,
            met: true,
            compared: true,
            many: true,
            person: [5; 16],
            mark: [6; 32],
        };
        let mut w = Writer::default();
        write_known(&k, &mut w);
        assert_eq!(read_known(&mut Reader(&w.0)), Some(k));
        // As if everybody had replaced their key, since anybody can do that later. Besides them there is a name, a few numbers, and
        // the length.
        assert!(w.0.len() <= 487 && w.0.len() * CONTACTS_MOST + NAME_MOST + 60 <= ROOM, "{}", w.0.len());
    }

    #[test]
    fn a_full_page_fits() {
        let k = Way { title: "x".repeat(NAME_MOST), context: "x".repeat(NAME_MOST), way: ([1; 32], [2; 32], [3; 8]) };
        let mut w = Writer::default();
        write_way(&k, &mut w);
        assert!(w.0.len() * GROUPS_MOST + 10 <= ROOM);
        // With as many as that, the picture still goes in only if there is room.
        let all = vec![k; GROUPS_MOST];
        let plain = write_page(&all, &[7; PICTURE_MOST]);
        assert!(plain.len() + 4 <= ROOM);
        assert_eq!(plain.len() > write_page(&all, &[]).len(), write_page(&all, &[]).len() + PICTURE_MOST + 6 <= ROOM);
    }

    #[test]
    fn a_page_without_a_good_picture_still_has_the_groups() {
        let b = Branch { key: [1; 32], chain: [2; 32] };
        let k = Way { title: "Hikes".into(), context: "chat/group/abc".into(), way: ([1; 32], [2; 32], [3; 8]) };
        let read = |plain: &[u8]| {
            let sealed = seal(&page_key(&b, 7, &[0; 24]), &page_name(&b, 7), &pad_large(plain, ROOM));
            read_page(&b, 7, &[&[0; 24][..], &sealed].concat()).unwrap()
        };
        let groups = vec![k];
        // As it was before there was a picture.
        let without = write_page(&groups, &[]);
        assert_eq!(read(&without), (groups.clone(), vec![]));
        assert_eq!(read(&write_page(&groups, b"mine")), (groups.clone(), b"mine".to_vec()));
        assert_eq!(read(&write_page(&groups, &[7; PICTURE_MOST + 1])), (groups.clone(), vec![]));
        let cut = write_page(&groups, b"mine");
        assert_eq!(read(&cut[..cut.len() - 1]), (groups, vec![]));
    }
}
