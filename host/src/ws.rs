//! WebSockets (RFC 6455), as much of them as a meeting needs: the first answer, and messages of bytes.

use std::io::{Error, ErrorKind, Read, Result};

/// SHA-1 is broken and protects nothing. The standard wants it in the first answer, as a sign that both mean a WebSocket. Nothing else may use it.
fn sha1(b: &[u8]) -> [u8; 20] {
    let mut h = [0x67452301u32, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    let mut all = b.to_vec();
    all.push(0x80);
    all.resize((all.len() + 8).next_multiple_of(64) - 8, 0);
    all.extend((b.len() as u64 * 8).to_be_bytes());
    for block in all.as_chunks::<64>().0 {
        let mut w = [0u32; 80];
        for (w, b) in w.iter_mut().zip(block.as_chunks::<4>().0) {
            *w = u32::from_be_bytes(*b);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, w) in w.iter().enumerate() {
            let (f, k) = match i / 20 {
                0 => (b & c | !b & d, 0x5a827999),
                1 => (b ^ c ^ d, 0x6ed9eba1),
                2 => (b & c | b & d | c & d, 0x8f1bbcdc),
                _ => (b ^ c ^ d, 0xca62c1d6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*w);
            (e, d, c, b, a) = (d, c, b.rotate_left(30), a, t);
        }
        for (h, v) in h.iter_mut().zip([a, b, c, d, e]) {
            *h = h.wrapping_add(v);
        }
    }
    let mut out = [0; 20];
    out.as_chunks_mut::<4>().0.iter_mut().zip(h).for_each(|(o, h)| *o = h.to_be_bytes());
    out
}

fn base64(b: &[u8]) -> String {
    const L: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in b.chunks(3) {
        let n = c.iter().fold(0, |n, b| n << 8 | *b as u32) << (8 * (3 - c.len()));
        for i in 0..4 {
            out.push(if i <= c.len() { L[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

/// What the server says to a browser that wants a WebSocket, given the key that it sent.
pub fn welcome(key: &str) -> String {
    let accept = base64(&sha1(format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes()));
    format!("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n")
}

/// The head of a message of bytes with that length, as the server sends it.
pub fn head(len: usize) -> Vec<u8> {
    match len {
        0..126 => vec![0x82, len as u8],
        126..65536 => [&[0x82, 126][..], &(len as u16).to_be_bytes()].concat(),
        _ => [&[0x82, 127][..], &(len as u64).to_be_bytes()].concat(),
    }
}

/// The next message of bytes, or None if they said goodbye. Whatever else comes ends the connection.
pub fn read(r: &mut impl Read, most: usize) -> Result<Option<Vec<u8>>> {
    let bad = || Error::from(ErrorKind::InvalidData);
    let mut whole: Option<Vec<u8>> = None;
    loop {
        let mut two = [0; 2];
        r.read_exact(&mut two)?;
        let (last, kind) = (two[0] & 0x80 != 0, two[0] & 0x0f);
        if two[0] & 0x70 != 0 || two[1] & 0x80 == 0 {
            return Err(bad()); // a browser always hides what it sends, and nothing was agreed on besides
        }
        let len = match two[1] & 0x7f {
            126 => {
                let mut b = [0; 2];
                r.read_exact(&mut b)?;
                u16::from_be_bytes(b) as u64
            }
            127 => {
                let mut b = [0; 8];
                r.read_exact(&mut b)?;
                u64::from_be_bytes(b)
            }
            n => n as u64,
        };
        if len > (most - whole.as_ref().map_or(0, Vec::len)) as u64 || kind >= 8 && (len > 125 || !last) {
            return Err(bad());
        }
        let mut mask = [0; 4];
        r.read_exact(&mut mask)?;
        let mut b = vec![0; len as usize];
        r.read_exact(&mut b)?;
        b.iter_mut().enumerate().for_each(|(i, b)| *b ^= mask[i % 4]);
        match kind {
            2 if whole.is_none() => whole = Some(b),
            0 => whole.as_mut().ok_or_else(bad)?.extend(b),
            8 => return Ok(None),
            9 | 10 => continue, // browsers don't ask for a sign of life by themselves, so none has to be answered
            _ => return Err(bad()),
        }
        if last {
            return Ok(whole);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes() {
        let hex = |b: &[u8]| b.iter().map(|b| format!("{b:02x}")).collect::<String>();
        assert_eq!(hex(&sha1(b"")), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(hex(&sha1(b"abc")), "a9993e364706816aba3e25717850c26c9cd0d89d");
        let long = b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
        assert_eq!(hex(&sha1(long)), "84983e441c3bd26ebaae4aa1f95129e5e54670f1");
        assert_eq!(hex(&sha1(&[b'a'; 1_000_000])), "34aa973cd4c4daa4f61eeb2bdbad27316534016f");
        // The example in the standard.
        assert!(welcome("dGhlIHNhbXBsZSBub25jZQ==").contains("Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n"));
    }

    fn frame(first: u8, body: &[u8]) -> Vec<u8> {
        let mut b = head(body.len());
        (b[0], b[1]) = (first, b[1] | 0x80);
        b.extend([1, 2, 3, 4]);
        b.extend(body.iter().enumerate().map(|(i, b)| b ^ [1, 2, 3, 4][i % 4]));
        b
    }

    #[test]
    fn messages() {
        for n in [0, 1, 125, 126, 65535, 65536, 70000] {
            let body = vec![7; n];
            assert_eq!(read(&mut &frame(0x82, &body)[..], 70000).unwrap().unwrap(), body);
        }
        let parts = [frame(0x02, b"he"), frame(0x89, b"?"), frame(0x00, b"l"), frame(0x80, b"lo")].concat();
        assert_eq!(read(&mut &parts[..], 5).unwrap().unwrap(), b"hello");
        assert!(read(&mut &parts[..], 4).is_err(), "too long all together");
        assert!(read(&mut &frame(0x88, b"")[..], 9).unwrap().is_none());
        let mut open = frame(0x82, b"x");
        open[1] &= 0x7f;
        for bad in [open, frame(0x81, b"x"), frame(0xc2, b"x"), frame(0x80, b"x"), frame(0x09, b"x"), vec![0x82]] {
            assert!(read(&mut &bad[..], 9).is_err());
        }
        assert!(read(&mut &frame(0x82, &[0; 100])[..], 99).is_err());
    }
}
