//! Old messages are sealed for a key that only the device can give.
//!
//! The phone has the public half. For each bundle it makes a key pair for this once, and the key of the bundle comes from
//! the secret that the two share (the way ECIES does it). It forgets the private half right away, so afterwards it can't open the bundle itself.
//!
//! The parts of files stay where they are. They are sealed with a key that is in the message, so they close with it.

use crate::device::{Answer, Request};
use crate::phone::{Entry, Phone, Problem, OLD_CONTEXT};
use crate::pool::DAY;
use crate::seal::{hash, open, seal, Key, Pair, Point, Random};
use crate::tree::{GENERATIONS, SEAL};
use suite_core::wire::{Reader, Writer};

const BUNDLE: usize = 256 * 1024;
/// How long opened messages are shown, in seconds.
pub const SHOWN: u64 = 600;

fn key(shared: &Key, once: &Point, to: &Point) -> Key {
    hash("old", &[shared, once, to])
}

fn close(to: &Point, name: &str, plain: &[u8], random: Random) -> Option<Vec<u8>> {
    let once = Pair::new(random);
    let k = key(&once.shared(to)?, &once.point, to);
    Some([&once.point[..], &seal(&k, name.as_bytes(), plain)].concat())
}

fn reopen(with: &Pair, name: &str, body: &[u8]) -> Option<Vec<u8>> {
    let (once, sealed) = body.split_first_chunk::<32>()?;
    open(&key(&with.shared(once)?, once, &with.point), name.as_bytes(), sealed)
}

impl Phone {
    /// Once a day.
    pub(crate) fn seal_old(&mut self, now: u64, random: Random) {
        if now / DAY == self.sealed_day || self.me.seal_days == 0 {
            return;
        }
        self.sealed_day = now / DAY;
        let before = now.saturating_sub(u64::from(self.me.seal_days) * DAY);
        for i in (0..self.contacts.len()).filter(|i| !self.contacts[*i].is_alone()).collect::<Vec<_>>() {
            if self.seal_before(i, before, random).is_none() {
                return;
            }
        }
    }

    /// Once a day too, for notes to oneself.
    pub(crate) fn seal_alone(&mut self, i: usize, now: u64, random: Random) {
        if now / DAY != self.alone_day && self.me.seal_days > 0 {
            self.alone_day = now / DAY;
            self.seal_before(i, now.saturating_sub(u64::from(self.me.seal_days) * DAY), random);
        }
    }

    fn seal_before(&mut self, i: usize, before: u64, random: Random) -> Option<()> {
        self.drop_changes(i, before);
        loop {
            let c = &self.contacts[i];
            let (mut ids, mut w) = (vec![], Writer::default());
            for e in c.log.values().filter(|e| e.touched() < before && c.settled(e) && e.gone_after() == 0) {
                ids.push(e.id);
                w.bytes(&e.write());
                if w.0.len() > BUNDLE {
                    break;
                }
            }
            if ids.is_empty() {
                return Some(());
            }
            let mut end = [0; 8];
            random(&mut end);
            let name = format!("old/{:08x}/{:016x}", c.n, u64::from_be_bytes(end));
            let body = close(&self.me.seal, &name, &w.0, random)?;
            ids.iter().for_each(|id| drop(self.lift(i, id)));
            self.changed.insert(name.clone(), Some(body.clone()));
            self.old.insert(name, body);
        }
    }

    /// How many bundles there are.
    pub fn sealed(&self) -> usize {
        self.old.len()
    }

    /// What the device has to approve: the key that opens, and the one for what is sealed from now on.
    pub fn open_requests(&self) -> [Request; 2] {
        let g = self.me.seal_generation;
        [g, (g + 1).min(GENERATIONS)].map(|generation| Request::Everyday { wallet: SEAL, generation })
    }

    /// Opens all of it for ten minutes, and seals it again for the next key.
    pub fn open_old(&mut self, now_key: &Answer, next_key: &Answer, now: u64, random: Random) -> Result<(), Problem> {
        let (Answer::Everyday(this), Answer::Everyday(next)) = (now_key, next_key) else {
            return Err("This isn't an answer to it.");
        };
        let (this, next) = (this.at(OLD_CONTEXT), next.at(OLD_CONTEXT).point);
        if this.point != self.me.seal {
            return Err("This key doesn't open them.");
        }
        let mut shown = vec![];
        for (name, body) in &mut self.old {
            let n = u32::from_str_radix(name.split('/').nth(1).unwrap_or_default(), 16).unwrap_or(0);
            let plain = reopen(&this, name, body).ok_or("A part of the old messages is damaged.")?;
            let mut r = Reader(&plain);
            while let Some(e) = r.bytes().and_then(Entry::read) {
                shown.push((n, e));
            }
            *body = close(&next, name, &plain, random).ok_or("The device's new key makes no sense.")?;
            self.changed.insert(name.clone(), Some(body.clone()));
        }
        shown.sort_by_key(|(n, e)| (*n, e.clock, e.id));
        (self.shown, self.shown_until, self.shown_since) = (shown, now + SHOWN, self.version + 1);
        self.me.seal = next;
        self.me.seal_generation = (self.me.seal_generation + 1).min(GENERATIONS);
        self.me_dirty = true;
        self.version += 1;
        Ok(())
    }

    pub fn close_old(&mut self) {
        self.shown.clear();
        self.version += 1;
        self.shown_since = self.version;
    }
}
