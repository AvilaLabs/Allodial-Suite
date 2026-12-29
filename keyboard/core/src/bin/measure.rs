//! Says how good the keyboard is, with sentences that weren't used for its language data.
//!
//!     measure words LANGUAGE.words SENTENCES      how well the next word is foreseen
//!     measure type  LANGUAGE.words SENTENCES      people who don't exist type them, see people.rs
//!     measure tune  LANGUAGE.words SENTENCES      looks for better numbers for `Costing`, never with the sentences of a report
//!     measure swipe LANGUAGE.words SWIPES         the words that people glided over
//!     measure tune-glide LANGUAGE.words SWIPES
//!     measure touches LANGUAGE.words SENTENCES     the touches themselves, to try them on whole keyboards, see ../../compare

use std::time::Instant;
use suite_keyboard::board::Board;
use suite_keyboard::glide::{Glide, Point};
use suite_keyboard::own::Own;
use suite_keyboard::people::{spread_for, Dice, Person, Slips};
use suite_keyboard::search::Costing;
use suite_keyboard::touch::Keys;
use suite_keyboard::words::*;

/// How many threads work at once.
const HANDS: usize = 8;

fn cut(s: &str) -> Vec<Option<&str>> {
    let mut out = vec![];
    for t in s.split_whitespace() {
        let w = t.trim_matches(|c: char| !c.is_alphanumeric());
        if !w.is_empty() {
            out.push(Some(w));
        }
        if t.ends_with(['.', '!', '?', ':']) {
            out.push(None);
        }
    }
    out
}

fn words(w: &Words, text: &str) {
    let (mut sum, mut n, mut unknown, mut hit, mut one) = (0.0f64, 0u32, 0u32, 0u32, 0u32);
    for l in text.lines() {
        let (mut a, mut b, mut first) = (w.start(), w.start(), true);
        for t in cut(l) {
            let Some(t) = t else {
                (a, b, first) = (w.start(), w.start(), true);
                continue;
            };
            let id = if first && t != "I" {
                w.exact(&t.to_lowercase()).or(w.exact(t))
            } else {
                w.exact(t).or(w.exact(&t.to_lowercase()))
            };
            let c = w.before(a, b);
            if let Some(id) = id {
                sum += w.cost(&c, id) as f64;
                n += 1;
                let mut top: Vec<(u32, f32)> = vec![];
                for (i, p) in w.next(&c) {
                    if !w.hushed(i) && !top.iter().any(|t| t.0 == i) {
                        top.push((i, p));
                        top.sort_by(|a, b| a.1.total_cmp(&b.1));
                        top.truncate(3);
                    }
                }
                hit += top.iter().any(|t| t.0 == id) as u32;
                one += top.first().is_some_and(|t| t.0 == id) as u32;
            } else if t.starts_with(|c: char| c.is_ascii_digit()) {
            } else {
                unknown += 1;
            }
            (a, b, first) = (b, id.unwrap_or(w.unknown()), false);
        }
    }
    println!(
        "{n} words, {:.2} % not known, perplexity {:.1}, the next word is among three {:.1} %, is the first {:.1} %",
        unknown as f64 * 100.0 / (n + unknown) as f64,
        (sum / n as f64).exp(),
        hit as f64 * 100.0 / n as f64,
        one as f64 * 100.0 / n as f64
    );
}

#[derive(Default, Clone)]
struct Count {
    touches: u32,
    missed: u32,
    shown: u32,
    words: u32,
    before: u32,
    after: u32,
    right: u32,
    damaged: u32,
    strange: u32,
    strange_damaged: u32,
    offered: u32,
    times: Vec<f32>,
    list: Vec<String>,
}

impl Count {
    fn add(&mut self, o: Count) {
        self.touches += o.touches;
        self.missed += o.missed;
        self.shown += o.shown;
        self.words += o.words;
        self.before += o.before;
        self.after += o.after;
        self.right += o.right;
        self.damaged += o.damaged;
        self.strange += o.strange;
        self.strange_damaged += o.strange_damaged;
        self.offered += o.offered;
        self.times.extend(o.times);
        self.list.extend(o.list);
    }
}

fn percent(a: u32, b: u32) -> f32 {
    a as f32 * 100.0 / b.max(1) as f32
}

#[allow(clippy::too_many_arguments)]
/// One person types all of these sentences. The keyboard learns nothing, or everything it can.
fn write(
    w: &Words,
    sentences: &[&str],
    person: &Person,
    dice: &mut Dice,
    costing: &Costing,
    learns: bool,
    show: bool,
    quick: bool,
) -> Count {
    let keys = Keys::qwerty();
    let mut b = Board::new(w, Own::default());
    *b.costing() = costing.clone();
    b.learn = learns;
    let mut n = Count::default();
    for s in sentences {
        b.start("");
        for t in s.split_whitespace() {
            let parts = |c: char| !(fold(c).is_some() || c == '\'');
            let word = t.trim_matches(parts);
            if word.is_empty() || word.contains(parts) || word.starts_with('\'') {
                // Digits and signs come from another page, where nothing is corrected.
                b.start("12 ");
                continue;
            }
            let letters = fold_all(word);
            let touches = person.word(dice, &keys, &letters);
            let mut drawn = String::new();
            let mut shown = String::new();
            // The mark is typed where it belongs, or after what is there if something was left out.
            let mark = word.char_indices().find(|c| c.1 == '\'').map(|c| word[..c.0].chars().count());
            for (i, (x, y, l)) in touches.iter().enumerate() {
                if mark == Some(i) {
                    b.add('\'');
                    drawn.push('\'');
                    shown.push('\'');
                }
                let hit = keys.nearest(*x, *y);
                let start = Instant::now();
                let got = b.tap(*x, *y, false);
                if !quick {
                    b.look();
                }
                n.times.push(start.elapsed().as_nanos() as f32 / 1000.0);
                n.touches += 1;
                n.missed += (hit != *l) as u32;
                n.shown += (got as u8 - b'a' != *l) as u32;
                drawn.push((b'a' + hit) as char);
                shown.push(got);
            }
            if mark.is_some_and(|m| m >= touches.len()) {
                b.add('\'');
                drawn.push('\'');
                shown.push('\'');
                b.look();
            }
            let truth = word.to_lowercase();
            let known = w.at(w.walk(&letters).unwrap_or(0)).any(|i| w.text(i).to_lowercase() == truth);
            let offered = shown == truth
                || b.choices.iter().take(if b.auto.is_some() { 3 } else { 2 }).any(|c| c.text.to_lowercase() == truth);
            let got = b.finish().to_lowercase();
            n.words += 1;
            n.before += (drawn != truth) as u32;
            n.after += (got != truth) as u32;
            n.offered += offered as u32;
            if shown == truth {
                n.right += 1;
                n.damaged += (got != truth) as u32;
            }
            if !known {
                n.strange += 1;
                n.strange_damaged += (shown == truth && got != truth) as u32;
            }
            if show && got != truth {
                n.list.push(format!("{truth}: {shown} -> {got}{}", if shown == truth { "   DAMAGED" } else { "" }));
            }
            // Whoever sees a wrong word goes back and writes it again, so that it isn't learned and the next one has the right one before.
            if learns && got != truth {
                b.unwanted();
            }
        }
    }
    n
}

#[allow(clippy::too_many_arguments)]
/// Each level with many people, who write twenty sentences each.
fn crowd(
    w: &Words,
    text: &str,
    missed: f32,
    spread: f32,
    costing: &Costing,
    seed: u64,
    learns: bool,
    show: bool,
    quick: bool,
) -> Count {
    let sentences: Vec<&str> = text.lines().collect();
    let slips =
        Slips { missing: 0.06 * missed.min(0.15), extra: 0.03 * missed.min(0.15), swapped: 0.03 * missed.min(0.15) };
    let slips = Slips { missing: slips.missing + 0.003, extra: slips.extra + 0.002, swapped: slips.swapped + 0.002 };
    let groups: Vec<&[&str]> = sentences.chunks(if learns { 230 } else { 20 }).collect();
    let mut all = Count::default();
    std::thread::scope(|s| {
        let hands: Vec<_> = (0..HANDS)
            .map(|h| {
                let groups = &groups;
                s.spawn(move || {
                    let mut c = Count::default();
                    for (i, g) in groups.iter().enumerate().filter(|(i, _)| i % HANDS == h) {
                        let mut d = Dice(seed * 1_000_003 + i as u64);
                        let p = Person::new(&mut d, spread, slips);
                        c.add(write(w, g, &p, &mut d, costing, learns, show, quick));
                    }
                    c
                })
            })
            .collect();
        hands.into_iter().for_each(|h| all.add(h.join().unwrap()));
    });
    all
}

const LEVELS: [(&str, f32); 3] = [("calm", 0.042), ("fast", 0.107), ("careless", 0.17)];

fn report(name: &str, c: &mut Count) {
    c.times.sort_by(f32::total_cmp);
    let t = |p: f32| c.times[((c.times.len() - 1) as f32 * p) as usize];
    println!(
        "{name:9} letters wrong {:5.2} % drawn {:5.2} % shown | words wrong {:5.2} % before {:5.2} % after | offered {:5.2} % | right ones damaged {:.2} % (of the {} not known {:.1} %) | {:.0} us, 95 % under {:.0}, 99.9 % under {:.0} | {} words",
        percent(c.missed, c.touches),
        percent(c.shown, c.touches),
        percent(c.before, c.words),
        percent(c.after, c.words),
        percent(c.offered, c.words),
        percent(c.damaged, c.right),
        c.strange,
        percent(c.strange_damaged, c.strange),
        t(0.5),
        t(0.95),
        t(0.999),
        c.words
    );
}

fn typing(w: &Words, text: &str, show: bool) {
    let costing = Costing::default();
    for (name, missed) in LEVELS {
        let spread = spread_for(missed);
        let mut c = Count::default();
        for seed in 1..=3 {
            c.add(crowd(
                w,
                text,
                missed,
                spread,
                &costing,
                seed,
                false,
                show && seed == 1,
                std::env::var("QUICK").is_ok(),
            ));
        }
        report(name, &mut c);
        c.list.iter().for_each(|l| println!("    {l}"));
        if !show {
            let mut c = Count::default();
            for seed in 1..=3 {
                c.add(crowd(w, text, missed, spread, &costing, seed, true, false, false));
            }
            report("  learned", &mut c);
        }
    }
}

/// Sentences without marks and digits, four from each person, and as many people for every level. `s` is the sentence, `t` a touch in keys, `w` a
/// space. A sentence for one level is not in another.
fn touches(text: &str) {
    let plain = |s: &&str| s.trim_end_matches(['.', '!', '?']).chars().all(|c| c.is_ascii_alphabetic() || c == ' ');
    let mut all = text.lines().filter(plain).filter(|s| (4..=12).contains(&s.split_whitespace().count()));
    let many: usize = std::env::var("PEOPLE").ok().and_then(|n| n.parse().ok()).unwrap_or(20);
    let keys = Keys::qwerty();
    for (n, (name, missed)) in LEVELS.iter().enumerate() {
        println!("l {name}");
        let slips =
            Slips { missing: 0.06 * missed + 0.003, extra: 0.03 * missed + 0.002, swapped: 0.03 * missed + 0.002 };
        for i in 0..many {
            let mut d = Dice(77_000 * (n as u64 + 1) + i as u64);
            let p = Person::new(&mut d, spread_for(*missed), slips);
            for s in all.by_ref().take(4) {
                println!("s {}", s.trim_end_matches(['.', '!', '?']));
                for w in s.split_whitespace() {
                    p.word(&mut d, &keys, &fold_all(w)).iter().for_each(|t| println!("t {:.4} {:.4}", t.0, t.1));
                    println!("w");
                }
            }
        }
    }
}

type Knob = (&'static str, fn(&mut Costing) -> &mut f32);
const KNOBS: [Knob; 15] = [
    ("language", |c| &mut c.language),
    ("extra", |c| &mut c.extra),
    ("twice", |c| &mut c.twice),
    ("missing", |c| &mut c.missing),
    ("missing_twin", |c| &mut c.missing_twin),
    ("swapped", |c| &mut c.swapped),
    ("vowel", |c| &mut c.vowel),
    ("joined", |c| &mut c.joined),
    ("mark", |c| &mut c.mark),
    ("unknown", |c| &mut c.unknown),
    ("unknown_letter", |c| &mut c.unknown_letter),
    ("sure_word", |c| &mut c.sure_word),
    ("sure", |c| &mut c.sure),
    ("short", |c| &mut c.short),
    ("lean", |c| &mut c.lean),
];

/// A right word that is damaged is worse than a wrong one that stays: nobody expects it.
fn loss(w: &Words, text: &str, spreads: &[f32; 3], c: &Costing) -> f32 {
    let mut sum = 0.0;
    for (i, (_, missed)) in LEVELS.iter().enumerate() {
        let n = crowd(w, text, *missed, spreads[i], c, 11, false, false, true);
        let part = [3.0, 1.5, 0.7][i];
        sum +=
            part * (percent(n.after, n.words) + 5.0 * percent(n.damaged, n.words) + 0.3 * percent(n.shown, n.touches));
    }
    sum
}

fn tune(w: &Words, text: &str) {
    let spreads = LEVELS.map(|l| spread_for(l.1));
    let mut best = Costing::default();
    let mut least = loss(w, text, &spreads, &best);
    println!("{least:.3}");
    for f in [1.35, 1.15] {
        for (name, knob) in KNOBS {
            for f in [f, 1.0 / f] {
                loop {
                    let mut c = best.clone();
                    *knob(&mut c) *= f;
                    let l = loss(w, text, &spreads, &c);
                    if l >= least - 0.003 {
                        break;
                    }
                    println!("{l:.3} {name} {:.2}", *knob(&mut c));
                    (best, least) = (c, l);
                }
            }
        }
    }
    println!("{best:#?}");
}

struct Swipe {
    word: String,
    before: String,
    tall: f32,
    way: Vec<Point>,
}

fn swipes(text: &str) -> Vec<Swipe> {
    text.lines()
        .map(|l| {
            let p: Vec<&str> = l.split('\t').collect();
            let way = p[4]
                .split(' ')
                .map(|p| {
                    let v: Vec<f32> = p.split(',').map(|n| n.parse().unwrap()).collect();
                    Point { x: v[0], y: v[1], t: v[2] }
                })
                .collect();
            Swipe { word: p[0].into(), before: p[1].into(), tall: p[3].parse().unwrap(), way }
        })
        .collect()
}

/// Right at the first, among the first three, among eight, all, the times
fn glide(w: &Words, s: &[Swipe], g: &Glide, alone: bool, show: bool) -> ([u32; 4], Vec<f32>) {
    let mut all = ([0; 4], vec![]);
    std::thread::scope(|t| {
        let hands: Vec<_> = (0..HANDS)
            .map(|h| {
                t.spawn(move || {
                    let mut b = Board::new(w, Own::default());
                    let mut n = ([0; 4], vec![]);
                    for s in s.iter().skip(h).step_by(HANDS) {
                        *b.gliding() = Glide { tall: s.tall, ..g.clone() };
                        b.start(if alone { "12 " } else { &s.before });
                        let start = Instant::now();
                        b.glide(&s.way, 0);
                        n.1.push(start.elapsed().as_nanos() as f32 / 1000.0);
                        let truth = s.word.to_lowercase();
                        let mut got = vec![b.typed()];
                        b.look();
                        got.extend(b.choices.iter().map(|c| c.text.clone()));
                        let at = got.iter().position(|c| c.to_lowercase() == truth);
                        n.0[0] += (at == Some(0)) as u32;
                        n.0[1] += at.is_some_and(|a| a < 3) as u32;
                        n.0[2] += at.is_some() as u32;
                        n.0[3] += 1;
                        if show && at != Some(0) {
                            println!("{truth}: {got:?}");
                        }
                    }
                    n
                })
            })
            .collect();
        for h in hands {
            let n = h.join().unwrap();
            (0..4).for_each(|i| all.0[i] += n.0[i]);
            all.1.extend(n.1);
        }
    });
    all
}

fn gliding(w: &Words, text: &str, show: bool) {
    let s = swipes(text);
    for (name, alone) in [("with the sentence before it", false), ("each word alone", true)] {
        let (n, mut t) = glide(w, &s, &Glide::default(), alone, show && !alone);
        t.sort_by(f32::total_cmp);
        println!(
            "{name}: right {:.1} %, among three {:.1} %, among eight {:.1} % of {} swipes | {:.0} us, 95 % under {:.0}",
            percent(n[0], n[3]),
            percent(n[1], n[3]),
            percent(n[2], n[3]),
            n[3],
            t[t.len() / 2],
            t[t.len() * 95 / 100]
        );
    }
}

type GlideKnob = (&'static str, fn(&mut Glide) -> &mut f32);
const GLIDE_KNOBS: [GlideKnob; 8] = [
    ("ends", |c| &mut c.ends),
    ("pass", |c| &mut c.pass),
    ("line", |c| &mut c.line),
    ("shape", |c| &mut c.shape),
    ("length", |c| &mut c.length),
    ("language", |c| &mut c.language),
    ("letter", |c| &mut c.letter),
    ("turn", |c| &mut c.turn),
];

fn tune_glide(w: &Words, text: &str) {
    let s = swipes(text);
    let score = |g: &Glide| {
        let (n, _) = glide(w, &s, g, false, false);
        let (m, _) = glide(w, &s, g, true, false);
        percent(n[0] + m[0], n[3] + m[3]) + 0.5 * percent(n[1] + m[1], n[3] + m[3])
    };
    let mut best = Glide::default();
    let mut most = score(&best);
    println!("{most:.3}");
    for f in [1.4, 1.2, 1.08] {
        for (name, knob) in GLIDE_KNOBS {
            for f in [f, 1.0 / f] {
                loop {
                    let mut c = best.clone();
                    let v = knob(&mut c);
                    *v = if *v == 0.0 { 0.3 } else { *v * f };
                    let l = score(&c);
                    if l <= most + 0.01 {
                        break;
                    }
                    println!("{l:.3} {name} {:.3}", *knob(&mut c));
                    (best, most) = (c, l);
                }
            }
        }
    }
    println!("{best:#?}");
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let data = std::fs::read(&a[1]).unwrap();
    let w = Words::open(&data).expect("this isn't a language");
    match a[0].as_str() {
        "words" => words(&w, &std::fs::read_to_string(&a[2]).unwrap()),
        "type" => typing(&w, &std::fs::read_to_string(&a[2]).unwrap(), a.get(3).is_some()),
        "tune" => {
            // Every second sentence is enough for this.
            let text = std::fs::read_to_string(&a[2]).unwrap();
            tune(&w, &text.lines().step_by(2).collect::<Vec<_>>().join("\n"))
        }
        "swipe" => gliding(&w, &std::fs::read_to_string(&a[2]).unwrap(), a.get(3).is_some()),
        "touches" => touches(&std::fs::read_to_string(&a[2]).unwrap()),
        "tune-glide" => tune_glide(&w, &std::fs::read_to_string(&a[2]).unwrap()),
        _ => panic!("no such measure"),
    }
}
