//! The server's side of a group meeting. Everybody sends once to here, and here it goes on to the others. All of it is sealed, and there is
//! no key here (core/src/meet.rs).
//!
//! What each message is, the number in its first byte. From a browser:
//!
//! ```text
//! 0 hello      room (16), a number of its own that it comes back with (16), the leader's word (32) if it has it
//! 1 to one     seat, bytes
//! 2 to all     stream, flags, 1 if this is the last part, bytes
//! 3 I want     seat and stream, as often as needed. Voice and words always come
//! 4 a place    who, and the seat for them, or 255 to send them away. Only for who leads
//! 5 arrived    how many bytes have come in all (8)
//! 6 whole      seat, stream: I need a whole picture
//! 7 goodbye
//! 8 I lead     the leader's word (32)
//! 10 voice     the hello of a connection for voice alone: room (16), the same number of its own (16)
//! ```
//!
//! To a browser:
//!
//! ```text
//! 0 here       your number, and for each of the others the number and 1 if they are away
//! 1 from one   who, bytes
//! 2 to all     who, stream, flags, 1 for the first part + 2 for the last one, bytes
//! 3 send       stream, and 0 nobody wants it, 1 somebody does, 2 send a whole picture
//! 4 somebody   who, and 0 went, 1 came, 2 is away, 3 is back, 4 has another number now, which follows
//! 5 notice     1 only voice for the rest of the month, 2 you were sent away, 3 it is full, 4 there is no such meeting, 5 pictures again
//! 6 arrived    how many bytes have come in all since the hello (8), so that a browser knows how late its own line is
//! ```
//!
//! A connection stands still for a moment when a packet of it is lost. So everybody has two more for voice alone, and each voice goes over both.
//! What comes first counts. A voice begins with twelve bytes that only ever rise (`Meeting::seal`), so the second one is known by them.
//!
//! Numbers from 0 to 9 are seats. From 100 on they wait.

use crate::ws;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::io::{BufReader, Write};
use std::net::{IpAddr, Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use suite_core::crypto::{sha256, Key};
use suite_core::meet::SEATS;

pub type Name = [u8; 16];
/// Counts what was sent, and says whether pictures may go on.
pub type Count = Arc<dyn Fn(u64) -> bool + Send + Sync>;

const WAITING: u8 = 100;
const WAIT_MOST: usize = 20;
const VOICE: u8 = 0;
const BIG: u8 = 2;
const WORDS: u8 = 4;
/// So many connections for voice alone has each.
const VOICES: usize = 2;
/// What a flag of a picture means.
const WHOLE: u8 = 1;
const SPARE: u8 = 2;

const TO_ONE: usize = 32 * 1024;
const PICTURE: usize = 1 << 20;
/// Pictures go out in parts of this size, so that a voice never waits for a whole one.
const PART: usize = 8 * 1024;
/// If somebody doesn't take their words, they are gone. Nothing of that kind is ever left out.
const TALK: usize = 1 << 20;
const RATE: f64 = 5_000_000.0 / 8.0;
const AT_ONCE: usize = 1024;
/// So long nothing may come from somebody. A page says every few seconds what has arrived.
const SILENT: Duration = Duration::from_secs(15);
/// So long the seat of somebody who lost the connection is kept.
const KEPT: Duration = Duration::from_secs(60);
const EMPTY: Duration = Duration::from_secs(24 * 3600);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// ---- what goes to one person ----

struct Picture {
    at: Instant,
    from: u8,
    flags: u8,
    bytes: Arc<[u8]>,
    done: usize,
}

struct Queue {
    /// Lists, keys, names, who came. All of it arrives, and in this order.
    talk: VecDeque<Vec<u8>>,
    talks: usize,
    voice: VecDeque<(Instant, Vec<u8>)>,
    /// Small, big and screen.
    pictures: [VecDeque<Picture>; 3],
    /// From these no picture is of use until a whole one comes.
    skips: HashSet<(u8, u8)>,
    /// How many bytes have been sent and have arrived, and when they were sent.
    sent: u64,
    got: u64,
    when: VecDeque<(u64, Instant)>,
    /// So much may be on the way. There can be a program in front of this one that takes everything at once, so this server's own socket
    /// doesn't say how fast it goes.
    window: f64,
    /// What had arrived at which time, for the last second.
    acks: VecDeque<(Instant, u64)>,
    /// The shortest time from sending until it was confirmed, and since when that is known.
    least: (Duration, Instant),
    over: bool,
}

struct Line {
    q: Mutex<Queue>,
    more: Condvar,
    socket: TcpStream,
}

const WINDOW: f64 = 32.0 * 1024.0;
const LEAST: f64 = 6.0 * 1024.0;

impl Line {
    fn new(socket: TcpStream) -> Line {
        let q = Queue {
            talk: VecDeque::new(),
            talks: 0,
            voice: VecDeque::new(),
            pictures: Default::default(),
            skips: HashSet::new(),
            sent: 0,
            got: 0,
            when: VecDeque::new(),
            window: WINDOW,
            acks: VecDeque::new(),
            least: (Duration::MAX, Instant::now()),
            over: false,
        };
        Line { q: Mutex::new(q), more: Condvar::new(), socket }
    }

    fn end(&self) {
        lock(&self.q).over = true;
        self.more.notify_all();
    }

    fn say(&self, b: Vec<u8>) {
        let mut q = lock(&self.q);
        q.talks += b.len();
        q.talk.push_back(b);
        if q.talks > TALK {
            q.over = true;
        }
        self.more.notify_all();
    }

    fn voice(&self, b: Vec<u8>, now: Instant) {
        let mut q = lock(&self.q);
        q.voice.push_back((now, b));
        while q.voice.front().is_some_and(|v| now - v.0 > Duration::from_secs(1)) {
            q.voice.pop_front();
        }
        self.more.notify_all();
    }

    /// Gives from whom a whole picture is needed now.
    fn picture(&self, from: u8, stream: u8, flags: u8, bytes: Arc<[u8]>, now: Instant) -> Vec<(u8, u8)> {
        let mut q = lock(&self.q);
        if flags & WHOLE != 0 {
            q.skips.remove(&(from, stream));
        } else if q.skips.contains(&(from, stream)) {
            return vec![];
        }
        let waits = |p: &VecDeque<Picture>| p.front().map_or(Duration::ZERO, |f| now - f.at);
        let wait = q.pictures.iter().map(waits).max().unwrap_or_default();
        if flags & SPARE != 0 && wait > Duration::from_millis(150) {
            return vec![];
        }
        let mut need = vec![];
        // The larger ones go first. The small ones stay as long as there is any room.
        for (s, most) in [(3, 400), (BIG, 400), (1, 1000)] {
            let q = &mut *q;
            let l = &mut q.pictures[s as usize - 1];
            if wait > Duration::from_millis(most) && l.len() > 1 {
                // What has begun is finished, since the browser has a part of it.
                let begun = usize::from(l[0].done > 0);
                for p in l.drain(begun..) {
                    if q.skips.insert((p.from, s)) {
                        need.push((p.from, s));
                    }
                }
            }
        }
        if q.skips.contains(&(from, stream)) && flags & WHOLE == 0 {
            return need;
        }
        q.skips.remove(&(from, stream));
        need.retain(|n| *n != (from, stream));
        q.pictures[stream as usize - 1].push_back(Picture { at: now, from, flags, bytes, done: 0 });
        self.more.notify_all();
        need
    }

    fn skip(&self, from: u8, stream: u8) {
        lock(&self.q).skips.insert((from, stream));
    }

    /// Nothing more from them, because it isn't wanted or they went.
    fn forget(&self, from: u8, stream: Option<u8>) {
        let mut q = lock(&self.q);
        for (i, l) in q.pictures.iter_mut().enumerate() {
            if stream.is_none_or(|s| s as usize == i + 1) {
                l.retain(|p| p.from != from || p.done > 0);
            }
        }
    }

    fn arrived(&self, got: u64, now: Instant) {
        let mut q = lock(&self.q);
        if got <= q.got || got > q.sent {
            return;
        }
        let new = got - q.got;
        q.got = got;
        let mut at = None;
        while q.when.front().is_some_and(|w| w.0 <= got) {
            at = q.when.pop_front();
        }
        let Some((_, at)) = at else { return };
        let took = now - at;
        // It is asked anew now and then, since the way there can become longer.
        if took < q.least.0 || now - q.least.1 > Duration::from_secs(30) {
            q.least = (took, now);
        }
        let queue = took - q.least.0;
        q.acks.push_back((now, got));
        while now - q.acks[0].0 > Duration::from_secs(1) {
            q.acks.pop_front();
        }
        // More if all of it was in use and nothing waited on the way, and less as soon as something does.
        if queue > Duration::from_millis(120) {
            // As much as really goes through in the time of the way and a little more.
            let (since, from) = q.acks[0];
            let time = (now - since).as_secs_f64();
            if time > 0.1 {
                let fits = (got - from) as f64 / time * (q.least.0.as_secs_f64() + 0.06);
                q.window = q.window.min(fits).max(LEAST);
            }
        } else if queue < Duration::from_millis(50) && (q.sent - got + new) as f64 > q.window * 0.7 {
            q.window = (q.window + new as f64 * 0.5).min(4e6);
        }
        self.more.notify_all();
    }

    /// The next thing to send. None when it is over.
    fn next(&self) -> Option<Vec<u8>> {
        let mut q = lock(&self.q);
        loop {
            if q.over && q.talk.is_empty() {
                return None;
            }
            if let Some(b) = q.talk.pop_front() {
                q.talks -= b.len();
                return Some(b);
            }
            if let Some((_, b)) = q.voice.pop_front() {
                return Some(b);
            }
            if ((q.sent - q.got) as f64) < q.window {
                // The small ones, then the screen, then the big ones.
                for s in [1, 3, BIG] {
                    let l = &mut q.pictures[s as usize - 1];
                    let Some(p) = l.front_mut() else { continue };
                    let part = &p.bytes[p.done..(p.done + PART).min(p.bytes.len())];
                    let last = p.done + part.len() == p.bytes.len();
                    let b = [&[2, p.from, s, p.flags, u8::from(p.done == 0) + 2 * u8::from(last)], part].concat();
                    p.done += part.len();
                    if last {
                        l.pop_front();
                    }
                    return Some(b);
                }
            }
            q = self.more.wait_timeout(q, Duration::from_secs(1)).unwrap_or_else(|e| e.into_inner()).0;
        }
    }

    fn write(&self, count: impl Fn(u64)) -> std::io::Result<()> {
        let mut out = &self.socket;
        while let Some(b) = self.next() {
            {
                let mut q = lock(&self.q);
                q.sent += b.len() as u64;
                let sent = q.sent;
                q.when.push_back((sent, Instant::now()));
                q.over |= q.when.len() > 100_000; // they never say what has arrived
            }
            out.write_all(&[ws::head(b.len()), b.clone()].concat())?;
            count(b.len() as u64);
        }
        out.write_all(&[0x88, 0])
    }
}

// ---- who is there ----

struct Member {
    again: Name,
    leads: bool,
    line: Option<Arc<Line>>,
    voices: Vec<Arc<Line>>,
    /// The number of their last voice.
    last: [u8; 12],
    since: Instant,
    wants: HashSet<(u8, u8)>,
    /// The parts of a picture that isn't complete yet.
    parts: [Vec<u8>; 5],
    /// Somebody needs a whole picture, and when they were last asked for one.
    need: [bool; 5],
    asked: [Option<Instant>; 5],
    /// How much they may still send now.
    room: (f64, Instant),
}

struct Room {
    word: Key,
    free: bool,
    whose: Name32,
    count: Count,
    uncounted: AtomicUsize,
    thin: AtomicBool,
    inside: Mutex<Inside>,
}

type Name32 = [u8; 32];

struct Inside {
    people: BTreeMap<u8, Member>,
    /// When somebody was there last.
    used: Instant,
}

impl Inside {
    fn say(&self, to: u8, b: &[u8]) {
        if let Some(l) = self.people.get(&to).and_then(|m| m.line.as_ref()) {
            l.say(b.to_vec());
        }
    }

    /// To those who may know of this person. Whoever waits is known only to those who lead.
    fn tell(&self, about: u8, b: &[u8]) {
        for (n, m) in &self.people {
            if *n != about && *n < WAITING && (about < WAITING || m.leads) {
                self.say(*n, b);
            }
        }
    }

    /// Says to somebody who they are and who else is there.
    fn here(&self, who: u8) {
        let Some(me) = self.people.get(&who) else { return };
        let knows = |n: u8, m: &Member| if who < WAITING { n < WAITING || me.leads } else { m.leads };
        let mut b = vec![0, who];
        for (n, m) in self.people.iter().filter(|(n, m)| **n != who && knows(**n, m)) {
            b.extend([*n, m.line.is_none() as u8]);
        }
        self.say(who, &b);
    }

    /// Asks for a whole picture if one is needed, and once a second at most.
    fn whole(&mut self, from: u8, stream: u8, now: Instant) {
        let Some(m) = self.people.get_mut(&from) else { return };
        let s = stream as usize;
        if m.need[s] && m.asked[s].is_none_or(|t| now - t >= Duration::from_secs(1)) {
            (m.need[s], m.asked[s]) = (false, Some(now));
            self.say(from, &[3, stream, 2]);
        }
    }

    fn need(&mut self, from: u8, stream: u8, now: Instant) {
        if let Some(m) = self.people.get_mut(&from) {
            m.need[stream as usize] = true;
            self.whole(from, stream, now);
        }
    }

    fn is_wanted(&self, from: u8, stream: u8) -> bool {
        self.people.values().any(|m| m.line.is_some() && m.wants.contains(&(from, stream)))
    }

    fn want(&mut self, who: u8, wants: HashSet<(u8, u8)>, now: Instant) {
        let Some(m) = self.people.get(&who) else { return };
        let new: Vec<_> = wants.difference(&m.wants).copied().collect();
        let old: Vec<_> = m.wants.difference(&wants).copied().collect();
        let before: Vec<bool> = new.iter().map(|w| self.is_wanted(w.0, w.1)).collect();
        let m = self.people.get_mut(&who).expect("just seen");
        m.wants = wants;
        if let Some(l) = &m.line {
            new.iter().for_each(|w| l.skip(w.0, w.1));
            old.iter().for_each(|w| l.forget(w.0, Some(w.1)));
        }
        for ((from, stream), was) in new.into_iter().zip(before) {
            if !was {
                self.say(from, &[3, stream, 1]);
            }
            self.need(from, stream, now);
        }
        for (from, stream) in old {
            if !self.is_wanted(from, stream) {
                self.say(from, &[3, stream, 0]);
            }
        }
    }

    /// Takes somebody out for good.
    fn out(&mut self, who: u8, now: Instant) {
        self.want(who, HashSet::new(), now);
        let Some(m) = self.people.remove(&who) else { return };
        m.line.iter().chain(&m.voices).for_each(|l| l.end());
        for (n, m) in &mut self.people {
            m.wants.retain(|w| w.0 != who);
            if let Some(l) = m.line.as_ref().filter(|_| *n < WAITING) {
                l.forget(who, None);
            }
        }
        self.tell(who, &[4, who, 0]);
    }

    fn free_number(&self, seat: bool) -> Option<u8> {
        let numbers = if seat { 0..SEATS as u8 } else { WAITING..WAITING + WAIT_MOST as u8 };
        numbers.into_iter().find(|n| !self.people.contains_key(n))
    }

    /// Somebody who waited gets a seat.
    fn seat(&mut self, who: u8, seat: u8) {
        if who < WAITING || seat as usize >= SEATS || self.people.contains_key(&seat) {
            return;
        }
        let Some(m) = self.people.remove(&who) else { return };
        self.people.insert(seat, m);
        for (n, m) in &self.people {
            if *n < WAITING && *n != seat {
                let b = if m.leads { vec![4, who, 4, seat] } else { vec![4, seat, 1] };
                self.say(*n, &b);
            }
        }
        self.here(seat);
    }
}

impl Room {
    /// Counts for the plan of whoever opened it.
    fn count(&self, bytes: u64) {
        let n = self.uncounted.fetch_add(bytes as usize, Relaxed) + bytes as usize;
        if n < 1 << 20 || self.uncounted.compare_exchange(n, 0, Relaxed, Relaxed).is_err() {
            return;
        }
        let thin = !(self.count)(n as u64);
        if self.thin.swap(thin, Relaxed) != thin {
            let i = lock(&self.inside);
            i.people.keys().for_each(|n| i.say(*n, &[5, if thin { 1 } else { 5 }]));
        }
    }

    /// Something from somebody. None ends their connection.
    fn take(&self, again: &Name, line: &Arc<Line>, b: &[u8], now: Instant) -> Option<()> {
        let (kind, b) = b.split_first()?;
        if *kind == 5 {
            line.arrived(u64::from_be_bytes(b.try_into().ok()?), now);
            return Some(());
        }
        let mut i = lock(&self.inside);
        let i = &mut *i;
        let (&me, m) = i.people.iter_mut().find(|p| p.1.again == *again)?;
        let is = |l: &Arc<Line>| Arc::ptr_eq(l, line);
        if !(m.line.iter().any(is) || m.voices.iter().any(is) && b.first() == Some(&VOICE) && *kind == 2) {
            return None;
        }
        let leads = m.leads;
        match kind {
            1 => {
                let (to, bytes) = b.split_first()?;
                let other = i.people.get(to)?.leads;
                if bytes.len() <= TO_ONE && (leads || other || me < WAITING && *to < WAITING) {
                    i.say(*to, &[&[1, me], bytes].concat());
                }
            }
            2 if me < WAITING => {
                let ([stream @ 0..=WORDS, flags, last], bytes) = b.split_first_chunk::<3>()? else { return None };
                let (stream, flags) = (*stream, *flags);
                m.room.0 = (m.room.0 + RATE * (now - m.room.1).as_secs_f64()).min(3.0 * RATE) - bytes.len() as f64;
                m.room.1 = now;
                let parts = &mut m.parts[stream as usize];
                parts.extend(bytes);
                if parts.len() > PICTURE {
                    return None;
                }
                if *last == 0 {
                    return Some(());
                }
                let whole = std::mem::take(parts);
                if stream == VOICE {
                    let number = whole.first_chunk::<12>()?;
                    if *number <= m.last {
                        return Some(());
                    }
                    m.last = *number;
                }
                let words = stream == VOICE || stream == WORDS;
                if m.room.0 < 0.0 || !words && self.thin.load(Relaxed) {
                    m.need[stream as usize] = true;
                    return Some(());
                }
                if words {
                    let b = [&[2, me, stream, flags, 3], &whole[..]].concat();
                    for (n, m) in i.people.iter().filter(|(n, _)| **n < WAITING && **n != me) {
                        match &m.line {
                            Some(l) if stream == VOICE && m.voices.is_empty() => l.voice(b.clone(), now),
                            _ if stream == VOICE => m.voices.iter().for_each(|l| l.voice(b.clone(), now)),
                            _ => i.say(*n, &b),
                        }
                    }
                    return Some(());
                }
                if flags & WHOLE != 0 {
                    m.need[stream as usize] = false;
                }
                let (whole, mut need): (Arc<[u8]>, _) = (whole.into(), vec![]);
                for m in i.people.values().filter(|m| m.wants.contains(&(me, stream))) {
                    if let Some(l) = &m.line {
                        need.extend(l.picture(me, stream, flags, whole.clone(), now));
                    }
                }
                need.into_iter().for_each(|(from, stream)| i.need(from, stream, now));
                i.whole(me, stream, now);
            }
            3 if me < WAITING && b.len() <= 6 * SEATS => {
                let is = |w: &(u8, u8)| w.0 != me && (1..=3).contains(&w.1) && (w.0 as usize) < SEATS;
                let wants = b.as_chunks().0.iter().map(|w: &[u8; 2]| (w[0], w[1])).filter(is).collect();
                i.want(me, wants, now);
            }
            4 if leads => match *b {
                [who, 255] if who != me => {
                    i.say(who, &[5, 2]);
                    i.out(who, now);
                }
                [who, seat] => i.seat(who, seat),
                _ => return None,
            },
            6 => {
                let &[from, stream @ 1..=3] = b else { return None };
                if m.wants.contains(&(from, stream)) {
                    line.skip(from, stream);
                    i.need(from, stream, now);
                }
            }
            7 => {
                i.out(me, now);
                return None;
            }
            8 if sha256(b) == self.word && me < WAITING => {
                m.leads = true;
                i.here(me);
            }
            1..=8 => {} // it came too late, or they may not
            _ => return None,
        }
        Some(())
    }
}

// ---- all meetings ----

/// Every meeting of a server.
#[derive(Default)]
pub struct Rooms {
    rooms: Mutex<HashMap<Name, Arc<Room>>>,
    guests: Mutex<HashMap<IpAddr, (Instant, u32)>>,
    open: AtomicUsize,
    /// Those that open by themselves as soon as somebody comes.
    kept: Mutex<HashMap<Name, Kept>>,
}

/// A meeting that anybody with the link can begin, also when whoever made it isn't there.
#[derive(Clone)]
pub struct Kept {
    pub whose: Name32,
    pub word: Key,
    pub count: Count,
    /// Whether whoever made it may hold meetings now.
    pub may: Arc<dyn Fn() -> bool + Send + Sync>,
}

impl Rooms {
    pub fn keep(&self, name: Name, k: Kept) {
        lock(&self.kept).insert(name, k);
    }

    pub fn let_go(&self, name: &Name) {
        lock(&self.kept).remove(name);
    }

    fn find(&self, name: &Name) -> Option<Arc<Room>> {
        if let Some(r) = lock(&self.rooms).get(name) {
            return Some(r.clone());
        }
        let k = lock(&self.kept).get(name).cloned()?;
        ((k.may)() && self.open(k.whose, *name, k.word, true, k.count)).then(|| lock(&self.rooms).get(name).cloned())?
    }

    /// Opens a meeting for somebody who has a place here, or changes nothing if it is open. `word` is the hash of what those show who
    /// lead it. False if they have two already, or somebody else has it.
    pub fn open(&self, whose: Name32, name: Name, word: Key, free: bool, count: Count) -> bool {
        let mut all = lock(&self.rooms);
        all.retain(|_, r| lock(&r.inside).used.elapsed() < EMPTY);
        if let Some(r) = all.get(&name) {
            return r.word == word && r.free == free;
        }
        let mine: Vec<_> = all.iter().filter(|r| r.1.whose == whose).map(|r| *r.0).collect();
        if mine.len() >= 2 {
            // One that nobody is in makes room for this one.
            let Some(empty) = mine.into_iter().find(|n| lock(&all[n].inside).people.is_empty()) else { return false };
            all.remove(&empty);
        }
        let inside = Mutex::new(Inside { people: BTreeMap::new(), used: Instant::now() });
        let (uncounted, thin) = (AtomicUsize::new(0), AtomicBool::new(!count(0)));
        all.insert(name, Arc::new(Room { word, free, whose, count, uncounted, thin, inside }));
        true
    }

    fn may_come(&self, from: IpAddr) -> bool {
        let (now, mut g) = (Instant::now(), lock(&self.guests));
        g.retain(|_, (t, _)| now - *t < Duration::from_secs(60));
        let n = &mut g.entry(from).or_insert((now, 0)).1;
        *n += 1;
        *n <= 180 // a whole office can have one address, and everybody comes with three connections
    }

    /// Once a second: whoever didn't come back is out.
    fn tidy(&self) {
        let rooms: Vec<_> = lock(&self.rooms).values().cloned().collect();
        let now = Instant::now();
        for r in rooms {
            let mut i = lock(&r.inside);
            let gone = |m: &Member| m.line.is_none() && now - m.since > KEPT;
            let gone: Vec<u8> = i.people.iter().filter(|p| gone(p.1)).map(|p| *p.0).collect();
            gone.into_iter().for_each(|n| i.out(n, now));
            if !i.people.is_empty() {
                i.used = now;
            }
        }
    }

    /// Somebody at the door of a meeting. Gives the room, or says why not.
    fn enter(&self, hello: &[u8], line: &Arc<Line>) -> Option<(Arc<Room>, Name)> {
        let (head, word) = hello.split_first_chunk::<33>().filter(|h| h.0[0] == 0)?;
        let (name, again): (Name, Name) = (head[1..17].try_into().ok()?, head[17..].try_into().ok()?);
        let Some(room) = self.find(&name) else {
            line.say(vec![5, 4]);
            return None;
        };
        let (leads, now) = (word.len() == 32 && sha256(word) == room.word, Instant::now());
        let mut i = lock(&room.inside);
        let back = i.people.iter().find(|p| p.1.again == again).map(|p| *p.0);
        let who = match back {
            Some(n) => {
                let m = i.people.get_mut(&n).expect("just seen");
                m.leads |= leads;
                m.wants.clear();
                m.parts = Default::default();
                m.voices.drain(..).for_each(|l| l.end());
                if let Some(old) = m.line.replace(line.clone()) {
                    old.end();
                }
                i.tell(n, &[4, n, 3]);
                n
            }
            None => {
                let Some(n) = i.free_number(room.free || leads) else {
                    line.say(vec![5, 3]);
                    return None;
                };
                let (wants, parts, need, asked) = Default::default();
                let (line, room) = (Some(line.clone()), (3.0 * RATE, now));
                let (voices, last) = Default::default();
                let since = now;
                i.people.insert(n, Member { again, leads, line, voices, last, since, wants, parts, need, asked, room });
                i.tell(n, &[4, n, 1]);
                n
            }
        };
        i.used = now;
        i.here(who);
        if room.thin.load(Relaxed) {
            i.say(who, &[5, 1]);
        }
        drop(i);
        Some((room, again))
    }

    /// One of somebody's connections for voice.
    fn enter_voice(&self, hello: &[u8], line: &Arc<Line>) -> Option<(Arc<Room>, Name)> {
        let hello: &[u8; 33] = hello.try_into().ok().filter(|h: &&[u8; 33]| h[0] == 10)?;
        let (name, again): (Name, Name) = (hello[1..17].try_into().ok()?, hello[17..].try_into().ok()?);
        let room = lock(&self.rooms).get(&name).cloned()?;
        let mut i = lock(&room.inside);
        let m = i.people.values_mut().find(|m| m.again == again && m.line.is_some())?;
        if m.voices.len() == VOICES {
            m.voices.remove(0).end();
        }
        m.voices.push(line.clone());
        drop(i);
        Some((room, again))
    }

    /// A browser whose WebSocket is open. Returns when it is over.
    pub fn talk(&self, s: TcpStream, r: &mut BufReader<TcpStream>) -> std::io::Result<()> {
        s.set_read_timeout(Some(SILENT))?;
        s.set_write_timeout(Some(SILENT))?;
        s.set_nodelay(true)?;
        let Some(hello) = ws::read(r, 65)? else { return Ok(()) };
        let line = Arc::new(Line::new(s));
        let voice = hello.first() == Some(&10);
        let entered = if voice { self.enter_voice(&hello, &line) } else { self.enter(&hello, &line) };
        let Some((room, again)) = entered else {
            line.end();
            return line.write(|_| {});
        };
        std::thread::scope(|t| {
            t.spawn(|| {
                let _ = line.write(|n| room.count(n));
                line.end();
                let _ = line.socket.shutdown(Shutdown::Both);
            });
            let (mut came, mut told) = (0u64, Instant::now());
            while let Ok(Some(b)) = ws::read(r, 64 * 1024 + 8) {
                came += b.len() as u64;
                if !voice && told.elapsed() > Duration::from_millis(50) {
                    told = Instant::now();
                    line.say([&[6], &came.to_be_bytes()[..]].concat());
                }
                if room.take(&again, &line, &b, Instant::now()).is_none() {
                    break;
                }
            }
            line.end();
        });
        // The seat stays for a while, if it is still this one's.
        let mut i = lock(&room.inside);
        i.people.values_mut().for_each(|m| m.voices.retain(|l| !Arc::ptr_eq(l, &line)));
        let me = i.people.iter().find(|p| p.1.line.as_ref().is_some_and(|l| Arc::ptr_eq(l, &line))).map(|p| *p.0);
        if let Some(me) = me {
            i.want(me, HashSet::new(), Instant::now());
            let m = i.people.get_mut(&me).expect("just seen");
            (m.line, m.since) = (None, Instant::now());
            i.tell(me, &[4, me, 2]);
        }
        Ok(())
    }
}

/// Serves meetings to browsers, and the page for them. It belongs behind a program that has a certificate, and that says in `X-Forwarded-For` who asks.
pub fn serve(listener: TcpListener, rooms: Arc<Rooms>, page: crate::server::Page) {
    let clock = rooms.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        clock.tidy();
    });
    for s in listener.incoming() {
        let Ok(s) = s else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        if rooms.open.fetch_add(1, Relaxed) >= AT_ONCE {
            rooms.open.fetch_sub(1, Relaxed);
            continue;
        }
        let (rooms, page) = (rooms.clone(), page.clone());
        std::thread::spawn(move || {
            let _ = one(s, &rooms, &page);
            rooms.open.fetch_sub(1, Relaxed);
        });
    }
}

fn one(s: TcpStream, rooms: &Rooms, page: &crate::server::Page) -> std::io::Result<()> {
    s.set_read_timeout(Some(SILENT))?;
    s.set_write_timeout(Some(SILENT))?;
    let (mut out, mut from) = (s.try_clone()?, s.peer_addr()?.ip());
    let mut r = BufReader::new(s);
    loop {
        let first = crate::server::read_line(&mut r)?;
        if first.is_empty() {
            return Ok(());
        }
        let Some(head) = crate::server::read_head(&mut r)? else { return Ok(()) };
        if let Some(f) = head.forwarded.as_ref().filter(|_| from.is_loopback()).and_then(|f| f.parse().ok()) {
            from = f;
        }
        let words: Vec<&str> = first.split(' ').collect();
        let ["GET", path, "HTTP/1.1"] = words[..] else { return Ok(()) };
        if path == "/meet/line" {
            // From whichever page: the one inside of Drive isn't from here. Whoever comes has to know the room, and nothing hangs on a cookie.
            let Some(key) = head.socket.as_ref() else { return Ok(()) };
            if !rooms.may_come(from) {
                return out.write_all(b"HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\n\r\n");
            }
            out.write_all(ws::welcome(key).as_bytes())?;
            return rooms.talk(out, &mut r);
        }
        match page(path.split('?').next().unwrap_or_default()) {
            Some(g) => crate::server::give(&mut out, &g)?,
            None => crate::server::answer(&mut out, "404 Not Found", b"there is nothing here")?,
        }
    }
}
