//! What is inside of a packet: one part after the other, and zeros up to the end. All of it may come from a hostile contact.

use suite_core::wire::{Reader, Writer};

/// The longest packet, so that it fits everywhere, also with IPv6 and inside of another connection.
pub const MOST: usize = 1200;
/// What fits into its body.
pub const BODY: usize = MOST - crate::keys::AROUND;
/// UDP and IP around it. It is counted, since the network counts it too.
pub const OUTSIDE: usize = 28;
/// How much of a picture fits into one packet, so that a repair of it fits as well.
pub const PIECE: usize = BODY - 11 - 2 - HEAD;
/// The most packets of one picture.
pub const PIECES: usize = 512;
const HEAD: usize = 14;
/// The most packets that one report tells about.
pub const TOLD: usize = 250;
/// How many it tells about beside a voice.
pub const TOLD_SHORT: usize = 4;

/// When the packets came that have the numbers up to `newest`.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Report {
    pub newest: u32,
    /// How long that one has been here, in steps of 128 microseconds.
    pub held: u16,
    /// When it came, in microseconds by the clock of the one who reports. It starts again at 0 after 71 minutes.
    pub at: u32,
    /// For the numbers before it, one after the other: how much earlier they came in steps of 128 microseconds, or None if they didn't.
    pub before: Vec<Option<i16>>,
}

pub const STEP: i64 = 128;

/// A part of a picture.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub picture: u32,
    pub index: u16,
    pub count: u16,
    pub key: bool,
    /// No other picture needs this one.
    pub spare: bool,
    /// How many pictures before this one is the one that it builds on.
    pub back: u8,
    /// When it was taken, in milliseconds of the voice.
    pub time: u32,
    pub codec: u8,
    pub bytes: Vec<u8>,
}

impl Piece {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer(Vec::with_capacity(HEAD + self.bytes.len()));
        w.raw(&self.picture.to_be_bytes());
        w.raw(&self.index.to_be_bytes());
        w.raw(&(self.count | u16::from(self.key) << 15 | u16::from(self.spare) << 14).to_be_bytes());
        w.byte(self.back);
        w.raw(&self.time.to_be_bytes());
        w.byte(self.codec);
        w.raw(&self.bytes);
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Piece> {
        let mut r = Reader(b);
        let (picture, index) = (u32::from_be_bytes(r.array()?), u16::from_be_bytes(r.array()?));
        let c = u16::from_be_bytes(r.array()?);
        let (back, time, codec) = (r.byte()?, u32::from_be_bytes(r.array()?), r.byte()?);
        let (count, key, spare) = (c & 0x3fff, c >> 15 == 1, c >> 14 & 1 == 1);
        if index >= count || usize::from(count) > PIECES || key != (back == 0) || r.is_empty() {
            return None;
        }
        Some(Piece { picture, index, count, key, spare, back, time, codec, bytes: r.0.to_vec() })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Part {
    /// Frames of the voice, the newest first and then those before it. Each has the same length.
    Voice {
        no: u32,
        frames: Vec<Vec<u8>>,
    },
    /// A packet of the picture, with its number in the row that is repaired.
    Piece {
        id: u32,
        bytes: Vec<u8>,
    },
    Repair {
        first: u32,
        count: u8,
        seed: u16,
        bytes: Vec<u8>,
    },
    Report(Report),
    /// Something that has to arrive, and in order.
    Note {
        no: u32,
        bytes: Vec<u8>,
    },
    /// All notes before this one are here.
    Noted(u32),
    /// Asks whether a way works, or answers that. The number is random.
    Test {
        id: [u8; 8],
        answer: bool,
    },
    /// Everything after this picture is lost here, so a whole one is needed.
    Whole(u32),
    /// A piece of a photo: its round, which of its chunks, and the bytes.
    Chunk {
        photo: u8,
        index: u16,
        bytes: Vec<u8>,
    },
}

impl Part {
    pub fn write(&self, w: &mut Writer) {
        match self {
            Part::Voice { no, frames } => {
                w.byte(1);
                w.raw(&no.to_be_bytes()[1..]);
                w.byte(frames.len() as u8);
                w.byte(frames.first().map_or(0, |f| f.len() as u8));
                frames.iter().for_each(|f| w.raw(f));
            }
            Part::Piece { id, bytes } => {
                w.byte(2);
                w.raw(&id.to_be_bytes());
                w.raw(&(bytes.len() as u16).to_be_bytes());
                w.raw(bytes);
            }
            Part::Repair { first, count, seed, bytes } => {
                w.byte(3);
                w.raw(&first.to_be_bytes());
                w.byte(*count);
                w.raw(&seed.to_be_bytes());
                w.raw(&(bytes.len() as u16).to_be_bytes());
                w.raw(bytes);
            }
            Part::Report(r) => {
                w.byte(4);
                w.raw(&r.newest.to_be_bytes());
                w.raw(&r.held.to_be_bytes());
                w.raw(&r.at.to_be_bytes());
                w.byte(r.before.len() as u8);
                r.before.iter().for_each(|b| w.raw(&b.unwrap_or(i16::MIN).to_be_bytes()));
            }
            Part::Note { no, bytes } => {
                w.byte(5);
                w.raw(&no.to_be_bytes());
                w.raw(&(bytes.len() as u16).to_be_bytes());
                w.raw(bytes);
            }
            Part::Noted(n) => {
                w.byte(6);
                w.raw(&n.to_be_bytes());
            }
            Part::Test { id, answer } => {
                w.byte(if *answer { 8 } else { 7 });
                w.raw(id);
            }
            Part::Whole(n) => {
                w.byte(9);
                w.raw(&n.to_be_bytes());
            }
            Part::Chunk { photo, index, bytes } => {
                w.byte(10);
                w.byte(*photo);
                w.raw(&index.to_be_bytes());
                w.raw(&(bytes.len() as u16).to_be_bytes());
                w.raw(bytes);
            }
        }
    }

    /// All parts of a body. A kind that a later version added ends it, and what was read before counts.
    pub fn all(body: &[u8]) -> Vec<Part> {
        let (mut r, mut out) = (Reader(body), vec![]);
        while let Some(p) = Part::read(&mut r) {
            out.push(p);
        }
        out
    }

    fn read(r: &mut Reader) -> Option<Part> {
        fn long<'a>(r: &mut Reader<'a>) -> Option<&'a [u8]> {
            let n = u16::from_be_bytes(r.array()?);
            r.raw(n.into())
        }
        let number = |r: &mut Reader| Some(u32::from_be_bytes(r.array()?));
        Some(match r.byte()? {
            1 => {
                let [a, b, c] = r.array()?;
                let (n, len) = (r.byte()?, r.byte()?);
                if n == 0 || n > 12 || len == 0 {
                    return None;
                }
                let frames = (0..n).map(|_| r.raw(len.into()).map(<[u8]>::to_vec)).collect::<Option<_>>()?;
                Part::Voice { no: u32::from_be_bytes([0, a, b, c]), frames }
            }
            2 => Part::Piece { id: number(r)?, bytes: long(r)?.to_vec() },
            3 => Part::Repair {
                first: number(r)?,
                count: r.byte()?,
                seed: u16::from_be_bytes(r.array()?),
                bytes: long(r)?.to_vec(),
            },
            4 => {
                let (newest, held, at) = (number(r)?, u16::from_be_bytes(r.array()?), number(r)?);
                let n = r.byte()?;
                let one = |r: &mut Reader| Some(i16::from_be_bytes(r.array()?));
                let before =
                    (0..n).map(|_| one(r).map(|b| Some(b).filter(|b| *b != i16::MIN))).collect::<Option<_>>()?;
                Part::Report(Report { newest, held, at, before })
            }
            5 => Part::Note { no: number(r)?, bytes: long(r)?.to_vec() },
            6 => Part::Noted(number(r)?),
            k @ (7 | 8) => Part::Test { id: r.array()?, answer: k == 8 },
            9 => Part::Whole(number(r)?),
            10 => {
                let (photo, index, bytes) = (r.byte()?, u16::from_be_bytes(r.array()?), long(r)?);
                if bytes.is_empty() || bytes.len() > crate::photo::CHUNK {
                    return None;
                }
                Part::Chunk { photo, index, bytes: bytes.to_vec() }
            }
            _ => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parts_come_back_as_they_were() {
        let all = vec![
            Part::Voice { no: 0x12_3456, frames: vec![vec![1; 80], vec![2; 80]] },
            Part::Report(Report { newest: 7, held: 3, at: u32::MAX, before: vec![None, Some(-5), Some(300)] }),
            Part::Piece { id: 9, bytes: vec![5; 300] },
            Part::Repair { first: 1, count: 40, seed: 77, bytes: vec![1, 2, 3] },
            Part::Note { no: 1, bytes: b"note".to_vec() },
            Part::Noted(8),
            Part::Test { id: [3; 8], answer: true },
            Part::Test { id: [4; 8], answer: false },
            Part::Whole(5),
            Part::Chunk { photo: 7, index: 2047, bytes: vec![8; 1024] },
        ];
        let mut w = Writer::default();
        all.iter().for_each(|p| p.write(&mut w));
        w.raw(&[0; 30]);
        assert_eq!(Part::all(&w.0), all);
        for len in 0..w.0.len() {
            assert!(Part::all(&w.0[..len]).len() <= all.len());
        }
        let p = Piece {
            picture: 3,
            index: 1,
            count: 2,
            key: true,
            spare: false,
            back: 0,
            time: 99,
            codec: 2,
            bytes: vec![1; PIECE],
        };
        assert_eq!(Piece::read(&p.write()).unwrap(), p);
        let bytes = [&[0, 0][..], &p.write()].concat();
        let mut w = Writer::default();
        Part::Repair { first: 1, count: 40, seed: 77, bytes }.write(&mut w);
        assert!(w.0.len() <= BODY, "{} of {BODY}", w.0.len());
    }
}
