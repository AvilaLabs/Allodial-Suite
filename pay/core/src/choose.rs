//! Which coins to pay with, and whether something comes back.

use crate::rail::Who;
use crate::tx::Point;
use std::collections::{BTreeMap, BTreeSet};

/// What a transaction without coins and outputs has, and what each of them adds, in units of weight. All coins are spent with one
/// signature, and an output of taproot has a script of 34 bytes.
pub const EMPTY: u64 = 42;
pub const COIN: u64 = 230;
pub const OUT: u64 = 172;
/// An output below this isn't passed on (Bitcoin Core's limit for taproot).
pub const DUST: u64 = 330;
/// We expect that this many satoshis for 1000 units of size will be normal one day.
pub const LATER: u64 = 300_000;
/// Below this rate small coins are taken along.
pub const CHEAP: u64 = 3_000;
/// The most coins in one transaction. With more it wouldn't fit into a record of the messages.
pub const COINS_MOST: usize = 100;
const TIDY: usize = 4;
/// What a replacement has to add, for 1000 units of its size.
const MORE: u64 = 1000;

/// What so much weight costs, in satoshis. `rate` is for 1000 units of size, and one unit of size is four of weight.
pub fn cost(weight: u64, rate: u64) -> u64 {
    u64::try_from((u128::from(weight) * u128::from(rate)).div_ceil(4000)).unwrap_or(u64::MAX)
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Coin {
    pub at: Point,
    pub value: u64,
    /// Not in a block yet. Only change of our own payments is given here like that.
    pub fresh: bool,
    /// From the account of an earlier phone.
    pub old: bool,
    /// The contacts who know that this coin is ours.
    pub known_by: BTreeSet<Who>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Choice {
    pub coins: Vec<Coin>,
    pub change: Option<u64>,
    pub fee: u64,
}

/// What the transaction has besides coins that may be added.
#[derive(Clone, Copy, Default, Debug)]
pub struct Need {
    /// What goes out, without change.
    pub amount: u64,
    /// The weight of these outputs. If there are none, everything comes back as change.
    pub outs: u64,
    pub rate: u64,
    /// Weight and fee of transactions before this one that wait too, and that it has to pull along.
    pub carry: (u64, u64),
    /// It replaces one with this fee and this weight. The network takes it only if it pays that again and a little for its own size, and
    /// if it pays more for each unit of size.
    pub over: Option<(u64, u64)>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Short {
    /// What is missing, with the fee.
    pub by: u64,
    pub fee: u64,
}

impl Need {
    fn fee(&self, weight: u64) -> u64 {
        let own = cost(weight, self.rate);
        let all = cost(weight + self.carry.0, self.rate).saturating_sub(self.carry.1);
        let over = self.over.map_or(0, |(fee, had)| {
            let rate = u64::try_from(u128::from(fee) * 4000 / u128::from(had.max(1))).unwrap_or(u64::MAX);
            fee.saturating_add(cost(weight, MORE)).max(cost(weight, rate.saturating_add(MORE)))
        });
        own.max(all).max(over)
    }

    /// The fee and the change for these coins. Change that costs more to spend than it is worth goes to the fee.
    pub fn with(&self, coins: &[Coin]) -> Result<Choice, Short> {
        let sum = coins.iter().fold(0u64, |a, c| a.saturating_add(c.value));
        let bare = EMPTY + COIN * coins.len() as u64 + self.outs;
        let least = DUST.max(cost(COIN, self.rate) + 1);
        let fee = self.fee(bare + OUT);
        if let Some(change) = sum.checked_sub(self.amount.saturating_add(fee)).filter(|c| *c >= least) {
            return Ok(Choice { coins: coins.to_vec(), change: Some(change), fee });
        }
        let fee = if self.outs == 0 { fee } else { self.fee(bare) };
        let need = self.amount.saturating_add(fee);
        if sum < need || self.outs == 0 {
            return Err(Short { by: need.saturating_sub(sum).max(1), fee });
        }
        Ok(Choice { coins: coins.to_vec(), change: None, fee: sum - self.amount })
    }

    /// Adds as few as possible, the largest first, and then takes out what isn't needed.
    fn largest(&self, fixed: &[Coin], pool: &[&Coin]) -> Option<Choice> {
        let mut v = fixed.to_vec();
        let mut fresh = v.iter().any(|c| c.fresh);
        let mut done = if v.is_empty() { None } else { self.with(&v).ok() };
        for c in pool {
            if done.is_some() || v.len() >= COINS_MOST {
                break;
            }
            // Only one that waits, so that what waits is always a single row.
            if v.iter().any(|h| h.at == c.at) || c.fresh && fresh {
                continue;
            }
            fresh |= c.fresh;
            v.push((*c).clone());
            done = self.with(&v).ok();
        }
        done.as_ref()?;
        let mut i = fixed.len();
        while i < v.len() && v.len() > 1 {
            let mut less = v.clone();
            less.remove(i);
            match self.with(&less) {
                Ok(c) => (v, done) = (less, Some(c)),
                Err(_) => i += 1,
            }
        }
        done
    }
}

/// Finds coins for a payment. `fixed` have to be in it. It prefers what connects the fewest contacts, then what leaves the least in old
/// accounts, then what leaves no change that is too small to be of use later, and then what costs least.
pub fn choose(need: &Need, fixed: &[Coin], pool: &[Coin]) -> Result<Choice, Short> {
    let mut groups: BTreeMap<&BTreeSet<Who>, Vec<&Coin>> = BTreeMap::new();
    let worth = |c: &&Coin| c.value > cost(COIN, need.rate);
    for c in pool.iter().filter(worth).filter(|c| fixed.iter().all(|f| f.at != c.at)) {
        groups.entry(&c.known_by).or_default().push(c);
    }
    let mut groups: Vec<Vec<&Coin>> = groups.into_values().collect();
    let sum = |g: &[&Coin]| g.iter().fold(0u64, |a, c| a.saturating_add(c.value));
    groups.sort_by_key(|g| std::cmp::Reverse(sum(g)));
    // Every group alone, and then more and more of them together, the largest first.
    let mut pools = groups.clone();
    let mut all: Vec<&Coin> = vec![];
    for g in &groups {
        all.extend(g);
        pools.push(all.clone());
    }

    let mut found: Vec<Choice> = vec![];
    if !fixed.is_empty() {
        found.extend(need.with(fixed).ok());
    }
    let waits = fixed.iter().any(|f| f.fresh);
    for mut p in pools {
        p.sort_by_key(|c| (c.fresh, std::cmp::Reverse(c.value), c.at));
        found.extend(need.largest(fixed, &p));
        // The smallest one that is enough by itself, and the smallest that also leaves a useful rest.
        let one = |c: &&Coin| {
            if c.fresh && waits || fixed.len() >= COINS_MOST {
                return None;
            }
            need.with(&[fixed, &[(*c).clone()]].concat()).ok()
        };
        let mut small: Vec<&Coin> = p.clone();
        small.sort_by_key(|c| (c.value, c.at));
        found.extend(small.iter().find_map(one));
        found.extend(small.iter().filter_map(one).find(|c| c.change.is_some_and(|r| r >= cost(COIN, LATER))));
        // The old ones first, all of them.
        let old = p.iter().filter(|c| c.old && !c.fresh).map(|c| (*c).clone());
        let old: Vec<Coin> = fixed.iter().cloned().chain(old).take(COINS_MOST).collect();
        if old.len() > fixed.len() {
            found.extend(need.largest(&old, &p));
        }
    }
    let judge = |c: &Choice| {
        let groups: BTreeSet<&BTreeSet<Who>> = c.coins.iter().map(|c| &c.known_by).collect();
        let small = c.change.is_some_and(|r| r < cost(COIN, LATER));
        let waits = c.coins.iter().any(|c| c.fresh);
        let taken: BTreeSet<Point> = c.coins.iter().map(|c| c.at).collect();
        let left = pool.iter().filter(|p| p.old && groups.contains(&p.known_by) && !taken.contains(&p.at)).count();
        (groups.len(), waits, left, small, c.fee, c.coins.len(), taken)
    };
    let Some(best) = found.into_iter().min_by_key(judge) else {
        // Everything together isn't enough.
        let mut v = fixed.to_vec();
        all.sort_by_key(|c| (c.fresh, std::cmp::Reverse(c.value)));
        for c in all {
            if v.len() < COINS_MOST && !(c.fresh && v.iter().any(|c| c.fresh)) {
                v.push(c.clone());
            }
        }
        let none = Short { by: need.amount.max(1), fee: need.fee(EMPTY + COIN + OUT + need.outs) };
        return Err(if v.is_empty() { none } else { need.with(&v).err().unwrap_or(none) });
    };
    Ok(tidied(need, best, pool))
}

/// While it costs little, a payment takes small coins along that the same people know of.
fn tidied(need: &Need, mut best: Choice, pool: &[Coin]) -> Choice {
    if need.rate > CHEAP || best.change.is_none() || need.over.is_some() {
        return best;
    }
    let groups: BTreeSet<BTreeSet<Who>> = best.coins.iter().map(|c| c.known_by.clone()).collect();
    let mut small: Vec<&Coin> = pool
        .iter()
        .filter(|c| !c.fresh && groups.contains(&c.known_by) && best.coins.iter().all(|b| b.at != c.at))
        .filter(|c| c.value < cost(COIN, LATER) && c.value > 2 * cost(COIN, need.rate))
        .collect();
    small.sort_by_key(|c| (c.value, c.at));
    for c in small.into_iter().take(TIDY) {
        if best.coins.len() >= COINS_MOST {
            break;
        }
        match need.with(&[&best.coins[..], std::slice::from_ref(c)].concat()) {
            Ok(b) if b.change > best.change => best = b,
            _ => {}
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coin(n: u8, value: u64, by: &[Who]) -> Coin {
        Coin {
            at: Point { tx: [n; 32], n: 0 },
            value,
            fresh: false,
            old: false,
            known_by: by.iter().copied().collect(),
        }
    }

    fn need(amount: u64, rate: u64) -> Need {
        Need { amount, outs: OUT, rate, ..Need::default() }
    }

    fn values(c: &Choice) -> Vec<u64> {
        let mut v: Vec<u64> = c.coins.iter().map(|c| c.value).collect();
        v.sort_unstable();
        v
    }

    #[test]
    fn contacts_are_kept_apart() {
        let pool = [coin(1, 60_000, &[1]), coin(2, 60_000, &[2]), coin(3, 45_000, &[1]), coin(4, 200_000, &[1, 2])];
        // One coin that is enough, and leaves a rest that is of use.
        let c = choose(&need(30_000, 5_000), &[], &pool).unwrap();
        assert_eq!((values(&c), c.fee, c.change), (vec![60_000], 770, Some(29_230)));
        // Two of one contact and not one of each.
        let c = choose(&need(80_000, 5_000), &[], &pool[..3]).unwrap();
        assert_eq!(values(&c), [45_000, 60_000]);
        // Only everything together is enough.
        let c = choose(&need(340_000, 5_000), &[], &pool).unwrap();
        assert_eq!(c.coins.len(), 4);
        let fee = cost(EMPTY + 4 * COIN + OUT, 5_000);
        assert_eq!(choose(&need(365_000, 5_000), &[], &pool), Err(Short { by: fee, fee }));
    }

    #[test]
    fn no_change_that_nobody_can_use() {
        // At today's rate the rest costs more to spend than it holds.
        let c = choose(&need(50_000, 20_000), &[], &[coin(1, 53_500, &[])]).unwrap();
        assert_eq!((c.change, c.fee), (None, 3_500));
        // The larger coin costs the same and leaves something that is still of use when fees are high.
        let c = choose(&need(50_000, 5_000), &[], &[coin(1, 60_000, &[]), coin(2, 90_000, &[])]).unwrap();
        assert_eq!(values(&c), [90_000]);
        // One that fits leaves nothing at all.
        let c = choose(&need(50_000, 5_000), &[], &[coin(1, 50_700, &[]), coin(2, 90_000, &[])]).unwrap();
        assert_eq!((c.change, c.fee), (None, 700));
    }

    #[test]
    fn small_ones_go_along_while_it_is_cheap() {
        let mut pool = vec![coin(1, 100_000, &[1])];
        pool.extend((2..12).map(|n| coin(n, 2_000 + u64::from(n), &[1])));
        pool.push(coin(12, 2_000, &[2]));
        let c = choose(&need(30_000, 1_000), &[], &pool).unwrap();
        assert_eq!(values(&c), [2_002, 2_003, 2_004, 2_005, 100_000]);
        assert_eq!(choose(&need(30_000, 10_000), &[], &pool).unwrap().coins.len(), 1);
    }

    #[test]
    fn coins_of_the_old_phone_go_first() {
        let mut pool = vec![coin(1, 100_000, &[]), coin(2, 40_000, &[]), coin(3, 30_000, &[])];
        pool[1].old = true;
        pool[2].old = true;
        assert_eq!(values(&choose(&need(20_000, 10_000), &[], &pool).unwrap()), [30_000, 40_000]);
        assert_eq!(values(&choose(&need(90_000, 10_000), &[], &pool).unwrap()), [30_000, 40_000, 100_000]);
    }

    #[test]
    fn at_most_one_that_waits() {
        let mut pool = vec![coin(1, 50_000, &[]), coin(2, 50_000, &[]), coin(3, 20_000, &[])];
        pool[0].fresh = true;
        pool[1].fresh = true;
        assert_eq!(values(&choose(&need(15_000, 1_000), &[], &pool).unwrap()), [20_000]);
        assert_eq!(choose(&need(60_000, 1_000), &[], &pool).unwrap().coins.iter().filter(|c| c.fresh).count(), 1);
        assert!(choose(&need(80_000, 1_000), &[], &pool).is_err());
    }

    #[test]
    fn a_replacement_pays_more_than_before() {
        let n = Need { over: Some((5_000, 616)), ..need(10_000, 1_000) };
        let c = choose(&n, &[coin(1, 20_000, &[])], &[]).unwrap();
        assert_eq!(c.fee, 5_000 + 154);
        // With another coin it is larger, and still has to pay more for each unit.
        let n = Need { amount: 25_000, ..n };
        let c = choose(&n, &[coin(1, 20_000, &[])], &[coin(2, 90_000, &[])]).unwrap();
        assert_eq!(c.fee, cost(846, 5_000 * 4000 / 616 + 1000));
        // One that waits before it is paid for too.
        let n = Need { carry: (616, 154), ..need(10_000, 10_000) };
        assert_eq!(choose(&n, &[], &[coin(1, 20_000, &[])]).unwrap().fee, 2 * 1540 - 154);
        // It takes another coin if the rest isn't enough.
        let c = choose(&need(10_000, 100_000), &[coin(1, 20_000, &[])], &[coin(2, 90_000, &[])]).unwrap();
        assert_eq!(c.coins.len(), 2);
    }

    /// Whatever the numbers are, nothing is lost and nothing is invented.
    #[test]
    fn it_always_adds_up() {
        let mut s = 7u64;
        let mut next = |n: u64| {
            s = s.wrapping_mul(0x5851_f42d_4c95_7f2d).wrapping_add(0x1405_7b7e_f767_814f);
            (s >> 33) % n
        };
        let (mut good, mut bad) = (0, 0);
        for _ in 0..4000 {
            let n = next(12) as u8;
            let mut pool = vec![];
            for i in 0..n {
                let size = 1 << next(20);
                let c = coin(i, 400 + next(size), &[next(3) as u32]);
                pool.push(Coin { fresh: next(6) == 0, old: next(5) == 0, ..c });
            }
            let most = 1 + next(300) * 1000;
            let n = need(330 + next(200_000), 1000 + next(most));
            match choose(&n, &[], &pool) {
                Ok(c) => {
                    let sum: u64 = c.coins.iter().map(|c| c.value).sum();
                    assert_eq!(sum, n.amount + c.fee + c.change.unwrap_or(0));
                    let weight = EMPTY + COIN * c.coins.len() as u64 + OUT * (1 + u64::from(c.change.is_some()));
                    assert!(c.fee >= cost(weight, n.rate));
                    let more = cost(COIN, n.rate) + cost(OUT, n.rate) + DUST;
                    assert!(c.fee <= cost(weight, n.rate) + more, "never much more than asked");
                    assert!(c.change.is_none_or(|c| c >= DUST));
                    assert!(c.coins.iter().filter(|c| c.fresh).count() < 2);
                    let at: BTreeSet<Point> = c.coins.iter().map(|c| c.at).collect();
                    assert_eq!(at.len(), c.coins.len());
                    good += 1;
                }
                Err(e) => {
                    let each = cost(COIN, n.rate);
                    let most: u64 = pool.iter().filter(|c| !c.fresh && c.value > each).map(|c| c.value).sum();
                    let least = n.amount + cost(EMPTY + OUT, n.rate) + pool.len() as u64 * each;
                    assert!(most < least + 1, "{e:?}");
                    bad += 1;
                }
            }
        }
        assert!(good > 500 && bad > 500, "{good} {bad}");
    }
}
