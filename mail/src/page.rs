//! The way in from the page's workers, the same as that of Drive's engine: a number for what is asked, bytes in, bytes out.
//! It is built for WASI only because `ring` takes its random numbers through that. The worker answers `random_get` with
//! `crypto.getRandomValues`, and if that fails or gives nothing, everything stops.

use crate::imap::{self, Reader};
use crate::json::Json;
use crate::line::Line;
use crate::read;
use std::cell::RefCell;
use std::collections::BTreeMap;

#[link(wasm_import_module = "page")]
extern "C" {
    fn complain(text: *const u8, len: usize);
}

#[derive(Default)]
struct State {
    input: Vec<u8>,
    out: Vec<u8>,
    lines: BTreeMap<u32, (Line, Reader)>,
    next: u32,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

#[no_mangle]
extern "C" fn start() {
    std::panic::set_hook(Box::new(|p| {
        // Where it was, and never what it was about.
        let at = p.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        unsafe { complain(at.as_ptr(), at.len()) }
    }));
}

#[no_mangle]
extern "C" fn room(n: usize) -> *mut u8 {
    STATE.with_borrow_mut(|s| {
        s.input = vec![0; n];
        s.input.as_mut_ptr()
    })
}

#[no_mangle]
extern "C" fn out() -> *const u8 {
    STATE.with_borrow(|s| s.out.as_ptr())
}

#[no_mangle]
extern "C" fn out_len() -> usize {
    STATE.with_borrow(|s| s.out.len())
}

/// 0 if it went well. Otherwise what came out says why not.
#[no_mangle]
extern "C" fn call(what: u32) -> u32 {
    STATE.with_borrow_mut(|s| {
        let input = std::mem::take(&mut s.input);
        let (ok, out) = match s.answer(what, &input) {
            Ok(b) => (0, b),
            Err(e) => (1, e.into_bytes()),
        };
        s.out = out;
        ok
    })
}

impl State {
    fn answer(&mut self, what: u32, input: &[u8]) -> Result<Vec<u8>, String> {
        let odd = || "The page asked for something odd.".to_string();
        if what == 0 {
            let (later, host) = input.split_first().ok_or_else(odd)?;
            let line = Line::open(std::str::from_utf8(host).map_err(|_| odd())?, *later == 1)?;
            self.next += 1;
            self.lines.insert(self.next, (line, Reader::default()));
            return Ok(self.next.to_string().into_bytes());
        }
        if what >= 20 {
            return read::answer(what, input);
        }
        let (id, rest) = input.split_first_chunk::<4>().ok_or_else(odd)?;
        let id = u32::from_be_bytes(*id);
        if what == 5 {
            self.lines.remove(&id);
            return Ok(vec![]);
        }
        let (line, reader) = self.lines.get_mut(&id).ok_or("This connection is over.")?;
        match what {
            1 => line.heard(rest),
            2 => line.say(rest).map(|_| vec![]),
            3 => Ok(line.wire()),
            4 => line.begin().map(|_| vec![]),
            // The same as 1, cut into the answers of an IMAP server.
            6 => {
                let plain = line.heard(rest)?;
                reader.feed(&plain);
                let (mut j, mut bytes) = (Json::default(), Vec::new());
                let mut trouble = None;
                j.list(|j| loop {
                    match reader.take() {
                        Ok(Some(a)) => imap::write(&a, j, &mut bytes),
                        Ok(None) => break,
                        Err(e) => {
                            trouble = Some(e);
                            break;
                        }
                    }
                });
                trouble.map_or_else(|| Ok(read::with_bytes(&j, &bytes)), Err)
            }
            _ => Err(odd()),
        }
    }
}
