//! One group as one phone sees it: what it reads, what it still has to send, and who is missing something. There is no network and no
//! screen in here. What happened comes out as a list of things to do, in order.
//!
//! Nobody is in charge. Every phone says now and then what it has, and whoever sees that somebody lacks something sends it after a random
//! pause, unless another one was faster.

use super::chain::{Card, Chain, Change, Cid, Kind, Mid, State};
use super::door::{answer_from, answer_tag, knock_tags, link_door, Answer, Caller, Knock, Who};
use super::record::{
    id_of, mark_hash, news_hash, read_frames, write_mark, write_news, write_sums, Body, Digest, Frame, Front, Part,
    Signed, Spot, Why, MARK_ROOM,
};
use super::row::{Boxes, Eid, Epoch, Row, AHEAD, BEHIND, ROOM};
use crate::pool::{Place, DAY};
use crate::ratchet::Tag;
use crate::seal::{hash, open, seal, signed, Key, Pair, Point, Random};
use crate::tree::replace_hash;
use crate::what::Id;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use suite_core::wire::{Reader, Writer};

const CLOCK_SECOND: u32 = 10;
/// Nothing with a time further ahead than this counts before that time has come.
const CLOCK_AHEAD: u64 = 900;
/// Rights are looked at as they were this long before a record, if its writer names an older state of the group.
const RIGHTS_LATE: u64 = 600;
/// After this long with a key that was used, a new one is made.
const KEY_TIME: u64 = 3600;
const NEWS_TIME: u64 = 3600;
/// Old keys stay this long after a newer one, for what is still on its way.
const OLD_KEYS: u64 = 3 * DAY;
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

/// A new key of the group without a change of the list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyNote {
    roster: Cid,
    clock: u64,
    by: Mid,
    generation: u32,
    boxes: Boxes,
    signature: [u8; 64],
}

impl KeyNote {
    fn hash(&self, group: &Cid) -> [u8; 32] {
        let numbers = [&self.clock.to_be_bytes()[..], &self.generation.to_be_bytes()].concat();
        hash("key-note", &[group, &self.roster, &numbers, &self.by, &self.boxes.hash()])
    }

    fn holds(&self, group: &Cid, s: &State) -> bool {
        let by = s.member(&self.by).filter(|m| m.generation == self.generation);
        by.is_some_and(|m| signed(&m.key, &self.hash(group), &self.signature))
    }

    fn write(&self, w: &mut Writer) {
        w.raw(&self.roster);
        w.num(self.clock);
        w.raw(&self.by);
        w.num(self.generation.into());
        self.boxes.write(w);
        w.raw(&self.signature);
    }

    fn read(r: &mut Reader) -> Option<KeyNote> {
        Some(KeyNote {
            roster: r.array()?,
            clock: r.num().filter(|c| *c < 1 << 56)?,
            by: r.array()?,
            generation: r.num()?.try_into().ok()?,
            boxes: Boxes::read(r)?,
            signature: r.array()?,
        })
    }
}

/// Where the boxes of a key came from, to pass them on.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Carrier {
    Change(Cid, Boxes),
    Key(KeyNote),
}

/// What stands for itself and isn't counted.
enum Carry {
    Change(Box<Change>, Option<Boxes>),
    Key(KeyNote),
    /// A record for one member, when there is no key any more that only those have whom it was meant for.
    One {
        to: Mid,
        once: Point,
        sealed: Vec<u8>,
    },
}

fn one_key(group: &Cid, shared: &Key, once: &Point, to: &Point) -> Key {
    hash("group-one", &[group, shared, once, to])
}

impl Carry {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Carry::Change(c, boxes) => {
                w.byte(0);
                c.write(&mut w);
                w.byte(boxes.is_some().into());
                if let Some(b) = boxes {
                    b.write(&mut w);
                }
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
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Carry> {
        let mut r = Reader(b);
        Some(match r.byte()? {
            0 => {
                let c = Change::read(&mut r)?;
                Carry::Change(Box::new(c), if r.byte()? == 1 { Some(Boxes::read(&mut r)?) } else { None })
            }
            1 => Carry::Key(KeyNote::read(&mut r)?),
            2 => Carry::One { to: r.array()?, once: r.array()?, sealed: r.bytes()?.to_vec() },
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Raw {
    signed: Signed,
    digest: Digest,
    /// Who could read it, by the change that says who had the key. Zero if it wasn't sent yet.
    roster: Cid,
    /// Where it was last seen at the host.
    at: Place,
    /// It came here without what it says.
    stub: bool,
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
    /// The start of the last change.
    head: [u8; 8],
    /// Changes before it, always twice as far back. Two who don't know each other's last change find the last one that both have.
    back: Vec<[u8; 8]>,
    /// Up to where the lane was read.
    read: Place,
    box_no: u32,
    box_key: Point,
    epochs: Vec<Eid>,
    /// The starts of the hashes of the last doors that they know.
    doors: Vec<[u8; 4]>,
    /// For each member at that change, in order: how many of their records are here, and a hash of them.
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
        w.byte(self.back.len() as u8);
        self.back.iter().for_each(|b| w.raw(b));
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
        let mut n = News {
            by: r.array()?,
            generation: num(&mut r)?,
            clock: r.num().filter(|c| *c < 1 << 56)?,
            head: r.array()?,
            back: (0..r.byte()?).map(|_| r.array()).collect::<Option<_>>()?,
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
    Change(Cid),
    /// The same, sealed for one member.
    ChangeFor(Cid, Mid),
    Key(Eid),
    Sums(Mid, u32, u32),
}

impl About {
    fn order(&self) -> u8 {
        match self {
            About::Change(_) | About::ChangeFor(..) | About::Key(_) => 0,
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

/// How something came: where the block stands, who had its key, and which key that was.
#[derive(Clone, Copy)]
struct Came {
    at: Place,
    roster: Cid,
    under: Eid,
}

/// Under this a key, a record or a change stands in `seen`.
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
    /// Which slices of somebody else's answer were seen.
    other: (Point, BTreeSet<usize>),
}

/// The records of one phone in a welcome: how many there are, and from where on they are for the new one.
type ToldLog = ((Mid, u32), u32, u32, Sum);

/// What a member says about the group to somebody who comes in, after it was looked at.
struct Told {
    chain: Chain,
    doors: Vec<(Cid, Key)>,
    /// The boxes of the key of now.
    key: Vec<u8>,
    logs: Vec<ToldLog>,
    boxes: Vec<(Mid, (u32, u32, Point))>,
}

impl Told {
    /// The changes, if a member of now has signed all of it, and what comes after them.
    fn chain<'a>(b: &'a [u8], caller: Option<&Caller>) -> Option<(Chain, Reader<'a>)> {
        let mut r = Reader(b);
        let (by, generation, signature): (Mid, u32, _) = (r.array()?, r.num()?.try_into().ok()?, r.array()?);
        let all = r.0;
        let chain = Chain::told(&mut r)?;
        // The one who asks knows one change, and all that came before it follows from that.
        if caller.is_some_and(|c| chain.group != c.group || !chain.knows(&c.known)) {
            return None;
        }
        let helper = chain.state().member(&by).filter(|m| m.generation == generation)?;
        signed(&helper.key, &hash("welcome", &[&chain.group, all]), &signature).then_some((chain, r))
    }

    fn read(context: &str, me: &Mid, generation: u32, b: &[u8], caller: Option<&Caller>) -> Option<Told> {
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        let (chain, mut r) = Told::chain(b, caller)?;
        let mine = chain.state().member(me)?;
        if mine.generation > generation || mine.context != context {
            return None;
        }
        let doors = (0..r.byte()?).map(|_| Some((r.array()?, r.array()?))).collect::<Option<_>>()?;
        let key = r.bytes()?.to_vec();
        let log = |r: &mut Reader| Some(((r.array()?, num(r)?), num(r)?, num(r)?, r.array()?));
        let mut logs = (0..r.byte()?).map(|_| log(&mut r)).collect::<Option<Vec<ToldLog>>>()?;
        // What the others wrote who are gone was before our time.
        for e in &chain.state().ended {
            if !logs.iter().any(|l| l.0 == (e.id, e.generation)) {
                logs.push(((e.id, e.generation), e.upto, e.upto, NO_SUM));
            }
        }
        let mut boxes = vec![];
        while !r.is_empty() {
            boxes.push((r.array()?, (num(&mut r)?, num(&mut r)?, r.array()?)));
        }
        Some(Told { chain, doors, key, logs, boxes })
    }
}

/// Something of ours that has no number yet.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Held {
    body: Vec<u8>,
    nonce: [u8; 8],
    clock: u64,
    at: u64,
    /// The last change when it was written.
    change: [u8; 8],
    /// It had a number that was used twice, and gets another one.
    again: bool,
}

/// Something that we want to change. It is made again until it counts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wish {
    pub kind: Kind,
    made: Option<Cid>,
    tries: u8,
    since: u64,
}

pub struct Group {
    pub context: String,
    pub me: Mid,
    pub generation: u32,
    pub chain: Chain,
    clock: u64,
    /// Somebody else writes with our key.
    pub copied: bool,
    caught: bool,
    pairs: Vec<(u32, Pair, u64)>,
    boxes: BTreeMap<Mid, (u32, u32, Point)>,
    epochs: Vec<Epoch>,
    carriers: BTreeMap<Eid, Carrier>,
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
    /// A door and a change that others have too.
    back: Option<(Key, Cid)>,
    pub wishes: Vec<Wish>,
    jobs: Vec<Job>,
    next_job: u64,
    noted: Vec<Cid>,
    /// Changes before this one were before our time.
    from: u32,
    doors: Vec<(Cid, Key, u64)>,
    /// Which phones had the keys for each list.
    casts: BTreeMap<Cid, Vec<(Mid, u32)>>,
    waits: Vec<(Change, Option<Boxes>)>,
    visits: Vec<Visit>,
    knocks: HashMap<Tag, Key>,
    knocks_for: u64,
    parts: HashMap<Digest, (Part, u64)>,
    early: VecDeque<(Digest, u8, Vec<u8>, [u8; 32])>,
    tags: HashMap<Tag, (Eid, usize, u32)>,
    fly: Vec<Fly>,
    unmarked: u32,
    heard: BTreeMap<Mid, Heard>,
    /// Where the first and the last copy of a change, a key or a record stand, for each key that one went under.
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
    fn with(context: &str, me: Mid, generation: u32, chain: Chain, now: u64) -> Group {
        Group {
            context: context.into(),
            me,
            generation,
            chain,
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
            dirty: ["main".into(), "chain".into()].into(),
        }
    }

    /// Begins a group with nobody else in it yet.
    pub fn start(context: &str, owner: Point, name: &str, title: &str, me: &Pair, now: u64, random: Random) -> Group {
        let pair = Pair::new(random);
        let card = Card::new(&[0; 32], owner, me, context, name, pair.point, random);
        let chain = Chain::start(card, title, now << CLOCK_SECOND, me, random);
        let mut g = Group::with(context, super::chain::mid(&owner), 0, chain, now);
        g.boxes.insert(g.me, (0, 0, pair.point));
        g.pairs.push((0, pair, now));
        g.logs.insert((g.me, 0), Log::default());
        g.moved_on(now, random);
        g
    }

    pub fn id(&self) -> &Cid {
        &self.chain.group
    }

    pub fn state(&self) -> &State {
        self.chain.state()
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

    /// The last one of all in which we can write, to tell about something new.
    fn last_epoch(&self) -> Option<Eid> {
        let before = self.current().map(|e| e.id);
        before.or_else(|| {
            let ours = self.epochs.iter().filter(|e| self.mine_in(e).is_some());
            ours.max_by_key(|e| (e.clock, e.id)).map(|e| e.id)
        })
    }

    /// Where our news go. If somebody doesn't have the last key, every second one goes out under one that they have, so that they hear us.
    fn news_epoch(&self) -> Option<Eid> {
        let last = self.last_epoch()?;
        let others =
            self.heard.iter().filter(|(m, h)| self.chain.state().member(m).is_some() && !h.news.epochs.contains(&last));
        let mut behind: Vec<(&Mid, Eid)> = others.filter_map(|(m, h)| Some((m, self.common(m, &h.news)?.id))).collect();
        behind.sort();
        let turn = self.news_no as usize;
        Some(if behind.is_empty() || turn.is_multiple_of(2) { last } else { behind[turn / 2 % behind.len()].1 })
    }

    /// Whom a change of ours or a new key has to reach is told under a key that they have.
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

    /// `at` is what the boxes are bound to, and `roster` says who they are for.
    #[allow(clippy::too_many_arguments)]
    fn open_boxes(&mut self, at: &Cid, roster: &Cid, b: &Boxes, clock: u64, change: bool, now: u64, random: Random) {
        let (group, id) = (self.chain.group, b.id());
        let Some(s) = self.chain.state_at(roster) else { return };
        let Some(i) = s.members.iter().position(|m| m.id == self.me && m.generation == self.generation) else { return };
        if self.epoch(&id).is_some() || s.members.len() != b.boxes.len() {
            return;
        }
        let Some((k, key)) = self.pairs.iter().enumerate().find_map(|(k, p)| Some((k, b.open(&group, at, i, &p.1)?)))
        else {
            return;
        };
        let e = Epoch::new(&group, &key, id, *roster, s, clock, now);
        if k > 0 && k + 1 == self.pairs.len() && now > self.pairs[k].2 + DAY {
            // The others use our last box key by now, so the ones before are erased.
            self.pairs.drain(..k);
        }
        self.keep_epoch(e, change.then(|| Epoch::door(&group, &key)), random, now);
    }

    fn box_of(&self, m: &Mid, generation: u32, kind: Option<&Kind>) -> Point {
        match kind {
            Some(Kind::Add(c)) if super::chain::mid(&c.owner) == *m => return c.box_key,
            Some(Kind::Phone { box_key, .. }) if self.me == *m => return *box_key,
            _ => {}
        }
        self.boxes.get(m).filter(|b| b.0 == generation).map_or([0; 32], |b| b.2)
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
        let (group, s) = (self.chain.group, self.state());
        let roster = s.roster;
        let to: Vec<Point> = s.members.iter().map(|m| self.box_of(&m.id, m.generation, None)).collect();
        let last = self.epochs.iter().filter(|e| e.roster == roster).map(|e| e.clock).max().unwrap_or_default();
        let clock = self.tick(now).max(last + 1);
        let (boxes, key) = Boxes::new(&group, &roster, &to, random);
        let (by, generation, signature) = (self.me, self.generation, [0; 64]);
        let mut note = KeyNote { roster, clock, by, generation, boxes, signature };
        note.signature = me.sign(&note.hash(&group), random);
        let id = note.boxes.id();
        let e = Epoch::new(&group, &key, id, roster, self.state(), clock, now);
        self.carriers.insert(id, Carrier::Key(note));
        self.mark_dirty(&format!("k/{}", hexed(&id)));
        self.keep_epoch(e, None, random, now);
        if under.is_some() {
            self.job(About::Key(id), under);
        }
        Some(())
    }

    // ---- changes ----------------------------------------------------------------------------------------

    /// Makes a change on top of the last one, with a new key if other people are in the group after it. If somebody else is let in right
    /// after it, the key comes with the last of them.
    fn change(&mut self, kind: &Kind, more: bool, me: &Pair, now: u64, random: Random) -> Option<Cid> {
        let (group, up, clock, under) = (self.chain.group, *self.chain.head(), self.tick(now), self.last_epoch());
        let mut kind = kind.clone();
        let count = |m: &Mid, g: u32| self.logs.get(&(*m, g)).map_or(0, Log::count);
        let mine = self.state().member(&self.me).map(|m| m.generation);
        match &mut kind {
            Kind::Remove { who, upto } => *upto = count(who, self.state().member(who)?.generation),
            Kind::Leave { upto } => *upto = self.logs.get(&(self.me, self.generation)).map_or(0, Log::last),
            // What the old phone wrote may not be here yet, but others have said how much it is.
            Kind::Phone { upto, .. } => *upto = (*upto).max(count(&self.me, mine?)),
            _ => {}
        }
        let s = self.chain.would(&self.me, Some(self.generation), &kind, clock)?;
        let leaves = matches!(kind, Kind::Leave { .. });
        let boxes = (kind.is_roster() && !leaves && !more && s.members.len() > 1).then(|| {
            let to: Vec<Point> = s.members.iter().map(|m| self.box_of(&m.id, m.generation, Some(&kind))).collect();
            Boxes::new(&group, &up, &to, random)
        });
        let sum = boxes.as_ref().map_or([0; 32], |b| b.0.hash());
        let c = self.chain.make_as(&self.me, self.generation, me, kind, sum, clock, random)?;
        let id = c.id();
        self.box_from(&c);
        if let Some((b, key)) = boxes {
            let e = Epoch::new(&group, &key, b.id(), id, self.chain.state_at(&id)?, c.clock, now);
            self.mark_dirty(&format!("k/{}", hexed(&b.id())));
            self.carriers.insert(b.id(), Carrier::Change(id, b));
            self.keep_epoch(e, Some(Epoch::door(&group, &key)), random, now);
        }
        self.moved_on(now, random);
        if under.is_some() {
            self.job(About::Change(id), under);
        }
        Some(id)
    }

    /// Whoever joins or has a new phone says with it what their box key is.
    fn box_from(&mut self, c: &Change) {
        let (who, point) = match &c.kind {
            Kind::Start { card, .. } | Kind::Add(card) => (super::chain::mid(&card.owner), card.box_key),
            Kind::Phone { box_key, .. } => (c.by, *box_key),
            _ => return,
        };
        if self.boxes.get(&who).is_none_or(|b| b.0 < c.generation) || !self.boxes.contains_key(&who) {
            let generation = if matches!(c.kind, Kind::Phone { .. }) { c.generation } else { 0 };
            self.boxes.insert(who, (generation, 0, point));
        }
    }

    fn take_change(&mut self, c: Change, b: Option<Boxes>, now: u64, random: Random) {
        let id = c.id();
        let b = b.filter(|b| b.hash() == c.key);
        if !self.chain.knows(&id) {
            let early = c.clock > (now + CLOCK_AHEAD) << CLOCK_SECOND;
            if early || self.chain.state_at(&c.up).is_none() {
                if self.waits.len() < 64 && !self.waits.iter().any(|w| w.0.id() == id) {
                    self.waits.push((c, b));
                    self.mark_dirty("main");
                }
                return;
            }
            if !self.chain.take(c.clone()) {
                return;
            }
            self.box_from(&c);
            self.moved_on(now, random);
        }
        if let Some(b) = b.filter(|b| !self.carriers.contains_key(&b.id())) {
            self.open_boxes(&c.up, &id, &b, c.clock, true, now, random);
            self.mark_dirty(&format!("k/{}", hexed(&b.id())));
            self.carriers.insert(b.id(), Carrier::Change(id, b));
        }
        self.try_waits(now, random);
    }

    fn try_waits(&mut self, now: u64, random: Random) {
        let due = |w: &(Change, _), c: &Chain| {
            c.state_at(&w.0.up).is_some() && w.0.clock <= (now + CLOCK_AHEAD) << CLOCK_SECOND
        };
        if let Some(i) = self.waits.iter().position(|w| due(w, &self.chain)) {
            let (c, b) = self.waits.remove(i);
            self.mark_dirty("main");
            self.take_change(c, b, now, random);
        }
    }

    fn take_key(&mut self, k: KeyNote, now: u64, random: Random) {
        let good = self.chain.state_at(&k.roster).is_some_and(|s| k.holds(&self.chain.group, s));
        let far = k.clock > (now + CLOCK_AHEAD) << CLOCK_SECOND;
        // Nobody needs more than a few from the same person.
        let theirs = |c: &&Carrier| matches!(c, Carrier::Key(o) if o.by == k.by && o.roster == k.roster);
        let many = self.carriers.values().filter(theirs).count() > EPOCHS_MOST / 2;
        if !good || far || many || self.carriers.contains_key(&k.boxes.id()) {
            return;
        }
        self.open_boxes(&k.roster, &k.roster, &k.boxes, k.clock, false, now, random);
        self.mark_dirty(&format!("k/{}", hexed(&k.boxes.id())));
        self.carriers.insert(k.boxes.id(), Carrier::Key(k));
    }

    /// Up to which record of theirs counts. None if they were never in it, as far as we know.
    fn limit(&self, m: &Mid, generation: u32) -> Option<u32> {
        let s = self.state();
        if s.member(m).is_some_and(|x| x.generation == generation) {
            return Some(u32::MAX);
        }
        s.ended.iter().rev().find(|e| e.id == *m && e.generation == generation).map(|e| e.upto)
    }

    /// The chain has another end than before.
    fn moved_on(&mut self, now: u64, random: Random) {
        let line = self.chain.line();
        let there: HashSet<&Cid> = line.iter().collect();
        let first = self.chain.state_at(&line[0]).map_or(0, |s| s.depth);
        for c in self.noted.iter().filter(|c| !there.contains(c)) {
            // One that is too long ago to be here still counts.
            if self.chain.state_at(c).is_some_and(|s| s.depth >= first) {
                self.dos.push(Do::Unnoted(*c));
            }
        }
        for c in &line {
            if self.chain.state_at(c).is_some_and(|s| s.depth >= self.from) && !self.noted.contains(c) {
                self.dos.push(Do::Noted(*c));
            }
        }
        let from = self.from;
        self.noted = line.into_iter().filter(|c| self.chain.state_at(c).is_some_and(|s| s.depth >= from)).collect();
        self.clock = self.clock.max(self.state().clock);
        let members: Vec<(Mid, u32)> = self.state().members.iter().map(|m| (m.id, m.generation)).collect();
        for m in members {
            self.logs.entry(m).or_default();
        }
        for ((m, g), log) in &self.logs {
            let most = self.limit(m, *g).unwrap_or(0);
            if log.shown > most.max(log.base) {
                self.dos.push(Do::Undo { by: *m, generation: *g, from: most + 1 });
            }
        }
        let limits: Vec<u32> = self.logs.keys().map(|(m, g)| self.limit(m, *g).unwrap_or(0)).collect();
        for (log, most) in self.logs.values_mut().zip(limits) {
            log.shown = log.shown.min(most.max(log.base));
        }
        self.retag();
        // The link may be another one.
        self.knocks_for = 0;
        self.key_due = None;
        self.mark_dirty("main");
        self.mark_dirty("chain");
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
        self.held.push(Held { body, nonce, clock, at, change: self.head(), again: false });
        self.mark_dirty("main");
        id_of(&self.chain.group, &self.me, &nonce)
    }

    /// Seals something that only one of the members can open.
    pub fn seal_for(&self, m: &Mid, plain: &[u8], random: Random) -> Option<(Point, Vec<u8>)> {
        let to = self.box_of(m, self.state().member(m)?.generation, None);
        let once = Pair::new(random);
        let key = one_key(&self.chain.group, &once.shared(&to)?, &once.point, &to);
        Some((once.point, seal(&key, b"for-one", plain)))
    }

    pub fn open_for(&self, once: &Point, sealed: &[u8]) -> Option<Vec<u8>> {
        let key = |p: &Pair| Some(one_key(&self.chain.group, &p.shared(once)?, once, &p.point));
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
        let signed =
            Signed::new(&self.chain.group, self.front(no, h.nonce, h.clock, h.at, h.change), h.body, me, random);
        let digest = signed.digest(&self.chain.group);
        // If nobody else is there, nobody will ever get it.
        let raw = Raw { signed, digest, roster: [0; 32], at: alone.into(), stub: false };
        self.dirty.insert(raw_key(&raw));
        let log = self.logs.entry((self.me, self.generation)).or_default();
        log.raw.insert(no, raw);
        log.advance();
        self.mark_dirty("main");
        if !alone {
            self.job(About::Own(no), None);
        }
    }

    fn head(&self) -> [u8; 8] {
        self.chain.head()[..8].try_into().expect("8")
    }

    fn front(&self, no: u32, nonce: [u8; 8], clock: u64, at: u64, change: [u8; 8]) -> Front {
        Front { spot: Spot { by: self.me, generation: self.generation, no }, clock, at, change, nonce }
    }

    /// Whether the host has it, or everybody. None if it isn't here any more, and then everybody has it.
    pub fn at_host(&self, no: u32) -> Option<bool> {
        Some(self.logs.get(&(self.me, self.generation))?.raw.get(&no)?.at > 0)
    }

    /// The text of a record is erased, and the rest stays for those who don't have it yet. It can be here under two numbers, and there can
    /// be another one with its number that stays.
    pub fn forget(&mut self, s: &Spot, id: Option<&Id>) {
        let group = self.chain.group;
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

    pub fn wish(&mut self, kind: Kind, now: u64) {
        self.wishes.push(Wish { kind, made: None, tries: 6, since: now });
        self.mark_dirty("main");
    }

    /// Whether it is so already.
    fn is_so(&self, k: &Kind) -> bool {
        let s = self.state();
        match k {
            Kind::Start { .. } => true,
            Kind::Add(c) => s.member(&super::chain::mid(&c.owner)).is_some(),
            Kind::Remove { who, .. } => s.member(who).is_none(),
            Kind::Admin { who, on } => s.is_admin(who) == *on || s.member(who).is_none(),
            Kind::Leave { .. } => s.member(&self.me).is_none(),
            Kind::Phone { key, .. } => s.member(&self.me).is_some_and(|m| m.key == *key),
            Kind::Name(n) => s.name == *n,
            Kind::About(n) => s.about == *n,
            Kind::Picture(p) => s.picture == *p,
            Kind::Gone(g) => s.gone == *g,
            Kind::May(m) => s.may == *m,
            Kind::Link(l) => s.link == *l,
        }
    }

    fn lasting(k: &Kind) -> bool {
        matches!(k, Kind::Leave { .. } | Kind::Phone { .. })
    }

    /// Whether it takes something away from somebody.
    fn shuts_out(k: &Kind) -> bool {
        matches!(k, Kind::Remove { .. } | Kind::Admin { on: false, .. })
    }

    /// A change that lost isn't told any more, so an admin may not know that somebody left. Whoever knows it says so, once with each key.
    fn tell_left(&mut self, now: u64) {
        let Some(e) = self.current().filter(|_| self.is_member()) else { return };
        let (s, line) = (self.state(), self.chain.left());
        let some = |who: &Mid| s.admins.iter().any(|a| s.outranks(a, who));
        let left = line.iter().filter(|(c, who, at)| {
            (at >> CLOCK_SECOND) + DAY / 2 < now
                && some(who)
                && self.fits_under(e, c)
                && self.copies(c, &e.id).is_none()
        });
        let (all, under): (Vec<Cid>, Eid) = (left.map(|l| l.0).collect(), e.id);
        all.into_iter().for_each(|c| self.job(About::Change(c), Some(under)));
    }

    /// Makes what we want to change, or makes it again if it was lost. A new phone goes first and a leave last.
    fn wishes(&mut self, me: &Pair, now: u64, random: Random) {
        let turn = |k: &Kind| match k {
            Kind::Phone { .. } => 0,
            Kind::Leave { .. } => 2,
            _ => 1,
        };
        self.tell_left(now);
        // Somebody left, and that was lost to another side. Their program says it again. If it is gone by then, an admin's program does it,
        // the most senior one first.
        let turn_of = self.state().admins.iter().position(|a| *a == self.me);
        if let Some(k) = turn_of {
            let due = |at: u64| (at >> CLOCK_SECOND) + DAY + k as u64 * 1800 < now;
            let open =
                |who: &Mid| !self.wishes.iter().any(|w| matches!(&w.kind, Kind::Remove { who: o, .. } if o == who));
            let left = self.chain.left().into_iter().filter(|(_, who, at)| {
                *who != self.me && due(*at) && open(who) && self.state().outranks(&self.me, who)
            });
            for who in left.map(|l| l.1).collect::<BTreeSet<_>>() {
                self.wish(Kind::Remove { who, upto: 0 }, now);
            }
        }
        self.wishes.sort_by_key(|w| turn(&w.kind));
        let (mut i, mut bare) = (0, false);
        while i < self.wishes.len() {
            let w = self.wishes[i].clone();
            let line = |c: &Cid| self.noted.contains(c);
            if w.made.as_ref().is_some_and(line) || (w.made.is_none() && self.is_so(&w.kind)) {
                // It could still be lost to somebody who changed something at the same moment, or to a side that wasn't heard for days. Whoever was
                // removed mustn't come back that way, so that is kept in mind until everybody knows it, unless they were let in again.
                let known = if Group::shuts_out(&w.kind) {
                    !self.is_so(&w.kind) || now > w.since + if self.all_know() { DAY } else { RECORDS_TIME }
                } else {
                    now > w.since + DAY
                };
                if known || (w.made.is_none() && !Group::lasting(&w.kind)) {
                    self.wishes.remove(i);
                    self.mark_dirty("main");
                } else {
                    i += 1;
                }
                continue;
            }
            let lost = w.made.is_some();
            let kept = Group::lasting(&w.kind);
            if lost && !kept && (w.tries == 0 || self.is_so(&w.kind)) {
                self.wishes.remove(i);
                self.mark_dirty("main");
                continue;
            }
            if matches!(w.kind, Kind::Leave { .. }) && self.jobs.iter().any(|j| matches!(j.about, About::Own(_)))
                || (matches!(w.kind, Kind::Leave { .. }) && !self.held.is_empty())
            {
                // What was written before goes out first.
                return;
            }
            let adds = matches!(w.kind, Kind::Add(_));
            if bare && !adds {
                break;
            }
            if !kept && !bare && self.current().is_none() && self.state().members.len() > 1 {
                // Under an older key it could reach somebody who isn't here any more.
                return;
            }
            // Several who come in at once get one key. Whoever has the key of now stays in the group, so all of these may go out under it.
            let next = |w: &Wish| {
                let made = w.made.as_ref().is_some_and(|c| self.noted.contains(c));
                !made && !self.is_so(&w.kind) && (w.made.is_none() || w.tries > 0)
            };
            let more = adds && self.wishes[i + 1..].iter().take_while(|w| matches!(w.kind, Kind::Add(_))).any(next);
            match self.change(&w.kind, more, me, now, random) {
                Some(c) => {
                    let w = &mut self.wishes[i];
                    (w.made, w.tries, w.since) = (Some(c), w.tries.saturating_sub(1), now);
                    (bare, i) = (more, i + 1);
                }
                None if kept => return,
                None => drop(self.wishes.remove(i)),
            }
            self.mark_dirty("main");
            if !bare {
                return;
            }
        }
        if bare {
            // The last of them couldn't be let in, so the key comes by itself.
            self.new_key(self.last_epoch(), me, now, random);
        }
    }

    // ---- reading ----------------------------------------------------------------------------------------

    /// Whether this block may be for this group. The day is needed for those who knock.
    pub fn knows(&mut self, tag: &Tag, now: u64) -> bool {
        if self.knocks_for != now / DAY {
            self.knocks_for = now / DAY;
            let link = self.state().link.map(|l| link_door(&self.chain.group, &l));
            let doors = self.doors.iter().map(|d| d.1).chain(link);
            self.knocks = doors.flat_map(|d| knock_tags(&d, now / DAY).into_iter().map(move |t| (t, d))).collect();
        }
        self.tags.contains_key(tag)
            || self.knocks.contains_key(tag)
            || self.fly.iter().any(|f| f.tag == *tag)
            || self.answered(tag).is_some()
    }

    fn answered(&self, tag: &Tag) -> Option<usize> {
        self.visits.iter().position(|v| {
            let most = v.answer.as_ref().map_or(8, |a| a.len().max(8));
            (0..most).any(|i| answer_tag(&v.door, &v.knock.once, i) == *tag)
        })
    }

    /// With which key somebody signs. That of a new phone is known from its knock, until the change is here.
    fn signer(&self, by: &Mid, generation: u32) -> Option<Point> {
        self.chain.key_of(by, generation).or_else(|| {
            self.visits.iter().find_map(|v| match &v.knock.who {
                Who::Back { by: b, generation: g, key, .. } if b == by && *g == generation => Some(*key),
                _ => None,
            })
        })
    }

    fn knocked(&mut self, door: Key, block: &[u8], now: u64, random: Random) -> Option<()> {
        let k = Knock::open(&door, block)?;
        let group = self.chain.group;
        match &k.who {
            Who::Back { by, generation, key, proof, .. } => {
                let gone = self.state().ended.iter().rev().find(|e| e.id == *by && self.state().member(by).is_none());
                if gone.is_some_and(|e| self.chain.knows(&k.known) && (e.generation < *generation || e.key == *key)) {
                    // They hear that they aren't in it any more, and nothing else.
                    return self.visit(k, door, now, random);
                }
                let m = self.state().member(by)?;
                let same = *generation == m.generation && *key == m.key;
                let hash = replace_hash(&m.context, *generation, key);
                let new = *generation > m.generation && proof.is_some_and(|p| signed(&m.owner, &hash, &p));
                // One whose last change isn't here any more can't be helped.
                if !(same || new) || !self.chain.knows(&k.known) || *by == self.me {
                    return None;
                }
                let e = Epoch::at_door(&group, &door, *by, *generation, key, now);
                self.keep_epoch(e, None, random, now);
            }
            Who::Ask(card) => {
                let link = self.state().link.is_some_and(|l| link_door(&group, &l) == door);
                let there = self.state().member(&super::chain::mid(&card.owner)).is_some();
                if !link || there || !card.holds(&group) || !self.state().may(&self.me, super::chain::may::ADD) {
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
                    v.todo.extend((0..a.len()).filter(|i| bits >> i & 1 == 0));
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
        self.visits.push(Visit {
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
            self.wish(Kind::Add(card), now);
        }
    }

    /// Whether they have the key of now, so that nobody has to answer any more.
    fn is_back(&self, v: &Visit) -> bool {
        let (who, generation) = match &v.knock.who {
            Who::Back { by, generation, .. } => (*by, *generation),
            Who::Ask(c) => (super::chain::mid(&c.owner), 0),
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
            if matches!(&v.knock.who, Who::Ask(c) if self.state().member(&super::chain::mid(&c.owner)).is_none()) {
                continue;
            }
            let who = match &v.knock.who {
                Who::Back { by, .. } => *by,
                Who::Ask(c) => super::chain::mid(&c.owner),
            };
            let (door, once) = (v.door, v.knock.once);
            let Some(b) = self.welcome(&who, Some(&v.knock.known), me, random) else { continue };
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
            let v = &mut self.visits[i];
            if let (None, Some((from, i, n))) = (&v.answer, answer_from(&v.door, &v.knock.once, block)) {
                // Somebody else was faster. If the rest of it doesn't come, somebody goes on soon. Even a whole one could be from
                // somebody who isn't in the group any more, so we look again later.
                if v.other.0 != from {
                    v.other = (from, BTreeSet::new());
                }
                v.other.1.insert(i);
                let (least, each) = if v.other.1.len() < n { (120, 20) } else { (1800, 600) };
                let due = now + least + below(each * self.chain.state().members.len() as u64, random);
                v.due = v.due.map(|_| due);
            }
        }
        let Some(&(eid, i, n)) = self.tags.get(&tag) else { return };
        let Some(k) = self.epochs.iter().position(|e| e.id == eid) else { return };
        let (roster, row) = (self.epochs[k].roster, &self.epochs[k].rows[i]);
        let Some(plain) = row.open(n, block) else { return };
        let (who, generation, next) = (row.who, row.generation, row.next);
        let ours = who == self.me && generation == self.generation;
        let came = Came { at, roster, under: eid };
        let frames = read_frames(&plain);
        if let Some(Frame::Mark { signature, upto }) = frames.last() {
            let hash = mark_hash(&self.chain.group, &eid, n, &plain[..*upto]);
            let key = self.signer(&who, generation);
            if key.is_some_and(|k| signed(&k, &hash, signature)) {
                if ours && n >= next && self.caught {
                    // This phone has read everything, so another one is at work with the same key.
                    self.copied = true;
                }
                let row = &mut self.epochs[k].rows[i];
                let before = row.tags(AHEAD);
                row.used(n, BEHIND);
                let new = row.tags(AHEAD);
                self.tags.retain(|t, _| !before.iter().any(|b| b.0 == *t));
                self.tags.extend(new.into_iter().map(|(t, n)| (t, (eid, i, n))));
                self.mark_dirty(&format!("e/{}", hexed(&eid)));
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
        let (group, s) = (self.chain.group, p.front.spot);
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
        let (first, last) = self.seen.entry((what, came.under)).or_insert((came.at, came.at));
        (*first, *last) = (came.at.min(*first), came.at.max(*last));
    }

    /// Where the first and the last copy under a key stand. One that still waits here to go out comes after everything else.
    fn copies(&self, what: &[u8; 32], under: &Eid) -> Option<(Place, Place)> {
        let waits = self.jobs.iter().filter(|j| j.under.as_ref() == Some(under)).any(|j| match &j.about {
            About::Change(c) => c == what,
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

    /// Which keys somebody will have when they read on from where they were, and from which place on. A change or a key that they still
    /// come by brings the next one, and so on.
    fn reach(&self, m: &Mid, n: &News) -> HashMap<Eid, Place> {
        let mut all: HashMap<Eid, Place> = n.epochs.iter().map(|e| (*e, n.read)).collect();
        let up = |c: &Cid| self.chain.change(c).map(|c| c.up).filter(|c| self.chain.knows(c));
        let theirs = [n.head].iter().chain(&n.back).find_map(|h| self.chain.named(h)).copied();
        let known: HashSet<Cid> = std::iter::successors(theirs, up).collect();
        loop {
            let mut more = vec![];
            for (e, c) in &self.carriers {
                if all.contains_key(e) || !self.epoch(e).is_some_and(|e| e.has(m)) {
                    continue;
                }
                let at = |what: &[u8; 32]| {
                    let one = |(under, from): (&Eid, &Place)| {
                        let (first, last) = self.copies(what, under)?;
                        [first, last].into_iter().find(|p| p >= from)
                    };
                    all.iter().filter_map(one).min()
                };
                // The key waits on their phone until they know every change before it, and what went out under it by then passes them by.
                let (own, last) = match c {
                    Carrier::Change(c, _) => (at(c), up(c)),
                    Carrier::Key(k) => (at(&named(e)), Some(k.roster)),
                };
                let before = std::iter::successors(last, up).take_while(|c| !known.contains(c));
                let all_before = before.map(|c| at(&c)).try_fold(0, |a, p| Some(a.max(p?)));
                more.extend(own.zip(all_before).map(|(a, b)| (*e, a.max(b))));
            }
            if more.is_empty() {
                return all;
            }
            all.extend(more);
        }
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
                Some(Carry::Change(c, b)) => {
                    self.saw(c.id(), &came);
                    if let Some(b) = &b {
                        self.saw(named(&b.id()), &came);
                    }
                    self.take_change(*c, b, now, random);
                }
                Some(Carry::Key(k)) => {
                    self.saw(named(&k.boxes.id()), &came);
                    self.take_key(k, now, random);
                }
                Some(Carry::One { to, once, sealed }) if to == self.me => {
                    let group = self.chain.group;
                    let open = |(_, p, _): &(u32, Pair, u64)| {
                        open(&one_key(&group, &p.shared(&once)?, &once, &p.point), &group, &sealed)
                    };
                    let Some(plain) = self.pairs.iter().find_map(open) else { return };
                    let Some(s) = Signed::read(&mut Reader(&plain)) else { return };
                    if s.front.spot.no == 0 {
                        let Body::Whole(b) = &s.body else { return };
                        // A change stands for itself.
                        if let Some(Carry::Change(c, b)) = Carry::read(b) {
                            self.take_change(*c, b, now, random);
                        }
                        return;
                    }
                    for f in (0..s.slices()).flat_map(|i| read_frames(&s.frame(&group, i))) {
                        // Nobody else could open this copy.
                        self.slice(f, Came { roster: [0; 32], under: [0; 8], ..came }, now, random);
                    }
                }
                Some(Carry::One { .. }) => {}
                None => {}
            }
            return;
        }
        let stub = matches!(signed.body, Body::Hash(..));
        self.saw(named(d), &came);
        // Whoever had the key of one without its text wasn't given the text.
        let roster = if stub { [0; 32] } else { came.roster };
        let r = Raw { digest: *d, roster, at: came.at, stub, signed };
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
                let (body, nonce, clock, at, change) = (b.clone(), f.nonce, f.clock, f.at, f.change);
                (*b != [0]).then_some(Held { body, nonce, clock, at, change, again: true })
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
        Do::Said { front: f.clone(), id: f.id(&self.chain.group), body, gone, may: self.judge(f), twin }
    }

    /// What the writer was allowed to do. They name the last change they knew, and can't name one that was long over.
    fn judge(&self, f: &Front) -> u8 {
        let named = self.chain.named(&f.change).and_then(|c| self.chain.state_at(c));
        let late = f.clock.saturating_sub(RIGHTS_LATE << CLOCK_SECOND);
        let line = self.chain.line();
        let then = line.iter().rev().filter_map(|c| self.chain.state_at(c)).find(|s| s.clock <= late);
        let s = match (named, then) {
            (Some(a), Some(b)) => Some(if a.clock >= b.clock { a } else { b }),
            (a, b) => a.or(b).or_else(|| self.chain.state_at(&line[0])),
        };
        let Some(s) = s else { return 0 };
        let all = [1, 2, 4, 8, 16].into_iter().filter(|m| s.may(&f.spot.by, *m)).sum::<u8>();
        all | if s.is_admin(&f.spot.by) { ADMIN } else { 0 }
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
            self.dos.push(said);
            self.logs.get_mut(&(m, g)).expect("just seen").shown = no;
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
        let count = |m: &super::chain::Member| {
            let l = self.logs.get(&(m.id, m.generation));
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
        let line = self.chain.line();
        let back = (0..6).map_while(|k| line.len().checked_sub(1 + (1 << k)));
        let back = back.map(|i| line[i][..8].try_into().expect("8")).collect();
        let missing = |e: &&super::chain::Ended| {
            let n = self.logs.get(&(e.id, e.generation)).map_or(0, Log::count);
            (n < e.upto).then_some((e.id, e.generation, n))
        };
        let more: Vec<_> = s.ended.iter().rev().filter_map(|e| missing(&e)).collect();
        let turn = self.news_no as usize * 12 % more.len().max(1);
        let more = more.iter().cycle().skip(turn).take(more.len().min(12)).copied().collect();
        let mut news = News {
            by: self.me,
            generation: self.generation,
            clock,
            head: self.head(),
            back,
            read,
            box_no: own.1,
            box_key: own.2,
            epochs: epochs.iter().take(EPOCHS_TOLD).map(|e| e.id).collect(),
            doors: self.doors.iter().rev().take(DOORS_TOLD).map(|d| door_name(&d.1)).collect(),
            counts: s.members.iter().map(count).collect(),
            bare,
            more,
        };
        // It has to fit into a block, also with a mark. With 50 people there is room for only some of these, and they take turns.
        while news.write().len() > NEWS_MOST {
            if news.bare.len() > news.more.len() {
                news.bare.pop();
            } else if news.more.pop().is_none() {
                break;
            }
        }
        news.write()
    }

    fn news(&mut self, signature: &[u8; 64], bytes: &[u8], me: &Pair, now: u64, random: Random) -> Option<()> {
        let n = News::read(bytes)?;
        let key = self.chain.key_of(&n.by, n.generation)?;
        if !signed(&key, &news_hash(&self.chain.group, bytes), signature) {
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
        let s = self.chain.state_at(self.chain.named(&n.head)?)?;
        let mut all: BTreeMap<_, _> = s.ended.iter().map(|e| ((e.id, e.generation), (e.upto, None))).collect();
        all.extend(n.more.iter().map(|(m, g, c)| ((*m, *g), (*c, None))));
        all.extend(s.members.iter().zip(&n.counts).map(|(m, c)| ((m.id, m.generation), (c.0, Some(c.1)))));
        Some(all)
    }

    fn weigh(&mut self, who: &Mid, now: u64, random: Random) {
        let Some(has) = self.has(who) else {
            // They know a change that we don't, and maybe we know one that they don't.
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

    /// Whether a record is for somebody. Either they had its key, or the writer has signed that they were in the list then. None if
    /// neither is known any more.
    fn is_for(&self, r: &Raw, m: &Mid) -> Option<bool> {
        let then = self.chain.named(&r.signed.front.change).and_then(|c| self.chain.state_at(c));
        let cast = self.casts.get(&r.roster).map(|c| c.iter().any(|x| x.0 == *m));
        cast.into_iter().chain(then.map(|s| s.member(m).is_some())).max()
    }

    /// Whether a record is for this phone of somebody. One that they had before is maybe in other hands now, although the person is the
    /// same. A later one may have it.
    fn is_for_phone(&self, r: &Raw, m: &Mid, generation: u32) -> bool {
        let then = self.chain.named(&r.signed.front.change).and_then(|c| self.chain.state_at(c));
        self.casts.get(&r.roster).is_some_and(|c| c.iter().any(|x| x.0 == *m && x.1 <= generation))
            || then.and_then(|s| s.member(m)).is_some_and(|x| x.generation <= generation)
    }

    /// Whether a record is from before we came, or for a list that we weren't in.
    fn was_before(&self, r: &Raw) -> bool {
        let since = self.state().member(&self.me).map_or(0, |m| m.since);
        !self.is_for(r, &self.me).unwrap_or(r.signed.front.clock >= since)
    }

    fn meant(&self, r: &Raw, m: &Mid) -> bool {
        self.is_for(r, m) == Some(true)
    }

    /// Whether a change can be told under a key. Somebody may still have the key who isn't in the group any more, or whose phone was
    /// replaced. They may hear of that change, and not of those after it.
    fn fits_under(&self, e: &Epoch, c: &Cid) -> bool {
        let before = self.chain.change(c).and_then(|c| self.chain.state_at(&c.up));
        // At a door there is only whoever stands there.
        e.roster == [0; 32]
            || before
                .is_none_or(|s| e.rows.iter().all(|r| s.member(&r.who).is_some_and(|m| m.generation <= r.generation)))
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
        // The last change of theirs that we know.
        let theirs = [n.head].iter().chain(&n.back).find_map(|h| self.chain.named(h)).copied().unwrap_or_default();
        if theirs != *self.chain.head() {
            let mut known = HashSet::new();
            let mut at = Some(theirs);
            while let Some(c) = at.filter(|c| known.insert(*c)) {
                at = self.chain.change(&c).map(|c| c.up).filter(|c| self.chain.knows(c));
            }
            let line = self.chain.line();
            let Some(e) = self.epoch(&under) else { return out };
            // After the first one that they get with a new key, the others go under that. If they have that one and not its key, the
            // others are sealed for them.
            let new = || line.iter().filter(|c| !known.contains(*c));
            let fit: Vec<&Cid> = new().take_while(|c| self.fits_under(e, c)).collect();
            if fit.is_empty() && self.state().member(m).is_some() {
                let missing = new().filter(|c| !self.comes(c, &reach)).take(8);
                out.extend(missing.map(|c| (About::ChangeFor(*c, *m), under)));
            }
            let fit = fit.into_iter().filter(|c| !self.comes(c, &reach));
            out.extend(fit.map(|c| (About::Change(*c), under)));
        }
        // Without knowing their last change nobody can say what their numbers are about.
        let Some(has) = self.has(m).filter(|_| self.state().member(m).is_some()) else { return out };
        if let Some(e) = self.current().filter(|e| !n.epochs.contains(&e.id) && !self.comes(&named(&e.id), &reach)) {
            let about = match self.carriers.get(&e.id) {
                Some(Carrier::Change(c, _)) => About::Change(*c),
                _ => About::Key(e.id),
            };
            if !out.iter().any(|(a, _)| *a == about) {
                out.push((about, under));
            }
        }
        for ((by, g), log) in &self.logs {
            let Some(most) = self.limit(by, *g) else { continue };
            let have = has.get(&(*by, *g)).map_or(0, |h| h.0);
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
        Signed::new(&self.chain.group, self.front(0, nonce, self.tick(now), now, self.head()), c.write(), me, random)
    }

    fn boxes_of(&self, c: &Cid) -> Option<Boxes> {
        self.carriers.values().find_map(|k| match k {
            Carrier::Change(x, b) if x == c => Some(b.clone()),
            _ => None,
        })
    }

    /// Sealed for the phone that a member has now.
    fn one(&self, m: &Mid, plain: &[u8], random: Random) -> Option<Carry> {
        let to = self.box_of(m, self.state().member(m)?.generation, None);
        let (group, once) = (&self.chain.group, Pair::new(random));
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
            About::ChangeFor(c, m) => {
                let mut plain = Writer::default();
                let change = Carry::Change(Box::new(self.chain.change(c)?.clone()), self.boxes_of(c));
                self.wrap(&change, me, now, random).write(&mut plain);
                self.wrap(&self.one(m, &plain.0, random)?, me, now, random)
            }
            About::Twin(s, d) => {
                self.logs.get(&(s.by, s.generation))?.twins.iter().find(|t| t.digest == *d)?.signed.clone()
            }
            About::Change(c) => {
                let boxes = self.boxes_of(c);
                self.wrap(&Carry::Change(Box::new(self.chain.change(c)?.clone()), boxes), me, now, random)
            }
            About::Key(e) => {
                let Carrier::Key(k) = self.carriers.get(e)? else { return None };
                self.wrap(&Carry::Key(k.clone()), me, now, random)
            }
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
            let good = if own { j.under.is_some() && j.under == mine.map(|m| m.0) } else { there.is_some() };
            if j.load.is_some() && good {
                i += 1;
                continue;
            }
            let under = match (&j.about, good) {
                (_, true) => j.under,
                (About::Own(_), _) => mine.map(|m| m.0),
                (About::Change(_) | About::ChangeFor(..) | About::Key(_) | About::Sums(..), _) => last,
                _ => None,
            };
            let about = j.about.clone();
            let fits = |u: &Eid| match &about {
                About::Change(c) => self.epoch(u).is_some_and(|e| self.fits_under(e, c)),
                _ => true,
            };
            let load = under.filter(fits).and_then(|_| self.load(&about, me, now, random));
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
        self.try_waits(now, random);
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
    fn tell_late(&mut self, now: u64, only_changes: bool) {
        for m in self.late.iter().filter(|(_, d)| **d <= now).map(|(m, _)| *m).collect::<Vec<_>>() {
            self.late.remove(&m);
            for (about, under) in self.lacks(&m) {
                if !only_changes || matches!(about, About::Change(_) | About::ChangeFor(..)) {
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
                Held { body: vec![0], nonce, clock: self.tick(now), at: now, change: self.head(), again: false },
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
        let needed: HashSet<Cid> = (self.epochs.iter().map(|e| e.roster))
            .chain(self.logs.values().flat_map(|l| l.raw.values().map(|r| r.roster)))
            .collect();
        self.casts.retain(|c, _| needed.contains(c));
        let chain = &self.chain;
        let mut there: HashSet<[u8; 32]> = left.iter().map(|e| named(e)).collect();
        there.extend(self.logs.values().flat_map(|l| l.raw.values().chain(&l.twins).map(|r| named(&r.digest))));
        self.seen.retain(|(what, _), _| there.contains(what) || chain.knows(what));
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
            "member {} of {} key due {:?} wishes {:?} waits {} head {:?} roster {} current {:?} fly {} wants {} epochs {epochs:?} jobs {jobs:?} news {:?} caught {} heard {:?} logs {:?} asks for {:?}",
            self.is_member(),
            self.state().members.len(),
            self.key_due,
            self.wishes.iter().map(|w| (format!("{:.12?}", w.kind), w.made.map(|m| m[0]), w.tries)).collect::<Vec<_>>(),
            self.waits.len(),
            &self.chain.head()[..2],
            self.state().roster[0],
            self.current().map(|e| e.id[0]),
            self.fly.len(),
            self.wants(),
            (self.news_due, self.news_last, self.news_gap),
            self.caught,
            self.heard.iter().map(|(m, h)| (m[0], h.when)).collect::<Vec<_>>(),
            // Of each phone: where its records begin here, how many were shown, and how many there are.
            self.logs.iter().map(|((m, g), l)| (m[0], *g, l.base, l.shown, l.count())).collect::<Vec<_>>(),
            self.bare.iter().map(|(s, since)| (s.by[0], s.generation, s.no, *since)).collect::<Vec<_>>()
        )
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

    /// The next block. It is full of what fits under the same key.
    pub fn next(&mut self, read: Place, me: &Pair, now: u64, random: Random) -> Option<(Tag, Vec<u8>)> {
        self.ready(me, now, random);
        let open = |j: &&Job| !j.todo.is_empty() && j.under.is_some() && j.load.is_some();
        let first = self.jobs.iter().find(open).and_then(|j| j.under);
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
        let group = self.chain.group;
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
        let row = &mut self.epochs[k].rows[i];
        let before = row.tags(AHEAD);
        let block = row.seal(n, &plain, random)?;
        row.used(n, BEHIND);
        let new = row.tags(AHEAD);
        self.tags.retain(|t, _| !before.iter().any(|b| b.0 == *t));
        self.tags.extend(new.into_iter().map(|(t, n)| (t, (eid, i, n))));
        let tag: Tag = block[..16].try_into().expect("16");
        self.fly.push(Fly { tag, sum: hash("block", &[&block]), parts, answer: None });
        self.mark_dirty(&format!("e/{}", hexed(&eid)));
        self.mark_dirty("main");
        Some((tag, block))
    }

    // ---- somebody new -----------------------------------------------------------------------------------

    /// What a new member needs: how the group is, the key of now, and from where on each one's records are for them.
    pub fn welcome(&self, who: &Mid, known: Option<&Cid>, me: &Pair, random: Random) -> Option<Vec<u8>> {
        let e = self.current().filter(|_| self.is_member())?;
        let mut w = Writer::default();
        // The change that brought the key has to be among them.
        let with = match self.carriers.get(&e.id)? {
            Carrier::Change(c, _) => Some(c),
            Carrier::Key(_) => None,
        };
        let known: Vec<Cid> = known.into_iter().chain(with).copied().collect();
        if self.state().member(who).is_none() {
            self.chain.tell_out(who, &self.me, known.first()?, &mut w)?;
            return Some(self.sign_welcome(&w.0, me, random));
        }
        self.chain.tell(16, &known, &mut w)?;
        let doors = &self.doors[self.doors.len().saturating_sub(DOORS_TOLD)..];
        w.byte(doors.len() as u8);
        for d in doors {
            w.raw(&d.0);
            w.raw(&d.1);
        }
        let mut k = Writer::default();
        match self.carriers.get(&e.id)? {
            Carrier::Change(c, b) => {
                k.byte(0);
                k.raw(c);
                b.write(&mut k);
            }
            Carrier::Key(n) => {
                k.byte(1);
                n.write(&mut k);
            }
        }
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
            // Also if it ends before that. The change that ended it could still be lost to another one.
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
            let b = self.boxes.get(&m.id)?;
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
        w.raw(&me.sign(&hash("welcome", &[&self.chain.group, b]), random));
        w.raw(b);
        w.0
    }

    /// Whether this answer says, by the signatures of the changes, that whoever asked isn't in the group any more.
    pub fn is_out(c: &Caller, b: &[u8]) -> bool {
        let Who::Back { by, .. } = &c.who else { return false };
        Told::chain(b, Some(c)).is_some_and(|(chain, _)| chain.state().member(by).is_none())
    }

    /// What has to be known to find the group again: its number, a door, and a change. Both are the last ones that somebody else is sure
    /// to have, because nobody could answer to one that never went out.
    pub fn way_back(&self) -> Option<(Cid, Key, Cid)> {
        let (door, known) = self.back.or_else(|| {
            // Nobody was heard yet. Whoever let us in has what they told us.
            let own = |c: &&Cid| self.chain.state_at(c).is_some_and(|s| s.depth >= self.from);
            let line = self.chain.line();
            Some((self.doors.first()?.1, *line.iter().find(own).unwrap_or(line.last()?)))
        })?;
        Some((self.chain.group, door, known))
    }

    /// Whether at least half of the others were silent for a day. Then we may have no key any more that they have, and each side hears
    /// only itself. The way is one that those know who are silent. Whoever is just away costs the others a knock now and then.
    pub fn is_lost(&self, now: u64) -> Option<(Cid, Key, Cid, Point)> {
        if let Some((since, sure)) = self.out {
            // Somebody else may have changed something at the same moment, so that we are in the group after all, and nobody tells
            // whoever says nothing. So we ask, and once more a day later.
            let due = since + [600, DAY, u64::MAX / 2][usize::from(sure.min(2))];
            let way = self.way_back().filter(|_| self.caught && self.came > 0 && due < now)?;
            return Some((way.0, way.1, way.2, self.boxes.get(&self.me)?.2));
        }
        let mine = self.state().member(&self.me)?;
        let others: Vec<_> = self.state().members.iter().filter(|m| m.id != self.me).collect();
        let since = |m: &super::chain::Member| {
            let known = (m.since.max(mine.since) >> CLOCK_SECOND).max(self.came);
            self.heard.get(&m.id).map_or(known, |h| h.when.max(self.came))
        };
        let silent: Vec<Mid> = others.iter().filter(|m| since(m) + DAY < now).map(|m| m.id).collect();
        if !self.caught || self.came == 0 || silent.is_empty() || silent.len() * 2 < others.len() {
            return None;
        }
        let news = || silent.iter().filter_map(|m| Some(&self.heard.get(m)?.news));
        let has = |d: &Key| news().filter(|n| n.doors.contains(&door_name(d))).count();
        let (group, door, known) = self.way_back()?;
        let best = self.doors.iter().map(|d| (has(&d.1), d.2, d.1)).filter(|d| d.0 > 0).max().map_or(door, |d| d.2);
        let line = self.chain.line();
        let last =
            news().filter_map(|n| self.chain.named(&n.head)).filter_map(|c| line.iter().position(|l| l == c)).max();
        Some((group, best, last.map_or(known, |l| line[l]), self.boxes.get(&self.me)?.2))
    }

    /// If nobody answers whoever stands at the door with this group, maybe those who are left don't know the change that was named. Then one
    /// from before it is named, further back each day, and in the end the last one again. The changes in an answer are only added to ours, so
    /// it doesn't matter who gives it.
    ///
    /// The order of events that it is for: two sides both stand at the door, and each names a change that one other person had confirmed, who
    /// got old notes back since. A storm once ended that way. No test shows that this is needed: the same order made by hand
    /// (`two_find_each_other_though_nobody_else_knows_what_either_names`) comes out well without it too.
    pub fn ask_further(&self, at: &mut Option<(Caller, Key)>, now: u64, random: Random) {
        let Some((c, _)) = at.as_mut().filter(|c| c.0.is_alone(now)) else { return };
        let line = self.chain.line();
        let place = line.iter().position(|l| *l == c.known);
        let Some(to) = place.and_then(|k| k.checked_sub(line.len() - k)) else { return *at = None };
        let door = self.doors.iter().rev().find(|d| line[..=to].contains(&d.0)).map_or(c.door, |d| d.1);
        *c = Caller::new(c.group, door, line[to], c.who.clone(), random);
    }

    /// Whether somebody at the door has confirmed twice, a day apart, that we aren't in the group any more, and nothing has to be told to
    /// those who don't know. After the first time another side of the list could still win, and only we can say again that we leave.
    pub fn is_over(&self) -> bool {
        self.out.is_some_and(|o| o.1 > 1) && self.jobs.is_empty()
    }

    /// Whether whoever stands at the door can go.
    pub fn is_settled(&self, now: u64) -> bool {
        self.among_them() || self.out.is_some_and(|(at, sure)| sure > 1 || (sure == 1 && now <= at + DAY))
    }

    /// Whether every member was heard to know our last change.
    pub fn all_know(&self) -> bool {
        let others = self.state().members.iter().filter(|m| m.id != self.me);
        others.into_iter().all(|m| self.heard.get(&m.id).is_some_and(|h| h.news.head == self.head()))
    }

    /// Notes the way back when somebody was heard.
    fn find_back(&mut self) {
        let line = self.chain.line();
        let place = |c: &Cid| line.iter().position(|l| l == c);
        let others = || self.heard.iter().filter(|h| *h.0 != self.me && self.chain.state().member(h.0).is_some());
        let last = others().filter_map(|(_, h)| place(self.chain.named(&h.news.head)?)).max();
        // Not everybody has every door, for example if they got the change without the key that came with it. So it is the one that most
        // of the others have, and the last of those.
        let has = |d: &Key| others().filter(|h| h.1.news.doors.contains(&door_name(d))).count();
        let door = self.doors.iter().map(|d| (has(&d.1), d.2, d.1)).filter(|d| d.0 > 0).max();
        let new = door.zip(last).map(|(d, l)| (d.2, line[l]));
        if new.is_some() && new != self.back {
            self.back = new;
            self.mark_dirty("main");
        }
    }

    /// The link, for whoever may let people in: the group, its secret, and a change that has to be in any answer.
    pub fn link(&self) -> Option<(Cid, Key, Cid)> {
        self.state().link.map(|l| (self.chain.group, l, *self.chain.head()))
    }

    /// The same phone or a new one comes back with what somebody answered at the door. The old notes, if there are any, know what we wrote.
    pub fn come_back(
        context: &str,
        c: &Caller,
        pair: Pair,
        b: &[u8],
        old: Option<&Group>,
        now: u64,
        random: Random,
    ) -> Option<Group> {
        let Who::Back { by, generation, key, box_key, proof } = &c.who else { return None };
        let t = Told::read(context, by, *generation, b, Some(c))?;
        let last = t.logs.iter().find(|l| l.0 .0 == *by).map_or(0, |l| l.1);
        let mut g = Group::from_told(context, *by, *generation, pair, t, now, random)?;
        let m = g.state().member(by)?.clone();
        g.keep_epoch(Epoch::at_door(&c.group, &c.door, *by, *generation, key, now), None, random, now);
        if m.generation == *generation {
            let no = g.boxes.get(by).map_or(0, |b| b.1) + 1;
            g.boxes.insert(*by, (*generation, no, *box_key));
            g.pairs[0].0 = no;
        } else {
            let (key, box_key, signature) = (*key, *box_key, (*proof)?);
            g.wish(Kind::Phone { key, box_key, signature, upto: last }, now);
            g.logs.insert((*by, *generation), Log::default());
            // The change is the first thing that is shown.
            g.from = g.state().depth + 1;
            (g.noted, g.dos) = (vec![], vec![]);
        }
        if let Some(o) = old {
            let mine = (o.me, o.generation);
            if let Some(l) = o.logs.get(&mine).filter(|l| l.count() >= g.logs.get(&mine).map_or(0, Log::count)) {
                g.dirty.extend(l.raw.values().map(raw_key));
                g.logs.insert(mine, l.clone());
                let open: Vec<u32> = l.raw.iter().filter(|(_, r)| r.at == 0).map(|(n, _)| *n).collect();
                open.into_iter().for_each(|n| g.job(About::Own(n), None));
            }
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
            let (chain, _) = Told::chain(b, Some(c))?;
            for id in chain.line() {
                self.take_change(chain.change(&id)?.clone(), None, now, random);
            }
            if let Some(o) = self.out.as_mut().filter(|_| self.chain.state().member(&self.me).is_none()) {
                (o.0, o.1) = (now, o.1 + 1);
            }
            self.mark_dirty("main");
            self.tell_back(c, &chain, random, now);
            return Some(());
        }
        let context = self.context.clone();
        let t = Told::read(&context, &self.me, self.generation, b, Some(c))?;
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
        for id in t.chain.line() {
            let c = t.chain.change(&id)?.clone();
            self.take_change(c, None, now, random);
        }
        self.doors_told(&t.doors, now);
        let theirs = self.key_told(&t.key, now, random);
        let door = self.tell_back(c, &t.chain, random, now);
        if self.is_member() && !self.copied && self.current().map(|e| e.id) != theirs {
            // Each side has a key that the other one doesn't. A new one that goes through the door is for all.
            self.new_key(door, me, now, random);
        }
        Some(())
    }

    /// The answer shows which changes of ours the others don't have, for example that we have a new phone. They hear them at the door.
    fn tell_back(&mut self, c: &Caller, theirs: &Chain, random: Random, now: u64) -> Option<Eid> {
        let Who::Back { by, generation, key, .. } = &c.who else { return None };
        let e = Epoch::at_door(&c.group, &c.door, *by, *generation, key, now);
        let under = e.id;
        self.keep_epoch(e, None, random, now);
        let first = theirs.state_at(&theirs.line()[0]).map_or(0, |s| s.depth);
        let new = |c: &Cid| !theirs.knows(c) && self.chain.state_at(c).is_some_and(|s| s.depth > first);
        let new: Vec<Cid> = self.chain.line().into_iter().filter(new).collect();
        new.into_iter().take(16).for_each(|c| self.job(About::Change(c), Some(under)));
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
        let mut k = Reader(b);
        let id;
        if k.byte()? == 0 {
            let (c, b) = (k.array()?, Boxes::read(&mut k)?);
            let c = self.chain.change(&c).filter(|c| c.key == b.hash())?.clone();
            id = b.id();
            self.take_change(c, Some(b), now, random);
        } else {
            let note = KeyNote::read(&mut k)?;
            id = note.boxes.id();
            self.take_key(note, now, random);
        }
        Some(id)
    }

    /// Somebody who asked with a link is in.
    pub fn let_in_by(context: &str, c: &Caller, pair: Pair, b: &[u8], now: u64, random: Random) -> Option<Group> {
        let Who::Ask(card) = &c.who else { return None };
        let me = super::chain::mid(&card.owner);
        let g = Group::from_told(context, me, 0, pair, Told::read(context, &me, 0, b, Some(c))?, now, random)?;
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
        let since = t.chain.state().member(&me)?.since;
        let mut g = Group::with(context, me, generation, t.chain, now);
        g.logs.extend(t.logs.into_iter().map(|(k, _, base, sum)| (k, Log::at(base, sum))));
        g.boxes.extend(t.boxes);
        g.boxes.insert(me, (generation, 0, pair.point));
        g.pairs.push((0, pair, now));
        g.doors_told(&t.doors, now);
        // The change that brought us in is the first one that is shown.
        let line = g.chain.line();
        let own = line.iter().filter_map(|c| g.chain.state_at(c)).find(|s| s.clock == since);
        g.from = own.map_or(g.state().depth + 1, |s| s.depth);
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
            ["chain"] => {
                let mut w = Writer::default();
                self.chain.write(&mut w);
                Some(w.0)
            }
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
                match self.carriers.get(&id(k)?)? {
                    Carrier::Change(c, b) => {
                        w.byte(0);
                        w.raw(c);
                        b.write(&mut w);
                    }
                    Carrier::Key(n) => {
                        w.byte(1);
                        n.write(&mut w);
                    }
                }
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
        for n in [self.generation.into(), self.clock, self.from.into(), self.news_clock, self.copied.into()] {
            w.num(n);
        }
        w.byte(self.from_answer.into());
        w.num(self.out.map_or(0, |o| o.0));
        w.byte(self.out.map_or(0, |o| o.1));
        w.bytes(&self.back.map(|b| [b.0, b.1].concat()).unwrap_or_default());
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
            x.kind.write(&mut w);
            w.bytes(x.made.as_ref().map_or(&[], |m| &m[..]));
            w.byte(x.tries);
            w.num(x.since);
        }
        let jobs: Vec<_> = (self.jobs.iter())
            .filter_map(|j| match &j.about {
                About::Change(c) => Some((0, &c[..], j.under?)),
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
            w.raw(&h.change);
            w.byte(h.again.into());
        }
        w.num(self.waits.len() as u64);
        for (c, b) in &self.waits {
            w.bytes(&Carry::Change(Box::new(c.clone()), b.clone()).write());
        }
        w.0
    }

    pub fn open(all: &BTreeMap<String, Vec<u8>>, now: u64) -> Option<Group> {
        let chain = Chain::read(&mut Reader(all.get("chain")?))?;
        let mut r = Reader(all.get("main")?);
        let context = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        let (me, generation) = (r.array()?, num(&mut r)?);
        let mut g = Group::with(&context, me, generation, chain, now);
        g.dirty.clear();
        (g.clock, g.from, g.news_clock, g.copied) = (r.num()?, num(&mut r)?, r.num()?, r.num()? == 1);
        g.from_answer = r.byte()? == 1;
        g.out = Some((r.num()?, r.byte()?)).filter(|o| o.0 > 0);
        let mut b = Reader(r.bytes()?);
        g.back = b.array().zip(b.array());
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
            let (kind, made) = (Kind::read(&mut r)?, r.bytes()?.try_into().ok());
            g.wishes.push(Wish { kind, made, tries: r.byte()?, since: r.num()? });
        }
        for _ in 0..r.num()? {
            let about = if r.byte()? == 0 { About::Change(r.array()?) } else { About::Key(r.array()?) };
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
                change: r.array()?,
                again: r.byte()? != 0,
            });
        }
        for _ in 0..r.num()? {
            if let Carry::Change(c, b) = Carry::read(r.bytes()?)? {
                g.waits.push((*c, b));
            }
        }
        for (k, v) in all {
            let (parts, mut r) = (k.split('/').collect::<Vec<_>>(), Reader(v));
            match parts[..] {
                ["e", _] => g.epochs.push(Epoch::read(v)?),
                ["k", _] => {
                    let c = match r.byte()? {
                        0 => Carrier::Change(r.array()?, Boxes::read(&mut r)?),
                        _ => Carrier::Key(KeyNote::read(&mut r)?),
                    };
                    let id = match &c {
                        Carrier::Change(_, b) => b.id(),
                        Carrier::Key(n) => n.boxes.id(),
                    };
                    g.carriers.insert(id, c);
                }
                ["parts"] => {
                    while !r.is_empty() {
                        let (at, p) = (r.num()?, Part::read(&mut r)?);
                        g.parts.insert(p.digest(&g.chain.group), (p, at));
                    }
                }
                ["r", ..] => {
                    let (digest, roster, at, flags) = (r.array()?, r.array()?, r.num()?, r.byte()?);
                    let stub = flags & 1 == 1;
                    let raw = Raw { digest, roster, at, stub, signed: Signed::read(&mut r)? };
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
