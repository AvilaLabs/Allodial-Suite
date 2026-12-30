//! The connection that rings, over a network that forgets quiet connections without a word, as those of phones do. The times are much shorter than
//! the real ones.

use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use suite_core::crypto::BLOCK;
use suite_core::tunnel::Way;
use suite_host::calls as desk;
use suite_host::guard::Line;
use suite_messages_run::bell::Bell;

/// Lies between a program and the host.
#[derive(Default)]
struct Net {
    /// A connection that is quiet for longer, in milliseconds, goes on only in the minds of the two ends.
    forgets: AtomicU64,
    /// Nobody is let through, and those who are connected aren't told.
    dead: AtomicBool,
    /// So many connections went through it.
    made: AtomicUsize,
}

fn carry(net: Arc<Net>, mut from: TcpStream, mut to: TcpStream, last: Arc<Mutex<Instant>>, gone: Arc<AtomicBool>) {
    let mut b = [0; 4096];
    loop {
        let n = match from.read(&mut b) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let mut l = last.lock().unwrap();
        if l.elapsed() > Duration::from_millis(net.forgets.load(Relaxed)) || net.dead.load(Relaxed) {
            gone.store(true, Relaxed);
        }
        *l = Instant::now();
        drop(l);
        if !gone.load(Relaxed) && to.write_all(&b[..n]).is_err() {
            break;
        }
    }
    // Whoever hangs up isn't heard any more either.
    if !gone.load(Relaxed) && !net.dead.load(Relaxed) {
        let _ = to.shutdown(Shutdown::Both);
    }
}

fn net(to: SocketAddr) -> (Arc<Net>, SocketAddr) {
    let net = Arc::new(Net { forgets: AtomicU64::new(u64::MAX), ..Net::default() });
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let (n, at) = (net.clone(), l.local_addr().unwrap());
    std::thread::spawn(move || {
        for s in l.incoming() {
            let (s, n) = (s.unwrap(), n.clone());
            if n.dead.load(Relaxed) {
                continue;
            }
            let Ok(t) = TcpStream::connect(to) else { continue };
            n.made.fetch_add(1, Relaxed);
            let (last, gone) = (Arc::new(Mutex::new(Instant::now())), Arc::new(AtomicBool::new(false)));
            let (s2, t2) = (s.try_clone().unwrap(), t.try_clone().unwrap());
            let (n2, l2, g2) = (n.clone(), last.clone(), gone.clone());
            std::thread::spawn(move || carry(n2, s2, t2, l2, g2));
            std::thread::spawn(move || carry(n, t, s, last, gone));
        }
    });
    (net, at)
}

struct Place {
    root: PathBuf,
    at: SocketAddr,
    code: String,
}

impl Place {
    fn new(name: &str) -> Place {
        let root = std::env::temp_dir().join(format!("bell-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = l.local_addr().unwrap();
        let disk = suite_host::disk::DiskHost::open(&root).unwrap();
        let door = suite_host::guard::door(&root).unwrap();
        let code = door.way(&at.to_string()).letters();
        let calls = desk::Calls::open(UdpSocket::bind("127.0.0.1:0").unwrap()).unwrap();
        std::thread::spawn(move || suite_host::guard::serve_all(l, Arc::new(disk), Some(calls), door));
        Place { root, at, code }
    }

    /// The same host by another address.
    fn over(&self, at: SocketAddr) -> Way {
        let mut w = Way::read(&self.code).unwrap();
        w.address = at.to_string();
        w
    }

    fn ring(&self, n: u8) {
        desk::ring(&Line::new(self.over(self.at), Duration::from_secs(5)), &[n; BLOCK]).unwrap();
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

type Heard = Arc<Mutex<Vec<(u8, Instant)>>>;

fn now(b: &Bell) -> String {
    b.show(u64::MAX, Duration::ZERO)
}

/// A bell, and something in the place of the phone's alarm.
fn bell(way: Way, steps: [u16; 4]) -> (Arc<Bell>, Heard) {
    let heard = Heard::default();
    let b = Arc::new(Bell::quick(way, &[], Box::new(|_| {}), steps, 0));
    let (x, h) = (b.clone(), heard.clone());
    std::thread::spawn(move || x.run(&|all| h.lock().unwrap().extend(all.iter().map(|b| (b[0], Instant::now())))));
    let x = Arc::downgrade(&b);
    std::thread::spawn(move || {
        while let Some(b) = x.upgrade() {
            if now(&b).contains("\"due\":0") {
                b.check();
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    });
    (b, heard)
}

fn until(what: &str, seconds: u64, f: impl Fn() -> bool) -> Duration {
    let start = Instant::now();
    while !f() {
        assert!(start.elapsed() < Duration::from_secs(seconds), "waited for {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
    start.elapsed()
}

#[test]
fn no_ring_is_missed_while_it_finds_out_what_the_network_allows() {
    let p = Place::new("learns");
    let (net, at) = net(p.at);
    net.forgets.store(4500, Relaxed);
    let (b, heard) = bell(p.over(at), [1, 3, 6, 12]);
    until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
    for n in 0..5u8 {
        std::thread::sleep(Duration::from_millis(7300));
        let start = Instant::now();
        p.ring(n);
        until("the ring", 1, || heard.lock().unwrap().iter().any(|h| h.0 == n));
        assert!(start.elapsed() < Duration::from_millis(500), "{:?}", start.elapsed());
    }
    let s = now(&b);
    assert!(s.contains("\"nap\":3"), "{s}");
    // One that is always there, and a few to find out.
    let made = net.made.load(Relaxed);
    assert!(made <= 4, "{made} connections");
    b.close();
}

#[test]
fn a_connection_that_died_silently_is_noticed() {
    let p = Place::new("dies");
    let (net, at) = net(p.at);
    let (b, heard) = bell(p.over(at), [2, 2, 2, 2]);
    until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
    net.dead.store(true, Relaxed);
    p.ring(7);
    std::thread::sleep(Duration::from_millis(500));
    net.dead.store(false, Relaxed);
    // The host still has it for the one who comes back.
    let took = until("the ring", 10, || heard.lock().unwrap().iter().any(|h| h.0 == 7));
    println!("a ring into a dead connection came after {took:?}");

    // In another network there is no reason to wait.
    until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
    net.dead.store(true, Relaxed);
    p.ring(8);
    std::thread::sleep(Duration::from_millis(200));
    net.dead.store(false, Relaxed);
    b.moved([5; 8]);
    let took = until("the ring", 10, || heard.lock().unwrap().iter().any(|h| h.0 == 8));
    assert!(took < Duration::from_secs(1), "{took:?}");
    b.close();
}

#[test]
fn it_comes_back_when_the_host_does() {
    let p = Place::new("back");
    // Nobody is there yet.
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap();
    drop(l);
    let (b, heard) = bell(p.over(at), [2, 2, 2, 2]);
    until("it says so", 5, || now(&b).contains("isn't running at that address"));
    let l = TcpListener::bind(at).unwrap();
    let to = p.at;
    std::thread::spawn(move || {
        for s in l.incoming() {
            let (s, t) = (s.unwrap(), TcpStream::connect(to).unwrap());
            let (mut a, mut b) = (s.try_clone().unwrap(), t.try_clone().unwrap());
            std::thread::spawn(move || std::io::copy(&mut a, &mut b));
            let (mut a, mut b) = (t, s);
            std::thread::spawn(move || std::io::copy(&mut a, &mut b));
        }
    });
    p.ring(9);
    b.check();
    let took = until("the ring", 10, || heard.lock().unwrap().iter().any(|h| h.0 == 9));
    assert!(took < Duration::from_secs(4), "{took:?}");
    b.close();
}

/// Whoever is rung has to ask the host for a place in the call, perhaps after hours without a question. So that doesn't go over the old connection.
#[test]
fn an_old_connection_is_not_used() {
    let p = Place::new("old");
    let (net, at) = net(p.at);
    net.forgets.store(700, Relaxed);
    let line = Line::quick(p.over(at), Duration::from_secs(20), Duration::from_millis(400));
    let asks = || desk::meet(&line, &[7; 16], false).unwrap();
    asks();
    asks();
    assert_eq!(net.made.load(Relaxed), 1);
    std::thread::sleep(Duration::from_millis(1500));
    let t = Instant::now();
    asks();
    assert!(t.elapsed() < Duration::from_secs(5), "it waited for {:?}", t.elapsed());
    assert_eq!(net.made.load(Relaxed), 2);
}

/// The alarm can come at the moment in which the phone gets into another network. That one hasn't lost anything.
#[test]
fn a_network_is_not_blamed_for_the_one_before() {
    let p = Place::new("blame");
    let (net, at) = net(p.at);
    let blamed = Arc::new(AtomicUsize::new(0));
    let k = blamed.clone();
    let keep = Box::new(move |_| {
        k.fetch_add(1, Relaxed);
    });
    let b = Arc::new(Bell::quick(p.over(at), &[], keep, [2, 2, 2, 2], 0));
    let x = b.clone();
    std::thread::spawn(move || x.run(&|_| {}));
    for n in 1..=4u8 {
        until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
        net.dead.store(true, Relaxed);
        std::thread::sleep(Duration::from_millis(3200));
        net.dead.store(false, Relaxed);
        b.moved([n; 8]);
        b.check();
        until("it was cut", 5, || now(&b).contains(&format!("\"gaps\":{n}")));
    }
    until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
    assert_eq!(blamed.load(Relaxed), 0);
    b.close();
}

#[test]
fn a_connection_that_just_rang_is_not_cut() {
    let p = Place::new("alive");
    let b = Arc::new(Bell::quick(p.over(p.at), &[], Box::new(|_| {}), [4, 4, 4, 4], 0));
    let (x, looks) = (b.clone(), Arc::new(AtomicBool::new(false)));
    let l = looks.clone();
    std::thread::spawn(move || {
        x.run(&|all| {
            if !all.is_empty() {
                l.store(true, Relaxed);
                std::thread::sleep(Duration::from_millis(2900));
            }
        })
    });
    until("the host has the question", 5, || now(&b).contains("\"hears\":true"));
    std::thread::sleep(Duration::from_millis(2500));
    p.ring(3);
    until("it looks at it", 2, || looks.load(Relaxed));
    std::thread::sleep(Duration::from_millis(2700));
    // More than four seconds after the question, and less than three after the answer.
    b.check();
    std::thread::sleep(Duration::from_millis(1500));
    let s = now(&b);
    assert!(s.contains("\"gaps\":0") && s.contains("\"hears\":true"), "{s}");
    b.close();
}
