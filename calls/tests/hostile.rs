//! What a contact who means harm can do with the right keys, and strangers without them.

mod world;

use std::net::SocketAddr;
use suite_calls::call::{Call, State, Way};
use suite_calls::keys::{Ends, Once, Ring};
use suite_calls::note::{Codec, Note};
use suite_calls::relay::{Relay, Ticket};
use suite_calls::wire::{Part, Report, BODY};
use suite_calls::{Time, MS, SECOND};
use suite_core::wire::Writer;
use world::{host, Dice};

struct Pair {
    call: Call,
    bad: Ends,
    now: Time,
    d: Dice,
}

/// A call from somebody whose program does what it likes.
fn pair(seed: u64, direct: bool) -> Pair {
    let mut d = Dice::new(seed);
    let mut fill = |b: &mut [u8]| d.fill(b);
    let (them, us) = (Once::new(&mut fill), Once::new(&mut fill));
    let ring = Ring::new(&them, &mut fill);
    let point = us.point;
    let bad = ring.ends(&them, &point).unwrap();
    let mut call = Call::new(ring.clone(), us, direct, vec![], SECOND);
    let t: Ticket = Relay::new(1e9).ticket(SECOND, ring.room(), true, 7640, &mut fill).unwrap();
    call.ticket(t, Way::At(host()));
    Pair { call, bad, now: SECOND, d }
}

impl Pair {
    fn tell(&mut self, parts: &[Part]) {
        let mut w = Writer::default();
        parts.iter().for_each(|p| p.write(&mut w));
        w.0.truncate(BODY);
        self.raw(&w.0, host());
    }

    fn raw(&mut self, body: &[u8], from: SocketAddr) {
        let b = self.bad.seal(body);
        self.call.came(self.now, Way::At(from), &b);
    }

    /// Lets time pass, and says where packets went and how much.
    fn pass(&mut self, time: Time) -> Vec<(Way, usize)> {
        let (end, mut out) = (self.now + time, vec![]);
        while self.now < end {
            self.now += MS;
            let d = &mut self.d;
            out.extend(self.call.send(self.now, &mut |b| d.fill(b)).into_iter().map(|(w, b)| (w, b.len())));
            while self.call.ear.want(self.now).is_some() {
                self.call.ear.decoded(Some(&[1; 960]));
            }
            if self.now.is_multiple_of(10 * MS) {
                self.call.ear.play(self.now);
            }
            while self.call.look(self.now).is_some() {}
        }
        out
    }
}

#[test]
fn rubbish_with_the_right_keys() {
    for seed in 1..12 {
        let mut p = pair(seed, seed % 2 == 0);
        p.tell(&[Part::Note { no: 0, bytes: Note::Can(vec![]).write() }]);
        let now = p.now;
        p.call.answer(now);
        p.call.show_picture(true, 1);
        for i in 0..6000u64 {
            let mut b = vec![0; p.d.next() as usize % BODY];
            p.d.fill(&mut b);
            // Mostly kinds that exist, so that it gets further in.
            if let Some(f) = b.first_mut() {
                *f = *f % 9 + 1;
            }
            let from = if i % 7 == 0 { SocketAddr::from(([10, 1, 1, i as u8], 4000 + i as u16)) } else { host() };
            p.raw(&b, from);
            if i % 4 == 0 {
                p.call.say(&[1; 80], p.now, p.now);
                let now = p.now;
                if p.call.order(now).go {
                    p.call.picture(Codec::H264, &[7; 5000], i % 40 == 0, false, now, now);
                }
                p.pass(3 * MS);
            }
        }
        let n = p.call.numbers(p.now);
        assert!(n.rate.is_finite() && n.rate <= 8e6, "{n:?}");
    }
}

#[test]
fn numbers_at_their_ends() {
    let mut p = pair(5, true);
    let now = p.now;
    p.call.answer(now);
    p.call.show_picture(true, 0);
    p.pass(300 * MS);
    let big = [0, 1, 2, 1000, u32::MAX / 2, u32::MAX - 1, u32::MAX];
    for a in big {
        for b in big {
            let report =
                |newest| Report { newest, held: b as u16, at: b, before: vec![Some(i16::MAX), None, Some(-3)] };
            p.tell(&[
                Part::Voice { no: a & 0xff_ffff, frames: vec![vec![255; 9]; 8] },
                Part::Piece { id: a, bytes: vec![0xff; 40] },
                Part::Repair { first: a, count: b as u8, seed: b as u16, bytes: vec![3; 50] },
                Part::Report(report(a)),
                Part::Report(report(b % 40)),
                Part::Note { no: b, bytes: vec![] },
                Part::Noted(a),
                Part::Whole(b),
            ]);
            p.pass(7 * MS);
        }
    }
    p.pass(SECOND);
}

/// Nobody can be made to flood somebody else: an address that a contact names gets a few short packets and nothing more until it answers.
#[test]
fn a_named_address_isnt_flooded() {
    let mut p = pair(6, true);
    p.call.places(vec!["192.168.7.7:7641".parse().unwrap()]);
    let now = p.now;
    p.call.answer(now);
    p.call.show_picture(true, 0);
    let victim: SocketAddr = "198.51.100.200:5353".parse().unwrap();
    let mut no = 0;
    let mut say = |p: &mut Pair, n: Note| {
        p.tell(&[Part::Note { no, bytes: n.write() }]);
        no += 1;
    };
    say(&mut p, Note::Places(vec![victim; 8]));
    let mut bytes = 0;
    for i in 0..60_000u64 {
        if i % 20 == 0 {
            p.call.say(&[1; 80], p.now, p.now);
            p.tell(&[Part::Voice { no: i as u32 / 20, frames: vec![vec![2, 1, 1]] }]);
        }
        if i % 5000 == 0 {
            say(&mut p, Note::Places(vec![victim; 8]));
        }
        bytes += p.pass(MS).into_iter().filter(|o| o.0 == Way::At(victim)).map(|o| o.1 + 28).sum::<usize>();
    }
    println!("{bytes} bytes within a minute");
    assert!(bytes < 20_000, "{bytes}");
}

/// Before the call is answered nothing goes anywhere but to the host.
#[test]
fn ringing_tells_nothing() {
    let mut p = pair(7, true);
    p.call.places(vec!["192.168.7.7:7641".parse().unwrap()]);
    p.tell(&[Part::Note { no: 0, bytes: Note::Places(vec!["198.51.100.200:5353".parse().unwrap()]).write() }]);
    let mut sent = vec![];
    for _ in 0..10 {
        sent.extend(p.pass(SECOND));
        p.tell(&[Part::Noted(0)]);
    }
    assert!(!sent.is_empty() && sent.iter().all(|s| s.0 == Way::At(host())), "{sent:?}");
    assert_eq!(p.call.state(), State::Incoming);
}

#[test]
fn strangers_change_nothing() {
    let mut p = pair(8, true);
    let now = p.now;
    p.call.answer(now);
    p.pass(100 * MS);
    let before = p.call.numbers(p.now);
    for i in 0..20_000u64 {
        let mut b = vec![0; p.d.next() as usize % 1500];
        p.d.fill(&mut b);
        p.call.came(p.now, Way::At(SocketAddr::from(([10, 9, 9, 9], i as u16))), &b);
        p.call.came(p.now, Way::At(host()), &b);
        p.call.came(p.now, Way::Stream, &b);
    }
    assert_eq!(p.call.numbers(p.now).heard, before.heard);
}

/// All packets of a voice call are of one length, whatever is said or not said.
#[test]
fn a_voice_has_one_length() {
    let mut p = pair(9, false);
    let now = p.now;
    p.call.answer(now);
    p.pass(500 * MS);
    let mut sizes = std::collections::BTreeMap::new();
    for i in 0..1000u32 {
        if i == 500 {
            p.call.mute(true);
        }
        // Silence is short, and one is too long.
        let frame = vec![1; [80, 3, 41, 0, 200][i as usize % 5]];
        p.call.say(&frame, p.now, p.now);
        p.tell(&[Part::Voice { no: i, frames: vec![vec![1, 1]] }, Part::Noted(100)]);
        for s in p.pass(20 * MS) {
            *sizes.entry(s.1).or_insert(0) += 1;
        }
    }
    println!("{sizes:?}");
    let voice = *sizes.values().max().unwrap();
    // The ticket is another one, and it is always the same as well. A few more tell that the microphone is off, at once and not again.
    let few = sizes.values().filter(|n| **n < 10).sum::<usize>();
    assert!(voice >= 990 && sizes.len() <= 4 && few < 10, "{sizes:?}");
}
