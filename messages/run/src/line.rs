//! The line to a host. A host gives out a code with its address and its key, and with that the connection is protected
//! (`suite_core::tunnel`). An address alone only works on this computer, or at the other end of a USB cable.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::Duration;
use suite_core::tunnel::Way;
use suite_core::{Fail, Result};
use suite_host::{guard, refusal, Carry, Far};

/// More than any answer can be, so a host can't fill the memory here.
const LONGEST: usize = 8 << 20;

pub struct Line {
    address: String,
    open: Mutex<Option<BufReader<TcpStream>>>,
}

pub enum End {
    Here(Line),
    Away(Box<guard::Line>),
}

/// `host` is a code or an address.
pub fn at(host: &str) -> Far<End> {
    Far(match Way::read(host) {
        Some(w) => End::Away(Box::new(guard::at(w).0)),
        None => End::Here(Line { address: host.into(), open: Mutex::new(None) }),
    })
}

impl Carry for End {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        match self {
            End::Here(l) => l.carry(body),
            End::Away(l) => l.carry(body),
        }
    }
}

fn trouble(e: impl std::fmt::Display) -> Fail {
    Fail::Host(e.to_string())
}

impl Line {
    fn connect(&self) -> Result<BufReader<TcpStream>> {
        let mut all = self.address.to_socket_addrs().map_err(|_| Fail::Host("there is no such address".into()))?;
        let a = all.find(|a| a.ip().is_loopback());
        let a = a.ok_or_else(|| Fail::Host("needs its code, since an address alone can’t be protected".into()))?;
        let s = TcpStream::connect_timeout(&a, Duration::from_secs(5)).map_err(trouble)?;
        s.set_read_timeout(Some(Duration::from_secs(20))).map_err(trouble)?;
        s.set_write_timeout(Some(Duration::from_secs(20))).map_err(trouble)?;
        s.set_nodelay(true).map_err(trouble)?;
        Ok(BufReader::new(s))
    }

    fn once(c: &mut BufReader<TcpStream>, body: &[u8]) -> std::io::Result<(bool, Vec<u8>)> {
        let bad = |m: &str| std::io::Error::other(m.to_string());
        let head = format!("POST / HTTP/1.1\r\nHost: host\r\nContent-Length: {}\r\n\r\n", body.len());
        c.get_mut().write_all(&[head.as_bytes(), body].concat())?;
        // A head is a few lines. This much is enough for any, and an endless one ends.
        let mut head = c.by_ref().take(8192);
        let mut line = String::new();
        head.read_line(&mut line)?;
        let good = line.strip_prefix("HTTP/1.1 ").ok_or_else(|| bad("no answer"))?.starts_with("200");
        let mut len = None;
        loop {
            line.clear();
            if head.read_line(&mut line)? == 0 {
                return Err(bad("the answer was cut off"));
            }
            let l = line.trim_end();
            if l.is_empty() {
                break;
            }
            if let Some((k, v)) = l.split_once(':').filter(|(k, _)| k.eq_ignore_ascii_case("content-length")) {
                let _ = k;
                len = v.trim().parse::<usize>().ok();
            }
        }
        let len = len.filter(|l| *l <= LONGEST).ok_or_else(|| bad("an answer that makes no sense"))?;
        let mut answer = Vec::new();
        c.take(len as u64).read_to_end(&mut answer)?;
        if answer.len() != len {
            return Err(bad("the answer was cut off"));
        }
        Ok((good, answer))
    }
}

impl Carry for Line {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        let judge = |(good, answer): (bool, Vec<u8>)| if good { Ok(answer) } else { Err(refusal(&answer)) };
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        // The host may have closed a connection that was quiet for long. Everything can be asked twice.
        if let Some(mut c) = open.take() {
            if let Ok(a) = Self::once(&mut c, body) {
                *open = Some(c);
                return judge(a);
            }
        }
        let mut c = self.connect()?;
        let a = Self::once(&mut c, body).map_err(trouble)?;
        *open = Some(c);
        judge(a)
    }
}
