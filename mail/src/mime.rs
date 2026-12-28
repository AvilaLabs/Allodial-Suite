//! What a mail is made of: headers, texts, pictures and files. Strangers write these, so there is a limit on everything, and what
//! is broken is read as far as it goes.

use crate::text::{decode, header, loose, unbase64, unquote};
use std::ops::Range;

const HEADERS: usize = 512 << 10;
const FIELDS: usize = 1000;
const PARTS: usize = 500;
const DEEP: usize = 16;
const PEOPLE: usize = 1000;

pub struct Head<'a>(Vec<(&'a str, &'a [u8])>);

impl<'a> Head<'a> {
    /// Reads the headers, and says where the body begins.
    fn read(b: &'a [u8]) -> (Head<'a>, usize) {
        let (mut all, mut at) = (Vec::new(), 0);
        let limit = b.len().min(HEADERS);
        while at < limit {
            let mut end = at + line(&b[at..]);
            let first = &b[at..end];
            if first.iter().all(|c| matches!(c, b'\r' | b'\n')) {
                return (Head(all), end);
            }
            while matches!(b.get(end), Some(b' ' | b'\t')) && end < limit {
                end += line(&b[end..]);
            }
            let field = &b[at..end];
            match field.iter().position(|c| *c == b':') {
                Some(n) if n > 0 && field[..n].iter().all(|c| (33..127).contains(c) || *c == b' ') => {
                    if all.len() < FIELDS {
                        let name = std::str::from_utf8(&field[..n]).expect("only ASCII").trim();
                        all.push((name, &field[n + 1..]));
                    }
                }
                // Some programs leave a line of a mailbox at the top. Anything else means the body began without an empty line.
                _ if first.starts_with(b"From ") || first.starts_with(b">From ") => {}
                _ => return (Head(all), at),
            }
            at = end;
        }
        (Head(all), at)
    }

    /// The first with this name, on one line.
    pub fn raw(&self, name: &str) -> Vec<u8> {
        self.0.iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| unfold(v)).unwrap_or_default()
    }

    pub fn text(&self, name: &str) -> String {
        header(&self.raw(name)).trim().to_string()
    }

    pub fn has(&self, name: &str) -> bool {
        self.0.iter().any(|(n, _)| n.eq_ignore_ascii_case(name))
    }
}

/// How long the first line is, with its end.
fn line(b: &[u8]) -> usize {
    b.iter().position(|c| *c == b'\n').map_or(b.len(), |n| n + 1)
}

fn unfold(v: &[u8]) -> Vec<u8> {
    v.iter().filter(|c| !matches!(c, b'\r' | b'\n')).copied().collect::<Vec<_>>().trim_ascii().to_vec()
}

/// A value like `text/plain; charset=utf-8; name*0*=utf-8''a%20b`.
#[derive(Default, Debug, Clone)]
pub struct Field {
    pub value: String,
    pub more: Vec<(String, String)>,
}

impl Field {
    pub fn read(b: &[u8]) -> Field {
        let mut cut = Vec::new();
        let (mut from, mut quoted, mut i) = (0, false, 0);
        while i < b.len() {
            match b[i] {
                b'\\' if quoted => i += 1,
                b'"' => quoted = !quoted,
                b';' if !quoted => {
                    cut.push(&b[from..i]);
                    from = i + 1;
                }
                _ => {}
            }
            i += 1;
        }
        cut.push(&b[from..]);
        let value = loose(cut[0]).trim().to_ascii_lowercase();
        // The pieces of one name, by their number.
        type Piece = (String, u32, bool, Vec<u8>);
        let mut pieces: Vec<Piece> = Vec::new();
        for c in cut[1..].iter().take(100) {
            let Some(n) = c.iter().position(|c| *c == b'=') else { continue };
            let name = loose(&c[..n]).trim().to_ascii_lowercase();
            let v = c[n + 1..].trim_ascii();
            let v = match v.strip_prefix(b"\"") {
                Some(v) => {
                    let mut out = Vec::new();
                    let mut v = v.iter();
                    while let Some(c) = v.next() {
                        match c {
                            b'"' => break,
                            // Some write C:\folder\name in there, and mean it.
                            b'\\' => out.extend(v.next()),
                            c => out.push(*c),
                        }
                    }
                    out
                }
                None => v.to_vec(),
            };
            let (name, coded) = name.strip_suffix('*').map_or((&name[..], false), |n| (n, true));
            let (name, number) = name.split_once('*').map_or((name, 0), |(n, i)| (n, i.parse().unwrap_or(0)));
            pieces.push((name.to_string(), number, coded || c[..n].contains(&b'*') && number > 0, v));
        }
        pieces.sort_by_key(|p| p.1);
        let mut more: Vec<(String, String)> = Vec::new();
        for (name, ..) in &pieces {
            if more.iter().any(|(n, _)| n == name) {
                continue;
            }
            let mine: Vec<&Piece> = pieces.iter().filter(|p| p.0 == *name).collect();
            // The newer way of writing wins, if both are there.
            let coded = mine.iter().any(|p| p.2);
            let mut bytes = Vec::new();
            for p in mine.iter().filter(|p| p.2 || !coded || p.1 > 0) {
                if p.2 {
                    bytes.extend(percent(&p.3))
                } else {
                    bytes.extend(&p.3)
                }
                if !coded {
                    break;
                }
            }
            let text = if coded {
                let mut marks = bytes.iter().enumerate().filter(|(_, c)| **c == b'\'').map(|(i, _)| i);
                match (marks.next(), marks.next()) {
                    (Some(a), Some(z)) if a < 40 => decode(&loose(&bytes[..a]), &bytes[z + 1..]),
                    _ => loose(&bytes),
                }
            } else {
                header(&bytes)
            };
            more.push((name.clone(), text));
        }
        Field { value, more }
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.more.iter().find(|(n, _)| n == name).map(|(_, v)| &v[..])
    }
}

fn percent(b: &[u8]) -> Vec<u8> {
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        let hex = b.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        match hex.filter(|_| b[i] == b'%') {
            Some(c) => {
                out.push(c);
                i += 3;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct Part {
    /// Its number as IMAP counts, like `1.2`.
    pub path: String,
    pub kind: String,
    pub charset: String,
    pub name: String,
    pub id: String,
    /// It is a file to keep, whatever is in it.
    pub file: bool,
    pub inline: bool,
    pub flowed: bool,
    pub encoding: String,
    pub body: Range<usize>,
    /// For something with parts, which kind of that. The parts follow in the list.
    pub parts: Vec<Part>,
}

impl Part {
    pub fn bytes(&self, raw: &[u8]) -> Vec<u8> {
        let b = &raw[self.body.clone()];
        match &self.encoding[..] {
            "base64" => unbase64(b),
            "quoted-printable" => unquote(b, false),
            _ => b.to_vec(),
        }
    }

    pub fn text(&self, raw: &[u8]) -> String {
        let b = self.bytes(raw);
        if self.charset.is_empty() && self.kind == "text/html" {
            // Then the page may say it itself.
            let head = loose(&b[..b.len().min(2048)]).to_ascii_lowercase();
            if let Some(n) = head.find("charset=") {
                let named: String = head[n + 8..]
                    .trim_start_matches(['"', '\''])
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || "-_".contains(*c))
                    .collect();
                return decode(&named, &b);
            }
        }
        decode(&self.charset, &b)
    }

    /// All that are no containers, in order.
    pub fn leaves<'a>(&'a self, out: &mut Vec<&'a Part>) {
        if self.parts.is_empty() {
            out.push(self);
        }
        self.parts.iter().for_each(|p| p.leaves(out));
    }
}

pub struct Mail<'a> {
    pub head: Head<'a>,
    pub body: Part,
}

impl<'a> Mail<'a> {
    pub fn read(raw: &'a [u8]) -> Mail<'a> {
        let (head, at) = Head::read(raw);
        let body = part(raw, &head, at..raw.len(), "", 0, &mut 0, "text/plain");
        Mail { head, body }
    }

    /// What to show, one after the other, and everything else that is in the mail.
    pub fn shown(&self) -> (Vec<&Part>, Vec<&Part>) {
        let (mut show, mut rest) = (Vec::new(), Vec::new());
        pick(&self.body, &mut show, &mut rest);
        (show, rest)
    }

    pub fn find(&self, path: &str) -> Option<&Part> {
        let mut all = Vec::new();
        self.body.leaves(&mut all);
        all.into_iter().find(|p| p.path == path)
    }

    pub fn ids(&self, name: &str) -> Vec<String> {
        ids(&self.head.raw(name))
    }
}

fn part(raw: &[u8], head: &Head, body: Range<usize>, path: &str, deep: usize, count: &mut usize, usual: &str) -> Part {
    *count += 1;
    let kind = Field::read(&head.raw("content-type"));
    let how = Field::read(&head.raw("content-disposition"));
    let named = how.get("filename").or(kind.get("name")).unwrap_or_default();
    let mut p = Part {
        path: path.to_string(),
        kind: if kind.value.contains('/') { kind.value.clone() } else { usual.to_string() },
        charset: kind.get("charset").unwrap_or_default().to_string(),
        name: safe_name(named),
        id: loose(&head.raw("content-id")).trim_matches(['<', '>', ' ']).to_string(),
        file: how.value == "attachment",
        inline: how.value == "inline",
        flowed: kind.get("format").is_some_and(|f| f.eq_ignore_ascii_case("flowed")),
        encoding: loose(&head.raw("content-transfer-encoding")).trim().to_ascii_lowercase(),
        body: body.clone(),
        parts: vec![],
    };
    let mark = kind
        .get("boundary")
        .filter(|b| !b.is_empty() && p.kind.starts_with("multipart/"))
        .map(|b| [b"--", b.as_bytes()].concat());
    if let Some(mark) = mark.filter(|_| deep < DEEP) {
        let usual = if p.kind == "multipart/digest" { "message/rfc822" } else { "text/plain" };
        for r in pieces(raw, body, &mark) {
            if *count >= PARTS {
                break;
            }
            let (head, at) = Head::read(&raw[r.clone()]);
            let path =
                if path.is_empty() { (p.parts.len() + 1).to_string() } else { format!("{path}.{}", p.parts.len() + 1) };
            p.parts.push(part(raw, &head, r.start + at..r.end, &path, deep + 1, count, usual));
        }
    }
    if p.kind.starts_with("multipart/") && p.parts.is_empty() {
        p.kind = usual.to_string(); // its parts can't be found, so it is shown as it is
    }
    if p.path.is_empty() && p.parts.is_empty() {
        p.path = "1".into();
    }
    p
}

/// Cuts at the lines that begin with the mark. The line end before one belongs to it.
fn pieces(raw: &[u8], body: Range<usize>, mark: &[u8]) -> Vec<Range<usize>> {
    let (mut out, mut from, mut at) = (Vec::new(), None, body.start);
    while at < body.end && out.len() < PARTS {
        let end = at + line(&raw[at..body.end]);
        let rest = raw[at..end].strip_prefix(mark);
        // A mark may begin like another one that is longer.
        let last = rest.is_some_and(|r| r.starts_with(b"--") && r[2..].iter().all(u8::is_ascii_whitespace));
        if last || rest.is_some_and(|r| r.iter().all(u8::is_ascii_whitespace)) {
            if let Some(f) = from {
                let mut to = at;
                if to > f && raw[to - 1] == b'\n' {
                    to -= 1;
                }
                if to > f && raw[to - 1] == b'\r' {
                    to -= 1;
                }
                out.push(f..to.max(f));
            }
            from = Some(end);
            if last {
                return out;
            }
        }
        at = end;
    }
    if let Some(f) = from.filter(|f| *f < body.end) {
        out.push(f..body.end); // it was cut off
    }
    out
}

/// A name that can be used for a file. No folders, nothing that hides what kind it is.
pub fn safe_name(s: &str) -> String {
    let s = s.rsplit(['/', '\\']).next().unwrap_or_default();
    let odd = |c: char| {
        c.is_control()
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
    };
    let s: String = s.chars().map(|c| if odd(c) { '_' } else { c }).collect();
    let s = s.trim().trim_start_matches('.').trim_end_matches(['.', ' ']);
    let count = s.chars().count();
    // The end of a long name says what it is, so the middle goes.
    if count > 150 {
        s.chars().take(110).chain("…".chars()).chain(s.chars().skip(count - 39)).collect()
    } else {
        s.to_string()
    }
}

fn pick<'a>(p: &'a Part, show: &mut Vec<&'a Part>, rest: &mut Vec<&'a Part>) {
    let readable = |p: &Part| {
        matches!(&p.kind[..], "text/plain" | "text/html" | "text/enriched")
            && !p.file
            && (p.name.is_empty() || p.inline)
    };
    match &p.kind[..] {
        "multipart/alternative" => {
            // The last one that can be shown is the best. What is only the same in other words is left out, but nothing else is.
            let best = p.parts.iter().rposition(|p| can_show(p, &readable));
            for (i, q) in p.parts.iter().enumerate() {
                if Some(i) == best {
                    pick(q, show, rest);
                } else if !readable(q) && !q.kind.starts_with("multipart/") {
                    rest.push(q);
                } else if q.kind.starts_with("multipart/") {
                    let mut others = Vec::new();
                    q.leaves(&mut others);
                    rest.extend(others.into_iter().filter(|q| !readable(q)));
                }
            }
        }
        _ if !p.parts.is_empty() => p.parts.iter().for_each(|p| pick(p, show, rest)),
        _ if readable(p) => show.push(p),
        _ => rest.push(p),
    }
}

fn can_show(p: &Part, readable: &dyn Fn(&Part) -> bool) -> bool {
    if p.parts.is_empty() {
        readable(p)
    } else {
        p.parts.iter().any(|p| can_show(p, readable))
    }
}

/// Everything between `<` and `>` in a list of names of mails.
pub fn ids(b: &[u8]) -> Vec<String> {
    let s = loose(b);
    let mut out: Vec<String> = s
        .split('<')
        .skip(1)
        .filter_map(|x| x.split_once('>'))
        .map(|(id, _)| id.split_whitespace().collect())
        .filter(|i: &String| !i.is_empty() && i.len() < 1000)
        .take(200)
        .collect();
    if out.is_empty() && !s.trim().is_empty() && !s.contains(' ') && s.len() < 1000 {
        out.push(s.trim().to_string()); // without the brackets
    }
    out
}

/// People, as pairs of a name and an address.
pub fn people(b: &[u8]) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let (mut name, mut address, mut angle) = (Vec::new(), None::<Vec<u8>>, false);
    let mut quoted: Vec<u8> = Vec::new();
    let mut comment = Vec::new();
    let mut end = |name: &mut Vec<u8>, address: &mut Option<Vec<u8>>, quoted: &mut Vec<u8>, comment: &mut Vec<u8>| {
        let said = header(name).trim().to_string();
        // What was in quotes isn't an address, however much it looks like one.
        let name_q = header(quoted).trim().to_string();
        let (n, a) = match address.take() {
            Some(a) => (if name_q.is_empty() { said } else { format!("{name_q} {said}").trim().to_string() }, a),
            None => (header(comment).trim().to_string(), if said.contains('@') { name.clone() } else { vec![] }),
        };
        let a: String = loose(&a).chars().filter(|c| !c.is_whitespace() && !c.is_control()).take(320).collect();
        let n: String = n.chars().take(200).collect();
        if (!a.is_empty() || !n.is_empty()) && out.len() < PEOPLE {
            out.push((if n.is_empty() && a.is_empty() { name_q } else { n }, a));
        }
        name.clear();
        quoted.clear();
        comment.clear();
    };
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        i += 1;
        if angle {
            match c {
                b'>' => angle = false,
                c => address.get_or_insert_default().push(c),
            }
            continue;
        }
        match c {
            b'"' => {
                while i < b.len() && b[i] != b'"' {
                    if b[i] == b'\\' && i + 1 < b.len() {
                        i += 1;
                    }
                    quoted.push(b[i]);
                    i += 1;
                }
                i += 1;
                // "a.b"@example.com is an address after all.
                if b.get(i) == Some(&b'@') {
                    name.append(&mut quoted);
                }
            }
            b'(' => {
                let mut deep = 1;
                while i < b.len() && deep > 0 {
                    match b[i] {
                        b'(' => deep += 1,
                        b')' => deep -= 1,
                        b'\\' => i += 1,
                        c => comment.push(c),
                    }
                    i += 1;
                }
            }
            b'<' => {
                angle = true;
                address = Some(vec![]);
            }
            b',' | b';' => end(&mut name, &mut address, &mut quoted, &mut comment),
            // The name of a group. Those in it follow.
            b':' if address.is_none() => {
                name.clear();
                quoted.clear();
            }
            c => name.push(c),
        }
    }
    end(&mut name, &mut address, &mut quoted, &mut comment);
    out
}

/// The time in milliseconds since 1970, from one of the many ways to write it.
pub fn date(b: &[u8]) -> Option<i64> {
    let s = loose(b);
    let s = s.split('(').next()?;
    let mut w = s.split([' ', ',', '-', '\t']).filter(|w| !w.is_empty()).peekable();
    if w.peek()?.chars().all(char::is_alphabetic) {
        w.next();
    }
    let mut day = w.next()?;
    let mut month = w.next()?;
    if day.parse::<u32>().is_err() {
        std::mem::swap(&mut day, &mut month);
    }
    let day: i64 = day.parse().ok().filter(|d| (1..=31).contains(d))?;
    let month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
        .iter()
        .position(|m| month.to_ascii_lowercase().starts_with(m))? as i64;
    let mut year = w.next()?;
    let mut time = w.next()?;
    if year.contains(':') {
        std::mem::swap(&mut year, &mut time); // as in C: Mon Jan  2 15:04:05 2006
    }
    let year: i64 = year.parse().ok()?;
    let year = match year {
        0..=49 => 2000 + year,
        50..=999 => 1900 + year,
        1900..=9999 => year,
        _ => return None,
    };
    let mut t = time.split([':', '.']).map(|x| x.parse::<i64>().unwrap_or(0));
    let (h, m, sec) = (t.next()?, t.next().unwrap_or(0), t.next().unwrap_or(0));
    if !(0..24).contains(&h) || !(0..60).contains(&m) || !(0..=60).contains(&sec) {
        return None;
    }
    // The minus was cut away above, so it is looked for here.
    let zone = s.trim_end().rsplit([' ', '\t']).next().unwrap_or_default();
    let n = |a: usize| zone.get(a..a + 2).and_then(|z| z.parse::<i64>().ok()).unwrap_or(0);
    let off = match zone.as_bytes().first() {
        Some(b'+') if zone.len() == 5 => n(1) * 60 + n(3),
        Some(b'-') if zone.len() == 5 => -(n(1) * 60 + n(3)),
        _ => match zone {
            "EST" | "CDT" => -300,
            "EDT" => -240,
            "CST" | "MDT" => -360,
            "MST" | "PDT" => -420,
            "PST" => -480,
            _ => 0,
        },
    };
    // Days since 1970, by the calendar that begins in March.
    let y = if month < 2 { year - 1 } else { year };
    let (era, m2) = (y.div_euclid(400), (month + 10) % 12);
    let yoe = y - era * 400;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + (153 * m2 + 2) / 5 + day - 1 - 719_468;
    Some(((days * 24 + h) * 60 + m - off) * 60_000 + sec * 1000)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mail_with_everything() {
        let raw = b"From: =?utf-8?Q?Ana_Ru=C3=ADz?= <ana@example.org>\r\nSubject: Hi\r\n there\r\nContent-Type: multipart/mixed; boundary=\"a b\"\r\n\r\npreamble\r\n--a b\r\n\
            Content-Type: multipart/alternative; boundary=c\r\n\r\n--c\r\n\r\nplain\r\n--c\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<b>f=C3=BCr</b>\r\n--c\r\nContent-Type: text/calendar; method=REQUEST\r\n\r\nBEGIN:VCALENDAR\r\n--c--\r\n\
            --a b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename*0*=utf-8''%e2%82%ac%20; filename*1=\"bill.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVs\r\nbG8=\r\n--a b--\r\nepilogue";
        let m = Mail::read(raw);
        assert_eq!(
            (m.head.text("subject"), people(&m.head.raw("from"))),
            ("Hi there".into(), vec![("Ana Ruíz".into(), "ana@example.org".into())])
        );
        let (show, rest) = m.shown();
        assert_eq!(show.iter().map(|p| (&p.path[..], p.text(raw))).collect::<Vec<_>>(), [("1.2", "<b>für</b>".into())]);
        assert_eq!(
            rest.iter().map(|p| (&p.path[..], &p.kind[..], &p.name[..], p.bytes(raw).len())).collect::<Vec<_>>(),
            [("1.3", "text/calendar", "", 15), ("2", "application/pdf", "€ bill.pdf", 5)]
        );
        assert_eq!(m.find("2").unwrap().bytes(raw), b"Hello");
    }

    #[test]
    fn mails_that_are_broken() {
        for raw in [
            &b""[..],
            b"\r\n",
            b"no header at all",
            b"A: b",
            b"Content-Type: multipart/mixed; boundary=x\r\n\r\nnothing",
            b"Content-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\n--x\r\n--x--",
            b"Content-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\n\r\ncut of",
        ] {
            let m = Mail::read(raw);
            let (a, b) = m.shown();
            for p in a.iter().chain(&b) {
                p.text(raw);
            }
        }
        // Boxes in boxes in boxes.
        let mut bomb = b"Content-Type: multipart/mixed; boundary=x\r\n\r\n".to_vec();
        for _ in 0..5000 {
            bomb.extend_from_slice(b"--x\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n");
        }
        let m = Mail::read(&bomb);
        let mut all = vec![];
        m.body.leaves(&mut all);
        assert!(all.len() <= PARTS);
    }

    #[test]
    fn people_in_all_ways() {
        let p =
            |s: &str| people(s.as_bytes()).into_iter().map(|(n, a)| format!("{n}|{a}")).collect::<Vec<_>>().join(" ");
        for (a, b) in [
            ("a@b.c", "|a@b.c"),
            ("<a@b.c>", "|a@b.c"),
            ("A B <a@b.c>, \"C, D\" <c@d.e>", "A B|a@b.c C, D|c@d.e"),
            ("\"real@bank.example\" <x@y.z>", "real@bank.example|x@y.z"),
            ("a@b.c (Ana)", "Ana|a@b.c"),
            ("Friends: a@b.c, B <b@b.c>;", "|a@b.c B|b@b.c"),
            ("undisclosed-recipients:;", ""),
            ("=?utf-8?B?4pyT?= <a@b.c>", "✓|a@b.c"),
            ("\"a b\"@c.d", "|ab@c.d"),
            (",,;", ""),
        ] {
            assert_eq!(p(a), b, "{a}");
        }
    }

    #[test]
    fn times() {
        for (s, t) in [
            ("Mon, 28 Dec 2026 12:00:00 +0000", 1_798_459_200_000),
            ("28 Dec 2026 13:00:00 +0100 (CET)", 1_798_459_200_000),
            ("Mon, 28 Dec 26 07:00:00 EST", 1_798_459_200_000),
            ("Mon, 28 Dec 2026 04:00:00 -0800", 1_798_459_200_000),
            ("Mon Dec 28 12:00:00 2026", 1_798_459_200_000),
            ("1 Jan 1970 00:00 GMT", 0),
            ("29 Feb 2000 00:00:00 +0000", 951_782_400_000),
        ] {
            assert_eq!(date(s.as_bytes()), Some(t), "{s}");
        }
        for s in ["", "yesterday", "40 Dec 2026 1:1:1", "1 Foo 2026 1:1:1", "Mon,"] {
            assert_eq!(date(s.as_bytes()), None, "{s}");
        }
    }

    #[test]
    fn names_of_files() {
        for (a, b) in [
            ("../../etc/passwd", "passwd"),
            ("C:\\x\\bill.pdf", "bill.pdf"),
            (".bashrc", "bashrc"),
            ("exe.\u{202e}fdp.exe", "exe._fdp.exe"),
            ("a\r\nb", "a__b"),
            ("", ""),
        ] {
            assert_eq!(safe_name(a), b);
        }
        assert!(safe_name(&"x".repeat(999)).chars().count() == 150);
    }
}
