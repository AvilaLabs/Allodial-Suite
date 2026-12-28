//! First words between two programs, each in one block.
//!
//! An answer to an invitation is the pattern IX of the Noise framework (Perrin, revision 34) with the invitation's
//! secret mixed in first, which Noise calls IXpsk0. The one who invited sent `e, s` in the invitation, and the answer is
//! `e, ee, se, s, es`.
//!
//! A later hello, from a new phone or after a session was lost, is IKpsk0: `e, es, s, ss`. Both know each other's keys by then.
//! The other half of that pattern, `e, ee, se`, is the first turn of the ratchet.
//!
//! In place of Noise's own functions there is secp256k1 with x only points, HMAC-SHA512 cut in halves, tagged SHA-256 for the
//! running hash, and ChaCha20-Poly1305. A salt in front of the block goes in first, so nothing is sealed twice with one key.

use crate::ratchet::{Ratchet, Start, Tag, SALT};
use crate::seal::{halves, hash, open, pad, seal, unpad, Key, Pair, Point, Random};
use suite_core::crypto::BLOCK;

const REST: usize = BLOCK - 16 - SALT - 48 - 48 - 16;
/// What fits in it besides the keys.
pub const ROOM: usize = REST - 2 - 32;

/// The running state of an exchange: Noise's chaining key and hash.
struct Running {
    chain: Key,
    hash: Key,
}

impl Running {
    fn new(pattern: &str, with: &[&[u8]], secret: &Key, block: &[u8]) -> (Running, Key) {
        let mut r = Running { chain: hash("hello-chain", &[pattern.as_bytes()]), hash: hash("hello-hash", with) };
        r.hash = hash("hello-hash", &[&r.hash, block]);
        r.mix(secret);
        let key = r.mix(block);
        (r, key)
    }

    fn mix(&mut self, what: &[u8]) -> Key {
        let (chain, key) = halves(&self.chain, what);
        self.chain = chain;
        key
    }

    fn seal(&mut self, key: &Key, plain: &[u8]) -> Vec<u8> {
        let s = seal(key, &self.hash, plain);
        self.hash = hash("hello-hash", &[&self.hash, &s]);
        s
    }

    fn open(&mut self, key: &Key, sealed: &[u8]) -> Option<Vec<u8>> {
        let p = open(key, &self.hash, sealed)?;
        self.hash = hash("hello-hash", &[&self.hash, sealed]);
        Some(p)
    }

    /// What both have at the end.
    fn end(self) -> Agreed {
        let of = |what: &str| hash(what, &[&self.chain, &self.hash]);
        let start = Start { root: of("first-root"), heads: [of("first-head-0"), of("first-head-1")] };
        Agreed { start, pair: of("pair"), words: of("words") }
    }
}

pub struct Agreed {
    pub start: Start,
    /// For an answer to an invitation: the secret these two share from now on. It goes into every later hello.
    pub pair: Key,
    /// Goes into the words that are compared.
    pub words: Key,
}

/// The last part of the salt, which only the two can work out. The rest of it is random.
fn mark(shared: &Key, front: &[u8]) -> [u8; 8] {
    hash("hello-mark", &[shared, front])[..8].try_into().expect("eight")
}

/// Whether one of the two made this block.
pub fn marked(shared: &Key, block: &[u8]) -> bool {
    mark(shared, &block[..32]) == block[32..16 + SALT]
}

/// The keys of the one who is spoken to: a key for this once, if there is one, and the one they are known by.
pub struct To {
    pub once: Option<Point>,
    pub known: Point,
}

/// Says hello. `with` is anything both have to agree on.
pub fn say(
    tag: Tag,
    secret: &Key,
    with: &[&[u8]],
    me: &Pair,
    to: &To,
    more: &[u8],
    random: Random,
) -> Option<(Vec<u8>, Agreed, Ratchet)> {
    let mut block = tag.to_vec();
    block.resize(16 + SALT, 0);
    random(&mut block[16..]);
    let mark = mark(&me.shared(&to.known)?, &block[..32]);
    block[32..].copy_from_slice(&mark);
    let (mut r, key) = Running::new(pattern(to.once.is_some()), with, secret, &block);
    let e = Pair::new(random);
    block.extend(r.seal(&key, &e.point));
    if let Some(once) = &to.once {
        r.mix(&e.shared(once)?);
    }
    let key = r.mix(&e.shared(&to.known)?);
    block.extend(r.seal(&key, &me.point));
    let key = r.mix(&me.shared(to.once.as_ref().unwrap_or(&to.known))?);
    let first = Pair::new(random);
    block.extend(r.seal(&key, &pad(&[&first.point[..], more].concat(), REST)));
    debug_assert_eq!(block.len(), BLOCK);
    let agreed = r.end();
    let ratchet = Ratchet::begin(&agreed.start, first, to.once.unwrap_or(to.known), me)?;
    Some((block, agreed, ratchet))
}

pub struct Heard {
    pub from: Point,
    pub more: Vec<u8>,
    pub agreed: Agreed,
    pub ratchet: Ratchet,
}

/// Opens one. `once` is the key that was in the invitation.
pub fn hear(
    block: &[u8],
    secret: &Key,
    with: &[&[u8]],
    me: &Pair,
    once: Option<&Pair>,
    random: Random,
) -> Option<Heard> {
    if block.len() != BLOCK {
        return None;
    }
    let (front, rest) = block.split_at(16 + SALT);
    let (mut r, key) = Running::new(pattern(once.is_some()), with, secret, front);
    let e: Point = r.open(&key, &rest[..48])?.try_into().ok()?;
    if let Some(once) = once {
        r.mix(&once.shared(&e)?);
    }
    let key = r.mix(&me.shared(&e)?);
    let from: Point = r.open(&key, &rest[48..96])?.try_into().ok()?;
    // Without the mark the one it seems to come from wouldn't notice that somebody else said it.
    if !marked(&me.shared(&from)?, block) {
        return None;
    }
    let mine = once.unwrap_or(me);
    let key = r.mix(&mine.shared(&from)?);
    let all = r.open(&key, &rest[96..])?;
    let (first, more) = unpad(&all)?.split_first_chunk::<32>()?;
    let agreed = r.end();
    let ratchet = Ratchet::answer(&agreed.start, mine, *first, &from, random)?;
    Some(Heard { from, more: more.to_vec(), agreed, ratchet })
}

fn pattern(once: bool) -> &'static str {
    if once {
        "IXpsk0"
    } else {
        "IKpsk0"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dice(mut s: u64) -> impl FnMut(&mut [u8]) {
        move |b| {
            for x in b {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                *x = (s >> 24) as u8;
            }
        }
    }

    #[test]
    fn both_patterns_and_who_can_hear_them() {
        let mut random = dice(3);
        let (a, b, once, thief) =
            (Pair::new(&mut random), Pair::new(&mut random), Pair::new(&mut random), Pair::new(&mut random));
        for first in [true, false] {
            let once = first.then_some(&once);
            let to = To { once: once.map(|o| o.point), known: a.point };
            let (block, said, mut rb) = say([9; 16], &[7; 32], &[b"with"], &b, &to, b"more", &mut random).unwrap();
            let h = hear(&block, &[7; 32], &[b"with"], &a, once, &mut random).unwrap();
            assert_eq!((h.from, &h.more[..]), (b.point, &b"more"[..]));
            assert!(h.agreed.pair == said.pair && h.agreed.words == said.words);
            let mut ra = h.ratchet;
            let one = ra.seal(b"one", &mut random);
            assert_eq!(rb.open(&one, 0, &mut random).unwrap(), b"one");
            let two = rb.seal(b"two", &mut random);
            assert_eq!(ra.open(&two, 0, &mut random).unwrap(), b"two");
            // Without the secret, with another key, with other surroundings, or with any bit changed.
            assert!(hear(&block, &[8; 32], &[b"with"], &a, once, &mut random).is_none());
            assert!(hear(&block, &[7; 32], &[b"with"], &thief, once, &mut random).is_none());
            assert!(hear(&block, &[7; 32], &[b"else"], &a, once, &mut random).is_none());
            for i in (0..BLOCK).step_by(37) {
                let mut bad = block.clone();
                bad[i] ^= 4;
                assert!(hear(&bad, &[7; 32], &[b"with"], &a, once, &mut random).is_none(), "{i}");
            }
        }
        // Whoever speaks with another key isn't taken for b.
        let to = To { once: None, known: a.point };
        let (block, ..) = say([9; 16], &[7; 32], &[], &thief, &to, b"", &mut random).unwrap();
        assert_ne!(hear(&block, &[7; 32], &[], &a, None, &mut random).unwrap().from, b.point);
        // The mark can't be left out.
        let (mut block, ..) = say([9; 16], &[7; 32], &[], &b, &to, b"", &mut random).unwrap();
        assert!(marked(&a.shared(&b.point).unwrap(), &block));
        block[39] ^= 1;
        assert!(!marked(&a.shared(&b.point).unwrap(), &block));
    }
}
