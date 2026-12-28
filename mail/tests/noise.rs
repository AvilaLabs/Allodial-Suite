//! Random and broken input for everything that reads what strangers send. Nothing may crash, hang or let something through.
//!
//!     NOISE=500000 cargo test -p allodial-mail --release --test noise

use allodial_mail::{css, html, imap, mime, read, text, write};
use std::time::Instant;

struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % n.max(1)
    }
    fn pick<'a>(&mut self, l: &[&'a [u8]]) -> &'a [u8] {
        l[self.roll(l.len())]
    }
    /// Pieces from the list in any order, with noise in between, and then a few bytes changed.
    fn mix(&mut self, l: &[&[u8]]) -> Vec<u8> {
        let mut out = Vec::new();
        for _ in 0..self.roll(40) {
            match self.roll(12) {
                0 => out.extend((0..self.roll(8)).map(|_| self.roll(256) as u8).collect::<Vec<_>>()),
                1 => out.push(b"<>\"'&=;:()[]{}/\\ \r\n\t-!?"[self.roll(23)]),
                _ => out.extend(self.pick(l)),
            }
        }
        for _ in 0..self.roll(4) {
            if !out.is_empty() {
                let i = self.roll(out.len());
                match self.roll(3) {
                    0 => out[i] = self.roll(256) as u8,
                    1 => drop(out.remove(i)),
                    _ => out.truncate(i),
                }
            }
        }
        out
    }
}

fn runs() -> usize {
    std::env::var("NOISE").ok().and_then(|n| n.parse().ok()).unwrap_or(20_000)
}

fn each(seed: u64, l: &[&[u8]], f: impl Fn(&[u8])) {
    let mut d = Dice(seed);
    for i in 0..runs() {
        let s = d.mix(l);
        let t = Instant::now();
        f(&s);
        assert!(t.elapsed().as_millis() < 2000, "case {i} took {:?}: {}", t.elapsed(), String::from_utf8_lossy(&s));
    }
}

const HTML: &[&[u8]] = &[
    b"<p>",
    b"</p>",
    b"<div class=\"a gmail_quote\" id='b'>",
    b"</div>",
    b"<table>",
    b"<tr>",
    b"<td background=x>",
    b"</td>",
    b"</table>",
    b"<a href=\"",
    b"javascript:alert(1)",
    b"https://a.example/x",
    b"\">",
    b"</a>",
    b"<script>",
    b"</script>",
    b"<style>",
    b"</style>",
    b"<img src=\"cid:x\"",
    b"<img src=http://x onerror=alert(1)",
    b" onclick='x'",
    b" style=\"color:red;background:url(http://x)",
    b"<svg>",
    b"<math>",
    b"</svg>",
    b"<!--",
    b"-->",
    b"<![CDATA[",
    b"]]>",
    b"<iframe srcdoc='<script>'>",
    b"<form action=x>",
    b"<base href=//x>",
    b"<meta http-equiv=refresh>",
    b"&lt;script&gt;",
    b"&#60;",
    b"&#x3c;script",
    b"&amp;",
    b"&",
    b"paypal.com",
    b"<noscript>",
    b"<template>",
    b"<object data=x>",
    b"<body onload=x bgcolor=red>",
    b"text ",
    b"<li>",
    b"<ul>",
    b"<blockquote type=cite>",
    b"<plaintext>",
    b"<textarea>",
    b"<title>",
    b"<xmp>",
    b"expression(",
    b"@import url(x);",
    b"a{b:c}",
    b"@media x{",
    b"}",
    "ü\u{202e}✓".as_bytes(),
    b"<link rel=stylesheet href=http://x>",
    b"<video src=x>",
    b"<a href=vbscript:x>",
    b"<a href=\"data:text/html,x\">",
    b" href=' java\tscript:x'",
    b"<col span=99999999>",
    b"<details open ontoggle=alert(1)>",
];

/// Only our own tags, attributes and links may come out. It is read here the simple way, as everything in it is written by us.
fn harmless(h: &str) {
    let mut rest = h;
    while let Some(n) = rest.find('<') {
        rest = &rest[n + 1..];
        let end = rest.find('>').unwrap_or_else(|| panic!("an open tag in {h}"));
        let tag = &rest[..end];
        rest = &rest[end + 1..];
        let name: String = tag.trim_start_matches('/').chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
        let bad = [
            "script",
            "style",
            "svg",
            "math",
            "iframe",
            "object",
            "embed",
            "form",
            "input",
            "button",
            "base",
            "meta",
            "link",
            "template",
            "noscript",
            "title",
            "textarea",
            "xmp",
            "plaintext",
            "video",
            "audio",
            "body",
            "html",
            "head",
            "frame",
            "frameset",
        ];
        assert!(!name.is_empty() && !bad.contains(&&name[..]), "<{tag}> in {h}");
        // Outside of the quotes there are only names of attributes.
        let mut parts = tag.split('"');
        let mut key = parts.next().unwrap_or_default();
        while let Some(v) = parts.next() {
            let k = key.trim().trim_end_matches('=').rsplit(' ').next().unwrap_or_default();
            assert!(
                !k.starts_with("on")
                    && !["srcdoc", "action", "formaction", "srcset", "background", "xlink:href", "http-equiv"]
                        .contains(&k),
                "{k} in {h}"
            );
            let v = html::unescape(v);
            if k == "href" {
                assert!(
                    ["http://", "https://", "mailto:"].iter().any(|p| v.to_lowercase().starts_with(p)),
                    "{v} in {h}"
                );
            }
            if k == "src" {
                assert!(v.to_lowercase().starts_with("data:image/"), "{v} in {h}");
            }
            if k == "style" {
                sheet_is_harmless(&format!(";{v}"));
            }
            if k == "class" || k == "id" {
                assert!(v == "q" || v == "plain" || v.split(' ').all(|c| c.starts_with("m-")), "{v} in {h}");
            }
            key = parts.next().unwrap_or_default();
        }
    }
}
fn sheet_is_harmless(s: &str) {
    let l = s.to_lowercase();
    for bad in [
        "url(",
        "expression(",
        "@import",
        "@font",
        "\\",
        "<",
        ";position:",
        "{position:",
        "javascript",
        "behavior",
        "-moz-binding",
        "src:",
        "content:",
    ] {
        assert!(!l.contains(bad), "{bad} in {s}");
    }
}

#[test]
fn html_of_all_kinds() {
    each(0x5eed1, HTML, |s| {
        let s = String::from_utf8_lossy(s);
        for quotes in [false, true] {
            let c = html::clean(&s, quotes);
            harmless(&c.html);
            sheet_is_harmless(&c.sheet);
            // What came out goes through once more without a change that matters.
            harmless(&html::clean(&c.html, quotes).html);
        }
        harmless(&html::from_text(&s, true).html);
        harmless(&html::from_text(&s, false).html);
    });
}

#[test]
fn styles_of_all_kinds() {
    let l: &[&[u8]] = &[
        b"color:",
        b"red",
        b";",
        b"url(",
        b"URL(",
        b")",
        b"'",
        b"\"",
        b"background:",
        b"/*",
        b"*/",
        b"\\75rl(",
        b"{",
        b"}",
        b"@media ",
        b"@import ",
        b"screen",
        b".a",
        b"#b",
        b"expression(",
        b"!important",
        b"u/**/rl(",
        b"font-family:",
        b"position:fixed",
        b"-",
        b"(",
        b"calc(",
    ];
    each(0x5eed2, l, |s| {
        let s = String::from_utf8_lossy(s);
        sheet_is_harmless(&format!(";{}", css::style(&s, &mut css::Seen::default())));
        sheet_is_harmless(&css::sheet(&s, &mut css::Seen::default()));
    });
}

const MAIL: &[&[u8]] = &[
    b"From: ",
    b"To: a@b.c, \"x\" <y@z>\r\n",
    b"Subject: =?utf-8?B?",
    b"?=",
    b"\r\n",
    b"\r\n\r\n",
    b"--x\r\n",
    b"--x--\r\n",
    b"--y\r\n",
    b"Content-Type: multipart/mixed; boundary=x\r\n",
    b"Content-Type: multipart/alternative; boundary=\"y\"\r\n",
    b"Content-Type: text/html; charset=",
    b"utf-7",
    b"iso-2022-jp",
    b"Content-Transfer-Encoding: base64\r\n",
    b"Content-Transfer-Encoding: quoted-printable\r\n",
    b"=C3=BC=\r\n",
    b"SGVsbG8=",
    b"Content-Disposition: attachment; filename*0*=utf-8''a%",
    b"; filename*1=b",
    b" folded",
    b"\t",
    b"Date: Mon, 28 Dec 2026 12:00:00 +0100\r\n",
    b"<a@b>",
    b"References: <",
    b":",
    b";",
    b"(",
    b"\"",
    b"<",
    b"text",
    b"Content-Type: message/rfc822\r\n",
    b"Content-Type: text/calendar\r\n",
    b"format=flowed",
    b"> quoted\n",
    b"On x wrote:\n",
    b"&AGE-",
    b"+AGE-",
    b"99999999999999999999",
    b"Date: 1 Jan 99999999999 99:99:99 -9999\r\n",
];

#[test]
fn mails_of_all_kinds() {
    each(0x5eed3, MAIL, |s| {
        let l = read::look(s).s;
        assert!(!l.contains(['\r', '\n']));
        read::show(s);
        read::look(&read::trim(s));
        let m = mime::Mail::read(s);
        let mut all = vec![];
        m.body.leaves(&mut all);
        for p in all {
            p.bytes(s);
            assert!(!p.name.contains(['/', '\\', '\r', '\n', '\0']) && !p.name.starts_with('.'));
        }
        mime::people(s);
        mime::ids(s);
        mime::date(s);
        mime::Field::read(s);
        for c in ["utf-7", "utf-8", "latin1", "nonsense"] {
            text::decode(c, s);
        }
        let h = text::header(s);
        assert!(!h.contains(['\r', '\n']));
        assert_eq!(text::utf7(text::folder7(&h).as_bytes(), b'&'), h);
        text::utf7(s, b'&');
    });
}

#[test]
fn answers_of_all_kinds() {
    let l: &[&[u8]] = &[
        b"* ",
        b"1 FETCH ",
        b"(",
        b")",
        b"BODY[] ",
        b"BODY[HEADER.FIELDS (",
        b"]",
        b"{5}\r\n",
        b"{0}\r\n",
        b"{99999999999}\r\n",
        b"{",
        b"}",
        b"\r\n",
        b"\n",
        b"\"",
        b"\\",
        b"NIL",
        b"a1 OK [",
        b"] done",
        b"+ ",
        b"* SEARCH 1 2 3\r\n",
        b"UID 4",
        b"FLAGS (\\Seen)",
        b"hello",
        b"* 99999999999999 EXISTS\r\n",
    ];
    let seed = std::cell::Cell::new(1u64);
    each(0x5eed4, l, |s| {
        let mut d = Dice(seed.get());
        let (mut r, mut left) = (imap::Reader::default(), s);
        while !left.is_empty() {
            let n = 1 + d.roll(left.len().min(20));
            r.feed(&left[..n]);
            left = &left[n..];
            loop {
                match r.take() {
                    Ok(Some(a)) => imap::write(&a, &mut Default::default(), &mut vec![]),
                    Ok(None) => break,
                    Err(_) => return,
                }
            }
        }
        seed.set(d.0);
    });
}

#[test]
fn whatever_is_typed() {
    let l: &[&[u8]] = &[
        b"a",
        b"b c",
        b"@",
        b"x.example",
        b"\r\n",
        b"Bcc: x@y.z",
        b"\r\nBcc: x@y.z\r\n",
        b"=?utf-8?Q?a?=",
        b"\"",
        b"<",
        b">",
        b",",
        "ü✓😀".as_bytes(),
        b".",
        b"\n.\n",
        b"From ",
        b"--m--",
        b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        b" ",
    ];
    each(0x5eed5, l, |s| {
        let t = String::from_utf8_lossy(s).into_owned();
        let half = t.char_indices().nth(t.chars().count() / 2).map_or(0, |c| c.0);
        let (a, b) = t.split_at(half);
        let d = write::Draft {
            from: (a.into(), "me@example.org".into()),
            to: vec![(b.into(), if write::fine(a) { a.into() } else { "you@example.org".into() })],
            subject: t.clone(),
            id: "i@example.org".into(),
            answers: b.into(),
            before: vec![a.into(), b.into()],
            text: t.clone(),
            html: html::clean(&t, false).html,
            mark: "m".into(),
            files: vec![write::File { name: a.into(), kind: b.into(), id: a.into(), bytes: s.to_vec() }],
            ..Default::default()
        };
        let raw = write::write(&d).unwrap();
        let m = mime::Mail::read(&raw);
        let head = String::from_utf8_lossy(&raw).into_owned();
        let head = head.split("\r\n\r\n").next().unwrap();
        for l in head.split("\r\n") {
            let ok = [
                "Date: ",
                "From: ",
                "To: ",
                "Subject: ",
                "Message-ID: ",
                "In-Reply-To: ",
                "References: ",
                "MIME-Version: ",
                "Content-Type: ",
                " ",
            ]
            .iter()
            .any(|k| l.starts_with(k));
            assert!(ok, "{l:?} in {head}");
        }
        assert!(raw.split(|c| *c == b'\n').all(|l| l.len() < 1000 && l != b".\r"));
        assert_eq!(mime::people(&m.head.raw("from"))[0].1, "me@example.org", "{head}");
        assert_eq!(mime::people(&m.head.raw("to")).len(), 1, "{head}");
        let flat = |s: &str| s.chars().filter(|c| !c.is_whitespace() && !c.is_control()).collect::<String>();
        let text = m.find("1.1").or(m.find("1")).map(|p| p.text(&raw)).unwrap_or_default();
        assert_eq!(flat(&text), flat(&t));
        assert_eq!(flat(&m.head.text("subject")), flat(&t));
        let (show, rest) = m.shown();
        assert!(show.len() + rest.len() >= 2 && rest.iter().any(|p| p.bytes(&raw) == *s));
    });
}
