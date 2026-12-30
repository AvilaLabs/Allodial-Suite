//! Meetings over real connections, with made-up browsers.
#![cfg(unix)]

use std::collections::HashMap;
use std::io::{BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use suite_core::crypto::sha256;
use suite_host::meet::{serve, Rooms};

const ROOM: [u8; 16] = [1; 16];
const WORD: [u8; 32] = [2; 32];

struct Place {
    at: std::net::SocketAddr,
    rooms: Arc<Rooms>,
    bytes: Arc<AtomicU64>,
    more: Arc<AtomicBool>,
}

fn place(free: bool) -> Place {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let (at, rooms) = (l.local_addr().unwrap(), Arc::new(Rooms::default()));
    let (bytes, more) = (Arc::new(AtomicU64::new(0)), Arc::new(AtomicBool::new(true)));
    let (b, m) = (bytes.clone(), more.clone());
    let count = Arc::new(move |n| {
        b.fetch_add(n, Relaxed);
        m.load(Relaxed)
    });
    assert!(rooms.open([9; 32], ROOM, sha256(&WORD), free, count));
    let r = rooms.clone();
    std::thread::spawn(move || serve(l, r, Arc::new(|_| None)));
    Place { at, rooms, bytes, more }
}

/// Reads all the time, and says what has arrived.
struct Browser {
    out: Mutex<TcpStream>,
    heard: Mutex<Vec<(Instant, Vec<u8>)>>,
    /// Bytes in a second that it can take. 0 is no limit.
    pace: AtomicU64,
    over: AtomicBool,
}

fn message(b: &[u8]) -> Vec<u8> {
    let mut m = match b.len() {
        n @ 0..126 => vec![0x82, 0x80 | n as u8],
        n @ 126..65536 => [&[0x82, 0xfe][..], &(n as u16).to_be_bytes()].concat(),
        n => [&[0x82, 0xff][..], &(n as u64).to_be_bytes()].concat(),
    };
    m.extend([0; 4]);
    m.extend(b);
    m
}

impl Browser {
    fn new(at: std::net::SocketAddr, again: u8, word: &[u8]) -> Arc<Browser> {
        let mut s = TcpStream::connect(at).unwrap();
        s.set_nodelay(true).unwrap();
        let ask = "GET /meet/line HTTP/1.1\r\nHost: here\r\nOrigin: https://here\r\nSec-WebSocket-Key: a\r\n\r\n";
        s.write_all(ask.as_bytes()).unwrap();
        let mut r = BufReader::new(s.try_clone().unwrap());
        let mut head = vec![];
        while !head.ends_with(b"\r\n\r\n") {
            let mut b = [0];
            r.read_exact(&mut b).unwrap();
            head.push(b[0]);
        }
        assert!(head.starts_with(b"HTTP/1.1 101"));
        let b = Browser { out: s.into(), heard: Default::default(), pace: 0.into(), over: false.into() };
        let b = Arc::new(b);
        b.send(&[&[0][..], &ROOM, &[again; 16], word].concat());
        let me = b.clone();
        std::thread::spawn(move || {
            let (mut all, mut told) = (0u64, Instant::now());
            while let Some(m) = Browser::read(&mut r) {
                all += m.len() as u64;
                let pace = me.pace.load(Relaxed);
                if pace > 0 {
                    std::thread::sleep(Duration::from_secs_f64(m.len() as f64 / pace as f64));
                }
                me.heard.lock().unwrap().push((Instant::now(), m));
                if told.elapsed() > Duration::from_millis(50) || all < 10_000 {
                    told = Instant::now();
                    me.send(&[&[5][..], &all.to_be_bytes()].concat());
                }
            }
            me.over.store(true, Relaxed);
        });
        b
    }

    fn read(r: &mut impl Read) -> Option<Vec<u8>> {
        let mut h = [0; 2];
        r.read_exact(&mut h).ok().filter(|_| h[0] == 0x82)?;
        let mut len = h[1] as usize;
        if len == 126 {
            let mut b = [0; 2];
            r.read_exact(&mut b).ok()?;
            len = u16::from_be_bytes(b) as usize;
        }
        assert!(len <= 40_000, "never one long message");
        let mut b = vec![0; len];
        r.read_exact(&mut b).ok()?;
        Some(b)
    }

    fn send(&self, b: &[u8]) {
        let _ = self.out.lock().unwrap().write_all(&message(b));
    }

    fn picture(&self, stream: u8, flags: u8, bytes: &[u8]) {
        let n = bytes.chunks(16 * 1024).count();
        for (i, part) in bytes.chunks(16 * 1024).enumerate() {
            self.send(&[&[2, stream, flags, (i + 1 == n) as u8], part].concat());
        }
    }

    fn has(&self, f: impl Fn(&[u8]) -> bool) -> bool {
        self.heard.lock().unwrap().iter().any(|m| f(&m.1))
    }

    fn until(&self, what: &str, f: impl Fn(&[u8]) -> bool) {
        let start = Instant::now();
        while !self.has(&f) {
            assert!(start.elapsed() < Duration::from_secs(8), "{what}: {:?}", self.short());
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn short(&self) -> Vec<Vec<u8>> {
        self.heard.lock().unwrap().iter().map(|m| m.1.iter().take(6).copied().collect()).collect()
    }

    fn forget(&self) {
        self.heard.lock().unwrap().clear();
    }

    /// The whole pictures that came: from whom, stream, flags, bytes.
    fn pictures(&self) -> Vec<(Instant, u8, u8, u8, Vec<u8>)> {
        let (mut parts, mut out) = (HashMap::<(u8, u8), Vec<u8>>::new(), vec![]);
        for (at, m) in &*self.heard.lock().unwrap() {
            let [2, from, stream, flags, part, bytes @ ..] = &m[..] else { continue };
            let p = parts.entry((*from, *stream)).or_default();
            if part & 1 == 1 {
                p.clear();
            }
            p.extend(bytes);
            if part & 2 == 2 {
                out.push((*at, *from, *stream, *flags, std::mem::take(p)));
            }
        }
        out
    }
}

#[test]
fn coming_in() {
    let p = place(false);
    let lead = Browser::new(p.at, 1, &WORD);
    lead.until("who leads has a seat at once", |m| m == [0, 0]);
    let sam = Browser::new(p.at, 2, b"");
    sam.until("they wait, and know only who leads", |m| m == [0, 100, 0, 0]);
    let ann = Browser::new(p.at, 3, &[7; 32]);
    ann.until("a wrong word leads nothing", |m| m == [0, 101, 0, 0]);
    lead.until("who leads hears of both", |m| m == [4, 101, 1]);
    sam.send(&[&[1, 0][..], b"I am Sam"].concat());
    lead.until("a knock", |m| m == [&[1, 100][..], b"I am Sam"].concat());
    // Who waits gets nowhere else.
    sam.send(&[1, 101, 9]);
    sam.send(&[4, 100, 5]);
    sam.send(&[2, 0, 0, 1, 9]);
    lead.send(&[&[1, 100][..], b"the list"].concat());
    lead.send(&[4, 100, 1]);
    sam.until("in", |m| m == [0, 1, 0, 0]);
    lead.until("the new number", |m| m == [4, 100, 4, 1]);
    sam.picture(0, 0, b"number 0001 voice");
    sam.picture(0, 0, b"number 0001 again");
    lead.until("a voice", |m| m == [&[2, 1, 0, 0, 3][..], b"number 0001 voice"].concat());
    assert!(!lead.has(|m| m.ends_with(b"again")), "each voice once");
    std::thread::sleep(Duration::from_millis(100));
    assert!(!ann.has(|m| m[0] != 0), "who waits hears nothing: {:?}", ann.short());
    assert!(!lead.has(|m| m[0] == 2 && m[1] == 100));
    // The connection breaks, and the seat stays.
    sam.out.lock().unwrap().shutdown(std::net::Shutdown::Both).unwrap();
    lead.until("away", |m| m == [4, 1, 2]);
    let sam = Browser::new(p.at, 2, b"");
    sam.until("the same seat", |m| m == [0, 1, 0, 0]);
    lead.until("back", |m| m == [4, 1, 3]);
    // Sent away, and gone by themselves.
    lead.send(&[4, 1, 255]);
    sam.until("they are told", |m| m == [5, 2]);
    lead.until("went", |m| m == [4, 1, 0]);
    ann.send(&[7]);
    lead.until("went too", |m| m == [4, 101, 0]);
    // There is no such meeting, and nobody has more than two.
    assert!(p.rooms.open([9; 32], [2; 16], [0; 32], true, Arc::new(|_| true)));
    assert!(!p.rooms.open([8; 32], [2; 16], [1; 32], true, Arc::new(|_| true)), "somebody else has that one");
    assert!(p.rooms.open([9; 32], [3; 16], [0; 32], true, Arc::new(|_| true)), "an empty one makes room");
}

#[test]
fn with_the_free_link() {
    let p = place(true);
    let all: Vec<_> = (0..10).map(|i| Browser::new(p.at, i, b"")).collect();
    for b in &all {
        b.until("a seat", |m| m[0] == 0 && m[1] < 10);
    }
    let more = Browser::new(p.at, 20, b"");
    more.until("it is full", |m| m == [5, 3]);
    let start = Instant::now();
    while !more.over.load(Relaxed) {
        assert!(start.elapsed() < Duration::from_secs(3));
        std::thread::sleep(Duration::from_millis(5));
    }
    // Leading can be shown later, too.
    all[3].send(&[4, 1, 255]);
    all[3].send(&[&[8][..], &WORD].concat());
    std::thread::sleep(Duration::from_millis(100));
    assert!(!all.iter().any(|b| b.has(|m| m == [5, 2])));
    let him = all.iter().find(|b| b.has(|m| m[..2] == [0, 9])).unwrap();
    all[3].send(&[4, 9, 255]);
    him.until("sent away", |m| m == [5, 2]);
}

#[test]
fn only_what_is_wanted() {
    let p = place(true);
    let (a, b) = (Browser::new(p.at, 1, b""), Browser::new(p.at, 2, b""));
    a.until("a", |m| m[0] == 0);
    b.until("b", |m| m[0] == 0);
    let of = |x: &Browser| x.heard.lock().unwrap().iter().find(|m| m.1[0] == 0).unwrap().1[1];
    let (na, nb) = (of(&a), of(&b));
    a.picture(1, 1, &[5; 100]);
    b.send(&[3, na, 1, nb, 1]);
    a.until("somebody wants it", |m| m == [3, 1, 1]);
    a.until("and from the beginning", |m| m == [3, 1, 2]);
    a.picture(1, 0, &[6; 100]);
    a.picture(1, 1, &[7; 20_000]);
    a.picture(1, 0, &[8; 100]);
    b.until("the last", |m| m.len() > 5 && m[0] == 2 && m[5] == 8);
    let got: Vec<_> = b.pictures().into_iter().map(|p| (p.1, p.2, p.3, p.4.len(), p.4[0])).collect();
    assert_eq!(got, [(na, 1, 1, 20_000, 7), (na, 1, 0, 100, 8)], "nothing before the first whole one");
    b.send(&[3]);
    a.until("nobody any more", |m| m == [3, 1, 0]);
    b.forget();
    a.picture(1, 1, &[9; 100]);
    a.picture(4, 0, b"words");
    b.until("words come always", |m| m.ends_with(b"words"));
    assert!(b.pictures().iter().all(|p| p.2 == 4));
    // Nobody can fill the memory.
    for _ in 0..70 {
        b.send(&[&[2, 1, 0, 0][..], &[0; 16 * 1024]].concat());
    }
    let start = Instant::now();
    while !b.over.load(Relaxed) {
        assert!(start.elapsed() < Duration::from_secs(3));
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// One of five has a slow line. They keep the voices, get fewer pictures, and nobody else notices.
#[test]
fn somebody_with_a_slow_line() {
    let p = place(true);
    let all: Vec<_> = (0..5).map(|i| Browser::new(p.at, i, b"")).collect();
    let mut seats = vec![];
    for b in &all {
        b.until("a seat", |m| m[0] == 0);
        seats.push(b.heard.lock().unwrap()[0].1[1]);
    }
    for b in &all {
        let wants: Vec<u8> = seats.iter().flat_map(|s| [*s, 1]).chain([seats[0], 2]).collect();
        b.send(&[&[3][..], &wants].concat());
    }
    std::thread::sleep(Duration::from_millis(200));
    all.iter().for_each(|b| b.forget());
    // 600 kbit/s, where 4 voices, 4 small ones and a big one are about 2 Mbit/s.
    all[4].pace.store(75_000, Relaxed);
    let start = Instant::now();
    let stamp = |n: usize, len: usize| {
        let mut b = vec![0; len];
        b[..8].copy_from_slice(&(start.elapsed().as_micros() as u64).to_be_bytes());
        b[8..12].copy_from_slice(&(n as u32).to_be_bytes());
        b
    };
    let mut whole = vec![vec![true; 3]; 5];
    let mut seen = [0; 5];
    for n in 0..400 {
        for (i, b) in all.iter().enumerate() {
            b.picture(0, 0, &stamp(n, 80));
            // As a page does it: a whole picture when it is asked for one.
            for m in b.heard.lock().unwrap().iter().skip(seen[i]) {
                if let [3, s, 2] = m.1[..] {
                    whole[i][s as usize] = true;
                }
            }
            seen[i] = b.heard.lock().unwrap().len();
            let mut send = |s: u8, len: usize, spare: bool| {
                let first = std::mem::take(&mut whole[i][s as usize]);
                let flags = if first { 1 } else { 2 * spare as u8 };
                b.picture(s, flags, &stamp(n, if first { len * 6 } else { len }));
            };
            if n % 4 == 0 {
                send(1, 1200, n % 8 == 4);
            }
            if i == 0 && n % 2 == 0 {
                send(2, 5000, n % 4 == 2);
            }
        }
        let until = start + Duration::from_millis(20 * (n as u64 + 1));
        std::thread::sleep(until.saturating_duration_since(Instant::now()));
    }
    std::thread::sleep(Duration::from_millis(1500));
    for (i, b) in all.iter().enumerate() {
        let late = |stream: u8| {
            let of = |p: &(Instant, u8, u8, u8, Vec<u8>)| {
                let sent = u64::from_be_bytes(p.4[..8].try_into().unwrap());
                ((p.0 - start).as_micros() as u64).saturating_sub(sent) / 1000
            };
            let mut l: Vec<u64> = b.pictures().iter().filter(|p| p.2 == stream).map(of).collect();
            l.sort();
            l
        };
        let (voice, small, big) = (late(0), late(1), late(2));
        let at = |l: &[u64], part: usize| l.get((l.len() * part / 100).min(l.len().saturating_sub(1))).copied();
        println!(
            "{i}: voice {} {:?} {:?} ms, small {} {:?} {:?}, big {} {:?} {:?}",
            voice.len(),
            at(&voice, 50),
            at(&voice, 99),
            small.len(),
            at(&small, 50),
            at(&small, 99),
            big.len(),
            at(&big, 50),
            at(&big, 99)
        );
        assert!(voice.len() >= 4 * 395, "{i}: the voices are all there, {}", voice.len());
        assert!(at(&voice, 99) < Some(if i == 4 { 700 } else { 150 }), "{i}: and on time");
        if i == 4 {
            assert!(small.len() + big.len() < 480, "it is less");
            assert!(at(&small, 90) < Some(1500), "and what comes isn't old");
        } else {
            assert!(small.len() >= 380, "{i}: all small ones");
            assert!(i == 0 || big.len() >= 190, "{i}: and the big one");
        }
    }
    assert!(p.bytes.load(Relaxed) > 1 << 20, "it was counted");
    // When the month is used up there are only voices.
    p.more.store(false, Relaxed);
    for _ in 0..60 {
        all[0].picture(4, 0, &[0; 8000]);
    }
    all[1].until("only voice", |m| m == [5, 1]);
    all[1].forget();
    all[0].picture(1, 1, &[1; 100]);
    all[0].picture(0, 0, b"the number, still here");
    all[1].until("voice", |m| m.ends_with(b"still here"));
    assert!(!all[1].pictures().iter().any(|p| p.2 == 1));
}
