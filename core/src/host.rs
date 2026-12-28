//! What a host does. It keeps blocks and pieces and gives them back. It has no way to delete a block. A piece goes
//! when somebody asks who can show that they may, and only after a while, so that somebody who steals a computer
//! can't destroy anything before its owner notices.

use crate::crypto::{sha256, Proof};
use crate::{Fail, Result};
use std::collections::{BTreeMap, HashMap};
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

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Have {
    No,
    Yes,
    /// It is there, and somebody has asked for it to go.
    Leaving,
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
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put>;
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>>;
    fn have(&self, names: &[Name]) -> Result<Vec<Have>>;
    /// Lets pieces go, or takes that back. Whoever stores one again takes it back as well.
    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()>;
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
    pub pieces: Mutex<HashMap<Name, Vec<u8>>>,
    /// The ones that go, and since when.
    pub leaving: Mutex<HashMap<Name, u64>>,
}

impl Default for MemoryHost {
    fn default() -> Self {
        MemoryHost {
            limit: 4096,
            time: Mutex::default(),
            lanes: Mutex::default(),
            pieces: Mutex::default(),
            leaving: Mutex::default(),
        }
    }
}

impl Host for MemoryHost {
    fn now(&self) -> Result<u64> {
        let now = *self.time.lock().unwrap();
        self.leaving.lock().unwrap().retain(|name, since| {
            let stays = now < *since + LEAVING;
            if !stays {
                self.pieces.lock().unwrap().remove(name);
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
        match l.blocks.get(&number) {
            Some(b) if b == block => Ok(Put::Stored),
            Some(_) => Ok(Put::Taken),
            None => {
                l.blocks.insert(number, block.to_vec());
                Ok(Put::Stored)
            }
        }
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        let all = self.lanes.lock().unwrap();
        let (mut out, mut room) = (Blocks::default(), self.limit);
        for (name, from) in lanes {
            let mut blocks = vec![];
            for (n, b) in all.get(name).iter().flat_map(|l| l.blocks.range(from..)) {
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
        Ok(out)
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        let mut p = self.pieces.lock().unwrap();
        match p.get(&name) {
            Some(b) if b == body => {
                self.leaving.lock().unwrap().remove(&name);
                Ok(Put::Stored)
            }
            Some(_) => Ok(Put::Taken),
            None => {
                p.insert(name, body.to_vec());
                Ok(Put::Stored)
            }
        }
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        Ok(self.pieces.lock().unwrap().get(&name).cloned())
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        let (leaving, p) = (self.leaving.lock().unwrap(), self.pieces.lock().unwrap());
        let how = |n| match (p.contains_key(n), leaving.contains_key(n)) {
            (false, _) => Have::No,
            (true, false) => Have::Yes,
            (true, true) => Have::Leaving,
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
            }
        }
        Ok(())
    }
}
