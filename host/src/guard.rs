//! The host at the end of a protected connection (`suite_core::tunnel`), for other devices than the computer it runs on.
//!
//! A request goes over it as it is, without HTTP, and the answer is a byte that says how it went and what `server::reply` gives.
//! There are no pages here.

use crate::calls::{Calls, Guest, Packets, STREAM};
use crate::server::reply;
use crate::{refusal, Carry, Far, LARGEST, PUT_COMMON};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use suite_core::host::Host;
use suite_core::tunnel::{answer, knock, Door, Ends, Way, HEAD, HELLO};
use suite_core::{Fail, Result};

/// More than any answer can be, so a host can't fill the memory of a program.
const LONGEST: usize = 8 << 20;
/// Connections of those who have the pass, and of those who haven't shown it yet, in all and from one address.
const AT_ONCE: usize = 512;
const KNOCKING: usize = 64;
const FROM_ONE: usize = 8;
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

#[derive(Default)]
struct Guests {
    inside: usize,
    knocking: usize,
    from: HashMap<IpAddr, usize>,
    /// What each address may still send at once, and when that was worked out.
    blocks: HashMap<IpAddr, (f64, Instant)>,
}

impl Guests {
    /// How long a block for the common lane from there has to wait.
    fn wait(&mut self, from: IpAddr, now: Instant) -> Duration {
        // Somebody with IPv6 has a whole network of addresses.
        let from = match from {
            IpAddr::V6(a) if a.to_ipv4_mapped().is_none() => IpAddr::V6((u128::from(a) >> 64 << 64).into()),
            a => a,
        };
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

    fn wait(&self) -> Duration {
        self.guests.lock().unwrap_or_else(|e| e.into_inner()).wait(self.from, Instant::now())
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
            let _ = talk(s, &*host, calls.as_ref(), &door, place);
        });
    }
}

fn talk(
    mut s: TcpStream,
    host: &dyn Host,
    calls: Option<&Arc<Calls>>,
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
    let mut guest = Guest::on(&s);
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
            None => {
                let (status, body) = reply(&body, host);
                let how = match &status[..3] {
                    "200" => 0,
                    "409" => 1,
                    "500" => 2,
                    _ => 3,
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
    let sealed = read_slowly(s, coming.sealed)?;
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

/// How many bytes a second large messages of this program may take, or 0 for as many as there is room for.
static PACE: AtomicU64 = AtomicU64::new(0);
/// Everything a conversation needs is smaller than this and isn't slowed down.
const SMALL: usize = 16 << 10;
const STEP: usize = 8 << 10;

/// Slows down files while something else needs the network more, like a call. `None` ends it.
pub fn pace(bytes: Option<u64>) {
    PACE.store(bytes.unwrap_or(0), Ordering::Relaxed);
}

pub fn is_paced() -> bool {
    PACE.load(Ordering::Relaxed) > 0
}

/// Waits as long as so many bytes should take.
fn rest(bytes: usize) {
    let pace = PACE.load(Ordering::Relaxed);
    if pace > 0 {
        std::thread::sleep(Duration::from_secs_f64(bytes as f64 / pace as f64).min(Duration::from_secs(2)));
    }
}

fn write_slowly(s: &mut TcpStream, b: &[u8]) -> std::io::Result<()> {
    if b.len() <= SMALL {
        return s.write_all(b);
    }
    for part in b.chunks(STEP) {
        s.write_all(part)?;
        rest(part.len());
    }
    Ok(())
}

/// If this reads slowly, the other side can only send slowly.
fn read_slowly(s: &mut TcpStream, sealed: usize) -> std::io::Result<Vec<u8>> {
    let mut all = Vec::new();
    while all.len() < sealed {
        let some = if sealed <= SMALL { sealed } else { STEP.min(sealed - all.len()) };
        let got = s.take(some as u64).read_to_end(&mut all)?;
        if got < some {
            break;
        }
        if sealed > SMALL {
            rest(got);
        }
    }
    Ok(all)
}

// ---- the program's end --------------------------------------------------------------------------------

pub type Client = Far<Line>;

pub fn at(way: Way) -> Client {
    Far(Line::new(way, QUIET))
}

pub struct Line {
    way: Way,
    /// The connection, and when it was last used.
    open: Mutex<Option<(TcpStream, Ends, SystemTime)>>,
    /// How long an answer can take.
    patience: Duration,
    /// The same connection once more, to end it while somebody waits for an answer.
    end: Mutex<Option<TcpStream>>,
    fresh: Duration,
}

/// A connection that was quiet for longer than this isn't used again. A network in between may have forgotten it without a word, and then the
/// question would wait in vain.
const FRESH: Duration = Duration::from_secs(45);

fn trouble(e: std::io::Error) -> Fail {
    Fail::Host(match e.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => "doesn't answer".into(),
        ErrorKind::ConnectionRefused => "isn't running at that address".into(),
        _ => e.to_string(),
    })
}

impl Line {
    pub fn new(way: Way, patience: Duration) -> Line {
        Line::quick(way, patience, FRESH)
    }

    /// The same with another time for being quiet, to try it.
    pub fn quick(way: Way, patience: Duration, fresh: Duration) -> Line {
        Line { way, open: Mutex::new(None), patience, end: Mutex::new(None), fresh }
    }

    /// The connection there is, unless it is too old. This goes by the time of day, since the other clock stands still while a phone sleeps. If
    /// somebody has changed the time, there is only one connection more.
    fn fresh(&self, open: &mut Option<(TcpStream, Ends, SystemTime)>) -> Option<(TcpStream, Ends)> {
        let (s, ends, then) = open.take()?;
        then.elapsed().is_ok_and(|t| t < self.fresh).then_some((s, ends))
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

    /// A question whose answer can take long. If the connection breaks, it isn't asked again, so whoever asks learns of it. `asked` is done as
    /// soon as the question has gone out.
    pub fn ask(&self, body: &[u8], patience: Duration, asked: impl FnOnce()) -> Result<Vec<u8>> {
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        let mut c = match self.fresh(&mut open) {
            Some(c) => c,
            None => self.connect().map_err(trouble)?,
        };
        c.0.set_read_timeout(Some(patience)).map_err(trouble)?;
        c.0.write_all(&c.1.write(body)).map_err(trouble)?;
        asked();
        let a = read(&mut c.0, &mut c.1, LONGEST).and_then(|a| a.ok_or_else(|| ErrorKind::UnexpectedEof.into()));
        let a = a.map_err(trouble)?;
        *open = Some((c.0, c.1, SystemTime::now()));
        judge(a)
    }

    fn once((s, ends): &mut (TcpStream, Ends), body: &[u8]) -> std::io::Result<Vec<u8>> {
        write_slowly(s, &ends.write(body))?;
        read(s, ends, LONGEST)?.ok_or_else(|| ErrorKind::UnexpectedEof.into())
    }
}

fn judge(a: Vec<u8>) -> Result<Vec<u8>> {
    match a.split_first() {
        Some((0, rest)) => Ok(rest.to_vec()),
        Some((_, rest)) => Err(refusal(rest)),
        None => Err(Fail::Host("gave an answer that makes no sense".into())),
    }
}

impl Carry for Line {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        // The host may have closed a connection that was quiet for long. Everything can be asked twice.
        if let Some(mut c) = self.fresh(&mut open) {
            if let Ok(a) = Self::once(&mut c, body) {
                *open = Some((c.0, c.1, SystemTime::now()));
                return judge(a);
            }
        }
        let mut c = self.connect().map_err(trouble)?;
        let a = Self::once(&mut c, body).map_err(trouble)?;
        *open = Some((c.0, c.1, SystemTime::now()));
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
        assert!((0..300).map(|n| g.wait(six(n), end)).last().unwrap() > Duration::ZERO);
        // What is full again needn't be remembered.
        for n in 0..5000 {
            g.wait(IpAddr::V6((n << 64).into()), at(9_000_000));
        }
        assert!(g.blocks.len() <= 5000);
    }
}
