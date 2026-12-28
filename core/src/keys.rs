//! From the words to the key everything else is made from.
//!
//! It is Allodial Key's everyday key for the context "allodial-suite" (DESIGN.md section 3 there):
//!
//!   m / 75698983' / identity' / 1' / generation' / c0' / c1' / c2' / c3'
//!
//! Either the words are typed in here, or the Allodial Key app gives the key and the words stay where they are.

use crate::crypto::{self, th, Key};
use hmac::{Hmac, Mac};
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, Scalar, Secp256k1, SecretKey};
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
    Ok((0..=generation).map(|g| root(&everyday(&seed, 0, g, CONTEXT))).collect())
}

fn root(everyday: &Key) -> Key {
    th("allodial-suite/v0/root", &[everyday])
}

/// Twelve new words. What is given has to be random.
pub fn new_words(random: &[u8; 16]) -> String {
    let all = u128::from_be_bytes(*random);
    let sum = u128::from(crypto::sha256(random)[0] >> 4);
    let list: Vec<&str> = WORDS.split_whitespace().collect();
    // 128 bits and 4 more to check them, 11 for each word.
    let word = |i: u32| if i < 11 { (all >> (117 - 11 * i)) & 2047 } else { (all & 127) << 4 | sum };
    (0..12).map(|i| list[word(i) as usize]).collect::<Vec<_>>().join(" ")
}

// ---- from the Allodial Key app ------------------------------------------------------------------------

/// What the app is given, so that only whoever has `secret` can read its answer. A secret is used once.
pub fn ask(secret: &[u8; 32]) -> Option<[u8; 33]> {
    Some(SecretKey::from_slice(secret).ok()?.public_key(&Secp256k1::signing_only()).serialize())
}

/// Stands for the key of an earlier generation that isn't known here.
pub const UNKNOWN: Key = [0; 32];

/// The app's answer has the everyday key of one or more generations, up to the one the app is at. It is a point of
/// the app's, and then the number of the first one and the keys, sealed for the two points together. This gives the
/// number, and the keys for all generations with those from before it as `UNKNOWN`.
pub fn read_answer(secret: &[u8; 32], answer: &[u8]) -> Option<(u32, Vec<Key>)> {
    let (theirs, sealed) = answer.split_at_checked(33)?;
    let (ours, mine) = (ask(secret)?, SecretKey::from_slice(secret).ok()?);
    let shared = SharedSecret::new(&PublicKey::from_slice(theirs).ok()?, &mine).secret_bytes();
    let key = th("authority/v0/program-key", &[&shared, &ours, theirs, CONTEXT.as_bytes()]);
    let plain = crypto::open(&key, sealed)?;
    let (first, keys) = plain.split_first_chunk::<4>()?;
    let (first, (keys, rest)) = (u32::from_be_bytes(*first), keys.as_chunks::<32>());
    if !rest.is_empty() || keys.is_empty() || first > 10_000 {
        return None;
    }
    let mut roots = vec![UNKNOWN; first as usize];
    roots.extend(keys.iter().map(root));
    Some((first, roots))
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
    fn new_words_are_right() {
        assert_eq!(new_words(&[0; 16]), ABOUT);
        // From the test vectors of BIP39.
        assert_eq!(
            new_words(&[0x7f; 16]),
            "legal winner thank year wave sausage worth useful legal winner thank yellow"
        );
        for i in 0..200u8 {
            let random: [u8; 16] = crypto::sha256(&[i])[..16].try_into().unwrap();
            assert!(seed(&new_words(&random)).is_ok());
        }
    }

    /// What the app would send, made here, and it is the same as with the words.
    #[test]
    fn an_answer_from_the_app() {
        let (secret, app) = ([5; 32], [9; 32]);
        let (ours, theirs) = (ask(&secret).unwrap(), ask(&app).unwrap());
        let shared = SharedSecret::new(&PublicKey::from_slice(&ours).unwrap(), &SecretKey::from_slice(&app).unwrap())
            .secret_bytes();
        let key = th("authority/v0/program-key", &[&shared, &ours, &theirs, CONTEXT.as_bytes()]);
        let s = seed(ABOUT).unwrap();
        let keys: Vec<u8> = (1..3).flat_map(|g| everyday(&s, 0, g, CONTEXT)).collect();
        let answer = [&theirs[..], &crypto::seal(&key, &[&[0, 0, 0, 1], &keys[..]].concat())].concat();
        let mut want = roots(ABOUT, 2).unwrap();
        want[0] = UNKNOWN;
        assert_eq!(read_answer(&secret, &answer), Some((1, want)));
        assert_eq!(read_answer(&[6; 32], &answer), None);
        assert_eq!(read_answer(&secret, &answer[..40]), None);
        let mut wrong = answer;
        *wrong.last_mut().unwrap() ^= 1;
        assert_eq!(read_answer(&secret, &wrong), None);
    }

    #[test]
    fn mistyped_words_are_noticed() {
        assert!(seed(&ABOUT.replace("about", "abandon")).unwrap_err().contains("fit together"));
        assert!(seed(&ABOUT.replace("about", "abuot")).unwrap_err().contains("word 12"));
        assert!(seed("abandon about").unwrap_err().contains("2 words"));
    }
}
