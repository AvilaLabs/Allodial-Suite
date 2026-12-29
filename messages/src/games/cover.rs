//! Moves that the other side may not see yet, as in archery, where both shoot before either of them sees how the other one did.
//!
//! What is sent is a hash of the move with a random number in it, and a copy that only its writer can read. Later the writer shows
//! the number and the move, and the other phone checks them against the hash. A program that was changed can keep them
//! to itself, but it can't change them any more.

use crate::seal::{hash, Key};

const SALT: usize = 16;
/// How much longer a covered move is.
pub const MORE: usize = 32;

fn salt(own: &Key, place: u8, m: &[u8]) -> [u8; SALT] {
    hash("cover-salt", &[own, &[place], m])[..SALT].try_into().expect("16")
}

fn seal(place: u8, salt: &[u8], m: &[u8]) -> Key {
    hash("cover", &[&[place], salt, m])
}

fn mask(own: &Key, h: &[u8], m: &[u8]) -> Vec<u8> {
    let part = |i: usize| hash("cover-copy", &[own, h, &[i as u8]]);
    m.chunks(32).enumerate().flat_map(|(i, c)| c.iter().zip(part(i)).map(|(a, b)| a ^ b).collect::<Vec<_>>()).collect()
}

/// `place` says which move of the game it is, so that two that are the same don't look the same.
pub fn cover(own: &Key, place: u8, m: &[u8]) -> Vec<u8> {
    let h = seal(place, &salt(own, place, m), m);
    [&h[..], &mask(own, &h, m)].concat()
}

/// Our own move again.
pub fn open(own: &Key, place: u8, covered: &[u8]) -> Option<Vec<u8>> {
    let (h, c) = covered.split_at_checked(MORE)?;
    let m = mask(own, h, c);
    (seal(place, &salt(own, place, &m), &m) == *h).then_some(m)
}

/// What shows it to the other side.
pub fn show(own: &Key, place: u8, covered: &[u8]) -> Option<Vec<u8>> {
    let m = open(own, place, covered)?;
    Some([&salt(own, place, &m)[..], &m].concat())
}

/// The move that was shown, and whether it is the one that was covered.
pub fn check<'a>(place: u8, covered: &[u8], shown: &'a [u8]) -> Option<(&'a [u8], bool)> {
    let (salt, m) = shown.split_at_checked(SALT)?;
    Some((m, covered.get(..MORE).is_some_and(|h| *h == seal(place, salt, m)) && covered.len() == MORE + m.len()))
}

pub const fn shown_long(m: usize) -> usize {
    SALT + m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn covered_and_shown() {
        let (own, m) = ([7; 32], (0..100).collect::<Vec<u8>>());
        let c = cover(&own, 3, &m);
        assert_eq!((c.len(), open(&own, 3, &c)), (132, Some(m.clone())));
        assert_ne!(c[32..], m);
        assert_ne!(cover(&own, 4, &m), c);
        assert!(open(&own, 4, &c).is_none() && open(&[8; 32], 3, &c).is_none() && open(&own, 3, &c[..20]).is_none());
        let s = show(&own, 3, &c).unwrap();
        assert_eq!((s.len(), check(3, &c, &s)), (shown_long(100), Some((&m[..], true))));
        let mut lie = s.clone();
        lie[40] ^= 1;
        assert!(!check(3, &c, &lie).unwrap().1 && !check(2, &c, &s).unwrap().1 && !check(3, &c, &s[..60]).unwrap().1);
        assert!(!check(3, &c[..10], &s).unwrap().1 && check(3, &c, &[1; 15]).is_none());
    }
}
