//! An invitation is the first half of an exchange, as letters or as a code to scan. It holds a secret, a key for this
//! once, the key you will be known by, and a commitment to a random number that is told later.

use crate::seal::{hash, Key, Pair, Point, Random};
use suite_core::wire::Reader;

/// The part in front of the letters.
const NAME: &str = "allo";
const LETTERS: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const VERSION: u8 = 0;

/// The checksum of BIP350.
fn check(values: impl Iterator<Item = u8>) -> u32 {
    values.fold(1u32, |c, v| {
        let top = c >> 25;
        let c = (c & 0x1ff_ffff) << 5 ^ u32::from(v);
        [0x3b6a_57b2, 0x2650_8e6d, 0x1ea1_19fa, 0x3d42_33dd, 0x2a14_62b3u32].iter().enumerate().fold(c, |c, (i, g)| {
            if top >> i & 1 == 1 {
                c ^ g
            } else {
                c
            }
        })
    })
}

fn front(name: &str) -> impl Iterator<Item = u8> + '_ {
    name.bytes().map(|b| b >> 5).chain([0]).chain(name.bytes().map(|b| b & 31))
}

/// Bech32m. The checksum was designed for up to 90 letters. In longer ones, like ours, it still
/// misses a mistake only once in a thousand million.
fn letters(name: &str, data: &[u8]) -> String {
    let (mut five, mut have, mut bits) = (vec![], 0u32, 0);
    for b in data {
        have = have << 8 | u32::from(*b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            five.push((have >> bits & 31) as u8);
        }
        have &= 31;
    }
    if bits > 0 {
        five.push((have << (5 - bits) & 31) as u8);
    }
    let c = check(front(name).chain(five.iter().copied()).chain([0; 6])) ^ 0x2bc8_30a3;
    five.extend((0..6).map(|i| (c >> (5 * (5 - i)) & 31) as u8));
    format!("{name}1{}", five.iter().map(|v| char::from(LETTERS[usize::from(*v)])).collect::<String>())
}

fn from_letters(name: &str, s: &str) -> Option<Vec<u8>> {
    let s: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    if s.len() > 1000 || (s.to_ascii_lowercase() != s && s.to_ascii_uppercase() != s) {
        return None;
    }
    let s = s.to_ascii_lowercase();
    let rest = s.strip_prefix(name)?.strip_prefix('1')?;
    let five: Vec<u8> =
        rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).map(|i| i as u8)).collect::<Option<_>>()?;
    if five.len() < 6 || check(front(name).chain(five.iter().copied())) != 0x2bc8_30a3 {
        return None;
    }
    let (mut out, mut have, mut bits) = (vec![], 0u32, 0);
    for v in &five[..five.len() - 6] {
        have = have << 5 | u32::from(*v);
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push((have >> bits) as u8);
            have &= (1 << bits) - 1;
        }
    }
    (bits < 5 && have == 0).then_some(out)
}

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

    /// From BIP350's lists of valid and invalid strings.
    #[test]
    fn checksums_as_in_bip350() {
        for s in [
            "A1LQFN3A",
            "a1lqfn3a",
            "an83characterlonghumanreadablepartthatcontainsthetheexcludedcharactersbioandnumber11sg7hg6",
            "abcdef1l7aum6echk45nj3s0wdvt2fg8x9yrzpqzd3ryx",
            "split1checkupstagehandshakeupstreamerranterredcaperredlc445v",
            "?1v759aa",
        ] {
            let s = s.to_ascii_lowercase();
            let (name, rest) = s.rsplit_once('1').unwrap();
            let five = rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).unwrap() as u8);
            assert_eq!(check(front(name).chain(five)), 0x2bc8_30a3, "{s}");
        }
        for s in ["M1VUXWEZ", "a1lqfn3q"] {
            let s = s.to_ascii_lowercase();
            let (name, rest) = s.rsplit_once('1').unwrap();
            let five = rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).unwrap() as u8);
            assert_ne!(check(front(name).chain(five)), 0x2bc8_30a3, "{s}");
        }
    }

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
