// Web entry point: the Rust renderer (crates/gargantua-web) on a WebGPU canvas.
//
// Query parameters: cache=storage (storage-buffer ray cache), manual=1 (no
// requestAnimationFrame loop; tests call gargantua.frame(t)), metric, spin,
// quality, raycache=0|1, hud=1.
import init, { start, bake_asset } from './pkg/gargantua_web.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const status = document.getElementById('status');
const hud = document.getElementById('hud');
const toastEl = document.getElementById('toast');
const ui = {
  playback: document.getElementById('playback'),
  metric: document.getElementById('metric'),
  spin: document.getElementById('spin'),
  quality: document.getElementById('quality'),
  raycache: document.getElementById('raycache'),
};

function fail(message) {
  status.textContent = message;
  status.classList.add('error');
  status.hidden = false;
  throw new Error(message);
}

let toastTimer = 0;
function toast(text) {
  if (!text) return;
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
}

async function boot() {
  if (!navigator.gpu) fail('WebGPU n’est pas disponible dans ce navigateur.');
  await init();
  let app;
  try {
    app = await start(canvas, params.get('cache') || undefined);
  } catch (e) {
    fail(String(e?.message || e));
  }

  const patch = {};
  if (params.has('metric')) patch.metric = params.get('metric');
  if (params.has('spin')) patch.spin = Number(params.get('spin'));
  if (params.has('quality')) patch.quality = params.get('quality');
  if (params.has('raycache')) patch.ray_cache = params.get('raycache') === '1';
  if (params.has('paused')) patch.paused = params.get('paused') === '1';
  if (Object.keys(patch).length) app.set_settings(JSON.stringify(patch));

  const settings = () => JSON.parse(app.settings());
  const syncControls = () => {
    const s = settings();
    ui.playback.textContent = s.paused ? 'Reprendre la lecture' : 'Mettre en pause';
    ui.metric.value = s.metric;
    ui.spin.value = s.spin;
    ui.spin.disabled = s.metric !== 'kerr';
    ui.quality.value = s.quality;
    ui.raycache.checked = s.ray_cache;
  };
  syncControls();
  ui.playback.disabled = false;
  ui.playback.onclick = () => {
    app.set_settings(JSON.stringify({ paused: !settings().paused }));
    syncControls();
  };
  ui.metric.onchange = () => { app.set_settings(JSON.stringify({ metric: ui.metric.value })); syncControls(); };
  ui.spin.oninput = () => app.set_settings(JSON.stringify({ spin: Number(ui.spin.value) }));
  ui.quality.onchange = () => app.set_settings(JSON.stringify({ quality: ui.quality.value }));
  ui.raycache.onchange = () => app.set_settings(JSON.stringify({ ray_cache: ui.raycache.checked }));

  // Input.
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    app.pointer_down(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointermove', e => app.pointer_move(e.clientX, e.clientY));
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => app.pointer_up());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    app.wheel(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
  }, { passive: false });
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLButtonElement && e.key === ' ')) return;
    if (e.key === 'h' && !e.repeat) { hud.hidden = !hud.hidden; return; }
    if (e.key === 'o' && !e.repeat) { ui.metric.parentElement.hidden = !ui.metric.parentElement.hidden; return; }
    if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    toast(app.key_down(e.key, e.shiftKey, e.repeat));
    syncControls();
  });
  addEventListener('keyup', e => app.key_up(e.key, e.shiftKey));

  // Startup assets, baked in parallel Workers by the same WASM module. The
  // Schwarzschild tables, the longest job, are split into interleaved shares.
  // The faint-star cubemap and the atlas upload together, diffuse first.
  const skyRes = settings().sky_res;
  const pending = new Map();
  const bakeStart = performance.now();
  const assetsDone = new Promise((resolve, reject) => {
    const cores = navigator.hardwareConcurrency || 4;
    const tableParts = Math.max(1, Math.min(4, cores - 3));
    const kinds = ['sky', 'diffuse', 'atlas',
      ...Array.from({ length: tableParts }, (_, i) => `tables:${i}/${tableParts}`)];
    let uploaded = 0;
    const upload = (kind, bytes, ms) => {
      app.upload_asset(kind, bytes, ms);
      if (++uploaded === kinds.length) resolve(performance.now() - bakeStart);
    };
    const received = (kind, bytes, ms) => {
      if (kind === 'atlas' || kind === 'diffuse') {
        pending.set(kind, [bytes, ms]);
        if (pending.size === 2) {
          upload('diffuse', ...pending.get('diffuse'));
          upload('atlas', ...pending.get('atlas'));
        }
      } else {
        upload(kind, bytes, ms);
      }
    };
    const onMainThread = kind => setTimeout(() => {
      const t0 = performance.now();
      try { received(kind, bake_asset(kind, skyRes), performance.now() - t0); } catch (e) { reject(e); }
    });
    for (const kind of kinds) {
      let worker;
      try {
        worker = new Worker(new URL('./bake-worker.js', import.meta.url), { type: 'module' });
      } catch {
        onMainThread(kind);
        continue;
      }
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (data.error) { onMainThread(kind); return; }
        try { received(data.kind, data.bytes, data.ms); } catch (e) { reject(e); }
      };
      worker.onerror = e => { e.preventDefault(); worker.terminate(); onMainThread(kind); };
      worker.postMessage({ kind, skyRes });
    }
  });

  status.hidden = true;
  window.gargantua = app;
  window.gargantuaAssets = assetsDone;
  assetsDone.catch(e => fail('Préparation du ciel impossible : ' + (e?.message || e)));

  let lastHud = 0;
  const updateHud = now => {
    if (hud.hidden || now - lastHud < 250) return;
    lastHud = now;
    const s = JSON.parse(app.stats());
    hud.textContent = [
      `${s.fps.toFixed(1)} img/s · ${s.frameMs.toFixed(1)} ms`,
      `sortie ${s.out.join('×')} · scène ${s.scene.join('×')}`,
      `pas ${s.steps?.toFixed(0) ?? '–'} · échantillons ${s.sampleCount}`,
      `cache ${s.cache.enabled ? (s.cache.used ? 'actif' : 'prêt') : 'désactivé'} (${s.cache.layout})`,
      `assets ${s.assets.ready ? 'prêts' : 'en cours…'}`,
      s.adapter,
    ].join('\n');
  };
  if (params.get('hud') === '1') hud.hidden = false;

  if (params.get('manual') !== '1') {
    const tick = now => {
      app.frame(now);
      updateHud(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  return app;
}

window.gargantuaReady = boot();
