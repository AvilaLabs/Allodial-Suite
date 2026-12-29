//! Liar's dice for two. Each has five dice under a cup, and ones count as every number.
//!
//! The dice come from both phones. Before the first round each makes a chain in which every link is the hash of the next one,
//! and sends the end of it, so nothing in it can be changed any more. When the cups are lifted each tells its next link,
//! and the other one checks it. Somebody's dice are a hash of two links: the next one of their own, which only they know
//! until the cups are lifted, and the one that the other side told last. Nobody can choose their dice, because the first was
//! fixed before they could know the second. And nobody can work out the dice of the other side, because the first is missing.

use super::board::list;
use super::{End, Rules, View};
use crate::seal::{hash, Key};

/// Dice at the beginning. Each round costs one, so there are nine rounds at most.
const DICE: u8 = 5;
/// The end, one that is told before the first round, and one for each round.
const LINKS: usize = 2 * DICE as usize + 1;
/// Says that the last bid isn't true.
const LIAR: [u8; 1] = [0];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Bid {
    count: u8,
    face: u8,
    who: usize,
}

/// A round after the cups were lifted.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Shown {
    dice: [Vec<u8>; 2],
    bid: Bid,
    count: u8,
    lost: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Liar {
    /// The links that each has told, from the end of the chain on.
    links: [Vec<Key>; 2],
    left: [u8; 2],
    /// The bids of this round.
    bids: Vec<Bid>,
    turn: usize,
    /// Somebody said that it is a lie, and the cups are being lifted.
    called: bool,
    last: Option<Shown>,
}

impl Default for Liar {
    fn default() -> Liar {
        Liar { links: Default::default(), left: [DICE; 2], bids: vec![], turn: 0, called: false, last: None }
    }
}

fn before(link: &Key) -> Key {
    hash("game-liar", &[link])
}

/// A link of our own chain, counted from its end.
fn link(own: &Key, n: usize) -> Key {
    (n..LINKS).fold(hash("game-liar-first", &[own]), |k, _| before(&k))
}

/// What lies under a cup. `own` is the next link of whoever has the dice, and `theirs` the one that the other side told last.
fn roll(own: &Key, theirs: &Key, count: u8) -> Vec<u8> {
    // 252 is the largest multiple of six in a byte, so every face is as likely as the others.
    let bytes = (0u8..).flat_map(|n| hash("game-liar-dice", &[&own[..], &theirs[..], &[n]]));
    bytes.filter(|b| *b < 252).map(|b| b % 6 + 1).take(count.into()).collect()
}

impl Liar {
    fn over(&self) -> bool {
        self.left.contains(&0)
    }

    /// How many links each has told while the bids of this round are made.
    fn told(&self) -> usize {
        usize::from(2 * DICE - self.left[0] - self.left[1]) + 2
    }

    /// Links are told before the first round, and whenever the cups are lifted.
    fn opens(&self) -> bool {
        self.called || self.links.iter().any(|l| l.len() < 2)
    }

    /// How many links each has to have told now. Before the first round nobody goes on until both are bound.
    fn due(&self) -> usize {
        match self.called {
            true => self.told() + 1,
            false if self.links.iter().any(|l| l.is_empty()) => 1,
            false => self.told(),
        }
    }

    fn lift(&mut self) {
        let (Some(bid), n) = (self.bids.last().copied(), self.told()) else { return };
        let dice = [0, 1].map(|p| roll(&self.links[p][n], &self.links[1 - p][n - 1], self.left[p]));
        let count = dice.iter().flatten().filter(|d| **d == bid.face || **d == 1).count() as u8;
        // If there are as many as somebody said, whoever didn't believe it was wrong.
        let lost = if count >= bid.count { 1 - bid.who } else { bid.who };
        self.left[lost] -= 1;
        self.last = Some(Shown { dice, bid, count, lost });
        self.bids.clear();
        (self.called, self.turn) = (false, lost);
    }
}

impl Rules for Liar {
    fn awaits(&self) -> [bool; 2] {
        std::array::from_fn(|p| match () {
            () if self.over() => false,
            () if self.opens() => self.links[p].len() < self.due(),
            () => p == self.turn,
        })
    }

    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        if self.opens() {
            let Ok(link) = Key::try_from(m) else { return false };
            if self.links[who].last().is_some_and(|l| before(&link) != *l) {
                return false;
            }
            self.links[who].push(link);
            if self.called && self.links.iter().all(|l| l.len() == self.due()) {
                self.lift();
            }
            return true;
        }
        let last = self.bids.last();
        if *m == LIAR {
            self.called = last.is_some();
            return self.called;
        }
        let [count, face] = *m else { return false };
        let more = last.is_none_or(|b| (count, face) > (b.count, b.face));
        let good = (1..=self.left[0] + self.left[1]).contains(&count) && (2..=6).contains(&face) && more;
        if good {
            self.bids.push(Bid { count, face, who });
            self.turn = 1 - who;
        }
        good
    }

    fn end(&self) -> Option<End> {
        self.over().then_some(End { won: Some(usize::from(self.left[0] == 0)), why: "dice" })
    }

    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        (self.opens() && self.awaits()[who]).then(|| link(own, self.links[who].len()).to_vec())
    }

    fn view(&self, me: usize, own: &Key) -> View {
        let phase = match () {
            () if self.over() => "over",
            () if self.called => "show",
            () if self.opens() => "mix",
            () => "bid",
        };
        let bid = |b: &Bid| format!("{}-{}-{}", b.count, b.face, u8::from(b.who == me));
        let mut v = vec![
            ("phase", phase.into()),
            ("left", list([self.left[me], self.left[1 - me]])),
            ("bids", list(self.bids.iter().map(bid))),
            ("round", (self.told() - 1).to_string()),
        ];
        if matches!(phase, "bid" | "show") {
            let n = self.told();
            v.push(("mine", list(roll(&link(own, n), &self.links[1 - me][n - 1], self.left[me]))));
        }
        if let Some(l) = &self.last {
            v.push(("was", bid(&l.bid)));
            v.push(("was_mine", list(&l.dice[me])));
            v.push(("was_theirs", list(&l.dice[1 - me])));
            v.push(("was_count", l.count.to_string()));
            v.push(("was_lost", u8::from(l.lost == me).to_string()));
        }
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: [Key; 2] = [[1; 32], [2; 32]];

    fn answers(g: &mut Liar) {
        while let Some((p, m)) = (0..2).find_map(|p| Some((p, g.answer(p, &OWN[p])?))) {
            assert!(g.play(p, &m));
        }
    }

    fn see(g: &Liar, who: usize, what: &str) -> String {
        g.view(who, &OWN[who]).into_iter().find(|(k, _)| *k == what).map_or_else(String::new, |(_, v)| v)
    }

    fn dice(g: &Liar, who: usize) -> Vec<u8> {
        see(g, who, "mine").split(' ').map(|d| d.parse().unwrap()).collect()
    }

    #[test]
    fn bidding_and_calling() {
        let mut g = Liar::default();
        assert!(!g.play(0, &[1, 2]), "the dice aren't there yet");
        answers(&mut g);
        assert_eq!(g.awaits(), [true, false]);
        for bad in [&[0][..], &[], &[1], &[0, 3], &[1, 1], &[1, 7], &[11, 2], &[1, 2, 3], &[9; 32]] {
            assert!(!g.play(0, bad), "{bad:?}");
        }
        assert!(g.play(0, &[2, 4]) && g.awaits() == [false, true]);
        assert!(!g.play(1, &[2, 4]) && !g.play(1, &[2, 3]) && !g.play(1, &[1, 6]));
        assert!(g.play(1, &[2, 5]) && g.play(0, &[3, 2]));
        let all = [dice(&g, 0), dice(&g, 1)];
        assert!(all.iter().all(|d| d.len() == 5 && d.iter().all(|d| (1..=6).contains(d))));
        assert!(g.play(1, &LIAR) && see(&g, 0, "phase") == "show" && see(&g, 0, "was_theirs").is_empty());
        answers(&mut g);
        let last = g.last.clone().unwrap();
        assert_eq!(last.dice, all, "what is shown is what each had seen");
        let count = all.iter().flatten().filter(|d| [1, 2].contains(*d)).count();
        assert_eq!((usize::from(last.count), last.lost), (count, usize::from(count >= 3)));
        // Whoever lost has one die less and begins.
        assert_eq!((g.left[last.lost], g.left[1 - last.lost], g.turn), (4, 5, last.lost));
        assert_eq!(dice(&g, last.lost).len(), 4);
    }

    #[test]
    fn to_the_last_die() {
        for lie in [false, true] {
            let mut g = Liar::default();
            let mut rounds = 0;
            while g.end().is_none() {
                answers(&mut g);
                let who = g.turn;
                let bid = if lie { [g.left[0] + g.left[1], 6] } else { [1, 6] };
                assert!(g.play(who, &bid) && g.play(1 - who, &LIAR));
                answers(&mut g);
                rounds += 1;
            }
            assert!((5..=9).contains(&rounds) && g.awaits() == [false; 2]);
            assert_eq!(g.end().unwrap().won, Some(usize::from(g.left[0] == 0)));
            assert!(g.links.iter().all(|l| l.len() == rounds + 2 && l.len() <= LINKS));
            assert_eq!(see(&g, 0, "phase"), "over");
        }
    }

    #[test]
    fn nobody_can_steer() {
        let mut g = Liar::default();
        // Both have to be bound before anybody tells a link.
        let end = [0, 1].map(|p| g.answer(p, &OWN[p]).unwrap());
        assert!(g.play(0, &end[0]) && g.awaits() == [false, true] && g.answer(0, &OWN[0]).is_none());
        assert!(g.play(1, &end[1]) && g.awaits() == [true; 2]);
        // A link of another chain, or a wrong one of this chain.
        for bad in [link(&[9; 32], 1), link(&OWN[0], 0), link(&OWN[0], 2), [0; 32]] {
            assert!(!g.play(0, &bad));
        }
        answers(&mut g);
        // The link that the dice of a round come from isn't known to the other side during it.
        for (told, own) in g.links.iter().zip(&OWN) {
            assert!(!told.contains(&link(own, 2)));
        }
        assert!(g.play(0, &[1, 6]) && g.play(1, &LIAR) && !g.play(0, &link(&[9; 32], 2)));
        // And with the same chain the dice are others when the other side tells something else.
        let with = |n: u8| roll(&link(&OWN[0], 2), &[n; 32], 5);
        assert!((0..20).any(|n| with(n) != with(20)));
    }

    #[test]
    fn the_dice_are_fair() {
        let mut n = [0usize; 7];
        for i in 0..6000u32 {
            roll(&hash("test", &[&i.to_be_bytes()]), &[7; 32], 5).iter().for_each(|d| n[usize::from(*d)] += 1);
        }
        // 5000 of each, give or take five standard deviations.
        assert!(n[0] == 0 && n[1..].iter().all(|n| (4677..5323).contains(n)), "{n:?}");
    }
}
