use super::super::list::{tests::Dice, Why as Out};
use super::super::row::Row;
use super::*;
use crate::rows::{quick, Both};

/// As the host names them: the day and then the number, which goes on over the days here.
fn place(time: u64, number: u64) -> Place {
    (time / DAY) << 30 | number
}

/// What goes wrong, in percent.
#[derive(Clone, Copy, Default)]
struct Trouble {
    /// The host says it has a block, and it is gone.
    lose: u64,
    /// Nobody knows whether it was stored.
    doubt: u64,
    /// The host never shows it to somebody.
    hide: u64,
    crash: u64,
    /// A phone does nothing this time.
    sleep: u64,
    /// Old notes are put back.
    back: u64,
    /// Somebody changes the group.
    change: u64,
    write: u64,
    /// Somebody gets a new phone, in a tenth of a percent.
    phone: u64,
    /// The host shows an old block once more, at a new place.
    again: u64,
    /// The host changes a block.
    bend: u64,
}

type View = BTreeMap<(u64, Id), (Spot, String)>;

struct Somebody {
    /// Who they are in the group, and who they were before they were out.
    ids: Vec<Mid>,
    owner: Pair,
    key: Pair,
    context: String,
    group: Option<Group>,
    /// The box key they made for their card.
    waiting: Option<(Card, [u8; 32])>,
    view: View,
    read: usize,
    pending: Option<(Tag, Vec<u8>)>,
    notes: BTreeMap<String, Vec<u8>>,
    kept: (View, usize),
    older: Option<(BTreeMap<String, Vec<u8>>, View, usize)>,
    hidden: HashSet<usize>,
    /// Asleep until then.
    until: u64,
    joined: u64,
    /// When old notes were put back the last time.
    back: u64,
    /// What the address book at the host knows.
    book: Option<(Cid, Key, Mid)>,
    booked: u64,
    /// They tapped to leave while there was no connection.
    leaves: bool,
    /// What still has to get to the host after they left.
    last: Vec<(Tag, Vec<u8>)>,
    /// At the door, with the secret of the box key.
    caller: Option<(Caller, [u8; 32])>,
    /// What there was before they knocked.
    old: Option<Box<Group>>,
    generation: u32,
    row: Option<Both>,
    /// Since when they have this phone, and since when they were back after a long time.
    phone: u64,
    returned: u64,
    /// When somebody last told them at a door how the group is.
    told: u64,
    /// Whose removal doesn't count any more, and by whom it was.
    again: Vec<(Mid, Mid)>,
}

struct World {
    d: Dice,
    now: u64,
    lane: Vec<Vec<u8>>,
    /// When each block came. The host keeps them for 30 days.
    times: Vec<u64>,
    all: Vec<Somebody>,
    /// For each text: when it was written, by whom, and who was gone and who was there by then in the eyes of the writer.
    texts: BTreeMap<String, (u64, usize, Vec<Mid>, Vec<Mid>)>,
    /// When somebody was in a list for the first time.
    added: HashMap<Mid, u64>,
    /// When somebody else had it first.
    came: BTreeMap<String, u64>,
    twins: usize,
    /// Whoever has an altered app. What becomes of their own is not looked at.
    liar: Option<usize>,
    /// For what was drawn for each text: which one it is.
    drawn: HashMap<[u8; 8], String>,
    /// For each text: which phone of everybody it was for.
    phones: HashMap<String, Vec<(Mid, u32)>>,
    /// Somebody with keys who shouldn't be able to read any more.
    spy: Option<Spy>,
    /// Who doesn't have what because the one who let them back in didn't have it.
    unheard: std::cell::RefCell<std::collections::BTreeSet<(usize, String)>>,
}

/// Keeps every key that a phone ever had, and reads whatever they open.
#[derive(Default)]
struct Spy {
    who: Mid,
    generation: u32,
    keys: BTreeMap<Eid, Vec<Row>>,
    read: usize,
    /// Every record that could be opened: where it stands, and what its writer drew for it.
    saw: Vec<(Spot, [u8; 8])>,
    /// How often somebody asked for a comparison.
    asks: usize,
}

impl Spy {
    fn look(&mut self, g: &Group, lane: &[Vec<u8>]) {
        for e in &g.epochs {
            self.keys.entry(e.id).or_insert_with(|| e.rows.clone());
        }
        for b in &lane[self.read..] {
            for row in self.keys.values_mut().flatten() {
                let Some((_, n)) = row.tags(AHEAD).into_iter().find(|t| t.0 == b[..16]) else { continue };
                let Some(plain) = row.open(n, b) else { continue };
                row.used(n, BEHIND);
                for f in read_frames(&plain) {
                    match f {
                        Frame::Sums { .. } => self.asks += 1,
                        Frame::First(p)
                            if p.front.spot.no > 0
                                && !matches!(p.whole(), Some(s) if matches!(s.body, Body::Hash(..))) =>
                        {
                            self.saw.push((p.front.spot, p.front.nonce));
                        }
                        _ => {}
                    }
                }
            }
        }
        self.read = lane.len();
    }
}

impl Somebody {
    fn id(&self) -> Mid {
        self.ids.last().copied().unwrap_or_default()
    }

    fn was(&self, m: &Mid) -> bool {
        self.ids.contains(m)
    }

    fn save(&mut self) {
        for (k, v) in self.group.as_mut().map(Group::changes).unwrap_or_default() {
            match v {
                Some(v) => drop(self.notes.insert(k, v)),
                None => drop(self.notes.remove(&k)),
            }
        }
        self.kept = (self.view.clone(), self.read);
    }

    fn wake(&mut self, now: u64) {
        (self.view, self.read) = self.kept.clone();
        self.pending = None;
        self.group = self.notes.contains_key("main").then(|| Group::open(&self.notes, now).expect("its own notes"));
    }

    /// Does what follows from what was read. The conversation of the real program does more with it.
    fn apply(&mut self) -> usize {
        let Some(g) = &mut self.group else { return 0 };
        let mut twins = 0;
        for x in g.done() {
            match x {
                Do::Said { front, body: None, .. } => {
                    if std::env::var("TELL").is_ok() {
                        println!("a stub of {:?} for {:?}", front.spot, &self.owner.point[..2]);
                    }
                }
                // One that only fills a number.
                Do::Said { body: Some(b), .. } if b == [0] => {}
                Do::Said { front, id, body: Some(b), twin, .. } => {
                    twins += usize::from(twin);
                    let text = String::from_utf8(b).unwrap();
                    self.view.insert((front.clock, id), (front.spot, text));
                }
                Do::Undo { by, generation, from } => {
                    self.view.retain(|_, (s, _)| (s.by, s.generation) != (by, generation) || s.no < from);
                }
                Do::Again { who, by } => self.again.push((who, by)),
                _ => {}
            }
        }
        twins
    }
}

impl World {
    fn new(seed: u64, n: usize, more: usize) -> World {
        let mut d = Dice(seed);
        let now = 1_800_000_000;
        let mut all: Vec<Somebody> = (0..n + more)
            .map(|i| Somebody {
                ids: vec![],
                leaves: false,
                last: vec![],
                owner: Pair::new(&mut |b| d.fill(b)),
                key: Pair::new(&mut |b| d.fill(b)),
                context: format!("chat/group/{i:08}"),
                group: None,
                waiting: None,
                view: View::new(),
                read: 0,
                pending: None,
                notes: BTreeMap::new(),
                kept: Default::default(),
                older: None,
                hidden: HashSet::new(),
                until: 0,
                joined: 0,
                back: 0,
                book: None,
                booked: 0,
                caller: None,
                old: None,
                generation: 0,
                row: None,
                phone: 0,
                returned: 0,
                told: 0,
                again: vec![],
            })
            .collect();
        let a = &mut all[0];
        let g =
            Group::start(&a.context, quick::owned(&a.owner, &a.context), "Zero", "A group", &a.key, now, &mut |b| {
                d.fill(b)
            });
        a.ids.push(g.me);
        a.group = Some(g);
        a.save();
        let mut w = World {
            d,
            now,
            lane: vec![],
            times: vec![],
            all,
            texts: BTreeMap::new(),
            came: BTreeMap::new(),
            added: HashMap::new(),
            twins: 0,
            liar: None,
            drawn: HashMap::new(),
            phones: HashMap::new(),
            spy: None,
            unheard: Default::default(),
        };
        for i in 1..n {
            w.invite(0, i);
        }
        w
    }

    fn invite(&mut self, by: usize, who: usize) {
        let d = &mut self.d;
        let Some(group) = self.all[by].group.as_ref().map(|g| *g.id()) else { return };
        let p = &mut self.all[who];
        let pair = Pair::new(&mut |b| d.fill(b));
        let name = format!("Number {who}");
        let card =
            Card::new(&group, quick::owned(&p.owner, &p.context), &p.key, &p.context, &name, pair.point, &mut |b| {
                d.fill(b)
            });
        p.waiting = Some((card.clone(), pair.secret()));
        p.ids.push(card.id());
        (p.generation, p.row) = (0, None);
        let now = self.now;
        self.all[by].group.as_mut().unwrap().wish(Act::Add(card), now);
        self.all[by].save();
    }

    /// The welcome comes in the conversation between the two, which has its own ways not to lose anything.
    fn welcome(&mut self) {
        for who in 0..self.all.len() {
            let Some((card, secret)) = self.all[who].waiting.clone() else { continue };
            let id = card.id();
            let (d, now, end) = (&mut self.d, self.now, self.lane.len());
            let made = |p: &Somebody| {
                let by = |g: &Group| g.state().member(&id).is_some_and(|m| m.by == g.me);
                p.group.as_ref().is_some_and(by)
            };
            // If the one who invited them has a new phone, somebody else does it.
            let any = !self.all.iter().any(made);
            let by = self.all.iter().find_map(|p| {
                let g = p.group.as_ref()?;
                let made = any || made(p);
                g.state().member(&id).filter(|_| made).and_then(|_| g.welcome(&id, &p.key, &mut |b| d.fill(b)))
            });
            let Some(b) = by else { continue };
            let p = &mut self.all[who];
            let pair = Pair::from(&secret).unwrap();
            p.group = Some(Group::join(&p.context, id, pair, &b, now, &mut |b| d.fill(b)).expect("a good welcome"));
            // A program reads all of the lane whether it is in a group or not. What was before this it couldn't open.
            (p.waiting, p.read, p.joined) = (None, end, now);
            p.apply();
            p.save();
        }
    }

    fn write(&mut self, i: usize) {
        let (d, now) = (&mut self.d, self.now);
        let ids: Vec<Vec<Mid>> = self.all.iter().map(|p| p.ids.clone()).collect();
        let p = &mut self.all[i];
        let Some(g) = p.group.as_mut().filter(|g| g.is_member() && !g.copied) else { return };
        let (text, mut nonce) = (format!("{i} at {now} {}", "x".repeat(d.below(40) * d.below(40))), [0; 8]);
        d.fill(&mut nonce);
        // Whoever is back is somebody else in the list, and isn't gone.
        let back = |m: &Mid| ids.iter().any(|l| l.contains(m) && l.iter().any(|x| g.state().member(x).is_some()));
        let gone = g.state().ended.iter().filter(|e| !back(&e.id)).map(|e| e.id).collect();
        let there = g.state().members.iter().map(|m| m.id).collect();
        self.phones.insert(text.clone(), g.state().members.iter().map(|m| (m.id, m.generation)).collect());
        let clock = g.tick(now);
        let id = g.write(text.clone().into_bytes(), nonce, clock, now, &p.key, now, &mut |b| d.fill(b));
        // The own phone shows it at once.
        p.view.insert((clock, id), (Spot { by: g.me, generation: 0, no: 0 }, text.clone()));
        self.drawn.insert(nonce, text.clone());
        self.texts.insert(text, (now, i, gone, there));
        p.apply();
        p.save();
    }

    fn change(&mut self, i: usize) {
        let now = self.now;
        let Some(g) = self.all[i].group.as_ref().filter(|g| g.is_member() && !g.copied) else { return };
        let (s, id) = (g.state().clone(), self.all[i].id());
        let other = s.members[self.d.below(s.members.len())].id;
        let act = match self.d.below(10) {
            0..=2 => {
                let new = (0..self.all.len()).find(|k| {
                    let p = &self.all[*k];
                    p.group.is_none() && p.waiting.is_none() && p.caller.is_none() && p.last.is_empty()
                });
                if let Some(k) = new.filter(|_| s.may(&id, may::ADD)) {
                    self.invite(i, k);
                }
                return;
            }
            3 | 4 if s.is_admin(&id) && s.outranks(&id, &other) => Act::Remove(other),
            5 | 6 if s.is_admin(&id) => Act::Admin { who: other, on: true },
            7 if s.is_admin(&id) && s.outranks(&id, &other) => Act::Admin { who: other, on: false },
            8 if s.members.len() > 3 && self.d.chance(30) => {
                self.all[i].leaves = true;
                return self.leave_if_awake(i);
            }
            _ => Act::Name(format!("Named at {now}")),
        };
        let p = &mut self.all[i];
        p.group.as_mut().unwrap().wish(act, now);
        p.save();
    }

    /// Nothing is sealed without a connection. The keys could be gone everywhere until there is one.
    fn leave_if_awake(&mut self, i: usize) {
        if self.all[i].leaves && self.all[i].until <= self.now && self.all[i].group.is_some() {
            self.leave(i, None);
            self.all[i].leaves = self.all[i].group.is_some();
        }
    }

    /// Leaves with one tap. Only sealed blocks are left of the group.
    fn leave(&mut self, i: usize, next: Option<Mid>) {
        let (d, now, end) = (&mut self.d, self.now, self.lane.len());
        let p = &mut self.all[i];
        let g = p.group.as_mut().unwrap();
        if std::env::var("TELL").is_ok() {
            let (tips, back): (Vec<_>, Vec<_>) = g.heard.values().map(|h| (&h.news.tips, &h.news.back)).unzip();
            println!("{now} {i} is about to leave: {}\n{}tips {tips:?} back {back:?}", g.inside(), g.told_so());
        }
        let Some(last) = g.farewell(next, place(now, end as u64 + 1), &p.key, now, &mut |b| d.fill(b)) else { return };
        if std::env::var("TELL").is_ok() {
            println!("{now} {i} leaves with {} blocks", last.len());
        }
        // One that is on its way goes out like the others.
        p.last = p.pending.take().into_iter().chain(last).collect();
        (p.group, p.old, p.older, p.caller, p.book) = (None, None, None, None, None);
        p.notes = BTreeMap::new();
        // The conversation is erased with the rest, so what was only there is nowhere.
        (p.view, p.kept, p.back) = (View::new(), Default::default(), now);
    }

    /// A new phone, with what the device and the book at the host know.
    fn replace(&mut self, i: usize) {
        let (d, now, end) = (&mut self.d, self.now, self.lane.len());
        let p = &mut self.all[i];
        let Some(book) = p.book.filter(|_| p.group.as_ref().is_some_and(|g| g.is_member())) else { return };
        p.generation += 1;
        p.key = Pair::new(&mut |b| d.fill(b));
        let row = quick::row(&p.owner, &p.context, p.generation, p.key.point, &mut |b| d.fill(b));
        if std::env::var("TELL").is_ok() {
            println!("{now} {i} has a new phone, and had {}", p.group.as_ref().map_or(String::new(), Group::inside));
        }
        (p.group, p.old, p.older, p.pending) = (None, None, None, None);
        (p.view, p.notes, p.read) = (View::new(), BTreeMap::new(), end);
        (p.phone, p.back, p.returned) = (now, now, now);
        self.knock(i, book, Some(row));
    }

    fn knock(&mut self, i: usize, (group, door, by): (Cid, Key, Mid), row: Option<Both>) {
        let d = &mut self.d;
        let p = &mut self.all[i];
        let proof = row.as_ref().map(Both::renewal);
        p.row = row;
        let pair = Pair::new(&mut |b| d.fill(b));
        let (generation, key) = (p.generation, p.key.point);
        let who = Who::Back { by, generation, key, box_key: pair.point, proof };
        if std::env::var("TELL").is_ok() {
            println!("{} {i} knocks at {:?}", self.now, &door[..2]);
        }
        p.caller = Some((Caller::new(group, door, who, &mut |b| d.fill(b)), pair.secret()));
        p.save();
    }

    /// Somebody at the door reads what there is, until they are in.
    fn at_the_door(&mut self, i: usize) {
        let (d, now, end) = (&mut self.d, self.now, self.lane.len());
        let p = &mut self.all[i];
        let Some((c, secret)) = &mut p.caller else { return };
        for k in p.read..end {
            let tag: Tag = self.lane[k][..16].try_into().unwrap();
            if p.hidden.contains(&k) || !c.knows(&tag) {
                continue;
            }
            let Some(b) = c.block(&self.lane[k]) else { continue };
            let random: Random = &mut |b| d.fill(b);
            if let Some(g) = &mut p.group {
                g.told_again(c, &b, &p.key, now, random);
                p.told = now;
                continue;
            }
            if Group::is_out(c, &b) {
                (p.caller, p.old, p.read) = (None, None, end);
                return;
            }
            let pair = Pair::from(secret).unwrap();
            let g = match &c.who {
                Who::Back { .. } => {
                    Group::come_back(&p.context, c, (pair, p.row.as_ref()), &b, p.old.as_deref(), now, random)
                }
                Who::Ask(_) => Group::let_in_by(&p.context, c, pair, &b, now, random),
            };
            if std::env::var("TELL").is_ok() {
                let logs =
                    g.iter().flat_map(|g| g.logs.iter()).map(|((m, g), l)| (m[0], *g, l.base)).collect::<Vec<_>>();
                println!("{now} {i} comes back: {} with {logs:?}", g.is_some());
            }
            if g.is_some() {
                (p.group, p.joined) = (g, if p.joined == 0 { now } else { p.joined });
                p.told = now;
            }
        }
        if p.group.is_none() {
            p.read = end;
        } else if p.group.as_ref().is_some_and(|g| g.is_settled(now)) {
            (p.caller, p.old) = (None, None);
        }
    }

    fn turn(&mut self, i: usize, t: &Trouble) {
        let now = self.now;
        let p = &mut self.all[i];
        if p.until > now {
            return;
        }
        if p.group.as_ref().is_some_and(|g| g.is_member()) && self.times.get(p.read).is_some_and(|x| x + 30 * DAY < now)
        {
            // Some of what they didn't read is gone from the host.
            let g = p.group.take().unwrap();
            let way = g.way_back().unwrap();
            (p.old, p.pending, p.read, p.returned) = (Some(Box::new(g)), None, self.lane.len(), now);
            p.notes = BTreeMap::new();
            self.knock(i, way, self.all[i].row.clone());
        }
        let (d, p) = (&mut self.d, &mut self.all[i]);
        if let Some(g) = &p.group {
            g.ask_further(&mut p.caller, now, &mut |b| d.fill(b));
        }
        let lost = self.all[i].group.as_ref().filter(|_| self.all[i].caller.is_none()).and_then(|g| g.is_lost(now));
        if let Some((group, door, _)) = lost {
            if std::env::var("TELL").is_ok() {
                println!("{now} {i} hears nobody");
            }
            self.knock(i, (group, door, self.all[i].id()), self.all[i].row.clone());
        }
        self.at_the_door(i);
        let end = self.lane.len();
        let d = &mut self.d;
        let p = &mut self.all[i];
        if p.pending.is_none() && p.caller.as_ref().is_some_and(|c| c.0.is_due(now)) {
            p.pending = p.caller.as_mut().map(|c| c.0.knock(&p.key, now, &mut |b| d.fill(b)));
        }
        if !p.last.is_empty() {
            // Whatever isn't seen at the host goes out again.
            let seen = |b: &Vec<u8>| (0..end).any(|k| !p.hidden.contains(&k) && self.lane[k] == *b);
            p.last.retain(|l| !seen(&l.1));
            p.pending = p.last.first().cloned();
        }
        if p.group.is_none() {
            if let Some((_, b)) = p.pending.take_if(|_| !d.chance(t.lose)) {
                self.lane.push(b);
                self.times.push(now);
            }
            return p.save();
        }
        let crash = d.chance(t.crash).then(|| d.below(4));
        let end = self.lane.len();
        let random: Random = &mut |b| d.fill(b);
        let g = p.group.as_mut().unwrap();
        for k in p.read..end {
            if !p.hidden.contains(&k) {
                let tag: Tag = self.lane[k][..16].try_into().unwrap();
                if p.pending.as_ref().is_some_and(|b| b.1 == self.lane[k]) {
                    p.pending = None;
                }
                if g.knows(&tag, now) {
                    g.block(place(self.times[k], k as u64 + 2), &self.lane[k], &p.key, now, random);
                }
            }
        }
        p.read = end;
        if p.booked + 600 < now {
            (p.book, p.booked) = (g.way_back(), now);
        }
        g.look(p.pending.as_ref().map(|b| &b.0));
        g.time(&p.key, now, random);
        if p.pending.is_none() && (g.wants() || g.could(now)) {
            p.pending = g.next(place(now, end as u64 + 1), &p.key, now, random);
        }
        let before: HashSet<(u64, Id)> = p.view.keys().copied().collect();
        self.twins += p.apply();
        for m in p.group.iter().flat_map(|g| &g.state().members) {
            self.added.entry(m.id).or_insert(now);
        }
        for (_, (_, t)) in p.view.iter().filter(|v| !before.contains(v.0)) {
            self.came.entry(t.clone()).or_insert(now);
        }
        if crash == Some(0) {
            return p.wake(now);
        }
        p.save();
        if crash == Some(1) {
            return p.wake(now);
        }
        if let Some((_, b)) = p.pending.clone() {
            let (lost, doubt) = (d.chance(t.lose), d.chance(t.doubt));
            if !lost {
                self.lane.push(b);
                self.times.push(now);
                if self.d.chance(t.again) {
                    let old = self.lane[self.d.below(end + 1)].clone();
                    self.lane.push(old);
                    self.times.push(now);
                }
                if self.d.chance(t.bend) {
                    // What it gives for the first one is lost to all, and there is a second one of the same name that isn't right.
                    let (at, bit) = (self.d.below(self.lane[end].len()), self.d.below(8));
                    self.lane[end][at] ^= 1 << bit;
                }
                for k in 0..self.all.len() {
                    if self.d.chance(t.hide) {
                        self.all[k].hidden.insert(end);
                    }
                }
            }
            if !doubt {
                self.all[i].pending = None;
            }
        }
        if crash.is_some() {
            self.all[i].wake(now);
        }
    }

    fn step(&mut self, t: &Trouble) {
        self.now += 10;
        self.welcome();
        for _ in 0..self.all.len() {
            let i = self.d.below(self.all.len());
            if self.d.chance(t.sleep) {
                self.all[i].until = self.now + self.d.next() % 1200;
            }
            if self.d.chance(t.back) && self.all[i].group.is_some() {
                let p = &mut self.all[i];
                if let Some((notes, view, read)) = p.older.take() {
                    (p.notes, p.kept) = (notes, (view, read));
                    p.wake(self.now);
                    p.back = self.now;
                    if std::env::var("TELL").is_ok() {
                        println!("{} back of {i}", self.now);
                    }
                } else {
                    p.older = Some((p.notes.clone(), p.kept.0.clone(), p.kept.1));
                }
            }
            if self.d.chance(t.write) {
                self.write(i);
            }
            if self.d.chance(t.change) {
                self.change(i);
            }
            if self.d.chance(t.phone) && self.d.chance(10) {
                self.replace(i);
            }
            self.turn(i, t);
            self.leave_if_awake(i);
        }
    }

    fn calm(&mut self, steps: usize) {
        self.quiet(steps, 10);
    }

    fn quiet(&mut self, steps: usize, pace: u64) {
        self.all.iter_mut().for_each(|p| p.until = 0);
        for _ in 0..steps {
            self.now += pace;
            self.welcome();
            for i in 0..self.all.len() {
                // Whoever wrote with two copies says that this is the one to go on with.
                if let Some(g) = &mut self.all[i].group {
                    g.copied = false;
                }
                self.turn(i, &Trouble::default());
                self.leave_if_awake(i);
            }
        }
    }

    fn members(&self) -> Vec<usize> {
        // Somebody who was removed while the host hid it from them has another list and nobody to ask. The list is the one most have.
        let honest = |i: &usize| self.liar != Some(*i);
        let all =
            || (0..self.all.len()).filter(honest).filter_map(|i| self.all[i].group.as_ref()).filter(|g| g.is_member());
        let first = all().max_by_key(|g| all().filter(|o| o.words.head() == g.words.head()).count());
        let Some(s) = first.map(Group::state) else { return vec![] };
        (0..self.all.len()).filter(|i| s.member(&self.all[*i].id()).is_some() && self.liar != Some(*i)).collect()
    }

    fn where_is(&self, text: &str, by: usize, all: &[usize]) {
        let spot = self.all.iter().flat_map(|p| p.view.values()).find(|(s, t)| t == text && s.no > 0).map(|v| v.0);
        let Some(s) = spot else { return };
        println!("{text:.20} is {} of {by}, whose generation is {}", s.no, s.generation);
        for i in all {
            let g = self.all[*i].group.as_ref().unwrap();
            let Some(l) = g.logs.get(&(s.by, s.generation)) else { continue };
            let (n, joined) = (l.count(), self.all[*i].joined);
            let r = l
                .raw
                .get(&s.no)
                .map(|r| (r.stub, r.at, r.signed.body == Body::Hash([0; 32], Why::Gone), &r.roster[..2]));
            println!(
                "  {i} joined {joined} base {} shown {} count {n} last {} raw {r:?} limit {:?} here {:?}",
                l.base,
                l.shown,
                l.last(),
                g.limit(&s.by, s.generation),
                l.raw.iter().map(|(n, r)| (*n, r.stub)).collect::<Vec<_>>()
            );
            if let Some(r) = l.raw.get(&s.no) {
                let why = if let Body::Hash(_, why) = &r.signed.body { Some(*why) } else { None };
                let f = &r.signed.front;
                println!("    without its text {why:?}, list {:?}, which is {:?}", &f.list[..2], g.cast_named(&f.list));
            }
        }
    }

    /// The same after a while if something isn't so, since a new key may just be on its way.
    fn at_rest(&mut self) -> Vec<String> {
        let mut c = self.check();
        for _ in 0..20 {
            if !c.is_empty() {
                self.calm(10);
                c = self.check();
            }
        }
        c
    }

    /// Whether everybody ended with the same. What isn't so is said.
    fn check(&self) -> Vec<String> {
        let (mut out, mut members) = (vec![], self.members());
        // The door that they know was only on phones that are gone too. They have to be invited again.
        let known =
            |c: &Key| self.all.iter().filter_map(|p| p.group.as_ref()).any(|g| g.doors.iter().any(|d| d.1 == *c));
        let alone =
            |i: &usize| self.all[*i].group.is_none() && self.all[*i].caller.as_ref().is_some_and(|c| !known(&c.0.door));
        members.retain(|i| {
            if alone(i) {
                println!("{i} knows a door that nobody has any more");
            }
            !alone(i)
        });
        let g = |i: usize| self.all[i].group.as_ref().unwrap();
        for &i in &members {
            if self.all[i].group.is_none() {
                out.push(format!("{i} is in the list and has no group"));
                if let (true, Some((c, _))) = (std::env::var("TELL").is_ok(), &self.all[i].caller) {
                    for p in &self.all {
                        let Some(g) = &p.group else { continue };
                        let door = g.doors.iter().any(|d| d.1 == c.door);
                        println!(
                            "  {i} knocks, {} member {} door {door} visits {:?} their {:?}",
                            p.id()[0],
                            g.is_member(),
                            g.visits.iter().map(|v| (v.due, v.todo.len(), v.answer.is_some())).collect::<Vec<_>>(),
                            g.state().member(&self.all[i].id()).map(|m| (m.generation, m.key == self.all[i].key.point)),
                        );
                    }
                    println!("  {:?}", c.who);
                }
            }
        }
        if !out.is_empty() {
            return out;
        }
        let Some(&a) = members.first() else { return out };
        for &i in &members {
            if g(i).words.head() != g(a).words.head() {
                out.push(format!("{i} has another list than {a}"));
            }
            if g(i).current().map(|e| e.id) != g(a).current().map(|e| e.id) {
                out.push(format!("{i} writes with another key than {a}"));
            }
            for k in g(i).jobs.iter() {
                out.push(format!("{i} still wants to send {:?}", k.about));
            }
        }
        if !out.is_empty() && std::env::var("TELL").is_ok() {
            for (i, p) in self.all.iter().enumerate() {
                for ((m, n), l) in p.group.iter().flat_map(|g| &g.logs) {
                    let lim = p.group.as_ref().unwrap().limit(m, *n);
                    let own = (l.base, l.shown, l.count(), l.last(), l.twins.len());
                    println!("  log {i} {} {n} {own:?} {lim:?}", m[0]);
                }
                println!(
                    "{} {i} {:?} {}",
                    self.now,
                    p.id()[0],
                    p.group.as_ref().map(Group::inside).unwrap_or_default()
                );
            }
        }
        for &i in &members {
            for (s, text) in self.all[i].view.values().filter(|(s, _)| s.no > 0) {
                let by = self.all.iter().position(|p| p.was(&s.by)).expect("somebody of these");
                if self.liar != Some(by) && self.texts.get(text).is_none_or(|t| t.1 != by) {
                    out.push(format!("{i} has {text:.20}, which {by} never wrote"));
                }
            }
        }
        if let Some(spy) = &self.spy {
            // By what was drawn for it, since one phone can write twice at a time, before and after it hears of a change.
            for (spot, text) in spy.saw.iter().filter_map(|(s, n)| Some((s, self.drawn.get(n)?))) {
                let (at, by, ..) = &self.texts[text];
                let to = &self.phones[text];
                if self.liar != Some(*by)
                    && to.contains(&(spot.by, spot.generation))
                    && !to.contains(&(spy.who, spy.generation))
                {
                    out.push(format!("somebody read what was written at {at} and wasn't for them"));
                }
            }
        }
        for (text, (at, by, gone, there)) in self.texts.iter().filter(|t| self.liar != Some(t.1 .1)) {
            // What was only in notes that are gone is nowhere, and what was sent twice for that reason can come later.
            let lost = self.all[*by].back >= *at;
            let have = |i: usize| self.all[i].view.values().any(|(_, t)| t == text);
            for (i, p) in self.all.iter().enumerate() {
                if have(i) && gone.iter().any(|m| p.was(m)) {
                    out.push(format!("{i} was gone and has {text:.20}"));
                }
                // Not even what was still on its way when they came in.
                if have(i) && !there.iter().any(|m| p.was(m)) {
                    let when = (self.came.get(text), self.added.get(&p.id()));
                    out.push(format!("{i} came later and has {text:.20}, {when:?}"));
                }
            }
            let ones: Vec<usize> = members.iter().copied().filter(|i| have(*i)).collect();
            let there = |i: &usize| there.contains(&self.all[*i].id());
            // A new phone hasn't what the old one had read, and what is older than 30 days is gone.
            let had = |i: &usize| self.all[*i].phone < *at && self.all[*i].returned < at + 30 * DAY;
            // Somebody who was told at a door how the group is doesn't hear of what the one who told them didn't have.
            let told = |i: &usize| self.all[*i].told >= *at;
            let should: Vec<usize> = members.iter().copied().filter(|i| there(i) && had(i)).collect();
            let (late, should): (Vec<_>, Vec<_>) = should.into_iter().partition(|i| told(i) && !ones.contains(i));
            self.unheard.borrow_mut().extend(late.into_iter().map(|i| (i, text.clone())));
            if !ones.is_empty() && !should.iter().all(|i| ones.contains(i)) {
                out.push(format!("{text:.20} by {by} is only at {ones:?} of {should:?}"));
                if std::env::var("TELL").is_ok() {
                    self.where_is(text, *by, &should);
                }
            }
            if ones.is_empty() && members.contains(by) && !lost {
                out.push(format!("{text:.20} by {by} is nowhere"));
            }
        }
        for &i in &members {
            // The records of a liar beyond the 64 that everybody keeps for one number, or lost by lies, can be missing.
            let liar = self.liar.map(|l| self.all[l].id());
            let theirs = |v: &&(Spot, String)| Some(v.0.by) != liar;
            let order = |i: usize| self.all[i].view.values().filter(theirs).map(|v| v.1.clone()).collect::<Vec<_>>();
            let (x, y) = (order(i), order(a));
            let both = |v: &[String], o: &[String]| v.iter().filter(|t| o.contains(t)).cloned().collect::<Vec<_>>();
            if both(&x, &y) != both(&y, &x) {
                out.push(format!("{i} and {a} have another order"));
            }
        }
        out
    }
}

fn run(name: &str, seeds: std::ops::Range<u64>, n: usize, steps: usize, t: Trouble) {
    let some: Option<Vec<u64>> =
        std::env::var("SEED").ok().map(|s| s.split(',').filter_map(|s| s.parse().ok()).collect());
    let (mut bad, mut twins, mut texts, mut blocks, mut unheard) = (vec![], 0, 0, 0, 0);
    let times = std::env::var("TIMES").ok().and_then(|n| n.parse().ok()).unwrap_or(1);
    for seed in (seeds.start..seeds.end * times).filter(|s| some.as_ref().is_none_or(|o| o.contains(s))) {
        let mut w = World::new(seed, n, 4);
        w.calm(60);
        for _ in 0..steps {
            w.step(&t);
        }
        w.calm(1000);
        // After a day the others say what nobody has any more.
        w.quiet(400, 600);
        let mut c = w.at_rest();
        if std::env::var("TELL").is_ok() {
            w.all.iter().enumerate().for_each(|(i, p)| {
                println!("{i} is {:?}, member {:?}", p.id(), p.group.as_ref().map(|g| g.is_member()))
            });
        }
        if !c.is_empty() {
            c.truncate(6);
            println!("{name} {seed}: {c:#?}");
            if std::env::var("TELL").is_ok() {
                w.all.iter().enumerate().for_each(|(i, p)| {
                    println!(
                        "{i}: {}\n{}",
                        p.group.as_ref().map_or(String::new(), Group::inside),
                        p.group.as_ref().map_or(String::new(), Group::told_so)
                    )
                });
            }
            bad.push(seed);
        }
        (twins, texts, blocks) = (twins + w.twins, texts + w.texts.len(), blocks + w.lane.len());
        unheard += w.unheard.borrow().len();
    }
    println!(
        "{name}: {texts} texts, {blocks} blocks, {twins} with two of the same number, {unheard} not told at a door"
    );
    assert!(bad.is_empty(), "{name}: seeds {bad:?}");
}

#[test]
fn three_without_trouble() {
    run("three", 0..3, 3, 200, Trouble { write: 5, ..Default::default() });
}

#[test]
fn people_come_and_go() {
    run("come and go", 0..12, 5, 300, Trouble { write: 5, change: 2, ..Default::default() });
}

#[test]
fn a_bad_host() {
    let t = Trouble { write: 5, lose: 5, doubt: 5, hide: 5, sleep: 1, ..Default::default() };
    run("bad host", 0..12, 5, 300, t);
}

#[test]
fn a_storm() {
    let t = Trouble { write: 4, change: 2, lose: 3, doubt: 3, hide: 3, sleep: 1, crash: 3, ..Default::default() };
    run("storm", 0..12, 6, 300, t);
}

#[test]
fn a_storm_with_old_notes() {
    let t =
        Trouble { write: 4, change: 1, lose: 2, doubt: 2, hide: 2, sleep: 1, crash: 2, back: 1, ..Default::default() };
    run("old notes", 0..12, 6, 300, t);
}

#[test]
fn lost_phones() {
    run("lost phones", 0..12, 5, 300, Trouble { write: 5, phone: 5, ..Default::default() });
}

#[test]
fn lost_phones_in_a_storm() {
    let t =
        Trouble { write: 4, change: 1, lose: 3, doubt: 3, hide: 3, sleep: 1, crash: 3, phone: 3, ..Default::default() };
    run("lost phones in a storm", 0..12, 6, 300, t);
}

/// Somebody has their phone off for so many days, while the others go on.
fn away(days: u64) {
    let t = Trouble { write: 5, change: 1, ..Default::default() };
    let one: Option<u64> = std::env::var("SEED").ok().and_then(|s| s.parse().ok());
    for seed in (0..4).filter(|s| one.is_none_or(|o| o == *s)) {
        let mut w = World::new(seed, 5, 4);
        w.calm(60);
        for _ in 0..50 {
            w.step(&t);
        }
        w.all[2].until = w.now + days * DAY;
        while w.all[2].until > w.now {
            w.now += 7000;
            w.step(&t);
        }
        w.write(2);
        for _ in 0..10 {
            w.calm(100);
            if std::env::var("TELL").is_ok() {
                let tell = |i: usize| w.all[i].group.as_ref().map(Group::inside).unwrap_or_default();
                (0..w.all.len()).for_each(|i| println!("{} then {i}: {}", w.now, tell(i)));
            }
        }
        w.quiet(400, 600);
        let c = w.at_rest();
        if !c.is_empty() && std::env::var("TELL").is_ok() {
            for (i, p) in w.all.iter().enumerate() {
                println!(
                    "{i}: {}\n{}",
                    p.group.as_ref().map_or(String::new(), Group::inside),
                    p.group.as_ref().map_or(String::new(), Group::told_so)
                );
            }
        }
        assert_eq!(c, Vec::<String>::new(), "seed {seed}, {days} days");
        // Somebody who was removed meanwhile hears that at the door, and has no group any more.
        let there = w.all[2].group.as_ref().is_some_and(|g| g.is_member());
        assert_eq!(there, w.members().contains(&2), "seed {seed}, {days} days");
        println!(
            "{days} days, seed {seed}: {} texts, member {}, {} have it all",
            w.texts.len(),
            there,
            w.members().len()
        );
    }
}

#[test]
fn away_for_a_day() {
    away(1);
}

#[test]
fn away_for_most_of_a_month() {
    away(29);
}

#[test]
fn away_for_longer_than_the_host_keeps_anything() {
    away(31);
    away(60);
}

#[test]
fn with_a_link() {
    let mut w = World::new(1, 3, 1);
    w.calm(60);
    w.all[0].group.as_mut().unwrap().wish(Act::Link(Some([7; 32])), w.now);
    w.calm(30);
    let (group, secret) = w.all[1].group.as_ref().unwrap().link().unwrap();
    let ask = |w: &mut World, secret: &Key| {
        let d = &mut w.d;
        let p = &mut w.all[3];
        let pair = Pair::new(&mut |b| d.fill(b));
        let card =
            Card::new(&group, quick::owned(&p.owner, &p.context), &p.key, &p.context, "Three", pair.point, &mut |b| {
                d.fill(b)
            });
        p.ids.push(card.id());
        let c = Caller::new(group, link_door(&group, secret), Who::Ask(card), &mut |b| d.fill(b));
        (p.caller, p.read) = (Some((c, pair.secret())), w.lane.len());
    };
    let asking = |w: &World| w.all[..3].iter().map(|p| p.group.as_ref().unwrap().asking().len()).collect::<Vec<_>>();
    // Another secret opens nothing, and nobody hears of it.
    ask(&mut w, &[8; 32]);
    w.calm(60);
    assert_eq!(asking(&w), [0, 0, 0]);
    ask(&mut w, &secret);
    w.calm(60);
    // Only an admin can let somebody in, unless the group allows it to all.
    assert_eq!(asking(&w), [1, 0, 0]);
    assert!(w.all[3].group.is_none());
    let (once, name) = w.all[0].group.as_ref().unwrap().asking().remove(0);
    assert_eq!(name, "Three");
    w.all[0].group.as_mut().unwrap().let_in(&once, true, w.now);
    w.calm(300);
    assert_eq!(asking(&w), [0, 0, 0]);
    (0..4).for_each(|i| w.write(i));
    w.calm(500);
    assert_eq!((w.members().len(), w.check()), (4, vec![]));
    // The link is taken back.
    w.all[0].group.as_mut().unwrap().wish(Act::Link(None), w.now);
    w.calm(60);
    assert_eq!(w.all[2].group.as_ref().unwrap().link(), None);
}

#[test]
fn a_host_that_shows_things_twice_and_changes_them() {
    let t = Trouble { write: 5, change: 1, again: 20, bend: 5, hide: 3, sleep: 1, ..Default::default() };
    run("lying host", 0..12, 5, 300, t);
}

impl World {
    fn put(&mut self, b: Vec<u8>) {
        self.lane.push(b);
        self.times.push(self.now);
    }

    /// Somebody with an altered app puts something in the lane that no app would. `g` is what they know.
    fn lie(&mut self, g: &Group, me: &Pair, old: &Words) {
        let (now, group) = (self.now, g.words.group);
        let mut d = Dice(self.d.next());
        let all: Vec<&Epoch> = g.epochs.iter().filter(|e| !e.rows.is_empty()).collect();
        if all.is_empty() {
            return;
        }
        let e = all[d.below(all.len())];
        let i = g.mine_in(e).filter(|_| d.chance(50)).unwrap_or(d.below(e.rows.len()));
        let row = &e.rows[i];
        let other = g.state().members[d.below(g.state().members.len())].clone();
        let last = g.logs.get(&(g.me, g.generation)).map_or(0, Log::last);
        let mut front = |by: Mid, generation: u32, no: u32| {
            let mut nonce = [0; 8];
            d.fill(&mut nonce);
            let clock = (now << CLOCK_SECOND) + d.next() % 4096;
            Front { spot: Spot { by, generation, no }, clock, at: now, list: short(&g.state().roster), nonce }
        };
        let text = |s: &str| format!("lie {s} at {now}").into_bytes();
        let near = (last + 1).saturating_sub((now / 10 % 4) as u32).max(1);
        let own = front(g.me, g.generation, near);
        let far = front(g.me, g.generation, last + 2 + (now / 10 % 5000) as u32);
        let theirs = g.logs.get(&(other.id, other.generation)).map_or(0, Log::last);
        let forged = front(other.id, other.generation, theirs + 1);
        let zero = front(g.me, g.generation, 0);
        let what = d.below(13);
        let r: Random = &mut |b| d.fill(b);
        let signed = |f: Front, b: Vec<u8>, r: Random| Signed::new(&group, f, b, me, r);
        let whole = |s: Signed| (0..s.slices()).map(|i| s.frame(&group, i)).collect::<Vec<_>>();
        let mut frames = match what {
            // Two under one number, and one far ahead of all others.
            0 => {
                let two = Front { nonce: [7; 8], ..own.clone() };
                [whole(signed(own, text("one"), r)), whole(signed(two, text("two"), r))].concat()
            }
            1 => whole(signed(far, text("far"), r)),
            // In the name of somebody else.
            2 => whole(signed(forged, text("forged"), r)),
            // Half of a long one.
            3 => whole(signed(own, vec![b'x'; 3000], r)).into_iter().step_by(2).collect(),
            // News that say too much or too little.
            4..=6 => {
                let Some(h) = g.heard.get(&other.id) else { return };
                let (_, box_no, box_key) = g.boxes[&g.me];
                let mut n = News { by: g.me, generation: g.generation, box_no, box_key, ..h.news.clone() };
                n.clock = (now << CLOCK_SECOND) + 1;
                n.read = place(self.now, self.lane.len() as u64 + 2);
                match what {
                    4 => n.counts.iter_mut().for_each(|c| c.0 = 0),
                    5 => n.counts.iter_mut().for_each(|c| *c = (c.0 + 1000, [9; size_of::<Sum>()])),
                    _ => (n.epochs, n.head, n.tips, n.back) = (vec![[3; 8]; 12], [5; 8], vec![[5; 8]], vec![]),
                }
                vec![write_news(&group, &n.write(), me, r)]
            }
            // In the name of somebody else.
            7 => {
                let Some(h) = g.heard.get(&other.id) else { return };
                let n = News { clock: h.news.clock + (1 << 30), ..h.news.clone() };
                vec![write_news(&group, &n.write(), me, r)]
            }
            // A key that only some can open, or nobody.
            8 | 9 => {
                let s = g.state();
                let some = |(i, m): (usize, &Member)| {
                    if what == 8 && i % 2 == 0 {
                        g.box_of(&m.id, m.generation)
                    } else {
                        Pair::new(r).point
                    }
                };
                let mut all: Vec<&Member> = s.members.iter().collect();
                all.sort_by_key(|m| m.id);
                let to: Vec<Point> = all.into_iter().enumerate().map(some).collect();
                let (boxes, _) = Boxes::new(&group, &s.roster, &to, r);
                let (clock, by, generation) = ((now + 800) << CLOCK_SECOND, g.me, g.generation);
                let (cast, door) = (s.cast(), now % 20 == 0);
                let mut k = KeyNote { cast, door, clock, by, generation, boxes, signature: [0; 64] };
                k.signature = me.sign(&k.hash(&group), r);
                whole(signed(zero, Carry::Key(k).write(), r))
            }
            // A word on top of one from long ago, one that they have no right to, and one that says twice who is out.
            10 => {
                let mut c = old.clone();
                let Some(card) = c.brings(&other.id, 0) else { return };
                let out = Kind::Out { card, keeps: vec![], leave: None, upto: vec![] };
                let kind = if now % 20 == 0 { Kind::Name("lie".into()) } else { out.clone() };
                let mut w = match c.say(&g.me, me, kind, now << CLOCK_SECOND, r) {
                    Some(id) => c.word(&id).unwrap().clone(),
                    None => {
                        let Some(id) = c.say(&g.me, me, Kind::Name("lie".into()), now << CLOCK_SECOND, r) else {
                            return;
                        };
                        let mut w = c.word(&id).unwrap().clone();
                        (w.kind, w.right) = (out, Some(c.group));
                        w.signature = me.sign(&w.id(), r);
                        w
                    }
                };
                if now % 30 == 0 {
                    w.prev = vec![];
                    w.signature = me.sign(&w.id(), r);
                }
                whole(signed(zero, Carry::Word(Box::new(w)).write(), r))
            }
            // What somebody else wrote, as if it had been deleted.
            11 => {
                let Some(x) = g.logs.values().flat_map(|l| l.raw.values()).last() else { return };
                vec![x.signed.bare(Why::Gone).frame(&group, 0)]
            }
            _ => vec![write_sums(&other.id, other.generation, 1, &[[1; 8]; 90])],
        };
        for f in &mut frames {
            if d.chance(20) {
                let at = d.below(f.len());
                f[at] = d.next() as u8;
            }
        }
        if d.chance(5) {
            let mut junk = vec![0; d.below(ROOM)];
            d.fill(&mut junk);
            frames.push(junk);
        }
        let n = row.next + d.below(AHEAD as usize) as u32;
        for (n, mut f) in (n..).zip(frames) {
            f.truncate(ROOM);
            if d.chance(20) && f.len() + MARK_ROOM <= ROOM {
                write_mark(&mut f, &group, &e.id, n, me, &mut |b| d.fill(b));
            }
            if let Some(b) = row.seal(n, &f, &mut |b| d.fill(b)) {
                self.put(b);
            }
        }
    }
}

fn seeds(n: u64) -> impl Iterator<Item = u64> {
    let some: Option<Vec<u64>> =
        std::env::var("SEED").ok().map(|s| s.split(',').filter_map(|s| s.parse().ok()).collect());
    let times = std::env::var("TIMES").ok().and_then(|n| n.parse().ok()).unwrap_or(1);
    (0..n * times).filter(move |s| some.as_ref().is_none_or(|o| o.contains(s)))
}

/// A member lies in every way there is, and the others still have the same from each other, and all the same lies.
fn a_liar(name: &str, t: Trouble) {
    let (mut bad, mut texts, mut lies, mut blocks) = (vec![], 0, 0, 0);
    for seed in seeds(12) {
        let mut w = World::new(seed, 5, 3);
        w.calm(60);
        w.liar = Some(2);
        let old = w.all[2].group.as_ref().unwrap().words.clone();
        for _ in 0..300 {
            w.step(&t);
            if w.d.chance(50) {
                let (g, notes) = (w.all[2].group.take(), w.all[2].key.secret());
                if let Some(g) = &g {
                    w.lie(g, &Pair::from(&notes).unwrap(), &old);
                    lies += 1;
                }
                w.all[2].group = g;
            }
        }
        w.calm(1000);
        w.quiet(500, 600);
        let mut c = w.at_rest();
        c.truncate(6);
        if !c.is_empty() {
            println!("{name} {seed}: {c:#?}");
            if std::env::var("TELL").is_ok() {
                w.all.iter().enumerate().for_each(|(i, p)| {
                    println!(
                        "{i}: {}\n{}",
                        p.group.as_ref().map_or(String::new(), Group::inside),
                        p.group.as_ref().map_or(String::new(), Group::told_so)
                    )
                });
            }
            bad.push(seed);
        }
        (texts, blocks) = (texts + w.texts.len(), blocks + w.lane.len());
    }
    println!("{name}: {texts} texts, {lies} lies, {blocks} blocks");
    assert!(bad.is_empty(), "{name}: seeds {bad:?}");
}

#[test]
fn a_member_who_lies() {
    a_liar("liar", Trouble { write: 5, ..Default::default() });
}

#[test]
fn a_member_who_lies_in_a_storm() {
    a_liar(
        "liar in a storm",
        Trouble { write: 4, change: 1, lose: 3, hide: 3, sleep: 1, crash: 2, ..Default::default() },
    );
}

/// Somebody was removed, or their phone was stolen, and an altered app goes on as if it knew nothing of that. It answers at the door,
/// writes, and reads with every key it ever had.
fn a_ghost(name: &str, thief: bool) {
    let (mut bad, mut texts, mut saw, mut heard) = (vec![], 0, 0, 0);
    let t = Trouble { write: 5, phone: 3, change: 1, lose: 2, hide: 2, ..Default::default() };
    for seed in seeds(12) {
        let mut w = World::new(seed, 5, 3);
        w.calm(100);
        (0..40).for_each(|_| w.step(&Trouble { write: 5, ..Default::default() }));
        w.calm(100);
        let (id, key, generation) = (w.all[2].id(), Pair::from(&w.all[2].key.secret()).unwrap(), w.all[2].generation);
        let notes = w.all[2].notes.clone();
        // One that hears nothing of what the others change, and one that hears all.
        let mut deaf = Group::open(&notes, w.now).unwrap();
        let mut ghost = Group::open(&notes, w.now).unwrap();
        w.spy = Some(Spy { who: id, generation, read: w.lane.len(), ..Default::default() });
        if thief {
            w.replace(2);
        } else {
            let now = w.now;
            w.all[0].group.as_mut().unwrap().wish(Act::Remove(id), now);
        }
        let (mut from, mut wrote, mut known) = (w.lane.len(), vec![], None);
        // When each one had it. The word of a new phone takes about twenty blocks, so some have it long after the first.
        let mut told: HashMap<Mid, u64> = HashMap::new();
        for k in 0..400 {
            if k < 300 {
                w.step(&t)
            } else {
                w.calm(4)
            }
            let (now, end) = (w.now, w.lane.len());
            // When somebody had the change that ends what this phone writes.
            let over = |g: &Group| g.state().member(&id).is_none_or(|m| m.generation > generation);
            if known.is_none() && w.all.iter().filter_map(|p| p.group.as_ref()).any(over) {
                known = Some(now);
            }
            // A new phone hasn't been told what the one before it was.
            for p in &w.all {
                if told.get(&p.id()).is_some_and(|k| p.phone > *k) {
                    told.remove(&p.id());
                }
            }
            for p in w.all.iter().filter(|p| p.group.as_ref().is_some_and(over)) {
                told.entry(p.id()).or_insert(now);
            }
            let mut d = Dice(w.d.next());
            let r: Random = &mut |b| d.fill(b);
            let mut spy = w.spy.take().unwrap();
            for at in from..end {
                let b = w.lane[at].clone();
                let tag: Tag = b[..16].try_into().unwrap();
                if deaf.knows(&tag, now) && deaf.knocks.contains_key(&tag) {
                    deaf.block(place(w.times[at], at as u64 + 2), &b, &key, now, r);
                }
                if ghost.knows(&tag, now) {
                    ghost.block(place(w.times[at], at as u64 + 2), &b, &key, now, r);
                }
                spy.look(&ghost, &w.lane[..=at]);
            }
            from = end;
            w.spy = Some(spy);
            if k % 20 == 0 && k < 300 {
                let mut nonce = [0; 8];
                r(&mut nonce);
                let text = format!("ghost at {now}");
                deaf.write(text.clone().into_bytes(), nonce, deaf.tick(now), now, &key, now, r);
                wrote.push((now, text));
            }
            for g in [&mut deaf, &mut ghost] {
                g.done();
                g.look(None);
                g.time(&key, now, r);
                if k < 300 && (g.wants() || g.could(now)) {
                    if let Some((_, b)) = g.next(place(now, end as u64 + 1), &key, now, r) {
                        w.lane.push(b);
                        w.times.push(now);
                    }
                }
            }
        }
        w.calm(1000);
        w.quiet(500, 600);
        let late = |t: &str| wrote.iter().any(|(at, x)| x == t && known.is_none_or(|k| *at > k));
        println!("{name} {seed}: over after {:?} s", known.map(|k| k - 1_800_002_400));
        let mut c: Vec<String> = vec![];
        for i in w.members() {
            let Some(_) = &w.all[i].group else { continue };
            let mine = w.all[i].view.values().filter(|v| v.1.starts_with("ghost")).count();
            heard += mine;
            if w.all[i].view.values().any(|v| late(&v.1)) {
                c.push(format!("{i} shows what was written long after"));
            }
            w.all[i].view.retain(|_, v| !v.1.starts_with("ghost"));
        }
        // The old phone may hear of the word that ends it, and of none that somebody said who knew that one, or after their phone did.
        let Some(g) = w.members().into_iter().find_map(|i| w.all[i].group.as_ref()) else {
            // Only if every phone that was in it is gone. Whoever is left would let the others in.
            println!("{name} {seed}: all phones were replaced, and the group is gone");
            if w.all.iter().any(|p| p.group.as_ref().is_some_and(|g| g.is_member())) {
                bad.push(seed);
            }
            continue;
        };
        let late =
            |c: &Cid| g.words.word(c).is_some_and(|w| told.get(&w.by).is_some_and(|k| w.clock >> CLOCK_SECOND > *k));
        let after =
            |c: &&Cid| !g.words.is_for(c, &id, generation) && (late(c) || g.words.knew_the_end(c, &id, generation));
        let knows = |c: &&Cid| ghost.words.knows(c) || deaf.words.knows(c);
        // That somebody has a new phone is told at a door that they still know.
        let told = |x: &&Word| !matches!(x.kind, Kind::Phone { .. });
        for x in g.words.line().filter(after).filter(knows).filter_map(|c| g.words.word(c)).filter(told) {
            // What they say themselves they know.
            if x.by != id {
                c.push(format!("somebody knows {:.9?} by {} at {}", x.kind, x.by[0], x.clock >> CLOCK_SECOND));
            }
        }
        c.extend(w.at_rest());
        c.truncate(6);
        if !c.is_empty() {
            println!("{name} {seed}: {c:#?}");
            if std::env::var("TELL").is_ok() {
                w.all.iter().enumerate().for_each(|(i, p)| {
                    println!(
                        "{i}: {}\n{}",
                        p.group.as_ref().map_or(String::new(), Group::inside),
                        p.group.as_ref().map_or(String::new(), Group::told_so)
                    )
                });
            }
            bad.push(seed);
        }
        (texts, saw) = (texts + w.texts.len(), saw + w.spy.as_ref().unwrap().saw.len());
    }
    println!("{name}: {texts} texts, {saw} could still be read by right, {heard} from the ghost shown");
    assert!(bad.is_empty(), "{name}: seeds {bad:?}");
}

#[test]
fn somebody_removed_who_goes_on() {
    a_ghost("removed", false);
}

#[test]
fn a_thief_who_goes_on() {
    a_ghost("thief", true);
}

#[test]
fn nothing_but_a_new_phone_is_said_openly_at_a_door() {
    let mut w = World::new(1, 3, 0);
    w.calm(100);
    let (me, now) = (w.all[1].id(), w.now);
    w.all[0].group.as_mut().unwrap().wish(Act::Name("Another".into()), now);
    w.calm(100);
    w.replace(1);
    w.calm(200);
    let g = w.all[0].group.as_ref().unwrap();
    let all: Vec<Cid> = g.words.line().copied().collect();
    let door = Epoch::at_door(g.id(), &[7; 32], me, 1, &w.all[1].key.point, w.now);
    let open: Vec<_> = g.fitting(&door, &all).iter().map(|c| g.words.word(c).unwrap().kind.clone()).collect();
    assert!(matches!(open[..], [Kind::Phone { generation: 1, .. }]), "{open:?}");
}

#[test]
fn whoever_leaves_with_a_new_phone_before_hearing_anybody_is_out() {
    let mut w = World::new(1, 4, 0);
    w.calm(100);
    let me = w.all[1].id();
    w.replace(1);
    while w.all[1].group.is_none() {
        w.calm(1);
    }
    // The host shows the others nothing of what the new phone has to say, and it hears nothing from them.
    let from = w.lane.len();
    for _ in 0..60 {
        w.now += 10;
        w.turn(1, &Trouble::default());
    }
    let to = w.lane.len();
    for i in [0, 2, 3] {
        w.all[i].hidden.extend(from..to);
    }
    w.leave(1, None);
    w.calm(300);
    for i in [0, 2, 3] {
        assert!(w.all[i].group.as_ref().unwrap().state().member(&me).is_none(), "{i} still has them in the list");
    }
    assert_eq!(w.at_rest(), Vec::<String>::new());
}

#[test]
fn ten_people_in_a_storm() {
    let t = Trouble { write: 3, change: 1, lose: 3, doubt: 3, hide: 3, sleep: 1, crash: 2, ..Default::default() };
    run("ten", 0..3, 10, 200, t);
}

/// Whoever says yes at the same time comes in with one key, and all of them hear of all.
#[test]
fn those_who_come_together_get_one_key() {
    let mut w = World::new(5, 12, 0);
    let start = w.now;
    let there = |p: &Somebody| p.group.as_ref().is_some_and(|g| g.is_member() && g.state().members.len() == 12);
    while !w.all.iter().all(there) {
        w.calm(1);
        assert!(w.now < start + 600, "they don't get together");
    }
    let g = w.all[0].group.as_ref().unwrap();
    assert!(g.epochs.len() <= 4, "{} keys for one evening", g.epochs.len());
}

/// The others close every new key for a box key that these notes don't know, and don't hear the row in which this phone writes.
#[test]
fn notes_from_before_the_last_box_key_find_back() {
    for days in [2, 3, 5] {
        let mut w = World::new(days, 4, 0);
        w.calm(100);
        let p = &w.all[1];
        let old = (p.notes.clone(), p.kept.0.clone(), p.kept.1);
        w.quiet(days as usize * 288, 300);
        let p = &mut w.all[1];
        (p.notes, p.kept) = (old.0, (old.1, old.2));
        p.wake(w.now);
        p.back = w.now;
        w.quiet(3 * 288, 300);
        let key = |i: usize| w.all[i].group.as_ref().unwrap().current().map(|e| e.id);
        assert!((1..4).all(|i| key(i) == key(0)), "after {days} days they have different keys");
        assert!(w.all[1].group.as_ref().unwrap().among_them(), "after {days} days they hear nobody");
    }
}

/// Puts notes back that somebody had before, and what came since then stays hidden from them.
fn set_back(w: &mut World, i: usize, old: (BTreeMap<String, Vec<u8>>, View, usize)) {
    let end = w.lane.len();
    let p = &mut w.all[i];
    p.hidden.extend(old.2..end);
    (p.notes, p.kept) = (old.0, (old.1, old.2));
    p.wake(w.now);
    p.back = w.now;
}

fn notes_of(w: &World, i: usize) -> (BTreeMap<String, Vec<u8>>, View, usize) {
    let p = &w.all[i];
    (p.notes.clone(), p.kept.0.clone(), p.kept.1)
}

/// The text that somebody just wrote.
fn text_by(w: &World, i: usize) -> String {
    w.texts.iter().filter(|t| t.1 .1 == i).max_by_key(|t| t.1 .0).unwrap().0.clone()
}

/// Somebody whose notes were put back writes where the others can't hear it as one of the blocks they had.
fn write_alone(w: &mut World, i: usize) -> String {
    // It is alone for long enough that it makes a new key, or the others would take its block for one that they had.
    for _ in 0..150 {
        w.now += 60;
        w.turn(i, &Trouble::default());
    }
    w.write(i);
    let text = text_by(w, i);
    for _ in 0..3 {
        w.now += 10;
        w.turn(i, &Trouble::default());
    }
    let spot = w.all[i].view.values().find(|v| v.1 == text).unwrap().0;
    assert!((1..=5).contains(&spot.no), "it took a number that was used, not {}", spot.no);
    text
}

fn base(w: &World, i: usize, of: usize) -> u32 {
    let id = w.all[of].id();
    w.all[i].group.as_ref().unwrap().logs.get(&(id, 0)).map_or(0, |l| l.base)
}

fn all_have(w: &World, text: &str, who: &[usize]) {
    for i in who {
        assert_eq!(w.all[*i].view.values().filter(|v| v.1 == text).count(), 1, "{i} has it once");
    }
}

/// Somebody with old notes uses a number again. One of the others has a new phone and was let in by somebody who came after that number.
#[test]
fn a_number_used_again_reaches_a_phone_that_begins_after_it() {
    let mut w = World::new(3, 3, 1);
    w.calm(100);
    let old = notes_of(&w, 1);
    for _ in 0..5 {
        w.write(1);
        w.calm(4);
    }
    w.invite(0, 3);
    w.calm(40);
    w.replace(2);
    for _ in 0..200 {
        w.now += 10;
        w.turn(2, &Trouble::default());
        w.turn(3, &Trouble::default());
    }
    assert!(
        w.all[2].group.is_some() && base(&w, 0, 1) < 5 && base(&w, 2, 1) >= 5,
        "only the new phone begins after them"
    );
    set_back(&mut w, 1, old);
    let text = write_alone(&mut w, 1);
    w.quiet(288, 300);
    all_have(&w, &text, &[0, 1, 2]);
}

/// The same if everybody has cleared those numbers away, so that nobody can say what they were.
#[test]
fn a_number_used_again_after_all_have_cleared_it() {
    let mut w = World::new(6, 4, 0);
    w.calm(100);
    let old = notes_of(&w, 1);
    for _ in 0..5 {
        w.write(1);
        w.calm(4);
    }
    w.quiet(340, 300);
    assert!([0, 2, 3].iter().all(|i| base(&w, *i, 1) >= 5));
    set_back(&mut w, 1, old);
    let text = write_alone(&mut w, 1);
    w.quiet(288, 300);
    all_have(&w, &text, &[0, 1, 2, 3]);
    // And what it writes from then on.
    w.write(1);
    let text = text_by(&w, 1);
    w.quiet(48, 300);
    all_have(&w, &text, &[0, 1, 2, 3]);
}

/// Somebody writes who doesn't know yet that another one came in. To that one it isn't missing, as soon as they know the list.
#[test]
fn a_text_from_a_list_without_the_new_one_is_not_missing() {
    let mut w = World::new(6, 3, 1);
    w.calm(100);
    w.invite(0, 3);
    for _ in 0..30 {
        w.now += 10;
        w.welcome();
        [0, 2, 3].into_iter().for_each(|i| w.turn(i, &Trouble::default()));
    }
    let new = w.all[3].id();
    let since = w.all[3].group.as_ref().unwrap().state().member(&new).unwrap().since;
    w.write(1);
    let g = w.all[1].group.as_ref().unwrap();
    assert!(g.state().member(&new).is_none() && g.tick(w.now) > since, "the writer doesn't know the new one");
    let (by, list) = (g.me, g.state().roster);
    let mut asked = false;
    for _ in 0..400 {
        w.calm(1);
        let (d, now, g) = (&mut w.d, w.now, w.all[3].group.as_mut().unwrap());
        assert!(asked || !g.casts.contains_key(&list));
        if g.bare.keys().any(|s| s.by == by) && !asked {
            asked = true;
            g.take_list(vec![(by, 0)], now, &mut |b| d.fill(b));
            assert!(g.bare.keys().any(|s| s.by == by), "another list proves nothing");
        }
    }
    let g = w.all[3].group.as_ref().unwrap();
    assert!(asked && g.bare.is_empty() && g.casts.contains_key(&list), "{asked} {:?}", g.bare);
}

/// What two phones have under one number differs, by a lie or by old notes. Whoever is given the other one gets it so that somebody who
/// came later can't open it.
#[test]
fn what_differs_is_not_told_to_whoever_came_later() {
    let mut w = World::new(4, 3, 1);
    w.calm(100);
    w.write(1);
    w.calm(20);
    w.invite(0, 3);
    w.calm(30);
    let (writer, asks, new) = (w.all[1].id(), w.all[2].id(), w.all[3].id());
    let g = w.all[3].group.as_ref().unwrap();
    let mut spy = Spy { who: new, generation: 0, keys: BTreeMap::new(), read: w.lane.len(), ..Default::default() };
    spy.look(g, &w.lane);
    let g = w.all[0].group.as_mut().unwrap();
    let no =
        *g.logs[&(writer, 0)].raw.iter().find(|r| matches!(&r.1.signed.body, Body::Whole(b) if *b != [0])).unwrap().0;
    let before = w.lane.len();
    g.sums(&asks, writer, 0, no, &[[9; 8]]);
    assert!(g.jobs.iter().any(|j| j.about.order() == 2), "it is sent once more");
    for _ in 0..5 {
        w.now += 10;
        w.turn(0, &Trouble::default());
    }
    assert!(w.lane.len() > before);
    spy.look(w.all[3].group.as_ref().unwrap(), &w.lane);
    assert!(!spy.saw.iter().any(|s| s.0.by == writer && s.0.no == no), "whoever came later can read it");
}

/// Two phones have different hashes over what somebody wrote, and that is so long ago that nobody can say any more what differs.
#[test]
fn a_difference_that_nobody_can_explain_is_left_alone() {
    let mut w = World::new(8, 4, 0);
    w.calm(100);
    for _ in 0..5 {
        w.write(1);
        w.calm(4);
    }
    w.quiet(340, 300);
    let by = w.all[1].id();
    let log = w.all[2].group.as_mut().unwrap().logs.get_mut(&(by, 0)).unwrap();
    assert!(log.base >= 5);
    log.base_sum[0] ^= 1;
    log.again_from(log.base + 1);
    let mut spy = Spy { who: by, read: w.lane.len(), ..Default::default() };
    let start = w.lane.len();
    let month = |w: &mut World, spy: &mut Spy| {
        for k in 0..30 * 144 {
            // Somebody writes now and then, as people do.
            if k % 50 == 0 {
                w.write(k / 50 % 4);
            }
            w.quiet(1, 600);
            spy.look(w.all[0].group.as_ref().unwrap(), &w.lane);
        }
    };
    month(&mut w, &mut spy);
    let kept = |w: &World, i: usize| w.all[i].group.as_ref().unwrap().logs[&(by, 0)].raw.len();
    println!(
        "asked {} times in 30 days, {} blocks in all, kept {:?}",
        spy.asks,
        w.lane.len() - start,
        [0, 1, 2, 3].map(|i| kept(&w, i))
    );
    let left =
        |w: &World| [0, 1, 2, 3].map(|i| w.all[i].group.as_ref().unwrap().differs.get(&(by, 0)).map_or(0, Vec::len));
    let known = left(&w);
    println!("known {known:?}");
    assert!(spy.asks <= 24, "each of the pairs asks four times from each side at most, not {}", spy.asks);
    assert!([0, 1, 2, 3].iter().all(|i| kept(&w, *i) < 5), "what was written after it is cleared away");
    // It stays at that after a start. If one gets something new that the others lack, those ask again, because its hash isn't the one
    // they expect.
    let now = w.now;
    w.all[2].wake(now);
    let log = w.all[2].group.as_mut().unwrap().logs.get_mut(&(by, 0)).unwrap();
    log.base_sum[0] ^= 2;
    log.again_from(log.base + 1);
    w.quiet(3 * 144, 600);
    let again = left(&w);
    println!("known {again:?} after another one");
    assert!(again[0] > known[0] && again[3] > known[3]);
}

/// The news of a group of 50 fit into a block, whatever is missing.
#[test]
fn the_news_of_a_large_group_fit() {
    let mut w = World::new(9, 50, 0);
    let all_in = |w: &World| w.all.iter().all(|p| p.group.as_ref().is_some_and(|g| g.state().members.len() == 50));
    for _ in 0..200 {
        w.calm(1);
        if all_in(&w) {
            break;
        }
    }
    assert!(all_in(&w));
    let g = w.all[0].group.as_mut().unwrap();
    let ids: Vec<Mid> = g.state().members.iter().map(|m| m.id).collect();
    for (k, by) in ids.iter().enumerate() {
        g.bare.insert(Spot { by: *by, generation: 300, no: 70_000 + k as u32 }, 1);
    }
    for log in g.logs.values_mut() {
        log.base += 3_000_000;
    }
    assert!(g.my_news(1 << 34).len() <= NEWS_MOST);
}

/// A text that waited until every key was gone but the one of a door, where everybody can read who knows that door.
#[test]
fn a_text_never_goes_out_under_the_key_of_a_door() {
    let mut w = World::new(5, 3, 1);
    w.calm(100);
    w.write(0);
    let text = text_by(&w, 0);
    w.invite(0, 3);
    w.calm(60);
    let (id, now, point) = (w.all[0].id(), w.now, w.all[0].key.point);
    assert!(w.all[3].group.is_some());
    let d = &mut w.d;
    let g = w.all[0].group.as_mut().unwrap();
    let door = g.doors.last().unwrap().1;
    let e = Epoch::at_door(&g.words.group, &door, id, 0, &point, now);
    let under = e.id;
    g.keep_epoch(e, None, &mut |b| d.fill(b), now);
    let current = g.current().unwrap().id;
    g.epochs.retain(|e| e.id == current || e.id == under);
    let is = |r: &Raw| matches!(&r.signed.body, Body::Whole(b) if b == text.as_bytes());
    let no = *g.logs[&(id, 0)].raw.iter().find(|r| is(r.1)).unwrap().0;
    assert_eq!(g.own_key(no), Some((current, false)), "it goes without its text, and whoever was meant asks for it");
}

/// The one who started the group changed something at the same moment. Neither of the two is lost, and an admin's program confirms that
/// they left, on its own.
#[test]
fn whoever_leaves_is_out_with_one_tap() {
    let mut w = World::new(7, 4, 0);
    w.calm(100);
    w.write(3);
    let (t, gone, text) = (Trouble::default(), w.all[3].id(), text_by(&w, 3));
    w.leave(3, None);
    assert!(w.all[3].notes.is_empty() && !w.all[3].last.is_empty(), "nothing is left but sealed blocks");
    w.all[0].group.as_mut().unwrap().wish(Act::Name("At the same moment".into()), w.now);
    w.turn(0, &t);
    w.quiet(60, 60);
    assert!(w.all[3].last.is_empty());
    for i in 0..3 {
        let g = w.all[i].group.as_ref().unwrap();
        assert!(g.state().member(&gone).is_none() && g.state().name == "At the same moment");
        assert!(g.words.to_confirm().is_empty(), "the program of the one above them has confirmed it");
        assert!(matches!(g.words.why(&gone), Some(Out::Left(_))));
    }
    all_have(&w, &text, &[0, 1, 2]);
    let key = |i: usize| w.all[i].group.as_ref().unwrap().current().map(|e| (e.id, e.rows.len()));
    assert!((1..3).all(|i| key(i) == key(0)) && key(0).is_some_and(|k| k.1 == 3), "a new key for the three");
}

/// The second new phone has nothing of the first two when it is signed. What those wrote counts all the same.
#[test]
fn what_every_old_phone_wrote_still_counts() {
    let mut w = World::new(27, 4, 0);
    w.calm(100);
    let (id, mut texts) = (w.all[2].id(), vec![]);
    for k in 0..3 {
        if k > 0 {
            w.replace(2);
            w.quiet(60, 60);
        }
        for _ in 0..k + 2 {
            w.write(2);
            texts.push(text_by(&w, 2));
            w.calm(20);
        }
    }
    w.quiet(60, 60);
    texts.iter().for_each(|t| all_have(&w, t, &[0, 1, 3]));
    for i in 0..4 {
        let g = w.all[i].group.as_ref().unwrap();
        let ends: Vec<u32> = (0..3).map(|k| g.limit(&id, k).unwrap()).collect();
        assert_eq!(ends, [2, 3, u32::MAX], "{i}");
    }
}

/// The one who started it leaves and says who follows. Then that one leaves too, and the others go on without an admin.
#[test]
fn the_one_who_started_it_leaves() {
    let mut w = World::new(17, 5, 1);
    w.calm(100);
    let next = w.all[2].id();
    assert!(w.all[0].group.as_ref().unwrap().is_top() && !w.all[2].group.as_ref().unwrap().is_top());
    w.leave(0, Some(next));
    w.quiet(60, 60);
    assert_eq!(w.at_rest(), Vec::<String>::new());
    let g = w.all[1].group.as_ref().unwrap();
    assert!(g.state().admins == [next] && g.state().members.len() == 4 && g.words.to_confirm().is_empty());
    assert!(w.all[2].group.as_ref().unwrap().is_top());
    w.invite(2, 5);
    w.quiet(60, 60);
    assert_eq!(w.members(), [1, 2, 3, 4, 5]);
    w.leave(2, None);
    w.quiet(60, 60);
    assert_eq!((w.members(), w.at_rest()), (vec![1, 3, 4, 5], vec![]));
    let g = w.all[1].group.as_ref().unwrap();
    assert!(g.state().admins.is_empty() && !g.could_do(&Act::May(may::ALL)) && g.could_do(&Act::Name("Ours".into())));
    w.write(3);
    let text = text_by(&w, 3);
    w.quiet(60, 60);
    all_have(&w, &text, &[1, 3, 4, 5]);
}

/// Somebody was removed by an admin who was removed at the same moment by the one above, who didn't know that. So the first removal
/// doesn't count, and those who can do it again hear of that.
#[test]
fn an_admin_who_saw_the_removal_hears_that_it_is_void() {
    let mut w = World::new(19, 5, 0);
    w.calm(60);
    let [one, two, gone] = [1, 2, 3].map(|i| w.all[i].id());
    for who in [one, two] {
        w.all[0].group.as_mut().unwrap().wish(Act::Admin { who, on: true }, w.now);
    }
    w.calm(60);
    let (first, t) = (w.lane.len(), Trouble::default());
    w.all[1].group.as_mut().unwrap().wish(Act::Remove(gone), w.now);
    for _ in 0..30 {
        w.now += 10;
        w.turn(1, &t);
        w.turn(2, &t);
    }
    w.all[0].hidden.extend(first..w.lane.len());
    w.all[0].group.as_mut().unwrap().wish(Act::Remove(one), w.now);
    w.quiet(100, 30);
    assert_eq!(w.all[2].again, [(gone, one)]);
    assert!(w.all[4].again.is_empty(), "only admins hear of it");
    w.all[2].group.as_mut().unwrap().wish(Act::Remove(gone), w.now);
    w.quiet(100, 30);
    assert_eq!((w.members(), w.at_rest()), (vec![0, 2, 4], vec![]));
}

/// One hears that another knows its last word, and that one gets old notes and goes on without it. Both sides count when they meet.
#[test]
fn two_sides_find_each_other_though_neither_knows_the_last_change_of_the_other() {
    apart(90);
}

/// After more than a day too. Whoever was removed on one side doesn't come back when they meet.
#[test]
fn somebody_removed_stays_out_though_the_sides_were_apart_for_days() {
    apart(3 * 1440);
}

/// Two sides, each with a word that the other never heard, for so many minutes. Then they hear each other again.
fn apart(minutes: usize) {
    let mut w = World::new(11, 4, 0);
    w.calm(60);
    let (one, gone) = (w.all[1].id(), w.all[3].id());
    w.all[0].group.as_mut().unwrap().wish(Act::Admin { who: one, on: true }, w.now);
    w.calm(60);
    let (old, t) = (notes_of(&w, 2), Trouble::default());
    w.all[3].until = u64::MAX;
    let two = |w: &mut World, a: usize, b: usize, act: Act| {
        let first = w.lane.len();
        w.all[a].group.as_mut().unwrap().wish(act, w.now);
        for _ in 0..minutes / 5 {
            w.now += 300;
            w.turn(a, &t);
            w.turn(b, &t);
        }
        first..w.lane.len()
    };
    let head = |w: &World, i: usize| w.all[i].group.as_ref().unwrap().words.head();
    let last = |w: &World, i: usize| *w.all[i].group.as_ref().unwrap().words.line().last().unwrap();
    let knows = |w: &World, i: usize, c: &Cid| w.all[i].group.as_ref().unwrap().words.knows(c);
    let unseen = two(&mut w, 0, 2, Act::Name("One side".into()));
    w.all[1].hidden.extend(unseen);
    let a = last(&w, 0);
    assert!(knows(&w, 2, &a));
    set_back(&mut w, 2, old);
    let unseen = two(&mut w, 1, 2, Act::Remove(gone));
    w.all[0].hidden.extend(unseen);
    let b = last(&w, 1);
    assert!(head(&w, 2) == head(&w, 1) && !knows(&w, 0, &b) && !knows(&w, 1, &a) && !knows(&w, 2, &a));
    w.quiet(6 * 288, 300);
    assert!((1..3).all(|i| head(&w, i) == head(&w, 0)), "{:?}", [0, 1, 2].map(|i| head(&w, i)[0]));
    assert!((0..3).all(|i| knows(&w, i, &a) && knows(&w, i, &b)));
    let g = w.all[0].group.as_ref().unwrap();
    assert!(g.among_them() && g.state().name == "One side", "{}", g.state().name);
    assert!(g.state().member(&gone).is_none(), "whoever was removed is back");
}

/// Two hear one change, and two others another one. Then one of each two is off for good. Each of those who are left names a change that
/// nobody else has.
#[test]
fn two_find_each_other_though_nobody_else_knows_what_either_names() {
    let w = left_over(200);
    let head = |i: usize| w.all[i].group.as_ref().unwrap().words.head();
    assert_eq!(head(0), head(1), "both have the same list");
    all_have(&w, &text_by(&w, 0), &[0, 1]);
}

/// The third one is with one side for so many minutes, and with notes from before that with the other. Everybody writes, so each side has a
/// key of its own if that is more than an hour.
fn left_over(minutes: usize) -> World {
    let mut w = World::new(12, 3, 0);
    w.quiet(48, 300);
    let (old, t) = (notes_of(&w, 2), Trouble::default());
    let side = |w: &mut World, i: usize, name: &str| {
        let first = w.lane.len();
        w.all[i].group.as_mut().unwrap().wish(Act::Name(name.into()), w.now);
        for n in 0..minutes {
            if n % 60 == 5 {
                w.write(i);
            }
            w.now += 60;
            w.turn(i, &t);
            w.turn(2, &t);
        }
        first..w.lane.len()
    };
    let unseen = side(&mut w, 0, "One side");
    w.all[1].hidden.extend(unseen);
    set_back(&mut w, 2, old);
    let unseen = side(&mut w, 1, "Other side");
    w.all[0].hidden.extend(unseen);
    w.all[2].until = u64::MAX;
    let of = |w: &World, i: usize| w.all[i].group.as_ref().unwrap().state().name.clone();
    assert!(of(&w, 0) == "One side" && of(&w, 1) == "Other side" && w.all[..2].iter().all(|p| p.caller.is_none()));
    w.quiet(8 * 288, 300);
    w.write(0);
    w.quiet(48, 300);
    w
}

/// Too slow for every time: `cargo test -- --ignored fifty`.
#[test]
#[ignore]
fn fifty_people() {
    let t = Trouble { write: 1, lose: 2, doubt: 2, hide: 2, sleep: 1, ..Default::default() };
    run("fifty", 0..1, 50, 60, t);
}

/// What a group of this size costs, with a block every ten seconds from whoever has something to say.
#[test]
#[ignore]
fn fifty_in_numbers() {
    let only = std::env::var("PEOPLE").ok().and_then(|n| n.parse().ok());
    for n in [5, 20, 50].into_iter().filter(|n| only.is_none_or(|o: usize| o == *n)) {
        let mut w = World::new(1, n, 0);
        let start = w.now;
        let all_in = |w: &World| {
            w.all.iter().all(|p| p.group.as_ref().is_some_and(|g| g.is_member() && g.state().members.len() == n))
        };
        while !all_in(&w) {
            w.calm(1);
            assert!(w.now < start + 40_000, "they don't get together");
            if std::env::var("TELL").is_ok() && (w.now - start).is_multiple_of(200) {
                let g = w.all[0].group.as_ref().unwrap();
                let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
                g.jobs.iter().for_each(|j| *kinds.entry(format!("{:.10?}", j.about)).or_default() += j.todo.len());
                println!(
                    "{} s: {} in the list, {} there, {} wishes, {} blocks, to do {kinds:?}",
                    w.now - start,
                    g.state().members.len(),
                    w.all.iter().filter(|p| p.group.is_some()).count(),
                    g.wishes.len(),
                    w.lane.len(),
                );
                for (i, p) in w.all.iter().enumerate().skip(1) {
                    let Some(h) = p.group.as_ref().filter(|h| h.words.head() != g.words.head()) else { continue };
                    println!("   {i} knows {} words of {}", h.words.len(), g.words.len());
                }
            }
        }
        println!("{n}: all in after {} s and {} blocks", w.now - start, w.lane.len());
        w.calm(400);
        let (d, p) = (&mut w.d, &w.all[0]);
        let g = p.group.as_ref().unwrap();
        println!("{n}: a welcome has {} bytes", g.welcome(&w.all[1].id(), &p.key, &mut |b| d.fill(b)).unwrap().len());
        let (mut last, mut half, mut blocks) = (vec![], vec![], vec![]);
        for k in 0..10 {
            let (at, from) = (w.now, w.lane.len());
            w.write(k % n);
            let text = w.texts.iter().max_by_key(|t| t.1 .0).unwrap().0.clone();
            let have = |w: &World| w.all.iter().filter(|p| p.view.values().any(|v| v.1 == text)).count();
            let mut first = None;
            while have(&w) < n {
                w.calm(1);
                if have(&w) * 2 >= n {
                    first.get_or_insert(w.now - at);
                }
            }
            half.push(first.unwrap());
            last.push(w.now - at);
            w.calm(60);
            blocks.push(w.lane.len() - from);
        }
        println!(
            "{n}: a text is with half after {half:?} s and with all after {last:?} s, blocks in 10 min {blocks:?}"
        );
        let (at, from) = (w.now, w.lane.len());
        w.calm(360);
        println!("{n}: {} blocks in a quiet hour", w.lane.len() - from);
        let (now, id) = (w.now, w.all[n - 1].id());
        w.all[0].group.as_mut().unwrap().wish(Act::Remove(id), now);
        let done = |w: &World| {
            w.all[..n - 1].iter().all(|p| {
                let g = p.group.as_ref().unwrap();
                g.state().member(&id).is_none() && g.current().is_some_and(|e| !e.has(&id))
            })
        };
        while !done(&w) {
            w.calm(1);
        }
        println!("{n}: a removal is with all after {} s", w.now - now);
        assert!(at < now);
    }
}
