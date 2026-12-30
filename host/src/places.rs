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
//!     plans                         where plans are sold, if they are (till.rs)
//!     was/<id>                      how many plans a key had bought here whose place is gone
//!     copied                        when the second copy last had the whole list
//!     copy                          the secret of the second copy, if there is one (copy.rs)
//! ```
//!
//! `place` is always replaced as a whole. It is the only list of ids, so there is no other one that could say something else.
//!
//! After a key was changed the place goes to the next one. Its id is left here ahead of time by the key before, or somebody who stole that
//! could take the place with a key of their own. From the first thing that the next key stores, the one before can only read and add to
//! its lanes, for 30 days, so that the other computers hear of the change.
//!
//! If plans are sold here, the code of one opens a place too, or gives more time to the one that is there. When the time is over, everything works
//! as before for 14 days. For 90 more days no new pieces get in, and then the place is removed.

use crate::copy;
use crate::disk::{free, DiskHost};
use crate::guard::{keep_secret, random};
use crate::meet::{Kept, Rooms};
use crate::till::{Till, Worth};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;
use suite_core::crypto::{sha256, th, Key, Proof};
use suite_core::disk::{sync_folder, write_whole};
use suite_core::drive::hex;
use suite_core::host::{Blocks, By, Filed, Have, Host, LaneIs, Name, Plan, Put, Room, Sheet, Shop, LEAVING};
use suite_core::letters::{from_letters, letters};
use suite_core::plan::Code;
use suite_core::tunnel::Way;
use suite_core::wire::{Reader, Writer};
use suite_core::{Fail, Result};

const FORMAT: &[u8] = b"allodial-place 1\n";
/// How long the key before the one in use still gets in.
const BEFORE: u64 = LEAVING;

const DAY: u64 = 86_400;
/// How long everything goes on after the end of a plan, and how long it can still be read after that.
const EXTRA: u64 = 14 * DAY;
const READS: u64 = 90 * DAY;
/// How far ahead somebody can buy.
const AHEAD: u64 = 457 * DAY;
/// What a place with a plan can download in a calendar month, and how many bytes come in a second after that.
const TRAFFIC: u64 = 1_000_000_000_000;
const SLOW: u64 = 125_000;
/// How many meetings of one place open by themselves.
const KEPT_MEETINGS: usize = 20;
/// How many slow downloads of a place wait for each other. More are told to come later, or one place could take every connection.
const QUEUE: usize = 3;
/// On how many days in a row the time has to be over before a place is removed. A clock that jumped is noticed before that.
const SURE: u8 = 7;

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

/// What the second copy of a server is set up with: the way there, and a secret that only reads.
#[derive(Clone, PartialEq, Eq)]
pub struct CopyCode {
    pub way: Way,
    pub secret: Key,
}

const COPY: &str = "allocopy";

impl CopyCode {
    pub fn letters(&self) -> String {
        let w = &self.way;
        letters(COPY, &[&[VERSION], &self.secret[..], &w.bytes()].concat())
    }

    pub fn read(s: &str) -> Option<CopyCode> {
        let b = from_letters(COPY, s)?;
        let mut r = Reader(&b);
        if r.byte()? != VERSION {
            return None;
        }
        Some(CopyCode { secret: r.array()?, way: Way::from_bytes(r.0)? })
    }
}

/// Makes a new secret for the second copy, also while the host is running. The one before stops working at once.
pub fn new_copy_secret(root: &Path) -> Result<Key> {
    let mut secret = [0; 32];
    random(&mut secret);
    keep_secret(root, "copy", &secret)?;
    Ok(secret)
}

/// How a server is doing, for the person who runs it. It is read from the files, also while the server is running.
#[derive(Default, PartialEq, Eq, Debug)]
pub struct State {
    pub free: u64,
    pub disk: u64,
    /// Places without an end, with a plan, in the 14 days after one, and those that can only read.
    pub places: [usize; 4],
    /// Places whose list of keys can't be read. The server doesn't start with one.
    pub unread: usize,
    pub damaged: usize,
    /// When the second copy last had the whole list of files. None if there is no second copy, and 0 if it never came.
    pub copied: Option<u64>,
}

pub fn state(root: &Path) -> Result<State> {
    let (now, (free, disk)) = (now()?, free(root)?);
    let mut s = State { free, disk, ..State::default() };
    for d in fs::read_dir(root.join("places"))? {
        let folder = d?.path();
        if folder.extension().is_some() {
            continue;
        }
        let about = fs::read(folder.join("place")).ok().and_then(|b| About::read(&b));
        match about.map(|a| a.paid.map(|p| p.plan())) {
            None => s.unread += 1,
            Some(None) => s.places[0] += 1,
            Some(Some(p)) if now <= p.until => s.places[1] += 1,
            Some(Some(p)) if now <= p.writes => s.places[2] += 1,
            Some(Some(_)) => s.places[3] += 1,
        }
        s.damaged += fs::read_dir(folder.join("damaged")).map_or(0, |d| d.count());
    }
    if root.join("copy").is_file() {
        let at = fs::read_to_string(root.join("copied")).unwrap_or_default();
        s.copied = Some(at.trim().parse().unwrap_or(0));
    }
    Ok(s)
}

pub struct Places(Arc<All>);

struct All {
    root: PathBuf,
    /// See `Host::which`.
    which: Name,
    till: Option<Till>,
    /// The address where browsers find meetings, if there are any here.
    meetings: OnceLock<(String, Arc<Rooms>)>,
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
    traffic: Mutex<Option<Traffic>>,
    /// Slow downloads go through here one after the other.
    slow: Mutex<()>,
    waiting: AtomicUsize,
    /// Held while the list of its meetings is written.
    meetings: Mutex<()>,
}

/// What was downloaded since this month began. It is written now and then into the file `traffic`, and a few bytes too few don't matter.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Traffic {
    month: u64,
    bytes: u64,
    written: u64,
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
    /// None if nobody pays for it, and then it has no end.
    paid: Option<Paid>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Paid {
    until: u64,
    /// In the first days, before the payment is in a block: from when the whole time will count.
    from: Option<u64>,
    bought: u32,
    /// The hashes of the last codes, so that one that comes again changes nothing.
    codes: Vec<Name>,
    /// On how many days in a row the end of everything was seen.
    over: u8,
}

/// Days are counted from 1 March of the year 0, so that the day of a leap year comes last. This is how many there were before 1970.
const EPOCH: u64 = 719_468;

/// The months since then, and the day in the month from 0 (Howard Hinnant's `civil_from_days`).
fn month_and_day(t: u64) -> (u64, u64) {
    let z = t / DAY + EPOCH;
    let (era, doe) = (z / 146_097, z % 146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    ((era * 400 + yoe) * 12 + mp, doy - (153 * mp + 2) / 5)
}

fn month_of(t: u64) -> u64 {
    month_and_day(t).0
}

/// The first day of a month.
fn days_before(month: u64) -> u64 {
    let (y, m) = (month / 12, month % 12);
    y * 365 + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5
}

/// The same day so many months later, or the last one of a shorter month.
fn later(t: u64, months: u32) -> u64 {
    let (month, day) = month_and_day(t);
    let to = month + u64::from(months);
    let day = days_before(to) + day.min(days_before(to + 1) - days_before(to) - 1);
    (day - EPOCH) * DAY + t % DAY
}

/// One less waits when this goes.
struct Waiting<'a>(&'a AtomicUsize);

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Relaxed);
    }
}

impl Paid {
    /// From when a plan counts that is bought now. The days after the end belong to it if somebody was late.
    fn next(&self, now: u64) -> u64 {
        let end = self.from.unwrap_or(self.until);
        if now <= end + EXTRA {
            end
        } else {
            now
        }
    }

    fn add(&mut self, code: Name, worth: Worth, now: u64) {
        if self.codes.contains(&code) {
            return;
        }
        let from = self.next(now);
        match worth {
            Worth::Days(n) => {
                self.from = Some(from);
                self.until = self.until.max(now + u64::from(n) * DAY);
            }
            Worth::Months(n) => {
                self.from = None;
                self.until = later(from, n);
                self.bought += 1;
            }
        }
        self.over = 0;
        self.codes.push(code);
        let many = self.codes.len();
        self.codes.drain(..many.saturating_sub(8));
    }

    fn plan(&self) -> Plan {
        let writes = self.until + EXTRA;
        Plan { until: self.until, writes, gone: writes + READS, starting: self.from.is_some_and(|f| f < self.until) }
    }

    fn write(&self, w: &mut Writer) {
        w.num(self.until);
        w.byte(self.from.is_some().into());
        w.num(self.from.unwrap_or(0));
        w.num(self.bought.into());
        w.byte(self.over);
        w.num(self.codes.len() as u64);
        self.codes.iter().for_each(|c| w.raw(c));
    }

    fn read(r: &mut Reader) -> Option<Paid> {
        let (until, has, from) = (r.num()?, r.byte()? == 1, r.num()?);
        let (bought, over) = (r.num()?.try_into().ok()?, r.byte()?);
        let codes = (0..r.num()?).map(|_| r.array()).collect::<Option<_>>()?;
        Some(Paid { until, from: has.then_some(from), bought, codes, over })
    }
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
        if let Some(p) = &self.paid {
            p.write(&mut w);
        }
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
        let paid = if r.is_empty() { None } else { Some(Paid::read(&mut r)?) };
        Some(About { word, id, next, old, limit: has.then_some(limit), paid })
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
            known.add(Place::new(folder, about));
        }
        sync_folder(&root.join("words"))?;
        let till = Till::open(root)?;
        Ok(Places(Arc::new(All {
            root: root.to_path_buf(),
            which,
            till,
            meetings: OnceLock::new(),
            open: Mutex::new(known),
            _alone: alone,
        })))
    }

    /// From here on whoever has a place can hold meetings, which `rooms` serves at this address.
    pub fn holds_meetings(&self, address: String, rooms: Arc<Rooms>) {
        for p in lock(&self.0.open).places.values() {
            for (room, word) in p.kept_meetings() {
                rooms.keep(room, p.keeps(word));
            }
        }
        let _ = self.0.meetings.set((address, rooms));
    }

    /// How many there are.
    pub fn many(&self) -> usize {
        self.0.many()
    }

    /// Whether plans are sold here.
    pub fn sells(&self) -> bool {
        self.0.till.is_some()
    }

    /// Tells the shop how many places there are, and gets its list. For once a minute.
    pub fn hear(&self) -> Result<()> {
        self.0.till.as_ref().map_or(Ok(()), |t| t.list(self.0.sold()).map(|_| ()))
    }

    /// Removes the places whose time is over, with all that is in them, and says how many that were. For once a day and not more often.
    pub fn tidy(&self) -> Result<usize> {
        let (now, all) = (now()?, &self.0);
        let mut known = lock(&all.open);
        let mut gone = vec![];
        for p in known.places.values() {
            let over = |a: &About| a.paid.as_ref().is_some_and(|p| now > p.plan().gone);
            p.change(|a| {
                let yes = over(a);
                if let Some(p) = &mut a.paid {
                    p.over = if yes { p.over.saturating_add(1) } else { 0 };
                }
                Ok(())
            })?;
            if lock(&p.about).paid.as_ref().is_some_and(|p| p.over >= SURE) {
                gone.push(p.clone());
            }
        }
        for p in &gone {
            let (ids, bought) = {
                let a = lock(&p.about);
                let ids: Vec<Name> = a.old.iter().map(|o| o.0).chain(a.next).chain([a.id]).collect();
                (ids, a.paid.as_ref().map_or(0, |p| p.bought))
            };
            fs::create_dir_all(all.root.join("was"))?;
            for id in &ids {
                write_whole(&all.root.join("was").join(hex(id)), bought.to_string().as_bytes())?;
            }
            let away = p.folder.with_extension("gone");
            fs::rename(&p.folder, &away)?; // from here on it is gone, and the next start removes what is left
            known.places.remove(&p.folder);
            ids.iter().for_each(|id| _ = known.ids.remove(id));
            fs::remove_dir_all(away)?;
        }
        Ok(gone.len())
    }
}

impl All {
    fn many(&self) -> usize {
        lock(&self.open).places.len()
    }

    /// What the shop is told about how many places there are. When the disk is getting full it hears that all are taken, so it sells no more.
    fn sold(&self) -> usize {
        let most = self.till.as_ref().map_or(0, |t| t.places);
        match free(&self.root) {
            Ok((free, all)) if free < all / 5 => self.many().max(most),
            _ => self.many(),
        }
    }

    /// The file is read each time, so that a new secret counts at once.
    fn may_copy(&self, secret: &Key) -> Result<()> {
        let right = fs::read(self.root.join("copy")).ok().filter(|s| s.len() == 32);
        if right.is_some_and(|s| sha256(&s) == sha256(secret)) {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
        Err(Fail::Stranger("doesn't know this code for a copy".into()))
    }

    fn till(&self) -> Result<&Till> {
        self.till.as_ref().ok_or_else(|| Fail::Host("doesn't sell plans".into()))
    }

    /// How many plans a key had bought whose place is gone.
    fn was(&self, id: &Name) -> u32 {
        let n = fs::read_to_string(self.root.join("was").join(hex(id)));
        n.ok().and_then(|n| n.trim().parse().ok()).unwrap_or(0)
    }

    /// Makes a place, and `known` is held until it is there.
    fn make(&self, known: &mut Known, about: About) -> Result<()> {
        let mut name = [0; 16];
        random(&mut name);
        let folder = self.root.join("places").join(hex(&name));
        let half = folder.with_extension("new");
        fs::create_dir(&half)?;
        write_whole(&half.join("place"), &about.write())?;
        fs::rename(&half, &folder)?;
        sync_folder(&self.root.join("places"))?;
        known.add(Place::new(folder, about));
        Ok(())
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
    fn new(folder: PathBuf, about: About) -> Arc<Place> {
        let (about, disk, traffic, slow) = (Mutex::new(about), Mutex::new(None), Mutex::new(None), Mutex::new(()));
        Arc::new(Place { folder, about, disk, traffic, slow, waiting: AtomicUsize::new(0), meetings: Mutex::new(()) })
    }

    /// Counts what is downloaded, and gives when the next month begins if it is too much for this one. Only a place with a plan has a limit.
    fn downloads(&self, bytes: u64, now: u64) -> Option<u64> {
        lock(&self.about).paid.as_ref()?;
        let month = month_of(now);
        let mut t = lock(&self.traffic);
        let old = t.unwrap_or_else(|| {
            let file = fs::read_to_string(self.folder.join("traffic")).unwrap_or_default();
            let numbers = file.split_once(' ').and_then(|(m, b)| Some((m.parse().ok()?, b.trim().parse().ok()?)));
            let (month, bytes) = numbers.unwrap_or((month, 0));
            Traffic { month, bytes, written: bytes }
        });
        let mut new = if old.month == month { old } else { Traffic { month, bytes: 0, written: 0 } };
        new.bytes += bytes;
        let passes = new.bytes > TRAFFIC && new.written <= TRAFFIC;
        if passes || new.bytes >= new.written + (1 << 30) || new.month != old.month {
            new.written = new.bytes;
            let _ = write_whole(&self.folder.join("traffic"), format!("{month} {}", new.bytes).as_bytes());
        }
        *t = Some(new);
        (new.bytes > TRAFFIC).then(|| (days_before(month + 1) - EPOCH) * DAY)
    }

    /// The meetings that open by themselves: what each is known by, and the hash of the word of who leads it. The newest is last.
    fn kept_meetings(&self) -> Vec<([u8; 16], Key)> {
        let b = fs::read(self.folder.join("meetings")).unwrap_or_default();
        let one = |c: &[u8; 48]| Some((c[..16].try_into().ok()?, c[16..].try_into().ok()?));
        b.as_chunks::<48>().0.iter().filter_map(one).collect()
    }

    /// Writes one more down, and gives those that had to go for it.
    fn keep_meeting(&self, room: &[u8; 16], word: &Key) -> Result<Vec<[u8; 16]>> {
        let _one = lock(&self.meetings);
        let mut all = self.kept_meetings();
        if all.iter().any(|m| m.0 == *room) {
            return Ok(vec![]);
        }
        all.push((*room, *word));
        let old = all.drain(..all.len().saturating_sub(KEPT_MEETINGS)).map(|m| m.0).collect();
        let b: Vec<u8> = all.iter().flat_map(|(r, w)| [&r[..], w].concat()).collect();
        write_whole(&self.folder.join("meetings"), &b)?;
        Ok(old)
    }

    /// Whose a meeting is: the place's and not the key's, which can change while they talk.
    fn keeps(self: &Arc<Self>, word: Key) -> Kept {
        let (p, q) = (self.clone(), self.clone());
        let count = Arc::new(move |n| now().is_ok_and(|now| p.downloads(n, now).is_none()));
        let may = Arc::new(move || !q.is_over());
        Kept { whose: lock(&self.about).word, word, count, may }
    }

    /// Whether there was a plan, and it takes nothing new any more.
    fn is_over(&self) -> bool {
        lock(&self.about).paid.as_ref().is_some_and(|p| now().is_ok_and(|n| n > p.plan().writes))
    }

    /// Waits as long as so many bytes take when they come slowly.
    fn slowly(&self, bytes: u64) -> Result<()> {
        let _ends = Waiting(&self.waiting);
        if self.waiting.fetch_add(1, Relaxed) >= QUEUE {
            return Err(Fail::Away("is sending files slowly for the rest of this month".into()));
        }
        let _one = lock(&self.slow);
        std::thread::sleep(Duration::from_millis(bytes * 1000 / SLOW));
        Ok(())
    }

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
            May::Old => return Err(Fail::Closed("has these files under a newer key".into())),
        }
        p.disk()
    }

    /// For new pieces. Names and changes still get in when a plan is over, and whoever wants to remove something can do that too.
    fn adds(&self) -> Result<Arc<DiskHost>> {
        let disk = self.writes()?;
        match self.place()?.is_over() {
            true => Err(Fail::Closed("isn't accepting new files because the plan has ended".into())),
            false => Ok(disk),
        }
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
                    "doesn't recognize this key, and the code was already used. Ask the server's owner for a new code"
                        .into(),
                )),
                Err(e) => return Err(e.into()),
            };
        self.all.make(&mut known, About { word: hash, id: self.id, next: None, old: vec![], limit, paid: None })?;
        // From here on the place is there. If it stops now, the word is crossed out at the next start.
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
        let plan = lock(&p.about).paid.as_ref().map(Paid::plan);
        let slow = p.downloads(0, now()?);
        Ok(Room { next, plan, slow, ..p.disk()?.how()? })
    }

    fn let_in(&self, word: &Word) -> Result<Room> {
        self.open_new(word)?;
        self.how()
    }

    fn plans(&self) -> Result<Shop> {
        let till = self.all.till()?;
        let bought = match self.place() {
            Ok(p) => lock(&p.about).paid.as_ref().map_or(0, |p| p.bought),
            Err(_) => self.all.was(&self.id),
        };
        Ok(Shop { page: till.page.clone(), room: till.limit, bought, list: till.list(self.all.sold())? })
    }

    /// What a meeting passes on counts like what is downloaded. When the plan's month is used up, only the voices go on.
    fn meet(&self, room: &[u8; 16], word: &Key, free: bool) -> Result<String> {
        self.adds()?;
        let (address, rooms) = self
            .all
            .meetings
            .get()
            .ok_or_else(|| Fail::Host("doesn't have meetings turned on. Ask the server's owner".into()))?;
        let p = self.place()?;
        let k = p.keeps(*word);
        match rooms.open(k.whose, *room, *word, free, k.count.clone()) {
            true => {
                if free {
                    p.keep_meeting(room, word)?.iter().for_each(|old| rooms.let_go(old));
                    rooms.keep(*room, k);
                }
                Ok(address.clone())
            }
            false => Err(Fail::Host("already has two of your meetings running. End one first".into())),
        }
    }

    /// The shop crosses a code out before anything is written here. If this stops in between, the same code comes again, and the shop gives the same
    /// answer to whoever has this key.
    fn redeem(&self, code: &Code) -> Result<Room> {
        let (till, now, hash) = (self.all.till()?, now()?, sha256(code));
        let place = self.place().ok();
        let mut paid = match &place {
            None if self.all.many() >= till.places => {
                return Err(Fail::Host(
                    "has no free spots right now. Your code will still work when one opens up".into(),
                ));
            }
            None => Paid { until: now, bought: self.all.was(&self.id), ..Paid::default() },
            Some(p) => {
                if p.may(&self.id)? == May::Old {
                    return Err(Fail::Closed("has these files under a newer key".into()));
                }
                let paid = lock(&p.about).paid.clone();
                paid.ok_or_else(|| {
                    Fail::Host("already stores your files with no end date, so you don't need a plan".into())
                })?
            }
        };
        if paid.codes.contains(&hash) {
            return self.how();
        }
        if later(paid.next(now), code[0].into()) > now + AHEAD {
            return Err(Fail::Host(
                "can't take a plan that ends more than 15 months from now. Use the code later".into(),
            ));
        }
        let whose = th("allodial-suite/v0/whose-code", &[&self.id, code]);
        let worth = till.redeem(code, &hex(&whose[..16]))?;
        let mut known = lock(&self.all.open);
        match known.ids.get(&self.id).cloned() {
            Some(p) => p.change(|a| {
                if let Some(paid) = &mut a.paid {
                    paid.add(hash, worth, now);
                }
                Ok(())
            })?,
            None => {
                paid.add(hash, worth, now);
                let limit = Some(till.limit);
                let about = About { word: hash, id: self.id, next: None, old: vec![], limit, paid: Some(paid) };
                self.all.make(&mut known, about)?;
            }
        }
        drop(known);
        self.how()
    }

    fn next_key(&self, id: &Name) -> Result<()> {
        let p = self.place()?;
        let mut known = lock(&self.all.open);
        if p.may(&self.id)? != May::All {
            return Err(Fail::Closed("has these files under a newer key".into()));
        }
        if known.ids.get(id).is_some_and(|q| !Arc::ptr_eq(q, &p)) {
            return Err(Fail::Closed("already has other files under that key".into()));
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
        self.adds()?.put_piece(name, body)
    }

    fn put_soon(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.adds()?.put_soon(name, body)
    }

    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        let piece = self.reads()?.get_piece(name)?;
        let (n, p) = (piece.as_ref().map_or(0, Vec::len) as u64, self.place()?);
        if n > 0 && p.downloads(n, now()?).is_some() {
            p.slowly(n)?;
        }
        Ok(piece)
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
            return Err(Fail::Elsewhere("isn't the right server".into()));
        }
        Ok(Some(Arc::new(Guest { all: self.0.clone(), id: sha256(secret) })))
    }

    fn now(&self) -> Result<u64> {
        now()
    }
    fn tree(&self, secret: &Key, after: &str) -> Result<(Vec<Filed>, bool)> {
        self.0.may_copy(secret)?;
        let list = copy::list(&self.0.root, after, copy::FILES_MOST)?;
        if !list.1 {
            let _ = write_whole(&self.0.root.join("copied"), now()?.to_string().as_bytes());
        }
        Ok(list)
    }
    fn bytes(&self, secret: &Key, path: &str, from: u64) -> Result<Option<(u64, Vec<u8>)>> {
        self.0.may_copy(secret)?;
        copy::part(&self.0.root, path, from)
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

#[cfg(test)]
#[path = "plans_tests.rs"]
mod plans_tests;
