//! The part of the desktop app that isn't its window, for the app on a phone. shim.c calls these from Java.
//!
//! The page is in here, and so is the host that keeps the sealed files. An answer begins with one byte that says how it went,
//! as the codes of HTTP do: 0 for 200, 1 for 400, 2 for 404, 3 for 409 and 4 for 500. What comes after it is the answer, or why there is none.

use allodial_drive::page;
use allodial_drive::pass::Pass;
use std::path::Path;
use std::sync::OnceLock;
use suite_core::crypto::{open, seal, th, Key};
use suite_core::part;
use suite_host::disk::DiskHost;
use suite_host::server;

struct App {
    host: DiskHost,
    store: String,
}

static APP: OnceLock<App> = OnceLock::new();
/// Mail runs in a process of its own, where the files are never opened.
static PASS: OnceLock<Pass> = OnceLock::new();
const SALT: usize = 32;

type Answer = Result<Vec<u8>, (u8, String)>;

const OK: u8 = 0;
const ODD: u8 = 1;
const NOWHERE: u8 = 2;
const REFUSED: u8 = 3;
const TROUBLE: u8 = 4;

fn answer(what: u8, a: &[u8], b: &[u8]) -> Answer {
    let words = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
    let app = || APP.get().ok_or((TROUBLE, "the files aren't open".to_string()));
    match what {
        0 => begin(Path::new(&words(a)), &words(b)).map(|_| vec![]).map_err(|e| (TROUBLE, e)),
        // A file of the page, as its kind, its rules and itself, with a zero between them.
        1 => {
            let path = words(a);
            let given = if path == "/store" {
                page::store(&app()?.store)
            } else {
                page::find(&path).filter(|g| !g.body.is_empty()).ok_or((NOWHERE, "there is nothing here".into()))?
            };
            Ok([given.kind.as_bytes(), &[0], given.rules.as_bytes(), &[0], &given.body].concat())
        }
        2 => match server::reply(b, &app()?.host) {
            (s, body) if s.starts_with("200") => Ok(body),
            (s, body) => Err((
                if s.starts_with("400") {
                    ODD
                } else if s.starts_with("409") {
                    REFUSED
                } else {
                    TROUBLE
                },
                words(&body),
            )),
        },
        3 => PASS.get_or_init(Pass::default).answer(b).map_err(|e| (REFUSED, e)),
        4 => wrap(a, b).ok_or((TROUBLE, "this can't be sealed".into())),
        5 => unwrap(a, b).ok_or((REFUSED, "this isn't sealed with that key".into())),
        // What goes from one app to another on this phone (core/src/part.rs). The first byte says what of it.
        6 => {
            let (what, a) = a.split_first().ok_or((ODD, "nothing was asked".into()))?;
            part::run(*what, suite_host::guard::random, a, b).ok_or((REFUSED, "this can't be read".into()))
        }
        _ => Err((ODD, "not something this knows".into())),
    }
}

fn begin(home: &Path, phone: &str) -> Result<(), String> {
    if APP.get().is_some() {
        return Ok(());
    }
    if page::find("/engine.wasm").is_none_or(|e| e.body.is_empty()) {
        return Err("this app was built without its engine".into());
    }
    let (host, name) = allodial_drive::host(home).map_err(|e| e.to_string())?;
    let phone = phone.replace(['\n', '\r'], " ");
    let _ = APP.set(App { host, store: format!("{}\napp\n{}", name.trim(), phone.trim()) });
    Ok(())
}

/// Seals the key for the page's notes under one that the key store of the phone works out from `salt`. Each salt is used once.
fn wrap(from: &[u8], salt_and_key: &[u8]) -> Option<Vec<u8>> {
    let (salt, key) = salt_and_key.split_at_checked(SALT).filter(|(_, k)| k.len() == 32)?;
    Some([salt, &seal(&under(from, salt)?, key)].concat())
}

fn unwrap(from: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    let (salt, sealed) = sealed.split_at_checked(SALT)?;
    open(&under(from, salt)?, sealed).filter(|k| k.len() == 32)
}

fn under(from: &[u8], salt: &[u8]) -> Option<Key> {
    (from.len() == 32).then(|| th("allodial-suite/v0/phone-lock", &[from, salt]))
}

/// # Safety
/// `a` and `b` have as many bytes as they say. The answer has `out` bytes and goes back to `suite_free`.
#[no_mangle]
pub unsafe extern "C" fn suite_call(
    what: u8,
    a: *const u8,
    a_len: usize,
    b: *const u8,
    b_len: usize,
    out: *mut usize,
) -> *mut u8 {
    let (a, b) = (std::slice::from_raw_parts(a, a_len), std::slice::from_raw_parts(b, b_len));
    let (how, body) = match answer(what, a, b) {
        Ok(b) => (OK, b),
        Err((how, why)) => (how, why.into_bytes()),
    };
    let mut all = Vec::with_capacity(body.len() + 1);
    all.push(how);
    all.extend(body);
    let all = all.into_boxed_slice();
    *out = all.len();
    Box::into_raw(all).cast()
}

/// # Safety
/// Only for what `suite_call` gave, once.
#[no_mangle]
pub unsafe extern "C" fn suite_free(p: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, len)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_lock() {
        let (from, salt_and_key) = ([7; 32], [[1; 32], [2; 32]].concat());
        let sealed = answer(4, &from, &salt_and_key).unwrap();
        assert!(!sealed.windows(32).any(|w| w == [2; 32]));
        assert_eq!(answer(5, &from, &sealed).unwrap(), [2; 32]);
        assert!(answer(5, &[8; 32], &sealed).is_err());
        for i in 0..sealed.len() {
            let mut other = sealed.clone();
            other[i] ^= 1;
            assert!(answer(5, &from, &other).is_err());
        }
        for short in [0, 31, 32, 60, 79] {
            assert!(answer(5, &from, &sealed[..short]).is_err() && answer(5, &from[..31], &sealed).is_err());
        }
        assert!(answer(4, &from, &salt_and_key[1..]).is_err());
    }

    #[test]
    fn from_the_page() {
        let d = std::env::temp_dir().join(format!("allodial-phone-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        assert_eq!(answer(2, &[], &[0]).unwrap_err().0, TROUBLE);
        answer(0, d.to_str().unwrap().as_bytes(), b"Pixel\n9").unwrap();
        let store = String::from_utf8(answer(1, b"/store", &[]).unwrap()).unwrap();
        assert!(store.ends_with("\napp\nPixel 9"), "{store}");
        let index = String::from_utf8(answer(1, b"/", &[]).unwrap()).unwrap();
        assert!(index.starts_with("text/html; charset=utf-8\0default-src 'none'"));
        for none in ["", "/nothing", "/../Cargo.toml", "/lock", "http://a/"] {
            assert_eq!(answer(1, none.as_bytes(), &[]).unwrap_err().0, NOWHERE, "{none}");
        }
        assert_eq!(answer(2, &[], b"nonsense").unwrap_err().0, ODD);
        assert_eq!(answer(3, &[], b"nonsense").unwrap_err().0, REFUSED);
        assert!(answer(9, &[], &[]).is_err());
        std::fs::remove_dir_all(d).unwrap();
    }
}
