use super::*;
use crate::tree::replace_hash;
use std::collections::BTreeMap;

pub struct Dice(pub u64);

impl Dice {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    pub fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }
    pub fn fill(&mut self, b: &mut [u8]) {
        b.chunks_mut(8).for_each(|c| c.copy_from_slice(&self.next().to_be_bytes()[..c.len()]));
    }
}

/// Somebody with an owner key and one key for each phone they had.
struct Who {
    owner: Pair,
    keys: Vec<Pair>,
    context: String,
}

impl Who {
    fn new(d: &mut Dice, i: usize) -> Who {
        let mut r = |b: &mut [u8]| d.fill(b);
        Who { owner: Pair::new(&mut r), keys: vec![Pair::new(&mut r)], context: format!("chat/group/{i:08}") }
    }
    fn id(&self) -> Mid {
        mid(&self.owner.point)
    }
    fn card(&self, group: &Cid, d: &mut Dice) -> Card {
        let k = &self.keys[0];
        Card::new(group, self.owner.point, k, &self.context, "Somebody", k.point, &mut |b| d.fill(b))
    }
    fn phone(&self, generation: usize, d: &mut Dice) -> Kind {
        let key = self.keys[generation].point;
        let hash = replace_hash(&self.context, generation as u32, &key);
        Kind::Phone { key, box_key: key, signature: self.owner.sign(&hash, &mut |b| d.fill(b)), upto: 0 }
    }
}

/// One phone's view of the group, with what couldn't be placed yet.
#[derive(Clone)]
struct View {
    chain: Chain,
    seen: usize,
    waits: Vec<Change>,
}

impl View {
    fn take(&mut self, c: &Change) {
        if self.chain.take(c.clone()) {
            loop {
                let some = self.waits.iter().position(|w| self.chain.states.contains_key(&w.up));
                let Some(i) = some else { break };
                let w = self.waits.remove(i);
                self.chain.take(w);
            }
        } else if !self.chain.states.contains_key(&c.up) {
            self.waits.push(c.clone());
        }
    }
}

struct Outcome {
    split: bool,
    forbidden: bool,
    changes: usize,
}

/// Admins change things at the same time, blocks don't reach everybody at once, phones are replaced, people leave, and those who are bad,
/// gone or have an old phone hang changes in wherever they like, with everything that was ever signed for somebody.
fn world(seed: u64) -> Outcome {
    let mut d = Dice(seed);
    let n = 3 + d.below(6);
    let mut who: Vec<Who> = (0..n + 5).map(|i| Who::new(&mut d, i)).collect();
    let bad: Vec<bool> = (0..n + 5).map(|i| i > 0 && i < n && d.chance(25)).collect();
    let card = who[0].card(&[0; 32], &mut d);
    let mut chain = Chain::start(card, "A group", 1, &who[0].keys[0], &mut |b| d.fill(b));
    let group = chain.group;
    let mut lane: Vec<Change> = vec![];
    for w in &who[1..n] {
        let kind = Kind::Add(w.card(&group, &mut d));
        lane.push(chain.make(&who[0].id(), &who[0].keys[0], kind, [0; 32], 1, &mut |b| d.fill(b)).unwrap());
    }
    for w in &who[1..1 + d.below(3).min(n - 1)] {
        let kind = Kind::Admin { who: w.id(), on: true };
        lane.push(chain.make(&who[0].id(), &who[0].keys[0], kind, [0; 32], 1, &mut |b| d.fill(b)).unwrap());
    }
    let mut views: BTreeMap<usize, View> =
        (0..n).map(|i| (i, View { chain: chain.clone(), seen: lane.len(), waits: vec![] })).collect();
    let (hide, mut spare) = ([0, 10, 40][d.below(3)], (n..n + 5).collect::<Vec<_>>());
    let mut left: Vec<usize> = vec![];
    let mut evil: HashSet<Cid> = HashSet::new();
    let mut mine: HashMap<usize, Vec<(Change, u8)>> = HashMap::new();
    let mut missed: HashMap<usize, Vec<usize>> = HashMap::new();
    for t in 0..60u64 {
        let calm = t >= 28;
        let clock = 100 + t * 10;
        for i in 0..n + 5 {
            let Some(v) = views.get_mut(&i) else { continue };
            if !calm && d.chance(25) {
                continue;
            }
            // What was hidden from them comes later.
            let mut again = std::mem::take(missed.entry(i).or_default());
            again.extend(v.seen..lane.len());
            v.seen = lane.len();
            for k in again {
                if !calm && d.chance(hide) {
                    missed.get_mut(&i).unwrap().push(k);
                } else {
                    v.take(&lane[k]);
                }
            }
            if bad[i] {
                continue;
            }
            let (id, s) = (who[i].id(), v.chain.state().clone());
            let generation = who[i].keys.len() - 1;
            // What we changed and doesn't count is changed again, if it still makes sense.
            let line: HashSet<Cid> = v.chain.line().into_iter().collect();
            let base = v.chain.states[&v.chain.base].depth;
            let own = mine.entry(i).or_default();
            // A new phone goes first and a leave last, since each of the others can need the one before it.
            let turn = |c: &Change| match c.kind {
                Kind::Phone { .. } => 0,
                Kind::Leave { .. } => 2,
                _ => 1,
            };
            let gone = |(_, (c, t)): &(usize, &(Change, u8))| *t > 0 && c.depth > base && !line.contains(&c.id());
            let lost = own.iter().enumerate().filter(gone).min_by_key(|(k, (c, _))| (turn(c), *k)).map(|(k, _)| k);
            let lost = lost.map(|k| own.remove(k));
            let mut make = |v: &mut View, kind: Kind, tries: u8, d: &mut Dice| {
                let c =
                    v.chain.make_as(&id, generation as u32, &who[i].keys[generation], kind, [0; 32], clock, &mut |b| {
                        d.fill(b)
                    });
                if let Some(c) = c {
                    lane.push(c.clone());
                    mine.entry(i).or_default().push((c, tries));
                    return true;
                }
                false
            };
            if let Some((c, tries)) = lost {
                let stays = matches!(c.kind, Kind::Leave { .. } | Kind::Phone { .. });
                if !make(v, c.kind.clone(), tries - 1, &mut d) && stays {
                    mine.entry(i).or_default().insert(0, (c, tries));
                }
                continue;
            }
            if left.contains(&i) || s.member(&id).is_none() || calm || !d.chance(25) {
                continue;
            }
            let other = s.members[d.below(s.members.len())].id;
            match d.below(8) {
                0 if !spare.is_empty() && s.may(&id, may::ADD) => {
                    let k = spare.pop().unwrap();
                    let card = who[k].card(&group, &mut d);
                    if make(v, Kind::Add(card), 9, &mut d) {
                        let view = v.clone();
                        views.insert(k, view);
                    }
                }
                1 | 2 => drop(make(v, Kind::Remove { who: other, upto: 0 }, 3, &mut d)),
                3 => drop(make(v, Kind::Admin { who: other, on: d.chance(70) }, 3, &mut d)),
                4 => drop(make(v, Kind::Name(format!("Name {t}")), 1, &mut d)),
                5 if d.chance(20) && s.members.len() > 3 => {
                    if make(v, Kind::Leave { upto: 0 }, 20, &mut d) {
                        left.push(i);
                    }
                }
                6 if s.member(&id).is_some_and(|m| m.generation as usize == generation) => {
                    let k = Pair::new(&mut |b| d.fill(b));
                    who[i].keys.push(k);
                    let kind = who[i].phone(generation + 1, &mut d);
                    let key = &who[i].keys[generation + 1];
                    let r: Random = &mut |b| d.fill(b);
                    if let Some(c) = v.chain.make_as(&id, generation as u32 + 1, key, kind, [0; 32], clock, r) {
                        lane.push(c.clone());
                        mine.entry(i).or_default().push((c, 20));
                    }
                }
                _ => {}
            }
        }
        if t >= 40 {
            continue;
        }
        // How it really is, for whoever has read everything.
        let mut all = View { chain: chain.clone(), seen: 0, waits: vec![] };
        lane.iter().for_each(|c| all.take(c));
        let real = all.chain.state().clone();
        let places: Vec<Cid> = {
            let mut p: Vec<Cid> = all.chain.states.keys().copied().collect();
            p.sort();
            p
        };
        for i in 0..n {
            let top = who[i].keys.len() - 1;
            let old = if top > 0 { d.below(top + 1) } else { 0 };
            if !(bad[i] || left.contains(&i) || old < top) || !d.chance(40) {
                continue;
            }
            let (id, up) = (who[i].id(), places[d.below(places.len())]);
            let some = who[d.below(n)].id();
            let kind = match d.below(5) {
                0 => Kind::Add(who[n + d.below(5)].card(&group, &mut d)),
                1 | 2 => Kind::Remove { who: some, upto: 0 },
                3 => Kind::Admin { who: some, on: d.chance(50) },
                // Whatever somebody signed for another place.
                _ => lane[d.below(lane.len())].kind.clone(),
            };
            let mut side = all.chain.clone();
            side.head = up;
            let far = clock + d.next() % 10_000;
            if let Some(c) = side.make_as(&id, old as u32, &who[i].keys[old], kind, [0; 32], far, &mut |b| d.fill(b)) {
                // Whoever left can go back to a place before that, write something there and leave once more. There is no telling
                // which was meant. What counts is that they stay out, which is looked at in the end.
                let own = real.member(&id).is_none() && left.contains(&i) && old == top;
                if !own && real.member(&id).is_none_or(|m| m.generation as usize > old) {
                    evil.insert(c.id());
                }
                lane.push(c);
            }
        }
    }
    let mut ends = vec![];
    for (i, v) in &mut views {
        lane.iter().for_each(|c| v.take(c));
        if !bad[*i] && !left.contains(i) && v.chain.state().member(&who[*i].id()).is_some() {
            ends.push(v.chain.clone());
        }
    }
    let split = ends.iter().any(|c| c.head != ends[0].head);
    let back = |c: &Chain| left.iter().any(|i| c.state().member(&who[*i].id()).is_some());
    let forbidden = ends.first().is_some_and(|c| back(c) || c.line().iter().any(|i| evil.contains(i)));
    if forbidden && std::env::var("TELL").is_ok() {
        println!("seed {seed}, left {left:?}, bad {bad:?}");
        for i in ends[0].line() {
            let c = &ends[0].changes[&i];
            let k = who.iter().position(|w| w.id() == c.by).unwrap();
            let mut kind = format!("{:?}", c.kind);
            kind.truncate(70);
            println!("  {} by {k} generation {} clock {} {} {kind}", c.depth, c.generation, c.clock, evil.contains(&i));
        }
    }
    Outcome { split, forbidden, changes: lane.len() }
}

fn worlds(from: u64, n: u64, without: u8) -> (usize, usize, usize) {
    WITHOUT.with(|w| w.set(without));
    let all: Vec<Outcome> = (from..from + n).map(world).collect();
    WITHOUT.with(|w| w.set(0));
    let count = |f: fn(&Outcome) -> bool| all.iter().filter(|o| f(o)).count();
    (count(|o| o.split), count(|o| o.forbidden), all.iter().map(|o| o.changes).sum())
}

#[test]
fn all_end_with_the_same_list() {
    let n = std::env::var("WORLDS").ok().and_then(|n| n.parse().ok()).unwrap_or(100);
    let from = std::env::var("FROM").ok().and_then(|n| n.parse().ok()).unwrap_or(0);
    let (split, forbidden, changes) = worlds(from, n, 0);
    println!("{n} worlds, {changes} changes");
    assert_eq!((split, forbidden), (0, 0));
}

/// Each part of the rule is needed. Without it a change counts that was written with an old key or after its writer was gone.
#[test]
fn without_a_part_of_the_rule_it_goes_wrong() {
    for part in 1..=2 {
        let (split, forbidden, _) = worlds(0, 60, part);
        println!("without {part}: {split} with two lists, {forbidden} with a forbidden change");
        assert!(forbidden > 0, "nobody noticed that part {part} is missing");
    }
}

/// Somebody leaves, and afterwards writes at the place before that, with a later time. The third part of the rule keeps them out.
#[test]
fn whoever_left_stays_out() {
    let mut d = Dice(7);
    let (_, b, c) = two(&mut d);
    let r: Random = &mut |x| d.fill(x);
    let (mut left, mut back) = (c.clone(), c.clone());
    let leave = left.make(&b.id(), &b.keys[0], Kind::Leave { upto: 0 }, [0; 32], 9, r).unwrap();
    let again = back.make(&b.id(), &b.keys[0], Kind::Name("back".into()), [0; 32], 99, r).unwrap();
    for (part, there) in [(0, false), (3, true)] {
        WITHOUT.with(|w| w.set(part));
        for order in [[&leave, &again], [&again, &leave]] {
            let mut c = c.clone();
            assert!(order.into_iter().all(|x| c.take(x.clone())));
            assert_eq!(c.state().member(&b.id()).is_some(), there);
        }
        WITHOUT.with(|w| w.set(0));
    }
}

fn two(d: &mut Dice) -> (Who, Who, Chain) {
    let (a, b) = (Who::new(d, 0), Who::new(d, 1));
    let card = a.card(&[0; 32], d);
    let mut c = Chain::start(card, "A group", 5, &a.keys[0], &mut |x| d.fill(x));
    let card = b.card(&c.group, d);
    c.make(&a.id(), &a.keys[0], Kind::Add(card), [7; 32], 6, &mut |x| d.fill(x)).unwrap();
    (a, b, c)
}

#[test]
fn what_nobody_may_do() {
    let mut d = Dice(1);
    let (a, b, mut c) = two(&mut d);
    let (ka, kb) = (&a.keys[0], &b.keys[0]);
    let e = Who::new(&mut d, 2);
    let mut no = |c: &mut Chain, w: &Who, k: &Pair, kind: Kind| {
        assert!(c.make(&w.id(), k, kind.clone(), [0; 32], 9, &mut |x| d.fill(x)).is_none(), "{kind:?}");
    };
    let upto = 0;
    no(&mut c, &b, kb, Kind::Remove { who: a.id(), upto });
    no(&mut c, &a, ka, Kind::Remove { who: a.id(), upto });
    no(&mut c, &b, kb, Kind::Admin { who: b.id(), on: true });
    no(&mut c, &b, kb, Kind::May(may::ALL));
    no(&mut c, &b, kb, Kind::Link(Some([1; 32])));
    no(&mut c, &e, &e.keys[0], Kind::Name("mine".into()));
    // Signed with somebody else's key.
    no(&mut c, &a, kb, Kind::Name("mine".into()));
    let mut d = Dice(2);
    // A card for another group, and one that is here already.
    no(&mut c, &a, ka, Kind::Add(e.card(&[9; 32], &mut d)));
    let group = c.group;
    no(&mut c, &a, ka, Kind::Add(b.card(&group, &mut d)));
    no(&mut c, &b, kb, Kind::Add(e.card(&group, &mut d)));
    // A new phone needs the device, and a generation that wasn't there.
    let Kind::Phone { key, signature, .. } = a.phone(0, &mut d) else { panic!() };
    let r: Random = &mut |x| d.fill(x);
    let kind = Kind::Phone { key, box_key: key, signature, upto };
    assert!(c.make_as(&a.id(), 0, ka, kind.clone(), [0; 32], 9, r).is_none());
    assert!(c.make_as(&a.id(), 1, ka, kind, [0; 32], 9, r).is_none());
    // Admins among themselves.
    c.make(&a.id(), ka, Kind::Admin { who: b.id(), on: true }, [0; 32], 9, r).unwrap();
    assert!(c.make(&b.id(), kb, Kind::Remove { who: a.id(), upto: 0 }, [0; 32], 9, r).is_none());
    assert!(c.make(&b.id(), kb, Kind::Admin { who: a.id(), on: false }, [0; 32], 9, r).is_none());
    // The last admin leaves, and the one who was there longest takes over.
    c.make(&a.id(), ka, Kind::Leave { upto: 5 }, [0; 32], 9, r).unwrap();
    assert!(c.state().is_admin(&b.id()) && c.state().member(&a.id()).is_none());
    assert_eq!(c.key_of(&a.id(), 0), Some(ka.point));
}

/// Somebody who was removed uses what others signed later to get back in.
#[test]
fn a_signature_counts_only_where_it_was_made() {
    let mut d = Dice(3);
    let (a, b, mut c) = two(&mut d);
    let before = c.clone();
    let r: Random = &mut |x| d.fill(x);
    c.make(&a.id(), &a.keys[0], Kind::Remove { who: b.id(), upto: 0 }, [0; 32], 9, r).unwrap();
    let e = Who::new(&mut Dice(4), 2);
    let card = e.card(&c.group, &mut Dice(5));
    c.make(&a.id(), &a.keys[0], Kind::Add(card), [0; 32], 10, r).unwrap();
    let last = c.make(&a.id(), &a.keys[0], Kind::Leave { upto: 0 }, [0; 32], 11, r).unwrap();
    let head = c.head;
    // The same words under the change before the removal.
    let mut forged = last.clone();
    (forged.up, forged.depth) = (before.head, before.state().depth + 1);
    let mut side = before.clone();
    assert!(!side.take(forged.clone()) && !c.take(forged));
    // With their own key they can only say what they may say.
    for kind in [Kind::Name("back".into()), last.kind.clone()] {
        let own = side.clone().make(&b.id(), &b.keys[0], kind, [0; 32], 99, r).unwrap();
        c.take(own);
        assert_eq!(c.head, head);
    }
}

#[test]
fn it_comes_back_from_the_notes_and_can_be_told() {
    let mut d = Dice(6);
    let (a, _, mut c) = two(&mut d);
    for i in 0..200u64 {
        let k = Kind::Name(format!("Name {i}"));
        c.make(&a.id(), &a.keys[0], k, [0; 32], 10 + i, &mut |x| d.fill(x)).unwrap();
        assert!(c.line().len() <= DEEP as usize + 1 && c.changes.len() <= DEEP as usize + 6);
        if i % 40 == 7 {
            // Something on the side, which is kept too.
            let mut side = c.clone();
            side.head = c.line()[c.line().len() - 3];
            let k = Kind::About("aside".into());
            c.take(side.make(&a.id(), &a.keys[0], k, [0; 32], 1, &mut |x| d.fill(x)).unwrap());
        }
        let mut w = Writer::default();
        c.write(&mut w);
        assert_eq!(Chain::read(&mut Reader(&w.0)).as_ref(), Some(&c));
    }
    let mut w = Writer::default();
    c.tell(16, &[], &mut w).unwrap();
    let told = Chain::told(&mut Reader(&w.0)).unwrap();
    assert_eq!((told.head, told.group, told.state()), (c.head, c.group, c.state()));
    // Somebody knows a change on a side that didn't count.
    let mut side = c.clone();
    side.head = c.line()[c.line().len() - 30];
    let k = Kind::About("aside".into());
    let known = side.make(&a.id(), &a.keys[0], k, [0; 32], 1, &mut |x| d.fill(x)).unwrap();
    c.take(known.clone());
    let mut long = Writer::default();
    c.tell(16, &[known.id()], &mut long).unwrap();
    let told = Chain::told(&mut Reader(&long.0)).unwrap();
    assert!(told.head == c.head && told.knows(&known.id()));
    assert_eq!(c.tell(16, &[[5; 32]], &mut Writer::default()), None);
    // Every byte of it counts.
    for i in 0..w.0.len() {
        let mut b = w.0.clone();
        b[i] ^= 1;
        let t = Chain::told(&mut Reader(&b));
        assert!(t.is_none_or(|t| t.head != c.head), "byte {i}");
    }
}
