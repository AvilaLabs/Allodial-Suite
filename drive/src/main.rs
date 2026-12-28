//! Allodial Drive, for trying out. The page in the browser takes your own key. This program only has the test words, for
//! the demo and for folders, so nobody's own key passes through it.

use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::net::TcpListener;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use suite_core::drive::{hex, history, peek, Drive, Found, Outside};
use suite_core::model::{Content, Id, Version};
use suite_core::{keys, Fail, Result};
use suite_host::client;
use suite_host::disk::DiskHost;
use suite_host::server::{self, Given};

const TEST_WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
/// How many generations of the key are looked for.
const GENERATIONS: u32 = 16;

/// Where the page is. The browser keeps its notes by this address, so it stays the same.
const PORT: u16 = 7391;

const HELP: &str = "\
allodial-drive web FOLDER [PORT]      Drive in your browser, with a host in this folder
allodial-drive demo FOLDER            the same, and two computers with folders beside it, until Ctrl-C
allodial-drive run FOLDER [ADDRESS]   one computer, with a host at an address (127.0.0.1:7390)
allodial-drive history FILE           every version of a file
allodial-drive restore FILE NUMBER    puts one of them back
allodial-drive rewind FOLDER TIME     puts everything back to how it was, for example 10m or 2h or 3d ago
allodial-drive new-key FOLDER [TIME]  after a computer was stolen. It goes on with a new key, which the stolen one
                                      doesn't have, and puts everything back if you say to when. Use it for each
                                      of your other folders too, without a time

With `web` you open Drive with your own key. The others use public test words, so whatever you put in those folders
can be read by anybody who gets hold of the host's folder. This is a first version, so keep another copy.";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let r = match args[..] {
        ["web", folder] => web(Path::new(folder), PORT),
        ["web", folder, port] => match port.parse() {
            Ok(port) => web(Path::new(folder), port),
            Err(_) => wrong(format!("{port} isn't a port")),
        },
        ["demo", folder] => demo(Path::new(folder)),
        ["run", folder] => run(&[("This computer", Path::new(folder))], "127.0.0.1:7390", 10),
        ["run", folder, address] => run(&[("This computer", Path::new(folder))], address, 10),
        ["history", file] => show_history(Path::new(file)),
        ["restore", file, number] => restore(Path::new(file), number),
        ["rewind", folder, time] => rewind(Path::new(folder), "rewind", time),
        ["new-key", folder] => new_key(Path::new(folder)),
        ["new-key", folder, time] => rewind(Path::new(folder), "new-key", time),
        _ => {
            println!("{HELP}");
            return;
        }
    };
    if let Err(e) = r {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

fn wrong<T>(m: impl Into<String>) -> Result<T> {
    Err(Fail::Disk(m.into()))
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn outside(address: &str) -> Result<Outside> {
    let mut random = fs::File::open("/dev/urandom")?;
    Ok(Outside {
        numbers: suite_core::rows::COMPUTERS,
        host: Arc::new(client::at(address)),
        // Going on without randomness would reuse a key, so it stops here instead.
        random: Box::new(move |b| random.read_exact(b).expect("no randomness from the system")),
        clock: Box::new(now),
    })
}

/// The files the page is made of. They are read from where this was built, as long as this is for trying out.
const PAGE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../web");
/// The page can't connect to anything. Only the worker beside it can, and only to this host.
const PAGE_RULES: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
     img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; worker-src 'self'; \
     connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const WORKER_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'";

fn page(store: String) -> server::Page {
    Arc::new(move |path| {
        let (file, kind) = match path {
            "/" => ("index.html", "text/html; charset=utf-8"),
            "/style.css" => ("style.css", "text/css; charset=utf-8"),
            "/engine.wasm" => ("engine.wasm", "application/wasm"),
            "/font/inter.woff2" => ("font/inter.woff2", "font/woff2"),
            "/art.js" | "/data.js" | "/tape.js" | "/zip.js" | "/real.js" | "/app.js" | "/worker.js" => {
                (&path[1..], "text/javascript; charset=utf-8")
            }
            "/store" => {
                return Some(Given { kind: "text/plain", rules: "default-src 'none'", body: store.clone().into() })
            }
            _ => return None,
        };
        let rules = if path == "/worker.js" { WORKER_RULES } else { PAGE_RULES };
        Some(Given { kind, rules, body: fs::read(Path::new(PAGE).join(file)).ok()? })
    })
}

/// Starts a host with its page, and gives its address. With `test` the page opens with the test words by itself.
fn host(folder: &Path, port: u16, test: bool) -> Result<(TcpListener, Arc<DiskHost>, server::Page)> {
    if folder.is_dir() && !folder.join("host/lanes").is_dir() && fs::read_dir(folder)?.next().is_some() {
        return wrong(format!("{} has other things in it, so pick a new folder", folder.display()));
    }
    if !Path::new(PAGE).join("engine.wasm").exists() {
        return wrong("the engine for the browser isn't built yet. Run web/build.sh");
    }
    let host = DiskHost::open(&folder.join("host"))?;
    // A browser that has notes about another host must not take this one for it.
    let name = folder.join("host/name");
    if !name.exists() {
        let mut b = [0; 16];
        fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
        suite_core::disk::write_whole(&name, hex(&b).as_bytes())?;
    }
    let store = fs::read_to_string(name)? + if test { "\ntry" } else { "" };
    let l = TcpListener::bind(("127.0.0.1", port))
        .map_err(|e| Fail::Disk(format!("port {port} can't be used, maybe because this runs already: {e}")))?;
    Ok((l, Arc::new(host), page(store)))
}

fn web(folder: &Path, port: u16) -> Result<()> {
    let (l, host, page) = host(folder, port, false)?;
    println!("Open this in a browser:\n  http://127.0.0.1:{port}/");
    println!("What the host gets to see is in {}", folder.join("host").display());
    println!("Stop with Ctrl-C at any moment. Starting it again goes on where it was.");
    server::serve(l, host, Some(page));
    Ok(())
}

fn demo(folder: &Path) -> Result<()> {
    let (l, host, page) = host(folder, PORT, true)?;
    let address = l.local_addr()?.to_string();
    std::thread::spawn(move || server::serve(l, host, Some(page)));
    let (laptop, desktop) = (folder.join("laptop"), folder.join("desktop"));
    println!("Put files in either of these and they appear in the other:");
    println!("  {}\n  {}", laptop.display(), desktop.display());
    println!("They are in your browser as well:\n  http://{address}/");
    println!("What the host gets to see is in {}", folder.join("host").display());
    println!("Stop with Ctrl-C at any moment. Starting it again goes on where it was.\n");
    run(&[("Laptop", &laptop), ("Desktop", &desktop)], &address, 1)
}

fn start(name: &str, dir: &Path, address: &str) -> Result<Drive> {
    if Drive::is_set_up(dir) {
        return Drive::open(dir, outside(address)?);
    }
    fs::create_dir_all(dir)?;
    let roots = keys::roots(TEST_WORDS, GENERATIONS - 1).map_err(Fail::Disk)?;
    let (d, found) = Drive::create(dir, roots, outside(address)?)?;
    match found {
        Found::Nothing => say(name, "set up. The host has nothing for this key yet"),
        Found::Damaged => say(name, "set up. The host has something for this key, and it can't be read"),
        Found::Files(_) => say(name, "set up from the words. Bringing back what the host has"),
    }
    Ok(d)
}

fn say(name: &str, what: &str) {
    let t = now() % 86_400;
    println!("{:02}:{:02}:{:02} UTC  {name}: {what}", t / 3600, t / 60 % 60, t % 60);
}

fn run(computers: &[(&str, &Path)], address: &str, every: u64) -> Result<()> {
    let mut drives: Vec<Option<Drive>> = computers.iter().map(|_| None).collect();
    let mut said = vec![String::new(); computers.len()];
    let mut known = vec![false; computers.len()];
    loop {
        let mut more = false;
        for (i, (name, dir)) in computers.iter().enumerate() {
            // Each time a folder is set up it takes a number, and there are only so many. So if somebody deletes
            // it while this runs, it isn't set up again by itself.
            if known[i] && drives[i].is_none() && !Drive::is_set_up(dir) {
                let line = "the folder was deleted. Start this again to bring it back";
                if said[i] != line {
                    say(name, line);
                    said[i] = line.into();
                }
                continue;
            }
            let line = match one_round(name, dir, address, &mut drives[i]) {
                Ok((line, left)) => {
                    more |= left;
                    line
                }
                Err(e) => {
                    drives[i] = None;
                    e.to_string()
                }
            };
            known[i] |= drives[i].is_some();
            if line != said[i] {
                say(name, &line);
                said[i] = line;
            }
        }
        if !more {
            std::thread::sleep(Duration::from_secs(every));
        }
    }
}

fn one_round(name: &str, dir: &Path, address: &str, drive: &mut Option<Drive>) -> Result<(String, bool)> {
    if drive.is_none() {
        let mut d = start(name, dir, address)?;
        d.name = Some(name.into());
        *drive = Some(d);
    }
    let d = drive.as_mut().expect("just started");
    d.round()?;
    // Without the host there is no telling what time it was then.
    let wishes = if d.status.online { take_wishes(dir)? } else { vec![] };
    for what in &wishes {
        let r = match *what {
            Wish::Restore(file, version) => d.restore(file, version).map(|()| "an old version is put back".into()),
            Wish::Rewind(when) => put_back(d, when),
            Wish::NewKey(when) => new_generation(d).and_then(|()| match when {
                Some(when) => put_back(d, when).map(|line| format!("this folder has the new key, and {line}")),
                None => Ok("this folder has the new key".into()),
            }),
        };
        say(name, &r.unwrap_or_else(|e| e.to_string()));
    }
    if !wishes.is_empty() {
        d.round()?;
    }
    let sent = d.beat();
    let s = &d.status;
    let (mut files, mut bytes) = (0, 0);
    for w in d.state.layout().values() {
        if let Content::File(f) = &w.content {
            (files, bytes) = (files + 1, bytes + f.size);
        }
    }
    let mut line = format!("{files} files, {}", size(bytes));
    if s.safe {
        line += ", all safe at the host";
    } else if !s.online {
        line += ", and the host can't be reached";
    } else if s.waiting.is_empty() && !s.notes.is_empty() {
        line += ", not sure to be safe";
    } else {
        line += ", still sending";
    }
    for (path, why) in s.waiting.iter().take(5) {
        line += &format!("\n              {}: {why}", readable(path));
    }
    for note in s.notes.iter().take(5) {
        line += &format!("\n              {note}");
    }
    if let (Err(e), true) = (&sent, s.online) {
        line += &format!("\n              {e}");
    }
    Ok((line, sent.unwrap_or(false)))
}

fn put_back(d: &mut Drive, when: u64) -> Result<String> {
    let then = d.time().saturating_sub(now().saturating_sub(when));
    d.rewind(then).map(|n| format!("{n} files and folders are put back to how they were"))
}

fn new_generation(d: &mut Drive) -> Result<()> {
    let roots = keys::roots(TEST_WORDS, GENERATIONS - 1).map_err(Fail::Disk)?;
    match roots.get(..d.generation() as usize + 2) {
        Some(roots) => d.next_generation(roots),
        None => wrong("there is no key after this one"),
    }
}

/// Names come from other computers too, so nothing in them may reach the terminal as a command.
fn readable(path: &[u8]) -> String {
    String::from_utf8_lossy(path).chars().map(|c| if c.is_control() { '?' } else { c }).collect()
}

fn size(b: u64) -> String {
    match b {
        0..1_000 => format!("{b} bytes"),
        1_000..1_000_000 => format!("{:.1} kB", b as f64 / 1e3),
        1_000_000..1_000_000_000 => format!("{:.1} MB", b as f64 / 1e6),
        _ => format!("{:.1} GB", b as f64 / 1e9),
    }
}

fn ago(t: u64) -> String {
    let s = now().saturating_sub(t);
    match s {
        0..120 => format!("{s} seconds ago"),
        120..7_200 => format!("{} minutes ago", s / 60),
        7_200..172_800 => format!("{} hours ago", s / 3600),
        _ => format!("{} days ago", s / 86_400),
    }
}

// ---- things asked from another terminal ------------------------------------------------------------

enum Wish {
    Restore(Id, Id),
    Rewind(u64),
    NewKey(Option<u64>),
}

/// The program that looks after the folder does these, as only one may.
fn wish(dir: &Path, w: &str) -> Result<()> {
    let wishes = dir.join(".allodial-drive/wishes");
    fs::create_dir_all(&wishes)?;
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    suite_core::disk::write_whole(&wishes.join(format!("{n}.wish")), w.as_bytes())?;
    println!("Done as soon as Allodial Drive runs for this folder, which is right away if it already does.");
    Ok(())
}

fn take_wishes(dir: &Path) -> Result<Vec<Wish>> {
    let Ok(entries) = fs::read_dir(dir.join(".allodial-drive/wishes")) else { return Ok(vec![]) };
    let mut all = BTreeMap::new();
    for e in entries {
        let p = e?.path();
        if p.extension().is_some_and(|x| x == "wish") {
            all.insert(p.clone(), fs::read_to_string(&p)?);
        }
    }
    let mut wishes = Vec::new();
    for (p, text) in all {
        fs::remove_file(p)?;
        let words: Vec<&str> = text.split(' ').collect();
        wishes.extend(match words[..] {
            ["restore", file, version] => id(file).zip(id(version)).map(|(f, v)| Wish::Restore(f, v)),
            ["rewind", when] => when.parse().ok().map(Wish::Rewind),
            ["new-key"] => Some(Wish::NewKey(None)),
            ["new-key", when] => when.parse().ok().map(|when| Wish::NewKey(Some(when))),
            _ => None,
        });
    }
    Ok(wishes)
}

fn id(hex: &str) -> Option<Id> {
    u128::from_str_radix(hex, 16).ok().filter(|_| hex.len() == 32).map(u128::to_be_bytes)
}

/// The synced folder a file is in, and its path inside of it. The file itself may be gone.
fn find(file: &Path) -> Result<(std::path::PathBuf, Vec<u8>)> {
    use std::os::unix::ffi::OsStrExt;
    let file = std::path::absolute(file)?;
    for up in file.ancestors().skip(1) {
        if Drive::is_set_up(up) {
            let path = file.strip_prefix(up).expect("an ancestor").as_os_str().as_bytes().to_vec();
            return Ok((up.to_path_buf(), path));
        }
    }
    wrong(format!("{} isn't in a synced folder", file.display()))
}

fn versions(file: &Path) -> Result<(std::path::PathBuf, Vec<(Id, Version)>)> {
    let (dir, path) = find(file)?;
    let all = history(&peek(&dir)?, &path);
    if all.is_empty() {
        return wrong(format!("nothing is known about {}", file.display()));
    }
    Ok((dir, all))
}

fn show_history(file: &Path) -> Result<()> {
    for (i, (_, v)) in versions(file)?.1.iter().enumerate() {
        let what = match &v.content {
            Content::File(f) => size(f.size),
            Content::Folder => "a folder".into(),
            Content::Deleted => "deleted".into(),
        };
        println!("{:>4}  {:<16} {what}", i + 1, ago(v.when));
    }
    Ok(())
}

fn restore(file: &Path, number: &str) -> Result<()> {
    let (dir, all) = versions(file)?;
    let n: usize = number.parse().unwrap_or(0);
    match all.get(n.wrapping_sub(1)) {
        Some((_, v)) if v.content == Content::Deleted => wrong("that is the moment it was deleted, so pick another"),
        Some((file, v)) => wish(&dir, &format!("restore {} {}", hex(file), hex(&v.id))),
        None => wrong(format!("there are {} versions, numbered from 1", all.len())),
    }
}

fn new_key(dir: &Path) -> Result<()> {
    if !Drive::is_set_up(dir) {
        return wrong(format!("{} isn't a synced folder", dir.display()));
    }
    wish(dir, "new-key")
}

fn rewind(dir: &Path, what: &str, time: &str) -> Result<()> {
    if !Drive::is_set_up(dir) {
        return wrong(format!("{} isn't a synced folder", dir.display()));
    }
    let unit = match time.chars().last() {
        Some('s') => 1,
        Some('m') => 60,
        Some('h') => 3600,
        Some('d') => 86_400,
        _ => 0,
    };
    let n: Option<u64> = time.get(..time.len().saturating_sub(1)).and_then(|n| n.parse().ok());
    match n.and_then(|n| n.checked_mul(unit)).filter(|_| unit > 0) {
        Some(seconds) => wish(dir, &format!("{what} {}", now().saturating_sub(seconds))),
        None => wrong("say how long ago, for example 10m or 2h or 3d"),
    }
}
