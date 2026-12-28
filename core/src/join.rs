//! Letting another computer in, and opening Drive with an Allodial Key that Drive's key doesn't come from.
//!
//! Computers that share a signing device have the same everyday key, so Drive opens on each of them without any of this.
//! Somebody without one has a seed that stays on one computer. For their second one there is a code. The new computer
//! shows it, and it is typed in on one where Drive is open. The host only passes on what the two leave for each other.
//!
//! The code itself never goes to the host. The names and the sealing of both messages come from it, so the host can't
//! read or change them, or make one up. Drive's key is sealed for a key pair of the new computer as well, so somebody
//! who saw the code gets nothing out of what the host has.
//!
//! Such a computer has an Allodial Key of its own, or none. If it has one, a copy of Drive's key is left at the host,
//! sealed under the key that this one gives. That is a door.

use crate::crypto::{self, th, Key, Proof};
use crate::host::{Have, Host, Put};
use crate::keys;
use crate::rows::in_use;
use crate::wire::{Reader, Writer};
use crate::{Fail, Result};
use secp256k1::ecdh::SharedSecret;
use secp256k1::{PublicKey, SecretKey};

/// Without I, L, O and U, which look like something else or make words.
const LETTERS: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/// How many seconds a code is good for.
pub const LASTS: u64 = 600;

/// 80 bits, as 16 letters.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Code([u8; 10]);

impl Code {
    pub fn show(&self) -> String {
        let all = self.0.iter().fold(0u128, |a, b| a << 8 | u128::from(*b));
        let letters: Vec<u8> = (0..16).rev().map(|i| LETTERS[(all >> (5 * i)) as usize & 31]).collect();
        let parts: Vec<&str> = letters.chunks(4).map(|c| std::str::from_utf8(c).expect("letters")).collect();
        parts.join("-")
    }

    /// Takes it however somebody types it.
    pub fn read(typed: &str) -> Option<Code> {
        let mut all = 0u128;
        let mut count = 0;
        for c in typed.chars().filter(|c| !c.is_whitespace() && *c != '-') {
            let c = match c.to_ascii_uppercase() {
                'I' | 'L' => '1',
                'O' => '0',
                c => c,
            };
            all = all << 5 | LETTERS.iter().position(|l| char::from(*l) == c)? as u128;
            count += 1;
            if count > 16 {
                return None;
            }
        }
        (count == 16).then(|| Code(all.to_be_bytes()[6..].try_into().expect("ten")))
    }

    fn secret(&self, what: &str) -> Key {
        th(&format!("allodial-suite/v0/join-{what}"), &[&self.0])
    }

    /// Where a message lies. Both know enough to have it removed.
    fn place(&self, what: &str) -> Proof {
        Proof { secret: self.secret(&format!("{what}-remover")), inner: self.secret(&format!("{what}-name")) }
    }
}

fn wrong(why: &str) -> Fail {
    Fail::Disk(why.into())
}

/// What the answer is sealed under, beside the code.
fn between(theirs: &PublicKey, mine: &SecretKey, new: &[u8; 33], old: &[u8; 33], code: &Code) -> Key {
    let shared = SharedSecret::new(theirs, mine).secret_bytes();
    th("allodial-suite/v0/join-answer", &[&shared, new, old, &code.0])
}

fn pair(random: &mut dyn FnMut(&mut [u8])) -> (SecretKey, [u8; 33]) {
    loop {
        let mut b = [0; 32];
        random(&mut b);
        if let Some(point) = keys::ask(&b) {
            return (SecretKey::from_slice(&b).expect("it has a point"), point);
        }
    }
}

/// A computer that waits to be let in.
pub struct Joining {
    code: Code,
    secret: SecretKey,
    point: [u8; 33],
    since: u64,
}

impl Joining {
    pub fn ask(host: &dyn Host, random: &mut dyn FnMut(&mut [u8])) -> Result<Joining> {
        let mut code = Code([0; 10]);
        random(&mut code.0);
        let ((secret, point), since) = (pair(random), host.now()?);
        let ask = crypto::seal_salted(&code.secret("ask"), &[&since.to_be_bytes()[..], &point].concat());
        match host.put_soon(code.place("ask").name(), &ask)? {
            Put::Stored => Ok(Joining { code, secret, point, since }),
            Put::Taken => Err(Fail::Host("has something else there. Try again".into())),
        }
    }

    pub fn code(&self) -> String {
        self.code.show()
    }

    /// The keys of Drive, the oldest first, once somebody has typed the code. What the two left is removed then.
    pub fn look(&self, host: &dyn Host) -> Result<Option<Vec<Key>>> {
        let body = host.get_piece(self.code.place("answer").name())?;
        let Some(roots) = body.map(|b| self.open(&b)) else {
            if host.now()? > self.since + LASTS {
                self.drop(host);
                return Err(wrong("This code is too old. Take a new one."));
            }
            return Ok(None);
        };
        self.drop(host);
        roots.map(Some).ok_or_else(|| wrong("What came back can't be read. Take a new code."))
    }

    fn open(&self, body: &[u8]) -> Option<Vec<Key>> {
        let b = crypto::open_salted(&self.code.secret("answer"), body)?;
        let (old, sealed) = b.split_first_chunk::<33>()?;
        let key = between(&PublicKey::from_slice(old).ok()?, &self.secret, &self.point, old, &self.code);
        read_roots(&crypto::open(&key, sealed)?)
    }

    /// Nobody waits any more. If it doesn't work, the code is too old in a moment anyway.
    pub fn drop(&self, host: &dyn Host) {
        let _ = host.leave(&[self.code.place("ask"), self.code.place("answer")], true);
    }
}

/// Gives the keys of Drive to the computer that shows this code.
pub fn let_in(host: &dyn Host, typed: &str, roots: &[Key], random: &mut dyn FnMut(&mut [u8])) -> Result<()> {
    let code = Code::read(typed).ok_or_else(|| wrong("A code has 16 letters and digits. Check it."))?;
    let nobody = || wrong("No computer is waiting with this code. Check it, or take a new one there.");
    let used = || wrong("This code was used already. Take a new one there.");
    let have = host.have(&[code.place("ask").name(), code.place("answer").name()])?;
    if have.get(1).is_some_and(|h| *h != Have::No) {
        return Err(used());
    }
    if have.first() == Some(&Have::Leaving) {
        return Err(nobody()); // somebody went back there, or took another code
    }
    let body = host.get_piece(code.place("ask").name())?.ok_or_else(nobody)?;
    let ask = crypto::open_salted(&code.secret("ask"), &body).ok_or_else(nobody)?;
    let mut r = Reader(&ask);
    let (since, new) = (r.array().map(u64::from_be_bytes), r.array::<33>());
    let (since, new) = since.zip(new).ok_or_else(nobody)?;
    let theirs = PublicKey::from_slice(&new).map_err(|_| nobody())?;
    if host.now()? > since + LASTS {
        return Err(wrong("This code is too old. Take a new one there."));
    }
    let (secret, old) = pair(random);
    let sealed = crypto::seal(&between(&theirs, &secret, &new, &old, &code), &roots.concat());
    let answer = crypto::seal_salted(&code.secret("answer"), &[&old[..], &sealed].concat());
    match host.put_soon(code.place("answer").name(), &answer)? {
        Put::Stored => Ok(()),
        Put::Taken => Err(used()),
    }
}

fn read_roots(b: &[u8]) -> Option<Vec<Key>> {
    let (roots, rest) = b.as_chunks::<32>();
    (rest.is_empty() && !roots.is_empty()).then(|| roots.to_vec())
}

// ---- doors ------------------------------------------------------------------------------------------------

/// There can be several for one key, since a new one is left before the last one goes, and that takes 30 days.
const DOORS: u8 = 16;

fn door(key: &Key, n: u8) -> (Proof, Key) {
    let make = |what: &str| th(&format!("allodial-suite/v0/door-{what}"), &[key, &[n]]);
    (Proof { secret: make("remover"), inner: make("name") }, make("key"))
}

/// The newest door of each of these keys, with the place of the key, the time it was made and the keys behind it.
fn doors_of(host: &dyn Host, keys: &[Key]) -> Result<Vec<(usize, u64, Vec<Key>)>> {
    let all: Vec<_> = (0..keys.len()).flat_map(|i| (0..DOORS).map(move |n| (i, n))).collect();
    let names: Vec<_> = all.iter().map(|(i, n)| door(&keys[*i], *n).0.name()).collect();
    let mut out: Vec<(usize, u64, Vec<Key>)> = Vec::new();
    for (((i, n), name), have) in all.iter().zip(&names).zip(host.have(&names)?) {
        if have == Have::No {
            continue;
        }
        let body = host.get_piece(*name)?;
        let Some(b) = body.and_then(|b| crypto::open_salted(&door(&keys[*i], *n).1, &b)) else { continue };
        let mut r = Reader(&b);
        let Some((when, roots)) = r.array().map(u64::from_be_bytes).zip(read_roots(r.0)) else { continue };
        match out.last_mut().filter(|d| d.0 == *i) {
            Some(d) if d.1 >= when => {}
            Some(d) => (d.1, d.2) = (when, roots),
            None => out.push((*i, when, roots)),
        }
    }
    Ok(out)
}

/// The keys of Drive, if one of these keys has a door to them, and which one that is. The keys are the oldest first.
///
/// The newest key decides, and not the newest door. An older key can be on a computer that was stolen, and whoever has it can
/// leave a door that leads to files of their own. For the same reason a door doesn't count if its key or a later one is
/// in use itself.
pub fn through(host: &dyn Host, keys: &[Key]) -> Result<Option<(usize, Vec<Key>)>> {
    let Some((i, _, roots)) = doors_of(host, keys)?.pop() else { return Ok(None) };
    let used = in_use(host, &keys[i..])?.contains(&true);
    Ok((!used).then_some((i, roots)))
}

/// Leaves the keys of Drive for whoever has this one, and lets go of what was there for it.
pub fn make_door(host: &dyn Host, key: &Key, roots: &[Key]) -> Result<()> {
    let now = host.now()?;
    let before = doors_of(host, &[*key])?.pop();
    if before.as_ref().is_some_and(|d| d.2 == roots) {
        return Ok(());
    }
    let have = host.have(&(0..DOORS).map(|n| door(key, n).0.name()).collect::<Vec<_>>())?;
    let free = have.iter().position(|h| *h == Have::No);
    let n = free.ok_or_else(|| Fail::Host("has no room for this. It gets some in a few days".into()))? as u8;
    let mut w = Writer::default();
    // Later than the last one, whatever the clock of the host has done.
    w.raw(&now.max(before.map_or(0, |d| d.1 + 1)).to_be_bytes());
    w.raw(&roots.concat());
    let (place, seal) = door(key, n);
    if host.put_piece(place.name(), &crypto::seal_salted(&seal, &w.0))? == Put::Taken {
        return Err(Fail::Host("has something else there. Try again".into()));
    }
    let others = have.iter().enumerate().filter(|(i, h)| **h == Have::Yes && *i != usize::from(n));
    let others: Vec<Proof> = others.map(|(i, _)| door(key, i as u8).0).collect();
    // The new one counts all the same if this doesn't work.
    let _ = host.leave(&others, true);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::MemoryHost;

    fn random() -> impl FnMut(&mut [u8]) {
        let mut n = 0u64;
        move |b| {
            for c in b.chunks_mut(32) {
                n += 1;
                c.copy_from_slice(&th("test", &[&n.to_be_bytes()])[..c.len()]);
            }
        }
    }

    fn later(h: &MemoryHost, by: u64) {
        *h.time.lock().unwrap() += by;
    }

    #[test]
    fn a_code_is_read_however_it_is_typed() {
        for b in [[0; 10], [255; 10], [0, 17, 34, 51, 68, 85, 102, 119, 136, 153]] {
            let shown = Code(b).show();
            assert_eq!((shown.len(), Code::read(&shown)), (19, Some(Code(b))));
            assert_eq!(Code::read(&format!(" {} ", shown.to_lowercase().replace('-', " "))), Some(Code(b)));
        }
        assert_eq!(Code::read("oOlL-iI00-0000-0000"), Code::read("0011-1100-0000-0000"));
        for bad in ["", "0011-1100-0000-000", "0011-1100-0000-00000", "0011-1100-0000-000U", "0011-1100-0000-000é"] {
            assert_eq!(Code::read(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_computer_is_let_in_once() {
        let (h, mut r) = (MemoryHost::default(), random());
        let (roots, new) = ([[7; 32], [8; 32]], Joining::ask(&h, &mut r).unwrap());
        assert_eq!(new.look(&h), Ok(None));
        let said = |code: &str, r: &mut dyn FnMut(&mut [u8])| match let_in(&h, code, &roots, r) {
            Err(Fail::Disk(m)) => m,
            other => format!("{other:?}"),
        };
        let mut other = new.code().into_bytes();
        other[0] = if other[0] == b'0' { b'1' } else { b'0' };
        assert!(said(std::str::from_utf8(&other).unwrap(), &mut r).starts_with("No computer"));
        assert!(said("abc", &mut r).starts_with("A code has 16"));
        let_in(&h, &new.code(), &roots, &mut r).unwrap();
        assert!(said(&new.code(), &mut r).starts_with("This code was used"));
        assert_eq!(new.look(&h), Ok(Some(roots.to_vec())));
        assert!(said(&new.code(), &mut r).starts_with("This code was used"));
        let gone = Joining::ask(&h, &mut r).unwrap();
        gone.drop(&h);
        assert!(said(&gone.code(), &mut r).starts_with("No computer"));
        // Both messages go a day later.
        assert_eq!(h.pieces.lock().unwrap().len(), 3);
        later(&h, 86_400);
        h.now().unwrap();
        assert!(h.pieces.lock().unwrap().is_empty());
    }

    #[test]
    fn a_code_runs_out_on_both_sides() {
        let (h, mut r) = (MemoryHost::default(), random());
        let new = Joining::ask(&h, &mut r).unwrap();
        later(&h, LASTS);
        assert_eq!(new.look(&h), Ok(None));
        later(&h, 1);
        let old = |r: Result<()>| matches!(r, Err(Fail::Disk(m)) if m.contains("too old"));
        assert!(old(let_in(&h, &new.code(), &[[7; 32]], &mut r)));
        assert!(old(new.look(&h).map(|_| ())));
    }

    /// The host has everything that passes through it, and somebody may have read the code from the screen as well.
    #[test]
    fn nobody_in_between_gets_or_changes_anything() {
        let (h, mut r) = (MemoryHost::default(), random());
        let new = Joining::ask(&h, &mut r).unwrap();
        let_in(&h, &new.code(), &[[7; 32]], &mut r).unwrap();
        for body in h.pieces.lock().unwrap().values() {
            assert_eq!(body.len(), crypto::PIECE_SMALL); // like any other piece
        }
        let name = new.code.place("answer").name();
        let right = h.get_piece(name).unwrap().unwrap();
        // With the code but without the secret of the new computer it doesn't open.
        let (secret, point) = pair(&mut r);
        let spy = Joining { code: new.code, secret, point, since: 0 };
        assert_eq!(spy.open(&right), None);
        // Nor does an answer that the host made up or changed.
        let mut changed = right.clone();
        changed[100] ^= 1;
        for bad in [changed, crypto::seal_salted(&[1; 32], &[0; 200]), vec![], vec![0; crypto::PIECE_SMALL]] {
            assert_eq!(new.open(&bad), None);
        }
        assert_eq!(new.open(&right), Some(vec![[7; 32]]));
        // An answer to another code doesn't fit either.
        let second = Joining::ask(&h, &mut r).unwrap();
        assert_eq!(second.open(&right), None);
    }

    /// Somebody who stole a computer has the key from before it was locked out, and can leave a door for that one.
    #[test]
    fn a_door_for_an_old_key_doesnt_lead_away() {
        let h = MemoryHost::default();
        let (old, new, theirs) = ([1; 32], [2; 32], [9; 32]);
        let uses = |k: &Key| h.put_piece(crate::rows::mark(k).0, b"in use").unwrap();
        make_door(&h, &old, &[theirs]).unwrap();
        uses(&old);
        assert_eq!(through(&h, &[old]), Ok(None)); // the key itself opens something
        uses(&new);
        assert_eq!(through(&h, &[old, new]), Ok(None));
        // The same if the new one has a door, whatever the time on the other says.
        let h = MemoryHost::default();
        make_door(&h, &new, &[[7; 32]]).unwrap();
        later(&h, 1000);
        make_door(&h, &old, &[theirs]).unwrap();
        assert_eq!(through(&h, &[old, new]), Ok(Some((1, vec![[7; 32]]))));
    }

    #[test]
    fn a_door_leads_to_the_newest_keys() {
        let h = MemoryHost::default();
        let (mine, other) = ([1; 32], [2; 32]);
        assert_eq!(through(&h, &[mine, other]), Ok(None));
        make_door(&h, &mine, &[[7; 32]]).unwrap();
        make_door(&h, &mine, &[[7; 32]]).unwrap();
        assert_eq!(h.pieces.lock().unwrap().len(), 1); // the same again changes nothing
                                                       // The clock of the host goes back, and the later one still counts.
        for i in 0..10u8 {
            make_door(&h, &mine, &[[7; 32], [i; 32]]).unwrap();
            assert_eq!(through(&h, &[other, mine]), Ok(Some((1, vec![[7; 32], [i; 32]]))));
        }
        assert_eq!(through(&h, &[other]), Ok(None));
        later(&h, crate::host::LEAVING);
        h.now().unwrap();
        assert_eq!(h.pieces.lock().unwrap().len(), 1);
        assert_eq!(through(&h, &[mine]), Ok(Some((0, vec![[7; 32], [9; 32]]))));
        // Sixteen in a month are too many, and none that counts is lost.
        let r = (0..20u8).map(|i| make_door(&h, &mine, &[[i; 32]])).collect::<Vec<_>>();
        assert_eq!(r.iter().filter(|r| r.is_ok()).count(), 15);
        assert_eq!(through(&h, &[mine]), Ok(Some((0, vec![[14; 32]]))));
        // A damaged one is passed over.
        h.pieces.lock().unwrap().values_mut().for_each(|b| b[50] ^= 1);
        assert_eq!(through(&h, &[mine]), Ok(None));
    }
}
