//! Whether the decoder here keeps up with the pictures of the other side. If too many wait for it, smaller ones are asked for, since they would
//! only come later and later, and then all at once be thrown away.

use crate::{Time, SECOND};

/// What is asked for at each step.
const LINES: [u16; 5] = [u16::MAX, 540, 360, 270, 180];
/// So many may wait, as after a short stop.
const MANY: usize = 10;
/// After so long it is tried with a larger size again, and later each time that it was too early.
const REST: Time = 15 * SECOND;
const REST_MOST: Time = 120 * SECOND;

pub struct Lag {
    step: usize,
    /// Since when too many wait.
    since: Option<Time>,
    changed: Time,
    rose: Option<Time>,
    rest: Time,
}

impl Default for Lag {
    fn default() -> Lag {
        Lag { step: 0, since: None, changed: 0, rose: None, rest: REST }
    }
}

impl Lag {
    pub fn lines(&self) -> u16 {
        LINES[self.step]
    }

    /// Nobody looks, so nothing waits for the decoder.
    pub fn quiet(&mut self) {
        self.since = None;
    }

    /// So many pictures wait now. True if another size is wanted from now on.
    pub fn look(&mut self, now: Time, waiting: usize) -> bool {
        let was = self.step;
        if waiting > MANY {
            // After a step it takes a moment until the smaller ones come, and the first of them ends the waiting.
            if now >= *self.since.get_or_insert(now) + SECOND && self.step + 1 < LINES.len() {
                if self.rose.take().is_some_and(|r| now < r + self.rest) {
                    self.rest = (self.rest * 2).min(REST_MOST);
                }
                self.step += 1;
                (self.changed, self.since) = (now, None);
            }
        } else {
            self.since = None;
            if self.step > 0 && now >= self.changed + self.rest {
                self.step -= 1;
                (self.changed, self.rose) = (now, Some(now));
            }
        }
        self.step != was
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::MS;

    #[test]
    fn smaller_ones_if_too_many_wait() {
        let mut l = Lag::default();
        // A short stop is no reason, nor are a few that always wait.
        assert!(!l.look(0, 30) && !l.look(900 * MS, 40) && !l.look(950 * MS, 0) && !l.look(1500 * MS, 30));
        assert!((0..60).all(|t| !l.look((2 + t) * SECOND, 10)));
        let from = 100 * SECOND;
        assert!(!l.look(from, 11) && l.look(from + SECOND, 40) && l.lines() == 540);
        assert!(!l.look(from + 1100 * MS, 45) && l.look(from + 2200 * MS, 70) && l.lines() == 360);
        // It comes back by itself, and later if that was too early.
        let back = from + 2200 * MS + REST;
        assert!(!l.look(back - MS, 0) && l.look(back, 0) && l.lines() == 540);
        assert!(!l.look(back + SECOND, 20) && l.look(back + 2 * SECOND, 40) && l.lines() == 360);
        assert!(!l.look(back + 2 * SECOND + REST, 0) && l.look(back + 2 * SECOND + 2 * REST, 0));
        // It never asks for less than the smallest.
        for t in 0..100 {
            l.look((1000 + t) * SECOND, 80);
        }
        assert_eq!(l.lines(), 180);
    }
}
