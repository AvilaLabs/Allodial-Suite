//! What a wallet needs from a computer: a folder for its notes, chance, and connections to nodes. It only speaks to nodes on this computer.

pub mod keep;
pub mod node;
pub mod person;
pub mod regtest;

pub fn random(b: &mut [u8]) {
    let done = std::fs::File::open("/dev/urandom").and_then(|mut f| std::io::Read::read_exact(&mut f, b));
    // A wallet without chance gives its keys away, so there is no way to go on.
    done.expect("the system gives no random numbers");
}

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
