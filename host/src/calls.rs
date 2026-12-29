//! What a host does for calls. It lets a phone ring by handing a sealed block to everybody who waits for one, since it doesn't know whom it
//! is for. And it passes the packets of a call between the two phones. It keeps nothing on the disk.
//!
//! The words for this go over the same protected connection as all others.

use crate::Carry;
use std::collections::{HashMap, VecDeque};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use suite_calls::relay::{Relay, Room, Ticket};
use suite_calls::wire::MOST;
use suite_core::crypto::BLOCK;
use suite_core::tunnel::Ends;
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

/// Bits per second that are passed on in all.
const RATE: f64 = 200e6;
/// How long a block is kept for a phone whose connection was just gone, and how many there are at most.
const KEPT: Duration = Duration::from_secs(45);
const MOST_KEPT: usize = 16;
/// Between two rings over one connection, and how many there are in a minute in all.
const EACH: Duration = Duration::from_secs(3);
const MINUTE: usize = 60;
/// The longest that somebody can wait with one question.
pub const PATIENCE: u64 = 240;

/// The time between two rings for nobody, on average.
const IDLE: Duration = Duration::from_secs(600);

const RING: u8 = 8;
const WAIT: u8 = 9;
const MEET: u8 = 10;
pub(crate) const STREAM: u8 = 11;
/// Connections that carry the packets of a call because UDP is blocked, and how many packets wait for one of them.
const STREAMS: usize = 64;
const WAITING: usize = 32;

#[derive(Default)]
struct Bells {
    last: u64,
    kept: VecDeque<(u64, Instant, Vec<u8>)>,
    minute: VecDeque<Instant>,
}

pub struct Calls {
    relay: Mutex<Relay>,
    bells: Mutex<Bells>,
    rang: Condvar,
    port: u16,
    start: Instant,
    socket: UdpSocket,
    streams: Mutex<Streams>,
}

/// Connections with packets by the address that the relay knows them under, and the number of the last one.
type Streams = (u16, HashMap<SocketAddr, SyncSender<Vec<u8>>>);

/// What is known about one connection.
#[derive(Default)]
pub struct Guest {
    rang: Option<Instant>,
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
    pub fn reply(&self, guest: &mut Guest, body: &[u8]) -> Option<std::result::Result<Vec<u8>, &'static str>> {
        let bad = Some(Err("That makes no sense."));
        let mut r = Reader(body);
        match r.byte()? {
            RING if r.0.len() == BLOCK => Some(self.ring(guest, r.0).map(|_| vec![])),
            WAIT => {
                let (Some(since), Some(seconds), true) = (r.array(), r.byte(), r.is_empty()) else { return bad };
                Some(Ok(self.wait(u64::from_be_bytes(since), u64::from(seconds).min(PATIENCE))))
            }
            MEET => {
                let (Some(room), Some(side @ 0..=1), true) = (r.array::<16>(), r.byte(), r.is_empty()) else {
                    return bad;
                };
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
        b.minute.retain(|t| now.duration_since(*t) < Duration::from_secs(60));
        if guest.rang.is_some_and(|t| now.duration_since(t) < EACH) || b.minute.len() >= MINUTE {
            return Err("There were too many calls just now.");
        }
        guest.rang = Some(now);
        b.minute.push_back(now);
        b.last += 1;
        let last = b.last;
        b.kept.push_back((last, now, block.to_vec()));
        if b.kept.len() > MOST_KEPT {
            b.kept.pop_front();
        }
        self.rang.notify_all();
        Ok(())
    }

    /// The number of the last ring, and all blocks after the given one that aren't old. Waits for one if there is none.
    fn wait(&self, since: u64, seconds: u64) -> Vec<u8> {
        let until = Instant::now() + Duration::from_secs(seconds);
        let mut b = self.bells.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            b.kept.retain(|k| k.1.elapsed() < KEPT);
            // A host that was started again counts from the beginning.
            let since = if since > b.last { 0 } else { since };
            let left = until.checked_duration_since(Instant::now()).filter(|d| !d.is_zero());
            let new: Vec<&[u8]> = b.kept.iter().filter(|k| k.0 > since).map(|k| &k.2[..]).collect();
            let Some(left) = left.filter(|_| new.is_empty()) else {
                let mut w = Writer(b.last.to_be_bytes().to_vec());
                new.iter().for_each(|n| w.raw(n));
                return w.0;
            };
            b = self.rang.wait_timeout(b, left).unwrap_or_else(|e| e.into_inner()).0;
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

/// Waits for blocks after a number, and gives the number for the next time. It takes up to that many seconds, so it needs a connection of its
/// own.
pub fn wait(host: &impl Carry, since: u64, seconds: u8) -> Result<(u64, Vec<Vec<u8>>)> {
    let b = host.carry(&[&[WAIT][..], &since.to_be_bytes(), &[seconds]].concat())?;
    let (last, blocks) = sense(b.split_first_chunk::<8>())?;
    if blocks.len() % BLOCK != 0 || blocks.len() > MOST_KEPT * BLOCK {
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
        assert_eq!((last, blocks.len()), (MINUTE as u64, MOST_KEPT));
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
        for b in [&[RING][..], &[WAIT], &[WAIT, 1, 2], &[MEET], &[MEET; 18], &[MEET; 40]] {
            assert!(c.reply(&mut Guest::default(), b).unwrap().is_err(), "{b:?}");
        }
        assert!(c.reply(&mut Guest::default(), &[1, 2, 3]).is_none());
        assert!(c.reply(&mut Guest::default(), &[]).is_none());
    }
}
