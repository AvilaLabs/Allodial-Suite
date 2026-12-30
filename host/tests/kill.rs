//! The host is killed in the middle of its work, again and again. Whatever it had confirmed is there, and it counts what is there.
//!
//! The test starts itself as another program that is the host, and kills that.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use suite_core::crypto::{sha256, Proof, Seal, BLOCK};
use suite_core::host::{By, Have, Host, Name, Put};
use suite_core::tunnel::Way;
use suite_core::Fail;
use suite_host::places::{new_word, Places};
use suite_host::{disk::DiskHost, guard};

const FOLDER: &str = "ALLODIAL_TEST_HOST";

/// Not a test. It is the host in the other program, for as long as that lives.
#[test]
#[ignore]
fn the_host() {
    let Ok(folder) = std::env::var(FOLDER) else { return };
    let folder = PathBuf::from(folder);
    let door = guard::door(&folder).unwrap();
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let way = door.way(&l.local_addr().unwrap().to_string());
    let h = Places::open(&folder, way.which()).unwrap();
    println!("\nready {}", way.letters());
    guard::serve(l, Arc::new(h), door);
}

fn start(folder: &PathBuf) -> (Child, Way) {
    let me = std::env::current_exe().unwrap();
    let mut c = Command::new(me);
    c.args(["the_host", "--ignored", "--exact", "--nocapture"]).env(FOLDER, folder);
    let mut c = c.stdout(Stdio::piped()).stderr(Stdio::inherit()).spawn().unwrap();
    for line in BufReader::new(c.stdout.take().unwrap()).lines() {
        if let Some(way) = line.unwrap().strip_prefix("ready ") {
            return (c, Way::read(way).unwrap());
        }
    }
    let _ = c.wait();
    panic!("the host didn't start");
}

fn piece(n: u64) -> (Proof, Vec<u8>) {
    let id = n.to_be_bytes();
    let body: Vec<u8> = sha256(&id).iter().copied().cycle().take(1000 + (n % 7) as usize * 9000).collect();
    (Seal::new("file-key", &[7; 32], &id).proof("file-key", &[7; 32], &id, &sha256(&body)), body)
}

fn block(lane: u8, n: u32) -> Vec<u8> {
    vec![(n as u8) ^ lane; BLOCK]
}

/// A whole lane, which may need more than one answer.
fn read_lane(h: &dyn Host, lane: Name) -> Vec<(u32, Vec<u8>)> {
    let mut all = Vec::new();
    loop {
        let mut got = h.get_blocks(&[(lane, all.len() as u32)]).unwrap();
        all.append(&mut got.lanes[0]);
        if !got.more {
            return all;
        }
    }
}

/// A piece that was stored. If somebody asked to let it go and got no answer, both can be.
#[derive(Debug)]
enum Is {
    There,
    Asked,
    LetGo,
}

#[test]
fn killed_again_and_again() {
    let folder = std::env::temp_dir().join(format!("allodial-kill-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let next = AtomicU64::new(0);
    // What was confirmed: pieces, how far each lane is, and which keys have a place.
    let pieces: Mutex<BTreeMap<u64, Is>> = Mutex::default();
    let lanes: Mutex<BTreeMap<u8, u32>> = Mutex::default();
    let keys: Mutex<Vec<[u8; 32]>> = Mutex::default();
    let mut seed = 5u64;
    for turn in 0..25 {
        let (mut host, way) = start(&folder);
        let far = guard::places_at(way.clone());
        let me = far.place(&way.which(), &[1; 32]).unwrap().unwrap();
        if turn == 0 {
            me.let_in(&new_word(&folder, None).unwrap()).unwrap();
        }
        // First everything that was confirmed before.
        for (n, is) in pieces.lock().unwrap().iter() {
            let (proof, body) = piece(*n);
            let how = me.have(&[proof.name()]).unwrap()[0];
            let right = match is {
                Is::There => how == Have::Yes,
                Is::Asked => how == Have::Yes || how == Have::Leaving,
                Is::LetGo => how == Have::Leaving,
            };
            assert!(right, "{n} was {is:?} and is {how:?}");
            if (n + turn) % 5 == 0 {
                assert_eq!(me.get_piece(proof.name()).unwrap().unwrap(), body);
            }
        }
        for (&lane, &many) in lanes.lock().unwrap().iter() {
            let got = read_lane(&*me, [lane; 32]);
            assert!(got.len() as u32 >= many, "lane {lane} has {} of {many}", got.len());
            assert!(got.iter().enumerate().all(|(i, (n, b))| i as u32 == *n && *b == block(lane, *n)));
        }
        for k in keys.lock().unwrap().iter() {
            far.place(&way.which(), k).unwrap().unwrap().have(&[]).unwrap();
        }
        // Then more, until it is killed.
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        let wait = Duration::from_micros((seed >> 33) % 250_000);
        std::thread::scope(|s| {
            for who in 0..4u8 {
                let (me, far, way) = (me.clone(), &far, &way);
                let (next, pieces, lanes, keys, folder) = (&next, &pieces, &lanes, &keys, &folder);
                s.spawn(move || {
                    let work = || -> suite_core::Result<()> {
                        loop {
                            let n = next.fetch_add(1, Ordering::Relaxed);
                            let (proof, body) = piece(n);
                            assert_eq!(me.put_piece(proof.name(), &body)?, Put::Stored);
                            pieces.lock().unwrap().insert(n, Is::There);
                            let i = lanes.lock().unwrap().get(&who).copied().unwrap_or(0);
                            let by = By { secret: [who; 32], goes: [9; 32] };
                            assert_eq!(me.put_block([who; 32], by, i, &block(who, i))?, Put::Stored);
                            lanes.lock().unwrap().insert(who, i + 1);
                            if n % 4 == 0 {
                                pieces.lock().unwrap().insert(n, Is::Asked);
                                me.leave(&[proof], true)?;
                                pieces.lock().unwrap().insert(n, Is::LetGo);
                            }
                            if n % 40 == 0 {
                                let (key, word) = (sha256(&n.to_be_bytes()), new_word(folder, None).unwrap());
                                far.place(&way.which(), &key)?.unwrap().let_in(&word)?;
                                keys.lock().unwrap().push(key);
                                let other = far.place(&way.which(), &sha256(&key))?.unwrap();
                                assert!(matches!(other.let_in(&word), Err(Fail::Stranger(_) | Fail::Away(_))));
                            }
                        }
                    };
                    let e = work().unwrap_err();
                    assert!(matches!(e, Fail::Away(_)), "{e:?}");
                });
            }
            std::thread::sleep(wait);
            host.kill().unwrap(); // the hard way, so it can't tidy up
            host.wait().unwrap();
        });
    }
    // What it counts is what is on the disk.
    let which = guard::door(&folder).unwrap().way("").which();
    let h = Places::open(&folder, which).unwrap();
    let me = h.place(&which, &[1; 32]).unwrap().unwrap();
    let r = me.how().unwrap();
    let (mut used, mut leaving) = (0, 0);
    for n in 0..next.load(Ordering::Relaxed) {
        let (proof, body) = piece(n);
        match me.have(&[proof.name()]).unwrap()[0] {
            Have::Yes => used += body.len() as u64 + 32,
            Have::Leaving => leaving += body.len() as u64 + 32,
            _ => {}
        }
    }
    let blocks: u64 = (0..4).map(|w| read_lane(&*me, [w; 32]).len() as u64).sum();
    assert_eq!(r.leaving, leaving);
    // A block that was cut off takes room until the next one comes.
    let more = r.used - used - 4 * 64 - blocks * (BLOCK as u64 + 4);
    assert!(more < 4 * (BLOCK as u64 + 4), "{more}");
    assert!(next.load(Ordering::Relaxed) > 200, "it hardly did anything");
    drop((me, h));
    drop(DiskHost::open(&std::fs::read_dir(folder.join("places")).unwrap().next().unwrap().unwrap().path()).unwrap());
    std::fs::remove_dir_all(&folder).unwrap();
}
