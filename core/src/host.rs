//! What a host does. It keeps blocks and pieces and gives them back. A piece or a whole lane goes when somebody asks who can show that
//! they may, and only after a while, so that somebody who steals a computer can't destroy anything before its owner notices.

use crate::crypto::{sha256, Key, Proof};
use crate::{Fail, Result};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};

pub type Name = [u8; 32];

/// A file of a server, as its second copy is told of it.
#[derive(Debug, PartialEq, Eq, Clone)]
pub struct Filed {
    pub path: String,
    pub size: u64,
    /// When it was last changed, in nanoseconds since 1970.
    pub time: u64,
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Put {
    Stored,
    /// Something else is already there, and it stays.
    Taken,
    /// Only for a lane. Somebody else began it, so nothing from here is ever added to it.
    Others,
}

/// A lane has numbers below this one.
pub const NUMBERS: u32 = 1 << 24;

/// How long a piece stays after somebody asked for it to go.
pub const LEAVING: u64 = 30 * 86_400;
/// The same for one that was stored for a short time.
pub const LEAVING_SOON: u64 = 86_400;

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Have {
    No,
    Yes,
    /// It is there, and somebody has asked for it to go.
    Leaving,
    /// It is there, and nobody has said yet that it should stay.
    Soon,
}

/// The blocks of the first lanes that were asked for, in the same order.
#[derive(Default, Debug, PartialEq, Eq)]
pub struct Blocks {
    pub lanes: Vec<Vec<(u32, Vec<u8>)>>,
    /// It stopped early. The last lane given may go on, and those after it weren't looked at.
    pub more: bool,
}

/// How full a place is, in bytes. A limit is there only if somebody set one.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Room {
    /// Seconds since 1970 by the host's clock.
    pub time: u64,
    pub used: u64,
    /// In pieces that somebody let go, and that are still there for a while.
    pub leaving: u64,
    pub limit: Option<u64>,
    /// What still fits on the disk.
    pub free: Option<u64>,
    /// Whether somebody has said which key comes after the one in use. Only that one hears it, and not which it is.
    pub next: Option<bool>,
    pub plan: Option<Plan>,
    /// Until when pieces come slowly, because so much was downloaded in this month.
    pub slow: Option<u64>,
}

/// What somebody has bought from whoever runs the host.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Plan {
    /// The last second of it.
    pub until: u64,
    /// When the host takes nothing new any more, and about when it lets go of everything.
    pub writes: u64,
    pub gone: u64,
    /// These are the first days, and the payment isn't in a block yet.
    pub starting: bool,
}

/// Where the plans for a host are sold.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Shop {
    /// The address of the page.
    pub page: String,
    /// How much somebody with a plan can keep here.
    pub room: u64,
    /// How many plans this key has bought here so far. The secret for the next one is made from this number.
    pub bought: u32,
    /// All orders, the same for everybody, as `plan::List` reads them.
    pub list: Vec<u8>,
}

pub trait Host: Send + Sync {
    /// How another program finds this host, if it is one that others can reach. It is only passed on and never read here.
    fn way(&self) -> Option<String> {
        None
    }

    /// Which one it is. The notes of a computer say what it has read and written at one host, and at another one all of that is different.
    /// The one on the same computer has zeros, and one elsewhere a hash of the key that it proves itself with.
    fn which(&self) -> Name {
        [0; 32]
    }
    /// The same host, for the place of the key that this secret comes from. `at` says which host is meant, and it goes on being that one,
    /// also if this talks to another one later. None if this host has no places, and then it is the same for all keys.
    fn place(&self, at: &Name, _secret: &Key) -> Result<Option<Arc<dyn Host>>> {
        match *at == self.which() {
            true => Ok(None),
            false => Err(Fail::Elsewhere("isn't the one that was meant".into())),
        }
    }
    /// Whether somebody has said that this other host is gone for good. Then nothing is waited for that only it could give.
    fn is_gone(&self, _at: &Name) -> bool {
        false
    }
    /// How full the place is.
    fn how(&self) -> Result<Room> {
        Ok(Room { time: self.now()?, ..Default::default() })
    }
    /// Has a place opened for this key with a word that is good for one.
    fn let_in(&self, _word: &[u8; 16]) -> Result<Room> {
        self.how()
    }
    /// Where a plan can be bought, also for a key that has no place yet.
    fn plans(&self) -> Result<Shop> {
        Err(Fail::Host("doesn't sell anything".into()))
    }
    /// Uses the code of a plan for this key, and opens a place if there is none.
    fn redeem(&self, _code: &crate::plan::Code) -> Result<Room> {
        Err(Fail::Host("doesn't sell anything".into()))
    }
    /// Opens a group meeting, and gives the address where browsers find it. `room` is what the host knows it by, `word` the hash of what those
    /// show who lead it, and with `free` nobody has to wait until they are let in.
    fn meet(&self, _room: &[u8; 16], _word: &Key, _free: bool) -> Result<String> {
        Err(Fail::Host("doesn't hold meetings".into()))
    }
    /// For the second copy of a server: its files after `after`, and whether there are more.
    fn tree(&self, _secret: &Key, _after: &str) -> Result<(Vec<Filed>, bool)> {
        Err(Fail::Host("doesn't give out a copy".into()))
    }
    /// For the same: a part of one file from there on, and its size now. None if it isn't there.
    fn bytes(&self, _secret: &Key, _path: &str, _from: u64) -> Result<Option<(u64, Vec<u8>)>> {
        Err(Fail::Host("doesn't give out a copy".into()))
    }
    /// Says by its id which key comes after this one. Nobody can say another one later, so whoever steals this key can't take the place.
    fn next_key(&self, _id: &Name) -> Result<()> {
        Ok(())
    }
    /// Seconds since 1970, by the host's clock.
    fn now(&self) -> Result<u64>;
    /// The first block of a lane says who writes it and what lets it go, and the later ones have to say the same.
    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put>;
    /// For each lane, its blocks from a number on, in order. A long answer comes in parts.
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks>;
    /// Puts a block into a lane that everybody shares. It has a day and a sheet and no writer, so nobody can begin one with a secret
    /// that the others don't have, and the host keeps these apart from the lanes with a name. It only takes blocks for days that are
    /// near, and no number far beyond the last one, or a single block could close a sheet.
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put>;
    /// As `get_blocks`, for those.
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks>;
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put>;
    /// The same for a piece that probably isn't needed for long, as when a document is saved every few seconds. It goes
    /// sooner after somebody asked for that, but only as long as nobody has taken that back or stored it as usual. After
    /// that it is a piece like all others, and there is no way back. So a thief can't do this to one that is kept.
    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.put_piece(name, body)
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>>;
    /// The same, but never from a copy on this computer. It is for finding out what the host itself has.
    fn get_from_afar(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.get_piece(name)
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>>;
    /// For each piece a hash of these 32 bytes and of everything that is stored under that name, or nothing if it isn't there whole or is on its
    /// way out. Whoever knows what belongs there can tell from this that the host really has it, and nobody has to send it.
    fn shows(&self, _salt: &[u8; 32], _names: &[Name]) -> Result<Vec<Option<[u8; 32]>>> {
        Err(Fail::Host("can't show what it has".into()))
    }
    /// Removes the copies on this computer of those pieces that the host elsewhere has just shown to have. Gives how many bytes that was, and
    /// how many copies had to stay.
    fn only_there(&self, _salt: &[u8; 32], _names: &[Name]) -> Result<(u64, u64)> {
        Err(Fail::Host("has no copies of another host's pieces".into()))
    }
    /// Lets pieces go, or says that they stay. Whoever stores one again says that as well.
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()>;
    /// The same for lanes, with the secret of each that `By::goes` was made from. For each it says whether that was the right one. Asking
    /// again doesn't begin the time anew.
    fn leave_lanes(&self, _lanes: &[(Name, [u8; 32])], _go: bool) -> Result<Vec<bool>> {
        Err(Fail::Host("doesn't delete lanes".into()))
    }
    fn how_lanes(&self, _names: &[Name]) -> Result<Vec<LaneIs>> {
        Err(Fail::Host("doesn't delete lanes".into()))
    }
}

/// Whoever adds to a lane shows `secret`, and the host keeps its hash. `goes` is the hash of another secret, and whoever shows that one
/// can have the lane deleted. It was never in the words of a key, so a thief who has the key but not this computer can't do it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct By {
    pub secret: [u8; 32],
    pub goes: [u8; 32],
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum LaneIs {
    /// Nobody has written there.
    No,
    There,
    /// It is there until 30 days after this time.
    Leaving(u64),
    /// It was there and was deleted. Nobody can begin it again.
    Gone,
}

/// Why a block with a number that is too high isn't taken. Programs wouldn't believe an answer that has one.
pub const NO_NUMBER: &str = "a lane has no number as high as that";
/// Why nothing can be added to a lane that was deleted.
pub const DELETED: &str = "this lane was deleted";

/// The day since 1970 and the sheet of it.
pub type Sheet = (u64, u8);
/// How many sheets a common lane has for a day.
pub const SHEETS: u8 = 64;
/// How far beyond the last number a block may be put. A host that was put back to an hour ago has fewer blocks than the programs have
/// read, and they still have to be able to go on.
pub const GAP: u32 = 4096;

/// Why a block isn't taken into this sheet, if there is a reason. `next` is the number after the last one.
pub fn common_refuses(now: u64, (day, sheet): Sheet, number: u32, next: u32) -> Option<Fail> {
    let why = if sheet >= SHEETS {
        "has no such sheet"
    } else if (now / 86_400).abs_diff(day) > 1 {
        "takes blocks for yesterday, today and tomorrow only"
    } else if number >= next.saturating_add(GAP) {
        "takes no number that is so far ahead"
    } else {
        return None;
    };
    Some(Fail::Host(why.into()))
}

#[derive(Default)]
pub struct MemoryLane {
    pub writer: [u8; 32],
    pub goes: [u8; 32],
    /// When somebody let it go.
    pub leaving: Option<u64>,
    /// It has no blocks any more and never gets any.
    pub gone: bool,
    pub blocks: BTreeMap<u32, Vec<u8>>,
}

/// A host in memory, for tests.
pub struct MemoryHost {
    pub which: Name,
    /// The most blocks in one answer.
    pub limit: usize,
    pub time: Mutex<u64>,
    pub lanes: Mutex<HashMap<Name, MemoryLane>>,
    pub common: Mutex<BTreeMap<Sheet, BTreeMap<u32, Vec<u8>>>>,
    pub pieces: Mutex<HashMap<Name, Vec<u8>>>,
    /// The ones that go, and since when.
    pub leaving: Mutex<HashMap<Name, u64>>,
    /// The ones that nobody has said should stay.
    pub soon: Mutex<HashSet<Name>>,
}

impl Default for MemoryHost {
    fn default() -> Self {
        MemoryHost {
            which: [0; 32],
            limit: 4096,
            time: Mutex::default(),
            lanes: Mutex::default(),
            common: Mutex::default(),
            pieces: Mutex::default(),
            leaving: Mutex::default(),
            soon: Mutex::default(),
        }
    }
}

fn put_in(blocks: &mut BTreeMap<u32, Vec<u8>>, number: u32, block: &[u8]) -> Put {
    match blocks.get(&number) {
        Some(b) if b != block => Put::Taken,
        Some(_) => Put::Stored,
        None => {
            blocks.insert(number, block.to_vec());
            Put::Stored
        }
    }
}

fn some_of<'a>(lanes: impl Iterator<Item = (Option<&'a BTreeMap<u32, Vec<u8>>>, u32)>, mut room: usize) -> Blocks {
    let mut out = Blocks::default();
    for (lane, from) in lanes {
        let mut blocks = vec![];
        for (n, b) in lane.iter().flat_map(|l| l.range(from..)) {
            if room == 0 {
                out.more = true;
                break;
            }
            room -= 1;
            blocks.push((*n, b.clone()));
        }
        out.lanes.push(blocks);
        if out.more {
            break;
        }
    }
    out
}

impl Host for MemoryHost {
    fn which(&self) -> Name {
        self.which
    }

    fn now(&self) -> Result<u64> {
        let now = *self.time.lock().unwrap();
        self.leaving.lock().unwrap().retain(|name, since| {
            let mut soon = self.soon.lock().unwrap();
            let stays = now < *since + if soon.contains(name) { LEAVING_SOON } else { LEAVING };
            if !stays {
                self.pieces.lock().unwrap().remove(name);
                soon.remove(name);
            }
            stays
        });
        for l in self.lanes.lock().unwrap().values_mut() {
            if l.leaving.is_some_and(|since| now >= since + LEAVING) {
                *l = MemoryLane { gone: true, ..Default::default() };
            }
        }
        Ok(now)
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.now()?;
        if number >= NUMBERS {
            return Err(Fail::Host(NO_NUMBER.into()));
        }
        let mut lanes = self.lanes.lock().unwrap();
        let (writer, goes) = (sha256(&by.secret), by.goes);
        let l = lanes.entry(lane).or_insert_with(|| MemoryLane { writer, goes, ..Default::default() });
        if l.gone {
            return Err(Fail::Host(DELETED.into()));
        }
        if (l.writer, l.goes) != (writer, goes) {
            return Ok(Put::Others);
        }
        Ok(put_in(&mut l.blocks, number, block))
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        let (now, mut all) = (self.now()?, self.common.lock().unwrap());
        let next = all.get(&sheet).and_then(|l| l.last_key_value()).map_or(0, |(n, _)| n.saturating_add(1));
        match common_refuses(now, sheet, number, next) {
            Some(why) => Err(why),
            None => Ok(put_in(all.entry(sheet).or_default(), number, block)),
        }
    }

    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        let all = self.common.lock().unwrap();
        Ok(some_of(sheets.iter().map(|(s, from)| (all.get(s), *from)), self.limit))
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        let all = self.lanes.lock().unwrap();
        Ok(some_of(lanes.iter().map(|(name, from)| (all.get(name).map(|l| &l.blocks), *from)), self.limit))
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        let mut p = self.pieces.lock().unwrap();
        match p.get(&name) {
            Some(b) if b == body => {
                self.leaving.lock().unwrap().remove(&name);
                self.soon.lock().unwrap().remove(&name);
                Ok(Put::Stored)
            }
            Some(_) => Ok(Put::Taken),
            None => {
                p.insert(name, body.to_vec());
                Ok(Put::Stored)
            }
        }
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        // Storing it again because no answer came doesn't make it one that stays.
        let brief = !self.pieces.lock().unwrap().contains_key(&name) || self.soon.lock().unwrap().contains(&name);
        let put = self.put_piece(name, body)?;
        if brief {
            self.soon.lock().unwrap().insert(name);
        }
        Ok(put)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        Ok(self.pieces.lock().unwrap().get(&name).cloned())
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        let (leaving, p) = (self.leaving.lock().unwrap(), self.pieces.lock().unwrap());
        let soon = self.soon.lock().unwrap();
        let how = |n| match (p.contains_key(n), leaving.contains_key(n)) {
            (false, _) => Have::No,
            (true, true) => Have::Leaving,
            (true, false) if soon.contains(n) => Have::Soon,
            (true, false) => Have::Yes,
        };
        Ok(names.iter().map(how).collect())
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        let (now, mut leaving, p) =
            (*self.time.lock().unwrap(), self.leaving.lock().unwrap(), self.pieces.lock().unwrap());
        for name in pieces.iter().map(Proof::name).filter(|n| p.contains_key(n)) {
            if go {
                leaving.entry(name).or_insert(now);
            } else {
                leaving.remove(&name);
                self.soon.lock().unwrap().remove(&name);
            }
        }
        Ok(())
    }

    fn leave_lanes(&self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
        let (now, mut all) = (self.now()?, self.lanes.lock().unwrap());
        let mut one = |(name, secret): &(Name, [u8; 32])| match all.get_mut(name) {
            Some(l) if !l.gone && l.goes == sha256(secret) => {
                l.leaving = go.then(|| l.leaving.unwrap_or(now));
                true
            }
            _ => false,
        };
        Ok(lanes.iter().map(&mut one).collect())
    }

    fn how_lanes(&self, names: &[Name]) -> Result<Vec<LaneIs>> {
        self.now()?;
        let all = self.lanes.lock().unwrap();
        let how = |n| match all.get(n) {
            None => LaneIs::No,
            Some(l) if l.gone => LaneIs::Gone,
            Some(l) => l.leaving.map_or(LaneIs::There, LaneIs::Leaving),
        };
        Ok(names.iter().map(how).collect())
    }
}

/// In the place of a host that this program knows no way to.
pub struct Gone;

fn gone<T>() -> Result<T> {
    Err(Fail::Elsewhere("had these files, and there is no way to it from here any more".into()))
}

impl Host for Gone {
    fn now(&self) -> Result<u64> {
        gone()
    }
    fn put_block(&self, _: Name, _: By, _: u32, _: &[u8]) -> Result<Put> {
        gone()
    }
    fn get_blocks(&self, _: &[(Name, u32)]) -> Result<Blocks> {
        gone()
    }
    fn put_common(&self, _: Sheet, _: u32, _: &[u8]) -> Result<Put> {
        gone()
    }
    fn get_common(&self, _: &[(Sheet, u32)]) -> Result<Blocks> {
        gone()
    }
    fn put_piece(&self, _: Name, _: &[u8]) -> Result<Put> {
        gone()
    }
    fn get_piece(&self, _: Name) -> Result<Option<Vec<u8>>> {
        gone()
    }
    fn have(&self, _: &[Name]) -> Result<Vec<Have>> {
        gone()
    }
    fn leave(&self, _: &[Proof], _: bool) -> Result<()> {
        gone()
    }
}
