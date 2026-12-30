//! Allodial Drive, for trying out. The page in the browser takes your own key. This program only has the test words, for
//! the demo and for folders, so nobody's own key passes through it.

use allodial_drive::storage::Storage;
use allodial_drive::wishes::{self, Wish};
use allodial_drive::{copy, now, page};
use std::fs;
use std::net::TcpListener;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use suite_core::crypto::Key;
use suite_core::disk::write_whole;
use suite_core::drive::{history, peek, Drive, Found, Outside};
use suite_core::model::{Content, Id, Version};
use suite_core::tunnel::Way;
use suite_core::{keys, qr, Fail, Result};
use suite_host::disk::DiskHost;
use suite_host::meet::{self, Rooms};
use suite_host::places::{self, new_copy_secret, new_word, void_words, CopyCode, Invitation, Places};
use suite_host::{client, guard, server};

const TEST_WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
/// How many generations of the key are looked for.
const GENERATIONS: u32 = 16;

/// Where the page is. The browser keeps its notes by this address, so it stays the same.
const PORT: u16 = 7391;

const HELP: &str = "\
allodial-drive web FOLDER [PORT]      Drive in your browser, with a host in this folder
allodial-drive demo FOLDER [PORT]     the same, and two computers with folders beside it, until Ctrl-C
allodial-drive run FOLDER [ADDRESS]   one computer, with a host at an address (127.0.0.1:7390)
allodial-drive serve FOLDER ADDRESS   a server for your files and other computers, which reach it at this address
allodial-drive serve FOLDER ADDRESS https://NAME   the same, and group meetings for browsers under that name
allodial-drive place FOLDER [GB]      a code for one more person on that server, and how much they may store
allodial-drive place FOLDER --void    makes every code useless that nobody has used yet
allodial-drive state FOLDER           says how that server is doing, and fails if somebody has to look after it
allodial-drive copy-code FOLDER       a code for a second copy of that server, on another computer
allodial-drive copy FOLDER [CODE]     keeps that copy in FOLDER, and fetches what is new every hour. With --once
                                      only once. With --yes it accepts that much has gone at the server
allodial-drive history FILE           every version of a file
allodial-drive restore FILE NUMBER    puts one of them back
allodial-drive rewind FOLDER TIME     puts everything back to how it was, for example 10m or 2h or 3d ago
allodial-drive new-key FOLDER [TIME]  after a computer was stolen. It goes on with a new key, which the stolen one
                                      doesn't have, and puts everything back if you say to when. Use it for each
                                      of your other folders too, without a time

With `web` you open Drive with your own key, and `serve` never sees a key. The others use public test words, so whatever you put in those folders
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
        ["demo", folder] => demo(Path::new(folder), PORT),
        ["demo", folder, port] => match port.parse() {
            Ok(port) => demo(Path::new(folder), port),
            Err(_) => wrong(format!("{port} isn't a port")),
        },
        ["run", folder] => run(&[("This computer", Path::new(folder))], "127.0.0.1:7390", 10),
        ["run", folder, address] => run(&[("This computer", Path::new(folder))], address, 10),
        ["serve", folder, address] => serve(Path::new(folder), address, None),
        ["serve", folder, address, meetings] => serve(Path::new(folder), address, Some(meetings)),
        ["place", folder] => another_place(Path::new(folder), None),
        ["place", folder, "--void"] => void(Path::new(folder)),
        ["place", folder, gb] => match gb.parse().ok().filter(|n| (1..1_000_000).contains(n)) {
            Some(gb) => another_place(Path::new(folder), Some(gb)),
            None => wrong(format!("{gb} isn't a number of GB")),
        },
        ["state", folder] => state(Path::new(folder)),
        ["copy-code", folder] => copy_code(Path::new(folder)),
        ["copy", folder, ref rest @ ..] => keep_copy(Path::new(folder), rest),
        ["history", file] => show_history(Path::new(file)),
        ["restore", file, number] => restore(Path::new(file), number),
        ["rewind", folder, time] => rewind(Path::new(folder), false, time),
        ["new-key", folder] => new_key(Path::new(folder)),
        ["new-key", folder, time] => rewind(Path::new(folder), true, time),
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

fn outside(address: &str) -> Outside {
    allodial_drive::outside(Arc::new(client::at(address)))
}

/// Starts a host with its page, and gives its address. With `test` the page opens with the test words by itself.
fn host(folder: &Path, port: u16, test: bool) -> Result<(TcpListener, Arc<DiskHost>, server::Page)> {
    if page::find("/engine.wasm").is_none() || page::find("/mail/engine.wasm").is_none() {
        return wrong("the engines for the browser aren't built yet. Run web/build.sh");
    }
    let (host, name) = allodial_drive::host(folder)?;
    let store = name + if test { "\ntry" } else { "" };
    let l = TcpListener::bind(("127.0.0.1", port))
        .map_err(|e| Fail::Disk(format!("port {port} can't be used, maybe because this runs already: {e}")))?;
    let page: server::Page = Arc::new(move |path| match path {
        "/store" => Some(page::store(&store)),
        _ => page::find(path),
    });
    Ok((l, Arc::new(host), page))
}

/// Where a server listens, unless its address says something else.
const SERVER: u16 = 7390;
/// Where it listens for meetings, only for a program on the same computer that has a certificate.
const MEETINGS: u16 = 7392;

/// A server for other computers. It has a place for each key, and learns neither the key nor what is in the files.
fn serve(folder: &Path, address: &str, meetings: Option<&str>) -> Result<()> {
    if folder.is_dir() && !folder.join("places").is_dir() && fs::read_dir(folder)?.next().is_some() {
        return wrong(format!("{} has other things in it, so pick a new folder", folder.display()));
    }
    let meetings = match meetings {
        Some(m) if page::is_for_meetings(m) => Some(m.trim_end_matches('/')),
        Some(m) => return wrong(format!("{m} isn't an address for meetings. Write it like https://meet.example")),
        None => None,
    };
    let at = guard::listen_at(address).map_err(Fail::Disk)?;
    let whole = match address.parse::<std::net::Ipv6Addr>() {
        Ok(ip) => format!("[{ip}]:{SERVER}"),
        Err(_) if address.rsplit_once(':').is_some_and(|(_, port)| port.parse::<u16>().is_ok()) => address.into(),
        Err(_) => format!("{address}:{SERVER}"),
    };
    let port = whole.rsplit_once(':').and_then(|(_, p)| p.parse().ok()).unwrap_or(SERVER);
    fs::create_dir_all(folder)?;
    let door = guard::door(folder)?;
    let way = door.way(&whole);
    if Way::read(&way.letters()).is_none() {
        return wrong("this isn't an address. Write it like 192.168.1.20 or home.example");
    }
    let places = Places::open(folder, way.which())?;
    let l = TcpListener::bind((at, port)).map_err(|e| Fail::Disk(format!("{at}, port {port}: {e}")))?;
    write_whole(&folder.join("address"), whole.as_bytes())?;
    println!("Everything is kept in {}, encrypted. This program can't read any of it.", folder.display());
    println!(
        "It listens on {}, port {port}.",
        if at.is_unspecified() { "every address".into() } else { at.to_string() }
    );
    match places.many() {
        0 => another_place(folder, None)?,
        1 => println!("One person has a place here. For another code: allodial-drive place {}", folder.display()),
        n => println!("{n} people have a place here. For another code: allodial-drive place {}", folder.display()),
    }
    if let Some(address) = meetings {
        let l = TcpListener::bind(("127.0.0.1", MEETINGS))
            .map_err(|e| Fail::Disk(format!("port {MEETINGS} for the meetings can't be used: {e}")))?;
        let rooms = Arc::new(Rooms::default());
        places.holds_meetings(address.into(), rooms.clone());
        std::thread::spawn(move || meet::serve(l, rooms, Arc::new(page::for_guests)));
        println!("Meetings are at {address}, which has to pass everything on to http://127.0.0.1:{MEETINGS}.");
    }
    println!("Stop with Ctrl-C at any moment. Starting it again goes on where it was.");
    let places = Arc::new(places);
    if places.sells() {
        println!(
            "Plans are sold here, as `plans` in the folder says. Programs find this server by ALLODIAL_PLANS={}",
            way.letters()
        );
        let places = places.clone();
        std::thread::spawn(move || {
            let mut minute = 0u64;
            loop {
                minute += 1;
                let _ = places.hear(); // whoever asks for the list is told what is wrong
                std::thread::sleep(Duration::from_secs(60));
                if minute.is_multiple_of(24 * 60) {
                    match places.tidy() {
                        Ok(0) => {}
                        Ok(n) => println!("{n} places were removed, since their plans ended more than 104 days ago."),
                        Err(e) => eprintln!("What is over wasn't removed: {e}"),
                    }
                }
            }
        });
    }
    guard::serve(l, places, door);
    Ok(())
}

/// Prints a code that opens one place, also while the server is running.
fn another_place(folder: &Path, gb: Option<u64>) -> Result<()> {
    let Ok(address) = fs::read_to_string(folder.join("address")) else {
        return wrong(format!("{} isn't the folder of a server", folder.display()));
    };
    let way = guard::door(folder)?.way(&address);
    let code = Invitation { way, word: new_word(folder, gb.map(|n| n * 1_000_000_000))? }.letters();
    println!("\nThis is the code for one person. They put it into Drive, under Storage, on each of their computers.");
    println!("Until somebody has used it, anybody who sees it can take the place. If somebody else may have seen it:");
    println!("  allodial-drive place {} --void\n\n{code}\n", folder.display());
    if let Some(c) = qr::write(&code.to_ascii_uppercase()) {
        println!("{}", c.text());
    }
    Ok(())
}

/// For a code that somebody else may have seen. Whoever has a place keeps it.
fn void(folder: &Path) -> Result<()> {
    if !folder.join("address").is_file() {
        return wrong(format!("{} isn't the folder of a server", folder.display()));
    }
    match void_words(folder)? {
        0 => println!("There was no unused code."),
        1 => println!("One unused code opens nothing any more."),
        n => println!("{n} unused codes open nothing any more."),
    }
    println!("This makes a new one: allodial-drive place {}", folder.display());
    Ok(())
}

/// How a server is doing. It ends with 1 if somebody has to do something, so a timer can send a message then.
fn state(folder: &Path) -> Result<()> {
    if !folder.join("places").is_dir() {
        return wrong(format!("{} isn't the folder of a server", folder.display()));
    }
    let s = places::state(folder)?;
    let [own, plans, after, reading] = s.places;
    let mut wrongs = vec![];
    println!("Disk            {} free of {}", size(s.free), size(s.disk));
    println!("Places          {own} without an end, {plans} with a plan, {after} in the 14 days after, {reading} only reading");
    if s.free < s.disk / 5 {
        wrongs.push(
            "The disk is more than 80 percent full. The shop sells no new places until there is more room.".into(),
        );
    }
    match s.copied {
        None => println!("Second copy     none"),
        Some(0) => wrongs.push("The second copy has never been here.".into()),
        Some(at) => {
            println!("Second copy     last here at {}", date(at));
            if now().saturating_sub(at) > 3 * 3600 {
                wrongs.push("The second copy hasn't been here for more than three hours.".into());
            }
        }
    }
    if s.damaged > 0 {
        wrongs
            .push(format!("{} pieces are damaged. Look at the disk, and fetch them from the second copy.", s.damaged));
    }
    if s.unread > 0 {
        wrongs.push(format!("{} places have no readable file `place`, and the server won't start again.", s.unread));
    }
    println!("Version         {}", env!("CARGO_PKG_VERSION"));
    if wrongs.is_empty() {
        println!("\nAll is well.");
        return Ok(());
    }
    println!("\n{}", wrongs.join("\n"));
    std::process::exit(1);
}

/// Prints a code for the second copy. Whoever has it can read everything that is stored, sealed as it is.
fn copy_code(folder: &Path) -> Result<()> {
    let Ok(address) = fs::read_to_string(folder.join("address")) else {
        return wrong(format!("{} isn't the folder of a server", folder.display()));
    };
    let way = guard::door(folder)?.way(&address);
    let code = CopyCode { way, secret: new_copy_secret(folder)? }.letters();
    println!("This is the code for the second copy of this server. A code from before doesn't work any more.");
    println!("On a computer at another company:\n\n  allodial-drive copy FOLDER {code}\n");
    println!("Keep a copy of the file {} somewhere safe.", folder.join("door").display());
    println!("Without it nobody could connect any more after this server is lost, and whoever has it can pose as this");
    println!("server. That is why the second copy never gets it.");
    Ok(())
}

/// Keeps the second copy of a server, until it is stopped or with `--once` for one round.
fn keep_copy(folder: &Path, rest: &[&str]) -> Result<()> {
    let (flags, codes): (Vec<&str>, Vec<&str>) = rest.iter().partition(|a| a.starts_with("--"));
    if codes.len() > 1 || flags.iter().any(|f| !matches!(*f, "--once" | "--yes")) {
        return wrong("write it like this: allodial-drive copy FOLDER [CODE] [--once] [--yes]");
    }
    let (once, mut yes) = (flags.contains(&"--once"), flags.contains(&"--yes"));
    let code = match codes.first() {
        Some(code) => code.to_string(),
        None => match fs::read_to_string(folder.join("code")) {
            Ok(code) => code,
            Err(_) => return wrong(format!("give the code, or put it into {}", folder.join("code").display())),
        },
    };
    let Some(code) = CopyCode::read(code.trim()) else {
        return wrong("this isn't the code of a copy. `allodial-drive copy-code` makes one at the server");
    };
    fs::create_dir_all(folder)?;
    let mut before = Instant::now();
    loop {
        // Only the time that this has been running counts, so that a clock that jumps removes nothing early.
        let ran = before.elapsed().as_secs();
        before = Instant::now();
        let t = now();
        let r = copy::round(folder, &code, yes, t / 86_400, (!once).then_some(ran));
        // A yes is for what is gone now, and not for whatever goes later.
        yes = false;
        let (line, well) = match r {
            Ok(done) => (done_line(&done), done.refused.is_none() && done.failed == 0),
            Err(e) => (format!("The round didn't finish, and it is tried again next time: {e}"), false),
        };
        let line = format!("{} {line}", date(t));
        println!("{line}");
        write_whole(&folder.join("last"), format!("{line}\n").as_bytes())?;
        if once {
            if !well {
                std::process::exit(1);
            }
            return Ok(());
        }
        std::thread::sleep(Duration::from_secs(3600));
    }
}

fn done_line(d: &copy::Done) -> String {
    let mut line = match &d.refused {
        Some(why) => format!("{why} "),
        None => String::new(),
    };
    line += &format!("{} files and {} came, {} wait to be removed", d.files, size(d.bytes), d.waiting);
    line += &format!(", {} were damaged.", d.damaged);
    if d.kept > 0 {
        line += &format!(" The server has lost part of {} files, and what was there is kept as .before.", d.kept);
    }
    if d.failed > 0 {
        line += &format!(" {} files couldn't be fetched.", d.failed);
    }
    line
}

/// The day and the time in words that sort, by the calendar (Howard Hinnant's `civil_from_days`).
fn date(t: u64) -> String {
    let z = t / 86_400 + 719_468;
    let (era, doe) = (z / 146_097, z % 146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, (mp + 2) % 12 + 1);
    let year = era * 400 + yoe + u64::from(month <= 2);
    format!("{year}-{month:02}-{day:02} {:02}:{:02} UTC", t / 3600 % 24, t / 60 % 60)
}

/// The way to the mail providers, which only the page may use.
fn mail() -> server::Beside {
    let pass = allodial_drive::pass::Pass::default();
    server::Beside { path: "/mail", largest: allodial_drive::pass::LARGEST, answer: Arc::new(move |b| pass.answer(b)) }
}

fn web(folder: &Path, port: u16) -> Result<()> {
    let (l, host, page) = host(folder, port, false)?;
    println!("Open this in a browser:\n  http://127.0.0.1:{port}/");
    println!("What the host gets to see is in {}", folder.join("host").display());
    println!("Stop with Ctrl-C at any moment. Starting it again goes on where it was.");
    let storage = Arc::new(Storage::open(folder.to_path_buf(), host)?);
    let beside = vec![mail(), storage.beside()];
    server::serve_beside(l, storage, Some(page), beside);
    Ok(())
}

fn demo(folder: &Path, port: u16) -> Result<()> {
    let (l, host, page) = host(folder, port, true)?;
    let address = l.local_addr()?.to_string();
    std::thread::spawn(move || server::serve_beside(l, host, Some(page), vec![mail()]));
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
        return Drive::open(dir, &roots()?, outside(address));
    }
    fs::create_dir_all(dir)?;
    let (d, found) = Drive::create(dir, roots()?, outside(address))?;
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
    let (done, later) = if d.status.online { wishes::carry_out(d, dir, &roots()?)? } else { (vec![], None) };
    done.iter().for_each(|what| say(name, what));
    if !done.is_empty() {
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
    if let Some(e) = later {
        line += &format!("\n              {e}. It is tried again");
    }
    if let (Err(e), true) = (&sent, s.online) {
        line += &format!("\n              {e}");
    }
    Ok((line, sent.unwrap_or(false)))
}

fn roots() -> Result<Vec<Key>> {
    Ok(keys::from_words(TEST_WORDS, GENERATIONS - 1).map_err(Fail::Disk)?.into_iter().map(|k| k.1).collect())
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

fn wish(dir: &Path, w: Wish) -> Result<()> {
    wishes::leave(dir, &w)?;
    println!("Done as soon as Allodial Drive runs for this folder, which is right away if it already does.");
    Ok(())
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
        Some((file, v)) => wish(&dir, Wish::Restore(*file, v.id)),
        None => wrong(format!("there are {} versions, numbered from 1", all.len())),
    }
}

fn new_key(dir: &Path) -> Result<()> {
    if !Drive::is_set_up(dir) {
        return wrong(format!("{} isn't a synced folder", dir.display()));
    }
    wish(dir, Wish::NewKey { to: None, when: None })
}

fn rewind(dir: &Path, new_key: bool, time: &str) -> Result<()> {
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
        Some(seconds) => {
            let when = now().saturating_sub(seconds);
            wish(dir, if new_key { Wish::NewKey { to: None, when: Some(when) } } else { Wish::Rewind(when) })
        }
        None => wrong("say how long ago, for example 10m or 2h or 3d"),
    }
}
