//! Whole calls over made up networks. Run with `-- --nocapture` to see the numbers.

mod world;

use suite_calls::call::{Means, State, Why};
use suite_calls::note::{Blank, Codec};
use suite_calls::{Time, MS, SECOND};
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
        // By chance it is 0.02 to 0.27 % here, with 20 seeds in `by_chance`, and the same to the digit without the pictures giving way.
        ("video, 1 Mbit/s, 40 ms", Plan::new(1e6, 40 * MS), good(200, 0.3, 0, 540)),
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

/// How much of the voice is made up at 1 Mbit/s by chance alone, with and without layers, and whether a phone gave its pictures up meanwhile.
/// Nothing but the first moments differs between the seeds. For the limit in `a_video_call`.
#[test]
#[ignore = "only for choosing a limit"]
fn by_chance() {
    for (layers, yields) in [(true, true), (false, true), (false, false)] {
        let mut all = vec![];
        for seed in 1..=20 {
            let mut w = World::with(Plan { seed, layers, ..Plan::new(1e6, 40 * MS) }, |c| c.means.yields = yields);
            w.talk(60 * SECOND);
            let s = w.sum(5 * SECOND, 60 * SECOND);
            all.push((s.made, w.phones.iter().map(|p| p.call.strains().0).max()));
        }
        all.sort_by(|a, b| a.0.total_cmp(&b.0));
        println!(
            "layers {layers}, gives way {yields}: {:.2} to {:.2} %, in the middle {:.2} %: {all:.2?}",
            all[0].0, all[19].0, all[10].0
        );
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

/// Each time the step changed, in milliseconds of the talk, and what it was then.
fn steps(plan: Plan, seconds: u64) -> (World, Vec<(u64, u8)>) {
    let mut w = World::new(plan);
    let mut all = vec![(0, 0)];
    for t in 1..=seconds * 20 {
        w.talk(t * 50 * MS);
        let step = w.phones[0].call.strain();
        if step != all[all.len() - 1].1 {
            all.push((t * 50, step));
        }
    }
    (w, all)
}

/// The longest time in which no new picture of the first phone was seen, in milliseconds, from `from` on.
fn without(w: &World, from: Time, until: Time) -> u64 {
    let mut at = vec![from];
    let seen = w.phones[1].seen.pictures.iter().map(|p| p.0 - w.phones[1].begun);
    at.extend(seen.filter(|t| (from..until).contains(t)));
    at.push(until);
    at.windows(2).map(|x| x[1] - x[0]).max().unwrap_or(0) / MS
}

/// The camera, the encoder and the pages all begin at once, and other programs may be busy too. If all pictures had to give way for that, there
/// is a small one again soon, and the other side knows why none came.
#[test]
fn a_rush_at_the_beginning() {
    for (until, each) in [(5, 400.0), (8, 400.0), (8, 1500.0), (15, 1500.0), (15, 200.0), (15, 80.0)] {
        let mut w = World::new(Plan { slow: Some((0, until * SECOND, each)), ..Plan::new(5e6, 40 * MS) });
        let (mut told, mut unknown) = (0, 0);
        for t in 1..=1200 {
            w.talk(t * 50 * MS);
            let o = &w.phones[1].call.other;
            told += u64::from(!o.picture && o.blank == Blank::Busy);
            unknown += u64::from(t > 60 && !o.picture && o.blank != Blank::Busy);
        }
        let (gap, after) = (without(&w, 3 * SECOND, 60 * SECOND), without(&w, (until + 5) * SECOND, 60 * SECOND));
        println!(
            "{each} ms a picture for {until} s: {gap} ms without a picture, {after} ms from 5 s after the end, told {} ms, made {:.2} % {:#?}",
            told * 50,
            w.sum(3 * SECOND, 60 * SECOND).made,
            w.phones[0].call.story()
        );
        assert!(after <= 5000 && unknown == 0, "{after} {unknown}");
    }
}

/// The camera opens again when the picture comes back, and the phone may stand still for a moment then.
#[test]
fn a_stop_at_the_try_does_not_end_it() {
    let stops = (0..100).map(|k| (15 * SECOND + k * 2500 * MS, 200 * MS)).take_while(|s| s.0 < 60 * SECOND).collect();
    let plan = Plan { slow: Some((0, 15 * SECOND, 1500.0)), stops, ..Plan::new(5e6, 40 * MS) };
    let (w, all) = steps(plan, 60);
    let gap = without(&w, 20 * SECOND, 60 * SECOND);
    println!("{gap} ms without a picture from 20 s on, {all:?}, {:#?}", w.phones[0].call.story());
    assert!(gap < 5000, "{gap}");
    // All of it comes back, since the same stops are no reason to give way in the first place.
    assert!(all.last().is_some_and(|s| s.1 < 3), "{all:?}");
}

/// Opening the camera and the decoder costs a slow phone more than the pictures do after that. If the try is judged by it, none ever succeeds.
#[test]
fn what_it_costs_to_begin_is_no_reason_to_stop() {
    for (name, opens) in [
        ("0.3 s three times", vec![(100 * MS, 300 * MS), (600 * MS, 300 * MS), (1100 * MS, 300 * MS)]),
        ("0.9 s at once", vec![(200 * MS, 900 * MS)]),
        ("0.25 s five times", (0..5).map(|k| (100 * MS + k * 400 * MS, 250 * MS)).collect()),
    ] {
        // Until 20 s it stands still so often that all pictures go.
        let stops = (3..20).map(|k| (k * SECOND, 500 * MS)).collect();
        let (w, all) = steps(Plan { stops, opens, ..Plan::new(5e6, 40 * MS) }, 120);
        assert!(all.iter().any(|s| s.1 == 5), "{all:?}");
        let (gap, made) = (without(&w, 20 * SECOND, 120 * SECOND), w.sum(20 * SECOND, 120 * SECOND).made);
        println!("begins with {name}: {gap} ms without a picture from 20 s on, made {made:.2} %, {all:?}");
        println!("{:#?}", w.phones[0].call.story());
        assert!(gap < 15_000, "{gap}");
        assert!(all.last().is_some_and(|s| s.1 == 0), "{all:?}");
    }
}

/// One that is really too slow doesn't show a picture, take it away, and show it again every few seconds.
#[test]
fn a_phone_that_is_always_too_slow_does_not_swing() {
    for each in [1000.0, 2000.0, 5000.0] {
        let mut w = World::new(Plan { slow: Some((0, 300 * SECOND, each)), ..Plan::new(5e6, 40 * MS) });
        let (mut was, mut gone) = (true, vec![]);
        for t in 1..=6000 {
            w.talk(t * 50 * MS);
            let is = w.phones[1].call.other.picture;
            if was && !is && t > 20 {
                gone.push(t as f64 / 20.0);
            }
            was = is;
        }
        // With the last one a single picture takes seconds, and it needs some of them to find out.
        let (first, made) = (w.sum(3 * SECOND, 30 * SECOND).made, w.sum(30 * SECOND, 300 * SECOND).made);
        println!("{each} ms a picture: gone at {gone:?} s, made {first:.2} % in the first 30 s and {made:.2} % after");
        // And what the person with the slow phone hears.
        let at = |s: u64| {
            let p = &w.phones[0];
            p.seen.made.iter().find(|m| m.0 >= p.begun + s * SECOND).map_or((0, 0), |m| (m.1, m.2))
        };
        let ((a, b), (c, d)) = (at(30), at(299));
        let heard = (c - a) as f64 * 100.0 / (d - b) as f64;
        println!("     and {heard:.2} % of what they hear themselves");
        println!("{:#?}", w.phones[0].call.story());
        // The tries come further and further apart.
        assert!(gone.len() <= 5 && gone.windows(2).skip(2).all(|g| g[1] - g[0] > 40.0), "{gone:?}");
        assert!(made < 2.0 && heard < 4.0, "{made} {heard}");
    }
}

/// A good phone that stands still for a moment keeps its picture.
#[test]
fn a_short_hitch_costs_no_picture() {
    let good = |stops: Vec<(Time, Time)>| Plan { stops, ..Plan::new(5e6, 40 * MS) };
    let at = |s: f64, ms: u64| ((s * 1000.0) as u64 * MS, ms * MS);
    println!("{}", Sum::HEAD);
    for (name, stops, most) in [
        ("200 ms once", vec![at(20.0, 200)], 0),
        ("200 ms, every 5 s", (2..12).map(|k| at(k as f64 * 5.0, 200)).collect(), 0),
        ("400, 200, 100 ms in 1.5 s", vec![at(20.0, 400), at(20.8, 200), at(21.4, 100)], 0),
        ("one second", vec![at(20.0, 1000)], 0),
        ("40 ms, ten times a second", (200..600).map(|k| at(k as f64 / 10.0, 40)).collect(), 0),
        ("300 ms, every second for 5 s", (0..5).map(|k| at(20.0 + k as f64, 300)).collect(), 2),
    ] {
        let (w, all) = steps(good(stops), 70);
        println!("{}   steps {all:?}", w.sum(10 * SECOND, 70 * SECOND).row(name));
        assert!(all.iter().all(|s| s.1 <= most), "{name}: {all:?}");
    }
}

/// Pictures that are all late are still shown, though not each of them. A rule that left out every late one as long as a newer one was waiting made
/// the picture stand still until the phone had caught up, or for good if it never did.
#[test]
fn late_pictures_are_shown() {
    let from = 20 * SECOND;
    let mut bad = vec![];
    println!("{}", Sum::HEAD);
    for (name, slow_eyes, most, least) in [
        // It comes 400 ms late once, and is just fast enough afterward, so there is always a newer one.
        ("always late", vec![(from, from + 40 * MS, 400 * MS), (from, Time::MAX, 33 * MS)], 450, 9.0),
        ("slow for 2 s", vec![(from, from + 2 * SECOND, 100 * MS)], 250, 28.0),
        ("a bit slow for 5 s", vec![(from, from + 5 * SECOND, 45 * MS)], 250, 26.0),
    ] {
        let (w, s) = after(Plan { slow_eyes, ..Plan::new(5e6, 40 * MS) }, 60);
        println!("{}", s.row(name));
        if s.longest > most || s.each < least {
            bad.push(format!("{name}: {s:?}"));
        }
        // Afterward it is as if nothing had happened.
        let end = w.sum(30 * SECOND, 60 * SECOND);
        if end.longest > 200 || name != "always late" && end.each < 29.0 {
            bad.push(format!("{name}, afterward: {end:?}"));
        }
    }
    assert!(bad.is_empty(), "{bad:#?}");
}

/// A decoder that is too slow gets smaller pictures. Otherwise they come later and later, until all that wait are thrown away.
#[test]
fn a_slow_decoder_gets_smaller_pictures() {
    println!("{}", Sum::HEAD);
    for each in [40.0, 60.0, 200.0] {
        let (w, s) = after(Plan { decoder: Some(each), ..Plan::new(5e6, 40 * MS) }, 60);
        println!("{}", s.row(&format!("{each} ms for a picture with 1080 lines")));
        let sum = w.sum(10 * SECOND, 60 * SECOND);
        assert!(sum.longest < 700 && sum.each > 22.0 && sum.picture < 600, "{each}: {sum:?}");
    }
}

/// With hardly any room there is one picture a second, and with none the other side is told, instead of a picture that stands still.
#[test]
fn a_very_slow_network() {
    let mut bad: Vec<String> = vec![];
    println!("{}", Sum::HEAD);
    for rate in [160e3, 130e3, 110e3, 100e3] {
        for seed in 1..=3 {
            let mut w = World::new(Plan { seed, ..Plan::new(rate, 60 * MS) });
            // The longest time without a picture that the other side wasn't told about, and how often it was told something else.
            let (mut worst, mut since, mut told, mut was) = (0, 0, 0, true);
            for t in 1..=900 {
                w.talk(t * 100 * MS);
                let comes = w.phones[1].call.other.picture;
                told += u32::from(comes != was);
                let last = w.phones[1].seen.pictures.last().map_or(0, |p| p.0);
                since = if comes && was { since.max(last) } else { w.now };
                was = comes;
                worst = if t > 100 { worst.max(w.now - since) } else { 0 };
            }
            let s = w.sum(10 * SECOND, 90 * SECOND);
            let name = format!("video, {:.0} kbit/s", rate / 1000.0);
            println!("{}   {} ms without a picture or a word, told {told} times", s.row(&name), worst / MS);
            bad.extend(
                (worst > 5 * SECOND || told > 12 || s.made > 4.0)
                    .then(|| format!("{rate} {seed}: {worst} {told} {s:?}")),
            );
        }
    }
    assert!(bad.is_empty(), "{bad:#?}");
    // Hardly enough for the voice for half a minute, and back by itself.
    let mut p = Plan::new(5e6, 60 * MS);
    p.up[0].rate = vec![(0, 5e6), (20 * SECOND, 60e3), (50 * SECOND, 5e6)];
    let mut w = World::new(p);
    w.talk(45 * SECOND);
    let n = [&w.phones[0], &w.phones[1]].map(|p| (p.call.is_narrow(), p.call.other.picture));
    assert!(n[0].0 && !n[1].1, "{n:?}");
    w.talk(90 * SECOND);
    let n = [&w.phones[0], &w.phones[1]].map(|p| (p.call.is_narrow(), p.call.other.picture));
    let s = w.sum(80 * SECOND, 90 * SECOND);
    assert!(!n[0].0 && n[1].1 && s.each > 20.0, "{n:?} {s:?}");
}

/// A microphone that never gives anything doesn't take the picture along.
#[test]
fn pictures_without_a_voice() {
    let mut w = World::new(Plan { deaf: true, ..Plan::new(5e6, 40 * MS) });
    w.talk(10 * SECOND);
    let n = w.phones[1].seen.pictures.len();
    println!("{n} pictures in 10 s");
    assert!(n > 200);
}

/// An encoder that fails gives way to another codec, and the last one to a smaller size.
#[test]
fn an_encoder_that_fails() {
    let mut w = World::new(Plan { codecs: vec![Codec::Hevc, Codec::H264], ..Plan::new(5e6, 40 * MS) });
    w.talk(5 * SECOND);
    let now = w.now;
    let c = &mut w.phones[0].call;
    let mut asks = |fails: Option<(Codec, u16)>| {
        fails.into_iter().for_each(|(k, lines)| c.cannot(k, lines));
        let o = c.order(now);
        (o.codec, o.lines)
    };
    assert_eq!(asks(None), (Codec::Hevc, 1080));
    assert_eq!(asks(Some((Codec::Hevc, 1080))), (Codec::H264, 1080));
    for lines in [720, 540, 360, 270, 180, 180] {
        let last = asks(None).1;
        assert_eq!(asks(Some((Codec::H264, last))), (Codec::H264, lines));
    }
}

/// When the phone has recovered, the picture comes back by itself, and while it hasn't, the picture doesn't come and go.
#[test]
fn the_picture_comes_back() {
    for each in [30.0, 80.0, 200.0, 400.0] {
        let plan = Plan { slow: Some((10 * SECOND, 40 * SECOND, each)), ..Plan::new(5e6, 40 * MS) };
        let (w, all) = steps(plan, 200);
        let back =
            |step: u8| all.iter().rev().take_while(|s| s.1 <= step).last().map_or(0, |s| s.0.saturating_sub(40_000));
        println!(
            "{each} ms a picture for 30 s: a picture again after {} ms, all of it after {} ms, {all:?}",
            back(2),
            back(0)
        );
        assert!(all[all.len() - 1].1 == 0 && back(2) < 40_000 && back(0) < 120_000, "{all:?}");
        assert!(w.sum(190 * SECOND, 200 * SECOND).lines == 1080);
    }
    // Slow for ten minutes.
    for each in [30.0, 80.0, 200.0, 400.0] {
        let plan = Plan { slow: Some((10 * SECOND, 610 * SECOND, each)), ..Plan::new(5e6, 40 * MS) };
        let (w, all) = steps(plan, 600);
        let ups: Vec<u64> = all.windows(2).filter(|s| s[1].1 < s[0].1).map(|s| s[1].0 / 1000).collect();
        let s = w.sum(20 * SECOND, 600 * SECOND);
        println!(
            "{each} ms a picture for 10 minutes: {} changes, back up at {ups:?} s, {:.2} % made up",
            all.len() - 1,
            s.made
        );
        assert!(ups.windows(2).all(|u| u[1] - u[0] >= 14) && ups.len() < 12 && s.made < 2.0, "{all:?} {s:?}");
    }
}

/// A line that becomes much slower isn't one that somebody else fills. When it was taken for that, four times as much was sent as went through, and
/// for seconds there was neither a voice nor a picture.
#[test]
fn a_line_that_becomes_much_slower() {
    println!("{}", Sum::HEAD);
    for (to, seeds) in [(5e5, 1..=6), (3e5, 1..=6)] {
        for seed in seeds {
            let mut p = Plan { seed, ..Plan::new(3e6, 40 * MS) };
            p.up[0].rate = vec![(0, 3e6), (13 * SECOND, to)];
            let mut w = World::new(p);
            w.talk(20 * SECOND);
            let s = w.sum(10 * SECOND, 17 * SECOND);
            if s.made > 15.0 {
                println!("{}", s.row(&format!("3 Mbit/s, then {:.0} kbit/s, seed {seed}", to / 1000.0)));
            }
            assert!(s.made < 25.0, "seed {seed}: {s:?}");
        }
    }
}

#[test]
fn small_things_arrive() {
    for plan in [Plan::new(3e6, 40 * MS), Plan::new(3e6, 160 * MS).lossy(0.1, 1.0)] {
        let mut w = World::new(plan);
        w.talk(3 * SECOND);
        let now = w.now;
        assert!(w.phones[0].call.react(5, now) && w.phones[1].call.small(3, &drawing(24), now));
        w.run(SECOND);
        assert_eq!(w.phones[0].call.smalls(), [(3, drawing(24))]);
        // The second of the call is the one by the clock of who made it, and the two began a moment apart.
        assert!(matches!(w.phones[1].call.smalls()[..], [(1, ref b)] if matches!(b[..], [5, 0, 0, 0, 2 | 3])));
        assert_eq!((w.phones[0].call.came_small(), w.phones[1].call.came_small()), (1, 1));
    }
}

fn drawing(points: usize) -> Vec<u8> {
    let mut b = vec![0, 0, 1];
    b.extend((0..points).flat_map(|i| [0, i as u8, 0, i as u8]));
    b
}

/// How long the other one needs to learn that somebody hung up, with a drawing going ten times a second from both on a line that loses 5 %,
/// and without. docs/CALLS.md has the numbers. The 95th of 100 isn't compared: 5 of 100 packets with the hanging up are lost, so it falls on
/// one side or the other of that by chance.
#[test]
fn how_long_a_hang_up_takes_beside_drawings() {
    let measure = |draws: bool, delay: Time| {
        let mut all: Vec<Time> = (1..=300)
            .map(|seed| {
                let mut w = World::new(Plan { seed, ..Plan::new(3e6, delay).lossy(0.05, 1.0) });
                w.talk(2 * SECOND);
                // At any moment, also in relation to the drawings.
                let end = w.now + (seed * 7919 % 3000) * MS;
                while w.now < end {
                    if draws && w.now.is_multiple_of(100 * MS) {
                        let now = w.now;
                        for p in &mut w.phones {
                            p.call.small(3, &drawing(24), now);
                        }
                    }
                    w.step();
                }
                let from = w.now;
                w.phones[0].call.end(from);
                while !matches!(w.phones[1].call.state(), State::Over(_)) {
                    w.step();
                    assert!(w.now < from + 25 * SECOND, "seed {seed}");
                }
                (w.now - from) / MS
            })
            .collect();
        all.sort_unstable();
        let of = |part: usize| all[(all.len() - 1) * part / 100];
        [of(50), of(95), of(99), of(100)]
    };
    let mut bad = vec![];
    for delay in [40 * MS, 200 * MS] {
        let (without, with) = (measure(false, delay), measure(true, delay));
        println!(
            "{} ms: in the middle, 95 of 100, 99 of 100, longest: {without:?} without, {with:?} with drawings, in ms",
            delay / MS
        );
        if with[0] > 2 * without[0] || with[2] > 2 * without[2] {
            bad.push((delay / MS, without, with));
        }
    }
    assert!(bad.is_empty(), "{bad:?}");
}

/// Both send theirs while the pictures go on, on a good line and on one that is small and loses some.
#[test]
fn a_photo_of_both() {
    for (rate, loss) in [(5e6, 0.0), (400e3, 0.03)] {
        let mut w = World::new(Plan::new(rate, 80 * MS).lossy(loss, 1.0));
        w.talk(5 * SECOND);
        let say = |w: &mut World, i: usize, first: u8| {
            let now = w.now;
            let b = if first == 2 { vec![2, 1, 0, 9] } else { vec![first, 1] };
            assert!(w.phones[i].call.small(4, &b, now), "{first}");
            w.run(SECOND);
        };
        say(&mut w, 0, 1);
        say(&mut w, 1, 2);
        say(&mut w, 0, 4);
        say(&mut w, 1, 4);
        let photos = [vec![1; 200_000], vec![2; 150_000]];
        for (i, p) in photos.iter().enumerate() {
            let now = w.now;
            assert!(w.phones[i].call.photo_send(1, p.clone(), now));
        }
        let (from, mut got) = (w.now, [None, None]);
        while got.iter().any(Option::is_none) && w.now < from + 90 * SECOND {
            w.run(100 * MS);
            for i in 0..2 {
                if let Some(b) = w.phones[1 - i].call.photo_take() {
                    assert_eq!(b, photos[i]);
                    got[i] = Some((w.now - from) / MS);
                }
            }
        }
        println!("{rate} bit/s: after {got:?} ms");
        assert!(got.iter().all(Option::is_some), "{rate}");
    }
}
