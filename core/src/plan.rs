//! A plan that somebody bought, without the seller learning whose it is. Till (github.com/AvilaLabs) sells the codes, and its docs/CODES.md has the
//! whole design. This is the half of the customer.
//!
//! The key gives a secret for each purchase, and the shop's page gets that secret behind the # of its address, so it isn't sent. The page sends a point
//! B that hides the code. Once it is paid for, the shop signs B without knowing what is in it. The server that keeps the files has a list of
//! all orders that somebody could still come for, and everybody gets the whole list. This finds its own order in it, takes the hiding off
//! again and has a code. The shop can't tell to which order the code belongs.
//!
//! ```text
//!     secret  = TH("allodial-suite/v0/plan", key || server (32) || number of the purchase (4)), its first 16 bytes
//!     code    = months (1) || quarter (2) || x (16) || kY (33)
//!     list    = "till-list 1\n" || nonce (16) || word for renewing (8)
//!               || count (1) || count times: months (1) || quarter (2) || K (33)
//!               || count (1) || count times: months (1) || sats (8) || dollars (4) || dollars by card (4)
//!               || lines of 232 bytes
//! ```

use crate::crypto::{sha256, th, Key};
use crate::wire::Reader;
use secp256k1::{PublicKey, Scalar, Secp256k1, SecretKey, VerifyOnly};
use std::collections::BTreeMap;

pub type Secret = [u8; 16];
pub type Code = [u8; 52];
type Answer = [u8; 97];

const FRONT: &[u8] = b"till-list 1\n";
const BODY: usize = 200;
const LINE: usize = 16 + BODY + 16;
/// How often somebody can have pressed the button without paying, before the shop's page stops looking for a free one.
const TRIES: u8 = 4;

/// The secret for a purchase at one server. The numbers of two purchases have nothing to do with each other, as far as the shop can see.
pub fn secret(key: &Key, server: &Key, number: u32) -> Secret {
    first16("allodial-suite/v0/plan", &[key, server, &number.to_be_bytes()])
}

fn first16(tag: &str, parts: &[&[u8]]) -> [u8; 16] {
    th(tag, parts)[..16].try_into().expect("16")
}

fn curve() -> Secp256k1<VerifyOnly> {
    Secp256k1::verification_only()
}

fn point_of(x: &[u8; 16]) -> Option<PublicKey> {
    (0..=255u8).find_map(|i| PublicKey::from_slice(&[&[2], &th("till/point", &[x, &[i]])[..]].concat()).ok())
}

/// A number times a point, and None for the one in 2^128 that isn't a number here.
fn times(p: &PublicKey, n: &[u8; 32]) -> Option<PublicKey> {
    p.mul_tweak(&curve(), &Scalar::from_be_bytes(*n).ok()?).ok()
}

fn of_base(n: &[u8; 32]) -> Option<PublicKey> {
    let one = SecretKey::from_slice(n).ok()?;
    Some(PublicKey::from_secret_key(&Secp256k1::signing_only(), &one))
}

fn minus(a: &PublicKey, b: &PublicKey) -> Option<PublicKey> {
    a.combine(&b.negate(&curve())).ok()
}

struct Hidden {
    x: [u8; 16],
    r: Key,
    point: PublicKey,
}

fn hidden(secret: &Secret) -> Option<Hidden> {
    let (x, r) = (first16("till/x", &[secret]), th("till/r", &[secret]));
    let point = point_of(&x)?.combine(&of_base(&r)?).ok()?;
    Some(Hidden { x, r, point })
}

/// The code, if the answer was made with the key that everybody sees. Otherwise the shop could know somebody again by a key of their own.
fn unblind(h: &Hidden, months: u8, quarter: u16, public: &[u8; 33], answer: &Answer) -> Option<Code> {
    let (public, signed) = (PublicKey::from_slice(public).ok()?, PublicKey::from_slice(&answer[..33]).ok()?);
    let (e, s) = (answer[33..65].try_into().ok()?, answer[65..].try_into().ok()?);
    let one = minus(&of_base(&s)?, &times(&public, &e)?)?;
    let two = minus(&times(&h.point, &s)?, &times(&signed, &e)?)?;
    let all = [one, two, public, signed].map(|p| p.serialize()).concat();
    if th("till/proof", &[&all]) != e {
        return None;
    }
    let code = minus(&signed, &times(&public, &h.r)?)?.serialize();
    [&[months], &quarter.to_be_bytes()[..], &h.x, &code].concat().try_into().ok()
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Price {
    pub months: u8,
    pub sats: u64,
    pub dollars: u32,
    pub card: u32,
}

/// The list as the server passes it on. It is the same for everybody.
pub struct List {
    nonce: [u8; 16],
    /// Lets somebody who has a place order when all are taken.
    pub renew: [u8; 8],
    keys: BTreeMap<(u8, u16), [u8; 33]>,
    pub prices: Vec<Price>,
    lines: Vec<u8>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State {
    /// The payment was seen, and isn't in a block yet.
    Seen = 1,
    Paid = 2,
    /// It is paid, and waits until there is a place.
    Waits = 3,
    /// The payment was taken back.
    Back = 4,
}

/// What the list says about our order.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Order {
    pub state: State,
    pub months: u8,
    /// For the first days, until the payment is in a block.
    pub start: Option<Code>,
    pub full: Option<Code>,
}

impl List {
    pub fn read(b: &[u8]) -> Option<List> {
        let mut r = Reader(b.strip_prefix(FRONT)?);
        let (nonce, renew) = (r.array()?, r.array()?);
        let mut keys = BTreeMap::new();
        for _ in 0..r.byte()? {
            keys.insert((r.byte()?, u16::from_be_bytes(r.array()?)), r.array()?);
        }
        let count = r.byte()?;
        let mut price = || {
            let (months, sats) = (r.byte()?, u64::from_be_bytes(r.array()?));
            Some(Price { months, sats, dollars: u32::from_be_bytes(r.array()?), card: u32::from_be_bytes(r.array()?) })
        };
        let prices = (0..count).map(|_| price()).collect::<Option<_>>()?;
        let lines = r.0.to_vec();
        (lines.len() % LINE == 0).then_some(List { nonce, renew, keys, prices, lines })
    }

    fn line(&self, secret: &Secret) -> Option<(Hidden, [u8; BODY])> {
        let place = first16("till/list", &[&self.nonce, &first16("till/tag", &[secret])]);
        let line = self.lines.chunks(LINE).find(|l| l[..16] == place)?;
        let (h, sealed) = (hidden(secret)?, &line[16..16 + BODY]);
        let k = th("till/line", &[&self.nonce, &h.point.serialize()]);
        if sha256(&[&k[..], &[255], sealed].concat())[..16] != line[16 + BODY..] {
            return None;
        }
        let stream: Vec<u8> = (0..=BODY / 32).flat_map(|i| sha256(&[&k[..], &[i as u8]].concat())).collect();
        Some((h, std::array::from_fn(|i| sealed[i] ^ stream[i])))
    }

    fn order_of(&self, secret: &Secret) -> Option<Order> {
        let (h, b) = self.line(secret)?;
        let state = match b[0] {
            1 => State::Seen,
            2 => State::Paid,
            3 => State::Waits,
            4 => State::Back,
            _ => return None,
        };
        let quarter = |i: usize| u16::from_be_bytes([b[i], b[i + 1]]);
        let code = |months: u8, quarter: u16, from: usize| {
            let answer: Answer = b[from..from + 97].try_into().ok()?;
            unblind(&h, months, quarter, self.keys.get(&(months, quarter))?, &answer)
        };
        // The code for the first days belongs to a secret of its own, but the answer to it stands in the same line.
        let start = first_days(secret).and_then(|h| {
            let (quarter, answer) = (quarter(4), b[6..103].try_into().ok()?);
            unblind(&h, 0, quarter, self.keys.get(&(0, quarter))?, &answer)
        });
        Some(Order { state, months: b[1], start, full: code(b[1], quarter(2), 103) })
    }

    /// Our order, whichever of the few it is that the shop's page can have made of this secret. One that is paid for goes first.
    pub fn order(&self, secret: &Secret) -> Option<Order> {
        let all = (0..TRIES).filter_map(|i| self.order_of(&first16("till/try", &[secret, &[i]])));
        all.max_by_key(|o| (o.full.is_some(), o.start.is_some(), o.state != State::Back))
    }
}

fn first_days(secret: &Secret) -> Option<Hidden> {
    hidden(&first16("till/start", &[secret]))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A list that the shop's own program made, with the three orders of three customers and a line that is made up.
    fn example() -> Vec<u8> {
        let hex: String = include_str!("../tests/data/till-list.hex").split_whitespace().collect();
        (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect()
    }

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn a_customer_finds_their_order_and_nobody_elses() {
        let l = List::read(&example()).unwrap();
        assert_eq!(l.renew, [1, 2, 3, 4, 5, 6, 7, 8]);
        assert_eq!(l.prices[0], Price { months: 12, sats: 110_000, dollars: 53, card: 59 });
        assert_eq!((l.prices.len(), l.prices[1].dollars), (2, 0));
        let paid = l.order(&[1; 16]).unwrap();
        assert_eq!((paid.state, paid.months), (State::Paid, 12));
        // The same codes as the shop's program works out.
        assert_eq!(
            hex(&paid.start.unwrap()),
            "0000e329a7d83f0ef973a363c47c1cc5635b7203e97cf01b4fec158f3a9b15f29bbf8fc43fa845294285d3ef46309cbb31297a32"
        );
        assert_eq!(
            hex(&paid.full.unwrap()),
            "0c00e353c8f8855bfa588f268cb95b2f79c8300235c30255a71a84b26f34c6e6549d18ee9f11a8389fa801a0e0764b8de616c27d"
        );
        // Somebody who pressed the button three times and paid the last one.
        let seen = l.order(&[2; 16]).unwrap();
        assert_eq!((seen.state, seen.months, seen.full), (State::Seen, 3, None));
        assert!(hex(&seen.start.unwrap()).starts_with("0000e3369f72dfca"));
        let back = l.order(&[3; 16]).unwrap();
        assert_eq!((back.state, back.full), (State::Back, None));
        assert_eq!(l.order(&[4; 16]), None);
    }

    /// If the shop signs with another key than the one it shows, it wants to know somebody again. Then there is no code.
    #[test]
    fn a_shop_cant_mark_anybody() {
        let mut l = List::read(&example()).unwrap();
        let other = l.keys[&(3, 227)];
        l.keys.insert((12, 227), other);
        let o = l.order(&[1; 16]).unwrap();
        assert!(o.full.is_none() && o.start.is_some());
        l.keys.clear();
        assert!(l.order(&[1; 16]).unwrap().start.is_none());
        // One byte of a line changed, and it isn't ours any more.
        let mut b = example();
        let at = b.len() - 4 * LINE + 100;
        b[at] ^= 1;
        assert!(List::read(&b).unwrap().order(&[1; 16]).is_none());
        for n in [0, 5, 12, 30, 200, b.len() - 1] {
            assert!(List::read(&b[..n]).is_none());
        }
    }

    #[test]
    fn each_purchase_has_a_secret_of_its_own() {
        let all = [secret(&[1; 32], &[2; 32], 0), secret(&[1; 32], &[2; 32], 1), secret(&[1; 32], &[3; 32], 0)];
        assert!(all[0] != all[1] && all[0] != all[2]);
    }
}
