//! The loop. It puts a block at random times and reads in between, whether or not anybody writes anything.

use crate::keep::Folder;
use crate::random;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use suite_core::host::Host;
use suite_core::Fail;
use suite_host::guard;
use suite_messages::phone::{Phone, Problem};
use suite_messages::turn::{Keep, Turn};

#[derive(Default, Clone)]
pub struct Line {
    /// The last turn went well.
    pub good: bool,
    pub trouble: String,
    /// For how many turns.
    pub turns: u64,
}

pub struct Shared {
    pub phone: Mutex<Phone>,
    pub keep: Folder,
    pub line: Mutex<Line>,
    pub stop: Mutex<bool>,
    pub wake: Condvar,
    /// Something about the phone may have changed.
    pub news: Condvar,
    pub rest: Rest,
}

/// For a phone that nobody looks at. The loop then stands still as soon as nothing is left to do, until somebody calls for one more turn. Without
/// this it would keep the processor and the network busy whenever another app has woken the phone.
#[derive(Default)]
pub struct Rest {
    asleep: AtomicBool,
    /// A turn is asked for.
    asked: AtomicBool,
    /// The loop stands still.
    is: AtomicBool,
    /// Since when nobody looks.
    since: Mutex<Option<Instant>>,
}

/// After the last look the loop goes on for so many blocks, whether or not there is something to say. If only those went on who have just written
/// something, the host could see it.
const LAST: f64 = 10.0;
/// The longest rest. The one who wakes the phone usually asks before that.
const REST: Duration = Duration::from_secs(900);

/// Seconds since 1970, by this computer's clock.
pub fn clock() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// The same in milliseconds.
pub fn clock_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// The time to the next block. It is drawn so that nobody can tell from the last ones when the next one comes, and it
/// is `mean` on average.
fn pause(mean: f64) -> Duration {
    let mut b = [0; 8];
    random(&mut b);
    let u = (u64::from_be_bytes(b) >> 11) as f64 / (1u64 << 53) as f64;
    Duration::from_secs_f64((-(1.0 - u).ln() * mean).min(mean * 10.0))
}

impl Shared {
    fn sleep(&self, d: Duration) -> bool {
        let g = self.stop.lock().unwrap_or_else(|e| e.into_inner());
        let still = |s: &mut bool| !*s && !self.rest.asked.load(Ordering::Relaxed);
        let (g, _) = self.wake.wait_timeout_while(g, d, still).unwrap_or_else(|e| e.into_inner());
        self.rest.is.store(false, Ordering::Relaxed);
        self.rest.asked.store(false, Ordering::Relaxed);
        *g
    }

    /// Whether nobody looks at this phone now.
    pub fn asleep(&self, is: bool) {
        if !self.rest.asleep.swap(is, Ordering::Relaxed) && is {
            *self.rest.since.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
        }
        if !is {
            self.turn();
        }
    }

    pub fn is_asleep(&self) -> bool {
        self.rest.asleep.load(Ordering::Relaxed)
    }

    /// One turn now, and more if there is something to do.
    pub fn turn(&self) {
        let g = self.stop.lock().unwrap_or_else(|e| e.into_inner());
        self.rest.asked.store(true, Ordering::Relaxed);
        self.rest.is.store(false, Ordering::Relaxed);
        drop(g);
        self.wake.notify_all();
    }

    /// Waits until all is done, or the time is over.
    pub fn rested(&self, most: Duration) -> bool {
        let busy = |_: &mut Phone| !self.rest.is.load(Ordering::Relaxed);
        let p = self.phone.lock().unwrap_or_else(|e| e.into_inner());
        drop(self.news.wait_timeout_while(p, most, busy).unwrap_or_else(|e| e.into_inner()));
        self.rest.is.load(Ordering::Relaxed)
    }

    /// Changes the phone's state, and gives an answer only when that is written down.
    pub fn change<T>(&self, f: impl FnOnce(&mut Phone, u64) -> Result<T, Problem>) -> Result<T, String> {
        let mut p = self.phone.lock().unwrap_or_else(|e| e.into_inner());
        let out = f(&mut p, clock()).map_err(|p| p.to_string())?;
        let c = p.changes();
        if !c.is_empty() {
            if let Err(e) = self.keep.write(&c) {
                p.not_written(c);
                return Err(format!("This couldn't be written down. {e}"));
            }
        }
        drop(p);
        self.news.notify_all();
        Ok(out)
    }

    /// What time does to the notes to oneself. It writes only if there is something to write.
    pub fn alone(&self) {
        let mut p = self.phone.lock().unwrap_or_else(|e| e.into_inner());
        p.tick_alone(clock(), &mut random);
        let c = p.changes();
        if !c.is_empty() && suite_messages::turn::Keep::write(&self.keep, &c).is_err() {
            p.not_written(c);
        }
    }

    /// Until `stop` is set. `after` is done after each turn.
    pub fn run(self: &Arc<Shared>, host: &dyn Host, after: &dyn Fn()) {
        let mean = self.phone.lock().unwrap_or_else(|e| e.into_inner()).pace().max(1) as f64;
        // Reading more often than writing gives nothing away, since everybody reads all of it at this rhythm.
        let rest = Duration::from_secs_f64((mean / 2.0).min(5.0));
        let (mut put, mut wait) = (Instant::now() + pause(mean), Duration::from_secs(1));
        loop {
            let turn = Turn { phone: &self.phone, keep: &self.keep, host, clock: Some(clock()) };
            let r = (|| {
                if Instant::now() >= put {
                    put = Instant::now() + pause(mean);
                    turn.put(&mut random)?;
                }
                // During a call files go slowly, and the messages don't wait for more than one piece of them.
                for _ in 0..if guard::is_paced() { 1 } else { 8 } {
                    if !turn.pieces(&mut random)? {
                        break;
                    }
                }
                turn.read(&mut random)
            })();
            let mut l = self.line.lock().unwrap_or_else(|e| e.into_inner());
            let was = l.good;
            l.good = r.is_ok();
            l.turns += 1;
            let mut next = rest.min(put.saturating_duration_since(Instant::now()));
            match r {
                Ok(_) => wait = Duration::from_secs(1),
                Err(e) => {
                    l.trouble = match &e {
                        Fail::Host(s) | Fail::Away(s) => s.clone(),
                        e => e.to_string(),
                    };
                    next = wait;
                    wait = (wait * 2).min(Duration::from_secs(if self.is_asleep() { 300 } else { 30 }));
                }
            }
            let (changed, good) = (was != l.good, l.good);
            drop(l);
            let mut p = self.phone.lock().unwrap_or_else(|e| e.into_inner());
            if changed {
                p.version += 1;
            }
            // A round goes on without a host and without its page. Its end is written down with the next change if that fails now.
            p.rounds_over(clock(), clock_ms(), false);
            p.tick_alone(clock(), &mut random);
            let _ = turn.save(&mut p);
            let long = Duration::from_secs_f64((mean * LAST).min(40.0));
            let since = *self.rest.since.lock().unwrap_or_else(|e| e.into_inner());
            let enough = since.is_none_or(|s| s.elapsed() > long);
            if good && enough && self.is_asleep() && !p.is_busy(clock()) && !self.rest.asked.load(Ordering::Relaxed) {
                self.rest.is.store(true, Ordering::Relaxed);
                next = REST;
            }
            drop(p);
            self.news.notify_all();
            after();
            if self.sleep(next) {
                return;
            }
        }
    }
}
