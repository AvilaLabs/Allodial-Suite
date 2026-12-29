//! Addresses as people read them: Bech32 (BIP173) and Bech32m (BIP350). Only the kinds that begin with the network's own
//! letters are known, which are all of the last years.

use crate::net::NET;

const LETTERS: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const M: u32 = 0x2bc8_30a3;

fn sum(prefix: &str, data: &[u8]) -> u32 {
    let step = |c: u32, v: u8| {
        let top = c >> 25;
        let c = (c & 0x1ff_ffff) << 5 ^ u32::from(v);
        [0x3b6a_57b2, 0x2650_8e6d, 0x1ea1_19fa, 0x3d42_33dd, 0x2a14_62b3].iter().enumerate().fold(c, |c, (i, g)| {
            if top >> i & 1 == 1 {
                c ^ g
            } else {
                c
            }
        })
    };
    let high = prefix.bytes().map(|b| b >> 5);
    let low = prefix.bytes().map(|b| b & 31);
    high.chain([0]).chain(low).chain(data.iter().copied()).fold(1, step)
}

fn regroup(data: &[u8], from: u32, to: u32, fill: bool) -> Option<Vec<u8>> {
    let (mut have, mut bits, mut out) = (0u32, 0, vec![]);
    for v in data {
        have = (have << from | u32::from(*v)) & 0xfff;
        bits += from;
        while bits >= to {
            bits -= to;
            out.push((have >> bits & ((1 << to) - 1)) as u8);
        }
    }
    let rest = have & ((1 << bits) - 1);
    if fill {
        if bits > 0 {
            out.push((rest << (to - bits)) as u8);
        }
    } else if bits >= from || rest != 0 {
        return None;
    }
    Some(out)
}

pub(crate) fn write(prefix: &str, version: u8, program: &[u8]) -> String {
    let mut data = vec![version];
    data.extend(regroup(program, 8, 5, true).expect("filled up"));
    let end = [&data[..], &[0; 6]].concat();
    let s = sum(prefix, &end) ^ if version == 0 { 1 } else { M };
    data.extend((0..6).map(|i| (s >> (5 * (5 - i)) & 31) as u8));
    prefix.chars().chain(['1']).chain(data.iter().map(|d| char::from(LETTERS[usize::from(*d)]))).collect()
}

/// The version and the program, for addresses that begin with `prefix`.
pub(crate) fn read(prefix: &str, s: &str) -> Option<(u8, Vec<u8>)> {
    if s.len() > 90
        || !s.is_ascii()
        || (s.bytes().any(|b| b.is_ascii_lowercase()) && s.bytes().any(|b| b.is_ascii_uppercase()))
    {
        return None;
    }
    let s = s.to_ascii_lowercase();
    let (head, data) = s.rsplit_once('1')?;
    if head != prefix || data.len() < 7 {
        return None;
    }
    let data =
        data.bytes().map(|b| LETTERS.iter().position(|l| *l == b).map(|p| p as u8)).collect::<Option<Vec<_>>>()?;
    let version = data[0];
    let program = regroup(&data[1..data.len() - 6], 5, 8, false)?;
    let right = sum(prefix, &data) == if version == 0 { 1 } else { M };
    let size = if version == 0 { matches!(program.len(), 20 | 32) } else { (2..=40).contains(&program.len()) };
    (right && size && version <= 16).then_some((version, program))
}

pub(crate) fn script(version: u8, program: &[u8]) -> Vec<u8> {
    let first = if version == 0 { 0 } else { 0x50 + version };
    [&[first, program.len() as u8], program].concat()
}

/// The script of a taproot output with this key.
pub fn taproot(key: &[u8; 32]) -> Vec<u8> {
    script(1, key)
}

/// The key of a taproot output, if the script is one.
pub fn key_of(script: &[u8]) -> Option<[u8; 32]> {
    script.strip_prefix(&[0x51, 32])?.try_into().ok()
}

/// How a key is shown to people.
pub fn show(key: &[u8; 32]) -> String {
    write(NET.prefix, 1, key)
}

/// The script behind an address that somebody typed or pasted. Says what is wrong with it. An address of another network has its
/// own answer, since that is the mistake that costs money.
pub fn parse(s: &str) -> Result<Vec<u8>, &'static str> {
    let s = s.trim();
    let mine = s.get(..NET.prefix.len()).is_some_and(|p| p.eq_ignore_ascii_case(NET.prefix));
    if !mine || s.as_bytes().get(NET.prefix.len()) != Some(&b'1') {
        return Err("This isn't an address for test coins of this network. Nothing was sent.");
    }
    let (version, program) = read(NET.prefix, s).ok_or("There is a mistake in this address.")?;
    match (version, program.len()) {
        (0, _) => {}
        (1, 32) => {
            if secp256k1::XOnlyPublicKey::from_slice(&program).is_err() {
                return Err("Nobody could ever spend from this address.");
            }
        }
        _ => return Err("This is a kind of address that doesn't exist yet."),
    }
    Ok(script(version, &program))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{hex, unhex};

    #[test]
    fn addresses_as_in_bip350() {
        let (mut good, mut bad) = (0, 0);
        for l in include_str!("../tests/vectors/bip350.txt").lines().skip(1) {
            let w: Vec<&str> = l.split(' ').collect();
            let head = w[1].to_lowercase().rsplit_once('1').unwrap().0.to_string();
            if w[0] == "good" {
                let (v, p) = read(&head, w[1]).unwrap();
                assert_eq!(hex(&script(v, &p)), w[2]);
                assert_eq!(write(&head, v, &p), w[1].to_lowercase());
                good += 1;
            } else {
                assert!(["bc", "tb"].iter().all(|h| read(h, w[1]).is_none()), "{}", w[1]);
                bad += 1;
            }
        }
        assert_eq!((good, bad), (8, 15));
    }

    #[test]
    fn a_changed_letter_is_noticed() {
        let a = show(&unhex("79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798").try_into().unwrap());
        assert_eq!(parse(&a).unwrap()[..2], [0x51, 32]);
        assert_eq!(parse(&a.to_uppercase()), parse(&a));
        for i in 0..a.len() {
            let mut b = a.clone().into_bytes();
            b[i] = if b[i] == b'q' { b'p' } else { b'q' };
            assert!(parse(std::str::from_utf8(&b).unwrap()).is_err(), "{i}");
        }
        assert!(parse("").is_err() && parse("bcrt").is_err() && parse("bcrt1").is_err() && parse("ä").is_err());
    }
}
