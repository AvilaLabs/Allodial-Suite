//! Where the files are: on this computer, or at a server that its owner has chosen. The page and the folder both talk to this, and it can
//! change while they run.
//!
//! It answers for the host on this computer in any case, since whoever still has notes about that one has to read it to its end before
//! going to the server. Each of them does so for itself, and `Rows::go_to` says how.
//!
//! ```text
//!     server         the one in use. Whether it is there is all that decides it, and it is always replaced as a whole
//!     server.next    one that files are being copied to, so that it goes on after a new start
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
    dial: Dial,
    rests: AtomicBool,
    known: Mutex<Known>,
}

#[derive(Default)]
struct Known {
    server: Option<Server>,
    /// Somebody has given its code. Files only go there after they said yes to it.
    next: Option<Server>,
    /// They did.
    begun: bool,
    /// The server was chosen at a first start and has let nobody in from here yet. So nothing is lost if it is another one after all.
    new: bool,
}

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
        format!("{{\"at\":\"{at}\",\"address\":{address},\"word\":\"{word}\"{more}}}")
    }
}

fn wrong<T>(m: &str) -> Result<T> {
    Err(Fail::Disk(m.into()))
}

impl Storage {
    /// `home` is the folder of the app, and `here` the host in it.
    pub fn open(home: PathBuf, here: Arc<DiskHost>) -> Result<Storage> {
        Storage::open_over(home, here, Arc::new(dial))
    }

    /// The same for a program that has somebody else open its connections.
    pub fn open_over(home: PathBuf, here: Arc<DiskHost>, dial: Dial) -> Result<Storage> {
        let read = |name: &str| -> Result<Option<(Invitation, bool, bool)>> {
            let text = match fs::read_to_string(home.join(name)) {
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
                t => t?,
            };
            let mut lines = text.lines();
            let code = lines.next().and_then(Invitation::read);
            // Going on without it would show the files as they were before they were moved.
            let code = code.ok_or_else(|| Fail::Disk(format!("{} is damaged", home.join(name).display())))?;
            let more: Vec<_> = lines.collect();
            Ok(Some((code, more.contains(&"near"), more.contains(&"new"))))
        };
        let (server, mut next) = (read("server")?, read("server.next")?);
        let same = |a: &Invitation, b: &Invitation| a.way.which() == b.way.which();
        if server.as_ref().zip(next.as_ref()).is_some_and(|(s, n)| same(&s.0, &n.0)) {
            fs::remove_file(home.join("server.next"))?; // it stopped right after everything was moved
            next = None;
        }
        let keeps = Arc::new(AtomicBool::new(server.as_ref().is_some_and(|s| s.1)));
        let known = Known {
            begun: next.is_some(),
            new: server.as_ref().is_some_and(|s| s.2),
            server: server.map(|s| Server::new(s.0, &dial)),
            next: next.map(|n| Server::new(n.0, &dial)),
        };
        Ok(Storage { home, here, keeps, dial, rests: AtomicBool::new(false), known: Mutex::new(known) })
    }

    /// While it rests nothing is asked of a server and nothing connects to one, which is for a phone that shows something else. The host on this
    /// computer goes on answering.
    pub fn rest(&self, on: bool) {
        let known = self.known();
        self.rests.store(on, Ordering::SeqCst);
        for s in known.server.iter().chain(&known.next) {
            s.lines.rest(on);
        }
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn write(&self, name: &str, code: &Invitation, new: bool) -> Result<()> {
        use std::os::unix::fs::OpenOptionsExt;
        let half = self.home.join(name).with_extension("half");
        let mut f = fs::File::options().write(true).create(true).truncate(true).mode(0o600).open(&half)?;
        let near = if self.keeps.load(Ordering::Relaxed) { "near\n" } else { "" };
        let new = if new { "new\n" } else { "" };
        f.write_all(format!("{}\n{near}{new}", code.letters()).as_bytes())?;
        f.sync_all()?;
        fs::rename(half, self.home.join(name))?;
        sync_folder(&self.home)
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
    ///   first          uses it at once, as there is nothing here that could be moved
    ///   in             the server knows the key that is used here
    ///   begin          the files may go there
    ///   stop           not, or not any more
    ///   use            from here on it is the one in use
    ///   near           what is at the server is also kept here, or `far` for only what is here already
    ///   address TEXT   the server in use can be reached at another address
    pub fn ask(&self, what: &str) -> Result<String> {
        let (what, more) = what.trim().split_once(' ').unwrap_or((what.trim(), ""));
        match what {
            "" => {}
            "look" => {
                let Some(code) = Invitation::read(more) else {
                    return wrong(
                        "That isn’t the code of a server. It begins with allodrive1, and all of it is needed.",
                    );
                };
                let new = Server::new(code, &self.dial);
                let known = self.known();
                if known.server.as_ref().is_some_and(|s| s.at() != new.at()) {
                    return wrong("Your files are on another server already. Drive can’t move them from one server to another yet.");
                }
                if known.begun && known.next.as_ref().is_some_and(|n| n.at() != new.at()) {
                    return wrong("Your files are on their way to another server. Stop that first.");
                }
                drop(known);
                reach(&new)?;
                let mut known = self.known();
                new.lines.rest(self.rests.load(Ordering::SeqCst));
                if known.server.as_ref().is_some_and(|s| s.at() == new.at()) {
                    self.write("server", &new.code, known.new)?;
                    known.server = Some(new);
                } else if known.server.is_none() && !known.begun {
                    known.next = Some(new);
                }
            }
            "first" => {
                let mut known = self.known();
                let Some(next) = known.next.clone() else { return wrong("There is no server to begin with.") };
                self.write("server", &next.code, true)?;
                *known = Known { server: Some(next), new: true, ..Known::default() };
            }
            "in" => {
                let mut known = self.known();
                if let (Some(s), true) = (&known.server, known.new) {
                    self.write("server", &s.code, false)?;
                    known.new = false;
                }
            }
            "begin" => {
                let mut known = self.known();
                let Some(next) = &known.next else { return wrong("There is no server to begin with.") };
                self.write("server.next", &next.code, false)?;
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
                // This is the moment in which the files are moved. If it stops before the other file is gone, the next start does that.
                self.write("server", &next.code, false)?;
                (known.server, known.next, known.begun) = (Some(next), None, false);
                self.forget("server.next")?;
            }
            "near" | "far" => {
                self.keeps.store(what == "near", Ordering::Relaxed);
                let known = self.known();
                if let Some(s) = &known.server {
                    self.write("server", &s.code, known.new)?;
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
                self.write("server", &new.code, known.new)?;
                known.server = Some(new);
            }
            _ => return wrong("The page asked for something that makes no sense."),
        }
        Ok(self.json())
    }

    fn json(&self) -> String {
        let known = self.known();
        let none = || "null".to_string();
        let next = known.next.as_ref().map_or_else(none, |n| n.json(&format!(",\"begun\":{}", known.begun)));
        let server = known.server.as_ref().map_or_else(none, |s| s.json(""));
        let at = hex(&known.server.as_ref().map_or(HERE, Server::at));
        let (new, near) = (known.new, self.keeps.load(Ordering::Relaxed));
        let free = disk::free(&self.home).map_or_else(|_| none(), |f| f.0.to_string());
        format!("{{\"at\":\"{at}\",\"server\":{server},\"next\":{next},\"new\":{new},\"near\":{near},\"free\":{free}}}")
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

    fn place(&self, at: &Name, secret: &Key) -> Result<Option<Arc<dyn Host>>> {
        if *at == HERE {
            return Ok(Some(self.here.clone()));
        }
        let known = self.known();
        let server = known.server.iter().chain(&known.next).find(|s| s.at() == *at);
        let far = server.map(|s| s.far.place(at, secret)).transpose()?.flatten();
        let far = far.ok_or_else(|| Fail::Elsewhere("isn’t the one that Drive uses here".into()))?;
        Ok(Some(Arc::new(Near { near: self.here.clone(), far, keeps: self.keeps.clone() })))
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
