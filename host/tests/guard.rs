//! The host at the end of a protected connection, on this computer only.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use suite_core::crypto::{sha256, BLOCK};
use suite_core::host::{By, Host, Put, NO_NUMBER};
use suite_core::tunnel::Way;
use suite_core::Fail;
use suite_host::{disk::DiskHost, guard};

fn folder(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("guard-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&p).unwrap();
    p
}

fn start(name: &str) -> (PathBuf, Way) {
    let p = folder(name);
    let (host, door) = (DiskHost::open(&p).unwrap(), guard::door(&p).unwrap());
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let way = door.way(&l.local_addr().unwrap().to_string());
    std::thread::spawn(move || guard::serve(l, Arc::new(host), door));
    (p, way)
}

/// Passes everything on between a program and the host, and keeps or changes it.
fn between(
    to: String,
    change: impl Fn(bool, usize, &mut [u8]) + Send + Sync + 'static,
) -> (String, Arc<Mutex<Vec<u8>>>) {
    let (l, seen, change) = (TcpListener::bind("127.0.0.1:0").unwrap(), Arc::new(Mutex::new(vec![])), Arc::new(change));
    let (at, all) = (l.local_addr().unwrap().to_string(), seen.clone());
    std::thread::spawn(move || {
        for a in l.incoming().flatten() {
            let b = TcpStream::connect(&to).unwrap();
            for (mut from, mut into, up) in [(a.try_clone().unwrap(), b.try_clone().unwrap(), true), (b, a, false)] {
                let (seen, change) = (seen.clone(), change.clone());
                std::thread::spawn(move || {
                    let (mut buf, mut at) = (vec![0; 65536], 0);
                    while let Ok(n @ 1..) = from.read(&mut buf) {
                        change(up, at, &mut buf[..n]);
                        at += n;
                        seen.lock().unwrap().extend(&buf[..n]);
                        if into.write_all(&buf[..n]).is_err() {
                            break;
                        }
                    }
                    let _ = into.shutdown(std::net::Shutdown::Both);
                });
            }
        }
    });
    (at, all)
}

#[test]
fn everything_goes_over_it_and_nothing_can_be_read() {
    let (p, mut way) = start("whole");
    let (at, seen) = between(way.address.clone(), |_, _, _| {});
    way.address = at;
    let h = guard::at(way);
    let body = b"a mark that is easy to find ".repeat(37_000);
    let name = sha256(&body);
    assert!(h.now().unwrap() > 1_700_000_000);
    assert!(matches!(h.put_piece(name, &body).unwrap(), Put::Stored));
    assert_eq!(h.get_piece(name).unwrap().unwrap(), body);
    assert_eq!(h.get_piece([1; 32]).unwrap(), None);
    let (lane, secret, block) = ([7; 32], [8; 32], vec![0x5a; BLOCK]);
    assert!(matches!(h.put_block(lane, By { secret, goes: [6; 32] }, 0, &block).unwrap(), Put::Stored));
    assert_eq!(h.put_block(lane, By { secret: [9; 32], goes: [6; 32] }, 1, &block), Ok(Put::Others));
    // What the host refuses comes back in its words.
    let e = h.put_block(lane, By { secret, goes: [6; 32] }, u32::MAX, &block);
    assert_eq!(e, Err(Fail::Host(NO_NUMBER.into())));
    let seen = seen.lock().unwrap();
    for mark in [&b"easy to find"[..], &name, &lane, &secret, &[0x5a; 16], b"HTTP"] {
        assert!(!seen.windows(mark.len()).any(|w| w == mark));
    }
    // Each byte comes up about as often as every other, from the first one on.
    let mut count = [0f64; 256];
    seen.iter().for_each(|b| count[usize::from(*b)] += 1.0);
    let want = seen.len() as f64 / 256.0;
    let chi: f64 = count.iter().map(|c| (c - want).powi(2) / want).sum();
    assert!(chi < 400.0, "{chi}");
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_change_on_the_way_never_gets_through() {
    let (p, way) = start("changed");
    let direct = guard::at(way.clone());
    let body = vec![3; 5000];
    let name = sha256(&body);
    direct.put_piece(name, &body).unwrap();
    for (up, at) in
        [(true, 3), (true, 70), (true, 85), (true, 120), (false, 3), (false, 70), (false, 90), (false, 3000)]
    {
        let (there, _) = between(way.address.clone(), move |u, from, b| {
            if u == up && (from..from + b.len()).contains(&at) {
                b[at - from] ^= 4;
            }
        });
        let h = guard::at(Way { address: there, ..way.clone() });
        assert!(matches!(h.get_piece(name), Err(Fail::Away(_))), "{up} {at}");
    }
    assert_eq!(direct.get_piece(name).unwrap().unwrap(), body);
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_stranger_hears_nothing() {
    let (p, way) = start("stranger");
    let old = Way { pass: [1; 32], ..way.clone() };
    let e = guard::at(old).now().unwrap_err().to_string();
    assert!(e.contains("didn't let this device in"), "{e}");
    for words in [&b"GET / HTTP/1.1\r\nHost: x\r\n\r\n"[..], &[0; 80], &[7; 200]] {
        let mut s = TcpStream::connect(&way.address).unwrap();
        let t = Instant::now();
        s.write_all(words).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(9))).unwrap();
        let mut b = [0; 1];
        assert!(!matches!(s.read(&mut b), Ok(1)));
        assert!(t.elapsed() > Duration::from_secs(4) && t.elapsed() < Duration::from_secs(8), "{:?}", t.elapsed());
    }
    // Many who say nothing don't keep the others out for longer than that.
    let crowd: Vec<_> = (0..40).map(|_| TcpStream::connect(&way.address).unwrap()).collect();
    let h = guard::at(way);
    let t = Instant::now();
    while h.now().is_err() {
        assert!(t.elapsed() < Duration::from_secs(9));
        std::thread::sleep(Duration::from_millis(200));
    }
    drop(crowd);
    std::fs::remove_dir_all(p).unwrap();
}

/// A device that is connected stays so while strangers fill the door, and the host is found again after a pause.
#[test]
fn those_inside_are_left_alone() {
    let (p, way) = start("inside");
    let hosts: Vec<_> = (0..30).map(|_| guard::at(way.clone())).collect();
    for h in &hosts {
        h.now().unwrap();
    }
    let crowd: Vec<_> = (0..60).map(|_| TcpStream::connect(&way.address).unwrap()).collect();
    for h in &hosts {
        h.now().unwrap();
    }
    drop(crowd);
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn the_keys_stay_the_same_and_belong_to_one_person() {
    use std::os::unix::fs::PermissionsExt;
    let p = folder("keys");
    let one = guard::door(&p).unwrap().way("a:1").letters();
    assert_eq!(guard::door(&p).unwrap().way("a:1").letters(), one);
    assert_eq!(std::fs::metadata(p.join("door")).unwrap().permissions().mode() & 0o777, 0o600);
    std::fs::write(p.join("door"), b"short").unwrap();
    assert!(guard::door(&p).is_err());
    std::fs::remove_dir_all(p).unwrap();
}

/// During a call files go slowly, and what a conversation needs doesn't.
#[test]
fn files_make_room() {
    let (p, way) = start("room");
    let h = guard::at(way);
    let body = vec![0x31; 1 << 20];
    let name = sha256(&body);
    guard::pace(Some(1 << 20));
    let start = std::time::Instant::now();
    h.put_piece(name, &body).unwrap();
    let there = start.elapsed();
    assert_eq!(h.get_piece(name).unwrap().unwrap(), body);
    let back = start.elapsed() - there;
    let start = std::time::Instant::now();
    for i in 0..50 {
        h.put_block([7; 32], By { secret: [8; 32], goes: [6; 32] }, i, &[0x5a; BLOCK]).unwrap();
    }
    let small = start.elapsed();
    guard::pace(None);
    println!("{there:?} {back:?} {small:?}");
    assert!(there.as_millis() > 900 && back.as_millis() > 900 && small.as_millis() < 900);
    std::fs::remove_dir_all(p).unwrap();
}
