//! Answers requests. There is one kind, a POST whose body says what is asked, so that nothing about it ends
//! up in the address or in a log. This server keeps no log.
//!
//! It can give out a page as well, for trying things on one computer.

pub use crate::LARGEST;
use crate::{write_blocks, write_put, Ask};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use suite_core::host::Host;
use suite_core::{Fail, Result};

const AT_ONCE: usize = 256;

/// A file of the page, with what kind it is and what it may do in the browser.
pub struct Given {
    pub kind: &'static str,
    pub rules: &'static str,
    pub body: Vec<u8>,
}

/// Finds a file by its path, which begins with a slash.
pub type Page = Arc<dyn Fn(&str) -> Option<Given> + Send + Sync>;

pub fn serve(listener: TcpListener, host: Arc<dyn Host>, page: Option<Page>) {
    let open = Arc::new(AtomicUsize::new(0));
    for s in listener.incoming() {
        let Ok(s) = s else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        if open.fetch_add(1, Ordering::SeqCst) >= AT_ONCE {
            open.fetch_sub(1, Ordering::SeqCst);
            continue;
        }
        let (host, open, page) = (host.clone(), open.clone(), page.clone());
        std::thread::spawn(move || {
            let _ = talk(s, &*host, page.as_ref());
            open.fetch_sub(1, Ordering::SeqCst);
        });
    }
}

fn talk(s: TcpStream, host: &dyn Host, page: Option<&Page>) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(60)))?;
    s.set_write_timeout(Some(Duration::from_secs(60)))?;
    s.set_nodelay(true)?;
    let mut out = s.try_clone()?;
    let mut r = BufReader::new(s);
    loop {
        let body = match read_request(&mut r)? {
            Request::Over => return Ok(()),
            Request::Unknown => return answer(&mut out, "400 Bad Request", b"not a request this host knows"),
            Request::Ask(body) => body,
            Request::Get(path) => {
                match page.and_then(|p| p(&path)) {
                    Some(g) => give(&mut out, &g)?,
                    None => answer(&mut out, "404 Not Found", b"there is nothing here")?,
                }
                continue;
            }
        };
        let (status, body) = reply(&body, host);
        answer(&mut out, status, &body)?;
        if status.starts_with("400") {
            return Ok(());
        }
    }
}

/// What the host answers to the body of a request, with the status of HTTP.
pub fn reply(body: &[u8], host: &dyn Host) -> (&'static str, Vec<u8>) {
    match Ask::read(body).map(|a| do_it(a, host)) {
        Some(Ok(b)) => ("200 OK", b),
        Some(Err(Fail::Host(m))) => ("409 Conflict", m.into_bytes()),
        // What went wrong on this disk is nobody else's business.
        Some(Err(_)) => ("500 Internal Server Error", b"the host has trouble with its disk".to_vec()),
        None => ("400 Bad Request", b"not a request this host knows".to_vec()),
    }
}

fn do_it(a: Ask, host: &dyn Host) -> Result<Vec<u8>> {
    Ok(match a {
        Ask::Now => host.now()?.to_be_bytes().to_vec(),
        Ask::PutBlock { lane, secret, number, block } => write_put(host.put_block(lane, secret, number, &block)?),
        Ask::GetBlocks(lanes) => write_blocks(&host.get_blocks(&lanes)?),
        Ask::PutPiece { name, body, soon: false } => write_put(host.put_piece(name, &body)?),
        Ask::PutPiece { name, body, soon: true } => write_put(host.put_soon(name, &body)?),
        Ask::GetPiece(name) => match host.get_piece(name)? {
            Some(b) => [&[1], &b[..]].concat(),
            None => vec![0],
        },
        Ask::Have(names) => host.have(&names)?.into_iter().map(|h| h as u8).collect(),
        Ask::Leave(pieces, go) => {
            host.leave(&pieces, go)?;
            vec![]
        }
    })
}

fn answer(out: &mut TcpStream, status: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\n\r\n",
        body.len()
    );
    out.write_all(&[head.as_bytes(), body].concat())
}

fn give(out: &mut TcpStream, g: &Given) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nContent-Security-Policy: {}\r\n\
         X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\n\
         Cross-Origin-Resource-Policy: same-origin\r\nCross-Origin-Opener-Policy: same-origin\r\n\r\n",
        g.kind,
        g.body.len(),
        g.rules
    );
    out.write_all(&[head.as_bytes(), &g.body].concat())
}

enum Request {
    /// They hung up.
    Over,
    Unknown,
    Get(String),
    Ask(Vec<u8>),
}

fn read_request(r: &mut impl BufRead) -> std::io::Result<Request> {
    let first = read_line(r)?;
    if first.is_empty() {
        return Ok(Request::Over);
    }
    let Some(head) = read_head(r)? else { return Ok(Request::Unknown) };
    let words: Vec<&str> = first.split(' ').collect();
    match (&words[..], head.len) {
        (["GET", path, "HTTP/1.1"], None | Some(0)) if head.is_from_here(false) => {
            Ok(Request::Get(path.split('?').next().unwrap_or_default().to_string()))
        }
        (["POST", "/", "HTTP/1.1"], Some(len @ 1..=LARGEST)) if head.is_from_here(true) => {
            let mut body = Vec::new();
            r.take(len as u64).read_to_end(&mut body)?;
            Ok(if body.len() == len { Request::Ask(body) } else { Request::Unknown })
        }
        _ => Ok(Request::Unknown),
    }
}

pub(crate) fn read_line(r: &mut impl BufRead) -> std::io::Result<String> {
    let mut line = Vec::new();
    r.take(4096).read_until(b'\n', &mut line)?;
    Ok(String::from_utf8_lossy(&line).trim_end().to_string())
}

#[derive(Default)]
pub(crate) struct Head {
    /// The length of what follows.
    pub len: Option<usize>,
    origin: Option<String>,
    host: String,
}

impl Head {
    /// Any page somebody has open could send requests to a server on their computer, and its browser says so
    /// in the origin. Only our own page may. Programs don't send one, and only they may leave it out.
    fn is_from_here(&self, asks: bool) -> bool {
        let name = self.host.rsplit_once(':').map_or(self.host.as_str(), |h| h.0);
        let here = matches!(name, "127.0.0.1" | "localhost" | "[::1]");
        match &self.origin {
            Some(o) => here && o.strip_prefix("http://") == Some(&self.host),
            None => asks || here,
        }
    }
}

/// Reads the rest of the head.
pub(crate) fn read_head(r: &mut impl BufRead) -> std::io::Result<Option<Head>> {
    let mut head = Head::default();
    for _ in 0..64 {
        let line = read_line(r)?;
        if line.is_empty() {
            return Ok(Some(head));
        }
        if let Some((name, value)) = line.split_once(':') {
            match name.to_ascii_lowercase().as_str() {
                "content-length" => head.len = value.trim().parse().ok(),
                "origin" => head.origin = Some(value.trim().to_string()),
                "host" => head.host = value.trim().to_string(),
                _ => {}
            }
        }
    }
    Ok(None)
}
