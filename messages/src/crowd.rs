//! Groups, as the phone keeps them next to its contacts. A group stands in the list like a contact and has a conversation like one. What is
//! signed, sealed and sent again is in `group`. Here is what the messages mean.

use crate::change::{in_time, EDITS_MOST};
use crate::group::door::{link_door, Caller, Who};
use crate::group::engine::{Do, Group, ADMIN};
use crate::group::list::{may, Act, Card, Cid, Kind, Mid, Owned};
use crate::group::record::{id_of, Front, Spot};
use crate::kin::owner_hash;
use crate::phone::{Body, Contact, Entry, How, Note, Phone, Problem, Standing, State};
use crate::pool::{Place, DAY};
use crate::ratchet::Tag;
use crate::rows::Both;
use crate::seal::{hash, Key, Pair, Point, Random};
use crate::tree::{Owner, Renewal};
use crate::what::{
    clean, File, Id, Record, What, ANSWERS, ANSWER_MOST, CHANGE_TIME, NAME_MOST, QUESTION_MOST, TAKE_TIME,
};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use suite_core::host::Name;
use suite_core::letters::{from_letters, letters};
use suite_core::wire::{Reader, Writer};

/// Groups have numbers from here on, drawn at random. Contacts count up from 1.
const FIRST: u32 = 0x4000_0000;
const LAST: u32 = 0x7fff_0000;
pub const GROUPS_MOST: usize = 50;
/// How many parts a file in a group can have. They fit into one notice, so everybody at the server fetches them.
pub const GROUP_PARTS: usize = 16;
/// How large the small picture of a file is in a group.
pub const SMALL_IN_GROUP: usize = 2048;
/// As many as somebody can have contacts, so that nobody can count them.
const MARKS: usize = 140;
/// How long to wait between two times that we say who we know.
const MARKS_TIME: u64 = 6 * 3600;
/// So many reactions and the like wait for the message that they are about.
const WAITS_MOST: usize = 300;
const ERASED_MOST: usize = 500;
const PINS_MOST: usize = 64;
/// How many messages can stand on top for everybody.
pub const PINNED: usize = 3;
pub const LINK_TIME: u64 = 14 * DAY;
/// How long it is tried to tell the others that we left.
const LEFT_TIME: u64 = 3 * DAY;
/// If it can't be said at all, for example because nobody answers at the door, the keys are forgotten after this time.
const UNSAID_TIME: u64 = 60 * DAY;
const CLOCK_SECOND: u32 = 10;

/// Stands for all members in a mention.
pub const EVERYONE: Mid = [0xff; 8];
const MENTION: char = '\u{e000}';
const BYTES: u32 = 0xe100;

pub fn is_group(n: u32) -> bool {
    (FIRST..LAST).contains(&n)
}

/// When something was done to a message, so that the last one counts and what a lost phone did can be undone.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Default)]
pub struct Stamp {
    pub clock: u64,
    pub generation: u32,
    pub no: u32,
}

/// So many are kept of what one member did to one message.
const ACTS_MOST: usize = 8;

/// What members did, and of each the last few, because the last one can be undone. It may have come from their old phone, and then the one
/// before it counts again.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Acts<T>(Vec<(Mid, Stamp, T)>);

impl<T> Acts<T> {
    fn put(&mut self, by: Mid, stamp: Stamp, what: T) {
        let same = |a: &&mut (Mid, Stamp, T)| (a.0, a.1.clock, a.1.generation) == (by, stamp.clock, stamp.generation);
        if let Some(a) = self.0.iter_mut().find(same) {
            // Our own has a number only later.
            a.1 = a.1.max(stamp);
            return;
        }
        self.0.push((by, stamp, what));
        self.0.sort_by_key(|a| (a.0, a.1));
        if self.0.iter().filter(|a| a.0 == by).count() > ACTS_MOST {
            let first = self.0.iter().position(|a| a.0 == by).expect("just put");
            self.0.remove(first);
        }
    }

    /// What counts of each member, if nothing counts that came at this time or later.
    fn before(&self, end: u64) -> BTreeMap<Mid, &T> {
        self.0.iter().filter(|a| a.1.clock < end).map(|a| (a.0, &a.2)).collect()
    }

    /// The last one of all.
    fn last(&self) -> Option<&(Mid, Stamp, T)> {
        self.0.iter().max_by_key(|a| (a.1, a.0))
    }

    fn undo(&mut self, by: &Mid, theirs: impl Fn(u32, u32) -> bool) -> bool {
        let before = self.0.len();
        self.0.retain(|a| a.0 != *by || !theirs(a.1.generation, a.1.no));
        self.0.len() != before
    }

    fn write(&self, w: &mut Writer, one: impl Fn(&T, &mut Writer)) {
        w.num(self.0.len() as u64);
        for (m, s, what) in &self.0 {
            w.raw(m);
            write_stamp(s, w);
            one(what, w);
        }
    }

    fn read(r: &mut Reader, one: impl Fn(&mut Reader) -> Option<T>) -> Option<Acts<T>> {
        let n = r.num()?;
        (0..n).map(|_| Some((r.array()?, read_stamp(r)?, one(r)?))).collect::<Option<_>>().map(Acts)
    }
}

/// What belongs to a message in a group.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Among {
    pub by: Mid,
    pub generation: u32,
    /// 0 until it has one.
    pub no: u32,
    /// Whether an admin wrote it.
    pub admin: bool,
    /// The start of the hash of what it said first.
    sum: [u8; 8],
    /// There is another one with the same number, so not everybody may see the same.
    pub twin: bool,
    marks: Acts<String>,
    votes: Acts<Vec<u8>>,
    ends: Acts<()>,
    /// Who deleted it, if it wasn't the writer.
    pub removed: Option<Mid>,
    /// Which members have it, and since when this phone knows.
    pub had: BTreeMap<Mid, u64>,
    /// The records that changed it, for each of the texts in `edits`.
    edits: Vec<(Id, u32, u32, u64)>,
}

fn write_stamp(s: &Stamp, w: &mut Writer) {
    w.num(s.clock);
    w.num(s.generation.into());
    w.num(s.no.into());
}

fn num(r: &mut Reader) -> Option<u32> {
    r.num()?.try_into().ok()
}

fn read_stamp(r: &mut Reader) -> Option<Stamp> {
    Some(Stamp { clock: r.num()?, generation: num(r)?, no: num(r)? })
}

fn string(r: &mut Reader) -> Option<String> {
    String::from_utf8(r.bytes()?.to_vec()).ok()
}

impl Among {
    pub(crate) fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.by);
        w.num(self.generation.into());
        w.num(self.no.into());
        w.raw(&self.sum);
        w.byte(u8::from(self.admin) | u8::from(self.twin) << 1);
        self.marks.write(&mut w, |mark, w| w.bytes(mark.as_bytes()));
        self.votes.write(&mut w, |picks, w| w.bytes(picks));
        self.ends.write(&mut w, |(), _| {});
        w.bytes(self.removed.as_ref().map_or(&[], |m| &m[..]));
        w.num(self.had.len() as u64);
        for (m, at) in &self.had {
            w.raw(m);
            w.num(*at);
        }
        for (id, generation, no, clock) in &self.edits {
            w.raw(id);
            w.num((*generation).into());
            w.num((*no).into());
            w.num(*clock);
        }
        w.0
    }

    pub(crate) fn read(b: &[u8]) -> Option<Among> {
        let mut r = Reader(b);
        let mut a = Among { by: r.array()?, generation: num(&mut r)?, no: num(&mut r)?, ..Default::default() };
        a.sum = r.array()?;
        let flags = r.byte()?;
        (a.admin, a.twin) = (flags & 1 != 0, flags & 2 != 0);
        a.marks = Acts::read(&mut r, string)?;
        a.votes = Acts::read(&mut r, |r| Some(r.bytes()?.to_vec()))?;
        a.ends = Acts::read(&mut r, |_| Some(()))?;
        a.removed = r.bytes()?.try_into().ok();
        for _ in 0..r.num()? {
            a.had.insert(r.array()?, r.num()?);
        }
        while !r.is_empty() {
            a.edits.push((r.array()?, num(&mut r)?, num(&mut r)?, r.num()?));
        }
        Some(a)
    }

    /// Who reacted with what.
    pub fn marks(&self) -> Vec<(Mid, &str)> {
        self.marks.before(u64::MAX).into_iter().filter(|m| !m.1.is_empty()).map(|(m, x)| (m, &x[..])).collect()
    }

    /// Who did what to it and when, for tests that go wrong.
    pub fn acts(&self) -> String {
        let of = |m: &Mid, s: &Stamp| (m[0], s.generation, s.no, s.clock >> CLOCK_SECOND);
        let marks: Vec<_> = self.marks.0.iter().map(|a| (of(&a.0, &a.1), &a.2)).collect();
        let votes: Vec<_> = self.votes.0.iter().map(|a| (of(&a.0, &a.1), &a.2)).collect();
        format!("by {} {} {}, {marks:?} {votes:?}", self.by[0], self.generation, self.no)
    }

    /// When a poll ended, and who ended it.
    pub fn ended(&self) -> Option<(u64, Mid)> {
        self.ends.0.iter().map(|e| (e.1.clock, e.0)).min()
    }

    /// Who chose each answer of a poll. A vote that came after the end doesn't count, and the one before it does.
    pub fn tally(&self, answers: usize) -> Vec<Vec<Mid>> {
        let votes = self.votes.before(self.ended().map_or(u64::MAX, |e| e.0));
        let chose = |i: usize| votes.iter().filter(|v| v.1.contains(&(i as u8))).map(|v| *v.0).collect();
        (0..answers).map(chose).collect()
    }
}

/// Something that was done to a message that isn't here yet.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Later {
    id: Id,
    by: Mid,
    stamp: Stamp,
    may: u8,
    what: What,
}

/// A block that says that we left, or something from before that, and whether it is on its way.
type Last = (Tag, Vec<u8>, bool);
/// So much of a welcome goes into one record.
const WELCOME_PART: usize = 32 * 1024;

/// We said yes to an invitation, and wait for the one who invited us.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Joining {
    from: u32,
    group: Cid,
    card: Card,
    secret: Key,
    asked: u64,
    /// The parts of the welcome that came, and how many.
    got: (u8, Vec<u8>),
}

#[derive(Default)]
pub struct Crowd {
    pub(crate) group: Option<Group>,
    /// At the door, with the secret of the box key.
    caller: Option<(Caller, Key)>,
    /// What there is in `group` is from too long ago. It only helps to come back.
    away: bool,
    joining: Option<Joining>,
    /// How a new phone finds back, and what the device signed for it.
    back: Option<(Cid, Key, Mid)>,
    pub(crate) proof: Option<Renewal>,
    /// We aren't in it any more, and there is nothing else to know.
    out: bool,
    /// Which contacts were invited, and as whom they come.
    asked: BTreeMap<u32, Option<Mid>>,
    welcomes: BTreeMap<u32, Mid>,
    /// What everybody goes by, also those who are gone.
    pub names: BTreeMap<Mid, String>,
    /// Which of our contacts a member is.
    pub known: BTreeMap<Mid, u32>,
    /// Which contacts we made marks for, when that was, and when to do it again.
    marked: ([u8; 8], u64),
    marks_due: Option<u64>,
    /// On a new phone: the members from whom something came since. None on a phone that was there from the beginning.
    heard: Option<BTreeSet<Mid>>,
    /// Whose messages this phone doesn't show.
    pub hidden: BTreeSet<Mid>,
    /// Who came since we wrote the last time.
    pub fresh: BTreeSet<Mid>,
    pins: BTreeMap<Id, Acts<bool>>,
    waits: VecDeque<Later>,
    erased: VecDeque<Id>,
    pub(crate) announce: Vec<(Id, Vec<Name>)>,
    /// 0 for every message, 1 for mentions, 2 for nothing.
    pub notify: u8,
    /// Mentions that weren't seen yet.
    pub called: u32,
    /// When we left. The keys are gone as soon as this is sealed for the others, and then only these blocks are left.
    pub left: Option<u64>,
    last: Vec<Last>,
    /// Who becomes an admin before that.
    next: Option<Mid>,
    /// When we switched the link on.
    linked: Option<u64>,
    /// The notes that there are of the group.
    notes: BTreeSet<String>,
    /// All of them are from an older one.
    renew: bool,
    /// What was written down the last time, so that nothing is written without need.
    wrote: [Key; 2],
}

/// How the text names somebody. Each reader sees the name that they know.
pub fn mention(m: &Mid) -> String {
    let byte = |b: &u8| char::from_u32(BYTES + u32::from(*b)).expect("private use");
    std::iter::once(MENTION).chain(m.iter().map(byte)).collect()
}

/// The text in pieces, and who is named after each.
pub fn pieces(text: &str) -> Vec<(String, Option<Mid>)> {
    let (mut out, mut last) = (vec![], String::new());
    let mut c = text.chars();
    while let Some(x) = c.next() {
        let mut ahead = c.clone();
        let byte = |c: char| u8::try_from(u32::from(c).checked_sub(BYTES)?).ok();
        let m: Vec<u8> = if x == MENTION { ahead.by_ref().take(8).filter_map(byte).collect() } else { vec![] };
        if let Ok(m) = Mid::try_from(m) {
            out.push((std::mem::take(&mut last), Some(m)));
            c = ahead;
        } else if x != MENTION {
            last.push(x);
        }
    }
    out.push((last, None));
    out
}

/// What a vote names, so that nobody can be shown another question.
pub fn poll_hash(what: &What) -> [u8; 8] {
    let mut w = Writer::default();
    what.write(&mut w);
    hash("poll", &[&w.0])[..8].try_into().expect("8")
}

/// The later one of two edits counts, by the clock of the one who made them. They can come in another order after old notes were put back.
fn in_order(e: &mut Entry) {
    let Some(a) = e.among.as_mut().filter(|a| a.edits.len() == e.edits.len()) else { return };
    let mut both: Vec<_> = a.edits.drain(..).zip(e.edits.drain(..)).collect();
    both.sort_by_key(|(x, _)| (x.3, x.0));
    (a.edits, e.edits) = both.into_iter().unzip();
}

fn sum_of(b: &[u8]) -> [u8; 8] {
    hash("message", &[b])[..8].try_into().expect("8")
}

/// Only the two contacts can work this out, and it is about one key in one group.
fn mark_of(pair: &Key, group: &Cid, key: &Point) -> [u8; 8] {
    hash("group-mark-of", &[pair, group, key])[..8].try_into().expect("8")
}

fn below(n: u64, random: Random) -> u64 {
    let mut b = [0; 8];
    random(&mut b);
    u64::from_be_bytes(b) % n.max(1)
}

/// The link of a group, as letters.
pub struct Link {
    pub group: Cid,
    secret: Key,
    pub title: String,
}

impl Link {
    pub fn letters(&self) -> String {
        letters("allogroup", &[&[0][..], &self.group, &self.secret, self.title.as_bytes()].concat())
    }

    pub fn read(s: &str) -> Option<Link> {
        let b = from_letters("allogroup", s)?;
        let mut r = Reader(&b);
        if r.byte()? != 0 {
            return None;
        }
        let (group, secret) = (r.array()?, r.array()?);
        let title = clean(std::str::from_utf8(r.0).ok().filter(|t| t.len() <= NAME_MOST)?, false);
        Some(Link { group, secret, title })
    }
}

impl Crowd {
    // ---- notes ------------------------------------------------------------------------------------------

    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        let flags = [self.away, self.out, self.caller.is_some(), self.joining.is_some(), self.back.is_some()];
        w.byte(flags.iter().enumerate().map(|(i, f)| u8::from(*f) << i).sum());
        if let Some((c, secret)) = &self.caller {
            w.raw(secret);
            c.write(&mut w);
        }
        if let Some(j) = &self.joining {
            w.num(j.from.into());
            w.raw(&j.group);
            j.card.write(&mut w);
            w.raw(&j.secret);
            w.num(j.asked);
            w.byte(j.got.0);
            w.bytes(&j.got.1);
        }
        if let Some((group, door, me)) = &self.back {
            w.raw(group);
            w.raw(door);
            w.raw(me);
        }
        w.bytes(self.proof.as_ref().map_or(&[], |p| &p[..]));
        w.num(self.asked.len() as u64);
        for (n, m) in &self.asked {
            w.num((*n).into());
            w.bytes(m.as_ref().map_or(&[], |m| &m[..]));
        }
        w.num(self.welcomes.len() as u64);
        for (n, m) in &self.welcomes {
            w.num((*n).into());
            w.raw(m);
        }
        w.num(self.names.len() as u64);
        for (m, name) in &self.names {
            w.raw(m);
            w.bytes(name.as_bytes());
        }
        w.num(self.known.len() as u64);
        for (m, n) in &self.known {
            w.raw(m);
            w.num((*n).into());
        }
        w.raw(&self.marked.0);
        for n in [
            self.marked.1,
            self.marks_due.map_or(0, |d| d + 1),
            self.left.map_or(0, |d| d + 1),
            self.linked.map_or(0, |d| d + 1),
            self.notify.into(),
            self.called.into(),
        ] {
            w.num(n);
        }
        for all in [&self.hidden, &self.fresh] {
            w.num(all.len() as u64);
            all.iter().for_each(|m| w.raw(m));
        }
        w.num(self.pins.len() as u64);
        for (id, acts) in &self.pins {
            w.raw(id);
            acts.write(&mut w, |on, w| w.byte((*on).into()));
        }
        w.num(self.waits.len() as u64);
        for l in &self.waits {
            w.raw(&l.id);
            w.raw(&l.by);
            write_stamp(&l.stamp, &mut w);
            w.byte(l.may);
            let mut b = Writer::default();
            l.what.write(&mut b);
            w.bytes(&b.0);
        }
        w.num(self.erased.len() as u64);
        self.erased.iter().for_each(|id| w.raw(id));
        w.num(self.announce.len() as u64);
        for (id, names) in &self.announce {
            w.raw(id);
            w.num(names.len() as u64);
            names.iter().for_each(|n| w.raw(n));
        }
        w.bytes(self.next.as_ref().map_or(&[], |m| &m[..]));
        w.num(self.last.len() as u64);
        for (tag, block, _) in &self.last {
            w.raw(tag);
            w.bytes(block);
        }
        // Notes from before end here.
        if let Some(heard) = &self.heard {
            w.num(heard.len() as u64);
            heard.iter().for_each(|m| w.raw(m));
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Crowd> {
        let mut r = Reader(b);
        let flags = r.byte()?;
        let flag = |i: u8| flags >> i & 1 == 1;
        let mut w = Crowd { away: flag(0), out: flag(1), ..Default::default() };
        if flag(2) {
            let secret = r.array()?;
            w.caller = Some((Caller::read(&mut r)?, secret));
        }
        if flag(3) {
            let (from, group, card) = (num(&mut r)?, r.array()?, Card::read(&mut r)?);
            let (secret, asked) = (r.array()?, r.num()?);
            w.joining = Some(Joining { from, group, card, secret, asked, got: (r.byte()?, r.bytes()?.to_vec()) });
        }
        if flag(4) {
            w.back = Some((r.array()?, r.array()?, r.array()?));
        }
        w.proof = r.bytes()?.try_into().ok();
        for _ in 0..r.num()? {
            w.asked.insert(num(&mut r)?, r.bytes()?.try_into().ok());
        }
        for _ in 0..r.num()? {
            w.welcomes.insert(num(&mut r)?, r.array()?);
        }
        for _ in 0..r.num()? {
            w.names.insert(r.array()?, string(&mut r)?);
        }
        for _ in 0..r.num()? {
            w.known.insert(r.array()?, num(&mut r)?);
        }
        w.marked = (r.array()?, r.num()?);
        w.marks_due = r.num()?.checked_sub(1);
        w.left = r.num()?.checked_sub(1);
        w.linked = r.num()?.checked_sub(1);
        w.notify = r.num()?.try_into().ok()?;
        w.called = num(&mut r)?;
        w.hidden = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        w.fresh = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        for _ in 0..r.num()? {
            w.pins.insert(r.array()?, Acts::read(&mut r, |r| Some(r.byte()? == 1))?);
        }
        for _ in 0..r.num()? {
            let (id, by, stamp, may) = (r.array()?, r.array()?, read_stamp(&mut r)?, r.byte()?);
            w.waits.push_back(Later { id, by, stamp, may, what: What::read(&mut Reader(r.bytes()?))? });
        }
        w.erased = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        for _ in 0..r.num()? {
            let id = r.array()?;
            w.announce.push((id, (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?));
        }
        w.next = r.bytes()?.try_into().ok();
        // Whether one of them got to the host is seen there.
        w.last = (0..r.num()?).map(|_| Some((r.array()?, r.bytes()?.to_vec(), true))).collect::<Option<_>>()?;
        if !r.is_empty() {
            w.heard = Some((0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?);
        }
        Some(w)
    }

    pub(crate) fn open(mut all: BTreeMap<String, Vec<u8>>) -> Option<Crowd> {
        let mut w = Crowd::read(&all.remove("crowd")?)?;
        if all.contains_key("main") {
            w.group = Some(Group::open(&all, 0)?);
        }
        w.notes = all.into_keys().collect();
        Some(w)
    }

    pub(crate) fn changes(&mut self) -> Vec<(String, Option<Vec<u8>>)> {
        let mut out = BTreeMap::new();
        if std::mem::take(&mut self.renew) {
            out.extend(std::mem::take(&mut self.notes).into_iter().map(|k| (k, None)));
        }
        for (k, v) in self.group.as_mut().map(Group::changes).unwrap_or_default() {
            if v.is_some() {
                self.notes.insert(k.clone());
            } else {
                self.notes.remove(&k);
            }
            out.insert(k, v);
        }
        let own = self.write();
        if self.is_new(0, &own) {
            out.insert("crowd".into(), Some(own));
        }
        out.into_iter().collect()
    }

    /// Whether this isn't what was written the last time.
    pub(crate) fn is_new(&mut self, which: usize, b: &[u8]) -> bool {
        let h = hash("wrote", &[b]);
        std::mem::replace(&mut self.wrote[which], h) != h
    }

    pub(crate) fn names_of_notes(&self) -> Vec<String> {
        self.notes.iter().cloned().chain(["crowd".into()]).collect()
    }

    /// A contact was removed.
    pub(crate) fn without(&mut self, n: u32) {
        self.asked.remove(&n);
        self.welcomes.remove(&n);
        self.known.retain(|_, k| *k != n);
    }

    /// If we left: seals what has to be said about it, and forgets the group with all its keys.
    fn say_goodbye(&mut self, read: Place, me: &Pair, now: u64, random: Random) {
        if self.left.is_none() || self.away {
            return;
        }
        let Some(g) = &mut self.group else { return };
        if let Some(all) = g.farewell(self.next, read, me, now, random) {
            // From now on the sealed blocks are good for as long as the others keep their keys.
            self.left = Some(now);
            self.last = all.into_iter().map(|(tag, block)| (tag, block, false)).collect();
            self.put(None);
        }
    }

    fn put(&mut self, g: Option<Group>) {
        (self.group, self.away, self.renew) = (g, false, true);
    }

    // ---- how things are ---------------------------------------------------------------------------------

    /// The group itself, unless we wait to be let in.
    pub fn group(&self) -> Option<&Group> {
        self.group.as_ref().filter(|_| !self.away)
    }

    pub(crate) fn standing(&self, needs_device: bool) -> Standing {
        match &self.group {
            _ if needs_device => Standing::NeedsDevice,
            _ if self.out || self.left.is_some() => Standing::Out,
            Some(g) if g.copied => Standing::Copied,
            Some(_) if self.away => Standing::Waiting,
            Some(g) if g.is_member() => Standing::Group,
            Some(_) => Standing::Out,
            None => Standing::Waiting,
        }
    }

    /// Whether nobody else is in it.
    pub(crate) fn alone(&self) -> bool {
        self.group.as_ref().is_none_or(|g| g.state().members.len() < 2)
    }

    pub(crate) fn clock(&self, now: u64) -> u64 {
        self.group.as_ref().map_or(0, |g| g.tick(now))
    }

    /// The members who should have a message, without us.
    pub fn meant(&self, e: &Entry) -> Vec<Mid> {
        let Some(g) = &self.group else { return vec![] };
        let there = |m: &&crate::group::list::Member| m.id != g.me && m.since <= e.clock;
        g.state().members.iter().filter(there).map(|m| m.id).collect()
    }

    pub(crate) fn all_have(&self, e: &Entry) -> bool {
        e.among.as_ref().is_some_and(|a| self.meant(e).iter().all(|m| a.had.contains_key(m)))
    }

    pub(crate) fn at_host(&self, e: &Entry) -> bool {
        let (Some(g), Some(a)) = (&self.group, &e.among) else { return true };
        a.by != g.me || a.generation != g.generation || (a.no > 0 && g.at_host(a.no) != Some(false))
    }

    pub(crate) fn state(&self, e: &Entry) -> State {
        if !self.at_host(e) {
            State::OnItsWay
        } else if self.all_have(e) && e.among.as_ref().is_some_and(|a| !a.had.is_empty()) {
            // With nobody to go to, it isn't delivered to anybody.
            State::Arrived
        } else {
            State::AtHost
        }
    }

    pub(crate) fn id(&self, random: &Id) -> Id {
        let nonce = random[..8].try_into().expect("8");
        self.group.as_ref().map_or(*random, |g| id_of(g.id(), &g.me, &nonce))
    }

    pub(crate) fn say(&mut self, id: &Id, what: &What, clock: u64, at: u64) {
        let mut w = Writer::default();
        what.write(&mut w);
        if let Some(g) = &mut self.group {
            let same = g.hold(w.0, id[..8].try_into().expect("8"), clock, at);
            debug_assert_eq!(same, *id);
        }
    }

    pub(crate) fn wants(&self, now: u64) -> bool {
        self.caller.as_ref().is_some_and(|c| c.0.is_due(now))
            || self.last.iter().any(|l| !l.2)
            || self.group().is_some_and(Group::wants)
    }

    pub(crate) fn could(&self, now: u64) -> bool {
        self.group().is_some_and(|g| g.could(now))
    }

    pub(crate) fn small(picture: &mut (u32, u32, Vec<u8>)) {
        if picture.2.len() > SMALL_IN_GROUP {
            picture.2 = vec![];
        }
    }

    pub(crate) fn erased(&mut self, id: Id) {
        self.erased.push_back(id);
        if self.erased.len() > ERASED_MOST {
            self.erased.pop_front();
        }
    }

    /// The files whose message is at the host by now.
    pub(crate) fn announced(&mut self, log: &BTreeMap<(u64, Id), Entry>, find: &HashMap<Id, u64>) -> Vec<Vec<Name>> {
        let all = std::mem::take(&mut self.announce);
        let (mut ready, mut wait) = (vec![], vec![]);
        for (id, names) in all {
            match find.get(&id).and_then(|c| log.get(&(*c, id))) {
                Some(e) if self.at_host(e) => ready.push(names),
                Some(_) => wait.push((id, names)),
                None => {}
            }
        }
        self.announce = wait;
        ready
    }

    /// Whose welcome we wait for, after we said yes to their invitation.
    pub fn waits_for(&self) -> Option<u32> {
        self.joining.as_ref().map(|j| j.from)
    }

    /// The door at which we stand.
    pub fn asks_at(&self) -> Option<Key> {
        self.caller.as_ref().map(|c| c.0.door)
    }

    /// What stands on top for everybody, the last one first.
    pub fn pinned(&self) -> Vec<Id> {
        let last = |(id, p): (&Id, &Acts<bool>)| p.last().filter(|a| a.2).map(|a| (a.1, *id));
        let mut on: Vec<_> = self.pins.iter().filter_map(last).collect();
        on.sort();
        on.iter().rev().take(PINNED).map(|p| p.1).collect()
    }
}

impl Phone {
    fn pair(&self, i: usize) -> Pair {
        self.me.branch.at(&self.contacts[i].context)
    }

    pub fn crowd(&self, n: u32) -> Option<&Crowd> {
        self.contact(n)?.crowd.as_deref()
    }

    fn group_at(&self, n: u32) -> Result<(usize, &Group), Problem> {
        let i = self.here(n)?;
        let w = self.contacts[i].crowd.as_ref().ok_or("This isn’t a group.")?;
        let g = w.group().filter(|g| g.is_member() && w.left.is_none());
        Ok((i, g.ok_or("You’re not in this group.")?))
    }

    /// The name that we know somebody by, and which contact they are.
    pub fn name_of(&self, n: u32, m: &Mid) -> (String, Option<u32>) {
        let Some(w) = self.crowd(n) else { return Default::default() };
        let contact = w.known.get(m).and_then(|k| self.contact(*k));
        let name = contact.map(|c| c.name.clone()).filter(|c| !c.is_empty());
        (name.or_else(|| w.names.get(m).cloned()).unwrap_or_default(), contact.map(|c| c.n))
    }

    /// A text with names in it, for a notification or for somebody outside of the group.
    pub fn spoken(&self, n: u32, text: &str) -> String {
        let name = |m: Mid| if m == EVERYONE { "everyone".into() } else { self.name_of(n, &m).0 };
        pieces(text).into_iter().map(|(t, m)| t + &m.map(|m| format!("@{}", name(m))).unwrap_or_default()).collect()
    }

    // ---- hooks of the phone -----------------------------------------------------------------------------

    /// Whether we may do this in a group. Between two everything goes.
    pub(crate) fn may_say(&self, i: usize, what: u8) -> Result<(), Problem> {
        let Some(w) = &self.contacts[i].crowd else { return Ok(()) };
        let g = w.group().filter(|g| g.is_member() && w.left.is_none()).ok_or("You’re not in this group.")?;
        if what != 0 && !g.state().may(&g.me, what) {
            return Err(match what {
                may::WRITE => "Only admins can write in this group.",
                _ => "Only admins can do this in this group.",
            });
        }
        Ok(())
    }

    /// The time after which messages disappear is that of the group.
    pub(crate) fn how(&self, i: usize, how: How) -> How {
        let g = self.contacts[i].crowd.as_ref().and_then(|w| w.group.as_ref());
        How { gone: g.map_or(how.gone, |g| g.state().gone), ..how }
    }

    pub(crate) fn fits(&self, i: usize, f: &File) -> Result<(), Problem> {
        if self.contacts[i].crowd.is_some() && f.parts.len() > GROUP_PARTS {
            return Err("Files in groups can be up to 16 MB.");
        }
        Ok(())
    }

    pub(crate) fn own_among(&self, i: usize) -> Option<Box<Among>> {
        let g = self.contacts[i].crowd.as_ref()?.group.as_ref()?;
        let admin = g.state().is_admin(&g.me);
        Some(Box::new(Among { by: g.me, generation: g.generation, admin, ..Default::default() }))
    }

    pub(crate) fn insert_own(&mut self, i: usize, r: &Record, now: u64) {
        let among = self.own_among(i);
        self.insert(i, Entry { among, ..Entry::new(r, true, now) });
        if let Some(w) = &mut self.contacts[i].crowd {
            w.fresh.clear();
        }
    }

    /// Another text for a message, or taking it back. Between two the record is kept to be sent again. In a group the group does that.
    pub(crate) fn insert_change(&mut self, i: usize, to: &Id, r: &Record, now: u64) {
        if self.contacts[i].crowd.is_none() {
            return self.insert(i, Entry::new(r, true, now));
        }
        let e = self.contacts[i].entry_mut(to).filter(|_| matches!(r.what, What::Edit { .. }));
        if let Some(e) = e {
            if let Some(a) = e.among.as_mut() {
                a.edits.push((r.id, a.generation, 0, r.clock));
            }
            in_order(e);
            self.keep(i, to);
        }
    }

    /// What we did to a message counts here right away.
    pub(crate) fn did_own(&mut self, i: usize, r: &Record, now: u64) {
        let Some(g) = self.contacts[i].crowd.as_ref().and_then(|w| w.group.as_ref()) else { return };
        let stamp = Stamp { clock: r.clock, generation: g.generation, no: 0 };
        let may = if g.state().is_admin(&g.me) { ADMIN | may::ALL } else { g.state().may & !may::TIDY };
        self.effect(i, Later { id: r.id, by: g.me, stamp, may, what: r.what.clone() }, now);
    }

    /// The text of a message is erased from what the group would send again, and so are the texts that it got later.
    pub(crate) fn forget(&mut self, i: usize, id: &Id) {
        let c = &mut self.contacts[i];
        let Some(a) = c.entry(id).and_then(|e| e.among.as_ref()) else { return };
        let of = |(generation, no)| Spot { by: a.by, generation, no };
        let all = a.edits.iter().map(|x| (x.1, x.2)).chain([(a.generation, a.no)]).filter(|x| x.1 > 0).map(of);
        let all: Vec<Spot> = all.collect();
        let first = of((a.generation, a.no));
        if let Some(g) = c.crowd.as_mut().and_then(|w| w.group.as_mut()) {
            all.iter().for_each(|s| g.forget(s, (*s == first).then_some(id)));
        }
        self.touch(i);
    }

    /// Our own messages begin to disappear when everybody has them, and after a day at the latest.
    pub(crate) fn begin_to_go(&mut self, i: usize, now: u64) {
        let c = &self.contacts[i];
        let Some(w) = &c.crowd else { return };
        let due = |e: &&Entry| {
            e.mine && !e.draft && e.gone_at.is_none() && e.gone_after() > 0 && (w.all_have(e) || e.at + DAY < now)
        };
        let all: Vec<Id> = c.log.values().filter(due).map(|e| e.id).collect();
        for id in all {
            if let Some(e) = self.contacts[i].entry_mut(&id) {
                e.gone_at = Some(now + u64::from(e.gone_after()));
            }
            self.keep(i, &id);
        }
    }

    pub(crate) fn look_crowds(&mut self, putting: Option<&Tag>) {
        for i in 0..self.contacts.len() {
            let Some(w) = self.contacts[i].crowd.as_mut() else { continue };
            // What the host doesn't show by now goes out again.
            w.last.iter_mut().filter(|l| putting != Some(&l.0)).for_each(|l| l.2 = false);
            if let Some(g) = w.group.as_mut().filter(|_| !w.away) {
                g.look(putting);
                self.dirty(i);
            }
        }
    }

    /// Right after everything was read. What was sealed without a connection could come when nobody has the keys any more.
    pub(crate) fn goodbyes(&mut self, now: u64, random: Random) {
        let read = self.pool.read_to();
        for i in 0..self.contacts.len() {
            let leaves = |w: &Crowd| w.left.is_some() && w.group.is_some() && !w.away;
            if self.contacts[i].needs_device || !self.contacts[i].crowd.as_ref().is_some_and(|w| leaves(w)) {
                continue;
            }
            let me = self.pair(i);
            self.contacts[i].crowd.as_mut().expect("just seen").say_goodbye(read, &me, now, random);
            self.dirty(i);
        }
    }

    fn dirty(&mut self, i: usize) {
        self.dirty.insert(self.contacts[i].n);
    }

    /// The lane was not read for longer than the host keeps it.
    pub(crate) fn gone_long(&mut self) {
        for i in 0..self.contacts.len() {
            if let Some(w) = self.contacts[i].crowd.as_mut().filter(|w| w.group().is_some_and(Group::is_member)) {
                (w.away, w.caller) = (true, None);
                self.touch(i);
            }
        }
    }

    pub(crate) fn crowd_goes_on(&mut self, n: u32) -> Result<(), Problem> {
        let i = self.here(n)?;
        if let Some(g) = self.contacts[i].crowd.as_mut().and_then(|w| w.group.as_mut()) {
            g.copied = false;
        }
        self.touch(i);
        Ok(())
    }

    /// True if it was for this group.
    pub(crate) fn crowd_block(
        &mut self,
        i: usize,
        at: Place,
        tag: &Tag,
        block: &[u8],
        now: u64,
        random: Random,
    ) -> bool {
        let Some(mut w) = self.contacts[i].crowd.take() else { return false };
        let mut hit = false;
        // One that the host changed under the same tag goes out again.
        if let Some(k) = w.last.iter().position(|l| l.1 == block) {
            w.last.remove(k);
            hit = true;
        }
        if w.caller.as_ref().is_some_and(|c| c.0.knows(tag)) {
            hit = true;
            if let Some(b) = w.caller.as_mut().and_then(|c| c.0.block(block)) {
                self.answer(i, &mut w, &b, now, random);
            }
        }
        let me = || self.pair(i);
        if let Some(g) = w.group.as_mut().filter(|_| !w.away) {
            if g.knows(tag, now) {
                hit = true;
                g.block(at, block, &me(), now, random);
            }
        }
        self.contacts[i].crowd = Some(w);
        if hit {
            self.did(i, now, random);
            self.touch(i);
        }
        hit
    }

    /// A block that the host handed to everybody. True if it was from a group.
    pub(crate) fn crowd_rung(&mut self, block: &[u8], now: u64, random: Random) -> bool {
        let read = self.pool.read_to();
        for i in 0..self.contacts.len() {
            let Some(w) = self.contacts[i].crowd.as_mut().filter(|w| !w.away && w.left.is_none()) else { continue };
            let Some(g) = w.group.as_mut() else { continue };
            if let Some(lacks) = g.rung(read, block, now, random) {
                self.did(i, now, random);
                self.rang_in_group(self.contacts[i].n, lacks);
                self.touch(i);
                return true;
            }
        }
        false
    }

    /// Somebody answered at the door.
    fn answer(&self, i: usize, w: &mut Crowd, b: &[u8], now: u64, random: Random) {
        let Some((c, secret)) = &w.caller else { return };
        if let Some(g) = w.group.as_mut().filter(|_| !w.away) {
            g.told_again(c, b, &self.pair(i), now, random);
            return;
        }
        if Group::is_out(c, b) {
            w.put(None);
            (w.caller, w.out) = (None, true);
            return;
        }
        let (context, Some(pair)) = (&self.contacts[i].context, Pair::from(secret)) else { return };
        let g = match &c.who {
            Who::Back { .. } => {
                let mine = (pair, self.contacts[i].moved.as_ref());
                Group::come_back(context, c, mine, b, w.group.as_ref(), now, random)
            }
            Who::Ask(_) => Group::let_in_by(context, c, pair, b, now, random),
        };
        if g.is_some() {
            w.put(g);
            (w.back, w.proof, w.marks_due) = (None, None, Some(now));
        }
    }

    pub(crate) fn crowd_next(&mut self, i: usize, now: u64, random: Random) -> Option<(Tag, Vec<u8>)> {
        let (me, read) = (self.pair(i), self.pool.read_to());
        let w = self.contacts[i].crowd.as_mut()?;
        let last = w.last.iter_mut().find(|l| !l.2);
        let out = match w.caller.as_mut().filter(|c| c.0.is_due(now)) {
            Some(c) => Some(c.0.knock(&me, now, random)),
            None if last.is_some() => last.map(|l| {
                l.2 = true;
                (l.0, l.1.clone())
            }),
            None => w.group.as_mut().filter(|_| !w.away)?.next(read, &me, now, random),
        };
        self.dirty(i);
        out
    }

    // ---- as time goes by --------------------------------------------------------------------------------

    /// What the groups have to do by now, before the next block is made.
    pub(crate) fn crowds(&mut self, now: u64, random: Random) {
        if !self.caught_up() {
            return;
        }
        let mut over = vec![];
        for i in 0..self.contacts.len() {
            if self.contacts[i].needs_device || self.contacts[i].crowd.is_none() {
                continue;
            }
            let me = self.pair(i);
            let mut w = self.contacts[i].crowd.take().expect("just seen");
            self.stand_at_door(i, &mut w, &me, now, random);
            let mut ask = None;
            if let Some(j) = w.joining.as_mut().filter(|j| j.asked + DAY < now) {
                j.asked = now;
                ask = Some((j.from, What::Card { group: j.group, card: Box::new(j.card.clone()) }));
            }
            if let Some(g) = w.group.as_mut().filter(|_| !w.away) {
                if w.linked.is_some_and(|l| l + LINK_TIME < now) {
                    w.linked = None;
                    g.wish(Act::Link(None), now);
                }
                if w.left.is_none() {
                    g.time(&me, now, random);
                }
            }
            let sealed = w.group.is_none();
            if w.left.is_some_and(|l| {
                (sealed && w.last.is_empty()) || l + if sealed { LEFT_TIME } else { UNSAID_TIME } < now
            }) {
                w.put(None);
                over.push(self.contacts[i].n);
            }
            self.contacts[i].crowd = Some(w);
            if let Some(k) = ask.as_ref().and_then(|a| self.contacts.iter().position(|c| c.n == a.0)) {
                self.push(k, ask.expect("just seen").1, now, random);
            }
            self.did(i, now, random);
            self.send_welcomes(i, &me, now, random);
            self.send_marks(i, &me, now, random);
            self.dirty(i);
        }
        over.into_iter().for_each(|n| self.remove(n).unwrap_or_default());
    }

    fn stand_at_door(&self, i: usize, w: &mut Crowd, me: &Pair, now: u64, random: Random) {
        if w.group().is_some_and(|g| g.is_settled(now)) {
            w.caller = None;
        }
        if let Some(g) = w.group.as_ref().filter(|_| !w.away) {
            g.ask_further(&mut w.caller, now, random);
        }
        if w.caller.is_some() {
            return;
        }
        let (key, pair) = (me.point, Pair::new(random));
        // Whoever has a new phone shows the signature each time. The others may never have got the word that says it.
        let proof = self.contacts[i].moved.as_ref().map(Both::renewal);
        let back = |by, generation, box_key| Who::Back { by, generation, key, box_key, proof };
        let (way, who) = match (&w.group, w.back, w.proof) {
            (Some(g), ..) if w.away => {
                let Some(way) = g.way_back() else { return };
                (way, back(g.me, g.generation, pair.point))
            }
            (Some(g), ..) => {
                let Some((group, door, box_key)) = g.is_lost(now) else { return };
                ((group, door, g.me), back(g.me, g.generation, box_key))
            }
            (None, Some(way), Some(_)) => (way, back(way.2, self.me.generation, pair.point)),
            _ => return,
        };
        w.caller = Some((Caller::new(way.0, way.1, who, random), pair.secret()));
    }

    /// Whoever was invited and is in the list now gets what they need, in the conversation between the two.
    fn send_welcomes(&mut self, i: usize, me: &Pair, now: u64, random: Random) {
        let Some(w) = &mut self.contacts[i].crowd else { return };
        let Some(g) = w.group.as_ref().filter(|_| !w.away) else { return };
        let mut out = vec![];
        w.welcomes.retain(|n, m| {
            let there = g.state().member(m).and_then(|_| g.welcome(m, me, random));
            let Some(all) = there else { return true };
            let parts = all.len().div_ceil(WELCOME_PART) as u8;
            for (part, b) in (0..).zip(all.chunks(WELCOME_PART)) {
                out.push((*n, What::Welcome { group: *g.id(), part, parts, bytes: b.to_vec() }));
            }
            false
        });
        for (n, what) in out {
            if let Ok(k) = self.at(n) {
                self.push(k, what, now, random);
            }
        }
    }

    /// Says to each of our contacts in the group that it is us, so that nobody else learns whom we know.
    fn send_marks(&mut self, i: usize, me: &Pair, now: u64, random: Random) {
        let of = |c: &&Contact| c.standing() == Standing::Connected;
        let mut pairs: Vec<Key> = self.contacts.iter().filter(of).map(|c| c.pair).collect();
        pairs.sort();
        let sum = hash("pairs", &[&pairs.concat()])[..8].try_into().expect("8");
        let Some(w) = &mut self.contacts[i].crowd else { return };
        let Some(g) = w.group.as_ref().filter(|g| !w.away && g.is_member() && !g.copied && w.left.is_none()) else {
            return;
        };
        let due = w.marks_due.is_some_and(|d| d <= now) || (w.marked.0 != sum && w.marked.1 + MARKS_TIME < now);
        if !due || g.state().members.len() < 2 {
            return;
        }
        let mut all: Vec<[u8; 8]> = pairs.iter().take(MARKS).map(|p| mark_of(p, g.id(), &me.point)).collect();
        while all.len() < MARKS {
            let mut m = [0; 8];
            random(&mut m);
            all.push(m);
        }
        // In the order of their bytes, so the place of one says nothing.
        all.sort();
        (w.marked, w.marks_due) = ((sum, now), None);
        self.push(i, What::Marks(all), now, random);
    }

    // ---- what the group says ----------------------------------------------------------------------------

    /// Does what follows from what the group has read.
    fn did(&mut self, i: usize, now: u64, random: Random) {
        let Some(g) = self.contacts[i].crowd.as_mut().and_then(|w| w.group.as_mut()) else { return };
        for x in g.done() {
            match x {
                Do::Said { front, id, body, gone, may, twin } => self.said(i, front, id, body, gone, may, twin, now),
                Do::Undo { by, generation, from } => self.undo(i, &by, generation, from),
                Do::Got { who, upto } => {
                    self.knocks.heard(self.contacts[i].n, now);
                    self.got(i, &who, upto, now)
                }
                Do::Noted(c) => self.noted(i, &c, now, random),
                Do::Unnoted(c) => self.erase_change(i, &c),
                Do::Again { who, by } => self.again(i, who, by, now),
                Do::Missing { by, generation, from, .. } => self.gap(i, by, generation, from, now),
                Do::Asks { .. } => self.contacts[i].unread += 1,
            }
            self.touch(i);
        }
        let c = &mut self.contacts[i];
        let Some((w, g)) = c.crowd.as_ref().and_then(|w| Some((w, w.group.as_ref()?))) else { return };
        if c.copied != g.copied || (c.name != g.state().name && w.left.is_none()) {
            (c.copied, c.name) = (g.copied, g.state().name.clone());
            self.touch(i);
        }
    }

    /// Says that something of a member never came. On a new phone, what is missing before the first thing from them goes
    /// without saying.
    pub(crate) fn gap(&mut self, i: usize, by: Mid, generation: u32, from: u32, now: u64) {
        let heard = self.contacts[i].crowd.as_ref().and_then(|w| w.heard.as_ref());
        if heard.is_some_and(|h| !h.contains(&by)) {
            return;
        }
        let n = [generation.to_be_bytes(), from.to_be_bytes()].concat();
        let id = hash("group-gap", &[&by, &n])[..16].try_into().expect("16");
        self.line(i, id, Note::Gap, by, now);
    }

    /// A line that only this phone writes.
    fn line(&mut self, i: usize, id: Id, note: Note, by: Mid, now: u64) {
        let c = &self.contacts[i];
        if c.find.contains_key(&id) || c.crowd.as_ref().is_some_and(|w| w.erased.contains(&id)) {
            return;
        }
        let r = Record { id, no: 0, before: 0, clock: c.tick(now), at: now, what: What::Unknown(0) };
        let among = Some(Box::new(Among { by, ..Default::default() }));
        self.insert(i, Entry { body: Body::Note(note), among, ..Entry::new(&r, false, now) });
    }

    #[allow(clippy::too_many_arguments)]
    fn said(
        &mut self,
        i: usize,
        f: Front,
        mut id: Id,
        body: Option<Vec<u8>>,
        gone: bool,
        may: u8,
        twin: bool,
        now: u64,
    ) {
        let c = &mut self.contacts[i];
        let Some(w) = &mut c.crowd else { return };
        let Some((me, group)) = w.group.as_ref().map(|g| (g.me, *g.id())) else { return };
        let (by, generation, no) = (f.spot.by, f.spot.generation, f.spot.no);
        c.clock = c.clock.max(f.clock);
        if w.erased.contains(&id) || w.left.is_some() {
            // It can come once more under another number after it was deleted.
            if let Some(g) = w.group.as_mut().filter(|_| body.is_some() && w.left.is_none()) {
                g.forget(&f.spot, Some(&id));
            }
            return;
        }
        let mine = by == me;
        let mut among =
            Among { by, generation, no, admin: may & ADMIN != 0, twin, had: BTreeMap::new(), ..Default::default() };
        let Some(b) = body else {
            // It was there, and whoever had it can't say any more what it said. A new phone says already that it doesn't have what came before.
            if !c.find.contains_key(&id) && f.clock >> CLOCK_SECOND >= c.added {
                let r = Record { id, no: 0, before: 0, clock: f.clock, at: f.at.min(now), what: What::Unknown(0) };
                let e = Entry::new(&r, mine, now);
                let note = if gone { Note::Erased } else { Note::Missed };
                self.insert(i, Entry { body: Body::Note(note), among: Some(Box::new(among)), ..e });
                self.done_to(i, &id, now);
            }
            return;
        };
        if b == [0] {
            // It only fills a number that nobody has, or it's from before we came and not missing after all.
            if matches!(c.entry(&id), Some(Entry { body: Body::Note(Note::Missed), .. })) {
                self.lift(i, &id);
            }
            return;
        }
        if matches!(c.entry(&id), Some(Entry { body: Body::Note(_), .. })) {
            // It came after all.
            self.lift(i, &id);
        }
        let c = &mut self.contacts[i];
        let Some(w) = &mut c.crowd else { return };
        if let Some(heard) = &mut w.heard {
            heard.insert(by);
        }
        let mut r = Reader(&b);
        let what = What::read(&mut r).filter(|_| r.is_empty()).unwrap_or(What::Unknown(0));
        among.sum = sum_of(&b);
        let stamp = Stamp { clock: f.clock, generation, no };
        match &what {
            What::Marks(marks) => {
                let key = w.group.as_ref().and_then(|g| g.words.key_of(&by, generation));
                if let Some(key) = key.filter(|_| !mine) {
                    self.recognize(i, by, marks, &group, &key);
                }
                return;
            }
            What::ForOne { to, once, sealed } => {
                let plain = w.group.as_ref().filter(|_| *to == me && !mine).and_then(|g| g.open_for(once, sealed));
                let Some((kind, text)) = plain.as_deref().and_then(<[u8]>::split_first) else { return };
                let Ok(text) = std::str::from_utf8(text) else { return };
                let what = What::Offer { group: *kind == 1, letters: clean(text, false).chars().take(1000).collect() };
                let r = Record { id, no: 0, before: 0, clock: f.clock, at: f.at.min(now), what };
                if !c.find.contains_key(&id) {
                    c.unread += 1;
                    self.insert(i, Entry { among: Some(Box::new(among)), ..Entry::new(&r, false, now) });
                }
                return;
            }
            What::React { .. }
            | What::Edit { .. }
            | What::TakeBack { .. }
            | What::Remove { .. }
            | What::Vote { .. }
            | What::EndPoll { .. }
            | What::Pin { .. } => return self.effect(i, Later { id, by, stamp, may, what }, now),
            What::Text { .. } | What::File { .. } | What::Poll { .. } | What::Unknown(_) => {
                if may & may::WRITE == 0 {
                    return;
                }
            }
            // Nothing else belongs into a group.
            _ => return,
        }
        if let Some(e) = c.entry_mut(&id).filter(|e| !matches!(e.body, Body::Note(_))) {
            let a = e.among.get_or_insert_with(Default::default);
            if a.sum == [0; 8] || a.sum == among.sum {
                // Our own, which has a number now, or one that is told again.
                let new = (generation, no, among.sum, a.twin || twin);
                let numbered = mine && a.no == 0;
                if (a.generation, a.no, a.sum, a.twin) != new {
                    (a.generation, a.no, a.sum, a.twin) = new;
                    let gone = matches!(e.what(), Some(What::Taken));
                    self.keep(i, &id);
                    if gone {
                        self.forget(i, &id);
                    } else if numbered {
                        self.wants_group_knock(self.contacts[i].n, no.into(), &what, now);
                    }
                }
                return;
            }
            // Somebody used one number for two messages.
            a.twin = true;
            self.keep(i, &id);
            (id, among.twin) = (hash("same-id", &[&id, &among.sum])[..16].try_into().expect("16"), true);
            if self.contacts[i].find.contains_key(&id) {
                return;
            }
        }
        if twin {
            // The one that was here first says so too.
            let other = |e: &&Entry| {
                e.among.as_ref().is_some_and(|a| (a.by, a.generation, a.no) == (by, generation, no) && !a.twin)
            };
            let first = self.contacts[i].log.values().filter(other).map(|e| e.id).collect::<Vec<_>>();
            for id in first {
                let a = self.contacts[i].entry_mut(&id).and_then(|e| e.among.as_mut());
                a.expect("just seen").twin = true;
                self.keep(i, &id);
            }
        }
        // The line that it was missing goes away.
        self.lift(i, &id);
        let r = Record { id, no: 0, before: 0, clock: f.clock, at: f.at.min(now), what };
        let calls = !mine && self.calls(i, &r.what, &me, may);
        let file = if let What::File { file, .. } = &r.what { Some(file.clone()) } else { None };
        self.insert(i, Entry { among: Some(Box::new(among)), ..Entry::new(&r, mine, now) });
        self.use_spare(file);
        let c = &mut self.contacts[i];
        let Some(w) = &mut c.crowd else { return };
        if !mine && !w.hidden.contains(&by) {
            c.unread += 1;
            w.called += u32::from(calls);
        }
        let n = c.n;
        if !mine {
            self.knocks.heard(n, now);
        }
        self.knocks.came(n);
        self.done_to(i, &id, now);
    }

    /// Does what was done to a message before that was here.
    fn done_to(&mut self, i: usize, id: &Id, now: u64) {
        let Some(w) = &mut self.contacts[i].crowd else { return };
        let (ready, wait) = std::mem::take(&mut w.waits).into_iter().partition(|l| about(&l.what) == Some(id));
        w.waits = wait;
        let ready: VecDeque<Later> = ready;
        ready.into_iter().for_each(|l| self.effect(i, l, now));
    }

    /// Whether a message names us or answers one of ours.
    fn calls(&self, i: usize, what: &What, me: &Mid, may: u8) -> bool {
        let (What::Text { text, reply, .. } | What::File { text, reply, .. }) = what else { return false };
        let named = |m: Option<Mid>| m == Some(*me) || (m == Some(EVERYONE) && may & ADMIN != 0);
        reply.is_some_and(|r| self.contacts[i].entry(&r).is_some_and(|e| e.mine))
            || pieces(text).into_iter().any(|(_, m)| named(m))
    }

    fn recognize(&mut self, i: usize, by: Mid, marks: &[[u8; 8]], group: &Cid, key: &Point) {
        let known =
            |c: &&Contact| c.crowd.is_none() && c.pair != [0; 32] && marks.contains(&mark_of(&c.pair, group, key));
        let n = self.contacts.iter().find(known).map(|c| c.n);
        let Some(w) = &mut self.contacts[i].crowd else { return };
        // What somebody wrote before they left can come after they are back as somebody else.
        let there = w.group.as_ref().is_some_and(|g| g.state().member(&by).is_some());
        if let Some(n) = n.filter(|_| there) {
            w.known.retain(|m, k| *k != n || *m == by);
            w.known.insert(by, n);
        }
        self.version += 1;
    }

    /// Does something to a message, or keeps it until that is here.
    fn effect(&mut self, i: usize, l: Later, now: u64) {
        let Some(to) = about(&l.what).copied() else { return };
        let c = &mut self.contacts[i];
        let Some(w) = &mut c.crowd else { return };
        let me = w.group.as_ref().map(|g| g.me).unwrap_or_default();
        if let What::Pin { on, .. } = l.what {
            if l.may & may::PIN != 0 {
                w.pins.entry(to).or_default().put(l.by, l.stamp, on);
                if w.pins.len() > PINS_MOST {
                    let old = w.pins.iter().min_by_key(|p| p.1.last().map(|a| a.1)).map(|p| *p.0);
                    old.map(|id| w.pins.remove(&id));
                }
            }
            return;
        }
        // One whose text isn't here can still be deleted, and nothing else.
        let deletes = matches!(l.what, What::TakeBack { .. } | What::Remove { .. });
        let empty = matches!(c.entry(&to), Some(Entry { body: Body::Note(_), .. }));
        if !c.find.contains_key(&to) || (empty && !deletes) {
            let w = c.crowd.as_mut().expect("just seen");
            if !w.erased.contains(&to) && !w.waits.contains(&l) {
                w.waits.push_back(l);
                if w.waits.len() > WAITS_MOST {
                    w.waits.pop_front();
                }
            }
            return;
        }
        let e = c.entry_mut(&to).expect("just seen");
        let clock = e.clock;
        let Some(a) = &mut e.among else { return };
        let writer = a.by == l.by;
        let taken = matches!(e.body, Body::Said(What::Taken));
        match l.what {
            What::React { mark, .. } if !taken => {
                a.marks.put(l.by, l.stamp, mark.chars().take(8).collect());
                if l.by == me {
                    e.marks[0] = a.marks.before(u64::MAX).get(&me).map_or(String::new(), |m| m.to_string());
                }
            }
            What::Vote { poll, mut picks, .. } if !taken => {
                let Body::Said(p @ What::Poll { answers, several, .. }) = &e.body else { return };
                picks.sort();
                picks.dedup();
                let good = picks.iter().all(|p| usize::from(*p) < answers.len()) && (*several || picks.len() < 2);
                if good && poll_hash(p) == poll {
                    a.votes.put(l.by, l.stamp, picks);
                }
            }
            What::EndPoll { .. } if writer || l.may & ADMIN != 0 => {
                a.ends.put(l.by, l.stamp, ());
            }
            What::Edit { .. } if taken && writer && l.stamp.no > 0 => {
                let spot = Spot { by: l.by, generation: l.stamp.generation, no: l.stamp.no };
                if let Some(g) = c.crowd.as_mut().and_then(|w| w.group.as_mut()) {
                    g.forget(&spot, Some(&l.id));
                }
                return;
            }
            What::Edit { text, .. } if writer && !taken => {
                if let Some(x) = a.edits.iter_mut().find(|x| x.0 == l.id) {
                    (x.1, x.2, x.3) = (l.stamp.generation, l.stamp.no, l.stamp.clock);
                    in_order(e);
                } else if e.edits.len() < EDITS_MOST && in_time(e, l.stamp.clock, CHANGE_TIME) && e.takes(&text) {
                    // Everybody takes the same ones, so one that changes nothing counts too.
                    e.edits.push((l.stamp.clock >> CLOCK_SECOND, text));
                    let a = e.among.as_mut().expect("just seen");
                    a.edits.push((l.id, l.stamp.generation, l.stamp.no, l.stamp.clock));
                    in_order(e);
                }
            }
            What::TakeBack { .. } | What::Remove { .. } => {
                let theirs = matches!(l.what, What::TakeBack { .. });
                let good = if theirs {
                    writer && l.stamp.clock.saturating_sub(clock) <= TAKE_TIME << CLOCK_SECOND
                } else {
                    l.may & ADMIN != 0
                };
                if !good {
                    return;
                }
                if !theirs && !writer {
                    a.removed.get_or_insert(l.by);
                }
                (a.marks, a.votes) = Default::default();
                // This forgets the edits too, so they have to be there still.
                self.empty(i, &to);
                if let Some(a) = self.contacts[i].entry_mut(&to).and_then(|e| e.among.as_mut()) {
                    a.edits.clear();
                }
                self.keep(i, &to);
                return;
            }
            _ => return,
        }
        self.version += 1;
        self.keep(i, &to);
        let _ = now;
    }

    /// Somebody's old phone wrote this after they had a new one, or somebody after they were removed.
    fn undo(&mut self, i: usize, by: &Mid, generation: u32, from: u32) {
        let c = &mut self.contacts[i];
        let theirs = |g: u32, no: u32| g == generation && no >= from;
        let me = c.crowd.as_ref().and_then(|w| w.group.as_ref()).map(|g| g.me).unwrap_or_default();
        let whole = |a: &Among| a.by == *by && theirs(a.generation, a.no);
        let gone: Vec<Id> = c.log.values().filter(|e| e.among.as_deref().is_some_and(whole)).map(|e| e.id).collect();
        let mut changed = vec![];
        for e in c.log.values_mut() {
            let Some(a) = &mut e.among else { continue };
            let mut other = a.marks.undo(by, theirs) | a.votes.undo(by, theirs) | a.ends.undo(by, theirs);
            if other && *by == me {
                e.marks[0] = a.marks.before(u64::MAX).get(&me).map_or(String::new(), |m| m.to_string());
            }
            if a.by == *by && a.edits.len() == e.edits.len() && a.edits.iter().any(|x| theirs(x.1, x.2)) {
                let both = a.edits.drain(..).zip(e.edits.drain(..)).filter(|(x, _)| !theirs(x.1, x.2));
                (a.edits, e.edits) = both.collect::<Vec<_>>().into_iter().unzip();
                other = true;
            }
            if other {
                changed.push(e.id);
            }
        }
        if let Some(w) = &mut c.crowd {
            w.waits.retain(|l| l.by != *by || !theirs(l.stamp.generation, l.stamp.no));
            w.pins.values_mut().for_each(|p| _ = p.undo(by, theirs));
            w.pins.retain(|_, p| !p.0.is_empty());
        }
        changed.iter().for_each(|id| self.keep(i, id));
        for id in gone {
            if let Some(e) = self.lift(i, &id) {
                self.drop_file(&e);
                self.wait_again(i, e);
            }
        }
    }

    /// A message is taken back, and most often it comes again at once, only with other rights. What was done to it and still counts
    /// isn't said again, so it waits for the message.
    fn wait_again(&mut self, i: usize, e: Entry) {
        let (Some(a), Some(w)) = (&e.among, &mut self.contacts[i].crowd) else { return };
        let poll = if let Body::Said(p @ What::Poll { .. }) = &e.body { poll_hash(p) } else { [0; 8] };
        let to = e.id;
        let marks = a.marks.0.iter().map(|(m, s, x)| (*m, *s, What::React { to, mark: x.clone() }));
        let votes = a.votes.0.iter().map(|(m, s, x)| (*m, *s, What::Vote { to, poll, picks: x.clone() }));
        let ends = a.ends.0.iter().map(|(m, s, ())| (*m, *s, What::EndPoll { to }));
        for (m, stamp, what) in marks.chain(votes).chain(ends) {
            // It counted already, so whoever did it was allowed to.
            let l = Later { id: [0; 16], by: m, stamp, may: may::ALL | ADMIN, what };
            if !w.waits.contains(&l) {
                w.waits.push_back(l);
            }
        }
    }

    /// Somebody has everything of ours up to a number.
    fn got(&mut self, i: usize, who: &Mid, upto: u32, now: u64) {
        let c = &mut self.contacts[i];
        let Some(generation) = c.crowd.as_ref().and_then(|w| Some(w.group.as_ref()?.generation)) else { return };
        let mut new = vec![];
        for e in c.log.values_mut().filter(|e| e.mine) {
            let Some(a) = &mut e.among else { continue };
            if a.generation == generation && (1..=upto).contains(&a.no) && !a.had.contains_key(who) {
                a.had.insert(*who, now);
                new.push(e.id);
            }
        }
        new.iter().for_each(|id| self.keep(i, id));
    }

    // ---- changes of the group ---------------------------------------------------------------------------

    fn noted(&mut self, i: usize, id: &Cid, now: u64, random: Random) {
        let c = &mut self.contacts[i];
        let Some(w) = &mut c.crowd else { return };
        let Some(g) = &w.group else { return };
        for m in &g.state().members {
            w.names.insert(m.id, m.name.clone());
        }
        for e in &g.state().ended {
            w.names.entry(e.id).or_insert_with(|| e.name.clone());
        }
        let Some((word, about)) = g.words.word(id).cloned().zip(g.words.about(id)) else { return };
        let (me, by) = (g.me, word.by);
        let (kind, who, text) = match &word.kind {
            Kind::Start { name, .. } => (0, by, name.clone()),
            Kind::Add { card, .. } => (1, about, card.as_ref().map(|c| c.name.clone()).unwrap_or_default()),
            Kind::Out { .. } => (2, about, String::new()),
            Kind::Admin { .. } => (3, about, String::new()),
            Kind::Take { .. } => (4, about, String::new()),
            Kind::Leave { .. } => (5, by, String::new()),
            Kind::Phone { .. } => (6, by, String::new()),
            Kind::Name(n) => (7, by, n.clone()),
            Kind::About(n) => (8, by, n.clone()),
            Kind::Picture { .. } => (9, by, String::new()),
            Kind::Gone(n) => (10, by, n.to_string()),
            Kind::May(n) => (11, by, n.to_string()),
            Kind::Link(l) => (if l.is_some() { 12 } else { 13 }, by, String::new()),
            // Members may add people, or not any more.
            Kind::Open => (14, by, String::new()),
            Kind::Shut { .. } => (15, by, String::new()),
            Kind::Keep { .. } => return,
        };
        if kind == 1 {
            w.names.insert(who, text.clone());
            if who != me && by != me {
                w.fresh.insert(who);
            }
        }
        if kind == 1 || kind == 6 {
            // Whoever is new hasn't heard yet which of their contacts we are.
            let due = (w.marked.1 + MARKS_TIME).max(now + below(600, random));
            w.marks_due = Some(w.marks_due.map_or(due, |d| d.min(due)));
        }
        if matches!(kind, 2 | 5) {
            w.fresh.remove(&who);
        }
        if w.left.is_some() {
            return;
        }
        let (id, clock) = (change_id(id), word.clock);
        if !c.find.contains_key(&id) {
            // Whoever was in it and is out isn't invited any more, also if somebody else brought them in.
            if let Some(k) = w.known.get(&who).filter(|_| matches!(kind, 2 | 5)) {
                if w.asked.get(k).is_some_and(|m| m.is_none_or(|m| m == who)) {
                    w.asked.remove(k);
                }
            }
            let what = What::Changed { by, kind, who, text };
            let r = Record { id, no: 0, before: 0, clock, at: (clock >> CLOCK_SECOND).min(now), what };
            let among = Some(Box::new(Among { by, ..Default::default() }));
            self.insert(i, Entry { among, ..Entry::new(&r, false, now) });
        }
    }

    /// Somebody was removed, and is a member after all, because of something said above that. An admin hears it and can remove them again.
    fn again(&mut self, i: usize, who: Mid, by: Mid, now: u64) {
        let c = &mut self.contacts[i];
        if c.crowd.as_ref().is_none_or(|w| w.left.is_some()) {
            return;
        }
        let clock = c.tick(now);
        let id = hash("group-again", &[&who, &clock.to_be_bytes()])[..16].try_into().expect("16");
        let what = What::Changed { by, kind: 16, who, text: String::new() };
        let r = Record { id, no: 0, before: 0, clock, at: now, what };
        c.unread += 1;
        let among = Some(Box::new(Among { by, ..Default::default() }));
        self.insert(i, Entry { among, ..Entry::new(&r, false, now) });
    }

    fn erase_change(&mut self, i: usize, id: &Cid) {
        self.lift(i, &change_id(id));
    }

    // ---- what the person does ---------------------------------------------------------------------------

    fn new_group(&mut self, title: &str, w: Crowd, context: String, now: u64, random: Random) -> usize {
        let n = loop {
            let n = FIRST + below((LAST - FIRST).into(), random) as u32;
            if self.contact(n).is_none() {
                break n;
            }
        };
        let mut c = Contact::new(n, title, context, false, now);
        c.added = now;
        c.crowd = Some(Box::new(w));
        self.contacts.push(c);
        let i = self.contacts.len() - 1;
        self.touch(i);
        i
    }

    /// Our two owner keys for a group, as they are on our card.
    fn owned(&self, context: &str) -> Result<Owned, Problem> {
        let w = &self.me.watches[0];
        Ok((w.owner(context).ok_or("The key for this group can’t be made.")?, owner_hash(w, context)))
    }

    fn room_for_group(&self, random: Random) -> Result<String, Problem> {
        if self.contacts.iter().filter(|c| c.crowd.is_some()).count() >= GROUPS_MOST {
            return Err("You can be in up to 50 groups.");
        }
        let mut b = [0; 8];
        random(&mut b);
        let end: String =
            b.iter().map(|x| char::from(b"abcdefghjkmnpqrstuvwxyz023456789"[usize::from(x & 31)])).collect();
        Ok(format!("chat/group/{end}"))
    }

    /// Begins a group. `name` is what we go by in it.
    pub fn start_group(&mut self, title: &str, name: &str, now: u64, random: Random) -> Result<u32, Problem> {
        let (title, name) = (short(title).ok_or("Enter a group name.")?, short(name).ok_or("Enter your name.")?);
        let context = self.room_for_group(random)?;
        let owner = self.owned(&context)?;
        let me = self.me.branch.at(&context);
        let g = Group::start(&context, owner, &name, &title, &me, now, random);
        let i = self.new_group(&title, Crowd { group: Some(g), ..Default::default() }, context, now, random);
        if let Some(g) = self.contacts[i].crowd.as_mut().and_then(|w| w.group.as_mut()) {
            if self.caught {
                g.look(None);
            }
        }
        self.did(i, now, random);
        Ok(self.contacts[i].n)
    }

    /// Asks a contact whether they want to be in it.
    pub fn invite_into(&mut self, n: u32, who: u32, now: u64, random: Random) -> Result<Id, Problem> {
        let (i, g) = self.group_at(n)?;
        if !g.state().may(&g.me, may::ADD) {
            return Err("Only admins can add people to this group.");
        }
        if g.state().members.len() >= crate::group::list::MEMBERS_MOST {
            return Err("A group can have up to 50 people.");
        }
        let (group, title) = (*g.id(), g.state().name.clone());
        let people = g.state().members.iter().map(|m| m.name.clone()).collect();
        let k = self.at(who)?;
        if self.contacts[k].standing() != Standing::Connected {
            return Err("Add them to your contacts first.");
        }
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        let there = w.group.as_ref().expect("just seen").state();
        if w.known.iter().any(|(m, k)| *k == who && there.member(m).is_some()) {
            return Err("They’re already in this group.");
        }
        w.asked.insert(who, None);
        self.touch(i);
        let r = self.push(k, What::Invite { group, title, people }, now, random);
        self.insert(k, Entry::new(&r, true, now));
        Ok(r.id)
    }

    /// Those whom we invited and who aren't in it: not now, and not as whom they said yes. Only this phone knows it.
    pub fn waiting(&self, n: u32) -> Vec<u32> {
        let Some(w) = self.crowd(n).filter(|w| w.left.is_none()) else { return vec![] };
        let Some(s) = w.group().filter(|g| g.is_member()).map(Group::state) else { return vec![] };
        let there = |m: &Mid| s.member(m).is_some();
        let came = |m: Mid| there(&m) || s.ended.iter().any(|e| e.id == m);
        let brought = |k: u32| w.known.iter().any(|(m, x)| *x == k && there(m));
        w.asked.iter().filter(|(k, m)| !m.is_some_and(came) && !brought(**k)).map(|a| *a.0).collect()
    }

    /// Forgets that they were asked, so that a yes that comes later doesn't count, and takes the invitation back.
    pub fn cancel_invite(&mut self, n: u32, who: u32, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.here(n)?;
        let w = self.contacts[i].crowd.as_mut().ok_or("This isn’t a group.")?;
        let came = w.asked.remove(&who).flatten();
        w.welcomes.remove(&who);
        let Some(g) = w.group.as_mut() else { return Ok(()) };
        // Their yes may be here already, and not said to the others yet.
        g.unwish(|a| matches!(a, Act::Add(c) if Some(c.id()) == came));
        let group = *g.id();
        self.touch(i);
        let Ok(k) = self.at(who) else { return Ok(()) };
        let ours = |e: &&Entry| e.mine && matches!(e.what(), Some(What::Invite { group: g, .. }) if *g == group);
        let all: Vec<Id> = self.contacts[k].log.values().filter(ours).map(|e| e.id).collect();
        for id in all {
            self.empty(k, &id);
            let r = self.push(k, What::TakeBack { to: id }, now, random);
            self.insert_change(k, &id, &r, now);
        }
        Ok(())
    }

    /// Says yes to an invitation. `name` is what the others see.
    pub fn accept_into(&mut self, from: u32, id: &Id, name: &str, now: u64, random: Random) -> Result<u32, Problem> {
        let k = self.at(from)?;
        let e = self.contacts[k].entry(id).filter(|e| !e.mine).ok_or("This invitation no longer exists.")?;
        let Some(What::Invite { group, title, .. }) = e.what().cloned() else {
            return Err("This isn’t an invitation.");
        };
        let (name, at) = (short(name).ok_or("Enter your name.")?, e.at);
        // They asked again, because our first yes didn't bring us in. It goes out once more.
        for c in &mut self.contacts {
            let Some(j) = c.crowd.as_mut().and_then(|w| w.joining.as_mut()) else { continue };
            if j.group == group && j.from == from && j.asked < at {
                j.asked = 0;
                return Ok(c.n);
            }
        }
        let here = |c: &Contact| {
            let Some(w) = &c.crowd else { return false };
            let waits = w.joining.as_ref().is_some_and(|j| j.group == group);
            waits || (w.group.as_ref().is_some_and(|g| *g.id() == group) && c.standing() != Standing::Out)
        };
        // If the one we said yes to doesn't answer, somebody else can still let us in.
        let other = |c: &Contact| {
            let j = c.crowd.as_ref().and_then(|w| w.joining.as_ref());
            j.is_some_and(|j| j.group == group && j.from != from)
        };
        if let Some(n) = self.contacts.iter().find(|c| other(c)).map(|c| c.n) {
            self.leave(n, None, now, random)?;
        }
        let k = self.at(from)?;
        if self.contacts.iter().any(here) {
            return Err("You’ve already joined this group or asked to.");
        }
        let context = self.room_for_group(random)?;
        let owner = self.owned(&context)?;
        let (me, pair) = (self.me.branch.at(&context), Pair::new(random));
        let card = Card::new(&group, owner, &me, &context, &name, pair.point, random);
        let joining = Joining { from, group, card: card.clone(), secret: pair.secret(), asked: now, got: (0, vec![]) };
        let i = self.new_group(&title, Crowd { joining: Some(joining), ..Default::default() }, context, now, random);
        self.push(k, What::Card { group, card: Box::new(card) }, now, random);
        Ok(self.contacts[i].n)
    }

    /// Somebody whom we invited says yes.
    pub(crate) fn took_card(&mut self, from: usize, group: &Cid, card: &Card, now: u64) {
        let n = self.contacts[from].n;
        let here = |c: &Contact| c.crowd.as_ref().is_some_and(|w| w.group().is_some_and(|g| g.id() == group));
        let Some(i) = self.contacts.iter().position(here).filter(|_| card.holds(group)) else { return };
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        let who = card.id();
        // Somebody who is in the list with this key and hasn't got the welcome. This phone may be a new one that doesn't know that it asked.
        let there = |g: &Group| g.state().member(&who).is_some_and(|m| m.key == card.key);
        if !w.group.as_ref().is_some_and(there) {
            // One invitation is for one person, and only as long as we asked them. If they are in the list already as somebody else, their
            // notes are from before they said yes, and nobody has the keys of that one any more. So this one takes its place.
            let s = w.group.as_ref().expect("just seen").state();
            let before = |m: &Mid| *m != who && s.member(m).is_some();
            let mut old: BTreeSet<Mid> = w.known.iter().filter(|(m, k)| **k == n && before(m)).map(|k| *k.0).collect();
            let Some(asked) = w.asked.get_mut(&n) else { return };
            old.extend(asked.filter(before));
            if asked.is_some_and(|a| a != who && old.is_empty()) || s.ended.iter().any(|e| e.id == who) {
                return;
            }
            *asked = Some(who);
            let g = w.group.as_mut().expect("just seen");
            old.into_iter().for_each(|who| g.wish(Act::Remove(who), now));
        }
        w.welcomes.insert(n, who);
        w.known.insert(who, n);
        let g = w.group.as_mut().expect("just seen");
        let on_its_way = g.wishes.iter().any(|w| matches!(&w.act, Act::Add(c) if c == card));
        if g.state().member(&who).is_none() && !on_its_way {
            g.wish(Act::Add(card.clone()), now);
        }
        self.touch(i);
    }

    pub(crate) fn took_welcome(
        &mut self,
        from: usize,
        group: &Cid,
        (part, parts): (u8, u8),
        bytes: &[u8],
        now: u64,
        random: Random,
    ) {
        let n = self.contacts[from].n;
        let here = |c: &Contact| {
            c.crowd.as_ref().and_then(|w| w.joining.as_ref()).is_some_and(|j| j.from == n && j.group == *group)
        };
        let Some(i) = self.contacts.iter().position(here) else { return };
        self.touch(i);
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        let j = w.joining.as_mut().expect("just seen");
        if part == 0 {
            j.got = (0, vec![]);
        }
        // They come in order. One that doesn't fit is from another welcome that began before we asked again.
        if part != j.got.0 {
            return;
        }
        j.got.0 += 1;
        j.got.1.extend(bytes);
        if j.got.0 < parts {
            return;
        }
        let (_, all) = std::mem::take(&mut j.got);
        let (Some(pair), me) = (Pair::from(&j.secret), j.card.id()) else { return };
        let g = Group::join(&self.contacts[i].context, me, pair, &all, now, random);
        let Some(g) = g.filter(|g| g.id() == group) else { return };
        let by = g.state().member(&me).map(|m| m.by);
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        w.put(Some(g));
        (w.joining, w.marks_due) = (None, Some(now));
        // The one who let us in is the one whom we said yes to.
        by.filter(|b| *b != me).map(|b| w.known.insert(b, n));
        self.did(i, now, random);
        self.touch(i);
    }

    /// Changes something about the group. It goes out as soon as it can.
    pub fn change_group(&mut self, n: u32, act: Act, now: u64) -> Result<(), Problem> {
        let (i, g) = self.group_at(n)?;
        if act == Act::Leave || !g.could_do(&act) {
            return Err("You can’t do this in this group.");
        }
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        if let Act::Link(l) = &act {
            w.linked = l.map(|_| now);
        }
        w.group.as_mut().expect("just seen").wish(act, now);
        self.touch(i);
        Ok(())
    }

    pub fn open_link(&mut self, n: u32, now: u64, random: Random) -> Result<(), Problem> {
        let mut secret = [0; 32];
        random(&mut secret);
        self.change_group(n, Act::Link(Some(secret)), now)
    }

    pub fn link(&self, n: u32) -> Option<Link> {
        let g = self.crowd(n)?.group()?;
        let (group, secret) = g.link()?;
        Some(Link { group, secret, title: g.state().name.clone() })
    }

    /// Asks to be let into a group whose link we have.
    pub fn ask_into(&mut self, link: &str, name: &str, now: u64, random: Random) -> Result<u32, Problem> {
        let l = Link::read(link).ok_or("This link is incomplete or has a mistake in it.")?;
        let name = short(name).ok_or("Enter your name.")?;
        let here = |c: &Contact| {
            let Some(w) = &c.crowd else { return false };
            let asks = w.caller.as_ref().is_some_and(|c| c.0.group == l.group);
            asks || (w.group.as_ref().is_some_and(|g| *g.id() == l.group) && c.standing() != Standing::Out)
        };
        if self.contacts.iter().any(here) {
            return Err("You’ve already joined this group or asked to.");
        }
        let context = self.room_for_group(random)?;
        let owner = self.owned(&context)?;
        let (me, pair) = (self.me.branch.at(&context), Pair::new(random));
        let card = Card::new(&l.group, owner, &me, &context, &name, pair.point, random);
        let caller = Caller::new(l.group, link_door(&l.group, &l.secret), Who::Ask(card), random);
        let title = if l.title.is_empty() { "A group" } else { &l.title };
        let w = Crowd { caller: Some((caller, pair.secret())), ..Default::default() };
        let i = self.new_group(title, w, context, now, random);
        Ok(self.contacts[i].n)
    }

    /// Lets somebody in who asked with the link, or not. They hear nothing of a no.
    pub fn let_in(&mut self, n: u32, once: &Point, yes: bool, now: u64) -> Result<(), Problem> {
        let i = self.group_at(n)?.0;
        self.contacts[i].crowd.as_mut().and_then(|w| w.group.as_mut()).expect("just seen").let_in(once, yes, now);
        self.touch(i);
        Ok(())
    }

    /// Whether we should be asked who follows us before we leave. Nobody is above us then, and if there is no other admin, nobody can be
    /// added to the group any more.
    pub fn asks_who_follows(&self, n: u32) -> bool {
        self.crowd(n).and_then(Crowd::group).is_some_and(|g| g.is_top() && g.state().members.len() > 1)
    }

    /// Leaves, and erases the conversation and the keys. What is left are a few sealed blocks that say so, until the host has them. `next`
    /// becomes an admin before that. Without a connection the keys are kept out of sight until there is one.
    pub fn leave(&mut self, n: u32, next: Option<&Mid>, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.here(n)?;
        let w = self.contacts[i].crowd.as_ref().ok_or("This isn’t a group.")?;
        if w.alone() || !w.group.as_ref().is_some_and(Group::is_member) {
            if let Some(w) = &mut self.contacts[i].crowd {
                w.put(None);
            }
            return self.remove(n);
        }
        let ids: Vec<Id> = self.contacts[i].log.values().map(|e| e.id).collect();
        for id in ids {
            if let Some(e) = self.lift(i, &id) {
                self.drop_file(&e);
            }
        }
        let w = self.contacts[i].crowd.as_mut().expect("just seen");
        (w.left, w.next, w.caller) = (Some(now), next.copied(), w.caller.take().filter(|_| w.away));
        self.touch(i);
        if self.just_read(now) {
            self.goodbyes(now, random);
        }
        Ok(())
    }

    pub fn poll(
        &mut self,
        n: u32,
        question: &str,
        answers: &[String],
        several: bool,
        now: u64,
        random: Random,
    ) -> Result<Id, Problem> {
        let i = self.group_at(n)?.0;
        self.may_say(i, may::WRITE)?;
        let question = clean(question.trim(), false);
        let answers: Vec<String> = answers.iter().map(|a| clean(a.trim(), false)).filter(|a| !a.is_empty()).collect();
        if question.is_empty() || !ANSWERS.contains(&answers.len()) {
            return Err("A poll needs a question and 2 to 12 answers.");
        }
        if question.len() > QUESTION_MOST || answers.iter().any(|a| a.len() > ANSWER_MOST) {
            return Err("That’s too long for a poll.");
        }
        let r = self.push(i, What::Poll { question, answers, several }, now, random);
        self.insert_own(i, &r, now);
        Ok(r.id)
    }

    /// Chooses answers, or none to take a vote back.
    pub fn vote(&mut self, n: u32, id: &Id, picks: &[u8], now: u64, random: Random) -> Result<(), Problem> {
        let i = self.group_at(n)?.0;
        let e = self.contacts[i].entry(id).ok_or("This poll no longer exists.")?;
        let Some(p @ What::Poll { answers, several, .. }) = e.what() else { return Err("This isn’t a poll.") };
        if e.among.as_ref().is_some_and(|a| a.ended().is_some()) {
            return Err("This poll is over.");
        }
        if picks.iter().any(|p| usize::from(*p) >= answers.len()) || (!several && picks.len() > 1) {
            return Err("This isn’t one of the answers.");
        }
        let what = What::Vote { to: *id, poll: poll_hash(p), picks: picks.to_vec() };
        self.act(i, what, now, random);
        Ok(())
    }

    pub fn end_poll(&mut self, n: u32, id: &Id, now: u64, random: Random) -> Result<(), Problem> {
        let (i, g) = self.group_at(n)?;
        let admin = g.state().is_admin(&g.me);
        let e = self.contacts[i].entry(id).filter(|e| matches!(e.what(), Some(What::Poll { .. })));
        if !e.ok_or("This poll no longer exists.")?.mine && !admin {
            return Err("Only an admin or the one who started it can end a poll.");
        }
        self.act(i, What::EndPoll { to: *id }, now, random);
        Ok(())
    }

    /// Puts a message on top for everybody, or takes it from there.
    pub fn pin_message(&mut self, n: u32, id: &Id, on: bool, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.group_at(n)?.0;
        self.may_say(i, may::PIN)?;
        self.contacts[i].entry(id).ok_or("This message no longer exists.")?;
        self.act(i, What::Pin { to: *id, on }, now, random);
        Ok(())
    }

    /// Deletes for everybody what somebody else wrote.
    pub fn remove_message(&mut self, n: u32, id: &Id, now: u64, random: Random) -> Result<(), Problem> {
        let (i, g) = self.group_at(n)?;
        if !g.state().is_admin(&g.me) {
            return Err("Only admins can delete other people’s messages.");
        }
        self.contacts[i].entry(id).ok_or("This message no longer exists.")?;
        self.act(i, What::Remove { to: *id }, now, random);
        Ok(())
    }

    fn act(&mut self, i: usize, what: What, now: u64, random: Random) {
        let r = self.push(i, what, now, random);
        self.did_own(i, &r, now);
    }

    /// Invites a member to be a contact, through the group and so that only they can open it.
    pub fn ask_member(&mut self, n: u32, m: &Mid, now: u64, random: Random) -> Result<u32, Problem> {
        let (i, g) = self.group_at(n)?;
        if *m == g.me || g.state().member(m).is_none() {
            return Err("This person isn’t in the group.");
        }
        let (name, known) = self.name_of(n, m);
        if known.is_some() {
            return Err("They’re already in your contacts.");
        }
        let k = self.invite(&name, now, random)?;
        let letters = self.letters(k).expect("a new one");
        self.tell_one(i, m, 0, &letters, now, random).ok_or("They can’t be reached right now. Try again later.")?;
        Ok(k)
    }

    fn tell_one(&mut self, i: usize, m: &Mid, kind: u8, text: &str, now: u64, random: Random) -> Option<()> {
        let g = self.contacts[i].crowd.as_ref()?.group()?;
        let (once, sealed) = g.seal_for(m, &[&[kind][..], text.as_bytes()].concat(), random)?;
        self.push(i, What::ForOne { to: *m, once, sealed }, now, random);
        Some(())
    }

    /// A new group with a link that goes to everybody, or to everybody but one. Each of them has to ask, and we let them in.
    pub fn start_again(&mut self, n: u32, without: Option<&Mid>, now: u64, random: Random) -> Result<u32, Problem> {
        let (_, g) = self.group_at(n)?;
        let (title, me) = (g.state().name.clone(), g.me);
        let name = g.state().member(&me).map(|m| m.name.clone()).unwrap_or_default();
        let to: Vec<Mid> = g.state().members.iter().map(|m| m.id).filter(|m| *m != me && Some(m) != without).collect();
        let new = self.start_group(&title, &name, now, random)?;
        self.open_link(new, now, random)?;
        let k = self.here(new)?;
        let pair = self.pair(k);
        if let Some(g) = self.contacts[k].crowd.as_mut().and_then(|w| w.group.as_mut()) {
            g.time(&pair, now, random);
        }
        self.did(k, now, random);
        let letters = self.link(new).ok_or("The link isn’t ready yet. Try again in a minute.")?.letters();
        let i = self.here(n)?;
        for m in to {
            self.tell_one(i, &m, 1, &letters, now, random);
        }
        Ok(new)
    }

    /// What this phone notes about a group and tells nobody.
    pub fn note_group(&mut self, n: u32, f: impl FnOnce(&mut Crowd)) -> Result<(), Problem> {
        let i = self.here(n)?;
        f(self.contacts[i].crowd.as_mut().ok_or("This isn’t a group.")?);
        self.touch(i);
        Ok(())
    }

    // ---- the way back -----------------------------------------------------------------------------------

    /// What the second page of the book has about each group.
    pub(crate) fn ways(&self) -> Vec<Way> {
        self.contacts.iter().filter_map(|c| self.way_of(c)).collect()
    }

    pub(crate) fn way_of(&self, c: &Contact) -> Option<Way> {
        let w = c.crowd.as_ref().filter(|w| w.left.is_none() && !w.out)?;
        let way = match &w.group {
            Some(g) => g.is_member().then(|| g.way_back())??,
            None => w.back?,
        };
        Some(Way { title: c.name.clone(), context: c.context.clone(), way })
    }

    /// Whether this is the line that we added somebody, and there is something from before that they don't see.
    pub fn added_late(&self, n: u32, e: &Entry) -> bool {
        let Some(c) = self.contact(n) else { return false };
        let me = c.crowd.as_ref().and_then(|w| w.group.as_ref()).map(|g| g.me);
        let added = matches!(e.what(), Some(What::Changed { by, kind: 1, .. }) if Some(*by) == me);
        let said = |x: &Entry| matches!(x.what(), Some(What::Text { .. } | What::File { .. } | What::Poll { .. }));
        added && c.log.range(..(e.clock, e.id)).any(|(_, x)| said(x))
    }

    pub(crate) fn restore_group(&mut self, k: Way, now: u64, random: Random) {
        let w = Crowd { back: Some(k.way), heard: Some(BTreeSet::new()), ..Default::default() };
        let i = self.new_group(&k.title, w, k.context, now, random);
        self.contacts[i].needs_device = true;
        self.contacts[i].clock = now << CLOCK_SECOND;
        let id = hash("restored", &[&k.way.0])[..16].try_into().expect("16");
        self.line(i, id, Note::Restored, Mid::default(), now);
    }
}

/// A group in the book.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Way {
    pub title: String,
    pub context: String,
    pub way: (Cid, Key, Mid),
}

fn change_id(c: &Cid) -> Id {
    hash("group-change", &[c])[..16].try_into().expect("16")
}

fn short(s: &str) -> Option<String> {
    let s: String = clean(s.trim(), false).chars().take(NAME_MOST / 4).collect();
    (!s.is_empty()).then_some(s)
}

/// Which message something is done to.
fn about(what: &What) -> Option<&Id> {
    match what {
        What::React { to, .. }
        | What::Edit { to, .. }
        | What::TakeBack { to }
        | What::Remove { to }
        | What::Vote { to, .. }
        | What::EndPoll { to }
        | What::Pin { to, .. } => Some(to),
        _ => None,
    }
}

#[cfg(test)]
#[path = "crowd_tests.rs"]
mod tests;
