//! Calls, as far as the conversation has to do with them. A call begins with a few keys that the caller makes, and they go to the other phone
//! in two ways: in a block that the host hands to all phones at once, so that it rings right away, and as a record like any other, so that the
//! conversation shows the call also if the phone was off. The call itself is in `suite_calls` and knows nothing of all this.

use crate::phone::{Body, Entry, Phone, Problem, Standing, State};
use crate::ratchet::Tag;
use crate::seal::Random;
use crate::what::{Id, Record, What};
use suite_core::crypto::BLOCK;
use suite_core::wire::{Reader, Writer};

/// The name of the call, a secret, and the caller's key for it. The name is also the one of the message.
pub type Ring = [u8; 80];

/// Stands in the place of a number in a block that rings. A version without calls finds no sense in it and goes on.
pub(crate) const MARK: [u8; 10] = [0xff; 10];
/// Something that is older than this doesn't ring any more, in seconds.
pub const FRESH: u64 = 45;
/// So many calls can be on their way to a phone that is off. More would use up the keys that it can still recognize.
const UNHEARD: usize = 40;

/// How a call ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Ended {
    /// It goes on, or nobody wrote down how it ended.
    #[default]
    Open,
    Talked,
    /// Nobody answered.
    Missed,
    Declined,
    Busy,
    /// The two phones didn't find each other.
    Failed,
}

impl Ended {
    pub fn from(n: u8) -> Ended {
        use Ended::*;
        [Open, Talked, Missed, Declined, Busy, Failed].get(usize::from(n)).copied().unwrap_or_default()
    }
}

/// Somebody calls.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rang {
    pub n: u32,
    pub ring: Ring,
    pub video: bool,
}

impl Phone {
    /// Begins a call. The block is for the host, to be handed to everybody.
    pub fn ring(
        &mut self,
        n: u32,
        ring: &Ring,
        video: bool,
        now: u64,
        random: Random,
    ) -> Result<(Id, Vec<u8>), Problem> {
        let i = self.at(n)?;
        let c = &self.contacts[i];
        if c.standing() != Standing::Connected || !c.session.as_ref().is_some_and(|s| s.sure) {
            return Err("You can call them once they have written to you.");
        }
        let unheard = c
            .log
            .values()
            .filter(|e| e.mine && matches!(e.what(), Some(What::Call { .. })) && c.state(e) != State::Arrived);
        if unheard.count() >= UNHEARD {
            return Err("Their phone hasn't been reached for a long time.");
        }
        let id = ring[..16].try_into().expect("16");
        let what = What::Call { ring: Some(Box::new(*ring)), video, ended: Ended::Open, seconds: 0 };
        let r = self.push_as(i, id, what, now);
        self.insert(i, Entry::new(&kept(r), true, now));
        let mut w = Writer(MARK.to_vec());
        w.num(now);
        w.byte(video.into());
        w.raw(ring);
        let s = self.contacts[i].session.as_mut().expect("just seen");
        let block = s.ratchet.seal(&w.0, random);
        self.touch(i);
        Ok((id, block))
    }

    /// A block that the host handed to everybody. Only one of them all is for us, if any.
    pub fn bell(&mut self, block: &[u8], now: u64, random: Random) {
        if block.len() != BLOCK {
            return;
        }
        let tag: Tag = block[..16].try_into().expect("16");
        let knows = |c: &crate::phone::Contact| c.session.as_ref().is_some_and(|s| s.ratchet.knows(&tag));
        if let Some(i) = self.contacts.iter().position(knows) {
            self.heard(i, block, now, random);
            self.was_rung(i);
        } else {
            self.crowd_rung(block, now, random);
        }
    }

    /// What was behind the mark.
    pub(crate) fn rings(&mut self, i: usize, b: &[u8], now: u64) -> Option<()> {
        let mut r = Reader(b);
        let (at, video) = (r.num()?, r.byte()?);
        let Some(ring) = r.array::<80>() else { return self.noticed(i, b) };
        let video = video == 1;
        let id: Id = ring[..16].try_into().expect("16");
        let what = What::Call { ring: Some(Box::new(ring)), video, ended: Ended::Open, seconds: 0 };
        let clock = self.contacts[i].tick(now);
        // The host keeps a block for less than a minute, so it rings whatever the two clocks say. If the host has held it back for longer, the
        // caller isn't there any more, and a phone only rings once it has heard from them.
        self.called(i, Record { id, no: 0, before: 0, clock, at: at.min(now), what }, true, now);
        Some(())
    }

    pub(crate) fn called(&mut self, i: usize, r: Record, fresh: bool, now: u64) {
        // It comes by the bell and in the conversation, and may have been taken out of there since.
        if self.contacts[i].entry(&r.id).is_some() || self.rung.contains(&r.id) {
            return;
        }
        self.rung.push_back(r.id);
        if self.rung.len() > 16 {
            self.rung.pop_front();
        }
        let c = &mut self.contacts[i];
        match &r.what {
            What::Call { ring: Some(ring), video, .. } if fresh => {
                self.rang.push(Rang { n: c.n, ring: **ring, video: *video });
            }
            _ => c.unread += 1,
        }
        self.insert(i, Entry::new(&kept(r), false, now));
        self.touch(i);
    }

    /// Who has called since the last time this was asked.
    pub fn rang(&mut self) -> Vec<Rang> {
        std::mem::take(&mut self.rang)
    }

    /// How a call ended, and how long the two talked.
    pub fn ended(&mut self, n: u32, id: &Id, how: Ended, long: u32) -> Result<(), Problem> {
        let i = self.at(n)?;
        let Some(e) = self.contacts[i].entry_mut(id) else { return Ok(()) };
        let Body::Said(What::Call { ended, seconds, .. }) = &mut e.body else { return Ok(()) };
        if *ended != Ended::Open {
            return Ok(());
        }
        (*ended, *seconds) = (how, long);
        if !e.mine && how == Ended::Missed {
            self.contacts[i].unread += 1;
        }
        self.keep(i, id);
        self.touch(i);
        Ok(())
    }
}

/// What stays of a call here. Its keys don't.
fn kept(mut r: Record) -> Record {
    if let What::Call { ring, ended, seconds, .. } = &mut r.what {
        (*ring, *ended, *seconds) = (None, Ended::Open, 0);
    }
    r
}

/// Whether a record that came through the conversation should still make the phone ring.
pub(crate) fn is_fresh(r: &Record, now: u64) -> bool {
    r.at.saturating_add(FRESH) > now
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_as_a_record() {
        let ring = Some(Box::new([9; 80]));
        for what in [
            What::Call { ring, video: true, ended: Ended::Open, seconds: 0 },
            What::Call { ring: None, video: false, ended: Ended::Talked, seconds: 4000 },
        ] {
            let r = Record { id: [1; 16], no: 5, before: 4, clock: 3, at: 2, what };
            assert_eq!(Record::read(&r.write()).unwrap(), r);
        }
        assert_eq!(Ended::from(200), Ended::Open);
    }
}
