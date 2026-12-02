// Bakes one startup asset with the same WASM module as the page and transfers
// the packed bytes back.
import init, { bake_asset } from './pkg/gargantua_web.js';

const ready = init();

self.onmessage = async ({ data: { kind, skyRes } }) => {
  try {
    await ready;
    const t0 = performance.now();
    const bytes = bake_asset(kind, skyRes);
    self.postMessage({ kind, bytes, ms: performance.now() - t0 }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ kind, error: String(e?.message || e) });
  }
};
