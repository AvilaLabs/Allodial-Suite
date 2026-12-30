//! A host that keeps everything on a disk, and the few words it is spoken to with over HTTP.

#[cfg(unix)]
pub mod calls;
#[cfg(unix)]
pub mod client;
#[cfg(unix)]
pub mod copy;
#[cfg(unix)]
pub mod disk;
#[cfg(unix)]
pub mod guard;
#[cfg(unix)]
pub mod meet;
#[cfg(unix)]
pub mod near;
#[cfg(unix)]
pub mod places;
#[cfg(unix)]
pub mod server;
#[cfg(unix)]
pub mod till;
#[cfg(unix)]
pub mod ws;

use std::sync::Arc;
use suite_core::crypto::Key;
use suite_core::crypto::Proof;
use suite_core::host::{Blocks, By, Filed, Have, Host, LaneIs, Name, Put, Room, Sheet, Shop};
use suite_core::plan::Code;
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

/// The largest request that is read. A piece is the largest thing there is.
pub const LARGEST: usize = suite_core::crypto::PIECE_LARGE + 64 * 1024;

/// The first byte of a block for the common lane. 8 to 11 are for calls (calls.rs).
pub(crate) const PUT_COMMON: u8 = 12;

/// Goes before another request, with the host it is meant for and the secret of the place it is about.
pub(crate) const WITHIN: u8 = 16;
/// How much of a request that is.
#[cfg(unix)]
const WITHIN_HEAD: usize = 65;

pub fn within(at: &Name, secret: &Key, request: &[u8]) -> Vec<u8> {
    [&[WITHIN], &at[..], secret, request].concat()
}

/// Whether a request brings or gets a piece, which can take a while.
#[cfg(unix)]
pub(crate) fn is_piece(request: &[u8]) -> bool {
    matches!(request.first(), Some(3 | 4 | 7))
}

/// Takes it apart again.
#[cfg(unix)]
pub(crate) fn from_within(body: &[u8]) -> Option<(Name, Key, &[u8])> {
    let (head, request) = body.split_at_checked(WITHIN_HEAD)?;
    let (at, secret) = head.strip_prefix(&[WITHIN])?.split_at(32);
    match request.first() {
        Some(&WITHIN) => None,
        _ => Some((at.try_into().ok()?, secret.try_into().ok()?, request)),
    }
}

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
    /// These three are about the place itself: how full it is, to have one opened with a word, and which key comes next.
    How,
    LetIn([u8; 16]),
    NextKey(Name),
    /// And these two are for a host that people pay for.
    Plans,
    Redeem(Code),
    /// For removing the copies on this computer. The second one is only for the program there, which asks the first one of the server.
    Shows([u8; 32], Vec<Name>),
    OnlyThere([u8; 32], Vec<Name>),
    /// For the second copy of a server, which shows a secret of its own and only reads.
    Tree {
        secret: Key,
        after: String,
    },
    Bytes {
        secret: Key,
        path: String,
        from: u64,
    },
    /// See `Host::meet`.
    Meet {
        room: [u8; 16],
        word: Key,
        free: bool,
    },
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
            Ask::How => w.byte(17),
            Ask::LetIn(word) => {
                w.byte(18);
                w.raw(word);
            }
            Ask::NextKey(id) => {
                w.byte(19);
                w.raw(id);
            }
            Ask::Plans => w.byte(22),
            Ask::Redeem(code) => {
                w.byte(23);
                w.raw(code);
            }
            Ask::Meet { room, word, free } => {
                w.byte(26);
                w.raw(room);
                w.raw(word);
                w.byte(*free as u8);
            }
            Ask::Shows(salt, names) | Ask::OnlyThere(salt, names) => {
                w.byte(if matches!(self, Ask::Shows(..)) { 20 } else { 21 });
                w.raw(salt);
                names.iter().for_each(|n| w.raw(n));
            }
            Ask::Tree { secret, after } => {
                w.byte(24);
                w.raw(secret);
                w.raw(after.as_bytes());
            }
            Ask::Bytes { secret, path, from } => {
                w.byte(25);
                w.raw(secret);
                w.raw(&from.to_be_bytes());
                w.raw(path.as_bytes());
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
            17 if r.is_empty() => Ask::How,
            18 => Ask::LetIn(r.0.try_into().ok()?),
            19 => Ask::NextKey(r.0.try_into().ok()?),
            22 if r.is_empty() => Ask::Plans,
            23 => Ask::Redeem(r.0.try_into().ok()?),
            n @ (20 | 21) => {
                let (salt, mut names) = (r.array()?, Vec::new());
                while !r.is_empty() {
                    names.push(r.array()?);
                }
                // Each of them is read from the disk for this.
                if names.len() > SHOWN {
                    return None;
                }
                if n == 20 {
                    Ask::Shows(salt, names)
                } else {
                    Ask::OnlyThere(salt, names)
                }
            }
            26 => {
                let (room, word) = (r.array()?, r.array()?);
                let free = match r.0 {
                    [0] => false,
                    [1] => true,
                    _ => return None,
                };
                Ask::Meet { room, word, free }
            }
            24 => Ask::Tree { secret: r.array()?, after: read_path(r.0)? },
            25 => Ask::Bytes { secret: r.array()?, from: u64::from_be_bytes(r.array()?), path: read_path(r.0)? },
            _ => return None,
        })
    }
}

#[cfg(unix)]
fn read_path(b: &[u8]) -> Option<String> {
    String::from_utf8(b.to_vec()).ok().filter(|p| p.len() <= copy::PATH_MOST)
}

#[cfg(not(unix))]
fn read_path(_: &[u8]) -> Option<String> {
    None
}

pub fn write_tree((files, more): &(Vec<Filed>, bool)) -> Vec<u8> {
    let mut w = Writer::default();
    w.byte((*more).into());
    for f in files {
        w.bytes(f.path.as_bytes());
        w.num(f.size);
        w.num(f.time);
    }
    w.0
}

#[cfg(unix)]
pub fn read_tree(b: &[u8]) -> Option<(Vec<Filed>, bool)> {
    let mut r = Reader(b);
    let more = r.byte()? == 1;
    let mut files = Vec::new();
    while !r.is_empty() {
        if files.len() == copy::FILES_MOST {
            return None;
        }
        let path = read_path(r.bytes()?)?;
        files.push(Filed { path, size: r.num()?, time: r.num()? });
    }
    Some((files, more))
}

pub fn write_part(p: Option<(u64, Vec<u8>)>) -> Vec<u8> {
    match p {
        Some((size, b)) => [&[1][..], &size.to_be_bytes(), &b].concat(),
        None => vec![0],
    }
}

#[cfg(unix)]
pub fn read_part(b: &[u8]) -> Option<Option<(u64, Vec<u8>)>> {
    match b.split_first()? {
        (0, []) => Some(None),
        (1, rest) => {
            let (size, data) = rest.split_at_checked(8)?;
            (data.len() <= copy::PART)
                .then(|| Some((u64::from_be_bytes(size.try_into().expect("eight")), data.to_vec())))
        }
        _ => None,
    }
}

/// How many pieces a host shows at a time.
pub const SHOWN: usize = 16;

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

/// Each number has its kind before it, so a program skips those it doesn't know.
pub fn write_room(r: &Room) -> Vec<u8> {
    let mut w = Writer::default();
    for (kind, n) in [
        (0, Some(r.time)),
        (1, Some(r.used)),
        (2, Some(r.leaving)),
        (3, r.limit),
        (4, r.free),
        (5, r.next.map(u64::from)),
        (6, r.plan.map(|p| p.until)),
        (7, r.plan.map(|p| p.writes)),
        (8, r.plan.map(|p| p.gone)),
        (9, r.plan.map(|p| p.starting.into())),
        (10, r.slow),
    ] {
        if let Some(n) = n {
            w.byte(kind);
            w.raw(&n.to_be_bytes());
        }
    }
    w.0
}

pub fn read_room(b: &[u8]) -> Option<Room> {
    let (mut r, mut room) = (Reader(b), Room::default());
    while !r.is_empty() {
        let (kind, n) = (r.byte()?, u64::from_be_bytes(r.array()?));
        match kind {
            0 => room.time = n,
            1 => room.used = n,
            2 => room.leaving = n,
            3 => room.limit = Some(n),
            4 => room.free = Some(n),
            5 => room.next = Some(n == 1),
            6 => room.plan.get_or_insert_default().until = n,
            7 => room.plan.get_or_insert_default().writes = n,
            8 => room.plan.get_or_insert_default().gone = n,
            9 => room.plan.get_or_insert_default().starting = n == 1,
            10 => room.slow = Some(n),
            _ => {}
        }
    }
    Some(room)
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

    /// See `Host::which`.
    fn which(&self) -> Name {
        [0; 32]
    }

    /// See `Host::way`.
    fn way(&self) -> Option<String> {
        None
    }

    /// See `Host::is_gone`.
    fn is_gone(&self, _at: &Name) -> bool {
        false
    }

    /// The same connection once more, if it can be used for the place of a key.
    fn again(&self) -> Option<Arc<dyn Carry>> {
        None
    }
}

impl Carry for Arc<dyn Carry> {
    fn carry(&self, request: &[u8]) -> Result<Vec<u8>> {
        (**self).carry(request)
    }

    fn which(&self) -> Name {
        (**self).which()
    }

    fn way(&self) -> Option<String> {
        (**self).way()
    }

    fn is_gone(&self, at: &Name) -> bool {
        (**self).is_gone(at)
    }

    fn again(&self) -> Option<Arc<dyn Carry>> {
        Some(self.clone())
    }
}

/// Puts before every request which place it is about.
struct Within {
    at: Name,
    secret: Key,
    carry: Arc<dyn Carry>,
}

impl Carry for Within {
    fn carry(&self, request: &[u8]) -> Result<Vec<u8>> {
        self.carry.carry(&within(&self.at, &self.secret, request))
    }

    fn which(&self) -> Name {
        self.at
    }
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
    refused(0, answer)
}

/// The same, with the status of HTTP or the number of a kind of failure.
pub fn refused(how: u16, answer: &[u8]) -> Fail {
    let text = String::from_utf8_lossy(&answer[..answer.len().min(200)]).into_owned();
    let text: String = text.chars().filter(|c| !c.is_control()).collect();
    Fail::of_kind(how, text.clone()).unwrap_or(Fail::Host(text))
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
    fn which(&self) -> Name {
        self.0.which()
    }

    fn way(&self) -> Option<String> {
        self.0.way()
    }

    fn is_gone(&self, at: &Name) -> bool {
        self.0.is_gone(at)
    }

    fn place(&self, at: &Name, secret: &Key) -> Result<Option<Arc<dyn Host>>> {
        // Whether it is the right one is for the other end to say, since that can be another one from one moment to the next.
        let one = |carry| Arc::new(Far(Within { at: *at, secret: *secret, carry })) as Arc<dyn Host>;
        Ok(self.0.again().map(one))
    }

    fn how(&self) -> Result<Room> {
        sense(read_room(&self.ask(&Ask::How)?))
    }

    fn let_in(&self, word: &[u8; 16]) -> Result<Room> {
        sense(read_room(&self.ask(&Ask::LetIn(*word))?))
    }

    fn plans(&self) -> Result<Shop> {
        let b = self.ask(&Ask::Plans)?;
        let mut r = Reader(&b);
        let page = r.bytes().and_then(|p| String::from_utf8(p.to_vec()).ok());
        let numbers = r.num().zip(r.num().and_then(|n| n.try_into().ok()));
        sense(page.zip(numbers).map(|(page, (room, bought))| Shop { page, room, bought, list: r.0.to_vec() }))
    }

    fn meet(&self, room: &[u8; 16], word: &Key, free: bool) -> Result<String> {
        sense(String::from_utf8(self.ask(&Ask::Meet { room: *room, word: *word, free })?).ok())
    }

    fn redeem(&self, code: &Code) -> Result<Room> {
        sense(read_room(&self.ask(&Ask::Redeem(*code))?))
    }

    #[cfg(unix)]
    fn tree(&self, secret: &Key, after: &str) -> Result<(Vec<Filed>, bool)> {
        sense(read_tree(&self.ask(&Ask::Tree { secret: *secret, after: after.into() })?))
    }

    #[cfg(unix)]
    fn bytes(&self, secret: &Key, path: &str, from: u64) -> Result<Option<(u64, Vec<u8>)>> {
        sense(read_part(&self.ask(&Ask::Bytes { secret: *secret, path: path.into(), from })?))
    }

    fn next_key(&self, id: &Name) -> Result<()> {
        sense(self.ask(&Ask::NextKey(*id))?.is_empty().then_some(()))
    }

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

    fn shows(&self, salt: &[u8; 32], names: &[Name]) -> Result<Vec<Option<[u8; 32]>>> {
        let b = self.ask(&Ask::Shows(*salt, names.to_vec()))?;
        let mut r = Reader(&b);
        let mut one = || Some(if r.byte()? == 1 { Some(r.array()?) } else { None });
        let all = (0..names.len()).map(|_| one()).collect::<Option<Vec<_>>>();
        sense(all.filter(|_| r.is_empty()))
    }

    fn only_there(&self, salt: &[u8; 32], names: &[Name]) -> Result<(u64, u64)> {
        let b = self.ask(&Ask::OnlyThere(*salt, names.to_vec()))?;
        let mut r = Reader(&b);
        sense(r.array().zip(r.array()).map(|(n, m)| (u64::from_be_bytes(n), u64::from_be_bytes(m))))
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
