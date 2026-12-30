//! What a server needs that takes people who have bought a plan. The shop is a program of its own, Till, on the same computer.
//!
//! The server has a file `plans` in its folder with these lines.
//!
//! ```text
//!     till http://127.0.0.1:7600      where the shop is
//!     word ...                        what the two of them know, `redeem` in the shop's settings
//!     page https://pay.example.org    where customers find it
//!     gb 200                          what each may store
//!     places 27                       how many there can be
//! ```
//!
//! Once a minute it gets the list of all orders and gives it to whoever asks, always the whole of it. It never learns which one somebody was looking
//! for. The code that a program brings then says that it was paid for, and not by whom.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use suite_core::letters::letters;
use suite_core::plan::Code;
use suite_core::{Fail, Result};

const PATIENCE: Duration = Duration::from_secs(20);
const EVERY: Duration = Duration::from_secs(60);
/// A list from before that is still better than none, if the shop is being started again.
const STALE: Duration = Duration::from_secs(3600);
const MOST: u64 = 16 << 20;

pub struct Till {
    at: String,
    word: String,
    pub page: String,
    pub limit: u64,
    pub places: usize,
    list: Mutex<Option<(Instant, Vec<u8>)>>,
    /// One code at a time.
    code: Mutex<()>,
}

/// What a code was good for.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Worth {
    Months(u32),
    /// The first days, as long as the payment isn't in a block.
    Days(u32),
}

fn away() -> Fail {
    Fail::Host("can't reach the shop at the moment, so your code wasn't used. Drive tries it again".into())
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Till {
    /// None if this server sells nothing.
    pub fn open(folder: &Path) -> Result<Option<Till>> {
        let file = folder.join("plans");
        let text = match std::fs::read_to_string(&file) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            r => r?,
        };
        let get = |name: &str| {
            let line = text.lines().find_map(|l| l.trim().strip_prefix(name)?.strip_prefix(' ').map(str::trim));
            line.filter(|v| !v.is_empty())
                .ok_or_else(|| Fail::Disk(format!("{} has no line for `{name}`", file.display())))
        };
        let number = |name: &str| -> Result<u64> {
            get(name)?.parse().map_err(|_| Fail::Disk(format!("`{name}` in {} isn't a number", file.display())))
        };
        let at = get("till")?.strip_prefix("http://").map(|a| a.trim_end_matches('/').to_string());
        let near = |a: &String| a.starts_with("127.0.0.1:") || a.starts_with("[::1]:");
        // Nothing protects this connection, so it doesn't leave the computer.
        let at = at
            .filter(near)
            .ok_or_else(|| Fail::Disk("the shop has to be on this computer, at http://127.0.0.1:...".into()))?;
        Ok(Some(Till {
            at,
            word: get("word")?.into(),
            page: get("page")?.trim_end_matches('/').into(),
            limit: number("gb")? * 1_000_000_000,
            places: number("places")? as usize,
            list: Mutex::new(None),
            code: Mutex::new(()),
        }))
    }

    /// The status and the body.
    fn ask(&self, line: &str, body: &str) -> std::io::Result<(u16, Vec<u8>)> {
        let mut s = TcpStream::connect(&self.at)?;
        s.set_read_timeout(Some(PATIENCE))?;
        s.set_write_timeout(Some(PATIENCE))?;
        let kind = "Content-Type: application/json";
        write!(
            s,
            "{line} HTTP/1.0\r\nHost: {}\r\nAuthorization: Bearer {}\r\n{kind}\r\nContent-Length: {}\r\n\r\n{body}",
            self.at,
            self.word,
            body.len()
        )?;
        let mut all = vec![];
        s.take(MOST).read_to_end(&mut all)?;
        let odd = || std::io::Error::other("that wasn't an answer");
        let end = all.windows(4).position(|w| w == b"\r\n\r\n").ok_or_else(odd)?;
        let head = String::from_utf8_lossy(&all[..end]).into_owned();
        let status = head.split(' ').nth(1).and_then(|s| s.parse().ok()).ok_or_else(odd)?;
        let length = head.lines().find_map(|l| {
            let (name, value) = l.split_once(':')?;
            name.eq_ignore_ascii_case("content-length").then(|| value.trim().parse::<usize>().ok())?
        });
        let body = all.split_off(end + 4);
        match length.is_some_and(|n| n != body.len()) {
            true => Err(odd()),
            false => Ok((status, body)),
        }
    }

    /// The list, at most a minute old. `in_use` is how many places there are, so the shop knows how many it can sell.
    pub fn list(&self, in_use: usize) -> Result<Vec<u8>> {
        let mut l = lock(&self.list);
        if let Some((_, b)) = l.as_ref().filter(|(at, _)| at.elapsed() < EVERY) {
            return Ok(b.clone());
        }
        match self.ask(&format!("GET /list?as=bytes&in_use={in_use}"), "") {
            Ok((200, b)) => {
                *l = Some((Instant::now(), b.clone()));
                Ok(b)
            }
            _ => {
                let old = l.as_ref().filter(|(at, _)| at.elapsed() < STALE).map(|(_, b)| b.clone());
                old.ok_or_else(|| Fail::Host("can't reach the shop at the moment. Drive tries it again".into()))
            }
        }
    }

    /// Uses a code up. The same one with the same `whose` gets the same answer again, so this can be repeated if it was cut off.
    pub fn redeem(&self, code: &Code, whose: &str) -> Result<Worth> {
        let _alone = lock(&self.code);
        let body = format!("{{\"code\": \"{}\", \"ref\": \"{whose}\"}}", letters("pay", code));
        let (status, b) = self.ask("POST /redeem", &body).map_err(|_| away())?;
        let text = String::from_utf8_lossy(&b).into_owned();
        let number = |name: &str| -> Option<u32> {
            let rest = text.split_once(&format!("\"{name}\":"))?.1.trim_start();
            rest[..rest.find(|c: char| !c.is_ascii_digit())?].parse().ok()
        };
        match (status, number("months"), number("days")) {
            (200, Some(0), Some(days)) => Ok(Worth::Days(days)),
            (200, Some(months), _) if months > 0 => Ok(Worth::Months(months)),
            (409, ..) => {
                // Nobody gets anywhere by trying codes, and this makes it slow as well.
                std::thread::sleep(Duration::from_millis(200));
                Err(Fail::Closed("doesn't take that code. It was used already, or its last day is over".into()))
            }
            _ => Err(away()),
        }
    }
}
