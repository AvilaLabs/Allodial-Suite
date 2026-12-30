//! A line that is made worse on purpose, to see what a call does then: some packets are lost, there is less room, or everything stands still for a
//! moment. Only the program in the terminal can ask for it, never the phone or the page.

use crate::random;
use std::collections::VecDeque;
use suite_calls::call::Way;
use suite_calls::{Time, MS};

/// What a packet has around it on the way.
const OUTSIDE: usize = 28;
/// How long the queue may get before more is thrown away, as in the simulator.
const QUEUE: Time = 300 * MS;

/// One direction.
#[derive(Default)]
struct Pipe {
    free: Time,
}

#[derive(Default)]
pub struct Rough {
    /// How many of a thousand are lost, bits per second or 0 for all there is, and until when nothing passes.
    loss: u64,
    rate: u64,
    hold: Time,
    out: Pipe,
    back: Pipe,
    queue: VecDeque<(Time, Way, Vec<u8>)>,
}

impl Rough {
    pub fn set(&mut self, now: Time, loss: u64, rate: u64, hold: Time) {
        (self.loss, self.rate, self.hold) = (loss.min(1000), rate, now.saturating_add(hold));
    }

    pub fn is_fine(&self, now: Time) -> bool {
        self.loss == 0 && self.rate == 0 && self.hold <= now && self.queue.is_empty()
    }

    fn passes(&mut self, now: Time, size: usize, back: bool) -> Option<Time> {
        let mut b = [0; 4];
        random(&mut b);
        let rate = self.rate;
        let p = if back { &mut self.back } else { &mut self.out };
        if u64::from(u32::from_be_bytes(b)) % 1000 < self.loss || p.free > now + QUEUE {
            return None;
        }
        p.free = p.free.max(now) + ((size + OUTSIDE) as u64 * 8_000_000).checked_div(rate).unwrap_or(0);
        Some(p.free.max(self.hold))
    }

    /// Takes what is to be sent, and gives what leaves now.
    pub fn send(&mut self, now: Time, all: Vec<(Way, Vec<u8>)>) -> Vec<(Way, Vec<u8>)> {
        for (to, b) in all {
            if let Some(at) = self.passes(now, b.len(), false) {
                self.queue.push_back((at, to, b));
            }
        }
        let due = self.queue.iter().take_while(|q| q.0 <= now).count();
        self.queue.drain(..due).map(|q| (q.1, q.2)).collect()
    }

    pub fn next(&self) -> Option<Time> {
        self.queue.front().map(|q| q.0)
    }

    /// When a packet that has come may go on, if it does.
    pub fn comes(&mut self, now: Time, size: usize) -> Option<Time> {
        self.passes(now, size, true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_does_what_it_is_told() {
        let to = Way::At("127.0.0.1:9".parse().unwrap());
        let one = || vec![(to, vec![0; 972])];
        let mut r = Rough::default();
        assert!(r.is_fine(5) && r.send(5, one()).len() == 1);
        // 1000 bytes at 1 Mbit/s take 8 ms.
        r.set(0, 0, 1_000_000, 0);
        assert!(r.send(1000, one()).is_empty() && r.send(1000, one()).is_empty() && !r.is_fine(1000));
        assert_eq!((r.next(), r.send(9000, vec![]).len(), r.send(16_999, vec![]).len()), (Some(9000), 1, 0));
        assert_eq!(r.send(17_000, vec![]).len(), 1);
        r.set(20_000, 0, 0, 50_000);
        assert!(r.send(21_000, one()).is_empty() && r.comes(21_000, 100) == Some(70_000));
        assert_eq!(r.send(70_000, one()).len(), 2);
        r.set(80_000, 1000, 0, 0);
        assert!(r.send(80_000, one()).is_empty() && r.comes(80_000, 100).is_none());
        r.set(90_000, 0, 0, 0);
        assert!(r.is_fine(90_000));
        // Not more than the queue holds.
        r.set(100_000, 0, 100_000, 0);
        (0..50).for_each(|_| drop(r.send(100_000, one())));
        assert_eq!(r.queue.len(), 4);
    }
}
