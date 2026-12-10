use std::sync::Arc;

use anyhow::{Context, Result};
use gargantua_core::RenderState;

use crate::renderer::GargantuaRenderer;

pub struct HeadlessGpu {
    pub adapter_info: wgpu::AdapterInfo,
    pub device: Arc<wgpu::Device>,
    pub queue: Arc<wgpu::Queue>,
    pub renderer: GargantuaRenderer,
    pub output_tex: wgpu::Texture,
    pub output_view: wgpu::TextureView,
    pub width: u32,
    pub height: u32,
}

impl HeadlessGpu {
    pub fn new(width: u32, height: u32) -> Result<Self> {
        pollster::block_on(Self::new_async(width, height, false))
    }

    /// Same adapter with the limits GPUI Fast requests for its shared device
    /// (`downlevel_defaults`: 32 color bytes per sample, 4 storage buffers).
    pub fn new_gpui_limits(width: u32, height: u32) -> Result<Self> {
        pollster::block_on(Self::new_async(width, height, true))
    }

    async fn new_async(width: u32, height: u32, gpui_limits: bool) -> Result<Self> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: None,
                force_fallback_adapter: false,
                apply_limit_buckets: false,
            })
            .await
            .context("No hardware WebGPU/Vulkan adapter found")?;
        let adapter_info = adapter.get_info();

        let adapter_limits = adapter.limits();
        let mut limits = if gpui_limits {
            wgpu::Limits::downlevel_defaults()
        } else {
            wgpu::Limits::default()
        };
        if !gpui_limits && adapter_limits.max_color_attachment_bytes_per_sample >= 64 {
            limits.max_color_attachment_bytes_per_sample = 64;
        }
        let limits = limits
            .using_resolution(adapter_limits.clone())
            .using_alignment(adapter_limits);

        let mut features = wgpu::Features::empty();
        if adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            features |= wgpu::Features::TIMESTAMP_QUERY;
        }

        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("gargantua_headless"),
                required_features: features,
                required_limits: limits,
                memory_hints: wgpu::MemoryHints::Performance,
                trace: wgpu::Trace::Off,
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
            })
            .await
            .context("Failed to request wgpu device")?;
        let device = Arc::new(device);
        let queue = Arc::new(queue);

        let format = wgpu::TextureFormat::Rgba8Unorm;
        let renderer = GargantuaRenderer::new(
            Arc::clone(&device),
            Arc::clone(&queue),
            format,
            width,
            height,
        )?;
        let output_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("headless_output"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let output_view = output_tex.create_view(&wgpu::TextureViewDescriptor::default());

        Ok(Self {
            adapter_info,
            device,
            queue,
            renderer,
            output_tex,
            output_view,
            width,
            height,
        })
    }

    pub fn render_and_read_rgba(&mut self, state: &RenderState) -> Result<Vec<u8>> {
        self.renderer
            .render_to_view(&self.output_view, self.width, self.height, state);

        let padded_bpr = (self.width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buf_size = (padded_bpr * self.height) as u64;
        let readback = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("headless_readback"),
            size: buf_size,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &self.output_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &readback,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_bpr),
                    rows_per_image: Some(self.height),
                },
            },
            wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit(std::iter::once(enc.finish()));

        let slice = readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        let _ = self.device.poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: None,
        });
        rx.recv()??;

        let data = slice.get_mapped_range()?;
        let mut out = vec![0u8; (self.width * self.height * 4) as usize];
        for y in 0..self.height as usize {
            let src_start = y * padded_bpr as usize;
            let dst_start = y * (self.width as usize * 4);
            out[dst_start..dst_start + (self.width as usize * 4)]
                .copy_from_slice(&data[src_start..src_start + (self.width as usize * 4)]);
        }
        drop(data);
        readback.unmap();
        Ok(out)
    }

    pub fn poll_wait(&self) {
        let _ = self.device.poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: None,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::renderer::{CacheLayout, CachePreference};
    use gargantua_core::{
        CameraController, Metric, Settings, StarCatalog, bake_all_sky_assets,
        build_schwarzschild_tables,
    };

    #[test]
    fn headless_renders_kerr_and_schwarzschild_on_gpu() {
        let mut gpu = HeadlessGpu::new(320, 180).expect("headless GPU init");
        let catalog = StarCatalog::embedded_hyg();
        let sky = bake_all_sky_assets(1024, &catalog);
        let tables = build_schwarzschild_tables();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        assert!(gpu.renderer.assets_ready());

        // 1. Kerr Interstellar preset
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let state = cam.step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6);
        let kerr_rgba = gpu.render_and_read_rgba(&state).expect("kerr render");
        let kerr_mean: f64 = kerr_rgba
            .chunks_exact(4)
            .map(|p| (p[0] as f64 + p[1] as f64 + p[2] as f64) / 3.0)
            .sum::<f64>()
            / (320.0 * 180.0);
        assert!(
            kerr_mean > 5.0 && kerr_mean < 240.0,
            "unexpected Kerr mean luma: {kerr_mean}"
        );

        // 2. Schwarzschild with tables + ray cache
        settings.metric = Metric::Schwarzschild;
        cam.reset_accum();
        let state = cam.step(&settings, 100.0, 16.0, 320, 180, 120.0, 0.6);
        let sch_rgba = gpu
            .render_and_read_rgba(&state)
            .expect("schwarzschild render");
        let sch_mean: f64 = sch_rgba
            .chunks_exact(4)
            .map(|p| (p[0] as f64 + p[1] as f64 + p[2] as f64) / 3.0)
            .sum::<f64>()
            / (320.0 * 180.0);
        assert!(
            sch_mean > 5.0 && sch_mean < 240.0,
            "unexpected Schwarzschild mean luma: {sch_mean}"
        );

        // Verify ray cache was built when supported
        if gpu.renderer.cache_stats().supported {
            assert!(gpu.renderer.cache_stats().builds >= 1);
        }
    }

    fn baked() -> (gargantua_core::BakedAssets, gargantua_core::SchwarzschildTables) {
        let catalog = StarCatalog::embedded_hyg();
        (bake_all_sky_assets(1024, &catalog), build_schwarzschild_tables())
    }

    /// One fresh frame (no history) through the ray cache.
    fn cached_frame(gpu: &mut HeadlessGpu, settings: &Settings, spin: f32) -> Vec<u8> {
        let (w, h) = (gpu.width, gpu.height);
        let mut cam = CameraController::default();
        let mut state = cam.step(settings, 0.0, 16.0, w, h, 120.0, 0.6);
        state.spin = spin;
        state.sample_count = 1;
        state.use_cache = true;
        state.moving = false;
        state.reuse_scene = false;
        gpu.renderer.reset_history();
        gpu.renderer.invalidate();
        gpu.render_and_read_rgba(&state).expect("cached render")
    }

    #[test]
    fn storage_cache_matches_attachment_cache() {
        let mut gpu = HeadlessGpu::new(320, 180).expect("headless GPU init");
        if gpu.renderer.cache_stats().supported == false
            || gpu.device.limits().max_color_attachment_bytes_per_sample < 64
        {
            eprintln!("adapter lacks 64-byte color attachments; skipping comparison");
            return;
        }
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let kerr = Settings::interstellar();
        let mut sch = Settings::interstellar();
        sch.metric = Metric::Schwarzschild;
        for (settings, spin, name) in [(&kerr, 0.6, "kerr 0.6"), (&kerr, 0.998, "kerr 0.998"), (&sch, 0.0, "schwarzschild")] {
            gpu.renderer.set_cache_preference(CachePreference::Auto);
            let attachments = cached_frame(&mut gpu, settings, spin);
            let auto = gpu.renderer.cache_stats().layout;
            assert!(matches!(auto, Some(CacheLayout::Full | CacheLayout::Compact)), "{name}: {auto:?}");
            gpu.renderer.set_cache_preference(CachePreference::Storage);
            let storage = cached_frame(&mut gpu, settings, spin);
            assert_eq!(gpu.renderer.cache_stats().layout, Some(CacheLayout::Storage), "{name}");
            let differing = attachments.iter().zip(&storage).filter(|(a, b)| a != b).count();
            assert_eq!(differing, 0, "{name}: storage cache differs from {auto:?} in {differing} bytes");
        }
    }

    #[test]
    fn gpui_limits_use_the_storage_cache() {
        let mut gpu = HeadlessGpu::new_gpui_limits(320, 180).expect("headless GPU init");
        assert_eq!(gpu.device.limits().max_color_attachment_bytes_per_sample, 32);
        assert!(gpu.renderer.cache_stats().supported, "storage cache available on downlevel limits");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let settings = Settings::interstellar();
        let first = cached_frame(&mut gpu, &settings, 0.6);
        let stats = gpu.renderer.cache_stats();
        assert_eq!(stats.layout, Some(CacheLayout::Storage));
        assert_eq!(stats.bytes, 320 * 180 * 16 * 4);
        let builds = stats.builds;
        // Unchanged view: shade from the cache without tracing again.
        let mut cam = CameraController::default();
        let mut state = cam.step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6);
        state.spin = 0.6;
        state.sample_count = 1;
        state.use_cache = true;
        state.moving = false;
        state.reuse_scene = false;
        gpu.renderer.reset_history();
        let again = gpu.render_and_read_rgba(&state).expect("cached shade");
        assert_eq!(gpu.renderer.cache_stats().builds, builds, "shade-only frame");
        assert_eq!(first, again);
        let mean: f64 = first.chunks_exact(4).map(|p| (p[0] as f64 + p[1] as f64 + p[2] as f64) / 3.0).sum::<f64>() / (320.0 * 180.0);
        assert!(mean > 5.0 && mean < 240.0, "mean luma {mean}");
    }

    /// The wormhole through naga, with the gpui limits: Gargantua seen
    /// through the throat from the other universe, then from past the far
    /// mouth, and the mouth seen by the orbit camera.
    #[test]
    fn wormhole_renders_natively() {
        use gargantua_core::CameraMode;
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let luma = |rgba: &[u8], x0: u32, x1: u32, y0: u32, y1: u32| {
            let mut sum = 0.0;
            for y in y0..y1 {
                for x in x0..x1 {
                    let i = ((y * w + x) * 4) as usize;
                    sum += (rgba[i] as f64 + rgba[i + 1] as f64 + rgba[i + 2] as f64) / 3.0;
                }
            }
            sum / ((x1 - x0) * (y1 - y0)) as f64
        };
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.set_mode(&mut settings, CameraMode::Wormhole, 0.0);
        for (l, side) in [(3.5, 4u8), (-3.0, 5), (-7.0, 3)] {
            cam.worm_l = l;
            cam.reset_accum();
            let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            assert_eq!(state.worm, side, "side at l = {l}");
            // A body in the scene turns the ray cache off in the renderer.
            assert!(state.probe);
            let rgba = gpu.render_and_read_rgba(&state).expect("wormhole render");
            let all = luma(&rgba, 0, w, 0, h);
            if l > 0.0 {
                // From the other universe, Gargantua is small, at the centre
                // of the throat, against stars.
                let centre = luma(&rgba, w / 2 - 12, w / 2 + 12, h / 2 - 6, h / 2 + 6);
                assert!(
                    centre > 2.0 * all && all < 40.0,
                    "l = {l}: centre {centre}, mean {all}"
                );
            } else {
                // Past the throat the disk spans the view across its middle.
                let band = luma(&rgba, 0, w, h / 2 - 12, h / 2 + 12);
                let top = luma(&rgba, 0, w, 0, 20);
                assert!(
                    all > 20.0 && band > 2.0 * top,
                    "l = {l}: band {band}, top {top}, mean {all}"
                );
            }
        }
        let mut settings = Settings::interstellar();
        settings.worm = true;
        let mut cam = CameraController::default();
        let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        assert_eq!(state.worm, 3);
        let rgba = gpu.render_and_read_rgba(&state).expect("orbit render");
        let mean = luma(&rgba, 0, w, 0, h);
        assert!(mean > 5.0 && mean < 240.0, "orbit mean luma {mean}");
    }

    /// The ocean planet through naga, with the gpui limits: the planet
    /// camera frames the planet's limb low in the view with Gargantua
    /// rising above it, and the orbit camera renders with the planet on.
    #[test]
    fn planet_renders_natively() {
        use gargantua_core::CameraMode;
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let luma = |rgba: &[u8], x0: u32, x1: u32, y0: u32, y1: u32| {
            let mut sum = 0.0;
            for y in y0..y1 {
                for x in x0..x1 {
                    let i = ((y * w + x) * 4) as usize;
                    sum += (rgba[i] as f64 + rgba[i + 1] as f64 + rgba[i + 2] as f64) / 3.0;
                }
            }
            sum / ((x1 - x0) * (y1 - y0)) as f64
        };
        let mut settings = Settings::interstellar();
        settings.worm = true;
        let mut cam = CameraController::default();
        cam.set_mode(&mut settings, CameraMode::Planet, 0.0);
        assert!(
            !settings.worm_visible(),
            "the planet camera removes the wormhole"
        );
        let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        assert!(state.planet && state.probe && state.worm == 0);
        let rgba = gpu.render_and_read_rgba(&state).expect("planet render");
        // Same view without the planet: the bottom of the frame changes
        // (planet body and atmosphere), Gargantua above it barely does.
        let mut bare = state.clone();
        bare.planet = false;
        bare.probe = false;
        let without = gpu.render_and_read_rgba(&bare).expect("bare render");
        let diff = |y0: u32, y1: u32| {
            let (a, b) = (
                &rgba[(y0 * w * 4) as usize..(y1 * w * 4) as usize],
                &without[(y0 * w * 4) as usize..(y1 * w * 4) as usize],
            );
            a.iter()
                .zip(b)
                .map(|(x, y)| (*x as f64 - *y as f64).abs())
                .sum::<f64>()
                / a.len() as f64
        };
        let (top, bottom) = (diff(0, h / 3), diff(2 * h / 3, h));
        let disk = luma(&rgba, 0, w, h / 3, h / 2);
        let ground = luma(&rgba, 0, w, 2 * h / 3, h);
        assert!(
            bottom > 10.0 && bottom > 4.0 * top && disk > 1.5 * ground,
            "planet diff top {top} bottom {bottom}, disk {disk}, ground {ground}"
        );
        let mut settings = Settings::interstellar();
        settings.planet = true;
        let mut cam = CameraController::default();
        let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        assert!(state.planet && state.worm == 0);
        let rgba = gpu.render_and_read_rgba(&state).expect("orbit render");
        let mean = luma(&rgba, 0, w, 0, h);
        assert!(mean > 5.0 && mean < 240.0, "orbit mean luma {mean}");
    }
}
