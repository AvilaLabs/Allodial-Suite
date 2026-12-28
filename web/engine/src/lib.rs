//! The engine as a browser runs it. The page asks for something with a number and some bytes, and gets bytes
//! back. There is nothing in here that decides anything. That is all in `suite_core::web`.

#![cfg(target_arch = "wasm32")]

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use suite_core::crypto::{open_note, open_piece, piece_name, seal_note, seal_piece, sha256, th, Hash, Key, Seal};
use suite_core::model::{FileData, Id};
use suite_core::rows::{hex, Keep, Outside};
use suite_core::web::{Change, New, Web};
use suite_core::wire::{Reader, Writer};
use suite_core::{keys, Fail, Result};
use suite_host::{read_piece, refusal, Ask, Carry, Far};

/// The words everybody knows. This version takes no others, so nobody's own can end up in it.
const TEST_WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const GENERATIONS: u32 = 16;

#[link(wasm_import_module = "page")]
extern "C" {
    /// Takes a request to the host. 0 if it can't be reached, 1 if it answered, 2 if it refused. `answered`
    /// says how long the answer is and `take` puts it into memory.
    fn carry(request: *const u8, len: usize) -> u32;
    fn answered() -> usize;
    fn take(to: *mut u8);
    fn random(to: *mut u8, len: usize);
    fn clock() -> f64;
    fn complain(text: *const u8, len: usize);
}

fn fill(b: &mut [u8]) {
    unsafe { random(b.as_mut_ptr(), b.len()) }
}

struct Page;

impl Carry for Page {
    fn carry(&self, request: &[u8]) -> Result<Vec<u8>> {
        let how = unsafe { carry(request.as_ptr(), request.len()) };
        if how == 0 {
            return Err(Fail::Host("can't be reached".into()));
        }
        let mut b = vec![0; unsafe { answered() }];
        unsafe { take(b.as_mut_ptr()) };
        if how == 1 {
            Ok(b)
        } else {
            Err(refusal(&b))
        }
    }
}

// ---- notes --------------------------------------------------------------------------------------------

/// Something the page still has to write into the storage of the browser.
enum Write {
    Entry(u32, Vec<u8>),
    /// Entries from this one on are removed.
    Cut(u32),
    Small(String, Vec<u8>),
}

/// The notes are kept in memory as they are, and leave it sealed.
struct Notes {
    key: Key,
    roots: Vec<u8>,
    entries: Vec<Vec<u8>>,
    small: BTreeMap<String, Vec<u8>>,
    todo: Vec<Write>,
}

#[derive(Clone)]
struct Shared(Arc<Mutex<Notes>>);

impl Notes {
    fn seal(&self, place: &[u8], plain: &[u8]) -> Vec<u8> {
        let mut salt = [0; 24];
        fill(&mut salt);
        seal_note(&self.key, place, salt, plain)
    }
}

impl Keep for Shared {
    fn entries(&self) -> Result<Vec<u8>> {
        Ok(self.0.lock().expect("one thread").entries.concat())
    }

    fn add(&mut self, bytes: &[u8]) -> Result<()> {
        let mut n = self.0.lock().expect("one thread");
        let at = n.entries.len() as u32;
        let sealed = n.seal(&at.to_be_bytes(), bytes);
        n.entries.push(bytes.to_vec());
        n.todo.push(Write::Entry(at, sealed));
        Ok(())
    }

    fn cut(&mut self, len: u64) -> Result<()> {
        let mut n = self.0.lock().expect("one thread");
        let mut all = 0;
        let keep = n.entries.iter().take_while(|e| {
            all += e.len() as u64;
            all <= len
        });
        let keep = keep.count();
        n.entries.truncate(keep);
        n.todo.push(Write::Cut(keep as u32));
        Ok(())
    }

    fn save(&mut self, name: &str, bytes: &[u8]) -> Result<()> {
        // The keys come from the words each time, and aren't written anywhere.
        if name != "key" {
            let mut n = self.0.lock().expect("one thread");
            let sealed = n.seal(name.as_bytes(), bytes);
            n.small.insert(name.into(), bytes.to_vec());
            n.todo.push(Write::Small(name.into(), sealed));
        }
        Ok(())
    }

    fn load(&self, name: &str) -> Result<Vec<u8>> {
        let n = self.0.lock().expect("one thread");
        if name == "key" {
            return Ok(n.roots.clone());
        }
        n.small.get(name).cloned().ok_or_else(|| Fail::Disk("part of the notes is missing".into()))
    }
}

// ---- what the page can ask for ------------------------------------------------------------------------

/// A file on its way to the host.
struct Sending {
    sealed: (u32, Id),
    key: Seal,
    whole: Hash,
    size: u64,
    parts: Vec<[u8; 32]>,
}

#[derive(Default)]
struct Engine {
    web: Option<Web>,
    notes: Option<Shared>,
    sending: BTreeMap<u64, Sending>,
    next: u64,
    seen: Option<(u64, u64, bool)>,
}

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::default();
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn odd() -> Fail {
    Fail::Disk("the page asked for something that makes no sense".into())
}

impl Engine {
    fn web(&mut self) -> Result<&mut Web> {
        self.web.as_mut().ok_or_else(|| Fail::Disk("it isn't open yet".into()))
    }

    fn call(&mut self, what: u32, r: &mut Reader) -> Result<Vec<u8>> {
        Ok(match what {
            0 => {
                self.open(r)?;
                vec![]
            }
            1 => {
                let web = self.web()?;
                web.round()?;
                let (mark, over, s) = (web.mark(), web.state().over, web.status().clone());
                let new = self.seen.replace(mark) != Some(mark);
                let notes: Vec<String> = s.notes.iter().map(|n| text(n)).collect();
                let notes = notes.join(",");
                let (online, safe) = (s.online, s.safe);
                format!("{{\"new\":{new},\"over\":{over},\"online\":{online},\"safe\":{safe},\"notes\":[{notes}]}}")
                    .into()
            }
            2 => self.web()?.beat()?.to_string().into(),
            3 => self.writes(),
            4 => self.view()?.into(),
            5 => {
                let (sealed, key) = self.web()?.new_seal();
                self.next += 1;
                let s = Sending { sealed, key, whole: Hash::default(), size: 0, parts: vec![] };
                self.sending.insert(self.next, s);
                self.next.to_string().into()
            }
            6 => {
                let s = r.num().and_then(|n| self.sending.get_mut(&n)).ok_or_else(odd)?;
                s.whole.add(r.0);
                s.size += r.0.len() as u64;
                s.parts.push(sha256(r.0));
                let p = seal_piece(&s.key, r.0);
                Ask::PutPiece { name: p.name, body: p.body }.write()
            }
            7 => {
                if let Some(s) = self.sending.remove(&r.num().ok_or_else(odd)?) {
                    self.web()?.stored(s.parts.len() as u64);
                }
                vec![]
            }
            8 => {
                let mut list = Vec::new();
                while !r.is_empty() {
                    list.push(self.change(r).ok_or_else(odd)?);
                }
                let new = self.web()?.change(&list)?;
                let new: Vec<String> = new.iter().map(|(f, v)| format!("\"{}\":\"{}\"", hex(f), hex(v))).collect();
                format!("{{{}}}", new.join(",")).into()
            }
            9 => self.pieces(r)?.1.parts.len().to_string().into(),
            10 => {
                let (key, f) = self.pieces(r)?;
                let hash = r.num().and_then(|n| f.parts.get(n as usize)).ok_or_else(odd)?;
                Ask::GetPiece(piece_name(&key, hash)).write()
            }
            11 => {
                let (key, f) = self.pieces(r)?;
                let hash = r.num().and_then(|n| f.parts.get(n as usize)).ok_or_else(odd)?;
                let body = read_piece(r.0.to_vec()).flatten();
                let body = body.ok_or_else(|| Fail::Lost("doesn't have all of this file any more".into()))?;
                open_piece(&key, hash, &body).ok_or_else(|| Fail::Lost("gave back a damaged piece".into()))?
            }
            12 => {
                let web = self.web()?;
                let back_to = if r.byte() == Some(1) { r.num() } else { None };
                let roots = keys::roots(TEST_WORDS, GENERATIONS - 1).map_err(Fail::Disk)?;
                let up_to = web.generation() as usize + 2;
                let roots = roots.get(..up_to).ok_or_else(|| Fail::Disk("there is no key after this one".into()))?;
                web.next_key(roots, back_to)?.to_string().into()
            }
            13 => {
                let (gone, mut files) = (r.byte() == Some(1), Vec::new());
                while !r.is_empty() {
                    files.push(r.array().ok_or_else(odd)?);
                }
                self.web()?.remove(&files, gone)?.to_string().into()
            }
            _ => return Err(odd()),
        })
    }

    fn open(&mut self, r: &mut Reader) -> Result<()> {
        let name = String::from_utf8(r.bytes().ok_or_else(odd)?.to_vec()).map_err(|_| odd())?;
        let roots = keys::roots(TEST_WORDS, GENERATIONS - 1).map_err(Fail::Disk)?;
        let key = th("allodial-suite/v0/browser-notes", &[&roots[0]]);
        let mut n = Notes { key, roots: roots.concat(), entries: vec![], small: BTreeMap::new(), todo: vec![] };
        let damaged = || Fail::Disk("the notes in this browser are damaged".into());
        for i in 0..r.num().ok_or_else(odd)? as u32 {
            let sealed = r.bytes().ok_or_else(odd)?;
            n.entries.push(open_note(&key, &i.to_be_bytes(), sealed).ok_or_else(damaged)?);
        }
        while !r.is_empty() {
            let place = r.bytes().ok_or_else(odd)?;
            let b = open_note(&key, place, r.bytes().ok_or_else(odd)?).ok_or_else(damaged)?;
            n.small.insert(String::from_utf8(place.to_vec()).map_err(|_| odd())?, b);
        }
        let notes = Shared(Arc::new(Mutex::new(n)));
        let out = Outside {
            numbers: suite_core::rows::COMPUTERS,
            host: Arc::new(Far(Page)),
            random: Box::new(fill),
            clock: Box::new(|| unsafe { clock() } as u64),
        };
        self.web = Some(Web::open(Box::new(notes.clone()), roots, out, &name)?);
        self.notes = Some(notes);
        self.seen = None;
        Ok(())
    }

    /// What has to be written, and it is the page's from here on.
    fn writes(&mut self) -> Vec<u8> {
        let mut w = Writer::default();
        let Some(notes) = &self.notes else { return w.0 };
        for t in std::mem::take(&mut notes.0.lock().expect("one thread").todo) {
            let (kind, place, body) = match t {
                Write::Entry(n, b) => (0, n.to_string(), b),
                Write::Cut(n) => (1, n.to_string(), vec![]),
                Write::Small(name, b) => (2, name, b),
            };
            w.byte(kind);
            w.bytes(place.as_bytes());
            w.bytes(&body);
        }
        w.0
    }

    fn change(&mut self, r: &mut Reader) -> Option<Change> {
        let file = r.array()?;
        let place = match r.byte()? {
            0 => None,
            1 => Some((None, r.bytes()?.to_vec())),
            _ => Some((Some(r.array()?), r.bytes()?.to_vec())),
        };
        let content = match r.byte()? {
            0 => None,
            1 => Some(New::Folder),
            2 => Some(New::Deleted),
            3 => {
                let s = self.sending.get(&r.num()?)?;
                let modified = (r.num()? as i64, 0);
                let (size, hash, parts) = (s.size, s.whole.clone().end(), s.parts.clone());
                Some(New::File(FileData { size, hash, executable: false, modified, sealed: s.sealed, parts }))
            }
            _ => Some(New::Like(r.array()?, r.array()?)),
        };
        let base = if r.byte()? == 1 { Some(r.array()?) } else { None };
        Some(Change { file, place, content, base })
    }

    fn pieces(&mut self, r: &mut Reader) -> Result<(Seal, FileData)> {
        let (file, version) = r.array().zip(r.array()).ok_or_else(odd)?;
        self.web()?.pieces(file, version).ok_or_else(|| Fail::Disk("there is no such version".into()))
    }

    fn view(&mut self) -> Result<String> {
        let web = self.web()?;
        let mut out = format!("{{\"me\":{},\"files\":[", who(web.me()));
        for (i, f) in web.show().iter().enumerate() {
            let id = |i: &Option<Id>| i.map_or("null".into(), |i| format!("\"{}\"", hex(&i)));
            let comma = if i > 0 { "," } else { "" };
            let (folder, moving, clash) = (f.is_folder, f.moving, id(&f.clash));
            out += &format!("{comma}{{\"id\":\"{}\",\"folder\":{folder},\"moving\":{moving},", hex(&f.id));
            out += &format!("\"clash\":{clash},\"head\":\"{}\",\"life\":[", hex(&f.head));
            for (i, m) in f.life.iter().enumerate() {
                let comma = if i > 0 { "," } else { "" };
                let (name, folder) = (text(&m.name), id(&m.folder));
                out += &format!("{comma}[{},{},\"{}\",{name},{folder},", m.at, who(m.by), m.what);
                out += &format!("{},\"{}\",{},\"{}\"]", m.gone, hex(&m.version), m.size, hex(&m.hash));
            }
            out += "]}";
        }
        out += "],\"computers\":[";
        for (i, c) in web.computers().iter().enumerate() {
            let comma = if i > 0 { "," } else { "" };
            out += &format!("{comma}[{},{},{},{}]", who(c.id), text(&c.name), c.seen, c.behind);
        }
        Ok(out + "]}")
    }
}

/// One number for the page.
fn who((computer, before): (u8, u32)) -> u32 {
    before * 256 + u32::from(computer)
}

/// As JSON has it.
fn text(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            c if c < ' ' => out += &format!("\\u{:04x}", c as u32),
            c => out.push(c),
        }
    }
    out + "\""
}

// ---- the way in ---------------------------------------------------------------------------------------

/// Room for what the page wants to say. `call` takes it back.
#[no_mangle]
pub extern "C" fn room(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// 0 if it was done, 1 if it wasn't, 2 if the host is the reason, so that it may work later.
///
/// # Safety
/// `at` has to come from `room` with the same length.
#[no_mangle]
pub unsafe extern "C" fn call(what: u32, at: *mut u8, len: usize) -> u32 {
    std::panic::set_hook(Box::new(|p| {
        let s = p.to_string();
        unsafe { complain(s.as_ptr(), s.len()) }
    }));
    let input = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, len)) };
    let r = ENGINE.with(|e| e.borrow_mut().call(what, &mut Reader(&input)));
    let (how, out) = match r {
        Ok(b) => (0, b),
        Err(Fail::Host(m)) => (2, m.into()),
        Err(Fail::Lost(m)) => (1, format!("The host {m}").into()),
        Err(Fail::Disk(m)) => (1, m.into()),
        Err(Fail::Crash) => (1, vec![]),
    };
    OUT.with(|o| *o.borrow_mut() = out);
    how
}

#[no_mangle]
pub extern "C" fn out() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn out_len() -> usize {
    OUT.with(|o| o.borrow().len())
}
