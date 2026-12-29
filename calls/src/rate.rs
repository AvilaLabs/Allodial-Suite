//! How fast to send. The receiver reports when each packet came. What a packet took longer than the fastest of the last seconds, it
//! spent in a queue, and queues are what makes a call slow.

use crate::{Time, MS, SECOND};
use std::collections::VecDeque;

/// A packet that arrived.
#[derive(Clone, Copy, Debug)]
pub struct Came {
    pub sent: Time,
    /// By the other side's clock, which began at another moment.
    pub at: i64,
    /// With what is around it, in bytes.
    pub size: usize,
    /// The group that it was sent in to measure the network, or 0.
    pub group: u32,
}

/// Something that decides about the rate. The tests put another one in the place of ours to compare them.
pub trait Control: Send {
    /// After each report. `round` is the time to the other side and back.
    fn heard(&mut self, now: Time, round: Time, came: &[Came], lost: usize);
    /// Bits per second, with everything around the packets.
    fn rate(&self) -> f64;
    /// How many bytes may be on the way.
    fn window(&self, round: Time) -> usize;
    /// A group of packets that shall be sent quickly to measure how much there is room for: its number, the rate, and
    /// how many packets.
    fn group(&mut self, _now: Time) -> Option<(u32, f64, usize)> {
        None
    }
    /// The way there is another one now. `known` is what it could take not long ago.
    fn moved(&mut self, _now: Time, _known: Option<f64>) {}
    /// The most that may be used.
    fn limit(&mut self, _most: f64) {}
    /// Time spent in the queue, for the page with numbers.
    fn queue(&self) -> Time {
        0
    }
}

/// The smallest of the last while.
#[derive(Default)]
struct Least(VecDeque<(i64, i64)>);

impl Least {
    fn add(&mut self, at: i64, v: i64, keep: Time) -> i64 {
        while self.0.back().is_some_and(|b| b.1 >= v) {
            self.0.pop_back();
        }
        self.0.push_back((at, v));
        while self.0.front().is_some_and(|f| f.0 < at - keep as i64) {
            self.0.pop_front();
        }
        self.0.front().expect("just added").1
    }
}

/// A queue that is always at least this long is one.
const STANDING: i64 = 15 * MS as i64;
/// After a queue the rate goes to this part of what arrived.
const DOWN: f64 = 0.85;
/// How long the fastest packet is remembered.
const MEMORY: Time = 12 * SECOND;

struct Group {
    id: u32,
    rate: f64,
    count: usize,
    since: Time,
    came: Vec<Came>,
}

pub struct Rate {
    rate: f64,
    least: f64,
    most: f64,
    fastest: Least,
    /// What arrived within the last second.
    recent: VecDeque<Came>,
    waits: VecDeque<(i64, i64)>,
    queue: i64,
    /// The rate at which a queue began the last time.
    full: Option<f64>,
    draining: bool,
    /// How long the queue was when we last did something about it.
    before: i64,
    changed: Time,
    last: Time,
    /// The rate before a queue began, since when we send much less than that, and how long the queue was then.
    against: Option<(f64, Option<(Time, i64)>)>,
    /// The queue that is accepted next to somebody who fills it anyway, since when, and what we had before.
    bear: Option<(i64, Time, f64)>,
    losses: VecDeque<(Time, usize, usize)>,
    /// Loss that doesn't come from us, and a test of whether it does: since when, and how much there was.
    noise: f64,
    trial: Option<(Time, f64)>,
    group: Option<Group>,
    groups: u32,
    next_group: Time,
    /// How long until then. It grows as long as there isn't more to be found.
    rest: Time,
    /// What the next group tries, while the network isn't known yet.
    climb: Option<f64>,
}

impl Rate {
    pub fn new(least: f64, most: f64) -> Rate {
        Rate {
            rate: 600_000f64.min(most),
            least,
            most,
            fastest: Least::default(),
            recent: VecDeque::new(),
            waits: VecDeque::new(),
            queue: 0,
            full: None,
            draining: false,
            before: 0,
            changed: 0,
            last: 0,
            against: None,
            bear: None,
            losses: VecDeque::new(),
            noise: 0.0,
            trial: None,
            group: None,
            groups: 0,
            next_group: 0,
            rest: 4 * SECOND,
            climb: Some(1_200_000.0),
        }
    }

    /// Bits per second that came through within the last moment, and whether they were sent faster than that.
    fn arrived(&self, moment: Time) -> (f64, bool) {
        let Some(end) = self.recent.iter().map(|c| c.at).max() else { return (0.0, false) };
        let from = end - moment as i64;
        let of = self.recent.iter().filter(|c| c.at > from);
        let start = (0, end, Time::MAX, 0);
        let (bytes, first, a, b) =
            of.fold(start, |(b, f, x, y), c| (b + c.size, f.min(c.at), x.min(c.sent), y.max(c.sent)));
        let least = moment as i64 / 2;
        let (came, sent) = ((end - first).max(least), (b.saturating_sub(a) as i64).max(least));
        (bytes as f64 * 8e6 / came as f64, came as f64 > sent as f64 * 1.1)
    }

    /// Lost packets, and which part of all that is.
    fn loss(&self) -> Option<(usize, f64)> {
        let (lost, all) = self.losses.iter().fold((0, 0), |(l, a), x| (l + x.1, a + x.2));
        (all >= 60).then(|| (lost, lost as f64 / all as f64))
    }

    fn measure(&mut self, now: Time, round: Time) {
        let Some(g) = &self.group else { return };
        if g.came.len() < g.count && now < g.since + round + 250 * MS {
            return;
        }
        let g = self.group.take().expect("just seen");
        self.rest = (self.rest * 3 / 2).min(30 * SECOND);
        self.next_group = now + self.rest;
        if g.came.len() < 4 || g.came.len() * 10 < g.count * 6 {
            self.climb = None;
            return;
        }
        let span = |f: &dyn Fn(&Came) -> i64| {
            let (a, b) = g.came.iter().fold((i64::MAX, i64::MIN), |(a, b), c| (a.min(f(c)), b.max(f(c))));
            (b - a).max(1) as f64
        };
        // The first packet only starts the clock.
        let bits = (g.came.iter().map(|c| c.size).sum::<usize>() - g.came[0].size) as f64 * 8e6;
        let (sent, came) = (bits / span(&|c| c.sent as i64), bits / span(&|c| c.at));
        let through = came > sent * 0.85;
        if !through {
            self.full = Some(came);
            self.rate = self.rate.min((came * DOWN).max(self.least));
        }
        let found = came.min(sent) * if through { 0.9 } else { 0.75 };
        if found > self.rate && self.queue < self.calm() {
            self.rate = found.min(self.most);
            self.rest = 4 * SECOND;
            self.changed = now;
        }
        self.climb = (through && self.climb.is_some() && g.rate < self.most).then_some(g.rate * 2.2);
        if self.climb.is_some() {
            self.next_group = now;
        }
    }

    /// A queue of this length is one. At a low rate a single packet already takes long.
    fn calm(&self) -> i64 {
        STANDING + (1228.0 * 8e6 / self.rate) as i64
    }

    fn against_us(&mut self, now: Time) {
        let queue = self.queue;
        let (before, low) = self.against.get_or_insert((self.rate, None));
        if self.bear.is_some() || self.rate > *before * 0.75 {
            return;
        }
        let low = low.get_or_insert((now, queue));
        // How long the queue is becomes known late, so what counts is how long it was at its worst.
        low.1 = low.1.max(queue);
        let (since, then) = *low;
        if now < since + 1200 * MS {
            return;
        }
        if queue * 10 < then * 6 {
            *low = (now, queue);
            return;
        }
        // Sending much less hasn't helped, so somebody else fills it. Whoever only gives way ends up with nothing.
        let before = *before;
        self.bear = Some(((queue * 3 / 2).clamp(150 * MS as i64, 400 * MS as i64), now, before));
        self.rate = self.rate.max(before * 0.5);
        self.changed = now + SECOND;
        self.draining = false;
    }
}

impl Control for Rate {
    fn heard(&mut self, now: Time, round: Time, came: &[Came], lost: usize) {
        let passed = (now - self.last).min(SECOND) as f64 / 1e6;
        self.last = now;
        self.losses.push_back((now, lost, came.len() + lost));
        while self.losses.front().is_some_and(|l| l.0 + 2 * SECOND < now) {
            self.losses.pop_front();
        }
        for c in came {
            let took = c.at - c.sent as i64;
            let least = self.fastest.add(c.at, took, if self.against.is_some() { 5 * MEMORY } else { MEMORY });
            self.waits.push_back((c.at, took - least));
            self.recent.push_back(*c);
            if let Some(g) = self.group.as_mut().filter(|g| g.id == c.group) {
                g.came.push(*c);
            }
        }
        let Some(newest) = self.recent.iter().map(|c| c.at).max() else { return };
        self.recent.retain(|c| c.at > newest - SECOND as i64);
        let while_ = (round.clamp(100 * MS, 250 * MS)) as i64;
        self.waits.retain(|w| w.0 > newest - while_);
        let full_window = self.waits.front().is_some_and(|w| w.0 < newest - while_ / 2);
        self.queue = self.waits.iter().map(|w| w.1).min().unwrap_or(0);
        self.measure(now, round);

        let bear = self.bear.map_or(self.calm(), |b| b.0);
        // The last packets show it first when the network has become much slower.
        let last = self.waits.iter().filter(|w| w.0 > newest - 40 * MS as i64).map(|w| w.1).min().unwrap_or(0);
        let sudden = last > bear + 70 * MS as i64;
        let queue = if sudden { last } else { self.queue };
        let (arrived, jam) = self.arrived(if sudden { 150 * MS } else { 300 * MS });
        // If all came as fast as it was sent, the network may be able to do more than that.
        let known = if jam { arrived } else { arrived.max(self.rate) };
        let pause = round + 100 * MS;
        if self.against.is_some() {
            self.against_us(now);
        }
        // Next to somebody else more goes through if we send more. If it doesn't, the line has become slower and all of the queue is ours. Sending
        // on like that would drown the voice.
        let tried = self.bear.map(|b| b.1 + round + 300 * MS).filter(|t| (*t..*t + 1200 * MS).contains(&now));
        if tried.is_some() && arrived < self.rate * 0.5 {
            (self.bear, self.against, self.climb, self.full) = (None, None, None, Some(arrived));
            self.rate = (arrived * DOWN).max(self.least);
            (self.draining, self.changed, self.before) = (true, now, last);
            return;
        }
        if queue > bear && (full_window || sudden) {
            let over = (queue - bear / 2).max(0) as f64 / 500_000.0;
            let part = if self.bear.is_some() { DOWN } else { (1.0 - over).clamp(0.4, DOWN) };
            let falls = self.draining && last * 10 < self.before * 8;
            let much_less = sudden && jam && known * part < self.rate * 0.75 && now >= self.changed + 40 * MS;
            if (now >= self.changed + pause && !falls) || much_less {
                self.against_us(now);
                self.full = Some(known);
                let low = self.bear.map_or(self.least, |b| (b.2 * 0.3).min(1_000_000.0));
                self.rate = (known * part).min(self.rate).max(low);
                (self.draining, self.changed, self.before) = (true, now, last);
                (self.climb, self.rest) = (None, 4 * SECOND);
                self.next_group = self.next_group.min(now + self.rest);
            } else if falls {
                self.before = last;
                self.changed = now;
            }
            return;
        }
        if self.draining && self.queue < bear / 2 {
            self.draining = false;
            self.rate = self.rate.max(self.full.unwrap_or(0.0) * DOWN).min(self.most);
        }
        if self.queue < self.calm() / 2 {
            self.against = None;
        }
        if let Some((_, since, before)) = self.bear {
            if self.queue < self.calm() / 2 {
                self.bear = None;
            } else if now > since + 15 * SECOND {
                // Perhaps it is only our own by now. Sending half as much for a moment shows that.
                self.bear = Some((bear, now, before));
                (self.rate, self.changed) = (known * 0.5, now + SECOND);
            }
        }
        if let Some((lost, p)) = self.loss() {
            let much = p > self.noise * 1.5 + 0.04 && lost > 6;
            match self.trial {
                Some((since, _)) if now < since + 1200 * MS + round => {}
                Some((_, then)) => {
                    // If as much is lost after sending less, it isn't because of us.
                    self.noise = if p > then * 0.7 { p } else { self.noise };
                    self.trial = None;
                }
                None if much => {
                    self.trial = Some((now, p));
                    self.full = Some(known);
                    self.rate = (known * 0.9).min(self.rate).max(self.least);
                    (self.changed, self.climb) = (now, None);
                }
                None => self.noise = self.noise.min(p + 0.02).max(self.noise - 0.01 * passed),
            }
        }
        if self.trial.is_some() || self.draining || now < self.changed + pause {
            return;
        }
        // What isn't used isn't known to work.
        if arrived < self.rate * 0.65 {
            return;
        }
        let near = self.full.filter(|f| self.rate > f * 0.8);
        if near.is_some_and(|f| self.rate > f * 1.08) {
            // There is more than before, so it is worth a look how much.
            (self.full, self.next_group) = (None, now);
        }
        self.rate += passed
            * match near {
                Some(_) => (1200.0 * 8.0 * 1e6 / pause as f64).max(self.rate * 0.07),
                None => self.rate * (0.1 * 1e6 / pause as f64).min(0.4),
            };
        self.rate = self.rate.min(self.most);
    }

    fn rate(&self) -> f64 {
        self.rate
    }

    fn window(&self, round: Time) -> usize {
        // So much is on the way anyway, and a little more for uneven networks. When a network suddenly gets slow, this stops us
        // before any report does.
        let time = (round + 75 * MS + self.bear.map_or(STANDING, |b| b.0) as Time) as f64 / 1e6;
        (self.rate / 8.0 * time) as usize + 3000
    }

    fn group(&mut self, now: Time) -> Option<(u32, f64, usize)> {
        if self.group.is_some() || now < self.next_group || self.draining || self.rate >= self.most * 0.95 {
            return None;
        }
        // Close to where a queue began it isn't, for a while.
        let rate = match self.climb {
            Some(r) => r.max(self.rate * 1.5),
            // Only if there is reason to believe that there is more.
            None if self.rate > 250_000.0
                && self.queue < self.calm() / 2
                && self.trial.is_none()
                && now > self.changed + 3 * SECOND =>
            {
                self.rate * 2.0
            }
            None => return None,
        };
        let rate = rate.min(self.most * 1.3);
        let count = ((rate * 0.02 / 8.0 / 1200.0).ceil() as usize).clamp(6, 24);
        self.groups += 1;
        self.group = Some(Group { id: self.groups, rate, count, since: now, came: vec![] });
        Some((self.groups, rate, count))
    }

    fn moved(&mut self, now: Time, known: Option<f64>) {
        let (most, groups) = (self.most, self.groups);
        let rate = self.rate.min(known.map_or(1_000_000.0, |r| r * 0.7)).max(self.least);
        *self = Rate::new(self.least, most);
        (self.rate, self.groups, self.changed) = (rate, groups, now);
        self.climb = Some((rate * 1.5).max(1_200_000.0));
    }

    fn limit(&mut self, most: f64) {
        self.most = most;
        self.rate = self.rate.min(most);
    }

    fn queue(&self) -> Time {
        self.queue.max(0) as Time
    }
}
