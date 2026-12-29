//! The one network this program knows. It is a chain that somebody makes on their own computer for tests.
//!
//! The real network isn't in here at all: neither its first block nor its magic bytes nor how its addresses begin. So
//! there is no switch that somebody could turn by accident. `refuses_the_real_network` in tests/guard.rs checks every way in.

/// What a chain is made of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Net {
    /// How its addresses begin.
    pub prefix: &'static str,
    /// The first four bytes of every message between two nodes.
    pub magic: [u8; 4],
    /// The number of the coin in BIP44.
    pub coin: u32,
    /// The easiest target that a block may have, as it is written in a header.
    pub easiest: u32,
    /// After how many blocks the target changes, or 0 for never.
    pub every: u32,
    /// How many seconds these blocks should take.
    pub meant: u32,
    /// After how many blocks a new block brings half as many new coins.
    pub halving: u32,
    /// Where the phone begins to follow the chain.
    pub start: (u32, [u8; 80]),
}

/// The first block of regtest.
const FIRST: [u8; 80] = {
    let mut h = [0; 80];
    h[0] = 1;
    let root = [
        0x3b, 0xa3, 0xed, 0xfd, 0x7a, 0x7b, 0x12, 0xb2, 0x7a, 0xc7, 0x2c, 0x3e, 0x67, 0x76, 0x8f, 0x61, 0x7f, 0xc8,
        0x1b, 0xc3, 0x88, 0x8a, 0x51, 0x32, 0x3a, 0x9f, 0xb8, 0xaa, 0x4b, 0x1e, 0x5e, 0x4a,
    ];
    let mut i = 0;
    while i < 32 {
        h[36 + i] = root[i];
        i += 1;
    }
    let end = [0xda, 0xe5, 0x49, 0x4d, 0xff, 0xff, 0x7f, 0x20, 2, 0, 0, 0];
    let mut i = 0;
    while i < 12 {
        h[68 + i] = end[i];
        i += 1;
    }
    h
};

pub const NET: Net = Net {
    prefix: "bcrt",
    magic: [0xfa, 0xbf, 0xb5, 0xda],
    coin: 1,
    easiest: 0x207f_ffff,
    every: 0,
    meant: 0,
    halving: 150,
    start: (0, FIRST),
};

/// All the coins there will ever be, in satoshis.
pub const ALL_COINS: u64 = 21_000_000 * 100_000_000;
