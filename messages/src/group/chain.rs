//! Who is in a group. Each change of it is signed and names the one before it by its hash, so the server has no say. If two people change
//! something at the same moment, the chain has a fork, and every phone picks the same side without asking anybody.
//!
//! At a fork, the side counts on which the most senior person has written. The one who started the group comes first, then the admins in
//! the order in which they became that, then the others in the order in which they joined. If it is the same person on both sides, their
//! newer key counts, then what they wrote last. Whoever leaves writes that as their last word, and nothing else that they wrote with the same
//! key goes above it. So an old phone can't leave for somebody who has a new one.

use crate::seal::{hash, signed, Pair, Point, Random};
use crate::tree::{is_context, replace_hash, GENERATIONS};
use crate::what::{clean, NAME_MOST};
use std::collections::{HashMap, HashSet};
use suite_core::wire::{Reader, Writer};

/// A member, by a hash of the owner key they have in this group.
pub type Mid = [u8; 8];
/// A change, by its hash. That of the first one is the group.
pub type Cid = [u8; 32];

pub const MEMBERS_MOST: usize = 50;
/// How far back a fork is looked at.
pub const DEEP: u32 = 64;
pub const ABOUT_MOST: usize = 500;
/// It is part of what a new member gets, so it is small.
pub const PICTURE_MOST: usize = 6 * 1024;
/// Those who are gone, of whom something may still be on its way.
const ENDED_MOST: usize = 64;
/// So many changes on sides that don't count are kept from one person.
const ASIDE_MOST: usize = 64;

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

pub fn mid(owner: &Point) -> Mid {
    hash("member", &[owner])[..8].try_into().expect("8")
}

/// What somebody who joins says about themselves, signed with the key they will write with.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Card {
    pub owner: Point,
    pub key: Point,
    /// The name of their keys for this group, which their device signs for if they get a new phone.
    pub context: String,
    pub name: String,
    pub box_key: Point,
    pub signature: [u8; 64],
}

fn text(r: &mut Reader, most: usize) -> Option<String> {
    let s = std::str::from_utf8(r.bytes().filter(|b| b.len() <= most)?).ok()?;
    (clean(s, false) == s).then(|| s.to_string())
}

impl Card {
    /// `group` is zero in the first change, which isn't a group yet.
    pub fn new(group: &Cid, owner: Point, me: &Pair, context: &str, name: &str, box_key: Point, r: Random) -> Card {
        let mut c =
            Card { owner, key: me.point, context: context.into(), name: name.into(), box_key, signature: [0; 64] };
        c.signature = me.sign(&c.hash(group), r);
        c
    }

    fn hash(&self, group: &Cid) -> [u8; 32] {
        let mut w = Writer::default();
        self.front(&mut w);
        hash("card", &[group, &w.0])
    }

    pub fn holds(&self, group: &Cid) -> bool {
        signed(&self.key, &self.hash(group), &self.signature)
    }

    fn front(&self, w: &mut Writer) {
        w.raw(&self.owner);
        w.raw(&self.key);
        w.bytes(self.context.as_bytes());
        w.bytes(self.name.as_bytes());
        w.raw(&self.box_key);
    }

    pub fn write(&self, w: &mut Writer) {
        self.front(w);
        w.raw(&self.signature);
    }

    pub fn read(r: &mut Reader) -> Option<Card> {
        Some(Card {
            owner: r.array()?,
            key: r.array()?,
            context: text(r, 64).filter(|c| is_context(c))?,
            name: text(r, NAME_MOST)?,
            box_key: r.array()?,
            signature: r.array()?,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Kind {
    Start {
        card: Card,
        name: String,
        salt: [u8; 16],
    },
    Add(Card),
    /// `upto` is the number of the last record of theirs that counts.
    Remove {
        who: Mid,
        upto: u32,
    },
    Admin {
        who: Mid,
        on: bool,
    },
    /// By the one who leaves.
    Leave {
        upto: u32,
    },
    /// By the new phone. The signature is that of the owner key, for the context. `upto` is about the old phone.
    Phone {
        key: Point,
        box_key: Point,
        signature: [u8; 64],
        upto: u32,
    },
    Name(String),
    About(String),
    Picture(Vec<u8>),
    Gone(u32),
    May(u8),
    /// The secret of the invitation link, or none.
    Link(Option<[u8; 32]>),
}

impl Kind {
    /// Whether other people have the keys after it.
    pub fn is_roster(&self) -> bool {
        matches!(
            self,
            Kind::Start { .. } | Kind::Add(_) | Kind::Remove { .. } | Kind::Leave { .. } | Kind::Phone { .. }
        )
    }

    pub fn write(&self, w: &mut Writer) {
        match self {
            Kind::Start { card, name, salt } => {
                w.byte(0);
                card.write(w);
                w.bytes(name.as_bytes());
                w.raw(salt);
            }
            Kind::Add(card) => {
                w.byte(1);
                card.write(w);
            }
            Kind::Remove { who, upto } => {
                w.byte(2);
                w.raw(who);
                w.num((*upto).into());
            }
            Kind::Admin { who, on } => {
                w.byte(3);
                w.raw(who);
                w.byte((*on).into());
            }
            Kind::Leave { upto } => {
                w.byte(4);
                w.num((*upto).into());
            }
            Kind::Phone { key, box_key, signature, upto } => {
                w.byte(5);
                w.raw(key);
                w.raw(box_key);
                w.raw(signature);
                w.num((*upto).into());
            }
            Kind::Name(s) => {
                w.byte(6);
                w.bytes(s.as_bytes());
            }
            Kind::About(s) => {
                w.byte(7);
                w.bytes(s.as_bytes());
            }
            Kind::Picture(p) => {
                w.byte(8);
                w.bytes(p);
            }
            Kind::Gone(s) => {
                w.byte(9);
                w.num((*s).into());
            }
            Kind::May(m) => {
                w.byte(10);
                w.byte(*m);
            }
            Kind::Link(l) => {
                w.byte(11);
                w.bytes(l.as_ref().map_or(&[], |l| &l[..]));
            }
        }
    }

    pub fn read(r: &mut Reader) -> Option<Kind> {
        let num = |r: &mut Reader| -> Option<u32> { r.num()?.try_into().ok() };
        Some(match r.byte()? {
            0 => Kind::Start { card: Card::read(r)?, name: text(r, NAME_MOST)?, salt: r.array()? },
            1 => Kind::Add(Card::read(r)?),
            2 => Kind::Remove { who: r.array()?, upto: num(r)? },
            3 => Kind::Admin { who: r.array()?, on: r.byte()? == 1 },
            4 => Kind::Leave { upto: num(r)? },
            5 => Kind::Phone { key: r.array()?, box_key: r.array()?, signature: r.array()?, upto: num(r)? },
            6 => Kind::Name(text(r, NAME_MOST)?),
            7 => Kind::About(text(r, ABOUT_MOST)?),
            8 => Kind::Picture(r.bytes().filter(|b| b.len() <= PICTURE_MOST)?.to_vec()),
            9 => Kind::Gone(num(r)?),
            10 => Kind::May(r.byte()?),
            11 => Kind::Link(match r.bytes()? {
                [] => None,
                l => Some(l.try_into().ok()?),
            }),
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Change {
    pub up: Cid,
    pub depth: u32,
    pub by: Mid,
    pub generation: u32,
    pub clock: u64,
    pub kind: Kind,
    /// The hash of how the group is after it, so that a new member can check what they are told.
    pub state: [u8; 32],
    /// The hash of the new key that goes along, or zero.
    pub key: [u8; 32],
    pub signature: [u8; 64],
}

impl Change {
    fn front(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.raw(&self.up);
        w.num(self.depth.into());
        w.raw(&self.by);
        w.num(self.generation.into());
        w.num(self.clock);
        self.kind.write(&mut w);
        w.raw(&self.state);
        w.raw(&self.key);
        w.0
    }

    pub fn id(&self) -> Cid {
        hash("change", &[&self.front()])
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.front());
        w.raw(&self.signature);
    }

    pub fn read(r: &mut Reader) -> Option<Change> {
        Some(Change {
            up: r.array()?,
            depth: r.num()?.try_into().ok()?,
            by: r.array()?,
            generation: r.num()?.try_into().ok()?,
            clock: r.num().filter(|c| *c < 1 << 56)?,
            kind: Kind::read(r)?,
            state: r.array()?,
            key: r.array()?,
            signature: r.array()?,
        })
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
    /// Who let them in.
    pub by: Mid,
    pub since: u64,
}

/// Somebody who isn't in it any more, or a key that was replaced.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ended {
    pub id: Mid,
    pub key: Point,
    pub generation: u32,
    pub name: String,
    pub upto: u32,
}

/// How the group is after a change.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct State {
    pub name: String,
    pub about: String,
    pub picture: Vec<u8>,
    pub gone: u32,
    pub may: u8,
    pub link: Option<[u8; 32]>,
    /// In the order in which they joined, and the admins in the order in which they became that.
    pub members: Vec<Member>,
    pub admins: Vec<Mid>,
    pub ended: Vec<Ended>,
    /// The last change after which other people had the keys.
    pub roster: Cid,
    pub depth: u32,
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

    /// The lower the more senior.
    fn rank(&self, m: &Mid) -> usize {
        let of = |x: &Mid| x == m;
        self.admins.iter().position(of).unwrap_or_else(|| {
            self.members.iter().position(|x| x.id == *m).map_or(usize::MAX, |i| self.admins.len() + i)
        })
    }

    pub fn outranks(&self, a: &Mid, b: &Mid) -> bool {
        self.rank(a) < self.rank(b)
    }

    pub fn write(&self, w: &mut Writer) {
        w.bytes(self.name.as_bytes());
        w.bytes(self.about.as_bytes());
        w.bytes(&self.picture);
        w.num(self.gone.into());
        w.byte(self.may);
        w.bytes(self.link.as_ref().map_or(&[], |l| &l[..]));
        w.num(self.members.len() as u64);
        for m in &self.members {
            w.raw(&m.owner);
            w.raw(&m.key);
            w.num(m.generation.into());
            w.bytes(m.context.as_bytes());
            w.bytes(m.name.as_bytes());
            w.raw(&m.by);
            w.num(m.since);
        }
        w.num(self.admins.len() as u64);
        self.admins.iter().for_each(|a| w.raw(a));
        w.num(self.ended.len() as u64);
        for e in &self.ended {
            w.raw(&e.id);
            w.raw(&e.key);
            w.num(e.generation.into());
            w.bytes(e.name.as_bytes());
            w.num(e.upto.into());
        }
        w.raw(&self.roster);
        w.num(self.depth.into());
        w.num(self.clock);
    }

    pub fn read(r: &mut Reader) -> Option<State> {
        let (name, about) = (text(r, NAME_MOST)?, text(r, ABOUT_MOST)?);
        let picture = r.bytes().filter(|b| b.len() <= PICTURE_MOST)?.to_vec();
        let (gone, may) = (r.num()?.try_into().ok()?, r.byte()?);
        let link = match r.bytes()? {
            [] => None,
            l => Some(l.try_into().ok()?),
        };
        let few = |r: &mut Reader, most: usize| r.num().filter(|n| *n <= most as u64);
        let mut members = vec![];
        for _ in 0..few(r, MEMBERS_MOST)? {
            let owner = r.array()?;
            members.push(Member {
                id: mid(&owner),
                owner,
                key: r.array()?,
                generation: r.num()?.try_into().ok()?,
                context: text(r, 64).filter(|c| is_context(c))?,
                name: text(r, NAME_MOST)?,
                by: r.array()?,
                since: r.num()?,
            });
        }
        let admins = (0..few(r, MEMBERS_MOST)?).map(|_| r.array()).collect::<Option<_>>()?;
        let mut ended = vec![];
        for _ in 0..few(r, ENDED_MOST)? {
            let (id, key, generation) = (r.array()?, r.array()?, r.num()?.try_into().ok()?);
            let name = text(r, NAME_MOST)?;
            ended.push(Ended { id, key, generation, name, upto: r.num()?.try_into().ok()? });
        }
        let (roster, depth, clock) = (r.array()?, r.num()?.try_into().ok()?, r.num()?);
        Some(State { name, about, picture, gone, may, link, members, admins, ended, roster, depth, clock })
    }

    /// What a change says about how the group is after it. It can't name itself, so a new roster is left out.
    fn sum(&self, group: &Cid) -> [u8; 32] {
        let mut w = Writer::default();
        self.write(&mut w);
        hash("state", &[group, &w.0])
    }

    /// The hash that belongs into this change, if whoever wrote it was allowed to make it. The signature isn't looked at.
    fn after(&self, group: &Cid, c: &Change) -> Option<(State, [u8; 32], Point)> {
        let me = self.member(&c.by)?;
        let (admin, mut s) = (self.is_admin(&c.by), self.clone());
        if c.depth != self.depth + 1 || c.clock <= self.clock {
            return None;
        }
        (s.depth, s.clock) = (c.depth, c.clock);
        let mut key = me.key;
        let new_phone = matches!(c.kind, Kind::Phone { .. });
        if (c.generation != me.generation) != new_phone {
            return None;
        }
        let end = |s: &mut State, m: &Mid, upto: u32| -> Option<()> {
            let i = s.members.iter().position(|x| x.id == *m)?;
            let m = s.members[i].clone();
            s.ended.push(Ended { id: m.id, key: m.key, generation: m.generation, name: m.name.clone(), upto });
            if s.ended.len() > ENDED_MOST {
                s.ended.remove(0);
            }
            Some(())
        };
        match &c.kind {
            Kind::Start { .. } => return None,
            Kind::Add(card) => {
                let id = mid(&card.owner);
                let known = self.member(&id).is_some() || self.ended.iter().any(|e| e.id == id);
                let same = self.members.iter().any(|m| m.key == card.key);
                if !self.may(&c.by, may::ADD)
                    || known
                    || same
                    || self.members.len() >= MEMBERS_MOST
                    || !card.holds(group)
                {
                    return None;
                }
                s.members.push(Member {
                    id,
                    owner: card.owner,
                    key: card.key,
                    generation: 0,
                    context: card.context.clone(),
                    name: card.name.clone(),
                    by: c.by,
                    since: c.clock,
                });
            }
            Kind::Remove { who, upto } => {
                if !admin || !self.outranks(&c.by, who) {
                    return None;
                }
                end(&mut s, who, *upto)?;
                s.members.retain(|m| m.id != *who);
                s.admins.retain(|a| a != who);
            }
            Kind::Admin { who, on } => {
                self.member(who)?;
                if !admin || self.is_admin(who) == *on || (!on && !self.outranks(&c.by, who)) {
                    return None;
                }
                if *on {
                    s.admins.push(*who);
                } else {
                    s.admins.retain(|a| a != who);
                }
            }
            Kind::Leave { upto } => {
                end(&mut s, &c.by, *upto)?;
                s.members.retain(|m| m.id != c.by);
                s.admins.retain(|a| *a != c.by);
            }
            Kind::Phone { key: new, signature, upto, .. } => {
                let fits = c.generation > me.generation && c.generation <= GENERATIONS;
                let taken = self.members.iter().any(|m| m.key == *new);
                if !fits || taken || !signed(&me.owner, &replace_hash(&me.context, c.generation, new), signature) {
                    return None;
                }
                end(&mut s, &c.by, *upto)?;
                let m = s.members.iter_mut().find(|m| m.id == c.by)?;
                (m.key, m.generation, key) = (*new, c.generation, *new);
            }
            Kind::Name(n) if self.may(&c.by, may::NAME) => s.name = n.clone(),
            Kind::About(n) if self.may(&c.by, may::NAME) => s.about = n.clone(),
            Kind::Picture(p) if self.may(&c.by, may::NAME) => s.picture = p.clone(),
            Kind::Gone(g) if self.may(&c.by, may::NAME) => s.gone = *g,
            Kind::May(m) if admin && *m <= may::ALL => s.may = *m,
            Kind::Link(l) if admin => s.link = *l,
            _ => return None,
        }
        if s.admins.is_empty() {
            s.admins.extend(s.members.first().map(|m| m.id));
        }
        if c.kind.is_roster() {
            s.roster = [0; 32];
        }
        let sum = s.sum(group);
        if c.kind.is_roster() {
            s.roster = c.id();
        }
        Some((s, sum, key))
    }
}

/// How the group is after its first change.
fn started(c: &Change) -> Option<(State, [u8; 32], Point)> {
    let Kind::Start { card, name, .. } = &c.kind else { return None };
    let id = mid(&card.owner);
    if c.up != [0; 32] || c.depth != 0 || c.generation != 0 || c.by != id || !card.holds(&[0; 32]) {
        return None;
    }
    let m = Member {
        id,
        owner: card.owner,
        key: card.key,
        generation: 0,
        context: card.context.clone(),
        name: card.name.clone(),
        by: id,
        since: c.clock,
    };
    let mut s = State {
        name: name.clone(),
        about: String::new(),
        picture: vec![],
        gone: 0,
        may: may::FIRST,
        link: None,
        members: vec![m],
        admins: vec![id],
        ended: vec![],
        roster: [0; 32],
        depth: 0,
        clock: c.clock,
    };
    let sum = s.sum(&[0; 32]);
    s.roster = c.id();
    Some((s, sum, card.key))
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

/// All changes that this phone knows from the last ones, and which of them counts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Chain {
    pub group: Cid,
    /// Nothing before it is looked at any more.
    base: Cid,
    changes: HashMap<Cid, Change>,
    states: HashMap<Cid, State>,
    head: Cid,
}

impl Chain {
    /// Begins a group. The change is signed here.
    pub fn start(card: Card, name: &str, clock: u64, me: &Pair, random: Random) -> Chain {
        let mut salt = [0; 16];
        random(&mut salt);
        let by = mid(&card.owner);
        let kind = Kind::Start { card, name: name.into(), salt };
        let (up, state, key, signature) = ([0; 32], [0; 32], [0; 32], [0; 64]);
        let mut c = Change { up, depth: 0, by, generation: 0, clock, kind, state, key, signature };
        c.state = started(&c).expect("our own card").1;
        c.signature = me.sign(&c.id(), random);
        Chain::from(c).expect("just made")
    }

    pub fn from(c: Change) -> Option<Chain> {
        let id = c.id();
        let (state, sum, key) = started(&c)?;
        if sum != c.state || !signed(&key, &id, &c.signature) {
            return None;
        }
        Some(Chain { group: id, base: id, changes: [(id, c)].into(), states: [(id, state)].into(), head: id })
    }

    pub fn head(&self) -> &Cid {
        &self.head
    }

    pub fn state(&self) -> &State {
        &self.states[&self.head]
    }

    pub fn state_at(&self, c: &Cid) -> Option<&State> {
        self.states.get(c)
    }

    /// The change of which only the front is known.
    pub fn named(&self, front: &[u8; 8]) -> Option<&Cid> {
        self.states.keys().find(|c| c[..8] == front[..])
    }

    pub fn change(&self, c: &Cid) -> Option<&Change> {
        self.changes.get(c)
    }

    pub fn knows(&self, c: &Cid) -> bool {
        self.changes.contains_key(c)
    }

    /// The changes that count, from the oldest one that is here.
    pub fn line(&self) -> Vec<Cid> {
        let (mut at, mut out) = (self.head, vec![self.head]);
        while at != self.base {
            at = self.changes[&at].up;
            out.push(at);
        }
        out.reverse();
        out
    }

    /// Who is in the list although they have signed that they leave, and when that was. Their word was on a side that lost.
    pub fn left(&self) -> Vec<(Cid, Mid, u64)> {
        let s = self.state();
        let still = |c: &&Change| {
            let m = s.member(&c.by).filter(|m| m.generation == c.generation && m.since < c.clock);
            matches!(c.kind, Kind::Leave { .. }) && m.is_some()
        };
        self.changes.iter().filter(|c| still(&c.1)).map(|(id, c)| (*id, c.by, c.clock)).collect()
    }

    /// All keys that anybody ever had here, on any side, with who and in which generation.
    pub fn key_of(&self, m: &Mid, generation: u32) -> Option<Point> {
        let of = |s: &State| {
            let now = s.member(m).filter(|x| x.generation == generation).map(|x| x.key);
            now.or_else(|| s.ended.iter().find(|e| e.id == *m && e.generation == generation).map(|e| e.key))
        };
        of(self.state()).or_else(|| self.states.values().find_map(of))
    }

    /// Makes a change on top of the one that counts, and takes it. None if it isn't allowed.
    pub fn make(
        &mut self,
        by: &Mid,
        me: &Pair,
        kind: Kind,
        key: [u8; 32],
        clock: u64,
        random: Random,
    ) -> Option<Change> {
        let s = self.state();
        let generation = s.member(by)?.generation;
        self.make_as(by, generation, me, kind, key, clock, random)
    }

    /// The same with another generation, for a new phone.
    #[allow(clippy::too_many_arguments)]
    pub fn make_as(
        &mut self,
        by: &Mid,
        generation: u32,
        me: &Pair,
        kind: Kind,
        key: [u8; 32],
        clock: u64,
        random: Random,
    ) -> Option<Change> {
        let s = self.state();
        let (up, depth, clock) = (self.head, s.depth + 1, clock.max(s.clock + 1));
        let mut c = Change { up, depth, by: *by, generation, clock, kind, state: [0; 32], key, signature: [0; 64] };
        c.state = s.after(&self.group, &c)?.1;
        c.signature = me.sign(&c.id(), random);
        self.take(c.clone()).then_some(c)
    }

    /// How the group would be. The new key has to be made for these people before the change can be signed.
    pub fn would(&self, by: &Mid, generation: Option<u32>, kind: &Kind, clock: u64) -> Option<State> {
        let s = self.state();
        let generation = generation.or(s.member(by).map(|m| m.generation))?;
        let clock = clock.max(s.clock + 1);
        let (up, depth, kind) = (self.head, s.depth + 1, kind.clone());
        let c =
            Change { up, depth, by: *by, generation, clock, kind, state: [0; 32], key: [0; 32], signature: [0; 64] };
        s.after(&self.group, &c).map(|a| a.0)
    }

    /// Takes a change from somebody. False if it was here, comes too late, or wasn't allowed. One whose forerunner isn't here waits
    /// outside.
    pub fn take(&mut self, c: Change) -> bool {
        let id = c.id();
        if self.knows(&id) {
            return false;
        }
        let Some(before) = self.states.get(&c.up) else { return false };
        let Some((state, sum, key)) = before.after(&self.group, &c) else { return false };
        if sum != c.state || !signed(&key, &id, &c.signature) {
            return false;
        }
        let line: HashSet<Cid> = self.line().into_iter().collect();
        if self.changes.iter().filter(|(i, x)| x.by == c.by && !line.contains(*i)).count() >= ASIDE_MOST {
            return false;
        }
        self.changes.insert(id, c);
        self.states.insert(id, state);
        self.settle();
        true
    }

    /// Finds the change that counts, and forgets what is too long ago.
    fn settle(&mut self) {
        let mut kids: HashMap<Cid, Vec<Cid>> = HashMap::new();
        for (id, c) in &self.changes {
            kids.entry(c.up).or_default().push(*id);
        }
        let mut at = self.base;
        while let Some(next) = kids.get(&at) {
            at = match &next[..] {
                [one] => *one,
                many => {
                    let s = &self.states[&at];
                    let best = many.iter().map(|k| (self.weight(s, k, &kids), k)).min();
                    *best.expect("not empty").1
                }
            };
        }
        self.head = at;
        let depth = self.states[&at].depth;
        if depth > self.states[&self.base].depth + DEEP {
            while self.states[&at].depth + DEEP > depth {
                at = self.changes[&at].up;
            }
            self.cut(at, &kids);
        }
    }

    fn cut(&mut self, base: Cid, kids: &HashMap<Cid, Vec<Cid>>) {
        let (mut keep, mut todo) = (HashSet::new(), vec![base]);
        while let Some(c) = todo.pop() {
            keep.insert(c);
            todo.extend(kids.get(&c).into_iter().flatten());
        }
        self.changes.retain(|c, _| keep.contains(c));
        self.states.retain(|c, _| keep.contains(c));
        self.base = base;
    }

    /// The most senior person who has written on this side, with their key and time. The lowest one counts.
    fn weight(&self, s: &State, side: &Cid, kids: &HashMap<Cid, Vec<Cid>>) -> (usize, i64, i64) {
        let (mut best, mut todo) = ((usize::MAX, 0, 0), vec![*side]);
        while let Some(id) = todo.pop() {
            let c = &self.changes[&id];
            let rank = if without(1) { 0 } else { s.rank(&c.by) };
            let generation = if without(2) { 0 } else { -i64::from(c.generation) };
            let mut w = (rank, generation, -(c.clock as i64));
            if matches!(c.kind, Kind::Leave { .. }) && !without(3) {
                w.2 = i64::MIN;
            }
            best = best.min(w);
            todo.extend(kids.get(&id).into_iter().flatten());
        }
        best
    }

    /// For somebody new: how it was a few changes ago, the change that led there, and the changes since then. For somebody who knows a
    /// change already, the way from there leads through that one. None if it isn't here any more.
    pub fn tell(&self, most: usize, known: &[Cid], w: &mut Writer) -> Option<()> {
        self.tell_of(self.line(), most, known, w)
    }

    /// The same for somebody who isn't in the group any more. It ends with the change after which they weren't, so that they don't hear
    /// who came later. Only somebody who was there then can say it.
    pub fn tell_out(&self, who: &Mid, by: &Mid, known: &Cid, w: &mut Writer) -> Option<()> {
        let mut line = self.line();
        let there = |c: &Cid| self.states[c].member(who).is_some();
        let last = line.iter().rposition(there)?;
        line.truncate(last + 2);
        let at = &self.states[line.last()?];
        if at.member(who).is_some() || at.member(by).is_none() {
            return None;
        }
        let begin = w.0.len();
        self.tell_of(line, 1, &[*known], w)?;
        Chain::told(&mut Reader(&w.0[begin..])).filter(|c| c.state().member(who).is_none()).map(|_| ())
    }

    fn tell_of(&self, line: Vec<Cid>, most: usize, known: &[Cid], w: &mut Writer) -> Option<()> {
        let (mut from, mut side) = (line.len().saturating_sub(most + 1), vec![]);
        for k in known {
            let mut at = *k;
            let i = loop {
                if let Some(i) = line.iter().position(|c| *c == at) {
                    break i;
                }
                if !side.contains(&at) {
                    side.push(at);
                }
                at = self.changes.get(&at)?.up;
            };
            from = from.min(i);
        }
        let mut all: Vec<&Change> = line[from..].iter().chain(&side).map(|c| &self.changes[c]).collect();
        all.sort_by_key(|c| c.depth);
        w.raw(&self.group);
        self.states[&line[from]].write(w);
        w.num(all.len() as u64);
        all.iter().for_each(|c| c.write(w));
        Some(())
    }

    /// Reads that. The first state has to be the one that its change speaks of. Whether the group really is like that, only the
    /// others can confirm, by naming the same changes.
    pub fn told(r: &mut Reader) -> Option<Chain> {
        let group = r.array()?;
        let state = State::read(r)?;
        let n = r.num().filter(|n| (1..=2 * u64::from(DEEP) + 2).contains(n))?;
        let first = Change::read(r)?;
        let id = first.id();
        let mut open = state.clone();
        if first.kind.is_roster() {
            if state.roster != id {
                return None;
            }
            open.roster = [0; 32];
        }
        let of = if first.depth == 0 { [0; 32] } else { group };
        if open.sum(&of) != first.state || (first.depth == 0) != (id == group) || state.depth != first.depth {
            return None;
        }
        // Whoever wrote it is still in there, or among those who are gone.
        let by = state.member(&first.by).map(|m| m.key);
        let by = by.or_else(|| state.ended.iter().rev().find(|e| e.id == first.by).map(|e| e.key))?;
        if !signed(&by, &id, &first.signature) {
            return None;
        }
        let mut c = Chain { group, base: id, changes: [(id, first)].into(), states: [(id, state)].into(), head: id };
        for _ in 1..n {
            let next = Change::read(r)?;
            if !c.take(next) {
                return None;
            }
        }
        Some(c)
    }

    pub fn write(&self, w: &mut Writer) {
        w.raw(&self.group);
        w.raw(&self.base);
        self.states[&self.base].write(w);
        self.changes[&self.base].write(w);
        let mut rest: Vec<_> = self.changes.iter().filter(|(c, _)| **c != self.base).collect();
        rest.sort_by_key(|(id, c)| (c.depth, **id));
        w.num(rest.len() as u64);
        rest.iter().for_each(|(_, c)| c.write(w));
    }

    /// From our own notes, so nothing is checked again but what follows by itself.
    pub fn read(r: &mut Reader) -> Option<Chain> {
        let (group, base, state, first) = (r.array()?, r.array()?, State::read(r)?, Change::read(r)?);
        let (mut changes, mut states) = (HashMap::from([(base, first)]), HashMap::from([(base, state)]));
        for _ in 0..r.num()? {
            let c = Change::read(r)?;
            let (state, _, _) = states.get(&c.up)?.after(&group, &c)?;
            let id = c.id();
            changes.insert(id, c);
            states.insert(id, state);
        }
        let mut c = Chain { group, base, changes, states, head: base };
        c.settle();
        Some(c)
    }
}

#[cfg(test)]
#[path = "chain_tests.rs"]
pub(crate) mod tests;
