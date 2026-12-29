//! What the keyboard has to do whatever else changes, with the language that is in the app.

use std::sync::LazyLock;
use suite_keyboard::board::{Board, Correct};
use suite_keyboard::glide::Point;
use suite_keyboard::own::Own;
use suite_keyboard::people::{spread_for, Dice, Person, Slips};
use suite_keyboard::practice::study;
use suite_keyboard::touch::{Hand, Keys};
use suite_keyboard::words::*;

static DATA: LazyLock<Vec<u8>> = LazyLock::new(|| {
    std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../data/en_US.words"))
        .expect("the language is in keyboard/data")
});
static WORDS: LazyLock<Words<'static>> = LazyLock::new(|| Words::open(&DATA).unwrap());
const KEY: &str = include_str!("../../../core/src/bip39-english.txt");

fn board() -> Board<'static> {
    let mut b = Board::new(&WORDS, Own::default());
    b.start("");
    b
}

/// Every key hit in its middle, and a space.
fn put(b: &mut Board, word: &str) -> String {
    let keys = Keys::qwerty();
    for c in word.chars() {
        match fold(c) {
            Some(l) => {
                let (x, y) = keys.at[l as usize];
                b.tap(x, y, c.is_uppercase());
            }
            None => b.add(c),
        }
    }
    b.finish()
}

fn put_all(b: &mut Board, text: &str) -> String {
    text.split(' ').map(|w| put(b, w)).collect::<Vec<_>>().join(" ")
}

#[test]
fn what_is_nearly_right_is_corrected() {
    let mut b = board();
    b.start("we went to ");
    assert_eq!(put_all(&mut b, "tje storw"), "the store");
    for (typed, meant) in [
        ("teh", "the"),
        ("dont", "don't"),
        ("cant", "can't"),
        ("recieve", "receive"),
        ("im", "I'm"),
        ("becuase", "because"),
    ] {
        let mut b = board();
        b.start("and ");
        assert_eq!(put(&mut b, typed), meant);
    }
}

#[test]
fn two_words_without_a_space_are_two() {
    let mut b = board();
    b.start("some ");
    assert_eq!(put(&mut b, "ofthe"), "of the");
}

#[test]
fn a_correction_is_taken_back_once_and_for_all() {
    let mut b = board();
    b.start("see ");
    assert_eq!(put(&mut b, "teh"), "the");
    b.start("see the ");
    assert_eq!(b.unwanted(), Some(("the".into(), "teh".into())));
    assert_eq!(b.unwanted(), None);
    b.start("see teh ");
    assert_eq!(put(&mut b, "teh"), "teh");
}

#[test]
fn never_means_never() {
    let mut b = board();
    b.correct = Correct::Never;
    assert_eq!(put(&mut b, "teh"), "teh");
}

#[test]
fn right_words_stay() {
    let mut b = board();
    let text = "the quick brown fox jumps over the lazy dog while five wizards quietly mix black liquor from jugs";
    assert_eq!(put_all(&mut b, text), text);
}

#[test]
fn an_address_or_a_code_is_left_alone() {
    let mut b = board();
    for before in ["mail.", "user@", "https://", "x7"] {
        b.start(before);
        assert_eq!(put(&mut b, "teh"), "teh", "after {before}");
    }
}

#[test]
fn a_name_is_known_after_the_second_time() {
    let mut b = board();
    b.start("ask ");
    for _ in 0..3 {
        b.unwanted();
        put(&mut b, "Zorvik");
        b.start("ask ");
    }
    b.leave();
    assert!(b.own.list().iter().any(|w| w.text == "Zorvik"));
    b.start("ask ");
    for c in ["z", "o", "r", "v"] {
        let (x, y) = Keys::qwerty().at[fold_all(c)[0] as usize];
        b.tap(x, y, false);
    }
    b.look();
    assert!(b.choices.iter().take(3).any(|c| c.text == "Zorvik"), "{:?} {}", b.choices, b.own.write(&WORDS));
}

/// Insults and the like can be typed, but they are never offered and never put in the place of something else.
#[test]
fn what_is_hushed_is_never_offered() {
    let hushed: Vec<&str> = (0..WORDS.len()).filter(|i| WORDS.hushed(*i)).map(|i| WORDS.text(i)).collect();
    assert!(hushed.len() > 50, "{}", hushed.len());
    let mut b = board();
    let keys = Keys::qwerty();
    let mut changed = 0;
    for w in hushed.iter().filter(|w| w.chars().all(|c| c.is_ascii_lowercase())) {
        b.start("you ");
        let letters = fold_all(w);
        for l in &letters {
            let (x, y) = keys.at[*l as usize];
            b.tap(x, y, false);
            b.look();
            // Not even when all but the last letter stands there
            assert!(!b.choices.iter().any(|c| WORDS.hushed(c.word) || c.text == **w), "for {w}: {:?}", b.choices);
        }
        changed += (b.finish() != **w) as u32;
    }
    assert_eq!(changed, 0);
}

#[test]
fn the_words_of_a_key_are_not_learned() {
    let key = "legal winner thank year wave sausage worth useful legal winner thank yellow";
    let mut b = board();
    b.start("");
    put_all(&mut b, key);
    b.leave();
    assert_eq!(b.own.write(&WORDS), Own::default().write(&WORDS));
    // Nor from a page with a field for each of them
    for w in key.split(' ') {
        b.start("");
        put(&mut b, w);
        b.leave();
    }
    assert_eq!(b.own.write(&WORDS), Own::default().write(&WORDS));
    // Also with a finger that is off now and then, and after other words
    let mut d = Dice(3);
    let list: Vec<&str> = KEY.split_whitespace().collect();
    for _ in 0..20 {
        let mut b = board();
        put_all(&mut b, "here it goes");
        let own: Vec<&str> = (0..12).map(|_| list[(d.roll() * 2047.0) as usize]).collect();
        own.iter().for_each(|w| drop(put(&mut b, w)));
        b.leave();
        let kept = b.own.write(&WORDS);
        let pairs = own.windows(2).filter(|p| kept.contains(&format!("{} {}", p[0], p[1]))).count();
        assert_eq!(pairs, 0, "{kept}");
    }
}

#[test]
fn nothing_is_learned_where_it_may_not_be() {
    let mut b = board();
    b.learn = false;
    put_all(&mut b, "my dear Zorvik went home");
    b.leave();
    assert_eq!(b.own.write(&WORDS), Own::default().write(&WORDS));
}

#[test]
fn numbers_are_not_learned() {
    let mut b = board();
    b.start("4111 1111 1111 1111 ");
    put(&mut b, "x4111");
    b.start("card 4111");
    put(&mut b, "abc");
    b.leave();
    let own = b.own.write(&WORDS);
    assert!(!own.contains("4111") && !own.contains("abc"), "{own}");
}

#[test]
fn what_was_learned_is_the_same_after_it_was_written_down() {
    let mut b = board();
    for _ in 0..3 {
        b.start("");
        put_all(&mut b, "tell Zorvik that we will meet at the harbor");
        b.unwanted();
    }
    b.leave();
    let one = b.own.write(&WORDS);
    let two = Own::read(&WORDS, &one).write(&WORDS);
    assert_eq!(one, two);
    // And nonsense does no harm.
    let mut d = Dice(9);
    for _ in 0..300 {
        let mut s: Vec<u8> = one.bytes().collect();
        for _ in 0..8 {
            let i = (d.roll() * (s.len() - 1) as f32) as usize;
            s[i] = b" \n+-0x.\ta"[(d.roll() * 8.9) as usize];
        }
        let own = Own::read(&WORDS, &String::from_utf8_lossy(&s));
        let mut b = Board::new(&WORDS, own);
        b.start("");
        put(&mut b, "harbpr");
    }
}

fn point(x: f32, y: f32) -> Point {
    Point { x, y, t: 0.0 }
}

#[test]
fn a_way_through_the_letters_is_the_word() {
    let keys = Keys::qwerty();
    let mut b = board();
    let words =
        ["hello", "keyboard", "because", "people", "something", "tomorrow", "question", "great", "thanks", "maybe"];
    let mut right = 0;
    for w in words {
        let at: Vec<(f32, f32)> = fold_all(w).iter().map(|l| keys.at[*l as usize]).collect();
        let mut way = vec![];
        for p in at.windows(2) {
            for k in 0..12 {
                let f = k as f32 / 12.0;
                way.push(point(p[0].0 + (p[1].0 - p[0].0) * f, p[0].1 + (p[1].1 - p[0].1) * f));
            }
        }
        way.push(point(at[at.len() - 1].0, at[at.len() - 1].1));
        b.start("a ");
        assert!(b.glide(&way, 0));
        right += (b.typed() == w) as u32;
    }
    assert!(right >= 9, "{right} of 10");
}

#[test]
fn strange_touches_do_no_harm() {
    let mut b = board();
    for v in [f32::NAN, f32::INFINITY, -1e30, 1e30, -5.0, 50.0] {
        b.tap(v, 1.0, false);
        b.tap(1.0, v, true);
        b.look();
    }
    for _ in 0..200 {
        b.tap(5.0, 1.0, false);
    }
    b.look();
    b.finish();
    b.glide(&[], 0);
    b.glide(&[point(f32::NAN, 0.0), point(1.0, f32::INFINITY)], 0);
    b.glide(&[point(1.0, 1.0)], 1);
}

#[test]
fn a_file_that_is_cut_off_is_refused() {
    for n in [0, 3, 4, 40, 1000, DATA.len() / 2, DATA.len() - 5] {
        assert!(Words::open(&DATA[..n]).is_none(), "{n}");
    }
}

/// People who hit beside every ninth key, see people.rs. It holds the line, and `measure` has the real numbers.
#[test]
fn most_of_what_goes_wrong_is_put_right() {
    let text = "we should meet at the station before the train leaves tomorrow morning because my brother wants to bring his friends \
                and nobody knows where the tickets are so please call me when you have time to look for them";
    let (mut n, mut before, mut after) = (0, 0, 0);
    let slips = Slips::with(0.107);
    let keys = Keys::qwerty();
    for who in 0..25 {
        let mut d = Dice(who);
        let p = Person::new(&mut d, spread_for(0.107), slips);
        let mut b = board();
        for w in text.split_whitespace() {
            let hit = p.word(&mut d, &keys, &fold_all(w));
            before += (hit.iter().map(|t| keys.nearest(t.0, t.1)).collect::<Vec<_>>() != fold_all(w)) as u32;
            hit.iter().for_each(|t| drop(b.tap(t.0, t.1, false).to_string()));
            after += !b.finish().eq_ignore_ascii_case(w) as u32;
            n += 1;
        }
    }
    let (before, after) = (before as f32 / n as f32, after as f32 / n as f32);
    assert!(before > 0.3, "{before}");
    assert!(after < 0.1, "{after}");
}

#[test]
fn a_person_with_a_habit_is_learned_from_twenty_sentences() {
    let keys = Keys::qwerty();
    let mut d = Dice(4);
    let mut text = String::new();
    let sentences = [
        "we could meet at the big square tomorrow",
        "nobody knows where the extra keys are",
        "please send me the photos from last night",
    ];
    for i in 0..20 {
        let s = sentences[i % 3];
        text += &format!("s {s}\n");
        for w in s.split(' ') {
            for l in fold_all(w) {
                let (x, y) = keys.at[l as usize];
                // Far to the right and too low, every time
                text += &format!("t {:.3} {:.3} 0\n", x + 0.5 + 0.17 * d.normal(), y + 0.35 + 0.12 * d.normal());
            }
            text += "w\n";
        }
    }
    // A space in the middle of a word, and one that is missing, cost only the words they are in.
    text += "s good night\nt 4.5 1.5\nt 8.5 0.5\nw\nt 8.5 0.5\nt 2.5 1.5\nw\nt 6 2.5\nt 7.5 0.5\nt 5 1.5\nt 6 1.5\nt 4.5 0.5\n";
    let mut hand = Hand::default();
    let s = study(&WORDS, &keys, &mut hand, &text);
    assert_eq!(s.words, 77);
    assert!(s.missed * 100 / s.letters > 10, "{s:?}");
    assert!(s.fitted < s.everybody || s.fitted == 0, "{s:?}");
    assert!(s.fitted <= 2, "{s:?}");
}

/// Whatever somebody does in whatever order, it goes on. In the app, a panic would take the keyboard away.
#[test]
fn it_never_falls_over() {
    for seed in 0..12 {
        let mut d = Dice(seed);
        let mut b = board();
        let mut pick = move |n: usize| (d.roll() * n as f32 * 0.9999) as usize;
        let texts = [
            "",
            " ",
            "a",
            "Hello. ",
            "😀 ",
            "é",
            "x\u{301}y ",
            "it's ",
            "...",
            "\n\n",
            "1.5 ",
            "ЖЖ ",
            "don’t ",
            "a-b-",
            "\u{0}",
        ];
        let odd = ['\'', '-', '1', 'é', 'ß', 'İ', 'ﬁ', '₿', 'Ж', '\u{200d}', '.', ' '];
        for _ in 0..1500 {
            let (x, y) = (pick(1000) as f32 / 100.0, pick(300) as f32 / 100.0);
            match pick(24) {
                0..=9 => drop(b.tap(x, y, pick(5) == 0).to_string()),
                10 | 11 => drop(b.back()),
                12 => b.add(odd[pick(odd.len())]),
                13 => b.change(odd[pick(odd.len())]),
                14 => drop(b.slide(x, y).to_string()),
                15 => b.start(texts[pick(texts.len())]),
                16 => b.resume(texts[pick(texts.len())].trim()),
                17 => {
                    let way: Vec<Point> =
                        (0..pick(40)).map(|_| point(pick(1000) as f32 / 100.0, pick(300) as f32 / 100.0)).collect();
                    b.glide(&way, pick(3) as u8);
                }
                18 => drop(b.pick(if pick(4) == 0 { None } else { Some(pick(9)) })),
                19 | 20 => drop(b.finish()),
                21 => drop(b.unwanted()),
                22 if pick(4) == 0 => b.leave(),
                _ => b.look(),
            }
            b.typed();
        }
        let own = b.own.write(&WORDS);
        assert_eq!(Own::read(&WORDS, &own).write(&WORDS), own);
    }
}
