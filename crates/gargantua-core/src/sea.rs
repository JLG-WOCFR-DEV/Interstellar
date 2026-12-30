//! The giant waves of the ocean planet, as scene.wgsl draws them (swellAt),
//! so that the camera and the ship can run before one and ride over it.
//! index.html holds the same functions. Lengths in planet radii.

use std::f64::consts::{PI, TAU};

/// Angle between two waves, their pace (turns of WAVE_GAP per second of disk
/// time) and the height the crests are counted in.
const WAVE_GAP: f64 = TAU / 18.0;
const WAVE_RATE: f64 = 0.004;
const WAVE_HIGH: f64 = 0.0075;
/// Lowest a camera flies, and how much higher than a crest it passes.
pub const SKIM: f64 = 0.0024;
const OVER: f64 = 1.16;
/// Bearings the sea view may take: Gargantua stands low over the horizon.
const VIEW_YAW: f64 = 1.62;
/// Where the wave would leave the hole behind the horizon, the view lets it by.
pub const VIEW_END: f64 = 1.54;
/// How far before the crest the view runs, in heights of the wave.
pub const AHEAD: f64 = 3.9;

/// cellHash and the lattice of noise.wgsl.
fn cell(c: [f64; 3]) -> f64 {
    let mut p = c.map(|x| (x.rem_euclid(16.0) * 0.1031).fract());
    let d = p[0] * (p[2] + 31.32) + p[1] * (p[1] + 31.32) + p[2] * (p[0] + 31.32);
    p = p.map(|x| x + d);
    ((p[0] + p[1]) * p[2]).fract()
}

/// The volume noise as the shader reads it: four texels a cell, linear between
/// them. The exact noise would move a crest by half its height.
pub(crate) fn noise(p: [f64; 3]) -> f64 {
    // Along each axis, the first of three lattice nodes and their weights.
    let axis = p.map(|x| {
        let t = 4.0 * x - 0.5;
        let first = (t.floor() + 0.5) / 4.0;
        let node = first.floor();
        let mut w = [0.0; 3];
        for (at, share) in [(first, 1.0 - (t - t.floor())), (first + 0.25, t - t.floor())] {
            let k = (at.floor() - node) as usize;
            let f = at - at.floor();
            let e = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
            w[k] += share * (1.0 - e);
            w[k + 1] += share * e;
        }
        (node, w)
    });
    let [(x, wx), (y, wy), (z, wz)] = axis;
    let mut sum = 0.0;
    for i in 0..27 {
        let [a, b, c] = [i % 3, i / 3 % 3, i / 9];
        let w = wx[a] * wy[b] * wz[c];
        if w != 0.0 {
            sum += w * cell([x + a as f64, y + b as f64, z + c as f64]);
        }
    }
    sum
}

/// The same with its slope, which the texture holds apart: exact at the texels,
/// linear between them.
pub(crate) fn noise_slope(p: [f64; 3]) -> [f64; 4] {
    let t = p.map(|x| 4.0 * x - 0.5);
    let mut sum = [0.0; 4];
    for corner in 0..8 {
        let step: [f64; 3] = std::array::from_fn(|i| (corner >> i & 1) as f64);
        let share: f64 = (0..3).map(|i| 1.0 - (t[i] - t[i].floor() - step[i]).abs()).product();
        let at: [f64; 3] = std::array::from_fn(|i| (t[i].floor() + step[i] + 0.5) / 4.0);
        let node = at.map(f64::floor);
        let f: [f64; 3] = std::array::from_fn(|i| at[i] - node[i]);
        let e = f.map(|f| f * f * f * (f * (f * 6.0 - 15.0) + 10.0));
        let de = f.map(|f| 30.0 * f * f * (f * (f - 2.0) + 1.0));
        for k in 0..8 {
            let high: [bool; 3] = std::array::from_fn(|i| k >> i & 1 == 1);
            let c = cell(std::array::from_fn(|i| node[i] + high[i] as u8 as f64));
            let w: [f64; 3] = std::array::from_fn(|i| if high[i] { e[i] } else { 1.0 - e[i] });
            let dw: [f64; 3] = std::array::from_fn(|i| if high[i] { de[i] } else { -de[i] });
            sum[0] += share * c * w[0] * w[1] * w[2];
            sum[1] += share * c * dw[0] * w[1] * w[2];
            sum[2] += share * c * w[0] * dw[1] * w[2];
            sum[3] += share * c * w[0] * w[1] * dw[2];
        }
    }
    sum
}

pub(crate) fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let k = ((x - a) / (b - a)).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

/// A wave seen from a place: how far ahead of its crest the place lies, how
/// high the crest is, how much it breaks (0 to 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Swell {
    pub s: f64,
    pub high: f64,
    pub breaks: f64,
}

/// Place on the sphere (x towards the hole, y the orbit normal) for a camera.
pub fn place(yaw: f64, pitch: f64) -> [f64; 3] {
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    [-cp * cy, sp, cp * sy]
}

pub fn swell(q: [f64; 3], time: f64) -> Swell {
    let at = |k: f64| q.map(|x| x * k);
    let n = at(2.3);
    let train = smoothstep(0.30, 0.52, noise([n[0], n[1], n[2] + 2.0])) * (1.0 - smoothstep(0.50, 0.92, q[1].abs()));
    if train <= 0.0 {
        return Swell { s: 1.0, high: 0.0, breaks: 0.0 };
    }
    let along = q[2].atan2(q[0]) - 0.55 * q[1] * q[1]
        + 0.20 * noise(at(2.6))
        + 0.035 * noise(at(8.0))
        + 0.008 * noise(at(27.0));
    let turns = along / WAVE_GAP - time * WAVE_RATE - 0.488;
    let lane = turns.floor().rem_euclid(18.0);
    let crest = 0.60
        + 0.62 * noise([lane * 5.3 + 0.5, q[1] * 9.0, 3.7])
        + 0.20 * (noise([lane * 3.1, q[1] * 41.0, 8.2]) - 0.5);
    Swell {
        s: (turns - turns.floor() - 0.5) * WAVE_GAP * (1.0 - q[1] * q[1]).sqrt(),
        high: WAVE_HIGH * train * crest,
        breaks: smoothstep(0.36, 0.64, noise([lane * 7.7, q[1] * 26.0 + time * 0.02, time * 0.01])),
    }
}

/// Lowest altitude to fly at over q: the wave lifts what it catches.
pub fn floor(q: [f64; 3], time: f64) -> f64 {
    let w = swell(q, time);
    if w.high < 1e-5 {
        return SKIM;
    }
    let x = w.s / w.high;
    let lift = if x > 0.0 {
        1.0 - smoothstep(1.35, 2.6, x)
    } else {
        let back = smoothstep(-6.5, 0.0, x);
        back * back
    };
    SKIM + (OVER * w.high - SKIM).max(0.0) * lift
}

/// Yaw at which a camera of that pitch flies `ahead` heights before the crest
/// of the wave nearest to `yaw`.
pub fn before(yaw: f64, pitch: f64, ahead: f64, time: f64) -> f64 {
    let mut yaw = yaw;
    for _ in 0..16 {
        let w = swell(place(yaw, pitch), time);
        if w.high < 1e-5 {
            break;
        }
        yaw += 0.7 * (w.s - ahead * w.high);
    }
    yaw
}

/// Yaw and pitch of the sea view: before the tallest wave where Gargantua
/// stands over the horizon.
pub fn view(time: f64) -> (f64, f64) {
    let mut best = (f64::MIN, VIEW_YAW + 0.5 * WAVE_GAP, 0.06);
    for i in 0..25 {
        let pitch = -0.36 + 0.03 * i as f64;
        let yaw = before(VIEW_YAW + 0.5 * WAVE_GAP, pitch, AHEAD, time);
        let yaw = yaw - ((yaw - VIEW_YAW) / WAVE_GAP).floor() * WAVE_GAP;
        let yaw = before(yaw, pitch, AHEAD, time);
        let w = swell(place(yaw, pitch), time);
        let score = w.high / WAVE_HIGH + 0.35 * w.breaks - 0.4 * (pitch - 0.06).abs();
        if yaw > VIEW_END + 0.04 && yaw < PI - 1.1 && w.high > 0.0 && score > best.0 {
            best = (score, yaw, pitch);
        }
    }
    (best.1, best.2)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Time, yaw and pitch of the view, then s, height and floor 0.02 nearer the
    /// crest. tools/test-physics.js holds index.html to the same numbers.
    #[test]
    fn index_html_has_the_same_sea() {
        for [t, yaw, pitch, s, high, low] in SEA_SAMPLES {
            let (y, p) = view(t);
            let q = place(y + 0.02, p);
            let w = swell(q, t);
            for (got, want, by) in [(y, yaw, 2e-6), (p, pitch, 1e-9), (w.s, s, 2e-6), (w.high, high, 2e-7), (floor(q, t), low, 2e-7)] {
                assert!((got - want).abs() < by, "{t}: {got} {want}");
            }
        }
    }
    const SEA_SAMPLES: [[f64; 6]; 4] = [
        [0.0, 1.807576, -0.09, 0.011673, 0.0086085, 0.0099853],
        [37.0, 1.765255, -0.09, 0.008737, 0.0086085, 0.0099858],
        [150.0, 1.623321, -0.09, 0.012561, 0.0083992, 0.0094678],
        [400.0, 1.628537, -0.18, 0.010161, 0.0079255, 0.0091936],
    ];

    /// At any time a tall wave is there, at the asked distance, and a camera
    /// let by it is lifted over its crest without a jump.
    #[test]
    fn a_wave_to_run_before_and_to_ride() {
        for k in 0..60 {
            let t = k as f64 * 7.0;
            let (yaw, pitch) = view(t);
            let w = swell(place(yaw, pitch), t);
            assert!((VIEW_END..2.05).contains(&yaw), "{t}: {yaw}");
            assert!(w.high > 0.6 * WAVE_HIGH, "{t}: {w:?}");
            assert!((w.s / w.high - AHEAD).abs() < 0.1, "{t}: {w:?}");
        }
        let (yaw, pitch) = view(37.0);
        let q = place(yaw, pitch);
        let (mut last, mut top, mut rise) = (floor(q, 37.0), 0.0f64, 0.0f64);
        for i in 1..6000 {
            let t = 37.0 + i as f64 / 60.0;
            let (h, w) = (floor(q, t), swell(q, t));
            rise = rise.max((h - last).abs());
            top = top.max(h);
            // Over the crest and what it throws ahead.
            if (-0.5..1.35).contains(&(w.s / w.high)) {
                assert!(h > 1.1 * w.high, "{t}: {h} {w:?}");
            }
            last = h;
        }
        assert!(top > 0.005 && rise < 5e-5, "{top} {rise}");
        assert!(last < 0.5 * top);
    }
}
