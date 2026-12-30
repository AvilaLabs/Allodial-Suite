//! A server with the pieces on this computer in front of it, so that files open at once and also without a connection.
//!
//! What counts is only what the server has. So a piece is stored there first, and whether something is safe is asked there. Lanes are never
//! here, or two computers would say different things about what was said.

use crate::disk::DiskHost;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use suite_core::crypto::{sha256, Key, Proof};
use suite_core::host::{Blocks, By, Have, Host, LaneIs, Name, Put, Room, Sheet, Shop};
use suite_core::plan::Code;
use suite_core::{Fail, Result};

pub struct Near {
    pub near: Arc<DiskHost>,
    pub far: Arc<dyn Host>,
    /// Whether pieces that come by are kept here. Those that are here already are used in any case.
    pub keeps: Arc<AtomicBool>,
    /// The server whose pieces need no copy here, if there is one at the moment. It is held while copies are removed, so that nobody begins to
    /// use them as the only ones in between.
    pub frees: Arc<Mutex<Option<Name>>>,
}

impl Near {
    /// If there is no room for it on this disk, it is only at the server, as without a copy.
    fn keep(&self, name: Name, body: &[u8]) {
        if self.keeps.load(Ordering::Relaxed) {
            let _ = self.near.put_piece(name, body);
        }
    }
}

impl Host for Near {
    fn which(&self) -> Name {
        self.far.which()
    }

    fn how(&self) -> Result<Room> {
        self.far.how()
    }

    fn let_in(&self, word: &[u8; 16]) -> Result<Room> {
        self.far.let_in(word)
    }

    fn plans(&self) -> Result<Shop> {
        self.far.plans()
    }

    fn redeem(&self, code: &Code) -> Result<Room> {
        self.far.redeem(code)
    }

    fn meet(&self, room: &[u8; 16], word: &Key, free: bool) -> Result<String> {
        self.far.meet(room, word, free)
    }

    fn next_key(&self, id: &Name) -> Result<()> {
        self.far.next_key(id)
    }

    fn now(&self) -> Result<u64> {
        self.far.now()
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.far.put_block(lane, by, number, block)
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.far.get_blocks(lanes)
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.far.put_common(sheet, number, block)
    }

    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.far.get_common(sheets)
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        let put = self.far.put_piece(name, body)?;
        if put == Put::Stored {
            self.keep(name, body);
        }
        Ok(put)
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        let put = self.far.put_soon(name, body)?;
        if put == Put::Stored {
            self.keep(name, body);
        }
        Ok(put)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        // One that is damaged here counts as not there, and is replaced by what the server has.
        if let Ok(Some(b)) = self.near.get_piece(name) {
            return Ok(Some(b));
        }
        let got = self.far.get_piece(name)?;
        if let Some(b) = &got {
            self.keep(name, b);
        }
        Ok(got)
    }

    fn get_from_afar(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.far.get_from_afar(name)
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.far.have(names)
    }

    fn shows(&self, salt: &[u8; 32], names: &[Name]) -> Result<Vec<Option<[u8; 32]>>> {
        self.far.shows(salt, names)
    }

    fn only_there(&self, salt: &[u8; 32], names: &[Name]) -> Result<(u64, u64)> {
        let shown = self.far.shows(salt, names)?;
        if shown.len() != names.len() {
            return Err(Fail::Host("answered something else".into()));
        }
        let (mut bytes, mut stay) = (0, 0);
        for (name, shown) in names.iter().zip(shown) {
            // A damaged one opens nothing. It stays until something whole comes in its place.
            let Some(b) = self.near.get_piece(*name)? else { continue };
            if shown != Some(sha256(&[&salt[..], &b].concat())) {
                stay += 1;
                continue;
            }
            let frees = self.frees.lock().unwrap_or_else(|e| e.into_inner());
            if *frees != Some(self.which()) || self.keeps.load(Ordering::Relaxed) {
                return Err(Fail::Host("keeps the copies here for now".into()));
            }
            bytes += self.near.drop_copy(name)?;
        }
        Ok((bytes, stay))
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.far.leave(pieces, go)?;
        let _ = self.near.leave(pieces, go);
        Ok(())
    }

    fn leave_lanes(&self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
        self.far.leave_lanes(lanes, go)
    }

    fn how_lanes(&self, names: &[Name]) -> Result<Vec<LaneIs>> {
        self.far.how_lanes(names)
    }
}
