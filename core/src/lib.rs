//! The base of the Allodial Suite: the key, the sealing, keeping several computers the same, and
//! bringing everything back from the words. See docs/STORAGE.md.

pub mod crypto;
pub mod cut;
pub mod device;
#[cfg(unix)]
pub mod disk;
#[cfg(unix)]
pub mod drive;
pub mod host;
pub mod keys;
pub mod letters;
pub mod meet;
pub mod model;
pub mod part;
pub mod plan;
pub mod qr;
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
    /// The host didn't do what was asked, and won't when it is asked again.
    Host(String),
    /// The host can't be reached, or no answer came. It may have done what was asked.
    Away(String),
    /// The host has no room for more. What is there can be read and removed as before.
    Full(String),
    /// The host takes nothing more from this key. What is there can be read and removed as before.
    Closed(String),
    /// The host doesn't know this key.
    Stranger(String),
    /// The host has given the place to somebody else's key, or doesn't know any of ours, so it can't be taken back.
    Taken(String),
    /// This isn't the host that was meant. The files were moved to another one meanwhile.
    Elsewhere(String),
    /// The host answers, but what it was given is gone or damaged.
    Lost(String),
    /// This computer's own disk.
    Disk(String),
    /// Only in tests: the program was stopped here.
    Crash,
}

type Kind = (u8, u16, fn(String) -> Fail);

/// The kinds that can be over the next time, as they are written down: a number that never changes, and the status of HTTP.
const KINDS: [Kind; 5] = [
    (4, 503, Fail::Away),
    (5, 507, Fail::Full),
    (6, 403, Fail::Closed),
    (7, 401, Fail::Stranger),
    (8, 421, Fail::Elsewhere),
];

impl Fail {
    /// Whether nothing is wrong with what was asked, so that it waits and is asked again later.
    pub fn passes(&self) -> bool {
        self.kind().is_some()
    }

    /// The number and the status for such a kind, and what is said about it.
    pub fn kind(&self) -> Option<(u8, u16, &str)> {
        let (n, m) = match self {
            Fail::Away(m) => (0, m),
            Fail::Full(m) => (1, m),
            Fail::Closed(m) => (2, m),
            Fail::Stranger(m) => (3, m),
            Fail::Elsewhere(m) => (4, m),
            _ => return None,
        };
        Some((KINDS[n].0, KINDS[n].1, m))
    }

    /// The other way round, from the number or the status.
    pub fn of_kind(number: u16, why: String) -> Option<Fail> {
        KINDS.iter().find(|k| u16::from(k.0) == number || k.1 == number).map(|k| k.2(why))
    }
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Fail::Host(m)
            | Fail::Away(m)
            | Fail::Full(m)
            | Fail::Closed(m)
            | Fail::Stranger(m)
            | Fail::Taken(m)
            | Fail::Elsewhere(m) => {
                write!(f, "host: {m}")
            }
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
