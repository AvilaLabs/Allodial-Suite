//! A disk that is full. It is a small one in memory, which `bwrap` makes for this test alone.

use std::io::Write;
use std::path::Path;
use std::process::Command;
use suite_core::crypto::{sha256, Proof, Seal, BLOCK};
use suite_core::host::{By, Have, Host, Put};
use suite_core::Fail;
use suite_host::disk::DiskHost;

const FOLDER: &str = "ALLODIAL_TEST_FULL";

#[test]
fn on_a_small_disk() {
    let p = std::env::temp_dir().join(format!("allodial-full-{}", std::process::id()));
    std::fs::create_dir_all(&p).unwrap();
    let me = std::env::current_exe().unwrap();
    let mut c = Command::new("bwrap");
    c.args(["--ro-bind", "/", "/", "--dev-bind", "/dev", "/dev", "--size", "12000000", "--tmpfs"]).arg(&p);
    let r = c.arg(me).args(["inside", "--ignored", "--exact", "--nocapture"]).env(FOLDER, &p).status();
    std::fs::remove_dir_all(&p).unwrap();
    match r {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => println!("without bwrap this can't be tried"),
        r => assert!(r.unwrap().success()),
    }
}

fn piece(n: u32) -> (Proof, Vec<u8>) {
    let id = n.to_be_bytes();
    let body: Vec<u8> = sha256(&id).iter().copied().cycle().take(5000 + (n % 5) as usize * 30_000).collect();
    (Seal::new("file-key", &[7; 32], &id).proof("file-key", &[7; 32], &id, &sha256(&body)), body)
}

fn say(h: &dyn Host, lane: u8, n: u32) -> suite_core::Result<Put> {
    h.put_block([lane; 32], By { secret: [1; 32], goes: [2; 32] }, n, &[n as u8; BLOCK])
}

/// Everything that was confirmed, as it was.
fn check(h: &dyn Host, pieces: u32, blocks: u32) {
    for n in 0..pieces {
        let (proof, body) = piece(n);
        assert_eq!(h.get_piece(proof.name()).unwrap().unwrap(), body);
    }
    let lane = h.get_blocks(&[([1; 32], 0)]).unwrap().lanes.remove(0);
    assert_eq!(lane.len() as u32, blocks);
    assert!(lane.iter().enumerate().all(|(i, (n, b))| i as u32 == *n && *b == [*n as u8; BLOCK]));
}

fn is_full<T: std::fmt::Debug>(r: suite_core::Result<T>) -> bool {
    matches!(r, Err(Fail::Full(_)))
}

/// Not a test of its own.
#[test]
#[ignore]
fn inside() {
    let Ok(folder) = std::env::var(FOLDER) else { return };
    for counted in [true, false] {
        let p = Path::new(&folder).join(if counted { "counted" } else { "alone" });
        std::fs::create_dir_all(&p).unwrap();
        let open = || if counted { DiskHost::open_counted(&p, None) } else { DiskHost::open(&p) };
        let h = open().unwrap();
        let (mut pieces, mut blocks) = (0, 0);
        // Somebody will delete this once nothing fits any more. Without counting, the pieces take every other byte.
        let spare = Path::new(&folder).join("spare");
        std::fs::write(&spare, vec![1; 500_000]).unwrap();
        loop {
            let (proof, body) = piece(pieces);
            match h.put_piece(proof.name(), &body) {
                Ok(Put::Stored) => pieces += 1,
                r => break assert!(is_full(r)),
            }
        }
        assert!(pieces > 50, "{pieces}");
        assert_eq!(std::fs::read_dir(p.join("tmp")).unwrap().count(), 0, "what didn't fit takes no room");
        let new = piece(pieces).0;
        assert_eq!(h.have(&[new.name()]), Ok(vec![Have::No]));
        if counted {
            // Room was left for all that is small.
            for _ in 0..200 {
                assert_eq!(say(&h, 1, blocks), Ok(Put::Stored));
                blocks += 1;
            }
            h.leave(&[piece(0).0], true).unwrap();
            h.leave(&[piece(0).0], false).unwrap();
        }
        // Something else fills the rest.
        let junk = Path::new(&folder).join("junk");
        let mut f = std::fs::File::create(&junk).unwrap();
        while f.write_all(&[1; 512]).is_ok() {}
        drop(f); // or its room stays taken when it is deleted
        for _ in 0..20 {
            match say(&h, 1, blocks) {
                Ok(_) => blocks += 1,
                r => assert!(is_full(r)),
            }
            let r = say(&h, 2, 0);
            assert!(r == Ok(Put::Stored) || is_full(r));
            assert!(is_full(h.put_piece(new.name(), &piece(pieces).1)));
            assert!(is_full(h.put_soon(new.name(), &piece(pieces).1)));
            let r = h.leave(&[piece(1).0], true);
            assert!(r.is_ok() || is_full(r));
            assert_eq!(h.have(&[new.name()]), Ok(vec![Have::No]));
            check(&h, pieces, blocks);
        }
        drop(h);
        let h = open().unwrap();
        check(&h, pieces, blocks);
        // And there is room again.
        std::fs::remove_file(&junk).unwrap();
        std::fs::remove_file(&spare).unwrap();
        h.leave(&[piece(1).0], false).unwrap();
        let now = h.now().unwrap();
        h.leave(&(2..20).map(|n| piece(n).0).collect::<Vec<_>>(), true).unwrap();
        h.sweep(now + 40 * 86_400).unwrap();
        for n in 2..20 {
            assert_eq!(h.put_piece(piece(n).0.name(), &piece(n).1), Ok(Put::Stored));
        }
        assert_eq!(say(&h, 1, blocks), Ok(Put::Stored));
        check(&h, pieces, blocks + 1);
        drop(h);
        std::fs::remove_dir_all(&p).unwrap();
    }
}
