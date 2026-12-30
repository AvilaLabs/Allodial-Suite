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
//!
//! When somebody changes their key in another app, Messages carries a row that says so, signed with the owner key from the first day:
//!
//!   row 1   = 1 || generation (num) || new everyday key (32) || its hash-based half (32) || curve signature (64)
//!
//! The name that was signed isn't in it. Whoever reads it takes the name of the first day, so a row can't be about somebody else. Any other
//! first byte is for a later version. Nothing behind it is read then, and no key changes.

use crate::invite::Invitation;
use crate::seal::{hash, Key, Point};
use crate::tree::{renews, Owner, Renewal, Watch, CHAT, GENERATIONS};
use std::collections::{BTreeMap, HashSet};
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
    hidden(&blind(watch, context), &watch.hash_owner)
}

pub(crate) fn blind(watch: &Watch, context: &str) -> Key {
    th("authority/v0/owner-hash-blind", &[&watch.chain, context.as_bytes()])
}

pub(crate) fn hidden(blind: &Key, hash_owner: &Key) -> Key {
    th("authority/v0/owner-hash", &[blind, hash_owner])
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

// ---- a new key in another app -------------------------------------------------------------------------------

/// Somebody's new key in an app, with the signature of their owner key there.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Signed {
    pub generation: u32,
    pub key: Point,
    pub renewal: Renewal,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Row {
    One(Signed),
    /// It has the number of its kind, and this version can't check it.
    Later(u8),
}

impl Signed {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(1);
        w.num(self.generation.into());
        w.raw(&self.key);
        w.raw(&self.renewal);
        w.0
    }
}

impl Row {
    pub fn read(b: &[u8]) -> Option<Row> {
        let mut r = Reader(b);
        match r.byte()? {
            0 => None,
            1 => {
                let generation = r.num()?.try_into().ok().filter(|g| (1..=GENERATIONS).contains(g))?;
                let s = Signed { generation, key: r.array()?, renewal: r.array()? };
                r.is_empty().then_some(Row::One(s))
            }
            kind => Some(Row::Later(kind)),
        }
    }
}

/// What became of a key that came.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Taken {
    Yes,
    /// It is the one that is there.
    Same,
    /// An earlier one, or one that nobody signed over one that is signed. Nothing changes.
    No,
    /// The signature isn't by the owner key from the first day.
    Wrong,
    /// Only a later version can check it.
    NeedsUpdate,
}

/// How the key came that somebody has in an app.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Present {
    None,
    /// The word of their Messages, and which key that had then.
    Introduced(Point, u32),
    Signed(Point, u32),
}

/// What an app keeps for each person: who can sign for them, from the first day, and the key that they have now.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Held {
    owners: Owners,
    context: String,
    pub present: Present,
}

impl Held {
    /// `context` is what they call their keys for us in Messages.
    pub fn new(wallet: u32, list: &List, context: &str) -> Option<Held> {
        let (owners, context) = (list.owners(wallet)?.clone(), context_in(wallet, context)?);
        Some(Held { owners, context, present: Present::None })
    }

    pub fn key(&self) -> Option<Point> {
        match self.present {
            Present::None => None,
            Present::Introduced(key, _) | Present::Signed(key, _) => Some(key),
        }
    }

    /// Whether the owner has signed for it. With more than one seed only a later version can say.
    fn holds(&self, s: &Signed) -> Option<bool> {
        let [(owner, _)] = &self.owners.seeds[..] else { return None };
        Some(renews(owner, &self.context, s.generation, &s.key, &s.renewal))
    }

    /// A signed key counts if it is a later one than the last that was signed. So whoever has an old phone can show the old signature again and
    /// nothing comes of it.
    pub fn row(&mut self, row: &Row) -> Taken {
        let Row::One(s) = row else { return Taken::NeedsUpdate };
        let last = if let Present::Signed(_, g) = self.present { g } else { 0 };
        if s.generation <= last {
            return if self.present == Present::Signed(s.key, s.generation) { Taken::Same } else { Taken::No };
        }
        match self.holds(s) {
            None => Taken::NeedsUpdate,
            Some(false) => Taken::Wrong,
            Some(true) => {
                self.present = Present::Signed(s.key, s.generation);
                Taken::Yes
            }
        }
    }

    /// A key that only their Messages speaks for. `messages` is the generation of their last signed key there, or 0. A thief who has their phone can
    /// send one as well, so it never takes the place of a signed one, and of another one like it only after they replaced their phone.
    pub fn introduced(&mut self, key: &Point, messages: u32) -> Taken {
        match self.present {
            _ if self.key() == Some(*key) => return Taken::Same,
            Present::Signed(..) => return Taken::No,
            Present::Introduced(_, before) if messages <= before => return Taken::No,
            _ => {}
        }
        self.present = Present::Introduced(*key, messages);
        Taken::Yes
    }
}

// ---- what Messages keeps for the other apps -----------------------------------------------------------------

const DAY: u64 = 86_400;
/// How long a question stays, and how long nobody can ask again.
pub const ASK_DAYS: u64 = 14;
/// A check of a signature takes time, so a contact can't ask for more in an hour.
const CHECKS_MOST: u8 = 60;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Fits {
    Yes,
    /// The invitation or the signature isn't by whom they were on the first day, or it is over a signed key.
    No,
    NeedsUpdate,
}

/// "They want to use that app with you." It is shown under our own name for them, whatever they say there.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Card {
    /// 0 stands for all the apps that this version doesn't know, and then there is nothing else in it.
    pub wallet: u32,
    pub at: u64,
    pub fits: Fits,
    pub invitation: Vec<u8>,
    pub way: Vec<u8>,
}

/// All of this has one place for each app, so a contact can send as much as they like and fill nothing.
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Kin {
    cards: BTreeMap<u32, Card>,
    /// Their last signed key in each app.
    pub(crate) rows: BTreeMap<u32, Signed>,
    /// Ours, for them. A new phone of theirs gets it again.
    ours: BTreeMap<u32, Signed>,
    /// When we asked.
    asked: BTreeMap<u32, u64>,
    /// The apps in which they have a key that only a later version can check.
    pub(crate) newer: HashSet<u32>,
    checks: (u64, u8),
}

/// Who somebody was on the first day, as far as it is here. A new phone has to wait for the list.
pub struct Known<'a> {
    pub list: &'a [u8],
    pub context: &'a str,
}

fn is_other(wallet: u32) -> bool {
    wallet != CHAT && front(wallet).is_some()
}

impl Kin {
    pub fn is_empty(&self) -> bool {
        *self == Kin { checks: self.checks, ..Kin::default() }
    }

    pub fn cards(&self) -> impl Iterator<Item = &Card> {
        self.cards.values()
    }

    /// Takes a row of theirs if it fits the first day and is later than the last one. Gives whether anything changed here.
    pub(crate) fn row(&mut self, wallet: u32, row: &[u8], who: &Known, now: u64) -> Option<Taken> {
        if !is_other(wallet) {
            return None;
        }
        let row = Row::read(row)?;
        if self.checks.0 != now / 3600 {
            self.checks = (now / 3600, 0);
        }
        self.checks.1 = self.checks.1.checked_add(1).filter(|n| *n <= CHECKS_MOST)?;
        let mut held = Held::new(wallet, &List::from(who.list)?, who.context)?;
        if let Some(s) = self.rows.get(&wallet) {
            held.present = Present::Signed(s.key, s.generation);
        }
        let taken = held.row(&row);
        match (taken, row) {
            (Taken::Yes, Row::One(s)) => {
                self.rows.insert(wallet, s);
                self.newer.remove(&wallet);
                // The question that is there may be by whoever has the old key.
                let by = |c: &Card| Invitation::of(wallet, &c.invitation).is_some_and(|i| i.known == s.key);
                if let Some(c) = self.cards.get_mut(&wallet).filter(|c| !by(c)) {
                    c.fits = Fits::No;
                }
            }
            (Taken::NeedsUpdate, _) => _ = self.newer.insert(wallet),
            _ => {}
        }
        Some(taken)
    }

    /// Somebody wants to use another app with us. A new question takes the place of the one before.
    pub(crate) fn asks(&mut self, wallet: u32, sent: [&[u8]; 3], who: &Known, now: u64) {
        let [invitation, way, row] = sent;
        if !is_other(wallet) {
            let (fits, none) = (Fits::NeedsUpdate, vec![]);
            // Messages itself has nothing to ask here.
            if wallet != CHAT {
                self.cards.insert(0, Card { wallet: 0, at: now, fits, invitation: none.clone(), way: none });
            }
            return;
        }
        // A new phone of ours has no list yet, and then the row can't be checked. The app that is meant looks at the key again itself.
        let taken = if row.is_empty() || who.list.is_empty() { None } else { Some(self.row(wallet, row, who, now)) };
        let Some(i) = Invitation::of(wallet, invitation) else { return };
        let fits = match (taken, self.rows.get(&wallet)) {
            (Some(Some(Taken::NeedsUpdate)), _) => Fits::NeedsUpdate,
            // A row that says nothing or something wrong, and an invitation by another key than the one that is signed.
            (Some(None | Some(Taken::Wrong | Taken::No)), _) => Fits::No,
            (_, Some(s)) if s.key != i.known => Fits::No,
            _ => Fits::Yes,
        };
        let card = Card { wallet, at: now, fits, invitation: invitation.to_vec(), way: way.to_vec() };
        self.cards.insert(wallet, card);
    }

    /// The question is answered, or somebody doesn't want it. Either way nothing is sent from here, so nobody can tell a no from
    /// a phone that lies in a drawer.
    pub(crate) fn over(&mut self, wallet: u32) -> Option<Card> {
        self.cards.remove(&wallet)
    }

    /// Whether we can ask now. If we can, it is noted.
    pub(crate) fn may_ask(&mut self, wallet: u32, now: u64) -> bool {
        let free = self.asked.get(&wallet).is_none_or(|at| *at + ASK_DAYS * DAY <= now);
        if free {
            self.asked.insert(wallet, now);
        }
        free
    }

    pub fn asked(&self, wallet: u32, now: u64) -> bool {
        self.asked.get(&wallet).is_some_and(|at| *at + ASK_DAYS * DAY > now)
    }

    /// Notes a new key of ours in an app. Gives whether it is a later one.
    pub(crate) fn own(&mut self, wallet: u32, s: Signed) -> bool {
        let later = self.ours.get(&wallet).is_none_or(|o| o.generation < s.generation);
        if later {
            self.ours.insert(wallet, s);
        }
        later
    }

    /// What a new phone of theirs has to hear again.
    pub(crate) fn ours(&self) -> Vec<(u32, Vec<u8>)> {
        self.ours.iter().map(|(w, s)| (*w, s.write())).collect()
    }

    pub(crate) fn tick(&mut self, now: u64) -> bool {
        let before = self.cards.len() + self.asked.len();
        self.cards.retain(|_, c| c.at + ASK_DAYS * DAY > now);
        self.asked.retain(|_, at| *at + ASK_DAYS * DAY > now);
        self.cards.len() + self.asked.len() != before
    }

    pub(crate) fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.num(self.cards.len() as u64);
        for c in self.cards.values() {
            w.num(c.wallet.into());
            w.num(c.at);
            w.byte(c.fits as u8);
            w.bytes(&c.invitation);
            w.bytes(&c.way);
        }
        for rows in [&self.rows, &self.ours] {
            w.num(rows.len() as u64);
            for (wallet, s) in rows {
                w.num((*wallet).into());
                w.bytes(&s.write());
            }
        }
        w.num(self.asked.len() as u64);
        for (wallet, at) in &self.asked {
            w.num((*wallet).into());
            w.num(*at);
        }
        let newer: std::collections::BTreeSet<_> = self.newer.iter().collect();
        w.num(newer.len() as u64);
        newer.into_iter().for_each(|n| w.num((*n).into()));
        w.0
    }

    pub(crate) fn read(b: &[u8]) -> Option<Kin> {
        let (mut r, mut k) = (Reader(b), Kin::default());
        let wallet = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        for _ in 0..r.num()? {
            let (wallet, at) = (wallet(&mut r)?, r.num()?);
            let fits = [Fits::Yes, Fits::No, Fits::NeedsUpdate].get(usize::from(r.byte()?)).copied()?;
            let card = Card { wallet, at, fits, invitation: r.bytes()?.to_vec(), way: r.bytes()?.to_vec() };
            k.cards.insert(wallet, card);
        }
        for rows in [&mut k.rows, &mut k.ours] {
            for _ in 0..r.num()? {
                let (wallet, Row::One(s)) = (wallet(&mut r)?, Row::read(r.bytes()?)?) else { return None };
                rows.insert(wallet, s);
            }
        }
        for _ in 0..r.num()? {
            k.asked.insert(wallet(&mut r)?, r.num()?);
        }
        for _ in 0..r.num()? {
            k.newer.insert(wallet(&mut r)?);
        }
        r.is_empty().then_some(k)
    }
}

// ---- from app to app on one phone ---------------------------------------------------------------------------

/// How somebody made sure of who it is.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Checked {
    No = 0,
    Scanned = 1,
    Words = 2,
}

/// A contact, as the other apps on this phone hear of them.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Person {
    pub number: [u8; 16],
    pub name: String,
    pub their_name: String,
    pub context: String,
    pub their_context: String,
    pub checked: Checked,
    /// The generation of their last signed key in Messages, or 0.
    pub generation: u32,
    /// Their owner keys. It is empty as long as a new phone waits for them, and then they aren't checked yet.
    pub list: Vec<u8>,
    pub rows: Vec<(u32, Signed)>,
}

impl Person {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(1);
        w.raw(&self.number);
        [&self.name, &self.their_name, &self.context, &self.their_context].iter().for_each(|s| w.bytes(s.as_bytes()));
        w.byte(self.checked as u8);
        w.byte(0); // whether they are blocked, which this version doesn't have
        w.num(self.generation.into());
        w.bytes(&self.list);
        w.byte(self.rows.len() as u8);
        for (wallet, s) in &self.rows {
            w.num((*wallet).into());
            w.bytes(&s.write());
        }
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Person> {
        let mut r = Reader(b.strip_prefix(&[1])?);
        let number = r.array()?;
        let mut text = || String::from_utf8(r.bytes()?.to_vec()).ok();
        let (name, their_name, context, their_context) = (text()?, text()?, text()?, text()?);
        let checked = [Checked::No, Checked::Scanned, Checked::Words].get(usize::from(r.byte()?)).copied()?;
        r.byte()?;
        let (generation, list) = (r.num()?.try_into().ok()?, r.bytes()?.to_vec());
        let row = |r: &mut Reader| match (r.num()?.try_into().ok()?, Row::read(r.bytes()?)?) {
            (wallet, Row::One(s)) => Some((wallet, s)),
            _ => None,
        };
        let rows = (0..r.byte()?).map(|_| row(&mut r)).collect::<Option<_>>()?;
        let p = Person { number, name, their_name, context, their_context, checked, generation, list, rows };
        r.is_empty().then_some(p)
    }

    /// What another app begins with for this person, with the key they have there if they have changed it.
    pub fn held(&self, wallet: u32) -> Option<Held> {
        let mut h = Held::new(wallet, &List::from(&self.list)?, &self.their_context)?;
        if let Some((_, s)) = self.rows.iter().find(|(w, _)| *w == wallet) {
            h.row(&Row::One(*s));
        }
        Some(h)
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
