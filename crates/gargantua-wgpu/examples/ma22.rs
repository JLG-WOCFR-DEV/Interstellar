//! MA22 — Motion stability measurement & cause-isolation harness.
//!
//! Replays fixed 5 s @ 60 fps sequences with locked clocks, pose, exposure, and
//! render resolution, comparing single-frame live output against a spatially
//! supersampled reference (same instant, zero motion blur).
//!
//! Usage:
//!   cargo run --release -p gargantua-wgpu --example ma22
//!   SEQ=ocean,ice FRAMES=60 SSAA=8 DUMP=/tmp/ma22 cargo run --release -p gargantua-wgpu --example ma22
//!   PL15=1 cargo run --release -p gargantua-wgpu --example ma22

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use anyhow::Result;
use gargantua_core::{
    CameraController, CameraMode, DESTINATIONS, ImageStyle, RenderState, Settings, Shot, World,
    StarCatalog, bake_all_sky_assets, build_schwarzschild_tables,
};
use gargantua_wgpu::headless::HeadlessGpu;

#[derive(Clone, Copy)]
struct Rect {
    name: &'static str,
    // Normalized [0, 1] bounding box: x0, y0, x1, y1
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}

impl Rect {
    fn pixels(&self, w: u32, h: u32) -> (u32, u32, u32, u32) {
        let x0 = ((self.x0 * w as f32).round() as u32).min(w);
        let y0 = ((self.y0 * h as f32).round() as u32).min(h);
        let x1 = ((self.x1 * w as f32).round() as u32).clamp(x0.saturating_add(1).min(w), w);
        let y1 = ((self.y1 * h as f32).round() as u32).clamp(y0.saturating_add(1).min(h), h);
        (x0, y0, x1, y1)
    }
}

#[derive(Clone, Copy)]
struct Variant {
    name: &'static str,
    hold: bool,
    two_scales: bool,
    motion_scale: f32,
    air: bool,
    ship: bool,
}

fn halton(mut i: u32, base: u32) -> f32 {
    let (mut f, mut r) = (1.0, 0.0);
    while i > 0 {
        f /= base as f32;
        r += f * (i % base) as f32;
        i /= base;
    }
    r
}

fn ssaa_offsets(ssaa: u32) -> Vec<(f32, f32)> {
    match ssaa {
        1 => vec![(0.0, 0.0)],
        // 2x2 Rotated Grid Super-Sampling (exact zero mean bias, 4 unique x & y strata)
        4 => vec![(-0.375, -0.125), (0.125, -0.375), (0.375, 0.125), (-0.125, 0.375)],
        // 3x3 centered stratified grid (exact zero mean bias)
        9 => {
            let mut out = Vec::with_capacity(9);
            for j in 0..3 {
                for i in 0..3 {
                    out.push(((i as f32 - 1.0) / 3.0, (j as f32 - 1.0) / 3.0));
                }
            }
            out
        }
        // 4x4 centered stratified grid (exact zero mean bias)
        16 => {
            let mut out = Vec::with_capacity(16);
            for j in 0..4 {
                for i in 0..4 {
                    out.push(((i as f32 - 1.5) / 4.0, (j as f32 - 1.5) / 4.0));
                }
            }
            out
        }
        n => (0..n).map(|k| (halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5)).collect(),
    }
}

fn luma_u8(rgba: &[u8]) -> Vec<f32> {
    rgba.chunks_exact(4)
        .map(|p| 0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32)
        .collect()
}

fn write_ppm(path: &Path, w: u32, h: u32, rgba: &[u8]) -> Result<()> {
    let mut f = File::create(path)?;
    write!(f, "P6\n{w} {h}\n255\n")?;
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for px in rgba.chunks_exact(4) {
        rgb.extend_from_slice(&px[..3]);
    }
    f.write_all(&rgb)?;
    Ok(())
}

fn draw_box(rgba: &mut [u8], w: u32, h: u32, rect: Rect, color: [u8; 3]) {
    let (x0, y0, x1, y1) = rect.pixels(w, h);
    let mut put = |x: u32, y: u32| {
        if x < w && y < h {
            let idx = ((y * w + x) * 4) as usize;
            rgba[idx] = color[0];
            rgba[idx + 1] = color[1];
            rgba[idx + 2] = color[2];
        }
    };
    for x in x0..x1 {
        put(x, y0);
        put(x, y1.saturating_sub(1));
    }
    for y in y0..y1 {
        put(x0, y);
        put(x1.saturating_sub(1), y);
    }
}

fn build_states(seq: &str, frames: usize, w: u32, h: u32) -> (Vec<RenderState>, Vec<Rect>, Vec<Variant>) {
    let planet = DESTINATIONS.iter().find(|d| d.cam == CameraMode::Planet).unwrap();
    let dt_ms = 1000.0 / 60.0;
    let steps = 120.0;
    let mut states = Vec::with_capacity(frames);

    let (zones, variants) = match seq {
        "ocean" | "ice" => {
            let ice = seq == "ice";
            let turn = if ice { 0.6 } else { 0.3 };
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = 54.0;
            cam.travel(&mut settings, planet, 0.0, false);
            settings.world = if ice { World::Ice } else { World::Ocean };
            (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (-1.0, 0.35, 1.9);
            // Compute a single locked exposure from the midpoint pose so exposure never drifts.
            let mid_state = cam.step(&settings, 0.0, 0.0, w, h, steps, 0.6);
            let fixed_expo = mid_state.expo;

            // Reset camera cleanly
            let mut cam = CameraController::default();
            cam.disk_time = 54.0;
            cam.travel(&mut settings, planet, 0.0, false);
            settings.world = if ice { World::Ice } else { World::Ocean };
            (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (-1.0, 0.35, 1.9);
            for i in 0..frames {
                if i > 0 {
                    cam.planet_yaw += turn / 60.0;
                }
                let mut st = cam.step(&settings, i as f64 * dt_ms, if i > 0 { dt_ms } else { 0.0 }, w, h, steps, 0.6);
                st.expo = fixed_expo;
                st.use_cache = false;
                st.reuse_scene = false;
                st.moving = false;
                st.sample_count = 1;
                st.history_weight = 0.0;
                st.jx = 0.0;
                st.jy = 0.0;
                states.push(st);
            }
            let zones = vec![
                Rect { name: "full", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
                // Tracked disk arcs around projected black hole, excluding planet globe
                Rect { name: "disk-arcs", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
                // Tracked planet globe itself
                Rect { name: "planet", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
            ];
            let variants = vec![
                Variant { name: "hold=1 (live)", hold: true, two_scales: true, motion_scale: 1.0, air: false, ship: false },
                Variant { name: "hold=0 (2scale)", hold: false, two_scales: true, motion_scale: 1.0, air: false, ship: false },
                Variant { name: "hold=0 (1pass)", hold: false, two_scales: false, motion_scale: 1.0, air: false, ship: false },
            ];
            (zones, variants)
        }
        "graze" => {
            // Flyby skimming the grazing gas (13.0 s -> 18.0 s)
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = 37.0;
            cam.set_mode(&mut settings, CameraMode::Flyby, 0.001);
            let _ = cam.step(&settings, 0.0, 16.0, w, h, steps, 0.6);
            cam.flyby_t0_ms = Some(-13_000.0);
            let first = cam.step(&settings, 0.0, 0.0, w, h, steps, 0.6);
            let fixed_expo = first.expo;

            let mut cam = CameraController::default();
            cam.disk_time = 37.0;
            cam.set_mode(&mut settings, CameraMode::Flyby, 0.001);
            let _ = cam.step(&settings, 0.0, 16.0, w, h, steps, 0.6);
            cam.flyby_t0_ms = Some(-13_000.0);
            for i in 0..frames {
                let mut st = cam.step(&settings, i as f64 * dt_ms, if i > 0 { dt_ms } else { 0.0 }, w, h, steps, 0.6);
                st.expo = fixed_expo;
                st.use_cache = false;
                st.reuse_scene = false;
                st.hold = false;
                st.moving = false;
                st.sample_count = 1;
                st.history_weight = 0.0;
                st.jx = 0.0;
                st.jy = 0.0;
                st.ship = None;
                states.push(st);
            }
            let zones = vec![
                Rect { name: "full", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
                // Grazing gas horizon & deck where bricks/streaks appear
                Rect { name: "gas-horizon", x0: 0.05, y0: 0.46, x1: 0.95, y1: 0.66 },
                // Arch & upper filaments
                Rect { name: "gas-arch", x0: 0.15, y0: 0.05, x1: 0.85, y1: 0.42 },
            ];
            let variants = vec![
                Variant { name: "scale=1.0 (2scale)", hold: false, two_scales: true, motion_scale: 1.0, air: false, ship: false },
                Variant { name: "scale=0.7 (motion)", hold: false, two_scales: true, motion_scale: 0.7, air: false, ship: false },
                Variant { name: "scale=1.0 (1pass)", hold: false, two_scales: false, motion_scale: 1.0, air: false, ship: false },
            ];
            (zones, variants)
        }
        "edge" => {
            // Skimming past the edge of the gas horizon ("bord" region: dist ~ 4.35, pitch ~ 0.115)
            let settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.reset_interstellar();
            cam.disk_time = 54.0;
            (cam.yaw, cam.pitch, cam.dist) = (0.38, 0.115, 4.35);
            let first = cam.step(&settings, 0.0, 0.0, w, h, steps, 0.6);
            let fixed_expo = first.expo;

            let mut cam = CameraController::default();
            cam.reset_interstellar();
            cam.disk_time = 54.0;
            (cam.yaw, cam.pitch, cam.dist) = (0.38, 0.115, 4.35);
            for i in 0..frames {
                if i > 0 {
                    cam.yaw += 0.18 / 60.0;
                }
                let mut st = cam.step(&settings, i as f64 * dt_ms, if i > 0 { dt_ms } else { 0.0 }, w, h, steps, 0.6);
                st.expo = fixed_expo;
                st.use_cache = false;
                st.reuse_scene = false;
                st.hold = false;
                st.moving = false;
                st.sample_count = 1;
                st.history_weight = 0.0;
                st.jx = 0.0;
                st.jy = 0.0;
                states.push(st);
            }
            let zones = vec![
                Rect { name: "full", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
                // Band where the gas passes behind its own horizon (bricks/checkerboard)
                Rect { name: "gas-limb", x0: 0.05, y0: 0.48, x1: 0.95, y1: 0.65 },
            ];
            let variants = vec![
                Variant { name: "scale=1.0 (2scale)", hold: false, two_scales: true, motion_scale: 1.0, air: false, ship: false },
                Variant { name: "scale=0.7 (motion)", hold: false, two_scales: true, motion_scale: 0.7, air: false, ship: false },
                Variant { name: "scale=1.0 (1pass)", hold: false, two_scales: false, motion_scale: 1.0, air: false, ship: false },
            ];
            (zones, variants)
        }
        "ship-idle" | "ship-thrust" => {
            let thrust = seq == "ship-thrust";
            // engineLoad() = 0.5 + 0.5 * sin(0.29 * disk_time)
            // idle trough around t = 16.25 (sin ~ -1); peak thrust around t = 27.08 (sin ~ +1)
            let start_disk_time = if thrust { 25.5 } else { 14.8 };
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = start_disk_time;
            cam.shoot(&mut settings, Shot::find("ship").unwrap(), 0.0, false);
            (cam.ship_yaw, cam.ship_pitch, cam.ship_dist) = (-0.55, 0.14, 0.12);
            let first = cam.step(&settings, 0.0, 0.0, w, h, steps, 0.6);
            let fixed_expo = first.expo;

            let mut cam = CameraController::default();
            cam.disk_time = start_disk_time;
            cam.shoot(&mut settings, Shot::find("ship").unwrap(), 0.0, false);
            (cam.ship_yaw, cam.ship_pitch, cam.ship_dist) = (-0.55, 0.14, 0.12);
            for i in 0..frames {
                if i > 0 {
                    cam.ship_yaw += 0.28 / 60.0;
                }
                let mut st = cam.step(&settings, i as f64 * dt_ms, if i > 0 { dt_ms } else { 0.0 }, w, h, steps, 0.6);
                st.expo = fixed_expo;
                st.use_cache = false;
                st.reuse_scene = false;
                st.hold = false;
                st.moving = false;
                st.sample_count = 1;
                st.history_weight = 0.0;
                st.jx = 0.0;
                st.jy = 0.0;
                states.push(st);
            }
            let zones = vec![
                Rect { name: "full", x0: 0.0, y0: 0.0, x1: 1.0, y1: 1.0 },
                // Tight ROI on ship ring, nozzles & plumes (centered throughout orbit)
                Rect { name: "ship-body", x0: 0.32, y0: 0.26, x1: 0.68, y1: 0.92 },
                // Dark sky & stars next to ship/exhaust
                Rect { name: "stars-near", x0: 0.78, y0: 0.02, x1: 0.99, y1: 0.35 },
            ];
            let variants = vec![
                Variant { name: "air=1 (live)", hold: false, two_scales: true, motion_scale: 1.0, air: true, ship: true },
                Variant { name: "air=0 (no heat)", hold: false, two_scales: true, motion_scale: 1.0, air: false, ship: true },
                Variant { name: "air=0 (1pass)", hold: false, two_scales: false, motion_scale: 1.0, air: false, ship: true },
            ];
            (zones, variants)
        }
        other => panic!("Unknown sequence: {other}"),
    };

    (states, zones, variants)
}

fn percentile(sorted: &[f32], q: f64) -> f32 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * q).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn render_reference(gpu: &mut HeadlessGpu, state: &RenderState, ssaa: u32, air: bool, ship: bool) -> Result<Vec<u8>> {
    let (w, h) = (gpu.width, gpu.height);
    let offsets = ssaa_offsets(ssaa);
    gpu.renderer.reset_history();
    gpu.renderer.set_two_scales(false);
    gpu.renderer.set_air(air);
    gpu.renderer.set_ship(ship);
    gpu.renderer.set_ring(true);
    for (k, &(ox, oy)) in offsets.iter().enumerate() {
        let mut st = state.clone();
        st.hold = false;
        st.moving = false;
        st.use_cache = false;
        st.reuse_scene = false;
        st.sample_count = (k + 1) as u32;
        st.history_weight = k as f32 / (k + 1) as f32;
        st.jx = ox * 2.0 / w as f32;
        st.jy = oy * 2.0 / h as f32;
        gpu.renderer.render_to_view(&gpu.output_view, w, h, &st);
    }
    gpu.read_output()
}

fn run_variant(
    gpu: &mut HeadlessGpu,
    states: &[RenderState],
    v: Variant,
    dump_frame: Option<usize>,
) -> Result<(Vec<Vec<f32>>, Option<Vec<u8>>)> {
    let (w, h) = (gpu.width, gpu.height);
    gpu.renderer.reset_history();
    gpu.renderer.set_two_scales(v.two_scales);
    gpu.renderer.set_air(v.air);
    gpu.renderer.set_ship(v.ship);
    gpu.renderer.set_ring(true);
    let mut lumas = Vec::with_capacity(states.len());
    let mut dumped = None;
    for (i, base) in states.iter().enumerate() {
        let mut st = base.clone();
        st.hold = v.hold;
        st.moving = v.motion_scale < 0.999;
        st.motion_scale = v.motion_scale;
        st.sample_count = 1;
        st.history_weight = 0.0;
        st.jx = 0.0;
        st.jy = 0.0;
        gpu.renderer.render_to_view(&gpu.output_view, w, h, &st);
        let rgba = gpu.read_output()?;
        if dump_frame == Some(i) {
            dumped = Some(rgba.clone());
        }
        lumas.push(luma_u8(&rgba));
    }
    Ok((lumas, dumped))
}

fn project_dir(st: &RenderState, world_dir: [f64; 3], w: u32, h: u32) -> Option<(f32, f32)> {
    let r = st.cam_rot;
    let cx = r[0] as f64 * world_dir[0] + r[1] as f64 * world_dir[1] + r[2] as f64 * world_dir[2];
    let cy = r[3] as f64 * world_dir[0] + r[4] as f64 * world_dir[1] + r[5] as f64 * world_dir[2];
    let cz = r[6] as f64 * world_dir[0] + r[7] as f64 * world_dir[1] + r[8] as f64 * world_dir[2];
    if cz >= -1e-4 {
        return None;
    }
    let aspect = w as f64 / h as f64;
    let f = st.focal as f64;
    let u = 0.5 + 0.5 * (-cx * f / (cz * aspect));
    let v = 0.5 + 0.5 * (cy * f / cz);
    Some(((u * w as f64) as f32, (v * h as f64) as f32))
}

fn planet_circle(st: &RenderState, w: u32, h: u32) -> Option<(f32, f32, f32)> {
    let to_p = st.below;
    let d2 = to_p[0] * to_p[0] + to_p[1] * to_p[1] + to_p[2] * to_p[2];
    if d2 <= 1.01 {
        return None;
    }
    let (px, py) = project_dir(st, to_p, w, h)?;
    // Apparent angular radius tan(asin(1/d)) = 1 / sqrt(d^2 - 1), projected by focal * (h/2)
    let rad = (st.focal as f64 * (h as f64 * 0.5) / (d2 - 1.0).sqrt()) as f32;
    Some((px, py, rad))
}

fn evaluate(
    seq: &str,
    vname: &str,
    states: &[RenderState],
    test_lumas: &[Vec<f32>],
    ref_lumas: &[Vec<f32>],
    zones: &[Rect],
    w: u32,
    h: u32,
    skip_warmup: usize,
) -> Vec<u8> {
    let n = test_lumas.len();
    let start = skip_warmup.min(n.saturating_sub(2));
    let mut heatmap = vec![0u8; (w * h * 4) as usize];
    let mut peak_delta = vec![0.0f32; (w * h) as usize];
    let tracked_planet = seq == "ocean" || seq == "ice";

    for z in zones {
        let (x0, y0, x1, y1) = if tracked_planet && (z.name == "disk-arcs" || z.name == "planet") {
            (0, 0, w, h)
        } else {
            z.pixels(w, h)
        };
        let mut spatial_sum = 0.0f64;
        let mut spatial_cnt = 0u64;
        let mut deltas = Vec::with_capacity(((x1 - x0) * (y1 - y0)) as usize * (n - start - 1) / if tracked_planet && z.name != "full" { 3 } else { 1 });
        for f in start..n {
            let cur_t = &test_lumas[f];
            let cur_r = &ref_lumas[f];
            let bh = if tracked_planet && z.name == "disk-arcs" {
                let st = &states[f];
                project_dir(st, [-st.cam_pos[0] as f64, -st.cam_pos[1] as f64, -st.cam_pos[2] as f64], w, h)
            } else {
                None
            };
            let pl = if tracked_planet && (z.name == "disk-arcs" || z.name == "planet") {
                planet_circle(&states[f], w, h)
            } else {
                None
            };
            if tracked_planet && z.name == "disk-arcs" && bh.is_none() {
                continue;
            }
            let (rx0, ry0, rx1, ry1) = if let Some((bx, by)) = bh {
                let hw = 0.38 * h as f32;
                let hh = 0.30 * h as f32;
                let lx0 = (bx - hw).max(0.0).min(w as f32) as u32;
                let ly0 = (by - hh).max(0.0).min(h as f32) as u32;
                let lx1 = (bx + hw).max(0.0).min(w as f32) as u32;
                let ly1 = (by + hh).max(0.0).min(h as f32) as u32;
                if lx1 <= lx0 || ly1 <= ly0 {
                    continue;
                }
                (lx0, ly0, lx1, ly1)
            } else {
                (x0, y0, x1, y1)
            };
            for y in ry0..ry1 {
                let row = (y * w) as usize;
                for x in rx0..rx1 {
                    if tracked_planet && z.name == "disk-arcs" {
                        if let Some((px, py, pr)) = pl {
                            let dx = x as f32 - px;
                            let dy = y as f32 - py;
                            if dx * dx + dy * dy <= (pr * 1.04) * (pr * 1.04) {
                                continue;
                            }
                        }
                    } else if tracked_planet && z.name == "planet" {
                        if let Some((px, py, pr)) = pl {
                            let dx = x as f32 - px;
                            let dy = y as f32 - py;
                            if dx * dx + dy * dy > (pr * 0.98) * (pr * 0.98) {
                                continue;
                            }
                        } else {
                            continue;
                        }
                    }
                    let p = row + x as usize;
                    let e = cur_t[p] - cur_r[p];
                    spatial_sum += e.abs() as f64;
                    spatial_cnt += 1;
                    if f > start {
                        let e_prev = test_lumas[f - 1][p] - ref_lumas[f - 1][p];
                        let d = (e - e_prev).abs();
                        deltas.push(d);
                        if z.name == "full" && d > peak_delta[p] {
                            peak_delta[p] = d;
                        }
                    }
                }
            }
        }
        deltas.sort_by(f32::total_cmp);
        let mean_err = spatial_sum / spatial_cnt.max(1) as f64;
        let p95 = percentile(&deltas, 0.95);
        let p99 = percentile(&deltas, 0.99);
        let mean_d = deltas.iter().map(|&x| x as f64).sum::<f64>() / deltas.len().max(1) as f64;
        println!(
            "  {seq:<11} | {vname:<18} | {zname:<11} | mean_err={mean_err:6.3} | d_mean={mean_d:6.3} | d_p95={p95:6.3} | d_p99={p99:6.3}",
            zname = z.name
        );
    }

    // Build amplified flicker heatmap (x8)
    for (p, &d) in peak_delta.iter().enumerate() {
        let v = (d * 8.0).clamp(0.0, 255.0) as u8;
        heatmap[p * 4] = v;
        heatmap[p * 4 + 1] = (v / 2).min(255);
        heatmap[p * 4 + 2] = 0;
        heatmap[p * 4 + 3] = 255;
    }
    heatmap
}

fn next_gpu_times(gpu: &mut HeadlessGpu) -> Vec<(f32, u64)> {
    gpu.poll_wait();
    for _ in 0..1000 {
        let got = gpu.renderer.take_gpu_times();
        if !got.is_empty() {
            return got;
        }
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    Vec::new()
}

fn run_pl15_bench(gpu: &mut HeadlessGpu) -> Result<()> {
    let (w, h) = (gpu.width, gpu.height);
    let planet = DESTINATIONS.iter().find(|d| d.cam == CameraMode::Planet).unwrap();
    let dt_ms = 1000.0 / 60.0;
    let total_frames = std::env::var("PL15_FRAMES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1800usize);
    println!("\n=== PL15 GPU timing ({total_frames} frames @ 0.3 rad/s, {w}x{h}) ===");
    gpu.renderer.set_two_scales(true);
    gpu.renderer.set_ring(true);
    gpu.renderer.set_ship(true);
    gpu.renderer.set_air(true);
    for (name, ice) in [("ocean", false), ("ice", true)] {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.disk_time = 54.0;
        cam.travel(&mut settings, planet, 0.0, false);
        settings.world = if ice { World::Ice } else { World::Ocean };
        (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (-1.0, 0.35, 1.9);
        gpu.renderer.reset_history();
        // Warmup 30 frames
        for i in 0..30 {
            cam.planet_yaw += 0.3 / 60.0;
            let mut st = cam.step(&settings, i as f64 * dt_ms, dt_ms, w, h, 120.0, 0.6);
            (st.moving, st.use_cache, st.hold, st.sample_count, st.history_weight, st.jx, st.jy) =
                (false, false, true, 1, 0.0, 0.0, 0.0);
            gpu.renderer.render_to_view(&gpu.output_view, w, h, &st);
        }
        gpu.poll_wait();
        let _ = gpu.renderer.take_gpu_times();
        let mut times = Vec::with_capacity(total_frames);
        for i in 0..total_frames {
            cam.planet_yaw += 0.3 / 60.0;
            let mut st = cam.step(&settings, (30 + i) as f64 * dt_ms, dt_ms, w, h, 120.0, 0.6);
            (st.moving, st.use_cache, st.hold, st.sample_count, st.history_weight, st.jx, st.jy) =
                (false, false, true, 1, 0.0, 0.0, 0.0);
            gpu.renderer.time_next_frame(i as u64);
            gpu.renderer.render_to_view(&gpu.output_view, w, h, &st);
            if i % 8 == 7 || i + 1 == total_frames {
                for (ms, _) in next_gpu_times(gpu) {
                    times.push(ms);
                }
            }
        }
        times.sort_by(f32::total_cmp);
        let med = percentile(&times, 0.50);
        let p95 = percentile(&times, 0.95);
        println!("  PL15 {name:<6}: median={med:.2} ms, p95={p95:.2} ms (n={})", times.len());
    }
    Ok(())
}

fn check_stars(gpu: &mut HeadlessGpu) -> Result<()> {
    let (w, h) = (gpu.width, gpu.height);
    let mut settings = Settings::interstellar();
    settings.style = ImageStyle::Cinema;
    let mut cam = CameraController::default();
    cam.reset_interstellar();
    cam.disk_time = 54.0;
    let mut st = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
    st.use_cache = false;
    st.hold = false;
    st.moving = false;
    st.sample_count = 1;
    st.history_weight = 0.0;
    st.jx = 0.0;
    st.jy = 0.0;
    gpu.renderer.reset_history();
    gpu.renderer.set_two_scales(true);
    gpu.renderer.set_ring(true);
    let rgba = gpu.render_and_read_rgba(&st)?;
    let luma = luma_u8(&rgba);
    // Count star pixels above threshold in upper-left dark sky corner (0..30%, 0..30%)
    let (x1, y1) = ((w * 3) / 10, (h * 3) / 10);
    let mut peaks = 0u32;
    let mut lit_neighbors = 0u64;
    for y in 2..y1.saturating_sub(2) {
        for x in 2..x1.saturating_sub(2) {
            let p = (y * w + x) as usize;
            let c = luma[p];
            if c > 60.0
                && c >= luma[p - 1]
                && c >= luma[p + 1]
                && c >= luma[p - w as usize]
                && c >= luma[p + w as usize]
            {
                peaks += 1;
                for dy in -2i32..=2 {
                    for dx in -2i32..=2 {
                        let q = ((y as i32 + dy) as u32 * w + (x as i32 + dx) as u32) as usize;
                        if luma[q] > 0.25 * c {
                            lit_neighbors += 1;
                        }
                    }
                }
            }
        }
    }
    let avg_area = if peaks > 0 { lit_neighbors as f64 / peaks as f64 } else { 0.0 };
    println!("\n=== Star compactness check (upper-left sky) ===");
    println!("  peaks={peaks}, avg_area(>25% peak)={avg_area:.2} px^2");
    Ok(())
}

fn main() -> Result<()> {
    let (w, h) = std::env::var("SIZE")
        .ok()
        .and_then(|s| s.split_once('x').map(|(a, b)| (a.parse().unwrap(), b.parse().unwrap())))
        .unwrap_or((1280u32, 720u32));
    let frames: usize = std::env::var("FRAMES").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
    let ssaa: u32 = std::env::var("SSAA").ok().and_then(|v| v.parse().ok()).unwrap_or(4);
    let dump_dir = std::env::var("DUMP").ok();
    let seqs: Vec<String> = std::env::var("SEQ")
        .unwrap_or_else(|_| "ocean,ice,graze,edge,ship-idle,ship-thrust".into())
        .split(',')
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect();

    let tables = build_schwarzschild_tables();
    let catalog = StarCatalog::embedded_hyg();
    let sky = bake_all_sky_assets(2048, &catalog);

    let mut gpu = HeadlessGpu::new(w, h)?;
    println!(
        "MA22 harness | {} ({:?}) | {w}x{h} | frames={frames} | ssaa={ssaa}",
        gpu.adapter_info.name, gpu.adapter_info.backend
    );
    gpu.renderer.upload_tables(&tables);
    gpu.renderer.upload_sky_assets(&sky);

    if std::env::var("PL15").is_ok_and(|v| v == "1") {
        run_pl15_bench(&mut gpu)?;
        if std::env::var("SEQ").is_err() {
            return Ok(());
        }
    }

    if let Some(ref dir) = dump_dir {
        fs::create_dir_all(dir)?;
    }

    for seq in &seqs {
        println!("\n--- Sequence: {seq} ---");
        let (states, zones, variants) = build_states(seq, frames, w, h);
        let dump_idx = dump_dir.as_ref().map(|_| frames / 2);

        // Group variants by (air, ship) so each unique reference is rendered once.
        let mut ref_cache: Vec<((bool, bool), Vec<Vec<f32>>, Option<Vec<u8>>)> = Vec::new();
        for v in &variants {
            let key = (v.air, v.ship);
            if !ref_cache.iter().any(|(k, _, _)| *k == key) {
                let mut ref_lumas = Vec::with_capacity(frames);
                let mut dumped_ref = None;
                for (i, st) in states.iter().enumerate() {
                    let rgba = render_reference(&mut gpu, st, ssaa, v.air, v.ship)?;
                    if dump_idx == Some(i) {
                        dumped_ref = Some(rgba.clone());
                    }
                    ref_lumas.push(luma_u8(&rgba));
                }
                ref_cache.push((key, ref_lumas, dumped_ref));
            }
        }

        // Skip first 4 warmup frames for hold cache stabilization (consistent across all variants).
        let skip = if seq == "ocean" || seq == "ice" { 5 } else { 1 };

        for v in &variants {
            let (test_lumas, dumped_test) = run_variant(&mut gpu, &states, *v, dump_idx)?;
            let (_, ref_lumas, dumped_ref) = ref_cache
                .iter()
                .find(|(k, _, _)| *k == (v.air, v.ship))
                .unwrap();
            let mut heat = evaluate(seq, v.name, &states, &test_lumas, ref_lumas, &zones, w, h, skip);
            if let (Some(dir), Some(mut test_rgba), Some(ref_rgba)) = (&dump_dir, dumped_test, dumped_ref) {
                let slug = v.name.replace([' ', '=', '(', ')'], "_");
                let no_boxes = std::env::var("NO_BOXES").is_ok_and(|x| x == "1");
                if !no_boxes {
                    let colors = [[0, 255, 0], [0, 220, 255], [255, 180, 0]];
                    for (zi, z) in zones.iter().skip(1).enumerate() {
                        let col = colors[zi % colors.len()];
                        draw_box(&mut test_rgba, w, h, *z, col);
                        draw_box(&mut heat, w, h, *z, col);
                    }
                }
                write_ppm(&Path::new(dir).join(format!("{seq}_{slug}_test.ppm")), w, h, &test_rgba)?;
                write_ppm(&Path::new(dir).join(format!("{seq}_{slug}_ref.ppm")), w, h, ref_rgba)?;
                write_ppm(&Path::new(dir).join(format!("{seq}_{slug}_heat.ppm")), w, h, &heat)?;
            }
        }
    }

    if std::env::var("STARS").is_ok_and(|v| v == "1") {
        check_stars(&mut gpu)?;
    }

    Ok(())
}
