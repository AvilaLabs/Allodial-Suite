//! Which key a finger meant. Every key has a cloud of touches around it instead of an edge, and the cloud moves to where this person's
//! thumbs really come down.
//!
//! Lengths are in keys: one across is the width of a letter, one down is the height of a row. The first row has its middle at 0.5.

pub const LETTERS: usize = 26;
/// In a row of costs, the space bar stands after the letters.
pub const SPACE: usize = 26;
/// More than this it never costs to have hit the wrong key. Whoever hits one that is far away has thought of the wrong letter.
pub const FAR: f32 = 7.5;

pub type Costs = [f32; LETTERS + 1];

/// Where the keys are.
#[derive(Clone, Debug)]
pub struct Keys {
    pub at: [(f32, f32); LETTERS],
    /// left, right and top of the space bar
    pub space: (f32, f32, f32),
}

impl Keys {
    /// Ten, nine and seven keys, the second row half a key in and the third one and a half.
    pub fn qwerty() -> Keys {
        let mut at = [(0.0, 0.0); LETTERS];
        for (row, (letters, left)) in [("qwertyuiop", 0.5), ("asdfghjkl", 1.0), ("zxcvbnm", 2.0)].iter().enumerate() {
            for (i, l) in letters.bytes().enumerate() {
                at[(l - b'a') as usize] = (left + i as f32, row as f32 + 0.5);
            }
        }
        Keys { at, space: (3.0, 7.0, 3.0) }
    }

    /// The letter whose key is drawn there, or the nearest one.
    pub fn nearest(&self, x: f32, y: f32) -> u8 {
        let d = |k: usize| {
            let (kx, ky) = self.at[k];
            let row = if (y - ky).abs() <= 0.5 { 0.0 } else { 100.0 * (y - ky).abs() };
            row + (x - kx).abs()
        };
        (0..LETTERS).min_by(|a, b| d(*a).total_cmp(&d(*b))).unwrap() as u8
    }
}

/// How one key is hit: how often that was seen, and the sums that its middle and spread come from.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Cloud {
    pub n: f32,
    pub x: f32,
    pub y: f32,
    pub xx: f32,
    pub yy: f32,
}

/// Counts older than about this many touches of a key fade away, so that a new way to hold the phone is learned.
const MEMORY: f32 = 400.0;
/// How many touches of a key it takes until its own cloud counts as much as the one of its half of the keyboard.
const TRUST: f32 = 12.0;
/// The same for the half of the keyboard against what holds for everybody.
const TRUST_HALF: f32 = 25.0;
/// The spread before anything is known, across and down.
const SPREAD: (f32, f32) = (0.29, 0.24);
/// Thumbs come down a little lower than people think, on every phone that was ever measured.
const LOW: f32 = 0.05;
/// Some touches go wide: this part of them, and this much wider.
const WIDE: (f32, f32) = (0.06, 2.4);

/// How a person hits the keys.
#[derive(Clone, Debug, PartialEq)]
pub struct Hand {
    pub keys: [Cloud; LETTERS],
}

impl Default for Hand {
    fn default() -> Self {
        Hand { keys: [Cloud::default(); LETTERS] }
    }
}

/// The clouds as they are used, worked out from a `Hand` once and not at every touch.
#[derive(Clone, Debug)]
pub struct Aim {
    /// for each key: middle across and down, and one over the spread across and down
    keys: [(f32, f32, f32, f32); LETTERS],
}

impl Hand {
    /// A touch at this distance from the middle of the key that was meant.
    pub fn learn(&mut self, letter: u8, dx: f32, dy: f32) {
        if dx.abs() > 1.2 || dy.abs() > 1.0 {
            return;
        }
        let c = &mut self.keys[letter as usize];
        if c.n >= MEMORY {
            let f = 1.0 - 1.0 / MEMORY;
            *c = Cloud { n: c.n * f, x: c.x * f, y: c.y * f, xx: c.xx * f, yy: c.yy * f };
        }
        c.n += 1.0;
        c.x += dx;
        c.y += dy;
        c.xx += dx * dx;
        c.yy += dy * dy;
    }

    pub fn aim(&self, keys: &Keys) -> Aim {
        // Each thumb has a habit of its own, and a key that is seldom hit takes over the one of its thumb.
        let mut half = [Cloud::default(); 2];
        for (k, c) in self.keys.iter().enumerate() {
            let h = &mut half[(keys.at[k].0 >= 5.0) as usize];
            // No key counts more than others only because it is hit more often.
            let f = if c.n > 40.0 { 40.0 / c.n } else { 1.0 };
            *h = Cloud {
                n: h.n + c.n * f,
                x: h.x + c.x * f,
                y: h.y + c.y * f,
                xx: h.xx + c.xx * f,
                yy: h.yy + c.yy * f,
            };
        }
        let all = (half[0].n + half[1].n).max(0.0);
        let mean = |sum: f32, n: f32, or: f32, trust: f32| (sum + or * trust) / (n + trust);
        let hx = half.map(|h| mean(h.x, h.n, 0.0, TRUST_HALF));
        let hy = half.map(|h| mean(h.y, h.n, LOW, TRUST_HALF));
        // One spread for the whole keyboard, around the middle of each key's own cloud.
        let (mut vx, mut vy) = (0.0, 0.0);
        let mut out = Aim { keys: [(0.0, 0.0, 1.0, 1.0); LETTERS] };
        for (k, c) in self.keys.iter().enumerate() {
            let h = (keys.at[k].0 >= 5.0) as usize;
            let (mx, my) = (mean(c.x, c.n, hx[h], TRUST), mean(c.y, c.n, hy[h], TRUST));
            let f = if c.n > 40.0 { 40.0 / c.n } else { 1.0 };
            vx += (c.xx - 2.0 * mx * c.x + c.n * mx * mx) * f;
            vy += (c.yy - 2.0 * my * c.y + c.n * my * my) * f;
            out.keys[k].0 = keys.at[k].0 + mx;
            out.keys[k].1 = keys.at[k].1 + my;
        }
        const HELD: f32 = 60.0;
        let sx = ((vx + SPREAD.0 * SPREAD.0 * HELD) / (all + HELD)).sqrt().clamp(0.18, 0.5);
        let sy = ((vy + SPREAD.1 * SPREAD.1 * HELD) / (all + HELD)).sqrt().clamp(0.15, 0.45);
        for k in &mut out.keys {
            (k.2, k.3) = (1.0 / sx, 1.0 / sy);
        }
        out
    }

    pub fn touches(&self) -> f32 {
        self.keys.iter().map(|c| c.n).sum()
    }
}

/// Minus the logarithm of a bell curve that has a second, wider one under it. 0 in the middle.
fn bell(d2: f32) -> f32 {
    if d2 > 40.0 {
        return d2 / (2.0 * WIDE.1 * WIDE.1) + 4.5;
    }
    let part = WIDE.0 / (WIDE.1 * WIDE.1);
    let p = (1.0 - WIDE.0) * (-0.5 * d2).exp() + part * (-0.5 * d2 / (WIDE.1 * WIDE.1)).exp();
    -(p / (1.0 - WIDE.0 + part)).ln()
}

impl Aim {
    /// What it costs to say that this touch was meant for each of the letters or for the space bar. The likeliest has 0.
    pub fn costs(&self, keys: &Keys, x: f32, y: f32) -> Costs {
        let mut c = [0.0; LETTERS + 1];
        let mut least = f32::MAX;
        for (k, (kx, ky, ix, iy)) in self.keys.iter().enumerate() {
            let (dx, dy) = ((x - kx) * ix, (y - ky) * iy);
            c[k] = bell(dx * dx + dy * dy);
            least = least.min(c[k]);
        }
        let (l, r, top) = keys.space;
        let (_, _, ix, iy) = self.keys[0];
        let dx = if x < l { l - x } else { (x - r).max(0.0) } * ix;
        let dy = (top + 0.3 - y).max(0.0) * iy;
        c[SPACE] = bell(dx * dx + dy * dy);
        least = least.min(c[SPACE]);
        c.iter_mut().for_each(|c| *c = (*c - least).min(FAR));
        c
    }

    /// The middle of a key's cloud.
    pub fn middle(&self, letter: u8) -> (f32, f32) {
        let k = self.keys[letter as usize];
        (k.0, k.1)
    }

    /// The spread, across and down.
    pub fn spread(&self) -> (f32, f32) {
        (1.0 / self.keys[0].2, 1.0 / self.keys[0].3)
    }
}
