//! Messages for a phone that sleeps. The same bell that rings for a call hands it the message at once, in a block that looks the same.
//!
//! The host sees that a program rings, and when. So it learns when somebody writes, which it doesn't learn from the lane. Whoever doesn't want
//! that chooses to be quiet. Then this phone never rings for a message, and it asks its contacts not to do so either.
//!
//! The phone that gets such a block shows the message and doesn't answer right away. If it did, the host would see that one rings and another one
//! moves, and after a few messages it would know the two. The message also goes through the lane like any other, and is confirmed there.

use crate::bell::MARK;
use crate::phone::{Contact, Phone, Standing, SELF};
use crate::seal::Random;
use crate::talk::Session;
use crate::what::What;
use std::collections::{BTreeSet, HashMap};
use suite_core::wire::{Reader, Writer};

/// Between two rings for the same person, in seconds. What is written in between goes with the next one.
const GAP: u64 = 30;
/// After so many without a word from them, the time between two doubles, up to the longest.
const CLOSE: u32 = 4;
const GAP_MOST: u64 = 960;
/// So many without a word from them, and no more. Each uses up a key that their phone must still recognize. With a short pace a new session is
/// due before that, and then there is nothing they could read until they have answered it.
const UNHEARD: u32 = 12;
/// Somebody who was heard within this time is probably awake, and gets the message through the lane.
const AWAKE: u64 = 60;
/// After a new start of the program, what is older than this isn't rung for any more.
const OLD: u64 = 3600;
/// Stands where a call says whether it has a picture.
const NOTICE: u8 = 2;
const KEY: &str = "knock";

#[derive(Clone, Default)]
struct Due {
    /// The last record that they should hear of at once, and since when.
    want: u64,
    since: u64,
    /// The last one they were rung for, when, and how often since they were heard.
    rung: u64,
    last: Option<u64>,
    count: u32,
    heard: u64,
    /// A block that didn't get to the host, how often that happened, and not before when it is tried again.
    kept: Option<(u64, Vec<u8>)>,
    failed: u32,
    not_before: u64,
}

#[derive(Default)]
pub(crate) struct Knocks {
    /// Nobody rings for messages, neither from here nor to here.
    quiet: bool,
    /// Those who asked for that, and those we have asked.
    theirs: BTreeSet<u32>,
    asked: BTreeSet<u32>,
    due: HashMap<u32, Due>,
    /// There is something from them that didn't fit into the ring.
    coming: BTreeSet<u32>,
}

impl Knocks {
    pub(crate) fn read(b: &[u8]) -> Option<Knocks> {
        let mut r = Reader(b);
        let quiet = r.byte()? == 1;
        let mut some = || (0..r.num()?).map(|_| r.num()?.try_into().ok()).collect::<Option<_>>();
        Some(Knocks { quiet, theirs: some()?, asked: some()?, ..Knocks::default() })
    }

    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(self.quiet.into());
        for all in [&self.theirs, &self.asked] {
            w.num(all.len() as u64);
            all.iter().for_each(|n| w.num((*n).into()));
        }
        w.0
    }

    /// They were heard, so the next ring is the first one again.
    pub(crate) fn heard(&mut self, n: u32, now: u64) {
        let d = self.due.entry(n).or_default();
        (d.heard, d.count) = (now, 0);
    }

    /// Something of theirs has arrived whole.
    pub(crate) fn came(&mut self, n: u32) {
        self.coming.remove(&n);
    }
}

pub(crate) fn is_key(k: &str) -> bool {
    k == KEY
}

/// What makes a phone ring for a message. The rest can wait until the phone looks by itself.
fn is_worth(what: &What) -> bool {
    matches!(
        what,
        What::Text { .. }
            | What::File { .. }
            | What::Poll { .. }
            | What::Ask { .. }
            | What::Proof { .. }
            | What::Game(_)
            | What::Move { .. }
    )
}

impl Phone {
    /// Whether nobody rings for messages, neither from here nor to here.
    pub fn is_quiet(&self) -> bool {
        self.knocks.quiet
    }

    pub fn set_quiet(&mut self, quiet: bool, now: u64, random: Random) {
        if self.knocks.quiet == quiet {
            return;
        }
        self.knocks.quiet = quiet;
        self.knocks.due.values_mut().for_each(|d| d.kept = None);
        for i in 0..self.contacts.len() {
            if self.contacts[i].session.is_some() {
                self.tell_wish(i, now, random);
            }
        }
        self.keep_knocks();
    }

    fn keep_knocks(&mut self) {
        self.changed.insert(KEY.into(), Some(self.knocks.write()));
        self.version += 1;
    }

    /// Once there is a session, and only if they don't know it yet.
    pub(crate) fn tell_wish(&mut self, i: usize, now: u64, random: Random) {
        let (n, quiet) = (self.contacts[i].n, self.knocks.quiet);
        if n == SELF || quiet == self.knocks.asked.contains(&n) {
            return;
        }
        if quiet {
            self.knocks.asked.insert(n);
        } else {
            self.knocks.asked.remove(&n);
        }
        self.keep_knocks();
        self.push(i, What::Quiet(quiet), now, random);
    }

    /// They have a new phone. It knows nothing of what we wish, and it says by itself what it wishes.
    pub(crate) fn forget_wishes(&mut self, n: u32) {
        if self.knocks.theirs.remove(&n) | self.knocks.asked.remove(&n) {
            self.keep_knocks();
        }
    }

    /// What they wish.
    pub(crate) fn wished(&mut self, n: u32, quiet: bool) {
        if if quiet { self.knocks.theirs.insert(n) } else { self.knocks.theirs.remove(&n) } {
            self.keep_knocks();
        }
    }

    pub(crate) fn forget_knocks(&mut self, n: u32) {
        self.knocks.due.remove(&n);
        self.knocks.coming.remove(&n);
        self.forget_wishes(n);
    }

    /// Something goes out to them.
    pub(crate) fn wants_knock(&mut self, n: u32, no: u64, what: &What, now: u64) {
        if is_worth(what) {
            let d = self.knocks.due.entry(n).or_default();
            if d.want <= d.rung {
                d.since = now;
            }
            d.want = no;
        }
    }

    /// In a group what we write has a number later, and the numbers begin again at 1 when we are somebody else there.
    pub(crate) fn wants_group_knock(&mut self, n: u32, no: u64, what: &What, now: u64) {
        if is_worth(what) && self.knocks.due.get(&n).is_none_or(|d| d.want == 0 || no <= d.want) {
            self.knocks.due.insert(n, Due { rung: no - 1, want: no - 1, ..Due::default() });
        }
        self.wants_knock(n, no, what, now);
    }

    /// After a new start of the program. Whatever they haven't confirmed and isn't old may not have been rung for.
    pub fn wake_knocks(&mut self, now: u64) {
        for c in &self.contacts {
            if let Some(w) = &c.crowd {
                let new = |e: &&crate::phone::Entry| e.mine && e.at + OLD > now && !(w.at_host(e) && w.all_have(e));
                let own = c.log.values().filter(new).filter(|e| e.what().is_some_and(is_worth));
                let all = || own.clone().filter_map(|e| Some(u64::from(e.among.as_ref()?.no))).filter(|no| *no > 0);
                if let (Some(first), Some(want)) = (all().min(), all().max()) {
                    self.knocks.due.insert(c.n, Due { want, rung: first - 1, since: now, ..Due::default() });
                }
                continue;
            }
            // The number of a record has the time in it.
            let new = |no: &u64| *no > c.confirmed && (no >> 12) + OLD > now;
            let last = c
                .log
                .values()
                .filter(|e| e.mine && !e.draft && e.what().is_some_and(is_worth))
                .map(|e| e.no)
                .filter(new)
                .max();
            if let Some(no) = last {
                self.knocks.due.insert(c.n, Due { want: no, since: now, ..Due::default() });
            }
        }
    }

    /// When to ring for this one, if at all.
    fn knock_time(&self, c: &Contact) -> Option<u64> {
        let d = self.knocks.due.get(&c.n)?;
        if c.crowd.is_some() {
            return self.group_time(c, d);
        }
        let done = d.want <= c.confirmed || d.want <= d.rung && d.kept.is_none();
        if self.knocks.quiet || self.knocks.theirs.contains(&c.n) || done || !c.can_talk() {
            return None;
        }
        let mut t = d.not_before;
        if d.kept.is_none() {
            if d.count >= UNHEARD {
                return None;
            }
            let answer = (4 * self.me.pace + 6).min(45);
            t = t.max(d.since + if d.heard + AWAKE > d.since { answer } else { 0 });
            if let Some(last) = d.last {
                t = t.max(last + (GAP << d.count.saturating_sub(CLOSE)).min(GAP_MOST));
            }
        }
        Some(t)
    }

    /// In a group one ring is for all, and each phone finds out by itself that it is for it. So what single members wish doesn't count here,
    /// only whether this phone rings at all.
    fn group_time(&self, c: &Contact, d: &Due) -> Option<u64> {
        let rung = d.want <= d.rung && d.kept.is_none();
        let own = |e: &&crate::phone::Entry| e.mine && e.among.as_ref().is_some_and(|a| u64::from(a.no) == d.want);
        // Also one that had nobody to go to, which doesn't count as delivered.
        let had = |e| c.crowd.as_ref().is_some_and(|w| w.at_host(e) && w.all_have(e));
        let there = || c.log.values().rev().take(200).find(own).is_some_and(had);
        if self.knocks.quiet || rung || c.standing() != Standing::Group || there() {
            return None;
        }
        if d.kept.is_none() && d.count >= UNHEARD {
            return None;
        }
        let gap = |last| last + (GAP << d.count.saturating_sub(CLOSE)).min(GAP_MOST);
        Some(d.not_before.max(d.since).max(d.last.filter(|_| d.kept.is_none()).map_or(0, gap)))
    }

    /// When the next ring for a message is due.
    pub fn next_knock(&self) -> Option<u64> {
        self.contacts.iter().filter_map(|c| self.knock_time(c)).min()
    }

    /// The ring that is due, and for whom. What changes has to be written down before the host gets the block, and then `knocked` says how it went.
    pub fn knock(&mut self, now: u64, random: Random) -> Option<(u32, Vec<u8>)> {
        let due = |(i, c)| Some((self.knock_time(c).filter(|t| *t <= now)?, i));
        let (_, i) = self.contacts.iter().enumerate().filter_map(due).min()?;
        let n = self.contacts[i].n;
        let d = self.knocks.due.get_mut(&n)?;
        if let Some(w) = &mut self.contacts[i].crowd {
            // The host didn't get it, so the same block goes once more.
            let kept = d.kept.take().map(|k| (d.rung, k.1));
            let new = || w.group.as_mut()?.ring(d.rung as u32, now, random).map(|(no, b)| (no.into(), b));
            let fresh = kept.is_none();
            let Some((no, block)) = kept.or_else(new) else {
                d.rung = d.want; // it is too old by now, or the group is another one
                return None;
            };
            (d.rung, d.last, d.kept) = (no, Some(now), Some((no, block.clone())));
            d.count += u32::from(fresh);
            d.not_before = now + GAP;
            self.touch(i);
            return Some((n, block));
        }
        // The same block again, unless there is more to say by now.
        let block = match d.kept.take().filter(|k| k.0 == d.want || d.count >= UNHEARD) {
            Some((_, b)) => b,
            None => {
                let mut notice = Writer(MARK.to_vec());
                notice.num(now);
                notice.byte(NOTICE);
                notice.num(d.want);
                let (read, c) = (self.pool.read_to(), &mut self.contacts[i]);
                let block = c.session.as_mut()?.ring(&c.queue, read, &notice.0, random);
                d.count += 1;
                block
            }
        };
        (d.rung, d.last, d.kept) = (d.want, Some(now), Some((d.want, block.clone())));
        // If the program is ended before it knows how it went.
        d.not_before = now + GAP;
        self.touch(i);
        Some((n, block))
    }

    pub fn knocked(&mut self, n: u32, well: bool, now: u64) {
        let Some(d) = self.knocks.due.get_mut(&n) else { return };
        if well {
            (d.kept, d.failed, d.not_before) = (None, 0, 0);
        } else {
            d.not_before = now + (5 << d.failed.min(5));
            d.failed += 1;
        }
    }

    /// A block that rang was from them. If something in front of what it brought is missing, that is on its way.
    pub(crate) fn was_rung(&mut self, i: usize) {
        let c = &self.contacts[i];
        if c.session.as_ref().is_some_and(Session::lacks) {
            self.knocks.coming.insert(c.n);
            self.version += 1;
        }
    }

    /// The same in a group.
    pub(crate) fn rang_in_group(&mut self, n: u32, lacks: bool) {
        if lacks {
            self.knocks.coming.insert(n);
        }
        self.version += 1;
    }

    /// The ring says that there is something, and not what.
    pub(crate) fn noticed(&mut self, i: usize, b: &[u8]) -> Option<()> {
        let mut r = Reader(b);
        let (_, kind, no) = (r.num()?, r.byte()?, r.num()?);
        let c = &self.contacts[i];
        if kind == NOTICE && r.is_empty() && no > c.got_no {
            self.knocks.coming.insert(c.n);
            self.version += 1;
        }
        Some(())
    }

    /// Whether they have sent something that this phone gets when it looks the next time.
    pub fn is_coming(&self, n: u32) -> bool {
        self.knocks.coming.contains(&n)
    }
}
