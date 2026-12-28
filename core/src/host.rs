//! What a host does. It keeps blocks and pieces and gives them back, and has no way to delete either.

use crate::crypto::sha256;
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
    fn have(&self, names: &[Name]) -> Result<Vec<bool>>;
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
}

impl Default for MemoryHost {
    fn default() -> Self {
        MemoryHost { limit: 4096, time: Mutex::default(), lanes: Mutex::default(), pieces: Mutex::default() }
    }
}

impl Host for MemoryHost {
    fn now(&self) -> Result<u64> {
        Ok(*self.time.lock().unwrap())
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
            Some(b) if b == body => Ok(Put::Stored),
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

    fn have(&self, names: &[Name]) -> Result<Vec<bool>> {
        let p = self.pieces.lock().unwrap();
        Ok(names.iter().map(|n| p.contains_key(n)).collect())
    }
}
