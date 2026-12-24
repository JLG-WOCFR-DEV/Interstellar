#!/usr/bin/env bash
# Builds the Rust/WebGPU web entry point into web/pkg (served with web/index.html).
# Needs the wasm32-unknown-unknown target and wasm-bindgen-cli matching the
# wasm-bindgen version in Cargo.lock:
#   rustup target add wasm32-unknown-unknown
#   cargo install wasm-bindgen-cli --version 0.2.130 --locked
set -euo pipefail
cd "$(dirname "$0")/.."

# Panic messages hold the paths of the sources: keep the home folder out of what
# gets published.
export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }--remap-path-prefix=$HOME=/src"
cargo build --release --target wasm32-unknown-unknown -p gargantua-web
wasm-bindgen --target web --no-typescript --out-dir web/pkg \
  target/wasm32-unknown-unknown/release/gargantua_web.wasm
if command -v wasm-opt >/dev/null; then
  wasm-opt -O3 --enable-bulk-memory --enable-nontrapping-float-to-int \
    -o web/pkg/gargantua_web_bg.wasm web/pkg/gargantua_web_bg.wasm
fi
ls -l web/pkg/gargantua_web_bg.wasm
