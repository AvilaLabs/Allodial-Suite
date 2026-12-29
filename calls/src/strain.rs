//! Whether this phone keeps up. The voice comes first: when it is held up here, and not in the network, the pictures give way step by step,
//! before there are holes in the voice.
//!
//! Three things happen at even times if a phone keeps up: a frame comes from the microphone, the speaker takes some sound, and packets
//! are sent. How late they are says more than the load, which an app can't see, or the heat, which may come long after.

use crate::{Time, MS, SECOND};

/// What is left at each step: the lines of a picture, our own and theirs, and how many of ours there are in a second.
const STEPS: [(u16, u16, u8); 5] = [(u16::MAX, u16::MAX, 30), (540, 540, 15), (270, 270, 10), (0, 180, 0), (0, 0, 0)];
/// So much of the time may be lost without a consequence.
const FREE: f64 = 0.08;
/// More than this is too much, and a single stop never counts for as much.
const MUCH: Time = 250 * MS;
const ONE: Time = 240 * MS;
/// A step needs some time until it helps.
const SETTLES: Time = 700 * MS;
/// After a step back up it is tried this much later again, and later each time that it was too early.
const REST: Time = 15 * SECOND;
const REST_MOST: Time = 120 * SECOND;

#[derive(Default)]
struct Late {
    /// How much there is of it, after what is free.
    much: Time,
    at: Time,
}

impl Late {
    fn add(&mut self, now: Time, late: Time) {
        self.much = self.now(now) + late.min(ONE);
        self.at = now;
    }

    fn now(&self, now: Time) -> Time {
        self.much.saturating_sub((now.saturating_sub(self.at) as f64 * FREE) as Time)
    }
}

pub struct Strain {
    step: usize,
    since: Time,
    rest: Time,
    /// When it last went back up.
    rose: Time,
    voice: Late,
    ear: Late,
    out: Late,
    said: Option<Time>,
    /// When the speaker needs more sound.
    due: Option<Time>,
    sent: Option<Time>,
}

impl Default for Strain {
    fn default() -> Strain {
        let late = Late::default;
        let (voice, ear, out) = (late(), late(), late());
        Strain { step: 0, since: 0, rest: REST, rose: 0, voice, ear, out, said: None, due: None, sent: None }
    }
}

impl Strain {
    /// A frame came from the microphone.
    pub fn said(&mut self, now: Time, recorded: Time) {
        let gap = self.said.replace(now).map_or(0, |s| now.saturating_sub(s + 60 * MS));
        // One that is old each time is as bad as one that is missing.
        let old = if now.saturating_sub(recorded) > 120 * MS { 20 * MS } else { 0 };
        self.voice.add(now, gap.max(old));
    }

    /// The speaker took so many times 10 ms.
    pub fn played(&mut self, now: Time, ticks: u64) {
        let due = self.due.unwrap_or(now);
        self.ear.add(now, now.saturating_sub(due + 60 * MS));
        // What was missed doesn't come back.
        self.due = Some(due.max(now) + ticks * 10 * MS);
    }

    /// Nothing is said now.
    pub fn quiet(&mut self) {
        self.said = None;
    }

    /// Nothing is heard now.
    pub fn deaf(&mut self) {
        self.due = None;
    }

    /// Packets are sent now, which should happen every 10 ms. Gives whether the step is another one.
    pub fn sent(&mut self, now: Time, pictures: bool) -> bool {
        let gap = self.sent.replace(now).map_or(0, |s| now.saturating_sub(s + 60 * MS));
        self.out.add(now, gap);
        let was = self.step;
        let much = [&self.voice, &self.ear, &self.out].iter().map(|l| l.now(now)).max().unwrap_or(0);
        // Going back up is only a try, and the voice pays for it if it was too early. After a step down the next one may be needed soon.
        let near = |t: Time| t > 0 && now < t + 5 * SECOND;
        let tries = near(self.rose) || self.step > 0 && near(self.since);
        if !pictures {
            // There is nothing that could give way.
            (self.step, self.rest) = (0, REST);
            self.clear();
        } else if now < self.since + SETTLES {
            self.clear();
        } else if much > (if tries { MUCH / 3 } else { MUCH }) && self.step + 1 < STEPS.len() {
            if self.rose > 0 && now < self.rose + self.rest {
                self.rest = (self.rest * 2).min(REST_MOST);
            }
            (self.step, self.since) = (self.step + 1, now);
            self.clear();
        } else if much > MUCH / 4 {
            // Not good enough for more.
            self.since = self.since.max(now.saturating_sub(self.rest / 2));
        } else if self.step > 0 && now > self.since + self.rest {
            (self.step, self.since, self.rose) = (self.step - 1, now, now);
        }
        self.step != was
    }

    fn clear(&mut self) {
        (self.voice.much, self.ear.much, self.out.much) = (0, 0, 0);
    }

    /// 0 if all is well, and up to 4.
    pub fn step(&self) -> u8 {
        self.step as u8
    }

    pub fn lines(&self) -> u16 {
        STEPS[self.step].0
    }

    pub fn their_lines(&self) -> u16 {
        STEPS[self.step].1
    }

    pub fn each(&self) -> u8 {
        STEPS[self.step].2
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A phone that does everything `late` after its time, and stands still for `stop` in each second. Gives the steps, one a second.
    fn run(s: &mut Strain, from: Time, seconds: Time, late: Time, stop: Time, pictures: bool) -> Vec<u8> {
        let mut all = vec![];
        for t in (from * 1000..(from + seconds) * 1000).step_by(10) {
            let now = t * MS;
            if now % SECOND >= stop {
                if t % 20 == 0 {
                    s.said(now, now.saturating_sub(late));
                }
                s.played(now, 1);
                s.sent(now, pictures);
            }
            if t % 1000 == 990 {
                all.push(s.step());
            }
        }
        all
    }

    #[test]
    fn a_phone_that_keeps_up() {
        let mut s = Strain::default();
        assert!(run(&mut s, 10, 60, 40 * MS, 0, true).iter().all(|n| *n == 0));
        // A short stop now and then is no reason, and neither is a single long one.
        assert!(run(&mut s, 70, 60, 40 * MS, 90 * MS, true).iter().all(|n| *n == 0));
        assert!(run(&mut s, 130, 1, 40 * MS, 900 * MS, true).iter().all(|n| *n == 0));
        assert!(run(&mut s, 131, 60, 40 * MS, 0, true).iter().all(|n| *n == 0));
    }

    #[test]
    fn one_that_does_not() {
        let mut s = Strain::default();
        let all = run(&mut s, 10, 12, 40 * MS, 400 * MS, true);
        assert_eq!(all.last(), Some(&4), "{all:?}");
        assert!(all.windows(2).all(|w| w[0] <= w[1]), "{all:?}");
        // It gets better, and all comes back one after the other.
        let all = run(&mut s, 22, 80, 40 * MS, 0, true);
        assert!(all[5] == 4 && all.last() == Some(&0) && all.windows(2).all(|w| w[0] >= w[1]), "{all:?}");
        // Old frames alone are enough, even if they come evenly.
        assert!(run(&mut s, 102, 20, 200 * MS, 0, true).iter().any(|n| *n > 0));
    }

    #[test]
    fn one_that_can_do_a_little() {
        // Only from the second step on does it keep up. It tries again more and more seldom.
        let mut s = Strain::default();
        let (mut now, mut times) = (10, vec![]);
        while now < 910 {
            let was = s.step();
            let stop = if was < 2 { 400 * MS } else { 0 };
            run(&mut s, now, 1, 40 * MS, stop, true);
            if s.step() < 2 && was == 2 {
                times.push(now);
            }
            now += 1;
        }
        assert!(times.len() < 14, "{times:?}");
        assert!(times.windows(2).last().is_some_and(|w| w[1] - w[0] > 60), "{times:?}");
    }

    #[test]
    fn without_pictures_nothing_gives_way() {
        let mut s = Strain::default();
        assert!(run(&mut s, 10, 20, 40 * MS, 500 * MS, false).iter().all(|n| *n == 0));
    }
}
