//! What happened to each picture, for finding out why one stood still. It is off unless a test asks for it. It has times, sizes and numbers, and
//! nothing about who it is or what is seen.
//!
//! One line each, times in microseconds of our clock:
//!
//! - `s` number, bytes, whole, taken, given to us by the encoder: a picture to send
//! - `z` number, when its last packet left
//! - `r` number, bytes, whole, how far back the one it builds on is, first packet, complete, and how the last piece came: 0 in turn, 1 later than
//!   others, as when it was sent again, 2 from a repair
//! - `x` number, when, and why it is never decoded: `b` for what it builds on is missing, `n` for a newer whole one came first
//! - `l` number, when it went to the decoder, shown or not, how long it should wait
//! - `m` when, and how many lines at most were asked for from then on, 65535 if as many as there are
//! - `w` when a whole picture was asked for: `o` by the other side, `u` by us
//! - `i` and `u` when, bytes: a packet that came in and one that went out, only if packets are asked for

use crate::Time;
use std::fmt::Write;

/// About a minute, if nobody comes for them.
const MOST: usize = 1 << 20;

#[derive(Default)]
pub struct Log {
    pub on: bool,
    pub packets: bool,
    text: String,
}

impl Log {
    pub fn add(&mut self, what: char, numbers: &[u64]) {
        if self.on && self.text.len() < MOST {
            self.text.push(what);
            for n in numbers {
                let _ = write!(self.text, " {n}");
            }
            self.text.push('\n');
        }
    }

    pub fn packet(&mut self, what: char, now: Time, bytes: usize) {
        if self.packets {
            self.add(what, &[now, bytes as u64]);
        }
    }

    /// With a letter for the reason behind it.
    pub fn why(&mut self, what: char, numbers: &[u64], why: char) {
        if self.on && self.text.len() < MOST {
            self.add(what, numbers);
            self.text.pop();
            let _ = writeln!(self.text, " {why}");
        }
    }

    pub fn take(&mut self) -> String {
        std::mem::take(&mut self.text)
    }
}
