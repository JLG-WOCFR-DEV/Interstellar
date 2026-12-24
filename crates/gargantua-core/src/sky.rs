use base64::Engine;
#[cfg(not(target_family = "wasm"))]
use rayon::prelude::*;

/// Embedded HYG v4.0 catalog file (single source of truth with the web build).
const STARS_HYG_JS: &str = include_str!("../../../stars-hyg.js");

/// Faces and axes match `faceN`/`faceU`/`faceV` in `shaders/wgsl/scene.wgsl`.
pub const STAR_FACES: [[[f64; 3]; 3]; 6] = [
    [[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]],
    [[-1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0]],
    [[0.0, 1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, -1.0]],
    [[0.0, -1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]],
    [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]],
    [[0.0, 0.0, -1.0], [-1.0, 0.0, 0.0], [0.0, 1.0, 0.0]],
];

#[derive(Debug, Clone)]
pub struct StarCatalog {
    pub bytes: Vec<u8>,
    pub count: usize,
}

impl StarCatalog {
    /// Decodes the embedded HYG v4.0 catalog (`83 479` stars, 6 bytes/star).
    pub fn embedded_hyg() -> Self {
        let count_marker = "window.STAR_COUNT=";
        let count_start = STARS_HYG_JS
            .find(count_marker)
            .expect("STAR_COUNT missing in stars-hyg.js")
            + count_marker.len();
        let count_end = STARS_HYG_JS[count_start..]
            .find(';')
            .expect("STAR_COUNT terminator missing")
            + count_start;
        let count: usize = STARS_HYG_JS[count_start..count_end]
            .trim()
            .parse()
            .expect("invalid STAR_COUNT");

        let b64_marker = "window.STARS_B64=\"";
        let b64_start = STARS_HYG_JS
            .find(b64_marker)
            .expect("STARS_B64 missing in stars-hyg.js")
            + b64_marker.len();
        let b64_end = STARS_HYG_JS[b64_start..]
            .find('"')
            .expect("STARS_B64 closing quote missing")
            + b64_start;

        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&STARS_HYG_JS[b64_start..b64_end])
            .expect("valid base64 in stars-hyg.js");
        assert_eq!(bytes.len(), count * 6, "inconsistent HYG star byte length");
        Self { bytes, count }
    }
}

#[derive(Debug, Clone)]
pub struct CubeMipLevel {
    pub size: u32,
    pub layers: u32, // always 6
    /// Tightly packed RGBA16F (`u16` half-floats), length = `6 * size * size * 4`.
    pub data: Vec<u16>,
}

#[derive(Debug, Clone)]
pub struct StarAtlas {
    pub n: u32,      // 256
    pub layers: u32, // 6 headers + photometry + overflow tail layers
    /// Tightly packed `rgba32uint`, length = `layers * n * n * 4`.
    pub data: Vec<u32>,
    pub star_count: usize,
    pub merged_count: usize,
}

#[derive(Debug, Clone)]
pub struct PointSky {
    pub diffuse: Vec<CubeMipLevel>,
    pub atlas: StarAtlas,
}

#[derive(Debug, Clone)]
pub struct BakedAssets {
    pub sky: Vec<CubeMipLevel>,
    pub point: PointSky,
}

/// Bit-exact IEEE-754 binary16 conversion matching `toHalf` in `index.html`.
#[inline]
pub fn to_half(v: f32) -> u16 {
    let x = v.to_bits();
    let mut bits = ((x >> 16) & 0x8000) as u32;
    let mut m = (x >> 12) & 0x07ff;
    let e = (x >> 23) & 0xff;
    if e < 103 {
        return bits as u16;
    }
    if e > 142 {
        return (bits | 0x7c00) as u16;
    }
    if e < 113 {
        m |= 0x0800;
        return (bits + ((m >> (114 - e)) + ((m >> (113 - e)) & 1))) as u16;
    }
    bits |= ((e - 112) << 10) | (m >> 1);
    (bits + (m & 1)) as u16
}

#[inline]
fn half_radiance(bits: u32) -> f32 {
    let exponent = bits >> 10;
    let fraction = bits & 1023;
    if exponent != 0 {
        ((1024 + fraction) as f32) * 2.0_f32.powi(exponent as i32 - 25)
    } else {
        (fraction as f32) * 2.0_f32.powi(-24)
    }
}

#[inline]
fn bv_temperature(bv: f64) -> f64 {
    (4600.0 * (1.0 / (0.92 * bv + 1.7) + 1.0 / (0.92 * bv + 0.62))).clamp(1000.0, 40000.0)
}

#[inline]
fn kelvin_rgb(kelvin: f64) -> [f64; 3] {
    let t = kelvin / 100.0;
    let (r, g) = if t <= 66.0 {
        (255.0, 99.47 * t.ln() - 161.12)
    } else {
        (
            329.7 * (t - 60.0).powf(-0.1332),
            288.12 * (t - 60.0).powf(-0.0755),
        )
    };
    let b = if t >= 66.0 {
        255.0
    } else if t <= 19.0 {
        0.0
    } else {
        138.52 * (t - 10.0).ln() - 305.04
    };
    let c = [
        r.clamp(0.0, 255.0) / 255.0,
        g.clamp(0.0, 255.0) / 255.0,
        b.clamp(0.0, 255.0) / 255.0,
    ];
    let l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    [
        (l + (c[0] - l) * 1.12).clamp(0.0, 1.0),
        (l + (c[1] - l) * 1.12).clamp(0.0, 1.0),
        (l + (c[2] - l) * 1.12).clamp(0.0, 1.0),
    ]
}

#[inline]
fn hash_2d(i: i32, j: i32) -> f64 {
    let mut n = i.wrapping_mul(374761393).wrapping_add(j.wrapping_mul(668265263)) as u32;
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    ((n ^ (n >> 16)) as f64) / 4294967296.0
}

#[inline]
fn n2(x: f64, y: f64) -> f64 {
    let ix = x.floor() as i32;
    let iy = y.floor() as i32;
    let fx = x - ix as f64;
    let fy = y - iy as f64;
    let sx = fx * fx * (3.0 - 2.0 * fx);
    let sy = fy * fy * (3.0 - 2.0 * fy);
    let a = hash_2d(ix, iy);
    let b = hash_2d(ix + 1, iy);
    let c = hash_2d(ix, iy + 1);
    let d = hash_2d(ix + 1, iy + 1);
    a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

#[inline]
fn fbm2(mut x: f64, mut y: f64) -> f64 {
    let mut v = 0.0;
    let mut a = 0.5;
    for _ in 0..5 {
        v += a * n2(x, y);
        let x2 = x * 2.07 + 13.1;
        y = y * 2.07 - 8.4;
        x = x2;
        a *= 0.5;
    }
    v
}

#[inline]
fn gal_lb(ra_deg: f64, dec_deg: f64) -> (f64, f64) {
    let a = ra_deg.to_radians();
    let d = dec_deg.to_radians();
    let a_n = 192.85948_f64.to_radians();
    let d_n = 27.12825_f64.to_radians();
    let l_n = 122.93192_f64.to_radians();
    let sinb = d.sin() * d_n.sin() + d.cos() * d_n.cos() * (a - a_n).cos();
    let b = sinb.clamp(-1.0, 1.0).asin();
    let y = d.cos() * (a - a_n).sin();
    let x = d.cos() * d_n.sin() * (a - a_n).cos() - d.sin() * d_n.cos();
    (l_n - y.atan2(x), b)
}

pub fn sky_cube_size(sky_res: u32) -> u32 {
    (((sky_res as f64 * 5.0 / 64.0).round() as u32) * 4).max(4)
}

#[inline]
fn sky_cube_locate(x: f64, y: f64, z: f64) -> (usize, f64, f64) {
    let (ax, ay, az) = (x.abs(), y.abs(), z.abs());
    let (f, ma, sc, tc) = if ax >= ay && ax >= az {
        if x > 0.0 {
            (0, ax, -z, -y)
        } else {
            (1, ax, z, -y)
        }
    } else if ay >= az {
        if y > 0.0 {
            (2, ay, x, z)
        } else {
            (3, ay, x, -z)
        }
    } else if z > 0.0 {
        (4, az, x, -y)
    } else {
        (5, az, -x, -y)
    };
    (f, (sc / ma + 1.0) * 0.5, (tc / ma + 1.0) * 0.5)
}

#[inline]
fn sky_cube_dir(f: usize, sc: f64, tc: f64) -> [f64; 3] {
    match f {
        0 => [1.0, -tc, -sc],
        1 => [-1.0, -tc, sc],
        2 => [sc, 1.0, tc],
        3 => [sc, -1.0, -tc],
        4 => [sc, -tc, 1.0],
        _ => [-sc, -tc, -1.0],
    }
}

fn sky_cube_areas(n: usize) -> Vec<f64> {
    let area_fn = |x: f64, y: f64| (x * y).atan2((x * x + y * y + 1.0).sqrt());
    let mut out = vec![0.0_f64; n * n];
    for j in 0..n {
        let y0 = 2.0 * (j as f64) / (n as f64) - 1.0;
        let y1 = 2.0 * ((j + 1) as f64) / (n as f64) - 1.0;
        for i in 0..n {
            let x0 = 2.0 * (i as f64) / (n as f64) - 1.0;
            let x1 = 2.0 * ((i + 1) as f64) / (n as f64) - 1.0;
            out[j * n + i] =
                area_fn(x0, y0) - area_fn(x0, y1) - area_fn(x1, y0) + area_fn(x1, y1);
        }
    }
    out
}

fn sky_milky_way(mw_w: usize, mw_h: usize) -> Vec<f32> {
    let mut mw = vec![0.0_f32; mw_w * mw_h * 3];
    let compute_row = |y: usize, row: &mut [f32]| {
        let lat = (0.5 - (y as f64 + 0.5) / mw_h as f64) * 180.0;
        for x in 0..mw_w {
            let lon = ((x as f64 + 0.5) / mw_w as f64) * 360.0;
            let (l, b) = gal_lb(lon, lat);
            let b_deg = b.to_degrees();
            let band = (-0.5 * (b_deg * b_deg) / 64.0).exp();
            let bulge = (-0.5 * (l * l + b * b) / (0.22 * 0.22)).exp();
            let dust = fbm2(l * 2.8 + 4.0, b * 9.0);
            let lanes = (0.52 - dust).max(0.0);
            let glow = band * (0.22 + 0.55 * dust) * (1.0 - 0.72 * lanes * lanes * band);
            let t = 0.22 + 0.78 * dust;
            let g = (glow * 0.42 + bulge * 0.28) * 0.28;
            let o = x * 3;
            row[o] = ((1.00 * t + 0.38 * (1.0 - t)) * g + 0.001) as f32;
            row[o + 1] = ((0.74 * t + 0.52 * (1.0 - t)) * g + 0.0012) as f32;
            row[o + 2] = ((0.48 * t + 0.95 * (1.0 - t)) * g + 0.0022) as f32;
        }
    };

    #[cfg(not(target_family = "wasm"))]
    mw.par_chunks_mut(mw_w * 3)
        .enumerate()
        .for_each(|(y, row)| compute_row(y, row));

    #[cfg(target_family = "wasm")]
    for (y, row) in mw.chunks_mut(mw_w * 3).enumerate() {
        compute_row(y, row);
    }

    mw
}

fn sky_milky_way_cube(n: usize, mw_w: usize, mw: &[f32]) -> Vec<f32> {
    let mw_h = mw_w >> 1;
    let tau = std::f64::consts::TAU;
    let mut out = vec![0.0_f32; 6 * n * n * 4];
    let fill_face = |f: usize, face_buf: &mut [f32]| {
        for j in 0..n {
            let tc = 2.0 * (j as f64 + 0.5) / n as f64 - 1.0;
            for i in 0..n {
                let sc = 2.0 * (i as f64 + 0.5) / n as f64 - 1.0;
                let [x, y, z] = sky_cube_dir(f, sc, tc);
                let mut lon = z.atan2(x);
                if lon < 0.0 {
                    lon += tau;
                }
                let lat = y.atan2((x * x + z * z).sqrt());
                let fy = (0.5 - lat / std::f64::consts::PI) * (mw_h as f64) - 0.5;
                let y0 = (fy.floor() as isize).clamp(0, (mw_h as isize) - 2) as usize;
                let ty = (fy - y0 as f64).clamp(0.0, 1.0) as f32;
                let fx = lon / tau * (mw_w as f64) - 0.5;
                let x0_floor = fx.floor();
                let tx = (fx - x0_floor) as f32;
                let x0 = (x0_floor as isize).rem_euclid(mw_w as isize) as usize;
                let x1 = if x0 + 1 == mw_w { 0 } else { x0 + 1 };
                let r0 = y0 * mw_w;
                let r1 = r0 + mw_w;
                let wa = (1.0 - tx) * (1.0 - ty);
                let wb = tx * (1.0 - ty);
                let wd = (1.0 - tx) * ty;
                let we = tx * ty;
                let ia = (r0 + x0) * 3;
                let ib = (r0 + x1) * 3;
                let id = (r1 + x0) * 3;
                let ie = (r1 + x1) * 3;
                let o = (j * n + i) * 4;
                let r = mw[ia] * wa + mw[ib] * wb + mw[id] * wd + mw[ie] * we;
                let g = mw[ia + 1] * wa + mw[ib + 1] * wb + mw[id + 1] * wd + mw[ie + 1] * we;
                let b = mw[ia + 2] * wa + mw[ib + 2] * wb + mw[id + 2] * wd + mw[ie + 2] * we;
                face_buf[o] = r;
                face_buf[o + 1] = g;
                face_buf[o + 2] = b;
                face_buf[o + 3] = 0.5 * (0.2126 * r + 0.7152 * g + 0.0722 * b);
            }
        }
    };

    #[cfg(not(target_family = "wasm"))]
    out.par_chunks_mut(n * n * 4)
        .enumerate()
        .for_each(|(f, face_buf)| fill_face(f, face_buf));

    #[cfg(target_family = "wasm")]
    for (f, face_buf) in out.chunks_mut(n * n * 4).enumerate() {
        fill_face(f, face_buf);
    }

    out
}

fn sky_cube_mips(mut cur: Vec<f32>, mut cn: usize, mut area: Vec<f64>) -> Vec<CubeMipLevel> {
    let mut levels = Vec::new();
    loop {
        #[cfg(not(target_family = "wasm"))]
        let u16_data: Vec<u16> = cur.par_iter().map(|&v| to_half(v)).collect();
        #[cfg(target_family = "wasm")]
        let u16_data: Vec<u16> = cur.iter().map(|&v| to_half(v)).collect();

        levels.push(CubeMipLevel {
            size: cn as u32,
            layers: 6,
            data: u16_data,
        });
        if cn == 1 {
            break;
        }
        let nn = (cn >> 1).max(1);
        let mut next = vec![0.0_f32; 6 * nn * nn * 4];
        let down_face = |f: usize, out_face: &mut [f32]| {
            let b = f * cn * cn;
            for y in 0..nn {
                let ya = y * 2;
                let yb = (ya + 1).min(cn - 1);
                for x in 0..nn {
                    let xa = x * 2;
                    let xb = (xa + 1).min(cn - 1);
                    let t00 = ya * cn + xa;
                    let t01 = ya * cn + xb;
                    let t10 = yb * cn + xa;
                    let t11 = yb * cn + xb;
                    let w00 = area[t00];
                    let w01 = area[t01];
                    let w10 = area[t10];
                    let w11 = area[t11];
                    let inv = 1.0 / (w00 + w01 + w10 + w11);
                    let o00 = (b + t00) * 4;
                    let o01 = (b + t01) * 4;
                    let o10 = (b + t10) * 4;
                    let o11 = (b + t11) * 4;
                    let o = (y * nn + x) * 4;
                    for ch in 0..4 {
                        out_face[o + ch] = ((cur[o00 + ch] as f64 * w00
                            + cur[o01 + ch] as f64 * w01
                            + cur[o10 + ch] as f64 * w10
                            + cur[o11 + ch] as f64 * w11)
                            * inv) as f32;
                    }
                }
            }
        };

        #[cfg(not(target_family = "wasm"))]
        next.par_chunks_mut(nn * nn * 4)
            .enumerate()
            .for_each(|(f, face)| down_face(f, face));

        #[cfg(target_family = "wasm")]
        for (f, face) in next.chunks_mut(nn * nn * 4).enumerate() {
            down_face(f, face);
        }

        cur = next;
        cn = nn;
        area = sky_cube_areas(cn);
    }
    levels
}

pub fn bake_sky(sky_res: u32, catalog: &StarCatalog, faint_only: bool) -> Vec<CubeMipLevel> {
    let mw_w = sky_res.min(512) as usize;
    let mw = sky_milky_way(mw_w, mw_w >> 1);
    bake_sky_with_mw(sky_res, catalog, faint_only, mw_w, &mw)
}

fn bake_sky_with_mw(
    sky_res: u32,
    catalog: &StarCatalog,
    faint_only: bool,
    mw_w: usize,
    mw: &[f32],
) -> Vec<CubeMipLevel> {
    let n = if faint_only {
        (sky_cube_size(sky_res) >> 1) as usize
    } else {
        sky_cube_size(sky_res) as usize
    };
    let mut buf = sky_milky_way_cube(n, mw_w, mw);
    let area = sky_cube_areas(n);
    let star_flux = (std::f64::consts::TAU / 1024.0).powi(2);
    let inv_sigma2 = 1.0 / (2.0 * 0.36 * 0.36);
    let mut taps: [(usize, f64); 9] = [(0, 0.0); 9];

    for i in 0..catalog.count {
        let o = i * 6;
        let mag = (catalog.bytes[o + 4] as f64 / 255.0) * 11.0 - 2.0;
        if faint_only {
            break; // Every catalogue star is a point source.
        }
        let lon_raw = ((catalog.bytes[o] as u16) << 8) | (catalog.bytes[o + 1] as u16);
        let lat_raw = ((catalog.bytes[o + 2] as u16) << 8) | (catalog.bytes[o + 3] as u16);
        let lon = (lon_raw as f64 / 65536.0) * std::f64::consts::TAU;
        let lat = (lat_raw as f64 / 65536.0 - 0.5) * std::f64::consts::PI;
        let bv = (catalog.bytes[o + 5] as f64 / 255.0) * 2.5 - 0.5;

        let flux_base = 10.0_f64.powf(-0.4 * (mag.max(-1.4) - 4.6));
        let vis = (flux_base / (1.0 + 0.62 * flux_base)).min(6.2);
        let temperature = bv_temperature(bv);
        let col = kelvin_rgb(temperature);
        let flux = vis * 0.95 * star_flux;
        let moment = (0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2]) * temperature / 10000.0;

        let (slat, clat) = lat.sin_cos();
        let (slon, clon) = lon.sin_cos();
        let d = [clat * clon, slat, clat * slon];
        let (f, u, v) = sky_cube_locate(d[0], d[1], d[2]);
        let fu = u * n as f64 - 0.5;
        let fv = v * n as f64 - 0.5;
        let cx = fu.round() as isize;
        let cy = fv.round() as isize;

        let mut norm = 0.0_f64;
        let mut ti_idx = 0usize;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let ii = cx + dx;
                let jj = cy + dy;
                let w = (-inv_sigma2
                    * ((ii as f64 - fu).powi(2) + (jj as f64 - fv).powi(2)))
                .exp();
                let (tf, ti, tj) = if ii < 0 || jj < 0 || ii >= n as isize || jj >= n as isize {
                    let e = sky_cube_dir(
                        f,
                        2.0 * (ii as f64 + 0.5) / n as f64 - 1.0,
                        2.0 * (jj as f64 + 0.5) / n as f64 - 1.0,
                    );
                    let (g, gu, gv) = sky_cube_locate(e[0], e[1], e[2]);
                    (
                        g,
                        ((gu * n as f64).floor() as usize).min(n - 1),
                        ((gv * n as f64).floor() as usize).min(n - 1),
                    )
                } else {
                    (f, ii as usize, jj as usize)
                };
                let t = tj * n + ti;
                taps[ti_idx] = (tf * n * n + t, w);
                ti_idx += 1;
                norm += w * area[t];
            }
        }
        let k = flux / norm;
        for &(idx, w) in &taps {
            let off = idx * 4;
            let wk = w * k;
            buf[off] += (col[0] * wk) as f32;
            buf[off + 1] += (col[1] * wk) as f32;
            buf[off + 2] += (col[2] * wk) as f32;
            buf[off + 3] += (moment * wk) as f32;
        }
    }

    sky_cube_mips(buf, n, area)
}

#[inline]
fn star_cube_face(d: [f64; 3]) -> usize {
    let (ax, ay, az) = (d[0].abs(), d[1].abs(), d[2].abs());
    if ax >= ay && ax >= az {
        if d[0] > 0.0 { 0 } else { 1 }
    } else if ay >= az {
        if d[1] > 0.0 { 2 } else { 3 }
    } else if d[2] > 0.0 {
        4
    } else {
        5
    }
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

struct StarGridSource {
    n: usize,
    /// One star per cell: flux RG/B (binary16), sub-cell position, moment.
    data: Vec<u32>,
    /// Distinct stars that share an occupied cell: (cell, the same 4 words).
    extra: Vec<(usize, [u32; 4])>,
    stars: usize,
    merged: usize,
}

/// Stars closer than this (in cells, ~0.6 px at default zoom) share one PSF.
const STAR_MERGE_CELLS: f64 = 1.0 / 16.0;

/// Every catalogue star becomes a point source. Coincident stars merge;
/// a distinct star in an occupied cell goes to the overflow list.
fn bake_star_grid(n: usize, catalog: &StarCatalog) -> StarGridSource {
    let mut data = vec![0u32; n * n * 6 * 4];
    let mut moments = vec![0.0_f32; n * n * 6];
    let mut flux = vec![0.0_f32; n * n * 6 * 4];
    let mut pos = vec![0.0_f64; n * n * 6 * 2];
    let mut extra = Vec::new();
    let mut stars = 0usize;
    let mut merged = 0usize;

    for i in 0..catalog.count {
        let o = i * 6;
        let mag = (catalog.bytes[o + 4] as f64 / 255.0) * 11.0 - 2.0;
        let lon_raw = ((catalog.bytes[o] as u16) << 8) | (catalog.bytes[o + 1] as u16);
        let lat_raw = ((catalog.bytes[o + 2] as u16) << 8) | (catalog.bytes[o + 3] as u16);
        let lon = (lon_raw as f64 / 65536.0) * std::f64::consts::TAU;
        let lat = (lat_raw as f64 / 65536.0 - 0.5) * std::f64::consts::PI;
        let bv = (catalog.bytes[o + 5] as f64 / 255.0) * 2.5 - 0.5;

        let f = 10.0_f64.powf(-0.4 * (mag.max(-1.4) - 4.6));
        let vis = (f / (1.0 + 0.62 * f)).min(6.2) * 0.95;
        let temperature = bv_temperature(bv);
        let col = kelvin_rgb(temperature);
        let (slat, clat) = lat.sin_cos();
        let (slon, clon) = lon.sin_cos();
        let d = [clat * clon, slat, clat * slon];
        let face = star_cube_face(d);
        let [nf, uf, vf] = STAR_FACES[face];
        let w = dot3(d, nf);
        let fu = (dot3(d, uf) / w * 0.5 + 0.5) * n as f64;
        let fv = (dot3(d, vf) / w * 0.5 + 0.5) * n as f64;
        let cu = (fu.floor() as isize).clamp(0, n as isize - 1) as usize;
        let cv = (fv.floor() as isize).clamp(0, n as isize - 1) as usize;
        let cell = (face * n + cv) * n + cu;
        let c = cell * 4;
        let lum = (vis * (col[0] + col[1] + col[2])) as f32;
        let moment = (vis * (0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2]) * temperature
            / 10000.0) as f32;
        let su = ((fu - cu as f64) * 65535.0).round().clamp(0.0, 65535.0) as u32;
        let sv = ((fv - cv as f64) * 65535.0).round().clamp(0.0, 65535.0) as u32;
        stars += 1;
        if flux[c + 3] > 0.0
            && (fu - pos[cell * 2]).hypot(fv - pos[cell * 2 + 1]) >= STAR_MERGE_CELLS
        {
            extra.push((
                cell,
                [
                    (to_half((vis * col[0]) as f32) as u32)
                        | ((to_half((vis * col[1]) as f32) as u32) << 16),
                    to_half((vis * col[2]) as f32) as u32,
                    su | (sv << 16),
                    moment.to_bits(),
                ],
            ));
            continue;
        }
        moments[cell] += moment;
        if flux[c + 3] > 0.0 {
            merged += 1;
            flux[c] += (vis * col[0]) as f32;
            flux[c + 1] += (vis * col[1]) as f32;
            flux[c + 2] += (vis * col[2]) as f32;
            if lum <= flux[c + 3] {
                continue;
            }
        } else {
            flux[c] = (vis * col[0]) as f32;
            flux[c + 1] = (vis * col[1]) as f32;
            flux[c + 2] = (vis * col[2]) as f32;
        }
        flux[c + 3] = lum;
        pos[cell * 2] = fu;
        pos[cell * 2 + 1] = fv;
        data[c + 2] = su | (sv << 16);
    }

    for cell in 0..(n * n * 6) {
        let c = cell * 4;
        if !(flux[c + 3] > 0.0) {
            continue;
        }
        data[c] = (to_half(flux[c]) as u32) | ((to_half(flux[c + 1]) as u32) << 16);
        data[c + 1] = to_half(flux[c + 2]) as u32;
        data[c + 3] = moments[cell].to_bits();
    }

    StarGridSource {
        n,
        data,
        extra,
        stars,
        merged,
    }
}

/// Calls `visit(cell, sx, sy, gap)` for every receiver cell within `reach`
/// (L-infinity, in cells) of a star at sub-cell position (x, y) on `face`,
/// including the neighbouring faces it projects onto.
fn star_receivers(
    n: usize,
    face: usize,
    x: f64,
    y: f64,
    mut visit: impl FnMut(usize, f64, f64, f64),
) {
    const REACH: f64 = 2.501;
    let u = x * 2.0 / n as f64 - 1.0;
    let v = y * 2.0 / n as f64 - 1.0;
    let [normal, axis_u, axis_v] = STAR_FACES[face];
    let d = [
        normal[0] + u * axis_u[0] + v * axis_v[0],
        normal[1] + u * axis_u[1] + v * axis_v[1],
        normal[2] + u * axis_u[2] + v * axis_v[2],
    ];
    for f in 0..6 {
        let (sx, sy) = if f == face {
            (x, y)
        } else {
            let [fn_v, fu_v, fv_v] = STAR_FACES[f];
            let den = dot3(d, fn_v);
            if den <= 0.0 {
                continue;
            }
            (
                (dot3(d, fu_v) / den + 1.0) * (n as f64) * 0.5,
                (dot3(d, fv_v) / den + 1.0) * (n as f64) * 0.5,
            )
        };
        let x0 = ((sx - REACH).floor() as isize).max(0) as usize;
        let x1 = ((sx + REACH).floor() as isize).min(n as isize - 1);
        let y0 = ((sy - REACH).floor() as isize).max(0) as usize;
        let y1 = ((sy + REACH).floor() as isize).min(n as isize - 1);
        if x1 < x0 as isize || y1 < y0 as isize {
            continue;
        }
        for cy in y0..=(y1 as usize) {
            for cx in x0..=(x1 as usize) {
                let gap = (cx as f64 - sx)
                    .max(sx - cx as f64 - 1.0)
                    .max(cy as f64 - sy)
                    .max(sy - cy as f64 - 1.0);
                visit((f * n + cy) * n + cx, sx, sy, gap);
            }
        }
    }
}

/// Converts the star grid and its overflow into the receiver-cell candidate
/// atlas read by `skyQuadStars` / `readStarEntry` in `shaders/wgsl/scene.wgsl`.
/// Each list holds tight candidates (within 0.6 cell), then near ones (1.3),
/// then the rest (2.5); the header packs the three counts.
pub fn build_star_atlas(catalog: &StarCatalog) -> StarAtlas {
    // Include rounding at the shader's 1.3/0.6 cutoffs.
    const NEAR_REACH: f64 = 1.301;
    const TIGHT_REACH: f64 = 0.601;
    let source = bake_star_grid(256, catalog);
    let n = source.n;
    let grid = &source.data;
    let cells = 6 * n * n;

    // Grid stars first, then overflow: (source cell, photometry words).
    let mut sources: Vec<(usize, [u32; 4])> = (0..cells)
        .filter(|&c| grid[c * 4] != 0 || grid[c * 4 + 1] != 0)
        .map(|c| {
            (
                c,
                [
                    grid[c * 4],
                    grid[c * 4 + 1],
                    grid[c * 4 + 2],
                    grid[c * 4 + 3],
                ],
            )
        })
        .collect();
    sources.extend(source.extra.iter().copied());
    let position = |cell: usize, w: &[u32; 4]| {
        (
            cell / (n * n),
            (cell % n) as f64 + (w[2] & 65535) as f64 / 65535.0,
            ((cell / n) % n) as f64 + (w[2] >> 16) as f64 / 65535.0,
        )
    };

    // Pass 1: candidate list lengths per receiver cell.
    let mut count = vec![0u8; cells];
    let mut near = vec![0u8; cells];
    let mut tight = vec![0u8; cells];
    for (cell, w) in &sources {
        let (face, x, y) = position(*cell, w);
        star_receivers(n, face, x, y, |r, _, _, gap| {
            assert!(
                count[r] < 255,
                "Point-star atlas candidate count exceeds 8 bits"
            );
            count[r] += 1;
            if gap <= NEAR_REACH {
                near[r] += 1;
            }
            if gap <= TIGHT_REACH {
                tight[r] += 1;
            }
        });
    }

    let mut tail = vec![0u32; cells];
    let photometry_end = cells + 2 * sources.len();
    let mut size = photometry_end;
    for cell in 0..cells {
        if count[cell] > 0 {
            tail[cell] = size as u32;
            size += (count[cell] - 1) as usize;
        }
    }
    assert!(size < (1 << 24), "Point-star atlas address exceeds 24 bits");
    assert!(
        photometry_end < (1 << 20),
        "Point-star photometry address exceeds 20 bits"
    );
    let layers = size.div_ceil(n * n);
    let mut words = vec![0u32; layers * n * n * 4];
    for cell in 0..cells {
        // Bits 20-23 hold the tight count; 15 sends the shader to the near list.
        words[cell * 4 + 2] = ((near[cell] as u32) << 24) | ((tight[cell].min(15) as u32) << 20);
        words[cell * 4 + 3] = tail[cell] | ((count[cell] as u32) << 24);
        // Independent write cursors: tight, then near, then the rest.
        count[cell] = near[cell];
        near[cell] = tight[cell];
        tight[cell] = 0;
    }

    // Pass 2: write photometry and candidate records.
    for (index, (cell, w)) in sources.iter().enumerate() {
        let phot = (cells + 2 * index) as u32;
        let p_off = (phot as usize) * 4;
        let r = half_radiance(w[0] & 65535);
        let g = half_radiance(w[0] >> 16);
        let b = half_radiance(w[1] & 65535);
        // Keep the original RGB and precompute the observer-independent
        // portions of the Planck shift, as in the JavaScript atlas builder.
        let y = 0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b);
        let temperature = (10000.0 * f64::from(f32::from_bits(w[3])) / y).clamp(1000.0, 40000.0);
        let inv_t = temperature.recip();
        words[p_off] = r.to_bits();
        words[p_off + 1] = g.to_bits();
        words[p_off + 2] = b.to_bits();
        words[p_off + 3] = (inv_t as f32).to_bits();
        words[p_off + 4] = ((f64::from(r) * (23586.5 * inv_t).exp_m1()) as f32).to_bits();
        words[p_off + 5] = ((f64::from(g) * (26159.6 * inv_t).exp_m1()) as f32).to_bits();
        words[p_off + 6] = ((f64::from(b) * (31277.8 * inv_t).exp_m1()) as f32).to_bits();
        words[p_off + 7] = (y as f32).to_bits();
        let (face, x, y) = position(*cell, w);
        star_receivers(n, face, x, y, |r, sx, sy, gap| {
            let cursor = if gap <= TIGHT_REACH {
                &mut tight[r]
            } else if gap <= NEAR_REACH {
                &mut near[r]
            } else {
                &mut count[r]
            };
            let slot = *cursor as usize;
            *cursor += 1;
            let dst = 4 * if slot == 0 {
                r
            } else {
                tail[r] as usize + slot - 1
            };
            words[dst] = ((sx * 2.0 / n as f64 - 1.0) as f32).to_bits();
            words[dst + 1] = ((sy * 2.0 / n as f64 - 1.0) as f32).to_bits();
            words[dst + 2] |= phot;
        });
    }

    StarAtlas {
        n: n as u32,
        layers: layers as u32,
        data: words,
        star_count: source.stars,
        merged_count: source.merged,
    }
}

pub fn bake_point_sky(sky_res: u32, catalog: &StarCatalog) -> PointSky {
    let mw_w = sky_res.min(512) as usize;
    let mw = sky_milky_way(mw_w, mw_w >> 1);
    PointSky {
        diffuse: bake_sky_with_mw(sky_res, catalog, true, mw_w, &mw),
        atlas: build_star_atlas(catalog),
    }
}

/// Bakes full sky cubemap, Milky Way diffuse cubemap, and point-star atlas while
/// computing the procedural Milky Way only once.
pub fn bake_all_sky_assets(sky_res: u32, catalog: &StarCatalog) -> BakedAssets {
    let mw_w = sky_res.min(512) as usize;
    let mw = sky_milky_way(mw_w, mw_w >> 1);

    #[cfg(not(target_family = "wasm"))]
    let (sky, (diffuse, atlas)) = rayon::join(
        || bake_sky_with_mw(sky_res, catalog, false, mw_w, &mw),
        || {
            rayon::join(
                || bake_sky_with_mw(sky_res, catalog, true, mw_w, &mw),
                || build_star_atlas(catalog),
            )
        },
    );

    #[cfg(target_family = "wasm")]
    let (sky, (diffuse, atlas)) = (
        bake_sky_with_mw(sky_res, catalog, false, mw_w, &mw),
        (
            bake_sky_with_mw(sky_res, catalog, true, mw_w, &mw),
            build_star_atlas(catalog),
        ),
    );

    BakedAssets {
        sky,
        point: PointSky { diffuse, atlas },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_hyg_catalog_loads_and_builds_atlas() {
        let cat = StarCatalog::embedded_hyg();
        assert_eq!(cat.count, 83_479);
        let atlas = build_star_atlas(&cat);
        assert_eq!(atlas.n, 256);
        assert!(atlas.layers >= 7);
        assert!(atlas.star_count > 6000);
        // Verify to_half matches known IEEE-754 half values.
        assert_eq!(to_half(1.0), 0x3c00);
        assert_eq!(to_half(0.0), 0x0000);
    }
}
