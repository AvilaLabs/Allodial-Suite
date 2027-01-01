//! The way from the phone app to the commands. shim.c calls these three from Java.
//!
//! Both ways a message is a row of byte strings, each with four bytes for its length in front. An answer has one byte before
//! it, 0 if it went well and 1 if the rest is what to tell the person.

use std::path::Path;
use std::sync::OnceLock;
use suite_core::part;
use suite_messages::qr;
use suite_messages_run::app::App;

static APP: OnceLock<App> = OnceLock::new();

/// The thread that calls this goes before the camera and the pages, like the ones for the microphone and the speaker. The packets of a call
/// are of no use if they wait behind the pictures.
fn goes_first() {
    extern "C" {
        fn setpriority(which: i32, who: u32, to: i32) -> i32;
    }
    const THREAD: i32 = 0;
    // The number that Android calls THREAD_PRIORITY_URGENT_AUDIO. If it doesn't work, the thread is like any other.
    unsafe { setpriority(THREAD, 0, -19) };
}

fn parts(mut b: &[u8]) -> Option<Vec<Vec<u8>>> {
    let mut out = vec![];
    while !b.is_empty() {
        let (len, rest) = b.split_first_chunk::<4>()?;
        let (part, rest) = rest.split_at_checked(u32::from_be_bytes(*len) as usize)?;
        out.push(part.to_vec());
        b = rest;
    }
    Some(out)
}

fn answer(args: &[Vec<u8>]) -> Result<Vec<u8>, String> {
    let word = |i: usize| args.get(i).and_then(|b| std::str::from_utf8(b).ok()).unwrap_or_default();
    match word(0) {
        "open" => {
            let key = args.get(2).and_then(|k| k[..].try_into().ok()).ok_or("The key store gave no key.")?;
            if APP.get().is_none() {
                suite_messages_run::calls::first(goes_first);
                let app = App::open(Path::new(word(1)), key)?;
                let _ = APP.set(app);
            }
            Ok(vec![])
        }
        // One byte for the side, and one for each dot.
        "code" => {
            let c = qr::write(&word(1).to_ascii_uppercase()).ok_or("This doesn’t fit in a code.")?;
            let mut out = vec![c.side as u8];
            out.extend(c.dark.iter().map(|d| u8::from(*d)));
            Ok(out)
        }
        "read" => {
            let (w, h) = (word(2).parse().unwrap_or(0), word(3).parse().unwrap_or(0));
            Ok(args.get(1).and_then(|p| qr::read(p, w, h)).unwrap_or_default().into_bytes())
        }
        // What goes from one app to another on this phone (core/src/part.rs).
        "part" => {
            let raw = |i: usize| args.get(i).map(Vec::as_slice).unwrap_or_default();
            let what = word(1).parse().map_err(|_| "This isn’t a command.")?;
            part::run(what, suite_messages_run::random, raw(2), raw(3)).ok_or_else(|| "This can’t be read.".into())
        }
        _ => APP.get().ok_or("The notes aren’t open.")?.call(args),
    }
}

/// # Safety
/// `args` has `len` bytes. The answer has `out` bytes and goes back to `messages_free`.
#[no_mangle]
pub unsafe extern "C" fn messages_call(args: *const u8, len: usize, out: *mut usize) -> *mut u8 {
    let args = std::slice::from_raw_parts(args, len);
    let (first, body) = match parts(args).ok_or_else(|| "This isn’t a command.".into()).and_then(|a| answer(&a)) {
        Ok(b) => (0, b),
        Err(e) => (1, e.into_bytes()),
    };
    let mut all = Vec::with_capacity(body.len() + 1);
    all.push(first);
    all.extend(body);
    let all = all.into_boxed_slice();
    *out = all.len();
    Box::into_raw(all).cast()
}

/// # Safety
/// Only for what `messages_call` gave, once.
#[no_mangle]
pub unsafe extern "C" fn messages_free(p: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)));
}
