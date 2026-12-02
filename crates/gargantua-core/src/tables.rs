#[cfg(not(target_family = "wasm"))]
use rayon::prelude::*;

const MU: f64 = 4.0 / 27.0;

#[derive(Debug, Clone)]
pub struct Table2D {
    pub width: u32,
    pub height: u32,
    pub channels: u32, // 1 for r32float, 2 for rg32float
    pub data: Vec<f32>,
}

#[derive(Debug, Clone)]
pub struct SchwarzschildTables {
    pub defl: Table2D,  // 128 x 128 rg32float
    pub apsis: Table2D, // 1024 x 1 r32float
    pub inv: Table2D,   // 128 x 64 rg32float
}

#[inline]
fn u_apsis(e2: f64) -> f64 {
    let x = ((2.0 / MU) * e2 - 1.0).clamp(-1.0, 1.0);
    1.0 / 3.0 + (2.0 / 3.0) * (x.asin() / 3.0).sin()
}

#[inline]
fn orbit_rk4(u: f64, w: f64, h: f64) -> (f64, f64) {
    let k1u = w;
    let k1w = 1.5 * u * u - u;
    let u2 = u + 0.5 * h * k1u;
    let w2 = w + 0.5 * h * k1w;
    let k2u = w2;
    let k2w = 1.5 * u2 * u2 - u2;
    let u3 = u + 0.5 * h * k2u;
    let w3 = w + 0.5 * h * k2w;
    let k3u = w3;
    let k3w = 1.5 * u3 * u3 - u3;
    let u4 = u + h * k3u;
    let w4 = w + h * k3w;
    let k4u = w4;
    let k4w = 1.5 * u4 * u4 - u4;
    (
        u + (h / 6.0) * (k1u + 2.0 * k2u + 2.0 * k3u + k4u),
        w + (h / 6.0) * (k1w + 2.0 * k2w + 2.0 * k3w + k4w),
    )
}

#[inline]
fn phi_ub(e2: f64) -> f64 {
    (1.0 + e2) / (1.0 / 3.0 + 2.0 * e2 * e2.sqrt())
}

fn interp(xs: &[f64], ys: &[f64], target: f64) -> f32 {
    if xs.is_empty() {
        return 0.0;
    }
    if target <= xs[0] {
        return ys[0] as f32;
    }
    let last = xs.len() - 1;
    if target >= xs[last] {
        return ys[last] as f32;
    }
    let mut lo = 0usize;
    let mut hi = last;
    while hi - lo > 1 {
        let mid = (lo + hi) >> 1;
        if xs[mid] <= target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let f = (target - xs[lo]) / (xs[hi] - xs[lo]).max(1e-12);
    let v = ys[lo] * (1.0 - f) + ys[hi] * f;
    if v.is_finite() { v as f32 } else { 0.0 }
}

fn compute_defl_col(i: usize, width: usize, height: usize) -> Vec<(f32, f32)> {
    let dphi = 3e-4_f64;
    let texu = (i as f64 + 0.5) / width as f64;
    let e2 = if texu < 0.5 {
        let s = (0.5 - texu) * (0.5 - texu) * 50.0;
        MU * (1.0 - (-s).exp())
    } else {
        let s = (texu - 0.5) * (texu - 0.5) * 50.0;
        MU / (1.0 - (-s).exp()).max(1e-8)
    };
    let e = e2.max(0.0).sqrt();
    let ua = if e2 < MU { u_apsis(e2) } else { 1.0 };
    let mut u = 1e-6_f64;
    let mut w = e;
    let mut phi = 0.0_f64;
    let mut t = 0.0_f64;
    let mut us = Vec::with_capacity(4096);
    let mut ts = Vec::with_capacity(4096);
    let mut ds = Vec::with_capacity(4096);
    for _ in 0..400_000 {
        if u >= 0.999 || !u.is_finite() {
            break;
        }
        if w >= 0.0 {
            us.push(u);
            ts.push(t);
            ds.push(phi - u.atan2(w.max(1e-12)));
        }
        if w < 0.0 && (e2 > MU || u <= ua * 1.0001) {
            break;
        }
        let mut h = dphi;
        if e2 < MU && w > 0.0 {
            let remain = (ua - u).max(1e-6);
            h = h.min(0.04 * remain / w.max(1e-4));
        }
        if w.abs() < 0.02 {
            h = h.min(5e-5);
        }
        h = h.max(2e-6);
        let (nu, nw) = orbit_rk4(u, w, h);
        t += h / (e + 0.5 * (w + nw)).max(1e-12);
        phi += h;
        u = nu;
        w = nw;
    }

    let sqrt_2_3 = (2.0_f64 / 3.0).sqrt();
    let sqrt_1_3 = (1.0_f64 / 3.0).sqrt();
    let mut col = Vec::with_capacity(height);
    for j in 0..height {
        let texv = (j as f64 + 0.5) / height as f64;
        let target_u = if e2 > MU {
            let x = texv * (sqrt_2_3 + sqrt_1_3) - sqrt_2_3;
            if x < 0.0 {
                2.0 / 3.0 - x * x
            } else {
                2.0 / 3.0 + x * x
            }
        } else {
            let s = 1.0 - texv;
            ua * (1.0 - s * s)
        };
        col.push((interp(&us, &ts, target_u), interp(&us, &ds, target_u)));
    }
    col
}

fn compute_apsis_entry(i: usize, n_a: usize) -> f32 {
    let texu = (i as f64 + 0.5) / n_a as f64;
    let e2 = if texu < 0.5 {
        let s = (0.5 - texu) * (0.5 - texu) * 50.0;
        MU * (1.0 - (-s).exp())
    } else {
        let s = (texu - 0.5) * (texu - 0.5) * 50.0;
        MU / (1.0 - (-s).exp()).max(1e-8)
    };
    if e2 >= MU {
        return 0.0;
    }
    let e = e2.sqrt();
    let ua = u_apsis(e2);
    let mut u = 1e-6_f64;
    let mut w = e;
    let mut phi = 0.0_f64;
    for _ in 0..400_000 {
        if w <= 0.0 || u >= ua - 1e-9 {
            break;
        }
        let mut h = 6e-5_f64;
        let remain = (ua - u).max(1e-7);
        h = h.min(0.02 * remain / w.max(1e-4));
        if w < 0.02 {
            h = h.min(3e-5);
        }
        h = h.max(1e-6);
        let (nu, nw) = orbit_rk4(u, w, h);
        phi += h;
        u = nu;
        w = nw;
    }
    let v = phi - u.atan2(w.max(1e-12));
    if v.is_finite() { v as f32 } else { 0.0 }
}

fn compute_inv_col(i: usize, u_w: usize, u_h: usize) -> Vec<(f32, f32)> {
    let texu = (i as f64 + 0.5) / u_w as f64;
    let e2 = if texu > 1e-6 {
        (1.0 / texu - 1.0) / 6.0
    } else {
        1e6
    };
    let e = e2.max(0.0).sqrt();
    let pub_val = phi_ub(e2);
    let mut u = 1e-6_f64;
    let mut w = e;
    let mut phi = 0.0_f64;
    let mut t = 0.0_f64;
    let mut phis = Vec::with_capacity(4096);
    let mut us = Vec::with_capacity(4096);
    let mut ts = Vec::with_capacity(4096);
    phis.push(0.0);
    us.push(0.0);
    ts.push(0.0);
    for _ in 0..400_000 {
        if u >= 0.999 || !u.is_finite() || phi > std::f64::consts::PI {
            break;
        }
        let mut h = 2e-4_f64;
        if w.abs() < 0.02 {
            h = h.min(5e-5);
        }
        h = h.max(2e-6);
        let (nu, nw) = orbit_rk4(u, w, h);
        t += h / (e + 0.5 * (w + nw)).max(1e-12);
        phi += h;
        u = nu;
        w = nw;
        phis.push(phi);
        us.push(u);
        ts.push(t);
    }

    let mut col = Vec::with_capacity(u_h);
    for j in 0..u_h {
        let target_phi = (j as f64 + 0.5) / u_h as f64 * pub_val;
        col.push((interp(&phis, &us, target_phi), interp(&phis, &ts, target_phi)));
    }
    col
}

const DEFL_W: usize = 128;
const DEFL_H: usize = 128;
const N_APSIS: usize = 1024;
const INV_W: usize = 128;
const INV_H: usize = 64;

/// Builds the three Schwarzschild geodesic lookup tables matching `scene.wgsl`.
/// Parallelized with Rayon on native targets; single-threaded on `wasm32`
/// (where the Web build splits the work with [`build_schwarzschild_tables_part`]).
pub fn build_schwarzschild_tables() -> SchwarzschildTables {
    #[cfg(not(target_family = "wasm"))]
    let (defl_cols, apsis_data, inv_cols) = {
        let defl_cols: Vec<Vec<(f32, f32)>> = (0..DEFL_W)
            .into_par_iter()
            .map(|i| compute_defl_col(i, DEFL_W, DEFL_H))
            .collect();
        let apsis_data: Vec<f32> = (0..N_APSIS)
            .into_par_iter()
            .map(|i| compute_apsis_entry(i, N_APSIS))
            .collect();
        let inv_cols: Vec<Vec<(f32, f32)>> = (0..INV_W)
            .into_par_iter()
            .map(|i| compute_inv_col(i, INV_W, INV_H))
            .collect();
        (defl_cols, apsis_data, inv_cols)
    };

    #[cfg(target_family = "wasm")]
    let (defl_cols, apsis_data, inv_cols) = (
        (0..DEFL_W)
            .map(|i| compute_defl_col(i, DEFL_W, DEFL_H))
            .collect::<Vec<_>>(),
        (0..N_APSIS)
            .map(|i| compute_apsis_entry(i, N_APSIS))
            .collect::<Vec<_>>(),
        (0..INV_W)
            .map(|i| compute_inv_col(i, INV_W, INV_H))
            .collect::<Vec<_>>(),
    );

    assemble_tables(
        defl_cols.into_iter().enumerate(),
        apsis_data.into_iter().enumerate(),
        inv_cols.into_iter().enumerate(),
    )
}

/// Computes the share of [`build_schwarzschild_tables`] owned by `part` out of
/// `parts`: every deflection and inverse-radius column, and every apsis entry,
/// whose index is `part` modulo `parts`. Other entries stay zero. Interleaving
/// balances the costly strong-field columns between the parts.
pub fn build_schwarzschild_tables_part(part: usize, parts: usize) -> SchwarzschildTables {
    let parts = parts.max(1);
    let owned = move |i: &usize| i % parts == part;
    assemble_tables(
        (0..DEFL_W)
            .filter(owned)
            .map(|i| (i, compute_defl_col(i, DEFL_W, DEFL_H))),
        (0..N_APSIS)
            .filter(owned)
            .map(|i| (i, compute_apsis_entry(i, N_APSIS))),
        (0..INV_W)
            .filter(owned)
            .map(|i| (i, compute_inv_col(i, INV_W, INV_H))),
    )
}

/// Copies the entries owned by `part` (see [`build_schwarzschild_tables_part`])
/// from `src` into `dst`. Merging every part gives [`build_schwarzschild_tables`].
pub fn merge_schwarzschild_tables_part(
    dst: &mut SchwarzschildTables,
    src: &SchwarzschildTables,
    part: usize,
    parts: usize,
) {
    let parts = parts.max(1);
    let copy_cols = |d: &mut Table2D, s: &Table2D| {
        let (w, c) = (d.width as usize, d.channels as usize);
        for i in (part..w).step_by(parts) {
            for j in 0..d.height as usize {
                let o = (j * w + i) * c;
                d.data[o..o + c].copy_from_slice(&s.data[o..o + c]);
            }
        }
    };
    copy_cols(&mut dst.defl, &src.defl);
    copy_cols(&mut dst.apsis, &src.apsis);
    copy_cols(&mut dst.inv, &src.inv);
}

fn assemble_tables(
    defl_cols: impl Iterator<Item = (usize, Vec<(f32, f32)>)>,
    apsis: impl Iterator<Item = (usize, f32)>,
    inv_cols: impl Iterator<Item = (usize, Vec<(f32, f32)>)>,
) -> SchwarzschildTables {
    let mut defl_data = vec![0.0_f32; DEFL_W * DEFL_H * 2];
    for (i, col) in defl_cols {
        for (j, (t, d)) in col.into_iter().enumerate() {
            let o = (j * DEFL_W + i) * 2;
            defl_data[o] = t;
            defl_data[o + 1] = d;
        }
    }

    let mut apsis_data = vec![0.0_f32; N_APSIS];
    for (i, v) in apsis {
        apsis_data[i] = v;
    }

    let mut inv_data = vec![0.0_f32; INV_W * INV_H * 2];
    for (i, col) in inv_cols {
        for (j, (u, t)) in col.into_iter().enumerate() {
            let o = (j * INV_W + i) * 2;
            inv_data[o] = u;
            inv_data[o + 1] = t;
        }
    }

    SchwarzschildTables {
        defl: Table2D {
            width: DEFL_W as u32,
            height: DEFL_H as u32,
            channels: 2,
            data: defl_data,
        },
        apsis: Table2D {
            width: N_APSIS as u32,
            height: 1,
            channels: 1,
            data: apsis_data,
        },
        inv: Table2D {
            width: INV_W as u32,
            height: INV_H as u32,
            channels: 2,
            data: inv_data,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schwarzschild_tables_have_expected_shapes_and_values() {
        let tables = build_schwarzschild_tables();
        assert_eq!(tables.defl.data.len(), 128 * 128 * 2);
        assert_eq!(tables.apsis.data.len(), 1024);
        assert_eq!(tables.inv.data.len(), 128 * 64 * 2);
        // Strong-field deflection near photon sphere (texu -> 0, e2 -> MU) exceeds 1 rad.
        assert!(tables.apsis.data[10] > 1.0, "apsis[10] = {}", tables.apsis.data[10]);
        // Weak-field deflection far from black hole (texu -> 0.5, e2 -> 0) is small positive.
        assert!(
            tables.apsis.data[500] >= 0.0 && tables.apsis.data[500] < 0.2,
            "apsis[500] = {}",
            tables.apsis.data[500]
        );
        // Captured half (e2 >= MU, i >= 512) must be 0.
        assert_eq!(tables.apsis.data[600], 0.0);
    }

    #[test]
    fn interleaved_parts_merge_to_the_full_tables() {
        let full = build_schwarzschild_tables();
        let parts = 3;
        let mut merged = build_schwarzschild_tables_part(0, parts);
        for part in 1..parts {
            let p = build_schwarzschild_tables_part(part, parts);
            merge_schwarzschild_tables_part(&mut merged, &p, part, parts);
        }
        for (a, b) in [
            (&merged.defl, &full.defl),
            (&merged.apsis, &full.apsis),
            (&merged.inv, &full.inv),
        ] {
            assert_eq!((a.width, a.height, a.channels), (b.width, b.height, b.channels));
            let bits = |t: &Table2D| t.data.iter().map(|v| v.to_bits()).collect::<Vec<_>>();
            assert_eq!(bits(a), bits(b));
        }
    }
}
