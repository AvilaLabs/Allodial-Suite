//! The engine as a browser runs it. The page asks for something with a number and some bytes, and gets bytes
//! back. There is nothing in here that decides anything. That is all in `suite_core::web`.

#![cfg(target_arch = "wasm32")]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use suite_core::crypto::{open_note, open_piece, piece_name, seal_note, seal_piece, sha256, th, Hash, Key, Seal};
use suite_core::cut::cut;
use suite_core::device;
use suite_core::host::{Have, Host, Name, Plan, Room};
use suite_core::keys::Numbered;
use suite_core::meet::Lead;
use suite_core::model::{FileData, Id};
use suite_core::plan::{self, List, State};
use suite_core::rows::{
    hex, in_use, is_readable, known_host, known_keys, note_keys, place_id, place_secret, Keep, Outside,
};
use suite_core::share::{self, Offer, Sharing};
use suite_core::web::{Change, New, Web};
use suite_core::wire::{Reader, Writer};
use suite_core::{keys, part, Fail, Result};
use suite_host::{read_piece, refused, within, Ask, Carry, Far, SHOWN};

/// Keys are copied from one list to the next, and no list wipes itself when it goes. So blocks are wiped as they are given back. The
/// longest list of keys is an answer of the Allodial Key app, with 36 bytes for each. Larger blocks than this hold pieces of files and
/// lists of what is in Drive, and wiping those would only take time.
struct Wiping;

const SMALL: usize = 64 * 1024;

unsafe impl GlobalAlloc for Wiping {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, at: *mut u8, layout: Layout) {
        unsafe {
            if layout.size() <= SMALL {
                device::wipe(std::slice::from_raw_parts_mut(at, layout.size()));
            }
            System.dealloc(at, layout)
        }
    }

    unsafe fn realloc(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        unsafe {
            if layout.size() > SMALL {
                return System.realloc(at, layout, size);
            }
            let new = System.alloc(Layout::from_size_align_unchecked(size, layout.align()));
            if !new.is_null() {
                std::ptr::copy_nonoverlapping(at, new, layout.size().min(size));
                self.dealloc(at, layout);
            }
            new
        }
    }
}

#[global_allocator]
static MEMORY: Wiping = Wiping;

/// The words everybody knows, for looking around.
const TEST_WORDS: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const GENERATIONS: u32 = 16;
/// Allodial Key takes so many numbers of earlier keys at once.
const EARLIER: usize = 8;

#[link(wasm_import_module = "page")]
extern "C" {
    /// Takes a request to the host. 0 if it can't be reached, 1 if it answered, and the status of HTTP if it refused. `answered`
    /// says how long the answer is and `take` puts it into memory.
    fn carry(request: *const u8, len: usize) -> u32;
    fn answered() -> usize;
    fn take(to: *mut u8);
    fn random(to: *mut u8, len: usize);
    fn clock() -> f64;
    fn complain(text: *const u8, len: usize);
}

/// From the random source of the system. If it gave nothing, everything stops here, since a key or a salt of zeros is worse.
fn fill(b: &mut [u8]) {
    unsafe { random(b.as_mut_ptr(), b.len()) }
    assert!(b.len() < 16 || b.iter().any(|x| *x != 0), "this browser gives no random numbers");
}

struct Page;

impl Carry for Page {
    fn carry(&self, request: &[u8]) -> Result<Vec<u8>> {
        let how = unsafe { carry(request.as_ptr(), request.len()) };
        if how == 0 {
            return Err(Fail::Away("can't be reached".into()));
        }
        let mut b = vec![0; unsafe { answered() }];
        unsafe { take(b.as_mut_ptr()) };
        if how == 1 {
            Ok(b)
        } else {
            Err(refused(how as u16, &b))
        }
    }

    fn which(&self) -> Name {
        AT.get()
    }

    fn way(&self) -> Option<String> {
        WAY.with_borrow(|w| Some(w.clone()).filter(|w| !w.is_empty()))
    }

    fn is_gone(&self, at: &Name) -> bool {
        GONE.with_borrow(|g| g.contains(at))
    }

    fn again(&self) -> Option<Arc<dyn Carry>> {
        Some(Arc::new(Page))
    }
}

fn door() -> Arc<dyn Host> {
    Arc::new(Far(Page))
}

/// Which of these keys are in use at the host. `known` are the ones that it may know, and it is none if it knows none of them.
fn used_there(at: &Name, known: &[Key], roots: &[Key]) -> Result<bool> {
    match known_host(&door(), at, known) {
        Err(Fail::Stranger(_)) => Ok(false),
        h => Ok(in_use(&*h?, roots)?.contains(&true)),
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
    /// The root is kept under this too, if somebody has chosen a password.
    password: Option<Password>,
    how: How,
    /// The root in use, with its number at Allodial Key.
    root: Numbered,
    /// Every root that was given, to know their numbers. They go once it is open or has the new key.
    given: Vec<Numbered>,
    /// What Drive has for sharing, and what was given for it. That goes once it is open or has the new key.
    sharing: Option<Sharing>,
    offer: Offer,
    entries: Vec<Vec<u8>>,
    small: BTreeMap<String, Vec<u8>>,
    todo: Vec<Write>,
}

/// These aren't sealed under `key`, since they are what it takes to get to it.
const OUTSIDE: [&str; 5] = ["key", "seal", "how", "root", "pass"];
/// What Messages kept is from a version that this one doesn't know. Nothing of it is used.
const OLD_PART: &str = "Messages kept this for another version of Drive, so type the key from your paper once.";
/// Drive can't tell the two apart. With several seeds the key is made from all of them, and one alone gives another.
const OTHER_WORDS: &str = "These words aren’t the key that Drive was opened with. If your key is made from more than one seed, the words of one of them \
                           aren’t enough. Then use the Allodial Key app, which puts them together.";
const OLD_NOTES: &str =
    "What Drive has noted on this device is from another test version, and this one can’t read it. Delete the data of \
                         this page, or delete the app and install it again. Then sign in with your key.";

/// A key that comes from a password, with what it takes to make it again.
#[derive(Clone)]
struct Password {
    salt: [u8; 16],
    rounds: u32,
    key: Key,
}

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

    /// What there is for sharing comes from what was given last. It is in the same note as the keys, so both are written at once or neither is.
    fn note(&mut self, roots: &[Key], moved: bool) {
        self.sharing = share::after(self.sharing.as_ref(), &self.offer, self.root.0, moved);
        let note = note_keys(roots, self.sharing.as_ref());
        if self.small.insert("key".into(), note.clone()).as_ref() != Some(&note) {
            self.todo.push(Write::Small("key".into(), note));
        }
    }

    /// Whatever could lead to a later key. A thief who comes now must not find it.
    fn forget(&mut self) {
        self.given.iter_mut().for_each(|g| device::wipe(&mut g.1));
        self.given.clear();
        self.offer = Offer::default();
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
        if let Some(p) = &self.password {
            let sealed = seal_under(&p.key, b"pass", &root);
            small("pass", [&p.salt[..], &p.rounds.to_be_bytes(), &sealed].concat());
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
        let root = *roots.last().expect("there is always one in use");
        let number = n.given.iter().find(|g| g.1 == root).map_or(n.root.0, |g| g.0);
        let moved = n.small.contains_key("key") && n.root.1 != root;
        n.root = (number, root);
        n.note(roots, moved);
        n.way_in();
        Ok(())
    }
}

// ---- what the page can ask for ------------------------------------------------------------------------

/// A file on its way to the host.
struct Sending {
    /// The host that it goes to, and what to show there. If the notes belong to another one by the time that it is all there, it has to be
    /// sent again.
    to: (Name, Key),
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
    /// Another device gave the one it uses.
    Device,
}

const HOW: [(How, &str); 4] = [(How::Words, "words"), (How::App, "app"), (How::Try, "try"), (How::Device, "device")];

/// What somebody gave.
struct Got {
    how: How,
    /// The oldest first.
    keys: Vec<Numbered>,
    /// What came with them for sharing.
    offer: Offer,
}

impl Drop for Got {
    fn drop(&mut self) {
        self.keys.iter_mut().for_each(|k| device::wipe(&mut k.1));
    }
}

/// Signing in on one device with another. Which half of this is used depends on which of the two this one is. Nothing in here is
/// ever written down, and the page only gets the codes and their letters.
#[derive(Default)]
struct Signing {
    /// Until when this counts, in seconds since 1970.
    until: f64,
    /// On the new device, what opens the second code. It is gone once that has happened.
    new: Option<device::New>,
    /// What was in that code and what the old device is called, and whether somebody has said that the letters are the same.
    brought: Option<(device::Given, String, bool)>,
    /// On the old device, somebody has shown that they can open Drive here.
    may: bool,
    /// The new device, once its code was read.
    to: Option<device::Point>,
}

/// How long a code counts, and how long a key that came waits for somebody to choose a password.
const SHORT: f64 = 180.0;
const LONG: f64 = 600.0;

#[derive(Default)]
struct Engine {
    /// What somebody gave to open it, or to go on after a computer was stolen. It is only kept in memory.
    given: Option<Got>,
    /// The same, while somebody still has to say that it is right.
    offered: Option<Got>,
    /// There are notes, and this is what they say about the key. It has to be given first.
    locked: Option<(How, u32, Vec<u8>)>,
    /// Opens the answer of the Allodial Key app. The second says that it is only asked to show that somebody may add a device.
    asked: Option<([u8; 32], bool)>,
    how: Option<How>,
    /// Nobody has said yet that the key is theirs, and nothing here shows it. Until then nothing is written, here or at the
    /// host.
    unsure: bool,
    web: Option<Web>,
    notes: Option<Shared>,
    sending: BTreeMap<u64, Sending>,
    /// Every piece, while they are brought to another host.
    moving: Vec<(Seal, [u8; 32])>,
    next: u64,
    seen: Option<(u64, u64, bool)>,
    /// Whether another computer went on with one of the keys that were given.
    fits: Option<bool>,
    /// What the notes have that a password opens.
    pass: Option<Vec<u8>>,
    /// The password somebody has chosen or typed, until Drive is open.
    password: Option<Password>,
    /// What this device is called.
    name: String,
    signing: Signing,
    /// The new devices that got a code from here. Each code is good for one answer.
    answered: Vec<device::Point>,
}

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::default();
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    /// The host to use by now, as the app says. It is the one on this computer until it says something else.
    static AT: std::cell::Cell<Name> = const { std::cell::Cell::new([0; 32]) };
    /// Those that somebody has given up.
    static GONE: RefCell<Vec<Name>> = const { RefCell::new(Vec::new()) };
    /// How another computer finds that host, if one can.
    static WAY: RefCell<String> = const { RefCell::new(String::new()) };
}

fn odd() -> Fail {
    Fail::Disk("the page asked for something that makes no sense".into())
}

impl Engine {
    fn web(&mut self) -> Result<&mut Web> {
        self.web.as_mut().ok_or_else(|| Fail::Disk("it isn't open yet".into()))
    }

    fn call(&mut self, what: u32, r: &mut Reader) -> Result<Vec<u8>> {
        if self.unsure && what != 19 {
            return Err(Fail::Disk("nobody has said yet whose key this is".into()));
        }
        Ok(match what {
            0 => self.open(r)?.into(),
            1 => {
                self.web()?.round()?;
                let (newer, number) = (self.ready_to_go_on()?, self.number());
                let web = self.web()?;
                let (mark, who, over, s) = (web.mark(), web.who(), web.state().over, web.status().clone());
                let generation = web.generation();
                let sharing = self.sharing()?;
                let new = self.seen.replace(mark) != Some(mark);
                let notes: Vec<String> = s.notes.iter().map(|n| text(n)).collect();
                let notes = notes.join(",");
                let (online, safe) = (s.online, s.safe);
                format!("{{\"new\":{new},\"over\":{over},\"newer\":{newer},\"generation\":{generation},\"number\":{number},\"sharing\":\"{sharing}\",\"who\":\"{who}\",\"online\":{online},\"safe\":{safe},\"notes\":[{notes}]}}")
                    .into()
            }
            2 => self.web()?.beat()?.to_string().into(),
            3 => self.writes(),
            4 => self.view()?.into(),
            5 => {
                let to = self.place()?;
                let (sealed, key) = self.web()?.new_seal();
                self.next += 1;
                let soon = r.byte() == Some(1);
                let s = Sending { to, sealed, key, whole: Hash::default(), size: 0, parts: vec![], soon };
                self.sending.insert(self.next, s);
                self.next.to_string().into()
            }
            6 => {
                let s = r.num().and_then(|n| self.sending.get_mut(&n)).ok_or_else(odd)?;
                s.whole.add(r.0);
                s.size += r.0.len() as u64;
                s.parts.push(sha256(r.0));
                let p = seal_piece(&s.key, r.0);
                within(&s.to.0, &s.to.1, &Ask::PutPiece { name: p.name, body: p.body, soon: s.soon }.write())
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
                let (at, secret) = self.place()?;
                within(&at, &secret, &Ask::GetPiece(piece_name(&key, hash)).write())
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
                    self.given = Some(Self::from_words(How::Try, TEST_WORDS)?);
                }
                let mut more = what != 2;
                while more {
                    let mut roots = self.later().ok_or_else(|| Fail::Disk("the new key isn't here yet".into()))?;
                    let app = self.given.as_ref().is_some_and(|g| g.how == How::App);
                    if let (Some(n), Some(g)) = (&self.notes, &self.given) {
                        let mut n = n.0.lock().expect("one thread");
                        n.given.extend(&g.keys);
                        n.offer = g.offer.clone();
                    }
                    let web = self.web()?;
                    // Words lead to every key there will ever be, so it is one at a time, and the host hears of the one after it as well. The app
                    // doesn't give that one.
                    let turned = if app { web.next_key(&roots, None) } else { web.next_key_of(&roots) };
                    roots.iter_mut().for_each(|r| device::wipe(r));
                    // The keys stay for now, as somebody has to say first that the files leave this host.
                    if let Err(Fail::Taken(why)) = &turned {
                        return Ok(format!("{{\"taken\":{}}}", text(why)).into());
                    }
                    turned?;
                    let web = self.web()?;
                    // Another computer may have gone on more than once.
                    more = if app { self.later().is_some() } else { web.state().over };
                }
                self.given = None; // so that a thief doesn't find the keys that come after this one
                self.notes()?.forget();
                device::scrub();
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
            14 => self.give(r)?.into(),
            15 => keys::fresh_words(|b| unsafe { random(b.as_mut_ptr(), b.len()) }, r.0).map_err(Fail::Disk)?.into(),
            16 => loop {
                let mut b = [0; 32];
                fill(&mut b);
                if let Some(to) = keys::ask(&b) {
                    self.asked = Some((b, r.byte() == Some(1)));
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
                // Somebody said yes. That is either to the key that is open already, or to go on with what was offered.
                if !std::mem::take(&mut self.unsure) {
                    self.given = Some(self.offered.take().ok_or_else(odd)?);
                }
                vec![]
            }
            20 => {
                let password = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                let mut salt = [0; 16];
                fill(&mut salt);
                let (rounds, key) = (keys::ROUNDS, keys::from_password(&password, &salt, keys::ROUNDS));
                self.password = Some(Password { salt, rounds, key });
                vec![]
            }
            21 => {
                // Whether these words do, before anything goes on with them.
                let words = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                self.judge(How::Words, &Self::keys_of(&words)?)?;
                vec![]
            }
            // What is being written is also kept by the page, sealed under the key of the notes. First it is cut into pieces, of which
            // the page keeps the new ones. Each is said with its length and what it is known by.
            22 => {
                let say = |p: &[u8]| [&(p.len() as u32).to_be_bytes()[..], &sha256(p)[..16]].concat();
                cut(r.0).into_iter().flat_map(say).collect()
            }
            23 => {
                let place = Self::draft(r)?;
                self.notes()?.seal(&place, r.0)
            }
            24 => {
                let place = Self::draft(r)?;
                let n = self.notes()?;
                open_note(&n.key, &place, r.0).ok_or_else(|| Fail::Disk("a draft was damaged".into()))?
            }
            25..=32 => {
                let out = self.sign_in(what, r);
                device::scrub();
                out?
            }
            33 => {
                // What the drawing of a key is made from. The words are only looked at.
                let words = std::str::from_utf8(r.0).map_err(|_| odd())?;
                let seed = keys::seed(words).map_err(Fail::Disk)?;
                hex(&keys::drawing(&keys::mark(&seed))).into()
            }
            34 => {
                // The part of the key that another app needs. The first byte says which, as in the parts themselves. The app keeps it sealed, and
                // the page can't get it back.
                let make = match r.byte().ok_or_else(odd)? {
                    1 => part::for_messages,
                    2 => part::for_pay,
                    _ => return Err(odd()),
                };
                let words = std::str::from_utf8(r.0).map_err(|_| odd())?;
                let part = make(&keys::seed(words).map_err(Fail::Disk)?);
                device::scrub();
                part
            }
            35 => {
                // The words again, so that Drive has what it takes for sharing. That is the second step of a lock-out, if the app gave
                // the new key, or the first time for a Drive that was opened with the app.
                let words = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                let got = Self::from_words(How::Words, &words)?;
                self.judge(got.how, &got.keys)?;
                let roots = self.web()?.roots().to_vec();
                let mut n = self.notes()?;
                n.offer = got.offer.clone();
                n.note(&roots, false);
                n.forget();
                drop(n);
                device::scrub();
                format!("\"{}\"", self.sharing()?).into()
            }
            40..=50 | 52..=56 => self.about_places(what, r)?,
            51 => {
                // Somebody has thought better of it, so the keys that were given go.
                self.given = None;
                if let Some(n) = &self.notes {
                    n.0.lock().expect("one thread").forget();
                }
                device::scrub();
                vec![]
            }
            _ => return Err(odd()),
        })
    }

    /// `none`, or `ready`, or `behind` if the key is a new one and what Drive shares with is still from before.
    fn sharing(&self) -> Result<&'static str> {
        Ok(match &self.notes()?.sharing {
            None => "none",
            Some(s) if s.done => "ready",
            Some(_) => "behind",
        })
    }

    /// The host that the notes belong to, and what to show there.
    fn place(&mut self) -> Result<(Name, Key)> {
        let web = self.web()?;
        let at = web.at();
        Ok((at, place_secret(web.roots().last().expect("there is always one in use"), &at)))
    }

    /// The key in use, also before Drive is open with it, and after it those from before.
    fn roots_now(&self) -> Result<Vec<Key>> {
        Ok(match (&self.web, &self.given) {
            (Some(w), _) => w.roots().iter().rev().copied().collect(),
            (None, Some(g)) => vec![g.keys[if g.how == How::App { g.keys.len() - 1 } else { 0 }].1],
            _ => return Err(odd()),
        })
    }

    fn plan_at(&mut self, at: &Name) -> Result<String> {
        let roots = self.roots_now()?;
        let host = door().place(at, &place_secret(&roots[0], at))?.ok_or_else(odd)?;
        let how = |r: Result<Room>| match r {
            Err(Fail::Stranger(_)) => Ok(None),
            r => r.map(Some),
        };
        let (shop, mut room, mut why) = (host.plans()?, how(host.how())?, None);
        let list = List::read(&shop.list).ok_or_else(|| Fail::Host("has a list that can't be read".into()))?;
        // Somebody may have changed their key after they paid.
        let order = roots.iter().find_map(|k| list.order(&plan::secret(k, at, shop.bought)));
        // The first days are only worth something to somebody whose time is almost over.
        let soon = |r: &Room| r.plan.is_some_and(|p| p.until < r.time + 2 * 86_400);
        let code = order.and_then(|o| o.full.or(o.start.filter(|_| room.as_ref().is_none_or(soon))));
        let mut bought = shop.bought;
        if let (Some(code), true) = (code, room.as_ref().is_none_or(|r| r.plan.is_some())) {
            match host.redeem(&code) {
                Ok(r) => {
                    room = Some(r);
                    bought += u32::from(code[0] > 0);
                }
                // The other computer may have been faster, and all of it can be tried again.
                Err(e) if e.kind().is_some_and(|k| k.0 == 4) => return Err(e),
                Err(e) => why = Some(e.to_string()),
            }
        }
        let none = || "null".to_string();
        let order = order.map_or_else(none, |o| {
            let state = match o.state {
                State::Seen => "seen",
                State::Paid => "paid",
                State::Waits => "waits",
                State::Back => "back",
            };
            format!("{{\"state\":\"{state}\",\"months\":{},\"taken\":{}}}", o.months, bought > shop.bought)
        });
        let prices = list.prices.iter().map(|p| {
            let (months, sats, dollars, card) = (p.months, p.sats, p.dollars, p.card);
            format!("{{\"months\":{months},\"sats\":{sats},\"dollars\":{dollars},\"card\":{card}}}")
        });
        Ok(format!(
            "{{\"page\":{},\"room\":{},\"secret\":\"{}\",\"renew\":\"{}\",\"prices\":[{}],\"order\":{order},\"plan\":{},\"place\":{},\"why\":{}}}",
            text(&shop.page),
            shop.room,
            hex(&plan::secret(&roots[0], at, bought)),
            hex(&list.renew),
            prices.collect::<Vec<_>>().join(","),
            plan_text(room.as_ref().and_then(|r| r.plan)),
            room.is_some(),
            why.as_deref().map_or_else(none, text),
        ))
    }

    /// Where the files are, and bringing them somewhere else.
    #[inline(never)]
    fn about_places(&mut self, what: u32, r: &mut Reader) -> Result<Vec<u8>> {
        Ok(match what {
            // The host to use from now on, and how others find it. The next round goes there with everything, if the notes belong to another one.
            40 => {
                AT.set(r.array().ok_or_else(odd)?);
                WAY.set(String::from_utf8_lossy(r.0).into_owned());
                vec![]
            }
            // Whether that host knows this key already, and how much it has for it. Nothing but the question goes there.
            41 => {
                let at = r.array().ok_or_else(odd)?;
                let host = self.web()?.host_at(&at)?;
                match host.have(&[]) {
                    Err(Fail::Stranger(_)) => "null".into(),
                    r => {
                        r?;
                        how_full(&*host)?.into()
                    }
                }
            }
            // Opens a place there for this key.
            42 => {
                let (at, word) = r.array().zip(r.array()).ok_or_else(odd)?;
                let root = self.roots_now()?[0];
                let host = door().place(&at, &place_secret(&root, &at))?.ok_or_else(odd)?;
                host.let_in(&word).map_err(|e| match e {
                    Fail::Stranger(m) => Fail::Disk(format!("The server {m}.")),
                    e => e,
                })?;
                vec![]
            }
            // Which pieces it doesn't have yet, a thousand at a time. They are known by their number in the list.
            43 => {
                let (at, from) = r.array().zip(r.num()).ok_or_else(odd)?;
                let from = from as usize;
                if from == 0 {
                    self.moving = self.web()?.all_pieces();
                }
                let some: Vec<Name> =
                    self.moving.iter().skip(from).take(1000).map(|(key, hash)| piece_name(key, hash)).collect();
                let have = self.web()?.host_at(&at)?.have(&some)?;
                let lacks = have.iter().zip(from..).filter(|(h, _)| **h == Have::No).map(|(_, i)| i.to_string());
                let lacks = lacks.collect::<Vec<_>>().join(",");
                format!("{{\"all\":{},\"next\":{},\"lacks\":[{lacks}]}}", self.moving.len(), from + some.len()).into()
            }
            // The question for one of them.
            44 => {
                let (key, hash) = r.num().and_then(|n| self.moving.get(n as usize)).ok_or_else(odd)?;
                let ask = Ask::GetPiece(piece_name(key, hash)).write();
                let (at, secret) = self.place()?;
                within(&at, &secret, &ask)
            }
            // What came of it, to be stored at the other host. Nothing if the old one doesn't have it whole, since whoever stores a damaged
            // piece keeps the good one from ever getting there.
            45 => {
                let (at, n) = r.array().zip(r.num()).ok_or_else(odd)?;
                let (key, hash) = self.moving.get(n as usize).ok_or_else(odd)?;
                let body = read_piece(r.0.to_vec()).flatten().filter(|b| open_piece(key, hash, b).is_some());
                let Some(body) = body else { return Ok(vec![]) };
                let ask = Ask::PutPiece { name: piece_name(key, hash), body, soon: false }.write();
                let root = *self.web()?.roots().last().expect("there is always one in use");
                within(&at, &place_secret(&root, &at), &ask)
            }
            // Whether what was sent under this number is somewhere else than the notes by now.
            46 => {
                let to = self.place()?.0;
                let s = r.num().and_then(|n| self.sending.get(&n)).ok_or_else(odd)?;
                (s.to.0 != to).to_string().into()
            }
            47 => {
                let at = self.place()?.0;
                how_full(&*self.web()?.host_at(&at)?)?.into()
            }
            // The hosts that are gone for good, as the app says.
            53 => {
                let mut all = Vec::new();
                while !r.is_empty() {
                    all.push(r.array().ok_or_else(odd)?);
                }
                GONE.set(all);
                vec![]
            }
            // The files that aren't on this computer whole.
            54 => {
                let all = self.web()?.lacking_at(&[0; 32])?;
                let some: Vec<String> = all.iter().take(200).map(|p| text(p)).collect();
                format!("{{\"many\":{},\"some\":[{}]}}", all.len(), some.join(",")).into()
            }
            // Says at that host which key comes after the one in use, from the words. It is false if somebody else's is expected there already.
            49 => {
                let at = r.array().ok_or_else(odd)?;
                let words = std::str::from_utf8(r.0).map_err(|_| odd())?;
                let mut given = Self::keys_of(words)?;
                let said = self.name_next(&at, &given);
                given.iter_mut().for_each(|g| device::wipe(&mut g.1));
                device::scrub();
                said?.to_string().into()
            }
            // The files that a host doesn't have whole.
            50 => {
                let at = r.array().ok_or_else(odd)?;
                let names = self.web()?.lacking_at(&at)?;
                format!("[{}]", names.iter().map(|n| text(n)).collect::<Vec<_>>().join(",")).into()
            }
            // Removes the copies here of what the server shows to have, some at a time. Never while something here isn't there yet.
            52 => {
                let from = r.num().ok_or_else(odd)? as usize;
                let web = self.web()?;
                let (at, all_there) = (web.at(), web.status().online && web.status().safe && !web.is_elsewhere());
                if at == [0; 32] || !all_there || !self.sending.is_empty() {
                    return Err(Fail::Disk("Not everything is on the server yet, so nothing was removed.".into()));
                }
                if from == 0 {
                    self.moving = self.web()?.all_pieces();
                }
                let some: Vec<Name> =
                    self.moving.iter().skip(from).take(SHOWN).map(|(key, hash)| piece_name(key, hash)).collect();
                let mut salt = [0; 32];
                fill(&mut salt);
                let (bytes, stay) = self.web()?.host_at(&at)?.only_there(&salt, &some)?;
                let (all, next) = (self.moving.len(), from + some.len());
                format!("{{\"all\":{all},\"next\":{next},\"bytes\":{bytes},\"stay\":{stay}}}").into()
            }
            // What is known about a plan at that host, and where to buy one. If it was paid for, it is taken here at once.
            55 => {
                let at = r.array().ok_or_else(odd)?;
                self.plan_at(&at)?.into()
            }
            // Opens a meeting at that host. Without a secret it is a new one. Drive keeps the secret in the event, so each computer can lead it.
            56 => {
                let (at, free) = (r.array().ok_or_else(odd)?, r.byte().ok_or_else(odd)? == 1);
                let lead = match r.0 {
                    [] => {
                        let mut id = [0; 32];
                        fill(&mut id);
                        Lead::new(&id, &[0; 16])
                    }
                    b => b.try_into().ok().and_then(Lead::read).ok_or_else(odd)?,
                };
                let link = lead.link(free);
                let page = self.web()?.host_at(&at)?.meet(&link.room(), &sha256(&lead.word()), free)?;
                let (link, lead) = (hex(&link.write()), hex(&lead.write()));
                format!("{{\"page\":{},\"link\":\"{link}\",\"lead\":\"{lead}\"}}", text(&page)).into()
            }
            _ => {
                let web = self.web()?;
                let (n, why) = match web.status().trouble.as_ref().and_then(|t| t.kind()) {
                    Some((n, _, why)) => (n, text(why)),
                    None => (0, "null".into()),
                };
                let on = web.gone_on().map_or("null".into(), text);
                format!("{{\"at\":\"{}\",\"trouble\":{n},\"why\":{why},\"on\":{on}}}", hex(&web.at())).into()
            }
        })
    }

    fn name_next(&mut self, at: &Name, given: &[Numbered]) -> Result<bool> {
        self.judge(How::Words, given)?;
        let mut later = self.after(given).ok_or_else(odd)?;
        let id = place_id(&later[1], at);
        later.iter_mut().for_each(|r| device::wipe(r));
        match self.web()?.host_at(at)?.next_key(&id) {
            Err(Fail::Closed(_)) => Ok(false),
            r => r.map(|()| true),
        }
    }

    /// Adding a device, or being the one that is added. 25 to 28 are for the new one, 29 to 31 for the old one, and 32 forgets it all.
    #[inline(never)]
    fn sign_in(&mut self, what: u32, r: &mut Reader) -> Result<Vec<u8>> {
        let now = unsafe { clock() };
        let no = |m: &str| Fail::Disk(m.into());
        let over = || no("This took too long or was used already. Start again.");
        if self.signing.until < now {
            self.signing = Signing::default();
        }
        let s = &mut self.signing;
        Ok(match what {
            25 => {
                *s = Signing::default();
                if self.web.is_some() || self.locked.is_some() {
                    return Err(no(
                        "This device already has a Drive. It can’t join another one yet, and nothing was changed.",
                    ));
                }
                let new = device::New::new(|b| unsafe { random(b.as_mut_ptr(), b.len()) }).map_err(Fail::Disk)?;
                let out = [&new.code()[..], device::letters_one(&new.point()).as_bytes()].concat();
                (s.until, s.new) = (now + SHORT, Some(new));
                out
            }
            26 => {
                // A code that doesn't do leaves everything as it is, so the camera can go on looking.
                let new = s.new.as_ref().ok_or_else(over)?;
                let (given, name) = new.open(r.0).map_err(no)?;
                let letters = device::letters_two(&new.point(), r.0);
                (s.until, s.new, s.brought) = (now + SHORT, None, Some((given, name, false)));
                letters.into()
            }
            27 => {
                let (_, name, yes) = s.brought.as_mut().ok_or_else(over)?;
                *yes = true;
                s.until = now + LONG;
                name.clone().into()
            }
            28 => {
                if self.web.is_some() || self.locked.is_some() {
                    return Err(no(
                        "This device already has a Drive. It can’t join another one yet, and nothing was changed.",
                    ));
                }
                let given = &s.brought.as_ref().filter(|b| b.2).ok_or_else(over)?.0;
                let offer = Offer::from_device(given.branch.clone());
                self.given = Some(Got { how: How::Device, keys: vec![given.key], offer });
                self.signing = Signing::default();
                vec![]
            }
            29 => {
                // Says what it takes to add a device here. If that is nothing, or this is the password, it may be done from now on.
                *s = Signing::default();
                let over = self.web.as_ref().ok_or_else(|| no("it isn't open yet"))?.state().over;
                if over {
                    return Err(no("There is a new key, and it isn’t here yet. Use the new key here first, and then add the device."));
                }
                let password = self.notes()?.password.clone();
                let (needs, may) = match &password {
                    Some(p) if r.is_empty() => ("password", false),
                    Some(p) => {
                        let given = std::str::from_utf8(r.0).map_err(|_| odd())?;
                        let mut key = keys::from_password(given, &p.salt, p.rounds);
                        let same = key.iter().zip(&p.key).fold(0, |n, (a, b)| n | (a ^ b)) == 0;
                        device::wipe(&mut key);
                        if !same {
                            return Err(no("That isn't the password."));
                        }
                        ("", true)
                    }
                    None if self.how == Some(How::App) => ("app", false),
                    None if self.how == Some(How::Try) => ("try", true),
                    None => ("nothing", true),
                };
                (self.signing.may, self.signing.until) = (may, unsafe { clock() } + SHORT);
                needs.into()
            }
            30 => {
                if !s.may {
                    return Err(over());
                }
                let to = device::read(r.0).map_err(no)?;
                if self.answered.contains(&to) {
                    return Err(no("That code was used already. Start again on the new device."));
                }
                s.to = Some(to);
                device::letters_one(&to).into()
            }
            31 => {
                let to = s.to.filter(|_| s.may).ok_or_else(over)?;
                self.signing = Signing::default();
                let web = self.web()?;
                if web.state().over {
                    return Err(no("There is a new key, and it isn’t here yet. Use the new key here first, and then add the device."));
                }
                let key = (self.number(), *self.web()?.roots().last().expect("there is always one in use"));
                let branch = self.notes()?.sharing.as_ref().map(|s| (s.generation, s.branch.clone()));
                let random = |b: &mut [u8]| unsafe { random(b.as_mut_ptr(), b.len()) };
                let given = device::Given { key, branch };
                let code = device::answer(&to, &given, &self.name, random).map_err(Fail::Disk)?;
                self.answered.push(to);
                let letters = device::letters_two(&to, &code);
                [&code[..], letters.as_bytes()].concat()
            }
            _ => {
                self.signing = Signing::default();
                self.asked = self.asked.filter(|a| !a.1);
                vec![]
            }
        })
    }

    /// The place of a piece of a draft, so that none can be put where another belongs.
    fn draft(r: &mut Reader) -> Result<Vec<u8>> {
        Ok([b"draft/", r.bytes().ok_or_else(odd)?].concat())
    }

    fn notes(&self) -> Result<std::sync::MutexGuard<'_, Notes>> {
        let notes = self.notes.as_ref().ok_or_else(|| Fail::Disk("it isn't open yet".into()))?;
        Ok(notes.0.lock().expect("one thread"))
    }

    /// The root that was kept under a password.
    fn with_password(&mut self, password: &str) -> Result<Key> {
        let mut r = Reader(self.pass.as_deref().ok_or_else(odd)?);
        let (salt, rounds) = (r.array().ok_or_else(odd)?, r.array().map(u32::from_be_bytes).ok_or_else(odd)?);
        if rounds > 10 * keys::ROUNDS {
            return Err(odd());
        }
        let key = keys::from_password(password, &salt, rounds);
        let root = open_note(&key, b"pass", r.0).and_then(|b| b.try_into().ok());
        let root = root.ok_or_else(|| Fail::Disk("That isn't the password.".into()))?;
        self.password = Some(Password { salt, rounds, key });
        Ok(root)
    }

    fn keys_of(words: &str) -> Result<Vec<Numbered>> {
        keys::from_words(words, GENERATIONS - 1).map_err(Fail::Disk)
    }

    fn from_words(how: How, words: &str) -> Result<Got> {
        let offer = Offer::from_words(words, GENERATIONS - 1).map_err(Fail::Disk)?;
        Ok(Got { how, keys: Self::keys_of(words)?, offer })
    }

    /// Whether the app gave a later key already. If another computer has gone on, it has to be the one that took.
    fn ready_to_go_on(&mut self) -> Result<bool> {
        let Some(later) = self.later().filter(|_| self.how == Some(How::App)) else { return Ok(false) };
        if !self.web()?.state().over {
            return Ok(true);
        }
        if self.fits.is_none() && self.web()?.status().online {
            self.fits = Some(used_there(&self.web()?.at(), &later, &later[1..])?);
        }
        Ok(self.fits == Some(true))
    }

    fn number(&self) -> u32 {
        self.notes.as_ref().map_or(0, |n| n.0.lock().expect("one thread").root.0)
    }

    /// The key in use and those that come after it, if any of them are here.
    fn later(&self) -> Option<Vec<Key>> {
        self.after(&self.given.as_ref()?.keys)
    }

    fn after(&self, given: &[Numbered]) -> Option<Vec<Key>> {
        let known = self.web.as_ref()?.roots();
        let at = given.iter().position(|g| Some(&g.1) == known.last())?;
        let later = given[at + 1..].iter().map(|g| g.1).filter(|k| !known.contains(k));
        let all: Vec<Key> = known.last().copied().into_iter().chain(later).collect();
        (all.len() > 1).then_some(all)
    }

    /// Takes the keys, from words or from the app, and says if they do. The page asks somebody first if they don't.
    ///
    ///   ready    they do
    ///   new      nobody has used these for Drive yet, but maybe earlier ones that aren't here
    ///   older    the key that Drive has isn't among them. They are never used, since anybody could have made them
    ///   between  another computer has gone on with a key that lies in between and isn't here
    ///   waiting  another computer goes on with a new key, and it is none of these so far
    ///
    /// Beside that it says which numbers there is no key for, and those there is one for that came since the one in use.
    fn give(&mut self, r: &mut Reader) -> Result<String> {
        let plain = |how, keys| Got { how, keys, offer: Offer::default() };
        let got = match r.byte().ok_or_else(odd)? {
            0 => {
                let words = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                Self::from_words(How::Words, &words)?
            }
            1 => {
                let (secret, only_shows) =
                    self.asked.ok_or_else(|| Fail::Disk("this answer was used already".into()))?;
                let keys = keys::from_app(&secret, r.0);
                let keys = keys.ok_or_else(|| Fail::Disk("the answer from Allodial Key can't be read".into()))?;
                self.asked = None; // a spoiled one doesn't use it up
                if only_shows {
                    return self.shown(&keys);
                }
                plain(How::App, keys)
            }
            2 => Self::from_words(How::Try, TEST_WORDS)?,
            4 => {
                let password = String::from_utf8(r.0.to_vec()).map_err(|_| odd())?;
                let number = self.locked.as_ref().ok_or_else(odd)?.1;
                plain(How::Words, vec![(number, self.with_password(&password)?)])
            }
            // What another app of ours handed over on this phone. The app has checked who it was.
            5 => {
                let part = part::drive(r.0).ok_or_else(|| Fail::Disk(OLD_PART.into()))?;
                Got { how: How::Words, offer: Offer::from_part(&part), keys: vec![part.own] }
            }
            _ => self.offered.take().ok_or_else(odd)?, // the same ones again, as something may have changed at the host
        };
        self.offered = None;
        let (how, keys) = (got.how, &got.keys);
        let says = self.judge(how, keys)?;
        let newest = keys.last().ok_or_else(odd)?.0;
        let from = if self.web.is_some() { self.number() } else { 0 };
        let list = |here: bool, top: u32| {
            let n = (from..top).rev().filter(|n| keys.iter().any(|k| k.0 == *n) == here).take(EARLIER);
            n.map(|n| n.to_string()).collect::<Vec<_>>().join(",")
        };
        let (missing, have) = (list(false, newest), list(true, newest.saturating_add(1)));
        let out = format!("{{\"key\":\"{says}\",\"newest\":{newest},\"missing\":[{missing}],\"have\":[{have}]}}");
        self.fits = None;
        match says {
            "ready" => self.given = Some(got),
            "older" => {}
            _ => self.offered = Some(got),
        }
        Ok(out)
    }

    /// Somebody wants to add a device, and the app was asked to show that they may. The key in use has to be in its answer, and none
    /// of the others are used for anything.
    fn shown(&mut self, keys: &[Numbered]) -> Result<String> {
        let root = self.web()?.roots().last().copied();
        let may = keys.iter().any(|k| Some(k.1) == root);
        (self.signing.may, self.signing.until) = (may, unsafe { clock() } + SHORT);
        let says = if may { "ready" } else { "older" };
        Ok(format!("{{\"key\":\"{says}\",\"newest\":{},\"missing\":[],\"have\":[]}}", keys.last().map_or(0, |k| k.0)))
    }

    /// An answer of the app doesn't say who made it. Another program can sit at its port and send a key that somebody else
    /// has too. What shows that it is the right one is the key that is in use here already, which nobody else can put into
    /// it. That the host has something under a key shows nothing, since anybody may have stored that.
    fn judge(&self, how: How, keys: &[Numbered]) -> Result<&'static str> {
        let app = how == How::App;
        let wrong = || {
            Err(Fail::Disk(if app {
                "this Allodial Key isn't the one that Drive was opened with".into()
            } else {
                OTHER_WORDS.into()
            }))
        };
        let (newest, all) = (keys.last().ok_or_else(odd)?.0, keys.iter().map(|k| k.1).collect::<Vec<_>>());
        let Some(web) = &self.web else {
            return match &self.locked {
                Some((_, _, note)) if known_keys(&all, note).is_some() => Ok("ready"),
                // The number says nothing, as there can be another key with the same one.
                Some((_, number, _)) if app && newest >= *number => Ok("older"),
                Some(_) => wrong(),
                // Whoever has just typed the words knows whose they are. A key of the app is asked about once it is open.
                None if !app || used_there(&AT.get(), &all, &all)? => Ok("ready"),
                None if (0..newest).any(|n| keys.iter().all(|k| k.0 != n)) => Ok("new"),
                None => Ok("ready"),
            };
        };
        if !web.roots().last().is_some_and(|r| all.contains(r)) {
            return if app && newest >= self.number() { Ok("older") } else { wrong() };
        }
        if !app {
            return Ok("ready");
        }
        let Some(later) = self.after(keys) else {
            let m =
                "Allodial Key still has the key from before. Replace the everyday key there first, on its Device page";
            return Err(Fail::Disk(m.into()));
        };
        if web.state().over && !used_there(&web.at(), &later, &later[1..])? {
            let gap = (self.number()..newest).any(|n| keys.iter().all(|k| k.0 != n));
            return Ok(if gap { "between" } else { "waiting" });
        }
        Ok("ready")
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
        let [note, seal, kept, locked, pass] = OUTSIDE.map(|name| small.remove(name));
        let mut n = Notes {
            key: [0; 32],
            lock,
            password: self.password.clone(),
            how: How::Words,
            root: (0, [0; 32]),
            given: self.given.iter().flat_map(|g| g.keys.clone()).collect(),
            sharing: None,
            offer: self.given.as_ref().map(|g| g.offer.clone()).unwrap_or_default(),
            entries: vec![],
            small: BTreeMap::new(),
            todo: vec![],
        };
        let fresh = note.is_none();
        if note.is_some_and(|n| !is_readable(n)) {
            return Err(Fail::Disk(OLD_NOTES.into()));
        }
        let (roots, first) = if let Some(note) = note {
            let (how, number) = kept.and_then(|b| b.split_first()).ok_or_else(damaged)?;
            n.how = HOW.get(usize::from(*how)).ok_or_else(damaged)?.0;
            n.root.0 = u32::from_be_bytes(number.try_into().map_err(|_| damaged())?);
            let own = lock.zip(locked).and_then(|(lock, b)| open_note(&lock, b"root", b)?.try_into().ok());
            if n.how == How::Try {
                n.given = Self::keys_of(TEST_WORDS)?;
            }
            let have: Vec<Key> = n.given.iter().map(|g| g.1).chain(own).collect();
            let Some((all, sharing)) = known_keys(&have, note) else {
                self.locked = Some((n.how, n.root.0, note.to_vec()));
                self.pass = pass.map(<[u8]>::to_vec);
                let (how, password) = (HOW[n.how as usize].1, pass.is_some());
                return Ok(format!("{{\"locked\":\"{how}\",\"number\":{},\"password\":{password}}}", n.root.0));
            };
            n.root.1 = *all.last().expect("never empty");
            let seal = seal.and_then(|b| open_note(&over_notes(&n.root.1), b"seal", b)).ok_or_else(damaged)?;
            n.key = seal.try_into().map_err(|_| damaged())?;
            n.small.insert("key".into(), note.to_vec());
            n.sharing = sharing;
            n.note(&all, false); // words can bring what another way in had not
            (have, 0)
        } else {
            let Some(Got { how, keys: given, .. }) = &self.given else { return Ok("{\"locked\":null}".into()) };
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
        // A server only has a place for a key once somebody has shown it a word. That is for the person to decide.
        if fresh {
            if let Err(Fail::Stranger(_)) = known_host(&door(), &AT.get(), &roots) {
                return Ok("{\"open\":null,\"stranger\":true}".into());
            }
        }
        if n.small.contains_key("key") {
            n.way_in(); // the lock may be another one than the last time
        }
        let notes = Shared(Arc::new(Mutex::new(n)));
        let out = Outside {
            numbers: suite_core::rows::COMPUTERS,
            host: door(),
            random: Box::new(fill),
            clock: Box::new(|| unsafe { clock() } as u64),
        };
        self.web = Some(Web::open(Box::new(notes.clone()), roots, first, out, &name)?);
        notes.0.lock().expect("one thread").forget();
        device::scrub();
        self.name = name;
        if how != How::App {
            self.given = None;
        }
        (self.how, self.notes, self.seen, self.locked) = (Some(how), Some(notes), None, None);
        (self.password, self.pass) = (None, None);
        self.unsure = fresh && how == How::App;
        let found = if self.unsure { self.found()? } else { "null".into() };
        Ok(format!("{{\"open\":\"{}\",\"found\":{found}}}", HOW[how as usize].1))
    }

    /// How many files a new key has opened, and the names of the last three. Whoever knows them knows that it is theirs.
    fn found(&mut self) -> Result<String> {
        let all = self.web()?.show();
        let mut files: Vec<_> = all.iter().filter(|f| !f.is_folder).filter_map(|f| f.life.last()).collect();
        files.retain(|m| !m.gone);
        files.sort_by_key(|m| std::cmp::Reverse(m.at));
        let names: Vec<String> = files.iter().take(3).map(|m| text(&m.name)).collect();
        Ok(format!("{{\"files\":{},\"names\":[{}]}}", files.len(), names.join(",")))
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
            // Each has a line of its own, so that the worker sees which are different without reading them.
            let comma = if i > 0 { "," } else { "" };
            let (folder, moving, clash) = (f.is_folder, f.moving, id(&f.clash));
            out += &format!("{comma}\n{{\"id\":\"{}\",\"folder\":{folder},\"moving\":{moving},", hex(&f.id));
            out += &format!("\"apart\":{},\"base\":{},", f.apart, id(&f.base));
            let sides: Vec<String> = f.sides.iter().map(|s| id(&Some(*s))).collect();
            out +=
                &format!("\"clash\":{clash},\"sides\":[{}],\"head\":\"{}\",\"life\":[", sides.join(","), hex(&f.head));
            for (i, m) in f.life.iter().enumerate() {
                let comma = if i > 0 { "," } else { "" };
                let (name, folder) = (text(&m.name), id(&m.folder));
                out += &format!("{comma}[{},{},\"{}\",{name},{folder},", m.at, who(m.by), m.what);
                out += &format!("{},\"{}\",{},\"{}\"]", m.gone, hex(&m.version), m.size, hex(&m.hash));
            }
            out += "]}";
        }
        out += "\n],\"computers\":[";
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

/// How full the place of this key is.
fn how_full(host: &dyn Host) -> Result<String> {
    let r = host.how()?;
    let or = |n: Option<u64>| n.map_or("null".into(), |n| n.to_string());
    let (used, leaving, limit, free) = (r.used, r.leaving, or(r.limit), or(r.free));
    let next = r.next.map_or("null".into(), |n| n.to_string());
    let (plan, slow) = (plan_text(r.plan), or(r.slow));
    Ok(format!(
        "{{\"used\":{used},\"leaving\":{leaving},\"limit\":{limit},\"free\":{free},\"next\":{next},\"plan\":{plan},\"slow\":{slow}}}"
    ))
}

fn plan_text(p: Option<Plan>) -> String {
    p.map_or("null".into(), |p| {
        let (until, writes, gone, starting) = (p.until, p.writes, p.gone, p.starting);
        format!("{{\"until\":{until},\"writes\":{writes},\"gone\":{gone},\"starting\":{starting}}}")
    })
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
        Err(e) if e.passes() => (2, e.kind().map_or(vec![], |k| k.2.into())),
        Err(Fail::Host(m)) => (2, m.into()),
        Err(Fail::Lost(m)) => (1, format!("The host {m}").into()),
        Err(Fail::Disk(m)) => (1, m.into()),
        Err(_) => (1, vec![]),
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
