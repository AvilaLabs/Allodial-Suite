//! The host on a disk answers the same as the one in memory, also through HTTP, and survives being cut off.

use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use suite_core::crypto::{sha256, Seal, BLOCK};
use suite_core::host::{By, Have, Host, LaneIs, MemoryHost, Put, DELETED, LEAVING, NO_NUMBER, NUMBERS};
use suite_core::Fail;
use suite_host::{client::at, disk::DiskHost, server::serve};

fn folder(name: &str) -> PathBuf {
    let shm = PathBuf::from("/dev/shm");
    let base = if shm.is_dir() { shm } else { std::env::temp_dir() };
    let dir = base.join(format!("allodial-host-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[test]
fn the_same_as_in_memory() {
    let dir = folder("same");
    let memory = MemoryHost::default();
    let today = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs() / 86_400;
    *memory.time.lock().unwrap() = today * 86_400;
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let client = at(&l.local_addr().unwrap().to_string());
    let disk = Arc::new(DiskHost::open(&dir).unwrap());
    assert!(DiskHost::open(&dir).is_err(), "two hosts on one folder");
    std::thread::spawn(move || serve(l, disk, None));
    let mut n = 7u64;
    let mut dice = move |m: u64| {
        n = n.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (n >> 33) % m
    };
    for _ in 0..3000 {
        let name = [dice(5) as u8; 32];
        match dice(6) {
            5 => {
                // A common lane: near days and far ones, numbers in order, some that come again and some far ahead.
                let sheet = (today - 2 + dice(5), [0, 1, 63, 64][dice(4) as usize]);
                let last = memory.common.lock().unwrap().get(&sheet).and_then(|l| l.keys().last().copied());
                let number = last.map_or(0, |l| l + 1) - u32::from(last.is_some() && dice(4) == 0)
                    + if dice(5) == 0 { 4095 + dice(2) as u32 } else { 0 };
                let block = vec![dice(3) as u8; BLOCK];
                assert_eq!(memory.put_common(sheet, number, &block), client.put_common(sheet, number, &block));
                let ask: Vec<_> = (0..5).map(|d| ((today - 2 + d, 1), dice(400) as u32)).collect();
                assert_eq!(memory.get_common(&ask).unwrap(), client.get_common(&ask).unwrap());
            }
            0 | 1 => {
                // Blocks come in order. One that comes again gets the answer that fits what is there.
                let last = memory.lanes.lock().unwrap().get(&name).and_then(|l| l.blocks.keys().last().copied());
                let number = if dice(4) == 0 { last.unwrap_or(0) } else { last.map_or(0, |l| l + 1 + dice(2) as u32) };
                let secret = [name[0] + u8::from(dice(9) == 0 && last.is_some()); 32];
                let by = By { secret, goes: [u8::from(dice(9) == 0 && last.is_some()); 32] };
                let block = vec![dice(3) as u8; BLOCK];
                let a = memory.put_block(name, by, number, &block);
                assert_eq!(a, client.put_block(name, by, number, &block));
            }
            2 => {
                let ask: Vec<_> = (0..6).map(|i| ([i; 32], dice(400) as u32)).collect();
                assert_eq!(memory.get_blocks(&ask).unwrap(), client.get_blocks(&ask).unwrap());
            }
            3 => {
                let body = vec![dice(2) as u8; 70_000];
                if dice(2) == 0 {
                    assert_eq!(memory.put_soon(name, &body), client.put_soon(name, &body));
                } else {
                    assert_eq!(memory.put_piece(name, &body), client.put_piece(name, &body));
                }
            }
            _ => {
                let all: Vec<_> = (0..6).map(|i| [i; 32]).collect();
                assert_eq!(memory.get_piece(name), client.get_piece(name));
                assert_eq!(memory.have(&all), client.have(&all));
            }
        }
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_piece_that_goes() {
    let dir = folder("leaving");
    let (root, body) = ([7; 32], vec![5; 70_000]);
    let of = |id: u8| Seal::new("file-key", &root, &[id]).proof("file-key", &root, &[id], &[1; 32]);
    let (a, b, c) = (of(1), of(2), of(3));
    let h = DiskHost::open(&dir).unwrap();
    let now = h.now().unwrap();
    for p in [a, b, c] {
        assert_eq!(h.put_piece(p.name(), &body).unwrap(), Put::Stored);
    }
    h.leave(&[a, b, c], true).unwrap();
    // One is taken back, and one is stored again, which is the same.
    h.leave(&[b], false).unwrap();
    h.put_piece(c.name(), &body).unwrap();
    let names = [a.name(), b.name(), c.name()];
    assert_eq!(h.have(&names).unwrap(), [Have::Leaving, Have::Yes, Have::Yes]);
    // Nobody gets anywhere with a secret of their own.
    let mut wrong = b;
    wrong.secret = [9; 32];
    h.leave(&[wrong], true).unwrap();
    h.sweep(now + LEAVING - 100).unwrap();
    assert_eq!(h.have(&names).unwrap(), [Have::Leaving, Have::Yes, Have::Yes]);
    drop(h);
    let h = DiskHost::open(&dir).unwrap();
    h.sweep(now + LEAVING + 100).unwrap();
    assert_eq!(h.have(&names).unwrap(), [Have::No, Have::Yes, Have::Yes]);
    assert_eq!(h.get_piece(a.name()).unwrap(), None);
    // One that isn't needed for long goes after a day, unless somebody said that it stays.
    let (soon, held, again) = (of(4), of(5), of(6));
    let three = [soon.name(), held.name(), again.name()];
    for name in three.into_iter().chain([b.name()]) {
        assert_eq!(h.put_soon(name, &body).unwrap(), Put::Stored);
    }
    assert_eq!(h.have(&three).unwrap(), [Have::Soon; 3]);
    assert_eq!(h.have(&[b.name()]).unwrap(), [Have::Yes], "it was one that stays");
    h.sweep(now + 3 * LEAVING).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::Soon; 3], "nobody asked for it");
    h.leave(&[held], false).unwrap();
    h.put_piece(again.name(), &body).unwrap();
    h.put_soon(again.name(), &body).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::Soon, Have::Yes, Have::Yes]);
    h.leave(&[soon, held, again], true).unwrap();
    h.sweep(now + 86_400 - 100).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::Leaving; 3]);
    drop(h);
    let h = DiskHost::open(&dir).unwrap();
    h.sweep(now + 86_400 + 100).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::No, Have::Leaving, Have::Leaving]);
    // What it was once doesn't matter when it comes back.
    h.put_piece(soon.name(), &body).unwrap();
    h.leave(&[soon], true).unwrap();
    h.sweep(now + LEAVING - 100).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::Leaving; 3]);
    h.sweep(now + LEAVING + 100).unwrap();
    assert_eq!(h.have(&three).unwrap(), [Have::No; 3]);
    // It can come back, and stays then.
    h.put_piece(a.name(), &body).unwrap();
    h.sweep(now + 3 * LEAVING).unwrap();
    assert_eq!(h.have(&names).unwrap(), [Have::Yes; 3]);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A host that doesn't know the common lanes yet.
#[test]
fn an_older_host_is_told_apart() {
    struct Before;
    impl suite_host::Carry for Before {
        fn carry(&self, _: &[u8]) -> suite_core::Result<Vec<u8>> {
            Err(suite_host::refusal(b"not a request this host knows"))
        }
    }
    let far = suite_host::Far(Before);
    let e =
        [far.put_common((20_000, 0), 0, &[0; BLOCK]).unwrap_err(), far.get_common(&[((20_000, 0), 0)]).unwrap_err()];
    assert!(e.iter().all(|e| e.to_string().contains("this server is older than the app")), "{e:?}");
    // Anything else it refuses stays as it said it.
    assert!(!far.get_blocks(&[]).unwrap_err().to_string().contains("older"));
}

#[test]
fn a_block_that_was_cut_off() {
    let dir = folder("cut");
    let (lane, secret) = ([1; 32], [2; 32]);
    let put = |n: u32, b: u8| {
        DiskHost::open(&dir).unwrap().put_block(lane, By { secret, goes: [3; 32] }, n, &[b; BLOCK]).unwrap()
    };
    assert_eq!((put(0, 10), put(1, 11)), (Put::Stored, Put::Stored));
    let sub = std::fs::read_dir(dir.join("lanes")).unwrap().next().unwrap().unwrap().path();
    let file = std::fs::read_dir(sub).unwrap().next().unwrap().unwrap().path();
    std::fs::File::options().append(true).open(file).unwrap().write_all(&[9; 500]).unwrap();
    let read = || DiskHost::open(&dir).unwrap().get_blocks(&[(lane, 0)]).unwrap().lanes.remove(0);
    assert_eq!(read().len(), 2);
    assert_eq!((put(2, 12), put(2, 12), put(2, 13), put(1, 11)), (Put::Stored, Put::Stored, Put::Taken, Put::Stored));
    assert_eq!(read().iter().map(|(n, b)| (*n, b[0])).collect::<Vec<_>>(), [(0, 10), (1, 11), (2, 12)]);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// Sends a request as it is and gives the first line of the answer.
fn say(address: &str, head: &str, body: &[u8]) -> String {
    use std::io::Read;
    let mut s = std::net::TcpStream::connect(address).unwrap();
    s.write_all(&[head.replace('\n', "\r\n").as_bytes(), body].concat()).unwrap();
    s.shutdown(std::net::Shutdown::Write).unwrap();
    let mut b = Vec::new();
    s.read_to_end(&mut b).unwrap();
    String::from_utf8_lossy(&b).lines().next().unwrap_or_default().to_string()
}

#[test]
fn other_websites_are_refused() {
    let dir = folder("page");
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let a = l.local_addr().unwrap().to_string();
    let page = |p: &str| {
        (p == "/").then(|| suite_host::server::Given {
            kind: "text/html",
            rules: "default-src 'none'",
            body: b"hi".into(),
        })
    };
    let disk = Arc::new(DiskHost::open(&dir).unwrap());
    std::thread::spawn(move || serve(l, disk, Some(Arc::new(page))));
    let (ok, no) = ("HTTP/1.1 200 OK", "HTTP/1.1 400 Bad Request");
    let get = |host: &str, path: &str| say(&a, &format!("GET {path} HTTP/1.1\nHost: {host}\n\n"), b"");
    assert_eq!(get(&a, "/"), ok);
    assert_eq!(get(&a, "/?x=1"), ok);
    assert_eq!(get(&a, "/../host/lock"), "HTTP/1.1 404 Not Found");
    assert_eq!(get("evil.example:7391", "/"), no, "a name that somebody pointed here");
    let ask = |host: &str, origin: &str| {
        say(&a, &format!("POST / HTTP/1.1\nHost: {host}\n{origin}Content-Length: 1\n\n"), &[0])
    };
    assert_eq!(ask("host", ""), ok, "a program");
    assert_eq!(ask(&a, &format!("Origin: http://{a}\n")), ok, "our own page");
    assert_eq!(ask(&a, "Origin: https://evil.example\n"), no);
    assert_eq!(ask(&a, "Origin: http://127.0.0.1:1\n"), no);
    assert_eq!(ask(&a, "Origin: null\n"), no);
    assert_eq!(ask("evil.example", "Origin: http://evil.example\n"), no);
    std::fs::remove_dir_all(dir).unwrap();
}

/// What is beside the host only answers a page that a browser got from here.
#[test]
fn only_our_own_page_gets_past_the_host() {
    use std::io::{Read, Write};
    let dir = std::env::temp_dir().join(format!("allodial-beside-{}", std::process::id()));
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap();
    let host = Arc::new(DiskHost::open(&dir).unwrap());
    let beside =
        suite_host::server::Beside { path: "/mail", largest: 8, answer: Arc::new(|b| Ok([b"got ", b].concat())) };
    std::thread::spawn(move || suite_host::server::serve_beside(l, host, None, vec![beside]));
    let ask = |path: &str, head: &str, body: &str| {
        let mut s = std::net::TcpStream::connect(at).unwrap();
        write!(s, "POST {path} HTTP/1.1\r\n{head}Content-Length: {}\r\n\r\n{body}", body.len()).unwrap();
        let _ = s.shutdown(std::net::Shutdown::Write); // it may have refused and hung up by now
        let mut b = String::new();
        let _ = s.read_to_string(&mut b);
        b
    };
    let ours = format!("Host: {at}\r\nOrigin: http://{at}\r\n");
    assert!(ask("/mail", &ours, "hello").ends_with("got hello"));
    assert!(ask("/mail", &format!("{ours}Sec-Fetch-Site: same-origin\r\n"), "hello").ends_with("got hello"));
    for (path, head, body) in [
        ("/mail", format!("Host: {at}\r\n"), "hello"),
        ("/mail", format!("Host: {at}\r\nOrigin: null\r\n"), "hello"),
        ("/mail", format!("Host: {at}\r\nOrigin: http://evil.example\r\n"), "hello"),
        ("/mail", format!("Host: evil.example:{0}\r\nOrigin: http://evil.example:{0}\r\n", at.port()), "hello"),
        ("/mail", format!("{ours}Sec-Fetch-Site: cross-site\r\n"), "hello"),
        ("/mail", ours.clone(), "far too long"),
        ("/other", ours.clone(), "hello"),
    ] {
        let b = ask(path, &head, body);
        assert!(b.starts_with("HTTP/1.1 400"), "{path} {head} {b}");
    }
    let _ = std::fs::remove_dir_all(dir);
}

const LANE: [u8; 32] = [1; 32];
/// Whoever writes, and what lets the lane go.
const SECRET: [u8; 32] = [2; 32];
const REMOVER: [u8; 32] = [3; 32];

fn by() -> By {
    By { secret: SECRET, goes: sha256(&REMOVER) }
}

fn block(b: u8) -> Vec<u8> {
    vec![b; BLOCK]
}

/// The first block says what lets the lane go, and nobody changes that later or gets anywhere without it.
fn only_the_remover_counts(h: &dyn Host) {
    assert_eq!(h.how_lanes(&[LANE]).unwrap(), [LaneIs::No]);
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], true).unwrap(), [false], "it isn't there");
    assert_eq!(h.put_block(LANE, by(), 0, &block(0)), Ok(Put::Stored));
    assert_eq!(h.put_block(LANE, by(), 0, &block(0)), Ok(Put::Stored), "the same again");
    for goes in [[0; 32], sha256(&[4; 32]), SECRET, sha256(&SECRET)] {
        assert_eq!(h.put_block(LANE, By { goes, ..by() }, 1, &block(1)), Ok(Put::Others));
    }
    assert_eq!(h.put_block(LANE, By { secret: REMOVER, ..by() }, 1, &block(1)), Ok(Put::Others));
    assert_eq!(h.put_block(LANE, by(), NUMBERS, &block(1)), Err(Fail::Host(NO_NUMBER.into())));
    assert_eq!(h.put_block(LANE, by(), 1, &block(1)), Ok(Put::Stored));
    h.put_block([5; 32], By { goes: sha256(&[6; 32]), ..by() }, 0, &block(0)).unwrap();
    // The secret of the writer, the hash itself, that of another lane, and the hash of the hash.
    for wrong in [SECRET, sha256(&REMOVER), [6; 32], sha256(&sha256(&REMOVER)), [0; 32]] {
        assert_eq!(h.leave_lanes(&[(LANE, wrong)], true).unwrap(), [false]);
    }
    assert_eq!(h.how_lanes(&[LANE, [5; 32], [7; 32]]).unwrap(), [LaneIs::There, LaneIs::There, LaneIs::No]);
    assert_eq!(h.leave_lanes(&[(LANE, [9; 32]), ([5; 32], [6; 32])], true).unwrap(), [false, true], "each for itself");
    assert!(matches!(h.how_lanes(&[LANE, [5; 32]]).unwrap()[..], [LaneIs::There, LaneIs::Leaving(_)]));
    assert_eq!(h.leave_lanes(&[([5; 32], REMOVER)], false).unwrap(), [false], "nor does it stay with a wrong one");
    assert_eq!(h.get_blocks(&[(LANE, 0)]).unwrap().lanes, [[(0, block(0)), (1, block(1))]]);
}

#[test]
fn only_what_the_first_block_said_lets_a_lane_go() {
    only_the_remover_counts(&MemoryHost::default());
    let dir = folder("remover");
    only_the_remover_counts(&DiskHost::open(&dir).unwrap());
    std::fs::remove_dir_all(&dir).unwrap();
    let dir = folder("remover-far");
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let far = at(&l.local_addr().unwrap().to_string());
    let h = Arc::new(DiskHost::open(&dir).unwrap());
    std::thread::spawn(move || serve(l, h, None));
    only_the_remover_counts(&far);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_lane_goes_after_thirty_days_and_never_comes_back() {
    let h = MemoryHost::default();
    let later = |t: u64| *h.time.lock().unwrap() = 1_000_000 + t;
    let go = |go: bool| assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], go).unwrap(), [true]);
    let how = || h.how_lanes(&[LANE]).unwrap()[0];
    later(0);
    h.put_block(LANE, by(), 0, &block(0)).unwrap();
    go(true);
    later(29 * 86_400);
    go(true);
    assert_eq!(how(), LaneIs::Leaving(1_000_000), "asking again doesn't change the time");
    assert_eq!(h.put_block(LANE, by(), 1, &block(1)), Ok(Put::Stored), "it is a lane like any other until then");
    go(false);
    later(90 * 86_400);
    assert_eq!(how(), LaneIs::There);
    go(true);
    later(120 * 86_400 - 1);
    assert_eq!(how(), LaneIs::Leaving(1_000_000 + 90 * 86_400), "the 30 days begin anew");
    assert_eq!(h.get_blocks(&[(LANE, 0)]).unwrap().lanes[0].len(), 2);
    later(120 * 86_400);
    assert_eq!(how(), LaneIs::Gone);
    assert_eq!(h.get_blocks(&[(LANE, 0)]).unwrap().lanes, [[]]);
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], false).unwrap(), [false]);
    assert_eq!(h.put_block(LANE, by(), 2, &block(2)), Err(Fail::Host(DELETED.into())));
}

#[test]
fn the_same_on_a_disk_also_if_it_stops_in_between() {
    let dir = folder("lane-goes");
    let open = || DiskHost::open(&dir).unwrap();
    let h = open();
    let (now, name) = (h.now().unwrap(), suite_core::drive::hex(&LANE));
    let (lane, mark, gone) = (
        dir.join("lanes").join(&name[..2]).join(&name[2..]),
        dir.join("lanes-leaving").join(&name),
        dir.join("lanes-gone").join(&name),
    );
    h.put_block(LANE, by(), 0, &block(0)).unwrap();
    // Cut off while its beginning was written. Nobody had an answer yet, so the lane begins anew.
    drop(h);
    std::fs::File::options().write(true).open(&lane).unwrap().set_len(40).unwrap();
    let h = open();
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], true).unwrap(), [false]);
    h.put_block(LANE, by(), 0, &block(0)).unwrap();
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], true).unwrap(), [true]);
    // Taken back, and asked again.
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], false).unwrap(), [true]);
    h.sweep(now + 2 * LEAVING).unwrap();
    assert_eq!(h.how_lanes(&[LANE]).unwrap(), [LaneIs::There]);
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], true).unwrap(), [true]);
    h.sweep(now + LEAVING - 100).unwrap();
    drop(h);
    let h = open();
    assert!(matches!(h.how_lanes(&[LANE]).unwrap()[..], [LaneIs::Leaving(t)] if t.abs_diff(now) < 60));
    assert_eq!(h.get_blocks(&[(LANE, 0)]).unwrap().lanes[0].len(), 1);
    // The program stops after the first step of deleting it.
    std::fs::write(&gone, []).unwrap();
    assert!(lane.is_file() && mark.is_file());
    assert_eq!(h.how_lanes(&[LANE]).unwrap(), [LaneIs::Gone]);
    assert!(h.put_block(LANE, by(), 1, &block(1)).is_err());
    assert_eq!(h.leave_lanes(&[(LANE, REMOVER)], false).unwrap(), [false], "too late to take it back");
    h.sweep(now + LEAVING + 100).unwrap();
    assert!(!lane.exists() && !mark.exists() && gone.is_file());
    drop(h);
    let h = open();
    assert_eq!(h.get_blocks(&[(LANE, 0)]).unwrap().lanes, [[]]);
    assert_eq!(h.put_block(LANE, by(), 0, &block(0)), Err(Fail::Host(DELETED.into())));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_folder_from_another_version_is_refused() {
    let dir = folder("from-before");
    std::fs::create_dir_all(dir.join("lanes/01")).unwrap();
    let Err(e) = DiskHost::open(&dir) else { panic!("it was opened") };
    assert!(e.to_string().contains("Begin with a new folder"), "{e}");
    assert!(dir.join("lanes/01").is_dir());
    std::fs::remove_dir_all(&dir).unwrap();
    drop(DiskHost::open(&dir).unwrap());
    drop(DiskHost::open(&dir).unwrap());
    std::fs::write(dir.join("format"), "allodial-host 4\n").unwrap();
    assert!(DiskHost::open(&dir).is_err());
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A piece that isn't what was stored any more counts as not there, and whoever sends it again repairs it.
#[test]
fn a_damaged_piece_is_noticed_and_replaced() {
    let dir = folder("damaged");
    for counted in [false, true] {
        let _ = std::fs::remove_dir_all(&dir);
        let open = || if counted { DiskHost::open_counted(&dir, None) } else { DiskHost::open(&dir) }.unwrap();
        let h = open();
        let (name, body) = ([0xab; 32], vec![5; 70_000]);
        assert_eq!(h.put_piece(name, &body), Ok(Put::Stored));
        let hex = suite_core::drive::hex(&name);
        let file = dir.join("pieces").join(&hex[..2]).join(&hex[2..]);
        let good = std::fs::read(&file).unwrap();
        let used = h.how().unwrap().used;
        let mut turned = good.clone();
        turned[33_333] ^= 1;
        for bad in [&turned[..], &good[..50_000], &good[..10], &[]] {
            std::fs::write(&file, bad).unwrap();
            assert_eq!(h.get_piece(name), Ok(None));
            assert_eq!(h.have(&[name]), Ok(vec![Have::No]));
            // It was only read wrongly, and the next time it is right.
            std::fs::write(&file, &good).unwrap();
            assert_eq!(h.get_piece(name).unwrap().unwrap(), body);
            assert_eq!(h.have(&[name]), Ok(vec![Have::Yes]));
            // Or it really is damaged, and nobody has read it yet.
            std::fs::write(&file, bad).unwrap();
            assert_eq!(h.put_piece(name, &body), Ok(Put::Stored));
            assert_eq!(std::fs::read(&file).unwrap(), good);
            assert_eq!(h.have(&[name]), Ok(vec![Have::Yes]));
            assert_eq!(h.put_piece(name, b"something else"), Ok(Put::Taken));
            std::fs::write(&file, &good).unwrap();
        }
        drop(h);
        assert_eq!(open().how().unwrap().used, used);
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A clock that jumps, or a computer that was off for a year, doesn't end the 30 days at once.
#[test]
fn a_clock_that_jumps() {
    const DAY: u64 = 86_400;
    let dir = std::env::temp_dir().join(format!("allodial-jumps-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let h = DiskHost::open(&dir).unwrap();
    let now = h.now().unwrap();
    let start = h.age(now);
    assert_eq!(start, now);
    assert_eq!(h.age(now + 3600), start + 3600);
    assert_eq!(h.age(now + 400 * DAY), start + 3600 + DAY, "forward, only a day of it counts");
    assert_eq!(h.age(now + 7200), start + 3600 + DAY, "back, nothing does");
    assert_eq!(h.age(now + 7300), start + 3600 + DAY + 100, "and it goes on from there");
    drop(h);
    // Without what was written down it begins with the last thing that was let go.
    std::fs::remove_file(dir.join("age")).unwrap();
    std::fs::write(dir.join("leaving").join("ab".repeat(32)), (now - 90 * DAY).to_be_bytes()).unwrap();
    let h = DiskHost::open(&dir).unwrap();
    assert_eq!(h.age(now), now - 90 * DAY);
    assert_eq!(h.age(now + 5), now - 90 * DAY + 5);
    drop(h);
    // And otherwise with that.
    std::fs::write(dir.join("age"), [(now - 9 * DAY).to_be_bytes(), 77u64.to_be_bytes()].concat()).unwrap();
    let h = DiskHost::open(&dir).unwrap();
    assert_eq!(h.age(now), 77 + DAY);
    drop(h);
    std::fs::remove_dir_all(&dir).unwrap();
}
