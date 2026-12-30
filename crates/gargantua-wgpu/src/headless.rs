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

    /// Same adapter with the limits and features GPUI Fast requests for its
    /// shared device (`downlevel_defaults`: 32 color bytes per sample, 4 storage
    /// buffers; no timestamp queries).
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
        if !gpui_limits && adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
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
        let output_tex = output_texture(&device, format, width, height);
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

    /// Same renderer drawing into `format`, of four bytes a pixel.
    pub fn with_format(mut self, format: wgpu::TextureFormat) -> Self {
        self.renderer.set_output_format(format);
        self.output_tex = output_texture(&self.device, format, self.width, self.height);
        self.output_view = self.output_tex.create_view(&wgpu::TextureViewDescriptor::default());
        self
    }

    /// Adds up the instants of a picture (`film::Film`) and reads it.
    pub fn expose(&mut self, instants: &[RenderState]) -> Result<Vec<u8>> {
        let (last, first) = instants.split_last().context("a picture of no instant")?;
        self.renderer.reset_history();
        for state in first {
            self.renderer.render_to_view(&self.output_view, self.width, self.height, state);
            // One at a time, so that the desktop gets its turn on the GPU.
            self.poll_wait();
        }
        self.render_and_read_rgba(last)
    }

    /// The picture of `state` alone, nothing of the hole held from the ones
    /// before: four bytes a pixel, as the output format packs them.
    pub fn render_and_read_rgba(&mut self, state: &RenderState) -> Result<Vec<u8>> {
        let state = &RenderState { hold: false, ..state.clone() };
        self.renderer
            .render_to_view(&self.output_view, self.width, self.height, state);
        self.read_output()
    }

    /// The last picture, as RGBA8.
    pub fn read_output(&self) -> Result<Vec<u8>> {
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

fn output_texture(device: &wgpu::Device, format: wgpu::TextureFormat, width: u32, height: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("headless_output"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use gargantua_core::World;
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

        // 2. Schwarzschild in Physique, with tables + ray cache
        settings.metric = Metric::Schwarzschild;
        settings.style = gargantua_core::ImageStyle::Physics;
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

    /// GPU times read back once the frame is done (the completion thread sends
    /// its own shortly after the GPU finishes).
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

    /// Frames timed on the GPU come back with their tags; converged images do not.
    fn timed_frames(gpu: &mut HeadlessGpu) -> Vec<f32> {
        let (assets, tables) = baked();
        gpu.renderer.upload_sky_assets(&assets);
        gpu.renderer.upload_tables(&tables);
        let (w, h) = (gpu.width, gpu.height);
        let settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        state.use_cache = false;
        state.reuse_scene = false;
        let mut times = Vec::new();
        for i in 0..12_u64 {
            gpu.renderer.time_next_frame(100 + i);
            gpu.render_and_read_rgba(&state).expect("timed render");
            let got = next_gpu_times(gpu);
            assert_eq!(got.len(), 1, "frame {i}: {got:?}");
            assert_eq!(got[0].1, 100 + i);
            times.push(got[0].0);
        }
        // A converged image is only re-presented: not a measure of the frame.
        state.reuse_scene = true;
        gpu.renderer.time_next_frame(999);
        gpu.render_and_read_rgba(&state).expect("reused render");
        gpu.poll_wait();
        std::thread::sleep(std::time::Duration::from_millis(50));
        assert!(gpu.renderer.take_gpu_times().is_empty());
        // Untimed frames report nothing.
        state.reuse_scene = false;
        gpu.render_and_read_rgba(&state).expect("untimed render");
        gpu.poll_wait();
        std::thread::sleep(std::time::Duration::from_millis(50));
        assert!(gpu.renderer.take_gpu_times().is_empty());
        times.sort_by(f32::total_cmp);
        assert!(times[0] > 0.01 && times[times.len() - 1] < 2000.0, "{times:?}");
        times
    }

    #[test]
    fn gpu_frame_timing() {
        use crate::GpuTimingSource;
        let mut gpu = HeadlessGpu::new(640, 360).expect("headless GPU init");
        let stamps = gpu.device.features().contains(wgpu::Features::TIMESTAMP_QUERY);
        let source = gpu.renderer.gpu_timing();
        assert_eq!(
            source,
            Some(if stamps { GpuTimingSource::Timestamps } else { GpuTimingSource::Completion })
        );
        let first = timed_frames(&mut gpu);
        eprintln!("{source:?}: median {:.2} ms {first:?}", first[first.len() / 2]);

        // GPUI's device has no timestamp queries: completion time stands in.
        let mut gpu = HeadlessGpu::new_gpui_limits(640, 360).expect("headless GPU init");
        assert_eq!(gpu.renderer.gpu_timing(), Some(GpuTimingSource::Completion));
        let done = timed_frames(&mut gpu);
        eprintln!("Completion: median {:.2} ms {done:?}", done[done.len() / 2]);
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
        sch.style = gargantua_core::ImageStyle::Physics;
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

    /// A hole that does not turn is Kerr's of zero spin, with the same gas, from
    /// afar and from within, traced at once or from the cache. In comparison
    /// each half is the hole it names.
    #[test]
    fn schwarzschild_has_the_gas_of_kerr() {
        let (w, h) = (320, 180);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut draw = |metric, spin, compare, orbit: [f64; 3], direct: bool, simple: bool| {
            let mut settings = Settings::interstellar();
            (settings.metric, settings.spin, settings.compare) = (metric, spin, compare);
            settings.expo_auto = false;
            if simple {
                (settings.bloom_on, settings.film_burn) = (false, false);
                (settings.ana, settings.ghost, settings.ca, settings.vig) = (false, false, false, false);
            }
            let mut cam = CameraController::default();
            cam.reset_interstellar();
            (cam.yaw, cam.pitch, cam.dist) = (orbit[0], orbit[1], orbit[2]);
            cam.disk_time = 37.0;
            let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            (state.sample_count, state.jx, state.jy, state.history_weight) = (1, 0.0, 0.0, 0.0);
            (state.reuse_scene, state.moving, state.use_cache) = (false, direct, !direct);
            state.burst = [0.0; 4];
            gpu.renderer.set_two_scales(!simple);
            gpu.renderer.set_ring(!simple);
            gpu.renderer.reset_history();
            (state.gas_depth(), gpu.render_and_read_rgba(&state).expect("view"))
        };
        let gap = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
        for (orbit, depth) in [([0.28, 0.06, 17.5], 0.0), ([0.28, 0.09, 7.5], 1.0), ([0.9, 0.12, 4.6], 1.0), ([2.0, 1.1, 6.0], 0.3)] {
            for direct in [true, false] {
                let (gas, still) = draw(Metric::Schwarzschild, 0.6, false, orbit, direct, false);
                let (_, kerr) = draw(Metric::Kerr, 0.0, false, orbit, direct, false);
                let (_, turning) = draw(Metric::Kerr, 0.6, false, orbit, direct, false);
                assert!(if depth == 0.0 { gas == 0.0 } else { gas >= depth }, "{orbit:?}: gas {gas}");
                assert!(gap(&still, &kerr) <= 1, "{orbit:?} direct {direct}: {} apart", gap(&still, &kerr));
                assert!(gap(&still, &turning) > 20, "{orbit:?}: the spin still shows");
            }
            let (_, both) = draw(Metric::Schwarzschild, 0.6, true, orbit, true, true);
            let (_, left) = draw(Metric::Schwarzschild, 0.6, false, orbit, true, true);
            let (_, right) = draw(Metric::Kerr, 0.6, false, orbit, true, true);
            // The sky of a pixel next to the seam reads its neighbour, and a ray
            // that winds around the hole feels how its pipeline rounds.
            let far = (0..(w * h) as usize).filter(|i| {
                let x = i % w as usize;
                let half = if x < w as usize / 2 { &left } else { &right };
                x.abs_diff(w as usize / 2) > 2 && gap(&both[i * 4..i * 4 + 3], &half[i * 4..i * 4 + 3]) > 1
            });
            let far = far.count();
            assert!(far < 10, "{orbit:?}: {far} pixels of the comparison are off");
        }
    }

    /// DET10: a thin blue line crosses the sky, level with the arc or the disk,
    /// whatever the size of the picture.
    #[test]
    fn the_lens_draws_a_thin_streak() {
        for (w, h) in [(640, 360), (960, 540)] {
            let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
            let (sky, tables) = baked();
            gpu.renderer.upload_sky_assets(&sky);
            gpu.renderer.upload_tables(&tables);
            let mut draw = |on: bool| {
                let mut settings = Settings::interstellar();
                settings.ana = on;
                let mut cam = CameraController::default();
                cam.reset_interstellar();
                cam.disk_time = 37.0;
                let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                (state.sample_count, state.jx, state.jy, state.history_weight) = (1, 0.0, 0.0, 0.0);
                (state.reuse_scene, state.moving) = (false, false);
                gpu.renderer.reset_history();
                gpu.render_and_read_rgba(&state).expect("view")
            };
            let (with, without) = (draw(true), draw(false));
            // How much bluer each row of the sky is, left of the disk.
            let rows: Vec<f64> = (0..h).map(|y| {
                let row = (0..w / 8).map(|x| {
                    let i = ((y * w + x) * 4 + 2) as usize;
                    with[i] as f64 - without[i] as f64
                });
                row.sum::<f64>() / (w / 8) as f64
            }).collect();
            let peak = (0..rows.len()).max_by(|a, b| rows[*a].total_cmp(&rows[*b])).unwrap();
            let lit = rows.iter().filter(|v| **v > 0.5 * rows[peak]).count();
            eprintln!("{w}x{h}: row {peak}, {:.1} levels, {lit} rows", rows[peak]);
            assert!(rows[peak] > 4.0, "the streak shows ({:.1})", rows[peak]);
            assert!(lit as u32 <= h / 40, "it is thin ({lit} rows)");
            assert!((0.2..0.5).contains(&(peak as f64 / h as f64)), "level with the arc or the disk (row {peak})");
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
    /// camera frames the planet on the left of the view with Gargantua on
    /// its right, and the orbit camera renders with the planet on.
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
        // Same view without the planet: the left of the frame changes
        // (planet body and atmosphere), Gargantua on its right barely does.
        // Planet views never take the film's glare, the bare one would.
        gpu.renderer.set_film_look(false);
        let mut bare = state.clone();
        bare.planet = false;
        bare.probe = false;
        let without = gpu.render_and_read_rgba(&bare).expect("bare render");
        let diff = |x0: u32, x1: u32| {
            let mut sum = 0.0;
            for y in 0..h {
                for i in ((y * w + x0) * 4) as usize..((y * w + x1) * 4) as usize {
                    sum += (rgba[i] as f64 - without[i] as f64).abs();
                }
            }
            sum / ((x1 - x0) * h * 4) as f64
        };
        let (right, left) = (diff(2 * w / 3, w), diff(0, w / 3));
        // Its rim is brown smoke: the disk is judged on its hottest patch.
        let disk = (0..54)
            .map(|k| (w / 2 + k % 6 * (w / 12), k / 6 * (h / 9)))
            .map(|(x, y)| luma(&rgba, x, x + w / 12, y, y + h / 9))
            .fold(0.0, f64::max);
        let ground = luma(&rgba, 0, w / 3, 0, h);
        assert!(
            left > 10.0 && left > 4.0 * right && disk > 1.5 * ground,
            "planet diff right {right} left {left}, disk {disk}, ground {ground}"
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

    /// The frozen planet and the desert with the gpui limits, down on them: another
    /// scene than the ocean seen from there, the same from its own pipeline and
    /// from the general one; and the ocean is itself again afterwards.
    #[test]
    fn lands_render_natively() {
        use gargantua_core::{Destination, Shot};
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        gpu.renderer.set_ship(false);
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let ocean = Destination::find("planet").unwrap();
        cam.travel(&mut settings, ocean, 0.0, false);
        let sea = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        let before = gpu.render_and_read_rgba(&sea).expect("ocean");
        for (world, shot) in [(World::Ice, "ice-cliffs"), (World::Sand, "sand-dunes")] {
            cam.shoot(&mut settings, Shot::find(shot).unwrap(), 0.0, false);
            let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            assert!(state.planet && state.world == world);
            // The land on either side, in the lower half of the picture.
            let mut sides = |change: &dyn Fn(&mut gargantua_core::RenderState)| {
                let mut state = state.clone();
                change(&mut state);
                let rgba = gpu.render_and_read_rgba(&state).expect("a view of the land");
                [(0, w / 4), (3 * w / 4, w)].map(|(x0, x1)| {
                    (h / 2..h)
                        .flat_map(|y| (x0..x1).map(move |x| ((y * w + x) * 4) as usize))
                        .map(|i| (rgba[i] as f64 + rgba[i + 1] as f64 + rgba[i + 2] as f64) / 3.0)
                        .collect::<Vec<f64>>()
                })
            };
            let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
            // Pixel by pixel: two scenes may well be as bright as each other.
            let gap = |a: &[f64], b: &[f64]| mean(&a.iter().zip(b).map(|(a, b)| (a - b).abs()).collect::<Vec<_>>());
            let land = sides(&|_| {});
            let general = sides(&|s| s.jets = true);
            let wet = sides(&|s| s.world = World::Ocean);
            for i in 0..2 {
                let (light, other, same) = (mean(&land[i]), gap(&land[i], &wet[i]), (mean(&land[i]) - mean(&general[i])).abs());
                eprintln!("{shot} {light:.1}, from the ocean {other:.1}, from the general pipeline {same:.1}");
                assert!(light > 40.0 && other > 8.0 && same < 3.0);
            }
        }
        let after = gpu.render_and_read_rgba(&sea).expect("ocean again");
        let moved = before.iter().zip(&after).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
        assert!(moved <= 2, "the ocean changed by {moved}");
    }

    /// The Pillars of Creation: the same state twice gives the same picture, dark
    /// pillars in front of blue gas; and the hole is as it was once back.
    #[test]
    fn nebula_renders_natively() {
        use gargantua_core::Destination;
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut settings = Settings::interstellar();
        let hole = CameraController::default().step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        let before = gpu.render_and_read_rgba(&hole).expect("orbit render");

        let mut cam = CameraController::default();
        cam.travel(&mut settings, Destination::find("nebula").unwrap(), 0.0, false);
        let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        assert!(state.nebula && !state.probe && !state.use_cache);
        let picture = gpu.render_and_read_rgba(&state).expect("nebula render");
        assert!(picture == gpu.render_and_read_rgba(&state).expect("nebula render"), "the same state renders the same image");
        // Mean colour of a rectangle, in shares of the picture.
        let mean = |[x0, x1, y0, y1]: [f64; 4]| {
            let (mut sum, mut n) = ([0.0; 3], 0.0);
            for y in (y0 * h as f64) as u32..(y1 * h as f64) as u32 {
                for x in (x0 * w as f64) as u32..(x1 * w as f64) as u32 {
                    let i = ((y * w + x) * 4) as usize;
                    (0..3).for_each(|k| sum[k] += picture[i + k] as f64);
                    n += 1.0;
                }
            }
            sum.map(|x| x / n)
        };
        let (pillar, gas) = (mean([0.45, 0.54, 0.6, 0.8]), mean([0.36, 0.60, 0.05, 0.2]));
        assert!(pillar[0] > 1.3 * pillar[2], "warm dust: {pillar:?}");
        assert!(gas[2] > 1.5 * gas[0] && gas[2] > 1.5 * pillar[2], "blue gas: {gas:?}, dust {pillar:?}");

        gpu.renderer.reset_history();
        assert!(before == gpu.render_and_read_rgba(&hole).expect("orbit render"), "the hole changed");
    }

    /// The pillars in the sky of the hole (NEB5): they show, with the light shifted
    /// or not, from the stars drawn as points or baked; the sky behind the camera
    /// stays as it was, stars included, and so does everything once they are off.
    #[test]
    fn pillars_behind_the_hole() {
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        for (doppler, point_stars) in [(false, 1), (true, 1), (false, 0)] {
            let mut settings = Settings::interstellar();
            (settings.doppler, settings.point_stars) = (doppler, point_stars);
            let mut draw = |pillars, away: bool| {
                settings.pillars = pillars;
                let mut state = CameraController::default().step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                assert_eq!(state.pillars, pillars);
                if away {
                    // Its back to the hole: right and back of the camera turn round.
                    for i in [0, 1, 2, 6, 7, 8] {
                        state.cam_rot[i] = -state.cam_rot[i];
                    }
                }
                gpu.renderer.reset_history();
                gpu.render_and_read_rgba(&state).expect("render")
            };
            let (before, behind) = (draw(false, false), draw(false, true));
            let (with, behind_with) = (draw(true, false), draw(true, true));
            assert!(with == draw(true, false), "the same state renders the same image");
            // The gas on the left of the pillars, over the disk.
            let blue = |picture: &[u8]| {
                let at = |x: u32, y: u32| ((y * w + x) * 4) as usize;
                let place = (4..30).flat_map(|y| (40..130).map(move |x| (x, y)));
                place.map(|(x, y)| picture[at(x, y) + 2] as f64).sum::<f64>() / (26.0 * 90.0)
            };
            assert!(blue(&with) > blue(&before) + 10.0, "no gas: {} then {}", blue(&before), blue(&with));
            assert!(behind.iter().any(|&x| x > 60 && x < 255), "stars behind the camera");
            let moved = behind.iter().zip(&behind_with).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
            assert!(moved <= 2, "the sky behind the camera changed by {moved}");
            assert!(before == draw(false, false), "the hole changed");
        }
    }

    /// The Sun's own pipeline under gpui's limits: a disc darker and redder at
    /// the limb in white light, the corona past it in Cinema, the same image
    /// twice, and Gargantua untouched after the visit.
    #[test]
    fn sun_renders_natively() {
        use gargantua_core::{CameraMode, DESTINATIONS, ImageStyle};
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new_gpui_limits(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let px = |rgba: &[u8], x: u32, y: u32| {
            let i = ((y * w + x) * 4) as usize;
            [rgba[i] as f64, rgba[i + 1] as f64, rgba[i + 2] as f64]
        };
        // Mean colour on a ring around the image centre, radii in pixels.
        let ring = |rgba: &[u8], r0: f64, r1: f64| {
            let mut sum = [0.0; 3];
            let mut n = 0.0;
            for y in 0..h {
                for x in 0..w {
                    let r = (x as f64 + 0.5 - w as f64 / 2.0).hypot(y as f64 + 0.5 - h as f64 / 2.0);
                    if r >= r0 && r < r1 {
                        let c = px(rgba, x, y);
                        (0..3).for_each(|k| sum[k] += c[k]);
                        n += 1.0;
                    }
                }
            }
            sum.map(|v| v / n)
        };

        let mut settings = Settings::interstellar();
        let mut garg_cam = CameraController::default();
        let garg = garg_cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        let before = gpu.render_and_read_rgba(&garg).expect("orbit render");

        let mut cam = CameraController::default();
        cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "sun").unwrap(), 0.0, false);
        assert_eq!(settings.cam, CameraMode::Sun);
        // Far enough to frame the whole disc: radius asin(1/4) = 14.5 degrees,
        // 55 pixels at this field.
        cam.sun_yaw = 0.0;
        cam.sun_pitch = 0.0;
        cam.sun_dist = 4.0;
        settings.style = ImageStyle::Physics;
        let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        assert!(state.sun && !state.probe && !state.use_cache);
        let white = gpu.render_and_read_rgba(&state).expect("sun render");
        let again = gpu.render_and_read_rgba(&state).expect("sun render");
        assert!(white == again, "the same state renders the same image");
        let centre = ring(&white, 0.0, 12.0);
        let limb = ring(&white, 51.0, 54.0);
        let space = ring(&white, 75.0, 80.0);
        let luma = |c: [f64; 3]| (c[0] + c[1] + c[2]) / 3.0;
        assert!(
            luma(centre) > 150.0 && luma(centre) > 1.1 * luma(limb) && luma(space) < 12.0,
            "white light centre {centre:?} limb {limb:?} space {space:?}"
        );
        assert!(
            limb[0] / limb[2] > 1.05 * centre[0] / centre[2],
            "the limb is redder: centre {centre:?} limb {limb:?}"
        );
        // On screen the limb darkens as in a linear photograph: sun.wgsl deepens
        // it against the log tone curves. Ring at mu 0.19 to 0.37 over the
        // centre, in linear light: 0.47 to 0.61 at 550 nm (0.52 measured,
        // 0.72 before SOL5).
        let lin = |c: [f64; 3]| c.iter().map(|v| (v / 255.0).powf(2.2)).sum::<f64>();
        let dark = lin(limb) / lin(centre);
        assert!((0.5..0.7).contains(&dark), "white light limb over centre {dark} (linear)");

        settings.style = ImageStyle::Cinema;
        cam.reset_accum();
        let state = cam.step(&settings, 16.0, 16.0, w, h, 120.0, 0.6);
        let cinema = gpu.render_and_read_rgba(&state).expect("sun render");
        let halo = ring(&cinema, 58.0, 64.0);
        let disc = ring(&cinema, 0.0, 30.0);
        assert!(
            luma(halo) > luma(space) + 15.0 && disc[0] > 1.6 * disc[2],
            "Cinema corona {halo:?} over {space:?}, disc {disc:?}"
        );
        // Never a uniform disc in H-alpha: slow large-scale swell, network and
        // plage. Spread of the luma over the inner disc, in 8-bit levels.
        let (mut s1, mut s2, mut n) = (0.0, 0.0, 0.0);
        for y in 0..h {
            for x in 0..w {
                let r = (x as f64 + 0.5 - w as f64 / 2.0).hypot(y as f64 + 0.5 - h as f64 / 2.0);
                if r < 40.0 {
                    let l = luma(px(&cinema, x, y));
                    s1 += l;
                    s2 += l * l;
                    n += 1.0;
                }
            }
        }
        let spread = (s2 / n - (s1 / n) * (s1 / n)).sqrt();
        // The corona is structured, not a halo of smoke: by position angle at
        // 1.25 to 1.4 solar radii (69 to 76 pixels), dark polar holes against
        // the streamer belt, and plumes and rays all round.
        let (mut sector, mut cells) = ([[0.0f64; 2]; 36], [0.0f64; 36]);
        for y in 0..h {
            for x in 0..w {
                let (dx, dy) = (x as f64 + 0.5 - w as f64 / 2.0, y as f64 + 0.5 - h as f64 / 2.0);
                let r = dx.hypot(dy);
                if (69.0..76.0).contains(&r) {
                    let a = (dy.atan2(dx).to_degrees() + 360.0) % 360.0;
                    let k = (a / 10.0) as usize % 36;
                    sector[k][0] += luma(px(&cinema, x, y));
                    sector[k][1] += 1.0;
                }
            }
        }
        for k in 0..36 {
            cells[k] = sector[k][0] / sector[k][1].max(1.0);
        }
        // Poles: within 30 degrees of the vertical; belt: within 30 of the
        // horizontal.
        let avg = |ks: &[usize]| ks.iter().map(|&k| cells[k]).sum::<f64>() / ks.len() as f64;
        let poles = avg(&[6, 7, 8, 9, 10, 11, 24, 25, 26, 27, 28, 29]);
        let belt = avg(&[33, 34, 35, 0, 1, 2, 15, 16, 17, 18, 19, 20]);
        let m = cells.iter().sum::<f64>() / 36.0;
        let wiggle = (cells.iter().map(|c| (c - m) * (c - m)).sum::<f64>() / 36.0).sqrt() / m;
        // Measured: poles 43, belt 68, spread 0.19 (SOL4's halo: none).
        assert!(poles < 0.92 * belt && wiggle > 0.04, "corona: poles {poles} belt {belt} spread {wiggle}");
        // Looking away from the Sun from 3 solar radii: no ghost of the
        // corona, only stars and the faint gas around the camera: luma 5
        // (SOL4: 126).
        cam.reset_accum();
        let mut state = cam.step(&settings, 16.0, 16.0, w, h, 120.0, 0.6);
        look_at(&mut state, [0.0, 0.0, 3.0], [0.0, 0.0, 6.0]);
        let away = ring(&gpu.render_and_read_rgba(&state).expect("away"), 0.0, 40.0);
        assert!(luma(away) < 10.0, "a corona looking away from the Sun: {away:?}");
        // 6.5 here; 4.2 with SOL1's smooth disc, darkened limb and spots only.
        assert!(spread > 5.5, "Cinema disc too uniform: luma spread {spread}");

        // Both ends of the zoom, granules resolved or not: a NaN would spread
        // through the accumulation and the bloom and blacken the disc.
        for style in [ImageStyle::Physics, ImageStyle::Cinema] {
            settings.style = style;
            for (dist, y0, y1, r1) in [(12.0, 0, h, 8.0), (1.06, h * 3 / 4, h, f64::MAX)] {
                cam.sun_dist = dist;
                cam.reset_accum();
                let state = cam.step(&settings, 32.0, 16.0, w, h, 120.0, 0.6);
                let rgba = gpu.render_and_read_rgba(&state).expect("sun render");
                let (mut sum, mut low, mut n) = (0.0, f64::MAX, 0.0);
                for y in y0..y1 {
                    for x in 0..w {
                        let r = (x as f64 + 0.5 - w as f64 / 2.0).hypot(y as f64 + 0.5 - h as f64 / 2.0);
                        if r < r1 {
                            let l = luma(px(&rgba, x, y));
                            sum += l;
                            low = low.min(l);
                            n += 1.0;
                        }
                    }
                }
                assert!(
                    sum / n > 60.0 && low > 15.0,
                    "{style:?} at {dist} solar radii: mean {} darkest {low}",
                    sum / n
                );
            }
        }

        // Region 2's loops in profile over the limb (the `boucles` view): bright
        // strands over the sky in Cinema, in their own blended draw; none in
        // white light. Golden strands over a dark sky: counted by what they add
        // to the frame without them, not by an absolute level.
        let mut bright = [0usize; 2];
        for (k, style) in [ImageStyle::Physics, ImageStyle::Cinema].into_iter().enumerate() {
            settings.style = style;
            cam.reset_accum();
            let mut state = cam.step(&settings, 48.0, 16.0, w, h, 120.0, 0.6);
            look_at(&mut state, [0.9364, 0.9881, 0.0573], [1.0878, 0.2461, 0.1653]);
            let rgba = gpu.render_and_read_rgba(&state).expect("sun loops");
            state.sun_options[1] = 0.0;
            let bare = gpu.render_and_read_rgba(&state).expect("sun without loops");
            // The top of the arcade, clear of the disc (75 by 45 pixels): 655
            // brighter by 15 levels, the strands at 71 over a sky at 46.
            bright[k] = (50..95)
                .flat_map(|y| (130..205).map(move |x| (x, y)))
                .filter(|&(x, y)| luma(px(&rgba, x, y)) > luma(px(&bare, x, y)) + 15.0)
                .count();
        }
        eprintln!("loops over the limb, brightened pixels: {bright:?} (white light, Cinema)");
        assert!(bright[0] == 0 && bright[1] > 400, "loops: brightened pixels {bright:?} (white light, Cinema)");

        // Prominences (Cinema only): the long filament from above, a dark band
        // across the H-alpha disc, and the arch between regions 2 and 5 side-on
        // over the limb, brighter than the sky beside it.
        let mean = |rgba: &[u8], xs: std::ops::Range<u32>, ys: std::ops::Range<u32>| {
            let n = (xs.len() * ys.len()) as f64;
            ys.flat_map(|y| xs.clone().map(move |x| (x, y))).map(|(x, y)| luma(px(rgba, x, y))).sum::<f64>() / n
        };
        settings.style = ImageStyle::Cinema;
        cam.reset_accum();
        let mut state = cam.step(&settings, 48.0, 16.0, w, h, 120.0, 0.6);
        look_at(&mut state, [-0.4785, -0.1088, 1.3644], [-0.33, -0.075, 0.941]);
        let rgba = gpu.render_and_read_rgba(&state).expect("sun filament");
        let band = mean(&rgba, 152..166, 86..94);
        let disc = ring(&rgba, 40.0, 70.0);
        let disc = (disc[0] + disc[1] + disc[2]) / 3.0;
        let mut arch = [[0.0; 2]; 2];
        for (k, style) in [ImageStyle::Physics, ImageStyle::Cinema].into_iter().enumerate() {
            settings.style = style;
            cam.reset_accum();
            let mut state = cam.step(&settings, 48.0, 16.0, w, h, 120.0, 0.6);
            look_at(&mut state, [0.7914, -0.7655, 0.8679], [1.0188, -0.0774, 0.3342]);
            let rgba = gpu.render_and_read_rgba(&state).expect("sun arch");
            // The arch, then the sky at the same height above the limb.
            arch[k] = [mean(&rgba, 160..176, 72..100), mean(&rgba, 160..176, 24..52)];
        }
        // Measured: band 0.84 of the disc around it; arch 123 over a sky of 93,
        // and nothing but stars in white light.
        assert!(band < 0.9 * disc, "filament: band {band} against the disc {disc}");
        assert!(
            arch[0][0] < 5.0 && arch[1][0] > 1.15 * arch[1][1],
            "arch: {arch:?} ([arch, sky] in white light, Cinema)"
        );

        let after = gpu.render_and_read_rgba(&garg).expect("orbit render");
        assert!(before == after, "Gargantua changes after a visit to the Sun");
    }

    /// sun.wgsl's white-light photosphere sampled on a Fibonacci sphere, before
    /// tone mapping: rows of (mu, footprint), then the umbra of each region.
    const SUN_PROFILE_WGSL: &str = r#"
@group(0) @binding(8) var<storage, read_write> sunOut: array<vec4f>;
const PROFILE_N = 8192u;
const PROFILE_MU = array<f32, 11>(0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 0.0, 0.0001);
// Resolved granules, half faded, and the whole disc seen from afar.
const PROFILE_FOOT = array<f32, 3>(0.0001, 0.0013, 0.004);
@compute @workgroup_size(64) fn sunProfile(@builtin(global_invocation_id) id: vec3u) {
  let row = id.x/PROFILE_N;
  if (row >= 33u) {
    let i = i32(id.x - 33u*PROFILE_N);
    if (i >= 12) { return; }
    let c = SUN_REGION_C[i/2];
    let e = SUN_REGION_E[i/2].xyz;
    let at = normalize(c.xyz + e*c.w*select(-0.9, 0.85, i % 2 == 0));
    // Mean over the umbra core, clear of the light bridges, seen from above.
    let R = c.w*select(0.23, 0.36, i % 2 == 0)*0.06;
    let t1 = normalize(cross(at, vec3f(0.0, 1.0, 0.0)));
    var sum = vec3f(0.0);
    for (var k = 0; k < 64; k++) {
      let q = sqrt((f32(k) + 0.5)/64.0)*R;
      let a = f32(k)*2.3999632;
      let n = normalize(at + (t1*cos(a) + cross(at, t1)*sin(a))*q);
      sum += sunPhotosphere(n, n, 1.0, 1e-4, 37.0);
    }
    sunOut[id.x] = vec4f(sum/64.0, 1.0);
    return;
  }
  let s = f32(id.x % PROFILE_N);
  let mu = PROFILE_MU[row % 11u];
  let foot = PROFILE_FOOT[row/11u];
  let z = 1.0 - 2.0*(s + 0.5)/f32(PROFILE_N);
  let r = sqrt(max(1.0 - z*z, 0.0));
  let ph = s*2.3999632 + f32(row)*0.71;
  let n = vec3f(r*cos(ph), z, r*sin(ph));
  let t1 = normalize(cross(n, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.9)));
  let a = fract(s*0.618034)*6.2832;
  let v = n*mu + (t1*cos(a) + cross(n, t1)*sin(a))*sqrt(1.0 - mu*mu);
  var far = 1.0;
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    if (length(n - c.xyz) < 4.5*c.w) { far = 0.0; }
  }
  sunOut[id.x] = vec4f(sunPhotosphere(n, v, mu, foot, 37.0)/sunLimb(mu), far);
}
"#;

    /// Away from the regions the photosphere averages to sunLimb within 2 %
    /// in each band, granules resolved or not; the granulation has an rms
    /// contrast near 15 % at disc centre and fades out from afar; umbrae are
    /// nearly black; nothing is NaN at grazing incidence.
    #[test]
    fn sun_photosphere_profile() {
        const N: usize = 8192;
        let gpu = HeadlessGpu::new(8, 8).expect("headless GPU init");
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sun_profile"),
            source: wgpu::ShaderSource::Wgsl(
                (crate::renderer::scene_source() + crate::renderer::WGSL_SUN + SUN_PROFILE_WGSL).into(),
            ),
        });
        let pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sun_profile"),
            layout: None,
            module: &module,
            entry_point: Some("sunProfile"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let count = 33 * N + 64;
        let size = (count * 16) as u64;
        let out = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sun_profile_out"),
            size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sun_profile_read"),
            size,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        // The scene uniform: only the Sun's activity is read, at its default.
        let mut scene = <crate::uniforms::SceneUniform as bytemuck::Zeroable>::zeroed();
        scene.rot1_physx[3] = 1.0;
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sun_profile_uniform"),
            size: std::mem::size_of_val(&scene) as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.queue.write_buffer(&uniform, 0, bytemuck::bytes_of(&scene));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sun_profile"),
            layout: &pipe.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: out.as_entire_binding(),
                },
            ],
        });
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
        {
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: None,
                timestamp_writes: None,
            });
            pass.set_pipeline(&pipe);
            pass.set_bind_group(0, &bg, &[]);
            pass.dispatch_workgroups((count / 64) as u32, 1, 1);
        }
        enc.copy_buffer_to_buffer(&out, 0, &readback, 0, size);
        gpu.queue.submit(std::iter::once(enc.finish()));
        let slice = readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        gpu.poll_wait();
        rx.recv().unwrap().unwrap();
        let data: Vec<f32> = slice
            .get_mapped_range()
            .unwrap()
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        let px = |i: usize| [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
        let luma = |c: [f32; 4]| 0.2126 * c[0] as f64 + 0.7152 * c[1] as f64 + 0.0722 * c[2] as f64;

        assert!(data.iter().all(|v| v.is_finite()), "NaN or infinity in the photosphere");
        let mus = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
        let mut failures = Vec::new();
        for foot in 0..3 {
            for (j, mu) in mus.iter().enumerate() {
                let row = foot * 11 + j;
                let (mut sum, mut sq, mut n) = ([0.0f64; 3], 0.0, 0.0);
                for i in row * N..(row + 1) * N {
                    let c = px(i);
                    if c[3] < 0.5 {
                        continue;
                    }
                    (0..3).for_each(|k| sum[k] += c[k] as f64);
                    sq += luma(c) * luma(c);
                    n += 1.0;
                }
                let mean = sum.map(|v| v / n);
                let lm = 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2];
                let rms = (sq / n - lm * lm).max(0.0).sqrt() / lm;
                eprintln!("foot {foot} mu {mu}: mean {mean:.4?} rms {rms:.4} ({n} samples)");
                if mean.iter().any(|m| (m - 1.0).abs() >= 0.02) {
                    failures.push(format!("mean off sunLimb at mu {mu}, footprint {foot}: {mean:.4?}"));
                }
                if *mu == 1.0 && foot == 0 && !(rms > 0.11 && rms < 0.19) {
                    failures.push(format!("granulation rms {rms:.4} at disc centre"));
                }
                if *mu == 1.0 && foot == 2 && rms >= 0.02 {
                    failures.push(format!("granulation must fade from afar: rms {rms:.4}"));
                }
            }
        }
        for i in 0..12 {
            let c = px(33 * N + i);
            eprintln!("umbra {i}: {:.4}", luma(c));
            if luma(c) >= 0.06 {
                failures.push(format!("umbra {i} too bright: {c:?}"));
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }

    /// The giant waves of scene.wgsl over a patch of sea: swellAt, and how high
    /// the water stands (0 where it is flat).
    const SWELL_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> swellOut: array<vec4f>;
@compute @workgroup_size(64) fn swellMap(@builtin(global_invocation_id) id: vec3u) {
  let time = 40.0*f32(id.x/4096u);
  let yaw = 1.50 + 0.55*f32(id.x % 64u)/63.0;
  let pitch = -0.36 + 0.72*f32((id.x/64u) % 64u)/63.0;
  let q = vec3f(-cos(pitch)*cos(yaw), sin(pitch), cos(pitch)*sin(yaw));
  let w = swellAt(q, time);
  var top = 0.0;
  if (w.high > 1e-5) {
    let tip = waveTip(w, q, time);
    for (var i = 1; i < 100; i++) {
      let y = 0.02*f32(i);
      if (waveBody(w.s/w.high, y, tip) < 0.0) { top = y*w.high; }
    }
  }
  swellOut[id.x] = vec4f(w.s, w.high, w.breaks, top);
}
"#;

    /// What the compute entry of `wgsl`, added to the scene's shader, writes for
    /// n points; it reads the volume noise, or the scene's uniform if given.
    fn ask_shader(wgsl: &str, entry: &str, n: usize, scene: Option<&crate::uniforms::SceneUniform>) -> Vec<[f32; 4]> {
        let gpu = HeadlessGpu::new(8, 8).expect("headless GPU init");
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("probe"),
            source: wgpu::ShaderSource::Wgsl((crate::renderer::scene_source() + wgsl).into()),
        });
        let pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("probe"),
            layout: None,
            module: &module,
            entry_point: Some(entry),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let size = (n * 16) as u64;
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor { label: Some("probe"), size, usage, mapped_at_creation: false })
        };
        let out = buffer(wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC);
        let readback = buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ);
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let noise = crate::renderer::bake_volume_noise(device, &gpu.queue, "fill");
        let cells = crate::renderer::bake_volume_noise(device, &gpu.queue, "cells");
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("probe"),
            size: std::mem::size_of::<crate::uniforms::SceneUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut entries = vec![wgpu::BindGroupEntry { binding: 10, resource: out.as_entire_binding() }];
        if let Some(scene) = scene {
            gpu.queue.write_buffer(&uniform, 0, bytemuck::bytes_of(scene));
            entries.push(wgpu::BindGroupEntry { binding: 0, resource: uniform.as_entire_binding() });
        } else {
            entries.push(wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&sampler) });
            entries.push(wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&noise) });
            // The automatic layout holds only what the probe reads.
            if ["iceCloud", "iceLay"].iter().any(|name| wgsl.contains(name)) {
                entries.push(wgpu::BindGroupEntry { binding: 11, resource: wgpu::BindingResource::TextureView(&cells) });
            }
        }
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("probe"),
            layout: &pipe.get_bind_group_layout(0),
            entries: &entries,
        });
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
        {
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor { label: None, timestamp_writes: None });
            pass.set_pipeline(&pipe);
            pass.set_bind_group(0, &bg, &[]);
            pass.dispatch_workgroups((n / 64) as u32, 1, 1);
        }
        enc.copy_buffer_to_buffer(&out, 0, &readback, 0, size);
        gpu.queue.submit(std::iter::once(enc.finish()));
        let slice = readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        gpu.poll_wait();
        rx.recv().unwrap().unwrap();
        let data = slice.get_mapped_range().unwrap();
        bytemuck::cast_slice(&data).to_vec()
    }

    const FALL_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> fallOut: array<vec4f>;
@compute @workgroup_size(64) fn fallMap(@builtin(global_invocation_id) id: vec3u) {
  let din = diskIn();
  let rp = rHorizon(u.jitter_pad.w);
  let R = mix(rp, din, (f32(id.x/64u) + 0.5)/64.0);
  let Lz = -5.0 + 8.5*f32(id.x%8u)/7.0;
  let a = u.jitter_pad.w*0.5;
  let P = R*R + a*a - a*Lz;
  let own = (Lz - a)*(Lz - a);
  rayK = own + f32(id.x/8u%8u)/8.0*max(P*P/max(R*R + a*a - R, 1e-5) - own, 0.0);
  let track = gasTrack(vec2f(R, 0.0), R);
  fallOut[id.x] = vec4f(fallG(R, din, 1.0, Lz, true, 1.0), fallG(R, din, 1.0, Lz, false, 1.0), rayK, -track.turn);
}
"#;

    /// The falling gas of the shader has the shift of fall.rs, itself checked
    /// against the exact solution, and its pattern winds the way the gas falls.
    #[test]
    fn falling_gas_matches_cpu() {
        use gargantua_core::fall::{flow, shift};
        for spin in [0.0f64, 0.3, 0.6, 0.9, 0.97] {
            let mut scene = <crate::uniforms::SceneUniform as bytemuck::Zeroable>::zeroed();
            (scene.jitter_pad[2], scene.jitter_pad[3]) = (1.0, spin as f32);
            scene.disk_spin = gargantua_core::disk_spin_constants(spin as f32);
            let (hole, isco) = (gargantua_core::kerr_horizon_r(spin), gargantua_core::kerr_isco_r(spin));
            let data = ask_shader(FALL_WGSL, "fallMap", 4096, Some(&scene));
            let (mut off, mut rays, mut wound) = (0.0f64, 0, 0.0f64);
            for (i, d) in data.iter().enumerate() {
                let [out, inwards, carter, turn] = d.map(|x| x as f64);
                let r = hole + (isco - hole) * ((i / 64) as f64 + 0.5) / 64.0;
                let l = -5.0 + 8.5 * (i % 8) as f64 / 7.0;
                for (g, up) in [(out, true), (inwards, false)] {
                    let exact = shift(r, spin, [1.0, l, carter], up);
                    // The shader keeps to 0.02 and 2.15.
                    if exact > 0.025 && exact < 2.1 {
                        off = off.max((g / exact - 1.0).abs());
                        rays += 1;
                    }
                }
                if i % 64 == 0 {
                    // The bearing the gas has gained on the ISCO since it left.
                    let a = 0.5 * spin;
                    let edge = flow(isco, spin);
                    let top = (isco / r - 1.0).sqrt();
                    let gained: f64 = (0..400)
                        .map(|k| {
                            let x = (k as f64 + 0.5) / 400.0 * top;
                            let m = flow(isco / (1.0 + x * x), spin);
                            let speed = -m.radial * (1.0 + x * x).powi(2) / (2.0 * isco * x);
                            (m.turn - edge.turn / edge.time * m.time) / speed * top / 400.0
                        })
                        .sum::<f64>()
                        + (a / r).atan()
                        - (a / isco).atan();
                    wound = wound.max((turn - gained).abs());
                }
            }
            eprintln!("spin {spin}: shift off {off:.5} over {rays} rays, bearing off {wound:.2} rad");
            assert!(rays > 3000 && off < 0.01 && wound < 0.8);
        }
    }

    /// sea.rs reads the waves where the shader draws them, and never lets a
    /// camera into the water.
    #[test]
    fn the_core_knows_the_waves() {
        use gargantua_core::sea;
        let data = ask_shader(SWELL_WGSL, "swellMap", 6 * 4096, None);
        let (mut off, mut high, mut least, mut waves) = (0.0f64, 0.0f64, f64::MAX, 0);
        for (i, d) in data.iter().enumerate() {
            let [s, h, b, top] = d.map(|x| x as f64);
            let time = 40.0 * (i / 4096) as f64;
            let q = sea::place(1.50 + 0.55 * (i % 64) as f64 / 63.0, -0.36 + 0.72 * (i / 64 % 64) as f64 / 63.0);
            let w = sea::swell(q, time);
            // Between two waves, closer together towards the poles, either may be the
            // nearer; without one, no place.
            if h > 1e-4 && s.abs() < 0.17 * (1.0 - q[1] * q[1]).sqrt() {
                high = high.max((w.high - h).abs());
                off = off.max((w.s - s).abs());
                assert!((w.breaks - b).abs() < 0.03, "{i}: breaks {b} {w:?}");
            }
            if top > 0.0 {
                waves += 1;
                least = least.min(sea::floor(q, time) - top);
            }
        }
        eprintln!("crest off {off:.6}, height off {high:.6}, least room {least:.6} over {waves} places");
        // The texture unit interpolates in steps of 1/256: a twentieth of a crest.
        assert!(waves > 1500 && off < 5e-4 && high < 1e-4 && least > 3e-4);
    }

    /// For the sea, the drifts and the blown snow (z) at 12 latitudes (y), how
    /// much the pattern changes a little further east and north, across the far
    /// meridian and across another one; then the same across the places where a
    /// belt takes over from the next.
    const BELTS_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> beltsOut: array<vec4f>;
fn beltsAt(kind: u32, lon: f32, lat: f32) -> f32 {
  let q = vec3f(cos(lat)*cos(lon), sin(lat), cos(lat)*sin(lon));
  if (kind == 0u) { return seaSkin(q, -q, 1e-4, 54.0).high*20.0; }
  if (kind == 1u) {
    let lay = iceLay(q, noiseF(q*8.0).x, noiseF(q*33.0).x, 1e-4);
    return lay.drift + lay.ash;
  }
  return iceBlown(q, 54.0, 1e-4);
}
@compute @workgroup_size(64) fn beltsMap(@builtin(global_invocation_id) id: vec3u) {
  let kind = id.x/16384u;
  let row = id.x/1024u % 16u;
  let k = f32(id.x % 1024u);
  let lon = 6.0*fract(k*0.618034) - 3.0;
  if (row < 12u) {
    let lat = (0.10 + 0.12*f32(row) + 0.02*fract(k*0.7548777))*select(-1.0, 1.0, (id.x & 1u) == 0u);
    let here = beltsAt(kind, lon, lat);
    let by = array<f32, 3>(2e-4, 4e-4, 1e-4)[kind];
    let east = beltsAt(kind, lon + by/cos(lat), lat) - here;
    let north = beltsAt(kind, lon, lat + by) - here;
    beltsOut[id.x] = vec4f(east*east, north*north, abs(beltsAt(kind, 3.14159, lat) - beltsAt(kind, -3.14159, lat)), abs(beltsAt(kind, lon + 3e-6, lat) - here));
  } else {
    let lat = acos(exp2(0.5 - f32(row - 11u)));
    beltsOut[id.x] = vec4f(0.0, 0.0, abs(beltsAt(kind, lon, lat + 2e-6) - beltsAt(kind, lon, lat - 2e-6)), abs(beltsAt(kind, lon, lat + 5.2e-5) - beltsAt(kind, lon, lat + 4.8e-5)));
  }
}
"#;

    /// What lies along the parallels goes around the planets without a seam and
    /// keeps its shape up to the poles, where meridians meet.
    #[test]
    fn patterns_keep_their_shape_up_to_the_poles() {
        let data = ask_shader(BELTS_WGSL, "beltsMap", 3 * 16 * 1024, None);
        for (kind, name) in ["sea", "drifts", "blown snow"].iter().enumerate() {
            let rows: Vec<[f32; 4]> = (0..16)
                .map(|row| {
                    let at = (kind * 16 + row) * 1024;
                    let mut sum = [0.0f32; 4];
                    for d in &data[at..at + 1024] {
                        (sum[0], sum[1]) = (sum[0] + d[0], sum[1] + d[1]);
                        (sum[2], sum[3]) = (sum[2].max(d[2]), sum[3].max(d[3]));
                    }
                    sum
                })
                .collect();
            let shape: Vec<f32> = rows[..12].iter().map(|r| (r[0] / r[1]).sqrt()).collect();
            let (low, high) = shape.iter().fold((f32::MAX, 0.0f32), |(a, b), &x| (a.min(x), b.max(x)));
            // The widest step across a seam, over the widest where there is none.
            let step = |rows: &[[f32; 4]], by: usize| rows.iter().map(|r| r[by]).fold(0.0, f32::max);
            let (meridian, belts) = (step(&rows[..12], 2) / step(&rows[..12], 3), step(&rows[12..], 2) / step(&rows[12..], 3));
            eprintln!("{name}: shape {low:.2} to {high:.2}, steps at the meridian {meridian:.2}, between belts {belts:.2}");
            // Meridians draw 11 times closer at the last latitude.
            assert!(high < 3.0 * low, "{name}: {shape:?}");
            assert!(meridian < 2.5 && belts < 2.5, "{name}: {meridian} {belts}");
        }
    }

    /// Over each place: the land, then the lowest and the highest cloud.
    const FROZEN_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> frozenOut: array<vec4f>;
@compute @workgroup_size(64) fn frozenMap(@builtin(global_invocation_id) id: vec3u) {
  let yaw = 1.45 + 0.40*f32(id.x % 128u)/127.0;
  let pitch = -0.36 + 0.72*f32(id.x/128u)/127.0;
  let q = vec3f(-cos(pitch)*cos(yaw), sin(pitch), cos(pitch)*sin(yaw));
  var low = 1.0;
  var high = 0.0;
  for (var i = 0; i < 125; i++) {
    let h = 0.0060 + 0.0002*f32(i);
    if (iceCloud(q*(1.0 + h), 4.0) > 0.0) { low = min(low, h); high = h; }
  }
  frozenOut[id.x] = vec4f(iceLand(q, 7.0).x, low, high, 0.0);
}
"#;

    /// ice.rs reads the land and the clouds where the shader draws them, and
    /// never leaves a camera inside.
    #[test]
    fn the_core_knows_the_ice() {
        use gargantua_core::{ice, sea};
        let data = ask_shader(FROZEN_WGSL, "frozenMap", 128 * 128, None);
        let (mut off, mut inside, mut cloudy, mut low) = (0.0f64, 0, 0, f64::MAX);
        for (i, d) in data.iter().enumerate() {
            let [land, from, to, _] = d.map(|x| x as f64);
            let q = sea::place(1.45 + 0.40 * (i % 128) as f64 / 127.0, -0.36 + 0.72 * (i / 128) as f64 / 127.0);
            off = off.max((ice::land(q) - land).abs());
            cloudy += (to > 0.0) as usize;
            for want in [0.0010, 0.0050, 0.0120, 0.0170, 0.0178, 0.0210, 0.0250] {
                let high = ice::fly(q, want);
                low = low.min(high - land);
                inside += (high > from - 1e-4 && high < to + 1e-4) as usize;
            }
            assert!(to < ice::CLEAR, "{i}: a cloud at {to}");
        }
        eprintln!("land off {off:.6}, room {low:.6}, {inside} of {} in the clouds, {cloudy} cloudy places", 7 * data.len());
        // The room it keeps (ice::ROOM) covers what the sampler rounds.
        assert!(off < 3e-4 && low > 4e-4 && cloudy > 5000 && inside == 0);
    }

    const DESERT_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> desertOut: array<vec4f>;
@compute @workgroup_size(64) fn desertMap(@builtin(global_invocation_id) id: vec3u) {
  let yaw = 6.2832*f32(id.x % 256u)/255.0;
  let pitch = -1.5 + 3.0*f32(id.x/256u)/63.0;
  let q = vec3f(-cos(pitch)*cos(yaw), sin(pitch), cos(pitch)*sin(yaw));
  desertOut[id.x] = vec4f(sandLand(q, 0.0, false).high, sandLand(q, 0.0, true).high, 0.0, 0.0);
}
"#;

    /// sand.rs keeps a camera over the land that the shader draws, whichever way it
    /// reads its noise.
    #[test]
    fn the_core_knows_the_sand() {
        use gargantua_core::{sand, sea};
        let data = ask_shader(DESERT_WGSL, "desertMap", 256 * 64, None);
        let (mut apart, mut low, mut top) = (0.0f64, f64::MAX, 0.0f64);
        for (i, d) in data.iter().enumerate() {
            let [land, exact, ..] = d.map(|x| x as f64);
            let q = sea::place(6.2832 * (i % 256) as f64 / 255.0, -1.5 + 3.0 * (i / 256) as f64 / 63.0);
            apart = apart.max((land - exact).abs());
            low = low.min(sand::fly(q, 0.0) - land.max(exact));
            top = top.max(land);
        }
        eprintln!("land up to {top:.6}, read twice {apart:.6} apart, room {low:.6}");
        assert!(top > 0.007 && top < sand::CLEAR && apart < 3e-4 && low > 4e-4);
    }

    /// The guided flights, picture by picture from orbit to the ground and back:
    /// none differs from the next far more than its neighbours do. A layer that
    /// covers the sky as the camera crosses it shows here; lightning may flash.
    #[test]
    fn the_guided_flights_have_no_seam() {
        use crate::film::{self, Film};
        let (w, h) = (480u32, 270u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        for shot in ["tour", "ice-tour", "sand-tour"] {
            let mut film = Film::new(film::settings(), shot, 37.0, (w, h)).with_shutter(24.0, 0.0, 1).with_steps(90.0);
            let mut last = Vec::new();
            let mut steps = Vec::new();
            for _ in 0..(24.0 * film::length(shot).unwrap()) as usize {
                let rgba = gpu.render_and_read_rgba(&film.next_picture()[0]).expect("a picture of the flight");
                // A blur of four pixels: the stars twinkle.
                let small: Vec<f32> = (0..h / 4)
                    .flat_map(|y| (0..w / 4).map(move |x| (x, y)))
                    .map(|(x, y)| {
                        (0..16).map(|k| rgba[(((4 * y + k / 4) * w + 4 * x + k % 4) * 4 + 1) as usize] as f32).sum::<f32>() / 16.0
                    })
                    .collect();
                if !last.is_empty() {
                    let step = small.iter().zip(&last).map(|(a, b): (&f32, &f32)| (a - b).abs()).sum::<f32>() / small.len() as f32;
                    steps.push(step);
                }
                last = small;
            }
            let mut worst = (0.0f32, 0);
            for i in 2..steps.len() - 2 {
                let mut near = [steps[i - 2], steps[i - 1], steps[i + 1], steps[i + 2]];
                near.sort_by(f32::total_cmp);
                let over = steps[i] - 2.5 * 0.5 * (near[1] + near[2]);
                if over > worst.0 {
                    worst = (over, i);
                }
            }
            let mean = steps.iter().sum::<f32>() / steps.len() as f32;
            eprintln!("{shot}: {mean:.2} from one picture to the next, worst leap {:.2} at {:.2} s", worst.0, worst.1 as f64 / 24.0);
            assert!(mean > 0.5 && worst.0 < 0.7, "{shot}: {worst:?}");
        }
    }

    /// Eight rows of looks along the horizon from low over the sea.
    const RAIN_WGSL: &str = r#"
@group(0) @binding(10) var<storage, read_write> rainOut: array<vec4f>;
@compute @workgroup_size(64) fn rainMap(@builtin(global_invocation_id) id: vec3u) {
  let up = normalize(vec3f(0.45, 0.10, 0.88));
  let east = normalize(cross(vec3f(0.0, 1.0, 0.0), up));
  let north = cross(up, east);
  let yaw = 0.0002*f32(id.x % 4096u) + 0.4*f32(id.x/4096u);
  let high = -0.02 + 0.03*f32(id.x/4096u);
  let o = 1.004*up;
  let d = normalize(cos(yaw)*east + sin(yaw)*north + high*up);
  let B = dot(o, d);
  let b2 = dot(o, o) - B*B;
  var till = -B + sqrt((1.0 + PLANET_CLOUD_BASE)*(1.0 + PLANET_CLOUD_BASE) - b2);
  if (B < 0.0 && b2 < 1.0) { till = -B - sqrt(1.0 - b2); }
  rainOut[id.x] = planetRain(o, d, 0.0, till, B, 0.12, 1.0, 54.0);
}
"#;

    /// Showers hang here and there on the horizon, none in a box with sides: from
    /// one look to the next, a sixth of a pixel away, nothing jumps.
    #[test]
    fn showers_have_no_edge() {
        let data = ask_shader(RAIN_WGSL, "rainMap", 8 * 4096, None);
        let (mut step, mut glow, mut wet) = (0.0f32, 0.0f32, 0);
        for row in data.chunks(4096) {
            for pair in row.windows(2) {
                assert!(pair[0].iter().all(|x| x.is_finite()) && (0.0..=1.0).contains(&pair[0][3]), "{pair:?}");
                step = step.max((pair[1][3] - pair[0][3]).abs());
                glow = glow.max((0..3).map(|c| (pair[1][c] - pair[0][c]).abs()).fold(0.0, f32::max));
                wet += (pair[0][3] < 0.9) as usize;
            }
        }
        let share = wet as f64 / data.len() as f64;
        eprintln!("rain in {share:.3} of the looks, largest step {step:.4}, of its light {glow:.4}");
        assert!((0.02..0.7).contains(&share) && step < 0.06 && glow < 0.02);
    }

    /// The trip to the Sun and back, frame by frame through the menu's cut and
    /// glide: the screen never flares. A flash is a frame brighter than both
    /// the scene before the cut and the scene after it.
    #[test]
    fn sun_switch_without_flash() {
        use gargantua_core::{DESTINATIONS, ImageStyle};
        let (w, h) = (320u32, 180u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        // Mean luma, and the luma of the brightest 2 % of the pixels.
        let stats = |rgba: &[u8]| {
            let mut l: Vec<f64> = rgba
                .chunks_exact(4)
                .map(|p| 0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64)
                .collect();
            let mean = l.iter().sum::<f64>() / l.len() as f64;
            let k = l.len() * 49 / 50;
            l.select_nth_unstable_by(k, |a, b| a.total_cmp(b));
            [mean, l[k]]
        };
        for style in [ImageStyle::Cinema, ImageStyle::Physics] {
            let mut settings = Settings::interstellar();
            settings.style = style;
            let mut cam = CameraController::default();
            let mut now = 0.0;
            let mut series = Vec::new();
            let mut frame = |cam: &mut CameraController, settings: &Settings, now: &mut f64| {
                let state = cam.step(settings, *now, 16.0, w, h, 120.0, 0.6);
                *now += 16.0;
                stats(&gpu.render_and_read_rgba(&state).expect("trip frame"))
            };
            for _ in 0..20 {
                series.push(frame(&mut cam, &settings, &mut now));
            }
            let cut0 = series.len();
            cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "sun").unwrap(), now, true);
            for _ in 0..40 {
                series.push(frame(&mut cam, &settings, &mut now));
            }
            // Through the whole approach, then back.
            now += 7000.0;
            for _ in 0..20 {
                series.push(frame(&mut cam, &settings, &mut now));
            }
            let cut1 = series.len();
            cam.travel(&mut settings, &DESTINATIONS[0], now, true);
            for _ in 0..40 {
                series.push(frame(&mut cam, &settings, &mut now));
            }
            for (cut, name) in [(cut0, "to the Sun"), (cut1, "back to Gargantua")] {
                for k in 0..2 {
                    let before = series[cut - 4..cut].iter().map(|s| s[k]).fold(0.0, f64::max);
                    let after = series[cut + 12..cut + 16].iter().map(|s| s[k]).fold(0.0, f64::max);
                    let peak = series[cut..cut + 12].iter().map(|s| s[k]).fold(0.0, f64::max);
                    eprintln!("{style:?} {name} [{}]: before {before:.1} peak {peak:.1} after {after:.1}", ["mean", "top 2 %"][k]);
                    assert!(
                        peak <= before.max(after) * 1.05 + 2.0,
                        "{style:?}, {name}: a flash ({}) of {peak:.1} between {before:.1} and {after:.1}",
                        ["mean luma", "top 2 % luma"][k]
                    );
                }
            }
        }
    }

    /// SOL6: flares are a function of the disc time alone. One asked for
    /// lights its region; the same time gives the same image whatever came
    /// before; the scheduled flare of slot 11 (region 0, from t = 839.93, as
    /// sunFlareSlot hashes it) shows; under prefers-reduced-motion the first
    /// second barely brightens.
    #[test]
    fn sun_flares() {
        use gargantua_core::{DESTINATIONS, ImageStyle};
        let (w, h) = (480u32, 270u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut settings = Settings::interstellar();
        settings.style = ImageStyle::Cinema;
        let mut cam = CameraController::default();
        cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "sun").unwrap(), 0.0, false);
        let mut base = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        // Region 0 from above (the "region" view of sun_views).
        look_at(&mut base, [0.6394, 0.6563, 0.9859], [0.5175, 0.4186, 0.8441]);
        assert_eq!(base.sun_events[1][1], 0.0, "no flare asked for by default");
        let mut render = |t: f32, flare: Option<f32>, reduced: bool| {
            let mut s = base.clone();
            s.disk_time = t;
            s.sun_events = gargantua_core::sun_events(t as f64, flare.map_or(-1.0e9, |v| v as f64), 0, reduced, 1);
            gpu.render_and_read_rgba(&s).expect("flare frame")
        };
        let luma = |p: &[u8]| 0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64;
        // Share of the pixels brighter by over 25 in luma, and the mean rise.
        let rise = |a: &[u8], b: &[u8]| {
            let (mut n, mut sum) = (0usize, 0.0);
            for (p, q) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
                let d = luma(q) - luma(p);
                n += (d > 25.0) as usize;
                sum += d;
            }
            let px = (a.len() / 4) as f64;
            (n as f64 / px, sum / px)
        };
        let quiet = render(1000.0, None, false);
        let lit = render(1000.0, Some(997.0), false);
        let (share, mean) = rise(&quiet, &lit);
        eprintln!("asked for, 3 s in: {:.2} % brighter, mean rise {mean:.2}", share * 100.0);
        assert!(share > 0.005, "a flare asked for lights its region ({:.2} %)", share * 100.0);
        // The same time, after other times: the same image.
        let _ = render(1500.0, Some(1490.0), false);
        assert!(render(1000.0, Some(997.0), false) == lit, "the same time gives the same image");
        // Slot 11's flare, 3.5 s in, against just before it starts.
        let before = render(839.5, None, false);
        let during = render(843.5, None, false);
        let (share, _) = rise(&before, &during);
        eprintln!("scheduled, 3.5 s in: {:.2} % brighter", share * 100.0);
        assert!(share > 0.005, "the scheduled flare shows ({:.2} %)", share * 100.0);
        // Reduced motion: 0.75 s in, a fraction of the usual rise.
        let fast = rise(&quiet, &render(1000.0, Some(999.25), false)).1;
        let slow = rise(&quiet, &render(1000.0, Some(999.25), true)).1;
        eprintln!("0.75 s in: mean rise {fast:.2}, reduced motion {slow:.2}");
        assert!(fast > 0.3 && slow < 0.25 * fast, "reduced motion has no flash ({slow:.2} against {fast:.2})");
    }

    /// SOL8: the Sun's three options. Activity sets how many spots show in
    /// white light (fewer near the minimum, more at the maximum); loops and
    /// corona each take their light out of a Cinema view, and change nothing
    /// in white light, which draws neither.
    #[test]
    fn sun_options() {
        use gargantua_core::{DESTINATIONS, ImageStyle};
        let (w, h) = (480u32, 270u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "sun").unwrap(), 0.0, false);
        // One state, copied: stepping the camera again would move it on.
        let base = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
        let mut render = |style: ImageStyle, options: [f32; 3], pos: [f64; 3], at: [f64; 3]| {
            let mut s = base.clone();
            s.style = style;
            look_at(&mut s, pos, at);
            s.sun_options = options;
            gpu.render_and_read_rgba(&s).expect("options frame")
        };
        let luma = |p: &[u8]| 0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64;
        let disc = ([0.0, 0.1, 3.4], [0.0, 0.0, 0.0]);
        // White light: the disc from its bright pixels, then its dark ones.
        let white: Vec<Vec<u8>> = (0..3).map(|a| render(ImageStyle::Physics, [a as f32, 1.0, 1.0], disc.0, disc.1)).collect();
        let (mut n, mut cx, mut cy) = (0.0, 0.0, 0.0);
        for (i, p) in white[0].chunks_exact(4).enumerate() {
            if luma(p) > 100.0 {
                n += 1.0;
                cx += (i as u32 % w) as f64;
                cy += (i as u32 / w) as f64;
            }
        }
        let (cx, cy, r) = (cx / n, cy / n, (n / std::f64::consts::PI).sqrt());
        let spots = |img: &[u8]| {
            img.chunks_exact(4)
                .enumerate()
                .filter(|(i, p)| {
                    let (x, y) = ((*i as u32 % w) as f64 - cx, (*i as u32 / w) as f64 - cy);
                    x.hypot(y) < 0.97 * r && luma(p) < 100.0
                })
                .count()
        };
        let dark: Vec<usize> = white.iter().map(|img| spots(img)).collect();
        eprintln!("dark pixels on the disc by activity: {dark:?} (disc radius {r:.0} px)");
        assert!(dark[0] > 0 && dark[0] < dark[1] && dark[1] < dark[2], "spots grow with activity: {dark:?}");
        for options in [[1.0, 0.0, 1.0], [1.0, 1.0, 0.0]] {
            assert!(render(ImageStyle::Physics, options, disc.0, disc.1) == white[1], "white light ignores {options:?}");
        }
        // Cinema: the loops in profile over the limb, then the corona round
        // the whole disc. Mean luma of the frame, and of the sky off the disc.
        let mean = |img: &[u8]| img.chunks_exact(4).map(luma).sum::<f64>() / (w * h) as f64;
        let side = ([0.9364, 0.9881, 0.0573], [1.0878, 0.2461, 0.1653]);
        let loops = render(ImageStyle::Cinema, [1.0, 1.0, 1.0], side.0, side.1);
        let bare = render(ImageStyle::Cinema, [1.0, 0.0, 1.0], side.0, side.1);
        // Thin strands: the share of pixels they brighten, not the mean.
        let lit = loops.chunks_exact(4).zip(bare.chunks_exact(4)).filter(|(a, b)| luma(a) > luma(b) + 15.0).count();
        let share = lit as f64 / (w * h) as f64;
        eprintln!("loops view, mean luma {:.2}, without loops {:.2}; {:.2} % brighter by 15", mean(&loops), mean(&bare), share * 100.0);
        assert!(share > 0.01 && mean(&bare) < mean(&loops), "the loops add light ({:.2} %)", share * 100.0);
        let sky = |img: &[u8]| {
            let (mut sum, mut k) = (0.0, 0.0);
            for (i, p) in img.chunks_exact(4).enumerate() {
                let (x, y) = ((i as u32 % w) as f64 - cx, (i as u32 / w) as f64 - cy);
                if x.hypot(y) > 1.2 * r {
                    sum += luma(p);
                    k += 1.0;
                }
            }
            sum / k
        };
        let corona = sky(&render(ImageStyle::Cinema, [1.0, 1.0, 1.0], disc.0, disc.1));
        let none = sky(&render(ImageStyle::Cinema, [1.0, 1.0, 0.0], disc.0, disc.1));
        eprintln!("sky round the disc, mean luma {corona:.2}, without the corona {none:.2}");
        assert!(none < 0.2 * corona, "the corona lights the sky ({none:.2} against {corona:.2})");
    }

    /// SUN_T=t: the Sun at disc time t (else the state's). SUN_FLARE=i or
    /// i@a: a flare asked for on region i, started then or a seconds before.
    /// SUN_REDUCED=1: prefers-reduced-motion. The state is put at `age`
    /// seconds past that time.
    fn sun_time_env(state: &mut RenderState, age: f64) {
        let env = |k: &str| std::env::var(k).ok();
        let t = env("SUN_T").and_then(|v| v.parse::<f64>().ok()).unwrap_or(state.disk_time as f64);
        let (mut t0, mut region) = (-1.0e9, 0u8);
        if let Some(v) = env("SUN_FLARE") {
            let (i, a) = v.split_once('@').unwrap_or((&v, "0"));
            t0 = t - a.parse::<f64>().unwrap_or(0.0);
            region = i.parse().unwrap_or(0);
        }
        let reduced = env("SUN_REDUCED").is_some_and(|v| v == "1");
        state.disk_time = (t + age) as f32;
        state.sun_events = gargantua_core::sun_events(t + age, t0, region, reduced, state.sun_options[0] as u8);
    }

    /// Captures of the views in docs/roadmap/soleil/vues.json, both looks, as
    /// PPM files in $SUN_SHOTS: `SUN_SHOTS=dir cargo test -p gargantua-wgpu
    /// --release sun_views -- --ignored`. With SUN_BENCH=frames, also the wall
    /// time per frame at 1280 x 720.
    #[test]
    #[ignore]
    fn sun_views() {
        use gargantua_core::{DESTINATIONS, ImageStyle};
        let dir = std::env::var("SUN_SHOTS").expect("SUN_SHOTS directory");
        // SUN_SIZE=WxH: another size, e.g. 1008x567, the app's default scene
        // at 1440 x 810.
        let size = std::env::var("SUN_SIZE").ok().and_then(|s| {
            let (a, b) = s.split_once('x')?;
            Some((a.parse::<u32>().ok()?, b.parse::<u32>().ok()?))
        });
        let (w, h) = size.unwrap_or(if std::env::var("SUN_BENCH").is_ok() { (1280, 720) } else { (960, 540) });
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut settings = Settings::interstellar();
        // SUN_TONE=aces|reinhard|eht and SUN_HDR=1|2: the other tone curves
        // and output modes, to look for flat white.
        settings.tonemap = match std::env::var("SUN_TONE").as_deref() {
            Ok("aces") => gargantua_core::ToneMap::Aces,
            Ok("reinhard") => gargantua_core::ToneMap::Reinhard,
            Ok("eht") => gargantua_core::ToneMap::FalseColor,
            _ => gargantua_core::ToneMap::Agx,
        };
        settings.hdr_mode = std::env::var("SUN_HDR").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
        // SUN_BLOOM=0: without the bloom, to see what it hides.
        settings.bloom_on = std::env::var("SUN_BLOOM").map_or(true, |v| v != "0");
        // SUN_OPTIONS=activity,loops,corona: the Sun's options, e.g. 2,1,0.
        if let Ok(v) = std::env::var("SUN_OPTIONS") {
            let o: Vec<u8> = v.split(',').map(|x| x.parse().expect("SUN_OPTIONS")).collect();
            settings.sun_activity = o[0];
            settings.sun_loops = o[1] != 0;
            settings.sun_corona = o[2] != 0;
        }
        let mut cam = CameraController::default();
        cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "sun").unwrap(), 0.0, false);
        let views: [(&str, [f64; 3], [f64; 3]); 11] = [
            ("disque", [0.0, 0.1, 3.4], [0.0, 0.0, 0.0]),
            // The arch between regions 2 and 5 side-on over the limb.
            ("limbe", [0.7914, -0.7655, 0.8679], [1.0188, -0.0774, 0.3342]),
            // Region 2's loops in profile over the limb, region 0 from above.
            ("boucles", [0.9364, 0.9881, 0.0573], [1.0878, 0.2461, 0.1653]),
            ("region", [0.6394, 0.6563, 0.9859], [0.5175, 0.4186, 0.8441]),
            // The curtain between regions 1 and 3 side-on over the limb, and the
            // long filament from above.
            ("rideau", [-0.5153, -0.3816, 1.0797], [-0.8775, -0.2772, 0.4898]),
            ("filament", [-0.4785, -0.1088, 1.3644], [-0.33, -0.075, 0.941]),
            // Region 0 from 0.35 solar radii up, then its leading spot.
            ("taches", [0.6499, 0.5257, 1.0601], [0.48143, 0.38942, 0.78523]),
            ("tache", [0.6005, 0.4222, 0.8459], [0.5362, 0.377, 0.7552]),
            // Quiet granulation 20 Mm up, and a spot near the limb (mu 0.3).
            ("granules", [0.2065, -0.5161, 0.8671], [0.2004, -0.5011, 0.8419]),
            ("oblique", [1.0413, 0.2243, 0.3678], [0.9748, 0.2099, 0.0757]),
            // Empty sky: the frame graph alone, for timings.
            ("ciel", [0.0, 0.0, 3.0], [0.0, 0.0, 6.0]),
        ];
        for style in [ImageStyle::Physics, ImageStyle::Cinema] {
            settings.style = style;
            // SUN_VIEW=name: that view alone, for quick timings.
            let only = std::env::var("SUN_VIEW").ok();
            for (name, pos, at) in views {
                if only.as_deref().is_some_and(|v| v != name) {
                    continue;
                }
                cam.reset_accum();
                let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                look_at(&mut state, pos, at);
                sun_time_env(&mut state, 0.0);
                // SUN_AGES=a,b,..: the view at those ages past SUN_T, as the
                // flare asked for by SUN_FLARE goes on.
                if let Ok(ages) = std::env::var("SUN_AGES") {
                    let tag = if style == ImageStyle::Physics { "blanc" } else { "cinema" };
                    for a in ages.split(',').filter_map(|v| v.trim().parse::<f64>().ok()) {
                        sun_time_env(&mut state, a);
                        let rgba = gpu.render_and_read_rgba(&state).expect("flare age");
                        write_ppm(&format!("{dir}/{name}-{tag}-a{a}.ppm"), w, h, &rgba);
                    }
                    continue;
                }
                if let Ok(frames) = std::env::var("SUN_BENCH") {
                    // Wall time per frame at this size, the whole frame graph.
                    let frames: u32 = frames.parse().unwrap();
                    gpu.render_and_read_rgba(&state).expect("warm-up");
                    // Best of twenty batches against the noise of the desktop and of
                    // other GPU work, each queued back to back so the GPU never idles.
                    let ms = (0..20)
                        .map(|_| {
                            let t0 = std::time::Instant::now();
                            for _ in 0..frames {
                                gpu.renderer.render_to_view(&gpu.output_view, w, h, &state);
                            }
                            gpu.poll_wait();
                            t0.elapsed().as_secs_f64() * 1e3 / frames as f64
                        })
                        .fold(f64::INFINITY, f64::min);
                    eprintln!("{name} {style:?}: {ms:.2} ms");
                }
                let rgba = gpu.render_and_read_rgba(&state).expect("sun view");
                let tag = if style == ImageStyle::Physics { "blanc" } else { "cinema" };
                write_ppm(&format!("{dir}/{name}-{tag}.ppm"), w, h, &rgba);
            }
            // The app's own camera on the way down, to look for moire.
            for dist in [12.0, 6.0, 3.0, 2.0, 1.5, 1.25, 1.12, 1.06] {
                if only.is_some() {
                    break;
                }
                cam.sun_yaw = 0.55;
                cam.sun_pitch = 0.3;
                cam.sun_dist = dist;
                cam.reset_accum();
                let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                let rgba = gpu.render_and_read_rgba(&state).expect("sun descent");
                let tag = if style == ImageStyle::Physics { "blanc" } else { "cinema" };
                write_ppm(&format!("{dir}/descente-{dist}-{tag}.ppm"), w, h, &rgba);
            }
        }
        // SUN_TURN=n: n Cinema frames of a full turn round region 2's loops, to
        // look for strands that jump or blink as the view swings round.
        // SUN_TURN_AT=x,y,z turns round another point of the surface instead
        // (a prominence, to look for the edges of its box).
        if let Some(n) = std::env::var("SUN_TURN").ok().and_then(|v| v.parse::<u32>().ok()) {
            let mut c = [0.96482f64, 0.21823, 0.14660];
            if let Ok(v) = std::env::var("SUN_TURN_AT") {
                let p: Vec<f64> = v.split(',').filter_map(|x| x.trim().parse().ok()).collect();
                if p.len() == 3 {
                    let l = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
                    c = [p[0] / l, p[1] / l, p[2] / l];
                }
            }
            // SUN_TURN_UP: how far the orbit sits above the point (0 grazes the
            // surface, prominences then stand against the sky).
            let up = std::env::var("SUN_TURN_UP").ok().and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.2);
            let at = c.map(|v| v * 1.12);
            // Two tangents at the region.
            let t1 = {
                let v = [-c[1], c[0], 0.0];
                let l = v[0].hypot(v[1]);
                v.map(|x| x / l)
            };
            let t2 = [c[1] * t1[2] - c[2] * t1[1], c[2] * t1[0] - c[0] * t1[2], c[0] * t1[1] - c[1] * t1[0]];
            for k in 0..n {
                let a = std::f64::consts::TAU * k as f64 / n as f64;
                let pos = std::array::from_fn(|i| at[i] + up * c[i] + 0.55 * (a.cos() * t1[i] + a.sin() * t2[i]));
                cam.reset_accum();
                let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                look_at(&mut state, pos, at);
                let rgba = gpu.render_and_read_rgba(&state).expect("sun turn");
                write_ppm(&format!("{dir}/tour-{k:03}.ppm"), w, h, &rgba);
            }
        }
    }

    /// The thin images along the edge of the shadow: one frame with the ring
    /// pass comes much closer to 256 rays a pixel than one without. These fall
    /// under the same tent, one pixel wide on each side, and add up in HDR.
    #[test]
    fn edge_of_the_shadow_without_dots() {
        let (w, h, n) = (480u32, 270u32, 16u32);
        let mut settings = Settings::interstellar();
        settings.bloom_on = false;
        settings.stars = false;
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        for pos in [[4.8, 1.05, 16.8], [2.0, 9.0, 9.0], [-2.0, 1.5, 10.4]] {
            let mut cam = CameraController::default();
            cam.disk_time = 37.0;
            let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            look_at(&mut state, pos, [0.0; 3]);
            (state.beta, state.moving, state.use_cache) = ([0.0; 3], false, false);
            let mut shoot = |ring, frames: u32| {
                gpu.renderer.set_ring(ring);
                gpu.renderer.reset_history();
                let mut rgba = Vec::new();
                let tent = |k: u32| {
                    let v = (k as f32 + 0.5) / n as f32;
                    if v < 0.5 { (2.0 * v).sqrt() - 1.0 } else { 1.0 - (2.0 - 2.0 * v).sqrt() }
                };
                for k in 0..frames {
                    (state.sample_count, state.history_weight) = (k + 1, k as f32 / (k + 1) as f32);
                    (state.jx, state.jy) = if frames == 1 {
                        (0.0, 0.0)
                    } else {
                        (2.0 * tent(k % n) / w as f32, 2.0 * tent(k / n) / h as f32)
                    };
                    rgba = gpu.render_and_read_rgba(&state).expect("shadow view");
                }
                rgba
            };
            let (with, without, truth) = (shoot(true, 1), shoot(false, 1), shoot(false, n * n));
            let (mut near, mut far, mut count) = (0.0, 0.0, 0);
            for i in (0..with.len()).step_by(4).filter(|&i| with[i].abs_diff(without[i]) > 8) {
                near += f64::from(with[i].abs_diff(truth[i])).powi(2);
                far += f64::from(without[i].abs_diff(truth[i])).powi(2);
                count += 1;
            }
            let [near, far] = [near, far].map(|v: f64| (v / f64::from(count)).sqrt());
            eprintln!("{pos:?}: {count} pixels, error {near:.1} with the ring pass, {far:.1} without");
            assert!(count > 100 && near < 0.5 * far, "{count} pixels, error {near} against {far}");
        }
    }

    /// The ship is drawn where a companion of the camera sees it: over the gas,
    /// whose camera is at rest, on the straight line of the local space, and over
    /// the ocean too, where both fly with the planet at a quarter of the speed of
    /// light and neither aberration nor the delay of light may show. Nothing
    /// else changes.
    #[test]
    fn the_ship_stands_where_it_flies() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        gpu.renderer.set_air(false);
        for (shot, t) in [("ship", 0.0), ("ship", 37.0), ("sea", 5.0), ("sea", 65.0), ("wide", 0.0)] {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = t;
            cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
            let state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            let [with, without] = [true, false].map(|on| {
                gpu.renderer.set_ship(on);
                gpu.render_and_read_rgba(&state).expect("ship view")
            });
            let changed: Vec<[f32; 2]> = (0..with.len())
                .step_by(4)
                .filter(|&i| (0..3).any(|c| with[i + c].abs_diff(without[i + c]) > 24))
                .map(|i| ((i / 4) as u32 % w, (i / 4) as u32 / w))
                .map(|(x, y)| [(2 * x + 1) as f32 - w as f32, h as f32 - (2 * y + 1) as f32].map(|v| v / h as f32))
                .collect();
            let Some(ship) = state.ship else {
                assert!(shot == "wide" && with == without, "{shot} changed without a ship");
                continue;
            };
            let to: [f32; 3] = std::array::from_fn(|j| ship.pos[j] - state.cam_pos[j]);
            // Lengths towards the hole are longer than their coordinates say.
            let r = state.cam_pos.map(|x| x * x).iter().sum::<f32>().sqrt();
            let out = state.cam_pos.map(|x| x / r);
            let radial = (0..3).map(|j| to[j] * out[j]).sum::<f32>() * (1.0 / (1.0 - 1.0 / r).sqrt() - 1.0);
            let to: [f32; 3] = std::array::from_fn(|j| to[j] + radial * out[j]);
            let along = |i: usize| (0..3).map(|j| to[j] * state.cam_rot[3 * i + j]).sum::<f32>();
            let place = [0, 1].map(|i| along(i) * state.focal / -along(2));
            let size = ship.size * state.focal / -along(2);
            let ends = [0, 1].map(|i| changed.iter().fold((9.0f32, -9.0f32), |e, p| (e.0.min(p[i]), e.1.max(p[i]))));
            let middle = ends.map(|(a, b)| 0.5 * (a + b));
            eprintln!("{shot} {t}: {} pixels around {middle:.3?}, expected {place:.3?}, size {size:.3}", changed.len());
            assert!(changed.len() > 60, "{shot}: {} pixels", changed.len());
            // Its stern is longer, and nearer, than its bow, and over the ocean
            // this place leaves out speed times gravity: 0.02 rad or so. Without
            // the delay of light the ship is 0.5 away.
            assert!((0..2).all(|i| (middle[i] - place[i]).abs() < 0.07), "{shot}: {middle:?} for {place:?}");
            assert!(ends.iter().all(|(a, b)| b - a < 2.2 * size + 0.03), "{shot}: {ends:?} for a size of {size}");
        }
    }

    /// Zoomed in past its ring, the shuttle docked on the camera's side fills the
    /// middle of the picture; and nothing jumps where the plain perspective of
    /// the close view takes over from the bent rays.
    #[test]
    fn the_shuttle_is_seen_from_close_by() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        gpu.renderer.set_air(false);
        let mut settings = Settings::interstellar();
        settings.bloom_on = false;
        let mut cam = CameraController::default();
        cam.shoot(&mut settings, gargantua_core::Shot::find("ship").unwrap(), 0.0, false);
        let mut shoot = |dist: f64, on: bool| {
            cam.ship_dist = dist;
            let state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
            let ship = state.ship.unwrap();
            let far = (0..3).map(|j| (ship.pos[j] - state.cam_pos[j]).powi(2)).sum::<f32>().sqrt() / ship.size;
            gpu.renderer.set_ship(on);
            gpu.renderer.reset_history();
            (gpu.render_and_read_rgba(&state).expect("close view"), far)
        };
        let ((with, _), (without, _)) = (shoot(gargantua_core::ship::SHIP_DIST_MIN, true), shoot(gargantua_core::ship::SHIP_DIST_MIN, false));
        let (mut inside, mut all) = (0, 0);
        for y in h / 3..2 * h / 3 {
            for x in w / 3..2 * w / 3 {
                let i = ((y * w + x) * 4) as usize;
                inside += u32::from((0..3).any(|c| with[i + c].abs_diff(without[i + c]) > 8));
                all += 1;
            }
        }
        eprintln!("{inside} of {all} pixels in the middle");
        assert!(inside * 10 > all * 7, "{inside} of {all}");
        // The two sides of the change, 1.5 radii from the centre.
        let (mut low, mut high) = (gargantua_core::ship::SHIP_DIST_MIN, gargantua_core::ship::SHIP_CLOSE);
        for _ in 0..16 {
            let mid = 0.5 * (low + high);
            if shoot(mid, false).1 < 1.5 { low = mid } else { high = mid }
        }
        let ((near, _), (far, _)) = (shoot(low, true), shoot(high, true));
        let apart = near.iter().zip(&far).map(|(a, b)| f64::from(a.abs_diff(*b))).sum::<f64>() / near.len() as f64;
        eprintln!("{apart:.3} apart at {low:.5}");
        assert!(apart < 1.0, "{apart}");
    }

    /// Keep the camera and the ship fixed. Subtract the same sky without the
    /// ship at each instant so a moving filament cannot stand in for a jet.
    #[test]
    fn exhaust_follows_the_sound_of_the_engines() {
        let (w, h) = (640, 360);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        gpu.renderer.set_air(false);
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.shoot(&mut settings, gargantua_core::Shot::find("ship").unwrap(), 0.0, false);
        let mut state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
        state.bloom_on = false;
        state.gas_glow = false;
        let [idle, full] = [1.5, 0.5].map(|phase| {
            state.disk_time = phase * std::f32::consts::PI / 0.29;
            let load = gargantua_core::sound::Heard::of(&state, &settings).load;
            let [ship, sky] = [true, false].map(|on| {
                gpu.renderer.set_ship(on);
                gpu.render_and_read_rgba(&state).expect("exhaust")
            });
            let blue = ship.chunks_exact(4).zip(sky.chunks_exact(4)).filter(|(p, q)| {
                p[2].saturating_sub(p[0]) > 25 && p[2].saturating_sub(q[2]) > 16
            }).count();
            eprintln!("load {load:.2}: {blue} blue pixels");
            (load, blue)
        });
        assert!(idle.0 < 0.001 && full.0 > 0.999);
        assert!(full.1 > idle.1 + 100, "idle {idle:?}, full {full:?}");
    }

    /// The air around the ship, in Cinema: dust crosses the picture from one
    /// instant to the next, the exhaust bends what is behind it without
    /// touching the hull seen from the front, and a still image is the same to
    /// the bit. Physics, and the views without a ship, have none.
    #[test]
    fn the_air_streams_past_the_ship() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let state_of = |shot: &str, physics: bool, yaw: Option<f64>| {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
            if physics {
                settings.style = gargantua_core::ImageStyle::Physics;
            }
            cam.ship_yaw = yaw.unwrap_or(cam.ship_yaw);
            cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6)
        };
        let mut draw = |state: &RenderState, on: bool| {
            gpu.renderer.set_air(on);
            gpu.render_and_read_rgba(state).expect("ship view")
        };
        let changed = |a: &[u8], b: &[u8]| (0..a.len()).step_by(4).filter(|&i| (0..3).any(|c| a[i + c].abs_diff(b[i + c]) > 8)).count();
        for (shot, physics) in [("ship", true), ("wide", false)] {
            let state = state_of(shot, physics, None);
            assert_eq!(draw(&state, true), draw(&state, false), "{shot}, physics {physics}");
        }
        for yaw in [None, Some(2.7)] {
            let state = state_of("ship", false, yaw);
            let (with, without) = (draw(&state, true), draw(&state, false));
            assert_eq!(with, draw(&state, true), "a still image moves");
            let mut later = state.clone();
            later.ship.as_mut().unwrap().clock += 0.1;
            let moved = draw(&later, true);
            let (seen, streams) = (changed(&with, &without), changed(&with, &moved));
            eprintln!("yaw {yaw:?}: the air changes {seen} pixels, a tenth of a second {streams}");
            // Around the ship, not all over the picture.
            assert!((1500..(w * h / 3) as usize).contains(&seen) && streams > 800, "{seen} {streams}");
        }
    }

    /// No ray is traced behind the walls of the cockpit nor behind the hull of the
    /// ship, and it does not show: at rest, in motion, over the three places, to the
    /// bit.
    #[test]
    fn the_scene_leaves_out_what_the_cockpit_hides() {
        // An odd size: half a pixel of the small one is outside the picture.
        let (w, h) = (641u32, 363u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let aboard = [([0.0, 0.0, 2.6], false), ([0.7, 0.2, 1.2], false), ([-0.4, 0.9, 3.4], true)];
        let around = [([-0.55, 0.14, 0.14], false), ([-0.55, 0.14, 0.055], true), ([-2.4, 0.35, 0.0165], false)];
        for shot in ["cabin", "undock", "sea-cabin", "ice-cabin", "ship"] {
            let outside = shot == "ship";
            for (head, moving) in if outside { around } else { aboard } {
                let mut settings = Settings::interstellar();
                let mut cam = CameraController::default();
                cam.disk_time = 20.0;
                cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
                if outside {
                    [cam.ship_yaw, cam.ship_pitch, cam.ship_dist] = head;
                } else {
                    cam.cabin = head;
                }
                let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                assert!(state.ship.is_some_and(|s| s.inside != outside), "{shot}: not aboard");
                (state.moving, state.motion_scale) = (moving, if moving { 0.7 } else { 1.0 });
                let [with, without] = [true, false].map(|on| {
                    gpu.renderer.set_blind(on);
                    gpu.renderer.reset_history();
                    [1, 2].map(|n| {
                        (state.sample_count, state.history_weight) = (n, (n - 1) as f32 / n as f32);
                        (state.jx, state.jy) = if n == 1 { (0.0, 0.0) } else { (0.4 / w as f32, -0.3 / h as f32) };
                        gpu.render_and_read_rgba(&state).expect("a view from the cockpit")
                    })
                });
                assert!(with == without, "{shot} {head:?}, moving {moving}: something shows");
            }
        }
    }

    /// Snow flies by low over the frozen planet, in Cinema only: not higher up,
    /// not over the ocean. It moves with time and leaves a still image still.
    #[test]
    fn snow_flies_low_over_the_ice() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        gpu.renderer.set_ship(false);
        let state_of = |shot: &str, physics: bool, time: f64| {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = 20.0;
            cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
            if physics {
                settings.style = gargantua_core::ImageStyle::Physics;
            }
            cam.disk_time += time;
            cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6)
        };
        let mut draw = |state: &RenderState, on: bool| {
            gpu.renderer.set_air(on);
            gpu.render_and_read_rgba(state).expect("a view of the ice")
        };
        let changed = |a: &[u8], b: &[u8]| (0..a.len()).step_by(4).filter(|&i| (0..3).any(|c| a[i + c].abs_diff(b[i + c]) > 8)).count();
        for (shot, physics) in [("ice-ground", true), ("ice-arrival", false), ("sea", false)] {
            let state = state_of(shot, physics, 0.0);
            assert_eq!(draw(&state, true), draw(&state, false), "{shot}, physics {physics}");
        }
        for shot in ["ice-ground", "ice-cliffs"] {
            let (state, later) = (state_of(shot, false, 0.0), state_of(shot, false, 0.1));
            let (with, without) = (draw(&state, true), draw(&state, false));
            assert_eq!(with, draw(&state, true), "a still image moves");
            let (then, bare) = (draw(&later, true), draw(&later, false));
            let flakes = |a: &[u8], b: &[u8]| -> Vec<bool> {
                (0..a.len()).step_by(4).map(|i| (0..3).any(|c| a[i + c].abs_diff(b[i + c]) > 8)).collect()
            };
            let (now, next) = (flakes(&with, &without), flakes(&then, &bare));
            let (seen, stayed) = (changed(&with, &without), now.iter().zip(&next).filter(|(a, b)| **a && **b).count());
            eprintln!("{shot}: {seen} pixels of snow, {stayed} still there a tenth of a second later");
            // Flakes here and there, not a curtain, and gone the next moment.
            assert!((150..(w * h / 12) as usize).contains(&seen) && stayed < seen / 3, "{shot}: {seen} {stayed}");
            // Ten minutes later as well, a camera that moves by a hair leaves
            // the flakes where they are.
            let state = state_of(shot, false, 600.0);
            let mut aside = state.clone();
            for k in 0..3 {
                aside.cam_pos[k] += 1e-4 * gargantua_core::PLANET_RADIUS * state.cam_rot[k];
            }
            let now = flakes(&draw(&state, true), &draw(&state, false));
            let next = flakes(&draw(&aside, true), &draw(&aside, false));
            let seen = now.iter().filter(|a| **a).count();
            let stayed = now.iter().zip(&next).filter(|(a, b)| **a && **b).count();
            eprintln!("{shot}, ten minutes later: {seen} pixels of snow, {stayed} still there from a hair aside");
            assert!(seen > 150 && stayed > seen * 3 / 4, "{shot}: {seen} {stayed}");
        }
    }

    /// Over the planets the glass of the cockpit is wet, or frozen at its edge:
    /// the panes change here and there and still let the view through.
    #[test]
    fn the_glass_is_wet_over_the_sea_and_frozen_over_the_ice() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        gpu.renderer.set_air(false);
        for shot in ["sea-cabin", "ice-cabin"] {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = 54.0;
            cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
            let state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
            let mut draw = |on: bool| {
                gpu.renderer.set_ship(on);
                gpu.render_and_read_rgba(&state).expect("cockpit view")
            };
            let (with, without) = (draw(true), draw(false));
            assert_eq!(with, draw(true), "a still image moves");
            // The middle of the front pane.
            let (mut marked, mut all) = (0, 0);
            for y in h * 18 / 100..h * 60 / 100 {
                for x in w * 34 / 100..w * 66 / 100 {
                    let i = ((y * w + x) * 4) as usize;
                    all += 1;
                    marked += ((0..3).any(|c| with[i + c].abs_diff(without[i + c]) > 14)) as usize;
                }
            }
            let share = marked as f64 / all as f64;
            eprintln!("{shot}: {share:.3} of the front pane is marked");
            assert!((0.02..0.5).contains(&share), "{shot}: {share}");
        }
    }

    /// The cockpit covers what is not a window, whatever way the head turns; the
    /// hole stays as it is behind the glass, and a still image does not move.
    #[test]
    fn the_cockpit_frames_the_view() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.shoot(&mut settings, gargantua_core::Shot::find("cabin").unwrap(), 0.0, false);
        for (head, hidden) in [([0.0, 0.0, 2.6], 0.40..0.85), ([3.0, 0.0, 1.6], 0.97..1.01)] {
            cam.cabin = head;
            let state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
            let mut draw = |state: &RenderState, on: bool| {
                gpu.renderer.set_ship(on);
                gpu.render_and_read_rgba(state).expect("cockpit view")
            };
            let (with, without) = (draw(&state, true), draw(&state, false));
            assert_eq!(with, draw(&state, true), "a still image moves");
            let apart = |i: usize| (0..3).map(|c| with[i + c].abs_diff(without[i + c])).max().unwrap();
            let share = (0..with.len()).step_by(4).filter(|&i| apart(i) > 2).count() as f64 / (w * h) as f64;
            let middle = ((h / 2 * w + w / 2) * 4) as usize;
            eprintln!("head {head:?}: {share:.3} of the view changes, {} in its middle", apart(middle));
            assert!(hidden.contains(&share), "{head:?}: {share}");
            assert!(head[0] > 0.0 || apart(middle) < 12, "the glass hides the hole");
        }
    }

    /// The volumetric light: only in Cinema and among the gas, still on a still
    /// image, with a front that crosses the ring as time goes by.
    #[test]
    fn the_volumetric_light_is_asked_for() {
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut draw = |shot: &str, physics: bool, glow: bool, time: f64| {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.disk_time = time;
            cam.shoot(&mut settings, gargantua_core::Shot::find(shot).unwrap(), 0.0, false);
            settings.gas_glow = glow;
            if physics {
                settings.style = gargantua_core::ImageStyle::Physics;
            }
            let mut state = cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
            state.ship = None;
            assert_eq!(state.gas_glow, glow && !physics);
            gpu.render_and_read_rgba(&state).expect("view")
        };
        let light = |a: &[u8]| a.iter().step_by(4).map(|&r| r as f64).sum::<f64>() / (w * h) as f64;
        // Asked for first, so that what follows is not without it by lateness.
        let lit = draw("ship", false, true, 47.0);
        assert_eq!(lit, draw("ship", false, true, 47.0), "a still image moves");
        for (shot, physics) in [("ship", true), ("wide", false)] {
            assert_eq!(draw(shot, physics, true, 47.0), draw(shot, physics, false, 47.0), "{shot}, physics {physics}");
        }
        let gain = |lit: &[u8], plain: &[u8]| light(lit) - light(plain);
        let still = gain(&lit, &draw("ship", false, false, 47.0));
        let crossed = gain(&draw("ship", false, true, 54.0), &draw("ship", false, false, 54.0));
        eprintln!("the light adds {still:.1} levels of red, {crossed:.1} as a front goes by");
        assert!(still > 1.0 && crossed > 1.3 * still, "{still} {crossed}");
    }

    /// A picture of a film is the light of its instants added up.
    #[test]
    fn a_film_adds_up_its_instants() {
        use crate::film::{self, Film};
        let (w, h) = (320, 180);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        // The film curve would bend the sum; stars are smaller than a pixel.
        let mut settings = film::settings();
        (settings.tonemap, settings.bloom_on, settings.stars) = (gargantua_core::ToneMap::Reinhard, false, false);
        let mut film = Film::new(settings, "flyby", 37.0, (w, h)).with_shutter(4.0, 1.0, 4);
        (0..52).for_each(|_| drop(film.next_picture()));
        let instants = film.next_picture();
        let blurred = gpu.expose(&instants).expect("picture");
        let alone: Vec<Vec<u8>> =
            instants.iter().map(|s| gpu.expose(&[RenderState { sample_count: 1, history_weight: 0.0, ..s.clone() }]).expect("instant")).collect();
        let gap = |a: &dyn Fn(usize) -> f32| {
            (0..blurred.len()).filter(|i| i % 4 != 3).map(|i| (a(i) - blurred[i] as f32).abs()).sum::<f32>() / (w * h * 3) as f32
        };
        let sum = gap(&|i| alone.iter().map(|p| p[i] as f32).sum::<f32>() / 4.0);
        let one = gap(&|i| alone[0][i] as f32);
        eprintln!("film: {sum:.2} from the sum of its instants, {one:.2} from the first");
        assert!(sum < 1.0 && one > 3.0 * sum, "{sum} {one}");
        // Drawn again, it is the same to the bit.
        assert_eq!(blurred, gpu.expose(&instants).expect("picture"));
    }

    /// Thick gas in front of the edge of the shadow hides it: laid over the
    /// gas, the unrolled ring drew a line down each side of the hole.
    #[test]
    fn no_ring_over_thick_gas() {
        use crate::film::{self, Film};
        let (w, h) = (1280u32, 720u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut film =
            Film::new(film::settings(), "flyby", 37.0, (w, h)).with_shutter(24.0, 0.0, 1).with_steps(120.0);
        (0..24 * 13).for_each(|_| drop(film.next_picture()));
        let state = film.next_picture();
        let shots = [true, false].map(|ring| {
            gpu.renderer.set_ring(ring);
            gpu.expose(&state).expect("picture")
        });
        let far = |shots: &[Vec<u8>; 2], rows: std::ops::Range<u32>| {
            let (a, b) = ((rows.start * w * 4) as usize, (rows.end * w * 4) as usize);
            (a..b).filter(|&i| shots[0][i].abs_diff(shots[1][i]) > 5).count()
        };
        let (above, below) = (far(&shots, 60..330), far(&shots, 395..500));
        eprintln!("ring: {above} values changed above the gas, {below} over it");
        assert!(above > 200, "no ring at all: {above}");
        assert_eq!(below, 0);
    }

    /// A lone bank of gas hides the hole from what lies behind it: its shadow
    /// falls outwards, leans with the shear, and nowhere else.
    #[test]
    fn a_bank_of_gas_casts_its_shadow_outwards() {
        use crate::renderer::{GAS_LIGHT_SIZE, bake_gas_light, gas_light_texture, scene_source};
        let gpu = HeadlessGpu::new(16, 16).expect("headless GPU init");
        let texture = |usage, side: u32| {
            gpu.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("lone_bank"),
                size: wgpu::Extent3d { width: side, height: side, depth_or_array_layers: side },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D3,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage,
                view_formats: &[],
            })
        };
        // Noise of 16 cells a side, two texels a cell: clear gas around a ball
        // whose first octave stands at log radius 1.6, half a turn, height 0.
        let side = 32u32;
        let noise = texture(wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST, side);
        let mut data = Vec::new();
        for z in 0..side {
            for y in 0..side {
                for x in 0..side {
                    let cell = |k: u32, at: f32| {
                        let d = (k as f32 + 0.5) * 0.5 - at;
                        d - 16.0 * (d / 16.0).round()
                    };
                    let r = cell(x, 14.4).hypot(cell(y, 8.0)).hypot(cell(z, 0.0));
                    data.extend([if r < 0.8 { 255 } else { 60 }, 0, 0, 0]);
                }
            }
        }
        let cube = |n: u32| wgpu::Extent3d { width: n, height: n, depth_or_array_layers: n };
        gpu.queue.write_texture(
            noise.as_image_copy(),
            &data,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(side * 4), rows_per_image: Some(side) },
            cube(side),
        );
        let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(scene_source().into()),
        });
        let sampler = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let light = gas_light_texture(&gpu.device);
        bake_gas_light(&gpu.device, &gpu.queue, &module, &sampler, &noise.create_view(&Default::default()), None, &light);
        let [w, h, d] = GAS_LIGHT_SIZE;
        let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(w * h * d * 4),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            light.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(w * 4),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: d },
        );
        gpu.queue.submit([encoder.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |r| r.unwrap());
        gpu.poll_wait();
        let data = buffer.slice(..).get_mapped_range().unwrap();
        // Light in the midplane at a turn and a log radius, for one channel.
        let at = |turn: f32, lr: f32, c: usize| {
            let x = (turn * w as f32) as u32 % w;
            let y = ((lr - 0.18) / (2.24 - 0.18) * (h - 1) as f32).round() as u32;
            f32::from(data[((d / 2 * h + y) * w + x) as usize * 4 + c]) / 255.0
        };
        // How much is missing at this radius, and around which turn.
        let shadow = |lr: f32, c: usize| {
            let missing = |k: u32| 1.0 - at((k as f32 + 0.5) / w as f32, lr, c);
            let sum: f32 = (0..w).map(missing).sum();
            let turn = (0..w).map(|k| (k as f32 + 0.5) / w as f32 * missing(k)).sum::<f32>();
            ((0..w).map(missing).fold(0.0, f32::max), turn / sum.max(1e-6))
        };
        let [early, late] = [0, 2].map(|c| {
            let (before, _) = shadow(1.42, c);
            let (behind, turn) = shadow(1.72, c);
            eprintln!("{before:.2} missing towards the hole, {behind:.2} behind the bank at turn {turn:.4}");
            assert!(before < 0.01 && behind > 0.25 && (turn - 0.5).abs() < 0.02);
            // The other layer of the gas has no bank there.
            assert!(shadow(1.72, c + 1).0 < 0.01);
            turn
        });
        // Outer orbits lag behind: with age, the shadow falls further along.
        assert!(late > early + 0.001, "{early} then {late}");
    }

    /// The overexposed film: the hole fills with a cold haze, the bright gas
    /// burns to a cream, and a held image takes it and gives it back.
    #[test]
    fn overexposed_film() {
        let (w, h) = (320, 180);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.reset_interstellar();
        cam.disk_time = 37.0;
        let mut state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
        state.moving = false;
        let plain = gpu.render_and_read_rgba(&state).expect("plain");
        state.reuse_scene = true;
        state.film_burn = true;
        let burnt = gpu.render_and_read_rgba(&state).expect("burnt");
        // The veil was missing: the scene is drawn once more, then held.
        assert!(!gpu.renderer.frame_reused);
        let held = gpu.render_and_read_rgba(&state).expect("held");
        assert!(gpu.renderer.frame_reused);
        let gap = burnt.iter().zip(&held).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
        assert!(gap <= 1, "a held image differs by {gap}");
        state.film_burn = false;
        let back = gpu.render_and_read_rgba(&state).expect("plain again");
        let gap = plain.iter().zip(&back).map(|(a, b)| a.abs_diff(*b) as f64).sum::<f64>() / plain.len() as f64;
        assert!(gap < 0.5, "mean difference {gap}");

        // Every pixel that was black, then the cream ones.
        let px = |v: &[u8]| -> Vec<[f32; 3]> { v.chunks(4).map(|c| [c[0] as f32, c[1] as f32, c[2] as f32]).collect() };
        let (plain, burnt) = (px(&plain), px(&burnt));
        let dark: Vec<_> = plain.iter().zip(&burnt).filter(|(p, _)| p.iter().all(|v| *v < 3.0)).map(|(_, b)| b).collect();
        let mean = |i: usize| dark.iter().map(|b| b[i]).sum::<f32>() / dark.len() as f32;
        eprintln!("haze {:.0} {:.0} {:.0} over {} pixels", mean(0), mean(1), mean(2), dark.len());
        assert!(dark.len() > 1000 && mean(2) > mean(0) && mean(2) > 15.0);
        let cream = |v: &[[f32; 3]]| v.iter().filter(|c| c[0] > 245.0 && c[1] > 225.0 && c[2] < c[1]).count();
        let (before, after) = (cream(&plain), cream(&burnt));
        eprintln!("cream pixels: {before} then {after}");
        assert!(after > before + 500);
    }

    /// Among the gas the burnt rim passes the white of an SDR screen in HDR
    /// only, and the two scales draw what a single pass does.
    #[test]
    fn near_gas_hdr_and_two_scales() {
        use gargantua_core::Shot;
        let (w, h) = (320, 180);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.reset_interstellar();
        cam.shoot(&mut settings, Shot::find("gas").unwrap(), 0.0, false);
        cam.disk_time = 37.0;
        let mut state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
        state.moving = false;
        assert!(state.near_disk() && state.gas_depth() == 1.0);
        let two = gpu.render_and_read_rgba(&state).expect("two scales");
        gpu.renderer.set_two_scales(false);
        let one = gpu.render_and_read_rgba(&state).expect("one pass");
        gpu.renderer.set_two_scales(true);
        let gap = two.iter().zip(&one).map(|(a, b)| a.abs_diff(*b) as f64).sum::<f64>() / two.len() as f64;
        assert!(gap > 0.0 && gap < 2.5, "mean difference {gap}");

        // One float channel reads back like four bytes.
        let format = wgpu::TextureFormat::R32Float;
        gpu.renderer.set_output_format(format);
        gpu.output_tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("float_output"),
            size: gpu.output_tex.size(),
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: gpu.output_tex.usage(),
            view_formats: &[],
        });
        gpu.output_view = gpu.output_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let mut peak = |hdr| {
            state.hdr_mode = hdr;
            let bytes = gpu.render_and_read_rgba(&state).expect("float view");
            bytes.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).fold(0.0, f32::max)
        };
        let (sdr, hdr) = (peak(0), peak(1));
        assert!(sdr <= 1.01 && sdr > 0.9, "SDR peak {sdr}");
        assert!(hdr > 1.3 && hdr < 1.9, "HDR peak {hdr}");
    }

    /// An eruption asked for rises over the disk, lights it up and leaves it as
    /// it was; the same disk time gives the same image.
    #[test]
    fn the_disk_erupts() {
        use gargantua_core::Shot;
        let (w, h) = (320, 180);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.reset_interstellar();
        cam.shoot(&mut settings, Shot::find("edge").unwrap(), 0.0, false);
        // From near and from afar, where a quiet view keeps its rays.
        for (shot, seen) in [("burst", 0.02), ("wide", 0.003)] {
            cam.shoot(&mut settings, Shot::find(shot).unwrap(), 0.0, false);
            let mut view = |age: Option<f64>, one_pass: bool| {
                // Between two eruptions of the schedule.
                cam.disk_time = 71.0;
                cam.burst_asked = None;
                let mut state = cam.step(&settings, 0.0, 0.0, w, h, 120.0, 0.6);
                assert_eq!(state.burst[0], 0.0);
                if let Some(age) = age {
                    let (way, place) = gargantua_core::burst::place(state.cam_pos, state.cam_rot, state.focal, 0.3);
                    state.burst = gargantua_core::burst::events(71.0, Some((71.0 - way - age, place)), 0.0, false);
                }
                (state.moving, state.use_cache, state.sample_count) = (false, false, 1);
                (state.jx, state.jy, state.history_weight) = (0.0, 0.0, 0.0);
                gpu.renderer.reset_history();
                gpu.renderer.set_two_scales(!one_pass);
                gpu.render_and_read_rgba(&state).expect("a view of the disk")
            };
            let changed = |a: &[u8], b: &[u8]| {
                let far = |(p, q): &(&[u8; 4], &[u8; 4])| p.iter().zip(*q).any(|(x, y)| x.abs_diff(*y) > 24);
                a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0).filter(far).count() as f64 / (w * h) as f64
            };
            let mean = |a: &[u8], b: &[u8]| {
                a.iter().zip(b).map(|(x, y)| x.abs_diff(*y) as f64).sum::<f64>() / a.len() as f64
            };
            let quiet = view(None, false);
            let (rising, risen) = (view(Some(0.0), false), view(Some(4.0), false));
            let share = [changed(&quiet, &rising), changed(&quiet, &risen)];
            eprintln!("{shot}: {share:.4?} of the frame, scales {:.3}", mean(&risen, &view(Some(4.0), true)));
            assert!(share[1] > seen && share[0] < 0.6 * share[1], "{shot}: {share:?}");
            assert_eq!(risen, view(Some(4.0), false), "the same disk time, the same image");
            assert!(mean(&risen, &view(Some(4.0), true)) < 2.5);
            // Asked for later than this disk time: its pipeline, and nothing to see.
            let before = view(Some(-60.0), false);
            assert_eq!(quiet, before);
        }
    }

    /// Near a planet, the hole kept from one picture to the next shows what every
    /// ray traced anew does, while time runs and the camera turns: each pixel is
    /// that of one of the last four pictures, for a quarter is traced each time.
    #[test]
    fn the_hole_kept_behind_a_planet_matches_the_full_trace() {
        use gargantua_core::{CameraMode, DESTINATIONS};
        let (w, h) = (640u32, 360u32);
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let planet = DESTINATIONS.iter().find(|d| d.cam == CameraMode::Planet).unwrap();
        for (shot, ice, [yaw, pitch, dist], turn) in [
            ("sea", false, [1.75, 0.15, 1.0112], 0.0),
            ("towers, turning", false, [1.70, 0.20, 1.035], 0.3),
            // High and still, the planet is kept too, and its lightning is not.
            ("ocean, arriving", false, [-1.0, 0.35, 1.9], 0.0),
            ("ice, arriving", true, [-1.0, 0.35, 1.9], 0.0),
            ("ocean, turning", false, [-1.0, 0.35, 1.9], 0.3),
            ("ice, turning fast", true, [-1.0, 0.35, 1.9], 0.6),
            ("ocean, by night", false, [0.6, 0.25, 1.6], 0.0),
        ] {
            let mut run = |hold: bool| {
                let mut settings = Settings::interstellar();
                let mut cam = CameraController::default();
                cam.disk_time = 54.0;
                cam.travel(&mut settings, planet, 0.0, false);
                settings.world = if ice { World::Ice } else { World::Ocean };
                (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (yaw, pitch, dist);
                gpu.renderer.reset_history();
                let mut last = Vec::new();
                for i in 0..14 {
                    cam.planet_yaw += turn / 60.0;
                    let mut state = cam.step(&settings, i as f64 * 1000.0 / 60.0, 1000.0 / 60.0, w, h, 120.0, 0.6);
                    (state.moving, state.use_cache, state.hold) = (false, false, hold);
                    (state.sample_count, state.history_weight, state.jx, state.jy) = (1, 0.0, 0.0, 0.0);
                    gpu.renderer.render_to_view(&gpu.output_view, w, h, &state);
                    if i > 9 {
                        last.push(gpu.read_output().expect("a view of the planet"));
                    }
                }
                (last, gpu.renderer.held_run())
            };
            let ((full, none), (kept, run)) = (run(false), run(true));
            assert_eq!((none, run), (0, 13), "{shot}: pictures drawn from the one before");
            let apart = kept[3].as_chunks::<4>().0.iter().enumerate().map(|(i, b)| {
                let off = full.iter().map(|full| {
                    let a = &full[4 * i..4 * i + 4];
                    (0..4).map(|k| a[k].abs_diff(b[k]) as u32).fold((0, 0), |(most, sum), d| (most.max(d), sum + d))
                });
                off.min().unwrap()
            });
            let (far, mean) = apart.fold((0.0, 0.0), |(far, mean), (most, sum)| {
                (far + f64::from(u8::from(most > 24)) / (w * h) as f64, mean + sum as f64 / kept[3].len() as f64)
            });
            eprintln!("{shot}: {mean:.3} apart, {:.3}% of the pixels far", far * 100.0);
            // In a fast turn the four pictures no longer lie over each other: gas that
            // is one of them late counts too.
            let most = if turn > 0.5 { 0.7 } else { 0.5 };
            assert!(mean < most && far < 0.003, "{shot}: {mean:.3}, {far:.5}");
        }
    }

    /// Captures of Gargantua and of the ocean planet from far to very near,
    /// as PPM files in $SHOTS, with the GPU time of each when BENCH=1:
    /// `SHOTS=dir cargo test -p gargantua-wgpu --release scene_views --
    /// --ignored --nocapture`. VIEW=a,b keeps those views, SIZE=WxH sets the
    /// size, FOV the field in degrees,
    /// FRAMES accumulates that many frames, STYLE=physics the other look,
    /// DIRECT=1 traces without the ray cache, ONE=1 in a single pass,
    /// STEPS= of integration, COMPARE=1 with both holes side by side, BURST=age with an eruption asked for that long ago, BURN=1 on an overexposed film, GLOW=1 with the volumetric light, AIR=0 without the air around the ship, RING=0 without the pass along the edge of the shadow.
    /// LIVE=n runs a view for n frames first, PACE ms apart (0: at rest, they add up), TURN radians a
    /// second around its planet; HOLD=0 keeps nothing of the hole between them.
    #[test]
    #[ignore]
    fn scene_views() {
        use gargantua_core::{CameraMode, DESTINATIONS, ImageStyle, Shot};
        let env = |k: &str| std::env::var(k).ok();
        let dir = env("SHOTS").expect("SHOTS directory");
        let (w, h) = env("SIZE")
            .and_then(|s| s.split_once('x').map(|(a, b)| (a.parse().unwrap(), b.parse().unwrap())))
            .unwrap_or((1280u32, 720u32));
        let frames: u32 = env("FRAMES").map_or(1, |v| v.parse().unwrap());
        let only = env("VIEW");
        let kept = |name: &str| only.as_deref().is_none_or(|v| v.split(',').any(|x| x == name));
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (sky, tables) = baked();
        gpu.renderer.upload_sky_assets(&sky);
        gpu.renderer.upload_tables(&tables);
        let mut shot = |name: &str, cam: &mut CameraController, settings: &Settings, aim: Option<[[f64; 3]; 2]>| {
            // A guided flight is already where it is because of its time.
            if !name.contains("-tour-") {
                cam.disk_time = env("TIME").map_or(37.0, |v| v.parse().unwrap());
            }
            let steps = env("STEPS").map_or(120.0, |v| v.parse().unwrap());
            let mut state = cam.step(settings, 0.0, 16.0, w, h, steps, 0.6);
            if let Some([pos, at]) = aim {
                look_at(&mut state, pos, at);
                state.beta = [0.0; 3];
            }
            state.disk_time = cam.disk_time as f32;
            state.burst = [0.0; 4];
            if let Some(age) = env("BURST") {
                let age: f64 = age.parse().unwrap();
                let (way, place) = gargantua_core::burst::place(state.cam_pos, state.cam_rot, state.focal, 0.5 * settings.hole_spin() as f64);
                state.burst = gargantua_core::burst::events(cam.disk_time, Some((cam.disk_time - age - way, place)), 20.0, false);
            }
            state.gas_glow = env("GLOW").is_some();
            state.pillars = env("PILLARS").is_some();
            state.moving = false;
            state.use_cache &= env("DIRECT").is_none();
            state.hold = env("HOLD").as_deref() != Some("0");
            gpu.renderer.set_two_scales(env("ONE").is_none());
            gpu.renderer.set_ship(env("SHIP").as_deref() != Some("0"));
            gpu.renderer.set_air(env("AIR").as_deref() != Some("0"));
            gpu.renderer.set_ring(env("RING").as_deref() != Some("0"));
            if let (Some(n), None) = (env("LIVE").map(|v| v.parse::<u32>().unwrap()), aim) {
                let spin = env("TURN").map_or(0.0, |v| v.parse::<f64>().unwrap());
                let pace = env("PACE").map_or(1000.0 / 60.0, |v| v.parse::<f64>().unwrap());
                // By fours: a GPU left idle between two frames slows down.
                let mut times = Vec::new();
                let mut t0 = std::time::Instant::now();
                for i in 0..=n {
                    if i > 0 {
                        cam.planet_yaw += spin / 60.0;
                    }
                    let mut live = cam.step(settings, i as f64 * pace, if i > 0 { pace } else { 0.0 }, w, h, steps, 0.6);
                    (live.moving, live.sample_count, live.history_weight) = (false, 1, 0.0);
                    (live.jx, live.jy) = (0.0, 0.0);
                    if pace == 0.0 && i > 0 {
                        // At rest the pictures add up.
                        let j = gargantua_core::settings::HALTON[(i as usize - 1) % 8];
                        (live.sample_count, live.history_weight) = (i + 1, i as f32 / (i + 1) as f32);
                        (live.jx, live.jy) = ((j[0] - 0.5) * 1.25 / w as f32, (j[1] - 0.5) * 1.25 / h as f32);
                    }
                    (live.use_cache, live.hold) = (false, env("HOLD").as_deref() != Some("0"));
                    gpu.renderer.render_to_view(&gpu.output_view, w, h, &live);
                    if i % 4 == 0 {
                        gpu.poll_wait();
                        times.push(t0.elapsed().as_secs_f64() * 1e3 / 4.0);
                        t0 = std::time::Instant::now();
                    }
                }
                let mut late = times.split_off(times.len() / 2);
                late.sort_by(f64::total_cmp);
                eprintln!("{name}: {:.2} ms live, worst {:.2}", late[late.len() / 4], late[late.len() - 1]);
                let last = gpu.read_output().expect("live view");
                write_ppm(&format!("{dir}/{name}.ppm"), w, h, &last);
                return;
            }
            if env("BENCH").is_some() {
                gpu.render_and_read_rgba(&state).expect("warm-up");
                // Short runs, the best of many: others may be using the GPU.
                let ms = (0..60)
                    .map(|_| {
                        let t0 = std::time::Instant::now();
                        for _ in 0..2 {
                            gpu.renderer.render_to_view(&gpu.output_view, w, h, &state);
                        }
                        gpu.poll_wait();
                        t0.elapsed().as_secs_f64() * 1e3 / 2.0
                    })
                    .fold(f64::INFINITY, f64::min);
                eprintln!("{name}: {ms:.2} ms");
            }
            gpu.renderer.reset_history();
            let mut rgba = Vec::new();
            for k in 0..frames {
                let j = gargantua_core::settings::HALTON[k as usize % 8];
                state.sample_count = k + 1;
                (state.jx, state.jy) = if k == 0 {
                    (0.0, 0.0)
                } else {
                    ((j[0] - 0.5) * 1.25 / w as f32, (j[1] - 0.5) * 1.25 / h as f32)
                };
                state.history_weight = k as f32 / (k + 1) as f32;
                rgba = gpu.render_and_read_rgba(&state).expect("view");
            }
            write_ppm(&format!("{dir}/{name}.ppm"), w, h, &rgba);
        };
        let mut settings = Settings::interstellar();
        if env("STYLE").as_deref() == Some("physics") {
            settings.style = ImageStyle::Physics;
        }
        settings.film_burn = env("BURN").is_some();
        settings.compare = env("COMPARE").is_some();
        // SPIN=0 is Schwarzschild.
        if let Some(spin) = env("SPIN") {
            settings.spin = spin.parse().unwrap();
            if settings.spin == 0.0 {
                settings.metric = gargantua_core::Metric::Schwarzschild;
            }
        }
        if let Some(fov) = env("FOV") {
            settings.fov = fov.parse().unwrap();
        }
        // Gargantua: the opening view, then positions and targets of a pass
        // over the disk, down to a few scale heights.
        let hole: [(&str, [f64; 3], [f64; 3]); 9] = [
            ("large", [4.8, 1.05, 16.8], [0.0, 0.0, 0.0]),
            ("haut", [2.0, 9.0, 9.0], [0.0, 0.0, 0.0]),
            ("approche", [-2.0, 0.55, 10.4], [1.0, 0.0, 0.0]),
            ("rasant", [-1.5, 0.42, 7.6], [2.0, 0.05, 0.0]),
            ("survol", [2.2, 0.75, 6.6], [-1.2, 0.0, 2.6]),
            ("nappe", [3.0, 0.32, 5.6], [-2.0, 0.05, 2.0]),
            ("dessus", [0.6, 2.2, 5.6], [-0.2, 0.0, 3.8]),
            ("bord", [1.6, 0.5, 4.0], [-0.6, 0.05, 0.0]),
            ("tranche", [-4.0, 0.10, 11.0], [1.0, 0.0, 0.0]),
        ];
        for (name, pos, at) in hole {
            if kept(name) {
                shot(name, &mut CameraController::default(), &settings, Some([pos, at]));
            }
        }
        // AIM=x,y,z,x,y,z;… adds positions with their targets.
        for (k, v) in env("AIM").iter().flat_map(|v| v.split(';')).enumerate() {
            let v: Vec<f64> = v.split(',').map(|x| x.parse().unwrap()).collect();
            let aim = [[v[0], v[1], v[2]], [v[3], v[4], v[5]]];
            shot(&format!("vise-{k}"), &mut CameraController::default(), &settings, Some(aim));
        }
        // ORBIT=yaw,pitch,distance;… adds views of the orbit camera.
        for (k, v) in env("ORBIT").iter().flat_map(|v| v.split(';')).enumerate() {
            let v: Vec<f64> = v.split(',').map(|x| x.parse().unwrap()).collect();
            let mut cam = CameraController::default();
            cam.reset_interstellar();
            (cam.yaw, cam.pitch, cam.dist) = (v[0], v[1], v[2]);
            shot(&format!("orbite-{k}"), &mut cam, &settings, None);
        }
        // Before a giant wave, SEA=ahead,altitude placing the camera
        // (heights of the wave, planet radii).
        if kept("vagues") {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            // The last WAIT seconds are lived, not jumped over.
            let wait = env("WAIT").map_or(0, |v| v.parse::<u32>().unwrap());
            cam.disk_time = env("TIME").map_or(37.0, |v| v.parse().unwrap()) - wait as f64;
            cam.shoot(&mut settings, Shot::find("sea").unwrap(), 0.0, false);
            if let Some(v) = env("SEA") {
                let v: Vec<f64> = v.split(',').map(|x| x.parse().unwrap()).collect();
                cam.planet_yaw = gargantua_core::sea::before(cam.planet_yaw, cam.planet_pitch, v[0], cam.disk_time);
                cam.planet_dist = 1.0 + v[1];
                cam.sea_ride = Some(v[0]);
            }
            for i in 0..wait * 60 {
                cam.step(&settings, i as f64 * 1000.0 / 60.0, 1000.0 / 60.0, w, h, 120.0, 0.6);
            }
            shot("vagues", &mut cam, &settings, None);
        }
        // The planet: its arrival view, then a descent to the clouds.
        let planet = DESTINATIONS.iter().find(|d| d.cam == CameraMode::Planet).unwrap();
        for (name, yaw, pitch, dist) in [
            ("p-arrivee", -1.0, 0.35, 1.9),
            ("p-globe", 2.6, 0.25, 4.0),
            ("p-jour", 2.5, 0.30, 1.6),
            ("p-nuages", 2.2, 0.30, 1.2),
            ("p-mer", 1.75, 0.15, 1.0112),
            ("p-vague", 1.60, -0.30, 1.0112),
            ("p-tours", 1.70, 0.20, 1.035),
            ("p-ras", 1.9, 0.20, 1.06),
            ("p-terminateur", 1.35, 0.15, 1.15),
            ("p-lever", -0.9, 0.10, 1.08),
            // The frozen one.
            ("g-arrivee", -1.0, 0.35, 1.9),
            ("g-globe", 2.6, 0.25, 4.0),
            ("g-descente", 2.0, 0.30, 1.12),
            ("g-plaques", 1.75, 0.30, 1.035),
            ("g-falaises", 1.70, 0.20, 1.0175),
            ("g-ras", 1.66, 0.10, 1.005),
            // The desert.
            ("s-arrivee", -1.0, 0.35, 1.9),
            ("s-globe", 2.6, 0.25, 4.0),
            ("s-descente", 2.0, 0.30, 1.12),
            ("s-crepuscule", 1.35, 0.15, 1.15),
            ("s-tables", 1.9, 0.10, 1.016),
            ("s-ras", 1.62, 0.55, 1.0075),
        ] {
            if !kept(name) {
                continue;
            }
            // PLANET=yaw,pitch,distance replaces them.
            let v: Vec<f64> = env("PLANET")
                .map_or(vec![yaw, pitch, dist], |v| v.split(',').map(|x| x.parse().unwrap()).collect());
            let (yaw, pitch, dist) = (v[0], v[1], v[2]);
            let mut cam = CameraController::default();
            cam.travel(&mut settings, planet, 0.0, false);
            settings.world = match &name[..2] {
                "g-" => World::Ice,
                "s-" => World::Sand,
                _ => World::Ocean,
            };
            (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (yaw, pitch, dist);
            shot(name, &mut cam, &settings, None);
        }
        // The guided flights, at these seconds.
        for (name, view) in [("p-tour", "tour"), ("g-tour", "ice-tour"), ("s-tour", "sand-tour")] {
            if kept(name) {
                for at in env("AT").unwrap_or("5,15,25,33,40,46,51,60,67,76".into()).split(',') {
                    let mut cam = CameraController::default();
                    cam.disk_time = env("TIME").map_or(37.0, |v| v.parse().unwrap());
                    cam.shoot(&mut settings, gargantua_core::Shot::find(view).unwrap(), 0.0, true);
                    let mut now = 0.0;
                    while now < 1000.0 * at.parse::<f64>().unwrap() {
                        now += 1000.0 / 60.0;
                        cam.step(&settings, now, 1000.0 / 60.0, 64, 36, 120.0, 0.6);
                    }
                    // It stops there.
                    cam.on_drag(&mut settings, 0.0, 0.0, now);
                    shot(&format!("{name}-{at}"), &mut cam, &settings, None);
                }
            }
        }
        // The planet's own views, and the closest shots of the flyby.
        for (name, view) in [
            ("p-vue-nuages", "clouds"),
            ("p-vue-mer", "sea"),
            ("p-cockpit", "sea-cabin"),
            ("g-vue-falaises", "ice-cliffs"),
            ("g-vue-glace", "ice-ground"),
            ("g-cockpit", "ice-cabin"),
            ("s-vue-dunes", "sand-dunes"),
            ("s-vue-tables", "sand-rocks"),
            ("s-cockpit", "sand-cabin"),
        ] {
            if kept(name) {
                let mut cam = CameraController::default();
                cam.disk_time = env("TIME").map_or(37.0, |v| v.parse().unwrap());
                cam.shoot(&mut settings, Shot::find(view).unwrap(), 0.0, false);
                shot(name, &mut cam, &settings, None);
            }
        }
        // The ship's own view, or SHIP=yaw,pitch,distance around it.
        if kept("vaisseau") {
            let mut settings = Settings::interstellar();
            settings.film_burn = env("BURN").is_some();
            let mut cam = CameraController::default();
            cam.shoot(&mut settings, Shot::find("ship").unwrap(), 0.0, false);
            if let Some(v) = env("SHIP").filter(|v| v != "0") {
                let v: Vec<f64> = v.split(',').map(|x| x.parse().unwrap()).collect();
                (cam.ship_yaw, cam.ship_pitch, cam.ship_dist) = (v[0], v[1], v[2]);
            }
            shot("vaisseau", &mut cam, &settings, None);
        }
        // Its cockpit, HEAD=yaw,pitch,distance to the glass.
        if kept("cabine") {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.shoot(&mut settings, Shot::find("cabin").unwrap(), 0.0, false);
            if let Some(v) = env("HEAD") {
                cam.cabin = std::array::from_fn(|i| v.split(',').nth(i).unwrap().parse().unwrap());
            }
            // CONSOLE=1: the pilot leans to the console (QA1), in LEAN of the way.
            if env("CONSOLE").is_some() {
                cam.set_console(&settings, true);
                for _ in 0..env("LEAN").map_or(11, |v| v.parse().unwrap()) {
                    cam.step(&settings, 0.0, 100.0, w, h, 120.0, 0.6);
                }
            }
            shot("cabine", &mut cam, &settings, None);
        }
        // The undocking, UNDOCK=t,t,… seconds from its start.
        for at in env("UNDOCK").iter().flat_map(|v| v.split(',')) {
            let mut settings = Settings::interstellar();
            let mut cam = CameraController::default();
            cam.shoot(&mut settings, Shot::find("undock").unwrap(), 0.0, true);
            if let Some(v) = env("HEAD") {
                cam.cabin = std::array::from_fn(|i| v.split(',').nth(i).unwrap().parse().unwrap());
            }
            cam.set_undock(Some(at.parse().unwrap()));
            shot(&format!("detache-{at:0>5}"), &mut cam, &settings, None);
        }
        let mut settings = Settings::interstellar();
        settings.film_burn = env("BURN").is_some();
        for (name, at) in [("vol-7", 7.0), ("vol-13", 13.0), ("vol-16", 16.0), ("vol-18", 18.5), ("vol-21", 21.5), ("vol-24", 24.0)] {
            if kept(name) {
                let mut cam = CameraController::default();
                cam.set_mode(&mut settings, CameraMode::Flyby, 0.001);
                cam.step(&settings, 0.0, 16.0, w, h, 120.0, 0.6);
                cam.flyby_t0_ms = Some(-at * 1000.0);
                shot(name, &mut cam, &settings, None);
            }
        }
        // The fall, FALL=t,t,… seconds into the film.
        for at in env("FALL").iter().flat_map(|v| v.split(',')) {
            let mut cam = CameraController::default();
            cam.reset_interstellar();
            cam.set_mode(&mut settings, CameraMode::Fall, 0.001);
            cam.flyby_t0_ms = Some(-at.parse::<f64>().unwrap() * 1000.0);
            shot(&format!("chute-{at:0>5}"), &mut cam, &settings, None);
        }
    }

    /// Writes RGBA8 pixels as a binary PPM.
    /// Writes views of the Pillars of Creation and times them: `NEBULA` holds,
    /// between semicolons, seconds of the guided flight, ids of `SHOTS`, or an
    /// eye, the point it looks at and the field, seven numbers between commas.
    /// `SHOTS=dir NEBULA="0;22;nebula-jet" cargo test -p gargantua-wgpu --release
    /// nebula_views -- --ignored --nocapture`. SIZE, FRAMES and STEPS as above;
    /// MOVING=1 draws them as in motion, INFRARED=1 in infrared (or part of the way).
    #[test]
    #[ignore]
    fn nebula_views() {
        use gargantua_core::{DESTINATIONS, nebula};
        let env = |k: &str| std::env::var(k).ok();
        let dir = env("SHOTS").expect("SHOTS directory");
        let (w, h) = env("SIZE")
            .and_then(|s| s.split_once('x').map(|(a, b)| (a.parse().unwrap(), b.parse().unwrap())))
            .unwrap_or((1280u32, 720u32));
        let number = |k: &str, or: f32| env(k).map_or(or, |v| v.parse().unwrap());
        let mut gpu = HeadlessGpu::new(w, h).expect("headless GPU init");
        let (mut settings, mut cam) = (Settings::interstellar(), CameraController::default());
        cam.travel(&mut settings, DESTINATIONS.iter().find(|d| d.id == "nebula").unwrap(), 0.0, false);
        let t0 = std::time::Instant::now();
        for (i, what) in env("NEBULA").unwrap_or("0".into()).split(';').enumerate() {
            let numbers: Vec<f64> = what.split(',').filter_map(|x| x.parse().ok()).collect();
            cam.nebula.view = match numbers[..] {
                [t] => nebula::flight(t),
                [a, b, c, d, e, f, field] => nebula::View::from_eye([a, b, c], [d, e, f], field),
                _ => nebula::shot(what),
            };
            let mut state = cam.step(&settings, 0.0, 16.0, w, h, number("STEPS", 120.0), 0.6);
            state.moving = env("MOVING").is_some();
            state.infrared = number("INFRARED", 0.0);
            (state.sample_count, state.jx, state.jy) = (1, 0.0, 0.0);
            gpu.renderer.reset_history();
            let mut rgba = gpu.render_and_read_rgba(&state).expect("view");
            if i == 0 {
                eprintln!("first picture {:.0} ms", t0.elapsed().as_secs_f64() * 1e3);
            }
            let ms = (0..12)
                .map(|_| {
                    let t0 = std::time::Instant::now();
                    for _ in 0..3 {
                        gpu.renderer.render_to_view(&gpu.output_view, w, h, &state);
                    }
                    gpu.poll_wait();
                    t0.elapsed().as_secs_f64() * 1e3 / 3.0
                })
                .fold(f64::INFINITY, f64::min);
            for k in 1..number("FRAMES", 1.0) as u32 {
                let j = gargantua_core::settings::HALTON[k as usize % 8];
                (state.jx, state.jy) = ((j[0] - 0.5) * 1.25 / w as f32, (j[1] - 0.5) * 1.25 / h as f32);
                (state.sample_count, state.history_weight) = (k + 1, k as f32 / (k + 1) as f32);
                rgba = gpu.render_and_read_rgba(&state).expect("view");
            }
            eprintln!("{what}: {ms:.2} ms");
            write_ppm(&format!("{dir}/neb-{i}.ppm"), w, h, &rgba);
        }
    }

    fn write_ppm(path: &str, w: u32, h: u32, rgba: &[u8]) {
        let mut ppm = format!("P6 {w} {h} 255\n").into_bytes();
        rgba.chunks_exact(4).for_each(|p| ppm.extend_from_slice(&p[..3]));
        std::fs::write(path, ppm).unwrap();
    }

    /// Points the camera of `state` from `pos` at `at`, 46 degrees high.
    fn look_at(state: &mut gargantua_core::RenderState, pos: [f64; 3], at: [f64; 3]) {
        let f = {
            let d = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
            let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
            d.map(|v| v / l)
        };
        let r = {
            let c = [-f[2], 0.0, f[0]];
            let l = c[0].hypot(c[2]);
            c.map(|v| v / l)
        };
        let u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
        state.cam_pos = pos.map(|v| v as f32);
        state.cam_rot = [r, u, f.map(|v| -v)].concat().iter().map(|v| *v as f32).collect::<Vec<_>>().try_into().unwrap();
        state.focal = 1.0 / (23.0f32).to_radians().tan();
        state.disk_time = 37.0;
    }

}
