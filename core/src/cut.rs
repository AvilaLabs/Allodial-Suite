//! Cuts bytes into pieces at places that depend on what is in them, so that a change only makes new pieces where it was made.
//! What is being written is kept on the computer every few seconds, and this way only what is new has to be written there.

const LEAST: usize = 4 << 10;
const MOST: usize = 64 << 10;
/// Zeros in all of these bits come once in 8,192 places. They are high ones, which depend on the 50 bytes before.
const MASK: u64 = 0x1fff << 50;

/// A number for each byte, from a fixed sequence that has no meaning.
const GEAR: [u64; 256] = {
    let (mut t, mut i, mut s) = ([0; 256], 0, 0x9e37_79b9_7f4a_7c15u64);
    while i < 256 {
        s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = s;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        t[i] = z ^ (z >> 31);
        i += 1;
    }
    t
};

/// The pieces, which are all of the bytes in their order.
pub fn cut(mut b: &[u8]) -> Vec<&[u8]> {
    let mut out = Vec::new();
    while !b.is_empty() {
        let most = b.len().min(MOST);
        let mut n = most;
        let mut h = 0u64;
        for (i, x) in b[..most].iter().enumerate().skip(LEAST.min(most)) {
            h = (h << 1).wrapping_add(GEAR[*x as usize]);
            if h & MASK == 0 {
                n = i + 1;
                break;
            }
        }
        let (piece, rest) = b.split_at(n);
        out.push(piece);
        b = rest;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn noise(n: usize, mut s: u64) -> Vec<u8> {
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s as u8
        };
        (0..n).map(|_| next()).collect()
    }

    #[test]
    fn nothing_is_lost_and_no_piece_is_too_large() {
        for b in [vec![], vec![7], vec![0; 300_000], noise(LEAST, 1), noise(LEAST + 1, 2), noise(1_000_000, 3)] {
            let p = cut(&b);
            assert_eq!(p.concat(), b);
            assert!(p.iter().all(|x| !x.is_empty() && x.len() <= MOST));
            assert!(p.iter().rev().skip(1).all(|x| x.len() > LEAST));
        }
        let b = noise(4_000_000, 4);
        let n = cut(&b).len();
        assert!((150..600).contains(&n), "{n} pieces");
    }

    /// Something put in, taken out or changed anywhere only makes a few new pieces.
    #[test]
    fn a_small_change_makes_few_new_pieces() {
        let old = noise(3_000_000, 5);
        let have: HashSet<&[u8]> = cut(&old).into_iter().collect();
        for at in [0, 1, 5000, 1_234_567, 2_999_999] {
            for (out, put) in [(0, 1), (1, 0), (1, 1), (700, 90_000), (0, 3)] {
                let mut new = old.clone();
                new.splice(at..(at + out).min(old.len()), noise(put, 6));
                let p = cut(&new);
                let fresh: usize = p.iter().filter(|x| !have.contains(*x)).map(|x| x.len()).sum();
                assert!(fresh <= put + 4 * MOST, "{fresh} new bytes for {put} at {at}");
            }
        }
    }
}
