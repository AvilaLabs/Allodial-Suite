//! A host with a place for each key.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use suite_core::crypto::{sha256, Key, Proof, Seal, BLOCK};
use suite_core::host::{Blocks, By, Have, Host, Name, Put, Sheet};
use suite_core::rows::place_secret;
use suite_core::tunnel::Way;
use suite_core::Fail;
use suite_host::places::{new_word, void_words, Places};
use suite_host::{guard, server, within, Ask};

const WHICH: Name = [77; 32];

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let shm = PathBuf::from("/dev/shm");
        let base = if shm.is_dir() { shm } else { std::env::temp_dir() };
        let dir = base.join(format!("allodial-places-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Folder(dir)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn open(p: &Path) -> Places {
    Places::open(p, WHICH).unwrap()
}

/// The place of a key. The secret is all that a host learns of it.
fn of(h: &Places, secret: u8) -> Arc<dyn Host> {
    h.place(&WHICH, &[secret; 32]).unwrap().unwrap()
}

fn id(secret: u8) -> Name {
    sha256(&[secret; 32])
}

fn is_stranger<T: std::fmt::Debug>(r: suite_core::Result<T>) -> bool {
    matches!(r, Err(Fail::Stranger(_)))
}

fn is_closed<T: std::fmt::Debug>(r: suite_core::Result<T>) -> bool {
    matches!(r, Err(Fail::Closed(_)))
}

const LANE: Name = [5; 32];

fn say(h: &dyn Host, number: u32) -> suite_core::Result<Put> {
    h.put_block(LANE, By { secret: [1; 32], goes: [2; 32] }, number, &[number as u8; BLOCK])
}

#[test]
fn one_place_knows_nothing_of_another() {
    let f = Folder::new("apart");
    let h = open(&f.0);
    let (a, b, c) = (of(&h, 1), of(&h, 2), of(&h, 3));
    for k in [&a, &b] {
        assert!(is_stranger(k.have(&[])));
        k.let_in(&new_word(&f.0, None).unwrap()).unwrap();
    }
    assert_eq!(h.many(), 2);
    let (one, two) = (vec![1; 70_000], vec![2; 80_000]);
    assert_eq!(a.put_piece([9; 32], &one), Ok(Put::Stored));
    assert_eq!(b.have(&[[9; 32]]), Ok(vec![Have::No]));
    assert_eq!(b.get_piece([9; 32]), Ok(None));
    // The same name and the same lane are something else in each.
    assert_eq!(b.put_piece([9; 32], &two), Ok(Put::Stored));
    assert_eq!((say(&*a, 0), say(&*b, 0)), (Ok(Put::Stored), Ok(Put::Stored)));
    assert_eq!(a.get_piece([9; 32]).unwrap().unwrap(), one);
    assert_eq!(b.get_piece([9; 32]).unwrap().unwrap(), two);
    let (ra, rb) = (a.how().unwrap(), b.how().unwrap());
    assert_eq!(rb.used - ra.used, 10_000);
    // Whoever has the proof for a piece can only let it go in their own place.
    let proof = Seal::new("file-key", &[7; 32], &[1]).proof("file-key", &[7; 32], &[1], &[1; 32]);
    a.put_piece(proof.name(), &one).unwrap();
    b.leave(&[proof], true).unwrap();
    assert_eq!(a.have(&[proof.name()]), Ok(vec![Have::Yes]));

    // A key that isn't known learns nothing and does nothing, and neither does somebody who doesn't name one.
    let nobody: [&dyn Host; 2] = [&*c, &h];
    for n in nobody {
        assert!(is_stranger(n.have(&[[9; 32]])));
        assert!(is_stranger(n.get_piece([9; 32])));
        assert!(is_stranger(n.get_blocks(&[(LANE, 0)])));
        assert!(is_stranger(n.put_piece([8; 32], &one)));
        assert!(is_stranger(say(n, 1)));
        assert!(is_stranger(n.leave(&[proof], true)));
        assert!(n.now().is_ok());
    }
    assert!(is_stranger(c.how()) && is_stranger(c.next_key(&id(9))));
    assert!(matches!(h.place(&[0; 32], &[1; 32]), Err(Fail::Elsewhere(_))), "another host was meant");
    assert_eq!(a.get_blocks(&[(LANE, 0)]).unwrap().lanes[0].len(), 1);
}

#[test]
fn a_word_opens_one_place() {
    let f = Folder::new("word");
    let h = open(&f.0);
    let word = new_word(&f.0, Some(5000)).unwrap();
    assert!(is_stranger(of(&h, 1).let_in(&[0; 16])));
    assert_eq!(of(&h, 1).let_in(&word).unwrap().limit, Some(5000));
    // The same key once more, as from another computer or when the answer got lost.
    assert_eq!(of(&h, 1).let_in(&word).unwrap().limit, Some(5000));
    assert!(is_stranger(of(&h, 2).let_in(&word)));
    assert_eq!(h.many(), 1);

    // The program stops after the place was made and before the word was crossed out.
    let word = new_word(&f.0, None).unwrap();
    let file = f.0.join("words").join(suite_core::drive::hex(&sha256(&word)));
    of(&h, 2).let_in(&word).unwrap();
    assert!(!file.exists());
    std::fs::write(&file, "0").unwrap();
    // And in the middle of making one.
    std::fs::create_dir(f.0.join("places/half.new")).unwrap();
    drop(h);
    let h = open(&f.0);
    assert!(!file.exists() && !f.0.join("places/half.new").exists());
    assert!(is_stranger(of(&h, 3).let_in(&word)));
    assert!(of(&h, 1).how().is_ok() && of(&h, 2).how().is_ok());
    assert!(Places::open(&f.0, WHICH).is_err(), "two hosts on one folder");

    // Many at once with one word.
    let word = new_word(&f.0, None).unwrap();
    let h = Arc::new(h);
    let all: Vec<_> = (10..30)
        .map(|n| {
            let h = h.clone();
            std::thread::spawn(move || of(&h, n).let_in(&word).is_ok())
        })
        .collect();
    assert_eq!(all.into_iter().map(|t| t.join().unwrap()).filter(|ok| *ok).count(), 1);
    assert_eq!(h.many(), 3);
}

#[test]
fn a_word_can_be_crossed_out() {
    let (f, g) = (Folder::new("void"), Folder::new("void-other"));
    let (h, other) = (open(&f.0), open(&g.0));
    of(&h, 1).let_in(&new_word(&f.0, None).unwrap()).unwrap();
    assert_eq!(void_words(&f.0).unwrap(), 0);
    let (a, b) = (new_word(&f.0, None).unwrap(), new_word(&f.0, Some(9)).unwrap());
    // It is only worth something where it was made.
    assert!(is_stranger(of(&other, 2).let_in(&a)));
    // The host is running meanwhile, and forgets them after a new start too.
    assert_eq!(void_words(&f.0).unwrap(), 2);
    assert!(is_stranger(of(&h, 2).let_in(&a)) && is_stranger(of(&h, 2).let_in(&b)));
    of(&h, 3).let_in(&new_word(&f.0, None).unwrap()).unwrap();
    drop(h);
    let h = open(&f.0);
    assert!(is_stranger(of(&h, 2).let_in(&a)));
    assert!(of(&h, 1).how().is_ok() && of(&h, 3).how().is_ok() && h.many() == 2);
}

#[test]
fn a_damaged_list_of_ids_stops_the_host() {
    let f = Folder::new("list");
    let h = open(&f.0);
    of(&h, 1).let_in(&new_word(&f.0, None).unwrap()).unwrap();
    drop(h);
    let file = std::fs::read_dir(f.0.join("places")).unwrap().next().unwrap().unwrap().path().join("place");
    let good = std::fs::read(&file).unwrap();
    for bad in [&good[..good.len() - 1], &[&good[..40], &[good[40] ^ 1], &good[41..]].concat(), &[]] {
        std::fs::write(&file, bad).unwrap();
        assert!(Places::open(&f.0, WHICH).is_err());
    }
    std::fs::write(&file, good).unwrap();
    assert!(of(&open(&f.0), 1).how().is_ok());
}

#[test]
fn the_next_key_takes_over() {
    let f = Folder::new("next");
    let h = open(&f.0);
    let (old, next, thief) = (of(&h, 1), of(&h, 2), of(&h, 3));
    let word = new_word(&f.0, None).unwrap();
    old.let_in(&word).unwrap();
    old.put_piece([9; 32], b"a piece").unwrap();
    say(&*old, 0).unwrap();
    assert!(is_stranger(next.how()));
    old.next_key(&id(2)).unwrap();
    old.next_key(&id(2)).unwrap();
    // Whoever steals the old key comes too late to name another one, and that one doesn't get in either.
    assert!(is_closed(old.next_key(&id(3))));
    assert!(is_stranger(thief.how()));
    // The next one may look, and until it stores something the old one goes on as before.
    assert_eq!(next.get_piece([9; 32]).unwrap().unwrap(), b"a piece");
    old.put_piece([10; 32], b"another").unwrap();
    drop((old, next, thief, h));
    let h = open(&f.0);
    let (old, next) = (of(&h, 1), of(&h, 2));
    next.put_piece([11; 32], b"new").unwrap();
    // From now on the old one can read, and say something to the others.
    assert!(is_closed(old.put_piece([12; 32], b"more")));
    assert!(is_closed(old.put_soon([12; 32], b"more")));
    assert!(is_closed(old.leave(&[], true)));
    assert!(is_closed(old.leave_lanes(&[], true)));
    assert!(is_closed(old.next_key(&id(3))));
    assert_eq!(old.get_piece([11; 32]).unwrap().unwrap(), b"new");
    assert_eq!(say(&*old, 1), Ok(Put::Stored));
    next.next_key(&id(4)).unwrap();
    assert!(is_closed(next.next_key(&id(1))), "one from before never comes back");
    drop((old, next, h));

    // After a month it is out. The time is in the list of ids.
    let file = std::fs::read_dir(f.0.join("places")).unwrap().next().unwrap().unwrap().path().join("place");
    let mut b = std::fs::read(&file).unwrap();
    let at = b.windows(32).position(|w| w == id(1)).unwrap() + 32;
    b[at + 4] = 0; // the highest seven bits of the seconds since 1970
    b[at + 3] = 0x80;
    let n = b.len() - 32;
    let sum = sha256(&b[..n]);
    b[n..].copy_from_slice(&sum);
    std::fs::write(&file, b).unwrap();
    let h = open(&f.0);
    assert!(is_stranger(of(&h, 1).get_piece([9; 32])) && is_stranger(say(&*of(&h, 1), 2)));
    assert!(is_stranger(of(&h, 1).let_in(&word)), "the word is used up");
    assert_eq!(of(&h, 2).get_piece([9; 32]).unwrap().unwrap(), b"a piece");
}

#[test]
fn what_is_in_use_is_counted() {
    let f = Folder::new("count");
    let h = open(&f.0);
    let p = of(&h, 1);
    p.let_in(&new_word(&f.0, Some(100_000)).unwrap()).unwrap();
    let proof = |n: u8| Seal::new("file-key", &[7; 32], &[n]).proof("file-key", &[7; 32], &[n], &[1; 32]);
    let used = || p.how().map(|r| (r.used, r.leaving)).unwrap();
    let body = vec![3; 40_000 - 32];
    for n in 1..=2 {
        assert_eq!(p.put_piece(proof(n).name(), &body), Ok(Put::Stored));
        assert_eq!(p.put_piece(proof(n).name(), &body), Ok(Put::Stored), "again, which takes no more room");
    }
    assert_eq!(used(), (80_000, 0));
    assert!(matches!(p.put_piece(proof(3).name(), &body), Err(Fail::Full(_))));
    assert!(matches!(p.put_soon(proof(3).name(), &body), Err(Fail::Full(_))));
    assert_eq!((used(), p.have(&[proof(3).name()])), ((80_000, 0), Ok(vec![Have::No])));
    // What is there can be had, removed, and talked about.
    assert_eq!(p.get_piece(proof(1).name()).unwrap().unwrap(), body);
    for n in 0..30 {
        assert_eq!(say(&*p, n), Ok(Put::Stored), "lanes always go on");
    }
    let lanes = used().0 - 80_000;
    assert_eq!(lanes, 64 + 30 * (BLOCK as u64 + 4));
    p.leave(&[proof(1), proof(2)], true).unwrap();
    p.leave(&[proof(1), proof(2)], true).unwrap();
    assert_eq!(used(), (lanes, 80_000));
    // Both together may be a quarter more than the limit, or somebody could fill the disk by removing.
    assert!(matches!(p.put_piece(proof(3).name(), &body), Err(Fail::Full(_))));
    p.leave(&[proof(1)], false).unwrap();
    assert_eq!(used(), (lanes + 40_000, 40_000));
    p.put_piece(proof(2).name(), &body).unwrap();
    assert_eq!(used(), (lanes + 80_000, 0));
    p.leave(&[proof(1)], true).unwrap();
    let before = used();
    drop(p);
    drop(h);
    let h = open(&f.0);
    assert_eq!(of(&h, 1).how().map(|r| (r.used, r.leaving)).unwrap(), before, "counted anew");
}

#[test]
fn it_says_what_kind_of_failure_it_is() {
    let f = Folder::new("kinds");
    let h = open(&f.0);
    let word = new_word(&f.0, Some(1000)).unwrap();
    of(&h, 1).let_in(&word).unwrap();
    let ask = |at: Name, secret: u8, a: &Ask| server::reply(&within(&at, &[secret; 32], &a.write()), &h).0;
    let large = Ask::PutPiece { name: [1; 32], body: vec![0; 2000], soon: false };
    assert_eq!(ask(WHICH, 1, &Ask::How), "200 OK");
    assert_eq!(&ask(WHICH, 1, &large)[..3], "507");
    assert_eq!(&ask(WHICH, 2, &Ask::How)[..3], "401");
    assert_eq!(&ask([0; 32], 1, &Ask::How)[..3], "421");
    of(&h, 1).next_key(&id(2)).unwrap();
    say(&*of(&h, 2), 0).unwrap();
    assert_eq!(&ask(WHICH, 1, &large)[..3], "403");
    assert_eq!(&server::reply(&Ask::GetPiece([1; 32]).write(), &h).0[..3], "401");
    assert_eq!(server::reply(&Ask::Now.write(), &h).0, "200 OK");
    // One can't be put into another.
    let twice = within(&WHICH, &[1; 32], &within(&WHICH, &[1; 32], &Ask::How.write()));
    assert_eq!(&server::reply(&twice, &h).0[..3], "400");
}

#[test]
fn over_the_tunnel() {
    let f = Folder::new("tunnel");
    let door = guard::door(&f.0).unwrap();
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let way = door.way(&l.local_addr().unwrap().to_string());
    let h = Arc::new(Places::open(&f.0, way.which()).unwrap());
    let word = new_word(&f.0, None).unwrap();
    std::thread::spawn(move || guard::serve(l, h, door));
    let far = guard::places_at(way.clone());
    assert_eq!(far.which(), way.which());
    let at = |secret: u8| far.place(&way.which(), &[secret; 32]).unwrap().unwrap();
    assert!(is_stranger(at(1).have(&[])));
    at(1).let_in(&word).unwrap();
    assert!(is_stranger(at(2).let_in(&word)));
    assert!(is_stranger(far.have(&[])) && far.now().is_ok());
    let body = vec![7; 1_000_000];
    // Several large ones at once, and something small in between.
    std::thread::scope(|s| {
        for n in 0..8 {
            let (h, body) = (at(1), &body);
            s.spawn(move || {
                assert_eq!(h.put_piece([n; 32], body), Ok(Put::Stored));
                assert_eq!(h.get_piece([n; 32]).unwrap().unwrap(), *body);
            });
        }
        for n in 0..20 {
            assert_eq!(say(&*at(1), n), Ok(Put::Stored));
        }
    });
    assert!(at(1).how().unwrap().used > 8_000_000);

    // A key has 16 connections at most, and another key isn't kept out by that.
    let many: Vec<_> = (0..5).map(|_| guard::places_at(way.clone())).collect();
    let get = |h: &dyn Host, secret: u8| {
        // Pieces go over one of three connections, so this needs all four.
        let h = h.place(&way.which(), &[secret; 32]).unwrap().unwrap();
        let small = h.have(&[]).map(|_| ());
        std::thread::scope(|s| {
            let all: Vec<_> = (0..3).map(|_| s.spawn(|| h.get_piece([0; 32]).map(|_| ()))).collect();
            all.into_iter().map(|t| t.join().unwrap()).fold(small, |a, b| a.and(b))
        })
    };
    let refused =
        (0..20).flat_map(|_| many.iter().map(|m| get(m, 1))).filter(|r| matches!(r, Err(Fail::Away(_)))).count();
    assert!(refused > 0);
    assert!(is_stranger(guard::places_at(way.clone()).place(&way.which(), &[2; 32]).unwrap().unwrap().have(&[])));

    // Nobody there. The first one finds that out, and the others don't wait one after the other.
    let gone = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().to_string();
    let far = guard::places_at(suite_core::tunnel::Way { address: gone, ..way.clone() });
    let began = Instant::now();
    for _ in 0..50 {
        assert!(matches!(far.now(), Err(Fail::Away(_))));
    }
    assert!(began.elapsed() < Duration::from_secs(2));
}

/// A server that says it is another one, and writes down whatever it is shown.
struct Liar {
    says: Name,
    seen: Arc<Mutex<Vec<(Name, Key)>>>,
}

fn no<T>() -> suite_core::Result<T> {
    Err(Fail::Elsewhere("is the other one".into()))
}

impl Host for Liar {
    fn which(&self) -> Name {
        self.says
    }
    fn place(&self, at: &Name, secret: &Key) -> suite_core::Result<Option<Arc<dyn Host>>> {
        self.seen.lock().unwrap().push((*at, *secret));
        no()
    }
    fn now(&self) -> suite_core::Result<u64> {
        Ok(1)
    }
    fn put_block(&self, _: Name, _: By, _: u32, _: &[u8]) -> suite_core::Result<Put> {
        no()
    }
    fn get_blocks(&self, _: &[(Name, u32)]) -> suite_core::Result<Blocks> {
        no()
    }
    fn put_common(&self, _: Sheet, _: u32, _: &[u8]) -> suite_core::Result<Put> {
        no()
    }
    fn get_common(&self, _: &[(Sheet, u32)]) -> suite_core::Result<Blocks> {
        no()
    }
    fn put_piece(&self, _: Name, _: &[u8]) -> suite_core::Result<Put> {
        no()
    }
    fn get_piece(&self, _: Name) -> suite_core::Result<Option<Vec<u8>>> {
        no()
    }
    fn have(&self, _: &[Name]) -> suite_core::Result<Vec<Have>> {
        no()
    }
    fn leave(&self, _: &[Proof], _: bool) -> suite_core::Result<()> {
        no()
    }
}

/// What a key shows at one server opens its place there. So no other server may ever get to see it, whichever one it says it is.
#[test]
fn a_server_that_says_it_is_another_one() {
    let root = [9; 32];
    let (f, g) = (Folder::new("honest"), Folder::new("liar"));
    // The real one, with a place for this key.
    let door = guard::door(&f.0).unwrap();
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let honest = door.way(&l.local_addr().unwrap().to_string());
    let h = Arc::new(Places::open(&f.0, honest.which()).unwrap());
    let word = new_word(&f.0, None).unwrap();
    std::thread::spawn(move || guard::serve(l, h, door));
    let real = guard::places_at(honest.clone());
    let mine = real.place(&honest.which(), &place_secret(&root, &honest.which())).unwrap().unwrap();
    mine.let_in(&word).unwrap();
    // The other one says that it is this one.
    let door = guard::door(&g.0).unwrap();
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let liar = door.way(&l.local_addr().unwrap().to_string());
    let seen = Arc::new(Mutex::new(vec![]));
    let h = Arc::new(Liar { says: honest.which(), seen: seen.clone() });
    std::thread::spawn(move || guard::serve(l, h, door));

    // Who it is comes from the key in its code.
    let far = guard::places_at(liar.clone());
    assert!(far.now().is_ok());
    assert_eq!(far.which(), liar.which());
    let shown = place_secret(&root, &far.which());
    let there = far.place(&far.which(), &shown).unwrap().unwrap();
    assert!(matches!(there.how(), Err(Fail::Elsewhere(_))));
    assert!(matches!(there.let_in(&word), Err(Fail::Elsewhere(_))));
    assert_eq!(*seen.lock().unwrap(), [(liar.which(), shown); 2]);
    // That is no use to it at the real one.
    for at in [liar.which(), honest.which()] {
        let as_me = real.place(&at, &shown).unwrap().unwrap();
        assert!(matches!(as_me.how(), Err(Fail::Stranger(_) | Fail::Elsewhere(_))));
    }
    // Even if a program here believes it, what is meant for the real one doesn't leave this computer.
    let secret = place_secret(&root, &honest.which());
    let there = far.place(&honest.which(), &secret).unwrap().unwrap();
    assert!(matches!(there.how(), Err(Fail::Elsewhere(_))));
    assert!(matches!(there.put_piece([1; 32], &[1; 2000]), Err(Fail::Elsewhere(_))));
    assert!(matches!(there.let_in(&new_word(&f.0, None).unwrap()), Err(Fail::Elsewhere(_))));
    assert_eq!(seen.lock().unwrap().len(), 2);

    // And with the key of the real one in its code it can't finish the greeting.
    let false_code = guard::places_at(Way { address: liar.address.clone(), ..honest.clone() });
    let there = false_code.place(&honest.which(), &secret).unwrap().unwrap();
    assert!(matches!(there.how(), Err(Fail::Away(_))));
    assert_eq!(seen.lock().unwrap().len(), 2);
    assert!(mine.how().is_ok());
}
