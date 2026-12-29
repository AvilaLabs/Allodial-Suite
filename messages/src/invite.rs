//! An invitation is the first half of an exchange, as letters or as a code to scan. It holds a secret, a key for this
//! once, the key you will be known by, and a commitment to a random number that is told later.

use crate::seal::{hash, Key, Pair, Point, Random};
use suite_core::letters::{from_letters, letters};
use suite_core::wire::Reader;

/// The part in front of the letters.
const NAME: &str = "allo";
const VERSION: u8 = 0;

/// What the other person gets.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Invitation {
    pub secret: [u8; 16],
    pub once: Point,
    pub known: Point,
    pub commit: [u8; 16],
}

/// What the one who invites keeps.
#[derive(Clone)]
pub struct Mine {
    pub secret: [u8; 16],
    pub once: Pair,
    pub number: [u8; 16],
}

impl Mine {
    pub fn new(random: Random) -> Mine {
        let (mut secret, mut number) = ([0; 16], [0; 16]);
        random(&mut secret);
        random(&mut number);
        Mine { secret, number, once: Pair::new(random) }
    }

    pub fn invitation(&self, known: Point) -> Invitation {
        Invitation { secret: self.secret, once: self.once.point, known, commit: commit(&self.number) }
    }
}

pub fn commit(number: &[u8; 16]) -> [u8; 16] {
    hash("commit", &[number])[..16].try_into().expect("16")
}

impl Invitation {
    pub fn bytes(&self) -> Vec<u8> {
        [&[VERSION], &self.secret[..], &self.once, &self.known, &self.commit].concat()
    }

    pub fn letters(&self) -> String {
        letters(NAME, &self.bytes())
    }

    pub fn read(s: &str) -> Option<Invitation> {
        let b = from_letters(NAME, s)?;
        let mut r = Reader(&b);
        if r.byte()? != VERSION {
            return None;
        }
        let i = Invitation { secret: r.array()?, once: r.array()?, known: r.array()?, commit: r.array()? };
        r.is_empty().then_some(i)
    }
}

/// The key that goes first into the exchange.
pub fn secret(short: &[u8; 16]) -> Key {
    hash("invitation", &[short])
}

/// Four words that both sides see, 44 bits. The one who invited has committed to `number` before anybody
/// answers, and tells it only after an answer is taken. So whoever stands in the middle has to fix both of
/// their exchanges before they can know the words of either.
pub fn words(agreed: &Key, number: &[u8; 16]) -> [&'static str; 4] {
    let h = hash("four-words", &[agreed, number]);
    let n = u64::from_be_bytes(h[..8].try_into().expect("eight")) >> 20;
    let list = list();
    std::array::from_fn(|i| list[(n >> (33 - 11 * i) & 2047) as usize])
}

/// The words as they were written down.
pub fn known_words(s: &str) -> Option<[&'static str; 4]> {
    let all: Vec<_> = s.split(' ').filter_map(|w| list().iter().find(|l| **l == w).copied()).collect();
    all.try_into().ok()
}

fn list() -> &'static [&'static str] {
    static LIST: std::sync::OnceLock<Vec<&str>> = std::sync::OnceLock::new();
    LIST.get_or_init(|| include_str!("../../core/src/bip39-english.txt").lines().collect())
}

/// What the second code says, which the one who scanned shows to the one who invited. The number is random and also in the
/// sealed answer, so the inviter knows that the answer came from the phone that shows it. The invitation goes in as well.
/// Somebody in the middle, who gave out one of their own, could otherwise pass the number on.
pub fn second(number: &[u8; 16], invitation: &Invitation, from: &Point) -> [u8; 16] {
    hash("second-code", &[number, &invitation.bytes(), from])[..16].try_into().expect("16")
}

pub fn confirm(second: &[u8; 16]) -> String {
    letters("alloyes", second)
}

pub fn read_confirm(s: &str) -> Option<[u8; 16]> {
    from_letters("alloyes", s)?.try_into().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invitations_come_back_and_mistakes_dont() {
        let mut n = 0u8;
        let mut random = |b: &mut [u8]| {
            b.iter_mut().for_each(|x| {
                n = n.wrapping_mul(5).wrapping_add(77);
                *x = n;
            })
        };
        let i = Mine::new(&mut random).invitation([3; 32]);
        let s = i.letters();
        assert_eq!(s.len(), 4 + 1 + 156 + 6);
        assert_eq!(Invitation::read(&s), Some(i.clone()));
        assert_eq!(Invitation::read(&s.to_ascii_uppercase()), Some(i.clone()));
        assert_eq!(Invitation::read(&format!(" {} \n{}", &s[..50], &s[50..])), Some(i));
        for k in 0..s.len() {
            let mut b = s.clone().into_bytes();
            b[k] = if b[k] == b'q' { b'p' } else { b'q' };
            assert_eq!(Invitation::read(&String::from_utf8(b).unwrap()), None);
            assert_eq!(Invitation::read(&s[..k]), None);
        }
        assert_eq!(Invitation::read("allo1é"), None);
        assert_eq!(read_confirm(&confirm(&[1; 16])), Some([1; 16]));
        assert_eq!((read_confirm(&s), Invitation::read(&confirm(&[1; 16]))), (None, None));
        assert_ne!(words(&[1; 32], &[0; 16]), words(&[1; 32], &[1; 16]));
    }
}
