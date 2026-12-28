//! Mails made of HTML come from strangers, and some mean harm. This reads them the way a browser roughly would, and writes something new
//! with only what is on a list: words, tables, lists, links, and pictures that came with the mail. No script, no form, nothing that loads.
//! The page shows the result in a frame without scripts under a policy that lets nothing load, so one mistake alone does no harm.

use crate::css::{self, Seen};

const LONGEST: usize = 6 << 20;
const DEEP: usize = 120;

const TAGS: &[&str] = &[
    "a",
    "abbr",
    "address",
    "article",
    "b",
    "bdi",
    "bdo",
    "big",
    "blockquote",
    "br",
    "caption",
    "center",
    "cite",
    "code",
    "col",
    "colgroup",
    "dd",
    "del",
    "dfn",
    "div",
    "dl",
    "dt",
    "em",
    "figcaption",
    "figure",
    "font",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "i",
    "img",
    "ins",
    "kbd",
    "li",
    "main",
    "mark",
    "nav",
    "ol",
    "p",
    "pre",
    "q",
    "s",
    "samp",
    "section",
    "small",
    "span",
    "strike",
    "strong",
    "sub",
    "sup",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "tt",
    "u",
    "ul",
    "var",
    "wbr",
];
const EMPTY: &[&str] = &["br", "col", "hr", "img", "wbr"];
/// Gone, with everything inside. The browser doesn't look for tags in the first of these either.
const RAW: &[&str] = &["script", "style", "title", "textarea", "xmp", "iframe", "noembed", "noframes", "plaintext"];
const GONE: &[&str] =
    &["svg", "math", "object", "applet", "audio", "video", "canvas", "select", "template", "map", "dialog", "datalist"];
const BLOCKS: &[&str] = &[
    "address",
    "article",
    "blockquote",
    "br",
    "caption",
    "center",
    "dd",
    "div",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tr",
    "ul",
];

#[derive(Default)]
pub struct Cleaned {
    pub html: String,
    pub sheet: String,
    /// The words, for searching and for the first line in a list.
    pub text: String,
    /// How many things it wanted to load from elsewhere.
    pub remote: usize,
    /// How many links say one address and lead to another.
    pub lies: usize,
    pub colored: bool,
    /// Pictures from the mail itself, by their name in it.
    pub pictures: Vec<String>,
    /// It was too long, and the rest is missing.
    pub cut: bool,
}

struct Open {
    tag: &'static str,
    /// For a link: where it goes, and where its words begin.
    link: Option<(String, usize)>,
    /// How many of our own boxes close with it.
    folded: bool,
}

/// `quotes` folds up what a mail repeats from the ones before it.
pub fn clean(s: &str, quotes: bool) -> Cleaned {
    let mut c = Cleaned::default();
    let mut seen = Seen::default();
    let mut open: Vec<Open> = Vec::new();
    let mut folded = false;
    let mut at = 0;
    let b = s.as_bytes();
    while at < b.len() {
        if c.html.len() > LONGEST {
            c.cut = true;
            break;
        }
        if b[at] != b'<' {
            let end = s[at..].find('<').map_or(b.len(), |n| at + n);
            words(&s[at..end], &mut c);
            at = end;
            continue;
        }
        let rest = &s[at + 1..];
        match rest.as_bytes().first() {
            Some(b'!') if rest.starts_with("!--") => {
                at += 1 + if rest[3..].starts_with('>') {
                    4
                } else {
                    rest[3..].find("-->").map_or(rest.len(), |n| n + 6)
                };
            }
            Some(b'!' | b'?') => at += 1 + rest.find('>').map_or(rest.len(), |n| n + 1),
            Some(b'/') if rest.as_bytes().get(1).is_some_and(u8::is_ascii_alphabetic) => {
                let (name, _, n) = tag(&rest[1..]);
                at += 2 + n;
                close(&name, &mut open, &mut c);
            }
            Some(c1) if c1.is_ascii_alphabetic() => {
                let (name, attributes, n) = tag(rest);
                at += 1 + n;
                if RAW.contains(&&name[..]) {
                    let end = if name == "plaintext" { s.len() - at } else { past(&s[at..], &name) };
                    if name == "style" {
                        let inside = &s[at..at + end];
                        let inside = inside.rfind("</").map_or(inside, |n| &inside[..n]);
                        if c.sheet.len() < 1 << 20 {
                            c.sheet.push_str(&css::sheet(inside, &mut seen));
                        }
                    }
                    at += end;
                } else if GONE.contains(&&name[..]) {
                    c.remote += usize::from(matches!(&name[..], "audio" | "video" | "object"));
                    at += past(&s[at..], &name);
                } else {
                    start(&name, &attributes, quotes && !folded, &mut folded, &mut open, &mut c, &mut seen);
                }
            }
            _ => {
                words("<", &mut c);
                at += 1;
            }
        }
    }
    while let Some(o) = open.pop() {
        end(o, &mut c);
    }
    c.remote += seen.remote;
    c.colored |= seen.colored;
    c
}

type Attributes = Vec<(String, String)>;

/// Reads a tag from its name on. Gives how long it was, with the `>`.
fn tag(s: &str) -> (String, Attributes, usize) {
    let b = s.as_bytes();
    let mut i = b.iter().position(|c| c.is_ascii_whitespace() || matches!(c, b'/' | b'>')).unwrap_or(b.len());
    let name = s[..i].to_ascii_lowercase();
    let mut all: Attributes = Vec::new();
    loop {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            i += 1;
        }
        if i >= b.len() {
            return (name, all, i);
        }
        if b[i] == b'>' {
            return (name, all, i + 1);
        }
        let from = i;
        i += 1; // a `=` at the beginning belongs to the name
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'=' | b'>' | b'/') {
            i += 1;
        }
        let key = s[from..i].to_ascii_lowercase();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut v = "";
        if b.get(i) == Some(&b'=') {
            i += 1;
            while i < b.len() && b[i].is_ascii_whitespace() {
                i += 1;
            }
            if let Some(q @ (b'"' | b'\'')) = b.get(i) {
                let end = s[i + 1..].find(*q as char).map_or(b.len(), |n| i + 1 + n);
                v = &s[i + 1..end];
                i = (end + 1).min(b.len());
            } else {
                let from = i;
                while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'>' {
                    i += 1;
                }
                v = &s[from..i];
            }
        }
        if all.len() < 60 && !all.iter().any(|(k, _)| *k == key) {
            all.push((key, unescape(v)));
        }
    }
}

/// How far it is to what comes after `</name>`.
fn past(s: &str, name: &str) -> usize {
    let b = s.as_bytes();
    let mut i = 0;
    while let Some(n) = s[i..].find("</") {
        i += n + 2;
        let after = b.get(i + name.len());
        if b.len() >= i + name.len()
            && b[i..i + name.len()].eq_ignore_ascii_case(name.as_bytes())
            && after.is_none_or(|c| c.is_ascii_whitespace() || matches!(c, b'/' | b'>'))
        {
            return s[i..].find('>').map_or(s.len(), |n| i + n + 1);
        }
    }
    s.len()
}

fn words(s: &str, c: &mut Cleaned) {
    let plain = unescape(s);
    escape(&plain, &mut c.html);
    if c.text.len() < 1 << 20 {
        for ch in plain.chars() {
            let invisible = matches!(ch, '\u{200b}'..='\u{200f}' | '\u{ad}' | '\u{34f}' | '\u{feff}' | '\u{2060}'..='\u{2064}' | '\u{202a}'..='\u{202e}' | '\u{2007}');
            if ch.is_whitespace() || ch.is_control() {
                space(&mut c.text, ' ');
            } else if !invisible {
                c.text.push(ch);
            }
        }
    }
}

fn space(t: &mut String, with: char) {
    if with == '\n' {
        let n = t.trim_end_matches(' ').len();
        t.truncate(n);
    }
    if !t.is_empty() && !t.ends_with([' ', '\n']) {
        t.push(with);
    }
}

pub fn escape(s: &str, out: &mut String) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            // These turn round the letters that follow, so that an address can look like another.
            '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => {}
            ch if ch.is_control() && !matches!(ch, '\n' | '\t') => {}
            ch => out.push(ch),
        }
    }
}

fn end(o: Open, c: &mut Cleaned) {
    c.html.push_str("</");
    c.html.push_str(o.tag);
    c.html.push('>');
    if o.folded {
        c.html.push_str("</details>");
    }
    if let Some((to, from)) = o.link {
        // The frame has no scripts, so this has to be in the text itself. Its looks are fixed here, where no style of the mail reaches.
        if let Some(real) = c.text.get(from..).and_then(|said| other_place(said, &to)) {
            c.lies += 1;
            c.html.push_str("<span style=\"all:initial!important;display:inline!important;visibility:visible!important;opacity:1!important;font:500 12px sans-serif!important;color:#c0271a!important;background:#fff!important;padding:0 4px!important;border:1px solid #c0271a!important;border-radius:4px!important;margin:0 4px!important\">goes to ");
            escape(&real, &mut c.html);
            c.html.push_str("</span>");
        }
    }
    if BLOCKS.contains(&o.tag) {
        space(&mut c.text, '\n');
    } else if matches!(o.tag, "td" | "th") {
        space(&mut c.text, ' ');
    }
}

fn close(name: &str, open: &mut Vec<Open>, c: &mut Cleaned) {
    let wall = |t: &str| matches!(t, "td" | "th" | "table");
    let whole = matches!(name, "table" | "tr" | "td" | "th" | "tbody" | "thead" | "tfoot");
    for i in (0..open.len()).rev() {
        if open[i].tag == name {
            while open.len() > i {
                end(open.pop().expect("there is one"), c);
            }
            return;
        }
        if !whole && wall(open[i].tag) || name != "table" && open[i].tag == "table" {
            break;
        }
    }
    if matches!(name, "p" | "br") {
        c.html.push_str("<br>");
        space(&mut c.text, '\n');
    }
}

/// Some tags end others that nobody closed.
fn ends_before(name: &str, open: &mut Vec<Open>, c: &mut Cleaned) {
    let (these, stop): (&[&str], &[&str]) = match name {
        "li" => (&["li"], &["ul", "ol", "table", "td", "th"]),
        "dt" | "dd" => (&["dt", "dd"], &["dl", "table", "td", "th"]),
        "td" | "th" => (&["td", "th"], &["tr", "table"]),
        "tr" => (&["tr"], &["table"]),
        "tbody" | "thead" | "tfoot" => (&["tbody", "thead", "tfoot"], &["table"]),
        "a" => (&["a"], &["table", "td", "th"]),
        n if BLOCKS.contains(&n) && n != "br" => {
            (&["p"], &["table", "td", "th", "div", "li", "blockquote", "a", "span", "font"])
        }
        _ => return,
    };
    for i in (0..open.len()).rev() {
        if these.contains(&open[i].tag) {
            while open.len() > i {
                end(open.pop().expect("there is one"), c);
            }
            return;
        }
        if stop.contains(&open[i].tag) {
            return;
        }
    }
}

fn start(
    name: &str,
    all: &Attributes,
    fold: bool,
    folded: &mut bool,
    open: &mut Vec<Open>,
    c: &mut Cleaned,
    seen: &mut Seen,
) {
    let get = |k: &str| all.iter().find(|(n, _)| n == k).map(|(_, v)| &v[..]);
    if name == "body" || name == "html" {
        let mut own = Seen::default();
        let style = css::style(get("style").unwrap_or_default(), &mut own);
        let color = get("bgcolor").filter(|v| color(v)).map(|v| format!("background-color:{v};")).unwrap_or_default();
        seen.colored |= own.colored || !color.is_empty();
        seen.remote += own.remote + usize::from(get("background").is_some_and(|v| !v.trim().is_empty()));
        if !(style.is_empty() && color.is_empty()) {
            c.sheet.push_str(&format!("body{{{color}{style}}}"));
        }
        return;
    }
    let Some(tag) = TAGS.iter().copied().find(|t| *t == name) else {
        // The rest is taken for its words alone. A picture or a sheet from elsewhere counts.
        if name == "link" || matches!(name, "embed" | "source" | "input") && get("src").is_some() {
            c.remote += usize::from(get("href").or(get("src")).is_some_and(|v| !v.trim().is_empty()));
        }
        return;
    };
    ends_before(tag, open, c);
    let quote = tag == "blockquote"
        && (get("type").is_some_and(|t| t.eq_ignore_ascii_case("cite"))
            || get("class").is_some_and(|c| c.contains("gmail_quote")))
        || tag == "div"
            && get("class").is_some_and(|c| {
                c.split_whitespace()
                    .any(|c| matches!(c, "gmail_quote" | "gmail_quote_container" | "yahoo_quoted" | "moz-cite-prefix"))
            })
        || tag == "div"
            && get("id").is_some_and(|i| {
                matches!(i, "divRplyFwdMsg" | "appendonsend" | "mail-editor-reference-message-container")
            });
    if open.len() >= DEEP {
        return;
    }
    let mut link = None;
    let mut out = String::new();
    if tag == "img" {
        let src = get("src").unwrap_or_default().trim();
        let tiny =
            |k: &str| get(k).and_then(|v| v.trim().trim_end_matches("px").parse::<u32>().ok()).is_some_and(|n| n < 4);
        if let Some(id) = strip(src, "cid:") {
            let id = String::from_utf8(percent(id)).unwrap_or_default();
            if !c.pictures.contains(&id) && c.pictures.len() < 300 {
                c.pictures.push(id.clone());
            }
            if let Some(n) = c.pictures.iter().position(|p| *p == id) {
                out.push_str(&format!(" data-picture=\"{n}\""));
            }
        } else if strip(src, "data:image/")
            .is_some_and(|d| ["png;", "jpeg;", "jpg;", "gif;", "webp;"].iter().any(|k| strip(d, k).is_some()))
            && src.len() < 4 << 20
        {
            out.push_str(" src=\"");
            escape(src, &mut out);
            out.push('"');
        } else {
            if !src.is_empty() || get("srcset").is_some() {
                c.remote += 1;
            }
            if tiny("width") || tiny("height") {
                return; // only there to tell that somebody looked
            }
        }
    }
    let mut style = String::new();
    for (k, v) in all {
        let v = v.trim();
        let fine = match &k[..] {
            "style" => {
                let mut own = Seen::default();
                style.push_str(&css::style(v, &mut own));
                seen.remote += own.remote;
                seen.colored |= own.colored;
                false
            }
            "background" => {
                seen.remote += usize::from(!v.is_empty());
                false
            }
            "href" if tag == "a" => {
                if let Some(to) = address(v) {
                    out.push_str(" href=\"");
                    escape(&to, &mut out);
                    out.push_str("\" target=\"_blank\" rel=\"noopener noreferrer nofollow\" title=\"");
                    escape(&to.chars().take(400).collect::<String>(), &mut out);
                    out.push('"');
                    link = Some((to, c.text.len()));
                }
                false
            }
            "title" => tag != "a",
            "class" | "id" => {
                let names: Vec<String> = v
                    .split_whitespace()
                    .take(30)
                    .filter(|n| n.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)))
                    .map(|n| format!("m-{n}"))
                    .collect();
                if !names.is_empty() {
                    out.push_str(&format!(" {k}=\"{}\"", names.join(" ")));
                }
                false
            }
            "alt" => tag == "img",
            "bgcolor" => {
                seen.colored |= color(v);
                color(v)
            }
            "color" => color(v),
            "dir" => matches!(&v.to_ascii_lowercase()[..], "ltr" | "rtl" | "auto"),
            "align" | "valign" | "face" | "lang" | "type" | "clear" => {
                v.len() < 200 && v.chars().all(|c| c.is_alphanumeric() || " ,-_".contains(c))
            }
            "width" | "height" | "border" | "cellpadding" | "cellspacing" | "size" | "start" | "hspace" | "vspace"
            | "colspan" | "rowspan" | "span" | "value" => {
                v.len() < 8
                    && !v.is_empty()
                    && v.chars().all(|c| c.is_ascii_digit() || "%px+-.".contains(c))
                    && !(k.contains("span") && v.parse::<u32>().is_ok_and(|n| n > 1000))
            }
            "nowrap" | "noshade" | "reversed" => true,
            _ => false,
        };
        if fine {
            out.push_str(&format!(" {k}=\""));
            escape(v, &mut out);
            out.push('"');
        }
    }
    if !style.is_empty() {
        out.push_str(" style=\"");
        escape(&style, &mut out);
        out.push('"');
    }
    if BLOCKS.contains(&tag) {
        space(&mut c.text, '\n');
    }
    // What is only a quote with nothing above it is the mail itself.
    let fold = fold && quote && c.text.trim().len() > 1;
    if fold {
        *folded = true;
        c.html.push_str("<details class=\"q\"><summary title=\"Show what came before\">•••</summary>");
    }
    c.html.push('<');
    c.html.push_str(tag);
    c.html.push_str(&out);
    c.html.push('>');
    if !EMPTY.contains(&tag) {
        open.push(Open { tag, link, folded: fold });
    }
}

fn color(v: &str) -> bool {
    !v.is_empty() && v.len() < 30 && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '#')
}

fn strip<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    s.get(..prefix.len()).filter(|p| p.eq_ignore_ascii_case(prefix)).map(|_| &s[prefix.len()..])
}

fn percent(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::new(), 0);
    while i < b.len() {
        let hex = b.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        match hex.filter(|_| b[i] == b'%') {
            Some(c) => (out.push(c), i += 3).1,
            None => (out.push(b[i]), i += 1).1,
        }
    }
    out
}

/// A link, if it is one to a page or to somebody's mail. Browsers pass over line ends in it, so these go first.
pub fn address(v: &str) -> Option<String> {
    let v: String = v.trim_matches(|c: char| c <= ' ').chars().filter(|c| !matches!(c, '\t' | '\n' | '\r')).collect();
    if v.len() > 16 << 10 || v.chars().any(char::is_control) {
        return None;
    }
    let page = strip(&v, "https://")
        .or(strip(&v, "http://"))
        .is_some_and(|r| r.chars().next().is_some_and(|c| c.is_alphanumeric() || c == '['));
    (page || strip(&v, "mailto:").is_some_and(|r| !r.is_empty())).then_some(v)
}

/// The name of the server in a link.
fn host(to: &str) -> Option<String> {
    let r = strip(to, "https://").or(strip(to, "http://"))?;
    let r = r.split(['/', '?', '#', '\\']).next()?;
    let r = r.rsplit('@').next()?;
    Some(r.split(':').next()?.trim_end_matches('.').to_lowercase())
}

/// Where a link goes, if its words name another place.
fn other_place(said: &str, to: &str) -> Option<String> {
    let real = host(to)?;
    let named = said.split_whitespace().find_map(|w| {
        let w = w.trim_matches(|c: char| !c.is_alphanumeric());
        let web = strip(w, "https://").or(strip(w, "http://"));
        let h = web.unwrap_or(w).split(['/', '?', '#', ':']).next()?.to_lowercase();
        // `a.b` alone may be the end of one sentence and the start of the next, or the name of a file.
        let end = h.rsplit('.').next()?;
        let known = [
            "com", "org", "net", "edu", "gov", "io", "co", "info", "biz", "app", "dev", "bank", "shop", "online", "me",
            "eu",
        ]
        .contains(&end)
            || (end.len() == 2 && end.is_ascii() && end.chars().all(char::is_alphabetic));
        let whole = h.contains('.')
            && !h.contains('@')
            && !h.contains("..")
            && h.chars().all(|c| c.is_alphanumeric() || ".-".contains(c));
        (whole && (web.is_some() || h.starts_with("www.") || known)).then_some(h)
    })?;
    (owner(&named) != owner(&real)).then_some(real)
}

/// The part of a name that somebody has registered, as far as that can be told without a long list.
pub fn owner(host: &str) -> String {
    let p: Vec<&str> = host.trim_end_matches('.').split('.').collect();
    let n = p.len();
    let two = n > 2 && p[n - 1].len() == 2 && (p[n - 2].len() <= 3 || matches!(p[n - 2], "gouv" | "govt"));
    p[n.saturating_sub(if two { 3 } else { 2 })..].join(".")
}

/// Turns `&amp;` and the like into what they mean.
pub fn unescape(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(n) = rest.find('&') {
        out.push_str(&rest[..n]);
        rest = &rest[n + 1..];
        let (what, len) = named(rest);
        match what {
            Some(c) => {
                out.push(c);
                rest = &rest[len..];
            }
            None => out.push('&'),
        }
    }
    out.push_str(rest);
    out
}

fn named(s: &str) -> (Option<char>, usize) {
    if let Some(n) = s.strip_prefix('#') {
        let (digits, base, skip) = if n.starts_with(['x', 'X']) { (&n[1..], 16, 2) } else { (n, 10, 1) };
        let len = digits.chars().take_while(|c| c.is_digit(base)).count();
        if len == 0 {
            return (None, 0);
        }
        let v = u32::from_str_radix(&digits[..len], base).unwrap_or(0xfffd);
        let c = match v {
            0x80..=0x9f => crate::text::loose(&[v as u8]).chars().next(),
            0 => Some('\u{fffd}'),
            v => char::from_u32(v).or(Some('\u{fffd}')),
        };
        return (c, skip + len + usize::from(digits[len..].starts_with(';')));
    }
    let len = s.bytes().take(10).take_while(u8::is_ascii_alphanumeric).count();
    let closed = s[len..].starts_with(';');
    let old = ["amp", "lt", "gt", "quot", "nbsp", "copy", "reg"];
    if !closed {
        // Only the oldest may do without the semicolon.
        return match old.iter().find(|o| s.starts_with(*o)).filter(|o| **o == &s[..len]) {
            Some(o) => (known(o), o.len()),
            None => (None, 0),
        };
    }
    (known(&s[..len]), len + 1)
}

fn known(n: &str) -> Option<char> {
    // Those of Latin-1 are in the order of their numbers, from 160 on.
    const LATIN: &str = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest \
        Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig \
        agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
    if let Some(i) = LATIN.split_ascii_whitespace().position(|x| x == n) {
        return char::from_u32(160 + i as u32);
    }
    Some(match n {
        "amp" | "AMP" => '&',
        "lt" | "LT" => '<',
        "gt" | "GT" => '>',
        "quot" | "QUOT" => '"',
        "apos" => '\'',
        "Tab" => '\t',
        "NewLine" => '\n',
        "colon" => ':',
        "ndash" => '–',
        "mdash" => '—',
        "lsquo" => '‘',
        "rsquo" => '’',
        "sbquo" => '‚',
        "ldquo" => '“',
        "rdquo" => '”',
        "bdquo" => '„',
        "lsaquo" => '‹',
        "rsaquo" => '›',
        "bull" => '•',
        "hellip" => '…',
        "trade" => '™',
        "euro" => '€',
        "dagger" => '†',
        "Dagger" => '‡',
        "permil" => '‰',
        "larr" => '←',
        "uarr" => '↑',
        "rarr" => '→',
        "darr" => '↓',
        "harr" => '↔',
        "check" => '✓',
        "star" => '☆',
        "starf" => '★',
        "hearts" => '♥',
        "infin" => '∞',
        "ne" => '≠',
        "le" => '≤',
        "ge" => '≥',
        "minus" => '−',
        "asymp" => '≈',
        "ensp" => '\u{2002}',
        "emsp" => '\u{2003}',
        "thinsp" => '\u{2009}',
        "zwnj" => '\u{200c}',
        "zwj" => '\u{200d}',
        "OElig" => 'Œ',
        "oelig" => 'œ',
        "Scaron" => 'Š',
        "scaron" => 'š',
        "Yuml" => 'Ÿ',
        "fnof" => 'ƒ',
        "circ" => 'ˆ',
        "tilde" => '˜',
        _ => return None,
    })
}

/// A mail of plain text, with its links and with what it repeats folded up. `flowed` lines go on in the next one.
pub fn from_text(s: &str, flowed: bool) -> Cleaned {
    let mut c = Cleaned::default();
    let mut lines: Vec<(usize, String)> = Vec::new();
    let mut joins = false;
    for l in s.lines() {
        if lines.len() > 100_000 || c.text.len() > 2 << 20 {
            c.cut = true;
            break;
        }
        let mut deep = 0;
        let mut l = l;
        while let Some(r) = l.strip_prefix('>') {
            deep += 1;
            l = if flowed { r } else { r.strip_prefix(' ').unwrap_or(r) };
        }
        let l = if flowed { l.strip_prefix(' ').unwrap_or(l) } else { l };
        c.text.push_str(l);
        c.text.push('\n');
        match lines.last_mut() {
            Some((d, last)) if joins && *d == deep && l != "-- " => last.push_str(l),
            _ => lines.push((deep.min(20), l.to_string())),
        }
        joins = flowed && l.ends_with(' ') && l != "-- ";
    }
    // What is repeated at the end is folded up, with the line above it that says who wrote it.
    let last = lines.iter().rposition(|(d, l)| *d == 0 && !l.trim().is_empty()).map_or(0, |n| n + 1);
    let mut fold = lines[last..].iter().any(|(d, _)| *d > 0).then_some(last).filter(|n| *n > 0);
    if let Some(n) = &mut fold {
        while *n > 0
            && last - *n < 3
            && (lines[*n - 1].1.trim_end().ends_with(':')
                || lines[*n - 1].1.trim().is_empty()
                || last - *n > 0 && lines[*n - 1].1.trim_start().starts_with("On "))
        {
            *n -= 1;
        }
        if lines[..*n].iter().all(|(_, l)| l.trim().is_empty()) {
            fold = None;
        }
    }
    let mut now = 0;
    c.html.push_str("<div class=\"plain\">");
    for (i, (deep, l)) in lines.iter().enumerate() {
        if fold == Some(i) {
            while now > 0 {
                c.html.push_str("</blockquote>");
                now -= 1;
            }
            c.html.push_str("<details class=\"q\"><summary title=\"Show what came before\">•••</summary>");
        }
        let mut same = true;
        while now < *deep {
            c.html.push_str("<blockquote>");
            now += 1;
            same = false;
        }
        while now > *deep {
            c.html.push_str("</blockquote>");
            now -= 1;
            same = false;
        }
        if i > 0 && same && fold != Some(i) {
            c.html.push('\n');
        }
        linked(l, &mut c.html);
    }
    (0..now).for_each(|_| c.html.push_str("</blockquote>"));
    if fold.is_some() {
        c.html.push_str("</details>");
    }
    c.html.push_str("</div>");
    c
}

fn linked(l: &str, out: &mut String) {
    let mut rest = l;
    loop {
        let web = ["https://", "http://", "HTTPS://", "HTTP://"].iter().filter_map(|p| rest.find(p)).min();
        let Some(n) = web else { return escape(rest, out) };
        escape(&rest[..n], out);
        rest = &rest[n..];
        let mut end = rest
            .find(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\u{2028}' | '“' | '”'))
            .unwrap_or(rest.len());
        // What ends a sentence isn't part of a link, and neither is a bracket that began before it.
        while let Some(c) = rest[..end].chars().next_back() {
            let alone = c == ')' && rest[..end].matches(')').count() > rest[..end].matches('(').count();
            if !(alone || matches!(c, '.' | ',' | ';' | ':' | '!' | '?' | '\'' | '*' | ']')) {
                break;
            }
            end -= c.len_utf8();
        }
        let to = &rest[..end];
        match address(to) {
            Some(a) => {
                out.push_str("<a href=\"");
                escape(&a, out);
                out.push_str("\" target=\"_blank\" rel=\"noopener noreferrer nofollow\">");
                escape(to, out);
                out.push_str("</a>");
            }
            None => escape(to, out),
        }
        rest = &rest[end..];
        if end == 0 {
            // Only the beginning of a link was there.
            let c = rest.chars().next().map_or(0, char::len_utf8);
            escape(&rest[..c], out);
            rest = &rest[c..];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn h(s: &str) -> String {
        clean(s, false).html
    }

    #[test]
    fn what_stays_and_what_goes() {
        for (a, b) in [
            ("<p>a<b>b</p>c", "<p>a<b>b</b></p>c"),
            ("<script>alert(1)</script>x", "x"),
            ("<scr<script>ipt>alert(1)</script>", "ipt&gt;alert(1)"),
            ("<img src=x onerror=alert(1)>", "<img>"),
            ("<img src=x alt='a\"b' width=1 height=1>", ""),
            ("<svg><a xlink:href='javascript:1'>x</a></svg>y", "y"),
            ("<a href='javascript:alert(1)'>x</a>", "<a>x</a>"),
            ("<a href=' java\nscript:alert(1)'>x</a>", "<a>x</a>"),
            ("<a href='&#106;avascript:1'>x</a>", "<a>x</a>"),
            ("<a href='data:text/html,x'>x</a>", "<a>x</a>"),
            ("<a href=//x.y>x</a>", "<a>x</a>"),
            ("<iframe src=x><p>in</iframe>a", "a"),
            ("<form action=x><input name=a><button>Go</button></form>", "Go"),
            ("<!-- a > b --><!--[if mso]><b>x</b><![endif]--><![if !mso]>y<![endif]>", "y"),
            ("<style>p{x</style>a", "a"),
            ("<meta http-equiv=refresh content=0><base href=x>a", "a"),
            ("a < b & c &lt;i&gt; &nbsp;&foo; &#60;", "a &lt; b &amp; c &lt;i&gt; \u{a0}&amp;foo; &lt;"),
            (
                "<div style='position:fixed;color:red' onclick=x class='a b\"'>x",
                "<div class=\"m-a\" style=\"color:red;\">x</div>",
            ),
            ("<table><tr><td>a</div></td><td>b</table>", "<table><tr><td>a</td><td>b</td></tr></table>"),
            ("<ul><li>a<li>b</ul>", "<ul><li>a</li><li>b</li></ul>"),
            (
                "<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\">",
                "<p title=\"&lt;/noscript&gt;&lt;img src=x onerror=alert(1)&gt;\"></p>",
            ),
            ("<p", "<p></p>"),
            ("<p title='", "<p title=\"\"></p>"),
            ("</p></b></table>", "<br>"),
        ] {
            assert_eq!(h(a), b, "{a}");
        }
        let c = clean("<img src=https://t/x.gif><td background=http://x><link rel=stylesheet href=http://x><img src='cid:a%40b'><img src='CID:a@b'><img srcset='http://x 2x'><p style='background:url(//x)'>", false);
        assert_eq!((c.remote, c.pictures), (5, vec!["a@b".to_string()]));
    }

    #[test]
    fn links_that_lie() {
        let lies = |s: &str| clean(s, false).lies;
        for s in [
            "<a href='http://evil.example/x'>https://www.paypal.com/login</a>",
            "<a href='https://evil.example'>paypal.com</a>",
            "<a href='https://paypal.com@evil.example'>paypal.com</a>",
            "<a href='https://paypal.com.evil.example'>Go to <b>paypal.com</b></a>",
        ] {
            assert_eq!(lies(s), 1, "{s}");
        }
        for s in [
            "<a href='https://www.paypal.com/x'>paypal.com</a>",
            "<a href='https://x.example'>click here. Now</a>",
            "<a href='mailto:a@b.c'>b.co</a>",
            "<a href='https://news.bbc.co.uk'>bbc.co.uk</a>",
            "<a href='https://x.example'>me@x.org</a>",
        ] {
            assert_eq!(lies(s), 0, "{s}");
        }
        assert!(h("<a href='http://evil.example/x'>paypal.com</a>").contains("goes to evil.example</span>"));
    }

    #[test]
    fn words_and_quotes() {
        let c = clean("<style>x</style><p>Hello&nbsp;you</p><div>and\n  you&zwnj;</div><table><tr><td>1</td><td>2</td></tr></table>", false);
        assert_eq!(c.text.trim(), "Hello you\nand you\n1 2");
        let c = clean(
            "<p>new</p><div class='gmail_quote'>On Monday<blockquote class=gmail_quote>old</blockquote></div>after",
            true,
        );
        assert_eq!(c.html.matches("<details").count(), 1);
        assert!(c.html.ends_with("</div></details>after"));
        assert_eq!(clean("<blockquote type=cite>all of it</blockquote>", true).html.matches("details").count(), 0);
    }

    #[test]
    fn plain_text() {
        let t = |s: &str| from_text(s, false).html;
        assert_eq!(t("a <b>\nc"), "<div class=\"plain\">a &lt;b&gt;\nc</div>");
        assert!(t("see (https://x.y/a_(b)).").contains(">https://x.y/a_(b)</a>)."));
        assert!(t("http:// x").contains("http:// x"));
        let q = t("Yes.\n\nOn Monday Ana wrote:\n> Do you?\n>> Hm\n");
        assert!(
            q.contains("Yes.<details")
                && q.contains("<blockquote>Do you?<blockquote>Hm</blockquote></blockquote></details>"),
            "{q}"
        );
        assert_eq!(from_text("a \nb\nc", true).html, "<div class=\"plain\">a b\nc</div>");
    }

    #[test]
    fn it_never_takes_long() {
        for s in [
            "<div>".repeat(200_000),
            "<a href='x".repeat(50_000),
            "<!--".repeat(200_000),
            "<table><tr><td>".repeat(50_000),
            "</td>".repeat(100_000),
            "&".repeat(500_000),
            "<style>".to_string() + &"a{".repeat(100_000),
            "<b><i>".repeat(1000) + &"</u>".repeat(100_000),
            "<p>".repeat(300_000),
            "<svg>".repeat(100_000),
        ] {
            let t = std::time::Instant::now();
            clean(&s, true);
            assert!(t.elapsed().as_millis() < 3000, "{} {:?}", &s[..10], t.elapsed());
        }
    }
}
