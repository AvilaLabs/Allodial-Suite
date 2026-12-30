//! What one app on a phone gives to another, so that nobody types their words twice (docs/WELCOME.md section 6).
//!
//! An app has the words for a moment while a key is made or typed. It then also makes the part that the other app needs, and keeps
//! it sealed. The words, the entropy and the root are never in it, and neither is a private owner key.

use crate::crypto::{self, th, Key};
use crate::keys::{self, Messages, Numbered};
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, Secp256k1, SecretKey};

/// The part for Messages, and the one for Drive. Version 1 of that had a key that was made in another way.
const MESSAGES: u8 = 1;
const DRIVE: u8 = 2;
const HEAD: usize = 9;

fn head(version: u8, seed: &[u8; 64]) -> Vec<u8> {
    [&[version][..], &keys::mark(seed)].concat()
}

/// The mark of the key that a part belongs to, and the rest of it, if it is this kind of part.
fn opened(version: u8, part: &[u8]) -> Option<([u8; 8], &[u8])> {
    let (head, rest) = part.split_at_checked(HEAD)?;
    (head[0] == version).then(|| (head[1..].try_into().expect("eight"), rest))
}

/// With this, Messages can write and answer as somebody. It can't open old messages, and nothing in it opens a file.
pub fn for_messages(seed: &[u8; 64]) -> Vec<u8> {
    let m = keys::for_messages(seed);
    [&head(MESSAGES, seed)[..], &m.watch.0, &m.watch.1, &m.branch.0, &m.branch.1, &m.seal].concat()
}

pub fn messages(part: &[u8]) -> Option<([u8; 8], Messages)> {
    let (mark, b) = opened(MESSAGES, part)?;
    if b.len() != 161 {
        return None;
    }
    let key = |at: usize| -> Key { b[at..at + 32].try_into().expect("32") };
    let watch: [u8; 33] = b[..33].try_into().expect("33");
    PublicKey::from_slice(&watch).ok()?;
    SecretKey::from_slice(&key(65)).ok()?;
    Some((mark, Messages { watch: (watch, key(33)), branch: (key(65), key(97)), seal: key(129) }))
}

/// The part for Drive is the key that it encrypts with, and its number.
pub fn for_drive(seed: &[u8; 64]) -> Vec<u8> {
    let (number, key) = keys::for_drive(seed, 0);
    [&head(DRIVE, seed)[..], &number.to_be_bytes(), &key].concat()
}

pub fn drive(part: &[u8]) -> Option<([u8; 8], Numbered)> {
    let (mark, b) = opened(DRIVE, part)?;
    let (number, key) = b.split_at_checked(4)?;
    Some((mark, (u32::from_be_bytes(number.try_into().expect("four")), key.try_into().ok()?)))
}

// ---- on the way ----------------------------------------------------------------------------------------

/// `asked` is what `keys::ask` made for this one time, and `package` the app that gets the answer, as Android names it. Nobody else can
/// read it, and it is of no use under another name.
pub fn give(random: impl FnMut(&mut [u8]), asked: &[u8], package: &str, part: &[u8]) -> Result<Vec<u8>, String> {
    let theirs = PublicKey::from_slice(asked)
        .ok()
        .filter(|_| asked.len() == 33)
        .ok_or("this isn't a question of one of our apps")?;
    let (one, two) = keys::drawn(random)?;
    let once = SecretKey::from_slice(&th("allodial-suite/v0/part-once", &[&one, &two])).expect("fails once in 2^127");
    let ours = once.public_key(&Secp256k1::signing_only()).serialize();
    let key = way(&SharedSecret::new(&theirs, &once), asked, &ours, package).ok_or("this name is too long")?;
    Ok([&ours[..], &crypto::seal(&key, part)].concat())
}

/// The part in an answer, for whoever asked with `secret`. A secret is used once.
pub fn take(secret: &Key, package: &str, answer: &[u8]) -> Option<Vec<u8>> {
    let (theirs, sealed) = answer.split_at_checked(33)?;
    let shared = SharedSecret::new(&PublicKey::from_slice(theirs).ok()?, &SecretKey::from_slice(secret).ok()?);
    crypto::open(&way(&shared, &keys::ask(secret)?, theirs, package)?, sealed)
}

fn way(shared: &SharedSecret, asked: &[u8], answered: &[u8], package: &str) -> Option<Key> {
    let long = [u8::try_from(package.len()).ok()?];
    Some(th("allodial-suite/v0/part", &[&shared.secret_bytes(), asked, answered, &long, package.as_bytes()]))
}

// ---- on the phone, until somebody asks -----------------------------------------------------------------

/// `from` is what the key store of the phone makes of the salt, which it does only after somebody has shown who they are.
fn keep(from: &[u8], salt: &[u8], part: &[u8]) -> Option<Vec<u8>> {
    Some([salt, &crypto::seal(&under(from, salt)?, part)].concat())
}

fn kept(from: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    let (salt, sealed) = sealed.split_at_checked(32)?;
    crypto::open(&under(from, salt)?, sealed)
}

fn under(from: &[u8], salt: &[u8]) -> Option<Key> {
    (from.len() == 32 && salt.len() == 32).then(|| th("allodial-suite/v0/kept-part", &[from, salt]))
}

/// All of this for the Java that the apps share (handover/). None is an answer that is wrong or can't be read.
///
///   0  a question for one time: the secret, and the point that goes to the other app
///   1  the answer to the point in `a`, which has the name of the app after it, with the part `b`
///   2  what is in the answer `b`, for the secret in `a`, which has the name of this app after it. First comes the drawing of the key
///   3  the part `b`, sealed to be kept. `a` is what the key store made, and the salt
///   4  the part in `b` that was kept
///   5  the part for Drive, from the words `a`
///   6  the part for Messages, from the words `a`
pub fn run(what: u8, mut random: impl FnMut(&mut [u8]), a: &[u8], b: &[u8]) -> Option<Vec<u8>> {
    let text = |b| std::str::from_utf8(b).ok();
    let seed = || keys::seed(text(a)?).ok();
    match what {
        0 => {
            let secret = keys::drawn(&mut random).ok()?.0;
            Some([&secret[..], &keys::ask(&secret)?].concat())
        }
        1 => {
            let (asked, name) = a.split_at_checked(33)?;
            give(random, asked, text(name)?, b).ok()
        }
        2 => {
            let (secret, name) = a.split_first_chunk::<32>()?;
            let part = take(secret, text(name)?, b)?;
            // Whether it is the right one for this app is looked at when it is used, so that it can say what is wrong.
            let mark = part.get(1..HEAD)?.try_into().expect("eight");
            Some([&keys::drawing(&mark)[..], &part].concat())
        }
        3 => keep(a.get(..32)?, a.get(32..)?, b),
        4 => kept(a, b),
        5 => Some(for_drive(&seed()?)),
        6 => Some(for_messages(&seed()?)),
        _ => None,
    }
}

// What is in a part, and that it leads to nothing else, is tested in keys.rs.
#[cfg(test)]
mod tests {
    use super::*;

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const NAME: &str = "org.avilalabs.allodialmessages";

    fn random(from: u8) -> impl FnMut(&mut [u8]) {
        let mut n = from;
        move |b| {
            n += 1;
            b.copy_from_slice(&crypto::sha256(&[n])[..b.len()]);
        }
    }

    #[test]
    fn a_part_is_read_as_it_was_written() {
        let seed = keys::seed(ABOUT).unwrap();
        let (m, d) = (for_messages(&seed), for_drive(&seed));
        assert_eq!(messages(&m), Some((keys::mark(&seed), keys::for_messages(&seed))));
        assert_eq!(drive(&d), Some((keys::mark(&seed), keys::from_words(ABOUT, 0).unwrap()[0])));
        assert_eq!((messages(&d), drive(&m)), (None, None), "the other one");
        for (part, n) in [(&m, m.len()), (&d, d.len())] {
            let (mut later, mut before) = (part.clone(), part.clone());
            later[0] = 9;
            before[0] -= 1;
            for b in [&later[..], &before, &part[..n - 1], &[&part[..], &[0]].concat(), &[]] {
                assert_eq!((messages(b), drive(b)), (None, None));
            }
        }
    }

    #[test]
    fn only_who_asked_can_read_the_answer() {
        let (secret, part) = ([5; 32], for_messages(&keys::seed(ABOUT).unwrap()));
        let asked = keys::ask(&secret).unwrap();
        let answer = give(random(0), &asked, NAME, &part).unwrap();
        assert_eq!(take(&secret, NAME, &answer).unwrap(), part);
        assert_eq!(take(&[6; 32], NAME, &answer), None, "somebody else");
        assert_eq!(take(&secret, "org.example.other", &answer), None, "under another name");
        for i in 0..answer.len() {
            let mut b = answer.clone();
            b[i] ^= 1;
            assert_eq!(take(&secret, NAME, &b), None, "byte {i} changed");
        }
        assert_eq!((take(&secret, NAME, &answer[..40]), take(&secret, NAME, &[])), (None, None));
        assert_ne!(answer, give(random(9), &asked, NAME, &part).unwrap());
        assert!(give(random(0), &asked[1..], NAME, &part).is_err());
        assert!(give(random(0), &[0; 33], NAME, &part).is_err());
        assert!(give(|b| b.fill(0), &asked, NAME, &part).is_err(), "without a random source");
        assert!(give(random(0), &asked, &"a".repeat(256), &part).is_err());
    }

    #[test]
    fn from_the_words_to_the_other_app() {
        let part = run(6, random(0), ABOUT.as_bytes(), &[]).unwrap();
        let sealed = run(3, random(0), &[[7; 32], [8; 32]].concat(), &part).unwrap();
        assert!(!sealed.windows(16).any(|w| part.windows(16).any(|p| p == w)));
        assert_eq!(run(4, random(0), &[9; 32], &sealed), None, "without the key store");
        assert_eq!(run(4, random(0), &[7; 32], &sealed[..20]), None);
        assert_eq!(run(4, random(0), &[7; 32], &sealed), Some(part.clone()));
        let question = run(0, random(0), &[], &[]).unwrap();
        let answer = run(1, random(3), &[&question[32..], NAME.as_bytes()].concat(), &part).unwrap();
        let got = run(2, random(0), &[&question[..32], NAME.as_bytes()].concat(), &answer).unwrap();
        assert_eq!(got[16..], part);
        assert_eq!(got[..16], keys::drawing(&keys::mark(&keys::seed(ABOUT).unwrap())));
        assert_eq!(run(0, |b| b.fill(1), &[], &[]), None);
        for what in 0..8 {
            for a in [&[][..], &[0; 5], &[0xff; 40]] {
                assert!(what == 0 || run(what, random(0), a, &[0; 50]).is_none());
            }
        }
    }
}
