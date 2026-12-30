//! Two whole programs, a real host and real sockets, all on this computer. One calls the other, and made-up sound and pictures go both ways.

use std::net::{TcpListener, UdpSocket};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use suite_messages_run::app::App;

fn field<'a>(json: &'a str, key: &str) -> Vec<&'a str> {
    let k = format!("\"{key}\":");
    let ends = |s: &'a str| match s.strip_prefix('"') {
        Some(s) => &s[..s.find('"').unwrap()],
        None => &s[..s.find([',', '}', ']']).unwrap()],
    };
    json.match_indices(&k).map(|(i, _)| ends(&json[i + k.len()..])).collect()
}

struct One(Arc<App>);

impl One {
    fn new(root: &Path, name: &str) -> One {
        let folder = root.join(name);
        std::fs::create_dir_all(&folder).unwrap();
        One(Arc::new(App::open(&folder, [7; 32]).unwrap()))
    }

    fn call(&self, a: &[&str]) -> Result<String, String> {
        let a: Vec<Vec<u8>> = a.iter().map(|s| s.as_bytes().to_vec()).collect();
        self.0.call(&a).map(|b| String::from_utf8_lossy(&b).into_owned())
    }

    fn until(&self, a: &[&str], what: &str) -> String {
        let end = Instant::now() + Duration::from_secs(40);
        loop {
            let s = self.call(a).unwrap();
            if s.contains(what) {
                return s;
            }
            assert!(Instant::now() < end, "waited for {what} in {s}");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Waits for a call, and says that the phone rings.
    fn rings(&self) -> String {
        let s = self.state("incoming");
        self.call(&["call-rings"]).unwrap();
        s
    }

    fn state(&self, what: &str) -> String {
        self.until(&["call-state", "0", "0"], &format!("\"state\":\"{what}\""))
    }
}

/// Something that speaks, listens, films and watches until it is told to stop. It gives how many frames of the voice came, and pictures.
fn live(app: Arc<App>, stop: Arc<AtomicBool>) -> std::thread::JoinHandle<(u32, u32)> {
    std::thread::spawn(move || {
        let call = |a: &[&[u8]]| app.call(&a.iter().map(|a| a.to_vec()).collect::<Vec<_>>());
        let (start, mut said, mut taken) = (Instant::now(), 0u32, 0u32);
        let (mut heard, mut seen) = (0, 0);
        for tick in 0u32.. {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            let at = Duration::from_millis(10) * tick;
            std::thread::sleep(at.saturating_sub(start.elapsed()));
            if tick % 2 == 0 {
                let _ = call(&[b"call-say", &[said as u8; 60], b"20000"]);
                said += 1;
            }
            let mut a = call(&[b"call-hear", b"", b"", b"20000"]);
            while let Ok(b) = &a {
                if b[0] == 0 {
                    assert_eq!(b.len(), 961);
                    break;
                }
                // Whoever has turned off the microphone sends the frame that stands for silence.
                assert!(b.len() == 61 || b[1..] == [0xf8, 0xff, 0xfe]);
                heard += 1;
                a = call(&[b"call-hear", b"sound", &[1; 1920], b"20000"]);
            }
            if tick % 3 == 0 {
                if let Ok(o) = call(&[b"call-order"]) {
                    if o[0] == 1 {
                        let whole: &[u8] = if o[1] == 1 { b"1" } else { b"0" };
                        let picture = vec![taken as u8; 3000 + 9000 * usize::from(o[1])];
                        let _ = call(&[b"call-paint", b"1", whole, b"0", b"1000", &picture]);
                        taken += 1;
                    }
                }
            }
            while let Ok(p) = call(&[b"call-look", b"0", b"20000"]) {
                if p.is_empty() {
                    break;
                }
                assert!(p[11..].iter().all(|b| *b == p[11]) && p[2] == 1);
                seen += 1;
            }
        }
        (heard, seen)
    })
}

fn host(root: &Path, no_udp: bool) -> String {
    // The two sockets of a host have one port.
    let bound =
        (7640..7650).find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok().zip(UdpSocket::bind(("127.0.0.1", p)).ok()));
    let (l, u) = bound.expect("a free port");
    if no_udp {
        // Now it only hears packets that come from there.
        u.connect(("127.0.0.1", 9)).unwrap();
    }
    let disk = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    let door = suite_host::guard::door(&root.join("host")).unwrap();
    let code = door.way(&l.local_addr().unwrap().to_string()).letters();
    let calls = suite_host::calls::Calls::open(u).unwrap();
    std::thread::spawn(move || suite_host::guard::serve_all(l, Arc::new(disk), Some(calls), door));
    code
}

fn two(root: &Path, no_udp: bool) -> (One, One) {
    let _ = std::fs::remove_dir_all(root);
    let code = host(root, no_udp);
    std::fs::write(root.join("code"), &code).unwrap();
    let (a, b) = (One::new(root, "a"), One::new(root, "b"));
    for (one, person, name) in [(&a, "0", "Ana"), (&b, "1", "Ben")] {
        one.call(&["setup", person, &code, "1", name]).unwrap();
        for _ in 0..3 {
            one.call(&["approve"]).unwrap();
        }
        one.0.call(&[b"call-can".to_vec(), vec![1, 4, 56, 4, 56]]).unwrap();
    }
    a.call(&["invite", "Ben"]).unwrap();
    let letters = field(&a.call(&["state"]).unwrap(), "letters")[0].to_string();
    b.call(&["accept", &letters, "Ana"]).unwrap();
    for o in [&a, &b] {
        o.until(&["state"], "\"standing\":\"connected\",");
    }
    a.until(&["state"], "\"their_name\":\"Ben\"");
    b.until(&["state"], "\"their_name\":\"Ana\"");
    (a, b)
}

/// Where no UDP comes through, a call takes a moment longer to begin and goes over a connection like all else.
#[test]
fn without_udp() {
    let root = std::env::temp_dir().join(format!("call-tcp-{}", std::process::id()));
    let (a, b) = two(&root, true);
    a.call(&["call-start", "1", "1"]).unwrap();
    b.rings();
    a.state("rings");
    b.call(&["call-picture", "1", "0"]).unwrap();
    b.call(&["call-answer"]).unwrap();
    a.state("talking");
    let stop = Arc::new(AtomicBool::new(false));
    let both = [&a, &b].map(|o| live(o.0.clone(), stop.clone()));
    std::thread::sleep(Duration::from_secs(3));
    stop.store(true, Ordering::Relaxed);
    let [x, y] = both.map(|l| l.join().unwrap());
    println!("{x:?} and {y:?} frames of the voice and pictures in 3 s, {}", a.call(&["call-numbers"]).unwrap());
    assert!(x.0 > 120 && y.0 > 120 && x.1 > 50 && y.1 == 0);
    b.call(&["call-end"]).unwrap();
    a.state("over");
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// Somebody who only sends back what comes: whoever calls sees and hears themselves, picture for picture.
#[test]
fn what_comes_goes_back() {
    let root = std::env::temp_dir().join(format!("call-echo-{}", std::process::id()));
    let (a, b) = two(&root, false);
    suite_messages_run::echo::open(b.0.clone(), true, &[1]).unwrap();
    a.call(&["call-start", "1", "1"]).unwrap();
    a.call(&["call-picture", "1", "3"]).unwrap();
    a.state("talking");
    let stop = Arc::new(AtomicBool::new(false));
    let one = live(a.0.clone(), stop.clone());
    // It holds its phone as the other one does.
    a.until(&["call-state", "0", "0"], "\"their_turn\":3");
    std::thread::sleep(Duration::from_secs(6));
    stop.store(true, Ordering::Relaxed);
    let (heard, seen) = one.join().unwrap();
    println!(
        "{heard} frames of the voice and {seen} pictures came back in 6 s, {}",
        a.call(&["call-numbers"]).unwrap()
    );
    assert!(heard > 200 && seen > 100, "{heard} {seen}");
    a.call(&["call-end"]).unwrap();
    a.state("over");
    a.call(&["call-seen"]).unwrap();
    // It is ready for the next one by itself.
    std::thread::sleep(Duration::from_secs(1));
    a.call(&["call-start", "1", "1"]).unwrap();
    a.state("talking");
    a.call(&["call-end"]).unwrap();
    a.state("over");
    std::thread::sleep(Duration::from_millis(500));
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn two_people_call_each_other() {
    let root = std::env::temp_dir().join(format!("call-{}", std::process::id()));
    let (a, b) = two(&root, false);

    // A call is answered, and both hear and see each other.
    let start = Instant::now();
    a.call(&["call-start", "1", "1"]).unwrap();
    assert!(a.call(&["call-start", "1", "1"]).is_err());
    let s = b.state("incoming");
    println!("rang after {:?}", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(1), "{:?}", start.elapsed());
    // Their program knows of the call, and as long as the phone doesn't say that it rings, nobody claims it.
    let s2 = a.until(&["call-state", "0", "0"], "\"reached\":true");
    assert!(s2.contains("\"state\":\"calling\"") && s2.contains("\"rang\":false"), "{s2}");
    b.call(&["call-rings"]).unwrap();
    assert!(s.contains("\"video\":true") && s.contains("\"name\":\"Ana\""), "{s}");
    a.state("rings");
    let start = Instant::now();
    for o in [&a, &b] {
        o.call(&["call-picture", "1", "1"]).unwrap();
    }
    b.call(&["call-answer"]).unwrap();
    a.state("talking");
    println!("answered after {:?}", start.elapsed());
    let stop = Arc::new(AtomicBool::new(false));
    let both = [&a, &b].map(|o| live(o.0.clone(), stop.clone()));
    std::thread::sleep(Duration::from_secs(3));
    b.call(&["call-mute", "1"]).unwrap();
    // Another network under it, which on this computer is only another socket.
    a.call(&["call-moved"]).unwrap();
    let s = a.until(&["call-state", "0", "0"], "\"their_muted\":true");
    assert!(s.contains("\"their_picture\":true") && s.contains("\"their_turn\":1"), "{s}");
    // Nobody has checked the other one, so it stays with the host.
    assert!(s.contains("\"direct\":false"), "{s}");
    std::thread::sleep(Duration::from_secs(2));
    println!("{}", a.call(&["call-numbers"]).unwrap());
    stop.store(true, Ordering::Relaxed);
    for l in both {
        let (heard, seen) = l.join().unwrap();
        println!("{heard} frames of the voice and {seen} pictures in 5 s");
        assert!(heard > 180 && seen > 60, "{heard} {seen}");
    }
    a.call(&["call-end"]).unwrap();
    assert!(b.state("over").contains("\"why\":\"talked\""));
    for o in [&a, &b] {
        o.until(&["talk", "1"], "\"text\":\"Video call, 0:0");
        o.call(&["call-seen"]).unwrap();
        assert!(!o.call(&["call-state", "0", "0"]).unwrap().contains("state"));
    }

    // Declined, given up, and both at once.
    a.call(&["call-start", "1", "0"]).unwrap();
    b.state("incoming");
    b.call(&["call-end"]).unwrap();
    assert!(a.state("over").contains("\"why\":\"declined\""));
    a.until(&["talk", "1"], "They declined your call");
    b.until(&["talk", "1"], "You declined their call");
    std::thread::sleep(Duration::from_secs(3));
    b.call(&["call-seen"]).unwrap();
    // It didn't ring there, for whatever reason.
    a.call(&["call-start", "1", "0"]).unwrap();
    b.state("incoming");
    a.call(&["call-end"]).unwrap();
    a.until(&["talk", "1"], "The call didn't get through");
    b.state("over");
    std::thread::sleep(Duration::from_secs(3));
    b.call(&["call-seen"]).unwrap();
    a.call(&["call-start", "1", "0"]).unwrap();
    b.rings();
    a.state("rings");
    a.call(&["call-end"]).unwrap();
    assert!(b.state("over").contains("\"why\":\"missed\""));
    b.until(&["talk", "1"], "\"text\":\"Missed call\"");
    a.until(&["talk", "1"], "\"text\":\"No answer\"");
    std::thread::sleep(Duration::from_secs(3));
    b.call(&["call-seen"]).unwrap();
    a.call(&["call-start", "1", "0"]).unwrap();
    b.call(&["call-start", "1", "0"]).unwrap();
    a.state("talking");
    b.state("talking");
    assert_eq!(field(&a.state("talking"), "id"), field(&b.state("talking"), "id"));
    b.call(&["call-end"]).unwrap();
    a.state("over");

    // Somebody hangs up at once and calls again, and that isn't taken for a second caller.
    std::thread::sleep(Duration::from_secs(3));
    for _ in 0..3 {
        a.call(&["call-start", "1", "0"]).unwrap();
        std::thread::sleep(Duration::from_millis(60));
        a.call(&["call-end"]).unwrap();
        a.state("over");
    }
    a.call(&["call-start", "1", "0"]).unwrap();
    // One of the first may still ring here for a moment, and the app says of each that it rings.
    let end = Instant::now() + Duration::from_secs(20);
    while !a.call(&["call-state", "0", "0"]).unwrap().contains("\"state\":\"rings\"") {
        assert!(Instant::now() < end, "it doesn't ring");
        let _ = b.call(&["call-rings"]);
        std::thread::sleep(Duration::from_millis(50));
    }
    a.call(&["call-end"]).unwrap();
    b.state("over");

    // Both have checked each other and would go directly, but this computer's own address is none for that. So the call stays with the host.
    a.call(&["compared", "1", "1"]).unwrap();
    b.call(&["compared", "1", "1"]).unwrap();
    std::thread::sleep(Duration::from_secs(3));
    a.call(&["call-start", "1", "0"]).unwrap();
    b.state("incoming");
    // They want to call at this moment, too. That is an answer.
    b.call(&["call-start", "1", "0"]).unwrap();
    a.state("talking");
    std::thread::sleep(Duration::from_secs(1));
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// The phone lets the host ring it, to see whether that works. Nobody else notices.
#[test]
fn trying_whether_it_rings() {
    let root = std::env::temp_dir().join(format!("call-try-{}", std::process::id()));
    let (a, b) = two(&root, false);
    a.until(&["call-bell", "0", "0"], "\"hears\":true");
    let start = Instant::now();
    a.call(&["call-try", "2"]).unwrap();
    assert!(!a.call(&["call-state", "0", "0"]).unwrap().contains("state"));
    let s = a.state("incoming");
    assert!(start.elapsed() > Duration::from_millis(1900) && s.contains("\"trial\":true"), "{s}");
    a.call(&["call-rings"]).unwrap();
    a.call(&["call-answer"]).unwrap();
    assert!(a.state("over").contains("\"why\":\"talked\""));
    a.call(&["call-seen"]).unwrap();
    assert!(!a.call(&["call-state", "0", "0"]).unwrap().contains("state"));
    assert!(!b.call(&["call-state", "0", "0"]).unwrap().contains("state"));

    // A real one goes first.
    std::thread::sleep(Duration::from_secs(2));
    a.call(&["call-try", "1"]).unwrap();
    a.state("incoming");
    b.call(&["call-start", "1", "0"]).unwrap();
    let s = a.until(&["call-state", "0", "0"], "\"name\":\"Ben\"");
    assert!(!s.contains("trial"), "{s}");
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// A phone that nobody looks at stands still, and does one turn when it is asked.
#[test]
fn a_phone_that_rests() {
    let root = std::env::temp_dir().join(format!("call-rest-{}", std::process::id()));
    let (a, b) = two(&root, false);
    let turns = || field(&b.call(&["state"]).unwrap(), "turns")[0].parse::<u64>().unwrap();
    b.call(&["asleep", "1"]).unwrap();
    assert!(b.call(&["rested", "30000"]).unwrap().contains("true"));
    a.call(&["quiet", "1"]).unwrap();
    let before = turns();
    a.call(&["write", "1", "Are you there?", "", "0", "0"]).unwrap();
    std::thread::sleep(Duration::from_secs(6));
    assert_eq!(turns(), before);
    assert!(!b.call(&["talk", "1"]).unwrap().contains("Are you there?"));
    // It still rings.
    a.call(&["call-start", "1", "0"]).unwrap();
    b.rings();
    b.call(&["call-end"]).unwrap();
    b.call(&["turn"]).unwrap();
    assert!(b.call(&["rested", "30000"]).unwrap().contains("true"));
    assert!(b.call(&["talk", "1"]).unwrap().contains("Are you there?"));
    // And when somebody looks, it goes on by itself.
    b.call(&["asleep", "0"]).unwrap();
    let before = turns();
    std::thread::sleep(Duration::from_secs(3));
    assert!(turns() > before + 2);
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// What anybody on the host hears of the bell.
fn listen(root: &Path) -> impl Fn() -> usize {
    let way = suite_core::tunnel::Way::read(&std::fs::read_to_string(root.join("code")).unwrap()).unwrap();
    let rung = Arc::new(std::sync::Mutex::new(vec![]));
    let all = rung.clone();
    std::thread::spawn(move || {
        let (line, mut since) = (suite_host::guard::Line::new(way, Duration::from_secs(60)), 0);
        while let Ok((last, blocks)) = suite_host::calls::wait(&line, since, 60, 20, || ()) {
            since = last;
            assert!(blocks.iter().all(|b| b.len() == 1024));
            all.lock().unwrap().extend(blocks);
        }
    });
    move || rung.lock().unwrap().len()
}

/// A phone that sleeps shows a message at once, without a word to the host. A call right after it isn't held up.
#[test]
fn a_message_at_once() {
    let root = std::env::temp_dir().join(format!("call-message-{}", std::process::id()));
    let (a, b) = two(&root, false);
    let rung = listen(&root);
    let turns = || field(&b.call(&["state"]).unwrap(), "turns")[0].parse::<u64>().unwrap();
    b.call(&["asleep", "1"]).unwrap();
    assert!(b.call(&["rested", "30000"]).unwrap().contains("true"));
    let before = turns();
    let start = Instant::now();
    a.call(&["write", "1", "Are you there?", "", "0", "0"]).unwrap();
    b.until(&["talk", "1"], "Are you there?");
    println!("it took {:?}", start.elapsed());
    // They were heard within the last minute, so for ten seconds they may be awake and answer through the lane. After that it rings.
    assert!(start.elapsed() < Duration::from_secs(15), "{:?}", start.elapsed());
    for i in 0..5 {
        a.call(&["write", "1", &format!("Number {i}"), "", "0", "0"]).unwrap();
        std::thread::sleep(Duration::from_millis(300));
    }
    let start = Instant::now();
    a.call(&["call-start", "1", "0"]).unwrap();
    b.rings();
    println!("it rang after {:?}", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(5));
    b.call(&["call-end"]).unwrap();
    b.state("over");
    b.until(&["talk", "1"], "Number 4");
    // One for the first message, one for the others, and one for the call. The host may have rung for nobody meanwhile.
    // Whoever listens here may hear the last one a moment after the phone that it is for.
    let end = Instant::now() + Duration::from_secs(5);
    while rung() < 3 && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!((3..=4).contains(&rung()), "{}", rung());
    assert_eq!(turns(), before);
    // Nobody has heard them for more than a minute now, and then it rings at once.
    std::thread::sleep(Duration::from_secs(61));
    let start = Instant::now();
    a.call(&["write", "1", "Still there?", "", "0", "0"]).unwrap();
    b.until(&["talk", "1"], "Still there?");
    println!("after a minute it took {:?}", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(3), "{:?}", start.elapsed());
    assert_eq!(turns(), before);
    // A long one is only announced.
    std::thread::sleep(Duration::from_secs(31));
    a.call(&["write", "1", &"long ".repeat(800), "", "0", "0"]).unwrap();
    b.until(&["state"], "\"coming\":true");
    // It is in several blocks, and the last one may not be there when the phone looks for the first time.
    for _ in 0..10 {
        b.call(&["turn"]).unwrap();
        b.call(&["rested", "5000"]).unwrap();
        if b.call(&["talk", "1"]).unwrap().contains("long long") {
            break;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    assert!(b.call(&["talk", "1"]).unwrap().contains("long long"));
    assert!(!b.call(&["state"]).unwrap().contains("\"coming\":true"));
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// If one of the two doesn't want it, nothing rings for a message in either direction.
#[test]
fn now_and_then_nothing_rings() {
    let root = std::env::temp_dir().join(format!("call-quiet-{}", std::process::id()));
    let (a, b) = two(&root, false);
    b.call(&["quiet", "1"]).unwrap();
    // Until the other one knows it.
    std::thread::sleep(Duration::from_secs(8));
    let rung = listen(&root);
    // The host rings for nobody now and then, so one of these times may not count.
    let silent = (0..3).any(|i| {
        let before = rung();
        for x in [&a, &b] {
            x.call(&["write", "1", &format!("Time {i}"), "", "0", "0"]).unwrap();
        }
        for x in [&a, &b] {
            let both = || x.call(&["talk", "1"]).unwrap().matches(&format!("\"Time {i}\"")).count() == 2;
            let end = Instant::now() + Duration::from_secs(40);
            while !both() {
                assert!(Instant::now() < end);
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        std::thread::sleep(Duration::from_secs(32));
        rung() == before
    });
    assert!(silent);
    a.0.stop();
    b.0.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// A second person calls while two are talking. One of the two calls waits, they change places, and in the end the first one goes on.
#[test]
fn a_second_call() {
    let root = std::env::temp_dir().join(format!("second-{}", std::process::id()));
    let (a, b) = two(&root, false);
    let c = One::new(&root, "c");
    let code = std::fs::read_to_string(root.join("code")).unwrap();
    c.call(&["setup", "2", &code, "1", "Cem"]).unwrap();
    for _ in 0..3 {
        c.call(&["approve"]).unwrap();
    }
    c.call(&["invite", "Ben"]).unwrap();
    let letters = field(&c.call(&["state"]).unwrap(), "letters")[0].to_string();
    b.call(&["accept", &letters, "Cem"]).unwrap();
    for o in [&b, &c] {
        let end = Instant::now() + Duration::from_secs(40);
        let all = if std::ptr::eq(o, &b) { 2 } else { 1 };
        while o.call(&["state"]).unwrap().matches("\"standing\":\"connected\",").count() < all {
            assert!(Instant::now() < end, "they don't get to know each other");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    let now = |o: &One, what: &str| o.until(&["call-state", "0", "0"], what);

    a.call(&["call-start", "1", "0"]).unwrap();
    b.rings();
    b.call(&["call-answer"]).unwrap();
    a.state("talking");
    b.state("talking");
    b.call(&["call-mute", "1"]).unwrap();
    // The second one rings beside the first and doesn't disturb it.
    c.call(&["call-start", "1", "1"]).unwrap();
    let s = now(&b, "\"side\":{\"state\":\"incoming\"");
    assert!(
        s.starts_with("{\"version\"") && field(&s, "state")[0] == "talking" && s.contains("\"name\":\"Cem\""),
        "{s}"
    );
    b.call(&["call-rings"]).unwrap();
    c.state("rings");
    b.call(&["call-swap"]).unwrap();
    c.state("talking");
    now(&a, "\"their_held\":true");
    // Whoever had turned off the microphone isn't heard in the other call either.
    now(&c, "\"their_muted\":true");
    let s = now(&b, "\"side\":{\"state\":\"talking\"");
    assert_eq!(field(&s, "name"), ["Cem", "Ana"]);
    b.call(&["call-swap"]).unwrap();
    now(&a, "\"their_held\":false");
    now(&c, "\"their_held\":true");
    // The one in front hangs up, and the one that waited goes on by itself.
    a.call(&["call-end"]).unwrap();
    b.state("over");
    b.call(&["call-seen"]).unwrap();
    now(&c, "\"their_held\":false");
    let s = b.state("talking");
    assert!(s.contains("\"name\":\"Cem\"") && !s.contains("side"), "{s}");
    // Ben calls Ana, and Cem waits. Then Cem gives up waiting.
    std::thread::sleep(Duration::from_secs(3));
    let _ = a.call(&["call-seen"]);
    b.call(&["call-start", "1", "0"]).unwrap();
    now(&c, "\"their_held\":true");
    a.rings();
    a.call(&["call-answer"]).unwrap();
    b.state("talking");
    c.call(&["call-end"]).unwrap();
    now(&b, "\"gone\":false,\"held\":false,\"their_held\":false,\"sound\"");
    let end = Instant::now() + Duration::from_secs(20);
    while b.call(&["call-state", "0", "0"]).unwrap().contains("side") {
        assert!(Instant::now() < end, "the second call stays");
        std::thread::sleep(Duration::from_millis(20));
    }
    // One is ended by answering the other.
    c.call(&["call-seen"]).unwrap();
    c.call(&["call-start", "1", "0"]).unwrap();
    now(&b, "\"side\":{\"state\":\"incoming\"");
    b.call(&["call-swap", "1"]).unwrap();
    assert!(a.state("over").contains("\"why\":\"talked\""));
    c.state("talking");
    let all = b.call(&["calls"]).unwrap();
    assert_eq!(field(&all, "id").len(), 4, "{all}");
    for o in [&a, &b, &c] {
        o.0.stop();
    }
    std::fs::remove_dir_all(&root).unwrap();
}
