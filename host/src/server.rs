//! Answers requests. There is one kind, a POST whose body says what is asked, so that nothing about it ends
//! up in the address or in a log. This server keeps no log.
//!
//! It can give out a page as well, for trying things on one computer.

pub use crate::LARGEST;
use crate::{from_within, write_blocks, write_how, write_part, write_put, write_room, write_tree, Ask};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use suite_core::host::Host;
use suite_core::wire::Writer;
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

/// What comes of a request, or in words why nothing does.
pub type Answers = Arc<dyn Fn(&[u8]) -> std::result::Result<Vec<u8>, String> + Send + Sync>;

/// Something else the page may ask for, by a path of its own and with a body no longer than that. Only a page from here gets an
/// answer, and nobody who doesn't say where they are from.
#[derive(Clone)]
pub struct Beside {
    pub path: &'static str,
    pub largest: usize,
    pub answer: Answers,
}

pub fn serve(listener: TcpListener, host: Arc<dyn Host>, page: Option<Page>) {
    serve_beside(listener, host, page, vec![])
}

pub fn serve_beside(listener: TcpListener, host: Arc<dyn Host>, page: Option<Page>, beside: Vec<Beside>) {
    let (open, beside) = (Arc::new(AtomicUsize::new(0)), Arc::new(beside));
    for s in listener.incoming() {
        let Ok(s) = s else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        if open.fetch_add(1, Ordering::SeqCst) >= AT_ONCE {
            open.fetch_sub(1, Ordering::SeqCst);
            continue;
        }
        let (host, open, page, beside) = (host.clone(), open.clone(), page.clone(), beside.clone());
        std::thread::spawn(move || {
            let _ = talk(s, &*host, page.as_ref(), &beside);
            open.fetch_sub(1, Ordering::SeqCst);
        });
    }
}

fn talk(s: TcpStream, host: &dyn Host, page: Option<&Page>, beside: &[Beside]) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(60)))?;
    s.set_write_timeout(Some(Duration::from_secs(60)))?;
    s.set_nodelay(true)?;
    let mut out = s.try_clone()?;
    let mut r = BufReader::new(s);
    loop {
        let body = match read_request(&mut r, beside)? {
            Request::Over => return Ok(()),
            Request::Unknown => return answer(&mut out, "400 Bad Request", b"not a request this host knows"),
            Request::Ask(body) => body,
            Request::Beside(body, b) => {
                match (b.answer)(&body) {
                    Ok(a) => answer(&mut out, "200 OK", &a)?,
                    Err(why) => answer(&mut out, "409 Conflict", why.as_bytes())?,
                }
                continue;
            }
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
    let r = match from_within(body) {
        // A host that has no places is the same for every key.
        Some((at, secret, body)) => Ask::read(body).map(|a| match host.place(&at, &secret)? {
            Some(place) => do_it(a, &*place),
            None => do_it(a, host),
        }),
        None => Ask::read(body).map(|a| do_it(a, host)),
    };
    let e = match r {
        Some(Ok(b)) => return ("200 OK", b),
        Some(Err(e)) => e,
        None => return ("400 Bad Request", crate::UNKNOWN.into()),
    };
    if let Some((_, number, why)) = e.kind() {
        return (status(number), why.into());
    }
    match e {
        Fail::Host(m) => ("409 Conflict", m.into_bytes()),
        // What went wrong on this disk is nobody else's business.
        _ => ("500 Internal Server Error", b"the host has trouble with its disk".to_vec()),
    }
}

fn status(number: u16) -> &'static str {
    match number {
        401 => "401 Unauthorized",
        403 => "403 Forbidden",
        421 => "421 Misdirected Request",
        507 => "507 Insufficient Storage",
        _ => "503 Service Unavailable",
    }
}

fn do_it(a: Ask, host: &dyn Host) -> Result<Vec<u8>> {
    Ok(match a {
        Ask::Now => host.now()?.to_be_bytes().to_vec(),
        Ask::PutBlock { lane, by, number, block } => write_put(host.put_block(lane, by, number, &block)?),
        Ask::GetBlocks(lanes) => write_blocks(&host.get_blocks(&lanes)?),
        Ask::PutCommon { sheet, number, block } => write_put(host.put_common(sheet, number, &block)?),
        Ask::GetCommon(sheets) => write_blocks(&host.get_common(&sheets)?),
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
        Ask::LeaveLanes(lanes, go) => host.leave_lanes(&lanes, go)?.into_iter().map(u8::from).collect(),
        Ask::HowLanes(names) => write_how(&host.how_lanes(&names)?),
        Ask::Shows(salt, names) => {
            let all = host.shows(&salt, &names)?;
            all.into_iter().flat_map(|s| s.map_or(vec![0], |s| [&[1], &s[..]].concat())).collect()
        }
        Ask::OnlyThere(salt, names) => {
            let (bytes, stay) = host.only_there(&salt, &names)?;
            [bytes.to_be_bytes(), stay.to_be_bytes()].concat()
        }
        Ask::How => write_room(&host.how()?),
        Ask::LetIn(word) => write_room(&host.let_in(&word)?),
        Ask::Plans => {
            let shop = host.plans()?;
            let mut w = Writer::default();
            w.bytes(shop.page.as_bytes());
            w.num(shop.room);
            w.num(shop.bought.into());
            w.raw(&shop.list);
            w.0
        }
        Ask::Redeem(code) => write_room(&host.redeem(&code)?),
        Ask::Tree { secret, after } => write_tree(&host.tree(&secret, &after)?),
        Ask::Bytes { secret, path, from } => write_part(host.bytes(&secret, &path, from)?),
        Ask::NextKey(id) => {
            host.next_key(&id)?;
            vec![]
        }
    })
}

pub(crate) fn answer(out: &mut TcpStream, status: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\n\r\n",
        body.len()
    );
    out.write_all(&[head.as_bytes(), body].concat())
}

pub(crate) fn give(out: &mut TcpStream, g: &Given) -> std::io::Result<()> {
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

enum Request<'a> {
    /// They hung up.
    Over,
    Unknown,
    Get(String),
    Ask(Vec<u8>),
    Beside(Vec<u8>, &'a Beside),
}

fn read_request<'a>(r: &mut impl BufRead, beside: &'a [Beside]) -> std::io::Result<Request<'a>> {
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
            Ok(read_body(r, len)?.map_or(Request::Unknown, Request::Ask))
        }
        (["POST", path, "HTTP/1.1"], Some(len)) if head.is_our_page() => {
            match beside.iter().find(|b| b.path == *path && len <= b.largest) {
                Some(b) => Ok(read_body(r, len)?.map_or(Request::Unknown, |body| Request::Beside(body, b))),
                None => Ok(Request::Unknown),
            }
        }
        _ => Ok(Request::Unknown),
    }
}

fn read_body(r: &mut impl BufRead, len: usize) -> std::io::Result<Option<Vec<u8>>> {
    let mut body = Vec::new();
    r.take(len as u64).read_to_end(&mut body)?;
    Ok((body.len() == len).then_some(body))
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
    /// What the browser says about where the request came from, if it is one that says so.
    site: Option<String>,
    /// The key of a browser that wants a WebSocket.
    pub socket: Option<String>,
    /// Whom a program in front of this one speaks for.
    pub forwarded: Option<String>,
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

impl Head {
    /// A page can open a WebSocket to anywhere, and its browser says where the page is from. Programs don't say anything.
    pub fn is_same_site(&self) -> bool {
        self.origin.as_ref().is_none_or(|o| o.split_once("://").is_some_and(|o| o.1 == self.host))
    }

    /// Only for a page that a browser got from here. It has to say so, which no page of somebody else can.
    fn is_our_page(&self) -> bool {
        self.origin.is_some() && self.is_from_here(true) && self.site.as_deref().is_none_or(|s| s == "same-origin")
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
                "sec-fetch-site" => head.site = Some(value.trim().to_string()),
                "host" => head.host = value.trim().to_string(),
                "sec-websocket-key" => head.socket = Some(value.trim().to_string()),
                // Whoever asks can write something there too, and only the last one is from the program in front.
                "x-forwarded-for" => head.forwarded = value.rsplit(',').next().map(|v| v.trim().to_string()),
                _ => {}
            }
        }
    }
    Ok(None)
}
