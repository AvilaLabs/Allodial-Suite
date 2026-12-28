//! Writes JSON. The worker reads it.

#[derive(Default)]
pub struct Json {
    pub s: String,
    /// If something came before at this place, so that a comma is due.
    comma: bool,
}

impl Json {
    fn next(&mut self) {
        if self.comma {
            self.s.push(',');
        }
        self.comma = true;
    }

    pub fn key(&mut self, k: &str) -> &mut Self {
        self.text(k);
        self.s.push(':');
        self.comma = false;
        self
    }

    pub fn text(&mut self, t: &str) {
        self.next();
        self.s.push('"');
        for c in t.chars() {
            match c {
                '"' => self.s.push_str("\\\""),
                '\\' => self.s.push_str("\\\\"),
                c if c < ' ' => self.s.push_str(&format!("\\u{:04x}", c as u32)),
                c => self.s.push(c),
            }
        }
        self.s.push('"');
    }

    /// A number, or `true`, `false` or `null`.
    pub fn plain(&mut self, n: impl std::fmt::Display) {
        self.next();
        self.s.push_str(&n.to_string());
    }

    pub fn list(&mut self, f: impl FnOnce(&mut Self)) {
        self.around('[', ']', f)
    }

    pub fn object(&mut self, f: impl FnOnce(&mut Self)) {
        self.around('{', '}', f)
    }

    fn around(&mut self, a: char, z: char, f: impl FnOnce(&mut Self)) {
        self.next();
        self.s.push(a);
        self.comma = false;
        f(self);
        self.s.push(z);
        self.comma = true;
    }
}
