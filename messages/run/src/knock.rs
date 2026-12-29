//! Rings for messages as soon as one is written, so that it reaches a phone that sleeps. `suite_messages::knock` says when and with what.
//! It has a connection of its own, so a call never waits for a message.

use crate::random;
use crate::runner::{clock, Shared};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;
use std::time::Duration;
use suite_core::tunnel::Way;
use suite_host::calls as desk;
use suite_host::guard::Line;

/// The longest it stands still. What changes wakes it before that.
const REST: u64 = 3600;

#[derive(Default)]
pub struct Knocks {
    over: AtomicBool,
}

impl Knocks {
    pub fn run(self: &Arc<Knocks>, shared: &Arc<Shared>, way: &Way) {
        let (me, s, line) = (self.clone(), shared.clone(), Line::new(way.clone(), Duration::from_secs(6)));
        std::thread::spawn(move || {
            let _ = s.change(|p, now| {
                p.wake_knocks(now);
                Ok(())
            });
            loop {
                let p = s.phone.lock().unwrap_or_else(|e| e.into_inner());
                if me.over.load(Relaxed) {
                    return;
                }
                let wait = p.next_knock().map_or(REST, |t| t.saturating_sub(clock()).min(REST));
                if wait > 0 {
                    drop(s.news.wait_timeout(p, Duration::from_secs(wait)).unwrap_or_else(|e| e.into_inner()));
                    continue;
                }
                drop(p);
                // Nothing goes out before the keys it has used are written down as used.
                let Ok(Some((n, block))) = s.change(|p, now| Ok(p.knock(now, &mut random))) else {
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                };
                let well = desk::ring(&line, &block).is_ok();
                s.phone.lock().unwrap_or_else(|e| e.into_inner()).knocked(n, well, clock());
                // The host lets nobody ring more often over one connection.
                if s.phone.lock().unwrap_or_else(|e| e.into_inner()).next_knock().is_some() {
                    std::thread::sleep(desk::EACH);
                }
            }
        });
    }

    pub fn close(&self, shared: &Shared) {
        let p = shared.phone.lock().unwrap_or_else(|e| e.into_inner());
        self.over.store(true, Relaxed);
        drop(p);
        shared.news.notify_all();
    }
}
