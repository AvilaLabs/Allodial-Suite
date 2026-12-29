//! Counts the texts that data/gather.py has brought together, and packs what a language needs into one file.
//!
//!     pack FOLDER OUT.words [name=value ...]
//!
//! FOLDER has the texts and raw/aosp_en_US.gz unpacked as `aosp.txt`. The words come from there, and from the texts if they are used often
//! enough in them. The numbers that can be set are in `Set`, and `measure words` says what a choice is worth.

use std::collections::HashMap;
use std::io::Write;
use suite_keyboard::words::*;

struct Set {
    /// How many counted words the frequencies of the list are worth.
    list: f32,
    /// What is taken off every count for what was never seen.
    off: f32,
    /// Pairs and rows of three that are kept: how much they must tell, times how often they were seen.
    pairs: f32,
    threes: f32,
    everyday: f32,
    talk: f32,
    mixed: f32,
    wiki: f32,
}

struct Entry {
    text: String,
    list: Option<u8>,
    count: f32,
    flags: u8,
}

/// How letters follow each other in words. Each counts once, however often it is used, since this is for words that nobody has seen yet.
fn spell(words: impl Iterator<Item = Vec<u8>>) -> Vec<u8> {
    let mut three = vec![0.0f32; SPELLS];
    for w in words {
        let (mut a, mut b) = (26, 26);
        for l in w.iter().map(|l| *l as usize).chain([26]) {
            three[(a * 27 + b) * 27 + l] += 1.0;
            (a, b) = (b, l);
        }
    }
    let sum = |i: &dyn Fn(usize) -> f32, n: usize| (0..n).map(i).sum::<f32>();
    let one: Vec<f32> = (0..27).map(|c| sum(&|i| three[i * 27 + c], 729)).collect();
    let all: f32 = one.iter().sum();
    let mut out = vec![0; SPELLS];
    for b in 0..27 {
        let two: Vec<f32> = (0..27).map(|c| sum(&|a| three[(a * 27 + b) * 27 + c], 27)).collect();
        let n2: f32 = two.iter().sum();
        for a in 0..27 {
            let at = (a * 27 + b) * 27;
            let n3: f32 = three[at..at + 27].iter().sum();
            for c in 0..27 {
                let p1 = (one[c] + 1.0) / (all + 27.0);
                let p2 = (two[c] + 8.0 * p1) / (n2 + 8.0);
                let p3 = (three[at + c] + 8.0 * p2) / (n3 + 8.0);
                out[at + c] = step(-p3.ln());
            }
        }
    }
    out
}

/// Cuts a sentence into words. `None` stands for the end of a sentence in it.
fn cut(s: &str, mut each: impl FnMut(Option<&str>)) {
    for t in s.split_whitespace() {
        let core = t.trim_matches(|c: char| !c.is_alphanumeric());
        if !core.is_empty() && !core.contains("://") && !core.contains('@') {
            for part in core.split(['-', '/', '\u{2013}', '\u{2014}', ',']) {
                if !part.is_empty() {
                    each(Some(part));
                }
            }
        }
        let end = t.trim_end_matches(['"', '\'', ')']);
        if end.ends_with(['.', '!', '?', ':']) && !(end.len() <= 3 && t.starts_with(char::is_uppercase)) {
            each(None);
        }
    }
    each(None);
}

fn word_like(s: &str) -> bool {
    let n = fold_all(s).len();
    n > 0 && n <= 24 && s.chars().all(|c| fold(c).is_some() || c == '\'' || c == '-') && !s.starts_with(['\'', '-'])
}

struct Names {
    ids: HashMap<String, u32>,
    use_of: Vec<f32>,
}

impl Names {
    /// Which word this is. At the start of a sentence, a capital says nothing.
    fn find(&self, t: &str, first: bool) -> Option<u32> {
        let exact = self.ids.get(t).copied();
        let up = t.starts_with(char::is_uppercase);
        if exact.is_some() && !(first && up) {
            return exact;
        }
        if !up {
            // Written small though it is always written large, as in `monday`.
            let mut c = t.chars();
            let large: String = c.next()?.to_uppercase().chain(c).collect();
            return self.ids.get(&large).copied();
        }
        let small = self.ids.get(&t.to_lowercase()).copied();
        match (exact, small) {
            (Some(e), Some(s)) => Some(if self.use_of[s as usize] >= self.use_of[e as usize] { s } else { e }),
            (e, s) => e.or(s).or_else(|| {
                // All in capitals, though it is a name
                let l = t.to_lowercase();
                let mut c = l.chars();
                let large: String = c.next()?.to_uppercase().chain(c).collect();
                self.ids.get(&large).copied()
            }),
        }
    }
}

fn step(cost: f32) -> u8 {
    (cost * STEPS).round().clamp(0.0, 255.0) as u8
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, out) = (&args[0], &args[1]);
    let set = |name: &str, or: f32| {
        args.iter().find_map(|a| a.strip_prefix(&format!("{name}="))).map_or(or, |v| v.parse().unwrap())
    };
    let set = Set {
        list: set("list", 3e6),
        off: set("off", 0.75),
        pairs: set("pairs", 20.0),
        threes: set("threes", 25.0),
        everyday: set("everyday", 1.0),
        talk: set("talk", 0.5),
        mixed: set("mixed", 2.0),
        wiki: set("wiki", 0.4),
    };
    let read = |n: &str| std::fs::read_to_string(format!("{folder}/{n}")).unwrap_or_else(|e| panic!("{n}: {e}"));
    let here = |n: &str| std::fs::read_to_string(format!("{}/../data/{n}", env!("CARGO_MANIFEST_DIR"))).unwrap();
    let texts = [
        (read("everyday.txt"), set.everyday),
        (read("talk.txt"), set.talk),
        (read("mixed.txt"), set.mixed),
        (read("wiki.txt"), set.wiki),
    ];

    // The words of the list, and what it says to put in the place of something that isn't a word.
    let mut words: Vec<Entry> = vec![];
    let mut fixes: Vec<(String, String)> = vec![];
    let mut wrong = None;
    for l in read("aosp.txt").lines().skip(1) {
        let l = l.trim();
        if let Some(rest) = l.strip_prefix("word=") {
            let (w, rest) = rest.split_once(",f=").unwrap();
            let f: u8 = rest.split(',').next().unwrap().parse().unwrap();
            wrong = rest.contains("not_a_word=true").then(|| w.to_string());
            if wrong.is_none() && word_like(w) {
                let hush = rest.contains("offensive") || f == 0;
                words.push(Entry { text: w.into(), list: Some(f), count: 0.0, flags: if hush { HUSH } else { 0 } });
            }
        } else if let (Some(w), Some(to)) = (&wrong, l.strip_prefix("shortcut=")) {
            if to.ends_with(",f=whitelist") && word_like(w) {
                fixes.push((w.to_lowercase(), to.trim_end_matches(",f=whitelist").into()));
            }
        }
    }
    // `possibly offensive` stands only at the small form of some of them. Names that many people have stay.
    let bad: std::collections::HashSet<String> =
        words.iter().filter(|e| e.flags & HUSH != 0).map(|e| e.text.clone()).collect();
    for e in words.iter_mut().filter(|e| e.list.is_some_and(|f| f < 87)) {
        let mut c = e.text.chars();
        let small = c.next().map(|f| f.to_lowercase().chain(c).collect::<String>());
        if small.is_some_and(|s| s != e.text && bad.contains(&s)) {
            e.flags |= HUSH;
        }
    }
    // Ours: a word, and how common it is as the list would say it. 0 hushes it.
    for l in here("added.txt").lines().filter(|l| !l.starts_with('#') && !l.is_empty()) {
        let (w, f) = l.split_once(' ').unwrap();
        let f: u8 = f.parse().unwrap();
        words.retain(|e| e.text != w);
        words.push(Entry { text: w.into(), list: Some(f), count: 0.0, flags: if f == 0 { HUSH } else { 0 } });
    }
    for l in here("fixes.txt").lines().filter(|l| !l.starts_with('#') && !l.is_empty()) {
        let (from, to) = l.split_once(' ').unwrap();
        fixes.retain(|f| f.0 != from);
        fixes.push((from.into(), to.into()));
        words.retain(|e| e.text != from);
    }

    let index = |words: &[Entry]| Names {
        ids: words.iter().enumerate().map(|(i, e)| (e.text.clone(), i as u32)).collect(),
        use_of: words.iter().map(|e| e.count + 1e-4 * e.list.unwrap_or(0) as f32).collect(),
    };
    let mut names = index(&words);

    // Words that people use and the list doesn't have, only from sentences that somebody wrote themselves.
    let mut other: HashMap<String, (f32, f32)> = HashMap::new();
    let known: HashMap<&str, ()> = fixes.iter().map(|f| (f.0.as_str(), ())).collect();
    for (t, _) in &texts[..3] {
        for l in t.lines() {
            let mut first = true;
            cut(l, |w| {
                let Some(w) = w else { return first = true };
                if word_like(w) && names.find(w, first).is_none() && !known.contains_key(&*w.to_lowercase()) {
                    let large = w.starts_with(char::is_uppercase);
                    let n = other.entry(w.to_lowercase()).or_default();
                    n.0 += 1.0;
                    n.1 += if large { 1.0 } else { 0.0 };
                }
                first = false;
            });
        }
    }
    let mut more: Vec<_> = other.into_iter().filter(|(w, n)| n.0 >= 40.0 && w.len() > 2).collect();
    more.sort_by(|a, b| a.0.cmp(&b.0));
    for (w, n) in more {
        let mut c = w.chars();
        let text = if n.1 > n.0 * 0.6 { c.next().unwrap().to_uppercase().chain(c).collect() } else { w };
        words.push(Entry { text, list: None, count: 0.0, flags: 0 });
    }
    names = index(&words);

    // How often each is used. Twice, since what a capital at the start of a sentence means depends on it.
    for _ in 0..2 {
        let mut count = vec![0.0f32; words.len()];
        for (t, weight) in &texts {
            for l in t.lines() {
                let mut first = true;
                cut(l, |w| {
                    let Some(w) = w else { return first = true };
                    if let Some(i) = names.find(w, first) {
                        count[i as usize] += weight;
                    }
                    first = false;
                });
            }
        }
        for (e, c) in words.iter_mut().zip(count) {
            e.count = c;
        }
        names = index(&words);
    }

    // What a frequency of the list means in uses of this kind of text: the average of the words that have about the same.
    let all: f64 = words.iter().map(|e| e.count as f64).sum();
    let mut by = vec![(0.0f64, 0.0f64); 256];
    for e in &words {
        let f = e.list.unwrap_or(0) as i32;
        for g in (f - 4).max(0)..=(f + 4).min(255) {
            by[g as usize].0 += e.count as f64;
            by[g as usize].1 += 1.0;
        }
    }
    let mut like: Vec<f64> = words
        .iter()
        .map(|e| match e.list {
            Some(f) => (by[f as usize].0 + 0.02) / by[f as usize].1.max(1.0) / all,
            None => 0.0,
        })
        .collect();
    let sum: f64 = like.iter().sum();
    like.iter_mut().for_each(|p| *p /= sum);
    let uni: Vec<f64> = words
        .iter()
        .zip(&like)
        .map(|(e, p)| (e.count as f64 + set.list as f64 * p) / (all + set.list as f64))
        .collect();

    // The tree, level by level, so that the children of a node lie side by side.
    let folds: Vec<Vec<u8>> = words.iter().map(|e| fold_all(&e.text)).collect();
    let mut order: Vec<u32> = (0..words.len() as u32).collect();
    order.sort_by(|a, b| {
        let (a, b) = (*a as usize, *b as usize);
        folds[a].cmp(&folds[b]).then(uni[b].total_cmp(&uni[a]))
    });
    struct Node {
        letter: u8,
        range: std::ops::Range<usize>,
        depth: usize,
        child: usize,
        word: u32,
    }
    let mut tree = vec![Node { letter: 31, range: 0..order.len(), depth: 0, child: 0, word: 0 }];
    let mut new: Vec<u32> = vec![];
    let mut at = 0;
    while at < tree.len() {
        let (mut i, end, depth) = (tree[at].range.start, tree[at].range.end, tree[at].depth);
        tree[at].word = new.len() as u32;
        while i < end && folds[order[i] as usize].len() == depth {
            new.push(order[i]);
            i += 1;
        }
        tree[at].child = tree.len();
        while i < end {
            let l = folds[order[i] as usize][depth];
            let to = i + order[i..end].partition_point(|w| folds[*w as usize][depth] == l);
            tree.push(Node { letter: l, range: i..to, depth: depth + 1, child: 0, word: 0 });
            i = to;
        }
        at += 1;
    }
    assert!(new.len() <= ID as usize - 3, "too many words");
    let place: HashMap<u32, u32> = new.iter().enumerate().map(|(i, w)| (*w, i as u32)).collect();
    let n = new.len();
    let (start, number, unknown) = (n as u32, n as u32 + 1, n as u32 + 2);
    let p1: Vec<f64> = new.iter().map(|w| uni[*w as usize]).collect();
    let mut mass = vec![0.0f64; tree.len()];
    let mut best = vec![0.0f64; tree.len()];
    let mut nodes: Vec<u32> = vec![0; tree.len() * 2 + 2];
    for i in (0..tree.len()).rev() {
        let child_end = tree.get(i + 1).map_or(tree.len(), |t| t.child);
        let word_end = tree.get(i + 1).map_or(n as u32, |t| t.word);
        for w in tree[i].word..word_end {
            mass[i] += p1[w as usize];
            if words[new[w as usize] as usize].flags & HUSH == 0 {
                best[i] = best[i].max(p1[w as usize]);
            }
        }
        for c in tree[i].child..child_end {
            mass[i] += mass[c];
            best[i] = best[i].max(best[c]);
        }
        let m = step(-mass[i].ln() as f32);
        let gap = ((-(best[i].max(1e-12).ln()) as f32 - m as f32 / STEPS) * 3.0).round().clamp(0.0, 63.0) as u32;
        nodes[i * 2] = (tree[i].child as u32) << 5 | tree[i].letter as u32;
        nodes[i * 2 + 1] = tree[i].word << 14 | gap << 8 | m as u32;
    }
    nodes[tree.len() * 2] = (tree.len() as u32) << 5;
    nodes[tree.len() * 2 + 1] = (n as u32) << 14;

    // Pairs and rows of three, with their weights.
    let weights: Vec<f32> = texts.iter().map(|t| t.1).collect();
    let mut threes: Vec<u64> = vec![];
    for (kind, (t, _)) in texts.iter().enumerate() {
        for l in t.lines() {
            let (mut two, mut one, mut first) = (start, start, true);
            cut(l, |w| {
                let Some(w) = w else {
                    (two, one, first) = (start, start, true);
                    return;
                };
                let id = match names.find(w, first) {
                    Some(i) => place[&i],
                    None if w.starts_with(|c: char| c.is_ascii_digit()) => number,
                    None => unknown,
                };
                threes.push(((two as u64) << (2 * ID_BITS) | (one as u64) << ID_BITS | id as u64) << 2 | kind as u64);
                (two, one, first) = (one, id, false);
            });
        }
    }
    drop(texts);
    threes.sort_unstable();
    let mask = ID as u64;
    let mut three: Vec<(u64, f32)> = vec![];
    for t in threes {
        let w = weights[(t & 3) as usize];
        match three.last_mut() {
            Some(l) if l.0 == t >> 2 => l.1 += w,
            _ => three.push((t >> 2, w)),
        }
    }
    let mut pair: Vec<(u64, f32)> = three.iter().map(|(k, c)| (k & ((1 << (2 * ID_BITS)) - 1), *c)).collect();
    pair.sort_unstable_by_key(|p| p.0);
    pair.dedup_by(|a, b| {
        a.0 == b.0 && {
            b.1 += a.1;
            true
        }
    });

    // Pairs: what was seen, with a little taken off for what wasn't.
    let small = weights.iter().copied().fold(f32::MAX, f32::min);
    let off = |c: f32| (set.off * small.max(c.min(1.0))) as f64;
    let mut bi_at = vec![0u32; n + 4];
    let mut uni_back = vec![0u8; n + 3];
    let (mut bi, mut p2, mut kept) = (vec![], vec![], vec![]);
    let mut i = 0;
    let mut back1 = vec![1.0f64; n + 3];
    for h in 0..n + 3 {
        bi_at[h] = bi.len() as u32;
        let from = i;
        while i < pair.len() && (pair[i].0 >> ID_BITS) as usize == h {
            i += 1;
        }
        let row = &pair[from..i];
        let sum: f64 = row.iter().map(|p| p.1 as f64).sum();
        if sum == 0.0 {
            continue;
        }
        let left = row.iter().map(|p| off(p.1)).sum::<f64>() / sum;
        let (mut used, mut lower) = (0.0, 0.0);
        for (k, c) in row {
            let w = (k & mask) as u32;
            if w >= start {
                used += *c as f64 / sum; // it can't be said what comes, only that it is none of the words
                continue;
            }
            let p = (*c as f64 - off(*c)).max(0.0) / sum + left * p1[w as usize];
            if *c as f64 * (p / (left * p1[w as usize])).ln() < set.pairs as f64 {
                continue;
            }
            used += p;
            lower += p1[w as usize];
            bi.push((step(-p.ln() as f32) as u32) << ID_BITS | w);
            p2.push(p);
            kept.push(k & mask | (h as u64) << ID_BITS);
        }
        back1[h] = ((1.0 - used).max(1e-4) / (1.0 - lower).max(1e-4)).min(1.0);
        uni_back[h] = step(-back1[h].ln() as f32);
    }
    bi_at[n + 3] = bi.len() as u32;

    let two = |h: u32, w: u32| match kept.binary_search(&((h as u64) << ID_BITS | w as u64)) {
        Ok(i) => p2[i],
        Err(_) => back1[h as usize] * p1[w as usize],
    };
    let (mut tri, mut tri_count, mut bi_back) = (vec![], vec![0u8; bi.len()], vec![0u8; bi.len()]);
    let mut i = 0;
    for (b, key) in kept.iter().enumerate() {
        while i < three.len() && three[i].0 >> ID_BITS < *key {
            i += 1;
        }
        let from = i;
        while i < three.len() && three[i].0 >> ID_BITS == *key {
            i += 1;
        }
        let row = &three[from..i];
        let sum: f64 = row.iter().map(|p| p.1 as f64).sum();
        if sum == 0.0 {
            continue;
        }
        let left = row.iter().map(|p| off(p.1)).sum::<f64>() / sum;
        let one = (key & mask) as u32;
        let mut keep: Vec<(f64, u32, f64, f64)> = vec![];
        let mut used = 0.0;
        for (k, c) in row {
            let w = (k & mask) as u32;
            if w >= start {
                used += *c as f64 / sum;
                continue;
            }
            let lower = two(one, w);
            let p = (*c as f64 - off(*c)).max(0.0) / sum + left * lower;
            let gain = *c as f64 * (p / (left * lower)).ln();
            if gain >= set.threes as f64 {
                keep.push((gain, w, p, lower));
            }
        }
        keep.sort_by(|a, b| b.0.total_cmp(&a.0));
        keep.truncate(255);
        keep.sort_by_key(|k| k.1);
        let (p, l) = keep.iter().fold((used, 0.0), |s, k| (s.0 + k.2, s.1 + k.3));
        bi_back[b] = step(-((1.0 - p).max(1e-4) / (1.0 - l).max(1e-4)).min(1.0).ln() as f32);
        tri_count[b] = keep.len() as u8;
        tri.extend(keep.iter().map(|k| (step(-k.2.ln() as f32) as u32) << ID_BITS | k.1));
    }
    let mut tri_at = vec![];
    let mut sum = 0u32;
    for b in 0..=bi.len() {
        if b % BLOCK == 0 {
            tri_at.push(sum);
        }
        sum += tri_count.get(b).copied().unwrap_or(0) as u32;
    }

    let seeds: Vec<String> =
        std::fs::read_to_string(format!("{}/../../core/src/bip39-english.txt", env!("CARGO_MANIFEST_DIR")))
            .unwrap()
            .split_whitespace()
            .map(String::from)
            .collect();
    assert_eq!(seeds.len(), 2048);
    let mut text = String::new();
    let (mut word_at, mut flags) = (vec![0u32], vec![]);
    for w in &new {
        let e = &words[*w as usize];
        text += &e.text;
        word_at.push(text.len() as u32);
        flags.push(e.flags | if seeds.binary_search(&e.text.to_lowercase()).is_ok() { SEED } else { 0 });
    }
    fixes.sort();
    let fixes: String = fixes.iter().map(|(a, b)| format!("{a}\t{b}\n")).collect();
    let uni: Vec<u8> = p1.iter().map(|p| step(-p.ln() as f32)).collect();

    let nums = |v: &[u32]| v.iter().flat_map(|n| n.to_le_bytes()).collect::<Vec<u8>>();
    let parts: [Vec<u8>; PARTS] = [
        nums(&nodes),
        nums(&word_at),
        text.into_bytes(),
        uni,
        flags,
        nums(&bi_at),
        uni_back,
        nums(&bi),
        bi_back,
        tri_count,
        nums(&tri_at),
        nums(&tri),
        fixes.into_bytes(),
        spell(new.iter().map(|w| &words[*w as usize]).filter(|e| e.flags & HUSH == 0).map(|e| fold_all(&e.text))),
    ];
    let mut head = vec![MAGIC];
    let mut body: Vec<u8> = vec![];
    for p in &parts {
        head.push((4 + PARTS * 8 + body.len()) as u32);
        head.push(p.len() as u32);
        body.extend(p);
        body.resize(body.len().next_multiple_of(4), 0);
    }
    let mut f = std::fs::File::create(out).unwrap();
    f.write_all(&nums(&head)).unwrap();
    f.write_all(&body).unwrap();
    println!(
        "{n} words in {} nodes, {} pairs, {} rows of three, {} KB (counted {:.1} M)",
        tree.len(),
        bi.len(),
        tri.len(),
        (body.len() + 112) / 1000,
        all / 1e6
    );
}
