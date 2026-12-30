//! One computer among the others: what everybody did, and telling them what was done here.
//!
//! It knows nothing about folders. `drive` puts one on top of it, and `web` a browser, which has none.

use crate::crypto::{self, sha256, th, Key, Lane, Proof, Seal, BLOCK, PIECE_ROOM};
use crate::device::wipe;
use crate::host::{By, Gone, Have, Host, Name, Put, LEAVING, NUMBERS};
use crate::keys::drawn;
use crate::model::*;
use crate::share::{self, Sharing};
use crate::stream::{record, Incoming, Message, Seen, APART, HEAD};
use crate::wire::{Reader, Writer};
use crate::{Fail, Result};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

/// How many computers one key can have at a time.
pub const COMPUTERS: u8 = 64;
pub(crate) const DAY: u64 = 86_400;
/// Nothing was written before this day, 13 December 2026.
const FIRST_DAY: u64 = 20_800;
/// For this many seconds after midnight yesterday's lanes are still read, as a block may be on its way.
const LATE: u64 = 600;
/// How long to wait for something that others said and the host doesn't give, in seconds.
const WAIT: u64 = 6 * 3600;
/// A clock counts as right if it isn't further off than this many days. Two that are right can be twice that
/// apart, so lanes are read from this much earlier and later than the day it seems to be.
const OFF: u64 = 2;
const EARLIER: u64 = 2 * OFF + 1;
const LATER: u64 = 2 * OFF;
/// How far to look ahead if the clocks don't agree and it can't be put right later.
const FAR: u64 = 365;
const BACKUP_TRIES: u32 = 8;

/// Why a computer without a number can't say anything.
pub(crate) fn only_receives() -> String {
    format!("all {COMPUTERS} computer numbers of this key are in use, so this one only receives")
}

/// The number of a computer that left no block for this many days can go to another one. If it comes back it
/// takes a new number itself, so nothing depends on this. It only shouldn't happen every weekend.
const QUIET: u64 = 3;
/// What a computer that is off may still need is kept for it this many days.
const AWAY: u64 = 7;
/// Longer than this, a list of operations goes up as a piece and only its name goes in the stream.
const INLINE_MAX: usize = 2500;

pub type Random = Box<dyn FnMut(&mut [u8]) + Send>;
/// How far a computer's row has been read: the day of the lane, and how much of the row is done with.
type Place = (u64, u64);

/// When to try again, how long to wait after that, and under which key the pieces were.
pub(crate) type Retry = (u64, u64, (u32, Id));

/// What the program needs from outside, so that tests can decide it.
pub struct Outside {
    pub host: Arc<dyn Host>,
    pub random: Random,
    /// Seconds since 1970 by this computer's clock.
    pub clock: Box<dyn Fn() -> u64 + Send>,
    /// How many numbers there are. It is always `COMPUTERS`, except that tests get to the end of a few sooner.
    pub numbers: u8,
}

#[derive(Default, Debug, Clone)]
pub struct Status {
    /// Whether the last round reached the host.
    pub online: bool,
    /// Everything in the folder is at the host, and the host has shown that it is.
    pub safe: bool,
    /// What isn't as it should be, and why.
    pub waiting: BTreeMap<Path, String>,
    pub notes: Vec<String>,
    /// The first thing that kept the host from doing its part, if that can be over the next time.
    pub trouble: Option<Fail>,
}

/// Where a computer keeps its own notes. On a disk that is a few files, in a browser its storage.
pub trait Keep: Send {
    /// Every entry so far, one after the other.
    fn entries(&self) -> Result<Vec<u8>>;
    /// Adds to them. After this they survive a power failure.
    fn add(&mut self, bytes: &[u8]) -> Result<()>;
    /// Leaves only this many bytes of them.
    fn cut(&mut self, len: u64) -> Result<()>;
    /// Something small beside them, which is replaced as a whole.
    fn save(&mut self, name: &str, bytes: &[u8]) -> Result<()>;
    fn load(&self, name: &str) -> Result<Vec<u8>>;
    /// Notes which key is in use, which is the last one, without the key itself. The ones from before are sealed under it.
    fn keys(&mut self, roots: &[Key]) -> Result<()> {
        self.save("key", &note_keys(roots, None))
    }
}

/// What the notes are written as. Until the first release this program reads no others.
const NOTES: &[u8; 8] = b"notes 6\n";

/// What the notes say about the keys, and what Drive has for sharing. Only somebody who has the last key gets anything out of it.
///
/// Sealed are how many keys there were before (4), these keys (32 each), and the rest as `share` writes it.
pub fn note_keys(roots: &[Key], sharing: Option<&Sharing>) -> Vec<u8> {
    let (last, before) = roots.split_last().expect("there is always one in use");
    let plain = [&(before.len() as u32).to_be_bytes()[..], &before.concat(), &share::write(sharing)].concat();
    let sealed = crypto::seal_salted(&th("allodial-suite/v0/keys-before", &[last]), &plain);
    [&NOTES[..], &th("allodial-suite/v0/key-in-use", &[last]), &sealed].concat()
}

/// What has to be shown to the host to have a lane deleted.
fn lane_remover(remover: &Key, lane: &Name) -> Key {
    th("allodial-suite/v0/lane-remover", &[remover, lane])
}

/// Whether this program can read these notes at all. If not, it has to say that, and not that the key is another one.
pub fn is_readable(note: &[u8]) -> bool {
    note.starts_with(NOTES)
}

/// All the keys that are needed with these notes, if the one in use is among those that somebody has, and what there is for sharing.
pub fn known_keys(have: &[Key], note: &[u8]) -> Option<(Vec<Key>, Option<Sharing>)> {
    let (name, sealed) = note.strip_prefix(NOTES)?.split_at_checked(32)?;
    let last = have.iter().find(|k| th("allodial-suite/v0/key-in-use", &[*k]) == *name)?;
    let plain = crypto::open_salted(&th("allodial-suite/v0/keys-before", &[last]), sealed)?;
    let (count, rest) = plain.split_first_chunk()?;
    let (before, sharing) = rest.split_at_checked((u32::from_be_bytes(*count) as usize).checked_mul(32)?)?;
    Some(([before.as_chunks::<32>().0, &[*last]].concat(), share::read(sharing)?))
}

/// What the host at `at` knows a key by that has a place there. The id is its hash. Each host gets another one, so none of them can go to
/// the next with it.
pub fn place_secret(root: &Key, at: &Name) -> Key {
    th("allodial-suite/v0/place", &[root, at])
}

pub fn place_id(root: &Key, at: &Name) -> Name {
    sha256(&place_secret(root, at))
}

pub struct Rows {
    /// Its host is the one that the notes belong to, for the place of the key in use.
    pub(crate) out: Outside,
    /// The way to any host.
    door: Arc<dyn Host>,
    pub(crate) roots: Vec<Key>,
    pub(crate) generation: u32,
    pub(crate) computer: u8,
    /// See `Event::Fresh`.
    remover: Key,
    /// The host that the notes belong to, as `Host::which` says it.
    at: Name,
    /// What this computer is called, which the others are told.
    pub name: Option<String>,
    pub state: State,
    pub(crate) own: Vec<u8>,
    /// Where in the row of this number our part of it begins. Before that it was another computer's.
    base: u64,
    own_starts: BTreeSet<u64>,
    sent: u64,
    day: u64,
    number: u32,
    rewound: (u64, u32),
    /// Blocks to send for pieces that were stored.
    owed: u64,
    pub(crate) incoming: HashMap<u8, Incoming>,
    /// The last place in each lane from which reading can start again.
    settled: BTreeMap<u8, Place>,
    /// Lanes that were never seen are read from this day on.
    pub(crate) unseen_from: u64,
    /// Up to which block each lane was read, and the same for what the settled places stand for.
    read: BTreeMap<(u8, u64), u32>,
    settled_read: BTreeMap<(u8, u64), u32>,
    /// The time by the host's clock and by ours when everything was last read.
    pub(crate) last_read: Option<(u64, u64)>,
    /// The host's time in this round.
    pub(crate) time: u64,
    /// By how many seconds the host's clock is ahead of ours, if that is more than it can be when both are
    /// right. Then something is wrong with one of them since the beginning.
    pub(crate) offset: Option<i64>,
    /// It was so far off that others may not have seen what this computer wrote.
    was_astray: bool,
    /// That just turned out, and everything has to be read and said again.
    astray: bool,
    /// Rows of which something is missing, up to where they are known, and since when.
    gaps: BTreeMap<u8, (u64, u64)>,
    /// Looking at another generation of the key, without keeping anything yet.
    looking: bool,
    /// Everything was read once since this was opened, or the number is a new one.
    caught_up: bool,
    /// The key is being changed here, and what is known decides what counts under the next one.
    moves_first: bool,
    /// How much of a row others have, if they say so.
    claimed: BTreeMap<u8, (u64, u64)>,
    /// Who is missing something of which row, up to where they have it, and since when.
    stuck: BTreeMap<(u8, u8), (u64, u64)>,
    say_again: BTreeSet<(u8, u64, u64)>,
    /// Lanes in which blocks came back that couldn't be opened.
    /// And since when.
    spoiled: BTreeMap<u8, u64>,
    /// Whether the lists of this computer were checked since somebody couldn't read one, or since yesterday.
    pub(crate) lists_checked: bool,
    /// The host was told which pieces can go and which can't.
    sorted_out: bool,
    /// From this moment on the last version that was saved while somebody wrote is one that stays.
    pub(crate) stays_from: Option<u64>,
    /// The hour in which it last looked for old versions that can go.
    tidied: u64,
    /// Records whose pieces couldn't be had, and when to try again.
    lost: BTreeMap<(u8, u64), u64>,
    /// Those that weren't reported yet, and those that others reported and that are known here, since when.
    unread: BTreeSet<(u8, u64, u64)>,
    reported: BTreeMap<(u8, u64, u64), u64>,
    /// Files that couldn't be had, with when to try again and how long to wait after that.
    pub(crate) retry: BTreeMap<(Id, Id), Retry>,
    /// Another copy of this folder was seen writing under our number.
    forked: bool,
    /// It really is a copy, and not a computer that took over our number while we were away.
    copied: bool,
    /// We said that this generation of the key is over, and this is where in the row that ends.
    over_at: Option<u64>,
    /// When we said our name under this number, and the same for the one we had before, as long as the others
    /// haven't heard of the new one.
    named: Stamp,
    newly: Option<Stamp>,
    keep: Box<dyn Keep>,
    pub(crate) journal_len: u64,
    pub(crate) needs: BTreeSet<(Id, Id)>,
    /// Versions that the host doesn't have whole, and when the other computers were last asked for them.
    lacking: BTreeMap<(Id, Id), u64>,
    /// The day on which somebody who only looks asked for that.
    looked_through: u64,
    backup: Option<(u32, u8, u64)>,
    pub(crate) checked_day: u64,
    pub status: Status,
    /// A write to the journal failed, and what it left has to be removed first.
    journal_torn: bool,
    /// The time of the last entry.
    journal_time: u64,
    saved_places: (BTreeMap<u8, Place>, u64, Option<i64>),
    /// Only for tests: stop after this many steps that leave a mark somewhere.
    pub stop_after: Option<u32>,
}

type Numbers = BTreeMap<(u8, u64), u32>;
type Lanes = (HashMap<u8, Incoming>, BTreeMap<u8, Place>, u64, BTreeMap<u8, (u64, u64)>);

/// What `Rows::before` keeps.
struct Before {
    key: (u8, u32, Vec<Key>),
    state: State,
    host: (Name, Arc<dyn Host>),
    row: (Vec<u8>, BTreeSet<u64>, u64, u64, u32, u64),
    lanes: Lanes,
    blocks: (Numbers, Numbers),
    clocks: (u64, Option<i64>, bool, bool),
}

pub(crate) enum Event {
    /// What was recorded, and what that says about the folder. They count together or not at all. `again` if
    /// it only says what is in earlier events too.
    Own { again: bool, record: Vec<u8>, ops: Vec<u8>, index: Vec<u8> },
    /// Something another computer said, and where its row ends after it.
    Got { computer: u8, to: u64, ops: Vec<u8> },
    /// This computer writes under a new number from here on, and from `base` on in its row. 0 if there was none
    /// left.
    ///
    /// `remover` is what the secrets are made from that let its lanes go. It is random and stays on this computer. No lane, backup or
    /// code for another device has it, so whoever steals the key alone can't delete what was said here.
    Fresh { computer: u8, base: u64, remover: Key },
    /// These paths are about to be changed by us. If the index isn't saved after this, nobody knows whether
    /// what is there now comes from us or from the person.
    Changing { paths: Vec<Path> },
    /// From here on another generation of the key or another host is used, and this is everything that is known. `key` is what `which` says
    /// of the key, as others may know some that came before it, and then its place among them is another one.
    Moved { host: Name, key: u32, generation: u32, computer: u8, base: u64, remover: Key, ops: Vec<u8> },
    /// The host's clock was set back. What comes before this happened before, whatever time it has.
    SetBack,
    /// Somebody else had said this first, and the person had made the same here. So it counts as said here too when the key is
    /// changed.
    Also { ops: Vec<u8> },
}

/// An event, the host's time when it was written, and where it ends in the journal.
pub(crate) struct Noted {
    at: u64,
    end: u64,
    event: Event,
}

/// What was found at the host for a set of words.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Found {
    Nothing,
    /// There is something, and it can't be opened.
    Damaged,
    Files(usize),
}

impl Rows {
    /// Starts from the keys alone, with whatever the host has under them. `roots` has those that may have been used,
    /// the oldest first, and `first` says which one to begin with if none was. It has no number yet, and can't
    /// say anything before `start_fresh`.
    pub(crate) fn start(keep: Box<dyn Keep>, roots: Vec<Key>, first: u32, out: Outside) -> Result<(Rows, Found)> {
        let mut rows = Rows::blank(keep, roots, out);
        rows.out.host = known_host(&rows.door, &rows.at, &rows.roots)?;
        let damaged = rows.bring_back(first)?;
        rows.enter()?;
        if let Some(next) = rows.roots.get(rows.generation as usize + 1) {
            // It isn't at hand later. If the host expects another one already, nothing changes that.
            let _ = rows.out.host.next_key(&place_id(next, &rows.at));
        }
        let found = match rows.state.files.len() {
            0 if damaged => Found::Damaged,
            0 => Found::Nothing,
            n => Found::Files(n),
        };
        // A thief who gets this computer must not get the keys that come next.
        rows.forget_later();
        rows.keep.keys(&rows.roots)?;
        Ok((rows, found))
    }

    /// Goes on from the notes. `each` gets to see every event and where it ends in them.
    pub(crate) fn open(
        keep: Box<dyn Keep>,
        have: &[Key],
        out: Outside,
        mut each: impl FnMut(u64, &Event),
    ) -> Result<Rows> {
        let other = || Fail::Disk("this belongs to another key".into());
        let note = keep.load("key")?;
        if !is_readable(&note) {
            return Err(Fail::Disk(
                "the program's own notes are from another version of it, and this one can't read them. Your files are as they were. \
                 Remove .allodial-drive from the folder they are in, and set that folder up again"
                    .into(),
            ));
        }
        let roots = known_keys(have, &note).ok_or_else(other)?.0;
        let mut rows = Rows::blank(keep, roots, out);
        let mut key = None;
        let bytes = rows.keep.entries()?;
        let (events, good) = read_journal(&bytes);
        if good < bytes.len() as u64 {
            if more_after(&bytes[good as usize..]) {
                return Err(Fail::Disk(
                    "the program's own notes are damaged in the middle. Your files are not. Remove the folder \
                     .allodial-drive in it and set it up again, and everything is compared with the host"
                        .into(),
                ));
            }
            rows.keep.cut(good)?; // the last entry was cut off, so nothing was done with it yet
        }
        rows.journal_len = good;
        for e in events {
            rows.journal_time = e.at;
            each(e.end, &e.event);
            match e.event {
                Event::Own { again, record, ops, .. } => {
                    rows.own_starts.insert(rows.end());
                    rows.own.extend(record);
                    for op in rows.learn(&ops) {
                        match op {
                            Op::Over if !again || rows.over_at.is_some() => rows.over_at = Some(rows.end()),
                            Op::Called { stamp, .. } if stamp.1 == rows.computer && !again => {
                                (rows.named, rows.newly) = (stamp, None);
                            }
                            _ => {}
                        }
                    }
                }
                Event::Got { ops, .. } | Event::Also { ops } => {
                    rows.learn(&ops);
                }
                Event::Changing { .. } | Event::SetBack => {}
                Event::Fresh { computer, base, remover } => {
                    (rows.computer, rows.base, rows.remover) = (computer, base, remover);
                    rows.newly = Some(std::mem::take(&mut rows.named));
                    rows.own.clear();
                    rows.own_starts.clear();
                }
                Event::Moved { host, key: k, generation, computer, base, remover, ops } => {
                    (rows.generation, rows.computer, rows.base, rows.remover) = (generation, computer, base, remover);
                    (rows.at, key) = (host, Some(k));
                    rows.newly = Some(std::mem::take(&mut rows.named));
                    rows.own.clear();
                    rows.own_starts.clear();
                    rows.state = State::default();
                    rows.over_at = None;
                    rows.learn(&ops);
                }
            }
        }
        let place = key.and_then(|k| rows.roots.iter().rposition(|r| which(r) == k));
        rows.generation = place.map_or(rows.generation, |i| i as u32);
        rows.enter()?;
        rows.load_places()?;
        Ok(rows)
    }

    /// The host at `at`, for the place of this key.
    pub fn host_for(&self, at: &Name, root: &Key) -> Result<Arc<dyn Host>> {
        Ok(self.door.place(at, &place_secret(root, at))?.unwrap_or_else(|| self.door.clone()))
    }

    /// Talks to the host that the notes belong to with the key in use.
    fn enter(&mut self) -> Result<()> {
        self.out.host = match self.host_for(&self.at, self.root()) {
            Err(Fail::Elsewhere(_)) => Arc::new(Gone),
            h => h?,
        };
        Ok(())
    }

    fn blank(keep: Box<dyn Keep>, roots: Vec<Key>, out: Outside) -> Rows {
        Rows {
            at: out.host.which(),
            door: out.host.clone(),
            keep,
            name: None,
            out,
            roots,
            generation: 0,
            computer: 0,
            remover: [0; 32],
            state: State::default(),
            own: vec![],
            base: 0,
            own_starts: BTreeSet::new(),
            sent: 0,
            day: 0,
            number: 0,
            rewound: (u64::MAX, 0),
            owed: 0,
            incoming: HashMap::new(),
            settled: BTreeMap::new(),
            unseen_from: FIRST_DAY,
            time: 0,
            read: BTreeMap::new(),
            settled_read: BTreeMap::new(),
            last_read: None,
            offset: None,
            was_astray: false,
            astray: false,
            gaps: BTreeMap::new(),
            looking: false,
            caught_up: false,
            moves_first: false,
            claimed: BTreeMap::new(),
            stuck: BTreeMap::new(),
            say_again: BTreeSet::new(),
            spoiled: BTreeMap::new(),
            lists_checked: false,
            sorted_out: false,
            stays_from: None,
            tidied: 0,
            lost: BTreeMap::new(),
            unread: BTreeSet::new(),
            reported: BTreeMap::new(),
            retry: BTreeMap::new(),
            forked: false,
            copied: false,
            over_at: None,
            named: (0, 0),
            newly: None,
            journal_len: 0,
            needs: BTreeSet::new(),
            lacking: BTreeMap::new(),
            looked_through: 0,
            backup: None,
            checked_day: 0,
            status: Status::default(),
            journal_torn: false,
            journal_time: 0,
            saved_places: Default::default(),
            stop_after: None,
        }
    }

    pub fn computer(&self) -> u8 {
        self.computer
    }

    pub fn generation(&self) -> u32 {
        self.generation
    }

    /// The time by the host's clock, as of the last round.
    pub fn time(&self) -> u64 {
        self.time
    }

    /// Where our row ends by now.
    pub(crate) fn end(&self) -> u64 {
        self.base + self.own.len() as u64
    }

    /// Which of the computers with this key it is.
    pub fn number(&self) -> u8 {
        self.computer
    }

    /// Keys that come after the one in use have no business in memory. Cutting them off alone would leave them in the room behind the list.
    fn forget_later(&mut self) {
        let n = self.generation as usize + 1;
        self.roots.iter_mut().skip(n).for_each(|k| wipe(k));
        self.roots.truncate(n);
    }

    /// The keys so far. The last one is in use.
    pub fn roots(&self) -> &[Key] {
        &self.roots[..=self.generation as usize]
    }

    pub(crate) fn root(&self) -> &Key {
        &self.roots[self.generation as usize]
    }

    fn lane(&self, computer: u8, day: u64) -> Lane {
        Lane::new(self.root(), computer, day)
    }

    pub(crate) fn point(&mut self) -> Result<()> {
        match &mut self.stop_after {
            Some(0) => Err(Fail::Crash),
            Some(n) => {
                *n -= 1;
                Ok(())
            }
            None => Ok(()),
        }
    }

    pub(crate) fn id(&mut self) -> Id {
        let mut id = [0; 16];
        (self.out.random)(&mut id);
        id
    }

    /// The host's time, if it can be right. Every computer has to look into the same lanes, so its clock counts
    /// and not ours. Ours is only used to notice when it goes wrong.
    fn host_time(&mut self) -> Result<u64> {
        let (host, here) = (self.out.host.now()?, (self.out.clock)());
        let what = |t: u64| {
            let (y, m, d) = date(t);
            format!("{y}-{m:02}-{d:02}")
        };
        if !(FIRST_DAY..100_000).contains(&(host / DAY)) {
            return Err(Fail::Host("gives a time that can't be right".into()));
        }
        let offset = host as i64 - here as i64;
        let near = |a: i64| a.unsigned_abs() <= OFF * DAY;
        if near(offset) {
            self.astray |= self.offset.is_some_and(|o| !near(o));
            self.offset = Some(0);
        } else {
            let (a, b) = (what(host), what(here));
            let why = format!("says it is {a}, and here it is {b}. One of the clocks is wrong");
            if self.offset.is_some_and(|o| near(o) || !near(o - offset)) {
                return Err(Fail::Host(why));
            }
            // It was like this from the start, so there is no telling which one it is. The files can go back
            // and forth, and nobody should rely on it.
            self.offset.get_or_insert(offset);
            self.note(format!("the host {why}"));
        }
        if host < self.time {
            self.not_later_than(host);
        }
        self.time = host;
        Ok(host)
    }

    /// The host's clock was ahead, and with it what this computer remembers the time of. Nothing waits for that time
    /// to come again.
    fn not_later_than(&mut self, now: u64) {
        let pairs = self.claimed.values_mut().chain(self.stuck.values_mut()).chain(self.gaps.values_mut());
        pairs.for_each(|p| p.1 = p.1.min(now));
        self.spoiled.values_mut().chain(self.reported.values_mut()).for_each(|t| *t = (*t).min(now));
        self.lost.values_mut().for_each(|t| *t = (*t).min(now + 300));
        self.retry.values_mut().for_each(|r| r.0 = r.0.min(now + r.1));
    }

    pub(crate) fn have(&self, names: &[Name]) -> Result<Vec<bool>> {
        Ok(self.how_it_has(names)?.into_iter().map(|h| h != Have::No).collect())
    }

    fn how_it_has(&self, names: &[Name]) -> Result<Vec<Have>> {
        let have = self.out.host.have(names)?;
        if have.len() != names.len() {
            return Err(Fail::Host("answered something else".into()));
        }
        Ok(have)
    }

    pub(crate) fn learn(&mut self, ops: &[u8]) -> Vec<Op> {
        let ops = read_ops(ops).unwrap_or_default();
        ops.iter().for_each(|o| self.state.apply(o));
        self.sorted_out &= !ops.iter().any(|o| matches!(o, Op::Removed { .. } | Op::Keep { .. }));
        ops
    }

    pub(crate) fn keep_going(&mut self, r: Result<()>, doing: &str) -> Result<()> {
        match r {
            Err(Fail::Crash) => Err(Fail::Crash),
            Err(e) => {
                if e.passes() {
                    self.status.trouble.get_or_insert(e.clone());
                }
                self.status.notes.push(format!("{doing}: {e}"));
                Ok(())
            }
            Ok(()) => Ok(()),
        }
    }

    pub(crate) fn note(&mut self, what: String) {
        if !self.status.notes.contains(&what) {
            self.status.notes.push(what);
        }
    }

    // ---- what the others did ------------------------------------------------------------------

    pub(crate) fn receive(&mut self) -> Result<()> {
        self.is_ours()?;
        let now = self.host_time()?;
        let today = now / DAY;
        let settled_day = if now % DAY < LATE { today - 1 } else { today };
        if !self.looking {
            if now < self.journal_time {
                self.write_event(Event::SetBack)?;
            }
            self.follow_clock(settled_day);
            if self.astray {
                self.read_everything_again();
            }
        }
        self.write_on(today);
        // Most rounds only look for what is new. After a break, or if the clocks moved against each other, some
        // blocks may be in lanes of other days.
        let here = (self.out.clock)();
        let steady = self.last_read.is_some_and(|(host_then, here_then)| {
            let (a, b) = (now as i64 - host_then as i64, here as i64 - here_then as i64);
            (0..=60).contains(&a) && (a - b).abs() <= 60
        });
        let (earlier, later) = match steady {
            // What isn't read now won't count under the next key, and the clocks don't agree on which day it is.
            _ if self.moves_first && self.offset != Some(0) => {
                (EARLIER, (here / DAY).saturating_sub(today).min(4000) + FAR)
            }
            true => (0, 0),
            false => (EARLIER, LATER),
        };
        let mut ask: Vec<(u8, u64, u32)> = Vec::new();
        for c in 1..=COMPUTERS {
            let day = self.incoming.get(&c).map_or(self.unseen_from, |i| i.day);
            let days = (day - earlier).max(FIRST_DAY).min(day)..=today + later;
            ask.extend(days.map(|d| (c, d, self.read.get(&(c, d)).copied().unwrap_or(0))));
        }
        for part in ask.chunks(4096) {
            let mut part = part.to_vec();
            while !part.is_empty() {
                let lanes: Vec<Lane> = part.iter().map(|&(c, d, _)| self.lane(c, d)).collect();
                let names: Vec<(Name, u32)> = lanes.iter().zip(&part).map(|(l, p)| (l.name, p.2)).collect();
                let got = self.out.host.get_blocks(&names)?;
                let n = got.lanes.len();
                let last = got.lanes.last().and_then(|l| l.last()).map(|b| b.0);
                // Every answer has to bring us further, or a round would never end.
                let right = n <= names.len()
                    && (n == names.len() || got.more)
                    && !(got.more && last.is_none() && n < 2)
                    && got.lanes.iter().zip(&names).all(|(l, name)| {
                        l.windows(2).all(|w| w[0].0 < w[1].0)
                            && l.first().is_none_or(|b| b.0 >= name.1)
                            && l.last().is_none_or(|b| b.0 < NUMBERS)
                    });
                if !right {
                    return Err(Fail::Host("answered something else".into()));
                }
                for ((&(c, day, _), lane), blocks) in part.iter().zip(&lanes).zip(got.lanes) {
                    for (number, block) in blocks {
                        self.take_in(c, day, number, lane, &block, settled_day);
                    }
                }
                // What is complete is used right away, so that months of it don't pile up here.
                self.use_records()?;
                if !got.more {
                    break;
                }
                part.drain(..n - 1);
                if let Some(last) = last {
                    part[0].2 = last + 1;
                }
            }
        }
        for i in self.incoming.values_mut() {
            i.day = i.day.max(settled_day);
        }
        self.unseen_from = settled_day;
        self.last_read = Some((now, here));
        self.caught_up = true;
        if self.looking {
            return Ok(());
        }
        if self.astray {
            self.note("one of the clocks was wrong, so everything is told again".into());
        } else if self.forked {
            self.note(
                "somebody else uses the number of this computer, maybe a copy of this folder, so it takes a new one"
                    .into(),
            );
        }
        if self.forked || self.astray {
            // Somebody else writes under this number: a copied folder, or this one came out of an old
            // backup. We take a new number, and read the old one again as another computer's.
            let place = self.settled.get(&self.computer).copied().unwrap_or((FIRST_DAY, 0));
            self.read_from(self.computer, place);
            let twice = self.computer;
            self.start_fresh()?;
            (self.forked, self.astray, self.copied) = (false, false, false);
            if self.was_astray && self.computer > 0 && twice > 0 {
                // The other one can't have noticed, and what the rest have read is a mix of both.
                self.tell(&[Op::Twice { computer: twice }])?;
            }
            return Ok(());
        }
        let me = self.incoming.get(&self.computer).map_or(0, Incoming::have);
        if me < self.sent {
            self.sent = me; // the host took a block and doesn't have it
        }
        self.point_out_gaps();
        self.save_places()
    }

    /// The host's clock can be set back. What was written and read in days that turn out not to be here yet may
    /// have to be written and read once more.
    fn follow_clock(&mut self, day: u64) {
        let was = self.unseen_from;
        if day >= was {
            return;
        }
        if was - day <= EARLIER {
            self.incoming.values_mut().for_each(|i| i.day = i.day.min(day));
            self.settled.values_mut().for_each(|p| p.0 = p.0.min(day));
            self.unseen_from = day;
            return;
        }
        // It was wrong from the start, and now it is right.
        self.read_everything_again();
    }

    fn read_everything_again(&mut self) {
        let all: Vec<u8> = self.settled.keys().copied().collect();
        all.into_iter().for_each(|c| self.read_from(c, (FIRST_DAY, 0)));
        self.was_astray = true;
        self.unseen_from = FIRST_DAY;
    }

    /// Our blocks go into this day's lane, after those that are in it.
    fn write_on(&mut self, day: u64) {
        if self.day != day {
            (self.day, self.number) = (day, self.read.get(&(self.computer, day)).copied().unwrap_or(0));
        }
    }

    fn take_in(&mut self, c: u8, day: u64, number: u32, lane: &Lane, block: &[u8], settled_day: u64) {
        if !self.incoming.contains_key(&c) {
            self.read_from(c, (day.min(settled_day), 0));
        }
        let i = self.incoming.get_mut(&c).expect("just made");
        self.read.insert((c, day), number + 1);
        let Some(m) = lane.open(number, block).as_deref().and_then(Message::read) else {
            self.spoiled.entry(c).or_insert(self.time);
            return;
        };
        if c != self.computer {
            let used = i.used_to();
            if m.base > used {
                i.go_to(m.base);
                self.taken_over(c, used, m.base);
            }
            self.incoming.get_mut(&c).expect("just made").feed(&m);
            return self.heard(c, &m.seen);
        }
        i.feed(&m);
        // Whoever had this number before is done with it, or finds out by itself.
        if m.base >= self.base {
            let a = (m.at - self.base) as usize;
            if m.base > self.base {
                self.forked = true;
            } else if self.own.get(a..a + m.bytes.len()) != Some(&m.bytes[..]) {
                (self.forked, self.copied) = (true, true);
            }
        }
        if day == self.day && number >= self.number {
            self.number = number + 1;
        }
    }

    /// A lane always has a place to start from after a restart, also when it is only half read.
    fn read_from(&mut self, computer: u8, place: Place) {
        self.incoming.insert(computer, Incoming::new(place.0, place.1));
        self.settled.insert(computer, place);
        self.read.retain(|k, _| k.0 != computer);
        self.settled_read.retain(|k, _| k.0 != computer);
        self.last_read = None;
    }

    /// Another computer writes under this number from here on. It says everything it knows, so nothing is missing
    /// of what came before.
    fn taken_over(&mut self, c: u8, used: u64, base: u64) {
        self.lost.retain(|l, _| l.0 != c);
        self.unread.retain(|u| u.0 != c);
        self.reported.retain(|r, _| r.0 != c);
        self.stuck.retain(|who, _| who.0 != c && who.1 != c);
        self.gaps.remove(&c);
        let knew = base.saturating_sub(APART);
        if used > knew {
            // The last writer said something that the new one never heard.
            self.say_again.insert((c, knew, used));
        }
    }

    /// Another computer says how far it got with each row.
    fn heard(&mut self, from: u8, seen: &[Seen]) {
        for s in seen.iter().filter(|s| (1..=COMPUTERS).contains(&s.computer) && s.computer != from) {
            if s.computer == self.computer {
                if s.have < s.top && (self.base..self.sent).contains(&s.have) && self.rewound.0 != s.have {
                    self.sent = s.have;
                    self.rewound = (s.have, 0);
                }
                continue;
            }
            let claimed = self.claimed.entry(s.computer).or_default();
            if s.have >= claimed.0 {
                *claimed = (s.have, self.time);
            }
            let mine = self.incoming.get(&s.computer).map_or(0, Incoming::used_to);
            let who = (from, s.computer);
            if s.have >= mine {
                self.stuck.remove(&who);
                continue;
            }
            // It is normal to be behind for a moment. After an hour the host doesn't have it any more, and
            // the computer that wrote it may not be there to send it again.
            match self.stuck.get(&who) {
                Some(&(have, since)) if have == s.have => {
                    if self.time.saturating_sub(since) >= 3600 {
                        self.say_again.insert((s.computer, s.have, mine));
                        self.stuck.remove(&who);
                    }
                }
                _ => {
                    self.stuck.insert(who, (s.have, self.time));
                }
            }
        }
    }

    /// Says what others have and we don't, and what came back damaged.
    fn point_out_gaps(&mut self) {
        // Whoever is still there says so again and again, and tells what is missing here within the hour. If only a
        // computer that is gone ever had it, nobody can.
        let used = |c: &u8| self.incoming.get(c).map_or(0, Incoming::used_to);
        let now = self.time;
        self.claimed.retain(|c, (n, heard)| *n <= used(c) || now.saturating_sub(*heard) < WAIT);
        let behind: Vec<u8> = self.claimed.iter().filter(|(c, &(n, _))| used(c) < n).map(|(&c, _)| c).collect();
        for c in behind {
            self.note(format!("the host doesn't give everything that computer {c} said"));
        }
        let (lost, claimed) = (&self.lost, &self.claimed);
        let missing = |c: u8, i: &Incoming| {
            let unread = i.have() < i.top() || i.used_to() < claimed.get(&c).map_or(0, |n| n.0);
            unread || lost.keys().any(|l| l.0 == c)
        };
        let gaps = self.incoming.iter().filter(|(&c, i)| c != self.computer && missing(c, i));
        let old = |c: &u8, used: u64| self.gaps.get(c).filter(|g| g.0 == used).map_or(self.time, |g| g.1);
        self.gaps = gaps.map(|(&c, i)| (c, (i.used_to(), old(&c, i.used_to())))).collect();
        // It doesn't matter any more once everything in the lane has arrived some other way.
        let incoming = &self.incoming;
        self.spoiled.retain(|c, _| incoming.get(c).is_none_or(|i| i.top() == 0 || i.have() < i.top()));
        // Whoever knows what was in it says it again within the hour. After six, nobody here does.
        let now = self.time;
        for (c, _) in self.spoiled.clone().into_iter().filter(|s| now.saturating_sub(s.1) < WAIT) {
            self.note(format!("the host gave back damaged blocks of computer {c}"));
        }
        if self.state.over {
            self.note(
                "another computer uses the next key by now and doesn't hear this one any more. Move this one too"
                    .into(),
            );
        }
    }

    fn use_records(&mut self) -> Result<()> {
        let mut computers: Vec<u8> = self.incoming.keys().copied().collect();
        computers.sort_unstable();
        for c in computers {
            if c == self.computer && self.forked {
                continue;
            }
            loop {
                let ready = self.incoming.get_mut(&c).expect("listed").ready();
                let mut any = false;
                for (from, to, payload) in ready {
                    any |= self.use_record(c, from, to, &payload)?;
                }
                if !any {
                    break;
                }
            }
        }
        Ok(())
    }

    /// False if it can't be used yet.
    fn use_record(&mut self, c: u8, from: u64, to: u64, payload: &[u8]) -> Result<bool> {
        let gone = |m: &str| format!("computer {c} recorded something that the host {m}");
        if self.lost.get(&(c, from)).is_some_and(|t| self.time < *t) {
            self.note(gone("doesn't give back"));
            return Ok(false);
        }
        let Some(p) = Payload::read(payload) else {
            self.note(format!("computer {c} recorded something that this version can't read"));
            return Ok(false);
        };
        let bytes = match self.unpack(&p) {
            Ok(bytes) => bytes,
            Err(Fail::Lost(m)) => {
                if self.lost.insert((c, from), self.time + 300).is_none() {
                    self.unread.insert((c, from, to));
                }
                self.note(gone(&m));
                return Ok(false);
            }
            Err(e) => return Err(e),
        };
        let Some(ops) = read_ops(&bytes) else {
            self.note(format!("computer {c} recorded something that this version can't read"));
            return Ok(false);
        };
        if c != self.computer {
            if !self.looking {
                self.write_event(Event::Got { computer: c, to, ops: bytes })?;
            }
            for op in &ops {
                self.state.apply(op);
                match *op {
                    Op::Need { file, version } => {
                        self.needs.insert((file, version));
                    }
                    Op::Again { file, version } => {
                        self.retry.remove(&(file, version));
                    }
                    Op::Twice { computer } if computer == self.computer => self.forked = true,
                    Op::Passed { computer, from, to } if computer != self.computer => {
                        if let Some(i) = self.incoming.get_mut(&computer) {
                            i.used(from, to);
                        }
                        self.lost.retain(|l, _| l.0 != computer || l.1 < from || l.1 >= to);
                        self.reported.retain(|r, _| r.0 != computer || r.1 < from || r.2 > to);
                    }
                    // Its writer looks after that at once. If there is no writer any more, somebody else does.
                    Op::Unread { computer, .. } if computer == self.computer => self.lists_checked = false,
                    Op::Unread { computer, from, to }
                        if self.incoming.get(&computer).is_some_and(|i| i.used_to() >= to) =>
                    {
                        self.reported.entry((computer, from, to)).or_insert(self.time);
                    }
                    _ => {}
                }
            }
        }
        let i = self.incoming.get_mut(&c).expect("listed");
        if let Some(old) = p.instead {
            i.skip(old);
            self.reported.retain(|r, _| (r.0, r.1) != (c, old));
        }
        i.used(from, to);
        self.lost.remove(&(c, from));
        Ok(true)
    }

    fn unpack(&self, p: &Payload) -> Result<Vec<u8>> {
        match &p.said {
            Said::Here(ops) => Ok(ops.clone()),
            Said::Pieces(id, hashes) => {
                let key = list_key(self.root(), id);
                let mut all = Vec::new();
                for hash in hashes {
                    all.extend(self.part(&key, hash)?);
                }
                Ok(all)
            }
        }
    }

    pub(crate) fn part(&self, key: &Seal, hash: &[u8; 32]) -> Result<Vec<u8>> {
        Self::opened(key, hash, self.out.host.get_piece(crypto::piece_name(key, hash))?)
    }

    /// The same as the host has it, whatever is on this computer.
    pub(crate) fn part_from_afar(&self, key: &Seal, hash: &[u8; 32]) -> Result<Vec<u8>> {
        Self::opened(key, hash, self.out.host.get_from_afar(crypto::piece_name(key, hash))?)
    }

    fn opened(key: &Seal, hash: &[u8; 32], body: Option<Vec<u8>>) -> Result<Vec<u8>> {
        let body = body.ok_or_else(|| Fail::Lost("doesn't have a piece it was given".into()))?;
        crypto::open_piece(key, hash, &body).ok_or_else(|| Fail::Lost("gave back a damaged piece".into()))
    }

    fn is_ours(&self) -> Result<()> {
        match self.at == self.out.host.which() || self.door.which() == self.at {
            true => Ok(()),
            false => Err(Fail::Elsewhere("doesn't have these files yet. They have to be moved there first".into())),
        }
    }

    // ---- telling the others -------------------------------------------------------------------

    /// Records operations here first and sends them after that.
    pub(crate) fn tell(&mut self, ops: &[Op]) -> Result<()> {
        self.tell_with(ops, vec![])
    }

    /// What is in the folder here was said by another computer already. Only this one needs to know that.
    #[cfg(unix)] // only folders have an owner who can make the same
    pub(crate) fn ours_as_well(&mut self, covers: &[(Id, Id)]) -> Result<()> {
        let mut ops = Vec::new();
        for (file, version) in covers {
            let Some(f) = self.state.files.get(file) else { continue };
            let Some(v) = f.versions.get(version) else { continue };
            if let Some(((stamp, path), when)) = f.places.last_key_value() {
                ops.push(Op::Place { file: *file, stamp: *stamp, when: *when, path: path.clone() });
            }
            ops.push(Op::Version { file: *file, version: v.clone() });
        }
        if ops.is_empty() {
            return Ok(());
        }
        self.write_event(Event::Also { ops: write_ops(&ops) })
    }

    /// The same, together with what it means for the index of a folder.
    pub(crate) fn tell_with(&mut self, ops: &[Op], index: Vec<u8>) -> Result<()> {
        if ops.is_empty() {
            return Ok(());
        }
        self.say_everything()?;
        self.record(ops, index, false, None)
    }

    /// Under a new number, the first thing to say is everything that is known.
    pub(crate) fn say_everything(&mut self) -> Result<()> {
        let all = if self.own.is_empty() { self.state.dump() } else { vec![] };
        if all.is_empty() {
            return Ok(());
        }
        self.record(&all, vec![], true, None)
    }

    /// `instead` is where in the row the record begins that this one stands for.
    pub(crate) fn record(&mut self, ops: &[Op], index: Vec<u8>, again: bool, instead: Option<u64>) -> Result<()> {
        if self.computer == 0 {
            return Err(Fail::Host(only_receives()));
        }
        if self.time == 0 {
            return Err(Fail::Host("has to be asked for the time first".into()));
        }
        let bytes = write_ops(ops);
        if read_ops(&bytes).is_none() {
            return Err(Fail::Disk("this can't be recorded, as nobody could read it".into()));
        }
        let said = if bytes.len() <= INLINE_MAX {
            Said::Here(bytes.clone())
        } else {
            let id = self.id();
            let key = list_key(self.root(), &id);
            let mut hashes = Vec::new();
            for part in bytes.chunks(PIECE_ROOM) {
                self.put_part(&key, part)?;
                hashes.push(sha256(part));
            }
            Said::Pieces(id, hashes)
        };
        let record = record(&Payload { instead, said }.write());
        self.write_event(Event::Own { again, record: record.clone(), ops: bytes, index })?;
        self.own_starts.insert(self.end());
        self.own.extend(record);
        if ops.contains(&Op::Over) && (!again || self.over_at.is_some()) {
            self.over_at = Some(self.end());
        }
        ops.iter().for_each(|o| self.state.apply(o));
        Ok(())
    }

    pub(crate) fn put_part(&mut self, key: &Seal, part: &[u8]) -> Result<()> {
        let piece = crypto::seal_piece(key, part);
        self.point()?;
        match self.out.host.put_piece(piece.name, &piece.body)? {
            Put::Stored => {
                self.owe(1);
                Ok(())
            }
            Put::Taken | Put::Others => Err(Fail::Lost("has something else under the name of a piece".into())),
        }
    }

    pub(crate) fn owe(&mut self, pieces: u64) {
        self.owed += pieces;
    }

    /// Sends the block that is due, and one more for each piece that was stored, so that new files don't wait
    /// for the next blocks. It is always one for each, whether or not there is anything to say. The host has seen
    /// the pieces, so it learns nothing from that. True if more of them are left for after the next round.
    pub fn beat(&mut self) -> Result<bool> {
        const AT_ONCE: u64 = 15;
        self.tick()?;
        for _ in 0..self.owed.min(AT_ONCE) {
            self.tick()?;
            self.owed -= 1;
        }
        Ok(self.owed > 0)
    }

    /// Sends one block, whether or not there is anything to say.
    pub fn tick(&mut self) -> Result<()> {
        if self.computer == 0 {
            return Ok(());
        }
        self.is_ours()?;
        let (today, started) = (self.host_time()? / DAY, (self.out.clock)());
        if today < self.day {
            return Err(Fail::Host("has set its clock back".into())); // the next round follows it
        }
        if !self.caught_up {
            // This may be an old copy of a folder that has said more since. What it says now could come before that,
            // and what comes first counts.
            return Err(Fail::Host("has to be read first".into()));
        }
        self.write_on(today);
        let mut seen: Vec<(u64, Seen)> = self
            .incoming
            .iter()
            .map(|(&c, i)| {
                // If a block can't be opened, there is at least something.
                let least = self.claimed.get(&c).map_or(0, |n| n.0).max(self.spoiled.contains_key(&c).into());
                (c, i, i.top().max(least))
            })
            .filter(|&(c, _, top)| c != self.computer && top > 0)
            .map(|(computer, i, top)| {
                // Only what could be used counts as had. Two copies of a folder may have left a mix that nobody can
                // read, and whoever was stolen while saying something never ends it.
                let have = i.used_to();
                let top = if i.have() < top { top } else { have };
                (top - have, Seen { computer, have, top })
            })
            .collect();
        seen.sort_by_key(|(hole, s)| (std::cmp::Reverse(*hole), s.computer));
        let seen: Vec<Seen> = seen.into_iter().map(|s| s.1).collect();
        let row = &self.own[..(self.may_say() - self.base) as usize];
        let message = Message::next(row, self.base, &self.own_starts, self.sent, &seen);
        let sent = Message::read(&message).expect("just made").bytes.len() as u64;
        let mut salt = [0; 24];
        (self.out.random)(&mut salt);
        let lane = self.lane(self.computer, self.day);
        let block = lane.seal(self.number, salt, &message);
        debug_assert_eq!(block.len(), BLOCK);
        self.point()?;
        let by = By { secret: lane.secret, goes: sha256(&lane_remover(&self.remover, &lane.name)) };
        let put = self.out.host.put_block(lane.name, by, self.number, &block)?;
        self.point()?;
        self.number += 1;
        if (self.out.clock)().abs_diff(started) > LATE / 2 {
            // The computer slept in between, and the others may be done with that day. Under a new number
            // everything is said again.
            self.forked = true;
        }
        // Another computer has this number by now, or somebody with the key was here first. Nothing gets into this lane any more.
        self.forked |= put == Put::Others;
        if put == Put::Stored {
            self.sent += sent;
            self.rewound.1 += 1;
            if self.rewound.1 > 20 {
                self.rewound = (u64::MAX, 0);
            }
        }
        Ok(())
    }

    /// Blocks still to go before everything is said.
    pub fn unsent(&self) -> u64 {
        self.may_say() - self.sent
    }

    /// How far the row can go out. Once the key is over, whoever stole a computer could read what is said under it.
    /// So it stays here, and is said again under the next one.
    fn may_say(&self) -> u64 {
        match self.over_at {
            _ if !self.state.over => self.end(),
            at => at.unwrap_or(0).clamp(self.sent, self.end().max(self.sent)),
        }
    }

    pub(crate) fn version_of(&mut self, file: Id, parents: Vec<Id>, content: Content) -> Op {
        // Within one round the counter moves too, so later beats earlier.
        self.state.counter = self.state.counter.saturating_add(1);
        let stamp = (self.state.counter, self.computer);
        let id = self.id();
        Op::Version { file, version: Version { id, parents, stamp, when: self.time, content, goes_on: false } }
    }

    pub(crate) fn place(&mut self, file: Id, path: &Path) -> Op {
        self.state.counter = self.state.counter.saturating_add(1);
        Op::Place { file, stamp: (self.state.counter, self.computer), when: self.time, path: path.clone() }
    }

    /// While something is missing that others said, two versions can look like a conflict when one of them was
    /// long replaced. It usually turns up within the hour, and after six this goes on without it.
    pub(crate) fn incomplete(&self) -> bool {
        self.gaps.values().any(|g| self.time.saturating_sub(g.1) < WAIT)
    }

    pub(crate) fn settle(&mut self) -> Result<()> {
        if self.incomplete() {
            return Ok(());
        }
        for _ in 0..1000 {
            let ops = self.state.settle(self.computer, self.time);
            if ops.is_empty() {
                return Ok(());
            }
            self.tell(&ops)?;
        }
        Err(Fail::Disk("the files can't be put in order".into()))
    }

    // ---- looking after what the host has ------------------------------------------------------

    /// Says again what others seem to have missed, and points out what can't be read here.
    pub(crate) fn repeat(&mut self) -> Result<()> {
        let old = |since: u64| self.time.saturating_sub(since) >= 3600;
        self.say_again.extend(self.reported.iter().filter(|r| old(*r.1)).map(|r| *r.0));
        for r in &self.say_again {
            self.reported.remove(r);
        }
        for (computer, from, to) in std::mem::take(&mut self.say_again) {
            let mut all = self.state.dump();
            all.push(Op::Passed { computer, from, to });
            self.record(&all, vec![], true, None)?;
        }
        let unread: Vec<Op> = std::mem::take(&mut self.unread)
            .into_iter()
            .filter(|u| self.lost.contains_key(&(u.0, u.1)))
            .map(|(computer, from, to)| Op::Unread { computer, from, to })
            .collect();
        self.tell(&unread)
    }

    fn called_now(&self) -> Option<&String> {
        Some(self.state.called.get(&self.computer)?.last_key_value()?.1)
    }

    /// Tells the others what this computer is called, if they don't know.
    pub(crate) fn introduce(&mut self) -> Result<()> {
        let Some(name) = self.name.clone() else { return Ok(()) };
        if self.computer == 0 || (self.newly.is_none() && self.called_now().is_some_and(|n| *n == name)) {
            return Ok(());
        }
        self.say_everything()?;
        let (computer, stamp) = (self.computer, (self.state.counter.saturating_add(1), self.computer));
        let was = self.newly.filter(|b| b.1 > 0).map(|before| Op::Was { stamp, before });
        self.tell(&was.into_iter().chain([Op::Called { computer, stamp, name }]).collect::<Vec<_>>())?;
        (self.named, self.newly) = (stamp, None);
        Ok(())
    }

    /// When somebody changes something, the last round may be a while ago or the host may be away. The time is
    /// only for showing, so our own clock will do to go on from there.
    pub(crate) fn guess_time(&mut self) {
        let here = (self.out.clock)();
        self.time = match self.last_read {
            Some((host, then)) => self.time.max(host + here.saturating_sub(then)),
            None => self.time.max(self.journal_time).max(here),
        };
    }

    /// The start of the last day on which each computer left a block, as far as it is still known here.
    pub(crate) fn last_blocks(&self) -> BTreeMap<u8, u64> {
        self.read.iter().filter(|(_, n)| **n > 0).map(|(&(c, day), _)| (c, day * DAY)).collect()
    }

    /// Whether the things that are done once a day are still to do.
    pub(crate) fn new_day(&self) -> bool {
        self.checked_day != self.unseen_from
    }

    /// Looks after the lists and the backup. A folder is checked before this, as it settles the day.
    pub(crate) fn upkeep(&mut self) -> Result<()> {
        if self.new_day() {
            self.lists_checked = false;
            self.sorted_out = false;
            self.checked_day = self.unseen_from;
            self.backup = None; // it is looked at again too, and made again if it is gone
        }
        if !self.lists_checked {
            self.check_lists()?;
            self.lists_checked = true;
        }
        if self.tidied != self.time / 3600 && !self.state.over && self.offset == Some(0) && !self.incomplete() {
            self.tidy()?;
            self.tidied = self.time / 3600;
        }
        if self.stays_from.is_some_and(|t| self.time >= t) {
            (self.stays_from, self.sorted_out) = (None, false);
        }
        if !self.sorted_out && !self.state.over {
            self.sorted_out = self.sort_out()?;
        }
        let now = (self.generation, self.computer, month(self.unseen_from));
        // Only once everything in it has been said, or a new computer would know things that nobody else does.
        let said = self.confirmed() >= self.end();
        // And not while the host's clock may be wrong, or it would point to the wrong days.
        let sure = self.offset == Some(0);
        if said && sure && self.backup != Some(now) {
            self.make_backup()?;
            self.backup = Some(now);
        }
        Ok(())
    }

    /// Removes the old versions that nobody needs any more. All computers would remove the same ones, so the one with the
    /// lowest number that was on yesterday or today does it, and the others only if it hasn't after an hour or more.
    fn tidy(&mut self) -> Result<()> {
        let (today, last) = (self.time / DAY, self.last_blocks());
        let others = last.iter().filter(|(c, _)| **c != self.computer).map(|(c, start)| (*c, start / DAY));
        let turn = others.clone().filter(|(c, day)| *c < self.computer && day + 1 >= today).count() as u64;
        let left = others.map(|o| o.1).filter(|day| *day < today && day + AWAY >= today).collect();
        let list = self.state.not_needed(self.time.saturating_sub(turn * 3600), &left);
        let stamp = (self.state.counter.saturating_add(1), self.computer);
        let op = |(file, version)| Op::Removed { file, version, stamp, when: self.time, gone: true };
        let ops: Vec<Op> = list.into_iter().map(op).collect();
        self.sorted_out &= ops.is_empty();
        self.tell(&ops)
    }

    /// Somebody is writing. Once that is over, the host is told to keep what was saved last like everything else.
    pub(crate) fn stays_soon(&mut self) {
        self.stays_from = Some(self.time + PAUSE);
    }

    /// How many days old versions stay, or `FOREVER`.
    pub fn keep_for(&mut self, days: u32) -> Result<()> {
        let stamp = (self.state.counter.saturating_add(1), self.computer);
        self.tell(&[Op::Keep { stamp, days }])?;
        self.sorted_out = false;
        Ok(())
    }

    /// Lets the pieces go that only removed versions have, and holds on to all others that somebody wants to go. That
    /// is what a thief would do, or a computer that removes something while another one brings it back.
    fn sort_out(&mut self) -> Result<bool> {
        self.is_ours()?;
        // Some of what the others said may still be on its way here, and it could need one of them.
        let sure = !self.incomplete() && self.confirmed() >= self.end();
        let mut pieces: BTreeMap<Name, (Proof, bool, bool)> = BTreeMap::new();
        let forever = self.state.keeps() == FOREVER;
        for f in self.state.files.values() {
            let next = f.next();
            for v in f.versions.values() {
                let Content::File(data) = &v.content else { continue };
                let wanted = f.removed(v.id).is_none();
                // Not one that may be replaced a moment later, or that is only there for a day.
                let quiet = self.time.saturating_sub(v.when) >= PAUSE && f.goes_on_to(&next, v.id).is_none();
                let stays = wanted && (forever || quiet);
                for proof in data.parts.iter().filter_map(|h| file_proof(&self.roots, data.sealed, h)) {
                    let p = pieces.entry(proof.name()).or_insert((proof, false, false));
                    (p.1, p.2) = (p.1 | wanted, p.2 | stays);
                }
            }
        }
        let all: Vec<(Name, (Proof, bool, bool))> = pieces.into_iter().collect();
        let mut gone = BTreeSet::new();
        for some in all.chunks(1000) {
            let have = self.how_it_has(&some.iter().map(|p| p.0).collect::<Vec<_>>())?;
            gone.extend(some.iter().zip(&have).filter(|((_, p), h)| **h == Have::No && p.1).map(|((n, _), _)| *n));
            let those = |fits: &dyn Fn(Have, bool, bool) -> bool| -> Vec<Proof> {
                let all = some.iter().zip(&have).filter(|((_, p), h)| fits(**h, p.1, p.2));
                all.map(|((_, p), _)| p.0).collect()
            };
            let hold = those(&|h, wanted, stays| h == Have::Leaving && wanted || h == Have::Soon && stays);
            let drop = those(&|h, wanted, _| matches!(h, Have::Yes | Have::Soon) && !wanted);
            for (pieces, go) in [(hold, false), (drop, true)] {
                if !pieces.is_empty() && (sure || !go) {
                    self.point()?;
                    self.out.host.leave(&pieces, go)?;
                }
            }
        }
        self.is_lacking(&gone);
        if sure {
            // Taking something back can come too late. Then it is gone, and nobody should be offered it.
            let late: Vec<(Id, Id)> =
                self.lost()?.into_iter().filter(|(f, v)| self.state.files[f].removed(*v).is_none()).collect();
            if !late.is_empty() {
                let stamp = (self.state.counter.saturating_add(1), self.computer);
                let op = |(file, version)| Op::Removed { file, version, stamp, when: 0, gone: true };
                self.tell(&late.into_iter().map(op).collect::<Vec<_>>())?;
            }
        }
        Ok(sure)
    }

    /// Whoever has no number doesn't look after anything. They still have to know whether the files are whole, so they ask once a day.
    pub(crate) fn look_through(&mut self) -> Result<()> {
        if self.looked_through == self.unseen_from || self.incomplete() {
            return Ok(());
        }
        let mut names = Vec::new();
        for w in self.state.layout().values() {
            let Content::File(f) = &w.content else { continue };
            let Some(key) = file_key(&self.roots, f.sealed) else { continue };
            names.extend(f.parts.iter().map(|h| crypto::piece_name(&key, h)));
        }
        let mut gone = BTreeSet::new();
        for some in names.chunks(1000) {
            gone.extend(some.iter().zip(self.have(some)?).filter(|(_, h)| !h).map(|(n, _)| *n));
        }
        self.is_lacking(&gone);
        self.looked_through = self.unseen_from;
        Ok(())
    }

    /// The host doesn't have these pieces any more, or never got them. A folder with such a file sends it again.
    fn is_lacking(&mut self, gone: &BTreeSet<Name>) {
        if gone.is_empty() {
            return;
        }
        for w in self.state.layout().into_values() {
            let Content::File(f) = &w.content else { continue };
            let Some(key) = file_key(&self.roots, f.sealed) else { continue };
            if f.parts.iter().any(|h| gone.contains(&crypto::piece_name(&key, h))) {
                self.needs.extend(&w.covers);
                w.covers.iter().for_each(|v| _ = self.lacking.entry(*v).or_insert(0));
            }
        }
    }

    /// Old versions that somebody removed once, and that the host doesn't have any more.
    fn lost(&self) -> Result<BTreeSet<(Id, Id)>> {
        let mut pieces: Vec<(Name, (Id, Id))> = Vec::new();
        for (id, f) in &self.state.files {
            let living: BTreeSet<Id> = f.living().iter().map(|v| v.id).collect();
            for v in f.versions.values().filter(|v| f.ever_removed(v.id) && !living.contains(&v.id)) {
                if let Content::File(data) = &v.content {
                    let proofs = data.parts.iter().filter_map(|h| file_proof(&self.roots, data.sealed, h));
                    pieces.extend(proofs.map(|p| (p.name(), (*id, v.id))));
                }
            }
        }
        let mut lost = BTreeSet::new();
        for some in pieces.chunks(1000) {
            let have = self.how_it_has(&some.iter().map(|p| p.0).collect::<Vec<_>>())?;
            lost.extend(some.iter().zip(have).filter(|(_, h)| *h == Have::No).map(|(p, _)| p.1));
        }
        Ok(lost)
    }

    /// Something is wanted again, so the host shouldn't delete it. It is told at once if there is a connection, since
    /// this computer may be off for the next month.
    pub(crate) fn hold_on(&mut self) -> Result<()> {
        self.sorted_out = false;
        match self.sort_out() {
            Err(Fail::Crash) => Err(Fail::Crash),
            _ => Ok(()), // the next round does it again
        }
    }

    /// Removes every version of these files that isn't in use, which is all of them if the file is deleted. Or takes
    /// the last time back that this was done to them, for as long as the host still has them. It says how many
    /// versions it was.
    pub fn remove(&mut self, files: &[Id], gone: bool) -> Result<usize> {
        // Without a connection it can only go by the time.
        let lost = if gone { BTreeSet::new() } else { self.lost().unwrap_or_default() };
        let hidden = hidden(&self.state);
        let unseen: BTreeSet<Id> = hidden.iter().map(|h| h.1.id).collect();
        let these = files.iter().filter_map(|id| self.state.files.get(id));
        let last = these.flat_map(|f| f.versions.keys().filter_map(|v| f.removed_by(*v))).max();
        let mut list: BTreeSet<(Id, Id)> = BTreeSet::new();
        let mut hashes = BTreeSet::new();
        for (id, f) in files.iter().filter_map(|id| Some((*id, self.state.files.get(id)?))) {
            let living: BTreeSet<Id> = f.living().iter().map(|v| v.id).collect();
            let old = f.versions.values().filter(|v| v.content != Content::Deleted && !living.contains(&v.id));
            let fits = |v: &&Version| match f.removed(v.id) {
                Some(_) if f.removed_by(v.id) != last => false,
                None => gone,
                Some(when) => !gone && self.time < when + LEAVING, // after that the host has nothing left of it
            };
            for v in old.filter(fits).filter(|v| !lost.contains(&(id, v.id))) {
                list.insert((id, v.id));
                if let (Content::File(data), false) = (&v.content, unseen.contains(&v.id)) {
                    hashes.insert(data.hash);
                }
            }
        }
        // What stood for something else has the same in it, and would keep it there.
        let same = |v: &Version| matches!(&v.content, Content::File(f) if hashes.contains(&f.hash));
        list.extend(hidden.iter().filter(|(_, v)| same(v)).map(|(file, v)| (*file, v.id)));
        let when = self.time;
        self.state.counter = self.state.counter.saturating_add(1);
        let stamp = (self.state.counter, self.computer);
        let ops: Vec<Op> =
            list.iter().map(|&(file, version)| Op::Removed { file, version, stamp, when, gone }).collect();
        self.tell(&ops)?;
        self.hold_on()?;
        Ok(ops.len())
    }

    /// How much of its own row this computer has read back from the host.
    pub(crate) fn confirmed(&self) -> u64 {
        self.incoming.get(&self.computer).map_or(0, Incoming::used_to)
    }

    /// Long lists of operations went up as pieces. The journal still has them, so what the host lost can be
    /// sent again, and what it damaged can be said again.
    fn check_lists(&mut self) -> Result<()> {
        let (mut lists, mut replaced, mut at) = (Vec::new(), BTreeSet::new(), 0);
        for e in read_journal(&self.keep.entries()?).0 {
            match e.event {
                Event::Fresh { base, .. } | Event::Moved { base, .. } => {
                    (lists, replaced, at) = (Vec::new(), BTreeSet::new(), base);
                }
                Event::Own { record, ops, .. } => {
                    let p = record.get(HEAD..).and_then(Payload::read);
                    if let Some(Payload { instead, said }) = p {
                        replaced.extend(instead);
                        if let Said::Pieces(id, _) = said {
                            lists.push((at, id, ops));
                        }
                    }
                    at += record.len() as u64;
                }
                _ => {}
            }
        }
        for (at, id, ops) in lists.into_iter().filter(|l| !replaced.contains(&l.0)) {
            let key = list_key(self.root(), &id);
            let mut damaged = false;
            for part in ops.chunks(PIECE_ROOM) {
                let r = match self.part_from_afar(&key, &sha256(part)) {
                    Err(Fail::Lost(_)) => self.put_part(&key, part),
                    r => r.map(|_| ()),
                };
                match r {
                    Err(Fail::Lost(_)) => damaged = true,
                    r => r?,
                }
            }
            if damaged {
                let ops = read_ops(&ops).unwrap_or_default();
                self.record(&ops, vec![], true, Some(at))?;
            }
        }
        Ok(())
    }

    pub(crate) fn content_of(&self, file: Id, version: Id) -> Option<Content> {
        Some(self.state.files.get(&file)?.versions.get(&version)?.content.clone())
    }

    // ---- backups, and starting from the words -------------------------------------------------

    /// Everything known, and how far each computer's row had been read by then.
    fn make_backup(&mut self) -> Result<()> {
        let mut w = Writer::default();
        w.byte(1);
        let mut places = self.settled.clone();
        places.insert(self.computer, (self.unseen_from, self.end()));
        write_places(&mut w, &places);
        w.raw(&write_ops(&self.state.dump()));
        let whole = [&sha256(&w.0)[..], &w.0].concat();
        let parts: Vec<&[u8]> = whole.chunks(crypto::BACKUP_ROOM - 4).collect();
        let month = month(self.unseen_from);
        for attempt in 0..BACKUP_TRIES {
            if self.read_backup(self.generation, self.computer, month, attempt)?.is_some() {
                return Ok(()); // made before a restart
            }
            let mut taken = false;
            // The first piece goes last, so if it is there the backup is complete.
            for (i, part) in parts.iter().enumerate().rev() {
                let (name, key) = backup_piece(self.root(), self.computer, month, attempt, i as u32);
                let body = crypto::seal_salted(&key, &[&(parts.len() as u32).to_be_bytes(), *part].concat());
                self.point()?;
                if self.out.host.put_piece(name, &body)? == Put::Taken {
                    taken = true;
                    break;
                }
            }
            // It counts once the host has given it back.
            if !taken && self.read_backup(self.generation, self.computer, month, attempt)?.as_ref() == Some(&w.0) {
                return Ok(());
            }
        }
        Err(Fail::Host("the backup didn't arrive as it was sent".into()))
    }

    fn read_backup(&self, generation: u32, computer: u8, month: u64, attempt: u32) -> Result<Option<Vec<u8>>> {
        let mut whole = Vec::new();
        let (mut i, mut total) = (0, 1);
        while i < total {
            let (name, key) = backup_piece(&self.roots[generation as usize], computer, month, attempt, i);
            let part = self.out.host.get_piece(name)?.and_then(|b| crypto::open_salted(&key, &b));
            let Some(part) = part.filter(|p| p.len() >= 4) else { return Ok(None) };
            total = u32::from_be_bytes(part[..4].try_into().expect("four"));
            whole.extend_from_slice(&part[4..]);
            i += 1;
        }
        if whole.len() < 32 || sha256(&whole[32..])[..] != whole[..32] {
            return Ok(None);
        }
        Ok(Some(whole.split_off(32)))
    }

    /// Finds what the host has for these keys. True if some of it was damaged.
    pub(crate) fn bring_back(&mut self, first: u32) -> Result<bool> {
        // The newest one that is in use, by the marks. If a mark is lost, the key before says that it is over.
        let mut generation = first;
        if let Some(g) = in_use(&*self.out.host, &self.roots)?.iter().rposition(|used| *used) {
            let before = self.keys_before(&self.roots[g])?;
            let later = self.roots.split_off(g);
            self.roots.retain(|r| !before.contains(r));
            self.roots.extend(before);
            generation = self.roots.len() as u32;
            self.roots.extend(later);
        }
        let mut whole = self.read_generation(generation)?;
        while self.state.over && generation as usize + 1 < self.roots.len() {
            generation += 1;
            whole = self.read_generation(generation)?;
        }
        let clocks = usize::from(self.offset != Some(0)); // a note about those says nothing here
        let damaged = !self.spoiled.is_empty() || self.status.notes.len() > clocks;
        if !whole && generation > 0 {
            // Somebody began to use this one and didn't get to say everything. The rest is under the last one.
            let lanes = (self.incoming.clone(), self.settled.clone(), self.read.clone());
            let newest = std::mem::take(&mut self.state);
            for below in (0..generation).rev() {
                if self.read_generation(below)? {
                    break;
                }
            }
            self.state.over = false;
            self.state.cut = self.incoming.iter().map(|(&c, i)| (c, i.used_to())).filter(|c| c.1 > 0).collect();
            newest.dump().iter().for_each(|o| self.state.apply(o));
            (self.incoming, self.settled, self.read) = lanes;
            (self.generation, self.last_read) = (generation, None);
            self.forget_troubles();
        }
        let ops = write_ops(&self.state.dump());
        self.moved(0, 0, [0; 32], ops)?;
        Ok(damaged)
    }

    /// Whoever has a key can have those from before it, which older files are still sealed under. So they are at the
    /// host, sealed under that one, and only the newest has to be given.
    ///
    /// Two computers that came to this key on two hosts may each know some that the other doesn't, so there can be more than one list.
    fn keys_before(&self, root: &Key) -> Result<Vec<Key>> {
        let mut all: Vec<Key> = Vec::new();
        for n in 0..MARKS {
            let (name, key) = mark(root, n);
            let Some(body) = self.out.host.get_piece(name)? else {
                break;
            };
            let plain = crypto::open_salted(&key, &body).unwrap_or_default();
            for k in plain.strip_prefix(IN_USE).unwrap_or_default().as_chunks::<32>().0 {
                if !all.contains(k) && k != root {
                    all.push(*k);
                }
            }
        }
        Ok(all)
    }

    /// What was missing under one key says nothing about another.
    fn forget_troubles(&mut self) {
        self.claimed.clear();
        self.stuck.clear();
        self.say_again.clear();
        self.spoiled.clear();
        self.lost.clear();
        self.unread.clear();
        self.reported.clear();
        self.gaps.clear();
    }

    /// Forgets everything and reads one generation from the start: the newest backup of every computer, and
    /// the rows since. True if somebody has said everything in it, which is always the first thing they do.
    fn read_generation(&mut self, generation: u32) -> Result<bool> {
        (self.generation, self.computer, self.unseen_from) = (generation, 0, FIRST_DAY);
        (self.base, self.sent) = (0, 0);
        self.state = State::default();
        self.incoming.clear();
        self.settled.clear();
        self.forget_troubles();
        self.forked = false;
        (self.read, self.settled_read, self.last_read) = Default::default();
        self.looking = true;
        let r = self.read_all(generation);
        self.looking = false;
        r
    }

    fn read_all(&mut self, generation: u32) -> Result<bool> {
        let this_month = month(self.host_time()? / DAY);
        let mut names = Vec::new();
        for c in 1..=COMPUTERS {
            for m in month(FIRST_DAY)..=this_month {
                for a in 0..BACKUP_TRIES {
                    names.push((backup_piece(&self.roots[generation as usize], c, m, a, 0).0, (c, m, a)));
                }
            }
        }
        let mut there: BTreeMap<u8, Vec<(u64, u32)>> = BTreeMap::new();
        for some in names.chunks(8192) {
            let have = self.have(&some.iter().map(|n| n.0).collect::<Vec<_>>())?;
            for ((_, (c, m, a)), _) in some.iter().zip(have).filter(|(_, h)| *h) {
                there.entry(*c).or_default().push((*m, *a));
            }
        }
        let mut whole = false;
        let mut places: BTreeMap<u8, Place> = BTreeMap::new();
        for (c, mut backups) in there {
            backups.sort_unstable();
            for (m, a) in backups.into_iter().rev() {
                let b = self.read_backup(generation, c, m, a)?;
                let Some((rows, ops)) = b.as_deref().and_then(parse_backup) else {
                    self.note(format!("a backup of computer {c} is damaged, so an older one is used"));
                    continue;
                };
                self.learn(ops);
                whole = true;
                for (c, place) in rows {
                    let p = places.entry(c).or_insert(place);
                    if (place.1, place.0) > (p.1, p.0) {
                        *p = place;
                    }
                }
                break;
            }
        }
        for c in 1..=COMPUTERS {
            self.read_from(c, places.get(&c).copied().unwrap_or((FIRST_DAY, 0)));
        }
        self.receive()?;
        Ok(whole || self.incoming.values().any(|i| i.used_to() > 0))
    }

    /// A number under this key, and where to begin in its row. It is one that nobody has used, or if there is none
    /// left, that of the computer that has been gone the longest.
    fn free_number(&mut self) -> Result<Option<(u8, u64)>> {
        let today = self.time / DAY;
        // If the host's clock is behind, others may have written in days that aren't here yet. Whoever took one of
        // their numbers would write over what they said, so this looks as far ahead as either clock says, and much
        // further if they don't agree.
        let far = if self.offset == Some(0) { LATER } else { FAR };
        let last = ((self.out.clock)() / DAY).clamp(today, today + 4000) + far;
        let (mut free, mut used) = (Vec::new(), Vec::new());
        for c in 1..=self.out.numbers.min(COMPUTERS) {
            if c == self.computer {
                continue;
            }
            if self.incoming.get(&c).is_some_and(|i| i.top() > 0) {
                used.push(c);
                continue;
            }
            let lanes: Vec<(Name, u32)> = (FIRST_DAY..=last).map(|d| (self.lane(c, d).name, 0)).collect();
            let backups: Vec<Name> = (month(FIRST_DAY)..=month(last))
                .flat_map(|m| (0..BACKUP_TRIES).map(move |a| (m, a)))
                .map(|(m, a)| backup_piece(self.root(), c, m, a, 0).0)
                .collect();
            let mut written = self.have(&backups)?.contains(&true);
            for some in lanes.chunks(4096) {
                written = written || self.out.host.get_blocks(some)?.lanes.iter().any(|l| !l.is_empty());
            }
            if !written {
                free.push(c);
                if free.len() == 8 {
                    break;
                }
            }
        }
        if free.is_empty() {
            return self.quiet_number(&used);
        }
        let mut pick = [0];
        (self.out.random)(&mut pick);
        Ok(Some((free[pick[0] as usize % free.len()], 0)))
    }

    /// Everything that was said under it has to be known here, as nobody can say it again after this.
    fn quiet_number(&self, used: &[u8]) -> Result<Option<(u8, u64)>> {
        let today = self.time / DAY;
        let mut last = self.last_heard();
        last.retain(|c, _| used.contains(c));
        last.retain(|_, when| *when / DAY + QUIET <= today);
        let mut quiet: Vec<(u64, u8, u64)> = Vec::new();
        for (&c, i) in self.incoming.iter().filter(|(c, _)| used.contains(c)) {
            let whole = i.clean()
                && self.claimed.get(&c).is_none_or(|n| n.0 <= i.used_to())
                && !self.lost.keys().any(|l| l.0 == c);
            if let Some(when) = last.get(&c).filter(|_| whole) {
                quiet.push((*when, c, i.used_to()));
            }
        }
        quiet.sort_unstable();
        for (_, c, end) in quiet {
            // What was read last may be a while ago.
            let days = today.saturating_sub(QUIET + EARLIER)..=today + LATER;
            let new = |d: u64| (self.lane(c, d).name, self.read.get(&(c, d)).copied().unwrap_or(0));
            let new: Vec<(Name, u32)> = days.map(new).collect();
            if self.out.host.get_blocks(&new)?.lanes.iter().all(|l| l.is_empty()) {
                return Ok(Some((c, end + APART)));
            }
        }
        Ok(None)
    }

    /// When each computer last said or did something, as far as it is known here.
    fn last_heard(&self) -> BTreeMap<u8, u64> {
        let mut last = self.last_blocks();
        for c in self.incoming.keys() {
            last.entry(*c).or_default();
        }
        for v in self.state.files.values().flat_map(|f| f.versions.values()) {
            let l = last.entry(v.stamp.1).or_default();
            *l = v.when.max(*l);
        }
        last
    }

    /// Takes a number and tells everything under it.
    pub(crate) fn start_fresh(&mut self) -> Result<()> {
        self.is_ours()?;
        let (computer, base) = self.free_number()?.unwrap_or((0, 0));
        self.put_mark()?;
        let remover = self.new_remover()?;
        self.write_event(Event::Fresh { computer, base, remover })?;
        self.begin(computer, base, remover)
    }

    /// Nothing is written if the random source doesn't work, since a lane that begins can't get another one later.
    fn new_remover(&mut self) -> Result<Key> {
        let (one, two) = drawn(&mut self.out.random).map_err(Fail::Disk)?;
        Ok(th("allodial-suite/v0/remover", &[&one, &two]))
    }

    fn begin(&mut self, computer: u8, base: u64, remover: Key) -> Result<()> {
        (self.sorted_out, self.caught_up) = (false, true);
        self.newly = Some(if self.copied { (0, 0) } else { std::mem::take(&mut self.named) });
        (self.computer, self.base, self.remover) = (computer, base, remover);
        self.own.clear();
        self.own_starts.clear();
        (self.sent, self.day, self.number) = (base, self.time / DAY, 0);
        self.rewound = (u64::MAX, 0);
        if computer > 0 {
            self.read_from(computer, (self.unseen_from, base));
            self.claimed.remove(&computer);
            self.gaps.remove(&computer);
        }
        self.save_places()?;
        if computer > 0 {
            // If this doesn't get through, the next round starts with it.
            let r = self.say_everything().and_then(|()| self.introduce());
            self.keep_going(r, "telling everything again")?;
        }
        self.save_places()
    }

    /// Leaves something at the host that says this generation of the key is in use, with the keys from before.
    pub(crate) fn put_mark(&mut self) -> Result<()> {
        self.point()?;
        let what = [IN_USE, &self.roots[..self.generation as usize].concat()].concat();
        let (name, key) = mark(self.root(), 0);
        self.out.host.put_piece(name, &crypto::seal_salted(&key, &what)).map(|_| ())
    }

    /// The same, and adds another list if the one that is there lacks a key. Beside that it says of every key from before that it is over, for
    /// those who come from another host and still have one of them.
    fn put_marks(&mut self) -> Result<()> {
        for i in 0..self.generation as usize {
            self.point()?;
            put_over(&*self.out.host, &self.roots[i])?;
        }
        self.put_mark()?;
        for n in 1..MARKS {
            let there = self.keys_before(self.root())?;
            let lacks: Vec<Key> =
                self.roots[..self.generation as usize].iter().filter(|k| !there.contains(*k)).copied().collect();
            if lacks.is_empty() {
                return Ok(());
            }
            let (name, key) = mark(self.root(), n);
            self.point()?;
            self.out.host.put_piece(name, &crypto::seal_salted(&key, &[IN_USE, &lacks.concat()].concat()))?;
        }
        Err(Fail::Host("has something else in the place where Drive notes the keys from before".into()))
    }

    /// After a laptop was stolen: everything new goes under a later key, which isn't on any computer yet. What the thief
    /// could already read stays readable to them. `roots` has the key in use and then the later ones. If another
    /// computer has moved already this follows it, and otherwise it goes to the last of them.
    ///
    /// The first computer to move says so under the old key, and under the new one how much of each old row
    /// counts. Those that follow bring what they said themselves, and of the others only what counts.
    pub fn next_generation(&mut self, roots: &[Key]) -> Result<()> {
        self.next_generation_and(roots, None)
    }

    /// How many of these to go on with, if every later key is at hand and nobody knows which of them another computer has taken. It is one at a
    /// time. Only if this computer was off for so long that the host has forgotten the key here, it is up to the first one that the host knows.
    pub fn one_at_a_time(&self, later: &[Key]) -> Result<usize> {
        if matches!(self.out.host.have(&[]), Err(Fail::Stranger(_))) {
            for (i, root) in later.iter().enumerate().skip(1) {
                match self.host_for(&self.at, root)?.have(&[]) {
                    Err(Fail::Stranger(_)) => {}
                    r => return r.map(|_| i + 1),
                }
            }
        }
        Ok(later.len().min(2))
    }

    /// The same as `next_generation`. `after` is the key that comes after the last of these, if it is at hand. The host learns its id in the same go, since
    /// nobody has it later, and whoever steals this computer then could name one of their own.
    ///
    /// If the host expects somebody else's key already, nothing there can be changed any more, and nothing is said there. The files can go to
    /// another host then. If that is the one to be used by now, this goes there under the new key. Only a key that somebody has just given may
    /// do that, and none that is written down here.
    pub fn next_generation_and(&mut self, roots: &[Key], after: Option<&Key>) -> Result<()> {
        let Some(at) = roots.iter().position(|r| r == self.root()) else {
            return Err(Fail::Disk("this isn't the key that this folder was set up with".into()));
        };
        let later = &roots[at + 1..];
        let last = later.last().ok_or_else(|| Fail::Disk("there is no key after this one".into()))?;
        self.let_in_by(later)?;
        if let Some(why) = self.is_taken(later)? {
            return match self.is_elsewhere() {
                true => self.leave_to(last, after),
                false => Err(Fail::Taken(why.into())),
            };
        }
        self.moves_first = true;
        let r = self.say_it_is_over();
        self.moves_first = false;
        r?;
        // Only now, as somebody else may have moved a moment ago.
        let new = in_use(&*self.out.host, later)?.iter().rposition(|used| *used).map_or(last, |i| &later[i]);
        let after = after.filter(|_| new == last);
        let host = self.host_of_next(later, new)?;
        let mut read: BTreeMap<u8, u64> = self.incoming.iter().map(|(&c, i)| (c, i.used_to())).collect();
        read.insert(self.computer, self.end());
        read.retain(|_, n| *n > 0);

        let before = self.before();
        self.forget_later();
        self.out.host = host;
        match self.cross_over(new, &before.state, Some(read), after) {
            Ok((computer, base, remover)) => self.begin(computer, base, remover),
            Err(e) => {
                self.back_to(before);
                Err(e)
            }
        }
    }

    /// Whether the host has a place under this key or the next, and expects a key that is none of these. A thief may have been faster. It is
    /// asked before anything is said about it, so that everything can go on as it was.
    fn is_taken(&self, later: &[Key]) -> Result<Option<&'static str>> {
        match self.out.host.next_key(&place_id(&later[0], &self.at)) {
            Ok(()) => return Ok(None),
            Err(Fail::Closed(_)) => {}
            Err(Fail::Stranger(_)) => return Ok(Some("doesn't know your key any more")),
            Err(e) => return Err(e),
        }
        for root in later {
            match self.host_for(&self.at, root)?.have(&[]) {
                Err(Fail::Stranger(_)) => {}
                r => return r.map(|_| None),
            }
        }
        Ok(Some("expects a key that isn't yours, so somebody who has your key was there first"))
    }

    /// Leaves a host that can't be taken back, for the one that is to be used by now, and changes the key on the way. What can still be had is
    /// brought along. This is one entry in the notes, and until it is there it can be done again.
    ///
    /// If the new key is in use there already, the first computer has decided what counts. The others didn't read as far as that one did, so
    /// of what they heard from others nothing counts any more. Whoever said it brings it.
    fn leave_to(&mut self, new: &Key, after: Option<&Key>) -> Result<()> {
        let at = self.door.which();
        let there = self.host_for(&at, new)?;
        // Whoever has the place can say that there is more to come, and that must not keep anybody here.
        let reads = match self.read_to_the_end() {
            Err(Fail::Stranger(_)) => false,
            Err(e) if !matches!(e, Fail::Host(_) | Fail::Closed(_) | Fail::Full(_) | Fail::Lost(_)) => return Err(e),
            _ => true,
        };
        let missing = self.copy_pieces(!reads, &*there)?;
        let before = self.before();
        self.forget_later();
        self.at = at;
        self.out.host = there;
        (self.time, self.offset, self.was_astray, self.astray) = (0, None, false, false);
        match self.cross_over(new, &before.state, None, after) {
            Ok((computer, base, remover)) => {
                self.arrive(&missing);
                self.begin(computer, base, remover)
            }
            Err(e) => {
                self.back_to(before);
                Err(e)
            }
        }
    }

    /// What was true at the host before belongs to that one.
    fn arrive(&mut self, missing: &[(Id, Id)]) {
        (self.forked, self.copied, self.over_at) = (false, false, None);
        (self.lists_checked, self.checked_day, self.tidied, self.backup) = (false, 0, 0, None);
        self.lacking = missing.iter().map(|v| (*v, 0)).collect();
        self.looked_through = 0;
    }

    /// All that changes on the way to another key or host, for going back if that doesn't work.
    fn before(&self) -> Before {
        Before {
            key: (self.computer, self.generation, self.roots.clone()),
            state: self.state.clone(),
            host: (self.at, self.out.host.clone()),
            row: (self.own.clone(), self.own_starts.clone(), self.sent, self.day, self.number, self.base),
            lanes: (self.incoming.clone(), self.settled.clone(), self.unseen_from, self.claimed.clone()),
            blocks: (self.read.clone(), self.settled_read.clone()),
            clocks: (self.time, self.offset, self.was_astray, self.astray),
        }
    }

    fn back_to(&mut self, b: Before) {
        (self.computer, self.generation, self.roots) = b.key;
        self.state = b.state;
        (self.at, self.out.host) = b.host;
        (self.own, self.own_starts, self.sent, self.day, self.number, self.base) = b.row;
        (self.incoming, self.settled, self.unseen_from, self.claimed) = b.lanes;
        (self.read, self.settled_read, self.last_read) = (b.blocks.0, b.blocks.1, None);
        (self.time, self.offset, self.was_astray, self.astray) = b.clocks;
    }

    /// The host may not let the key in use in any more, a month after another computer has moved to the next one. That one can read
    /// the rest of what was said under this one.
    fn let_in_by(&mut self, later: &[Key]) -> Result<()> {
        if !matches!(self.out.host.have(&[]), Err(Fail::Stranger(_))) {
            return Ok(());
        }
        for root in later.iter().rev() {
            let host = self.host_for(&self.at, root)?;
            if !matches!(host.have(&[]), Err(Fail::Stranger(_))) {
                self.out.host = host;
                return Ok(());
            }
        }
        Ok(())
    }

    /// Gives the place at the host to the next key. If the host expects one that comes before that, it goes to each in turn.
    fn host_of_next(&mut self, later: &[Key], new: &Key) -> Result<Arc<dyn Host>> {
        let (mut host, mut by) = (self.out.host.clone(), None);
        for root in later {
            let id = place_id(root, &self.at);
            let mut r = host.next_key(&id);
            if let (Err(Fail::Closed(_)), Some(key)) = (&r, by) {
                // That one was only expected so far. With the first thing that it stores it has the place, and can say who comes next.
                self.point()?;
                match put_over(&*host, key) {
                    Ok(()) | Err(Fail::Closed(_)) => {}
                    Err(e) => return Err(e),
                }
                r = host.next_key(&id);
            }
            match r {
                Ok(()) | Err(Fail::Closed(_)) => {}
                Err(e) => return Err(e),
            }
            let next = self.host_for(&self.at, root)?;
            match next.have(&[]) {
                Ok(_) => (host, by) = (next, Some(root)),
                Err(Fail::Stranger(_)) => {}
                Err(e) => return Err(e),
            }
            if root == new {
                break;
            }
        }
        let host = self.host_for(&self.at, new)?;
        host.have(&[]).map(|_| host)
    }

    /// Returns once the host has given it back, so whoever writes under the old key after that can know.
    fn say_it_is_over(&mut self) -> Result<()> {
        for _ in 0..50 {
            self.receive()?;
            if self.last_read.is_none() {
                continue; // it has just taken a new number, and has yet to read what was said under the old one
            }
            if !self.state.over && self.computer == 0 {
                // The others wouldn't hear of it, and what they say from now on would be lost.
                let why = "computer numbers of this key are in use, so another computer has to change the key first";
                return Err(Fail::Host(format!("all {COMPUTERS} {why}")));
            }
            if !self.state.over {
                self.tell(&[Op::Over])?;
            }
            let me = self.incoming.get(&self.computer).map_or(0, Incoming::used_to);
            if me >= self.may_say() || self.over_at.is_none() {
                return Ok(()); // or another computer has said it
            }
            while self.unsent() > 0 && !self.forked {
                self.tick()?;
            }
        }
        Err(Fail::Host("doesn't give back what it was given".into()))
    }

    /// `read` is how far the rows of the others were read under the key before, if those are at the same host.
    fn cross_over(
        &mut self,
        new: &Key,
        mine: &State,
        read: Option<BTreeMap<u8, u64>>,
        after: Option<&Key>,
    ) -> Result<(u8, u64, Key)> {
        let begun = read.is_none() && in_use(&*self.out.host, &[*new])? == [true];
        let before = self.roots.len() - 1;
        // There may have been others in between, and files that are sealed under them.
        let between = self.keys_before(new)?;
        self.roots.extend(between.into_iter().filter(|k| !self.roots.contains(k)).collect::<Vec<_>>());
        self.roots.push(*new);
        self.read_generation(self.roots.len() as u32 - 1)?;
        let there = std::mem::take(&mut self.state);
        let (mut all, cut) = match read {
            None if begun => (self.what_counts(mine, &BTreeMap::new())?, there.cut.clone()),
            None => (mine.clone(), BTreeMap::new()),
            Some(read) if there.cut.is_empty() => (mine.clone(), read),
            Some(_) => (self.what_counts(mine, &there.cut)?, there.cut.clone()),
        };
        (all.over, all.cut) = (false, cut);
        there.dump().iter().for_each(|o| all.apply(o));
        self.state = all;
        let none = || Fail::Host(format!("all {COMPUTERS} computer numbers of the next key are in use"));
        let ((computer, base), remover) = (self.free_number()?.ok_or_else(none)?, self.new_remover()?);
        self.put_marks()?;
        // A computer that comes later finds the older files by this alone. If something else is there, nothing goes over.
        if !self.keys_before(new)?.contains(&self.roots[before]) {
            return Err(Fail::Host("has something else in the place where Drive notes the keys from before".into()));
        }
        if let Some(after) = after {
            self.point()?;
            // The marks have shown the host that this key has the place now. If it expects one already, another computer has said so.
            match self.out.host.next_key(&place_id(after, &self.at)) {
                Ok(()) | Err(Fail::Closed(_)) => {}
                Err(e) => return Err(e),
            }
        }
        self.point()?;
        self.keep.keys(&self.roots)?;
        let ops = write_ops(&self.state.dump());
        self.moved(computer, base, remover, ops)?;
        self.over_at = None;
        Ok((computer, base, remover))
    }

    fn moved(&mut self, computer: u8, base: u64, remover: Key, ops: Vec<u8>) -> Result<()> {
        let (host, key, generation) = (self.at, which(self.root()), self.generation);
        self.write_event(Event::Moved { host, key, generation, computer, base, remover, ops })
    }

    // ---- going to another host ----------------------------------------------------------------

    /// Whether the notes belong to another host than the one that is to be used by now. It is still the old one until `go_to`.
    pub fn is_elsewhere(&self) -> bool {
        self.at != self.door.which()
    }

    /// The host that the notes belong to.
    pub fn at(&self) -> Name {
        self.at
    }

    /// How to find the host where another computer says the files are by now. A stolen computer could say so too, so somebody has to agree
    /// before anything goes there.
    pub fn gone_on(&self) -> Option<&str> {
        // The host on this computer is nobody else's, so nobody could have gone on from there.
        let (_, host, code) = self.state.at.as_ref().filter(|_| self.at != [0; 32])?;
        (*host != self.at && !code.is_empty() && !self.is_elsewhere()).then_some(code)
    }

    /// Tells those who are still at the old host where the files are now. A host that takes nothing new doesn't keep anybody from leaving.
    fn say_where(&mut self, to: Name) -> Result<()> {
        let Some(code) = self.door.way().filter(|_| self.computer != 0 && !self.forked) else { return Ok(()) };
        let mut said = Ok(());
        if self.state.at.as_ref().is_none_or(|a| a.1 != to) {
            let stamp = (self.state.counter.saturating_add(1), self.computer);
            said = self.tell(&[Op::At { stamp, host: to, code }]);
        }
        while said.is_ok() && self.unsent() > 0 && !self.forked {
            said = self.tick();
        }
        match said {
            Err(Fail::Host(_) | Fail::Full(_) | Fail::Closed(_) | Fail::Stranger(_)) => Ok(()),
            r => r,
        }
    }

    /// Goes over if that is needed.
    pub(crate) fn follow(&mut self) -> Result<()> {
        match self.is_elsewhere() {
            true => self.go_to(self.door.is_gone(&self.at)).map(|_| ()),
            false => Ok(()),
        }
    }

    /// Takes everything from the host the notes belong to over to the one that is to be used by now. Others may have done so already, or have
    /// files of their own there under this key. It is all put together, and nothing at the old host is changed. If that is gone for good, this
    /// brings what is known here.
    ///
    /// The pieces go first. Then one entry in the notes counts for all of it, and after that everything is said under a number that is
    /// free there. If it stops before that entry, the notes still belong to the old host and it is done again.
    ///
    /// Gives the versions of which the new host doesn't have everything, since the old one didn't either.
    pub fn go_to(&mut self, gone: bool) -> Result<Vec<(Id, Id)>> {
        let at = self.door.which();
        let new = self.host_for(&at, self.root())?;
        if !gone {
            self.read_to_the_end()?;
        }
        if self.state.over {
            let why = "has to wait. Another computer uses the next key by now, so this one has to change to that first";
            return Err(Fail::Host(why.into()));
        }
        let missing = self.copy_pieces(gone, &*new)?;
        if !gone {
            self.say_where(at)?;
        }

        let before = self.before();
        self.at = at;
        self.out.host = new;
        (self.time, self.offset, self.was_astray, self.astray) = (0, None, false, false);
        match self.join(&before.state, before.key.0 > 0) {
            Ok((computer, base, remover)) => {
                self.arrive(&missing);
                self.begin(computer, base, remover)?;
                Ok(missing)
            }
            Err(e) => {
                self.back_to(before);
                Err(e)
            }
        }
    }

    /// Says by name which files the host doesn't have whole. The other computers are asked for them once a day. It ends when one of them has
    /// sent it, or when a person deletes the file. A folder doesn't need this, since it says so about each file that it can't bring.
    pub(crate) fn name_what_is_lacking(&mut self) -> Result<()> {
        for v in std::mem::take(&mut self.needs) {
            self.lacking.entry(v).or_insert(self.time); // another one has asked just now
        }
        if self.lacking.is_empty() {
            return Ok(());
        }
        let (mut left, mut names) = (BTreeMap::new(), Vec::new());
        for (path, w) in self.state.layout() {
            let Content::File(f) = &w.content else { continue };
            let those: Vec<_> = w.covers.iter().filter_map(|c| Some((*c, *self.lacking.get(c)?))).collect();
            let Some(key) = file_key(&self.roots, f.sealed).filter(|_| !those.is_empty()) else { continue };
            let pieces: Vec<Name> = f.parts.iter().map(|h| crypto::piece_name(&key, h)).collect();
            for some in pieces.chunks(1000) {
                if self.have(some)?.contains(&false) {
                    left.extend(those);
                    names.push(String::from_utf8_lossy(&path).into_owned());
                    break;
                }
            }
        }
        let mut ask = Vec::new();
        // Without a number nothing can be said.
        for (&(file, version), asked) in left.iter_mut().filter(|(_, t)| self.computer != 0 && self.time >= **t + DAY) {
            ask.push(Op::Need { file, version });
            *asked = self.time;
        }
        self.tell(&ask)?;
        self.lacking = left;
        let which = match &names[..] {
            [] => return Ok(()),
            [n] => format!("“{n}” isn’t whole"),
            [n, m] => format!("“{n}” and “{m}” aren’t whole"),
            [n, more @ ..] => format!("“{n}” and {} more files aren’t whole", more.len()),
        };
        let them = if names.len() == 1 { "it" } else { "them" };
        self.note(format!(
            "{which}, and no computer has sent what is missing yet. One that is off may have it. If none does, delete {them}"
        ));
        Ok(())
    }

    /// Reads what the others said there last.
    fn read_to_the_end(&mut self) -> Result<()> {
        for _ in 0..50 {
            self.receive()?;
            if self.last_read.is_none() {
                continue; // it has just taken a new number, and has yet to read what was said under the old one
            }
            return match self.incomplete() {
                true => Err(Fail::Host("doesn't give everything yet that another computer said".into())),
                false => Ok(()),
            };
        }
        Err(Fail::Host("doesn't give back what it was given".into()))
    }

    /// Every piece that a file was ever made of, with the version it is for. Then the versions that somebody removed or that were only saved in
    /// the middle of writing, and the ones whose key isn't here.
    #[allow(clippy::type_complexity)]
    pub fn all_pieces(&self) -> (Vec<(Seal, [u8; 32], (Id, Id))>, BTreeSet<(Id, Id)>, BTreeSet<(Id, Id)>) {
        let (mut all, mut brief, mut missing) = (Vec::new(), BTreeSet::new(), BTreeSet::new());
        for (&id, f) in &self.state.files {
            let next = f.next();
            for v in f.versions.values() {
                let Content::File(data) = &v.content else { continue };
                if f.removed(v.id).is_some() || f.goes_on_to(&next, v.id).is_some() {
                    brief.insert((id, v.id));
                }
                match file_key(&self.roots, data.sealed) {
                    Some(key) => all.extend(data.parts.iter().map(|h| (key, *h, (id, v.id)))),
                    None => _ = missing.insert((id, v.id)),
                }
            }
        }
        (all, brief, missing)
    }

    /// Which files this host doesn't have whole, by path.
    pub fn lacking_at(&self, host: &dyn Host) -> Result<Vec<String>> {
        let (mut names, mut whose, mut lacking) = (Vec::new(), Vec::new(), BTreeSet::new());
        for (path, w) in self.state.layout() {
            let Content::File(f) = &w.content else { continue };
            let path = String::from_utf8_lossy(&path).into_owned();
            let Some(key) = file_key(&self.roots, f.sealed) else {
                lacking.insert(path);
                continue;
            };
            names.extend(f.parts.iter().map(|h| crypto::piece_name(&key, h)));
            whose.resize(names.len(), path);
        }
        for (names, whose) in names.chunks(1000).zip(whose.chunks(1000)) {
            let have = host.have(names)?;
            if have.len() != names.len() {
                return Err(Fail::Host("answered something else".into()));
            }
            lacking.extend(have.iter().zip(whose).filter(|(h, _)| **h == Have::No).map(|(_, p)| p.clone()));
        }
        Ok(lacking.into_iter().collect())
    }

    /// Brings the pieces over that the new host doesn't have, as they are. Gives the versions that neither of them has whole, except old ones
    /// that somebody removed and those that were only saved in the middle of writing. If the old one is gone, there can still be copies here.
    fn copy_pieces(&mut self, gone: bool, new: &dyn Host) -> Result<Vec<(Id, Id)>> {
        let (all, brief, mut missing) = self.all_pieces();
        for some in all.chunks(1000) {
            let names: Vec<Name> = some.iter().map(|(key, hash, _)| crypto::piece_name(key, hash)).collect();
            let have = new.have(&names)?;
            if have.len() != names.len() {
                return Err(Fail::Host("answered something else".into()));
            }
            for ((name, (key, hash, whose)), _) in names.iter().zip(some).zip(have).filter(|(_, h)| *h == Have::No) {
                self.point()?;
                let body = match self.out.host.get_piece(*name) {
                    Err(_) if gone => None,
                    b => b?,
                };
                // Whoever stores a damaged one keeps the good one from ever getting there.
                let good = body.filter(|b| crypto::open_piece(key, hash, b).is_some());
                if good.map(|b| new.put_piece(*name, &b)).transpose()? != Some(Put::Stored) {
                    missing.insert(*whose);
                }
            }
        }
        Ok(missing.difference(&brief).copied().collect())
    }

    /// Reads what is there under this key and puts it together with what is known here.
    fn join(&mut self, mine: &State, numbered: bool) -> Result<(u8, u64, Key)> {
        let (root, n) = (*self.root(), self.generation as usize);
        let used = in_use(&*self.out.host, &self.roots[..=n])?;
        if !used[n] && used.contains(&true) {
            let why = "has files under the key from before this one. Change the key on a computer that uses that server first";
            return Err(Fail::Host(why.into()));
        }
        if self.have(&[mark(&root, OVER).0])?[0] {
            return Err(Fail::Host("has these files under a later key. Change the key here first".into()));
        }
        let mut roots = self.keys_before(&root)?;
        roots.extend(self.roots[..n].iter().filter(|k| !roots.contains(k)).copied().collect::<Vec<_>>());
        roots.push(root);
        self.roots = roots;
        self.read_generation(self.roots.len() as u32 - 1)?;
        if self.state.over {
            return Err(Fail::Host("has these files under a later key. Change the key here first".into()));
        }
        let there = std::mem::take(&mut self.state);
        // How much of the rows under the last key counts is about the rows at that host.
        let mut all = State { cut: there.cut.clone(), ..mine.clone() };
        let there = there.dump();
        there.iter().for_each(|o| all.apply(o));
        let ops = write_ops(&all.dump());
        self.state = all;
        // Whoever only looks and knows nothing new needs no number.
        let news = ops != write_ops(&there);
        let (mut number, mut remover) = ((0, 0), [0; 32]);
        if news || numbered {
            number = self.free_number()?.unwrap_or((0, 0));
            remover = self.new_remover()?;
        }
        if news && number.0 == 0 {
            return Err(Fail::Host(format!("all {COMPUTERS} computer numbers of this key are in use there")));
        }
        self.put_marks()?;
        self.point()?;
        self.keep.keys(&self.roots)?;
        self.moved(number.0, number.1, remover, ops)?;
        Ok((number.0, number.1, remover))
    }

    /// What was said here, and of the others what they said before the first computer moved.
    fn what_counts(&self, mine: &State, cut: &BTreeMap<u8, u64>) -> Result<State> {
        let mut state = State::default();
        for e in read_journal(&self.keep.entries()?).0 {
            let ops = match e.event {
                Event::Moved { ops, .. } => {
                    state = State::default();
                    ops
                }
                Event::Own { again: false, ops, .. } | Event::Also { ops } => ops,
                Event::Got { computer, to, ops } if to <= cut.get(&computer).copied().unwrap_or(0) => ops,
                _ => continue,
            };
            read_ops(&ops).unwrap_or_default().iter().for_each(|o| state.apply(o));
        }
        state.twins_come_back();
        // Somebody here may have worked on a file that another computer had named too late to count. Their work
        // stays, so it needs a name.
        let nameless: Vec<Id> = state.files.iter().filter(|(_, f)| f.place.is_none()).map(|(id, _)| *id).collect();
        for file in nameless {
            if let Some((&(stamp, ref path), &when)) = mine.files.get(&file).and_then(|f| f.places.last_key_value()) {
                state.apply(&Op::Place { file, stamp, when, path: path.clone() });
            }
        }
        Ok(state)
    }

    // ---- for the person -----------------------------------------------------------------------

    pub fn history(&self, path: &[u8]) -> Vec<(Id, Version)> {
        history(&self.state, path)
    }

    /// Somebody may have removed an old version for good without this computer knowing yet, so the host is asked. One that
    /// was only saved in the middle of writing isn't there for long, so without an answer it can't be had.
    pub(crate) fn still_there(&self, file: Id, version: Id, content: &Content) -> Result<()> {
        let Content::File(data) = content else { return Ok(()) };
        let f = &self.state.files[&file];
        let brief = f.goes_on_to(&f.next(), version).is_some();
        let proofs: Vec<Proof> = data.parts.iter().filter_map(|h| file_proof(&self.roots, data.sealed, h)).collect();
        for some in proofs.chunks(1000) {
            // It is held first, so another computer that lets it go right now comes too late.
            let held = self.out.host.leave(some, false);
            match held.and_then(|()| self.how_it_has(&some.iter().map(Proof::name).collect::<Vec<_>>())) {
                Ok(h) if h.contains(&Have::No) => {
                    return Err(Fail::Lost("doesn't have that version any more".into()));
                }
                Err(e) if brief => return Err(e),
                _ => {}
            }
        }
        Ok(())
    }

    /// Puts an old version back as the newest one. The one it replaces stays in the history.
    pub fn restore(&mut self, file: Id, version: Id) -> Result<()> {
        let there = self.state.files.get(&file).is_some_and(|f| f.removed(version).is_none());
        let content = self.content_of(file, version).filter(|_| there);
        let content = content.ok_or_else(|| Fail::Disk("there is no such version".into()))?;
        self.still_there(file, version, &content)?;
        let heads = self.state.files[&file].heads().map(|v| v.id).collect();
        let op = self.version_of(file, heads, content);
        self.tell(&[op])?;
        self.hold_on()
    }

    /// Puts everything back to how it was here at a moment, for when a thief or a program ruined it. It goes by
    /// what this computer knew then, so it doesn't matter what others say about the time.
    pub fn rewind(&mut self, when: u64) -> Result<usize> {
        let mut events = read_journal(&self.keep.entries()?).0;
        // The host's clock may have been wrong for a while, so the order counts more than the times.
        events.truncate(events.iter().rposition(|e| e.at <= when).map_or(0, |i| i + 1));
        let mut then = if events.is_empty() {
            // This computer wasn't there yet, so the times in the versions have to do.
            let mut then = self.state.clone();
            for f in then.files.values_mut() {
                f.forget_after(when);
            }
            then
        } else {
            replay(events)
        };
        loop {
            let ops = then.settle(self.computer, self.time); // both sides of a conflict come back
            if ops.is_empty() {
                break;
            }
            ops.iter().for_each(|o| then.apply(o));
        }
        let missing = self.lost()?;
        let (mut back, mut kept) = (Vec::new(), Vec::new());
        // Something that was here then may not have counted any more after the key was changed.
        let nothing = Default::default();
        let all: BTreeSet<&Id> = self.state.files.keys().chain(then.files.keys()).collect();
        for id in all {
            let f = self.state.files.get(id).unwrap_or(&nothing);
            let was = then.files.get(id);
            let old = f.versions.keys().filter(|v| was.is_none_or(|w| w.removed(**v).is_none()));
            let old = old.filter(|v| !missing.contains(&(*id, **v)));
            for version in old.filter(|v| f.removed(**v).is_some_and(|at| self.time < at + LEAVING)) {
                kept.push((*id, *version));
            }
            // Without a name nobody saw it, even if what is in it had arrived already.
            let was = was.filter(|w| w.place.is_some());
            let mut content = was.and_then(|w| w.living().first().map(|v| (v.id, v.content.clone())));
            let lost = |c: &(Id, Content)| {
                missing.contains(&(*id, c.0)) || f.removed(c.0).is_some() && !kept.contains(&(*id, c.0))
            };
            // If it was only saved in the middle of writing it may be gone by now. Then it is the last one before it.
            while let Some((version, _)) = content.as_ref().filter(|c| matches!(c.1, Content::File(_)) && lost(c)) {
                let before = f.versions.get(version).filter(|v| v.goes_on && v.parents.len() == 1);
                let Some(v) = before.and_then(|v| f.versions.get(&v.parents[0])) else {
                    break;
                };
                content = Some((v.id, v.content.clone()));
            }
            if content.as_ref().is_some_and(|c| c.1 != Content::Folder && lost(c)) {
                continue; // it was removed for good, and there is nothing left of it
            }
            // The pieces may have been sealed again since.
            let content = content.map_or(Content::Deleted, |(v, c)| self.content_of(*id, v).unwrap_or(c));
            let heads: Vec<&Version> = f.heads().collect();
            let version = match heads.is_empty() {
                true => content != Content::Deleted,
                false => heads.iter().any(|h| !h.content.same(&content)),
            };
            let place = was.and_then(|w| w.place.as_ref()).map(|p| p.1.clone());
            let place = place.filter(|p| content != Content::Deleted && f.place.as_ref().map(|q| &q.1) != Some(p));
            if version || place.is_some() {
                back.push((*id, version.then(|| (heads.iter().map(|h| h.id).collect::<Vec<_>>(), content)), place));
            }
        }
        let (n, mut ops) = (back.len(), Vec::new());
        // A thief could have chosen a shorter time.
        let long = |days| if days == FOREVER { u32::MAX } else { days };
        if long(then.keeps()) > long(self.state.keeps()) {
            let stamp = (self.state.counter.saturating_add(1), self.computer);
            ops.push(Op::Keep { stamp, days: then.keeps() });
        }
        for (file, version, place) in back {
            ops.extend(version.map(|(heads, c)| self.version_of(file, heads, c)));
            ops.extend(place.map(|p| self.place(file, &p)));
        }
        // What was removed since then stays after all.
        for (file, version) in kept {
            let stamp = (self.state.counter.saturating_add(1), self.computer);
            ops.push(Op::Removed { file, version, stamp, when: self.time, gone: false });
        }
        self.tell(&ops)?;
        self.hold_on()?;
        Ok(n)
    }

    // ---- what is kept here --------------------------------------------------------------------

    pub(crate) fn write_event(&mut self, e: Event) -> Result<()> {
        let mut w = Writer::default();
        w.num(self.time);
        match &e {
            Event::Own { again, record, ops, index } => {
                w.byte(1);
                w.byte((*again).into());
                w.bytes(record);
                w.bytes(ops);
                w.bytes(index);
            }
            Event::Got { computer, to, ops } => {
                w.byte(2);
                w.byte(*computer);
                w.num(*to);
                w.bytes(ops);
            }
            Event::Fresh { computer, base, remover } => {
                w.byte(3);
                w.byte(*computer);
                w.num(*base);
                w.raw(remover);
            }
            Event::Changing { paths } => {
                w.byte(4);
                paths.iter().for_each(|p| w.bytes(p));
            }
            Event::Moved { host, key, generation, computer, base, remover, ops } => {
                w.byte(5);
                w.raw(host);
                w.num((*key).into());
                w.num((*generation).into());
                w.byte(*computer);
                w.num(*base);
                w.raw(remover);
                w.bytes(ops);
            }
            Event::SetBack => w.byte(6),
            Event::Also { ops } => {
                w.byte(7);
                w.bytes(ops);
            }
        }
        let mut frame = (w.0.len() as u32).to_be_bytes().to_vec();
        frame.extend_from_slice(&entry_sum(&w.0));
        frame.extend(w.0);
        self.point()?;
        if self.stop_after == Some(0) {
            // A test stops in the middle of writing.
            self.keep.add(&frame[..frame.len() / 2])?;
            return Err(Fail::Crash);
        }
        // If the disk was full, half an entry may be there. Nothing may come after that.
        if self.journal_torn {
            self.keep.cut(self.journal_len)?;
            self.journal_torn = false;
        }
        if let Err(e) = self.keep.add(&frame) {
            self.journal_torn = self.keep.cut(self.journal_len).is_err();
            return Err(e);
        }
        self.journal_len += frame.len() as u64;
        self.journal_time = self.time;
        Ok(())
    }

    pub(crate) fn save_places(&mut self) -> Result<()> {
        let old = self.unseen_from - EARLIER - LATER;
        self.read.retain(|k, _| k.1 >= old);
        for (&c, i) in self.incoming.iter().filter(|(_, i)| i.clean()) {
            self.settled.insert(c, (i.day, i.used_to()));
            self.settled_read.retain(|k, _| k.0 != c);
            self.settled_read.extend(self.read.range((c, 0)..=(c, u64::MAX)));
        }
        let mut w = Writer::default();
        w.raw(&self.at);
        w.num(self.generation.into());
        w.num(self.unseen_from);
        w.raw(&self.offset.unwrap_or(0).to_be_bytes());
        write_places(&mut w, &self.settled);
        for (&(c, day), &next) in &self.settled_read {
            w.byte(c);
            w.num(day);
            w.num(next.into());
        }
        self.point()?;
        // Reading a few blocks twice is cheaper than writing to the disk every ten seconds.
        let far: u64 = self.settled_read.values().map(|n| u64::from(*n)).sum();
        let now = (self.settled.clone(), far / 500, self.offset);
        if self.saved_places == now {
            return Ok(());
        }
        self.keep.save("places", &checked(&w.0))?;
        self.saved_places = now;
        Ok(())
    }

    fn load_places(&mut self) -> Result<()> {
        let bytes = self.keep.load("places")?;
        let r = (|| {
            let mut r = Reader(unchecked(&bytes)?);
            let at: Name = r.array()?;
            let (generation, from, offset) = (r.num()?, r.num()?, i64::from_be_bytes(r.array()?));
            let (all, mut read) = (read_places(&mut r)?, BTreeMap::new());
            while !r.is_empty() {
                read.insert((r.byte()?, r.num()?), r.num()?.try_into().ok()?);
            }
            Some((at, generation, from, offset, all, read))
        })();
        let Some((at, generation, from, offset, all, read)) = r else {
            return Err(Fail::Disk("the list of places is damaged".into()));
        };
        if at != self.at {
            return Ok(()); // the same for another host, which has other lanes and a clock of its own
        }
        self.offset = Some(offset);
        if generation != u64::from(self.generation) {
            return Ok(()); // stopped while changing to a new key, and everything under it is read from the start
        }
        self.incoming = all.iter().map(|(&c, &(day, base))| (c, Incoming::new(day, base))).collect();
        (self.unseen_from, self.settled, self.settled_read) = (from, all, read.clone());
        self.read = read;
        self.sent = self.settled.get(&self.computer).map_or(0, |p| p.1).max(self.base);
        Ok(())
    }
}

pub(crate) fn replay(events: Vec<Noted>) -> State {
    let mut state = State::default();
    for e in events {
        let ops = match e.event {
            Event::Moved { ops, .. } => {
                state = State::default();
                ops
            }
            Event::Own { ops, .. } | Event::Got { ops, .. } | Event::Also { ops } => ops,
            _ => continue,
        };
        read_ops(&ops).unwrap_or_default().iter().for_each(|o| state.apply(o));
    }
    state
}

/// Every version of whatever has been at a path, oldest first.
pub fn history(state: &State, path: &[u8]) -> Vec<(Id, Version)> {
    let mut all: Vec<(Id, Version)> = state
        .files
        .iter()
        .filter(|(_, f)| f.places.keys().any(|p| p.1 == path))
        .flat_map(|(id, f)| f.versions.values().filter(|v| f.removed(v.id).is_none()).map(|v| (*id, v.clone())))
        .collect();
    all.sort_by_key(|(_, v)| (v.stamp, v.id));
    all
}

/// What a record holds.
struct Payload {
    instead: Option<u64>,
    said: Said,
}

enum Said {
    /// The operations themselves.
    Here(Vec<u8>),
    /// The id their key is made from, and the hashes of the pieces.
    Pieces(Id, Vec<[u8; 32]>),
}

impl Payload {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(match self.said {
            Said::Here(_) => 0,
            Said::Pieces(..) => 1,
        });
        w.num(self.instead.map_or(0, |at| at + 1));
        match &self.said {
            Said::Here(ops) => w.raw(ops),
            Said::Pieces(id, hashes) => {
                w.raw(id);
                hashes.iter().for_each(|h| w.raw(h));
            }
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Payload> {
        let mut r = Reader(b);
        let kind = r.byte()?;
        let instead = r.num()?.checked_sub(1);
        let said = match kind {
            0 => Said::Here(r.0.to_vec()),
            1 => {
                let (id, mut hashes) = (r.array()?, Vec::new());
                while !r.is_empty() {
                    hashes.push(r.array()?);
                }
                Said::Pieces(id, hashes)
            }
            _ => return None,
        };
        Some(Payload { instead, said })
    }
}

fn list_key(root: &Key, id: &Id) -> Seal {
    Seal::new("list", root, id)
}

fn write_places(w: &mut Writer, places: &BTreeMap<u8, Place>) {
    w.num(places.len() as u64);
    for (&c, &(day, base)) in places {
        w.byte(c);
        w.num(day);
        w.num(base);
    }
}

fn read_places(r: &mut Reader) -> Option<BTreeMap<u8, Place>> {
    (0..r.num()?).map(|_| Some((r.byte()?, (r.num()?, r.num()?)))).collect()
}

fn parse_backup(b: &[u8]) -> Option<(BTreeMap<u8, Place>, &[u8])> {
    let mut r = Reader(b);
    if r.byte()? != 1 {
        return None;
    }
    let rows = read_places(&mut r)?;
    read_ops(r.0)?;
    Some((rows, r.0))
}

fn backup_piece(root: &Key, computer: u8, month: u64, attempt: u32, part: u32) -> (Name, Key) {
    let what: [&[u8]; 5] = [root, &[computer], &month.to_be_bytes(), &attempt.to_be_bytes(), &part.to_be_bytes()];
    (th("allodial-suite/v0/backup-name", &what), th("allodial-suite/v0/backup-key", &what))
}

const IN_USE: &[u8] = b"in use";

/// Which of these keys somebody has begun to use.
pub fn in_use(host: &dyn Host, roots: &[Key]) -> Result<Vec<bool>> {
    let have = host.have(&roots.iter().map(|r| mark(r, 0).0).collect::<Vec<_>>())?;
    if have.len() != roots.len() {
        return Err(Fail::Host("answered something else".into()));
    }
    Ok(have.into_iter().map(|h| h != Have::No).collect())
}

/// The host at `at` for the latest of these keys that it knows. What belongs to the ones before is in the same place.
pub fn known_host(door: &Arc<dyn Host>, at: &Name, roots: &[Key]) -> Result<Arc<dyn Host>> {
    let mut why = Fail::Stranger("doesn't know this key".into());
    for root in roots.iter().rev() {
        let host = door.place(at, &place_secret(root, at))?.unwrap_or_else(|| door.clone());
        match host.have(&[]) {
            Err(e @ Fail::Stranger(_)) => why = e,
            r => return r.map(|_| host),
        }
    }
    Err(why)
}

/// Says of this key that a later one is in use.
fn put_over(host: &dyn Host, root: &Key) -> Result<()> {
    let (name, key) = mark(root, OVER);
    host.put_piece(name, &crypto::seal_salted(&key, IN_USE)).map(|_| ())
}

/// How many lists of earlier keys there can be.
const MARKS: u8 = 9;
/// Stands beside them and says that a later key is in use.
const OVER: u8 = 255;

fn mark(root: &Key, n: u8) -> (Name, Key) {
    let more = [n];
    let what: &[&[u8]] = if n == 0 { &[root] } else { &[root, &more] };
    (th("allodial-suite/v0/mark-name", what), th("allodial-suite/v0/mark-key", what))
}

fn month(day: u64) -> u64 {
    let (y, m, _) = date(day * DAY);
    y * 12 + m
}

/// Not a plain hash, because an entry can hold a record, which has the same form. Half an entry must not look
/// as if a whole one came after it.
fn entry_sum(body: &[u8]) -> [u8; 8] {
    th("allodial-suite/v0/journal", &[body])[..8].try_into().expect("eight")
}

/// One whole entry of the journal: what is in it, and what comes after.
fn read_frame(bytes: &[u8]) -> Option<(&[u8], &[u8])> {
    let mut r = Reader(bytes);
    let len = u32::from_be_bytes(r.array()?) as usize;
    let sum: [u8; 8] = r.array()?;
    let body = r.raw(len)?;
    (entry_sum(body) == sum).then_some((body, r.0))
}

/// Whether there is a whole entry behind a damaged one.
fn more_after(bytes: &[u8]) -> bool {
    (1..bytes.len()).any(|i| read_frame(&bytes[i..]).is_some())
}

/// The events, and where the last whole one ends.
pub(crate) fn read_journal(bytes: &[u8]) -> (Vec<Noted>, u64) {
    let (mut events, mut rest, mut good) = (Vec::new(), bytes, 0);
    while let Some((body, after)) = read_frame(rest) {
        let Some((at, event)) = read_event(body) else {
            break;
        };
        rest = after;
        good = (bytes.len() - rest.len()) as u64;
        events.push(Noted { at, end: good, event });
    }
    (events, good)
}

fn read_event(body: &[u8]) -> Option<(u64, Event)> {
    let mut b = Reader(body);
    let at = b.num()?;
    let event = match b.byte()? {
        1 => Event::Own {
            again: b.byte()? == 1,
            record: b.bytes()?.to_vec(),
            ops: b.bytes()?.to_vec(),
            index: b.bytes()?.to_vec(),
        },
        2 => Event::Got { computer: b.byte()?, to: b.num()?, ops: b.bytes()?.to_vec() },
        3 => Event::Fresh { computer: b.byte()?, base: b.num()?, remover: b.array()? },
        4 => {
            let mut paths = Vec::new();
            while !b.is_empty() {
                paths.push(b.bytes()?.to_vec());
            }
            Event::Changing { paths }
        }
        5 => Event::Moved {
            host: b.array()?,
            key: b.num()?.try_into().ok()?,
            generation: b.num()?.try_into().ok()?,
            computer: b.byte()?,
            base: b.num()?,
            remover: b.array()?,
            ops: b.bytes()?.to_vec(),
        },
        6 => Event::SetBack,
        7 => Event::Also { ops: b.bytes()?.to_vec() },
        _ => return None,
    };
    Some((at, event))
}

pub(crate) fn checked(b: &[u8]) -> Vec<u8> {
    [&sha256(b)[..], b].concat()
}

pub(crate) fn unchecked(b: &[u8]) -> Option<&[u8]> {
    let (sum, rest) = b.split_at_checked(32)?;
    (sha256(rest)[..] == *sum).then_some(rest)
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
