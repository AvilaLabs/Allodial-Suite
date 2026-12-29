//! The host at the end of a protected connection (`suite_core::tunnel`), for other devices than the computer it runs on.
//!
//! A request goes over it as it is, without HTTP, and the answer is a byte that says how it went and what `server::reply` gives.
//! There are no pages here.

use crate::server::reply;
use crate::{refusal, Carry, Far, LARGEST};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use suite_core::host::Host;
use suite_core::tunnel::{answer, knock, Door, Ends, Way, HEAD, HELLO};
use suite_core::{Fail, Result};

/// More than any answer can be, so a host can't fill the memory of a program.
const LONGEST: usize = 8 << 20;
/// Connections of those who have the pass, and of those who haven't shown it yet, in all and from one address.
const AT_ONCE: usize = 256;
const KNOCKING: usize = 64;
const FROM_ONE: usize = 8;
const PATIENCE: Duration = Duration::from_secs(5);
const QUIET: Duration = Duration::from_secs(60);

fn random(b: &mut [u8]) {
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(b)).expect("no randomness from the system");
}

/// The keys of the host, from its folder. They are made on the first start.
pub fn door(folder: &Path) -> Result<Door> {
    let file = folder.join("door");
    match std::fs::read(&file) {
        // A new one would lock everybody out, so it isn't made in the place of one that can't be read.
        Ok(b) => <[u8; 64]>::try_from(b)
            .ok()
            .and_then(|b| Door::from(&b))
            .ok_or_else(|| Fail::Disk(format!("{} is damaged", file.display()))),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            let (d, new) = (Door::new(&mut random), folder.join("door.new"));
            {
                use std::os::unix::fs::OpenOptionsExt;
                let mut f =
                    std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&new)?;
                f.write_all(&d.bytes())?;
                f.sync_all()?;
            }
            std::fs::rename(&new, &file)?;
            suite_core::disk::sync_folder(folder)?;
            Ok(d)
        }
        Err(e) => Err(e.into()),
    }
}

#[derive(Default)]
struct Guests {
    inside: usize,
    knocking: usize,
    from: HashMap<IpAddr, usize>,
}

/// A place among those who knock, and then among those inside. It is free again when this is dropped.
struct Place {
    guests: Arc<Mutex<Guests>>,
    from: IpAddr,
    inside: bool,
}

impl Place {
    fn new(guests: &Arc<Mutex<Guests>>, from: IpAddr) -> Option<Place> {
        let mut g = guests.lock().unwrap_or_else(|e| e.into_inner());
        if g.knocking >= KNOCKING || g.from.get(&from).is_some_and(|n| *n >= FROM_ONE) {
            return None;
        }
        g.knocking += 1;
        *g.from.entry(from).or_default() += 1;
        Some(Place { guests: guests.clone(), from, inside: false })
    }

    fn leave_the_door(g: &mut Guests, from: &IpAddr) {
        g.knocking -= 1;
        if let Some(n) = g.from.get_mut(from) {
            *n -= 1;
            if *n == 0 {
                g.from.remove(from);
            }
        }
    }

    fn enter(&mut self) -> bool {
        let mut g = self.guests.lock().unwrap_or_else(|e| e.into_inner());
        if g.inside >= AT_ONCE {
            return false;
        }
        g.inside += 1;
        Place::leave_the_door(&mut g, &self.from);
        self.inside = true;
        true
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut g = self.guests.lock().unwrap_or_else(|e| e.into_inner());
        if self.inside {
            g.inside -= 1;
        } else {
            Place::leave_the_door(&mut g, &self.from);
        }
    }
}

/// Answers everybody who has the pass. Nobody else hears anything.
pub fn serve(listener: TcpListener, host: Arc<dyn Host>, door: Door) {
    let (guests, door) = (Arc::new(Mutex::new(Guests::default())), Arc::new(door));
    for s in listener.incoming() {
        let Ok(s) = s else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        let Some(place) = s.peer_addr().ok().and_then(|a| Place::new(&guests, a.ip())) else { continue };
        let (host, door) = (host.clone(), door.clone());
        std::thread::spawn(move || {
            let _ = talk(s, &*host, &door, place);
        });
    }
}

fn talk(mut s: TcpStream, host: &dyn Host, door: &Door, mut place: Place) -> std::io::Result<()> {
    s.set_nodelay(true)?;
    s.set_write_timeout(Some(QUIET))?;
    let mut hello = [0; HELLO];
    // All of it has to be there in time, and not only the next byte.
    let until = std::time::Instant::now() + PATIENCE;
    let mut have = 0;
    while have < HELLO {
        let left = until.checked_duration_since(std::time::Instant::now()).filter(|d| !d.is_zero());
        s.set_read_timeout(Some(left.ok_or(ErrorKind::TimedOut)?))?;
        match s.read(&mut hello[have..])? {
            0 => return Ok(()),
            n => have += n,
        }
    }
    let Some((back, mut ends)) = answer(door, &hello, &mut random) else {
        // It looks the same from outside as a host that waits for more.
        if let Some(left) = until.checked_duration_since(std::time::Instant::now()).filter(|d| !d.is_zero()) {
            std::thread::sleep(left);
        }
        return Ok(());
    };
    s.write_all(&back)?;
    // The first words can be repeated by somebody who recorded them. Whoever can write a message after the answer is a
    // real one.
    let mut first = read(&mut s, &mut ends, LARGEST)?;
    if !place.enter() {
        return Ok(());
    }
    s.set_read_timeout(Some(QUIET))?;
    while let Some(body) = first.take() {
        let (status, body) = reply(&body, host);
        let how = match &status[..3] {
            "200" => 0,
            "409" => 1,
            "500" => 2,
            _ => 3,
        };
        s.write_all(&ends.write(&[&[how], &body[..]].concat()))?;
        if how == 3 {
            break;
        }
        first = read(&mut s, &mut ends, LARGEST)?;
    }
    Ok(())
}

/// The next message, or None if they hung up before one began.
fn read(s: &mut TcpStream, ends: &mut Ends, most: usize) -> std::io::Result<Option<Vec<u8>>> {
    let bad = || std::io::Error::other("a message was changed on the way");
    let mut head = [0; HEAD];
    if s.read(&mut head[..1])? == 0 {
        return Ok(None);
    }
    s.read_exact(&mut head[1..])?;
    let coming = ends.head(&head, most).ok_or_else(bad)?;
    let mut sealed = Vec::new();
    s.take(coming.sealed as u64).read_to_end(&mut sealed)?;
    ends.body(&coming, &sealed).map(Some).ok_or_else(bad)
}

// ---- the program's end --------------------------------------------------------------------------------

pub type Client = Far<Line>;

pub fn at(way: Way) -> Client {
    Far(Line { way, open: Mutex::new(None) })
}

pub struct Line {
    way: Way,
    open: Mutex<Option<(TcpStream, Ends)>>,
}

fn trouble(e: std::io::Error) -> Fail {
    Fail::Host(match e.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => "doesn't answer".into(),
        ErrorKind::ConnectionRefused => "isn't running at that address".into(),
        _ => e.to_string(),
    })
}

impl Line {
    fn connect(&self) -> std::io::Result<(TcpStream, Ends)> {
        let mut last = std::io::Error::other("there is no such address");
        for a in self.way.address.to_socket_addrs().map_err(|_| std::io::Error::other("there is no such address"))? {
            let s = match TcpStream::connect_timeout(&a, Duration::from_secs(10)) {
                Ok(s) => s,
                Err(e) => {
                    last = e;
                    continue;
                }
            };
            return self.greet(s);
        }
        Err(last)
    }

    fn greet(&self, mut s: TcpStream) -> std::io::Result<(TcpStream, Ends)> {
        s.set_nodelay(true)?;
        s.set_write_timeout(Some(QUIET))?;
        s.set_read_timeout(Some(Duration::from_secs(15)))?;
        let (k, hello) = knock(&self.way, &mut random).ok_or_else(|| std::io::Error::other("has no key"))?;
        s.write_all(&hello)?;
        let mut back = [0; HELLO];
        s.read_exact(&mut back).map_err(|e| match e.kind() {
            ErrorKind::UnexpectedEof => std::io::Error::other("didn't let this device in. Its code may be an old one"),
            _ => e,
        })?;
        let ends = k.enter(&back).ok_or_else(|| std::io::Error::other("isn't the one this device knows"))?;
        s.set_read_timeout(Some(QUIET))?;
        Ok((s, ends))
    }

    fn once((s, ends): &mut (TcpStream, Ends), body: &[u8]) -> std::io::Result<Vec<u8>> {
        s.write_all(&ends.write(body))?;
        read(s, ends, LONGEST)?.ok_or_else(|| ErrorKind::UnexpectedEof.into())
    }
}

impl Carry for Line {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        let judge = |a: Vec<u8>| match a.split_first() {
            Some((0, rest)) => Ok(rest.to_vec()),
            Some((_, rest)) => Err(refusal(rest)),
            None => Err(Fail::Host("gave an answer that makes no sense".into())),
        };
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        // The host may have closed a connection that was quiet for long. Everything can be asked twice.
        if let Some(mut c) = open.take() {
            if let Ok(a) = Self::once(&mut c, body) {
                *open = Some(c);
                return judge(a);
            }
        }
        let mut c = self.connect().map_err(trouble)?;
        let a = Self::once(&mut c, body).map_err(trouble)?;
        *open = Some(c);
        judge(a)
    }
}
