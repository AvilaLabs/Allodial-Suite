//! What the worker that reads mails can ask for. Numbers are four bytes, the largest first, and pieces have their length in front.

use crate::json::Json;
use crate::mime::{date, people, Mail, Part};
use crate::text::{folder7, loose, utf7};
use crate::write::{Draft, File};
use crate::{html, write};

/// JSON, and bytes that it points into.
pub fn with_bytes(j: &Json, bytes: &[u8]) -> Vec<u8> {
    [&(j.s.len() as u32).to_be_bytes()[..], j.s.as_bytes(), bytes].concat()
}

struct Pieces<'a>(&'a [u8]);

impl<'a> Iterator for Pieces<'a> {
    type Item = &'a [u8];
    fn next(&mut self) -> Option<&'a [u8]> {
        let (n, rest) = self.0.split_first_chunk::<4>()?;
        let (a, b) = rest.split_at_checked(u32::from_be_bytes(*n) as usize)?;
        self.0 = b;
        Some(a)
    }
}

pub fn answer(what: u32, input: &[u8]) -> Result<Vec<u8>, String> {
    let odd = || "The page asked for something odd.".to_string();
    let mut p = Pieces(input);
    match what {
        20 => Ok(look(input).s.into_bytes()),
        21 => {
            let path = loose(p.next().ok_or_else(odd)?);
            let raw = p.next().ok_or_else(odd)?;
            Ok(Mail::read(raw).find(&path).map(|part| part.bytes(raw)).unwrap_or_default())
        }
        22 => Ok(show(input).s.into_bytes()),
        // What somebody writes or pastes goes through the same as what comes from strangers.
        23 => Ok(cleaned(&html::clean(&loose(input), false)).s.into_bytes()),
        24 => write::write(&draft(p).ok_or_else(odd)?),
        25 => Ok(utf7(input, b'&').into_bytes()),
        26 => Ok(folder7(&loose(input)).into_bytes()),
        27 => Ok(digest(input)),
        28 => Ok(trim(input)),
        _ => Err(odd()),
    }
}

/// SHA-256 as rustls has it. It gives a mail a name that is the same on every computer.
pub fn digest(b: &[u8]) -> Vec<u8> {
    use rustls::crypto::ring::cipher_suite::TLS13_AES_128_GCM_SHA256;
    let suite = TLS13_AES_128_GCM_SHA256.tls13().expect("a suite of TLS 1.3");
    suite.common.hash_provider.hash(b).as_ref().to_vec()
}

/// The beginning of a large mail, without what there is of its files. They are fetched when somebody opens them.
pub fn trim(raw: &[u8]) -> Vec<u8> {
    let m = Mail::read(raw);
    let mut all = m.shown().1;
    all.sort_by_key(|p| p.body.start);
    let (mut out, mut at) = (Vec::with_capacity(raw.len()), 0);
    for p in all {
        if p.body.len() > 1000 && p.body.start >= at {
            out.extend_from_slice(&raw[at..p.body.start]);
            at = p.body.end;
        }
    }
    out.extend_from_slice(&raw[at..]);
    out
}

fn list_people(j: &mut Json, key: &str, m: &Mail) {
    j.key(key).list(|j| {
        for (name, address) in people(&m.head.raw(key)) {
            j.list(|j| {
                j.text(&name);
                j.text(&address);
            });
        }
    });
}

/// What it says at the top and what is in it.
pub fn look(raw: &[u8]) -> Json {
    let m = Mail::read(raw);
    let (shown, rest) = m.shown();
    let mut j = Json::default();
    j.object(|j| {
        for k in ["from", "to", "cc", "bcc", "reply-to"] {
            list_people(j, k, &m);
        }
        j.key("subject").text(&m.head.text("subject"));
        match date(&m.head.raw("date")) {
            Some(t) => j.key("date").plain(t),
            None => j.key("date").plain("null"),
        }
        j.key("id").text(m.ids("message-id").first().map_or("", |s| s));
        j.key("answers").list(|j| m.ids("in-reply-to").iter().for_each(|i| j.text(i)));
        j.key("before").list(|j| m.ids("references").iter().for_each(|i| j.text(i)));
        j.key("checked").text(&loose(&m.head.raw("authentication-results")).chars().take(2000).collect::<String>());
        j.key("leave").text(&loose(&m.head.raw("list-unsubscribe")).chars().take(2000).collect::<String>());
        j.key("list").plain(m.head.has("list-id") || m.head.has("list-unsubscribe"));
        let file = |p: &Part, j: &mut Json| {
            j.object(|j| {
                j.key("path").text(&p.path);
                j.key("kind").text(&p.kind);
                j.key("name").text(&p.name);
                j.key("id").text(&p.id);
                j.key("file").plain(p.file);
                j.key("size").plain(if p.encoding == "base64" {
                    p.body.len() / 78 * 57 + p.body.len() % 78 * 3 / 4
                } else {
                    p.body.len()
                });
            });
        };
        j.key("shown").list(|j| shown.iter().for_each(|p| file(p, j)));
        j.key("files").list(|j| rest.iter().for_each(|p| file(p, j)));
        // The words, without what is repeated from the mails before.
        let mut words = String::new();
        for p in &shown {
            let t = p.text(raw);
            let t =
                if p.kind == "text/html" { html::clean(&t, false).text } else { html::from_text(&t, p.flowed).text };
            words.push_str(&t);
            words.push('\n');
            if words.len() > 200_000 {
                break;
            }
        }
        j.key("words").text(&words.chars().take(200_000).collect::<String>());
    });
    j
}

fn cleaned(c: &html::Cleaned) -> Json {
    let mut j = Json::default();
    j.object(|j| fill(c, j));
    j
}

fn fill(c: &html::Cleaned, j: &mut Json) {
    j.key("html").text(&c.html);
    j.key("sheet").text(&c.sheet);
    j.key("remote").plain(c.remote);
    j.key("lies").plain(c.lies);
    j.key("colored").plain(c.colored);
    j.key("cut").plain(c.cut);
    j.key("text").text(&c.text);
    j.key("pictures").list(|j| c.pictures.iter().for_each(|p| j.text(p)));
}

/// Its texts, clean and ready for the frame.
pub fn show(raw: &[u8]) -> Json {
    let m = Mail::read(raw);
    let mut j = Json::default();
    j.list(|j| {
        for p in m.shown().0.into_iter().take(50) {
            let t = p.text(raw);
            let c = if p.kind == "text/html" { html::clean(&t, true) } else { html::from_text(&t, p.flowed) };
            j.object(|j| {
                j.key("plain").plain(p.kind != "text/html");
                fill(&c, j);
            });
        }
    });
    j
}

/// Pairs of a word and what belongs to it.
fn draft(mut p: Pieces) -> Option<Draft> {
    let mut d = Draft::default();
    while let Some(key) = p.next() {
        let v = p.next()?;
        let person = |v: &[u8]| {
            let s = loose(v);
            let (a, n) = s.split_once('\n').unwrap_or((&s, ""));
            (n.to_string(), a.to_string())
        };
        match key {
            b"from" => d.from = person(v),
            b"to" => d.to.push(person(v)),
            b"cc" => d.cc.push(person(v)),
            b"subject" => d.subject = loose(v),
            b"id" => d.id = loose(v),
            b"answers" => d.answers = loose(v),
            b"before" => d.before.push(loose(v)),
            b"when" => d.when = loose(v).parse().ok()?,
            b"text" => d.text = loose(v),
            b"html" => d.html = loose(v),
            b"mark" => d.mark = loose(v),
            b"calendar" => d.calendar = loose(v).split_once('\n').map(|(a, b)| (a.into(), b.into())),
            b"file" => {
                let mut f = Pieces(v);
                let (name, kind, id) = (loose(f.next()?), loose(f.next()?), loose(f.next()?));
                d.files.push(File { name, kind, id, bytes: f.next()?.to_vec() });
            }
            _ => return None,
        }
    }
    Some(d)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_name_and_a_short_form() {
        assert_eq!(super::digest(b"abc")[..4], [0xba, 0x78, 0x16, 0xbf]);
        let raw = format!("Content-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\n\r\nHello\r\n--x\r\nContent-Type: application/pdf; name=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n{}\r\n--x\r\nContent-Type: text/plain\r\n\r\nBye\r\n--x--\r\n", "QUJD".repeat(1000));
        let short = String::from_utf8(super::trim(raw.as_bytes())).unwrap();
        assert!(
            short.len() < 300 && short.contains("Hello") && short.contains("Bye") && short.contains("a.pdf"),
            "{short}"
        );
        assert_eq!(super::trim(&raw.as_bytes()[..2000]).len(), raw.find("QUJD").unwrap());
    }
}
