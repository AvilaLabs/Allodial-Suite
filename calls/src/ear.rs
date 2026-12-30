//! The voice as it comes in. Packets arrive unevenly, and the ear needs an even stream. So a few frames wait, as few as possible, and the
//! sound is stretched or pressed together by single periods of the voice when that has to change.
//!
//! Decoding happens outside. `want` gives the next frame for it, `decoded` takes the sound, and `play` gives 10 ms for the speaker.

use crate::{Time, MS, SECOND};
use std::collections::{BTreeMap, VecDeque};

/// Samples in a second, in one frame of the codec, and in one piece for the speaker.
pub const RATE: usize = 48_000;
pub const FRAME: usize = 960;
pub const TICK: usize = 480;
pub const FRAME_TIME: Time = 20 * MS;
/// A period of a voice is between these two.
const SHORTEST: usize = 120;
const LONGEST: usize = 720;
/// How long two sounds fade into each other, and how much is compared to find a period.
const FADE: usize = 240;
/// So much sound is decoded ahead of time.
const AHEAD: usize = 1440;
/// A phone that often stands still for a moment needs more, or there is a hole each time. It gets 10 ms with each hole, up to this, and gives them
/// back one by one after some time without any.
const MORE: usize = 5 * TICK;
const CALM: Time = 20 * SECOND;
/// After this much that was made up there is silence.
const GONE: usize = 2880;

/// How late frames come, in steps of 5 ms. What is long ago counts less.
#[derive(Clone)]
struct Lateness {
    steps: [f64; 120],
    /// What a new one counts.
    new: f64,
}

impl Lateness {
    fn add(&mut self, late: Time) {
        // That was a break, and waiting as long as that would only make the talk slow from then on.
        if late > 250 * MS {
            return;
        }
        self.steps.iter_mut().for_each(|s| *s *= 1.0 - self.new);
        self.steps[((late / (5 * MS)) as usize).min(119)] += self.new;
    }

    /// All count as earlier by so much.
    fn shift(&mut self, by: Time) {
        let by = ((by / (5 * MS)) as usize).min(119);
        let early: f64 = self.steps[..by].iter().sum();
        self.steps.rotate_left(by);
        self.steps[120 - by..].fill(0.0);
        self.steps[0] += early;
    }

    /// How long it is best to wait. Each percent of the voice that comes too late is as bad as 15 ms more for all of it.
    fn best(&self) -> Time {
        let all: f64 = self.steps.iter().sum::<f64>().max(1e-9);
        let (mut left, mut best) = (all, (f64::MAX, 0));
        for (i, s) in self.steps.iter().enumerate() {
            left -= s;
            let wait = (i as Time + 1) * 5 * MS;
            let cost = wait as f64 / 1000.0 + 15.0 * 100.0 * left / all;
            if cost < best.0 {
                best = (cost, wait);
            }
        }
        best.1
    }
}

/// A sound that goes on by repeating its last period.
struct Echo {
    period: Vec<i16>,
    at: usize,
    all: usize,
}

impl Echo {
    fn next(&mut self) -> i16 {
        let v = f32::from(self.period[self.at % self.period.len()]);
        let loud = 1.0 - self.all as f32 / GONE as f32;
        self.at += 1;
        self.all += 1;
        (v * loud.max(0.0)) as i16
    }
}

pub struct Ear {
    frames: BTreeMap<u32, Vec<u8>>,
    /// The frame that is decoded next.
    next: Option<u32>,
    started: bool,
    sound: VecDeque<i16>,
    /// Frames that were given out and haven't come back.
    owed: usize,
    past: VecDeque<i16>,
    echo: Option<Echo>,
    /// When the fastest frames came, counted from the time of the voice.
    fastest: VecDeque<(Time, i64)>,
    /// The same for the last second, all of them.
    recent: VecDeque<i64>,
    late: Lateness,
    /// The same for the last second only.
    lately: Lateness,
    /// How much longer the voice waits so that the picture can keep up.
    pub hold: Time,
    /// How much sound is decoded ahead of time. More than usual is for programs that can't come for it often.
    pub ahead: usize,
    rest: u8,
    /// When somebody last asked for sound.
    asked: Time,
    pub heard: u64,
    /// Pieces of 10 ms that were played, that were made up because a frame was lost or late, and that were made shorter or longer.
    pub played: u64,
    pub made: u64,
    /// Those that were made up although the voice was here, since this phone didn't get to it in time.
    pub ours: u64,
    /// So much more is decoded ahead of time for that, and since when it has been enough.
    more: usize,
    calm: Time,
    pub bent: u64,
    /// So many samples were taken out again to catch up, before anybody heard them.
    cut: u64,
}

impl Default for Ear {
    fn default() -> Ear {
        Ear {
            frames: BTreeMap::new(),
            next: None,
            started: false,
            sound: VecDeque::new(),
            owed: 0,
            past: VecDeque::from(vec![0; 2 * FRAME]),
            echo: None,
            fastest: VecDeque::new(),
            recent: VecDeque::new(),
            late: Lateness { steps: [0.0; 120], new: 0.006 },
            lately: Lateness { steps: [0.0; 120], new: 0.02 },
            hold: 0,
            ahead: AHEAD,
            rest: 0,
            asked: 0,
            heard: 0,
            played: 0,
            made: 0,
            ours: 0,
            more: 0,
            calm: 0,
            bent: 0,
            cut: 0,
        }
    }
}

impl Ear {
    /// The frames of one packet, the newest first.
    pub fn heard(&mut self, no: u32, frames: Vec<Vec<u8>>, now: Time) {
        let newest = self.frames.last_key_value().map(|l| *l.0).or(self.next).unwrap_or(no);
        // Only a program that makes no sense jumps like this. It begins anew.
        if no.abs_diff(newest) > 3000 {
            (self.next, self.started) = (None, false);
            self.frames.clear();
            self.fastest.clear();
            self.recent.clear();
        }
        let first = no.saturating_sub(frames.len() as u32 - 1);
        self.next.get_or_insert(first);
        for (i, f) in frames.into_iter().enumerate() {
            let Some(id) = no.checked_sub(i as u32) else { break };
            if f.is_empty() || self.frames.contains_key(&id) || (self.started && self.next.is_some_and(|n| id < n)) {
                continue;
            }
            if !self.started {
                self.next = self.next.map(|n| n.min(id));
            }
            self.heard += 1;
            let at = now as i64 - i64::from(id) * FRAME_TIME as i64;
            while self.fastest.back().is_some_and(|b| b.1 >= at) {
                self.fastest.pop_back();
            }
            self.fastest.push_back((now, at));
            while self.fastest.front().is_some_and(|f| f.0 + 10 * SECOND < now) {
                self.fastest.pop_front();
            }
            // If none was fast for a second, that is how it is now: the way has become longer, or the other phone has lost some sound.
            // To wait for the old times would only mean that every frame is late.
            self.recent.push_back(at);
            if self.recent.len() > 50 {
                self.recent.pop_front();
                let best = self.recent.iter().copied().min().unwrap_or(at);
                if best > self.fastest[0].1 + 100 * MS as i64 {
                    let by = (best - self.fastest[0].1) as Time;
                    self.late.shift(by);
                    self.lately.shift(by);
                    self.fastest = VecDeque::from([(now, best)]);
                }
            }
            let late = (at - self.fastest[0].1) as Time;
            self.late.add(late);
            self.lately.add(late);
            self.frames.insert(id, f);
        }
        while self.frames.len() > 150 {
            self.frames.pop_first();
        }
    }

    /// Up to where the voice was handed to the speaker, in microseconds from its beginning.
    pub fn position(&self) -> Option<i64> {
        let next = self.next.filter(|_| self.started)?;
        let queued = (self.sound.len() + self.owed * FRAME) as i64;
        Some((i64::from(next) * FRAME as i64 - queued) * SECOND as i64 / RATE as i64)
    }

    /// How long after the fastest frames we play now.
    fn delay(&self, now: Time) -> i64 {
        let from = self.fastest.front().map_or(0, |f| f.1);
        now as i64 - from - self.position().unwrap_or(0)
    }

    /// How much more than usual is decoded ahead of time.
    pub fn spare(&self) -> Time {
        (self.ahead.saturating_sub(AHEAD) * 1000 / 48) as Time
    }

    /// How long frames should wait.
    pub fn aim(&self) -> Time {
        // When it has become calm there is no need to wait for long as before.
        self.late.best().min(self.lately.best() + 50 * MS)
            + 10 * MS
            + self.hold
            + self.spare()
            + (self.more * 1000 / 48) as Time
    }

    /// The next frame to decode, if one is needed now.
    pub fn want(&mut self, now: Time) -> Option<Vec<u8>> {
        // Nobody listened for a while, as when the call was on hold. It goes on with what is said now.
        if now > std::mem::replace(&mut self.asked, now) + SECOND && self.started {
            (self.next, self.started, self.owed, self.echo) = (None, false, 0, None);
            self.frames.clear();
            self.sound.clear();
        }
        let next = self.next?;
        if !self.started {
            let first = i64::from(next) * FRAME_TIME as i64 + self.fastest.front()?.1;
            if (now as i64) < first + self.aim() as i64 {
                return None;
            }
            self.started = true;
        }
        if self.sound.len() + self.owed * FRAME >= self.ahead.max(AHEAD) + self.more {
            return None;
        }
        if let Some(f) = self.frames.remove(&next) {
            (self.next, self.owed) = (Some(next + 1), self.owed + 1);
            return Some(f);
        }
        // It isn't here. It may still come as long as there is sound left. After that something has to take its place, but only if
        // the voice goes on behind it. Otherwise all are late, and time stands still for them.
        if !self.frames.is_empty() && self.owed == 0 && self.sound.len() < TICK {
            self.next = Some(next + 1);
            self.make(FRAME);
            self.made += 2;
        }
        None
    }

    /// The sound of a frame. None if it couldn't be decoded.
    pub fn decoded(&mut self, sound: Option<&[i16]>) {
        self.owed = self.owed.saturating_sub(1);
        let Some(sound) = sound.filter(|s| !s.is_empty()) else { return self.make(FRAME) };
        let mut sound = sound.to_vec();
        if let Some(mut e) = self.echo.take() {
            let n = FADE.min(sound.len());
            for (i, s) in sound[..n].iter_mut().enumerate() {
                let part = i as f32 / n as f32;
                *s = (f32::from(*s) * part + f32::from(e.next()) * (1.0 - part)) as i16;
            }
        }
        self.sound.extend(sound);
    }

    fn make(&mut self, n: usize) {
        if self.echo.is_none() {
            let all: Vec<i16> = self.past.iter().chain(&self.sound).copied().collect();
            let end = &all[all.len() - 2 * FRAME..];
            let back: Vec<i16> = end.iter().rev().copied().collect();
            let p = period(&back).0;
            self.echo = Some(Echo { period: end[end.len() - p..].to_vec(), at: 0, all: 0 });
        }
        let e = self.echo.as_mut().expect("just made");
        for _ in 0..n {
            self.sound.push_back(e.next());
        }
    }

    /// All pieces of 10 ms that there were, also those that were taken out again to catch up. What was made up is a part of these. After a long hole
    /// it can be more than what was played.
    pub fn all(&self) -> u64 {
        self.played + self.cut.div_ceil(TICK as u64)
    }

    /// Whether sound for the next 10 ms is here. If not, it may still be with the decoder.
    pub fn is_ready(&self) -> bool {
        self.sound.len() >= TICK || self.owed == 0
    }

    /// 10 ms for the speaker.
    pub fn play(&mut self, now: Time) -> [i16; TICK] {
        if !self.started {
            return [0; TICK];
        }
        self.rest = self.rest.saturating_sub(1);
        let (delay, aim) = (self.delay(now), self.aim() as i64);
        let far = delay > aim + 120 * MS as i64;
        if self.sound.len() >= AHEAD - TICK && (self.rest == 0 || far) {
            // If nothing waits behind it, all frames are late, and to hurry would only make a hole.
            let more = !self.frames.is_empty() || self.sound.len() >= AHEAD;
            if delay > aim + 10 * MS as i64 && more {
                self.bend(true, far);
            } else if delay < aim - 10 * MS as i64 {
                self.bend(false, false);
            }
        }
        if self.sound.len() < TICK {
            // Everything is late.
            if self.owed > 0 || !self.frames.is_empty() {
                self.ours += 1;
                (self.more, self.calm) = ((self.more + TICK).min(MORE), now);
            }
            self.make(TICK);
            self.made += 1;
        }
        if self.more > 0 && now > self.calm + CALM {
            (self.more, self.calm) = (self.more - TICK, now);
        }
        self.played += 1;
        let out: [i16; TICK] = std::array::from_fn(|_| self.sound.pop_front().unwrap_or(0));
        self.past.extend(out);
        self.past.drain(..TICK);
        out
    }

    /// Takes one period out, or puts one in.
    fn bend(&mut self, shorter: bool, must: bool) {
        self.sound.make_contiguous();
        let s = self.sound.as_slices().0;
        let (p, like) = period(s);
        if like < 0.6 && !must {
            return;
        }
        let fade = |a: &[i16], b: &[i16]| -> Vec<i16> {
            let one = |i: usize| {
                let part = i as f32 / FADE as f32;
                (f32::from(a[i]) * (1.0 - part) + f32::from(b[i]) * part) as i16
            };
            (0..FADE).map(one).collect()
        };
        let new: Vec<i16> = if shorter {
            [&fade(&s[..FADE], &s[p..p + FADE])[..], &s[p + FADE..]].concat()
        } else {
            [&s[..p], &fade(&s[p..p + FADE], &s[..FADE])[..], &s[FADE..]].concat()
        };
        self.cut += self.sound.len().saturating_sub(new.len()) as u64;
        self.sound = new.into();
        self.bent += 1;
        self.rest = if must { 0 } else { 3 };
    }
}

/// After how many samples a sound is most like itself, and how much, from 0 to 1. Silence is like itself at any distance.
fn period(s: &[i16]) -> (usize, f32) {
    let v = |i: usize| f32::from(s[i]);
    let like = |p: usize, step: usize| {
        let (mut ab, mut aa, mut bb) = (0.0f32, 0.0f32, 0.0f32);
        for i in (0..FADE).step_by(step) {
            let (a, b) = (v(i), v(i + p));
            ab += a * b;
            aa += a * a;
            bb += b * b;
        }
        if aa + bb < 2000.0 * (FADE / step) as f32 {
            return 1.0;
        }
        ab / (aa * bb).sqrt().max(1.0)
    };
    let longest = LONGEST.min(s.len().saturating_sub(FADE)).max(SHORTEST);
    if s.len() < SHORTEST + FADE {
        return (SHORTEST.min(s.len().max(1)), 0.0);
    }
    let best = |a: (usize, f32), b: (usize, f32)| if b.1 > a.1 + 0.001 { b } else { a };
    let rough = (SHORTEST..=longest).rev().step_by(4).map(|p| (p, like(p, 4))).fold((longest, f32::MIN), best);
    let near = rough.0.saturating_sub(4).max(SHORTEST)..=(rough.0 + 4).min(longest);
    near.map(|p| (p, like(p, 1))).fold((rough.0, like(rough.0, 1)), best)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Something like a voice: a tone with overtones that moves a little.
    fn voice(n: usize) -> Vec<i16> {
        let mut phase = 0.0f64;
        (0..n)
            .map(|i| {
                phase += (140.0 + 20.0 * (i as f64 / 9000.0).sin()) / RATE as f64;
                let p = phase * std::f64::consts::TAU;
                (6000.0 * (p.sin() + 0.5 * (2.0 * p).sin() + 0.3 * (3.0 * p).sin())) as i16
            })
            .collect()
    }

    struct Run {
        out: Vec<i16>,
        ear: Ear,
        delays: Vec<i64>,
    }

    /// Plays frames that arrive after `late(frame)`, or never. `fast` is how much faster the other clock runs.
    fn run(frames: usize, fast: f64, late: impl Fn(usize) -> Option<Time>) -> Run {
        let sound = voice(frames * FRAME);
        let mut come: Vec<(Time, u32)> = (0..frames)
            .filter_map(|f| Some(((f as f64 * 20_000.0 / fast) as Time + 1_000_000 + late(f)?, f as u32)))
            .collect();
        come.sort_unstable();
        let (mut ear, mut out, mut k, mut delays) = (Ear::default(), vec![], 0, vec![]);
        for tick in 0..frames as Time * 2 {
            let now = 1_000_000 + tick * 10 * MS;
            while k < come.len() && come[k].0 <= now {
                ear.heard(come[k].1, vec![come[k].1.to_be_bytes().to_vec()], come[k].0);
                k += 1;
            }
            while let Some(f) = ear.want(now) {
                let f = u32::from_be_bytes(f.try_into().unwrap()) as usize;
                ear.decoded(Some(&sound[f * FRAME..(f + 1) * FRAME]));
            }
            if let Some(p) = ear.position() {
                delays.push(now as i64 - 1_000_000 - p);
            }
            out.extend(ear.play(now));
        }
        Run { out, ear, delays }
    }

    /// The largest step from one sample to the next. The voice itself doesn't get beyond some hundreds.
    fn click(s: &[i16]) -> i32 {
        s.windows(2).map(|w| (i32::from(w[1]) - i32::from(w[0])).abs()).max().unwrap_or(0)
    }

    #[test]
    fn lost_time_at_the_other_end_is_not_waited_for() {
        // The other phone loses 400 ms of sound three times, and what follows has the next numbers.
        let r = run(2000, 1.0, |f| Some(30 * MS + (f / 500) as Time * 400 * MS));
        // The holes themselves have to be filled, and not much more.
        assert!(r.ear.made <= 3 * 40 + 40, "{}", r.ear.made);
        assert!(*r.delays.last().unwrap() < 1_300_000, "{:?}", r.delays.last());
    }

    #[test]
    fn an_even_network_costs_almost_nothing() {
        let r = run(1000, 1.0, |_| Some(30 * MS));
        assert_eq!(r.ear.made, 0);
        // 30 ms on the way, and the rest is ours.
        assert!(*r.delays.last().unwrap() < 55_000, "{:?}", r.delays.last());
        assert!(click(&r.out[RATE..]) < 900, "{}", click(&r.out[RATE..]));
    }

    #[test]
    fn it_waits_longer_when_frames_are_late_and_shorter_again() {
        let r = run(3000, 1.0, |f| Some(if (500..1200).contains(&f) { (f as Time * 7919) % 90 * MS } else { 5 * MS }));
        let at = |f: usize| r.delays[f * 2] / 1000;
        assert!(at(400) < 40, "{}", at(400));
        assert!((80..140).contains(&at(1100)), "{}", at(1100));
        assert!(at(2990) < 45, "{}", at(2990));
        assert!((r.ear.made as f64) < r.ear.played as f64 * 0.02, "{} of {}", r.ear.made, r.ear.played);
        assert!(click(&r.out) < 2500, "{}", click(&r.out));
    }

    #[test]
    fn clocks_may_run_apart() {
        for fast in [0.9998, 1.0002] {
            let r = run(30_000, fast, |_| Some(20 * MS));
            assert!(r.ear.made < 30, "{}", r.ear.made);
            let k = 59_000;
            let late = r.delays[k] + (k as f64 * 10_000.0 * (fast - 1.0)) as i64;
            assert!((20_000..60_000).contains(&late), "{late}");
        }
    }

    #[test]
    fn lost_frames_are_made_up_and_fade() {
        let r = run(1000, 1.0, |f| (f % 25 != 7 && !(500..520).contains(&f)).then_some(10 * MS));
        assert!(click(&r.out[RATE..]) < 3000, "{}", click(&r.out[RATE..]));
        // In the long gap it gets silent, and it goes on afterwards.
        let quiet = r.out[(510 * FRAME + RATE / 20)..(514 * FRAME)].iter().all(|s| s.abs() < 200);
        assert!(quiet);
        let loud = r.out[600 * FRAME..601 * FRAME].iter().map(|s| s.unsigned_abs()).max().unwrap();
        assert!(loud > 3000);
    }

    #[test]
    fn a_long_break_is_caught_up() {
        // For a second nothing comes, and then all at once.
        let r = run(2000, 1.0, |f| Some(if (500..550).contains(&f) { (550 - f) as Time * 20 * MS } else { 5 * MS }));
        let after = r.delays[2 * 640] / 1000;
        assert!(after < 400, "{after}");
        assert!(*r.delays.last().unwrap() / 1000 < 60, "{:?}", r.delays.last());
    }

    #[test]
    fn what_was_made_up_is_a_part_of_all() {
        // The other phone stands still for two seconds, and of what it recorded nearly all is lost. The rest comes at once.
        let of = |frames| {
            let come = |f: usize| {
                (f < 500 || f >= 600 || f % 10 == 0).then_some(if (500..600).contains(&f) {
                    (600 - f) as Time * 20 * MS
                } else {
                    5 * MS
                })
            };
            let r = run(frames, 1.0, come);
            (r.ear.made, r.ear.played, r.ear.all())
        };
        let (a, b) = (of(600), of(640));
        let (made, played, all) = (b.0 - a.0, b.1 - a.1, b.2 - a.2);
        println!("{made} made up, {played} played, {all} in all");
        assert!(made > played && made <= all, "{made} {played} {all}");
    }

    #[test]
    fn rubbish_does_no_harm() {
        let mut ear = Ear::default();
        let mut x = 9u64;
        for t in 0..20_000u64 {
            x = x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            let no = if x >> 60 == 0 { (x >> 20) as u32 & 0xff_ffff } else { (x >> 40) as u32 % 500 };
            ear.heard(no, vec![vec![1; (x >> 50) as usize % 3]; (x >> 33) as usize % 8 + 1], t * 5 * MS);
            if ear.want(t * 5 * MS).is_some() {
                ear.decoded((x >> 55 & 1 == 0).then_some(&[5i16; 7][..]));
            }
            ear.play(t * 5 * MS);
            assert!(ear.frames.len() <= 150 && ear.sound.len() < 10 * FRAME);
        }
    }
}
