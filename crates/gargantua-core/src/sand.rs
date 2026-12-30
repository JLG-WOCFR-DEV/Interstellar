//! The land of the desert planet, as scene.wgsl draws it (sandLand), so that a
//! camera or a ship clears it. index.html holds the same functions. Lengths in
//! planet radii.

use crate::sea::{noise, noise_slope, smoothstep};

/// Height of the tables of rock, and how deep in the sand they stand.
const HIGH: f64 = 0.0105;
const SUNK: f64 = 0.0016;
/// Height of the dunes over their width, and half the width of the greatest.
const DUNE: f64 = 0.175;
const HALF: f64 = 0.014;
/// The lesser dunes and the swell of the ground, and a camera's room.
const SMALL: f64 = 0.0006;
const ROOM: f64 = 0.0007;
/// Clear of the land, wherever.
pub const CLEAR: f64 = 0.0102;

/// How much rock there is under q: it stands out of the sand over about 0.5.
fn rock(q: [f64; 3]) -> f64 {
    let at = |v: [f64; 3], k: f64, d: [f64; 3]| -> [f64; 3] { std::array::from_fn(|i| v[i] * k + d[i]) };
    let wide = noise(at(q, 3.7, [2.3, 6.1, 0.9]));
    let [_, x, y, z] = noise_slope(at(q, 11.0, [5.0, 8.0, 1.0]));
    let p = at(q, 15.0, [0.30 * x, 0.30 * y, 0.30 * z]);
    let next = [
        -1.64 * p[1] - 1.23 * p[2] + 1.7,
        1.64 * p[0] + 0.738 * p[1] - 0.984 * p[2] + 9.2,
        1.23 * p[0] - 0.984 * p[1] + 1.312 * p[2] + 4.1,
    ];
    0.62 * noise(p) + 0.25 * noise(next) + 0.55 * (wide - 0.5)
}

/// Lowest altitude of a camera over q: over the crests and the edges of the
/// tables, whose dunes and steps it does not follow one by one.
pub fn floor(q: [f64; 3]) -> f64 {
    let k = rock(q);
    let sand = DUNE * HALF * (0.85 * (1.0 - smoothstep(0.34, 0.60, k)) + 0.15) + SMALL;
    // With the finest of the relief (0.055) and the lead of a step on its slope.
    let stone = HIGH * ((k + 0.055 - 0.42) / 0.44 + 0.016).min(1.0) - SUNK + 0.0003;
    let b = (0.5 + 0.5 * (stone - sand) / 0.0010).clamp(0.0, 1.0);
    sand + (stone - sand) * b + 0.0010 * b * (1.0 - b) + ROOM
}

/// Altitude over q for one who asks for `want`.
pub fn fly(q: [f64; 3], want: f64) -> f64 {
    if want > CLEAR { want } else { want.max(floor(q)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sea::place;

    /// Height of a dune at a phase of its noise (duneOn), of which `grad` is the slope.
    fn dune(phase: f64, grad: [f64; 3], east: [f64; 3], widest: f64) -> (f64, f64) {
        let g2: f64 = grad.iter().map(|x| x * x).sum();
        let g = (g2 + 1e-6).sqrt();
        let long = 0.5 + 0.24 * (0..3).map(|i| grad[i] * east[i]).sum::<f64>() / g;
        let f = phase - phase.floor();
        let w = if f < long { f / long } else { (1.0 - f) / (1.0 - long) };
        (g / (g2 + 1.0 / (widest * widest)) * w * w * (1.35 - 0.35 * w), w)
    }

    /// The land of the shader for a pixel of no size.
    fn land(q: [f64; 3]) -> f64 {
        let at = |k: [f64; 3], d: [f64; 3]| noise_slope(std::array::from_fn(|i| q[i] * k[i] + d[i]));
        let bent = at([11.0; 3], [5.0, 8.0, 1.0]);
        let ridge = |n: f64, soft: f64| 0.42 - ((2.0 * n - 1.0).powi(2) + soft).sqrt();
        let by = |k: f64| [k * bent[1], k * bent[2], k * bent[3]];
        let d = by(0.6);
        let mut k = rock(q);
        k += 0.085 * (at([68.0; 3], [3.0 + d[0], 1.0 + d[1], 7.0 + d[2]])[0] - 0.5);
        k += 0.030 * ridge(at([165.0; 3], [8.0, 2.0, 5.0])[0], 0.004);
        let up = ((k - 0.42) / 0.44).clamp(0.0, 1.0) * 5.0;
        let f = up - up.floor();
        let sheer = smoothstep(0.60, 0.92, f);
        let cracks = at([430.0; 3], by(0.9))[0];
        let v = 1.3 * (2.0 * cracks - 1.0);
        let stone = HIGH * (up.floor() + 0.30 * f * (1.0 - sheer) + sheer) / 5.0 - SUNK
            + 0.00045 * ridge(cracks, 0.004)
            + 0.00016 * ridge(at([1130.0; 3], [v; 3])[0], 0.010);
        let east = [q[2] + 0.35 * bent[2], 0.35 * bent[3], -q[0] + 0.35 * bent[1]];
        let long = east.iter().map(|x| x * x).sum::<f64>().sqrt();
        let east = east.map(|x| x / long);
        let much = (1.0 - smoothstep(0.34, 0.60, k)) * 0.85 + 0.15;
        let d = by(0.22);
        let a1 = at([15.0, 9.0, 15.0], [1.0 + d[0], 4.0 + d[1], 8.0 + d[2]]);
        let a2 = at([47.0, 26.0, 47.0], [6.0, 2.0, 3.0]);
        let slope = [90.0 * a1[1] + 35.0 * a2[1], 54.0 * a1[2] + 19.5 * a2[2], 90.0 * a1[3] + 35.0 * a2[3]];
        let great = dune(6.0 * a1[0] + 0.75 * a2[0], slope, east, 0.028);
        let b1 = at([74.0, 41.0, 74.0], [0.5 * a2[1], 0.5 * a2[2], 0.5 * a2[3]]);
        let small = dune(5.0 * b1[0], [370.0 * b1[1], 205.0 * b1[2], 370.0 * b1[3]], east, 0.0060);
        let wide = at([3.7; 3], [2.3, 6.1, 0.9]);
        let sand = DUNE * much * great.0
            + 0.00014 * wide[2]
            + 0.55 * DUNE * (1.0 - 0.75 * great.1) * (0.35 + 0.65 * much) * small.0;
        let b = (0.5 + 0.5 * (stone - sand) / 0.00035).clamp(0.0, 1.0);
        sand + (stone - sand) * b + 0.00035 * b * (1.0 - b)
    }

    /// tools/test-physics.js holds index.html to the same.
    #[test]
    fn index_html_has_the_same_land() {
        for [yaw, pitch, low] in [
            [1.62, 0.55, 0.00375],
            [1.9, 0.1, 0.00316463],
            [2.0, 0.3, 0.00370703],
            [-0.4, 0.6, 0.00375],
            [0.3, 1.3, 0.00271908],
            [2.05, 0.22, 0.00330977],
            [-1.0, 0.3, 0.00518777],
        ] {
            let got = floor(place(yaw, pitch));
            assert!((got - low).abs() < 2e-8, "{yaw} {pitch}: {got}");
        }
    }

    /// Whatever the altitude asked for, the one given clears the land and has no
    /// step along the way; over the tables of rock it is the one asked for.
    #[test]
    fn flights_are_smooth_and_clear() {
        let (mut least, mut most) = (f64::MAX, 0.0f64);
        for lane in 0..12 {
            let pitch = -1.4 + 0.25 * lane as f64;
            let mut last = None::<f64>;
            for i in 0..12_000 {
                let q = place(5e-4 * i as f64, pitch);
                let (ground, low) = (land(q), floor(q));
                (least, most) = (least.min(low - ground), most.max(low));
                assert!(low < CLEAR && fly(q, 0.0110) == 0.0110 && fly(q, 0.0) == low, "{lane} {i}: {low}");
                if let Some(h) = last {
                    assert!((low - h).abs() < 3e-4, "{lane} {i}: {h} {low}");
                }
                last = Some(low);
            }
        }
        eprintln!("the floor keeps {least:.5} over the land, and goes up to {most:.5}");
        assert!(least > 0.5 * ROOM);
    }
}
