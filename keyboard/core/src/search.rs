//! Finds the words that a row of touches can stand for.
//!
//! The touches go through the tree of words together, a step for each, and the few hundred best places in the tree are kept. A touch can
//! be a letter nearby, one too many, or one of two that came in the wrong order. A letter can be missing, and so can the space between two
//! words. Every such thing has a cost, and what is likely to be written has less of it. Nothing is ever decided before the word is over, so
//! that a wrong first letter is as easy to repair as a wrong last one. Each new touch only needs one more step.

use crate::own::{Own, OWN};
use crate::touch::{Costs, SPACE};
use crate::words::{Before, Words, NONE};

/// The costs of what can go wrong, and how much the language counts. `measure tune` found them with the sentences in dev.txt.
#[derive(Clone, Debug)]
pub struct Costing {
    /// how much the language counts against where the fingers were
    pub language: f32,
    /// a touch that means nothing
    pub extra: f32,
    /// the same key hit twice by accident
    pub twice: f32,
    /// a letter that was left out
    pub missing: f32,
    /// one of two equal letters that was left out
    pub missing_twin: f32,
    /// two letters in the wrong order
    pub swapped: f32,
    /// another vowel, which is how most words are spelled wrong
    pub vowel: f32,
    /// a space that was left out
    pub joined: f32,
    /// an apostrophe, hyphen or accent that was left out
    pub mark: f32,
    /// a word that nobody knows, and each of its letters
    pub unknown: f32,
    pub unknown_letter: f32,
    /// how much better something else has to be than what was typed, if that is a word and if it isn't
    pub sure_word: f32,
    pub sure: f32,
    /// and more of it for each letter that a word has less than five
    pub short: f32,
    /// how much what usually comes next counts when a single letter is shown
    pub lean: f32,
}

impl Default for Costing {
    fn default() -> Self {
        Costing {
            language: 0.59,
            extra: 6.75,
            twice: 3.4,
            missing: 4.4,
            missing_twin: 2.25,
            swapped: 4.6,
            vowel: 5.87,
            joined: 6.0,
            mark: 1.0,
            unknown: 5.8,
            unknown_letter: 0.45,
            sure_word: 1.9,
            sure: 1.35,
            short: 0.4,
            lean: 0.91,
        }
    }
}

const KEEP: usize = 220;
const WINDOW: f32 = 15.0;
const TABLE: usize = 4096;
const NOBODY: u8 = 255;

/// A place in the tree that some touches lead to.
#[derive(Clone, Copy, Debug)]
pub struct Place {
    pub node: u32,
    pub cost: f32,
    /// with what is to be expected from the language
    hope: f32,
    /// the word before the space that is missing, or `NONE`
    pub first: u32,
    /// a letter that has to come now, because it was swapped with the one before
    owed: u8,
    letter: u8,
    /// a letter was left out right here
    gap: bool,
}

pub struct Search<'w> {
    pub words: &'w Words<'w>,
    pub costing: Costing,
    /// the best places after each touch, the first before any
    steps: Vec<Vec<Place>>,
    free: Vec<Vec<Place>>,
    pub touches: Vec<Costs>,
    pub before: Before,
    pub one: u32,
    next: Vec<Place>,
    table: Vec<u32>,
}

/// A word that was found, or two.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Found {
    pub word: u32,
    pub first: u32,
    pub cost: f32,
    /// it goes on after what was typed
    pub longer: bool,
}

fn vowel(l: u8) -> bool {
    matches!(l, 0 | 4 | 8 | 14 | 20)
}

impl<'w> Search<'w> {
    pub fn new(words: &'w Words<'w>, costing: Costing) -> Self {
        let mut s = Search {
            words,
            costing,
            steps: vec![],
            free: vec![],
            touches: Vec::with_capacity(64),
            before: Before::default(),
            one: words.start(),
            next: Vec::with_capacity(8192),
            table: vec![NONE; TABLE],
        };
        s.begin(words.start(), words.start());
        s
    }

    /// A new word begins after these two.
    pub fn begin(&mut self, two: u32, one: u32) {
        let id = |w: u32| if w & OWN != 0 { self.words.unknown() } else { w };
        self.before = self.words.before(id(two), id(one));
        self.one = one;
        self.clear();
    }

    pub fn clear(&mut self) {
        self.touches.clear();
        self.free.append(&mut self.steps);
        let mut first = self.free.pop().unwrap_or_default();
        first.clear();
        for node in [0, OWN] {
            first.push(Place { node, cost: 0.0, hope: 0.0, first: NONE, owed: NOBODY, letter: 31, gap: false });
        }
        self.steps.push(first);
    }

    pub fn len(&self) -> usize {
        self.touches.len()
    }

    pub fn is_empty(&self) -> bool {
        self.touches.is_empty()
    }

    pub fn back(&mut self) {
        if self.touches.pop().is_some() {
            self.free.extend(self.steps.pop());
        }
    }

    pub fn word_cost(&self, own: &Own, id: u32) -> f32 {
        let all = if id & OWN != 0 { 25.0 } else { self.words.cost(&self.before, id) };
        own.mix(self.one, id, all)
    }

    fn pair_cost(&self, own: &Own, first: u32, id: u32) -> f32 {
        let w = |x: u32| if x & OWN != 0 { self.words.unknown() } else { x };
        let all = if id & OWN != 0 { 25.0 } else { self.words.cost(&self.words.before(w(self.one), w(first)), id) };
        own.mix(first, id, all)
    }

    fn best(&self, own: &Own, node: u32) -> f32 {
        if node & OWN != 0 {
            own.best(node)
        } else {
            self.words.best(node)
        }
    }

    fn children(&self, own: &Own, node: u32, mut each: impl FnMut(u32, u8)) {
        if node & OWN != 0 {
            own.children(node).for_each(|(n, l)| each(n, l));
        } else {
            self.words.children(node).for_each(|n| each(n, self.words.letter(n)));
        }
    }

    /// The likeliest word that ends at this place, with its cost.
    fn ends(&self, own: &Own, node: u32) -> Option<(u32, f32)> {
        let mut best = None;
        let mut see = |id: u32| {
            if !(id & OWN == 0 && self.words.hushed(id)) {
                let c = self.word_cost(own, id);
                if best.is_none_or(|b: (u32, f32)| c < b.1) {
                    best = Some((id, c));
                }
            }
        };
        if node & OWN != 0 {
            own.at(node).iter().filter(|w| own.known(**w)).for_each(|w| see(*w));
        } else {
            self.words.at(node).for_each(see);
        }
        best
    }

    /// Leaves the best way to each place, and of those the best places. The first `from` have been through this already.
    fn sift(&mut self, own: &Own, next: &mut Vec<Place>, from: usize) {
        self.table.fill(NONE);
        let mut n = 0;
        for i in 0..next.len() {
            let mut p = next[i];
            let hash = p.node.wrapping_mul(0x9e3779b1)
                ^ p.first.wrapping_mul(0x85ebca6b)
                ^ (p.owed as u32) << 7
                ^ p.gap as u32;
            let mut at = (hash ^ hash >> 15) as usize % TABLE;
            let mut tries = 0;
            loop {
                let j = self.table[at];
                if j == NONE || tries > 24 {
                    if i >= from {
                        // What a word costs at least. It counts half, since what stands before can make a rare word likely.
                        p.hope = p.cost + 0.55 * self.costing.language * self.best(own, p.node);
                    }
                    self.table[at] = n as u32;
                    next[n] = p;
                    n += 1;
                    break;
                }
                let q = &mut next[j as usize];
                if (q.node, q.first, q.owed, q.gap) == (p.node, p.first, p.owed, p.gap) {
                    if p.cost < q.cost {
                        q.hope -= q.cost - p.cost;
                        q.cost = p.cost;
                        q.letter = p.letter;
                    }
                    break;
                }
                at = (at + 1) % TABLE;
                tries += 1;
            }
        }
        next.truncate(n);
        if next.len() > KEEP {
            next.select_nth_unstable_by(KEEP, |a, b| a.hope.total_cmp(&b.hope));
            next.truncate(KEEP);
        }
    }

    pub fn touch(&mut self, own: &Own, costs: Costs) {
        let c = self.costing.clone();
        let mut next = std::mem::take(&mut self.next);
        next.clear();
        let last = self.steps.last().unwrap();
        let least = last.iter().map(|p| p.hope).fold(f32::MAX, f32::min);
        let twice = self.touches.last().is_some_and(|before| (0..SPACE).any(|l| costs[l] < 0.4 && before[l] < 0.4));
        let extra = if twice { c.twice } else { c.extra };
        let cost_of = |l: u8, meant: f32| {
            // Somebody who writes another vowel didn't miss the key.
            if vowel(l) && (0..5).any(|v| costs[[0, 4, 8, 14, 20][v]] < 0.7) {
                meant.min(c.vowel)
            } else {
                meant
            }
        };
        for p in last {
            if p.hope > least + WINDOW {
                continue;
            }
            if p.owed != NOBODY {
                next.push(Place { cost: p.cost + costs[p.owed as usize], owed: NOBODY, letter: p.owed, ..*p });
                continue;
            }
            if !p.gap && !self.touches.is_empty() {
                next.push(Place { cost: p.cost + extra, ..*p });
            }
            self.children(own, p.node, |n, l| {
                next.push(Place { node: n, cost: p.cost + cost_of(l, costs[l as usize]), letter: l, gap: false, ..*p });
                if !p.gap {
                    self.children(own, n, |n2, l2| {
                        if costs[l2 as usize] < 2.0 && l2 != l {
                            let cost = p.cost + costs[l2 as usize] + c.swapped;
                            next.push(Place { node: n2, cost, owed: l, letter: l2, gap: false, ..*p });
                        }
                    });
                }
            });
            // This touch was the space between two words.
            if p.first == NONE && !p.gap && !self.touches.is_empty() && costs[SPACE] < 5.0 {
                if let Some((w, cost)) = self.ends(own, p.node) {
                    let cost = p.cost + costs[SPACE] + 1.0 + c.language * cost;
                    for node in [0, OWN] {
                        next.push(Place { node, cost, hope: 0.0, first: w, owed: NOBODY, letter: 31, gap: false });
                    }
                }
            }
        }
        self.sift(own, &mut next, 0);
        // Letters and spaces that were left out before the next touch, only where something good leads to
        let least = next.iter().map(|p| p.hope).fold(f32::MAX, f32::min);
        let kept = next.len();
        for i in 0..kept {
            let p = next[i];
            if p.owed != NOBODY || p.gap || p.hope > least + WINDOW - c.missing_twin {
                continue;
            }
            self.children(own, p.node, |n, l| {
                let cost = p.cost + if l == p.letter { c.missing_twin } else { c.missing };
                next.push(Place { node: n, cost, letter: l, gap: true, ..p });
            });
            if p.first == NONE && !self.touches.is_empty() {
                if let Some((w, cost)) = self.ends(own, p.node) {
                    let cost = p.cost + c.joined + c.language * cost;
                    for node in [0, OWN] {
                        next.push(Place { node, cost, hope: 0.0, first: w, owed: NOBODY, letter: 31, gap: true });
                    }
                }
            }
        }
        self.sift(own, &mut next, kept);
        let mut step = self.free.pop().unwrap_or_default();
        step.clear();
        step.extend_from_slice(&next);
        self.steps.push(step);
        self.touches.push(costs);
        self.next = next;
    }

    /// The words that end here, the best first. `marked` says that an apostrophe or the like was typed.
    pub fn found(&self, own: &Own, marked: bool, out: &mut Vec<Found>) {
        out.clear();
        let c = &self.costing;
        for p in self.steps.last().unwrap() {
            if p.owed != NOBODY || p.node & !OWN == 0 || out.len() > 400 {
                continue;
            }
            let mut see = |id: u32, text: &str| {
                let has = text.bytes().any(|b| !b.is_ascii_alphabetic());
                let mark = if has == marked {
                    0.0
                } else if marked {
                    4.0
                } else {
                    c.mark
                };
                let l = if p.first == NONE { self.word_cost(own, id) } else { self.pair_cost(own, p.first, id) };
                let cost = p.cost + mark + c.language * l;
                match out.iter_mut().find(|f| f.word == id && f.first == p.first) {
                    Some(f) => f.cost = f.cost.min(cost),
                    None => out.push(Found { word: id, first: p.first, cost, longer: false }),
                }
            };
            if p.node & OWN != 0 {
                own.at(p.node).iter().filter(|w| own.known(**w)).for_each(|w| see(*w, own.text(*w)));
            } else {
                self.words.at(p.node).filter(|w| !self.words.hushed(*w)).for_each(|w| see(w, self.words.text(w)));
            }
        }
        out.sort_by(|a, b| a.cost.total_cmp(&b.cost));
    }

    /// Words that go on from here.
    pub fn longer(&self, own: &Own, out: &mut Vec<Found>) {
        let c = &self.costing;
        let step = self.steps.last().unwrap();
        let mut from: Vec<&Place> =
            step.iter().filter(|p| p.owed == NOBODY && p.first == NONE && !p.gap && p.node & !OWN != 0).collect();
        from.sort_by(|a, b| a.hope.total_cmp(&b.hope));
        from.truncate(6);
        // Whatever is not the word itself: the letters still to come make it a little less likely than one that is finished.
        let add = |out: &mut Vec<Found>, id: u32, cost: f32| {
            let cost = cost + 1.5;
            match out.iter_mut().find(|f| f.word == id && f.first == NONE) {
                // It was found already as a word with letters left out, but somebody who isn't done yet has left out nothing.
                Some(f) if f.cost > cost => (f.cost, f.longer) = (cost, true),
                Some(_) => {}
                None => out.push(Found { word: id, first: NONE, cost, longer: true }),
            }
        };
        let mut open: Vec<(f32, u32)> = vec![];
        for p in &from {
            open.clear();
            open.push((0.0, p.node));
            let (mut steps, mut got) = (0, 0);
            while let Some(i) = (0..open.len()).min_by(|a, b| open[*a].0.total_cmp(&open[*b].0)) {
                let (_, node) = open.swap_remove(i);
                steps += 1;
                if steps > 40 || got >= 4 {
                    break;
                }
                if node != p.node {
                    if let Some((w, cost)) = self.ends(own, node) {
                        add(out, w, p.cost + c.language * cost);
                        got += 1;
                    }
                }
                self.children(own, node, |n, _| open.push((self.best(own, n), n)));
            }
        }
        // And those that usually come after the word before, if they begin like this.
        let len = self.touches.len();
        let mut likely: Vec<(u32, f32)> = self.words.next(&self.before).filter(|w| !self.words.hushed(w.0)).collect();
        if likely.len() > 400 {
            likely.select_nth_unstable_by(400, |a, b| a.1.total_cmp(&b.1));
            likely.truncate(400);
        }
        let own_next: Vec<u32> = own.next(self.one).collect();
        for id in likely.iter().map(|l| l.0).chain(own_next) {
            let text = if id & OWN != 0 {
                own.text(id)
            } else if id < self.words.len() {
                self.words.text(id)
            } else {
                continue;
            };
            let mut node = id & OWN;
            let (mut n, mut all) = (0, 0);
            for l in text.chars().filter_map(crate::words::fold) {
                all += 1;
                if n < len {
                    let mut to = NONE;
                    self.children(own, node, |c, k| {
                        if k == l {
                            to = c
                        }
                    });
                    if to == NONE {
                        break;
                    }
                    (node, n) = (to, n + 1);
                }
            }
            if all <= len {
                continue;
            }
            if let Some(p) = from.iter().find(|p| p.node == node) {
                add(out, id, p.cost + c.language * self.word_cost(own, id));
            }
        }
        out.sort_by(|a, b| a.cost.total_cmp(&b.cost));
    }
}
