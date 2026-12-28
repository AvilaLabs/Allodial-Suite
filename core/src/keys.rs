//! The keys everything else is made from.
//!
//! Allodial Key has a key for encryption for each program that asks for one (docs/PROTOCOL.md section 12 there). It is
//! made from the everyday key for the name of the program, at
//!
//!   m / 75698983' / identity' / 1' / generation' / c0' / c1' / c2' / c3'
//!
//! and nobody can work out the everyday key from it. The app gives it, and the seed stays where it is. Everything after
//! this only sees a list of `Numbered`. For trying things out there are test words that everybody knows. Nothing here takes
//! words from anybody.

use crate::crypto::{self, th, Key};
use hmac::{Hmac, Mac};
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, Scalar, Secp256k1, SecretKey};
use sha2::Sha512;

/// The name Drive has at Allodial Key. No website can have one like this.
pub const CONTEXT: &str = "program:allodial-suite";

/// A key and the generation of the everyday key it comes from. There can be several with one number, because somebody who
/// adds a seed gets a new key without replacing the old one.
pub type Numbered = (u32, Key);
const PURPOSE: u32 = 75_698_983;
const HARD: u32 = 0x8000_0000;
/// Everybody knows these. They are for the demo, for looking around and for the tests.
pub const TEST_WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

fn hmac512(key: &[u8], parts: &[&[u8]]) -> [u8; 64] {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    for p in parts {
        m.update(p);
    }
    m.finalize().into_bytes().into()
}

/// The seed of words that are part of a program, for trying things out. It doesn't check them.
pub fn test_seed(phrase: &str) -> [u8; 64] {
    let mut u = hmac512(phrase.as_bytes(), &[b"mnemonic", &1u32.to_be_bytes()]);
    let mut out = u;
    for _ in 1..2048 {
        u = hmac512(phrase.as_bytes(), &[&u]);
        out.iter_mut().zip(u).for_each(|(o, x)| *o ^= x);
    }
    out
}

/// The everyday key for a context. Every step is hardened, so it only takes private keys.
pub fn everyday(seed: &[u8; 64], identity: u32, generation: u32, context: &str) -> Key {
    let h = th("authority/v0/context", &[context.as_bytes()]);
    let words = h[..16].chunks(4).map(|c| u32::from_be_bytes(c.try_into().expect("four")) & !HARD);
    let i = hmac512(b"Bitcoin seed", &[seed]);
    let mut key = SecretKey::from_slice(&i[..32]).expect("fails once in 2^127");
    let mut chain: [u8; 32] = i[32..].try_into().expect("half");
    for step in [PURPOSE, identity, 1, generation].into_iter().chain(words) {
        let i = hmac512(&chain, &[&[0], &key.secret_bytes(), &(step | HARD).to_be_bytes()]);
        let add = Scalar::from_be_bytes(i[..32].try_into().expect("half")).expect("fails once in 2^127");
        key = key.add_tweak(&add).expect("fails once in 2^256");
        chain = i[32..].try_into().expect("half");
    }
    key.secret_bytes()
}

/// The keys from the test words, for each generation up to `newest`. The oldest is first.
pub fn test_keys(newest: u32) -> Vec<Numbered> {
    let seed = test_seed(TEST_WORDS);
    (0..=newest).map(|g| (g, encryption_key(&everyday(&seed, 0, g, CONTEXT)))).collect()
}

fn encryption_key(everyday: &Key) -> Key {
    th("authority/v0/encryption-key", &[everyday])
}

// ---- from the Allodial Key app ------------------------------------------------------------------------

/// What the app is given, so that only whoever has `secret` can read its answer. A secret is used once.
pub fn ask(secret: &[u8; 32]) -> Option<[u8; 33]> {
    Some(SecretKey::from_slice(secret).ok()?.public_key(&Secp256k1::signing_only()).serialize())
}

/// The keys in the app's answer. The oldest is first, as in `test_keys`, so the last one is the one to write with.
///
/// The answer is a point of the app's, and then a generation and a key as often as there are keys, sealed for the two
/// points together. There the one to write with comes first.
pub fn from_app(secret: &[u8; 32], answer: &[u8]) -> Option<Vec<Numbered>> {
    let (theirs, sealed) = answer.split_at_checked(33)?;
    let (ours, mine) = (ask(secret)?, SecretKey::from_slice(secret).ok()?);
    let shared = SharedSecret::new(&PublicKey::from_slice(theirs).ok()?, &mine).secret_bytes();
    let key = th("authority/v0/key-answer", &[&shared, &ours, theirs, CONTEXT.as_bytes()]);
    let plain = crypto::open(&key, sealed)?;
    let (pairs, rest) = plain.as_chunks::<36>();
    if !rest.is_empty() || pairs.is_empty() {
        return None;
    }
    let pair = |p: &[u8; 36]| (u32::from_be_bytes(p[..4].try_into().expect("four")), p[4..].try_into().expect("32"));
    Some(pairs.iter().rev().map(pair).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// Against docs/examples.json in the Allodial Key repository.
    #[test]
    fn same_keys_as_allodial_key() {
        let s = test_seed(TEST_WORDS);
        assert!(hex(&s).starts_with("5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc1"));
        let secp = secp256k1::Secp256k1::signing_only();
        for (identity, want) in [
            (0, "f8f9d2b977a513ac2a034b934bd96dab2ea806bc3552376ba38503d002a00fcd"),
            (1, "b1d4fdf273f3669822485facd87dfe3b94a9ba655b2db5fb209941e08002bfe2"),
        ] {
            let k = SecretKey::from_slice(&everyday(&s, identity, 0, "shop.example")).unwrap();
            assert_eq!(hex(&k.x_only_public_key(&secp).0.serialize()), want);
        }
    }

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// The first of "encryption_keys" in docs/examples.json of Allodial Key.
    #[test]
    fn the_key_for_encryption() {
        let want = "10f3a266dbd13f5a965b05cd8695ea13294cf8b82a8364f9af2c0a97aba7344b";
        let words = test_keys(1);
        assert_eq!((words.len(), words[0].0, hex(&words[0].1).as_str()), (2, 0, want));
        let mut secret = [0; 32];
        secret[31] = 5;
        assert_eq!(hex(&ask(&secret).unwrap()), "022f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4");
        let answer = unhex(
            "025cbdf0646e5db4eaa398f365f2ea7a0e3d419b7e0330e39ce92bddedcac4f9bce6774ea139e0871dab6a3280debbe31ab0bfa21a10e94f\
             a3a6ace90bb04e70a7909a0cd139d5041c51f49bc63224b8683e5bec12",
        );
        assert_eq!(from_app(&secret, &answer).unwrap(), words[..1]);
    }

    /// Several keys, two of them with one number.
    #[test]
    fn an_answer_with_several_keys() {
        let (secret, app) = ([5; 32], [9; 32]);
        let (ours, theirs) = (ask(&secret).unwrap(), ask(&app).unwrap());
        let shared = SharedSecret::new(&PublicKey::from_slice(&ours).unwrap(), &SecretKey::from_slice(&app).unwrap())
            .secret_bytes();
        let key = th("authority/v0/key-answer", &[&shared, &ours, &theirs, CONTEXT.as_bytes()]);
        let all: [Numbered; 3] = [(2, [7; 32]), (2, [8; 32]), (0, [9; 32])];
        let plain: Vec<u8> = all.iter().flat_map(|(g, k)| [&g.to_be_bytes()[..], k].concat()).collect();
        let seal = |plain: &[u8]| [&theirs[..], &crypto::seal(&key, plain)].concat();
        let answer = seal(&plain);
        assert_eq!(from_app(&secret, &answer).unwrap(), [all[2], all[1], all[0]]);
        assert_eq!(from_app(&[6; 32], &answer), None);
        assert_eq!(from_app(&secret, &answer[..40]), None);
        assert_eq!(from_app(&secret, &seal(&plain[..70])), None);
        assert_eq!(from_app(&secret, &seal(&[])), None);
        let mut wrong = answer;
        *wrong.last_mut().unwrap() ^= 1;
        assert_eq!(from_app(&secret, &wrong), None);
    }
}
