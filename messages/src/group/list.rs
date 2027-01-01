//! Who is in a group. There is no list that somebody keeps. There are words, each signed by the one who says it: I add this person, I
//! remove that one, I leave. Every phone collects them and works out the list from all of them, each time from nothing. So two phones with
//! the same words have the same list, in whatever order they heard them, and nobody has to be asked.
//!
//! The list is worked out from the top down. The one who started the group is at the top, then come those they made admins, in order, then
//! those whom these made admins. Whatever can end somebody's right is said above them, so it is settled before anything they said is looked
//! at. Whoever ends somebody's right also says which of their words still count. A word that is dated back is not among those, so it
//! changes nothing. docs/GROUPS.md has all of the rule.

use crate::kin::Owners;
use crate::rows::Both;
use crate::seal::{hash, signed, Pair, Point, Random};
use crate::tree::{is_context, CHAT, GENERATIONS};
use crate::what::{clean, NAME_MOST};
use std::cell::RefCell;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap, HashMap, HashSet};
use std::rc::Rc;
use suite_core::wire::{Reader, Writer};

/// A member, by a hash of their card. Whoever comes back after they were out has a new card, and is somebody new here.
pub type Mid = [u8; 8];
/// A word, by its hash. The first one is the group. Also a list of people, by its hash.
pub type Cid = [u8; 32];
/// The start of one, where nothing depends on it but who sends what to whom.
pub type Short = [u8; 8];

pub const MEMBERS_MOST: usize = 50;
pub const ABOUT_MOST: usize = 500;
/// It is part of what a new member gets, so it is small.
pub const PICTURE_MOST: usize = 6 * 1024;
/// So many words of others are named for those who look for what they lack.
const SEEN_MOST: usize = 16;
/// Clocks have this many bits below a second.
const SECOND: u32 = 10;
/// What everybody may do is looked at as it was this long before, too, for whoever hasn't heard of a change.
const LATE: u64 = 600 << SECOND;
/// Words are kept in notes of this many.
pub const NOTE: usize = 64;

/// What everybody may do. Admins may do all of it.
pub mod may {
    pub const WRITE: u8 = 1;
    pub const ADD: u8 = 2;
    pub const NAME: u8 = 4;
    pub const PIN: u8 = 8;
    /// This one is for admins: to delete what others wrote.
    pub const TIDY: u8 = 16;
    pub const ALL: u8 = 31;
    pub const FIRST: u8 = WRITE | NAME | PIN | TIDY;
}

pub fn short(c: &Cid) -> Short {
    c[..8].try_into().expect("8")
}

/// What somebody who joins says about themselves, signed with the key they will write with.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Card {
    pub owner: Point,
    pub key: Point,
    /// Hides their second owner key, which is hash-based (`kin::owner_hash`). Both sign for the key of a new phone.
    pub hash_owner: [u8; 32],
    /// The name of their keys for this group, which their owner keys sign for if they get a new phone.
    pub context: String,
    pub name: String,
    pub box_key: Point,
    pub signature: [u8; 64],
}

/// Somebody's two owner keys for a group, the second one hidden.
pub type Owned = (Point, [u8; 32]);

fn text(r: &mut Reader, most: usize) -> Option<String> {
    let s = std::str::from_utf8(r.bytes().filter(|b| b.len() <= most)?).ok()?;
    (clean(s, false) == s).then(|| s.to_string())
}

impl Card {
    /// `group` is zero in the first word, which isn't a group yet.
    pub fn new(group: &Cid, owner: Owned, me: &Pair, context: &str, name: &str, box_key: Point, r: Random) -> Card {
        let (owner, hash_owner) = owner;
        let mut c = Card {
            owner,
            hash_owner,
            key: me.point,
            context: context.into(),
            name: name.into(),
            box_key,
            signature: [0; 64],
        };
        c.signature = me.sign(&c.hash(group), r);
        c
    }

    /// Everything on the card is in it, so nobody can bring somebody else in with another key.
    pub fn id(&self) -> Mid {
        hash("member", &[&self.front()])[..8].try_into().expect("8")
    }

    fn hash(&self, group: &Cid) -> [u8; 32] {
        hash("card", &[group, &self.front()])
    }

    pub fn holds(&self, group: &Cid) -> bool {
        signed(&self.key, &self.hash(group), &self.signature)
    }

    fn front(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.owner);
        w.raw(&self.hash_owner);
        w.raw(&self.key);
        w.bytes(self.context.as_bytes());
        w.bytes(self.name.as_bytes());
        w.raw(&self.box_key);
        w.0
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.front());
        w.raw(&self.signature);
    }

    pub fn read(r: &mut Reader) -> Option<Card> {
        Some(Card {
            owner: r.array()?,
            hash_owner: r.array()?,
            key: r.array()?,
            context: text(r, 64).filter(|c| is_context(c))?,
            name: text(r, NAME_MOST)?,
            box_key: r.array()?,
            signature: r.array()?,
        })
    }

    /// Whether both owner keys have signed for this key of theirs.
    fn has_signed(&self, row: &Both) -> bool {
        row.holds(CHAT, &self.context, &Owners { m: 1, seeds: vec![(self.owner, self.hash_owner)] })
    }

    fn sum(&self) -> [u8; 32] {
        let mut w = Writer::default();
        self.write(&mut w);
        hash("card-sum", &[&w.0])
    }
}

/// What a person wants to do.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Act {
    Add(Card),
    Remove(Mid),
    Admin {
        who: Mid,
        on: bool,
    },
    Leave,
    /// `row` has the new key and what both owner keys signed for it. `upto` is what the others said how much each of the old phones wrote.
    Phone {
        row: Box<Both>,
        box_key: Point,
        upto: Ends,
    },
    /// "That was me": what came from their old phone and wasn't known when the new one was signed.
    Keep,
    Name(String),
    About(String),
    Picture(Vec<u8>),
    Gone(u32),
    May(u8),
    /// The secret of the invitation link, or none.
    Link(Option<[u8; 32]>),
}

impl Act {
    pub fn write(&self, w: &mut Writer) {
        match self {
            Act::Add(card) => {
                w.byte(0);
                card.write(w);
            }
            Act::Remove(who) => {
                w.byte(1);
                w.raw(who);
            }
            Act::Admin { who, on } => {
                w.byte(2);
                w.raw(who);
                w.byte((*on).into());
            }
            Act::Leave => w.byte(3),
            Act::Phone { row, box_key, upto } => {
                w.byte(4);
                w.bytes(&row.write());
                w.raw(box_key);
                write_ends(w, upto);
            }
            Act::Keep => w.byte(5),
            Act::Name(s) => {
                w.byte(6);
                w.bytes(s.as_bytes());
            }
            Act::About(s) => {
                w.byte(7);
                w.bytes(s.as_bytes());
            }
            Act::Picture(p) => {
                w.byte(8);
                w.bytes(p);
            }
            Act::Gone(s) => {
                w.byte(9);
                w.num((*s).into());
            }
            Act::May(m) => {
                w.byte(10);
                w.byte(*m);
            }
            Act::Link(l) => {
                w.byte(11);
                w.bytes(l.as_ref().map_or(&[], |l| &l[..]));
            }
        }
    }

    pub fn read(r: &mut Reader) -> Option<Act> {
        Some(match r.byte()? {
            0 => Act::Add(Card::read(r)?),
            1 => Act::Remove(r.array()?),
            2 => Act::Admin { who: r.array()?, on: r.byte()? == 1 },
            3 => Act::Leave,
            4 => Act::Phone { row: Box::new(Both::read(r.bytes()?)?), box_key: r.array()?, upto: read_ends(r)? },
            5 => Act::Keep,
            6 => Act::Name(text(r, NAME_MOST)?),
            7 => Act::About(text(r, ABOUT_MOST)?),
            8 => Act::Picture(r.bytes().filter(|b| b.len() <= PICTURE_MOST)?.to_vec()),
            9 => Act::Gone(num(r)?),
            10 => Act::May(r.byte()?),
            11 => Act::Link(link(r)?),
            _ => return None,
        })
    }
}

fn num(r: &mut Reader) -> Option<u32> {
    r.num()?.try_into().ok()
}

fn link(r: &mut Reader) -> Option<Option<[u8; 32]>> {
    Some(match r.bytes()? {
        [] => None,
        l => Some(l.try_into().ok()?),
    })
}

/// Of how many old phones a new one says how much they wrote.
const ENDS_MOST: u32 = 200;

/// How many records of each of somebody's phones still count. Of a phone that isn't named, none does.
pub type Ends = Vec<(u32, u32)>;

fn upto(e: &Ends, generation: u32) -> u32 {
    e.iter().find(|x| x.0 == generation).map_or(0, |x| x.1)
}

/// What a word says. Another word is named by its hash.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Kind {
    Start {
        card: Card,
        name: String,
        salt: [u8; 16],
    },
    /// The card is thrown away when they are out for long and never said anything. Its hash stays.
    Add {
        who: Mid,
        sum: [u8; 32],
        card: Option<Box<Card>>,
    },
    /// `card` is the word that brought them in. `after` are the words that took this right from them before.
    Admin {
        card: Cid,
        after: Vec<Cid>,
    },
    /// `keeps` are the last words of theirs that count, with all that they said before those. With `leave` it only confirms that they left.
    Out {
        card: Cid,
        keeps: Vec<Cid>,
        leave: Option<Cid>,
        upto: Ends,
    },
    /// They aren't an admin any more.
    Take {
        card: Cid,
        keeps: Vec<Cid>,
        upto: Ends,
    },
    /// From now on every member may add people.
    Open,
    /// And no longer.
    Shut {
        open: Cid,
        keeps: Vec<Cid>,
    },
    Leave {
        upto: u32,
    },
    /// Signed with the new key, which is in the row that both owner keys signed. The row is always there. Only its hash is signed here, so a
    /// later version could leave out those of phones that were replaced long ago.
    Phone {
        generation: u32,
        key: Point,
        box_key: Point,
        row: Box<Both>,
        upto: Ends,
    },
    Keep {
        upto: Ends,
    },
    Name(String),
    About(String),
    /// An old one is thrown away, and its hash stays.
    Picture {
        sum: [u8; 32],
        picture: Option<Vec<u8>>,
    },
    Gone(u32),
    May(u8),
    Link(Option<[u8; 32]>),
}

impl Kind {
    pub fn add(card: Card) -> Kind {
        Kind::Add { who: card.id(), sum: card.sum(), card: Some(Box::new(card)) }
    }

    pub fn picture(p: Vec<u8>) -> Kind {
        Kind::Picture { sum: hash("picture-sum", &[&p]), picture: Some(p) }
    }

    pub fn phone(row: Box<Both>, box_key: Point, upto: Ends) -> Kind {
        Kind::Phone { generation: row.generation, key: row.key, box_key, row, upto }
    }

    /// The words it names.
    fn names(&self) -> Vec<&Cid> {
        match self {
            Kind::Admin { card, after } => std::iter::once(card).chain(after).collect(),
            Kind::Out { card, keeps, leave, .. } => std::iter::once(card).chain(keeps).chain(leave).collect(),
            Kind::Take { card: c, keeps, .. } | Kind::Shut { open: c, keeps } => {
                std::iter::once(c).chain(keeps).collect()
            }
            _ => vec![],
        }
    }

    /// Something big that belongs to it isn't here.
    fn is_bare(&self) -> bool {
        matches!(self, Kind::Add { card: None, .. } | Kind::Picture { picture: None, .. })
    }

    /// For which a right is needed, or can be used.
    fn right(&self) -> (bool, bool) {
        match self {
            Kind::Add { .. } | Kind::Admin { .. } | Kind::Out { .. } | Kind::Take { .. } => (true, true),
            Kind::Open | Kind::Shut { .. } | Kind::May(_) | Kind::Link(_) => (true, true),
            Kind::Name(_) | Kind::About(_) | Kind::Picture { .. } | Kind::Gone(_) => (false, true),
            Kind::Start { .. } | Kind::Leave { .. } | Kind::Phone { .. } | Kind::Keep { .. } => (false, false),
        }
    }
}

/// How words are named where many of them stand in a row: by their place.
enum Names<'a> {
    Whole,
    Places(&'a HashMap<Cid, usize>),
}

enum Found<'a> {
    Whole,
    Places(&'a [Cid]),
}

impl Names<'_> {
    fn put(&self, w: &mut Writer, c: &Cid) {
        match self {
            Names::Whole => w.raw(c),
            Names::Places(p) => w.num(p[c] as u64),
        }
    }

    fn all(&self, w: &mut Writer, l: &[Cid]) {
        w.byte(l.len() as u8);
        l.iter().for_each(|c| self.put(w, c));
    }
}

impl Found<'_> {
    fn get(&self, r: &mut Reader) -> Option<Cid> {
        match self {
            Found::Whole => r.array(),
            Found::Places(p) => p.get(usize::try_from(r.num()?).ok()?).copied(),
        }
    }

    fn all(&self, r: &mut Reader) -> Option<Vec<Cid>> {
        (0..r.byte()?).map(|_| self.get(r)).collect()
    }
}

fn write_ends(w: &mut Writer, e: &Ends) {
    w.byte(e.len() as u8);
    for (g, n) in e {
        w.num((*g).into());
        w.num((*n).into());
    }
}

fn read_ends(r: &mut Reader) -> Option<Ends> {
    (0..r.byte()?).map(|_| Some((num(r)?, num(r)?))).collect()
}

/// Something that somebody said about the group.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Word {
    pub by: Mid,
    /// The word that brought the key it is signed with: the one that added them, or that of their new phone. A new phone names the
    /// one that added them.
    pub key: Cid,
    /// Their own words before it that they stand by.
    pub prev: Vec<Cid>,
    /// By which right they say it: that of the one who started the group, the word that made them an admin, or the one that lets everybody
    /// add people.
    pub right: Option<Cid>,
    /// The starts of other words that they knew. This only helps to find what somebody lacks.
    pub seen: Vec<Short>,
    pub clock: u64,
    pub kind: Kind,
    pub signature: [u8; 64],
}

impl Word {
    /// All that is signed. Of big things it has the hash.
    fn front(&self) -> Vec<u8> {
        let mut w = Writer::default();
        self.head(&mut w, &Names::Whole);
        self.write_kind(&mut w, &Names::Whole, false);
        w.0
    }

    pub fn id(&self) -> Cid {
        hash("word", &[&self.front()])
    }

    fn head(&self, w: &mut Writer, n: &Names) {
        if matches!(n, Names::Whole) {
            w.raw(&self.by);
        }
        w.byte(match (&self.kind, self.right) {
            (Kind::Start { .. }, _) => 0,
            (_, None) => 1,
            (_, Some(_)) => 2,
        });
        if !matches!(self.kind, Kind::Start { .. }) {
            n.put(w, &self.key);
        }
        self.right.iter().for_each(|r| n.put(w, r));
        n.all(w, &self.prev);
        w.byte(self.seen.len() as u8);
        self.seen.iter().for_each(|s| w.raw(s));
        w.num(self.clock);
    }

    /// With `big`, the card and the picture themselves, if they are here.
    fn write_kind(&self, w: &mut Writer, n: &Names, big: bool) {
        match &self.kind {
            Kind::Start { card, name, salt } => {
                w.byte(0);
                card.write(w);
                w.bytes(name.as_bytes());
                w.raw(salt);
            }
            Kind::Add { card: Some(card), .. } if big => {
                w.byte(1);
                card.write(w);
            }
            Kind::Add { who, sum, .. } => {
                w.byte(2);
                w.raw(who);
                w.raw(sum);
            }
            Kind::Admin { card, after } => {
                w.byte(3);
                n.put(w, card);
                n.all(w, after);
            }
            Kind::Out { card, keeps, leave, upto } => {
                w.byte(if leave.is_some() { 5 } else { 4 });
                n.put(w, card);
                n.all(w, keeps);
                leave.iter().for_each(|l| n.put(w, l));
                write_ends(w, upto);
            }
            Kind::Take { card, keeps, upto } => {
                w.byte(6);
                n.put(w, card);
                n.all(w, keeps);
                write_ends(w, upto);
            }
            Kind::Open => w.byte(7),
            Kind::Shut { open, keeps } => {
                w.byte(8);
                n.put(w, open);
                n.all(w, keeps);
            }
            Kind::Leave { upto } => {
                w.byte(9);
                w.num((*upto).into());
            }
            Kind::Phone { box_key, row, upto, .. } => {
                w.byte(10);
                w.raw(box_key);
                match big {
                    true => w.bytes(&row.write()),
                    false => w.raw(&row.sum()),
                }
                write_ends(w, upto);
            }
            Kind::Keep { upto } => {
                w.byte(11);
                write_ends(w, upto);
            }
            Kind::Name(s) => {
                w.byte(12);
                w.bytes(s.as_bytes());
            }
            Kind::About(s) => {
                w.byte(13);
                w.bytes(s.as_bytes());
            }
            Kind::Picture { picture: Some(p), .. } if big => {
                w.byte(14);
                w.bytes(p);
            }
            Kind::Picture { sum, .. } => {
                w.byte(15);
                w.raw(sum);
            }
            Kind::Gone(s) => {
                w.byte(16);
                w.num((*s).into());
            }
            Kind::May(m) => {
                w.byte(17);
                w.byte(*m);
            }
            Kind::Link(l) => {
                w.byte(18);
                w.bytes(l.as_ref().map_or(&[], |l| &l[..]));
            }
        }
    }

    fn read_kind(r: &mut Reader, n: &Found) -> Option<Kind> {
        Some(match r.byte()? {
            0 => Kind::Start { card: Card::read(r)?, name: text(r, NAME_MOST)?, salt: r.array()? },
            1 => Kind::add(Card::read(r)?),
            2 => Kind::Add { who: r.array()?, sum: r.array()?, card: None },
            3 => Kind::Admin { card: n.get(r)?, after: n.all(r)? },
            k @ (4 | 5) => {
                let (card, keeps) = (n.get(r)?, n.all(r)?);
                let leave = if k == 5 { Some(n.get(r)?) } else { None };
                Kind::Out { card, keeps, leave, upto: read_ends(r)? }
            }
            6 => Kind::Take { card: n.get(r)?, keeps: n.all(r)?, upto: read_ends(r)? },
            7 => Kind::Open,
            8 => Kind::Shut { open: n.get(r)?, keeps: n.all(r)? },
            9 => Kind::Leave { upto: num(r)? },
            10 => {
                let (box_key, row) = (r.array()?, Box::new(Both::read(r.bytes()?)?));
                Kind::phone(row, box_key, read_ends(r)?)
            }
            11 => Kind::Keep { upto: read_ends(r)? },
            12 => Kind::Name(text(r, NAME_MOST)?),
            13 => Kind::About(text(r, ABOUT_MOST)?),
            14 => Kind::picture(r.bytes().filter(|b| b.len() <= PICTURE_MOST)?.to_vec()),
            15 => Kind::Picture { sum: r.array()?, picture: None },
            16 => Kind::Gone(num(r)?),
            17 => Kind::May(r.byte()?),
            18 => Kind::Link(link(r)?),
            _ => return None,
        })
    }

    pub fn write(&self, w: &mut Writer) {
        self.write_as(w, &Names::Whole, true);
    }

    fn write_as(&self, w: &mut Writer, n: &Names, big: bool) {
        self.head(w, n);
        self.write_kind(w, n, big);
        w.raw(&self.signature);
    }

    pub fn read(r: &mut Reader) -> Option<Word> {
        let by = r.array()?;
        let mut x = Word::read_as(r, &Found::Whole)?;
        x.by = by;
        Some(x)
    }

    /// In a row nobody says who it is by, because that follows from the key.
    fn read_as(r: &mut Reader, n: &Found) -> Option<Word> {
        let k = r.byte().filter(|k| *k < 3)?;
        let key = if k > 0 { n.get(r)? } else { [0; 32] };
        let right = if k > 1 { Some(n.get(r)?) } else { None };
        let prev = n.all(r)?;
        let seen = (0..r.byte()?).map(|_| r.array()).collect::<Option<_>>()?;
        let clock = r.num().filter(|c| *c < 1 << 56)?;
        let kind = Word::read_kind(r, n)?;
        if matches!(kind, Kind::Start { .. }) != (k == 0) {
            return None;
        }
        Some(Word { by: [0; 8], key, prev, right, seen, clock, kind, signature: r.array()? })
    }

    /// The words that have to be here before anybody can say anything about this one.
    fn needs(&self) -> impl Iterator<Item = &Cid> {
        let key = (!matches!(self.kind, Kind::Start { .. })).then_some(&self.key);
        key.into_iter().chain(&self.right).chain(&self.prev).chain(self.kind.names())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Member {
    pub id: Mid,
    pub owner: Point,
    pub key: Point,
    pub generation: u32,
    pub context: String,
    pub name: String,
    pub box_key: Point,
    /// Who let them in, when, and with which word.
    pub by: Mid,
    pub since: u64,
    pub word: Cid,
}

/// A phone of somebody who isn't in it any more, or one that was replaced.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ended {
    pub id: Mid,
    pub key: Point,
    pub generation: u32,
    pub name: String,
    pub upto: u32,
}

/// Why somebody isn't in it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Why {
    /// By these words.
    Out(Vec<Cid>),
    Left(Vec<Cid>),
    /// The word that added them doesn't count, because of this one.
    Adder(Cid, Option<Cid>),
    /// There were too many at once.
    Full,
}

/// How the group is, as far as this phone knows.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct State {
    pub name: String,
    pub about: String,
    pub picture: Vec<u8>,
    pub gone: u32,
    pub may: u8,
    pub link: Option<[u8; 32]>,
    /// In the order in which they joined, and the admins from the top down.
    pub members: Vec<Member>,
    pub admins: Vec<Mid>,
    pub ended: Vec<Ended>,
    /// A hash of who is in it with which phone. The same people have the same one, however that came about.
    pub roster: Cid,
    pub clock: u64,
}

impl State {
    pub fn member(&self, m: &Mid) -> Option<&Member> {
        self.members.iter().find(|x| x.id == *m)
    }

    pub fn is_admin(&self, m: &Mid) -> bool {
        self.admins.contains(m)
    }

    pub fn may(&self, m: &Mid, what: u8) -> bool {
        self.member(m).is_some() && (self.is_admin(m) || (self.may & what & !may::TIDY) != 0)
    }

    /// Whether the first can remove the second.
    pub fn outranks(&self, a: &Mid, b: &Mid) -> bool {
        let place = |m: &Mid| self.admins.iter().position(|x| x == m);
        place(a).is_some_and(|x| place(b).is_none_or(|y| x < y))
    }

    /// Who is in it with which phone, in an order that is the same for everybody.
    pub fn cast(&self) -> Vec<(Mid, u32)> {
        let mut all: Vec<_> = self.members.iter().map(|m| (m.id, m.generation)).collect();
        all.sort();
        all
    }
}

/// The hash of a list of people with their phones.
pub fn roster(group: &Cid, cast: &[(Mid, u32)]) -> Cid {
    let of = |(m, g): &(Mid, u32)| [&m[..], &g.to_be_bytes()].concat();
    hash("roster", &[group, &cast.iter().flat_map(of).collect::<Vec<u8>>()])
}

/// How deep a right is, and by which words it came down from the top. The lowest one counts.
type Rank = (u32, Vec<(u32, Cid)>);

#[derive(Clone)]
struct Entry {
    word: Word,
    id: Cid,
    /// Whose card or phone it is, or whom it is about.
    who: Mid,
    /// One more than the highest of the ones before it.
    num: u32,
    key: usize,
    prev: Vec<usize>,
    right: Option<usize>,
    names: Vec<usize>,
}

/// What was worked out from the words.
#[derive(Clone, Default)]
struct View {
    stands: Vec<bool>,
    /// Which ones changed something that is worth a line in the conversation.
    shown: Vec<bool>,
    /// The highest right of each admin.
    rights: HashMap<Mid, (Rank, usize)>,
    ranks: HashMap<Mid, Rank>,
    /// How high each right is, by the word that gave it.
    given: HashMap<usize, Rank>,
    /// The words that removed somebody, and count.
    outs: HashMap<Mid, Vec<usize>>,
    /// Every right that anybody had, since when, and the words that ended it.
    held: Vec<(Mid, u64, Vec<usize>)>,
    opens: Vec<usize>,
    why: BTreeMap<Mid, Why>,
    keys: HashMap<Mid, usize>,
    limits: BTreeMap<(Mid, u32), u32>,
    /// What everybody may do, from when on.
    may: Vec<(u64, u8)>,
}

// For the tests, which take away one part of the rule at a time and have to notice it.
#[cfg(test)]
thread_local! {
    pub static WITHOUT: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
}

fn without(_part: u8) -> bool {
    #[cfg(test)]
    return WITHOUT.with(|w| w.get() == _part);
    #[cfg(not(test))]
    false
}

/// How it went with a word.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Taken {
    New,
    /// It was here without something big that belongs to it.
    Filled,
    Known,
    /// These have to come first.
    Waits(Vec<Cid>),
    Bad,
}

/// All words that this phone knows, and what follows from them.
#[derive(Clone)]
pub struct Words {
    pub group: Cid,
    /// Each comes after all that it names.
    all: Vec<Entry>,
    at: HashMap<Cid, usize>,
    shorts: HashMap<Short, usize>,
    state: State,
    view: View,
    head: Short,
    /// Which notes have to be written again.
    pub dirty: std::collections::BTreeSet<usize>,
}

impl Words {
    /// Begins a group.
    pub fn start(card: Card, name: &str, clock: u64, me: &Pair, random: Random) -> Words {
        let mut salt = [0; 16];
        random(&mut salt);
        let by = card.id();
        let kind = Kind::Start { card, name: name.into(), salt };
        let (key, prev, seen) = ([0; 32], vec![], vec![]);
        let mut w = Word { by, key, prev, right: None, seen, clock, kind, signature: [0; 64] };
        w.signature = me.sign(&w.id(), random);
        Words::from(w).expect("just made")
    }

    pub fn from(w: Word) -> Option<Words> {
        let mut s = Words::first(w)?;
        s.settle();
        Some(s)
    }

    fn first(w: Word) -> Option<Words> {
        let id = w.id();
        let Kind::Start { card, .. } = &w.kind else { return None };
        let good = w.by == card.id() && w.right.is_none() && w.prev.is_empty() && w.seen.is_empty();
        if !good || !card.holds(&[0; 32]) || !signed(&card.key, &id, &w.signature) {
            return None;
        }
        let mut s = Words {
            group: id,
            all: vec![],
            at: HashMap::new(),
            shorts: HashMap::new(),
            state: State::default(),
            view: View::default(),
            head: [0; 8],
            dirty: Default::default(),
        };
        s.put(w, id);
        Some(s)
    }

    fn put(&mut self, word: Word, id: Cid) {
        let of = |c: &Cid| self.at[c];
        let prev: Vec<usize> = word.prev.iter().map(of).collect();
        let names: Vec<usize> = word.kind.names().into_iter().map(of).collect();
        let who = match &word.kind {
            Kind::Add { who, .. } => *who,
            Kind::Admin { .. } | Kind::Out { .. } | Kind::Take { .. } => self.all[names[0]].who,
            _ => word.by,
        };
        let e = Entry {
            who,
            num: 1 + prev.iter().map(|p| self.all[*p].num).max().unwrap_or(0),
            key: if matches!(word.kind, Kind::Start { .. }) { 0 } else { of(&word.key) },
            right: word.right.as_ref().map(of),
            prev,
            names,
            word,
            id,
        };
        let n = self.all.len();
        self.all.push(e);
        self.at.insert(id, n);
        self.shorts.entry(short(&id)).or_insert(n);
        self.dirty.insert(n / NOTE);
    }

    /// The key that a word is signed with, and the card of its writer. None if the card was thrown away.
    fn signer<'a>(&'a self, w: &'a Word) -> Option<(&'a Point, &'a Card)> {
        let e = &self.all[self.at[&w.key]];
        let card = match &e.word.kind {
            Kind::Phone { .. } => &self.all[e.key].word.kind,
            k => k,
        };
        let card = match card {
            Kind::Start { card, .. } => card,
            Kind::Add { card, .. } => card.as_deref()?,
            _ => return None,
        };
        Some(match (&w.kind, &e.word.kind) {
            (Kind::Phone { key, .. }, _) | (_, Kind::Phone { key, .. }) => (key, card),
            _ => (&card.key, card),
        })
    }

    /// Whether it is well made. This looks only at what it names, so every phone says the same, whenever it is asked. Whether it counts is
    /// something else.
    fn fits(&self, w: &Word) -> bool {
        let e = |c: &Cid| &self.all[self.at[c]];
        let is_card = |x: &Entry| matches!(x.word.kind, Kind::Start { .. } | Kind::Add { .. });
        let own = |c: &Cid| e(c).word.by == w.by;
        let few = w.prev.len() < 256 && w.seen.len() < 256 && w.kind.names().len() < 256;
        let key = e(&w.key);
        let brings =
            is_card(key) || matches!(key.word.kind, Kind::Phone { .. }) && !matches!(w.kind, Kind::Phone { .. });
        if !few || !brings || key.who != w.by || !w.prev.iter().all(own) {
            return false;
        }
        let (needs, can) = w.kind.right();
        let right = match w.right.as_ref().map(e) {
            None => !needs,
            Some(r) => match &r.word.kind {
                Kind::Start { .. } => can && r.who == w.by,
                Kind::Admin { .. } => can && r.who == w.by,
                Kind::Open => matches!(w.kind, Kind::Add { .. }),
                _ => false,
            },
        };
        right
            && match &w.kind {
                Kind::Start { .. } => false,
                Kind::Add { who, sum, card } => card.as_ref().is_none_or(|c| c.id() == *who && c.sum() == *sum),
                Kind::Admin { card, after } => {
                    let took = |t: &Cid| matches!(e(t).word.kind, Kind::Take { .. }) && e(t).who == e(card).who;
                    is_card(e(card)) && after.iter().all(took)
                }
                Kind::Out { card, keeps, leave, .. } => {
                    let who = e(card).who;
                    let theirs = |k: &Cid| e(k).word.by == who;
                    let left = |l: &Cid| matches!(e(l).word.kind, Kind::Leave { .. }) && theirs(l) && *keeps == [*l];
                    is_card(e(card)) && who != w.by && keeps.iter().all(theirs) && leave.as_ref().is_none_or(left)
                }
                Kind::Take { card, keeps, .. } => {
                    let who = e(card).who;
                    is_card(e(card)) && who != w.by && keeps.iter().all(|k| e(k).word.by == who)
                }
                Kind::Shut { open, .. } => matches!(e(open).word.kind, Kind::Open),
                Kind::Phone { generation, .. } => (1..=GENERATIONS).contains(generation),
                Kind::Picture { sum, picture } => picture.as_ref().is_none_or(|p| hash("picture-sum", &[p]) == *sum),
                Kind::May(m) => *m <= may::ALL && m & may::ADD == 0,
                _ => true,
            }
    }

    /// Takes a word from somebody. It is checked here once and never again.
    pub fn take(&mut self, w: Word) -> Taken {
        let t = self.take_one(w, true);
        if matches!(t, Taken::New | Taken::Filled) {
            self.settle();
        }
        t
    }

    /// Several at once, in any order, so that the list is worked out once. Those that came in, and those that wait for others.
    pub fn take_all(&mut self, mut all: Vec<Word>) -> (Vec<Cid>, Vec<Word>) {
        let mut out = vec![];
        loop {
            let before = out.len();
            for w in std::mem::take(&mut all) {
                let id = w.id();
                if !self.at.contains_key(&id) && w.needs().any(|c| !self.at.contains_key(c)) {
                    all.push(w);
                    continue;
                }
                match self.take_one(w.clone(), true) {
                    Taken::New | Taken::Filled => out.push(id),
                    Taken::Waits(_) => all.push(w),
                    _ => {}
                }
            }
            if out.len() == before || all.is_empty() {
                break;
            }
        }
        if !out.is_empty() {
            self.settle();
        }
        (out, all)
    }

    /// Copies of all of them, for another phone or for one that begins again.
    pub fn copies(&self) -> Vec<Word> {
        self.all.iter().map(|e| e.word.clone()).collect()
    }

    /// What a word waits for.
    pub fn lacks(&self, w: &Word) -> Vec<Short> {
        let missing: Vec<Short> = w.needs().filter(|c| !self.at.contains_key(*c)).map(short).collect();
        if missing.is_empty() && !self.at.contains_key(&w.id()) && self.signer(w).is_none() {
            // The card of its writer was thrown away here.
            return self.brings(&w.by, 0).iter().map(short).collect();
        }
        missing
    }

    /// Whether a word is here without something big that belongs to it.
    pub fn is_bare(&self, c: &Cid) -> bool {
        self.word(c).is_some_and(|w| w.kind.is_bare())
    }

    fn take_one(&mut self, w: Word, check: bool) -> Taken {
        let id = w.id();
        if let Some(i) = self.at.get(&id).copied() {
            return if self.all[i].word.kind.is_bare() && !w.kind.is_bare() && self.fits(&w) {
                self.all[i].word.kind = w.kind;
                self.dirty.insert(i / NOTE);
                Taken::Filled
            } else {
                Taken::Known
            };
        }
        if matches!(w.kind, Kind::Start { .. }) {
            return Taken::Bad;
        }
        let missing: Vec<Cid> = w.needs().filter(|c| !self.at.contains_key(*c)).copied().collect();
        if !missing.is_empty() {
            return Taken::Waits(missing);
        }
        if !self.fits(&w) {
            return Taken::Bad;
        }
        if check {
            let Some((key, card)) = self.signer(&w) else {
                let e = &self.all[self.at[&w.key]];
                return Taken::Waits(vec![if e.word.kind.is_bare() { w.key } else { e.word.key }]);
            };
            let new = |c: &Card| c.holds(&self.group);
            let good = !matches!(&w.kind, Kind::Add { card: Some(c), .. } if !new(c));
            if !good || !signed(key, &id, &w.signature) {
                return Taken::Bad;
            }
            if matches!(&w.kind, Kind::Phone { row, .. } if !card.has_signed(row)) {
                return Taken::Bad;
            }
        }
        self.put(w, id);
        Taken::New
    }

    /// Works out the list again.
    fn settle(&mut self) {
        let (state, view) = Work::new(self).list();
        let mut ids: Vec<&Cid> = self.all.iter().map(|e| &e.id).collect();
        ids.sort();
        let head = short(&hash("words", &ids.iter().map(|c| &c[..]).collect::<Vec<_>>()));
        (self.state, self.view, self.head) = (state, view, head);
    }

    // ---- what follows -----------------------------------------------------------------------------------

    pub fn state(&self) -> &State {
        &self.state
    }

    /// A hash of all words. Two phones with the same one know the same.
    pub fn head(&self) -> Short {
        self.head
    }

    pub fn len(&self) -> usize {
        self.all.len()
    }

    pub fn is_empty(&self) -> bool {
        self.all.is_empty()
    }

    pub fn knows(&self, c: &Cid) -> bool {
        self.at.contains_key(c)
    }

    pub fn word(&self, c: &Cid) -> Option<&Word> {
        Some(&self.all[*self.at.get(c)?].word)
    }

    pub fn named(&self, s: &Short) -> Option<&Cid> {
        Some(&self.all[*self.shorts.get(s)?].id)
    }

    /// Whom a word is about.
    pub fn about(&self, c: &Cid) -> Option<Mid> {
        Some(self.all[*self.at.get(c)?].who)
    }

    /// All of them, each after those that it names.
    pub fn line(&self) -> impl Iterator<Item = &Cid> {
        self.all.iter().map(|e| &e.id)
    }

    /// Whether a word counts.
    pub fn stands(&self, c: &Cid) -> bool {
        self.at.get(c).is_some_and(|i| self.view.stands[*i])
    }

    /// The words that changed something, by their clocks.
    pub fn shown(&self) -> Vec<Cid> {
        let mut all: Vec<&Entry> =
            self.all.iter().enumerate().filter(|(i, _)| self.view.shown[*i]).map(|e| e.1).collect();
        all.sort_by_key(|e| (e.word.clock, e.id));
        all.iter().map(|e| e.id).collect()
    }

    pub fn why(&self, m: &Mid) -> Option<&Why> {
        self.view.why.get(m)
    }

    /// Whether somebody was ever added here.
    pub fn heard_of(&self, m: &Mid) -> bool {
        self.all.iter().any(|e| e.who == *m && matches!(e.word.kind, Kind::Start { .. } | Kind::Add { .. }))
    }

    fn card(&self, m: &Mid) -> Option<&Card> {
        let of = |e: &&Entry| e.who == *m && matches!(e.word.kind, Kind::Start { .. } | Kind::Add { .. });
        let mut all: Vec<&Entry> = self.all.iter().filter(of).collect();
        all.sort_by_key(|e| e.id);
        all.into_iter().find_map(|e| match &e.word.kind {
            Kind::Start { card, .. } => Some(card),
            Kind::Add { card, .. } => card.as_deref(),
            _ => None,
        })
    }

    /// Their owner key and the name of their keys.
    pub fn owner(&self, m: &Mid) -> Option<(Point, String)> {
        self.card(m).map(|c| (c.owner, c.context.clone()))
    }

    /// The key that somebody has or had with one of their phones.
    pub fn key_of(&self, m: &Mid, generation: u32) -> Option<Point> {
        if generation == 0 {
            return self.card(m).map(|c| c.key);
        }
        let of =
            |e: &&Entry| e.who == *m && matches!(&e.word.kind, Kind::Phone { generation: g, .. } if *g == generation);
        self.all.iter().filter(of).min_by_key(|e| e.id).and_then(|e| match &e.word.kind {
            Kind::Phone { key, .. } => Some(*key),
            _ => None,
        })
    }

    /// Up to which record of theirs counts. None if they were never in it, as far as we know.
    pub fn limit(&self, m: &Mid, generation: u32) -> Option<u32> {
        self.view.limits.get(&(*m, generation)).copied()
    }

    /// Whether the writer of a record was an admin, by its number and its clock. An admin who was removed or isn't one any more still
    /// was one up to the number that the word says that ended it.
    pub fn was_admin(&self, m: &Mid, generation: u32, no: u32, clock: u64) -> bool {
        let over = |i: &usize| match &self.all[*i].word.kind {
            Kind::Take { upto: e, .. } => no <= upto(e, generation),
            _ => true,
        };
        self.view.held.iter().any(|(who, since, by)| who == m && *since <= clock && by.iter().all(over))
    }

    /// What everybody was allowed to do then.
    pub fn may_at(&self, clock: u64) -> u8 {
        may_at(&self.view.may, clock) | may_at(&self.view.may, clock.saturating_sub(LATE))
    }

    /// The word that somebody's phone is known by.
    pub fn brings(&self, m: &Mid, generation: u32) -> Option<Cid> {
        let is = |e: &&Entry| match &e.word.kind {
            Kind::Start { .. } | Kind::Add { .. } => generation == 0,
            Kind::Phone { generation: g, .. } => *g == generation,
            _ => false,
        };
        self.all.iter().filter(|e| e.who == *m).filter(is).map(|e| e.id).min()
    }

    // ---- who knows what ---------------------------------------------------------------------------------

    fn links<'a>(&'a self, i: usize) -> impl Iterator<Item = usize> + 'a {
        let e = &self.all[i];
        let needs = e.right.iter().chain(&e.prev).chain(&e.names).chain((i > 0).then_some(&e.key)).copied();
        needs.chain(e.word.seen.iter().filter_map(|s| self.shorts.get(s).copied()))
    }

    /// These and all that their writers knew when they said them.
    fn before(&self, of: impl IntoIterator<Item = usize>) -> Vec<bool> {
        let mut there = vec![false; self.all.len()];
        let mut todo: Vec<usize> = of.into_iter().collect();
        while let Some(i) = todo.pop() {
            if !std::mem::replace(&mut there[i], true) {
                todo.extend(self.links(i).filter(|k| !there[*k]));
            }
        }
        there
    }

    /// The words that no other one here names. Whoever has these has all.
    pub fn tips(&self) -> Vec<Cid> {
        let mut named = vec![false; self.all.len()];
        (0..self.all.len()).for_each(|i| self.links(i).for_each(|k| named[k] = true));
        let mut tips: Vec<&Entry> = self.all.iter().zip(named).filter(|(_, n)| !n).map(|e| e.0).collect();
        tips.sort_by_key(|e| Reverse((e.word.clock, e.id)));
        tips.iter().map(|e| e.id).collect()
    }

    /// Others that were named by somebody and aren't here, and those without something that is needed now.
    pub fn wants(&self) -> Vec<Short> {
        let seen = self.all.iter().flat_map(|e| &e.word.seen).filter(|s| !self.shorts.contains_key(*s));
        let card = |e: &Entry| !matches!(self.view.why.get(&e.who), Some(Why::Out(_) | Why::Left(_)));
        let bare = |e: &&Entry| match &e.word.kind {
            Kind::Add { card: None, .. } => card(e),
            Kind::Picture { picture: None, .. } => self.picture() == Some(e.id),
            _ => false,
        };
        let mut all: Vec<Short> = seen.copied().chain(self.all.iter().filter(bare).map(|e| short(&e.id))).collect();
        all.sort();
        all.dedup();
        all
    }

    fn picture(&self) -> Option<Cid> {
        let is = |(e, s): &(&Entry, &bool)| **s && matches!(e.word.kind, Kind::Picture { .. });
        self.all.iter().zip(&self.view.shown).filter(is).max_by_key(|e| (e.0.word.clock, e.0.id)).map(|e| e.0.id)
    }

    /// Some of them, the later ones always further apart, so that somebody who doesn't know the last ones finds others that they know.
    pub fn back(&self) -> Vec<Short> {
        let mut all: Vec<&Entry> = self.all.iter().collect();
        all.sort_by_key(|e| (e.word.clock, e.id));
        (1..6).map_while(|k| all.len().checked_sub(1 << k)).map(|i| short(&all[i].id)).collect()
    }

    /// What somebody doesn't have who names these words, each after those that it names.
    pub fn unknown_to<'a>(&self, theirs: impl IntoIterator<Item = &'a Short>) -> Vec<Cid> {
        let known = self.before(theirs.into_iter().filter_map(|s| self.shorts.get(s).copied()));
        self.all.iter().zip(known).filter(|(_, k)| !k).map(|(e, _)| e.id).collect()
    }

    /// The words by which one of somebody's phones isn't in the group any more.
    fn enders(&self, m: &Mid, generation: u32) -> Vec<usize> {
        let of = |l: &[Cid]| l.iter().map(|c| self.at[c]).collect();
        match self.view.why.get(m) {
            Some(Why::Out(l) | Why::Left(l)) => of(l),
            Some(Why::Adder(a, None)) => of(&[*a]),
            Some(Why::Adder(a, Some(by))) => of(&[*a, *by]),
            Some(Why::Full) => vec![],
            None => {
                let now = self.view.keys.get(m).copied();
                now.filter(|i| matches!(&self.all[*i].word.kind, Kind::Phone { generation: g, .. } if *g > generation))
                    .into_iter()
                    .collect()
            }
        }
    }

    /// For tests: whether the writer of a word knew that somebody isn't in the group any more with this phone.
    pub fn knew_the_end(&self, c: &Cid, m: &Mid, generation: u32) -> bool {
        let known = self.before(self.at.get(c).copied());
        self.enders(m, generation).into_iter().any(|e| known[e])
    }

    /// Whether a word can be told to somebody who may not be in the group any more with this phone. They may hear why they aren't, with all
    /// that came before that, and nothing after it.
    pub fn is_for(&self, c: &Cid, m: &Mid, generation: u32) -> bool {
        !self.fit(std::slice::from_ref(c), std::iter::once((*m, generation))).is_empty()
    }

    /// Those of some words that can be told to all of these phones.
    pub fn fit(&self, some: &[Cid], rows: impl Iterator<Item = (Mid, u32)>) -> Vec<Cid> {
        let mut some: Vec<usize> = some.iter().filter_map(|c| self.at.get(c).copied()).collect();
        for (m, generation) in rows {
            if some.is_empty() {
                break;
            }
            if !self.state.member(&m).is_some_and(|x| x.generation <= generation) {
                let known = self.before(self.enders(&m, generation));
                some.retain(|i| known[*i]);
            }
        }
        some.into_iter().map(|i| self.all[i].id).collect()
    }

    // ---- saying something --------------------------------------------------------------------------------

    /// The last words of somebody that count.
    fn last_of(&self, m: &Mid) -> Vec<Cid> {
        let mine: Vec<usize> =
            (0..self.all.len()).filter(|i| self.all[*i].word.by == *m && self.view.stands[*i]).collect();
        self.ends_of(&mine)
    }

    /// Those of some that no other of them comes after.
    fn ends_of(&self, some: &[usize]) -> Vec<Cid> {
        let mut before = vec![false; self.all.len()];
        let mut todo: Vec<usize> = some.iter().flat_map(|i| self.all[*i].prev.clone()).collect();
        while let Some(i) = todo.pop() {
            if !std::mem::replace(&mut before[i], true) {
                todo.extend(&self.all[i].prev);
            }
        }
        some.iter().filter(|i| !before[**i]).map(|i| self.all[*i].id).collect()
    }

    /// What has to be said for something that somebody wants to do. None if they aren't allowed to. `ends` says how many records of each of
    /// somebody's phones are here.
    pub fn says(&self, me: &Mid, a: &Act, ends: &dyn Fn(&Mid) -> Ends) -> Option<Vec<Kind>> {
        let s = &self.state;
        let mine = s.member(me)?;
        let admin = s.is_admin(me);
        let name = s.may(me, may::NAME);
        let word = |who: &Mid| Some(s.member(who)?.word);
        let one = |k: Kind| Some(vec![k]);
        match a {
            Act::Add(card) => {
                let same = s.members.iter().any(|m| m.key == card.key || m.id == card.id());
                let over = matches!(self.view.why.get(&card.id()), Some(Why::Out(_) | Why::Left(_)));
                let good = s.may(me, may::ADD) && s.members.len() < MEMBERS_MOST;
                (good && !same && !over && card.holds(&self.group)).then(|| vec![Kind::add(card.clone())])
            }
            Act::Remove(who) => {
                let good = who != me && s.outranks(me, who);
                let card = word(who).filter(|_| good)?;
                one(Kind::Out { card, keeps: self.last_of(who), leave: None, upto: ends(who) })
            }
            Act::Admin { who, on: true } => {
                let card = word(who).filter(|_| admin && !s.is_admin(who))?;
                let took = |e: &&Entry| e.who == *who && matches!(e.word.kind, Kind::Take { .. });
                one(Kind::Admin { card, after: self.all.iter().filter(took).map(|e| e.id).collect() })
            }
            Act::Admin { who, on: false } => {
                let card = word(who).filter(|_| who != me && s.is_admin(who) && s.outranks(me, who))?;
                one(Kind::Take { card, keeps: self.last_of(who), upto: ends(who) })
            }
            Act::Leave => one(Kind::Leave { upto: upto(&ends(me), mine.generation) }),
            Act::Phone { row, box_key, upto: told } => {
                // The new phone has nothing yet, so what the others said counts. An old phone that was replaced before keeps its end.
                let here = ends(me);
                let of = |g: u32| upto(told, g).max(upto(&here, g)).min(self.limit(me, g).unwrap_or(0));
                let first = mine.generation.saturating_sub(ENDS_MOST);
                let all = (first..=mine.generation).map(|g| (g, of(g))).filter(|e| e.1 > 0).collect();
                (row.generation > mine.generation).then(|| vec![Kind::phone(row.clone(), *box_key, all)])
            }
            Act::Keep => {
                let mut all = ends(me);
                all.retain(|e| e.0 < mine.generation);
                one(Kind::Keep { upto: all })
            }
            Act::Name(n) if name => one(Kind::Name(n.clone())),
            Act::About(n) if name => one(Kind::About(n.clone())),
            Act::Picture(p) if name => one(Kind::picture(p.clone())),
            Act::Gone(n) if name => one(Kind::Gone(*n)),
            Act::May(m) if admin && *m <= may::ALL => {
                let mut out = vec![];
                if (m ^ s.may) & !may::ADD != 0 {
                    out.push(Kind::May(m & !may::ADD));
                }
                if m & may::ADD != 0 && self.view.opens.is_empty() {
                    out.push(Kind::Open);
                }
                if m & may::ADD == 0 {
                    for o in &self.view.opens {
                        let under = |i: &usize| self.all[*i].right == Some(*o) && self.view.stands[*i];
                        let of: Vec<usize> = (0..self.all.len()).filter(under).collect();
                        out.push(Kind::Shut { open: self.all[*o].id, keeps: self.ends_of(&of) });
                    }
                }
                Some(out)
            }
            Act::Link(l) if admin => one(Kind::Link(*l)),
            _ => None,
        }
    }

    /// Says something, and takes it. `key` is the one that this phone signs with.
    pub fn say(&mut self, me: &Mid, key: &Pair, kind: Kind, clock: u64, random: Random) -> Option<Cid> {
        let now = self.view.keys.get(me).copied().filter(|_| self.state.member(me).is_some())?;
        let phone = matches!(kind, Kind::Phone { .. });
        let brings = if phone { self.brings(me, 0)? } else { self.all[now].id };
        let own = self.view.rights.get(me).map(|r| r.1);
        let right = match &kind {
            Kind::Add { .. } => own.or(self.view.opens.iter().copied().min_by_key(|o| self.all[*o].id)),
            k if k.right().1 => own,
            _ => None,
        };
        let right = right.map(|r| self.all[r].id);
        let prev = if matches!(kind, Kind::Keep { .. }) {
            // Also what was said with their old key.
            let mine: HashSet<Cid> = self.unclaimed(me).into_iter().collect();
            let is =
                |i: &usize| self.all[*i].word.by == *me && (self.view.stands[*i] || mine.contains(&self.all[*i].id));
            self.ends_of(&(0..self.all.len()).filter(is).collect::<Vec<_>>())
        } else {
            self.last_of(me)
        };
        let clock = clock.max(self.state.clock + 1);
        let mut w = Word { by: *me, key: brings, prev, right, seen: vec![], clock, kind, signature: [0; 64] };
        let known = self.before(w.needs().filter_map(|c| self.at.get(c).copied()));
        let tips = self.tips();
        w.seen = tips.iter().filter(|t| !known[self.at[*t]]).take(SEEN_MOST).map(short).collect();
        let id = w.id();
        w.signature = key.sign(&id, random);
        (self.take(w) == Taken::New).then_some(id)
    }

    /// Who left and wasn't confirmed yet, with which word, and when that was.
    pub fn to_confirm(&self) -> Vec<(Mid, Cid, u64)> {
        let of = |(who, w): (&Mid, &Why)| {
            let Why::Left(l) = w else { return None };
            let leave = l.iter().min().filter(|_| !self.view.outs.contains_key(who))?;
            Some((*who, *leave, self.word(leave)?.clock))
        };
        self.view.why.iter().filter_map(of).collect()
    }

    /// The admins of now, in the order in which they confirm that somebody left: the next one above them first, then those further up, and
    /// if nobody is above them, those below.
    pub fn confirmers(&self, who: &Mid) -> Vec<Mid> {
        let best = self.view.ranks.get(who);
        let above = |m: &Mid| best.is_none_or(|b| self.view.rights[m].0 < *b);
        let (mut up, down): (Vec<Mid>, Vec<Mid>) = self.state.admins.iter().copied().partition(above);
        up.reverse();
        up.into_iter().chain(down).collect()
    }

    /// What an admin's program says when somebody left. None if this admin has said it already.
    pub fn confirm(&self, me: &Mid, who: &Mid, leave: &Cid, ends: &dyn Fn(&Mid) -> Ends) -> Option<Kind> {
        let same =
            |e: &Entry| e.word.by == *me && matches!(&e.word.kind, Kind::Out { leave: Some(l), .. } if l == leave);
        if !self.state.is_admin(me) || self.all.iter().zip(&self.view.stands).any(|(e, s)| *s && same(e)) {
            return None;
        }
        let word = self.word(leave)?;
        let generation = match &self.word(&word.key)?.kind {
            Kind::Phone { generation, .. } => *generation,
            _ => 0,
        };
        let mut all = ends(who);
        all.retain(|e| e.0 != generation);
        if let Kind::Leave { upto } = word.kind {
            all.push((generation, upto));
        }
        Some(Kind::Out { card: self.brings(who, 0)?, keeps: vec![*leave], leave: Some(*leave), upto: all })
    }

    /// What was said with one of somebody's keys and doesn't count, because their present phone didn't know it.
    pub fn unclaimed(&self, m: &Mid) -> Vec<Cid> {
        let Some(now) = self.view.keys.get(m).filter(|_| self.state.member(m).is_some()) else { return vec![] };
        if !matches!(self.all[*now].word.kind, Kind::Phone { .. }) {
            return vec![];
        }
        // What was said after an old phone left would bring that along.
        let left = |i: usize| {
            let mut todo = vec![i];
            while let Some(k) = todo.pop() {
                if matches!(self.all[k].word.kind, Kind::Leave { .. }) {
                    return true;
                }
                todo.extend(&self.all[k].prev);
            }
            false
        };
        let is = |i: &usize| {
            let e = &self.all[*i];
            let mine = e.word.by == *m && !self.view.stands[*i];
            mine && !matches!(e.word.kind, Kind::Phone { .. }) && !left(*i)
        };
        (0..self.all.len()).filter(is).map(|i| self.all[i].id).collect()
    }

    /// Throws away old pictures, and the cards of those who are out and never said anything. Their hashes stay, so nothing else changes.
    pub fn shed(&mut self, before: u64) {
        let now = self.picture();
        let spoke: HashSet<Mid> = self.all.iter().filter(|e| !e.word.kind.is_bare()).map(|e| e.word.by).collect();
        let since = |w: &Why| match w {
            Why::Out(l) | Why::Left(l) => l.iter().map(|c| self.all[self.at[c]].word.clock).min(),
            _ => None,
        };
        let out: HashSet<Mid> =
            self.view.why.iter().filter(|(_, w)| since(w).is_some_and(|c| c < before)).map(|w| *w.0).collect();
        for (i, e) in self.all.iter_mut().enumerate() {
            match &mut e.word.kind {
                Kind::Picture { picture: p @ Some(_), .. } if Some(e.id) != now && e.word.clock < before => *p = None,
                Kind::Add { who, card: c @ Some(_), .. } if out.contains(who) && !spoke.contains(who) => *c = None,
                _ => continue,
            }
            self.dirty.insert(i / NOTE);
        }
        self.state.ended.retain(|e| !out.contains(&e.id) || spoke.contains(&e.id));
    }

    // ---- for somebody else ------------------------------------------------------------------------------

    fn write_some(&self, some: &[usize], w: &mut Writer) {
        let now = self.picture();
        let places: HashMap<Cid, usize> = some.iter().enumerate().map(|(k, i)| (self.all[*i].id, k)).collect();
        w.num(some.len() as u64);
        for i in some {
            let e = &self.all[*i];
            let big = !matches!(e.word.kind, Kind::Picture { .. }) || Some(e.id) == now;
            e.word.write_as(w, &Names::Places(&places), big);
        }
    }

    /// All words, for somebody new.
    pub fn tell(&self, w: &mut Writer) {
        self.write_some(&(0..self.all.len()).collect::<Vec<_>>(), w);
    }

    /// For somebody who isn't in the group any more: why that is, with all that came before it, and nothing that came later.
    pub fn tell_out(&self, who: &Mid, w: &mut Writer) -> Option<()> {
        let known = self.before(self.enders(who, u32::MAX));
        let some: Vec<usize> = (0..self.all.len()).filter(|i| known[*i]).collect();
        let begin = w.0.len();
        if some.is_empty() {
            return None;
        }
        self.write_some(&some, w);
        let told = Words::read_row(&mut Reader(&w.0[begin..]), false)?;
        (told.heard_of(who) && told.state().member(who).is_none()).then_some(())
    }

    /// Reads that, and checks every signature.
    pub fn told(r: &mut Reader) -> Option<Words> {
        Words::read_row(r, true)
    }

    fn read_row(r: &mut Reader, check: bool) -> Option<Words> {
        let n = r.num().filter(|n| *n > 0)?;
        let mut s: Option<Words> = None;
        let mut ids = vec![];
        for _ in 0..n {
            Words::read_next(&mut s, &mut ids, r, check)?;
        }
        let mut s = s?;
        s.settle();
        Some(s)
    }

    fn read_next(s: &mut Option<Words>, ids: &mut Vec<Cid>, r: &mut Reader, check: bool) -> Option<()> {
        let mut w = Word::read_as(r, &Found::Places(ids))?;
        w.by = match (&w.kind, &*s) {
            (Kind::Start { card, .. }, None) => card.id(),
            (_, Some(s)) => s.all[s.at[&w.key]].who,
            _ => return None,
        };
        let id = w.id();
        match s {
            None => *s = Some(Words::first(w)?),
            Some(s) => {
                if s.take_one(w, check) != Taken::New {
                    return None;
                }
            }
        }
        ids.push(id);
        Some(())
    }

    /// One of our notes. They are read again in the same order, and nothing in them has to be checked once more.
    pub fn note(&self, n: usize) -> Option<Vec<u8>> {
        let some = self.all.iter().skip(n * NOTE).take(NOTE);
        let mut w = Writer::default();
        some.for_each(|e| e.word.write_as(&mut w, &Names::Places(&self.at), true));
        (!w.0.is_empty()).then_some(w.0)
    }

    pub fn open<'a>(notes: impl Iterator<Item = &'a [u8]>) -> Option<Words> {
        let (mut s, mut ids) = (None, vec![]);
        for n in notes {
            let mut r = Reader(n);
            while !r.is_empty() {
                Words::read_next(&mut s, &mut ids, &mut r, false)?;
            }
        }
        let mut s = s?;
        s.settle();
        s.dirty.clear();
        Some(s)
    }
}

fn may_at(all: &[(u64, u8)], clock: u64) -> u8 {
    all.iter().rev().find(|m| m.0 <= clock).or(all.first()).map_or(0, |m| m.1)
}

// ---- working it out -------------------------------------------------------------------------------------

type Set = Rc<Vec<bool>>;

/// Works out the list from all words.
struct Work<'a> {
    all: &'a [Entry],
    of: HashMap<Mid, Vec<usize>>,
    /// Which words confirm that somebody left.
    confirms: HashMap<usize, Vec<usize>>,
    keys: RefCell<HashMap<Mid, Set>>,
    lefts: RefCell<HashMap<Mid, Rc<Vec<usize>>>>,
    owns: RefCell<HashMap<Mid, Set>>,
}

impl<'a> Work<'a> {
    fn new(w: &'a Words) -> Work<'a> {
        let (mut of, mut confirms): (HashMap<Mid, Vec<usize>>, HashMap<usize, Vec<usize>>) = Default::default();
        for (i, e) in w.all.iter().enumerate() {
            of.entry(e.word.by).or_default().push(i);
            if let Kind::Out { leave: Some(l), .. } = &e.word.kind {
                confirms.entry(w.at[l]).or_default().push(i);
            }
        }
        Work {
            all: &w.all,
            of,
            confirms,
            keys: Default::default(),
            lefts: Default::default(),
            owns: Default::default(),
        }
    }

    fn said(&self, m: &Mid) -> &[usize] {
        self.of.get(m).map_or(&[], |v| v)
    }

    /// These and all that the same person said before them.
    fn closed(&self, of: impl IntoIterator<Item = usize>) -> Vec<bool> {
        let mut there = vec![false; self.all.len()];
        let mut todo: Vec<usize> = of.into_iter().collect();
        while let Some(i) = todo.pop() {
            if !std::mem::replace(&mut there[i], true) {
                todo.extend(&self.all[i].prev);
            }
        }
        there
    }

    /// The word that brought the key that somebody has now. The owner key signed for each, and the highest number counts.
    fn current(&self, m: &Mid) -> Option<usize> {
        let of = |i: &usize| match &self.all[*i].word.kind {
            Kind::Phone { generation, .. } => Some((Reverse(*generation), self.all[*i].id, *i)),
            _ => None,
        };
        self.said(m).iter().filter_map(of).min().map(|x| x.2)
    }

    /// What somebody said with the key they have now, and what they said before that they stand by.
    fn by_keys(&self, m: &Mid) -> Set {
        if let Some(s) = self.keys.borrow().get(m) {
            return s.clone();
        }
        let s = Rc::new(match self.current(m) {
            None => self.closed(self.said(m).iter().copied()),
            Some(now) => {
                let with = |i: &usize| *i == now || self.all[*i].key == now;
                self.closed(self.said(m).iter().copied().filter(with))
            }
        });
        self.keys.borrow_mut().insert(*m, s.clone());
        s
    }

    /// Whether an admin confirmed that somebody left. One below them can do that too. They only say that the word was there, not what
    /// counts. If their right came from the one who leaves, it has to be one that the present key of that person stands by. So whoever
    /// has a stolen phone can't make a witness of their own.
    fn confirmed(&self, l: usize) -> bool {
        let who = self.all[l].word.by;
        let good = |o: &usize| {
            let mut at = self.all[*o].right;
            while let Some(g) = at {
                let e = &self.all[g];
                if e.word.by == who && matches!(e.word.kind, Kind::Admin { .. }) && !self.by_keys(&who)[g] {
                    return false;
                }
                at = e.right;
            }
            true
        };
        !without(4) && self.confirms.get(&l).is_some_and(|c| c.iter().any(good))
    }

    /// The words by which somebody left. Once one of them is confirmed, another one that is dated back changes nothing.
    fn left(&self, m: &Mid) -> Rc<Vec<usize>> {
        if let Some(l) = self.lefts.borrow().get(m) {
            return l.clone();
        }
        let all = self.said(m).iter().copied().filter(|i| matches!(self.all[*i].word.kind, Kind::Leave { .. }));
        let (sure, rest): (Vec<usize>, Vec<usize>) = all.partition(|i| self.confirmed(*i));
        let mine = self.by_keys(m);
        let l = if sure.is_empty() { rest.into_iter().filter(|i| mine[*i]).collect() } else { sure };
        let l = Rc::new(l);
        self.lefts.borrow_mut().insert(*m, l.clone());
        l
    }

    /// What counts of somebody whose right nobody else ended: all up to their leaving.
    fn own(&self, m: &Mid) -> Set {
        if let Some(s) = self.owns.borrow().get(m) {
            return s.clone();
        }
        let l = self.left(m);
        let s = if l.is_empty() {
            self.by_keys(m)
        } else {
            let mut out = self.both(l.iter().map(|i| self.closed([*i])));
            l.iter().for_each(|i| out[*i] = true);
            Rc::new(out)
        };
        self.owns.borrow_mut().insert(*m, s.clone());
        s
    }

    fn both(&self, all: impl Iterator<Item = Vec<bool>>) -> Vec<bool> {
        let and = |a: Vec<bool>, b: Vec<bool>| a.into_iter().zip(b).map(|(a, b)| a && b).collect();
        all.reduce(and).unwrap_or_else(|| vec![false; self.all.len()])
    }

    /// Of several words that end something, those that count: a later one of the same person takes the place of the one before.
    fn last(&self, over: &[usize]) -> Vec<usize> {
        let by = |i: usize| self.all[i].word.by;
        let later = |e: usize, f: usize| e != f && by(e) == by(f) && self.closed([f])[e];
        over.iter().copied().filter(|e| !over.iter().any(|f| later(*e, *f))).collect()
    }

    /// What still counts of somebody whose right was ended: what each of those says who ended it.
    fn cut(&self, over: &[usize]) -> Set {
        if without(2) {
            return Rc::new(vec![true; self.all.len()]);
        }
        let keeps = |i: usize| match &self.all[i].word.kind {
            Kind::Out { keeps, .. } | Kind::Take { keeps, .. } | Kind::Shut { keeps, .. } => {
                self.closed(self.all[i].names[1..=keeps.len()].iter().copied())
            }
            _ => vec![false; self.all.len()],
        };
        Rc::new(self.both(self.last(over).into_iter().map(keeps)))
    }

    fn list(&self) -> (State, View) {
        let all = self.all;
        let Kind::Start { card, name, .. } = &all[0].word.kind else { unreachable!("the first one starts it") };
        let top = card.id();
        let mut under: HashMap<usize, Vec<usize>> = HashMap::new();
        for (i, e) in all.iter().enumerate().skip(1) {
            e.right.iter().for_each(|r| under.entry(*r).or_default().push(i));
        }
        let mut v = View { stands: vec![false; all.len()], shown: vec![false; all.len()], ..Default::default() };
        let (mut outs, mut takes): (HashMap<Mid, Vec<usize>>, HashMap<Mid, Vec<usize>>) = Default::default();
        let (mut opens, mut shut): (Vec<usize>, HashMap<usize, Vec<usize>>) = Default::default();
        // By which word somebody came in, if that counts.
        let mut there: HashMap<Mid, usize> = HashMap::from([(top, 0)]);
        // Why a word doesn't count: by which one.
        let mut void: HashMap<usize, usize> = HashMap::new();
        v.stands[0] = true;
        // Everybody's rights, the highest first. Whatever can end one is above it, and so it is settled by then.
        let mut queue: BinaryHeap<Reverse<(Rank, usize)>> = BinaryHeap::from([Reverse(((0, vec![]), 0))]);
        while let Some(Reverse((rank, g))) = queue.pop() {
            let p = all[g].who;
            let after: &[usize] = if g == 0 { &[] } else { &all[g].names[1..] };
            let took = takes.get(&p).into_iter().flatten().copied().filter(|t| !after.contains(t));
            let took: Vec<usize> = took.collect();
            let over: Vec<usize> = outs.get(&p).into_iter().flatten().copied().chain(took.iter().copied()).collect();
            let ok = if over.is_empty() { self.own(&p) } else { self.cut(&over) };
            v.ranks.entry(p).or_insert_with(|| rank.clone());
            v.given.insert(g, rank.clone());
            v.held.push((p, all[g].word.clock, took));
            if over.is_empty() && self.left(&p).is_empty() {
                v.rights.entry(p).or_insert_with(|| (rank.clone(), g));
            }
            for &i in under.get(&g).into_iter().flatten() {
                let e = &all[i];
                if !ok[i] {
                    over.first().into_iter().for_each(|o| _ = void.insert(i, *o));
                    continue;
                }
                v.stands[i] = true;
                v.shown[i] = !matches!(e.word.kind, Kind::Shut { .. });
                match &e.word.kind {
                    Kind::Add { .. } => _ = there.entry(e.who).or_insert(i),
                    Kind::Admin { .. } => {
                        there.entry(e.who).or_insert(e.names[0]);
                        let mut path = rank.1.clone();
                        path.push((e.num, e.id));
                        let r = if without(1) { (0, vec![(0, e.id)]) } else { (rank.0 + 1, path) };
                        queue.push(Reverse((r, i)));
                    }
                    // Those above can't be removed from below.
                    Kind::Out { .. } if v.rights.contains_key(&e.who) => v.shown[i] = false,
                    Kind::Out { leave, .. } => {
                        v.shown[i] = leave.is_none();
                        outs.entry(e.who).or_default().push(i);
                    }
                    Kind::Take { .. } => takes.entry(e.who).or_default().push(i),
                    Kind::Shut { .. } => shut.entry(e.names[0]).or_default().push(i),
                    Kind::Open => opens.push(i),
                    _ => {}
                }
            }
        }
        // What members said without being admins. They can only add people, so it only grows.
        let member = |m: &Mid| outs.get(m).map_or_else(|| self.own(m), |o| self.cut(o));
        let mut open: Vec<usize> = opens.iter().flat_map(|o| under.get(o).into_iter().flatten().copied()).collect();
        loop {
            let good = |i: &usize| {
                let e = &all[*i];
                let shut = e.right.and_then(|r| shut.get(&r)).map(|s| self.cut(s));
                there.contains_key(&e.word.by) && member(&e.word.by)[*i] && shut.is_none_or(|s| s[*i])
            };
            let (new, rest): (Vec<usize>, Vec<usize>) = open.into_iter().partition(good);
            for i in &new {
                there.entry(all[*i].who).or_insert(*i);
                (v.stands[*i], v.shown[*i]) = (true, true);
            }
            open = rest;
            if new.is_empty() {
                break;
            }
        }
        v.opens = opens.into_iter().filter(|o| !shut.contains_key(o)).collect();
        for (i, e) in all.iter().enumerate().skip(1).filter(|(_, e)| e.right.is_none()) {
            if there.contains_key(&e.word.by) && member(&e.word.by)[i] {
                v.stands[i] = true;
                v.shown[i] = match &e.word.kind {
                    Kind::Keep { .. } => false,
                    Kind::Leave { .. } => self.left(&e.word.by).contains(&i),
                    _ => true,
                };
            }
        }
        // What everybody may do, and then what members changed about the group while they might.
        let last = |i: &usize| (all[*i].word.clock, all[*i].id);
        let mut mays: Vec<usize> =
            (0..all.len()).filter(|i| matches!(all[*i].word.kind, Kind::May(_)) && v.stands[*i]).collect();
        mays.sort_by_key(last);
        v.may = vec![(0, may::FIRST)];
        v.may.extend(mays.iter().filter_map(|i| match &all[*i].word.kind {
            Kind::May(m) => Some((all[*i].word.clock, *m)),
            _ => None,
        }));
        for (i, e) in all.iter().enumerate().filter(|(_, e)| e.right.is_none() && e.word.kind.right().1) {
            let c = e.word.clock;
            v.shown[i] &= (may_at(&v.may, c) | may_at(&v.may, c.saturating_sub(LATE))) & may::NAME != 0;
        }
        let mut s = State {
            name: name.clone(),
            may: v.may.last().map_or(0, |m| m.1) | if v.opens.is_empty() { 0 } else { may::ADD },
            ..Default::default()
        };
        let mut set: Vec<usize> = (0..all.len()).filter(|i| v.shown[*i]).collect();
        set.sort_by_key(last);
        for i in set {
            match &all[i].word.kind {
                Kind::Name(n) => s.name = n.clone(),
                Kind::About(n) => s.about = n.clone(),
                Kind::Picture { picture, .. } => s.picture = picture.clone().unwrap_or_default(),
                Kind::Gone(n) => s.gone = *n,
                Kind::Link(l) => s.link = *l,
                _ => {}
            }
        }
        s.clock = all.iter().zip(&v.stands).filter(|x| *x.1).map(|x| x.0.word.clock).max().unwrap_or_default();
        v.outs = outs;
        self.people(&mut s, &mut v, &there, &void);
        s.roster = roster(&all[0].id, &s.cast());
        (s, v)
    }

    /// Who is in it, who isn't and why, and how many records of each phone count.
    fn people(&self, s: &mut State, v: &mut View, there: &HashMap<Mid, usize>, void: &HashMap<usize, usize>) {
        let all = self.all;
        let id = |i: &usize| all[*i].id;
        // The words that added each person.
        let mut cards: BTreeMap<Mid, Vec<usize>> = BTreeMap::new();
        for (i, e) in all.iter().enumerate() {
            if matches!(e.word.kind, Kind::Start { .. } | Kind::Add { .. }) {
                cards.entry(e.who).or_default().push(i);
            }
        }
        let mut names: HashMap<Mid, String> = HashMap::new();
        for (p, by) in &mut cards {
            by.sort_by_key(id);
            let card = by.iter().find_map(|i| match &all[*i].word.kind {
                Kind::Start { card, .. } => Some(card),
                Kind::Add { card, .. } => card.as_deref(),
                _ => None,
            });
            v.keys.insert(*p, self.current(p).unwrap_or(by[0]));
            card.into_iter().for_each(|c| _ = names.insert(*p, c.name.clone()));
            // Only the first word that added them has a line.
            let good = by.iter().copied().filter(|i| v.stands[*i]).min_by_key(|i| (all[*i].word.clock, all[*i].id));
            by.iter().for_each(|i| v.shown[*i] = Some(*i) == good && *i > 0);
            v.shown[0] = true;
            let why = if !there.contains_key(p) {
                Some(Why::Adder(all[by[0]].id, void.get(&by[0]).map(|o| all[*o].id)))
            } else if let Some(o) = v.outs.get(p).filter(|o| o.iter().any(|i| v.shown[*i])) {
                Some(Why::Out(o.iter().copied().filter(|i| v.shown[*i]).map(|i| all[i].id).collect()))
            } else if !self.left(p).is_empty() {
                Some(Why::Left(self.left(p).iter().map(id).collect()))
            } else {
                None
            };
            if let Some(w) = why {
                v.why.insert(*p, w);
                continue;
            }
            // Without the card nobody could write to them. Somebody has it, and it is asked for.
            let Some(c) = card else { continue };
            let added = &all[good.unwrap_or(by[0])];
            let (generation, key, box_key) = match &all[v.keys[p]].word.kind {
                Kind::Phone { generation, key, box_key, .. } => (*generation, *key, *box_key),
                _ => (0, c.key, c.box_key),
            };
            s.members.push(Member {
                id: *p,
                owner: c.owner,
                key,
                generation,
                context: c.context.clone(),
                name: c.name.clone(),
                box_key,
                by: added.word.by,
                since: added.word.clock,
                word: added.id,
            });
        }
        let rank = |m: &Member| v.rights.get(&m.id).map(|r| r.0.clone());
        s.members.sort_by_key(|m| (rank(m).is_none(), rank(m), m.since, m.id));
        for m in s.members.drain(MEMBERS_MOST.min(s.members.len())..) {
            v.why.insert(m.id, Why::Full);
        }
        v.rights.retain(|m, _| s.members.iter().any(|x| x.id == *m));
        s.admins = s.members.iter().map(|m| m.id).filter(|m| v.rights.contains_key(m)).collect();
        s.members.sort_by_key(|m| (m.since, m.id));
        for p in cards.keys() {
            self.phones(p, s, v, names.get(p));
        }
    }

    fn phones(&self, p: &Mid, s: &mut State, v: &mut View, name: Option<&String>) {
        let all = self.all;
        let now = self.current(p);
        let generation = |i: usize| match &all[i].word.kind {
            Kind::Phone { generation, .. } => *generation,
            _ => 0,
        };
        let last = now.map_or(0, generation);
        // What the present phone says about the ones before it.
        let mut own: Vec<&Ends> = vec![];
        for i in self.said(p).iter().filter(|i| Some(**i) == now || Some(all[**i].key) == now) {
            if let Kind::Phone { upto, .. } | Kind::Keep { upto } = &all[*i].word.kind {
                own.push(upto);
            }
        }
        // And what the ones between said. A new phone that hadn't heard of the one before it would count more of the older ones than that
        // one did, which could be what somebody else wrote with a stolen one. So the smaller number counts, as if it had heard.
        let between: Vec<(u32, &Ends)> = (self.said(p).iter())
            .filter_map(|i| match &all[*i].word.kind {
                Kind::Phone { generation, upto, .. } => Some((*generation, upto)),
                _ => None,
            })
            .collect();
        let mut each: BTreeMap<u32, Cid> = BTreeMap::from([(0, [0; 32])]);
        for i in self.said(p).iter().copied().filter(|i| matches!(all[*i].word.kind, Kind::Phone { .. })) {
            let e = each.entry(generation(i)).or_insert(all[i].id);
            *e = all[i].id.min(*e);
        }
        let ends: Vec<usize> = v.outs.get(p).map(|o| self.last(o)).unwrap_or_default();
        for (g, by) in each {
            let mut most = if g == last { u32::MAX } else { own.iter().map(|e| upto(e, g)).max().unwrap_or(0) };
            between.iter().filter(|b| b.0 > g && g != last).for_each(|b| most = most.min(upto(b.1, g)));
            for i in &ends {
                if let Kind::Out { upto: e, .. } = &all[*i].word.kind {
                    most = most.min(upto(e, g));
                }
            }
            match v.why.get(p) {
                Some(Why::Left(_)) => {
                    for i in self.left(p).iter().filter(|i| generation(all[**i].key) == g) {
                        if let Kind::Leave { upto } = &all[*i].word.kind {
                            most = most.min(*upto);
                        }
                    }
                }
                Some(Why::Adder(..)) => most = 0,
                _ => {}
            }
            v.limits.insert((*p, g), most);
            let is = |e: &&Entry| e.id == by;
            let key = match all.iter().find(is).map(|e| &e.word.kind) {
                Some(Kind::Phone { key, .. }) => Some(*key),
                _ => all.iter().filter(|e| e.who == *p).find_map(|e| match &e.word.kind {
                    Kind::Start { card, .. } => Some(card.key),
                    Kind::Add { card: Some(card), .. } => Some(card.key),
                    _ => None,
                }),
            };
            let (Some(key), Some(name)) = (key, name) else { continue };
            if v.why.contains_key(p) || g != last {
                let upto = if most == u32::MAX { 0 } else { most };
                s.ended.push(Ended { id: *p, key, generation: g, name: name.clone(), upto });
            }
        }
    }
}

#[cfg(test)]
#[path = "list_tests.rs"]
pub(crate) mod tests;
