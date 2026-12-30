//! The Pillars of Creation (docs/roadmap/NEBULEUSE.md): the camera that turns
//! around a point and flies among them, and the guided flight. Lengths are those
//! of nebula.wgsl, a cube from -1 to 1; index.html holds the same camera.

use crate::camera::{FreeKeys, look_matrix_toward, norm3, pos_from_orbit, smootherstep};
use crate::sea::smoothstep;

/// Exposure against the hole's: 1 / (GAIN of nebula.wgsl × the usual exposure).
pub const EXPO: f64 = 4.0;
/// Light-years in one unit: the tallest pillar is about five of them high.
pub const LIGHT_YEARS: f64 = 4.0;
/// The young cluster whose light carves the pillars, as in nebula.wgsl.
pub const CLUSTER: [f64; 3] = [0.16, 0.76, -0.044];
/// How far the camera may turn from its point, and how far that point and the eye may go.
const DIST: [f64; 2] = [0.16, 2.6];
const PITCH: [f64; 2] = [-0.35, 0.95];
const AIM: [[f64; 2]; 3] = [[-0.85, 0.85], [-0.45, 0.90], [-0.85, 0.85]];
/// Units a second, on foot and in a hurry.
const PACE: [f64; 2] = [0.12, 0.40];
const GLIDE_MS: f64 = 9000.0;
const ARRIVAL_MS: f64 = 7000.0;
/// Seconds the dust takes to clear in infrared, or to close.
const FADE: f64 = 2.5;

/// The matter of the three pillars, for the eye to stay out of it: along each,
/// from its head down, a point and a radius (fitted to the carved volume).
const PILLARS: [&[[f64; 4]]; 3] = [
    &[
        [-0.61, 0.44, -0.39, 0.07],
        [-0.61, 0.27, -0.42, 0.12],
        [-0.68, 0.05, -0.45, 0.14],
        [-0.64, -0.17, -0.42, 0.18],
        [-0.48, -0.48, -0.37, 0.20],
        [-0.44, -0.85, -0.35, 0.23],
    ],
    &[
        [-0.04, 0.19, 0.09, 0.07],
        [0.01, -0.05, 0.14, 0.12],
        [-0.01, -0.36, 0.14, 0.17],
        [0.01, -0.58, 0.14, 0.19],
        [-0.01, -0.85, 0.12, 0.20],
    ],
    &[[0.40, -0.06, 0.45, 0.09], [0.43, -0.24, 0.45, 0.06], [0.40, -0.50, 0.40, 0.11], [0.42, -0.85, 0.41, 0.16]],
];
const CLEAR: f64 = 0.035;
/// The eye stays over the bank.
const FLOOR: f64 = -0.70;

/// How far a point is from the matter of the pillars, and the way out of it.
fn matter(p: [f64; 3]) -> (f64, [f64; 3]) {
    let mut near = (f64::MAX, [0.0, 0.0, 1.0]);
    for pillar in PILLARS {
        for pair in pillar.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let (mut along, mut long) = (0.0, 0.0);
            for i in 0..3 {
                along += (p[i] - a[i]) * (b[i] - a[i]);
                long += (b[i] - a[i]).powi(2);
            }
            let t = (along / long).clamp(0.0, 1.0);
            let d: [f64; 3] = std::array::from_fn(|i| p[i] - a[i] - t * (b[i] - a[i]));
            let far = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt() - a[3] - t * (b[3] - a[3]);
            if far < near.0 {
                near = (far, norm3(d));
            }
        }
    }
    near
}

/// How close the matter is to the eye, from 0 to 1.
pub(crate) fn close(eye: [f64; 3]) -> f64 {
    1.0 - smoothstep(0.03, 0.45, matter(eye).0)
}

/// The nearest place out of the matter.
fn outside(mut p: [f64; 3]) -> [f64; 3] {
    p[1] = p[1].max(FLOOR);
    for _ in 0..4 {
        let (far, out) = matter(p);
        if far >= CLEAR {
            break;
        }
        for i in 0..3 {
            p[i] += (CLEAR - far) * out[i];
        }
    }
    p
}

/// What is looked at, from which side and how far, and how wide the field is
/// against the one asked for in the settings.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct View {
    pub aim: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub dist: f64,
    pub field: f64,
}

/// The three heads in front, where the place opens.
pub const HOME: View = View { aim: [0.0, 0.013, 0.0], yaw: 0.0, pitch: 0.0292, dist: 2.291, field: 0.93 };
/// Where the approach starts.
const FAR: View = View { aim: [0.0, 0.05, 0.0], yaw: -0.42, pitch: 0.10, dist: 2.6, field: 1.05 };

impl View {
    /// The view of an eye that looks at a point.
    pub fn from_eye(eye: [f64; 3], aim: [f64; 3], field: f64) -> Self {
        let d: [f64; 3] = std::array::from_fn(|i| eye[i] - aim[i]);
        let dist = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        Self { aim, yaw: d[0].atan2(d[2]), pitch: (d[1] / dist).asin(), dist, field }
    }

    pub fn eye(&self) -> [f64; 3] {
        let p = pos_from_orbit(self.yaw, self.pitch, self.dist);
        outside(std::array::from_fn(|i| self.aim[i] + p[i]))
    }

    /// Where it looks.
    pub fn ahead(&self) -> [f64; 3] {
        pos_from_orbit(self.yaw, self.pitch, 1.0).map(|x| -x)
    }

    fn towards(&self, to: &View, e: f64) -> Self {
        let mix = |a: f64, b: f64| a + (b - a) * e;
        // The short way round, and distances by ratios.
        let turn = std::f64::consts::TAU;
        let yaw = to.yaw + ((self.yaw - to.yaw) / turn).round() * turn;
        Self {
            aim: std::array::from_fn(|i| mix(self.aim[i], to.aim[i])),
            yaw: mix(self.yaw, yaw),
            pitch: mix(self.pitch, to.pitch),
            dist: self.dist * (to.dist / self.dist).powf(e),
            field: mix(self.field, to.field),
        }
    }

    fn keep(&mut self) {
        self.dist = self.dist.clamp(DIST[0], DIST[1]);
        self.pitch = self.pitch.clamp(PITCH[0], PITCH[1]);
        for (x, [a, b]) in self.aim.iter_mut().zip(AIM) {
            *x = x.clamp(a, b);
        }
    }
}

/// Length of the guided flight, in seconds, then its places: second, eye, point
/// looked at, field. Past the front, around the side, between the heads, through
/// the filaments, then up the middle head to the cluster.
pub const LENGTH: f64 = 55.0;
const FLIGHT: [[f64; 8]; 13] = [
    [0.0, 0.0, 0.08, 2.29, 0.0, 0.013, 0.0, 0.93],
    [6.0, 1.53, 0.20, 1.52, 0.0, 0.056, 0.0, 0.96],
    [11.5, 1.86, 0.24, 0.0, 0.0, 0.10, 0.0, 1.02],
    [17.0, 0.87, 0.29, -0.16, -0.13, 0.25, -0.11, 1.20],
    [22.0, 0.228, 0.304, -0.14, -0.295, 0.373, -0.121, 1.41],
    [25.5, -0.033, 0.287, -0.12, -0.414, 0.453, -0.077, 1.51],
    [31.0, -0.16, 0.286, -0.128, -0.156, 0.561, 0.167, 1.53],
    [33.5, -0.202, 0.132, 0.029, 0.019, 0.479, 0.211, 1.58],
    [36.0, -0.23, -0.074, 0.243, 0.022, 0.349, 0.145, 1.62],
    [40.0, -0.20, 0.02, 0.56, 0.0, 0.33, 0.06, 1.45],
    [45.5, 0.02, 0.40, 0.72, 0.04, 0.44, 0.0, 1.25],
    [50.5, 0.30, 0.78, 0.86, 0.06, 0.52, -0.06, 1.10],
    [LENGTH, 0.42, 0.90, 0.98, 0.04, 0.50, -0.08, 1.05],
];

/// The guided flight after `t` seconds.
pub fn flight(t: f64) -> View {
    let t = t.clamp(0.0, LENGTH);
    let last = FLIGHT.len() - 1;
    let i = FLIGHT.iter().rposition(|k| k[0] <= t).unwrap_or(0).min(last - 1);
    let (a, b) = (FLIGHT[i], FLIGHT[i + 1]);
    let span = b[0] - a[0];
    let x = (t - a[0]) / span;
    // It leaves and arrives at rest, and stops nowhere in between.
    let slope = |i: usize, c: usize| {
        if i == 0 || i == last {
            return 0.0;
        }
        let (p, n) = (FLIGHT[i - 1], FLIGHT[i + 1]);
        span * (n[c] - p[c]) / (n[0] - p[0])
    };
    let at: [f64; 7] = std::array::from_fn(|c| {
        let c = c + 1;
        let (da, db) = (slope(i, c), slope(i + 1, c));
        a[c] + x * (da + x * (3.0 * (b[c] - a[c]) - 2.0 * da - db + x * (2.0 * (a[c] - b[c]) + da + db)))
    });
    View::from_eye([at[0], at[1], at[2]], [at[3], at[4], at[5]], at[6])
}

/// The views of the menu (`SHOTS` in camera.rs) but for the flight.
pub fn shot(id: &str) -> View {
    match id {
        "nebula-heads" => View::from_eye([0.228, 0.304, -0.14], [-0.29, 0.38, -0.11], 1.41),
        "nebula-jet" => View::from_eye([-0.30, 0.52, 0.30], [-0.52, 0.44, -0.33], 1.0),
        "nebula-cluster" => flight(LENGTH),
        _ => HOME,
    }
}

#[derive(Debug, Clone, Copy)]
struct Move {
    from: View,
    /// None: the guided flight.
    to: Option<View>,
    t0_ms: f64,
    ms: f64,
}

#[derive(Debug, Clone)]
pub struct Camera {
    pub view: View,
    pub v: [f64; 2],
    /// From visible light (0) to infrared (1); none before the first image.
    band: Option<f64>,
    moves: Option<Move>,
}

impl Default for Camera {
    fn default() -> Self {
        Self { view: HOME, v: [0.0; 2], band: None, moves: None }
    }
}

impl Camera {
    pub fn stop(&mut self) {
        self.moves = None;
        self.v = [0.0; 2];
    }

    pub fn gliding(&self) -> bool {
        self.moves.is_some()
    }

    /// The guided flight is on: it waits while paused.
    pub fn flies(&self) -> bool {
        self.moves.is_some_and(|m| m.to.is_none())
    }

    pub fn wait(&mut self, ms: f64) {
        if let Some(m) = self.moves.as_mut() {
            m.t0_ms += ms;
        }
    }

    /// Goes there, at once or in a glide.
    pub fn go(&mut self, to: View, now_ms: f64, glide: bool) {
        self.stop();
        if glide {
            self.moves = Some(Move { from: self.view, to: Some(to), t0_ms: now_ms, ms: GLIDE_MS });
        } else {
            self.view = to;
        }
    }

    pub fn arrive(&mut self, now_ms: f64, glide: bool) {
        if glide {
            self.view = FAR;
        }
        self.go(HOME, now_ms, glide);
        if let Some(m) = self.moves.as_mut() {
            m.ms = ARRIVAL_MS;
        }
    }

    /// Fades towards infrared or back, `dt` seconds later. Whether it changed.
    pub fn tune(&mut self, infrared: bool, dt: f64) -> bool {
        let to = f64::from(u8::from(infrared));
        let was = self.band.unwrap_or(to);
        self.band = Some(was + (to - was).clamp(-dt / FADE, dt / FADE));
        self.band != Some(was)
    }

    pub fn infrared(&self) -> f32 {
        smootherstep(self.band.unwrap_or(0.0)) as f32
    }

    /// The guided flight, or its end.
    pub fn fly(&mut self, now_ms: f64, glide: bool) {
        self.go(flight(LENGTH), now_ms, false);
        if glide {
            self.view = flight(0.0);
            self.moves = Some(Move { from: self.view, to: None, t0_ms: now_ms, ms: 1000.0 * LENGTH });
        }
    }

    pub fn drag(&mut self, dx: f64, dy: f64) {
        self.moves = None;
        self.v = [-dx * 0.005, dy * 0.005];
        self.turn();
    }

    fn turn(&mut self) {
        self.view.yaw += self.v[0];
        self.view.pitch += self.v[1];
        self.view.keep();
    }

    /// Closer or farther; close to its point, the camera takes it along.
    pub fn zoom(&mut self, factor: f64) {
        self.moves = None;
        let v = &mut self.view;
        let dist = v.dist * factor;
        if dist < DIST[0] {
            let ahead = v.ahead();
            for (x, f) in v.aim.iter_mut().zip(ahead) {
                *x += f * (DIST[0] - dist);
            }
        }
        v.dist = dist;
        v.keep();
    }

    /// One image later: whether it moved by itself or by the keys.
    pub fn step(&mut self, now_ms: f64, dt: f64, keys: &FreeKeys, held: bool, paused: bool) -> bool {
        let axis = |on: bool, off: bool| f64::from(u8::from(on)) - f64::from(u8::from(off));
        let [ahead, side, up] = [axis(keys.forward, keys.backward), axis(keys.right, keys.left), axis(keys.up, keys.down)];
        let walks = [ahead, side, up] != [0.0; 3];
        if walks {
            self.moves = None;
        }
        if let Some(m) = self.moves {
            if paused && m.to.is_none() {
                return false;
            }
            let ms = now_ms - m.t0_ms;
            self.view = match m.to {
                Some(to) => m.from.towards(&to, smootherstep((ms / m.ms).clamp(0.0, 1.0))),
                None => flight(ms / 1000.0),
            };
            if ms >= m.ms {
                self.moves = None;
                self.view = m.to.unwrap_or(self.view);
            }
            return true;
        }
        if !held {
            if self.v.iter().all(|v| v.abs() < 2e-4) || paused {
                self.v = [0.0; 2];
            }
            self.turn();
            self.v = self.v.map(|v| 0.85 * v);
        }
        if !walks {
            return false;
        }
        let s = PACE[usize::from(keys.fast)] * dt;
        let f = self.view.ahead();
        let right = norm3([-f[2], 0.0, f[0]]);
        let was = self.view;
        for i in 0..3 {
            self.view.aim[i] += s * (ahead * f[i] + side * right[i] + if i == 1 { up } else { 0.0 });
        }
        self.view.keep();
        self.view != was
    }

    /// Eye and axes of the image.
    pub fn frame(&self) -> ([f32; 3], [f32; 9]) {
        (self.view.eye().map(|x| x as f32), look_matrix_toward(self.view.ahead()))
    }

    pub fn hud(&self) -> String {
        let eye = self.view.eye();
        let far = (0..3).map(|i| (eye[i] - CLUSTER[i]).powi(2)).sum::<f64>().sqrt() * LIGHT_YEARS;
        let far = format!("{far:.1}").replace('.', ",");
        let light = if self.band.unwrap_or(0.0) > 0.5 {
            "Infrarouge, interprété d’après les images de Webb"
        } else {
            "Couleurs conventionnelles"
        };
        format!(
            "PILIERS DE LA CRÉATION  nébuleuse de l’Aigle (M16)\nAmas à {far} années-lumière\n{light}\nFaces cachées reconstituées\nglisser : tourner, molette : zoom, ZQSD : avancer"
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apart(a: [f64; 3], b: [f64; 3]) -> f64 {
        (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt()
    }

    /// The flight goes where its table says, out of the matter, and neither its
    /// place nor its pace jumps. tools/test-physics.js holds index.html to it.
    #[test]
    fn the_flight_is_smooth() {
        for k in &FLIGHT {
            let v = flight(k[0]);
            assert!(apart(v.eye(), [k[1], k[2], k[3]]) < 1e-9 && apart(v.aim, [k[4], k[5], k[6]]) < 1e-9);
        }
        let dt = 1.0 / 60.0;
        let mut near = f64::MAX;
        for i in 1..(LENGTH / dt) as i32 {
            let [a, b, c] = [-1, 0, 1].map(|d| flight((i + d) as f64 * dt));
            let pace = apart(b.eye(), c.eye()) / dt;
            let swerve: f64 = (0..3).map(|j| (c.eye()[j] - 2.0 * b.eye()[j] + a.eye()[j]).powi(2)).sum::<f64>().sqrt() / dt;
            let turn = apart(b.ahead(), c.ahead()) / dt;
            assert!(pace < 0.5 && swerve < 0.01 && turn < 0.32, "{:.2}: {pace:.3} {swerve:.4} {turn:.3}", i as f64 * dt);
            near = near.min(matter(b.eye()).0);
        }
        assert!(near > CLEAR, "{near}");
        for [t, x, y, z, yaw, pitch] in SAMPLES {
            let v = flight(t);
            assert!(apart(v.eye(), [x, y, z]) < 2e-6 && (v.yaw - yaw).abs() + (v.pitch - pitch).abs() < 4e-6, "{t}: {:?} {v:?}", v.eye());
        }
    }
    const SAMPLES: [[f64; 6]; 3] = [[3.0, 0.643696, 0.129565, 2.054348, 0.303644, 0.046760], [23.5, 0.089077, 0.297871, -0.130313, 1.607819, -0.239415], [43.0, -0.094149, 0.212927, 0.660750, -0.177104, -0.260302]];

    /// Whatever the hand asks, the eye stays out of the pillars and never jumps.
    #[test]
    fn the_eye_stays_outside() {
        let mut cam = Camera::default();
        let mut seed = 7u32;
        let mut dice = |n: u32| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) % n
        };
        let mut was = cam.view.eye();
        let mut keys = FreeKeys::default();
        for i in 0..20_000 {
            if i % 40 == 0 {
                (keys.forward, keys.left, keys.fast) = (dice(2) == 0, dice(3) == 0, dice(2) == 0);
                cam.v = [0.0; 2];
            }
            match dice(3) {
                0 => cam.drag(dice(21) as f64 - 10.0, dice(11) as f64 - 5.0),
                1 => cam.zoom(0.97 + 0.06 * dice(2) as f64),
                _ => {}
            }
            cam.step(16.0 * i as f64, 0.016, &keys, true, false);
            let eye = cam.view.eye();
            assert!(matter(eye).0 > 0.6 * CLEAR && eye[1] >= FLOOR - 1e-9, "{eye:?}");
            assert!(eye.iter().all(|x| x.abs() < 3.6));
            assert!(apart(eye, was) < 0.25, "{was:?} {eye:?}");
            was = eye;
        }
    }

    /// Every view is reached, at once and in a glide, and any hand ends the move.
    #[test]
    fn moves_end() {
        let mut cam = Camera::default();
        let keys = FreeKeys::default();
        for id in ["nebula-face", "nebula-heads", "nebula-jet", "nebula-cluster"] {
            assert!(matter(shot(id).eye()).0 > CLEAR, "{id}");
            cam.go(shot(id), 0.0, true);
            for i in 0..600 {
                cam.step(16.0 * i as f64, 0.016, &keys, false, false);
            }
            assert!(!cam.gliding() && apart(cam.view.eye(), shot(id).eye()) < 1e-9);
        }
        cam.fly(0.0, true);
        cam.step(4000.0, 0.016, &keys, false, false);
        let there = cam.view.eye();
        assert!(!cam.step(9000.0, 0.016, &keys, false, true) && cam.view.eye() == there, "it waits");
        cam.wait(5000.0);
        cam.step(9000.0, 0.016, &keys, false, false);
        assert_eq!(cam.view.eye(), there);
        cam.drag(1.0, 0.0);
        assert!(!cam.gliding() && apart(cam.view.eye(), there) < 0.02, "the hand takes over where it is");
    }
}
