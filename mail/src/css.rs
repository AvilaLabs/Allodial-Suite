//! The looks of a mail, by a list of what is allowed. Nothing that loads something, moves out of its place or hides what Mail itself
//! writes. Names of classes get an `m-` in front, so they never meet one of ours.

const WORDS: &[&str] = &[
    "color",
    "background",
    "background-color",
    "font",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "font-variant",
    "font-stretch",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "text-align",
    "text-decoration",
    "text-decoration-color",
    "text-decoration-line",
    "text-decoration-style",
    "text-indent",
    "text-transform",
    "text-overflow",
    "text-shadow",
    "vertical-align",
    "white-space",
    "width",
    "height",
    "min-width",
    "min-height",
    "max-width",
    "max-height",
    "display",
    "visibility",
    "float",
    "clear",
    "overflow",
    "overflow-x",
    "overflow-y",
    "table-layout",
    "border-collapse",
    "border-spacing",
    "caption-side",
    "empty-cells",
    "list-style",
    "list-style-type",
    "list-style-position",
    "direction",
    "unicode-bidi",
    "word-break",
    "word-wrap",
    "overflow-wrap",
    "hyphens",
    "opacity",
    "box-sizing",
    "box-shadow",
    "gap",
    "row-gap",
    "column-gap",
    "flex",
    "flex-grow",
    "flex-shrink",
    "flex-basis",
    "flex-direction",
    "flex-wrap",
    "align-items",
    "align-content",
    "align-self",
    "justify-content",
    "justify-items",
    "order",
    "object-fit",
    "aspect-ratio",
];

fn allowed(name: &str) -> bool {
    let rest = |p: &str| name.strip_prefix(p);
    let side = |r: &str| {
        r.is_empty()
            || ["-top", "-right", "-bottom", "-left"].iter().any(|s| {
                r.strip_prefix(s).is_some_and(|r| {
                    matches!(r, "" | "-color" | "-style" | "-width" | "-left-radius" | "-right-radius")
                })
            })
    };
    WORDS.contains(&name)
        || rest("margin").is_some_and(side)
        || rest("padding").is_some_and(side)
        || rest("border").is_some_and(|r| side(r) || matches!(r, "-color" | "-style" | "-width" | "-radius"))
}

#[derive(Default)]
pub struct Seen {
    /// How many pictures it would have loaded.
    pub remote: usize,
    /// It says itself what colour things have, so ours must not change under it.
    pub colored: bool,
}

/// A value without comments, or None if there is something in it that has no business there.
fn value(v: &str, seen: &mut Seen) -> Option<String> {
    let mut out = String::with_capacity(v.len());
    let mut rest = v;
    while let Some(c) = rest.chars().next() {
        if let Some(r) = rest.strip_prefix("/*") {
            rest = r.split_once("*/").map_or("", |x| x.1);
            continue;
        }
        if out.len() > 2000 {
            return None;
        }
        match c {
            '(' => {
                let name: String = out.chars().rev().take_while(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
                let name: String = name.chars().rev().collect::<String>().to_ascii_lowercase();
                if name.is_empty() && out.trim_end().ends_with(|c: char| c.is_ascii_alphabetic()) {
                    return None;
                }
                match &name[..] {
                    "url" | "src" | "image" | "image-set" | "-webkit-image-set" | "cross-fade" | "element" => {
                        // The picture goes and the rest of the value stays, which is most often a colour.
                        out.truncate(out.len() - name.len());
                        rest = beyond(rest);
                        seen.remote += 1;
                        continue;
                    }
                    "rgb" | "rgba" | "hsl" | "hsla" | "calc" | "min" | "max" | "clamp" | "linear-gradient"
                    | "radial-gradient" | "" => out.push('('),
                    _ => return None,
                }
            }
            '"' | '\'' => {
                // Only the names of fonts are in quotes.
                let end = rest[1..].find(c)? + 1;
                let s = &rest[1..end];
                if !s.chars().all(|c| c.is_alphanumeric() || " -_.,".contains(c)) {
                    return None;
                }
                out.push('\'');
                out.push_str(s);
                out.push('\'');
                rest = &rest[end + 1..];
                continue;
            }
            c if c.is_ascii_alphanumeric() || " #%.,)+-*/!_".contains(c) => out.push(c),
            c if c.is_whitespace() => out.push(' '),
            _ => return None,
        }
        rest = &rest[c.len_utf8()..];
    }
    let out = out.trim().to_string();
    (!out.is_empty()).then_some(out)
}

/// What comes after the bracket that `s` begins with.
fn beyond(s: &str) -> &str {
    let (mut deep, mut quote) = (0, None);
    for (i, c) in s.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => deep += 1,
            (None, ')') => {
                deep -= 1;
                if deep == 0 {
                    return &s[i + 1..];
                }
            }
            _ => {}
        }
    }
    ""
}

/// Cuts at `by`, but not inside of brackets or quotes.
fn cut(s: &str, by: char) -> Vec<&str> {
    let (mut out, mut from, mut deep, mut quote) = (Vec::new(), 0, 0i32, None);
    for (i, c) in s.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => deep += 1,
            (None, ')') => deep = (deep - 1).max(0),
            (None, c) if c == by && deep == 0 => {
                out.push(&s[from..i]);
                from = i + c.len_utf8();
            }
            _ => {}
        }
    }
    out.push(&s[from..]);
    out
}

/// What is in a `style`.
pub fn style(s: &str, seen: &mut Seen) -> String {
    let mut out = String::new();
    for d in cut(s, ';').into_iter().take(300) {
        let Some((name, v)) = d.split_once(':') else { continue };
        let name = name.trim().to_ascii_lowercase();
        if !allowed(&name) {
            continue;
        }
        let Some(v) = value(v, seen) else { continue };
        if name == "background" || name == "background-color" {
            let v = v.to_ascii_lowercase();
            seen.colored |=
                !matches!(v.trim_end_matches("!important").trim(), "transparent" | "none" | "inherit" | "initial");
        }
        out.push_str(&name);
        out.push(':');
        out.push_str(&v);
        out.push(';');
    }
    out
}

fn selector(s: &str) -> Option<String> {
    let s = s.trim();
    if s.is_empty()
        || s.len() > 300
        || !s.chars().all(|c| c.is_ascii_alphanumeric() || " .#>+~*:-_()".contains(c) || c.is_whitespace())
    {
        return None;
    }
    let mut inside = s.split('(');
    let mut before = inside.next()?;
    for i in inside {
        let known = [":nth-child", ":nth-of-type", ":nth-last-child", ":not"].iter().any(|k| before.ends_with(k));
        if !known || i.matches(')').count() != 1 {
            return None;
        }
        before = i;
    }
    // Only our own page has something to say about how the whole of it looks.
    let mut out = String::new();
    let mut before = ' ';
    for c in s.chars() {
        out.push(if c.is_whitespace() { ' ' } else { c });
        if matches!(c, '.' | '#') {
            out.push_str("m-");
        } else if c == ':' && before == ':' {
            return None;
        }
        before = c;
    }
    Some(out)
}

/// A whole style sheet.
pub fn sheet(s: &str, seen: &mut Seen) -> String {
    let mut plain = String::with_capacity(s.len());
    let mut rest = s;
    while let Some((a, b)) = rest.split_once("/*") {
        plain.push_str(a);
        rest = b.split_once("*/").map_or("", |x| x.1);
    }
    plain.push_str(rest);
    let mut out = String::new();
    rules(&plain.replace("<!--", "").replace("-->", ""), 0, seen, &mut out, &mut 0);
    out
}

fn rules(s: &str, deep: usize, seen: &mut Seen, out: &mut String, count: &mut usize) {
    let mut rest = s;
    loop {
        // Something like @import ends at a semicolon and has no brackets.
        let Some(at) = rest.find(['{', ';']) else { return };
        if rest[at..].starts_with(';') {
            rest = &rest[at + 1..];
            continue;
        }
        *count += 1;
        if *count > 5000 || out.len() > 1 << 20 {
            return;
        }
        let head = rest[..at].trim();
        let (mut open, mut end) = (0, rest.len());
        for (i, c) in rest[at..].char_indices() {
            match c {
                '{' => open += 1,
                '}' => open -= 1,
                _ => {}
            }
            if open == 0 {
                end = at + i;
                break;
            }
        }
        let body = &rest[at + 1..end.max(at + 1)];
        rest = rest.get(end + 1..).unwrap_or_default();
        if let Some(m) = head.strip_prefix('@') {
            let m = m.to_ascii_lowercase();
            // Sheets for a dark screen would only be half of it here, so those are left out.
            let fine = m.starts_with("media")
                && !m.contains("prefers")
                && m.chars().all(|c| c.is_ascii_alphanumeric() || " ():-,.".contains(c));
            if fine && deep == 0 {
                let mut inner = String::new();
                rules(body, 1, seen, &mut inner, count);
                if !inner.is_empty() {
                    out.push_str(&format!("@{m}{{{inner}}}"));
                }
            }
            continue;
        }
        let heads: Vec<String> = head.split(',').filter_map(selector).collect();
        if heads.is_empty() {
            continue;
        }
        // Newsletters colour what a mail program makes of links. That says nothing about their background.
        let body = style(body, seen);
        if !body.is_empty() {
            out.push_str(&format!("{}{{{body}}}", heads.join(",")));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn styles() {
        let s = |s: &str| style(s, &mut Seen::default());
        for (a, b) in [
            (
                "color: red; position: fixed; font-family: 'Open Sans', Arial",
                "color:red;font-family:'Open Sans', Arial;",
            ),
            ("background: #fff url('http://x/a.png?;)') no-repeat", "background:#fff  no-repeat;"),
            ("background-image:url(http://x)", ""),
            ("width: expression(alert(1))", ""),
            ("color: r\\65 d", ""),
            ("color:red}</style><script>", ""),
            ("COLOR:/*x*/blue", "color:blue;"),
            ("width:calc(100% - 2px);behavior:url(x)", "width:calc(100% - 2px);"),
            ("font-family:'a\\'b'", ""),
            ("background:URL (x)", ""),
            (
                "margin-left:1px;border-top-left-radius:2px;border-left-color:red;-webkit-x:y",
                "margin-left:1px;border-top-left-radius:2px;border-left-color:red;",
            ),
        ] {
            assert_eq!(s(a), b, "{a}");
        }
    }

    #[test]
    fn sheets() {
        let mut seen = Seen::default();
        let s = "@import url(http://x); /* { */ .a, td > p#b:hover { color: red } @font-face { src: url(x) } @media only screen and (max-width: 600px) { .w { width: 100% !important } @media x { } } a[href^=x] { color: blue } p::before { content: 'x' } body { background: #eee";
        assert_eq!(sheet(s, &mut seen), ".m-a,td > p#m-b:hover{color:red;}@media only screen and (max-width: 600px){.m-w{width:100% !important;}}body{background:#eee;}");
        assert!(seen.colored);
    }
}
