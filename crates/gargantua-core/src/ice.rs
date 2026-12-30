//! The land and the frozen clouds of the ice planet, as scene.wgsl draws them
//! (iceLand, iceCloud), so that a camera or a ship clears them. Nothing moves
//! there. index.html holds the same functions. Lengths in planet radii.

use crate::sea::{noise, noise_slope};

/// Height of the ranges; middle and half thickness of the frozen clouds.
const HIGH: f64 = 0.0090;
const DECK: f64 = 0.0175;
const PLATE: f64 = 0.0042;
/// What the lumps add to the plates, and a camera's room around things.
const LUMPS: f64 = 0.0022;
const ROOM: f64 = 0.0007;
/// Clear of the land and of the plates, wherever.
pub const CLEAR: f64 = 0.0262;

/// PLANET_OCTAVE of scene.wgsl, by columns.
const OCTAVE: [[f64; 3]; 3] = [[0.0, 1.64, 1.23], [-1.64, 0.738, -0.984], [-1.23, -0.984, 1.312]];

fn turn(m: [[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2])
}

/// Height of the land over q.
pub fn land(q: [f64; 3]) -> f64 {
    let e = ((noise([6.0 * q[0] + 3.1, 6.0 * q[1] + 0.7, 6.0 * q[2] + 5.2]) - 0.32) / 0.26).clamp(0.0, 1.0);
    let range = 0.26 + 0.74 * e * e * (3.0 - 2.0 * e);
    let bend = noise([11.0 * q[0] + 5.0, 11.0 * q[1] + 8.0, 11.0 * q[2] + 1.0]) - 0.5;
    let mut p = [23.0 * q[0] + 1.9 * bend, 23.0 * q[1] - 1.3 * bend, 23.0 * q[2] + 1.6 * bend];
    let mut m = [[23.0, 0.0, 0.0], [0.0, 23.0, 0.0], [0.0, 0.0, 23.0]];
    let (mut sum, mut slope, mut amp) = (0.0, [0.0f64; 3], 0.56);
    for _ in 0..7 {
        let [n, gx, gy, gz] = noise_slope(p);
        let v = 2.0 * n - 1.0;
        let r = (v * v + 0.012).sqrt();
        let w = amp / (1.0 + 0.0020 * slope.iter().map(|x| x * x).sum::<f64>());
        sum += w * (1.0 - r);
        for (s, col) in slope.iter_mut().zip(m) {
            *s -= w * 2.0 * v / r * (gx * col[0] + gy * col[1] + gz * col[2]);
        }
        let next = turn(OCTAVE, p);
        p = [next[0] + 1.7, next[1] + 9.2, next[2] + 4.1];
        m = m.map(|col| turn(OCTAVE, col));
        amp *= 0.50;
    }
    HIGH * range * sum * sum
}

/// The plates over q: about how far inside one it lies (negative in the open),
/// and the height of their middle.
pub fn plate(q: [f64; 3]) -> (f64, f64) {
    let at = |v: [f64; 3], k: f64, d: [f64; 3]| noise(std::array::from_fn(|i| v[i] * k + d[i]));
    let [wind, lift, ..] = noise_slope([4.0 * q[0] + 8.4, 4.0 * q[1] + 2.1, 4.0 * q[2] + 1.9]);
    let wind = wind - 0.5;
    let c = [7.0 * q[0] + 1.8 * wind, 15.0 * q[1] + 2.6 * wind, 7.0 * q[2] - 1.5 * wind];
    let k = turn(OCTAVE, c);
    let chip = at(k, 3.5, [2.0, 7.0, 3.0]) - 0.5;
    let chip2 = at(k, 10.2, [6.0, 1.0, 8.0]) - 0.5;
    let deck = 0.60 * noise(c) + 0.30 * at(c, 2.7, [4.0, 1.0, 6.0]) + 0.05 + 0.10 * chip + 0.075 * chip2;
    let rift = (at(c, 1.6, [9.0, 3.0, 5.0]) - 0.5 + 0.024 * chip + 0.055 * chip2).abs();
    let side = ((deck - 0.465) * 0.100).min((rift - 0.045) * 0.080);
    (side, DECK + 0.0014 * lift)
}

/// Lowest altitude of a camera over q.
pub fn floor(q: [f64; 3]) -> f64 {
    land(q) + ROOM
}

/// Altitude over q for one who asks for `want`: above the land, and over or
/// under the plates, on the side of the deck the wish is on.
pub fn fly(q: [f64; 3], want: f64) -> f64 {
    let ground = floor(q);
    if want > CLEAR {
        return want;
    }
    let (side, mid) = plate(q);
    // How much of a plate there is: all of it from a little before its wall.
    let k = ((side + 0.0030) / 0.0020).clamp(0.0, 1.0);
    let k = k * k * (3.0 - 2.0 * k);
    let half = (PLATE + LUMPS + ROOM) * k;
    let free = if want > DECK { want.max(mid + half) } else { want.min(CLEAR + (mid - half - CLEAR) * k) };
    free.max(ground)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sea::place;

    /// Whatever the altitude asked for, the one given clears the land and has
    /// no step along the way, steep as the walls are; in the open sky and over the clouds it is the one
    /// asked for.
    #[test]
    fn flights_are_smooth_and_clear() {
        for want in [0.0010, 0.0060, 0.0170, 0.0178, 0.0230, 0.0400] {
            for lane in 0..5 {
                let pitch = -0.32 + 0.15 * lane as f64;
                let mut last = None::<f64>;
                for i in 0..10_000 {
                    let q = place(1.56 + 1e-5 * i as f64, pitch);
                    let high = fly(q, want);
                    assert!(high >= land(q) + ROOM && high < CLEAR.max(want + 1e-9), "{want} {lane} {i}: {high}");
                    if want > CLEAR {
                        assert_eq!(high, want);
                    }
                    if let Some(h) = last {
                        assert!((high - h).abs() < 5e-4, "{want} {lane} {i}: {h} {high}");
                    }
                    last = Some(high);
                }
            }
        }
    }
}
