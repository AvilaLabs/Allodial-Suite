//! What one app on a phone gives to another, so that nobody types their words twice (docs/WELCOME.md section 6).
//!
//! An app has the words for a moment while a key is made or typed. It then also makes the parts that the other apps need, and keeps
//! them sealed. The words, the entropy and the root are never in one, and neither is a private owner key.
//!
//!   part    = 3 || mark of the key (8) || app (1) || watches || generation (4) || everyday branch of this app (64) || rest
//!   watches = count (1) || count times: wallet (4) || public key (33) || chain code (32) || hash-based owner key (32)
//!
//!   rest    = for 1, Messages: the public key that old messages are sealed for (32)
//!             for 2, Pay:      0, or 1 and the first account for test coins (64)
//!             for 3, Drive:    the number of the key that it encrypts with (4), and the key (32)

use crate::crypto::{self, th, Key};
use crate::keys::{self, Branch, Numbered, Watched, WALLETS};
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, Secp256k1, SecretKey};

/// The versions before had no owner keys for the other apps, and a key of Drive that was made in another way.
const VERSION: u8 = 3;
const HEAD: usize = 9;
const MESSAGES: u8 = 1;
const PAY: u8 = 2;
const DRIVE: u8 = 3;
/// How many wallets there can be, with those of later apps.
const WALLETS_MOST: u8 = 8;

/// What is in every part.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Part<T> {
    /// By this two apps can tell if they have the same key.
    pub mark: [u8; 8],
    /// Always all three of `keys::WALLETS`, in that order.
    pub watches: [Watched; 3],
    /// The everyday branch of this app's own wallet, and its generation.
    pub generation: u32,
    pub branch: Branch,
    pub own: T,
}

/// The public key that old messages are sealed for.
pub type OfMessages = Key;
/// The first account of Pay, for test coins. None if this part has no money in it.
pub type OfPay = Option<Branch>;
/// What Drive encrypts with. Its generation isn't that of the everyday branch, which is only for sharing.
pub type OfDrive = Numbered;

pub(crate) fn write_watches(all: &[Watched; 3]) -> Vec<u8> {
    let mut out = vec![all.len() as u8];
    for w in all {
        out.extend([&w.wallet.to_be_bytes()[..], &w.key, &w.chain, &w.hash_owner].concat());
    }
    out
}

/// The front of a part, up to and with the everyday branch.
fn front(seed: &[u8; 64], app: u8, wallet: u32) -> Vec<u8> {
    let mut out = [&[VERSION][..], &keys::mark(seed), &[app]].concat();
    out.extend(write_watches(&WALLETS.map(|w| keys::watched(seed, w))));
    let b = keys::first_branch(seed, wallet);
    out.extend([&[0; 4][..], &b.key, &b.chain].concat());
    out
}

/// With this, Messages can write and answer as somebody. It can't open old messages, and nothing in it opens a file.
pub fn for_messages(seed: &[u8; 64]) -> Vec<u8> {
    [&front(seed, MESSAGES, keys::CHAT)[..], &keys::seal_for(seed)].concat()
}

/// With this, Pay can spend what is on the first account, and talk to people as somebody.
pub fn for_pay(seed: &[u8; 64]) -> Vec<u8> {
    let coins = keys::first_account(seed);
    [&front(seed, PAY, keys::PAY)[..], &[1], &coins.key, &coins.chain].concat()
}

/// With this, Drive can open and change the files, and share as somebody.
pub fn for_drive(seed: &[u8; 64]) -> Vec<u8> {
    let (number, key) = keys::for_drive(seed, 0);
    [&front(seed, DRIVE, keys::FILE)[..], &number.to_be_bytes(), &key].concat()
}

/// Reads one field after the other. None if there is nothing more, or if it isn't what it should be.
pub(crate) struct Fields<'a>(pub(crate) &'a [u8]);

impl Fields<'_> {
    pub(crate) fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (a, rest) = self.0.split_first_chunk()?;
        self.0 = rest;
        Some(*a)
    }

    pub(crate) fn number(&mut self) -> Option<u32> {
        self.take().map(u32::from_be_bytes)
    }

    pub(crate) fn branch(&mut self) -> Option<Branch> {
        let b = Branch { key: self.take()?, chain: self.take()? };
        SecretKey::from_slice(&b.key).is_ok().then_some(b)
    }

    pub(crate) fn watches(&mut self) -> Option<[Watched; 3]> {
        let [count] = self.take()?;
        let mut all: Vec<Watched> = vec![];
        if count > WALLETS_MOST {
            return None;
        }
        for _ in 0..count {
            let w =
                Watched { wallet: self.number()?, key: self.take()?, chain: self.take()?, hash_owner: self.take()? };
            PublicKey::from_slice(&w.key).ok()?;
            if all.iter().any(|a| a.wallet == w.wallet) {
                return None;
            }
            all.push(w);
        }
        // One that this version doesn't know is for a later app.
        let find = |wallet| all.iter().find(|w| w.wallet == wallet).cloned();
        Some([find(WALLETS[0])?, find(WALLETS[1])?, find(WALLETS[2])?])
    }
}

/// Reads a part for this app, if it is one of this version.
fn read<T>(part: &[u8], app: u8, own: impl FnOnce(&mut Fields) -> Option<T>) -> Option<Part<T>> {
    let mut f = Fields(part);
    let ([version], mark, [whose]) = (f.take()?, f.take()?, f.take()?);
    if (version, whose) != (VERSION, app) {
        return None;
    }
    let (watches, generation, branch) = (f.watches()?, f.number()?, f.branch()?);
    let own = own(&mut f)?;
    f.0.is_empty().then_some(Part { mark, watches, generation, branch, own })
}

pub fn messages(part: &[u8]) -> Option<Part<OfMessages>> {
    read(part, MESSAGES, |f| f.take())
}

pub fn pay(part: &[u8]) -> Option<Part<OfPay>> {
    read(part, PAY, |f| match f.take()? {
        [0] => Some(None),
        [1] => f.branch().map(Some),
        _ => None,
    })
}

pub fn drive(part: &[u8]) -> Option<Part<OfDrive>> {
    read(part, DRIVE, |f| Some((f.number()?, f.take()?)))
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
///   7  the part for Pay, from the words `a`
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
        7 => Some(for_pay(&seed()?)),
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

    /// Whether somebody reads this, for each of the three apps.
    fn read_by(b: &[u8]) -> [bool; 3] {
        [messages(b).is_some(), pay(b).is_some(), drive(b).is_some()]
    }

    fn parts() -> [Vec<u8>; 3] {
        let seed = keys::seed(ABOUT).unwrap();
        [for_messages(&seed), for_pay(&seed), for_drive(&seed)]
    }

    #[test]
    fn a_part_is_read_as_it_was_written() {
        let seed = keys::seed(ABOUT).unwrap();
        let [m, p, d] = parts();
        fn part<T>(seed: &[u8; 64], wallet: u32, own: T) -> Option<Part<T>> {
            let watches = WALLETS.map(|w| keys::watched(seed, w));
            Some(Part { mark: keys::mark(seed), watches, generation: 0, branch: keys::first_branch(seed, wallet), own })
        }
        assert_eq!(messages(&m), part(&seed, keys::CHAT, keys::seal_for(&seed)));
        assert_eq!(pay(&p), part(&seed, keys::PAY, Some(keys::first_account(&seed))));
        assert_eq!(drive(&d), part(&seed, keys::FILE, keys::from_words(ABOUT, 0).unwrap()[0]));
        // The two generations of Drive don't have to be the same.
        let mut later = d.clone();
        let n = d.len();
        later[n - 36..n - 32].copy_from_slice(&[0, 0, 0, 9]);
        later[n - 104..n - 100].copy_from_slice(&[0, 0, 0, 7]);
        let later = drive(&later).unwrap();
        assert_eq!((later.generation, later.own.0), (7, 9));
    }

    /// Another program worked out the same ones, from the same words.
    #[test]
    fn the_same_parts_as_another_program_makes() {
        let hex = |b: &[u8]| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
        let short = parts().map(|p| (p.len(), hex(&crypto::sha256(&p)[..8])));
        let want = [(414, "08726cf893a2e331"), (447, "adf92360487b774e"), (418, "bc268eb5c51bdf75")];
        assert_eq!(short, want.map(|(n, h)| (n, h.to_string())));
    }

    #[test]
    fn a_part_that_is_wrong_is_refused() {
        for (i, part) in parts().iter().enumerate() {
            let only: [bool; 3] = std::array::from_fn(|k| k == i);
            assert_eq!(read_by(part), only, "each app only its own");
            let with = |at: usize, b: &[u8]| [&part[..at], b, &part[at + b.len()..]].concat();
            let (first, second) = (HEAD + 2, HEAD + 2 + 101);
            let mut bad: Vec<(Vec<u8>, &str)> = (0..part.len()).map(|n| (part[..n].to_vec(), "cut off")).collect();
            bad.extend((0..=9).filter(|v| *v != VERSION).map(|v| (with(0, &[v]), "another version")));
            bad.extend([0, 4, 255].map(|a| (with(HEAD, &[a]), "an app that isn't there")));
            bad.push(([&part[..], &[0]].concat(), "more behind it"));
            bad.extend([0, 1, 2, 4, 9, 255].map(|n| (with(HEAD + 1, &[n]), "another number of wallets")));
            bad.push((with(second, &part[first..first + 101]), "a wallet twice"));
            bad.push((with(first, &[0, 0, 0, 5]), "without one of our wallets"));
            bad.push((with(first + 5, &[0xff; 32]), "a key off the curve"));
            bad.push((with(first + 4, &[4]), "a key of another form"));
            bad.push((with(first + 3 * 101 + 4, &[0; 32]), "no private key"));
            bad.push((with(first + 3 * 101 + 4, &[0xff; 32]), "no private key"));
            for (b, why) in bad {
                assert_eq!(read_by(&b), [false; 3], "{why}");
            }
        }
    }

    #[test]
    fn a_wallet_of_a_later_app_is_passed_over() {
        for (i, part) in parts().iter().enumerate() {
            let at = HEAD + 2;
            let mut later = part[at..at + 101].to_vec();
            let add = |n: u8, more: &[u8], place: usize| {
                let place = at + place * 101;
                [&part[..at - 1], &[n], &part[at..place], more, &part[place..]].concat()
            };
            later[..4].copy_from_slice(&[0, 0, 0, 5]);
            for place in 0..=3 {
                let more = add(4, &later, place);
                let same = match i {
                    0 => messages(&more) == messages(part),
                    1 => pay(&more) == pay(part),
                    _ => drive(&more) == drive(part),
                };
                assert!(same && read_by(&more)[i], "{i} {place}");
            }
            let many = |n: u8| {
                let all = (0..n).flat_map(|k| [&[1, 0, 0, k][..], &later[4..]].concat()).collect::<Vec<u8>>();
                add(3 + n, &all, 3)
            };
            assert_eq!((read_by(&many(5))[i], read_by(&many(6))[i]), (true, false), "eight and nine");
            later[4] = 9;
            assert!(!read_by(&add(4, &later, 3))[i], "also there the key has to be one");
        }
    }

    #[test]
    fn a_part_of_pay_without_money() {
        let [_, p, _] = parts();
        let front = &p[..p.len() - 65];
        let with = |rest: &[u8]| pay(&[front, rest].concat());
        assert_eq!(with(&[0]).unwrap().own, None);
        assert_eq!(with(&[0]).unwrap().branch, pay(&p).unwrap().branch);
        for bad in [&[][..], &[0; 65], &[1], &[1; 64], &[2], &[&[2], &p[p.len() - 64..]].concat()] {
            assert_eq!(with(bad), None);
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
        for (what, part) in [(5, 2), (6, 0), (7, 1)] {
            assert_eq!(run(what, random(0), ABOUT.as_bytes(), &[]).unwrap(), parts()[part]);
        }
        for what in 0..9 {
            for a in [&[][..], &[0; 5], &[0xff; 40]] {
                assert!(what == 0 || run(what, random(0), a, &[0; 50]).is_none());
            }
        }
    }
}
