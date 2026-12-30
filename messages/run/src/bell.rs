//! Waits for the host to ring, on a connection of its own. A phone that sleeps is woken by what comes in on it, so this sends as little as
//! the network allows (`nap`), and finds out by itself when the connection has died without a word.
//!
//! A phone's own clocks stand still while it sleeps. So nothing here relies on being woken by the time: the host answers after an agreed time,
//! and if it doesn't, the phone's alarm calls `check`.

use crate::json::object;
use crate::nap::{Name, Naps, STEPS};
use crate::runner::clock as wall;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;
use suite_core::tunnel::Way;
use suite_host::calls as desk;
use suite_host::guard::Line;

/// The answer may take this much longer before the connection counts as dead, in seconds.
const LATE: u64 = 25;
/// The longest pause before the next try, in seconds, for a phone in the hand and for one that lies there.
const PAUSE: u64 = 30;
const LONG_PAUSE: u64 = 300;

/// Seconds that have passed, also while the computer slept.
fn clock() -> u64 {
    millis() / 1000
}

/// The same in milliseconds.
pub fn millis() -> u64 {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        use std::ffi::{c_int, c_long};
        #[repr(C)]
        struct Time(c_long, c_long);
        extern "C" {
            fn clock_gettime(clock: c_int, to: *mut Time) -> c_int;
        }
        const BOOTTIME: c_int = 7;
        let mut t = Time(0, 0);
        // SAFETY: the system writes the two numbers, and there is room for them.
        if unsafe { clock_gettime(BOOTTIME, &raw mut t) } == 0 {
            return t.0 as u64 * 1000 + t.1 as u64 / 1_000_000;
        }
    }
    crate::runner::clock_ms()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Cut {
    No,
    /// The answer was due long ago.
    Late,
    /// The phone is in another network.
    Moved,
}

/// For so many seconds the connection isn't given up after the answer was due.
const PAST: u64 = 20;

/// `PAST` stands still while the processor of a phone does, and then only `check` finds out that a connection has died. The processor of an emulator
/// never stops, so a test there says that it does.
#[cfg(feature = "faults")]
pub static STOPPED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn past() -> u64 {
    #[cfg(feature = "faults")]
    if STOPPED.load(std::sync::atomic::Ordering::Relaxed) {
        return 600;
    }
    PAST
}

/// A second connection, to see whether it can be quiet for longer.
struct Trial {
    line: Arc<Line>,
    asked: u64,
    nap: u16,
}

struct Inner {
    over: bool,
    /// Goes up whenever the host has a new question, or doesn't answer.
    version: u64,
    hears: bool,
    /// How often it was without the host. Afterward there may be something to read.
    gaps: u64,
    asked: u64,
    nap: u16,
    trouble: String,
    tries: u32,
    again: u64,
    /// Doesn't pause any longer.
    go: bool,
    cut: Cut,
    /// The connection was lost after this time. If the host turns out to be there, it was the network.
    suspect: Option<(Name, u16)>,
    place: Name,
    naps: Naps,
    trial: Option<Trial>,
    /// The host is from before the long times.
    short: bool,
    asleep: bool,
}

pub struct Bell {
    way: Way,
    /// Only `run` opens it and asks over it. Everybody else can only cut it, and says why in `Inner::cut`.
    line: Line,
    inner: Mutex<Inner>,
    news: Condvar,
    go: Condvar,
    /// Writes down what is known about networks.
    keep: Box<dyn Fn(Vec<u8>) + Send + Sync>,
    late: u64,
}

impl Bell {
    pub fn new(way: Way, naps: &[u8], keep: Box<dyn Fn(Vec<u8>) + Send + Sync>) -> Bell {
        Bell::quick(way, naps, keep, STEPS, LATE)
    }

    /// The same with other times, to try it.
    pub fn quick(way: Way, naps: &[u8], keep: Box<dyn Fn(Vec<u8>) + Send + Sync>, steps: [u16; 4], late: u64) -> Bell {
        let inner = Inner {
            over: false,
            version: 0,
            hears: false,
            gaps: 0,
            asked: 0,
            nap: 0,
            trouble: String::new(),
            tries: 0,
            again: 0,
            go: false,
            cut: Cut::No,
            suspect: None,
            place: Name::default(),
            naps: Naps::read(naps, steps),
            trial: None,
            short: false,
            asleep: false,
        };
        let line = Line::new(way.clone(), Duration::from_secs(60));
        Bell { way, line, inner: Mutex::new(inner), news: Condvar::new(), go: Condvar::new(), keep, late }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn tell(&self, i: &mut Inner) {
        i.version += 1;
        self.news.notify_all();
    }

    /// The host has the question, so it is there.
    fn hears(&self) {
        let mut i = self.lock();
        if i.cut == Cut::Moved {
            // The phone has moved while this connection was being made, so it may still be in the old network.
            return self.line.cut();
        }
        i.cut = Cut::No;
        (i.hears, i.asked, i.tries) = (true, clock(), 0);
        i.trouble.clear();
        if let Some((place, nap)) = i.suspect.take() {
            i.naps.lost(place, nap, wall());
            (self.keep)(i.naps.write());
        }
        self.tell(&mut i);
    }

    /// Until it is closed. `heard` gets what rang.
    pub fn run(self: &Arc<Bell>, heard: &dyn Fn(Vec<Vec<u8>>)) {
        let mut since = 0;
        loop {
            let nap = {
                let mut i = self.lock();
                if i.over {
                    return;
                }
                let place = i.place;
                let most = if i.short { desk::SHORT } else { u16::MAX };
                (i.cut, i.go) = (Cut::No, false);
                i.nap = i.naps.known(place).min(most);
                i.nap
            };
            let got = desk::wait(&self.line, since, nap, past(), || self.hears());
            let e = match got {
                Ok((last, blocks)) => {
                    since = last;
                    // It was alive just now, so `check` doesn't take it for dead while this looks at what rang.
                    self.lock().asked = clock();
                    heard(blocks);
                    self.try_longer(since);
                    continue;
                }
                Err(e) => e.to_string(),
            };
            let mut i = self.lock();
            if i.hears && nap > desk::SHORT && e.contains("makes no sense") {
                i.short = true;
                continue;
            }
            let late = i.hears && i.cut != Cut::Moved && (i.cut == Cut::Late || clock() >= i.asked + u64::from(nap));
            if late {
                i.suspect = Some((i.place, nap));
            }
            i.gaps += u64::from(i.hears);
            i.hears = false;
            if i.over || late || i.cut == Cut::Moved {
                continue;
            }
            i.trouble = e;
            i.tries += 1;
            let pause = (1 << (i.tries - 1).min(9)).min(if i.asleep { LONG_PAUSE } else { PAUSE });
            i.again = clock() + pause;
            self.tell(&mut i);
            let still = |i: &mut Inner| !i.go && !i.over;
            drop(self.go.wait_timeout_while(i, Duration::from_secs(pause), still).unwrap_or_else(|e| e.into_inner()));
        }
    }

    /// Lets another connection be quiet for longer than this one, if it isn't known yet whether that works here.
    fn try_longer(self: &Arc<Bell>, since: u64) {
        let mut i = self.lock();
        if let Some(t) = &i.trial {
            if clock() > t.asked + u64::from(t.nap) + self.late {
                t.line.cut();
            }
            return;
        }
        let place = i.place;
        let Some(nap) = i.naps.better(place, wall()).filter(|_| !i.short && !i.over) else { return };
        let line = Arc::new(Line::new(self.way.clone(), Duration::from_secs(60)));
        i.trial = Some(Trial { line: line.clone(), asked: clock(), nap });
        drop(i);
        let bell = self.clone();
        std::thread::spawn(move || {
            let mut since = since;
            loop {
                let mut asked = None;
                let got = desk::wait(&line, since, nap, PAST, || {
                    asked = Some(clock());
                    bell.lock()
                        .trial
                        .iter_mut()
                        .filter(|t| Arc::ptr_eq(&t.line, &line))
                        .for_each(|t| t.asked = clock());
                });
                let quiet = asked.map_or(0, |a| clock() - a);
                let mut i = bell.lock();
                // After the phone has moved, this says nothing.
                if !i.trial.as_ref().is_some_and(|t| Arc::ptr_eq(&t.line, &line)) {
                    return;
                }
                match got {
                    // Somebody rang in between.
                    Ok((last, _)) if quiet + 2 < u64::from(nap) => {
                        since = last;
                        continue;
                    }
                    Ok(_) => i.naps.lasted(place, nap),
                    Err(_) if quiet > u64::from(i.naps.known(place)) => i.naps.lost(place, nap, wall()),
                    Err(_) => {}
                }
                (bell.keep)(i.naps.write());
                i.trial = None;
                return;
            }
        });
    }

    /// The phone is in this network now. The connections were in the old one.
    pub fn moved(&self, place: Name) {
        let mut i = self.lock();
        (i.place, i.cut, i.go) = (place, Cut::Moved, true);
        if let Some(t) = i.trial.take() {
            t.line.cut();
        }
        self.line.cut();
        self.go.notify_all();
    }

    /// Looks whether the answer is overdue, or tries again now. Something outside calls this, which wakes the phone if it has to.
    pub fn check(&self) {
        let mut i = self.lock();
        if !i.hears {
            i.go = true;
            self.go.notify_all();
        } else if i.cut != Cut::Moved && clock() > i.asked + u64::from(i.nap) + self.late {
            // After the phone has moved, the connection is cut already, and how long it was quiet says nothing about the new network.
            i.cut = Cut::Late;
            self.line.cut();
        }
    }

    pub fn asleep(&self, is: bool) {
        self.lock().asleep = is;
    }

    pub fn close(&self) {
        let mut i = self.lock();
        i.over = true;
        if let Some(t) = i.trial.take() {
            t.line.cut();
        }
        self.line.cut();
        self.go.notify_all();
        self.tell(&mut i);
    }

    /// Whether the host can ring here, when it answers next if nobody rings, and otherwise when this tries again. Waits until something
    /// changes, or the time is over.
    pub fn show(&self, version: u64, most: Duration) -> String {
        let same = |i: &mut Inner| i.version == version && !i.over;
        let i = self.news.wait_timeout_while(self.lock(), most, same).unwrap_or_else(|e| e.into_inner()).0;
        let now = clock();
        object(|j| {
            j.num("version", i.version);
            j.flag("hears", i.hears);
            j.num("gaps", i.gaps);
            j.num("nap", i.nap);
            // From then on `check` says that it is overdue.
            j.num("due", (i.asked + u64::from(i.nap) + self.late + 1).saturating_sub(now));
            j.num("tries", i.tries);
            j.num("again", i.again.saturating_sub(now));
            j.put("trouble", &i.trouble);
        })
    }
}
