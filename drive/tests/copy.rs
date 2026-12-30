//! A second copy of a server that runs as the program, and putting it back.

use allodial_drive::copy::{count, round, Done};
use std::fs;
use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use suite_core::crypto::{sha256, Key, BLOCK};
use suite_core::host::{By, Host, Name};
use suite_core::tunnel::Way;
use suite_core::Fail;
use suite_host::guard;
use suite_host::places::{CopyCode, Invitation};

const PROGRAM: &str = env!("CARGO_BIN_EXE_allodial-drive");
const DAY: u64 = 20_000;

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let p = PathBuf::from("/dev/shm").join(format!("allodial-copy-{}-{name}", std::process::id()));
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
    runs: Child,
    /// The code that it printed when it was new.
    code: String,
}

impl Server {
    fn new(folder: PathBuf) -> Server {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let address = format!("127.0.0.1:{port}");
        let mut runs = Command::new(PROGRAM)
            .args(["serve".as_ref(), folder.as_os_str(), address.as_ref()])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(runs.stdout.take().unwrap()).lines();
        let mut code = String::new();
        for l in &mut lines {
            let l = l.unwrap();
            if l.starts_with("allodrive1") {
                code = l;
            } else if l.starts_with("Stop with") {
                break;
            }
        }
        std::thread::spawn(move || lines.for_each(drop));
        Server { folder, address, runs, code }
    }

    fn says(&self, what: &[&str]) -> String {
        let out = Command::new(PROGRAM).arg(what[0]).arg(&self.folder).args(&what[1..]).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    }

    fn copy_code(&self) -> CopyCode {
        let said = self.says(&["copy-code"]);
        let code = said.split_whitespace().find(|w| w.starts_with("allocopy1")).unwrap();
        CopyCode::read(code).unwrap()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.runs.kill();
        let _ = self.runs.wait();
    }
}

/// The place of a key, opened with the word of an invitation.
fn place(way: &Way, secret: Key, word: Option<[u8; 16]>) -> Arc<dyn Host> {
    let p = guard::places_at(way.clone()).place(&way.which(), &secret).unwrap().unwrap();
    if let Some(w) = word {
        p.let_in(&w).unwrap();
    }
    p
}

fn name(i: u8) -> Name {
    sha256(&[i])
}

fn put_block(p: &dyn Host, lane: u8, number: u32) {
    let by = By { secret: [1; 32], goes: [2; 32] };
    p.put_block(name(lane), by, number, &[lane; BLOCK]).unwrap();
}

/// Two places with pieces and lanes.
fn filled(server: &Server) -> [Arc<dyn Host>; 2] {
    let first = Invitation::read(&server.code).unwrap();
    let said = server.says(&["place"]);
    let second = Invitation::read(said.lines().find(|l| l.starts_with("allodrive1")).unwrap()).unwrap();
    let all = [place(&first.way, [3; 32], Some(first.word)), place(&second.way, [4; 32], Some(second.word))];
    for (n, p) in all.iter().enumerate() {
        for i in 0..20 {
            p.put_piece(name(i), &[i + n as u8; 3000]).unwrap();
        }
        put_block(&**p, 100, 0);
    }
    all
}

/// The files of one kind, in all places.
fn files(root: &Path, kind: &str) -> Vec<PathBuf> {
    let all = suite_host::copy::list(root, "", usize::MAX).unwrap().0;
    all.iter().filter(|f| f.path.split('/').nth(2) == Some(kind)).map(|f| root.join(&f.path)).collect()
}

fn once(copy: &Path, code: &CopyCode, day: u64) -> Done {
    let done = round(copy, code, false, day, None).unwrap();
    assert!(done.refused.is_none() && done.failed == 0, "{done:?}");
    done
}

fn flip(p: &Path) {
    let mut b = fs::read(p).unwrap();
    b[7] ^= 1;
    fs::write(p, b).unwrap();
}

#[test]
fn what_is_new_comes_and_nothing_twice() {
    let f = Folder::new("new");
    let (server, copy) = (Server::new(f.0.join("server")), f.0.join("copy"));
    let [one, _two] = filled(&server);
    let code = server.copy_code();
    assert!(once(&copy, &code, DAY).files >= 46);
    assert_eq!((files(&copy, "pieces").len(), files(&copy, "lanes").len()), (40, 2));
    assert_eq!(once(&copy, &code, DAY).files, 0);
    put_block(&*one, 100, 1);
    one.put_piece(name(50), &[50; 3000]).unwrap();
    let done = once(&copy, &code, DAY);
    assert_eq!((done.files, done.kept), (2, 0), "{done:?}");
    for kind in ["pieces", "lanes"] {
        for (a, b) in files(&server.folder, kind).iter().zip(files(&copy, kind)) {
            assert_eq!(fs::read(a).unwrap(), fs::read(b).unwrap());
        }
    }
    // A lane that the server has less of keeps what was there.
    let lane = files(&server.folder, "lanes").into_iter().max_by_key(|p| fs::metadata(p).unwrap().len()).unwrap();
    let long = fs::read(&lane).unwrap();
    fs::write(&lane, &long[..long.len() - BLOCK - 4]).unwrap();
    assert_eq!(once(&copy, &code, DAY).kept, 1);
    let kept = copy.join(format!("{}.before", lane.strip_prefix(&server.folder).unwrap().display()));
    assert_eq!(fs::read(kept).unwrap(), long);
    assert_eq!(once(&copy, &code, DAY).waiting, 0);
}

#[test]
fn what_was_removed_stays_for_30_counted_days() {
    let f = Folder::new("removed");
    let (server, copy) = (Server::new(f.0.join("server")), f.0.join("copy"));
    filled(&server);
    let code = server.copy_code();
    once(&copy, &code, DAY);
    let piece = files(&server.folder, "pieces").remove(0);
    let here = copy.join(piece.strip_prefix(&server.folder).unwrap());
    fs::remove_file(&piece).unwrap();
    assert_eq!(once(&copy, &code, DAY).waiting, 1);
    assert!(here.is_file());
    // A second round on the same day counts nothing.
    for d in 1..29 {
        count(&copy, DAY + d, None).unwrap();
        count(&copy, DAY + d, None).unwrap();
    }
    assert_eq!(once(&copy, &code, DAY + 29).waiting, 1);
    assert!(here.is_file());
    assert_eq!(once(&copy, &code, DAY + 30).waiting, 0);
    assert!(!here.exists());
    // While it runs without end, a clock that jumps counts nothing before 20 hours of running.
    let days = count(&copy, DAY + 31, Some(3600)).unwrap();
    assert_eq!(count(&copy, DAY + 400, Some(3600)).unwrap(), days);
    assert_eq!(count(&copy, DAY + 401, Some(18 * 3600)).unwrap(), days + 1);
}

#[test]
fn a_server_that_lost_half_is_not_believed() {
    let f = Folder::new("half");
    let (server, copy) = (Server::new(f.0.join("server")), f.0.join("copy"));
    filled(&server);
    let letters = server.copy_code().letters();
    let run = || Command::new(PROGRAM).arg("copy").arg(&copy).args([&letters, "--once"]).output().unwrap();
    assert!(run().status.success());
    for p in files(&server.folder, "pieces").iter().step_by(2) {
        fs::remove_file(p).unwrap();
    }
    let out = run();
    let said = String::from_utf8(out.stdout).unwrap();
    assert!(!out.status.success() && said.contains("nothing was removed or marked"), "{said}");
    assert_eq!(fs::read_to_string(copy.join("last")).unwrap(), said);
    assert_eq!(fs::read_to_string(copy.join("gone")).unwrap(), "");
    assert_eq!(files(&copy, "pieces").len(), 40);
}

#[test]
fn only_the_places_are_given_out() {
    let f = Folder::new("given");
    let server = Server::new(f.0.join("server"));
    let old = server.copy_code();
    filled(&server);
    let code = server.copy_code();
    fs::write(server.folder.join("plans"), "secret").unwrap();
    fs::write(server.folder.join("words/x"), "secret").unwrap();
    let far = guard::at(code.way.clone());
    for path in ["door", "copy", "plans", "words/x", "places/../door", "was/../door", "/etc/passwd"] {
        assert_eq!(far.bytes(&code.secret, path, 0).unwrap(), None, "{path}");
    }
    let (all, more) = far.tree(&code.secret, "").unwrap();
    assert!(!more && !all.is_empty() && all.iter().all(|f| f.path.starts_with("places/")), "{all:?}");
    assert!(far.bytes(&code.secret, &all[0].path, 0).unwrap().is_some());
    // The one from before stopped working when the new one was made.
    for secret in [old.secret, [9; 32]] {
        assert!(matches!(far.tree(&secret, ""), Err(Fail::Stranger(_))));
        assert!(matches!(far.bytes(&secret, &all[0].path, 0), Err(Fail::Stranger(_))));
    }
}

#[test]
fn a_server_put_back_from_the_copy_gives_the_pieces_back() {
    let f = Folder::new("back");
    let (server, copy) = (Server::new(f.0.join("server")), f.0.join("copy"));
    filled(&server);
    once(&copy, &server.copy_code(), DAY);
    let new = f.0.join("new");
    for p in suite_host::copy::list(&copy, "", usize::MAX).unwrap().0 {
        fs::create_dir_all(new.join(&p.path).parent().unwrap()).unwrap();
        fs::copy(copy.join(&p.path), new.join(&p.path)).unwrap();
    }
    fs::copy(server.folder.join("door"), new.join("door")).unwrap();
    drop(server);
    let second = Server::new(new);
    let way = guard::door(&second.folder).unwrap().way(&second.address);
    let mine = place(&way, [3; 32], None);
    assert_eq!(mine.get_piece(name(5)).unwrap(), Some(vec![5; 3000]));
    assert_eq!(mine.get_blocks(&[(name(100), 0)]).unwrap().lanes[0].len(), 1);
}

#[test]
fn a_damaged_piece_is_not_kept_and_is_fetched_again() {
    let f = Folder::new("damaged");
    let (server, copy) = (Server::new(f.0.join("server")), f.0.join("copy"));
    filled(&server);
    let code = server.copy_code();
    let bad = files(&server.folder, "pieces").remove(0);
    let whole = fs::read(&bad).unwrap();
    flip(&bad);
    assert_eq!(once(&copy, &code, DAY).damaged, 1);
    assert_eq!(files(&copy, "pieces").len(), 39);
    fs::write(&bad, &whole).unwrap();
    assert_eq!(once(&copy, &code, DAY).files, 1);
    let here = copy.join(bad.strip_prefix(&server.folder).unwrap());
    flip(&here);
    let found: u64 = (1..=30).map(|d| once(&copy, &code, DAY + d).damaged).sum();
    assert_eq!((found, fs::read(here).unwrap()), (1, whole));
}
