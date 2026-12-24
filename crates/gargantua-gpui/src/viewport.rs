use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};

use gargantua_core::{
    BakedAssets, CameraController, PointSky, QualityPilot, QualityPreset, RenderState,
    SchwarzschildTables, Settings, StarCatalog, Table2D, bake_sky,
    build_schwarzschild_tables_part, build_star_atlas, merge_schwarzschild_tables_part,
    sound::Heard,
};
use gargantua_wgpu::GargantuaRenderer;
use gpui_kit::*;
use gpui_wgpu::{WgpuContext, WgpuDynamicTexture, wgpu_context};

const TABLE_CACHE_MAGIC: &[u8; 8] = b"GARGTBL1";

pub enum AssetMessage {
    Tables(SchwarzschildTables, f64, bool),
    Sky(BakedAssets, f64),
}

pub struct GpuViewport {
    start_time: Instant,
    last_frame_time: Instant,
    context: Option<WgpuContext>,
    dynamic_tex: Option<WgpuDynamicTexture>,
    dynamic_size: (u32, u32),
    renderer: Option<GargantuaRenderer>,
    asset_rx: mpsc::Receiver<AssetMessage>,
    /// Baked assets, kept to fill a new renderer after a device loss.
    tables: Option<SchwarzschildTables>,
    sky: Option<BakedAssets>,
    last_state: Option<RenderState>,
    pub sky_bake_ms: Option<f64>,
    pub tables_bake_ms: Option<f64>,
    pub tables_from_cache: bool,
    pub last_frame_ms: f32,
    pub fps: f32,
    fps_frames: u32,
    fps_window_start: Instant,
    pub used_cache: bool,
    pub init_error: Option<String>,
    cache_error: Arc<AtomicBool>,
}

impl GpuViewport {
    pub fn new(sky_res: u32) -> Self {
        let (tx, rx) = mpsc::channel();
        // Bake Schwarzschild tables (disk-cached + multi-threaded) and HYG 83k-star
        // cubemaps + point-star atlas in parallel off the UI thread.
        std::thread::Builder::new()
            .name("gargantua-assets".into())
            .spawn(move || {
                std::thread::scope(|s| {
                    let tx_tables = tx.clone();
                    s.spawn(move || {
                        let t0 = Instant::now();
                        if let Some(cached) = load_cached_tables() {
                            let ms = t0.elapsed().as_secs_f64() * 1000.0;
                            let _ = tx_tables.send(AssetMessage::Tables(cached, ms, true));
                            return;
                        }
                        let parts = std::thread::available_parallelism()
                            .map(|n| n.get().clamp(2, 6))
                            .unwrap_or(4);
                        let tables = std::thread::scope(|ts| {
                            let handles: Vec<_> = (0..parts)
                                .map(|part| {
                                    ts.spawn(move || build_schwarzschild_tables_part(part, parts))
                                })
                                .collect();
                            let mut shares = handles.into_iter().map(|h| h.join().unwrap());
                            let mut merged = shares.next().unwrap();
                            for (idx, share) in shares.enumerate() {
                                merge_schwarzschild_tables_part(&mut merged, &share, idx + 1, parts);
                            }
                            merged
                        });
                        let ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let _ = save_cached_tables(&tables);
                        let _ = tx_tables.send(AssetMessage::Tables(tables, ms, false));
                    });

                    s.spawn(move || {
                        let t1 = Instant::now();
                        let catalog = StarCatalog::embedded_hyg();
                        let (sky_full, diffuse, atlas) = std::thread::scope(|ss| {
                            let h_full = ss.spawn(|| bake_sky(sky_res, &catalog, false));
                            let h_diff = ss.spawn(|| bake_sky(sky_res, &catalog, true));
                            let h_atlas = ss.spawn(|| build_star_atlas(&catalog));
                            (
                                h_full.join().unwrap(),
                                h_diff.join().unwrap(),
                                h_atlas.join().unwrap(),
                            )
                        });
                        let assets = BakedAssets {
                            sky: sky_full,
                            point: PointSky { diffuse, atlas },
                        };
                        let ms = t1.elapsed().as_secs_f64() * 1000.0;
                        let _ = tx.send(AssetMessage::Sky(assets, ms));
                    });
                });
            })
            .expect("spawn asset baker thread");

        let now = Instant::now();
        Self {
            start_time: now,
            last_frame_time: now,
            context: None,
            dynamic_tex: None,
            dynamic_size: (0, 0),
            renderer: None,
            asset_rx: rx,
            tables: None,
            sky: None,
            last_state: None,
            sky_bake_ms: None,
            tables_bake_ms: None,
            tables_from_cache: false,
            last_frame_ms: 0.0,
            fps: 0.0,
            fps_frames: 0,
            fps_window_start: now,
            used_cache: false,
            init_error: None,
            cache_error: Arc::new(AtomicBool::new(false)),
        }
    }

    /// What the last image lets hear.
    pub fn heard(&self, settings: &Settings) -> Option<Heard> {
        self.last_state.as_ref().map(|state| Heard::of(state, settings))
    }

    pub fn now_ms(&self) -> f64 {
        self.start_time.elapsed().as_secs_f64() * 1000.0
    }

    pub fn scene_size(&self) -> (u32, u32) {
        self.renderer
            .as_ref()
            .map(|r| r.scene_size())
            .unwrap_or((2, 2))
    }

    pub fn assets_ready(&self) -> bool {
        self.renderer
            .as_ref()
            .is_some_and(GargantuaRenderer::assets_ready)
    }

    pub fn cache_status(&self, settings: &Settings) -> &'static str {
        if !settings.ray_cache {
            return "Désactivé";
        }
        let Some(r) = self.renderer.as_ref() else {
            return "En attente";
        };
        let stats = r.cache_stats();
        if !stats.supported {
            return "Non pris en charge";
        }
        if self.used_cache {
            match stats.layout {
                Some(gargantua_wgpu::CacheLayout::Storage) => "Actif (storage)",
                _ => "Actif",
            }
        } else if stats.valid {
            "En veille"
        } else if stats.builds > 0 {
            "Invalidé"
        } else {
            "Prêt"
        }
    }

    pub fn reset_history(&mut self) {
        if let Some(r) = self.renderer.as_mut() {
            r.reset_history();
        }
    }

    /// Re-presents the latest rendered frame into an offscreen RGBA8 texture and
    /// writes a clean PNG screenshot (without UI) to disk.
    pub fn save_screenshot_png(&mut self) -> anyhow::Result<PathBuf> {
        let ctx = self
            .context
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("GPU non initialisé"))?;
        let renderer = self
            .renderer
            .as_mut()
            .ok_or_else(|| anyhow::anyhow!("Moteur de rendu non prêt"))?;
        let mut state = self
            .last_state
            .clone()
            .ok_or_else(|| anyhow::anyhow!("Aucune image rendue"))?;
        state.reuse_scene = true;

        let (w, h) = self.dynamic_size;
        if w < 2 || h < 2 {
            anyhow::bail!("Dimensions invalides ({w}×{h})");
        }
        let format = ctx.color_texture_format();
        let tex = ctx.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("gargantua_png_shot"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let bpr = (w * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buf = ctx.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gargantua_png_read"),
            size: bpr as u64 * h as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let mut enc = ctx
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("gargantua_png_enc"),
            });
        renderer.encode_frame(&mut enc, &view, w, h, &state);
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
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        ctx.queue.submit(std::iter::once(enc.finish()));

        let slice = buf.slice(..);
        let (tx, rx) = mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        let _ = ctx.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()??;

        let mapped = slice.get_mapped_range()?;
        let bgra = matches!(
            format,
            wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
        );
        let mut rgba = vec![0u8; (w * h * 4) as usize];
        for y in 0..h as usize {
            let src = &mapped[y * bpr as usize..y * bpr as usize + (w * 4) as usize];
            let dst = &mut rgba[y * (w * 4) as usize..(y + 1) * (w * 4) as usize];
            if bgra {
                for (s, d) in src.chunks_exact(4).zip(dst.chunks_exact_mut(4)) {
                    d[0] = s[2];
                    d[1] = s[1];
                    d[2] = s[0];
                    d[3] = 255;
                }
            } else {
                dst.copy_from_slice(src);
                for px in dst.chunks_exact_mut(4) {
                    px[3] = 255;
                }
            }
        }
        drop(mapped);
        buf.unmap();

        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let path = PathBuf::from(format!("gargantua-{ts}.png"));
        let png_bytes = encode_png_rgba8(w, h, &rgba);
        fs::write(&path, png_bytes)?;
        Ok(path)
    }

    fn ensure_gpu(
        &mut self,
        out_w: u32,
        out_h: u32,
        scale: f32,
        camera: &mut CameraController,
    ) -> anyhow::Result<bool> {
        let Some(ctx) = wgpu_context() else {
            self.init_error = Some(
                "Contexte wgpu partagé GPUI Fast indisponible sur cette plateforme.".into(),
            );
            return Ok(false);
        };

        let context_changed = self
            .context
            .as_ref()
            .is_none_or(|c| !Arc::ptr_eq(&c.device, &ctx.device) || c.device_lost());
        if context_changed {
            self.dynamic_tex = None;
            self.renderer = None;
            let cache_flag = Arc::clone(&self.cache_error);
            ctx.device.on_uncaptured_error(Arc::new(move |e: wgpu::Error| {
                eprintln!("WebGPU: {e}");
                cache_flag.store(true, Ordering::Release);
            }));
            self.context = Some(ctx.clone());
        }

        let sw = ((out_w as f32 * scale).round() as u32).max(2);
        let sh = ((out_h as f32 * scale).round() as u32).max(2);

        if self.renderer.is_none() {
            let mut renderer = GargantuaRenderer::new(
                Arc::clone(&ctx.device),
                Arc::clone(&ctx.queue),
                ctx.color_texture_format(),
                sw,
                sh,
            )?;
            if let Some(tables) = &self.tables {
                renderer.upload_tables(tables);
            }
            if let Some(sky) = &self.sky {
                renderer.upload_sky_assets(sky);
            }
            renderer.set_background_compile(true);
            self.renderer = Some(renderer);
            self.init_error = None;
            camera.reset_accum();
        } else if let Some(r) = self.renderer.as_mut()
            && r.resize(sw, sh)
        {
            camera.reset_accum();
        }

        if self.dynamic_tex.is_none() || self.dynamic_size != (out_w, out_h) {
            let size = gpui_kit::size(DevicePixels(out_w as i32), DevicePixels(out_h as i32));
            let tex = ctx.create_dynamic_texture(size)?;
            self.dynamic_tex = Some(tex);
            self.dynamic_size = (out_w, out_h);
        }

        // Poll background asset thread without blocking the frame.
        while let Ok(msg) = self.asset_rx.try_recv() {
            if let Some(r) = self.renderer.as_mut() {
                match msg {
                    AssetMessage::Tables(tables, ms, from_cache) => {
                        r.upload_tables(&tables);
                        self.tables_bake_ms = Some(ms);
                        self.tables_from_cache = from_cache;
                        self.tables = Some(tables);
                    }
                    AssetMessage::Sky(assets, ms) => {
                        r.upload_sky_assets(&assets);
                        self.sky_bake_ms = Some(ms);
                        self.sky = Some(assets);
                    }
                }
                camera.reset_accum();
            }
        }

        Ok(true)
    }

    pub fn render_and_paint(
        &mut self,
        bounds: Bounds<Pixels>,
        window: &mut Window,
        settings: &mut Settings,
        camera: &mut CameraController,
        pilot: &mut QualityPilot,
    ) {
        let sf = window.scale_factor();
        let dpr_cap = settings
            .quality
            .params()
            .map(|(_, _, d)| d)
            .unwrap_or(1.25);
        let eff_sf = sf.min(dpr_cap);
        let out_w = ((f32::from(bounds.size.width) * eff_sf).round() as u32).max(2);
        let out_h = ((f32::from(bounds.size.height) * eff_sf).round() as u32).max(2);

        let (scale, base_steps) = match settings.quality {
            QualityPreset::Auto => (pilot.scale, pilot.steps),
            QualityPreset::Custom => (settings.scale, settings.steps),
            preset => preset
                .params()
                .map(|(q, s, _)| (q, s))
                .unwrap_or((settings.scale, settings.steps)),
        };

        match self.ensure_gpu(out_w, out_h, scale, camera) {
            Ok(true) => {}
            Ok(false) => return,
            Err(e) => {
                self.init_error = Some(format!("Erreur WebGPU : {e}"));
                return;
            }
        }

        if let Some(r) = self.renderer.as_mut() {
            if let Some(next) = r.poll_ray_cache_health() {
                if next.is_none() {
                    settings.ray_cache = false;
                }
                self.used_cache = false;
                camera.reset_accum();
            }
            if self.cache_error.swap(false, Ordering::AcqRel) && (self.used_cache || settings.ray_cache) {
                let next = r.fallback_or_disable_ray_cache();
                if next.is_none() {
                    settings.ray_cache = false;
                }
                self.used_cache = false;
                camera.reset_accum();
            }
        }

        let now = Instant::now();
        let delta_ms = (now.duration_since(self.last_frame_time).as_secs_f64() * 1000.0)
            .clamp(0.5, 100.0);
        self.last_frame_time = now;
        let now_ms = self.now_ms();

        // GPU times of earlier frames, measured since the last frame.
        let mut resized = false;
        if let Some(r) = self.renderer.as_mut() {
            for (ms, tag) in r.take_gpu_times() {
                resized |= pilot.report(tag, ms, now_ms, settings.kerr_rays()).0;
            }
        }
        if resized {
            camera.reset_accum();
        }

        let (sw, sh) = self.scene_size();
        let eff_motion_scale = if settings.quality == QualityPreset::Auto {
            pilot.motion_scale
        } else {
            pilot.motion_scale.min(settings.quality.motion_scale_cap())
        };
        let state = camera.step(
            settings,
            now_ms,
            delta_ms,
            sw,
            sh,
            base_steps,
            eff_motion_scale,
        );

        // While the scene's pipeline compiles, the last image stays. It starts
        // again when the ring that follows is there.
        if self.renderer.as_mut().is_some_and(|r| !r.scene_ready(&state) || r.late_arrived(&state)) {
            camera.reset_accum();
            if let Some(tex) = self.dynamic_tex.as_ref().filter(|_| self.last_state.is_some()) {
                let _ = tex.paint(window, bounds);
            }
            return;
        }

        let gpu_timed = self
            .renderer
            .as_ref()
            .is_some_and(|r| r.gpu_timing().is_some());
        if gpu_timed && self.assets_ready() {
            let tag = pilot.track(state.moving, settings.quality == QualityPreset::Auto, state.burst[0] != 0.0);
            if let Some(r) = self.renderer.as_mut() {
                r.time_next_frame(tag);
            }
        }

        let frame_start = Instant::now();
        if let (Some(tex), Some(renderer)) = (self.dynamic_tex.as_ref(), self.renderer.as_mut()) {
            let used = tex.render(window, |view| {
                Ok(renderer.render_to_view(view, out_w, out_h, &state))
            });
            match used {
                Ok(u) => {
                    self.used_cache = u;
                    let _ = tex.paint(window, bounds);
                }
                Err(e) => {
                    self.init_error = Some(format!("Erreur rendu : {e}"));
                    // The sample of this frame is missing.
                    camera.reset_accum();
                }
            }
        }
        self.last_state = Some(state.clone());
        let cpu_encode_ms = frame_start.elapsed().as_secs_f32() * 1000.0;
        self.last_frame_ms = delta_ms as f32;

        // Without a GPU timer, the frame interval stands in (never below vsync).
        if !gpu_timed && self.assets_ready() {
            let (resized, _) = pilot.observe(
                delta_ms as f32,
                now_ms,
                state.moving,
                settings.quality == QualityPreset::Auto,
                settings.kerr_rays(),
                false,
            );
            if resized {
                camera.reset_accum();
            }
        }

        self.fps_frames += 1;
        let elapsed = now.duration_since(self.fps_window_start).as_secs_f32();
        if elapsed >= 0.5 {
            self.fps = self.fps_frames as f32 / elapsed;
            self.fps_frames = 0;
            self.fps_window_start = now;
        }
        let _ = cpu_encode_ms;
    }
}

fn cache_file_path() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache")))?;
    Some(base.join("gargantua").join("schwarzschild-tables-v1.bin"))
}

fn write_table(out: &mut Vec<u8>, t: &Table2D) {
    out.extend_from_slice(&t.width.to_le_bytes());
    out.extend_from_slice(&t.height.to_le_bytes());
    out.extend_from_slice(&t.channels.to_le_bytes());
    out.extend_from_slice(&(t.data.len() as u32).to_le_bytes());
    for &v in &t.data {
        out.extend_from_slice(&v.to_le_bytes());
    }
}

fn read_table(bytes: &[u8], off: &mut usize) -> Option<Table2D> {
    if *off + 16 > bytes.len() {
        return None;
    }
    let width = u32::from_le_bytes(bytes[*off..*off + 4].try_into().ok()?);
    let height = u32::from_le_bytes(bytes[*off + 4..*off + 8].try_into().ok()?);
    let channels = u32::from_le_bytes(bytes[*off + 8..*off + 12].try_into().ok()?);
    let len = u32::from_le_bytes(bytes[*off + 12..*off + 16].try_into().ok()?) as usize;
    *off += 16;
    let byte_len = len.checked_mul(4)?;
    if *off + byte_len > bytes.len() {
        return None;
    }
    let mut data = Vec::with_capacity(len);
    for chunk in bytes[*off..*off + byte_len].chunks_exact(4) {
        data.push(f32::from_le_bytes(chunk.try_into().ok()?));
    }
    *off += byte_len;
    Some(Table2D {
        width,
        height,
        channels,
        data,
    })
}

fn save_cached_tables(tables: &SchwarzschildTables) -> std::io::Result<()> {
    let Some(path) = cache_file_path() else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut buf = Vec::with_capacity(512 * 1024);
    buf.extend_from_slice(TABLE_CACHE_MAGIC);
    write_table(&mut buf, &tables.defl);
    write_table(&mut buf, &tables.inv);
    write_table(&mut buf, &tables.apsis);
    let tmp = path.with_extension("bin.tmp");
    fs::write(&tmp, &buf)?;
    fs::rename(tmp, path)?;
    Ok(())
}

fn load_cached_tables() -> Option<SchwarzschildTables> {
    let path = cache_file_path()?;
    let bytes = fs::read(path).ok()?;
    if bytes.len() < TABLE_CACHE_MAGIC.len() || &bytes[..8] != TABLE_CACHE_MAGIC {
        return None;
    }
    let mut off = 8;
    let defl = read_table(&bytes, &mut off)?;
    let inv = read_table(&bytes, &mut off)?;
    let apsis = read_table(&bytes, &mut off)?;
    if off != bytes.len() {
        return None;
    }
    Some(SchwarzschildTables { defl, inv, apsis })
}

/// Minimal dependency-free RGBA8 PNG encoder (uncompressed zlib stored blocks).
fn encode_png_rgba8(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let row_bytes = (width as usize) * 4;
    let mut raw = Vec::with_capacity((row_bytes + 1) * (height as usize));
    for y in 0..height as usize {
        raw.push(0); // Filter type 0 (None)
        raw.extend_from_slice(&rgba[y * row_bytes..(y + 1) * row_bytes]);
    }

    // Zlib stream with stored (non-compressed) DEFLATE blocks (max 65535 bytes each).
    let mut zlib = Vec::with_capacity(raw.len() + (raw.len() / 65535 + 1) * 5 + 6);
    zlib.push(0x78);
    zlib.push(0x01);
    let mut pos = 0;
    while pos < raw.len() {
        let len = (raw.len() - pos).min(65535);
        let is_final = if pos + len >= raw.len() { 1u8 } else { 0u8 };
        zlib.push(is_final);
        let len16 = len as u16;
        zlib.extend_from_slice(&len16.to_le_bytes());
        zlib.extend_from_slice(&(!len16).to_le_bytes());
        zlib.extend_from_slice(&raw[pos..pos + len]);
        pos += len;
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut out = Vec::with_capacity(zlib.len() + 64);
    out.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    write_png_chunk(&mut out, b"IHDR", &ihdr);
    write_png_chunk(&mut out, b"IDAT", &zlib);
    write_png_chunk(&mut out, b"IEND", &[]);
    out
}

fn write_png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32_png(kind, data);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn adler32(data: &[u8]) -> u32 {
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for &b in data {
        s1 = (s1 + b as u32) % 65521;
        s2 = (s2 + s1) % 65521;
    }
    (s2 << 16) | s1
}

fn crc32_png(kind: &[u8; 4], data: &[u8]) -> u32 {
    let mut c: u32 = 0xffff_ffff;
    for &b in kind.iter().chain(data.iter()) {
        c ^= b as u32;
        for _ in 0..8 {
            c = if (c & 1) != 0 {
                (c >> 1) ^ 0xedb8_8320
            } else {
                c >> 1
            };
        }
    }
    !c
}
