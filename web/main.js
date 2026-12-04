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
const sciHud = document.getElementById('sciHud');
const toastEl = document.getElementById('toast');
const controls = document.getElementById('controls');
const brandMeta = document.getElementById('brandMeta');
const fpsBadge = document.getElementById('fpsBadge');
const cinemaBars = document.getElementById('cinemaBars');
const splitLine = document.getElementById('splitLine');
const splitLab = document.getElementById('splitLab');
const splitKerr = document.getElementById('splitKerr');
const shortcutsDialog = document.getElementById('shortcutsDialog');

const ui = {
  playback: document.getElementById('playback'),
  metric: document.getElementById('metric'),
  spin: document.getElementById('spin'),
  spinValue: document.getElementById('spinValue'),
  quality: document.getElementById('quality'),
  style: document.getElementById('style'),
  tonemap: document.getElementById('tonemap'),
  cam: document.getElementById('cam'),
  expo: document.getElementById('expo'),
  expoValue: document.getElementById('expoValue'),
  speed: document.getElementById('speed'),
  speedValue: document.getElementById('speedValue'),
  dockSpeed: document.getElementById('dockSpeed'),
  dockSpeedValue: document.getElementById('dockSpeedValue'),
  raycache: document.getElementById('raycache'),
  doppler: document.getElementById('doppler'),
  bloom: document.getElementById('bloom'),
  compare: document.getElementById('compare'),
  jets: document.getElementById('jets'),
  probe: document.getElementById('probe'),
  bundles: document.getElementById('bundles'),
  ana: document.getElementById('ana'),
  ghost: document.getElementById('ghost'),
  ca: document.getElementById('ca'),
  cinemaBarsToggle: document.getElementById('cinemaBarsToggle'),
  btnShot: document.getElementById('btnShot'),
  btnSci: document.getElementById('btnSci'),
  btnHud: document.getElementById('btnHud'),
  btnHelp: document.getElementById('btnHelp'),
  btnOptions: document.getElementById('btnOptions'),
  btnCloseControls: document.getElementById('btnCloseControls'),
  btnReset: document.getElementById('btnReset'),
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
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}

function setControlsOpen(open) {
  controls.hidden = !open;
  ui.btnOptions.setAttribute('aria-expanded', String(open));
}

function setHudOpen(open) {
  hud.hidden = !open;
  ui.btnHud.setAttribute('aria-pressed', String(open));
}

function setSciOpen(open) {
  sciHud.hidden = !open;
  ui.btnSci.setAttribute('aria-pressed', String(open));
}

async function downloadPng(app) {
  try {
    const snap = await app.snapshot();
    const out = document.createElement('canvas');
    out.width = snap.width;
    out.height = snap.height;
    const ctx = out.getContext('2d');
    const img = new ImageData(new Uint8ClampedArray(snap.data), snap.width, snap.height);
    ctx.putImageData(img, 0, 0);
    const link = document.createElement('a');
    link.download = `gargantua-${Date.now()}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    toast('Capture PNG téléchargée');
  } catch (e) {
    toast('Capture impossible : ' + (e?.message || e));
  }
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
    const label = s.paused ? 'Reprendre la lecture' : 'Mettre en pause';
    ui.playback.setAttribute('aria-label', label);
    ui.playback.setAttribute('aria-pressed', String(Boolean(s.paused)));
    ui.playback.textContent = s.paused ? 'Pause' : 'Play';
    ui.metric.value = s.metric;
    ui.spin.value = s.spin;
    ui.spin.disabled = s.metric !== 'kerr' && !s.compare;
    ui.spinValue.textContent = (s.metric === 'kerr' || s.compare) ? Number(s.spin).toFixed(3) : '0.000';
    ui.quality.value = s.quality;
    ui.style.value = s.style;
    ui.tonemap.value = s.tonemap || 'agx';
    ui.cam.value = s.cam;
    const ev = Math.log2(Math.max(s.expo, 1 / 256));
    ui.expo.value = ev.toFixed(1);
    ui.expoValue.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(1)}`;
    ui.speed.value = s.speed;
    ui.speedValue.textContent = `${Number(s.speed).toFixed(1)}×`;
    ui.dockSpeed.value = s.speed;
    ui.dockSpeedValue.textContent = `${Number(s.speed).toFixed(1)}×`;
    ui.raycache.checked = s.ray_cache;
    ui.doppler.checked = s.doppler;
    ui.bloom.checked = s.bloom_on;
    ui.compare.checked = s.compare;
    ui.jets.checked = s.jets;
    ui.probe.checked = s.probe;
    ui.bundles.checked = s.bundles;
    ui.ana.checked = s.ana;
    ui.ghost.checked = s.ghost;
    ui.ca.checked = s.ca;
    ui.cinemaBarsToggle.checked = s.cinema_bars;
    cinemaBars.hidden = !s.cinema_bars;
    splitLine.hidden = !s.compare;
    splitLab.hidden = !s.compare;
    splitKerr.textContent = `Kerr (a★ = ${Number(s.spin).toFixed(3)})`;
  };
  syncControls();
  ui.playback.disabled = false;
  ui.playback.onclick = () => {
    const cur = settings();
    const nextPaused = !cur.paused;
    const patch = { paused: nextPaused };
    if (!nextPaused && cur.speed <= 0) patch.speed = 1.0;
    app.set_settings(JSON.stringify(patch));
    syncControls();
    toast(nextPaused ? 'En pause' : 'En direct');
  };
  ui.metric.onchange = () => { app.set_settings(JSON.stringify({ metric: ui.metric.value })); syncControls(); };
  ui.spin.oninput = () => {
    const spin = Number(ui.spin.value);
    ui.spinValue.textContent = spin.toFixed(3);
    splitKerr.textContent = `Kerr (a★ = ${spin.toFixed(3)})`;
    app.set_settings(JSON.stringify({ spin }));
  };
  ui.quality.onchange = () => app.set_settings(JSON.stringify({ quality: ui.quality.value }));
  ui.style.onchange = () => app.set_settings(JSON.stringify({ style: ui.style.value }));
  ui.tonemap.onchange = () => app.set_settings(JSON.stringify({ tonemap: ui.tonemap.value }));
  ui.cam.onchange = () => app.set_settings(JSON.stringify({ cam: ui.cam.value }));
  ui.expo.oninput = () => {
    const ev = Number(ui.expo.value);
    ui.expoValue.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(1)}`;
    app.set_settings(JSON.stringify({ expo: Math.pow(2, ev) }));
  };
  const onSpeedInput = val => {
    const speed = Number(val);
    ui.speed.value = speed;
    ui.dockSpeed.value = speed;
    const text = `${speed.toFixed(1)}×`;
    ui.speedValue.textContent = text;
    ui.dockSpeedValue.textContent = text;
    app.set_settings(JSON.stringify({ speed }));
  };
  ui.speed.oninput = () => onSpeedInput(ui.speed.value);
  ui.dockSpeed.oninput = () => onSpeedInput(ui.dockSpeed.value);
  ui.raycache.onchange = () => app.set_settings(JSON.stringify({ ray_cache: ui.raycache.checked }));
  ui.doppler.onchange = () => app.set_settings(JSON.stringify({ doppler: ui.doppler.checked }));
  ui.bloom.onchange = () => app.set_settings(JSON.stringify({ bloom_on: ui.bloom.checked }));
  ui.compare.onchange = () => { app.set_settings(JSON.stringify({ compare: ui.compare.checked })); syncControls(); };
  ui.jets.onchange = () => app.set_settings(JSON.stringify({ jets: ui.jets.checked }));
  ui.probe.onchange = () => app.set_settings(JSON.stringify({ probe: ui.probe.checked }));
  ui.bundles.onchange = () => app.set_settings(JSON.stringify({ bundles: ui.bundles.checked }));
  ui.ana.onchange = () => app.set_settings(JSON.stringify({ ana: ui.ana.checked }));
  ui.ghost.onchange = () => app.set_settings(JSON.stringify({ ghost: ui.ghost.checked }));
  ui.ca.onchange = () => app.set_settings(JSON.stringify({ ca: ui.ca.checked }));
  ui.cinemaBarsToggle.onchange = () => {
    app.set_settings(JSON.stringify({ cinema_bars: ui.cinemaBarsToggle.checked }));
    syncControls();
  };

  for (const btn of controls.querySelectorAll('[data-preset]')) {
    btn.onclick = () => {
      toast(app.apply_preset(btn.dataset.preset));
      syncControls();
    };
  }
  ui.btnReset.onclick = () => { toast(app.key_down('r', false, false)); syncControls(); };
  ui.btnShot.onclick = () => downloadPng(app);
  ui.btnSci.onclick = () => setSciOpen(sciHud.hidden);
  ui.btnHud.onclick = () => setHudOpen(hud.hidden);
  ui.btnHelp.onclick = () => shortcutsDialog.showModal();
  ui.btnOptions.onclick = () => setControlsOpen(controls.hidden);
  ui.btnCloseControls.onclick = () => setControlsOpen(false);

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
    if (e.key === 'Escape' && !controls.hidden) { setControlsOpen(false); return; }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLButtonElement && e.key === ' ')) return;
    if (e.key === 'h' && !e.repeat) { setHudOpen(hud.hidden); return; }
    if (e.key === 't' && !e.repeat) { setSciOpen(sciHud.hidden); return; }
    if (e.key === 'o' && !e.repeat) { setControlsOpen(controls.hidden); return; }
    if (e.key === '?' && !e.repeat) { shortcutsDialog.open ? shortcutsDialog.close() : shortcutsDialog.showModal(); return; }
    if (e.key === 's' && !e.repeat && settings().cam !== 'free') { downloadPng(app); return; }
    if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    toast(app.key_down(e.key, e.shiftKey, e.repeat));
    syncControls();
  });
  addEventListener('keyup', e => app.key_up(e.key, e.shiftKey));

  // Startup assets, baked in parallel Workers by the same WASM module.
  const skyRes = settings().sky_res;
  const pending = new Map();
  const bakeStart = performance.now();
  brandMeta.textContent = 'Rust · WebGPU · Cuisson…';
  const assetsDone = new Promise((resolve, reject) => {
    const cores = navigator.hardwareConcurrency || 4;
    const tableParts = Math.max(1, Math.min(4, cores - 3));
    const kinds = ['sky', 'diffuse', 'atlas',
      ...Array.from({ length: tableParts }, (_, i) => `tables:${i}/${tableParts}`)];
    let uploaded = 0;
    const upload = (kind, bytes, ms) => {
      app.upload_asset(kind, bytes, ms);
      if (++uploaded === kinds.length) {
        brandMeta.textContent = 'Rust · WebGPU';
        resolve(performance.now() - bakeStart);
      }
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
    if (now - lastHud < 250) return;
    lastHud = now;
    const s = JSON.parse(app.stats());
    fpsBadge.textContent = `${s.fps.toFixed(0)} FPS`;
    if (!hud.hidden) {
      hud.textContent = [
        `${s.fps.toFixed(1)} img/s · ${s.frameMs.toFixed(1)} ms`,
        `sortie ${s.out.join('×')} · scène ${s.scene.join('×')}`,
        `pas ${s.steps?.toFixed(0) ?? '–'} · échantillons ${s.sampleCount}`,
        `cache ${s.cache.enabled ? (s.cache.used ? 'actif' : 'prêt') : 'désactivé'} (${s.cache.layout})`,
        `assets ${s.assets.ready ? 'prêts' : 'en cours…'}`,
        s.adapter,
      ].join('\n');
    }
    if (!sciHud.hidden) {
      sciHud.textContent = app.telemetry();
    }
  };
  if (params.get('hud') === '1') setHudOpen(true);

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
