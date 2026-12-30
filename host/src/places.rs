//! A host with a place for each key.
//!
//! A place is all that one key has here, in a folder of its own. So it is counted, copied and removed by folder, and nothing that goes
//! wrong in one reaches another. A program shows a secret that it makes from its key, and the host knows the SHA-256 of it, the id. The
//! code of the host isn't enough, since everybody who was invited has that.
//!
//! ```text
//!     words/<hash>                  a word that opens one new place, and what that may hold
//!     places/<32 letters>/          the folder of a `DiskHost`
//!     places/<32 letters>/place     who may come in
//! ```
//!
//! `place` is always replaced as a whole. It is the only list of ids, so there is no other one that could say something else.
//!
//! After a key was changed the place goes to the next one. Its id is left here ahead of time by the key before, or somebody who stole that
//! could take the place with a key of their own. From the first thing that the next key stores, the one before can only read and add to
//! its lanes, for 30 days, so that the other computers hear of the change.

use crate::disk::DiskHost;
use crate::guard::random;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use suite_core::crypto::{sha256, Key, Proof};
use suite_core::disk::{sync_folder, write_whole};
use suite_core::drive::hex;
use suite_core::host::{Blocks, By, Have, Host, LaneIs, Name, Put, Room, Sheet, LEAVING};
use suite_core::letters::{from_letters, letters};
use suite_core::tunnel::Way;
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

const FORMAT: &[u8] = b"allodial-place 1\n";
/// How long the key before the one in use still gets in.
const BEFORE: u64 = LEAVING;

const UNKNOWN: &str = "doesn't know this key";

pub type Word = [u8; 16];

/// What somebody gets to use a host with: the way there, and a word that opens a place.
#[derive(Clone, PartialEq, Eq)]
pub struct Invitation {
    pub way: Way,
    pub word: Word,
}

const NAME: &str = "allodrive";
const VERSION: u8 = 0;

impl Invitation {
    /// To send, to paste or to scan. Whoever has it can open a place with it if nobody has done so yet.
    pub fn letters(&self) -> String {
        let w = &self.way;
        letters(NAME, &[&[VERSION], &self.word[..], &w.bytes()].concat())
    }

    pub fn read(s: &str) -> Option<Invitation> {
        let b = from_letters(NAME, s)?;
        let mut r = Reader(&b);
        if r.byte()? != VERSION {
            return None;
        }
        Some(Invitation { word: r.array()?, way: Way::from_bytes(r.0)? })
    }
}

pub struct Places(Arc<All>);

struct All {
    root: PathBuf,
    /// See `Host::which`.
    which: Name,
    open: Mutex<Known>,
    _alone: fs::File,
}

#[derive(Default)]
struct Known {
    places: BTreeMap<PathBuf, Arc<Place>>,
    ids: HashMap<Name, Arc<Place>>,
}

struct Place {
    folder: PathBuf,
    about: Mutex<About>,
    /// It is opened when somebody first asks for something in it, since it is counted then.
    disk: Mutex<Option<Arc<DiskHost>>>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct About {
    /// The hash of the word that opened it.
    word: Name,
    id: Name,
    next: Option<Name>,
    /// Those from before, and until when they get in.
    old: Vec<(Name, u64)>,
    limit: Option<u64>,
}

impl About {
    fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(FORMAT);
        w.raw(&self.word);
        w.raw(&self.id);
        w.bytes(self.next.as_ref().map_or(&[][..], |n| n));
        w.num(self.old.len() as u64);
        for (id, until) in &self.old {
            w.raw(id);
            w.num(*until);
        }
        w.byte(self.limit.is_some().into());
        w.num(self.limit.unwrap_or(0));
        let sum = sha256(&w.0);
        w.raw(&sum);
        w.0
    }

    fn read(b: &[u8]) -> Option<About> {
        let (b, sum) = b.split_at_checked(b.len().checked_sub(32)?)?;
        let mut r = Reader(b.strip_prefix(FORMAT).filter(|_| sha256(b) == sum)?);
        let (word, id) = (r.array()?, r.array()?);
        let next = match r.bytes()? {
            [] => None,
            n => Some(n.try_into().ok()?),
        };
        let old = (0..r.num()?).map(|_| Some((r.array()?, r.num()?))).collect::<Option<_>>()?;
        let (has, limit) = (r.byte()? == 1, r.num()?);
        Some(About { word, id, next, old, limit: has.then_some(limit) })
    }
}

/// What a key may do.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum May {
    All,
    /// It comes next, and with the first thing that it stores it has the place.
    Next,
    /// It was replaced.
    Old,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Leaves a word that opens one new place, also while the host is running. It takes that word no second time.
///
/// It is random and only this host has heard of it, so it is worth nothing at another one. A program shows it in a request that says which host
/// it is for (`within`), and only to the one that has the key in the code.
pub fn new_word(root: &Path, limit: Option<u64>) -> Result<Word> {
    let mut word = [0; 16];
    random(&mut word);
    let folder = root.join("words");
    fs::create_dir_all(&folder)?;
    write_whole(&folder.join(hex(&sha256(&word))), limit.unwrap_or(0).to_string().as_bytes())?;
    Ok(word)
}

/// Crosses out every word that nobody has used, also while the host is running, and says how many there were. Places stay as they are.
pub fn void_words(root: &Path) -> Result<usize> {
    let (folder, mut n) = (root.join("words"), 0);
    for word in fs::read_dir(&folder)? {
        match fs::remove_file(word?.path()) {
            Err(e) if e.kind() == ErrorKind::NotFound => {} // somebody has used it just now
            r => {
                r?;
                n += 1;
            }
        }
    }
    sync_folder(&folder)?;
    Ok(n)
}

fn now() -> Result<u64> {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    Ok(t.map_err(|_| Fail::Host("the clock is wrong".into()))?.as_secs())
}

impl Places {
    /// `which` is what programs know this host by.
    pub fn open(root: &Path, which: Name) -> Result<Places> {
        for d in ["words", "places"] {
            fs::create_dir_all(root.join(d))?;
        }
        let alone = fs::File::create(root.join("lock"))?;
        alone.try_lock().map_err(|_| Fail::Disk("another host is using this folder".into()))?;
        let mut known = Known::default();
        for d in fs::read_dir(root.join("places"))? {
            let folder = d?.path();
            if folder.extension().is_some() {
                fs::remove_dir_all(folder)?; // cut off while it was made, so nobody has anything in it
                continue;
            }
            let file = folder.join("place");
            // Without it nobody would get to their files, and somebody has to look at that.
            let about = About::read(&fs::read(&file).map_err(|e| Fail::Disk(format!("{}: {e}", file.display())))?);
            let about = about.ok_or_else(|| Fail::Disk(format!("{} is damaged", file.display())))?;
            // The program may have been stopped between opening it and crossing out the word.
            match fs::remove_file(root.join("words").join(hex(&about.word))) {
                Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
                _ => {}
            }
            known.add(Arc::new(Place { folder, about: Mutex::new(about), disk: Mutex::new(None) }));
        }
        sync_folder(&root.join("words"))?;
        Ok(Places(Arc::new(All { root: root.to_path_buf(), which, open: Mutex::new(known), _alone: alone })))
    }

    /// How many there are.
    pub fn many(&self) -> usize {
        lock(&self.0.open).places.len()
    }
}

impl Known {
    fn add(&mut self, p: Arc<Place>) {
        {
            let a = lock(&p.about);
            for id in a.old.iter().map(|o| o.0).chain(a.next).chain([a.id]) {
                self.ids.insert(id, p.clone());
            }
        }
        self.places.insert(p.folder.clone(), p);
    }
}

impl Place {
    fn disk(&self) -> Result<Arc<DiskHost>> {
        let mut d = lock(&self.disk);
        if d.is_none() {
            *d = Some(Arc::new(DiskHost::open_counted(&self.folder, lock(&self.about).limit)?));
        }
        Ok(d.clone().expect("just opened"))
    }

    fn may(&self, id: &Name) -> Result<May> {
        let a = lock(&self.about);
        if a.id == *id {
            return Ok(May::All);
        }
        if a.next == Some(*id) {
            return Ok(May::Next);
        }
        let until = a.old.iter().find(|o| o.0 == *id).map_or(0, |o| o.1);
        if now()? < until {
            Ok(May::Old)
        } else {
            Err(Fail::Stranger(UNKNOWN.into()))
        }
    }

    fn change(&self, f: impl FnOnce(&mut About) -> Result<()>) -> Result<()> {
        let mut a = lock(&self.about);
        let mut new = a.clone();
        f(&mut new)?;
        if new != *a {
            write_whole(&self.folder.join("place"), &new.write())?;
            *a = new;
        }
        Ok(())
    }
}

/// A program with a key, whether there is a place for it or not.
struct Guest {
    all: Arc<All>,
    id: Name,
}

impl Guest {
    fn place(&self) -> Result<Arc<Place>> {
        lock(&self.all.open).ids.get(&self.id).cloned().ok_or_else(|| Fail::Stranger(UNKNOWN.into()))
    }

    fn reads(&self) -> Result<Arc<DiskHost>> {
        let p = self.place()?;
        p.may(&self.id)?;
        p.disk()
    }

    /// For what only the key in use may do. The next one is that from here on.
    fn writes(&self) -> Result<Arc<DiskHost>> {
        let p = self.place()?;
        match p.may(&self.id)? {
            May::All => {}
            May::Next => {
                let until = now()? + BEFORE;
                p.change(|a| {
                    // Another computer with the same key may have been faster.
                    if a.next == Some(self.id) {
                        a.old.push((std::mem::replace(&mut a.id, self.id), until));
                        a.next = None;
                    }
                    Ok(())
                })?;
            }
            May::Old => return Err(Fail::Closed("has these files under a later key by now".into())),
        }
        p.disk()
    }

    fn open_new(&self, word: &Word) -> Result<()> {
        let mut known = lock(&self.all.open);
        if known.ids.contains_key(&self.id) {
            return Ok(()); // the answer got lost, or it is another computer with the same code
        }
        let hash = sha256(word);
        let file = self.all.root.join("words").join(hex(&hash));
        let limit =
            match fs::read_to_string(&file) {
                Ok(l) => l.trim().parse().ok().filter(|l| *l > 0),
                Err(e) if e.kind() == ErrorKind::NotFound => return Err(Fail::Stranger(
                    "doesn't know this key, and the word in the code was used already. Its owner can make another code"
                        .into(),
                )),
                Err(e) => return Err(e.into()),
            };
        let mut name = [0; 16];
        random(&mut name);
        let folder = self.all.root.join("places").join(hex(&name));
        let half = folder.with_extension("new");
        fs::create_dir(&half)?;
        let about = About { word: hash, id: self.id, next: None, old: vec![], limit };
        write_whole(&half.join("place"), &about.write())?;
        fs::rename(&half, &folder)?;
        sync_folder(&self.all.root.join("places"))?;
        // From here on the place is there. If it stops now, the word is crossed out at the next start.
        known.add(Arc::new(Place { folder, about: Mutex::new(about), disk: Mutex::new(None) }));
        match fs::remove_file(&file) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
            _ => {} // or somebody has crossed it out in this moment
        }
        sync_folder(&self.all.root.join("words"))
    }
}

impl Host for Guest {
    fn which(&self) -> Name {
        self.all.which
    }

    fn how(&self) -> Result<Room> {
        let p = self.place()?;
        let may = p.may(&self.id)?;
        let next = (may == May::All).then(|| lock(&p.about).next.is_some());
        Ok(Room { next, ..p.disk()?.how()? })
    }

    fn let_in(&self, word: &Word) -> Result<Room> {
        self.open_new(word)?;
        self.how()
    }

    fn next_key(&self, id: &Name) -> Result<()> {
        let p = self.place()?;
        let mut known = lock(&self.all.open);
        if p.may(&self.id)? != May::All {
            return Err(Fail::Closed("has these files under a later key by now".into()));
        }
        if known.ids.get(id).is_some_and(|q| !Arc::ptr_eq(q, &p)) {
            return Err(Fail::Closed("has other files under that key already".into()));
        }
        p.change(|a| match a.next {
            Some(n) if n != *id => Err(Fail::Closed("expects another key after this one".into())),
            _ if a.id == *id || a.old.iter().any(|o| o.0 == *id) => {
                Err(Fail::Closed("knows that key from before".into()))
            }
            _ => {
                a.next = Some(*id);
                Ok(())
            }
        })?;
        known.ids.insert(*id, p.clone());
        Ok(())
    }

    fn now(&self) -> Result<u64> {
        match self.reads() {
            Ok(d) => d.now(),
            Err(Fail::Stranger(_)) => now(),
            Err(e) => Err(e),
        }
    }

    fn put_block(&self, lane: Name, by: By, number: u32, block: &[u8]) -> Result<Put> {
        let p = self.place()?;
        let disk = if p.may(&self.id)? == May::Old { p.disk()? } else { self.writes()? };
        disk.put_block(lane, by, number, block)
    }

    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.reads()?.get_blocks(lanes)
    }

    // The common lanes are for messages, and those have a host of their own.
    fn put_common(&self, _: Sheet, _: u32, _: &[u8]) -> Result<Put> {
        Err(Fail::Host(crate::UNKNOWN.into()))
    }

    fn get_common(&self, _: &[(Sheet, u32)]) -> Result<Blocks> {
        Err(Fail::Host(crate::UNKNOWN.into()))
    }

    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.writes()?.put_piece(name, body)
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.writes()?.put_soon(name, body)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.reads()?.get_piece(name)
    }

    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.reads()?.have(names)
    }

    fn shows(&self, salt: &[u8; 32], names: &[Name]) -> Result<Vec<Option<[u8; 32]>>> {
        self.reads()?.shows(salt, names)
    }

    fn leave(&self, pieces: &[Proof], go: bool) -> Result<()> {
        self.writes()?.leave(pieces, go)
    }

    fn leave_lanes(&self, lanes: &[(Name, [u8; 32])], go: bool) -> Result<Vec<bool>> {
        self.writes()?.leave_lanes(lanes, go)
    }

    fn how_lanes(&self, names: &[Name]) -> Result<Vec<LaneIs>> {
        self.reads()?.how_lanes(names)
    }
}

fn nobody<T>() -> Result<T> {
    Err(Fail::Stranger("has a place for each key, and this didn't say which".into()))
}

/// Without a key there is nothing to see but the time.
impl Host for Places {
    fn which(&self) -> Name {
        self.0.which
    }

    fn place(&self, at: &Name, secret: &Key) -> Result<Option<Arc<dyn Host>>> {
        if *at != self.0.which {
            return Err(Fail::Elsewhere("isn't the one that was meant".into()));
        }
        Ok(Some(Arc::new(Guest { all: self.0.clone(), id: sha256(secret) })))
    }

    fn now(&self) -> Result<u64> {
        now()
    }
    fn put_block(&self, _: Name, _: By, _: u32, _: &[u8]) -> Result<Put> {
        nobody()
    }
    fn get_blocks(&self, _: &[(Name, u32)]) -> Result<Blocks> {
        nobody()
    }
    fn put_common(&self, _: Sheet, _: u32, _: &[u8]) -> Result<Put> {
        nobody()
    }
    fn get_common(&self, _: &[(Sheet, u32)]) -> Result<Blocks> {
        nobody()
    }
    fn put_piece(&self, _: Name, _: &[u8]) -> Result<Put> {
        nobody()
    }
    fn get_piece(&self, _: Name) -> Result<Option<Vec<u8>>> {
        nobody()
    }
    fn have(&self, _: &[Name]) -> Result<Vec<Have>> {
        nobody()
    }
    fn leave(&self, _: &[Proof], _: bool) -> Result<()> {
        nobody()
    }
}
