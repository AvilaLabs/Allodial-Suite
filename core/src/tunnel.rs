//! A protected connection to a host. Whoever watches the network sees bytes that look random, their number and the time, and
//! nobody can change them, put something in between, or pose as the host.
//!
//! A program that wants to connect needs to know the host's key and its pass. Both are in the text that the host gives out for it.
//! The pass is the same for everybody who may use the host, so it says nothing about who is there. A host doesn't answer
//! somebody without it at all.
//!
//! This is the pattern NKpsk0 of the Noise framework (Perrin, revision 34):
//!
//! ```text
//! <- s
//! ...
//! -> psk, e, es
//! <- e, ee
//! ```
//!
//! In place of Noise's own functions there is secp256k1, HMAC-SHA512 cut in halves as in BIP32, tagged SHA-256 for the running hash,
//! and ChaCha20-Poly1305. The keys that are made for one connection are sent in the 64 bytes of ElligatorSwift, as Bitcoin's nodes
//! do it (BIP324), because those can't be told from random ones. After the exchange every message has a key of its own, and the one
//! before can't be worked out from it.

use crate::crypto::{th, Key};
use crate::letters::{from_letters, letters};
use crate::wire::Reader;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use hmac::{Hmac, Mac};
use secp256k1::ecdh::SharedSecret;
use secp256k1::ellswift::ElligatorSwift;
use secp256k1::{All, PublicKey, Secp256k1, SecretKey};
use sha2::Sha512;
use std::sync::OnceLock;

/// The first bytes in each direction: a key for this connection, and a seal over nothing.
pub const HELLO: usize = 64 + SEAL;
const SEAL: usize = 16;
/// In front of each message: how long it is, sealed.
pub const HEAD: usize = 4 + SEAL;
/// Messages are filled up to a multiple of this, and long ones to one of the next.
const STEP: usize = 1024;
const LONG_STEP: usize = 16 * 1024;
const NAME: &str = "allohost";
const VERSION: u8 = 0;

type Random<'a> = &'a mut dyn FnMut(&mut [u8]);

fn curve() -> &'static Secp256k1<All> {
    static CURVE: OnceLock<Secp256k1<All>> = OnceLock::new();
    CURVE.get_or_init(Secp256k1::new)
}

fn secret(random: Random) -> SecretKey {
    loop {
        let mut b = [0; 32];
        random(&mut b);
        if let Ok(k) = SecretKey::from_slice(&b) {
            return k;
        }
    }
}

/// HMAC-SHA512 in two halves.
fn halves(key: &Key, input: &[u8]) -> (Key, Key) {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    m.update(input);
    let h = m.finalize().into_bytes();
    (h[..32].try_into().expect("half"), h[32..].try_into().expect("half"))
}

// ---- what a program has to know -----------------------------------------------------------------------

/// Where a host is, how to know it, and what lets you in.
#[derive(Clone, PartialEq, Eq)]
pub struct Way {
    /// A name or a number of the internet, with the port behind it.
    pub address: String,
    pub key: [u8; 33],
    pub pass: Key,
}

impl Way {
    /// What the notes of a program know the host by. It proves with its key that it is this one, whatever its address is.
    pub fn which(&self) -> Key {
        th("allodial-suite/v0/server", &[&self.key])
    }

    /// To type, to send or to scan. Whoever has it can use the host.
    pub fn letters(&self) -> String {
        letters(NAME, &[&[VERSION], &self.bytes()[..]].concat())
    }

    pub fn read(s: &str) -> Option<Way> {
        match from_letters(NAME, s)?.split_first()? {
            (&VERSION, b) => Way::from_bytes(b),
            _ => None,
        }
    }

    /// The key, the pass, and the address, which goes to the end.
    pub fn bytes(&self) -> Vec<u8> {
        [&self.key[..], &self.pass, self.address.as_bytes()].concat()
    }

    pub fn from_bytes(b: &[u8]) -> Option<Way> {
        let mut r = Reader(b);
        let (key, pass) = (r.array()?, r.array()?);
        PublicKey::from_slice(&key).ok()?;
        let address = String::from_utf8(r.0.to_vec()).ok()?;
        // Only what an address is made of, since it is shown to people.
        let fits = |c: char| c.is_ascii_alphanumeric() || ".-:[]".contains(c);
        (address.len() <= 260 && address.contains(':') && address.chars().all(fits)).then_some(Way {
            address,
            key,
            pass,
        })
    }
}

/// What the host keeps to itself.
#[derive(Clone)]
pub struct Door {
    secret: SecretKey,
    key: [u8; 33],
    pass: Key,
}

impl Door {
    pub fn new(random: Random) -> Door {
        let s = secret(random);
        let mut pass = [0; 32];
        random(&mut pass);
        Door { secret: s, key: s.public_key(curve()).serialize(), pass }
    }

    pub fn bytes(&self) -> [u8; 64] {
        let mut b = [0; 64];
        b[..32].copy_from_slice(&self.secret.secret_bytes());
        b[32..].copy_from_slice(&self.pass);
        b
    }

    pub fn from(b: &[u8; 64]) -> Option<Door> {
        let secret = SecretKey::from_slice(&b[..32]).ok()?;
        Some(Door { secret, key: secret.public_key(curve()).serialize(), pass: b[32..].try_into().expect("half") })
    }

    pub fn way(&self, address: &str) -> Way {
        Way { address: address.into(), key: self.key, pass: self.pass }
    }
}

// ---- the exchange -------------------------------------------------------------------------------------

/// Noise's chaining key and hash.
struct Running {
    chain: Key,
    hash: Key,
}

impl Running {
    fn new(host: &[u8; 33], pass: &Key) -> Running {
        let start = th("allodial-suite/v0/tunnel", &[b"NKpsk0 secp256k1 ElligatorSwift HMAC-SHA512 ChaCha20-Poly1305"]);
        let mut r = Running { chain: start, hash: start };
        r.hear(host);
        r.mix(pass);
        r
    }

    fn hear(&mut self, what: &[u8]) {
        self.hash = th("allodial-suite/v0/tunnel-hash", &[&self.hash, what]);
    }

    fn mix(&mut self, what: &[u8]) -> Key {
        let (chain, key) = halves(&self.chain, what);
        self.chain = chain;
        key
    }

    /// A key for this connection, and what two of them share. With a pass, the pattern mixes in the key itself as well.
    fn step(&mut self, sent: &[u8; 64], shared: &Key) -> Key {
        self.hear(sent);
        self.mix(sent);
        self.mix(shared)
    }

    fn seal(&mut self, key: &Key) -> Vec<u8> {
        let p = Payload { msg: &[], aad: &self.hash };
        let s = ChaCha20Poly1305::new(key.into()).encrypt(&Nonce::default(), p).expect("short enough");
        self.hear(&s);
        s
    }

    fn open(&mut self, key: &Key, sealed: &[u8]) -> Option<()> {
        let p = Payload { msg: sealed, aad: &self.hash };
        let plain = ChaCha20Poly1305::new(key.into()).decrypt(&Nonce::default(), p).ok()?;
        self.hear(sealed);
        plain.is_empty().then_some(())
    }

    /// One row of keys for each direction: from the program to the host, and back.
    fn end(self) -> (Row, Row) {
        let of = |way: &[u8]| Row(th("allodial-suite/v0/tunnel-row", &[&self.chain, &self.hash, way]));
        (of(&[0]), of(&[1]))
    }
}

fn shared(mine: &SecretKey, theirs: &PublicKey) -> Key {
    SharedSecret::new(theirs, mine).secret_bytes()
}

fn encoded(k: &SecretKey, random: Random) -> [u8; 64] {
    let mut more = [0; 32];
    random(&mut more);
    ElligatorSwift::from_seckey(curve(), *k, Some(more)).to_array()
}

fn point(sent: &[u8; 64]) -> PublicKey {
    // Every 64 bytes stand for some point.
    PublicKey::from_ellswift(ElligatorSwift::from_array(*sent))
}

/// A program that has spoken and waits for the host.
pub struct Knock {
    running: Running,
    once: SecretKey,
}

/// The first words of a program.
pub fn knock(way: &Way, random: Random) -> Option<(Knock, [u8; HELLO])> {
    let host = PublicKey::from_slice(&way.key).ok()?;
    let once = secret(random);
    let sent = encoded(&once, random);
    let mut running = Running::new(&way.key, &way.pass);
    let key = running.step(&sent, &shared(&once, &host));
    let seal = running.seal(&key);
    Some((Knock { running, once }, hello(&sent, &seal)))
}

fn hello(sent: &[u8; 64], seal: &[u8]) -> [u8; HELLO] {
    let mut out = [0; HELLO];
    out[..64].copy_from_slice(sent);
    out[64..].copy_from_slice(seal);
    out
}

fn parts(h: &[u8; HELLO]) -> (&[u8; 64], &[u8]) {
    (h[..64].try_into().expect("64"), &h[64..])
}

impl Knock {
    /// The host's answer. None if it isn't the host that was meant.
    pub fn enter(mut self, answer: &[u8; HELLO]) -> Option<Ends> {
        let (sent, seal) = parts(answer);
        let key = self.running.step(sent, &shared(&self.once, &point(sent)));
        self.running.open(&key, seal)?;
        let (there, back) = self.running.end();
        Some(Ends { send: there, hear: back })
    }
}

/// What the host says to a program that knocks. None if it doesn't have the pass, and then nothing should be said.
pub fn answer(door: &Door, hello_: &[u8; HELLO], random: Random) -> Option<([u8; HELLO], Ends)> {
    let (sent, seal) = parts(hello_);
    let mut running = Running::new(&door.key, &door.pass);
    let theirs = point(sent);
    let key = running.step(sent, &shared(&door.secret, &theirs));
    running.open(&key, seal)?;
    let once = secret(random);
    let mine = encoded(&once, random);
    let key = running.step(&mine, &shared(&once, &theirs));
    let seal = running.seal(&key);
    let (there, back) = running.end();
    Some((hello(&mine, &seal), Ends { send: back, hear: there }))
}

// ---- messages -----------------------------------------------------------------------------------------

/// A row of keys. Each is used once, and then only the next is known.
struct Row(Key);

impl Row {
    fn next(&mut self) -> Key {
        let (row, key) = halves(&self.0, &[1]);
        self.0 = row;
        key
    }
}

/// One end of a connection.
pub struct Ends {
    send: Row,
    hear: Row,
}

/// How long a message gets with what it is filled up with.
fn filled(len: usize) -> usize {
    let step = if len <= 8 * LONG_STEP { STEP } else { LONG_STEP };
    len.div_ceil(step).max(1) * step
}

impl Ends {
    /// The bytes to send for a message.
    pub fn write(&mut self, message: &[u8]) -> Vec<u8> {
        let mut plain = Vec::with_capacity(filled(message.len()));
        plain.extend_from_slice(message);
        plain.resize(filled(message.len()), 0);
        let len = u32::try_from(message.len()).expect("a message is never that long");
        let mut out = crate::crypto::seal(&self.send.next(), &len.to_be_bytes());
        out.extend(crate::crypto::seal(&self.send.next(), &plain));
        out
    }

    /// How many bytes come after a head. None if somebody changed it, or if it is for more than `most`.
    pub fn head(&mut self, head: &[u8; HEAD], most: usize) -> Option<Coming> {
        let len = crate::crypto::open(&self.hear.next(), head)?;
        let len = u32::from_be_bytes(len.try_into().ok()?) as usize;
        (len <= most).then(|| Coming { len, sealed: filled(len) + SEAL })
    }

    pub fn body(&mut self, coming: &Coming, sealed: &[u8]) -> Option<Vec<u8>> {
        let mut b = crate::crypto::open(&self.hear.next(), sealed)?;
        if b.len() != filled(coming.len) || b[coming.len..].iter().any(|x| *x != 0) {
            return None;
        }
        b.truncate(coming.len);
        Some(b)
    }
}

pub struct Coming {
    len: usize,
    /// The bytes to read.
    pub sealed: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(mut n: u64) -> impl FnMut(&mut [u8]) {
        move |b| {
            for x in b.chunks_mut(32) {
                n += 1;
                x.copy_from_slice(&th("test", &[&n.to_be_bytes()])[..x.len()]);
            }
        }
    }

    fn both(seed: u64) -> (Ends, Ends) {
        let mut r = source(seed);
        let door = Door::new(&mut r);
        let (k, hello) = knock(&door.way("a:1"), &mut r).unwrap();
        let (back, host) = answer(&door, &hello, &mut r).unwrap();
        (k.enter(&back).unwrap(), host)
    }

    fn over(from: &mut Ends, to: &mut Ends, m: &[u8]) -> Option<Vec<u8>> {
        let b = from.write(m);
        let c = to.head(b[..HEAD].try_into().unwrap(), 9 << 20)?;
        assert_eq!(b.len(), HEAD + c.sealed);
        to.body(&c, &b[HEAD..])
    }

    #[test]
    fn both_understand_each_other() {
        let (mut a, mut b) = both(1);
        for len in [0, 1, 1023, 1024, 1025, 70_000, 131_072, 131_073, 1 << 20] {
            let m: Vec<u8> = (0..len).map(|i| i as u8).collect();
            assert_eq!(over(&mut a, &mut b, &m).unwrap(), m);
            assert_eq!(over(&mut b, &mut a, &m).unwrap(), m);
        }
    }

    #[test]
    fn lengths_only_show_steps() {
        let (mut a, _) = both(2);
        let size = |a: &mut Ends, n: usize| a.write(&vec![7; n]).len();
        assert_eq!(size(&mut a, 0), size(&mut a, 1024));
        assert_ne!(size(&mut a, 1024), size(&mut a, 1025));
        assert_eq!(size(&mut a, 131_073), size(&mut a, 147_456));
    }

    /// Every byte of the exchange counts, and a wrong host, a wrong pass and an exchange that was recorded get nowhere.
    #[test]
    fn nobody_else_gets_in() {
        let mut r = source(3);
        let door = Door::new(&mut r);
        let way = door.way("a:1");
        let (_, hello) = knock(&way, &mut r).unwrap();
        for i in 0..HELLO {
            let mut h = hello;
            h[i] ^= 1;
            assert!(answer(&door, &h, &mut r).is_none(), "{i}");
        }
        let mut no_pass = way.clone();
        no_pass.pass[0] ^= 1;
        let (_, h) = knock(&no_pass, &mut r).unwrap();
        assert!(answer(&door, &h, &mut r).is_none());
        // Another host that has the pass, as everybody who uses this one does.
        let other = Door { pass: door.pass, ..Door::new(&mut r) };
        assert!(answer(&other, &hello, &mut r).is_none());
        for i in 0..HELLO {
            let (k, hello) = knock(&way, &mut r).unwrap();
            let (mut back, _) = answer(&door, &hello, &mut r).unwrap();
            back[i] ^= 1;
            assert!(k.enter(&back).is_none(), "{i}");
        }
        // The answer to somebody else, or to an earlier try.
        let (back, _) = answer(&door, &hello, &mut r).unwrap();
        let (k, _) = knock(&way, &mut r).unwrap();
        assert!(k.enter(&back).is_none());
        // The first words can be said again by somebody who recorded them. The host answers, and they can't read it: each
        // answer is made with a new key.
        let (one, two) = (answer(&door, &hello, &mut r).unwrap(), answer(&door, &hello, &mut r).unwrap());
        assert_ne!(one.0, two.0);
        assert_ne!(one.1.send.0, two.1.send.0);
    }

    #[test]
    fn messages_cant_be_changed_moved_or_left_out() {
        let m = b"one message";
        for i in 0..HEAD + STEP + SEAL {
            let (mut a, mut b) = both(4);
            let mut s = a.write(m);
            s[i] ^= 0x80;
            let c = b.head(s[..HEAD].try_into().unwrap(), 100);
            assert!(c.is_none_or(|c| b.body(&c, &s[HEAD..]).is_none()), "{i}");
        }
        let (mut a, mut b) = both(5);
        let (first, second) = (a.write(m), a.write(m));
        assert_ne!(first, second);
        assert!(b.head(second[..HEAD].try_into().unwrap(), 100).is_none());
        let (mut a, mut b) = both(5);
        assert!(over(&mut a, &mut b, m).is_some());
        assert!(b.head(first[..HEAD].try_into().unwrap(), 100).is_none());
        // One's own words don't come back as the other's.
        let (mut a, _) = both(6);
        let s = a.write(m);
        assert!(a.head(s[..HEAD].try_into().unwrap(), 100).is_none());
        // Too long is refused before anything is read.
        let (mut a, mut b) = both(7);
        let s = a.write(&[1; 101]);
        assert!(b.head(s[..HEAD].try_into().unwrap(), 100).is_none());
    }

    #[test]
    fn the_way_can_be_written_down() {
        let mut r = source(8);
        let door = Door::new(&mut r);
        for a in ["192.168.1.20:7600", "[fd00::1]:7600", "home.example:443"] {
            let w = door.way(a);
            assert!(Way::read(&w.letters()).unwrap() == w);
        }
        assert!(Door::from(&door.bytes()).unwrap().way("a:1") == door.way("a:1"));
        let s = door.way("a:1").letters();
        for k in 0..s.len() {
            let mut b = s.clone().into_bytes();
            b[k] = if b[k] == b'q' { b'p' } else { b'q' };
            assert!(Way::read(&String::from_utf8(b).unwrap()).is_none());
        }
        for bad in ["a", "a:1/x", "a:1 ", "a\u{202e}:1", ""] {
            assert!(Way::read(&door.way(bad).letters()).is_none(), "{bad}");
        }
        let mut w = door.way("a:1");
        w.key[0] = 7;
        assert!(Way::read(&w.letters()).is_none());
    }
}
