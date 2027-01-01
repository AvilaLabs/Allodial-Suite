//! One group as one phone sees it: what it reads, what it still has to send, and who is missing something. There is no network and no
//! screen in here. What happened comes out as a list of things to do, in order.
//!
//! Nobody is in charge. Every phone says now and then what it has, and whoever sees that somebody lacks something sends it after a random
//! pause, unless another one was faster.

use super::door::{answer_from, answer_tags, knock_tags, link_door, Answer, Caller, Knock, Who};
use super::list::{may, roster, short, Act, Card, Cid, Ends, Kind, Member, Mid, Owned, Short, State, Word, Words};
use super::record::{
    id_of, mark_hash, news_hash, read_frames, write_mark, write_news, write_sums, Body, Digest, Frame, Front, Part,
    Signed, Spot, Why, MARK_ROOM,
};
use super::row::{Boxes, Eid, Epoch, Row, AHEAD, BEHIND, ROOM};
use crate::pool::{day_of, Place, DAY};
use crate::ratchet::Tag;
use crate::rows::Both;
use crate::seal::{hash, open, seal, signed, Key, Pair, Point, Random};
use crate::tree::renews;
use crate::what::Id;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use suite_core::wire::{Reader, Writer};

const CLOCK_SECOND: u32 = 10;
/// Nothing with a time further ahead than this counts before that time has come.
const CLOCK_AHEAD: u64 = 900;
/// After this long with a key that was used, a new one is made.
const KEY_TIME: u64 = 3600;
const NEWS_TIME: u64 = 3600;
/// Old keys stay this long after a newer one, for what is still on its way.
const OLD_KEYS: u64 = 3 * DAY;
/// Whoever leaves says at most so many words again.
const FAREWELL_MOST: usize = 64;
/// And so many to each of those who don't have the key of now.
const APART_MOST: usize = 12;
const EPOCHS_MOST: usize = 100;
/// How long something is waited for that others came after.
const GAP_TIME: u64 = 2 * DAY;
/// So long a record stays after everybody has it. Somebody's new phone can still say that it doesn't count, because whoever let it in didn't
/// have it yet, and then it goes everywhere. And whoever has notes from a few hours ago gets it all back.
const STAY_TIME: u64 = DAY;
const RECORDS_TIME: u64 = 30 * DAY;
const DOORS_TIME: u64 = 90 * DAY;
const DOORS_MOST: usize = 64;
const DOORS_TOLD: usize = 8;
/// So many of our blocks may be on the way.
const FLYING: usize = 32;
/// At least every so many blocks one is signed as a whole, so that readers know that the row goes on.
const UNMARKED: u32 = 16;
const RELAYS_MOST: usize = 24;
const EPOCHS_TOLD: usize = 12;
/// What fits into a block with its signature and a mark.
const NEWS_MOST: usize = ROOM - MARK_ROOM - 1 - 64 - 2;
const TRIES: u8 = 6;
/// When two phones find that the hashes over somebody's records differ, one asks at these times after that. If they still differ after
/// a day, neither can find any more what the other lacks, and they leave it at that.
const ASKED: [u64; 4] = [0, 3600, 4 * 3600, 12 * 3600];
/// So often one member can make others ask for each phone of somebody, because it can be a lie.
const DOUBTS_MOST: usize = 3;
/// Whoever got a record without its text goes on asking for it this long, because the one who said that it is gone may have lied. One
/// that went out without its text because the list had changed is asked for as long as records are kept.
const BARE_TIME: u64 = DAY;
const BARE_MOST: usize = 256;
const BARE_TOLD: usize = 16;
/// So many words are named in news, and so many wait here for others.
const TIPS: usize = 6;
const WAITS_MOST: usize = 256;
/// An admin's program confirms that somebody left, and the next one after this long.
const CONFIRM_TIME: u64 = 1800;
/// Next to those of `may`.
pub const ADMIN: u8 = 32;

fn below(n: u64, random: Random) -> u64 {
    let mut b = [0; 8];
    random(&mut b);
    u64::from_be_bytes(b) % n.max(1)
}

/// What follows from what was read, for whoever keeps the conversation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Do {
    /// Somebody's next record. `may` is what they were allowed to do. Without a body it is one that was there, and nobody can say
    /// any more what it said.
    Said {
        front: Front,
        id: Id,
        body: Option<Vec<u8>>,
        /// Somebody says that the text was deleted.
        gone: bool,
        may: u8,
        twin: bool,
    },
    /// All records of this phone of theirs from this number on don't count.
    Undo {
        by: Mid,
        generation: u32,
        from: u32,
    },
    /// Somebody has all records of ours up to this one.
    Got {
        who: Mid,
        upto: u32,
    },
    Noted(Cid),
    Unnoted(Cid),
    /// Somebody was removed, and that doesn't count any more, because of something that was said above it. An admin can do it again.
    Again {
        who: Mid,
        by: Mid,
    },
    /// These numbers never came, and nobody has them.
    Missing {
        by: Mid,
        generation: u32,
        from: u32,
        to: u32,
    },
    /// Somebody with the link asks to be let in. The point stands for this question.
    Asks {
        once: Point,
        name: String,
    },
}

/// A new key of the group. It says for whom it is, so nobody has to know the same words to open it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyNote {
    cast: Vec<(Mid, u32)>,
    /// The first one for these people. Whoever lost all others finds back by it.
    door: bool,
    clock: u64,
    by: Mid,
    generation: u32,
    boxes: Boxes,
    signature: [u8; 64],
}

impl KeyNote {
    fn front(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(self.cast.len() as u8);
        for (m, g) in &self.cast {
            w.raw(m);
            w.num((*g).into());
        }
        w.byte(self.door.into());
        w.num(self.clock);
        w.raw(&self.by);
        w.num(self.generation.into());
        self.boxes.write(&mut w);
        w.0
    }

    fn hash(&self, group: &Cid) -> [u8; 32] {
        hash("key-note", &[group, &self.front()])
    }

    fn write(&self, w: &mut Writer) {
        w.raw(&self.front());
        w.raw(&self.signature);
    }

    fn read(r: &mut Reader) -> Option<KeyNote> {
        let cast = (0..r.byte()?).map(|_| Some((r.array()?, r.num()?.try_into().ok()?))).collect::<Option<_>>()?;
        Some(KeyNote {
            cast,
            door: r.byte()? == 1,
            clock: r.num().filter(|c| *c < 1 << 56)?,
            by: r.array()?,
            generation: r.num()?.try_into().ok()?,
            boxes: Boxes::read(r)?,
            signature: r.array()?,
        })
    }
}

/// What stands for itself and isn't counted.
enum Carry {
    Word(Box<Word>),
    Key(KeyNote),
    /// A record for one member, when there is no key any more that only those have whom it was meant for.
    One {
        to: Mid,
        once: Point,
        sealed: Vec<u8>,
    },
    /// Who was in the group at some time. Whoever didn't have that list can't tell otherwise for whom a record is.
    List(Vec<(Mid, u32)>),
}

fn one_key(group: &Cid, shared: &Key, once: &Point, to: &Point) -> Key {
    hash("group-one", &[group, shared, once, to])
}

impl Carry {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Carry::Word(c) => {
                w.byte(0);
                c.write(&mut w);
            }
            Carry::Key(k) => {
                w.byte(1);
                k.write(&mut w);
            }
            Carry::One { to, once, sealed } => {
                w.byte(2);
                w.raw(to);
                w.raw(once);
                w.bytes(sealed);
            }
            Carry::List(cast) => {
                w.byte(3);
                w.byte(cast.len() as u8);
                for (m, g) in cast {
                    w.raw(m);
                    w.num((*g).into());
                }
            }
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Carry> {
        let mut r = Reader(b);
        Some(match r.byte()? {
            0 => Carry::Word(Box::new(Word::read(&mut r)?)),
            1 => Carry::Key(KeyNote::read(&mut r)?),
            2 => Carry::One { to: r.array()?, once: r.array()?, sealed: r.bytes()?.to_vec() },
            3 => {
                let n = r.byte()?;
                Carry::List((0..n).map(|_| Some((r.array()?, r.num()?.try_into().ok()?))).collect::<Option<_>>()?)
            }
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Raw {
    signed: Signed,
    digest: Digest,
    /// Who could read it, by the hash of the list of those who had the key. Zero if it wasn't sent yet.
    roster: Cid,
    /// Where it was last seen at the host.
    at: Place,
    /// It came here without what it says.
    stub: bool,
    /// What its writer was allowed to do, when it was passed on.
    may: u8,
}

type Sum = [u8; 8];
/// For each phone, how many of its records somebody has without a gap, and the hash over them if they said it.
type Counts = BTreeMap<(Mid, u32), (u32, Option<Sum>)>;
/// What others said of the records of one person's phone: who, up to which number, and their hash.
type Differs = BTreeMap<(Mid, u32), Vec<(Mid, u32, Sum)>>;

const FIRST_SUM: Sum = [1; 8];

/// All zeros stand for a sum that isn't known, because what came before isn't here. Then all that follow aren't known either.
const NO_SUM: Sum = [0; 8];

fn sum(before: &Sum, d: &[u8]) -> Sum {
    if *before == NO_SUM {
        return NO_SUM;
    }
    hash("group-sum", &[before, d])[..8].try_into().expect("8")
}

/// The records of one phone of one member.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Log {
    /// Up to here they aren't kept any more.
    base: u32,
    base_sum: Sum,
    /// One for each after that, up to the first that is missing.
    sums: VecDeque<Sum>,
    raw: BTreeMap<u32, Raw>,
    /// Up to where they were passed on.
    shown: u32,
    /// Others with a number that is taken.
    twins: Vec<Raw>,
    /// Since when a number is missing that others came after.
    gap: Option<u64>,
}

impl Default for Log {
    fn default() -> Log {
        Log {
            base: 0,
            base_sum: FIRST_SUM,
            sums: VecDeque::new(),
            raw: BTreeMap::new(),
            shown: 0,
            twins: vec![],
            gap: None,
        }
    }
}

impl Log {
    fn at(base: u32, base_sum: Sum) -> Log {
        let base_sum = if base == 0 { FIRST_SUM } else { base_sum };
        Log { base, base_sum, shown: base, ..Default::default() }
    }

    fn count(&self) -> u32 {
        self.base + self.sums.len() as u32
    }

    fn last(&self) -> u32 {
        self.raw.keys().last().map_or(self.count(), |n| (*n).max(self.count()))
    }

    fn sum_at(&self, n: u32) -> Option<Sum> {
        match n.checked_sub(self.base)? {
            0 => Some(self.base_sum),
            k => self.sums.get(k as usize - 1).copied(),
        }
    }

    /// The hashes of all that is here with this number, in an order that is the same for everybody.
    fn all_of(&self, no: u32) -> Option<Vec<u8>> {
        let twins = self.twins.iter().filter(|t| t.signed.front.spot.no == no);
        let mut all: Vec<Digest> = self.raw.get(&no).into_iter().chain(twins).map(|r| r.digest).collect();
        all.sort();
        self.raw.contains_key(&no).then(|| all.concat())
    }

    /// The same for somebody else to compare.
    fn short(&self, no: u32) -> Option<[u8; 8]> {
        self.all_of(no).map(|a| hash("group-all", &[&a])[..8].try_into().expect("8"))
    }

    fn advance(&mut self) {
        while let Some(all) = self.all_of(self.count() + 1) {
            let s = sum(self.sums.back().unwrap_or(&self.base_sum), &all);
            self.sums.push_back(s);
        }
    }

    /// Whether a hash is one that we know to be different, with the same records after that.
    fn knows(&self, told: &[(Mid, u32, Sum)], who: &Mid, no: u32, s: &Sum) -> bool {
        let same = |(_, n, t): &(Mid, u32, Sum)| {
            let next = |t: Sum, k: u32| Some(sum(&t, &self.all_of(k)?));
            no < *n || (*n + 1..=no).try_fold(*t, next).as_ref() == Some(s)
        };
        told.iter().any(same) || told.iter().filter(|t| t.0 == *who).count() >= DOUBTS_MOST
    }

    /// Another one with this number changes the hash of all that come after it.
    fn again_from(&mut self, no: u32) {
        self.sums.truncate(no.saturating_sub(self.base + 1) as usize);
        self.advance();
    }
}

/// What a phone says about itself, signed.
#[derive(Clone, Debug, PartialEq, Eq)]
struct News {
    by: Mid,
    generation: u32,
    clock: u64,
    /// A hash of all words that they know.
    head: Short,
    /// Which list `counts` is about.
    roster: Short,
    /// The words that no other one names, some before them, always further apart, and those that they lack.
    tips: Vec<Short>,
    back: Vec<Short>,
    wants: Vec<Short>,
    /// Up to where the lane was read.
    read: Place,
    box_no: u32,
    box_key: Point,
    epochs: Vec<Eid>,
    /// The starts of the hashes of the last doors that they know.
    doors: Vec<[u8; 4]>,
    /// For each phone in that list, in order: how many of its records are here, and a hash of them.
    counts: Vec<(u32, Sum)>,
    /// Records that came without their text.
    bare: Vec<Spot>,
    /// Of those who are gone or have a new phone, if something is missing.
    more: Vec<(Mid, u32, u32)>,
}

impl News {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.by);
        w.num(self.generation.into());
        w.num(self.clock);
        w.raw(&self.head);
        w.raw(&self.roster);
        for l in [&self.tips, &self.back, &self.wants] {
            w.byte(l.len() as u8);
            l.iter().for_each(|b| w.raw(b));
        }
        w.num(self.read);
        w.num(self.box_no.into());
        w.raw(&self.box_key);
        w.byte(self.epochs.len() as u8);
        self.epochs.iter().for_each(|e| w.raw(e));
        w.byte(self.doors.len() as u8);
        self.doors.iter().for_each(|d| w.raw(d));
        w.byte(self.counts.len() as u8);
        for (n, s) in &self.counts {
            w.num((*n).into());
            w.raw(s);
        }
        w.byte(self.bare.len() as u8);
        for s in &self.bare {
            w.raw(&s.by);
            w.num(s.generation.into());
            w.num(s.no.into());
        }
        for (m, g, n) in &self.more {
            w.raw(m);
            w.num((*g).into());
            w.num((*n).into());
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<News> {
        let mut r = Reader(b);
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        let some = |r: &mut Reader| (0..r.byte()?).map(|_| r.array()).collect::<Option<Vec<Short>>>();
        let mut n = News {
            by: r.array()?,
            generation: num(&mut r)?,
            clock: r.num().filter(|c| *c < 1 << 56)?,
            head: r.array()?,
            roster: r.array()?,
            tips: some(&mut r)?,
            back: some(&mut r)?,
            wants: some(&mut r)?,
            read: r.num()?,
            box_no: num(&mut r)?,
            box_key: r.array()?,
            epochs: vec![],
            doors: vec![],
            counts: vec![],
            bare: vec![],
            more: vec![],
        };
        n.epochs = (0..r.byte()?).map(|_| r.array()).collect::<Option<_>>()?;
        n.doors = (0..r.byte()?).map(|_| r.array()).collect::<Option<_>>()?;
        n.counts = (0..r.byte()?).map(|_| Some((num(&mut r)?, r.array()?))).collect::<Option<_>>()?;
        let spot = |r: &mut Reader| Some(Spot { by: r.array()?, generation: num(r)?, no: num(r)? });
        n.bare = (0..r.byte()?).map(|_| spot(&mut r)).collect::<Option<_>>()?;
        while !r.is_empty() {
            n.more.push((r.array()?, num(&mut r)?, num(&mut r)?));
        }
        Some(n)
    }
}

#[derive(Clone, Debug)]
struct Heard {
    news: News,
    /// By our clock.
    when: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum About {
    Own(u32),
    Relay(Spot, Option<u8>),
    /// One of those with this number, sealed for one member.
    One(Spot, Digest, Mid),
    /// Another one with the same number.
    Twin(Spot, Digest),
    Word(Cid),
    /// The same, sealed for one member.
    WordFor(Cid, Mid),
    /// A list that somebody didn't have, sealed for them.
    ListFor(Cid, Mid),
    Key(Eid),
    Sums(Mid, u32, u32),
}

impl About {
    fn order(&self) -> u8 {
        match self {
            About::Word(_) | About::WordFor(..) | About::Key(_) => 0,
            About::Own(_) => 1,
            _ => 2,
        }
    }
}

#[derive(Clone, Debug)]
enum Load {
    Signed(Box<Signed>),
    Bytes(Vec<u8>),
}

/// Something to send, slice by slice, until the host shows all of them.
#[derive(Clone, Debug)]
struct Job {
    no: u64,
    about: About,
    under: Option<Eid>,
    load: Option<Load>,
    todo: BTreeSet<usize>,
    open: usize,
}

/// A phone that sleeps looks into the lane more often than this, in seconds.
const LOOKS: u64 = 1200;

/// How something came: where the block stands, who had its key, and which key that was.
#[derive(Clone, Copy)]
struct Came {
    at: Place,
    roster: Cid,
    under: Eid,
    /// By the bell and not in the lane, so it is nowhere that somebody else could read it later.
    rung: bool,
}

/// Under this a key, a record or a word stands in `seen`.
fn named(what: &[u8]) -> [u8; 32] {
    std::array::from_fn(|i| what.get(i).copied().unwrap_or_default())
}

#[derive(Clone, Debug)]
struct Fly {
    tag: Tag,
    /// The hash of the block. The host could show us another one of the same name.
    sum: [u8; 32],
    parts: Vec<(u64, usize)>,
    /// A slice of an answer at the door.
    answer: Option<(Point, usize)>,
}

/// Somebody at a door.
#[derive(Clone, Debug)]
struct Visit {
    knock: Knock,
    door: Key,
    /// When we answer, if nobody else does.
    due: Option<u64>,
    answer: Option<Answer>,
    todo: BTreeSet<usize>,
    since: u64,
    /// Which slices of somebody else's answer were seen, and what all of them are called.
    other: (Point, BTreeSet<usize>),
    tags: HashSet<Tag>,
}

/// The records of one phone in a welcome: how many there are, and from where on they are for the new one.
type ToldLog = ((Mid, u32), u32, u32, Sum);

/// What a member says about the group to somebody who comes in, after it was looked at.
struct Told {
    words: Words,
    doors: Vec<(Cid, Key)>,
    /// The key of now.
    key: Vec<u8>,
    logs: Vec<ToldLog>,
    boxes: Vec<(Mid, (u32, u32, Point))>,
}

impl Told {
    /// The words, each of which was checked, whether a member of now has signed all of it, and what comes after them.
    fn words<'a>(b: &'a [u8], group: Option<&Cid>) -> Option<(Words, bool, Reader<'a>)> {
        let mut r = Reader(b);
        let (by, generation, signature): (Mid, u32, _) = (r.array()?, r.num()?.try_into().ok()?, r.array()?);
        let all = r.0;
        let words = Words::told(&mut r).filter(|w| group.is_none_or(|g| w.group == *g))?;
        let helper = words.state().member(&by).filter(|m| m.generation == generation);
        let hash = hash("welcome", &[&words.group, all]);
        let good = helper.is_some_and(|m| signed(&m.key, &hash, &signature));
        Some((words, good, r))
    }

    fn read(context: &str, me: &Mid, generation: u32, b: &[u8], group: Option<&Cid>) -> Option<Told> {
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        let (words, _, mut r) = Told::words(b, group).filter(|t| t.1)?;
        let mine = words.state().member(me)?;
        if mine.generation > generation || mine.context != context {
            return None;
        }
        let doors = (0..r.byte()?).map(|_| Some((r.array()?, r.array()?))).collect::<Option<_>>()?;
        let key = r.bytes()?.to_vec();
        let log = |r: &mut Reader| Some(((r.array()?, num(r)?), num(r)?, num(r)?, r.array()?));
        let mut logs = (0..r.byte()?).map(|_| log(&mut r)).collect::<Option<Vec<ToldLog>>>()?;
        // What the others wrote who are gone was before our time.
        for e in &words.state().ended {
            if !logs.iter().any(|l| l.0 == (e.id, e.generation)) {
                logs.push(((e.id, e.generation), e.upto, e.upto, NO_SUM));
            }
        }
        let mut boxes = vec![];
        while !r.is_empty() {
            boxes.push((r.array()?, (num(&mut r)?, num(&mut r)?, r.array()?)));
        }
        Some(Told { words, doors, key, logs, boxes })
    }
}

/// Something of ours that has no number yet.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Held {
    body: Vec<u8>,
    nonce: [u8; 8],
    clock: u64,
    at: u64,
    /// Who was in the group when it was written, by the start of the hash of the list.
    list: Short,
    /// It had a number that was used twice, and gets another one.
    again: bool,
}

/// Something that we want to do, as soon as it can go out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wish {
    pub act: Act,
    since: u64,
}

pub struct Group {
    pub context: String,
    pub me: Mid,
    pub generation: u32,
    pub words: Words,
    clock: u64,
    /// Somebody else writes with our key.
    pub copied: bool,
    caught: bool,
    pairs: Vec<(u32, Pair, u64)>,
    boxes: BTreeMap<Mid, (u32, u32, Point)>,
    epochs: Vec<Epoch>,
    /// The keys as they came, to pass them on.
    carriers: BTreeMap<Eid, KeyNote>,
    logs: BTreeMap<(Mid, u32), Log>,
    held: Vec<Held>,
    /// What came without its text, and when.
    bare: BTreeMap<Spot, u64>,
    news_no: u32,
    /// What is here came from an answer at the door, and not from the beginning.
    from_answer: bool,
    /// Since when we aren't in the list, and how often others confirmed it.
    out: Option<(u64, u8)>,
    /// Since when this program runs.
    came: u64,
    /// A door that others have too.
    back: Option<Key>,
    pub wishes: Vec<Wish>,
    jobs: Vec<Job>,
    next_job: u64,
    noted: Vec<Cid>,
    /// Words from before this clock were before our time.
    from: u64,
    doors: Vec<(Cid, Key, u64)>,
    /// Which phones had the keys for each list.
    casts: BTreeMap<Cid, Vec<(Mid, u32)>>,
    /// Words that name others which aren't here yet, and keys for people whom we don't know yet.
    waits: Vec<Word>,
    shut: Vec<KeyNote>,
    visits: Vec<Visit>,
    knocks: HashMap<Tag, Key>,
    knocks_for: u64,
    parts: HashMap<Digest, (Part, u64)>,
    early: VecDeque<(Digest, u8, Vec<u8>, [u8; 32])>,
    tags: HashMap<Tag, (Eid, usize, u32)>,
    fly: Vec<Fly>,
    unmarked: u32,
    heard: BTreeMap<Mid, Heard>,
    /// Where the first and the last copy of a word, a key or a record stand, for each key that one went under.
    seen: HashMap<([u8; 32], Eid), (Place, Place)>,
    tries: HashMap<(Mid, About), u8>,
    late: BTreeMap<Mid, u64>,
    news_due: Option<u64>,
    news_last: u64,
    news_gap: u64,
    news_clock: u64,
    key_due: Option<u64>,
    gap_since: Option<u64>,
    cleaned: u64,
    /// What had a number that was used twice waits until then for another one.
    quiet_from: u64,
    /// Whose hash over which phone's records differs from ours, since when, and how often we asked.
    doubts: BTreeMap<(Mid, Mid, u32), (u64, u8)>,
    /// Differences that nobody asks about any more. For each phone who had another hash, up to which number, and which one. It goes on with the records
    /// that come after, so that a new difference shows.
    differs: Differs,
    /// All others have that many of ours and we don't, and until when somebody could still give them to us.
    behind: Option<(u32, u64)>,
    dos: Vec<Do>,
    /// Which of the notes have to be written again.
    dirty: BTreeSet<String>,
}

fn door_name(door: &Key) -> [u8; 4] {
    hash("door-name", &[door])[..4].try_into().expect("4")
}

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn raw_key(r: &Raw) -> String {
    let s = r.signed.front.spot;
    format!("r/{}/{:08x}/{:08x}/{}", hexed(&s.by), s.generation, s.no, hexed(&r.digest))
}

impl Group {
    fn with(context: &str, me: Mid, generation: u32, words: Words, now: u64) -> Group {
        Group {
            context: context.into(),
            me,
            generation,
            words,
            clock: 0,
            copied: false,
            caught: false,
            pairs: vec![],
            boxes: BTreeMap::new(),
            epochs: vec![],
            carriers: BTreeMap::new(),
            logs: BTreeMap::new(),
            held: vec![],
            bare: BTreeMap::new(),
            news_no: 0,
            from_answer: false,
            out: None,
            came: now,
            back: None,
            wishes: vec![],
            jobs: vec![],
            next_job: 0,
            noted: vec![],
            from: 0,
            doors: vec![],
            casts: BTreeMap::new(),
            waits: vec![],
            shut: vec![],
            visits: vec![],
            knocks: HashMap::new(),
            knocks_for: 0,
            parts: HashMap::new(),
            early: VecDeque::new(),
            tags: HashMap::new(),
            fly: vec![],
            unmarked: 0,
            heard: BTreeMap::new(),
            seen: HashMap::new(),
            tries: HashMap::new(),
            late: BTreeMap::new(),
            news_due: Some(now),
            news_last: 0,
            news_gap: 0,
            news_clock: 0,
            key_due: None,
            gap_since: None,
            cleaned: now,
            quiet_from: 0,
            doubts: BTreeMap::new(),
            differs: BTreeMap::new(),
            behind: None,
            dos: vec![],
            dirty: ["main".into(), "w/0000".into()].into(),
        }
    }

    /// Begins a group with nobody else in it yet.
    pub fn start(context: &str, owner: Owned, name: &str, title: &str, me: &Pair, now: u64, random: Random) -> Group {
        let pair = Pair::new(random);
        let card = Card::new(&[0; 32], owner, me, context, name, pair.point, random);
        let id = card.id();
        let words = Words::start(card, title, now << CLOCK_SECOND, me, random);
        let mut g = Group::with(context, id, 0, words, now);
        g.boxes.insert(g.me, (0, 0, pair.point));
        g.pairs.push((0, pair, now));
        g.logs.insert((g.me, 0), Log::default());
        g.moved_on(now, random);
        g
    }

    pub fn id(&self) -> &Cid {
        &self.words.group
    }

    pub fn state(&self) -> &State {
        self.words.state()
    }

    pub fn is_member(&self) -> bool {
        self.state().member(&self.me).is_some_and(|m| m.generation == self.generation)
    }

    /// What happened since the last time.
    pub fn done(&mut self) -> Vec<Do> {
        std::mem::take(&mut self.dos)
    }

    pub fn tick(&self, now: u64) -> u64 {
        (self.clock + 1).max(now << CLOCK_SECOND)
    }

    fn mark_dirty(&mut self, what: &str) {
        self.dirty.insert(what.into());
    }

    // ---- keys -------------------------------------------------------------------------------------------

    fn epoch(&self, id: &Eid) -> Option<&Epoch> {
        self.epochs.iter().find(|e| e.id == *id)
    }

    fn mine_in(&self, e: &Epoch) -> Option<usize> {
        e.row(&self.me, self.generation)
    }

    /// The key to write with: the last one that exactly the members of now have.
    fn current(&self) -> Option<&Epoch> {
        let roster = self.state().roster;
        let ours = self.epochs.iter().filter(|e| e.roster == roster && self.mine_in(e).is_some());
        ours.max_by_key(|e| (e.clock, e.id))
    }

    /// The last one of all in which we can write, to tell about something new. One that nobody has who isn't in the group any more goes
    /// first.
    fn last_epoch(&self) -> Option<Eid> {
        let there = |x: &Row| self.state().member(&x.who).is_some_and(|m| m.generation <= x.generation);
        let before = self.current().map(|e| e.id);
        before.or_else(|| {
            let ours = self.epochs.iter().filter(|e| self.mine_in(e).is_some());
            ours.max_by_key(|e| (e.rows.iter().all(there), e.clock, e.id)).map(|e| e.id)
        })
    }

    /// Where our news go. If somebody doesn't have the last key, every second one goes out under one that they have, so that they hear us.
    fn news_epoch(&self) -> Option<Eid> {
        let last = self.last_epoch()?;
        let others =
            self.heard.iter().filter(|(m, h)| self.state().member(m).is_some() && !h.news.epochs.contains(&last));
        let mut behind: Vec<(&Mid, Eid)> = others.filter_map(|(m, h)| Some((m, self.common(m, &h.news)?.id))).collect();
        behind.sort();
        let turn = self.news_no as usize;
        Some(if behind.is_empty() || turn.is_multiple_of(2) { last } else { behind[turn / 2 % behind.len()].1 })
    }

    fn keep_epoch(&mut self, e: Epoch, door: Option<Key>, random: Random, now: u64) {
        if self.epoch(&e.id).is_some() {
            return;
        }
        let (id, roster) = (e.id, e.roster);
        if roster != [0; 32] {
            self.casts.insert(roster, e.rows.iter().map(|r| (r.who, r.generation)).collect());
        }
        self.epochs.push(e);
        if let Some(d) = door {
            self.doors.push((roster, d, now));
            if self.doors.len() > DOORS_MOST {
                self.doors.remove(0);
            }
            self.knocks_for = 0;
        }
        self.mark_dirty(&format!("e/{}", hexed(&id)));
        self.mark_dirty("main");
        self.retag();
        self.key_due = None;
        self.news_soon(3, now, random);
    }

    /// Which tags are looked for. Under old keys only a few more can come.
    fn retag(&mut self) {
        let now = self.current().map(|e| e.id);
        let mut tags = HashMap::new();
        for e in &self.epochs {
            let ahead = if Some(e.id) == now || e.roster == [0; 32] { AHEAD } else { AHEAD / 2 };
            for (i, r) in e.rows.iter().enumerate() {
                tags.extend(r.tags(ahead).into_iter().map(|(t, n)| (t, (e.id, i, n))));
            }
        }
        self.tags = tags;
    }

    /// Which keys the phones in a list write with. None if we don't know all of them yet.
    fn points(&self, cast: &[(Mid, u32)]) -> Option<Vec<(Mid, u32, Point)>> {
        cast.iter().map(|(m, g)| Some((*m, *g, self.words.key_of(m, *g)?))).collect()
    }

    fn open_key(&mut self, k: &KeyNote, points: &[(Mid, u32, Point)], now: u64, random: Random) {
        let (group, id, list) = (self.words.group, k.boxes.id(), roster(&self.words.group, &k.cast));
        let Some(i) = k.cast.iter().position(|c| *c == (self.me, self.generation)) else { return };
        if self.epoch(&id).is_some() || k.cast.len() != k.boxes.boxes.len() {
            return;
        }
        let open = |(n, p): (usize, &(u32, Pair, u64))| Some((n, k.boxes.open(&group, &list, i, &p.1)?));
        let Some((n, key)) = self.pairs.iter().enumerate().find_map(open) else { return };
        let e = Epoch::new(&group, &key, id, list, points, k.clock, now);
        if n > 0 && n + 1 == self.pairs.len() && now > self.pairs[n].2 + DAY {
            // The others use our last box key by now, so the ones before are erased.
            self.pairs.drain(..n);
        }
        self.keep_epoch(e, k.door.then(|| Epoch::door(&group, &key)), random, now);
    }

    fn box_of(&self, m: &Mid, generation: u32) -> Point {
        let own = || self.state().member(m).filter(|x| x.generation == generation).map(|x| x.box_key);
        self.boxes.get(m).filter(|b| b.0 == generation).map(|b| b.2).or_else(own).unwrap_or([0; 32])
    }

    fn new_box(&mut self, now: u64, random: Random) {
        let known = self.boxes.get(&self.me).filter(|b| b.0 == self.generation).map_or(0, |b| b.1);
        let no = self.pairs.last().map_or(0, |p| p.0).max(known) + 1;
        let pair = Pair::new(random);
        self.boxes.insert(self.me, (self.generation, no, pair.point));
        self.pairs.push((no, pair, now));
        if self.pairs.len() > 3 {
            self.pairs.remove(0);
        }
        self.mark_dirty("main");
        self.news_soon(3, now, random);
    }

    /// A new key for the members of now. Any of them can make one.
    fn new_key(&mut self, under: Option<Eid>, me: &Pair, now: u64, random: Random) -> Option<()> {
        let (group, cast, list) = (self.words.group, self.state().cast(), self.state().roster);
        let points = self.points(&cast)?;
        let to: Vec<Point> = cast.iter().map(|(m, g)| self.box_of(m, *g)).collect();
        let last = self.epochs.iter().filter(|e| e.roster == list).map(|e| e.clock).max();
        let clock = self.tick(now).max(last.unwrap_or_default() + 1);
        let (boxes, key) = Boxes::new(&group, &list, &to, random);
        let (by, generation, signature) = (self.me, self.generation, [0; 64]);
        let mut note = KeyNote { cast, door: last.is_none(), clock, by, generation, boxes, signature };
        note.signature = me.sign(&note.hash(&group), random);
        let (id, door) = (note.boxes.id(), note.door);
        let e = Epoch::new(&group, &key, id, list, &points, clock, now);
        self.carriers.insert(id, note);
        self.mark_dirty(&format!("k/{}", hexed(&id)));
        self.keep_epoch(e, door.then(|| Epoch::door(&group, &key)), random, now);
        if under.is_some() {
            self.job(About::Key(id), under);
        }
        Some(())
    }

    // ---- words ------------------------------------------------------------------------------------------

    /// How many records are here of each phone that somebody has or had.
    fn ends(&self, m: &Mid) -> Ends {
        let count = |(k, l): (&(Mid, u32), &Log)| {
            let mine = *k == (self.me, self.generation);
            let n = if mine { l.last() } else { l.count() };
            (k.1, n.min(self.limit(&k.0, k.1).unwrap_or(0)))
        };
        self.logs.iter().filter(|(k, _)| k.0 == *m).map(count).collect()
    }

    /// Does something about the group. None if we aren't allowed to.
    fn act(&mut self, a: &Act, me: &Pair, now: u64, random: Random) -> Option<()> {
        let all = self.words.says(&self.me, a, &|m| self.ends(m))?;
        all.into_iter().try_for_each(|k| self.say(k, me, now, random))
    }

    fn say(&mut self, k: Kind, me: &Pair, now: u64, random: Random) -> Option<()> {
        let (under, clock) = (self.last_epoch(), self.tick(now));
        let id = self.words.say(&self.me, me, k, clock, random)?;
        self.moved_on(now, random);
        if under.is_some() {
            self.job(About::Word(id), under);
        }
        Some(())
    }

    /// Takes words from others, and those that waited for one of them.
    fn take_words(&mut self, new: Vec<Word>, now: u64, random: Random) {
        let far = (now + CLOCK_AHEAD) << CLOCK_SECOND;
        let before = self.waits.len();
        let all = std::mem::take(&mut self.waits).into_iter().chain(new);
        let (mut later, ready): (Vec<Word>, Vec<Word>) = all.partition(|w| w.clock > far);
        let (got, rest) = self.words.take_all(ready);
        let any = !got.is_empty();
        later.extend(rest);
        for w in later {
            if self.waits.len() < WAITS_MOST && !self.waits.contains(&w) {
                self.waits.push(w);
            }
        }
        if any {
            self.moved_on(now, random);
            std::mem::take(&mut self.shut).into_iter().for_each(|k| self.take_key(k, now, random));
        }
        if any || self.waits.len() != before {
            self.mark_dirty("main");
        }
    }

    fn take_key(&mut self, k: KeyNote, now: u64, random: Random) {
        let id = k.boxes.id();
        let far = k.clock > (now + CLOCK_AHEAD) << CLOCK_SECOND;
        if far || self.carriers.contains_key(&id) || !k.cast.contains(&(k.by, k.generation)) {
            return;
        }
        let Some(points) = self.points(&k.cast) else {
            // We hear of them soon.
            if self.shut.len() < 16 && !self.shut.contains(&k) {
                self.shut.push(k);
                self.mark_dirty("main");
            }
            return;
        };
        let by = points.iter().find(|p| (p.0, p.1) == (k.by, k.generation)).expect("just seen").2;
        // Nobody needs more than a few from the same person.
        let theirs = |o: &&KeyNote| o.by == k.by && o.cast == k.cast;
        let many = self.carriers.values().filter(theirs).count() > EPOCHS_MOST / 2;
        if many || !signed(&by, &k.hash(&self.words.group), &k.signature) {
            return;
        }
        self.open_key(&k, &points, now, random);
        self.mark_dirty(&format!("k/{}", hexed(&id)));
        self.carriers.insert(id, k);
    }

    /// Up to which record of theirs counts. None if they were never in it, as far as we know.
    fn limit(&self, m: &Mid, generation: u32) -> Option<u32> {
        self.words.limit(m, generation)
    }

    fn cast_named(&self, s: &Short) -> Option<&Vec<(Mid, u32)>> {
        self.casts.iter().find(|(c, _)| short(c) == *s).map(|c| c.1)
    }

    /// There are new words. The list may be another one, and what counted may not count any more.
    fn moved_on(&mut self, now: u64, random: Random) {
        let ours = |c: &Cid| self.words.word(c).is_some_and(|w| w.clock >= self.from);
        let shown: Vec<Cid> = self.words.shown().into_iter().filter(ours).collect();
        let (there, before): (HashSet<Cid>, HashSet<Cid>) =
            (shown.iter().copied().collect(), self.noted.iter().copied().collect());
        for c in self.noted.iter().filter(|c| !there.contains(*c)) {
            self.dos.push(Do::Unnoted(*c));
            let Some(Word { by, kind: Kind::Out { .. }, .. }) = self.words.word(c) else { continue };
            let who = self.words.about(c).expect("just seen");
            if self.state().outranks(&self.me, &who) && self.state().member(&who).is_some() {
                self.dos.push(Do::Again { who, by: *by });
            }
        }
        self.dos.extend(shown.iter().filter(|c| !before.contains(*c)).map(|c| Do::Noted(*c)));
        self.noted = shown;
        self.clock = self.clock.max(self.state().clock);
        self.casts.insert(self.state().roster, self.state().cast());
        for m in self.state().cast() {
            self.logs.entry(m).or_default();
        }
        // Of what was passed on, whatever doesn't count any more, or was said with other rights than we thought, is taken back.
        let mut back = vec![];
        for ((m, g), log) in &self.logs {
            let most = self.limit(m, *g).unwrap_or(0);
            let other = |(n, r): (&u32, &Raw)| (*n <= log.shown && r.may != self.judge(&r.signed.front)).then_some(*n);
            let first = log.raw.iter().filter(|(n, _)| **n > log.base).find_map(other).unwrap_or(u32::MAX);
            let to = log.shown.min(most.max(log.base)).min(first.saturating_sub(1));
            if to < log.shown {
                back.push((*m, *g, to));
            }
        }
        for (by, generation, to) in back {
            self.dos.push(Do::Undo { by, generation, from: to + 1 });
            self.logs.get_mut(&(by, generation)).expect("just seen").shown = to;
        }
        self.retag();
        // The link may be another one.
        self.knocks_for = 0;
        self.key_due = None;
        self.mark_dirty("main");
        for n in std::mem::take(&mut self.words.dirty) {
            self.mark_dirty(&format!("w/{n:04x}"));
        }
        self.news_soon(3, now, random);
    }

    // ---- writing ----------------------------------------------------------------------------------------

    /// Takes a record of ours. It goes out as soon as there is a key that exactly the members have. It gets its number when all of the
    /// lane was read, so that a phone with old notes doesn't use one twice.
    #[allow(clippy::too_many_arguments)]
    pub fn write(
        &mut self,
        body: Vec<u8>,
        nonce: [u8; 8],
        clock: u64,
        at: u64,
        me: &Pair,
        now: u64,
        random: Random,
    ) -> Id {
        let id = self.hold(body, nonce, clock, at);
        self.number(me, now, random);
        self.pass_on(now);
        id
    }

    /// The same without signing it yet. That comes with `time`.
    pub fn hold(&mut self, body: Vec<u8>, nonce: [u8; 8], clock: u64, at: u64) -> Id {
        self.clock = self.clock.max(clock);
        self.held.push(Held { body, nonce, clock, at, list: short(&self.state().roster), again: false });
        self.mark_dirty("main");
        id_of(&self.words.group, &self.me, &nonce)
    }

    /// Seals something that only one of the members can open.
    pub fn seal_for(&self, m: &Mid, plain: &[u8], random: Random) -> Option<(Point, Vec<u8>)> {
        let to = self.box_of(m, self.state().member(m)?.generation);
        let once = Pair::new(random);
        let key = one_key(&self.words.group, &once.shared(&to)?, &once.point, &to);
        Some((once.point, seal(&key, b"for-one", plain)))
    }

    pub fn open_for(&self, once: &Point, sealed: &[u8]) -> Option<Vec<u8>> {
        let key = |p: &Pair| Some(one_key(&self.words.group, &p.shared(once)?, once, &p.point));
        self.pairs.iter().find_map(|p| open(&key(&p.1)?, b"for-one", sealed))
    }

    fn number(&mut self, me: &Pair, now: u64, random: Random) {
        if !self.caught || self.copied || !self.catch_up(now) {
            return;
        }
        // Those that had a number already wait until no more of ours come that we didn't know, or they would hit the next used one.
        let (wait, go): (Vec<Held>, Vec<Held>) =
            std::mem::take(&mut self.held).into_iter().partition(|h| h.again && self.quiet_from > now);
        self.held = wait;
        for h in go {
            let no = self.logs.get(&(self.me, self.generation)).map_or(0, Log::last) + 1;
            self.own(no, h, me, random);
        }
    }

    fn own(&mut self, no: u32, h: Held, me: &Pair, random: Random) {
        let alone = self.state().members.len() < 2;
        let signed = Signed::new(&self.words.group, self.front(no, h.nonce, h.clock, h.at, h.list), h.body, me, random);
        let digest = signed.digest(&self.words.group);
        // If nobody else is there, nobody will ever get it.
        let raw = Raw { signed, digest, roster: [0; 32], at: alone.into(), stub: false, may: 0 };
        self.dirty.insert(raw_key(&raw));
        let log = self.logs.entry((self.me, self.generation)).or_default();
        log.raw.insert(no, raw);
        log.advance();
        self.mark_dirty("main");
        if !alone {
            self.job(About::Own(no), None);
        }
    }

    fn front(&self, no: u32, nonce: [u8; 8], clock: u64, at: u64, list: Short) -> Front {
        Front { spot: Spot { by: self.me, generation: self.generation, no }, clock, at, list, nonce }
    }

    /// Whether the host has it, or everybody. None if it isn't here any more, and then everybody has it.
    pub fn at_host(&self, no: u32) -> Option<bool> {
        Some(self.logs.get(&(self.me, self.generation))?.raw.get(&no)?.at > 0)
    }

    /// The text of a record is erased, and the rest stays for those who don't have it yet. It can be here under two numbers, and there can
    /// be another one with its number that stays.
    pub fn forget(&mut self, s: &Spot, id: Option<&Id>) {
        let group = self.words.group;
        let Some(log) = self.logs.get_mut(&(s.by, s.generation)) else { return };
        let with: Vec<&Front> = log
            .raw
            .get(&s.no)
            .into_iter()
            .chain(log.twins.iter().filter(|t| t.signed.front.spot.no == s.no))
            .map(|r| &r.signed.front)
            .collect();
        let only = if let [one] = &with[..] { Some(one.id(&group)) } else { None };
        let id = id.copied().filter(|id| with.iter().any(|f| f.id(&group) == *id)).or(only);
        let is = |f: &Front| id.map_or(f.spot.no == s.no, |id| f.id(&group) == id);
        let mut all = vec![];
        for r in log.raw.values_mut().chain(&mut log.twins).filter(|r| is(&r.signed.front)) {
            (r.signed, r.stub) = (r.signed.bare(Why::Gone), false);
            self.dirty.insert(raw_key(r));
            all.push(r.signed.front.spot);
        }
        let mine = s.by == self.me && s.generation == self.generation;
        if mine {
            // One that waits for another number doesn't need it any more.
            self.held.retain(|h| !h.again || Some(id_of(&group, &s.by, &h.nonce)) != id);
            self.dirty.insert("main".into());
        }
        for s in &all {
            if self.bare.remove(s).is_some() {
                self.dirty.insert("main".into());
            }
            for j in self.jobs.iter_mut().filter(|j| matches!(&j.about, About::Relay(x, _) if x == s)) {
                j.load = None;
            }
            if let Some(j) = self.jobs.iter_mut().find(|j| mine && j.about == About::Own(s.no)) {
                (j.load, j.under) = (None, None);
            }
        }
    }

    pub fn wish(&mut self, act: Act, now: u64) {
        self.wishes.push(Wish { act, since: now });
        self.mark_dirty("main");
    }

    /// Takes back what wasn't said yet.
    pub fn unwish(&mut self, which: impl Fn(&Act) -> bool) {
        self.wishes.retain(|w| !which(&w.act));
        self.mark_dirty("main");
    }

    /// Whether it is so already.
    fn is_so(&self, a: &Act) -> bool {
        let s = self.state();
        match a {
            Act::Add(c) => s.member(&c.id()).is_some(),
            Act::Remove(who) => s.member(who).is_none(),
            Act::Admin { who, on } => s.is_admin(who) == *on || s.member(who).is_none(),
            Act::Leave => s.member(&self.me).is_none(),
            Act::Phone { row, .. } => s.member(&self.me).is_none_or(|m| m.key == row.key),
            Act::Keep => self.words.unclaimed(&self.me).is_empty(),
            Act::Name(n) => s.name == *n,
            Act::About(n) => s.about == *n,
            Act::Picture(p) => s.picture == *p,
            Act::Gone(g) => s.gone == *g,
            Act::May(m) => s.may == *m,
            Act::Link(l) => s.link == *l,
        }
    }

    /// Whether we could do this now.
    pub fn could_do(&self, a: &Act) -> bool {
        self.words.says(&self.me, a, &|m| self.ends(m)).is_some()
    }

    /// Whether nobody is above us, so that nobody of those who stay can say for sure what still counts when we leave.
    pub fn is_top(&self) -> bool {
        self.state().admins.first() == Some(&self.me)
    }

    /// What our old phone said and our new one didn't know when it was signed. It counts when we say that it was us.
    pub fn unclaimed(&self) -> Vec<Cid> {
        self.words.unclaimed(&self.me)
    }

    /// Does what we want to do. A word that was said stays, so nothing has to be done twice. Several people who come in at once get one key.
    fn wishes(&mut self, me: &Pair, now: u64, random: Random) {
        let (under, roster) = (self.last_epoch(), self.state().roster);
        // Our own new phone goes first.
        self.wishes.sort_by_key(|w| !matches!(w.act, Act::Phone { .. }));
        for w in std::mem::take(&mut self.wishes) {
            self.mark_dirty("main");
            if !self.is_so(&w.act) && (self.is_member() || matches!(w.act, Act::Phone { .. })) {
                self.act(&w.act, me, now, random);
            }
        }
        for (who, leave, at) in self.words.to_confirm() {
            // Somebody left. The program of the next admin above them says that it was seen, and then others.
            let Some(k) = self.words.confirmers(&who).iter().position(|a| *a == self.me) else { continue };
            if (at >> CLOCK_SECOND) + k as u64 * CONFIRM_TIME <= now && self.is_member() {
                if let Some(k) = self.words.confirm(&self.me, &who, &leave, &|m| self.ends(m)) {
                    self.say(k, me, now, random);
                }
            }
        }
        let s = self.state();
        if s.roster != roster && s.members.len() > 1 && self.is_member() && self.current().is_none() {
            self.new_key(under, me, now, random);
        }
    }

    /// Says that we leave, after all that still has to go out. This is the last that this group does. What comes out is all that has to be
    /// put at the host, already sealed, so that no key has to stay here. None if it can't be said yet.
    pub fn farewell(
        &mut self,
        next: Option<Mid>,
        read: Place,
        me: &Pair,
        now: u64,
        random: Random,
    ) -> Option<Vec<(Tag, Vec<u8>)>> {
        if !self.caught || self.copied {
            return None;
        }
        self.time(me, now, random);
        if !self.is_member() || self.state().members.len() < 2 {
            return Some(vec![]);
        }
        if self.current().is_none() {
            // Somebody else was out just before, and every key is with them too. Nobody makes a new one for us after this.
            self.new_key(self.last_epoch(), me, now, random)?;
        }
        let under = self.last_epoch()?;
        self.look(None);
        self.leave_nothing_behind(under);
        let mut out = vec![];
        for last in [false, true] {
            if last {
                if let Some(who) = next {
                    // It doesn't matter if they are one already.
                    let _ = self.act(&Act::Admin { who, on: true }, me, now, random);
                }
                self.act(&Act::Leave, me, now, random)?;
                self.tell_apart(under);
            }
            while self.wants() && out.len() < 200 {
                out.extend(self.next(read, me, now, random));
                self.fly.clear();
            }
        }
        Some(out)
    }

    /// Those who don't have the key of now, because they know another list than we do, can't open what goes out under it. For each of them
    /// the words that we said, and then others that they lack, are sealed alone.
    fn tell_apart(&mut self, now: Eid) {
        let Some(clock) = self.epoch(&now).map(|e| e.clock) else { return };
        let mut out = vec![];
        for m in self.state().members.iter().map(|m| m.id).filter(|m| *m != self.me) {
            let (under, new) = if let Some(Heard { news: n, .. }) = self.heard.get(&m) {
                if n.epochs.contains(&now) || self.comes(&named(&now), &self.reach(&m, n)) {
                    continue;
                }
                (self.common(&m, n), self.unknown_to(n))
            } else {
                // Not heard since this program runs. If there is a later key for another list, they may be on that side.
                let other =
                    |e: &&Epoch| e.clock > clock && e.roster != [0; 32] && e.has(&m) && self.mine_in(e).is_some();
                let ours = |c: &&Cid| self.words.word(c).is_some_and(|w| w.by == self.me);
                let later = self.epochs.iter().filter(other).max_by_key(|e| (e.clock, e.id));
                // If we came back by a door and haven't heard them since, maybe they have no key of ours, but they heard us knock.
                let door = || self.epochs.iter().find(|e| e.roster == [0; 32] && self.mine_in(e).is_some());
                (later.or_else(door), self.words.line().filter(ours).copied().collect())
            };
            let Some(under) = under else { continue };
            let (own, rest): (Vec<Cid>, Vec<Cid>) =
                new.into_iter().partition(|c| self.words.word(c).is_some_and(|w| w.by == self.me));
            // Our last word is that we leave.
            let first = own.len().saturating_sub(APART_MOST);
            let about = |c: Cid| {
                // At a door the word about our new phone is said once for all. It is long.
                let open = under.roster == [0; 32] && self.fits_under(under, &c);
                (if open { About::Word(c) } else { About::WordFor(c, m) }, under.id)
            };
            out.extend(own.into_iter().skip(first).chain(rest).take(APART_MOST).map(about));
        }
        out.into_iter().for_each(|(about, under)| self.job(about, Some(under)));
    }

    /// Nobody can ask us later. So what somebody lacks by the last that we heard of them goes out once more, first what we said ourselves,
    /// since the word that we leave can't be understood without it.
    fn leave_nothing_behind(&mut self, under: Eid) {
        let there = self.state().members.iter().filter_map(|m| self.heard.get(&m.id));
        let lacks: HashSet<Cid> = there.flat_map(|h| self.unknown_to(&h.news)).collect();
        let open = |c: &Cid| self.jobs.iter().any(|j| matches!(&j.about, About::Word(o) if o == c));
        let mut all: Vec<Cid> = self.words.line().filter(|c| lacks.contains(*c) && !open(c)).copied().collect();
        all.sort_by_key(|c| self.words.word(c).is_none_or(|w| w.by != self.me));
        all.into_iter().take(FAREWELL_MOST).for_each(|c| self.job(About::Word(c), Some(under)));
    }

    // ---- reading ----------------------------------------------------------------------------------------

    /// Whether this block may be for this group. The day is needed for those who knock.
    pub fn knows(&mut self, tag: &Tag, now: u64) -> bool {
        if self.knocks_for != now / DAY {
            self.knocks_for = now / DAY;
            let link = self.state().link.map(|l| link_door(&self.words.group, &l));
            let doors = self.doors.iter().map(|d| d.1).chain(link);
            self.knocks = doors.flat_map(|d| knock_tags(&d, now / DAY).into_iter().map(move |t| (t, d))).collect();
        }
        self.tags.contains_key(tag)
            || self.knocks.contains_key(tag)
            || self.fly.iter().any(|f| f.tag == *tag)
            || self.answered(tag).is_some()
    }

    fn answered(&self, tag: &Tag) -> Option<usize> {
        self.visits.iter().position(|v| v.tags.contains(tag))
    }

    /// With which key somebody signs. That of a new phone is known from its knock, until its word is here.
    fn signer(&self, by: &Mid, generation: u32) -> Option<Point> {
        self.words.key_of(by, generation).or_else(|| {
            self.visits.iter().find_map(|v| match &v.knock.who {
                Who::Back { by: b, generation: g, key, .. } if b == by && *g == generation => Some(*key),
                _ => None,
            })
        })
    }

    fn knocked(&mut self, door: Key, block: &[u8], now: u64, random: Random) -> Option<()> {
        let k = Knock::open(&door, block)?;
        let group = self.words.group;
        match &k.who {
            Who::Back { by, generation, key, proof, .. } => {
                // Nothing has to be known of what they know, only that it is them.
                let (owner, context) = self.words.owner(by).filter(|_| *by != self.me)?;
                let new = proof.is_some_and(|p| renews(&owner, &context, *generation, key, &p));
                let Some(m) = self.state().member(by) else {
                    // They hear that they aren't in it any more and why, and nothing else.
                    let theirs = new || self.words.key_of(by, *generation) == Some(*key);
                    return if theirs { self.visit(k, door, now, random) } else { None };
                };
                let same = *generation == m.generation && *key == m.key;
                if !same && !(new && *generation > m.generation) {
                    return None;
                }
                let e = Epoch::at_door(&group, &door, *by, *generation, key, now);
                self.keep_epoch(e, None, random, now);
            }
            Who::Ask(card) => {
                let link = self.state().link.is_some_and(|l| link_door(&group, &l) == door);
                let there = self.state().member(&card.id()).is_some();
                if !link || there || !card.holds(&group) || !self.state().may(&self.me, may::ADD) {
                    return None;
                }
            }
        }
        self.visit(k, door, now, random)
    }

    fn visit(&mut self, k: Knock, door: Key, now: u64, random: Random) -> Option<()> {
        if self.visits.iter().any(|v| v.knock.once == k.once && self.is_back(v)) {
            return None;
        }
        let asks = matches!(k.who, Who::Ask(_));
        // Whoever came later than they did, or has a new phone, may not have all that is for them.
        let mine = self.state().member(&self.me)?;
        let less = match &k.who {
            Who::Back { by, .. } => self.state().member(by).is_some_and(|m| m.since < mine.since) || self.from_answer,
            Who::Ask(_) => false,
        };
        let due = now + 10 + below(20 * self.state().members.len() as u64, random) + if less { 900 } else { 0 };
        self.mark_dirty("main");
        if let Some(v) = self.visits.iter_mut().find(|v| v.knock.once == k.once) {
            match (&v.answer, k.have) {
                (Some(a), Some((from, bits))) if a.from == from => {
                    v.todo.extend((0..a.len()).filter(|i| bits.get(i / 8).is_none_or(|b| b >> (i % 8) & 1 == 0)));
                }
                _ if asks && v.due.is_none() && v.answer.is_none() => {}
                // Whoever knocks again doesn't wait longer for it.
                _ => (v.due, v.answer, v.todo) = (Some(v.due.map_or(due, |d| d.min(due))), None, BTreeSet::new()),
            }
            return Some(());
        }
        if self.visits.len() >= 32 {
            self.visits.remove(0);
        }
        if let Who::Ask(card) = &k.who {
            self.dos.push(Do::Asks { once: k.once, name: card.name.clone() });
        }
        let due = (!asks).then_some(due);
        let tags = answer_tags(&door, &k.once);
        self.visits.push(Visit {
            tags,
            knock: k,
            door,
            due,
            answer: None,
            todo: BTreeSet::new(),
            since: now,
            other: Default::default(),
        });
        Some(())
    }

    /// Who asks to be let in and has no answer yet.
    pub fn asking(&self) -> Vec<(Point, String)> {
        let of = |v: &Visit| match &v.knock.who {
            Who::Ask(c) if v.due.is_none() && v.answer.is_none() => Some((v.knock.once, c.name.clone())),
            _ => None,
        };
        self.visits.iter().filter_map(of).collect()
    }

    /// They are let in, or not. In that case they hear nothing.
    pub fn let_in(&mut self, once: &Point, yes: bool, now: u64) {
        self.mark_dirty("main");
        let Some(i) = self.visits.iter().position(|v| v.knock.once == *once) else { return };
        if !yes {
            self.visits.remove(i);
            return;
        }
        self.visits[i].due = Some(now);
        if let Who::Ask(card) = self.visits[i].knock.who.clone() {
            self.wish(Act::Add(card), now);
        }
    }

    /// Whether they have the key of now, so that nobody has to answer any more.
    fn is_back(&self, v: &Visit) -> bool {
        let (who, generation) = match &v.knock.who {
            Who::Back { by, generation, .. } => (*by, *generation),
            Who::Ask(c) => (c.id(), 0),
        };
        let now = self.current().map(|e| e.id);
        self.heard.get(&who).is_some_and(|h| {
            h.when >= v.since && h.news.generation == generation && now.is_some_and(|n| h.news.epochs.contains(&n))
        })
    }

    /// Whether more than half of the others have been heard with the key of now. Until then somebody who came back goes on knocking,
    /// because the first answer could be from somebody who isn't in the group any more.
    pub fn among_them(&self) -> bool {
        let Some(now) = self.current().map(|e| e.id) else { return false };
        let others = self.state().members.iter().filter(|m| m.id != self.me);
        let (mut all, mut heard) = (0, 0);
        for m in others {
            all += 1;
            heard += usize::from(self.heard.get(&m.id).is_some_and(|h| h.news.epochs.contains(&now)));
        }
        self.is_member() && heard * 2 > all
    }

    fn visits(&mut self, me: &Pair, now: u64, random: Random) {
        self.visits.retain(|v| v.since + 14 * DAY > now);
        for i in 0..self.visits.len() {
            if self.is_back(&self.visits[i]) {
                let v = &mut self.visits[i];
                (v.due, v.todo) = (None, BTreeSet::new());
                continue;
            }
            let v = &self.visits[i];
            if v.due.is_none_or(|d| d > now) {
                continue;
            }
            if matches!(&v.knock.who, Who::Ask(c) if self.state().member(&c.id()).is_none()) {
                continue;
            }
            let who = match &v.knock.who {
                Who::Back { by, .. } => *by,
                Who::Ask(c) => c.id(),
            };
            let (door, once) = (v.door, v.knock.once);
            let Some(b) = self.welcome(&who, me, random) else { continue };
            let Some(a) = Answer::new(&door, &once, &b, random) else { continue };
            let v = &mut self.visits[i];
            (v.due, v.todo) = (None, (0..a.len()).collect());
            v.answer = Some(a);
        }
    }

    pub fn block(&mut self, at: Place, block: &[u8], me: &Pair, now: u64, random: Random) {
        let tag: Tag = block[..16].try_into().expect("16");
        if let Some(i) = self.fly.iter().position(|f| f.tag == tag && f.sum == hash("block", &[block])) {
            for (no, _) in self.fly.remove(i).parts {
                if let Some(j) = self.jobs.iter_mut().find(|j| j.no == no) {
                    j.open -= 1;
                }
            }
            self.jobs.retain(|j| j.open > 0 || !j.todo.is_empty() || j.load.is_none());
        }
        if let Some(door) = self.knocks.get(&tag).copied() {
            self.knocked(door, block, now, random);
        }
        if let Some(i) = self.answered(&tag) {
            let people = self.state().members.len() as u64;
            let v = &mut self.visits[i];
            if let (None, Some((from, i, n))) = (&v.answer, answer_from(&v.door, &v.knock.once, block)) {
                // Somebody else was faster. If the rest of it doesn't come, somebody goes on soon. Even a whole one could be from
                // somebody who isn't in the group any more, so we look again later.
                if v.other.0 != from {
                    v.other = (from, BTreeSet::new());
                }
                v.other.1.insert(i);
                let (least, each) = if v.other.1.len() < n { (120, 20) } else { (1800, 600) };
                let due = now + least + below(each * people, random);
                v.due = v.due.map(|_| due);
            }
        }
        let Some(&(eid, i, n)) = self.tags.get(&tag) else { return };
        let Some(k) = self.epochs.iter().position(|e| e.id == eid) else { return };
        let (roster, row) = (self.epochs[k].roster, &self.epochs[k].rows[i]);
        let Some(plain) = row.open(n, block) else { return };
        let (who, generation, next) = (row.who, row.generation, row.next);
        let ours = who == self.me && generation == self.generation;
        let came = Came { at, roster, under: eid, rung: false };
        let frames = read_frames(&plain);
        if let Some(Frame::Mark { signature, upto }) = frames.last() {
            let hash = mark_hash(&self.words.group, &eid, n, &plain[..*upto]);
            let key = self.signer(&who, generation);
            if key.is_some_and(|k| signed(&k, &hash, signature)) {
                if ours && n >= next && self.caught {
                    // This phone has read everything, so another one is at work with the same key.
                    self.copied = true;
                }
                self.goes_on(k, i, n);
            }
        }
        // What the phones say about themselves doesn't wear a key out. Messages do.
        let said = frames.iter().any(|f| matches!(f, Frame::First(p) if p.front.spot.no > 0));
        for f in frames {
            match f {
                Frame::First(_) | Frame::Slice { .. } => self.slice(f, came, now, random),
                Frame::News { signature, bytes } => drop(self.news(&signature, &bytes, me, now, random)),
                Frame::Sums { by, generation, from, sums } => self.sums(&who, by, generation, from, &sums),
                Frame::Mark { .. } => {}
            }
        }
        if let Some(e) = self.epochs.iter_mut().find(|e| said && e.id == eid && !e.used) {
            e.used = true;
            self.mark_dirty(&format!("e/{}", hexed(&eid)));
        }
        self.pass_on(now);
    }

    fn slice(&mut self, f: Frame, came: Came, now: u64, random: Random) {
        match f {
            Frame::First(p) => self.first(p, came, now, random),
            Frame::Slice { of, i, part, next } => {
                if let Some((p, _)) = self.parts.get_mut(&of) {
                    p.add(i, part, next);
                    self.mark_dirty("parts");
                    self.maybe_whole(&of, came, now, random);
                } else {
                    self.early.push_back((of, i, part, next));
                    if self.early.len() > 256 {
                        self.early.pop_front();
                    }
                }
            }
            _ => {}
        }
    }

    fn first(&mut self, mut p: Part, came: Came, now: u64, random: Random) {
        let (group, s) = (self.words.group, p.front.spot);
        let digest = p.digest(&group);
        if self.logs.get(&(s.by, s.generation)).is_some_and(|l| l.raw.get(&s.no).is_some_and(|r| r.digest == digest)) {
            self.saw(named(&digest), &came);
        }
        if let Some(log) = self.logs.get_mut(&(s.by, s.generation)).filter(|_| s.no > 0) {
            let whole = |r: &Raw| !(r.stub && matches!(r.signed.body, Body::Hash(..)));
            let have = log.raw.get_mut(&s.no).into_iter().chain(&mut log.twins).find(|r| r.digest == digest);
            if let Some(r) = have {
                r.at = r.at.max(came.at);
                let bare = p.whole().is_some_and(|w| matches!(w.body, Body::Hash(..)));
                if r.roster == [0; 32] && !bare {
                    r.roster = came.roster;
                }
                self.dirty.insert(raw_key(r));
                if whole(r) || bare {
                    return;
                }
            }
            if s.no <= log.base || s.no > log.count() + 4096 {
                return;
            }
        }
        if s.no > 0 && self.limit(&s.by, s.generation).is_none_or(|l| s.no > l) {
            return;
        }
        // One that was deleted while it was still under way comes without its text, and the rest of the slices never does.
        if self.parts.contains_key(&digest) && p.whole().is_none() {
            return;
        }
        let Some(key) = self.signer(&s.by, s.generation) else { return };
        if !p.holds(&group, &key) {
            return;
        }
        let mine = |e: &(Digest, u8, Vec<u8>, [u8; 32])| e.0 == digest;
        for (_, i, part, next) in self.early.iter().filter(|e| mine(e)).cloned().collect::<Vec<_>>() {
            p.add(i, part, next);
        }
        self.early.retain(|e| !mine(e));
        if self.parts.len() > 200 {
            let old = self.parts.iter().min_by_key(|(_, p)| p.1).map(|(d, _)| *d);
            old.map(|d| self.parts.remove(&d));
        }
        self.parts.insert(digest, (p, now));
        self.mark_dirty("parts");
        self.maybe_whole(&digest, came, now, random);
    }

    fn saw(&mut self, what: [u8; 32], came: &Came) {
        if came.rung {
            return;
        }
        let (first, last) = self.seen.entry((what, came.under)).or_insert((came.at, came.at));
        (*first, *last) = (came.at.min(*first), came.at.max(*last));
    }

    /// Where the first and the last copy under a key stand. One that still waits here to go out comes after everything else.
    fn copies(&self, what: &[u8; 32], under: &Eid) -> Option<(Place, Place)> {
        let waits = self.jobs.iter().filter(|j| j.under.as_ref() == Some(under)).any(|j| match &j.about {
            About::Word(c) => c == what,
            About::Key(e) => named(e) == *what,
            About::Relay(s, None) => {
                let r = self.logs.get(&(s.by, s.generation)).and_then(|l| l.raw.get(&s.no));
                r.is_some_and(|r| named(&r.digest) == *what)
            }
            _ => false,
        });
        let seen = self.seen.get(&(*what, *under)).copied();
        if waits {
            return Some((seen.map_or(Place::MAX, |s| s.0), Place::MAX));
        }
        seen
    }

    /// Which keys somebody will have when they read on from where they were, and from which place on. A word or a key that they still
    /// come by brings the next one, and so on.
    fn reach(&self, m: &Mid, n: &News) -> HashMap<Eid, Place> {
        let mut all: HashMap<Eid, Place> = n.epochs.iter().map(|e| (*e, n.read)).collect();
        let mut open: Vec<(&Eid, Vec<Cid>)> = vec![];
        let same = n.head == self.words.head();
        let new: HashSet<Cid> = if same { HashSet::new() } else { self.unknown_to(n).into_iter().collect() };
        for (e, k) in self.carriers.iter().filter(|(e, _)| !all.contains_key(*e)) {
            if self.epoch(e).is_some_and(|e| e.has(m)) {
                // The key waits on their phone until they know everybody whom it is for, and what went out under it by then passes them by.
                let brings = k.cast.iter().filter_map(|(m, g)| self.words.brings(m, *g));
                open.push((e, brings.filter(|c| new.contains(c)).collect()));
            }
        }
        loop {
            let mut more = vec![];
            for (e, needs) in open.iter().filter(|o| !all.contains_key(o.0)) {
                let at = |what: &[u8; 32]| {
                    let one = |(under, from): (&Eid, &Place)| {
                        let (first, last) = self.copies(what, under)?;
                        [first, last].into_iter().find(|p| p >= from)
                    };
                    all.iter().filter_map(one).min()
                };
                let known = needs.iter().map(at).try_fold(0, |a, p| Some(a.max(p?)));
                more.extend(at(&named(*e)).zip(known).map(|(a, b)| (**e, a.max(b))));
            }
            if more.is_empty() {
                return all;
            }
            all.extend(more);
        }
    }

    /// The words that somebody doesn't have, by what they say.
    fn unknown_to(&self, n: &News) -> Vec<Cid> {
        self.words.unknown_to(n.tips.iter().chain(&n.back))
    }

    /// Whether somebody will find a copy that they can open, when they read on.
    fn comes(&self, what: &[u8; 32], reach: &HashMap<Eid, Place>) -> bool {
        reach.iter().any(|(e, from)| self.copies(what, e).is_some_and(|p| p.1 >= *from))
    }

    fn maybe_whole(&mut self, d: &Digest, came: Came, now: u64, random: Random) {
        let Some(signed) = self.parts.get(d).and_then(|p| p.0.whole()) else { return };
        self.parts.remove(d);
        self.mark_dirty("parts");
        let s = signed.front.spot;
        if s.no == 0 {
            let Body::Whole(b) = &signed.body else { return };
            match Carry::read(b) {
                Some(Carry::Word(w)) => {
                    self.saw(w.id(), &came);
                    self.take_words(vec![*w], now, random);
                }
                Some(Carry::Key(k)) => {
                    self.saw(named(&k.boxes.id()), &came);
                    self.take_key(k, now, random);
                }
                Some(Carry::One { to, once, sealed }) if to == self.me => {
                    let group = self.words.group;
                    let open = |(_, p, _): &(u32, Pair, u64)| {
                        open(&one_key(&group, &p.shared(&once)?, &once, &p.point), &group, &sealed)
                    };
                    let Some(plain) = self.pairs.iter().find_map(open) else { return };
                    let Some(s) = Signed::read(&mut Reader(&plain)) else { return };
                    if s.front.spot.no == 0 {
                        let Body::Whole(b) = &s.body else { return };
                        match Carry::read(b) {
                            // A word stands for itself.
                            Some(Carry::Word(w)) => self.take_words(vec![*w], now, random),
                            Some(Carry::List(cast)) => self.take_list(cast, now, random),
                            _ => {}
                        }
                        return;
                    }
                    for f in (0..s.slices()).flat_map(|i| read_frames(&s.frame(&group, i))) {
                        // Nobody else could open this copy.
                        self.slice(f, Came { roster: [0; 32], under: [0; 8], ..came }, now, random);
                    }
                }
                Some(Carry::One { .. } | Carry::List(_)) | None => {}
            }
            return;
        }
        let stub = matches!(signed.body, Body::Hash(..));
        self.saw(named(d), &came);
        // Whoever had the key of one without its text wasn't given the text.
        let roster = if stub { [0; 32] } else { came.roster };
        let mut r = Raw { digest: *d, roster, at: came.at, stub, may: 0, signed };
        r.may = self.judge(&r.signed.front);
        let said = self.said(&r, false);
        if !stub {
            self.bare.remove(&s);
        } else if self.bare.len() < BARE_MOST
            && !(matches!(r.signed.body, Body::Hash(_, Why::Before)) && self.was_before(&r))
        {
            self.bare.insert(s, now);
        }
        let log = self.logs.entry((s.by, s.generation)).or_default();
        self.dirty.insert(raw_key(&r));
        match log.raw.get(&s.no) {
            None => drop(log.raw.insert(s.no, r)),
            Some(o) if o.digest == *d => {
                // It was here without its text, and somebody had that.
                log.raw.insert(s.no, r);
                if s.no <= log.shown {
                    self.dos.push(said);
                }
            }
            Some(_) => {
                if log.twins.len() < 64 && !log.twins.iter().any(|t| t.digest == *d) {
                    if let Do::Said { front, id, body, gone, may, .. } = said {
                        self.dos.push(Do::Said { front, id, body, gone, may, twin: true });
                    }
                    log.twins.push(r);
                    log.again_from(s.no);
                }
            }
        }
        log.advance();
        if (s.by, s.generation) == (self.me, self.generation) {
            self.used_again(d, now);
        }
        self.news_gap = 0;
        self.mark_dirty("main");
        self.news_soon(4, now, random);
    }

    /// A record of ours came that these notes didn't know, so they were old, and what was written with them took numbers that were used.
    /// Clocks only go forward, so what is newer than the one that came and has no higher number was written with the old notes.
    fn used_again(&mut self, came: &Digest, now: u64) {
        let Some(log) = self.logs.get(&(self.me, self.generation)) else { return };
        let mut all = log.raw.values().chain(&log.twins);
        let Some(first) = all.find(|r| r.digest == *came).map(|r| r.signed.front.clone()) else { return };
        self.once_more(first.spot.no, first.clock);
        self.quiet_from = now + 600;
    }

    /// Whoever came into the group after a number, or has cleared it away, never looks at another record with it. So those of ours up to
    /// there that are newer go out once more behind all others. Each is known by what its writer drew for it, and whoever has it already
    /// sees nothing new.
    fn once_more(&mut self, upto: u32, after: u64) {
        let Some(log) = self.logs.get(&(self.me, self.generation)) else { return };
        let all = || log.raw.values().chain(&log.twins);
        let higher = |f: &Front| all().any(|o| o.signed.front.nonce == f.nonce && o.signed.front.spot.no > f.spot.no);
        let mut again: Vec<Held> = all()
            .filter(|r| r.signed.front.clock > after && r.signed.front.spot.no <= upto)
            .filter(|r| !higher(&r.signed.front) && !self.held.iter().any(|h| h.nonce == r.signed.front.nonce))
            .filter_map(|r| {
                let (f, Body::Whole(b)) = (&r.signed.front, &r.signed.body) else { return None };
                // One that only fills a number doesn't need another.
                let (body, nonce, clock, at, list) = (b.clone(), f.nonce, f.clock, f.at, f.list);
                (*b != [0]).then_some(Held { body, nonce, clock, at, list, again: true })
            })
            .collect();
        again.sort_by_key(|h| h.clock);
        self.held.extend(again);
        self.mark_dirty("main");
    }

    /// Looks at what somebody has of ours. If all of them have more than we do, our notes were old and nobody can give us the rest any
    /// more. If they have as many and not the same, they can have others with those numbers.
    fn ours(&mut self, has: &Counts, now: u64) {
        let mine = (self.me, self.generation);
        let (Some((count, sum)), Some(log)) = (has.get(&mine), self.logs.get(&mine)) else { return };
        if *count > log.count() {
            let others = self.state().members.iter().filter(|m| m.id != self.me);
            let all = others.map(|m| self.has(&m.id).and_then(|h| h.get(&mine).map(|c| c.0)).unwrap_or(0)).min();
            let all = all.unwrap_or(0).min(log.count() + 4096);
            if all > log.count() {
                self.behind = Some((all, self.behind.map_or(now + 600, |b| b.1)));
            }
        } else if let (Some(a), Some(b)) = (log.sum_at(*count), sum) {
            if a != *b && ![a, *b].contains(&NO_SUM) {
                self.once_more(*count, 0);
                self.quiet_from = now + 600;
                // They stay different from now on, and that is no news.
                let log = self.logs.get_mut(&mine).expect("just seen");
                log.base_sum = NO_SUM;
                log.again_from(log.base + 1);
            }
        }
    }

    /// Goes on after the numbers that all others have. False as long as somebody could still give us what we had there.
    fn catch_up(&mut self, now: u64) -> bool {
        let Some((all, due)) = self.behind else { return true };
        let mine = (self.me, self.generation);
        if self.logs.get(&mine).map_or(0, Log::count) < all {
            if now < due {
                return false;
            }
            self.once_more(all, 0);
            let log = self.logs.entry(mine).or_default();
            // What we wrote under these numbers is on the phones of the others and not on this one.
            let (by, generation, from) = (mine.0, mine.1, log.count() + 1);
            self.dos.push(Do::Missing { by, generation, from, to: all });
            let old: Vec<u32> = log.raw.range(..=all).map(|(n, _)| *n).collect();
            self.dirty.extend(old.iter().filter_map(|n| log.raw.remove(n)).map(|r| raw_key(&r)));
            self.dirty.extend(log.twins.iter().filter(|t| t.signed.front.spot.no <= all).map(raw_key));
            log.twins.retain(|t| t.signed.front.spot.no > all);
            (log.base, log.base_sum, log.shown) = (all, NO_SUM, log.shown.max(all));
            log.sums.clear();
            log.advance();
            self.mark_dirty("main");
        }
        self.behind = None;
        true
    }

    fn said(&self, r: &Raw, twin: bool) -> Do {
        let body = match &r.signed.body {
            Body::Whole(b) => Some(b.clone()),
            // Either it was before we came, or we ask for it and most often get it soon.
            Body::Hash(_, Why::Before) => Some(vec![0]),
            Body::Hash(..) => None,
        };
        self.tell(r, body, twin)
    }

    fn tell(&self, r: &Raw, body: Option<Vec<u8>>, twin: bool) -> Do {
        let f = &r.signed.front;
        let gone = matches!(r.signed.body, Body::Hash(_, Why::Gone));
        Do::Said { front: f.clone(), id: f.id(&self.words.group), body, gone, may: self.judge(f), twin }
    }

    /// What the writer was allowed to do. This follows from the words and from what they wrote, so everybody comes to the same.
    fn judge(&self, f: &Front) -> u8 {
        if self.words.was_admin(&f.spot.by, f.spot.generation, f.spot.no, f.clock) {
            return may::ALL | ADMIN;
        }
        self.words.may_at(f.clock) & !may::TIDY
    }

    /// Passes on what is complete and whose time has come.
    fn pass_on(&mut self, now: u64) {
        let far = (now + CLOCK_AHEAD) << CLOCK_SECOND;
        let mut out = vec![];
        for ((m, g), log) in &self.logs {
            let most = self.limit(m, *g).unwrap_or(0).min(log.count());
            let mut shown = log.shown;
            while let Some(r) = log.raw.get(&(shown + 1)).filter(|r| shown < most && r.signed.front.clock <= far) {
                shown += 1;
                out.push((*m, *g, shown, self.said(r, false)));
            }
        }
        for (m, g, no, said) in out {
            if let Do::Said { front, .. } = &said {
                self.clock = self.clock.max(front.clock);
            }
            let log = self.logs.get_mut(&(m, g)).expect("just seen");
            log.shown = no;
            if let (Some(r), Do::Said { may, .. }) = (log.raw.get_mut(&no), &said) {
                if r.may != *may {
                    r.may = *may;
                    self.dirty.insert(raw_key(r));
                }
            }
            self.dos.push(said);
            self.mark_dirty("main");
        }
    }

    /// All of the lane was read. What the host doesn't show by now is lost, except for a block that is still being put there.
    pub fn look(&mut self, putting: Option<&Tag>) {
        self.caught = true;
        let lost: Vec<Fly> = self.fly.iter().filter(|f| putting != Some(&f.tag)).cloned().collect();
        self.fly.retain(|f| putting == Some(&f.tag));
        for (once, i) in lost.iter().filter_map(|f| f.answer) {
            if let Some(v) = self.visits.iter_mut().find(|v| v.knock.once == once && v.answer.is_some()) {
                v.todo.insert(i);
            }
        }
        for (no, slice) in lost.into_iter().flat_map(|f| f.parts) {
            if let Some(j) = self.jobs.iter_mut().find(|j| j.no == no) {
                j.open -= 1;
                j.todo.insert(slice);
            }
        }
    }

    // ---- news -------------------------------------------------------------------------------------------

    fn news_soon(&mut self, paces: u64, now: u64, random: Random) {
        let due = now + below(paces * 10, random);
        self.news_due = Some(self.news_due.map_or(due, |d| d.min(due)));
    }

    fn my_news(&mut self, read: Place) -> Vec<u8> {
        let clock = (self.news_clock + 1).max(self.clock);
        self.news_clock = clock;
        let s = self.state();
        let mut epochs: Vec<&Epoch> = self.epochs.iter().filter(|e| self.mine_in(e).is_some()).collect();
        epochs.sort_by_key(|e| std::cmp::Reverse((e.clock, e.id)));
        let own = self.boxes[&self.me];
        let count = |m: &(Mid, u32)| {
            let l = self.logs.get(m);
            l.map_or((0, FIRST_SUM), |l| (l.count(), l.sum_at(l.count()).expect("its own end")))
        };
        // The first of each phone is always among them, because nobody erases that one and those after it while somebody asks. The others
        // take turns.
        let mut first: BTreeMap<(Mid, u32), Spot> = BTreeMap::new();
        for s in self.bare.keys() {
            let f = first.entry((s.by, s.generation)).or_insert(*s);
            *f = if s.no < f.no { *s } else { *f };
        }
        let mut bare: Vec<Spot> = first.into_values().take(BARE_TOLD).collect();
        let rest: Vec<Spot> = self.bare.keys().filter(|s| !bare.contains(s)).copied().collect();
        let turn = self.news_no as usize * BARE_TOLD % rest.len().max(1);
        let left = (BARE_TOLD - bare.len()).min(rest.len());
        bare.extend(rest.iter().cycle().skip(turn).take(left));
        // What a word names that waits here, or a key. If there are many, they take turns.
        let lacks = self.waits.iter().flat_map(|w| self.words.lacks(w));
        // And the lists that records name. Without them nobody can tell for whom a record is.
        let known: HashSet<Short> = self.casts.keys().map(short).collect();
        let raws = self.logs.values().flat_map(|l| l.raw.values().chain(&l.twins));
        let lists = raws.map(|r| r.signed.front.list).filter(|c| !known.contains(c));
        let mut wants: BTreeSet<Short> = self.words.wants().into_iter().chain(lacks).chain(lists).collect();
        while wants.len() > TIPS {
            let k = self.news_no as usize % wants.len();
            wants.remove(&wants.iter().nth(k).copied().expect("just counted"));
        }
        let missing = |e: &&super::list::Ended| {
            let n = self.logs.get(&(e.id, e.generation)).map_or(0, Log::count);
            (n < e.upto).then_some((e.id, e.generation, n))
        };
        let more: Vec<_> = s.ended.iter().filter_map(|e| missing(&e)).collect();
        let turn = self.news_no as usize * 12 % more.len().max(1);
        let more = more.iter().cycle().skip(turn).take(more.len().min(12)).copied().collect();
        let mut news = News {
            by: self.me,
            generation: self.generation,
            clock,
            head: self.words.head(),
            roster: short(&s.roster),
            tips: self.words.tips().iter().take(TIPS).map(short).collect(),
            back: self.words.back(),
            wants: wants.into_iter().collect(),
            read,
            box_no: own.1,
            box_key: own.2,
            epochs: epochs.iter().take(EPOCHS_TOLD).map(|e| e.id).collect(),
            doors: self.doors.iter().rev().take(DOORS_TOLD).map(|d| door_name(&d.1)).collect(),
            counts: s.cast().iter().map(count).collect(),
            bare,
            more,
        };
        // It has to fit into a block, also with a mark. With 50 people there is room for only some of these, and they take turns.
        while news.write().len() > NEWS_MOST {
            if news.bare.len() > news.more.len() {
                news.bare.pop();
            } else if news.more.pop().is_none() && news.back.pop().is_none() && news.wants.pop().is_none() {
                break;
            }
        }
        news.write()
    }

    fn news(&mut self, signature: &[u8; 64], bytes: &[u8], me: &Pair, now: u64, random: Random) -> Option<()> {
        let n = News::read(bytes)?;
        let key = self.words.key_of(&n.by, n.generation)?;
        if !signed(&key, &news_hash(&self.words.group, bytes), signature) {
            return None;
        }
        let known = self.boxes.get(&n.by).copied();
        if known.is_none_or(|b| (n.generation, n.box_no) > (b.0, b.1)) && me.shared(&n.box_key).is_some() {
            self.boxes.insert(n.by, (n.generation, n.box_no, n.box_key));
            self.mark_dirty("main");
        }
        if n.by == self.me {
            if n.generation == self.generation {
                self.news_clock = self.news_clock.max(n.clock);
            }
            return None;
        }
        let old = |h: &Heard| (h.news.generation, h.news.clock) >= (n.generation, n.clock);
        if self.heard.get(&n.by).is_some_and(old) {
            return None;
        }
        let who = n.by;
        self.heard.insert(who, Heard { news: n, when: now });
        self.find_back();
        self.weigh(&who, now, random);
        Some(())
    }

    /// What somebody has, for each phone whose records count.
    fn has(&self, m: &Mid) -> Option<Counts> {
        let n = &self.heard.get(m)?.news;
        let cast = self.cast_named(&n.roster)?;
        let mut all: BTreeMap<_, _> =
            self.state().ended.iter().map(|e| ((e.id, e.generation), (e.upto, None))).collect();
        all.extend(n.more.iter().map(|(m, g, c)| ((*m, *g), (*c, None))));
        all.extend(cast.iter().zip(&n.counts).map(|(m, c)| (*m, (c.0, Some(c.1)))));
        Some(all)
    }

    fn weigh(&mut self, who: &Mid, now: u64, random: Random) {
        let more = |h: &Heard| h.news.tips.iter().any(|t| self.words.named(t).is_none());
        if self.heard.get(who).is_some_and(more) {
            self.lacking(now, random);
        }
        let Some(has) = self.has(who) else {
            // They have another list than any that we know, and maybe we know a word that they don't.
            if !self.lacks(who).is_empty() && !self.late.contains_key(who) {
                self.late.insert(*who, now + 20 + below(20 * self.state().members.len() as u64, random));
            }
            return self.lacking(now, random);
        };
        let member = self.state().member(who).is_some();
        let (mut less, mut differ, mut agree) = (false, vec![], vec![]);
        if member {
            self.ours(&has, now);
        }
        for ((m, g), (count, sum)) in &has {
            let Some(most) = self.limit(m, *g) else { continue };
            let Some(log) = self.logs.get(&(*m, *g)) else { continue };
            less |= (*count).min(most) > log.count();
            if *m == self.me && *g == self.generation && member {
                self.dos.push(Do::Got { who: *who, upto: *count });
            }
            let other = |s: Sum| {
                let mine = log.sum_at(*count).unwrap_or(NO_SUM);
                *count <= log.count() && ![mine, s].contains(&NO_SUM) && mine != s
            };
            let told = self.differs.get(&(*m, *g)).map_or(&[][..], |t| &t[..]);
            match sum.filter(|s| other(*s) && !log.knows(told, who, *count, s)) {
                Some(s) => differ.push((*m, *g, *count, s, count.saturating_sub(90).max(log.base + 1))),
                None => agree.push((*who, *m, *g)),
            }
        }
        for a in agree {
            if self.doubts.remove(&a).is_some() {
                self.mark_dirty("main");
            }
        }
        for d in differ {
            self.doubt(who, d, now);
        }
        if less {
            self.lacking(now, random);
        }
        let lacks = self.lacks(who);
        if !lacks.is_empty() && !self.late.contains_key(who) {
            let own = lacks.iter().any(|(a, _)| matches!(a, About::Relay(s, _) if s.by == self.me));
            let members = self.state().members.len() as u64;
            self.late.insert(*who, now + if own { below(20, random) } else { 20 + below(20 * members, random) });
        }
    }

    /// Asks somebody who has other records of a phone than we do, a few times in a day. After that it is left alone, and what came after
    /// it can be cleared away again.
    fn doubt(&mut self, who: &Mid, (by, generation, no, theirs, from): (Mid, u32, u32, Sum, u32), now: u64) {
        let (since, asked) = self.doubts.entry((*who, by, generation)).or_insert((now, 0));
        if now > *since + DAY {
            self.doubts.remove(&(*who, by, generation));
            self.differs.entry((by, generation)).or_default().push((*who, no, theirs));
        } else if ASKED.get(usize::from(*asked)).is_some_and(|t| *since + t <= now) {
            *asked += 1;
            self.job(About::Sums(by, generation, from), None);
        }
        self.mark_dirty("main");
    }

    /// Others have something that isn't here. They send it when they hear what we have.
    fn lacking(&mut self, now: u64, random: Random) {
        let due = now + self.news_gap + below(30, random);
        if self.news_due.is_none_or(|d| d > due) {
            self.news_due = Some(due);
        }
    }

    /// The last key that both of us have.
    fn common(&self, m: &Mid, n: &News) -> Option<&Epoch> {
        let both = self.epochs.iter().filter(|e| n.epochs.contains(&e.id) && self.mine_in(e).is_some() && e.has(m));
        both.max_by_key(|e| (e.clock, e.id))
    }

    /// The lists of those who had the key of a record, and of those who were in the group when it was written, as its writer has signed.
    fn meant_for<'a>(&'a self, r: &'a Raw) -> impl Iterator<Item = &'a Vec<(Mid, u32)>> {
        self.casts.get(&r.roster).into_iter().chain(self.cast_named(&r.signed.front.list))
    }

    /// Whether a record is for somebody. None if neither of the two is known any more.
    fn is_for(&self, r: &Raw, m: &Mid) -> Option<bool> {
        self.meant_for(r).map(|c| c.iter().any(|x| x.0 == *m)).max()
    }

    /// Whether a record is for this phone of somebody. One that they had before is maybe in other hands now, although the person is the
    /// same. A later one may have it.
    fn is_for_phone(&self, r: &Raw, m: &Mid, generation: u32) -> bool {
        self.meant_for(r).any(|c| c.iter().any(|x| x.0 == *m && x.1 <= generation))
    }

    /// Whether a record is from before we came, or for a list that we weren't in.
    fn was_before(&self, r: &Raw) -> bool {
        let since = self.state().member(&self.me).map_or(0, |m| m.since);
        !self.is_for(r, &self.me).unwrap_or(r.signed.front.clock >= since)
    }

    /// The list that the writer of a record has named, which we didn't know. Its name is its hash, so nobody can give us a wrong one to hide
    /// something from us. If we aren't in it, the record isn't missing. If others are in it who lack the record, we can give it to them now.
    fn take_list(&mut self, cast: Vec<(Mid, u32)>, now: u64, random: Random) {
        let name = roster(&self.words.group, &cast);
        let mut raws = self.logs.values().flat_map(|l| l.raw.values().chain(&l.twins));
        if self.casts.contains_key(&name) || !raws.any(|r| r.signed.front.list == short(&name)) {
            return;
        }
        self.casts.insert(name, cast);
        let raw = |s: &Spot| self.logs.get(&(s.by, s.generation)).and_then(|l| l.raw.get(&s.no));
        let before = |r: &&Raw| matches!(r.signed.body, Body::Hash(_, Why::Before)) && self.was_before(r);
        let known: Vec<(Spot, Do)> = self
            .bare
            .keys()
            .filter_map(raw)
            .filter(before)
            .map(|r| (r.signed.front.spot, self.said(r, false)))
            .collect();
        for (s, said) in known {
            self.bare.remove(&s);
            // If the line that it's missing is there already, it goes away.
            self.dos.push(said);
        }
        self.mark_dirty("main");
        self.news_soon(4, now, random);
    }

    fn meant(&self, r: &Raw, m: &Mid) -> bool {
        self.is_for(r, m) == Some(true)
    }

    /// Whether a word can be told under a key. Somebody may still have the key who isn't in the group any more, or whose phone was
    /// replaced. They may hear why that is, and nothing that was said after it.
    fn fits_under(&self, e: &Epoch, c: &Cid) -> bool {
        !self.fitting(e, std::slice::from_ref(c)).is_empty()
    }

    fn fitting(&self, e: &Epoch, some: &[Cid]) -> Vec<Cid> {
        // Only one writes at a door, and everybody who knows it can read, also whoever was removed or has a stolen phone. They may hear
        // that somebody has a new phone, and nothing else.
        if e.roster == [0; 32] {
            let phone = |c: &&Cid| self.words.word(c).is_some_and(|w| matches!(w.kind, Kind::Phone { .. }));
            return some.iter().filter(phone).copied().collect();
        }
        self.words.fit(some, e.rows.iter().map(|r| (r.who, r.generation)))
    }

    /// The last key that somebody has and under which a record can be sent once more, because all who have it were meant.
    fn key_for(&self, r: &Raw, m: &Mid, n: &News) -> Option<Eid> {
        let fits = |e: &&Epoch| {
            let both = n.epochs.contains(&e.id) && self.mine_in(e).is_some() && e.has(m);
            both && e.roster != [0; 32] && e.rows.iter().all(|x| self.is_for_phone(r, &x.who, x.generation))
        };
        self.epochs.iter().filter(fits).max_by_key(|e| (e.clock, e.id)).map(|e| e.id)
    }

    /// What somebody doesn't have although it stood in the lane before the place up to which they have read it. And under which key
    /// they can be given it, so that nobody else sees something that wasn't for them.
    fn lacks(&self, m: &Mid) -> Vec<(About, Eid)> {
        let Some(Heard { news: n, when }) = self.heard.get(m) else { return vec![] };
        let Some(under) = self.common(m, n) else { return vec![] };
        let (mut out, under) = (vec![], under.id);
        let reach = self.reach(m, n);
        let Some(e) = self.epoch(&under) else { return out };
        let mut new = if n.head == self.words.head() { vec![] } else { self.unknown_to(n) };
        // What they ask for goes first.
        for c in n.wants.iter().filter_map(|s| self.words.named(s)).filter(|c| !self.words.is_bare(c)) {
            if !new.contains(c) {
                new.insert(0, *c);
            }
        }
        let fit = self.fitting(e, &new);
        if fit.is_empty() && self.state().member(m).is_some() {
            // Somebody has this key who may not hear any of it, so it is sealed for them.
            let missing = new.iter().filter(|c| !self.comes(c, &reach)).take(8);
            out.extend(missing.map(|c| (About::WordFor(*c, *m), under)));
        }
        let fit = fit.into_iter().filter(|c| !self.comes(c, &reach)).take(RELAYS_MOST);
        out.extend(fit.map(|c| (About::Word(c), under)));
        let lists = self.casts.keys().filter(|c| n.wants.contains(&short(c)) && self.state().member(m).is_some());
        out.extend(lists.map(|c| (About::ListFor(*c, *m), under)));
        // Without knowing their list nobody can say what their numbers are about.
        let Some(has) = self.has(m).filter(|_| self.state().member(m).is_some()) else { return out };
        if let Some(e) = self.current().filter(|e| !n.epochs.contains(&e.id) && !self.comes(&named(&e.id), &reach)) {
            out.push((About::Key(e.id), under));
        }
        for ((by, g), log) in &self.logs {
            let Some(most) = self.limit(by, *g) else { continue };
            // Of somebody whom they don't know they can't read anything yet.
            let Some(have) = has.get(&(*by, *g)).map(|h| h.0) else { continue };
            let asked = n.bare.iter().filter(|s| (s.by, s.generation) == (*by, *g) && s.no <= have).map(|s| s.no);
            // Also those behind one that is missing everywhere, so that all stop waiting for that at the same time.
            let new = log.raw.range(have.saturating_add(1)..).map(|(no, _)| *no).take_while(|no| *no <= most).take(12);
            let mut next = have;
            for no in new.chain(asked) {
                next += u32::from(no == next + 1);
                let Some(r) = log.raw.get(&no).filter(|r| r.at > 0 && !self.comes(&named(&r.digest), &reach)) else {
                    continue;
                };
                if no > next && n.epochs.iter().any(|e| self.copies(&named(&r.digest), e).is_some()) {
                    // They can have it by now and don't count it yet.
                    continue;
                }
                let spot = Spot { by: *by, generation: *g, no };
                let open = self.key_for(r, m, n);
                let bare = match &r.signed.body {
                    Body::Whole(_) => None,
                    Body::Hash(_, why) => Some(*why),
                };
                let before = self.is_for(r, m) == Some(false);
                let old = *when > (r.signed.front.clock >> CLOCK_SECOND) + DAY;
                if bare.is_some_and(|w| no <= have || w != Why::Gone && !old) {
                    // Somebody else may have all of it.
                    continue;
                }
                match open {
                    _ if bare.is_some() => out.push((About::Relay(spot, None), under)),
                    Some(e) => out.push((About::Relay(spot, None), e)),
                    None if self.meant(r, m) => out.push((About::One(spot, r.digest, *m), under)),
                    None if no <= have => {}
                    None if before => out.push((About::Relay(spot, Some(Why::Before as u8)), under)),
                    None if old => out.push((About::Relay(spot, Some(Why::Lost as u8)), under)),
                    None => {}
                }
            }
        }
        out
    }

    /// Two have something different for the same numbers. Each sends theirs, and then everybody sees both.
    fn sums(&mut self, who: &Mid, by: Mid, generation: u32, from: u32, sums: &[[u8; 8]]) {
        let Some(log) = self.logs.get(&(by, generation)) else { return };
        let other = |(no, s): (u32, &[u8; 8])| log.short(no).filter(|o| o != s).map(|_| no);
        let all: Vec<u32> = (from..).zip(sums).filter_map(other).take(4).collect();
        let Some(Heard { news: n, .. }) = self.heard.get(who) else { return };
        let Some(common) = self.common(who, n).map(|e| e.id) else { return };
        let mut out = vec![];
        for no in all {
            let spot = Spot { by, generation, no };
            let twins = log.twins.iter().filter(|t| t.signed.front.spot.no == no).map(|t| (t, false));
            for (r, first) in log.raw.get(&no).map(|r| (r, true)).into_iter().chain(twins) {
                // Whoever came later may have the key of now, and this isn't for them.
                match self.key_for(r, who, n) {
                    Some(e) if first => out.push((About::Relay(spot, None), e)),
                    Some(e) => out.push((About::Twin(spot, r.digest), e)),
                    None if self.meant(r, who) => out.push((About::One(spot, r.digest, *who), common)),
                    None => {}
                }
            }
        }
        for (about, under) in out {
            self.try_job(who, about, Some(under));
        }
    }

    // ---- sending ----------------------------------------------------------------------------------------

    fn job(&mut self, about: About, under: Option<Eid>) {
        if !self.jobs.iter().any(|j| j.about == about && j.under == under) {
            self.next_job += 1;
            self.jobs.push(Job { no: self.next_job, about, under, load: None, todo: BTreeSet::new(), open: 0 });
            self.jobs.sort_by_key(|j| (j.about.order(), j.no));
            self.mark_dirty("main");
        }
    }

    /// The same for somebody who may not say the truth, so not again and again.
    fn try_job(&mut self, who: &Mid, about: About, under: Option<Eid>) {
        let many = self.jobs.iter().filter(|j| j.about.order() == 2).count() >= RELAYS_MOST;
        let n = self.tries.entry((*who, about.clone())).or_default();
        if !many && *n < TRIES {
            *n += 1;
            self.job(about, under);
        }
    }

    fn wrap(&self, c: &Carry, me: &Pair, now: u64, random: Random) -> Signed {
        let mut nonce = [0; 8];
        random(&mut nonce);
        Signed::new(
            &self.words.group,
            self.front(0, nonce, self.tick(now), now, short(&self.state().roster)),
            c.write(),
            me,
            random,
        )
    }

    /// Sealed for the phone that a member has now.
    fn one(&self, m: &Mid, plain: &[u8], random: Random) -> Option<Carry> {
        let to = self.box_of(m, self.state().member(m)?.generation);
        let (group, once) = (&self.words.group, Pair::new(random));
        let key = one_key(group, &once.shared(&to)?, &once.point, &to);
        Some(Carry::One { to: *m, once: once.point, sealed: seal(&key, group, plain) })
    }

    fn load(&self, a: &About, me: &Pair, now: u64, random: Random) -> Option<Load> {
        let raw = |s: &Spot| self.logs.get(&(s.by, s.generation))?.raw.get(&s.no);
        let bare = |k: &u8| [Why::Gone, Why::Before, Why::Lost][usize::from(*k).min(2)];
        let s = match a {
            About::Own(no) => {
                raw(&Spot { by: self.me, generation: self.generation, no: *no }).filter(|r| r.at == 0)?.signed.clone()
            }
            About::Relay(s, None) => raw(s)?.signed.clone(),
            About::Relay(s, Some(k)) => raw(s)?.signed.bare(bare(k)),
            About::One(s, d, m) => {
                let mut plain = Writer::default();
                let log = self.logs.get(&(s.by, s.generation))?;
                log.raw.get(&s.no).into_iter().chain(&log.twins).find(|r| r.digest == *d)?.signed.write(&mut plain);
                self.wrap(&self.one(m, &plain.0, random)?, me, now, random)
            }
            About::WordFor(c, m) => {
                let mut plain = Writer::default();
                let word = Carry::Word(Box::new(self.words.word(c)?.clone()));
                self.wrap(&word, me, now, random).write(&mut plain);
                self.wrap(&self.one(m, &plain.0, random)?, me, now, random)
            }
            About::ListFor(c, m) => {
                let mut plain = Writer::default();
                self.wrap(&Carry::List(self.casts.get(c)?.clone()), me, now, random).write(&mut plain);
                self.wrap(&self.one(m, &plain.0, random)?, me, now, random)
            }
            About::Twin(s, d) => {
                self.logs.get(&(s.by, s.generation))?.twins.iter().find(|t| t.digest == *d)?.signed.clone()
            }
            About::Word(c) => self.wrap(&Carry::Word(Box::new(self.words.word(c)?.clone())), me, now, random),
            About::Key(e) => self.wrap(&Carry::Key(self.carriers.get(e)?.clone()), me, now, random),
            About::Sums(by, g, from) => {
                let l = self.logs.get(&(*by, *g))?;
                let sums: Vec<[u8; 8]> = (*from..).map_while(|n| l.short(n)).take(100).collect();
                return Some(Load::Bytes(write_sums(by, *g, *from, &sums)));
            }
        };
        Some(Load::Signed(Box::new(s)))
    }

    /// Under which key a record of ours goes out, and whether with its text. It may have waited for so long that the list is another one
    /// now. Then it goes under a key that only those have who were meant and are still there. If there is none, it goes without its text,
    /// and whoever was meant asks for that and gets it sealed.
    fn own_key(&self, no: u32) -> Option<(Eid, bool)> {
        let now = self.current()?;
        let r = self.logs.get(&(self.me, self.generation))?.raw.get(&no)?;
        let there = |x: &Row| self.state().member(&x.who).is_some_and(|m| m.generation <= x.generation);
        // At a door only one writes, and everybody who knows the door can read, also those who were removed.
        let fits = |e: &&Epoch| {
            let here = e.roster != [0; 32] && self.mine_in(e).is_some();
            here && e.rows.iter().all(|x| there(x) && self.is_for_phone(r, &x.who, x.generation))
        };
        let old = || self.epochs.iter().filter(fits).max_by_key(|e| (e.clock, e.id));
        Some(Some(now).filter(fits).or_else(old).map_or((now.id, false), |e| (e.id, true)))
    }

    /// Finds the key for a job and what goes out, and takes away those that nobody needs any more.
    fn ready(&mut self, me: &Pair, now: u64, random: Random) {
        let last = self.last_epoch();
        let mut i = 0;
        while i < self.jobs.len() {
            let j = &self.jobs[i];
            let there = j.under.and_then(|u| self.epoch(&u)).filter(|e| self.mine_in(e).is_some());
            let own = matches!(j.about, About::Own(_));
            let mine = if let About::Own(no) = j.about { self.own_key(no) } else { None };
            let fits = |u: &Eid, a: &About| match a {
                About::Word(c) => self.epoch(u).is_some_and(|e| self.fits_under(e, c)),
                _ => true,
            };
            let good = if own {
                j.under.is_some() && j.under == mine.map(|m| m.0)
            } else {
                there.is_some_and(|e| fits(&e.id, &j.about))
            };
            if j.load.is_some() && good {
                i += 1;
                continue;
            }
            let under = match (&j.about, good) {
                (_, true) => j.under,
                (About::Own(_), _) => mine.map(|m| m.0),
                (About::Word(_) | About::WordFor(..) | About::ListFor(..) | About::Key(_) | About::Sums(..), _) => last,
                _ => None,
            };
            let about = j.about.clone();
            let under = under.filter(|u| fits(u, &about));
            if under.is_none() && matches!(about, About::Word(_)) && self.is_member() && self.current().is_none() {
                // Every key of now is with somebody who may not hear it. It waits for a new one.
                i += 1;
                continue;
            }
            let load = under.and_then(|_| self.load(&about, me, now, random));
            let load = match (load, mine) {
                (Some(Load::Signed(s)), Some((_, false))) => Some(Load::Signed(Box::new(s.bare(Why::Before)))),
                (load, _) => load,
            };
            let gone = |no: &u32| self.logs.get(&(self.me, self.generation)).is_none_or(|l| !l.raw.contains_key(no));
            if matches!(&about, About::Own(no) if gone(no)) {
                // Everybody was heard to have it, and it was cleared away here.
                self.jobs.remove(i);
                continue;
            }
            if under.is_none() && own {
                // It waits for a key.
                i += 1;
                continue;
            }
            let Some(load) = load else {
                self.jobs.remove(i);
                continue;
            };
            let to = mine.filter(|m| m.1).and_then(|m| self.epoch(&m.0)).map_or([0; 32], |e| e.roster);
            if let About::Own(no) = about {
                let r = self.logs.get_mut(&(self.me, self.generation)).and_then(|l| l.raw.get_mut(&no));
                let r = r.expect("just loaded");
                r.roster = to;
                self.dirty.insert(raw_key(r));
            }
            let n = if let Load::Signed(s) = &load { s.slices() } else { 1 };
            // With another number, so that what is on its way of it doesn't count.
            self.next_job += 1;
            let no = self.next_job;
            self.jobs[i] = Job { no, about, under, load: Some(load), todo: (0..n).collect(), open: 0 };
            i += 1;
        }
    }

    /// What has to be done by now, whether or not a block can go out.
    pub fn time(&mut self, me: &Pair, now: u64, random: Random) {
        if self.came == 0 {
            self.came = now;
        }
        if !self.waits.is_empty() {
            self.take_words(vec![], now, random);
        }
        self.pass_on(now);
        if !self.caught || self.copied {
            return;
        }
        self.number(me, now, random);
        self.pass_on(now);
        self.wishes(me, now, random);
        if self.is_member() == self.out.is_some() {
            self.out = (!self.is_member()).then_some((now, 0));
            self.mark_dirty("main");
        }
        if !self.is_member() || self.state().members.len() < 2 {
            // Whoever left goes on telling those who haven't heard of it, as long as they can hear them.
            return self.tell_late(now, true);
        }
        self.visits(me, now, random);
        let known = self.boxes.get(&self.me).map_or(0, |b| b.1);
        if self.pairs.last().is_none_or(|p| now > p.2 + DAY || p.0 < known) {
            self.new_box(now, random);
        }
        let waits = self.jobs.iter().any(|j| matches!(j.about, About::Own(_)));
        let need = match self.current() {
            None if waits => Some(0),
            None => Some(20 + below(20 * self.state().members.len() as u64, random)),
            Some(e) if (e.used && now > e.since + KEY_TIME) || now > e.since + DAY => {
                Some(below(20 * self.state().members.len() as u64, random))
            }
            _ => None,
        };
        self.key_due = match (need, self.key_due) {
            (Some(0), _) => Some(now),
            (Some(d), None) => Some(now + d),
            (Some(_), due) => due,
            (None, _) => None,
        };
        if self.key_due.is_some_and(|d| d <= now) {
            self.new_key(self.last_epoch(), me, now, random);
        }
        self.tell_late(now, false);
        if now > self.news_last + NEWS_TIME && self.news_due.is_none() {
            self.news_soon(6, now, random);
        }
        self.fill(me, now, random);
        self.skip(now);
        if now > self.cleaned + KEY_TIME {
            self.clean(now);
        }
    }

    /// Sends what others don't have, when it is our turn.
    fn tell_late(&mut self, now: u64, only_words: bool) {
        for m in self.late.iter().filter(|(_, d)| **d <= now).map(|(m, _)| *m).collect::<Vec<_>>() {
            self.late.remove(&m);
            for (about, under) in self.lacks(&m) {
                if !only_words || matches!(about, About::Word(_) | About::WordFor(..)) {
                    self.try_job(&m, about, Some(under));
                }
            }
        }
    }

    /// A number of ours that nobody has, after our notes were put back. The ones after it would wait for it forever.
    fn fill(&mut self, me: &Pair, now: u64, random: Random) {
        let log = &self.logs[&(self.me, self.generation)];
        if log.last() == log.count() {
            self.gap_since = None;
        } else if now > *self.gap_since.get_or_insert(now) + NEWS_TIME {
            let (no, mut nonce) = (log.count() + 1, [0; 8]);
            random(&mut nonce);
            self.own(
                no,
                Held {
                    body: vec![0],
                    nonce,
                    clock: self.tick(now),
                    at: now,
                    list: short(&self.state().roster),
                    again: false,
                },
                me,
                random,
            );
        }
    }

    /// Numbers of others that nobody has any more. They are waited for as long as somebody could still send them, or say that they are
    /// lost. Then what came after them is shown.
    fn skip(&mut self, now: u64) {
        for ((m, g), log) in &mut self.logs {
            let next = log.raw.keys().find(|n| **n > log.count()).copied();
            let Some(next) = next.filter(|_| (*m, *g) != (self.me, self.generation)) else {
                log.gap = None;
                continue;
            };
            if now > *log.gap.get_or_insert(now) + GAP_TIME {
                let from = log.count() + 1;
                let old: Vec<u32> = log.raw.range(..next).map(|(n, _)| *n).collect();
                self.dirty.extend(old.iter().filter_map(|n| log.raw.remove(n)).map(|r| raw_key(&r)));
                (log.base, log.base_sum, log.shown, log.gap) = (next - 1, NO_SUM, next - 1, None);
                log.sums.clear();
                log.advance();
                self.dos.push(Do::Missing { by: *m, generation: *g, from, to: next - 1 });
                self.dirty.insert("main".into());
            }
        }
    }

    /// Takes away what everybody has, and keys that nobody needs.
    fn clean(&mut self, now: u64) {
        self.cleaned = now;
        self.tries.clear();
        let others: Vec<Mid> = self.state().members.iter().map(|m| m.id).filter(|m| *m != self.me).collect();
        let has: Vec<_> = others.iter().map(|m| self.has(m)).collect();
        let logs = &self.logs;
        self.bare.retain(|s, since| {
            let r = logs.get(&(s.by, s.generation)).and_then(|l| l.raw.get(&s.no));
            let waits = r.is_some_and(|r| matches!(r.signed.body, Body::Hash(_, Why::Before)));
            *since + if waits { RECORDS_TIME } else { BARE_TIME } > now
        });
        // What was asked for a day long and never came is shown as missing. If it still comes, it takes that place.
        let raw = |s: &Spot| self.logs.get(&(s.by, s.generation)).and_then(|l| l.raw.get(&s.no));
        let long = self.bare.iter().filter(|(_, since)| **since + DAY < now).filter_map(|(s, _)| raw(s));
        let missing = long.filter(|r| matches!(r.signed.body, Body::Hash(_, Why::Before)));
        let missing: Vec<Do> = missing.map(|r| self.tell(r, None, false)).collect();
        self.dos.extend(missing);
        let mut gone = vec![];
        for ((m, g), log) in &mut self.logs {
            let mut told = self.differs.get_mut(&(*m, *g));
            let asked = self.heard.values().flat_map(|h| &h.news.bare).filter(|s| (s.by, s.generation) == (*m, *g));
            let ours = self.bare.keys().filter(|s| (s.by, s.generation) == (*m, *g));
            let asked = asked.chain(ours).map(|s| s.no.saturating_sub(1)).min().unwrap_or(u32::MAX);
            // Whoever has as many and not the same still lacks one of two with the same number. As long as we have fewer than they do,
            // nobody can tell, and it can be us.
            let same = |n: u32, s: Option<Sum>| match (log.sum_at(n), s) {
                (_, None) => true,
                (None, Some(_)) => n <= log.count(),
                (Some(a), Some(b)) => a == b || [a, b].contains(&NO_SUM),
            };
            let known = |who: &Mid, n: u32, s: Option<Sum>| {
                n <= log.count() && s.zip(told.as_ref()).is_some_and(|(s, t)| log.knows(t, who, n, &s))
            };
            let of = |(who, h): (&Mid, &Option<Counts>)| {
                let h = h.as_ref().and_then(|h| h.get(&(*m, *g)));
                h.filter(|h| same(h.0, h.1) || known(who, h.0, h.1)).map_or(0, |h| h.0)
            };
            let all = others.iter().zip(&has).map(of).min().unwrap_or(u32::MAX).min(asked);
            while let Some(r) = log.raw.get(&(log.base + 1)).filter(|_| log.base < log.shown) {
                let no = log.base + 1;
                // Its writer can't say that it is from another day than its clock, which can't be ahead.
                let at = r.signed.front.at.min(r.signed.front.clock >> CLOCK_SECOND);
                // One that waited on a phone without a connection comes late, and then counts from the end of the day on which it came.
                let came = day_of(r.at) * DAY;
                let at = if came > at + DAY { came + DAY } else { at };
                let stays = at + STAY_TIME > now;
                if stays || (no > all && at + RECORDS_TIME > now) {
                    break;
                }
                for t in told.iter_mut().flat_map(|t| t.iter_mut()).filter(|t| t.1 + 1 == no) {
                    (t.1, t.2) = (no, sum(&t.2, &log.all_of(no).expect("just seen")));
                }
                log.base_sum = log.sums.pop_front().expect("one for each");
                log.base = no;
                gone.extend(log.raw.remove(&no).map(|r| raw_key(&r)));
                gone.extend(log.twins.iter().filter(|t| t.signed.front.spot.no == no).map(raw_key));
                log.twins.retain(|t| t.signed.front.spot.no != no);
            }
        }
        self.dirty.extend(gone);
        let current = self.current().map(|e| e.id);
        let busy: HashSet<Eid> = self.jobs.iter().filter_map(|j| j.under).collect();
        let newest = self.epochs.iter().map(|e| e.since).max().unwrap_or_default();
        let too_many = self.epochs.len().saturating_sub(EPOCHS_MOST);
        let mut old: Vec<(u64, Eid)> = self.epochs.iter().map(|e| (e.since, e.id)).collect();
        old.sort();
        let many: HashSet<Eid> = old.iter().take(too_many).map(|e| e.1).collect();
        // Nobody writes with a key any more after they have a newer one, and what they wrote before that has been read.
        let moved = |e: &Epoch| {
            others.iter().filter(|m| e.has(m)).all(|m| {
                let newer = |id: &Eid| self.epoch(id).is_some_and(|x| (x.clock, x.id) > (e.clock, e.id));
                self.heard.get(m).is_some_and(|h| h.news.epochs.iter().any(newer) && h.when > e.since + KEY_TIME)
            })
        };
        let whole = others.iter().all(|m| self.heard.contains_key(m) && self.lacks(m).is_empty());
        let drop: Vec<Eid> = (self.epochs.iter())
            .filter(|e| Some(e.id) != current && !busy.contains(&e.id) && e.since < newest)
            .filter(|e| now > e.since + OLD_KEYS || many.contains(&e.id) || (whole && moved(e)))
            .map(|e| e.id)
            .collect();
        for id in &drop {
            self.dirty.extend([format!("e/{}", hexed(id)), format!("k/{}", hexed(id))]);
        }
        self.epochs.retain(|e| !drop.contains(&e.id));
        self.differs.retain(|l, _| self.logs.contains_key(l));
        self.doubts.retain(|(w, m, g), _| others.contains(w) && self.logs.contains_key(&(*m, *g)));
        let left: HashSet<Eid> = self.epochs.iter().map(|e| e.id).collect();
        let unopened = self.carriers.keys().filter(|k| !left.contains(*k)).copied().collect::<Vec<_>>();
        for k in unopened.iter().take(self.carriers.len().saturating_sub(EPOCHS_MOST)).chain(&drop) {
            self.carriers.remove(k);
            self.dirty.insert(format!("k/{}", hexed(k)));
        }
        let raws = || self.logs.values().flat_map(|l| l.raw.values().chain(&l.twins));
        let needed: HashSet<Short> = (self.epochs.iter().map(|e| short(&e.roster)))
            .chain(raws().flat_map(|r| [short(&r.roster), r.signed.front.list]))
            .chain(self.held.iter().map(|h| h.list))
            .chain(self.heard.values().map(|h| h.news.roster))
            .chain([short(&self.state().roster)])
            .collect();
        self.casts.retain(|c, _| needed.contains(&short(c)));
        self.words.shed(now.saturating_sub(RECORDS_TIME) << CLOCK_SECOND);
        let words = &self.words;
        let mut there: HashSet<[u8; 32]> = left.iter().map(|e| named(e)).collect();
        there.extend(self.logs.values().flat_map(|l| l.raw.values().chain(&l.twins).map(|r| named(&r.digest))));
        self.seen.retain(|(what, _), _| there.contains(what) || words.knows(what));
        // Somebody may still know a door as long as the one after it is new.
        while self.doors.get(1).is_some_and(|d| d.2 + DOORS_TIME < now) {
            self.doors.remove(0);
            self.knocks_for = 0;
        }
        let before = self.parts.len();
        self.parts.retain(|_, p| p.1 + 7 * DAY > now);
        if self.parts.len() != before {
            self.mark_dirty("parts");
        }
        self.retag();
        self.mark_dirty("main");
    }

    /// For tests: how things stand.
    pub fn inside(&self) -> String {
        let jobs: Vec<_> = (self.jobs.iter())
            .map(|j| (&j.about, j.under.map(|u| u[0]), j.todo.len(), j.open, j.load.is_some()))
            .collect();
        let epochs: Vec<_> =
            self.epochs.iter().map(|e| (e.id[0], e.roster[0], self.mine_in(e), e.clock >> 10)).collect();
        format!(
            "member {} of {} key due {:?} wishes {:?} waits {} head {:?} roster {} current {:?} fly {} wants {} epochs {epochs:?} jobs {jobs:?} news {:?} caught {} heard {:?} logs {:?} asks for {:?} doors {:?} lost {:?}",
            self.is_member(),
            self.state().members.len(),
            self.key_due,
            self.wishes.iter().map(|w| format!("{:.12?}", w.act)).collect::<Vec<_>>(),
            self.waits.len(),
            &self.words.head()[..2],
            self.state().roster[0],
            self.current().map(|e| e.id[0]),
            self.fly.len(),
            self.wants(),
            (self.news_due, self.news_last, self.news_gap),
            self.caught,
            self.heard.iter().map(|(m, h)| (m[0], h.when)).collect::<Vec<_>>(),
            // Of each phone: where its records begin here, how many were shown, and how many there are.
            self.logs.iter().map(|((m, g), l)| (m[0], *g, l.base, l.shown, l.count())).collect::<Vec<_>>(),
            self.bare.iter().map(|(s, since)| (s.by[0], s.generation, s.no, *since)).collect::<Vec<_>>(),
            // The start of each door, and when we got it.
            self.doors.iter().map(|d| (d.1[0], d.2)).collect::<Vec<_>>(),
            self.is_lost(self.news_last).map(|l| l.1[0])
        )
    }

    /// For tests: all words, whether they count, and those that wait with what they wait for.
    pub fn told_so(&self) -> String {
        let at = |c: u64| (c >> CLOCK_SECOND) % 1_000_000;
        let mut all: Vec<&Word> = self.words.line().filter_map(|c| self.words.word(c)).collect();
        all.sort_by_key(|w| w.clock);
        let one = |w: &&Word| {
            let id = w.id();
            let prev: Vec<u8> = w.prev.iter().map(|c| c[0]).collect();
            format!(
                "    {} {} by {} {:.150?} after {prev:?} counts {}\n",
                id[0],
                at(w.clock),
                w.by[0],
                w.kind,
                self.words.stands(&id)
            )
        };
        let waits = self.waits.iter().map(|w| {
            let lacks: Vec<u8> = self.words.lacks(w).iter().map(|s| s[0]).collect();
            format!("    waits: {} {} by {} {:.90?} for {lacks:?}\n", w.id()[0], at(w.clock), w.by[0], w.kind)
        });
        all.iter().map(one).chain(waits).collect()
    }

    /// For tests: how many records are known here that somebody wrote, with any of their phones.
    pub fn known_of(&self, m: &Mid) -> u32 {
        self.logs.iter().filter(|((who, _), _)| who == m).map(|(_, l)| l.count()).sum()
    }

    /// Whether there is something that somebody waits for.
    pub fn wants(&self) -> bool {
        let job = |j: &Job| {
            let under = j.under.or_else(|| self.last_epoch());
            under.is_some() && (!j.todo.is_empty() || j.load.is_none())
        };
        let answer = self.visits.iter().any(|v| !v.todo.is_empty());
        self.caught && !self.copied && self.fly.len() < FLYING && (answer || self.jobs.iter().any(job))
    }

    /// Whether we could say what we have, in a block that would have been empty otherwise.
    pub fn could(&self, now: u64) -> bool {
        let there = self.is_member() && self.state().members.len() > 1 && self.last_epoch().is_some();
        self.caught && !self.copied && self.fly.len() < FLYING && there && self.news_due.is_some_and(|d| d <= now)
    }

    /// A block for phones that sleep, which the host hands to all at once: what we wrote after the number `after` and not long ago, as much as
    /// fits, and the number of the last one in it. All of it goes through the lane too.
    ///
    /// The block takes a number in our row like any other. It isn't signed as a whole, only the records in it are, so nobody's row goes on with
    /// it, and what stands before it in the lane can still be read.
    pub fn ring(&mut self, after: u32, now: u64, random: Random) -> Option<(u32, Vec<u8>)> {
        if !self.caught || self.copied || !self.is_member() {
            return None;
        }
        let newest = self.current()?.id;
        // A phone that sleeps may not have the newest key yet. The one before it does, if the same people have it.
        let roster = self.state().roster;
        let ours = self.epochs.iter().filter(|e| e.roster == roster && self.mine_in(e).is_some());
        let known = ours.filter(|e| e.since + LOOKS <= now).max_by_key(|e| (e.clock, e.id));
        let eid = known.map_or(newest, |e| e.id);
        let (group, mut plain, mut last) = (self.words.group, vec![], None);
        let log = self.logs.get(&(self.me, self.generation))?;
        for (no, r) in log.raw.range(after + 1..).filter(|(_, r)| r.signed.front.at + LOOKS > now) {
            // One that was written for other people than those of now waits for the lane, which knows for whom it is.
            if self.own_key(*no) != Some((newest, true)) || !matches!(r.signed.body, Body::Whole(_)) {
                continue;
            }
            let frames: Vec<_> = (0..r.signed.slices()).map(|s| r.signed.frame(&group, s)).collect();
            let fits = plain.len() + frames.iter().map(Vec::len).sum::<usize>() <= ROOM;
            if !fits && last.is_some() {
                break;
            }
            // Of a long one the beginning says that it is there.
            for f in frames {
                if plain.len() + f.len() <= ROOM {
                    plain.extend(f);
                }
            }
            last = Some(*no);
            if !fits {
                break;
            }
        }
        let last = last?;
        let k = self.epochs.iter().position(|e| e.id == eid)?;
        let i = self.mine_in(&self.epochs[k])?;
        let n = self.epochs[k].rows[i].next;
        let block = self.epochs[k].rows[i].seal(n, &plain, random)?;
        self.goes_on(k, i, n);
        self.mark_dirty("main");
        Some((last, block))
    }

    /// A block that rang. None if it isn't from this group, and otherwise whether something in it can't be shown yet. `read` is how far the
    /// lane was read.
    pub fn rung(&mut self, read: Place, block: &[u8], now: u64, random: Random) -> Option<bool> {
        let &(eid, i, n) = self.tags.get(block.first_chunk::<16>()?)?;
        let e = self.epochs.iter().find(|e| e.id == eid)?;
        let plain = e.rows[i].open(n, block)?;
        let came = Came { at: read, roster: e.roster, under: eid, rung: true };
        let mut in_it = vec![];
        if e.rows[i].who != self.me {
            for f in read_frames(&plain) {
                if let Frame::First(p) = &f {
                    in_it.push(p.front.spot);
                }
                if matches!(f, Frame::First(_) | Frame::Slice { .. }) {
                    self.slice(f, came, now, random);
                }
            }
        }
        self.pass_on(now);
        // It may have come through the lane before.
        Some(in_it.iter().any(|s| self.logs.get(&(s.by, s.generation)).is_none_or(|l| l.shown < s.no)))
    }

    /// The number `n` of a row was used, by us or surely by its writer.
    fn goes_on(&mut self, k: usize, i: usize, n: u32) {
        let eid = self.epochs[k].id;
        let row = &mut self.epochs[k].rows[i];
        let before = row.tags(AHEAD);
        row.used(n, BEHIND);
        let new = row.tags(AHEAD);
        self.tags.retain(|t, _| !before.iter().any(|b| b.0 == *t));
        self.tags.extend(new.into_iter().map(|(t, n)| (t, (eid, i, n))));
        self.mark_dirty(&format!("e/{}", hexed(&eid)));
    }

    /// The next block. It is full of what fits under the same key.
    pub fn next(&mut self, read: Place, me: &Pair, now: u64, random: Random) -> Option<(Tag, Vec<u8>)> {
        self.ready(me, now, random);
        let open = |j: &&Job| !j.todo.is_empty() && j.under.is_some() && j.load.is_some();
        // What goes under an older key goes first. The new key is part of that, and nobody could open what stands before it.
        let since = |u: &Eid| self.epoch(u).map_or(0, |e| e.clock);
        let first = self.jobs.iter().filter(open).filter_map(|j| j.under).min_by_key(since);
        let visit = self.visits.iter_mut().find(|v| !v.todo.is_empty() && v.answer.is_some());
        if let Some(v) = visit.filter(|_| first.is_none() || self.next_job.is_multiple_of(2)) {
            self.next_job += 1;
            let i = v.todo.pop_first().expect("not empty");
            let (tag, block) = v.answer.as_ref().expect("just seen").block(i, random);
            let sum = hash("block", &[&block]);
            self.fly.push(Fly { tag, sum, parts: vec![], answer: Some((v.knock.once, i)) });
            return Some((tag, block));
        }
        self.next_job += 1;
        let eid = first.or_else(|| self.news_epoch())?;
        let k = self.epochs.iter().position(|e| e.id == eid)?;
        let i = self.mine_in(&self.epochs[k])?;
        let room = if self.unmarked >= UNMARKED { ROOM - MARK_ROOM } else { ROOM };
        let (mut plain, mut parts) = (vec![], vec![]);
        let group = self.words.group;
        for j in self.jobs.iter_mut().filter(|j| j.under == Some(eid)) {
            while let (Some(&s), Some(load)) = (j.todo.first(), &j.load) {
                let f = match load {
                    Load::Signed(x) => x.frame(&group, s),
                    Load::Bytes(b) => b.clone(),
                };
                if plain.len() + f.len() > room {
                    break;
                }
                plain.extend(f);
                parts.push((j.no, s));
                j.todo.remove(&s);
                j.open += 1;
            }
            if plain.len() + 200 > room {
                break;
            }
        }
        if (self.news_due.is_some() || now > self.news_last + 600) && self.is_member() {
            let before = self.news_clock;
            let news = write_news(&group, &self.my_news(read), me, random);
            if plain.len() + news.len() <= room {
                plain.extend(news);
                self.news_no += 1;
                (self.news_due, self.news_last) = (None, now);
                self.news_gap = (self.news_gap * 2).clamp(30, NEWS_TIME);
            } else {
                self.news_clock = before;
            }
        }
        let n = self.epochs[k].rows[i].next;
        self.unmarked += 1;
        if plain.len() + MARK_ROOM <= ROOM {
            write_mark(&mut plain, &group, &eid, n, me, random);
            self.unmarked = 0;
        }
        let block = self.epochs[k].rows[i].seal(n, &plain, random)?;
        self.goes_on(k, i, n);
        let tag: Tag = block[..16].try_into().expect("16");
        self.fly.push(Fly { tag, sum: hash("block", &[&block]), parts, answer: None });
        self.mark_dirty("main");
        Some((tag, block))
    }

    // ---- somebody new -----------------------------------------------------------------------------------

    /// What a new member needs: all words about the group, the key of now, and from where on each one's records are for them.
    pub fn welcome(&self, who: &Mid, me: &Pair, random: Random) -> Option<Vec<u8>> {
        let mut w = Writer::default();
        if self.state().member(who).is_none() {
            self.words.tell_out(who, &mut w)?;
            return Some(self.sign_welcome(&w.0, me, random));
        }
        let e = self.current().filter(|_| self.is_member())?;
        self.words.tell(&mut w);
        let doors = &self.doors[self.doors.len().saturating_sub(DOORS_TOLD)..];
        w.byte(doors.len() as u8);
        for d in doors {
            w.raw(&d.0);
            w.raw(&d.1);
        }
        let mut k = Writer::default();
        self.carriers.get(&e.id)?.write(&mut k);
        w.bytes(&k.0);
        // What was already sent to them counts for them too, also from phones that somebody doesn't have any more.
        let since = self.state().member(who)?.since;
        let theirs = |r: &Raw| self.is_for(r, who).unwrap_or(r.signed.front.clock >= since);
        // One that was under way when somebody came in or lost their phone can stand between others that are for them.
        let before = |r: &Raw| !theirs(r) && r.signed.front.clock < since;
        // After old notes were put back, a number may have been used again for something that is newer than those after it.
        let after = |r: &Raw| theirs(r) && r.signed.front.clock >= since;
        let from = |l: &Log| {
            let from = l.raw.range(..=l.count()).rev().find(|(_, r)| before(r)).map_or(l.base, |r| *r.0);
            let again = l.raw.values().chain(&l.twins).filter(|r| after(r)).map(|r| r.signed.front.spot.no);
            again.min().map_or(from, |n| from.min(n.saturating_sub(1).max(l.base)))
        };
        let mut there: Vec<_> = vec![];
        for ((m, g), l) in &self.logs {
            let (most, from) = (self.limit(m, *g).unwrap_or(0), from(l));
            // Also if it ends before that. The word that ended it may not count any more later.
            if most == u32::MAX || from != most {
                there.push((m, g, l, from));
            }
        }
        there.sort_by_key(|t| self.limit(t.0, *t.1) != Some(u32::MAX));
        there.truncate(200);
        w.byte(there.len() as u8);
        for (m, g, l, from) in there {
            w.raw(m);
            w.num((*g).into());
            w.num(l.last().into());
            w.num(from.into());
            w.raw(&l.sum_at(from).expect("up to its end"));
        }
        for m in &self.state().members {
            let b = self.boxes.get(&m.id).copied().unwrap_or((m.generation, 0, m.box_key));
            w.raw(&m.id);
            w.num(b.0.into());
            w.num(b.1.into());
            w.raw(&b.2);
        }
        Some(self.sign_welcome(&w.0, me, random))
    }

    fn sign_welcome(&self, b: &[u8], me: &Pair, random: Random) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.me);
        w.num(self.generation.into());
        w.raw(&me.sign(&hash("welcome", &[&self.words.group, b]), random));
        w.raw(b);
        w.0
    }

    /// Whether this answer says, by the signatures of the words, that whoever asked isn't in the group any more. Those stand for themselves,
    /// so it doesn't matter who says it.
    pub fn is_out(c: &Caller, b: &[u8]) -> bool {
        let Who::Back { by, .. } = &c.who else { return false };
        Told::words(b, Some(&c.group)).is_some_and(|(w, ..)| w.heard_of(by) && w.state().member(by).is_none())
    }

    /// For tests: whether somebody who stands at this door is heard.
    pub fn knows_door(&self, door: &Key) -> bool {
        self.doors.iter().any(|d| d.1 == *door)
    }

    /// What has to be known to find the group again: its number, a door, and who we are in it. The door is the last one that somebody else
    /// is sure to have, because nobody could answer to one that never went out.
    pub fn way_back(&self) -> Option<(Cid, Key, Mid)> {
        // If nobody was heard yet, whoever let us in has the first one.
        Some((self.words.group, self.back.or_else(|| Some(self.doors.first()?.1))?, self.me))
    }

    /// Whether at least half of the others were silent for a day. Then we may have no key any more that they have, and each side hears
    /// only itself. The way is one that those know who are silent. Whoever is just away costs the others a knock now and then.
    pub fn is_lost(&self, now: u64) -> Option<(Cid, Key, Point)> {
        if let Some((since, sure)) = self.out {
            // Somebody above may have said something that we don't know, so that we are in the group after all, and nobody tells whoever
            // says nothing. So we ask, and once more a day later.
            let due = since + [600, DAY, u64::MAX / 2][usize::from(sure.min(2))];
            let way = self.way_back().filter(|_| self.caught && self.came > 0 && due < now)?;
            return Some((way.0, way.1, self.boxes.get(&self.me)?.2));
        }
        let mine = self.state().member(&self.me)?;
        let others: Vec<_> = self.state().members.iter().filter(|m| m.id != self.me).collect();
        let since = |m: &Member| {
            let known = (m.since.max(mine.since) >> CLOCK_SECOND).max(self.came);
            self.heard.get(&m.id).map_or(known, |h| h.when.max(self.came))
        };
        let silent: Vec<Mid> = others.iter().filter(|m| since(m) + DAY < now).map(|m| m.id).collect();
        if !self.caught || self.came == 0 || silent.is_empty() || silent.len() * 2 < others.len() {
            return None;
        }
        let news = || silent.iter().filter_map(|m| Some(&self.heard.get(m)?.news));
        let has = |d: &Key| news().filter(|n| n.doors.contains(&door_name(d))).count();
        let (group, door, _) = self.way_back()?;
        let best = self.doors.iter().map(|d| (has(&d.1), d.2, d.1)).filter(|d| d.0 > 0).max().map_or(door, |d| d.2);
        Some((group, best, self.boxes.get(&self.me)?.2))
    }

    /// If nobody answers whoever stands at the door, maybe those who are left don't know this one. Then the one before it is tried, further
    /// back each day, and in the end the last one again. The words in an answer are only added to ours, so it doesn't matter who gives it.
    pub fn ask_further(&self, at: &mut Option<(Caller, Key)>, now: u64, random: Random) {
        let Some((c, _)) = at.as_mut().filter(|c| c.0.is_alone(now)) else { return };
        let place = self.doors.iter().position(|d| d.1 == c.door);
        // One that came with a key that we made while nobody heard us is known to nobody else.
        let ours = |list: &Cid| {
            self.carriers.values().any(|k| k.by == self.me && k.door && roster(&c.group, &k.cast) == *list)
        };
        let told = |d: &Key| self.heard.values().any(|h| h.news.doors.contains(&door_name(d)));
        let good = |k: &usize| told(&self.doors[*k].1) || !ours(&self.doors[*k].0);
        let Some(to) = place.and_then(|k| (0..k).rev().find(good)) else { return *at = None };
        *c = Caller::new(c.group, self.doors[to].1, c.who.clone(), random);
    }

    /// Whether whoever stands at the door can go.
    pub fn is_settled(&self, now: u64) -> bool {
        self.among_them() || self.out.is_some_and(|(at, sure)| sure > 1 || (sure == 1 && now <= at + DAY))
    }

    /// Whether every member was heard to know the same words as we do.
    pub fn all_know(&self) -> bool {
        let others = self.state().members.iter().filter(|m| m.id != self.me);
        others.into_iter().all(|m| self.heard.get(&m.id).is_some_and(|h| h.news.head == self.words.head()))
    }

    /// Notes the way back when somebody was heard.
    fn find_back(&mut self) {
        let others = || self.heard.iter().filter(|h| *h.0 != self.me && self.state().member(h.0).is_some());
        // Not everybody has every door, for example if they came later than the key that made it. So it is the one that most
        // of the others have, and the last of those.
        let has = |d: &Key| others().filter(|h| h.1.news.doors.contains(&door_name(d))).count();
        let door = self.doors.iter().map(|d| (has(&d.1), d.2, d.1)).filter(|d| d.0 > 0).max();
        let new = door.map(|d| d.2);
        if new.is_some() && new != self.back {
            self.back = new;
            self.mark_dirty("main");
        }
    }

    /// The link, for whoever may let people in: the group and its secret.
    pub fn link(&self) -> Option<(Cid, Key)> {
        self.state().link.map(|l| (self.words.group, l))
    }

    /// The same phone or a new one comes back with what somebody answered at the door. The old notes, if there are any, know what we wrote.
    /// A new one needs the row that both owner keys signed for its key.
    pub fn come_back(
        context: &str,
        c: &Caller,
        (pair, row): (Pair, Option<&Both>),
        b: &[u8],
        old: Option<&Group>,
        now: u64,
        random: Random,
    ) -> Option<Group> {
        let Who::Back { by, generation, key, box_key, .. } = &c.who else { return None };
        let t = Told::read(context, by, *generation, b, Some(&c.group))?;
        let last: Ends = t.logs.iter().filter(|l| l.0 .0 == *by).map(|l| (l.0 .1, l.1)).collect();
        let mut g = Group::from_told(context, *by, *generation, pair, t, now, random)?;
        let m = g.state().member(by)?.clone();
        g.keep_epoch(Epoch::at_door(&c.group, &c.door, *by, *generation, key, now), None, random, now);
        if m.generation == *generation {
            let no = g.boxes.get(by).map_or(0, |b| b.1) + 1;
            g.boxes.insert(*by, (*generation, no, *box_key));
            g.pairs[0].0 = no;
        } else {
            let row = row.filter(|r| (r.generation, r.key) == (*generation, *key))?;
            let (generation, box_key) = (*generation, *box_key);
            g.wish(Act::Phone { row: Box::new(row.clone()), box_key, upto: last }, now);
            g.logs.insert((*by, generation), Log::default());
            // The word about it is the first thing that is shown.
            g.from = g.tick(now);
            (g.noted, g.dos) = (vec![], vec![]);
        }
        if let Some(o) = old {
            // Whatever is known of the group adds up.
            g.take_words(o.words.copies(), now, random);
            let mine = (o.me, o.generation);
            if let Some(l) = o.logs.get(&mine).filter(|l| l.count() >= g.logs.get(&mine).map_or(0, Log::count)) {
                g.dirty.extend(l.raw.values().map(raw_key));
                g.logs.insert(mine, l.clone());
                let open: Vec<u32> = l.raw.iter().filter(|(_, r)| r.at == 0).map(|(n, _)| *n).collect();
                open.into_iter().for_each(|n| g.job(About::Own(n), None));
            }
            // For whom they were is known by the lists of that time.
            o.casts.iter().for_each(|(c, all)| _ = g.casts.entry(*c).or_insert_with(|| all.clone()));
            (g.held, g.from) = (o.held.clone(), g.from.min(o.from));
            g.clock = g.clock.max(o.clock);
        }
        g.from_answer = true;
        g.news_soon(1, now, random);
        Some(g)
    }

    /// Another answer, after we are back. If the first one was from somebody who isn't in the group any more, this one knows better.
    pub fn told_again(&mut self, c: &Caller, b: &[u8], me: &Pair, now: u64, random: Random) -> Option<()> {
        if Group::is_out(c, b) {
            let (words, ..) = Told::words(b, Some(&c.group))?;
            self.take_words(words.copies(), now, random);
            let gone = self.state().member(&self.me).is_none();
            if let Some(o) = self.out.as_mut().filter(|_| gone) {
                (o.0, o.1) = (now, o.1 + 1);
            }
            self.mark_dirty("main");
            self.tell_back(c, b, &words, random, now);
            return Some(());
        }
        let context = self.context.clone();
        let t = Told::read(&context, &self.me, self.generation, b, Some(&c.group))?;
        for (k, _, base, sum) in &t.logs {
            if *k == (self.me, self.generation) {
                continue;
            }
            match self.logs.get_mut(k) {
                None => drop(self.logs.insert(*k, Log::at(*base, *sum))),
                // This one has more than the first one had.
                Some(l) if *base < l.base => {
                    (l.base, l.base_sum, l.shown) = (*base, *sum, *base);
                    l.sums.clear();
                    l.advance();
                }
                Some(_) => {}
            }
        }
        for (m, b) in t.boxes {
            let ours = self.pairs.last().map(|p| (p.0, p.1.point));
            if m == self.me && b.0 == self.generation && ours.is_none_or(|o| b.1 >= o.0 && b.2 != o.1) {
                // Our notes were put back to a time before the box key that the others use for us. That one is lost.
                self.boxes.insert(m, b);
                self.new_box(now, random);
            } else if m != self.me && self.boxes.get(&m).is_none_or(|o| (o.0, o.1) < (b.0, b.1)) {
                self.boxes.insert(m, b);
            }
        }
        self.take_words(t.words.copies(), now, random);
        self.doors_told(&t.doors, now);
        let theirs = self.key_told(&t.key, now, random);
        let door = self.tell_back(c, b, &t.words, random, now);
        if self.is_member() && !self.copied && self.current().map(|e| e.id) != theirs {
            // Each side has a key that the other one doesn't. A new one that goes through the door is for all.
            self.new_key(door, me, now, random);
        }
        Some(())
    }

    /// The answer shows which words of ours the others don't have, for example that we have a new phone. They hear them at the door.
    /// What not everybody there may hear is sealed for the one who answered.
    fn tell_back(&mut self, c: &Caller, answer: &[u8], theirs: &Words, random: Random, now: u64) -> Option<Eid> {
        let Who::Back { by, generation, key, .. } = &c.who else { return None };
        let e = Epoch::at_door(&c.group, &c.door, *by, *generation, key, now);
        let under = e.id;
        self.keep_epoch(e, None, random, now);
        let new: Vec<Cid> = self.words.line().filter(|c| !theirs.knows(c)).copied().collect();
        // An answer begins with who gave it.
        let from: Mid = Reader(answer).array()?;
        let open = self.fitting(self.epoch(&under)?, &new);
        for c in new.into_iter().take(32) {
            self.job(if open.contains(&c) { About::Word(c) } else { About::WordFor(c, from) }, Some(under));
        }
        Some(under)
    }

    fn doors_told(&mut self, doors: &[(Cid, Key)], now: u64) {
        for (c, d) in doors {
            if self.doors.len() < DOORS_MOST && !self.doors.iter().any(|o| o.1 == *d) {
                self.doors.push((*c, *d, now));
                self.knocks_for = 0;
            }
        }
    }

    fn key_told(&mut self, b: &[u8], now: u64, random: Random) -> Option<Eid> {
        let note = KeyNote::read(&mut Reader(b))?;
        let id = note.boxes.id();
        self.take_key(note, now, random);
        Some(id)
    }

    /// Somebody who asked with a link is in.
    pub fn let_in_by(context: &str, c: &Caller, pair: Pair, b: &[u8], now: u64, random: Random) -> Option<Group> {
        let Who::Ask(card) = &c.who else { return None };
        let me = card.id();
        let t = Told::read(context, &me, 0, b, Some(&c.group))?;
        let g = Group::from_told(context, me, 0, pair, t, now, random)?;
        g.current().is_some().then_some(g)
    }

    pub fn join(context: &str, me: Mid, pair: Pair, b: &[u8], now: u64, random: Random) -> Option<Group> {
        let g = Group::from_told(context, me, 0, pair, Told::read(context, &me, 0, b, None)?, now, random)?;
        g.current().is_some().then_some(g)
    }

    fn from_told(
        context: &str,
        me: Mid,
        generation: u32,
        pair: Pair,
        t: Told,
        now: u64,
        random: Random,
    ) -> Option<Group> {
        let since = t.words.state().member(&me)?.since;
        let mut g = Group::with(context, me, generation, t.words, now);
        g.logs.extend(t.logs.into_iter().map(|(k, _, base, sum)| (k, Log::at(base, sum))));
        g.boxes.extend(t.boxes);
        g.boxes.insert(me, (generation, 0, pair.point));
        g.pairs.push((0, pair, now));
        g.doors_told(&t.doors, now);
        // The word that brought us in is the first one that is shown.
        g.from = since;
        g.moved_on(now, random);
        // A new phone can't open that key, and makes a new one.
        g.key_told(&t.key, now, random);
        Some(g)
    }

    // ---- notes ------------------------------------------------------------------------------------------

    /// What has to be written down before anything goes out, under names of its own.
    pub fn changes(&mut self) -> Vec<(String, Option<Vec<u8>>)> {
        std::mem::take(&mut self.dirty).into_iter().map(|k| (k.clone(), self.note(&k))).collect()
    }

    fn note(&self, key: &str) -> Option<Vec<u8>> {
        let id = |s: &str| hex_bytes(s)?.try_into().ok();
        let parts: Vec<&str> = key.split('/').collect();
        match parts[..] {
            ["main"] => Some(self.main()),
            ["w", n] => self.words.note(usize::from_str_radix(n, 16).ok()?),
            ["parts"] => {
                let mut w = Writer::default();
                for (p, at) in self.parts.values() {
                    w.num(*at);
                    p.write(&mut w);
                }
                Some(w.0)
            }
            ["e", e] => self.epoch(&id(e)?).map(Epoch::write),
            ["k", k] => {
                let mut w = Writer::default();
                self.carriers.get(&id(k)?)?.write(&mut w);
                Some(w.0)
            }
            ["r", m, g, no, d] => {
                let log = self.logs.get(&(id(m)?, u32::from_str_radix(g, 16).ok()?))?;
                let first = log.raw.get(&u32::from_str_radix(no, 16).ok()?)?;
                let d: Digest = hex_bytes(d)?.try_into().ok()?;
                let twin = first.digest != d;
                let r = if twin { log.twins.iter().find(|t| t.digest == d)? } else { first };
                let mut w = Writer::default();
                w.raw(&r.digest);
                w.raw(&r.roster);
                w.num(r.at);
                w.byte(u8::from(r.stub) | u8::from(twin) << 1);
                w.byte(r.may);
                r.signed.write(&mut w);
                Some(w.0)
            }
            _ => None,
        }
    }

    fn main(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.bytes(self.context.as_bytes());
        w.raw(&self.me);
        for n in [self.generation.into(), self.clock, self.from, self.news_clock, self.copied.into()] {
            w.num(n);
        }
        w.byte(self.from_answer.into());
        w.num(self.out.map_or(0, |o| o.0));
        w.byte(self.out.map_or(0, |o| o.1));
        w.bytes(self.back.as_ref().map_or(&[], |b| &b[..]));
        w.num(self.pairs.len() as u64);
        for (no, p, since) in &self.pairs {
            w.num((*no).into());
            w.raw(&p.secret());
            w.num(*since);
        }
        w.num(self.boxes.len() as u64);
        for (m, (g, no, p)) in &self.boxes {
            w.raw(m);
            w.num((*g).into());
            w.num((*no).into());
            w.raw(p);
        }
        w.num(self.logs.len() as u64);
        for ((m, g), l) in &self.logs {
            w.raw(m);
            w.num((*g).into());
            w.num(l.base.into());
            w.raw(&l.base_sum);
            w.num(l.shown.into());
        }
        w.num(self.wishes.len() as u64);
        for x in &self.wishes {
            x.act.write(&mut w);
            w.num(x.since);
        }
        let jobs: Vec<_> = (self.jobs.iter())
            .filter_map(|j| match &j.about {
                About::Word(c) => Some((0, &c[..], j.under?)),
                About::Key(k) => Some((1, &k[..], j.under?)),
                _ => None,
            })
            .collect();
        w.num(jobs.len() as u64);
        for (k, id, under) in jobs {
            w.byte(k);
            w.raw(id);
            w.raw(&under);
        }
        w.num(self.noted.len() as u64);
        self.noted.iter().for_each(|c| w.raw(c));
        w.num(self.doors.len() as u64);
        for (c, k, since) in &self.doors {
            w.raw(c);
            w.raw(k);
            w.num(*since);
        }
        w.num(self.bare.len() as u64);
        for (s, since) in &self.bare {
            w.raw(&s.by);
            w.num(s.generation.into());
            w.num(s.no.into());
            w.num(*since);
        }
        w.num(self.doubts.len() as u64);
        for ((who, m, g), (since, asked)) in &self.doubts {
            w.raw(who);
            w.raw(m);
            w.num((*g).into());
            w.num(*since);
            w.byte(*asked);
        }
        w.num(self.differs.values().map(Vec::len).sum::<usize>() as u64);
        for ((m, g), (who, no, s)) in self.differs.iter().flat_map(|(l, all)| all.iter().map(move |t| (l, t))) {
            w.raw(m);
            w.num((*g).into());
            w.raw(who);
            w.num((*no).into());
            w.raw(s);
        }
        w.num(self.casts.len() as u64);
        for (c, all) in &self.casts {
            w.raw(c);
            w.byte(all.len() as u8);
            for (m, g) in all {
                w.raw(m);
                w.num((*g).into());
            }
        }
        w.num(self.held.len() as u64);
        for h in &self.held {
            w.bytes(&h.body);
            w.raw(&h.nonce);
            w.num(h.clock);
            w.num(h.at);
            w.raw(&h.list);
            w.byte(h.again.into());
        }
        w.num(self.waits.len() as u64);
        self.waits.iter().for_each(|x| x.write(&mut w));
        w.num(self.shut.len() as u64);
        self.shut.iter().for_each(|k| k.write(&mut w));
        w.0
    }

    pub fn open(all: &BTreeMap<String, Vec<u8>>, now: u64) -> Option<Group> {
        let words = Words::open(all.iter().filter(|(k, _)| k.starts_with("w/")).map(|(_, v)| &v[..]))?;
        let mut r = Reader(all.get("main")?);
        let context = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        let (me, generation) = (r.array()?, num(&mut r)?);
        let mut g = Group::with(&context, me, generation, words, now);
        g.dirty.clear();
        (g.clock, g.from, g.news_clock, g.copied) = (r.num()?, r.num()?, r.num()?, r.num()? == 1);
        g.from_answer = r.byte()? == 1;
        g.out = Some((r.num()?, r.byte()?)).filter(|o| o.0 > 0);
        g.back = r.bytes()?.try_into().ok();
        for _ in 0..r.num()? {
            g.pairs.push((num(&mut r)?, Pair::from(&r.array()?)?, r.num()?));
        }
        for _ in 0..r.num()? {
            g.boxes.insert(r.array()?, (num(&mut r)?, num(&mut r)?, r.array()?));
        }
        for _ in 0..r.num()? {
            let who = (r.array()?, num(&mut r)?);
            let mut l = Log::at(num(&mut r)?, r.array()?);
            l.shown = num(&mut r)?;
            g.logs.insert(who, l);
        }
        for _ in 0..r.num()? {
            g.wishes.push(Wish { act: Act::read(&mut r)?, since: r.num()? });
        }
        for _ in 0..r.num()? {
            let about = if r.byte()? == 0 { About::Word(r.array()?) } else { About::Key(r.array()?) };
            let under = r.array()?;
            g.job(about, Some(under));
        }
        g.noted = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        g.doors = (0..r.num()?).map(|_| Some((r.array()?, r.array()?, r.num()?))).collect::<Option<_>>()?;
        for _ in 0..r.num()? {
            g.bare.insert(Spot { by: r.array()?, generation: num(&mut r)?, no: num(&mut r)? }, r.num()?);
        }
        for _ in 0..r.num()? {
            g.doubts.insert((r.array()?, r.array()?, num(&mut r)?), (r.num()?, r.byte()?));
        }
        for _ in 0..r.num()? {
            let of = (r.array()?, num(&mut r)?);
            g.differs.entry(of).or_default().push((r.array()?, num(&mut r)?, r.array()?));
        }
        for _ in 0..r.num()? {
            let c = r.array()?;
            g.casts.insert(c, (0..r.byte()?).map(|_| Some((r.array()?, num(&mut r)?))).collect::<Option<_>>()?);
        }
        for _ in 0..r.num()? {
            g.held.push(Held {
                body: r.bytes()?.to_vec(),
                nonce: r.array()?,
                clock: r.num()?,
                at: r.num()?,
                list: r.array()?,
                again: r.byte()? != 0,
            });
        }
        for _ in 0..r.num()? {
            g.waits.push(Word::read(&mut r)?);
        }
        for _ in 0..r.num()? {
            g.shut.push(KeyNote::read(&mut r)?);
        }
        for (k, v) in all {
            let (parts, mut r) = (k.split('/').collect::<Vec<_>>(), Reader(v));
            match parts[..] {
                ["e", _] => g.epochs.push(Epoch::read(v)?),
                ["k", _] => {
                    let k = KeyNote::read(&mut r)?;
                    g.carriers.insert(k.boxes.id(), k);
                }
                ["parts"] => {
                    while !r.is_empty() {
                        let (at, p) = (r.num()?, Part::read(&mut r)?);
                        g.parts.insert(p.digest(&g.words.group), (p, at));
                    }
                }
                ["r", ..] => {
                    let (digest, roster, at, flags, may) = (r.array()?, r.array()?, r.num()?, r.byte()?, r.byte()?);
                    let stub = flags & 1 == 1;
                    let raw = Raw { digest, roster, at, stub, may, signed: Signed::read(&mut r)? };
                    let s = raw.signed.front.spot;
                    let log = g.logs.get_mut(&(s.by, s.generation))?;
                    if flags & 2 == 0 {
                        log.raw.insert(s.no, raw);
                    } else {
                        log.twins.push(raw);
                    }
                }
                _ => {}
            }
        }
        g.logs.values_mut().for_each(Log::advance);
        let own = g.logs.get(&(me, generation)).into_iter().flat_map(|l| l.raw.iter());
        for no in own.filter(|(_, r)| r.at == 0).map(|(n, _)| *n).collect::<Vec<_>>() {
            g.job(About::Own(no), None);
        }
        g.retag();
        g.dirty.clear();
        Some(g)
    }
}

fn hex_bytes(s: &str) -> Option<Vec<u8>> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

#[cfg(test)]
#[path = "engine_tests.rs"]
mod tests;
