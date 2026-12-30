//! CBOR as far as what Allodial Key is asked and answers has it: maps with texts for keys, arrays, texts, bytes, numbers without a sign,
//! and yes or no. It is strict, since what comes is from another program: definite lengths in their shortest form, the keys of a map in order
//! and each once, a limit on depth and size, and everything else is refused.

/// The key app refuses answers longer than 500,000 bytes.
const LONGEST: usize = 600_000;
const DEPTH: usize = 8;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Value {
    Num(u64),
    Bytes(Vec<u8>),
    Text(String),
    List(Vec<Value>),
    /// In the order of the encoded keys.
    Map(Vec<(String, Value)>),
    Flag(bool),
}

impl Value {
    /// A map with these entries, in any order here.
    pub fn map<const N: usize>(entries: [(&str, Value); N]) -> Value {
        let mut all: Vec<_> = entries.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
        all.sort_by(|a, b| order(&a.0).cmp(&order(&b.0)));
        Value::Map(all)
    }

    pub fn bytes(b: &[u8]) -> Value {
        Value::Bytes(b.to_vec())
    }

    pub fn write(&self) -> Vec<u8> {
        let mut out = vec![];
        self.put(&mut out);
        out
    }

    fn put(&self, out: &mut Vec<u8>) {
        match self {
            Value::Num(n) => head(out, 0, *n),
            Value::Bytes(b) => {
                head(out, 2, b.len() as u64);
                out.extend(b);
            }
            Value::Text(t) => {
                head(out, 3, t.len() as u64);
                out.extend(t.as_bytes());
            }
            Value::List(l) => {
                head(out, 4, l.len() as u64);
                l.iter().for_each(|v| v.put(out));
            }
            Value::Map(m) => {
                head(out, 5, m.len() as u64);
                for (k, v) in m {
                    Value::Text(k.clone()).put(out);
                    v.put(out);
                }
            }
            Value::Flag(f) => out.push(if *f { 0xf5 } else { 0xf4 }),
        }
    }

    pub fn read(b: &[u8]) -> Option<Value> {
        let mut rest = b;
        let v = item(&mut rest, 0).filter(|_| b.len() <= LONGEST)?;
        rest.is_empty().then_some(v)
    }

    /// The values of a map that has exactly these keys.
    pub fn fields<const N: usize>(&self, keys: [&str; N]) -> Option<[&Value; N]> {
        let Value::Map(m) = self else { return None };
        let found: Vec<&Value> = keys.iter().filter_map(|k| m.iter().find(|(n, _)| n == k).map(|(_, v)| v)).collect();
        (m.len() == N).then_some(())?;
        found.try_into().ok()
    }

    pub fn list(&self) -> Option<&[Value]> {
        match self {
            Value::List(l) => Some(l),
            _ => None,
        }
    }

    /// The items of an array of exactly this many.
    pub fn items<const N: usize>(&self) -> Option<&[Value; N]> {
        self.list()?.try_into().ok()
    }

    pub fn raw(&self) -> Option<&[u8]> {
        match self {
            Value::Bytes(b) => Some(b),
            _ => None,
        }
    }

    /// Bytes of exactly this length.
    pub fn array<const N: usize>(&self) -> Option<[u8; N]> {
        self.raw()?.try_into().ok()
    }
}

/// Keys are ordered by their encodings, which is by length first.
fn order(k: &str) -> (usize, &str) {
    (k.len(), k)
}

fn head(out: &mut Vec<u8>, major: u8, n: u64) {
    let size = match n {
        0..24 => 0,
        24..0x100 => 1,
        0x100..0x1_0000 => 2,
        0x1_0000..0x1_0000_0000 => 4,
        _ => 8,
    };
    let more = match size {
        0 => n as u8,
        1 => 24,
        2 => 25,
        4 => 26,
        _ => 27,
    };
    out.push(major << 5 | more);
    out.extend(&n.to_be_bytes()[8 - size..]);
}

fn take<'a>(b: &mut &'a [u8], n: u64) -> Option<&'a [u8]> {
    let (first, rest) = b.split_at_checked(usize::try_from(n).ok()?)?;
    *b = rest;
    Some(first)
}

fn item(b: &mut &[u8], depth: usize) -> Option<Value> {
    if depth > DEPTH {
        return None;
    }
    let first = take(b, 1)?[0];
    let (major, more) = (first >> 5, first & 31);
    if major == 7 {
        return match more {
            20 => Some(Value::Flag(false)),
            21 => Some(Value::Flag(true)),
            _ => None,
        };
    }
    let n = match more {
        0..24 => u64::from(more),
        24..=27 => {
            let size = 1 << (more - 24);
            let n = take(b, size)?.iter().fold(0, |n, x| n << 8 | u64::from(*x));
            // Longer than it has to be.
            let least = [24, 0x100, 0x1_0000, 0x1_0000_0000][usize::from(more - 24)];
            Some(n).filter(|n| *n >= least)?
        }
        _ => return None,
    };
    Some(match major {
        0 => Value::Num(n),
        2 => Value::Bytes(take(b, n)?.to_vec()),
        3 => Value::Text(std::str::from_utf8(take(b, n)?).ok()?.to_string()),
        4 => {
            // Each takes a byte at least.
            if n > b.len() as u64 {
                return None;
            }
            Value::List((0..n).map(|_| item(b, depth + 1)).collect::<Option<_>>()?)
        }
        5 => {
            if n > b.len() as u64 {
                return None;
            }
            let mut all: Vec<(String, Value)> = vec![];
            for _ in 0..n {
                let Value::Text(k) = item(b, depth + 1)? else { return None };
                if all.last().is_some_and(|(before, _)| order(before) >= order(&k)) {
                    return None;
                }
                all.push((k, item(b, depth + 1)?));
            }
            Value::Map(all)
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len() / 2).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap()).collect()
    }

    #[test]
    fn writes_and_reads() {
        for n in [0, 23, 24, 255, 256, 65_535, 65_536, u64::from(u32::MAX), 1 << 32, u64::MAX] {
            assert_eq!(Value::read(&Value::Num(n).write()), Some(Value::Num(n)));
        }
        let v = Value::map([
            ("chain_code", Value::bytes(&[7; 32])),
            ("b", Value::List(vec![Value::Flag(true), Value::Flag(false), Value::Text("é".into())])),
            ("aa", Value::Num(1000)),
            ("a", Value::Bytes(vec![0; 17_088])),
        ]);
        let b = v.write();
        assert_eq!(Value::read(&b), Some(v.clone()));
        // The order of the encoded keys, as the key app writes them.
        let Value::Map(m) = &v else { panic!() };
        assert_eq!(m.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(), ["a", "b", "aa", "chain_code"]);
        assert!(v.fields(["a", "b", "aa", "chain_code"]).is_some());
        assert!(v.fields(["a", "b", "aa"]).is_none() && v.fields(["a", "b", "aa", "c"]).is_none());
        for n in 0..b.len().min(200) {
            assert_eq!(Value::read(&b[..n]), None, "cut off at {n}");
        }
        assert_eq!(Value::read(&b[..b.len() - 1]), None);
        assert_eq!(Value::read(&[&b[..], &[0]].concat()), None);
    }

    #[test]
    fn refuses_everything_else() {
        for bad in [
            "",
            "1800",           // not the shortest form
            "1817",           //
            "190017",         //
            "1a0000ffff",     //
            "20",             // a sign
            "9f01ff",         // no length
            "bf616101ff",     //
            "5f4100ff",       //
            "f6",             // null
            "f93c00",         // a float
            "c100",           // a tag
            "62c328",         // not UTF-8
            "a10101",         // a key that is no text
            "a2616101616102", // twice
            "a2616201616101", // out of order
            "9bffffffffffffffff",
            "5bffffffffffffffff",
            "1c",
        ] {
            assert_eq!(Value::read(&hex(bad)), None, "{bad}");
        }
        let deep = |n: usize| [vec![0x81; n], vec![0]].concat();
        assert!(Value::read(&deep(DEPTH)).is_some() && Value::read(&deep(DEPTH + 1)).is_none());
        assert_eq!(Value::read(&Value::Bytes(vec![0; LONGEST]).write()), None);
    }
}
