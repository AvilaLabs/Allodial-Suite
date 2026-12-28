//! The engine as a browser runs it. The page asks for something with a number and some bytes, and gets bytes
//! back. There is nothing in here that decides anything. That is all in `suite_core::web`.

#![cfg(target_arch = "wasm32")]

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use suite_core::crypto::{open_note, open_piece, piece_name, seal_note, seal_piece, sha256, th, Hash, Key, Seal};
use suite_core::keys::Numbered;
use suite_core::model::{FileData, Id};
use suite_core::rows::{hex, in_use, known_keys, note_keys, Keep, Outside};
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

/// The notes are kept in memory as they are, and leave it sealed under `key`. That one is sealed under the root in use,
/// and the root itself only leaves if there is a `lock` that isn't kept in the same place. Otherwise somebody has to give
/// it again at each start.
struct Notes {
    key: Key,
    lock: Option<Key>,
    how: How,
    /// The root in use, with its number at Allodial Key.
    root: Numbered,
    /// Every root that was given, to know their numbers.
    given: Vec<Numbered>,
    entries: Vec<Vec<u8>>,
    small: BTreeMap<String, Vec<u8>>,
    todo: Vec<Write>,
}

/// These aren't sealed under `key`, since they are what it takes to get to it.
const OUTSIDE: [&str; 4] = ["key", "seal", "how", "root"];

#[derive(Clone)]
struct Shared(Arc<Mutex<Notes>>);

fn seal_under(key: &Key, place: &[u8], plain: &[u8]) -> Vec<u8> {
    let mut salt = [0; 24];
    fill(&mut salt);
    seal_note(key, place, salt, plain)
}

fn over_notes(root: &Key) -> Key {
    th("allodial-suite/v0/notes-key", &[root])
}

impl Notes {
    fn seal(&self, place: &[u8], plain: &[u8]) -> Vec<u8> {
        seal_under(&self.key, place, plain)
    }

    /// What it takes to get in the next time. All of it is written at once.
    fn way_in(&mut self) {
        let (number, root) = self.root;
        let mut small = |name: &str, b: Vec<u8>| self.todo.push(Write::Small(name.into(), b));
        small("seal", seal_under(&over_notes(&root), b"seal", &self.key));
        small("how", [&[self.how as u8][..], &number.to_be_bytes()].concat());
        if let Some(lock) = &self.lock {
            small("root", seal_under(lock, b"root", &root));
        }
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
        let sealed = n.seal(name.as_bytes(), bytes);
        n.small.insert(name.into(), bytes.to_vec());
        n.todo.push(Write::Small(name.into(), sealed));
        Ok(())
    }

    fn load(&self, name: &str) -> Result<Vec<u8>> {
        let n = self.0.lock().expect("one thread");
        n.small.get(name).cloned().ok_or_else(|| Fail::Disk("part of the notes is missing".into()))
    }

    fn keys(&mut self, roots: &[Key]) -> Result<()> {
        let mut n = self.0.lock().expect("one thread");
        let (root, note) = (*roots.last().expect("there is always one in use"), note_keys(roots));
        let number = n.given.iter().find(|g| g.1 == root).map_or(n.root.0, |g| g.0);
        n.root = (number, root);
        n.small.insert("key".into(), note.clone());
        n.todo.push(Write::Small("key".into(), note));
        n.way_in();
        Ok(())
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
    /// What somebody gave to open it, or to go on after a computer was stolen, the oldest first. It is only kept in
    /// memory.
    given: Option<(How, Vec<Numbered>)>,
    /// The same, while somebody still has to say that it is right.
    offered: Option<(How, Vec<Numbered>)>,
    /// There are notes, and this is what they say about the key. It has to be given first.
    locked: Option<(How, u32, Vec<u8>)>,
    /// Opens the answer of the Allodial Key app.
    asked: Option<[u8; 32]>,
    how: Option<How>,
    web: Option<Web>,
    notes: Option<Shared>,
    sending: BTreeMap<u64, Sending>,
    next: u64,
    seen: Option<(u64, u64, bool)>,
    /// Whether another computer went on with one of the keys that were given.
    fits: Option<bool>,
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
            0 => self.open(r)?.into(),
            1 => {
                self.web()?.round()?;
                let (newer, number) = (self.ready_to_go_on()?, self.number());
                let web = self.web()?;
                let (mark, over, s) = (web.mark(), web.state().over, web.status().clone());
                let generation = web.generation();
                let new = self.seen.replace(mark) != Some(mark);
                let notes: Vec<String> = s.notes.iter().map(|n| text(n)).collect();
                let notes = notes.join(",");
                let (online, safe) = (s.online, s.safe);
                format!("{{\"new\":{new},\"over\":{over},\"newer\":{newer},\"generation\":{generation},\"number\":{number},\"online\":{online},\"safe\":{safe},\"notes\":[{notes}]}}")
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
                    self.given = Some((How::Try, Self::from_words(TEST_WORDS)?));
                }
                let mut more = what != 2;
                while more {
                    let mut roots = self.later().ok_or_else(|| Fail::Disk("the new key isn't here yet".into()))?;
                    let app = self.how == Some(How::App);
                    if !app {
                        roots.truncate(2); // words lead to every key there will ever be, so it is one at a time
                    }
                    if let (Some(n), Some(g)) = (&self.notes, &self.given) {
                        n.0.lock().expect("one thread").given.extend(&g.1);
                    }
                    let web = self.web()?;
                    web.next_key(&roots)?;
                    // Another computer may have gone on more than once.
                    more = if app { self.later().is_some() } else { web.state().over };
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
                let how = self.give(r)?;
                let newest = self.offered.iter().chain(&self.given).flat_map(|g| g.1.last()).map(|k| k.0).next();
                format!("{{\"key\":\"{how}\",\"newest\":{}}}", newest.unwrap_or(0)).into()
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
            19 => {
                self.given = self.offered.take().or(self.given.take());
                vec![]
            }
            _ => return Err(odd()),
        })
    }

    fn from_words(words: &str) -> Result<Vec<Numbered>> {
        keys::from_words(words, GENERATIONS - 1).map_err(Fail::Disk)
    }

    /// Whether the app gave a later key already. If another computer has gone on, it has to be the one that took.
    fn ready_to_go_on(&mut self) -> Result<bool> {
        let Some(later) = self.later().filter(|_| self.how == Some(How::App)) else { return Ok(false) };
        if !self.web()?.state().over {
            return Ok(true);
        }
        if self.fits.is_none() && self.web()?.status().online {
            self.fits = Some(in_use(&Far(Page), &later[1..])?.contains(&true));
        }
        Ok(self.fits == Some(true))
    }

    fn number(&self) -> u32 {
        self.notes.as_ref().map_or(0, |n| n.0.lock().expect("one thread").root.0)
    }

    /// The key in use and those that come after it, if any of them are here.
    fn later(&self) -> Option<Vec<Key>> {
        self.after(&self.given.as_ref()?.1)
    }

    fn after(&self, given: &[Numbered]) -> Option<Vec<Key>> {
        let known = self.web.as_ref()?.roots();
        let from = given.iter().position(|g| Some(&g.1) == known.last()).map_or(0, |at| at + 1);
        let later = given[from..].iter().map(|g| g.1).filter(|k| !known.contains(k));
        let all: Vec<Key> = known.last().copied().into_iter().chain(later).collect();
        (all.len() > 1).then_some(all)
    }

    /// Takes the keys, from words or from the app, and says if they do. The page asks somebody first if they don't.
    ///
    ///   ready    they do
    ///   new      nobody has used these for Drive yet, but maybe earlier ones
    ///   older    the notes here are under an earlier one
    ///   between  another computer has gone on with one that lies in between
    ///   other    nothing here shows that they belong to the same person
    fn give(&mut self, r: &mut Reader) -> Result<&'static str> {
        let (how, keys) = match r.byte().ok_or_else(odd)? {
            0 => {
                let words = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                (How::Words, Self::from_words(&words)?)
            }
            1 => {
                let secret = self.asked.take().ok_or_else(|| Fail::Disk("this answer was used already".into()))?;
                let answer = keys::from_app(&secret, r.0);
                (How::App, answer.ok_or_else(|| Fail::Disk("the answer from Allodial Key can't be read".into()))?)
            }
            _ => (How::Try, Self::from_words(TEST_WORDS)?),
        };
        let says = self.judge(how, &keys)?;
        self.fits = None;
        if says == "ready" {
            (self.given, self.offered) = (Some((how, keys)), None);
        } else {
            self.offered = Some((how, keys));
        }
        Ok(says)
    }

    fn judge(&self, how: How, keys: &[Numbered]) -> Result<&'static str> {
        let app = how == How::App;
        let wrong = || {
            let what = if app { "this Allodial Key isn't the one" } else { "these words aren't the ones" };
            Err(Fail::Disk(format!("{what} that Drive was opened with")))
        };
        let (newest, all) = (keys.last().ok_or_else(odd)?.0, keys.iter().map(|k| k.1).collect::<Vec<_>>());
        if self.web.is_none() {
            return match &self.locked {
                Some((_, _, note)) if known_keys(&all, note).is_some() => Ok("ready"),
                Some((_, number, _)) if app && newest > *number => Ok("older"),
                Some(_) => wrong(),
                None if !app || newest == 0 || in_use(&Far(Page), &all)?.contains(&true) => Ok("ready"),
                None => Ok("new"),
            };
        }
        let web = self.web.as_ref().expect("just looked");
        let same = web.roots().last().is_some_and(|r| all.contains(r));
        if !app {
            return if same { Ok("ready") } else { wrong() };
        }
        let number = self.number();
        if newest < number {
            return wrong();
        }
        let Some(later) = self.after(keys) else {
            let m =
                "Allodial Key still has the key from before. Replace the everyday key there first, on its Device page";
            return Err(Fail::Disk(m.into()));
        };
        if web.state().over {
            if in_use(&Far(Page), &later[1..])?.contains(&true) {
                return Ok("ready");
            }
            if (number + 1..newest).any(|n| keys.iter().all(|k| k.0 != n)) {
                return Ok("between");
            }
        }
        Ok(if same { "ready" } else { "other" })
    }

    /// Goes on from the notes, or starts with the keys that were given. If it takes a key first, it says so.
    fn open(&mut self, r: &mut Reader) -> Result<String> {
        let name = String::from_utf8(r.bytes().ok_or_else(odd)?.to_vec()).map_err(|_| odd())?;
        let lock: Option<Key> = r.bytes().ok_or_else(odd)?.try_into().ok();
        let (mut entries, mut small) = (Vec::new(), BTreeMap::new());
        for _ in 0..r.num().ok_or_else(odd)? {
            entries.push(r.bytes().ok_or_else(odd)?);
        }
        while !r.is_empty() {
            let place = r.bytes().ok_or_else(odd)?;
            small.insert(String::from_utf8(place.to_vec()).map_err(|_| odd())?, r.bytes().ok_or_else(odd)?);
        }
        let damaged = || Fail::Disk("the notes in this browser are damaged".into());
        let [note, seal, kept, locked] = OUTSIDE.map(|name| small.remove(name));
        let mut n = Notes {
            key: [0; 32],
            lock,
            how: How::Words,
            root: (0, [0; 32]),
            given: self.given.iter().flat_map(|g| g.1.clone()).collect(),
            entries: vec![],
            small: BTreeMap::new(),
            todo: vec![],
        };
        let (roots, first) = if let Some(note) = note {
            let (how, number) = kept.and_then(|b| b.split_first()).ok_or_else(damaged)?;
            n.how = HOW.get(usize::from(*how)).ok_or_else(damaged)?.0;
            n.root.0 = u32::from_be_bytes(number.try_into().map_err(|_| damaged())?);
            let own = lock.zip(locked).and_then(|(lock, b)| open_note(&lock, b"root", b)?.try_into().ok());
            if n.how == How::Try {
                n.given = Self::from_words(TEST_WORDS)?;
            }
            let have: Vec<Key> = n.given.iter().map(|g| g.1).chain(own).collect();
            let Some(all) = known_keys(&have, note) else {
                self.locked = Some((n.how, n.root.0, note.to_vec()));
                let how = HOW[n.how as usize].1;
                return Ok(format!("{{\"locked\":\"{how}\",\"number\":{}}}", n.root.0));
            };
            n.root.1 = *all.last().expect("never empty");
            let seal = seal.and_then(|b| open_note(&over_notes(&n.root.1), b"seal", b)).ok_or_else(damaged)?;
            n.key = seal.try_into().map_err(|_| damaged())?;
            n.small.insert("key".into(), note.to_vec());
            (have, 0)
        } else {
            let Some((how, given)) = &self.given else { return Ok("{\"locked\":null}".into()) };
            n.how = *how;
            fill(&mut n.key);
            (given.iter().map(|g| g.1).collect(), if *how == How::App { given.len() as u32 - 1 } else { 0 })
        };
        for (i, sealed) in entries.iter().enumerate() {
            n.entries.push(open_note(&n.key, &(i as u32).to_be_bytes(), sealed).ok_or_else(damaged)?);
        }
        for (place, sealed) in small {
            let b = open_note(&n.key, place.as_bytes(), sealed).ok_or_else(damaged)?;
            n.small.insert(place, b);
        }
        let how = n.how;
        if n.small.contains_key("key") {
            n.way_in(); // the lock may be another one than the last time
        }
        let notes = Shared(Arc::new(Mutex::new(n)));
        let out = Outside {
            numbers: suite_core::rows::COMPUTERS,
            host: Arc::new(Far(Page)),
            random: Box::new(fill),
            clock: Box::new(|| unsafe { clock() } as u64),
        };
        self.web = Some(Web::open(Box::new(notes.clone()), roots, first, out, &name)?);
        if how != How::App {
            self.given = None;
        }
        (self.how, self.notes, self.seen, self.locked) = (Some(how), Some(notes), None, None);
        Ok(format!("{{\"open\":\"{}\"}}", HOW[how as usize].1))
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
