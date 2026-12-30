use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicBool, Ordering},
};

use anyhow::Result;
use gargantua_core::{
    BLOOM_RADII, VEIL_RADII, BakedAssets, CubeMipLevel, ImageStyle, PLUNGE_RACE_SPIN, PointSky, QualityPreset,
    RenderState, SchwarzschildTables, Table2D, World, bloom_filter_mix,
};

#[cfg(not(target_family = "wasm"))]
use crate::timer::CompletionTimer;
use crate::hold;
use crate::lazy::{LazyPipeline, Pipeline, Warm};
use crate::nebula::{Nebula, PillarCopy, PillarSky};
use crate::timer::{GpuTimingSource, TimestampTimer};
use crate::uniforms::{SceneUniform, ShipUniform, Vec4Uniform};

const WGSL_VS: &str = include_str!("../../../shaders/wgsl/vs.wgsl");
const WGSL_SCENE: &str = include_str!("../../../shaders/wgsl/scene.wgsl");
const WGSL_ACCUM: &str = include_str!("../../../shaders/wgsl/accum.wgsl");
const WGSL_UPSCALE: &str = include_str!("../../../shaders/wgsl/upscale.wgsl");
const WGSL_BRIGHT: &str = include_str!("../../../shaders/wgsl/bright.wgsl");
const WGSL_STREAK: &str = include_str!("../../../shaders/wgsl/streak.wgsl");
const WGSL_BLOOM_DOWN: &str = include_str!("../../../shaders/wgsl/bloom-down.wgsl");
const WGSL_BLOOM_UP: &str = include_str!("../../../shaders/wgsl/bloom-up.wgsl");
const WGSL_FINAL: &str = include_str!("../../../shaders/wgsl/final.wgsl");
const WGSL_NOISE: &str = include_str!("../../../shaders/wgsl/noise.wgsl");
/// The ship, appended to WGSL_SCENE in a module of its own.
const WGSL_SHIP: &str = include_str!("../../../shaders/wgsl/ship.wgsl");
/// Its cockpit, appended to both in a module of its own.
const WGSL_CABIN: &str = include_str!("../../../shaders/wgsl/cabin.wgsl");
/// What it hides of the scene.
const WGSL_BLIND: &str = include_str!("../../../shaders/wgsl/blind.wgsl");
const WGSL_SNOW: &str = include_str!("../../../shaders/wgsl/snow.wgsl");
/// The Sun's scene, appended to WGSL_SCENE (docs/roadmap/SOLEIL.md).
pub(crate) const WGSL_SUN: &str = include_str!("../../../shaders/wgsl/sun.wgsl");

/// WGSL_SCENE with a constant naga would not fold without suffixes.
pub(crate) fn scene_source() -> String {
    WGSL_SCENE.replace(
        "let restScale = mix(0.82, 1.18, (1.0-0.7)/1.3);",
        "let restScale = mix(0.82f, 1.18f, (1.0f-0.7f)/1.3f);",
    )
}

pub(crate) const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const RAY_CACHE_BUDGET_BYTES: usize = 48 * 1024 * 1024;

/// Which ray-cache layout the renderer may use.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum CachePreference {
    /// Color attachments when the device allows 48/64 bytes per sample,
    /// otherwise the storage-buffer layout.
    #[default]
    Auto,
    /// Always the storage-buffer layout (one 16-byte target plus three buffers).
    Storage,
}

/// Physical layout of the geodesic ray cache.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CacheLayout {
    /// Four `rgba32uint` color targets (64 bytes per sample).
    Full,
    /// Three `rgba32uint` color targets for Schwarzschild in Physique (48 bytes per sample).
    Compact,
    /// One `rgba32uint` target plus three storage buffers, for devices
    /// limited to 32 color bytes per sample such as GPUI Fast's.
    Storage,
}

#[derive(Debug, Default, Clone, Copy)]
pub struct CacheStats {
    pub supported: bool,
    pub layout: Option<CacheLayout>,
    pub valid: bool,
    pub builds: u64,
    pub shades: u64,
    pub bytes: usize,
}

struct Tex2D {
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
}

impl Tex2D {
    fn new(
        device: &wgpu::Device,
        label: &str,
        width: u32,
        height: u32,
        format: wgpu::TextureFormat,
    ) -> Self {
        Self::with(device, label, [width, height], format, wgpu::TextureUsages::empty())
    }

    /// One that compute shaders write too.
    fn stored(device: &wgpu::Device, label: &str, size: [u32; 2], format: wgpu::TextureFormat) -> Self {
        Self::with(device, label, size, format, wgpu::TextureUsages::STORAGE_BINDING)
    }

    fn with(device: &wgpu::Device, label: &str, [width, height]: [u32; 2], format: wgpu::TextureFormat, more: wgpu::TextureUsages) -> Self {
        let width = width.max(1);
        let height = height.max(1);
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: if format == DEPTH_FORMAT {
                wgpu::TextureUsages::RENDER_ATTACHMENT
            } else {
                more | wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST
            },
            view_formats: &[],
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        Self {
            _tex: tex,
            view,
            width,
            height,
        }
    }
}

/// The hole behind a planet at half the traced size (`hold`).
struct HeldTargets {
    /// Light then sky of the rays traced in this picture, a quarter of them.
    fresh: [Tex2D; 2],
    /// The same for all of them, in this picture and in the last one.
    all: [[Tex2D; 2]; 2],
    /// Its light at the whole traced size, likewise.
    whole: [Tex2D; 2],
    /// How far its rays have nothing to meet, for squares of `AHEAD_BLOCK` pixels.
    ahead: Tex2D,
}

struct RenderTargets {
    scene: Tex2D,
    accum: [Tex2D; 2],
    motion: Option<Tex2D>,
    /// Half of the traced size, for the first of two scales: light and sky.
    half: Option<[Tex2D; 2]>,
    held: Option<HeldTargets>,
    /// Depth of the ship's hull, and the picture under the air around it.
    air: Option<[Tex2D; 2]>,
    /// How far its rays have nothing to meet, for squares of `SHIP_BLOCK` pixels.
    cleared: Option<Tex2D>,
    /// The pixels at its edges, and how many groups compute them.
    edges: Option<[wgpu::Buffer; 3]>,
    /// The ship or its cockpit, before it is laid over the picture.
    front: Option<Tex2D>,
    /// Depth buffers of the scene pass, by size: fsFill closes in them the
    /// pixels that need no ray.
    depth: Vec<Tex2D>,
    bloom_a: Tex2D,
    bloom_b: Tex2D,
    down_q: Tex2D,
    wide_b: Tex2D,
    /// The streak of an anamorphic lens (streak.wgsl): its source, then its light.
    streak: [Tex2D; 2],
    down_e: Tex2D,
    up_e: Tex2D,
    down_s: Tex2D,
    /// Glare of the whole field, for the views among the gas.
    veil: [Tex2D; 2],
}

/// Whatever the size of the picture, for the same streak in all.
const STREAK_SIZE: (u32, u32) = (96, 360);

impl RenderTargets {
    fn new(device: &wgpu::Device, sw: u32, sh: u32) -> Self {
        let sw = sw.max(2);
        let sh = sh.max(2);
        Self {
            scene: Tex2D::new(device, "scene", sw, sh, HDR_FORMAT),
            accum: [
                Tex2D::new(device, "accumA", sw, sh, HDR_FORMAT),
                Tex2D::new(device, "accumB", sw, sh, HDR_FORMAT),
            ],
            motion: None,
            half: None,
            held: None,
            air: None,
            cleared: None,
            edges: None,
            front: None,
            depth: Vec::new(),
            bloom_a: Tex2D::new(device, "bloomA", (sw >> 1).max(1), (sh >> 1).max(1), HDR_FORMAT),
            bloom_b: Tex2D::new(device, "bloomB", (sw >> 1).max(1), (sh >> 1).max(1), HDR_FORMAT),
            down_q: Tex2D::new(device, "downQ", (sw >> 2).max(1), (sh >> 2).max(1), HDR_FORMAT),
            wide_b: Tex2D::new(device, "wideB", (sw >> 2).max(1), (sh >> 2).max(1), HDR_FORMAT),
            streak: ["streakA", "streakB"].map(|name| Tex2D::new(device, name, STREAK_SIZE.0, STREAK_SIZE.1, HDR_FORMAT)),
            down_e: Tex2D::new(device, "downE", (sw >> 3).max(1), (sh >> 3).max(1), HDR_FORMAT),
            up_e: Tex2D::new(device, "upE", (sw >> 3).max(1), (sh >> 3).max(1), HDR_FORMAT),
            down_s: Tex2D::new(device, "downS", (sw >> 4).max(1), (sh >> 4).max(1), HDR_FORMAT),
            veil: ["veilA", "veilB"]
                .map(|name| Tex2D::new(device, name, (sw >> 5).max(1), (sh >> 5).max(1), HDR_FORMAT)),
        }
    }

    fn ensure_motion(&mut self, device: &wgpu::Device, scale: f32) -> Option<(u32, u32)> {
        let w = ((self.scene.width as f32 * scale).round() as u32).max(1);
        let h = ((self.scene.height as f32 * scale).round() as u32).max(1);
        if w == self.scene.width && h == self.scene.height {
            return None;
        }
        let need_new = self
            .motion
            .as_ref()
            .is_none_or(|m| m.width != w || m.height != h);
        if need_new {
            self.motion = Some(Tex2D::new(device, "motion", w, h, HDR_FORMAT));
        }
        Some((w, h))
    }
}

impl RenderTargets {
    fn ensure_half(&mut self, device: &wgpu::Device, w: u32, h: u32) -> (u32, u32) {
        let (w, h) = (w.div_ceil(2), h.div_ceil(2));
        if self.half.as_ref().is_none_or(|t| t[0].width != w || t[0].height != h) {
            self.half = Some([
                Tex2D::new(device, "half", w, h, HDR_FORMAT),
                Tex2D::new(device, "half_sky", w, h, wgpu::TextureFormat::Rgba32Uint),
            ]);
        }
        (w, h)
    }

    /// For a view traced at this size. New ones hold nothing yet.
    fn ensure_held(&mut self, device: &wgpu::Device, w: u32, h: u32) -> bool {
        if self.held.as_ref().is_some_and(|t| t.whole[0].width == w && t.whole[0].height == h) {
            return false;
        }
        let whole = [0, 1].map(|_| Tex2D::new(device, "held_whole", w, h, HDR_FORMAT));
        let ahead = Tex2D::new(device, "held_ahead", w.div_ceil(AHEAD_BLOCK), h.div_ceil(AHEAD_BLOCK), CLEARED_FORMAT);
        let (w, h) = (w.div_ceil(2), h.div_ceil(2));
        let pair = |w, h| {
            [HDR_FORMAT, wgpu::TextureFormat::Rgba32Uint].map(|format| Tex2D::new(device, "held", w, h, format))
        };
        self.held = Some(HeldTargets { fresh: pair(w.div_ceil(2), h.div_ceil(2)), all: [pair(w, h), pair(w, h)], whole, ahead });
        true
    }

    fn ensure_air(&mut self, device: &wgpu::Device, w: u32, h: u32) {
        if self.air.as_ref().is_none_or(|t| t[0].width != w || t[0].height != h) {
            self.air = Some([Tex2D::stored(device, "hull", [w, h], HULL_FORMAT), Tex2D::stored(device, "behind", [w, h], HDR_FORMAT)]);
            self.cleared = Some(Tex2D::new(device, "ship_cleared", w.div_ceil(SHIP_BLOCK), h.div_ceil(SHIP_BLOCK), CLEARED_FORMAT));
            let buffer = |label, size, usage| {
                device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size, usage: wgpu::BufferUsages::STORAGE | usage, mapped_at_creation: false })
            };
            self.edges = Some([
                buffer("ship_edges", 1024 + 4 * u64::from(w) * u64::from(h), wgpu::BufferUsages::empty()),
                buffer("ship_edge_groups", 12, wgpu::BufferUsages::INDIRECT),
                buffer("ship_corners", 960, wgpu::BufferUsages::UNIFORM),
            ]);
        }
    }

    fn ensure_front(&mut self, device: &wgpu::Device, w: u32, h: u32) {
        if self.front.as_ref().is_none_or(|t| t.width != w || t.height != h) {
            self.front = Some(Tex2D::stored(device, "front", [w, h], HDR_FORMAT));
        }
    }

    fn ensure_depth(&mut self, device: &wgpu::Device, w: u32, h: u32) {
        if self.depth_of(w, h).is_none() {
            // The full size, the reduced one and the half of each.
            if self.depth.len() >= 4 {
                self.depth.remove(0);
            }
            self.depth.push(Tex2D::new(device, "scene_depth", w, h, DEPTH_FORMAT));
        }
    }

    fn depth_of(&self, w: u32, h: u32) -> Option<&wgpu::TextureView> {
        self.depth.iter().find(|t| t.width == w && t.height == h).map(|t| &t.view)
    }
}

struct RayCachePipelines {
    full: Option<RayCacheVariant>,
    compact: Option<RayCacheVariant>,
    storage: Option<RayCacheVariant>,
}

impl RayCachePipelines {
    fn get(&self, layout: CacheLayout) -> Option<&RayCacheVariant> {
        match layout {
            CacheLayout::Full => self.full.as_ref(),
            CacheLayout::Compact => self.compact.as_ref(),
            CacheLayout::Storage => self.storage.as_ref(),
        }
    }
}

struct RayCacheVariant {
    /// Number of `rgba32uint` color targets.
    count: usize,
    trace: LazyPipeline,
    shade: LazyPipeline,
    shade_tex_bgl: wgpu::BindGroupLayout,
    /// Group 2 of the trace pass (`read_write`) for the storage layout.
    store_write_bgl: Option<wgpu::BindGroupLayout>,
    /// Group 2 of the shade pass (`read`) for the storage layout.
    store_read_bgl: Option<wgpu::BindGroupLayout>,
}

#[derive(PartialEq)]
struct RayCacheKey {
    table_ready: bool,
    steps: u32,
    focal: u32,
    sky_gain: u32,
    cam_pos: [u32; 3],
    cam_rot: [u32; 9],
    lensing: bool,
    doppler: bool,
    kerr: bool,
    spin: u32,
    beta: [u32; 3],
    compare: bool,
    cinema: bool,
    stars: bool,
    pillars: bool,
    point_stars: u8,
}

impl RayCacheKey {
    fn from_state(state: &RenderState, table_ready: bool) -> Self {
        Self {
            table_ready,
            steps: state.steps.to_bits(),
            focal: state.focal.to_bits(),
            sky_gain: state.sky_gain.to_bits(),
            cam_pos: state.cam_pos.map(f32::to_bits),
            cam_rot: state.cam_rot.map(f32::to_bits),
            lensing: state.lensing,
            doppler: state.doppler,
            kerr: state.kerr,
            spin: state.spin.to_bits(),
            beta: state.beta.map(f32::to_bits),
            compare: state.compare,
            cinema: state.style != ImageStyle::Physics,
            stars: state.stars,
            pillars: state.pillars,
            point_stars: state.point_stars,
        }
    }
}

struct RayCacheState {
    pipelines: RayCachePipelines,
    preference: CachePreference,
    shade_ub_bg: wgpu::BindGroup,
    empty_bg: wgpu::BindGroup,
    texs: Vec<Tex2D>,
    bufs: Vec<wgpu::Buffer>,
    shade_tex_bg: Option<wgpu::BindGroup>,
    store_write_bg: Option<wgpu::BindGroup>,
    store_read_bg: Option<wgpu::BindGroup>,
    active: Option<CacheLayout>,
    key: Option<RayCacheKey>,
    moving_since_ms: Option<f64>,
    builds: u64,
    shades: u64,
    /// Non-blocking one-row health probe per layout to detect silent black-frame
    /// failures (e.g. on Metal / Apple Silicon) and trigger automatic fallback.
    probe_verified: bool,
    probe_buf: Option<wgpu::Buffer>,
    probe_width: u32,
    probe_needs_map: bool,
    probe_ready: Arc<AtomicBool>,
    probe_ok: Arc<AtomicBool>,
}

impl RayCacheState {
    fn supported(&self) -> bool {
        self.pipelines.full.is_some()
            || self.pipelines.compact.is_some()
            || self.pipelines.storage.is_some()
    }

    fn release(&mut self) {
        self.texs.clear();
        for b in self.bufs.drain(..) {
            b.destroy();
        }
        self.shade_tex_bg = None;
        self.store_write_bg = None;
        self.store_read_bg = None;
        self.active = None;
        self.key = None;
        self.probe_verified = false;
        self.probe_buf = None;
        self.probe_width = 0;
        self.probe_needs_map = false;
        self.probe_ready = Arc::new(AtomicBool::new(false));
        self.probe_ok = Arc::new(AtomicBool::new(false));
    }

    fn invalidate(&mut self) {
        self.key = None;
    }

    fn update_motion(&mut self, moving: bool, now_ms: f64) {
        if !moving {
            self.moving_since_ms = None;
            return;
        }
        let since = *self.moving_since_ms.get_or_insert(now_ms);
        if !self.texs.is_empty() && (now_ms - since) >= 10_000.0 {
            self.release();
        }
    }

    fn stats(&self) -> CacheStats {
        let bytes = self
            .texs
            .first()
            .map(|t| t.width as usize * t.height as usize * 16 * self.texs.len())
            .unwrap_or(0)
            + self.bufs.iter().map(|b| b.size() as usize).sum::<usize>();
        CacheStats {
            supported: self.supported(),
            layout: self.active,
            valid: self.key.is_some(),
            builds: self.builds,
            shades: self.shades,
            bytes,
        }
    }
}

pub struct GargantuaRenderer {
    device: Arc<wgpu::Device>,
    queue: Arc<wgpu::Queue>,
    output_format: wgpu::TextureFormat,

    // Pipelines
    /// Indexed by `Scene`.
    p_scenes: [LazyPipeline; Scene::COUNT],
    /// Missing pipelines compile in the background (`scene_ready`).
    background: bool,
    scene_vs: wgpu::ShaderModule,
    p_accum: wgpu::RenderPipeline,
    p_upscale: wgpu::RenderPipeline,
    /// The first of two scales, in the order of `HALF_SCENES`.
    p_halves: [LazyPipeline; HALF_SCENES.len()],
    p_fill: LazyPipeline,
    p_hold_fill: LazyPipeline,
    p_hold_sort: LazyPipeline,
    fill_bgl: wgpu::BindGroupLayout,
    /// The hole kept behind a planet: its rays, then the two scales by `HELD_SCENES`.
    p_hole: LazyPipeline,
    p_held: [[LazyPipeline; 3]; HELD_SCENES.len()],
    /// One wide ray for each square of pixels, by `AHEAD_SCENES`.
    p_ahead: [LazyPipeline; AHEAD_SCENES.len()],
    /// For `p_hole` and the whole size, then for the half size.
    held_bgls: [wgpu::BindGroupLayout; 3],
    held_ub: wgpu::Buffer,
    held_eye: Option<hold::Eye>,
    /// Which of `HeldTargets::all` is the last one, and how many there were.
    held_i: usize,
    held_turn: u32,
    /// Pictures in a row drawn from the hole of the one before.
    held_run: u32,
    /// Trace the smooth parts of near views at half the size.
    two_scales: bool,
    /// The images piled up along the edge of the shadow, by `RING_SCENES`.
    p_rings: [LazyPipeline; RING_SCENES.len()],
    p_ring_over: LazyPipeline,
    ring_tex: Tex2D,
    ring_bg: wgpu::BindGroup,
    ring: bool,
    /// Whether the last view had its ring, and whether it missed its ship, for
    /// `late_arrived`.
    ring_drawn: bool,
    ship_missed: bool,
    /// Ship, air, dust.
    p_ship: [LazyPipeline; 4],
    ship_bgl: wgpu::BindGroupLayout,
    ship_edges: ShipEdges,
    p_cabin: LazyPipeline,
    /// What lays it over the picture, then what closes the scene behind it, at
    /// the whole size and at half of it.
    p_blind: [LazyPipeline; 3],
    blind_bgl: wgpu::BindGroupLayout,
    blind: bool,
    p_snow: LazyPipeline,
    ship_ub: wgpu::Buffer,
    ship_bg: wgpu::BindGroup,
    /// The ring ship seen from its shuttle, whose own `ship_ub` holds then.
    ring_ship_ub: wgpu::Buffer,
    hull_bgl: wgpu::BindGroupLayout,
    no_walls: Tex2D,
    air_bgl: wgpu::BindGroupLayout,
    ship: bool,
    air: bool,
    film_look: bool,
    p_bright: wgpu::RenderPipeline,
    p_streak: wgpu::RenderPipeline,
    p_down: wgpu::RenderPipeline,
    p_up: wgpu::RenderPipeline,
    p_final: wgpu::RenderPipeline,

    // Bind group layouts
    scene_bgl: wgpu::BindGroupLayout,

    // Samplers & uniform buffers
    /// The Pillars of Creation, a scene of their own.
    nebula: Nebula,
    pillar_sky: PillarSky,
    samp_sky: wgpu::Sampler,
    samp_clamp: wgpu::Sampler,
    scene_ub: wgpu::Buffer,
    w_ub: wgpu::Buffer,
    final_ub: wgpu::Buffer,
    fx_ub: wgpu::Buffer,
    bright_ub: wgpu::Buffer,
    streak_ubs: [wgpu::Buffer; 3],
    bloom_ubs: [wgpu::Buffer; 8],

    // Static / uploaded assets
    black_tex: Tex2D,
    black_cube_view: wgpu::TextureView,
    _black_cube: wgpu::Texture,
    empty_grid_view: wgpu::TextureView,
    _empty_grid: wgpu::Texture,

    sky_tex: Option<(wgpu::Texture, wgpu::TextureView)>,
    diff_tex: Option<(wgpu::Texture, wgpu::TextureView, u32)>,
    grid_tex: Option<(wgpu::Texture, wgpu::TextureView)>,
    defl_tex: (wgpu::Texture, wgpu::TextureView),
    apsis_tex: (wgpu::Texture, wgpu::TextureView),
    inv_tex: (wgpu::Texture, wgpu::TextureView),
    noise_view: wgpu::TextureView,
    cell_view: wgpu::TextureView,
    gas_light_view: wgpu::TextureView,
    /// The light clouds send to each other: empty until `glow_for` asks for it.
    gas_glow: wgpu::Texture,
    gas_glow_view: wgpu::TextureView,
    glow_baked: std::cell::Cell<bool>,
    /// Whole and half size, by `GLOW_SCENES`.
    p_glow: [[LazyPipeline; 2]; GLOW_SCENES.len()],
    glow_drawn: bool,
    pillars_drawn: bool,
    glow_module: wgpu::ShaderModule,
    table_ready: bool,

    // Cached scene bind groups for stars_on = [false, true]
    /// Without the sky, with it, and with the pillars in it.
    scene_bgs: [Option<wgpu::BindGroup>; 3],

    // Targets & frame state
    targets: RenderTargets,
    ray_cache: RayCacheState,
    accum_i: usize,
    scene_held: bool,
    held_bloom: bool,
    held_veil: bool,
    held_ana: bool,
    motion_pose: Option<[f32; 13]>,
    transition_ms: f32,

    // GPU frame timing for the quality pilot.
    ts_timer: Option<TimestampTimer>,
    #[cfg(not(target_family = "wasm"))]
    done_timer: Option<CompletionTimer>,
    /// Tag of the next frame to time, from `time_next_frame`.
    timed_frame: Option<u64>,
    /// Whether the frame being encoded only re-presented the converged image.
    pub(crate) frame_reused: bool,
    gpu_samples: Vec<(f32, u64)>,
}

/// A scene pipeline whose output is blended with `blend` into the target.
#[allow(clippy::too_many_arguments)]
fn make_scene_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
    label: &str,
    entry: &str,
    constants: &[(&str, f64)],
    blend: Option<wgpu::BlendState>,
    depth: Option<wgpu::DepthStencilState>,
) -> wgpu::RenderPipeline {
    let mut targets = vec![Some(wgpu::ColorTargetState {
        format: if entry == "fsAhead" { CLEARED_FORMAT } else { HDR_FORMAT },
        blend,
        write_mask: if entry == "fsRing" { wgpu::ColorWrites::COLOR } else { wgpu::ColorWrites::ALL },
    })];
    if matches!(entry, "fsHalf" | "fsHole" | "fsHoldHalf") {
        targets.push(Some(wgpu::TextureFormat::Rgba32Uint.into()));
    }
    if matches!(entry, "fsHoldHalf" | "fsHoldFill" | "fsHoldSort" | "fsHoldKnown" | "fsHold") {
        targets.push(Some(HDR_FORMAT.into()));
    }
    if entry == "fsHoldSort" {
        targets.iter_mut().flatten().for_each(|t| t.write_mask = wgpu::ColorWrites::empty());
    }
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: vs_mod,
            entry_point: Some("vs"),
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: scene_mod,
            entry_point: Some(entry),
            targets: &targets,
            compilation_options: wgpu::PipelineCompilationOptions {
                constants,
                ..Default::default()
            },
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: depth,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth16Unorm;
/// How far the hull of the ship is, for the air around it.
const HULL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;
const CLEARED_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;
/// The same in ship.wgsl.
const SHIP_BLOCK: u32 = 8;
/// And of the rays over a planet (scene.wgsl).
const AHEAD_BLOCK: u32 = 8;
/// Vertices of `vsAir` (AIR_MESH squares a side) and instances of `vsDust`.
const AIR_VERTICES: u32 = 6 * 8 * 8;
const DUST: u32 = 600;
/// Instances of `vsFlake`, and the altitude under which they fly (snow.wgsl).
const FLAKES: u32 = 2600;
const SNOW_HIGH: f64 = 0.0250;

/// Pipelines of the scene pass.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Scene {
    /// Draws every scene but the Sun; the others leave out what they never show.
    General,
    /// Physique only: Cinema is always traced as Kerr.
    Schwarzschild,
    KerrCinema,
    KerrPlunge,
    /// Kerr, while the disk erupts.
    KerrBurst,
    /// The comparison, in Cinema.
    Pair,
    Planet,
    Ice,
    Sand,
    /// The Sun's surface and sky.
    Sun,
    /// What only H-alpha shows above it in Cinema (loops, spicules,
    /// prominences), blended over: `src + dst (1 - src.a)`.
    SunAbove,
}

impl Scene {
    const COUNT: usize = 11;
}

/// The scene draws where the depth is still clear; `closes` marks a pixel done.
fn scene_depth(closes: bool) -> wgpu::DepthStencilState {
    wgpu::DepthStencilState {
        format: DEPTH_FORMAT,
        depth_write_enabled: Some(closes),
        depth_compare: Some(wgpu::CompareFunction::Less),
        stencil: wgpu::StencilState::default(),
        bias: wgpu::DepthBiasState::default(),
    }
}

/// Where fsHoldSort puts the pixels whose hole is known, and where the scene draws
/// what is left behind them.
const KNOWN: f32 = 0.5;
const LEFT: f32 = 0.75;
/// The alpha of a pixel that keeps nothing of the hole (HOLE_UNKNOWN in scene.wgsl).
const UNKNOWN: f64 = 8.0;
/// Draws the pixels it has marked, and no other.
fn known_depth() -> wgpu::DepthStencilState {
    wgpu::DepthStencilState { depth_compare: Some(wgpu::CompareFunction::Equal), ..scene_depth(false) }
}

/// Scenes with smooth near views, and what their half-size pipelines leave out.
const HALF_SCENES: [(Scene, &str, &[(&str, f64)]); 6] = [
    (
        Scene::KerrCinema,
        "half_kerr_cinema",
        &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("skyApart", 1.0)],
    ),
    (Scene::KerrPlunge, "half_kerr_plunge", &[("kerrCinemaSingle", 1.0), ("skyApart", 1.0)]),
    (
        Scene::KerrBurst,
        "half_kerr_burst",
        &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("burstScene", 1.0), ("skyApart", 1.0)],
    ),
    (
        Scene::Planet,
        "half_planet",
        &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("skyApart", 1.0)],
    ),
    (
        Scene::Ice,
        "half_ice",
        &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0), ("skyApart", 1.0)],
    ),
    (
        Scene::Sand,
        "half_sand",
        &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0), ("skyApart", 1.0)],
    ),
];

/// The two scales of near views: the halves, then the pass that fills from them.
fn half_pipelines(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    fill_layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> ([LazyPipeline; HALF_SCENES.len()], LazyPipeline) {
    let make = |layout: &wgpu::PipelineLayout, label, entry, constants, closes| {
        let (device, layout, vs, module) =
            (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
        LazyPipeline::new(move || {
            let depth = Some(scene_depth(closes));
            make_scene_pipeline(&device, &layout, &vs, &module, label, entry, constants, None, depth)
        })
    };
    (
        HALF_SCENES.map(|(_, label, constants)| make(layout, label, "fsHalf", constants, false)),
        make(fill_layout, "fill", "fsFill", &[], true),
    )
}

/// Scenes whose hole is kept from one picture to the next: half size, then at the
/// whole size the pixels whose hole is known, and the rest.
#[allow(clippy::type_complexity)]
const HELD_SCENES: [(Scene, [&str; 3], [&[(&str, f64)]; 3]); 3] = [
    (
        Scene::Planet,
        ["held_half_planet", "held_known_planet", "held_planet"],
        [
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("skyApart", 1.0), ("planetBefore", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("holeGiven", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0)],
        ],
    ),
    (
        Scene::Ice,
        ["held_half_ice", "held_known_ice", "held_ice"],
        [
            &[
                ("kerrCinemaSingle", 1.0),
                ("planetScene", 1.0),
                ("iceScene", 1.0),
                ("skyApart", 1.0),
                ("planetBefore", 1.0),
            ],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0), ("holeGiven", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0)],
        ],
    ),
    (
        Scene::Sand,
        ["held_half_sand", "held_known_sand", "held_sand"],
        [
            &[
                ("kerrCinemaSingle", 1.0),
                ("planetScene", 1.0),
                ("sandScene", 1.0),
                ("skyApart", 1.0),
                ("planetBefore", 1.0),
            ],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0), ("holeGiven", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0)],
        ],
    ),
];

/// The scenes among them whose land is marched, for `fsAhead`.
const AHEAD_SCENES: [(Scene, &str, &[(&str, f64)]); 2] = [
    (Scene::Ice, "ahead_ice", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0)]),
    (Scene::Sand, "ahead_sand", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0)]),
];

fn ahead_pipelines(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> [LazyPipeline; AHEAD_SCENES.len()] {
    AHEAD_SCENES.map(|(_, label, constants)| {
        let (device, layout, vs, module) = (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
        LazyPipeline::new(move || make_scene_pipeline(&device, &layout, &vs, &module, label, "fsAhead", constants, None, None))
    })
}

/// The hole alone, then the scenes drawn over it.
fn held_pipelines(
    device: &wgpu::Device,
    [layout, half_layout, whole_layout, fill_layout]: [&wgpu::PipelineLayout; 4],
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> ([LazyPipeline; 3], [[LazyPipeline; 3]; HELD_SCENES.len()]) {
    let make = |layout: &wgpu::PipelineLayout, label, entry, constants, depth: Option<wgpu::DepthStencilState>| {
        let (device, layout, vs, module) =
            (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
        LazyPipeline::new(move || {
            make_scene_pipeline(&device, &layout, &vs, &module, label, entry, constants, None, depth.clone())
        })
    };
    let alone: &[(&str, f64)] = &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("skyApart", 1.0)];
    (
        [
            make(layout, "hole", "fsHole", alone, None),
            make(fill_layout, "hold_fill", "fsHoldFill", &[], Some(scene_depth(true))),
            make(whole_layout, "hold_sort", "fsHoldSort", &[], Some(scene_depth(true))),
        ],
        HELD_SCENES.map(|(_, labels, constants)| {
            [
                make(half_layout, labels[0], "fsHoldHalf", constants[0], Some(scene_depth(false))),
                make(whole_layout, labels[1], "fsHoldKnown", constants[1], Some(known_depth())),
                make(whole_layout, labels[2], "fsHold", constants[2], Some(scene_depth(false))),
            ]
        }),
    )
}

/// Scenes among the gas that can take the volumetric light, whole then half size.
#[allow(clippy::type_complexity)]
const GLOW_SCENES: [(Scene, [&str; 2], [&[(&str, f64)]; 2]); 3] = [
    (
        Scene::KerrCinema,
        ["glow_kerr_cinema", "half_glow_kerr_cinema"],
        [
            &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("glowScene", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("glowScene", 1.0), ("skyApart", 1.0)],
        ],
    ),
    (
        Scene::KerrPlunge,
        ["glow_kerr_plunge", "half_glow_kerr_plunge"],
        [
            &[("kerrCinemaSingle", 1.0), ("glowScene", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("glowScene", 1.0), ("skyApart", 1.0)],
        ],
    ),
    (
        Scene::KerrBurst,
        ["glow_kerr_burst", "half_glow_kerr_burst"],
        [
            &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("burstScene", 1.0), ("glowScene", 1.0)],
            &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("burstScene", 1.0), ("glowScene", 1.0), ("skyApart", 1.0)],
        ],
    ),
];

fn glow_pipelines(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> [[LazyPipeline; 2]; GLOW_SCENES.len()] {
    GLOW_SCENES.map(|(_, labels, constants)| {
        [0, 1].map(|i| {
            let (device, layout, vs, module) =
                (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
            LazyPipeline::new(move || {
                let depth = Some(scene_depth(false));
                make_scene_pipeline(&device, &layout, &vs, &module, labels[i], ["fs", "fsHalf"][i], constants[i], None, depth)
            })
        })
    })
}

/// Scenes that show the edge of the shadow, for `fsRingTrace`.
const RING_SCENES: [(Scene, &str, &[(&str, f64)]); 8] = [
    (Scene::General, "ring_general", &[]),
    (Scene::Schwarzschild, "ring_schwarzschild", &[("schwarzschildOnly", 1.0)]),
    (Scene::KerrCinema, "ring_kerr_cinema", &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0)]),
    (Scene::KerrPlunge, "ring_kerr_plunge", &[("kerrCinemaSingle", 1.0)]),
    (
        Scene::KerrBurst,
        "ring_kerr_burst",
        &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("burstScene", 1.0)],
    ),
    (Scene::Planet, "ring_planet", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0)]),
    (Scene::Ice, "ring_ice", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0)]),
    (Scene::Sand, "ring_sand", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0)]),
];

/// The unrolled edge of the shadow: directions around the hole, then the rows of
/// `RING_ROWS` in scene.wgsl.
const RING_SIZE: [u32; 2] = [512, 21];

/// What unrolls the ring of each scene, then what lays it over all of them.
fn ring_pipelines(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    over_layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> ([LazyPipeline; RING_SCENES.len()], LazyPipeline) {
    let make = |layout: &wgpu::PipelineLayout, label, entry, constants, blend| {
        let (device, layout, vs, module) =
            (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
        LazyPipeline::new(move || {
            make_scene_pipeline(&device, &layout, &vs, &module, label, entry, constants, blend, None)
        })
    };
    let over = Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
    (
        RING_SCENES.map(|(_, label, constants)| make(layout, label, "fsRingTrace", constants, None)),
        make(over_layout, "ring_over", "fsRing", &[], over),
    )
}

/// ship.wgsl after scene.wgsl, shared by the pipelines below.
type ShipModule = Arc<OnceLock<wgpu::ShaderModule>>;

fn ship_module<'a>(device: &wgpu::Device, module: &'a ShipModule) -> &'a wgpu::ShaderModule {
    module.get_or_init(|| {
        device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_ship"),
            source: wgpu::ShaderSource::Wgsl((scene_source() + WGSL_SHIP).into()),
        })
    })
}

/// The ship on a quad of its own (ship.wgsl), its light and how much it covers, then
/// the air around it and its dust, which read the picture and the depth of the hull.
fn ship_pipelines(
    device: &wgpu::Device,
    ship_layout: &wgpu::PipelineLayout,
    hull_layout: &wgpu::PipelineLayout,
    air_layout: &wgpu::PipelineLayout,
    shared: &ShipModule,
) -> [LazyPipeline; 4] {
    let colour = |blend| wgpu::ColorTargetState { format: HDR_FORMAT, blend, write_mask: wgpu::ColorWrites::COLOR };
    let hull = wgpu::ColorTargetState { format: HULL_FORMAT, blend: None, write_mask: wgpu::ColorWrites::ALL };
    let one = wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add };
    let make = |label: &'static str, [vs, fs]: [&'static str; 2], layout: &wgpu::PipelineLayout, topology, targets: Vec<Option<wgpu::ColorTargetState>>, depth_stencil: Option<wgpu::DepthStencilState>| {
        let (device, layout, shared) = (device.clone(), layout.clone(), Arc::clone(shared));
        LazyPipeline::new(move || {
            let module = ship_module(&device, &shared);
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module,
                    entry_point: Some(vs),
                    buffers: &[],
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module,
                    entry_point: Some(fs),
                    targets: &targets,
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                }),
                primitive: wgpu::PrimitiveState { topology, ..Default::default() },
                depth_stencil: depth_stencil.clone(),
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
        })
    };
    let (strip, list) = (wgpu::PrimitiveTopology::TriangleStrip, wgpu::PrimitiveTopology::TriangleList);
    let alone = wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL };
    [
        make("ship", ["vsShip", "fsShip"], hull_layout, strip, vec![Some(alone), Some(hull)], None),
        make("air", ["vsAir", "fsAir"], air_layout, list, vec![Some(colour(None))], None),
        make("dust", ["vsDust", "fsDust"], air_layout, strip, vec![Some(colour(Some(wgpu::BlendState { color: one, alpha: one })))], None),
        make("ship_clear", ["vsShip", "fsShipClear"], ship_layout, strip, vec![Some(CLEARED_FORMAT.into())], None),
    ]
}

/// What draws the hull, then what computes its edges.
type HullPipelines<'a> = ([&'a wgpu::RenderPipeline; 2], [&'a wgpu::ComputePipeline; 3]);

/// What computes the edges of the ship: its corners, the list, then the pixels.
struct ShipEdges {
    find_bgl: wgpu::BindGroupLayout,
    edge_bgl: wgpu::BindGroupLayout,
    pipelines: [LazyPipeline<wgpu::ComputePipeline>; 3],
}

impl ShipEdges {
    fn new(device: &wgpu::Device, scene_bgl: &wgpu::BindGroupLayout, module: &ShipModule) -> Self {
        let layout = |label, entries: &[wgpu::BindGroupLayoutEntry]| {
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(label), entries })
        };
        let stored = |binding, format| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture { access: wgpu::StorageTextureAccess::WriteOnly, format, view_dimension: wgpu::TextureViewDimension::D2 },
            count: None,
        };
        let compute = |entry| wgpu::BindGroupLayoutEntry { visibility: wgpu::ShaderStages::COMPUTE, ..entry };
        let find_bgl = layout("gargantua_edge_find_bgl", &[
            bgl_uniform(8),
            compute(bgl_storage(13)),
            compute(bgl_storage(14)),
            bgl_tex_2d_unfilterable_f32(18),
            compute(bgl_storage(19)),
        ]);
        let edge_bgl = layout("gargantua_edge_bgl", &[
            bgl_uniform(8),
            bgl_tex_2d_unfilterable_f32(12),
            compute(bgl_storage_read(15)),
            stored(16, HDR_FORMAT),
            stored(17, HULL_FORMAT),
            bgl_uniform(20),
        ]);
        let make = |bgl: &wgpu::BindGroupLayout, entry: &'static str| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(entry),
                bind_group_layouts: &[Some(scene_bgl), Some(bgl)],
                immediate_size: 0,
            });
            let (device, module) = (device.clone(), Arc::clone(module));
            LazyPipeline::new(move || {
                device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: Some(entry),
                    layout: Some(&layout),
                    module: ship_module(&device, &module),
                    entry_point: Some(entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    cache: None,
                })
            })
        };
        let pipelines = [make(&find_bgl, "csShipCorners"), make(&find_bgl, "csShipFind"), make(&edge_bgl, "csShipEdge")];
        Self { find_bgl, edge_bgl, pipelines }
    }
}

/// The cockpit, on its own: its light, and how much it covers (cabin.wgsl).
fn cabin_pipeline(device: &wgpu::Device, layout: &wgpu::PipelineLayout) -> LazyPipeline {
    let (device, layout) = (device.clone(), layout.clone());
    LazyPipeline::new(move || {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_cabin"),
            source: wgpu::ShaderSource::Wgsl((scene_source() + WGSL_SHIP + WGSL_CABIN).into()),
        });
        let stage = |entry| (Some(entry), wgpu::PipelineCompilationOptions::default());
        let ((vs, vs_options), (fs, fs_options)) = (stage("vsCabin"), stage("fsCabin"));
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("cabin"),
            layout: Some(&layout),
            vertex: wgpu::VertexState { module: &module, entry_point: vs, buffers: &[], compilation_options: vs_options },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: fs,
                targets: &[Some(HDR_FORMAT.into())],
                compilation_options: fs_options,
            }),
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleStrip, ..Default::default() },
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    })
}

/// The cockpit over the picture, then the depth it closes, whole then half size
/// (blind.wgsl).
fn blind_pipelines(device: &wgpu::Device, layout: &wgpu::PipelineLayout, vs_mod: &wgpu::ShaderModule) -> [LazyPipeline; 3] {
    ["fsLay", "fsShut", "fsShutHalf"].map(|entry| {
        let (device, layout, vs_mod) = (device.clone(), layout.clone(), vs_mod.clone());
        LazyPipeline::new(move || {
            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("gargantua_blind"),
                source: wgpu::ShaderSource::Wgsl(WGSL_BLIND.into()),
            });
            let over = [Some(wgpu::ColorTargetState {
                format: HDR_FORMAT,
                blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::COLOR,
            })];
            let lays = entry == "fsLay";
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &vs_mod,
                    entry_point: Some("vs"),
                    buffers: &[],
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some(entry),
                    targets: if lays { &over } else { &[] },
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: (!lays).then(|| scene_depth(true)),
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
        })
    })
}

/// The snow that flies past the camera over the frozen planet (snow.wgsl).
fn snow_pipeline(device: &wgpu::Device, layout: &wgpu::PipelineLayout) -> LazyPipeline {
    let (device, layout) = (device.clone(), layout.clone());
    LazyPipeline::new(move || {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_snow"),
            source: wgpu::ShaderSource::Wgsl((scene_source() + WGSL_SNOW).into()),
        });
        let stage = |entry| (Some(entry), wgpu::PipelineCompilationOptions::default());
        let ((vs, vs_options), (fs, fs_options)) = (stage("vsFlake"), stage("fsFlake"));
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("snow"),
            layout: Some(&layout),
            vertex: wgpu::VertexState { module: &module, entry_point: vs, buffers: &[], compilation_options: vs_options },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: fs,
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::COLOR,
                })],
                compilation_options: fs_options,
            }),
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleStrip, ..Default::default() },
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    })
}

/// In the order of `Scene`.
fn scene_pipelines(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    vs_mod: &wgpu::ShaderModule,
    scene_mod: &wgpu::ShaderModule,
) -> [LazyPipeline; Scene::COUNT] {
    let scene = |label: &'static str, constants: &'static [(&'static str, f64)]| {
        let (device, layout, vs, module) =
            (device.clone(), layout.clone(), vs_mod.clone(), scene_mod.clone());
        LazyPipeline::new(move || {
            make_scene_pipeline(&device, &layout, &vs, &module, label, "fs", constants, None, Some(scene_depth(false)))
        })
    };
    #[allow(clippy::arc_with_non_send_sync)]
    let sun_mod: Arc<OnceLock<wgpu::ShaderModule>> = Arc::default();
    let sun = |label: &'static str, entry: &'static str, blend: Option<wgpu::BlendState>| {
        let (device, layout, vs, module) =
            (device.clone(), layout.clone(), vs_mod.clone(), Arc::clone(&sun_mod));
        LazyPipeline::new(move || {
            let module = module.get_or_init(|| {
                device.create_shader_module(wgpu::ShaderModuleDescriptor {
                    label: Some("gargantua_sun"),
                    source: wgpu::ShaderSource::Wgsl((scene_source() + WGSL_SUN).into()),
                })
            });
            make_scene_pipeline(&device, &layout, &vs, module, label, entry, &[], blend, None)
        })
    };
    let over = wgpu::BlendComponent {
        src_factor: wgpu::BlendFactor::One,
        dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
        operation: wgpu::BlendOperation::Add,
    };
    let keep = wgpu::BlendComponent {
        src_factor: wgpu::BlendFactor::Zero,
        dst_factor: wgpu::BlendFactor::One,
        operation: wgpu::BlendOperation::Add,
    };
    [
        scene("scene_general", &[]),
        scene("scene_schwarzschild", &[("schwarzschildOnly", 1.0)]),
        scene("scene_kerr_cinema", &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0)]),
        scene("scene_kerr_plunge", &[("kerrCinemaSingle", 1.0)]),
        scene(
            "scene_kerr_burst",
            &[("kerrCinemaSingle", 1.0), ("plungeRace", 0.0), ("burstScene", 1.0)],
        ),
        scene("scene_pair", &[("kerrCinemaSingle", 1.0), ("pairScene", 1.0)]),
        scene("scene_planet", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0)]),
        scene("scene_ice", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("iceScene", 1.0)]),
        scene("scene_sand", &[("kerrCinemaSingle", 1.0), ("planetScene", 1.0), ("sandScene", 1.0)]),
        sun("scene_sun", "fsSun", None),
        sun(
            "scene_sun_atmosphere",
            "fsSunAtmosphere",
            Some(wgpu::BlendState { color: over, alpha: keep }),
        ),
    ]
}

/// Full-screen pass with one target and a layout taken from its shader.
fn make_simple_pipeline(
    device: &wgpu::Device,
    vs_mod: &wgpu::ShaderModule,
    label: &str,
    wgsl: &str,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    let fs_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(wgsl.into()),
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: None,
        vertex: wgpu::VertexState {
            module: vs_mod,
            entry_point: Some("vs"),
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &fs_mod,
            entry_point: Some("fs"),
            targets: &[Some(format.into())],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

impl GargantuaRenderer {
    pub fn new(
        device: Arc<wgpu::Device>,
        queue: Arc<wgpu::Queue>,
        output_format: wgpu::TextureFormat,
        scene_w: u32,
        scene_h: u32,
    ) -> Result<Self> {
        let vs_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_vs"),
            source: wgpu::ShaderSource::Wgsl(WGSL_VS.into()),
        });
        let scene_wgsl = scene_source();
        let scene_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_scene"),
            source: wgpu::ShaderSource::Wgsl(scene_wgsl.into()),
        });

        let scene_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_scene_bgl"),
            entries: &[
                bgl_uniform(0),
                bgl_tex_cube(1),
                bgl_sampler(2),
                bgl_tex_2d_unfilterable_f32(3),
                bgl_tex_2d_unfilterable_f32(4),
                bgl_tex_2d_unfilterable_f32(5),
                bgl_tex_cube(6),
                bgl_tex_2d_array_u32(7),
                bgl_tex_3d(8),
                bgl_tex_3d(9),
                bgl_tex_3d(10),
                bgl_tex_3d(11),
            ],
        });
        let scene_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_scene_pl"),
            bind_group_layouts: &[Some(&scene_bgl)],
            immediate_size: 0,
        });

        let p_scenes = scene_pipelines(&device, &scene_pl, &vs_mod, &scene_mod);
        let fill_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_fill_bgl"),
            entries: &[bgl_tex_2d_unfilterable_f32(4), bgl_tex_2d_u32(5)],
        });
        let fill_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_fill_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&fill_bgl)],
            immediate_size: 0,
        });
        let held_bgls = [&[11, 12][..0], &[11, 12, 13, 14], &[13, 14]].map(|more| {
            let mut entries = vec![bgl_uniform(8), bgl_tex_2d_unfilterable_f32(9), bgl_tex_2d_u32(10)];
            entries.extend(more.iter().map(|&i| if i == 12 { bgl_tex_2d_u32(i) } else { bgl_tex_2d_unfilterable_f32(i) }));
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("gargantua_held_bgl"),
                entries: &entries,
            })
        });
        let held_pls = [0, 1, 2].map(|i| {
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("gargantua_held_pl"),
                bind_group_layouts: &[Some(&scene_bgl), Some(&held_bgls[i])],
                immediate_size: 0,
            })
        });
        let [read_pl, half_pl, whole_pl] = &held_pls;
        let ([p_hole, p_hold_fill, p_hold_sort], p_held) =
            held_pipelines(&device, [read_pl, half_pl, whole_pl, &fill_pl], &vs_mod, &scene_mod);
        let p_ahead = ahead_pipelines(&device, &scene_pl, &vs_mod, &scene_mod);
        let held_ub = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("held_ub"),
            size: std::mem::size_of::<[[f32; 4]; 9]>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let ring_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_ring_bgl"),
            entries: &[bgl_tex_2d_unfilterable_f32(6)],
        });
        let ring_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_ring_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&ring_bgl)],
            immediate_size: 0,
        });
        let [ring_w, ring_h] = RING_SIZE;
        let ring_tex = Tex2D::new(&device, "ring", ring_w, ring_h, HDR_FORMAT);
        let ring_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("ring_bg"),
            layout: &ring_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 6,
                resource: wgpu::BindingResource::TextureView(&ring_tex.view),
            }],
        });
        let (p_rings, p_ring_over) = ring_pipelines(&device, &scene_pl, &ring_pl, &vs_mod, &scene_mod);
        let ship_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_ship_bgl"),
            entries: &[bgl_uniform(8)],
        });
        let ship_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_ship_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&ship_bgl)],
            immediate_size: 0,
        });
        let [ship_ub, ring_ship_ub] = ["ship_ub", "ring_ship_ub"].map(|label| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: std::mem::size_of::<ShipUniform>() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        });
        let ship_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("ship_bg"),
            layout: &ship_bgl,
            entries: &[wgpu::BindGroupEntry { binding: 8, resource: ship_ub.as_entire_binding() }],
        });
        // The hull of the ship also reads the cockpit in front of it, if any.
        let hull_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_hull_bgl"),
            entries: &[bgl_uniform(8), bgl_tex_2d(11), bgl_tex_2d_unfilterable_f32(12)],
        });
        let hull_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_hull_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&hull_bgl)],
            immediate_size: 0,
        });
        let no_walls = Tex2D::new(&device, "no_walls", 1, 1, HDR_FORMAT);
        let air_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_air_bgl"),
            entries: &[bgl_uniform(8), bgl_tex_2d_unfilterable_f32(9), bgl_tex_2d(10)],
        });
        let air_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_air_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&air_bgl)],
            immediate_size: 0,
        });
        #[allow(clippy::arc_with_non_send_sync)]
        let ship_mod = ShipModule::default();
        let p_ship = ship_pipelines(&device, &ship_pl, &hull_pl, &air_pl, &ship_mod);
        let ship_edges = ShipEdges::new(&device, &scene_bgl, &ship_mod);
        let p_cabin = cabin_pipeline(&device, &ship_pl);
        let blind_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gargantua_blind_bgl"),
            entries: &[bgl_tex_2d(0), bgl_sampler(1)],
        });
        let blind_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("gargantua_blind_pl"),
            bind_group_layouts: &[Some(&blind_bgl)],
            immediate_size: 0,
        });
        let p_blind = blind_pipelines(&device, &blind_pl, &vs_mod);
        let p_snow = snow_pipeline(&device, &scene_pl);
        let p_glow = glow_pipelines(&device, &scene_pl, &vs_mod, &scene_mod);
        let (p_halves, p_fill) = half_pipelines(&device, &scene_pl, &fill_pl, &vs_mod, &scene_mod);

        let make_simple = |label: &str, wgsl: &str, format: wgpu::TextureFormat| {
            make_simple_pipeline(&device, &vs_mod, label, wgsl, format)
        };

        let p_accum = make_simple("accum", WGSL_ACCUM, HDR_FORMAT);
        let p_upscale = make_simple("upscale", WGSL_UPSCALE, HDR_FORMAT);
        let p_bright = make_simple("bright", WGSL_BRIGHT, HDR_FORMAT);
        let p_streak = make_simple("streak", WGSL_STREAK, HDR_FORMAT);
        let p_down = make_simple("bloom_down", WGSL_BLOOM_DOWN, HDR_FORMAT);
        let p_up = make_simple("bloom_up", WGSL_BLOOM_UP, HDR_FORMAT);
        let p_final = make_simple("final", WGSL_FINAL, output_format);

        // Uniform buffers
        let ub_usage = wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST;
        let mk_ub = |label: &str, size: u64| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage: ub_usage,
                mapped_at_creation: false,
            })
        };
        let scene_ub = mk_ub("scene_ub", std::mem::size_of::<SceneUniform>() as u64);
        let w_ub = mk_ub("w_ub", 16);
        let final_ub = mk_ub("final_ub", 16);
        let fx_ub = mk_ub("fx_ub", 16);
        let bright_ub = mk_ub("bright_ub", 16);
        let streak_ubs = std::array::from_fn(|i| mk_ub(&format!("streak_ub_{i}"), 16));
        let bloom_ubs = std::array::from_fn(|i| mk_ub(&format!("bloom_ub_{i}"), 16));

        // Ray cache pipelines (enabled automatically when the device supports >= 48/64 bytes/sample).
        let max_bytes = device.limits().max_color_attachment_bytes_per_sample;
        let shade_ub_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rc_shade_ub_bgl"),
            entries: &[bgl_uniform(0)],
        });
        let shade_ub_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rc_shade_ub_bg"),
            layout: &shade_ub_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: scene_ub.as_entire_binding(),
            }],
        });

        // Explicit empty group 1 avoids sparse `None` entries in PipelineLayout
        // (which WebKit/Metal on Apple Silicon rejects or misbinds).
        let empty_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rc_empty_bgl"),
            entries: &[],
        });
        let empty_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rc_empty_bg"),
            layout: &empty_bgl,
            entries: &[],
        });
        // q1..q3 of the storage layout: writable in trace (bindings 0..2),
        // read-only in shade (bindings 3..5) so Metal/WebGPU inserts a clean
        // write -> read barrier between the two passes.
        let store_write_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rc_store_write_bgl"),
            entries: &[bgl_storage(0), bgl_storage(1), bgl_storage(2)],
        });
        let store_read_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rc_store_read_bgl"),
            entries: &[bgl_storage_read(3), bgl_storage_read(4), bgl_storage_read(5)],
        });
        let store_trace_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("rc_store_trace_pl"),
            bind_group_layouts: &[Some(&scene_bgl), Some(&empty_bgl), Some(&store_write_bgl)],
            immediate_size: 0,
        });
        // `count` color targets; the storage layout keeps one and three buffers.
        let make_rc_variant = |prefix: &'static str, count: usize, traversals: f64, storage: bool| -> RayCacheVariant {
            let layout = if storage { store_trace_pl.clone() } else { scene_pl.clone() };
            let (dev, vs, scene) = (device.clone(), vs_mod.clone(), scene_mod.clone());
            let trace = LazyPipeline::new(move || {
                let targets: Vec<Option<wgpu::ColorTargetState>> =
                    (0..count).map(|_| Some(wgpu::TextureFormat::Rgba32Uint.into())).collect();
                dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(&format!("{prefix}_trace")),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &vs,
                    entry_point: Some("vs"),
                    buffers: &[],
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &scene,
                    entry_point: Some(&format!("{prefix}Trace")),
                    targets: &targets,
                    // Trace entry points do not reference `rcTraversals`; passing
                    // unused overrides violates strict WebGPU validation (Safari/Metal).
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
                })
            });

            let tex_entries: Vec<wgpu::BindGroupLayoutEntry> =
                (0..count).map(|b| bgl_tex_2d_u32(b as u32)).collect();
            let shade_tex_bgl =
                device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some(&format!("{prefix}_shade_tex_bgl")),
                    entries: &tex_entries,
                });
            let shade_groups = if storage {
                vec![Some(&shade_ub_bgl), Some(&shade_tex_bgl), Some(&store_read_bgl)]
            } else {
                vec![Some(&shade_ub_bgl), Some(&shade_tex_bgl)]
            };
            let shade_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(&format!("{prefix}_shade_pl")),
                bind_group_layouts: &shade_groups,
                immediate_size: 0,
            });
            let (dev, vs, scene) = (device.clone(), vs_mod.clone(), scene_mod.clone());
            let shade = LazyPipeline::new(move || {
                dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(&format!("{prefix}_shade")),
                layout: Some(&shade_pl),
                vertex: wgpu::VertexState {
                    module: &vs,
                    entry_point: Some("vs"),
                    buffers: &[],
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &scene,
                    entry_point: Some(&format!("{prefix}Shade")),
                    targets: &[Some(HDR_FORMAT.into())],
                    compilation_options: wgpu::PipelineCompilationOptions {
                        constants: &[("rcTraversals", traversals)],
                        ..Default::default()
                    },
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
                })
            });

            RayCacheVariant {
                count,
                trace,
                shade,
                shade_tex_bgl,
                store_write_bgl: storage.then(|| store_write_bgl.clone()),
                store_read_bgl: storage.then(|| store_read_bgl.clone()),
            }
        };

        let limits = device.limits();
        // Writable storage in fragment shaders: WebGPU, Vulkan, Metal and DX12.
        // Some OpenGL ES drivers lack it, so the GL backend keeps the direct path.
        let storage_ok = device.adapter_info().backend != wgpu::Backend::Gl
            && limits.max_storage_buffers_per_shader_stage >= 3
            && limits.max_bind_groups >= 3;
        let rc_pipelines = RayCachePipelines {
            full: (max_bytes >= 64).then(|| make_rc_variant("fsCache", 4, 3.0, false)),
            compact: (max_bytes >= 48).then(|| make_rc_variant("fsCompactCache", 3, 2.0, false)),
            storage: storage_ok.then(|| make_rc_variant("fsStoreCache", 1, 3.0, true)),
        };

        // Samplers
        let samp_sky = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("samp_sky"),
            // For the volume noise, which wraps; cube maps ignore these.
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let samp_clamp = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("samp_clamp"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        // Placeholder textures
        let black_tex = Tex2D::new(&device, "black_tex", 1, 1, HDR_FORMAT);
        let black_cube = make_cube_tex(&device, "black_cube", 1, 1);
        let black_cube_view = black_cube.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::Cube),
            ..Default::default()
        });
        let empty_grid = make_grid_tex(&device, "empty_grid", 1, 6);
        let empty_grid_view = empty_grid.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });

        let defl_tex = make_placeholder_table(&device, "defl_placeholder", 2);
        let apsis_tex = make_placeholder_table(&device, "apsis_placeholder", 1);
        let inv_tex = make_placeholder_table(&device, "inv_placeholder", 2);

        let [noise_view, cell_view] = ["fill", "cells"].map(|what| bake_volume_noise(&device, &queue, what));
        let gas_light = gas_light_texture(&device);
        bake_gas_light(&device, &queue, &scene_mod, &samp_sky, &noise_view, None, &gas_light);
        let gas_light_view = gas_light.create_view(&wgpu::TextureViewDescriptor::default());
        let gas_glow = gas_light_texture(&device);

        let targets = RenderTargets::new(&device, scene_w, scene_h);
        let ts_timer = TimestampTimer::new(&device, &queue);
        #[cfg(not(target_family = "wasm"))]
        let done_timer = if ts_timer.is_none() {
            CompletionTimer::new(&device)
        } else {
            None
        };

        let nebula = Nebula::new(&device, &vs_mod);
        let pillar_sky = PillarSky::new(&device, &nebula);

        let mut renderer = Self {
            nebula,
            pillar_sky,
            device,
            queue,
            output_format,
            p_scenes,
            background: false,
            scene_vs: vs_mod,
            p_accum,
            p_upscale,
            p_halves,
            p_fill,
            p_hold_fill,
            p_hold_sort,
            p_rings,
            p_ring_over,
            ring_tex,
            ring_bg,
            ring: true,
            ring_drawn: false,
            ship_missed: false,
            p_ship,
            ship_bgl,
            ship_edges,
            p_cabin,
            p_blind,
            blind_bgl,
            blind: true,
            p_snow,
            ship_ub,
            ship_bg,
            ring_ship_ub,
            hull_bgl,
            no_walls,
            air_bgl,
            ship: true,
            air: true,
            fill_bgl,
            p_hole,
            p_held,
            p_ahead,
            held_bgls,
            held_ub,
            held_eye: None,
            held_i: 0,
            held_turn: 0,
            held_run: 0,
            two_scales: true,
            film_look: true,
            p_bright,
            p_streak,
            p_down,
            p_up,
            p_final,
            scene_bgl,
            samp_sky,
            samp_clamp,
            scene_ub,
            w_ub,
            final_ub,
            fx_ub,
            bright_ub,
            streak_ubs,
            bloom_ubs,
            black_tex,
            black_cube_view,
            _black_cube: black_cube,
            empty_grid_view,
            _empty_grid: empty_grid,
            sky_tex: None,
            diff_tex: None,
            grid_tex: None,
            defl_tex,
            apsis_tex,
            inv_tex,
            noise_view,
            cell_view,
            gas_light_view,
            gas_glow_view: gas_glow.create_view(&wgpu::TextureViewDescriptor::default()),
            gas_glow,
            glow_baked: std::cell::Cell::new(false),
            p_glow,
            glow_drawn: false,
            pillars_drawn: false,
            glow_module: scene_mod.clone(),
            table_ready: false,
            scene_bgs: [None, None, None],
            targets,
            ray_cache: RayCacheState {
                pipelines: rc_pipelines,
                preference: CachePreference::Auto,
                shade_ub_bg,
                empty_bg,
                texs: Vec::new(),
                bufs: Vec::new(),
                shade_tex_bg: None,
                store_write_bg: None,
                store_read_bg: None,
                active: None,
                key: None,
                moving_since_ms: None,
                builds: 0,
                shades: 0,
                probe_verified: false,
                probe_buf: None,
                probe_width: 0,
                probe_needs_map: false,
                probe_ready: Arc::new(AtomicBool::new(false)),
                probe_ok: Arc::new(AtomicBool::new(false)),
            },
            accum_i: 0,
            scene_held: false,
            held_bloom: false,
            held_veil: false,
            held_ana: false,
            motion_pose: None,
            transition_ms: 0.0,
            ts_timer,
            #[cfg(not(target_family = "wasm"))]
            done_timer,
            timed_frame: None,
            frame_reused: false,
            gpu_samples: Vec::new(),
        };
        renderer.rebuild_scene_bind_groups();
        Ok(renderer)
    }

    /// Changes the format of the views given to the renderer, for a surface
    /// that goes from SDR to HDR. Only the last pass depends on it.
    pub fn set_output_format(&mut self, format: wgpu::TextureFormat) {
        if self.output_format != format {
            self.p_final = make_simple_pipeline(&self.device, &self.scene_vs, "final", WGSL_FINAL, format);
            self.output_format = format;
        }
    }

    pub fn output_format(&self) -> wgpu::TextureFormat {
        self.output_format
    }

    pub fn scene_size(&self) -> (u32, u32) {
        (self.targets.scene.width, self.targets.scene.height)
    }

    pub fn cache_stats(&self) -> CacheStats {
        self.ray_cache.stats()
    }

    /// How frames are timed on the GPU, if they can be.
    pub fn gpu_timing(&self) -> Option<GpuTimingSource> {
        if self.ts_timer.is_some() {
            return Some(GpuTimingSource::Timestamps);
        }
        #[cfg(not(target_family = "wasm"))]
        if self.done_timer.is_some() {
            return Some(GpuTimingSource::Completion);
        }
        None
    }

    /// Times the next `render_to_view` frame on the GPU. Its time comes back
    /// with `tag` from `take_gpu_times` a few frames later, unless the frame
    /// reuses a converged image, builds the ray cache or finds its slot busy.
    pub fn time_next_frame(&mut self, tag: u64) {
        self.timed_frame = Some(tag);
    }

    /// GPU frame times (ms) read back since the last call, with their tags.
    pub fn take_gpu_times(&mut self) -> Vec<(f32, u64)> {
        if let Some(t) = self.ts_timer.as_mut() {
            t.take(&mut self.gpu_samples);
        }
        #[cfg(not(target_family = "wasm"))]
        if let Some(t) = self.done_timer.as_mut() {
            t.take(&mut self.gpu_samples);
        }
        std::mem::take(&mut self.gpu_samples)
    }

    /// Timestamp writes for the next render pass of a timed frame.
    fn compute_ts(&self) -> Option<wgpu::ComputePassTimestampWrites<'_>> {
        self.pass_ts().map(|t| wgpu::ComputePassTimestampWrites {
            query_set: t.query_set,
            beginning_of_pass_write_index: t.beginning_of_pass_write_index,
            end_of_pass_write_index: t.end_of_pass_write_index,
        })
    }

    fn pass_ts(&self) -> Option<wgpu::RenderPassTimestampWrites<'_>> {
        self.ts_timer.as_ref()?.pass_writes()
    }

    /// Falls back from attachment ray cache to storage cache on GPU error or
    /// silent black frame, or disables the ray cache altogether so direct
    /// rendering takes over (e.g. on Apple Silicon / Metal).
    pub fn fallback_or_disable_ray_cache(&mut self) -> Option<CacheLayout> {
        let had_attachment = matches!(
            self.ray_cache.active,
            Some(CacheLayout::Full | CacheLayout::Compact)
        ) || (self.ray_cache.active.is_none()
            && (self.ray_cache.pipelines.full.is_some()
                || self.ray_cache.pipelines.compact.is_some()));
        self.ray_cache.release();
        if had_attachment && self.ray_cache.pipelines.storage.is_some() {
            self.ray_cache.pipelines.full = None;
            self.ray_cache.pipelines.compact = None;
            self.ray_cache.preference = CachePreference::Storage;
            return Some(CacheLayout::Storage);
        }
        self.ray_cache.pipelines.full = None;
        self.ray_cache.pipelines.compact = None;
        self.ray_cache.pipelines.storage = None;
        None
    }

    /// Checks whether the one-shot async health probe for the active ray-cache
    /// layout completed. If the entire horizontal midline across the black hole
    /// was pure black/NaN, falls back automatically (`Full -> Storage -> Direct`)
    /// and returns `Some(next_layout)`.
    pub fn poll_ray_cache_health(&mut self) -> Option<Option<CacheLayout>> {
        if self.ray_cache.probe_buf.is_none() || self.ray_cache.probe_needs_map {
            return None;
        }
        let _ = self.device.poll(wgpu::PollType::Poll);
        if !self.ray_cache.probe_ready.load(Ordering::Acquire) {
            return None;
        }
        let buf = self.ray_cache.probe_buf.take()?;
        let width = self.ray_cache.probe_width as usize;
        if !self.ray_cache.probe_ok.load(Ordering::Acquire) {
            buf.destroy();
            self.ray_cache.probe_verified = true;
            return None;
        }
        let any_lit = match buf.slice(..).get_mapped_range() {
            Ok(mapped) => {
                let row_bytes = (width * 8).min(mapped.len());
                mapped[..row_bytes].chunks_exact(8).any(|px| {
                    // Rgba16Float: check if any of R, G, B is finite, positive, and >= ~6e-5 (0x0400).
                    (0..3).any(|c| {
                        let h = u16::from_le_bytes([px[c * 2], px[c * 2 + 1]]);
                        (h & 0x8000) == 0 && (h & 0x7c00) != 0x7c00 && (h & 0x7fff) >= 0x0400
                    })
                })
            }
            Err(_) => true,
        };
        buf.unmap();
        buf.destroy();
        if any_lit {
            self.ray_cache.probe_verified = true;
            None
        } else {
            Some(self.fallback_or_disable_ray_cache())
        }
    }

    /// Restricts the ray-cache layout (tests compare both layouts on one device).
    pub fn set_cache_preference(&mut self, preference: CachePreference) {
        if self.ray_cache.preference != preference {
            self.ray_cache.preference = preference;
            self.ray_cache.release();
        }
    }

    pub fn assets_ready(&self) -> bool {
        self.sky_tex.is_some() && self.grid_tex.is_some() && self.table_ready
    }

    pub fn tables_ready(&self) -> bool {
        self.table_ready
    }

    pub fn sky_ready(&self) -> bool {
        self.sky_tex.is_some()
    }

    /// Resizes the scene. Returns true when the targets changed: they are
    /// empty, so the camera must start a new accumulation.
    #[must_use]
    pub fn resize(&mut self, scene_w: u32, scene_h: u32) -> bool {
        let sw = scene_w.max(2);
        let sh = scene_h.max(2);
        if self.targets.scene.width == sw && self.targets.scene.height == sh {
            return false;
        }
        self.ray_cache.release();
        self.targets = RenderTargets::new(&self.device, sw, sh);
        self.reset_history();
        true
    }

    pub fn reset_history(&mut self) {
        self.accum_i = 0;
        self.held_eye = None;
        self.scene_held = false;
        self.motion_pose = None;
        self.transition_ms = 0.0;
    }

    pub fn invalidate(&mut self) {
        self.ray_cache.invalidate();
        self.held_eye = None;
        self.scene_held = false;
        self.motion_pose = None;
        self.transition_ms = 0.0;
    }

    pub fn upload_sky_assets(&mut self, assets: &BakedAssets) {
        self.upload_sky(&assets.sky);
        self.upload_point_sky(&assets.point);
    }

    pub fn upload_sky(&mut self, levels: &[CubeMipLevel]) {
        if levels.is_empty() {
            return;
        }
        let tex = make_cube_tex(&self.device, "sky_cube", levels[0].size, levels.len() as u32);
        write_cube_mips(&self.queue, &tex, levels);
        let view = tex.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::Cube),
            ..Default::default()
        });
        self.sky_tex = Some((tex, view));
        self.pillar_sky.made = None;
        self.rebuild_scene_bind_groups();
        self.invalidate();
    }

    pub fn upload_point_sky(&mut self, point: &PointSky) {
        if !point.diffuse.is_empty() {
            let diff_size = point.diffuse[0].size;
            let tex = make_cube_tex(
                &self.device,
                "sky_diff_cube",
                diff_size,
                point.diffuse.len() as u32,
            );
            write_cube_mips(&self.queue, &tex, &point.diffuse);
            let view = tex.create_view(&wgpu::TextureViewDescriptor {
                dimension: Some(wgpu::TextureViewDimension::Cube),
                ..Default::default()
            });
            self.diff_tex = Some((tex, view, diff_size));
        }

        let atlas = &point.atlas;
        let grid = make_grid_tex(&self.device, "star_atlas", atlas.n, atlas.layers);
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &grid,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&atlas.data),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(atlas.n * 16),
                rows_per_image: Some(atlas.n),
            },
            wgpu::Extent3d {
                width: atlas.n,
                height: atlas.n,
                depth_or_array_layers: atlas.layers,
            },
        );
        let view = grid.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        self.grid_tex = Some((grid, view));
        self.pillar_sky.made = None;
        self.rebuild_scene_bind_groups();
        self.invalidate();
    }

    pub fn upload_tables(&mut self, tables: &SchwarzschildTables) {
        self.defl_tex = upload_table_tex(&self.device, &self.queue, "defl_tex", &tables.defl);
        self.apsis_tex = upload_table_tex(&self.device, &self.queue, "apsis_tex", &tables.apsis);
        self.inv_tex = upload_table_tex(&self.device, &self.queue, "inv_tex", &tables.inv);
        self.table_ready = true;
        self.rebuild_scene_bind_groups();
        self.invalidate();
    }

    fn rebuild_scene_bind_groups(&mut self) {
        let pillars = self.pillar_sky.made.as_ref();
        for (i, stars_on) in [false, true, true].into_iter().enumerate() {
            let pillars = pillars.filter(|_| i == 2);
            let sky_view = if let Some(made) = pillars {
                &made.sky
            } else if stars_on {
                self.sky_tex
                    .as_ref()
                    .map(|(_, v)| v)
                    .unwrap_or(&self.black_cube_view)
            } else {
                &self.black_cube_view
            };
            let diff_view = if let Some(made) = pillars {
                &made.diffuse
            } else if stars_on {
                self.diff_tex
                    .as_ref()
                    .map(|(_, v, _)| v)
                    .unwrap_or(&self.black_cube_view)
            } else {
                &self.black_cube_view
            };
            let grid_view = if let Some(made) = pillars {
                &made.stars
            } else if stars_on {
                self.grid_tex
                    .as_ref()
                    .map(|(_, v)| v)
                    .unwrap_or(&self.empty_grid_view)
            } else {
                &self.empty_grid_view
            };
            let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(if stars_on { "scene_bg_stars" } else { "scene_bg_nostars" }),
                layout: &self.scene_bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: self.scene_ub.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(sky_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::Sampler(&self.samp_sky),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&self.defl_tex.1),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&self.apsis_tex.1),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(&self.inv_tex.1),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::TextureView(diff_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 7,
                        resource: wgpu::BindingResource::TextureView(grid_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 8,
                        resource: wgpu::BindingResource::TextureView(&self.noise_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 9,
                        resource: wgpu::BindingResource::TextureView(&self.gas_light_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 10,
                        resource: wgpu::BindingResource::TextureView(&self.gas_glow_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 11,
                        resource: wgpu::BindingResource::TextureView(&self.cell_view),
                    },
                ],
            });
            self.scene_bgs[i] = Some(bg);
        }
    }

    /// Which of `scene_bgs` this picture reads.
    fn sky_of(&self, state: &RenderState) -> usize {
        if self.pillar_sky.made.is_some() && state.pillars { 2 } else { usize::from(state.stars) }
    }

    /// Whether the pillars can be put in the sky. Their pipelines are asked for
    /// here, and the sky stays without them meanwhile.
    fn pillars_for(&self, state: &RenderState) -> bool {
        state.pillars && self.sky_ready() && self.grid_tex.is_some() && (!self.background || self.pillar_sky.ready(&self.device))
    }

    /// Puts the pillars in the sky, or lets go of them. The other places, which
    /// never show them, leave them as they are.
    fn sync_pillars(&mut self, state: &RenderState) {
        if state.nebula || state.sun || state.worm > 0 || !state.stars {
            return;
        }
        if state.pillars == self.pillar_sky.made.is_some() || (state.pillars && !self.pillars_for(state)) {
            return;
        }
        if !state.pillars {
            self.pillar_sky.made = None;
        } else if let (Some(sky), Some(diffuse), Some(atlas)) = (&self.sky_tex, &self.diff_tex, &self.grid_tex) {
            self.pillar_sky.make((&self.device, &self.queue), &self.nebula, [&diffuse.0, &sky.0], &atlas.0);
        }
        self.rebuild_scene_bind_groups();
        self.invalidate();
    }

    /// Compiles missing pipelines in the background instead of at once; the
    /// host then asks `scene_ready` before each frame.
    pub fn set_background_compile(&mut self, on: bool) {
        self.background = on;
    }

    /// Whether this frame can be drawn. If not, its pipeline is on the way:
    /// keep the last image, and start a new accumulation.
    pub fn scene_ready(&self, state: &RenderState) -> bool {
        if !self.background {
            return true;
        }
        if state.nebula {
            return self.nebula.ready(&self.device);
        }
        let wanted = self.wanted_scene(state);
        self.p_scenes[wanted as usize].start(&self.device);
        if wanted == Scene::Sun {
            self.p_scenes[Scene::SunAbove as usize].start(&self.device);
            return [wanted, Scene::SunAbove].iter().all(|&s| self.p_scenes[s as usize].ready().is_some());
        }
        self.ready_scene(wanted).is_some()
    }

    /// After the first image, compiles the other places one by one, then the
    /// pipeline that draws everything, before anyone asks for them.
    fn warm_up(&self, state: &RenderState) {
        let wanted = self.wanted_scene(state);
        let half = |scene| {
            HALF_SCENES.iter().position(|(s, ..)| *s == scene).map(|i| &self.p_halves[i] as &dyn Warm)
        };
        let scene = |scene: Scene| Some(&self.p_scenes[scene as usize] as &dyn Warm);
        let [corners, find, edge] = &self.ship_edges.pipelines;
        let ring = |scene: Scene| {
            RING_SCENES.iter().position(|(s, ..)| *s == scene).map(|i| &self.p_rings[i] as &dyn Warm)
        };
        let order: [Option<&dyn Warm>; _] = [
            Some(&self.p_ring_over),
            ring(wanted),
            Some(&self.p_fill),
            Some(&self.p_hold_fill),
            Some(&self.p_hold_sort),
            half(wanted),
            Some(&self.p_ship[0]),
            Some(&self.p_ship[1]),
            Some(&self.p_ship[2]),
            Some(&self.p_ship[3]),
            Some(corners),
            Some(find),
            Some(edge),
            Some(&self.p_cabin),
            Some(&self.p_blind[0]),
            Some(&self.p_blind[1]),
            Some(&self.p_blind[2]),
            scene(Scene::KerrBurst),
            half(Scene::KerrBurst),
            ring(Scene::KerrBurst),
            scene(Scene::Planet),
            half(Scene::Planet),
            ring(Scene::Planet),
            scene(Scene::Ice),
            half(Scene::Ice),
            ring(Scene::Ice),
            Some(&self.p_snow),
            scene(Scene::Sand),
            half(Scene::Sand),
            ring(Scene::Sand),
            scene(Scene::Sun),
            scene(Scene::SunAbove),
            Some(self.nebula.pipelines()[0]),
            Some(self.nebula.pipelines()[1]),
            scene(Scene::General),
        ];
        for pipeline in order.into_iter().flatten().chain(self.p_rings.iter().map(|p| p as &dyn Warm)) {
            if pipeline.cold() {
                return pipeline.start(&self.device);
            }
        }
    }

    /// The pipeline of this scene, or a slower one that draws it too.
    fn ready_scene(&self, wanted: Scene) -> Option<&wgpu::RenderPipeline> {
        let ready = |s: Scene| self.p_scenes[s as usize].ready();
        ready(wanted)
            .or_else(|| (wanted == Scene::KerrCinema).then(|| ready(Scene::KerrPlunge)).flatten())
            .or_else(|| (wanted != Scene::Sun).then(|| ready(Scene::General)).flatten())
    }

    /// Whether this frame shows an eruption of the disk. Its pipelines are asked
    /// for here, one by one; until all are there the disk stays quiet.
    fn erupts(&self, state: &RenderState) -> bool {
        if state.burst[0] == 0.0 {
            return false;
        }
        let of = |scenes: &[(Scene, &str, &[(&str, f64)])]| {
            scenes.iter().position(|(s, ..)| *s == Scene::KerrBurst).expect("a pipeline of the eruptions")
        };
        let all = [
            &self.p_scenes[Scene::KerrBurst as usize],
            &self.p_halves[of(&HALF_SCENES)],
            &self.p_rings[of(&RING_SCENES)],
        ];
        !self.background
            || match all.into_iter().find(|p| p.ready().is_none()) {
                Some(missing) => {
                    missing.start(&self.device);
                    false
                }
                None => true,
            }
    }

    fn wanted_scene(&self, state: &RenderState) -> Scene {
        let cinema = state.style == ImageStyle::Cinema;
        if state.sun {
            Scene::Sun
        } else if !state.compare && !state.kerr && !cinema {
            Scene::Schwarzschild
        } else if cinema
            && state.lensing
            && !state.bundles
            && !state.jets
            && (!state.probe || state.planet && !state.compare)
        {
            if state.compare {
                Scene::Pair
            } else if state.planet {
                match state.world {
                    World::Ocean => Scene::Planet,
                    World::Ice => Scene::Ice,
                    World::Sand => Scene::Sand,
                }
            } else if self.erupts(state) {
                Scene::KerrBurst
            } else if state.spin >= PLUNGE_RACE_SPIN {
                Scene::KerrPlunge
            } else {
                Scene::KerrCinema
            }
        } else {
            Scene::General
        }
    }

    /// What draws a view among the gas with the volumetric light, whole and half
    /// size, once compiled. They and its volume are asked for here.
    fn glow_for(&self, state: &RenderState) -> Option<[&wgpu::RenderPipeline; 2]> {
        if !state.gas_glow || !state.near_disk() {
            return None;
        }
        let wanted = self.wanted_scene(state);
        let [whole, half] = &self.p_glow[GLOW_SCENES.iter().position(|(s, ..)| *s == wanted)?];
        // One after the other: each takes seconds the first time.
        let ready = [self.once_ready(whole)?, self.once_ready(half)?];
        if !self.glow_baked.replace(true) {
            let light = Some(&self.gas_light_view);
            bake_gas_light(&self.device, &self.queue, &self.glow_module, &self.samp_sky, &self.noise_view, light, &self.gas_glow);
        }
        Some(ready)
    }

    /// The half-size pipeline and the fill of a view among the gas or by the
    /// planet, once compiled. They are asked for here.
    fn two_scales_for(&self, state: &RenderState) -> Option<(&wgpu::RenderPipeline, &wgpu::RenderPipeline)> {
        if !self.two_scales || !(state.planet || state.near_disk() || self.erupts(state)) {
            return None;
        }
        let wanted = self.wanted_scene(state);
        let half = &self.p_halves[HALF_SCENES.iter().position(|(s, ..)| *s == wanted)?];
        if let Some([_, half]) = self.glow_for(state) {
            return Some((half, self.once_ready(&self.p_fill)?));
        }
        if !self.background {
            return Some((half.get(), self.p_fill.get()));
        }
        self.p_fill.start(&self.device);
        half.start(&self.device);
        Some((half.ready()?, self.p_fill.ready()?))
    }

    /// The hole, the half size of a view from near a planet, what fills the whole
    /// from it, then the whole: what sorts the pixels, those whose hole is known,
    /// and the rest. Once compiled: they are asked for here. Before them, what sends
    /// one wide ray for each square of pixels, where there is land to march to.
    #[allow(clippy::type_complexity)]
    fn hold_for(&self, state: &RenderState) -> Option<(Option<&wgpu::RenderPipeline>, [&wgpu::RenderPipeline; 6])> {
        if !hold::applies(state) {
            return None;
        }
        self.two_scales_for(state)?;
        let wanted = self.wanted_scene(state);
        let [half, known, whole] = &self.p_held[HELD_SCENES.iter().position(|(s, ..)| *s == wanted)?];
        let (hole, half) = (self.once_ready(&self.p_hole)?, self.once_ready(half)?);
        // Asked for together: two of them take seconds the first time.
        let [fill, sort, known, whole] = [&self.p_hold_fill, &self.p_hold_sort, known, whole].map(|p| self.once_ready(p));
        let ahead = AHEAD_SCENES.iter().position(|(s, ..)| *s == wanted).map(|i| self.once_ready(&self.p_ahead[i]));
        let ahead = match ahead {
            Some(p) => Some(p?),
            None => None,
        };
        Some((ahead, [hole, half, fill?, sort?, known?, whole?]))
    }

    /// Traces a quarter of the hole, then the view at half the size over all of
    /// it. Returns what the whole size reads: for `fsHoldFill`, then for `fsHold`.
    fn draw_held(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        ahead: Option<&wgpu::RenderPipeline>,
        [hole, half]: [&wgpu::RenderPipeline; 2],
        scene_bg: &wgpu::BindGroup,
        goes_on: bool,
        cabin: Option<&wgpu::BindGroup>,
    ) -> [wgpu::BindGroup; 2] {
        let held = self.targets.held.as_ref().expect("held targets");
        let light = &self.targets.half.as_ref().expect("half targets")[0];
        let bind = |layout: &wgpu::BindGroupLayout, views: &[(u32, &Tex2D)], uniform: bool| {
            let mut entries: Vec<_> = views
                .iter()
                .map(|(binding, t)| wgpu::BindGroupEntry {
                    binding: *binding,
                    resource: wgpu::BindingResource::TextureView(&t.view),
                })
                .collect();
            if uniform {
                entries.push(wgpu::BindGroupEntry { binding: 8, resource: self.held_ub.as_entire_binding() });
            }
            self.device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("held_bg"), layout, entries: &entries })
        };
        let (last, new) = (&held.all[self.held_i], &held.all[1 - self.held_i]);
        if goes_on {
            let bg = bind(&self.held_bgls[0], &[(9, &last[0]), (10, &last[1])], true);
            let ops = wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store };
            let targets = held.fresh.each_ref().map(|t| {
                Some(wgpu::RenderPassColorAttachment { view: &t.view, depth_slice: None, resolve_target: None, ops })
            });
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hole_pass"),
                color_attachments: &targets,
                depth_stencil_attachment: None,
                timestamp_writes: self.pass_ts(),
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(hole);
            pass.set_bind_group(0, scene_bg, &[]);
            pass.set_bind_group(1, &bg, &[]);
            pass.draw(0..3, 0..1);
        }
        if let Some(ahead) = ahead {
            draw_fullscreen(encoder, ahead, &held.ahead.view, scene_bg, None, self.pass_ts());
        }
        let [fresh, fresh_sky] = &held.fresh;
        let whole = &held.whole[self.held_i];
        let bg = bind(&self.held_bgls[1], &[(9, &last[0]), (10, &last[1]), (11, fresh), (12, fresh_sky), (13, whole), (14, &held.ahead)], true);
        let depth = self.targets.depth_of(light.width, light.height).expect("scene depth");
        let shut = self.shut(encoder, cabin, true, depth);
        draw_scene(
            encoder,
            &[],
            (half, scene_bg, Some(&bg)),
            &[&light.view, &new[1].view, &new[0].view],
            (depth, shut),
            self.pass_ts(),
        );
        [
            bind(&self.fill_bgl, &[(4, light), (5, &new[1])], false),
            bind(&self.held_bgls[2], &[(9, &new[0]), (10, &new[1]), (13, whole), (14, &held.ahead)], true),
        ]
    }

    /// The pipeline that redraws the edge of the shadow in this view, once
    /// compiled. It is asked for here.
    fn ring_for(&self, state: &RenderState) -> Option<[&wgpu::RenderPipeline; 2]> {
        if !self.ring || !state.lensing || state.compare || state.worm > 0 {
            return None;
        }
        let wanted = self.wanted_scene(state);
        let ring = &self.p_rings[RING_SCENES.iter().position(|(s, ..)| *s == wanted)?];
        if !self.background {
            return Some([ring.get(), self.p_ring_over.get()]);
        }
        self.p_ring_over.start(&self.device);
        ring.start(&self.device);
        Some([ring.ready()?, self.p_ring_over.ready()?])
    }

    /// Whether the ring of this view has just been compiled, or left, or its
    /// ship or the pillars of its sky compiled. The host then starts a new accumulation: a still image
    /// would stay without them.
    pub fn late_arrived(&mut self, state: &RenderState) -> bool {
        let drawn = self.ring_for(state).is_some();
        let ring = std::mem::replace(&mut self.ring_drawn, drawn) != drawn;
        let drawn = self.glow_for(state).is_some();
        let ring = ring | (std::mem::replace(&mut self.glow_drawn, drawn) != drawn);
        let drawn = self.pillars_for(state);
        let ring = ring | (std::mem::replace(&mut self.pillars_drawn, drawn) != drawn);
        let wanted = self.ship && state.ship.is_some();
        let snows = self.wants_snow(state);
        let missed = (wanted
            && (self.ship_for(state).is_none()
                || (state.ring_ship.is_some() && self.hull_ready().is_none())
                || (self.wants_air(state) && self.air_for(state).is_none())))
            || (snows && self.snow_for(state).is_none());
        let wanted = wanted || snows;
        ring | (std::mem::replace(&mut self.ship_missed, missed) && wanted && !missed)
    }

    /// What draws the ship of this view, once compiled. It is asked for here.
    fn ship_for(&self, state: &RenderState) -> Option<&wgpu::RenderPipeline> {
        let ship = state.ship.as_ref().filter(|_| self.ship)?;
        let blind = self.p_blind.each_ref().map(|p| self.once_ready(p).is_some());
        let drawn = if ship.inside { self.once_ready(&self.p_cabin) } else { self.hull_ready().map(|([_, hull], _)| hull) };
        drawn.filter(|_| blind == [true; 3])
    }

    /// What clears the way to the ship, draws its hull, then its edges.
    fn hull_ready(&self) -> Option<HullPipelines<'_>> {
        let [clear, hull] = [3, 0].map(|i| self.once_ready(&self.p_ship[i]));
        let [corners, find, edge] = self.ship_edges.pipelines.each_ref().map(|p| self.once_ready(p));
        Some(([clear?, hull?], [corners?, find?, edge?]))
    }

    /// Draws that hull alone in `target`: the ship of this uniform, but for what
    /// these walls hide. Returns what lays it over the picture.
    fn draw_hull(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        ([clear, hull], edges): HullPipelines<'_>,
        target: &Tex2D,
        scene_bg: &wgpu::BindGroup,
        (ship, walls): (&wgpu::Buffer, &Tex2D),
    ) -> wgpu::BindGroup {
        let cleared = self.targets.cleared.as_ref().expect("targets of the ship");
        let own = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("ship_clear_bg"),
            layout: &self.ship_bgl,
            entries: &[wgpu::BindGroupEntry { binding: 8, resource: ship.as_entire_binding() }],
        });
        {
            let ops = wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store };
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("ship_clear_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &cleared.view, depth_slice: None, resolve_target: None, ops })],
                depth_stencil_attachment: None,
                timestamp_writes: self.pass_ts(),
                occlusion_query_set: None,
                multiview_mask: None,
            });
            let [w, h] = [target.width, target.height].map(|n| n as f32 / SHIP_BLOCK as f32);
            pass.set_viewport(0.0, 0.0, w, h, 0.0, 1.0);
            pass.set_pipeline(clear);
            pass.set_bind_group(0, scene_bg, &[]);
            pass.set_bind_group(1, &own, &[]);
            pass.draw(0..4, 0..1);
        }
        let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hull_bg"),
            layout: &self.hull_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 8, resource: ship.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 11, resource: wgpu::BindingResource::TextureView(&walls.view) },
                wgpu::BindGroupEntry { binding: 12, resource: wgpu::BindingResource::TextureView(&cleared.view) },
            ],
        });
        let [far, _] = self.targets.air.as_ref().expect("targets of the ship");
        let mut pass = over_pass(encoder, "ship_pass", &target.view, Some(&far.view), self.pass_ts());
        pass.set_bind_group(0, scene_bg, &[]);
        pass.set_bind_group(1, &bg, &[]);
        pass.set_pipeline(hull);
        pass.draw(0..4, 0..1);
        drop(pass);
        self.draw_edges(encoder, edges, target, scene_bg, (ship, far, cleared));
        self.bind_front(target)
    }

    /// Lists the pixels that hull left out, then computes them.
    fn draw_edges(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        [corners_of, find_them, edge]: [&wgpu::ComputePipeline; 3],
        target: &Tex2D,
        scene_bg: &wgpu::BindGroup,
        (ship, far, cleared): (&wgpu::Buffer, &Tex2D, &Tex2D),
    ) {
        let ShipEdges { find_bgl, edge_bgl, .. } = &self.ship_edges;
        let [list, groups, corners] = self.targets.edges.as_ref().expect("targets of the ship");
        fn view(binding: u32, tex: &Tex2D) -> wgpu::BindGroupEntry<'_> {
            wgpu::BindGroupEntry { binding, resource: wgpu::BindingResource::TextureView(&tex.view) }
        }
        fn buffer(binding: u32, buffer: &wgpu::Buffer) -> wgpu::BindGroupEntry<'_> {
            wgpu::BindGroupEntry { binding, resource: buffer.as_entire_binding() }
        }
        let find = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("edge_find_bg"),
            layout: find_bgl,
            entries: &[buffer(8, ship), buffer(13, list), buffer(14, groups), view(18, far), buffer(19, corners)],
        });
        let draw = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("edge_bg"),
            layout: edge_bgl,
            entries: &[buffer(8, ship), view(12, cleared), buffer(15, list), view(16, target), view(17, far), buffer(20, corners)],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("ship_edge_pass"), timestamp_writes: self.compute_ts() });
        pass.set_bind_group(0, scene_bg, &[]);
        pass.set_bind_group(1, &find, &[]);
        pass.set_pipeline(corners_of);
        pass.dispatch_workgroups(1, 1, 1);
        pass.set_pipeline(find_them);
        pass.dispatch_workgroups(target.width.div_ceil(8), target.height.div_ceil(8), 1);
        pass.set_bind_group(1, &draw, &[]);
        pass.set_pipeline(edge);
        pass.dispatch_workgroups_indirect(groups, 0);
    }

    /// What stands in front of the scene, for the pipelines of blind.wgsl.
    fn bind_front(&self, front: &Tex2D) -> wgpu::BindGroup {
        let entry = |binding, resource| wgpu::BindGroupEntry { binding, resource };
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("blind_bg"),
            layout: &self.blind_bgl,
            entries: &[
                entry(0, wgpu::BindingResource::TextureView(&front.view)),
                entry(1, wgpu::BindingResource::Sampler(&self.samp_clamp)),
            ],
        })
    }

    /// Lays it over `target`.
    fn lay(&self, encoder: &mut wgpu::CommandEncoder, target: &Tex2D, front: &wgpu::BindGroup) {
        let mut pass = over_pass(encoder, "ship_pass", &target.view, None, self.pass_ts());
        pass.set_pipeline(self.p_blind[0].get());
        pass.set_bind_group(0, front, &[]);
        pass.draw(0..3, 0..1);
    }

    /// Draws the ship or its cockpit on its own, at the size of the picture it goes
    /// over. Returns what lays it there and closes the scene behind it.
    fn draw_front(&self, encoder: &mut wgpu::CommandEncoder, state: &RenderState, scene_bg: &wgpu::BindGroup) -> Option<wgpu::BindGroup> {
        let ship = state.ship.as_ref()?;
        let pipeline = self.ship_for(state)?;
        self.queue.write_buffer(&self.ship_ub, 0, bytemuck::bytes_of(&ShipUniform::from(ship)));
        let cabin = self.targets.front.as_ref().expect("target of the ship");
        if !ship.inside {
            return Some(self.draw_hull(encoder, self.hull_ready()?, cabin, scene_bg, (&self.ship_ub, &self.no_walls)));
        }
        let ops = wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("cabin_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &cabin.view, depth_slice: None, resolve_target: None, ops })],
            depth_stencil_attachment: None,
            timestamp_writes: self.pass_ts(),
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, scene_bg, &[]);
        pass.set_bind_group(1, &self.ship_bg, &[]);
        pass.draw(0..4, 0..1);
        drop(pass);
        Some(self.bind_front(cabin))
    }

    /// Closes in the `depth` buffer of a scene pass, whole or half size, what the
    /// cockpit or the hull hides. The pass then starts from it.
    fn shut(&self, encoder: &mut wgpu::CommandEncoder, cabin: Option<&wgpu::BindGroup>, half: bool, depth: &wgpu::TextureView) -> bool {
        let Some(cabin) = cabin.filter(|_| self.blind) else { return false };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("shut_pass"),
            color_attachments: &[],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: depth,
                depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                stencil_ops: None,
            }),
            timestamp_writes: self.pass_ts(),
            occlusion_query_set: None,
            multiview_mask: None,
        });
        let size = depth.texture().size();
        pass.set_viewport(0.0, 0.0, size.width as f32, size.height as f32, 0.0, 0.0);
        pass.set_pipeline(self.p_blind[1 + usize::from(half)].get());
        pass.set_bind_group(0, cabin, &[]);
        pass.draw(0..3, 0..1);
        true
    }

    /// The same for the air around it, which only Cinema shows: air and dust.
    fn air_for(&self, state: &RenderState) -> Option<[&wgpu::RenderPipeline; 2]> {
        if !self.wants_air(state) {
            return None;
        }
        let [air, dust] = [1, 2].map(|i| self.once_ready(&self.p_ship[i]));
        Some([air?, dust?])
    }

    fn wants_air(&self, state: &RenderState) -> bool {
        self.ship && self.air && state.ship.is_some_and(|s| !s.inside) && state.style != ImageStyle::Physics
    }

    /// Snow flies by low over the frozen planet, and sand over the desert, in Cinema.
    fn wants_snow(&self, state: &RenderState) -> bool {
        self.air
            && state.planet
            && state.world != World::Ocean
            && state.style != ImageStyle::Physics
            && state.over.is_some_and(|[.., altitude]| altitude < SNOW_HIGH)
    }

    fn snow_for(&self, state: &RenderState) -> Option<&wgpu::RenderPipeline> {
        self.wants_snow(state).then(|| self.once_ready(&self.p_snow)).flatten()
    }

    fn once_ready<'a, P: Pipeline>(&self, pipeline: &'a LazyPipeline<P>) -> Option<&'a P> {
        if !self.background {
            return Some(pipeline.get());
        }
        pipeline.start(&self.device);
        pipeline.ready()
    }

    /// Lays what stands apart from the scene over `target`: ring, snow, then the
    /// ship or the cockpit drawn before it (`front`), and the air around the ship.
    fn draw_over(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        state: &RenderState,
        target: &Tex2D,
        scene_bg: &wgpu::BindGroup,
        front: Option<&wgpu::BindGroup>,
    ) {
        if let Some(ring) = self.ring_for(state) {
            self.draw_ring(encoder, ring, target, scene_bg);
        }
        if let Some(snow) = self.snow_for(state) {
            let mut pass = over_pass(encoder, "snow_pass", &target.view, None, self.pass_ts());
            pass.set_pipeline(snow);
            pass.set_bind_group(0, scene_bg, &[]);
            pass.draw(0..4, 0..FLAKES);
        }
        let Some(front) = front else { return };
        if let (Some(ship), Some(hull)) = (&state.ring_ship, self.hull_ready()) {
            self.queue.write_buffer(&self.ring_ship_ub, 0, bytemuck::bytes_of(&ShipUniform::from(ship)));
            let walls = self.targets.front.as_ref().filter(|_| self.blind).unwrap_or(&self.no_walls);
            // Aboard there is no air to draw, whose target serves.
            let [_, alone] = self.targets.air.as_ref().expect("targets of the ship");
            let ring = self.draw_hull(encoder, hull, alone, scene_bg, (&self.ring_ship_ub, walls));
            self.lay(encoder, target, &ring);
        }
        self.lay(encoder, target, front);
        let [hull, behind] = match &self.targets.air {
            Some(air) if state.ship.is_some_and(|s| !s.inside) => air,
            _ => return,
        };
        let Some([air, dust]) = self.air_for(state) else { return };
        encoder.copy_texture_to_texture(target._tex.as_image_copy(), behind._tex.as_image_copy(), target._tex.size());
        let view = |binding, view| wgpu::BindGroupEntry { binding, resource: wgpu::BindingResource::TextureView(view) };
        let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("air_bg"),
            layout: &self.air_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 8, resource: self.ship_ub.as_entire_binding() },
                view(9, &hull.view),
                view(10, &behind.view),
            ],
        });
        let mut pass = over_pass(encoder, "air_pass", &target.view, None, self.pass_ts());
        pass.set_bind_group(0, scene_bg, &[]);
        pass.set_bind_group(1, &bg, &[]);
        pass.set_pipeline(air);
        pass.draw(0..AIR_VERTICES, 0..1);
        pass.set_pipeline(dust);
        pass.draw(0..4, 0..DUST);
    }

    /// Whether what flies in the air is drawn: around the ship (`fsAir`, `fsDust`),
    /// and the snow of the frozen planet (`fsFlake`); on by default.
    pub fn set_air(&mut self, on: bool) {
        self.air = on;
    }

    /// Whether the scene leaves out what the ship or its cockpit hides; on by default. Tests
    /// compare with all of it.
    pub fn set_blind(&mut self, on: bool) {
        self.blind = on;
    }

    /// Whether the ship is drawn where the view has one; on by default.
    pub fn set_ship(&mut self, on: bool) {
        self.ship = on;
    }

    /// Unrolls the edge of the shadow, then lays it over what `target` holds.
    fn draw_ring(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        [trace, over]: [&wgpu::RenderPipeline; 2],
        target: &Tex2D,
        scene_bg: &wgpu::BindGroup,
    ) {
        {
            // `ringColumns` of scene.wgsl.
            let columns = (64 * (target.height * 512).div_ceil(46080)).clamp(128, RING_SIZE[0]);
            let mut pass = over_pass(encoder, "ring_trace_pass", &self.ring_tex.view, None, self.pass_ts());
            pass.set_viewport(0.0, 0.0, columns as f32, RING_SIZE[1] as f32, 0.0, 1.0);
            pass.set_pipeline(trace);
            pass.set_bind_group(0, scene_bg, &[]);
            pass.draw(0..3, 0..1);
        }
        let mut pass = over_pass(encoder, "ring_pass", &target.view, None, self.pass_ts());
        pass.set_pipeline(over);
        pass.set_bind_group(0, scene_bg, &[]);
        pass.set_bind_group(1, &self.ring_bg, &[]);
        pass.draw(0..3, 0..1);
    }

    /// Whether the edge of the shadow is redrawn (`fsRing`); on by default.
    pub fn set_ring(&mut self, on: bool) {
        self.ring = on;
    }

    /// Whether near views are traced at two scales; on by default.
    pub fn set_two_scales(&mut self, on: bool) {
        self.two_scales = on;
    }

    /// How many pictures in a row took the hole behind a planet from the one before.
    pub fn held_run(&self) -> u32 {
        self.held_run
    }

    /// Whether views among the gas take the film's glare; on by default.
    pub fn set_film_look(&mut self, on: bool) {
        self.film_look = on;
    }

    /// How much of the film's glare and highlights the image takes, 2 more on
    /// an overexposed film (final.wgsl).
    fn film_of(&self, state: &RenderState) -> f32 {
        let glare = if state.planet || !self.film_look { 0.0 } else { state.gas_depth() };
        if state.film_burn { 2.0 + glare } else { glare }
    }

    fn select_scene_pipeline(&self, state: &RenderState) -> &wgpu::RenderPipeline {
        if let Some([whole, _]) = self.glow_for(state) {
            return whole;
        }
        let wanted = self.wanted_scene(state);
        self.background
            .then(|| self.ready_scene(wanted))
            .flatten()
            .unwrap_or_else(|| self.p_scenes[wanted as usize].get())
    }

    /// Encodes and submits one full frame into `output_view` (dimensions `out_w × out_h`).
    /// Returns whether the geodesic ray cache was used for this frame.
    pub fn render_to_view(
        &mut self,
        output_view: &wgpu::TextureView,
        out_w: u32,
        out_h: u32,
        state: &RenderState,
    ) -> bool {
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("gargantua_frame"),
            });
        let tag = self.timed_frame.take();
        if let Some(tag) = tag {
            if let Some(t) = self.ts_timer.as_mut() {
                t.begin(tag);
            }
            #[cfg(not(target_family = "wasm"))]
            if let Some(t) = self.done_timer.as_mut() {
                t.begin(tag);
            }
        }
        let builds = self.ray_cache.builds;
        self.frame_reused = false;
        let used_cache =
            self.encode_frame_inner(&mut encoder, output_view, out_w, out_h, state, true);
        // As in index.html: a converged image or a cache build says nothing of the frame cost.
        let keep = !self.frame_reused && self.ray_cache.builds == builds;
        if let Some(t) = self.ts_timer.as_mut() {
            t.finish(&mut encoder, keep);
        }
        #[cfg(not(target_family = "wasm"))]
        let done_tag = self.done_timer.as_mut().and_then(|t| t.finish(keep));
        self.queue.submit(std::iter::once(encoder.finish()));
        if self.background {
            self.warm_up(state);
        }
        // The GPU starts once submit returns: its CPU cost is not the frame's.
        #[cfg(not(target_family = "wasm"))]
        let start = std::time::Instant::now();
        if let Some(t) = self.ts_timer.as_mut() {
            t.after_submit();
        }
        #[cfg(not(target_family = "wasm"))]
        if let (Some(t), Some(tag)) = (self.done_timer.as_ref(), done_tag) {
            t.submitted(&self.queue, start, tag);
        }
        if self.ray_cache.probe_needs_map {
            self.ray_cache.probe_needs_map = false;
            if let Some(buf) = self.ray_cache.probe_buf.as_ref() {
                let ready = Arc::clone(&self.ray_cache.probe_ready);
                let ok = Arc::clone(&self.ray_cache.probe_ok);
                buf.slice(..).map_async(wgpu::MapMode::Read, move |res| {
                    ok.store(res.is_ok(), Ordering::Release);
                    ready.store(true, Ordering::Release);
                });
            }
        }
        used_cache
    }

    /// Encodes all render passes into `encoder` without submitting.
    pub fn encode_frame(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        output_view: &wgpu::TextureView,
        out_w: u32,
        out_h: u32,
        state: &RenderState,
    ) -> bool {
        self.encode_frame_inner(encoder, output_view, out_w, out_h, state, false)
    }

    fn encode_frame_inner(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        output_view: &wgpu::TextureView,
        out_w: u32,
        out_h: u32,
        state: &RenderState,
        allow_probe: bool,
    ) -> bool {
        self.sync_pillars(state);
        self.ray_cache.update_motion(state.moving, state.frame_now_ms);

        if state.reuse_scene
            && self.scene_held
            && self.held_bloom == state.bloom_on
            && self.held_veil == (self.film_of(state) > 0.0)
            && self.held_ana == state.ana
        {
            self.frame_reused = true;
            self.encode_final(encoder, output_view, self.accum_i, state);
            return false;
        }

        let sc_w = self.targets.scene.width;
        let sc_h = self.targets.scene.height;

        let reduced_dims = if state.moving && !state.use_cache {
            self.targets.ensure_motion(&self.device, state.motion_scale)
        } else {
            None
        };
        let reduced = reduced_dims.is_some();

        let mut w = state.history_weight;
        let mut use_history = state.sample_count > 1;
        if state.moving {
            if reduced {
                let mut pose = [0.0_f32; 13];
                pose[0..3].copy_from_slice(&state.cam_pos);
                pose[3..12].copy_from_slice(&state.cam_rot);
                pose[12] = state.focal;
                self.motion_pose = Some(pose);
                self.transition_ms = 225.0;
            } else {
                self.motion_pose = None;
                self.transition_ms = 0.0;
            }
        } else if self.transition_ms > 0.0 {
            let mut pose = [0.0_f32; 13];
            pose[0..3].copy_from_slice(&state.cam_pos);
            pose[3..12].copy_from_slice(&state.cam_rot);
            pose[12] = state.focal;
            if self.motion_pose.as_ref() == Some(&pose) {
                let elapsed = state.frame_delta_ms.max(1.0);
                self.transition_ms -= elapsed;
                w = (-elapsed / 45.0).exp();
                use_history = true;
            } else {
                self.transition_ms = 0.0;
            }
            if self.transition_ms <= 0.0 {
                self.motion_pose = None;
            }
        }

        let dest_i = if use_history { 1 - self.accum_i } else { 0 };
        let (color_w, color_h) = reduced_dims.unwrap_or((sc_w, sc_h));
        let diff_w = if self.sky_of(state) == 2 { PillarCopy::SIZE } else { self.diff_tex.as_ref().map(|(_, _, w)| *w).unwrap_or(1) };
        let point_ready = self.grid_tex.is_some();

        let ub = SceneUniform::from_state(
            state,
            color_w,
            color_h,
            self.table_ready,
            point_ready,
            diff_w,
        );

        let can_cache = state.use_cache
            // The cache keeps one midplane sample a layer, not a volume.
            && !state.near_disk()
            && !state.sun
            && !state.nebula
            && !state.jets
            && !state.bundles
            && !state.probe
            && !self.erupts(state)
            && self.ray_cache.supported();
        let used_cache = if can_cache {
            let mut ub = ub;
            ub.jitter_pad[0] = 0.0;
            ub.jitter_pad[1] = 0.0;
            self.queue.write_buffer(&self.scene_ub, 0, bytemuck::bytes_of(&ub));
            self.encode_ray_cache(encoder, state, use_history, dest_i, allow_probe)
        } else {
            false
        };

        if !used_cache {
            self.queue.write_buffer(&self.scene_ub, 0, bytemuck::bytes_of(&ub));
            // Asked once: a pipeline that arrives while this picture is encoded
            // waits for the next one, which has its targets.
            let two_scales = self.two_scales_for(state).is_some();
            let holds = two_scales && self.hold_for(state).is_some();
            if two_scales {
                let (w, h) = self.targets.ensure_half(&self.device, color_w, color_h);
                self.targets.ensure_depth(&self.device, w, h);
            }
            let mut goes_on = false;
            if holds {
                if self.targets.ensure_held(&self.device, color_w, color_h) {
                    self.held_eye = None;
                }
                let eye = hold::Eye::from(state);
                let held = hold::held(self.held_eye.as_ref(), &eye, self.held_turn);
                goes_on = held[0][3] > 0.0;
                self.queue.write_buffer(&self.held_ub, 0, bytemuck::bytes_of(&held));
                self.held_eye = Some(eye);
                self.held_turn = self.held_turn.wrapping_add(1);
            } else {
                self.held_eye = None;
            }
            self.held_run = if goes_on { self.held_run + 1 } else { 0 };
            if !state.sun && !state.nebula {
                self.targets.ensure_depth(&self.device, color_w, color_h);
            }
            if state.ship.is_some() {
                self.targets.ensure_front(&self.device, color_w, color_h);
            }
            if state.ring_ship.is_some() || state.ship.is_some_and(|s| !s.inside) {
                self.targets.ensure_air(&self.device, color_w, color_h);
            }
            let scene_bg = self.scene_bgs[self.sky_of(state)]
                .as_ref()
                .expect("scene bind group initialized");
            let target = if reduced {
                self.targets.motion.as_ref().unwrap()
            } else if use_history {
                &self.targets.scene
            } else {
                &self.targets.accum[dest_i]
            };
            let target_view = &target.view;
            if state.nebula {
                self.nebula.draw_matter((&self.device, &self.queue), encoder, target_view, &ub, self.pass_ts());
            } else if state.sun {
                let pipeline = self.select_scene_pipeline(state);
                // The Sun's H-alpha atmosphere (Cinema) is blended in the same pass.
                let above = state.style != ImageStyle::Physics;
                let then = above.then(|| self.p_scenes[Scene::SunAbove as usize].get());
                draw_fullscreen_then(encoder, pipeline, then, target_view, scene_bg, self.pass_ts());
            } else {
                let pipeline = self.select_scene_pipeline(state);
                let front = self.draw_front(encoder, state, scene_bg);
                // The ship is small over a planet, and moves over what the pictures hold.
                let cabin = front.as_ref().filter(|_| !state.planet || state.ship.is_some_and(|s| s.inside));
                let depth = |w, h| self.targets.depth_of(w, h).expect("scene depth");
                let two_scales = two_scales.then(|| self.two_scales_for(state)).flatten();
                let held = holds.then(|| self.hold_for(state)).flatten().map(|(ahead, [hole, half, fill, sort, known, whole])| {
                    ([fill, sort, known, whole], self.draw_held(encoder, ahead, [hole, half], scene_bg, goes_on, cabin))
                });
                let fill = two_scales.map(|(first, fill)| {
                    if let Some(([fill, ..], [bg, _])) = &held {
                        return (*fill, bg.clone());
                    }
                    let [light, sky] = self.targets.half.as_ref().expect("half targets");
                    let depth = depth(light.width, light.height);
                    let shut = self.shut(encoder, cabin, true, depth);
                    draw_scene(encoder, &[], (first, scene_bg, None), &[&light.view, &sky.view], (depth, shut), self.pass_ts());
                    let read = |binding, view| wgpu::BindGroupEntry {
                        binding,
                        resource: wgpu::BindingResource::TextureView(view),
                    };
                    let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("fill_bg"),
                        layout: &self.fill_bgl,
                        entries: &[read(4, &light.view), read(5, &sky.view)],
                    });
                    (fill, bg)
                });
                let mut before: Vec<_> = fill.iter().map(|(p, bg)| (*p, bg, 0.0)).collect();
                if let Some(([_, sort, known, _], [_, bg])) = &held {
                    before.extend([(*sort, bg, KNOWN), (*known, bg, KNOWN)]);
                }
                let depth = depth(color_w, color_h);
                let scene = match &held {
                    Some(([.., whole], [_, bg])) => (*whole, scene_bg, Some(bg)),
                    None => (pipeline, scene_bg, None),
                };
                let mut views = vec![target_view];
                if held.is_some() {
                    views.push(&self.targets.held.as_ref().expect("held targets").whole[1 - self.held_i].view);
                }
                let shut = self.shut(encoder, cabin, false, depth);
                draw_scene(encoder, &before, scene, &views, (depth, shut), self.pass_ts());
                self.draw_over(encoder, state, target, scene_bg, front.as_ref());
                if held.is_some() {
                    self.held_i = 1 - self.held_i;
                }
            }

            if reduced {
                let src_view = &self.targets.motion.as_ref().unwrap().view;
                let dst_view = if use_history {
                    &self.targets.scene.view
                } else {
                    &self.targets.accum[dest_i].view
                };
                let up_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("upscale_bg"),
                    layout: &self.p_upscale.get_bind_group_layout(0),
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(src_view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                        },
                    ],
                });
                draw_fullscreen(encoder, &self.p_upscale, dst_view, &up_bg, None, self.pass_ts());
            }
            if state.nebula {
                let over = if use_history { &self.targets.scene } else { &self.targets.accum[dest_i] };
                let size = [over.width, over.height];
                self.nebula.draw_stars(&self.queue, encoder, &over.view, size, &ub, state.stars, self.pass_ts());
            }
        }

        if use_history {
            self.queue
                .write_buffer(&self.w_ub, 0, bytemuck::bytes_of(&Vec4Uniform([w, 0.0, 0.0, 0.0])));
            let accum_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("accum_bg"),
                layout: &self.p_accum.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(
                            &self.targets.accum[self.accum_i].view,
                        ),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&self.targets.scene.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: self.w_ub.as_entire_binding(),
                    },
                ],
            });
            draw_fullscreen(
                encoder,
                &self.p_accum,
                &self.targets.accum[dest_i].view,
                &accum_bg,
                None,
                self.pass_ts(),
            );
        }
        self.accum_i = dest_i;

        if state.bloom_on {
            let aspect = (out_w.max(1) as f32) / (out_h.max(1) as f32);
            let film = self.film_of(state) > 0.0;
            self.encode_bloom(encoder, self.accum_i, aspect, state.ana, film);
        }

        self.scene_held = true;
        self.held_bloom = state.bloom_on;
        self.held_veil = self.film_of(state) > 0.0;
        self.held_ana = state.ana;
        self.encode_final(encoder, output_view, self.accum_i, state);
        used_cache
    }

    fn encode_ray_cache(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        state: &RenderState,
        use_history: bool,
        dest_i: usize,
        allow_probe: bool,
    ) -> bool {
        let sc_w = self.targets.scene.width;
        let sc_h = self.targets.scene.height;
        let small = state.quality == QualityPreset::Low
            || (sc_w as usize * sc_h as usize * 64) > RAY_CACHE_BUDGET_BYTES;
        let pipes = &self.ray_cache.pipelines;
        let layout = if self.ray_cache.preference == CachePreference::Storage {
            CacheLayout::Storage
        } else if small && !state.kerr && !state.compare && state.style == ImageStyle::Physics && pipes.compact.is_some() {
            CacheLayout::Compact
        } else if pipes.full.is_some() {
            CacheLayout::Full
        } else {
            CacheLayout::Storage
        };
        let Some(variant) = pipes.get(layout) else {
            return false;
        };
        if self.background {
            variant.trace.start(&self.device);
            variant.shade.start(&self.device);
            if variant.trace.ready().is_none() || variant.shade.ready().is_none() {
                return false;
            }
        }
        let count = variant.count;
        let pixels = sc_w as u64 * sc_h as u64;
        if layout == CacheLayout::Storage {
            let limits = self.device.limits();
            let bytes = pixels * 16;
            if bytes > limits.max_storage_buffer_binding_size || bytes > limits.max_buffer_size {
                return false;
            }
        }

        let need_alloc = self.ray_cache.active != Some(layout)
            || self.ray_cache.texs.len() != count
            || self
                .ray_cache
                .texs
                .first()
                .is_none_or(|t| t.width != sc_w || t.height != sc_h);
        if need_alloc {
            self.ray_cache.release();
            self.ray_cache.active = Some(layout);
            self.ray_cache.texs = (0..count)
                .map(|i| {
                    Tex2D::new(
                        &self.device,
                        &format!("rc_tex_{i}"),
                        sc_w,
                        sc_h,
                        wgpu::TextureFormat::Rgba32Uint,
                    )
                })
                .collect();
            let variant = self.ray_cache.pipelines.get(layout).unwrap();
            let entries: Vec<wgpu::BindGroupEntry<'_>> = self
                .ray_cache
                .texs
                .iter()
                .enumerate()
                .map(|(i, t)| wgpu::BindGroupEntry {
                    binding: i as u32,
                    resource: wgpu::BindingResource::TextureView(&t.view),
                })
                .collect();
            self.ray_cache.shade_tex_bg = Some(self.device.create_bind_group(
                &wgpu::BindGroupDescriptor {
                    label: Some("rc_shade_tex_bg"),
                    layout: &variant.shade_tex_bgl,
                    entries: &entries,
                },
            ));
            if let (Some(write_bgl), Some(read_bgl)) = (
                variant.store_write_bgl.as_ref(),
                variant.store_read_bgl.as_ref(),
            ) {
                let bufs: Vec<wgpu::Buffer> = (1..=3)
                    .map(|i| {
                        self.device.create_buffer(&wgpu::BufferDescriptor {
                            label: Some(&format!("rc_store_{i}")),
                            size: pixels * 16,
                            usage: wgpu::BufferUsages::STORAGE,
                            mapped_at_creation: false,
                        })
                    })
                    .collect();
                let write_entries: Vec<wgpu::BindGroupEntry<'_>> = bufs
                    .iter()
                    .enumerate()
                    .map(|(i, b)| wgpu::BindGroupEntry {
                        binding: i as u32,
                        resource: b.as_entire_binding(),
                    })
                    .collect();
                let read_entries: Vec<wgpu::BindGroupEntry<'_>> = bufs
                    .iter()
                    .enumerate()
                    .map(|(i, b)| wgpu::BindGroupEntry {
                        binding: (i + 3) as u32,
                        resource: b.as_entire_binding(),
                    })
                    .collect();
                self.ray_cache.store_write_bg = Some(self.device.create_bind_group(
                    &wgpu::BindGroupDescriptor {
                        label: Some("rc_store_write_bg"),
                        layout: write_bgl,
                        entries: &write_entries,
                    },
                ));
                self.ray_cache.store_read_bg = Some(self.device.create_bind_group(
                    &wgpu::BindGroupDescriptor {
                        label: Some("rc_store_read_bg"),
                        layout: read_bgl,
                        entries: &read_entries,
                    },
                ));
                self.ray_cache.bufs = bufs;
            }
        }

        let key = RayCacheKey::from_state(state, self.table_ready);
        let variant = self.ray_cache.pipelines.get(layout).unwrap();

        if self.ray_cache.key.as_ref() != Some(&key) {
            let scene_bg = self.scene_bgs[self.sky_of(state)]
                .as_ref()
                .expect("scene bind group initialized");
            let attachments: Vec<Option<wgpu::RenderPassColorAttachment<'_>>> = self
                .ray_cache
                .texs
                .iter()
                .map(|t| {
                    Some(wgpu::RenderPassColorAttachment {
                        view: &t.view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })
                })
                .collect();
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("ray_cache_trace"),
                color_attachments: &attachments,
                depth_stencil_attachment: None,
                timestamp_writes: self.pass_ts(),
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(variant.trace.get());
            pass.set_bind_group(0, scene_bg, &[]);
            if let Some(store_bg) = self.ray_cache.store_write_bg.as_ref() {
                pass.set_bind_group(1, &self.ray_cache.empty_bg, &[]);
                pass.set_bind_group(2, store_bg, &[]);
            }
            pass.draw(0..3, 0..1);
            drop(pass);
            self.ray_cache.key = Some(key);
            self.ray_cache.builds += 1;
        }

        if state.ship.is_some() {
            self.targets.ensure_front(&self.device, sc_w, sc_h);
        }
        if state.ring_ship.is_some() || state.ship.is_some_and(|s| !s.inside) {
            self.targets.ensure_air(&self.device, sc_w, sc_h);
            self.targets.ensure_depth(&self.device, sc_w, sc_h);
        }
        let dst_tex = if use_history {
            &self.targets.scene
        } else {
            &self.targets.accum[dest_i]
        };
        let shade_tex_bg = self.ray_cache.shade_tex_bg.as_ref().unwrap();
        draw_fullscreen_groups(
            encoder,
            variant.shade.get(),
            &dst_tex.view,
            &[
                Some(&self.ray_cache.shade_ub_bg),
                Some(shade_tex_bg),
                self.ray_cache.store_read_bg.as_ref(),
            ],
                self.pass_ts(),
        );
        self.ray_cache.shades += 1;
        let scene_bg = self.scene_bgs[self.sky_of(state)].as_ref().expect("scene bind group initialized");
        let front = self.draw_front(encoder, state, scene_bg);
        self.draw_over(encoder, state, dst_tex, scene_bg, front.as_ref());

        if allow_probe
            && !self.ray_cache.probe_verified
            && self.ray_cache.probe_buf.is_none()
            && state.lensing
            && !state.compare
            && sc_w >= 8
            && sc_h >= 8
        {
            let r = (state.cam_pos[0] * state.cam_pos[0]
                + state.cam_pos[1] * state.cam_pos[1]
                + state.cam_pos[2] * state.cam_pos[2])
                .sqrt();
            let looking_at_bh = r > 1.5
                && (state.cam_pos[0] * state.cam_rot[6]
                    + state.cam_pos[1] * state.cam_rot[7]
                    + state.cam_pos[2] * state.cam_rot[8])
                    / r
                    > 0.75;
            if looking_at_bh {
                let bpr = (sc_w * 8).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
                let buf = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("rc_health_probe"),
                    size: bpr as u64,
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
                encoder.copy_texture_to_buffer(
                    wgpu::TexelCopyTextureInfo {
                        texture: &dst_tex._tex,
                        mip_level: 0,
                        origin: wgpu::Origin3d {
                            x: 0,
                            y: sc_h / 2,
                            z: 0,
                        },
                        aspect: wgpu::TextureAspect::All,
                    },
                    wgpu::TexelCopyBufferInfo {
                        buffer: &buf,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset: 0,
                            bytes_per_row: Some(bpr),
                            rows_per_image: Some(1),
                        },
                    },
                    wgpu::Extent3d {
                        width: sc_w,
                        height: 1,
                        depth_or_array_layers: 1,
                    },
                );
                self.ray_cache.probe_buf = Some(buf);
                self.ray_cache.probe_width = sc_w;
                self.ray_cache.probe_needs_map = true;
                self.ray_cache.probe_ready = Arc::new(AtomicBool::new(false));
                self.ray_cache.probe_ok = Arc::new(AtomicBool::new(false));
            }
        }
        true
    }

    fn encode_bloom(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        acc_i: usize,
        aspect: f32,
        ana: bool,
        veil: bool,
    ) {
        let acc = &self.targets.accum[acc_i];
        let sc_h = self.targets.scene.height;

        self.queue.write_buffer(
            &self.bright_ub,
            0,
            bytemuck::bytes_of(&Vec4Uniform([
                1.0 / acc.width as f32,
                1.0 / acc.height as f32,
                0.0,
                0.0,
            ])),
        );
        let bright_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("bright_bg"),
            layout: &self.p_bright.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&acc.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.bright_ub.as_entire_binding(),
                },
            ],
        });
        draw_fullscreen(encoder, &self.p_bright, &self.targets.bloom_a.view, &bright_bg, None, self.pass_ts());

        let filter_to = |encoder: &mut wgpu::CommandEncoder,
                         src: &wgpu::TextureView,
                         dst: &wgpu::TextureView,
                         fine: Option<&wgpu::TextureView>,
                         idx: usize,
                         radius: f32,
                         mix: f32| {
            self.queue.write_buffer(
                &self.bloom_ubs[idx],
                0,
                bytemuck::bytes_of(&Vec4Uniform([
                    radius / (540.0 * aspect),
                    radius / 540.0,
                    mix,
                    0.0,
                ])),
            );
            let pipe = if fine.is_some() { &self.p_up } else { &self.p_down };
            let mut entries = vec![
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(src),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.bloom_ubs[idx].as_entire_binding(),
                },
            ];
            if let Some(fine_v) = fine {
                entries.push(wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(fine_v),
                });
            }
            let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("bloom_bg"),
                layout: &pipe.get_bind_group_layout(0),
                entries: &entries,
            });
            draw_fullscreen(encoder, pipe, dst, &bg, None, self.pass_ts());
        };

        filter_to(encoder, &self.targets.bloom_a.view, &self.targets.down_q.view, None, 0, BLOOM_RADII[0], 1.0);
        filter_to(encoder, &self.targets.down_q.view, &self.targets.down_e.view, None, 1, BLOOM_RADII[1], 1.0);
        filter_to(encoder, &self.targets.down_e.view, &self.targets.down_s.view, None, 2, BLOOM_RADII[2], 1.0);
        filter_to(encoder, &self.targets.down_s.view, &self.targets.up_e.view, Some(&self.targets.down_e.view), 3, BLOOM_RADII[2], 1.0);
        filter_to(encoder, &self.targets.up_e.view, &self.targets.wide_b.view, Some(&self.targets.down_q.view), 4, BLOOM_RADII[1], bloom_filter_mix(sc_h, true));
        filter_to(encoder, &self.targets.down_q.view, &self.targets.bloom_b.view, Some(&self.targets.bloom_a.view), 5, BLOOM_RADII[0], bloom_filter_mix(sc_h, false));

        if veil {
            let [a, b] = &self.targets.veil;
            filter_to(encoder, &self.targets.down_s.view, &a.view, None, 6, VEIL_RADII[0], 1.0);
            filter_to(encoder, &a.view, &b.view, None, 7, VEIL_RADII[1], 1.0);
        }

        if ana {
            let [a, b] = &self.targets.streak;
            let (w, h) = STREAK_SIZE;
            let steps = [(&self.targets.bloom_a.view, &a.view), (&a.view, &b.view), (&b.view, &a.view)];
            for (i, (src, dst)) in steps.into_iter().enumerate() {
                self.queue.write_buffer(
                    &self.streak_ubs[i],
                    0,
                    bytemuck::bytes_of(&Vec4Uniform([i as f32, 1.0 / w as f32, 1.0 / h as f32, 0.0])),
                );
                let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("streak_bg"),
                    layout: &self.p_streak.get_bind_group_layout(0),
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(src),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: self.streak_ubs[i].as_entire_binding(),
                        },
                    ],
                });
                draw_fullscreen(encoder, &self.p_streak, dst, &bg, None, self.pass_ts());
            }
        }
    }

    fn encode_final(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        output_view: &wgpu::TextureView,
        acc_i: usize,
        state: &RenderState,
    ) {
        let bloom_gain = if state.bloom_on { state.bloom } else { 0.0 };
        // The Sun in Cinema takes AgX's Punchy look (final.wgsl).
        let punchy = state.sun && state.style == ImageStyle::Cinema;
        let mode_word = (state.hdr_mode as f32)
            + 4.0 * (state.tonemap.id() as f32)
            + if punchy { 16.0 } else { 0.0 }
            + 32.0 * (self.film_of(state) * 100.0).round();
        self.queue.write_buffer(
            &self.final_ub,
            0,
            bytemuck::bytes_of(&Vec4Uniform([state.expo, bloom_gain, state.t, mode_word])),
        );
        self.queue.write_buffer(
            &self.fx_ub,
            0,
            bytemuck::bytes_of(&Vec4Uniform([
                if state.ana { 1.0 } else { 0.0 },
                // At the nebula, its own tone curve instead (final.wgsl).
                if state.nebula {
                    -1.0
                } else if state.ghost {
                    1.0
                } else {
                    0.0
                },
                if state.ca { 1.0 } else { 0.0 },
                if state.vig { 1.0 } else { 0.0 },
            ])),
        );
        let bloom_view = if state.bloom_on {
            &self.targets.bloom_b.view
        } else {
            &self.black_tex.view
        };
        let wide_view = if state.bloom_on {
            &self.targets.wide_b.view
        } else {
            &self.black_tex.view
        };
        let veil_view = if state.bloom_on && self.film_of(state) > 0.0 {
            &self.targets.veil[1].view
        } else {
            &self.black_tex.view
        };
        let ana_view = if state.bloom_on && state.ana {
            &self.targets.streak[0].view
        } else {
            &self.black_tex.view
        };

        let bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("final_bg"),
            layout: &self.p_final.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&self.targets.accum[acc_i].view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(bloom_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(wide_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(ana_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(bloom_view),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::Sampler(&self.samp_clamp),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: self.final_ub.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: self.fx_ub.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(veil_view),
                },
            ],
        });
        draw_fullscreen(encoder, &self.p_final, output_view, &bg, None, self.pass_ts());
    }
}

fn draw_fullscreen(
    encoder: &mut wgpu::CommandEncoder,
    pipeline: &wgpu::RenderPipeline,
    target: &wgpu::TextureView,
    bg0: &wgpu::BindGroup,
    bg1: Option<&wgpu::BindGroup>,
    ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
) {
    draw_fullscreen_groups(encoder, pipeline, target, &[Some(bg0), bg1], ts);
}

/// The scene pass. What comes `before`, each at its depth, first closes the pixels
/// it can do without a ray. The depth buffer may hold what the cockpit has `shut`.
fn draw_scene(
    encoder: &mut wgpu::CommandEncoder,
    before: &[(&wgpu::RenderPipeline, &wgpu::BindGroup, f32)],
    scene: (&wgpu::RenderPipeline, &wgpu::BindGroup, Option<&wgpu::BindGroup>),
    targets: &[&wgpu::TextureView],
    (depth, shut): (&wgpu::TextureView, bool),
    ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
) {
    // A pixel left out met nothing, and leaves nothing to the next picture.
    let colors: Vec<_> = targets
        .iter()
        .enumerate()
        .map(|(i, &view)| {
            let none = wgpu::Color { a: if i == 0 { 0.0 } else { UNKNOWN }, ..wgpu::Color::TRANSPARENT };
            let ops = wgpu::Operations { load: wgpu::LoadOp::Clear(none), store: wgpu::StoreOp::Store };
            Some(wgpu::RenderPassColorAttachment { view, depth_slice: None, resolve_target: None, ops })
        })
        .collect();
    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("scene_pass"),
        color_attachments: &colors,
        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
            view: depth,
            depth_ops: Some(wgpu::Operations {
                load: if shut { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(1.0) },
                store: wgpu::StoreOp::Discard,
            }),
            stencil_ops: None,
        }),
        timestamp_writes: ts,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    pass.set_bind_group(0, scene.1, &[]);
    let size = targets[0].texture().size();
    let at = |pass: &mut wgpu::RenderPass<'_>, z| pass.set_viewport(0.0, 0.0, size.width as f32, size.height as f32, z, z);
    for (pipeline, own, z) in before {
        at(&mut pass, *z);
        pass.set_pipeline(pipeline);
        pass.set_bind_group(1, *own, &[]);
        pass.draw(0..3, 0..1);
    }
    at(&mut pass, LEFT);
    pass.set_pipeline(scene.0);
    if let Some(own) = scene.2 {
        pass.set_bind_group(1, own, &[]);
    }
    pass.draw(0..3, 0..1);
}

/// One full-screen pass drawing `pipeline`, then `then` blended over it.
fn draw_fullscreen_then(
    encoder: &mut wgpu::CommandEncoder,
    pipeline: &wgpu::RenderPipeline,
    then: Option<&wgpu::RenderPipeline>,
    target: &wgpu::TextureView,
    bg0: &wgpu::BindGroup,
    ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
) {
    let Some(then) = then else {
        return draw_fullscreen(encoder, pipeline, target, bg0, None, ts);
    };
    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("fullscreen_pass_then"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: target,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: ts,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    pass.set_bind_group(0, bg0, &[]);
    pass.set_pipeline(pipeline);
    pass.draw(0..3, 0..1);
    pass.set_pipeline(then);
    pass.draw(0..3, 0..1);
}

fn draw_fullscreen_groups(
    encoder: &mut wgpu::CommandEncoder,
    pipeline: &wgpu::RenderPipeline,
    target: &wgpu::TextureView,
    groups: &[Option<&wgpu::BindGroup>],
    ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
) {
    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("fullscreen_pass"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: target,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: ts,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    pass.set_pipeline(pipeline);
    for (i, bg) in groups.iter().enumerate() {
        if let Some(bg) = bg {
            pass.set_bind_group(i as u32, *bg, &[]);
        }
    }
    pass.draw(0..3, 0..1);
}

fn make_cube_tex(device: &wgpu::Device, label: &str, size: u32, mips: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: size.max(1),
            height: size.max(1),
            depth_or_array_layers: 6,
        },
        mip_level_count: mips.max(1),
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: HDR_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    })
}

fn write_cube_mips(queue: &wgpu::Queue, tex: &wgpu::Texture, levels: &[CubeMipLevel]) {
    for (i, lv) in levels.iter().enumerate() {
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: tex,
                mip_level: i as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&lv.data),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(lv.size * 8),
                rows_per_image: Some(lv.size),
            },
            wgpu::Extent3d {
                width: lv.size,
                height: lv.size,
                depth_or_array_layers: 6,
            },
        );
    }
}

fn make_grid_tex(device: &wgpu::Device, label: &str, n: u32, layers: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: n.max(1),
            height: n.max(1),
            depth_or_array_layers: layers.max(6),
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba32Uint,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

fn make_placeholder_table(
    device: &wgpu::Device,
    label: &str,
    channels: u32,
) -> (wgpu::Texture, wgpu::TextureView) {
    let format = if channels == 1 {
        wgpu::TextureFormat::R32Float
    } else {
        wgpu::TextureFormat::Rg32Float
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: 2,
            height: 2,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn upload_table_tex(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    label: &str,
    table: &Table2D,
) -> (wgpu::Texture, wgpu::TextureView) {
    let format = if table.channels == 1 {
        wgpu::TextureFormat::R32Float
    } else {
        wgpu::TextureFormat::Rg32Float
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: table.width,
            height: table.height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        bytemuck::cast_slice(&table.data),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(table.width * table.channels * 4),
            rows_per_image: Some(table.height),
        },
        wgpu::Extent3d {
            width: table.width,
            height: table.height,
            depth_or_array_layers: 1,
        },
    );
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

/// A pass that draws over what `target` holds; the ship also writes how far its
/// hull is, and marks its edges in a depth buffer.
fn over_pass<'a>(
    encoder: &'a mut wgpu::CommandEncoder,
    label: &str,
    target: &wgpu::TextureView,
    hull: Option<&wgpu::TextureView>,
    timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
) -> wgpu::RenderPass<'a> {
    let attach = |view, load| {
        let ops = wgpu::Operations { load, store: wgpu::StoreOp::Store };
        Some(wgpu::RenderPassColorAttachment { view, depth_slice: None, resolve_target: None, ops })
    };
    let first = if hull.is_some() { wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT) } else { wgpu::LoadOp::Load };
    let views = [attach(target, first), hull.and_then(|view| attach(view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT)))];
    encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &views[..1 + usize::from(hull.is_some())],
        depth_stencil_attachment: None,
        timestamp_writes,
        occlusion_query_set: None,
        multiview_mask: None,
    })
}

/// The vertices of the ship and of the air around it read the scene too, hence
/// the visibility of these entries.
pub(crate) fn bgl_uniform(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

pub(crate) fn bgl_sampler(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

pub(crate) fn bgl_tex_cube(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::Cube,
            multisampled: false,
        },
        count: None,
    }
}

pub(crate) fn bgl_tex_3d(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D3,
            multisampled: false,
        },
        count: None,
    }
}

/// Fills the volume noise of the planet and of the near disk (`fill`), or its
/// `cells` (noise.wgsl), on the GPU, once: 64 texels a side in half floats with four mips. Its 2 MB stay in
/// the texture caches, which decides the cost of a march.
pub(crate) fn bake_volume_noise(device: &wgpu::Device, queue: &wgpu::Queue, what: &str) -> wgpu::TextureView {
    const SIZE: u32 = 64;
    const MIPS: u32 = 4;
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("volume_noise"),
        size: wgpu::Extent3d { width: SIZE, height: SIZE, depth_or_array_layers: SIZE },
        mip_level_count: MIPS,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D3,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
        view_formats: &[],
    });
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("volume_noise"),
        source: wgpu::ShaderSource::Wgsl(WGSL_NOISE.into()),
    });
    let pipe = |entry: &str| {
        device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some(entry),
            layout: None,
            module: &module,
            entry_point: Some(entry),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        })
    };
    let (fill, halve) = (pipe(what), pipe("halve"));
    let level = |mip: u32| {
        tex.create_view(&wgpu::TextureViewDescriptor {
            base_mip_level: mip,
            mip_level_count: Some(1),
            ..Default::default()
        })
    };
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("volume_noise"),
    });
    for mip in 0..MIPS {
        let pipeline = if mip == 0 { &fill } else { &halve };
        let out = level(mip);
        let above = level(mip.saturating_sub(1));
        let mut entries = vec![wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&out),
        }];
        if mip > 0 {
            entries.push(wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&above),
            });
        }
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("volume_noise"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bg, &[]);
        let groups = (SIZE >> mip).div_ceil(4);
        pass.dispatch_workgroups(groups, groups, groups);
    }
    queue.submit(std::iter::once(encoder.finish()));
    tex.create_view(&wgpu::TextureViewDescriptor::default())
}

/// Turns around the disk, log radius, height: see `gasLight` in scene.wgsl.
pub(crate) const GAS_LIGHT_SIZE: [u32; 3] = [256, 128, 16];

/// 2 MB each: what `bake_gas_light` fills.
pub(crate) fn gas_light_texture(device: &wgpu::Device) -> wgpu::Texture {
    const SIZE: [u32; 3] = GAS_LIGHT_SIZE;
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("gas_light"),
        size: wgpu::Extent3d { width: SIZE[0], height: SIZE[1], depth_or_array_layers: SIZE[2] },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D3,
        format: wgpu::TextureFormat::Rgba8Unorm,
        // Read back by the tests only.
        usage: wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::STORAGE_BINDING
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

/// Light and shadow among the gas of the near disk (bakeGasLight), once; or,
/// from that light, what the clouds send to each other (bakeGasGlow).
pub(crate) fn bake_gas_light(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    module: &wgpu::ShaderModule,
    sampler: &wgpu::Sampler,
    noise: &wgpu::TextureView,
    light: Option<&wgpu::TextureView>,
    tex: &wgpu::Texture,
) {
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("gas_light"),
        layout: None,
        module,
        entry_point: Some(if light.is_some() { "bakeGasGlow" } else { "bakeGasLight" }),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    });
    let group = |index: u32, entries: &[wgpu::BindGroupEntry]| {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("gas_light"),
            layout: &pipeline.get_bind_group_layout(index),
            entries,
        })
    };
    let mut from = vec![
        wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(sampler) },
        wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(noise) },
    ];
    from.extend(light.map(|v| wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(v) }));
    let from = group(0, &from);
    let to = group(1, &[wgpu::BindGroupEntry {
        binding: 7,
        resource: wgpu::BindingResource::TextureView(&view),
    }]);
    let mut encoder =
        device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("gas_light") });
    let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
    pass.set_pipeline(&pipeline);
    pass.set_bind_group(0, &from, &[]);
    pass.set_bind_group(1, &to, &[]);
    let [x, y, z] = GAS_LIGHT_SIZE.map(|n| n / 4);
    pass.dispatch_workgroups(x, y, z);
    drop(pass);
    queue.submit(std::iter::once(encoder.finish()));
}

fn bgl_tex_2d(binding: u32) -> wgpu::BindGroupLayoutEntry {
    let sample_type = wgpu::TextureSampleType::Float { filterable: true };
    let ty = wgpu::BindingType::Texture { sample_type, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false };
    wgpu::BindGroupLayoutEntry { ty, ..bgl_tex_2d_unfilterable_f32(binding) }
}

fn bgl_tex_2d_unfilterable_f32(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn bgl_tex_2d_array_u32(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Uint,
            view_dimension: wgpu::TextureViewDimension::D2Array,
            multisampled: false,
        },
        count: None,
    }
}

fn bgl_storage(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: false },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn bgl_storage_read(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn bgl_tex_2d_u32(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT.union(wgpu::ShaderStages::COMPUTE),
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Uint,
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}
