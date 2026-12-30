//! Calls in a real program: sockets, threads and clocks around `suite_calls`, and the commands for them. They don't go through the lock of
//! the other commands, since a voice can't wait for a message to be sealed.
//!
//! A thread waits for the host to ring. Each call has one more that sends when it is time, and one that receives.

use crate::bell::{millis, Bell};
use crate::json::{object, Json};
use crate::knock::Knocks;
use crate::random;
use crate::rough::Rough;
use crate::runner::Shared;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, ToSocketAddrs, UdpSocket};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::SyncSender;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use suite_calls::call::{Call, State, Way, Why};
use suite_calls::ear::RATE;
use suite_calls::keys::{Once, Ring};
use suite_calls::note::{Blank, Can, Codec};
use suite_calls::{small, MS};
use suite_core::crypto::{sha256, BLOCK};
use suite_core::tunnel;
use suite_host::calls as desk;
use suite_host::guard::{self, Line};
use suite_messages::bell::{Ended, Rang};
use suite_messages::turn::Keep;
use suite_messages::what::Id;

type Out = Result<Vec<u8>, String>;

const SETTINGS: &str = "calls";
/// Always through the server, and saving data.
const RELAYED: u8 = 1;
const THRIFTY: u8 = 2;
/// What is known about networks (`nap`).
const NAPS: &str = "naps";
/// How long a call for trying rings, in seconds.
const TRIES: u64 = 30;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// What a program does with a connection to the host.
struct Desk {
    way: tunnel::Way,
    shared: Arc<Shared>,
    bell: Arc<Bell>,
    line: Line,
    /// When this device last rang somewhere.
    rang: Mutex<Option<Instant>>,
    knocks: Arc<Knocks>,
}

/// A call from the phone to itself, to see whether it rings. The host rings with this block after some time.
struct Trial {
    block: Vec<u8>,
    /// When it is due, and how much later it came, in milliseconds.
    due: u64,
    late: u64,
    state: &'static str,
    why: &'static str,
}

#[derive(Default)]
enum Stream {
    #[default]
    No,
    Opens,
    Is(SyncSender<Vec<u8>>),
}

/// How long the host may take to answer over UDP before a connection is opened beside it.
const NO_UDP: u64 = 1500 * MS;

struct Live {
    call: Call,
    n: u32,
    id: Id,
    name: String,
    /// Whether they want to see each other from the beginning.
    video: bool,
    caller: bool,
    muted: bool,
    /// There was nobody at the host to help, and why.
    trouble: String,
    /// It is written down how it ended.
    told: bool,
    /// The person has seen how it ended.
    seen: bool,
    socket: Option<Arc<UdpSocket>>,
    /// When the host was first shown a ticket in this network, and the connection that is used if no UDP comes through.
    asked: u64,
    stream: Stream,
}

#[derive(Default)]
struct Room {
    live: Option<Live>,
    /// A second call beside it, which rings or waits.
    side: Option<Live>,
    trial: Option<Trial>,
    desk: Option<Arc<Desk>>,
    can: Vec<Can>,
    flags: u8,
    /// Goes up when something changes that can be seen.
    version: u64,
    last: String,
}

impl Live {
    fn is_over(&self) -> bool {
        matches!(self.call.state(), State::Over(_))
    }
}

impl Room {
    fn find(&mut self, id: &Id) -> Option<&mut Live> {
        [&mut self.live, &mut self.side].into_iter().flatten().find(|l| l.id == *id)
    }

    fn busy(&self) -> bool {
        [&self.live, &self.side].into_iter().flatten().any(|l| !l.is_over())
    }

    /// The first call is gone, and the other one takes its place.
    fn next(&mut self) {
        self.live = self.side.take().filter(|l| !l.is_over());
        if let Some(l) = &mut self.live {
            l.call.hold(false);
        }
    }

    /// Files are fetched and sent at a part of what the call has found room for, so that they don't push it aside. If it is going badly, they
    /// nearly stop.
    fn pace_files(&self, now: u64) {
        let talks = self.live.as_ref().filter(|l| l.call.state() == State::Talking);
        guard::pace(talks.map(|l| {
            let n = l.call.numbers(now);
            let room = (n.rate * 0.4 / 8.0) as u64;
            if n.weak || n.queue > 100 * MS {
                10_000
            } else {
                room.clamp(40_000, 500_000)
            }
        }));
    }

    /// The two change places, and the one that was in front waits.
    fn swap(&mut self) {
        let muted = self.live.as_ref().is_some_and(|l| l.call.muted);
        std::mem::swap(&mut self.live, &mut self.side);
        if let Some(l) = &mut self.side {
            l.call.hold(true);
            // The camera is off until somebody turns it on in the other call.
            l.call.show_picture(false, 0);
        }
        if let Some(l) = &mut self.live {
            l.call.hold(false);
            l.call.mute(muted);
        }
    }
}

/// Where packets of a call may come in.
#[derive(Clone, Copy, Default)]
enum Listen {
    /// Over any network the device is in, which suits a phone.
    #[default]
    Anywhere,
    /// Only where the host answers, and nobody is told an address.
    Host,
    /// Only at this address, which others are told if they may know it.
    At(SocketAddr),
}

pub struct Calls {
    room: Mutex<Room>,
    /// Something is to be sent.
    work: Condvar,
    news: Condvar,
    /// A picture has come.
    sight: Condvar,
    start: Instant,
    at: Mutex<Listen>,
    rough: Mutex<Rough>,
    /// The longest time that a packet had to wait for the room since somebody asked, in microseconds.
    waited: AtomicU64,
}

impl Default for Calls {
    fn default() -> Calls {
        let (room, work, news, sight) = Default::default();
        Calls {
            room,
            work,
            news,
            sight,
            start: Instant::now(),
            at: Default::default(),
            rough: Default::default(),
            waited: Default::default(),
        }
    }
}

fn host_at(way: &tunnel::Way, port: u16) -> Result<SocketAddr, String> {
    let mut all = way.address.to_socket_addrs().map_err(|_| "There is no such server.")?;
    let a = all.next().ok_or("There is no such server.")?;
    Ok(SocketAddr::new(a.ip(), port))
}

/// One socket for IPv4 and IPv6, or for this computer alone if the host is on it.
fn socket(host: &SocketAddr, at: Listen) -> Result<UdpSocket, String> {
    let s = if let Listen::At(at) = at {
        UdpSocket::bind(at)
    } else if let Listen::Host = at {
        let any = if host.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" };
        // Which address is used to get there. Nothing is sent for this.
        let own = UdpSocket::bind(any).and_then(|s| s.connect(host).and_then(|()| s.local_addr()));
        own.and_then(|a| UdpSocket::bind((a.ip(), 0)))
    } else if host.ip().is_loopback() {
        UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))
    } else {
        UdpSocket::bind("[::]:0").or_else(|_| UdpSocket::bind("0.0.0.0:0"))
    };
    let s = s.map_err(|e| format!("The network can't be used. {e}"))?;
    s.set_read_timeout(Some(Duration::from_millis(500))).map_err(|e| e.to_string())?;
    suite_host::calls::before_downloads(&s);
    Ok(s)
}

/// The addresses of this device in its own networks. Nothing is sent for this.
fn own_places(s: &UdpSocket, host: &SocketAddr) -> Vec<SocketAddr> {
    let Ok(at) = s.local_addr() else { return vec![] };
    if !at.ip().is_unspecified() {
        return vec![at];
    }
    let mut all = vec![];
    // Which address would be used to get there. The second one is only for documentation, and nobody has it.
    for (from, to) in [
        ("0.0.0.0:0", *host),
        ("0.0.0.0:0", ([198, 51, 100, 1], 9).into()),
        ("[::]:0", SocketAddr::new(IpAddr::from([0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]), 9)),
    ] {
        let ip = UdpSocket::bind(from).and_then(|s| s.connect(to).and_then(|()| s.local_addr())).map(|a| a.ip());
        if let Ok(ip) = ip {
            let a = SocketAddr::new(suite_calls::note::plain(ip), at.port());
            if !all.contains(&a) {
                all.push(a);
            }
        }
    }
    all
}

/// Sound from a decoder, or None if that isn't any.
fn samples(b: &[u8]) -> Option<Vec<i16>> {
    let fits = !b.is_empty() && b.len() <= 2 * 5760;
    fits.then(|| b.as_chunks().0.iter().map(|b| i16::from_le_bytes(*b)).collect())
}

fn order(l: &mut Live, now: u64) -> Vec<u8> {
    let o = l.call.order(now);
    let first = [o.go.into(), o.whole.into()];
    [&first[..], &o.bits.to_be_bytes(), &o.lines.to_be_bytes(), &[o.each, o.codec as u8]].concat()
}

fn mapped(s: &UdpSocket, a: SocketAddr) -> SocketAddr {
    match (s.local_addr(), a.ip()) {
        (Ok(SocketAddr::V6(_)), IpAddr::V4(v)) => SocketAddr::new(v.to_ipv6_mapped().into(), a.port()),
        _ => a,
    }
}

/// What lets a thread go before others, where a program may do that.
static FIRST: OnceLock<fn()> = OnceLock::new();

pub fn first(f: fn()) {
    let _ = FIRST.set(f);
}

fn go_first() {
    if let Some(f) = FIRST.get() {
        f();
    }
}

/// The calls that go on now. The conversation has a line for each of them already, without an end.
static GOING: Mutex<Vec<Id>> = Mutex::new(Vec::new());

pub fn goes_on(id: &Id) -> bool {
    lock(&GOING).contains(id)
}

fn ended(why: Why, talked: bool, caller: bool, rang: bool) -> Ended {
    match why {
        _ if talked => Ended::Talked,
        // Nobody there had a chance to answer.
        Why::Ended | Why::NoAnswer if caller && !rang => Ended::Failed,
        Why::Ended if caller => Ended::Missed,
        Why::Ended | Why::Declined => Ended::Declined,
        Why::Busy => Ended::Busy,
        Why::NoAnswer => Ended::Missed,
        Why::Lost => Ended::Failed,
    }
}

impl Calls {
    fn now(&self) -> u64 {
        // It never is 0, since that stands for never.
        self.start.elapsed().as_micros() as u64 + 1_000_000
    }

    /// Uses this address and port for calls from now on, and nothing else. Without one, calls only go through the host.
    pub fn listen_at(&self, at: Option<SocketAddr>) {
        *lock(&self.at) = at.map_or(Listen::Host, Listen::At);
    }

    /// Makes the line worse on purpose (`rough`): so many of a thousand packets are lost, bits per second, and for how long nothing passes.
    pub fn make_worse(&self, loss: u64, rate: u64, hold: u64) {
        let now = self.now();
        lock(&self.rough).set(now, loss, rate, hold);
        let _ = self.live(|l, _| {
            l.call.eye.log.add('h', &[now, loss, rate, hold]);
            Ok(())
        });
    }

    // ---- the host ---------------------------------------------------------------------------------------

    /// From now on calls can come in. A host without a code is on this computer and has no calls.
    pub fn open(self: &Arc<Calls>, shared: Arc<Shared>, host: &str) {
        self.close();
        let flags = shared.keep.get(SETTINGS).ok().flatten().and_then(|b| b.first().copied()).unwrap_or(0);
        let Some(way) = tunnel::Way::read(host) else { return };
        let naps = shared.keep.get(NAPS).ok().flatten().unwrap_or_default();
        let s = shared.clone();
        let keep = move |b| drop(s.keep.write(&[(NAPS.into(), Some(b))]));
        let bell = Arc::new(Bell::new(way.clone(), &naps, Box::new(keep)));
        let line = Line::new(way.clone(), Duration::from_secs(6));
        let d = Arc::new(Desk { bell, line, way, shared, rang: Mutex::default(), knocks: Arc::default() });
        let mut r = lock(&self.room);
        (r.desk, r.flags) = (Some(d.clone()), flags);
        drop(r);
        d.knocks.run(&d.shared, &d.way);
        let calls = Arc::downgrade(self);
        std::thread::spawn(move || {
            d.bell.run(&|blocks| {
                let Some(calls) = calls.upgrade() else { return };
                for b in blocks {
                    if calls.tried(&b) {
                        continue;
                    }
                    let _ = d.shared.change(|p, now| {
                        p.bell(&b, now, &mut random);
                        Ok(())
                    });
                }
                calls.look(&d);
            });
        });
    }

    pub fn close(&self) {
        let d = lock(&self.room).desk.take();
        if let Some(d) = d {
            d.bell.close();
            d.knocks.close(&d.shared);
        }
    }

    /// Whether somebody has called, by the bell or in the conversation.
    fn look(self: &Arc<Calls>, d: &Arc<Desk>) {
        let all = lock(&d.shared.phone).rang();
        for rang in all {
            self.incoming(d, rang);
        }
    }

    /// After the conversation was read.
    pub fn after_turn(self: &Arc<Calls>) {
        let d = lock(&self.room).desk.clone();
        if let Some(d) = d {
            self.look(&d);
        }
        self.moves();
    }

    /// Sends the moves that were just made over the call too, if it is with that person. One that can't go comes through the
    /// conversation alone.
    pub fn moves(&self) {
        let Some(d) = lock(&self.room).desk.clone() else { return };
        let all = lock(&d.shared.phone).moves_for_call();
        if all.is_empty() {
            return;
        }
        let now = self.now();
        if let Some(l) = &mut lock(&self.room).live {
            for (_, mut b) in all.into_iter().filter(|m| m.0 == l.n && m.1.len() < small::MOST) {
                b.resize(small::MOST - 1, 0);
                l.call.small(small::GAME, &b, now);
            }
        }
        self.work.notify_all();
    }

    /// Moves in a game that came over the call.
    fn moved(&self, n: u32, all: Vec<Vec<u8>>) {
        let Some(d) = lock(&self.room).desk.clone() else { return };
        for b in all {
            let _ = d.shared.change(|p, now| {
                p.move_over_call(n, &b, now, &mut random);
                Ok(())
            });
        }
        // The game may answer by itself.
        self.moves();
    }

    fn incoming(self: &Arc<Calls>, d: &Arc<Desk>, rang: Rang) {
        let ring = Ring::read(&rang.ring);
        let mut r = lock(&self.room);
        let mut answer = false;
        let gone = |l: &Live| l.call.state() == State::Incoming || l.call.silent(self.now()) > 2000 * MS;
        if let Some(l) = r.side.take_if(|l| l.n == rang.n && !l.is_over() && gone(l)) {
            // They call anew, and the call that waited here is left.
            self.written(d, &l);
        }
        let free = r.side.as_ref().is_none_or(|l| l.is_over() && l.told);
        let talks = r.live.as_ref().is_some_and(|l| l.call.state() == State::Talking && l.n != rang.n);
        if talks && free {
            return self.incoming_now(r, d, rang, ring, false, true);
        }
        if let Some(l) = r.live.as_ref().filter(|l| !matches!(l.call.state(), State::Over(_))) {
            let waits = l.caller && matches!(l.call.state(), State::Calling | State::Rings);
            // Whoever calls anew has left the last call, also if that hasn't been heard here yet.
            let left = match l.call.state() {
                State::Incoming => true,
                State::Talking => l.call.silent(self.now()) > 2000 * MS,
                _ => false,
            };
            if l.n == rang.n && left {
                self.written(d, l);
                r.live = None;
                return self.incoming_now(r, d, rang, ring, false, false);
            }
            if l.n != rang.n || !waits {
                drop(r);
                let (calls, d) = (self.clone(), d.clone());
                std::thread::spawn(move || calls.refuse(&d, &ring, rang.n));
                return;
            }
            // Both call each other. The call with the smaller name is the one that counts, and nobody has to answer it.
            let (n, ours, theirs) = (l.n, l.id, ring.call);
            let lost = if ours < theirs { theirs } else { ours };
            let _ = d.shared.change(|p, _| p.delete(n, &lost));
            if ours < theirs {
                return;
            }
            r.live = None;
            answer = true;
        }
        self.incoming_now(r, d, rang, ring, answer, false);
    }

    /// Writes down a call that the other one has left without a word.
    fn written(&self, d: &Desk, l: &Live) {
        let (n, id, how) = (l.n, l.id, if l.call.began().is_some() { Ended::Talked } else { Ended::Missed });
        let long = l.call.began().map_or(0, |b| (self.now().saturating_sub(b) / (1000 * MS)) as u32);
        let _ = d.shared.change(|p, _| p.ended(n, &id, how, long));
    }

    fn incoming_now(
        self: &Arc<Calls>,
        mut r: MutexGuard<Room>,
        d: &Arc<Desk>,
        rang: Rang,
        ring: Ring,
        answer: bool,
        aside: bool,
    ) {
        r.trial = None;
        let name = lock(&d.shared.phone).contact(rang.n).map(|c| c.name.clone()).unwrap_or_default();
        let once = Once::new(&mut random);
        self.begin(r, d, rang.n, name, ring, once, rang.video, answer, aside);
    }

    /// Tells somebody else that we are in a call.
    fn refuse(&self, d: &Desk, ring: &Ring, n: u32) {
        let go = || -> Result<(), String> {
            let t = desk::meet(&d.line, &ring.room(), true).map_err(|e| e.to_string())?;
            let host = host_at(&d.way, t.port)?;
            let s = socket(
                &host,
                if matches!(*lock(&self.at), Listen::Anywhere) { Listen::Anywhere } else { Listen::Host },
            )?;
            s.set_read_timeout(Some(Duration::from_millis(20))).map_err(|e| e.to_string())?;
            let mut c = Call::new(ring.clone(), Once::new(&mut random), false, vec![], self.now());
            c.ticket(t, Way::At(host));
            c.busy(self.now());
            let (end, mut b) = (Instant::now() + Duration::from_secs(4), [0; 2048]);
            while Instant::now() < end && !c.settled() {
                for (to, b) in c.send(self.now(), &mut random) {
                    if let Way::At(to) = to {
                        let _ = s.send_to(&b, mapped(&s, to));
                    }
                }
                if let Ok((len, from)) = s.recv_from(&mut b) {
                    c.came(self.now(), Way::At(from), &b[..len]);
                }
            }
            Ok(())
        };
        let _ = go();
        let _ = d.shared.change(|p, _| p.ended(n, &ring.call, Ended::Missed, 0));
    }

    // ---- trying whether it rings --------------------------------------------------------------------------

    fn try_out(self: &Arc<Calls>, after: u8) -> Result<(), String> {
        let mut block = vec![0; BLOCK];
        random(&mut block);
        let d = {
            let mut r = lock(&self.room);
            if r.busy() {
                return Err("You are in a call already.".into());
            }
            (r.live, r.side) = (None, None);
            let due = millis() + u64::from(after) * 1000;
            r.trial = Some(Trial { block: block.clone(), due, late: 0, state: "", why: "" });
            self.changed(&mut r);
            r.desk.clone().ok_or("This server can't connect calls.")?
        };
        *lock(&d.rang) = Some(Instant::now());
        desk::ring_later(&d.line, &block, after).map_err(|e| e.to_string())
    }

    /// Whether this is the block for trying. Then it rings.
    fn tried(self: &Arc<Calls>, block: &[u8]) -> bool {
        let mut r = lock(&self.room);
        let Some(t) = r.trial.as_mut().filter(|t| t.block == block && t.state.is_empty()) else { return false };
        (t.state, t.late) = ("incoming", millis().saturating_sub(t.due));
        self.changed(&mut r);
        let (calls, block) = (self.clone(), block.to_vec());
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(TRIES));
            let mut r = lock(&calls.room);
            if let Some(t) = r.trial.as_mut().filter(|t| t.block == block && t.state == "incoming") {
                (t.state, t.why) = ("over", "missed");
                calls.changed(&mut r);
            }
        });
        true
    }

    /// The buttons do the same as in a real call, as far as that makes sense.
    fn try_ends(&self, what: &str) -> bool {
        let mut r = lock(&self.room);
        if r.live.is_some() {
            return false;
        }
        let Some(t) = r.trial.as_mut().filter(|t| !t.state.is_empty()) else { return false };
        match what {
            "call-answer" | "call-end" => (t.state, t.why) = ("over", "talked"),
            "call-seen" => r.trial = None,
            _ => {}
        }
        self.changed(&mut r);
        true
    }

    /// Whether nobody looks at this phone now.
    pub fn asleep(&self, is: bool) {
        let d = lock(&self.room).desk.clone();
        d.iter().for_each(|d| d.bell.asleep(is));
    }

    // ---- one call -----------------------------------------------------------------------------------------

    fn call(self: &Arc<Calls>, n: u32, video: bool) -> Result<(), String> {
        let mut r = lock(&self.room);
        let free = r.side.as_ref().is_none_or(|l| l.is_over() && l.told);
        let mut second = false;
        if let Some(l) = r.live.as_mut().filter(|l| !l.is_over()) {
            second = l.n != n && l.call.state() == State::Talking && free;
            if !second && (l.n != n || l.call.state() != State::Incoming) {
                return Err("You are in a call already.".into());
            }
            if !second {
                // They are calling at this moment, perhaps without a sound here yet. So both want the same.
                l.call.answer(self.now());
                self.changed(&mut r);
                drop(r);
                self.work.notify_all();
                return Ok(());
            }
        }
        let d = r.desk.clone().ok_or("This server can't connect calls.")?;
        let once = Once::new(&mut random);
        let ring = Ring::new(&once, &mut random);
        // It is written down before anything is sent, like all that uses the keys of the conversation.
        let (_, block) = d.shared.change(|p, now| p.ring(n, &ring.write(), video, now, &mut random))?;
        let name = lock(&d.shared.phone).contact(n).map(|c| c.name.clone()).unwrap_or_default();
        if second {
            // The one in front waits while this one is called.
            r.side = None;
            r.swap();
        }
        self.begin(r, &d, n, name, ring.clone(), once, video, false, false);
        let (calls, id) = (self.clone(), ring.call);
        std::thread::spawn(move || {
            // After the question for a room the host counts this as a call, and the rings for messages don't matter to it.
            let until = Instant::now() + Duration::from_secs(3);
            let waits = |l: &mut Live, _| l.socket.is_none() && !matches!(l.call.state(), State::Over(_));
            while Instant::now() < until && calls.with(&id, waits) == Some(true) {
                std::thread::sleep(Duration::from_millis(5));
            }
            // The host lets nobody ring twice in a row. Whoever has just hung up and calls again only waits a little longer.
            let mut last = lock(&d.rang);
            if let Some(rest) = last.and_then(|t| (desk::EACH + Duration::from_millis(200)).checked_sub(t.elapsed())) {
                std::thread::sleep(rest);
            }
            // They may have changed their mind by then.
            if calls.with(&id, |l, _| matches!(l.call.state(), State::Over(_))).unwrap_or(true) {
                return;
            }
            *last = Some(Instant::now());
            let rang = desk::ring(&d.line, &block);
            drop(last);
            if let Err(e) = rang {
                calls.failed(&id, &e.to_string());
            }
        });
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn begin(
        self: &Arc<Calls>,
        mut r: MutexGuard<Room>,
        d: &Arc<Desk>,
        n: u32,
        name: String,
        ring: Ring,
        once: Once,
        video: bool,
        answer: bool,
        aside: bool,
    ) {
        // Somebody who wasn't checked doesn't learn where this device is.
        let checked = lock(&d.shared.phone).contact(n).is_some_and(|c| c.met || c.compared);
        let muted = lock(&d.shared.phone).aside(n).muted;
        let caller = once.point == ring.point;
        let now = self.now();
        let mut call = Call::new(
            ring.clone(),
            once,
            checked && r.flags & RELAYED == 0 && !matches!(*lock(&self.at), Listen::Host),
            r.can.clone(),
            now,
        );
        call.save_data(r.flags & THRIFTY != 0);
        if answer {
            call.answer(now);
        }
        let id = ring.call;
        let trouble = String::new();
        let one = Some(Live {
            call,
            n,
            id,
            name,
            video,
            caller,
            muted,
            trouble,
            told: false,
            seen: false,
            socket: None,
            asked: 0,
            stream: Stream::No,
        });
        *(if aside { &mut r.side } else { &mut r.live }) = one;
        self.changed(&mut r);
        drop(r);
        let (calls, d) = (self.clone(), d.clone());
        std::thread::spawn(move || {
            if let Err(e) = calls.meet(&d, &ring) {
                calls.failed(&id, &e);
            }
            calls.pace(&d, &id);
        });
    }

    fn with<T>(&self, id: &Id, f: impl FnOnce(&mut Live, u64) -> T) -> Option<T> {
        let mut r = lock(&self.room);
        r.find(id).map(|l| f(l, self.now()))
    }

    fn failed(&self, id: &Id, why: &str) {
        self.with(id, |l, now| {
            l.trouble = why.into();
            l.call.end(now);
        });
        self.work.notify_all();
    }

    /// Gets a place at the host, and begins to listen.
    fn meet(self: &Arc<Calls>, d: &Desk, ring: &Ring) -> Result<(), String> {
        let caller = self.with(&ring.call, |l, _| l.caller).unwrap_or_default();
        let t = desk::meet(&d.line, &ring.room(), !caller).map_err(|e| e.to_string())?;
        let host = host_at(&d.way, t.port)?;
        self.with(&ring.call, |l, _| l.call.ticket(t, Way::At(host)));
        self.listen(&ring.call, &host)
    }

    /// Opens a socket, at first and whenever the network has changed.
    fn listen(self: &Arc<Calls>, id: &Id, host: &SocketAddr) -> Result<(), String> {
        let s = Arc::new(socket(host, *lock(&self.at))?);
        let places = if matches!(*lock(&self.at), Listen::Host) { vec![] } else { own_places(&s, host) };
        let known = self.with(id, |l, now| {
            l.socket = Some(s.clone());
            (l.asked, l.stream) = (now, Stream::No);
            l.call.places(places);
        });
        if known.is_none() {
            return Ok(());
        }
        let (calls, id) = (self.clone(), *id);
        std::thread::spawn(move || {
            go_first();
            let mut b = [0; 2048];
            loop {
                let mut got = s.recv_from(&mut b);
                if let Ok((len, _)) = got {
                    let now = calls.now();
                    let mut rough = lock(&calls.rough);
                    if !rough.is_fine(now) {
                        let at = rough.comes(now, len);
                        drop(rough);
                        match at {
                            Some(at) => std::thread::sleep(Duration::from_micros(at.saturating_sub(now))),
                            None => got = Err(std::io::ErrorKind::TimedOut.into()),
                        }
                    }
                }
                let came = calls.now();
                let mut r = lock(&calls.room);
                calls.waited.fetch_max(calls.now() - came, Ordering::Relaxed);
                let Some(l) = r.find(&id) else { return };
                if !l.socket.as_ref().is_some_and(|t| Arc::ptr_eq(t, &s)) {
                    return;
                }
                let Ok((len, from)) = got else {
                    if l.call.done(calls.now()) {
                        return;
                    }
                    continue;
                };
                l.call.eye.log.packet('i', came, len);
                l.call.came(calls.now(), Way::At(from), &b[..len]);
                if l.call.eye.front().is_some() {
                    calls.sight.notify_all();
                }
                drop(r);
                calls.work.notify_all();
            }
        });
        Ok(())
    }

    /// The same packets over a protected connection to the host, until it breaks or the network changes.
    fn over_a_connection(&self, d: &Desk, id: &Id, asked: u64) {
        go_first();
        let same = |l: &Live| l.asked == asked && !l.told;
        if let Ok((packets, send)) = Line::new(d.way.clone(), Duration::from_secs(5)).packets() {
            self.with(id, |l, _| {
                if same(l) {
                    l.stream = Stream::Is(send)
                }
            });
            self.work.notify_all();
            while let Ok(all) = packets.read() {
                let there = self.with(id, |l, now| {
                    let host = l.call.host().filter(|_| same(l));
                    if let Some(h) = host {
                        all.iter().for_each(|b| l.call.came(now, h, b));
                    }
                    host.is_some()
                });
                self.sight.notify_all();
                self.work.notify_all();
                if there != Some(true) {
                    return;
                }
            }
        }
        // Once more after a while.
        self.with(id, |l, now| {
            if same(l) {
                (l.asked, l.stream) = (now, Stream::No)
            }
        });
    }

    /// Sends what is due until the call is over, and then writes down how it ended.
    fn pace(self: &Arc<Calls>, d: &Arc<Desk>, id: &Id) {
        go_first();
        let mut r = lock(&self.room);
        let mut shown = 0;
        loop {
            let now = self.now();
            let Some(l) = r.find(id) else { return };
            let mut out = l.call.send(now, &mut random);
            let mut rough = lock(&self.rough);
            let mut later = None;
            if !rough.is_fine(now) {
                out = rough.send(now, out);
                later = rough.next();
            }
            drop(rough);
            out.iter().for_each(|(_, b)| l.call.eye.log.packet('u', now, b.len()));
            let host = l.call.host();
            if let Some(s) = &l.socket {
                for (to, b) in out {
                    if let (Stream::Is(q), true) = (&l.stream, Some(to) == host) {
                        let _ = q.try_send(b);
                    } else if let Way::At(to) = to {
                        // If the network is full or gone, the packet is lost like any other.
                        let _ = s.send_to(&b, mapped(s, to));
                    }
                }
            }
            if matches!(l.stream, Stream::No) && l.socket.is_some() && !l.call.is_met() && now > l.asked + NO_UDP {
                l.stream = Stream::Opens;
                let (calls, d, id, asked) = (self.clone(), d.clone(), *id, l.asked);
                std::thread::spawn(move || calls.over_a_connection(&d, &id, asked));
            }
            if let (State::Over(why), false) = (l.call.state(), l.told) {
                l.told = true;
                let long = l.call.talked().map_or(0, |t| (t / 1_000_000) as u32);
                let (n, id, how) = (l.n, l.id, l.ended(why));
                r.pace_files(now);
                self.changed(&mut r);
                drop(r);
                let _ = d.shared.change(|p, _| p.ended(n, &id, how, long));
                self.sight.notify_all();
                r = lock(&self.room);
                if r.live.as_ref().is_some_and(|l| l.id == id && l.seen) {
                    r.next();
                    self.changed(&mut r);
                }
                continue;
            }
            if l.call.done(now) {
                (l.socket, l.stream) = (None, Stream::No);
                if r.side.as_ref().is_some_and(|l| l.id == *id) {
                    r.side = None;
                    self.changed(&mut r);
                }
                return;
            }
            let next = l.call.next(now).min(later.unwrap_or(u64::MAX)).saturating_sub(self.now());
            if now > shown + 50 * MS {
                shown = now;
                r.pace_files(now);
                self.changed(&mut r);
            }
            r = self.work.wait_timeout(r, Duration::from_micros(next)).unwrap_or_else(|e| e.into_inner()).0;
        }
    }

    /// Tells the page if it would look different now.
    fn changed(&self, r: &mut Room) {
        *lock(&GOING) = [&r.live, &r.side].into_iter().flatten().filter(|l| !l.is_over()).map(|l| l.id).collect();
        let tried = || r.trial.as_ref().map(|t| object(|j| t.tell(j)));
        let s = r.live.as_ref().map(|l| l.show(r.side.as_ref(), self.now())).or_else(tried).unwrap_or_default();
        if s != r.last {
            r.last = s;
            r.version += 1;
            self.news.notify_all();
        }
    }

    // ---- the commands ---------------------------------------------------------------------------------------

    /// All commands that begin with `call-`.
    pub fn command(self: &Arc<Calls>, args: &[Vec<u8>]) -> Out {
        let word = |i: usize| args.get(i).and_then(|b| std::str::from_utf8(b).ok()).unwrap_or_default();
        let num = |i: usize| word(i).parse::<u64>().map_err(|_| "This isn't a number.".to_string());
        let yes = |i: usize| word(i) == "1";
        let bytes = |i: usize| args.get(i).map(|b| &b[..]).unwrap_or_default();
        let ok = || Ok(b"{}".to_vec());
        if let "call-answer" | "call-end" | "call-seen" | "call-rings" = word(0) {
            if self.try_ends(word(0)) {
                return ok();
            }
        }
        match word(0) {
            "call-start" => self.call(num(1)? as u32, yes(2)).and_then(|()| ok()),
            "call-state" => self.wait(num(1)?, num(2)?),
            // Something small to do together: its kind and its content. For a reaction that is only which one.
            "call-small" => {
                let what = num(1)?.min(255) as u8;
                let sent = self.live(|l, now| {
                    Ok(match *bytes(2) {
                        [which] if what == small::REACTION => l.call.react(which, now),
                        _ => l.call.small(what, bytes(2), now),
                    })
                })?;
                self.work.notify_all();
                Ok(object(|j| j.flag("sent", sent)).into_bytes())
            }
            // All that came since the last time: the kind, the length in two bytes, and the content of each.
            // The moves in games are taken here, and the others are handed on.
            "call-smalls" => {
                let (mut games, mut n) = (vec![], 0);
                let out = self.live(|l, _| {
                    let mut out = vec![];
                    n = l.n;
                    for (what, b) in l.call.smalls() {
                        if what == small::GAME {
                            games.push(b);
                            continue;
                        }
                        out.push(what);
                        out.extend((b.len() as u16).to_be_bytes());
                        out.extend(b);
                    }
                    Ok(out)
                });
                self.moved(n, games);
                out
            }
            // The round of a photo of both, and the photo of this side. It goes once the count has been on both screens.
            "call-photo-send" => {
                let round = num(1)?.min(255) as u8;
                let sent = self.live(|l, now| Ok(l.call.photo_send(round, bytes(2).to_vec(), now)))?;
                self.work.notify_all();
                Ok(object(|j| j.flag("sent", sent)).into_bytes())
            }
            // Theirs, once it is complete, and nothing before.
            "call-photo-take" => self.live(|l, _| Ok(l.call.photo_take().unwrap_or_default())),
            // How long they have talked. The count of a photo begins at a second of it.
            "call-clock" => self.live(|l, _| {
                let ms = l.call.talked().unwrap_or(0) / MS;
                Ok(object(|j| j.num("ms", ms)).into_bytes())
            }),
            "call-numbers" => self.live(|l, now| Ok(numbers(l, now).into_bytes())),
            // What this device can do in hardware: three numbers for each codec.
            "call-can" => {
                let one = |c: &[u8; 5]| {
                    let two = |i| u16::from_be_bytes([c[i], c[i + 1]]);
                    Codec::from(c[0]).map(|codec| Can { codec, encode: two(1), decode: two(3) })
                };
                lock(&self.room).can = bytes(1).as_chunks().0.iter().filter_map(one).collect();
                ok()
            }
            "call-settings" => {
                let mut r = lock(&self.room);
                if args.len() > 2 {
                    let d = r.desk.clone().ok_or("This server can't connect calls.")?;
                    let flags = if yes(1) { RELAYED } else { 0 } | if yes(2) { THRIFTY } else { 0 };
                    d.shared.keep.write(&[(SETTINGS.into(), Some(vec![flags]))]).map_err(|e| e.to_string())?;
                    r.flags = flags;
                }
                let (f, able) = (r.flags, r.desk.is_some());
                Ok(object(|j| {
                    j.flag("able", able);
                    j.flag("relayed", f & RELAYED != 0);
                    j.flag("thrifty", f & THRIFTY != 0);
                })
                .into_bytes())
            }
            // The phone rings, and somebody could see or hear it.
            "call-rings" => self.act(|r, _| {
                let new = |l: &&mut Live| l.call.state() == State::Incoming;
                if let Some(l) = r.side.as_mut().filter(new).or(r.live.as_mut()) {
                    l.call.rings();
                }
            }),
            // Lets the host ring here after so many seconds.
            "call-try" => self.try_out(num(1)?.min(120) as u8).and_then(|()| ok()),
            // How it is with the connection that rings (`bell`), and looking after it.
            "call-bell" => {
                let d = lock(&self.room).desk.clone().ok_or("This server can't connect calls.")?;
                Ok(d.bell.show(num(1)?, Duration::from_millis(num(2)?.min(3_600_000))).into_bytes())
            }
            // For tests in an emulator (`bell::STOPPED`).
            #[cfg(feature = "faults")]
            "call-stopped" => {
                crate::bell::STOPPED.store(yes(1), std::sync::atomic::Ordering::Relaxed);
                ok()
            }
            "call-check" => {
                let d = lock(&self.room).desk.clone();
                d.iter().for_each(|d| d.bell.check());
                ok()
            }
            "call-answer" => self.first(|l, now| l.call.answer(now)),
            "call-end" => self.first(|l, now| l.call.end(now)),
            // How it ended was seen. The second call goes on in its place, if there is one.
            "call-seen" => {
                let mut r = lock(&self.room);
                // If it isn't written down yet, that comes first.
                if let Some(l) = r.live.as_mut().filter(|l| l.is_over()) {
                    l.seen = true;
                }
                if r.live.as_ref().is_some_and(|l| l.told) {
                    r.next();
                    self.changed(&mut r);
                }
                drop(r);
                self.work.notify_all();
                self.sight.notify_all();
                ok()
            }
            // The second call comes to the front, and is answered if it still rings. With a 1 the one before is ended, and otherwise it waits.
            "call-swap" => {
                let out = self.act(|r, now| {
                    if r.side.as_ref().is_none_or(Live::is_over) || r.live.as_ref().is_none_or(Live::is_over) {
                        return;
                    }
                    r.swap();
                    if let Some(l) = r.live.as_mut().filter(|l| l.call.state() == State::Incoming) {
                        l.call.answer(now);
                    }
                    if let Some(l) = r.side.as_mut().filter(|_| yes(1)) {
                        l.call.end(now);
                    }
                });
                self.sight.notify_all();
                out
            }
            "call-side-end" => self.act(|r, now| r.side.iter_mut().for_each(|l| l.call.end(now))),
            // Another call has the microphone, or somebody lets this one wait.
            "call-hold" => self.first(|l, _| l.call.hold(yes(1))),
            // How many lines of their picture somebody sees here.
            "call-sees" => {
                let lines = num(1)?.min(4320) as u16;
                self.first(|l, _| l.call.sees(lines))
            }
            // Only to try something on a computer that is always too slow, where the pictures would be given up before it happens.
            "call-steady" => self.first(|l, _| l.call.means.yields = false),
            "call-mute" => self.first(|l, _| l.call.mute(yes(1))),
            "call-thrifty" => self.first(|l, _| l.call.save_data(yes(1))),
            "call-picture" => {
                let turn = num(2)? as u8 % 4;
                self.first(|l, _| l.call.show_picture(yes(1), turn))
            }
            // What tells the new network from others may come with it. Only a part of its hash is kept.
            "call-moved" => {
                let (d, all) = {
                    let r = lock(&self.room);
                    let all = [&r.live, &r.side].into_iter().flatten().filter(|l| !l.is_over());
                    (r.desk.clone(), all.map(|l| (l.id, l.call.host())).collect::<Vec<_>>())
                };
                if let Some(d) = d {
                    // The connection for the bell was in the old network.
                    d.bell.moved(sha256(bytes(1))[..8].try_into().expect("8"));
                    d.line.cut();
                }
                for (id, host) in all {
                    let Some(Way::At(host)) = host else { continue };
                    self.listen(&id, &host)?;
                    self.with(&id, |l, now| l.call.moved(now));
                    self.work.notify_all();
                }
                ok()
            }
            // One frame of the voice, and how many microseconds ago its first sample was recorded.
            "call-say" => {
                self.live(|l, now| {
                    // Usually one, and several from a program that was held up: each with how long ago it was recorded.
                    for i in (1..args.len()).step_by(2).take(10) {
                        l.call.say(bytes(i), now.saturating_sub(num(i + 1)?), now);
                    }
                    Ok(())
                })?;
                self.work.notify_all();
                Ok(vec![])
            }
            // The sound of the last frame if there was one. Back comes a 0 and 10 ms of sound, or a 1 and a frame that has to be decoded first.
            // The third argument is how long the speaker takes, in microseconds.
            "call-hear" => {
                let (kind, late) = (word(1), num(3)?);
                self.live(|l, now| {
                    l.call.speaker = late.min(500 * MS);
                    let e = &mut l.call.ear;
                    match kind {
                        "sound" => e.decoded(samples(bytes(2)).as_deref()),
                        "bad" => e.decoded(None),
                        _ => {}
                    }
                    if let Some(f) = e.want(now) {
                        return Ok([&[1][..], &f].concat());
                    }
                    let sound = e.play(now);
                    l.call.played(now, 1);
                    Ok(std::iter::once(0).chain(sound.iter().flat_map(|s| s.to_le_bytes())).collect())
                })
            }
            // The same for a program that comes less often: how long the speaker takes, how many times 10 ms it can use, how much shall be decoded
            // ahead in milliseconds, and the sound of each frame that it got. Back comes how many times 10 ms there are, those, and the next
            // frames with their lengths.
            "call-ear" => {
                let (late, count, ahead) = (num(1)?, num(2)?.min(30), num(3)?.min(300));
                self.live(|l, now| {
                    l.call.speaker = late.min(500 * MS);
                    let e = &mut l.call.ear;
                    e.ahead = ahead as usize * RATE / 1000;
                    args.iter().skip(4).take(20).for_each(|b| e.decoded(samples(b).as_deref()));
                    let mut out = vec![0];
                    while u64::from(out[0]) < count && e.is_ready() {
                        out[0] += 1;
                        out.extend(e.play(now).iter().flat_map(|s| s.to_le_bytes()));
                    }
                    while let Some(f) = e.want(now) {
                        out.push(f.len() as u8);
                        out.extend(f);
                    }
                    l.call.played(now, out[0].into());
                    Ok(out)
                })
            }
            // What the encoder shall do with the next picture.
            "call-order" => self.live(|l, now| Ok(order(l, now))),
            // Codec, whole, spare, how long ago it was taken, and the picture. Back comes the order for the next one.
            "call-paint" => {
                let codec = Codec::from(num(1)? as u8).ok_or("There is no such codec.")?;
                let ago = num(4)?;
                let next = self.live(|l, now| {
                    l.call.picture(codec, bytes(5), yes(2), yes(3), now.saturating_sub(ago), now);
                    Ok(order(l, now))
                })?;
                self.work.notify_all();
                Ok(next)
            }
            // Waits up to so many milliseconds for a picture: whether to show it, whether it is whole, its codec, how many microseconds it
            // should wait, its number, and the bytes. The last number is how long the screen takes.
            "call-look" => self.picture(num(1)?.min(500), num(2)?),
            // All that are there, each with its length in front. For a page, where asking takes longer than a picture may.
            "call-looks" => {
                let mut all = vec![];
                let mut b = self.picture(num(1)?.min(500), num(2)?)?;
                while !b.is_empty() {
                    all.extend((b.len() as u32).to_be_bytes());
                    all.append(&mut b);
                    if all.len() < 1 << 20 {
                        b = self.picture(0, num(2)?)?;
                    }
                }
                Ok(all)
            }
            // What happened to each picture (`log`) since the last time, after a line with the present time and the longest wait for this
            // state. 0 turns it off, 2 also notes each packet.
            "call-log" => {
                let how = num(1)?;
                let waited = self.waited.swap(0, Ordering::Relaxed);
                self.live(|l, now| {
                    let log = &mut l.call.eye.log;
                    (log.on, log.packets) = (how > 0, how > 1);
                    Ok(format!("k {now} {waited}\n{}", log.take()).into_bytes())
                })
            }
            // Somebody who sends pictures back says from which one the next is.
            "call-mark" => {
                let n = num(1)?;
                self.live(|l, now| {
                    l.call.eye.log.add('b', &[n, now]);
                    Ok(vec![])
                })
            }
            // The encoder for a codec fails again and again with so many lines.
            "call-cannot" => {
                let codec = Codec::from(num(1)? as u8).ok_or("There is no such codec.")?;
                let lines = num(2)?.min(4320) as u16;
                self.live(|l, _| {
                    l.call.cannot(codec, lines);
                    Ok(vec![])
                })
            }
            "call-broken" => self.live(|l, _| {
                l.call.eye.broken();
                Ok(vec![])
            }),
            _ => Err("There is no such command.".into()),
        }
    }

    fn live<T>(&self, f: impl FnOnce(&mut Live, u64) -> Result<T, String>) -> Result<T, String> {
        let mut r = lock(&self.room);
        f(r.live.as_mut().ok_or("There is no call.")?, self.now())
    }

    /// The same for what changes the call in front.
    fn first(&self, f: impl FnOnce(&mut Live, u64)) -> Out {
        self.act(|r, now| {
            if let Some(l) = &mut r.live {
                f(l, now);
            }
        })
    }

    fn act(&self, f: impl FnOnce(&mut Room, u64)) -> Out {
        let mut r = lock(&self.room);
        if r.live.is_none() {
            return Err("There is no call.".into());
        }
        f(&mut r, self.now());
        self.changed(&mut r);
        drop(r);
        self.work.notify_all();
        Ok(b"{}".to_vec())
    }

    fn picture(&self, ms: u64, screen: u64) -> Out {
        let end = Instant::now() + Duration::from_millis(ms);
        let mut r = lock(&self.room);
        loop {
            let l = r.live.as_mut().ok_or("There is no call.")?;
            l.call.screen = screen.min(500 * MS);
            if let Some((s, show, wait)) = l.call.look(self.now()) {
                let head = [show.into(), s.key.into(), s.codec];
                return Ok([&head[..], &(wait as u32).to_be_bytes(), &s.number.to_be_bytes(), &s.bytes].concat());
            }
            let left = end.saturating_duration_since(Instant::now());
            if left.is_zero() || l.told {
                return Ok(vec![]);
            }
            r = self.sight.wait_timeout(r, left).unwrap_or_else(|e| e.into_inner()).0;
        }
    }

    fn wait(&self, version: u64, ms: u64) -> Out {
        let left = Duration::from_millis(ms.min(60_000));
        let r = lock(&self.room);
        let same = |r: &mut Room| r.version == version;
        let r = self.news.wait_timeout_while(r, left, same).unwrap_or_else(|e| e.into_inner()).0;
        Ok(object(|j| {
            j.num("version", r.version);
            match (&r.live, &r.trial) {
                (Some(l), _) => l.tell(j, r.side.as_ref(), self.now()),
                (_, Some(t)) => t.tell(j),
                _ => {}
            }
        })
        .into_bytes())
    }
}

impl Trial {
    fn tell(&self, j: &mut Json) {
        if !self.state.is_empty() {
            j.put("state", self.state);
            j.put("why", self.why);
            j.put("id", "trial");
            j.flag("trial", true);
            j.num("late", self.late);
        }
    }
}

impl Live {
    fn ended(&self, why: Why) -> Ended {
        ended(why, self.call.began().is_some(), self.caller, self.call.rang())
    }

    fn state(&self) -> &'static str {
        match self.call.state() {
            State::Calling => "calling",
            State::Rings => "rings",
            // Only once something has come from the caller. If they are gone already, nobody should run to a phone that rings for no one.
            State::Incoming if !self.call.is_heard() => "comes",
            State::Incoming => "incoming",
            State::Talking => "talking",
            State::Over(_) => "over",
        }
    }

    fn tell(&self, j: &mut Json, side: Option<&Live>, now: u64) {
        j.put("state", self.state());
        if let State::Over(why) = self.call.state() {
            let why = match self.ended(why) {
                Ended::Talked | Ended::Open => "talked",
                Ended::Missed => "missed",
                Ended::Declined => "declined",
                Ended::Busy => "busy",
                Ended::Failed => "failed",
            };
            j.put("why", why);
            j.put("trouble", &self.trouble);
            story(j, &self.call);
        }
        j.num("n", self.n);
        j.put("id", &hexed(&self.id));
        j.put("name", &self.name);
        j.flag("caller", self.caller);
        // The other program is there, and its phone rings.
        j.flag("reached", self.call.is_heard());
        j.flag("rang", self.call.rang());
        j.flag("quiet", self.muted);
        j.flag("video", self.video);
        j.flag("muted", self.call.muted);
        j.flag("thrifty", self.call.is_thrifty());
        let o = &self.call.other;
        j.flag("their_picture", o.picture);
        j.num("their_turn", o.turn);
        j.flag("their_muted", o.muted);
        let n = self.call.numbers(now);
        j.flag("direct", n.direct);
        j.flag("weak", n.weak);
        // The phone has too much to do, so ours doesn't go out, or theirs isn't asked for.
        let (ours, theirs) = self.call.waiting();
        j.flag("waits", ours);
        j.flag("their_waits", theirs);
        // The camera there is on, and this is why nothing comes.
        j.flag("their_busy", o.blank == Blank::Busy);
        j.flag("their_narrow", o.blank == Blank::Narrow);
        j.flag("narrow", self.call.is_narrow());
        j.flag("their_weak", o.weak);
        j.flag("gone", n.gone);
        j.flag("held", self.call.is_held());
        j.flag("their_held", o.held);
        j.flag("sound", self.call.ear.heard > 0);
        // What their app can do together with this one, how many small things have come, and how far the pictures have given way here.
        j.list("knows", |j| o.knows.iter().for_each(|k| j.number(*k)));
        j.num("small", self.call.came_small());
        j.num("strain", self.call.strain());
        if let Some(s) = side.filter(|s| s.state() != "comes") {
            j.key("side").object(|j| {
                j.put("state", s.state());
                j.num("n", s.n);
                j.put("id", &hexed(&s.id));
                j.put("name", &s.name);
                j.flag("video", s.video);
                j.flag("caller", s.caller);
                j.flag("quiet", s.muted);
            });
        }
        j.num("seconds", self.call.talked().map_or(0, |t| t / 1_000_000));
    }

    /// Without what changes all the time.
    fn show(&self, side: Option<&Live>, now: u64) -> String {
        let all = object(|j| self.tell(j, side, now));
        all.split(",\"seconds\"").next().unwrap_or_default().to_string()
    }
}

fn hexed(id: &Id) -> String {
    id.iter().map(|b| format!("{b:02x}")).collect()
}

/// When the pictures gave way to the voice, how far, and why.
fn story(j: &mut Json, call: &Call) {
    j.list("steps", |j| call.story().iter().for_each(|s| j.text(s)));
}

/// For a page that shows how good the call is.
fn numbers(l: &Live, now: u64) -> String {
    let n = l.call.numbers(now);
    object(|j| {
        j.num("round", n.round / MS);
        j.num("queue", n.queue / MS);
        j.num("rate", n.rate as u64);
        j.num("loss", (n.loss * 1000.0) as u64);
        j.num("sent", n.sent);
        j.num("heard", n.heard);
        j.flag("direct", n.direct);
        j.num("again", n.again);
        j.num("repairs", n.repairs);
        j.num("mended", n.mended);
        j.num("voice_heard", l.call.ear.heard);
        j.num("voice_played", l.call.ear.all());
        j.num("voice_made", l.call.ear.made);
        j.num("waits", l.call.ear.aim() / MS);
        j.num("pictures", l.call.eye.taken);
        let (most, changes) = l.call.strains();
        j.num("strain", l.call.strain());
        j.num("strain_most", most);
        j.num("strain_changes", changes);
        story(j, &l.call);
    })
}
