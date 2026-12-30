//! Writes JSON. The app reads it with what Android has for it, and nothing here has to read any.

#[derive(Default)]
pub struct Json(pub String);

impl Json {
    fn comma(&mut self) {
        if !matches!(self.0.chars().last(), None | Some('{' | '[' | ':')) {
            self.0.push(',');
        }
    }

    pub fn text(&mut self, s: &str) {
        self.comma();
        self.0.push('"');
        for c in s.chars() {
            match c {
                '"' | '\\' => {
                    self.0.push('\\');
                    self.0.push(c);
                }
                c if (c as u32) < 0x20 || matches!(c, '\u{2028}' | '\u{2029}') => {
                    self.0.push_str(&format!("\\u{:04x}", c as u32));
                }
                c => self.0.push(c),
            }
        }
        self.0.push('"');
    }

    pub fn number(&mut self, v: impl std::fmt::Display) {
        self.comma();
        self.0.push_str(&v.to_string());
    }

    pub fn key(&mut self, k: &str) -> &mut Json {
        self.text(k);
        self.0.push(':');
        self
    }

    pub fn put(&mut self, k: &str, v: &str) {
        self.key(k).text(v);
    }

    pub fn num(&mut self, k: &str, v: impl std::fmt::Display) {
        self.key(k).0.push_str(&v.to_string());
    }

    pub fn flag(&mut self, k: &str, v: bool) {
        self.num(k, v);
    }

    pub fn list(&mut self, k: &str, f: impl FnOnce(&mut Json)) {
        self.key(k).0.push('[');
        f(self);
        self.0.push(']');
    }

    pub fn object(&mut self, f: impl FnOnce(&mut Json)) {
        self.comma();
        self.0.push('{');
        f(self);
        self.0.push('}');
    }
}

pub fn object(f: impl FnOnce(&mut Json)) -> String {
    let mut j = Json::default();
    j.object(f);
    j.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_like_json() {
        let j = object(|j| {
            j.put("a", "x\"\\\n\u{2028}é");
            j.num("n", 5);
            j.list("l", |j| {
                j.text("1");
                j.object(|j| j.flag("t", true));
                j.object(|_| ());
            });
            j.list("e", |_| ());
            j.list("m", |j| [1, 2].iter().for_each(|n| j.number(n)));
        });
        assert_eq!(
            j,
            "{\"a\":\"x\\\"\\\\\\u000a\\u2028é\",\"n\":5,\"l\":[\"1\",{\"t\":true},{}],\"e\":[],\"m\":[1,2]}"
        );
    }
}
