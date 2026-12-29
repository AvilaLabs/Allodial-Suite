//! The way from the phone app to the keyboard's core. shim.c calls these from Java.
//!
//! What has to be quick, a touch above all, goes over as plain numbers. Everything with words in it goes through `keyboard_ask`, as UTF-8.
//! All of it is called from one thread, but for the two that seal and open the file, which know nothing of the rest.

mod seal;

use suite_keyboard::board::{Board, Correct};
use suite_keyboard::glide::Point;
use suite_keyboard::own::Own;
use suite_keyboard::touch::{Keys, LETTERS};
use suite_keyboard::words::Words;

type Open = Board<'static>;

/// Null if the first bytes aren't a language.
///
/// # Safety
/// `words` stays where it is as long as the app runs. `own` is only read here.
#[no_mangle]
pub unsafe extern "C" fn keyboard_open(words: *const u8, len: usize, own: *const u8, own_len: usize) -> *mut Open {
    let all: &'static [u8] = std::slice::from_raw_parts(words, len);
    let Some(words) = Words::open(all) else { return std::ptr::null_mut() };
    let words: &'static Words = Box::leak(Box::new(words));
    let own = Own::read(words, &String::from_utf8_lossy(std::slice::from_raw_parts(own, own_len)));
    Box::into_raw(Box::new(Board::new(words, own)))
}

/// # Safety
/// `b` is from `keyboard_open`, here and below. `at` has across and down for each letter, then left, right and top of the space bar.
#[no_mangle]
pub unsafe extern "C" fn keyboard_keys(b: *mut Open, at: *const f32) {
    let v = std::slice::from_raw_parts(at, LETTERS * 2 + 3);
    let mut k = Keys::qwerty();
    for (i, a) in k.at.iter_mut().enumerate() {
        *a = (v[i * 2], v[i * 2 + 1]);
    }
    k.space = (v[52], v[53], v[54]);
    (*b).keys(k);
}

/// # Safety
/// As above.
#[no_mangle]
pub unsafe extern "C" fn keyboard_mode(b: *mut Open, correct: i32, learn: bool) {
    (*b).correct = [Correct::Never, Correct::Careful, Correct::Normal][correct.clamp(0, 2) as usize];
    (*b).learn = learn;
}

/// # Safety
/// As above.
#[no_mangle]
pub unsafe extern "C" fn keyboard_tap(b: *mut Open, x: f32, y: f32, up: bool, again: bool) -> i32 {
    if again {
        (*b).slide(x, y) as i32
    } else {
        (*b).tap(x, y, up) as i32
    }
}

/// # Safety
/// As above.
#[no_mangle]
pub unsafe extern "C" fn keyboard_put(b: *mut Open, c: u32, instead: bool) {
    let Some(c) = char::from_u32(c) else { return };
    if instead {
        (*b).change(c);
    } else {
        (*b).add(c);
    }
}

/// # Safety
/// As above.
#[no_mangle]
pub unsafe extern "C" fn keyboard_back(b: *mut Open) -> bool {
    (*b).back()
}

/// # Safety
/// As above, and `way` has `n` times across, down and milliseconds.
#[no_mangle]
pub unsafe extern "C" fn keyboard_glide(b: *mut Open, way: *const f32, n: usize, case: i32, tall: f32) -> bool {
    let v = std::slice::from_raw_parts(way, n * 3);
    let way: Vec<Point> = v.as_chunks::<3>().0.iter().map(|&[x, y, t]| Point { x, y, t }).collect();
    (*b).gliding().tall = tall;
    (*b).glide(&way, case.clamp(0, 2) as u8)
}

/// Where the touches for a letter come down: across, down and how far they spread.
///
/// # Safety
/// As above, and `out` has room for four.
#[no_mangle]
pub unsafe extern "C" fn keyboard_cloud(b: *mut Open, letter: u8, out: *mut f32) {
    let (x, y, sx, sy) = (*b).cloud(letter.min(25));
    std::slice::from_raw_parts_mut(out, 4).copy_from_slice(&[x, y, sx, sy]);
}

fn ask(b: &mut Open, what: i32, arg: &str) -> String {
    match what {
        0 => b.start(arg),
        1 => b.resume(arg),
        2 => {
            b.look();
            let mut s = format!("{}{}{}", b.auto.is_some() as u8, b.fine as u8, b.glided() as u8);
            for c in &b.choices {
                s.push('\n');
                s += &c.text;
            }
            return s;
        }
        3 => return b.finish(),
        4 => return b.pick(arg.parse().ok()),
        5 => return b.unwanted().map_or(String::new(), |(put, typed)| format!("{put}\n{typed}")),
        6 => return b.own.write(b.words),
        7 => {
            let w = b.words;
            b.own.forget(w, arg);
        }
        8 => {
            b.own = Own::read(b.words, arg);
            b.aim_again();
        }
        9 => return b.typed(),
        10 => {
            let line =
                |w: &&suite_keyboard::own::Word| format!("{}{}\t{}", if w.kept { "+" } else { "" }, w.count, w.text);
            return b.own.list().iter().map(line).collect::<Vec<_>>().join("\n");
        }
        11 => b.leave(),
        13 => {
            let s = b.study(arg);
            return format!("{} {} {} {} {} {}", s.letters, s.missed, s.words, s.drawn, s.everybody, s.fitted);
        }
        _ => {}
    }
    String::new()
}

/// # Safety
/// As above, and `arg` has `len` bytes. The answer has `out` bytes and goes back to `keyboard_free`.
#[no_mangle]
pub unsafe extern "C" fn keyboard_ask(b: *mut Open, what: i32, arg: *const u8, len: usize, out: *mut usize) -> *mut u8 {
    let arg = String::from_utf8_lossy(std::slice::from_raw_parts(arg, len));
    let all = ask(&mut *b, what, &arg).into_bytes().into_boxed_slice();
    *out = all.len();
    Box::into_raw(all).cast()
}

/// # Safety
/// Only for what `keyboard_ask` gave, once.
#[no_mangle]
pub unsafe extern "C" fn keyboard_free(p: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)));
}

unsafe fn give(all: Option<Vec<u8>>, out: *mut usize) -> *mut u8 {
    let Some(all) = all else { return std::ptr::null_mut() };
    *out = all.len();
    Box::into_raw(all.into_boxed_slice()).cast()
}

/// Null if the key isn't one.
///
/// # Safety
/// All three have as many bytes as it says. The answer has `out` bytes and goes back to `keyboard_free`.
#[no_mangle]
pub unsafe extern "C" fn keyboard_seal(
    key: *const u8,
    key_len: usize,
    nonce: *const u8,
    nonce_len: usize,
    plain: *const u8,
    len: usize,
    out: *mut usize,
) -> *mut u8 {
    let part = |p, n| std::slice::from_raw_parts(p, n);
    give(seal::seal(part(key, key_len), part(nonce, nonce_len), part(plain, len)), out)
}

/// Null if it wasn't sealed with this key, or was changed since.
///
/// # Safety
/// As above.
#[no_mangle]
pub unsafe extern "C" fn keyboard_unseal(
    key: *const u8,
    key_len: usize,
    file: *const u8,
    len: usize,
    out: *mut usize,
) -> *mut u8 {
    give(seal::open(std::slice::from_raw_parts(key, key_len), std::slice::from_raw_parts(file, len)), out)
}
