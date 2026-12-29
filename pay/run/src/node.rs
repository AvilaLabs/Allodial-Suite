//! Connections to nodes of Bitcoin's network.

use std::io::{Error, ErrorKind, Read, Result, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::{Duration, Instant};
use suite_pay::peer::{self, Message, HEADERS_MOST};
use suite_pay::tx::Hash;
use suite_pay::wallet::Wallet;

/// How long an answer may take.
const PATIENCE: Duration = Duration::from_secs(20);

pub struct Node {
    line: TcpStream,
    got: Vec<u8>,
    /// It has blocks and filters.
    pub useful: bool,
}

fn bad(why: impl std::fmt::Debug) -> Error {
    Error::new(ErrorKind::InvalidData, format!("this node isn't right: {why:?}"))
}

impl Node {
    /// Only nodes on this computer are spoken to.
    pub fn new(to: SocketAddr) -> Result<Node> {
        if !to.ip().is_loopback() {
            return Err(Error::new(ErrorKind::PermissionDenied, "only nodes on this computer"));
        }
        let line = TcpStream::connect_timeout(&to, PATIENCE)?;
        line.set_read_timeout(Some(Duration::from_millis(200)))?;
        line.set_write_timeout(Some(PATIENCE))?;
        line.set_nodelay(true)?;
        let mut n = Node { line, got: vec![], useful: false };
        let mut nonce = [0; 8];
        crate::random(&mut nonce);
        let mine = u64::from_le_bytes(nonce);
        n.say(&peer::version(mine))?;
        let (mut version, mut verack) = (false, false);
        while !(version && verack) {
            match n.next()? {
                Message::Version { nonce, .. } if nonce == mine => return Err(bad("it is ourselves")),
                Message::Version { services, .. } => {
                    (n.useful, version) = (peer::useful(services), true);
                    n.say(&peer::verack())?;
                }
                Message::Verack => verack = true,
                _ => {}
            }
        }
        Ok(n)
    }

    fn say(&mut self, b: &[u8]) -> Result<()> {
        self.line.write_all(b)
    }

    fn next(&mut self) -> Result<Message> {
        let end = Instant::now() + PATIENCE;
        loop {
            match peer::next(&mut self.got).map_err(bad)? {
                Some(Message::Ping(n)) => self.say(&peer::pong(n))?,
                Some(m) => return Ok(m),
                None => {}
            }
            let mut b = [0; 65536];
            match self.line.read(&mut b) {
                Ok(0) => return Err(ErrorKind::UnexpectedEof.into()),
                Ok(n) => self.got.extend(&b[..n]),
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                Err(e) => return Err(e),
            }
            if Instant::now() > end {
                return Err(ErrorKind::TimedOut.into());
            }
        }
    }

    pub fn headers(&mut self, after: &[Hash]) -> Result<Vec<[u8; 80]>> {
        self.say(&peer::get_headers(after))?;
        loop {
            if let Message::Headers(h) = self.next()? {
                return Ok(h);
            }
        }
    }

    /// The filters of these blocks, which follow each other.
    pub fn filters(&mut self, from: u32, blocks: &[Hash]) -> Result<Vec<Vec<u8>>> {
        let Some(last) = blocks.last() else { return Ok(vec![]) };
        self.say(&peer::get_filters(&(from..=from + blocks.len() as u32 - 1), last))?;
        let mut out = vec![];
        while out.len() < blocks.len() {
            if let Message::Filter { block, filter } = self.next()? {
                if block != blocks[out.len()] {
                    return Err(bad("a filter for another block"));
                }
                out.push(filter);
            }
        }
        Ok(out)
    }

    pub fn block(&mut self, id: &Hash) -> Result<Vec<u8>> {
        self.say(&peer::get_block(id))?;
        loop {
            match self.next()? {
                Message::Block(b) if b.len() > 80 && suite_pay::tx::twice(&b[..80]) == *id => return Ok(b),
                Message::NotThere => return Err(bad("it doesn't have the block")),
                _ => {}
            }
        }
    }
}

/// A connection for one transaction, which ends when the node has it. So nothing connects it with anything else that this phone does.
/// True if the node wanted it. It says no if it has it already, or if it doesn't take it.
pub fn give(to: SocketAddr, id: &Hash, raw: &[u8]) -> Result<bool> {
    let mut n = Node::new(to)?;
    n.say(&peer::have_tx(id))?;
    let mut nonce = [0; 8];
    crate::random(&mut nonce);
    n.say(&peer::ping(nonce))?;
    // After the answer to the ping they know of it. Asking for it may take them a few seconds more.
    let mut end = Instant::now() + Duration::from_secs(5);
    let mut wanted = false;
    while Instant::now() < end {
        match n.next() {
            Ok(Message::WantTx(all)) if all.contains(id) => {
                n.say(&peer::tx(raw))?;
                n.say(&peer::ping([9; 8]))?;
                (wanted, end) = (true, Instant::now() + PATIENCE);
            }
            Ok(Message::Pong(p)) if p == [9; 8] && wanted => break,
            Ok(_) => {}
            Err(e) if e.kind() == ErrorKind::TimedOut => break,
            Err(e) => return Err(e),
        }
        if !wanted {
            n.say(&peer::ping(nonce))?;
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    Ok(wanted)
}

/// Brings a wallet up to date with what these nodes know. A node that does something wrong is left out from then on.
pub fn catch_up(w: &mut Wallet, nodes: &mut Vec<Node>, all: bool, now: u64) -> Result<()> {
    nodes.retain(|n| n.useful);
    // The headers of all of them, so one that hides some gains nothing.
    let mut at = 0;
    while at < nodes.len() {
        let more = nodes[at].headers(&w.asks(all).headers);
        match more {
            Ok(h) if w.headers(&h, now).is_ok() => at += usize::from(h.len() < HEADERS_MOST),
            _ => _ = nodes.remove(at),
        }
    }
    let nobody = || Error::new(ErrorKind::NotConnected, "no node answers");
    if nodes.is_empty() {
        return Err(nobody());
    }
    w.no_more_headers();
    loop {
        let asks = w.asks(all);
        if let Some(b) = asks.block {
            fetch(w, nodes, &b)?;
        } else if let Some((from, to)) = asks.filters {
            let blocks: Vec<Hash> = (from..=to).filter_map(|h| w.chain.at(h)).collect();
            let mut given = vec![];
            let mut i = 0;
            while i < nodes.len() {
                match nodes[i].filters(from, &blocks) {
                    Ok(f) => {
                        given.push(f);
                        i += 1;
                    }
                    Err(_) => _ = nodes.remove(i),
                }
            }
            if given.is_empty() {
                return Err(nobody());
            }
            for (n, height) in (from..=to).enumerate() {
                let some: Vec<&[u8]> = given.iter().map(|g| &g[n][..]).collect();
                if !w.filters(height, &some) {
                    break;
                }
            }
        } else {
            break;
        }
    }
    for b in w.asks(all).fees {
        fetch(w, nodes, &b)?;
    }
    Ok(())
}

fn fetch(w: &mut Wallet, nodes: &mut Vec<Node>, id: &Hash) -> Result<()> {
    while !nodes.is_empty() {
        // Not always the same one, so no single node sees all blocks that this phone wants.
        let mut r = [0; 4];
        crate::random(&mut r);
        let i = u32::from_le_bytes(r) as usize % nodes.len();
        if nodes[i].block(id).is_ok_and(|b| w.block(&b)) {
            return Ok(());
        }
        nodes.remove(i);
    }
    Err(Error::new(ErrorKind::NotConnected, "no node has the block"))
}
