//! Repair packets. Each one is a mix of all the packets in a window, and any of them can stand in for any that was lost (RFC 8681 has the
//! same idea). The window slides over several pictures, so that a row of losses can be repaired from what comes after it.
//!
//! The arithmetic is that of GF(256) with the polynomial 0x11d.

use std::collections::BTreeMap;
use std::sync::OnceLock;

/// The most packets that one repair covers.
pub const WIDE: usize = 96;
/// How many packets and repairs are kept.
const KEEP: usize = 512;
const ROWS: usize = 64;

struct Tables {
    times: Vec<[u8; 256]>,
    over: [u8; 256],
}

fn tables() -> &'static Tables {
    static T: OnceLock<Tables> = OnceLock::new();
    T.get_or_init(|| {
        let mul = |mut a: u16, mut b: u16| {
            let mut p = 0;
            while b > 0 {
                p ^= if b & 1 == 1 { a } else { 0 };
                a = a << 1 ^ if a & 0x80 != 0 { 0x11d } else { 0 };
                b >>= 1;
            }
            p as u8
        };
        let times: Vec<[u8; 256]> = (0..256).map(|a| std::array::from_fn(|b| mul(a, b as u16))).collect();
        let over = std::array::from_fn(|a| times[a].iter().position(|p| *p == 1).unwrap_or(0) as u8);
        Tables { times, over }
    })
}

/// Adds `by` times `what` to `to`, which grows if it has to.
fn add(to: &mut Vec<u8>, what: &[u8], by: u8) {
    if to.len() < what.len() {
        to.resize(what.len(), 0);
    }
    let t = &tables().times[usize::from(by)];
    to.iter_mut().zip(what).for_each(|(a, b)| *a ^= t[usize::from(*b)]);
}

fn scale(v: &mut [u8], by: u8) {
    let t = &tables().times[usize::from(by)];
    v.iter_mut().for_each(|a| *a = t[usize::from(*a)]);
}

/// The factor of a packet in a repair, never 0. Both sides work it out from the number.
fn factor(seed: u16, id: u32) -> u8 {
    let mut x = (u64::from(seed) << 32 | u64::from(id)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    x = (x ^ x >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ x >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
    ((x ^ x >> 31) % 255) as u8 + 1
}

/// With the length in front, so that packets of different lengths can be mixed.
fn framed(p: &[u8]) -> Vec<u8> {
    [&(p.len() as u16).to_be_bytes()[..], p].concat()
}

fn unframed(b: &[u8]) -> Option<&[u8]> {
    let (len, rest) = b.split_first_chunk::<2>()?;
    let (p, zeros) = rest.split_at_checked(u16::from_be_bytes(*len).into())?;
    zeros.iter().all(|z| *z == 0).then_some(p)
}

/// A mix of the packets from `first` on.
pub fn mix<'a>(seed: u16, first: u32, packets: impl Iterator<Item = &'a [u8]>) -> Vec<u8> {
    let mut out = vec![];
    for (i, p) in packets.enumerate() {
        add(&mut out, &framed(p), factor(seed, first.wrapping_add(i as u32)));
    }
    out
}

struct Row {
    /// Which packets are still missing in it, with their factors.
    of: BTreeMap<u32, u8>,
    sum: Vec<u8>,
}

/// The receiver's side.
#[derive(Default)]
pub struct Mender {
    have: BTreeMap<u32, Vec<u8>>,
    rows: Vec<Row>,
}

impl Mender {
    pub fn has(&self, id: u32) -> bool {
        self.have.contains_key(&id)
    }

    /// Takes a packet, and gives it back with all that can be worked out from it. Empty if it was there.
    pub fn packet(&mut self, id: u32, p: &[u8]) -> Vec<(u32, Vec<u8>)> {
        let newest = self.have.last_key_value().map_or(id, |l| *l.0);
        if self.has(id) || (newest > id && (newest - id) as usize >= KEEP) {
            return vec![];
        }
        self.learn(vec![(id, p.to_vec())])
    }

    /// Takes a repair, and gives what can be worked out with it.
    pub fn repair(&mut self, seed: u16, first: u32, count: usize, mixed: &[u8]) -> Vec<(u32, Vec<u8>)> {
        let newest = self.have.last_key_value().map_or(first, |l| *l.0);
        if count == 0 || count > WIDE || first.checked_add(count as u32).is_none() {
            return vec![];
        }
        // What is far away from the rest is of no use, and nobody shall fill the memory with it.
        if first.abs_diff(newest) as usize > KEEP / 2 {
            return vec![];
        }
        let mut row = Row { of: BTreeMap::new(), sum: mixed.to_vec() };
        let mut known = vec![];
        for id in first..first + count as u32 {
            match self.have.get(&id) {
                Some(p) => known.push((id, p)),
                None => drop(row.of.insert(id, factor(seed, id))),
            }
        }
        if row.of.is_empty() {
            return vec![];
        }
        for (id, p) in known {
            add(&mut row.sum, &framed(p), factor(seed, id));
        }
        self.reduce(row);
        let found = self.found();
        self.learn(found)
    }

    /// Everything that was lost before this one won't be needed any more.
    pub fn forget(&mut self, before: u32) {
        self.rows.retain(|r| r.of.keys().next().is_some_and(|k| *k >= before));
    }

    fn learn(&mut self, mut new: Vec<(u32, Vec<u8>)>) -> Vec<(u32, Vec<u8>)> {
        let mut all = vec![];
        while let Some((id, p)) = new.pop() {
            if self.has(id) {
                continue;
            }
            let f = framed(&p);
            for r in &mut self.rows {
                if let Some(by) = r.of.remove(&id) {
                    add(&mut r.sum, &f, by);
                }
            }
            self.rows.retain(|r| !r.of.is_empty());
            self.have.insert(id, p.clone());
            all.push((id, p));
            new.extend(self.found());
        }
        while self.have.len() > KEEP {
            self.have.pop_first();
        }
        let oldest = self.have.first_key_value().map_or(0, |f| *f.0);
        if self.have.len() == KEEP {
            self.forget(oldest);
        }
        all
    }

    /// Puts a row among the others, so that each row leads with a packet that no other row has.
    fn reduce(&mut self, mut row: Row) {
        for r in &self.rows {
            let lead = *r.of.first_key_value().expect("not empty").0;
            if let Some(by) = row.of.get(&lead).copied() {
                subtract(&mut row, r, by);
            }
        }
        let Some((&lead, &by)) = row.of.first_key_value() else { return };
        let over = tables().over[usize::from(by)];
        row.of.values_mut().for_each(|v| *v = tables().times[usize::from(over)][usize::from(*v)]);
        scale(&mut row.sum, over);
        for r in &mut self.rows {
            if let Some(by) = r.of.get(&lead).copied() {
                subtract(r, &row, by);
            }
        }
        if self.rows.len() == ROWS {
            self.rows.remove(0);
        }
        self.rows.push(row);
    }

    /// Rows with only one packet left.
    fn found(&mut self) -> Vec<(u32, Vec<u8>)> {
        let mut out = vec![];
        self.rows.retain(|r| {
            let (1, Some((&id, &by))) = (r.of.len(), r.of.first_key_value()) else { return !r.of.is_empty() };
            let mut b = r.sum.clone();
            scale(&mut b, tables().over[usize::from(by)]);
            // A repair that makes no sense is dropped here.
            if let Some(p) = unframed(&b) {
                out.push((id, p.to_vec()));
            }
            false
        });
        out
    }
}

/// Takes `by` times `what` from `from`. In this arithmetic that is the same as adding.
fn subtract(from: &mut Row, what: &Row, by: u8) {
    let t = &tables().times[usize::from(by)];
    for (id, v) in &what.of {
        let e = from.of.entry(*id).or_insert(0);
        *e ^= t[usize::from(*v)];
        if *e == 0 {
            from.of.remove(id);
        }
    }
    add(&mut from.sum, &what.sum, by);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packets(n: usize) -> Vec<Vec<u8>> {
        (0..n).map(|i| (0..(i * 37) % 200 + 1).map(|k| (k * 7 + i * 13) as u8).collect()).collect()
    }

    #[test]
    fn the_arithmetic_holds() {
        let t = tables();
        for a in 1..=255usize {
            assert_eq!(t.times[a][usize::from(t.over[a])], 1);
            for b in 0..=255usize {
                assert_eq!(t.times[a][b], t.times[b][a]);
                assert_eq!(t.times[a][b ^ 0x5a], t.times[a][b] ^ t.times[a][0x5a]);
            }
        }
    }

    /// As many repairs as losses are enough, almost always.
    #[test]
    fn any_repair_replaces_any_loss() {
        let all = packets(40);
        let (mut whole, mut tries) = (0, 0);
        for seed in 0..200u16 {
            let lost: Vec<u32> = (0..6).map(|k| (u32::from(seed) * 7 + k * k * 3 + k) % 40).collect();
            let mut unique = lost.clone();
            unique.sort_unstable();
            unique.dedup();
            let mut m = Mender::default();
            for (i, p) in all.iter().enumerate().filter(|(i, _)| !unique.contains(&(*i as u32))) {
                m.packet(i as u32, p);
            }
            let mut got = vec![];
            for k in 0..unique.len() as u16 {
                let s = seed * 100 + k;
                got.extend(m.repair(s, 0, 40, &mix(s, 0, all.iter().map(|p| &p[..]))));
            }
            for (id, p) in &got {
                assert_eq!(p, &all[*id as usize]);
            }
            tries += 1;
            whole += usize::from(got.len() == unique.len());
        }
        assert!(whole >= tries - 4, "{whole} of {tries}");
    }

    /// A window that moves on, with repairs that come before what they need.
    #[test]
    fn windows_slide() {
        let all = packets(300);
        let mut m = Mender::default();
        let mut have = vec![false; 300];
        let mut take = |v: Vec<(u32, Vec<u8>)>| {
            for (id, p) in v {
                assert_eq!(p, all[id as usize]);
                have[id as usize] = true;
            }
        };
        for i in 0..300usize {
            if i % 20 >= 3 {
                take(m.packet(i as u32, &all[i]));
            }
            if i % 5 == 4 {
                let first = i.saturating_sub(29);
                let s = i as u16;
                take(m.repair(
                    s,
                    first as u32,
                    i - first + 1,
                    &mix(s, first as u32, all[first..=i].iter().map(|p| &p[..])),
                ));
            }
        }
        assert!(have[..280].iter().all(|h| *h));
    }

    #[test]
    fn rubbish_does_no_harm() {
        let mut m = Mender::default();
        let mut x = 1u64;
        let mut next = move || {
            x = x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            (x >> 33) as u32
        };
        for _ in 0..20_000 {
            let body = vec![next() as u8; next() as usize % 50];
            if next() % 3 == 0 {
                m.packet(next() % 2000, &body);
            } else {
                m.repair(next() as u16, next() % 2000, next() as usize % 200, &body);
            }
            assert!(m.rows.len() <= ROWS && m.have.len() <= KEEP);
        }
        m.packet(u32::MAX, b"x");
        m.repair(1, u32::MAX, 5, b"x");
        m.repair(1, u32::MAX - 5, 5, b"x");
    }
}
