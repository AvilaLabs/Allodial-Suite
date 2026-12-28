//! What an IMAP server says, cut into answers. Nothing in it is believed: every length has a limit, and an answer that can't be read is
//! passed over.

use crate::json::Json;
use crate::text::loose;

/// The longest thing a server may send in one piece, and all of an answer.
const LITERAL: usize = 48 << 20;
const ANSWER: usize = 64 << 20;
/// A line without anything counted in it. The numbers of 500,000 mails fit.
const LINE: usize = 8 << 20;
const DEEP: usize = 32;

#[derive(Default)]
pub struct Reader {
    buf: Vec<u8>,
    /// Where the answer that is being read has been looked at up to, and where its last line began.
    at: usize,
    line: usize,
}

#[derive(Debug, PartialEq, Clone)]
pub enum Value {
    Nil,
    Text(String),
    /// Where some bytes are, that were counted.
    Bytes(usize, usize),
    List(Vec<Value>),
}

#[derive(Debug, PartialEq)]
pub struct Answer {
    /// `*` for news, `+` if it waits for more, and otherwise the name of the question.
    pub tag: String,
    pub number: Option<u32>,
    pub kind: String,
    /// What was in square brackets behind OK, NO, BAD and the like.
    pub code: Vec<Value>,
    pub text: String,
    pub data: Vec<Value>,
    pub raw: Vec<u8>,
}

impl Reader {
    pub fn feed(&mut self, b: &[u8]) {
        self.buf.extend_from_slice(b);
    }

    /// The next whole answer, if it is there.
    pub fn take(&mut self) -> Result<Option<Answer>, String> {
        loop {
            let Some(n) = self.buf[self.at..].iter().position(|c| *c == b'\n') else {
                self.at = self.buf.len();
                return if self.at - self.line > LINE {
                    Err("The server sends a line that never ends.".into())
                } else {
                    Ok(None)
                };
            };
            let end = self.at + n + 1;
            if let Some(more) = counted(&self.buf[self.line..end]) {
                if more > LITERAL || end + more > ANSWER {
                    return Err("The server sends something that is too large.".into());
                }
                if self.buf.len() < end + more {
                    // The line is looked at again when more is here, which is short work.
                    self.at = self.line.max(end - 1);
                    return Ok(None);
                }
                self.at = end + more;
                self.line = self.at;
                continue;
            }
            let raw: Vec<u8> = self.buf.drain(..end).collect();
            (self.at, self.line) = (0, 0);
            return Ok(Some(read(raw)));
        }
    }

    pub fn holds(&self) -> usize {
        self.buf.len()
    }
}

/// How many bytes follow a line that ends with `{n}`.
fn counted(line: &[u8]) -> Option<usize> {
    let line = line.strip_suffix(b"\n")?;
    let line = line.strip_suffix(b"\r").unwrap_or(line).strip_suffix(b"}")?;
    let line = line.strip_suffix(b"+").unwrap_or(line);
    let from = line.iter().rposition(|c| *c == b'{')? + 1;
    let digits = &line[from..];
    if digits.is_empty() || !digits.iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some(std::str::from_utf8(digits).ok()?.parse().unwrap_or(usize::MAX))
}

struct Cut<'a> {
    b: &'a [u8],
    at: usize,
}

fn read(raw: Vec<u8>) -> Answer {
    let mut c = Cut { b: &raw, at: 0 };
    let tag = c.word();
    let mut a =
        Answer { tag, number: None, kind: String::new(), code: vec![], text: String::new(), data: vec![], raw: vec![] };
    c.space();
    if a.tag == "+" {
        a.text = c.rest();
        a.raw = raw;
        return a;
    }
    let mut kind = c.word();
    if a.tag == "*" && !kind.is_empty() && kind.bytes().all(|c| c.is_ascii_digit()) {
        a.number = kind.parse().ok();
        c.space();
        kind = c.word();
    }
    a.kind = kind.to_ascii_uppercase();
    c.space();
    if matches!(&a.kind[..], "OK" | "NO" | "BAD" | "BYE" | "PREAUTH") {
        if c.peek() == Some(b'[') {
            c.at += 1;
            a.code = c.values(b']', 0).unwrap_or_default();
            c.space();
        }
        a.text = c.rest();
    } else {
        a.data = c.values(b'\n', 0).unwrap_or_else(|| {
            a.kind = "?".into();
            vec![]
        });
    }
    a.raw = raw;
    a
}

impl Cut<'_> {
    fn peek(&self) -> Option<u8> {
        self.b.get(self.at).copied()
    }

    fn space(&mut self) {
        while self.peek() == Some(b' ') {
            self.at += 1;
        }
    }

    fn word(&mut self) -> String {
        let n =
            self.b[self.at..].iter().position(|c| matches!(c, b' ' | b'\r' | b'\n')).unwrap_or(self.b.len() - self.at);
        self.at += n;
        loose(&self.b[self.at - n..self.at])
    }

    fn rest(&mut self) -> String {
        let s = loose(&self.b[self.at..]);
        self.at = self.b.len();
        s.trim_end().to_string()
    }

    /// Everything up to `end`, which is passed over as well. None if it can't be read.
    fn values(&mut self, end: u8, deep: usize) -> Option<Vec<Value>> {
        let mut out = Vec::new();
        loop {
            self.space();
            if self.peek() == Some(b'\r') && end == b'\n' {
                self.at += 1;
            }
            let c = self.peek()?;
            if c == end {
                self.at += 1;
                return Some(out);
            }
            out.push(match c {
                b'(' if deep < DEEP => {
                    self.at += 1;
                    Value::List(self.values(b')', deep + 1)?)
                }
                b'"' => Value::Text(self.quoted()?),
                b'{' => self.literal()?,
                b'(' | b')' | b'\r' | b'\n' => return None,
                _ => {
                    let from = self.at;
                    let section = self.b[from..].iter().take(8).position(|c| *c == b'[').is_some_and(|n| {
                        let s = &self.b[from..from + n];
                        s.eq_ignore_ascii_case(b"BODY") || s.eq_ignore_ascii_case(b"BINARY")
                    });
                    let mut inside = false;
                    while let Some(c) = self.peek() {
                        match c {
                            b'\r' | b'\n' => break,
                            b'[' if section => inside = true,
                            b']' if inside => inside = false,
                            _ if inside => {}
                            b' ' | b'(' | b')' | b'"' => break,
                            c if c == end => break,
                            _ => {}
                        }
                        self.at += 1;
                    }
                    let s = &self.b[from..self.at];
                    if s.is_empty() {
                        return None;
                    }
                    if s.eq_ignore_ascii_case(b"NIL") {
                        Value::Nil
                    } else {
                        Value::Text(loose(s))
                    }
                }
            });
        }
    }

    fn quoted(&mut self) -> Option<String> {
        let mut out = Vec::new();
        self.at += 1;
        loop {
            let c = self.peek()?;
            self.at += 1;
            match c {
                b'"' => return Some(loose(&out)),
                b'\\' => {
                    out.push(self.peek()?);
                    self.at += 1;
                }
                b'\n' => return None,
                c => out.push(c),
            }
        }
    }

    fn literal(&mut self) -> Option<Value> {
        let n = self.b[self.at..].iter().position(|c| *c == b'\n')? + 1;
        let long = counted(&self.b[self.at..self.at + n])?;
        let from = self.at + n;
        if long > self.b.len() - from {
            return None;
        }
        self.at = from + long;
        Some(Value::Bytes(from, long))
    }
}

/// All answers in one JSON list, and the counted bytes behind each other. `before` is how many of those there are already.
pub fn write(a: &Answer, j: &mut Json, bytes: &mut Vec<u8>) {
    fn value(v: &Value, raw: &[u8], j: &mut Json, bytes: &mut Vec<u8>) {
        match v {
            Value::Nil => j.plain("null"),
            Value::Text(t) => j.text(t),
            Value::Bytes(at, n) => {
                let from = bytes.len();
                bytes.extend_from_slice(&raw[*at..at + n]);
                j.object(|j| {
                    j.key("at").plain(from);
                    j.key("n").plain(n);
                });
            }
            Value::List(l) => j.list(|j| l.iter().for_each(|v| value(v, raw, j, bytes))),
        }
    }
    j.object(|j| {
        j.key("tag").text(&a.tag);
        if let Some(n) = a.number {
            j.key("n").plain(n);
        }
        j.key("kind").text(&a.kind);
        j.key("code").list(|j| a.code.iter().for_each(|v| value(v, &a.raw, j, bytes)));
        j.key("text").text(&a.text);
        j.key("data").list(|j| a.data.iter().for_each(|v| value(v, &a.raw, j, bytes)));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(s: &[u8]) -> Vec<Answer> {
        let mut r = Reader::default();
        r.feed(s);
        std::iter::from_fn(|| r.take().unwrap()).collect()
    }
    fn t(s: &str) -> Value {
        Value::Text(s.into())
    }

    #[test]
    fn answers_of_all_kinds() {
        let a = &all(b"* 12 FETCH (UID 7 FLAGS (\\Seen $Junk) X-GM-LABELS (\\Inbox \"a \\\"b\\\"\" [Gmail]/x) BODY[HEADER.FIELDS (DATE FROM)] {5}\r\na\r\nb) BODY[]<0> NIL)\r\n")[0];
        assert_eq!((a.number, &a.kind[..]), (Some(12), "FETCH"));
        let Value::List(l) = &a.data[0] else { panic!() };
        assert_eq!(l[..4], [t("UID"), t("7"), t("FLAGS"), Value::List(vec![t("\\Seen"), t("$Junk")])]);
        assert_eq!(l[5], Value::List(vec![t("\\Inbox"), t("a \"b\""), t("[Gmail]/x")]));
        assert_eq!(l[6], t("BODY[HEADER.FIELDS (DATE FROM)]"));
        let Value::Bytes(at, 5) = l[7] else { panic!() };
        assert_eq!(&a.raw[at..at + 5], b"a\r\nb)");
        assert_eq!(l[8..], [t("BODY[]<0>"), Value::Nil]);

        let a = &all(b"a7 NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n")[0];
        assert_eq!(
            (&a.tag[..], &a.kind[..], &a.code[..], &a.text[..]),
            ("a7", "NO", &[t("AUTHENTICATIONFAILED")][..], "Invalid credentials (Failure)")
        );
        let a = &all(b"* OK [PERMANENTFLAGS (\\Seen \\*)] x\r\n")[0];
        assert_eq!(a.code, [t("PERMANENTFLAGS"), Value::List(vec![t("\\Seen"), t("\\*")])]);
        assert_eq!(all(b"+ idling\r\n")[0].text, "idling");
        assert_eq!(all(b"* SEARCH 1 2 3\n* SEARCH\r\n").len(), 2);
        assert_eq!(all(b"* LIST (\\HasNoChildren) \"/\" {3}\r\na\"b\r\n")[0].data.len(), 3);
    }

    #[test]
    fn it_comes_in_any_pieces() {
        let s = b"* 1 FETCH (BODY[] {12}\r\n{5}\r\nhello\r\n X {2}\r\nab)\r\na1 OK done\r\n";
        for n in 1..s.len() {
            let mut r = Reader::default();
            let mut got = vec![];
            for c in s.chunks(n) {
                r.feed(c);
                while let Some(a) = r.take().unwrap() {
                    got.push(a);
                }
            }
            assert_eq!(got, all(s), "{n}");
            assert_eq!(got.len(), 2);
        }
    }

    #[test]
    fn what_is_too_large_or_broken() {
        let mut r = Reader::default();
        r.feed(b"* 1 FETCH (BODY[] {99999999999999999999999}\r\n");
        assert!(r.take().is_err());
        let mut r = Reader::default();
        r.feed(&vec![b'x'; LINE + 1]);
        assert!(r.take().is_err());
        for bad in [&b"* 1 FETCH (((\r\n"[..], b"* LIST \"abc\r\n", b"* X )\r\n"] {
            assert_eq!(all(bad)[0].kind, "?");
        }
        let deep = [b"* 1 FETCH ".to_vec(), vec![b'('; 1000], vec![b')'; 1000], b"\r\n".to_vec()].concat();
        assert_eq!(all(&deep)[0].kind, "?");
    }
}
