//! The other end of the conversation, as the programs on your computers use it.

use crate::server::{read_head, read_line};
use crate::{refused, Carry, Far};
use std::io::{BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::Duration;
use suite_core::{Fail, Result};

/// More than any answer can be, so a host can't fill the memory here.
const LONGEST: usize = 8 << 20;

/// A host by its address, like 127.0.0.1:7390.
pub type Client = Far<Line>;

pub fn at(address: &str) -> Client {
    Far(Line { address: address.to_string(), open: Mutex::new(None) })
}

pub struct Line {
    address: String,
    open: Mutex<Option<BufReader<TcpStream>>>,
}

fn trouble(e: impl std::fmt::Display) -> Fail {
    Fail::Away(e.to_string())
}

impl Line {
    fn connect(&self) -> Result<BufReader<TcpStream>> {
        let all: Vec<SocketAddr> = self.address.to_socket_addrs().map_err(trouble)?.collect();
        // This version has no protection for the connection itself, so it stays inside one computer.
        let a = all.iter().find(|a| a.ip().is_loopback());
        let a = a.ok_or_else(|| Fail::Host("this version only talks to a host on the same computer".into()))?;
        let s = TcpStream::connect_timeout(a, Duration::from_secs(10)).map_err(trouble)?;
        s.set_read_timeout(Some(Duration::from_secs(60))).map_err(trouble)?;
        s.set_write_timeout(Some(Duration::from_secs(60))).map_err(trouble)?;
        s.set_nodelay(true).map_err(trouble)?;
        Ok(BufReader::new(s))
    }

    fn judge(status: u16, answer: Vec<u8>) -> Result<Vec<u8>> {
        match status {
            200 => Ok(answer),
            _ => Err(refused(status, &answer)),
        }
    }

    fn once(c: &mut BufReader<TcpStream>, body: &[u8]) -> std::io::Result<(u16, Vec<u8>)> {
        let bad = |m: &str| std::io::Error::other(m.to_string());
        let head = format!("POST / HTTP/1.1\r\nHost: host\r\nContent-Length: {}\r\n\r\n", body.len());
        c.get_mut().write_all(&[head.as_bytes(), body].concat())?;
        let first = read_line(c)?;
        let status = first.strip_prefix("HTTP/1.1 ").ok_or_else(|| bad("no answer"))?.to_string();
        let len = read_head(c)?
            .and_then(|h| h.len)
            .filter(|l| *l <= LONGEST)
            .ok_or_else(|| bad("an answer that makes no sense"))?;
        let mut answer = Vec::new();
        c.take(len as u64).read_to_end(&mut answer)?;
        if answer.len() != len {
            return Err(bad("the answer was cut off"));
        }
        let number =
            status.get(..3).and_then(|n| n.parse().ok()).ok_or_else(|| bad("an answer that makes no sense"))?;
        Ok((number, answer))
    }
}

impl Carry for Line {
    fn carry(&self, body: &[u8]) -> Result<Vec<u8>> {
        let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
        // The host may have closed a connection that was quiet for long. Everything that is asked can be
        // asked twice.
        if let Some(mut c) = open.take() {
            if let Ok((status, answer)) = Self::once(&mut c, body) {
                *open = Some(c);
                return Self::judge(status, answer);
            }
        }
        let mut c = self.connect()?;
        let (status, answer) = Self::once(&mut c, body).map_err(trouble)?;
        *open = Some(c);
        Self::judge(status, answer)
    }
}
