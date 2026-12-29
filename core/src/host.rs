//! What a host does. It keeps blocks and pieces and gives them back. It has no way to delete a block. A piece goes
//! when somebody asks who can show that they may, and only after a while, so that somebody who steals a computer
//! can't destroy anything before its owner notices.

use crate::crypto::{sha256, Proof};
use crate::{Fail, Result};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Mutex;

pub type Name = [u8; 32];

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Put {
    Stored,
    /// Something else is already there, and it stays.
    Taken,
}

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

pub trait Host: Send + Sync {
    /// Seconds since 1970, by the host's clock.
    fn now(&self) -> Result<u64>;
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put>;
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
    fn have(&self, names: &[Name]) -> Result<Vec<Have>>;
    /// Lets pieces go, or says that they stay. Whoever stores one again says that as well.
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()>;
}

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
    pub blocks: BTreeMap<u32, Vec<u8>>,
}

/// A host in memory, for tests.
pub struct MemoryHost {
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
        Ok(now)
    }

    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        let mut lanes = self.lanes.lock().unwrap();
        let writer = sha256(&secret);
        let l = lanes.entry(lane).or_insert_with(|| MemoryLane { writer, blocks: BTreeMap::new() });
        if l.writer != writer {
            return Err(Fail::Host("not the writer of this lane".into()));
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
}
