//! Payments between two people who write to each other, made on the Bitcoin chain. There is no network, no file and no screen in here.
//! docs/PAY.md has the design. It knows only a chain for tests.

pub mod address;
pub mod block;
pub mod chain;
pub mod choose;
pub mod filter;
pub mod keys;
pub mod net;
mod note;
pub mod peer;
pub mod purse;
pub mod rail;
pub mod tab;
pub mod tx;
pub mod wallet;

#[cfg(test)]
pub(crate) mod tests {
    pub const ABOUT: &str =
        "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    pub fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    pub fn unhex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }
}

#[cfg(test)]
extern crate self as suite_pay;
#[cfg(test)]
mod attacks;
#[cfg(test)]
#[path = "../tests/common/mod.rs"]
mod common;
