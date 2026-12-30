//! The keys of a group meeting. The server passes everything on and can open none of it.
//!
//! The link has a public key `M` in it. Whoever has its secret leads the meeting, and signs the list of those who are in it. Each person
//! makes a key pair when they open the page. Any two of them have a key with each other, and over that each gives the others the key for
//! what they send to all. When the list changes, everybody makes a new one.
//!
//! Nothing here knows the time or draws random numbers. Whoever uses it brings both.

use crate::crypto::{th, Key};
use crate::wire::Reader;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use hmac::{Hmac, Mac};
use secp256k1::{ecdh, schnorr, All, Keypair, Message, Parity, PublicKey, Secp256k1, SecretKey, XOnlyPublicKey};
use sha2::Sha512;
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub type Point = [u8; 32];
/// How many can be in a meeting.
pub const SEATS: usize = 10;
/// A name is no longer than this, in bytes.
pub const NAME: usize = 120;

fn curve() -> &'static Secp256k1<All> {
    static CURVE: OnceLock<Secp256k1<All>> = OnceLock::new();
    CURVE.get_or_init(Secp256k1::new)
}

fn tag(what: &str, parts: &[&[u8]]) -> Key {
    th(&format!("allodial-suite/v0/meeting-{what}"), parts)
}

fn halves(key: &Key, input: &[&[u8]]) -> (Key, Key) {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    input.iter().for_each(|b| m.update(b));
    let h = m.finalize().into_bytes();
    (h[..32].try_into().expect("half"), h[32..].try_into().expect("half"))
}

fn seal(key: &Key, nonce: [u8; 12], aad: &[u8], msg: &[u8]) -> Vec<u8> {
    ChaCha20Poly1305::new(key.into()).encrypt(&Nonce::from(nonce), Payload { msg, aad }).expect("short enough")
}

fn open(key: &Key, nonce: [u8; 12], aad: &[u8], msg: &[u8]) -> Option<Vec<u8>> {
    ChaCha20Poly1305::new(key.into()).decrypt(&Nonce::from(nonce), Payload { msg, aad }).ok()
}

fn nonce(front: u8, count: u64) -> [u8; 12] {
    let mut n = [0; 12];
    n[0] = front;
    n[4..].copy_from_slice(&count.to_be_bytes());
    n
}

/// What the link says. It stands behind the `#`, so the server never gets it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Link {
    /// Anybody with the link comes in. It is part of the link, so that a server can't make one kind look like the other.
    pub free: bool,
    pub point: Point,
}

impl Link {
    pub fn write(&self) -> [u8; 33] {
        let mut b = [0; 33];
        b[0] = self.free as u8;
        b[1..].copy_from_slice(&self.point);
        b
    }

    pub fn read(b: &[u8]) -> Option<Link> {
        let (free, point): (u8, Point) = (*b.first()?, b.get(1..)?.try_into().ok()?);
        XOnlyPublicKey::from_slice(&point).ok()?;
        (free < 2).then_some(Link { free: free == 1, point })
    }

    /// What the server knows the meeting by.
    pub fn room(&self) -> [u8; 16] {
        tag("room", &[&self.write()])[..16].try_into().expect("16")
    }

    /// Only those with the link have it.
    fn secret(&self) -> Key {
        tag("link", &[&self.write()])
    }
}

/// What leads a meeting.
#[derive(Clone)]
pub struct Lead(SecretKey);

impl Lead {
    /// Each computer with the same root can lead it, since only the id has to be kept.
    pub fn new(root: &Key, id: &[u8; 16]) -> Lead {
        // One in 2^128 isn't a key, and then the next one is taken.
        let of = |n: u8| SecretKey::from_slice(&tag("lead", &[root, id, &[n]])).ok();
        Lead((0..=255).find_map(of).expect("one of them is a key"))
    }

    /// For a page of its own, which gets only this and not the root.
    pub fn write(&self) -> Key {
        self.0.secret_bytes()
    }

    pub fn read(b: &Key) -> Option<Lead> {
        SecretKey::from_slice(b).ok().map(Lead)
    }

    /// What the server knows those by who lead. It gets the hash of it when the meeting is opened.
    pub fn word(&self) -> Key {
        tag("word", &[&self.write()])
    }

    pub fn link(&self, free: bool) -> Link {
        Link { free, point: self.0.x_only_public_key(curve()).0.serialize() }
    }

    fn sign(&self, hash: &Key, aux: &Key) -> [u8; 64] {
        curve()
            .sign_schnorr_with_aux_rand(&Message::from_digest(*hash), &Keypair::from_secret_key(curve(), &self.0), aux)
            .serialize()
    }
}

fn signed(by: &Point, hash: &Key, signature: &[u8]) -> bool {
    let (Ok(p), Ok(s)) = (XOnlyPublicKey::from_slice(by), schnorr::Signature::from_slice(signature)) else {
        return false;
    };
    curve().verify_schnorr(&s, &Message::from_digest(*hash), &p).is_ok()
}

struct Person {
    point: Point,
    /// What I seal for them, and what they seal for me.
    to: Key,
    from: Key,
    /// The last number in each direction.
    sent: u64,
    got: u64,
    /// The keys for what they send to all, the newest last. The one before is kept for what is still on its way.
    keys: Vec<Theirs>,
}

struct Theirs {
    number: u32,
    key: Key,
    /// The last count of each stream.
    last: BTreeMap<u8, u64>,
}

struct Mine {
    number: u32,
    key: Key,
    counts: BTreeMap<u8, u64>,
}

/// What a new list did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Change {
    pub came: Vec<u8>,
    pub went: Vec<u8>,
    /// The new key, sealed for each one, by seat.
    pub gives: Vec<(u8, Vec<u8>)>,
}

/// One person's side of a meeting.
pub struct Meeting {
    link: Link,
    lead: Option<Lead>,
    secret: SecretKey,
    pub point: Point,
    /// The number of the newest list. 0 as long as there was none.
    list: u64,
    /// A later one has been heard of. Nothing may be sent until it is here.
    pub behind: bool,
    seat: Option<u8>,
    people: BTreeMap<u8, Person>,
    mine: Option<Mine>,
    next: Option<Mine>,
    keys: u32,
}

impl Meeting {
    /// `seed` is 32 random bytes that are used only here. None if they aren't a key, and then others have to be drawn.
    pub fn new(link: Link, lead: Option<Lead>, seed: &Key) -> Option<Meeting> {
        let secret = SecretKey::from_slice(seed).ok()?;
        let point = secret.x_only_public_key(curve()).0.serialize();
        let lead = lead.filter(|l| l.link(link.free) == link);
        let (people, mine, next) = Default::default();
        Some(Meeting { link, lead, secret, point, list: 0, behind: false, seat: None, people, mine, next, keys: 0 })
    }

    pub fn leads(&self) -> bool {
        self.lead.is_some()
    }

    /// See `Lead::word`.
    pub fn word(&self) -> Option<Key> {
        self.lead.as_ref().map(Lead::word)
    }

    pub fn seat(&self) -> Option<u8> {
        self.seat
    }

    /// Who is in it besides me.
    pub fn people(&self) -> impl Iterator<Item = (u8, Point)> + '_ {
        self.people.iter().map(|(seat, p)| (*seat, p.point))
    }

    // ---- coming in ----

    /// Asks to be let in, and shows that I have the link. Only those who have it too can read the name.
    pub fn knock(&self, name: &str, salt: [u8; 16]) -> Vec<u8> {
        let mut end = name.len().min(NAME);
        while !name.is_char_boundary(end) {
            end -= 1;
        }
        let key = tag("knock", &[&self.link.secret(), &self.point, &salt]);
        [&self.point[..], &salt, &seal(&key, [0; 12], &[], &name.as_bytes()[..end])].concat()
    }

    /// Who knocks, and what they call themselves. None if they don't have the link.
    pub fn heard(&self, knock: &[u8]) -> Option<(Point, String)> {
        let mut r = Reader(knock);
        let (point, salt): (Point, [u8; 16]) = (r.array()?, r.array()?);
        XOnlyPublicKey::from_slice(&point).ok()?;
        let name = open(&tag("knock", &[&self.link.secret(), &point, &salt]), [0; 12], &[], r.0)?;
        Some((point, String::from_utf8(name).ok().filter(|n| n.len() <= NAME)?))
    }

    // ---- who is in it ----

    /// The leader's new list, with me in it. `now` is the time in milliseconds, so that the numbers also go up after my page was opened
    /// again. It counts for me too only when I take it with `take_list`.
    pub fn write_list(&self, now: u64, seats: &[(u8, Point)], aux: &Key) -> Option<Vec<u8>> {
        let lead = self.lead.as_ref()?;
        if seats.is_empty() || seats.len() > SEATS {
            return None;
        }
        let mut b = now.max(self.list + 1).to_be_bytes().to_vec();
        seats.iter().for_each(|(seat, point)| b.extend([&[*seat][..], point].concat()));
        let signature = lead.sign(&self.hash_list(&b), aux);
        b.extend(signature);
        Some(b)
    }

    /// For who leads and wasn't in the meeting: the list that the others have, so that they can stay. None if it is older than `least`,
    /// which is the last one that this computer knows of.
    pub fn go_on(&mut self, list: &[u8], least: u64) -> Option<Vec<(u8, Point)>> {
        let (number, seats) = self.read_list(list).filter(|l| self.leads() && l.0 >= least.max(self.list))?;
        self.list = number;
        Some(seats.into_iter().collect())
    }

    pub fn list(&self) -> u64 {
        self.list
    }

    fn read_list(&self, list: &[u8]) -> Option<(u64, BTreeMap<u8, Point>)> {
        let (body, signature) = list.split_at_checked(list.len().checked_sub(64)?)?;
        let mut r = Reader(body);
        let number = u64::from_be_bytes(r.array()?);
        if !signed(&self.link.point, &self.hash_list(body), signature) {
            return None;
        }
        let mut seats = BTreeMap::new();
        while !r.is_empty() {
            let (seat, point): (u8, Point) = (r.byte()?, r.array()?);
            if seats.values().any(|p| *p == point) || seats.insert(seat, point).is_some() {
                return None;
            }
        }
        (seats.len() <= SEATS).then_some((number, seats))
    }

    fn hash_list(&self, body: &[u8]) -> Key {
        tag("list", &[&self.link.write(), body])
    }

    /// Takes a list if it is newer, signed by who leads, and has my own key in it. That key was made just now, so an old list can't be
    /// played to me. `fresh` is for my new key.
    pub fn take_list(&mut self, list: &[u8], fresh: &Key) -> Option<Change> {
        let (number, mut seats) = self.read_list(list).filter(|l| l.0 > self.list)?;
        let mine = seats.iter().find(|s| *s.1 == self.point).map(|s| *s.0);
        let Some(mine) = mine else {
            // I was in it and am out. A list that never had me says nothing to me.
            if self.seat.is_some() {
                self.list = number;
                self.out();
            }
            return None;
        };
        seats.remove(&mine);
        // Somebody with a point that isn't on the curve is left out, and stops nobody else.
        let fresh_people: Vec<_> =
            seats.iter().filter(|(s, p)| self.people.get(s).is_none_or(|o| o.point != **p)).collect();
        let fresh_people: Vec<(u8, Person)> =
            fresh_people.into_iter().filter_map(|(s, p)| Some((*s, self.meet(p)?))).collect();
        (self.list, self.seat, self.behind) = (number, Some(mine), false);
        let went: Vec<u8> =
            self.people.iter().filter(|(s, o)| seats.get(s) != Some(&o.point)).map(|(s, _)| *s).collect();
        went.iter().for_each(|s| _ = self.people.remove(s));
        let came: Vec<u8> = fresh_people.iter().map(|p| p.0).collect();
        self.people.extend(fresh_people);
        let gives = if came.is_empty() && went.is_empty() && self.mine.is_some() {
            vec![]
        } else {
            self.renew(fresh, !went.is_empty())
        };
        Some(Change { came, went, gives })
    }

    /// Where anybody with the link comes in, whoever shows that they have it is in, as long as the leader hasn't signed a list.
    pub fn came(&mut self, my_seat: u8, seat: u8, point: Point, fresh: &Key) -> Option<Change> {
        let known = self.people.values().any(|p| p.point == point) || point == self.point;
        if !self.link.free || self.list > 0 || known || seat == my_seat || self.people.len() + 2 > SEATS {
            return None;
        }
        let p = self.meet(&point)?;
        self.seat = Some(my_seat);
        let went = self.people.insert(seat, p).map(|_| seat); // the server has given the seat to somebody else
        Some(Change { came: vec![seat], went: went.into_iter().collect(), gives: self.renew(fresh, went.is_some()) })
    }

    /// Somebody left. Who is on the list stays on it, and can come back with the same key, but gets nothing until then.
    pub fn left(&mut self, seat: u8, fresh: &Key) -> Option<Change> {
        if self.link.free && self.list == 0 {
            self.people.remove(&seat)?;
            return Some(Change { came: vec![], went: vec![seat], gives: self.renew(fresh, true) });
        }
        None
    }

    fn out(&mut self) {
        (self.seat, self.mine, self.next) = (None, None, None);
        self.people.clear();
    }

    /// The keys with somebody. Whoever records all of it and breaks the curve one day still needs the link.
    fn meet(&self, point: &Point) -> Option<Person> {
        let p = PublicKey::from_x_only_public_key(XOnlyPublicKey::from_slice(point).ok()?, Parity::Even);
        let shared = ecdh::shared_secret_point(&p, &self.secret);
        let first = self.point < *point;
        let (a, b) = if first { (&self.point, point) } else { (point, &self.point) };
        let (x, y) = halves(&self.link.secret(), &[b"meeting", &shared[..32], a, b]);
        let (to, from) = if first { (x, y) } else { (y, x) };
        Some(Person { point: *point, to, from, sent: 0, got: 0, keys: vec![] })
    }

    // ---- between two ----

    fn seal_for(&mut self, seat: u8, what: u8, plain: &[u8]) -> Option<Vec<u8>> {
        let p = self.people.get_mut(&seat)?;
        p.sent += 1;
        Some([&p.sent.to_be_bytes()[..], &seal(&p.to, nonce(what, p.sent), &[], plain)].concat())
    }

    fn open_from(&mut self, seat: u8, what: u8, b: &[u8]) -> Option<Vec<u8>> {
        let p = self.people.get_mut(&seat)?;
        let (count, sealed) = b.split_first_chunk::<8>()?;
        let count = u64::from_be_bytes(*count);
        let plain = open(&p.from, nonce(what, count), &[], sealed).filter(|_| count > p.got)?;
        p.got = count;
        Some(plain)
    }

    /// A new key for what I send to all, sealed for each. If somebody has gone it is used at once, otherwise after `switch`.
    fn renew(&mut self, fresh: &Key, now: bool) -> Vec<(u8, Vec<u8>)> {
        self.keys += 1;
        // What was drawn is mixed with what is mine, so that a weak draw alone gives nothing away.
        let key = tag("sender", &[fresh, &self.secret.secret_bytes(), &self.keys.to_be_bytes()]);
        self.next = Some(Mine { number: self.keys, key, counts: BTreeMap::new() });
        if now || self.mine.is_none() {
            self.switch();
        }
        let plain = [&self.keys.to_be_bytes()[..], &key].concat();
        let seats: Vec<u8> = self.people.keys().copied().collect();
        seats.into_iter().filter_map(|s| Some((s, self.seal_for(s, 1, &plain)?))).collect()
    }

    /// My keys once more, for somebody who lost the connection and may have missed one.
    pub fn give_again(&mut self, seat: u8) -> Vec<Vec<u8>> {
        let keys = [&self.mine, &self.next].map(|m| m.as_ref().map(|m| [&m.number.to_be_bytes()[..], &m.key].concat()));
        keys.into_iter().flatten().filter_map(|k| self.seal_for(seat, 1, &k)).collect()
    }

    /// From now on the new key is used. A second after it was given, everybody has it.
    pub fn switch(&mut self) {
        if let Some(n) = self.next.take() {
            self.mine = Some(n);
        }
    }

    /// The key somebody gave me.
    pub fn take_give(&mut self, seat: u8, b: &[u8]) -> bool {
        let Some(plain) = self.open_from(seat, 1, b) else { return false };
        let mut r = Reader(&plain);
        let (Some(number), Some(key)) = (r.array().map(u32::from_be_bytes), r.array()) else { return false };
        let p = self.people.get_mut(&seat).expect("it was just used");
        if p.keys.last().is_some_and(|k| k.number >= number) {
            return false;
        }
        p.keys.push(Theirs { number, key, last: BTreeMap::new() });
        if p.keys.len() > 2 {
            p.keys.remove(0);
        }
        true
    }

    /// Lets somebody lead the meeting too. They can do so each time it meets again.
    pub fn hand_over(&mut self, seat: u8) -> Option<Vec<u8>> {
        let lead = self.lead.as_ref()?.0.secret_bytes();
        self.seal_for(seat, 2, &lead)
    }

    pub fn take_over(&mut self, seat: u8, b: &[u8]) -> bool {
        let lead = self.open_from(seat, 2, b).and_then(|b| SecretKey::from_slice(&b).ok()).map(Lead);
        let lead = lead.filter(|l| l.link(self.link.free) == self.link);
        let is = lead.is_some();
        self.lead = lead.or(self.lead.take());
        is
    }

    // ---- to all ----

    /// Seals what goes to all. The stream and what the server gets to know about this part are covered by the seal.
    pub fn seal(&mut self, stream: u8, flags: u8, plain: &[u8]) -> Option<Vec<u8>> {
        let me = self.mine.as_mut().filter(|_| !self.behind)?;
        let count = me.counts.entry(stream).or_default();
        *count += 1;
        let head = [&me.number.to_be_bytes()[..], &count.to_be_bytes()].concat();
        Some([&head[..], &seal(&me.key, nonce(stream, *count), &[flags], plain)].concat())
    }

    /// Opens what somebody sent to all. None also if it came before.
    pub fn open(&mut self, seat: u8, stream: u8, flags: u8, b: &[u8]) -> Option<Vec<u8>> {
        let mut r = Reader(b);
        let (number, count) = (u32::from_be_bytes(r.array()?), u64::from_be_bytes(r.array()?));
        let k = self.people.get_mut(&seat)?.keys.iter_mut().find(|k| k.number == number)?;
        let last = k.last.get(&stream).copied().unwrap_or(0);
        let plain = open(&k.key, nonce(stream, count), &[flags], r.0).filter(|_| count > last)?;
        k.last.insert(stream, count);
        Some(plain)
    }

    // ---- so that no list is kept from somebody ----

    /// The leader says every few seconds which list is the newest.
    pub fn beat(&self, aux: &Key) -> Option<Vec<u8>> {
        let number = self.list.to_be_bytes();
        let signature = self.lead.as_ref()?.sign(&tag("beat", &[&self.link.write(), &number]), aux);
        Some([&number[..], &signature].concat())
    }

    /// False if it isn't from the leader. If there is a list that I don't have, I say nothing more until it is here.
    pub fn take_beat(&mut self, b: &[u8]) -> bool {
        let Some((number, signature)) = b.split_first_chunk::<8>() else { return false };
        if !signed(&self.link.point, &tag("beat", &[&self.link.write(), number]), signature) {
            return false;
        }
        self.behind |= u64::from_be_bytes(*number) > self.list;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(n: u8) -> Key {
        th("test", &[&[n]])
    }

    fn some(n: usize, free: bool) -> (Lead, Vec<Meeting>) {
        let lead = Lead::new(&k(1), &[2; 16]);
        let one = |i: usize| Meeting::new(lead.link(free), (i == 0).then(|| lead.clone()), &k(50 + i as u8)).unwrap();
        let all = (0..n).map(one).collect();
        (lead, all)
    }

    /// Gives a list to all of them, and the keys to each other.
    fn tell(all: &mut [Meeting], list: &[u8], fresh: u8) -> Vec<Option<Change>> {
        let changes: Vec<_> = all.iter_mut().enumerate().map(|(i, m)| m.take_list(list, &k(fresh + i as u8))).collect();
        for (i, c) in changes.iter().enumerate() {
            let Some(from) = all[i].seat() else { continue };
            for (seat, give) in c.iter().flat_map(|c| &c.gives) {
                let to = all.iter_mut().find(|m| m.seat() == Some(*seat)).unwrap();
                assert!(to.take_give(from, give));
            }
        }
        changes
    }

    fn seats(all: &[Meeting]) -> Vec<(u8, Point)> {
        all.iter().enumerate().map(|(i, m)| (i as u8, m.point)).collect()
    }

    #[test]
    fn link() {
        let (lead, _) = some(1, false);
        let (a, b) = (lead.link(false), lead.link(true));
        assert_eq!(Link::read(&a.write()), Some(a));
        assert_eq!(Link::read(&b.write()), Some(b));
        assert_ne!(a.room(), b.room(), "one kind can't be made to look like the other");
        assert_eq!(Lead::new(&k(1), &[2; 16]).link(false), a, "each computer of the leader has the same");
        assert_ne!(Lead::new(&k(1), &[3; 16]).link(false), a);
        for bad in [&[][..], &[0; 33], &[2; 33], &a.write()[..32], &[&a.write()[..], &[0]].concat()] {
            assert_eq!(Link::read(bad), None);
        }
    }

    #[test]
    fn knocking() {
        let (_, all) = some(2, false);
        let knock = all[1].knock("Sam", [7; 16]);
        assert_eq!(all[0].heard(&knock), Some((all[1].point, "Sam".into())));
        let long = "é".repeat(200);
        assert_eq!(all[0].heard(&all[1].knock(&long, [7; 16])).unwrap().1, "é".repeat(NAME / 2));
        for i in 0..knock.len() {
            let mut bad = knock.clone();
            bad[i] ^= 1;
            assert_eq!(all[0].heard(&bad), None, "{i}");
            assert_eq!(all[0].heard(&knock[..i]), None);
        }
        // Somebody without the link can't say anything, and can't read the name.
        let other = Meeting::new(Lead::new(&k(9), &[2; 16]).link(false), None, &k(8)).unwrap();
        assert_eq!(other.heard(&knock), None);
        assert_eq!(all[0].heard(&other.knock("Sam", [7; 16])), None);
    }

    #[test]
    fn all_hear_each_other() {
        let (_, mut all) = some(SEATS, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        for c in tell(&mut all, &list, 100) {
            assert_eq!(c.unwrap().came.len(), SEATS - 1);
        }
        for i in 0..SEATS {
            for stream in 0..5 {
                let b = all[i].seal(stream, 1, b"hello").unwrap();
                for j in (0..SEATS).filter(|j| *j != i) {
                    assert_eq!(all[j].open(i as u8, stream, 1, &b).unwrap(), b"hello");
                    assert_eq!(all[j].open(i as u8, stream, 1, &b), None, "it came before");
                }
            }
        }
    }

    #[test]
    fn what_the_server_changes_is_noticed() {
        let (_, mut all) = some(3, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        tell(&mut all, &list, 100);
        let b = all[0].seal(2, 1, b"picture").unwrap();
        assert_eq!(all[1].open(0, 1, 1, &b), None, "another stream");
        assert_eq!(all[1].open(0, 2, 0, &b), None, "other flags");
        assert_eq!(all[1].open(2, 2, 1, &b), None, "from somebody else");
        assert_eq!(all[1].open(7, 2, 1, &b), None, "from nobody");
        for i in 0..b.len() {
            let mut bad = b.clone();
            bad[i] ^= 1;
            assert_eq!(all[1].open(0, 2, 1, &bad), None, "{i}");
            assert_eq!(all[1].open(0, 2, 1, &b[..i]), None);
        }
        assert_eq!(all[1].open(0, 2, 1, &b).unwrap(), b"picture", "and none of that has spoiled it");
        let later = all[0].seal(2, 1, b"b").unwrap();
        let latest = all[0].seal(2, 1, b"c").unwrap();
        assert!(all[1].open(0, 2, 1, &latest).is_some() && all[1].open(0, 2, 1, &later).is_none(), "never backwards");
    }

    #[test]
    fn lists() {
        let (_, mut all) = some(3, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        for i in 0..list.len() {
            let mut bad = list.clone();
            bad[i] ^= 1;
            assert_eq!(all[1].take_list(&bad, &k(9)), None, "{i}");
            assert_eq!(all[1].take_list(&list[..i], &k(9)), None);
        }
        assert_eq!(all[1].write_list(1000, &[(0, k(1))], &k(3)), None, "only who leads can");
        tell(&mut all, &list, 100);
        assert_eq!(all[1].take_list(&list, &k(9)), None, "the same again");
        // Somebody who comes later isn't in the old list, so it says nothing to them.
        let (_, mut more) = some(4, false);
        let mut new = more.pop().unwrap();
        assert_eq!(new.take_list(&list, &k(9)), None);
        assert_eq!(new.seat(), None);
        assert!(new.seal(0, 0, b"x").is_none());
        // The same person or seat twice, and too many.
        let p = all[1].point;
        for bad in [vec![(0, all[0].point), (1, p), (2, p)], vec![(0, all[0].point), (1, p), (1, k(1))]] {
            let bad = all[0].write_list(2000, &bad, &k(3)).unwrap();
            assert_eq!(all[1].take_list(&bad, &k(9)), None);
        }
        assert_eq!(all[0].write_list(2000, &[(0, p); SEATS + 1], &k(3)), None);
        // The numbers go up also if the clock went back.
        let back = all[0].write_list(5, &seats(&all), &k(3)).unwrap();
        assert!(all[1].take_list(&back, &k(9)).is_some());
        // A seat with something that isn't a key stops nobody.
        let odd = [seats(&all), vec![(5, [0xff; 32])]].concat();
        let odd = all[0].write_list(3000, &odd, &k(3)).unwrap();
        assert_eq!(all[1].take_list(&odd, &k(9)).unwrap().came, []);
    }

    #[test]
    fn who_is_removed_hears_nothing_more() {
        let (_, mut all) = some(3, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        tell(&mut all, &list, 100);
        let before = all[1].seal(0, 0, b"before").unwrap();
        let without = [seats(&all)[0], seats(&all)[1]];
        let list = all[0].write_list(2000, &without, &k(3)).unwrap();
        let changes = tell(&mut all, &list, 110);
        assert_eq!(changes[1].as_ref().unwrap().went, [2]);
        assert_eq!(changes[1].as_ref().unwrap().gives.len(), 1);
        assert_eq!((all[2].seat(), all[2].people().count()), (None, 0), "they know that they are out");
        assert!(all[2].seal(0, 0, b"x").is_none());
        let after = all[1].seal(0, 0, b"after").unwrap();
        assert_eq!(all[0].open(1, 0, 0, &before).unwrap(), b"before", "what was on its way still arrives");
        assert_eq!(all[0].open(1, 0, 0, &after).unwrap(), b"after");
        // Also with all the keys that they had.
        let (_, mut again) = some(3, false);
        let list = again[0].write_list(1000, &seats(&again), &k(3)).unwrap();
        tell(&mut again, &list, 100);
        assert_eq!(again[2].open(1, 0, 0, &before).unwrap(), b"before");
        assert_eq!(again[2].open(1, 0, 0, &after), None);
    }

    #[test]
    fn who_comes_later_hears_nothing_from_before() {
        let (_, mut all) = some(3, false);
        let two = seats(&all)[..2].to_vec();
        let list = all[0].write_list(1000, &two, &k(3)).unwrap();
        tell(&mut all, &list, 100);
        let before = all[0].seal(0, 0, b"before").unwrap();
        let list = all[0].write_list(2000, &seats(&all), &k(3)).unwrap();
        tell(&mut all, &list, 110);
        // Until everybody has the new key the old one is used, which the others have.
        let between = all[0].seal(0, 0, b"between").unwrap();
        assert_eq!(all[2].open(0, 0, 0, &before), None);
        assert_eq!(all[2].open(0, 0, 0, &between), None);
        assert_eq!(all[1].open(0, 0, 0, &between).unwrap(), b"between");
        all[0].switch();
        let after = all[0].seal(0, 0, b"after").unwrap();
        for to in [1, 2] {
            assert_eq!(all[to].open(0, 0, 0, &after).unwrap(), b"after");
        }
        // Somebody whose page was opened again has another key, and the old one is out.
        let mut new = Meeting::new(all[0].link, None, &k(77)).unwrap();
        let list = all[0].write_list(3000, &[seats(&all)[0], (1, new.point)], &k(3)).unwrap();
        let c = all[0].take_list(&list, &k(4)).unwrap();
        assert_eq!((c.came, c.went), (vec![1], vec![1, 2]));
        assert!(new.take_list(&list, &k(5)).is_some() && new.take_give(0, &c.gives[0].1));
        assert_eq!(new.open(0, 0, 0, &all[0].seal(0, 0, b"x").unwrap()).unwrap(), b"x");
    }

    #[test]
    fn a_list_that_is_kept_back() {
        let (_, mut all) = some(3, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        tell(&mut all, &list, 100);
        let beat = all[0].beat(&k(3)).unwrap();
        assert!(all[1].take_beat(&beat) && !all[1].behind);
        let newer = all[0].write_list(2000, &seats(&all)[..2], &k(3)).unwrap();
        all[0].take_list(&newer, &k(4)).unwrap();
        let beat = all[0].beat(&k(3)).unwrap();
        for i in 0..beat.len() {
            let mut bad = beat.clone();
            bad[i] ^= 1;
            assert!(!all[1].take_beat(&bad) && !all[1].behind, "{i}");
        }
        assert!(all[1].take_beat(&beat) && all[1].behind);
        assert!(all[1].seal(0, 0, b"x").is_none(), "nothing goes to whoever was removed");
        assert!(all[1].take_list(&newer, &k(5)).is_some());
        assert!(all[1].seal(0, 0, b"x").is_some());
        assert_eq!(all[1].beat(&k(3)), None);
    }

    #[test]
    fn free_for_all_with_the_link() {
        let (_, mut all) = some(3, true);
        for a in 0..3 {
            for b in (0..3).filter(|b| *b != a) {
                let (point, _) = all[a].heard(&all[b].knock("Sam", [b as u8; 16])).unwrap();
                let c = all[a].came(a as u8, b as u8, point, &k(20 + a as u8)).unwrap();
                assert_eq!(all[a].came(a as u8, 9, point, &k(3)), None, "only once");
                all[a].switch();
                for (seat, give) in c.gives {
                    _ = all[seat as usize].take_give(a as u8, &give);
                }
            }
        }
        // The last one that each gave is there, whoever came first.
        let gives: Vec<_> = (0..3u8).map(|i| (i, all[i as usize].left(8, &k(3)))).collect();
        assert!(gives.iter().all(|g| g.1.is_none()));
        let c = all[0].left(2, &k(30)).unwrap();
        assert_eq!((c.went, c.gives.len()), (vec![2], 1));
        assert!(all[1].take_give(0, &c.gives[0].1));
        let b = all[0].seal(0, 0, b"x").unwrap();
        assert_eq!(all[1].open(0, 0, 0, &b).unwrap(), b"x");
        assert_eq!(all[2].open(0, 0, 0, &b), None);
        // After the leader has signed a list only that counts.
        let list = all[0].write_list(1000, &seats(&all)[..2], &k(3)).unwrap();
        assert_eq!(all[1].take_list(&list, &k(5)).unwrap().went, [2]);
        let p = all[2].point;
        assert_eq!(all[1].came(1, 2, p, &k(6)), None);
        // And with the other kind of link nobody comes in like this.
        let (_, mut shut) = some(2, false);
        let p = shut[1].point;
        assert_eq!(shut[0].came(0, 1, p, &k(6)), None);
    }

    #[test]
    fn somebody_else_leads_too() {
        let (_, mut all) = some(3, false);
        let list = all[0].write_list(1000, &seats(&all), &k(3)).unwrap();
        tell(&mut all, &list, 100);
        let b = all[0].hand_over(1).unwrap();
        assert!(!all[2].take_over(0, &b) && !all[2].leads(), "it is only for one");
        assert!(!all[1].take_give(0, &b), "and isn't taken for a key");
        assert!(all[1].take_over(0, &b) && all[1].leads());
        assert!(!all[1].take_over(0, &b), "only once");
        let list = all[1].write_list(2000, &seats(&all)[..2], &k(3)).unwrap();
        assert_eq!(all[0].take_list(&list, &k(4)).unwrap().went, [2]);
        assert!(all[2].hand_over(1).is_none());
        // Who leads and comes back with a new page finds the others there, and goes on from their list.
        let mut new = Meeting::new(all[0].link, Lead::read(&Lead::new(&k(1), &[2; 16]).write()), &k(60)).unwrap();
        assert_eq!(new.go_on(&list, 2001), None, "an older one than this computer knows");
        assert_eq!(all[1].go_on(&list[1..], 0), None);
        let mut seats = new.go_on(&list, 2000).unwrap();
        assert_eq!(seats, [(0, all[0].point), (1, all[1].point)]);
        seats[0].1 = new.point;
        let list = new.write_list(5, &seats, &k(3)).unwrap();
        assert_eq!(new.take_list(&list, &k(4)).unwrap().came, [1]);
        let c = all[1].take_list(&list, &k(5)).unwrap();
        assert_eq!((c.came, c.went), (vec![0], vec![0, 2]));
        // A key that got lost comes once more.
        assert!(new.open(1, 0, 0, &all[1].seal(0, 0, b"x").unwrap()).is_none());
        let again = all[1].give_again(0);
        assert!(again.len() == 1 && new.take_give(1, &again[0]));
        assert!(new.open(1, 0, 0, &all[1].seal(0, 0, b"x").unwrap()).is_some());
        assert!(!all[2].leads() && all[2].go_on(&list, 0).is_none());
        // Somebody who has another meeting's key doesn't lead this one.
        let other = Meeting::new(all[0].link, Some(Lead::new(&k(9), &[9; 16])), &k(8)).unwrap();
        assert!(!other.leads());
    }
}
