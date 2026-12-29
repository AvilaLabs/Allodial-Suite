//! How long the connection for the bell may be quiet. Each network forgets a quiet connection after a while, and then nobody can ring through
//! it, and neither end is told. So something has to go over it before that, and the less often, the less a sleeping phone is woken.
//!
//! How much a network allows is found out by trying, on a second connection. The first one only ever uses a time that has been seen to work, so
//! no call is missed for this.

/// The times there are, in seconds. Of 73 mobile networks in a study, 4 forgot a connection within five minutes, and 7 more within ten.
pub const STEPS: [u16; 4] = [100, 240, 540, 900];
/// A time that failed isn't tried again before this is over. The connection may have been lost for another reason.
const AGAIN: u64 = 86_400;
/// So many networks are remembered.
const MOST: usize = 24;

/// A network, without saying which.
pub type Name = [u8; 8];

#[derive(Clone, Debug, PartialEq, Eq)]
struct Place {
    name: Name,
    step: u8,
    /// A connection was lost here in this step, and when.
    lost: Option<(u8, u64)>,
}

/// What is known about each network, the last used one at the end.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Naps {
    all: Vec<Place>,
    steps: [u16; 4],
}

impl Naps {
    fn at(&mut self, name: Name) -> &mut Place {
        let new = Place { name, step: 0, lost: None };
        let p = self.all.iter().position(|p| p.name == name).map_or(new, |i| self.all.remove(i));
        if self.all.len() >= MOST {
            self.all.remove(0);
        }
        self.all.push(p);
        self.all.last_mut().expect("just put there")
    }

    fn step(&self, seconds: u16) -> u8 {
        self.steps.iter().rposition(|s| *s <= seconds).unwrap_or(0) as u8
    }

    /// How many seconds the connection may be quiet in this network, as far as is known.
    pub fn known(&mut self, name: Name) -> u16 {
        self.steps[usize::from(self.at(name).step)]
    }

    /// A longer time that is worth trying on another connection.
    pub fn better(&mut self, name: Name, now: u64) -> Option<u16> {
        let p = self.at(name);
        let up = p.step + 1;
        let failed = p.lost.is_some_and(|(step, at)| up >= step && now.abs_diff(at) < AGAIN);
        self.steps.get(usize::from(up)).copied().filter(|_| !failed)
    }

    /// A connection was quiet for so long, and the answer came all the same.
    pub fn lasted(&mut self, name: Name, seconds: u16) {
        let step = self.step(seconds);
        let p = self.at(name);
        p.step = p.step.max(step);
        if p.lost.is_some_and(|(l, _)| l <= p.step) {
            p.lost = None;
        }
    }

    /// No answer came after this time.
    pub fn lost(&mut self, name: Name, seconds: u16, now: u64) {
        let step = self.step(seconds);
        let p = self.at(name);
        p.lost = Some((step, now));
        p.step = p.step.min(step.saturating_sub(1));
    }

    pub fn write(&self) -> Vec<u8> {
        let one = |p: &Place| {
            let (step, at) = p.lost.unwrap_or((u8::MAX, 0));
            [&p.name[..], &[p.step, step], &at.to_be_bytes()].concat()
        };
        self.all.iter().flat_map(one).collect()
    }

    pub fn read(b: &[u8], steps: [u16; 4]) -> Naps {
        let one = |b: &[u8; 18]| {
            let (step, lost) = (b[8].min(STEPS.len() as u8 - 1), (b[9] != u8::MAX).then_some(b[9]));
            let at = u64::from_be_bytes(b[10..].try_into().expect("8"));
            Place { name: b[..8].try_into().expect("8"), step, lost: lost.map(|l| (l, at)) }
        };
        Naps { all: b.as_chunks().0.iter().take(MOST).map(one).collect(), steps }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: Name = [1; 8];
    const AWAY: Name = [2; 8];

    /// Lives for a day in a network that forgets a connection after so many seconds. It gives the times that were tried.
    fn day(n: &mut Naps, name: Name, forgets: u16, now: &mut u64) -> Vec<u16> {
        let (mut all, end) = (vec![], *now + 86_400);
        while *now < end {
            assert!(n.known(name) < forgets || n.known(name) == STEPS[0], "a call could be missed");
            let Some(s) = n.better(name, *now) else {
                *now += u64::from(n.known(name));
                continue;
            };
            all.push(s);
            *now += u64::from(s);
            if s < forgets {
                n.lasted(name, s);
            } else {
                n.lost(name, s, *now);
            }
        }
        all
    }

    #[test]
    fn it_finds_what_a_network_allows() {
        let (mut n, mut now) = (Naps::read(&[], STEPS), 1_000_000);
        assert_eq!(n.known(HOME), 100);
        assert_eq!(day(&mut n, HOME, 7200, &mut now), [240, 540, 900]);
        assert_eq!(day(&mut n, AWAY, 300, &mut now), [240, 540]);
        // Each is as it was, also after a new start of the program.
        let mut n = Naps::read(&n.write(), STEPS);
        assert_eq!((n.known(HOME), n.known(AWAY)), (900, 240));
        // Once a day the longer time is tried again, and no more often.
        for _ in 0..5 {
            assert!(day(&mut n, AWAY, 300, &mut now).len() <= 1);
        }
        assert_eq!(day(&mut n, AWAY, 7200, &mut now), [540, 900]);
        assert_eq!(day(&mut n, [3; 8], 60, &mut now), [240]);
    }

    #[test]
    fn a_network_can_change_its_mind() {
        let mut n = Naps::read(&[], STEPS);
        n.lasted(HOME, 900);
        n.lost(HOME, 900, 50);
        assert_eq!((n.known(HOME), n.better(HOME, 60)), (540, None));
        n.lost(HOME, 100, 70);
        assert_eq!((n.known(HOME), n.better(HOME, 80)), (100, None));
        assert_eq!(n.better(HOME, 70 + AGAIN), Some(240));
    }

    #[test]
    fn it_stays_small() {
        let mut n = Naps::read(&[], STEPS);
        (0..100).for_each(|i| assert_eq!(n.known([i; 8]), 100));
        assert_eq!(n.write().len(), MOST * 18);
        assert_eq!(Naps::read(&[0xff; 18 * 100], STEPS).all.len(), MOST);
        assert_eq!(Naps::read(&[0xff; 18], STEPS).known([0xff; 8]), 900);
    }
}
