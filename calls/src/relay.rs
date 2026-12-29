//! The meeting point at the host. It passes packets between the two places of a room, and can't open them. It keeps none: each goes on at
//! once or is dropped.
//!
//! A program gets a ticket over its protected connection. It shows it in a small sealed packet, and the host remembers the address where that
//! came from. After that a packet carries nothing extra.

use crate::keys::{open, seal, AROUND};
use crate::note::{address, plain, put_address};
use crate::wire::{MOST, OUTSIDE};
use crate::{Random, Time, SECOND};
use std::collections::HashMap;
use std::net::SocketAddr;
use suite_core::crypto::{th, Key};
use suite_core::wire::{Reader, Writer};

/// How long the packet with a ticket is. The answer is shorter, so nobody can use it to send much to somebody else.
pub const SHOW: usize = 8 + 8 + 24 + 16;
pub const SEEN: usize = 8 + 19 + 16;
const ROOMS: usize = 256;
/// Bits per second in one direction of a room, and how much more can come at once.
const EACH: f64 = 8_000_000.0;
const BURST: f64 = 2_000_000.0;
/// A room is closed when nobody was there for this long.
const QUIET: Time = 60 * SECOND;
/// If the call went on directly, it is kept in case that way stops working.
const AWAY: Time = 6 * 3600 * SECOND;

pub type Room = [u8; 16];

/// What a program needs to use its place.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub id: [u8; 8],
    pub key: Key,
    /// The port of the host for these packets.
    pub port: u16,
}

impl Ticket {
    pub fn write(&self) -> Vec<u8> {
        [&self.id[..], &self.key, &self.port.to_be_bytes()].concat()
    }

    pub fn read(b: &[u8]) -> Option<Ticket> {
        let mut r = Reader(b);
        let t = Ticket { id: r.array()?, key: r.array()?, port: u16::from_be_bytes(r.array()?) };
        r.is_empty().then_some(t)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mood {
    Here = 0,
    /// The call goes directly now.
    Away = 1,
    Over = 2,
}

fn sides(key: &Key) -> (Key, Key) {
    (th("allodial-suite/v0/calls/show", &[key]), th("allodial-suite/v0/calls/seen", &[key]))
}

/// Shows a ticket. `count` has to go up each time.
pub fn show(t: &Ticket, count: u64, mood: Mood) -> Vec<u8> {
    let mut plain = vec![mood as u8];
    plain.resize(24, 0);
    [&t.id[..], &count.to_be_bytes(), &seal(&sides(&t.key).0, count, &plain)].concat()
}

/// What the host says to it: the address it sees, and whether the other one is there.
pub fn seen(t: &Ticket, b: &[u8]) -> Option<(SocketAddr, bool)> {
    if b.len() != SEEN {
        return None;
    }
    let (count, sealed) = b.split_first_chunk::<8>()?;
    let plain = open(&sides(&t.key).1, u64::from_be_bytes(*count), sealed)?;
    let mut r = Reader(&plain);
    Some((address(&mut r)?, r.byte()? == 1))
}

struct Bucket {
    bits: f64,
    at: Time,
}

impl Bucket {
    fn take(&mut self, now: Time, bits: f64, rate: f64, most: f64) -> bool {
        self.bits = (self.bits + rate * (now - self.at) as f64 / 1e6).min(most);
        self.at = now;
        let fits = self.bits >= bits;
        self.bits -= if fits { bits } else { 0.0 };
        fits
    }
}

struct Place {
    ticket: Ticket,
    count: Option<u64>,
    from: Option<SocketAddr>,
}

struct Both {
    places: [Option<Place>; 2],
    buckets: [Bucket; 2],
    used: Time,
    away: bool,
}

/// All rooms of a host.
pub struct Relay {
    rooms: HashMap<Room, Both>,
    tickets: HashMap<[u8; 8], (Room, usize)>,
    from: HashMap<SocketAddr, (Room, usize)>,
    /// For all rooms together.
    rate: f64,
    all: Bucket,
    swept: Time,
}

impl Relay {
    /// `rate` is how many bits per second it may pass on in all.
    pub fn new(rate: f64) -> Relay {
        let (rooms, tickets, from) = Default::default();
        Relay { rooms, tickets, from, rate, all: Bucket { bits: rate / 4.0, at: 0 }, swept: 0 }
    }

    pub fn rooms(&self) -> usize {
        self.rooms.len()
    }

    /// A place in a room. Whoever knows the name of the room may have it, and only the two of a call do. A new ticket ends the one that this
    /// side had. None if there is no room left.
    pub fn ticket(&mut self, now: Time, room: Room, side: bool, port: u16, random: Random) -> Option<Ticket> {
        self.sweep(now);
        if !self.rooms.contains_key(&room) && self.rooms.len() >= ROOMS {
            // Those who left for a direct way can do without.
            let oldest = self.rooms.iter().filter(|r| r.1.away).min_by_key(|r| r.1.used).map(|r| *r.0)?;
            self.close(&oldest);
        }
        let mut t = Ticket { id: [0; 8], key: [0; 32], port };
        random(&mut t.id);
        random(&mut t.key);
        let bucket = || Bucket { bits: BURST, at: now };
        let r = self.rooms.entry(room).or_insert_with(|| Both {
            places: [None, None],
            buckets: [bucket(), bucket()],
            used: now,
            away: false,
        });
        r.used = now;
        if let Some(old) = r.places[usize::from(side)].replace(Place { ticket: t, count: None, from: None }) {
            self.tickets.remove(&old.ticket.id);
            old.from.map(|a| self.from.remove(&a));
        }
        self.tickets.insert(t.id, (room, side.into()));
        Some(t)
    }

    fn close(&mut self, room: &Room) {
        for p in self.rooms.remove(room).into_iter().flat_map(|r| r.places).flatten() {
            self.tickets.remove(&p.ticket.id);
            p.from.map(|a| self.from.remove(&a));
        }
    }

    fn sweep(&mut self, now: Time) {
        if now < self.swept + SECOND {
            return;
        }
        self.swept = now;
        let old = |r: &Both| now > r.used + if r.away { AWAY } else { QUIET };
        for room in self.rooms.iter().filter(|r| old(r.1)).map(|r| *r.0).collect::<Vec<_>>() {
            self.close(&room);
        }
    }

    /// A packet came. What has to be sent, and where to. Nothing for whoever has no ticket.
    pub fn came<'a>(
        &mut self,
        now: Time,
        from: SocketAddr,
        b: &'a [u8],
    ) -> Option<(SocketAddr, std::borrow::Cow<'a, [u8]>)> {
        self.sweep(now);
        if b.len() == SHOW {
            return self.shown(now, from, b).map(|v| (from, v.into()));
        }
        if b.len() < AROUND || b.len() > MOST {
            return None;
        }
        let (room, side) = *self.from.get(&from)?;
        let r = self.rooms.get_mut(&room)?;
        let to = r.places[1 - side].as_ref()?.from?;
        let bits = (b.len() + OUTSIDE) as f64 * 8.0;
        let fits = r.buckets[side].take(now, bits, EACH, BURST) && self.all.take(now, bits, self.rate, self.rate / 4.0);
        r.used = now;
        fits.then(|| (to, b.into()))
    }

    fn shown(&mut self, now: Time, from: SocketAddr, b: &[u8]) -> Option<Vec<u8>> {
        let mut r = Reader(b);
        let (id, count) = (r.array::<8>()?, u64::from_be_bytes(r.array()?));
        let (room, side) = *self.tickets.get(&id)?;
        let both = self.rooms.get_mut(&room)?;
        let p = both.places[side].as_mut()?;
        // One that was recorded can't be shown again from somewhere else.
        if p.count.is_some_and(|c| count <= c) {
            return None;
        }
        let (up, down) = sides(&p.ticket.key);
        let mood = *open(&up, count, r.0)?.first()?;
        p.count = Some(count);
        if mood == Mood::Over as u8 {
            self.close(&room);
            return None;
        }
        if p.from != Some(from) {
            p.from.replace(from).map(|a| self.from.remove(&a));
            // Two calls from one address can't be told apart, and the last one counts.
            if let Some((other, s)) = self.from.insert(from, (room, side)) {
                if let Some(q) =
                    self.rooms.get_mut(&other).and_then(|r| r.places[s].as_mut()).filter(|_| (other, s) != (room, side))
                {
                    q.from = None;
                }
            }
        }
        let both = self.rooms.get_mut(&room)?;
        (both.used, both.away) = (now, mood == Mood::Away as u8);
        let mut w = Writer::default();
        put_address(&mut w, &SocketAddr::new(plain(from.ip()), from.port()));
        w.byte(both.places[1 - side].as_ref().is_some_and(|p| p.from.is_some()).into());
        Some([&count.to_be_bytes()[..], &seal(&down, count, &w.0)].concat())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keys::tests::dice;

    fn at(n: u16) -> SocketAddr {
        SocketAddr::from(([10, 0, 0, 1], n))
    }

    fn two(r: &mut Relay, room: Room) -> (Ticket, Ticket) {
        let d = &mut dice(room[0].into());
        (r.ticket(0, room, false, 1, d).unwrap(), r.ticket(0, room, true, 1, d).unwrap())
    }

    #[test]
    fn it_passes_packets_between_two_and_to_nobody_else() {
        let mut r = Relay::new(1e9);
        let (a, b) = two(&mut r, [1; 16]);
        let p = [9; 200];
        assert!(r.came(0, at(1), &p).is_none(), "no ticket yet");
        let first = show(&a, 1, Mood::Here);
        let (to, back) = r.came(0, at(1), &first).unwrap();
        assert_eq!((to, seen(&a, &back)), (at(1), Some((at(1), false))));
        assert!(back.len() <= SHOW);
        assert!(seen(&b, &back).is_none());
        assert!(r.came(0, at(1), &p).is_none(), "the other one isn't there");
        let back = r.came(0, at(2), &show(&b, 5, Mood::Here)).unwrap().1.into_owned();
        assert_eq!(seen(&b, &back), Some((at(2), true)));
        assert_eq!(r.came(0, at(1), &p).unwrap(), (at(2), p[..].into()));
        assert_eq!(r.came(0, at(2), &p).unwrap(), (at(1), p[..].into()));
        assert!(r.came(0, at(3), &p).is_none());
        // Another network.
        r.came(1, at(9), &show(&a, 2, Mood::Here)).unwrap();
        assert_eq!(r.came(1, at(2), &p).unwrap().0, at(9));
        assert!(r.came(1, at(1), &p).is_none());
        // Somebody repeats what they recorded.
        assert!(r.came(1, at(66), &show(&a, 2, Mood::Here)).is_none());
        let mut forged = show(&a, 3, Mood::Here);
        forged[20] ^= 1;
        assert!(r.came(1, at(66), &forged).is_none());
        // And the end.
        assert!(r.came(2, at(9), &show(&a, 4, Mood::Over)).is_none());
        assert_eq!((r.rooms(), r.tickets.len(), r.from.len()), (0, 0, 0));
    }

    #[test]
    fn it_has_bounds() {
        let mut r = Relay::new(1e9);
        let d = &mut dice(1);
        for i in 0..ROOMS as u32 {
            let mut room = [0; 16];
            room[..4].copy_from_slice(&i.to_be_bytes());
            assert!(r.ticket(0, room, false, 1, d).is_some());
        }
        assert!(r.ticket(0, [255; 16], false, 1, d).is_none());
        assert!(r.ticket(QUIET + 2, [255; 16], false, 1, d).is_some());
        assert_eq!(r.rooms(), 1);

        let mut r = Relay::new(1e9);
        let (a, b) = two(&mut r, [1; 16]);
        r.came(0, at(1), &show(&a, 1, Mood::Here));
        r.came(0, at(2), &show(&b, 1, Mood::Here));
        // 40 Mbit/s for two seconds.
        let passed = (0..8000u64).filter(|i| r.came(i * 250, at(1), &[0; 1200]).is_some()).count();
        let bits = passed as f64 * 1228.0 * 8.0;
        assert!((16e6..19e6).contains(&bits), "{bits}");
        // Nothing passes in all.
        let mut r = Relay::new(0.0);
        let (a, b) = two(&mut r, [1; 16]);
        r.came(0, at(1), &show(&a, 1, Mood::Here));
        r.came(0, at(2), &show(&b, 1, Mood::Here));
        assert!(r.came(1, at(1), &[0; 1200]).is_none());
        assert!(r.came(1, at(1), &[0; 1201]).is_none());
    }

    #[test]
    fn a_direct_call_keeps_its_room() {
        let mut r = Relay::new(1e9);
        let (a, b) = two(&mut r, [1; 16]);
        r.came(0, at(1), &show(&a, 1, Mood::Away));
        r.came(3600 * SECOND, at(2), &show(&b, 1, Mood::Here));
        assert_eq!(r.rooms(), 1);
        assert!(r.came(3600 * SECOND, at(2), &[0; 100]).is_some());
    }

    #[test]
    fn rubbish_does_no_harm() {
        let mut r = Relay::new(1e9);
        let d = &mut dice(3);
        let t = r.ticket(0, [1; 16], false, 1, d).unwrap();
        for i in 0..20_000u64 {
            let mut b = vec![0; i as usize % 1300];
            d(&mut b);
            if b.len() > 8 && i % 3 == 0 {
                b[..8].copy_from_slice(&t.id);
            }
            r.came(i, at(i as u16), &b);
        }
        assert!(r.from.is_empty());
    }
}
