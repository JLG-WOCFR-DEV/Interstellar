//! Web entry point of Gargantua.
//!
//! Runs the shared `gargantua-wgpu` renderer on a WebGPU `<canvas>` from
//! `wasm32-unknown-unknown`. The page (`web/index.html`) drives the frame loop
//! with `requestAnimationFrame` and forwards input; the startup assets are baked
//! by the same module inside Web Workers (`bake_asset`) and handed back as
//! packed byte buffers (`App::upload_asset`).
//!
//! On native targets the crate is empty so the workspace still builds.

#[cfg(target_family = "wasm")]
mod pack;
#[cfg(target_family = "wasm")]
mod web;

#[cfg(target_family = "wasm")]
pub use web::*;
