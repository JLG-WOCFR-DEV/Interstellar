//! Core simulation, relativistic camera mechanics, Schwarzschild lookup tables,
//! and HYG sky / point-star atlas generation shared across native (GPUI / wgpu)
//! and Web (WASM / WebGPU) builds of Gargantua.

pub mod burst;
pub mod camera;
pub mod fall;
pub mod physics;
pub mod nebula;
pub mod quality;
pub mod ice;
pub mod sand;
pub mod sea;
pub mod tour;
pub mod settings;
pub mod ship;
pub mod sky;
pub mod sound;
pub mod tables;

pub use camera::{
    CameraController, CameraFrame, DESTINATIONS, Destination, FreeKeys, KEY_TURN, NO_BURST, PLANET_RADIUS, RenderState, SHOTS, Shot, SUN_DIST_MAX, SUN_DIST_MIN,
    SUN_RADIUS_KM, SUN_TIME_SCALE, WORM_AZIM, WORM_DIST, sun_events,
    WORM_THROAT,
};
pub use physics::{
    GEO_M, GeodesicState, RelativisticTelemetry, disk_spin_constants, kerr_blr, kerr_horizon_r,
    kerr_schild_beta,
    kerr_isco_r, kerr_photon_spheres,
};
pub use quality::QualityPilot;
pub use settings::{
    BLOOM_RADII, VEIL_RADII, BlackHolePreset, CameraMode, DEFAULT_MOTION_SCALE, HALTON, ImageStyle, Metric,
    PLUNGE_RACE_SPIN, QualityPreset, RENDER_VER, Settings, ToneMap, World, bloom_filter_mix,
    history_weight,
};
pub use ship::ShipView;
pub use sky::{
    BakedAssets, CubeMipLevel, PointSky, StarAtlas, StarCatalog, bake_all_sky_assets,
    bake_point_sky, bake_sky, build_star_atlas, sky_cube_size,
};
pub use tables::{
    SchwarzschildTables, Table2D, build_schwarzschild_tables, build_schwarzschild_tables_part,
    merge_schwarzschild_tables_part,
};
