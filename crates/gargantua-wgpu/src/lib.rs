//! Shared `wgpu` renderer for Gargantua.
//!
//! Compiles the exact same `shaders/wgsl/*.wgsl` sources used by `index.html`,
//! supporting both zero-copy rendering into a host `wgpu::TextureView`
//! (such as GPUI Fast's `WgpuDynamicTexture` or a WebGPU canvas surface) and
//! headless GPU verification/benchmarking on native hardware.

#[cfg(not(target_family = "wasm"))]
pub mod headless;
pub mod renderer;
pub mod uniforms;

pub use renderer::{CacheLayout, CachePreference, CacheStats, GargantuaRenderer};
pub use uniforms::{SceneUniform, Vec4Uniform};
pub use wgpu;
