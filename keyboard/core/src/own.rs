//! What the keyboard has learned from one person: words, which ones follow each other, and where the fingers come down.
//!
//! It is one text that anybody can read, a thing a line, and the app seals it with the phone's key store. Rows of words that could be
//! those of a key never get in here, and nothing with a digit does.

use crate::touch::{Cloud, Hand};
use crate::words::{fold_all, Words};
use std::collections::HashMap;
use std::fmt::Write;

/// Numbers from here on are words that only this person has, and nodes of their tree.
pub const OWN: u32 = 1 << 31;
/// How much what the person writes counts against what everybody writes.
const PART: f32 = 0.22;
const MOST_WORDS: usize = 6000;
const MOST_PAIRS: usize = 12000;

#[derive(Clone, Debug)]
pub struct Word {
    pub text: String,
    pub count: f32,
    /// Kept by the person's own choice, so that it isn't touched even if it was only typed once.
    pub kept: bool,
}

#[derive(Default)]
struct Node {
    letter: u8,
    children: Vec<u32>,
    words: Vec<u32>,
    /// the highest count below
    best: f32,
}

pub struct Own {
    /// Words that the language doesn't have
    pub words: Vec<Word>,
    find: HashMap<String, u32>,
    /// How often any word was used, by its number
    used: HashMap<u32, f32>,
    /// How often `.1` came after `.0`
    pairs: HashMap<(u32, u32), f32>,
    /// The sum of the pairs that begin with it
    after: HashMap<u32, f32>,
    all: f32,
    nodes: Vec<Node>,
    pub hand: Hand,
}

impl Default for Own {
    fn default() -> Self {
        Own {
            words: vec![],
            find: HashMap::new(),
            used: HashMap::new(),
            pairs: HashMap::new(),
            after: HashMap::new(),
            all: 0.0,
            nodes: vec![Node::default()],
            hand: Hand::default(),
        }
    }
}

/// Used this often, a word is one that the person knows how to write.
pub const KNOWN: f32 = 2.0;

impl Own {
    pub fn known(&self, id: u32) -> bool {
        self.words.get((id & !OWN) as usize).is_some_and(|w| w.kept || w.count >= KNOWN)
    }

    /// Exactly this word, or the same in another case.
    pub fn exact(&self, text: &str) -> Option<u32> {
        self.find.get(&text.to_lowercase()).copied()
    }

    pub fn text(&self, id: u32) -> &str {
        &self.words[(id & !OWN) as usize].text
    }

    pub fn children(&self, node: u32) -> impl Iterator<Item = (u32, u8)> + '_ {
        self.nodes[(node & !OWN) as usize].children.iter().map(|c| (*c | OWN, self.nodes[*c as usize].letter))
    }

    pub fn at(&self, node: u32) -> &[u32] {
        &self.nodes[(node & !OWN) as usize].words
    }

    pub fn empty(&self) -> bool {
        self.words.is_empty()
    }

    fn alone(&self, count: f32) -> f32 {
        count / (self.all + 300.0)
    }

    pub fn best(&self, node: u32) -> f32 {
        -(PART * self.alone(self.nodes[(node & !OWN) as usize].best)).max(1e-9).ln()
    }

    /// The cost of a word, from what everybody writes and what this person does.
    pub fn mix(&self, one: u32, id: u32, everybody: f32) -> f32 {
        let own = match self.used.get(&id) {
            Some(n) => {
                let alone = self.alone(*n);
                match self.after.get(&one) {
                    Some(a) => (self.pairs.get(&(one, id)).copied().unwrap_or(0.0) + 3.0 * alone) / (a + 3.0),
                    None => alone,
                }
            }
            None if id & OWN != 0 => 1e-7,
            None => return everybody,
        };
        // What is learned only ever helps a word, and never pushes the others down.
        let rest = if id & OWN != 0 { 0.0 } else { (-everybody).exp() };
        -(rest + PART * own).max(1e-9).ln()
    }

    /// What this person wrote after a word before.
    pub fn next(&self, one: u32) -> impl Iterator<Item = u32> + '_ {
        self.pairs.iter().filter(move |(k, n)| k.0 == one && **n >= 1.0).map(|(k, _)| k.1)
    }

    fn put(&mut self, id: u32) {
        let (folded, count) = {
            let w = &self.words[id as usize];
            (fold_all(&w.text), w.count)
        };
        if folded.is_empty() {
            return;
        }
        let mut n = 0usize;
        self.nodes[0].best = self.nodes[0].best.max(count);
        for l in folded {
            let next = self.nodes[n].children.iter().copied().find(|c| self.nodes[*c as usize].letter == l);
            n = match next {
                Some(c) => c as usize,
                None => {
                    self.nodes.push(Node { letter: l, ..Node::default() });
                    let c = self.nodes.len() as u32 - 1;
                    self.nodes[n].children.push(c);
                    c as usize
                }
            };
            self.nodes[n].best = self.nodes[n].best.max(count);
        }
        if !self.nodes[n].words.contains(&(id | OWN)) {
            self.nodes[n].words.push(id | OWN);
        }
    }

    fn rebuild(&mut self) {
        self.nodes = vec![Node::default()];
        self.find.clear();
        for i in 0..self.words.len() as u32 {
            self.find.insert(self.words[i as usize].text.to_lowercase(), i | OWN);
            self.put(i);
        }
    }

    /// A word that the language doesn't have was used. `kept` says that the person wanted exactly it.
    pub fn new_word(&mut self, text: &str, kept: bool) -> u32 {
        if let Some(id) = self.exact(text) {
            let w = &mut self.words[(id & !OWN) as usize];
            w.count += 1.0;
            w.kept |= kept;
            // Written small somewhere, it isn't a name.
            if text.chars().all(char::is_lowercase) {
                w.text = text.into();
            }
            self.put(id & !OWN);
            return id;
        }
        if self.words.len() >= MOST_WORDS {
            self.fade();
        }
        let id = self.words.len() as u32;
        self.words.push(Word { text: text.into(), count: 1.0, kept });
        self.find.insert(text.to_lowercase(), id | OWN);
        self.put(id);
        id | OWN
    }

    /// `id` was used after `one`.
    pub fn used(&mut self, one: Option<u32>, id: u32) {
        *self.used.entry(id).or_default() += 1.0;
        self.all += 1.0;
        if let Some(one) = one {
            *self.pairs.entry((one, id)).or_default() += 1.0;
            *self.after.entry(one).or_default() += 1.0;
        }
        if self.pairs.len() > MOST_PAIRS || self.used.len() > MOST_PAIRS {
            self.fade();
        }
    }

    /// Everything counts half from now on, and what was only seen once or so is forgotten.
    fn fade(&mut self) {
        let old = std::mem::take(&mut self.words);
        let mut to = HashMap::new();
        for (i, mut w) in old.into_iter().enumerate() {
            w.count *= 0.5;
            if w.kept || w.count >= 0.75 {
                to.insert(i as u32 | OWN, self.words.len() as u32 | OWN);
                self.words.push(w);
            }
        }
        let place = |id: u32| if id & OWN == 0 { Some(id) } else { to.get(&id).copied() };
        self.used = self.used.drain().filter_map(|(k, n)| (n >= 1.5).then_some((place(k)?, n * 0.5))).collect();
        self.pairs = self
            .pairs
            .drain()
            .filter_map(|((a, b), n)| (n >= 1.5).then_some(((place(a)?, place(b)?), n * 0.5)))
            .collect();
        self.sum();
        self.rebuild();
    }

    fn sum(&mut self) {
        self.after.clear();
        for ((a, _), n) in &self.pairs {
            *self.after.entry(*a).or_default() += n;
        }
        self.all = self.used.values().sum();
    }

    /// Forgets one word, with everything around it.
    pub fn forget(&mut self, w: &Words, text: &str) {
        let ids: Vec<u32> = self.exact(text).into_iter().chain(w.exact(text)).collect();
        for id in ids {
            self.used.remove(&id);
            self.pairs.retain(|(a, b), _| *a != id && *b != id);
            if id & OWN != 0 {
                let last = (self.words.len() as u32 - 1) | OWN;
                self.words.swap_remove((id & !OWN) as usize);
                if last != id {
                    // The last one takes its place, and its number.
                    if let Some(n) = self.used.remove(&last) {
                        self.used.insert(id, n);
                    }
                    let new = |x: u32| if x == last { id } else { x };
                    self.pairs = self.pairs.drain().map(|((a, b), n)| ((new(a), new(b)), n)).collect();
                }
            }
        }
        self.sum();
        self.rebuild();
    }

    fn name(&self, w: &Words, id: u32) -> Option<String> {
        Some(match id {
            _ if id & OWN != 0 => self.text(id).into(),
            _ if id < w.len() => w.text(id).into(),
            _ if id == w.start() => "^".into(),
            _ => return None,
        })
    }

    /// All of it as text.
    pub fn write(&self, w: &Words) -> String {
        let mut s = String::from("allodial keyboard 1\n");
        for (k, c) in self.hand.keys.iter().enumerate().filter(|(_, c)| c.n > 0.0) {
            let l = (b'a' + k as u8) as char;
            let _ = writeln!(s, "touch {l} {} {:.4} {:.4} {:.4} {:.4}", c.n, c.x, c.y, c.xx, c.yy);
        }
        for x in &self.words {
            let _ = writeln!(s, "{} {} {}", if x.kept { "kept" } else { "word" }, x.count, x.text);
        }
        let mut used: Vec<_> = self.used.iter().filter_map(|(k, n)| Some((self.name(w, *k)?, *n))).collect();
        used.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        for (k, n) in used {
            let _ = writeln!(s, "used {n} {k}");
        }
        let mut pairs: Vec<_> =
            self.pairs.iter().filter_map(|((a, b), n)| Some((self.name(w, *a)?, self.name(w, *b)?, *n))).collect();
        pairs.sort_by(|a, b| b.2.total_cmp(&a.2).then_with(|| (&a.0, &a.1).cmp(&(&b.0, &b.1))));
        for (a, b, n) in pairs {
            let _ = writeln!(s, "pair {n} {a} {b}");
        }
        s
    }

    /// Reads what `write` has written. Lines that make no sense are left out.
    pub fn read(w: &Words, text: &str) -> Own {
        let mut o = Own::default();
        let clean =
            |t: &str| !t.is_empty() && t.len() < 100 && !t.contains(|c: char| c.is_ascii_digit() || c.is_control());
        for l in text.lines().skip(1) {
            let mut p = l.split(' ');
            let kind = p.next().unwrap_or("");
            if kind == "touch" {
                let Some(k) = p.next().and_then(|l| l.bytes().next()).filter(u8::is_ascii_lowercase) else { continue };
                let v: Vec<f32> = p.filter_map(|n| n.parse().ok()).filter(|v: &f32| v.is_finite()).collect();
                if let [n, x, y, xx, yy] = v[..] {
                    if n > 0.0 {
                        o.hand.keys[(k - b'a') as usize] = Cloud { n, x, y, xx, yy };
                    }
                }
                continue;
            }
            let Some(n) = p.next().and_then(|n| n.parse::<f32>().ok()).filter(|n| *n > 0.0 && *n < 1e9) else {
                continue;
            };
            let Some(a) = p.next().filter(|a| clean(a)) else { continue };
            let id = |o: &Own, t: &str| if t == "^" { Some(w.start()) } else { w.exact(t).or_else(|| o.exact(t)) };
            match kind {
                "word" | "kept" if o.exact(a).is_none() && o.words.len() < MOST_WORDS => {
                    o.words.push(Word { text: a.into(), count: n, kept: kind == "kept" });
                    o.find.insert(a.to_lowercase(), (o.words.len() as u32 - 1) | OWN);
                }
                "used" => {
                    if let Some(i) = id(&o, a) {
                        o.used.insert(i, n);
                    }
                }
                "pair" => {
                    if let (Some(i), Some(j)) = (id(&o, a), p.next().filter(|b| clean(b)).and_then(|b| id(&o, b))) {
                        o.pairs.insert((i, j), n);
                    }
                }
                _ => {}
            }
        }
        o.sum();
        o.rebuild();
        o
    }

    pub fn walk(&self, folded: &[u8]) -> Option<u32> {
        folded.iter().try_fold(OWN, |n, l| self.children(n).find(|c| c.1 == *l).map(|c| c.0))
    }

    /// For the page that shows what was learned: the words that are only this person's.
    pub fn list(&self) -> Vec<&Word> {
        let mut l: Vec<_> = self.words.iter().collect();
        l.sort_by(|a, b| b.count.total_cmp(&a.count).then_with(|| a.text.cmp(&b.text)));
        l
    }

    pub fn letter(&self, node: u32) -> u8 {
        self.nodes[(node & !OWN) as usize].letter
    }
}
