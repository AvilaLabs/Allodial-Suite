//! From the words to the key everything else is made from.
//!
//! It is Allodial Key's everyday key for the context "allodial-suite" (DESIGN.md section 3 there):
//!
//!   m / 75698983' / identity' / 1' / generation' / c0' / c1' / c2' / c3'

use crate::crypto::{th, Key};
use hmac::{Hmac, Mac};
use secp256k1::{Scalar, SecretKey};
use sha2::Sha512;

pub const CONTEXT: &str = "allodial-suite";
const PURPOSE: u32 = 75_698_983;
const HARD: u32 = 0x8000_0000;
const WORDS: &str = include_str!("bip39-english.txt");

fn hmac512(key: &[u8], parts: &[&[u8]]) -> [u8; 64] {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    for p in parts {
        m.update(p);
    }
    m.finalize().into_bytes().into()
}

/// The BIP39 seed. Says what is wrong with the words if something is.
pub fn seed(words: &str) -> Result<[u8; 64], String> {
    let list: Vec<&str> = WORDS.split_whitespace().collect();
    let words: Vec<String> = words.split_whitespace().map(str::to_lowercase).collect();
    if !matches!(words.len(), 12 | 15 | 18 | 21 | 24) {
        return Err(format!("there are {} words, and it has to be 12, 15, 18, 21 or 24", words.len()));
    }
    let mut bits = Vec::new();
    for (i, w) in words.iter().enumerate() {
        let n = list.binary_search(&w.as_str()).map_err(|_| format!("word {} isn't in the list", i + 1))?;
        bits.extend((0..11).rev().map(|b| n >> b & 1 == 1));
    }
    let check = words.len() / 3;
    let entropy: Vec<u8> =
        bits[..bits.len() - check].chunks(8).map(|c| c.iter().fold(0, |a, &b| a << 1 | u8::from(b))).collect();
    let sum = crate::crypto::sha256(&entropy)[0];
    if (0..check).any(|i| bits[bits.len() - check + i] != (sum >> (7 - i) & 1 == 1)) {
        return Err("the words don't fit together, so one of them is wrong or in the wrong place".into());
    }
    // PBKDF2-HMAC-SHA512, 2048 rounds, one block.
    let phrase = words.join(" ");
    let mut u = hmac512(phrase.as_bytes(), &[b"mnemonic", &1u32.to_be_bytes()]);
    let mut out = u;
    for _ in 1..2048 {
        u = hmac512(phrase.as_bytes(), &[&u]);
        out.iter_mut().zip(u).for_each(|(o, x)| *o ^= x);
    }
    Ok(out)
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

/// What the suite uses, for each generation of the everyday key up to `generation`.
pub fn roots(words: &str, generation: u32) -> Result<Vec<Key>, String> {
    let seed = seed(words)?;
    Ok((0..=generation).map(|g| th("allodial-suite/v0/root", &[&everyday(&seed, 0, g, CONTEXT)])).collect())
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
        let s = seed(ABOUT).unwrap();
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

    #[test]
    fn mistyped_words_are_noticed() {
        assert!(seed(&ABOUT.replace("about", "abandon")).unwrap_err().contains("fit together"));
        assert!(seed(&ABOUT.replace("about", "abuot")).unwrap_err().contains("word 12"));
        assert!(seed("abandon about").unwrap_err().contains("2 words"));
    }
}
