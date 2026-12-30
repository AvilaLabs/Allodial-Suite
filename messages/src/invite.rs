//! An invitation is the first half of an exchange, as letters or as a code to scan. It holds a secret, a key for this
//! once, the key you will be known by, and a commitment to a random number that is told later.

use crate::seal::{hash, Key, Pair, Point, Random};
use crate::tree::CHAT;
use suite_core::keys::{FILE, PAY};
use suite_core::letters::{from_letters, letters};
use suite_core::wire::Reader;

/// The part in front of the letters.
const NAME: &str = "allo";
const VERSION: u8 = 1;

/// The first bytes of a hash of the server's key, or zeros if it has none.
pub type Server = [u8; 8];

pub fn server(key: &[u8; 33]) -> Server {
    hash("server", &[key])[..8].try_into().expect("eight")
}

/// What the other person gets.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Invitation {
    /// Which app it is for, by the number of its wallet.
    pub wallet: u32,
    /// Which server both of them have to use.
    pub server: Server,
    pub secret: [u8; 16],
    pub once: Point,
    pub known: Point,
    pub commit: [u8; 16],
}

/// What the one who invites keeps.
#[derive(Clone)]
pub struct Mine {
    pub server: Server,
    pub secret: [u8; 16],
    pub once: Pair,
    pub number: [u8; 16],
}

impl Mine {
    pub fn new(server: Server, random: Random) -> Mine {
        let (mut secret, mut number) = ([0; 16], [0; 16]);
        random(&mut secret);
        random(&mut number);
        Mine { server, secret, number, once: Pair::new(random) }
    }

    pub fn invitation(&self, known: Point) -> Invitation {
        Invitation {
            wallet: CHAT,
            server: self.server,
            secret: self.secret,
            once: self.once.point,
            known,
            commit: commit(&self.number),
        }
    }
}

pub fn commit(number: &[u8; 16]) -> [u8; 16] {
    hash("commit", &[number])[..16].try_into().expect("16")
}

impl Invitation {
    pub fn bytes(&self) -> Vec<u8> {
        let front = [&[VERSION], &self.wallet.to_be_bytes()[..], &self.server].concat();
        [&front[..], &self.secret, &self.once, &self.known, &self.commit].concat()
    }

    /// Goes into the first hello. If anybody changed something in between, like the server, the answer can't be opened.
    pub fn whole(&self) -> Key {
        hash("whole-invitation", &[&self.bytes()])
    }

    pub fn letters(&self) -> String {
        letters(NAME, &self.bytes())
    }

    pub fn read(s: &str) -> Result<Invitation, &'static str> {
        let damaged = "This isn’t a whole invitation. A letter may be wrong or missing.";
        let b = from_letters(NAME, s).ok_or(damaged)?;
        match b.first() {
            Some(&VERSION) => {}
            Some(0) => return Err("This invitation is from an older version of the app. Ask for a new one."),
            _ => return Err("This invitation is from a newer version of the app. Update yours first."),
        }
        Invitation::from_bytes(&b)?.ok_or(damaged)
    }

    fn from_bytes(b: &[u8]) -> Result<Option<Invitation>, &'static str> {
        let Some(i) = Invitation::whole_from(b) else { return Ok(None) };
        match i.wallet {
            CHAT => Ok(Some(i)),
            PAY => Err("This invitation is for Allodial Pay. Open it there."),
            FILE => Err("This invitation is for Allodial Drive. Open it there."),
            _ => Err("This invitation is for an app that this version doesn’t know."),
        }
    }

    fn whole_from(b: &[u8]) -> Option<Invitation> {
        let mut r = Reader(b.strip_prefix(&[VERSION])?);
        let wallet = u32::from_be_bytes(r.array()?);
        let (server, secret, once) = (r.array()?, r.array()?, r.array()?);
        let i = Invitation { wallet, server, secret, once, known: r.array()?, commit: r.array()? };
        r.is_empty().then_some(i)
    }

    /// One for another app, which came from a contact and not from the person in front of the screen.
    pub fn of(wallet: u32, b: &[u8]) -> Option<Invitation> {
        Invitation::whole_from(b).filter(|i| i.wallet == wallet)
    }

    /// One that was written down.
    pub fn kept(b: &[u8]) -> Option<Invitation> {
        (b.first() == Some(&VERSION)).then(|| Invitation::from_bytes(b).ok()?)?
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
        let i = Mine::new([6; 8], &mut random).invitation([3; 32]);
        let s = i.letters();
        assert_eq!(s.len(), 4 + 1 + 175 + 6);
        assert_eq!(Invitation::read(&s), Ok(i.clone()));
        assert_eq!(Invitation::read(&s.to_ascii_uppercase()), Ok(i.clone()));
        assert_eq!(Invitation::read(&format!(" {} \n{}", &s[..50], &s[50..])), Ok(i.clone()));
        for k in 0..s.len() {
            let mut b = s.clone().into_bytes();
            b[k] = if b[k] == b'q' { b'p' } else { b'q' };
            assert!(Invitation::read(&String::from_utf8(b).unwrap()).is_err());
            assert!(Invitation::read(&s[..k]).is_err());
        }
        assert!(Invitation::read("allo1é").is_err());
        assert_eq!(Invitation::kept(&i.bytes()), Some(i.clone()));
        // Another version or another app says which one it is.
        let with = |at: usize, b: &[u8]| {
            let mut all = i.bytes();
            all[at..at + b.len()].copy_from_slice(b);
            Invitation::read(&letters(NAME, &all)).unwrap_err()
        };
        assert!(with(0, &[2]).contains("newer") && with(0, &[0]).contains("older"));
        assert!(with(1, &PAY.to_be_bytes()).contains("Pay") && with(1, &FILE.to_be_bytes()).contains("Drive"));
        assert!(with(1, &[0, 0, 0, 9]).contains("doesn’t know"));
        assert_eq!(read_confirm(&confirm(&[1; 16])), Some([1; 16]));
        assert!(read_confirm(&s).is_none() && Invitation::read(&confirm(&[1; 16])).is_err());
        assert_ne!(words(&[1; 32], &[0; 16]), words(&[1; 32], &[1; 16]));
    }
}
