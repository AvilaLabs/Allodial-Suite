//! Payments and requests between people who write to each other. It decides what a payment is for and what may be done with it, and knows nothing
//! about how the money moves. That is behind `Rail`.
//!
//! The program around it writes `changes` down before anything goes out, and `out` and `sends` give nothing before that has happened. What is
//! given to the messenger can be given twice, and taking it twice changes nothing.

use crate::chain::Chain;
use crate::keys::Random;
use crate::note::{note, Note};
use crate::rail::{Bad, Cost, Id, Notes, Rail, State, Want, Who, Why};
use crate::tx::Hash;
use crate::wallet::Wallet;
use std::collections::{BTreeMap, BTreeSet};
use suite_core::crypto::sha256;
use suite_core::wire::{Reader, Writer};

pub const NOTE_MOST: usize = 200;
/// How many requests of one contact may be open, and how many are kept at all.
const OPEN_MOST: usize = 20;
const KEPT_MOST: usize = 2_000;
/// The largest record that goes into a conversation.
pub const RECORD_MOST: usize = 40 * 1024;
/// After so many blocks the wallet goes on without those who didn't say what they know.
const PATIENCE: u32 = 144;
/// How long it waits for an answer before it asks once more.
const AGAIN: u32 = 36;
/// How many payments somebody is told about whose notes are old.
const TOLD_MOST: usize = 200;
/// We suggest this as the most that should be in the wallet.
pub const LIMIT: u64 = 200_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Over {
    /// By the one who asked.
    Withdrawn,
    /// By the one who should pay.
    Declined,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Request {
    pub who: Who,
    /// We asked for it.
    pub mine: bool,
    pub amount: u64,
    pub note: String,
    pub at: u64,
    pub over: Option<Over>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Payment {
    pub who: Option<Who>,
    /// We pay.
    pub mine: bool,
    pub request: Option<Id>,
    pub amount: u64,
    pub note: String,
    pub at: u64,
    /// It waits until they can take it. Nothing is signed.
    pub wish: bool,
    pub cancelled: bool,
    /// What was wrong with it, as the one who got it says.
    pub refused: Option<Bad>,
    /// There is another payment for the same request.
    pub double: bool,
    /// It was found in the chain, and nobody has said anything about it.
    pub found: bool,
    /// What the other side has last got of it.
    sent: Option<[u8; 32]>,
    back_told: bool,
}

/// How things are with a payment.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    /// They haven't switched payments on.
    Waiting,
    /// They can take it now, and we have to confirm it.
    Ready,
    Cancelled,
    /// It wasn't right, so there is nothing.
    Refused(Bad),
    Is(State),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Asked {
    Open,
    Declined,
    Withdrawn,
    /// There is a payment for it, which may still be on its way.
    Paid(Id),
}

#[derive(Clone, PartialEq, Eq, Debug, Default)]
struct Contact {
    /// We want to know from them what they know, and they haven't answered. With the time when we asked last, if we have.
    asked: Option<([u8; 16], Option<u32>)>,
    /// How often they have asked us, and when.
    told: (u32, u32),
    /// What we give to pay to takes the place of what an earlier phone gave.
    instead: bool,
}

/// This phone may have forgotten something that it paid.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Unsure {
    since: u32,
}

pub struct Purse<R: Rail> {
    pub rail: R,
    contacts: BTreeMap<Who, Contact>,
    requests: BTreeMap<Id, Request>,
    payments: BTreeMap<Id, Payment>,
    outbox: BTreeMap<u64, (Who, Vec<u8>)>,
    seq: u64,
    pub limit: u64,
    unsure: Option<Unsure>,
    /// What is in the notes, as hashes.
    written: BTreeMap<String, [u8; 32]>,
}

note!(Request { who, mine, amount, note, at, over });
note!(Payment { who, mine, request, amount, note, at, wish, cancelled, refused, double, found, sent, back_told });
note!(Contact { asked, told, instead });
note!(Unsure { since });

impl Note for Over {
    fn put(&self, w: &mut Writer) {
        w.byte(if *self == Over::Withdrawn { 1 } else { 2 });
    }
    fn get(r: &mut Reader) -> Option<Over> {
        [Over::Withdrawn, Over::Declined].get(usize::from(r.byte()?).checked_sub(1)?).copied()
    }
}

impl Note for Bad {
    fn put(&self, w: &mut Writer) {
        w.byte(*self as u8);
    }
    fn get(r: &mut Reader) -> Option<Bad> {
        Bad::from(r.byte()?)
    }
}

/// What goes through the conversation.
#[derive(Clone, PartialEq, Eq, Debug)]
enum Said {
    Addresses {
        instead: bool,
        body: Vec<u8>,
    },
    Request {
        id: Id,
        amount: u64,
        note: String,
    },
    /// A request, or a payment that nobody could take yet.
    Withdraw(Id),
    Decline(Id),
    Wish {
        id: Id,
        amount: u64,
        note: String,
    },
    Payment {
        id: Id,
        request: Option<Id>,
        amount: u64,
        note: String,
        body: Vec<u8>,
    },
    More {
        id: Id,
        body: Vec<u8>,
    },
    Refusal {
        id: Id,
        why: Bad,
    },
    Back(Id),
    WhatDoYouKnow([u8; 16]),
    IKnow {
        id: Id,
        request: Option<Id>,
        amount: u64,
        note: String,
        body: Vec<u8>,
    },
    ThatsAll([u8; 16]),
}

/// Takes out what could make a text look like something else.
fn clean(s: &str) -> String {
    let odd = |c: char| {
        c.is_control()
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{061c}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
    };
    s.chars().filter(|c| !odd(*c)).take(NOTE_MOST).collect::<String>().trim().to_string()
}

impl Said {
    fn write(&self, kind: u8) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Said::Addresses { instead, body } => {
                w.raw(&[1, kind]);
                (*instead, body.clone()).put(&mut w);
            }
            Said::Request { id, amount, note } => {
                w.byte(2);
                (*id, *amount, note.clone()).put(&mut w);
            }
            Said::Withdraw(id) => (3u8, *id).put(&mut w),
            Said::Decline(id) => (4u8, *id).put(&mut w),
            Said::Wish { id, amount, note } => {
                w.byte(5);
                (*id, *amount, note.clone()).put(&mut w);
            }
            Said::Payment { id, request, amount, note, body } | Said::IKnow { id, request, amount, note, body } => {
                w.raw(&[if matches!(self, Said::Payment { .. }) { 6 } else { 11 }, kind]);
                (*id, *request, *amount).put(&mut w);
                (note.clone(), body.clone()).put(&mut w);
            }
            Said::More { id, body } => {
                w.raw(&[7, kind]);
                (*id, body.clone()).put(&mut w);
            }
            Said::Refusal { id, why } => (8u8, *id, *why).put(&mut w),
            Said::Back(id) => (9u8, *id).put(&mut w),
            Said::WhatDoYouKnow(n) => (10u8, *n).put(&mut w),
            Said::ThatsAll(n) => (12u8, *n).put(&mut w),
        }
        w.0
    }

    fn read(b: &[u8], kind: u8) -> Option<Said> {
        if b.len() > RECORD_MOST {
            return None;
        }
        let mut r = Reader(b);
        let what = r.byte()?;
        if matches!(what, 1 | 6 | 7 | 11) && r.byte()? != kind {
            return None;
        }
        let amount = |a: u64| (1..=crate::net::ALL_COINS).contains(&a).then_some(a);
        let said = match what {
            1 => {
                let (instead, body) = Note::get(&mut r)?;
                Said::Addresses { instead, body }
            }
            2 | 5 => {
                let (id, a, note): (Id, u64, String) = Note::get(&mut r)?;
                let (amount, note) = (amount(a)?, clean(&note));
                if what == 2 {
                    Said::Request { id, amount, note }
                } else {
                    Said::Wish { id, amount, note }
                }
            }
            3 => Said::Withdraw(r.array()?),
            4 => Said::Decline(r.array()?),
            6 | 11 => {
                let (id, request, a): (Id, Option<Id>, u64) = Note::get(&mut r)?;
                let (note, body): (String, Vec<u8>) = Note::get(&mut r)?;
                let (amount, note) = (amount(a)?, clean(&note));
                if what == 6 {
                    Said::Payment { id, request, amount, note, body }
                } else {
                    Said::IKnow { id, request, amount, note, body }
                }
            }
            7 => {
                let (id, body) = Note::get(&mut r)?;
                Said::More { id, body }
            }
            8 => {
                let (id, why) = Note::get(&mut r)?;
                Said::Refusal { id, why }
            }
            9 => Said::Back(r.array()?),
            10 => Said::WhatDoYouKnow(r.array()?),
            12 => Said::ThatsAll(r.array()?),
            _ => return None,
        };
        r.is_empty().then_some(said)
    }
}

fn fresh(random: Random) -> Id {
    let mut id = [0; 16];
    random(&mut id);
    id
}

impl<R: Rail> Purse<R> {
    pub fn new(rail: R, limit: u64) -> Purse<R> {
        Purse {
            rail,
            contacts: BTreeMap::new(),
            requests: BTreeMap::new(),
            payments: BTreeMap::new(),
            outbox: BTreeMap::new(),
            seq: 0,
            limit,
            unsure: None,
            written: BTreeMap::new(),
        }
    }

    fn say(&mut self, who: Who, said: Said) {
        self.seq += 1;
        self.outbox.insert(self.seq, (who, said.write(R::KIND)));
    }

    // ---- who there is ----

    /// Payments are switched on with this contact. With `instead` they knew an earlier phone of ours, or an earlier copy of the notes.
    pub fn contact(&mut self, who: Who, instead: bool, random: Random) {
        if self.contacts.contains_key(&who) {
            return;
        }
        self.contacts.insert(who, Contact { instead, ..Contact::default() });
        if instead {
            self.unsure.get_or_insert(Unsure { since: self.rail.time() });
            self.ask_what(who, random);
        }
    }

    pub fn forget(&mut self, who: Who) {
        self.contacts.remove(&who);
        self.outbox.retain(|_, o| o.0 != who);
        self.requests.retain(|_, q| q.who != who);
        self.rail.forget(who);
    }

    fn ask_what(&mut self, who: Who, random: Random) {
        let n = fresh(random);
        self.contacts.entry(who).or_default().asked = Some((n, None));
        self.ask_again(who);
    }

    /// Their phone may have been lost before it answered, or its notes may be from before that.
    fn ask_again(&mut self, who: Who) {
        if self.rail.searching() {
            // We couldn't tell yet that what they answer is ours. `tend` asks when we can.
            return;
        }
        let now = self.rail.time();
        if let Some(a) = self.contacts.get_mut(&who).and_then(|c| c.asked.as_mut()) {
            a.1 = Some(now);
            let n = a.0;
            self.say(who, Said::WhatDoYouKnow(n));
        }
    }

    /// The messenger has noticed that an old copy of the notes was put back, or that somebody else uses the same key. From now on nothing is
    /// paid until the chain and the contacts have said what was paid since.
    pub fn old_notes(&mut self, random: Random) {
        self.unsure = Some(Unsure { since: self.rail.time() });
        self.rail.old_notes();
        for who in self.contacts.keys().copied().collect::<Vec<_>>() {
            self.ask_what(who, random);
        }
    }

    /// Whether something may be paid now.
    pub fn sure(&self) -> bool {
        self.unsure.is_none()
    }

    /// The contacts who haven't said yet what they know.
    pub fn silent(&self) -> BTreeSet<Who> {
        self.contacts.iter().filter(|(_, c)| c.asked.is_some()).map(|(w, _)| *w).collect()
    }

    // ---- what there is to see ----

    pub fn payments(&self) -> impl Iterator<Item = (&Id, &Payment)> {
        self.payments.iter()
    }

    pub fn payment(&self, id: &Id) -> Option<&Payment> {
        self.payments.get(id)
    }

    pub fn requests(&self) -> impl Iterator<Item = (&Id, &Request)> {
        self.requests.iter()
    }

    pub fn request(&self, id: &Id) -> Option<&Request> {
        self.requests.get(id)
    }

    pub fn status(&self, id: &Id) -> Option<Status> {
        let p = self.payments.get(id)?;
        Some(match self.rail.state(id) {
            Some(s) => Status::Is(s),
            None if p.cancelled => Status::Cancelled,
            None if p.wish && p.mine && p.who.is_some_and(|w| self.rail.ready(w)) => Status::Ready,
            None if p.wish => Status::Waiting,
            None => Status::Refused(p.refused.unwrap_or(Bad::Form)),
        })
    }

    /// The payments for a request that count, or could still.
    fn paid(&self, id: &Id) -> impl Iterator<Item = &Id> {
        let id = *id;
        let counts = move |i: &Id| self.rail.state(i).is_some_and(State::counts);
        self.payments.iter().filter(move |(i, p)| p.request == Some(id) && counts(i)).map(|(i, _)| i)
    }

    pub fn asked(&self, id: &Id) -> Option<Asked> {
        let q = self.requests.get(id)?;
        Some(match (self.paid(id).next(), q.over) {
            (Some(p), _) => Asked::Paid(*p),
            (None, Some(Over::Withdrawn)) => Asked::Withdrawn,
            (None, Some(Over::Declined)) => Asked::Declined,
            (None, None) => Asked::Open,
        })
    }

    /// How much more there is than the person wanted to carry.
    pub fn above_limit(&self) -> Option<u64> {
        self.rail.balance().have.checked_sub(self.limit).filter(|a| *a > 0)
    }

    /// Large enough to be shown once more on a page of its own.
    pub fn is_large(&self, amount: u64) -> bool {
        amount > self.limit / 4
    }

    // ---- asking ----

    pub fn ask(&mut self, who: Who, amount: u64, note: &str, at: u64, random: Random) -> Result<Id, Why> {
        if !self.contacts.contains_key(&who) {
            return Err(Why::Unknown);
        }
        if !(1..=crate::net::ALL_COINS).contains(&amount) {
            return Err(Why::TooSmall);
        }
        let (id, note) = (fresh(random), clean(note));
        self.requests.insert(id, Request { who, mine: true, amount, note: note.clone(), at, over: None });
        self.say(who, Said::Request { id, amount, note });
        Ok(id)
    }

    /// Takes back a request of ours that isn't paid, or a payment that waits until they can take it.
    pub fn withdraw(&mut self, id: &Id) -> Result<(), Why> {
        if let Some(p) = self.payments.get_mut(id).filter(|p| p.mine && p.wish && !p.cancelled) {
            p.cancelled = true;
            let who = p.who.ok_or(Why::Unknown)?;
            self.say(who, Said::Withdraw(*id));
            return Ok(());
        }
        if self.asked(id).ok_or(Why::Unknown)? != Asked::Open || !self.requests[id].mine {
            return Err(Why::Over);
        }
        let q = self.requests.get_mut(id).expect("just seen");
        q.over = Some(Over::Withdrawn);
        let who = q.who;
        self.say(who, Said::Withdraw(*id));
        Ok(())
    }

    pub fn decline(&mut self, id: &Id) -> Result<(), Why> {
        if self.asked(id).ok_or(Why::Unknown)? != Asked::Open || self.requests[id].mine {
            return Err(Why::Over);
        }
        let q = self.requests.get_mut(id).expect("just seen");
        q.over = Some(Over::Declined);
        let who = q.who;
        self.say(who, Said::Decline(*id));
        Ok(())
    }

    /// For somebody who can't take payments yet. Nothing is signed.
    pub fn wish(&mut self, who: Who, amount: u64, note: &str, at: u64, random: Random) -> Result<Id, Why> {
        if !self.contacts.contains_key(&who) {
            return Err(Why::Unknown);
        }
        if amount < crate::choose::DUST {
            return Err(Why::TooSmall);
        }
        let (id, note) = (fresh(random), clean(note));
        self.payments.insert(id, Payment { wish: true, ..Payment::new(Some(who), true, amount, note.clone(), at) });
        self.say(who, Said::Wish { id, amount, note });
        Ok(id)
    }

    // ---- paying ----

    /// Whether this request can be paid now, and what for.
    fn payable(&self, id: &Id) -> Result<&Request, Why> {
        let q = self.requests.get(id).filter(|q| !q.mine).ok_or(Why::Unknown)?;
        if self.asked(id) != Some(Asked::Open) {
            return Err(Why::Over);
        }
        // They could know of a payment for it that this phone has forgotten.
        if self.contacts.get(&q.who).is_none_or(|c| c.asked.is_some()) {
            return Err(Why::Unsure);
        }
        Ok(q)
    }

    /// What it would cost. This is shown to the person, and then goes into `act`.
    pub fn quote(&self, want: &Want, rate: Option<u64>) -> Result<R::Quote, Why> {
        if !self.sure() {
            return Err(Why::Unsure);
        }
        if let Want::Pay { who, .. } = want {
            if !self.contacts.contains_key(who) {
                return Err(Why::Unknown);
            }
        }
        self.rail.quote(want, rate)
    }

    pub fn quote_request(&self, id: &Id, rate: Option<u64>) -> Result<R::Quote, Why> {
        let q = self.payable(id)?;
        self.quote(&Want::Pay { who: q.who, amount: q.amount }, rate)
    }

    /// Does what was shown, after the person has confirmed it. `pays` is a request of theirs or a payment that waited, if it is for one.
    #[allow(clippy::too_many_arguments)]
    pub fn act(
        &mut self,
        want: &Want,
        q: &R::Quote,
        pays: Option<Id>,
        note: &str,
        sure: bool,
        at: u64,
        random: Random,
    ) -> Result<Id, Why> {
        if !self.sure() {
            return Err(Why::Unsure);
        }
        let mut id = fresh(random);
        let mut p = Payment::new(None, true, q.amount(), clean(note), at);
        if let Want::Pay { who, amount } = want {
            p.who = Some(*who);
            if let Some(w) = pays.and_then(|w| self.payments.get(&w).map(|p| (w, p))) {
                if !w.1.mine || !w.1.wish || w.1.cancelled || (w.1.who, w.1.amount) != (Some(*who), *amount) {
                    return Err(Why::Over);
                }
                id = w.0;
                p.note = w.1.note.clone();
            } else if let Some(r) = pays {
                let asked = self.payable(&r)?;
                if (asked.who, asked.amount) != (*who, *amount) {
                    return Err(Why::Changed);
                }
                p.request = Some(r);
                p.note = if p.note.is_empty() { asked.note.clone() } else { p.note };
            }
        }
        self.rail.make(id, q, sure, random)?;
        match want {
            // They belong to a payment that is there already, and what they cost is in the balance.
            Want::Raise(r) => {
                let amount = self.rail.amount(r);
                self.payments.get_mut(r).into_iter().for_each(|p| p.amount = amount.unwrap_or(p.amount));
            }
            Want::TakeBack(_) => {}
            _ => _ = self.payments.insert(id, p),
        }
        self.tend(random);
        Ok(match want {
            Want::Raise(p) | Want::TakeBack(p) => *p,
            _ => id,
        })
    }

    // ---- the conversation ----

    /// What came from a contact. An error says what was wrong with it, and is only for the record.
    pub fn heard(&mut self, who: Who, b: &[u8], at: u64, random: Random) -> Result<(), Why> {
        if !self.contacts.contains_key(&who) {
            return Err(Why::Unknown);
        }
        let said = Said::read(b, R::KIND).ok_or(Why::Bad(Bad::Form))?;
        let done = self.take(who, said, at);
        self.tend(random);
        done
    }

    fn take(&mut self, who: Who, said: Said, at: u64) -> Result<(), Why> {
        match said {
            Said::Addresses { instead, body } => {
                self.rail.given(who, &body, instead)?;
                if instead {
                    self.ask_again(who);
                }
                Ok(())
            }
            Said::Request { id, amount, note } => {
                if self.requests.contains_key(&id) {
                    return Ok(());
                }
                let theirs = |i: &&Id| self.requests[*i].who == who && !self.requests[*i].mine;
                let all: Vec<&Id> = self.requests.keys().filter(theirs).collect();
                let open = all.iter().filter(|i| self.asked(i) == Some(Asked::Open)).count();
                if open >= OPEN_MOST || all.len() >= KEPT_MOST {
                    return Err(Why::Bad(Bad::TooMany));
                }
                self.requests.insert(id, Request { who, mine: false, amount, note, at, over: None });
                Ok(())
            }
            Said::Withdraw(id) => {
                if let Some(p) = self.payments.get_mut(&id).filter(|p| p.who == Some(who) && !p.mine && p.wish) {
                    p.cancelled = true;
                    return Ok(());
                }
                let q = self.requests.get_mut(&id).filter(|q| q.who == who && !q.mine).ok_or(Why::Unknown)?;
                q.over.get_or_insert(Over::Withdrawn);
                Ok(())
            }
            Said::Decline(id) => {
                let q = self.requests.get_mut(&id).filter(|q| q.who == who && q.mine).ok_or(Why::Unknown)?;
                q.over.get_or_insert(Over::Declined);
                Ok(())
            }
            Said::Wish { id, amount, note } => {
                self.room(who)?;
                let p = Payment { wish: true, ..Payment::new(Some(who), false, amount, note, at) };
                self.payments.entry(id).or_insert(p);
                Ok(())
            }
            Said::Payment { id, request, amount, note, body } => {
                match self.payments.get(&id) {
                    Some(p) if p.who != Some(who) || p.mine => return Err(Why::Bad(Bad::Form)),
                    Some(_) => {}
                    None => self.room(who)?,
                }
                let was = self.rail.state(&id).is_some();
                if let Err(e) = self.rail.take(who, id, amount, &body) {
                    let Why::Bad(why) = e else { return Err(e) };
                    if !was {
                        let p = Payment { refused: Some(why), ..Payment::new(Some(who), false, amount, note, at) };
                        self.payments.insert(id, p);
                    }
                    self.say(who, Said::Refusal { id, why });
                    return Err(e);
                }
                if !was {
                    // Only a request that we made to them can be paid by them, and only with all of it.
                    let pays = |q: &Request| q.mine && q.who == who && q.amount <= amount;
                    let request = request.filter(|r| self.requests.get(r).is_some_and(pays));
                    let double = request.is_some_and(|r| self.paid(&r).any(|i| *i != id));
                    let new = Payment { request, double, ..Payment::new(Some(who), false, amount, note, at) };
                    self.payments.insert(id, new);
                    // The same money may have been found in the chain before.
                    let gone = |(i, p): (&Id, &Payment)| (p.found && self.rail.state(i).is_none()).then_some(*i);
                    let gone: Vec<Id> = self.payments.iter().filter_map(gone).collect();
                    gone.iter().for_each(|i| _ = self.payments.remove(i));
                }
                Ok(())
            }
            Said::More { id, body } => self.rail.hear(who, &id, &body),
            Said::Refusal { id, why } => {
                let p = self.payments.get_mut(&id).filter(|p| p.who == Some(who) && p.mine).ok_or(Why::Unknown)?;
                p.refused = Some(why);
                Ok(())
            }
            Said::Back(id) => {
                self.rail.taken_back(who, &id);
                Ok(())
            }
            Said::WhatDoYouKnow(n) => {
                let now = self.rail.time();
                let c = self.contacts.get_mut(&who).expect("checked before");
                c.told = if c.told.0 == now { (now, c.told.1 + 1) } else { (now, 1) };
                if c.told.1 > 3 {
                    return Err(Why::Bad(Bad::TooMany));
                }
                self.tell_all(who);
                self.say(who, Said::ThatsAll(n));
                // Whoever asks has forgotten something, and maybe our question too.
                self.ask_again(who);
                Ok(())
            }
            Said::IKnow { id, request, amount, note, body } => {
                if self.payments.contains_key(&id) && self.rail.state(&id).is_some() {
                    return Ok(());
                }
                self.rail.recall(who, id, amount, &body)?;
                let request = request.filter(|r| self.requests.get(r).is_none_or(|q| !q.mine && q.who == who));
                let sent = Some(sha256(&body));
                self.payments.insert(id, Payment { request, sent, ..Payment::new(Some(who), true, amount, note, at) });
                Ok(())
            }
            Said::ThatsAll(n) => {
                let c = self.contacts.get_mut(&who).expect("checked before");
                c.asked = c.asked.filter(|a| a.0 != n);
                Ok(())
            }
        }
    }

    /// Whether there is room for one more payment that a contact has begun.
    fn room(&self, who: Who) -> Result<(), Why> {
        // While they answer us, there can be as many as they may tell.
        let most =
            if self.contacts.get(&who).is_some_and(|c| c.asked.is_some()) { TOLD_MOST } else { 0 } + 2 * OPEN_MOST;
        let open =
            |(i, p): &(&Id, &Payment)| p.who == Some(who) && !p.mine && !self.rail.state(i).is_some_and(State::arrived);
        if self.payments.iter().filter(open).count() >= most {
            return Err(Why::Bad(Bad::TooMany));
        }
        Ok(())
    }

    /// Everything that somebody needs whose phone has forgotten what it paid us, or what we paid.
    fn tell_all(&mut self, who: Who) {
        let theirs =
            |(i, p): &(&Id, &Payment)| p.who == Some(who) && !p.mine && !p.found && self.rail.state(i).is_some();
        let mut all: Vec<(&Id, &Payment)> = self.payments.iter().filter(theirs).collect();
        all.sort_by_key(|(_, p)| std::cmp::Reverse(p.at));
        let mut say = vec![];
        for (id, p) in all.into_iter().take(TOLD_MOST) {
            if let Some(body) = self.rail.body(id) {
                say.push(Said::IKnow { id: *id, request: p.request, amount: p.amount, note: p.note.clone(), body });
            }
        }
        // What we paid. Taking it twice changes nothing, and a phone that has forgotten it learns whose the money in the chain was.
        let gone = |i: &Id| self.rail.state(i).is_none_or(|s| s == State::TakenBack { finally: true });
        let ours = |(i, p): &(&Id, &Payment)| p.who == Some(who) && p.mine && (p.wish && !p.cancelled || !gone(i));
        let mut all: Vec<(Id, u64)> = self.payments.iter().filter(ours).map(|(i, p)| (*i, p.at)).collect();
        all.sort_by_key(|x| std::cmp::Reverse(x.1));
        for (id, _) in all.into_iter().take(TOLD_MOST) {
            let body = self.rail.body(&id);
            let p = self.payments.get_mut(&id).expect("just seen");
            let (request, amount, note) = (p.request, p.amount, p.note.clone());
            if let Some(body) = body {
                (p.sent, p.wish, p.refused, p.back_told) = (Some(sha256(&body)), false, None, false);
                say.push(Said::Payment { id, request, amount, note, body });
                self.rail.tell_again(&id);
            } else if p.wish {
                say.push(Said::Wish { id, amount, note });
            }
        }
        for (id, q) in
            self.requests.iter().filter(|(i, q)| q.who == who && q.mine && self.asked(i) == Some(Asked::Open))
        {
            say.push(Said::Request { id: *id, amount: q.amount, note: q.note.clone() });
        }
        let body = self.rail.give_again(who);
        if !body.is_empty() {
            say.push(Said::Addresses { instead: false, body });
        }
        say.into_iter().for_each(|s| self.say(who, s));
    }

    /// Does what follows from what has happened. It is called after everything that can change something, and doing it twice does nothing more.
    pub fn tend(&mut self, random: Random) {
        if self.rail.strange() && self.unsure.is_none() {
            self.old_notes(random);
        }
        if let Some(u) = &self.unsure {
            let waiting = self.contacts.values().any(|c| c.asked.is_some());
            let long = self.rail.time() >= u.since.saturating_add(PATIENCE);
            if self.rail.caught_up() && (!waiting || long) {
                self.unsure = None;
            }
        }
        let now = self.rail.time();
        let late = |c: &Contact| c.asked.is_some_and(|a| a.1.is_none_or(|at| now >= at.saturating_add(AGAIN)));
        for who in self.contacts.iter().filter(|(_, c)| late(c)).map(|c| *c.0).collect::<Vec<_>>() {
            self.ask_again(who);
        }
        for (who, id, amount) in self.rail.found() {
            let p = Payment { found: true, ..Payment::new(who, false, amount, String::new(), 0) };
            self.payments.entry(id).or_insert(p);
        }
        for who in self.contacts.keys().copied().collect::<Vec<_>>() {
            if let Some(body) = self.rail.give(who) {
                let c = self.contacts.get_mut(&who).expect("just seen");
                let instead = std::mem::take(&mut c.instead);
                self.say(who, Said::Addresses { instead, body });
            }
        }
        // A payment of ours goes to the other side again when there is another version of it.
        for id in self.payments.iter().filter(|(_, p)| p.mine && p.who.is_some()).map(|(i, _)| *i).collect::<Vec<_>>() {
            let (Some(body), Some(state)) = (self.rail.body(&id), self.rail.state(&id)) else { continue };
            let p = self.payments.get_mut(&id).expect("just seen");
            let who = p.who.expect("filtered");
            let hash = Some(sha256(&body));
            if p.sent != hash {
                (p.sent, p.wish) = (hash, false);
                let (request, amount, note) = (p.request, p.amount, p.note.clone());
                self.say(who, Said::Payment { id, request, amount, note, body });
            } else if state == State::TakingBack && !p.back_told {
                p.back_told = true;
                self.say(who, Said::Back(id));
            }
        }
        for (who, id, body) in self.rail.tell() {
            if self.contacts.contains_key(&who) {
                self.say(who, Said::More { id, body });
            }
        }
    }

    // ---- notes ----

    fn notes(&self) -> Notes {
        let mut out = self.rail.notes();
        let mut w = Writer::default();
        w.byte(1);
        (self.seq, self.limit, self.unsure.clone()).put(&mut w);
        self.contacts.put(&mut w);
        (self.requests.len() as u64, self.payments.len() as u64).put(&mut w);
        out.insert("pay/p".into(), w.0);
        out.insert("pay/o".into(), self.outbox.to_bytes());
        let hexed = |b: &Id| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
        out.extend(self.requests.iter().map(|(id, q)| (format!("pay/q/{}", hexed(id)), (*id, q.clone()).to_bytes())));
        out.extend(self.payments.iter().map(|(id, p)| (format!("pay/y/{}", hexed(id)), (*id, p.clone()).to_bytes())));
        out
    }

    /// Everything from the notes. None if something is missing or damaged. Then nothing may be written over it.
    fn read(notes: &Notes, rail: R) -> Option<Purse<R>> {
        let mut r = Reader(notes.get("pay/p")?);
        r.byte().filter(|v| *v == 1)?;
        let mut p = Purse::new(rail, LIMIT);
        (p.seq, p.limit, p.unsure) = Note::get(&mut r)?;
        p.contacts = Note::get(&mut r)?;
        let (requests, payments): (u64, u64) = Note::get(&mut r)?;
        r.is_empty().then_some(())?;
        p.outbox = Note::from_bytes(notes.get("pay/o")?)?;
        for (name, b) in notes {
            if name.starts_with("pay/q/") {
                let (id, q) = Note::from_bytes(b)?;
                p.requests.insert(id, q);
            } else if name.starts_with("pay/y/") {
                let (id, y) = Note::from_bytes(b)?;
                p.payments.insert(id, y);
            }
        }
        let whole = p.requests.len() as u64 == requests && p.payments.len() as u64 == payments;
        let kept = |n: &&String| !n.starts_with("pay/h/");
        p.written = notes.keys().filter(kept).map(|k| (k.clone(), sha256(&notes[k]))).collect();
        whole.then_some(p)
    }

    /// What has changed since it was last written down. It has to be written in one step, all or nothing, and then `are_written` says so.
    fn unwritten(&self) -> Vec<(String, Option<Vec<u8>>)> {
        let now = self.notes();
        let gone = self.written.keys().filter(|k| !now.contains_key(*k)).map(|k| (k.clone(), None)).collect::<Vec<_>>();
        let new = now.into_iter().filter(|(k, v)| self.written.get(k) != Some(&sha256(v))).map(|(k, v)| (k, Some(v)));
        new.chain(gone).collect()
    }

    /// Records for the conversation, each with a number. There are none before everything is written down.
    pub fn out(&self) -> Vec<(u64, Who, Vec<u8>)> {
        if !self.unwritten().is_empty() {
            return vec![];
        }
        self.outbox.iter().map(|(n, (w, b))| (*n, *w, b.clone())).collect()
    }

    /// The messenger has it in its own notes now.
    pub fn handed(&mut self, number: u64) {
        self.outbox.remove(&number);
    }
}

impl Payment {
    fn new(who: Option<Who>, mine: bool, amount: u64, note: String, at: u64) -> Payment {
        Payment {
            who,
            mine,
            request: None,
            amount,
            note,
            at,
            wish: false,
            cancelled: false,
            refused: None,
            double: false,
            found: false,
            sent: None,
            back_told: false,
        }
    }
}

impl Purse<Wallet> {
    pub fn open(notes: &Notes) -> Option<Purse<Wallet>> {
        let headers: Vec<Vec<u8>> = notes
            .range("pay/h/".to_string()..)
            .take_while(|(k, _)| k.starts_with("pay/h/"))
            .map(|(_, v)| v.clone())
            .collect();
        Purse::read(notes, Wallet::open(notes, Chain::open(&headers))?)
    }

    pub fn changes(&mut self) -> Vec<(String, Option<Vec<u8>>)> {
        let mut out = self.unwritten();
        let headers = self.rail.chain.changes();
        out.extend(headers.into_iter().map(|(n, b)| (format!("pay/h/{n:08}"), Some(b))));
        out
    }

    /// The changes are on the disk.
    pub fn are_written(&mut self, changes: &[(String, Option<Vec<u8>>)]) {
        for (k, v) in changes.iter().filter(|(k, _)| !k.starts_with("pay/h/")) {
            match v {
                Some(v) => _ = self.written.insert(k.clone(), sha256(v)),
                None => _ = self.written.remove(k),
            }
        }
    }

    /// Transactions for Bitcoin's network, in the order in which they are needed. There are none before everything is written down.
    pub fn sends(&self) -> Vec<(Hash, Vec<u8>)> {
        if self.unwritten().is_empty() {
            self.rail.sends()
        } else {
            vec![]
        }
    }
}
