//! What the host gets to see: blocks of 1 KB and pieces of 64 KB or 1 MB.
//!
//! `TH` is BIP340's tagged hash. Every key is used for one message only, so the nonce is always zero.

use chacha20poly1305::{aead::Aead, ChaCha20Poly1305, KeyInit, Nonce};
use sha2::{Digest, Sha256};

pub type Key = [u8; 32];

pub fn th(tag: &str, parts: &[&[u8]]) -> Key {
    let t = Sha256::digest(tag.as_bytes());
    let mut h = Sha256::new();
    h.update(t);
    h.update(t);
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

pub fn sha256(b: &[u8]) -> [u8; 32] {
    Sha256::digest(b).into()
}

/// The same hash for something that comes in parts.
#[derive(Clone, Default)]
pub struct Hash(Sha256);

impl Hash {
    pub fn add(&mut self, b: &[u8]) {
        self.0.update(b);
    }

    pub fn end(self) -> [u8; 32] {
        self.0.finalize().into()
    }
}

/// For one message under each key.
pub fn seal(key: &Key, plain: &[u8]) -> Vec<u8> {
    ChaCha20Poly1305::new(key.into()).encrypt(&Nonce::default(), plain).expect("short enough")
}

pub fn open(key: &Key, sealed: &[u8]) -> Option<Vec<u8>> {
    ChaCha20Poly1305::new(key.into()).decrypt(&Nonce::default(), sealed).ok()
}

// ---- blocks --------------------------------------------------------------------------------------

pub const BLOCK: usize = 1024;
const SALT: usize = 24;
/// What fits in a block, with two bytes for the length.
pub const BLOCK_ROOM: usize = BLOCK - SALT - 16 - 2;

/// The row of blocks one computer writes on one day.
pub struct Lane {
    pub name: [u8; 32],
    /// Shown to the host when writing, so nobody who only learned the name can write.
    pub secret: [u8; 32],
    key: Key,
}

impl Lane {
    pub fn new(root: &Key, computer: u8, day: u64) -> Lane {
        let make = |what: &str| th(&format!("allodial-suite/v0/{what}"), &[root, &[computer], &day.to_be_bytes()]);
        Lane { name: make("lane-name"), secret: make("lane-secret"), key: make("lane-key") }
    }

    /// `salt` has to be random every time, since the same place in a lane can be tried twice.
    pub fn seal(&self, number: u32, salt: [u8; SALT], message: &[u8]) -> Vec<u8> {
        assert!(message.len() <= BLOCK_ROOM);
        let mut plain = (message.len() as u16).to_be_bytes().to_vec();
        plain.extend_from_slice(message);
        plain.resize(BLOCK_ROOM + 2, 0);
        let mut block = salt.to_vec();
        block.extend(seal(&self.block_key(number, &salt), &plain));
        block
    }

    pub fn open(&self, number: u32, block: &[u8]) -> Option<Vec<u8>> {
        if block.len() != BLOCK {
            return None;
        }
        let (salt, sealed) = block.split_at(SALT);
        let mut plain = open(&self.block_key(number, salt), sealed)?;
        let len = u16::from_be_bytes([plain[0], plain[1]]) as usize;
        if len > BLOCK_ROOM {
            return None;
        }
        plain.truncate(2 + len);
        plain.drain(..2);
        Some(plain)
    }

    fn block_key(&self, number: u32, salt: &[u8]) -> Key {
        th("allodial-suite/v0/block", &[&self.key, &number.to_be_bytes(), salt])
    }
}

// ---- pieces --------------------------------------------------------------------------------------

pub const PIECE_SMALL: usize = 64 * 1024;
pub const PIECE_LARGE: usize = 1024 * 1024;
const PIECE_OVERHEAD: usize = 16 + 4;
/// How much of a file goes into one piece.
pub const PIECE_ROOM: usize = PIECE_LARGE - PIECE_OVERHEAD;

/// A part of a file, sealed and named from its content and the file's key. Doing it twice gives the
/// same bytes, so an upload that was cut off can simply be repeated.
pub struct Piece {
    pub name: [u8; 32],
    pub body: Vec<u8>,
}

/// What opens the pieces of a file, and what has to be shown to have them removed. The name of a piece is made from
/// the hash of that, so whoever can only read a file can't remove it, and the host has nothing more to keep.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Seal {
    pub key: Key,
    lock: [u8; 32],
}

/// Shows the host that a piece may be removed by whoever asks.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Proof {
    pub secret: Key,
    pub inner: [u8; 32],
}

impl Proof {
    pub fn name(&self) -> [u8; 32] {
        outer_name(&sha256(&self.secret), &self.inner)
    }
}

impl Seal {
    /// For something with an id of its own. Nobody can work out the secret without the root.
    pub fn new(what: &str, root: &Key, id: &[u8]) -> Seal {
        let key = th(&format!("allodial-suite/v0/{what}"), &[root, id]);
        Seal { key, lock: sha256(&Self::secret(what, root, id)) }
    }

    /// For something that several people can open. No secret belongs to it, so none of them can have it removed.
    pub fn that_stays(key: Key) -> Seal {
        Seal { key, lock: th("allodial-suite/v0/stays", &[&key]) }
    }

    fn secret(what: &str, root: &Key, id: &[u8]) -> Key {
        th(&format!("allodial-suite/v0/{what}-remover"), &[root, id])
    }

    pub fn proof(&self, what: &str, root: &Key, id: &[u8], hash: &[u8; 32]) -> Proof {
        Proof { secret: Self::secret(what, root, id), inner: inner_name(&self.key, hash) }
    }
}

fn inner_name(key: &Key, hash: &[u8; 32]) -> [u8; 32] {
    th("allodial-suite/v0/piece-name", &[key, hash])
}

fn outer_name(lock: &[u8; 32], inner: &[u8; 32]) -> [u8; 32] {
    th("allodial-suite/v0/piece-lock", &[lock, inner])
}

pub fn piece_name(seal: &Seal, hash: &[u8; 32]) -> [u8; 32] {
    outer_name(&seal.lock, &inner_name(&seal.key, hash))
}

pub fn seal_piece(seal: &Seal, part: &[u8]) -> Piece {
    let hash = sha256(part);
    let once = th("allodial-suite/v0/piece-key", &[&seal.key, &hash]);
    Piece { name: piece_name(seal, &hash), body: pad_and_seal(&once, part) }
}

/// None if it isn't the part with that hash.
pub fn open_piece(Seal { key, .. }: &Seal, hash: &[u8; 32], body: &[u8]) -> Option<Vec<u8>> {
    let part = open_padded(&th("allodial-suite/v0/piece-key", &[key, hash]), body)?;
    (sha256(&part) == *hash).then_some(part)
}

pub fn pad_and_seal(once: &Key, part: &[u8]) -> Vec<u8> {
    assert!(part.len() <= PIECE_ROOM);
    let size = if part.len() + PIECE_OVERHEAD <= PIECE_SMALL { PIECE_SMALL } else { PIECE_LARGE };
    let mut plain = Vec::with_capacity(size);
    plain.extend_from_slice(&(part.len() as u32).to_be_bytes());
    plain.extend_from_slice(part);
    plain.resize(size - 16, 0);
    seal(once, &plain)
}

/// What fits into one part of a backup.
pub const BACKUP_ROOM: usize = PIECE_ROOM - SALT;

/// For things whose name doesn't come from their content, so that two different ones may be sealed under one
/// name. The salt is a hash of the content. The same content gives the same bytes and another gets another key.
pub fn seal_salted(key: &Key, part: &[u8]) -> Vec<u8> {
    assert!(part.len() <= BACKUP_ROOM);
    let salt = &th("allodial-suite/v0/salt", &[key, part])[..SALT];
    let size = if part.len() + PIECE_OVERHEAD + SALT <= PIECE_SMALL { PIECE_SMALL } else { PIECE_LARGE };
    let mut plain = (part.len() as u32).to_be_bytes().to_vec();
    plain.extend_from_slice(part);
    plain.resize(size - SALT - 16, 0);
    [salt, &seal(&th("allodial-suite/v0/salted", &[key, salt]), &plain)].concat()
}

pub fn open_salted(key: &Key, body: &[u8]) -> Option<Vec<u8>> {
    if body.len() != PIECE_SMALL && body.len() != PIECE_LARGE {
        return None;
    }
    let (salt, sealed) = body.split_at(SALT);
    let plain = open(&th("allodial-suite/v0/salted", &[key, salt]), sealed)?;
    let len = u32::from_be_bytes(plain[..4].try_into().ok()?) as usize;
    plain.get(4..len.checked_add(4)?).map(<[u8]>::to_vec)
}

pub fn open_padded(once: &Key, body: &[u8]) -> Option<Vec<u8>> {
    if body.len() != PIECE_SMALL && body.len() != PIECE_LARGE {
        return None;
    }
    let mut plain = open(once, body)?;
    let len = u32::from_be_bytes(plain[..4].try_into().ok()?) as usize;
    if len > plain.len() - 4 {
        return None;
    }
    plain.truncate(4 + len);
    plain.drain(..4);
    Some(plain)
}

// ---- a browser's notes -----------------------------------------------------------------------------

/// For what a browser keeps in its own storage. `place` says which note it is, so they can't be exchanged. The
/// salt has to be random.
pub fn seal_note(key: &Key, place: &[u8], salt: [u8; SALT], plain: &[u8]) -> Vec<u8> {
    [&salt[..], &seal(&note_key(key, place, &salt), plain)].concat()
}

pub fn open_note(key: &Key, place: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    let (salt, body) = sealed.split_at_checked(SALT)?;
    open(&note_key(key, place, salt), body)
}

fn note_key(key: &Key, place: &[u8], salt: &[u8]) -> Key {
    th("allodial-suite/v0/note", &[key, salt, place])
}
