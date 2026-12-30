//! Whether this phone keeps up. The voice comes first: when it is held up here, and not in the network, the pictures give way step by step,
//! before there are holes in the voice.
//!
//! Three things happen at even times if a phone keeps up: a frame comes from the microphone, the speaker takes some sound, and packets
//! are sent. How late they are says more than the load, which an app can't see, or the heat, which may come long after.

use crate::{Time, MS, SECOND};

/// What is left at each step: the lines of a picture, our own and theirs, and how many of each there are in a second.
/// Three small ones a second cost next to nothing, and are more than none.
const STEPS: [(u16, u16, u8, u8); 6] = [
    (u16::MAX, u16::MAX, 30, 30),
    (540, 540, 15, 30),
    (270, 270, 10, 15),
    (180, 180, 3, 10),
    (0, 180, 0, 5),
    (0, 0, 0, 1),
];
/// So much of the time may be lost without a consequence.
const FREE: f64 = 0.08;
/// More than this is too much, and a single stop never counts for as much. If another one follows within a second, it counts in full.
const MUCH: Time = 350 * MS;
const ONE: Time = 240 * MS;
/// Another app that opens is over by then, and no reason to take anything away.
const LASTS: Time = 2 * SECOND;
/// A step needs some time until it helps.
const SETTLES: Time = 700 * MS;
/// When a kind of pictures begins again, the camera, the encoder and the decoder have to be opened. That costs a slow phone a second and more, once,
/// and says nothing about what the pictures cost then. So a try isn't judged by that. It ends in this time only if much more is lost.
const OPENS: Time = 2 * SECOND;
const OPENING: Time = 1000 * MS;
/// After a step back up it is tried this much later again, and later each time that it was too early.
const REST: Time = 15 * SECOND;
const REST_MOST: Time = 120 * SECOND;
/// Without any picture the first try comes this much sooner. What was too much may be long over, as when a call has just begun. A phone that
/// is really too slow gets there after a few tries: 3, 12 and 48 seconds, and then two minutes. So it doesn't swing.
const SOONER: Time = 5;

#[derive(Default)]
struct Late {
    /// How much there is of it, after what is free.
    much: Time,
    at: Time,
    /// When it was last late.
    last: Time,
    /// The longest one since the last step, beyond what is usual.
    longest: Time,
}

impl Late {
    fn add(&mut self, now: Time, late: Time) {
        let again = self.last > 0 && now.saturating_sub(late) < self.last + SECOND;
        // More than this is never needed.
        self.much = (self.now(now) + late.min(if again { 2 * MUCH } else { ONE })).min(OPENING + MUCH);
        self.at = now;
        self.longest = self.longest.max(late);
        if late > 0 {
            self.last = now;
        }
    }

    fn now(&self, now: Time) -> Time {
        self.much.saturating_sub((now.saturating_sub(self.at) as f64 * FREE) as Time)
    }
}

pub struct Strain {
    /// How much later than usual things may be. A program that keeps more sound ready can't come for it often, and nobody hears that.
    pub slack: Time,
    step: usize,
    /// The highest one so far, and how often it changed, for the page that shows how a call was.
    most: usize,
    changes: u32,
    /// Why it changed the last time.
    pub why: &'static str,
    /// How late it came at the most, if that was the reason.
    pub by: Time,
    since: Time,
    rest: Time,
    /// When it last went back up, and whether that has been too early already. Several steps down after one try count once.
    rose: Time,
    /// When a kind of pictures began again, or 0.
    opened: Time,
    early: bool,
    /// Since when it isn't as it should be, or 0.
    bad: Time,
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
        Strain {
            slack: 0,
            step: 0,
            most: 0,
            changes: 0,
            why: "",
            by: 0,
            since: 0,
            rest: REST,
            rose: 0,
            opened: 0,
            early: false,
            bad: 0,
            voice,
            ear,
            out,
            said: None,
            due: None,
            sent: None,
        }
    }
}

impl Strain {
    /// A frame came from the microphone.
    pub fn said(&mut self, now: Time, recorded: Time) {
        let gap = self.said.replace(now).map_or(0, |s| now.saturating_sub(s + 60 * MS + self.slack));
        // One that is old each time is as bad as one that is missing.
        let old = if now.saturating_sub(recorded) > 120 * MS + self.slack { 20 * MS } else { 0 };
        self.voice.add(now, gap.max(old));
    }

    /// The speaker took so many times 10 ms.
    pub fn played(&mut self, now: Time, ticks: u64) {
        let due = self.due.unwrap_or(now);
        self.ear.add(now, now.saturating_sub(due + 60 * MS + self.slack));
        // What was missed doesn't come back.
        self.due = Some(due.max(now) + ticks * 10 * MS);
    }

    /// So much of their voice was here and wasn't played in time, in pieces of 10 ms. The speaker may come evenly all the while. It counts double,
    /// since somebody hears each of them.
    pub fn lost(&mut self, now: Time, pieces: u64) {
        self.ear.add(now, pieces * 20 * MS);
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
        let gap = self.sent.replace(now).map_or(0, |s| now.saturating_sub(s + 60 * MS + self.slack));
        self.out.add(now, gap);
        let was = self.step;
        if self.opened > 0 && now > self.opened + OPENS {
            self.opened = 0;
            self.clear();
        }
        if self.step + 1 == STEPS.len() {
            // Nothing more can give way, so it would only add up, and what is long over would keep the picture away.
            for l in [&mut self.voice, &mut self.ear, &mut self.out] {
                l.much = l.much.min(2 * MUCH);
            }
        }
        let (much, what, longest) = [
            (&self.voice, "the microphone came late"),
            (&self.ear, "the speaker came late"),
            (&self.out, "packets went out late"),
        ]
        .map(|(l, what)| (l.now(now), what, l.longest))
        .into_iter()
        .max_by_key(|x| x.0)
        .unwrap_or_default();
        // Going back up is only a try, and the voice pays for it if it was too early. After a step down the next one may be needed soon. The
        // ones that take a picture away altogether need more of a reason, which a single stop isn't.
        let near = |t: Time| t > 0 && now < t + 5 * SECOND;
        let tries = near(self.rose) || self.step > 0 && near(self.since);
        let limit = match self.step {
            _ if self.opened > 0 => OPENING,
            // More than a single stop.
            _ if near(self.rose) => ONE,
            1 if tries => MUCH / 3,
            _ if tries => MUCH * 3 / 4,
            _ => MUCH,
        };
        self.bad = if much < MUCH / 4 { 0 } else { Some(self.bad).filter(|b| *b > 0).unwrap_or(now) };
        let last = [&self.voice, &self.ear, &self.out].iter().map(|l| l.last).max().unwrap_or(0);
        let lasts = tries || now >= self.bad + LASTS && now < last + SECOND;
        if !pictures {
            // There is nothing that could give way.
            (self.step, self.rest, self.why, self.by) = (0, REST, "there are no pictures", 0);
            self.opened = 0;
            self.clear();
        } else if now < self.since + SETTLES {
            self.clear();
        } else if lasts && much > limit && self.step + 1 < STEPS.len() {
            if self.rose > 0 && now < self.rose + self.rest && !self.early {
                (self.rest, self.early) = ((self.rest * 2).min(REST_MOST), true);
            }
            (self.step, self.since, self.why, self.by) = (self.step + 1, now, what, longest);
            self.opened = 0;
            self.clear();
        } else if much > ONE {
            // Not good enough for more. A single stop is no reason to stay down, since it is none to go down either. Otherwise a phone that
            // often stands still for a moment would never get its picture back.
            self.since = self.since.max(now.saturating_sub(self.rest() / 2));
        } else if self.step > 0 && now > self.since + self.rest() {
            let none = (self.lines() == 0, self.their_lines() == 0);
            (self.step, self.since, self.rose, self.early) = (self.step - 1, now, now, false);
            if none != (self.lines() == 0, self.their_lines() == 0) {
                self.opened = now;
            }
            (self.why, self.by) = ("it went well", 0);
            for l in [&mut self.voice, &mut self.ear, &mut self.out] {
                l.longest = 0;
            }
        }
        self.most = self.most.max(self.step);
        self.changes += u32::from(self.step != was);
        self.step != was
    }

    /// How long it stays at a step that is good enough, before it tries the next one.
    fn rest(&self) -> Time {
        if self.lines() == 0 {
            (self.rest / SOONER * (self.rest / REST)).min(REST_MOST)
        } else {
            self.rest
        }
    }

    fn clear(&mut self) {
        for l in [&mut self.voice, &mut self.ear, &mut self.out] {
            (l.much, l.longest) = (0, 0);
        }
    }

    /// 0 if all is well, and up to 5.
    pub fn step(&self) -> u8 {
        self.step as u8
    }

    /// The highest step so far, and how often it changed.
    pub fn story(&self) -> (u8, u32) {
        (self.most as u8, self.changes)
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

    pub fn their_each(&self) -> u8 {
        STEPS[self.step].3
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
        assert_eq!(all.last(), Some(&5), "{all:?}");
        assert!(all.windows(2).all(|w| w[0] <= w[1]), "{all:?}");
        // It gets better, and all comes back one after the other.
        let all = run(&mut s, 22, 80, 40 * MS, 0, true);
        // A small picture first, after a few seconds.
        assert!(
            all[1] == 5 && all[20] == 3 && all.last() == Some(&0) && all.windows(2).all(|w| w[0] >= w[1]),
            "{all:?}"
        );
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
    fn one_that_often_stands_still_for_a_moment() {
        // As long as here it is no reason to go down, so it may not keep the picture away either.
        let mut s = Strain::default();
        run(&mut s, 10, 12, 40 * MS, 400 * MS, true);
        assert_eq!(s.step(), 5);
        let mut all = vec![];
        for k in 0..60 {
            all.extend(run(&mut s, 22 + k * 3, 1, 40 * MS, 200 * MS, true));
            all.extend(run(&mut s, 23 + k * 3, 2, 40 * MS, 0, true));
        }
        assert!(all[20] < 4 && all.last() == Some(&0), "{all:?}");
    }

    #[test]
    fn a_long_rush_does_not_count_for_long() {
        let mut s = Strain::default();
        run(&mut s, 10, 200, 40 * MS, 600 * MS, true);
        assert_eq!(s.step(), 5);
        // The tries were two minutes apart by then, and no more than that is waited.
        let all = run(&mut s, 210, 200, 40 * MS, 0, true);
        assert!(all[130] < 5, "{all:?}");
    }

    #[test]
    fn without_pictures_nothing_gives_way() {
        let mut s = Strain::default();
        assert!(run(&mut s, 10, 20, 40 * MS, 500 * MS, false).iter().all(|n| *n == 0));
    }
}
