//! Small things that two people do together during a call, and how many of them may go and come. docs/CALLS.md, section 10.

use crate::{Time, SECOND};

/// The kinds of small things. These numbers never change once an app with them is out.
pub const REACTION: u8 = 1;
/// A move in a game of the conversation. It is filled up to the longest, so that the host can't tell it from any other.
pub const GAME: u8 = 2;
pub const DRAWING: u8 = 3;
/// What two say about a photo of both. `photo` has the bytes.
pub const PHOTO: u8 = 4;
/// The ones that this app knows.
pub const KNOWN: [u8; 4] = [REACTION, GAME, DRAWING, PHOTO];
/// The most that a list of them holds, and the most bytes of one thing, with the byte for its kind.
pub const KINDS: usize = 32;
pub const MOST: usize = 300;
pub const MOST_DRAWN: usize = 100;
/// A drawing without points says this where the color is: the line of this number has ended, is taken back, or all of the sender's lines are.
pub const END: u8 = 253;
pub const UNDO: u8 = 254;
pub const WIPE: u8 = 255;
/// So many may wait to be confirmed. A note that hangs up waits behind them.
pub(crate) const UNCONFIRMED: usize = 4;
pub(crate) const UNCONFIRMED_DRAWN: usize = 10;
/// So many that came wait to be fetched.
pub(crate) const WAITING: usize = 32;

/// The longest that one of this kind may be, with the byte for the kind.
pub(crate) fn most(what: u8) -> usize {
    if what == DRAWING {
        MOST_DRAWN
    } else {
        MOST
    }
}

/// Whether the content is as this kind has it. Kinds that nobody has described yet are taken as they are.
pub(crate) fn fits(what: u8, b: &[u8]) -> bool {
    match what {
        // Which one, and the second of the call.
        REACTION => matches!(b, [5 | 6 | 7 | 9, _, _, _, _]),
        // The game, and the move as the conversation has it. messages reads it.
        GAME => b.len() == MOST - 1,
        // Whose picture, the line, the color, and points of two numbers with two bytes each. Without points, what became of a line.
        DRAWING => rubs(what, b) || b.len() >= 7 && b[0] <= 1 && b[2] <= 4 && (b.len() - 3).is_multiple_of(4),
        PHOTO => crate::photo::fits(b),
        _ => true,
    }
}

/// A drawing without points. It is never thinned, and counts as one thing with no bytes.
pub(crate) fn rubs(what: u8, b: &[u8]) -> bool {
    what == DRAWING && matches!(b, [0 | 1, _, END..=WIPE])
}

/// Every other point of a line, and its last one, until there are no more than so many.
pub(crate) fn thin(b: &[u8], most: usize) -> Vec<u8> {
    let (head, points) = b.split_at(3);
    let n = points.len() / 4;
    let each = n.div_ceil(most).max(1);
    let mut out = head.to_vec();
    // Counted from the end, so that the line goes on where it was.
    for (_, p) in points.chunks(4).enumerate().filter(|(i, _)| (n - 1 - i) % each == 0) {
        out.extend_from_slice(p);
    }
    out
}

/// So much may go at once, and it fills up again.
struct Bucket {
    each: f64,
    left: f64,
    at: Time,
}

impl Bucket {
    /// Room for two seconds at once.
    fn fill(&mut self, each: f64, now: Time) {
        let passed = now.saturating_sub(self.at) as f64 / SECOND as f64;
        (self.left, self.at, self.each) = ((self.left + passed * each).min(2.0 * each), now, each);
    }
}

/// How many things and how many bytes a second.
pub(crate) struct Allowance {
    count: Bucket,
    bytes: Bucket,
}

impl Allowance {
    pub fn new(count: f64, bytes: f64) -> Allowance {
        let full = |each: f64| Bucket { each, left: 2.0 * each, at: 0 };
        Allowance { count: full(count), bytes: full(bytes) }
    }

    /// Takes one with so many bytes, if there is room for it.
    pub fn take(&mut self, size: usize, now: Time) -> bool {
        self.take_at(size, self.count.each, now)
    }

    /// The same with another number a second.
    pub fn take_at(&mut self, size: usize, count: f64, now: Time) -> bool {
        self.count.fill(count, now);
        self.bytes.fill(self.bytes.each, now);
        let is = self.count.left >= 1.0 && self.bytes.left >= size as f64;
        if is {
            self.count.left -= 1.0;
            self.bytes.left -= size as f64;
        }
        is
    }
}
