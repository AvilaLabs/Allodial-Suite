//! What the two programs tell each other about the call. Notes arrive once and in order.

use crate::small;
use std::net::{IpAddr, SocketAddr};
use suite_core::wire::{Reader, Writer};

/// Why somebody sends no picture.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Blank {
    #[default]
    Chosen,
    /// Their phone has too much to do, and the voice goes first.
    Busy,
    /// Their network has no room for it.
    Narrow,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Codec {
    H264 = 1,
    Hevc = 2,
    Av1 = 3,
}

impl Codec {
    pub fn from(n: u8) -> Option<Codec> {
        [Codec::H264, Codec::Hevc, Codec::Av1].into_iter().find(|c| *c as u8 == n)
    }
}

/// What a phone can encode or decode without its processor, up to so many lines of the shorter side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Can {
    pub codec: Codec,
    pub encode: u16,
    pub decode: u16,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Note {
    /// The phone rings.
    Rings,
    Answered,
    Declined,
    /// They are in another call.
    Busy,
    Ended,
    Can(Vec<Can>),
    /// Whether a picture comes, and how far it has to be turned to stand upright.
    Picture {
        on: bool,
        turn: u8,
        /// If none comes although the camera is on.
        blank: Blank,
    },
    Muted(bool),
    /// Data shall be saved.
    Thrifty(bool),
    /// Where one could be reached directly.
    Places(Vec<SocketAddr>),
    /// This call waits here, and nobody listens.
    Held(bool),
    /// How many lines of the picture somebody here looks at, and 0 for none, and how many pictures in a second are enough. Until something is said,
    /// it is all of them. An older app doesn't say the second, and doesn't read it.
    Sees(u16, u8),
    /// The voice from the other side arrives badly.
    Weak(bool),
    /// The small things that the app on the other side knows (`small`).
    Knows(Vec<u8>),
    /// One of them, its kind and its content.
    Small(u8, Vec<u8>),
    Unknown,
}

const PLACES: usize = 8;
/// As many pictures in a second as there are.
pub const ALL: u8 = 30;

impl Note {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Note::Rings => w.byte(1),
            Note::Answered => w.byte(2),
            Note::Declined => w.byte(3),
            Note::Busy => w.byte(4),
            Note::Ended => w.byte(5),
            Note::Can(all) => {
                w.byte(6);
                for c in all {
                    w.byte(c.codec as u8);
                    w.raw(&c.encode.to_be_bytes());
                    w.raw(&c.decode.to_be_bytes());
                }
            }
            Note::Picture { on, turn, blank } => w.raw(&[7, (*on).into(), *turn | (*blank as u8) << 2]),
            Note::Muted(on) => w.raw(&[8, (*on).into()]),
            Note::Thrifty(on) => w.raw(&[9, (*on).into()]),
            Note::Places(all) => {
                w.byte(10);
                all.iter().take(PLACES).for_each(|a| put_address(&mut w, a));
            }
            Note::Held(on) => w.raw(&[11, (*on).into()]),
            Note::Sees(lines, each) => {
                w.byte(12);
                w.raw(&lines.to_be_bytes());
                w.byte(*each);
            }
            Note::Weak(on) => w.raw(&[13, (*on).into()]),
            Note::Knows(all) => {
                w.byte(14);
                all.iter().take(small::KINDS).for_each(|k| w.byte(*k));
            }
            Note::Small(what, b) => {
                w.raw(&[15, *what]);
                w.raw(b);
            }
            Note::Unknown => w.byte(0),
        }
        w.0
    }

    pub fn read(b: &[u8]) -> Note {
        let mut r = Reader(b);
        let flag = |r: &mut Reader| r.byte().map(|b| b == 1);
        let note = match r.byte() {
            Some(1) => Some(Note::Rings),
            Some(2) => Some(Note::Answered),
            Some(3) => Some(Note::Declined),
            Some(4) => Some(Note::Busy),
            Some(5) => Some(Note::Ended),
            Some(6) => {
                let mut all = vec![];
                while let (Some(c), Some(e), Some(d), true) = (r.byte(), r.array(), r.array(), all.len() < 16) {
                    let (encode, decode) = (u16::from_be_bytes(e), u16::from_be_bytes(d));
                    all.extend(Codec::from(c).map(|codec| Can { codec, encode, decode }));
                }
                Some(Note::Can(all))
            }
            Some(7) => flag(&mut r).zip(r.byte()).map(|(on, b)| {
                let blank =
                    [Blank::Chosen, Blank::Busy, Blank::Narrow].get(usize::from(b >> 2)).copied().unwrap_or_default();
                Note::Picture { on, turn: b % 4, blank }
            }),
            Some(8) => flag(&mut r).map(Note::Muted),
            Some(9) => flag(&mut r).map(Note::Thrifty),
            Some(10) => {
                let mut all = vec![];
                while let (Some(a), true) = (address(&mut r), all.len() < PLACES) {
                    all.push(a);
                }
                Some(Note::Places(all))
            }
            Some(11) => flag(&mut r).map(Note::Held),
            Some(12) => r.array().map(|b| Note::Sees(u16::from_be_bytes(b), r.byte().unwrap_or(ALL).clamp(1, ALL))),
            Some(13) => flag(&mut r).map(Note::Weak),
            Some(14) => {
                let mut all = vec![];
                for k in r.0.iter().take(small::KINDS) {
                    if small::KNOWN.contains(k) && !all.contains(k) {
                        all.push(*k);
                    }
                }
                Some(Note::Knows(all))
            }
            Some(15) if r.0.len() <= small::MOST => r.byte().map(|what| Note::Small(what, r.0.to_vec())),
            _ => None,
        };
        note.unwrap_or(Note::Unknown)
    }
}

/// 18 bytes.
pub fn put_address(w: &mut Writer, a: &SocketAddr) {
    let ip = match a.ip() {
        IpAddr::V4(v) => v.to_ipv6_mapped(),
        IpAddr::V6(v) => v,
    };
    w.raw(&ip.octets());
    w.raw(&a.port().to_be_bytes());
}

pub fn address(r: &mut Reader) -> Option<SocketAddr> {
    let ip = std::net::Ipv6Addr::from(r.array::<16>()?);
    let port = u16::from_be_bytes(r.array()?);
    Some(SocketAddr::new(plain(IpAddr::V6(ip)), port))
}

/// An IPv4 address that is written as an IPv6 one is the same as itself.
pub fn plain(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v) => v.to_ipv4_mapped().map_or(ip, IpAddr::V4),
        v => v,
    }
}

/// Whether packets may be sent there because a contact says so. Never to this phone itself, and never to many at once.
pub fn is_fit(a: &SocketAddr) -> bool {
    let bad = match a.ip() {
        IpAddr::V4(v) => v.is_loopback() || v.is_unspecified() || v.is_multicast() || v.is_broadcast(),
        IpAddr::V6(v) => v.is_loopback() || v.is_unspecified() || v.is_multicast(),
    };
    !bad && a.port() >= 1024
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_come_back_as_they_were() {
        let places = vec!["192.168.1.20:7641".parse().unwrap(), "[2001:db8::1]:5000".parse().unwrap()];
        for n in [
            Note::Rings,
            Note::Answered,
            Note::Declined,
            Note::Busy,
            Note::Ended,
            Note::Can(vec![
                Can { codec: Codec::Av1, encode: 1080, decode: 2160 },
                Can { codec: Codec::H264, encode: 1080, decode: 0 },
            ]),
            Note::Picture { on: true, turn: 3, blank: Blank::Chosen },
            Note::Picture { on: false, turn: 2, blank: Blank::Busy },
            Note::Picture { on: false, turn: 0, blank: Blank::Narrow },
            Note::Muted(true),
            Note::Thrifty(false),
            Note::Places(places),
            Note::Held(true),
            Note::Sees(540, 10),
            Note::Weak(false),
            Note::Knows(vec![small::REACTION, small::DRAWING]),
            Note::Small(small::REACTION, vec![5, 0, 0, 0, 9]),
            Note::Small(2, vec![]),
        ] {
            assert_eq!(Note::read(&n.write()), n);
        }
        // From an older app, and from somebody who sends nonsense.
        assert_eq!(Note::read(&[12, 2, 28]), Note::Sees(540, 30));
        assert_eq!(Note::read(&[12, 2, 28, 0]), Note::Sees(540, 1));
        assert_eq!(Note::read(&[12, 2, 28, 255]), Note::Sees(540, 30));
        assert_eq!(Note::read(&[]), Note::Unknown);
        assert_eq!(Note::read(&[99, 1, 2]), Note::Unknown);
        assert_eq!(Note::read(&[7, 1]), Note::Unknown);
        // Only what this app knows of the first 32, each of them once.
        assert_eq!(Note::read(&[14]), Note::Knows(vec![]));
        assert_eq!(Note::read(&[14, 9, 3, 3, 1, 0, 3]), Note::Knows(vec![3, 1]));
        assert_eq!(Note::read(&[&[14][..], &[9; 32], &[1]].concat()), Note::Knows(vec![]));
        assert_eq!(Note::read(&[15]), Note::Unknown);
        let long = |n| Note::read(&[&[15, 2][..], &vec![0; n]].concat());
        assert_eq!(long(299), Note::Small(2, vec![0; 299]));
        assert_eq!(long(300), Note::Unknown);
    }

    #[test]
    fn some_addresses_are_never_used() {
        for bad in
            ["127.0.0.1:5000", "0.0.0.0:5000", "224.0.0.1:5000", "255.255.255.255:5000", "[::1]:5000", "10.0.0.1:53"]
        {
            assert!(!is_fit(&bad.parse().unwrap()), "{bad}");
        }
        assert!(is_fit(&"192.168.1.20:7641".parse().unwrap()));
        // The same hidden in IPv6.
        let mut w = Writer::default();
        put_address(&mut w, &"127.0.0.1:5000".parse().unwrap());
        assert!(!is_fit(&address(&mut Reader(&w.0)).unwrap()));
    }
}
