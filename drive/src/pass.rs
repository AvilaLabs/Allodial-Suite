//! Passes bytes along between Allodial Mail in the page and a mail provider, since a page can't open such a connection itself.
//!
//! TLS ends in the page. This sees the name of the provider and scrambled bytes. It must not become a way out for anything
//! else, so it only goes to the usual ports for mail, only to addresses that everybody on the internet can reach, and it only lets TLS
//! through. What comes before TLS on two of the ports are a few fixed words.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// The largest request that is read.
pub const LARGEST: usize = 300 * 1024;
const PORTS: [u16; 4] = [993, 465, 587, 143];
const WINDOWS: usize = 8;
const EACH: usize = 12;
/// New connections in a minute, from all windows.
const OFTEN: usize = 60;
/// What waits for the page from one connection. Then the provider has to wait.
const WAITING: usize = 1 << 20;
/// How long a question for news stays open, and after how long without one the window counts as closed.
const NEWS: Duration = Duration::from_secs(20);
const GONE: Duration = Duration::from_secs(90);

#[derive(Default)]
pub struct Pass {
    windows: Mutex<HashMap<[u8; 16], Arc<Window>>>,
    opened: Mutex<VecDeque<Instant>>,
}

struct Window {
    lines: Mutex<BTreeMap<u32, Arc<Line>>>,
    news: Mutex<News>,
    bell: Condvar,
}

struct News {
    all: VecDeque<(u32, Option<Vec<u8>>)>,
    seen: Instant,
    next: u32,
}

struct Line {
    out: Mutex<(TcpStream, Guard)>,
    stream: TcpStream,
    over: AtomicBool,
}

type Answer = Result<Vec<u8>, String>;

impl Pass {
    /// Answers a request of the page: a number for what it wants, the 16 bytes its window made up, and the rest.
    pub fn answer(&self, body: &[u8]) -> Answer {
        let odd = || Err("not a request this program knows".into());
        let Some((what, Some((window, rest)))) = body.split_first().map(|(w, r)| (w, r.split_first_chunk::<16>()))
        else {
            return odd();
        };
        if *what == 1 {
            let Some((port, host)) = rest.split_first_chunk::<2>() else { return odd() };
            let Ok(host) = std::str::from_utf8(host) else { return odd() };
            return self.open(window, host, u16::from_be_bytes(*port));
        }
        let Some(w) = self.window(window, false)? else { return Err("the connection is over".into()) };
        let line = rest.split_first_chunk::<4>();
        match (what, line) {
            (2, Some((id, bytes))) => w.send(u32::from_be_bytes(*id), bytes),
            (3, _) => Ok(w.wait()),
            (4, Some((id, _))) => {
                w.close(u32::from_be_bytes(*id));
                Ok(vec![])
            }
            _ => odd(),
        }
    }

    fn window(&self, name: &[u8; 16], make: bool) -> Result<Option<Arc<Window>>, String> {
        let mut all = self.windows.lock().expect("no panic");
        all.retain(|_, w| !w.gone());
        if let Some(w) = all.get(name) {
            return Ok(Some(w.clone()));
        }
        if !make {
            return Ok(None);
        }
        if all.len() >= WINDOWS {
            return Err("Mail is open in too many windows".into());
        }
        let news = News { all: VecDeque::new(), seen: Instant::now(), next: 0 };
        let w = Arc::new(Window { lines: Mutex::default(), news: Mutex::new(news), bell: Condvar::new() });
        all.insert(*name, w.clone());
        Ok(Some(w))
    }

    fn open(&self, window: &[u8; 16], host: &str, port: u16) -> Answer {
        if !PORTS.contains(&port) && !cfg!(feature = "tried") {
            return Err("that isn't a port for mail".into());
        }
        {
            let mut opened = self.opened.lock().expect("no panic");
            opened.retain(|t| t.elapsed() < Duration::from_secs(60));
            if opened.len() >= OFTEN {
                return Err("too many connections in a short time".into());
            }
            opened.push_back(Instant::now());
        }
        let w = self.window(window, true)?.expect("just made");
        if w.lines.lock().expect("no panic").len() >= EACH {
            return Err("too many connections at once".into());
        }
        let stream = connect(host, port)?;
        let trouble = |e: std::io::Error| e.to_string();
        stream.set_nodelay(true).map_err(trouble)?;
        // Short, so that it notices when the window is gone.
        stream.set_read_timeout(Some(Duration::from_secs(20))).map_err(trouble)?;
        stream.set_write_timeout(Some(Duration::from_secs(30))).map_err(trouble)?;
        let (from, out) = (stream.try_clone().map_err(trouble)?, stream.try_clone().map_err(trouble)?);
        let guard = Guard::new(matches!(port, 143 | 587) || cfg!(feature = "tried"));
        let line = Arc::new(Line { out: Mutex::new((out, guard)), stream, over: AtomicBool::new(false) });
        let id = {
            let mut n = w.news.lock().expect("no panic");
            n.next += 1;
            n.next
        };
        w.lines.lock().expect("no panic").insert(id, line.clone());
        std::thread::spawn(move || {
            w.read(id, &line, from);
            w.close(id);
        });
        Ok(id.to_be_bytes().to_vec())
    }
}

impl Window {
    fn gone(&self) -> bool {
        self.news.lock().expect("no panic").seen.elapsed() > GONE
    }

    fn read(&self, id: u32, line: &Line, mut from: TcpStream) {
        let mut some = vec![0; 64 * 1024];
        loop {
            match from.read(&mut some) {
                Ok(0) => return,
                Ok(n) => {
                    let mut news = self.news.lock().expect("no panic");
                    loop {
                        if line.over.load(Ordering::SeqCst) || news.seen.elapsed() > GONE {
                            return;
                        }
                        let waits: usize = news
                            .all
                            .iter()
                            .filter(|(i, _)| *i == id)
                            .filter_map(|(_, b)| b.as_ref())
                            .map(Vec::len)
                            .sum();
                        if waits < WAITING {
                            break;
                        }
                        news = self.bell.wait_timeout(news, Duration::from_secs(5)).expect("no panic").0;
                    }
                    news.all.push_back((id, Some(some[..n].to_vec())));
                    self.bell.notify_all();
                }
                Err(e)
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut | std::io::ErrorKind::Interrupted
                    ) =>
                {
                    if self.gone() || line.over.load(Ordering::SeqCst) {
                        return;
                    }
                }
                Err(_) => return,
            }
        }
    }

    fn send(&self, id: u32, bytes: &[u8]) -> Answer {
        let line = self.lines.lock().expect("no panic").get(&id).cloned().ok_or("the connection is over")?;
        let mut out = line.out.lock().expect("no panic");
        let (stream, guard) = &mut *out;
        let sent = guard.lets(bytes) && stream.write_all(bytes).is_ok();
        drop(out);
        if !sent {
            self.close(id);
            return Err("the connection is over".into());
        }
        Ok(vec![])
    }

    /// Everything there is, or what comes in the next moments. Each is the number of a connection, a 1 if it is over, a length and bytes.
    fn wait(&self) -> Vec<u8> {
        let end = Instant::now() + NEWS;
        let mut news = self.news.lock().expect("no panic");
        news.seen = Instant::now();
        while news.all.is_empty() {
            let Some(left) = end.checked_duration_since(Instant::now()) else { break };
            news = self.bell.wait_timeout(news, left).expect("no panic").0;
        }
        news.seen = Instant::now();
        let mut out = Vec::new();
        for (id, bytes) in std::mem::take(&mut news.all) {
            out.extend_from_slice(&id.to_be_bytes());
            out.push(bytes.is_none() as u8);
            let bytes = bytes.unwrap_or_default();
            out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
            out.extend_from_slice(&bytes);
        }
        self.bell.notify_all();
        out
    }

    fn close(&self, id: u32) {
        let Some(line) = self.lines.lock().expect("no panic").remove(&id) else { return };
        line.over.store(true, Ordering::SeqCst);
        let _ = line.stream.shutdown(Shutdown::Both);
        self.news.lock().expect("no panic").all.push_back((id, None));
        self.bell.notify_all();
    }
}

fn connect(host: &str, port: u16) -> Result<TcpStream, String> {
    let name = !host.is_empty()
        && host.len() < 254
        && host.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-'));
    if !name {
        return Err("that isn't the name of a server".into());
    }
    let all = (host, port).to_socket_addrs().map_err(|_| "there is no server of that name, or no connection")?;
    // The address that was checked is the one that is used. Asking for the name again could give another.
    let good: Vec<SocketAddr> = all.filter(|a| public(a.ip())).take(4).collect();
    if good.is_empty() {
        return Err("that name leads to an address inside a private network".into());
    }
    for a in &good {
        if let Ok(s) = TcpStream::connect_timeout(a, Duration::from_secs(8)) {
            return Ok(s);
        }
    }
    Err("the server doesn't answer".into())
}

/// If this is an address out on the internet, and not one of this computer, of the network it is in, or for something special.
fn public(a: IpAddr) -> bool {
    if cfg!(feature = "tried") && a.is_loopback() {
        return true;
    }
    match a {
        IpAddr::V4(a) => public4(a),
        IpAddr::V6(a) => public6(a),
    }
}

fn public4(a: Ipv4Addr) -> bool {
    let [x, y, z, _] = a.octets();
    !(a.is_private() || a.is_loopback() || a.is_link_local() || a.is_multicast() || a.is_documentation())
        && !matches!(
            (x, y, z),
            (0, ..) | (100, 64..=127, _) | (192, 0, 0) | (192, 88, 99) | (198, 18..=19, _) | (240.., ..)
        )
}

fn public6(a: Ipv6Addr) -> bool {
    let s = a.segments();
    let inner = |hi: u16, lo: u16| Ipv4Addr::new((hi >> 8) as u8, hi as u8, (lo >> 8) as u8, lo as u8);
    match s {
        // The address of the older kind inside of it is what counts, where a network translates between the two.
        [0x64, 0xff9b, 0, 0, 0, 0, hi, lo] => public4(inner(hi, lo)),
        // Only 2000::/3 is given out, and of that not what is for tests and for tunnels.
        [0x2001, 0..=0x1ff, ..] | [0x2001, 0xdb8, ..] | [0x2002, ..] | [0x3fff, 0..=0xfff, ..] => false,
        [first, ..] => first & 0xe000 == 0x2000,
    }
}

/// Looks at what goes out. It is TLS, or one of the few words that lead to it.
struct Guard {
    tls: bool,
    /// The beginning of a record, until its length is known, and how much of the record is still to come.
    head: Vec<u8>,
    left: usize,
}

impl Guard {
    fn new(later: bool) -> Guard {
        Guard { tls: !later, head: vec![], left: 0 }
    }

    fn lets(&mut self, mut b: &[u8]) -> bool {
        if !self.tls {
            if b.first() != Some(&22) {
                let Some(line) = std::str::from_utf8(b).ok().and_then(|s| s.strip_suffix("\r\n")) else { return false };
                let (tag, word) = line.split_once(' ').unwrap_or(("", line));
                self.tls = word == "STARTTLS";
                let imap = !tag.is_empty() && tag.len() <= 8 && tag.bytes().all(|c| c.is_ascii_alphanumeric());
                return matches!(line, "EHLO [127.0.0.1]" | "STARTTLS" | "QUIT")
                    || imap && matches!(word, "CAPABILITY" | "STARTTLS" | "LOGOUT");
            }
            // Only a test's server, which has all kinds on any port, gets here without having been asked.
            self.tls = cfg!(feature = "tried");
        }
        if !self.tls {
            return false;
        }
        while !b.is_empty() {
            if self.left == 0 {
                self.head.push(b[0]);
                b = &b[1..];
                if let [kind, major, minor, hi, lo] = self.head[..] {
                    self.left = usize::from(hi) << 8 | usize::from(lo);
                    self.head.clear();
                    if !(20..=23).contains(&kind)
                        || major != 3
                        || minor > 4
                        || self.left == 0
                        || self.left > (16 << 10) + 2048
                    {
                        return false;
                    }
                }
                continue;
            }
            let n = self.left.min(b.len());
            self.left -= n;
            b = &b[n..];
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_addresses_of_the_internet() {
        let no = "127.0.0.1 127.9.9.9 0.0.0.0 0.1.2.3 10.0.0.1 172.16.0.1 172.31.255.255 192.168.1.1 169.254.169.254 100.64.0.1 100.127.0.1 192.0.0.8 \
                  192.0.2.1 192.88.99.1 198.18.0.1 198.51.100.1 203.0.113.1 224.0.0.1 239.1.1.1 240.0.0.1 255.255.255.255 :: ::1 ::ffff:127.0.0.1 \
                  ::ffff:8.8.8.8 ::127.0.0.1 64:ff9b::7f00:1 64:ff9b::a00:1 64:ff9b:1::1 100::1 fc00::1 fd12::1 fe80::1 fec0::1 ff02::1 2001::1 \
                  2001:db8::1 2002:7f00:1::1 3fff::1 4000::1";
        for a in no.split_whitespace() {
            let a: IpAddr = a.parse().unwrap();
            assert!(!public(a) || cfg!(feature = "tried") && a.is_loopback(), "{a}");
        }
        for a in "8.8.8.8 100.63.0.1 100.128.0.1 172.32.0.1 192.0.1.1 198.20.0.1 223.255.255.1 2a00:1450:4001::1 2607:f8b0::1 2001:4860:4860::8888 64:ff9b::808:808".split_whitespace() {
            assert!(public(a.parse().unwrap()), "{a}");
        }
    }

    #[test]
    fn a_name_can_not_point_inside() {
        let p = Pass::default();
        let ask =
            |host: &str, port: u16| p.answer(&[&[1][..], &[7; 16], &port.to_be_bytes(), host.as_bytes()].concat());
        if !cfg!(feature = "tried") {
            for host in ["localhost", "127.0.0.1", "0", "0x7f000001", "2130706433", "127.1", "localhost."] {
                assert!(ask(host, 993).is_err(), "{host}");
            }
            assert!(ask("example.com", 80).is_err() && ask("example.com", 25).is_err());
        }
        for host in ["", "a b", "a\r\nb", "[::1]", "x/y", "a@b", "ü.example"] {
            assert_eq!(ask(host, 993), Err("that isn't the name of a server".into()));
        }
    }

    #[test]
    fn only_tls_goes_out() {
        let hello = [&[22, 3, 1, 0, 4][..], b"abcd"].concat();
        let mut g = Guard::new(false);
        assert!(hello.iter().all(|b| g.lets(&[*b])), "in single bytes");
        assert!(g.lets(&[&hello[..], &[23, 3, 3, 0, 1, 9]].concat()));
        for bad in [
            &b"GET / HTTP/1.1\r\n"[..],
            b"a1 LOGIN x y\r\n",
            &[22, 3, 1, 0, 0],
            &[22, 3, 1, 255, 255],
            &[24, 3, 3, 0, 1],
            &[22, 2, 1, 0, 1],
        ] {
            assert!(!Guard::new(false).lets(bad), "{bad:?}");
        }
        for ok in ["EHLO [127.0.0.1]\r\n", "a1 CAPABILITY\r\n", "a2 STARTTLS\r\n", "STARTTLS\r\n", "QUIT\r\n"] {
            assert!(Guard::new(true).lets(ok.as_bytes()), "{ok}");
        }
        for bad in [
            "a1 LOGIN me secret\r\n",
            "EHLO laptop.lan\r\n",
            "a1 CAPABILITY\r\na2 LOGIN x y\r\n",
            "a1 CAPABILITY",
            "AUTH PLAIN AAAA\r\n",
            "a-1 STARTTLS\r\n",
        ] {
            assert!(!Guard::new(true).lets(bad.as_bytes()), "{bad}");
        }
        let mut g = Guard::new(true);
        assert!(g.lets(b"a1 STARTTLS\r\n") && !g.lets(b"a2 CAPABILITY\r\n"), "after that only TLS");
    }

    #[test]
    fn odd_requests_get_nothing() {
        let p = Pass::default();
        for body in [&[][..], &[1], &[3; 17], &[2; 40], &[4; 40], &[9; 60]] {
            assert!(p.answer(body).is_err());
        }
    }
}
