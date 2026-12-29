//! The word that is being written, what is offered for it, and what a space makes of it.
//!
//! The app says where the finger came down and gets the letter back at once. What is offered, and what will be put in the place of the
//! word when it is over, are worked out from all of its touches.

use crate::glide::{Glide, Point};
use crate::own::{Own, OWN};
use crate::search::{Costing, Found, Search};
use crate::touch::{Aim, Costs, Keys, FAR, LETTERS, SPACE};
use crate::words::{fold, fold_all, silent, Words, NONE, SEED};

/// This many words in a row that a key can be written down with, and none of them is learned.
const SEEDS: usize = 4;
/// Or this many among the last twelve.
const SEEDS_OF_12: usize = 7;

#[derive(Clone, Copy, Debug)]
struct Item {
    c: char,
    /// where the finger came down, if it wasn't chosen in another way
    at: Option<(f32, f32)>,
}

/// Something that is offered.
#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub text: String,
    pub word: u32,
    /// the word before the space, if there are two
    pub first: u32,
}

/// How much is corrected by itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Correct {
    Never,
    /// only what is nearly sure
    Careful,
    Normal,
}

struct Done {
    text: String,
    word: u32,
    one: u32,
    touches: Vec<(u8, f32, f32)>,
    kept: bool,
}

/// A correction that one step back can undo.
pub struct Undo {
    pub typed: String,
    pub put: String,
    items: Vec<Item>,
    two: u32,
    one: u32,
}

pub struct Board<'w> {
    pub words: &'w Words<'w>,
    pub own: Own,
    search: Search<'w>,
    keys: Keys,
    aim: Aim,
    items: Vec<Item>,
    glided: Vec<Choice>,
    glide: Glide,
    two: u32,
    one: u32,
    /// It stands right after something that isn't a space, as in an address, and is nobody's word.
    glued: bool,
    pub correct: Correct,
    pub learn: bool,
    /// What is offered now, the likeliest first, and never what was typed itself.
    pub choices: Vec<Choice>,
    /// What a space puts in the place of what was typed.
    pub auto: Option<usize>,
    /// What was typed is a word.
    pub fine: bool,
    pub undo: Option<Undo>,
    /// Words that aren't learned yet, and whether each of the last ones could be a word of a key.
    waiting: Vec<Done>,
    recent: Vec<bool>,
    /// What was put back after a correction. It is left alone at once, long before it is learned.
    wanted: Vec<String>,
    found: Vec<Found>,
}

fn upper(c: char) -> bool {
    c.is_uppercase()
}

/// The case that was typed, on another word.
fn dress(word: &str, first: bool, all: bool) -> String {
    if all {
        return word.to_uppercase();
    }
    let mut c = word.chars();
    match c.next() {
        Some(f) if first => f.to_uppercase().chain(c).collect(),
        _ => word.into(),
    }
}

impl<'w> Board<'w> {
    pub fn new(words: &'w Words<'w>, own: Own) -> Self {
        let keys = Keys::qwerty();
        Board {
            words,
            search: Search::new(words, Costing::default()),
            aim: own.hand.aim(&keys),
            own,
            keys,
            items: vec![],
            glided: vec![],
            glide: Glide::default(),
            two: words.start(),
            one: words.start(),
            glued: false,
            correct: Correct::Normal,
            learn: true,
            choices: vec![],
            auto: None,
            fine: false,
            undo: None,
            waiting: vec![],
            recent: vec![],
            wanted: vec![],
            found: vec![],
        }
    }

    pub fn costing(&mut self) -> &mut Costing {
        &mut self.search.costing
    }

    pub fn gliding(&mut self) -> &mut Glide {
        &mut self.glide
    }

    /// The keys are somewhere else, for example because the phone was turned.
    pub fn keys(&mut self, keys: Keys) {
        self.aim = self.own.hand.aim(&keys);
        self.keys = keys;
    }

    /// After the hand has learned something, or was replaced.
    pub fn aim_again(&mut self) {
        self.aim = self.own.hand.aim(&self.keys);
    }

    fn id(&self, t: &str, first: bool) -> u32 {
        if t.starts_with(|c: char| c.is_ascii_digit()) {
            return self.words.number();
        }
        let small = || self.words.exact(&t.to_lowercase());
        let w = if first { small().or_else(|| self.words.exact(t)) } else { self.words.exact(t).or_else(small) };
        w.or_else(|| self.own.exact(t))
            .or_else(|| self.words.exact(&dress(t, true, false)))
            .unwrap_or(self.words.unknown())
    }

    /// The person writes here now. `text` is what stands before, at least the last few words of it. No word is open after this.
    pub fn start(&mut self, text: &str) {
        self.items.clear();
        self.glided.clear();
        self.choices.clear();
        self.auto = None;
        let begin = self.words.start();
        let (mut two, mut one, mut first) = (begin, begin, true);
        let tail = text.char_indices().rev().nth(120).map_or(text, |(i, _)| &text[i..]);
        for t in tail.split_inclusive(char::is_whitespace) {
            let w = t.trim_matches(|c: char| !c.is_alphanumeric());
            if !w.is_empty() {
                (two, one, first) = (one, self.id(w, first), false);
            }
            if t.contains('\n') || t.trim_end().ends_with(['.', '!', '?', ':']) {
                (two, one, first) = (begin, begin, true);
            }
        }
        (self.two, self.one) = (two, one);
        self.glued = text.chars().next_back().is_some_and(|c| {
            !c.is_whitespace()
                && !matches!(c, '(' | '[' | '{' | '"' | '\'' | '“' | '‘' | '¿' | '¡' | '-' | '–' | '—' | '…')
        });
        self.search.begin(two, one);
    }

    /// Goes on with a word that stands there already.
    pub fn resume(&mut self, word: &str) {
        self.items.clear();
        self.glided.clear();
        self.undo = None;
        self.search.clear();
        for c in word.chars() {
            self.add(c);
        }
    }

    pub fn open(&self) -> bool {
        !self.items.is_empty() || !self.glided.is_empty()
    }

    pub fn typed(&self) -> String {
        match self.glided.first() {
            Some(g) => g.text.clone(),
            None => self.items.iter().map(|i| i.c).collect(),
        }
    }

    fn exactly(&self, l: u8) -> Costs {
        let (x, y) = self.aim.middle(l);
        let mut c = self.aim.costs(&self.keys, x, y);
        c[SPACE] = FAR;
        c
    }

    /// A finger came down among the letters. Returns the one that is shown for it.
    pub fn tap(&mut self, x: f32, y: f32, up: bool) -> char {
        self.settle_glide();
        self.undo = None;
        let costs = self.aim.costs(&self.keys, x, y);
        let drawn = self.keys.nearest(x, y);
        let (kx, ky) = self.keys.at[drawn as usize];
        let mut l = drawn;
        // The middle of a key always gives its letter, so that anything can be written. Towards the edges it leans to what makes sense.
        if (x - kx).abs() > 0.22 || (y - ky).abs() > 0.28 {
            let folded: Vec<u8> = self.items.iter().filter_map(|i| fold(i.c)).collect();
            let node = self.words.walk(&folded);
            let own = self.own.walk(&folded);
            let lean = self.search.costing.lean;
            let all = node.map(|n| self.words.mass(n));
            let price = |k: u8| {
                let word = match (node, all) {
                    (Some(n), Some(all)) => {
                        self.words.child(n, k).map_or(6.0, |c| (self.words.mass(c) - all).clamp(0.0, 6.0))
                    }
                    _ => 6.0,
                };
                let mine = own.is_some_and(|n| self.own.children(n).any(|c| c.1 == k));
                costs[k as usize] + lean * if mine { word.min(3.0) } else { word }
            };
            l = (0..LETTERS as u8).min_by(|a, b| price(*a).total_cmp(&price(*b))).unwrap();
        }
        let c = (b'a' + l) as char;
        let c = if up { c.to_ascii_uppercase() } else { c };
        self.items.push(Item { c, at: Some((x, y)) });
        self.search.touch(&self.own, costs);
        c
    }

    /// Something that was chosen and not hit: an accent, an apostrophe, a digit.
    pub fn add(&mut self, c: char) {
        self.settle_glide();
        self.items.push(Item { c, at: None });
        if let Some(l) = fold(c) {
            let costs = self.exactly(l);
            self.search.touch(&self.own, costs);
        }
    }

    /// The last letter becomes another one, since the finger stayed on its key and chose it there, or slid over to its neighbor.
    pub fn change(&mut self, c: char) {
        self.back();
        self.add(c);
    }

    /// The finger slid on. The last letter is the one that is under it now.
    pub fn slide(&mut self, x: f32, y: f32) -> char {
        let up = self.items.last().is_some_and(|i| upper(i.c));
        self.back();
        self.tap(x, y, up)
    }

    /// Takes the last letter away. False if there was none.
    pub fn back(&mut self) -> bool {
        self.settle_glide();
        let Some(i) = self.items.pop() else { return false };
        if fold(i.c).is_some() {
            self.search.back();
        }
        true
    }

    /// A word that was glided over becomes one like any other when somebody goes on with letters.
    fn settle_glide(&mut self) {
        if let Some(g) = self.glided.first() {
            let t = g.text.clone();
            self.glided.clear();
            self.resume(&t);
        }
    }

    pub fn glided(&self) -> bool {
        !self.glided.is_empty()
    }

    fn text_of(&self, id: u32) -> &str {
        if id & OWN != 0 {
            self.own.text(id)
        } else {
            self.words.text(id)
        }
    }

    fn choice(&self, f: &Found, first: bool, all: bool) -> Choice {
        let word = self.text_of(f.word);
        let text = if f.first == NONE {
            dress(word, first, all)
        } else {
            format!("{} {}", dress(self.text_of(f.first), first, all), dress(word, false, all))
        };
        Choice { text, word: f.word, first: f.first }
    }

    /// Works out what to offer for what was typed so far.
    pub fn look(&mut self) {
        if !self.glided.is_empty() {
            self.choices = self.glided[1..].to_vec();
            (self.auto, self.fine) = (None, true);
            return;
        }
        self.choices.clear();
        self.auto = None;
        self.fine = true;
        if self.items.is_empty() {
            self.next();
            return;
        }
        let typed = self.typed();
        let folded = fold_all(&typed);
        let letters = folded.len();
        let strange = self.glued || typed.chars().any(|c| fold(c).is_none() && !silent(c));
        if strange || letters == 0 || letters > 40 {
            return;
        }
        let ups = typed.chars().filter(|c| upper(*c)).count();
        let first = typed.chars().next().is_some_and(upper);
        let all = ups > 1 && ups == typed.chars().filter(|c| c.is_alphabetic()).count();
        let mixed = ups > 1 && !all || ups == 1 && !first;

        let c = self.search.costing.clone();
        let mut found = std::mem::take(&mut self.found);
        self.search.found(&self.own, typed.contains(silent), &mut found);

        // What was typed, as it stands there
        let where_typed: f32 = folded.iter().zip(&self.search.touches).map(|(l, t)| t[*l as usize]).sum();
        let low = typed.to_lowercase();
        let same = |t: &str| t == typed || t == low || t.to_lowercase() == low;
        let mut word = None;
        let mut hushed = false;
        self.fine = false;
        if let Some(n) = self.words.walk(&folded) {
            for w in self.words.at(n) {
                if same(self.words.text(w)) {
                    // `polish` and `Polish`: the likelier one, unless it was typed large
                    let cost = self.search.word_cost(&self.own, w);
                    if word.is_none_or(|b: (u32, f32)| cost < b.1) {
                        word = Some((w, cost));
                    }
                    hushed |= self.words.hushed(w);
                    // `iw` isn't typed as a word only because there is an `IW`.
                    self.fine |= !self.words.text(w).chars().skip(1).any(upper) || self.words.text(w) == typed;
                }
            }
        }
        if let Some(w) = self.own.exact(&typed) {
            if self.own.known(w) {
                word = word.or(Some((w, self.search.word_cost(&self.own, w))));
            }
        }
        let kept = self.wanted.contains(&low) || self.own.exact(&typed).is_some_and(|w| self.own.known(w));
        self.fine |= kept;
        let mine = where_typed
            + match word {
                Some((_, l)) => c.language * l,
                None => c.unknown + c.unknown_letter * self.words.spelled(&folded),
            };
        let fix = if word.is_some_and(|w| w.0 & OWN != 0) || kept {
            None
        } else {
            self.words.fixes().find(|f| f.0 == low).map(|f| f.1)
        };

        let enough = found.len().min(12);
        for f in &found[..enough] {
            let ch = self.choice(f, first, all);
            if ch.text != typed && !self.choices.iter().any(|o| o.text == ch.text) {
                self.choices.push(ch);
            }
        }
        // How sure it has to be: more for something that is a word itself, and for a very short one.
        let sure = if self.fine { c.sure_word } else { c.sure } + c.short * 5usize.saturating_sub(letters) as f32;
        let sure = if self.correct == Correct::Careful { sure + 3.0 } else { sure };
        let best = found.iter().take(enough).find(|f| {
            let ch = self.choice(f, first, all);
            ch.text != typed
        });
        let may = self.correct != Correct::Never && !mixed && !hushed && !kept;
        if let Some(b) = best {
            let ch = self.choice(b, first, all);
            let only_case = ch.text.to_lowercase() == low;
            let one_letter = letters == 1 && !only_case;
            // A word in capitals is mostly a short form that somebody means.
            let loud = all && (word.is_some() || letters <= 5);
            let good = if only_case { word.is_none_or(|w| w.0 == b.word) } else { mine - b.cost > sure };
            if may && good && !one_letter && !loud {
                self.auto = self.choices.iter().position(|o| *o == ch);
            }
        }
        if let (Some(to), true) = (fix, may) {
            let (a, b) = to.split_once(' ').map_or((None, to), |(a, b)| (Some(a), b));
            let first_id = a.map_or(NONE, |a| self.id(a, false));
            let ch = Choice { text: dress(to, first, all && letters > 1), word: self.id(b, false), first: first_id };
            self.choices.retain(|o| o.text != ch.text);
            self.choices.insert(0, ch);
            self.auto = Some(0);
        }
        if let Some(a) = self.auto {
            let c = self.choices.remove(a);
            self.choices.insert(0, c);
            self.auto = Some(0);
        }
        if self.choices.len() < 3 || letters > 1 {
            let mut more = std::mem::take(&mut found);
            more.truncate(enough);
            self.search.longer(&self.own, &mut more);
            let long: Vec<Choice> =
                more.iter().filter(|f| f.longer).take(3).map(|f| self.choice(f, first, all)).collect();
            // Another word of the same length has to be likely to stand before one that goes on.
            let near = |t: &Choice| found_cost(&more, t).is_some_and(|x| x < mine + 1.0);
            let keep = self.auto.is_some() as usize;
            let mut at = keep;
            while at < self.choices.len() && at < 2 && near(&self.choices[at]) {
                at += 1;
            }
            for l in long {
                if let Some(i) = self.choices.iter().position(|o| o.text == l.text) {
                    if i < at {
                        continue;
                    }
                    self.choices.remove(i);
                }
                if l.text != typed {
                    self.choices.insert(at.min(self.choices.len()), l);
                    at += 1;
                }
            }
            found = more;
        }
        self.choices.truncate(8);
        self.found = found;
    }

    /// What may come after the last word.
    fn next(&mut self) {
        let mut top: Vec<(u32, f32)> = vec![];
        let begin = self.one == self.words.start();
        let own: Vec<u32> = self.own.next(self.one).collect();
        for id in self.words.next(&self.search.before).map(|n| n.0).filter(|n| !self.words.hushed(*n)).chain(own) {
            if !top.iter().any(|t| t.0 == id) {
                let c = self.search.word_cost(&self.own, id);
                if top.len() < 8 || c < top[7].1 {
                    let at = top.partition_point(|t| t.1 <= c);
                    top.insert(at, (id, c));
                    top.truncate(8);
                }
            }
        }
        for (id, _) in top {
            let text = dress(self.text_of(id), begin, false);
            if !self.choices.iter().any(|c| c.text == text) {
                self.choices.push(Choice { text, word: id, first: NONE });
            }
        }
    }

    /// The word is over, by a space or something like it. Returns what is to stand there.
    pub fn finish(&mut self) -> String {
        if !self.open() {
            return String::new();
        }
        self.look();
        let typed = self.typed();
        match self.auto {
            Some(i) => {
                let c = self.choices[i].clone();
                let undo = Undo {
                    typed,
                    put: c.text.clone(),
                    items: std::mem::take(&mut self.items),
                    two: self.two,
                    one: self.one,
                };
                self.done(&c, &undo.items, false);
                self.undo = Some(undo);
                c.text
            }
            None => {
                let first = self.one == self.words.start();
                let word = match self.glided.first() {
                    Some(g) => g.word,
                    None => self.id(&typed, first),
                };
                let items = std::mem::take(&mut self.items);
                self.glided.clear();
                self.done(&Choice { text: typed.clone(), word, first: NONE }, &items, false);
                self.undo = None;
                typed
            }
        }
    }

    /// The person took one of the choices, or `None` for what was typed, which is then left alone from now on.
    pub fn pick(&mut self, i: Option<usize>) -> String {
        let items = std::mem::take(&mut self.items);
        let c = match i.and_then(|i| self.choices.get(i).cloned()) {
            Some(c) => c,
            None => {
                let text = match self.glided.first() {
                    Some(g) => g.text.clone(),
                    None => items.iter().map(|i| i.c).collect(),
                };
                let first = self.one == self.words.start();
                Choice { word: self.id(&text, first), text, first: NONE }
            }
        };
        self.glided.clear();
        self.done(&c, &items, i.is_none());
        self.undo = None;
        c.text
    }

    /// The last correction wasn't wanted. Returns what was put there and what was typed, and that word is left alone from now on.
    pub fn unwanted(&mut self) -> Option<(String, String)> {
        let u = self.undo.take()?;
        for _ in 0..1 + u.put.contains(' ') as usize {
            self.waiting.pop();
            self.recent.pop();
        }
        self.wanted.push(u.typed.to_lowercase());
        if self.wanted.len() > 60 {
            self.wanted.remove(0);
        }
        (self.two, self.one) = (u.two, u.one);
        let first = self.one == self.words.start();
        let text = u.typed.clone();
        let word = self.id(&text, first);
        let c = Choice { text, word, first: NONE };
        self.done(&c, &u.items, true);
        Some((u.put, u.typed))
    }

    fn done(&mut self, c: &Choice, items: &[Item], kept: bool) {
        let folded = fold_all(&c.text);
        // Where the fingers came down says something if every one of them stands for a letter.
        let clean = c.first == NONE && folded.len() == items.len() && items.iter().all(|i| i.at.is_some());
        let near = |l: u8, x: f32, y: f32| {
            let (kx, ky) = self.keys.at[l as usize];
            (x - kx).abs() < 1.2 && (y - ky).abs() < 1.0
        };
        let touches: Vec<(u8, f32, f32)> = if clean {
            folded.iter().zip(items).map(|(l, i)| (*l, i.at.unwrap().0, i.at.unwrap().1)).collect()
        } else {
            vec![]
        };
        let touches = if touches.iter().all(|t| near(t.0, t.1, t.2)) { touches } else { vec![] };
        if c.first != NONE {
            self.note(self.text_of(c.first).to_string(), c.first, vec![], false, false);
        }
        let text =
            if c.word == self.words.unknown() && self.one == self.words.start() && !c.text.chars().skip(1).any(upper) {
                // Large only because the sentence begins with it, for all that can be said
                c.text.to_lowercase()
            } else {
                c.text.clone()
            };
        // What was typed counts too: a word of a key can have been made into something else.
        let typed: String = items.iter().map(|i| i.c).collect();
        let seed = self.words.exact(&typed.to_lowercase()).is_some_and(|w| self.words.flags(w) & SEED != 0);
        self.note(text, c.word, touches, kept, seed);
        self.choices.clear();
        self.auto = None;
    }

    fn note(&mut self, text: String, word: u32, touches: Vec<(u8, f32, f32)>, kept: bool, seed: bool) {
        let may = word & OWN != 0 || !self.words.hushed(word) && word != self.words.number();
        let plain = text.chars().all(|c| c.is_alphabetic() || silent(c)) && text.contains(char::is_alphabetic);
        if self.learn && may && !self.glued && plain {
            self.recent.push(seed || word & OWN == 0 && self.words.flags(word) & SEED != 0);
            let one = self.one;
            self.waiting.push(Done { text, word, one, touches, kept });
            self.settle(11);
        }
        (self.two, self.one) = (self.one, word);
        self.glued = false;
        self.search.begin(self.two, self.one);
    }

    /// Learns what has waited, but for the last `leave` words. They wait until enough came after them to say whether they stand among
    /// the words of a key, which come one after another. Nothing around such words is learned.
    fn settle(&mut self, leave: usize) {
        let n = self.recent.len();
        let first = n - self.waiting.len();
        let many = self.waiting.len().saturating_sub(leave);
        if many == 0 {
            return;
        }
        let seeds = |r: std::ops::Range<usize>| self.recent[r].iter().filter(|s| **s).count();
        let among = |i: usize| {
            (i.saturating_sub(11)..=i).any(|a| seeds(a..(a + 12).min(n)) >= SEEDS_OF_12)
                || (i.saturating_sub(SEEDS)..=i + 1).any(|a| a + SEEDS <= n && seeds(a..a + SEEDS) == SEEDS)
        };
        let bad: Vec<bool> = (first..first + many).map(among).collect();
        let ready: Vec<Done> = self.waiting.drain(..many).collect();
        let mut hit = false;
        for (d, _) in ready.into_iter().zip(bad).filter(|(_, bad)| !bad) {
            let id = if d.word == self.words.unknown() || d.word & OWN != 0 || d.kept && d.word >= self.words.len() {
                self.own.new_word(&d.text, d.kept)
            } else {
                d.word
            };
            let one = if d.one == self.words.unknown() { None } else { Some(d.one) };
            self.own.used(one, id);
            for (l, x, y) in d.touches {
                let (kx, ky) = self.keys.at[l as usize];
                self.own.hand.learn(l, x - kx, y - ky);
                hit = true;
            }
        }
        if hit {
            self.aim_again();
        }
        if self.recent.len() > 128 {
            self.recent.drain(..64);
        }
    }

    /// The person is somewhere else now. What still waits is learned, if it may be.
    pub fn leave(&mut self) {
        // Some apps have a field of its own for every word of a key.
        if self.recent.iter().all(|s| *s) {
            self.waiting.clear();
        }
        self.settle(0);
        self.recent.clear();
        self.waiting.clear();
    }

    /// Finds the words for a way over the letters. `case` is 0, 1 for a large first letter and 2 for all large. The best one is open then.
    pub fn glide(&mut self, way: &[Point], case: u8) -> bool {
        let found = self.glide.find(&self.search, &self.own, &self.keys, way);
        if found.is_empty() {
            return false;
        }
        self.items.clear();
        self.undo = None;
        self.search.clear();
        self.glided = found.iter().take(8).map(|f| self.choice(f, case > 0, case > 1)).collect();
        let mut seen: Vec<String> = vec![];
        self.glided.retain(|c| {
            !seen.contains(&c.text) && {
                seen.push(c.text.clone());
                true
            }
        });
        true
    }

    /// Learns the thumbs from given sentences, see practice.rs.
    pub fn study(&mut self, text: &str) -> crate::practice::Study {
        let s = crate::practice::study(self.words, &self.keys, &mut self.own.hand, text);
        self.aim_again();
        s
    }

    /// Where a key's cloud is, and how wide it is: for the page that shows it.
    pub fn cloud(&self, letter: u8) -> (f32, f32, f32, f32) {
        let ((x, y), (sx, sy)) = (self.aim.middle(letter), self.aim.spread());
        (x, y, sx, sy)
    }
}

fn found_cost(all: &[Found], c: &Choice) -> Option<f32> {
    all.iter().find(|f| f.word == c.word && f.first == c.first).map(|f| f.cost)
}
