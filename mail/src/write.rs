//! Makes a mail. It says no more than it has to: no name of the program, no address of the computer, no time zone. Nothing that
//! somebody typed can begin a header of its own.

use crate::text::base64;

/// What goes into a mail. The page has checked the addresses, and they are checked again here.
#[derive(Default)]
pub struct Draft {
    pub from: (String, String),
    pub to: Vec<(String, String)>,
    pub cc: Vec<(String, String)>,
    pub subject: String,
    /// Its own name, without the brackets, and those of the mails it answers.
    pub id: String,
    pub answers: String,
    pub before: Vec<String>,
    /// Milliseconds since 1970.
    pub when: i64,
    pub text: String,
    pub html: String,
    pub files: Vec<File>,
    /// Random, to tell the parts apart.
    pub mark: String,
    /// An invitation or an answer to one, with what it is, like `REPLY`.
    pub calendar: Option<(String, String)>,
}

pub struct File {
    pub name: String,
    pub kind: String,
    /// Its name in the mail, if the text shows it.
    pub id: String,
    pub bytes: Vec<u8>,
}

/// An address as it can stand in a header or be told to a server.
pub fn fine(a: &str) -> bool {
    let Some((who, host)) = a.rsplit_once('@') else { return false };
    let atom = |c: char| c.is_ascii_alphanumeric() || "!#$%&'*+-/=?^_`{|}~.".contains(c);
    !who.is_empty()
        && who.len() < 65
        && who.chars().all(atom)
        && !host.is_empty()
        && host.len() < 254
        && host.chars().all(|c| c.is_ascii_alphanumeric() || "-.".contains(c))
        && !host.starts_with(['.', '-'])
        && !host.ends_with(['.', '-'])
        && !host.contains("..")
}

fn token(s: &str) -> bool {
    !s.is_empty() && s.len() < 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || "!#$&^_.+-".contains(c))
}

fn id(s: &str) -> bool {
    !s.is_empty() && s.len() < 900 && s.chars().all(|c| ('!'..='~').contains(&c) && !"<>".contains(c))
}

/// A line in a header, in words like `=?utf-8?B?…?=` where it has to be.
fn words(s: &str, used: usize) -> String {
    let s: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let s = s.trim();
    if s.chars().all(|c| (' '..='~').contains(&c)) && !s.contains("=?") {
        // Broken only where a space is, and a line that has none stays whole.
        let (mut out, mut long) = (String::new(), used);
        for (i, w) in s.split(' ').enumerate() {
            if i > 0 {
                if long + w.len() > 75 && !w.is_empty() && !out.ends_with(' ') {
                    out.push_str("\r\n ");
                    long = 1;
                } else {
                    out.push(' ');
                    long += 1;
                }
            }
            out.push_str(w);
            long += w.len();
        }
        if out.lines().all(|l| l.len() < 900) {
            return out;
        }
    }
    coded(s, used)
}

fn coded(s: &str, used: usize) -> String {
    let s: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let (mut all, mut some) = (Vec::new(), String::new());
    for c in s.chars() {
        let room = if all.is_empty() { 45usize.saturating_sub(used / 2) } else { 45 };
        if some.len() + c.len_utf8() > room.max(12) {
            all.push(std::mem::take(&mut some));
        }
        some.push(c);
    }
    all.push(some);
    all.iter().map(|w| format!("=?utf-8?B?{}?=", base64(w.as_bytes()))).collect::<Vec<_>>().join("\r\n ")
}

fn person((name, address): &(String, String)) -> Result<String, String> {
    if !fine(address) {
        return Err(format!("{address} isn’t an address that mail can be sent to."));
    }
    let name = name.trim();
    if name.is_empty() || name == address {
        return Ok(address.clone());
    }
    let plain =
        name.chars().all(|c| c.is_ascii_alphanumeric() || " !#$%&'*+-/=?^_`{|}~".contains(c)) && !name.contains("=?");
    let ascii = name.chars().all(|c| (' '..='~').contains(&c)) && !name.contains("=?");
    Ok(if plain && name.len() < 60 {
        format!("{name} <{address}>")
    } else if ascii && name.len() < 60 {
        format!("\"{}\" <{address}>", name.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        format!("{}\r\n <{address}>", coded(name, 10))
    })
}

fn people(name: &str, all: &[(String, String)]) -> Result<String, String> {
    if all.is_empty() {
        return Ok(String::new());
    }
    Ok(format!("{name}: {}\r\n", all.iter().map(person).collect::<Result<Vec<_>, _>>()?.join(",\r\n ")))
}

/// In UTC, so it doesn't say where in the world you are.
pub fn date(ms: i64) -> String {
    let (days, s) = (ms.div_euclid(86_400_000), ms.div_euclid(1000).rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, (mp + 2) % 12);
    let y = yoe + era * 400 + i64::from(m < 2);
    let day = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][days.rem_euclid(7) as usize];
    let month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m as usize];
    format!("{day}, {d} {month} {y} {:02}:{:02}:{:02} +0000", s / 3600, s / 60 % 60, s % 60)
}

fn quoted(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 5 / 4);
    for l in s.replace("\r\n", "\n").replace('\r', "\n").split('\n') {
        let b = l.as_bytes();
        let mut long = 0;
        for (i, c) in b.iter().enumerate() {
            let last = i + 1 == b.len();
            // A dot alone in a line would end the mail, "From " upsets old mailboxes, and two dashes may begin the next part.
            let plain = matches!(c, b'!'..=b'<' | b'>'..=b'~') && !(long == 0 && matches!(c, b'.' | b'F' | b'-'))
                || matches!(c, b' ' | b'\t') && !last;
            let more = if plain { 1 } else { 3 };
            if long + more > 75 {
                out.push_str("=\r\n");
                long = 0;
            }
            let plain = plain && !(long == 0 && matches!(c, b'.' | b'F' | b'-'));
            if plain {
                out.push(*c as char)
            } else {
                out.push_str(&format!("={c:02X}"))
            }
            long += if plain { 1 } else { 3 };
        }
        out.push_str("\r\n");
    }
    out.truncate(out.len() - 2);
    out
}

fn lines64(b: &[u8]) -> String {
    let mut out = String::with_capacity(b.len() * 7 / 5);
    for c in b.chunks(57) {
        out.push_str(&base64(c));
        out.push_str("\r\n");
    }
    out
}

/// `; filename="…"`, and in the newer way if the name needs it.
fn file_name(key: &str, name: &str) -> String {
    let name = crate::mime::safe_name(name);
    let name = if name.is_empty() { "file".to_string() } else { name };
    if name.chars().all(|c| (' '..='~').contains(&c) && !"\"\\".contains(c)) {
        return format!(";\r\n {key}=\"{name}\"");
    }
    let mut s = String::new();
    let (mut n, mut long) = (0, 0);
    s.push_str(&format!(";\r\n {key}*0*=utf-8''"));
    for c in name.bytes() {
        if long > 50 {
            n += 1;
            long = 0;
            s.push_str(&format!(";\r\n {key}*{n}*="));
        }
        if c.is_ascii_alphanumeric() || b"-._".contains(&c) {
            s.push(c as char);
            long += 1;
        } else {
            s.push_str(&format!("%{c:02X}"));
            long += 3;
        }
    }
    s
}

fn wrap(kind: &str, mark: &str, parts: Vec<String>) -> String {
    let mut s = format!("Content-Type: multipart/{kind};\r\n boundary=\"{mark}\"\r\n\r\n");
    for p in parts {
        s.push_str(&format!("--{mark}\r\n{p}\r\n"));
    }
    s.push_str(&format!("--{mark}--\r\n"));
    s
}

pub fn write(d: &Draft) -> Result<Vec<u8>, String> {
    if !id(&d.id) || !token(&d.mark) {
        return Err("The mail has no name of its own.".into());
    }
    let mut out = format!("Date: {}\r\nFrom: {}\r\n", date(d.when), person(&d.from)?);
    out += &people("To", &d.to)?;
    out += &people("Cc", &d.cc)?;
    if d.to.is_empty() && d.cc.is_empty() {
        out += "To: undisclosed-recipients:;\r\n";
    }
    out += &format!("Subject: {}\r\nMessage-ID: <{}>\r\n", words(&d.subject, 9), d.id);
    if id(&d.answers) {
        out += &format!("In-Reply-To: <{}>\r\n", d.answers);
    }
    // The first and the newest are enough to find the place in a long conversation.
    let before: Vec<&String> = d.before.iter().filter(|i| id(i)).collect();
    let before: Vec<&String> = if before.len() > 20 {
        before[..1].iter().chain(&before[before.len() - 19..]).copied().collect()
    } else {
        before
    };
    if !before.is_empty() {
        out +=
            &format!("References: {}\r\n", before.iter().map(|i| format!("<{i}>")).collect::<Vec<_>>().join("\r\n "));
    }
    out += "MIME-Version: 1.0\r\n";

    let text = |kind: &str, s: &str| {
        format!(
            "Content-Type: text/{kind}; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n{}",
            quoted(s)
        )
    };
    let file = |f: &File| {
        let kind = f
            .kind
            .split_once('/')
            .filter(|(a, b)| token(a) && token(b) && !matches!(*a, "multipart" | "message"))
            .map_or("application/octet-stream".into(), |(a, b)| format!("{a}/{b}"));
        let place = if id(&f.id) {
            format!("Content-ID: <{}>\r\nContent-Disposition: inline", f.id)
        } else {
            "Content-Disposition: attachment".into()
        };
        format!(
            "Content-Type: {kind}\r\nContent-Transfer-Encoding: base64\r\n{place}{}\r\n\r\n{}",
            file_name("filename", &f.name),
            lines64(&f.bytes)
        )
    };
    let mut words = vec![text("plain", &d.text)];
    if !d.html.is_empty() {
        let html = text("html", &format!("<!doctype html><html><body>{}</body></html>", d.html));
        let shown: Vec<String> = d.files.iter().filter(|f| id(&f.id)).map(file).collect();
        words.push(if shown.is_empty() {
            html
        } else {
            wrap("related", &format!("{}.r", d.mark), [vec![html], shown].concat())
        });
    }
    if let Some((what, ics)) = d.calendar.as_ref().filter(|(w, _)| token(w)) {
        words.push(format!(
            "Content-Type: text/calendar; charset=utf-8; method={what}\r\nContent-Transfer-Encoding: base64\r\n\r\n{}",
            lines64(ics.as_bytes())
        ));
    }
    let words = if words.len() == 1 { words.remove(0) } else { wrap("alternative", &format!("{}.a", d.mark), words) };
    let files: Vec<String> = d.files.iter().filter(|f| d.html.is_empty() || !id(&f.id)).map(file).collect();
    out += &if files.is_empty() { words } else { wrap("mixed", &d.mark, [vec![words], files].concat()) };
    if !out.ends_with("\r\n") {
        out += "\r\n";
    }
    Ok(out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mime::Mail;

    fn draft() -> Draft {
        Draft {
            from: ("Ana Ruíz".into(), "ana@example.org".into()),
            to: vec![("Doe, \"J\"".into(), "j@example.com".into()), (String::new(), "b@example.com".into())],
            subject: "Grüße\r\nBcc: spy@example.com".into(),
            id: "x1@example.org".into(),
            when: 1_798_459_200_000,
            text: "Hallo\n.\nFrom here = ü ".into(),
            mark: "m1".into(),
            ..Default::default()
        }
    }

    #[test]
    fn what_is_written_is_read_again() {
        let mut d = draft();
        d.html = "<p>Hallo <img src=\"cid:p1\"></p>".into();
        d.answers = "a@b".into();
        d.before = (0..50).map(|i| format!("{i}@b")).collect();
        d.files = vec![
            File {
                name: "Rechnung für März, mit einem sehr langen Namen, der nicht in eine Zeile passt.pdf".into(),
                kind: "application/pdf".into(),
                id: String::new(),
                bytes: (0..=255).collect(),
            },
            File { name: "p.png".into(), kind: "image/png".into(), id: "p1".into(), bytes: vec![1, 2, 3] },
        ];
        let raw = write(&d).unwrap();
        let s = String::from_utf8(raw.clone()).unwrap();
        assert!(s.lines().all(|l| l.len() < 100), "{s}");
        assert!(!s.contains("\nBcc") && s.starts_with("Date: Mon, 28 Dec 2026 12:00:00 +0000\r\n"));
        let m = Mail::read(&raw);
        assert_eq!(m.head.text("subject"), "Grüße  Bcc: spy@example.com");
        assert_eq!(
            crate::mime::people(&m.head.raw("to")),
            [("Doe, \"J\"".into(), "j@example.com".into()), (String::new(), "b@example.com".into())]
        );
        assert_eq!(crate::mime::people(&m.head.raw("from")), [d.from.clone()]);
        assert_eq!(m.ids("references").len(), 20);
        let (show, rest) = m.shown();
        assert!(show[0].text(&raw).contains("<img src=\"cid:p1\">"));
        assert_eq!(
            rest.iter().map(|p| (p.name.clone(), p.bytes(&raw))).collect::<Vec<_>>(),
            [(d.files[1].name.clone(), vec![1, 2, 3]), (d.files[0].name.clone(), (0..=255).collect())]
        );
        assert_eq!(m.find("1.1").unwrap().text(&raw), "Hallo\r\n.\r\nFrom here = ü ");
    }

    #[test]
    fn nothing_typed_becomes_a_header() {
        let mut d = draft();
        d.to = vec![("a\r\nBcc: x@y.z".into(), "j@example.com".into())];
        let s = String::from_utf8(write(&d).unwrap()).unwrap();
        assert!(!s.to_lowercase().contains("\nbcc"));
        for bad in
            ["j@example.com\r\nBcc: x@y.z", "a b@c.d", "a@b>c", "@b", "a@", "a@.b", "ü@b.c", "a@b..c", "a,b@c.d", ""]
        {
            d.to = vec![(String::new(), bad.into())];
            assert!(write(&d).is_err(), "{bad}");
        }
        d = draft();
        d.answers = "a>\r\nX: <b".into();
        d.files = vec![File {
            name: "a\"\r\nX: b.txt".into(),
            kind: "text/x\r\nX: y".into(),
            id: "z>\r\nX:".into(),
            bytes: vec![],
        }];
        let s = String::from_utf8(write(&d).unwrap()).unwrap();
        assert!(!s.contains("\nX:"), "{s}");
        d.id = "a\r\n".into();
        assert!(write(&d).is_err());
    }

    #[test]
    fn days() {
        for (t, s) in [
            (0, "Thu, 1 Jan 1970 00:00:00 +0000"),
            (951_782_400_000, "Tue, 29 Feb 2000 00:00:00 +0000"),
            (1_798_761_599_000, "Thu, 31 Dec 2026 23:59:59 +0000"),
        ] {
            assert_eq!(date(t), s);
            assert_eq!(crate::mime::date(s.as_bytes()), Some(t));
        }
    }
}
