//! What a contact who means harm can do with the right keys, and strangers without them.

mod world;

use sha2::Digest;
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

/// Says a note with the next number.
fn note(p: &mut Pair, no: &mut u32, n: Note) {
    p.tell(&[Part::Note { no: *no, bytes: n.write() }]);
    *no += 1;
}

/// An answered call, and what the other app says that it knows.
fn talking(seed: u64, knows: Option<&[u8]>) -> (Pair, u32) {
    let mut p = pair(seed, false);
    let mut no = 0;
    note(&mut p, &mut no, Note::Can(vec![]));
    if let Some(k) = knows {
        let bytes = [&[14][..], k].concat();
        p.tell(&[Part::Note { no, bytes }]);
        no += 1;
    }
    let now = p.now;
    p.call.answer(now);
    p.pass(100 * MS);
    (p, no)
}

fn drawing(points: usize) -> Vec<u8> {
    let mut b = vec![0, 0, 1];
    b.extend((0..points).flat_map(|i| [0, i as u8, 0, i as u8]));
    b
}

#[test]
fn a_list_of_any_kind_changes_nothing_else() {
    let many = |n: usize, k: u8| vec![k; n];
    let mixed: Vec<u8> = (0..=255).rev().collect();
    let lists: [(Vec<u8>, &[u8]); 8] = [
        (vec![], &[]),
        (vec![0, 99, 100, 200, 255], &[]),
        (many(100, 1), &[1]),
        (many(32, 3), &[3]),
        ([many(31, 9), vec![1]].concat(), &[1]),
        ([many(32, 9), vec![1]].concat(), &[]),
        ([vec![3, 1], many(998, 1)].concat(), &[3, 1]),
        (mixed, &[]),
    ];
    for (i, (list, knows)) in lists.iter().enumerate() {
        let (mut p, mut no) = talking(20 + i as u64, Some(list));
        assert_eq!((p.call.state(), &p.call.other.knows[..]), (State::Talking, *knows), "list {i}");
        let now = p.now;
        assert_eq!(p.call.react(5, now), knows.contains(&1), "list {i}");
        assert_eq!(p.call.small(3, &drawing(2), now), knows.contains(&3), "list {i}");
        // Nothing that only the other one knows is sent or taken.
        assert!(!p.call.small(100, &[0; 8], now), "list {i}");
        note(&mut p, &mut no, Note::Small(100, vec![0; 8]));
        note(&mut p, &mut no, Note::Muted(true));
        assert!(p.call.other.muted && p.call.smalls().is_empty() && p.call.came_small() == 0, "list {i}");
    }
}

#[test]
fn an_older_app_gets_nothing_small() {
    let (mut p, _) = talking(30, None);
    let now = p.now;
    assert!(p.call.other.knows.is_empty());
    assert!(!p.call.react(9, now) && !p.call.small(3, &drawing(2), now));
    // What had to be said is confirmed, and nothing more goes out as a note.
    p.tell(&[Part::Noted(100)]);
    p.pass(SECOND);
    assert!(p.call.settled());
}

#[test]
fn small_things_have_an_allowance() {
    let (mut p, _) = talking(31, Some(&[1, 3]));
    p.tell(&[Part::Noted(100)]);
    let asked = |p: &mut Pair, n: u32| {
        let now = p.now;
        (0..n).filter(|_| p.call.react(6, now)).count()
    };
    // Four may wait for a confirmation, and there is room for two seconds at once.
    assert_eq!(asked(&mut p, 20), 4);
    p.tell(&[Part::Noted(200)]);
    assert_eq!(asked(&mut p, 20), 4);
    p.tell(&[Part::Noted(300)]);
    assert_eq!(asked(&mut p, 20), 0);
    p.pass(SECOND);
    assert_eq!(asked(&mut p, 20), 4);
    // Drawing has its own: ten unconfirmed, and nothing longer than 100 bytes.
    let now = p.now;
    assert!(!p.call.small(3, &drawing(25), now) && !p.call.small(3, &[0, 0, 0, 1, 2], now));
    assert_eq!((0..40).filter(|_| p.call.small(3, &drawing(24), now)).count(), 10);
}

/// A weak connection gets three drawings a second, with fewer points in each.
#[test]
fn a_bad_line_thins_drawings() {
    let (mut p, mut no) = talking(32, Some(&[3]));
    note(&mut p, &mut no, Note::Weak(true));
    let mut sent = 0;
    for i in 0..100u32 {
        p.tell(&[Part::Noted(1000 + i)]);
        let now = p.now;
        sent += usize::from(p.call.small(3, &drawing(24), now));
        p.pass(100 * MS);
    }
    assert!((30..=37).contains(&sent), "{sent}");
}

#[test]
fn an_old_reaction_is_thrown_away() {
    let (mut p, mut no) = talking(33, Some(&[1]));
    for _ in 0..100 {
        p.tell(&[Part::Voice { no: 0, frames: vec![vec![1, 1]] }]);
        p.pass(100 * MS);
    }
    let made = |second: u32| {
        let mut b = vec![7];
        b.extend(second.to_be_bytes());
        Note::Small(1, b)
    };
    // Ten seconds have passed.
    for second in [0, 6, 7, 10, 12] {
        note(&mut p, &mut no, made(second));
    }
    // Not one of the four, and too short.
    note(&mut p, &mut no, Note::Small(1, vec![8, 0, 0, 0, 10]));
    note(&mut p, &mut no, Note::Small(1, vec![5]));
    let came: Vec<u8> = p.call.smalls().iter().map(|s| s.1[4]).collect();
    assert_eq!(came, [7, 10, 12]);
}

/// Ten thousand in a second take no room to speak of, the notes after them arrive, and the voice is as without them.
#[test]
fn a_flood_of_small_things() {
    let run = |flood: bool| {
        let (mut p, mut no) = talking(34, Some(&[1, 3]));
        p.tell(&[Part::Noted(100)]);
        let (mut voices, mut most) = (0, 0);
        for ms in 0..1000u32 {
            if flood {
                let parts: Vec<Part> = (0..10)
                    .map(|i| {
                        let small =
                            if i % 2 == 0 { Note::Small(1, vec![5, 0, 0, 0, 0]) } else { Note::Small(3, drawing(2)) };
                        let part = Part::Note { no, bytes: small.write() };
                        no += 1;
                        part
                    })
                    .collect();
                p.tell(&parts);
            }
            if ms % 20 == 0 {
                p.call.say(&[1; 80], p.now, p.now);
                p.tell(&[Part::Voice { no: ms / 20, frames: vec![vec![1, 1]] }]);
            }
            voices += p.pass(MS).iter().filter(|s| s.1 > 150).count();
            most = most.max(p.call.smalls().len());
        }
        note(&mut p, &mut no, Note::Muted(true));
        assert!(p.call.other.muted);
        (voices, p.call.ear.heard, p.call.ear.made, p.call.came_small(), most)
    };
    let (quiet, flood) = (run(false), run(true));
    assert_eq!((quiet.0, quiet.1, quiet.2), (flood.0, flood.1, flood.2));
    // Twice what may be sent in a second, and the room for that at once.
    assert!(flood.3 <= 24 + 60 && flood.4 <= 32, "{flood:?}");
    let (mut p, mut no) = talking(35, Some(&[1, 3]));
    let parts: Vec<Part> = (0..40)
        .map(|_| {
            let part = Part::Note { no, bytes: Note::Small(3, drawing(2)).write() };
            no += 1;
            part
        })
        .collect();
    p.tell(&parts);
    assert_eq!((p.call.came_small(), p.call.smalls().len()), (32, 32));
}

/// A drawing without points ends a line, takes one back or all. Nothing else is three bytes long, and none is thinned or counts its bytes.
#[test]
fn what_became_of_a_line() {
    let (mut p, mut no) = talking(38, Some(&[3]));
    note(&mut p, &mut no, Note::Weak(true));
    p.tell(&[Part::Noted(100)]);
    let now = p.now;
    for bad in [&[0, 1, 252][..], &[2, 1, 255], &[0, 1], &[0, 1, 255, 0], &[0, 1, 253, 0, 1, 0, 1]] {
        assert!(!p.call.small(3, bad, now), "{bad:?}");
        note(&mut p, &mut no, Note::Small(3, bad.to_vec()));
    }
    assert!(p.call.smalls().is_empty());
    let all = [vec![0, 7, 253], vec![1, 7, 254], vec![0, 0, 255]];
    for b in &all {
        assert!(p.call.small(3, b, p.now), "{b:?}");
        note(&mut p, &mut no, Note::Small(3, b.clone()));
    }
    let came: Vec<Vec<u8>> = p.call.smalls().into_iter().map(|s| s.1).collect();
    assert_eq!(came, all);
}

/// A move is always as long as it can be, whatever is in it.
#[test]
fn a_move_is_filled_up() {
    let (mut p, mut no) = talking(39, Some(&[2]));
    p.tell(&[Part::Noted(100)]);
    for size in [0, 298, 300] {
        assert!(!p.call.small(2, &vec![1; size], p.now), "{size}");
        note(&mut p, &mut no, Note::Small(2, vec![1; size]));
    }
    assert!(p.call.small(2, &[1; 299], p.now));
    assert!(p.call.smalls().is_empty());
    note(&mut p, &mut no, Note::Small(2, vec![1; 299]));
    assert_eq!(p.call.smalls(), [(2, vec![1; 299])]);
}

/// Nothing is taken or sent while the call waits.
#[test]
fn nothing_small_on_hold() {
    let (mut p, mut no) = talking(36, Some(&[1, 3]));
    let now = p.now;
    p.call.hold(true);
    assert!(!p.call.react(5, now));
    note(&mut p, &mut no, Note::Small(3, drawing(2)));
    assert!(p.call.smalls().is_empty());
    note(&mut p, &mut no, Note::Muted(true));
    assert!(p.call.other.muted);
}

/// A reaction is as long on the way as any short note, so in a voice call nobody can tell it from one.
#[test]
fn a_reaction_looks_like_any_note() {
    let (mut p, _) = talking(37, Some(&[1]));
    p.tell(&[Part::Noted(100)]);
    p.pass(SECOND);
    let lengths = |p: &mut Pair| {
        let mut all: Vec<usize> = p.pass(MS).iter().map(|s| s.1).collect();
        all.dedup();
        all
    };
    p.call.save_data(true);
    let other = lengths(&mut p);
    p.tell(&[Part::Noted(200)]);
    p.pass(SECOND);
    let now = p.now;
    assert!(p.call.react(5, now));
    assert_eq!(lengths(&mut p), other);
}

/// Nothing of a photo is kept unless somebody here said yes, and what doesn't fit the one that was told of changes nothing.
#[test]
fn a_photo_nobody_wanted() {
    let (mut p, mut no) = talking(40, Some(&[4]));
    p.tell(&[Part::Noted(100)]);
    let photo: Vec<u8> = (0..1500u32).map(|i| i as u8).collect();
    let hash: [u8; 32] = sha2::Sha256::digest(&photo).into();
    let comes = |round: u8, size: u32| [&[5, round][..], &size.to_be_bytes(), &hash].concat();
    let chunk = |photo_: u8, index: u16, bytes: &[u8]| Part::Chunk { photo: photo_, index, bytes: bytes.to_vec() };
    let chunks = |p: &mut Pair, round: u8| {
        p.tell(&[chunk(round, 0, &photo[..1024])]);
        p.tell(&[chunk(round, 1, &photo[1024..])]);
    };
    // Without a yes, and whatever the other side says first.
    for b in [vec![4, 1], comes(1, 1500), vec![7, 1, 1, 0, 0, 0, 1], vec![6, 1]] {
        note(&mut p, &mut no, Note::Small(4, b));
    }
    chunks(&mut p, 1);
    assert!(p.call.smalls().is_empty() && p.call.photo_take().is_none());
    // The app says only 1 to 4, and nothing goes before both have shown the count.
    assert!(!p.call.small(4, &comes(1, 1500), p.now));
    assert!(p.call.small(4, &[2, 1, 0, 9], p.now));
    assert!(!p.call.photo_send(1, vec![1; 10], p.now));
    // Before their count, too large, for another round.
    for b in [comes(1, 1500), vec![4, 1], comes(1, (2 << 20) + 1), comes(1, 0), comes(2, 1500)] {
        note(&mut p, &mut no, Note::Small(4, b));
    }
    chunks(&mut p, 1);
    assert_eq!(p.call.smalls(), [(4, vec![4, 1])]);
    assert!(p.call.photo_take().is_none());
    // The one that counts, with what doesn't fit it in between. A second one in the same round isn't taken.
    note(&mut p, &mut no, Note::Small(4, comes(1, 1500)));
    note(&mut p, &mut no, Note::Small(4, comes(1, 100)));
    p.tell(&[chunk(2, 0, &photo[..1024]), chunk(1, 2, &photo[..1024]), chunk(1, 0, &photo[..1000])]);
    chunks(&mut p, 1);
    assert_eq!(p.call.smalls(), [(4, vec![5, 1])]);
    assert_eq!(p.call.photo_take(), Some(photo.clone()));
    note(&mut p, &mut no, Note::Small(4, comes(1, 1500)));
    chunks(&mut p, 1);
    assert!(p.call.smalls().is_empty() && p.call.photo_take().is_none());
}

/// One that stops coming is dropped after twenty seconds, and one that is stopped at once.
#[test]
fn a_photo_that_stays_away() {
    let (mut p, mut no) = talking(41, Some(&[4]));
    p.tell(&[Part::Noted(100)]);
    let about = [&1500u32.to_be_bytes()[..], &[7; 32]].concat();
    for round in [1, 2] {
        assert!(p.call.small(4, &[2, round, 0, 9], p.now));
        note(&mut p, &mut no, Note::Small(4, vec![4, round]));
        note(&mut p, &mut no, Note::Small(4, [&[5, round][..], &about].concat()));
        p.tell(&[Part::Chunk { photo: round, index: 0, bytes: vec![1; 1024] }, Part::Noted(100)]);
        p.call.smalls();
        if round == 2 {
            note(&mut p, &mut no, Note::Small(4, vec![3, round]));
        }
        for _ in 0..25 {
            p.tell(&[Part::Noted(100)]);
            p.pass(SECOND);
        }
        assert_eq!(p.call.smalls(), [(4, vec![3, round])]);
        p.tell(&[Part::Chunk { photo: round, index: 1, bytes: vec![1; 476] }]);
        assert!(p.call.smalls().is_empty() && p.call.photo_take().is_none());
    }
}

/// The one of this side goes out in chunks, only after the count, and not after a stop.
#[test]
fn a_photo_goes_out() {
    let (mut p, mut no) = talking(42, Some(&[4]));
    p.tell(&[Part::Noted(100)]);
    assert!(p.call.small(4, &[1, 3], p.now));
    note(&mut p, &mut no, Note::Small(4, vec![4, 3]));
    assert!(!p.call.photo_send(3, vec![1; 5000], p.now));
    assert!(p.call.small(4, &[4, 3], p.now));
    assert!(p.call.photo_send(3, vec![1; 5000], p.now));
    p.tell(&[Part::Noted(100)]);
    let large = |out: Vec<(Way, usize)>| out.iter().filter(|o| o.1 > 400).count();
    let first = large(p.pass(4 * SECOND));
    assert!(first >= 5, "{first}");
    assert!(p.call.small(4, &[3, 3], p.now));
    note(&mut p, &mut no, Note::Small(4, vec![7, 3, 1, 0, 0, 0, 5]));
    p.tell(&[Part::Noted(100)]);
    assert_eq!(large(p.pass(2 * SECOND)), 0);
}
