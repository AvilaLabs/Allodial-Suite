//! Letters. Mails come in the encodings of forty years. The browser knows them all, so it is asked for everything but the usual two.

/// Text whose encoding nobody named: UTF-8 if it can be that, and otherwise what Windows used in the West.
pub fn loose(b: &[u8]) -> String {
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => b.iter().map(|c| western(*c)).collect(),
    }
}

fn western(c: u8) -> char {
    const HIGH: [u16; 32] = [
        0x20AC, 0x81, 0x201A, 0x192, 0x201E, 0x2026, 0x2020, 0x2021, 0x2C6, 0x2030, 0x160, 0x2039, 0x152, 0x8D, 0x17D,
        0x8F, 0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x2DC, 0x2122, 0x161, 0x203A, 0x153, 0x9D,
        0x17E, 0x178,
    ];
    if (0x80..0xa0).contains(&c) {
        char::from_u32(HIGH[c as usize - 0x80].into()).expect("in the table")
    } else {
        c as char
    }
}

pub fn decode(charset: &str, b: &[u8]) -> String {
    let c = charset.trim().trim_matches(['"', '\'']).to_ascii_lowercase();
    match &c[..] {
        "" | "us-ascii" | "ascii" | "unknown-8bit" | "x-unknown" | "default" => loose(b),
        "utf-8" | "utf8" => String::from_utf8(b.to_vec()).unwrap_or_else(|_| {
            if b.len() < 200 {
                loose(b)
            } else {
                String::from_utf8_lossy(b).into_owned()
            }
        }),
        "iso-8859-1" | "latin1" | "windows-1252" | "cp1252" => b.iter().map(|c| western(*c)).collect(),
        "utf-7" | "unicode-1-1-utf-7" => utf7(b, b'+'),
        _ => by_browser(&c, b).unwrap_or_else(|| loose(b)),
    }
}

#[cfg(target_arch = "wasm32")]
fn by_browser(charset: &str, b: &[u8]) -> Option<String> {
    #[link(wasm_import_module = "page")]
    extern "C" {
        /// Gives how long the text is in UTF-8, or -1 if the browser doesn't know this encoding. `decoded` puts it into memory.
        fn decode(name: *const u8, name_len: usize, at: *const u8, len: usize) -> i32;
        fn decoded(to: *mut u8);
    }
    let n = usize::try_from(unsafe { decode(charset.as_ptr(), charset.len(), b.as_ptr(), b.len()) }).ok()?;
    let mut out = vec![0; n];
    unsafe { decoded(out.as_mut_ptr()) };
    Some(String::from_utf8_lossy(&out).into_owned())
}
#[cfg(not(target_arch = "wasm32"))]
fn by_browser(_: &str, _: &[u8]) -> Option<String> {
    None
}

/// UTF-7. The names of folders come in a kind of it that uses `&` and a comma.
pub fn utf7(b: &[u8], shift: u8) -> String {
    let (mut out, mut i) = (String::new(), 0);
    while i < b.len() {
        if b[i] != shift {
            let n = b[i..].iter().position(|c| *c == shift).unwrap_or(b.len() - i);
            out.push_str(&loose(&b[i..i + n]));
            i += n;
            continue;
        }
        let from = i + 1;
        let (mut bits, mut have, mut units) = (0u32, 0, Vec::new());
        i = from;
        while let Some(v) = b
            .get(i)
            .filter(|c| !matches!(c, b'-' | b'_'))
            .and_then(|c| six(if *c == b',' && shift == b'&' { b'/' } else { *c }))
        {
            bits = bits << 6 | v as u32;
            have += 6;
            if have >= 16 {
                have -= 16;
                units.push((bits >> have) as u16);
                bits &= (1 << have) - 1;
            }
            i += 1;
        }
        if i == from {
            out.push(shift as char);
        }
        out.push_str(&String::from_utf16_lossy(&units));
        if b.get(i) == Some(&b'-') {
            i += 1;
        }
    }
    out
}

/// The name of a folder, the way servers without UTF-8 want it.
pub fn folder7(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        if (' '..='~').contains(&c) {
            out.push(c);
            if c == '&' {
                out.push('-');
            }
            rest = &rest[c.len_utf8()..];
            continue;
        }
        let n = rest.find(|c| (' '..='~').contains(&c)).unwrap_or(rest.len());
        let b: Vec<u8> = rest[..n].encode_utf16().flat_map(u16::to_be_bytes).collect();
        out.push('&');
        out.push_str(base64(&b).trim_end_matches('=').replace('/', ",").as_str());
        out.push('-');
        rest = &rest[n..];
    }
    out
}

pub fn six(c: u8) -> Option<u8> {
    Some(match c {
        b'A'..=b'Z' => c - b'A',
        b'a'..=b'z' => c - b'a' + 26,
        b'0'..=b'9' => c - b'0' + 52,
        b'+' | b'-' => 62,
        b'/' | b'_' => 63,
        _ => return None,
    })
}

const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn base64(b: &[u8]) -> String {
    let mut out = String::with_capacity(b.len() * 4 / 3 + 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { DIGITS[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
        }
    }
    out
}

/// Passes over what doesn't belong there, as mails have line ends and worse in the middle.
pub fn unbase64(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len() * 3 / 4);
    let (mut bits, mut have) = (0u32, 0);
    for c in b {
        if *c == b'=' {
            (bits, have) = (0, 0); // several pieces behind each other each have their own end
            continue;
        }
        let Some(v) = six(*c).filter(|_| !matches!(c, b'-' | b'_')) else { continue };
        bits = (bits << 6 | v as u32) & 0xffffff;
        have += 6;
        if have >= 8 {
            have -= 8;
            out.push((bits >> have) as u8);
        }
    }
    out
}

/// Quoted-printable. In a header a `_` is a space and there are no lines.
pub fn unquote(b: &[u8], header: bool) -> Vec<u8> {
    let hex = |c: Option<&u8>| c.and_then(|c| (*c as char).to_digit(16)).map(|d| d as u8);
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'=' => {
                if let (Some(a), Some(z)) = (hex(b.get(i + 1)), hex(b.get(i + 2))) {
                    out.push(a << 4 | z);
                    i += 3;
                    continue;
                }
                // A line that goes on, maybe with spaces that a server on the way has added.
                let blank = b[i + 1..].iter().take_while(|c| matches!(c, b' ' | b'\t' | b'\r')).count();
                match b.get(i + 1 + blank) {
                    Some(b'\n') => i += blank + 2,
                    None => i = b.len(),
                    _ => {
                        out.push(b'=');
                        i += 1;
                    }
                }
            }
            b'_' if header => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    out
}

/// A header with words like `=?utf-8?B?…?=` in it.
pub fn header(b: &[u8]) -> String {
    let mut out = String::new();
    // Bytes of one encoding, since a letter may be cut in two between words.
    let mut held: Option<(String, Vec<u8>)> = None;
    let let_go = |held: &mut Option<(String, Vec<u8>)>, out: &mut String| {
        if let Some((c, b)) = held.take() {
            out.push_str(&decode(&c, &b));
        }
    };
    let (mut i, mut plain) = (0, 0);
    while let Some(n) = b[i..].windows(2).position(|w| w == b"=?") {
        let at = i + n;
        let Some((charset, bytes, end)) = word(&b[at..]) else {
            i = at + 2;
            continue;
        };
        let before = &b[plain..at];
        // Space between two such words doesn't count.
        if held.is_none() || !before.iter().all(u8::is_ascii_whitespace) {
            let_go(&mut held, &mut out);
            out.push_str(&loose(before));
        }
        match &mut held {
            Some((c, all)) if *c == charset => all.extend(bytes),
            _ => {
                let_go(&mut held, &mut out);
                held = Some((charset, bytes));
            }
        }
        i = at + end;
        plain = i;
    }
    let_go(&mut held, &mut out);
    out.push_str(&loose(&b[plain..]));
    // Nothing in a header may break the line it is shown in, or turn the direction of what follows.
    out.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .filter(|c| !matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
        .collect()
}

fn word(b: &[u8]) -> Option<(String, Vec<u8>, usize)> {
    let mut marks = b[2..].iter().take(1000).enumerate().filter(|(_, c)| **c == b'?').map(|(i, _)| i + 2);
    let (one, two) = (marks.next()?, marks.next()?);
    let end = marks.find(|i| b.get(i + 1) == Some(&b'='))?;
    let charset = std::str::from_utf8(&b[2..one]).ok()?.split('*').next()?.to_ascii_lowercase();
    let body = &b[two + 1..end];
    let bytes = match &b[one + 1..two] {
        b"B" | b"b" => unbase64(body),
        b"Q" | b"q" => unquote(body, true),
        _ => return None,
    };
    Some((charset, bytes, end + 2))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_in_headers() {
        for (a, b) in [
            ("plain", "plain"),
            ("=?utf-8?Q?Gr=C3=BC=C3=9Fe_an_alle?=", "Grüße an alle"),
            ("=?UTF-8?B?R3LDvMOf?=\r\n =?UTF-8?B?ZQ==?=", "Grüße"),
            ("=?utf-8?B?4pw=?= =?utf-8?B?kw==?=", "✓"),
            ("Re: =?iso-8859-1?q?caf=e9?= at 5", "Re: café at 5"),
            ("=?iso-8859-1*de?q?caf=e9?=", "café"),
            ("=?utf-8?Q?a?b?=", "a?b"),
            ("=?bad", "=?bad"),
            ("=?x?Z?abc?=", "=?x?Z?abc?="),
            ("a =?utf-8?Q?=0D=0ABcc:_x?= b", "a   Bcc: x b"),
            ("caf\u{e9}", "café"),
        ] {
            assert_eq!(header(a.as_bytes()), b, "{a}");
        }
        assert_eq!(header(b"caf\xe9 \x93x\x94"), "café “x”");
    }

    #[test]
    fn names_of_folders() {
        for (a, b) in [
            ("Entw&APw-rfe", "Entwürfe"),
            ("&ZeVnLIqe-", "日本語"),
            ("A&-B", "A&B"),
            ("Sent Items", "Sent Items"),
            ("&2D3eAA-", "😀"),
        ] {
            assert_eq!(utf7(a.as_bytes(), b'&'), b);
            assert_eq!(folder7(b), a);
        }
    }

    #[test]
    fn both_ways() {
        for n in 0..40u8 {
            let b: Vec<u8> = (0..n).map(|i| i.wrapping_mul(37)).collect();
            assert_eq!(unbase64(base64(&b).as_bytes()), b);
        }
        assert_eq!(unquote(b"a=3Db=\r\nc= \nd =zz", false), b"a=bcd =zz");
        assert_eq!(unbase64(b"SGVs\r\nbG8h"), b"Hello!");
    }
}
