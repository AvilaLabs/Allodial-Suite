//! SLH-DSA-SHA2-128f from FIPS 205, a signature that only needs SHA-256. The names of the functions and of the parts are those of the standard, so that
//! the two can be read side by side.
//!
//! It is the pure form with an empty context, so what gets signed is 0, 0 and the message. Allodial Key has this for its second owner key
//! (docs/PROTOCOL.md section 11 there), and only the way from 32 secret bytes to the three values of a key is its own.

use crate::crypto::{th, Key};
use sha2::{Digest, Sha256};

const N: usize = 16;
/// The layers of trees, and how high each of these trees is.
const D: u32 = 22;
const HIGH: u32 = 3;
/// The trees that sign the message itself, and how high each of these is.
const K: usize = 33;
const A: usize = 6;
/// A one-time key has 35 chains of 15 steps: 32 for the digits of what it signs and 3 for their sum.
const LEN: usize = 35;
const STEPS: u32 = 15;

const FORS: usize = K * (1 + A) * N;
const XMSS: usize = (LEN + HIGH as usize) * N;
pub const SIGNATURE: usize = N + FORS + D as usize * XMSS;

type Value = [u8; N];

/// What a hash is for. Together with the place in the trees it makes sure that a value from one place is of no use in another.
#[derive(Clone, Copy)]
enum Kind {
    WotsHash = 0,
    WotsPk = 1,
    Tree = 2,
    ForsTree = 3,
    ForsRoots = 4,
    WotsPrf = 5,
    ForsPrf = 6,
}

/// One tree of one layer. Layer 0 is at the bottom, and the only tree of the highest one has the public key at its top.
#[derive(Clone, Copy)]
struct Place {
    layer: u32,
    tree: u64,
}

/// F, H, T_l and PRF, which are the same hash of different lengths. Its first block doesn't change, so it is only worked out once.
struct Hash(Sha256);

impl Hash {
    fn new(seed: &Value) -> Hash {
        Hash(Sha256::new().chain_update(seed).chain_update([0; 64 - N]))
    }

    fn of(&self, at: Place, kind: Kind, numbers: [u32; 3], x: &[&[u8]]) -> Value {
        let mut h = self.0.clone().chain_update([at.layer as u8]).chain_update(at.tree.to_be_bytes());
        h.update([kind as u8]);
        for n in numbers {
            h.update(n.to_be_bytes());
        }
        x.iter().for_each(|x| h.update(x));
        first(&h.finalize())
    }

    /// One step up a tree. `i` is the number of the lower one, whose neighbor is given.
    fn up(&self, at: Place, (kind, pair): (Kind, u32), height: u32, i: u32, node: &Value, beside: &Value) -> Value {
        let (left, right) = if i & 1 == 0 { (node, beside) } else { (beside, node) };
        self.of(at, kind, [pair, height, i >> 1], &[left, right])
    }

    fn chain(&self, at: Place, pair: u32, chain: usize, from: u32, to: u32, start: Value) -> Value {
        (from..to).fold(start, |v, step| self.of(at, Kind::WotsHash, [pair, chain as u32, step], &[&v]))
    }

    fn wots_pk_from_sig(&self, at: Place, pair: u32, signed: &Value, sig: &[Value]) -> Value {
        let ends = (0..).zip(digits(signed)).zip(sig).map(|((i, digit), v)| self.chain(at, pair, i, digit, STEPS, *v));
        self.of(at, Kind::WotsPk, [pair, 0, 0], &[&ends.collect::<Vec<_>>().concat()])
    }
}

fn first(b: &[u8]) -> Value {
    b[..N].try_into().expect("half of a hash")
}

/// The digits of what a one-time key signs, with four bits each, and then of their sum.
fn digits(signed: &Value) -> [u32; LEN] {
    let mut out = [0; LEN];
    for (two, b) in out.as_chunks_mut::<2>().0.iter_mut().zip(signed) {
        *two = [u32::from(b >> 4), u32::from(b & 15)];
    }
    let sum: u32 = out[..2 * N].iter().map(|d| STEPS - d).sum();
    out[2 * N..].copy_from_slice(&[sum >> 8, sum >> 4 & 15, sum & 15]);
    out
}

/// Which of the leaves sign this message: one in each of the lower trees, and where these hang.
struct Chosen {
    leaves: [u32; K],
    tree: u64,
    leaf: u32,
}

impl Chosen {
    fn by(randomness: &Value, public: &Key, message: &[&[u8]]) -> Chosen {
        let mut h = Sha256::new().chain_update(randomness).chain_update(public);
        message.iter().for_each(|m| h.update(m));
        let inner = h.finalize();
        // MGF1 with two blocks, of which 34 bytes are needed.
        let block = |n: u32| {
            Sha256::new()
                .chain_update(randomness)
                .chain_update(&public[..N])
                .chain_update(inner)
                .chain_update(n.to_be_bytes())
        };
        let all = [block(0).finalize(), block(1).finalize()].concat();
        let bit = |i: usize| u32::from(all[i / 8] >> (7 - i % 8) & 1);
        Chosen {
            leaves: std::array::from_fn(|i| (i * A..(i + 1) * A).fold(0, |v, b| v << 1 | bit(b))),
            tree: u64::from_be_bytes(all[25..33].try_into().expect("eight")) & (u64::MAX >> 1),
            leaf: u32::from(all[33] & 7),
        }
    }
}

/// Whether the holder of `public` has signed this message.
pub fn verify(public: &Key, message: &[u8], signature: &[u8]) -> bool {
    verify_internal(public, &[&[0, 0], message], signature)
}

fn verify_internal(public: &Key, message: &[&[u8]], signature: &[u8]) -> bool {
    if signature.len() != SIGNATURE {
        return false;
    }
    let (randomness, rest) = signature.as_chunks::<N>().0.split_first().expect("it has its length");
    let (fors, layers) = rest.split_at(FORS / N);
    let hash = Hash::new(&first(public));
    let Chosen { leaves, mut tree, mut leaf } = Chosen::by(randomness, public, message);

    let bottom = Place { layer: 0, tree };
    let roots = (0..).zip(leaves).zip(fors.chunks(1 + A)).map(|((t, chosen), part)| {
        let mut i = (t << A) + chosen;
        let mut node = hash.of(bottom, Kind::ForsTree, [leaf, 0, i], &[&part[0]]);
        for (height, beside) in (1..).zip(&part[1..]) {
            node = hash.up(bottom, (Kind::ForsTree, leaf), height, i, &node, beside);
            i >>= 1;
        }
        node
    });
    let mut node = hash.of(bottom, Kind::ForsRoots, [leaf, 0, 0], &[&roots.collect::<Vec<_>>().concat()]);

    for (layer, part) in (0..).zip(layers.chunks(XMSS / N)) {
        let at = Place { layer, tree };
        let (sig, way) = part.split_at(LEN);
        node = hash.wots_pk_from_sig(at, leaf, &node, sig);
        let mut i = leaf;
        for (height, beside) in (1..).zip(way) {
            node = hash.up(at, (Kind::Tree, 0), height, i, &node, beside);
            i >>= 1;
        }
        (leaf, tree) = ((tree & 7) as u32, tree >> HIGH);
    }
    node == public[N..]
}

/// The three secret values. The first makes every key in the trees, the second only the randomness of a signature, and the third is public.
#[derive(Clone)]
pub struct Secret {
    pub seed: Value,
    pub prf: Value,
    pub public_seed: Value,
}

impl Drop for Secret {
    fn drop(&mut self) {
        crate::device::wipe(&mut self.seed);
        crate::device::wipe(&mut self.prf);
    }
}

impl From<&Key> for Secret {
    fn from(secret: &Key) -> Secret {
        let one = |what| first(&th(&format!("authority/v0/slh-dsa/{what}"), &[secret]));
        Secret { seed: one("sk-seed"), prf: one("sk-prf"), public_seed: one("pk-seed") }
    }
}

impl Secret {
    pub fn public(&self) -> Key {
        let hash = Hash::new(&self.public_seed);
        let root = top(&self.leaves(&hash, Place { layer: D - 1, tree: 0 }), |h, i, l, r| {
            hash.of(Place { layer: D - 1, tree: 0 }, Kind::Tree, [0, h, i], &[l, r])
        });
        [self.public_seed, root].concat().try_into().expect("two halves")
    }

    /// `more` is fresh randomness, or the public seed if there is none. Then the same message always gets the same signature.
    pub fn sign(&self, public: &Key, message: &[u8], more: &Value) -> Vec<u8> {
        self.sign_internal(public, &[&[0, 0], message], more)
    }

    fn sign_internal(&self, public: &Key, message: &[&[u8]], more: &Value) -> Vec<u8> {
        let randomness = hmac(&self.prf, more, message);
        let hash = Hash::new(&self.public_seed);
        let Chosen { leaves, mut tree, mut leaf } = Chosen::by(&randomness, public, message);
        let mut out = randomness.to_vec();
        out.reserve_exact(SIGNATURE - N);

        let bottom = Place { layer: 0, tree };
        let mut roots = Vec::new();
        for (t, chosen) in (0..).zip(leaves) {
            let secret = |i| hash.of(bottom, Kind::ForsPrf, [leaf, 0, (t << A) + i], &[&self.seed]);
            let row: Vec<Value> =
                (0..1 << A).map(|i| hash.of(bottom, Kind::ForsTree, [leaf, 0, (t << A) + i], &[&secret(i)])).collect();
            out.extend(secret(chosen));
            let join = |h: u32, i: u32, l: &Value, r: &Value| {
                hash.of(bottom, Kind::ForsTree, [leaf, h, (t << (A as u32 - h)) + i], &[l, r])
            };
            out.extend(way(&row, chosen, join).as_flattened());
            roots.extend(top(&row, join));
        }
        let mut node = hash.of(bottom, Kind::ForsRoots, [leaf, 0, 0], &[&roots]);

        for layer in 0..D {
            let at = Place { layer, tree };
            for (i, digit) in digits(&node).into_iter().enumerate() {
                out.extend(hash.chain(at, leaf, i, 0, digit, self.start(&hash, at, leaf, i)));
            }
            let row = self.leaves(&hash, at);
            let join = |h: u32, i: u32, l: &Value, r: &Value| hash.of(at, Kind::Tree, [0, h, i], &[l, r]);
            out.extend(way(&row, leaf, join).as_flattened());
            node = top(&row, join);
            (leaf, tree) = ((tree & 7) as u32, tree >> HIGH);
        }
        out
    }

    fn start(&self, hash: &Hash, at: Place, pair: u32, chain: usize) -> Value {
        hash.of(at, Kind::WotsPrf, [pair, chain as u32, 0], &[&self.seed])
    }

    /// The public halves of the eight one-time keys of a tree.
    fn leaves(&self, hash: &Hash, at: Place) -> Vec<Value> {
        let one = |pair| {
            let ends = (0..LEN).map(|i| hash.chain(at, pair, i, 0, STEPS, self.start(hash, at, pair, i)));
            hash.of(at, Kind::WotsPk, [pair, 0, 0], &[&ends.collect::<Vec<_>>().concat()])
        };
        (0..1 << HIGH).map(one).collect()
    }
}

/// Every row of a tree, from the leaves to the one at the top. `join` gets the height, the number in the row, and the two below.
fn rows(row: &[Value], join: impl Fn(u32, u32, &Value, &Value) -> Value) -> Vec<Vec<Value>> {
    let mut all = vec![row.to_vec()];
    while let Some(last) = all.last().filter(|r| r.len() > 1) {
        let h = all.len() as u32;
        all.push((0..).zip(last.as_chunks::<2>().0).map(|(i, [l, r])| join(h, i, l, r)).collect());
    }
    all
}

fn top(row: &[Value], join: impl Fn(u32, u32, &Value, &Value) -> Value) -> Value {
    rows(row, join).pop().expect("never empty")[0]
}

/// What lies beside the way from a leaf to the top.
fn way(row: &[Value], leaf: u32, join: impl Fn(u32, u32, &Value, &Value) -> Value) -> Vec<Value> {
    let mut all = rows(row, join);
    all.pop();
    all.iter().enumerate().map(|(h, r)| r[(leaf >> h ^ 1) as usize]).collect()
}

/// PRF_msg, which is HMAC with SHA-256, cut to half.
fn hmac(key: &Value, more: &Value, message: &[&[u8]]) -> Value {
    let pad = |with: u8| {
        let mut block = [with; 64];
        block.iter_mut().zip(key).for_each(|(b, k)| *b ^= k);
        Sha256::new().chain_update(block)
    };
    let mut h = pad(0x36).chain_update(more);
    message.iter().for_each(|m| h.update(m));
    first(&pad(0x5c).chain_update(h.finalize()).finalize())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::sha256;
    use crate::rows::hex;

    fn secret(n: u8) -> Secret {
        Secret { seed: [n; N], prf: [n + 1; N], public_seed: [n + 2; N] }
    }

    fn unhex(s: &str) -> Vec<u8> {
        s.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).unwrap(), 16).unwrap()).collect()
    }

    /// One line of `tests/slhdsa.py`: what to do, what has to come out, and then the values.
    fn right(line: &str) -> bool {
        let f: Vec<&str> = line.split(' ').collect();
        let b = |i: usize| unhex(f[i].trim_start_matches('-'));
        let v = |i: usize| -> Value { b(i).try_into().unwrap() };
        match f[0] {
            "public" => Secret { seed: v(1), prf: v(2), public_seed: v(3) }.public()[..] == b(4),
            "verify" => verify_internal(&b(2).try_into().unwrap(), &[&b(3), &b(4)], &b(5)) == (f[1] == "yes"),
            // The signature itself, or only its hash
            "sign" => {
                let s = Secret { seed: v(1), prf: v(2), public_seed: v(3) };
                let got = s.sign_internal(&s.public(), &[&b(5), &b(6)], &v(4));
                got == b(7) || sha256(&got)[..] == b(7)
            }
            _ => false,
        }
    }

    /// A few of NIST's, which are in the repository.
    #[test]
    fn as_nist_has_it() {
        let lines: Vec<&str> = include_str!("../tests/slhdsa.txt").lines().filter(|l| !l.starts_with('#')).collect();
        assert!(lines.len() >= 15);
        for (i, line) in lines.iter().enumerate() {
            assert!(right(line), "line {i}: {}", &line[..60]);
        }
    }

    /// All of NIST's, and what OpenSSL signs: python3 core/tests/slhdsa.py FOLDER
    #[test]
    #[ignore = "needs the vectors of NIST"]
    fn all_of_nist_and_openssl() {
        let all = std::fs::read_to_string(std::env::var("SLHDSA").expect("the file of slhdsa.py")).unwrap();
        let wrong: Vec<&str> = all.lines().filter(|l| !right(l)).map(|l| &l[..60]).collect();
        assert_eq!((all.lines().count() > 50, wrong), (true, vec![]));
    }

    #[test]
    fn signed_and_checked() {
        for (n, message) in [(1, &b"a replacement"[..]), (40, b""), (90, &[7; 1000])] {
            let (s, public) = (secret(n), secret(n).public());
            let sig = s.sign(&public, message, &s.public_seed);
            assert_eq!(sig.len(), 17_088);
            assert!(verify(&public, message, &sig));
            assert_eq!(s.sign(&public, message, &s.public_seed), sig);
            let other = s.sign(&public, message, &[9; N]);
            assert!(other != sig && verify(&public, message, &other));
            assert!(!verify(&public, &[message, &[0]].concat(), &sig));
            assert!(!verify(&secret(n + 1).public(), message, &sig));
            // The two zeros in front belong to it.
            assert!(
                !verify_internal(&public, &[message], &sig) && !verify_internal(&public, &[&[0, 1], message], &sig)
            );
        }
    }

    /// Every value in the signature counts, and so does every bit of the public key.
    #[test]
    fn a_spoiled_one_is_refused() {
        let (s, message) = (secret(5), sha256(b"what is signed"));
        let public = s.public();
        let sig = s.sign(&public, &message, &s.public_seed);
        for i in 0..SIGNATURE / N {
            let mut bad = sig.clone();
            bad[i * N + i % N] ^= 1 << (i % 8);
            assert!(!verify(&public, &message, &bad), "value {i}");
        }
        for i in 0..256 {
            let mut bad = public;
            bad[i / 8] ^= 1 << (i % 8);
            assert!(!verify(&bad, &message, &sig), "bit {i}");
        }
        for bad in [&sig[..SIGNATURE - 1], &sig[..N], &[], &[&sig[..], &[0]].concat()] {
            assert!(!verify(&public, &message, bad));
        }
        assert_eq!(hex(&public).len(), 64);
    }
}
