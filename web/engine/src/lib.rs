//! The engine as a browser runs it. The page asks for something with a number and some bytes, and gets bytes
//! back. There is nothing in here that decides anything. That is all in `suite_core::web`.

#![cfg(target_arch = "wasm32")]

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use suite_core::crypto::{open_note, open_piece, piece_name, seal_note, seal_piece, sha256, Hash, Key, Seal};
use suite_core::model::{FileData, Id};
use suite_core::rows::{hex, in_use, Keep, Outside};
use suite_core::web::{Change, New, Web};
use suite_core::wire::{Reader, Writer};
use suite_core::{keys, Fail, Result};
use suite_host::{read_piece, refusal, Ask, Carry, Far};

/// The words everybody knows, for looking around.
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

/// The notes are kept in memory as they are, and leave it sealed. Only the keys and `seal`, which opens the rest, leave
/// it as they are.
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
        let mut n = self.0.lock().expect("one thread");
        if name == "key" {
            n.roots = bytes.to_vec();
            n.todo.push(Write::Small(name.into(), bytes.to_vec()));
            return Ok(());
        }
        let sealed = n.seal(name.as_bytes(), bytes);
        n.small.insert(name.into(), bytes.to_vec());
        n.todo.push(Write::Small(name.into(), sealed));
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
    /// It is probably replaced again soon.
    soon: bool,
}

/// Where the keys came from.
#[derive(Clone, Copy, PartialEq, Eq)]
enum How {
    Words,
    /// The Allodial Key app gave them. The last one is the one it uses now.
    App,
    /// The test words, which everybody knows.
    Try,
}

const HOW: [(How, &str); 3] = [(How::Words, "words"), (How::App, "app"), (How::Try, "try")];

#[derive(Default)]
struct Engine {
    /// What somebody gave to open it, or to go on after a computer was stolen. It is only kept in memory.
    given: Option<(How, Vec<Key>)>,
    /// Opens the answer of the Allodial Key app.
    asked: Option<[u8; 32]>,
    how: Option<How>,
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
            0 => self.open(r)?.map_or("null".into(), |how| format!("\"{how}\"")).into(),
            1 => {
                let newer = self.how == Some(How::App) && self.next_keys().is_some();
                let web = self.web()?;
                web.round()?;
                let (mark, over, s) = (web.mark(), web.state().over, web.status().clone());
                let generation = web.generation();
                let new = self.seen.replace(mark) != Some(mark);
                let notes: Vec<String> = s.notes.iter().map(|n| text(n)).collect();
                let notes = notes.join(",");
                let (online, safe) = (s.online, s.safe);
                format!("{{\"new\":{new},\"over\":{over},\"newer\":{newer},\"generation\":{generation},\"online\":{online},\"safe\":{safe},\"notes\":[{notes}]}}")
                    .into()
            }
            2 => self.web()?.beat()?.to_string().into(),
            3 => self.writes(),
            4 => self.view()?.into(),
            5 => {
                let (sealed, key) = self.web()?.new_seal();
                self.next += 1;
                let soon = r.byte() == Some(1);
                let s = Sending { sealed, key, whole: Hash::default(), size: 0, parts: vec![], soon };
                self.sending.insert(self.next, s);
                self.next.to_string().into()
            }
            6 => {
                let s = r.num().and_then(|n| self.sending.get_mut(&n)).ok_or_else(odd)?;
                s.whole.add(r.0);
                s.size += r.0.len() as u64;
                s.parts.push(sha256(r.0));
                let p = seal_piece(&s.key, r.0);
                Ask::PutPiece { name: p.name, body: p.body, soon: s.soon }.write()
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
                // 0 only the new key, 1 the files go back as well, 2 only that, if it didn't work the first time.
                let what = r.byte().ok_or_else(odd)?;
                let back_to = if what > 0 { Some(r.num().ok_or_else(odd)?) } else { None };
                if self.how == Some(How::Try) {
                    self.given = Some((How::Try, self.keys_of(TEST_WORDS)?));
                }
                let mut there = what == 2;
                while !there {
                    let roots = self.next_keys().ok_or_else(|| Fail::Disk("the new key isn't here yet".into()))?;
                    // The app may be further ahead. With words it is always one step.
                    there = self.how != Some(How::App) || self.given.as_ref().is_none_or(|g| g.1.len() == roots.len());
                    self.web()?.next_key(&roots)?;
                }
                self.given = None; // so that a thief doesn't find the keys that come after this one
                                   // The key is changed by now, whatever comes of the files.
                match back_to.map_or(Ok(0), |when| self.web()?.go_back(when)) {
                    Ok(n) => n.to_string().into(),
                    Err(Fail::Crash) => return Err(Fail::Crash),
                    Err(_) => "-1".to_string().into(),
                }
            }
            13 => {
                let (gone, mut files) = (r.byte() == Some(1), Vec::new());
                while !r.is_empty() {
                    files.push(r.array().ok_or_else(odd)?);
                }
                self.web()?.remove(&files, gone)?.to_string().into()
            }
            14 => {
                let ready = self.give(r)?;
                if ready { "true" } else { "false" }.into()
            }
            15 => {
                let mut b = [0; 16];
                fill(&mut b);
                keys::new_words(&b).into()
            }
            16 => loop {
                let mut b = [0; 32];
                fill(&mut b);
                if let Some(to) = keys::ask(&b) {
                    self.asked = Some(b);
                    break to.iter().map(|x| format!("{x:02x}")).collect::<String>().into();
                }
            },
            17 => {
                // Only for the desktop app, whose folder goes on under the same key.
                let keys = self.web()?.roots().concat();
                format!("\"{}\"", keys.iter().map(|x| format!("{x:02x}")).collect::<String>()).into()
            }
            18 => {
                let days = r.num().and_then(|n| n.try_into().ok()).ok_or_else(odd)?;
                self.web()?.keep_for(days)?;
                vec![]
            }
            _ => return Err(odd()),
        })
    }

    fn keys_of(&self, words: &str) -> Result<Vec<Key>> {
        keys::roots(words, GENERATIONS - 1).map_err(Fail::Disk)
    }

    /// The keys up to the one after the one in use, if they are here.
    fn next_keys(&self) -> Option<Vec<Key>> {
        Some(self.given.as_ref()?.1.get(..self.web.as_ref()?.generation() as usize + 2)?.to_vec())
    }

    /// Takes the keys, from words or from the app. If it is open already they have to be the same ones and go on
    /// further. It says no if nobody has used the app's key for this yet, but maybe one from before.
    fn give(&mut self, r: &mut Reader) -> Result<bool> {
        let (how, roots) = match r.byte().ok_or_else(odd)? {
            0 => {
                let words = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                (How::Words, self.keys_of(&words)?)
            }
            1 => {
                let secret = self.asked.take().ok_or_else(|| Fail::Disk("this answer was used already".into()))?;
                let answer = keys::read_answer(&secret, r.0);
                (How::App, answer.ok_or_else(|| Fail::Disk("the answer from Allodial Key can't be read".into()))?.1)
            }
            _ => (How::Try, self.keys_of(TEST_WORDS)?),
        };
        if let Some(notes) = &self.notes {
            let now = notes.0.lock().expect("one thread").roots.as_chunks::<32>().0.to_vec();
            let mut both = roots.iter().zip(&now).filter(|(a, b)| **a != keys::UNKNOWN && **b != keys::UNKNOWN);
            if both.any(|(a, b)| a != b) {
                let what =
                    if how == How::App { "this Allodial Key isn't the one" } else { "these words aren't the ones" };
                return Err(Fail::Disk(format!("{what} that Drive was opened with")));
            }
            if roots.len() <= now.len() {
                let m = "Allodial Key still has the key from before. Replace the everyday key there first, on its Device page";
                return Err(Fail::Disk(m.into()));
            }
        }
        let unsure = self.notes.is_none() && roots[0] == keys::UNKNOWN;
        let ready = !unsure || in_use(&Far(Page), roots.last().expect("never empty"))?;
        self.given = Some((how, roots));
        Ok(ready)
    }

    /// Goes on from the notes, or starts with the keys that were given. Without either it says nothing.
    fn open(&mut self, r: &mut Reader) -> Result<Option<&'static str>> {
        let name = String::from_utf8(r.bytes().ok_or_else(odd)?.to_vec()).map_err(|_| odd())?;
        let (mut entries, mut small) = (Vec::new(), BTreeMap::new());
        for _ in 0..r.num().ok_or_else(odd)? {
            entries.push(r.bytes().ok_or_else(odd)?);
        }
        while !r.is_empty() {
            let place = r.bytes().ok_or_else(odd)?;
            small.insert(String::from_utf8(place.to_vec()).map_err(|_| odd())?, r.bytes().ok_or_else(odd)?);
        }
        let seal = small.remove("seal").and_then(|k| k.try_into().ok());
        let kept = small.remove("key").map(|k| k.as_chunks::<32>().0.to_vec()).filter(|k| !k.is_empty());
        let (how, roots) = match (kept, &self.given) {
            (Some(roots), _) => (None, roots),
            (None, Some((how, roots))) => (Some(*how), roots.clone()),
            (None, None) => return Ok(None),
        };
        let first = if how == Some(How::App) { roots.len() as u32 - 1 } else { 0 };
        let key: Key = seal.unwrap_or_else(|| {
            let mut b = [0; 32];
            fill(&mut b);
            b
        });
        let mut n = Notes { key, roots: roots.concat(), entries: vec![], small: BTreeMap::new(), todo: vec![] };
        n.todo.push(Write::Small("seal".into(), key.to_vec()));
        let damaged = || Fail::Disk("the notes in this browser are damaged".into());
        for (i, sealed) in entries.iter().enumerate() {
            n.entries.push(open_note(&key, &(i as u32).to_be_bytes(), sealed).ok_or_else(damaged)?);
        }
        for (place, sealed) in small {
            let b = open_note(&key, place.as_bytes(), sealed).ok_or_else(damaged)?;
            n.small.insert(place, b);
        }
        let notes = Shared(Arc::new(Mutex::new(n)));
        let out = Outside {
            numbers: suite_core::rows::COMPUTERS,
            host: Arc::new(Far(Page)),
            random: Box::new(fill),
            clock: Box::new(|| unsafe { clock() } as u64),
        };
        self.web = Some(Web::open(Box::new(notes.clone()), roots, first, out, &name)?);
        let mut keep: Box<dyn Keep> = Box::new(notes.clone());
        let how = match how {
            Some(how) => {
                keep.save("how", &[how as u8])?;
                how
            }
            None => HOW[usize::from(*keep.load("how")?.first().ok_or_else(damaged)?).min(2)].0,
        };
        if how != How::App {
            self.given = None;
        }
        (self.how, self.notes, self.seen) = (Some(how), Some(notes), None);
        Ok(HOW.iter().find(|h| h.0 == how).map(|h| h.1))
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
        let known = r.byte()?;
        let base = if known > 0 { Some(r.array()?) } else { None };
        let with = if known > 1 { Some(r.array()?) } else { None };
        let goes_on = r.byte()? == 1;
        Some(Change { file, place, content, base, with, goes_on })
    }

    fn pieces(&mut self, r: &mut Reader) -> Result<(Seal, FileData)> {
        let (file, version) = r.array().zip(r.array()).ok_or_else(odd)?;
        self.web()?.pieces(file, version).ok_or_else(|| Fail::Disk("there is no such version".into()))
    }

    fn view(&mut self) -> Result<String> {
        let web = self.web()?;
        let mut out = format!("{{\"me\":{},\"keep\":{},\"files\":[", who(web.me()), web.state().keeps());
        for (i, f) in web.show().iter().enumerate() {
            let id = |i: &Option<Id>| i.map_or("null".into(), |i| format!("\"{}\"", hex(&i)));
            let comma = if i > 0 { "," } else { "" };
            let (folder, moving, clash) = (f.is_folder, f.moving, id(&f.clash));
            out += &format!("{comma}{{\"id\":\"{}\",\"folder\":{folder},\"moving\":{moving},", hex(&f.id));
            out += &format!("\"apart\":{},\"base\":{},", f.apart, id(&f.base));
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
