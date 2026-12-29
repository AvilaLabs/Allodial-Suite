//! The keys of one call, and the seal around each packet.
//!
//! The secret comes through the conversation, so only the two phones of it have it. Each side adds a key pair that lives only as long as the
//! call, so nobody can open a recorded call later, not even with the secret. This is the pattern NNpsk0 of Noise.

use crate::Random;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use hmac::{Hmac, Mac};
use secp256k1::{ecdh, All, Parity, PublicKey, Secp256k1, SecretKey, XOnlyPublicKey};
use sha2::Sha512;
use std::collections::VecDeque;
use std::sync::OnceLock;
use suite_core::crypto::{th, Key};

pub type Point = [u8; 32];
pub type CallId = [u8; 16];

/// What a packet has besides its body: four bytes for the number, and the seal.
pub const AROUND: usize = 4 + 16;
/// So many packets have one key.
const EPOCH: u32 = 4096;
/// How far ahead a packet may be. Whoever sends rubbish gets no more work out of us than this.
const AHEAD: u32 = 4;
/// Packets that are further behind than this are dropped.
const WINDOW: u32 = 4096;
/// The first words of the one who is called. They are as long as a packet with a voice in it.
pub const JOIN: usize = 24 + 84 + 16;

fn curve() -> &'static Secp256k1<All> {
    static CURVE: OnceLock<Secp256k1<All>> = OnceLock::new();
    CURVE.get_or_init(Secp256k1::new)
}

fn hash(what: &str, parts: &[&[u8]]) -> Key {
    th(&format!("allodial-suite/v0/calls/{what}"), parts)
}

fn halves(key: &Key, input: &[u8]) -> (Key, Key) {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    m.update(input);
    let h = m.finalize().into_bytes();
    (h[..32].try_into().expect("half"), h[32..].try_into().expect("half"))
}

pub(crate) fn seal(key: &Key, number: u64, plain: &[u8]) -> Vec<u8> {
    ChaCha20Poly1305::new(key.into()).encrypt(&nonce(number), plain).expect("short enough")
}

pub(crate) fn open(key: &Key, number: u64, sealed: &[u8]) -> Option<Vec<u8>> {
    ChaCha20Poly1305::new(key.into()).decrypt(&nonce(number), sealed).ok()
}

fn nonce(number: u64) -> Nonce {
    let mut n = [0; 12];
    n[4..].copy_from_slice(&number.to_be_bytes());
    n.into()
}

/// A key pair for one call.
pub struct Once {
    secret: SecretKey,
    pub point: Point,
}

impl Once {
    pub fn new(random: Random) -> Once {
        loop {
            let mut b = [0; 32];
            random(&mut b);
            if let Ok(secret) = SecretKey::from_slice(&b) {
                return Once { secret, point: secret.x_only_public_key(curve()).0.serialize() };
            }
        }
    }

    fn shared(&self, theirs: &Point) -> Option<Key> {
        let p = PublicKey::from_x_only_public_key(XOnlyPublicKey::from_slice(theirs).ok()?, Parity::Even);
        ecdh::shared_secret_point(&p, &self.secret)[..32].try_into().ok()
    }
}

/// What the caller sends through the conversation.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Ring {
    pub call: CallId,
    pub secret: Key,
    pub point: Point,
}

impl Ring {
    pub fn new(once: &Once, random: Random) -> Ring {
        let (mut call, mut secret) = ([0; 16], [0; 32]);
        random(&mut call);
        random(&mut secret);
        Ring { call, secret, point: once.point }
    }

    pub fn write(&self) -> [u8; 80] {
        [&self.call[..], &self.secret, &self.point].concat().try_into().expect("80")
    }

    pub fn read(b: &[u8; 80]) -> Ring {
        let part = |from: usize, to: usize| &b[from..to];
        let whole = "the lengths fit";
        Ring {
            call: part(0, 16).try_into().expect(whole),
            secret: part(16, 48).try_into().expect(whole),
            point: part(48, 80).try_into().expect(whole),
        }
    }

    fn base(&self) -> Key {
        hash("base", &[&self.secret, &self.call, &self.point])
    }

    /// The name under which both meet at the host. It tells the host nothing else.
    pub fn room(&self) -> [u8; 16] {
        hash("room", &[&self.base()])[..16].try_into().expect("16")
    }

    /// The first words of the one who is called.
    pub fn join(&self, once: &Once, random: Random) -> Vec<u8> {
        let mut salt = [0; 24];
        random(&mut salt);
        let mut plain = once.point.to_vec();
        plain.resize(JOIN - 24 - 16, 0);
        [&salt[..], &seal(&hash("join", &[&self.base(), &salt]), 0, &plain)].concat()
    }

    /// The key of the one who is called, if these are their first words.
    pub fn joined(&self, words: &[u8]) -> Option<Point> {
        if words.len() != JOIN {
            return None;
        }
        let (salt, sealed) = words.split_at(24);
        open(&hash("join", &[&self.base(), salt]), 0, sealed)?[..32].try_into().ok()
    }

    /// The keys of both directions. `called` is the key of the one who was called.
    pub fn ends(&self, once: &Once, called: &Point) -> Option<Ends> {
        let caller = once.point == self.point;
        let shared = once.shared(if caller { called } else { &self.point })?;
        let root = hash("root", &[&halves(&self.base(), &shared).0, &self.point, called]);
        let of = |way: u8| hash("row", &[&root, &[way]]);
        let (there, back) = (of(0), of(1));
        let (send, hear) = if caller { (there, back) } else { (back, there) };
        Some(Ends { send: Send::new(send), hear: Hear::new(hear) })
    }
}

/// Covers the number of a packet with a hash of its seal, so that nobody on the way can count.
fn mask(head: &Key, sealed: &[u8]) -> [u8; 4] {
    hash("mask", &[head, &sealed[sealed.len() - 16..]])[..4].try_into().expect("four")
}

fn xor(a: [u8; 4], b: [u8; 4]) -> [u8; 4] {
    std::array::from_fn(|i| a[i] ^ b[i])
}

struct Send {
    chain: Key,
    key: Key,
    head: Key,
    next: u32,
}

struct Hear {
    /// For the epoch after the newest one in `keys`.
    chain: Key,
    keys: VecDeque<(u32, Key)>,
    head: Key,
    /// The highest number that came, and which of those before it did.
    newest: Option<u32>,
    seen: Vec<u64>,
}

impl Send {
    fn new(row: Key) -> Send {
        let (chain, key) = halves(&row, &[1]);
        Send { chain, key, head: hash("head", &[&row]), next: 0 }
    }
}

impl Hear {
    fn new(row: Key) -> Hear {
        let (chain, key) = halves(&row, &[1]);
        let seen = vec![0; WINDOW as usize / 64];
        Hear { chain, keys: VecDeque::from([(0, key)]), head: hash("head", &[&row]), newest: None, seen }
    }

    fn is_new(&self, n: u32) -> bool {
        match self.newest {
            Some(m) if n <= m => m - n < WINDOW && self.seen[(n % WINDOW / 64) as usize] >> (n % 64) & 1 == 0,
            _ => true,
        }
    }

    fn mark(&mut self, n: u32) {
        let from = self.newest.map_or(0, |m| m.saturating_add(1));
        if self.newest.is_none_or(|m| n > m) {
            for k in from.max(n.saturating_sub(WINDOW - 1))..=n {
                self.seen[(k % WINDOW / 64) as usize] &= !(1 << (k % 64));
            }
            self.newest = Some(n);
        }
        self.seen[(n % WINDOW / 64) as usize] |= 1 << (n % 64);
    }
}

/// One end of a call.
pub struct Ends {
    send: Send,
    hear: Hear,
}

impl Ends {
    /// The number that the next packet gets.
    pub fn next(&self) -> u32 {
        self.send.next
    }

    pub fn seal(&mut self, body: &[u8]) -> Vec<u8> {
        let s = &mut self.send;
        let n = s.next;
        // There are enough numbers for a month at a thousand packets a second.
        s.next = n.checked_add(1).expect("no call is that long");
        if n > 0 && n.is_multiple_of(EPOCH) {
            (s.chain, s.key) = halves(&s.chain, &[1]);
        }
        let sealed = seal(&s.key, n.into(), body);
        [&xor(n.to_be_bytes(), mask(&s.head, &sealed))[..], &sealed].concat()
    }

    /// The number and the body, once for each packet.
    pub fn open(&mut self, packet: &[u8]) -> Option<(u32, Vec<u8>)> {
        if packet.len() < AROUND {
            return None;
        }
        let h = &mut self.hear;
        let (number, sealed) = packet.split_first_chunk::<4>()?;
        let n = u32::from_be_bytes(xor(*number, mask(&h.head, sealed)));
        if !h.is_new(n) {
            return None;
        }
        let (epoch, newest) = (n / EPOCH, h.keys.back()?.0);
        let body = if epoch <= newest {
            open(&h.keys.iter().find(|k| k.0 == epoch)?.1, n.into(), sealed)?
        } else {
            if epoch - newest > AHEAD {
                return None;
            }
            let (mut chain, mut keys) = (h.chain, vec![]);
            for e in newest + 1..=epoch {
                let (next, key) = halves(&chain, &[1]);
                chain = next;
                keys.push((e, key));
            }
            // Nothing changes before it is certain that the packet is real.
            let body = open(&keys.last()?.1, n.into(), sealed)?;
            h.chain = chain;
            h.keys.extend(keys);
            while h.keys.len() > 2 {
                h.keys.pop_front();
            }
            body
        };
        h.mark(n);
        Some((n, body))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn dice(mut n: u64) -> impl FnMut(&mut [u8]) {
        move |b| {
            for x in b.chunks_mut(32) {
                n += 1;
                x.copy_from_slice(&th("test", &[&n.to_be_bytes()])[..x.len()]);
            }
        }
    }

    pub fn both(seed: u64) -> (Ends, Ends) {
        let mut r = dice(seed);
        let (a, b) = (Once::new(&mut r), Once::new(&mut r));
        let ring = Ring::new(&a, &mut r);
        let called = ring.joined(&ring.join(&b, &mut r)).unwrap();
        (ring.ends(&a, &called).unwrap(), ring.ends(&b, &b.point).unwrap())
    }

    #[test]
    fn both_understand_each_other() {
        let (mut a, mut b) = both(1);
        for i in 0..10_000u32 {
            let m = i.to_be_bytes();
            let (p, q) = (a.seal(&m), b.seal(&m));
            // Half of them get lost, and after a while a long row.
            if i % 2 == 0 && !(5000..9000).contains(&i) {
                assert_eq!(b.open(&p).unwrap(), (i, m.to_vec()));
                assert_eq!(a.open(&q).unwrap(), (i, m.to_vec()));
                assert!(b.open(&p).is_none(), "twice");
                assert!(b.open(&q).is_none(), "one's own");
            }
        }
    }

    #[test]
    fn late_ones_count_once_and_old_ones_not_at_all() {
        let (mut a, mut b) = both(2);
        let all: Vec<_> = (0..9000u32).map(|_| a.seal(b"x")).collect();
        for i in (0..9000usize).step_by(3) {
            assert!(b.open(&all[i]).is_some());
        }
        assert!(b.open(&all[8000]).is_some() && b.open(&all[8000]).is_none());
        assert!(b.open(&all[4900]).is_none(), "outside of the window");
        assert!(b.open(&all[8998]).is_some());
    }

    #[test]
    fn nothing_can_be_changed() {
        let (mut a, mut b) = both(3);
        let p = a.seal(b"something");
        for i in 0..p.len() {
            let mut q = p.clone();
            q[i] ^= 1;
            assert!(b.open(&q).is_none());
        }
        for len in 0..p.len() {
            assert!(b.open(&p[..len]).is_none());
        }
        assert!(b.open(&p).is_some());
    }

    #[test]
    fn nobody_else_gets_in() {
        let mut r = dice(4);
        let (a, b, eve) = (Once::new(&mut r), Once::new(&mut r), Once::new(&mut r));
        let ring = Ring::new(&a, &mut r);
        let other = Ring { secret: [7; 32], ..ring.clone() };
        assert!(ring.joined(&other.join(&eve, &mut r)).is_none());
        let mut words = ring.join(&b, &mut r);
        words[30] ^= 1;
        assert!(ring.joined(&words).is_none());
        // Somebody who learns the secret later still lacks both keys.
        let (mut x, mut y) = (ring.ends(&a, &b.point).unwrap(), ring.ends(&eve, &b.point).unwrap());
        assert!(y.open(&x.seal(b"hello")).is_none());
        // A point that isn't on the curve.
        assert!(ring.ends(&a, &[0xff; 32]).is_none());
    }
}
