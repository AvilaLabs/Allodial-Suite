//! What a way to move money has to be able to do. The conversation, the requests and the screens know only this. The Bitcoin chain is the
//! first one behind it (wallet.rs), and another can come beside it.

use crate::keys::{Mark, Random};
use std::collections::BTreeMap;

/// The number of a contact, as the messenger has it.
pub type Who = u32;
/// A random number for each payment and each request, made by the one who begins it.
pub type Id = [u8; 16];

/// How far a payment is.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State {
    /// The sender could still take it back.
    OnItsWay {
        /// The coins it spends were seen in blocks. Otherwise nobody knows yet whether they exist.
        checked: bool,
        /// It has waited for so long that something should be done.
        stuck: bool,
    },
    /// In so many blocks from the newest one, which is 1 or 2.
    InBlock(u32),
    Settled,
    /// The sender has signed something that takes its place, and it isn't in a block.
    TakingBack,
    /// Its coins went somewhere else. If that is `final`, nothing can bring it back.
    TakenBack {
        finally: bool,
    },
}

impl State {
    /// Whether it may still arrive, or has.
    pub fn counts(self) -> bool {
        !matches!(self, State::TakenBack { finally: true })
    }

    pub fn arrived(self) -> bool {
        matches!(self, State::InBlock(_) | State::Settled)
    }
}

/// Why something can't be done, in words for a person.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Why {
    /// So much is missing, with the fee.
    Short { by: u64, fee: u64 },
    /// They have given nothing to pay to.
    NotReady,
    /// It would go over what the two have agreed for their tab.
    Limit,
    /// The amount is too small to be sent at all.
    TooSmall,
    /// Something is different from what was shown, so it has to be shown again.
    Changed,
    /// The phone has to look at the chain first, or ask the others.
    Unsure,
    /// The fee is more than a quarter of the amount, and the person hasn't confirmed that by itself.
    FeeTooHigh,
    /// It is over already, one way or the other.
    Over,
    /// No coins that could go. They may still wait for a block.
    Nothing,
    /// There is no such thing.
    Unknown,
    /// Taking back is for payments that are stuck.
    NotStuck,
    /// A later payment uses what came back from this one.
    Used,
    /// Something they sent isn't right.
    Bad(Bad),
}

/// What was wrong with a payment that came.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Bad {
    /// It can't be read, or isn't of a kind that this program makes.
    Form = 1,
    /// It pays an address that wasn't given to them, or none, or one that was used.
    Address = 2,
    Amount = 3,
    Signature = 4,
    /// It has a lock, so it may have to wait for something.
    Later = 5,
    Fee = 6,
    /// Its coins are in another payment of theirs.
    SameCoins = 7,
    /// It has nothing in common with the payment it should replace.
    Unrelated = 8,
    TooMany = 9,
}

impl Bad {
    pub fn from(b: u8) -> Option<Bad> {
        use Bad::*;
        [Form, Address, Amount, Signature, Later, Fee, SameCoins, Unrelated, TooMany]
            .into_iter()
            .find(|x| *x as u8 == b)
    }
}

impl std::fmt::Display for Bad {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Bad::Form => "it can't be read",
            Bad::Address => "it doesn't pay an address that was given to them",
            Bad::Amount => "it pays another amount than they say",
            Bad::Signature => "a signature is wrong",
            Bad::Later => "it can't be final yet",
            Bad::Fee => "the fee is too low",
            Bad::SameCoins => "another payment of theirs has the same coins",
            Bad::Unrelated => "it doesn't take the place of the first one",
            Bad::TooMany => "too many of their payments are open",
        })
    }
}

impl std::fmt::Display for Why {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Why::Short { by, fee } => {
                write!(f, "There isn't enough. {by} sats are missing, and the fee is {fee} sats.")
            }
            Why::NotReady => f.write_str("They can't take payments yet."),
            Why::Limit => f.write_str("This would go over the limit of the tab."),
            Why::TooSmall => f.write_str("This amount is too small to be sent."),
            Why::Changed => f.write_str("Something has changed. Look at it once more."),
            Why::Unsure => f.write_str("Your phone has to catch up first. It may not know everything that you paid."),
            Why::FeeTooHigh => f.write_str("The fee is more than a quarter of the amount."),
            Why::Over => f.write_str("This is over already."),
            Why::Nothing => f.write_str("There is nothing to move now."),
            Why::Unknown => f.write_str("There is no such payment."),
            Why::NotStuck => f.write_str("This payment isn't stuck."),
            Why::Used => f.write_str("A later payment uses what came back from this one."),
            Why::Bad(b) => write!(f, "The payment isn't right: {b}."),
        }
    }
}

impl std::error::Error for Why {}

/// What somebody wants to do with money.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Want {
    Pay {
        who: Who,
        amount: u64,
    },
    /// A higher fee for a payment that waits, sent or received.
    Raise(Id),
    TakeBack(Id),
    /// To a place outside of any conversation. Without an amount it is everything.
    Out {
        to: Vec<u8>,
        amount: Option<u64>,
    },
    /// From the account of an earlier phone to this one's: everything at once, or as much as can go without connecting contacts.
    Move {
        all: bool,
    },
}

/// What it would cost. This is what the screen shows, and what is done is exactly this or nothing.
pub trait Cost {
    fn amount(&self) -> u64;
    /// The whole fee.
    fn fee(&self) -> u64;
    /// What this step adds to it, if something was paid before.
    fn more(&self) -> u64;

    fn level(&self) -> Level {
        let (fee, amount) = (u128::from(self.fee()), u128::from(self.amount()));
        if fee * 4 > amount {
            Level::TooHigh
        } else if fee * 20 > amount {
            Level::High
        } else {
            Level::Fine
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Level {
    Fine,
    /// More than a twentieth. It is marked.
    High,
    /// More than a quarter. It has to be confirmed by itself.
    TooHigh,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Balance {
    /// In blocks, or change of our own payments.
    pub have: u64,
    /// On its way here. It isn't ours yet.
    pub coming: u64,
    /// The part of `have` that is still in the account of an earlier phone.
    pub old: u64,
}

pub type Notes = BTreeMap<String, Vec<u8>>;

pub trait Rail {
    type Quote: Clone + PartialEq + std::fmt::Debug + Cost;

    /// Says which rail something belongs to when it goes through a conversation.
    const KIND: u8;

    /// Something to pay to, if this contact should have more of it.
    fn give(&mut self, who: Who) -> Option<Vec<u8>>;
    /// All that this contact has and hasn't used, once more.
    fn give_again(&mut self, who: Who) -> Vec<u8>;
    /// They gave us something. If it is `instead`, what they gave before doesn't count any more.
    fn given(&mut self, who: Who, b: &[u8], instead: bool) -> Result<(), Why>;
    /// Whether they can be paid now.
    fn ready(&self, who: Who) -> bool;

    fn quote(&self, want: &Want, rate: Option<u64>) -> Result<Self::Quote, Why>;
    /// Signs it. Nothing goes out before it is in the notes.
    fn make(&mut self, id: Id, q: &Self::Quote, sure: bool, random: Random) -> Result<(), Why>;
    /// What the other phone gets for a payment that we made.
    fn body(&self, id: &Id) -> Option<Vec<u8>>;

    /// Checks a payment that came.
    fn take(&mut self, who: Who, id: Id, amount: u64, b: &[u8]) -> Result<(), Why>;
    /// A contact gives back a payment that we made and may have forgotten.
    fn recall(&mut self, who: Who, id: Id, amount: u64, b: &[u8]) -> Result<(), Why>;
    /// The sender says that they took it back.
    fn taken_back(&mut self, who: Who, id: &Id);
    fn state(&self, id: &Id) -> Option<State>;
    /// What a payment moves now. It only changes for one that takes everything out, when its fee is raised.
    fn amount(&self, id: &Id) -> Option<u64>;

    /// What should be told about payments: to whom, which one, and what.
    fn tell(&mut self) -> Vec<(Who, Id, Vec<u8>)>;
    /// The other side has forgotten what it was told about this payment.
    fn tell_again(&mut self, id: &Id);
    fn hear(&mut self, who: Who, id: &Id, b: &[u8]) -> Result<(), Why>;
    /// Payments that nobody told us about, and from whom if that is known. Each is given once.
    fn found(&mut self) -> Vec<(Option<Who>, Id, u64)>;

    /// A mark that only this person's phones can make and check. `what` says what it is for.
    fn mark(&self, what: &str, parts: &[&[u8]]) -> Mark;
    fn ours(&self, what: &str, parts: &[&[u8]], mark: &Mark) -> bool;

    fn balance(&self) -> Balance;
    /// Counts up as time goes on, about once in ten minutes.
    fn time(&self) -> u32;
    /// Whether everything up to now was looked at.
    fn caught_up(&self) -> bool;
    /// There were only words, and what belongs to them is still being looked for.
    fn searching(&self) -> bool;
    /// Something of ours was spent that this phone knows nothing about. It is said once.
    fn strange(&mut self) -> bool;
    /// The notes are from before.
    fn old_notes(&mut self);
    /// The contact is gone.
    fn forget(&mut self, who: Who);

    fn notes(&self) -> Notes;
}
