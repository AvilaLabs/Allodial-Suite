//! What the messenger needs around it on a real computer: notes on the disk, a line to the host, a loop that never
//! stops, and one set of commands. The phone app and the program in the terminal use the same commands.

pub mod app;
pub mod bell;
pub mod calls;
pub mod echo;
pub mod games;
mod groups;
pub mod json;
pub mod keep;
pub mod knock;
pub mod line;
pub mod nap;
pub mod page;
pub mod rough;
pub mod runner;

use std::io::Read;

/// From the system.
pub fn random(b: &mut [u8]) {
    let done = std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(b));
    // Without randomness nothing here is worth anything, so there is no way to go on.
    done.expect("the system gives no random numbers");
}
