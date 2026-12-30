//! The keys of one account: BIP32 down to the coins, BIP86 for the kind of address, BIP340 and BIP341 to sign.
//!
//!   m / 86' / coin' / (806589 + generation)' / 0 or 1 / number

use crate::net::NET;
use hmac::{Hmac, Mac};
use secp256k1::{schnorr, All, Keypair, Message, Scalar, Secp256k1, SecretKey, XOnlyPublicKey};
use sha2::Sha512;
use std::sync::OnceLock;
use suite_core::crypto::{th, Key};

pub type Random<'a> = &'a mut dyn FnMut(&mut [u8]);

/// The first account. Savings under the same words are at account 0 and the ones after it.
pub use suite_core::keys::PAY;
/// As many as Allodial Key has.
pub const GENERATIONS: u32 = 1024;
const HARD: u32 = 1 << 31;

pub(crate) fn curve() -> &'static Secp256k1<All> {
    static CURVE: OnceLock<Secp256k1<All>> = OnceLock::new();
    CURVE.get_or_init(Secp256k1::new)
}

/// A private key and its chain code.
#[derive(Clone, PartialEq, Eq)]
pub struct Branch {
    key: Key,
    chain: Key,
}

impl std::fmt::Debug for Branch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Branch(..)")
    }
}

fn halves(key: &[u8], parts: &[&[u8]]) -> (Key, Key) {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    parts.iter().for_each(|p| m.update(p));
    let h: [u8; 64] = m.finalize().into_bytes().into();
    (h[..32].try_into().expect("half"), h[32..].try_into().expect("half"))
}

impl Branch {
    pub(crate) fn root(seed: &[u8]) -> Branch {
        let (key, chain) = halves(b"Bitcoin seed", &[seed]);
        Branch { key, chain }
    }

    pub(crate) fn step(&self, i: u32) -> Branch {
        let key = SecretKey::from_slice(&self.key).expect("a private key");
        let (add, chain) = if i >= HARD {
            halves(&self.chain, &[&[0], &self.key, &i.to_be_bytes()])
        } else {
            halves(&self.chain, &[&key.public_key(curve()).serialize(), &i.to_be_bytes()])
        };
        let add = Scalar::from_be_bytes(add).expect("fails once in 2^127");
        Branch { key: key.add_tweak(&add).expect("fails once in 2^256").secret_bytes(), chain }
    }
}

pub type Mark = [u8; 8];

pub(crate) fn mark(marks: &Key, what: &str, parts: &[&[u8]]) -> Mark {
    halves(&th(what, &[marks]), parts).0[..8].try_into().expect("eight")
}

/// It takes as long for a wrong one as for the right one.
pub(crate) fn same(a: &Mark, b: &Mark) -> bool {
    a.iter().zip(b).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

/// Which key of an account.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Hash)]
pub struct Place {
    pub generation: u32,
    /// For change, and not to give out.
    pub change: bool,
    pub number: u32,
}

/// The account of one phone. This is all the phone keeps, and nothing beside or above it can be worked out from it.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Account {
    pub generation: u32,
    /// The branches for receiving and for change, so that they aren't worked out each time.
    at: Branch,
    two: [Branch; 2],
}

impl Account {
    /// The seed is only needed for this one step. It says whose account comes out: `keys::seed` in the base makes it from words.
    pub fn new(seed: &[u8; 64], generation: u32) -> Account {
        assert!(generation < GENERATIONS);
        let b = [86, NET.coin, PAY + generation].iter().fold(Branch::root(seed), |b, i| b.step(i | HARD));
        Account::from(generation, b)
    }

    fn from(generation: u32, at: Branch) -> Account {
        Account { generation, two: [at.step(0), at.step(1)], at }
    }

    /// For the phone's sealed notes.
    pub fn write(&self) -> Vec<u8> {
        [&self.generation.to_be_bytes()[..], &self.at.key, &self.at.chain].concat()
    }

    pub fn read(b: &[u8]) -> Option<Account> {
        let generation = u32::from_be_bytes(b.get(..4)?.try_into().ok()?);
        let (key, chain) = (b.get(4..36)?.try_into().ok()?, b.get(36..)?.try_into().ok()?);
        SecretKey::from_slice(&key as &[u8; 32]).ok().filter(|_| generation < GENERATIONS)?;
        Some(Account::from(generation, Branch { key, chain }))
    }

    /// The pair that spends what was paid to the address with this number.
    fn pair(&self, change: bool, number: u32) -> Keypair {
        let b = self.two[usize::from(change)].step(number & !HARD);
        tweaked(&Keypair::from_seckey_slice(curve(), &b.key).expect("a private key"), None)
    }

    /// Eight bytes that only phones with these words can make. Who shows them has got them from us, since they are never on the chain.
    pub(crate) fn mark(&self, what: &str, parts: &[&[u8]]) -> Mark {
        mark(&self.marks(), what, parts)
    }

    /// What the marks are made with. No key for money can be worked out from it.
    pub(crate) fn marks(&self) -> Key {
        th("allodial-suite/v0/pay/marks", &[&self.at.key])
    }

    pub fn address(&self, change: bool, number: u32) -> [u8; 32] {
        self.pair(change, number).x_only_public_key().0.serialize()
    }

    /// Signs, and checks the signature before anybody gets it.
    pub(crate) fn sign(&self, change: bool, number: u32, hash: &[u8; 32], random: Random) -> [u8; 64] {
        let k = self.pair(change, number);
        let mut aux = [0; 32];
        random(&mut aux);
        let s = curve().sign_schnorr_with_aux_rand(&Message::from_digest(*hash), &k, &aux).serialize();
        assert!(signed(&k.x_only_public_key().0.serialize(), hash, &s), "a signature that doesn't fit");
        s
    }
}

/// BIP341: the key that is seen on the chain, for a key and what else could spend it, which here is nothing.
fn tweaked(k: &Keypair, scripts: Option<&[u8; 32]>) -> Keypair {
    let inside = k.x_only_public_key().0.serialize();
    let t = th("TapTweak", &[&inside, scripts.map_or(&[][..], |s| s)]);
    k.add_xonly_tweak(curve(), &Scalar::from_be_bytes(t).expect("fails once in 2^127")).expect("fails once in 2^256")
}

pub fn signed(by: &[u8; 32], hash: &[u8; 32], signature: &[u8]) -> bool {
    let (Ok(p), Ok(s)) = (XOnlyPublicKey::from_slice(by), schnorr::Signature::from_slice(signature)) else {
        return false;
    };
    curve().verify_schnorr(&s, &Message::from_digest(*hash), &p).is_ok()
}

/// Whether there is a point with this x, so that somebody could have the key.
pub fn is_key(key: &[u8; 32]) -> bool {
    XOnlyPublicKey::from_slice(key).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{hex, unhex, ABOUT};
    use crate::tx::Tx;
    use crate::tx::{sighash, Out};

    #[test]
    fn steps_as_in_bip32() {
        let (mut root, mut n) = (None, 0);
        for l in include_str!("../tests/vectors/bip32.txt").lines().skip(1) {
            let w: Vec<&str> = l.split(' ').collect();
            if w[0] == "seed" {
                root = Some(Branch::root(&unhex(w[1])));
                continue;
            }
            let steps = w[1].split('/').filter(|s| *s != "-").map(|s| match s.strip_suffix('\'') {
                Some(s) => s.parse::<u32>().unwrap() | HARD,
                None => s.parse().unwrap(),
            });
            let b = steps.fold(root.clone().unwrap(), |b, i| b.step(i));
            assert_eq!((hex(&b.chain).as_str(), hex(&b.key).as_str()), (w[2], w[3]), "{l}");
            n += 1;
        }
        assert_eq!(n, 17);
    }

    /// The three keys of BIP86, at the account it has them for.
    #[test]
    fn addresses_as_in_bip86() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let at = [86, 0, 0].iter().fold(Branch::root(&seed), |b, i| b.step(i | HARD));
        let a = Account::from(0, at);
        for (change, number, key, shown) in [
            (
                false,
                0,
                "a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c",
                "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr",
            ),
            (
                false,
                1,
                "a82f29944d65b86ae6b5e5cc75e294ead6c59391a1edc5e016e3498c67fc7bbb",
                "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh",
            ),
            (
                true,
                0,
                "882d74e5d0572d5a816cef0041a96b6c1de832f6f9676d9605c44d5e9a97d3dc",
                "bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7",
            ),
        ] {
            assert_eq!(hex(&a.address(change, number)), key);
            assert_eq!(crate::address::write("bc", 1, &a.address(change, number)), shown);
        }
        // The accounts of this program are others.
        assert_ne!(Account::new(&seed, 0).address(false, 0), a.address(false, 0));
        let (a, b) = (Account::new(&seed, 0), Account::new(&seed, 1));
        assert_ne!(a.address(false, 0), b.address(false, 0));
        assert_eq!(Account::read(&a.write()), Some(a.clone()));
        assert_eq!(Account::read(&a.write()[..67]), None);
        assert_eq!(Account::read(&[0; 68]), None);
        assert_eq!(format!("{:?}", a.at), "Branch(..)");
    }

    /// Another app of ours makes the part for this one, and it has to be the same account that the words give here.
    #[test]
    fn the_first_account_is_what_a_part_has() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let coins = suite_core::part::pay(&suite_core::part::for_pay(&seed)).unwrap().own.unwrap();
        let account = Account::new(&seed, 0);
        assert_eq!(account.write(), [&[0; 4][..], &coins.key, &coins.chain].concat());
        assert_eq!(NET.coin, 1, "a part has an account for test coins");
    }

    #[test]
    fn signatures_as_in_bip340() {
        let mut n = 0;
        for l in include_str!("../tests/vectors/bip340.txt").lines().skip(1) {
            let w: Vec<&str> = l.split(' ').collect();
            let (key, hash) = (unhex(w[0]).try_into().unwrap(), unhex(w[1]).try_into().unwrap());
            assert_eq!(signed(&key, &hash, &unhex(w[2])), w[3] == "true", "{l}");
            n += 1;
        }
        assert_eq!(n, 15);
    }

    /// The transaction of BIP341 with one coin for each way to sign. The hash is checked for all of them, and the
    /// signature is made with the key that comes out of the tweak.
    #[test]
    fn hashes_and_tweaks_as_in_bip341() {
        let (mut tx, mut coins, mut n) = (None, vec![], 0);
        for l in include_str!("../tests/vectors/bip341.txt").lines().skip(1) {
            let w: Vec<&str> = l.split(' ').collect();
            match w[0] {
                "address" => {
                    let p = XOnlyPublicKey::from_slice(&unhex(w[1])).unwrap();
                    let t = th("TapTweak", &[&p.serialize()]);
                    assert_eq!(hex(&t), w[2]);
                    let q = p.add_tweak(curve(), &Scalar::from_be_bytes(t).unwrap()).unwrap().0.serialize();
                    assert_eq!(hex(&crate::address::taproot(&q)), w[3]);
                    assert_eq!(crate::address::write("bc", 1, &q), w[4]);
                }
                "tx" => tx = Tx::read(&unhex(w[1])),
                "coin" => coins.push(Out { value: w[1].parse().unwrap(), script: unhex(w[2]) }),
                "sign" => {
                    let (i, how) = (w[1].parse().unwrap(), w[4].parse().unwrap());
                    let k = Keypair::from_seckey_slice(curve(), &unhex(w[2])).unwrap();
                    let scripts = (w[3] != "-").then(|| unhex(w[3]).try_into().unwrap());
                    let k = tweaked(&k, scripts.as_ref());
                    assert_eq!(hex(&k.secret_bytes()), w[5]);
                    let hash = sighash(tx.as_ref().unwrap(), &coins, i, how).unwrap();
                    assert_eq!(hex(&hash), w[6]);
                    let s = curve().sign_schnorr_with_aux_rand(&Message::from_digest(hash), &k, &[0; 32]).serialize();
                    assert!(w[7].starts_with(&hex(&s)));
                    n += 1;
                }
                _ => panic!("{l}"),
            }
        }
        assert_eq!(n, 7);
    }
}
