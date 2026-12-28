//! Numbers with 24 bits after the point, so that every phone gets exactly the same shot.
//!
//! Lengths are in millimetres and speeds in millimetres a second.

pub const ONE: i64 = 1 << 24;

pub type Two = (i64, i64);

pub const fn mm(n: i64) -> i64 {
    n * ONE
}

/// `n` thousandths.
pub const fn thousandths(n: i64) -> i64 {
    n * ONE / 1000
}

pub fn mul(a: i64, b: i64) -> i64 {
    ((i128::from(a) * i128::from(b)) >> 24) as i64
}

pub fn div(a: i64, b: i64) -> i64 {
    ((i128::from(a) << 24) / i128::from(b)) as i64
}

/// Good to a 65,000th, for values up to a few hundred metres.
pub fn length(a: Two) -> i64 {
    let (x, y) = ((a.0 >> 8).unsigned_abs(), (a.1 >> 8).unsigned_abs());
    ((x * x + y * y).isqrt() << 8) as i64
}

pub fn dot(a: Two, b: Two) -> i64 {
    ((i128::from(a.0) * i128::from(b.0) + i128::from(a.1) * i128::from(b.1)) >> 24) as i64
}

pub fn add(a: Two, b: Two) -> Two {
    (a.0 + b.0, a.1 + b.1)
}

pub fn sub(a: Two, b: Two) -> Two {
    (a.0 - b.0, a.1 - b.1)
}

pub fn times(a: Two, n: i64) -> Two {
    (mul(a.0, n), mul(a.1, n))
}

/// The direction of something that isn't nothing.
pub fn unit(a: Two) -> Two {
    let l = length(a).max(1);
    (div(a.0, l), div(a.1, l))
}

/// The cosine and the sine. A whole turn is 2^32.
pub fn direction(angle: u32) -> Two {
    // The part within a quarter, times half of pi, with 40 bits after the point.
    const HALF_PI: i128 = 1_727_108_826_179;
    let x = (i128::from(angle & 0x3fff_ffff) * HALF_PI) >> 30;
    let xx = (x * x) >> 40;
    let row = |mut term: i128, from: i128| {
        let mut sum = term;
        for k in 0..12 {
            term = -((term * xx) >> 40) / ((from + 2 * k) * (from + 2 * k + 1));
            sum += term;
        }
        (sum >> 16) as i64
    };
    let (c, s) = (row(1 << 40, 1), row(x, 2));
    match angle >> 30 {
        0 => (c, s),
        1 => (-s, c),
        2 => (-c, -s),
        _ => (s, -c),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn as_floats_have_it() {
        for i in 0..4000u32 {
            let a = i.wrapping_mul(1_073_741) ^ i;
            let t = f64::from(a) / 4_294_967_296.0 * std::f64::consts::TAU;
            let (c, s) = direction(a);
            assert!((c as f64 / ONE as f64 - t.cos()).abs() < 2e-7 && (s as f64 / ONE as f64 - t.sin()).abs() < 2e-7);
            let v = (mul(c, mm(i64::from(i) + 1)), mul(s, mm(i64::from(i) + 1)));
            assert!((length(v) as f64 / ONE as f64 - f64::from(i + 1)).abs() < 1e-3);
        }
        assert_eq!((mul(mm(3), mm(-2)), div(mm(-6), mm(4))), (mm(-6), -ONE * 3 / 2));
    }
}
