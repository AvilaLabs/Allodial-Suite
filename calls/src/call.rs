//! One call: finding each other, what is said and shown, what is sent again, and over which way.

use crate::ear::{Ear, FRAME_TIME};
use crate::eye::{Eye, Shown};
use crate::keys::{Ends, Once, Ring, AROUND, JOIN};
use crate::lag::Lag;
use crate::mend;
use crate::note::{is_fit, plain, Blank, Can, Codec, Note, ALL};
use crate::photo::{self, Fit, In, Out, Photo};
use crate::rate::{Came, Control, Rate};
use crate::relay::{seen, show, Mood, Ticket, SEEN};
use crate::small::{self, Allowance};
use crate::strain::Strain;
use crate::wire::{Part, Piece, Report, BODY, OUTSIDE, PIECE, PIECES, STEP, TOLD, TOLD_SHORT};
use crate::{Random, Time, MS, SECOND};
use std::collections::{BTreeMap, VecDeque};
use std::net::SocketAddr;
use suite_core::wire::Writer;

/// A frame of the voice with its length in front, always filled up to this.
pub const VOICE: usize = 81;
pub const VOICE_THRIFTY: usize = 41;
/// Without an answer the phone stops ringing.
pub const RINGS: Time = 45 * SECOND;
/// Nothing is heard for this long, and the call is over.
const GIVE_UP: Time = 20 * SECOND;
/// So many lines about the pictures are kept.
const STORY: usize = 200;
/// The voice comes every 20 ms, so after this something is wrong with the way.
const SILENT: Time = 400 * MS;
/// Five packets of the voice in a row are missing. From then on it goes both ways, until it is clear which one works.
const LAPSE: Time = 100 * MS;
/// A frame of the codec in which nothing is heard. With the microphone off or the call on hold, this side sends it as steadily as a voice, so
/// nobody on the way can tell.
const SILENCE: [u8; 3] = [0xf8, 0xff, 0xfe];
/// So many of the last frames go along then, so that nothing said in the meantime is missing.
const KEPT: usize = 11;
const STORE: usize = 512;
/// The most that is used through the server, directly, and when saving data.
const MOST_RELAY: f64 = 4_000_000.0;
const MOST_DIRECT: f64 = 8_000_000.0;
const MOST_THRIFTY: f64 = 350_000.0;
/// How far a picture may be behind its sound on a bad line, in microseconds.
const MOST_BEHIND: i64 = 40_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Way {
    At(SocketAddr),
    /// Through the protected connection to the host.
    Stream,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Ended,
    Declined,
    Busy,
    NoAnswer,
    Lost,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    /// Their phone hasn't been reached yet.
    Calling,
    /// It rings there.
    Rings,
    /// It rings here.
    Incoming,
    Talking,
    Over(Why),
}

/// The sizes of a picture, by the lines of its shorter side, and the bits per second from which each looks good.
const SIZES: [(u16, f64); 6] = [(1080, 2.6e6), (720, 0.9e6), (540, 0.5e6), (360, 0.22e6), (270, 0.12e6), (180, 0.0)];

/// What the encoder shall do.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Order {
    /// Whether the next picture is wanted at all.
    pub go: bool,
    /// It has to stand for itself.
    pub whole: bool,
    pub bits: u32,
    /// The shorter side in lines, and pictures per second.
    pub lines: u16,
    pub each: u8,
    pub codec: Codec,
}

/// What is known about the other side.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Other {
    pub muted: bool,
    pub picture: bool,
    pub turn: u8,
    /// Why none comes.
    pub blank: Blank,
    pub thrifty: bool,
    /// Our call waits there.
    pub held: bool,
    /// How many lines of our picture somebody looks at. None if they haven't said, and that is all of them.
    pub sees: Option<u16>,
    /// How many pictures in a second are enough for them. All, if they haven't said.
    pub each: Option<u8>,
    /// Our voice arrives badly there.
    pub weak: bool,
    pub can: Vec<Can>,
    /// The small things that their app knows. None until it has said.
    pub knows: Vec<u8>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Numbers {
    /// Time to the other side and back, and in the queue.
    pub round: Time,
    pub queue: Time,
    pub rate: f64,
    pub loss: f64,
    pub sent: u64,
    pub heard: u64,
    pub direct: bool,
    /// Much of the voice has to be made up, or nothing came for a moment.
    pub weak: bool,
    /// Nothing comes at all.
    pub gone: bool,
    pub again: u64,
    pub repairs: u64,
    pub mended: u64,
}

/// Which means are used. The tests turn some off to see what they are good for.
#[derive(Clone, Copy, Debug)]
pub struct Means {
    pub copies: bool,
    pub repairs: bool,
    pub again: bool,
    /// The pictures give way when this phone can't keep up.
    pub yields: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Fate {
    Flying,
    Came,
    Lost,
}

struct Sent {
    at: Time,
    size: usize,
    piece: Option<u32>,
    voice: Option<u32>,
    group: u32,
    path: usize,
    fate: Fate,
}

struct Stored {
    bytes: Vec<u8>,
    at: Time,
    spare: bool,
    got: bool,
}

struct Path {
    to: Way,
    heard: Time,
    round: Option<Time>,
    /// Tests that weren't answered yet, and how many were in a row.
    tests: VecDeque<([u8; 8], Time)>,
    good: u8,
    next: Time,
    /// Tests to an address that has never answered.
    vain: u32,
    /// Packets that came this way since the last one on the way in use, and when the first of them did.
    alone: (u32, Time),
    /// The rate when it was last in use.
    rate: Option<(f64, Time)>,
}

/// So many tests to one address that never answers are sent quickly, and to all such addresses together. Somebody could name an address that
/// belongs to somebody else.
const VAIN: u32 = 30;
const VAIN_ALL: f64 = 150.0;

impl Path {
    fn new(to: Way) -> Path {
        Path { to, heard: 0, round: None, tests: VecDeque::new(), good: 0, next: 0, vain: 0, alone: (0, 0), rate: None }
    }
}

struct Burst {
    id: u32,
    rate: f64,
    left: usize,
}

pub struct Call {
    strain: Strain,
    story: Vec<String>,
    lag: Lag,
    /// There is no room for even the smallest picture, and since when it is the other way than this says.
    narrow: (bool, Time),
    /// How long there has to be room again until they come back. Longer each time that it was too early.
    patience: Time,
    /// When the last picture went out, or when none was wanted.
    painted: Time,
    /// When they came back the last time after there was no room for them.
    back: Time,
    /// What the person here wants: to be seen, how it is turned, and how many lines of theirs somebody looks at.
    films: (bool, u8),
    looks: Option<u16>,
    /// How much of the voice was made up, and how much there was, when the step changed the last time.
    since_step: (u64, u64),
    /// How much of it was made up because of this phone, as it was counted the last time.
    ours: u64,
    ring: Ring,
    once: Once,
    caller: bool,
    ends: Option<Ends>,
    /// Their first words were answered, so they have the keys as well.
    sure: bool,
    state: State,
    since: Time,
    began: Option<Time>,
    now: Time,
    vain: f64,
    vain_at: Time,
    // The ways. The first is the host, and `path` is the one in use.
    ticket: Option<(Ticket, u64, Time, Time)>,
    paths: Vec<Path>,
    path: usize,
    /// Whether this side allows a direct way, and where it could be reached.
    direct: bool,
    places: Vec<SocketAddr>,
    told_places: bool,
    their_places: bool,
    mirror: Option<SocketAddr>,
    both_until: Time,
    /// The way in use has gone silent, and until when frames of the voice from before that go along.
    lapse: bool,
    refill: Time,
    moved: Time,
    // Notes.
    notes: VecDeque<(u32, Vec<u8>, Time)>,
    note: u32,
    their_note: u32,
    owe_noted: bool,
    pub other: Other,
    /// The phone that is called rings.
    rings: bool,
    can: Vec<Can>,
    // Small things: what may go and what is taken, for drawings and for the rest, and what waits to be fetched.
    gives: [Allowance; 2],
    takes: [Allowance; 2],
    smalls: VecDeque<(u8, Vec<u8>)>,
    photo: Option<Photo>,
    /// What still has to be said about a photo, if it couldn't be at once.
    photo_says: Vec<Vec<u8>>,
    came: u32,
    // What was sent.
    sent: VecDeque<Sent>,
    sent_first: u32,
    round: Time,
    control: Box<dyn Control>,
    acked: Time,
    losses: VecDeque<(Time, usize, usize)>,
    loss: f64,
    /// The last packets with a voice, and whether they were lost.
    voices_lost: BTreeMap<u32, bool>,
    // What came.
    arrived: BTreeMap<u32, Time>,
    newest: Option<u32>,
    reported: [u32; 2],
    report_at: Time,
    hurry: bool,
    much_comes: Time,
    last: Time,
    joined: Time,
    answers: Vec<(Way, [u8; 8])>,
    // The voice.
    pub ear: Ear,
    said: VecDeque<Vec<u8>>,
    voice: u32,
    voices: VecDeque<Part>,
    /// When the first frame of the voice was recorded, on average over the last ones.
    zero: Option<f64>,
    copies: usize,
    calm: Time,
    pub muted: bool,
    thrifty: bool,
    held: bool,
    /// When the next frame of silence is due, if this side makes them.
    hush: Option<Time>,
    /// What the ear had to play and to make up at each of the last seconds, and what follows from it.
    quality: VecDeque<(Time, u64, u64)>,
    weak: bool,
    sees: (Option<u16>, u8),
    // The picture.
    pub eye: Eye,
    on: bool,
    turn: u8,
    blank: Blank,
    picture: u32,
    base: Option<u32>,
    whole: bool,
    last_whole: (u32, Time),
    fresh: VecDeque<(Vec<u8>, bool, u32)>,
    again: VecDeque<u32>,
    store: VecDeque<Stored>,
    store_first: u32,
    owed: f64,
    mends: VecDeque<Part>,
    seed: u16,
    /// What is sent beside the picture, in bits per second.
    beside: f64,
    beside_bytes: u64,
    beside_from: (u64, Time),
    burst: Option<Burst>,
    measured: usize,
    paced: Time,
    asked_whole: Time,
    size: (u16, Time),
    late: f64,
    /// When a picture was last worth showing.
    showed: Time,
    /// The voice against our clock.
    line: Option<f64>,
    /// How late the last pictures were, and what follows from it.
    lates: VecDeque<i64>,
    behind: f64,
    /// How long sound takes from here to the ear, and a picture to the screen.
    pub speaker: Time,
    pub screen: Time,
    pub means: Means,
    count: Numbers,
}

fn part_size(p: &[Part]) -> Vec<u8> {
    let mut w = Writer::default();
    p.iter().for_each(|p| p.write(&mut w));
    w.0
}

impl Call {
    /// `direct` says whether the other one may learn the address of this phone.
    pub fn new(ring: Ring, once: Once, direct: bool, can: Vec<Can>, now: Time) -> Call {
        let caller = once.point == ring.point;
        let ends = if caller { None } else { ring.ends(&once, &once.point) };
        let mut c = Call {
            caller,
            ends,
            ring,
            once,
            sure: false,
            state: if caller { State::Calling } else { State::Incoming },
            since: now,
            began: None,
            now,
            vain: VAIN_ALL,
            vain_at: now,
            ticket: None,
            paths: vec![],
            path: 0,
            direct,
            places: vec![],
            told_places: false,
            their_places: false,
            mirror: None,
            both_until: 0,
            lapse: false,
            refill: 0,
            moved: now,
            notes: VecDeque::new(),
            note: 0,
            their_note: 0,
            owe_noted: false,
            other: Other::default(),
            rings: false,
            can,
            gives: [Allowance::new(4.0, 1000.0), Allowance::new(10.0, 10.0 * small::MOST_DRAWN as f64)],
            takes: [Allowance::new(8.0, 2000.0), Allowance::new(20.0, 20.0 * small::MOST_DRAWN as f64)],
            smalls: VecDeque::new(),
            photo: None,
            photo_says: vec![],
            came: 0,
            sent: VecDeque::new(),
            sent_first: 0,
            round: 100 * MS,
            control: Box::new(Rate::new(80_000.0, MOST_RELAY)),
            acked: now,
            losses: VecDeque::new(),
            loss: 0.0,
            voices_lost: BTreeMap::new(),
            arrived: BTreeMap::new(),
            newest: None,
            reported: [0; 2],
            report_at: now,
            hurry: false,
            much_comes: 0,
            last: now,
            joined: 0,
            answers: vec![],
            ear: Ear::default(),
            said: VecDeque::new(),
            voice: 0,
            voices: VecDeque::new(),
            zero: None,
            copies: 1,
            calm: now,
            muted: false,
            thrifty: false,
            held: false,
            hush: None,
            quality: VecDeque::new(),
            weak: false,
            sees: (None, ALL),
            eye: Eye::default(),
            on: false,
            turn: 0,
            blank: Blank::Chosen,
            picture: 0,
            base: None,
            whole: true,
            last_whole: (0, 0),
            fresh: VecDeque::new(),
            again: VecDeque::new(),
            store: VecDeque::new(),
            store_first: 0,
            owed: 0.0,
            mends: VecDeque::new(),
            seed: 0,
            beside: 100_000.0,
            beside_bytes: 0,
            beside_from: (0, 0),
            burst: None,
            measured: 0,
            paced: now,
            asked_whole: 0,
            size: (0, 0),
            late: 0.0,
            showed: 0,
            line: None,
            lates: VecDeque::new(),
            behind: 0.0,
            speaker: 20 * MS,
            screen: 20 * MS,
            means: Means { copies: true, repairs: true, again: true, yields: true },
            strain: Strain::default(),
            story: vec![],
            lag: Lag::default(),
            narrow: (false, now),
            patience: 2 * SECOND,
            painted: now,
            back: 0,
            films: (false, 0),
            looks: None,
            since_step: (0, 0),
            ours: 0,
            count: Numbers::default(),
        };
        let can = c.can.clone();
        c.tell(Note::Can(can));
        c.tell(Note::Knows(small::KNOWN.to_vec()));
        c
    }

    /// Another way of deciding about the rate, to compare them.
    pub fn control(&mut self, c: Box<dyn Control>) {
        self.control = c;
    }

    // ---- what the person does -----------------------------------------------------------------------------

    pub fn state(&self) -> State {
        self.state
    }

    /// When they began to talk.
    pub fn began(&self) -> Option<Time> {
        self.began
    }

    /// The phone really rings now, and not only its program knows of the call. The caller is told, once.
    pub fn rings(&mut self) {
        if self.state == State::Incoming && !self.rings {
            self.rings = true;
            self.tell(Note::Rings);
        }
    }

    /// Whether the other phone has said that it rings.
    pub fn rang(&self) -> bool {
        self.rings
    }

    /// Something has come from the other program, so it is there and has the keys of this call.
    pub fn is_heard(&self) -> bool {
        self.newest.is_some()
    }

    /// How long nothing has come from the other program.
    pub fn silent(&self, now: Time) -> Time {
        now.saturating_sub(self.last.max(self.since))
    }

    pub fn answer(&mut self, now: Time) {
        if self.state == State::Incoming {
            self.tell(Note::Answered);
            self.talk(now);
        }
    }

    fn talk(&mut self, now: Time) {
        (self.state, self.began, self.last) = (State::Talking, Some(now), now);
        self.offer_places();
    }

    /// Declines, hangs up, or stops calling. It is said a few times before the program goes away.
    pub fn end(&mut self, now: Time) {
        let note = if self.state == State::Incoming { Note::Declined } else { Note::Ended };
        self.stop(note, Why::Ended, now);
    }

    pub fn busy(&mut self, now: Time) {
        self.stop(Note::Busy, Why::Busy, now);
    }

    fn stop(&mut self, note: Note, why: Why, now: Time) {
        if !matches!(self.state, State::Over(_)) {
            self.tell(note);
            self.over(why, now);
        }
    }

    fn over(&mut self, why: Why, now: Time) {
        (self.state, self.since) = (State::Over(why), now);
        self.on = false;
        self.fresh.clear();
        self.again.clear();
        self.voices.clear();
        self.smalls.clear();
        (self.photo, self.photo_says) = (None, vec![]);
    }

    /// How long they have talked, up to the end.
    pub fn talked(&self) -> Option<Time> {
        self.began.map(|b| if matches!(self.state, State::Over(_)) { self.since } else { self.now }.saturating_sub(b))
    }

    /// Whether the host has answered since the network last changed.
    pub fn is_met(&self) -> bool {
        self.mirror.is_some()
    }

    /// The way through the host.
    pub fn host(&self) -> Option<Way> {
        self.paths.first().map(|p| p.to)
    }

    /// The other side has all that was to be told.
    pub fn settled(&self) -> bool {
        self.sure && self.notes.is_empty()
    }

    /// Nothing is left to send, and the program can forget the call.
    pub fn done(&self, now: Time) -> bool {
        matches!(self.state, State::Over(_)) && (self.settled() || now > self.since + 2 * SECOND)
    }

    pub fn mute(&mut self, on: bool) {
        if self.muted != on {
            self.muted = on;
            self.tell(Note::Muted(on));
        }
    }

    /// This call waits, because of another one. The voices and pictures of both stop until it goes on.
    pub fn hold(&mut self, on: bool) {
        if self.held != on && self.state == State::Talking {
            self.held = on;
            self.tell(Note::Held(on));
            self.pause();
        }
    }

    pub fn is_held(&self) -> bool {
        self.held
    }

    /// Whether nobody hears or sees anything now, because one of the two has put the call on hold.
    fn rests(&self) -> bool {
        self.held || self.other.held
    }

    /// What waited to be sent is from before, and after the pause a whole picture comes first.
    fn pause(&mut self) {
        self.fresh.clear();
        self.again.clear();
        self.quality.clear();
        self.smalls.clear();
        (self.photo, self.photo_says) = (None, vec![]);
        (self.whole, self.base) = (true, None);
    }

    /// How many lines of their picture somebody here looks at. They needn't film and send what nobody sees.
    pub fn sees(&mut self, lines: u16) {
        self.looks = Some(lines);
        self.yields();
    }

    pub fn show_picture(&mut self, on: bool, turn: u8) {
        self.films = (on, turn);
        self.yields();
    }

    /// How much the pictures give way here, because the phone has too much to do: from 0 for not at all to 5 for no pictures.
    pub fn strain(&self) -> u8 {
        self.strain.step()
    }

    /// Whether so much has given way that no picture goes out, and that none is wanted from them.
    pub fn waiting(&self) -> (bool, bool) {
        (self.strain.lines() == 0, self.strain.their_lines() == 0)
    }

    /// The network has no room for a picture, so ours doesn't go out, and the other side knows it.
    pub fn is_narrow(&self) -> bool {
        self.narrow.0
    }

    /// The encoder for this codec doesn't work with so many lines, although the phone said that it would. The next codec is tried, and if there
    /// is none, a smaller size.
    pub fn cannot(&mut self, codec: Codec, lines: u16) {
        let theirs = |c: Codec| self.other.can.iter().any(|x| x.codec == c && x.decode > 0);
        let another = self.can.iter().any(|x| x.codec != codec && x.encode > 0 && theirs(x.codec));
        let smaller = SIZES.iter().map(|s| s.0).find(|s| *s < lines).unwrap_or(180);
        let most = if another { 0 } else { smaller };
        match self.can.iter_mut().find(|x| x.codec == codec) {
            Some(x) => x.encode = most,
            None => self.can.push(Can { codec, encode: most, decode: 0 }),
        }
        self.whole = true;
    }

    /// The highest step so far, and how often it changed.
    pub fn strains(&self) -> (u8, u32) {
        self.strain.story()
    }

    /// The speaker took so many times 10 ms.
    pub fn played(&mut self, now: Time, ticks: u64) {
        if ticks > 0 && !self.rests() {
            self.strain.played(now, ticks);
            self.strain.lost(now, self.ear.ours - self.ours);
        }
        self.ours = self.ear.ours;
    }

    /// Looks whether this phone keeps up, once it had some time to begin.
    fn keep_up(&mut self, now: Time) {
        let pictures = self.films.0 || self.other.picture;
        let begun = self.state == State::Talking && self.began.is_some_and(|b| now > b + 2 * SECOND);
        if self.is_silent() || !begun {
            self.strain.quiet();
        }
        if self.rests() || !begun {
            self.strain.deaf();
        }
        self.strain.slack = self.ear.spare();
        let less = if self.rests() || self.looks == Some(0) || !begun {
            self.lag.quiet();
            false
        } else {
            self.lag.look(now, self.eye.waiting())
        };
        if less {
            self.eye.log.add('m', &[now, self.lag.lines().into()]);
        }
        let was = self.strain.step();
        let other = self.strain.sent(now, pictures && begun && self.means.yields);
        if other {
            let by = if self.strain.by > 0 { format!(", up to {} ms", self.strain.by / MS) } else { String::new() };
            // Without this nobody could tell afterwards whether it was the pictures or the phone.
            let (made, played) = (self.ear.made - self.since_step.0, self.ear.all() - self.since_step.1);
            self.since_step = (self.ear.made, self.ear.all());
            let voice = if played > 0 { made as f64 * 100.0 / played as f64 } else { 0.0 };
            let what = format!(
                "step {was} to {}, {}{by}. Before it {voice:.0} % of the voice was made up",
                self.strain.step(),
                self.strain.why
            );
            self.note_step(now, what);
        }
        if less {
            let lines = self.lag.lines();
            let what = if lines == u16::MAX { "as many lines as we like".into() } else { format!("{lines} lines") };
            self.note_step(now, format!("we ask for {what}, by how late their pictures are shown"));
        }
        if other || less {
            self.yields();
        }
    }

    /// For the page with the numbers: when the pictures gave way or came back, and why.
    fn note_step(&mut self, now: Time, what: String) {
        if self.story.len() < STORY {
            let at = now.saturating_sub(self.began.unwrap_or(now)) as f64 / SECOND as f64;
            self.story.push(format!("{at:.1} s: {what}"));
        }
    }

    pub fn story(&self) -> &[String] {
        &self.story
    }

    /// Tells the other side what is wanted now and possible.
    fn yields(&mut self) {
        let most = self.strain.their_lines().min(self.lag.lines());
        let sees = if most == u16::MAX { self.looks } else { Some(self.looks.unwrap_or(most).min(most)) };
        let sees = (sees, self.strain.their_each());
        if sees != self.sees {
            self.sees = sees;
            self.tell(Note::Sees(sees.0.unwrap_or(u16::MAX), sees.1));
        }
        let blank = match self.films.0 {
            true if self.strain.lines() == 0 => Blank::Busy,
            true if self.narrow.0 => Blank::Narrow,
            _ => Blank::Chosen,
        };
        self.shows(self.films.0 && blank == Blank::Chosen, self.films.1, blank);
    }

    fn shows(&mut self, on: bool, turn: u8, blank: Blank) {
        if (self.on, self.turn, self.blank) != (on, turn, blank) {
            self.whole |= on && !self.on;
            // What the encoder makes in the meantime goes nowhere, and the next pictures would build on it.
            self.base = self.base.filter(|_| on);
            (self.on, self.turn, self.blank) = (on, turn, blank);
            if !on {
                self.fresh.clear();
            }
            self.tell(Note::Picture { on, turn, blank });
        }
    }

    pub fn save_data(&mut self, on: bool) {
        if self.thrifty != on {
            self.thrifty = on;
            self.tell(Note::Thrifty(on));
            self.limits();
        }
    }

    /// Whether the voice shall be encoded at the lower rate.
    pub fn is_thrifty(&self) -> bool {
        self.thrifty || self.other.thrifty
    }

    fn limits(&mut self) {
        let most = if self.is_thrifty() {
            MOST_THRIFTY
        } else if self.path > 0 {
            MOST_DIRECT
        } else {
            MOST_RELAY
        };
        self.control.limit(most);
    }

    // ---- small things ---------------------------------------------------------------------------------------

    /// Sends one to the other side. False if they aren't talking, the other app doesn't know this kind, it isn't as this kind has to be, or
    /// too many went just now.
    pub fn small(&mut self, what: u8, bytes: &[u8], now: Time) -> bool {
        // About a photo the rest is only said from in here.
        if what == small::PHOTO && !matches!(bytes.first(), Some(&(photo::ASK..=photo::SHOWN))) {
            return false;
        }
        let sent = self.send_small(what, bytes, now);
        if let (small::PHOTO, &[first, round, ..]) = (what, bytes) {
            match first {
                photo::ASK | photo::YES if sent => {
                    self.photo = Some(Photo { round, ..Photo::default() });
                }
                // It is over here, whether they hear of it at once or not.
                photo::STOP => {
                    if self.photo.as_ref().is_some_and(|p| p.round == round) {
                        self.photo = None;
                    }
                    if !sent && self.state == State::Talking {
                        self.photo_says.push(bytes.to_vec());
                        self.photo_says.truncate(4);
                    }
                }
                photo::SHOWN if sent => {
                    if let Some(p) = self.photo.as_mut().filter(|p| p.round == round) {
                        p.shown.0 = true;
                    }
                }
                _ => {}
            }
        }
        sent
    }

    fn send_small(&mut self, what: u8, bytes: &[u8], now: Time) -> bool {
        let knows = self.other.knows.contains(&what);
        if self.state != State::Talking || self.rests() || !knows || self.notes.len() >= 100 {
            return false;
        }
        if 1 + bytes.len() > small::most(what) || !small::fits(what, bytes) {
            return false;
        }
        let drawn = what == small::DRAWING;
        let waits = self.notes.iter().filter(|n| matches!(n.1[..], [15, k, ..] if (k == small::DRAWING) == drawn));
        if waits.count() >= if drawn { small::UNCONFIRMED_DRAWN } else { small::UNCONFIRMED } {
            return false;
        }
        // The voice goes first, then the picture, then a drawing: with fewer lines and fewer points while the line is bad.
        let bad = drawn && (self.control.queue() > 100 * MS || self.other.weak);
        let rubs = small::rubs(what, bytes);
        let bytes = if bad && !rubs { small::thin(bytes, 8) } else { bytes.to_vec() };
        let size = if rubs { 0 } else { 1 + bytes.len() };
        let gives = &mut self.gives[usize::from(drawn)];
        let may = gives.take_at(
            size,
            if bad {
                3.0
            } else if drawn {
                10.0
            } else {
                4.0
            },
            now,
        );
        if may {
            self.tell(Note::Small(what, bytes));
        }
        may
    }

    /// A reaction, with the second of the call in which it was made.
    pub fn react(&mut self, which: u8, now: Time) -> bool {
        let second = self.second(now) as u32;
        let mut b = vec![which];
        b.extend(second.to_be_bytes());
        self.small(small::REACTION, &b, now)
    }

    /// The second of the call.
    fn second(&self, now: Time) -> u64 {
        now.saturating_sub(self.began.unwrap_or(now)) / SECOND
    }

    /// How many have come.
    pub fn came_small(&self) -> u32 {
        self.came
    }

    /// The kind and content of each that came since the last time.
    pub fn smalls(&mut self) -> Vec<(u8, Vec<u8>)> {
        self.smalls.drain(..).collect()
    }

    fn small_came(&mut self, what: u8, bytes: Vec<u8>, now: Time) {
        let size = 1 + bytes.len();
        let fits = small::KNOWN.contains(&what) && size <= small::most(what) && small::fits(what, &bytes);
        if self.state != State::Talking || self.rests() || !fits {
            return;
        }
        let taken = if small::rubs(what, &bytes) { 0 } else { size };
        if !self.takes[usize::from(what == small::DRAWING)].take(taken, now) {
            return;
        }
        if what == small::REACTION {
            // After a gap in the network nobody wants to see it anymore.
            let second = u32::from_be_bytes([bytes[1], bytes[2], bytes[3], bytes[4]]);
            if self.second(now) > u64::from(second) + 3 {
                return;
            }
        }
        if what == small::PHOTO {
            self.photo_came(&bytes, now);
        } else {
            self.hand_on(what, bytes);
        }
    }

    fn hand_on(&mut self, what: u8, bytes: Vec<u8>) {
        if self.smalls.len() < small::WAITING {
            self.smalls.push_back((what, bytes));
            self.came = self.came.wrapping_add(1);
        }
    }

    // ---- a photo of both ------------------------------------------------------------------------------------

    /// Sends the photo of this side. False unless the count of this round has been on both screens.
    pub fn photo_send(&mut self, round: u8, bytes: Vec<u8>, now: Time) -> bool {
        let may = |p: &Photo| p.round == round && p.shown == (true, true) && p.out.is_none();
        if !self.photo.as_ref().is_some_and(may) {
            return false;
        }
        let Some(out) = Out::new(bytes) else { return false };
        let about = [&[photo::COMES, round][..], &out.about()].concat();
        let sent = self.send_small(small::PHOTO, &about, now);
        if sent {
            let p = self.photo.as_mut().expect("looked at");
            (p.out, p.sent) = (Some(out), now);
        }
        sent
    }

    /// Theirs, once it is complete.
    pub fn photo_take(&mut self) -> Option<Vec<u8>> {
        self.photo.as_mut()?.done.take()
    }

    fn photo_came(&mut self, b: &[u8], now: Time) {
        let (first, round) = (b[0], b[1]);
        let here = self.photo.as_mut().filter(|p| p.round == round);
        match (first, here) {
            // Somebody here decides.
            (photo::ASK, _) => self.hand_on(small::PHOTO, b.to_vec()),
            // Also without a round here: a question may still be on the screen.
            (photo::STOP, here) => {
                if here.is_some() {
                    self.photo = None;
                }
                self.hand_on(small::PHOTO, b.to_vec());
            }
            (photo::YES, Some(_)) => self.hand_on(small::PHOTO, b.to_vec()),
            (photo::SHOWN, Some(p)) => {
                p.shown.1 = true;
                self.hand_on(small::PHOTO, b.to_vec());
            }
            // The person here has said yes, and there is one at a time.
            (photo::COMES, Some(p)) if p.shown.1 && p.inc.is_none() && !p.had => p.inc = In::new(&b[2..], now),
            (photo::HERE, Some(p)) => p.out = None,
            (photo::MISSING, Some(p)) => {
                if let Some(out) = &mut p.out {
                    p.sent = now;
                    if !out.missing(&b[3..], now) {
                        self.photo_fails();
                    }
                }
            }
            _ => {}
        }
    }

    fn chunk_came(&mut self, round: u8, index: u16, bytes: &[u8], now: Time) {
        let Some(p) = self.photo.as_mut().filter(|p| p.round == round) else { return };
        match p.inc.as_mut().map_or(Fit::Not, |i| i.came(index, bytes, now)) {
            Fit::All => {
                (p.done, p.had) = (p.inc.take().map(In::take), true);
                self.photo_says.push(vec![photo::HERE, round]);
                self.hand_on(small::PHOTO, vec![photo::COMES, round]);
            }
            Fit::Wrong => self.photo_fails(),
            _ => {}
        }
    }

    /// Both are told that there is no photo of this round.
    fn photo_fails(&mut self) {
        let Some(p) = self.photo.take() else { return };
        self.photo_says.push(vec![photo::STOP, p.round]);
        self.hand_on(small::PHOTO, vec![photo::STOP, p.round]);
    }

    /// What is due for a photo, and the next of its chunks. Only while one is on its way.
    fn photo_goes(&mut self, now: Time, out: &mut Vec<(Way, Vec<u8>)>) {
        if let Some(says) = self.photo_says.first().cloned() {
            if self.send_small(small::PHOTO, &says, now) {
                self.photo_says.remove(0);
            }
        }
        let Some(p) = &mut self.photo else { return };
        let late = p.inc.as_ref().is_some_and(|i| now > i.new + photo::PATIENCE)
            || p.out.as_ref().is_some_and(|o| !o.waits() && now > p.sent + photo::PATIENCE);
        if late {
            self.photo_fails();
            return;
        }
        let round = p.round;
        if let Some(i) = p.inc.as_mut().filter(|i| i.quiet(now)) {
            match i.ask(now) {
                Some(ranges) => {
                    let b = [&[photo::MISSING, round][..], &ranges].concat();
                    self.send_small(small::PHOTO, &b, now);
                }
                None => return self.photo_fails(),
            }
        }
        // Sound and picture go first, and while a queue stands this waits.
        if !self.fresh.is_empty() || !self.again.is_empty() || self.burst.is_some() || self.control.queue() > 100 * MS {
            return;
        }
        // A quarter of what there is room for at most.
        let rate = (self.control.rate() / 4.0).max(16_000.0);
        let to = self.paths[self.path].to;
        loop {
            let Some(o) = self.photo.as_mut().and_then(|p| p.out.as_mut()) else { return };
            o.at = o.at.max(now.saturating_sub(5 * MS));
            if o.at > now {
                return;
            }
            let Some((index, bytes)) = o.next() else { return };
            let b = self.packet(&[Part::Chunk { photo: round, index, bytes }], None, 0, self.path, now);
            let size = b.len() + OUTSIDE;
            out.push((to, b));
            if let Some(p) = &mut self.photo {
                p.sent = now;
                if let Some(o) = &mut p.out {
                    o.at += (size as f64 * 8e6 / rate) as Time;
                }
            }
        }
    }

    fn tell(&mut self, n: Note) {
        if self.notes.len() < 100 {
            self.notes.push_back((self.note, n.write(), 0));
            self.note += 1;
        }
    }

    // ---- the ways -----------------------------------------------------------------------------------------

    /// A place at the host, and where the host is.
    pub fn ticket(&mut self, t: Ticket, host: Way) {
        self.ticket = Some((t, 1, 0, 0));
        match self.paths.first_mut() {
            Some(p) => p.to = host,
            None => self.paths.push(Path::new(host)),
        }
    }

    /// The addresses of this phone in its own networks.
    pub fn places(&mut self, all: Vec<SocketAddr>) {
        self.places = all;
        self.offer_places();
    }

    /// Only once the call was answered. Otherwise a contact could look up where somebody is by calling.
    fn offer_places(&mut self) {
        if !self.direct || self.state != State::Talking || self.mirror.is_none() && self.places.is_empty() {
            return;
        }
        let mut all = self.places.clone();
        all.extend(self.mirror);
        all.retain(is_fit);
        all.dedup();
        self.told_places = true;
        self.tell(Note::Places(all));
    }

    /// The phone is in another network, or has one more.
    pub fn moved(&mut self, now: Time) {
        (self.moved, self.both_until) = (now, now + 2 * SECOND);
        if let Some(t) = &mut self.ticket {
            t.2 = 0;
        }
        for p in &mut self.paths {
            (p.good, p.next, p.vain, p.rate) = (0, 0, 0, None);
            p.tests.clear();
        }
        self.mirror = None;
    }

    fn relayed(&self) -> bool {
        self.path == 0
    }

    fn use_path(&mut self, i: usize, now: Time) {
        if i != self.path {
            // It has to show again that it works before it is used again.
            let old = &mut self.paths[self.path];
            (old.good, old.rate) = (0, Some((self.control.rate(), now)));
            self.path = i;
            self.paths.iter_mut().for_each(|p| p.alone = (0, now));
            self.both_until = now + 500 * MS;
            let known = self.paths[i].rate.filter(|r| now < r.1 + 600 * SECOND).map(|r| r.0);
            self.control.moved(now, known);
            self.limits();
            if let Some(r) = self.paths[i].round {
                self.round = r;
            }
        }
    }

    fn known(&self, from: Way) -> Option<usize> {
        self.paths.iter().position(|p| p.to == from)
    }

    fn may_be_direct(&self) -> bool {
        self.direct && self.told_places && self.their_places && self.state == State::Talking
    }

    /// Packets with a ticket, and tests of all ways that could be used.
    fn look_around(&mut self, now: Time, out: &mut Vec<(Way, Vec<u8>)>, random: Random) {
        // Nothing comes, or nothing of ours arrives. It may be broken in one direction only.
        let deaf = self.began.is_some_and(|b| now > self.acked.max(b) + 2 * SILENT);
        let quiet = deaf || now > self.last + if self.began.is_some() { SILENT } else { 3 * SECOND };
        // Nothing came this way for a moment. If tests get no answer either, it is broken, whatever comes another way.
        let doubt = self.began.is_some() && self.path > 0 && now > self.paths[self.path].heard + SILENT / 2;
        let waits = |p: &Path| p.tests.front().map_or(0, |t| now - t.1).saturating_sub(p.round.unwrap_or(0));
        let waited = if doubt { waits(&self.paths[self.path]) } else { 0 };
        if self.began.is_some() && (quiet || now > self.last + SILENT / 2 || waited > 80 * MS) {
            self.both_until = self.both_until.max(now + 500 * MS);
        }
        // Their reports come with the voice, so it shows as quickly if only our packets don't arrive.
        let pause = LAPSE + if self.is_thrifty() { 40 * MS } else { 0 };
        let silent =
            |last: Time| self.began.is_some_and(|b| now > last.max(b + SECOND).max(self.moved + SECOND) + pause);
        let lapse = self.path > 0 && (silent(self.paths[self.path].heard) || silent(self.acked));
        if lapse {
            self.both_until = self.both_until.max(now + 500 * MS);
            if !self.lapse {
                self.refill = now + 250 * MS;
            }
        }
        self.lapse = lapse;
        let away = !self.relayed() && !quiet && now > self.both_until;
        if let (Some((t, count, next, answered)), Some(p)) = (&mut self.ticket, self.paths.first()) {
            let new = *answered <= self.moved;
            // On the direct way the host is told once that it isn't needed, and then nothing.
            let due = now >= *next && !(away && *next == Time::MAX);
            if due {
                let mood = if away { Mood::Away } else { Mood::Here };
                out.push((p.to, show(t, *count, mood)));
                *count += 1;
                *next = match (away, new, quiet) {
                    (true, ..) => Time::MAX,
                    (_, true, _) | (_, _, true) => now + 200 * MS,
                    _ => now + 4 * SECOND,
                };
            } else if !away && *next == Time::MAX {
                *next = now;
            }
        }
        if !self.sure || !self.may_be_direct() {
            return;
        }
        self.vain = (self.vain + now.saturating_sub(self.vain_at) as f64 / 1e6).min(VAIN_ALL);
        self.vain_at = now;
        for i in 0..self.paths.len() {
            // The host only has to be compared with a direct way.
            let p = &mut self.paths[i];
            if doubt && i == self.path {
                p.next = p.next.min(p.tests.back().map_or(now, |t| t.1.max(p.heard) + 100 * MS));
            }
            if now < p.next || (i == 0 && (away || self.ticket.is_none())) {
                continue;
            }
            if i > 0 && p.heard == 0 {
                if self.vain < 1.0 {
                    continue;
                }
                self.vain -= 1.0;
                p.vain += 1;
            }
            let mut id = [0; 8];
            random(&mut id);
            p.tests.push_back((id, now));
            if p.tests.len() > 10 {
                p.tests.pop_front();
                p.good = 0;
            }
            // Often at first and then more and more seldom, since most of them never work.
            let young = now < self.moved.max(self.began.unwrap_or(0)) + 5 * SECOND || quiet;
            let young = young && (p.heard > 0 || p.vain < VAIN);
            p.next = now + if young { 100 * MS } else { 2 * SECOND };
            let to = p.to;
            let b = self.packet(&[Part::Test { id, answer: false }], None, 0, i, now);
            out.push((to, b));
        }
        let relay = self.paths[0].round.unwrap_or(Time::MAX / 2);
        let best = (1..self.paths.len()).filter(|i| self.paths[*i].good >= 3).min_by_key(|i| self.paths[*i].round);
        if self.relayed() {
            if let Some(i) = best.filter(|i| self.paths[*i].round.is_some_and(|r| r < relay + 30 * MS)) {
                self.use_path(i, now);
            }
        } else if self.paths[0].alone.0 >= 3 && lapse && now > self.paths[0].alone.1 + 40 * MS {
            // The voice comes through the host and not directly any more. After a pause of the whole network both would come at once.
            // Most of the last pictures are lost, so a new whole one is quicker than all of them again.
            self.use_path(0, now);
            self.again.clear();
            self.fresh.clear();
            (self.whole, self.base) = (true, None);
        } else if quiet || waited > 250 * MS {
            // Whatever works, and if nothing is known to, the host.
            self.use_path(best.filter(|i| *i != self.path).unwrap_or(0), now);
        }
    }

    // ---- what comes ---------------------------------------------------------------------------------------

    pub fn came(&mut self, now: Time, from: Way, b: &[u8]) {
        if let (Some((t, _, _, answered)), true) = (&mut self.ticket, b.len() == SEEN) {
            if let Some((mirror, _)) = seen(t, b) {
                *answered = now;
                let new = self.mirror != Some(mirror);
                self.mirror = Some(mirror);
                if new {
                    self.offer_places();
                }
            }
            return;
        }
        let from = match from {
            Way::At(a) => Way::At(SocketAddr::new(plain(a.ip()), a.port())),
            w => w,
        };
        let path = self.known(from);
        if path.is_none() && !self.may_be_direct() {
            return;
        }
        if self.ends.is_none() {
            let Some(point) = self.ring.joined(b) else { return };
            self.ends = self.ring.ends(&self.once, &point);
            (self.sure, self.last) = (self.ends.is_some(), now);
            return;
        }
        let Some((n, body)) = self.ends.as_mut().and_then(|e| e.open(b)) else { return };
        (self.sure, self.last) = (true, now);
        self.count.heard += (b.len() + OUTSIDE) as u64;
        let path = path.unwrap_or_else(|| {
            if self.paths.len() < 12 {
                self.paths.push(Path::new(from));
            }
            self.paths.len() - 1
        });
        self.paths[path].heard = now;
        if path == self.path {
            self.paths.iter_mut().for_each(|p| p.alone = (0, now));
        } else {
            let a = &mut self.paths[path].alone;
            *a = (a.0 + 1, if a.0 == 0 { now } else { a.1 });
        }
        self.arrive(n, now);
        if b.len() > 500 {
            self.much_comes = now;
        }
        for p in Part::all(&body) {
            self.part(p, from, now);
        }
    }

    fn arrive(&mut self, n: u32, now: Time) {
        if self.newest.is_some_and(|m| n > m + 1) {
            self.hurry = true;
        }
        self.newest = Some(self.newest.map_or(n, |m| m.max(n)));
        self.arrived.insert(n, now);
        while self.arrived.len() > 1000 {
            self.arrived.pop_first();
        }
    }

    fn part(&mut self, p: Part, from: Way, now: Time) {
        let talking = self.state == State::Talking;
        match p {
            Part::Voice { no, frames } if talking => {
                let one = |f: Vec<u8>| {
                    let (len, rest) = f.split_first()?;
                    rest.get(..usize::from(*len)).map(<[u8]>::to_vec)
                };
                self.ear.heard(no, frames.into_iter().map(|f| one(f).unwrap_or_default()).collect(), now);
            }
            Part::Piece { id, bytes } if talking => {
                self.eye.piece(id, &bytes, now);
            }
            Part::Repair { first, count, seed, bytes } if talking => self.eye.repair(seed, first, count, &bytes, now),
            Part::Report(r) => self.report(&r, now),
            Part::Note { no, bytes } => {
                self.owe_noted = true;
                if no == self.their_note {
                    self.their_note += 1;
                    self.noted(Note::read(&bytes), now);
                }
            }
            Part::Noted(n) => self.notes.retain(|x| x.0 >= n),
            Part::Chunk { photo, index, bytes } if talking && !self.rests() => {
                self.chunk_came(photo, index, &bytes, now)
            }
            Part::Test { id, answer: false } => {
                self.answers.push((from, id));
            }
            Part::Test { id, answer: true } => {
                for p in &mut self.paths {
                    let Some(i) = p.tests.iter().position(|t| t.0 == id) else { continue };
                    if p.to != from {
                        continue;
                    }
                    let round = now - p.tests[i].1;
                    p.round = Some(p.round.map_or(round, |r| r.min(round)));
                    p.good = p.good.saturating_add(1);
                    p.tests.drain(..=i);
                }
            }
            Part::Whole(n) => {
                let (last, at) = self.last_whole;
                // One that is still on its way out would be cut off by the next, and so on, and none would ever arrive.
                let goes = self.fresh.iter().any(|f| f.2 == last);
                if last <= n || !goes && now > at + self.round + 300 * MS {
                    if !self.whole {
                        self.eye.log.why('w', &[now], 'o');
                    }
                    self.whole = true;
                }
            }
            _ => {}
        }
    }

    fn noted(&mut self, n: Note, now: Time) {
        match n {
            // It rings for as long as it would have if they had been reached at once.
            Note::Rings if self.state == State::Calling => {
                (self.state, self.since, self.rings) = (State::Rings, now, true);
            }
            Note::Answered if self.caller && self.began.is_none() && !matches!(self.state, State::Over(_)) => {
                self.talk(now)
            }
            Note::Declined if self.began.is_none() => self.over(Why::Declined, now),
            Note::Busy if self.began.is_none() => self.over(Why::Busy, now),
            Note::Ended if !matches!(self.state, State::Over(_)) => {
                let why = if self.began.is_some() || self.caller { Why::Ended } else { Why::NoAnswer };
                self.over(why, now);
            }
            Note::Can(can) => self.other.can = can,
            Note::Picture { on, turn, blank } => {
                (self.other.picture, self.other.turn, self.other.blank) = (on, turn, blank);
            }
            Note::Muted(on) => self.other.muted = on,
            Note::Held(on) if self.state == State::Talking && self.other.held != on => {
                self.other.held = on;
                self.pause();
            }
            Note::Sees(lines, each) => {
                // Whoever looks again can't build on what they haven't got.
                self.whole |= self.other.sees == Some(0) && lines > 0;
                (self.other.sees, self.other.each) = (Some(lines), Some(each));
            }
            Note::Weak(on) => self.other.weak = on,
            Note::Knows(all) => self.other.knows = all,
            Note::Small(what, bytes) => self.small_came(what, bytes, now),
            Note::Thrifty(on) => {
                self.other.thrifty = on;
                self.limits();
            }
            // They only count if this side has shown its own.
            Note::Places(all) if self.direct && self.state == State::Talking => {
                self.their_places = true;
                for a in all.into_iter().filter(is_fit) {
                    if self.known(Way::At(a)).is_none() && self.paths.len() < 10 {
                        self.paths.push(Path::new(Way::At(a)));
                    }
                }
            }
            _ => {}
        }
    }

    fn report(&mut self, r: &Report, now: Time) {
        let (first, count) = (self.sent_first, self.sent.len());
        let index = |n: u32| n.checked_sub(first).map(|i| i as usize).filter(|i| *i < count);
        let Some(i) = index(r.newest) else { return };
        let (newest_at, held) = (self.sent[i].at, i64::from(r.held) * STEP);
        let round = (now - newest_at) as i64 - held;
        if round > 0 {
            let round = round as Time;
            self.round = if round < self.round { (self.round + round) / 2 } else { (self.round * 7 + round) / 8 };
        }
        // Their clock starts again at 0 after a while, and ours doesn't.
        let base = now as i64;
        let at = base + i64::from((r.at.wrapping_sub(base as u32)) as i32);
        let (mut came, mut lost, mut lost_pieces) = (vec![], 0, vec![]);
        let all = std::iter::once((r.newest, Some(0)))
            .chain((1u32..).zip(&r.before).filter_map(|(k, b)| Some((r.newest.checked_sub(k)?, *b))));
        let mut later = 0;
        for (n, before) in all {
            let Some(i) = index(n) else { break };
            let s = &mut self.sent[i];
            match before {
                Some(b) => {
                    later += 1;
                    if s.fate == Fate::Came {
                        continue;
                    }
                    s.fate = Fate::Came;
                    self.acked = now;
                    if s.path == self.path && s.at >= self.moved {
                        came.push(Came { sent: s.at, at: at - i64::from(b) * STEP, size: s.size, group: s.group });
                    }
                    self.voices_lost.extend(s.voice.map(|v| (v, false)));
                    if let Some(id) = s.piece {
                        if let Some(p) = id.checked_sub(self.store_first).and_then(|k| self.store.get_mut(k as usize)) {
                            p.got = true;
                        }
                    }
                }
                None if s.fate == Fate::Flying && (later >= 3 || newest_at > s.at + 4 * MS) => {
                    s.fate = Fate::Lost;
                    lost += 1;
                    lost_pieces.extend(s.piece);
                    self.voices_lost.extend(s.voice.map(|v| (v, true)));
                }
                None => {}
            }
        }
        came.sort_by_key(|c| c.at);
        self.weigh_loss(now, lost, came.len() + lost);
        if !came.is_empty() || lost > 0 {
            self.control.heard(now, self.round, &came, lost);
        }
        if self.means.again {
            lost_pieces.sort_unstable();
            self.again.extend(lost_pieces);
        }
    }

    fn weigh_loss(&mut self, now: Time, lost: usize, all: usize) {
        self.losses.push_back((now, lost, all));
        while self.losses.front().is_some_and(|l| l.0 + 3 * SECOND < now) {
            self.losses.pop_front();
        }
        let (l, a) = self.losses.iter().fold((0, 0), |(l, a), x| (l + x.1, a + x.2));
        self.loss = if a >= 20 { l as f64 / a as f64 } else { self.loss };
        while self.voices_lost.len() > 500 {
            self.voices_lost.pop_first();
        }
        let lost: Vec<bool> = self.voices_lost.values().copied().collect();
        if lost.len() < 100 {
            return;
        }
        // A frame is gone if its own packet and all with a copy of it are. Losses come in rows, so this is counted and not calculated.
        let gone = |copies: usize| lost.windows(copies + 1).filter(|w| w.iter().all(|l| *l)).count();
        let copies = (0..3).find(|c| gone(*c) * 200 <= lost.len()).unwrap_or(3);
        if copies >= self.copies {
            (self.copies, self.calm) = (copies, now);
        } else if now > self.calm + 5 * SECOND {
            (self.copies, self.calm) = (self.copies - 1, now);
        }
    }

    // ---- what goes out --------------------------------------------------------------------------------------

    /// One packet, at least as long as one with a voice, so that nothing stands out.
    fn packet(&mut self, parts: &[Part], piece: Option<u32>, group: u32, path: usize, now: Time) -> Vec<u8> {
        let mut body = part_size(parts);
        let voice = parts.iter().find_map(|p| if let Part::Voice { no, .. } = p { Some(*no) } else { None });
        let least = if group > 0 {
            if self.control.rate() < 1e6 {
                BODY / 2
            } else {
                BODY
            }
        } else {
            JOIN - AROUND
        };
        body.resize(body.len().max(least), 0);
        debug_assert!(body.len() <= BODY);
        let b = self.ends.as_mut().expect("only with keys").seal(&body);
        self.count.sent += (b.len() + OUTSIDE) as u64;
        if voice.is_some() || (piece.is_none() && group == 0 && !matches!(parts, [Part::Repair { .. }])) {
            self.beside_bytes += (b.len() + OUTSIDE) as u64;
        }
        self.sent.push_back(Sent { at: now, size: b.len() + OUTSIDE, piece, voice, group, path, fate: Fate::Flying });
        while self.sent.len() > 4000 {
            self.sent.pop_front();
            self.sent_first += 1;
        }
        b
    }

    /// Where a packet goes that must not get lost while the way changes.
    fn ways(&self, now: Time) -> Vec<Way> {
        let Some(first) = self.paths.get(self.path).map(|p| p.to) else { return vec![] };
        let mut to = vec![first];
        if now < self.both_until {
            let good = |(i, p): &(usize, &Path)| *i == 0 || p.good > 0 || (p.heard > 0 && p.heard + 3 * SECOND > now);
            to.extend(self.paths.iter().enumerate().filter(good).map(|(_, p)| p.to).filter(|w| *w != first).take(3));
        }
        to
    }

    /// Everything that is due. Call it after `came`, after `say` and `picture`, and when `next` says so.
    pub fn send(&mut self, now: Time, random: Random) -> Vec<(Way, Vec<u8>)> {
        let mut out = vec![];
        self.now = now;
        self.age(now);
        self.be_silent(now);
        self.keep_up(now);
        self.judge(now);
        self.look_around(now, &mut out, random);
        if self.paths.is_empty() {
            return out;
        }
        if !self.sure {
            if !self.caller && now >= self.joined + 150 * MS && self.mirror.is_some() {
                self.joined = now;
                out.push((self.paths[0].to, self.ring.join(&self.once, random)));
            }
            return out;
        }
        for (to, id) in std::mem::take(&mut self.answers) {
            let i = self.known(to).unwrap_or(self.path);
            out.push((to, self.packet(&[Part::Test { id, answer: true }], None, 0, i, now)));
        }
        while let Some(v) = self.voices.pop_front() {
            // While pictures come there is more to tell, and it goes along here instead of in packets of its own.
            let room = matches!(&v, Part::Voice { frames, .. } if frames.len() < KEPT);
            let full = room && now < self.much_comes + SECOND && (self.hurry || now >= self.report_at + 35 * MS);
            let parts = [Some(v), self.report_now(now, if full { TOLD } else { TOLD_SHORT }).map(Part::Report)];
            let parts: Vec<Part> = parts.into_iter().flatten().collect();
            self.all_ways(&parts, now, &mut out);
        }
        let again = (self.round * 3 / 2).max(80 * MS);
        // Notes are read in order, and one that came early isn't kept. While small things come ten a second, one that is lost would hold up all
        // after it again and again. So all go once more with the oldest, and at once when there is something else to say, as that one hung up. Then
        // they go in one packet if they fit, so that all arrive or none, and losing one of them isn't ten times as likely.
        let small = |n: &(u32, Vec<u8>, Time)| n.1.first() == Some(&15);
        let all = self.notes.iter().any(small)
            && (self.notes.iter().any(|n| n.2 == 0 && !small(n))
                || self.notes.front().is_some_and(|n| n.2 > 0 && now >= n.2 + again));
        let most = if all { 20 } else { 8 };
        let (mut bunches, mut together, mut size) = (vec![], vec![], 0);
        for n in self.notes.iter_mut().filter(|n| all || n.2 == 0 || now >= n.2 + again).take(most) {
            n.2 = now;
            // Each in a packet of its own. What this app knows goes in the same one as what it can.
            let joins = all && size + n.1.len() + 7 <= BODY || n.1.first() == Some(&14);
            if !together.is_empty() && !joins {
                bunches.push(std::mem::take(&mut together));
                size = 0;
            }
            size += n.1.len() + 7;
            together.push(Part::Note { no: n.0, bytes: n.1.clone() });
        }
        bunches.extend(Some(together).filter(|t| !t.is_empty()));
        for b in bunches {
            self.all_ways(&b, now, &mut out);
        }
        let mut parts = vec![];
        if std::mem::take(&mut self.owe_noted) {
            parts.push(Part::Noted(self.their_note));
        }
        if let Some(n) = self
            .eye
            .lost(now, self.round)
            .filter(|_| now >= self.asked_whole + self.round.max(150 * MS) && self.began.is_some())
        {
            self.asked_whole = now;
            self.eye.log.why('w', &[now], 'u');
            parts.push(Part::Whole(n));
        }
        let pictures = now < self.much_comes + SECOND;
        // Without a voice, as while it rings, this also shows that somebody is there.
        let every = if pictures {
            40 * MS
        } else if self.began.is_some() {
            500 * MS
        } else {
            SECOND
        };
        if now >= self.report_at + every && (pictures || self.began.is_none()) {
            parts.extend(self.report_now(now, TOLD).map(Part::Report));
        }
        for p in parts {
            self.all_ways(&[p], now, &mut out);
        }
        self.paint(now, &mut out);
        self.photo_goes(now, &mut out);
        out
    }

    fn all_ways(&mut self, parts: &[Part], now: Time, out: &mut Vec<(Way, Vec<u8>)>) {
        let ways = self.ways(now);
        let b = self.packet(parts, None, 0, self.path, now);
        out.extend(ways.into_iter().map(|w| (w, b.clone())));
    }

    fn report_now(&mut self, now: Time, most: usize) -> Option<Report> {
        let r = self.told_now(now, most);
        if most > TOLD_SHORT {
            self.reported = [self.newest.unwrap_or(0), self.reported[0]];
            (self.report_at, self.hurry) = (now, false);
        }
        r
    }

    fn told_now(&self, now: Time, most: usize) -> Option<Report> {
        let newest = self.newest?;
        let at = *self.arrived.get(&newest)?;
        // Each is told twice, in case a report gets lost.
        let count =
            if most > TOLD_SHORT { ((newest.saturating_sub(self.reported[1])) as usize + 4).min(most) } else { most };
        let one = |k: usize| {
            let came = self.arrived.get(&newest.checked_sub(k as u32)?)?;
            let steps = (at as i64 - *came as i64) / STEP;
            Some(steps.clamp(-32_000, 32_000) as i16)
        };
        let before = (1..=count.min(newest as usize))
            .map(one)
            .chain(std::iter::repeat_n(None, count.saturating_sub(newest as usize)));
        let held = ((now - at) as i64 / STEP).min(65_535) as u16;
        Some(Report { newest, held, at: at as u32, before: before.collect() })
    }

    fn age(&mut self, now: Time) {
        let ringing = self.since + RINGS + 5 * SECOND;
        match self.state {
            State::Over(_) => {}
            State::Calling | State::Rings if now > self.since + RINGS => self.stop(Note::Ended, Why::NoAnswer, now),
            State::Incoming if now > ringing || now > self.last.max(self.since) + 8 * SECOND => {
                self.over(Why::NoAnswer, now)
            }
            State::Talking if now > self.last + GIVE_UP => self.over(Why::Lost, now),
            _ => {}
        }
    }

    /// When something is due again, if nothing comes before that.
    pub fn next(&self, now: Time) -> Time {
        let busy = self.burst.is_some() || !self.again.is_empty() || !self.fresh.is_empty();
        let photo = self.photo.as_ref().and_then(|p| p.out.as_ref()).filter(|o| o.waits());
        if busy {
            self.paced.clamp(now + 200, now + 5 * MS)
        } else if let Some(o) = photo {
            o.at.clamp(now + 200, now + 10 * MS)
        } else {
            now + 10 * MS
        }
    }

    // ---- the voice ------------------------------------------------------------------------------------------

    /// A frame from the encoder, and when its sound was recorded. There is one every 20 ms. While the microphone is off or the call waits,
    /// none is taken from outside.
    pub fn say(&mut self, frame: &[u8], recorded: Time, now: Time) {
        if self.state == State::Talking && !self.is_silent() {
            self.strain.said(now, recorded);
            self.speak(frame, recorded);
        }
    }

    /// How many frames of the voice there have been. The next one has this number.
    pub fn frames(&self) -> u32 {
        self.voice
    }

    /// Whether the microphone isn't needed now.
    pub fn is_silent(&self) -> bool {
        self.muted || self.rests()
    }

    /// Goes on in the place of the microphone.
    fn be_silent(&mut self, now: Time) {
        if !self.is_silent() || self.state != State::Talking {
            self.hush = None;
            return;
        }
        // Where the last frame ended, if that was just now.
        let goes_on = self.zero.map(|z| (z + (u64::from(self.voice) * FRAME_TIME) as f64).max(0.0) as Time);
        let mut due = self.hush.or(goes_on).filter(|t| t.abs_diff(now) < 200 * MS).unwrap_or(now);
        while due <= now {
            self.speak(&SILENCE, due);
            due += FRAME_TIME;
        }
        self.hush = Some(due);
    }

    /// Looks once a second at how much of the voice had to be made up in the last five, and tells the other side if that changes. They can't
    /// know it otherwise.
    fn judge(&mut self, now: Time) {
        if self.state != State::Talking || self.quality.back().is_some_and(|q| now < q.0 + SECOND) {
            return;
        }
        self.quality.push_back((now, self.ear.played, self.ear.made));
        if self.quality.len() > 6 {
            self.quality.pop_front();
        }
        let (from, to) = (self.quality[0], self.quality[self.quality.len() - 1]);
        let (played, made) = (to.1 - from.1, to.2 - from.2);
        let bad = played >= 200 && made as f64 / played as f64 > if self.weak { 0.02 } else { 0.08 };
        if bad != self.weak {
            self.weak = bad;
            self.tell(Note::Weak(bad));
        }
    }

    fn speak(&mut self, frame: &[u8], recorded: Time) {
        let zero = recorded as f64 - (u64::from(self.voice) * FRAME_TIME) as f64;
        self.zero = Some(match self.zero {
            Some(z) if (z - zero).abs() < 100_000.0 => z + (zero - z) * 0.02,
            _ => zero,
        });
        let size = if self.is_thrifty() { VOICE_THRIFTY } else { VOICE };
        // One that is too long is left out. Its length would tell something about what was said.
        let mut slot = if frame.len() < size { [&[frame.len() as u8][..], frame].concat() } else { vec![0] };
        slot.resize(size, 0);
        self.said.push_front(slot);
        self.said.truncate(KEPT);
        let no = self.voice;
        self.voice += 1;
        let pairs = self.is_thrifty();
        if pairs && no.is_multiple_of(2) {
            return;
        }
        let each = if pairs { 2 } else { 1 };
        let copies = if self.means.copies { self.copies.min(self.room(size, each)) } else { 0 };
        let count = each * (1 + copies);
        let count = if self.now < self.refill { KEPT } else { count };
        let frames: Vec<Vec<u8>> = self.said.iter().take(count).take_while(|s| s.len() == size).cloned().collect();
        self.voices.push_back(Part::Voice { no, frames });
        // A program that was stopped for a while doesn't pour out what it has.
        while self.voices.len() > 5 {
            self.voices.pop_front();
        }
    }

    /// How many copies of the voice the network has room for. If there is too little of it, the loss comes from what we send, and more copies would
    /// only add to it. While a queue stands, it may be ours, whatever the rate says, so there has to be room for much more.
    fn room(&self, size: usize, each: usize) -> usize {
        let bits = |copies: usize| ((size * each * (1 + copies) + AROUND + OUTSIDE) * 8 * 50 / each) as f64;
        let rate = self.control.rate() / if self.control.queue() > 150 * MS { 3.0 } else { 1.0 };
        (1..=3).take_while(|c| bits(*c) < rate).count()
    }

    // ---- the picture ------------------------------------------------------------------------------------------

    /// How many repairs there are for one packet of the picture.
    fn repairs(&self) -> f64 {
        if !self.means.repairs || self.loss < 0.004 {
            return 0.0;
        }
        // If asking again takes no longer than a picture, that does most of it.
        let far = ((self.round as f64 / 1000.0 - 30.0) / 90.0).clamp(0.0, 1.0);
        (self.loss * (0.6 + 1.4 * far) + 0.03 + 0.05 * far).min(0.5)
    }

    fn codec(&self) -> Codec {
        let fits = |c: &Codec| {
            let can = |all: &[Can], f: &dyn Fn(&Can) -> u16| all.iter().any(|x| x.codec == *c && f(x) > 0);
            can(&self.can, &|x| x.encode) && can(&self.other.can, &|x| x.decode)
        };
        [Codec::Av1, Codec::Hevc, Codec::H264].into_iter().find(fits).unwrap_or(Codec::H264)
    }

    /// How long what waits here would take.
    fn waits(&self) -> Time {
        let bytes: usize = self.fresh.iter().map(|f| f.0.len() + AROUND + OUTSIDE).sum();
        (bytes as f64 * 8e6 / self.control.rate().max(50_000.0)) as Time
    }

    /// What the encoder shall do with the next picture. Ask before each.
    pub fn order(&mut self, now: Time) -> Order {
        // Pictures are put in time by the voice. A microphone that never gives anything must not take the picture along.
        if self.zero.is_none() && self.state == State::Talking {
            self.zero = self.began.filter(|b| now > b + 2 * SECOND).map(|b| b as f64);
        }
        let (bytes, since) = self.beside_from;
        if now >= since + 500 * MS {
            let bits = (self.beside_bytes - bytes) as f64 * 8e6 / (now - since) as f64;
            self.beside = if since == 0 { self.beside } else { bits };
            self.beside_from = (self.beside_bytes, now);
        }
        let codec = self.codec();
        let over = 1.0 + self.repairs() + self.loss;
        let bits = ((self.control.rate() * 0.96 - self.beside) / over * 0.95).max(0.0);
        // What a size needs at least to look good with HEVC. Others need more or less.
        let need = match codec {
            Codec::H264 => 1.5,
            Codec::Hevc => 1.0,
            Codec::Av1 => 0.85,
        };
        let most = |all: &[Can], f: &dyn Fn(&Can) -> u16| all.iter().find(|x| x.codec == codec).map_or(720, f);
        let limit = most(&self.can, &|x| x.encode).min(most(&self.other.can, &|x| x.decode));
        // No more than they look at. In a small window half of it is enough.
        let seen = self.other.sees.unwrap_or(u16::MAX);
        let limit = limit.min(SIZES.iter().rev().find(|s| s.0 >= seen).map_or(1080, |s| s.0)).min(self.strain.lines());
        let fits = |f: f64| SIZES.iter().find(|s| s.0 <= limit.max(180) && bits >= s.1 * need * f).map_or(180, |s| s.0);
        let (was, since) = self.size;
        let young = self.began.is_some_and(|b| now < b + 3 * SECOND);
        let (up, down) = (fits(if young { 1.0 } else { 1.25 }), fits(0.8));
        if was == 0 || down < was || (up > was && (young || now > since + 3 * SECOND)) {
            self.size = (if was == 0 || up > was { up } else { down }, now);
        }
        // With so little room one a second is better than one that stands still, and with even less the other side is told that none comes.
        let narrow = bits < if self.narrow.0 { 20_000.0 } else { 10_000.0 };
        let begun = self.state == State::Talking && self.began.is_some_and(|b| now > b + 2 * SECOND);
        // Around that limit it may come and go too fast for this, and still no picture goes out.
        if !begun || !self.on || self.rests() || seen == 0 || self.zero.is_none() {
            self.painted = now;
        }
        // With enough room it's the encoder that gives nothing, and the network has no part in it.
        let stuck = now > self.painted + 3 * SECOND && bits < 90_000.0;
        if narrow == self.narrow.0 || !begun || !self.films.0 || self.rests() {
            self.narrow.1 = now;
        }
        let long = now >= self.narrow.1 + if self.narrow.0 { self.patience } else { 2 * SECOND };
        if long || stuck && !self.narrow.0 {
            self.patience = match self.narrow.0 {
                true => self.patience,
                false if self.back > 0 && now < self.back + 20 * SECOND => (self.patience * 2).min(30 * SECOND),
                false => 2 * SECOND,
            };
            self.back = if self.narrow.0 { now } else { self.back };
            self.narrow = (!self.narrow.0, now);
            let what = if self.narrow.0 { "no picture goes out" } else { "pictures go out again" };
            self.note_step(now, format!("{what}, room for {:.0} kbit/s", bits / 1000.0));
            self.yields();
        }
        let enough = bits > 10_000.0 && !self.rests() && seen > 0;
        let go = self.on && self.state == State::Talking && enough && self.waits() < 70 * MS && self.zero.is_some();
        Order {
            go,
            whole: self.whole,
            // Where there is so little, a mistake about it costs the voice more than the picture gains.
            bits: (bits * if bits < 90_000.0 { 0.5 } else { 1.0 }) as u32,
            lines: self.size.0,
            each: if bits < 40_000.0 {
                1
            } else if bits < 90_000.0 {
                10
            } else if bits < 160_000.0 || self.is_thrifty() {
                20
            } else {
                30
            }
            .min(self.strain.each().max(1))
            .min(self.other.each.unwrap_or(ALL)),
            codec,
        }
    }

    /// A picture from the encoder, and when it was taken. `spare` if no other one builds on it.
    pub fn picture(&mut self, codec: Codec, bytes: &[u8], key: bool, spare: bool, taken: Time, now: Time) {
        let Some(zero) = self.zero.filter(|_| self.on && self.state == State::Talking) else { return };
        if !key && self.base.is_none() {
            return;
        }
        let number = self.picture;
        self.picture += 1;
        let back = if key { Some(0) } else { self.base.and_then(|b| u8::try_from(number - b).ok()) };
        // On a slow network a long packet would hold up the voice.
        let piece = if self.control.rate() < 700_000.0 { PIECE / 2 } else { PIECE };
        let count = bytes.len().div_ceil(piece);
        let (Some(back), true) = (back, count > 0 && count <= PIECES) else {
            (self.whole, self.base) = (true, None);
            return;
        };
        if key {
            // Nothing before it is needed any more.
            self.fresh.clear();
            self.again.clear();
            (self.whole, self.last_whole) = (false, (number, now));
        }
        self.painted = now;
        if !spare {
            self.base = Some(number);
        }
        // All that follows depends on this one, so it always gets a repair.
        self.owed = if key { self.owed.max(1.0) } else { self.owed };
        let time = ((taken as f64 - zero) / 1000.0).max(0.0) as u32;
        self.eye.log.add('s', &[number.into(), bytes.len() as u64, key.into(), taken, now]);
        let size = bytes.len().div_ceil(count);
        for (i, b) in bytes.chunks(size).enumerate() {
            let p = Piece {
                picture: number,
                index: i as u16,
                count: count as u16,
                key,
                spare,
                back,
                time,
                codec: codec as u8,
                bytes: b.to_vec(),
            };
            self.fresh.push_back((p.write(), spare, number));
        }
    }

    fn paint(&mut self, now: Time, out: &mut Vec<(Way, Vec<u8>)>) {
        // The network is measured while it rings, so that the talk begins with what it can do.
        let ringing = matches!(self.state, State::Rings | State::Incoming) && self.on && self.measured < 3;
        if self.burst.is_none() && (ringing || (self.state == State::Talking && self.on)) {
            if let Some((id, rate, left)) = self.control.group(now) {
                self.burst = Some(Burst { id, rate, left });
                self.measured += 1;
                self.paced = self.paced.max(now);
            }
        }
        let to = self.paths[self.path].to;
        let mut flying: usize = {
            let from = now.saturating_sub(SECOND.min(self.round * 4 + 200 * MS));
            self.sent.iter().rev().take_while(|s| s.at > from).filter(|s| s.fate == Fate::Flying).map(|s| s.size).sum()
        };
        let window = self.control.window(self.round);
        self.paced = self.paced.max(now.saturating_sub(5 * MS));
        while self.paced <= now {
            let measured = self.burst.as_ref().map_or(0, |b| b.id);
            if measured == 0 && flying > window {
                break;
            }
            let Some((part, piece)) = self.next_piece(now, measured > 0) else { break };
            let parts: Vec<Part> = part.into_iter().collect();
            let b = self.packet(&parts, piece, measured, self.path, now);
            let size = b.len() + OUTSIDE;
            flying += size;
            out.push((to, b));
            let rate = match &mut self.burst {
                Some(b) => {
                    b.left -= 1;
                    let rate = b.rate;
                    if b.left == 0 {
                        self.burst = None;
                    }
                    rate
                }
                None => (self.control.rate() * 1.3).max(200_000.0),
            };
            self.paced += (size as f64 * 8e6 / rate) as Time;
        }
    }

    /// The next packet of the picture. With `fill` there is always one, if need be an empty one.
    fn next_piece(&mut self, now: Time, fill: bool) -> Option<(Option<Part>, Option<u32>)> {
        // If the network broke down, a new and smaller picture is here sooner than all that is missing.
        let bits = self.again.len() as f64 * 8.0 * 1228.0;
        if bits > self.control.rate() * 0.3 && self.again.len() > 8 && self.base.is_some() {
            self.again.clear();
            self.fresh.clear();
            (self.whole, self.base) = (true, None);
        }
        while let Some(id) = self.again.pop_front() {
            let Some(s) = id.checked_sub(self.store_first).and_then(|k| self.store.get(k as usize)) else { continue };
            let of_use = if s.spare { now + self.round / 2 < s.at + 90 * MS } else { now < s.at + SECOND };
            if !s.got && of_use {
                self.count.again += 1;
                return Some((Some(Part::Piece { id, bytes: s.bytes.clone() }), Some(id)));
            }
        }
        // A spare picture that would come too late anyway.
        while self.fresh.front().is_some_and(|f| f.1) && self.waits() > 60 * MS {
            let number = self.fresh[0].2;
            while self.fresh.front().is_some_and(|f| f.2 == number) {
                self.fresh.pop_front();
            }
        }
        if let Some((bytes, spare, number)) = self.fresh.pop_front() {
            let id = self.store_first + self.store.len() as u32;
            self.store.push_back(Stored { bytes: bytes.clone(), at: now, spare, got: false });
            while self.store.len() > STORE {
                self.store.pop_front();
                self.store_first += 1;
            }
            self.owed += self.repairs() * if spare { 0.5 } else { 1.0 };
            if self.fresh.front().is_none_or(|f| f.2 != number) {
                self.eye.log.add('z', &[number.into(), now]);
                if self.last_whole.0 == number {
                    self.last_whole.1 = now;
                }
                self.end_of_picture();
            }
            return Some((Some(Part::Piece { id, bytes }), Some(id)));
        }
        if let Some(r) = self.mends.pop_front() {
            self.count.repairs += 1;
            return Some((Some(r), None));
        }
        fill.then_some((None, None))
    }

    /// Repairs go out behind each picture, and cover all that isn't confirmed yet.
    fn end_of_picture(&mut self) {
        let n = self.owed as usize;
        self.owed -= n as f64;
        let end = self.store.len();
        let from = end.saturating_sub(mend::WIDE);
        let Some(first) = (from..end).find(|i| !self.store[*i].got) else { return };
        for _ in 0..n {
            self.seed = self.seed.wrapping_add(1);
            let id = self.store_first + first as u32;
            let bytes = mend::mix(self.seed, id, self.store.range(first..end).map(|s| &s.bytes[..]));
            self.mends.push_back(Part::Repair { first: id, count: (end - first) as u8, seed: self.seed, bytes });
        }
        while self.mends.len() > 48 {
            self.mends.pop_front();
        }
    }

    /// The next picture for the decoder, whether it is worth showing, and how long it should wait to fit to the voice.
    pub fn look(&mut self, now: Time) -> Option<(Shown, bool, Time)> {
        let s = self.eye.take()?;
        let early = self.early(s.time, now);
        // One that is far behind the voice is left out if a newer one is there already. But if they are all behind, and there is always a newer
        // one, some have to be shown, or the picture would stand still.
        let show = early > -120_000 || self.eye.waiting() == 0 || now >= self.showed + 90 * MS;
        if show {
            self.showed = now;
        }
        let wait = (early + self.behind as i64).clamp(0, 250_000) as Time;
        self.eye.log.add('l', &[s.number.into(), now, show.into(), wait]);
        Some((s, show, wait))
    }

    /// How much sooner than its sound a picture is here, or later if it is less than 0.
    fn early(&mut self, time: u32, now: Time) -> i64 {
        let Some(at) = self.ear.position() else {
            self.line = None;
            return 0;
        };
        // The voice is handed over in pieces of 20 ms, and pictures shown by it would jump along. So they follow the line through it.
        let ahead = at as f64 - now as f64;
        let line = match self.line {
            Some(l) if (l - ahead).abs() < 60_000.0 => l + (ahead - l) * 0.05,
            _ => ahead,
        };
        self.line = Some(line);
        let early = i64::from(time) * 1000 - (now as f64 + line) as i64 + self.speaker as i64 - self.screen as i64;
        self.late += (-early as f64 - self.late) * 0.03;
        self.ear.hold = (self.late - 40_000.0).clamp(0.0, 40_000.0) as Time;
        self.waits_for_late_ones(-early);
        early
    }

    /// Lets pictures be shown a little after their sound, so that those that come late don't make it stand still. On a good line it is nothing.
    /// On a bad one it is what 95 of 100 pictures need, and never so much that lips and voice come apart: people notice 45 ms (ITU-R BT.1359).
    fn waits_for_late_ones(&mut self, late: i64) {
        self.lates.push_back(late);
        if self.lates.len() > 90 {
            self.lates.pop_front();
        }
        let mut all: Vec<i64> = self.lates.iter().copied().collect();
        all.sort_unstable();
        // A few milliseconds are the pace of sending and not the line.
        let aim = Some(all[all.len() * 95 / 100]).filter(|a| *a >= 16_000).map_or(0.0, |a| a.min(MOST_BEHIND) as f64);
        // More at once, and less slowly.
        self.behind = if aim > self.behind { aim } else { self.behind + (aim - self.behind) * 0.02 };
    }

    pub fn numbers(&self, now: Time) -> Numbers {
        Numbers {
            round: self.round,
            queue: self.control.queue(),
            rate: self.control.rate(),
            loss: self.loss,
            direct: !self.relayed(),
            weak: self.state == State::Talking && (self.weak || now > self.last + SECOND),
            gone: self.state == State::Talking && now > self.last + 2 * SECOND,
            mended: self.eye.mended,
            ..self.count
        }
    }
}
