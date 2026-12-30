//! Two phones, a host and the networks between them, all made up, in made up time. A minute of a call takes about a second.

// Each of the tests uses another part of it.
#![allow(dead_code)]

use std::collections::{BTreeMap, BinaryHeap, HashMap, VecDeque};
use std::net::SocketAddr;
use suite_calls::call::{Call, State, Way};
use suite_calls::ear::{FRAME, RATE, TICK};
use suite_calls::keys::{Once, Ring};
use suite_calls::note::{Can, Codec};
use suite_calls::rate::{Came, Control};
use suite_calls::relay::Relay;
use suite_calls::{Time, MS, SECOND};

pub struct Dice(u64);

impl Dice {
    pub fn new(seed: u64) -> Dice {
        Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1)
    }

    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    /// From 0 to 1.
    pub fn part(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }

    pub fn fill(&mut self, b: &mut [u8]) {
        b.iter_mut().for_each(|b| *b = (self.next() >> 56) as u8);
    }

    /// Around 0, mostly within 1.
    fn bell(&mut self) -> f64 {
        (0..12).map(|_| self.part()).sum::<f64>() - 6.0
    }
}

/// One direction of a network.
#[derive(Clone)]
pub struct Line {
    /// Bits per second from a time on.
    pub rate: Vec<(Time, f64)>,
    pub delay: Time,
    /// Packets take up to this much longer, mostly much less, and stay in order.
    pub uneven: Time,
    /// The part that is lost, and how many in a row on average.
    pub loss: f64,
    pub row: f64,
    /// How long the queue can get, at the present rate.
    pub queue: Time,
    /// Nothing passes from one time to the other.
    pub gap: Option<(Time, Time)>,
}

impl Line {
    pub fn new(rate: f64, delay: Time) -> Line {
        Line { rate: vec![(0, rate)], delay, uneven: 3 * MS, loss: 0.0, row: 1.0, queue: 300 * MS, gap: None }
    }
}

struct Pipe {
    line: Line,
    free: Time,
    last: Time,
    bad: bool,
    wander: f64,
    /// Until when somebody else's packets wait behind ours, if ours go first.
    behind: Time,
}

impl Pipe {
    fn new(line: Line) -> Pipe {
        Pipe { line, free: 0, last: 0, bad: false, wander: 0.0, behind: 0 }
    }

    fn rate(&self, now: Time) -> f64 {
        self.line.rate.iter().rev().find(|r| r.0 <= now).expect("there is one").1
    }

    /// The same for somebody else's, if ours go first.
    fn pass_behind(&mut self, now: Time, size: usize) -> Option<Time> {
        if self.behind > now + self.line.queue {
            return None;
        }
        self.behind = self.behind.max(now).max(self.free) + (size as f64 * 8e6 / self.rate(now)) as Time;
        Some(self.behind + self.line.delay)
    }

    /// When a packet arrives, if it does.
    fn pass(&mut self, now: Time, size: usize, d: &mut Dice) -> Option<Time> {
        let l = &self.line;
        if l.gap.is_some_and(|g| (g.0..g.1).contains(&now)) || self.free > now + l.queue {
            return None;
        }
        let rate = self.rate(now);
        let takes = (size as f64 * 8e6 / rate) as Time;
        self.free = self.free.max(now) + takes;
        if self.behind > now {
            self.behind += takes;
        }
        let l = &self.line;
        let change = if self.bad { 1.0 / l.row } else { l.loss / (l.row * (1.0 - l.loss)) };
        if d.part() < change {
            self.bad = !self.bad;
        }
        if self.bad && l.loss > 0.0 {
            return None;
        }
        self.wander = self.wander * 0.9 + d.part().powi(4) * 0.1 * 4.0;
        let late = (l.uneven as f64 * (self.wander + d.part().powi(6)).min(1.0)) as Time;
        self.last = self.last.max(self.free + l.delay + late);
        Some(self.last)
    }
}

/// Somebody else who loads a file over the same line, and takes all he can get.
struct Load {
    window: f64,
    flying: f64,
    slow: Option<f64>,
    back: VecDeque<(Time, bool)>,
    cut: Time,
}

/// An encoder as phones have it: it more or less keeps to the rate.
struct Encoder {
    debt: f64,
    credit: f64,
    count: u64,
    layers: bool,
}

pub struct Phone {
    pub call: Call,
    pub at: SocketAddr,
    voice: u32,
    encoder: Encoder,
    encoded: VecDeque<(Time, Time, Vec<u8>, bool, bool)>,
    next_picture: u32,
    shown: BinaryHeap<std::cmp::Reverse<(Time, u32, u32)>>,
    pub seen: Seen,
    pub begun: Time,
    /// Until when its processor has something to do, if it is a slow one, and the voice that wasn't fetched from the microphone yet.
    busy: Time,
    looks: Time,
    /// The step at which it was, and when a kind of pictures began again.
    was: u8,
    opened: Time,
    mic: VecDeque<Time>,
    /// When each frame of the voice was recorded, and when each picture was taken. A phone that stands still loses some of the voice, so the
    /// numbers alone don't tell the time.
    said: HashMap<u32, Time>,
    taken: HashMap<u32, Time>,
    ticks: u64,
    /// How many times 10 ms the speaker got nothing.
    pub holes: Vec<Time>,
}

/// What a person at this phone gets.
#[derive(Default)]
pub struct Seen {
    /// When it was, and how long the voice took from the mouth to the speaker.
    pub voice: Vec<(Time, Time)>,
    /// When a picture was shown, and how long it took from the camera.
    pub pictures: Vec<(Time, Time)>,
    /// How much later the picture is than the voice.
    pub apart: Vec<(Time, i64)>,
    pub made: Vec<(Time, u64, u64)>,
    pub bits: Vec<(Time, u64)>,
    pub lines: Vec<(Time, u16)>,
    pub queue: Vec<(Time, Time)>,
    pub rate: Vec<(Time, f64)>,
    /// How long the queue in the network really was.
    pub truth: Vec<(Time, Time)>,
}

/// So long do the microphone, the codec, and the speaker take on a phone, on top of what is simulated. It is counted.
pub const DEVICES: Time = 35 * MS;

fn tone(frame: u32) -> Vec<i16> {
    let from = frame as usize * FRAME;
    (from..from + FRAME)
        .map(|i| ((i % 320) as f64 / 320.0 * std::f64::consts::TAU).sin() * 5000.0)
        .map(|v| v as i16)
        .collect()
}

/// The queue in the picture is known by its bytes.
fn paint(number: u32, len: usize) -> Vec<u8> {
    let mut d = Dice::new(u64::from(number) + 5);
    let mut v = number.to_be_bytes().to_vec();
    let mut words = (0..len / 8 + 1).flat_map(|_| d.next().to_be_bytes());
    v.extend((&mut words).take(len.saturating_sub(4)));
    v
}

pub struct Plan {
    pub seed: u64,
    /// From the first phone to the host, from the second one, and back to both.
    pub up: [Line; 2],
    pub down: [Line; 2],
    /// Between the two, if there is a direct way.
    pub direct: Option<Line>,
    pub video: bool,
    pub layers: bool,
    pub thrifty: bool,
    /// Somebody else uses the first phone's line from then on.
    pub load: Option<(Time, Time)>,
    /// The line lets our packets go first, as Wi-Fi does with marked ones.
    pub first: bool,
    /// The first phone goes to another network.
    pub moves: Option<Time>,
    /// From one time to another the first phone needs so many milliseconds of its processor for a picture with 1080 lines, and that work goes
    /// before the voice.
    pub slow: Option<(Time, Time, f64)>,
    /// When the whole first phone stands still, and for how long.
    pub stops: Vec<(Time, Time)>,
    /// What it costs the first phone to begin with pictures again after there were none, as the camera, the encoder and the decoder have to be
    /// opened: when it stands still after that, and for how long.
    pub opens: Vec<(Time, Time)>,
    /// From when until when a phone takes only one picture in so many microseconds, though its processor is free.
    pub slow_eyes: Vec<(Time, Time, Time)>,
    /// A decoder that needs so many milliseconds for a picture with 1080 lines. A new size then begins with a whole picture, as on a phone.
    pub decoder: Option<f64>,
    /// The microphone of the first phone never gives anything.
    pub deaf: bool,
    /// What both phones can encode and decode.
    pub codecs: Vec<Codec>,
}

impl Plan {
    /// A good network everywhere: `rate` from the first phone, and half of the delay on each side.
    pub fn new(rate: f64, delay: Time) -> Plan {
        let wide = Line::new(50e6, delay / 2);
        Plan {
            seed: 1,
            up: [Line::new(rate, delay / 2), wide.clone()],
            down: [wide.clone(), wide],
            direct: None,
            video: true,
            layers: false,
            thrifty: false,
            load: None,
            first: false,
            moves: None,
            slow: None,
            stops: vec![],
            opens: vec![],
            slow_eyes: vec![],
            decoder: None,
            deaf: false,
            codecs: vec![Codec::Hevc],
        }
    }

    pub fn lossy(mut self, loss: f64, row: f64) -> Plan {
        // The same in both directions, since a report can get lost as well.
        for l in [&mut self.up[0], &mut self.down[0]] {
            (l.loss, l.row) = (loss, row);
        }
        self
    }
}

pub struct World {
    pub now: Time,
    pub phones: [Phone; 2],
    pub relay: Relay,
    pipes: HashMap<(usize, usize), Pipe>,
    air: BTreeMap<(Time, u64), (usize, SocketAddr, Vec<u8>)>,
    count: u64,
    dice: Dice,
    plan: Plan,
    load: Load,
    pub other: u64,
}

pub fn host() -> SocketAddr {
    "203.0.113.9:7640".parse().unwrap()
}

/// The phones have even numbers, and odd ones once they moved.
fn who(a: SocketAddr) -> usize {
    match a.port() {
        7640 => 2,
        p => (p as usize - 5000) / 10,
    }
}

impl World {
    pub fn new(plan: Plan) -> World {
        World::with(plan, |_| {})
    }

    pub fn with(plan: Plan, change: impl Fn(&mut Call)) -> World {
        let mut dice = Dice::new(plan.seed);
        let now = SECOND;
        let mut fill = |b: &mut [u8]| dice.fill(b);
        let once = [Once::new(&mut fill), Once::new(&mut fill)];
        let ring = Ring::new(&once[0], &mut fill);
        let mut relay = Relay::new(200e6);
        let can: Vec<Can> = plan.codecs.iter().map(|c| Can { codec: *c, encode: 1080, decode: 2160 }).collect();
        let mut side = 0;
        let phones = once.map(|o| {
            let mut call = Call::new(ring.clone(), o, plan.direct.is_some(), can.clone(), now);
            let t = relay.ticket(now, ring.room(), side == 1, 7640, &mut fill).unwrap();
            call.ticket(t, Way::At(host()));
            change(&mut call);
            call.rings();
            let at = SocketAddr::from(([198, 51, 100, side + 1], 5000 + u16::from(side) * 10));
            side += 1;
            Phone {
                call,
                at,
                voice: 0,
                encoder: Encoder { debt: 0.0, credit: 0.0, count: 0, layers: plan.layers },
                encoded: VecDeque::new(),
                next_picture: 0,
                shown: BinaryHeap::new(),
                seen: Seen::default(),
                begun: 0,
                busy: 0,
                was: 0,
                opened: 0,
                looks: 0,
                mic: VecDeque::new(),
                said: HashMap::new(),
                taken: HashMap::new(),
                ticks: 0,
                holes: vec![],
            }
        });
        let mut pipes = HashMap::new();
        for i in 0..2 {
            pipes.insert((i, 2), Pipe::new(plan.up[i].clone()));
            pipes.insert((2, i), Pipe::new(plan.down[i].clone()));
            if let Some(l) = &plan.direct {
                pipes.insert((i, 1 - i), Pipe::new(l.clone()));
            }
        }
        let load = Load { window: 10.0, flying: 0.0, slow: None, back: VecDeque::new(), cut: 0 };
        World { now, phones, relay, pipes, air: BTreeMap::new(), count: 0, dice, plan, load, other: 0 }
    }

    /// Lets it ring, answers, and goes on to that time after the beginning of the talk.
    pub fn talk(&mut self, until: Time) {
        let begun = self.phones[1].begun;
        if begun == 0 {
            while self.phones[0].call.state() != State::Rings {
                self.step();
                assert!(self.now < 20 * SECOND, "it never rang");
            }
            for p in &mut self.phones {
                p.call.show_picture(self.plan.video, 0);
                p.call.save_data(self.plan.thrifty);
            }
            self.run(1500 * MS);
            let now = self.now;
            self.phones[1].call.answer(now);
            self.phones[1].begun = now;
        }
        while self.now < self.phones[1].begun + until {
            self.step();
        }
    }

    pub fn run(&mut self, time: Time) {
        let end = self.now + time;
        while self.now < end {
            self.step();
        }
    }

    pub fn since(&self) -> Time {
        self.now.saturating_sub(self.phones[1].begun)
    }

    fn post(&mut self, from: SocketAddr, to: SocketAddr, b: Vec<u8>) {
        let Some(p) = self.pipes.get_mut(&(who(from), who(to))) else { return };
        if let Some(at) = p.pass(self.now, b.len() + 28, &mut self.dice) {
            self.count += 1;
            self.air.insert((at, self.count), (who(to), from, b));
        }
    }

    pub fn step(&mut self) {
        self.now += MS;
        let now = self.now;
        while let Some(e) = self.air.first_entry().filter(|e| e.key().0 <= now) {
            let (to, from, b) = e.remove();
            if to == 2 {
                if let Some((to, b)) = self.relay.came(now, from, &b).map(|(t, b)| (t, b.into_owned())) {
                    self.post(host(), to, b);
                }
            } else {
                self.phones[to].call.came(now, Way::At(from), &b);
            }
        }
        if self.plan.moves.is_some_and(|m| self.phones[1].begun > 0 && self.since() >= m) {
            self.plan.moves = None;
            // The old address stays valid for nobody.
            self.phones[0].at.set_ip([192, 0, 2, 77].into());
            self.phones[0].call.moved(now);
        }
        for i in 0..2 {
            self.live(i);
            if self.phones[i].busy > now {
                continue;
            }
            let dice = &mut self.dice;
            let out = self.phones[i].call.send(now, &mut |b| dice.fill(b));
            let at = self.phones[i].at;
            for (to, b) in out {
                if let Way::At(to) = to {
                    self.post(at, to, b);
                }
            }
        }
        self.load();
        if now.is_multiple_of(10 * MS) {
            let queue = self.pipes[&(0, 2)].free.max(now) - now;
            self.phones[0].seen.truth.push((now, queue));
        }
    }

    /// Prints what happened, ten times a second.
    pub fn trace(&self, from: Time, to: Time) {
        let (a, b) = (&self.phones[0], &self.phones[1]);
        let at = |v: &[(Time, Time)], t: Time| v.iter().rev().find(|x| x.0 <= t).map_or(0, |x| x.1);
        for (i, r) in a.seen.rate.iter().enumerate().filter(|r| (from..to).contains(&(r.1 .0 - a.begun))) {
            let bits = if i > 0 { (a.seen.bits[i].1 - a.seen.bits[i - 1].1) * 80 } else { 0 };
            println!(
                "{:>6} ms  rate {:>5.0}  sent {:>5} kbit/s  queue {:>4} (thinks {:>4}) ms  voice {:>4}  picture {:>4}  lines {:>4} made {}",
                (r.0 - a.begun) / MS,
                r.1 / 1000.0,
                bits / 1000,
                at(&a.seen.truth, r.0) / MS,
                a.seen.queue[i].1 / MS,
                at(&b.seen.voice, r.0) / MS,
                at(&b.seen.pictures, r.0) / MS,
                a.seen.lines.iter().rev().find(|x| x.0 <= r.0).map_or(0, |x| x.1),
                b.seen.made.iter().rev().find(|x| x.0 <= r.0).map_or(0, |x| x.1),
            );
        }
    }

    /// The microphone, the camera, the speaker and the screen of one phone.
    fn live(&mut self, i: usize) {
        let now = self.now;
        // When the other one's first frame was recorded.
        let [a, b] = &mut self.phones;
        let (p, other) = if i == 0 { (a, &*b) } else { (b, &*a) };
        let zero = other.begun;
        let theirs = other.seen.lines.last().map_or(0, |l| l.1);
        if p.call.state() != State::Talking {
            return;
        }
        if p.begun == 0 {
            p.begun = now;
        }
        let t = now - p.begun;
        let slow = self.plan.slow.filter(|s| i == 0 && (s.0..s.1).contains(&t)).map(|s| s.2);
        if let Some(s) = self.plan.stops.iter().find(|s| i == 0 && s.0 == t) {
            p.busy = p.busy.max(now + s.1);
        }
        let step = p.call.strain();
        if step < p.was && p.was > 3 {
            p.opened = now;
        }
        p.was = step;
        if let Some(s) = self.plan.opens.iter().find(|s| i == 0 && p.opened > 0 && p.opened + s.0 == now) {
            p.busy = p.busy.max(now + s.1);
        }
        // What a picture takes, if the processor hasn't too much to do already.
        let work = |busy: &mut Time, lines: u16| {
            let Some(each) = slow else { return true };
            if *busy > now + 200 * MS {
                return false;
            }
            *busy = (*busy).max(now) + (each * (f64::from(lines) / 1080.0).powi(2) * 1000.0) as Time + MS;
            true
        };
        if t > 0 && t.is_multiple_of(20 * MS) {
            let len = if p.call.is_thrifty() { 40 } else { 80 };
            let mut f = p.voice.to_be_bytes().to_vec();
            f.resize(len, 7);
            p.voice += 1;
            if !(self.plan.deaf && i == 0) {
                p.mic.push_back(now - 20 * MS);
            }
            if p.busy <= now {
                for at in p.mic.drain(..) {
                    p.said.insert(p.call.frames(), at);
                    p.call.say(&f, at, now);
                }
            } else if p.mic.len() > 4 {
                p.mic.pop_front();
            }
        }
        if self.plan.video && (t % 33_000) < MS && t > 200 * MS {
            let o = p.call.order(now);
            p.encoder.credit = (p.encoder.credit + f64::from(o.each) / 30.0).min(1.0);
            if o.go && p.encoder.credit > 0.99 && work(&mut p.busy, o.lines) {
                p.encoder.credit -= 1.0;
                let even = f64::from(o.bits) / 8.0 / f64::from(o.each);
                let other = p.seen.lines.last().is_some_and(|l| l.1 != o.lines);
                let key = o.whole || self.plan.decoder.is_some() && other;
                let e = &mut p.encoder;
                let wild = (self.dice.bell() * 0.2).exp();
                let aim = (even - e.debt / 12.0).max(even * 0.3);
                let len = (aim * wild * if key { (1.0 + f64::from(o.each) * 0.4).min(5.0) } else { 1.0 }).max(200.0);
                e.debt = (e.debt + len - even).max(-even * 5.0);
                e.count += 1;
                let spare = e.layers && !key && e.count.is_multiple_of(2);
                p.taken.insert(p.next_picture, now);
                p.encoded.push_back((now + 15 * MS, now, paint(p.next_picture, len as usize), key, spare));
                p.next_picture += 1;
                p.seen.lines.push((now, o.lines));
            }
        }
        while p.encoded.front().is_some_and(|e| e.0 <= now) {
            let (_, taken, b, key, spare) = p.encoded.pop_front().unwrap();
            p.call.picture(Codec::Hevc, &b, key, spare, taken, now);
        }
        while let Some(f) = (p.busy <= now).then_some(&mut p.call.ear).and_then(|e| e.want(now)) {
            // One that the other side made itself, since nobody speaks there.
            let n = f.first_chunk().map(|n| u32::from_be_bytes(*n));
            p.call.ear.decoded(Some(&n.map_or(vec![0; 960], tone)));
        }
        // The speaker has sound for 40 ms, and after that nothing comes out of it.
        p.ticks += u64::from(t.is_multiple_of(10 * MS));
        if p.ticks > 4 {
            p.ticks = 4;
            p.holes.push(t);
        }
        while p.ticks > 0 && p.busy <= now {
            p.ticks -= 1;
            if let Some(at) = p.call.ear.position().filter(|at| zero > 0 && *at >= 0) {
                let (frame, rest) = ((at as Time / (20 * MS)) as u32, at as Time % (20 * MS));
                let was = other.said.get(&frame).map_or(zero + at as Time, |t| t + rest);
                p.seen.voice.push((now, now.saturating_sub(was) + DEVICES));
            }
            let out: [i16; TICK] = p.call.ear.play(now);
            assert!(out.len() == RATE / 100);
            p.call.played(now, 1);
        }
        if t.is_multiple_of(100 * MS) {
            p.seen.made.push((now, p.call.ear.made, p.call.ear.played));
            let n = p.call.numbers(now);
            p.seen.bits.push((now, n.sent));
            p.seen.queue.push((now, n.queue));
            p.seen.rate.push((now, n.rate));
        }
        // Somebody whose decoder is slow doesn't come for the next one before.
        while now >= p.looks {
            let Some((s, show, wait)) = p.call.look(now) else { break };
            p.looks = now
                + self.plan.slow_eyes.iter().find(|s| (s.0..s.1).contains(&t)).map_or(0, |s| s.2)
                + self.plan.decoder.map_or(0, |d| (d * (f64::from(theirs) / 1080.0).powi(2) * 1000.0) as Time);
            let number = u32::from_be_bytes(s.bytes[..4].try_into().unwrap());
            assert!(s.bytes == paint(number, s.bytes.len()), "a picture was damaged");
            if work(&mut p.busy, theirs) && show {
                p.shown.push(std::cmp::Reverse((now + wait.max(10 * MS), number, s.time)));
            }
        }
        while p.shown.peek().is_some_and(|s| s.0 .0 <= now) {
            let (_, number, time) = p.shown.pop().unwrap().0;
            let time = u64::from(time) * MS;
            p.seen.pictures.push((now, (now + p.call.screen).saturating_sub(other.taken[&number])));
            if let Some(v) = p.call.ear.position() {
                p.seen.apart.push((now, v - p.call.speaker as i64 - (time as i64 - p.call.screen as i64)));
            }
        }
    }

    /// Reno, as simple as it gets.
    fn load(&mut self) {
        let Some((from, to)) = self.plan.load else { return };
        let (now, t) = (self.now, self.since());
        let l = &mut self.load;
        while l.back.front().is_some_and(|b| b.0 <= now) {
            let (_, ok) = l.back.pop_front().unwrap();
            l.flying -= 1.0;
            if ok {
                self.other += 1460;
                l.window += if l.slow.is_none_or(|s| l.window < s) { 1.0 } else { 1.0 / l.window };
            } else if now > l.cut {
                l.window = (l.window * 0.7).max(2.0);
                (l.slow, l.cut) = (Some(l.window), now + 100 * MS);
            }
        }
        if self.phones[1].begun == 0 || !(from..to).contains(&t) {
            return;
        }
        while l.flying < l.window {
            l.flying += 1.0;
            let p = self.pipes.get_mut(&(0, 2)).unwrap();
            let passed = if self.plan.first { p.pass_behind(now, 1500) } else { p.pass(now, 1500, &mut self.dice) };
            match passed {
                Some(at) => l.back.push_back((at + 15 * MS, true)),
                None => {
                    // It is noticed after a round.
                    l.back.push_back((now.max(p.free).max(p.behind) + 40 * MS, false));
                    break;
                }
            }
        }
        l.back.make_contiguous().sort_unstable();
    }

    /// How long the queue in the first phone's line was, on average.
    pub fn line(&self, from: Time, to: Time) -> Time {
        let (p, zero) = (&self.phones[0], self.phones[1].begun);
        let all: Vec<Time> =
            p.seen.truth.iter().filter(|v| (zero + from..zero + to).contains(&v.0)).map(|v| v.1).collect();
        all.iter().sum::<Time>() / all.len().max(1) as Time
    }

    /// What the second phone got from one time of the talk to another.
    pub fn sum(&self, from: Time, to: Time) -> Sum {
        let (p, zero) = (&self.phones[1], self.phones[1].begun);
        let inside = |t: Time| (zero + from..zero + to).contains(&t);
        let part = |mut v: Vec<i64>, q: f64| {
            v.sort_unstable();
            v.get(((v.len() as f64 * q) as usize).min(v.len().saturating_sub(1))).copied().unwrap_or(0)
        };
        let voice: Vec<i64> = p.seen.voice.iter().filter(|v| inside(v.0)).map(|v| v.1 as i64 / 1000).collect();
        let shown: Vec<_> = p.seen.pictures.iter().filter(|v| inside(v.0)).collect();
        let delays: Vec<i64> = shown.iter().map(|v| v.1 as i64 / 1000).collect();
        let mut last = zero + from;
        let (mut freezes, mut frozen, mut longest) = (0, 0, 0);
        for at in shown.iter().map(|s| s.0).chain([zero + to]) {
            let gap = at - last;
            longest = longest.max(gap);
            if gap >= 200 * MS {
                (freezes, frozen) = (freezes + 1, frozen + gap);
            }
            last = at;
        }
        let edge = |v: &Vec<(Time, u64)>| {
            let of = |x: &mut dyn Iterator<Item = &(Time, u64)>| x.next().map_or(0, |b| b.1);
            of(&mut v.iter().rev().filter(|b| inside(b.0))) - of(&mut v.iter().filter(|b| inside(b.0)))
        };
        let made = edge(&p.seen.made.iter().map(|m| (m.0, m.1)).collect());
        let played = edge(&p.seen.made.iter().map(|m| (m.0, m.2)).collect());
        let apart: Vec<i64> = p.seen.apart.iter().filter(|v| inside(v.0)).map(|v| v.1 / 1000).collect();
        let near = |a: &&i64| (-45..=125).contains(*a);
        let a = &self.phones[0];
        let zero_a = a.begun;
        let lines: Vec<i64> =
            a.seen.lines.iter().filter(|l| (zero_a + from..zero_a + to).contains(&l.0)).map(|l| l.1.into()).collect();
        let sent: Vec<_> =
            a.seen.bits.iter().copied().filter(|b| (zero_a + from..zero_a + to).contains(&b.0)).collect();
        let queue: Vec<i64> = a
            .seen
            .truth
            .iter()
            .filter(|b| (zero_a + from..zero_a + to).contains(&b.0))
            .map(|q| (q.1 / MS) as i64)
            .collect();
        Sum {
            queue: part(queue.clone(), 0.5),
            queue_worst: part(queue, 0.95),
            voice: part(voice.clone(), 0.5),
            voice_worst: part(voice, 0.95),
            made: made as f64 / (played as f64).max(1.0) * 100.0,
            picture: part(delays.clone(), 0.5),
            picture_worst: part(delays, 0.95),
            each: shown.len() as f64 * 1e6 / (to - from) as f64,
            freezes,
            frozen: frozen as f64 / (to - from) as f64 * 100.0,
            longest: longest / MS,
            together: apart.iter().filter(near).count() as f64 / (apart.len() as f64).max(1.0) * 100.0,
            bits: (sent.last().map_or(0, |b| b.1) - sent.first().map_or(0, |b| b.1)) as f64 * 8e6 / (to - from) as f64,
            lines: part(lines, 0.5),
        }
    }

    pub fn first_picture(&self) -> Option<Time> {
        self.phones[1].seen.pictures.first().map(|p| p.0 - self.phones[1].begun)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Sum {
    /// Milliseconds from the mouth to the ear, in the middle and at the 95th of 100.
    pub voice: i64,
    pub voice_worst: i64,
    /// Percent of the voice that was made up.
    pub made: f64,
    pub picture: i64,
    pub picture_worst: i64,
    /// Pictures per second.
    pub each: f64,
    pub freezes: usize,
    pub frozen: f64,
    pub longest: Time,
    /// Percent of the pictures that fit to the voice.
    pub together: f64,
    pub bits: f64,
    pub lines: i64,
    /// Milliseconds in the queue of the network.
    pub queue: i64,
    pub queue_worst: i64,
}

impl Sum {
    pub const HEAD: &'static str =
        "                                          voice ms   made up   picture ms   per s  freezes  longest  together   kbit/s  lines    queue ms";

    pub fn row(&self, name: &str) -> String {
        format!(
            "{name:<40} {:>4} {:>5}   {:>5.2} %   {:>4} {:>5}   {:>4.1}   {:>4}   {:>5} ms   {:>4.0} %   {:>6.0}   {:>4}   {:>3} {:>4}",
            self.voice,
            self.voice_worst,
            self.made,
            self.picture,
            self.picture_worst,
            self.each,
            self.freezes,
            self.longest,
            self.together,
            self.bits / 1000.0,
            self.lines,
            self.queue,
            self.queue_worst
        )
    }
}

/// What browsers do, to compare: it follows how the delay changes (draft-ietf-rmcat-gcc). Written after that description, not after
/// anybody's code, and simpler than what is in use today.
pub struct Usual {
    rate: f64,
    most: f64,
    last: Option<(Time, i64)>,
    sum: f64,
    smooth: f64,
    points: VecDeque<(f64, f64)>,
    limit: f64,
    over: Time,
    hold: bool,
    before: f64,
    at: Time,
    came: VecDeque<(i64, usize)>,
    by_loss: f64,
    full: Option<f64>,
    losses: VecDeque<(Time, usize, usize)>,
}

impl Usual {
    pub fn new(most: f64) -> Usual {
        Usual {
            rate: 1_500_000.0,
            most,
            last: None,
            sum: 0.0,
            smooth: 0.0,
            points: VecDeque::new(),
            limit: 12.5,
            over: 0,
            hold: false,
            before: 0.0,
            at: 0,
            came: VecDeque::new(),
            by_loss: most,
            full: None,
            losses: VecDeque::new(),
        }
    }
}

impl Control for Usual {
    fn heard(&mut self, now: Time, round: Time, came: &[Came], lost: usize) {
        let mut over = false;
        let mut under = false;
        for c in came {
            self.came.push_back((c.at, c.size));
            let Some((s, a)) = self.last else {
                self.last = Some((c.sent, c.at));
                continue;
            };
            // Packets that were sent within 5 ms belong together.
            if c.sent < s + 5 * MS {
                self.last = Some((s, c.at));
                continue;
            }
            let more = (c.at - a - (c.sent - s) as i64) as f64 / 1000.0;
            self.last = Some((c.sent, c.at));
            self.sum += more;
            self.smooth = self.smooth * 0.9 + self.sum * 0.1;
            self.points.push_back((c.at as f64 / 1000.0, self.smooth));
            if self.points.len() > 20 {
                self.points.pop_front();
            }
            let n = self.points.len() as f64;
            let (mx, my) = self.points.iter().fold((0.0, 0.0), |m, p| (m.0 + p.0 / n, m.1 + p.1 / n));
            let (up, down) =
                self.points.iter().fold((0.0, 0.0), |m, p| (m.0 + (p.0 - mx) * (p.1 - my), m.1 + (p.0 - mx).powi(2)));
            let slope = if down > 0.0 && n >= 20.0 { up / down } else { 0.0 };
            let t = slope * n.min(60.0) * 4.0;
            let gone = ((c.sent - s) as f64 / 1000.0).min(100.0);
            if t > self.limit {
                self.over += (gone * 1000.0) as Time;
                if self.over > 10 * MS && slope >= self.before {
                    (over, self.over) = (true, 0);
                }
            } else {
                self.over = 0;
                under |= t < -self.limit;
            }
            if (t.abs() - self.limit) < 15.0 {
                let k = if t.abs() < self.limit { 0.039 } else { 0.0087 };
                self.limit = (self.limit + k * (t.abs() - self.limit) * gone).clamp(6.0, 600.0);
            }
            self.before = slope;
        }
        let Some(end) = self.came.back().map(|c| c.0) else { return };
        while self.came.front().is_some_and(|c| c.0 + 500 * (MS as i64) < end) {
            self.came.pop_front();
        }
        let arrived = self.came.iter().map(|c| c.1).sum::<usize>() as f64 * 16.0;
        let passed = (now - self.at).min(SECOND) as f64 / 1e6;
        self.at = now;
        if over {
            (self.rate, self.full, self.hold) = ((arrived * 0.85).min(self.rate), Some(arrived), true);
        } else if under {
            self.hold = true;
        } else if self.hold {
            self.hold = false;
        } else {
            if self.full.is_some_and(|f| arrived > f * 1.15) {
                self.full = None;
            }
            // Nothing is learned while little is sent.
            if arrived > self.rate * 0.6 {
                self.rate = match self.full {
                    Some(_) => self.rate + 9600.0 * passed / ((round + 100 * MS) as f64 / 1e6),
                    None => self.rate * 1.08f64.powf(passed),
                };
                self.rate = self.rate.min(arrived * 1.5 + 10_000.0);
            }
        }
        self.losses.push_back((now, lost, came.len() + lost));
        while self.losses.front().is_some_and(|l| l.0 + SECOND < now) {
            self.losses.pop_front();
        }
        let (l, a) = self.losses.iter().fold((0, 0), |(l, a), x| (l + x.1, a + x.2));
        let p = l as f64 / a.max(1) as f64;
        if p > 0.1 {
            self.by_loss = self.by_loss.min(self.rate) * (1.0 - 0.5 * p * passed * 3.0);
        } else if p < 0.02 {
            self.by_loss = (self.by_loss * (1.0 + 0.05 * passed * 3.0)).min(self.most);
        }
        self.rate = self.rate.clamp(50_000.0, self.most);
    }

    fn rate(&self) -> f64 {
        self.rate.min(self.by_loss).max(50_000.0)
    }

    fn window(&self, _round: Time) -> usize {
        usize::MAX
    }

    fn limit(&mut self, most: f64) {
        self.most = most;
    }
}
