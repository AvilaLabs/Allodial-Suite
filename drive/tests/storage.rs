//! Two computers and a server of one's own between them. The server is the program itself, and it is killed in the middle.

use allodial_drive::storage::Storage;
use allodial_drive::{host, outside};
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::sleep;
use std::time::{Duration, Instant};
use suite_core::crypto::{piece_name, Key};
use suite_core::drive::{hex, Drive};
use suite_core::host::{Have, Host, Name};
use suite_core::rows::{place_id, place_secret};
use suite_core::Fail;
use suite_host::places::Invitation;
use suite_host::server::reply;
use suite_host::{within, Ask};

const ROOT: Key = [21; 32];
const PROGRAM: &str = env!("CARGO_BIN_EXE_allodial-drive");

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let p = PathBuf::from("/dev/shm").join(format!("allodial-storage-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        Folder(p)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A server that ends with the test.
struct Server {
    folder: PathBuf,
    address: String,
    runs: Option<Child>,
    /// The code that it printed when it was new.
    code: String,
}

impl Server {
    fn new(folder: PathBuf) -> Server {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let mut s = Server { folder, address: format!("127.0.0.1:{port}"), runs: None, code: String::new() };
        s.code = s.start().expect("a new server prints a code");
        s
    }

    /// Runs it, and gives the code if it prints one.
    fn start(&mut self) -> Option<String> {
        let mut p = Command::new(PROGRAM)
            .args(["serve".as_ref(), self.folder.as_os_str(), self.address.as_ref()])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut code = None;
        let mut lines = BufReader::new(p.stdout.take().unwrap()).lines();
        for l in &mut lines {
            let l = l.unwrap();
            if l.starts_with("allodrive1") {
                code = Some(l);
            } else if l.starts_with("Stop with") {
                break;
            }
        }
        std::thread::spawn(move || lines.for_each(drop));
        self.runs = Some(p);
        code
    }

    fn kill(&mut self) {
        if let Some(mut p) = self.runs.take() {
            p.kill().unwrap();
            p.wait().unwrap();
        }
    }

    fn another(&self, gb: Option<&str>) -> String {
        let out = Command::new(PROGRAM).arg("place").arg(&self.folder).args(gb).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        let text = String::from_utf8(out.stdout).unwrap();
        text.lines().find(|l| l.starts_with("allodrive1")).unwrap().into()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.kill();
    }
}

fn storage(home: &Path) -> Arc<Storage> {
    let (here, _) = host(home).unwrap();
    Arc::new(Storage::open(home.into(), Arc::new(here)).unwrap())
}

/// Opens it again and again, as a program does that is started again. The host is the same one, since only one can use its folder.
fn starts(home: &Path) -> impl Fn() -> suite_core::Result<Arc<Storage>> {
    let (home, here) = (home.to_path_buf(), Arc::new(host(home).unwrap().0));
    move || Storage::open(home.clone(), here.clone()).map(Arc::new)
}

fn wrong(s: &Storage, what: &str) -> String {
    match s.ask(what) {
        Err(Fail::Disk(m)) => m,
        r => panic!("{what}: {r:?}"),
    }
}

fn at(s: &Storage, code: &str) -> (Name, Arc<dyn Host>) {
    let at = Invitation::read(code).unwrap().way.which();
    (at, s.place(&at, &place_secret(&ROOT, &at)).unwrap().unwrap())
}

/// What is in a folder, without what Drive keeps in it for itself.
fn files(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    for e in fs::read_dir(dir).unwrap() {
        let e = e.unwrap();
        let name = e.file_name().into_string().unwrap();
        if e.file_type().unwrap().is_file() && !name.starts_with('.') {
            out.insert(name, fs::read(e.path()).unwrap());
        }
    }
    out
}

/// Rounds until nothing is left to do. What can't be reached for a moment comes later.
fn settle(all: &mut [&mut Drive], done: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(120);
    let mut calm = 0;
    while calm < 3 {
        assert!(Instant::now() < end, "it never ends: {:?}", all.iter().map(|d| &d.status).collect::<Vec<_>>());
        let mut well = true;
        for d in all.iter_mut() {
            match d.round().and_then(|()| d.beat()).map(|_| ()) {
                Ok(()) => {}
                Err(e) if e.passes() => well = false,
                Err(e) => panic!("{e}"),
            }
            well &= d.status.safe;
        }
        calm = if well && done() { calm + 1 } else { 0 };
        sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_code_opens_one_place() {
    let f = Folder::new("code");
    let server = Server::new(f.0.join("server"));
    let s = storage(&f.0.join("home"));
    assert!(wrong(&s, "look nonsense").contains("isn’t a server code"));
    let half = &server.code[..server.code.len() - 3];
    assert!(wrong(&s, &format!("look {half}")).contains("isn’t a server code"));
    // A camera reads capital letters.
    let looked = s.ask(&format!("look {}", server.code.to_ascii_uppercase())).unwrap();
    assert!(looked.contains("\"server\":null") && looked.contains("\"begun\":false"), "{looked}");
    assert!(!f.0.join("home/server.next").exists() && !f.0.join("home/server").exists());

    let word = Invitation::read(&server.code).unwrap().word;
    let (at, place) = at(&s, &server.code);
    assert!(matches!(place.have(&[]), Err(Fail::Stranger(_))));
    place.let_in(&word).unwrap();
    place.let_in(&word).unwrap(); // the answer may have been lost
    assert_eq!(place.have(&[]), Ok(vec![]));
    let other = s.place(&at, &place_secret(&[22; 32], &at)).unwrap().unwrap();
    assert!(matches!(other.let_in(&word), Err(Fail::Stranger(_))));
    let more = Invitation::read(&server.another(Some("2"))).unwrap();
    assert_eq!(more.way.which(), at);
    other.let_in(&more.word).unwrap();
    assert_eq!((other.how().unwrap().limit, place.how().unwrap().limit), (Some(2_000_000_000), None));

    // Somebody else has seen a code, so it is made useless.
    let seen = Invitation::read(&server.another(None)).unwrap();
    let void = |f: &Path| Command::new(PROGRAM).arg("place").arg(f).arg("--void").output().unwrap();
    let said = String::from_utf8(void(&server.folder).stdout).unwrap();
    assert!(said.contains("One unused code opens nothing"), "{said}");
    let third = s.place(&at, &place_secret(&[33; 32], &at)).unwrap().unwrap();
    assert!(matches!(third.let_in(&seen.word), Err(Fail::Stranger(_))));
    assert!(place.how().is_ok() && other.how().is_ok());
    assert!(!void(&f.0.join("home")).status.success());
}

#[test]
fn it_rests_while_nobody_looks() {
    let f = Folder::new("rests");
    let mut server = Server::new(f.0.join("server"));
    let (here, _) = host(&f.0.join("home")).unwrap();
    let many = Arc::new(AtomicUsize::new(0));
    let dial = {
        let many = many.clone();
        Arc::new(move |a: &str| {
            many.fetch_add(1, Ordering::SeqCst);
            suite_host::guard::dial(a)
        })
    };
    let s = Arc::new(Storage::open_over(f.0.join("home"), Arc::new(here), dial).unwrap());
    s.ask(&format!("look {}", server.code)).unwrap();
    let (_, place) = at(&s, &server.code);
    place.let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
    place.put_piece([7; 32], &[1; 2000]).unwrap();
    let dialed = || many.load(Ordering::SeqCst);
    assert!(dialed() >= 2);

    s.rest(true);
    let before = dialed();
    let start = Instant::now();
    for _ in 0..100 {
        assert!(matches!(place.how(), Err(Fail::Away(_))));
        assert!(matches!(place.put_piece([8; 32], &[1; 2000]), Err(Fail::Away(_))));
    }
    assert!(start.elapsed() < Duration::from_secs(1));
    // What is on this computer still opens.
    s.place(&[0; 32], &[0; 32]).unwrap().unwrap().now().unwrap();
    // The one that tries to reach a server again stops as well.
    s.rest(false);
    assert!(place.how().is_ok(), "at once");
    server.kill();
    assert!(matches!(place.how(), Err(Fail::Away(_))));
    s.rest(true);
    let before = (before, dialed()).1;
    sleep(Duration::from_secs(9));
    assert_eq!(dialed(), before);
    server.start();
    s.rest(false);
    assert!(place.how().is_ok(), "at once, and not only after the next try");
    assert_eq!(place.have(&[[7; 32], [8; 32]]).unwrap(), [Have::Yes, Have::No]);

    // A connection that is made while it goes to rest ends too.
    for n in 0..20 {
        let asks = {
            let place = place.clone();
            std::thread::spawn(move || _ = place.get_piece([7; 32]))
        };
        sleep(Duration::from_millis(n % 5));
        s.rest(true);
        asks.join().unwrap();
        let before = dialed();
        assert!(place.how().is_err());
        assert_eq!(dialed(), before);
        s.rest(false);
    }
}

#[test]
fn it_goes_on_where_it_stopped() {
    let f = Folder::new("stopped");
    let mut server = Server::new(f.0.join("server"));
    let (home, look) = (f.0.join("home"), format!("look {}", server.code));
    let which = Invitation::read(&server.code).unwrap().way.which();
    let start = starts(&home);
    // A look isn't a yes, so it is forgotten.
    start().unwrap().ask(&look).unwrap();
    assert!(start().unwrap().ask("").unwrap().contains("\"next\":null"));
    assert!(wrong(&start().unwrap(), "begin").contains("No server is set up"));
    // After a yes it goes on, until somebody stops it.
    let s = start().unwrap();
    s.ask(&look).unwrap();
    s.ask("begin").unwrap();
    let s = start().unwrap();
    assert!(s.ask("").unwrap().contains("\"begun\":true"));
    assert_eq!(s.which(), [0; 32]);
    s.ask("stop").unwrap();
    assert!(start().unwrap().ask("").unwrap().contains("\"next\":null"));
    // Stopped between the two steps of changing over.
    s.ask(&look).unwrap();
    s.ask("begin").unwrap();
    let next = fs::read(home.join("server.next")).unwrap();
    s.ask("near").unwrap();
    s.ask("use").unwrap();
    fs::write(home.join("server.next"), next).unwrap();
    let s = start().unwrap();
    let is = s.ask("").unwrap();
    assert!(is.contains("\"next\":null") && is.contains("\"near\":true") && s.which() == which, "{is}");
    assert!(!home.join("server.next").exists());
    // Only a server that let nobody in yet can be dropped like that.
    s.ask("stop").unwrap();
    assert_eq!(s.which(), which);

    // The same server somewhere else is all right, and another one at the same address isn't.
    let was = server.address.clone();
    assert!(wrong(&s, "address 127.0.0.1:1").contains("Nothing was changed"));
    server.kill();
    server.address = format!("127.0.0.1:{}", TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port());
    assert!(server.start().is_some(), "it prints a code for as long as nobody has a place there");
    s.ask(&format!("address {}", server.address)).unwrap();
    assert!(start().unwrap().ask("").unwrap().contains(&server.address));
    let mut thief = Server { folder: f.0.join("thief"), address: was.clone(), runs: None, code: String::new() };
    thief.start().unwrap();
    let m = wrong(&s, &format!("address {was}"));
    assert!(m.contains("Nothing was changed"), "{m}");
    assert!(start().unwrap().ask("").unwrap().contains(&server.address));

    // Damage is said, and never taken for no server.
    let whole = fs::read_to_string(home.join("server")).unwrap();
    fs::write(home.join("server"), &whole[..40]).unwrap();
    assert!(start().is_err());
}

/// The page says with each request which server it means. What it shows for one never goes to another, whichever is in use by then.
#[test]
fn what_is_meant_for_one_server_goes_to_no_other() {
    let f = Folder::new("meant");
    let (one, two) = (Server::new(f.0.join("one")), Server::new(f.0.join("two")));
    let which = |s: &Server| Invitation::read(&s.code).unwrap().way.which();
    let s = storage(&f.0.join("home"));
    let looked = s.ask(&format!("look {}", one.code)).unwrap();
    // The page learns it from the code that somebody gave, and not from the server.
    assert!(looked.contains(&format!("\"at\":\"{}\"", hex(&which(&one)))), "{looked}");
    s.ask("first").unwrap();
    let ask = |at: Name| {
        let request = within(&at, &place_secret(&ROOT, &at), &Ask::Have(vec![]).write());
        reply(&request, &*s).0[..3].to_string()
    };
    assert_eq!(ask(which(&one)), "401", "it is asked, and doesn't know the key yet");
    assert_eq!(ask(which(&two)), "421", "nobody is asked");
}

#[test]
fn a_first_start_can_take_another_server_after_all() {
    let f = Folder::new("first");
    let server = Server::new(f.0.join("server"));
    let start = starts(&f.0.join("home"));
    let s = start().unwrap();
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("first").unwrap();
    assert!(start().unwrap().ask("").unwrap().contains("\"new\":true"));
    s.ask("stop").unwrap();
    assert_eq!((s.which(), start().unwrap().which()), ([0; 32], [0; 32]));
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("first").unwrap();
    s.ask("in").unwrap();
    s.ask("stop").unwrap();
    assert_ne!(start().unwrap().which(), [0; 32]);
}

#[test]
fn two_computers_and_a_server_that_is_killed() {
    let f = Folder::new("two");
    let mut server = Server::new(f.0.join("server"));
    let word = Invitation::read(&server.code).unwrap().word;
    let (home, dir) = (f.0.join("one"), f.0.join("one's files"));
    fs::create_dir_all(&dir).unwrap();
    for i in 0..40usize {
        fs::write(dir.join(format!("{i}.txt")), vec![i as u8; i * 9000 + 1]).unwrap();
    }
    fs::write(dir.join("large"), vec![7; 5_000_000]).unwrap();
    let s = storage(&home);
    let mut one = Drive::create(&dir, vec![ROOT], outside(s.clone())).unwrap().0;
    settle(&mut [&mut one], || true);

    // Somebody says yes. The page would bring the pieces first, and here the folder does all of it.
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("begin").unwrap();
    at(&s, &server.code).1.let_in(&word).unwrap();
    s.ask("near").unwrap();
    s.ask("use").unwrap();
    let start = Instant::now();
    let mut kills = 0;
    while !(one.status.safe && one.at() == s.which()) {
        assert!(start.elapsed() < Duration::from_secs(120));
        if kills < 5 {
            let folder = server.folder.clone();
            let mut p = server.runs.take().unwrap();
            let later = std::thread::spawn(move || {
                sleep(Duration::from_millis(15 * kills + 5));
                p.kill().unwrap();
                p.wait().unwrap();
                folder
            });
            let _ = one.round().and_then(|()| one.beat());
            later.join().unwrap();
            // It says that it waits, and never that it is safe there.
            assert!(!(one.status.safe && one.at() == s.which()) || one.round().is_err() || !one.status.online);
            server.start();
            kills += 1;
        }
        // The program on this side stops as well.
        if kills == 3 {
            drop(one);
            one = Drive::open(&dir, &[ROOT], outside(s.clone())).unwrap();
        }
        let _ = one.round().and_then(|()| one.beat());
        sleep(Duration::from_millis(30));
    }

    // Another computer with the same code. The word is used up by now, and the key is known.
    let (home2, dir2) = (f.0.join("two"), f.0.join("two's files"));
    fs::create_dir_all(&dir2).unwrap();
    let s2 = storage(&home2);
    s2.ask(&format!("look {}", server.code)).unwrap();
    s2.ask("first").unwrap();
    let mut two = Drive::create(&dir2, vec![ROOT], outside(s2.clone())).unwrap().0;
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
    assert_eq!(files(&dir2).len(), 41);
    // Nothing of it is on this computer besides the files, unless somebody wants that.
    assert!(fs::read_dir(home2.join("host/pieces")).map_or(0, |d| d.count()) == 0);

    // Both change something while the server is away, and one of them is told that it can't be reached.
    server.kill();
    fs::write(dir.join("new on one"), b"one").unwrap();
    fs::write(dir2.join("new on two"), b"two").unwrap();
    fs::remove_file(dir2.join("3.txt")).unwrap();
    for _ in 0..3 {
        let _ = (one.round(), two.round());
        assert!(!one.status.safe && !two.status.safe);
    }
    server.start();
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
    let all = files(&dir);
    assert_eq!((all.len(), all.contains_key("3.txt")), (42, false));
    assert_eq!((&all["new on one"][..], &all["new on two"][..]), (&b"one"[..], &b"two"[..]));

    // Files that opened here without a connection before they were moved still do.
    server.kill();
    let near = at(&s, &server.code).1;
    let (all, ..) = one.all_pieces();
    let there = all.iter().filter(|(key, hash, _)| near.get_piece(piece_name(key, hash)).is_ok_and(|p| p.is_some()));
    assert!(there.count() >= all.len() - 1, "only what the other computer wrote may be missing");
}

/// From one server to another, with the second computer coming after, and back to this computer. Servers and programs stop on the way.
#[test]
fn to_another_server_and_back() {
    let f = Folder::new("on");
    let (mut first, mut second) = (Server::new(f.0.join("first")), Server::new(f.0.join("second")));
    let (home, dir, home2, dir2) = (f.0.join("one"), f.0.join("one's"), f.0.join("two"), f.0.join("two's"));
    fs::create_dir_all(&dir).unwrap();
    fs::create_dir_all(&dir2).unwrap();
    for i in 0..30usize {
        fs::write(dir.join(format!("{i}.txt")), vec![i as u8; i * 9000 + 1]).unwrap();
    }
    let (start, start2) = (starts(&home), starts(&home2));
    let word = |code: &str| Invitation::read(code).unwrap().word;
    let mut s = start().unwrap();
    s.ask(&format!("look {}", first.code)).unwrap();
    at(&s, &first.code).1.let_in(&word(&first.code)).unwrap();
    s.ask("first").unwrap();
    s.ask("in").unwrap();
    let mut one = Drive::create(&dir, vec![ROOT], outside(s.clone())).unwrap().0;
    settle(&mut [&mut one], || true);
    let s2 = start2().unwrap();
    s2.ask(&format!("look {}", first.code)).unwrap();
    s2.ask("first").unwrap();
    s2.ask("in").unwrap();
    let mut two = Drive::create(&dir2, vec![ROOT], outside(s2.clone())).unwrap().0;
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));

    // Looking at another one changes nothing, and neither does a yes until all of it is there.
    s.ask(&format!("look {}", second.code)).unwrap();
    assert_eq!(s.which(), at(&s, &first.code).0);
    s.ask("begin").unwrap();
    assert_eq!(wrong(&s, "home"), "Your files are already being moved. Cancel that first.");
    at(&s, &second.code).1.let_in(&word(&second.code)).unwrap();
    s.ask("use").unwrap();
    assert!(!one.status.safe || one.at() != s.which());

    // The old server is needed until everything was read there, also after a new start, and it is away for a while.
    first.kill();
    drop(one);
    drop(s);
    s = start().unwrap();
    assert_eq!(s.which(), at(&s, &second.code).0);
    fs::write(dir.join("while it moves"), b"one").unwrap();
    fs::write(dir2.join("still at the first"), b"two").unwrap();
    if let Ok(mut d) = Drive::open(&dir, &[ROOT], outside(s.clone())) {
        for _ in 0..3 {
            let _ = d.round();
            assert!(!(d.status.safe && d.at() == s.which()), "the old one can't be read yet");
        }
    }
    first.start();
    settle(&mut [&mut two], || true);
    one = Drive::open(&dir, &[ROOT], outside(s.clone())).unwrap();
    settle(&mut [&mut one], || one_has(&dir, "still at the first"));
    assert_eq!(one.at(), at(&s, &second.code).0);
    assert_eq!(one.gone_on(), None);

    // The other computer hears of it, and the code that it hears has no word in it. It goes along when somebody has agreed.
    settle(&mut [&mut two], || true);
    let code = two.gone_on().expect("it was said at the first server").to_string();
    assert_eq!((word(&code), Invitation::read(&code).unwrap().way.which()), ([0; 16], one.at()));
    let known = s2.ask(&format!("read {code}")).unwrap();
    assert!(known.contains(&second.address), "{known}");
    s2.ask(&format!("look {code}")).unwrap();
    s2.ask("begin").unwrap();
    s2.ask("use").unwrap();
    second.kill();
    assert!(two.round().is_err() || !two.status.safe);
    second.start();
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
    assert_eq!((two.gone_on(), two.at()), (None, one.at()));
    first.kill();
    fs::write(dir.join("only at the second"), b"x").unwrap();
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));

    // Back to this computer. The other one stays at the server and isn't told to go anywhere.
    s.ask("home").unwrap();
    s.ask("begin").unwrap();
    assert!(fs::read_to_string(home.join("server.next")).unwrap().starts_with("here"));
    s.ask("use").unwrap();
    assert_eq!(s.which(), [0; 32]);
    drop(one);
    drop(s);
    s = start().unwrap();
    assert_eq!(s.which(), [0; 32]);
    one = Drive::open(&dir, &[ROOT], outside(s.clone())).unwrap();
    settle(&mut [&mut one], || true);
    second.kill();
    fs::write(dir.join("only here"), b"y").unwrap();
    settle(&mut [&mut one], || true);
    assert_eq!((one.at(), one.gone_on()), ([0; 32], None));
    let (all, ..) = one.all_pieces();
    let here = s.place(&[0; 32], &ROOT).unwrap().unwrap();
    assert!(all.iter().all(|(key, hash, _)| here.get_piece(piece_name(key, hash)).unwrap().is_some()));
    second.start();
    settle(&mut [&mut two], || true);
    assert_eq!(two.gone_on(), None);
    assert!(!files(&dir2).contains_key("only here"));
}

/// The keys that come one after the other from the same words, and that of a thief.
const KEYS: [Key; 5] = [ROOT, [22; 32], [23; 32], [24; 32], [25; 32]];
const THIEF: Key = [66; 32];

fn with_key(s: &Storage, code: &str, root: &Key) -> Arc<dyn Host> {
    let at = Invitation::read(code).unwrap().way.which();
    s.place(&at, &place_secret(root, &at)).unwrap().unwrap()
}

/// Says at the server which key comes next, as whoever has the key `with` can do.
fn names(s: &Storage, code: &str, with: &Key, next: &Key) -> suite_core::Result<()> {
    let at = Invitation::read(code).unwrap().way.which();
    with_key(s, code, with).next_key(&place_id(next, &at))
}

fn is_closed<T>(r: suite_core::Result<T>) -> bool {
    matches!(r, Err(Fail::Closed(_)))
}

/// Moves to this server, and opens the place there under `root`.
fn go(s: &Storage, code: &str, root: &Key) {
    s.ask(&format!("look {code}")).unwrap();
    s.ask("begin").unwrap();
    with_key(s, code, root).let_in(&Invitation::read(code).unwrap().word).unwrap();
    s.ask("use").unwrap();
}

/// Back to this computer.
fn home(s: &Storage) {
    for what in ["home", "begin", "use"] {
        s.ask(what).unwrap();
    }
}

/// Somebody who stole a computer has its key, and names one of their own as the next. If the owner has said it first, that comes too late, also
/// after the key was changed once and twice, and at each server that the files were moved to.
#[test]
fn a_thief_cannot_name_the_next_key() {
    let f = Folder::new("names");
    let (first, second) = (Server::new(f.0.join("first")), Server::new(f.0.join("second")));
    let (dir, s) = (f.0.join("one's"), starts(&f.0.join("one"))().unwrap());
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("a"), b"a").unwrap();
    let mut one = Drive::create(&dir, vec![KEYS[0]], outside(s.clone())).unwrap().0;
    settle(&mut [&mut one], || true);
    go(&s, &first.code, &KEYS[0]);
    let next = |code: &str, root: &Key| with_key(&s, code, root).how().unwrap().next;
    // Only the key in use hears whether there is a next one.
    assert_eq!(next(&first.code, &KEYS[0]), Some(false));
    names(&s, &first.code, &KEYS[0], &KEYS[1]).unwrap();
    assert_eq!((next(&first.code, &KEYS[0]), next(&first.code, &KEYS[1])), (Some(true), None));
    settle(&mut [&mut one], || true);
    for (server, other, n) in [(&first, &second, 0), (&second, &first, 1)] {
        assert!(is_closed(names(&s, &server.code, &KEYS[n], &THIEF)));
        one.next_generation_and(&KEYS[n..n + 2], Some(&KEYS[n + 2])).unwrap();
        settle(&mut [&mut one], || true);
        assert_eq!(next(&server.code, &KEYS[n + 1]), Some(true), "it is said in the same go");
        assert_eq!(next(&server.code, &KEYS[n]), None);
        assert!(is_closed(names(&s, &server.code, &KEYS[n], &THIEF)));
        assert!(is_closed(names(&s, &server.code, &KEYS[n + 1], &THIEF)));
        if n == 0 {
            go(&s, &other.code, &KEYS[1]);
            names(&s, &other.code, &KEYS[1], &KEYS[2]).unwrap();
            settle(&mut [&mut one], || true);
        }
    }
    assert_eq!(one.roots(), &KEYS[..3]);
    assert_eq!(files(&dir).len(), 1);
}

/// The key was changed twice before Drive heard of it, and the server expects the one in between.
#[test]
fn a_key_that_was_skipped() {
    let f = Folder::new("skipped");
    let server = Server::new(f.0.join("server"));
    let (dir, s) = (f.0.join("one's"), starts(&f.0.join("one"))().unwrap());
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("a"), b"a").unwrap();
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("first").unwrap();
    s.ask("in").unwrap();
    with_key(&s, &server.code, &KEYS[0]).let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
    let mut one = Drive::create(&dir, KEYS[..3].to_vec(), outside(s.clone())).unwrap().0;
    settle(&mut [&mut one], || true);
    assert!(is_closed(names(&s, &server.code, &KEYS[0], &THIEF)));
    one.next_generation(&KEYS[..3]).unwrap();
    settle(&mut [&mut one], || true);
    assert_eq!(one.roots().last(), Some(&KEYS[2]));
}

/// The key was changed twice while this computer was off, and by now the server has forgotten the one here and the one in between.
#[test]
fn a_computer_that_was_off_for_long() {
    let f = Folder::new("off");
    let mut server = Server::new(f.0.join("server"));
    let (dir, dir2) = (f.0.join("one's"), f.0.join("two's"));
    let (s, s2) = (starts(&f.0.join("one"))().unwrap(), starts(&f.0.join("two"))().unwrap());
    for (d, s) in [(&dir, &s), (&dir2, &s2)] {
        fs::create_dir_all(d).unwrap();
        s.ask(&format!("look {}", server.code)).unwrap();
        s.ask("first").unwrap();
        s.ask("in").unwrap();
    }
    fs::write(dir.join("a"), b"a").unwrap();
    with_key(&s, &server.code, &KEYS[0]).let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
    let mut one = Drive::create(&dir, vec![KEYS[0]], outside(s.clone())).unwrap().0;
    let mut two = Drive::create(&dir2, vec![KEYS[0]], outside(s2.clone())).unwrap().0;
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
    names(&s, &server.code, &KEYS[0], &KEYS[1]).unwrap();
    for n in 0..2 {
        assert_eq!(one.one_at_a_time(&KEYS[n..]), Ok(2));
        one.next_generation_and(&KEYS[n..n + 2], Some(&KEYS[n + 2])).unwrap();
        settle(&mut [&mut one], || true);
    }
    fs::write(dir.join("b"), b"b").unwrap();
    settle(&mut [&mut one], || true);
    server.kill();
    // The time until which they may read is behind their ids.
    let at = Invitation::read(&server.code).unwrap().way.which();
    let list = fs::read_dir(server.folder.join("places")).unwrap().next().unwrap().unwrap().path().join("place");
    let mut b = fs::read(&list).unwrap();
    for key in &KEYS[..2] {
        let i = b.windows(32).position(|w| w == place_id(key, &at)).unwrap() + 32;
        (b[i + 3], b[i + 4]) = (0x80, 0);
    }
    let n = b.len() - 32;
    let sum = suite_core::crypto::sha256(&b[..n]);
    b[n..].copy_from_slice(&sum);
    fs::write(&list, b).unwrap();
    server.start();

    let _ = two.round();
    let r = two.next_generation(&KEYS[..2]);
    assert!(matches!(&r, Err(Fail::Taken(why)) if why.contains("doesn't know")), "{r:?}");
    let n = two.one_at_a_time(&KEYS).unwrap();
    assert_eq!(n, 3);
    two.next_generation_and(&KEYS[..n], KEYS.get(n)).unwrap();
    settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
    assert_eq!((two.roots().last(), files(&dir2).len()), (Some(&KEYS[2]), 2));
}

/// Nobody had said it, and the thief was first. What the thief has done by then differs. The files go on in another place, on every computer.
#[test]
fn a_thief_was_first() {
    for (takes, says_over) in [(false, false), (true, false), (true, true)] {
        let f = Folder::new(&format!("first-{takes}-{says_over}"));
        let (server, new) = (Server::new(f.0.join("server")), Server::new(f.0.join("new")));
        let (dir, dir2) = (f.0.join("one's"), f.0.join("two's"));
        let (s, s2) = (starts(&f.0.join("one"))().unwrap(), starts(&f.0.join("two"))().unwrap());
        for d in [&dir, &dir2] {
            fs::create_dir_all(d).unwrap();
        }
        for i in 0..10usize {
            fs::write(dir.join(format!("{i}")), vec![i as u8; i * 9000 + 1]).unwrap();
        }
        for s in [&s, &s2] {
            s.ask(&format!("look {}", server.code)).unwrap();
            s.ask("first").unwrap();
            s.ask("in").unwrap();
        }
        with_key(&s, &server.code, &KEYS[0]).let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
        let mut one = Drive::create(&dir, vec![KEYS[0]], outside(s.clone())).unwrap().0;
        settle(&mut [&mut one], || true);
        let mut two = Drive::create(&dir2, vec![KEYS[0]], outside(s2.clone())).unwrap().0;
        settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));

        let thief_dir = f.0.join("thief's");
        fs::create_dir_all(&thief_dir).unwrap();
        let st = starts(&f.0.join("thief"))().unwrap();
        st.ask(&format!("look {}", server.code)).unwrap();
        st.ask("first").unwrap();
        st.ask("in").unwrap();
        let mut thief = Drive::create(&thief_dir, vec![KEYS[0]], outside(st.clone())).unwrap().0;
        settle(&mut [&mut thief, &mut one, &mut two], || files(&dir) == files(&thief_dir));
        names(&st, &server.code, &KEYS[0], &THIEF).unwrap();
        if says_over {
            thief.next_generation(&[KEYS[0], THIEF]).unwrap();
        } else if takes {
            with_key(&st, &server.code, &THIEF).put_piece([1; 32], b"mine").unwrap();
        }
        let _ = (one.round(), two.round());
        fs::write(dir.join("later one"), b"one").unwrap();
        fs::write(dir2.join("later two"), b"two").unwrap();
        let _ = (one.round(), two.round());

        // The lock-out says so and nothing has changed.
        let before = (one.roots().to_vec(), one.state.over);
        for _ in 0..2 {
            let r = one.next_generation_and(&KEYS[..2], Some(&KEYS[2]));
            assert!(matches!(r, Err(Fail::Taken(_))), "{r:?}");
            assert_eq!((one.roots().to_vec(), one.state.over), before);
        }
        // Without a key that somebody has just given it doesn't get past a key that is over.
        home(&s);
        if says_over {
            for _ in 0..3 {
                let _ = one.round();
            }
            assert_ne!(one.at(), [0; 32]);
        }
        one.next_generation_and(&KEYS[..2], Some(&KEYS[2])).unwrap();
        settle(&mut [&mut one], || true);
        assert_eq!((one.at(), one.roots()), ([0; 32], &KEYS[..2]));
        assert_eq!(files(&dir).len(), 11);
        assert_eq!(one.lacking_at(&*s.place(&[0; 32], &KEYS[1]).unwrap().unwrap()).unwrap(), Vec::<String>::new());

        // From there on it is as with any other server.
        go(&s, &new.code, &KEYS[1]);
        names(&s, &new.code, &KEYS[1], &KEYS[2]).unwrap();
        settle(&mut [&mut one], || true);
        assert!(is_closed(names(&s, &new.code, &KEYS[1], &THIEF)));

        // The other computer does the same, and both are together again.
        home(&s2);
        two.next_generation_and(&KEYS[..2], Some(&KEYS[2])).unwrap();
        go(&s2, &new.code, &KEYS[1]);
        settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
        assert_eq!(files(&dir).len(), 12);
        for d in [&mut one, &mut two] {
            d.next_generation_and(&KEYS[1..3], Some(&KEYS[3])).unwrap();
        }
        settle(&mut [&mut one, &mut two], || files(&dir) == files(&dir2));
        assert_eq!((one.roots(), two.roots()), (&KEYS[..3], &KEYS[..3]));
    }
}

/// Changing the key stops after each step, at a server that is one's own and at one that somebody else has taken. A thief tries it in between.
#[test]
fn changing_the_key_stops_anywhere() {
    for taken in [false, true] {
        let f = Folder::new(&format!("stops-{taken}"));
        let server = Server::new(f.0.join("server"));
        let mut whole = false;
        for stop in 0..80 {
            let code = server.another(None);
            let (dir, start) = (f.0.join(format!("{stop}'s")), starts(&f.0.join(format!("{stop}"))));
            let s = start().unwrap();
            // Each round is another person, since the server has a place for each key.
            let key = |n: u8| -> Key { suite_core::crypto::sha256(&[&[stop as u8, n], &b"stops"[..]].concat()) };
            let keys: Vec<Key> = (0..4).map(key).collect();
            fs::create_dir_all(&dir).unwrap();
            for i in 0..4usize {
                fs::write(dir.join(format!("{i}")), vec![i as u8 + 1; i * 9000 + 1]).unwrap();
            }
            s.ask(&format!("look {code}")).unwrap();
            s.ask("first").unwrap();
            s.ask("in").unwrap();
            with_key(&s, &code, &keys[0]).let_in(&Invitation::read(&code).unwrap().word).unwrap();
            let mut one = Drive::create(&dir, vec![keys[0]], outside(s.clone())).unwrap().0;
            settle(&mut [&mut one], || true);
            if taken {
                names(&s, &code, &keys[0], &key(66)).unwrap();
                with_key(&s, &code, &key(66)).put_piece([1; 32], b"mine").unwrap();
                home(&s);
            }
            fs::write(dir.join("not sent"), b"yet").unwrap();
            one.stop_after = Some(stop);
            let r = one.next_generation_and(&keys[..2], Some(&keys[2]));
            assert!(matches!(r, Ok(()) | Err(Fail::Crash)), "{r:?}");
            drop(one);
            if !taken {
                assert!(stop == 0 || is_closed(names(&s, &code, &keys[0], &key(66))), "stopped at {stop}");
            }
            let mut one = Drive::open(&dir, &keys, outside(s.clone())).unwrap();
            if one.roots().last() == Some(&keys[0]) {
                one.next_generation_and(&keys[..2], Some(&keys[2])).unwrap();
            }
            settle(&mut [&mut one], || true);
            assert_eq!((one.roots(), files(&dir).len()), (&keys[..2], 5));
            assert_eq!(one.at() == [0; 32], taken);
            if !taken {
                assert_eq!(with_key(&s, &code, &keys[1]).how().unwrap().next, Some(true), "stopped at {stop}");
            }
            if r.is_ok() {
                println!("it takes {stop} steps");
                whole = true;
                break;
            }
        }
        assert!(whole);
    }
}

/// The bytes of a piece in the folder of a host, if it has it.
fn piece(host: &Path, name: &Name) -> Option<PathBuf> {
    let n = hex(name);
    Some(host.join("pieces").join(&n[..2]).join(&n[2..])).filter(|p| p.is_file())
}

/// Copies here only go when the server shows that it has the same, and never while they could be the only ones.
#[test]
fn copies_go_when_the_server_has_them() {
    let f = Folder::new("free");
    let mut server = Server::new(f.0.join("server"));
    let home = f.0.join("one");
    let start = starts(&home);
    let s = start().unwrap();
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("first").unwrap();
    s.ask("in").unwrap();
    s.ask("near").unwrap();
    let (_, host) = at(&s, &server.code);
    host.let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
    let names: Vec<Name> = (1..=5).map(|i| [i; 32]).collect();
    for n in &names {
        host.put_piece(*n, &[n[0]; 5000]).unwrap();
    }
    let here = home.join("host");
    let there = fs::read_dir(server.folder.join("places")).unwrap().next().unwrap().unwrap().path();
    let left = || names.iter().filter(|n| piece(&here, n).is_some()).map(|n| n[0]).collect::<Vec<_>>();
    assert_eq!(left(), [1, 2, 3, 4, 5]);
    let salt = [9; 32];
    // Not while they should be kept, and not while files are on their way somewhere.
    assert!(host.only_there(&salt, &names).is_err());
    s.ask("far").unwrap();
    s.ask("home").unwrap();
    s.ask("begin").unwrap();
    assert!(host.only_there(&salt, &names).is_err());
    s.ask("stop").unwrap();
    assert_eq!(left(), [1, 2, 3, 4, 5]);
    // One is missing at the server, one is damaged there, one says something else, and nobody is asked without a connection.
    fs::remove_file(piece(&there, &names[0]).unwrap()).unwrap();
    fs::write(piece(&there, &names[1]).unwrap(), [2; 5032]).unwrap();
    let other = [&[7; 5000][..], &suite_core::crypto::sha256(&[7; 5000])].concat();
    fs::write(piece(&there, &names[2]).unwrap(), other).unwrap();
    server.kill();
    assert!(host.only_there(&salt, &names).is_err());
    assert_eq!(left(), [1, 2, 3, 4, 5]);
    server.start();
    let mut got = Err(Fail::Crash);
    for _ in 0..100 {
        got = host.only_there(&salt, &names);
        match &got {
            Err(e) if e.passes() => sleep(Duration::from_millis(100)),
            _ => break,
        }
    }
    assert_eq!(got.unwrap(), (2 * 5032, 3));
    assert_eq!(left(), [1, 2, 3]);
    assert_eq!(host.get_piece(names[3]).unwrap().unwrap(), [4; 5000]);
    assert_eq!(left(), [1, 2, 3], "it isn't kept again");
    // Back on this computer, whoever still talks to the server can't remove what is needed here now.
    s.ask("home").unwrap();
    s.ask("begin").unwrap();
    s.ask("use").unwrap();
    s.place(&[0; 32], &ROOT).unwrap().unwrap().put_piece(names[3], &[4; 5000]).unwrap();
    assert!(host.only_there(&salt, &names).is_err());
    assert_eq!(left(), [1, 2, 3, 4]);
}

/// The server never comes back. Nobody can say so while it answers, and then the files go on with what is here.
#[test]
fn the_server_is_gone_for_good() {
    let f = Folder::new("gone");
    let mut server = Server::new(f.0.join("server"));
    let (home, dir) = (f.0.join("one"), f.0.join("one's"));
    fs::create_dir_all(&dir).unwrap();
    for i in 0..12usize {
        fs::write(dir.join(format!("{i}.txt")), vec![i as u8; i * 9000 + 1]).unwrap();
    }
    let start = starts(&home);
    let mut s = start().unwrap();
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("first").unwrap();
    s.ask("in").unwrap();
    let (id, host) = at(&s, &server.code);
    host.let_in(&Invitation::read(&server.code).unwrap().word).unwrap();
    let mut one = Drive::create(&dir, vec![ROOT], outside(s.clone())).unwrap().0;
    settle(&mut [&mut one], || true);
    let gone = format!("gone {}", hex(&id));
    assert_eq!(wrong(&s, &gone), "The server is online, so nothing was changed.");
    assert_eq!(wrong(&s, &format!("gone {}", "00".repeat(32))), "Drive doesn’t recognize this server.");
    assert_eq!((s.which(), s.is_gone(&id)), (id, false));
    // Nothing is here, since nobody asked for copies.
    let nothing = |d: &Drive, s: &Storage| d.lacking_at(&*s.place(&[0; 32], &ROOT).unwrap().unwrap()).unwrap();
    assert_eq!(nothing(&one, &s).len(), 12);

    server.kill();
    fs::write(dir.join("after"), b"the server was gone").unwrap();
    let _ = one.round();
    s.ask(&gone).unwrap();
    assert_eq!((s.which(), s.is_gone(&id)), ([0; 32], true));
    // It stops right here. The next start knows it as well, and the folder brings what it has.
    drop((one, s, host));
    s = start().unwrap();
    assert_eq!((s.which(), s.is_gone(&id)), ([0; 32], true));
    one = Drive::open(&dir, &[ROOT], outside(s.clone())).unwrap();
    settle(&mut [&mut one], || true);
    assert_eq!((one.at(), files(&dir).len()), ([0; 32], 13));
    assert_eq!(nothing(&one, &s), Vec::<String>::new());

    // It comes back after all. Nothing goes there by itself, and somebody can choose it again.
    server.start();
    fs::write(dir.join("later"), b"here").unwrap();
    settle(&mut [&mut one], || true);
    assert_eq!(one.at(), [0; 32]);
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("begin").unwrap();
    s.ask("use").unwrap();
    assert!(!s.is_gone(&id));
    settle(&mut [&mut one], || true);
    assert_eq!((one.at(), files(&dir).len()), (id, 14));
}

fn one_has(dir: &Path, name: &str) -> bool {
    dir.join(name).exists()
}

/// Prints how long moving takes with many files: FILES of them, 100,000 if it isn't said. The files are empty, as this is about what is said
/// of each. Beside them are 2000 with something in them, for how long that takes.
#[test]
#[ignore = "takes minutes and only prints"]
fn how_long_many_files_take() {
    let f = Folder::new("many");
    let many = std::env::var("FILES").ok().and_then(|n| n.parse().ok()).unwrap_or(100_000);
    let server = Server::new(f.0.join("server"));
    let word = Invitation::read(&server.code).unwrap().word;
    let dir = f.0.join("files");
    for i in 0..many {
        if i % 1000 == 0 {
            fs::create_dir_all(dir.join(format!("{}", i / 1000))).unwrap();
        }
        fs::write(dir.join(format!("{}/a file with some name {i}.txt", i / 1000)), b"").unwrap();
    }
    let s = storage(&f.0.join("home"));
    let mut one = Drive::create(&dir, vec![ROOT], outside(s.clone())).unwrap().0;
    let took = |what: &str, one: &mut Drive| {
        let (start, mut longest, mut beats) = (Instant::now(), Duration::ZERO, 0);
        loop {
            let round = Instant::now();
            one.round().unwrap();
            one.beat().unwrap();
            beats += 1;
            longest = longest.max(round.elapsed());
            if one.status.safe && one.at() == s.which() {
                break;
            }
        }
        let (all, longest) = (start.elapsed().as_secs_f32(), longest.as_secs_f32());
        println!("{what}: {all:.1} s in {beats} rounds, the longest one {longest:.1} s");
    };
    took(&format!("{many} files on this computer"), &mut one);
    s.ask(&format!("look {}", server.code)).unwrap();
    s.ask("begin").unwrap();
    at(&s, &server.code).1.let_in(&word).unwrap();
    s.ask("use").unwrap();
    took("all of it said at the server", &mut one);
    took("a round with nothing new", &mut one);
    for i in 0..2000 {
        fs::write(dir.join(format!("0/with something {i}")), format!("this is text {i}")).unwrap();
    }
    took("2000 new files with something in them", &mut one);
    let s2 = storage(&f.0.join("home2"));
    s2.ask(&format!("look {}", server.code)).unwrap();
    s2.ask("first").unwrap();
    let start = Instant::now();
    let two = Drive::create(&f.0.join("files2"), vec![ROOT], outside(s2)).unwrap().0;
    println!("read by a second computer: {:.1} s", start.elapsed().as_secs_f32());
    assert!(two.all_pieces().0.len() >= 2000);
}
