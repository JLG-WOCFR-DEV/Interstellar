use std::time::Instant;

use gargantua_core::{
    CameraController, ImageStyle, Metric, QualityPreset, Settings, StarCatalog,
    bake_all_sky_assets, build_schwarzschild_tables,
};
use gargantua_wgpu::headless::HeadlessGpu;

fn main() -> anyhow::Result<()> {
    let width = 1280u32;
    let height = 720u32;

    let t0 = Instant::now();
    let tables = build_schwarzschild_tables();
    let tables_ms = t0.elapsed().as_secs_f64() * 1000.0;

    let t1 = Instant::now();
    let catalog = StarCatalog::embedded_hyg();
    let sky = bake_all_sky_assets(2048, &catalog);
    let sky_ms = t1.elapsed().as_secs_f64() * 1000.0;

    println!(
        "CPU Rust (Rayon) baking: tables = {tables_ms:.1} ms, sky 2048 + HYG atlas = {sky_ms:.1} ms (total {:.1} ms)",
        tables_ms + sky_ms
    );

    // GPUI_LIMITS=1 opens the device with GPUI Fast's downlevel limits, where
    // the ray cache uses its storage-buffer layout.
    let gpui_limits = std::env::var("GPUI_LIMITS").is_ok_and(|v| v == "1");
    let mut gpu = if gpui_limits {
        HeadlessGpu::new_gpui_limits(width, height)?
    } else {
        HeadlessGpu::new(width, height)?
    };
    println!(
        "GPU adapter: {} ({:?}, {:?}) | ray_cache_supported={}",
        gpu.adapter_info.name,
        gpu.adapter_info.backend,
        gpu.adapter_info.device_type,
        gpu.renderer.cache_stats().supported,
    );

    gpu.renderer.upload_tables(&tables);
    gpu.renderer.upload_sky_assets(&sky);

    // (name, metric, spin, use_cache, rebuild the cache every frame)
    let cases: [(&str, Metric, f32, bool, bool); 5] = [
        ("Schwarzschild 720p (direct)", Metric::Schwarzschild, 0.0, false, false),
        ("Kerr a*=0.6 720p (direct)", Metric::Kerr, 0.6, false, false),
        ("Kerr a*=0.998 720p (direct)", Metric::Kerr, 0.998, false, false),
        ("Kerr a*=0.6 720p (cache build)", Metric::Kerr, 0.6, true, true),
        ("Kerr a*=0.6 720p (cache shade)", Metric::Kerr, 0.6, true, false),
    ];

    for (name, metric, spin, use_cache, rebuild) in cases {
        let bloom_on = true;
        let mut settings = Settings::interstellar();
        settings.metric = metric;
        settings.spin = spin;
        settings.quality = QualityPreset::High;
        settings.style = ImageStyle::Cinema;
        settings.bloom_on = bloom_on;
        settings.ray_cache = use_cache;

        let mut cam = CameraController::default();
        // Warmup (8 frames)
        for i in 0..8 {
            let mut st = cam.step(&settings, i as f64 * 16.0, 16.0, width, height, 150.0, 1.0);
            st.use_cache = use_cache;
            gpu.renderer
                .render_to_view(&gpu.output_view, width, height, &st);
        }
        gpu.poll_wait();

        // Measure 21 frames
        let mut times = Vec::with_capacity(21);
        for i in 0..21 {
            let mut st =
                cam.step(&settings, (8 + i) as f64 * 16.0, 16.0, width, height, 150.0, 1.0);
            st.use_cache = use_cache;
            if rebuild {
                gpu.renderer.invalidate();
            }
            let start = Instant::now();
            gpu.renderer
                .render_to_view(&gpu.output_view, width, height, &st);
            gpu.poll_wait();
            times.push(start.elapsed().as_secs_f64() * 1000.0);
        }
        times.sort_by(|a, b| a.total_cmp(b));
        let med = times[times.len() / 2];
        let layout = if use_cache {
            format!(" [{:?}]", gpu.renderer.cache_stats().layout)
        } else {
            String::new()
        };
        println!("  {name:<32} median = {med:.2} ms ({:.1} FPS){layout}", 1000.0 / med);
    }

    Ok(())
}
