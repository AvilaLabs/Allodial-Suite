//! Games for two, a turn at a time.
//!
//! Each side has a lane with the moves it made, and the game is worked out from the two lanes alone. So both phones
//! show the same as soon as they have the same lanes, in whatever order the moves came. The rules are in here, and a
//! move that they don't allow never gets into a lane.
//!
//! A move says what its writer had seen when they made it, and has a mark that only the writer can make. If notes were
//! set back, the two sides hand each other their lanes. What the other one received first counts, and nobody can put
//! a move into somebody else's lane.

mod archery;
mod basket;
mod board;
mod chess;
mod cover;
mod crokinole;
mod cups;
mod darts;
mod demo;
mod dots;
mod draughts;
mod eight;
mod fixed;
mod four;
mod golf;
mod holes;
mod liar;
mod list;
mod mancala;
mod reversi;
mod sea;
mod sketch;
mod words;

use crate::seal::{hash, Key};
use crate::what::Id;
pub use demo::demo;
pub use eight::Track;
use list::Shape;
pub use sea::hidden;
use suite_core::wire::{Reader, Writer};
use words::Round;
pub use words::GRACE as LATE;

pub const FOUR: u8 = 1;
pub const EIGHT: u8 = 2;
pub const SEA: u8 = 3;
pub const CHESS: u8 = 4;
pub const CUPS: u8 = 5;
pub const DRAUGHTS: u8 = 6;
pub const REVERSI: u8 = 7;
pub const DOTS: u8 = 8;
pub const FIVE: u8 = 9;
/// Anagrams of six letters, and of seven.
pub const SIX: u8 = 10;
pub const SEVEN: u8 = 11;
pub const HUNT: u8 = 12;
pub const BLOCKS: u8 = 13;
pub const MANCALA: u8 = 14;
pub const LIAR: u8 = 15;
pub const SKETCH: u8 = 16;
pub const ARCHERY: u8 = 17;
pub const DARTS: u8 = 18;
pub const BASKET: u8 = 19;
pub const GOLF: u8 = 20;
pub const CROKINOLE: u8 = 21;
/// Goes up if a rule, the physics of any game or the list of words changes.
pub const VERSION: u8 = 1;

pub const MOVE_MOST: usize = 240;
/// No game here is longer. In the longest it is only reached on purpose.
const LANE_MOST: usize = 1200;
/// How soon the lanes are sent again, in seconds.
const AGAIN: u64 = 20;

pub fn name(kind: u8) -> Option<&'static str> {
    Some(match kind {
        FOUR => "Four in a row",
        EIGHT => "Eight ball",
        SEA => "Sea battle",
        CHESS => "Chess",
        CUPS => "Cups",
        DRAUGHTS => "Checkers",
        REVERSI => "Reversi",
        DOTS => "Dots and boxes",
        FIVE => "Five in a row",
        SIX | SEVEN => "Anagrams",
        HUNT => "Word hunt",
        BLOCKS => "Letter blocks",
        MANCALA => "Mancala",
        LIAR => "Liar's dice",
        SKETCH => "Draw and guess",
        ARCHERY => "Archery",
        DARTS => "Darts",
        BASKET => "Basketball",
        GOLF => "Mini golf",
        CROKINOLE => "Crokinole",
        _ => return None,
    })
}

/// The games in which each plays a round against the clock.
pub fn has_rounds(kind: u8) -> bool {
    (SIX..=BLOCKS).contains(&kind) || kind == BASKET
}

/// The games in which both do the same thing, each when it suits, with what the numbers of both phones have chosen.
fn is_shared(kind: u8) -> bool {
    has_rounds(kind) || kind == ARCHERY || kind == GOLF
}

/// Who makes the first move.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Begins {
    /// The one who was invited to the game.
    Other,
    Sender,
    /// Both add a number, and neither can choose what comes out.
    Coin,
}

impl Begins {
    pub fn from(b: u8) -> Option<Begins> {
        [Begins::Other, Begins::Sender, Begins::Coin].get(usize::from(b)).copied()
    }
}

/// What a new game says about itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Start {
    pub kind: u8,
    pub version: u8,
    pub begins: Begins,
    /// A random number, or the hash of one that is told after the other side has given theirs.
    pub dice: Key,
}

/// How a game ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct End {
    /// A player, or nobody.
    pub won: Option<usize>,
    pub why: &'static str,
}

/// The rules of one game. Player 0 begins.
trait Rules {
    /// Whose move it is. Both, if they move at once.
    fn awaits(&self) -> [bool; 2];
    /// Changes nothing if it isn't allowed. It is only asked for a player who is awaited.
    fn play(&mut self, who: usize, m: &[u8]) -> bool;
    fn end(&self) -> Option<End>;
    /// A move that needs no person, like the answer to a shot. `own` is a secret of this player for this game.
    fn answer(&self, _who: usize, _own: &Key) -> Option<Vec<u8>> {
        None
    }
    /// What is sent of a move that a person made, if the other side may not see it yet.
    fn cover(&self, _who: usize, _own: &Key, m: &[u8]) -> Vec<u8> {
        m.to_vec()
    }
    /// What is to be seen while this move is made.
    fn track(&self, _who: usize, _m: &[u8]) -> Option<Track> {
        None
    }
    /// For a game in which each plays a round against the clock.
    fn timed(&self) -> Option<&dyn Timed> {
        None
    }
    /// What is needed to draw it for `me`.
    fn view(&self, me: usize, own: &Key) -> View;
}

pub type View = Vec<(&'static str, String)>;

macro_rules! games {
    ($($name:ident($t:ty)),*) => {
        #[derive(Clone, Debug, PartialEq, Eq)]
        enum Game { $($name($t)),* }
        impl Game {
            fn rules(&self) -> &dyn Rules { match self { $(Game::$name(g) => g),* } }
            fn rules_mut(&mut self) -> &mut dyn Rules { match self { $(Game::$name(g) => g),* } }
        }
    };
}
games!(
    Four(four::Four),
    Eight(Box<eight::Eight>),
    Sea(Box<sea::Sea>),
    Chess(Box<chess::Chess>),
    Cups(cups::Cups),
    Draughts(Box<draughts::Draughts>),
    Reversi(reversi::Reversi),
    Dots(dots::Dots),
    Five(four::Five),
    Words(words::Words),
    Mancala(mancala::Mancala),
    Liar(liar::Liar),
    Sketch(sketch::Sketch),
    Archery(archery::Archery),
    Darts(darts::Darts),
    Basket(Box<basket::Basket>),
    Golf(golf::Golf),
    Crokinole(crokinole::Crokinole)
);

/// What a round against the clock needs. Times are in milliseconds, by the clock of this phone.
trait Timed {
    fn round(&self, now: u64) -> Round;
    fn is_fresh(&self, who: usize) -> bool;
    fn is_on(&self, who: usize) -> bool;
    fn is_over(&self, r: &Round, now: u64, more: u64) -> bool;
    fn note(&self, r: &mut Round, what: &str, now: u64) -> bool;
    fn done(&self, own: &Key, r: Option<&Round>) -> Vec<u8>;
    /// The round so far.
    fn told(&self, r: &Round) -> String;
    /// How long it takes until the clock runs.
    fn lead(&self) -> u64;
}

impl<T: Rules> Rules for Box<T> {
    fn awaits(&self) -> [bool; 2] {
        (**self).awaits()
    }
    fn play(&mut self, who: usize, m: &[u8]) -> bool {
        (**self).play(who, m)
    }
    fn end(&self) -> Option<End> {
        (**self).end()
    }
    fn answer(&self, who: usize, own: &Key) -> Option<Vec<u8>> {
        (**self).answer(who, own)
    }
    fn cover(&self, who: usize, own: &Key, m: &[u8]) -> Vec<u8> {
        (**self).cover(who, own, m)
    }
    fn track(&self, who: usize, m: &[u8]) -> Option<Track> {
        (**self).track(who, m)
    }
    fn timed(&self) -> Option<&dyn Timed> {
        (**self).timed()
    }
    fn view(&self, me: usize, own: &Key) -> View {
        (**self).view(me, own)
    }
}

fn new(kind: u8, seed: &Key) -> Option<Game> {
    Some(match kind {
        FOUR => Game::Four(Default::default()),
        EIGHT => Game::Eight(Box::new(eight::Eight::new(seed))),
        SEA => Game::Sea(Default::default()),
        CHESS => Game::Chess(Default::default()),
        CUPS => Game::Cups(Default::default()),
        DRAUGHTS => Game::Draughts(Default::default()),
        REVERSI => Game::Reversi(Default::default()),
        DOTS => Game::Dots(Default::default()),
        FIVE => Game::Five(Default::default()),
        SIX => Game::Words(words::Words::new(Shape::Row(6), seed)),
        SEVEN => Game::Words(words::Words::new(Shape::Row(7), seed)),
        HUNT => Game::Words(words::Words::new(Shape::Grid, seed)),
        BLOCKS => Game::Words(words::Words::new(Shape::Tiles, seed)),
        MANCALA => Game::Mancala(Default::default()),
        LIAR => Game::Liar(Default::default()),
        SKETCH => Game::Sketch(Default::default()),
        ARCHERY => Game::Archery(archery::Archery::new(seed)),
        DARTS => Game::Darts(Default::default()),
        BASKET => Game::Basket(Box::new(basket::Basket::new(seed))),
        GOLF => Game::Golf(golf::Golf::new(seed)),
        CROKINOLE => Game::Crokinole(Default::default()),
        _ => return None,
    })
}

/// A move as it is kept and handed on. An empty one gives up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Turn {
    pub bytes: Vec<u8>,
    pub mark: [u8; 8],
}

pub type Lanes = [Vec<Turn>; 2];

/// What goes with a move over the line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sent {
    /// Its place in the lane of the one who made it.
    pub number: u16,
    /// How many of the other's moves they had seen, and a hash of all moves up to there.
    pub seen: u16,
    pub known: [u8; 8],
    pub turn: Turn,
}

/// What came of a move from the other side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Taken {
    Yes,
    /// We have it already.
    Before,
    /// The two sides don't have the same moves.
    Apart,
    /// The rules don't allow it.
    Wrong,
}

/// One game as one phone knows it. Side 0 is the one who started it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Play {
    pub start: Start,
    pub lanes: Lanes,
    used: [usize; 2],
    /// The side of each move, in the order they count.
    pub order: Vec<u8>,
    /// The side that begins, when that is known.
    begins: Option<usize>,
    game: Option<Game>,
    gave_up: Option<usize>,
    /// The other side's program sent something that the rules don't allow.
    pub bad: bool,
    /// It can't be finished: the two phones have different moves, and one of them can't know its own any more.
    pub apart: bool,
    /// How many moves the person here has watched.
    pub seen: usize,
    /// Where it stands in the conversation: with its last move.
    pub at: u64,
    pub clock: u64,
    /// What it counts for in the score, so that it counts once: 1 lost, 2 won, 3 nobody.
    pub counted: u8,
    synced: u64,
    /// A round of ours against the clock. The other side hears of it when it is over.
    round: Option<Round>,
}

fn number(own: &Key) -> [u8; 16] {
    hash("game-dice", &[own])[..16].try_into().expect("16")
}

pub fn mark(own: &Key, number: usize, bytes: &[u8]) -> [u8; 8] {
    hash("game-mark", &[own, &(number as u64).to_be_bytes(), bytes])[..8].try_into().expect("8")
}

fn known(lanes: &Lanes, upto: [usize; 2]) -> [u8; 8] {
    let mut w = Writer::default();
    for (l, n) in lanes.iter().zip(upto) {
        w.num(n as u64);
        l[..n].iter().for_each(|t| w.bytes(&t.bytes));
    }
    hash("game-known", &[&w.0])[..8].try_into().expect("8")
}

impl Start {
    /// `own` is the secret of the one who starts it. `random` is used if there is nothing to hide.
    pub fn new(kind: u8, begins: Begins, own: &Key, random: Key) -> Start {
        let mut s = Start { kind, version: VERSION, begins, dice: random };
        if s.tossed() {
            s.dice = hash("game-toss", &[&number(own)]);
        }
        s
    }

    pub fn is_known(&self) -> bool {
        name(self.kind).is_some() && self.version == VERSION
    }

    /// Whether both have to add a number before it begins. Otherwise only one side has a say in the chance, and it is the
    /// one who doesn't begin. Where both play with the same letters, neither may have it.
    fn tossed(&self) -> bool {
        is_shared(self.kind) || self.begins == Begins::Coin || (self.begins == Begins::Sender && self.kind == EIGHT)
    }
}

impl Play {
    pub fn new(start: Start, at: u64, clock: u64) -> Play {
        let mut p = Play {
            start,
            lanes: Default::default(),
            used: [0; 2],
            order: vec![],
            begins: None,
            game: None,
            gave_up: None,
            bad: false,
            apart: false,
            seen: 0,
            at,
            clock,
            counted: 0,
            synced: 0,
            round: None,
        };
        p.reset();
        p
    }

    fn reset(&mut self) {
        (self.used, self.begins, self.game, self.gave_up) = ([0; 2], None, None, None);
        self.order.clear();
        if self.start.is_known() && !self.start.tossed() {
            self.begin(self.start.dice, usize::from(self.start.begins == Begins::Other));
        }
    }

    fn begin(&mut self, seed: Key, begins: usize) {
        self.begins = Some(begins);
        self.game = new(self.start.kind, &seed);
    }

    fn player(&self, side: usize) -> Option<usize> {
        self.begins.map(|b| side ^ b)
    }

    /// Whether it is this side's move.
    pub fn awaits(&self, side: usize) -> bool {
        if !self.start.is_known() || self.gave_up.is_some() || self.apart {
            return false;
        }
        match (&self.game, self.player(side)) {
            (Some(g), Some(p)) => g.rules().awaits()[p],
            // The toss: first the other one, then the one who started it.
            _ => (self.used[1] == 0) == (side == 1),
        }
    }

    pub fn end(&self) -> Option<End> {
        if self.apart {
            return Some(End { won: None, why: "apart" });
        }
        // The winner is given as a side.
        if let Some(s) = self.gave_up {
            return Some(End { won: Some(1 - s), why: "gave-up" });
        }
        let e = self.game.as_ref()?.rules().end()?;
        Some(End { won: e.won.map(|p| p ^ self.begins.unwrap_or(0)), ..e })
    }

    /// The side that makes the first move.
    pub fn first(&self) -> Option<usize> {
        self.begins
    }

    /// The toss is going on.
    pub fn tossing(&self) -> bool {
        self.begins.is_none()
    }

    /// Moves that a person made, without the numbers of the toss.
    pub fn from(&self) -> usize {
        if self.start.tossed() {
            2
        } else {
            0
        }
    }

    fn apply(&mut self, side: usize, m: &[u8]) -> bool {
        if let (Some(p), Some(g)) = (self.player(side), &mut self.game) {
            return g.rules_mut().play(p, m);
        }
        let Ok(n) = <[u8; 16]>::try_from(m) else { return false };
        if side == 0 {
            if hash("game-toss", &[&n]) != self.start.dice {
                return false;
            }
            let theirs = &self.lanes[1][0].bytes;
            let seed = hash("game-seed", &[&n, theirs]);
            let coin = usize::from(seed[31] & 1);
            // In golf the one who was asked goes first, because they are the one who opens it.
            let other = usize::from(self.start.kind == GOLF);
            self.begin(seed, if self.start.begins == Begins::Coin { coin } else { other });
        }
        true
    }

    /// Goes on with what is in the lanes. What doesn't fit is taken out.
    fn settle(&mut self) {
        while self.gave_up.is_none() {
            let there = |s: &usize| self.used[*s] < self.lanes[*s].len();
            // If both may move and one gives up, what the other one did comes before that on both phones.
            let ends = |s: &usize| self.lanes[*s][self.used[*s]].bytes.is_empty();
            let next = (0..2).filter(there).filter(|s| self.awaits(*s)).min_by_key(ends);
            let Some(s) = next else {
                // Somebody may give up while the other one thinks.
                let empty = |s: &usize| self.lanes[*s][self.used[*s]].bytes.is_empty();
                if let Some(s) = (0..2).filter(there).find(empty).filter(|_| self.end().is_none()) {
                    self.give_up(s);
                }
                break;
            };
            let m = std::mem::take(&mut self.lanes[s][self.used[s]].bytes);
            let gives_up = m.is_empty() && self.end().is_none();
            let good = !gives_up && self.apply(s, &m);
            self.lanes[s][self.used[s]].bytes = m;
            if gives_up {
                self.give_up(s);
            } else if good {
                self.used[s] += 1;
                self.order.push(s as u8);
            } else {
                break;
            }
        }
        for (l, n) in self.lanes.iter_mut().zip(self.used) {
            l.truncate(n);
        }
    }

    fn give_up(&mut self, s: usize) {
        self.gave_up = Some(s);
        self.used[s] += 1;
        self.order.push(s as u8);
    }

    fn put(&mut self, side: usize, t: Turn) -> bool {
        if t.bytes.len() > MOVE_MOST || self.lanes[side].len() >= LANE_MOST || !self.start.is_known() {
            return false;
        }
        let n = self.lanes[side].len();
        self.lanes[side].push(t);
        if self.gave_up.is_some() {
            // It may have been on its way when somebody gave up, and then it comes before that.
            self.reset();
        }
        self.settle();
        self.lanes[side].len() > n
    }

    /// A move of ours. Gives what goes to the other side, or nothing if it isn't allowed.
    pub fn make(&mut self, side: usize, bytes: Vec<u8>, own: &Key) -> Option<Sent> {
        if self.gave_up.is_some() || self.apart || (bytes.is_empty() && self.end().is_some()) {
            return None;
        }
        let (number, seen) = (self.lanes[side].len(), self.lanes[1 - side].len());
        let known = self.known_now();
        let turn = Turn { mark: mark(own, number, &bytes), bytes };
        let ok = self.put(side, turn.clone());
        ok.then_some(Sent { number: number as u16, seen: seen as u16, known, turn })
    }

    /// What a move that is made now says about the moves before it.
    pub fn known_now(&self) -> [u8; 8] {
        known(&self.lanes, [self.lanes[0].len(), self.lanes[1].len()])
    }

    // ---- rounds against the clock ------------------------------------------------------------------------

    fn timed(&self, side: usize) -> Option<(&dyn Timed, usize)> {
        let g = self.game.as_ref().filter(|_| self.gave_up.is_none() && !self.apart)?;
        Some((g.rules().timed()?, self.player(side)?))
    }

    /// Begins our round, at `now` in milliseconds by our clock. Gives what goes to the other side.
    pub fn begin_round(&mut self, side: usize, own: &Key, now: u64) -> Option<Sent> {
        let round = self.timed(side).filter(|(w, p)| w.is_fresh(*p))?.0.round(now);
        let sent = self.make(side, vec![1], own)?;
        self.round = Some(round);
        Some(sent)
    }

    /// Notes a word or a throw of ours. False if it doesn't count, or the time is over.
    pub fn find(&mut self, side: usize, word: &str, now: u64) -> bool {
        let Some(mut r) = self.round.take() else { return false };
        let good = self.timed(side).is_some_and(|(w, p)| w.is_on(p) && w.note(&mut r, word, now));
        self.round = Some(r);
        good
    }

    /// The move that ends our round, once its time has been over for `more` milliseconds. If the notes about it are lost, the words are lost too. There is no
    /// second try.
    pub fn round_over(&self, side: usize, own: &Key, now: u64, more: u64) -> Option<Vec<u8>> {
        let (w, _) = self.timed(side).filter(|(w, p)| w.is_on(*p))?;
        self.round.as_ref().is_none_or(|r| w.is_over(r, now, more)).then(|| w.done(own, self.round.as_ref()))
    }

    /// Whether the last move only says that a round has begun.
    pub fn just_begun(&self) -> bool {
        has_rounds(self.start.kind)
            && self.order.len().checked_sub(1).and_then(|k| self.step(k)).is_some_and(|s| s.1 == [1])
    }

    /// A move of the other side.
    pub fn take(&mut self, side: usize, s: Sent) -> Taken {
        if self.apart {
            return Taken::Apart;
        }
        let (number, seen, mine) = (usize::from(s.number), usize::from(s.seen), 1 - side);
        if let Some(t) = self.lanes[side].get(number) {
            return if *t == s.turn { Taken::Before } else { Taken::Apart };
        }
        let upto = if side == 0 { [number, seen] } else { [seen, number] };
        if number > self.lanes[side].len() || seen > self.lanes[mine].len() || known(&self.lanes, upto) != s.known {
            return Taken::Apart;
        }
        let gives_up = s.turn.bytes.is_empty();
        if self.put(side, s.turn) {
            return Taken::Yes;
        }
        if self.gave_up.is_some() || (gives_up && self.end().is_some()) {
            // Both gave up at once, or somebody did while this was on its way, or while the last move was.
            return Taken::Before;
        }
        self.bad = true;
        Taken::Wrong
    }

    /// The next move that needs no person.
    pub fn answer(&self, side: usize, own: &Key) -> Option<Vec<u8>> {
        if !self.awaits(side) {
            return None;
        }
        match (&self.game, self.player(side)) {
            (Some(g), Some(p)) => g.rules().answer(p, own),
            _ if side == 0 => Some(number(own).to_vec()),
            _ => Some(hash("game-dice", &[own, &self.start.dice])[..16].to_vec()),
        }
    }

    /// Whether a person has to do something.
    pub fn turn(&self, side: usize, own: &Key) -> bool {
        self.end().is_none() && self.awaits(side) && self.answer(side, own).is_none()
    }

    /// Whether the lanes may be sent now. They aren't asked for too often.
    pub fn may_sync(&mut self, now: u64) -> bool {
        let ok = now >= self.synced + AGAIN || now < self.synced;
        if ok {
            self.synced = now;
        }
        ok
    }

    /// What the other side has to have: all moves, or that it can't be finished.
    pub fn all(&self) -> Lanes {
        if self.apart {
            apart()
        } else {
            self.lanes.clone()
        }
    }

    /// Ends it without a winner. What has come to an end already stays as it is.
    fn part(&mut self) {
        if self.end().is_none() {
            // The other side hears of it at once.
            (self.apart, self.round, self.synced) = (true, None, 0);
        }
    }

    /// The other side sent all it has. Of our moves, what they received first counts, if we made it. Of theirs, what we
    /// received first. Gives whether they lack something now.
    ///
    /// A phone knows its own moves and those of the phone before it. So if one of the two was replaced `twice`, the other
    /// one may have moves of ours that we can't know. They could be made up, and what they hid is lost. Then neither row can
    /// give way, and the game ends on both sides.
    pub fn merge(&mut self, side: usize, theirs: &Lanes, own: &Key, twice: bool) -> Option<bool> {
        let whole = |l: &Vec<Turn>| l.len() <= LANE_MOST && l.iter().all(|t| t.bytes.len() <= MOVE_MOST);
        if !self.start.is_known() || !theirs.iter().all(whole) {
            return None;
        }
        if *theirs == apart() {
            if twice {
                self.part();
            }
            return Some(false);
        }
        if self.apart {
            return Some(true);
        }
        let begins = |a: &[Turn], b: &[Turn]| b.len() >= a.len() && b[..a.len()] == *a;
        let other = 1 - side;
        let mut lanes = self.lanes.clone();
        if !begins(&theirs[side], &lanes[side]) {
            let made = |(i, t): (usize, &Turn)| t.mark == mark(own, i, &t.bytes);
            if !theirs[side].iter().enumerate().all(made) {
                if twice {
                    self.part();
                }
                return self.apart.then_some(true);
            }
            lanes[side] = theirs[side].clone();
        }
        if begins(&lanes[other], &theirs[other]) {
            lanes[other] = theirs[other].clone();
        }
        if lanes != self.lanes {
            self.lanes = lanes;
            self.reset();
            self.settle();
            self.seen = self.seen.min(self.order.len());
        }
        Some(self.lanes != *theirs)
    }

    // ---- to look at it ----------------------------------------------------------------------------------

    /// The game after so many of its moves.
    fn after(&self, moves: usize) -> Play {
        let mut p = Play::new(self.start, self.at, self.clock);
        let mut n = [0; 2];
        self.order.iter().take(moves).for_each(|s| n[usize::from(*s)] += 1);
        p.lanes = [self.lanes[0][..n[0]].to_vec(), self.lanes[1][..n[1]].to_vec()];
        p.settle();
        p
    }

    /// The side and the bytes of a move.
    pub fn step(&self, k: usize) -> Option<(usize, &[u8])> {
        let s = usize::from(*self.order.get(k)?);
        let i = self.order[..k].iter().filter(|x| usize::from(**x) == s).count();
        Some((s, &self.lanes[s].get(i)?.bytes))
    }

    pub fn view(&self, side: usize, own: &Key, moves: Option<usize>) -> View {
        let before;
        let p = match moves {
            Some(k) if k < self.order.len() => {
                before = self.after(k);
                &before
            }
            _ => self,
        };
        match (&p.game, p.player(side)) {
            (Some(g), Some(me)) => {
                let mut v = g.rules().view(me, own);
                if let (Some(r), Some((w, _))) = (&self.round, self.timed(side).filter(|(w, p)| w.is_on(*p))) {
                    v.push(("began", (r.began + w.lead()).to_string()));
                    v.push(("found", w.told(r)));
                }
                v
            }
            _ => vec![],
        }
    }

    /// What was to be seen while a move was made, for the games where things roll and fly.
    pub fn track(&self, k: usize) -> Option<Track> {
        let (side, m) = self.step(k)?;
        self.after(k).attempt(side, m)
    }

    /// The same for a move that isn't made yet, so that it is seen the moment the finger lets go.
    pub fn attempt(&self, side: usize, m: &[u8]) -> Option<Track> {
        match self.game.as_ref()? {
            Game::Eight(g) => (**g).track(m),
            Game::Cups(g) => g.track(m),
            g => g.rules().track(self.player(side)?, m),
        }
    }

    /// What is sent of a move that a person made here.
    pub fn cover(&self, side: usize, own: &Key, m: Vec<u8>) -> Vec<u8> {
        match (&self.game, self.player(side)) {
            (Some(g), Some(p)) if self.awaits(side) => g.rules().cover(p, own, &m),
            _ => m,
        }
    }

    // ---- to keep it -------------------------------------------------------------------------------------

    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        write_lanes(&self.lanes, &mut w);
        w.byte(u8::from(self.bad) | self.counted << 1 | u8::from(self.apart) << 3);
        [self.seen as u64, self.at, self.clock, self.synced].iter().for_each(|n| w.num(*n));
        let state = match &self.game {
            Some(Game::Eight(g)) => g.write(),
            _ => vec![],
        };
        // Working out a long game of balls takes a moment, so the last state is kept with it.
        w.bytes(&state);
        w.bytes(&self.order);
        if let Some(r) = &self.round {
            w.num(r.began);
            w.bytes(&r.found);
        }
        w.0
    }

    pub fn read(start: Start, b: &[u8]) -> Option<Play> {
        let mut r = Reader(b);
        let lanes = read_lanes(&mut r)?;
        let flags = r.byte()?;
        let mut n = || r.num();
        let (seen, at, clock, synced) = (n()? as usize, n()?, n()?, n()?);
        let mut p = Play::new(start, at, clock);
        (p.bad, p.counted, p.seen, p.synced) = (flags & 1 != 0, flags >> 1 & 3, seen, synced);
        let apart = flags & 8 != 0;
        let (state, order) = (r.bytes()?, r.bytes()?);
        p.lanes = lanes;
        if !state.is_empty() {
            let gave_up = (0..2).find(|s| p.lanes[*s].last().is_some_and(|t| t.bytes.is_empty()));
            let tossed = p.start.tossed().then(|| p.after_toss()).flatten();
            if let Some(g) = eight::Eight::read(state) {
                p.begins = p.begins.or(tossed);
                (p.game, p.gave_up, p.order) = (Some(Game::Eight(Box::new(g))), gave_up, order.to_vec());
                p.used = [p.lanes[0].len(), p.lanes[1].len()];
                p.apart = apart;
                return Some(p);
            }
        }
        p.settle();
        if let (Some(began), Some(found)) = (r.num(), r.bytes()) {
            p.round = Some(Round { began, found: found.to_vec() });
        }
        // Only after the rows are worked out, as nobody has a move from here on.
        p.apart = apart;
        Some(p)
    }

    /// Who begins after the toss, from the two numbers.
    fn after_toss(&self) -> Option<usize> {
        let mut p = Play::new(self.start, 0, 0);
        p.lanes = [self.lanes[0].get(..1)?.to_vec(), self.lanes[1].get(..1)?.to_vec()];
        p.settle();
        p.begins
    }
}

/// What one phone tells the other when a game can't be finished. Nobody plays such rows, and an app that doesn't know them
/// leaves them alone.
pub fn apart() -> Lanes {
    [0, 1].map(|_| vec![Turn { bytes: vec![], mark: [0; 8] }])
}

pub fn write_lanes(l: &Lanes, w: &mut Writer) {
    for l in l {
        w.num(l.len() as u64);
        for t in l {
            w.bytes(&t.bytes);
            w.raw(&t.mark);
        }
    }
}

pub fn read_lanes(r: &mut Reader) -> Option<Lanes> {
    let mut out = Lanes::default();
    for l in &mut out {
        let n = r.num().filter(|n| *n <= LANE_MOST as u64)?;
        for _ in 0..n {
            let bytes = r.bytes().filter(|b| b.len() <= MOVE_MOST)?.to_vec();
            l.push(Turn { bytes, mark: r.array()? });
        }
    }
    Some(out)
}

/// The secret of one side for one game.
pub fn own(secret: &Key, game: &Id) -> Key {
    hash("game-own", &[secret, game])
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
