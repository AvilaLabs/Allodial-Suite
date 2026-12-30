//! The part of Allodial Key's tree that this program uses (DESIGN.md section 3 there).
//!
//!   m / 75698983' / wallet' / 0' / c0 / c1 / c2 / c3            the owner key for a context
//!   m / 75698983' / wallet' / 1' / generation' / c0' ... c3'    the everyday key for it
//!
//! The phone has the public half of the first branch and one generation of the second.

use crate::seal::{curve, hmac512, signed, Pair, Point};
use secp256k1::{PublicKey, Scalar, SecretKey};
use suite_core::crypto::{th, Key};
pub use suite_core::keys::CHAT;
use suite_core::keys::WALLETS;
use suite_core::slhdsa;

/// "SEAL" in ASCII decimal, as Allodial Key makes its own purpose number from "KEYS".
pub const SEAL: u32 = 83_696_576;
/// The device signs no generation above this.
pub const GENERATIONS: u32 = 1023;
const PURPOSE: u32 = 75_698_983;
const HARD: u32 = 1 << 31;

/// A private key and its chain code.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Branch {
    pub key: Key,
    pub chain: Key,
}

/// The watch-only key of a wallet, with the hash-based owner key.
pub use suite_core::keys::Watched as Watch;

/// The three of a seed, in the order of the wallets.
pub fn watches(seed: &[u8; 64]) -> [Watch; 3] {
    WALLETS.map(|w| Branch::watch(seed, w))
}

/// What the phone keeps when a key took the place of another: the hash-based half of the new one, and the owner's signature.
pub type Renewal = [u8; 96];

fn add(half: &[u8]) -> Scalar {
    Scalar::from_be_bytes(half.try_into().expect("half")).expect("fails once in 2^127")
}

impl Branch {
    fn step(&self, i: u32) -> Branch {
        let key = SecretKey::from_slice(&self.key).expect("a private key");
        let h = if i >= HARD {
            hmac512(&self.chain, &[&[0], &self.key, &i.to_be_bytes()])
        } else {
            hmac512(&self.chain, &[&key.public_key(curve()).serialize(), &i.to_be_bytes()])
        };
        let key = key.add_tweak(&add(&h[..32])).expect("fails once in 2^256");
        Branch { key: key.secret_bytes(), chain: h[32..].try_into().expect("half") }
    }

    fn wallet(seed: &[u8; 64], wallet: u32) -> Branch {
        let h = hmac512(b"Bitcoin seed", &[seed]);
        let m = Branch { key: h[..32].try_into().expect("half"), chain: h[32..].try_into().expect("half") };
        m.step(PURPOSE | HARD).step(wallet | HARD)
    }

    /// Only what holds the seed can make these three.
    pub fn everyday(seed: &[u8; 64], wallet: u32, generation: u32) -> Branch {
        Branch::wallet(seed, wallet).step(1 | HARD).step(generation | HARD)
    }

    pub fn owner(seed: &[u8; 64], wallet: u32, context: &str) -> Pair {
        let b = words(context).into_iter().fold(Branch::wallet(seed, wallet).step(HARD), |b, w| b.step(w));
        Pair::from(&b.key).expect("a private key")
    }

    pub fn watch(seed: &[u8; 64], wallet: u32) -> Watch {
        suite_core::keys::watched(seed, wallet)
    }

    /// The everyday key for a context, from an everyday branch.
    pub fn at(&self, context: &str) -> Pair {
        Pair::from(&self.end(context).key).expect("a private key")
    }

    /// The hash-based half of the same key. Its secret comes from the chain code too, which nobody learns who only broke the curve.
    pub fn half(&self, context: &str) -> Key {
        let b = self.end(context);
        slhdsa::Secret::from(&th("authority/v0/everyday-hash", &[&b.key, &b.chain])).public()
    }

    fn end(&self, context: &str) -> Branch {
        words(context).into_iter().fold(self.clone(), |b, w| b.step(w | HARD))
    }
}

/// The public half of the owner key for a context. None if this isn't a key.
pub trait Owner {
    fn owner(&self, context: &str) -> Option<Point>;
}

impl Owner for Watch {
    fn owner(&self, context: &str) -> Option<Point> {
        let (mut key, mut chain) = (PublicKey::from_slice(&self.key).ok()?, self.chain);
        for w in words(context) {
            let h = hmac512(&chain, &[&key.serialize(), &w.to_be_bytes()]);
            key = key.add_exp_tweak(curve(), &add(&h[..32])).ok()?;
            chain = h[32..].try_into().expect("half");
        }
        Some(key.x_only_public_key().0.serialize())
    }
}

fn words(context: &str) -> [u32; 4] {
    let h = th("authority/v0/context", &[context.as_bytes()]);
    std::array::from_fn(|i| u32::from_be_bytes(h[4 * i..4 * i + 4].try_into().expect("four")) & !HARD)
}

// ---- what the device signs ------------------------------------------------------------------------------

pub fn is_context(c: &str) -> bool {
    (1..=64).contains(&c.len())
        && c.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'_' | b':' | b'/' | b'@' | b'-'))
}

/// What the device takes as free text. It refuses what begins like one of its own statements.
pub fn is_text(t: &str) -> bool {
    (1..=512).contains(&t.len())
        && t.bytes().all(|b| (0x20..0x7f).contains(&b))
        && t.trim() == t
        && !t.contains("  ")
        && !["sign up", "sign in", "contact", "chain", "swap", "move", "other ways in"]
            .iter()
            .any(|w| t.strip_prefix(w).is_some_and(|r| r.is_empty() || r.starts_with(' ')))
}

pub fn text_hash(context: &str, text: &str) -> Key {
    th("authority/v0/message", &[&[context.len() as u8], context.as_bytes(), text.as_bytes()])
}

/// "The everyday key for this context is now this one."
pub fn replace_hash(context: &str, generation: u32, key: &Point, half: &Key) -> Key {
    let context = [&[context.len() as u8], context.as_bytes()].concat();
    th("authority/v0/replace", &[&context, &generation.to_be_bytes(), key, half])
}

/// Whether the owner has signed that this key is the one of that generation.
pub fn renews(owner: &Point, context: &str, generation: u32, key: &Point, renewal: &Renewal) -> bool {
    let (half, signature) = renewal.split_first_chunk::<32>().expect("longer than that");
    let signature = signature.try_into().expect("the rest");
    signed(owner, &replace_hash(context, generation, key, half), signature)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// Against docs/examples.json in the Allodial Key repository.
    #[test]
    fn same_keys_as_allodial_key() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        for (wallet, watch, owner, everyday) in [
            (
                0,
                "03892126f9b62e826e4b3608d792cba1ccfd808981bfa56e19bc17abee69cc93bc",
                "9010efa4bd4b895a833584a85f022daccf3ebb98db627ab4100aa78a5fabeff9",
                "f8f9d2b977a513ac2a034b934bd96dab2ea806bc3552376ba38503d002a00fcd",
            ),
            (
                1,
                "039788142ca5b178eab3dd08e3f554680acf006825742b8c353b8fb4316c901cf9",
                "eb7dd1b460ceaa0ce53cffb709dfd4ce8c13ed6363eda428105da8201df87ab4",
                "b1d4fdf273f3669822485facd87dfe3b94a9ba655b2db5fb209941e08002bfe2",
            ),
        ] {
            let w = Branch::watch(&seed, wallet);
            assert_eq!(hex(&w.key), watch);
            assert_eq!(hex(&w.owner("shop.example").unwrap()), owner);
            assert_eq!(hex(&Branch::owner(&seed, wallet, "shop.example").point), owner);
            assert_eq!(hex(&Branch::everyday(&seed, wallet, 0).at("shop.example").point), everyday);
        }
        let b = Branch::everyday(&seed, 0, 1);
        assert_eq!(hex(&b.key), "467c48137b0ba4128ef675ef9d3e4e87cfafaa61f9dc6c344c4893549f9c17dc");
        assert_eq!(b.at("chat/x").secret(), suite_core::keys::everyday(&seed, 0, 1, "chat/x"));
    }

    #[test]
    fn what_the_device_refuses() {
        assert!(is_text("Prove it is you.") && is_text("moved") && is_text("signing in"));
        for t in ["", " a", "a ", "a  b", "é", "a\nb", "sign in challenge", "move", "swap x", &"a".repeat(513)] {
            assert!(!is_text(t), "{t}");
        }
        assert!(is_context("chat/ana/k7q2m4xa") && !is_context("Chat") && !is_context("") && !is_context("a b"));
    }
}
