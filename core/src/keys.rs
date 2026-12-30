//! The keys everything else is made from.
//!
//! Allodial Key has a key for encryption for each program that asks for one (docs/PROTOCOL.md section 12 there). It is
//! made from the everyday key for the name of the program and the chain code beside it, both at
//!
//!   m / 75698983' / identity' / 1' / generation' / c0' / c1' / c2' / c3'
//!
//! and nobody can work out the everyday key from it. The public half of the everyday key is known to others. The chain code never
//! leaves, so somebody who can work out a private key from its public half still doesn't get this one. Either the app gives it and the
//! words stay where they are, or the words are typed in here, and both ways lead to the same key. Everything after this only sees a list
//! of `Numbered`.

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
const WORDS: &str = include_str!("bip39-english.txt");

fn hmac512(key: &[u8], parts: &[&[u8]]) -> [u8; 64] {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    for p in parts {
        m.update(p);
    }
    m.finalize().into_bytes().into()
}

/// The words of BIP39, one in each line.
pub fn list() -> &'static str {
    WORDS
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
    Ok(pbkdf2(phrase.as_bytes(), b"mnemonic", 2048))
}

/// PBKDF2 with HMAC-SHA512, its first 64 bytes.
pub(crate) fn pbkdf2(secret: &[u8], salt: &[u8], rounds: u32) -> [u8; 64] {
    let keyed = <Hmac<Sha512> as Mac>::new_from_slice(secret).expect("any length");
    let mut u: [u8; 64] =
        keyed.clone().chain_update(salt).chain_update(1u32.to_be_bytes()).finalize().into_bytes().into();
    let mut out = u;
    for _ in 1..rounds {
        u = keyed.clone().chain_update(u).finalize().into_bytes().into();
        out.iter_mut().zip(u).for_each(|(o, x)| *o ^= x);
    }
    out
}

/// As often as Allodial Key does it for a seed that it keeps on a computer.
pub const ROUNDS: u32 = 1_200_000;

/// What a key is sealed under that somebody opens with a password.
pub fn from_password(password: &str, salt: &[u8; 16], rounds: u32) -> Key {
    pbkdf2(password.as_bytes(), salt, rounds)[..32].try_into().expect("half")
}

/// The private key and the chain code at a path from the seed, as BIP32 has it. Only `for_messages` gives a chain code to anybody, and
/// `for_drive` something made from one.
fn derive(seed: &[u8; 64], path: impl IntoIterator<Item = u32>) -> (SecretKey, Key) {
    let i = hmac512(b"Bitcoin seed", &[seed]);
    let mut key = SecretKey::from_slice(&i[..32]).expect("fails once in 2^127");
    let mut chain: [u8; 32] = i[32..].try_into().expect("half");
    for step in path {
        let i = if step >= HARD {
            hmac512(&chain, &[&[0], &key.secret_bytes(), &step.to_be_bytes()])
        } else {
            let public = key.public_key(&Secp256k1::signing_only()).serialize();
            hmac512(&chain, &[&public, &step.to_be_bytes()])
        };
        let add = Scalar::from_be_bytes(i[..32].try_into().expect("half")).expect("fails once in 2^127");
        key = key.add_tweak(&add).expect("fails once in 2^256");
        chain = i[32..].try_into().expect("half");
    }
    (key, chain)
}

/// The four steps that stand for a context.
fn context_steps(context: &str) -> [u32; 4] {
    let h = th("authority/v0/context", &[context.as_bytes()]);
    std::array::from_fn(|i| u32::from_be_bytes(h[4 * i..4 * i + 4].try_into().expect("four")) & !HARD)
}

/// The everyday key for a context. Every step is hardened, so it only takes private keys.
pub fn everyday(seed: &[u8; 64], identity: u32, generation: u32, context: &str) -> Key {
    with_chain(seed, identity, generation, context).0
}

/// The same with the chain code of the last step.
fn with_chain(seed: &[u8; 64], identity: u32, generation: u32, context: &str) -> (Key, Key) {
    let path = [PURPOSE, identity, 1, generation].into_iter().chain(context_steps(context));
    let (key, chain) = derive(seed, path.map(|s| s | HARD));
    (key.secret_bytes(), chain)
}

/// What Allodial Key calls the mark of a seed: the first 8 bytes of a public key of it that nothing else uses. It is no secret, and
/// two apps can tell by it if they have the same key.
pub fn mark(seed: &[u8; 64]) -> [u8; 8] {
    let path = [PURPOSE | HARD, HARD, HARD].into_iter().chain(context_steps("allodial-key.mark"));
    let key = derive(seed, path).0.x_only_public_key(&Secp256k1::signing_only()).0;
    key.serialize()[..8].try_into().expect("eight")
}

/// What the drawing of a key is made from (web/keymark.js). It comes from the mark alone, so whoever has the mark can draw it.
pub fn drawing(mark: &[u8; 8]) -> [u8; 16] {
    th("allodial-suite/v0/drawing", &[mark])[..16].try_into().expect("half")
}

/// "CHAT" and "SEAL" in ASCII decimal, the wallets that Messages has in the tree of the key (messages/src/tree.rs).
const CHAT: u32 = 67_726_584;
const SEAL: u32 = 83_696_576;

/// All that Messages gets from a key that another app was opened with.
///
/// The steps under the owner branch aren't hardened. Whoever has the watch-only key, its chain code and the private owner key of any
/// one context can work out the private key of the whole branch. So no private owner key may ever be in here or beside it.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Messages {
    /// The public key and the chain code of the owner branch.
    pub watch: ([u8; 33], Key),
    /// The private key and the chain code of generation 0 of the everyday keys. Every step above and below is hardened.
    pub branch: (Key, Key),
    /// The public key that old messages are sealed for.
    pub seal: Key,
}

pub(crate) fn for_messages(seed: &[u8; 64]) -> Messages {
    let secp = Secp256k1::signing_only();
    let (owner, owner_chain) = derive(seed, [PURPOSE, CHAT, 0].map(|s| s | HARD));
    let (branch, branch_chain) = derive(seed, [PURPOSE, CHAT, 1, 0].map(|s| s | HARD));
    Messages {
        watch: (owner.public_key(&secp).serialize(), owner_chain),
        branch: (branch.secret_bytes(), branch_chain),
        seal: old_messages(seed).x_only_public_key(&secp).0.serialize(),
    }
}

/// What opens old messages. Only its public half goes to an app.
fn old_messages(seed: &[u8; 64]) -> SecretKey {
    let path = [PURPOSE, SEAL, 1, 0].into_iter().chain(context_steps("chat/old"));
    derive(seed, path.map(|s| s | HARD)).0
}

/// The key that Drive encrypts with, and its number.
pub(crate) fn for_drive(seed: &[u8; 64], generation: u32) -> Numbered {
    (generation, encryption_key(&[with_chain(seed, 0, generation, CONTEXT)]))
}

/// The keys from words, for each generation up to `newest`. The oldest is first.
pub fn from_words(words: &str, newest: u32) -> Result<Vec<Numbered>, String> {
    let seed = seed(words)?;
    Ok((0..=newest).map(|g| for_drive(&seed, g)).collect())
}

/// What a program encrypts with, from the everyday key and its chain code of each seed, in the order of the seeds. Somebody who types
/// words here has one seed.
fn encryption_key(seeds: &[(Key, Key)]) -> Key {
    let all: Vec<&[u8]> = seeds.iter().flat_map(|(key, chain)| [&key[..], chain]).collect();
    th("authority/v0/encryption-key-2", &[&th("authority/v0/everyday-hash", &all)])
}

/// Twelve words for a new key. They come from the random source of the system, and `more` is mixed in, which is when and where
/// somebody moved the mouse or pressed a key. The first is enough on its own, and mixing in the second can't weaken it. If the
/// source gives something that clearly isn't random, there are no words at all, and nothing else takes its place.
pub fn fresh_words(random: impl FnMut(&mut [u8]), more: &[u8]) -> Result<String, String> {
    let (one, two) = drawn(random)?;
    let all = th("allodial-suite/new-words", &[&one, &two, more]);
    Ok(new_words(all[..16].try_into().expect("half")))
}

/// 512 bits from the random source of the system, or nothing if what it gives clearly isn't random.
pub(crate) fn drawn(mut random: impl FnMut(&mut [u8])) -> Result<(Key, Key), String> {
    let (mut one, mut two) = ([0; 32], [0; 32]);
    random(&mut one);
    random(&mut two);
    // 32 random bytes with fewer than 16 different ones among them won't come up by chance.
    let poor = |b: &Key| b.iter().collect::<std::collections::BTreeSet<_>>().len() < 16;
    if poor(&one) || poor(&two) || one == two {
        return Err("the random source of this computer doesn't work, so no key was made".into());
    }
    Ok((one, two))
}

/// Twelve words for 16 bytes, as BIP39 has it.
fn new_words(random: &[u8; 16]) -> String {
    let all = u128::from_be_bytes(*random);
    let sum = u128::from(crypto::sha256(random)[0] >> 4);
    let list: Vec<&str> = WORDS.split_whitespace().collect();
    // 128 bits and 4 more to check them, 11 for each word.
    let word = |i: u32| {
        if i < 11 {
            (all >> (117 - 11 * i)) & 2047
        } else {
            (all & 127) << 4 | sum
        }
    };
    (0..12).map(|i| list[word(i) as usize]).collect::<Vec<_>>().join(" ")
}

// ---- from the Allodial Key app ------------------------------------------------------------------------

/// What the app is given, so that only whoever has `secret` can read its answer. A secret is used once.
pub fn ask(secret: &[u8; 32]) -> Option<[u8; 33]> {
    Some(SecretKey::from_slice(secret).ok()?.public_key(&Secp256k1::signing_only()).serialize())
}

/// The keys in the app's answer. The oldest is first, as in `from_words`, so the last one is the one to write with.
///
/// The answer is a point of the app's, and then a generation and a key as often as there are keys, sealed for the two
/// points together. There the one to write with comes first. It is put in order here once more, because somebody who stole the everyday
/// key of one generation can make every key of that one, and none of those may ever count as newer than a key that came later.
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
    let mut keys: Vec<Numbered> = pairs.iter().rev().map(pair).collect();
    keys.sort_by_key(|k| k.0); // those with the same number stay as they are
    Some(keys)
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

    /// Against what Allodial Key's own code gives (host/authority/keys.py there).
    #[test]
    fn same_marks_as_allodial_key() {
        let other = "legal winner thank year wave sausage worth useful legal winner thank yellow";
        for (words, want, drawn) in [
            (ABOUT, "0b64ebfc287ba56f", "2e34986266b3855a7b297d6c5bfb2763"),
            (other, "3b32e028bdeeb6c5", "194072edd49d7aaa9e1a9893e1633828"),
        ] {
            let m = mark(&seed(words).unwrap());
            assert_eq!((hex(&m), hex(&drawing(&m))), (want.into(), drawn.into()));
        }
    }

    /// Goes up from what may be the private owner key of a context to the private key of the owner branch, with nothing but the
    /// watch-only key and its chain code. This is why no such key may be in a part.
    fn climbs(watch: &([u8; 33], Key), leaf: &[u8], context: &str) -> Option<SecretKey> {
        let secp = Secp256k1::new();
        let (mut point, mut chain, mut tweaks) = (PublicKey::from_slice(&watch.0).unwrap(), watch.1, vec![]);
        for step in context_steps(context) {
            let i = hmac512(&chain, &[&point.serialize(), &step.to_be_bytes()]);
            let add = SecretKey::from_slice(&i[..32]).unwrap();
            point = point.add_exp_tweak(&secp, &add.into()).unwrap();
            chain = i[32..].try_into().unwrap();
            tweaks.push(add);
        }
        // The public half has one sign only, so both are tried.
        let leaf = SecretKey::from_slice(leaf).ok()?;
        [leaf, leaf.negate()].into_iter().find_map(|k| {
            let up = tweaks.iter().try_fold(k, |k, t| k.add_tweak(&t.negate().into())).ok()?;
            (up.public_key(&secp).serialize() == watch.0).then_some(up)
        })
    }

    #[test]
    fn a_part_has_only_its_fields_and_leads_nowhere_else() {
        let (seed, secp) = (seed(ABOUT).unwrap(), Secp256k1::signing_only());
        let (m, d) = (crate::part::for_messages(&seed), crate::part::for_drive(&seed));
        let parts = for_messages(&seed);
        let first = |version| [&[version][..], &mark(&seed)].concat();
        let fields = [&parts.watch.0[..], &parts.watch.1, &parts.branch.0, &parts.branch.1, &parts.seal].concat();
        assert_eq!(m, [&first(1)[..], &fields].concat());
        assert_eq!(d, [&first(2)[..], &[0; 4], &from_words(ABOUT, 0).unwrap()[0].1].concat());

        // What somebody would like to have, as a private key.
        let at = |path: &[u32]| derive(&seed, path.iter().map(|s| s | HARD));
        let mut never = vec![at(&[]), at(&[PURPOSE]), (old_messages(&seed), [0; 32])];
        for wallet in [0, 1, CHAT, SEAL] {
            // The chain code of CHAT's owner branch is one of the fields, and its private key isn't.
            let owner = at(&[PURPOSE, wallet, 0]);
            never.extend([at(&[PURPOSE, wallet]), (owner.0, if wallet == CHAT { [0; 32] } else { owner.1 })]);
            never.push(at(&[PURPOSE, wallet, 1]));
            never.push(at(&[PURPOSE, wallet, 1, 1]));
            if wallet != CHAT {
                never.push(at(&[PURPOSE, wallet, 1, 0]));
            }
        }
        never.push((SecretKey::from_slice(&for_drive(&seed, 1).1).unwrap(), [0; 32]));
        never.push(at(&[&[PURPOSE, 0, 1, 0][..], &context_steps(CONTEXT)].concat()));
        let contexts = ["chat/old", "allodial-key.mark", CONTEXT, "chat"];
        let chains = [parts.watch.1, parts.branch.1];
        for part in [&m, &d] {
            for w in part.windows(32) {
                let Ok(k) = SecretKey::from_slice(w) else {
                    continue;
                };
                assert!(never.iter().all(|n| n.0 != k && n.0 != k.negate() && n.1[..] != w[..]));
                assert!(contexts.iter().all(|c| climbs(&parts.watch, w, c).is_none()));
                // One step down from anything in it, with either chain code, isn't one of them either.
                for (chain, step) in chains.iter().flat_map(|c| [0, 1, 2, SEAL, CHAT].map(|s| (c, s))) {
                    for (step, from) in
                        [(step, &k.public_key(&secp).serialize()[..]), (step | HARD, &[&[0], w].concat())]
                    {
                        let i = hmac512(chain, &[from, &step.to_be_bytes()]);
                        let child = k.add_tweak(&Scalar::from_be_bytes(i[..32].try_into().unwrap()).unwrap()).unwrap();
                        assert!(never.iter().all(|n| n.0 != child));
                    }
                }
            }
        }

        // The way up is there as soon as one private owner key is, so the test would see it.
        for c in contexts {
            let path = [PURPOSE | HARD, CHAT | HARD, HARD].into_iter().chain(context_steps(c));
            let leaf = derive(&seed, path).0.secret_bytes();
            assert_eq!(climbs(&parts.watch, &leaf, c), Some(at(&[PURPOSE, CHAT, 0]).0));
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

    #[test]
    fn no_words_from_a_source_that_is_broken() {
        assert!(fresh_words(|_| (), b"mouse").is_err(), "gives nothing");
        assert!(fresh_words(|b| b.fill(7), b"mouse").is_err(), "always the same byte");
        assert!(fresh_words(|b| b.copy_from_slice(&crypto::sha256(b"x")), b"mouse").is_err(), "the same each time");
        let mut n = 0u8;
        let counter = |b: &mut [u8]| {
            n += 1;
            b.fill(0);
            b[0] = n;
        };
        assert!(fresh_words(counter, b"mouse").is_err(), "hardly anything");
    }

    #[test]
    fn both_sources_count() {
        let from = |start: u8, more: &[u8]| {
            let mut n = start;
            fresh_words(
                |b| {
                    n += 1;
                    b.copy_from_slice(&crypto::sha256(&[n]));
                },
                more,
            )
            .unwrap()
        };
        assert_eq!(from(0, b"a"), from(0, b"a"));
        assert_ne!(from(0, b"a"), from(0, b"b"));
        assert_ne!(from(0, b"a"), from(9, b"a"));
        assert!(seed(&from(0, b"a")).is_ok());
    }

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// Against the examples that Allodial Key has for this, which were worked out once more with other code.
    #[test]
    fn the_key_for_encryption() {
        let two = "legal winner thank year wave sausage worth useful legal winner thank yellow";
        let at = |words, generation| with_chain(&seed(words).unwrap(), 0, generation, CONTEXT);
        let both = |k: (Key, Key)| (hex(&k.0), hex(&k.1));
        for (words, generation, key, chain) in [
            (
                ABOUT,
                0,
                "1d6429928780366fa14c75b133da4b0aa67bddecf9f7b82423772b20c4efb16e",
                "333376bbdbab80dca6291c893fc541844b2a71ebefe92bd275761b0fc851077a",
            ),
            (
                ABOUT,
                1,
                "968cd9450a2c85d0d7834d3735e4d95760ce6e077030180c76c5c482d0af69b5",
                "a36d00db38d8ed38b0d6cf0f84d1f0825d829f5200bf0bcfa8e4f54f9b95e881",
            ),
            (
                two,
                0,
                "fad8c48dad4a496eba8871d1bc7a070f65de217b031bed4cb4414dfe49891323",
                "d934c9d37088c55e18629dac66ef8c3c89d2c9b894e7a9586669965d9b2765a6",
            ),
        ] {
            assert_eq!(both(at(words, generation)), (key.into(), chain.into()));
        }
        let words = from_words(ABOUT, 1).unwrap();
        assert_eq!(
            words.iter().map(|k| (k.0, hex(&k.1))).collect::<Vec<_>>(),
            [
                (0, "61ebb87a093ba7c67f395150adb0a4a13df08db761db8aa05ce09dad254c4a38".into()),
                (1, "e41db7df48f1fd8dac601eb39d0e9e8249838f3ccb6487f8dcf9122a47603d2f".into())
            ]
        );
        let of_both = encryption_key(&[at(ABOUT, 0), at(two, 0)]);
        assert_eq!(hex(&of_both), "810b0116efad8f4de3f400388cee0bdf7d1bd3a49ab4856ee67eaa2b44f339e5");
        assert_ne!(of_both, encryption_key(&[at(two, 0), at(ABOUT, 0)]), "the order counts");

        // The app gives the same one.
        let mut secret = [0; 32];
        secret[31] = 5;
        let (ours, app) = (ask(&secret).unwrap(), [9; 32]);
        assert_eq!(hex(&ours), "022f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4");
        let theirs = ask(&app).unwrap();
        let shared = SharedSecret::new(&PublicKey::from_slice(&ours).unwrap(), &SecretKey::from_slice(&app).unwrap());
        let key = th("authority/v0/key-answer", &[&shared.secret_bytes(), &ours, &theirs, CONTEXT.as_bytes()]);
        let plain = unhex(
            "00000001e41db7df48f1fd8dac601eb39d0e9e8249838f3ccb6487f8dcf9122a47603d2f\
             0000000061ebb87a093ba7c67f395150adb0a4a13df08db761db8aa05ce09dad254c4a38",
        );
        let answer = [&theirs[..], &crypto::seal(&key, &plain)].concat();
        assert_eq!(from_app(&secret, &answer).unwrap(), words);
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
        // One of an earlier generation is never the one to write with, wherever it stands.
        let first: Vec<u8> =
            [2, 0, 1].iter().flat_map(|&i: &usize| [&all[i].0.to_be_bytes()[..], &all[i].1].concat()).collect();
        assert_eq!(from_app(&secret, &seal(&first)).unwrap(), [all[2], all[1], all[0]]);
        assert_eq!(from_app(&[6; 32], &answer), None);
        assert_eq!(from_app(&secret, &answer[..40]), None);
        assert_eq!(from_app(&secret, &seal(&plain[..70])), None);
        assert_eq!(from_app(&secret, &seal(&[])), None);
        let mut wrong = answer;
        *wrong.last_mut().unwrap() ^= 1;
        assert_eq!(from_app(&secret, &wrong), None);
    }

    /// Made with hashlib.pbkdf2_hmac of Python.
    #[test]
    fn a_password_gives_the_same_key_as_elsewhere() {
        let key = from_password("four quiet hedgehogs", &[7; 16], 1000);
        assert_eq!(hex(&key), "066927a9ff71b82ca3d6b6a3c3a380ec0713c94b450ab09f8a953ed01fa0a5c5");
    }

    #[test]
    fn mistyped_words_are_noticed() {
        assert!(seed(&ABOUT.replace("about", "abandon")).unwrap_err().contains("fit together"));
        assert!(seed(&ABOUT.replace("about", "abuot")).unwrap_err().contains("word 12"));
        assert!(seed("abandon about").unwrap_err().contains("2 words"));
    }
}
