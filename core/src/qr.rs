//! Codes to scan, as in ISO/IEC 18004: writing them, and reading them from a camera's picture. Only what the
//! invitations need: versions 1 to 13, error correction level M, letters and digits.

/// For each version at level M: check bytes in a block, and (how many blocks, data bytes in each).
const BLOCKS: [(usize, &[(usize, usize)]); 13] = [
    (10, &[(1, 16)]),
    (16, &[(1, 28)]),
    (26, &[(1, 44)]),
    (18, &[(2, 32)]),
    (24, &[(2, 43)]),
    (16, &[(4, 27)]),
    (18, &[(4, 31)]),
    (22, &[(2, 38), (2, 39)]),
    (22, &[(3, 36), (2, 37)]),
    (26, &[(4, 43), (1, 44)]),
    (30, &[(1, 50), (4, 51)]),
    (22, &[(6, 36), (2, 37)]),
    (22, &[(8, 37), (1, 38)]),
];
/// Where the small squares are.
const SQUARES: [&[usize]; 13] = [
    &[],
    &[6, 18],
    &[6, 22],
    &[6, 26],
    &[6, 30],
    &[6, 34],
    &[6, 22, 38],
    &[6, 24, 42],
    &[6, 26, 46],
    &[6, 28, 50],
    &[6, 30, 54],
    &[6, 32, 58],
    &[6, 34, 62],
];
const SIGNS: &[u8; 45] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

fn side(version: usize) -> usize {
    17 + 4 * version
}

fn data_bytes(version: usize) -> usize {
    BLOCKS[version - 1].1.iter().map(|(n, d)| n * d).sum()
}

// ---- the field with 256 elements ------------------------------------------------------------------------

struct Field {
    exp: [u8; 512],
    log: [u8; 256],
}

fn field() -> &'static Field {
    static F: std::sync::OnceLock<Field> = std::sync::OnceLock::new();
    F.get_or_init(|| {
        let (mut exp, mut log, mut x) = ([0; 512], [0; 256], 1u16);
        for i in 0..255 {
            (exp[i], exp[i + 255], log[x as usize]) = (x as u8, x as u8, i as u8);
            x <<= 1;
            if x > 255 {
                x ^= 0x11d;
            }
        }
        Field { exp, log }
    })
}

impl Field {
    fn mul(&self, a: u8, b: u8) -> u8 {
        if a == 0 || b == 0 {
            return 0;
        }
        self.exp[usize::from(self.log[usize::from(a)]) + usize::from(self.log[usize::from(b)])]
    }
    fn inv(&self, a: u8) -> u8 {
        self.exp[255 - usize::from(self.log[usize::from(a)])]
    }
    /// a^i for the generator a.
    fn pow(&self, i: usize) -> u8 {
        self.exp[i % 255]
    }
}

fn check_bytes(data: &[u8], n: usize) -> Vec<u8> {
    let f = field();
    // The generator, with the highest power left out.
    let mut g = vec![1u8];
    for i in 0..n {
        g.push(0);
        for k in (1..g.len()).rev() {
            g[k] ^= f.mul(g[k - 1], f.pow(i));
        }
    }
    let mut r = vec![0u8; n];
    for d in data {
        let top = d ^ r[0];
        r.rotate_left(1);
        r[n - 1] = 0;
        for k in 0..n {
            r[k] ^= f.mul(g[k + 1], top);
        }
    }
    r
}

/// Repairs a block in place. False if there is too much wrong with it.
fn repair(block: &mut [u8], n: usize) -> bool {
    let f = field();
    let syndromes = |b: &[u8]| -> Vec<u8> { (0..n).map(|i| b.iter().fold(0, |s, x| f.mul(s, f.pow(i)) ^ x)).collect() };
    let s = syndromes(block);
    if s.iter().all(|x| *x == 0) {
        return true;
    }
    // Berlekamp and Massey.
    let (mut c, mut b, mut l, mut m, mut last) = (vec![1u8], vec![1u8], 0usize, 1usize, 1u8);
    for i in 0..n {
        let mut d = s[i];
        for k in 1..=l.min(c.len() - 1) {
            d ^= f.mul(c[k], s[i - k]);
        }
        if d == 0 {
            m += 1;
            continue;
        }
        let t = c.clone();
        let q = f.mul(d, f.inv(last));
        c.resize(c.len().max(b.len() + m), 0);
        for (k, x) in b.iter().enumerate() {
            c[k + m] ^= f.mul(q, *x);
        }
        if 2 * l <= i {
            (l, b, last, m) = (i + 1 - l, t, d, 1);
        } else {
            m += 1;
        }
    }
    if l > n / 2 {
        return false;
    }
    // Where they are, and by how much.
    let len = block.len();
    let omega: Vec<u8> = (0..n).map(|i| (0..=i.min(c.len() - 1)).fold(0, |x, k| x ^ f.mul(c[k], s[i - k]))).collect();
    let at = |p: &[u8], x: u8| p.iter().rev().fold(0, |v, c| f.mul(v, x) ^ c);
    let mut found = 0;
    for (i, b) in block.iter_mut().enumerate() {
        let x = f.pow(255 - (len - 1 - i) % 255);
        if at(&c, x) != 0 {
            continue;
        }
        let slope: Vec<u8> = (1..c.len()).map(|k| if k % 2 == 1 { c[k] } else { 0 }).collect();
        let d = at(&slope, x);
        if d == 0 {
            return false;
        }
        // The first power of the generator is 0, which gives one more factor.
        *b ^= f.mul(f.mul(at(&omega, x), f.inv(d)), f.inv(x));
        found += 1;
    }
    found == l && syndromes(block).iter().all(|x| *x == 0)
}

// ---- the grid -------------------------------------------------------------------------------------------

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Code {
    pub side: usize,
    /// Row by row. True is dark.
    pub dark: Vec<bool>,
}

/// The parts that aren't data.
fn fixed(version: usize) -> Vec<bool> {
    let n = side(version);
    let mut f = vec![false; n * n];
    let mut fill = |x: std::ops::Range<usize>, y: std::ops::Range<usize>| {
        for y in y {
            x.clone().for_each(|x| f[y * n + x] = true);
        }
    };
    fill(0..9, 0..9);
    fill(n - 8..n, 0..9);
    fill(0..9, n - 8..n);
    fill(0..n, 6..7);
    fill(6..7, 0..n);
    if version >= 7 {
        fill(n - 11..n - 8, 0..6);
        fill(0..6, n - 11..n - 8);
    }
    for (x, y) in squares(version) {
        fill(x - 2..x + 3, y - 2..y + 3);
    }
    f
}

fn squares(version: usize) -> Vec<(usize, usize)> {
    let s = SQUARES[version - 1];
    let last = side(version) - 7;
    let all = s.iter().flat_map(|y| s.iter().map(move |x| (*x, *y)));
    all.filter(|p| !matches!(*p, (6, 6)) && *p != (6, last) && *p != (last, 6)).collect()
}

/// The places of the bits, in order.
fn path(version: usize) -> Vec<usize> {
    let (n, f) = (side(version), fixed(version));
    let mut out = vec![];
    let (mut x, mut up) = (n as i32 - 1, true);
    while x > 0 {
        if x == 6 {
            x -= 1;
        }
        for i in 0..n {
            let y = if up { n - 1 - i } else { i };
            for x in [x as usize, x as usize - 1] {
                if !f[y * n + x] {
                    out.push(y * n + x);
                }
            }
        }
        up = !up;
        x -= 2;
    }
    out
}

fn mask(k: u8, x: usize, y: usize) -> bool {
    match k {
        0 => (x + y).is_multiple_of(2),
        1 => y.is_multiple_of(2),
        2 => x.is_multiple_of(3),
        3 => (x + y).is_multiple_of(3),
        4 => (y / 2 + x / 3).is_multiple_of(2),
        5 => (x * y) % 2 + (x * y) % 3 == 0,
        6 => ((x * y) % 2 + (x * y) % 3).is_multiple_of(2),
        _ => ((x + y) % 2 + (x * y) % 3).is_multiple_of(2),
    }
}

/// 15 bits: level M is 00, then the mask, then a BCH code.
fn format(k: u8) -> u32 {
    let d = u32::from(k) << 10;
    let r = (0..5).rev().fold(d, |r, i| if r >> (i + 10) & 1 == 1 { r ^ 0x537 << i } else { r });
    (d | r) ^ 0x5412
}

fn version_bits(v: usize) -> u32 {
    let d = (v as u32) << 12;
    let r = (0..6).rev().fold(d, |r, i| if r >> (i + 12) & 1 == 1 { r ^ 0x1f25 << i } else { r });
    d | r
}

/// Where bit i of the format is, twice.
fn format_places(n: usize) -> [[(usize, usize); 15]; 2] {
    let a = std::array::from_fn(|i| match i {
        0..=5 => (8, i),
        6 => (8, 7),
        7 => (8, 8),
        8 => (7, 8),
        _ => (14 - i, 8),
    });
    let b = std::array::from_fn(|i| if i < 8 { (n - 1 - i, 8) } else { (8, n - 15 + i) });
    [a, b]
}

impl Code {
    /// For a terminal, two rows of squares in each line. It is light on dark, since most terminals are dark, and has its margin.
    pub fn text(&self) -> String {
        let n = self.side as i32;
        let dark = |x: i32, y: i32| (0..n).contains(&x) && (0..n).contains(&y) && self.dark[(y * n + x) as usize];
        let mut out = String::new();
        for y in (-2..n + 2).step_by(2) {
            out.extend((-2..n + 2).map(|x| match (dark(x, y), dark(x, y + 1)) {
                (false, false) => '\u{2588}',
                (false, true) => '\u{2580}',
                (true, false) => '\u{2584}',
                (true, true) => ' ',
            }));
            out.push('\n');
        }
        out
    }
}

pub fn write(text: &str) -> Option<Code> {
    let signs: Vec<u32> =
        text.bytes().map(|b| SIGNS.iter().position(|s| *s == b).map(|p| p as u32)).collect::<Option<_>>()?;
    let count = |v: usize| if v < 10 { 9 } else { 11 };
    let bits = 4 + signs.len() / 2 * 11 + signs.len() % 2 * 6;
    let version = (1..=BLOCKS.len()).find(|v| data_bytes(*v) * 8 >= bits + count(*v))?;
    let (mut data, mut room) = (vec![], data_bytes(version) * 8);
    let mut put = |v: u32, n: usize| {
        (0..n.min(room)).for_each(|i| data.push(v >> (n - 1 - i) & 1 == 1));
        room -= n.min(room);
    };
    put(2, 4);
    put(signs.len() as u32, count(version));
    signs.chunks(2).for_each(|c| if let [a, b] = c { put(a * 45 + b, 11) } else { put(c[0], 6) });
    put(0, 4);
    data.resize(data.len().next_multiple_of(8), false);
    let mut bytes: Vec<u8> = data.chunks(8).map(|c| c.iter().fold(0, |b, x| b << 1 | u8::from(*x))).collect();
    for i in 0..data_bytes(version) - bytes.len() {
        bytes.push([0xec, 0x11][i % 2]);
    }
    // Cut into blocks, and laid out in turns.
    let (check, groups) = BLOCKS[version - 1];
    let (mut blocks, mut rest) = (vec![], &bytes[..]);
    for (n, d) in groups {
        for _ in 0..*n {
            let (a, b) = rest.split_at(*d);
            blocks.push((a, check_bytes(a, check)));
            rest = b;
        }
    }
    let longest = groups.iter().map(|g| g.1).max()?;
    let mut all: Vec<u8> = (0..longest).flat_map(|i| blocks.iter().filter_map(move |b| b.0.get(i).copied())).collect();
    all.extend((0..check).flat_map(|i| blocks.iter().map(move |b| b.1[i])));

    let n = side(version);
    let mut base = vec![false; n * n];
    for (cx, cy) in [(3i32, 3i32), (n as i32 - 4, 3), (3, n as i32 - 4)] {
        for (dx, dy) in (-3..=3).flat_map(|y| (-3..=3).map(move |x| (x, y))) {
            let ring = i32::max(i32::abs(dx), i32::abs(dy));
            base[(cy + dy) as usize * n + (cx + dx) as usize] = ring != 2;
        }
    }
    for i in 8..n - 8 {
        (base[6 * n + i], base[i * n + 6]) = (i % 2 == 0, i % 2 == 0);
    }
    for (x, y) in squares(version) {
        for (dx, dy) in (0..5).flat_map(|y| (0..5).map(move |x| (x, y))) {
            let ring = usize::max(usize::abs_diff(dx, 2), usize::abs_diff(dy, 2));
            base[(y + dy - 2) * n + x + dx - 2] = ring != 1;
        }
    }
    base[(n - 8) * n + 8] = true;
    if version >= 7 {
        let v = version_bits(version);
        for i in 0..18 {
            let on = v >> i & 1 == 1;
            (base[i / 3 * n + n - 11 + i % 3], base[(n - 11 + i % 3) * n + i / 3]) = (on, on);
        }
    }
    let places = path(version);
    let made = (0..8u8).map(|k| {
        let mut g = base.clone();
        for (i, p) in places.iter().enumerate() {
            let bit = all.get(i / 8).is_some_and(|b| b >> (7 - i % 8) & 1 == 1);
            g[*p] = bit ^ mask(k, p % n, p / n);
        }
        for places in format_places(n) {
            for (i, (x, y)) in places.into_iter().enumerate() {
                g[y * n + x] = format(k) >> i & 1 == 1;
            }
        }
        g
    });
    let best = made.min_by_key(|g| penalty(g, n))?;
    Some(Code { side: n, dark: best })
}

/// How hard it is to read, by the rules of the standard.
fn penalty(g: &[bool], n: usize) -> usize {
    let mut p = 0;
    for turned in [false, true] {
        let at = |i: usize, k: usize| if turned { g[k * n + i] } else { g[i * n + k] };
        for i in 0..n {
            let mut run = 1;
            for k in 1..=n {
                if k < n && at(i, k) == at(i, k - 1) {
                    run += 1;
                } else {
                    p += if run >= 5 { run - 2 } else { 0 };
                    run = 1;
                }
            }
            for k in 0..n - 10 {
                let like = |s: &[u8; 11]| (0..11).all(|j| at(i, k + j) == (s[j] == b'1'));
                p += 40 * (usize::from(like(b"10111010000")) + usize::from(like(b"00001011101")));
            }
        }
    }
    for y in 0..n - 1 {
        for x in 0..n - 1 {
            let a = g[y * n + x];
            p += if [g[y * n + x + 1], g[(y + 1) * n + x], g[(y + 1) * n + x + 1]] == [a; 3] { 3 } else { 0 };
        }
    }
    let dark = g.iter().filter(|d| **d).count() * 100 / (n * n);
    p + dark.abs_diff(50) / 5 * 10
}

/// Reads a grid that was found.
fn read_grid(g: &[bool], n: usize) -> Option<String> {
    let version = (n - 17) / 4;
    // The mask whose format is nearest to what is there.
    let seen = format_places(n)
        .map(|places| places.iter().enumerate().fold(0u32, |f, (i, (x, y))| f | u32::from(g[y * n + x]) << i));
    let far = |k: u8| seen.iter().map(|s| (s ^ format(k)).count_ones()).min().unwrap_or(15);
    let k = (0..8u8).min_by_key(|k| far(*k)).filter(|k| far(*k) <= 3)?;
    let bits: Vec<bool> = path(version).iter().map(|p| g[*p] ^ mask(k, p % n, p / n)).collect();
    let bytes: Vec<u8> =
        bits.as_chunks::<8>().0.iter().map(|c| c.iter().fold(0, |b, x| b << 1 | u8::from(*x))).collect();
    let (check, groups) = BLOCKS[version - 1];
    let mut blocks: Vec<Vec<u8>> = groups.iter().flat_map(|(n, d)| (0..*n).map(|_| Vec::with_capacity(*d))).collect();
    let sizes: Vec<usize> = groups.iter().flat_map(|(n, d)| (0..*n).map(|_| *d)).collect();
    let mut all = bytes.into_iter();
    for i in 0..*sizes.iter().max()? {
        for (b, d) in blocks.iter_mut().zip(&sizes) {
            if i < *d {
                b.push(all.next()?);
            }
        }
    }
    for _ in 0..check {
        for b in &mut blocks {
            b.push(all.next()?);
        }
    }
    let mut data = vec![];
    for (b, d) in blocks.iter_mut().zip(&sizes) {
        if !repair(b, check) {
            return None;
        }
        data.extend_from_slice(&b[..*d]);
    }
    let mut at = 0;
    let mut take = |n: usize| -> Option<usize> {
        let v = (at..at + n).try_fold(0, |v, i| Some(v << 1 | usize::from(data.get(i / 8)? >> (7 - i % 8) & 1)));
        at += n;
        v
    };
    if take(4)? != 2 {
        return None;
    }
    let len = take(if version < 10 { 9 } else { 11 })?;
    let mut out = String::new();
    for i in 0..len.div_ceil(2) {
        let two = 2 * i + 1 < len;
        let v = take(if two { 11 } else { 6 })?;
        for s in if two { vec![v / 45, v % 45] } else { vec![v] } {
            out.push(char::from(*SIGNS.get(s)?));
        }
    }
    Some(out)
}

// ---- finding one in a picture ---------------------------------------------------------------------------

type Point = (f32, f32);

struct Picture {
    w: usize,
    h: usize,
    dark: Vec<bool>,
}

impl Picture {
    /// A dot is dark if it is darker than what is around it, so shadows and bright spots don't matter much.
    fn new(gray: &[u8], w: usize, h: usize) -> Picture {
        let mut sum = vec![0u32; (w + 1) * (h + 1)];
        for y in 0..h {
            let mut row = 0;
            for x in 0..w {
                row += u32::from(gray[y * w + x]);
                sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
            }
        }
        let r = (w.min(h) / 12).max(8);
        let mut dark = vec![false; w * h];
        for y in 0..h {
            let (a, b) = (y.saturating_sub(r), (y + r + 1).min(h));
            for x in 0..w {
                let (c, d) = (x.saturating_sub(r), (x + r + 1).min(w));
                let s = u64::from(sum[b * (w + 1) + d] + sum[a * (w + 1) + c])
                    - u64::from(sum[b * (w + 1) + c])
                    - u64::from(sum[a * (w + 1) + d]);
                let n = ((b - a) * (d - c)) as u64;
                dark[y * w + x] = u64::from(gray[y * w + x]) * n * 100 < s * 93;
            }
        }
        Picture { w, h, dark }
    }

    fn at(&self, x: f32, y: f32) -> bool {
        let (x, y) = (x as usize, y as usize);
        x < self.w && y < self.h && self.dark[y * self.w + x]
    }

    /// From the middle of a large square, the runs in both directions along a line: 1 1 3 1 1. Gives the middle and the
    /// width of all seven.
    fn cross(&self, x: usize, y: usize, down: bool, most: usize) -> Option<(f32, f32)> {
        let (start, end) = if down { (y, self.h) } else { (x, self.w) };
        let on = |i: usize| if down { self.dark[i * self.w + x] } else { self.dark[y * self.w + i] };
        if !on(start) {
            return None;
        }
        let mut runs = [0usize; 5];
        let (mut i, mut k) = (start as i64, 2usize);
        loop {
            let color = k.is_multiple_of(2);
            while i >= 0 && on(i as usize) == color && runs[k] <= most {
                runs[k] += 1;
                i -= 1;
            }
            if k == 0 {
                break;
            }
            k -= 1;
        }
        let first = i + 1;
        (i, k) = (start as i64 + 1, 2);
        loop {
            let color = k.is_multiple_of(2);
            while (i as usize) < end && on(i as usize) == color && runs[k] <= 2 * most {
                runs[k] += 1;
                i += 1;
            }
            if k == 4 {
                break;
            }
            k += 1;
        }
        let all = runs.iter().sum::<usize>() as f32;
        fits(&runs).then_some((
            first as f32 + all / 2.0 + (runs[0] + runs[1]) as f32 / 2.0 - (runs[3] + runs[4]) as f32 / 2.0,
            all,
        ))
    }
}

fn fits(r: &[usize; 5]) -> bool {
    let all: usize = r.iter().sum();
    let one = all as f32 / 7.0;
    let near = |v: usize, n: f32| (v as f32 - n * one).abs() <= one * 0.5 * n.max(1.2);
    all >= 7
        && r.iter().all(|v| *v > 0)
        && near(r[0], 1.0)
        && near(r[1], 1.0)
        && near(r[2], 3.0)
        && near(r[3], 1.0)
        && near(r[4], 1.0)
}

#[derive(Clone, Copy, Debug)]
struct Corner {
    x: f32,
    y: f32,
    /// The size of one dot of the code.
    dot: f32,
    seen: u32,
}

fn corners(p: &Picture) -> Vec<Corner> {
    let mut out: Vec<Corner> = vec![];
    for y in (0..p.h).step_by(if p.h > 500 { 2 } else { 1 }) {
        let row = &p.dark[y * p.w..(y + 1) * p.w];
        let (mut runs, mut x) = ([0usize; 5], 0);
        while x < p.w {
            let from = x;
            while x < p.w && row[x] == row[from] {
                x += 1;
            }
            runs.rotate_left(1);
            runs[4] = x - from;
            if !row[from] || !fits(&runs) {
                continue;
            }
            let all: usize = runs.iter().sum();
            let middle = x - runs[4] - runs[3] - runs[2] / 2 - usize::from(runs[2].is_multiple_of(2) && runs[2] > 1);
            let Some((cy, high)) = p.cross(middle, y, true, all) else { continue };
            let Some((cx, wide)) = p.cross(middle, cy as usize, false, all) else { continue };
            if high > wide * 1.8 || wide > high * 1.8 {
                continue;
            }
            let dot = (high + wide) / 14.0;
            match out.iter_mut().find(|c| (c.x - cx).abs() < 3.0 * dot && (c.y - cy).abs() < 3.0 * dot) {
                Some(c) => {
                    let n = c.seen as f32;
                    (c.x, c.y, c.dot) =
                        ((c.x * n + cx) / (n + 1.0), (c.y * n + cy) / (n + 1.0), (c.dot * n + dot) / (n + 1.0));
                    c.seen += 1;
                }
                None => out.push(Corner { x: cx, y: cy, dot, seen: 1 }),
            }
        }
    }
    out.sort_by_key(|c| std::cmp::Reverse(c.seen));
    out.truncate(12);
    out
}

/// Maps the code's own coordinates to the picture, through four points.
struct Map([f32; 8]);

impl Map {
    fn new(from: [Point; 4], to: [Point; 4]) -> Option<Map> {
        // Eight equations with eight unknowns.
        let mut m = [[0f64; 9]; 8];
        for i in 0..4 {
            let ((x, y), (u, v)) = (from[i], to[i]);
            let (x, y, u, v) = (f64::from(x), f64::from(y), f64::from(u), f64::from(v));
            m[2 * i] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y, u];
            m[2 * i + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y, v];
        }
        for c in 0..8 {
            let best = (c..8).max_by(|a, b| m[*a][c].abs().total_cmp(&m[*b][c].abs()))?;
            m.swap(c, best);
            if m[c][c].abs() < 1e-9 {
                return None;
            }
            for r in 0..8 {
                if r != c {
                    let (q, from) = (m[r][c] / m[c][c], m[c]);
                    m[r].iter_mut().zip(from).skip(c).for_each(|(to, from)| *to -= q * from);
                }
            }
        }
        Some(Map(std::array::from_fn(|i| (m[i][8] / m[i][i]) as f32)))
    }

    fn at(&self, x: f32, y: f32) -> Point {
        let a = &self.0;
        let w = a[6] * x + a[7] * y + 1.0;
        ((a[0] * x + a[1] * y + a[2]) / w, (a[3] * x + a[4] * y + a[5]) / w)
    }
}

fn sample(p: &Picture, m: &Map, n: usize) -> Vec<bool> {
    let mut g = vec![false; n * n];
    for y in 0..n {
        for x in 0..n {
            // Five places in each dot, and most of them decide.
            let vote = [(0.5, 0.5), (0.3, 0.5), (0.7, 0.5), (0.5, 0.3), (0.5, 0.7)].iter().filter(|(dx, dy)| {
                let (u, v) = m.at(x as f32 + dx, y as f32 + dy);
                u >= 0.0 && v >= 0.0 && p.at(u, v)
            });
            g[y * n + x] = vote.count() >= 3;
        }
    }
    g
}

/// How well the pattern of the three large squares and the lines between them fits.
fn score(g: &[bool], n: usize) -> usize {
    let line = (8..n - 8).filter(|i| g[6 * n + i] == (i % 2 == 0)).count()
        + (8..n - 8).filter(|i| g[i * n + 6] == (i % 2 == 0)).count();
    line * 100 / (2 * (n - 16))
}

fn try_corners(p: &Picture, c: [Corner; 3]) -> Option<String> {
    // The one across the longest side is the upper left.
    let far = |a: Corner, b: Corner| ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt();
    let d = [far(c[1], c[2]), far(c[0], c[2]), far(c[0], c[1])];
    let k = (0..3).max_by(|a, b| d[*a].total_cmp(&d[*b]))?;
    let (a, mut b, mut e) = (c[k], c[(k + 1) % 3], c[(k + 2) % 3]);
    if (b.x - a.x) * (e.y - a.y) - (b.y - a.y) * (e.x - a.x) < 0.0 {
        std::mem::swap(&mut b, &mut e);
    }
    let (ab, ae) = (far(a, b), far(a, e));
    let (long, short) = (ab.max(ae), ab.min(ae));
    let dots = [a.dot, b.dot, e.dot];
    let (most, least) = (dots.iter().copied().fold(0.0, f32::max), dots.iter().copied().fold(f32::MAX, f32::min));
    if short < 10.0 * least || long > 1.7 * short || most > 1.8 * least || d[k] > 1.9 * long || d[k] < 1.05 * long {
        return None;
    }
    // A code that is turned shows its large squares wider than they are along a row.
    let turn = {
        let (dx, dy) = ((b.x - a.x).abs(), (b.y - a.y).abs());
        dx.max(dy) / (dx * dx + dy * dy).sqrt()
    };
    let dot = dots.iter().sum::<f32>() / 3.0 * turn;
    let guess = (((ab + ae) / 2.0 / dot + 7.0 - 17.0) / 4.0).round() as i32;
    for version in [guess, guess + 1, guess - 1, guess + 2, guess - 2] {
        if !(1..=13).contains(&version) {
            continue;
        }
        let n = side(version as usize);
        let s = n as f32;
        // The fourth corner, if the picture isn't bent.
        let q = (b.x + e.x - a.x, b.y + e.y - a.y);
        let from = |u: f32| [(3.5, 3.5), (s - 3.5, 3.5), (3.5, s - 3.5), (s - u, s - u)];
        let to = |q: Point| [(a.x, a.y), (b.x, b.y), (e.x, e.y), q];
        let flat = Map::new(from(3.5), to(q))?;
        let mut tries = vec![];
        if version >= 2 {
            let (cx, cy) = flat.at(s - 6.5, s - 6.5);
            tries.extend(small_squares(p, &flat, (cx, cy), s, dot).into_iter().map(|q| (6.5, q)));
        }
        tries.push((3.5, q));
        for (u, q) in tries {
            let Some(m) = Map::new(from(u), to(q)) else { continue };
            let g = sample(p, &m, n);
            if score(&g, n) < 70 {
                continue;
            }
            if let Some(t) = read_grid(&g, n) {
                return Some(t);
            }
        }
    }
    None
}

/// The small square near the fourth corner, best ones first. With it the code can be seen at an angle.
fn small_squares(p: &Picture, flat: &Map, middle: Point, s: f32, dot: f32) -> Vec<Point> {
    // One step to the right and one down, in the picture.
    let o = flat.at(s - 6.5, s - 6.5);
    let (r, d) = (flat.at(s - 5.5, s - 6.5), flat.at(s - 6.5, s - 5.5));
    let (r, d) = ((r.0 - o.0, r.1 - o.1), (d.0 - o.0, d.1 - o.1));
    let reach = (dot * (4.0 + s / 7.0)).ceil() as i32;
    let step = (dot / 4.0).max(1.0);
    let mut all = vec![];
    let count = (reach as f32 / step) as i32;
    for (i, j) in (-count..=count).flat_map(|j| (-count..=count).map(move |i| (i, j))) {
        let (x, y) = (middle.0 + i as f32 * step, middle.1 + j as f32 * step);
        let mut good = 0i32;
        for (a, b) in (-2..=2).flat_map(|b| (-2..=2).map(move |a| (a, b))) {
            let (u, v) = (x + a as f32 * r.0 + b as f32 * d.0, y + a as f32 * r.1 + b as f32 * d.1);
            if u < 0.0 || v < 0.0 {
                return vec![];
            }
            let want = i32::max(i32::abs(a), i32::abs(b)) != 1;
            good += i32::from(p.at(u, v) == want);
        }
        if good >= 21 {
            all.push((good * 1000 - i * i - j * j, (x, y)));
        }
    }
    all.sort_by_key(|a| std::cmp::Reverse(a.0));
    // The middle of those that lie together.
    let mut out: Vec<(Point, f32, i32)> = vec![];
    for (g, (x, y)) in all {
        let room = out.len() < 6;
        match out.iter_mut().find(|o| (o.0 .0 - x).abs() < dot * 1.5 && (o.0 .1 - y).abs() < dot * 1.5) {
            Some(o) if g / 1000 >= o.2 => {
                let n = o.1;
                o.0 = ((o.0 .0 * n + x) / (n + 1.0), (o.0 .1 * n + y) / (n + 1.0));
                o.1 += 1.0;
            }
            Some(_) => {}
            None if room => out.push(((x, y), 1.0, g / 1000)),
            None => {}
        }
    }
    out.into_iter().map(|o| o.0).collect()
}

/// Reads a code from a picture in shades of gray.
pub fn read(gray: &[u8], w: usize, h: usize) -> Option<String> {
    if gray.len() < w * h || w < 21 || h < 21 || w * h > 1 << 24 {
        return None;
    }
    let p = Picture::new(&gray[..w * h], w, h);
    let c = corners(&p);
    for i in 0..c.len() {
        for j in i + 1..c.len() {
            for k in j + 1..c.len() {
                if let Some(t) = try_corners(&p, [c[i], c[j], c[k]]) {
                    return Some(t);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dice(u64);
    impl Dice {
        fn next(&mut self) -> f32 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 >> 40) as f32 / (1u64 << 24) as f32
        }
        fn text(&mut self, n: usize) -> String {
            (0..n).map(|_| char::from(SIGNS[(self.next() * 36.0) as usize])).collect()
        }
    }

    #[test]
    fn repairs_as_much_as_it_should() {
        let mut d = Dice(77);
        for n in [10usize, 16, 22, 26] {
            let data: Vec<u8> = (0..40).map(|_| (d.next() * 256.0) as u8).collect();
            let good = [&data[..], &check_bytes(&data, n)].concat();
            for wrong in 0..=n / 2 {
                let mut b = good.clone();
                let mut at: Vec<usize> = (0..b.len()).collect();
                for _ in 0..wrong {
                    let k = at.remove((d.next() * at.len() as f32) as usize);
                    b[k] ^= 1 + (d.next() * 254.0) as u8;
                }
                assert!(repair(&mut b, n), "{n} {wrong}");
                assert_eq!(b, good);
            }
        }
    }

    #[test]
    fn grids_come_back() {
        let mut d = Dice(5);
        for n in (1..=250).chain((255..=480).step_by(9)).chain([262, 263, 311, 312, 366, 367, 419, 420, 483]) {
            let t = d.text(n);
            let c = write(&t).unwrap();
            assert_eq!(read_grid(&c.dark, c.side).as_deref(), Some(&t[..]));
        }
        assert!(write("abc").is_none() && write(&"A".repeat(484)).is_none());
    }

    /// A picture as a camera would take it: turned, at an angle, with a shadow, unsharp and with noise.
    fn picture(c: &Code, d: &mut Dice, w: usize, h: usize, hard: f32) -> Vec<u8> {
        let s = c.side as f32;
        let turn = d.next() * std::f32::consts::TAU;
        let size = h as f32 * (0.55 + 0.15 * d.next());
        let (cx, cy) = (w as f32 / 2.0, h as f32 / 2.0);
        let corner = |x: f32, y: f32, d: &mut Dice| {
            let (x, y) = ((x - 0.5) * size, (y - 0.5) * size);
            let bend = size * 0.08 * hard;
            (
                cx + x * turn.cos() - y * turn.sin() + (d.next() - 0.5) * bend,
                cy + x * turn.sin() + y * turn.cos() + (d.next() - 0.5) * bend,
            )
        };
        let to = [corner(0.0, 0.0, d), corner(1.0, 0.0, d), corner(0.0, 1.0, d), corner(1.0, 1.0, d)];
        // The other way round, from the picture to the code.
        let back = Map::new(to, [(0.0, 0.0), (s, 0.0), (0.0, s), (s, s)]).unwrap();
        let (gx, gy) = (d.next() - 0.5, d.next() - 0.5);
        let mut out = vec![0f32; w * h];
        for y in 0..h {
            for x in 0..w {
                let mut v = 0.0;
                for (dx, dy) in [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)] {
                    let (u, t) = back.at(x as f32 + dx, y as f32 + dy);
                    let inside = u >= 0.0 && t >= 0.0 && u < s && t < s;
                    let quiet = u > -4.0 && t > -4.0 && u < s + 4.0 && t < s + 4.0;
                    let dark = inside && c.dark[t as usize * c.side + u as usize];
                    v += if dark {
                        40.0
                    } else if quiet {
                        210.0
                    } else {
                        120.0 + 60.0 * ((x / 23 + y / 31) % 2) as f32
                    };
                }
                let light = 1.0 + hard * (gx * (x as f32 / w as f32 - 0.5) + gy * (y as f32 / h as f32 - 0.5));
                out[y * w + x] = v / 4.0 * light + (d.next() - 0.5) * 40.0 * hard;
            }
        }
        // Unsharp.
        let at = |x: i32, y: i32| out[(y.clamp(0, h as i32 - 1) as usize) * w + x.clamp(0, w as i32 - 1) as usize];
        (0..w * h)
            .map(|i| {
                let (x, y) = ((i % w) as i32, (i / w) as i32);
                let v: f32 = (-1..=1).flat_map(|b| (-1..=1).map(move |a| (a, b))).map(|(a, b)| at(x + a, y + b)).sum();
                (v / 9.0).clamp(0.0, 255.0) as u8
            })
            .collect()
    }

    #[test]
    fn found_in_pictures() {
        let mut d = Dice(4321);
        for (len, hard, least, w, h) in [
            (40, 0.3, 39, 640, 480),
            (40, 1.0, 36, 640, 480),
            (167, 0.3, 39, 640, 480),
            (167, 1.0, 34, 640, 480),
            // An invitation with the code of a server, and a phone's camera as the app uses it.
            (300, 0.3, 39, 1280, 960),
            (300, 1.0, 34, 1280, 960),
        ] {
            let mut good = 0;
            for _ in 0..40 {
                let t = d.text(len);
                let c = write(&t).unwrap();
                let p = picture(&c, &mut d, w, h, hard);
                let r = read(&p, w, h);
                assert!(r.is_none() || r.as_deref() == Some(&t[..]));
                good += usize::from(r.is_some());
            }
            println!("{len} letters, hardness {hard}: {good} of 40");
            assert!(good >= least, "{len} {hard}: {good}");
        }
    }

    #[test]
    fn nothing_in_noise() {
        let mut d = Dice(99);
        for i in 0..20 {
            let p: Vec<u8> =
                (0..320 * 240).map(|k| if (k / 7 + i) % 3 == 0 { 0 } else { (d.next() * 255.0) as u8 }).collect();
            assert_eq!(read(&p, 320, 240), None);
        }
        assert_eq!(read(&[], 0, 0), None);
        assert_eq!(read(&[0; 100], 640, 480), None);
    }
}
