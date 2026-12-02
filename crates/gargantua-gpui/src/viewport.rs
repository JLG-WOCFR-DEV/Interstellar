use std::{
    sync::{Arc, mpsc},
    time::Instant,
};

use gargantua_core::{
    BakedAssets, CameraController, QualityPilot, QualityPreset, SchwarzschildTables, Settings,
    StarCatalog, bake_all_sky_assets, build_schwarzschild_tables,
};
use gargantua_wgpu::GargantuaRenderer;
use gpui_kit::*;
use gpui_wgpu::{WgpuContext, WgpuDynamicTexture, wgpu_context};

pub enum AssetMessage {
    Tables(SchwarzschildTables, f64),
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
    pub sky_bake_ms: Option<f64>,
    pub tables_bake_ms: Option<f64>,
    pub last_frame_ms: f32,
    pub fps: f32,
    fps_frames: u32,
    fps_window_start: Instant,
    pub used_cache: bool,
    pub init_error: Option<String>,
}

impl GpuViewport {
    pub fn new(sky_res: u32) -> Self {
        let (tx, rx) = mpsc::channel();
        // Bake Schwarzschild tables and HYG 83k-star cubemaps off the UI thread.
        std::thread::Builder::new()
            .name("gargantua-assets".into())
            .spawn(move || {
                let t0 = Instant::now();
                let tables = build_schwarzschild_tables();
                let tables_ms = t0.elapsed().as_secs_f64() * 1000.0;
                let _ = tx.send(AssetMessage::Tables(tables, tables_ms));

                let t1 = Instant::now();
                let catalog = StarCatalog::embedded_hyg();
                let sky = bake_all_sky_assets(sky_res, &catalog);
                let sky_ms = t1.elapsed().as_secs_f64() * 1000.0;
                let _ = tx.send(AssetMessage::Sky(sky, sky_ms));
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
            sky_bake_ms: None,
            tables_bake_ms: None,
            last_frame_ms: 0.0,
            fps: 0.0,
            fps_frames: 0,
            fps_window_start: now,
            used_cache: false,
            init_error: None,
        }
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

    fn ensure_gpu(
        &mut self,
        out_w: u32,
        out_h: u32,
        scale: f32,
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
            self.context = Some(ctx.clone());
        }

        let sw = ((out_w as f32 * scale).round() as u32).max(2);
        let sh = ((out_h as f32 * scale).round() as u32).max(2);

        if self.renderer.is_none() {
            let renderer = GargantuaRenderer::new(
                Arc::clone(&ctx.device),
                Arc::clone(&ctx.queue),
                ctx.color_texture_format(),
                sw,
                sh,
            )?;
            self.renderer = Some(renderer);
            self.init_error = None;
        } else if let Some(r) = self.renderer.as_mut() {
            r.resize(sw, sh);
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
                    AssetMessage::Tables(tables, ms) => {
                        r.upload_tables(&tables);
                        self.tables_bake_ms = Some(ms);
                    }
                    AssetMessage::Sky(assets, ms) => {
                        r.upload_sky_assets(&assets);
                        self.sky_bake_ms = Some(ms);
                    }
                }
            }
        }

        Ok(true)
    }

    pub fn render_and_paint(
        &mut self,
        bounds: Bounds<Pixels>,
        window: &mut Window,
        settings: &Settings,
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

        match self.ensure_gpu(out_w, out_h, scale) {
            Ok(true) => {}
            Ok(false) => return,
            Err(e) => {
                self.init_error = Some(format!("Erreur WebGPU : {e}"));
                return;
            }
        }

        let now = Instant::now();
        let delta_ms = (now.duration_since(self.last_frame_time).as_secs_f64() * 1000.0)
            .clamp(0.5, 100.0);
        self.last_frame_time = now;
        let now_ms = self.now_ms();

        let (sw, sh) = self.scene_size();
        let state = camera.step(
            settings,
            now_ms,
            delta_ms,
            sw,
            sh,
            base_steps,
            pilot.motion_scale,
        );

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
                }
            }
        }
        let cpu_encode_ms = frame_start.elapsed().as_secs_f32() * 1000.0;
        self.last_frame_ms = delta_ms as f32;

        // Feed auto-quality pilot when assets are ready.
        if self.assets_ready() {
            let (resized, _) = pilot.observe(
                delta_ms as f32,
                now_ms,
                state.moving,
                settings.quality == QualityPreset::Auto,
                settings.kerr_visual(),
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
