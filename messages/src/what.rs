//! What people send each other. All of it is written by somebody else's program, so it is read with suspicion.

use crate::bell::{Ended, Ring};
use crate::games::{read_lanes, write_lanes, Begins, Lanes, Sent, Start, Turn, MOVE_MOST};
use crate::group::list::{Card, Cid, Mid, PICTURE_MOST};
use crate::kin::List;
use crate::seal::Point;
use suite_core::crypto::Seal;
use suite_core::wire::{Reader, Writer};

/// A random number for each message, made by the one who writes it.
pub type Id = [u8; 16];

pub const TEXT_MOST: usize = 16 * 1024;
pub const NAME_MOST: usize = 64;
pub const RECORD_MOST: usize = 40 * 1024;
/// A small picture to show before the real one is there.
pub const SMALL_MOST: usize = 12 * 1024;
/// 64 parts of nearly 1 MB.
pub const PARTS_MOST: usize = 64;
/// How long the way to a server can be.
pub const WAY_MOST: usize = 326;
/// How many heights the drawing of a voice has.
pub const WAVE_MOST: usize = 64;
/// How long a message can be changed, and how long it can be taken back, in seconds. Both sides count it by the clock of the messages.
pub const CHANGE_TIME: u64 = 3600;
pub const TAKE_TIME: u64 = 86_400;

/// How long a question and each of its answers can be, and how many there are.
pub const QUESTION_MOST: usize = 300;
pub const ANSWER_MOST: usize = 100;
pub const ANSWERS: std::ops::RangeInclusive<usize> = 2..=12;

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct File {
    pub name: String,
    pub size: u64,
    pub key: [u8; 32],
    pub parts: Vec<[u8; 32]>,
    /// For a picture: width, height, and a small one.
    pub picture: Option<(u32, u32, Vec<u8>)>,
    /// For something spoken: how long it is in milliseconds, and how loud it is along the way.
    pub voice: Option<(u32, Vec<u8>)>,
}

impl File {
    /// What opens its pieces.
    pub fn seal(&self) -> Seal {
        Seal::that_stays(self.key)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum What {
    /// The first thing each side says. `number` is what the invitation committed to, from the one who invited.
    Hi {
        name: String,
        context: String,
        /// Their owner keys for each app.
        keys: List,
        number: Option<[u8; 16]>,
    },
    Text {
        text: String,
        reply: Option<Id>,
        effect: u8,
        /// Seconds after arrival, or 0.
        gone: u32,
    },
    File {
        file: File,
        reply: Option<Id>,
        gone: u32,
        /// What was written to it. Something spoken has none.
        text: String,
        effect: u8,
    },
    /// An empty one takes it back.
    React {
        to: Id,
        mark: String,
    },
    /// Prove it.
    Ask {
        about: String,
        code: [u8; 8],
    },
    Proof {
        ask: Id,
        signature: Option<[u8; 64]>,
    },
    Game(Start),
    Move {
        game: Id,
        sent: Sent,
    },
    /// All the moves of a game that this side has, when the two sides don't have the same.
    Lanes {
        game: Id,
        lanes: Lanes,
    },
    /// The first record of the one who heard a hello: up to which of the other's records it has everything.
    Got {
        no: u64,
    },
    /// "Someone has answered this invitation before you."
    Used,
    /// The same message with another text. Only the one who wrote it can do that, and what it said before stays to be seen.
    Edit {
        to: Id,
        text: String,
    },
    /// The one who wrote it takes it back.
    TakeBack {
        to: Id,
    },
    /// What is left of a message that was taken back.
    Taken,
    /// A call. The keys are only there on the way. How it ended is what this phone wrote down, and the other one has its own words for it.
    Call {
        ring: Option<Box<Ring>>,
        video: bool,
        ended: Ended,
        seconds: u32,
    },
    /// Whether nobody should ring for messages (`knock`).
    Quiet(bool),
    /// "We know each other here. Let us use that app together too." It has the invitation of that app, and the row if they have
    /// changed their key there.
    Introduce {
        wallet: u32,
        invitation: Vec<u8>,
        way: Vec<u8>,
        row: Vec<u8>,
    },
    /// A document of Drive that they share.
    Document {
        number: [u8; 16],
        name: String,
        /// 1 to read it and 2 to change it.
        rights: u8,
        sealed: Vec<u8>,
    },
    /// Their new keys for other apps, as `kin::Row` has them.
    Rows(Vec<(u32, Vec<u8>)>),
    /// Our new key in Messages itself: the owner keys from the first day and the row that both of them signed (`rows`). With nothing in it, it
    /// asks for theirs. These go only over a session with a key that isn't taken yet.
    Renewed(Option<Box<(List, Vec<u8>)>>),
    /// What somebody changed about a group. Every phone writes it down from the signed words, and it is never sent.
    Changed {
        by: Mid,
        kind: u8,
        who: Mid,
        text: String,
    },
    /// Between two: an invitation to a group, the card of the one who says yes, and what they need to be in it.
    Invite {
        group: Cid,
        title: String,
        people: Vec<String>,
    },
    Card {
        group: Cid,
        card: Box<Card>,
    },
    Welcome {
        group: Cid,
        /// Which part of it this is, and how many there are. One record can't hold the words of a large group.
        part: u8,
        parts: u8,
        bytes: Vec<u8>,
    },
    /// Which of their contacts somebody is. Each mark can only be found by the contact that it is about.
    Marks(Vec<[u8; 8]>),
    /// An admin deletes what somebody wrote.
    Remove {
        to: Id,
    },
    Poll {
        question: String,
        answers: Vec<String>,
        several: bool,
    },
    /// `poll` is the start of the hash of the question and the answers, so nobody can be shown another one.
    Vote {
        to: Id,
        poll: [u8; 8],
        picks: Vec<u8>,
    },
    EndPoll {
        to: Id,
    },
    Pin {
        to: Id,
        on: bool,
    },
    /// Sealed for one member, although all get it.
    ForOne {
        to: Mid,
        once: Point,
        sealed: Vec<u8>,
    },
    /// What was in it: an invitation to be contacts, or the link of another group. It is never sent like this.
    Offer {
        group: bool,
        letters: String,
    },
    /// What somebody calls themselves now, and their picture. An empty one takes it away.
    Me {
        name: String,
        picture: Vec<u8>,
    },
    /// Something a later version sends.
    Unknown(u8),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Record {
    pub id: Id,
    /// Goes up with every record from one side, and is never used again.
    pub no: u64,
    /// The one before it, so that a gap is seen.
    pub before: u64,
    /// Lamport's clock.
    pub clock: u64,
    pub at: u64,
    pub what: What,
}

/// Takes out what could make a text look like something else: control characters and marks that turn the direction.
pub fn clean(s: &str, lines: bool) -> String {
    s.chars()
        .filter(|c| {
            (lines && *c == '\n')
                || !(c.is_control()
                    || matches!(*c, '\u{200e}' | '\u{200f}' | '\u{061c}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}'))
        })
        .collect()
}

fn wallet(r: &mut Reader) -> Option<u32> {
    r.num()?.try_into().ok().filter(|w| *w < 1 << 31)
}

fn text(r: &mut Reader, most: usize, lines: bool) -> Option<String> {
    let b = r.bytes().filter(|b| b.len() <= most)?;
    Some(clean(std::str::from_utf8(b).ok()?, lines))
}

fn maybe<const N: usize>(r: &mut Reader) -> Option<Option<[u8; N]>> {
    match r.byte()? {
        0 => Some(None),
        1 => Some(Some(r.array()?)),
        _ => None,
    }
}

fn put_maybe(w: &mut Writer, v: Option<&[u8]>) {
    w.byte(v.is_some().into());
    w.raw(v.unwrap_or_default());
}

impl File {
    pub(crate) fn write(&self, w: &mut Writer) {
        w.bytes(self.name.as_bytes());
        w.num(self.size);
        w.raw(&self.key);
        w.num(self.parts.len() as u64);
        self.parts.iter().for_each(|p| w.raw(p));
        if let Some((x, y, small)) = &self.picture {
            w.byte(1);
            w.num((*x).into());
            w.num((*y).into());
            w.bytes(small);
        } else if let Some((long, wave)) = &self.voice {
            w.byte(2);
            w.num((*long).into());
            w.bytes(wave);
        } else {
            w.byte(0);
        }
    }

    pub(crate) fn read(r: &mut Reader) -> Option<File> {
        let name = text(r, 255, false)?.replace(['/', '\\'], "_");
        let (size, key, n) = (r.num()?, r.array()?, r.num()? as usize);
        if n == 0 || n > PARTS_MOST || size > (n * suite_core::crypto::PIECE_ROOM) as u64 {
            return None;
        }
        let parts = (0..n).map(|_| r.array()).collect::<Option<_>>()?;
        let (mut picture, mut voice) = (None, None);
        match r.byte()? {
            0 => {}
            1 => {
                let (x, y) = (r.num()?.try_into().ok()?, r.num()?.try_into().ok()?);
                let small = r.bytes()?;
                if x == 0 || y == 0 || x > 20_000 || y > 20_000 || small.len() > SMALL_MOST {
                    return None;
                }
                picture = Some((x, y, small.to_vec()));
            }
            2 => {
                let long = r.num()?.try_into().ok().filter(|l| *l <= 24 * 3_600_000)?;
                voice = Some((long, r.bytes().filter(|w| w.len() <= WAVE_MOST)?.to_vec()));
            }
            _ => return None,
        }
        Some(File { name, size, key, parts, picture, voice })
    }
}

/// A move as it goes over a call: the game, and the move as the conversation writes it.
pub(crate) fn move_write(game: &Id, sent: &Sent) -> Vec<u8> {
    let mut w = Writer::default();
    What::Move { game: *game, sent: sent.clone() }.write(&mut w);
    w.0.split_off(1)
}

/// The same read back. What follows the move has to be zeros, which only fill it up.
pub(crate) fn move_read(b: &[u8]) -> Option<What> {
    let mut all = vec![8];
    all.extend_from_slice(b);
    let mut r = Reader(&all);
    let what = What::read(&mut r).filter(|w| matches!(w, What::Move { .. }))?;
    r.0.iter().all(|x| *x == 0).then_some(what)
}

impl What {
    pub fn write(&self, w: &mut Writer) {
        match self {
            What::Hi { name, context, keys, number } => {
                w.byte(1);
                w.bytes(name.as_bytes());
                w.bytes(context.as_bytes());
                w.raw(keys.bytes());
                put_maybe(w, number.as_ref().map(|n| &n[..]));
            }
            What::Text { text, reply, effect, gone } => {
                w.byte(2);
                w.bytes(text.as_bytes());
                put_maybe(w, reply.as_ref().map(|n| &n[..]));
                w.byte(*effect);
                w.num((*gone).into());
            }
            What::File { file, reply, gone, text, effect } => {
                // Without words it is what it always was, so versions before this one can read it.
                let more = !text.is_empty() || *effect > 0;
                w.byte(if more { 43 } else { 3 });
                file.write(w);
                put_maybe(w, reply.as_ref().map(|n| &n[..]));
                w.num((*gone).into());
                if more {
                    w.bytes(text.as_bytes());
                    w.byte(*effect);
                }
            }
            What::React { to, mark } => {
                w.byte(4);
                w.raw(to);
                w.bytes(mark.as_bytes());
            }
            What::Ask { about, code } => {
                w.byte(5);
                w.bytes(about.as_bytes());
                w.raw(code);
            }
            What::Proof { ask, signature } => {
                w.byte(6);
                w.raw(ask);
                put_maybe(w, signature.as_ref().map(|n| &n[..]));
            }
            What::Game(s) => {
                w.byte(7);
                w.raw(&[s.kind, s.version, s.begins as u8]);
                w.raw(&s.dice);
            }
            What::Move { game, sent } => {
                w.byte(8);
                w.raw(game);
                w.num(sent.number.into());
                w.num(sent.seen.into());
                w.raw(&sent.known);
                w.raw(&sent.turn.mark);
                w.bytes(&sent.turn.bytes);
            }
            What::Lanes { game, lanes } => {
                w.byte(11);
                w.raw(game);
                write_lanes(lanes, w);
            }
            What::Got { no } => {
                w.byte(9);
                w.num(*no);
            }
            What::Used => w.byte(10),
            What::Edit { to, text } => {
                w.byte(40);
                w.raw(to);
                w.bytes(text.as_bytes());
            }
            What::TakeBack { to } => {
                w.byte(41);
                w.raw(to);
            }
            What::Taken => w.byte(42),
            What::Call { ring, video, ended, seconds } => {
                w.raw(&[44, (*video).into(), *ended as u8]);
                w.num((*seconds).into());
                put_maybe(w, ring.as_ref().map(|r| &r[..]));
            }
            What::Quiet(quiet) => w.raw(&[45, (*quiet).into()]),
            What::Introduce { wallet, invitation, way, row } => {
                w.byte(46);
                w.num((*wallet).into());
                [invitation, way, row].iter().for_each(|b| w.bytes(b));
            }
            What::Document { number, name, rights, sealed } => {
                w.byte(47);
                w.raw(number);
                w.bytes(name.as_bytes());
                w.byte(*rights);
                w.bytes(sealed);
            }
            What::Rows(all) => {
                w.byte(48);
                w.byte(all.len() as u8);
                for (wallet, row) in all {
                    w.num((*wallet).into());
                    w.bytes(row);
                }
            }
            What::Renewed(new) => {
                w.raw(&[49, new.is_some().into()]);
                if let Some((list, row)) = new.as_deref() {
                    w.raw(list.bytes());
                    w.bytes(row);
                }
            }
            What::Changed { by, kind, who, text } => {
                w.byte(50);
                w.raw(by);
                w.byte(*kind);
                w.raw(who);
                w.bytes(text.as_bytes());
            }
            What::Invite { group, title, people } => {
                w.byte(52);
                w.raw(group);
                w.bytes(title.as_bytes());
                w.byte(people.len() as u8);
                people.iter().for_each(|p| w.bytes(p.as_bytes()));
            }
            What::Card { group, card } => {
                w.byte(53);
                w.raw(group);
                card.write(w);
            }
            What::Welcome { group, part, parts, bytes } => {
                w.byte(54);
                w.raw(group);
                w.byte(*part);
                w.byte(*parts);
                w.bytes(bytes);
            }
            What::Marks(all) => {
                w.byte(55);
                w.byte(all.len() as u8);
                all.iter().for_each(|m| w.raw(m));
            }
            What::Remove { to } => {
                w.byte(57);
                w.raw(to);
            }
            What::Poll { question, answers, several } => {
                w.byte(58);
                w.byte((*several).into());
                w.bytes(question.as_bytes());
                w.byte(answers.len() as u8);
                answers.iter().for_each(|a| w.bytes(a.as_bytes()));
            }
            What::Vote { to, poll, picks } => {
                w.byte(59);
                w.raw(to);
                w.raw(poll);
                w.bytes(picks);
            }
            What::EndPoll { to } => {
                w.byte(60);
                w.raw(to);
            }
            What::Pin { to, on } => {
                w.byte(61);
                w.raw(to);
                w.byte((*on).into());
            }
            What::ForOne { to, once, sealed } => {
                w.byte(62);
                w.raw(to);
                w.raw(once);
                w.bytes(sealed);
            }
            What::Offer { group, letters } => {
                w.byte(63);
                w.byte((*group).into());
                w.bytes(letters.as_bytes());
            }
            What::Me { name, picture } => {
                w.byte(64);
                w.bytes(name.as_bytes());
                w.bytes(picture);
            }
            What::Unknown(k) => w.byte(*k),
        }
    }

    pub fn read(r: &mut Reader) -> Option<What> {
        Some(match r.byte()? {
            1 => What::Hi {
                name: text(r, NAME_MOST, false)?,
                context: String::from_utf8(r.bytes()?.to_vec()).ok().filter(|c| crate::kin::is_context(c))?,
                keys: List::read(r)?,
                number: maybe(r)?,
            },
            2 => What::Text {
                text: text(r, TEXT_MOST, true)?,
                reply: maybe(r)?,
                effect: r.byte()?,
                gone: r.num()?.try_into().ok()?,
            },
            k @ (3 | 43) => {
                let (file, reply, gone) = (File::read(r)?, maybe(r)?, r.num()?.try_into().ok()?);
                let (text, effect) = if k == 43 { (text(r, TEXT_MOST, true)?, r.byte()?) } else { (String::new(), 0) };
                if file.voice.is_some() && !text.is_empty() {
                    return None;
                }
                What::File { file, reply, gone, text, effect }
            }
            4 => What::React { to: r.array()?, mark: text(r, 32, false)? },
            5 => What::Ask { about: text(r, 200, false).filter(|a| crate::prove::plain(a) == *a)?, code: r.array()? },
            6 => What::Proof { ask: r.array()?, signature: maybe(r)? },
            7 => {
                let (kind, version) = (r.byte()?, r.byte()?);
                let s = Start { kind, version, begins: Begins::Other, dice: [0; 32] };
                if !s.is_known() {
                    // Whatever a later version adds, it is shown as a game.
                    r.0 = &[];
                    return Some(What::Game(s));
                }
                What::Game(Start { begins: Begins::from(r.byte()?)?, dice: r.array()?, ..s })
            }
            8 => {
                let game = r.array()?;
                let (number, seen) = (r.num()?.try_into().ok()?, r.num()?.try_into().ok()?);
                let (known, mark) = (r.array()?, r.array()?);
                let bytes = r.bytes().filter(|b| b.len() <= MOVE_MOST)?.to_vec();
                What::Move { game, sent: Sent { number, seen, known, turn: Turn { bytes, mark } } }
            }
            11 => What::Lanes { game: r.array()?, lanes: read_lanes(r)? },
            9 => What::Got { no: r.num()? },
            10 => What::Used,
            // 11 to 39 are left for games.
            40 => What::Edit { to: r.array()?, text: text(r, TEXT_MOST, true)? },
            41 => What::TakeBack { to: r.array()? },
            42 => What::Taken,
            // 43 is a file with words, and 50 to 63 are for groups. 51 and 56 are free.
            44 => What::Call {
                video: r.byte()? == 1,
                ended: Ended::from(r.byte()?),
                seconds: r.num()?.try_into().ok()?,
                ring: maybe(r)?.map(Box::new),
            },
            45 => What::Quiet(r.byte()? == 1),
            46 => What::Introduce {
                wallet: wallet(r)?,
                invitation: r.bytes()?.to_vec(),
                way: r.bytes().filter(|b| b.len() <= WAY_MOST)?.to_vec(),
                row: r.bytes()?.to_vec(),
            },
            47 => What::Document {
                number: r.array()?,
                name: text(r, 120, false)?,
                rights: r.byte().filter(|n| (1..=2).contains(n))?,
                sealed: r.bytes().filter(|b| b.len() <= 1024)?.to_vec(),
            },
            48 => {
                let count = r.byte().filter(|n| (1..=8).contains(n))?;
                What::Rows((0..count).map(|_| Some((wallet(r)?, r.bytes()?.to_vec()))).collect::<Option<_>>()?)
            }
            49 => What::Renewed(match r.byte()? {
                0 => None,
                _ => Some(Box::new((List::read(r)?, r.bytes()?.to_vec()))),
            }),
            50 => What::Changed { by: r.array()?, kind: r.byte()?, who: r.array()?, text: text(r, 2100, true)? },
            52 => What::Invite {
                group: r.array()?,
                title: text(r, NAME_MOST, false)?,
                people: (0..r.byte()?).map(|_| text(r, NAME_MOST, false)).collect::<Option<_>>()?,
            },
            53 => What::Card { group: r.array()?, card: Box::new(Card::read(r)?) },
            54 => What::Welcome { group: r.array()?, part: r.byte()?, parts: r.byte()?, bytes: r.bytes()?.to_vec() },
            55 => What::Marks((0..r.byte()?).map(|_| r.array()).collect::<Option<_>>()?),
            57 => What::Remove { to: r.array()? },
            58 => {
                let (several, question, n) = (r.byte()? == 1, text(r, QUESTION_MOST, false)?, r.byte()?);
                let answers: Vec<String> = (0..n).map(|_| text(r, ANSWER_MOST, false)).collect::<Option<_>>()?;
                if !ANSWERS.contains(&answers.len()) || question.is_empty() || answers.iter().any(String::is_empty) {
                    return None;
                }
                What::Poll { question, answers, several }
            }
            59 => What::Vote { to: r.array()?, poll: r.array()?, picks: r.bytes()?.to_vec() },
            60 => What::EndPoll { to: r.array()? },
            61 => What::Pin { to: r.array()?, on: r.byte()? == 1 },
            62 => What::ForOne { to: r.array()?, once: r.array()?, sealed: r.bytes()?.to_vec() },
            63 => What::Offer { group: r.byte()? == 1, letters: text(r, 1000, false)? },
            64 => {
                let me = (text(r, NAME_MOST, false), r.bytes().filter(|p| p.len() <= PICTURE_MOST));
                match me {
                    (Some(name), Some(picture)) if r.is_empty() => What::Me { name, picture: picture.to_vec() },
                    // One that is broken or too large is let go, and not shown as a message.
                    _ => {
                        r.0 = &[];
                        What::Unknown(64)
                    }
                }
            }
            k => {
                r.0 = &[];
                What::Unknown(k)
            }
        })
    }
}

impl Record {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.id);
        [self.no, self.before, self.clock, self.at].iter().for_each(|n| w.num(*n));
        self.what.write(&mut w);
        w.0
    }

    /// Something that can't be read is still a message that came, so it is given as unknown if its front is whole.
    pub fn read(b: &[u8]) -> Option<Record> {
        let mut r = Reader(b);
        let (id, no, before, clock, at) = (r.array()?, r.num()?, r.num()?, r.num()?, r.num()?);
        let what = What::read(&mut r).filter(|_| r.is_empty()).unwrap_or(What::Unknown(0));
        Some(Record { id, no, before, clock, at, what })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A call has a number of its own, next to a file with words.
    #[test]
    fn a_call_is_kind_44() {
        let front = Record { id: [4; 16], no: 7, before: 6, clock: 5, at: 9, what: What::Unknown(44) }.write();
        for ring in [None, Some(Box::new([3; 80]))] {
            let what = What::Call { ring, video: true, ended: Ended::Talked, seconds: 61 };
            let r = Record { id: [4; 16], no: 7, before: 6, clock: 5, at: 9, what };
            assert!(r.write().starts_with(&front));
            assert_eq!(Record::read(&r.write()), Some(r));
        }
    }

    /// Without words a file is written like in the versions before, byte for byte, and what they wrote is read.
    #[test]
    fn a_file_without_words_is_what_it_was() {
        let id = [4; 16];
        let mut w = Writer::default();
        w.raw(&id);
        [7, 6, 5, 1_800_000_000].iter().for_each(|n| w.num(*n));
        w.byte(3);
        w.bytes(b"a.jpg");
        w.num(9);
        w.raw(&[1; 32]);
        w.num(1);
        w.raw(&[2; 32]);
        w.byte(1);
        w.num(40);
        w.num(30);
        w.bytes(b"small");
        put_maybe(&mut w, Some(&[8; 16]));
        w.num(3600);
        let picture = Some((40, 30, b"small".to_vec()));
        let file = File { name: "a.jpg".into(), size: 9, key: [1; 32], parts: vec![[2; 32]], picture, voice: None };
        let with = |text: &str, effect, voice| {
            let mut file = file.clone();
            if voice {
                (file.picture, file.voice) = (None, Some((1000, vec![1])));
            }
            let what = What::File { file, reply: Some([8; 16]), gone: 3600, text: text.into(), effect };
            Record { id, no: 7, before: 6, clock: 5, at: 1_800_000_000, what }
        };
        assert_eq!(with("", 0, false).write(), w.0);
        assert_eq!(Record::read(&w.0), Some(with("", 0, false)));
        for r in [with("Look at this", 0, false), with("", 2, false), with("both", 2, false), with("", 0, true)] {
            assert_eq!(Record::read(&r.write()), Some(r));
        }
        // Something spoken has no words, and nothing is longer than a message.
        let long = "x".repeat(TEXT_MOST);
        assert_eq!(Record::read(&with(&long, 0, false).write()), Some(with(&long, 0, false)));
        for r in [with("words", 0, true), with(&(long + "x"), 0, false)] {
            assert_eq!(Record::read(&r.write()).unwrap().what, What::Unknown(0));
        }
    }
}
