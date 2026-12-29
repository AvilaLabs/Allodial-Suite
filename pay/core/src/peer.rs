//! How nodes of Bitcoin's network talk to each other, as far as a wallet needs it. It has no connection of its own: bytes go in and come out.

use crate::net::NET;
use crate::tx::{twice, Hash};
use std::ops::RangeInclusive;

/// No message may be larger. A block has at most four million bytes.
const MOST: usize = 4_100_000;
const VERSION: u32 = 70_016;
/// Says that a node has whole blocks with signatures, and filters for them.
const NEEDED: u64 = 1 | 1 << 3 | 1 << 6;
/// What a peer may be asked for at once.
pub const FILTERS_MOST: u32 = 1_000;
pub const HEADERS_MOST: usize = 2_000;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Message {
    Version {
        services: u64,
        nonce: u64,
    },
    Verack,
    Ping([u8; 8]),
    Pong([u8; 8]),
    Headers(Vec<[u8; 80]>),
    Filter {
        block: Hash,
        filter: Vec<u8>,
    },
    Block(Vec<u8>),
    /// They ask for these transactions.
    WantTx(Vec<Hash>),
    /// They don't have what we asked for.
    NotThere,
    Other,
}

/// What is wrong with a peer. The connection ends then.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Bad {
    /// It belongs to another network.
    Network,
    Damaged,
    TooLong,
}

fn message(name: &str, body: &[u8]) -> Vec<u8> {
    let mut b = NET.magic.to_vec();
    let mut n = [0; 12];
    n[..name.len()].copy_from_slice(name.as_bytes());
    b.extend(n);
    b.extend((body.len() as u32).to_le_bytes());
    b.extend(&twice(body)[..4]);
    b.extend(body);
    b
}

/// The first thing we say. It tells them nothing about this program or this phone: no name, no address, no clock.
pub fn version(nonce: u64) -> Vec<u8> {
    let mut b = VERSION.to_le_bytes().to_vec();
    b.extend([0; 8]);
    b.extend([0; 8]);
    b.extend([0; 26 * 2]);
    b.extend(nonce.to_le_bytes());
    // No name, no blocks of our own, and we don't want to hear of other people's transactions.
    b.extend([0; 6]);
    message("version", &b)
}

pub fn verack() -> Vec<u8> {
    message("verack", &[])
}

/// They answer it after they have worked through everything before.
pub fn ping(nonce: [u8; 8]) -> Vec<u8> {
    message("ping", &nonce)
}

pub fn pong(nonce: [u8; 8]) -> Vec<u8> {
    message("pong", &nonce)
}

pub fn get_headers(locator: &[Hash]) -> Vec<u8> {
    let locator = &locator[..locator.len().min(100)];
    let mut b = VERSION.to_le_bytes().to_vec();
    b.push(locator.len() as u8);
    b.extend(locator.concat());
    b.extend([0; 32]);
    message("getheaders", &b)
}

/// `last` is the block at the end of the range.
pub fn get_filters(heights: &RangeInclusive<u32>, last: &Hash) -> Vec<u8> {
    let mut b = vec![0];
    b.extend(heights.start().to_le_bytes());
    b.extend(last);
    message("getcfilters", &b)
}

pub fn get_block(block: &Hash) -> Vec<u8> {
    let mut b = vec![1];
    b.extend(0x4000_0002u32.to_le_bytes());
    b.extend(block);
    message("getdata", &b)
}

/// Says that we have a transaction. They ask for it if they want it.
pub fn have_tx(id: &Hash) -> Vec<u8> {
    let mut b = vec![1];
    b.extend(1u32.to_le_bytes());
    b.extend(id);
    message("inv", &b)
}

pub fn tx(raw: &[u8]) -> Vec<u8> {
    message("tx", raw)
}

/// Whether a node with these services can be of use.
pub fn useful(services: u64) -> bool {
    services & NEEDED == NEEDED
}

struct Bytes<'a>(&'a [u8]);

impl<'a> Bytes<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let (a, b) = self.0.split_at_checked(n)?;
        self.0 = b;
        Some(a)
    }
    fn array<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
    fn count(&mut self) -> Option<usize> {
        let n = match self.array::<1>()?[0] {
            0xfd => u64::from(u16::from_le_bytes(self.array()?)),
            0xfe => u64::from(u32::from_le_bytes(self.array()?)),
            0xff => u64::from_le_bytes(self.array()?),
            n => u64::from(n),
        };
        usize::try_from(n).ok()
    }
}

fn read(name: &[u8], body: &[u8]) -> Option<Message> {
    let mut b = Bytes(body);
    Some(match name {
        b"version" => {
            b.take(4)?;
            let services = u64::from_le_bytes(b.array()?);
            b.take(8 + 26 + 26)?;
            Message::Version { services, nonce: u64::from_le_bytes(b.array()?) }
        }
        b"verack" => Message::Verack,
        b"ping" => Message::Ping(b.array()?),
        b"pong" => Message::Pong(b.array()?),
        b"headers" => {
            let n = b.count().filter(|n| *n <= HEADERS_MOST)?;
            let one = |_| {
                let h = b.array()?;
                (b.count()? == 0).then_some(h)
            };
            Message::Headers((0..n).map(one).collect::<Option<_>>()?)
        }
        b"cfilter" => {
            (b.array()? == [0u8]).then_some(())?;
            let block = b.array()?;
            let n = b.count()?;
            Message::Filter { block, filter: b.take(n)?.to_vec() }
        }
        b"block" => Message::Block(body.to_vec()),
        b"getdata" => {
            let n = b.count().filter(|n| *n <= 50_000)?;
            let mut all = vec![];
            for _ in 0..n {
                let kind = u32::from_le_bytes(b.array()?);
                let id = b.array()?;
                // With or without signatures. We always send all of it.
                if kind & !0x4000_0000 == 1 {
                    all.push(id);
                }
            }
            Message::WantTx(all)
        }
        b"notfound" => Message::NotThere,
        _ => Message::Other,
    })
}

/// Takes the next message from what has come so far. None means that more has to come.
pub fn next(got: &mut Vec<u8>) -> Result<Option<Message>, Bad> {
    if got.iter().zip(&NET.magic).any(|(a, b)| a != b) {
        return Err(Bad::Network);
    }
    if got.len() < 24 {
        return Ok(None);
    }
    let length = u32::from_le_bytes([got[16], got[17], got[18], got[19]]) as usize;
    if length > MOST {
        return Err(Bad::TooLong);
    }
    if got.len() < 24 + length {
        return Ok(None);
    }
    let rest = got.split_off(24 + length);
    let whole = std::mem::replace(got, rest);
    if twice(&whole[24..])[..4] != whole[20..24] {
        return Err(Bad::Damaged);
    }
    let end = whole[4..16].iter().position(|b| *b == 0).unwrap_or(12);
    read(&whole[4..4 + end], &whole[24..]).map(Some).ok_or(Bad::Damaged)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::unhex;

    #[test]
    fn whole_and_in_pieces() {
        // An empty message of this network, as Bitcoin Core writes it.
        assert_eq!(verack(), unhex("fabfb5da76657261636b000000000000000000005df6e0e2"));
        let all = [verack(), version(7), message("ping", &[1; 8]), message("feefilter", &[0; 8])].concat();
        let (mut got, mut said) = (vec![], vec![]);
        for b in &all {
            got.push(*b);
            said.extend(next(&mut got).unwrap());
        }
        let version = Message::Version { services: 0, nonce: 7 };
        assert_eq!(said, [Message::Verack, version, Message::Ping([1; 8]), Message::Other]);
        assert!(got.is_empty() && !useful(0) && useful(0x449));
    }

    #[test]
    fn what_is_wrong() {
        // The first bytes of a message on another network.
        assert_eq!(next(&mut vec![0xfa, 0xbf, 0xb5, 0xdb]), Err(Bad::Network));
        let mut long = verack();
        long[16..20].copy_from_slice(&5_000_000u32.to_le_bytes());
        assert_eq!(next(&mut long), Err(Bad::TooLong));
        let mut changed = message("ping", &[1; 8]);
        changed[30] = 2;
        assert_eq!(next(&mut changed), Err(Bad::Damaged));
        for (name, body) in [("ping", vec![1]), ("headers", vec![0xfe, 255, 255, 255, 255]), ("cfilter", vec![0; 33])] {
            assert_eq!(next(&mut message(name, &body)), Err(Bad::Damaged), "{name}");
        }
        let mut two = vec![2];
        two.extend([0; 162]);
        assert_eq!(next(&mut message("headers", &two)), Ok(Some(Message::Headers(vec![[0; 80]; 2]))));
    }
}
