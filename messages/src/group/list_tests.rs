use super::*;
use crate::rows::{quick, ROW_MOST};
use std::collections::BTreeSet;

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
    fn shuffle<T>(&mut self, l: &mut [T]) {
        for i in (1..l.len()).rev() {
            l.swap(i, self.below(i + 1));
        }
    }
}

/// Everybody's keys, and what makes them.
struct People {
    d: Dice,
    group: Cid,
    owners: HashMap<Mid, (Pair, String)>,
    keys: HashMap<Point, Pair>,
    names: BTreeMap<Mid, String>,
}

/// One phone: whose it is, what it knows, and what waits for something else.
#[derive(Clone)]
struct Phone {
    who: Mid,
    w: Words,
    waits: Vec<Word>,
}

impl Phone {
    /// Takes words without looking at the signatures, which here are all true.
    fn hear<'a>(&mut self, all: impl IntoIterator<Item = &'a Word>) {
        self.waits.extend(all.into_iter().cloned());
        let mut new = false;
        loop {
            let before = self.waits.len();
            for w in std::mem::take(&mut self.waits) {
                match self.w.take_one(w.clone(), false) {
                    Taken::Waits(_) => self.waits.push(w),
                    t => new |= t == Taken::New,
                }
            }
            if self.waits.len() == before || self.waits.is_empty() {
                break;
            }
        }
        if new {
            self.w.settle();
        }
    }
    fn all(&self) -> Vec<Word> {
        self.w.all.iter().map(|e| e.word.clone()).collect()
    }
    fn meet(&mut self, o: &Phone) {
        self.hear(&o.all());
    }
    fn members(&self) -> BTreeSet<Mid> {
        self.w.state.members.iter().map(|m| m.id).collect()
    }
    /// The first words of what it knows.
    fn only(&self, keep: impl Fn(&Entry) -> bool) -> Phone {
        let mut p = Phone { who: self.who, w: Words::first(self.w.all[0].word.clone()).unwrap(), waits: vec![] };
        p.w.settle();
        let some: Vec<Word> = self.w.all.iter().filter(|e| keep(e)).map(|e| e.word.clone()).collect();
        p.hear(&some);
        p.waits.clear();
        p
    }
}

/// What has to be the same on all phones.
type Same = (Vec<Member>, Vec<Mid>, Vec<Ended>, String, u8, Vec<Cid>, BTreeMap<(Mid, u32), u32>, BTreeMap<Mid, Why>);

fn same(w: &Words) -> Same {
    let s = &w.state;
    let mut ended = s.ended.clone();
    ended.sort_by_key(|e| (e.id, e.generation));
    let why = w.view.why.iter().map(|(m, y)| (*m, sorted(y))).collect();
    (s.members.clone(), s.admins.clone(), ended, s.name.clone(), s.may, w.shown(), w.view.limits.clone(), why)
}

fn sorted(w: &Why) -> Why {
    let of = |l: &[Cid]| {
        let mut l = l.to_vec();
        l.sort();
        l
    };
    match w {
        Why::Out(l) => Why::Out(of(l)),
        Why::Left(l) => Why::Left(of(l)),
        // Which one of several is named can depend on the order in which they came.
        Why::Adder(a, _) => Why::Adder(*a, None),
        Why::Full => Why::Full,
    }
}

const TEN: fn(&Mid) -> Ends = |_| vec![(0, 10), (1, 10), (2, 10), (3, 10)];

impl People {
    fn new(seed: u64) -> (People, Phone) {
        let mut p = People {
            d: Dice(seed),
            group: [0; 32],
            owners: HashMap::new(),
            keys: HashMap::new(),
            names: BTreeMap::new(),
        };
        let card = p.card("Ann");
        let key = &p.keys[&card.key];
        let who = card.id();
        let w = Words::start(card, "A group", 1, key, &mut |b| p.d.fill(b));
        p.group = w.group;
        (p, Phone { who, w, waits: vec![] })
    }

    fn card(&mut self, name: &str) -> Card {
        let (owner, key) = (self.pair(), self.pair());
        let mut end = [0; 8];
        self.d.fill(&mut end);
        let context = format!("chat/group/{}", end.map(|b| char::from(b'a' + b % 16)).iter().collect::<String>());
        let c = Card::new(&self.group, quick::owned(&owner, &context), &key, &context, name, key.point, &mut |b| {
            self.d.fill(b)
        });
        self.names.insert(c.id(), name.into());
        self.owners.insert(c.id(), (owner, context));
        self.keys.insert(key.point, key);
        c
    }

    fn pair(&mut self) -> Pair {
        Pair::new(&mut |b| self.d.fill(b))
    }

    /// Says something with the key that somebody has as far as this phone knows.
    fn say(&mut self, p: &mut Phone, k: Kind) -> Option<Word> {
        let key = match &k {
            Kind::Phone { key, .. } => *key,
            _ => p.w.state.member(&p.who)?.key,
        };
        let id = p.w.say(&p.who, &self.keys[&key], k, 0, &mut |b| self.d.fill(b))?;
        p.w.word(&id).cloned()
    }

    fn act(&mut self, p: &mut Phone, a: Act) -> Option<Word> {
        self.acts(p, a)?.pop()
    }

    /// One wish can take several words.
    fn acts(&mut self, p: &mut Phone, a: Act) -> Option<Vec<Word>> {
        let all = p.w.says(&p.who, &a, &TEN)?;
        all.into_iter().map(|k| self.say(p, k)).collect()
    }

    /// What somebody's program does by itself.
    fn confirm(&mut self, p: &mut Phone, who: &Mid) -> Option<Word> {
        let (_, leave, _) = p.w.to_confirm().into_iter().find(|x| x.0 == *who)?;
        let k = p.w.confirm(&p.who, who, &leave, &TEN)?;
        self.say(p, k)
    }

    fn phone(&mut self, p: &mut Phone) -> Option<Word> {
        let generation = p.w.state.member(&p.who)?.generation + 1;
        let new = self.pair();
        let (key, box_key) = (new.point, new.point);
        let (owner, context) = &self.owners[&p.who];
        let row = Box::new(quick::row(owner, context, generation, key, &mut |b| self.d.fill(b)));
        self.keys.insert(key, new);
        self.act(p, Act::Phone { row, box_key, upto: vec![(generation - 1, 10)] })
    }

    fn join(&self, p: &Phone, who: Mid) -> Phone {
        Phone { who, ..p.clone() }
    }

    fn add(&mut self, p: &mut Phone, name: &str) -> Phone {
        let c = self.card(name);
        let who = c.id();
        self.act(p, Act::Add(c)).expect("may add");
        self.join(p, who)
    }

    fn out(&mut self, p: &mut Phone, who: &Phone) -> Option<Word> {
        self.act(p, Act::Remove(who.who))
    }

    fn admin(&mut self, p: &mut Phone, who: &Phone, on: bool) -> Option<Word> {
        self.act(p, Act::Admin { who: who.who, on })
    }

    /// Ann, and Ben and Cat as admins below her in this order, and Dan.
    fn group() -> (People, [Phone; 4]) {
        let (mut p, mut ann) = People::new(1);
        let [ben, cat, dan] = ["Ben", "Cat", "Dan"].map(|n| p.add(&mut ann, n));
        p.admin(&mut ann, &ben, true).unwrap();
        p.admin(&mut ann, &cat, true).unwrap();
        let all = [&ben, &cat, &dan].map(|x| p.join(&ann, x.who));
        let [ben, cat, dan] = all;
        (p, [ann, ben, cat, dan])
    }

    fn who(&self, p: &Phone) -> String {
        let mut all: Vec<&str> = p.w.state.members.iter().map(|m| &self.names[&m.id][..]).collect();
        all.sort();
        all.join(" ")
    }

    fn admins(&self, p: &Phone) -> String {
        p.w.state.admins.iter().map(|m| &self.names[m][..]).collect::<Vec<_>>().join(" ")
    }
}

/// All of them hear everything that any of them knows.
fn all_meet(ps: &mut [&mut Phone]) {
    let all: Vec<Word> = ps.iter().flat_map(|p| p.all()).collect();
    ps.iter_mut().for_each(|p| p.hear(&all));
    let first = same(&ps[0].w);
    assert!(ps.iter().all(|p| p.waits.is_empty() && same(&p.w) == first && p.w.head() == ps[0].w.head()));
}

fn forged(p: &Phone, who: &Phone) -> Kind {
    Kind::Out { card: p.w.brings(&who.who, 0).unwrap(), keeps: vec![], leave: None, upto: vec![] }
}

#[test]
fn admins_remove_each_other() {
    let (mut p, [mut ann, mut ben, mut cat, _]) = People::group();
    // Cat is below Ben, so her program doesn't offer it. A forged one says it anyway.
    assert!(p.out(&mut cat, &ben).is_none());
    let k = forged(&cat, &ben);
    p.say(&mut cat, k).unwrap();
    p.out(&mut ben, &cat).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat]);
    assert_eq!((p.who(&ann), p.admins(&ann)), ("Ann Ben Dan".into(), "Ann Ben".into()));
}

#[test]
fn a_circle_is_cut_at_the_top() {
    let (mut p, [mut ann, mut ben, mut cat, dan]) = People::group();
    p.admin(&mut ann, &dan, true).unwrap();
    let mut dan = p.join(&ann, dan.who);
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut dan]);
    p.out(&mut ben, &cat).unwrap();
    p.out(&mut cat, &dan).unwrap();
    let k = forged(&dan, &ben);
    p.say(&mut dan, k).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut dan]);
    // Ben didn't know that Cat had removed Dan when he removed her, so that doesn't count, and the removal is told to admins.
    assert_eq!(p.who(&ann), "Ann Ben Dan");
}

#[test]
fn whoever_was_removed_can_date_back_what_they_like() {
    let (mut p, [mut ann, mut ben, mut cat, mut dan]) = People::group();
    let mut old = ben.clone();
    p.out(&mut ann, &ben).unwrap();
    let mole = p.add(&mut old, "Mole");
    p.out(&mut old, &cat).unwrap();
    p.out(&mut old, &dan).unwrap();
    p.admin(&mut old, &mole, true).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut old, &mut cat, &mut dan]);
    assert_eq!((p.who(&ann), p.admins(&ann)), ("Ann Cat Dan".into(), "Ann Cat".into()));
    let why = ann.w.why(&mole.who).unwrap();
    assert!(matches!(why, Why::Adder(_, Some(_))));
}

#[test]
fn whoever_is_out_comes_back_only_as_somebody_new() {
    let (mut p, [mut ann, mut ben, _, dan]) = People::group();
    let card = ann.w.card(&dan.who).unwrap().clone();
    let before = ben.clone();
    p.out(&mut ann, &dan).unwrap();
    assert!(ann.w.says(&ann.who, &Act::Add(card.clone()), &TEN).is_none());
    // The same card once more, said by a forged program, changes nothing.
    p.say(&mut ann, Kind::add(card)).unwrap();
    let mut late = before;
    all_meet(&mut [&mut ann, &mut ben, &mut late]);
    assert_eq!(p.who(&ann), "Ann Ben Cat");
    p.add(&mut ann, "Dan");
    all_meet(&mut [&mut ann, &mut ben, &mut late]);
    assert_eq!(p.who(&late), "Ann Ben Cat Dan");
}

#[test]
fn removed_and_made_an_admin_at_the_same_moment() {
    // Ben has been an admin for longer than Dan, so his removal counts.
    let (mut p, [mut ann, mut ben, _, dan]) = People::group();
    p.admin(&mut ann, &dan, true).unwrap();
    p.out(&mut ben, &dan).unwrap();
    all_meet(&mut [&mut ann, &mut ben]);
    assert_eq!(p.who(&ann), "Ann Ben Cat");
    // Eve is below whom Ann makes an admin, so the word from above counts.
    let (mut p, [mut ann, mut ben, _, dan]) = People::group();
    let eve = p.add(&mut ann, "Eve");
    ben.meet(&ann);
    p.admin(&mut ben, &eve, true).unwrap();
    let mut eve = p.join(&ben, eve.who);
    p.admin(&mut ann, &dan, true).unwrap();
    p.out(&mut eve, &dan).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut eve]);
    assert_eq!(p.admins(&ann), "Ann Ben Cat Dan Eve");
    // Nobody can make somebody an admin who was removed from above.
    let (mut p, [mut ann, mut ben, _, dan]) = People::group();
    p.out(&mut ann, &dan).unwrap();
    p.admin(&mut ben, &dan, true).unwrap();
    all_meet(&mut [&mut ann, &mut ben]);
    assert_eq!(p.who(&ann), "Ann Ben Cat");
}

#[test]
fn the_one_who_removes_says_what_still_counts() {
    let (mut p, [mut ann, mut ben, _, _]) = People::group();
    p.add(&mut ben, "Eve");
    ann.meet(&ben);
    let fay = p.add(&mut ben, "Fay");
    p.out(&mut ann, &ben).unwrap();
    all_meet(&mut [&mut ann, &mut ben]);
    assert_eq!(p.who(&ann), "Ann Cat Dan Eve");
    assert!(matches!(ann.w.why(&fay.who), Some(Why::Adder(..))));
    // With one more word Fay's place counts too.
    let keeps: Vec<Cid> = ben.w.all.iter().rev().filter(|e| e.word.by == ben.who).take(1).map(|e| e.id).collect();
    let card = ann.w.brings(&ben.who, 0).unwrap();
    p.say(&mut ann, Kind::Out { card, keeps, leave: None, upto: vec![(0, 10)] }).unwrap();
    all_meet(&mut [&mut ann, &mut ben]);
    assert_eq!(p.who(&ann), "Ann Cat Dan Eve Fay");
}

#[test]
fn two_phones_with_the_same_key() {
    let (mut p, [mut ann, mut ben, _, dan]) = People::group();
    let mut other = ben.clone();
    p.add(&mut ben, "Eve");
    p.add(&mut other, "Fay");
    p.out(&mut other, &dan).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut other]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Eve Fay");
}

#[test]
fn a_stolen_phone_and_a_new_one() {
    let (mut p, [mut ann, mut ben, cat, _]) = People::group();
    let mut thief = ben.clone();
    p.phone(&mut ben).unwrap();
    p.out(&mut thief, &cat).unwrap();
    p.add(&mut thief, "Mole");
    all_meet(&mut [&mut ann, &mut ben, &mut thief]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Dan");
    assert_eq!(ann.w.state.member(&ben.who).unwrap().generation, 1);
    assert_eq!((ann.w.limit(&ben.who, 0), ann.w.limit(&ben.who, 1)), (Some(10), Some(u32::MAX)));
    // "That was me" also takes what the old phone said.
    assert_eq!(ben.w.unclaimed(&ben.who).len(), 2);
    p.act(&mut ben, Act::Keep).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut thief]);
    assert_eq!(p.who(&ann), "Ann Ben Dan Mole");
}

#[test]
fn a_new_phone_that_did_not_hear_of_the_one_before_counts_no_more_than_that_one() {
    let (mut p, [mut ann, mut ben, _, _]) = People::group();
    let mut again = ben.clone();
    // Ben's new phone hears of three records of the old one, and is lost too. What came after them was written by whoever has the old one.
    // The one after that has heard neither of the new one nor of that.
    for (phone, generation, upto) in [(&mut ben, 1, 3), (&mut again, 2, 5)] {
        let new = p.pair();
        let (owner, context) = &p.owners[&phone.who];
        let (key, box_key) = (new.point, new.point);
        let row = Box::new(quick::row(owner, context, generation, key, &mut |b| p.d.fill(b)));
        p.keys.insert(key, new);
        p.say(phone, Kind::phone(row, box_key, vec![(0, upto)])).unwrap();
    }
    assert_eq!(again.w.limit(&ben.who, 0), Some(5));
    all_meet(&mut [&mut ann, &mut ben, &mut again]);
    assert_eq!((ann.w.limit(&ben.who, 0), ann.w.state.member(&ben.who).unwrap().generation), (Some(3), 2));
}

#[test]
fn leaving_takes_one_tap() {
    let (mut p, [mut ann, mut ben, mut cat, mut dan]) = People::group();
    p.act(&mut dan, Act::Leave).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut dan]);
    assert_eq!(p.who(&ann), "Ann Ben Cat");
    // The nearest above first. Dan was no admin, so all of them are above him.
    assert_eq!(ann.w.confirmers(&dan.who), [cat.who, ben.who, ann.who]);
    p.confirm(&mut ben, &dan.who).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut dan]);
    assert!(p.confirm(&mut ann, &dan.who).is_none() && matches!(ann.w.why(&dan.who), Some(Why::Left(_))));
    // An admin has to be confirmed too.
    let (mut old, mut other) = (ben.clone(), ben.clone());
    p.act(&mut ben, Act::Leave).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat]);
    assert_eq!(ann.w.confirmers(&ben.who), [ann.who, cat.who]);
    p.confirm(&mut ann, &ben.who).unwrap();
    p.act(&mut old, Act::Leave).unwrap();
    p.add(&mut other, "Mole");
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut old, &mut other]);
    assert_eq!(p.who(&cat), "Ann Cat");
}

#[test]
fn the_one_who_started_it_leaves() {
    let (mut p, [mut ann, mut ben, mut cat, dan]) = People::group();
    let old = ann.clone();
    p.out(&mut ann, &dan).unwrap();
    p.act(&mut ann, Act::Leave).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat]);
    assert_eq!((p.who(&ben), p.admins(&ben)), ("Ben Cat".into(), "Ben Cat".into()));
    assert_eq!(ben.w.confirmers(&ann.who), [ben.who, cat.who]);
    p.confirm(&mut cat, &ann.who).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat]);
    let mut before = ben.clone();
    // Neither more words with the old key, nor another leave that would undo the removal, nor a new phone that keeps quiet about all.
    let mut one = old.clone();
    p.add(&mut one, "Mole");
    p.say(&mut one, forged(&old, &ben)).unwrap();
    let mut two = old.clone();
    p.act(&mut two, Act::Leave).unwrap();
    let mut three = old.clone();
    p.phone(&mut three).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut one, &mut two, &mut three]);
    assert_eq!(p.who(&ben), "Ben Cat");
    // Only one that takes back every right that they ever gave brings them back, and everybody sees that.
    let mut four = old.only(|e| e.word.by == [0; 8]);
    p.phone(&mut four).unwrap();
    before.meet(&four);
    assert_eq!(p.who(&before), "Ann");
}

#[test]
fn a_stolen_phone_leaves() {
    // Too late: the new phone counts.
    let (mut p, [mut ann, mut ben, _, _]) = People::group();
    let mut thief = ben.clone();
    p.phone(&mut ben).unwrap();
    p.act(&mut thief, Act::Leave).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut thief]);
    assert!(p.who(&ann) == "Ann Ben Cat Dan" && ann.w.to_confirm().is_empty());
    // What is said after such a leave can't be claimed, or the leave would come with it.
    p.act(&mut thief, Act::Name("x".into()));
    assert!(ben.w.unclaimed(&ben.who).is_empty());
    // Before that it counts, and an admin has to add them again.
    let (mut p, [mut ann, mut ben, _, _]) = People::group();
    let mut thief = ben.clone();
    p.act(&mut thief, Act::Leave).unwrap();
    ann.meet(&thief);
    p.confirm(&mut ann, &ben.who).unwrap();
    p.phone(&mut ben).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut thief]);
    assert_eq!(p.who(&ann), "Ann Cat Dan");
    // The thief of the phone of the one who started it can't make an admin who confirms their leave.
    let (mut p, [mut ann, mut ben, _, _]) = People::group();
    let mut thief = ann.clone();
    p.phone(&mut ann).unwrap();
    let mole = p.add(&mut thief, "Mole");
    p.admin(&mut thief, &mole, true).unwrap();
    p.act(&mut thief, Act::Leave).unwrap();
    let mut mole = p.join(&thief, mole.who);
    p.confirm(&mut mole, &ann.who).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut thief, &mut mole]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Dan");
}

#[test]
fn the_last_admin_leaves() {
    let (mut p, mut ann) = People::new(3);
    let ben = p.add(&mut ann, "Ben");
    let cat = p.add(&mut ann, "Cat");
    p.admin(&mut ann, &ben, true).unwrap();
    p.act(&mut ann, Act::Leave).unwrap();
    let mut ben = p.join(&ann, ben.who);
    assert_eq!((p.who(&ben), p.admins(&ben)), ("Ben Cat".into(), "Ben".into()));
    p.act(&mut ben, Act::Leave).unwrap();
    // The group goes on without admins, and nobody can be added.
    let mut cat = p.join(&ben, cat.who);
    assert_eq!((p.who(&cat), p.admins(&cat)), ("Cat".into(), String::new()));
    let card = p.card("Eve");
    assert!(p.act(&mut cat, Act::Add(card)).is_none());
    assert!(p.act(&mut cat, Act::Name("Still ours".into())).is_some());
}

#[test]
fn members_may_add_while_it_is_allowed() {
    let (mut p, [mut ann, _, _, mut dan]) = People::group();
    assert_eq!(ann.w.state.may, may::FIRST);
    p.act(&mut ann, Act::May(may::FIRST | may::ADD)).unwrap();
    dan.meet(&ann);
    assert!(dan.w.state.may(&dan.who, may::ADD));
    let mut late = dan.clone();
    p.add(&mut dan, "Eve");
    ann.meet(&dan);
    p.act(&mut ann, Act::May(may::NAME)).unwrap();
    assert_eq!(ann.w.state.may, may::NAME);
    p.add(&mut late, "Fay");
    all_meet(&mut [&mut ann, &mut dan, &mut late]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Dan Eve");
    p.out(&mut ann, &dan).unwrap();
    assert_eq!(p.who(&ann), "Ann Ben Cat Eve");
}

#[test]
fn only_admins_change_the_name() {
    let (mut p, [mut ann, _, _, mut dan]) = People::group();
    p.act(&mut dan, Act::Name("Ours".into())).unwrap();
    ann.meet(&dan);
    p.act(&mut ann, Act::May(may::WRITE)).unwrap();
    dan.meet(&ann);
    assert!(ann.w.state.name == "Ours" && p.act(&mut dan, Act::Name("Mine".into())).is_none());
    // A forged program says it anyway, a while later.
    let (who, key) = (dan.who, dan.w.state.member(&dan.who).unwrap().key);
    let w = dan.w.say(&who, &p.keys[&key], Kind::Name("Mine".into()), 5000 << 10, &mut |b| p.d.fill(b));
    assert!(w.is_some());
    ann.meet(&dan);
    assert_eq!(ann.w.state.name, "Ours");
}

#[test]
fn an_admin_was_one_up_to_the_number_that_is_said() {
    let (mut p, [mut ann, ben, _, dan]) = People::group();
    assert!(ann.w.was_admin(&ben.who, 0, 99, 1 << 30) && !ann.w.was_admin(&dan.who, 0, 1, 1 << 30));
    assert!(!ann.w.was_admin(&ben.who, 0, 1, 2));
    p.admin(&mut ann, &ben, false).unwrap();
    assert!(ann.w.was_admin(&ben.who, 0, 10, 1 << 30) && !ann.w.was_admin(&ben.who, 0, 11, 1 << 30));
    p.admin(&mut ann, &ben, true).unwrap();
    assert!(ann.w.was_admin(&ben.who, 0, 11, 1 << 30));
}

#[test]
fn nobody_brings_somebody_in_with_another_key() {
    let (mut p, [ann, mut ben, _, dan]) = People::group();
    let mut card = ann.w.card(&dan.who).unwrap().clone();
    let mine = p.pair();
    card.key = mine.point;
    card.signature = mine.sign(&card.hash(&p.group), &mut |b| p.d.fill(b));
    assert!(card.holds(&p.group) && card.id() != dan.who);
    // A card for another group, and one that somebody changed.
    let other =
        Card::new(&[9; 32], (mine.point, [0; 32]), &mine, "chat/group/x", "x", mine.point, &mut |b| p.d.fill(b));
    assert!(p.act(&mut ben, Act::Add(other)).is_none());
    card.name = "Another".into();
    assert!(p.act(&mut ben, Act::Add(card)).is_none());
}

#[test]
fn storms_of_before() {
    // Two sides, one of which doesn't know a new phone.
    let (mut p, [mut ann, mut ben, mut cat, mut dan]) = People::group();
    p.phone(&mut dan).unwrap();
    p.act(&mut dan, Act::Name("From Dan".into())).unwrap();
    let eve = p.add(&mut cat, "Eve");
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut dan]);
    assert!(ann.members().contains(&eve.who) && ann.w.state.name == "From Dan");
    assert_eq!(ann.w.state.member(&dan.who).unwrap().generation, 1);
    // A new phone that is let in by somebody with old notes, and says what it said before that.
    let old = cat.clone();
    p.add(&mut ben, "Fay");
    ann.meet(&ben);
    let mut new = p.join(&old, ben.who);
    p.phone(&mut new).unwrap();
    all_meet(&mut [&mut ann, &mut new]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Dan Eve");
    p.act(&mut new, Act::Keep).unwrap();
    all_meet(&mut [&mut ann, &mut new]);
    assert_eq!(p.who(&ann), "Ann Ben Cat Dan Eve Fay");
}

#[test]
fn a_word_says_what_it_says() {
    let (mut p, [mut ann, mut ben, mut cat, mut dan]) = People::group();
    p.act(&mut ann, Act::May(may::ALL)).unwrap();
    p.act(&mut ann, Act::May(may::FIRST)).unwrap();
    p.act(&mut ann, Act::About("About us".into())).unwrap();
    p.act(&mut ann, Act::Picture(vec![7; 3000])).unwrap();
    p.act(&mut ann, Act::Picture(vec![8; 3000])).unwrap();
    p.act(&mut ann, Act::Gone(3600)).unwrap();
    p.act(&mut ann, Act::Link(Some([5; 32]))).unwrap();
    p.phone(&mut ben).unwrap();
    p.act(&mut ben, Act::Keep).unwrap();
    p.admin(&mut ann, &cat, false).unwrap();
    p.out(&mut ann, &cat).unwrap();
    p.act(&mut dan, Act::Leave).unwrap();
    ann.meet(&dan);
    p.confirm(&mut ann, &dan.who).unwrap();
    all_meet(&mut [&mut ann, &mut ben, &mut cat, &mut dan]);
    let again = |w: &Words| {
        let mut b = Writer::default();
        w.tell(&mut b);
        b.0
    };
    // Word by word, and all in a row, with every signature checked.
    let mut one = Words::from(ann.w.all[0].word.clone()).unwrap();
    for e in &ann.w.all[1..] {
        let mut b = Writer::default();
        e.word.write(&mut b);
        let w = Word::read(&mut Reader(&b.0)).unwrap();
        assert_eq!((&w, w.id()), (&e.word, e.id));
        assert_eq!(one.take(w.clone()), Taken::New);
        assert_eq!(one.take(w), Taken::Known);
        // One wrong bit anywhere, and it is another word, which nobody has signed.
        for _ in 0..40 {
            let mut x = b.0.clone();
            let i = p.d.below(x.len());
            x[i] ^= 1 << p.d.below(8);
            if let Some(w) = Word::read(&mut Reader(&x)).filter(|w| w != &e.word) {
                assert!(matches!(one.clone().take(w), Taken::Bad | Taken::Waits(_) | Taken::Known));
            }
        }
    }
    assert_eq!(same(&one), same(&ann.w));
    let told = Words::told(&mut Reader(&again(&ann.w))).unwrap();
    let rows = ann.w.all.iter().filter(|e| matches!(e.word.kind, Kind::Phone { .. })).count();
    // The first picture isn't told any more.
    assert!(
        same(&told) == same(&ann.w)
            && told.head() == ann.w.head()
            && again(&ann.w).len() < 3000 + 4000 + rows * ROW_MOST
    );
    assert_eq!(told.state().picture, vec![8; 3000]);
    let notes: Vec<Vec<u8>> = (0..).map_while(|n| ann.w.note(n)).collect();
    assert_eq!(same(&Words::open(notes.iter().map(|n| &n[..])).unwrap()), same(&ann.w));
    // Somebody who is out hears why, and nothing that came after that.
    let after = p.add(&mut ann, "Eve");
    let mut b = Writer::default();
    ann.w.tell_out(&cat.who, &mut b).unwrap();
    let told = Words::told(&mut Reader(&b.0)).unwrap();
    assert!(told.state().member(&cat.who).is_none() && !told.heard_of(&after.who));
    assert!(ann.w.tell_out(&ben.who, &mut Writer::default()).is_none());
}

#[test]
fn what_nobody_needs_is_thrown_away() {
    let (mut p, [mut ann, ben, cat, mut dan]) = People::group();
    p.act(&mut ann, Act::Picture(vec![7; 3000])).unwrap();
    p.act(&mut ann, Act::Picture(vec![8; 3000])).unwrap();
    p.act(&mut dan, Act::Name("Dan said something".into())).unwrap();
    ann.meet(&dan);
    for x in [&cat, &dan, &ben] {
        p.out(&mut ann, x).unwrap();
    }
    let whole = ann.clone();
    let size = |x: &Words| (0..).map_while(|n| x.note(n)).map(|n| n.len()).sum::<usize>();
    let before = size(&ann.w);
    ann.w.shed(1 << 40);
    // One picture, and the cards of Ben and Cat. Dan said something, and whoever comes later has to be able to check that.
    assert!(before - size(&ann.w) > 3000 + 2 * 120);
    assert_eq!((ann.w.head(), &ann.w.state.members), (whole.w.head(), &whole.w.state.members));
    assert!(ann.w.wants().is_empty() && ann.w.key_of(&cat.who, 0).is_none() && ann.w.key_of(&dan.who, 0).is_some());
    let mut b = Writer::default();
    ann.w.tell(&mut b);
    let mut new = Words::told(&mut Reader(&b.0)).unwrap();
    assert_eq!(new.state().members, whole.w.state.members);
    // Whoever has the rest gives it back.
    let cards = whole.w.all.iter().filter(|e| e.word.kind.is_bare() || matches!(e.word.kind, Kind::Add { .. }));
    assert_eq!(new.take_all(cards.map(|e| e.word.clone()).collect()).0.len(), 2);
    assert!(new.key_of(&cat.who, 0).is_some());
}

#[test]
fn what_somebody_lacks_is_found() {
    let (mut p, [mut ann, mut ben, ..]) = People::group();
    let theirs = ben.w.tips();
    assert!(ann.w.unknown_to(&theirs.iter().map(short).collect::<Vec<_>>()).is_empty());
    let new: Vec<Cid> = (0..5).map(|i| p.act(&mut ann, Act::Name(format!("{i}"))).unwrap().id()).collect();
    assert_eq!(ann.w.unknown_to(&theirs.iter().map(short).collect::<Vec<_>>()), new);
    // Only one of them came, and it names what it came after.
    let mut some = ben.clone();
    some.w.take(ann.w.word(&new[0]).unwrap().clone());
    let w = p.act(&mut some, Act::Leave).unwrap();
    ben.w.take(w.clone());
    assert_eq!(ben.w.wants(), [short(&new[0])]);
    // The row before the last ones is known to both, although each has something that the other one lacks.
    let known: Vec<Short> = ben.w.tips().iter().map(short).chain(ben.w.back()).collect();
    assert_eq!(ann.w.unknown_to(&known), new);
}

// ---- every small case -----------------------------------------------------------------------------------

/// What anybody might do, also with a forged program.
#[derive(Clone, Copy, Debug)]
enum Do {
    Add,
    Admin(usize),
    Out(usize),
    Take(usize),
    Force(usize),
    Leave,
    Open,
    Confirm(usize),
    Phone,
    Keep,
}

struct Every {
    p: People,
    base: Phone,
    ids: Vec<Mid>,
    eve: Card,
    seen: HashMap<Vec<Cid>, Phone>,
}

impl Every {
    fn new() -> Every {
        let (mut p, [mut ann, mut ben, cat, dan]) = People::group();
        // Cat is an admin by Ben and not by Ann.
        p.admin(&mut ann, &cat, false).unwrap();
        ben.meet(&ann);
        p.admin(&mut ben, &cat, true).unwrap();
        let eve = p.card("Eve");
        let ids = vec![ann.who, ben.who, cat.who, dan.who, eve.id()];
        Every { p, base: ben, ids, eve, seen: HashMap::new() }
    }

    fn with(&mut self, some: &[Word]) -> Phone {
        let mut k: Vec<Cid> = some.iter().map(Word::id).collect();
        k.sort();
        if let Some(p) = self.seen.get(&k) {
            return p.clone();
        }
        let mut p = self.base.clone();
        p.hear(some);
        if self.seen.len() > 20_000 {
            self.seen.clear();
        }
        self.seen.insert(k, p.clone());
        p
    }

    fn act(&mut self, mut at: Phone, who: usize, a: Do) -> Option<Word> {
        at.who = self.ids[who];
        at.w.state.member(&at.who)?;
        let id = |i: usize| self.ids[i];
        let act = match a {
            Do::Add => Act::Add(self.eve.clone()),
            Do::Admin(i) => Act::Admin { who: id(i), on: true },
            Do::Take(i) => Act::Admin { who: id(i), on: false },
            Do::Out(i) => Act::Remove(id(i)),
            Do::Leave => Act::Leave,
            Do::Open => Act::May(at.w.state.may ^ may::ADD),
            Do::Keep => Act::Keep,
            Do::Phone => return self.p.phone(&mut at),
            Do::Confirm(i) => return self.p.confirm(&mut at, &id(i)),
            Do::Force(i) => {
                let card = at.w.brings(&id(i), 0).filter(|_| i != who && at.w.state.is_admin(&at.who))?;
                return self.p.say(&mut at, Kind::Out { card, keeps: vec![], leave: None, upto: vec![] });
            }
        };
        // Each case is one word more.
        self.p.acts(&mut at, act).filter(|all| all.len() == 1)?.pop()
    }

    /// Whatever can be said with any part of the news, one word more for each.
    fn grow(&mut self, news: &[Word]) -> Vec<Vec<Word>> {
        let mut acts = vec![Do::Add, Do::Leave, Do::Open, Do::Phone, Do::Keep];
        (0..5).for_each(|i| acts.extend([Do::Admin(i), Do::Out(i), Do::Take(i), Do::Force(i), Do::Confirm(i)]));
        let mut out = vec![];
        let mut had: HashSet<Vec<u8>> = HashSet::new();
        for part in 0..1u32 << news.len() {
            let some: Vec<Word> = (0..news.len()).filter(|i| part >> i & 1 == 1).map(|i| news[i].clone()).collect();
            let at = self.with(&some);
            if !at.waits.is_empty() {
                continue;
            }
            for who in 0..5 {
                for a in &acts {
                    let Some(w) = self.act(at.clone(), who, *a) else { continue };
                    // Keys and salts are drawn, so the same new phone comes only once for what it knew.
                    let new = match &w.kind {
                        Kind::Phone { .. } => [&[who as u8, part as u8][..], b"phone"].concat(),
                        _ => w.id().to_vec(),
                    };
                    if had.insert(new) {
                        out.push(news.iter().cloned().chain([w]).collect());
                    }
                }
            }
        }
        out
    }

    /// In every order the same comes out.
    fn orders(&self, news: &[Word]) {
        let mut want = None;
        let mut at: Vec<usize> = (0..news.len()).collect();
        permute(&mut at, 0, &mut |o| {
            let mut p = self.base.clone();
            o.iter().for_each(|i| p.hear([&news[*i], &news[*i]]));
            assert!(p.waits.is_empty(), "something waits forever");
            let s = (same(&p.w), p.w.head());
            assert_eq!(
                want.get_or_insert_with(|| s.clone()),
                &s,
                "{:?}",
                news.iter().map(|w| &w.kind).collect::<Vec<_>>()
            );
        });
    }

    /// What the last word may not have done.
    fn quiet(&mut self, news: &[Word]) {
        let (w, old) = news.split_last().unwrap();
        let (a, b) = (self.with(old), self.with(news));
        let confirms = matches!(&w.kind, Kind::Out { leave: Some(_), .. });
        if firm(&a.w, &w.by) && !confirms {
            assert_eq!(seen_of(&a.w), seen_of(&b.w), "somebody who is out changed the list: {w:?}");
        }
        let inside = |p: &Phone, m: &Mid| p.w.state.member(m).is_some();
        if inside(&b, &w.by) && !inside(&a, &w.by) {
            assert!(matches!(w.kind, Kind::Phone { .. }), "somebody came back alone: {w:?}");
        }
        // Nobody changes anything about an admin above them.
        let high = |p: &Phone, m: &Mid| p.w.view.ranks.get(m).cloned().unwrap_or((99, vec![]));
        let best = high(&a, &w.by).min(high(&b, &w.by));
        for (m, r) in &a.w.view.rights {
            let theirs = confirms && b.w.about(&w.id()) == Some(*m);
            if *m != w.by && !theirs && r.0 < best {
                assert_eq!(b.w.view.rights.get(m).map(|x| &x.0), Some(&r.0), "somebody above was changed: {w:?}");
            }
        }
        // The one who started it is in it until they leave.
        let ann = self.ids[0];
        assert!(inside(&b, &ann) || news.iter().any(|w| w.by == ann && matches!(w.kind, Kind::Leave { .. })));
    }
}

fn permute(l: &mut Vec<usize>, k: usize, f: &mut impl FnMut(&[usize])) {
    if k + 1 >= l.len() {
        return f(l);
    }
    for i in k..l.len() {
        l.swap(k, i);
        permute(l, k + 1, f);
        l.swap(k, i);
    }
}

/// Who is in it with which key and right, and what the group is called.
fn seen_of(w: &Words) -> (Vec<(Mid, Point)>, Vec<Mid>, String) {
    (w.state.members.iter().map(|m| (m.id, m.key)).collect(), w.state.admins.clone(), w.state.name.clone())
}

/// Whether somebody is out by one above them, or by a leave that was confirmed by an admin whose right doesn't come from them.
fn firm(w: &Words, m: &Mid) -> bool {
    let free = |i: usize| {
        let mut at = w.all[i].right;
        while let Some(g) = at {
            if w.all[g].word.by == *m {
                return false;
            }
            at = w.all[g].right;
        }
        true
    };
    let best = w.view.ranks.get(m);
    let by = |i: &usize| {
        let e = &w.all[*i];
        let above = best.is_none_or(|b| w.view.given[&e.right.unwrap()] < *b);
        above || (matches!(e.word.kind, Kind::Out { leave: Some(_), .. }) && free(*i))
    };
    w.state.member(m).is_none() && w.view.outs.get(m).is_some_and(|o| o.iter().any(by))
}

/// PART and PARTS split the largest ones, and N is how many words are said.
#[test]
fn every_small_case_in_every_order() {
    let of = |k: &str, d: usize| std::env::var(k).ok().and_then(|x| x.parse().ok()).unwrap_or(d);
    let (n, part, parts) = (of("N", 2), of("PART", 0), of("PARTS", 1));
    let mut e = Every::new();
    let mut worlds: Vec<Vec<Word>> = vec![vec![]];
    let mut count = 0;
    for step in 0..n {
        let (last, mut next, mut had) = (step + 1 == n, vec![], HashSet::new());
        for (i, w) in worlds.iter().enumerate() {
            if last && i % parts != part {
                continue;
            }
            for g in e.grow(w) {
                let mut k: Vec<Cid> = g.iter().map(Word::id).collect();
                k.sort();
                if had.insert(k) {
                    e.quiet(&g);
                    if last {
                        count += 1;
                        e.orders(&g);
                    } else {
                        next.push(g);
                    }
                }
            }
        }
        worlds = next;
    }
    println!("{count} cases with {n} words, part {part} of {parts}");
    assert!(count > 50);
}

// ---- long histories -------------------------------------------------------------------------------------

struct Many {
    p: People,
    phones: BTreeMap<Mid, Phone>,
    all: Vec<Word>,
    way: Vec<(Mid, Mid, Word)>,
    sides: Option<HashMap<Mid, bool>>,
    copies: HashMap<Mid, Vec<Phone>>,
    /// Phones that somebody bad has, with what they knew.
    bad: BTreeMap<Mid, (Phone, Point)>,
    confirms: bool,
}

impl Many {
    fn new(seed: u64) -> Many {
        let (p, ann) = People::new(seed);
        let all = ann.all();
        let phones = [(ann.who, ann)].into();
        let (way, copies, bad) = Default::default();
        Many { p, phones, all, way, sides: None, copies, bad, confirms: true }
    }

    fn send(&mut self, by: Mid, w: Option<Word>) -> bool {
        let Some(w) = w else { return false };
        self.all.push(w.clone());
        self.way.extend(self.phones.keys().filter(|m| **m != by).map(|m| (by, *m, w.clone())));
        true
    }

    fn split(&self, a: &Mid, b: &Mid) -> bool {
        self.sides.as_ref().is_some_and(|s| s.get(a) != s.get(b))
    }

    fn news(&mut self, n: usize) {
        for _ in 0..n.min(self.way.len()) {
            let i = self.p.d.below(self.way.len());
            let (from, to, w) = self.way[i].clone();
            if self.split(&from, &to) {
                continue;
            }
            if self.p.d.chance(90) {
                self.way.swap_remove(i);
            }
            self.phones.get_mut(&to).unwrap().hear([&w]);
        }
    }

    fn any(&mut self) -> Mid {
        let i = self.p.d.below(self.phones.len());
        *self.phones.keys().nth(i).unwrap()
    }

    fn step(&mut self) {
        let n = [0, 3, 10, 60][self.p.d.below(4)];
        self.news(n);
        let (a, b) = (self.any(), self.any());
        if self.p.d.chance(30) && a != b && !self.split(&a, &b) {
            let (x, y) = (self.phones[&a].all(), self.phones[&b].all());
            self.phones.get_mut(&a).unwrap().hear(&y);
            self.phones.get_mut(&b).unwrap().hear(&x);
        }
        if self.p.d.chance(2) {
            let d = &mut self.p.d;
            let new = self.phones.keys().map(|m| (*m, d.chance(50))).collect();
            self.sides = if self.sides.is_some() { None } else { Some(new) };
        }
        let (who, other) = (self.any(), self.any());
        let mut p = self.phones[&who].clone();
        if p.w.state.is_admin(&who) && self.confirms {
            for (m, ..) in p.w.to_confirm() {
                let w = self.p.confirm(&mut p, &m);
                self.send(who, w);
            }
        }
        if self.p.d.chance(10) {
            self.copies.entry(who).or_default().push(p.clone());
        }
        if self.bad.contains_key(&who) && self.p.d.chance(50) {
            return self.forge(who, other);
        }
        let (few, r) = (p.w.state.members.len() < 6, self.p.d.below(100));
        let w = match r {
            0..30 => {
                let name = format!("p{}", self.phones.len());
                let card = self.p.card(&name);
                let (m, w) = (card.id(), self.p.act(&mut p, Act::Add(card)));
                if w.is_some() {
                    let new = self.p.join(&p, m);
                    self.phones.insert(m, new);
                }
                w
            }
            30..45 => self.p.act(&mut p, Act::Admin { who: other, on: true }),
            45..58 if !few => self.cut(&mut p, other, Act::Remove(other)),
            58..66 => self.cut(&mut p, other, Act::Admin { who: other, on: false }),
            66..69 if !few => self.p.act(&mut p, Act::Leave),
            69..73 => {
                let d = &mut self.p.d;
                p = self.copies.get(&who).map_or(p, |c| c[d.below(c.len())].clone());
                None
            }
            73..77 if p.w.state.member(&who).is_some() => {
                // Whoever answers may have old notes.
                let key = p.w.state.member(&who).unwrap().key;
                let old = std::mem::replace(&mut p, self.p.join(&self.phones[&other], who));
                let w = self.p.phone(&mut p);
                if w.is_none() {
                    p = old;
                } else {
                    self.copies.remove(&who);
                    if self.p.d.chance(30) {
                        self.bad.insert(who, (old, key));
                    }
                }
                w
            }
            77..79 => {
                let new = p.w.state.may ^ may::ADD;
                let mut all = self.p.acts(&mut p, Act::May(new)).unwrap_or_default();
                let last = all.pop();
                all.into_iter().for_each(|w| _ = self.send(who, Some(w)));
                last
            }
            79..85 => {
                let name = format!("named {}", self.all.len());
                self.p.act(&mut p, Act::Name(name))
            }
            85..88 => self.p.act(&mut p, Act::Keep).filter(|_| r == 85),
            _ => None,
        };
        // One that wasn't sent isn't known either.
        if w.is_some() || (69..73).contains(&r) {
            self.phones.insert(who, p);
        }
        self.send(who, w);
    }

    fn cut(&mut self, p: &mut Phone, m: Mid, a: Act) -> Option<Word> {
        let key = p.w.state.member(&m)?.key;
        let w = self.p.act(p, a)?;
        if self.p.d.chance(50) {
            let theirs = self.phones[&m].clone();
            self.bad.entry(m).or_insert((theirs, key));
        }
        Some(w)
    }

    /// Something that a program says which doesn't keep to the rule.
    fn forge(&mut self, who: Mid, other: Mid) {
        let (mut p, key) = self.bad[&who].clone();
        let d = &mut self.p.d;
        if d.chance(30) {
            p.hear(&self.phones[&who].all());
        }
        let r = if d.chance(50) { d.below(100) } else { 99 };
        let w = self.lie(&mut p, &key, other, r);
        if w.is_some() {
            self.bad.insert(who, (p, key));
            self.send(who, w);
        }
    }

    fn lie(&mut self, p: &mut Phone, key: &Point, other: Mid, r: usize) -> Option<Word> {
        if p.w.state.member(&p.who)?.key != *key {
            return None;
        }
        let card = p.w.brings(&other, 0).filter(|_| other != p.who && p.w.state.is_admin(&p.who));
        let (keeps, upto) = (vec![], vec![]);
        match r {
            0..30 => self.p.say(p, Kind::Out { card: card?, keeps, leave: None, upto }),
            30..50 => self.p.say(p, Kind::Take { card: card?, keeps, upto }),
            50..70 => {
                let card = self.p.card("mole");
                let m = card.id();
                let w = self.p.act(p, Act::Add(card))?;
                let new = self.p.join(p, m);
                self.phones.insert(m, new);
                Some(w)
            }
            70..85 => self.p.act(p, Act::Admin { who: other, on: true }),
            85..90 => self.p.act(p, Act::Leave),
            _ => self.p.act(p, Act::Name("a lie".into())),
        }
    }

    /// Everybody hears all of it, and has the same. Whoever is out for good can sign what they like with any old notes.
    fn end(&mut self) -> usize {
        let mut want = None;
        for p in self.phones.values_mut() {
            p.hear(&self.all);
            assert!(p.waits.is_empty());
            let s = (same(&p.w), p.w.head());
            assert_eq!(want.get_or_insert_with(|| s.clone()), &s, "two phones differ");
        }
        let one = self.phones.values().next().unwrap().clone();
        let mut l = self.all.clone();
        for _ in 0..4 {
            self.p.d.shuffle(&mut l);
            let mut p = one.only(|_| false);
            let k = self.p.d.below(l.len());
            p.hear(&l[..k]);
            p.hear(&l);
            assert_eq!((same(&p.w), p.w.head()), want.clone().unwrap());
        }
        let notes: Vec<Vec<u8>> = (0..).map_while(|n| one.w.note(n)).collect();
        let open = Words::open(notes.iter().map(|n| &n[..])).unwrap();
        assert_eq!((same(&open), open.head()), want.unwrap());
        let mut tried = 0;
        let out: Vec<Mid> = self.phones.keys().filter(|m| firm(&one.w, m)).copied().collect();
        for m in out {
            for k in 0..60 {
                // Old notes as they were at some moment, or any part of all words.
                let part = self.p.d.below(100) as u64;
                let upto = self.p.d.below(one.w.len());
                let old = |i: usize, d: &mut Dice| if k % 2 == 0 { i <= upto } else { d.chance(part) };
                let some: HashSet<Cid> =
                    one.w.line().enumerate().filter(|(i, _)| old(*i, &mut self.p.d)).map(|x| *x.1).collect();
                let mut p = one.only(|e| some.contains(&e.id));
                p.who = m;
                let Some(key) = p.w.state.member(&m).map(|x| x.key) else { continue };
                let (other, r) = (self.any(), self.p.d.below(110));
                let w = if r >= 100 { self.p.phone(&mut p) } else { self.lie(&mut p, &key, other, r) };
                let Some(w) = w else { continue };
                tried += 1;
                let mut x = one.clone();
                x.hear([&w]);
                assert_eq!(seen_of(&x.w), seen_of(&one.w), "somebody who is out changed the list: {w:?}");
            }
        }
        tried
    }
}

/// SEED is the first one, TIMES how many, and STEPS how long each is.
#[test]
fn long_histories_end_the_same_for_all() {
    let of = |k: &str, d: u64| std::env::var(k).ok().and_then(|x| x.parse().ok()).unwrap_or(d);
    let (seed, times, steps) = (of("SEED", 1), of("TIMES", 40), of("STEPS", 200));
    let (mut words, mut tried, mut most) = (0, 0, 0);
    for s in seed..seed + times {
        let run = std::panic::catch_unwind(|| {
            let mut m = Many::new(s);
            (0..steps).for_each(|_| m.step());
            (m.all.len(), m.end())
        });
        let (n, t) = run.unwrap_or_else(|_| panic!("seed {s}"));
        (words, tried, most) = (words + n, tried + t, most.max(n));
    }
    println!("{times} histories, {words} words, at most {most}, {tried} by people who are out changed nothing");
    assert!(tried > 5 * times as usize);
}

/// If one thing happens after another, the list is what plain counting gives.
#[test]
fn in_quiet_times_it_is_plain_counting() {
    for seed in 1..=30 {
        let (mut p, mut at) = People::new(seed);
        let ann = at.who;
        // How deep each admin is, by whom, and in which order.
        let (mut members, mut admins): (Vec<Mid>, Vec<Mid>) = (vec![ann], vec![ann]);
        let mut made: HashMap<Mid, Mid> = HashMap::new();
        for _ in 0..80 {
            if members.is_empty() {
                break;
            }
            let (who, other) = (members[p.d.below(members.len())], members[p.d.below(members.len())]);
            at.who = who;
            let above = |a: &Mid, b: &Mid| {
                admins.contains(a)
                    && admins.iter().position(|x| x == a) < admins.iter().position(|x| x == b).or(Some(99))
            };
            let (up, is, theirs) = (above(&who, &other), admins.contains(&who), admins.contains(&other));
            match p.d.below(if members.len() > 3 { 7 } else { 3 }) {
                0 | 1 => {
                    let c = p.card("x");
                    let m = c.id();
                    assert_eq!(p.act(&mut at, Act::Add(c)).is_some(), is);
                    members.extend(is.then_some(m));
                }
                2 => {
                    let good = is && !theirs;
                    assert_eq!(p.act(&mut at, Act::Admin { who: other, on: true }).is_some(), good);
                    if good {
                        made.insert(other, who);
                        admins = at.w.state.admins.clone();
                    }
                }
                3 | 4 => {
                    let good = up && who != other;
                    assert_eq!(p.act(&mut at, Act::Remove(other)).is_some(), good);
                    if good {
                        members.retain(|m| *m != other);
                        admins.retain(|m| *m != other);
                    }
                }
                5 => {
                    let good = up && theirs && who != other;
                    assert_eq!(p.act(&mut at, Act::Admin { who: other, on: false }).is_some(), good);
                    if good {
                        admins.retain(|m| *m != other);
                    }
                }
                _ => {
                    p.act(&mut at, Act::Leave).unwrap();
                    members.retain(|m| *m != who);
                    admins.retain(|m| *m != who);
                }
            }
            let mut there: Vec<Mid> = at.members().into_iter().collect();
            there.sort();
            members.sort();
            assert_eq!((&there, &at.w.state.admins), (&members, &admins), "seed {seed}");
        }
    }
}

/// Each part of the rule is needed: without it one of the tests above fails.
#[test]
fn every_part_of_the_rule_is_needed() {
    std::panic::set_hook(Box::new(|i| {
        if !std::thread::current().name().is_some_and(|n| n.contains("needed")) {
            eprintln!("{i}");
        }
    }));
    let fails = |part: u8, f: fn()| {
        WITHOUT.with(|w| w.set(part));
        let r = std::panic::catch_unwind(f).is_err();
        WITHOUT.with(|w| w.set(0));
        r
    };
    assert!(fails(1, admins_remove_each_other) || fails(1, a_circle_is_cut_at_the_top));
    assert!(fails(2, whoever_was_removed_can_date_back_what_they_like));
    assert!(fails(4, the_one_who_started_it_leaves));
    assert!(!fails(0, the_one_who_started_it_leaves));
    let _ = std::panic::take_hook();
}

/// How long it takes on this machine. It says nothing about a phone.
#[test]
#[ignore = "only for measuring"]
fn how_long_a_thousand_take() {
    let (mut p, mut ann) = People::new(1);
    let mut new = vec![];
    for i in 0..999 {
        match i % 10 {
            0..4 => new.push(p.add(&mut ann, "Someone")),
            4..7 => {
                let k = p.d.below(new.len());
                let who = new.swap_remove(k);
                p.out(&mut ann, &who).unwrap();
            }
            7 => _ = p.phone(&mut ann).unwrap(),
            _ => _ = p.act(&mut ann, Act::Name(format!("{i}"))).unwrap(),
        }
        if ann.w.state.members.len() > 45 {
            let who = new.remove(0);
            p.out(&mut ann, &who).unwrap();
        }
    }
    let mut b = Writer::default();
    ann.w.tell(&mut b);
    let notes: Vec<Vec<u8>> = (0..).map_while(|n| ann.w.note(n)).collect();
    let now = std::time::Instant::now();
    let told = Words::told(&mut Reader(&b.0)).unwrap();
    let all = now.elapsed();
    let now = std::time::Instant::now();
    Words::open(notes.iter().map(|n| &n[..])).unwrap();
    let open = now.elapsed();
    let now = std::time::Instant::now();
    ann.w.settle();
    let list = now.elapsed();
    let mut one = ann.clone();
    one.w.shed(1 << 40);
    let mut c = Writer::default();
    one.w.tell(&mut c);
    println!("{} words in {} bytes, {} without old cards", told.len(), b.0.len(), c.0.len());
    println!("all signatures {all:?}, from our own notes {open:?}, only the list {list:?}");
}
