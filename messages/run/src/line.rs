//! The line to a host. It has no protection of its own in this version, so it only goes to this computer or, if you say so, to an
//! address in your own network.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::Duration;
use suite_core::{Fail, Result};
use suite_host::{refusal, Carry, Far};

/// More than any answer can be, so a host can't fill the memory here.
const LONGEST: usize = 8 << 20;

pub struct Line {
    address: String,
    near: bool,
    open: Mutex<Option<BufReader<TcpStream>>>,
}

pub fn at(address: &str, near: bool) -> Far<Line> {
    Far(Line { address: address.into(), near, open: Mutex::new(None) })
}

/// Addresses that are never on the internet.
pub fn is_near(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_link_local(),
        IpAddr::V6(v) => v.segments()[0] & 0xfe00 == 0xfc00 || v.segments()[0] & 0xffc0 == 0xfe80,
    }
}

fn trouble(e: impl std::fmt::Display) -> Fail {
    Fail::Host(e.to_string())
}

impl Line {
    fn connect(&self) -> Result<BufReader<TcpStream>> {
        let mut all = self.address.to_socket_addrs().map_err(|_| Fail::Host("there is no such address".into()))?;
        let ok = |a: &SocketAddr| a.ip().is_loopback() || (self.near && is_near(&a.ip()));
        let a = all.find(ok).ok_or_else(|| {
            Fail::Host(
                "this version only talks to a host on this computer, or in your own network if you allow it".into(),
            )
        })?;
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
