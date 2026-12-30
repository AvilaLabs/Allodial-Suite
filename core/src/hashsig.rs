//! The hash-based owner key of Allodial Key (docs/PROTOCOL.md section 11 there), which only needs SHA-256.
//!
//! This only makes the public half. Contacts get a hash of it on the first day, so it has to be there from the beginning.
//! The public half is the top of a small tree over eight one-time keys, and each of those is 46 chains of seven hashes.

use crate::crypto::{th, Key};
use sha2::{Digest, Sha256};

const HALF: usize = 16;
type Value = [u8; HALF];

/// The layer whose tree has the public half at its top.
const LAYER: u8 = 6;
const LEAVES: u32 = 8;
const CHAINS: u32 = 46;
const STEPS: u32 = 7;

/// What a hash is for. It is a part of the address, so a value from one place is of no use in another.
#[derive(Clone, Copy)]
enum Kind {
    Step = 0,
    Ends = 1,
    Node = 2,
    Start = 5,
}

/// The hash that everything in the trees is made with. Its first block is the same for all of a key, so it is only worked out once.
struct Hash(Sha256);

impl Hash {
    fn new(front: &Value) -> Hash {
        Hash(Sha256::new().chain_update(front).chain_update(b"authority/v0/hashsig").chain_update([0; 28]))
    }

    /// Always in the one tree of the top layer, which has the number 0.
    fn of(&self, kind: Kind, pair: u32, chain: u32, step: u32, x: &[u8]) -> Value {
        let mut h = self.0.clone().chain_update([LAYER]).chain_update([0; 8]).chain_update([kind as u8]);
        for n in [pair, chain, step] {
            h.update(n.to_be_bytes());
        }
        half(&h.chain_update(x).finalize().into())
    }
}

fn half(b: &Key) -> Value {
    b[..HALF].try_into().expect("half")
}

/// The public half of the key that is made from these 32 secret bytes.
pub(crate) fn public(secret: &Key) -> Key {
    let [private, front] = ["sk", "pkseed"].map(|what| half(&th(&format!("authority/v0/hashsig/{what}"), &[secret])));
    let hash = Hash::new(&front);
    let leaf = |pair| {
        let end = |chain| {
            let start = hash.of(Kind::Start, pair, chain, 0, &private);
            (0..STEPS).fold(start, |v, step| hash.of(Kind::Step, pair, chain, step, &v))
        };
        hash.of(Kind::Ends, pair, 0, 0, &(0..CHAINS).flat_map(end).collect::<Vec<u8>>())
    };
    let mut row: Vec<Value> = (0..LEAVES).map(leaf).collect();
    for height in 1.. {
        let join = |(i, two): (u32, &[Value; 2])| hash.of(Kind::Node, 0, height, i, &two.concat());
        row = (0..).zip(row.as_chunks().0).map(join).collect();
        if row.len() == 1 {
            break;
        }
    }
    [front, row[0]].concat().try_into().expect("two halves")
}
