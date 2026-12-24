//! The fall (MA12): gas that leaves the disk at the ISCO and drops into the
//! hole, as scene.wgsl draws it, and the film that follows it down.
//! index.html holds the same film.

use crate::camera::{cross3, look_matrix_toward, norm3, pos_from_orbit};
use crate::physics::{GEO_M, GeodesicState, kerr_horizon_r, kerr_isco_r};
use crate::settings::Metric;

/// Matter in free fall from the ISCO, in Kerr-Schild coordinates.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Flow {
    /// dt, dr and dφ (the way the hole turns) per unit of its own time.
    pub time: f64,
    pub radial: f64,
    pub turn: f64,
    /// Energy and momentum, those of the circle at the ISCO.
    pub energy: f64,
    pub momentum: f64,
}

/// fallFlow in scene.wgsl. The energy, the momentum and the radial speed have
/// closed forms (Cunningham 1975; Mummery & Balbus 2022).
pub fn flow(r: f64, spin: f64) -> Flow {
    let (a, isco) = (spin * GEO_M, kerr_isco_r(spin));
    let energy = (1.0 - 1.0 / (3.0 * isco)).sqrt();
    let momentum = (1.0 + 2.0 * (6.0 * isco - 2.0).sqrt()) / (3.0 * 3f64.sqrt());
    let x2 = (isco / r - 1.0).max(0.0);
    let s = r * r * x2 * (x2 / (3.0 * isco)).sqrt();
    let j = momentum - a * energy;
    let q = (r * r + j * j) / (energy * (r * r + a * a) - a * momentum + s);
    Flow {
        time: (a * j + (r * r + a * a) * q + s) / (r * r),
        radial: -s / (r * r),
        turn: (j + a * q) / (r * r),
        energy,
        momentum,
    }
}

/// fallG in scene.wgsl: observed over emitted frequency, for light of energy
/// `e`, momentum `l` and Carter constant `k` that leaves the falling gas at r,
/// outwards or inwards.
pub fn shift(r: f64, spin: f64, [e, l, k]: [f64; 3], outwards: bool) -> f64 {
    let (a, m) = (spin * GEO_M, flow(r, spin));
    let ra = r * r + a * a;
    let d = ra - r;
    let (p, pm) = (e * ra - a * l, m.energy * ra - a * m.momentum);
    let j = m.momentum - a * m.energy;
    let km = r * r + j * j;
    let both = p * pm + (p * p - d * k).max(0.0).sqrt() * r * r * -m.radial;
    let radial = if outwards { both / d } else { (p * p * km + pm * pm * k - d * k * km) / both };
    r * r / (radial - (l - a * e) * j)
}

/// Length of the film, in seconds.
pub const FALL_PERIOD: f64 = 40.0;

struct Key {
    at: f64,
    yaw: f64,
    pitch: f64,
    dist: f64,
    /// The view, from the hole: to the right, the way it goes round, and up.
    turn: f64,
    lift: f64,
}

/// From the wide frame down into the gas, along its bright edge, under the
/// arch, then with the gas that falls. Distances are for a hole that does not
/// turn; the last ones shrink with the horizon.
const KEYS: [Key; 9] = [
    Key { at: 0.0, yaw: 0.00, pitch: 0.085, dist: 17.5, turn: 0.00, lift: 0.00 },
    Key { at: 6.0, yaw: 0.16, pitch: 0.088, dist: 10.6, turn: 0.05, lift: 0.00 },
    Key { at: 11.0, yaw: 0.42, pitch: 0.070, dist: 6.6, turn: 0.24, lift: 0.01 },
    Key { at: 16.0, yaw: 0.80, pitch: 0.052, dist: 4.7, turn: 0.42, lift: 0.03 },
    Key { at: 21.0, yaw: 1.30, pitch: 0.075, dist: 3.3, turn: 0.72, lift: 0.08 },
    Key { at: 26.0, yaw: 2.00, pitch: 0.084, dist: 2.35, turn: 1.10, lift: 0.14 },
    Key { at: 31.0, yaw: 3.00, pitch: 0.080, dist: 1.65, turn: 1.60, lift: 0.18 },
    Key { at: 36.0, yaw: 4.40, pitch: 0.080, dist: 1.12, turn: 2.10, lift: 0.18 },
    Key { at: 40.0, yaw: 5.60, pitch: 0.075, dist: 1.02, turn: 0.90, lift: 0.10 },
];

/// A frame of the film: the orbit it is at, the camera, and how far it is open.
pub struct Frame {
    pub orbit: [f64; 3],
    pub pos: [f64; 3],
    pub rot: [f32; 9],
    pub beta: [f32; 3],
    pub light: f64,
}

fn ease(a: f64, b: f64, x: f64) -> f64 {
    let k = ((x - a) / (b - a)).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

/// The keys joined without a stop: a cubic between two, with the slope of its
/// neighbours at each.
fn along(t: f64, value: impl Fn(&Key) -> f64) -> f64 {
    let n = KEYS.len();
    let i = KEYS.iter().rposition(|k| t >= k.at).unwrap_or(0).min(n - 2);
    let slope = |i: usize| {
        if i == 0 || i == n - 1 {
            return 0.0;
        }
        (value(&KEYS[i + 1]) - value(&KEYS[i - 1])) / (KEYS[i + 1].at - KEYS[i - 1].at)
    };
    let span = KEYS[i + 1].at - KEYS[i].at;
    let s = ((t - KEYS[i].at) / span).clamp(0.0, 1.0);
    let (s2, s3) = (s * s, s * s * s);
    value(&KEYS[i]) * (2.0 * s3 - 3.0 * s2 + 1.0)
        + value(&KEYS[i + 1]) * (3.0 * s2 - 2.0 * s3)
        + span * (slope(i) * (s3 - 2.0 * s2 + s) + slope(i + 1) * (s3 - s2))
}

/// The film `elapsed` seconds after it left the orbit `start` (yaw, pitch, dist).
pub fn film(start: [f64; 3], elapsed: f64, metric: Metric, spin: f64) -> Frame {
    let spin = if metric == Metric::Kerr { spin.clamp(0.0, 0.998) } else { 0.0 };
    let elapsed = elapsed.max(0.0);
    let t = elapsed % FALL_PERIOD;
    let join = if elapsed < FALL_PERIOD { ease(0.0, 3.0, elapsed) } else { 1.0 };
    let mix = |a: f64, b: f64| a + (b - a) * join;
    let yaw = start[0] + along(t, |k| k.yaw) * join;
    let pitch = mix(start[1], along(t, |k| k.pitch));
    let far = along(t, |k| k.dist);
    // The horizon, in the radius of the scene.
    let a = spin * GEO_M;
    let hole = kerr_horizon_r(spin).hypot(a);
    let dist = mix(start[2], far + (hole - 1.0) * (1.0 - ease(1.5, 6.0, far)));
    let pos = pos_from_orbit(yaw, pitch, dist);
    let inward = norm3(pos.map(|x| -x));
    let right = norm3([-inward[2], 0.0, inward[0]]);
    let (st, ct) = (along(t, |k| k.turn) * join).sin_cos();
    let (sl, cl) = (along(t, |k| k.lift) * join).sin_cos();
    let up = cross3(right, inward);
    let to: [f64; 3] = std::array::from_fn(|j| (inward[j] * ct + right[j] * st) * cl + up[j] * sl);
    // It lets go of its hold little by little, and ends in free fall.
    let free = ease(20.0, 30.0, t);
    let mut beta = [0f32; 3];
    let mut look = to;
    if free > 0.0 {
        let mut geo = GeodesicState::default();
        geo.init_from_pos(pos, metric, spin);
        beta = geo.observer_beta(pos, metric, spin).map(|b| (b as f64 * free) as f32);
        look = seen(to, pos, beta.map(f64::from));
    }
    Frame {
        orbit: [yaw, pitch, dist],
        pos,
        rot: look_matrix_toward(look),
        beta,
        // The eye opens to the last embers.
        light: (1.0 + 1.6 * ease(24.0, 33.0, t))
            * (if elapsed < FALL_PERIOD { 1.0 } else { ease(0.0, 1.5, t) })
            * (1.0 - ease(38.4, 39.7, t)),
    }
}

/// Where an observer moving at `beta` (launchPhoton in scene.wgsl) sees what
/// one at rest sees along `to`: ahead of it, the more the faster.
fn seen(to: [f64; 3], pos: [f64; 3], beta: [f64; 3]) -> [f64; 3] {
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let er = norm3(pos);
    let ep = norm3(cross3([0.0, 1.0, 0.0], er));
    let axes = [er, cross3(ep, er), ep];
    let n = axes.map(|e| dot(e, to));
    let b2 = dot(beta, beta).min(0.999);
    let gamma = 1.0 / (1.0 - b2).sqrt();
    let bn = dot(beta, n);
    let m: [f64; 3] = std::array::from_fn(|i| n[i] + beta[i] * (gamma * gamma / (gamma + 1.0) * bn + gamma));
    norm3(std::array::from_fn(|j| axes[0][j] * m[0] + axes[1][j] * m[1] + axes[2][j] * m[2]))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPINS: [f64; 5] = [0.0, 0.3, 0.6, 0.9, 0.98];

    /// A place and a covariant momentum in Kerr-Schild Cartesian coordinates,
    /// the axis along z: nothing here comes from the closed forms above.
    #[derive(Clone, Copy)]
    struct Body {
        x: [f64; 3],
        p: [f64; 3],
        pt: f64,
    }

    fn radius(x: [f64; 3], a: f64) -> f64 {
        let d = x[0] * x[0] + x[1] * x[1] + x[2] * x[2] - a * a;
        (0.5 * (d + (d * d + 4.0 * a * a * x[2] * x[2]).sqrt())).sqrt()
    }

    /// The null direction of the metric and its weight.
    fn null(x: [f64; 3], a: f64) -> ([f64; 3], f64) {
        let r = radius(x, a);
        let ra = r * r + a * a;
        let l = [(r * x[0] + a * x[1]) / ra, (r * x[1] - a * x[0]) / ra, x[2] / r];
        (l, r.powi(3) / (r.powi(4) + a * a * x[2] * x[2]))
    }

    /// Product of two covariant momenta at the same place.
    fn product(x: [f64; 3], a: f64, [p, q]: [([f64; 3], f64); 2]) -> f64 {
        let (l, f) = null(x, a);
        let dot = |u: [f64; 3], v: [f64; 3]| u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
        dot(p.0, q.0) - p.1 * q.1 - f * (dot(l, p.0) - p.1) * (dot(l, q.0) - q.1)
    }

    impl Body {
        fn energy(&self, x: [f64; 3], p: [f64; 3], a: f64) -> f64 {
            0.5 * product(x, a, [(p, self.pt); 2])
        }

        /// The rates of the place and the momentum, by differences of the energy.
        fn rates(&self, a: f64) -> ([f64; 3], [f64; 3]) {
            let h = 1e-5;
            let nudge = |v: [f64; 3], j: usize, d: f64| std::array::from_fn(|k| if k == j { v[k] + d } else { v[k] });
            let along = |j| self.energy(self.x, nudge(self.p, j, h), a) - self.energy(self.x, nudge(self.p, j, -h), a);
            let across = |j| self.energy(nudge(self.x, j, h), self.p, a) - self.energy(nudge(self.x, j, -h), self.p, a);
            (std::array::from_fn(|j| along(j) / (2.0 * h)), std::array::from_fn(|j| -across(j) / (2.0 * h)))
        }

        fn step(&self, a: f64, h: f64) -> Body {
            let go = |k: ([f64; 3], [f64; 3]), h: f64| Body {
                x: std::array::from_fn(|j| self.x[j] + h * k.0[j]),
                p: std::array::from_fn(|j| self.p[j] + h * k.1[j]),
                pt: self.pt,
            };
            let k1 = self.rates(a);
            let k2 = go(k1, 0.5 * h).rates(a);
            let k3 = go(k2, 0.5 * h).rates(a);
            let k4 = go(k3, h).rates(a);
            let mean = |i: fn(&([f64; 3], [f64; 3])) -> [f64; 3]| {
                std::array::from_fn(|j| (i(&k1)[j] + 2.0 * i(&k2)[j] + 2.0 * i(&k3)[j] + i(&k4)[j]) / 6.0)
            };
            go((mean(|k| k.0), mean(|k| k.1)), h)
        }

        fn radial(&self, a: f64) -> f64 {
            let v = self.rates(a).0;
            let h = 1e-5;
            let at = |s: f64| radius(std::array::from_fn(|j| self.x[j] + s * h * v[j]), a);
            (at(1.0) - at(-1.0)) / (2.0 * h)
        }
    }

    /// On the equator at r, with that energy, momentum around the axis and
    /// momentum along it: the two ways through, for a body or for light.
    fn launch(r: f64, a: f64, [e, l, up]: [f64; 3], mass2: f64) -> Option<[Body; 2]> {
        let x = [r.hypot(a), 0.0, 0.0];
        let at = |px: f64| Body { x, p: [px, l / x[0], up], pt: -e };
        // The norm is a parabola in the momentum along x.
        let norm = |px: f64| 2.0 * at(px).energy(x, at(px).p, a) + mass2;
        let (c, plus, minus) = (norm(0.0), norm(1.0), norm(-1.0));
        let (k2, k1) = (0.5 * (plus + minus) - c, 0.5 * (plus - minus));
        let d = k1 * k1 - 4.0 * k2 * c;
        (d >= 0.0).then(|| [-1.0, 1.0].map(|s| at((-k1 + s * d.sqrt()) / (2.0 * k2))))
    }

    /// The gas at the ISCO, from the angular rate of its circle alone.
    fn circle(spin: f64) -> [f64; 3] {
        let (a, r) = (spin * GEO_M, kerr_isco_r(spin));
        let rate = 1.0 / (r.powf(1.5) / 0.5f64.sqrt() + a);
        // On the equator, with the metric's weight 1/r.
        let (tt, tf, ff) = (-1.0 + 1.0 / r, -a / r, r * r + a * a + a * a / r);
        let ut = 1.0 / -(tt + 2.0 * rate * tf + rate * rate * ff);
        let ut = ut.sqrt();
        [-ut * (tt + rate * tf), ut * (tf + rate * ff), 0.0]
    }

    /// The acceptance of MA12: gas let go just inside the ISCO and followed step
    /// by step through the metric keeps to the closed forms, and light that
    /// leaves it is shifted as they say, to better than 1 %.
    #[test]
    fn falling_gas_keeps_to_the_exact_solution() {
        let (mut off, mut lights, mut speed) = (0.0f64, 0, 0.0f64);
        for spin in SPINS {
            let (a, isco, hole) = (spin * GEO_M, kerr_isco_r(spin), kerr_horizon_r(spin));
            let [e, l, _] = circle(spin);
            let m = flow(isco, spin);
            assert!((m.energy - e).abs() < 1e-9 && (m.momentum - l).abs() < 1e-9, "{spin}: {m:?} {e} {l}");
            let start = 0.96 * isco + 0.04 * hole;
            let two = launch(start, a, [e, l, 0.0], 1.0).unwrap();
            let mut gas = if two[0].radial(a) < 0.0 { two[0] } else { two[1] };
            let mut n = 0;
            loop {
                let r = radius(gas.x, a);
                if r < hole + 0.01 * (isco - hole) {
                    break;
                }
                if n % 40 == 0 {
                    let m = flow(r, spin);
                    let radial = gas.radial(a);
                    speed = speed.max((radial / m.radial - 1.0).abs());
                    // Bring it to the x axis: only the radius matters.
                    let two = launch(r, a, [e, l, 0.0], 1.0).unwrap();
                    let here = if (two[0].radial(a) - radial).abs() < (two[1].radial(a) - radial).abs() { two[0] } else { two[1] };
                    for b in [-5.0, -2.5, -1.0, 0.0, 0.7, 1.6, 2.4, 3.5] {
                        for up in [0.0, 0.8, 2.0] {
                            for light in launch(r, a, [1.0, b, up], 0.0).into_iter().flatten() {
                                let outwards = light.radial(a) > 0.0;
                                if outwards && r < 1.02 * hole {
                                    continue;
                                }
                                let g = 1.0 / -product(light.x, a, [(light.p, light.pt), (here.p, here.pt)]);
                                let carter = (r * up).powi(2) + (b - a).powi(2);
                                let ours = shift(r, spin, [1.0, b, carter], outwards);
                                off = off.max((ours / g - 1.0).abs());
                                lights += 1;
                            }
                        }
                    }
                }
                gas = gas.step(a, 0.002 * isco);
                n += 1;
                assert!(n < 100_000, "{spin}: it never falls");
            }
        }
        eprintln!("shift off {off:.2e} over {lights} rays, speed off {speed:.2e}");
        assert!(lights > 500 && off < 1e-2 && speed < 1e-2);
    }

    /// At the ISCO the falling gas is the last of the disk; at the horizon the
    /// light that climbs out of it is lost.
    #[test]
    fn falling_gas_joins_the_disk_and_the_horizon() {
        for spin in SPINS {
            let (isco, hole) = (kerr_isco_r(spin), kerr_horizon_r(spin));
            let m = flow(isco, spin);
            let rate = 1.0 / (isco.powf(1.5) / 0.5f64.sqrt() + spin * GEO_M);
            assert!(m.radial == 0.0 && (m.turn / m.time / rate - 1.0).abs() < 1e-9);
            let last = shift(hole + 1e-6, spin, [1.0, 0.0, 4.0], true);
            assert!((0.0..1e-4).contains(&last), "{spin}: {last}");
            let last = shift(hole + 1e-6, spin, [1.0, 0.0, 4.0], false);
            assert!((0.05..3.0).contains(&last), "{spin}: {last}");
        }
    }

    /// The film flows from one frame to the next, stays out of the horizon and
    /// above the gas at any spin, ends in the black and starts again there.
    #[test]
    fn the_film_goes_down_to_the_horizon() {
        for (metric, spin) in [(Metric::Kerr, 0.0), (Metric::Kerr, 0.6), (Metric::Kerr, 0.998), (Metric::Schwarzschild, 0.6)] {
            let start = [0.4, 0.08, 17.5];
            let mut last: Option<Frame> = None;
            let mut nearest = f64::MAX;
            for k in 0..(FALL_PERIOD * 120.0) as i32 {
                let f = film(start, k as f64 / 60.0, metric, spin);
                let far = f.pos.iter().map(|x| x * x).sum::<f64>().sqrt();
                let a = if metric == Metric::Kerr { spin * GEO_M } else { 0.0 };
                let hole = if metric == Metric::Kerr { kerr_horizon_r(spin) } else { 1.0 };
                nearest = nearest.min(far / hole.hypot(a));
                assert!(far > 1.005 * hole.hypot(a) && f.pos[1] > 0.05, "{spin}, frame {k}: {:?}", f.pos);
                assert!(f.beta.iter().map(|b| b * b).sum::<f32>() < 1.0 && f.rot.iter().all(|x| x.is_finite()));
                if let Some(l) = last.filter(|_| k as f64 % (FALL_PERIOD * 60.0) != 0.0) {
                    let gap = (0..3).map(|j| (f.pos[j] - l.pos[j]).powi(2)).sum::<f64>().sqrt();
                    assert!(gap < 0.035 * far, "{spin}, frame {k}: a jump of {gap}");
                    let turn = (0..9).map(|j| (f.rot[j] - l.rot[j]).abs()).fold(0.0, f32::max);
                    assert!(turn < 0.02, "{spin}, frame {k}: a turn of {turn}");
                }
                last = Some(f);
            }
            assert!(nearest < 1.06, "{spin}: no nearer than {nearest}");
            assert_eq!(film(start, 0.0, metric, spin).orbit, start);
            assert_eq!(film(start, FALL_PERIOD - 0.1, metric, spin).light, 0.0);
            assert_eq!(film(start, FALL_PERIOD, metric, spin).light, 0.0);
        }
    }

    /// tools/test-physics.js holds index.html to the same numbers.
    #[test]
    fn frames_known_to_the_other_edition() {
        for (spin, t, want) in KNOWN {
            let f = film([0.4, 0.1, 17.5], t, Metric::Kerr, spin);
            let got = [
                f.orbit[0], f.orbit[1], f.orbit[2],
                -f.rot[6] as f64, -f.rot[7] as f64, -f.rot[8] as f64,
                f.beta[0] as f64, f.beta[1] as f64, f.beta[2] as f64, f.light,
            ];
            let line = got.map(|x| format!("{x:.6}")).join(", ");
            assert!((0..10).all(|j| (got[j] - want[j]).abs() < 2e-6), "({spin:?}, {t:?}, [{line}]),");
        }
    }

    const KNOWN: [(f64, f64, [f64; 10]); 5] = [
        (0.6, 1.7, [0.410834, 0.091642, 16.897111, -0.396463, -0.091701, -0.913460, 0.000000, 0.000000, 0.000000, 1.000000]),
        (0.6, 23.4, [2.005050, 0.081007, 2.758875, -0.864978, 0.052194, -0.499088, -0.003915, 0.000003, 0.124879, 1.000000]),
        (0.6, 34.0, [4.214400, 0.080208, 1.246603, -0.398414, 0.085039, 0.913255, -0.312214, -0.009342, 0.686623, 2.600000]),
        (0.95, 38.9, [5.841019, 0.075805, 0.833192, 0.948355, -0.010954, -0.317020, -0.644675, -0.005467, 0.509394, 1.742012]),
        (0.0, 71.0, [3.400000, 0.080000, 1.650000, -0.888012, 0.064991, 0.455205, -0.260950, -0.013131, 0.699179, 2.398080]),
    ];
}
