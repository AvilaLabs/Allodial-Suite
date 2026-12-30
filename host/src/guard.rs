//! The host at the end of a protected connection (`suite_core::tunnel`), for other devices than the computer it runs on.
//!
//! A request goes over it as it is, without HTTP, and the answer is a byte that says how it went and what `server::reply` gives.
//! There are no pages here.

use crate::calls::{Calls, Guest, Packets, STREAM};
use crate::server::reply;
use crate::{from_within, is_piece, refused, Ask, Carry, Far, LARGEST, PUT_COMMON};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use suite_core::crypto::sha256;
use suite_core::host::Host;
use suite_core::tunnel::{answer, knock, Door, Ends, Way, HEAD, HELLO};
use suite_core::{Fail, Result};

/// More than any answer can be, so a host can't fill the memory of a program.
const LONGEST: usize = 8 << 20;
/// Connections of those who have the pass, and of those who haven't shown it yet, in all and from one address.
const AT_ONCE: usize = 512;
const KNOCKING: usize = 512;
const FROM_ONE: usize = 8;
/// Connections that are about the place of one key.
const FOR_ONE: usize = 16;
const PATIENCE: Duration = Duration::from_secs(5);
const QUIET: Duration = Duration::from_secs(60);
/// Blocks a second for the common lane from one address, and how many can come at once. A program puts one a second at most, and large
/// files don't go this way. Who sends more has to wait, so filling a day from one address takes almost four hours.
const BLOCKS: f64 = 20.0;
const BURST: f64 = 200.0;

pub fn random(b: &mut [u8]) {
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

/// Where to listen, for an address that other devices use. If it is one of this computer, only there. A name, or the address of a router
/// that passes everything on, says nothing about where it comes in, so then it is everywhere.
pub fn listen_at(address: &str) -> std::result::Result<IpAddr, String> {
    let ip = address.parse().or_else(|_| address.parse().map(|a: std::net::SocketAddr| a.ip()));
    let Ok(ip) = ip else {
        let own = address.starts_with("localhost");
        return Ok(IpAddr::from(if own { [127, 0, 0, 1] } else { [0; 4] }));
    };
    let near = match ip {
        IpAddr::V4(v) => v.is_loopback() || v.is_private() || v.is_link_local(),
        IpAddr::V6(v) => v.is_loopback(),
    };
    match std::net::UdpSocket::bind((ip, 0)) {
        Ok(_) => Ok(ip),
        Err(_) if near => Err(format!("This computer doesn't have the address {ip}.")),
        Err(_) => Ok(IpAddr::from([0; 4])),
    }
}

#[derive(Default)]
struct Guests {
    inside: usize,
    knocking: usize,
    from: HashMap<IpAddr, usize>,
    /// By the id of a place.
    places: HashMap<[u8; 32], usize>,
    /// What each address may still send at once, and when that was worked out.
    blocks: HashMap<IpAddr, (f64, Instant)>,
}

/// Somebody with IPv6 has a whole network of addresses, and it counts as one.
fn network(from: IpAddr) -> IpAddr {
    match from {
        IpAddr::V6(a) if a.to_ipv4_mapped().is_none() => IpAddr::V6((u128::from(a) >> 64 << 64).into()),
        a => a,
    }
}

impl Guests {
    /// How long a block for the common lane from there has to wait.
    fn wait(&mut self, from: IpAddr, now: Instant) -> Duration {
        let full = |(left, at): (f64, Instant)| (left + BLOCKS * now.duration_since(at).as_secs_f64()).min(BURST);
        if self.blocks.len() > 4096 {
            self.blocks.retain(|_, b| full(*b) < BURST);
        }
        let b = self.blocks.entry(from).or_insert((BURST, now));
        *b = (full(*b) - 1.0, now);
        Duration::from_secs_f64((-b.0 / BLOCKS).max(0.0))
    }
}

/// A place among those who knock, and then among those inside. It is free again when this is dropped.
struct Place {
    guests: Arc<Mutex<Guests>>,
    from: IpAddr,
    inside: bool,
    /// The place it is about, once it has asked for something in one.
    about: Option<[u8; 32]>,
}

impl Place {
    fn new(guests: &Arc<Mutex<Guests>>, from: IpAddr) -> Option<Place> {
        let from = network(from);
        let mut g = guests.lock().unwrap_or_else(|e| e.into_inner());
        if g.knocking >= KNOCKING || g.from.get(&from).is_some_and(|n| *n >= FROM_ONE) {
            return None;
        }
        g.knocking += 1;
        *g.from.entry(from).or_default() += 1;
        Some(Place { guests: guests.clone(), from, inside: false, about: None })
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

    fn wait(&self) -> Duration {
        self.guests.lock().unwrap_or_else(|e| e.into_inner()).wait(self.from, Instant::now())
    }

    /// Whether there aren't too many connections yet for the place that this request is about.
    fn asks(&mut self, body: &[u8]) -> bool {
        let Some((_, secret, _)) = from_within(body).filter(|_| self.about.is_none()) else { return true };
        let id = sha256(&secret);
        let mut g = self.guests.lock().unwrap_or_else(|e| e.into_inner());
        let n = g.places.entry(id).or_default();
        if *n >= FOR_ONE {
            return false;
        }
        *n += 1;
        self.about = Some(id);
        true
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
        if let Some(n) = self.about.and_then(|id| g.places.get_mut(&id)) {
            *n -= 1;
            g.places.retain(|_, n| *n > 0);
        }
        if self.inside {
            g.inside -= 1;
        } else {
            Place::leave_the_door(&mut g, &self.from);
        }
    }
}

/// Answers everybody who has the pass. Nobody else hears anything.
pub fn serve(listener: TcpListener, host: Arc<dyn Host>, door: Door) {
    serve_all(listener, host, None, door);
}

/// The same with calls.
pub fn serve_all(listener: TcpListener, host: Arc<dyn Host>, calls: Option<Arc<Calls>>, door: Door) {
    let (guests, door) = (Arc::new(Mutex::new(Guests::default())), Arc::new(door));
    for s in listener.incoming() {
        let Ok(s) = s else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        let Some(place) = s.peer_addr().ok().and_then(|a| Place::new(&guests, a.ip())) else { continue };
        let (host, calls, door) = (host.clone(), calls.clone(), door.clone());
        std::thread::spawn(move || {
            let _ = talk(s, &*host, calls.as_deref(), &door, place);
        });
    }
}

fn talk(
    mut s: TcpStream,
    host: &dyn Host,
    calls: Option<&Calls>,
    door: &Door,
    mut place: Place,
) -> std::io::Result<()> {
    s.set_nodelay(true)?;
    s.set_write_timeout(Some(QUIET))?;
    let mut hello = [0; HELLO];
    // All of it has to be there in time, and not only the next byte.
    let until = Instant::now() + PATIENCE;
    let mut have = 0;
    while have < HELLO {
        let left = until.checked_duration_since(Instant::now()).filter(|d| !d.is_zero());
        s.set_read_timeout(Some(left.ok_or(ErrorKind::TimedOut)?))?;
        match s.read(&mut hello[have..])? {
            0 => return Ok(()),
            n => have += n,
        }
    }
    let Some((back, mut ends)) = answer(door, &hello, &mut random) else {
        // It looks the same from outside as a host that waits for more.
        if let Some(left) = until.checked_duration_since(Instant::now()).filter(|d| !d.is_zero()) {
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
    let mut guest = Guest::default();
    while let Some(body) = first.take() {
        if let (Some(c), [STREAM]) = (calls, &body[..]) {
            s.write_all(&ends.write(&[0]))?;
            return c.stream(s, ends);
        }
        if body.first() == Some(&PUT_COMMON) {
            std::thread::sleep(place.wait());
        }
        let (how, body) = match calls.and_then(|c| c.reply(&mut guest, &body)) {
            Some(Ok(b)) => (0, b),
            Some(Err(e)) => (1, e.into()),
            None if !place.asks(&body) => (4, b"has too many connections with this key".to_vec()),
            None => {
                let (status, body) = reply(&body, host);
                let how = match status[..3].parse().unwrap_or(500) {
                    200 => 0,
                    409 => 1,
                    500 => 2,
                    400 => 3,
                    kind => Fail::of_kind(kind, String::new()).and_then(|f| Some(f.kind()?.0)).unwrap_or(2),
                };
                (how, body)
            }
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

/// The same while somebody else writes with the same keys. They only wait for each other while something is opened or sealed.
pub(crate) fn read_shared(s: &mut TcpStream, ends: &Mutex<Ends>, most: usize) -> std::io::Result<Option<Vec<u8>>> {
    let bad = || std::io::Error::other("a message was changed on the way");
    let keys = || ends.lock().unwrap_or_else(|e| e.into_inner());
    let mut head = [0; HEAD];
    if s.read(&mut head[..1])? == 0 {
        return Ok(None);
    }
    s.read_exact(&mut head[1..])?;
    let coming = keys().head(&head, most).ok_or_else(bad)?;
    let mut sealed = Vec::new();
    s.take(coming.sealed as u64).read_to_end(&mut sealed)?;
    let b = keys().body(&coming, &sealed);
    b.map(Some).ok_or_else(bad)
}

// ---- the program's end --------------------------------------------------------------------------------

pub type Client = Far<Line>;

pub fn at(way: Way) -> Client {
    Far(Line::new(way, QUIET))
}

/// Opens a connection to an address. A program that may not do that itself has somebody else do it.
pub type Dial = Arc<dyn Fn(&str) -> std::io::Result<TcpStream> + Send + Sync>;

pub fn dial(address: &str) -> std::io::Result<TcpStream> {
    let nowhere = || std::io::Error::other("there is no such address");
    let mut last = nowhere();
    for a in address.to_socket_addrs().map_err(|_| nowhere())? {
        match TcpStream::connect_timeout(&a, Duration::from_secs(10)) {
            Ok(s) => return Ok(s),
            Err(e) => last = e,
        }
    }
    Err(last)
}

pub struct Line {
    way: Way,
    dial: Dial,
    open: Mutex<Option<(TcpStream, Ends)>>,
    /// How long an answer can take.
    patience: Duration,
    /// The same connection once more, to end it while somebody waits for an answer.
    end: Mutex<Option<TcpStream>>,
}

/// The same for the place of a key. Large pieces have connections of their own, so nothing else waits for them.
pub fn places_at(way: Way) -> Far<Arc<dyn Carry>> {
    Lines::new(way, Arc::new(dial)).far()
}

const CONNECTIONS: usize = 4;
/// Between two tries to reach a server again.
const TRIES: Duration = Duration::from_secs(4);
/// They end if nobody has asked for anything for so long, and begin again with the next question.
const ASKED: Duration = Duration::from_secs(60);

/// All the connections to one server.
#[derive(Clone)]
pub struct Lines(Arc<Group>);

struct Group {
    which: [u8; 32],
    /// The first one is for everything that is small.
    all: Vec<Line>,
    next: AtomicUsize,
    down: Mutex<Option<Down>>,
    /// See `Lines::rest`.
    rests: AtomicBool,
}

/// The server can't be reached. Everybody who asks hears that at once, and in the meantime it is tried again and again. Otherwise each
/// question could take as long as it takes to notice that nobody is there, and a page can do nothing else while it waits.
struct Down {
    why: Fail,
    asked: Instant,
    /// Somebody is trying.
    tried: bool,
}

impl Group {
    fn down(&self) -> std::sync::MutexGuard<'_, Option<Down>> {
        self.down.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn rests(&self) -> bool {
        self.rests.load(Ordering::SeqCst)
    }

    fn until_it_answers(&self) {
        loop {
            std::thread::sleep(TRIES);
            if self.rests() {
                // Whoever wakes them has taken it away already, or does so.
                if let Some(d) = self.down().as_mut() {
                    d.tried = false;
                }
                return;
            }
            if let Some(d) = self.down().as_mut().filter(|d| d.asked.elapsed() > ASKED) {
                d.tried = false;
                return;
            }
            match self.all[0].carry(&Ask::Now.write()) {
                Err(why @ Fail::Away(_)) => {
                    if let Some(d) = self.down().as_mut() {
                        d.why = why;
                    }
                }
                // Whatever it says, it is there.
                _ => return *self.down() = None,
            }
        }
    }
}

impl Lines {
    pub fn new(way: Way, dial: Dial) -> Lines {
        let line = |_| Line { dial: dial.clone(), ..Line::new(way.clone(), QUIET) };
        Lines(Arc::new(Group {
            which: way.which(),
            all: (0..CONNECTIONS).map(line).collect(),
            next: AtomicUsize::new(0),
            down: Mutex::new(None),
            rests: AtomicBool::new(false),
        }))
    }

    pub fn far(&self) -> Far<Arc<dyn Carry>> {
        Far(Arc::new(self.clone()))
    }

    /// While it rests there is no connection and nobody tries to make one, which is for a phone that shows something else. Whoever asks
    /// hears that at once, and what was under way is cut off.
    pub fn rest(&self, on: bool) {
        self.0.rests.store(on, Ordering::SeqCst);
        match on {
            true => self.0.all.iter().for_each(Line::cut),
            false => *self.0.down() = None,
        }
    }
}

const RESTS: &str = "is only asked while Drive is open";

impl Carry for Lines {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        let group = &self.0;
        let request = match from_within(body) {
            // What a key shows to one server would open its place there. This one has proven that it has the key in its code, and gets
            // only what is meant for that one, whatever it says about itself.
            Some((at, ..)) if at != group.which => {
                return Err(Fail::Elsewhere("isn't the one that was meant".into()));
            }
            w => w.map_or(body, |w| w.2),
        };
        if group.rests() {
            return Err(Fail::Away(RESTS.into()));
        }
        let try_it = |d: &mut Down| {
            if !std::mem::replace(&mut d.tried, true) {
                let group = group.clone();
                std::thread::spawn(move || group.until_it_answers());
            }
        };
        if let Some(d) = group.down().as_mut() {
            d.asked = Instant::now();
            try_it(d);
            return Err(d.why.clone());
        }
        let line = match is_piece(request) {
            false => &group.all[0],
            true => {
                let large = &group.all[1..];
                let idle = large.iter().find(|l| l.open.try_lock().is_ok());
                idle.unwrap_or_else(|| &large[group.next.fetch_add(1, Ordering::Relaxed) % large.len()])
            }
        };
        let r = line.carry(body);
        if group.rests() {
            line.cut(); // it may have been made just now
            return r.map_err(|_| Fail::Away(RESTS.into()));
        }
        if let Err(why @ Fail::Away(_)) = &r {
            let mut down = group.down();
            let d = down.get_or_insert(Down { why: why.clone(), asked: Instant::now(), tried: false });
            try_it(d);
        }
        r
    }

    fn which(&self) -> [u8; 32] {
        self.0.which
    }
}

/// What a connection that doesn't come about is in words.
pub fn trouble(e: std::io::Error) -> Fail {
    Fail::Away(match e.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => "doesn't answer".into(),
        ErrorKind::ConnectionRefused => "isn't running at that address".into(),
        _ => e.to_string(),
    })
}

impl Line {
    pub fn new(way: Way, patience: Duration) -> Line {
        Line { way, dial: Arc::new(dial), open: Mutex::new(None), patience, end: Mutex::new(None) }
    }

    /// Ends the connection, since the network under it is gone. The next question makes a new one.
    pub fn cut(&self) {
        if let Some(s) = self.end.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = s.shutdown(std::net::Shutdown::Both);
        }
    }

    pub fn way(&self) -> &Way {
        &self.way
    }

    fn connect(&self) -> std::io::Result<(TcpStream, Ends)> {
        self.greet((self.dial)(&self.way.address)?)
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
        s.set_read_timeout(Some(self.patience))?;
        *self.end.lock().unwrap_or_else(|e| e.into_inner()) = s.try_clone().ok();
        Ok((s, ends))
    }

    /// A new connection that only carries the packets of a call, for networks that let no UDP through. What is put into the queue is sent.
    pub fn packets(&self) -> Result<(Packets, std::sync::mpsc::SyncSender<Vec<u8>>)> {
        let mut c = self.connect().map_err(trouble)?;
        match Self::once(&mut c, &[STREAM]).map_err(trouble)?[..] {
            [0] => {}
            _ => return Err(Fail::Host("can't carry calls this way".into())),
        }
        let (send, all) = std::sync::mpsc::sync_channel(32);
        Ok((Packets::new(c.0, c.1, all).map_err(trouble)?, send))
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
            Some((how, rest)) => Err(refused((*how).into(), rest)),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phone_never_waits_and_who_fills_the_lane_does() {
        let (mut g, start) = (Guests::default(), Instant::now());
        let at = |ms: u64| start + Duration::from_millis(ms);
        let (home, other): (IpAddr, IpAddr) = ("10.0.0.1".parse().unwrap(), "10.0.0.2".parse().unwrap());
        // Ten phones behind one address, each with a block a second, for an hour.
        for i in 0..36_000 {
            assert_eq!(g.wait(home, at(i * 100)), Duration::ZERO);
        }
        // Somebody who sends as fast as they can over many connections.
        let end = at(3_600_000);
        let last = (0..10_000).map(|_| g.wait(home, end)).last().unwrap();
        assert!((480..500).contains(&last.as_secs()), "{last:?}");
        assert_eq!(g.wait(other, end), Duration::ZERO);
        // The addresses of one network with IPv6 count as one.
        let six = |n: u128| IpAddr::V6(((0x2001_0db8 << 96) + n).into());
        assert!((0..300).map(|n| g.wait(network(six(n)), end)).last().unwrap() > Duration::ZERO);
        // What is full again needn't be remembered.
        for n in 0..5000 {
            g.wait(IpAddr::V6((n << 64).into()), at(9_000_000));
        }
        assert!(g.blocks.len() <= 5000);
    }
}
