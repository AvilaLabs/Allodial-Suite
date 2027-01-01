//! Everything one phone knows, and what it does with what it reads. There is no network and no disk in here. The
//! program around it asks what to read and what to put, and writes `changes` down before anything goes out.

use crate::bell::{is_fresh, Rang};
use crate::change::{aside_key, Aside, Attached};
use crate::crowd::{is_group, Among, Crowd, GROUP_PARTS};
use crate::device::{Answer, Request};
use crate::games::{self, Begins, Play, Sent, Start, Taken};
use crate::group::list::{may, PICTURE_MOST};
use crate::hello::{self, hear, say, To};
use crate::invite::{self, commit, Invitation, Mine, Server};
use crate::kin::{self, Checked, Kin, List, Owners, Person};
use crate::knock::{self, Knocks};
use crate::pool::{day_of, Place, Pool, BACK, DAY};
use crate::prove;
use crate::ratchet::Tag;
use crate::rows::{Both, BOTH};
use crate::seal::{hash, open, pad, seal, unpad, Key, Pair, Point, Random};
use crate::talk::{Session, Waiting};
use crate::tree::{renews, Branch, Owner as _, Renewal, Watch, CHAT, SEAL};
use crate::what::{
    clean, move_read, move_write, File, Id, Record, What, NAME_MOST, PARTS_MOST, RECORD_MOST, TEXT_MOST, WAY_MOST,
};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use suite_core::crypto::{open_piece, piece_name, seal_piece, BLOCK, PIECE_LARGE, PIECE_ROOM, PIECE_SMALL};
use suite_core::host::{Blocks, Name, Put, Sheet};
use suite_core::keys::WALLETS;
use suite_core::wire::{Reader, Writer};

const INVITATION_DAYS: u64 = 14;
/// The most names that the key app takes for one approval.
const NAMES_AT_ONCE: usize = 128;
/// Tags for a first word, of which one is taken at random each time.
const SLOTS: u8 = 8;
/// Files of up to this many parts are announced, so that everybody fetches them.
pub const COMMON: usize = 4;
/// How much is fetched in a day because somebody announced it.
const COMMON_DAY: usize = 64 << 20;
/// So many parts wait for the next days.
const LATER_MOST: usize = 256;
const SPARE: usize = 32;
/// How long a new key of somebody may wait for its row, and how much of what it says is kept meanwhile.
const COMING_DAYS: u64 = 14;
/// The last byte of a hello to a key that isn't taken yet. Whoever hears it sends their row before anything else.
const ASKS: u8 = 1;
const EARLY_MOST: usize = 256 * 1024;
/// So many pieces that couldn't be fetched are kept in mind, how long it takes at most until one of them is asked for again, and when
/// that ends.
const LATE: usize = 64;
const LATE_MOST: u64 = 3600;
const LATE_ENDS: u64 = 3 * 86400;
/// How long it takes at most until a file that couldn't go is tried again.
const HELD_MOST: u64 = 600;
/// Of so many games the moves are sent again if the other side has lost something.
const REMIND_MOST: usize = 12;
const OVER_CALL: usize = 16;
/// The parts of a file under their names, as they are kept and as the host gets them.
pub type Sealed = Vec<(Name, Vec<u8>)>;
/// The effect under which nothing is seen before somebody rubs over it.
pub const HIDDEN: u8 = 4;
/// So many files can be put to one message.
pub const TRAY_MOST: usize = 20;
/// All of them have to fit into one book, as if each had replaced their key.
pub(crate) const CONTACTS_MOST: usize = 128;
/// The number of the notes to oneself. The others count up from 1 and never get there, and a contact keeps its number, so this alone
/// says which kind it is. It fits into 31 bits, for the app.
pub const SELF: u32 = 0x7fff_ffff;
/// Lamport's clock counts 1024 for a second and starts from the host's time. So messages stay in order even if one side has
/// lost what it counted. Somebody else's clock can't push ours further than a quarter of an hour.
const CLOCK_SECOND: u32 = 10;
const CLOCK_JUMP: u64 = 900 << CLOCK_SECOND;

#[derive(Clone)]
pub(crate) struct Me {
    pub name: String,
    /// The owner keys for each app, Messages first.
    pub watches: [Watch; 3],
    pub branch: Branch,
    pub generation: u32,
    /// The generation before, on a phone that replaced another. Only somebody else's new phone may still use it.
    pub old: Option<Branch>,
    pub seal: Point,
    pub seal_generation: u32,
    /// Mean time between two blocks, in seconds.
    pub pace: u64,
    pub next_contact: u32,
    /// Messages older than this many days are sealed. 0 is never.
    pub seal_days: u32,
}

/// What a proof came to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Proof {
    #[default]
    Open,
    /// Their phone says that they refused. Nobody signed that.
    No,
    /// There was a signature and it doesn't fit.
    Wrong,
    Proven,
}

/// Lines that only this phone writes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Note {
    /// Something was sent before the next message that never came here.
    Gap,
    /// They have a new phone, and their device signed for it.
    NewPhone,
    /// We have a new phone. What came before is on the old one.
    Restored,
    /// A message that couldn't be sent, because it was only on the copy that is gone.
    Again,
    /// In a group: there was a message, and nobody has its text any more.
    Missed,
    /// In a group: there was something, and somebody says that it was deleted before it came here.
    Erased,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    Said(What),
    Note(Note),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub id: Id,
    pub no: u64,
    pub before: u64,
    pub clock: u64,
    /// When it was written, by the writer's clock.
    pub at: u64,
    /// When it came here.
    pub taken: u64,
    pub mine: bool,
    pub body: Body,
    /// Reactions, mine and theirs.
    pub marks: [String; 2],
    pub gone_at: Option<u64>,
    pub proof: Proof,
    pub proof_at: u64,
    pub signature: Option<[u8; 64]>,
    pub play: Option<Box<Play>>,
    /// A file whose parts aren't all at the host yet.
    pub draft: bool,
    /// You asked for this file although it is a large one.
    pub wanted: bool,
    /// What it was changed to, and when. The first text stays in `body`.
    pub edits: Vec<(u64, String)>,
    /// Its effect has been seen here.
    pub played: bool,
    /// In a group: who wrote it, and what the others did with it.
    pub among: Option<Box<Among>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    /// Not at the host yet.
    OnItsWay,
    AtHost,
    /// The other phone has written it down.
    Arrived,
    /// It is theirs.
    Theirs,
}

/// How far things are with somebody.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Standing {
    /// Nobody has answered the invitation.
    Invited,
    /// We answered, and they haven't.
    Answered,
    /// Somebody else answered the invitation first.
    Used,
    Expired,
    /// A new phone that hasn't told them yet, since the device has to sign first.
    NeedsDevice,
    Connected,
    /// Somebody else writes with our key.
    Copied,
    /// There is nobody else. These are the notes to oneself, which never leave the phone.
    Alone,
    /// A group that we are in.
    Group,
    /// We said yes, or have a new phone, and nobody has let us in yet.
    Waiting,
    /// We were in this group and aren't any more.
    Out,
}

pub struct Contact {
    pub n: u32,
    /// What we call them.
    pub name: String,
    /// What they call themselves.
    pub their_name: String,
    /// The picture that they chose for themselves.
    pub(crate) their_face: Vec<u8>,
    /// The name of our keys for them.
    pub context: String,
    /// Whether we were the one who invited.
    first: bool,
    /// Kept until the invitation is over.
    mine: Option<Mine>,
    since: u64,
    pub(crate) theirs: Option<Point>,
    pub(crate) their_generation: u32,
    pub(crate) their_context: String,
    /// Their owner key in Messages, or a hash of all of them if they have `many` seeds. This version can't check those.
    pub(crate) owner: Option<Point>,
    pub many: bool,
    /// A number of our own for this person, by which our other apps know them.
    pub person: [u8; 16],
    /// The mark of their owner keys, from the first day. The keys themselves are missing on a new phone until they come again.
    pub(crate) mark: Key,
    pub(crate) list: Vec<u8>,
    /// What came again was something else.
    pub strange: bool,
    /// A new phone of theirs says hello in a way that only a later version knows.
    pub newer: bool,
    /// The signature for their present key, if it isn't the first one.
    pub(crate) replaced: Option<Renewal>,
    pub(crate) pair: Key,
    /// The invitation we answer, until they reply.
    answering: Option<Invitation>,
    /// What the invitation we answered committed to.
    committed: [u8; 16],
    /// The number in our answer.
    number: [u8; 16],
    /// What the second code says, which the one who answered shows. And the one we scanned, as the one who invited.
    second_code: [u8; 16],
    scanned: Option<[u8; 16]>,
    /// They met, and this phone scanned the other one.
    pub met: bool,
    words_key: Key,
    pub words: Option<[&'static str; 4]>,
    pub compared: bool,
    /// Somebody else has answered the same invitation.
    pub second: bool,
    used: bool,
    pub copied: bool,
    heard: u64,
    said: u64,
    /// When to say hello next, and how long to wait after it.
    hello: Option<(u64, u64)>,
    /// Our owner keys' signatures for our present key, if this phone replaced another. Every hello has the first one, since somebody whose notes
    /// were set back doesn't know the key any more, and whoever asks gets both.
    pub(crate) moved: Option<Both>,
    /// Their new key, as long as only a hello speaks for it.
    coming: Option<Box<Coming>>,
    /// The rows that are written down. They are long and hardly ever change, so each has a note of its own.
    rows_kept: BTreeMap<String, (Point, u32)>,
    pub(crate) needs_device: bool,
    hellos: Vec<Tag>,
    pub(crate) session: Option<Session>,
    pub(crate) queue: VecDeque<Waiting>,
    sent_no: u64,
    pub(crate) confirmed: u64,
    pub(crate) got_no: u64,
    /// From where on we asked for everything again, because something was missing after it.
    asked: Option<u64>,
    /// This phone is new and hasn't had anything from them. That something is missing before the first, goes without saying.
    unheard: bool,
    pub(crate) clock: u64,
    pub log: BTreeMap<(u64, Id), Entry>,
    pub(crate) find: HashMap<Id, u64>,
    pub unread: u32,
    pub(crate) served: u64,
    /// When their owner key came, for the address book.
    pub(crate) added: u64,
    /// Since the program started: which messages changed at which version, and which went away. The last number is up to
    /// where that isn't known any more.
    pub(crate) touched: HashMap<Id, u64>,
    pub(crate) lifted: (VecDeque<(u64, Id)>, u64),
    /// For each kind of game: how often they won, how often we did, and how often nobody.
    pub score: BTreeMap<u8, [u64; 3]>,
    /// What they and we said about other apps.
    pub kin: Kin,
    /// What makes it a group.
    pub crowd: Option<Box<Crowd>>,
}

/// A key that says it is their new one. Its hello has room for the signature on the curve alone. So the old key and its session stay as they
/// are until the row is here that both owner keys have signed. Over the session with the new one goes nothing but the rows, and whatever comes
/// too early waits.
struct Coming {
    key: Point,
    generation: u32,
    renewal: Renewal,
    /// The time in their hello, and up to where they have ours.
    counter: u64,
    got: u64,
    since: u64,
    session: Option<Session>,
    queue: VecDeque<Waiting>,
    early: Vec<Vec<u8>>,
    /// They don't know our new key either, so we say hello to theirs. That takes turns with the old one, or a false one could keep us from it.
    turn: bool,
    /// When something last came over the session.
    heard: u64,
}

impl Coming {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.key);
        w.raw(&self.renewal);
        [self.generation.into(), self.counter, self.got, self.since, self.turn.into(), self.heard]
            .iter()
            .for_each(|n| w.num(*n));
        w.num(self.queue.len() as u64);
        for q in &self.queue {
            w.bytes(&q.bytes);
        }
        w.num(self.early.len() as u64);
        self.early.iter().for_each(|b| w.bytes(b));
        w.byte(self.session.is_some().into());
        if let Some(s) = &self.session {
            s.write(&mut w);
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Coming> {
        let mut r = Reader(b);
        let (key, renewal, generation) = (r.array()?, r.array()?, r.num()?.try_into().ok()?);
        let (counter, got, since, turn, heard) = (r.num()?, r.num()?, r.num()?, r.num()? == 1, r.num()?);
        let queue =
            (0..r.num()?).map(|_| Some(Waiting { no: 0, bytes: r.bytes()?.to_vec() })).collect::<Option<_>>()?;
        let early = (0..r.num()?).map(|_| Some(r.bytes()?.to_vec())).collect::<Option<_>>()?;
        let session = if r.byte()? == 1 { Some(Session::read(&mut r)?) } else { None };
        r.is_empty().then_some(Coming {
            key,
            generation,
            renewal,
            counter,
            got,
            since,
            session,
            queue,
            early,
            turn,
            heard,
        })
    }

    /// Whether they have heard us, so that rows can go there.
    fn is_sure(&self) -> bool {
        self.session.as_ref().is_some_and(|s| s.sure)
    }

    fn wants(&self) -> bool {
        self.session.as_ref().is_some_and(|s| s.sure && s.wants(&self.queue))
    }
}

/// A record that only concerns the session.
fn aside(what: What) -> Waiting {
    Waiting::new(0, &Record { id: [0; 16], no: 0, before: 0, clock: 0, at: 0, what }.write())
}

/// Something that didn't work, since when, and when it is tried again. The longer it has gone on, the longer it waits.
#[derive(Clone, Copy)]
pub(crate) struct Trouble {
    since: u64,
    next: u64,
}

impl Trouble {
    fn again(before: Option<&Trouble>, now: u64, most: u64) -> Trouble {
        let since = before.map_or(now, |t| t.since).min(now);
        Trouble { since, next: now + (now - since).clamp(2, most) }
    }
}

struct Pending {
    tag: Tag,
    block: Vec<u8>,
}

pub struct Phone {
    pub(crate) me: Me,
    /// The picture that our contacts see, and when we last saved it with our name. 0 is never.
    face: Vec<u8>,
    saved: u64,
    /// What an invitation says about our server. It isn't written down, since the program sets it at each start.
    pub server: Server,
    pub(crate) pool: Pool,
    pub contacts: Vec<Contact>,
    pending: Option<Pending>,
    /// Blocks that belong to no session.
    loose: VecDeque<Vec<u8>>,
    /// Files whose record is on its way, to be announced when it is at the host.
    announce: Vec<(u32, u64, Vec<Name>)>,
    fetch: VecDeque<Name>,
    /// Pieces that the host couldn't give. They are asked for again later, and hold up nothing meanwhile. After a restart it is right away.
    /// Whether they are for us makes no difference, or the host could tell.
    late: BTreeMap<Name, Trouble>,
    /// Files that couldn't go to the host. The others go past them.
    held: BTreeMap<Id, Trouble>,
    pub(crate) book_late: Option<Trouble>,
    /// The time at the host when it was last read.
    clock: u64,
    fetched: (u64, usize),
    /// Announced on a day on which no more was fetched.
    later: VecDeque<Name>,
    spare: VecDeque<(Name, Vec<u8>)>,
    /// The pieces that are on this phone.
    pieces: HashSet<Name>,
    /// Everything was read once since the program started.
    pub(crate) caught: bool,
    /// The names of first words, for a day.
    tags: HashMap<Tag, (usize, Word)>,
    tags_for: Option<u64>,
    pub(crate) changed: BTreeMap<String, Option<Vec<u8>>>,
    /// Moves that were just made, for a call to carry beside the conversation. Not kept.
    over_call: Vec<(u32, Vec<u8>)>,
    pub(crate) dirty: BTreeSet<u32>,
    pub(crate) me_dirty: bool,
    pool_kept: Place,
    turns: u64,
    /// Goes up whenever something changes that can be seen.
    pub version: u64,
    pub(crate) old: BTreeMap<String, Vec<u8>>,
    pub(crate) asides: BTreeMap<u32, Aside>,
    /// Old messages that the device has opened, and until when they are shown.
    pub shown: Vec<(u32, Entry)>,
    pub(crate) shown_until: u64,
    /// The version at which they were opened or closed.
    pub(crate) shown_since: u64,
    pub(crate) sealed_day: u64,
    pub(crate) alone_day: u64,
    /// The hours of the last book that is there, and of the last one that somebody else had written.
    pub(crate) book_slot: u64,
    pub(crate) book_tried: u64,
    /// Who called and wasn't told to the program yet.
    pub(crate) rang: Vec<Rang>,
    /// The last calls that came in.
    pub(crate) rung: std::collections::VecDeque<Id>,
    pub(crate) knocks: Knocks,
    /// The hours of the last second page of the book.
    pub(crate) page_slot: u64,
    pub(crate) page_tried: u64,
    /// Which groups are in the last second page that is there, and by which way.
    pub(crate) paged: HashSet<Key>,
}

#[derive(Clone, Copy, PartialEq)]
enum Word {
    /// An answer to an invitation of ours.
    Answer,
    Theirs,
    /// One that we may have said.
    Ours,
}

/// What goes with a message.
#[derive(Clone, Copy, Default)]
pub struct How {
    pub reply: Option<Id>,
    pub effect: u8,
    /// Seconds after arrival, or 0 to stay.
    pub gone: u32,
}

pub type Problem = &'static str;

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn contact_key(n: u32) -> String {
    format!("c/{n:08x}")
}

fn face_key(n: u32) -> String {
    format!("f/{n:08x}")
}

pub fn piece_key(name: &Name) -> String {
    format!("p/{}", hexed(name))
}

/// What is written to a file. It can be nothing.
fn words(text: &str) -> Result<String, Problem> {
    let text = clean(text.trim_end(), true);
    if text.len() > TEXT_MOST {
        return Err("This message is too long. Send it as a file instead.");
    }
    Ok(text)
}

fn word_tag(secret: &Key, from_first: bool, day: u64, slot: u8) -> Tag {
    hash("word-tag", &[secret, &[from_first.into()], &day.to_be_bytes(), &[slot]])[..16].try_into().expect("16")
}

fn notice_tag(salt: &[u8]) -> [u8; 16] {
    hash("notice-tag", &[salt])[..16].try_into().expect("16")
}

fn context_for(name: &str, random: Random) -> String {
    let simple: String = prove::plain(name)
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .take(30)
        .collect();
    let simple = simple.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    let mut b = [0; 8];
    random(&mut b);
    let end: String = b.iter().map(|x| char::from(b"abcdefghjkmnpqrstuvwxyz023456789"[usize::from(x & 31)])).collect();
    if simple.is_empty() {
        format!("chat/{end}")
    } else {
        format!("chat/{simple}/{end}")
    }
}

impl Entry {
    pub(crate) fn new(r: &Record, mine: bool, now: u64) -> Entry {
        Entry {
            id: r.id,
            no: r.no,
            before: r.before,
            clock: r.clock,
            at: r.at,
            taken: now,
            mine,
            body: Body::Said(r.what.clone()),
            marks: Default::default(),
            gone_at: None,
            proof: Proof::Open,
            proof_at: 0,
            signature: None,
            play: match &r.what {
                What::Game(s) => Some(Box::new(Play::new(*s, r.at, r.clock))),
                _ => None,
            },
            draft: false,
            wanted: false,
            edits: vec![],
            played: false,
            among: None,
        }
    }

    pub fn what(&self) -> Option<&What> {
        match &self.body {
            Body::Said(w) => Some(w),
            Body::Note(_) => None,
        }
    }

    pub fn file(&self) -> Option<&File> {
        match self.what() {
            Some(What::File { file, .. }) => Some(file),
            _ => None,
        }
    }

    /// Which side of a game is ours: 0 if we started it.
    pub fn side(&self) -> usize {
        usize::from(!self.mine)
    }

    /// When it came, or for a game, when somebody last did something in it.
    pub fn touched(&self) -> u64 {
        self.play.as_ref().map_or(self.taken, |p| p.at.max(self.taken))
    }

    /// Where it belongs in the conversation. A game goes along with its last move.
    pub fn place(&self) -> (u64, Id) {
        (self.play.as_ref().map_or(self.clock, |p| p.clock.max(self.clock)), self.id)
    }

    pub(crate) fn gone_after(&self) -> u32 {
        match self.what() {
            Some(What::Text { gone, .. } | What::File { gone, .. }) => *gone,
            _ => 0,
        }
    }

    fn record(&self) -> Option<Record> {
        let what = self.what()?.clone();
        Some(Record { id: self.id, no: self.no, before: self.before, clock: self.clock, at: self.at, what })
    }

    pub(crate) fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(self.mine.into());
        match &self.body {
            Body::Said(_) => {
                w.byte(0);
                w.bytes(&self.record().expect("said").write());
            }
            Body::Note(n) => {
                w.byte(1 + *n as u8);
                let r =
                    Record { id: self.id, no: 0, before: 0, clock: self.clock, at: self.at, what: What::Unknown(0) };
                w.bytes(&r.write());
            }
        }
        w.num(self.taken);
        self.marks.iter().for_each(|m| w.bytes(m.as_bytes()));
        w.num(self.gone_at.map_or(0, |g| g + 1));
        w.byte(self.proof as u8);
        w.num(self.proof_at);
        w.bytes(self.signature.as_ref().map_or(&[], |s| &s[..]));
        w.bytes(&self.play.as_ref().map(|p| p.write()).unwrap_or_default());
        w.byte(u8::from(self.draft) << 1 | u8::from(self.wanted) << 2 | u8::from(self.among.is_some()) << 3);
        if let Some(a) = &self.among {
            w.bytes(&a.write());
        }
        if self.played || !self.edits.is_empty() {
            w.byte(self.played.into());
            for (at, text) in &self.edits {
                w.num(*at);
                w.bytes(text.as_bytes());
            }
        }
        w.0
    }

    pub(crate) fn read(b: &[u8]) -> Option<Entry> {
        let mut r = Reader(b);
        let (mine, kind) = (r.byte()? == 1, r.byte()?);
        let record = Record::read(r.bytes()?)?;
        let mut e = Entry::new(&record, mine, r.num()?);
        e.body = match kind {
            0 => e.body,
            1 => Body::Note(Note::Gap),
            2 => Body::Note(Note::NewPhone),
            3 => Body::Note(Note::Restored),
            4 => Body::Note(Note::Again),
            5 => Body::Note(Note::Missed),
            _ => Body::Note(Note::Erased),
        };
        for m in &mut e.marks {
            *m = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        }
        e.gone_at = r.num()?.checked_sub(1);
        e.proof = [Proof::Open, Proof::No, Proof::Wrong, Proof::Proven][usize::from(r.byte()?.min(3))];
        e.proof_at = r.num()?;
        e.signature = r.bytes()?.try_into().ok();
        let play = r.bytes()?;
        if let Some(What::Game(s)) = e.what() {
            e.play = Some(Box::new(Play::read(*s, play)?));
        }
        let flags = r.byte()?;
        (e.draft, e.wanted) = (flags & 2 != 0, flags & 4 != 0);
        if flags & 8 != 0 {
            e.among = Some(Box::new(Among::read(r.bytes()?)?));
        }
        // Notes of the first version end here.
        e.played = r.byte().unwrap_or_default() == 1;
        while !r.is_empty() {
            e.edits.push((r.num()?, String::from_utf8(r.bytes()?.to_vec()).ok()?));
        }
        Some(e)
    }
}

impl Contact {
    pub(crate) fn new(n: u32, name: &str, context: String, first: bool, now: u64) -> Contact {
        Contact {
            n,
            name: clean(name, false).chars().take(NAME_MOST / 4).collect(),
            their_name: String::new(),
            their_face: vec![],
            context,
            first,
            mine: None,
            since: now,
            theirs: None,
            their_generation: 0,
            their_context: String::new(),
            owner: None,
            many: false,
            person: [0; 16],
            mark: [0; 32],
            list: vec![],
            strange: false,
            newer: false,
            replaced: None,
            pair: [0; 32],
            answering: None,
            committed: [0; 16],
            number: [0; 16],
            second_code: [0; 16],
            scanned: None,
            met: false,
            words_key: [0; 32],
            words: None,
            compared: false,
            second: false,
            used: false,
            copied: false,
            heard: 0,
            said: 0,
            hello: None,
            moved: None,
            coming: None,
            rows_kept: BTreeMap::new(),
            needs_device: false,
            hellos: vec![],
            session: None,
            queue: VecDeque::new(),
            sent_no: 0,
            confirmed: 0,
            got_no: 0,
            asked: None,
            unheard: false,
            clock: 0,
            log: BTreeMap::new(),
            find: HashMap::new(),
            unread: 0,
            served: 0,
            added: 0,
            touched: HashMap::new(),
            lifted: (VecDeque::new(), 0),
            score: BTreeMap::new(),
            kin: Kin::default(),
            crowd: None,
        }
    }

    /// Notes to oneself. There are no keys, so there is nothing that anybody could answer, and nothing to say it with.
    fn alone(now: u64) -> Contact {
        Contact::new(SELF, "Note to self", String::new(), false, now)
    }

    pub fn is_alone(&self) -> bool {
        self.n == SELF
    }

    /// Whether something was ever written here, also if it is gone by now.
    pub fn begun(&self) -> bool {
        self.clock > 0
    }

    /// The two understand each other, and nothing has to be put right first.
    /// The device hasn't signed for our key here yet.
    pub fn needs_signing(&self) -> bool {
        self.needs_device
    }

    pub(crate) fn can_talk(&self) -> bool {
        let sure = self.session.as_ref().is_some_and(|s| s.sure);
        self.standing() == Standing::Connected && sure && self.hello.is_none()
    }

    pub fn standing(&self) -> Standing {
        if self.is_alone() {
            Standing::Alone
        } else if let Some(w) = &self.crowd {
            w.standing(self.needs_device)
        } else if self.used {
            Standing::Used
        } else if self.copied {
            Standing::Copied
        } else if self.needs_device {
            Standing::NeedsDevice
        } else if self.theirs.is_none() {
            if self.mine.is_some() {
                Standing::Invited
            } else {
                Standing::Expired
            }
        } else if self.answering.is_some() {
            Standing::Answered
        } else {
            Standing::Connected
        }
    }

    pub fn entry(&self, id: &Id) -> Option<&Entry> {
        self.log.get(&(*self.find.get(id)?, *id))
    }

    pub(crate) fn entry_mut(&mut self, id: &Id) -> Option<&mut Entry> {
        self.log.get_mut(&(*self.find.get(id)?, *id))
    }

    pub(crate) fn tick(&self, now: u64) -> u64 {
        let theirs = self.crowd.as_ref().map_or(0, |w| w.clock(now));
        (self.clock + 1).max(now << CLOCK_SECOND).max(theirs)
    }

    /// When it came, if that was long after the time it claims or the place it took.
    pub fn late(&self, e: &Entry) -> Option<u64> {
        let said = e.at.min(e.clock >> CLOCK_SECOND);
        (!e.mine && matches!(e.body, Body::Said(_)) && e.taken > said + 600).then_some(e.taken)
    }

    pub(crate) fn settled(&self, e: &Entry) -> bool {
        if let Some(w) = &self.crowd {
            return !e.draft && w.at_host(e);
        }
        !e.draft && (!e.mine || e.no <= self.confirmed)
    }

    /// Up to which of our records the other phone has everything, and up to which the host does.
    pub fn reached(&self) -> (u64, u64) {
        let s = self.session.as_ref().filter(|s| s.sure);
        (self.confirmed, s.and_then(|s| s.host_has(&self.queue)).unwrap_or(0).max(self.confirmed))
    }

    pub fn state(&self, e: &Entry) -> State {
        if !e.mine {
            State::Theirs
        } else if e.draft {
            State::OnItsWay
        } else if let Some(w) = &self.crowd {
            w.state(e)
        } else if e.no <= self.confirmed {
            State::Arrived
        } else if self.session.as_ref().is_some_and(|s| s.sure && s.reached(&self.queue, e.no)) {
            State::AtHost
        } else {
            State::OnItsWay
        }
    }

    /// For tests: how the session stands.
    pub fn inside(&self) -> String {
        let s = self.session.as_ref().map(|s| (s.sure, s.owe, s.wants(&self.queue)));
        let (q, h, m) = (self.queue.len(), self.hello, (self.needs_device, self.moved.is_some()));
        format!(
            "session {s:?} queue {q} hello {h:?} device {m:?} heard {} said {} first {}",
            self.heard, self.said, self.first
        )
    }

    /// The code that the one who scanned shows to the one who invited.
    pub fn confirm_code(&self) -> Option<String> {
        (!self.first && self.second_code != [0; 16]).then(|| invite::confirm(&self.second_code))
    }

    pub(crate) fn entry_key(&self, id: &Id) -> String {
        format!("e/{:08x}/{}", self.n, hexed(id))
    }

    fn requeue(&mut self, after: u64) {
        self.queue.retain(|w| w.no > 0);
        let waiting: HashSet<u64> = self.queue.iter().map(|w| w.no).collect();
        let lost = self.log.values().filter(|e| e.mine && !e.draft && e.no > after && e.no <= self.confirmed);
        let mut all: Vec<Waiting> = lost
            .filter(|e| !waiting.contains(&e.no))
            .filter_map(|e| Some(Waiting::new(e.no, &e.record()?.write())))
            .collect();
        self.confirmed = self.confirmed.min(after);
        all.extend(self.queue.drain(..));
        all.sort_by_key(|w| w.no);
        self.queue = all.into();
    }

    /// All rows of this contact, each with the name of its note: ours in Messages, and both sides' in the other apps.
    fn rows(&self) -> Vec<(String, &Both)> {
        let own = self.moved.iter().map(|b| ("own".to_string(), b));
        own.chain(self.kin.long()).collect()
    }

    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.num(self.n.into());
        for s in [&self.name, &self.their_name, &self.context, &self.their_context] {
            w.bytes(s.as_bytes());
        }
        let flags = [
            self.first,
            self.met,
            self.compared,
            self.second,
            self.used,
            self.copied,
            self.needs_device,
            self.words.is_some(),
        ];
        w.byte(flags.iter().enumerate().map(|(i, f)| u8::from(*f) << i).sum());
        let more = [self.many, self.strange, self.newer, self.unheard];
        w.byte(more.iter().enumerate().map(|(i, f)| u8::from(*f) << i).sum());
        w.raw(&self.person);
        w.raw(&self.mark);
        w.bytes(&self.list);
        let mine = self.mine.as_ref().map(|m| [&m.server[..], &m.secret, &m.once.secret(), &m.number].concat());
        w.bytes(&mine.unwrap_or_default());
        w.bytes(self.theirs.as_ref().map_or(&[], |p| &p[..]));
        w.bytes(self.owner.as_ref().map_or(&[], |p| &p[..]));
        w.bytes(self.replaced.as_ref().map_or(&[], |p| &p[..]));
        w.raw(&self.pair);
        w.bytes(&self.answering.as_ref().map(Invitation::bytes).unwrap_or_default());
        w.raw(&self.committed);
        w.raw(&self.number);
        w.raw(&self.second_code);
        w.bytes(self.scanned.as_ref().map_or(&[], |p| &p[..]));
        w.raw(&self.words_key);
        w.bytes(self.words.map(|x| x.join(" ")).unwrap_or_default().as_bytes());
        w.bytes(&self.coming.as_ref().map(|c| c.write()).unwrap_or_default());
        let (a, b) = self.hello.map_or((0, 0), |(a, b)| (a + 1, b));
        for n in [
            self.since,
            self.their_generation.into(),
            self.heard,
            self.said,
            a,
            b,
            self.sent_no,
            self.confirmed,
            self.got_no,
            self.clock,
            self.unread.into(),
            self.added,
        ] {
            w.num(n);
        }
        w.num(self.hellos.len() as u64);
        self.hellos.iter().for_each(|t| w.raw(t));
        w.num(self.queue.len() as u64);
        for q in &self.queue {
            w.num(q.no);
            w.bytes(&q.bytes);
        }
        w.byte(self.session.is_some().into());
        if let Some(s) = &self.session {
            s.write(&mut w);
        }
        w.bytes(&if self.kin.is_empty() { vec![] } else { self.kin.write() });
        for (kind, score) in &self.score {
            w.byte(*kind);
            score.iter().for_each(|n| w.num(*n));
        }
        w.0
    }

    fn read(b: &[u8]) -> Option<Contact> {
        let mut r = Reader(b);
        let n = r.num()?.try_into().ok()?;
        let mut text = || String::from_utf8(r.bytes()?.to_vec()).ok();
        let (name, their_name, context, their_context) = (text()?, text()?, text()?, text()?);
        let flags = r.byte()?;
        let flag = |i: u8| flags >> i & 1 == 1;
        let mut c = Contact::new(n, "", context, flag(0), 0);
        (c.name, c.their_name, c.their_context) = (name, their_name, their_context);
        (c.met, c.compared, c.second, c.used, c.copied, c.needs_device) =
            (flag(1), flag(2), flag(3), flag(4), flag(5), flag(6));
        let more = r.byte()?;
        (c.many, c.strange, c.newer, c.unheard) = (more & 1 != 0, more & 2 != 0, more & 4 != 0, more & 8 != 0);
        (c.person, c.mark, c.list) = (r.array()?, r.array()?, r.bytes()?.to_vec());
        let mut m = Reader(r.bytes()?);
        if !m.is_empty() {
            c.mine = Some(Mine {
                server: m.array()?,
                secret: m.array()?,
                once: Pair::from(&m.array()?)?,
                number: m.array()?,
            });
        }
        c.theirs = r.bytes()?.try_into().ok();
        c.owner = r.bytes()?.try_into().ok();
        c.replaced = r.bytes()?.try_into().ok();
        c.pair = r.array()?;
        let i = r.bytes()?;
        if !i.is_empty() {
            c.answering = Some(Invitation::kept(i)?);
        }
        (c.committed, c.number, c.second_code) = (r.array()?, r.array()?, r.array()?);
        c.scanned = r.bytes()?.try_into().ok();
        c.words_key = r.array()?;
        let words = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        c.words = invite::known_words(&words);
        let coming = r.bytes()?;
        if !coming.is_empty() {
            c.coming = Some(Box::new(Coming::read(coming)?));
        }
        c.since = r.num()?;
        c.their_generation = r.num()?.try_into().ok()?;
        (c.heard, c.said) = (r.num()?, r.num()?);
        let (a, b) = (r.num()?, r.num()?);
        c.hello = a.checked_sub(1).map(|a| (a, b));
        (c.sent_no, c.confirmed, c.got_no, c.clock) = (r.num()?, r.num()?, r.num()?, r.num()?);
        (c.unread, c.added) = (r.num()?.try_into().ok()?, r.num()?);
        c.hellos = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        for _ in 0..r.num()? {
            c.queue.push_back(Waiting { no: r.num()?, bytes: r.bytes()?.to_vec() });
        }
        if r.byte()? == 1 {
            c.session = Some(Session::read(&mut r)?);
        }
        let kin = r.bytes()?;
        if !kin.is_empty() {
            c.kin = Kin::read(kin)?;
        }
        while let Some(kind) = r.byte() {
            c.score.insert(kind, [r.num()?, r.num()?, r.num()?]);
        }
        if c.is_alone() {
            // Whatever is written there, no key and no session comes back with it.
            return Some(Contact { clock: c.clock, ..Contact::alone(c.since) });
        }
        Some(c)
    }
}

impl Me {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.bytes(self.name.as_bytes());
        for watch in &self.watches {
            w.raw(&watch.wallet.to_be_bytes());
            w.raw(&watch.key);
            w.raw(&watch.chain);
            w.raw(&watch.hash_owner);
        }
        w.raw(&self.branch.key);
        w.raw(&self.branch.chain);
        w.num(self.generation.into());
        w.byte(self.old.is_some().into());
        if let Some(o) = &self.old {
            w.raw(&o.key);
            w.raw(&o.chain);
        }
        w.raw(&self.seal);
        for n in [self.seal_generation.into(), self.pace, self.next_contact.into(), self.seal_days.into()] {
            w.num(n);
        }
        w.0
    }

    fn read(r: &mut Reader) -> Option<Me> {
        let name = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        let mut watch = || {
            let wallet = u32::from_be_bytes(r.array()?);
            Some(Watch { wallet, key: r.array()?, chain: r.array()?, hash_owner: r.array()? })
        };
        let watches = [watch()?, watch()?, watch()?];
        let branch = Branch { key: r.array()?, chain: r.array()? };
        let generation = r.num()?.try_into().ok()?;
        let old = if r.byte()? == 1 { Some(Branch { key: r.array()?, chain: r.array()? }) } else { None };
        Some(Me {
            name,
            watches,
            branch,
            generation,
            old,
            seal: r.array()?,
            seal_generation: r.num()?.try_into().ok()?,
            pace: r.num()?,
            next_contact: r.num()?.try_into().ok()?,
            seal_days: r.num()?.try_into().ok()?,
        })
    }
}

/// What the device gave when the phone was set up.
pub struct Given {
    /// The owner keys for each app, Messages first.
    pub watches: [Watch; 3],
    pub branch: Branch,
    pub generation: u32,
    pub old: Option<Branch>,
    /// The public key that old messages are sealed for. The app has no use for the private one.
    pub seal: Point,
    pub seal_generation: u32,
}

impl Given {
    /// From a branch of SEAL, as a device gives it.
    pub fn seal(branch: &Branch) -> Point {
        branch.at(OLD_CONTEXT).point
    }

    /// The requests for a first phone. The next ones are for a phone that replaces another.
    pub fn requests(generation: u32, seal_generation: u32) -> Vec<Request> {
        let everyday = [(CHAT, generation), (SEAL, seal_generation)];
        let watches = WALLETS.map(|wallet| Request::Watch { wallet });
        watches
            .into_iter()
            .chain(everyday.map(|(wallet, generation)| Request::Everyday { wallet, generation }))
            .collect()
    }

    /// From the answers to those requests.
    pub fn from(a: &[Answer], generation: u32, seal_generation: u32) -> Option<Given> {
        use Answer::{Everyday, Watch};
        let [Watch(chat), Watch(pay), Watch(file), Everyday(branch), Everyday(seal)] = a else { return None };
        let watches = [chat.clone(), pay.clone(), file.clone()];
        let seal = Given::seal(seal);
        (watches.each_ref().map(|w| w.wallet) == WALLETS).then(|| Given {
            watches,
            branch: branch.clone(),
            generation,
            old: None,
            seal,
            seal_generation,
        })
    }
}

pub(crate) const OLD_CONTEXT: &str = "chat/old";

impl Phone {
    pub fn new(name: &str, given: Given, pace: u64, now: u64) -> Phone {
        let name: String = clean(name, false).chars().take(NAME_MOST / 4).collect();
        let me = Me {
            name,
            watches: given.watches,
            branch: given.branch,
            generation: given.generation,
            old: given.old,
            seal: given.seal,
            seal_generation: given.seal_generation,
            pace,
            next_contact: 1,
            seal_days: 30,
        };
        let mut p = Phone::with(me, Pool::new(now));
        p.me_dirty = true;
        p
    }

    fn with(me: Me, pool: Pool) -> Phone {
        Phone {
            me,
            face: vec![],
            saved: 0,
            server: [0; 8],
            pool_kept: pool.read_to(),
            pool,
            contacts: vec![],
            pending: None,
            loose: VecDeque::new(),
            announce: vec![],
            fetch: VecDeque::new(),
            late: BTreeMap::new(),
            held: BTreeMap::new(),
            book_late: None,
            clock: 0,
            fetched: (0, 0),
            later: VecDeque::new(),
            spare: VecDeque::new(),
            pieces: HashSet::new(),
            caught: false,
            tags: HashMap::new(),
            tags_for: None,
            changed: BTreeMap::new(),
            over_call: vec![],
            dirty: BTreeSet::new(),
            me_dirty: false,
            turns: 0,
            version: 1,
            old: BTreeMap::new(),
            shown: vec![],
            shown_until: 0,
            shown_since: 0,
            asides: BTreeMap::new(),
            sealed_day: 0,
            alone_day: 0,
            book_slot: 0,
            book_tried: 0,
            rang: vec![],
            rung: Default::default(),
            knocks: Knocks::default(),
            page_slot: 0,
            page_tried: 0,
            paged: HashSet::new(),
        }
    }

    /// From what was written down. `there` says whether a piece is here too.
    pub fn open(all: BTreeMap<String, Vec<u8>>, there: &dyn Fn(&str) -> bool) -> Option<Phone> {
        let mut r = Reader(all.get("me")?);
        let me = Me::read(&mut r)?;
        let mut announce = vec![];
        for _ in 0..r.num()? {
            let (n, no, k) = (r.num()?.try_into().ok()?, r.num()?, r.num()?);
            announce.push((n, no, (0..k).map(|_| r.array()).collect::<Option<_>>()?));
        }
        let mut p = Phone::with(me, Pool::read(&mut Reader(all.get("common")?))?);
        p.announce = announce;
        // What was announced is fetched after a restart too, whether or not it is for us. Otherwise the host could tell.
        p.fetch = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        p.later = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        for (k, v) in &all {
            if k.starts_with("c/") {
                p.contacts.push(Contact::read(v)?);
            }
        }
        let mut groups = BTreeMap::new();
        for (k, v) in all {
            if let Some(rest) = k.strip_prefix("e/") {
                let n = u32::from_str_radix(rest.split('/').next()?, 16).ok()?;
                // A contact that was removed takes its messages along, in the same step.
                let c = p.contacts.iter_mut().find(|c| c.n == n)?;
                let e = Entry::read(&v)?;
                c.find.insert(e.id, e.clock);
                c.log.insert((e.clock, e.id), e);
            } else if let Some(rest) = k.strip_prefix("g/") {
                let (n, name) = rest.split_once('/')?;
                groups
                    .entry(u32::from_str_radix(n, 16).ok()?)
                    .or_insert_with(BTreeMap::new)
                    .insert(name.to_string(), v);
            } else if let Some(rest) = k.strip_prefix("r/") {
                let (n, name) = rest.split_once('/')?;
                let (n, b) = (u32::from_str_radix(n, 16).ok()?, Both::read(&v)?);
                let c = p.contacts.iter_mut().find(|c| c.n == n)?;
                c.rows_kept.insert(name.to_string(), (b.key, b.generation));
                match name {
                    "own" => c.moved = Some(b),
                    _ => c.kin.put(name, b)?,
                }
            } else if k.starts_with("old/") {
                p.old.insert(k, v);
            } else if k == "face" {
                let mut r = Reader(&v);
                (p.saved, p.face) = (r.num()?, r.bytes()?.to_vec());
            } else if let Some(n) = k.strip_prefix("f/") {
                // Its contact was read before, as their names come first.
                let n = u32::from_str_radix(n, 16).ok()?;
                p.contacts.iter_mut().find(|c| c.n == n)?.their_face = v;
            } else if knock::is_key(&k) {
                p.knocks = Knocks::read(&v)?;
            } else if let Some(n) = k.strip_prefix("a/") {
                p.asides.insert(u32::from_str_radix(n, 16).ok()?, Aside::read(&v)?);
            }
        }
        for (n, notes) in groups {
            p.contacts.iter_mut().find(|c| c.n == n)?.crowd = Some(Box::new(Crowd::open(notes)?));
        }
        if p.contacts.iter().any(|c| is_group(c.n) != c.crowd.is_some()) {
            return None;
        }
        let files = p.contacts.iter().flat_map(|c| c.log.values()).filter_map(Entry::file);
        let files = files.chain(p.asides.values().flat_map(|a| a.tray.iter().map(|t| &t.file)));
        let names = files.flat_map(|f| f.parts.iter().map(|h| piece_name(&f.seal(), h)));
        p.pieces = names.filter(|n| there(&piece_key(n))).collect();
        Some(p)
    }

    /// What has to be written down, all of it or nothing, before anything else goes to the host.
    ///
    /// The place up to which was read isn't written down for notes to oneself. After a restart the phone asks from there on, and
    /// the host would see that something had happened. Parts of files never come alone.
    pub fn changes(&mut self) -> Vec<(String, Option<Vec<u8>>)> {
        for n in std::mem::take(&mut self.dirty) {
            if let Some(c) = self.contacts.iter_mut().find(|c| c.n == n) {
                let (rows, n) = (c.rows(), c.n);
                let now: BTreeMap<_, _> = rows.iter().map(|(k, b)| (k.clone(), (b.key, b.generation))).collect();
                for (k, b) in rows.iter().filter(|(k, _)| c.rows_kept.get(k) != now.get(k)) {
                    self.changed.insert(format!("r/{n:08x}/{k}"), Some(b.write()));
                }
                for k in c.rows_kept.keys().filter(|k| !now.contains_key(*k)) {
                    self.changed.insert(format!("r/{n:08x}/{k}"), None);
                }
                c.rows_kept = now;
                let own = c.write();
                if c.crowd.as_mut().is_none_or(|w| w.is_new(1, &own)) {
                    self.changed.insert(contact_key(n), Some(own));
                }
                let crowd = c.crowd.as_mut().map(|w| w.changes()).unwrap_or_default();
                self.changed.extend(crowd.into_iter().map(|(k, v)| (format!("g/{n:08x}/{k}"), v)));
            }
        }
        if std::mem::take(&mut self.me_dirty) {
            let mut w = Writer(self.me.write());
            w.num(self.announce.len() as u64);
            for (n, no, names) in &self.announce {
                w.num((*n).into());
                w.num(*no);
                w.num(names.len() as u64);
                names.iter().for_each(|n| w.raw(n));
            }
            w.num((self.fetch.len() + self.late.len()) as u64);
            self.fetch.iter().chain(self.late.keys()).for_each(|n| w.raw(n));
            w.num(self.later.len() as u64);
            self.later.iter().for_each(|n| w.raw(n));
            self.changed.insert("me".into(), Some(w.0));
        }
        // Blocks that aren't for us change only the place. It is enough to write that down now and then.
        let at = self.pool.read_to();
        let alone =
            [contact_key(SELF), aside_key(SELF), format!("e/{SELF:08x}/"), format!("old/{SELF:08x}/"), "p/".into()];
        let others = self.changed.keys().any(|k| !alone.iter().any(|a| k.starts_with(a)));
        if others || at.saturating_sub(self.pool_kept) > 500 {
            let mut w = Writer::default();
            self.pool.write(&mut w);
            self.changed.insert("common".into(), Some(w.0));
            self.pool_kept = at;
        }
        std::mem::take(&mut self.changed).into_iter().collect()
    }

    /// These couldn't be written down. What changed since then counts more.
    pub fn not_written(&mut self, changes: Vec<(String, Option<Vec<u8>>)>) {
        for (k, v) in changes {
            self.changed.entry(k).or_insert(v);
        }
    }

    pub fn name(&self) -> &str {
        &self.me.name
    }

    pub fn pace(&self) -> u64 {
        self.me.pace
    }

    pub fn generation(&self) -> u32 {
        self.me.generation
    }

    /// Whether everything at the host has been read since the program started.
    pub fn caught_up(&self) -> bool {
        self.caught
    }

    /// Something waits for its turn at the host, in one direction or the other. So this isn't the moment to rest. A confirmation alone can wait
    /// for the next time. Otherwise a phone that sleeps would do more whenever it got something, and the host would see that.
    pub fn is_busy(&self, now: u64) -> bool {
        let waits = |c: &Contact| {
            c.hello.is_some_and(|(at, _)| at <= now && c.theirs.is_some())
                || c.session.as_ref().is_some_and(|s| s.sure && c.hello.is_none() && s.has_more(&c.queue))
                || c.coming.as_ref().is_some_and(|x| x.wants())
        };
        let able = |c: &&Contact| !c.copied && !c.needs_device && !c.used;
        !self.caught
            || !self.fetch.is_empty()
            || self.uploads().is_some()
            || self.contacts.iter().filter(able).any(waits)
    }

    /// Whether the host was read a moment ago, so that there is a connection and we know the keys of now.
    pub(crate) fn just_read(&self, now: u64) -> bool {
        self.caught && now < self.clock + 120
    }

    pub fn set_seal_days(&mut self, days: u32) {
        self.me.seal_days = days;
        self.me_dirty = true;
    }

    pub fn seal_days(&self) -> u32 {
        self.me.seal_days
    }

    /// Where somebody else is. Everything that needs another person looks them up with this, so it is refused for notes to oneself.
    pub(crate) fn at(&self, n: u32) -> Result<usize, Problem> {
        if n == SELF {
            return Err("You need another person for this.");
        }
        if is_group(n) {
            return Err("This doesn’t work in a group.");
        }
        self.here(n)
    }

    /// Where a conversation is, for what also goes with notes to oneself.
    pub(crate) fn here(&self, n: u32) -> Result<usize, Problem> {
        self.contacts.iter().position(|c| c.n == n).ok_or("That contact doesn’t exist.")
    }

    pub fn contact(&self, n: u32) -> Option<&Contact> {
        self.contacts.iter().find(|c| c.n == n)
    }

    pub(crate) fn touch(&mut self, i: usize) {
        self.dirty.insert(self.contacts[i].n);
        self.version += 1;
    }

    pub(crate) fn keep(&mut self, i: usize, id: &Id) {
        self.version += 1;
        let c = &mut self.contacts[i];
        c.touched.insert(*id, self.version);
        if let Some(e) = c.entry(id) {
            self.changed.insert(c.entry_key(id), Some(e.write()));
        }
    }

    pub(crate) fn insert(&mut self, i: usize, mut e: Entry) {
        let (c, id) = (&mut self.contacts[i], e.id);
        if c.is_alone() && e.gone_after() > 0 {
            // It doesn't have to arrive anywhere first.
            e.gone_at = Some(e.taken + u64::from(e.gone_after()));
        }
        c.find.insert(id, e.clock);
        c.log.insert((e.clock, id), e);
        self.keep(i, &id);
    }

    fn note(&mut self, i: usize, n: Note, now: u64, random: Random) {
        let mut id = [0; 16];
        random(&mut id);
        self.contacts[i].clock = self.contacts[i].tick(now);
        let r = Record { id, no: 0, before: 0, clock: self.contacts[i].clock, at: now, what: What::Unknown(0) };
        self.insert(i, Entry { body: Body::Note(n), ..Entry::new(&r, false, now) });
        self.touch(i);
    }

    // ---- adding somebody --------------------------------------------------------------------------------

    fn add(&mut self, name: &str, first: bool, now: u64, random: Random) -> Result<usize, Problem> {
        if self.contacts.iter().filter(|c| !c.is_alone() && c.crowd.is_none()).count() >= CONTACTS_MOST {
            return Err("You’ve reached the limit of 128 contacts. Delete one first.");
        }
        let n = self.me.next_contact;
        self.me.next_contact += 1;
        self.me_dirty = true;
        let mut c = Contact::new(n, name, context_for(name, random), first, now);
        random(&mut c.person);
        self.contacts.push(c);
        self.tags_for = None;
        let i = self.contacts.len() - 1;
        self.touch(i);
        Ok(i)
    }

    /// The notes to oneself, which begin when they are asked for. This takes no key, no number of a contact and no room of one, and
    /// what goes to the host isn't changed by it.
    pub fn note_to_self(&mut self, now: u64) -> u32 {
        if self.here(SELF).is_err() {
            self.contacts.push(Contact::alone(now));
            self.touch(self.contacts.len() - 1);
        }
        SELF
    }

    pub fn invite(&mut self, name: &str, now: u64, random: Random) -> Result<u32, Problem> {
        let i = self.add(name, true, now, random)?;
        self.contacts[i].mine = Some(Mine::new(self.server, random));
        self.say_hi(i, now, random);
        Ok(self.contacts[i].n)
    }

    pub fn letters(&self, n: u32) -> Option<String> {
        let c = self.contact(n)?;
        let known = self.me.branch.at(&c.context).point;
        (c.theirs.is_none()).then(|| Some(c.mine.as_ref()?.invitation(known).letters()))?
    }

    pub fn accept(&mut self, letters: &str, name: &str, now: u64, random: Random) -> Result<u32, Problem> {
        let inv = Invitation::read(letters)?;
        if inv.server != self.server {
            return Err("This invitation is for a different server. You both have to use the same one.");
        }
        let own = |c: &Contact| c.mine.as_ref().is_some_and(|m| m.secret == inv.secret);
        if self.contacts.iter().any(own) {
            return Err("This is your own invitation. The other person has to open it.");
        }
        if self.contacts.iter().any(|c| c.answering.as_ref() == Some(&inv) || c.theirs == Some(inv.known)) {
            return Err("You already answered this invitation.");
        }
        let i = self.add(name, false, now, random)?;
        let c = &mut self.contacts[i];
        random(&mut c.number);
        (c.theirs, c.committed) = (Some(inv.known), inv.commit);
        c.second_code = invite::second(&c.number, &inv, &self.me.branch.at(&c.context).point);
        c.answering = Some(inv);
        // As soon as possible. It counts by the host's clock, and ours may be ahead of that.
        c.hello = Some((0, self.me.pace * 30));
        self.say_hi(i, now, random);
        Ok(self.contacts[i].n)
    }

    /// The one who invited scans the second code.
    pub fn scan_confirm(&mut self, n: u32, letters: &str) -> Result<bool, Problem> {
        let code = invite::read_confirm(letters).ok_or("This isn’t the code on the other phone.")?;
        let i = self.at(n)?;
        let c = &mut self.contacts[i];
        if !c.first {
            return Err("The other person has to scan your code.");
        }
        if c.theirs.is_none() {
            // Their answer isn't here yet. Now only the one that fits this counts.
            c.scanned = Some(code);
        } else if c.second_code == code {
            (c.met, c.scanned) = (true, None);
        } else {
            c.second = true;
            self.touch(i);
            return Err("This doesn’t fit. Someone else has answered your invitation, or is in between. Remove this contact and invite \
                        again.");
        }
        let met = self.contacts[i].met;
        self.touch(i);
        Ok(met)
    }

    /// The invitation was scanned from their own phone, with them there. It has their keys, so this side is sure already.
    pub fn seen(&mut self, n: u32) -> Result<(), Problem> {
        let i = self.at(n)?;
        self.contacts[i].met = true;
        self.touch(i);
        Ok(())
    }

    pub fn compared(&mut self, n: u32, same: bool) -> Result<(), Problem> {
        let i = self.at(n)?;
        self.contacts[i].compared = same;
        self.touch(i);
        Ok(())
    }

    pub fn rename(&mut self, n: u32, name: &str) -> Result<(), Problem> {
        let i = self.at(n)?;
        self.contacts[i].name = clean(name, false).chars().take(NAME_MOST / 4).collect();
        self.touch(i);
        Ok(())
    }

    /// Takes the contact away, with all messages.
    pub fn remove(&mut self, n: u32) -> Result<(), Problem> {
        let i = self.here(n)?;
        if self.contacts[i]
            .crowd
            .as_ref()
            .is_some_and(|w| w.group.as_ref().is_some_and(|g| g.is_member() && !w.alone()))
        {
            return Err("Leave the group first.");
        }
        for k in self.contacts[i].crowd.iter().flat_map(|w| w.names_of_notes()) {
            self.changed.insert(format!("g/{n:08x}/{k}"), None);
        }
        for k in self.contacts[i].rows_kept.keys() {
            self.changed.insert(format!("r/{n:08x}/{k}"), None);
        }
        for w in self.contacts.iter_mut().filter_map(|c| c.crowd.as_mut()) {
            w.without(n);
        }
        let ids: Vec<Id> = self.contacts[i].find.keys().copied().collect();
        ids.iter().for_each(|id| self.erase(i, id));
        let front = format!("old/{n:08x}/");
        let old: Vec<String> = self.old.keys().filter(|k| k.starts_with(&front)).cloned().collect();
        for k in old {
            self.old.remove(&k);
            self.changed.insert(k, None);
        }
        self.contacts.remove(i);
        if let Some(a) = self.asides.remove(&n) {
            a.tray.iter().for_each(|t| self.drop_parts(&t.file));
            self.changed.insert(aside_key(n), None);
        }
        self.forget_knocks(n);
        // Notes to oneself have no picture, and nothing of theirs may look like news of anybody else.
        if n != SELF {
            self.changed.insert(face_key(n), None);
        }
        self.dirty.remove(&n);
        self.announce.retain(|a| a.0 != n);
        self.changed.insert(contact_key(n), None);
        self.tags_for = None;
        self.me_dirty |= n != SELF;
        self.version += 1;
        Ok(())
    }

    /// The first thing each side says.
    fn say_hi(&mut self, i: usize, now: u64, random: Random) {
        self.hi(i, None, now, random);
    }

    fn hi(&mut self, i: usize, number: Option<[u8; 16]>, now: u64, random: Random) {
        let c = &self.contacts[i];
        let what = What::Hi {
            name: self.me.name.clone(),
            context: c.context.clone(),
            keys: List::of(&self.me.watches, &c.context).expect("our own names and keys"),
            number,
        };
        self.push(i, what, now, random);
    }

    // ---- our name and picture ---------------------------------------------------------------------------

    /// What our contacts call up when they look at us. Who isn't connected yet gets it when they are.
    pub fn set_me(&mut self, name: &str, picture: &[u8], now: u64, random: Random) -> Result<(), Problem> {
        let name: String = clean(name.trim(), false).chars().take(NAME_MOST / 4).collect();
        if name.is_empty() {
            return Err("Enter your name.");
        }
        if picture.len() > PICTURE_MOST {
            return Err("This picture is too large.");
        }
        if name == self.me.name && picture == self.face {
            return Ok(());
        }
        (self.me.name, self.face, self.saved) = (name, picture.to_vec(), now);
        self.me_dirty = true;
        self.keep_face();
        for i in 0..self.contacts.len() {
            let c = &self.contacts[i];
            if c.crowd.is_none() && !c.is_alone() && !c.used && c.owner.is_some() {
                self.tell_me(i, now, random);
            }
        }
        self.version += 1;
        Ok(())
    }

    fn keep_face(&mut self) {
        let mut w = Writer::default();
        w.num(self.saved);
        w.bytes(&self.face);
        self.changed.insert("face".into(), Some(w.0));
    }

    /// Our picture as it was on the old phone. Our contacts have it, so nothing is sent.
    pub(crate) fn restore_face(&mut self, picture: Vec<u8>, now: u64) {
        if !picture.is_empty() {
            (self.face, self.saved) = (picture, now);
            self.keep_face();
        }
    }

    fn tell_me(&mut self, i: usize, now: u64, random: Random) {
        self.push(i, What::Me { name: self.me.name.clone(), picture: self.face.clone() }, now, random);
    }

    /// The picture that shows for somebody, and with 0 our own. One that was chosen here for them always wins.
    pub fn face_of(&self, n: u32) -> &[u8] {
        if n == 0 {
            return &self.face;
        }
        match self.asides.get(&n) {
            Some(a) if !a.face.is_empty() => &a.face,
            Some(a) if a.drawn != 0 => &[],
            _ => self.contact(n).map_or(&[], |c| &c.their_face),
        }
    }

    // ---- writing ----------------------------------------------------------------------------------------

    /// Makes the record and puts it into the queue. The number goes up with the time, so a phone whose
    /// notes were set back doesn't use one twice.
    pub(crate) fn push(&mut self, i: usize, what: What, now: u64, random: Random) -> Record {
        let id = self.new_id(i, random);
        self.push_as(i, id, what, now)
    }

    /// In a group the number of a message shows that its writer made it.
    fn new_id(&self, i: usize, random: Random) -> Id {
        let mut id = [0; 16];
        random(&mut id);
        self.contacts[i].crowd.as_ref().map_or(id, |w| w.id(&id))
    }

    pub(crate) fn push_as(&mut self, i: usize, id: Id, what: What, now: u64) -> Record {
        let clock = self.contacts[i].tick(now);
        self.push_at(i, id, what, now, clock, now)
    }

    /// With a place in the conversation and a time of its own. All that ever goes out comes through here, and notes to oneself go no
    /// further. Their number is 0, up to which everything has arrived.
    fn push_at(&mut self, i: usize, id: Id, what: What, now: u64, clock: u64, at: u64) -> Record {
        let c = &mut self.contacts[i];
        if c.is_alone() {
            c.clock = c.clock.max(clock);
            self.touch(i);
            return Record { id, no: 0, before: 0, clock, at, what };
        }
        if let Some(w) = &mut c.crowd {
            c.clock = c.clock.max(clock);
            w.say(&id, &what, clock, at);
            self.touch(i);
            return Record { id, no: 0, before: 0, clock, at, what };
        }
        let r = Record { id, no: (c.sent_no + 1).max(now << 12), before: c.sent_no, clock, at, what };
        (c.sent_no, c.clock) = (r.no, c.clock.max(r.clock));
        c.queue.push_back(Waiting::new(r.no, &r.write()));
        let n = c.n;
        self.wants_knock(n, r.no, &r.what, now);
        self.touch(i);
        r
    }

    pub fn write(&mut self, n: u32, text: &str, how: How, now: u64, random: Random) -> Result<Id, Problem> {
        let i = self.here(n)?;
        let text = clean(text.trim_end(), true);
        if text.is_empty() {
            return Err("Nothing to send.");
        }
        if text.len() > TEXT_MOST {
            return Err("This message is too long. Send it as a file instead.");
        }
        self.may_say(i, may::WRITE)?;
        let How { reply, effect, gone } = self.how(i, how);
        let effect = if n == SELF { 0 } else { effect };
        let r = self.push(i, What::Text { text, reply, effect, gone }, now, random);
        self.insert_own(i, &r, now);
        Ok(r.id)
    }

    pub fn react(&mut self, n: u32, to: Id, mark: &str, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.here(n)?;
        let mark: String = clean(mark, false).chars().take(8).collect();
        self.may_say(i, 0)?;
        let e = self.contacts[i].entry_mut(&to).filter(|e| e.what() != Some(&What::Taken));
        e.ok_or("This message no longer exists.")?.marks[0] = mark.clone();
        self.keep(i, &to);
        let r = self.push(i, What::React { to, mark }, now, random);
        self.did_own(i, &r, now);
        Ok(())
    }

    /// Takes a file apart. The sealed parts are in `changes`, and the message goes out when they are at the host.
    #[allow(clippy::too_many_arguments)]
    pub fn send_file(
        &mut self,
        n: u32,
        name: &str,
        bytes: &[u8],
        picture: Option<(u32, u32, Vec<u8>)>,
        how: How,
        now: u64,
        random: Random,
    ) -> Result<Id, Problem> {
        self.send_as(n, File { name: name.into(), picture, ..Default::default() }, bytes, "", how, now, random)
    }

    /// The same for something that was spoken, for a file with words, or for one that goes on to somebody else. It gets a new key, so
    /// nobody sees that it is the same one.
    #[allow(clippy::too_many_arguments)]
    pub fn send_as(
        &mut self,
        n: u32,
        like: File,
        bytes: &[u8],
        text: &str,
        how: How,
        now: u64,
        random: Random,
    ) -> Result<Id, Problem> {
        let i = self.here(n)?;
        words(text)?;
        self.may_say(i, may::WRITE)?;
        let (file, parts) = Phone::cut(like, bytes, random)?;
        self.changed.extend(parts.into_iter().map(|(name, body)| (piece_key(&name), Some(body))));
        self.send_cut(n, file, text, how, now, random)
    }

    /// Takes a file apart. It needs nothing of the phone, so nobody has to wait while a large one is sealed.
    pub fn cut(like: File, bytes: &[u8], random: Random) -> Result<(File, Sealed), Problem> {
        if bytes.is_empty() || bytes.len() > PARTS_MOST * PIECE_ROOM {
            return Err("A file has to have between 1 byte and 64 MB.");
        }
        let mut file = File { name: clean(&like.name, false), size: bytes.len() as u64, parts: vec![], ..like };
        while file.name.len() > 200 {
            file.name.pop();
        }
        random(&mut file.key);
        let mut parts = vec![];
        for part in bytes.chunks(PIECE_ROOM) {
            let p = seal_piece(&file.seal(), part);
            let h = suite_core::crypto::sha256(part);
            debug_assert_eq!(piece_name(&file.seal(), &h), p.name);
            parts.push((p.name, p.body));
            file.parts.push(h);
        }
        Ok((file, parts))
    }

    /// Sends a file whose sealed parts are written down already, or in `changes`. Notes to oneself keep it whole, and no host has it.
    pub fn send_cut(
        &mut self,
        n: u32,
        file: File,
        text: &str,
        how: How,
        now: u64,
        random: Random,
    ) -> Result<Id, Problem> {
        let (i, text) = (self.here(n)?, words(text)?);
        self.may_say(i, may::WRITE)?;
        self.fits(i, &file)?;
        self.have(&file);
        let id = self.new_id(i, random);
        self.send_whole(i, id, file, text, how, now);
        Ok(id)
    }

    pub(crate) fn have(&mut self, file: &File) {
        self.pieces.extend(file.parts.iter().map(|h| piece_name(&file.seal(), h)));
    }

    fn send_whole(&mut self, i: usize, id: Id, file: File, text: String, how: How, now: u64) {
        let c = &mut self.contacts[i];
        c.clock = c.tick(now);
        let (mut file, how) = (file, self.how(i, how));
        let c = &mut self.contacts[i];
        if let (Some(p), true) = (&mut file.picture, c.crowd.is_some()) {
            Crowd::small(p);
        }
        let text = if file.voice.is_none() { text } else { String::new() };
        let (alone, effect) = (c.is_alone(), if c.is_alone() { 0 } else { how.effect });
        let what = What::File { file, reply: how.reply, gone: how.gone, text, effect };
        let r = Record { id, no: 0, before: 0, clock: c.clock, at: now, what };
        let among = self.own_among(i);
        self.insert(i, Entry { draft: !alone, among, ..Entry::new(&r, true, now) });
        self.touch(i);
    }

    /// Puts a file to what is being written. It is kept with the draft, and nothing goes out. It gets the number that the message will
    /// have.
    pub fn attach(&mut self, n: u32, file: File, random: Random) -> Result<Id, Problem> {
        if self.aside(n).tray.len() >= TRAY_MOST {
            return Err("You can add up to 20 at a time.");
        }
        let i = self.here(n)?;
        self.fits(i, &file)?;
        let id = self.new_id(i, random);
        self.set_aside(n, |a| a.tray.push(Attached { id, file: file.clone() }))?;
        self.have(&file);
        Ok(id)
    }

    pub fn detach(&mut self, n: u32, id: &Id) -> Result<(), Problem> {
        let out = self.aside(n).tray.into_iter().find(|t| t.id == *id);
        self.set_aside(n, |a| a.tray.retain(|t| t.id != *id))?;
        out.iter().for_each(|t| self.drop_parts(&t.file));
        Ok(())
    }

    /// Sends what was put there, in this order, as one thing: all of it or nothing. The answer goes with the first, and the words and the
    /// effect with the last.
    pub fn send_tray(&mut self, n: u32, ids: &[Id], text: &str, how: How, now: u64) -> Result<(), Problem> {
        let (i, text, mut tray) = (self.here(n)?, words(text)?, self.aside(n).tray);
        self.may_say(i, may::WRITE)?;
        let mut files = vec![];
        for id in ids {
            let k = tray.iter().position(|t| t.id == *id).ok_or("This attachment was removed.")?;
            files.push(tray.remove(k));
        }
        let last = files.len().checked_sub(1).ok_or("Nothing to send.")?;
        self.set_aside(n, |a| a.tray = tray)?;
        for (k, t) in files.into_iter().enumerate() {
            let how = How {
                reply: how.reply.filter(|_| k == 0),
                // What is hidden is hidden as a whole.
                effect: if k == last || how.effect == HIDDEN { how.effect } else { 0 },
                gone: how.gone,
            };
            self.send_whole(i, t.id, t.file, if k == last { text.clone() } else { String::new() }, how, now);
        }
        Ok(())
    }

    /// The parts of files that still have to be stored at the host.
    pub fn uploads(&self) -> Option<(u32, Id, Vec<Name>)> {
        self.contacts.iter().filter(|c| !c.is_alone()).find_map(|c| {
            let e = c.log.values().find(|e| e.draft && self.held.get(&e.id).is_none_or(|t| t.next <= self.clock))?;
            let f = e.file()?;
            Some((c.n, e.id, f.parts.iter().map(|h| piece_name(&f.seal(), h)).collect()))
        })
    }

    /// A file that isn't at the host yet.
    pub fn draft(&self, n: u32, id: &Id) -> Option<File> {
        self.contact(n)?.entry(id).filter(|e| e.draft)?.file().cloned()
    }

    /// The host has something else under the name of one of its parts. It has a new key now, and so other names, and goes again.
    pub fn sealed_anew(&mut self, n: u32, id: &Id, new: File, parts: Sealed) {
        let Ok(i) = self.here(n) else { return };
        let Some(e) = self.contacts[i].entry_mut(id).filter(|e| e.draft) else { return };
        let Body::Said(What::File { file, .. }) = &mut e.body else { return };
        let old = std::mem::replace(file, new.clone());
        self.drop_parts(&old);
        self.have(&new);
        self.changed.extend(parts.into_iter().map(|(name, body)| (piece_key(&name), Some(body))));
        self.keep(i, id);
    }

    /// A file couldn't go, and that lies in this one file.
    pub fn upload_waits(&mut self, id: &Id, now: u64) {
        self.held.insert(*id, Trouble::again(self.held.get(id), now, HELD_MOST));
    }

    /// The host didn't take the address book or couldn't show it.
    pub fn book_waits(&mut self, now: u64) {
        self.book_late = Some(Trouble::again(self.book_late.as_ref(), now, HELD_MOST));
    }

    pub fn book_is_due(&self, now: u64) -> bool {
        self.book_late.is_none_or(|t| t.next <= now)
    }

    /// Its parts are at the host, so the message goes out. It keeps the place and the time at which it was sent, or it would jump under what
    /// was written while its parts were on their way.
    pub fn uploaded(&mut self, n: u32, id: &Id, now: u64) {
        let Ok(i) = self.here(n) else { return };
        self.held.remove(id);
        let Some(e) = self.contacts[i].entry(id).filter(|e| e.draft).cloned() else { return };
        let (Some(file), Some(what)) = (e.file(), e.what().cloned()) else { return };
        let names: Vec<Name> = file.parts.iter().map(|h| piece_name(&file.seal(), h)).collect();
        let r = self.push_at(i, *id, what, now, e.clock, e.at);
        self.insert(i, Entry { marks: e.marks.clone(), among: e.among.clone(), ..Entry::new(&r, true, now) });
        if let Some(w) = &mut self.contacts[i].crowd {
            debug_assert!(names.len() <= GROUP_PARTS);
            w.announce.push((*id, names));
        } else if names.len() <= COMMON {
            self.announce.push((n, r.no, names));
            self.me_dirty = true;
        }
    }

    pub fn ask_proof(&mut self, n: u32, about: &str, now: u64, random: Random) -> Result<Id, Problem> {
        let i = self.at(n)?;
        if self.contacts[i].owner.is_none() {
            return Err("You can do this after their first message arrives.");
        }
        let about = prove::plain(about);
        if about.is_empty() {
            return Err("Enter what they should confirm.");
        }
        let mut code = [0; 8];
        random(&mut code[..]);
        code[0] &= 0x0f;
        let r = self.push(i, What::Ask { about, code }, now, random);
        self.insert(i, Entry::new(&r, true, now));
        Ok(r.id)
    }

    /// What the device has to approve to answer a question.
    pub fn proof_request(&self, n: u32, id: &Id) -> Option<Request> {
        let c = self.contact(n)?;
        let e = c.entry(id).filter(|e| !e.mine && e.proof == Proof::Open)?;
        let Some(What::Ask { about, code }) = e.what() else { return None };
        Some(Request::Sign { context: c.context.clone(), text: prove::text(about, code) })
    }

    /// The device's answer goes back, or that you said no.
    pub fn prove(&mut self, n: u32, id: &Id, answer: Option<&Answer>, now: u64, random: Random) -> Result<(), Problem> {
        let q = self.proof_request(n, id).ok_or("There is no open question.")?;
        let signature = match answer {
            None => None,
            Some(a) if !q.fits(a, Some(&self.me.watches[0])) => return Err("This isn’t your device’s answer to it."),
            Some(Answer::Signature(s)) => Some(*s),
            Some(_) => return Err("This isn’t the right code."),
        };
        let i = self.at(n)?;
        let e = self.contacts[i].entry_mut(id).expect("just seen");
        e.proof = if signature.is_some() { Proof::Proven } else { Proof::No };
        (e.proof_at, e.signature) = (now, signature);
        self.keep(i, id);
        self.push(i, What::Proof { ask: *id, signature }, now, random);
        Ok(())
    }

    /// Our secret for one game. The other side never learns it, and it can always be worked out again.
    fn own(&self, i: usize, game: &Id) -> Key {
        let c = &self.contacts[i];
        let first = c.entry(game).and_then(|e| e.play.as_ref()?.lanes[e.side()].first());
        self.own_of(i, game, first)
    }

    /// The secret that made this first move of ours. It is that of our phone before, if it began the game.
    fn own_of(&self, i: usize, game: &Id, first: Option<&games::Turn>) -> Key {
        let of = |b: &Branch| games::own(&b.at(&self.contacts[i].context).secret(), game);
        let old = self.me.old.as_ref().filter(|_| first.is_some()).map(of);
        old.filter(|o| first.is_some_and(|t| t.mark == games::mark(o, 0, &t.bytes)))
            .unwrap_or_else(|| of(&self.me.branch))
    }

    pub fn start_game(&mut self, n: u32, kind: u8, begins: Begins, now: u64, random: Random) -> Result<Id, Problem> {
        let i = self.at(n)?;
        games::name(kind).ok_or("This version doesn’t have this game.")?;
        let (mut id, mut dice) = ([0; 16], [0; 32]);
        random(&mut id);
        random(&mut dice);
        let start = Start::new(kind, begins, &self.own(i, &id), dice);
        let r = self.push_as(i, id, What::Game(start), now);
        self.insert(i, Entry::new(&r, true, now));
        Ok(id)
    }

    /// Makes a move. An empty one gives the game up.
    pub fn play(&mut self, n: u32, game: Id, m: &[u8], now: u64) -> Result<(), Problem> {
        let i = self.at(n)?;
        let e = self.contacts[i].entry(&game).filter(|e| e.play.is_some());
        let side = e.ok_or("This game no longer exists.")?.side();
        let own = self.own(i, &game);
        let rounds = e.and_then(|e| e.play.as_ref()).is_some_and(|p| games::has_rounds(p.start.kind));
        if rounds && !m.is_empty() {
            return Err("This game is played in rounds.");
        }
        let m = e.and_then(|e| e.play.as_ref()).map_or(m.to_vec(), |p| p.cover(side, &own, m.to_vec()));
        self.make_move(i, &game, side, m, &own, now).ok_or("The rules don’t allow this now.")?;
        self.after_move(i, &game, side, &own, now);
        let play = self.contacts[i].entry_mut(&game).and_then(|e| e.play.as_mut());
        if let Some(p) = play {
            // Whoever moves has seen what was before it.
            p.seen = p.order.len();
        }
        self.keep(i, &game);
        Ok(())
    }

    fn make_move(&mut self, i: usize, game: &Id, side: usize, m: Vec<u8>, own: &Key, now: u64) -> Option<()> {
        let sent = self.contacts[i].entry_mut(game)?.play.as_mut()?.make(side, m, own)?;
        self.tell_move(i, game, sent, own, now)
    }

    fn tell_move(&mut self, i: usize, game: &Id, sent: Sent, own: &Key, now: u64) -> Option<()> {
        let id = hash("game-move", &[own, &sent.number.to_be_bytes()])[..16].try_into().expect("16");
        if self.over_call.len() >= OVER_CALL {
            self.over_call.remove(0);
        }
        self.over_call.push((self.contacts[i].n, move_write(game, &sent)));
        let r = self.push_as(i, id, What::Move { game: *game, sent }, now);
        let p = self.contacts[i].entry_mut(game)?.play.as_mut()?;
        (p.at, p.clock) = (now, r.clock);
        Some(())
    }

    /// What the phone does by itself after a move, and the score.
    fn after_move(&mut self, i: usize, game: &Id, side: usize, own: &Key, now: u64) {
        let next = |c: &Contact| c.entry(game)?.play.as_ref()?.answer(side, own);
        while let Some(m) = next(&self.contacts[i]) {
            if self.make_move(i, game, side, m, own, now).is_none() {
                break;
            }
        }
        let c = &mut self.contacts[i];
        let Some(p) = c.entry_mut(game).and_then(|e| e.play.as_mut()) else { return };
        let count = p.end().filter(|_| !p.apart).map_or(0, |e| e.won.map_or(3, |w| 1 + u8::from(w == side)));
        let (kind, before) = (p.start.kind, std::mem::replace(&mut p.counted, count));
        if count != before {
            let s = c.score.entry(kind).or_default();
            if let Some(k) = usize::from(before).checked_sub(1) {
                s[k] = s[k].saturating_sub(1);
            }
            if let Some(k) = usize::from(count).checked_sub(1) {
                s[k] += 1;
            }
        }
        self.touch(i);
        self.keep(i, game);
    }

    /// Hides our ships in a game of sea battle.
    pub fn hide(&mut self, n: u32, game: Id, fleet: [u8; 5], now: u64) -> Result<(), Problem> {
        let own = self.own(self.at(n)?, &game);
        self.play(n, game, &games::hidden(&own, &fleet).ok_or("The ships don’t fit like this.")?, now)
    }

    /// Begins a round against the clock. `ms` is the time by the clock of this phone, in milliseconds.
    pub fn begin_round(&mut self, n: u32, game: Id, now: u64, ms: u64) -> Result<(), Problem> {
        let i = self.at(n)?;
        let own = self.own(i, &game);
        let e = self.contacts[i].entry_mut(&game).ok_or("This game no longer exists.")?;
        let side = e.side();
        let sent =
            e.play.as_mut().and_then(|p| p.begin_round(side, &own, ms)).ok_or("This round has already started.")?;
        self.tell_move(i, &game, sent, &own, now);
        self.after_move(i, &game, side, &own, now);
        self.watched(n, &game)
    }

    /// Notes a word that was found in a round. False if it doesn't count.
    pub fn find_word(&mut self, n: u32, game: Id, word: &str, ms: u64) -> Result<bool, Problem> {
        let i = self.at(n)?;
        let e = self.contacts[i].entry_mut(&game).ok_or("This game no longer exists.")?;
        let side = e.side();
        let good = e.play.as_mut().is_some_and(|p| p.find(side, word, ms));
        if good {
            self.keep(i, &game);
        }
        Ok(good)
    }

    /// Ends the rounds whose time is over, also those that nobody came back to. `asked` is for the page of a round, which ends it
    /// at once. Otherwise the last word gets the moment that it needs to be noted.
    pub fn rounds_over(&mut self, now: u64, ms: u64, asked: bool) {
        let more = if asked { 0 } else { games::LATE };
        for i in 0..self.contacts.len() {
            let over = |e: &Entry, own: &Key| e.play.as_ref()?.round_over(e.side(), own, ms, more);
            let on = self.contacts[i].log.values().filter(|e| over(e, &[0; 32]).is_some());
            for (game, side) in on.map(|e| (e.id, e.side())).collect::<Vec<_>>() {
                let own = self.own(i, &game);
                let m = self.contacts[i].entry(&game).and_then(|e| over(e, &own));
                if m.is_some_and(|m| self.make_move(i, &game, side, m, &own, now).is_some()) {
                    self.after_move(i, &game, side, &own, now);
                }
            }
        }
    }

    /// The person has watched the moves up to here.
    pub fn watched(&mut self, n: u32, game: &Id) -> Result<(), Problem> {
        let i = self.at(n)?;
        if let Some(p) = self.contacts[i].entry_mut(game).and_then(|e| e.play.as_mut()) {
            if p.seen != p.order.len() {
                p.seen = p.order.len();
                self.keep(i, game);
            }
        }
        Ok(())
    }

    /// What to draw of a game, now or after so many of its moves. `e` may be one that was opened again.
    pub fn view(&self, n: u32, e: &Entry, moves: Option<usize>) -> games::View {
        let (Ok(i), Some(p)) = (self.at(n), &e.play) else { return vec![] };
        p.view(e.side(), &self.own(i, &e.id), moves)
    }

    /// Whether we have to do something in a game.
    pub fn my_turn(&self, n: u32, e: &Entry) -> bool {
        let (Ok(i), Some(p)) = (self.at(n), &e.play) else { return false };
        p.awaits(e.side()) && p.turn(e.side(), &self.own(i, &e.id))
    }

    fn push_lanes(&mut self, i: usize, game: Id, lanes: games::Lanes, now: u64, random: Random) {
        let size: usize = lanes.iter().flatten().map(|t| t.bytes.len() + 10).sum();
        if size < RECORD_MOST - 1000 {
            self.push(i, What::Lanes { game, lanes }, now, random);
        }
    }

    /// A new session often means that somebody has lost something, and moves could be among it.
    fn remind(&mut self, i: usize, now: u64, random: Random) {
        let log = self.contacts[i].log.values();
        let mut all: Vec<_> =
            log.filter_map(|e| Some((e.id, e.play.as_ref().filter(|p| p.apart || !p.order.is_empty())?))).collect();
        all.sort_by_key(|(_, p)| std::cmp::Reverse(p.clock));
        let all: Vec<_> = all.into_iter().take(REMIND_MOST).map(|(id, p)| (id, p.all())).collect();
        for (id, lanes) in all {
            self.push_lanes(i, id, lanes, now, random);
        }
    }

    /// The moves to send over a call, and for whom. Only once they are written down.
    pub fn moves_for_call(&mut self) -> Vec<(u32, Vec<u8>)> {
        if !self.changed.is_empty() || !self.dirty.is_empty() {
            return vec![];
        }
        std::mem::take(&mut self.over_call)
    }

    /// A move that came over a call, ahead of its copy in the conversation, which stays the one that counts. It is left alone if the
    /// game isn't known here, or if something before it is still on its way.
    pub fn move_over_call(&mut self, n: u32, b: &[u8], now: u64, random: Random) {
        let (Ok(i), Some(what @ What::Move { .. })) = (self.at(n), move_read(b)) else { return };
        let What::Move { game, sent } = &what else { return };
        let Some(e) = self.contacts[i].entry(game) else { return };
        let (Some(p), them) = (&e.play, 1 - e.side()) else { return };
        if usize::from(sent.number) > p.lanes[them].len() || usize::from(sent.seen) > p.lanes[1 - them].len() {
            return;
        }
        // No number of the conversation and no clock: nothing in it counts this.
        let r = Record { id: [0; 16], no: 0, before: 0, clock: 0, at: now, what };
        self.made_move(i, &r, now, random);
    }

    /// A move or all moves of a game came from the other side.
    fn made_move(&mut self, i: usize, r: &Record, now: u64, random: Random) -> Option<()> {
        let (What::Move { game, .. } | What::Lanes { game, .. }) = &r.what else { return None };
        let side = self.contacts[i].entry(game).filter(|e| e.play.is_some())?.side();
        let own = match &r.what {
            What::Lanes { lanes, .. } if !lanes[side].is_empty() => self.own_of(i, game, lanes[side].first()),
            _ => self.own(i, game),
        };
        let twice = self.me.generation.max(self.contacts[i].their_generation) >= 2;
        let p = self.contacts[i].entry_mut(game)?.play.as_mut()?;
        let (steps, apart) = (p.order.len(), p.apart);
        let lacks = match &r.what {
            What::Move { sent, .. } => p.take(1 - side, Sent::clone(sent)) == Taken::Apart,
            What::Lanes { lanes, .. } => p.merge(side, lanes, &own, twice).unwrap_or(false),
            _ => false,
        };
        let sync = (lacks && p.may_sync(now)).then(|| p.all());
        let parted = p.apart && !apart;
        if p.order.len() != steps || parted {
            (p.at, p.clock) = (now.min(r.at.max(p.at)), r.clock.max(p.clock));
        } else if matches!(r.what, What::Move { .. }) && r.clock > p.clock {
            // It was here from a call, and only now has its place.
            p.clock = r.clock;
        }
        let done = p.end().is_some();
        // The secret that goes with the row as it is now, whatever became of theirs.
        let own = self.own(i, game);
        self.after_move(i, game, side, &own, now);
        if let Some(lanes) = sync {
            self.push_lanes(i, *game, lanes, now, random);
        }
        let p = self.contacts[i].entry(game)?.play.as_ref()?;
        if parted
            || p.order.len() > steps
                && ((p.turn(side, &own) && !p.just_begun()) || (done && p.end().is_some() && p.counted > 0))
        {
            self.contacts[i].unread += 1;
        }
        Some(())
    }

    /// Only here. The other phone keeps it.
    pub fn delete(&mut self, n: u32, id: &Id) -> Result<(), Problem> {
        let i = self.here(n)?;
        self.erase(i, id);
        Ok(())
    }

    /// Takes a message out of the conversation. Its file stays.
    pub(crate) fn lift(&mut self, i: usize, id: &Id) -> Option<Entry> {
        let c = &mut self.contacts[i];
        let e = c.find.remove(id).and_then(|clock| c.log.remove(&(clock, *id)))?;
        self.changed.insert(c.entry_key(id), None);
        self.version += 1;
        c.touched.remove(id);
        c.lifted.0.push_back((self.version, *id));
        if c.lifted.0.len() > 4000 {
            c.lifted.1 = c.lifted.0.pop_front().map_or(0, |l| l.0);
        }
        Some(e)
    }

    pub(crate) fn erase(&mut self, i: usize, id: &Id) {
        let Some(e) = self.lift(i, id) else { return };
        if !e.edits.is_empty() {
            self.drop_edits(i, id);
        }
        self.drop_file(&e);
        if let Some(w) = &mut self.contacts[i].crowd {
            w.erased(*id);
        }
    }

    pub(crate) fn drop_file(&mut self, e: &Entry) {
        if let Some(f) = e.file() {
            self.held.remove(&e.id);
            self.drop_parts(f);
        }
    }

    fn drop_parts(&mut self, f: &File) {
        for name in f.parts.iter().map(|h| piece_name(&f.seal(), h)) {
            if self.pieces.remove(&name) {
                self.changed.insert(piece_key(&name), None);
            }
        }
    }

    /// Somebody has the conversation open. What disappears begins to do so now, and not when it arrived, so nobody misses it.
    pub fn looked(&mut self, n: u32, now: u64) {
        if let Ok(i) = self.here(n) {
            let new: Vec<Id> = (self.contacts[i].log.values_mut())
                .filter(|e| !e.mine && e.gone_at.is_none() && e.gone_after() > 0)
                .map(|e| {
                    e.gone_at = Some(now + u64::from(e.gone_after()));
                    e.id
                })
                .collect();
            new.iter().for_each(|id| self.keep(i, id));
            let called = self.contacts[i].crowd.as_mut().is_some_and(|w| std::mem::take(&mut w.called) > 0);
            if self.contacts[i].unread > 0 || called {
                self.contacts[i].unread = 0;
                self.touch(i);
            }
        }
    }

    // ---- pictures and files -----------------------------------------------------------------------------

    /// Whether some of it is still being fetched.
    pub fn coming(&self, f: &File) -> bool {
        let mut names = f.parts.iter().map(|h| piece_name(&f.seal(), h));
        names.any(|n| self.fetch.contains(&n) || self.late.contains_key(&n))
    }

    /// The names of a file's parts, if all of them are here.
    pub fn whole(&self, f: &File) -> bool {
        f.parts.iter().all(|h| self.pieces.contains(&piece_name(&f.seal(), h)))
    }

    /// Puts a file together. `piece` gives what is stored under a name.
    pub fn join(f: &File, piece: &mut dyn FnMut(&str) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
        let mut out = vec![];
        for h in &f.parts {
            out.extend(open_piece(&f.seal(), h, &piece(&piece_key(&piece_name(&f.seal(), h)))?)?);
        }
        (out.len() as u64 == f.size).then_some(out)
    }

    /// Fetches a file for us alone. The host sees that.
    pub fn want(&mut self, n: u32, id: &Id) -> Result<(), Problem> {
        let i = self.here(n)?;
        let e = self.contacts[i].entry_mut(id).ok_or("This message no longer exists.")?;
        let f = e.file().ok_or("This isn’t a file.")?.clone();
        e.wanted = true;
        for h in &f.parts {
            let name = piece_name(&f.seal(), h);
            if !self.pieces.contains(&name) && !self.fetch.contains(&name) {
                self.fetch.push_back(name);
                self.me_dirty = true;
            }
        }
        self.keep(i, id);
        Ok(())
    }

    pub fn next_piece(&self) -> Option<Name> {
        let late =
            || self.late.iter().filter(|(_, t)| t.next <= self.clock).min_by_key(|(_, t)| t.next).map(|(n, _)| *n);
        self.fetch.front().copied().or_else(late)
    }

    /// Whether it has the size of a piece. Everybody can see that, and only we whether the content is right. So a wrong size is asked for
    /// again, and wrong content isn't, or the host would learn who it is for.
    pub fn is_piece(body: &[u8]) -> bool {
        body.len() == PIECE_SMALL || body.len() == PIECE_LARGE
    }

    /// It couldn't be fetched, and that lies in this one piece. The others go on.
    pub fn piece_waits(&mut self, name: &Name, now: u64) {
        self.fetch.retain(|n| n != name);
        self.late.insert(*name, Trouble::again(self.late.get(name), now, LATE_MOST));
        self.late.retain(|_, t| now < t.since + LATE_ENDS);
        if self.late.len() > LATE {
            if let Some(oldest) = self.late.iter().min_by_key(|(_, t)| t.since).map(|(n, _)| *n) {
                self.late.remove(&oldest);
            }
        }
        self.me_dirty = true;
    }

    /// The host can't be reached. When it is back, everything is tried at once.
    pub fn host_gone(&mut self) {
        self.late.values_mut().chain(self.held.values_mut()).chain(&mut self.book_late).for_each(|t| t.next = 0);
    }

    pub fn got_piece(&mut self, name: &Name, body: Option<Vec<u8>>) {
        self.fetch.retain(|n| n != name);
        self.late.remove(name);
        self.me_dirty = true;
        let Some(body) = body.filter(|b| Phone::is_piece(b)) else { return };
        self.fetched.1 += body.len();
        if self.is_wanted(name, &body) {
            self.pieces.insert(*name);
            self.changed.insert(piece_key(name), Some(body));
            self.version += 1;
        } else {
            self.spare.push_back((*name, body));
            if self.spare.len() > SPARE {
                self.spare.pop_front();
            }
        }
    }

    /// Whether a message of ours needs this piece, and it is the right one.
    fn is_wanted(&self, name: &Name, body: &[u8]) -> bool {
        self.contacts.iter().flat_map(|c| c.log.values()).filter_map(Entry::file).any(|f| {
            f.parts.iter().any(|h| piece_name(&f.seal(), h) == *name && open_piece(&f.seal(), h, body).is_some())
        })
    }

    fn notice(&mut self, block: &[u8], now: u64) -> Option<()> {
        let (salt, sealed) = block[16..].split_at(24);
        let plain = open(&hash("notice", &[salt]), &block[..40], sealed)?;
        let mut r = Reader(unpad(&plain)?);
        if self.fetched.0 != now / DAY {
            self.fetched = (now / DAY, 0);
        }
        while let Some(name) = r.array::<32>() {
            let known = [&self.fetch, &self.later].iter().any(|q| q.contains(&name)) || self.pieces.contains(&name);
            if !known && self.fetched.1 + (self.fetch.len() << 20) < COMMON_DAY {
                self.fetch.push_back(name);
                self.me_dirty = true;
            } else if !known && self.later.len() < LATER_MOST {
                self.later.push_back(name);
                self.me_dirty = true;
            }
        }
        Some(())
    }

    // ---- reading ----------------------------------------------------------------------------------------

    pub fn ask(&mut self, now: u64) -> Vec<(Sheet, u32)> {
        if day_of(self.pool.read_to()) + BACK <= now / DAY {
            // Some of what the groups said is gone. They have to tell us how things are now.
            self.gone_long();
        }
        self.pool.ask(now)
    }

    /// Goes through what the host gave. False if there is more to read right away.
    pub fn took(&mut self, now: u64, blocks: &Blocks, random: Random) -> bool {
        self.clock = now;
        let mut pool = self.pool.clone();
        let all = pool.took(now, blocks, &mut |at, b| self.block(at, b, now, random));
        self.pool = pool;
        if all {
            self.caught = true;
            let putting = self.pending.as_ref().map(|p| p.tag);
            for i in 0..self.contacts.len() {
                let pace = self.me.pace;
                let c = &mut self.contacts[i];
                if c.session.as_mut().is_some_and(|s| s.look(putting.as_ref(), now, pace)) {
                    if c.hello.is_none() && c.session.as_ref().is_some_and(Session::stale) {
                        c.hello = Some((now, pace * 30));
                    }
                    self.touch(i);
                }
                let new = self.contacts[i].coming.as_mut().and_then(|x| x.session.as_mut());
                if new.is_some_and(|s| s.look(putting.as_ref(), now, pace)) {
                    self.touch(i);
                }
            }
            self.look_crowds(putting.as_ref());
            self.goodbyes(now, random);
            self.announce_now(random);
        }
        all
    }

    fn block(&mut self, at: Place, block: &[u8], now: u64, random: Random) {
        if block.len() != BLOCK {
            return;
        }
        let tag: Tag = block[..16].try_into().expect("16");
        if self.pending.as_ref().is_some_and(|p| p.tag == tag) {
            self.pending = None;
        }
        for i in 0..self.contacts.len() {
            if self.contacts[i].crowd.is_some() {
                if self.crowd_block(i, at, &tag, block, now, random) {
                    return;
                }
                continue;
            }
            let c = &mut self.contacts[i];
            if c.hellos.contains(&tag) {
                return;
            }
            let new = c.coming.as_mut().and_then(|x| x.session.as_mut());
            if [c.session.as_mut(), new].into_iter().flatten().any(|s| s.seen(&tag, at)) {
                return self.touch(i);
            }
            let new = c.coming.as_ref().and_then(|x| x.session.as_ref());
            if c.session.as_ref().is_some_and(|s| s.ratchet.knows(&tag)) {
                return self.heard(i, block, now, random);
            }
            if new.is_some_and(|s| s.ratchet.knows(&tag)) {
                return self.heard_new(i, block, now, random);
            }
            if [c.session.as_ref(), new].into_iter().flatten().any(|s| s.ratchet.would_be_ours(&tag)) {
                return self.another(i, now);
            }
        }
        let day = day_of(at);
        if self.tags_for != Some(day) {
            self.make_tags(day);
        }
        if let Some(&(i, word)) = self.tags.get(&tag) {
            match word {
                Word::Answer => self.answered(i, block, now, random),
                Word::Theirs => self.greeted(i, block, now, random),
                Word::Ours => {
                    if self.is_mine(i, block) {
                        self.another(i, now);
                    }
                    None
                }
            };
            return;
        }
        if notice_tag(&block[16..40]) == tag {
            self.notice(block, now);
        }
    }

    /// First words can come under the name of the day or of the one before.
    fn make_tags(&mut self, day: u64) {
        let mut tags = HashMap::new();
        for (i, c) in self.contacts.iter().enumerate() {
            for d in [day.saturating_sub(1), day] {
                for slot in 0..SLOTS {
                    if let Some(m) = &c.mine {
                        tags.insert(word_tag(&invite::secret(&m.secret), false, d, slot), (i, Word::Answer));
                    }
                    if c.theirs.is_none() || c.answering.is_some() {
                        continue;
                    }
                    tags.insert(word_tag(&c.pair, !c.first, d, slot), (i, Word::Theirs));
                    tags.insert(word_tag(&c.pair, c.first, d, slot), (i, Word::Ours));
                }
            }
        }
        (self.tags, self.tags_for) = (tags, Some(day));
    }

    /// Somebody wrote as us. While we catch up it means that our notes were set back, and we begin again. Later it
    /// means that another copy is at work right now.
    fn another(&mut self, i: usize, now: u64) {
        let c = &mut self.contacts[i];
        if self.caught {
            c.copied = true;
        } else if c.hello.is_none() {
            c.hello = Some((now, self.me.pace * 30));
        }
        self.touch(i);
    }

    /// "It was me." The conversation goes on here with a new session.
    pub fn go_on(&mut self, n: u32) -> Result<(), Problem> {
        if is_group(n) {
            return self.crowd_goes_on(n);
        }
        let i = self.at(n)?;
        self.contacts[i].copied = false;
        self.contacts[i].hello = Some((0, self.me.pace * 30));
        self.touch(i);
        Ok(())
    }

    /// A block of the session.
    pub(crate) fn heard(&mut self, i: usize, block: &[u8], now: u64, random: Random) {
        let c = &mut self.contacts[i];
        let Some(s) = &mut c.session else { return };
        let was_sure = s.sure;
        let Some(b) = s.open(block, now, &mut c.queue, random) else { return };
        if !was_sure {
            c.hello = None;
            if c.answering.take().is_some() {
                // From now on their hellos have to be known here, like the one from a new phone of theirs.
                self.tags_for = None;
            }
        }
        if b.split && c.hello.is_none() {
            c.hello = Some((now, self.me.pace * 30));
        }
        if let Some(no) = b.confirmed {
            c.confirmed = c.confirmed.max(no);
            let ids: Vec<Id> = (c.log.values_mut())
                .filter(|e| e.mine && !e.draft && e.no <= no && e.gone_at.is_none() && e.gone_after() > 0)
                .map(|e| {
                    e.gone_at = Some(now + u64::from(e.gone_after()));
                    e.id
                })
                .collect();
            ids.iter().for_each(|id| self.keep(i, id));
        }
        let n = self.contacts[i].n;
        self.knocks.heard(n, now);
        self.touch(i);
        if !was_sure {
            self.tell_wish(i, now, random);
        }
        if let Some(b) = &b.bell {
            self.rings(i, b, now);
        }
        for r in &b.records {
            if let Some(r) = Record::read(r) {
                self.record(i, r, now, random);
            }
        }
    }

    fn record(&mut self, i: usize, mut r: Record, now: u64, random: Random) {
        let c = &mut self.contacts[i];
        match r.what {
            What::Got { no } => {
                if no < c.confirmed {
                    // They have lost something that they had. It takes a new session to send it in order.
                    c.requeue(no);
                    c.hello = Some((now, self.me.pace * 30));
                }
                self.remind(i, now, random);
                return;
            }
            What::Renewed(new) => {
                // They ask who has signed for our key. A row of theirs comes to `heard_new`, and here they are known.
                if new.is_none() {
                    self.show_row(i);
                }
                return;
            }
            What::Used => {
                if c.owner.is_none() && !c.first {
                    (c.used, c.hello, c.session, c.answering) = (true, None, None, None);
                    self.tags_for = None;
                }
                return;
            }
            _ if r.no <= c.got_no => return,
            _ => {}
        }
        let (gap, first) = (r.before > c.got_no, c.got_no == 0);
        // After our notes were set back, the stream of theirs may not fit to what we have of it, and a record in between is
        // skipped. If the ones after it were taken, it would come too late when it is sent again, and they would hear that
        // we have it. So we ask for everything from the last one that is certain. If it is missing then as well, they
        // don't have it either.
        if let Some(s) = c.session.as_mut().filter(|_| gap && c.asked != Some(c.got_no)) {
            s.skewed = true;
            c.asked = Some(c.got_no);
            if c.hello.is_none() {
                c.hello = Some((now, self.me.pace * 30));
            }
        }
        if c.session.as_ref().is_some_and(|s| s.skewed) {
            return;
        }
        c.got_no = r.no;
        let unheard = std::mem::take(&mut c.unheard);
        let gap = gap && !unheard;
        self.knocks.came(c.n);
        r.clock = r.clock.min(c.tick(now) + CLOCK_JUMP);
        c.clock = c.clock.max(r.clock);
        r.at = r.at.min(now);
        // It goes right before the message that shows it.
        let id: Id = hash("gap", &[&r.id])[..16].try_into().expect("16");
        if gap && !c.find.contains_key(&id) {
            let g = Record { id, no: 0, before: 0, clock: r.clock.saturating_sub(1), at: now, what: What::Unknown(0) };
            self.insert(i, Entry { body: Body::Note(Note::Gap), ..Entry::new(&g, false, now) });
        }
        let c = &mut self.contacts[i];
        if let (true, true, None, 0, Some(m)) = (first, c.first, c.words, c.their_generation, &c.mine) {
            // From here on no other answer is taken. Only now the number that opens the commitment is told, so whoever
            // answered can't try keys until the words fit.
            let number = m.number;
            c.words = Some(invite::words(&c.words_key, &number));
            self.hi(i, Some(number), now, random);
        }
        let c = &mut self.contacts[i];
        if c.find.contains_key(&r.id) {
            return;
        }
        // Their first hello. A picture goes along, and a name that was saved after they were added.
        let met = matches!(r.what, What::Hi { .. })
            && c.owner.is_none()
            && (!self.face.is_empty() || self.saved > 0 && c.since <= self.saved);
        match &r.what {
            What::Me { name, picture } => {
                if !name.is_empty() {
                    c.their_name = name.clone();
                }
                if c.their_face != *picture {
                    c.their_face = picture.clone();
                    self.changed.insert(face_key(c.n), Some(picture.clone()));
                }
            }
            // One of those that couldn't be read.
            What::Unknown(64) => {}
            What::Hi { name, context, keys, number } => {
                c.their_name = name.clone();
                if c.owner.is_none() {
                    // The owner keys are taken once. Later ones would be the phone's word only.
                    let (owner, many) = keys.who();
                    (c.owner, c.many, c.their_context, c.added) = (Some(owner), many, context.clone(), now);
                    (c.mark, c.list) = (keys.mark(), keys.bytes().to_vec());
                } else if c.list.is_empty() {
                    c.strange = keys.mark() != c.mark;
                    if !c.strange {
                        c.list = keys.bytes().to_vec();
                    }
                }
                if let (false, None, Some(n)) = (c.first, c.words, number) {
                    c.words = (commit(n) == c.committed).then(|| invite::words(&c.words_key, n));
                }
            }
            What::React { to, mark } => {
                let to = *to;
                if let Some(e) = c.entry_mut(&to).filter(|e| e.what() != Some(&What::Taken)) {
                    e.marks[1] = mark.chars().take(8).collect();
                    self.keep(i, &to);
                }
            }
            What::Proof { ask, signature } => {
                let (ask, owner, context) = (*ask, c.owner.filter(|_| !c.many), c.their_context.clone());
                let Some(e) = c.entry_mut(&ask).filter(|e| e.mine && e.proof != Proof::Proven) else { return };
                let Some(q @ What::Ask { .. }) = e.what() else { return };
                let good = |s| owner.is_some_and(|o| prove::holds(q, &context, &o, s));
                e.proof = match signature {
                    None => Proof::No,
                    Some(s) if good(s) => Proof::Proven,
                    Some(_) => Proof::Wrong,
                };
                (e.proof_at, e.signature) = (now, *signature);
                self.keep(i, &ask);
                self.contacts[i].unread += 1;
            }
            What::Move { .. } | What::Lanes { .. } => drop(self.made_move(i, &r, now, random)),
            What::Game(_) => {
                c.unread += 1;
                let (game, own) = (r.id, self.own(i, &r.id));
                self.insert(i, Entry::new(&r, false, now));
                self.after_move(i, &game, 1, &own, now);
            }
            What::Text { .. } | What::File { .. } => {
                c.unread += 1;
                let file = if let What::File { file, .. } = &r.what { Some(file.clone()) } else { None };
                self.insert(i, Entry::new(&r, false, now));
                self.use_spare(file);
            }
            What::Edit { to, text } => {
                let (to, text) = (*to, text.clone());
                self.edited(i, &to, text, r.clock, r.at);
            }
            What::TakeBack { to } => {
                let to = *to;
                self.took_back(i, &to, r.clock);
            }
            What::Call { .. } => {
                let fresh = is_fresh(&r, now);
                self.called(i, r, fresh, now);
            }
            What::Card { group, card } => self.took_card(i, group, card, now),
            What::Welcome { group, part, parts, bytes } => {
                self.took_welcome(i, group, (*part, *parts), bytes, now, random)
            }
            // These make no sense between two.
            What::Changed { .. }
            | What::Marks(_)
            | What::Remove { .. }
            | What::Poll { .. }
            | What::Vote { .. }
            | What::EndPoll { .. }
            | What::Pin { .. }
            | What::ForOne { .. }
            | What::Offer { .. } => {}
            What::Ask { .. } | What::Taken | What::Unknown(_) | What::Invite { .. } | What::Document { .. } => {
                c.unread += 1;
                self.insert(i, Entry::new(&r, false, now));
            }
            What::Quiet(quiet) => {
                let (n, quiet) = (c.n, *quiet);
                self.wished(n, quiet);
            }
            What::Introduce { wallet, invitation, way, row } => {
                let who = kin::Known { list: &c.list, context: &c.their_context };
                c.kin.asks(*wallet, [invitation, way, row], &who, now);
            }
            What::Rows(all) => {
                let who = kin::Known { list: &c.list, context: &c.their_context };
                for (wallet, row) in all {
                    c.kin.row(*wallet, row, &who, now);
                }
            }
            What::Got { .. } | What::Used | What::Renewed(_) => {}
        }
        if met {
            self.tell_me(i, now, random);
        }
        self.touch(i);
    }

    pub(crate) fn use_spare(&mut self, f: Option<File>) {
        for name in f.iter().flat_map(|f| f.parts.iter().map(|h| piece_name(&f.seal(), h))) {
            if let Some(k) = self.spare.iter().position(|(n, _)| *n == name) {
                let (_, body) = self.spare.remove(k).expect("just found");
                if self.is_wanted(&name, &body) {
                    self.pieces.insert(name);
                    self.changed.insert(piece_key(&name), Some(body));
                }
            }
        }
    }

    // ---- first words ------------------------------------------------------------------------------------

    /// Somebody answers an invitation of ours.
    fn answered(&mut self, i: usize, block: &[u8], now: u64, random: Random) -> Option<()> {
        let c = &self.contacts[i];
        let mine = c.mine.as_ref()?;
        let me = self.me.branch.at(&c.context);
        let secret = invite::secret(&mine.secret);
        let whole = mine.invitation(me.point).whole();
        let h = hear(block, &secret, &[&me.point, &whole], &me, Some(&mine.once), random)?;
        let mut r = Reader(&h.more);
        let (counter, number) = (r.num()?, r.array::<16>()?);
        let code = invite::second(&number, &mine.invitation(me.point), &h.from);
        let c = &mut self.contacts[i];
        let theirs = c.scanned.is_none_or(|s| s == code);
        if !theirs || c.theirs.is_some_and(|t| t != h.from) {
            // An invitation is for one. The other one is told, and so are we.
            c.second = true;
            let mut other = Session::new(h.ratchet, true);
            let r = Record { id: [0; 16], no: 0, before: 0, clock: 0, at: 0, what: What::Used };
            let queue = VecDeque::from([Waiting::new(0, &r.write())]);
            if self.loose.len() < 8 {
                self.loose.push_back(other.seal(&queue, 0, now, random).1);
            }
            self.touch(i);
            return None;
        }
        let begun = c.theirs.is_some() && (c.got_no > 0 || c.words.is_some());
        if begun || counter <= c.heard || counter > now + 2 * DAY {
            return None;
        }
        (c.met, c.scanned) = (c.met || c.scanned.is_some(), None);
        (c.heard, c.second_code, c.theirs) = (counter, code, Some(h.from));
        (c.pair, c.words_key) = (h.agreed.pair, h.agreed.words);
        c.requeue(0);
        c.session = Some(Session::new(h.ratchet, true));
        self.tags_for = None;
        self.touch(i);
        self.tell_wish(i, now, random);
        Some(())
    }

    /// Whether a hello with our tag was made with our key. Others can know the tag, like somebody who had our old phone.
    fn is_mine(&self, i: usize, block: &[u8]) -> bool {
        let c = &self.contacts[i];
        let shared = c.theirs.and_then(|t| self.me.branch.at(&c.context).shared(&t));
        shared.is_some_and(|s| hello::marked(&s, block))
    }

    /// Somebody we know begins a new session.
    fn greeted(&mut self, i: usize, block: &[u8], now: u64, random: Random) -> Option<()> {
        let c = &self.contacts[i];
        let me = self.me.branch.at(&c.context);
        let (h, by_old) = match hear(block, &c.pair, &[&me.point], &me, None, random) {
            Some(h) => (h, false),
            None => {
                let me = self.me.old.as_ref()?.at(&c.context);
                (hear(block, &c.pair, &[&me.point], &me, None, random)?, true)
            }
        };
        let mut r = Reader(&h.more);
        let (counter, got, generation) = (r.num()?, r.num()?, r.num()?.try_into().ok()?);
        let new_phone = c.theirs != Some(h.from);
        // A new phone counts from the start, and its generation can't come twice. One far ahead would shut out all that follow.
        if (counter <= c.heard && !new_phone) || counter > now + 2 * DAY {
            return None;
        }
        if new_phone {
            let kind = r.byte()?;
            if kind != BOTH {
                // The one before it had only one of the two signatures, and isn't taken any more.
                self.contacts[i].newer |= kind > BOTH;
                self.touch(i);
                return None;
            }
            let renewal: Renewal = r.array()?;
            let asks = r.byte() == Some(ASKS);
            let good = |o| !c.many && renews(&o, &c.their_context, generation, &h.from, &renewal);
            if generation <= c.their_generation || !c.owner.is_some_and(good) {
                return None;
            }
            let session = (!by_old).then(|| Session::new(h.ratchet, true));
            let queue = VecDeque::from([aside(What::Got { no: 0 }), aside(What::Renewed(None))]);
            let (key, since, early) = (h.from, now, vec![]);
            let turn = true;
            self.comes(
                i,
                Coming { key, generation, renewal, counter, got, since, session, queue, early, turn, heard: now },
                now,
            )?;
            if asks {
                self.show_row(i);
            }
            return Some(());
        }
        // The signature of theirs that can stand in between is of the key that is known here already.
        let asks = match r.byte() {
            Some(BOTH) => r.array::<96>().and_then(|_| r.byte()) == Some(ASKS),
            b => b == Some(ASKS),
        };
        let again = Some((now, self.me.pace * 30));
        let c = &mut self.contacts[i];
        let long_ago = now > c.said + self.me.pace * 30;
        if by_old {
            // They don't know our present key. Our own hello has it. Whoever has our old phone can forge
            // this, if they know a signature of the other one's device. All they get is one more hello.
            if long_ago {
                (c.hello, c.session) = (again, None);
            }
            self.touch(i);
            return None;
        }
        let waiting = c.hello.is_some() && c.session.as_ref().is_some_and(|s| !s.sure);
        if waiting && c.first {
            // Both began at once. The one who invited goes first, and says it again if that was long ago.
            if long_ago {
                c.hello = again;
            }
            self.touch(i);
            return None;
        }
        c.heard = counter;
        c.requeue(got);
        c.hello = None;
        c.queue.push_front(aside(What::Got { no: c.got_no }));
        c.session = Some(Session::new(h.ratchet, true));
        if asks {
            self.show_row(i);
        }
        self.remind(i, now, random);
        self.touch(i);
        self.tell_wish(i, now, random);
        Some(())
    }

    /// A hello by a key that we don't know yet, with the first of its two signatures. The last hello counts. Nothing that is there is touched, so
    /// if it was a false one, nothing is lost.
    fn comes(&mut self, i: usize, mut new: Coming, now: u64) -> Option<()> {
        let pace = self.me.pace;
        let c = &mut self.contacts[i];
        let long_ago = now > c.said + pace * 30;
        if let Some(x) = c.coming.as_ref().filter(|x| x.key == new.key) {
            if new.counter <= x.counter {
                return None;
            }
            new.since = x.since;
            // Both began at once, or ours is on its way and they said theirs again. The one who invited goes first, and says it again if that was
            // long ago.
            let ours = x.session.is_some() && !x.is_sure();
            if !long_ago && (ours && c.first || new.session.is_none() && x.session.is_some()) {
                return None;
            }
        }
        if new.session.is_none() {
            // It speaks to the key that we had before. Our own hello has the new one.
            new.queue.clear();
            c.hello = Some((now, pace * 30));
        }
        c.coming = Some(Box::new(new));
        self.touch(i);
        Some(())
    }

    /// Our row, for somebody who has asked for it.
    fn show_row(&mut self, i: usize) {
        let list = List::of(&self.me.watches, &self.contacts[i].context);
        let c = &mut self.contacts[i];
        let (Some(row), Some(list)) = (&c.moved, list) else { return };
        let what = aside(What::Renewed(Some(Box::new((list, row.write())))));
        let (session, queue) = match c.coming.as_mut().filter(|x| x.is_sure()) {
            Some(x) => (&x.session, &mut x.queue),
            None => (&c.session, &mut c.queue),
        };
        // As long as it is on its way, nobody gets it twice.
        if !queue.iter().any(Waiting::is_row) {
            if session.as_ref().is_some_and(Session::is_fresh) {
                queue.push_front(what);
            } else {
                queue.push_back(what);
            }
        }
        self.touch(i);
    }

    /// A block over the session with a key that isn't taken yet.
    fn heard_new(&mut self, i: usize, block: &[u8], now: u64, random: Random) {
        let c = &mut self.contacts[i];
        let Some(x) = &mut c.coming else { return };
        let Some(s) = &mut x.session else { return };
        let Some(b) = s.open(block, now, &mut x.queue, random) else { return };
        x.heard = now;
        if b.split {
            // They say hello again.
            c.coming = None;
            return self.touch(i);
        }
        let mut row = None;
        let mut asked = false;
        for r in b.records {
            match Record::read(&r).map(|r| r.what) {
                Some(What::Got { no }) if row.is_none() => x.got = no,
                Some(What::Renewed(None)) => asked = true,
                Some(What::Renewed(Some(new))) if row.is_none() => row = Some(new),
                // What is lost here, they send again once they hear that it is missing.
                Some(_) if x.early.iter().map(Vec::len).sum::<usize>() + r.len() < EARLY_MOST => x.early.push(r),
                _ => {}
            }
        }
        if asked {
            self.show_row(i);
        }
        self.touch(i);
        if let Some(new) = row {
            self.renewed(i, &new.0, &new.1, now, random);
        }
    }

    /// The row for the key that is coming. If both owner keys from the first day have signed it, it takes the place of the old one.
    fn renewed(&mut self, i: usize, list: &List, row: &[u8], now: u64, random: Random) {
        let c = &mut self.contacts[i];
        let Some(x) = c.coming.take() else { return };
        let holds = |b: &Both| {
            (b.key, b.generation) == (x.key, x.generation)
                && list.mark() == c.mark
                && list.owners(CHAT).is_some_and(|o| b.holds(CHAT, &c.their_context, o))
        };
        let Some(row) = Both::read(row).filter(holds) else { return self.touch(i) };
        (c.theirs, c.their_generation, c.replaced) = (Some(x.key), x.generation, Some(row.renewal()));
        // It numbers its records by its own clock, and the old one's may have been ahead.
        (c.got_no, c.asked, c.newer) = (0, None, false);
        if c.list.is_empty() {
            c.list = list.bytes().to_vec();
        }
        (c.heard, c.hello, c.answering) = (x.counter, None, None);
        c.requeue(x.got);
        let rest = std::mem::replace(&mut c.queue, x.queue);
        c.queue.extend(rest);
        c.session = x.session;
        self.tags_for = None;
        let n = c.n;
        self.forget_wishes(n);
        self.note(i, Note::NewPhone, now, random);
        // It has only the mark of our owner keys.
        self.hi(i, None, now, random);
        // A new phone doesn't have the picture either.
        if !self.face.is_empty() {
            self.tell_me(i, now, random);
        }
        let ours = self.contacts[i].kin.ours();
        if !ours.is_empty() {
            self.push(i, What::Rows(ours), now, random);
        }
        self.remind(i, now, random);
        self.touch(i);
        self.tell_wish(i, now, random);
        for r in x.early.iter().filter_map(|r| Record::read(r)) {
            self.record(i, r, now, random);
        }
    }

    /// Our own first word, for the first time or again.
    fn greet(&mut self, i: usize, now: u64, random: Random) -> Option<(Tag, Vec<u8>)> {
        let c = &self.contacts[i];
        let me = self.me.branch.at(&c.context);
        let quiet = now > c.coming.as_ref().map_or(now, |x| x.heard) + self.me.pace * 30;
        // If nothing comes from that phone any more, it may have been replaced too. The next one still understands what is said to it.
        let new = c.coming.as_ref().filter(|x| (!x.is_sure() || quiet) && c.answering.is_none());
        let to_new = new.is_some_and(|x| x.turn);
        let known = if to_new { new?.key } else { c.theirs? };
        let mut slot = [0];
        random(&mut slot);
        let (day, slot) = (now / DAY, slot[0] % SLOTS);
        let counter = (c.said + 1).max(now);
        let mut w = Writer::default();
        w.num(counter);
        let (tag, block, agreed, ratchet) = if let Some(a) = &c.answering {
            w.raw(&c.number);
            let (secret, to) = (invite::secret(&a.secret), To { once: Some(a.once), known });
            let tag = word_tag(&secret, false, day, slot);
            let (b, a, r) = say(tag, &secret, &[&known, &a.whole()], &me, &to, &w.0, random)?;
            (tag, b, a, r)
        } else {
            w.num(if to_new { 0 } else { c.got_no });
            w.num(self.me.generation.into());
            if let Some(row) = &c.moved {
                w.byte(BOTH);
                w.raw(&row.renewal());
            }
            if to_new {
                w.byte(ASKS);
            }
            let tag = word_tag(&c.pair, c.first, day, slot);
            let (b, a, r) = say(tag, &c.pair, &[&known], &me, &To { once: None, known }, &w.0, random)?;
            (tag, b, a, r)
        };
        let c = &mut self.contacts[i];
        c.said = counter;
        c.hellos.push(tag);
        if c.hellos.len() > 32 {
            c.hellos.remove(0);
        }
        if c.answering.is_some() {
            (c.pair, c.words_key) = (agreed.pair, agreed.words);
        }
        if let Some(x) = c.coming.as_mut().filter(|x| !x.is_sure() || quiet) {
            x.turn = !to_new;
            if to_new {
                x.queue.clear();
                x.session = Some(Session::new(ratchet, false));
            } else {
                c.queue.retain(|w| w.no > 0);
                c.session = Some(Session::new(ratchet, false));
            }
        } else {
            c.queue.retain(|w| w.no > 0);
            c.session = Some(Session::new(ratchet, false));
        }
        let wait = c.hello.map_or(self.me.pace * 30, |h| h.1).max(1);
        c.hello = Some((now + wait, (wait * 2).min(DAY)));
        self.tags_for = None;
        self.touch(i);
        Some((tag, block))
    }

    // ---- putting ----------------------------------------------------------------------------------------

    /// The next block and where it goes. There is always one, whether or not there is something to say.
    /// `changes` has to be written down before it is put.
    pub fn putting(&mut self, now: u64, random: Random) -> (Sheet, u32, Vec<u8>) {
        if self.pending.is_none() {
            self.crowds(now, random);
            let (tag, block) = self.next_block(now, random);
            self.pending = Some(Pending { tag, block });
        }
        let (sheet, n) = self.pool.end(now);
        (sheet, n, self.pending.as_ref().expect("just made").block.clone())
    }

    /// What the host said. If it is stored, we have to find it there when we read next. If the place was taken or nobody
    /// knows, the same block is put at the next one.
    pub fn put_was(&mut self, p: Option<Put>) {
        if p == Some(Put::Stored) {
            self.pending = None;
        }
    }

    fn next_block(&mut self, now: u64, random: Random) -> (Tag, Vec<u8>) {
        self.turns += 1;
        let ready = |c: &Contact| {
            if c.copied || c.needs_device || c.used {
                return false;
            }
            if let Some(w) = &c.crowd {
                return w.wants(now);
            }
            c.hello.is_some_and(|(at, _)| at <= now && c.theirs.is_some())
                || c.session.as_ref().is_some_and(|s| s.sure && c.hello.is_none() && s.wants(&c.queue))
                || c.coming.as_ref().is_some_and(|x| x.wants())
        };
        // The one who waited longest.
        let next =
            (0..self.contacts.len()).filter(|i| ready(&self.contacts[*i])).min_by_key(|i| self.contacts[*i].served);
        // Loose ones take turns with the contacts, so nobody can hold those up by answering an old invitation again and again.
        if let (Some(i), true) = (next, self.loose.is_empty() || self.turns.is_multiple_of(2)) {
            self.contacts[i].served = self.turns;
            if self.contacts[i].crowd.is_some() {
                if let Some(b) = self.crowd_next(i, now, random) {
                    return b;
                }
            } else if let Some(x) = self.contacts[i].coming.as_mut().filter(|x| x.wants()) {
                let b = x.session.as_mut().expect("wants").seal(&x.queue, self.pool.read_to(), now, random);
                self.touch(i);
                return b;
            } else if self.contacts[i].hello.is_some() {
                if let Some(b) = self.greet(i, now, random) {
                    return b;
                }
            } else {
                self.touch(i);
                let (read, c) = (self.pool.read_to(), &mut self.contacts[i]);
                return c.session.as_mut().expect("ready").seal(&c.queue, read, now, random);
            }
        }
        if self.loose.is_empty() {
            // A group can use a block that would say nothing.
            let could = |c: &Contact| !c.needs_device && c.crowd.as_ref().is_some_and(|w| w.could(now));
            let all = (0..self.contacts.len()).filter(|i| could(&self.contacts[*i]));
            if let Some(i) = all.min_by_key(|i| self.contacts[*i].served) {
                self.contacts[i].served = self.turns;
                if let Some(b) = self.crowd_next(i, now, random) {
                    return b;
                }
            }
        }
        let block = self.loose.pop_front().unwrap_or_else(|| {
            let mut b = vec![0; BLOCK];
            random(&mut b);
            b
        });
        (block[..16].try_into().expect("16"), block)
    }

    /// The message with the file is at the host, so the parts are announced now. Those who wait for them know by then
    /// that they are theirs.
    fn announce_now(&mut self, random: Random) {
        let contacts = &self.contacts;
        let mut ready = vec![];
        self.announce.retain(|(n, no, names)| {
            let Some(c) = contacts.iter().find(|c| c.n == *n) else { return false };
            let there = *no <= c.confirmed || c.session.as_ref().is_some_and(|s| s.sure && s.reached(&c.queue, *no));
            if there {
                ready.push(names.clone());
            }
            !there
        });
        for c in &mut self.contacts {
            if let Some(w) = &mut c.crowd {
                let new = w.announced(&c.log, &c.find);
                if !new.is_empty() {
                    self.dirty.insert(c.n);
                }
                ready.extend(new);
            }
        }
        for names in ready {
            let mut salt = [0; 24];
            random(&mut salt);
            let front = [&notice_tag(&salt)[..], &salt].concat();
            let sealed = seal(&hash("notice", &[&salt]), &front, &pad(&names.concat(), BLOCK - 40 - 16));
            self.loose.push_back([front, sealed].concat());
            self.me_dirty = true;
        }
    }

    // ---- as time goes by --------------------------------------------------------------------------------

    /// Deletes what disappears, ends old invitations, and seals old messages.
    pub fn tick(&mut self, now: u64, random: Random) {
        for i in (0..self.contacts.len()).filter(|i| !self.contacts[*i].is_alone()).collect::<Vec<_>>() {
            self.begin_to_go(i, now);
            self.drop_gone(i, now);
            let c = &mut self.contacts[i];
            if c.mine.is_some() && now > c.since + INVITATION_DAYS * DAY {
                c.mine = None;
                self.tags_for = None;
                self.touch(i);
            }
            let c = &mut self.contacts[i];
            let over = c.coming.as_ref().is_some_and(|x| now > x.since + COMING_DAYS * DAY);
            if over {
                c.coming = None;
            }
            if c.kin.tick(now) || over {
                self.touch(i);
            }
        }
        if !self.shown.is_empty() && now >= self.shown_until {
            self.close_old();
        }
        if self.fetched.0 != now / DAY {
            self.fetched = (now / DAY, 0);
            let n = self.later.len().min((COMMON_DAY >> 20).saturating_sub(self.fetch.len()));
            self.fetch.extend(self.later.drain(..n));
            self.me_dirty |= n > 0;
        }
        self.seal_old(now, random);
    }

    /// The same for notes to oneself, by the clock of this phone, since they have to go without a host too. No host's clock can touch
    /// them.
    pub fn tick_alone(&mut self, now: u64, random: Random) {
        if let Ok(i) = self.here(SELF) {
            self.drop_gone(i, now);
            self.seal_alone(i, now, random);
        }
        if !self.shown.is_empty() && now >= self.shown_until {
            self.close_old();
        }
    }

    fn drop_gone(&mut self, i: usize, now: u64) {
        let gone = self.contacts[i].log.values().filter(|e| e.gone_at.is_some_and(|g| g <= now));
        for id in gone.map(|e| e.id).collect::<Vec<_>>() {
            self.forget(i, &id);
            self.erase(i, &id);
        }
    }

    // ---- other apps -------------------------------------------------------------------------------------

    /// Asks somebody to use another app with us too. The invitation and the way to the server come from that app, and `row` if our key there isn't the first one.
    pub fn introduce(
        &mut self,
        n: u32,
        wallet: u32,
        (invitation, way): (&[u8], &[u8]),
        row: Option<&Both>,
        now: u64,
        random: Random,
    ) -> Result<(), Problem> {
        let i = self.one_person(n)?;
        let of = Invitation::of(wallet, invitation).filter(|i| row.is_none_or(|r| r.key == i.known));
        if wallet == CHAT || kin::context_in(wallet, "chat/").is_none() || of.is_none() || way.len() > WAY_MOST {
            return Err("This isn’t an invitation for another app.");
        }
        let c = &mut self.contacts[i];
        if !c.kin.may_ask(wallet, now) {
            return Err("You already asked them in the last two weeks.");
        }
        let row = row.map(|r| r.write()).unwrap_or_default();
        self.push(i, What::Introduce { wallet, invitation: invitation.to_vec(), way: way.to_vec(), row }, now, random);
        Ok(())
    }

    /// Tells somebody our new key in another app, once the owner key has signed for it. A new phone of theirs hears it again.
    pub fn tell_row(&mut self, n: u32, wallet: u32, row: Both, now: u64, random: Random) -> Result<(), Problem> {
        let i = self.one_person(n)?;
        let c = &mut self.contacts[i];
        let watch = self.me.watches.iter().find(|w| w.wallet == wallet && wallet != CHAT);
        let context = kin::context_in(wallet, &c.context);
        let good = watch.zip(context).and_then(|(w, context)| {
            let owners = Owners { m: 1, seeds: vec![(w.owner(&context)?, kin::owner_hash(w, &context))] };
            Some(row.holds(wallet, &context, &owners))
        });
        if good != Some(true) {
            return Err("Your device hasn’t signed for that key.");
        }
        let bytes = row.write();
        if c.kin.own(wallet, row) {
            self.push(i, What::Rows(vec![(wallet, bytes)]), now, random);
        }
        Ok(())
    }

    /// The question about another app is answered, one way or the other. Nothing is sent.
    pub fn card_over(&mut self, n: u32, wallet: u32) -> Result<Option<kin::Card>, Problem> {
        let i = self.here(n)?;
        let card = self.contacts[i].kin.over(wallet);
        self.touch(i);
        Ok(card)
    }

    fn one_person(&self, n: u32) -> Result<usize, Problem> {
        let i = self.here(n)?;
        let c = &self.contacts[i];
        match c.is_alone() || c.crowd.is_some() || c.owner.is_none() {
            true => Err("You have to be connected with them first."),
            false => Ok(i),
        }
    }

    /// A contact for the other apps on this phone that show the same people.
    pub fn person(&self, n: u32) -> Option<Person> {
        let c = self.contact(n).filter(|c| c.crowd.is_none() && c.owner.is_some())?;
        let checked = match (c.met, c.compared) {
            (true, _) => Checked::Scanned,
            (_, true) => Checked::Words,
            _ => Checked::No,
        };
        Some(Person {
            number: c.person,
            name: c.name.clone(),
            their_name: c.their_name.clone(),
            context: c.context.clone(),
            their_context: c.their_context.clone(),
            checked,
            generation: if c.replaced.is_some() { c.their_generation } else { 0 },
            list: c.list.clone(),
            rows: c.kin.rows.iter().map(|(w, s)| (*w, s.clone())).collect(),
        })
    }

    // ---- a new phone ------------------------------------------------------------------------------------

    /// The contacts that the device hasn't signed for yet, with as many as it can do at once in each request.
    pub fn moves(&self) -> Vec<(Vec<u32>, Request)> {
        let all: Vec<&Contact> = self.contacts.iter().filter(|c| c.needs_device).collect();
        let names = |some: &[&Contact]| some.iter().map(|c| c.context.clone()).collect();
        let q = |some| Request::Replace { names: names(some), generation: self.me.generation };
        all.chunks(NAMES_AT_ONCE).map(|some| (some.iter().map(|c| c.n).collect(), q(some))).collect()
    }

    /// Our watch-only key for Messages.
    pub fn watch(&self) -> &crate::tree::Watch {
        &self.me.watches[0]
    }

    /// Whether this is the watch-only key that this phone was set up with.
    pub fn is_owner(&self, watch: &crate::tree::Watch) -> bool {
        self.me.watches[0] == *watch
    }

    /// The device's answer to one of the requests in `moves`, for these contacts.
    pub fn moved(&mut self, ns: &[u32], a: &Answer) -> Result<(), Problem> {
        let all = ns.iter().map(|n| self.here(*n)).collect::<Result<Vec<_>, _>>()?;
        let names: Vec<String> = all.iter().map(|i| self.contacts[*i].context.clone()).collect();
        let Answer::Replaced(rows) = a else { return Err("This isn’t the right code.") };
        let ours = |(name, row): (&String, &Both)| {
            row.key == self.me.branch.at(name).point && row.half == self.me.branch.half(name)
        };
        let good = names.iter().zip(rows).all(ours);
        let q = Request::Replace { names, generation: self.me.generation };
        if !good || !q.fits(a, Some(&self.me.watches[0])) {
            return Err("This isn’t your device’s answer to it.");
        }
        for (i, row) in all.into_iter().zip(rows) {
            let c = &mut self.contacts[i];
            (c.moved, c.needs_device) = (Some(row.clone()), false);
            match &mut c.crowd {
                Some(w) => w.proof = Some(row.renewal()),
                None => c.hello = Some((0, self.me.pace * 30)),
            }
            self.touch(i);
        }
        Ok(())
    }

    pub(crate) fn restored(me: Me, now: u64) -> Phone {
        let mut p = Phone::with(me, Pool::back(now, 0));
        p.me_dirty = true;
        p
    }

    pub(crate) fn restore(&mut self, k: Known, now: u64, random: Random) {
        let n = self.me.next_contact;
        self.me.next_contact += 1;
        let mut c = Contact::new(n, &k.name, k.context, k.first, now);
        (c.their_name, c.their_context, c.owner) = (k.their_name, k.their_context, Some(k.owner));
        (c.theirs, c.their_generation, c.replaced) = (Some(k.theirs), k.their_generation, k.replaced);
        // The books of this key begin now, so the next new phone looks for the first one from here on.
        (c.pair, c.got_no, c.added) = (k.pair, k.got_no.min(now << 12), now);
        (c.met, c.compared, c.needs_device) = (k.met, k.compared, true);
        (c.many, c.person, c.mark) = (k.many, k.person, k.mark);
        c.unheard = true;
        self.contacts.push(c);
        self.note(self.contacts.len() - 1, Note::Restored, now, random);
    }

    pub(crate) fn known(&self) -> Vec<Known> {
        let of = |c: &Contact| {
            Some(Known {
                name: c.name.clone(),
                their_name: c.their_name.clone(),
                context: c.context.clone(),
                their_context: c.their_context.clone(),
                first: c.first,
                owner: c.owner?,
                theirs: c.theirs?,
                their_generation: c.their_generation,
                replaced: c.replaced,
                pair: c.pair,
                got_no: c.got_no,
                added: c.added,
                met: c.met,
                compared: c.compared,
                many: c.many,
                person: c.person,
                mark: c.mark,
            })
        };
        self.contacts.iter().filter_map(of).collect()
    }
}

/// A contact in the address book.
#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) struct Known {
    pub name: String,
    pub their_name: String,
    pub context: String,
    pub their_context: String,
    pub first: bool,
    pub owner: Point,
    pub theirs: Point,
    pub their_generation: u32,
    pub replaced: Option<Renewal>,
    pub pair: Key,
    pub got_no: u64,
    pub added: u64,
    pub met: bool,
    pub compared: bool,
    pub many: bool,
    pub person: [u8; 16],
    pub mark: Key,
}

#[cfg(test)]
#[path = "attacks.rs"]
mod attacks;
