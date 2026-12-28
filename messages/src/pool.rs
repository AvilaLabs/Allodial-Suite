//! The lane that everybody on a host shares. It has a new name each day, and anybody can work out the name and the
//! secret for writing. Every program reads all of it.
//!
//! The host takes no number below the last one, so somebody who writes a very high number would close the
//! lane for the day. Then everybody goes on in the next sheet. There are 64 for a day.

use crate::seal::{hash, Key};
use std::collections::BTreeMap;
use suite_core::host::{Blocks, Name};
use suite_core::wire::{Reader, Writer};

pub const DAY: u64 = 86_400;
const SHEETS: u64 = 64;
/// 1900 programs at the usual pace fill a sheet in a day.
const FULL: u32 = 1 << 24;
/// How long after midnight the old day is still read.
const LATE: u64 = 600;
/// How many days are read after a long absence.
pub const BACK: u64 = 30;

/// Where a block is: day, sheet and number in one, so that later ones are greater.
pub type Place = u64;

fn place(day: u64, sheet: u64, number: u32) -> Place {
    day << 30 | sheet << 24 | u64::from(number.min(FULL - 1))
}

pub fn day_of(p: Place) -> u64 {
    p >> 30
}

fn lane(day: u64, sheet: u64) -> Name {
    hash("pool", &[&day.to_be_bytes(), &sheet.to_be_bytes()])
}

/// Everybody knows it. The host wants one for each lane.
fn lane_secret(day: u64, sheet: u64) -> Key {
    hash("pool-secret", &[&day.to_be_bytes(), &sheet.to_be_bytes()])
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pool {
    /// Every day up to this one is read to its end.
    done: u64,
    /// For the days after it, the sheet and the next number.
    next: BTreeMap<u64, (u64, u32)>,
}

impl Pool {
    /// Begins with today. What came before isn't for a program that is new.
    pub fn new(now: u64) -> Pool {
        Pool { done: (now / DAY).saturating_sub(1), next: BTreeMap::new() }
    }

    /// Reads this many days back, for a new phone.
    pub fn back(now: u64, days: u64) -> Pool {
        Pool { done: (now / DAY).saturating_sub(1 + days), next: BTreeMap::new() }
    }

    fn settle(&mut self, now: u64) {
        let today = now / DAY;
        if today <= self.done {
            // The host's clock was ahead and has come back. Days that were skipped are read after all.
            self.done = today.saturating_sub(1);
        }
        self.done = self.done.max(today.saturating_sub(BACK));
        self.next = self.next.split_off(&(self.done + 1));
        for d in self.done + 1..=today {
            self.next.entry(d).or_insert((0, 0));
        }
    }

    pub fn ask(&mut self, now: u64) -> Vec<(Name, u32)> {
        self.settle(now);
        self.next.iter().map(|(d, (s, n))| (lane(*d, *s), *n)).collect()
    }

    /// Goes through an answer to `ask`. True if everything there is has been read.
    pub fn took(&mut self, now: u64, got: &Blocks, each: &mut dyn FnMut(Place, &[u8])) -> bool {
        let (days, mut all): (Vec<u64>, _) = (self.next.keys().copied().collect(), !got.more);
        if got.lanes.len() < days.len() {
            all = false;
        }
        for (d, blocks) in days.iter().zip(&got.lanes) {
            let (s, n) = self.next.get_mut(d).expect("just listed");
            for (number, block) in blocks {
                if number < n {
                    continue;
                }
                if *number >= FULL {
                    if *s + 1 < SHEETS {
                        (*s, *n) = (*s + 1, 0);
                        all = false;
                    }
                    break;
                }
                each(place(*d, *s, *number), block);
                *n = number + 1;
            }
        }
        if all {
            let over = now.saturating_sub(LATE) / DAY;
            self.done = self.done.max(over.saturating_sub(1));
            self.next = self.next.split_off(&(self.done + 1));
        }
        all
    }

    /// Up to here everything was read.
    pub fn read_to(&self) -> Place {
        self.next.first_key_value().map_or(place(self.done + 1, 0, 0), |(d, (s, n))| place(*d, *s, *n))
    }

    /// Where the next block goes: the lane, its secret and the number.
    pub fn end(&mut self, now: u64) -> (Name, Key, u32) {
        self.settle(now);
        let d = now / DAY;
        let (s, n) = self.next[&d];
        (lane(d, s), lane_secret(d, s), n)
    }

    pub fn write(&self, w: &mut Writer) {
        w.num(self.done);
        w.num(self.next.len() as u64);
        for (d, (s, n)) in &self.next {
            w.num(*d);
            w.num(*s);
            w.num((*n).into());
        }
    }

    pub fn read(r: &mut Reader) -> Option<Pool> {
        let done = r.num()?;
        let next =
            (0..r.num()?).map(|_| Some((r.num()?, (r.num()?, r.num()?.try_into().ok()?)))).collect::<Option<_>>()?;
        Some(Pool { done, next })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use suite_core::host::{Host, MemoryHost, Put};

    fn read(p: &mut Pool, h: &MemoryHost, now: u64) -> Vec<(Place, u8)> {
        let mut out = vec![];
        loop {
            let ask = p.ask(now);
            if p.took(now, &h.get_blocks(&ask).unwrap(), &mut |at, b| out.push((at, b[0]))) {
                return out;
            }
        }
    }

    fn put(p: &mut Pool, h: &MemoryHost, now: u64, b: u8) -> Put {
        let (lane, secret, n) = p.end(now);
        h.put_block(lane, secret, n, &[b]).unwrap()
    }

    #[test]
    fn everybody_reads_everything_over_midnight_and_past_a_vandal() {
        let h = MemoryHost { limit: 3, ..Default::default() };
        let mut now = 100 * DAY + 50;
        let (mut a, mut b) = (Pool::new(now), Pool::new(now));
        let mut seen = vec![];
        for i in 0..100u8 {
            assert_eq!(put(&mut a, &h, now, i), Put::Stored);
            read(&mut a, &h, now);
            if i % 10 == 9 {
                // Somebody closes the lane.
                let (d, (s, _)) = a.next.last_key_value().unwrap();
                h.put_block(lane(*d, *s), lane_secret(*d, *s), u32::MAX, &[255]).unwrap();
                read(&mut a, &h, now);
            }
            if i % 7 == 0 {
                seen.extend(read(&mut b, &h, now));
            }
            now += 9000;
        }
        seen.extend(read(&mut b, &h, now));
        assert_eq!(seen.iter().map(|s| s.1).collect::<Vec<_>>(), (0..100).collect::<Vec<_>>());
        assert!(seen.windows(2).all(|w| w[0].0 < w[1].0));
        assert_eq!(a.read_to(), b.read_to());
        let mut w = Writer::default();
        a.write(&mut w);
        assert_eq!(Pool::read(&mut Reader(&w.0)), Some(a));
    }

    #[test]
    fn a_clock_that_was_wrong_loses_nothing() {
        let h = MemoryHost::default();
        let now = 100 * DAY + 5000;
        let (mut a, mut b) = (Pool::new(now), Pool::new(now));
        put(&mut a, &h, now, 1);
        assert_eq!(read(&mut b, &h, now + 400 * DAY).len(), 0);
        assert_eq!(read(&mut b, &h, now).len(), 1);
        read(&mut a, &h, now);
        put(&mut a, &h, now, 2);
        assert_eq!(read(&mut b, &h, now).last().unwrap().1, 2);
    }
}
