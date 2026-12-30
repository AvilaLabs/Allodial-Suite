//! Where the files are: on this computer, or at a server that its owner has chosen. The page and the folder both talk to this, and it can
//! change while they run.
//!
//! It answers for the host on this computer in any case, since whoever still has notes about that one has to read it to its end before
//! going to the server. Each of them does so for itself, and `Rows::go_to` says how.
//!
//! ```text
//!     server         the one in use. Whether it is there is all that decides it, and it is always replaced as a whole
//!     server.next    where files are being copied to, so that it goes on after a new start. That is another server, or `here`
//!     server.gone    the ids of those that somebody has given up, since they never come back
//!     server.before  the ones that were in use before. A page that wasn't open since then still has to read there what it doesn't know yet
//! ```

use crate::quoted;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use suite_core::crypto::{Key, Proof};
use suite_core::disk::sync_folder;
use suite_core::drive::hex;
use suite_core::host::{Blocks, By, Have, Host, Name, Put, Room, Sheet};
use suite_core::tunnel::Way;
use suite_core::{Fail, Result};
use suite_host::disk::{self, DiskHost};
use suite_host::guard::{dial, Dial, Lines};
use suite_host::near::Near;
use suite_host::places::Invitation;
use suite_host::server::Beside;

/// The longest thing the page has to say here is a code.
const LARGEST: usize = 2000;
/// The host on this computer.
const HERE: Name = [0; 32];

pub struct Storage {
    home: PathBuf,
    here: Arc<DiskHost>,
    /// Whether what is at the server is also kept on this computer.
    keeps: Arc<AtomicBool>,
    /// See `Near`. While files are on their way somewhere, no copy here goes.
    frees: Arc<Mutex<Option<Name>>>,
    dial: Dial,
    rests: AtomicBool,
    known: Mutex<Known>,
}

#[derive(Default)]
struct Known {
    server: Option<Server>,
    /// Somebody has given its code. Files only go there after they said yes to it.
    next: Option<Goal>,
    /// They did.
    begun: bool,
    /// The server was chosen at a first start and has let nobody in from here yet. So nothing is lost if it is another one after all.
    new: bool,
    /// Those from before, each of them once.
    before: Vec<Server>,
    /// Those of them that are gone for good. Nothing connects to them any more.
    gone: Vec<Name>,
}

/// Where the files are to go.
#[derive(Clone)]
enum Goal {
    Here,
    Server(Server),
}

impl Goal {
    fn at(&self) -> Name {
        self.server().map_or(HERE, Server::at)
    }

    fn server(&self) -> Option<&Server> {
        match self {
            Goal::Here => None,
            Goal::Server(s) => Some(s),
        }
    }

    fn line(&self) -> String {
        self.server().map_or(HOME.into(), |s| s.code.letters())
    }

    fn json(&self, more: &str) -> String {
        let zeros = |n: usize| "0".repeat(n);
        match self {
            Goal::Here => {
                format!("{{\"at\":\"{}\",\"address\":null,\"word\":\"{}\"{more}}}", hex(&HERE), zeros(32))
            }
            Goal::Server(s) => s.json(more),
        }
    }
}

/// What `server.next` says for this computer.
const HOME: &str = "here";

#[derive(Clone)]
struct Server {
    code: Invitation,
    lines: Lines,
    far: Arc<dyn Host>,
}

impl Server {
    fn new(code: Invitation, dial: &Dial) -> Server {
        let lines = Lines::new(code.way.clone(), dial.clone());
        Server { far: Arc::new(lines.far()), lines, code }
    }

    fn at(&self) -> Name {
        self.code.way.which()
    }

    fn json(&self, more: &str) -> String {
        let (at, address, word) = (hex(&self.at()), quoted(&self.code.way.address), hex(&self.code.word));
        let way = self.way();
        format!("{{\"at\":\"{at}\",\"address\":{address},\"word\":\"{word}\",\"way\":\"{way}\"{more}}}")
    }

    /// The code for other computers with the same key. They need no word, since the server knows the key.
    fn way(&self) -> String {
        Invitation { word: [0; 16], ..self.code.clone() }.letters()
    }
}

fn wrong<T>(m: &str) -> Result<T> {
    Err(Fail::Disk(m.into()))
}

impl Known {
    fn all(&self) -> impl Iterator<Item = &Server> {
        // Going back to one that was given up is a choice like any other, and from then on it isn't gone any more.
        self.server.iter().chain(self.next.as_ref().and_then(Goal::server)).chain(&self.before)
    }
}

impl Known {
    fn is_gone(&self, at: &Name) -> bool {
        self.gone.contains(at) && self.server.as_ref().is_none_or(|s| s.at() != *at)
    }
}

/// A name as it is written in hex.
fn id(s: &str) -> Option<Name> {
    let b: Option<Vec<u8>> = (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect();
    b?.try_into().ok()
}

impl Storage {
    /// `home` is the folder of the app, and `here` the host in it.
    pub fn open(home: PathBuf, here: Arc<DiskHost>) -> Result<Storage> {
        Storage::open_over(home, here, Arc::new(dial))
    }

    /// The same for a program that has somebody else open its connections.
    pub fn open_over(home: PathBuf, here: Arc<DiskHost>, dial: Dial) -> Result<Storage> {
        let lines = |name: &str| -> Result<Vec<String>> {
            match fs::read_to_string(home.join(name)) {
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(vec![]),
                t => Ok(t?.lines().map(String::from).collect()),
            }
        };
        // Going on without it would show the files as they were before they were moved.
        let damaged = |name: &str| Fail::Disk(format!("{} is damaged", home.join(name).display()));
        let server = |name: &str, line: &String| match Invitation::read(line) {
            Some(code) => Ok(Server::new(code, &dial)),
            None => Err(damaged(name)),
        };
        let whole = |name: &str| match lines(name)? {
            l if l.is_empty() && home.join(name).exists() => Err(damaged(name)),
            l => Ok(l),
        };
        let (now, then) = (whole("server")?, whole("server.next")?);
        let mut known = Known { new: now.iter().any(|l| l == "new"), ..Known::default() };
        known.server = now.first().map(|l| server("server", l)).transpose()?;
        known.next = match then.first() {
            Some(l) if l == HOME => Some(Goal::Here),
            Some(l) => Some(Goal::Server(server("server.next", l)?)),
            None => None,
        };
        let ids = lines("server.gone")?;
        known.gone = ids.iter().map(|l| id(l).ok_or_else(|| damaged("server.gone"))).collect::<Result<_>>()?;
        if known.next.as_ref().is_some_and(|n| n.at() == known.server.as_ref().map_or(HERE, Server::at)) {
            fs::remove_file(home.join("server.next"))?; // it stopped right after everything was moved
            known.next = None;
        }
        known.begun = known.next.is_some();
        known.before = lines("server.before")?.iter().map(|l| server("server.before", l)).collect::<Result<_>>()?;
        let keeps = Arc::new(AtomicBool::new(now.iter().any(|l| l == "near")));
        for s in known.before.iter().filter(|s| known.gone.contains(&s.at())) {
            s.lines.rest(true);
        }
        let rests = AtomicBool::new(false);
        let s = Storage { home, here, keeps, frees: Arc::default(), dial, rests, known: Mutex::new(known) };
        s.may_free(&s.known());
        Ok(s)
    }

    fn may_free(&self, known: &Known) {
        let one = known.server.as_ref().filter(|_| !known.begun && !known.new).map(Server::at);
        *self.frees.lock().unwrap_or_else(|e| e.into_inner()) = one;
    }

    /// While it rests nothing is asked of a server and nothing connects to one, which is for a phone that shows something else. The host on this
    /// computer goes on answering.
    pub fn rest(&self, on: bool) {
        let known = self.known();
        self.rests.store(on, Ordering::SeqCst);
        for s in known.all() {
            s.lines.rest(on || known.is_gone(&s.at()));
        }
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn write_lines(&self, name: &str, lines: &[String]) -> Result<()> {
        use std::os::unix::fs::OpenOptionsExt;
        let half = self.home.join(format!("{name}.half"));
        let mut f = fs::File::options().write(true).create(true).truncate(true).mode(0o600).open(&half)?;
        f.write_all(lines.iter().map(|l| format!("{l}\n")).collect::<String>().as_bytes())?;
        f.sync_all()?;
        fs::rename(half, self.home.join(name))?;
        sync_folder(&self.home)
    }

    /// The one in use.
    fn write(&self, code: &Invitation, new: bool) -> Result<()> {
        let near = self.keeps.load(Ordering::Relaxed).then(|| "near".to_string());
        let new = new.then(|| "new".to_string());
        self.write_lines("server", &[code.letters()].into_iter().chain(near).chain(new).collect::<Vec<_>>())
    }

    /// The one that was in use can still be asked, however long it takes until everybody here has read it to its end.
    fn leave_behind(&self, known: &mut Known, s: Server) -> Result<()> {
        let mut before: Vec<Server> = known.before.iter().filter(|b| b.at() != s.at()).cloned().collect();
        before.push(s);
        self.write_lines("server.before", &before.iter().map(|b| b.code.letters()).collect::<Vec<_>>())?;
        known.before = before;
        Ok(())
    }

    fn forget(&self, name: &str) -> Result<()> {
        match fs::remove_file(self.home.join(name)) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
            _ => sync_folder(&self.home),
        }
    }

    /// What the page may know and ask for: a word, and sometimes more behind it. The answer is always how things are after that.
    ///
    ///   look CODE      connects to the server of this code, which has to prove that it is that one. For the one in use the code may have
    ///                  another address or word than before
    ///   ours           the same with the server of Avila Labs, where plans are sold
    ///   home           the files may come back to this computer
    ///   read CODE      what the code says, without connecting to anything
    ///   first          uses it at once, as there is nothing here that could be moved
    ///   in             the server knows the key that is used here
    ///   begin          the files may go there
    ///   stop           not, or not any more
    ///   use            from here on it is the one in use
    ///   gone ID        the server in use, or one from before, never comes back. What only it had is lost. It has to be silent at this moment
    ///   near           what is at the server is also kept here, or `far` for only what is here already
    ///   address TEXT   the server in use can be reached at another address
    pub fn ask(&self, what: &str) -> Result<String> {
        let (what, more) = what.trim().split_once(' ').unwrap_or((what.trim(), ""));
        match what {
            "" => {}
            "look" | "ours" => {
                let ours = if what == "ours" { ours() } else { None };
                let Some(code) = ours.or_else(|| Invitation::read(more)) else {
                    return wrong(
                        "That isn’t the code of a server. It begins with allodrive1, and all of it is needed.",
                    );
                };
                let new = Server::new(code, &self.dial);
                let known = self.known();
                if known.new && known.server.as_ref().is_some_and(|s| s.at() != new.at()) {
                    return wrong("Drive is about to begin on another server. Go on without that one first.");
                }
                if known.begun && known.next.as_ref().is_some_and(|n| n.at() != new.at()) {
                    return wrong("Your files are on their way somewhere else. Stop that first.");
                }
                drop(known);
                reach(&new)?;
                let mut known = self.known();
                new.lines.rest(self.rests.load(Ordering::SeqCst));
                if known.server.as_ref().is_some_and(|s| s.at() == new.at()) {
                    self.write(&new.code, known.new)?;
                    known.server = Some(new);
                } else if !known.begun {
                    known.next = Some(Goal::Server(new));
                } else if known.next.as_ref().is_some_and(|n| n.at() == new.at()) {
                    let next = Goal::Server(new);
                    self.write_lines("server.next", &[next.line()])?;
                    known.next = Some(next);
                }
            }
            "home" => {
                let mut known = self.known();
                if known.server.is_none() || known.new {
                    return wrong("Your files are on this computer already.");
                }
                if known.begun {
                    return wrong("Your files are on their way somewhere else. Stop that first.");
                }
                known.next = Some(Goal::Here);
            }
            "read" => {
                let Some(code) = Invitation::read(more) else { return wrong("This isn’t the code of a server.") };
                let (at, address) = (hex(&code.way.which()), quoted(&code.way.address));
                return Ok(format!("{{\"at\":\"{at}\",\"address\":{address}}}"));
            }
            "first" => {
                let mut known = self.known();
                let Some(Goal::Server(next)) = known.next.clone().filter(|_| known.server.is_none()) else {
                    return wrong("There is no server to begin with.");
                };
                self.write(&next.code, true)?;
                (known.server, known.next, known.begun, known.new) = (Some(next), None, false, true);
            }
            "in" => {
                let mut known = self.known();
                if let (Some(s), true) = (&known.server, known.new) {
                    self.write(&s.code, false)?;
                    known.new = false;
                }
            }
            "begin" => {
                let mut known = self.known();
                let Some(next) = &known.next else { return wrong("There is no server to begin with.") };
                *self.frees.lock().unwrap_or_else(|e| e.into_inner()) = None; // before anybody counts on what is here
                self.write_lines("server.next", &[next.line()])?;
                known.begun = true;
            }
            "stop" => {
                let mut known = self.known();
                self.forget("server.next")?;
                (known.next, known.begun) = (None, false);
                if known.new {
                    self.forget("server")?;
                    (known.server, known.new) = (None, false);
                }
            }
            "use" => {
                let mut known = self.known();
                let Some(next) = known.next.clone() else { return wrong("There is no server to begin with.") };
                if let Some(s) = known.server.clone() {
                    self.leave_behind(&mut known, s)?;
                }
                // This is the moment in which the files are moved. If it stops before the other file is gone, the next start does that.
                match next.server() {
                    Some(s) => self.write(&s.code, false)?,
                    None => self.forget("server")?,
                }
                (known.server, known.next, known.begun) = (next.server().cloned(), None, false);
                self.forget("server.next")?;
            }
            "gone" => {
                let at = id(more);
                let known = self.known();
                let Some(old) = known.server.iter().chain(&known.before).find(|s| Some(s.at()) == at).cloned() else {
                    return wrong("Drive doesn’t know this server.");
                };
                let in_use = |known: &Known| known.server.as_ref().is_some_and(|s| s.at() == old.at());
                if known.begun && in_use(&known) {
                    return wrong("Your files are on their way somewhere else. Stop that first.");
                }
                drop(known);
                // Asked anew and not taken from what was heard last. Another server at the same address isn't this one.
                match Server::new(old.code.clone(), &self.dial).far.now() {
                    Err(Fail::Away(_) | Fail::Elsewhere(_)) => {}
                    _ => return wrong("The server answers, so it isn’t gone. Nothing was changed."),
                }
                let mut known = self.known();
                if known.begun && in_use(&known) {
                    return wrong("Your files are on their way somewhere else. Stop that first.");
                }
                if !known.gone.contains(&old.at()) {
                    let gone: Vec<Name> = known.gone.iter().copied().chain([old.at()]).collect();
                    self.write_lines("server.gone", &gone.iter().map(|n| hex(n)).collect::<Vec<_>>())?;
                    known.gone = gone;
                }
                if in_use(&known) {
                    self.leave_behind(&mut known, old.clone())?;
                    // From here on the files are on this computer.
                    self.forget("server")?;
                    (known.server, known.new, known.next) = (None, false, None);
                }
                for s in known.before.iter().filter(|s| s.at() == old.at()) {
                    s.lines.rest(true);
                }
            }
            "near" | "far" => {
                self.keeps.store(what == "near", Ordering::Relaxed);
                let known = self.known();
                if let Some(s) = &known.server {
                    self.write(&s.code, known.new)?;
                }
            }
            "address" => {
                let Some(old) = self.known().server.clone() else { return wrong("There is no server yet.") };
                let port = old.code.way.address.rsplit_once(':').map_or("", |a| a.1);
                let whole = match more.parse::<std::net::Ipv6Addr>() {
                    Ok(ip) => format!("[{ip}]:{port}"),
                    Err(_) if more.rsplit_once(':').is_some_and(|a| a.1.parse::<u16>().is_ok()) => more.into(),
                    Err(_) => format!("{more}:{port}"),
                };
                let way = Way { address: whole, ..old.code.way };
                if Way::read(&way.letters()).is_none() {
                    return wrong("This isn’t an address. Write it like 192.168.1.20 or home.example.");
                }
                let new = Server::new(Invitation { way, ..old.code }, &self.dial);
                reach(&new)?;
                let mut known = self.known();
                new.lines.rest(self.rests.load(Ordering::SeqCst));
                self.write(&new.code, known.new)?;
                known.server = Some(new);
            }
            _ => return wrong("The page asked for something that makes no sense."),
        }
        self.may_free(&self.known());
        Ok(self.json())
    }

    fn json(&self) -> String {
        let known = self.known();
        let none = || "null".to_string();
        let next = known.next.as_ref().map_or_else(none, |n| n.json(&format!(",\"begun\":{}", known.begun)));
        let server = known.server.as_ref().map_or_else(none, |s| s.json(""));
        let at = hex(&known.server.as_ref().map_or(HERE, Server::at));
        let (new, near) = (known.new, self.keeps.load(Ordering::Relaxed));
        let before = known.before.iter().filter(|s| known.server.as_ref().is_none_or(|k| k.at() != s.at()));
        let before: Vec<String> = before.map(|s| s.json(&format!(",\"gone\":{}", known.is_gone(&s.at())))).collect();
        let before = before.join(",");
        let free = disk::free(&self.home).map_or_else(|_| none(), |f| f.0.to_string());
        let ours = ours().map_or_else(none, |c| format!("\"{}\"", hex(&c.way.which())));
        format!(
            "{{\"at\":\"{at}\",\"server\":{server},\"next\":{next},\"new\":{new},\"near\":{near},\"free\":{free},\"ours\":{ours},\"before\":[{before}]}}"
        )
    }

    /// The same for the page, beside its other requests.
    pub fn beside(self: &Arc<Self>) -> Beside {
        let s = self.clone();
        let answer = move |b: &[u8]| {
            let what = std::str::from_utf8(b).map_err(|_| "This can’t be read.".to_string())?;
            s.ask(what).map(String::into_bytes).map_err(|e| match e {
                Fail::Disk(m) => m,
                e => e.to_string(),
            })
        };
        Beside { path: "/server", largest: LARGEST, answer: Arc::new(answer) }
    }

    fn now_at(&self) -> Arc<dyn Host> {
        match &self.known().server {
            Some(s) => s.far.clone(),
            None => self.here.clone(),
        }
    }
}

/// The server where plans can be bought. There is none yet. When there is, its way stands here, and until then only a test has one. The word opens
/// nothing, since only a plan opens a place there.
fn ours() -> Option<Invitation> {
    let way = std::env::var("ALLODIAL_PLANS").ok().or_else(|| option_env!("ALLODIAL_PLANS").map(String::from))?;
    Some(Invitation { way: Way::read(way.trim())?, word: [0; 16] })
}

/// Whether the server is there and is the one in the code. It learns nothing but that somebody has the code.
fn reach(s: &Server) -> Result<()> {
    s.far.now().map(|_| ()).map_err(|e| match e {
        Fail::Away(m) => Fail::Disk(format!("The server at {} {m}. Nothing was changed.", s.code.way.address)),
        e => e,
    })
}

impl Host for Storage {
    fn which(&self) -> Name {
        self.known().server.as_ref().map_or(HERE, Server::at)
    }

    fn is_gone(&self, at: &Name) -> bool {
        self.known().is_gone(at)
    }

    fn way(&self) -> Option<String> {
        self.known().server.as_ref().map(Server::way)
    }

    fn place(&self, at: &Name, secret: &Key) -> Result<Option<Arc<dyn Host>>> {
        if *at == HERE {
            return Ok(Some(self.here.clone()));
        }
        let known = self.known();
        let server = known.all().find(|s| s.at() == *at);
        let far = server.map(|s| s.far.place(at, secret)).transpose()?.flatten();
        let far = far.ok_or_else(|| Fail::Elsewhere("isn’t the one that Drive uses here".into()))?;
        Ok(Some(Arc::new(Near { near: self.here.clone(), far, keeps: self.keeps.clone(), frees: self.frees.clone() })))
    }

    // Whoever doesn't say which one they mean gets the one in use.
    fn now(&self) -> Result<u64> {
        self.now_at().now()
    }

    fn how(&self) -> Result<Room> {
        self.now_at().how()
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        self.now_at().put_block(lane, by, number, block)
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.now_at().get_blocks(lanes)
    }

    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.now_at().put_common(sheet, number, block)
    }

    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.now_at().get_common(sheets)
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.now_at().put_piece(name, body)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.now_at().get_piece(name)
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.now_at().have(names)
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.now_at().leave(pieces, go)
    }
}
