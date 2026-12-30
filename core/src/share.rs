//! What Drive has for sharing, beside the key that it encrypts with. Nothing is shared yet. But it comes from the words, and those are only
//! there when somebody types them, so Drive keeps it from the first day.
//!
//! It is the everyday branch of the wallet FILE with its generation, and the public halves of the owner keys. Both are in the notes, sealed
//! under the key in use like the keys from before (`rows::note_keys`).
//!
//! **A lock-out has two steps.** Whoever has a stolen computer has the key and the branch. The first step is the new key, and the whole host
//! goes over to it. The second is the branch, whose generation becomes the number of the new key. So every computer with the words comes to the
//! same one, without asking another. With the words both are written down at once. The Allodial Key app gives no branch yet. Then the
//! notes say that the second step is still to be done, and it is, as soon as somebody types the words.

use crate::device::wipe;
use crate::keys::{self, Branch, Watched, FILE, WALLETS};
use crate::part::{write_watches, Fields, OfDrive, Part};

/// What Drive has.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Sharing {
    pub generation: u32,
    pub branch: Branch,
    /// Whether the branch was changed when the key was changed the last time. If not, a thief may have it too, and nothing may be shared with it.
    pub done: bool,
    /// Not there if everything came from another device, since a code has no room for them.
    pub watches: Option<[Watched; 3]>,
}

/// What somebody gave to open Drive or to go on, as far as it is for sharing. It can have branches that come later than the key in use, so it
/// goes as soon as it was used.
#[derive(Clone, Default)]
pub struct Offer {
    branches: Vec<(u32, Branch)>,
    watches: Option<[Watched; 3]>,
}

impl Drop for Offer {
    fn drop(&mut self) {
        for (_, b) in &mut self.branches {
            wipe(&mut b.key);
            wipe(&mut b.chain);
        }
    }
}

impl Offer {
    /// Everything up to the generation `newest`.
    pub fn from_words(words: &str, newest: u32) -> Result<Offer, String> {
        let seed = keys::seed(words)?;
        Ok(Offer {
            branches: (0..=newest).map(|g| (g, keys::everyday_branch(&seed, FILE, g))).collect(),
            watches: Some(WALLETS.map(|w| keys::watched(&seed, w))),
        })
    }

    pub fn from_part(p: &Part<OfDrive>) -> Offer {
        Offer { branches: vec![(p.generation, p.branch.clone())], watches: Some(p.watches.clone()) }
    }

    /// From the code of another device, which may have none itself.
    pub fn from_device(branch: Option<(u32, Branch)>) -> Offer {
        Offer { branches: branch.into_iter().collect(), watches: None }
    }
}

/// What Drive has after somebody gave something, or after the key was changed. `number` is that of the key in use now, and `moved` says that
/// it's another one than before. The branch never goes back, and one that comes after the key in use isn't taken.
pub fn after(now: Option<&Sharing>, offer: &Offer, number: u32, moved: bool) -> Option<Sharing> {
    let best = offer.branches.iter().filter(|b| b.0 <= number).max_by_key(|b| b.0);
    let newer = best.filter(|b| now.is_none_or(|n| b.0 > n.generation));
    let watches = now.and_then(|n| n.watches.clone()).or_else(|| offer.watches.clone());
    match (newer, now) {
        (Some((generation, branch)), _) => {
            Some(Sharing { generation: *generation, branch: branch.clone(), done: *generation == number, watches })
        }
        (None, Some(n)) => Some(Sharing { done: n.done && !moved, watches, ..n.clone() }),
        (None, None) => None,
    }
}

/// 0, or 1 || done (1) || generation (4) || branch (64) || 0, or 1 and the watch-only keys as in a part.
pub(crate) fn write(s: Option<&Sharing>) -> Vec<u8> {
    let Some(s) = s else { return vec![0] };
    let watches = s.watches.as_ref().map_or(vec![0], |w| [&[1][..], &write_watches(w)].concat());
    [&[1, u8::from(s.done)][..], &s.generation.to_be_bytes(), &s.branch.key, &s.branch.chain, &watches].concat()
}

/// The outer None is something that this version didn't write.
pub(crate) fn read(b: &[u8]) -> Option<Option<Sharing>> {
    let mut f = Fields(b);
    let s = match f.take()? {
        [0] => None,
        [1] => {
            let done = match f.take()? {
                [0] => false,
                [1] => true,
                _ => return None,
            };
            let (generation, branch) = (f.number()?, f.branch()?);
            let watches = match f.take()? {
                [0] => None,
                [1] => Some(f.watches()?),
                _ => return None,
            };
            Some(Sharing { generation, branch, done, watches })
        }
        _ => return None,
    };
    f.0.is_empty().then_some(s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rows::{is_readable, known_keys, note_keys};

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    fn words() -> Offer {
        Offer::from_words(ABOUT, 15).unwrap()
    }

    fn part() -> Offer {
        Offer::from_part(&crate::part::drive(&crate::part::for_drive(&keys::seed(ABOUT).unwrap())).unwrap())
    }

    fn state(s: &Option<Sharing>) -> Option<(u32, bool, bool)> {
        s.as_ref().map(|s| (s.generation, s.done, s.watches.is_some()))
    }

    #[test]
    fn it_is_the_same_from_words_and_from_a_part() {
        let s = after(None, &words(), 0, false);
        assert_eq!(state(&s), Some((0, true, true)));
        assert_eq!(after(None, &part(), 0, false), s);
        // And from another device, without what the code has no room for.
        let b = s.clone().map(|s| (s.generation, s.branch));
        let d = after(None, &Offer::from_device(b), 0, false);
        assert_eq!(state(&d), Some((0, true, false)));
        // Typed words add that later, and change nothing else.
        assert_eq!(after(d.as_ref(), &words(), 0, false), s);
        assert_eq!(after(None, &Offer::from_device(None), 0, false), None);
    }

    /// Every generation is another branch, and a computer that opens Drive with the words today comes to the same as one that was there from
    /// the start.
    #[test]
    fn a_lock_out_with_the_words_changes_both() {
        let mut was = after(None, &words(), 0, false);
        for number in 1..=15 {
            let now = after(was.as_ref(), &words(), number, true);
            assert_eq!(state(&now), Some((number, true, true)));
            assert_ne!(now.as_ref().unwrap().branch, was.unwrap().branch);
            assert_eq!(now, after(None, &words(), number, false));
            was = now;
        }
    }

    #[test]
    fn a_lock_out_with_the_app_leaves_the_second_step() {
        let nothing = Offer::default();
        let first = after(None, &words(), 0, false);
        let half = after(first.as_ref(), &nothing, 3, true);
        assert_eq!(state(&half), Some((0, false, true)));
        assert_eq!(half.as_ref().unwrap().branch, first.unwrap().branch);
        // It stays like that until the words are there, whatever else comes.
        for (offer, moved) in [(&nothing, false), (&nothing, true), (&part(), false)] {
            assert_eq!(after(half.as_ref(), offer, 3, moved), half);
        }
        let whole = after(half.as_ref(), &words(), 3, false);
        assert_eq!(state(&whole), Some((3, true, true)));
        // A device that is added in between knows it too.
        let given = Offer::from_device(half.map(|h| (h.generation, h.branch)));
        assert_eq!(state(&after(None, &given, 3, false)), Some((0, false, false)));
        // A seed was added, so the key is another one with the same number.
        assert_eq!(state(&after(whole.as_ref(), &nothing, 3, true)), Some((3, false, true)));
    }

    #[test]
    fn it_never_goes_back_and_never_ahead() {
        let third = after(None, &words(), 3, false);
        assert_eq!(after(third.as_ref(), &part(), 3, false), third);
        assert_eq!(after(third.as_ref(), &words(), 2, false), third);
        let ahead = Offer::from_device(third.map(|t| (3, t.branch)));
        assert_eq!(after(None, &ahead, 2, false), None);
        // Words only lead so far. Beyond that the second step stays open, and it isn't taken for done.
        assert_eq!(state(&after(None, &words(), 16, false)), Some((15, false, true)));
    }

    #[test]
    fn the_notes_have_it() {
        let (old, new) = ([1; 32], [2; 32]);
        let all = [
            None,
            after(None, &words(), 0, false),
            after(None, &words(), 16, false),
            after(None, &Offer::from_device(Some((7, keys::everyday_branch(&[9; 64], FILE, 7)))), 7, false),
        ];
        for s in &all {
            for roots in [&[new][..], &[old, new]] {
                let note = note_keys(roots, s.as_ref());
                assert!(is_readable(&note) && note.starts_with(b"notes 6\n"));
                assert_eq!(known_keys(&[new], &note), Some((roots.to_vec(), s.clone())));
                // The key from before a lock-out opens nothing of it, and nothing of it can be seen.
                assert_eq!(known_keys(&[old], &note), None);
                if let Some(s) = s {
                    let seen = |b: &[u8]| note.windows(16).any(|w| w == &b[..16]);
                    assert!(!seen(&s.branch.key) && !seen(&s.branch.chain));
                    assert!(s.watches.iter().flatten().all(|w| !seen(&w.key[1..]) && !seen(&w.hash_owner)));
                }
                // Nor how much there is.
                assert_eq!(note.len(), note_keys(&[new], None).len());
            }
        }
        assert!(!is_readable(b"notes 5\n and more"));
    }

    #[test]
    fn a_spoiled_note_is_refused() {
        let b = write(after(None, &words(), 0, false).as_ref());
        assert!(read(&b).is_some_and(|s| s.is_some()));
        for n in 0..b.len() {
            assert_eq!(read(&b[..n]), None);
        }
        assert_eq!(read(&[&b[..], &[0]].concat()), None);
        assert_eq!(read(&[2]), None);
        let with = |at: usize, x: u8| [&b[..at], &[x], &b[at + 1..]].concat();
        assert_eq!(read(&with(1, 2)), None);
        assert_eq!(read(&with(70, 2)), None);
        let mut none = b.clone();
        none[6..38].fill(0);
        assert_eq!(read(&none), None, "0 is no private key");
    }
}
