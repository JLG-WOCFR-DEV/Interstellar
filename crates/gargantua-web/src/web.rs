use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, AtomicU32, Ordering},
};

use gargantua_core::{
    BlackHolePreset, CameraController, CameraMode, DESTINATIONS, Destination, KEY_TURN, Metric, NO_BURST, PointSky, SHOTS, Shot,
    QualityPilot, QualityPreset,
    RenderState, SchwarzschildTables, Settings, StarCatalog, bake_sky, build_schwarzschild_tables,
    build_schwarzschild_tables_part, build_star_atlas, merge_schwarzschild_tables_part,
    ship::{CABIN_DIST_MAX, CABIN_DIST_MIN, CABIN_PITCH_MAX, SHIP_DIST_MAX, SHIP_DIST_MIN},
    sound::Heard,
};
use gargantua_wgpu::{CacheLayout, CachePreference, GargantuaRenderer, wgpu};
use js_sys::{Object, Promise, Reflect, Uint8Array};
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{JsFuture, future_to_promise};
use web_sys::HtmlCanvasElement;

use crate::pack::{Reader, Writer};

fn js_err(e: impl std::fmt::Display) -> JsValue {
    js_sys::Error::new(&e.to_string()).into()
}

#[wasm_bindgen(start)]
fn init_module() {
    std::panic::set_hook(Box::new(|info| {
        web_sys::console::error_1(&format!("gargantua-web panic: {info}").into());
    }));
}

/// Bakes one startup asset and returns it packed for `App::upload_asset`.
///
/// `kind` is `tables`, `tables:<part>/<parts>` (one interleaved share of the
/// tables, see `build_schwarzschild_tables_part`), `sky` (full star cubemap),
/// `diffuse` (Milky Way cubemap) or `atlas` (point-star atlas). Meant to run
/// inside a Web Worker; the page falls back to calling it on the main thread.
#[wasm_bindgen]
pub fn bake_asset(kind: &str, sky_res: u32) -> Result<Vec<u8>, JsValue> {
    if let Some((part, parts)) = table_part(kind)? {
        return Ok(Writer::default().tables(&build_schwarzschild_tables_part(part, parts)));
    }
    let out = match kind {
        "tables" => Writer::default().tables(&build_schwarzschild_tables()),
        "sky" => Writer::default().cube(&bake_sky(sky_res, &StarCatalog::embedded_hyg(), false)),
        "diffuse" => Writer::default().cube(&bake_sky(sky_res, &StarCatalog::embedded_hyg(), true)),
        "atlas" => Writer::default().atlas(&build_star_atlas(&StarCatalog::embedded_hyg())),
        _ => return Err(js_err(format!("unknown asset kind {kind}"))),
    };
    Ok(out)
}

/// Parses `tables:<part>/<parts>`.
fn table_part(kind: &str) -> Result<Option<(usize, usize)>, JsValue> {
    let Some(spec) = kind.strip_prefix("tables:") else {
        return Ok(None);
    };
    let parsed = spec
        .split_once('/')
        .and_then(|(a, b)| Some((a.parse::<usize>().ok()?, b.parse::<usize>().ok()?)));
    match parsed {
        Some((part, parts)) if part < parts && parts <= 64 => Ok(Some((part, parts))),
        _ => Err(js_err(format!("invalid table part {kind}"))),
    }
}

/// The settings a fresh page starts from, as JSON.
#[wasm_bindgen]
pub fn default_settings() -> String {
    serde_json::to_string(&Settings::interstellar()).unwrap_or_default()
}

/// Opens WebGPU on `canvas` and builds the renderer.
///
/// `cache` is `"auto"` (attachment cache when the device allows 64 color
/// bytes per sample) or `"storage"` (storage-buffer cache, as in GPUI Fast).
/// With `background`, the canvas keeps its image while a scene compiles;
/// otherwise every `frame` call draws.
#[wasm_bindgen]
pub async fn start(
    canvas: HtmlCanvasElement,
    cache: Option<String>,
    background: bool,
) -> Result<App, JsValue> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::BROWSER_WEBGPU,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(js_err)?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        })
        .await
        .map_err(|e| js_err(format!("WebGPU indisponible : {e}")))?;
    let info = adapter.get_info();

    let adapter_limits = adapter.limits();
    let mut limits = wgpu::Limits::default();
    if adapter_limits.max_color_attachment_bytes_per_sample >= 64 {
        limits.max_color_attachment_bytes_per_sample = 64;
    }
    let limits = limits
        .using_resolution(adapter_limits.clone())
        .using_alignment(adapter_limits);

    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("gargantua_web"),
            // Times frames on the GPU for the quality pilot, as index.html does.
            required_features: adapter.features() & wgpu::Features::TIMESTAMP_QUERY,
            required_limits: limits,
            memory_hints: wgpu::MemoryHints::Performance,
            trace: wgpu::Trace::Off,
            experimental_features: wgpu::ExperimentalFeatures::disabled(),
        })
        .await
        .map_err(js_err)?;

    let gpu_errors = Arc::new(Mutex::new(Vec::<String>::new()));
    let cache_error = Arc::new(AtomicBool::new(false));
    {
        let sink = Arc::clone(&gpu_errors);
        let cache_flag = Arc::clone(&cache_error);
        device.on_uncaptured_error(Arc::new(move |e: wgpu::Error| {
            let msg = e.to_string();
            web_sys::console::error_1(&format!("WebGPU: {msg}").into());
            cache_flag.store(true, Ordering::Release);
            if let Ok(mut v) = sink.lock()
                && v.len() < 16
            {
                v.push(msg);
            }
        }));
    }

    let caps = surface.get_capabilities(&adapter);
    let format = caps
        .formats
        .iter()
        .copied()
        .find(|f| !f.is_srgb())
        .or_else(|| caps.formats.first().copied())
        .ok_or_else(|| js_err("canvas sans format compatible"))?;
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        width: canvas.width().max(2),
        height: canvas.height().max(2),
        present_mode: wgpu::PresentMode::Fifo,
        desired_maximum_frame_latency: 2,
        alpha_mode: wgpu::CompositeAlphaMode::Opaque,
        view_formats: vec![],
        color_space: wgpu::SurfaceColorSpace::Auto,
    };
    surface.configure(&device, &config);

    // The renderer shares the device as `Arc`, like GPUI Fast does natively.
    #[allow(clippy::arc_with_non_send_sync)]
    let device = Arc::new(device);
    let queue = Arc::new(queue);
    let mut renderer = GargantuaRenderer::new(
        Arc::clone(&device),
        Arc::clone(&queue),
        format,
        config.width,
        config.height,
    )
    .map_err(js_err)?;
    if cache.as_deref() == Some("storage") {
        renderer.set_cache_preference(CachePreference::Storage);
    }
    renderer.set_background_compile(background);

    Ok(App {
        canvas,
        surface,
        device,
        queue,
        sdr_format: format,
        hdr_ready: caps
            .format_capabilities
            .iter()
            .any(|c| c.format == HDR_CANVAS && c.color_spaces.contains(wgpu::SurfaceColorSpaces::EXTENDED_SRGB)),
        config,
        renderer,
        settings: Settings::interstellar(),
        camera: CameraController::default(),
        pilot: QualityPilot::new(false),
        adapter: [info.name.as_str(), info.driver.as_str(), info.driver_info.as_str()]
            .into_iter()
            .find(|s| !s.is_empty())
            .map_or_else(|| "WebGPU".to_owned(), |n| format!("WebGPU · {n}")),
        gpu_errors,
        cache_error,
        last_now_ms: None,
        last_delta_ms: 0.0,
        fps: 0.0,
        fps_frames: 0,
        fps_window_ms: 0.0,
        frames: 0,
        in_flight: Arc::default(),
        used_cache: false,
        compiling: false,
        last_state: None,
        pointer: None,
        pending_diffuse: None,
        pending_tables: None,
        bake_ms: serde_json::Map::new(),
    })
}

/// Canvas format of the HDR output.
const HDR_CANVAS: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

#[wasm_bindgen]
pub struct App {
    canvas: HtmlCanvasElement,
    surface: wgpu::Surface<'static>,
    device: Arc<wgpu::Device>,
    queue: Arc<wgpu::Queue>,
    config: wgpu::SurfaceConfiguration,
    sdr_format: wgpu::TextureFormat,
    /// The canvas takes values above white (fp16, extended tone mapping).
    hdr_ready: bool,
    renderer: GargantuaRenderer,
    settings: Settings,
    camera: CameraController,
    pilot: QualityPilot,
    adapter: String,
    gpu_errors: Arc<Mutex<Vec<String>>>,
    cache_error: Arc<AtomicBool>,
    last_now_ms: Option<f64>,
    last_delta_ms: f64,
    fps: f64,
    fps_frames: u32,
    fps_window_ms: f64,
    frames: u64,
    /// Frames the GPU has not finished yet.
    in_flight: Arc<AtomicU32>,
    used_cache: bool,
    /// The scene's pipeline is still compiling: the canvas keeps its image.
    compiling: bool,
    last_state: Option<RenderState>,
    pointer: Option<(f64, f64)>,
    /// The diffuse cubemap waits for the atlas: both upload as one point sky.
    pending_diffuse: Option<Vec<gargantua_core::CubeMipLevel>>,
    /// Table shares merged so far, with the parts already received.
    pending_tables: Option<(SchwarzschildTables, Vec<bool>)>,
    bake_ms: serde_json::Map<String, Value>,
}

#[wasm_bindgen]
impl App {
    /// Renders one frame; `now_ms` is the `requestAnimationFrame` timestamp.
    pub fn frame(&mut self, now_ms: f64) {
        // A slow GPU would queue seconds of images, and as much delay between a
        // gesture and what it shows.
        if self.in_flight.load(Ordering::Acquire) >= 2 {
            return;
        }
        if let Some(next) = self.renderer.poll_ray_cache_health() {
            if next.is_none() {
                self.settings.ray_cache = false;
            }
            self.used_cache = false;
            self.camera.reset_accum();
        }
        if self.cache_error.swap(false, Ordering::AcqRel) && (self.used_cache || self.settings.ray_cache) {
            let next = self.renderer.fallback_or_disable_ray_cache();
            if next.is_none() {
                self.settings.ray_cache = false;
            }
            self.used_cache = false;
            self.camera.reset_accum();
        }
        self.configure_hdr();
        let delta_ms = self
            .last_now_ms
            .map_or(16.0, |t| (now_ms - t).clamp(0.5, 100.0));
        self.last_now_ms = Some(now_ms);
        self.last_delta_ms = delta_ms;

        let dpr_cap = self.settings.quality.params().map_or(1.25, |(_, _, d)| d) as f64;
        let dpr = web_sys::window().map_or(1.0, |w| w.device_pixel_ratio());
        let eff = dpr.min(dpr_cap);
        let max_dim = self.device.limits().max_texture_dimension_2d;
        let out_w = ((self.canvas.client_width() as f64 * eff).round() as u32).clamp(2, max_dim);
        let out_h = ((self.canvas.client_height() as f64 * eff).round() as u32).clamp(2, max_dim);
        if (out_w, out_h) != (self.config.width, self.config.height) {
            self.canvas.set_width(out_w);
            self.canvas.set_height(out_h);
            self.config.width = out_w;
            self.config.height = out_h;
            self.surface.configure(&self.device, &self.config);
        }

        // GPU times of earlier frames, read back since the last frame.
        for (ms, tag) in self.renderer.take_gpu_times() {
            if self.pilot.report(tag, ms, now_ms, self.settings.kerr_rays()).0 {
                self.camera.reset_accum();
            }
        }

        let (scale, base_steps) = match self.settings.quality {
            QualityPreset::Auto => (self.pilot.scale, self.pilot.steps),
            QualityPreset::Custom => (self.settings.scale, self.settings.steps),
            preset => preset.trace(out_w, out_h).unwrap_or((self.settings.scale, self.settings.steps)),
        };
        let sw = ((out_w as f32 * scale).round() as u32).max(2);
        let sh = ((out_h as f32 * scale).round() as u32).max(2);
        if self.renderer.resize(sw, sh) {
            self.camera.reset_accum();
        }

        let eff_motion_scale = if self.settings.quality == QualityPreset::Auto {
            self.pilot.motion_scale
        } else {
            self.settings.quality.motion_scale_cap()
        };
        let mut state = self.camera.step(
            &self.settings,
            now_ms,
            delta_ms,
            sw,
            sh,
            base_steps,
            eff_motion_scale,
        );

        self.compiling = !self.renderer.scene_ready(&state);
        if self.compiling || self.renderer.late_arrived(&state) {
            self.camera.reset_accum();
            return;
        }
        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t) | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                self.surface.configure(&self.device, &self.config);
                // The sample of this frame is missing.
                self.camera.reset_accum();
                return;
            }
            _ => {
                self.camera.reset_accum();
                return;
            }
        };
        state.hdr_mode = u8::from(self.hdr());
        let view = frame.texture.create_view(&wgpu::TextureViewDescriptor::default());
        let gpu_timed = self.renderer.gpu_timing().is_some();
        if gpu_timed && self.renderer.assets_ready() {
            let auto = self.settings.quality == QualityPreset::Auto;
            let tag = self.pilot.track(state.moving, auto, state.burst[0] != 0.0);
            self.renderer.time_next_frame(tag);
        }
        self.used_cache = self.renderer.render_to_view(&view, out_w, out_h, &state);
        self.queue.present(frame);
        self.frames += 1;
        self.in_flight.fetch_add(1, Ordering::AcqRel);
        let in_flight = Arc::clone(&self.in_flight);
        self.queue.on_submitted_work_done(move || {
            in_flight.fetch_sub(1, Ordering::AcqRel);
        });

        // Without timestamps, the frame interval stands in (never below vsync).
        if !gpu_timed && self.renderer.assets_ready() {
            let (resized, _) = self.pilot.observe(
                delta_ms as f32,
                now_ms,
                state.moving,
                self.settings.quality == QualityPreset::Auto,
                self.settings.kerr_rays(),
                false,
            );
            if resized {
                self.camera.reset_accum();
            }
        }
        self.last_state = Some(state);

        self.fps_frames += 1;
        self.fps_window_ms += delta_ms;
        if self.fps_window_ms >= 500.0 {
            self.fps = self.fps_frames as f64 * 1000.0 / self.fps_window_ms;
            self.fps_frames = 0;
            self.fps_window_ms = 0.0;
        }
    }

    /// Whether the last `frame` call kept the image for want of a pipeline.
    pub fn compiling(&self) -> bool {
        self.compiling
    }

    /// Uploads one packed asset returned by `bake_asset`.
    pub fn upload_asset(&mut self, kind: &str, bytes: &Uint8Array, bake_ms: f64) -> Result<(), JsValue> {
        let reader = Reader::new(bytes);
        if let Some((part, parts)) = table_part(kind)? {
            let share = reader.tables().map_err(js_err)?;
            if self.pending_tables.as_ref().is_some_and(|(_, seen)| seen.len() != parts) {
                return Err(js_err("table parts with different counts"));
            }
            let (tables, seen) = self
                .pending_tables
                .get_or_insert_with(|| (share.clone(), vec![false; parts]));
            merge_schwarzschild_tables_part(tables, &share, part, parts);
            seen[part] = true;
            let slowest = self.bake_ms.get("tables").and_then(Value::as_f64).unwrap_or(0.0);
            self.bake_ms.insert("tables".into(), json!(slowest.max(bake_ms)));
            if seen.iter().all(|&s| s) {
                let (tables, _) = self.pending_tables.take().expect("pending tables");
                self.renderer.upload_tables(&tables);
                self.camera.reset_accum();
            }
            return Ok(());
        }
        match kind {
            "tables" => self.renderer.upload_tables(&reader.tables().map_err(js_err)?),
            "sky" => self.renderer.upload_sky(&reader.cube().map_err(js_err)?),
            "diffuse" => self.pending_diffuse = Some(reader.cube().map_err(js_err)?),
            "atlas" => {
                let atlas = reader.atlas().map_err(js_err)?;
                let diffuse = self
                    .pending_diffuse
                    .take()
                    .ok_or_else(|| js_err("atlas reçu avant le ciel diffus"))?;
                self.renderer.upload_point_sky(&PointSky { diffuse, atlas });
            }
            _ => return Err(js_err(format!("unknown asset kind {kind}"))),
        }
        self.bake_ms.insert(kind.into(), json!(bake_ms));
        self.camera.reset_accum();
        Ok(())
    }

    /// Current settings as JSON.
    pub fn settings(&self) -> String {
        serde_json::to_string(&self.settings).unwrap_or_default()
    }

    /// Real-time relativistic telemetry formatted for the scientific HUD.
    pub fn telemetry(&self) -> String {
        let secs = self.camera.visual_time.max(0.0) as u64;
        let h = secs / 3600;
        let m = (secs % 3600) / 60;
        let s = secs % 60;
        let inc_deg = self.camera.pitch.to_degrees();
        if self.settings.cam == CameraMode::Planet {
            return format!(
                "{}\n\n{}",
                self.camera.planet_hud(&self.settings),
                self.camera.telemetry(&self.settings).format_hud()
            );
        }
        if self.settings.cam == CameraMode::Wormhole {
            return self.camera.worm_hud();
        }
        if self.settings.cam == CameraMode::Sun {
            return self.camera.sun_hud(&self.settings);
        }
        if self.settings.cam == CameraMode::Nebula {
            return self.camera.nebula.hud();
        }
        format!(
            "Mission      T+{h:02}:{m:02}:{s:02}   Inc {inc_deg:+.1}°\n{}",
            self.camera.telemetry(&self.settings).format_hud()
        )
    }

    /// Current orbit camera parameters (`yaw`, `pitch` in rad, `dist` in Rs, `visualTime` in s).
    pub fn camera_orbit(&self) -> String {
        json!({
            "yaw": self.camera.yaw,
            "pitch": self.camera.pitch,
            "dist": self.camera.dist,
            "visualTime": self.camera.visual_time,
        })
        .to_string()
    }

    /// What sound.js needs to know of the last image: `[playing, aboard, distance
    /// of the hole, cinema, time of the disk, engine load, how close the matter of
    /// the nebula is, time since the undocking]`, -1 for none, then over
    /// a planet `[world, altitude, before the crest, its height, its foam]`.
    pub fn heard(&self) -> Vec<f64> {
        let Some(state) = &self.last_state else { return vec![0.0, 0.0, -1.0, 0.0, -1.0, 0.0, -1.0, -1.0] };
        let heard = Heard::of(state, &self.settings);
        let is = |on: bool| f64::from(u8::from(on));
        let mut out = vec![is(heard.playing), is(heard.aboard), heard.r.unwrap_or(-1.0), is(heard.cinema), heard.front.unwrap_or(-1.0), heard.load, heard.nebula.unwrap_or(-1.0), heard.undock.unwrap_or(-1.0)];
        if let Some(air) = heard.air {
            out.extend([f64::from(air.world as u8), air.high, air.s, air.crest, air.breaks]);
        }
        out
    }

    /// Applies one of the built-in astrophysical presets (`interstellar`, `m87`, `sgra`, `kerrextreme`, `plunge`).
    pub fn apply_preset(&mut self, name: &str) -> Option<String> {
        let preset = BlackHolePreset::from_name(name)?;
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.apply_preset(preset, &mut self.settings, now_ms);
        self.renderer.reset_history();
        Some(format!("Preset {}", preset.label()))
    }

    /// Merges a JSON object of setting fields into the current settings.
    pub fn set_settings(&mut self, patch: &str) -> Result<(), JsValue> {
        let patch: Value = serde_json::from_str(patch).map_err(js_err)?;
        let Value::Object(patch) = patch else {
            return Err(js_err("settings patch must be a JSON object"));
        };
        let only_sound = patch.keys().all(|key| key.starts_with("sound"));
        let mut merged = serde_json::to_value(&self.settings).map_err(js_err)?;
        if let Value::Object(m) = &mut merged {
            m.extend(patch);
        }
        let mut next: Settings = serde_json::from_value(merged).map_err(js_err)?;
        next.clamp_all();

        let now_ms = self.last_now_ms.unwrap_or(0.0);
        if next.metric != self.settings.metric {
            self.set_metric(next.metric);
        }
        let mode = next.cam;
        next.cam = self.settings.cam;
        next.metric = self.settings.metric;
        self.settings = next;
        if mode != self.settings.cam {
            self.camera.set_mode(&mut self.settings, mode, now_ms);
        }
        self.camera.clamp_orbit_dist(&self.settings);
        if !only_sound {
            self.camera.reset_accum();
        }
        Ok(())
    }

    /// Ray-cache layout used on this device: `full`, `compact`, `storage` or `none`.
    pub fn set_cache_preference(&mut self, cache: &str) {
        self.renderer.set_cache_preference(if cache == "storage" {
            CachePreference::Storage
        } else {
            CachePreference::Auto
        });
    }

    /// Frame, cache and asset counters as JSON (for the HUD and tests).
    pub fn stats(&self) -> String {
        let cache = self.renderer.cache_stats();
        let layout = match cache.layout {
            Some(CacheLayout::Full) => "full",
            Some(CacheLayout::Compact) => "compact",
            Some(CacheLayout::Storage) => "storage",
            None => "none",
        };
        let (sw, sh) = self.renderer.scene_size();
        let limits = self.device.limits();
        let errors = self.gpu_errors.lock().map(|v| v.clone()).unwrap_or_default();
        json!({
            "adapter": self.adapter,
            "format": format!("{:?}", self.config.format),
            "colorBytesPerSample": limits.max_color_attachment_bytes_per_sample,
            "frames": self.frames,
            "fps": self.fps,
            "frameMs": self.last_delta_ms,
            "out": [self.config.width, self.config.height],
            "scene": [sw, sh],
            "steps": self.last_state.as_ref().map(|s| s.steps),
            "pilotMedianMs": self.pilot.median_ms,
            "pilotSource": if self.pilot.source_gpu { "gpu" } else { "frame" },
            "gpuTiming": self.renderer.gpu_timing().map(|t| format!("{t:?}").to_lowercase()),
            "sampleCount": self.camera.sample_count,
            "assets": {
                "tables": self.renderer.tables_ready(),
                "sky": self.renderer.sky_ready(),
                "ready": self.renderer.assets_ready(),
                "bakeMs": self.bake_ms,
            },
            "cache": {
                "enabled": self.settings.ray_cache,
                "supported": cache.supported,
                "layout": layout,
                "used": self.used_cache,
                "valid": cache.valid,
                "builds": cache.builds,
                "shades": cache.shades,
                "bytes": cache.bytes,
            },
            "gpuErrors": errors,
        })
        .to_string()
    }

    /// Places the orbit camera (radians, distance in Rs), stopping any inertia.
    pub fn set_orbit(&mut self, yaw: f64, pitch: f64, dist: f64) {
        self.camera.yaw = yaw;
        self.camera.pitch = pitch;
        self.camera.dist = dist;
        self.camera.vyaw = 0.0;
        self.camera.vpitch = 0.0;
        self.camera.intro = false;
        self.camera.clamp_orbit_dist(&self.settings);
        self.camera.reset_accum();
    }

    /// Whether the camera is aboard the ship (tracked ship at 6.2 Rs, or over a planet).
    pub fn aboard(&self) -> bool {
        self.camera.aboard
    }

    /// Enter or leave the tracked ship's cockpit (VA1), keeping its exact orbit,
    /// heading, thrust load and the previous exterior chase camera.
    pub fn set_aboard(&mut self, on: bool) -> bool {
        self.camera.set_aboard(&self.settings, on)
    }

    pub fn toggle_aboard(&mut self) -> Option<String> {
        if self.camera.toggle_aboard(&self.settings) {
            Some(if self.camera.aboard { "À bord du vaisseau" } else { "Vue extérieure" }.into())
        } else {
            None
        }
    }

    /// Leans to the console of the cockpit, or back to the same view (QA1).
    pub fn set_console(&mut self, on: bool) -> bool {
        self.camera.set_console(&self.settings, on)
    }

    /// What the page says of it: `[there is one, seen from close by, load of the
    /// engines (0 to 1), which way it goes (1, 0, -1)]`.
    pub fn console(&self) -> Vec<f64> {
        let shown = self.last_state.as_ref().is_some_and(|state| state.ship.is_some_and(|ship| ship.inside));
        let here = shown && self.camera.can_read_console(&self.settings);
        let (load, way) = gargantua_core::ship::thrust(self.camera.disk_time);
        vec![f64::from(u8::from(here)), f64::from(u8::from(self.camera.console())), load, f64::from(way)]
    }

    /// Current camera pose and flags for URL serialization.
    pub fn view_state(&self) -> String {
        json!({
            "cam": self.settings.cam,
            "aboard": self.camera.aboard,
            "console": self.camera.console(),
            "undock": self.camera.undock(),
            "yaw": self.camera.yaw,
            "pitch": self.camera.pitch,
            "dist": self.camera.dist,
            "hyaw": self.camera.ship_yaw,
            "hpitch": self.camera.ship_pitch,
            "hdist": self.camera.ship_dist,
            "cyaw": self.camera.cabin[0],
            "cpitch": self.camera.cabin[1],
            "cdist": self.camera.cabin[2],
            "pyaw": self.camera.planet_yaw,
            "ppitch": self.camera.planet_pitch,
            "pdist": self.camera.planet_dist,
            "disk_time": self.camera.disk_time,
        })
        .to_string()
    }

    /// Restores camera poses and `aboard` flag from a JSON object (URL reload).
    pub fn apply_view(&mut self, json_str: &str) -> Result<(), JsValue> {
        let map: Value = serde_json::from_str(json_str).map_err(js_err)?;
        let Some(obj) = map.as_object() else { return Ok(()); };
        let num = |k: &str| obj.get(k).and_then(Value::as_f64).filter(|v| v.is_finite());
        if obj.keys().any(|k| k != "disk_time") { self.camera.stop_glide(); }
        if let Some(v) = num("yaw") { self.camera.yaw = v; }
        if let Some(v) = num("pitch") { self.camera.pitch = v.clamp(-1.35, 1.35); }
        if let Some(v) = num("dist") { self.camera.dist = v; self.camera.clamp_orbit_dist(&self.settings); }
        if let Some(v) = num("hyaw") { self.camera.ship_yaw = v; }
        if let Some(v) = num("hpitch") { self.camera.ship_pitch = v.clamp(-1.35, 1.35); }
        if let Some(v) = num("hdist") { self.camera.ship_dist = v.clamp(SHIP_DIST_MIN, SHIP_DIST_MAX); }
        if let Some(v) = num("cyaw") { self.camera.cabin[0] = v; }
        if let Some(v) = num("cpitch") { self.camera.cabin[1] = v.clamp(-CABIN_PITCH_MAX, CABIN_PITCH_MAX); }
        if let Some(v) = num("cdist") { self.camera.cabin[2] = v.clamp(CABIN_DIST_MIN, CABIN_DIST_MAX); }
        if let Some(v) = num("pyaw") { self.camera.planet_yaw = v; }
        if let Some(v) = num("ppitch") { self.camera.planet_pitch = v.clamp(-1.35, 1.35); }
        if let Some(v) = num("pdist") { self.camera.planet_dist = v.clamp(1.0 + 1e-4, 14.0); }
        if let Some(v) = num("disk_time") { self.camera.disk_time = v; }
        if let Some(on) = obj.get("aboard").and_then(Value::as_bool) {
            self.camera.aboard = on && matches!(self.settings.cam, CameraMode::Ship | CameraMode::Planet);
        }
        if self.settings.cam == CameraMode::Cabin && let Some(t) = num("undock") { self.camera.set_undock(Some(t)); }
        if let Some(on) = obj.get("console").and_then(Value::as_bool) {
            self.camera.set_console(&self.settings, on);
        }
        self.camera.intro = false;
        self.camera.reset_accum();
        Ok(())
    }

    pub fn pointer_down(&mut self, x: f64, y: f64) {
        self.camera.dragging = true;
        self.pointer = Some((x, y));
        self.camera.last_interact_ms = self.last_now_ms.unwrap_or(0.0);
    }

    pub fn pointer_move(&mut self, x: f64, y: f64) {
        if !self.camera.dragging {
            return;
        }
        if let Some((px, py)) = self.pointer {
            let now_ms = self.last_now_ms.unwrap_or(0.0);
            self.camera.on_drag(&mut self.settings, x - px, y - py, now_ms);
        }
        self.pointer = Some((x, y));
    }

    pub fn pointer_up(&mut self) {
        self.camera.dragging = false;
        self.pointer = None;
    }

    /// Wheel delta in pixels (positive = zoom out), as in `WheelEvent.deltaY`.
    pub fn wheel(&mut self, delta: f64) {
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.on_zoom(&mut self.settings, delta, now_ms);
    }

    /// Handles a `keydown` (`KeyboardEvent.key`); returns a short message for the HUD.
    pub fn key_down(&mut self, key: &str, shift: bool, repeat: bool) -> Option<String> {
        let key = normalize_key(key);
        self.camera.free_keys.fast = shift;
        // Among the pillars only the letters walk: the arrows turn, Space pauses.
        let walks = matches!(key.as_str(), "w" | "z" | "s" | "a" | "q" | "d");
        if self.settings.cam == CameraMode::Free || self.settings.cam == CameraMode::Nebula && walks {
            set_free_key(&mut self.camera, &key, true);
        }
        if repeat {
            return None;
        }
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        let orbiting = self.settings.cam != CameraMode::Free;
        match key.as_str() {
            "k" => {
                let next = if self.settings.metric == Metric::Kerr {
                    Metric::Schwarzschild
                } else {
                    Metric::Kerr
                };
                self.set_metric(next);
                Some(if next == Metric::Kerr {
                    "Métrique : Kerr".into()
                } else {
                    "Métrique : Schwarzschild".into()
                })
            }
            "0" => self.apply_preset("low"),
            "i" | "1" => self.apply_preset("interstellar"),
            "2" => self.apply_preset("m87"),
            "3" => self.apply_preset("sgra"),
            "4" => self.apply_preset("kerrextreme"),
            "5" => self.apply_preset("plunge"),
            "r" => {
                self.camera.reset_interstellar();
                Some("Caméra réinitialisée".into())
            }
            "b" => {
                self.settings.compare = !self.settings.compare;
                self.camera.reset_accum();
                Some(if self.settings.compare {
                    "Comparaison activée".into()
                } else {
                    "Comparaison désactivée".into()
                })
            }
            "f" | "g" => {
                let target = if key == "f" { CameraMode::Free } else { CameraMode::Geodesic };
                let next = if self.settings.cam == target { CameraMode::Orbit } else { target };
                self.camera.set_mode(&mut self.settings, next, now_ms);
                Some(
                    match next {
                        CameraMode::Free => "Caméra libre",
                        CameraMode::Geodesic => "Caméra géodésique",
                        _ => "Caméra orbitale",
                    }
                    .into(),
                )
            }
            "m" => {
                let on_planet = self.settings.cam == CameraMode::Planet;
                let glide = !self.camera.reduced_motion;
                self.travel(if on_planet { "gargantua" } else { "planet" }, glide)
            }
            "v" => {
                self.worm_traverse();
                None
            }
            "e" => Some(self.erupt()),
            "x" if self.settings.cam == CameraMode::Nebula => self.shoot("nebula-infrared", !self.camera.reduced_motion),
            "p" if self.settings.cam == CameraMode::Geodesic => {
                self.camera.geo.playing = !self.camera.geo.playing;
                None
            }
            "c" if self.settings.cam == CameraMode::Geodesic => {
                self.camera
                    .geo
                    .circularize(self.settings.metric, self.settings.spin as f64);
                self.camera.reset_accum();
                None
            }
            "c" if self.settings.cam == CameraMode::Ship => self.toggle_aboard(),
            "p" => {
                self.camera.toggle_console(&self.settings);
                None
            }
            "space" if orbiting => {
                self.settings.paused = !self.settings.paused;
                Some(if self.settings.paused { "Pause".into() } else { "Lecture".into() })
            }
            "left" if orbiting => self.nudge(KEY_TURN[0], 0.0),
            "right" if orbiting => self.nudge(-KEY_TURN[0], 0.0),
            "up" if orbiting => self.nudge(0.0, KEY_TURN[1]),
            "down" if orbiting => self.nudge(0.0, -KEY_TURN[1]),
            "+" | "=" => {
                self.camera.on_zoom(&mut self.settings, -120.0, now_ms);
                None
            }
            "-" | "_" => {
                self.camera.on_zoom(&mut self.settings, 120.0, now_ms);
                None
            }
            _ => None,
        }
    }

    /// Places of the navigator as JSON: `[{id, name, tagline}]`.
    pub fn destinations(&self) -> String {
        let list: Vec<Value> = DESTINATIONS
            .iter()
            .map(|d| json!({ "id": d.id, "name": d.name, "tagline": d.tagline }))
            .collect();
        Value::from(list).to_string()
    }

    /// Identifier of the place the camera is at.
    pub fn destination(&self) -> String {
        Destination::current(&self.settings).id.into()
    }

    /// Goes to a place, with a camera move if `glide`; returns its name.
    pub fn travel(&mut self, id: &str, glide: bool) -> Option<String> {
        let to = Destination::find(id)?;
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.travel(&mut self.settings, to, now_ms, glide);
        Some(to.name.into())
    }

    /// Views of the places as JSON: `[{id, place, name, hint, home}]`.
    pub fn shots(&self) -> String {
        let list: Vec<Value> = SHOTS
            .iter()
            .map(|s| json!({ "id": s.id, "place": s.place, "name": s.name, "hint": s.hint, "home": s.is_home(), "toggle": s.is_toggle() }))
            .collect();
        Value::from(list).to_string()
    }

    /// Moves the camera to a shot, in a glide if `glide`; returns its name.
    pub fn shoot(&mut self, id: &str, glide: bool) -> Option<String> {
        let shot = Shot::find(id)?;
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.shoot(&mut self.settings, shot, now_ms, glide);
        let quiet = shot.id == "burst" && !CameraController::can_burst(&self.settings);
        Some(match () {
            _ if quiet => NO_BURST,
            _ if shot.is_toggle() && !shot.is_on(&self.settings) => "Lumière visible",
            _ => shot.name,
        }
        .into())
    }

    /// Whether a shot that is a way of seeing is on.
    pub fn shot_on(&self, id: &str) -> bool {
        Shot::find(id).is_some_and(|s| s.is_on(&self.settings))
    }

    /// Whether the canvas can show values above white.
    pub fn hdr_ready(&self) -> bool {
        self.hdr_ready
    }

    /// Lets go of the pointer and of every key (the page lost the focus).
    pub fn release_input(&mut self) {
        self.pointer_up();
        self.camera.free_keys = Default::default();
    }

    /// Flies the wormhole camera through the throat (or switches to it).
    pub fn worm_traverse(&mut self) {
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.worm_traverse(&mut self.settings, now_ms);
    }

    /// Starts an eruption in view, of the Sun or of the disk; returns a toast.
    pub fn erupt(&mut self) -> String {
        self.camera.erupt(&self.settings).into()
    }

    /// prefers-reduced-motion: the Sun's flares swell slowly, without flash.
    pub fn set_reduced_motion(&mut self, on: bool) {
        self.camera.reduced_motion = on;
    }

    pub fn key_up(&mut self, key: &str, shift: bool) {
        self.camera.free_keys.fast = shift;
        set_free_key(&mut self.camera, &normalize_key(key), false);
    }

    /// Re-presents the last frame into an offscreen texture and reads it back.
    /// Resolves to `{width, height, format, data}` with tightly packed RGBA8.
    pub fn snapshot(&mut self) -> Result<Promise, JsValue> {
        let mut state = self
            .last_state
            .clone()
            .ok_or_else(|| js_err("aucune image rendue"))?;
        state.reuse_scene = true;
        // The PNG is always SDR.
        state.hdr_mode = 0;
        let (w, h, format) = (self.config.width, self.config.height, self.sdr_format);
        let tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("gargantua_snapshot"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let bpr = (w * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gargantua_snapshot_read"),
            size: bpr as u64 * h as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("snapshot") });
        self.renderer.set_output_format(format);
        self.renderer.encode_frame(&mut enc, &view, w, h, &state);
        self.renderer.set_output_format(self.config.format);
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bpr),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        );
        self.queue.submit(std::iter::once(enc.finish()));

        let bgra = matches!(format, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb);
        let format_name = format!("{format:?}");
        Ok(future_to_promise(async move {
            let mapped = {
                let buf = buf.clone();
                Promise::new(&mut move |resolve, reject| {
                    buf.map_async(wgpu::MapMode::Read, .., move |r| {
                        let _ = match r {
                            Ok(()) => resolve.call0(&JsValue::NULL),
                            Err(e) => reject.call1(&JsValue::NULL, &js_err(e)),
                        };
                    });
                })
            };
            JsFuture::from(mapped).await?;
            let mut rgba = vec![0u8; (w * h * 4) as usize];
            {
                let src = buf.get_mapped_range(..).map_err(js_err)?;
                for y in 0..h as usize {
                    let row = &src[y * bpr as usize..][..w as usize * 4];
                    let dst = &mut rgba[y * w as usize * 4..][..w as usize * 4];
                    dst.copy_from_slice(row);
                    if bgra {
                        for px in dst.as_chunks_mut::<4>().0 {
                            px.swap(0, 2);
                        }
                    }
                }
            }
            buf.unmap();
            drop(tex);
            let out = Object::new();
            Reflect::set(&out, &"width".into(), &w.into())?;
            Reflect::set(&out, &"height".into(), &h.into())?;
            Reflect::set(&out, &"format".into(), &format_name.into())?;
            Reflect::set(&out, &"data".into(), &Uint8Array::from(rgba.as_slice()))?;
            Ok(out.into())
        }))
    }
}

impl App {
    fn hdr(&self) -> bool {
        self.config.format == HDR_CANVAS
    }

    /// Matches the canvas to the HDR setting.
    fn configure_hdr(&mut self) {
        let want = self.settings.hdr_mode > 0 && self.hdr_ready;
        if want == self.hdr() {
            return;
        }
        (self.config.format, self.config.color_space) = if want {
            (HDR_CANVAS, wgpu::SurfaceColorSpace::ExtendedSrgb)
        } else {
            (self.sdr_format, wgpu::SurfaceColorSpace::Auto)
        };
        self.surface.configure(&self.device, &self.config);
        self.renderer.set_output_format(self.config.format);
    }

    fn set_metric(&mut self, metric: Metric) {
        let geo_pos = (self.settings.cam == CameraMode::Geodesic)
            .then(|| self.camera.geo.world_pos(self.settings.metric, self.settings.spin as f64));
        self.settings.metric = metric;
        self.camera.clamp_orbit_dist(&self.settings);
        if let Some(p) = geo_pos {
            self.camera
                .geo
                .init_from_pos(p, self.settings.metric, self.settings.spin as f64);
        }
        self.camera.reset_accum();
    }

    fn nudge(&mut self, dx: f64, dy: f64) -> Option<String> {
        let now_ms = self.last_now_ms.unwrap_or(0.0);
        self.camera.on_drag(&mut self.settings, dx, dy, now_ms);
        None
    }
}

fn normalize_key(key: &str) -> String {
    match key {
        " " | "Spacebar" => "space".into(),
        "ArrowUp" => "up".into(),
        "ArrowDown" => "down".into(),
        "ArrowLeft" => "left".into(),
        "ArrowRight" => "right".into(),
        k => k.to_lowercase(),
    }
}

fn set_free_key(camera: &mut CameraController, key: &str, down: bool) {
    let k = &mut camera.free_keys;
    match key {
        "w" | "z" | "up" => k.forward = down,
        "s" | "down" => k.backward = down,
        "a" | "q" | "left" => k.left = down,
        "d" | "right" => k.right = down,
        "space" => k.up = down,
        "c" => k.down = down,
        _ => {}
    }
}
