//! What a host does for calls. It lets a phone ring by handing a sealed block to everybody who waits for one, since it doesn't know whom it
//! is for. And it passes the packets of a call between the two phones. It keeps nothing on the disk.
//!
//! The words for this go over the same protected connection as all others.

use crate::guard::Line;
use crate::Carry;
use std::collections::{HashMap, VecDeque};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use suite_calls::relay::{Relay, Room, Ticket};
use suite_calls::wire::MOST;
use suite_core::crypto::BLOCK;
use suite_core::tunnel::Ends;
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

/// Bits per second that are passed on in all. A side sends up to 4 Mbit/s over the server, so seven calls with the best picture on both sides
/// fit, or about 200 with the voice alone. If there are more, packets of all of them are dropped, and each sends less until it fits.
const RATE: f64 = 60e6;
/// How long a block is kept for a phone whose connection was just gone, and how many there are at most. That is what can ring in this time.
const KEPT: Duration = Duration::from_secs(45);
const MOST_KEPT: usize = 2 * MINUTE;
/// So many go into one answer. The one who waits asks for the rest right away.
const TOLD: usize = 16;
/// Between two rings over one connection, and how many there are in a minute in all. Whoever has just asked for a room is calling, and calls are
/// counted by themselves, so that messages never keep one from ringing.
pub const EACH: Duration = Duration::from_secs(3);
const MINUTE: usize = 60;
const JUST: Duration = Duration::from_secs(10);
/// The longest that somebody can wait with one question. The answer keeps the connection known to the networks in between, and it comes at a
/// time that the host chooses, so a phone can sleep until then.
pub const PATIENCE: u64 = 1200;
/// More seconds than this take two bytes, and a host from before that doesn't know them.
pub const SHORT: u16 = 240;
/// How often the host looks whether somebody who waits is still connected.
const LOOK: Duration = Duration::from_secs(30);

/// The time between two rings for nobody, on average. Each wakes the phones that sleep.
const IDLE: Duration = Duration::from_secs(1200);
/// A phone can ask to be rung after some seconds, to try it. This is the longest, and how many of them there can be at once.
const LATER: u8 = 120;
const MOST_LATER: usize = 8;

const RING: u8 = 8;
const WAIT: u8 = 9;
const MEET: u8 = 10;
pub(crate) const STREAM: u8 = 11;
/// Connections that carry the packets of a call because UDP is blocked, and how many packets wait for one of them.
const STREAMS: usize = 64;
const WAITING: usize = 32;

/// Whether a connection with this request belongs to the calls from then on. None if it can stay what it is.
pub(crate) fn is_for_calls(body: &[u8]) -> Option<bool> {
    match *body.first()? {
        WAIT | STREAM => Some(true),
        RING | MEET => None,
        _ => Some(false),
    }
}

#[derive(Default)]
struct Bells {
    last: u64,
    kept: VecDeque<(u64, Instant, Vec<u8>)>,
    /// The rings of the last minute, for messages and for calls.
    minute: [VecDeque<Instant>; 2],
}

pub struct Calls {
    relay: Mutex<Relay>,
    bells: Mutex<Bells>,
    rang: Condvar,
    port: u16,
    start: Instant,
    socket: UdpSocket,
    streams: Mutex<Streams>,
    later: AtomicUsize,
}

/// Connections with packets by the address that the relay knows them under, and the number of the last one.
type Streams = (u16, HashMap<SocketAddr, SyncSender<Vec<u8>>>);

/// What is known about one connection.
#[derive(Default)]
pub struct Guest {
    rang: Option<Instant>,
    /// When they asked for a room and haven't rung since.
    met: Option<Instant>,
    line: Option<TcpStream>,
}

impl Guest {
    pub fn on(line: &TcpStream) -> Guest {
        Guest { rang: None, met: None, line: line.try_clone().ok() }
    }

    /// They have hung up while we were waiting, or ask for something else. Only for the thread that reads from this connection.
    fn is_gone(&self) -> bool {
        let Some(s) = &self.line else { return false };
        let _ = s.set_nonblocking(true);
        let there = s.peek(&mut [0]);
        let _ = s.set_nonblocking(false);
        !matches!(there, Err(e) if e.kind() == std::io::ErrorKind::WouldBlock)
    }
}

fn random(b: &mut [u8]) {
    use std::io::Read;
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(b)).expect("no randomness from the system");
}

/// Asks Wi-Fi to send the packets of this socket before downloads and the like. A phone, a computer and most access points do so for
/// packets that are marked as a video call (AF41 in RFC 4594 and RFC 8325). Networks further away mostly ignore it.
/// It is only a wish, so nothing happens if it can't be set.
pub fn before_downloads(socket: &UdpSocket) {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        use std::ffi::{c_int, c_void};
        use std::os::fd::AsRawFd;
        extern "C" {
            fn setsockopt(socket: c_int, level: c_int, name: c_int, value: *const c_void, len: u32) -> c_int;
        }
        let mark: c_int = 34 << 2;
        // IP_TOS, which also counts for IPv4 on a socket for both, and IPV6_TCLASS.
        for (level, name) in [(0, 1), (41, 67)] {
            // SAFETY: the system only reads the number, which is as long as we say.
            unsafe {
                setsockopt(socket.as_raw_fd(), level, name, (&raw const mark).cast(), size_of::<c_int>() as u32);
            }
        }
    }
    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    let _ = socket;
}

impl Calls {
    /// Passes packets on from now on, over this socket.
    pub fn open(socket: UdpSocket) -> Result<Arc<Calls>> {
        before_downloads(&socket);
        let calls = Arc::new(Calls {
            relay: Mutex::new(Relay::new(RATE)),
            bells: Mutex::default(),
            rang: Condvar::new(),
            port: socket.local_addr()?.port(),
            start: Instant::now(),
            socket: socket.try_clone()?,
            streams: Mutex::default(),
            later: AtomicUsize::new(0),
        });
        let c = calls.clone();
        std::thread::spawn(move || {
            let mut b = [0; MOST + 1];
            loop {
                let Ok((n, from)) = socket.recv_from(&mut b) else { continue };
                c.pass(from, &b[..n]);
            }
        });
        // Everybody on the host gets each ring and could learn from it that somebody is being called. So some of them are for nobody.
        let c = Arc::downgrade(&calls);
        std::thread::spawn(move || loop {
            let mut b = [0; 8];
            random(&mut b);
            let part = (u64::from_be_bytes(b) >> 11) as f64 / (1u64 << 53) as f64;
            std::thread::sleep(IDLE.mul_f64((-(1.0 - part).ln()).min(5.0)));
            let Some(c) = c.upgrade() else { return };
            let mut block = vec![0; BLOCK];
            random(&mut block);
            let _ = c.ring(&mut Guest::default(), &block);
        });
        Ok(calls)
    }

    fn now(&self) -> u64 {
        self.start.elapsed().as_micros() as u64
    }

    /// A packet goes to the other one in its room, whichever way that one is connected.
    fn pass(&self, from: SocketAddr, b: &[u8]) {
        let mut relay = self.relay.lock().unwrap_or_else(|e| e.into_inner());
        let Some((to, b)) = relay.came(self.now(), from, b) else { return };
        // What doesn't fit into the network now is gone. A packet that comes later is of no use to a call.
        match self.streams.lock().unwrap_or_else(|e| e.into_inner()).1.get(&to) {
            Some(s) => drop(s.try_send(b.into_owned())),
            None => drop(self.socket.send_to(&b, to)),
        }
    }

    /// Carries packets over a protected connection until it ends. In the relay it has an address that leads nowhere.
    pub(crate) fn stream(&self, s: TcpStream, ends: Ends) -> std::io::Result<()> {
        let (send, all) = sync_channel(WAITING);
        let at = {
            let mut m = self.streams.lock().unwrap_or_else(|e| e.into_inner());
            if m.1.len() >= STREAMS {
                return Ok(());
            }
            m.0 = m.0.checked_add(1).unwrap_or(1);
            while m.1.contains_key(&nowhere(m.0)) {
                m.0 = m.0.checked_add(1).unwrap_or(1);
            }
            let at = nowhere(m.0);
            m.1.insert(at, send);
            at
        };
        let _: std::io::Result<()> = Packets::new(s, ends, all).and_then(|p| loop {
            for b in p.read()? {
                self.pass(at, &b);
            }
        });
        // The one that writes ends with this.
        self.streams.lock().unwrap_or_else(|e| e.into_inner()).1.remove(&at);
        Ok(())
    }

    /// The answer to one of the questions for calls, or None if it is another one.
    pub fn reply(
        self: &Arc<Calls>,
        guest: &mut Guest,
        body: &[u8],
    ) -> Option<std::result::Result<Vec<u8>, &'static str>> {
        let bad = Some(Err("That makes no sense."));
        let mut r = Reader(body);
        match r.byte()? {
            RING if r.0.len() == BLOCK => Some(self.ring(guest, r.0).map(|_| vec![])),
            RING if r.0.len() == BLOCK + 1 => Some(self.ring_later(guest, &r.0[..BLOCK], r.0[BLOCK]).map(|_| vec![])),
            WAIT => {
                let Some(since) = r.array() else { return bad };
                let seconds = match *r.0 {
                    [a] => a.into(),
                    [a, b] => u16::from_be_bytes([a, b]).into(),
                    _ => return bad,
                };
                Some(Ok(self.wait(guest, u64::from_be_bytes(since), seconds)))
            }
            MEET => {
                let (Some(room), Some(side @ 0..=1), true) = (r.array::<16>(), r.byte(), r.is_empty()) else {
                    return bad;
                };
                guest.met = Some(Instant::now());
                let mut relay = self.relay.lock().unwrap_or_else(|e| e.into_inner());
                let t = relay.ticket(self.now(), room, side == 1, self.port, &mut random);
                Some(t.map(|t| t.write()).ok_or("There are too many calls."))
            }
            RING => bad,
            _ => None,
        }
    }

    fn ring(&self, guest: &mut Guest, block: &[u8]) -> std::result::Result<(), &'static str> {
        let now = Instant::now();
        let mut b = self.bells.lock().unwrap_or_else(|e| e.into_inner());
        let calls = usize::from(guest.met.is_some_and(|t| now.duration_since(t) < JUST));
        let minute = &mut b.minute[calls];
        minute.retain(|t| now.duration_since(*t) < Duration::from_secs(60));
        if guest.rang.is_some_and(|t| now.duration_since(t) < EACH) || minute.len() >= MINUTE {
            return Err("There were too many calls just now.");
        }
        (guest.rang, guest.met) = (Some(now), None);
        minute.push_back(now);
        b.last += 1;
        let last = b.last;
        b.kept.push_back((last, now, block.to_vec()));
        if b.kept.len() > MOST_KEPT {
            b.kept.pop_front();
        }
        self.rang.notify_all();
        Ok(())
    }

    /// The same after some seconds. It goes on although the one who asked is gone by then.
    fn ring_later(
        self: &Arc<Calls>,
        guest: &mut Guest,
        block: &[u8],
        after: u8,
    ) -> std::result::Result<(), &'static str> {
        let much = "There were too many calls just now.";
        let now = Instant::now();
        if guest.rang.is_some_and(|t| now.duration_since(t) < EACH) {
            return Err(much);
        }
        if self.later.fetch_add(1, Ordering::Relaxed) >= MOST_LATER {
            self.later.fetch_sub(1, Ordering::Relaxed);
            return Err(much);
        }
        guest.rang = Some(now);
        let (c, block) = (self.clone(), block.to_vec());
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(after.min(LATER).into()));
            let _ = c.ring(&mut Guest::default(), &block);
            c.later.fetch_sub(1, Ordering::Relaxed);
        });
        Ok(())
    }

    /// The number of the last ring, and all blocks after the given one that aren't old. Waits for one if there is none.
    fn wait(&self, guest: &Guest, since: u64, seconds: u64) -> Vec<u8> {
        let until = Instant::now() + Duration::from_secs(seconds.min(PATIENCE));
        let mut b = self.bells.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            b.kept.retain(|k| k.1.elapsed() < KEPT);
            // A host that was started again counts from the beginning.
            let since = if since > b.last { 0 } else { since };
            let left = until.checked_duration_since(Instant::now()).filter(|d| !d.is_zero());
            let new: Vec<_> = b.kept.iter().filter(|k| k.0 > since).take(TOLD).collect();
            let Some(left) = left.filter(|_| new.is_empty()) else {
                let mut w = Writer(new.last().map_or(b.last, |k| k.0).to_be_bytes().to_vec());
                new.iter().for_each(|k| w.raw(&k.2));
                return w.0;
            };
            let (g, late) = self.rang.wait_timeout(b, left.min(LOOK)).unwrap_or_else(|e| e.into_inner());
            b = g;
            // A phone that has moved to another network leaves its old connection behind, and its place is needed.
            if late.timed_out() && left > LOOK && guest.is_gone() {
                return vec![];
            }
        }
    }
}

/// From the block of addresses that every network throws away (RFC 6666).
fn nowhere(n: u16) -> SocketAddr {
    SocketAddr::from(([0x100, 0, 0, 0, 0, 0, 0, n], 1))
}

/// Packets of a call on a protected connection, several in one message. What is sent comes out of a queue, in a thread of its own.
pub struct Packets {
    s: Mutex<TcpStream>,
    ends: Arc<Mutex<Ends>>,
}

impl Packets {
    pub(crate) fn new(s: TcpStream, ends: Ends, all: std::sync::mpsc::Receiver<Vec<u8>>) -> std::io::Result<Packets> {
        let mut out = s.try_clone()?;
        let ends = Arc::new(Mutex::new(ends));
        let e = ends.clone();
        std::thread::spawn(move || {
            while let Ok(first) = all.recv() {
                let mut w = Writer::default();
                std::iter::once(first).chain(all.try_iter().take(WAITING)).for_each(|b| w.bytes(&b));
                let b = e.lock().unwrap_or_else(|e| e.into_inner()).write(&w.0);
                if std::io::Write::write_all(&mut out, &b).is_err() {
                    break;
                }
            }
            let _ = out.shutdown(std::net::Shutdown::Both);
        });
        Ok(Packets { s: Mutex::new(s), ends })
    }

    /// The next ones, or an error when the connection is over.
    pub fn read(&self) -> std::io::Result<Vec<Vec<u8>>> {
        let mut s = self.s.lock().unwrap_or_else(|e| e.into_inner());
        let b = crate::guard::read_shared(&mut s, &self.ends, 64 * 1024)?.ok_or(std::io::ErrorKind::UnexpectedEof)?;
        let (mut r, mut out) = (Reader(&b), vec![]);
        while let Some(b) = r.bytes() {
            out.push(b.to_vec());
        }
        Ok(out)
    }
}

fn sense<T>(t: Option<T>) -> Result<T> {
    t.ok_or_else(|| Fail::Host("gave an answer that makes no sense".into()))
}

/// Hands a sealed block to everybody who waits.
pub fn ring(host: &impl Carry, block: &[u8]) -> Result<()> {
    host.carry(&[&[RING], block].concat()).map(|_| ())
}

/// The same after some seconds, for a phone that wants to know whether it would ring.
pub fn ring_later(host: &impl Carry, block: &[u8], after: u8) -> Result<()> {
    host.carry(&[&[RING], block, &[after]].concat()).map(|_| ())
}

/// The number of the last ring, and what rang.
pub type Heard = (u64, Vec<Vec<u8>>);

/// Waits for blocks after a number, and gives the number for the next time. It takes up to that many seconds, so it needs a connection of its
/// own. If the answer is overdue by `past` seconds, the connection counts as dead. `asked` is done as soon as the host has the question.
pub fn wait(line: &Line, since: u64, seconds: u16, past: u64, asked: impl FnOnce()) -> Result<Heard> {
    let patience = Duration::from_secs(u64::from(seconds) + past);
    heard(&line.ask(&question(since, seconds), patience, asked)?)
}

fn question(since: u64, seconds: u16) -> Vec<u8> {
    let long = seconds.to_be_bytes();
    let seconds = if seconds > SHORT { &long[..] } else { &long[1..] };
    [&[WAIT][..], &since.to_be_bytes(), seconds].concat()
}

fn heard(b: &[u8]) -> Result<Heard> {
    let (last, blocks) = sense(b.split_first_chunk::<8>())?;
    if blocks.len() % BLOCK != 0 || blocks.len() > TOLD * BLOCK {
        return sense(None);
    }
    Ok((u64::from_be_bytes(*last), blocks.chunks(BLOCK).map(<[u8]>::to_vec).collect()))
}

pub fn meet(host: &impl Carry, room: &Room, called: bool) -> Result<Ticket> {
    sense(Ticket::read(&host.carry(&[&[MEET][..], room, &[called.into()]].concat())?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use suite_calls::keys::AROUND;
    use suite_calls::relay::{seen, show, Mood};

    fn calls() -> Arc<Calls> {
        Calls::open(UdpSocket::bind("127.0.0.1:0").unwrap()).unwrap()
    }

    struct Near(Arc<Calls>, Mutex<Guest>);

    impl Carry for Near {
        fn carry(&self, b: &[u8]) -> Result<Vec<u8>> {
            self.0.reply(&mut self.1.lock().unwrap(), b).unwrap().map_err(|e| Fail::Host(e.into()))
        }
    }

    /// Asks without a connection.
    fn wait(n: &Near, since: u64, seconds: u16) -> Result<Heard> {
        heard(&n.carry(&question(since, seconds))?)
    }

    fn near(c: &Arc<Calls>) -> Near {
        Near(c.clone(), Mutex::default())
    }

    #[test]
    fn a_ring_reaches_everybody_at_once() {
        let c = calls();
        let waiting: Vec<_> = (0..5)
            .map(|_| {
                let n = near(&c);
                std::thread::spawn(move || (wait(&n, 0, 20).unwrap(), Instant::now()))
            })
            .collect();
        std::thread::sleep(Duration::from_millis(100));
        let (start, n) = (Instant::now(), near(&c));
        ring(&n, &[7; BLOCK]).unwrap();
        for w in waiting {
            let ((last, blocks), at) = w.join().unwrap();
            assert_eq!((last, blocks), (1, vec![vec![7; BLOCK]]));
            assert!(at.duration_since(start) < Duration::from_secs(1));
        }
        // Not twice, and not too often.
        assert_eq!(wait(&n, 1, 0).unwrap(), (1, vec![]));
        assert!(ring(&n, &[7; BLOCK]).is_err());
        assert!(ring(&near(&c), &[8; 5]).is_err());
        // After a new start of the host.
        assert_eq!(wait(&n, 99, 0).unwrap().1.len(), 1);
        for _ in 0..100 {
            let _ = ring(&near(&c), &[1; BLOCK]);
        }
        let (last, blocks) = wait(&n, 0, 0).unwrap();
        assert_eq!((last, blocks.len()), (TOLD as u64, TOLD));
        let all = (0..).scan(0, |since, _| {
            let (last, blocks) = wait(&n, *since, 0).unwrap();
            *since = last;
            (!blocks.is_empty()).then_some(blocks.len())
        });
        assert_eq!(all.sum::<usize>(), MINUTE);
        // Somebody who calls still gets through, once for each room.
        let caller = near(&c);
        assert!(ring(&caller, &[2; BLOCK]).is_err());
        meet(&caller, &[5; 16], false).unwrap();
        ring(&caller, &[2; BLOCK]).unwrap();
        assert_eq!(wait(&n, MINUTE as u64, 0).unwrap(), (MINUTE as u64 + 1, vec![vec![2; BLOCK]]));
        assert!(ring(&caller, &[2; BLOCK]).is_err());
    }

    #[test]
    fn a_ring_for_later() {
        let (c, start) = (calls(), Instant::now());
        ring_later(&near(&c), &[9; BLOCK], 1).unwrap();
        assert_eq!(wait(&near(&c), 0, 0).unwrap().1.len(), 0);
        // Also with a time that takes two bytes.
        assert_eq!(wait(&near(&c), 0, 1000).unwrap().1, vec![vec![9; BLOCK]]);
        assert!(start.elapsed() > Duration::from_millis(900));
        for _ in 0..20 {
            let _ = ring_later(&near(&c), &[9; BLOCK], 200);
        }
        assert_eq!(c.later.load(Ordering::Relaxed), MOST_LATER);
        assert!(ring_later(&near(&c), &[9; BLOCK], 1).is_err());
    }

    #[test]
    fn packets_go_through() {
        let c = calls();
        let (room, port) = ([5; 16], c.port);
        let both = [false, true].map(|side| {
            let t = meet(&near(&c), &room, side).unwrap();
            assert_eq!(t.port, port);
            let s = UdpSocket::bind("127.0.0.1:0").unwrap();
            s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            s.connect(("127.0.0.1", port)).unwrap();
            s.send(&show(&t, 1, Mood::Here)).unwrap();
            let mut b = [0; 2000];
            let n = s.recv(&mut b).unwrap();
            assert_eq!(seen(&t, &b[..n]).unwrap().0, s.local_addr().unwrap());
            s
        });
        let mut b = [0; 2000];
        for (from, to) in [(0, 1), (1, 0)] {
            both[from].send(&[from as u8; AROUND + 100]).unwrap();
            assert_eq!(both[to].recv(&mut b).unwrap(), AROUND + 100);
        }
    }

    #[test]
    fn rubbish_is_refused() {
        let c = calls();
        for b in [&[RING][..], &[WAIT], &[WAIT, 1, 2], &[WAIT; 12], &[MEET], &[MEET; 18], &[MEET; 40]] {
            assert!(c.reply(&mut Guest::default(), b).unwrap().is_err(), "{b:?}");
        }
        assert!(c.reply(&mut Guest::default(), &[1, 2, 3]).is_none());
        assert!(c.reply(&mut Guest::default(), &[]).is_none());
    }
}
