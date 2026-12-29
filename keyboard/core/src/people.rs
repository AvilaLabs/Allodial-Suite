//! People who don't exist, and how they hit the keys. For the measurements and the tests only.
//!
//! How far a finger lands from where it was meant to is known: a finger that doesn't hurry is about 1.5 mm off (Bi, Li and Zhai, "FFitts
//! Law", CHI 2013). How many touches miss their key was counted too: 10.7 % for people who type fast with two thumbs on a small phone
//! (Yin et al., "Making touchscreen keyboards adaptive to keys, hand postures, and individuals", CHI 2013, 6.6 % with one thumb), and 4.2 %
//! with two thumbs on a large one, after the usual offsets were taken out ("Can Capacitive Touch Images Enhance Mobile Keyboard Decoding?",
//! UIST 2024). `Person::new` takes such a number and spreads the touches until that many of them miss. Everybody has a habit of their own:
//! a little too low, each thumb to its side, and some are twice as exact as others.

use crate::touch::Keys;

/// The same numbers on every computer.
#[derive(Clone)]
pub struct Dice(pub u64);

impl Dice {
    pub fn roll(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) >> 40) as f32 / (1u64 << 24) as f32
    }

    pub fn normal(&mut self) -> f32 {
        let (a, b) = (self.roll().max(1e-7), self.roll());
        (-2.0 * a.ln()).sqrt() * (std::f32::consts::TAU * b).cos()
    }
}

/// What goes wrong besides a finger that lands next to its key: a letter left out, one too many, two in the wrong order. In what people
/// leave uncorrected, there are 33 % letters left out and 11 % too many for 56 % wrong ones (Palin et al., "How do people type on mobile
/// devices?", MobileHCI 2019). Here they are a part of all letters.
#[derive(Clone, Copy)]
pub struct Slips {
    pub missing: f32,
    pub extra: f32,
    pub swapped: f32,
}

impl Slips {
    /// For somebody who misses so many keys. Whoever is in a hurry leaves more out too.
    pub fn with(missed: f32) -> Slips {
        Slips { missing: 0.004 + 0.12 * missed, extra: 0.003 + 0.05 * missed, swapped: 0.002 + 0.04 * missed }
    }
}

#[derive(Clone)]
pub struct Person {
    /// each thumb's habit, and each key's
    thumb: [(f32, f32); 2],
    key: [(f32, f32); 26],
    spread: f32,
    slips: Slips,
}

/// A finger is about as exact down as across, and a key is taller than wide.
const DOWN: f32 = 0.75;

impl Person {
    pub fn new(d: &mut Dice, spread: f32, slips: Slips) -> Person {
        let mut thumb = || (0.07 * d.normal(), 0.07 + 0.06 * d.normal());
        let thumb = [thumb(), thumb()];
        let mut key = [(0.0, 0.0); 26];
        key.iter_mut().for_each(|k| *k = (0.05 * d.normal(), 0.03 * d.normal()));
        Person { thumb, key, spread: spread * (0.25 * d.normal()).clamp(-0.6, 0.6).exp(), slips }
    }

    pub fn hit(&self, d: &mut Dice, keys: &Keys, letter: u8) -> (f32, f32) {
        let (x, y) = keys.at[letter as usize];
        let (t, k) = (self.thumb[(x >= 5.0) as usize], self.key[letter as usize]);
        // A few go wide.
        let s = self.spread * if d.roll() < 0.04 { 2.2 } else { 1.0 };
        let (mut x, mut y) = (x + t.0 + k.0 + s * d.normal(), y + t.1 + k.1 + s * DOWN * d.normal());
        x = x.clamp(0.02, 9.98);
        y = y.clamp(-0.2, 2.98);
        (x, y)
    }

    /// The touches for a word: where, and which letter was meant.
    pub fn word(&self, d: &mut Dice, keys: &Keys, letters: &[u8]) -> Vec<(f32, f32, u8)> {
        let mut out: Vec<(f32, f32, u8)> = vec![];
        for (i, l) in letters.iter().enumerate() {
            if letters.len() > 2 && i > 0 && d.roll() < self.slips.missing {
                continue;
            }
            let (x, y) = self.hit(d, keys, *l);
            out.push((x, y, *l));
            if d.roll() < self.slips.extra {
                // Half of them are the same key again, and the others the one beside it that was touched along with it.
                let (x, y) = if d.roll() < 0.5 { self.hit(d, keys, *l) } else { ((x + 0.7).min(9.9), y) };
                out.push((x, y, *l));
            }
            let n = out.len();
            if n > 1 && letters.len() > 2 && d.roll() < self.slips.swapped {
                out.swap(n - 1, n - 2);
            }
        }
        out
    }
}

/// The spread at which this part of the touches lands outside of its key, among many people.
pub fn spread_for(missed: f32) -> f32 {
    let keys = Keys::qwerty();
    let (mut a, mut b) = (0.05, 0.8);
    for _ in 0..16 {
        let s = (a + b) / 2.0;
        let mut d = Dice(7);
        let (mut n, mut off) = (0, 0);
        for _ in 0..200 {
            let p = Person::new(&mut d, s, Slips { missing: 0.0, extra: 0.0, swapped: 0.0 });
            for l in b"etaoinshrdlucmfwypvbgetaoinsh" {
                let (x, y) = p.hit(&mut d, &keys, l - b'a');
                n += 1;
                off += (keys.nearest(x, y) != l - b'a') as u32;
            }
        }
        if off as f32 / n as f32 > missed {
            b = s;
        } else {
            a = s;
        }
    }
    (a + b) / 2.0
}
