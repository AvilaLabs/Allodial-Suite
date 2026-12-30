//! Signing in on a new device with one that is open already. Each reads a code from the screen of the other one, and
//! nothing goes over a network. docs/STORAGE.md has the protocol in section 2.
//!
//! The new device makes a key pair for this one time and shows the public half. The old one makes another, seals the key of
//! Drive for the two together, and shows that. The short codes beside both are for the person to compare.

use crate::crypto::{self, th, Key};
use crate::keys::{drawn, pbkdf2, Branch, Numbered};
use crate::part::Fields;
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, Secp256k1, SecretKey};

/// The first byte of both codes. In version 0 the second one had nothing for sharing.
pub const VERSION: u8 = 1;
/// The first code: the version and a point.
pub const ONE: usize = 1 + 33;
/// How much of the name of the old device comes along, in bytes. With 38 the code has 192, and that is just what 49x49 cells hold.
pub const NAME: usize = 38;
/// The everyday branch for sharing with its generation.
const BRANCH: usize = 4 + 64;
/// Everything in the second code except the name: the version, a point, a generation, a key, the branch and 16 bytes that show it is whole.
pub const TWO: usize = 1 + 33 + 4 + 32 + BRANCH + 16;
/// What a short code takes. Without this somebody could try key pairs until one has the same.
pub const ROUNDS: u32 = 1 << 18;

const SEAL: &str = "allodial-suite/v0/device";
const LETTERS_ONE: &[u8] = b"allodial-suite/v0/device-code-1";
const LETTERS_TWO: &[u8] = b"allodial-suite/v0/device-code-2";
/// The ones that Bitcoin's addresses have, 5 bits each.
const ALPHABET: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";

pub type Point = [u8; 33];

/// What the new device gets.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Given {
    pub key: Numbered,
    /// What it shares with, and the generation of that. A Drive that was opened with the Allodial Key app has none, and then the code has
    /// zeros in its place.
    pub branch: Option<(u32, Branch)>,
}

impl Drop for Given {
    fn drop(&mut self) {
        wipe(&mut self.key.1);
        if let Some((_, b)) = &mut self.branch {
            wipe(&mut b.key);
            wipe(&mut b.chain);
        }
    }
}

/// So that nothing of it stays in memory. The compiler can't leave it out.
pub fn wipe(b: &mut [u8]) {
    b.fill(0);
    std::hint::black_box(b);
}

/// What was called before leaves copies on the stack, and this writes over them.
#[inline(never)]
pub fn scrub() {
    wipe(&mut [0xff; 64 * 1024]);
}

/// The half of a key pair that nobody sees. It is wiped when it goes.
struct Once(SecretKey);

impl Once {
    fn new(random: impl FnMut(&mut [u8])) -> Result<Once, String> {
        let (mut one, mut two) = drawn(random)?;
        let mut all = th("allodial-suite/v0/device-secret", &[&one, &two]);
        let secret = SecretKey::from_slice(&all);
        for b in [&mut one, &mut two, &mut all] {
            wipe(b);
        }
        Ok(Once(secret.expect("fails once in 2^127")))
    }

    fn point(&self) -> Point {
        self.0.public_key(&Secp256k1::signing_only()).serialize()
    }

    /// The key that both sides come to. `new` and `old` are the points of the two devices.
    fn shared(&self, theirs: &PublicKey, new: &Point, old: &Point) -> Key {
        let mut shared = SharedSecret::new(theirs, &self.0);
        let key = th(SEAL, &[shared.as_ref(), new, old]);
        shared.non_secure_erase();
        key
    }
}

impl Drop for Once {
    fn drop(&mut self) {
        self.0.non_secure_erase();
    }
}

fn letters(secret: &[u8], salt: &[u8]) -> String {
    let bits = pbkdf2(secret, salt, ROUNDS)[..5].iter().fold(0u64, |n, &b| n << 8 | u64::from(b));
    (0..8).rev().map(|i| char::from(ALPHABET[(bits >> (5 * i)) as usize & 31])).collect()
}

/// The short code of the first code.
pub fn letters_one(point: &Point) -> String {
    letters(&code_one(point), LETTERS_ONE)
}

/// The short code of the second one, for the new device with this point.
pub fn letters_two(new: &Point, code: &[u8]) -> String {
    letters(&[new, code].concat(), LETTERS_TWO)
}

fn code_one(point: &Point) -> [u8; ONE] {
    let mut code = [VERSION; ONE];
    code[1..].copy_from_slice(point);
    code
}

/// The new device, from its first code until it has read the second one.
pub struct New(Once);

impl New {
    #[allow(clippy::self_named_constructors)]
    pub fn new(random: impl FnMut(&mut [u8])) -> Result<New, String> {
        Once::new(random).map(New)
    }

    pub fn point(&self) -> Point {
        self.0.point()
    }

    /// The first code.
    pub fn code(&self) -> [u8; ONE] {
        code_one(&self.point())
    }

    /// What is in the second code, and what the old device is called. Anybody could have made that code, so it counts only once
    /// somebody has compared the letters.
    pub fn open(&self, code: &[u8]) -> Result<(Given, String), &'static str> {
        if code.len() == ONE && code[0] == VERSION {
            return Err("That is the code of a new device. This one needs the code of the device where Drive is open.");
        }
        let foreign = "That isn’t a code for signing in, or it is from another version of the suite.";
        if !(TWO..=TWO + NAME).contains(&code.len()) || code[0] != VERSION {
            return Err(foreign);
        }
        let old: Point = code[1..34].try_into().expect("33");
        let theirs = PublicKey::from_slice(&old).map_err(|_| foreign)?;
        let mut key = self.0.shared(&theirs, &self.point(), &old);
        let plain = crypto::open(&key, &code[34..]);
        wipe(&mut key);
        let mut plain = plain.ok_or("That code is for another device, or a part of it is damaged.")?;
        let read = |plain: &[u8]| {
            let mut f = Fields(plain);
            let key = (f.number()?, f.take()?);
            let (branch, name) = f.0.split_at_checked(BRANCH)?;
            let branch = if branch == [0; BRANCH] {
                None
            } else {
                let mut f = Fields(branch);
                Some((f.number()?, f.branch()?))
            };
            Some((Given { key, branch }, shown(std::str::from_utf8(name).ok()?)))
        };
        let out = read(&plain).ok_or(foreign);
        wipe(&mut plain);
        out
    }
}

/// Without what can't be seen, or turns the letters around it.
fn shown(name: &str) -> String {
    let odd = |c: char| {
        c.is_control()
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
    };
    name.chars().filter(|c| !odd(*c)).collect()
}

/// The point in the first code, if it is one.
pub fn read(code: &[u8]) -> Result<Point, &'static str> {
    if (TWO..=TWO + NAME).contains(&code.len()) && code[0] == VERSION {
        return Err("That is the code of a device where Drive is open. This one needs the code of the new device.");
    }
    let foreign = "That isn’t a code for signing in, or it is from another version of the suite.";
    let point = code.strip_prefix(&[VERSION]).and_then(|p| Point::try_from(p).ok()).ok_or(foreign)?;
    PublicKey::from_slice(&point).map_err(|_| foreign)?;
    Ok(point)
}

/// The second code, for the new device with this point. The key pair for it is made and forgotten in here.
pub fn answer(new: &Point, given: &Given, name: &str, random: impl FnMut(&mut [u8])) -> Result<Vec<u8>, String> {
    seal(&Once::new(random)?, new, given, name)
}

fn seal(once: &Once, new: &Point, given: &Given, name: &str) -> Result<Vec<u8>, String> {
    let theirs = PublicKey::from_slice(new).map_err(|e| e.to_string())?;
    let old = once.point();
    let cut = (0..=NAME.min(name.len())).rev().find(|&i| name.is_char_boundary(i)).unwrap_or(0);
    let mut plain = Vec::with_capacity(36 + BRANCH + cut); // it never grows, so no copy of the key is left behind
    plain.extend(given.key.0.to_be_bytes());
    plain.extend(given.key.1);
    match &given.branch {
        Some((generation, b)) => {
            plain.extend(generation.to_be_bytes());
            plain.extend(b.key);
            plain.extend(b.chain);
        }
        None => plain.extend([0; BRANCH]),
    }
    plain.extend(&name.as_bytes()[..cut]);
    let mut shared = once.shared(&theirs, new, &old);
    let sealed = crypto::seal(&shared, &plain);
    wipe(&mut plain);
    wipe(&mut shared);
    Ok([&[VERSION], &old[..], &sealed].concat())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// A random source for a test. It starts somewhere else for each number.
    fn source(start: u8) -> impl FnMut(&mut [u8]) {
        let mut n = 0u8;
        move |b| {
            n += 1;
            b.copy_from_slice(&crypto::sha256(&[start, n]));
        }
    }

    fn once(secret: &Key) -> Once {
        Once(SecretKey::from_slice(secret).unwrap())
    }

    fn key() -> Given {
        Given { key: (3, [0xab; 32]), branch: Some((2, Branch { key: [0xcd; 32], chain: [0xef; 32] })) }
    }

    /// core/tests/device.py works these out from the description alone.
    #[test]
    fn the_examples() {
        let sha = |s: &str| crypto::sha256(s.as_bytes());
        for (t, e, given, name, [one, first, two, second]) in [
            (
                [5; 32],
                [9; 32],
                Given {
                    key: (0, sha("a key")),
                    branch: Some((1, Branch { key: sha("a branch"), chain: sha("its chain") })),
                },
                "Firefox on Linux",
                [
                    "010362c0a046dacce86ddd0343c6d3c7c79c2208ba0d9c9cf24a6d046d21d21f90f7",
                    "qnhw7pd8",
                    "010256b328b30c8bf5839e24058747879408bdb36241dc9c2e7c619faa12b292096743b6837d0099b746a498d3329288\
                     bd6f1b7128bd1f42a95f9fadb80615026e2ac9fb4324c923eddb6f990efe3f67ee658f2c9082bdbd003e6406f1bd7797\
                     f3a2cc8fc4ec3f02a1bd9553e77b3dd2059d76b6606b941bf64d396906d365d21622a5c50fc403f529652039507d7004\
                     b4022bf5d2ac97185acaf289a5ad676409dec483f3b9245d413e",
                    "w7dr59xr",
                ],
            ),
            (
                sha("t"),
                sha("e"),
                Given { key: (70_000, sha("another")), branch: None },
                "",
                [
                    "0102a85198350d998c4764230ace5812b5c0eaa222d3a9cd814f1cbe97702d1f8504",
                    "mtzsx6nw",
                    "010278a28d0eac9916ef46613d9dbac706acc218e64864d4b4c1fcb0c759b6205b2b3c7690d8d708b069eb6df8e68b72\
                     9591c01b4eae1e06278aabe0aaab81b5e2a6eb3bace86769f9449a32fa5acfa374f053ab024cb890964d9963080c59b5\
                     801ab86ac789ca6e982c5ebe5583bb15ee6ce3b8cbaa2ee6ec022d24040d77215183acc316d6cae32ec72f6533f98748\
                     63d9b5a9e11cf736c6a5",
                    "96xc6vj5",
                ],
            ),
        ] {
            let new = New(once(&t));
            assert_eq!((hex(&new.code()).as_str(), letters_one(&new.point()).as_str()), (one, first));
            let code = seal(&once(&e), &read(&new.code()).unwrap(), &given, name).unwrap();
            assert_eq!((hex(&code).as_str(), letters_two(&new.point(), &code).as_str()), (two, second));
            assert_eq!(new.open(&code), Ok((given, name.into())));
        }
    }

    #[test]
    fn there_and_back() {
        let new = New::new(source(0)).unwrap();
        let point = read(&new.code()).unwrap();
        assert_eq!(point, new.point());
        for (name, comes) in [
            ("", ""),
            ("Brave on Mac", "Brave on Mac"),
            (&"x".repeat(50), &"x".repeat(38)),
            (&"é".repeat(30), &"é".repeat(19)),
            (&format!("a{}", "é".repeat(30)), &format!("a{}", "é".repeat(18))),
            ("Mine\u{202e}\n", "Mine"),
        ] {
            let code = answer(&point, &key(), name, source(1)).unwrap();
            assert!((TWO..=TWO + NAME).contains(&code.len()));
            assert_eq!(new.open(&code), Ok((key(), comes.into())));
        }
        // Two answers to one code have nothing in common, and neither have their letters.
        let [a, b] = [1, 2].map(|n| answer(&point, &key(), "", source(n)).unwrap());
        assert_ne!(a[1..34], b[1..34]);
        assert_ne!(letters_two(&point, &a), letters_two(&point, &b));
    }

    /// A changed first code is refused, or it is another point. Then the letters are others, and what is sealed for it doesn't
    /// open on the new device.
    #[test]
    fn a_spoiled_first_code() {
        let new = New::new(source(0)).unwrap();
        let (code, first) = (new.code(), letters_one(&new.point()));
        let mut points = 0;
        for i in 0..code.len() {
            for flip in 1..=255 {
                let mut other = code;
                other[i] ^= flip;
                let Ok(point) = read(&other) else { continue };
                assert!(i > 0, "another version");
                points += 1;
                assert!(new.open(&answer(&point, &key(), "", source(1)).unwrap()).is_err());
                if flip == 1 {
                    assert_ne!(letters_one(&point), first);
                }
            }
        }
        assert!((3000..5500).contains(&points), "about half of all numbers belong to a point, not {points}");
    }

    #[test]
    fn a_spoiled_second_code() {
        let new = New::new(source(0)).unwrap();
        let code = answer(&new.point(), &key(), "Brave on Mac", source(1)).unwrap();
        for i in 0..code.len() {
            for flip in 1..=255 {
                let mut other = code.clone();
                other[i] ^= flip;
                assert!(new.open(&other).is_err());
            }
        }
        for n in 0..code.len() {
            assert!(new.open(&code[..n]).is_err());
        }
        assert!(new.open(&[&code[..], &[0]].concat()).is_err());
        assert!(new.open(&[&code[..], &[0; 100]].concat()).is_err());
    }

    #[test]
    fn not_the_right_kind_of_code() {
        let new = New::new(source(0)).unwrap();
        let (one, two) = (new.code(), answer(&new.point(), &key(), "", source(1)).unwrap());
        assert!(read(&two).unwrap_err().contains("is open"));
        assert!(new.open(&one).unwrap_err().contains("new device"));
        for n in 0..ONE {
            assert!(read(&one[..n]).is_err());
        }
        assert!(read(&[&one[..], &[0]].concat()).is_err());
        // 5 isn't the x of a point, nor is a number beyond the field, and the first byte says which y it is.
        let mut off = [0; ONE];
        off[0] = VERSION;
        off[1] = 2;
        off[ONE - 1] = 5;
        assert!(read(&off).is_err());
        assert!(read(&[&[VERSION, 2][..], &[0xff; 32]].concat()).is_err());
        assert!(read(&[0; ONE]).is_err());
        for head in [0, 1, 4, 5, 6, 7] {
            let mut other = one;
            other[1] = head;
            assert!(read(&other).is_err());
        }
        assert!(seal(&once(&[9; 32]), off[1..].try_into().unwrap(), &key(), "").is_err());
        // A second code with a point that isn't one.
        let mut other = two;
        other[1..34].copy_from_slice(&off[1..]);
        assert!(new.open(&other).is_err());
    }

    /// Nobody can tell from the code whether there is a branch in it, and half of one is refused.
    #[test]
    fn with_and_without_a_branch() {
        let new = New::new(source(0)).unwrap();
        let give = |branch: Option<(u32, Key, Key)>| {
            let given =
                Given { key: (3, [0xab; 32]), branch: branch.map(|(g, key, chain)| (g, Branch { key, chain })) };
            let code = answer(&new.point(), &given, "Mine", source(1)).unwrap();
            assert_eq!(code.len(), TWO + 4);
            (new.open(&code), given)
        };
        for good in [None, Some((0, [1; 32], [0; 32])), Some((7, [1; 32], [2; 32]))] {
            let (came, given) = give(good);
            assert_eq!(came, Ok((given, "Mine".into())));
        }
        for half in [(0, [0; 32], [1; 32]), (1, [0; 32], [0; 32]), (1, [0xff; 32], [1; 32])] {
            assert!(give(Some(half)).0.is_err());
        }
        assert_eq!((TWO, TWO + NAME), (154, 192));
    }

    /// One of the two is older. The first code shows that already, before anything is given.
    #[test]
    fn the_version_before_is_refused() {
        let new = New::new(source(0)).unwrap();
        let mut one = new.code();
        one[0] = 0;
        assert!(read(&one).unwrap_err().contains("another version"));
        let mut two = answer(&new.point(), &key(), "", source(1)).unwrap();
        two[0] = 0;
        assert!(new.open(&two).unwrap_err().contains("another version"));
        assert!(new.open(&two[..100]).unwrap_err().contains("another version"));
    }

    #[test]
    fn a_code_for_another_device() {
        let (new, other) = (New::new(source(0)).unwrap(), New::new(source(5)).unwrap());
        let code = answer(&other.point(), &key(), "", source(1)).unwrap();
        assert!(new.open(&code).unwrap_err().contains("another device"));
        assert!(other.open(&code).is_ok());
    }

    /// Both codes, both short codes and everything that is public about how they are made.
    #[test]
    fn a_film_of_both_screens_opens_nothing() {
        let (t, e) = ([5; 32], [9; 32]);
        let new = New(once(&t));
        let (one, point) = (new.code(), new.point());
        let code = seal(&once(&e), &point, &key(), "Brave on Mac").unwrap();
        let old: Point = code[1..34].try_into().unwrap();
        let shorts = [letters_one(&point), letters_two(&point, &code)];
        let seen: Vec<Vec<u8>> = vec![
            vec![],
            vec![0; 32],
            one.to_vec(),
            code.clone(),
            point.to_vec(),
            old.to_vec(),
            point[1..].to_vec(),
            old[1..].to_vec(),
            [point, old].concat(),
            [old, point].concat(),
            PublicKey::from_slice(&point)
                .unwrap()
                .combine(&PublicKey::from_slice(&old).unwrap())
                .unwrap()
                .serialize()
                .into(),
            shorts[0].clone().into(),
            shorts[1].clone().into(),
            shorts.concat().into(),
            pbkdf2(&one, LETTERS_ONE, ROUNDS).to_vec(),
            pbkdf2(&[&point[..], &code].concat(), LETTERS_TWO, ROUNDS).to_vec(),
        ];
        let opens = |key: &Key| crypto::open(key, &code[34..]).is_some();
        for s in &seen {
            let hash = crypto::sha256(s);
            for shared in [&s[..], &s[..s.len().min(32)], &hash] {
                assert!(!opens(&th(SEAL, &[shared, &point, &old])));
                assert!(!opens(&th(SEAL, &[shared, &old, &point])));
            }
            // As if it were the secret of one of the two.
            for guess in [hash].into_iter().chain(s.get(..32).and_then(|b| b.try_into().ok())) {
                let Ok(secret) = SecretKey::from_slice(&guess) else { continue };
                assert!(New(Once(secret)).open(&code).is_err());
            }
            assert!(!opens(&hash));
        }
        // Either of the two secrets does.
        assert!(opens(&once(&t).shared(&PublicKey::from_slice(&old).unwrap(), &point, &old)));
        assert!(opens(&once(&e).shared(&PublicKey::from_slice(&point).unwrap(), &point, &old)));
        // Nor is there anything of the key in the codes as it is.
        assert!(![&one[..], &code].concat().windows(8).any(|w| w == [0xab; 8] || w == [0xcd; 8] || w == [0xef; 8]));
    }

    #[test]
    fn no_code_from_a_source_that_is_broken() {
        assert!(New::new(|_| ()).is_err());
        assert!(New::new(|b| b.fill(7)).is_err());
        assert!(New::new(|b| b.copy_from_slice(&crypto::sha256(b"x"))).is_err());
        let point = New::new(source(0)).unwrap().point();
        assert!(answer(&point, &key(), "", |_| ()).is_err());
    }
}
