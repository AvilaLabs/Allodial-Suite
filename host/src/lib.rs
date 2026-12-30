//! A host that keeps everything on a disk, and the few words it is spoken to with over HTTP.

#[cfg(unix)]
pub mod calls;
#[cfg(unix)]
pub mod client;
#[cfg(unix)]
pub mod disk;
#[cfg(unix)]
pub mod guard;
#[cfg(unix)]
pub mod server;

use suite_core::crypto::Proof;
use suite_core::host::{Blocks, By, Have, Host, LaneIs, Name, Put, Sheet};
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

/// The largest request that is read. A piece is the largest thing there is.
pub const LARGEST: usize = suite_core::crypto::PIECE_LARGE + 64 * 1024;

/// The first byte of a block for the common lane. 8 to 11 are for calls (calls.rs).
pub(crate) const PUT_COMMON: u8 = 12;

pub enum Ask {
    Now,
    PutBlock {
        lane: Name,
        by: By,
        number: u32,
        block: Vec<u8>,
    },
    GetBlocks(Vec<(Name, u32)>),
    PutCommon {
        sheet: Sheet,
        number: u32,
        block: Vec<u8>,
    },
    GetCommon(Vec<(Sheet, u32)>),
    /// `soon` says that it probably isn't needed for long.
    PutPiece {
        name: Name,
        body: Vec<u8>,
        soon: bool,
    },
    GetPiece(Name),
    Have(Vec<Name>),
    Leave(Vec<Proof>, bool),
    LeaveLanes(Vec<(Name, [u8; 32])>, bool),
    HowLanes(Vec<Name>),
}

impl Ask {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Ask::Now => w.byte(0),
            Ask::PutBlock { lane, by, number, block } => {
                w.byte(1);
                w.raw(lane);
                w.raw(&by.secret);
                w.raw(&by.goes);
                w.raw(&number.to_be_bytes());
                w.raw(block);
            }
            Ask::GetBlocks(lanes) => {
                w.byte(2);
                for (name, from) in lanes {
                    w.raw(name);
                    w.raw(&from.to_be_bytes());
                }
            }
            Ask::PutCommon { sheet, number, block } => {
                w.byte(PUT_COMMON);
                w.raw(&sheet.0.to_be_bytes());
                w.byte(sheet.1);
                w.raw(&number.to_be_bytes());
                w.raw(block);
            }
            Ask::GetCommon(sheets) => {
                w.byte(13);
                for ((day, sheet), from) in sheets {
                    w.raw(&day.to_be_bytes());
                    w.byte(*sheet);
                    w.raw(&from.to_be_bytes());
                }
            }
            Ask::PutPiece { name, body, soon } => {
                w.byte(if *soon { 7 } else { 3 });
                w.raw(name);
                w.raw(body);
            }
            Ask::GetPiece(name) => {
                w.byte(4);
                w.raw(name);
            }
            Ask::Have(names) => {
                w.byte(5);
                names.iter().for_each(|n| w.raw(n));
            }
            Ask::Leave(pieces, go) => {
                w.byte(6);
                w.byte((*go).into());
                pieces.iter().for_each(|p| w.raw(&[p.secret, p.inner].concat()));
            }
            Ask::LeaveLanes(lanes, go) => {
                w.byte(14);
                w.byte((*go).into());
                lanes.iter().for_each(|(name, secret)| w.raw(&[*name, *secret].concat()));
            }
            Ask::HowLanes(names) => {
                w.byte(15);
                names.iter().for_each(|n| w.raw(n));
            }
        }
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Ask> {
        let mut r = Reader(b);
        Some(match r.byte()? {
            0 if r.is_empty() => Ask::Now,
            1 => Ask::PutBlock {
                lane: r.array()?,
                by: By { secret: r.array()?, goes: r.array()? },
                number: u32::from_be_bytes(r.array()?),
                block: Some(r.0.to_vec()).filter(|b| b.len() == suite_core::crypto::BLOCK)?,
            },
            2 => {
                let mut lanes = Vec::new();
                while !r.is_empty() {
                    lanes.push((r.array()?, u32::from_be_bytes(r.array()?)));
                }
                Ask::GetBlocks(lanes)
            }
            PUT_COMMON => Ask::PutCommon {
                sheet: (u64::from_be_bytes(r.array()?), r.byte()?),
                number: u32::from_be_bytes(r.array()?),
                block: Some(r.0.to_vec()).filter(|b| b.len() == suite_core::crypto::BLOCK)?,
            },
            13 => {
                let mut sheets = Vec::new();
                while !r.is_empty() {
                    sheets.push(((u64::from_be_bytes(r.array()?), r.byte()?), u32::from_be_bytes(r.array()?)));
                }
                Ask::GetCommon(sheets)
            }
            n @ (3 | 7) => Ask::PutPiece {
                name: r.array()?,
                body: Some(r.0.to_vec()).filter(|b| b.len() <= suite_core::crypto::PIECE_LARGE)?,
                soon: n == 7,
            },
            4 => Ask::GetPiece(r.0.try_into().ok()?),
            5 => {
                let mut names = Vec::new();
                while !r.is_empty() {
                    names.push(r.array()?);
                }
                Ask::Have(names)
            }
            6 => {
                let (go, mut pieces) = (r.byte()? == 1, Vec::new());
                while !r.is_empty() {
                    pieces.push(Proof { secret: r.array()?, inner: r.array()? });
                }
                Ask::Leave(pieces, go)
            }
            14 => {
                let (go, mut lanes) = (r.byte()? == 1, Vec::new());
                while !r.is_empty() {
                    lanes.push((r.array()?, r.array()?));
                }
                Ask::LeaveLanes(lanes, go)
            }
            15 => {
                let mut names = Vec::new();
                while !r.is_empty() {
                    names.push(r.array()?);
                }
                Ask::HowLanes(names)
            }
            _ => return None,
        })
    }
}

pub fn write_put(p: Put) -> Vec<u8> {
    vec![match p {
        Put::Taken => 0,
        Put::Stored => 1,
        Put::Others => 2,
    }]
}

pub fn read_put(b: &[u8]) -> Option<Put> {
    match b {
        [1] => Some(Put::Stored),
        [0] => Some(Put::Taken),
        [2] => Some(Put::Others),
        _ => None,
    }
}

pub fn write_blocks(b: &Blocks) -> Vec<u8> {
    let mut w = Writer::default();
    w.byte(b.more.into());
    for lane in &b.lanes {
        w.num(lane.len() as u64);
        for (number, block) in lane {
            w.raw(&number.to_be_bytes());
            w.raw(block);
        }
    }
    w.0
}

pub fn write_how(all: &[LaneIs]) -> Vec<u8> {
    let mut w = Writer::default();
    for l in all {
        match l {
            LaneIs::No => w.byte(0),
            LaneIs::There => w.byte(1),
            LaneIs::Leaving(since) => {
                w.byte(2);
                w.raw(&since.to_be_bytes());
            }
            LaneIs::Gone => w.byte(3),
        }
    }
    w.0
}

pub fn read_how(b: &[u8], many: usize) -> Option<Vec<LaneIs>> {
    let mut r = Reader(b);
    let mut one = || {
        Some(match r.byte()? {
            0 => LaneIs::No,
            1 => LaneIs::There,
            2 => LaneIs::Leaving(u64::from_be_bytes(r.array()?)),
            3 => LaneIs::Gone,
            _ => return None,
        })
    };
    let all = (0..many).map(|_| one()).collect::<Option<Vec<_>>>()?;
    r.is_empty().then_some(all)
}

/// No program asks for more lanes than this in one request.
const LANES_MOST: usize = 4096;

pub fn read_blocks(b: &[u8]) -> Option<Blocks> {
    let mut r = Reader(b);
    let more = r.byte()? == 1;
    let mut lanes = Vec::new();
    while !r.is_empty() {
        // Nobody asks for this many at once. Without an end, a few bytes for each would fill the memory.
        if lanes.len() == LANES_MOST {
            return None;
        }
        let mut lane = Vec::new();
        for _ in 0..r.num()? {
            lane.push((u32::from_be_bytes(r.array()?), r.raw(suite_core::crypto::BLOCK)?.to_vec()));
        }
        lanes.push(lane);
    }
    Some(Blocks { lanes, more })
}

/// Something that takes a request to a host and brings back the answer.
pub trait Carry: Send + Sync {
    fn carry(&self, request: &[u8]) -> Result<Vec<u8>>;
}

/// A host at the other end of a connection.
pub struct Far<C>(pub C);

fn sense<T>(t: Option<T>) -> Result<T> {
    t.ok_or_else(|| Fail::Host("gave an answer that makes no sense".into()))
}

/// What a host says to a request that came after its time.
pub const UNKNOWN: &str = "not a request this host knows";

/// Says that in words that help.
fn older(e: Fail) -> Fail {
    match e {
        Fail::Host(m) if m == UNKNOWN => {
            Fail::Host("this server is older than the app. Update the server to use messages".into())
        }
        e => e,
    }
}

/// What a host says when it won't do something, fit to be shown.
pub fn refusal(answer: &[u8]) -> Fail {
    let text = String::from_utf8_lossy(&answer[..answer.len().min(200)]).into_owned();
    Fail::Host(text.chars().filter(|c| !c.is_control()).collect())
}

pub fn read_piece(mut b: Vec<u8>) -> Option<Option<Vec<u8>>> {
    match b.first() {
        Some(0) => Some(None),
        Some(1) => Some(Some(b.split_off(1))),
        _ => None,
    }
}

impl<C: Carry> Far<C> {
    fn ask(&self, a: &Ask) -> Result<Vec<u8>> {
        self.0.carry(&a.write())
    }
}

impl<C: Carry> Host for Far<C> {
    fn now(&self) -> Result<u64> {
        sense(self.ask(&Ask::Now)?.try_into().ok()).map(u64::from_be_bytes)
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        sense(read_put(&self.ask(&Ask::PutBlock { lane, by, number, block: block.to_vec() })?))
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        sense(read_blocks(&self.ask(&Ask::GetBlocks(lanes.to_vec()))?))
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        let b = self.ask(&Ask::PutCommon { sheet, number, block: block.to_vec() }).map_err(older)?;
        sense(read_put(&b))
    }

    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        sense(read_blocks(&self.ask(&Ask::GetCommon(sheets.to_vec())).map_err(older)?))
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        sense(read_put(&self.ask(&Ask::PutPiece { name, body: body.to_vec(), soon: false })?))
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        sense(read_put(&self.ask(&Ask::PutPiece { name, body: body.to_vec(), soon: true })?))
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        sense(read_piece(self.ask(&Ask::GetPiece(name))?))
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        let b = self.ask(&Ask::Have(names.to_vec()))?;
        let how = |x: &u8| match x {
            0 => Some(Have::No),
            1 => Some(Have::Yes),
            2 => Some(Have::Leaving),
            3 => Some(Have::Soon),
            _ => None,
        };
        sense(b.iter().map(how).collect::<Option<Vec<_>>>().filter(|h| h.len() == names.len()))
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        sense(self.ask(&Ask::Leave(pieces.to_vec(), go))?.is_empty().then_some(()))
    }

    fn leave_lanes(&self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
        let b = self.ask(&Ask::LeaveLanes(lanes.to_vec(), go))?;
        sense((b.len() == lanes.len() && b.iter().all(|b| *b < 2)).then(|| b.iter().map(|b| *b == 1).collect()))
    }

    fn how_lanes(&self, names: &[Name]) -> Result<Vec<LaneIs>> {
        sense(read_how(&self.ask(&Ask::HowLanes(names.to_vec()))?, names.len()))
    }
}
