//! What a program does again and again: read, put one block, fetch and store pieces. The state is locked only while
//! nothing waits for the network.

use crate::phone::{piece_key, Phone};
use crate::seal::Random;
use crate::what::Id;
use std::sync::{Mutex, MutexGuard};
use suite_core::host::{Have, Host, Name, Put};
use suite_core::{Fail, Result};

/// One change to what is written down, or with None a removal.
pub type Change = (String, Option<Vec<u8>>);

/// Where the notes of a phone are.
pub trait Keep: Send + Sync {
    /// All of it or nothing, even if the power fails.
    fn write(&self, changes: &[Change]) -> Result<()>;
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>>;
}

pub struct Turn<'a> {
    pub phone: &'a Mutex<Phone>,
    pub keep: &'a dyn Keep,
    pub host: &'a dyn Host,
    /// This computer's own clock, if it has one.
    pub clock: Option<u64>,
}

/// A host whose clock is further off than this isn't used. Otherwise it could make messages disappear or be sealed early.
const WRONG: u64 = 86_400;

impl Turn<'_> {
    fn lock(&self) -> MutexGuard<'_, Phone> {
        self.phone.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn now(&self) -> Result<u64> {
        let now = self.host.now().inspect_err(|_| self.lock().host_gone())?;
        if self.clock.is_some_and(|c| c.abs_diff(now) > WRONG) || now > 1 << 36 {
            return Err(Fail::Host("the clock here and the one of the server are more than a day apart. Set the right date on this device. If it is right, the server has the wrong one".into()));
        }
        Ok(now)
    }

    /// Writes down what changed. It is done under the lock, so nothing can overtake it.
    pub fn save(&self, phone: &mut Phone) -> Result<()> {
        let c = phone.changes();
        if c.is_empty() {
            return Ok(());
        }
        // If the disk is full, nothing goes out, and all of it is written with the next change.
        self.keep.write(&c).inspect_err(|_| phone.not_written(c))
    }

    /// Reads all there is, and does what the time asks for.
    pub fn read(&self, random: Random) -> Result<u64> {
        let now = self.now()?;
        loop {
            let ask = self.lock().ask(now);
            let got = self.host.get_common(&ask)?;
            let mut p = self.lock();
            let all = p.took(now, &got, random);
            if all {
                p.tick(now, random);
            }
            self.save(&mut p)?;
            if all {
                return Ok(now);
            }
        }
    }

    /// Puts one block, wherever there is room.
    pub fn put(&self, random: Random) -> Result<()> {
        // Others put blocks as well, so the place may be taken a few times.
        for _ in 0..20 {
            let now = self.read(random)?;
            let (sheet, number, block) = {
                let mut p = self.lock();
                let b = p.putting(now, random);
                self.save(&mut p)?;
                b
            };
            let put = self.host.put_common(sheet, number, &block);
            self.lock().put_was(put.as_ref().ok().copied());
            if put? == Put::Stored {
                return Ok(());
            }
        }
        Err(Fail::Host("the host has no room for a block".into()))
    }

    /// Something about one piece or file didn't work. If the host still answers, only this one is put aside, and everything else goes on.
    /// Reading comes next, so that not one failure after the other holds up the messages.
    fn aside(&self, e: Fail, put: impl FnOnce(&mut Phone, u64)) -> Result<bool> {
        if e == Fail::Crash {
            return Err(e);
        }
        let now = self.now()?;
        let mut p = self.lock();
        put(&mut p, now);
        self.save(&mut p)?;
        Ok(false)
    }

    /// Pieces that were announced, files that were sent, and the address book. True if there may be more to do right away.
    pub fn pieces(&self, random: Random) -> Result<bool> {
        let next = self.lock().next_piece();
        if let Some(name) = next {
            let there = |b: Option<Vec<u8>>| {
                b.filter(|b| Phone::is_piece(b)).ok_or_else(|| Fail::Lost("a piece at the host".into()))
            };
            let body = match self.host.get_piece(name).and_then(there) {
                Ok(body) => Some(body),
                Err(e) => return self.aside(e, |p, now| p.piece_waits(&name, now)),
            };
            let mut p = self.lock();
            p.got_piece(&name, body);
            self.save(&mut p)?;
            return Ok(true);
        }
        let next = self.lock().uploads();
        if let Some((n, id, names)) = next {
            for name in &names {
                let stored = self.store(name).and_then(|ours| if ours { Ok(()) } else { self.anew(n, &id, random) });
                if let Err(e) = stored {
                    return self.aside(e, |p, now| p.upload_waits(&id, now));
                }
            }
            let now = self.now()?;
            let mut p = self.lock();
            p.uploaded(n, &id, now);
            self.save(&mut p)?;
            return Ok(true);
        }
        let now = self.now()?;
        let due = self.lock().book_is_due(now);
        let next = if due { self.lock().book(now, random) } else { None };
        if let Some((name, body)) = next {
            // If one is there already, it stays. It may not be ours.
            let good = match self.host.put_piece(name, &body) {
                Ok(Put::Stored) => Ok((true, Some(body))),
                Ok(_) => {
                    self.host.get_piece(name).map(|b| (b.as_ref().is_some_and(|b| self.lock().book_will_do(now, b)), b))
                }
                Err(e) => Err(e),
            };
            let (good, there) = match good {
                Ok(good) => good,
                Err(e) => return self.aside(e, Phone::book_waits),
            };
            let mut p = self.lock();
            p.book_late = None;
            if let Some(b) = &there {
                p.book_there(now, b);
            }
            if good {
                p.book_done(now);
            } else {
                p.book_failed(now);
            }
            return Ok(true);
        }
        Ok(false)
    }

    /// Seals a file with a new key. What was at the host in its place isn't ours, or is damaged.
    fn anew(&self, n: u32, id: &Id, random: Random) -> Result<()> {
        let Some(old) = self.lock().draft(n, id) else { return Ok(()) };
        let bytes = Phone::join(&old, &mut |key| self.keep.get(key).ok().flatten());
        let bytes = bytes.ok_or_else(|| Fail::Lost("a part of a file".into()))?;
        let (new, parts) = Phone::cut(old, &bytes, random).map_err(|e| Fail::Lost(e.into()))?;
        let mut p = self.lock();
        p.sealed_anew(n, id, new, parts);
        self.save(&mut p)?;
        Err(Fail::Host("has something else under the name of this file".into()))
    }

    /// False if something else is there under this name.
    fn store(&self, name: &Name) -> Result<bool> {
        if self.host.have(&[*name])? != [Have::Yes] {
            let body = self.keep.get(&piece_key(name))?.ok_or_else(|| Fail::Lost("a part of a file".into()))?;
            return Ok(self.host.put_piece(*name, &body)? == Put::Stored);
        }
        Ok(true)
    }
}
