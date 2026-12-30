//! The keys that a contact gets on the day you meet, for each app that you may use with them later.
//!
//!   list    = count (1 to 8) || count times: wallet (num) || kind (1) || bytes
//!   kind 1  = m (1) || n (1 to 15) || n times: owner key (32) || owner_hash (32)
//!   mark    = TH("allodial-suite/v0/messages/keys", list)
//!
//! An owner_hash hides the hash-based owner key of a whole wallet, which is told only with a replacement. The blind in it is different for
//! each contact, so two of them can't find out that they know the same person.
//!
//! A list is taken once. The address book has its mark alone, and a new phone takes only the list that fits it.

use crate::seal::{hash, Key, Point};
use crate::tree::{Owner, Watch, CHAT};
use std::collections::HashSet;
use suite_core::crypto::th;
use suite_core::keys::{FILE, PAY};
use suite_core::wire::{Reader, Writer};

const ENTRIES_MOST: u8 = 8;
const SEEDS_MOST: usize = 15;
const ENTRY_MOST: usize = 2 + SEEDS_MOST * 64;
/// What our own names have at most. Longer ones wouldn't fit into the address book.
pub const CONTEXT_MOST: usize = 44;

/// What the name of somebody's keys begins with in a wallet.
fn front(wallet: u32) -> Option<&'static str> {
    match wallet {
        CHAT => Some("chat/"),
        PAY => Some("pay/"),
        FILE => Some("file/"),
        _ => None,
    }
}

/// The name of the same person in another wallet.
pub fn context_in(wallet: u32, context: &str) -> Option<String> {
    Some(format!("{}{}", front(wallet)?, context.strip_prefix("chat/")?))
}

pub fn is_context(c: &str) -> bool {
    c.starts_with("chat/") && c.len() <= CONTEXT_MOST && crate::tree::is_context(c)
}

/// Who can replace a key: `m` of these seeds, each with its two owner keys. The second one is hidden.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Owners {
    pub m: u8,
    pub seeds: Vec<(Point, Key)>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct List {
    bytes: Vec<u8>,
    /// Those that this version knows. The others count for the mark.
    known: Vec<(u32, Owners)>,
}

/// Hides the hash-based owner key of a wallet from a contact.
pub fn owner_hash(watch: &Watch, context: &str) -> Key {
    let blind = th("authority/v0/owner-hash-blind", &[&watch.chain, context.as_bytes()]);
    th("authority/v0/owner-hash", &[&blind, &watch.hash_owner])
}

impl List {
    /// What a contact gets of us. This version has one seed.
    pub fn of(watches: &[Watch], context: &str) -> Option<List> {
        let mut w = Writer::default();
        w.byte(watches.len().try_into().ok()?);
        for watch in watches {
            let context = context_in(watch.wallet, context)?;
            w.num(watch.wallet.into());
            w.byte(1);
            w.bytes(&[&[1, 1], &watch.owner(&context)?[..], &owner_hash(watch, &context)].concat());
        }
        List::read(&mut Reader(&w.0))
    }

    pub fn read(r: &mut Reader) -> Option<List> {
        let all = r.0;
        let count = r.byte().filter(|n| (1..=ENTRIES_MOST).contains(n))?;
        let (mut known, mut seen) = (vec![], HashSet::new());
        for i in 0..count {
            let wallet: u32 = r.num()?.try_into().ok().filter(|w| *w < 1 << 31)?;
            let (kind, b) = (r.byte()?, r.bytes().filter(|b| b.len() <= ENTRY_MOST)?);
            if !seen.insert(wallet) || (i == 0 && (wallet, kind) != (CHAT, 1)) {
                return None;
            }
            if kind == 1 {
                let owners = Owners::read(b)?;
                if front(wallet).is_some() {
                    known.push((wallet, owners));
                }
            }
        }
        Some(List { bytes: all[..all.len() - r.0.len()].to_vec(), known })
    }

    pub fn from(bytes: &[u8]) -> Option<List> {
        let mut r = Reader(bytes);
        List::read(&mut r).filter(|_| r.is_empty())
    }

    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn mark(&self) -> Key {
        hash("keys", &[&self.bytes])
    }

    pub fn owners(&self, wallet: u32) -> Option<&Owners> {
        self.known.iter().find(|(w, _)| *w == wallet).map(|(_, o)| o)
    }

    /// Who the contact is in Messages. That is the owner key of the one seed, or a hash of all of them, and whether it is that.
    pub fn who(&self) -> (Point, bool) {
        let o = self.owners(CHAT).expect("the first one");
        match &o.seeds[..] {
            [(key, _)] => (*key, false),
            _ => (hash("owners", &[&o.bytes()]), true),
        }
    }
}

impl Owners {
    fn read(b: &[u8]) -> Option<Owners> {
        let mut r = Reader(b);
        let (m, n) = (r.byte()?, r.byte()?);
        let seeds = (0..n).map(|_| Some((r.array()?, r.array()?))).collect::<Option<Vec<(Point, Key)>>>()?;
        let single = |of: fn(&(Point, Key)) -> &Key| seeds.iter().map(of).collect::<HashSet<_>>().len() == seeds.len();
        let fits = (1..=n).contains(&m) && seeds.len() <= SEEDS_MOST && single(|s| &s.0) && single(|s| &s.1);
        (fits && r.is_empty()).then_some(Owners { m, seeds })
    }

    fn bytes(&self) -> Vec<u8> {
        let mut b = vec![self.m, self.seeds.len() as u8];
        self.seeds.iter().for_each(|(key, hidden)| b.extend([*key, *hidden].concat()));
        b
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tree::{watches, Branch};

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// Another program worked these out from the same words.
    #[test]
    fn the_same_list_as_another_program_makes() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let l = List::of(&watches(&seed), "chat/ben/k7q2m4xa").unwrap();
        assert_eq!(l.bytes().len(), 216);
        assert_eq!(hex(&l.mark()), "58e0516eb08be7158f02d46eb79de8c05919edcc11eeebe18910254b85035709");
        assert_eq!(hex(&l.who().0), "ddffe48f4fc3249d7441d5cf598d5e29c13c4f810aabdc989b2d33ddb91be622");
        let pay = &l.owners(PAY).unwrap().seeds[0];
        assert_eq!(hex(&pay.0), "5f8488c4160e0ee37172d5f9bae660ffda2e01e1aec66e61efb50bdd75efe0b2");
        assert_eq!(hex(&pay.1), "e23038e31d7357bad0ddee54df073403cd61c5683fc670a9fa2a16a15cebd0e2");
        let next = Branch::everyday(&seed, PAY, 1);
        let both = hex(&[next.at("pay/ben/k7q2m4xa").point, next.half("pay/ben/k7q2m4xa")].concat());
        assert_eq!(both[..64], *"1cf621e0fe669df323493fe33308c4fbca6effdcd19516aeb8ede13f20db4c9f");
        assert_eq!(both[64..], *"9531c8854e66da8521e41de861498d3fc3d8e9568761af0fd4f8f5e7cb37cd0e");
    }

    #[test]
    fn a_list_that_is_wrong_is_refused() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let l = List::of(&watches(&seed), "chat/ben/k7q2m4xa").unwrap();
        let b = l.bytes();
        for n in 0..b.len() {
            assert_eq!(List::from(&b[..n]), None, "cut off at {n}");
        }
        assert_eq!(List::from(&[b, &[0]].concat()), None);
        // Each entry of ours has 4, 3 or 4 bytes for the wallet, then the kind, the length and 66 bytes.
        let entries = [&b[1..73], &b[73..144], &b[144..]].map(<[u8]>::to_vec);
        let list = |all: &[&[u8]]| List::from(&[&[all.len() as u8], &all.concat()[..]].concat());
        let [chat, pay, file] = [&entries[0][..], &entries[1], &entries[2]];
        assert_eq!(list(&[chat, pay, file]).as_ref(), Some(&l));
        assert!(list(&[chat]).is_some());
        assert!(list(&[pay, chat]).is_none() && list(&[pay]).is_none(), "Messages comes first");
        assert!(list(&[chat, pay, pay]).is_none() && list(&[chat, chat]).is_none(), "twice");
        assert!(list(&[]).is_none() && list(&[chat; 9]).is_none());
        // What this version doesn't know stays in the mark and does nothing else.
        let other = [&[5, 9, 3][..], b"abc"].concat();
        let with = list(&[chat, &other, file]).unwrap();
        assert!(with.owners(PAY).is_none() && with.owners(FILE).is_some() && with.mark() != l.mark());
        let entry = |m: u8, seeds: &[[u8; 64]]| {
            let body = [&[m, seeds.len() as u8], &seeds.concat()[..]].concat();
            let mut w = Writer::default();
            w.num(CHAT.into());
            w.byte(1);
            w.bytes(&body);
            list(&[&w.0])
        };
        let seeds: Vec<[u8; 64]> = (0..16).map(|i| [i; 64]).collect();
        assert!(entry(1, &seeds[..1]).is_some_and(|l| l.who() == ([0; 32], false)));
        assert!(entry(2, &seeds[..3]).is_some_and(|l| l.who().1) && entry(15, &seeds[..15]).is_some());
        assert!(entry(0, &seeds[..3]).is_none() && entry(4, &seeds[..3]).is_none() && entry(1, &seeds).is_none());
        assert!(entry(1, &[[1; 64], [1; 64]]).is_none() && entry(0, &[]).is_none());
        assert!(!is_context("pay/x") && !is_context(&format!("chat/{}", "x".repeat(40))) && is_context("chat/x"));
    }
}
