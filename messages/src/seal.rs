//! The few things everything else is made of: a keyed hash that is cut in two, a sealed box, and shared secrets
//! on secp256k1. Points are 32 bytes, x only, as in BIP340. Both sides of an exchange get the same x whatever the
//! sign of y is.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use hmac::{Hmac, Mac};
use secp256k1::{ecdh, schnorr, All, Keypair, Message, Parity, PublicKey, Secp256k1, SecretKey, XOnlyPublicKey};
use sha2::Sha512;
use std::sync::OnceLock;
use suite_core::crypto::th;

pub use suite_core::crypto::Key;
pub type Point = [u8; 32];
pub type Random<'a> = &'a mut dyn FnMut(&mut [u8]);

pub(crate) fn curve() -> &'static Secp256k1<All> {
    static CURVE: OnceLock<Secp256k1<All>> = OnceLock::new();
    CURVE.get_or_init(Secp256k1::new)
}

/// BIP340's tagged hash, under this program's labels.
pub fn hash(what: &str, parts: &[&[u8]]) -> Key {
    th(&format!("allodial-suite/v0/messages/{what}"), parts)
}

pub fn hmac512(key: &[u8], parts: &[&[u8]]) -> [u8; 64] {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(key).expect("any length");
    parts.iter().for_each(|p| m.update(p));
    m.finalize().into_bytes().into()
}

/// HMAC-SHA512 cut in two halves, as BIP32 does it.
pub fn halves(key: &Key, input: &[u8]) -> (Key, Key) {
    let h = hmac512(key, &[input]);
    (h[..32].try_into().expect("half"), h[32..].try_into().expect("half"))
}

/// Every key is used once, so the nonce is always zero. `with` is checked along with the rest.
pub fn seal(key: &Key, with: &[u8], plain: &[u8]) -> Vec<u8> {
    let p = Payload { msg: plain, aad: with };
    ChaCha20Poly1305::new(key.into()).encrypt(&Nonce::default(), p).expect("short enough")
}

pub fn open(key: &Key, with: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    let p = Payload { msg: sealed, aad: with };
    ChaCha20Poly1305::new(key.into()).decrypt(&Nonce::default(), p).ok()
}

/// Fills up to `size` bytes, with two bytes for the length.
pub fn pad(plain: &[u8], size: usize) -> Vec<u8> {
    assert!(plain.len() + 2 <= size);
    let mut p = (plain.len() as u16).to_be_bytes().to_vec();
    p.extend_from_slice(plain);
    p.resize(size, 0);
    p
}

pub fn unpad(p: &[u8]) -> Option<&[u8]> {
    let len = u16::from_be_bytes(p.get(..2)?.try_into().ok()?) as usize;
    p.get(2..2 + len)
}

/// The same with four bytes for the length.
pub fn pad_large(plain: &[u8], size: usize) -> Vec<u8> {
    assert!(plain.len() + 4 <= size);
    let mut p = (plain.len() as u32).to_be_bytes().to_vec();
    p.extend_from_slice(plain);
    p.resize(size, 0);
    p
}

pub fn unpad_large(p: &[u8]) -> Option<&[u8]> {
    let len = u32::from_be_bytes(p.get(..4)?.try_into().ok()?) as usize;
    p.get(4..len.checked_add(4)?)
}

/// A private key with its point.
#[derive(Clone)]
pub struct Pair {
    secret: SecretKey,
    pub point: Point,
}

impl Pair {
    pub fn new(random: Random) -> Pair {
        loop {
            let mut b = [0; 32];
            random(&mut b);
            if let Some(p) = Pair::from(&b) {
                return p;
            }
        }
    }

    /// None for the few numbers that aren't private keys.
    pub fn from(secret: &[u8; 32]) -> Option<Pair> {
        let secret = SecretKey::from_slice(secret).ok()?;
        Some(Pair { secret, point: secret.x_only_public_key(curve()).0.serialize() })
    }

    pub fn secret(&self) -> [u8; 32] {
        self.secret.secret_bytes()
    }

    /// The x of the shared point. None if theirs isn't on the curve.
    pub fn shared(&self, theirs: &Point) -> Option<Key> {
        let p = XOnlyPublicKey::from_slice(theirs).ok()?;
        let p = PublicKey::from_x_only_public_key(p, Parity::Even);
        ecdh::shared_secret_point(&p, &self.secret)[..32].try_into().ok()
    }

    /// BIP340.
    pub fn sign(&self, hash: &[u8; 32], random: Random) -> [u8; 64] {
        let mut aux = [0; 32];
        random(&mut aux);
        let k = Keypair::from_secret_key(curve(), &self.secret);
        curve().sign_schnorr_with_aux_rand(&Message::from_digest(*hash), &k, &aux).serialize()
    }
}

pub fn signed(by: &Point, hash: &[u8; 32], signature: &[u8; 64]) -> bool {
    let (Ok(p), Ok(s)) = (XOnlyPublicKey::from_slice(by), schnorr::Signature::from_slice(signature)) else {
        return false;
    };
    curve().verify_schnorr(&s, &Message::from_digest(*hash), &p).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes<const N: usize>(hex: &str) -> [u8; N] {
        let b: Vec<u8> = (0..N).map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap()).collect();
        b.try_into().unwrap()
    }

    /// The first two vectors of BIP340.
    #[test]
    fn signatures_as_in_bip340() {
        let p = Pair::from(&bytes("0000000000000000000000000000000000000000000000000000000000000003")).unwrap();
        let s = p.sign(&[0; 32], &mut |b| b.fill(0));
        let want = "e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5\
                    ebeee8fdb2172f477df4900d310536c0";
        assert_eq!(s, bytes::<64>(want));
        assert_eq!(p.point, bytes::<32>("f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9"));
        assert!(signed(&p.point, &[0; 32], &s) && !signed(&p.point, &[1; 32], &s));
        let p = Pair::from(&bytes("b7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfef")).unwrap();
        let m = bytes("243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89");
        let s = p.sign(&m, &mut |b| {
            b.fill(0);
            b[31] = 1;
        });
        let want = "6896bd60eeae296db48a229ff71dfe071bde413e6d43f917dc8dcf8c78de33418906d11ac976abccb20b091292bff4ea\
                    897efcb639ea871cfa95f6de339e4b0a";
        assert_eq!(s, bytes::<64>(want));
    }

    /// Test case 1 of RFC 4231.
    #[test]
    fn hmac_as_in_rfc_4231() {
        let h = hmac512(&[0x0b; 20], &[b"Hi ", b"There"]);
        let want = "87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cdedaa833b7d6b8a702038b274eaea3f4e4\
                    be9d914eeb61f1702e696c203a126854";
        assert_eq!(h, bytes::<64>(want));
    }

    #[test]
    fn both_get_the_same_secret() {
        let mut n = 0u8;
        let mut random = |b: &mut [u8]| {
            n += 1;
            b.fill(n);
        };
        for _ in 0..20 {
            let (a, b) = (Pair::new(&mut random), Pair::new(&mut random));
            assert_eq!(a.shared(&b.point), b.shared(&a.point));
        }
        let a = Pair::new(&mut random);
        assert_eq!(a.shared(&[0xff; 32]), None);
        // 5 is no x of a point.
        let mut off = [0; 32];
        off[31] = 5;
        assert_eq!(a.shared(&off), None);
    }

    #[test]
    fn what_goes_along_is_checked() {
        let s = seal(&[1; 32], b"with", b"plain");
        assert_eq!(open(&[1; 32], b"with", &s).unwrap(), b"plain");
        assert!(open(&[1; 32], b"other", &s).is_none() && open(&[2; 32], b"with", &s).is_none());
    }
}
