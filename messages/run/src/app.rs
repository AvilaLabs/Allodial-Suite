//! One program for one person, as a set of commands. Each takes a few byte strings and gives back JSON, or the bytes of a
//! file. The phone app calls them over JNI, and the program in the terminal calls them for each line that is typed.

use crate::calls::{goes_on, Calls};
use crate::games;
use crate::groups;
use crate::json::{object, Json};
use crate::keep::Folder;
use crate::runner::{clock, clock_ms, Line, Shared};
use crate::{line, random};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use suite_core::crypto::Key;
use suite_core::tunnel::Way;
use suite_core::wire::{Reader, Writer};
use suite_messages::away::{self, Found};
use suite_messages::bell::Ended;
use suite_messages::change::{Rows, LETTER};
use suite_messages::crowd::Crowd;
use suite_messages::device::{Answer, Reply, Request, SoftDevice};
use suite_messages::games::Begins;
use suite_messages::group::list::{may, Act, PICTURE_MOST};
use suite_messages::invite;
use suite_messages::phone::{
    piece_key, Body, Contact, Entry, Given, How, Note, Phone, Problem, Proof, Standing, State, SELF,
};
use suite_messages::tree::{Branch, CHAT, GENERATIONS};
use suite_messages::turn::{Change, Keep};
use suite_messages::what::{File, Id, What};
use suite_messages::{old, prove};

/// Seeds that everybody knows, from the test vectors of BIP39, for trying things out.
pub const PEOPLE: [&str; 4] = [
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
    "legal winner thank year wave sausage worth useful legal winner thank yellow",
    "letter advice cage absurd amount doctor acoustic avoid letter advice cage above",
    "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong",
];

/// In the place of one of those, for somebody with a key of their own. The app only has what a signing device would give it. The
/// words themselves are typed each time the owner's key is needed, and forgotten after it.
const OWN: u8 = 255;
/// And for somebody whose key is on a signing device. Allodial Key on the same phone asks it, and nothing here ever has a private key that
/// the device didn't give out.
const SIGNER: u8 = 254;
const SEVERAL: &str = "Your key has several seeds. Messages doesn’t work with those yet.";
const ANOTHER: &str = "This is a different key. Use the one you set Messages up with.";
const NOT_ASKED: &str = "This isn’t what the device was asked for.";
const NOTHING_THERE: &str = "This server has no contacts for this key. Is it the server you used before?";
/// What Drive kept is from a version that this one doesn't know.
const OLD: &str = "Drive’s version doesn’t match. Enter the key from your paper.";

type Out = Result<Vec<u8>, String>;

/// Why the device is asked for something.
enum Why {
    Setup,
    /// The first phone with a signing device. It looks for an earlier one once it has the keys.
    Begin,
    /// With a signing device, the everyday branch of this generation, to find the address book. Nobody there knows how often a phone was
    /// replaced, so it looks as `last` does.
    Search(u32),
    /// The old branch, to find the address book.
    Find,
    Restore,
    /// Our new key for a contact.
    Move(Vec<u32>),
    Proof(u32, Id),
    Open,
}

/// What waits for somebody to press the button.
struct Asking {
    why: Why,
    requests: Vec<Request>,
    answers: Vec<Answer>,
}

#[derive(Clone, Default)]
struct Settings {
    person: u8,
    host: String,
    pace: u64,
    name: String,
    /// The mark of the seed on the signing device.
    mark: Option<[u8; 8]>,
}

struct Inner {
    settings: Settings,
    shared: Option<Arc<Shared>>,
    thread: Option<std::thread::JoinHandle<()>>,
    asking: Option<Asking>,
    /// When a phone is replaced: how often it was before, and when the last one was lost.
    generation: u32,
    lost: Option<u64>,
    found: Option<Found>,
    signer: Signing,
}

/// What is only needed while a phone is set up with a signing device.
#[derive(Default)]
struct Signing {
    /// What the device gave for this key, so that it isn't asked for the same thing twice.
    had: Vec<(Request, Answer)>,
    /// The newest address book so far, and the generation that wrote it.
    best: Option<(Found, u32)>,
    /// The key has an earlier phone with this many contacts.
    before: Option<usize>,
    /// Somebody new, who hasn't given a name yet.
    nameless: bool,
    /// How many contacts came back, and who was left out.
    restored: Option<(usize, Vec<String>)>,
}

pub struct App {
    root: PathBuf,
    key: Key,
    inner: Mutex<Inner>,
    pub calls: Arc<Calls>,
}

impl Settings {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(self.person);
        w.bytes(self.host.as_bytes());
        w.byte(0);
        w.num(self.pace);
        self.mark.iter().for_each(|m| w.raw(m));
        w.0
    }

    fn read(b: &[u8]) -> Option<Settings> {
        let mut r = Reader(b);
        let person = r.byte()?;
        let host = String::from_utf8(r.bytes()?.to_vec()).ok()?;
        r.byte()?;
        let pace = r.num()?;
        let mark = if person == SIGNER { Some(r.array()?) } else { None };
        Some(Settings { person, host, pace, name: String::new(), mark })
    }
}

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// What the drawing of a key is made from (docs/WELCOME.md). It is no secret.
fn drawn(words: &str) -> Result<String, String> {
    Ok(hexed(&suite_core::keys::drawing(&suite_core::keys::mark(&suite_core::keys::seed(words)?))))
}

fn id(s: &str) -> Result<Id, String> {
    let bad = || "This message no longer exists.".to_string();
    if s.len() != 32 || !s.is_ascii() {
        return Err(bad());
    }
    let b: Option<Vec<u8>> = (0..16).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()).collect();
    b.and_then(|b| b.try_into().ok()).ok_or_else(bad)
}

fn bytes(s: &str) -> Result<Vec<u8>, String> {
    let b = s.as_bytes().chunks(2).map(|c| std::str::from_utf8(c).ok().filter(|_| c.len() == 2));
    b.map(|c| u8::from_str_radix(c?, 16).ok()).collect::<Option<_>>().ok_or_else(|| "This isn’t a move.".into())
}

fn said(p: Problem) -> String {
    p.to_string()
}

/// An invitation can have the code of the host behind it, so that somebody new needs nothing else. Letters aren't mixed up by
/// this, as none of either contains an `o`.
fn apart(s: &str) -> (String, Option<String>) {
    let s: String = s.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
    match s.find("allohost1") {
        Some(i) => (s[..i].into(), Some(s[i..].into())),
        None => (s, None),
    }
}

/// The host in what somebody scanned or typed: its code, an invitation with it, or an address on this computer.
fn host_in(s: &str) -> Result<String, String> {
    let bad = "This isn’t a server code.";
    match apart(s) {
        (_, Some(h)) => Way::read(&h).map(|_| h).ok_or_else(|| bad.into()),
        (h, None) if h.contains(':') => Ok(h),
        (h, None) if h.starts_with("allo1") => {
            Err("This invitation has no server in it. Ask them for their server code.".into())
        }
        _ => Err(bad.into()),
    }
}

struct Args<'a>(std::slice::Iter<'a, Vec<u8>>);

impl<'a> Args<'a> {
    fn bytes(&mut self) -> Result<&'a [u8], String> {
        self.0.next().map(|b| &b[..]).ok_or_else(|| "Something is missing in this command.".into())
    }
    fn text(&mut self) -> Result<&'a str, String> {
        std::str::from_utf8(self.bytes()?).map_err(|_| "This isn’t text.".into())
    }
    fn num<T: std::str::FromStr>(&mut self) -> Result<T, String> {
        self.text()?.parse().map_err(|_| "This isn’t a number.".into())
    }
    fn id(&mut self) -> Result<Id, String> {
        id(self.text()?)
    }
    fn how(&mut self) -> Result<How, String> {
        let reply = match self.text()? {
            "" => None,
            s => Some(id(s)?),
        };
        Ok(How { reply, effect: self.num()?, gone: self.num()? })
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Inner {
    fn shared(&self) -> Result<Arc<Shared>, String> {
        self.shared.clone().ok_or_else(|| "The app isn’t set up yet.".into())
    }

    /// What answers in the place of a signing device. With a key of their own, somebody has to type the words for it.
    fn device(&self, words: Option<&str>) -> Result<SoftDevice, String> {
        if self.settings.person == OWN {
            let d = SoftDevice(suite_core::keys::seed(words.ok_or("Enter the words of your key.")?)?);
            let ours = |s: &Arc<Shared>| lock(&s.phone).is_owner(&Branch::watch(&d.0, CHAT));
            return if self.shared.as_ref().is_none_or(ours) {
                Ok(d)
            } else {
                Err("These words belong to a different key.".into())
            };
        }
        // There is none for a signing device.
        let words = PEOPLE.get(usize::from(self.settings.person)).ok_or("There are four sets of test words.")?;
        Ok(SoftDevice(suite_core::keys::seed(words)?))
    }
}

fn change<T>(s: &Shared, f: impl FnOnce(&mut Phone, u64) -> Result<T, Problem>) -> Result<T, String> {
    s.change(f)
}

/// Seals a file and writes its parts down before anybody has to wait for it, and then `f` says what it is for. The loop goes on
/// meanwhile, so a host can't tell from a late block that a large note to oneself was made.
fn with_file<T>(
    s: &Shared,
    like: File,
    bytes: &[u8],
    f: impl FnOnce(&mut Phone, File, u64) -> Result<T, Problem>,
) -> Result<T, String> {
    let (file, parts) = Phone::cut(like, bytes, &mut random).map_err(said)?;
    let parts: Vec<Change> = parts.into_iter().map(|(name, body)| (piece_key(&name), Some(body))).collect();
    let r = (s.keep.write(&parts).map_err(|e| format!("Couldn’t save. {e}")))
        .and_then(|()| change(s, |p, now| f(p, file, now)));
    if r.is_err() {
        // Nothing names them, so they would lie there for ever.
        let _ = s.keep.write(&parts.into_iter().map(|(k, _)| (k, None)).collect::<Vec<_>>());
    }
    r
}

/// The name of a file, what is in it, and for a picture its size and a small one.
fn picked<'a>(a: &mut Args<'a>) -> Result<(File, &'a [u8]), String> {
    let (name, bytes) = (a.text()?, a.bytes()?);
    let (x, y, small) = (a.num::<u32>()?, a.num::<u32>()?, a.bytes()?);
    if small.len() > suite_messages::what::SMALL_MOST {
        return Err("The small picture is too large.".into());
    }
    let picture = (x > 0 && y > 0).then(|| (x, y, small.to_vec()));
    Ok((File { name: name.into(), picture, ..Default::default() }, bytes))
}

/// A file of a message, of one that was opened again, or of what is attached.
fn file_of(p: &Phone, n: u32, id: &Id) -> Option<File> {
    let shown = p.shown.iter().find(|(k, e)| *k == n && e.id == *id).map(|(_, e)| e);
    let e = p.contact(n).and_then(|c| c.entry(id)).or(shown);
    let there = || p.aside(n).tray.into_iter().find(|t| t.id == *id).map(|t| t.file);
    e.and_then(Entry::file).cloned().or_else(there)
}

impl App {
    /// `key` seals the notes. On a phone it comes from the system's key store.
    pub fn open(root: &Path, key: Key) -> Result<App, String> {
        let app = App {
            root: root.to_path_buf(),
            key,
            inner: Mutex::new(Inner {
                settings: Settings::default(),
                shared: None,
                thread: None,
                asking: None,
                generation: 0,
                lost: None,
                found: None,
                signer: Signing::default(),
            }),
            calls: Arc::default(),
        };
        if root.join("n").exists() {
            let keep = Folder::open(root, key).map_err(|e| e.to_string())?;
            let all = keep.all().map_err(|e| e.to_string())?;
            if let Some(s) = all.get("settings") {
                let settings = Settings::read(s).ok_or("The settings can’t be read.")?;
                if !all.contains_key("common") {
                    return Err(
                        "This data is from an earlier test version. Uninstall the app and install it again.".into()
                    );
                }
                let mut phone = Phone::open(all, &|k| keep.there(k)).ok_or("The saved messages can’t be read.")?;
                // What disappeared while the app was closed isn't seen again. The loop writes it down.
                phone.tick_alone(clock(), &mut random);
                let mut i = lock(&app.inner);
                i.settings = settings;
                app.start(&mut i, phone, keep);
            }
        }
        Ok(app)
    }

    fn start(&self, i: &mut Inner, phone: Phone, keep: Folder) {
        let shared = Arc::new(Shared {
            phone: Mutex::new(phone),
            keep,
            line: Mutex::new(Line { trouble: "not connected yet".into(), ..Default::default() }),
            stop: Mutex::new(false),
            wake: Condvar::new(),
            news: Condvar::new(),
            rest: Default::default(),
        });
        let (s, host) = (shared.clone(), line::at(&i.settings.host));
        i.shared = Some(shared);
        self.run(i, s, host);
    }

    fn run(&self, i: &mut Inner, s: Arc<Shared>, host: suite_host::Far<line::End>) {
        lock(&s.phone).server = Way::read(&i.settings.host).map_or([0; 8], |w| invite::server(&w.key));
        self.calls.open(s.clone(), &i.settings.host);
        let calls = self.calls.clone();
        i.thread = Some(std::thread::spawn(move || s.run(&host, &|| calls.after_turn())));
    }

    /// Stops the loop and waits for it.
    pub fn stop(&self) {
        self.calls.close();
        let (shared, thread) = {
            let mut i = lock(&self.inner);
            (i.shared.take(), i.thread.take())
        };
        if let Some(s) = shared {
            *lock(&s.stop) = true;
            s.wake.notify_all();
        }
        if let Some(t) = thread {
            let _ = t.join();
        }
    }

    pub fn call(&self, args: &[Vec<u8>]) -> Out {
        let mut a = Args(args.iter());
        let what = a.text()?;
        let ok = |()| b"{}".to_vec();
        if what.starts_with("call-") {
            return self.calls.command(args);
        }
        // For a phone that nobody looks at: that it is so, one turn, and waiting until that is done.
        if let "asleep" | "turn" | "rested" = what {
            let s = lock(&self.inner).shared.clone();
            let mut done = false;
            if let Some(s) = s {
                match what {
                    "asleep" => {
                        let is = a.num::<u8>()? == 1;
                        s.asleep(is);
                        self.calls.asleep(is);
                    }
                    "turn" => s.turn(),
                    _ => done = s.rested(Duration::from_millis(a.num::<u64>()?.min(60_000))),
                }
            }
            return Ok(object(|j| j.flag("done", done)).into_bytes());
        }
        if what == "wait" {
            return self.wait(a.num()?, a.num()?).map(String::into_bytes);
        }
        let mut i = lock(&self.inner);
        match what {
            "state" => return Ok(state(&i).into_bytes()),
            "setup" | "replace" => {
                if i.shared.is_some() {
                    return Err("The app is already set up.".into());
                }
                i.settings = Settings {
                    person: a.num()?,
                    host: host_in(a.text()?)?,
                    pace: a.num::<u64>()?.clamp(1, 60),
                    name: a.text()?.trim().into(),
                    mark: None,
                };
                i.device(None)?;
                if what == "setup" {
                    if i.settings.name.is_empty() {
                        return Err("Enter the name others will see.".into());
                    }
                    i.asking = Some(Asking { why: Why::Setup, requests: Given::requests(0, 0), answers: vec![] });
                } else {
                    i.generation = a.num()?;
                    let days: f64 = a.num()?;
                    i.lost = (days > 0.0).then(|| clock().saturating_sub((days * 86_400.0) as u64));
                    if i.generation >= GENERATIONS {
                        return Err("The device can\'t replace this key again.".into());
                    }
                    let q = Request::Everyday { wallet: CHAT, generation: i.generation };
                    i.asking = Some(Asking { why: Why::Find, requests: vec![q], answers: vec![] });
                }
                return Ok(state(&i).into_bytes());
            }
            "new-words" => {
                let words = suite_core::keys::fresh_words(random, a.bytes()?)?;
                let drawing = drawn(&words)?;
                return Ok(object(|j| {
                    j.put("words", &words);
                    j.put("drawing", &drawing);
                })
                .into_bytes());
            }
            "word-list" => return Ok(suite_core::keys::list().into()),
            "drawing" => return Ok(drawn(a.text()?)?.into()),
            "check-words" => return suite_core::keys::seed(a.text()?).map(|_| ok(())),
            "check-host" => {
                let s = a.text()?;
                let h = host_in(s)?;
                return Ok(object(|j| {
                    j.put("host", &shown_host(&h));
                    j.flag("invitation", !apart(s).0.is_empty() && apart(s).1.is_some());
                })
                .into_bytes());
            }
            "begin" | "back" => {
                if i.shared.is_some() {
                    return Err("The app is already set up.".into());
                }
                let words = a.text()?;
                i.settings = Settings {
                    person: OWN,
                    host: host_in(a.text()?)?,
                    pace: a.num::<u64>()?.clamp(1, 60),
                    name: a.text()?.trim().into(),
                    mark: None,
                };
                let device = i.device(Some(words))?;
                if what == "begin" {
                    // Two phones with the same words would write over each other's address book, and the empty one could win.
                    if let Some((f, _)) = self.last(&i, &device, None)? {
                        return Ok(object(|j| {
                            j.flag("before", true);
                            j.num("contacts", f.contacts());
                        })
                        .into_bytes());
                    }
                    // Whoever comes back has a name in their address book, so only somebody new is asked for one.
                    if i.settings.name.is_empty() {
                        return Ok(object(|j| j.flag("nameless", true)).into_bytes());
                    }
                    let g = given(&answers(&device, &Given::requests(0, 0))?, 0, 0)?;
                    let phone = Phone::new(&i.settings.name, g, i.settings.pace, clock());
                    self.settle(&mut i, phone)?;
                    return Ok(state(&i).into_bytes());
                }
                let days: f64 = a.num()?;
                let lost = (days > 0.0).then(|| clock().saturating_sub((days * 86_400.0) as u64));
                return self.back(&mut i, &device, lost);
            }
            // Drive has given its part of the key, so nobody has typed any words (docs/WELCOME.md section 6).
            "begin-part" => {
                if i.shared.is_some() {
                    return Err("The app is already set up.".into());
                }
                let p = suite_core::part::messages(a.bytes()?).ok_or(OLD)?;
                i.settings = Settings {
                    person: OWN,
                    host: host_in(a.text()?)?,
                    pace: a.num::<u64>()?.clamp(1, 60),
                    name: a.text()?.trim().into(),
                    mark: None,
                };
                let branch = Branch { key: p.branch.key, chain: p.branch.chain };
                // A phone that uses this key began with the same branch. Taking its place needs the next one, and so the words.
                let there = away::find(&branch, i.settings.pace, &line::at(&i.settings.host), clock(), None);
                if let Some(f) = there.map_err(|e| e.to_string())? {
                    return Ok(object(|j| {
                        j.flag("before", true);
                        j.num("contacts", f.contacts());
                    })
                    .into_bytes());
                }
                if i.settings.name.is_empty() {
                    return Ok(object(|j| j.flag("nameless", true)).into_bytes());
                }
                let g = Given { watches: p.watches, branch, generation: 0, old: None, seal: p.own, seal_generation: 0 };
                let phone = Phone::new(&i.settings.name, g, i.settings.pace, clock());
                self.settle(&mut i, phone)?;
                return Ok(state(&i).into_bytes());
            }
            // As `begin` and `back`, with a key on a signing device: they say what it has to be asked for.
            "begin-signer" | "back-signer" => {
                if i.shared.is_some() {
                    return Err("The app is already set up.".into());
                }
                let host = host_in(a.text()?)?;
                let pace = a.num::<u64>()?.clamp(1, 60);
                let name: String = a.text()?.trim().into();
                // Somebody who was just told of an earlier phone, or asked for a name, goes on with the same device.
                let goes_on = match what {
                    "back-signer" => i.signer.before.take().is_some(),
                    _ => std::mem::take(&mut i.signer.nameless),
                };
                if !goes_on {
                    i.signer = Signing::default();
                    i.settings.mark = None;
                }
                i.settings = Settings { person: SIGNER, host, pace, name, mark: i.settings.mark };
                i.found = None;
                if what == "begin-signer" {
                    i.asking = Some(Asking { why: Why::Begin, requests: Given::requests(0, 0), answers: vec![] });
                } else {
                    let days: f64 = a.num()?;
                    i.lost = (days > 0.0).then(|| clock().saturating_sub((days * 86_400.0) as u64));
                    i.signer.best = None;
                    i.asking = Some(search(0));
                }
                self.onward(&mut i)?;
                return Ok(state(&i).into_bytes());
            }
            // The CBOR request for the one that is waiting, as Allodial Key takes it.
            "device-ask" => return self.device_ask(&i),
            // What Allodial Key gave back for it.
            "device-answer" => {
                let raw = a.bytes()?;
                self.device_answer(&mut i, raw)?;
                return Ok(state(&i).into_bytes());
            }
            // Whether these are the words of the key that this phone uses.
            "mine" => {
                i.shared()?;
                return i.device(Some(a.text()?)).map(|_| ok(()));
            }
            "approve" => {
                let words = a.text().ok();
                self.approve(&mut i, words)?;
                // Whoever typed the words has done it for all that is asked now. A device asks for each.
                while i.settings.person == OWN && i.asking.is_some() {
                    self.approve(&mut i, words)?;
                }
                return Ok(state(&i).into_bytes());
            }
            "refuse" => {
                i.asking = None;
                if i.shared.is_none() {
                    (i.signer, i.found) = (Signing::default(), None);
                }
                return Ok(state(&i).into_bytes());
            }
            "host" => {
                let host = host_in(a.text()?)?;
                let s = i.shared()?;
                i.settings.host = host;
                s.keep.write(&[("settings".into(), Some(i.settings.write()))]).map_err(|e| e.to_string())?;
                *lock(&s.stop) = true;
                s.wake.notify_all();
                if let Some(t) = i.thread.take() {
                    let _ = t.join();
                }
                *lock(&s.stop) = false;
                let h = line::at(&i.settings.host);
                self.run(&mut i, s, h);
                return Ok(ok(()));
            }
            _ => {}
        }
        if what == "demo" || what == "demo-track" {
            let (play, from) = suite_messages::games::demo(a.num()?).ok_or("There is nothing to show.")?;
            if what == "demo" {
                return Ok(object(|j| games::demo(j, &play, from)).into_bytes());
            }
            return Ok(play.track(a.num()?).map(|t| t.bytes()).unwrap_or_default());
        }
        let s = i.shared()?;
        let r = &mut random;
        match what {
            "talk" => {
                let n = a.num()?;
                let p = lock(&s.phone);
                let c = p.contact(n).ok_or("That contact doesn’t exist.")?;
                Ok(talk(&p, c).into_bytes())
            }
            "rows" => {
                let (n, since, most) = (a.num()?, a.num()?, a.num()?);
                let from = Some(a.text()?).filter(|t| !t.is_empty()).map(id).transpose()?;
                let p = lock(&s.phone);
                let r = p.rows(n, since, most, from).ok_or("That contact doesn’t exist.")?;
                Ok(rows(&p, p.contact(n).expect("just seen"), &r).into_bytes())
            }
            "earlier" => {
                let (n, before, most) = (a.num()?, a.id()?, a.num()?);
                let p = lock(&s.phone);
                let r = p.earlier(n, &before, most).ok_or("This message no longer exists.")?;
                Ok(rows(&p, p.contact(n).expect("just seen"), &r).into_bytes())
            }
            "find" => {
                let (words, n) = (a.text()?, a.num::<u32>()?);
                let p = lock(&s.phone);
                let found = p.find(words, (n > 0).then_some(n), 200);
                let list = |j: &mut Json| {
                    for (n, e) in found {
                        j.object(|j| {
                            j.num("n", n);
                            j.put("id", &hexed(&e.id));
                            j.num("at", e.at);
                            j.flag("mine", e.mine);
                            let said = e.text().map(|_| p.spoken(n, &line(e)));
                            j.put("text", &said.unwrap_or_else(|| line(e)));
                            // In a group, who of them wrote it.
                            if let Some(a) = e.among.as_ref().filter(|_| !e.mine) {
                                j.put("writer", &groups::name(&p, n, &a.by));
                            }
                        });
                    }
                };
                Ok(object(|j| j.list("found", list)).into_bytes())
            }
            "edit" => {
                let (n, id, text) = (a.num()?, a.id()?, a.text()?);
                change(&s, |p, now| p.edit(n, &id, text, now, r)).map(ok)
            }
            "take-back" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, now| p.take_back(n, &id, now, r)).map(ok)
            }
            "played" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.played(n, &id)).map(ok)
            }
            "unread" => {
                let n = a.num()?;
                change(&s, |p, _| p.unread(n)).map(ok)
            }
            "pin" => {
                let (n, on) = (a.num()?, a.num::<u8>()? == 1);
                change(&s, |p, _| p.pin(n, on)).map(ok)
            }
            "mute" => {
                let (n, on) = (a.num()?, a.num::<u8>()? == 1);
                change(&s, |p, _| p.set_aside(n, |a| a.muted = on)).map(ok)
            }
            "gone" => {
                let (n, seconds) = (a.num()?, a.num()?);
                change(&s, |p, _| p.set_aside(n, |a| a.gone = seconds)).map(ok)
            }
            "draft" => {
                let (n, draft, reply) = (a.num()?, a.text()?.to_string(), a.text()?);
                let reply = if reply.is_empty() { None } else { Some(id(reply)?) };
                change(&s, |p, _| p.set_aside(n, |a| (a.draft, a.reply) = (draft, reply))).map(ok)
            }
            // Of a contact, and with 0 our own.
            "face" => Ok(lock(&s.phone).face_of(a.num()?).to_vec()),
            "set-face" => {
                let (n, drawn, face) = (a.num()?, a.num()?, a.bytes()?.to_vec());
                change(&s, |p, _| p.set_face(n, drawn, face)).map(ok)
            }
            // Our name, and our picture: 1 leaves it as it is, and with 0 it is what follows.
            "set-me" => {
                let (name, kept, picture) = (a.text()?, a.num::<u8>()? == 1, a.bytes()?);
                change(&s, |p, now| {
                    let picture = if kept { p.face_of(0).to_vec() } else { picture.to_vec() };
                    p.set_me(name, &picture, now, r)
                })
                .map(ok)
            }
            "voice" => {
                let (n, bytes, long, wave, how) = (a.num()?, a.bytes()?, a.num()?, a.bytes()?.to_vec(), a.how()?);
                let like = File { name: "voice.aac".into(), voice: Some((long, wave)), ..Default::default() };
                let id = with_file(&s, like, bytes, |p, f, now| p.send_cut(n, f, "", how, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            "forward" => {
                // It says nothing about where it is from, and a file is sealed anew, so the host can't tell that it is the same one.
                let (n, id, to) = (a.num()?, a.id()?, a.num()?);
                let (text, file) = {
                    let p = lock(&s.phone);
                    let shown = p.shown.iter().find(|(k, e)| *k == n && e.id == id).map(|(_, e)| e);
                    let e =
                        p.contact(n).and_then(|c| c.entry(&id)).or(shown).ok_or("This message no longer exists.")?;
                    (e.text().map(str::to_string), e.file().cloned())
                };
                let whole = match &file {
                    Some(f) => {
                        Phone::join(f, &mut |k| s.keep.get(k).ok()?).ok_or("The file hasn’t fully arrived yet.")?
                    }
                    None => vec![],
                };
                if to == SELF {
                    change(&s, |p, now| Ok(p.note_to_self(now)))?;
                }
                let how = How { gone: lock(&s.phone).aside(to).gone, ..Default::default() };
                let id = match (&text, file) {
                    (_, Some(f)) => {
                        let text = text.as_deref().unwrap_or_default();
                        with_file(&s, f, &whole, |p, f, now| p.send_cut(to, f, text, how, now, r))?
                    }
                    (Some(t), _) => change(&s, |p, now| p.write(to, t, how, now, r))?,
                    _ => return Err("This can’t be forwarded.".into()),
                };
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            // For somebody who shall use the same host. Whoever has it can use it.
            "host-code" => {
                let h = Way::read(&i.settings.host).map(|w| w.letters()).ok_or("This server has no code.")?;
                Ok(object(|j| j.put("code", &h)).into_bytes())
            }
            "looked" => {
                let n = a.num()?;
                change(&s, |p, now| {
                    p.looked(n, now);
                    Ok(())
                })
                .map(ok)
            }
            // The notes to oneself, which begin with this.
            "self" => {
                let n = change(&s, |p, now| Ok(p.note_to_self(now)))?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            "invite" => {
                let name = a.text()?;
                named(name)?;
                let n = change(&s, |p, now| p.invite(name, now, r))?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            "accept" => {
                let (letters, name) = (a.text()?, a.text()?);
                named(name)?;
                let (letters, theirs) = apart(letters);
                let theirs = theirs.map(|h| Way::read(&h).ok_or("This invitation is damaged.")).transpose()?;
                if theirs
                    .is_some_and(|t| Way::read(&i.settings.host).is_none_or(|o| (o.key, o.pass) != (t.key, t.pass)))
                {
                    return Err("This invitation is for a different server. You both have to use the same one.".into());
                }
                let scanned = a.num::<u8>().is_ok_and(|x| x == 1);
                let n = change(&s, |p, now| {
                    let n = p.accept(&letters, name, now, r)?;
                    if scanned {
                        p.seen(n)?;
                    }
                    Ok(n)
                })?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            "confirm" => {
                let (n, letters) = (a.num()?, a.text()?);
                let met = change(&s, |p, _| p.scan_confirm(n, letters))?;
                Ok(object(|j| j.flag("met", met)).into_bytes())
            }
            "compared" => {
                let (n, same) = (a.num()?, a.num::<u8>()? == 1);
                change(&s, |p, _| p.compared(n, same)).map(ok)
            }
            "rename" => {
                let (n, name) = (a.num()?, a.text()?);
                change(&s, |p, _| p.rename(n, name)).map(ok)
            }
            "remove" => {
                let n = a.num()?;
                change(&s, |p, _| p.remove(n)).map(ok)
            }
            "go-on" => {
                let n = a.num()?;
                change(&s, |p, _| p.go_on(n)).map(ok)
            }
            "write" => {
                let (n, text, how) = (a.num()?, a.text()?, a.how()?);
                let id = change(&s, |p, now| p.write(n, text, how, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            // The last calls with everybody.
            "calls" => {
                let p = lock(&s.phone);
                let is = |e: &Entry| matches!(e.body, Body::Said(What::Call { .. })) && !e.hidden();
                let of = p.contacts.iter().flat_map(|c| c.log.values().map(move |e| (c, e)));
                let mut all: Vec<_> = of.filter(|(_, e)| is(e)).collect();
                all.sort_by_key(|(_, e)| std::cmp::Reverse(e.at));
                Ok(object(|j| {
                    j.list("calls", |j| {
                        for (c, e) in all.into_iter().take(200) {
                            let Body::Said(What::Call { video, ended, seconds, .. }) = &e.body else { continue };
                            j.object(|j| {
                                j.num("n", c.n);
                                j.put("id", &hexed(&e.id));
                                j.num("at", e.at);
                                j.flag("mine", e.mine);
                                j.put("text", called(e, *video, *ended));
                                j.flag("video", *video);
                                j.flag("missed", !e.mine && is_missed(e, *ended));
                                j.num("seconds", seconds);
                            });
                        }
                    })
                })
                .into_bytes())
            }
            "react" => {
                let (n, to, mark) = (a.num()?, a.id()?, a.text()?);
                change(&s, |p, now| p.react(n, to, mark, now, r)).map(ok)
            }
            "file" => {
                let (n, (like, bytes), how) = (a.num()?, picked(&mut a)?, a.how()?);
                let text = a.text().unwrap_or_default();
                let id = with_file(&s, like, bytes, |p, f, now| p.send_cut(n, f, text, how, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            // Files for the next message. They are kept with the draft, and nothing goes out before they are sent.
            "attach" => {
                let (n, (like, bytes)) = (a.num()?, picked(&mut a)?);
                let id = with_file(&s, like, bytes, |p, f, _| p.attach(n, f, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            "detach" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.detach(n, &id)).map(ok)
            }
            "send-tray" => {
                let (n, ids, text, how) = (a.num()?, a.text()?, a.text()?, a.how()?);
                let ids = ids.split(',').map(id).collect::<Result<Vec<_>, _>>()?;
                change(&s, |p, now| p.send_tray(n, &ids, text, how, now)).map(ok)
            }
            "small" | "whole" => {
                let (n, id) = (a.num()?, a.id()?);
                let f = file_of(&lock(&s.phone), n, &id).ok_or("This file no longer exists.")?;
                if what == "small" {
                    return Ok(f.picture.map(|p| p.2).unwrap_or_default());
                }
                Phone::join(&f, &mut |k| s.keep.get(k).ok()?).ok_or_else(|| "The file hasn’t fully arrived yet.".into())
            }
            "want" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.want(n, &id)).map(ok)
            }
            "delete" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.delete(n, &id)).map(ok)
            }
            "ask" => {
                let (n, about) = (a.num()?, a.text()?);
                let id = change(&s, |p, now| p.ask_proof(n, about, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            "plain" => Ok(object(|j| j.put("text", &prove::plain(a.text().unwrap_or_default()))).into_bytes()),
            "prove" => {
                let (n, id, yes) = (a.num()?, a.id()?, a.num::<u8>()? == 1);
                if !yes {
                    return change(&s, |p, now| p.prove(n, &id, None, now, r)).map(ok);
                }
                let q = lock(&s.phone).proof_request(n, &id).ok_or("There is no open question.")?;
                i.asking = Some(Asking { why: Why::Proof(n, id), requests: vec![q], answers: vec![] });
                Ok(state(&i).into_bytes())
            }
            "move" => {
                // The device signs for one contact after the other.
                let next = lock(&s.phone).moves().into_iter().next().ok_or("There is nothing to sign.")?;
                i.asking = Some(Asking { why: Why::Move(next.0), requests: vec![next.1], answers: vec![] });
                Ok(state(&i).into_bytes())
            }
            "open-old" => {
                let requests = lock(&s.phone).open_requests().to_vec();
                i.asking = Some(Asking { why: Why::Open, requests, answers: vec![] });
                Ok(state(&i).into_bytes())
            }
            "storage" => Ok(storage(&lock(&s.phone)).into_bytes()),
            "close-old" => change(&s, |p, _| {
                p.close_old();
                Ok(())
            })
            .map(ok),
            // Whether nobody rings for messages, neither from here nor to here.
            "quiet" => {
                let quiet = a.num::<u8>()? == 1;
                change(&s, |p, now| {
                    p.set_quiet(quiet, now, &mut random);
                    Ok(())
                })
                .map(ok)
            }
            "seal-days" => {
                let days = a.num()?;
                change(&s, |p, _| {
                    p.set_seal_days(days);
                    Ok(())
                })
                .map(ok)
            }
            "game" => {
                let (n, kind, begins) = (a.num()?, a.num()?, a.num()?);
                let begins = Begins::from(begins).ok_or("Someone has to begin.")?;
                let id = change(&s, |p, now| p.start_game(n, kind, begins, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            // Moves are written as hex, and none gives up.
            "play" => {
                let (n, id, m) = (a.num()?, a.id()?, bytes(a.text()?)?);
                let made = change(&s, |p, now| p.play(n, id, &m, now));
                // A call with them carries it too.
                drop(i);
                self.calls.moves();
                made.map(ok)
            }
            // What a move would look like that is about to be made.
            "try" => {
                let (n, id, m) = (a.num()?, a.id()?, bytes(a.text()?)?);
                let p = lock(&s.phone);
                let e = p.contact(n).and_then(|c| c.entry(&id)).ok_or("This game no longer exists.")?;
                let (side, play) = (e.side(), e.play.clone().ok_or("This game no longer exists.")?);
                drop(p);
                drop(i);
                let none = "The rules don’t allow this now.";
                Ok(play.attempt(side, &m).filter(|_| play.awaits(side)).ok_or(none)?.bytes())
            }
            "hide" => {
                let (n, id, m) = (a.num()?, a.id()?, bytes(a.text()?)?);
                let fleet = m[..].try_into().map_err(|_| "Place all five ships.")?;
                let made = change(&s, |p, now| p.hide(n, id, fleet, now));
                drop(i);
                self.calls.moves();
                made.map(ok)
            }
            // A round against the clock: its beginning, a word, and its end once the time is over.
            "round" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, now| p.begin_round(n, id, now, clock_ms())).map(ok)
            }
            "found" => {
                let (n, id, word) = (a.num()?, a.id()?, a.text()?);
                let good = change(&s, |p, _| p.find_word(n, id, word, clock_ms()))?;
                Ok(object(|j| j.flag("good", good)).into_bytes())
            }
            "round-over" => change(&s, |p, now| {
                p.rounds_over(now, clock_ms(), true);
                Ok(())
            })
            .map(ok),
            "watched" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.watched(n, &id)).map(ok)
            }
            "one" => {
                let (n, id) = (a.num()?, a.id()?);
                let p = lock(&s.phone);
                let c = p.contact(n).ok_or("That contact doesn’t exist.")?;
                let e = c.entry(&id).ok_or("This game no longer exists.")?;
                Ok(object(|j| j.list("entries", |j| entry(j, &p, c, e, false))).into_bytes())
            }
            // The game before its move number K with that move, and what rolled and flew in it.
            "game-at" | "track" => {
                let (n, id, k) = (a.num()?, a.id()?, a.num()?);
                let (p, gone) = (lock(&s.phone), "This game no longer exists.");
                let shown = p.shown.iter().find(|(m, e)| *m == n && e.id == id).map(|(_, e)| e);
                let e = p.contact(n).and_then(|c| c.entry(&id)).or(shown).ok_or(gone)?;
                if what == "game-at" {
                    return Ok(object(|j| games::at(j, &p, n, e, k)).into_bytes());
                }
                // Working it out takes a moment, and nobody else has to wait for it.
                let play = e.play.clone().ok_or(gone)?;
                drop(p);
                drop(i);
                Ok(play.track(k).map(|t| t.bytes()).unwrap_or_default())
            }
            "group-new" => {
                let (title, name) = (a.text()?, a.text()?);
                let n = change(&s, |p, now| p.start_group(title, name, now, r))?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            "group-invite" => {
                let (n, who) = (a.num()?, a.num()?);
                let id = change(&s, |p, now| p.invite_into(n, who, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            "group-uninvite" => {
                let (n, who) = (a.num()?, a.num()?);
                change(&s, |p, now| p.cancel_invite(n, who, now, r)).map(ok)
            }
            "group-yes" => {
                let (from, id, name) = (a.num()?, a.id()?, a.text()?);
                let n = change(&s, |p, now| {
                    let n = p.accept_into(from, &id, name, now, r)?;
                    p.played(from, &id)?;
                    Ok(n)
                })?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            // Only this phone notes it, and nobody is told.
            "group-no" => {
                let (from, id) = (a.num()?, a.id()?);
                change(&s, |p, _| p.played(from, &id)).map(ok)
            }
            "group-page" => {
                let n = a.num()?;
                let p = lock(&s.phone);
                let c = p.contact(n).filter(|c| c.crowd.is_some()).ok_or("This isn’t a group.")?;
                Ok(object(|j| groups::page(j, &p, c)).into_bytes())
            }
            "delivered" => {
                let (n, id) = (a.num()?, a.id()?);
                let p = lock(&s.phone);
                let c = p.contact(n).filter(|c| c.crowd.is_some()).ok_or("This isn’t a group.")?;
                let e = c.entry(&id).ok_or("This message no longer exists.")?;
                Ok(object(|j| groups::delivered(j, &p, c, e)).into_bytes())
            }
            "group-act" => {
                let (n, act) = (a.num()?, a.text()?);
                // A picture comes as it is, everything else as words.
                let (picture, what) = match act {
                    "picture" => (a.bytes()?, ""),
                    _ => (&[][..], a.text()?),
                };
                if picture.len() > PICTURE_MOST {
                    return Err("This picture is too large.".into());
                }
                change(&s, |p, now| {
                    let may_now = p.crowd(n).and_then(Crowd::group).map_or(0, |g| g.state().may);
                    let who = || groups::unhexed(what).map_err(|_| "This person isn’t in the group.");
                    let act = match act {
                        "admin" => Act::Admin { who: who()?, on: true },
                        "admin-back" => Act::Admin { who: who()?, on: false },
                        "remove" => Act::Remove(who()?),
                        "name" => Act::Name(what.trim().into()),
                        "about" => Act::About(what.trim().into()),
                        "timer" => Act::Gone(what.parse().map_err(|_| "This isn’t a number.")?),
                        "picture" => Act::Picture(picture.to_vec()),
                        "may" => {
                            let (right, on) = what.split_once(' ').ok_or("There is no such command.")?;
                            let bit = match right {
                                "write" => may::WRITE,
                                "add" => may::ADD,
                                "name" => may::NAME,
                                "pin" => may::PIN,
                                _ => return Err("There is no such command."),
                            };
                            Act::May(if on == "1" { may_now | bit } else { may_now & !bit })
                        }
                        "close-link" => Act::Link(None),
                        _ => return Err("There is no such command."),
                    };
                    p.change_group(n, act, now)
                })
                .map(ok)
            }
            "group-face" => {
                let n = a.num()?;
                let p = lock(&s.phone);
                let g = p.crowd(n).and_then(Crowd::group).ok_or("This isn’t a group.")?;
                Ok(g.state().picture.clone())
            }
            "group-leave" => {
                let (n, next) = (a.num()?, a.text()?);
                let next = Some(next).filter(|t| !t.is_empty()).map(groups::unhexed).transpose()?;
                change(&s, |p, now| p.leave(n, next.as_ref(), now, r)).map(ok)
            }
            "group-link" => {
                let n = a.num()?;
                change(&s, |p, now| p.open_link(n, now, r)).map(ok)
            }
            "group-ask" => {
                let (letters, name) = (a.text()?, a.text()?);
                let letters: String = letters.chars().filter(|c| !c.is_whitespace()).collect();
                let n = change(&s, |p, now| p.ask_into(&letters.to_ascii_lowercase(), name, now, r))?;
                Ok(object(|j| j.num("n", n)).into_bytes())
            }
            "group-let-in" => {
                let (n, key) = (a.num()?, groups::unhexed(a.text()?)?);
                let yes = match a.text()? {
                    "yes" => true,
                    "no" => false,
                    _ => return Err("This is neither yes nor no.".into()),
                };
                change(&s, |p, now| p.let_in(n, &key, yes, now)).map(ok)
            }
            "group-hide" => {
                let (n, who, on) = (a.num()?, groups::unhexed(a.text()?)?, a.num::<u8>()? == 1);
                change(&s, |p, _| {
                    p.note_group(n, |w| _ = if on { w.hidden.insert(who) } else { w.hidden.remove(&who) })
                })
                .map(ok)
            }
            "group-seen" => {
                let n = a.num()?;
                change(&s, |p, _| p.note_group(n, |w| w.fresh.clear())).map(ok)
            }
            "group-notify" => {
                let (n, level) = (a.num()?, a.num::<u8>()?.min(2));
                change(&s, |p, _| p.note_group(n, |w| w.notify = level)).map(ok)
            }
            "group-meet" => {
                let (n, who) = (a.num()?, groups::unhexed(a.text()?)?);
                let k = change(&s, |p, now| p.ask_member(n, &who, now, r))?;
                Ok(object(|j| j.num("n", k)).into_bytes())
            }
            "group-again" => {
                let (n, without) = (a.num()?, a.text()?);
                let without = Some(without).filter(|t| !t.is_empty()).map(groups::unhexed).transpose()?;
                let new = change(&s, |p, now| p.start_again(n, without.as_ref(), now, r))?;
                Ok(object(|j| j.num("n", new)).into_bytes())
            }
            "poll" => {
                let (n, question, several) = (a.num()?, a.text()?, a.num::<u8>()? == 1);
                let mut answers = vec![];
                while let Ok(x) = a.text() {
                    answers.push(x.to_string());
                }
                let id = change(&s, |p, now| p.poll(n, question, &answers, several, now, r))?;
                Ok(object(|j| j.put("id", &hexed(&id))).into_bytes())
            }
            // The answers by their places, with commas. None takes the vote back.
            "vote" => {
                let (n, id, picks) = (a.num()?, a.id()?, a.text()?);
                let picks = picks.split(',').filter(|x| !x.is_empty()).map(str::parse);
                let picks: Vec<u8> = picks.collect::<Result<_, _>>().map_err(|_| "This isn’t a number.")?;
                change(&s, |p, now| p.vote(n, &id, &picks, now, r)).map(ok)
            }
            "poll-end" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, now| p.end_poll(n, &id, now, r)).map(ok)
            }
            "pin-message" => {
                let (n, id, on) = (a.num()?, a.id()?, a.num::<u8>()? == 1);
                change(&s, |p, now| p.pin_message(n, &id, on, now, r)).map(ok)
            }
            "remove-message" => {
                let (n, id) = (a.num()?, a.id()?);
                change(&s, |p, now| p.remove_message(n, &id, now, r)).map(ok)
            }
            _ => Err("There is no such command.".into()),
        }
    }

    /// Waits until something changed that can be seen, or the time is over.
    fn wait(&self, version: u64, ms: u64) -> Result<String, String> {
        let end = Instant::now() + Duration::from_millis(ms.min(60_000));
        loop {
            let i = lock(&self.inner);
            let shared = i.shared.clone();
            // Without a network the loop may hang for a while, and what disappears has to go in front of somebody's eyes.
            shared.iter().for_each(|s| s.alone());
            let now = shared.as_ref().map_or(0, |s| lock(&s.phone).version);
            let left = end.saturating_duration_since(Instant::now());
            if now != version || left.is_zero() {
                return Ok(state(&i));
            }
            drop(i);
            // It sleeps until something happens, so a phone that lies there isn't kept busy. The app may have been stopped or set up anew
            // since, so it looks again after a while in any case.
            let Some(s) = shared else {
                std::thread::sleep(left.min(Duration::from_millis(300)));
                continue;
            };
            let same = |p: &mut Phone| p.version == version;
            drop(s.news.wait_timeout_while(
                lock(&s.phone),
                if s.is_asleep() { left } else { left.min(Duration::from_secs(5)) },
                same,
            ));
        }
    }

    /// Somebody pressed the button.
    fn approve(&self, i: &mut Inner, words: Option<&str>) -> Result<(), String> {
        let device = i.device(words)?;
        let asking = i.asking.as_ref().ok_or("The device isn’t asked for anything.")?;
        let answer = device.answer(&asking.requests[asking.answers.len()], &mut random);
        // A request that the device refuses isn't asked again.
        let answer = answer.inspect_err(|_| i.asking = None)?;
        self.answered(i, answer)
    }

    /// The request that is waiting, for Allodial Key.
    fn device_ask(&self, i: &Inner) -> Out {
        if i.settings.person != SIGNER {
            return Err("There is no signing device.".into());
        }
        let asking = i.asking.as_ref().ok_or("The device isn’t asked for anything.")?;
        let q = &asking.requests[asking.answers.len()];
        let kept = i.shared.as_ref().map(|s| (s, asked(q)));
        let mut number = [0; 32];
        if q.is_random() {
            // The same request has to come again with the same number, also after the app was closed. With a new one each time, a
            // dishonest device could break off until it likes the result.
            let (s, note) = kept.as_ref().ok_or(NOT_ASKED)?;
            match s.keep.get(note).map_err(|e| e.to_string())? {
                Some(had) => number = had.try_into().map_err(|_| "The saved messages can’t be read.")?,
                None => {
                    random(&mut number);
                    let note = [(note.clone(), Some(number.to_vec()))];
                    s.keep.write(&note).map_err(|e| format!("Couldn’t save. {e}"))?;
                }
            }
        }
        let own = i.shared.as_ref().map(|s| lock(&s.phone).watch().clone());
        q.ask(own.as_ref(), &number).ok_or_else(|| NOT_ASKED.into())
    }

    /// Checks what came and goes on with it as if the device had been asked directly.
    fn device_answer(&self, i: &mut Inner, raw: &[u8]) -> Result<(), String> {
        if i.settings.person != SIGNER {
            return Err("There is no signing device.".into());
        }
        let asking = i.asking.as_ref().ok_or("The device isn’t asked for anything.")?;
        let q = asking.requests[asking.answers.len()].clone();
        let reply = Reply::read(raw).ok_or(NOT_ASKED)?;
        let [mark] = reply.marks[..] else { return Err(SEVERAL.into()) };
        if i.settings.mark.is_some_and(|had| had != mark) {
            return Err(ANOTHER.into());
        }
        let note = asked(&q);
        let mut number = [0; 32];
        if q.is_random() {
            let s = i.shared()?;
            let had = s.keep.get(&note).map_err(|e| e.to_string())?.ok_or(NOT_ASKED)?;
            number = had.try_into().map_err(|_| NOT_ASKED)?;
        }
        let own = i.shared.as_ref().map(|s| lock(&s.phone).watch().clone());
        let answer = q.answered(&reply.result, own.as_ref(), &number).ok_or(NOT_ASKED)?;
        i.settings.mark = Some(mark);
        if q.is_random() {
            let s = i.shared()?;
            self.answered(i, answer)?;
            return s.keep.write(&[(note, None)]).map_err(|e| format!("Couldn’t save. {e}"));
        }
        if i.shared.is_none() {
            i.signer.had.push((q, answer.clone()));
        }
        self.answered(i, answer)?;
        self.onward(i)
    }

    /// Answers what the device has given already.
    fn onward(&self, i: &mut Inner) -> Result<(), String> {
        while let Some(a) = i.asking.as_ref() {
            let q = &a.requests[a.answers.len()];
            let Some((_, had)) = i.signer.had.iter().find(|(had, _)| had == q) else { break };
            let had = had.clone();
            self.answered(i, had)?;
        }
        Ok(())
    }

    /// One answer for what is waiting, and what follows once all are there.
    fn answered(&self, i: &mut Inner, answer: Answer) -> Result<(), String> {
        let mut asking = i.asking.take().ok_or("The device isn’t asked for anything.")?;
        asking.answers.push(answer);
        if asking.answers.len() < asking.requests.len() {
            i.asking = Some(asking);
            return Ok(());
        }
        let r = &mut random;
        match asking.why {
            Why::Setup => {
                let g = given(&asking.answers, 0, 0)?;
                let phone = Phone::new(&i.settings.name, g, i.settings.pace, clock());
                self.settle(i, phone)
            }
            Why::Begin => {
                let g = given(&asking.answers, 0, 0)?;
                // As in `begin-part`: a phone that uses this key began with the same branch.
                let there = away::find(&g.branch, i.settings.pace, &line::at(&i.settings.host), clock(), None);
                if let Some(f) = there.map_err(|e| e.to_string())? {
                    i.signer.before = Some(f.contacts());
                    return Ok(());
                }
                // As in `begin`: only somebody new is asked for a name.
                if i.settings.name.is_empty() {
                    i.signer.nameless = true;
                    return Ok(());
                }
                let phone = Phone::new(&i.settings.name, g, i.settings.pace, clock());
                self.settle(i, phone)
            }
            Why::Search(g) => {
                let [Answer::Everyday(old)] = &asking.answers[..] else { return Err(NOT_ASKED.into()) };
                let host = line::at(&i.settings.host);
                let found = away::find(old, i.settings.pace, &host, clock(), i.lost).map_err(|e| e.to_string())?;
                let none = found.is_none();
                if let Some(f) = found {
                    i.signer.best = Some((f, g));
                }
                let newest = i.signer.best.as_ref().map_or(0, |b| b.1);
                // One that never wrote an address book may lie in between.
                let over = none && (g > newest + 1 || i.signer.best.is_none() && g > 1);
                if !over && g + 1 < GENERATIONS {
                    i.asking = Some(search(g + 1));
                    return Ok(());
                }
                let (found, generation) = i.signer.best.take().ok_or(NOTHING_THERE)?;
                let requests = found.requests(generation + 1);
                (i.generation, i.found) = (generation, Some(found));
                i.asking = Some(Asking { why: Why::Restore, requests, answers: vec![] });
                Ok(())
            }
            Why::Find => {
                let [Answer::Everyday(old)] = &asking.answers[..] else { return Err("This isn’t a key.".into()) };
                let host = line::at(&i.settings.host);
                let found = find(old, i.settings.pace, &host, i.lost)?;
                let requests = found.requests(i.generation + 1);
                i.found = Some(found);
                i.asking = Some(Asking { why: Why::Restore, requests, answers: vec![] });
                Ok(())
            }
            Why::Restore => {
                let found = i.found.take().ok_or("The address book was deleted.")?;
                let (contacts, left_out) = (found.contacts(), found.left_out.clone());
                let g = given(&asking.answers, i.generation + 1, found.book.seal_generation)?;
                let phone = found.phone(g, clock(), r).map_err(|e| e.to_string())?;
                self.settle(i, phone)?;
                if i.settings.person == SIGNER {
                    i.signer = Signing { restored: Some((contacts, left_out)), ..Signing::default() };
                    // Telling the contacts goes on by itself.
                    let s = i.shared()?;
                    let next = lock(&s.phone).moves().into_iter().next();
                    i.asking = next.map(|(n, q)| Asking { why: Why::Move(n), requests: vec![q], answers: vec![] });
                }
                Ok(())
            }
            Why::Move(n) => {
                let s = i.shared()?;
                change(&s, |p, _| p.moved(&n, &asking.answers[0]))?;
                if let Some((n, q)) = lock(&s.phone).moves().into_iter().next() {
                    i.asking = Some(Asking { why: Why::Move(n), requests: vec![q], answers: vec![] });
                }
                Ok(())
            }
            Why::Proof(n, id) => {
                let s = i.shared()?;
                change(&s, |p, now| p.prove(n, &id, Some(&asking.answers[0]), now, r))
            }
            Why::Open => {
                let s = i.shared()?;
                change(&s, |p, now| p.open_old(&asking.answers[0], &asking.answers[1], now, r))
            }
        }
    }

    /// The address book of the phone that somebody had last, and which phone of theirs that was.
    fn last(&self, i: &Inner, device: &SoftDevice, lost: Option<u64>) -> Result<Option<(Found, u32)>, String> {
        let host = line::at(&i.settings.host);
        let (mut found, mut generation) = (None, 0);
        for g in 0..GENERATIONS {
            let q = Request::Everyday { wallet: CHAT, generation: g };
            let Answer::Everyday(old) = device.answer(&q, &mut random)? else {
                return Err("This isn’t a key.".into());
            };
            match away::find(&old, i.settings.pace, &host, clock(), lost).map_err(|e| e.to_string())? {
                Some(f) => (found, generation) = (Some(f), g),
                // One that never wrote an address book may lie in between.
                None if g > generation + 1 || found.is_none() && g > 1 => break,
                None => {}
            }
        }
        Ok(found.map(|f| (f, generation)))
    }

    /// A new phone for somebody who has their words.
    fn back(&self, i: &mut Inner, device: &SoftDevice, lost: Option<u64>) -> Out {
        let (found, generation) = self.last(i, device, lost)?.ok_or(NOTHING_THERE)?;
        let (contacts, left_out) = (found.contacts(), found.left_out.clone());
        let g = given(&answers(device, &found.requests(generation + 1))?, generation + 1, found.book.seal_generation)?;
        let phone = found.phone(g, clock(), &mut random).map_err(|e| e.to_string())?;
        self.settle(i, phone)?;
        let s = i.shared()?;
        loop {
            let Some((n, q)) = lock(&s.phone).moves().into_iter().next() else { break };
            let a = device.answer(&q, &mut random)?;
            change(&s, |p, _| p.moved(&n, &a))?;
        }
        Ok(object(|j| {
            j.num("contacts", contacts);
            j.list("left_out", |j| left_out.iter().for_each(|n| j.text(n)));
        })
        .into_bytes())
    }

    fn settle(&self, i: &mut Inner, mut phone: Phone) -> Result<(), String> {
        let keep = Folder::open(&self.root, self.key).map_err(|e| e.to_string())?;
        let mut c = phone.changes();
        c.push(("settings".into(), Some(i.settings.write())));
        keep.write(&c).map_err(|e| e.to_string())?;
        // Nothing is left of setting up with a device, also if the phone was set up with words after all. `state` would still say it.
        i.signer = Signing::default();
        self.start(i, phone, keep);
        Ok(())
    }
}

fn answers(device: &SoftDevice, requests: &[Request]) -> Result<Vec<Answer>, String> {
    requests.iter().map(|q| device.answer(q, &mut random)).collect()
}

fn search(generation: u32) -> Asking {
    let q = Request::Everyday { wallet: CHAT, generation };
    Asking { why: Why::Search(generation), requests: vec![q], answers: vec![] }
}

/// The note with the random number for a request. It isn't among the notes that are read at the start.
fn asked(q: &Request) -> String {
    format!("p/asked/{}", hexed(&suite_core::crypto::sha256(&q.write())))
}

fn given(a: &[Answer], generation: u32, seal_generation: u32) -> Result<Given, String> {
    Given::from(a, generation, seal_generation).ok_or_else(|| "This isn’t what the device was asked for.".to_string())
}

/// The address alone, since the code lets everybody in who has it.
fn shown_host(host: &str) -> String {
    Way::read(host).map_or_else(|| host.into(), |w| w.address)
}

fn find(old: &Branch, pace: u64, host: &impl suite_core::host::Host, lost: Option<u64>) -> Result<Found, String> {
    let found = away::find(old, pace, host, clock(), lost).map_err(|e| e.to_string())?;
    found.ok_or_else(|| "No address book found for this key. Have you replaced your phone before?".into())
}

fn standing(c: &Contact) -> &'static str {
    match c.standing() {
        Standing::Invited => "invited",
        Standing::Answered => "answered",
        Standing::Used => "used",
        Standing::Expired => "expired",
        Standing::NeedsDevice => "needs-device",
        Standing::Connected => "connected",
        Standing::Copied => "copied",
        Standing::Alone => "self",
        Standing::Group => "group",
        Standing::Waiting => "waiting",
        Standing::Out => "out",
    }
}

/// The device shows this name when it signs something for them. Without one, nobody could tell there who asks.
fn named(name: &str) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("Enter a name for them.".into());
    }
    if !prove::plain(name).contains(|c: char| c.is_ascii_alphanumeric()) {
        return Err("Your device can only show the letters A to Z and digits. Write the name with those. You can change it in the \
                    list afterwards."
            .into());
    }
    Ok(())
}

fn state(i: &Inner) -> String {
    object(|j| {
        j.flag("ready", i.shared.is_some());
        j.list("people", |j| PEOPLE.iter().for_each(|p| j.text(p)));
        if let Some(a) = &i.asking {
            let k = a.answers.len();
            j.key("device").object(|j| {
                j.flag("signer", i.settings.person == SIGNER);
                let why = match a.why {
                    Why::Setup | Why::Begin => "setup",
                    Why::Search(_) | Why::Find => "find",
                    Why::Restore => "restore",
                    Why::Move(_) => "move",
                    Why::Proof(..) => "proof",
                    Why::Open => "open",
                };
                j.put("why", why);
                j.num("step", k + 1);
                j.num("of", a.requests.len());
                j.list("lines", |j| a.requests[k].screen().iter().for_each(|l| j.text(l)));
            });
        }
        // With a signing device: what `begin` and `back` say at once.
        if let Some(n) = i.signer.before {
            j.num("before", n);
        }
        if i.signer.nameless {
            j.flag("nameless", true);
        }
        if let Some((n, left_out)) = &i.signer.restored {
            j.num("restored", n);
            j.list("restored_left_out", |j| left_out.iter().for_each(|n| j.text(n)));
        }
        if let Some(f) = &i.found {
            j.num("found", f.contacts());
            j.list("left_out", |j| f.left_out.iter().for_each(|n| j.text(n)));
        }
        let Some(s) = &i.shared else { return };
        let l = lock(&s.line).clone();
        j.flag("online", l.good);
        j.put("trouble", &l.trouble);
        j.num("turns", l.turns);
        j.put("host", &shown_host(&i.settings.host));
        j.flag("guarded", Way::read(&i.settings.host).is_some());
        j.num("person", i.settings.person);
        // A key of their own, in words or on a device.
        j.flag("own", matches!(i.settings.person, OWN | SIGNER));
        j.flag("signer", i.settings.person == SIGNER);
        let p = lock(&s.phone);
        j.num("version", p.version);
        j.put("name", p.name());
        if !p.face_of(0).is_empty() {
            j.put("face", &hexed(&suite_core::crypto::sha256(p.face_of(0))[..8]));
        }
        j.num("pace", p.pace());
        j.num("generation", p.generation());
        j.flag("caught", p.caught_up());
        j.num("moves", p.contacts.iter().filter(|c| c.needs_signing()).count());
        j.num("sealed", p.sealed());
        j.num("seal_days", p.seal_days());
        j.flag("quiet", p.is_quiet());
        j.num("shown", p.shown.len());
        j.num("shown_for", old::SHOWN / 60);
        groups::invitations(j, &p);
        j.list("contacts", |j| {
            for c in &p.contacts {
                j.object(|j| {
                    j.num("n", c.n);
                    if c.crowd.is_some() {
                        groups::row(j, &p, c);
                    }
                    j.put("name", if c.name.is_empty() { &c.their_name } else { &c.name });
                    j.put("their_name", &c.their_name);
                    j.put("context", &c.context);
                    j.put("standing", standing(c));
                    if c.is_alone() {
                        j.flag("begun", c.begun());
                    }
                    // An invitation is counted in its own row and not in the chat.
                    j.num("unread", c.unread.saturating_sub(groups::counted_apart(c)));
                    j.flag("coming", p.is_coming(c.n));
                    // How many of them are calls that nobody took, also those that came too late to ring.
                    if c.unread > 0 {
                        let mut theirs: Vec<_> = c.log.values().filter(|e| !e.mine && !e.hidden()).collect();
                        theirs.sort_by_key(|e| std::cmp::Reverse(e.place()));
                        let calls = theirs.iter().take(c.unread as usize).filter(|e| match e.body {
                            Body::Said(What::Call { ended, .. }) => is_missed(e, ended),
                            _ => false,
                        });
                        j.num("unread_calls", calls.count());
                    }
                    let a = p.aside(c.n);
                    j.num("pin", a.pin);
                    j.flag("muted", a.muted);
                    j.num("gone", a.gone);
                    j.put("draft", &a.draft);
                    groups::draft(j, &p, c.n, &a.draft);
                    j.put("draft_reply", &a.reply.map(|r| hexed(&r)).unwrap_or_default());
                    j.num("drawn", if a.drawn == LETTER { 0 } else { a.drawn });
                    j.list("tray", |j| {
                        for t in &a.tray {
                            j.object(|j| {
                                j.put("id", &hexed(&t.id));
                                j.put("name", &t.file.name);
                                j.num("size", t.file.size);
                                if let Some((x, y, _)) = t.file.picture {
                                    j.num("x", x);
                                    j.num("y", y);
                                }
                                j.flag("video", video(&t.file));
                            });
                        }
                    });
                    let face = p.face_of(c.n);
                    if !face.is_empty() {
                        j.put("face", &hexed(&suite_core::crypto::sha256(face)[..8]));
                    }
                    j.flag("met", c.met);
                    j.flag("compared", c.compared);
                    j.flag("strange", c.strange);
                    j.flag("many", c.many);
                    j.flag("newer", c.newer);
                    j.flag("second", c.second);
                    j.put("words", &c.words.map(|w| w.join(" ")).unwrap_or_default());
                    if let Some(l) = p.letters(c.n) {
                        let host = Way::read(&i.settings.host).map(|_| format!(" {}", i.settings.host));
                        j.put("letters", &(l + &host.unwrap_or_default()));
                    }
                    if let Some(at) = p.missing(c) {
                        j.num("kept_at", at);
                    }
                    if let Some(l) = c.confirm_code() {
                        j.put("confirm", &l);
                    }
                    let said = c.log.values().filter(|e| matches!(e.body, Body::Said(_)) && !e.hidden());
                    if let Some(e) = said.max_by_key(|e| e.place()).or(c.log.values().last()) {
                        j.num("at", e.play.as_ref().map_or(e.at, |p| p.at.max(e.at)));
                        j.flag("mine", e.mine && e.play.is_none());
                        // One that rang has said so itself. The other came too late to ring.
                        if let (Body::Said(What::Call { ended: how @ (Ended::Missed | Ended::Open), .. }), false) =
                            (&e.body, e.mine || goes_on(&e.id))
                        {
                            j.put("missed", if *how == Ended::Missed { "rang" } else { "late" });
                        }
                        let last = match groups::short(&p, c.n, e) {
                            _ if e.play.is_some() => games::short(&p, c.n, e),
                            Some(said) => said,
                            None => p.spoken(c.n, &short(e)),
                        };
                        j.put("last", &last);
                        if c.crowd.is_some() {
                            groups::writer(j, &p, c, e);
                        }
                        j.put("last_id", &hexed(&e.id));
                        j.put("last_kind", kind(e));
                        if e.mine && e.play.is_none() {
                            j.put("last_state", reached(c.state(e)));
                        }
                    }
                });
            }
        });
    })
}

/// What a message is, for the small sign in front of it.
fn kind(e: &Entry) -> &'static str {
    match &e.body {
        Body::Note(_) => "note",
        Body::Said(What::Text { .. }) => "text",
        Body::Said(What::File { file, .. }) if file.voice.is_some() => "voice",
        Body::Said(What::File { file, .. }) if video(file) => "video",
        Body::Said(What::File { file, .. }) if file.picture.is_some() => "picture",
        Body::Said(What::File { .. }) => "file",
        Body::Said(What::Ask { .. }) => "ask",
        Body::Said(What::Game(_)) => "game",
        Body::Said(What::Taken) => "taken",
        Body::Said(What::Call { .. }) => "call",
        Body::Said(What::Changed { .. }) => "change",
        Body::Said(What::Poll { .. }) => "poll",
        Body::Said(What::Invite { .. }) => "invite",
        Body::Said(What::Offer { .. }) => "offer",
        Body::Said(_) => "unknown",
    }
}

fn reached(s: State) -> &'static str {
    match s {
        State::OnItsWay => "way",
        State::AtHost => "host",
        State::Arrived => "there",
        State::Theirs => "",
    }
}

/// A video is a file with the size and the small picture of its first moment. Versions before this one show that picture.
fn video(f: &File) -> bool {
    let name = f.name.to_ascii_lowercase();
    f.picture.is_some() && [".mp4", ".webm", ".3gp", ".mkv", ".mov"].iter().any(|e| name.ends_with(e))
}

/// How much each conversation takes on this phone, and its files, the largest first.
fn storage(p: &Phone) -> String {
    object(|j| {
        j.list("contacts", |j| {
            for c in &p.contacts {
                let mut files: Vec<(&Entry, &File)> = vec![];
                for e in c.log.values() {
                    files.extend(e.file().filter(|f| p.whole(f)).map(|f| (e, f)));
                }
                files.sort_by_key(|(_, f)| std::cmp::Reverse(f.size));
                let words: usize = c.log.values().filter_map(Entry::text).map(str::len).sum();
                j.object(|j| {
                    j.num("n", c.n);
                    j.num(
                        "messages",
                        c.log.values().filter(|e| matches!(e.body, Body::Said(_)) && !e.hidden()).count(),
                    );
                    j.num("bytes", files.iter().map(|(_, f)| f.size).sum::<u64>() + words as u64);
                    j.num("files", files.len());
                    j.list("largest", |j| {
                        for (e, f) in files.iter().take(200) {
                            j.object(|j| {
                                j.put("id", &hexed(&e.id));
                                j.put("kind", kind(e));
                                j.put("name", &f.name);
                                j.num("size", f.size);
                                j.num("at", e.at);
                                j.flag("mine", e.mine);
                            });
                        }
                    });
                });
            }
        });
    })
}

/// A message that was looked for. A file can be found by its name and by what was written to it.
fn line(e: &Entry) -> String {
    match (e.file().filter(|f| f.picture.is_none() && f.voice.is_none()), e.text()) {
        (Some(f), Some(t)) => format!("{}: {t}", f.name),
        (_, Some(t)) => t.into(),
        _ => short(e),
    }
}

pub(crate) fn short(e: &Entry) -> String {
    match &e.body {
        Body::Note(n) => note(*n).into(),
        // Something hidden stays hidden in the list too.
        Body::Said(What::Text { effect: 4, .. } | What::File { effect: 4, .. }) => "Hidden message".into(),
        Body::Said(_) if e.text().is_some() => e.text().unwrap_or_default().chars().take(120).collect(),
        Body::Said(What::Poll { question, .. }) => question.clone(),
        Body::Said(What::Taken) => if e.mine { "You unsent a message" } else { "They unsent a message" }.into(),
        Body::Said(What::File { file, .. }) if file.voice.is_some() => "Voice message".into(),
        Body::Said(What::File { file, .. }) if video(file) => "Video".into(),
        Body::Said(What::File { file, .. }) if file.picture.is_some() => "Photo".into(),
        Body::Said(What::File { file, .. }) => file.name.clone(),
        Body::Said(What::Ask { .. }) => "Check who it is".into(),
        Body::Said(What::Call { video, ended, .. }) => called(e, *video, *ended).into(),
        Body::Said(What::Game(s)) => suite_messages::games::name(s.kind).unwrap_or("A game").into(),
        Body::Said(_) => "Update the app to see this".into(),
    }
}

fn is_missed(e: &Entry, ended: Ended) -> bool {
    ended == Ended::Missed || ended == Ended::Open && !goes_on(&e.id)
}

/// The line for a call. One that nobody wrote an end for was cut off, or came while this phone was off.
fn called(e: &Entry, video: bool, ended: Ended) -> &'static str {
    let ended = if ended == Ended::Open && goes_on(&e.id) { Ended::Talked } else { ended };
    match (ended, e.mine, video) {
        (Ended::Talked, _, true) => "Video call",
        (Ended::Talked, _, false) => "Voice call",
        (Ended::Open, true, true) => "Video call",
        (Ended::Open, true, false) => "Voice call",
        (Ended::Missed | Ended::Open, false, true) => "Missed video call",
        (Ended::Missed | Ended::Open, false, false) => "Missed call",
        (Ended::Missed, true, _) => "No answer",
        (Ended::Declined, true, _) => "They declined your call",
        (Ended::Declined, false, _) => "You declined their call",
        (Ended::Busy, ..) => "They were in another call",
        (Ended::Failed, ..) => "The call didn’t get through",
    }
}

fn note(n: Note) -> &'static str {
    match n {
        Note::Gap => "An earlier message is missing.",
        Note::Missed => "A message is missing and can’t be recovered.",
        Note::Erased => "A message was deleted.",
        Note::NewPhone => "They have a new phone, confirmed with their key.",
        Note::Restored => "You’re on a new phone. Earlier messages are on the old one.",
        Note::Again => "The chat was restarted.",
    }
}

fn talk(p: &Phone, c: &Contact) -> String {
    let follows = groups::follows(c);
    let entry = |j: &mut Json, e: &Entry, opened| {
        one_entry(j, p, c, e, opened, c.crowd.is_some() && !follows.contains(&e.id));
    };
    object(|j| {
        j.num("n", c.n);
        j.list("entries", |j| {
            let old = p.shown.iter().filter(|(n, _)| *n == c.n);
            old.for_each(|(_, e)| entry(j, e, true));
            c.in_order().into_iter().for_each(|e| entry(j, e, false));
        });
    })
}

/// What a window of the conversation needs. How far a message got follows from its number, so nothing is sent again for that.
fn rows(p: &Phone, c: &Contact, r: &Rows) -> String {
    let follows = groups::follows(c);
    let entry = |j: &mut Json, e: &Entry, opened| {
        one_entry(j, p, c, e, opened, c.crowd.is_some() && !follows.contains(&e.id));
    };
    object(|j| {
        let (there, host) = c.reached();
        j.num("version", p.version);
        j.flag("all", r.all);
        j.flag("more", r.more);
        j.num("there", there);
        j.num("host", host);
        j.list("lifted", |j| r.lifted.iter().for_each(|id| j.text(&hexed(id))));
        j.list("entries", |j| {
            if r.all && !r.more {
                p.shown.iter().filter(|(n, e)| *n == c.n && !e.hidden()).for_each(|(_, e)| entry(j, e, true));
            }
            r.entries.iter().for_each(|e| entry(j, e, false));
        });
    })
}

/// All that it said before, the first one first.
fn before(j: &mut Json, p: &Phone, n: u32, e: &Entry, first: &str) {
    if e.edits.is_empty() {
        return;
    }
    j.list("before", |j| {
        let was = std::iter::once((e.at, first)).chain(e.edits.iter().map(|(at, t)| (*at, &t[..])));
        was.take(e.edits.len()).for_each(|(at, t)| {
            j.object(|j| {
                j.num("at", at);
                j.put("text", &p.spoken(n, t));
            });
        });
    });
}

/// Until when it can be changed, and until when it can be unsent. A note to oneself can always be changed, and it was never sent.
fn until(c: &Contact, e: &Entry) -> [u64; 2] {
    match () {
        _ if c.is_alone() => [u64::MAX >> 12, 0],
        _ if e.mine => e.open_until(),
        _ => [0; 2],
    }
}

fn entry(j: &mut Json, p: &Phone, c: &Contact, e: &Entry, opened: bool) {
    let begins = c.crowd.is_some() && !groups::follows(c).contains(&e.id);
    one_entry(j, p, c, e, opened, begins);
}

fn one_entry(j: &mut Json, p: &Phone, c: &Contact, e: &Entry, opened: bool, begins: bool) {
    j.object(|j| {
        j.put("id", &hexed(&e.id));
        j.flag("mine", e.mine);
        // A game stands where its last move is.
        j.num("at", e.play.as_ref().map_or(e.at, |p| p.at.max(e.at)));
        j.num("clock", e.place().0);
        j.num("no", if e.draft { u64::MAX >> 12 } else { e.no });
        j.flag("played", e.played);
        if let Some(at) = c.late(e) {
            j.num("late", at);
        }
        j.flag("opened", opened);
        let state = if opened { State::Arrived } else { c.state(e) };
        j.put("state", reached(state));
        j.list("marks", |j| e.marks.iter().for_each(|m| j.text(m)));
        if let Some(g) = e.gone_at {
            j.num("gone_at", g);
        }
        let reply = |j: &mut Json, r: &Option<Id>| {
            if let Some(r) = r {
                j.put("reply", &hexed(r));
                let said = c.entry(r).map(|e| p.spoken(c.n, &short(e)));
                j.put("reply_text", &said.unwrap_or_default());
                j.flag("reply_mine", c.entry(r).is_some_and(|e| e.mine));
            }
        };
        if c.crowd.is_some() {
            groups::among(j, p, c, e, begins);
        }
        if groups::entry(j, p, c, e) {
            return;
        }
        match &e.body {
            Body::Note(n) => {
                j.put("kind", "note");
                j.put("text", note(*n));
            }
            Body::Said(What::Text { text, reply: r, effect, gone }) => {
                j.put("kind", "text");
                groups::text(j, p, c.n, "text", e.text().unwrap_or(text));
                before(j, p, c.n, e, text);
                let until = until(c, e);
                j.num("until", until[0]);
                j.num("back_until", until[1]);
                j.num("effect", effect);
                j.num("gone", gone);
                reply(j, r);
            }
            Body::Said(What::File { file, reply: r, gone, text, effect }) => {
                j.put("kind", if file.voice.is_some() { "voice" } else { "file" });
                let until = until(c, e);
                j.num("until", until[0]);
                j.num("back_until", until[1]);
                if let Some((long, wave)) = &file.voice {
                    j.num("long", long);
                    j.put("wave", &hexed(wave));
                }
                // Its name, and apart from that what was written to it.
                groups::text(j, p, c.n, "words", e.text().unwrap_or_default());
                before(j, p, c.n, e, text);
                j.num("effect", effect);
                j.put("text", &file.name);
                j.num("size", file.size);
                j.num("gone", gone);
                j.flag("whole", p.whole(file) || opened);
                j.flag("coming", p.coming(file));
                // Everybody fetches it once the host has said that it is there.
                j.flag("soon", file.parts.len() <= suite_messages::phone::COMMON);
                if let Some((x, y, _)) = &file.picture {
                    j.num("x", x);
                    j.num("y", y);
                    j.flag("video", video(file));
                }
                reply(j, r);
            }
            Body::Said(What::Ask { about, code }) => {
                j.put("kind", "ask");
                j.put("text", about);
                j.put("code", &prove::code(code));
                j.put(
                    "proof",
                    match e.proof {
                        Proof::Open => "open",
                        Proof::No => "no",
                        Proof::Wrong => "wrong",
                        Proof::Proven => "proven",
                    },
                );
                j.num("proof_at", e.proof_at);
            }
            Body::Said(What::Game(_)) => games::entry(j, p, c, e),
            Body::Said(What::Call { video, ended, seconds, .. }) => {
                // It looks like the other lines that nobody wrote.
                let long = if *seconds > 0 { format!(", {}:{:02}", seconds / 60, seconds % 60) } else { String::new() };
                j.put("kind", "note");
                j.put("text", &format!("{}{long}", called(e, *video, *ended)));
                j.flag("call", true);
                j.flag("video", *video);
                j.flag("missed", !e.mine && is_missed(e, *ended));
                j.num("seconds", seconds);
            }
            Body::Said(What::Taken) => {
                j.put("kind", "taken");
                j.put("text", if e.mine { "You unsent a message" } else { "They unsent a message" });
            }
            Body::Said(_) => {
                j.put("kind", "unknown");
                j.put("text", "Update the app to see this message.");
            }
        }
    });
}
