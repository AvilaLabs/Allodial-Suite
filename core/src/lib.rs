//! The base of the Allodial Suite: the key, the sealing, keeping several computers the same, and
//! bringing everything back from the words. See docs/STORAGE.md.

pub mod crypto;
pub mod cut;
pub mod device;
#[cfg(unix)]
pub mod disk;
#[cfg(unix)]
pub mod drive;
mod hashsig;
pub mod host;
pub mod keys;
pub mod letters;
pub mod model;
pub mod part;
pub mod rows;
pub mod share;
pub mod slhdsa;
pub mod stream;
pub mod tunnel;
pub mod web;
pub mod wire;

/// Why something didn't happen. Nothing is lost by it, and the next round tries again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fail {
    /// The host couldn't be reached, or didn't do what was asked.
    Host(String),
    /// The host answers, but what it was given is gone or damaged.
    Lost(String),
    /// This computer's own disk.
    Disk(String),
    /// Only in tests: the program was stopped here.
    Crash,
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Fail::Host(m) => write!(f, "host: {m}"),
            Fail::Lost(m) => write!(f, "the host {m}"),
            Fail::Disk(m) => write!(f, "disk: {m}"),
            Fail::Crash => write!(f, "stopped"),
        }
    }
}

impl From<std::io::Error> for Fail {
    fn from(e: std::io::Error) -> Self {
        Fail::Disk(e.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Fail>;
