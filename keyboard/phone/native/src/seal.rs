//! The file with what was learned: twelve random bytes, and then ChaCha20-Poly1305 over the text. The key comes from the phone's key store.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};

/// Goes in with the check, so that nothing that was sealed for something else is taken for this file.
const WHAT: &[u8] = b"allodial-keyboard/v0/learned";
pub const NONCE: usize = 12;

/// Null for a key or a nonce that isn't one.
pub fn seal(key: &[u8], nonce: &[u8], plain: &[u8]) -> Option<Vec<u8>> {
    let nonce: &[u8; NONCE] = nonce.try_into().ok()?;
    let sealed = ChaCha20Poly1305::new_from_slice(key)
        .ok()?
        .encrypt(&Nonce::from(*nonce), Payload { msg: plain, aad: WHAT })
        .ok()?;
    Some([nonce, sealed.as_slice()].concat())
}

pub fn open(key: &[u8], file: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = file.split_first_chunk::<NONCE>()?;
    ChaCha20Poly1305::new_from_slice(key).ok()?.decrypt(&Nonce::from(*nonce), Payload { msg: sealed, aad: WHAT }).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [7; 32];

    fn file() -> Vec<u8> {
        seal(&KEY, &[3; NONCE], b"word 3 Zorvik\n").unwrap()
    }

    #[test]
    fn it_comes_back_as_it_was() {
        assert_eq!(open(&KEY, &file()).unwrap(), b"word 3 Zorvik\n");
        assert_eq!(open(&KEY, &seal(&KEY, &[0; NONCE], b"").unwrap()).unwrap(), b"");
    }

    #[test]
    fn nothing_of_it_can_be_read_in_the_file() {
        assert!(!file().windows(6).any(|w| w == b"Zorvik"));
    }

    #[test]
    fn a_file_that_was_changed_is_refused() {
        let file = file();
        for i in 0..file.len() {
            for bit in 0..8 {
                let mut f = file.clone();
                f[i] ^= 1 << bit;
                assert!(open(&KEY, &f).is_none(), "byte {i}, bit {bit}");
            }
        }
        for n in 0..file.len() {
            assert!(open(&KEY, &file[..n]).is_none(), "cut off at {n}");
        }
        assert!(open(&KEY, &[file.as_slice(), &[0]].concat()).is_none());
    }

    #[test]
    fn a_file_from_elsewhere_is_refused() {
        // from another phone, or from before everything was deleted
        assert!(open(&[8; 32], &file()).is_none());
        // sealed with the same key, but for something else
        let other = ChaCha20Poly1305::new(&KEY.into());
        for aad in [&b""[..], b"allodial-keyboard/v0/other"] {
            let sealed = other.encrypt(&Nonce::from([3; NONCE]), Payload { msg: b"word 3 Zorvik\n", aad }).unwrap();
            assert!(open(&KEY, &[&[3; NONCE][..], &sealed].concat()).is_none());
        }
    }

    #[test]
    fn a_key_that_is_none_opens_and_seals_nothing() {
        for n in [0, 16, 31, 33] {
            assert!(open(&vec![7; n], &file()).is_none());
            assert!(seal(&vec![7; n], &[3; NONCE], b"a").is_none());
        }
        assert!(seal(&KEY, &[3; 8], b"a").is_none());
    }
}
