use serde::Serialize;

use crate::settings::{Metric, Settings};

pub const GEO_M: f64 = 0.5;

pub fn kerr_horizon_r(astar: f64) -> f64 {
    let a = astar.clamp(0.0, 0.998) * GEO_M;
    GEO_M + (GEO_M * GEO_M - a * a).max(0.0).sqrt()
}

pub fn kerr_isco_r(astar: f64) -> f64 {
    let a = astar.clamp(0.0, 0.998);
    let as2 = a * a;
    let z1 = 1.0 + (1.0 - as2).max(0.0).cbrt() * ((1.0 + a).cbrt() + (1.0 - a).max(0.0).cbrt());
    let z2 = (3.0 * as2 + z1 * z1).sqrt();
    let rm = 3.0 + z2 - ((3.0 - z1) * (3.0 + z1 + 2.0 * z2)).max(0.0).sqrt();
    rm * GEO_M
}

/// ISCO radius and the three Page-Thorne cubic roots, packed for `U.diskSpin`.
pub fn disk_spin_constants(astar: f32) -> [f32; 4] {
    let a = (astar as f64).clamp(0.0, 0.998);
    let theta = a.acos() / 3.0;
    let x1 = 2.0 * (theta - std::f64::consts::FRAC_PI_3).cos();
    let x3 = -2.0 * theta.cos();
    let x2 = -2.0 * a / (x1 * x3);
    [kerr_isco_r(a) as f32, x1 as f32, x2 as f32, x3 as f32]
}

pub fn kerr_blr(p: [f64; 3], a: f64) -> f64 {
    let a2 = a * a;
    let r2 = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
    let d = r2 - a2;
    (0.5 * (d + (d * d + 4.0 * a2 * p[1] * p[1]).max(0.0).sqrt()))
        .max(1e-10)
        .sqrt()
}

pub fn circ_el(r: f64) -> (f64, f64) {
    let r = r.max(1.51);
    let en = (r - 1.0) / (r * (r - 1.5)).max(1e-8).sqrt();
    let l = (GEO_M * r).sqrt() / (1.0 - 1.5 / r).max(1e-6).sqrt();
    (en, l)
}

pub fn kerr_circ_el(r: f64, spin: f64) -> (f64, f64) {
    let m = GEO_M;
    let a = spin * m;
    let sqrt_m = m.sqrt();
    let isco = kerr_isco_r(spin);
    let r = r.max(isco * 0.999);
    let sqrt_r = r.sqrt();
    let r32 = r * sqrt_r;
    let den = r.powf(0.75) * (r32 - 3.0 * m * sqrt_r + 2.0 * a * sqrt_m).max(1e-8).sqrt();
    let en = (r32 - 2.0 * m * sqrt_r + a * sqrt_m) / den;
    let l = (sqrt_m * (r * r - 2.0 * a * sqrt_m * sqrt_r + a * a)) / den;
    (en, l)
}

fn acc_r(r: f64, l: f64) -> f64 {
    let u = 1.0 / r;
    0.5 * u * u * (l * l * u * (2.0 - 3.0 * u) - 1.0)
}

fn veff(r: f64, l: f64) -> f64 {
    (1.0 - 1.0 / r) * (1.0 + l * l / (r * r))
}

fn kerr_delta(r: f64, a: f64) -> f64 {
    r * r - 2.0 * GEO_M * r + a * a
}

fn kerr_pmom(r: f64, e: f64, l: f64, a: f64) -> f64 {
    e * (r * r + a * a) - a * l
}

fn kerr_rpot(r: f64, e: f64, l: f64, a: f64) -> f64 {
    let p = kerr_pmom(r, e, l, a);
    let d = kerr_delta(r, a);
    let x = l - a * e;
    p * p - d * (r * r + x * x)
}

fn kerr_ur2(r: f64, e: f64, l: f64, a: f64) -> f64 {
    kerr_rpot(r, e, l, a) / r.max(1e-3).powi(4)
}

fn kerr_acc_r(r: f64, e: f64, l: f64, a: f64, horizon: f64) -> f64 {
    let eps = (2e-4_f64).max(r * 1.2e-4);
    let rp = r + eps;
    let rm = (r - eps).max(horizon + 0.01);
    0.5 * (kerr_ur2(rp, e, l, a) - kerr_ur2(rm, e, l, a)) / (rp - rm)
}

fn kerr_dphi_dtau(r: f64, e: f64, l: f64, a: f64) -> f64 {
    let d = kerr_delta(r, a).max(1e-6);
    let p = kerr_pmom(r, e, l, a);
    (l - a * e + a * p / d) / (r * r)
}

fn kerr_azimuth_dtau(r: f64, ur: f64, e: f64, l: f64, a: f64) -> f64 {
    kerr_dphi_dtau(r, e, l, a)
        + a * (1.0 / kerr_delta(r, a).max(1e-6) - 1.0 / (r * r + a * a)) * ur
}

fn kerr_dt_dtau(r: f64, e: f64, l: f64, a: f64) -> f64 {
    let d = kerr_delta(r, a).max(1e-6);
    let p = kerr_pmom(r, e, l, a);
    (a * (l - a * e) + (r * r + a * a) * p / d) / (r * r)
}

#[derive(Debug, Clone)]
pub struct GeodesicState {
    pub r: f64,
    pub ur: f64,
    pub phi: f64,
    pub en: f64,
    pub l: f64,
    pub e1: [f64; 3],
    pub e2: [f64; 3],
    pub playing: bool,
    pub tau: f64,
    pub captured: bool,
    /// Metric and spin its constants of motion were made for.
    frame: (Metric, f64),
}

impl Default for GeodesicState {
    fn default() -> Self {
        Self {
            r: 13.5,
            ur: 0.0,
            phi: 0.0,
            en: 1.0,
            l: 0.0,
            e1: [1.0, 0.0, 0.0],
            e2: [0.0, 0.0, 1.0],
            playing: false,
            tau: 0.0,
            captured: false,
            frame: (Metric::Kerr, 0.0),
        }
    }
}

impl GeodesicState {
    pub fn geo_rmin(metric: Metric, spin: f64) -> f64 {
        if metric == Metric::Kerr {
            kerr_horizon_r(spin) + 0.16
        } else {
            1.6
        }
    }

    pub fn geo_isco(metric: Metric, spin: f64) -> f64 {
        if metric == Metric::Kerr {
            kerr_isco_r(spin)
        } else {
            3.0
        }
    }

    pub fn world_pos(&self, metric: Metric, spin: f64) -> [f64; 3] {
        let a = if metric == Metric::Kerr {
            spin * GEO_M
        } else {
            0.0
        };
        let rho = (self.r * self.r + a * a).sqrt();
        let (s, c) = self.phi.sin_cos();
        [
            rho * (c * self.e1[0] + s * self.e2[0]),
            rho * (c * self.e1[1] + s * self.e2[1]),
            rho * (c * self.e1[2] + s * self.e2[2]),
        ]
    }

    pub fn init_from_pos(&mut self, pos: [f64; 3], metric: Metric, spin: f64) {
        let a = if metric == Metric::Kerr {
            spin * GEO_M
        } else {
            0.0
        };
        if metric == Metric::Kerr {
            let n = pos[0].hypot(pos[2]).max(1e-6);
            self.e1 = [pos[0] / n, 0.0, pos[2] / n];
            self.e2 = [self.e1[2], 0.0, -self.e1[0]];
            self.r = kerr_blr(pos, a);
        } else {
            let r = (pos[0] * pos[0] + pos[1] * pos[1] + pos[2] * pos[2])
                .sqrt()
                .max(1e-6);
            self.e1 = [pos[0] / r, pos[1] / r, pos[2] / r];
            let az = [pos[2], 0.0, -pos[0]];
            let al = (az[0] * az[0] + az[2] * az[2]).sqrt().max(1e-6);
            self.e2 = [az[0] / al, 0.0, az[2] / al];
            self.r = r;
        }
        self.phi = 0.0;
        self.ur = 0.0;
        self.tau = 0.0;
        self.captured = false;
        self.frame = (metric, spin);
        if metric == Metric::Kerr {
            let (en, l) = kerr_circ_el(self.r, spin);
            self.en = en;
            self.l = l;
            if self.r < Self::geo_isco(metric, spin) {
                let u2 = kerr_ur2(self.r, self.en, self.l, a);
                self.ur = if u2 > 0.0 { -u2.sqrt() } else { 0.0 };
            }
        } else {
            let (en, l) = circ_el(self.r);
            self.en = en;
            self.l = l;
            if self.r < 3.0 {
                let v = veff(self.r, self.l);
                let ur2 = self.en * self.en - v;
                self.ur = if ur2 > 0.0 { -ur2.sqrt() } else { 0.0 };
            }
        }
    }

    /// Puts the orbit back on a course of its own when the metric or the spin
    /// has changed under it: its energy and momentum no longer fit, and its
    /// radius may lie inside the new horizon.
    pub fn follow(&mut self, metric: Metric, spin: f64) {
        if self.frame == (metric, spin) {
            return;
        }
        let mut p = self.world_pos(self.frame.0, self.frame.1);
        let far = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt().max(1e-6);
        let a = if metric == Metric::Kerr { spin * GEO_M } else { 0.0 };
        let rmin = Self::geo_rmin(metric, spin);
        let keep = (rmin * rmin + a * a).sqrt();
        if far < keep {
            p = p.map(|x| x * keep / far);
        }
        let (playing, tau) = (self.playing, self.tau);
        self.init_from_pos(p, metric, spin);
        self.playing = playing;
        self.tau = tau;
    }

    /// Falls from here on the marginally bound course (E = 1) whose momentum
    /// stays just under the barrier: it winds around the hole and goes in.
    pub fn plunge(&mut self, metric: Metric, spin: f64) {
        self.en = 1.0;
        let (barrier, u2) = if metric == Metric::Kerr {
            let l = 0.98 * (1.0 + (1.0 - spin.clamp(0.0, 0.998)).sqrt());
            (l, kerr_ur2(self.r, 1.0, l, spin * GEO_M))
        } else {
            let l = 0.98 * 2.0;
            (l, 1.0 - veff(self.r, l))
        };
        self.l = barrier;
        self.ur = -u2.max(0.0).sqrt();
        self.captured = false;
    }

    pub fn circularize(&mut self, metric: Metric, spin: f64) {
        if metric == Metric::Kerr {
            if self.r < Self::geo_isco(metric, spin) * 1.02 {
                return;
            }
            let (en, l) = kerr_circ_el(self.r, spin);
            self.en = en;
            self.l = l;
            self.ur = 0.0;
            self.captured = false;
            return;
        }
        if self.r < 1.52 {
            return;
        }
        let (en, l) = circ_el(self.r);
        self.en = en;
        self.l = l;
        self.ur = 0.0;
        self.captured = false;
    }

    pub fn step_kerr(&mut self, dtau: f64, spin: f64) {
        let a = spin * GEO_M;
        let rh = kerr_horizon_r(spin);
        let sub = 8;
        let h = dtau / (sub as f64);
        for _ in 0..sub {
            let (r, ur, e, l) = (self.r, self.ur, self.en, self.l);
            let rm = r.max(rh + 0.02);
            let a1 = kerr_acc_r(rm, e, l, a, rh);
            let p1 = kerr_azimuth_dtau(rm, ur, e, l, a);
            let r2 = r + 0.5 * h * ur;
            let ur2 = ur + 0.5 * h * a1;
            let rm2 = r2.max(rh + 0.02);
            let a2 = kerr_acc_r(rm2, e, l, a, rh);
            let p2 = kerr_azimuth_dtau(rm2, ur2, e, l, a);
            let r3 = r + 0.5 * h * ur2;
            let ur3 = ur + 0.5 * h * a2;
            let rm3 = r3.max(rh + 0.02);
            let a3 = kerr_acc_r(rm3, e, l, a, rh);
            let p3 = kerr_azimuth_dtau(rm3, ur3, e, l, a);
            let r4 = r + h * ur3;
            let ur4 = ur + h * a3;
            let rm4 = r4.max(rh + 0.02);
            let a4 = kerr_acc_r(rm4, e, l, a, rh);
            let p4 = kerr_azimuth_dtau(rm4, ur4, e, l, a);
            self.r += (h / 6.0) * (ur + 2.0 * ur2 + 2.0 * ur3 + ur4);
            self.ur += (h / 6.0) * (a1 + 2.0 * a2 + 2.0 * a3 + a4);
            self.phi += (h / 6.0) * (p1 + 2.0 * p2 + 2.0 * p3 + p4);
            self.r = self.r.max(rh + 0.012);
            if self.r <= rh + 0.02 {
                self.captured = true;
                self.ur = 0.0;
                break;
            }
            let u2e = kerr_ur2(self.r, self.en, self.l, a);
            if u2e <= 0.0 {
                self.ur = 0.0;
            } else if self.ur != 0.0 {
                self.ur = self.ur.signum() * u2e.max(0.0).sqrt();
            }
        }
        self.tau += dtau;
    }

    pub fn step_schwarzschild(&mut self, dtau: f64) {
        let sub = 8;
        let h = dtau / (sub as f64);
        for _ in 0..sub {
            let (r, ur, l) = (self.r, self.ur, self.l);
            let a1 = acc_r(r.max(1.02), l);
            let p1 = l / (r * r);
            let r2 = r + 0.5 * h * ur;
            let ur2 = ur + 0.5 * h * a1;
            let a2 = acc_r(r2.max(1.02), l);
            let p2 = l / (r2 * r2);
            let r3 = r + 0.5 * h * ur2;
            let ur3 = ur + 0.5 * h * a2;
            let a3 = acc_r(r3.max(1.02), l);
            let p3 = l / (r3 * r3);
            let r4 = r + h * ur3;
            let ur4 = ur + h * a3;
            let a4 = acc_r(r4.max(1.02), l);
            let p4 = l / (r4 * r4);
            self.r += (h / 6.0) * (ur + 2.0 * ur2 + 2.0 * ur3 + ur4);
            self.ur += (h / 6.0) * (a1 + 2.0 * a2 + 2.0 * a3 + a4);
            self.phi += (h / 6.0) * (p1 + 2.0 * p2 + 2.0 * p3 + p4);
            self.r = self.r.max(1.015);
            if self.r <= 1.02 {
                self.captured = true;
                self.ur = 0.0;
                break;
            }
            let v = veff(self.r, self.l);
            let ur2e = self.en * self.en - v;
            if ur2e <= 0.0 {
                self.ur = 0.0;
            } else if self.ur != 0.0 {
                self.ur = self.ur.signum() * ur2e.sqrt();
            }
        }
        self.tau += dtau;
    }

    pub fn observer_beta(&self, pos: [f64; 3], metric: Metric, spin: f64) -> [f32; 3] {
        let dot3 = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let cross3 = |a: [f64; 3], b: [f64; 3]| {
            [
                a[1] * b[2] - a[2] * b[1],
                a[2] * b[0] - a[0] * b[2],
                a[0] * b[1] - a[1] * b[0],
            ]
        };
        let norm3 = |a: [f64; 3]| {
            let l = dot3(a, a).sqrt().max(1e-6);
            [a[0] / l, a[1] / l, a[2] / l]
        };

        let er = norm3(pos);
        let up = if er[1].abs() > 0.995 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let e_ph = norm3(cross3(up, er));
        let e_th = cross3(e_ph, er);

        if metric == Metric::Kerr {
            let a = spin * GEO_M;
            let dt = kerr_dt_dtau(self.r, self.en, self.l, a);
            let dphi = kerr_azimuth_dtau(self.r, self.ur, self.en, self.l, a);
            let rho = (self.r * self.r + a * a).sqrt();
            let (s, c) = self.phi.sin_cos();
            let n = [
                c * self.e1[0] + s * self.e2[0],
                c * self.e1[1] + s * self.e2[1],
                c * self.e1[2] + s * self.e2[2],
            ];
            let np = [
                -s * self.e1[0] + c * self.e2[0],
                -s * self.e1[1] + c * self.e2[1],
                -s * self.e1[2] + c * self.e2[2],
            ];
            let drho = (self.r / rho.max(1e-6)) * self.ur;
            let v = [
                drho * n[0] + rho * dphi * np[0],
                drho * n[1] + rho * dphi * np[1],
                drho * n[2] + rho * dphi * np[2],
            ];
            let dt_ks = dt + self.r / kerr_delta(self.r, a).max(1e-6) * self.ur;
            return kerr_schild_beta(pos, [v[0], v[1], v[2], dt_ks], a);
        }

        let r = dot3(pos, pos).sqrt().max(1.0);
        let f = (1.0 - 1.0 / r).max(1e-4);
        let ut = self.en / f;
        let (s, c) = self.phi.sin_cos();
        let e_phi = [
            -s * self.e1[0] + c * self.e2[0],
            -s * self.e1[1] + c * self.e2[1],
            -s * self.e1[2] + c * self.e2[2],
        ];
        let vel = [
            self.ur * er[0] + r * (self.l / (r * r)) * e_phi[0],
            self.ur * er[1] + r * (self.l / (r * r)) * e_phi[1],
            self.ur * er[2] + r * (self.l / (r * r)) * e_phi[2],
        ];
        let sqrt_f = f.sqrt();
        [
            (dot3(vel, er) / (f * ut)) as f32,
            (dot3(vel, e_th) / (sqrt_f * ut)) as f32,
            (dot3(vel, e_ph) / (sqrt_f * ut)) as f32,
        ]
    }
}

/// Velocity, in the launch frame of `launchPhoton` (scene.wgsl), of an
/// observer at `pos` with Kerr-Schild four-velocity `four_v` (dx/dλ, dt/dλ in
/// any parametrization): the zero-angular-momentum observer's orthonormal
/// (r, θ, φ) frame. `a` = 0 gives the static observer of Schwarzschild.
pub fn kerr_schild_beta(pos: [f64; 3], four_v: [f64; 4], a: f64) -> [f32; 3] {
    let dot3 = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let cross3 = |a: [f64; 3], b: [f64; 3]| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let norm3 = |a: [f64; 3]| {
        let l = dot3(a, a).sqrt().max(1e-6);
        [a[0] / l, a[1] / l, a[2] / l]
    };
    let er = norm3(pos);
    let up = if er[1].abs() > 0.995 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let e_ph = norm3(cross3(up, er));
    let e_th = cross3(e_ph, er);
    let r = kerr_blr(pos, a);
    let ra = r * r + a * a;
    let k = [
        (r * pos[0] - a * pos[2]) / ra,
        pos[1] / r,
        (r * pos[2] + a * pos[0]) / ra,
    ];
    let f = r * r * r / (r * r * r * r + a * a * pos[1] * pos[1]);
    let metric_dot = |u: [f64; 4], w: [f64; 4]| {
        u[0] * w[0] + u[1] * w[1] + u[2] * w[2] - u[3] * w[3]
            + f * (u[3] + k[0] * u[0] + k[1] * u[1] + k[2] * u[2])
                * (w[3] + k[0] * w[0] + k[1] * w[1] + k[2] * w[2])
    };
    let psi = [pos[2], 0.0, -pos[0]];
    let kp = dot3(k, psi);
    let omega = -f * kp / (dot3(psi, psi) + f * kp * kp).max(1e-12);
    let mut obs = [omega * psi[0], 0.0, omega * psi[2], 1.0];
    let inv = 1.0 / (-metric_dot(obs, obs)).max(1e-10).sqrt();
    for x in &mut obs {
        *x *= inv;
    }
    let mut basis: Vec<[f64; 4]> = Vec::with_capacity(3);
    for v3 in [er, e_th, e_ph] {
        let mut b = [v3[0], v3[1], v3[2], 0.0];
        let proj = metric_dot(b, obs);
        for i in 0..4 {
            b[i] += proj * obs[i];
        }
        for e in &basis {
            let p = metric_dot(b, *e);
            for i in 0..4 {
                b[i] -= p * e[i];
            }
        }
        let len = metric_dot(b, b).max(1e-10).sqrt();
        for x in &mut b {
            *x /= len;
        }
        basis.push(b);
    }
    let gamma = (-metric_dot(four_v, obs)).max(1e-8);
    [
        (metric_dot(four_v, basis[0]) / gamma) as f32,
        (metric_dot(four_v, basis[1]) / gamma) as f32,
        (metric_dot(four_v, basis[2]) / gamma) as f32,
    ]
}

/// Equatorial prograde and retrograde photon-sphere radii in `Rs = 2M` units
/// (Bardeen, Press & Teukolsky 1972).
pub fn kerr_photon_spheres(astar: f64) -> (f64, f64) {
    let a = astar.clamp(0.0, 0.998);
    let r_pro = 2.0 * GEO_M * (1.0 + ((2.0 / 3.0) * (-a).acos()).cos());
    let r_retro = 2.0 * GEO_M * (1.0 + ((2.0 / 3.0) * a.acos()).cos());
    (r_pro, r_retro)
}

/// Real-time relativistic telemetry at the observer's current position.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct RelativisticTelemetry {
    pub kerr: bool,
    pub spin: f64,
    pub r_cam: f64,
    pub r_horizon: f64,
    pub r_isco: f64,
    pub r_ph_pro: f64,
    pub r_ph_retro: f64,
    pub r_ergo_eq: f64,
    pub dtau_dt: f64,
    pub kepler_beta: f64,
}

impl RelativisticTelemetry {
    pub fn compute(settings: &Settings, cam_pos: [f64; 3], beta: [f32; 3]) -> Self {
        let kerr = settings.metric == Metric::Kerr;
        let spin = if kerr { (settings.spin as f64).clamp(0.0, 0.998) } else { 0.0 };
        let a = spin * GEO_M;
        let r_horizon = if kerr { kerr_horizon_r(spin) } else { 1.0 };
        let r_isco = if kerr { kerr_isco_r(spin) } else { 3.0 };
        let (r_ph_pro, r_ph_retro) = if kerr { kerr_photon_spheres(spin) } else { (1.5, 1.5) };
        let r_cam = if kerr {
            kerr_blr(cam_pos, a)
        } else {
            (cam_pos[0] * cam_pos[0] + cam_pos[1] * cam_pos[1] + cam_pos[2] * cam_pos[2]).sqrt()
        }
        .max(r_horizon + 1e-4);

        let cos_th = (cam_pos[1] / r_cam).clamp(-1.0, 1.0);
        let sigma = r_cam * r_cam + a * a * cos_th * cos_th;
        // beta is measured by the zero-angular-momentum observer (it exists down
        // to the horizon, where a static one ends at the ergosphere): its
        // lapse is Sigma Delta/A.
        let ra = r_cam * r_cam + a * a;
        let delta = (ra - r_cam).max(0.0);
        let area = ra * ra - a * a * delta * (1.0 - cos_th * cos_th);
        let lapse2 = (sigma * delta / area).max(0.0);
        let b2 = (beta[0] as f64).powi(2) + (beta[1] as f64).powi(2) + (beta[2] as f64).powi(2);
        let dtau_dt = (lapse2 * (1.0 - b2.min(0.9999))).max(0.0).sqrt();

        // Local prograde circular Keplerian orbital speed v/c at r_eval = max(r_cam, r_isco).
        let r_eval = r_cam.max(r_isco);
        let sqrt_m = GEO_M.sqrt();
        let omega = sqrt_m / (r_eval.powf(1.5) + a * sqrt_m);
        let kepler_beta = (omega * (r_eval * r_eval + a * a).sqrt()).clamp(0.0, 0.999);

        Self {
            kerr,
            spin,
            r_cam,
            r_horizon,
            r_isco,
            r_ph_pro,
            r_ph_retro,
            r_ergo_eq: 1.0,
            dtau_dt,
            kepler_beta,
        }
    }

    pub fn format_hud(&self) -> String {
        let metric = if self.kerr {
            format!("Kerr (a★ = {:.3})", self.spin)
        } else {
            "Schwarzschild (a★ = 0)".to_string()
        };
        format!(
            "Métrique     {metric}\n\
             Position     r = {:.2} Rs   dτ/dt = {:.4}\n\
             Horizon r+   {:.3} Rs   Ergosphère {:.2} Rs\n\
             ISCO         {:.3} Rs   v_K = {:.2}% c\n\
             Photons r_ph {:.3} / {:.3} Rs (pro / rétro)",
            self.r_cam,
            self.dtau_dt,
            self.r_horizon,
            self.r_ergo_eq,
            self.r_isco,
            self.kepler_beta * 100.0,
            self.r_ph_pro,
            self.r_ph_retro,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schwarzschild_and_kerr_characteristic_radii_match_gr() {
        // Schwarzschild: r+ = 1 Rs, r_ph = 1.5 Rs, r_ISCO = 3 Rs
        let (ph_pro, ph_retro) = kerr_photon_spheres(0.0);
        assert!((ph_pro - 1.5).abs() < 1e-9);
        assert!((ph_retro - 1.5).abs() < 1e-9);
        assert!((kerr_horizon_r(0.0) - 1.0).abs() < 1e-9);
        assert!((kerr_isco_r(0.0) - 3.0).abs() < 1e-9);

        // Near-extremal Kerr (a* = 0.998): r+ -> 0.53 Rs, r_ph_pro -> 0.54 Rs, r_ph_retro -> 2.0 Rs
        let (k_pro, k_retro) = kerr_photon_spheres(0.998);
        assert!(k_pro < 0.60 && k_pro > kerr_horizon_r(0.998));
        assert!(k_retro > 1.95 && k_retro <= 2.0);
        assert!(kerr_isco_r(0.998) < 0.70);
    }

    #[test]
    fn telemetry_lapse_decreases_near_horizon() {
        let s = Settings::interstellar();
        let far = RelativisticTelemetry::compute(&s, [0.0, 0.0, 20.0], [0.0; 3]);
        let close = RelativisticTelemetry::compute(&s, [0.0, 0.0, 2.0], [0.0; 3]);
        assert!(far.dtau_dt > close.dtau_dt);
        assert!(far.dtau_dt > 0.95 && close.dtau_dt < 0.75);
        assert!(far.format_hud().contains("Kerr"));
    }
}
