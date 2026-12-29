//! Bytes as letters that somebody can type or read out, with `name` in front. This is Bech32m (BIP350), as in Bitcoin's
//! addresses, so a typing mistake is noticed.

const LETTERS: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/// The checksum of BIP350.
fn check(values: impl Iterator<Item = u8>) -> u32 {
    values.fold(1u32, |c, v| {
        let top = c >> 25;
        let c = (c & 0x1ff_ffff) << 5 ^ u32::from(v);
        [0x3b6a_57b2, 0x2650_8e6d, 0x1ea1_19fa, 0x3d42_33dd, 0x2a14_62b3u32].iter().enumerate().fold(c, |c, (i, g)| {
            if top >> i & 1 == 1 {
                c ^ g
            } else {
                c
            }
        })
    })
}

fn front(name: &str) -> impl Iterator<Item = u8> + '_ {
    name.bytes().map(|b| b >> 5).chain([0]).chain(name.bytes().map(|b| b & 31))
}

/// The checksum was designed for up to 90 letters. In longer ones, like ours, it still misses a mistake only once in a thousand
/// million.
pub fn letters(name: &str, data: &[u8]) -> String {
    let (mut five, mut have, mut bits) = (vec![], 0u32, 0);
    for b in data {
        have = have << 8 | u32::from(*b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            five.push((have >> bits & 31) as u8);
        }
        have &= 31;
    }
    if bits > 0 {
        five.push((have << (5 - bits) & 31) as u8);
    }
    let c = check(front(name).chain(five.iter().copied()).chain([0; 6])) ^ 0x2bc8_30a3;
    five.extend((0..6).map(|i| (c >> (5 * (5 - i)) & 31) as u8));
    format!("{name}1{}", five.iter().map(|v| char::from(LETTERS[usize::from(*v)])).collect::<String>())
}

pub fn from_letters(name: &str, s: &str) -> Option<Vec<u8>> {
    let s: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    if s.len() > 1000 || (s.to_ascii_lowercase() != s && s.to_ascii_uppercase() != s) {
        return None;
    }
    let s = s.to_ascii_lowercase();
    let rest = s.strip_prefix(name)?.strip_prefix('1')?;
    let five: Vec<u8> =
        rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).map(|i| i as u8)).collect::<Option<_>>()?;
    if five.len() < 6 || check(front(name).chain(five.iter().copied())) != 0x2bc8_30a3 {
        return None;
    }
    let (mut out, mut have, mut bits) = (vec![], 0u32, 0);
    for v in &five[..five.len() - 6] {
        have = have << 5 | u32::from(*v);
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push((have >> bits) as u8);
            have &= (1 << bits) - 1;
        }
    }
    (bits < 5 && have == 0).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// From BIP350's lists of valid and invalid strings.
    #[test]
    fn checksums_as_in_bip350() {
        for s in [
            "A1LQFN3A",
            "a1lqfn3a",
            "an83characterlonghumanreadablepartthatcontainsthetheexcludedcharactersbioandnumber11sg7hg6",
            "abcdef1l7aum6echk45nj3s0wdvt2fg8x9yrzpqzd3ryx",
            "split1checkupstagehandshakeupstreamerranterredcaperredlc445v",
            "?1v759aa",
        ] {
            let s = s.to_ascii_lowercase();
            let (name, rest) = s.rsplit_once('1').unwrap();
            let five = rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).unwrap() as u8);
            assert_eq!(check(front(name).chain(five)), 0x2bc8_30a3, "{s}");
        }
        for s in ["M1VUXWEZ", "a1lqfn3q"] {
            let s = s.to_ascii_lowercase();
            let (name, rest) = s.rsplit_once('1').unwrap();
            let five = rest.bytes().map(|b| LETTERS.iter().position(|l| *l == b).unwrap() as u8);
            assert_ne!(check(front(name).chain(five)), 0x2bc8_30a3, "{s}");
        }
    }
}
