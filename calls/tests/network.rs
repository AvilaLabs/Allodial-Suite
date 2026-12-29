//! Whole calls over made up networks. Run with `-- --nocapture` to see the numbers.

mod world;

use suite_calls::call::{Means, State, Why};
use suite_calls::{MS, SECOND};
use world::{Line, Plan, Sum, Usual, World};

fn after(plan: Plan, seconds: u64) -> (World, Sum) {
    let mut w = World::new(plan);
    w.talk(seconds * SECOND);
    let s = w.sum(5 * SECOND, seconds * SECOND);
    (w, s)
}

#[test]
fn a_voice_call() {
    let quiet = |p: Plan| Plan { video: false, ..p };
    println!("{}", Sum::HEAD);
    let (_, s) = after(quiet(Plan::new(10e6, 40 * MS)), 60);
    println!("{}", s.row("voice, 40 ms"));
    assert!(s.voice < 150 && s.made < 0.1, "{s:?}");
    assert!(s.bits < 65_000.0, "{s:?}");
    let (_, s) = after(Plan { thrifty: true, ..quiet(Plan::new(10e6, 40 * MS)) }, 60);
    println!("{}", s.row("voice, 40 ms, saving data"));
    assert!(s.bits < 32_500.0 && s.made < 0.1, "{s:?}");
    for (loss, row, name) in
        [(0.05, 1.0, "voice, 5 % lost"), (0.1, 1.0, "voice, 10 % lost"), (0.1, 2.0, "voice, 10 % lost in pairs")]
    {
        let (_, s) = after(quiet(Plan::new(10e6, 40 * MS)).lossy(loss, row), 120);
        println!("{}", s.row(name));
        assert!(s.made < if row > 1.0 { 3.5 } else { 1.0 }, "{s:?}");
    }
}

#[test]
fn a_video_call() {
    println!("{}", Sum::HEAD);
    // At most so many milliseconds to the ear, percent of the voice made up and freezes in 55 s, and at least so many lines.
    let good = |voice, made, freezes, lines| (voice, made, freezes, lines);
    for (name, plan, most) in [
        ("video, 5 Mbit/s, 40 ms", Plan::new(5e6, 40 * MS), good(150, 0.1, 0, 1080)),
        ("video, 1 Mbit/s, 40 ms", Plan::new(1e6, 40 * MS), good(200, 0.2, 0, 540)),
        ("video, 300 kbit/s, 60 ms", Plan::new(3e5, 60 * MS), good(300, 1.0, 1, 180)),
        ("video, 3 Mbit/s, 1 % lost", Plan::new(3e6, 40 * MS).lossy(0.01, 1.0), good(200, 0.5, 1, 720)),
        ("video, 3 Mbit/s, 5 % lost", Plan::new(3e6, 40 * MS).lossy(0.05, 1.0), good(210, 1.0, 3, 720)),
        ("video, 3 Mbit/s, 5 % lost, in rows of 4", Plan::new(3e6, 40 * MS).lossy(0.05, 4.0), good(220, 2.0, 6, 540)),
        ("video, 3 Mbit/s, 10 % lost", Plan::new(3e6, 40 * MS).lossy(0.1, 1.0), good(220, 1.5, 6, 540)),
        ("video, 3 Mbit/s, 160 ms", Plan::new(3e6, 160 * MS), good(330, 0.5, 1, 720)),
        ("video, 3 Mbit/s, 160 ms, 5 % lost", Plan::new(3e6, 160 * MS).lossy(0.05, 1.0), good(350, 2.0, 8, 540)),
    ] {
        let (w, s) = after(plan, 60);
        let first = w.first_picture().unwrap_or(0) / MS;
        println!("{}   first after {first} ms", s.row(name));
        assert!(s.voice <= most.0 && s.made <= most.1 && s.freezes <= most.2 && s.lines >= most.3, "{name}: {s:?}");
        assert!(first > 0 && first < 1000 && s.each > 25.0 || most.3 == 180, "{name}: {s:?}");
    }
}

#[test]
fn others_on_the_same_line() {
    println!("{}", Sum::HEAD);
    for (name, rate, first) in [
        ("3 Mbit/s, somebody loads a file", 3e6, false),
        ("10 Mbit/s, somebody loads a file", 10e6, false),
        ("10 Mbit/s, we go first", 10e6, true),
    ] {
        let mut w = World::new(Plan { load: Some((10 * SECOND, 50 * SECOND)), first, ..Plan::new(rate, 40 * MS) });
        for (what, from, to) in [("before", 4, 10), ("beside", 14, 50), ("after", 54, 70)] {
            w.talk(to * SECOND);
            let s = w.sum(from * SECOND, to * SECOND);
            println!(
                "{}   {} ms of it in the line",
                s.row(&format!("{name}: {what}")),
                w.line(from * SECOND, to * SECOND) / MS
            );
            // It keeps a part, and doesn't take all.
            assert!(s.bits > rate * 0.1 && s.made < 4.0, "{s:?}");
            assert!(!first || s.voice < 200 && s.freezes == 0, "{s:?}");
        }
        let other = w.other as f64 * 8.0 / 40.0;
        println!("the other one got {:.1} Mbit/s", other / 1e6);
        assert!(other > rate * 0.4);
        if std::env::var("TRACE").is_ok() {
            w.trace(8 * SECOND, 60 * SECOND);
        }
    }
}

#[test]
fn a_network_that_changes() {
    println!("{}", Sum::HEAD);
    let mut p = Plan::new(3e6, 40 * MS);
    p.up[0].rate = vec![(0, 3e6), (13 * SECOND, 5e5), (33 * SECOND, 3e6)];
    let mut w = World::new(p);
    w.talk(50 * SECOND);
    let start = (w.now - 50 * SECOND) / MS;
    for (what, from, to) in [
        ("3 Mbit/s", 5, 10),
        ("then 500 kbit/s, first 4 s", 10, 14),
        ("later", 14, 29),
        ("3 Mbit/s again, first 5 s", 30, 35),
        ("later", 35, 50),
    ] {
        let s = w.sum(from * SECOND, to * SECOND);
        println!("{}", s.row(what));
        // The queue fills faster than anybody could know of it.
        let most = if what.starts_with("then") { 20.0 } else { 3.0 };
        assert!(s.longest < SECOND && s.made < most, "{s:?}");
        assert!(what != "later" || s.voice < 230 && s.freezes == 0, "{s:?}");
    }
    println!("the talk began at {start} ms");
    if std::env::var("TRACE").is_ok() {
        w.trace(9 * SECOND, 45 * SECOND);
    }
}

/// The same networks with the means that others use, one after the other.
#[test]
fn compared_with_the_usual() {
    let means = |copies, repairs, again| Means { copies, repairs, again, yields: true };
    type Change = fn(&mut suite_calls::call::Call);
    let all: [(&str, Means, Change); 5] = [
        ("all of ours", means(true, true, true), |_| {}),
        ("without copies of the voice", means(false, true, true), |_| {}),
        ("without repairs", means(true, false, true), |_| {}),
        ("only new whole pictures after a loss", means(true, false, false), |_| {}),
        ("the usual rate control", means(true, true, true), |c| c.control(Box::new(Usual::new(4e6)))),
    ];
    type Net = fn() -> Plan;
    let nets: [(&str, Net); 5] = [
        ("3 Mbit/s", || Plan::new(3e6, 40 * MS)),
        ("3 Mbit/s, 5 % lost", || Plan::new(3e6, 40 * MS).lossy(0.05, 1.5)),
        ("3 Mbit/s, 100 ms, 5 % lost", || Plan::new(3e6, 100 * MS).lossy(0.05, 1.5)),
        ("3 Mbit/s, for 10 s 500 kbit/s", || {
            let mut p = Plan::new(3e6, 40 * MS);
            p.up[0].rate = vec![(0, 3e6), (13 * SECOND, 5e5), (23 * SECOND, 3e6)];
            p
        }),
        ("3 Mbit/s, for 22 s somebody loads a file", || Plan {
            load: Some((8 * SECOND, 30 * SECOND)),
            ..Plan::new(3e6, 40 * MS)
        }),
    ];
    for (net, plan) in nets {
        println!("{net}\n{}", Sum::HEAD);
        for (name, means, change) in &all {
            let mut w = World::with(plan(), |c| {
                c.means = *means;
                change(c);
            });
            w.talk(40 * SECOND);
            let s = w.sum(5 * SECOND, 40 * SECOND);
            println!("{}", s.row(&format!("  {name}")));
            assert!(*name != "all of ours" || s.made < 6.0 && s.longest < SECOND, "{net}: {s:?}");
        }
    }
}

#[test]
fn another_network_in_the_middle() {
    println!("{}", Sum::HEAD);
    let mut w = World::new(Plan { moves: Some(10 * SECOND), ..Plan::new(3e6, 40 * MS) });
    w.talk(20 * SECOND);
    let s = w.sum(9 * SECOND, 13 * SECOND);
    println!("{}", s.row("the first phone moves"));
    let b = &w.phones[1];
    let made: Vec<_> = b.seen.made.iter().map(|m| m.1).collect();
    println!("{} ms of the voice were made up", made.last().unwrap() * 10);
    assert!(*made.last().unwrap() < 50, "{made:?}");
    assert_eq!(b.call.state(), State::Talking);
}

#[test]
fn directly_and_back() {
    println!("{}", Sum::HEAD);
    // The way through the host is long, and the direct one is short and stops working.
    let mut direct = Line::new(20e6, 8 * MS);
    direct.gap = Some((20 * SECOND, 60 * SECOND));
    let mut w = World::new(Plan { direct: Some(direct), ..Plan::new(5e6, 70 * MS) });
    let own = |w: &World, i: usize| vec![w.phones[i].at];
    for i in 0..2 {
        let places = own(&w, i);
        w.phones[i].call.places(places);
    }
    w.talk(10 * SECOND);
    println!("{}", w.sum(5 * SECOND, 10 * SECOND).row("directly"));
    assert!(w.phones.iter().all(|p| p.call.numbers(w.now).direct));
    w.talk(30 * SECOND);
    println!("{}", w.sum(15 * SECOND, 22 * SECOND).row("around the time it breaks"));
    println!("{}", w.sum(22 * SECOND, 30 * SECOND).row("through the host again"));
    if std::env::var("TRACE").is_ok() {
        w.trace(16 * SECOND, 24 * SECOND);
    }
    assert!(w.phones.iter().all(|p| !p.call.numbers(w.now).direct));
    println!("{} ms of the voice were made up", w.phones[1].seen.made.last().unwrap().1 * 10);
    assert!(w.phones[1].seen.made.last().unwrap().1 < 30);
}

#[test]
fn how_calls_end() {
    let both = |w: &World| [w.phones[0].call.state(), w.phones[1].call.state()];
    // Nobody answers.
    let mut w = World::new(Plan::new(5e6, 40 * MS));
    w.run(47 * SECOND);
    assert_eq!(both(&w), [State::Over(Why::NoAnswer); 2]);
    // They decline, or are busy.
    for (busy, why) in [(false, Why::Declined), (true, Why::Busy)] {
        let mut w = World::new(Plan::new(5e6, 40 * MS));
        w.run(2 * SECOND);
        let now = w.now;
        if busy {
            w.phones[1].call.busy(now);
        } else {
            w.phones[1].call.end(now);
        }
        w.run(SECOND);
        assert_eq!(w.phones[0].call.state(), State::Over(why));
        assert!(w.phones[1].call.done(w.now));
    }
    // The caller gives up before that.
    let mut w = World::new(Plan::new(5e6, 40 * MS).lossy(0.2, 1.0));
    w.run(2 * SECOND);
    let now = w.now;
    w.phones[0].call.end(now);
    w.run(SECOND);
    assert_eq!(both(&w), [State::Over(Why::Ended), State::Over(Why::NoAnswer)]);
    // Somebody hangs up.
    let mut w = World::new(Plan::new(5e6, 40 * MS));
    w.talk(5 * SECOND);
    let now = w.now;
    w.phones[0].call.end(now);
    w.run(SECOND);
    assert_eq!(both(&w), [State::Over(Why::Ended); 2]);
    // A phone is gone.
    let mut p = Plan::new(5e6, 40 * MS);
    p.up[0].gap = Some((10 * SECOND, 1000 * SECOND));
    p.down[0].gap = p.up[0].gap;
    let mut w = World::new(p);
    w.talk(5 * SECOND);
    w.run(35 * SECOND);
    assert_eq!(both(&w), [State::Over(Why::Lost); 2]);
}

/// On hold and with the microphone off, the same packets go out as before. The picture stops, and all goes on afterward without a delay.
#[test]
fn on_hold_and_back() {
    for video in [false, true] {
        let mut plan = Plan::new(3e6, 40 * MS);
        plan.video = video;
        let mut w = World::new(plan);
        w.talk(10 * SECOND);
        let sent = |w: &World| w.phones.each_ref().map(|p| p.call.numbers(w.now).sent);
        let second = |w: &mut World| {
            let was = sent(w);
            w.run(SECOND);
            let is = sent(w);
            [is[0] - was[0], is[1] - was[1]]
        };
        let before = second(&mut w);
        w.phones[0].call.mute(true);
        w.run(SECOND);
        let muted = second(&mut w);
        assert!(w.phones[1].call.other.muted);
        w.phones[0].call.mute(false);
        w.phones[0].call.hold(true);
        w.run(2 * SECOND);
        assert!(w.phones[1].call.other.held && w.phones[1].call.is_silent());
        let seen = w.phones.each_ref().map(|p| p.seen.pictures.len());
        let held = second(&mut w);
        assert_eq!(seen, w.phones.each_ref().map(|p| p.seen.pictures.len()));
        println!("bytes in a second: {before:?}, muted {muted:?}, on hold {held:?}");
        let same = |a: u64, b: u64| a.abs_diff(b) * 20 < a;
        if !video {
            assert!((0..2).all(|i| same(before[i], muted[i]) && same(before[i], held[i])));
        }
        w.run(40 * SECOND);
        assert!(w.phones.iter().all(|p| p.call.state() == State::Talking && !p.call.numbers(w.now).weak));
        w.phones[0].call.hold(false);
        w.run(SECOND);
        // It counts from when the call began.
        let from = w.now - w.phones[1].begun;
        w.run(5 * SECOND);
        let s = w.sum(from, from + 5 * SECOND);
        println!("{}\n{}", Sum::HEAD, s.row("afterward"));
        assert!(s.voice < 170 && s.made < 1.0 && (!video || s.each > 25.0));
    }
}

/// Nobody films for a window that nobody looks at, and a small one gets a small picture.
#[test]
fn as_much_as_somebody_looks_at() {
    let mut w = World::new(Plan::new(5e6, 40 * MS));
    w.talk(5 * SECOND);
    assert_eq!(w.phones[0].call.order(w.now).lines, 1080);
    w.phones[1].call.sees(300);
    w.run(2 * SECOND);
    let small = w.phones[0].call.order(w.now);
    assert!(small.go && small.lines == 360);
    w.phones[1].call.sees(0);
    w.run(SECOND);
    let now = w.now;
    assert!(!w.phones[0].call.order(now).go && w.phones[1].call.order(now).go);
    let (n, m) = (w.phones[1].seen.pictures.len(), w.phones[0].seen.pictures.len());
    w.run(SECOND);
    assert!(w.phones[1].seen.pictures.len() == n && w.phones[0].seen.pictures.len() > m + 20);
    w.phones[1].call.sees(1080);
    w.run(SECOND);
    assert!(w.phones[1].seen.pictures.len() > n + 20);
}

/// The one whose voice arrives badly learns of it.
#[test]
fn both_know_that_it_is_weak() {
    let mut plan = Plan::new(5e6, 40 * MS);
    plan.video = false;
    let mut w = World::new(plan.lossy(0.35, 6.0));
    w.talk(15 * SECOND);
    let n = w.phones.each_ref().map(|p| (p.call.numbers(w.now).weak, p.call.other.weak));
    println!("{n:?}");
    assert!(n[0].0 && n[1].1);
    let mut w = World::new(Plan::new(5e6, 40 * MS).lossy(0.03, 1.0));
    w.talk(15 * SECOND);
    assert!(w.phones.iter().all(|p| !p.call.numbers(w.now).weak && !p.call.other.weak));
}

/// For looking closer at one of them.
#[test]
#[ignore]
fn one() {
    let of = |name: &str, or: f64| std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(or);
    let mut p =
        Plan::new(of("KBITS", 1000.0) * 1000.0, of("DELAY", 40.0) as u64 * MS).lossy(of("LOSS", 0.0), of("ROW", 1.0));
    p.up[0].uneven = of("UNEVEN", 3.0) as u64 * MS;
    let (w, s) = after(p, of("UNTIL", 30.0) as u64);
    w.trace(of("FROM", 0.0) as u64 * SECOND, of("UNTIL", 30.0) as u64 * SECOND);
    println!("{}\n{}", Sum::HEAD, s.row("one"));
}

/// The first phone has too much to do. Its processor does the pictures first, so without steps against it there are holes in the voice.
#[test]
fn a_phone_that_cannot_keep_up() {
    let slow = |each| Plan { slow: Some((10 * SECOND, 50 * SECOND, each)), ..Plan::new(5e6, 40 * MS) };
    let run = |each: f64, yields: bool| {
        let mut w = World::with(slow(each), |c| c.means.yields = yields);
        let mut most = 0;
        for s in 1..=150 {
            w.talk(s * SECOND);
            most = most.max(w.phones[0].call.strain());
        }
        // From seven seconds after it began, and how it is after the end.
        let holes = |a: u64, b: u64| {
            w.phones[0].holes.iter().filter(|h| (a * SECOND..b * SECOND).contains(h)).count() as f64 / (b - a) as f64
        };
        (w.sum(17 * SECOND, 50 * SECOND), holes(17, 50), w.sum(140 * SECOND, 150 * SECOND), most)
    };
    println!("{}", Sum::HEAD);
    for each in [30.0, 80.0, 200.0, 400.0] {
        let (without, holes_without, ..) = run(each, false);
        let (with, holes, after, most) = run(each, true);
        println!("{}   {holes_without:.1} % of what they say", without.row(&format!("{each} ms a picture, as before")));
        println!("{}   {holes:.1} %, up to step {most}", with.row(&format!("{each} ms a picture, giving way")));
        println!("{}", after.row("     and when it is over"));
        assert!(with.made < 5.0 && holes < 5.0, "{with:?} {holes}");
        assert!(after.lines >= 540 && after.each > 25.0, "{after:?}");
    }
}
