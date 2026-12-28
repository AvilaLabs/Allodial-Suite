//! What the games on squares have in common.

/// The squares of the first row of at least `long` that has the same stone all along. 0 is an empty square.
pub fn row(b: &[u8], wide: usize, long: usize) -> Option<Vec<usize>> {
    let high = b.len() / wide;
    let at = |x: i32, y: i32| {
        let inside = (0..wide as i32).contains(&x) && (0..high as i32).contains(&y);
        inside.then(|| b[y as usize * wide + x as usize]).filter(|s| *s != 0)
    };
    for i in 0..b.len() {
        let (x, y) = ((i % wide) as i32, (i / wide) as i32);
        let Some(s) = at(x, y) else { continue };
        for (dx, dy) in [(1, 0), (0, 1), (1, 1), (-1, 1)] {
            let n = (0..).take_while(|k| at(x + dx * k, y + dy * k) == Some(s)).count();
            if n >= long {
                return Some((0..n as i32).map(|k| ((y + dy * k) * wide as i32 + x + dx * k) as usize).collect());
            }
        }
    }
    None
}

pub fn list<T: ToString>(of: impl IntoIterator<Item = T>) -> String {
    of.into_iter().map(|n| n.to_string()).collect::<Vec<_>>().join(" ")
}
