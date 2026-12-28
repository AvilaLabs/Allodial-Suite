//! What the program for the terminal and the desktop app both need.

use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use suite_core::drive::{hex, Outside};
use suite_core::host::Host;
use suite_core::{Fail, Result};
use suite_host::disk::DiskHost;

pub mod page;
pub mod pass;
pub mod wishes;

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

pub fn outside(host: Arc<dyn Host>) -> Outside {
    let mut random = fs::File::open("/dev/urandom").expect("no randomness from the system");
    Outside {
        numbers: suite_core::rows::COMPUTERS,
        host,
        // Going on without randomness would reuse a key, so it stops here instead.
        random: Box::new(move |b| random.read_exact(b).expect("no randomness from the system")),
        clock: Box::new(now),
    }
}

/// Opens the host in this folder, or makes one, and gives its name. A page that has notes about another host must not
/// take this one for it.
pub fn host(folder: &Path) -> Result<(DiskHost, String)> {
    if folder.is_dir() && !folder.join("host/lanes").is_dir() && fs::read_dir(folder)?.next().is_some() {
        return Err(Fail::Disk(format!("{} has other things in it, so pick a new folder", folder.display())));
    }
    let host = DiskHost::open(&folder.join("host"))?;
    let name = folder.join("host/name");
    if !name.exists() {
        let mut b = [0; 16];
        fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
        suite_core::disk::write_whole(&name, hex(&b).as_bytes())?;
    }
    Ok((host, fs::read_to_string(name)?))
}
