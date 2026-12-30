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
  hdrMode: document.getElementById('hdrMode'),
  cam: document.getElementById('cam'),
  expo: document.getElementById('expo'),
  expoValue: document.getElementById('expoValue'),
  bloomAmt: document.getElementById('bloomAmt'),
  bloomAmtValue: document.getElementById('bloomAmtValue'),
  stars: document.getElementById('stars'),
  pillars: document.getElementById('pillars'),
  pointStars: document.getElementById('pointStars'),
  skyGain: document.getElementById('skyGain'),
  skyGainValue: document.getElementById('skyGainValue'),
  skyRes: document.getElementById('skyRes'),
  scale: document.getElementById('scale'),
  scaleValue: document.getElementById('scaleValue'),
  inclination: document.getElementById('inclination'),
  inclinationValue: document.getElementById('inclinationValue'),
  distance: document.getElementById('distance'),
  distanceValue: document.getElementById('distanceValue'),
  fov: document.getElementById('fov'),
  fovValue: document.getElementById('fovValue'),
  steps: document.getElementById('steps'),
  stepsValue: document.getElementById('stepsValue'),
  speed: document.getElementById('speed'),
  speedValue: document.getElementById('speedValue'),
  dockSpeed: document.getElementById('dockSpeed'),
  dockSpeedValue: document.getElementById('dockSpeedValue'),
  raycache: document.getElementById('raycache'),
  lensing: document.getElementById('lensing'),
  doppler: document.getElementById('doppler'),
  bloom: document.getElementById('bloom'),
  filmBurn: document.getElementById('filmBurn'),
  gasGlow: document.getElementById('gasGlow'),
  sound: document.getElementById('sound'),
  volume: document.getElementById('volume'),
  organ: document.getElementById('organ'),
  compare: document.getElementById('compare'),
  jets: document.getElementById('jets'),
  probe: document.getElementById('probe'),
  planet: document.getElementById('planet'),
  ice: document.getElementById('ice'),
  sand: document.getElementById('sand'),
  worm: document.getElementById('worm'),
  shipBoard: document.getElementById('shipBoard'),
  shipBoardLabel: document.getElementById('shipBoardLabel'),
  shipBoardCell: document.getElementById('shipBoardCell'),
  dockBoard: document.getElementById('dockBoard'),
  wormGo: document.getElementById('wormGo'),
  wormGoLabel: document.getElementById('wormGoLabel'),
  wormGoCell: document.getElementById('wormGoCell'),
  sunFlare: document.getElementById('sunFlare'),
  sunFlareLabel: document.getElementById('sunFlareLabel'),
  sunFlareCell: document.getElementById('sunFlareCell'),
  sunActivity: document.getElementById('sunActivity'),
  sunLoops: document.getElementById('sunLoops'),
  sunCorona: document.getElementById('sunCorona'),
  sunOptions: ['sunActivityLabel', 'sunActivity', 'sunLoopsLabel', 'sunLoops', 'sunCoronaLabel', 'sunCorona']
    .map(id => document.getElementById(id)),
  probeR: document.getElementById('probeR'),
  probeRValue: document.getElementById('probeRValue'),
  probeRLabel: document.getElementById('probeRLabel'),
  probeRCell: document.getElementById('probeRCell'),
  bundles: document.getElementById('bundles'),
  ana: document.getElementById('ana'),
  ghost: document.getElementById('ghost'),
  ca: document.getElementById('ca'),
  vig: document.getElementById('vig'),
  cinemaBarsToggle: document.getElementById('cinemaBarsToggle'),
  tabGraphics: document.getElementById('tabGraphics'),
  tabScience: document.getElementById('tabScience'),
  panelGraphics: document.getElementById('panelGraphics'),
  panelScience: document.getElementById('panelScience'),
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

function setActiveTab(tab) {
  const isSci = tab === 'science';
  ui.tabGraphics.setAttribute('aria-selected', String(!isSci));
  ui.tabScience.setAttribute('aria-selected', String(isSci));
  ui.panelGraphics.hidden = isSci;
  ui.panelScience.hidden = !isSci;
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
    link.download = `black-hole-${Date.now()}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    toast('Image PNG exportée');
  } catch (e) {
    toast('Export impossible : ' + (e?.message || e));
  }
}

// The bake asked for last: earlier ones must not overwrite its sky.
let skyBake = 0;

function bakeSkyAssets(app, skyRes, includeTables) {
  const bake = ++skyBake;
  const pending = new Map();
  const bakeStart = performance.now();
  brandMeta.textContent = 'Rust - WebGPU · Cuisson…';
  return new Promise((resolve, reject) => {
    const cores = navigator.hardwareConcurrency || 4;
    const tableParts = Math.max(1, Math.min(4, cores - 3));
    const kinds = ['sky', 'diffuse', 'atlas',
      ...(includeTables ? Array.from({ length: tableParts }, (_, i) => `tables:${i}/${tableParts}`) : [])];
    let uploaded = 0;
    const upload = (kind, bytes, ms) => {
      const stale = bake !== skyBake;
      if (!stale || kind.startsWith('tables')) app.upload_asset(kind, bytes, ms);
      if (++uploaded === kinds.length) {
        if (!stale) brandMeta.textContent = 'Rust - WebGPU';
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
}

async function boot() {
  if (!navigator.gpu) fail('WebGPU n’est pas disponible dans ce navigateur.');
  await init();
  let app;
  try {
    app = await start(canvas, params.get('cache') || undefined, params.get('manual') !== '1');
  } catch (e) {
    fail(String(e?.message || e));
  }

  const patch = {};
  if (params.has('metric')) patch.metric = params.get('metric');
  if (params.has('spin')) patch.spin = Number(params.get('spin'));
  if (params.has('quality')) patch.quality = params.get('quality');
  if (params.has('raycache')) patch.ray_cache = params.get('raycache') === '1';
  if (params.has('paused')) patch.paused = params.get('paused') === '1';
  if (params.has('film')) patch.film_burn = params.get('film') === '1';
  if (params.has('glow')) patch.gas_glow = params.get('glow') === '1';
  if (params.has('pillars')) patch.pillars = params.get('pillars') === '1';
  if (params.has('infrared')) patch.infrared = params.get('infrared') === '1';
  if (params.has('hdr')) patch.hdr_mode = Number(params.get('hdr')) || 0;
  if (params.has('planet')) patch.planet = params.get('planet') === '1';
  if (params.has('ice') || params.has('sand')) patch.world = params.get('sand') === '1' ? 'sand' : params.get('ice') === '1' ? 'ice' : 'ocean';
  if (params.has('worm')) patch.worm = params.get('worm') === '1';
  if (['orbit', 'flyby', 'fall', 'ship', 'cabin', 'cinematic', 'free', 'geodesic', 'planet', 'wormhole', 'sun', 'nebula'].includes(params.get('cam'))) patch.cam = params.get('cam');
  if (Object.keys(patch).length) app.set_settings(JSON.stringify(patch));
  const viewPatch = {};
  for (const k of ['yaw', 'pitch', 'dist', 'hyaw', 'hpitch', 'hdist', 'cyaw', 'cpitch', 'cdist', 'undock', 'pyaw', 'ppitch', 'pdist']) {
    if (params.has(k) && Number.isFinite(Number(params.get(k)))) viewPatch[k] = Number(params.get(k));
  }
  if (params.has('aboard')) viewPatch.aboard = params.get('aboard') === '1';
  if (params.has('console')) viewPatch.console = params.get('console') === '1';
  if (Object.keys(viewPatch).length) app.apply_view(JSON.stringify(viewPatch));

  const settings = () => JSON.parse(app.settings());
  const viewState = () => JSON.parse(app.view_state());
  const syncViewUrl = () => {
    try {
      const s = settings();
      const v = viewState();
      const u = new URL(location.href);
      u.searchParams.set('metric', s.metric);
      u.searchParams.set('spin', String(s.spin));
      u.searchParams.set('paused', s.paused ? '1' : '0');
      u.searchParams.set('cam', s.cam);
      for (const k of ['aboard', 'hyaw', 'hpitch', 'hdist', 'cyaw', 'cpitch', 'cdist', 'console', 'undock', 'pyaw', 'ppitch', 'pdist', 'planet', 'ice', 'sand', 'worm']) {
        u.searchParams.delete(k);
      }
      if (s.planet || s.cam === 'planet') u.searchParams.set('planet', '1');
      if (s.world !== 'ocean' && (s.planet || s.cam === 'planet')) u.searchParams.set(s.world, '1');
      if (s.worm || s.cam === 'wormhole') u.searchParams.set('worm', '1');
      if (s.cam === 'ship') {
        u.searchParams.set('hyaw', v.hyaw.toFixed(3));
        u.searchParams.set('hpitch', v.hpitch.toFixed(3));
        u.searchParams.set('hdist', v.hdist.toFixed(4));
        if (v.aboard) {
          u.searchParams.set('aboard', '1');
          u.searchParams.set('cyaw', v.cyaw.toFixed(3));
          u.searchParams.set('cpitch', v.cpitch.toFixed(3));
          u.searchParams.set('cdist', v.cdist.toFixed(2));
        }
      } else if (s.cam === 'cabin') {
        u.searchParams.set('cyaw', v.cyaw.toFixed(3));
        u.searchParams.set('cpitch', v.cpitch.toFixed(3));
        u.searchParams.set('cdist', v.cdist.toFixed(2));
      } else if (s.cam === 'planet') {
        if (v.aboard) u.searchParams.set('aboard', '1');
        u.searchParams.set('pyaw', v.pyaw.toFixed(3));
        u.searchParams.set('ppitch', v.ppitch.toFixed(3));
        u.searchParams.set('pdist', v.pdist.toFixed(4));
      }
      if (s.pillars) u.searchParams.set('pillars', '1'); else u.searchParams.delete('pillars');
      if (s.infrared && s.cam === 'nebula') u.searchParams.set('infrared', '1'); else u.searchParams.delete('infrared');
      if (v.console) u.searchParams.set('console', '1');
      if (v.undock !== null) u.searchParams.set('undock', v.undock.toFixed(1));
      history.replaceState(null, '', u);
    } catch {}
  };
  const orbit = () => JSON.parse(app.camera_orbit());
  const syncOrbitSliders = () => {
    const o = orbit();
    const deg = o.pitch * 180 / Math.PI;
    ui.inclination.value = deg.toFixed(1);
    ui.inclinationValue.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    ui.distance.value = o.dist.toFixed(1);
    ui.distanceValue.textContent = o.dist.toFixed(1);
  };
  // The planet and the wormhole show their HUD in the science panel.
  const atBody = () => app.destination() !== 'gargantua';
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const navigation = createNavigator({
    places: JSON.parse(app.destinations()),
    pictures: DESTINATION_PICTURES,
    shots: JSON.parse(app.shots()),
    at: () => app.destination(),
    on: id => app.shot_on(id),
    shoot: id => {
      toast(app.shoot(id, !still.matches));
      syncControls();
      syncViewUrl();
    },
    travel: id => {
      toast(app.travel(id, !still.matches));
      setSciOpen(atBody());
      syncControls();
      syncViewUrl();
    },
  });
  const syncControls = () => {
    const s = settings();
    navigation.sync();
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
    ui.hdrMode.value = String(s.hdr_mode || 0);
    ui.cam.value = s.cam;
    const ev = Math.log2(Math.max(s.expo, 1 / 256));
    ui.expo.value = ev.toFixed(1);
    ui.expoValue.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(1)}`;
    ui.bloomAmt.value = s.bloom;
    ui.bloomAmtValue.textContent = Number(s.bloom).toFixed(2);
    ui.stars.checked = s.stars;
    ui.pillars.checked = s.stars && s.pillars;
    ui.pointStars.value = String(s.point_stars);
    ui.skyGain.value = s.sky;
    ui.skyGainValue.textContent = Number(s.sky).toFixed(2);
    ui.skyRes.value = String(s.sky_res);
    ui.scale.value = s.scale;
    ui.scaleValue.textContent = `${Number(s.scale).toFixed(2)}×`;
    ui.fov.value = s.fov;
    ui.fovValue.textContent = `${Math.round(s.fov)}°`;
    ui.steps.value = s.steps;
    ui.stepsValue.textContent = String(Math.round(s.steps));
    ui.speed.value = s.speed;
    ui.speedValue.textContent = `${Number(s.speed).toFixed(1)}×`;
    ui.dockSpeed.value = s.speed;
    ui.dockSpeedValue.textContent = `${Number(s.speed).toFixed(1)}×`;
    ui.raycache.checked = s.ray_cache;
    ui.lensing.checked = s.lensing;
    ui.doppler.checked = s.doppler;
    ui.bloom.checked = s.bloom_on;
    ui.filmBurn.checked = s.film_burn;
    ui.gasGlow.checked = s.gas_glow;
    ui.sound.checked = s.sound;
    ui.volume.value = s.sound_volume;
    ui.organ.checked = s.sound && s.organ;
    sound.set(s.sound, s.sound_volume, s.organ);
    ui.compare.checked = s.compare;
    ui.jets.checked = s.jets;
    ui.probe.checked = s.probe;
    const planet = s.planet || s.cam === 'planet';
    ui.planet.checked = planet && s.world === 'ocean';
    ui.ice.checked = planet && s.world === 'ice';
    ui.sand.checked = planet && s.world === 'sand';
    ui.probeR.value = s.probe_r;
    ui.probeRValue.textContent = Number(s.probe_r).toFixed(1);
    ui.probeRLabel.hidden = !s.probe && !planet;
    ui.probeRCell.hidden = !s.probe && !planet;
    ui.worm.checked = s.worm || s.cam === 'wormhole';
    const isShip = s.cam === 'ship';
    const aboard = isShip && app.aboard();
    const boardLabel = aboard ? 'Sortir du vaisseau (C)' : 'Monter à bord (C)';
    ui.shipBoardLabel.hidden = !isShip;
    ui.shipBoardCell.hidden = !isShip;
    ui.shipBoard.textContent = boardLabel;
    ui.shipBoard.setAttribute('aria-pressed', String(aboard));
    ui.dockBoard.hidden = !isShip;
    ui.dockBoard.textContent = aboard ? 'Sortir (C)' : 'Monter à bord (C)';
    ui.dockBoard.setAttribute('aria-pressed', String(aboard));
    ui.wormGoLabel.hidden = s.cam !== 'wormhole';
    ui.wormGoCell.hidden = s.cam !== 'wormhole';
    ui.sunFlareLabel.hidden = s.cam !== 'sun';
    ui.sunFlareCell.hidden = s.cam !== 'sun';
    for (const el of ui.sunOptions) el.hidden = s.cam !== 'sun';
    ui.sunActivity.value = String(s.sun_activity);
    ui.sunLoops.checked = s.sun_loops;
    ui.sunCorona.checked = s.sun_corona;
    ui.bundles.checked = s.bundles;
    ui.ana.checked = s.ana;
    ui.ghost.checked = s.ghost;
    ui.ca.checked = s.ca;
    ui.vig.checked = s.vig;
    ui.cinemaBarsToggle.checked = s.cinema_bars;
    cinemaBars.hidden = !s.cinema_bars;
    splitLine.hidden = !s.compare;
    splitLab.hidden = !s.compare;
    splitKerr.textContent = `Kerr (a★ = ${Number(s.spin).toFixed(3)})`;
    syncOrbitSliders();
  };
  // Aboard the ship, and nearly nothing outside (sound.js).
  const setSound = on => { app.set_settings(JSON.stringify({ sound: on })); syncControls(); };
  const sound = createSound({ changed: setSound });
  sound.button.className = 'pill-btn icon-btn';
  ui.btnHelp.before(sound.button);
  // The console of the cockpit, from close by (navigator.js).
  const setConsole = on => { app.set_console(on); syncViewUrl(); };
  const consoleUi = createConsole({ toggle: () => setConsole(!app.console()[1]), away: () => ui.dockBoard.hidden ? canvas : ui.dockBoard });
  consoleUi.button.className = 'pill-btn';
  ui.dockBoard.after(consoleUi.button);
  document.querySelector('.dock').before(consoleUi.read);
  const readConsole = () => {
    const [here, open, load, way] = app.console();
    consoleUi.show({ here: here > 0, open: open > 0, load, way });
  };
  ui.sound.onchange = () => setSound(ui.sound.checked);
  // Asking for the organ turns the sound on.
  ui.organ.onchange = () => {
    const organ = ui.organ.checked;
    app.set_settings(JSON.stringify(organ ? { organ, sound: true } : { organ }));
    syncControls();
  };
  ui.volume.oninput = () => { app.set_settings(JSON.stringify({ sound_volume: Number(ui.volume.value) })); syncControls(); };
  const hear = now => {
    const [playing, aboard, r, cinema, front, load, nebula, undock, world, high, s, crest, breaks] = app.heard();
    sound.step({ load, playing: playing > 0, aboard: aboard > 0, r: r < 0 ? null : r, cinema: cinema > 0, front: front < 0 ? null : front, nebula: nebula < 0 ? null : nebula, undock: undock < 0 ? null : undock,
      air: high === undefined ? null : { world: ['ocean', 'ice', 'sand'][world], high, s, crest, breaks } }, now);
  };
  syncControls();
  ui.playback.disabled = false;
  ui.playback.onclick = () => {
    const cur = settings();
    const nextPaused = !cur.paused;
    const p = { paused: nextPaused };
    if (!nextPaused && cur.speed <= 0) p.speed = 1.0;
    app.set_settings(JSON.stringify(p));
    syncControls();
    syncViewUrl();
    toast(nextPaused ? 'En pause' : 'En direct');
  };
  const toggleBoard = () => {
    toast(app.toggle_aboard());
    syncControls();
    syncViewUrl();
  };
  ui.shipBoard.onclick = toggleBoard;
  ui.dockBoard.onclick = toggleBoard;
  ui.metric.onchange = () => { app.set_settings(JSON.stringify({ metric: ui.metric.value })); syncControls(); };
  ui.spin.oninput = () => {
    const spin = Number(ui.spin.value);
    ui.spinValue.textContent = spin.toFixed(3);
    splitKerr.textContent = `Kerr (a★ = ${spin.toFixed(3)})`;
    app.set_settings(JSON.stringify({ spin }));
  };
  ui.quality.onchange = () => { app.set_settings(JSON.stringify({ quality: ui.quality.value })); syncControls(); };
  ui.style.onchange = () => app.set_settings(JSON.stringify({ style: ui.style.value }));
  ui.tonemap.onchange = () => app.set_settings(JSON.stringify({ tonemap: ui.tonemap.value }));
  ui.hdrMode.onchange = () => {
    const hdr_mode = Number(ui.hdrMode.value) | 0;
    app.set_settings(JSON.stringify({ hdr_mode }));
    const hdrScreen = matchMedia('(dynamic-range: high)').matches;
    if (hdr_mode === 0) toast('Sortie SDR');
    else if (!app.hdr_ready()) toast('HDR indisponible dans ce navigateur');
    else toast(hdrScreen ? 'HDR étendu actif' : 'HDR étendu (écran SDR détecté)');
  };
  ui.cam.onchange = () => {
    app.set_settings(JSON.stringify({ cam: ui.cam.value }));
    if (atBody()) setSciOpen(true);
    syncControls();
    syncViewUrl();
  };
  ui.expo.oninput = () => {
    const ev = Number(ui.expo.value);
    ui.expoValue.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(1)}`;
    app.set_settings(JSON.stringify({ expo: Math.pow(2, ev) }));
  };
  ui.bloomAmt.oninput = () => {
    const bloom = Number(ui.bloomAmt.value);
    ui.bloomAmtValue.textContent = bloom.toFixed(2);
    app.set_settings(JSON.stringify({ bloom }));
  };
  ui.stars.onchange = () => app.set_settings(JSON.stringify({ stars: ui.stars.checked }));
  // They are part of the sky, and bring it back.
  ui.pillars.onchange = () => {
    app.set_settings(JSON.stringify(ui.pillars.checked ? { pillars: true, stars: true } : { pillars: false }));
    syncViewUrl();
  };
  ui.pointStars.onchange = () => app.set_settings(JSON.stringify({ point_stars: Number(ui.pointStars.value) }));
  ui.skyGain.oninput = () => {
    const sky = Number(ui.skyGain.value);
    ui.skyGainValue.textContent = sky.toFixed(2);
    app.set_settings(JSON.stringify({ sky }));
  };
  ui.skyRes.onchange = () => {
    const sky_res = Number(ui.skyRes.value);
    app.set_settings(JSON.stringify({ sky_res }));
    toast(`Cuisson du ciel ${sky_res}…`);
    bakeSkyAssets(app, sky_res, false)
      .then(() => { if (settings().sky_res === sky_res) toast(`Ciel ${sky_res} prêt`); })
      .catch(e => toast('Erreur ciel : ' + (e?.message || e)));
  };
  ui.scale.oninput = () => {
    const scale = Number(ui.scale.value);
    ui.scaleValue.textContent = `${scale.toFixed(2)}×`;
    app.set_settings(JSON.stringify({ quality: 'custom', scale }));
    ui.quality.value = 'custom';
  };
  ui.inclination.oninput = () => {
    const deg = Number(ui.inclination.value);
    ui.inclinationValue.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    const o = orbit();
    app.set_orbit(o.yaw, deg * Math.PI / 180, o.dist);
  };
  ui.distance.oninput = () => {
    const dist = Number(ui.distance.value);
    ui.distanceValue.textContent = dist.toFixed(1);
    const o = orbit();
    app.set_orbit(o.yaw, o.pitch, dist);
  };
  ui.fov.oninput = () => {
    const fov = Number(ui.fov.value);
    ui.fovValue.textContent = `${Math.round(fov)}°`;
    app.set_settings(JSON.stringify({ fov }));
  };
  ui.steps.oninput = () => {
    const steps = Number(ui.steps.value);
    ui.stepsValue.textContent = String(Math.round(steps));
    app.set_settings(JSON.stringify({ quality: 'custom', steps }));
    ui.quality.value = 'custom';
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
  ui.lensing.onchange = () => app.set_settings(JSON.stringify({ lensing: ui.lensing.checked }));
  ui.doppler.onchange = () => app.set_settings(JSON.stringify({ doppler: ui.doppler.checked }));
  ui.bloom.onchange = () => app.set_settings(JSON.stringify({ bloom_on: ui.bloom.checked }));
  ui.filmBurn.onchange = () => app.set_settings(JSON.stringify({ film_burn: ui.filmBurn.checked }));
  ui.gasGlow.onchange = () => app.set_settings(JSON.stringify({ gas_glow: ui.gasGlow.checked }));
  // The Sun and the nebula have no split screen, nor probe, planet or wormhole:
  // asking for one goes back to the hole.
  const leaveApart = patch => { if (['sun', 'nebula'].includes(settings().cam)) patch.cam = 'orbit'; return patch; };
  ui.compare.onchange = () => {
    app.set_settings(JSON.stringify(ui.compare.checked ? leaveApart({ compare: true }) : { compare: false }));
    syncControls();
  };
  ui.jets.onchange = () => app.set_settings(JSON.stringify({ jets: ui.jets.checked }));
  // Probe, planet and wormhole share one uniform: one at a time.
  ui.probe.onchange = () => {
    const patch = { probe: ui.probe.checked };
    if (ui.probe.checked) {
      patch.planet = false;
      patch.worm = false;
      if (['planet', 'wormhole', 'sun', 'nebula'].includes(settings().cam)) patch.cam = 'orbit';
    }
    app.set_settings(JSON.stringify(patch));
    syncControls();
  };
  for (const [box, world] of [[ui.planet, 'ocean'], [ui.ice, 'ice'], [ui.sand, 'sand']]) box.onchange = () => {
    const patch = { planet: box.checked, probe: false };
    if (box.checked) {
      patch.world = world;
      patch.worm = false;
      if (['wormhole', 'sun', 'nebula'].includes(settings().cam)) patch.cam = 'orbit';
    }
    if (!box.checked && settings().cam === 'planet') patch.cam = 'orbit';
    app.set_settings(JSON.stringify(patch));
    syncControls();
  };
  ui.worm.onchange = () => {
    const patch = { worm: ui.worm.checked };
    if (ui.worm.checked) {
      patch.probe = false;
      patch.planet = false;
      if (['planet', 'sun', 'nebula'].includes(settings().cam)) patch.cam = 'orbit';
    } else if (settings().cam === 'wormhole') {
      patch.cam = 'orbit';
    }
    app.set_settings(JSON.stringify(patch));
    syncControls();
  };
  ui.wormGo.onclick = () => { app.worm_traverse(); syncControls(); };
  ui.sunFlare.onclick = () => toast(app.erupt());
  ui.sunActivity.onchange = () => app.set_settings(JSON.stringify({ sun_activity: Number(ui.sunActivity.value) }));
  ui.sunLoops.onchange = () => app.set_settings(JSON.stringify({ sun_loops: ui.sunLoops.checked }));
  ui.sunCorona.onchange = () => app.set_settings(JSON.stringify({ sun_corona: ui.sunCorona.checked }));
  // No flash on the Sun under prefers-reduced-motion.
  app.set_reduced_motion(still.matches);
  still.addEventListener('change', e => app.set_reduced_motion(e.matches));
  ui.probeR.oninput = () => {
    const probe_r = Number(ui.probeR.value);
    ui.probeRValue.textContent = probe_r.toFixed(1);
    app.set_settings(JSON.stringify({ probe_r }));
  };
  ui.bundles.onchange = () => app.set_settings(JSON.stringify({ bundles: ui.bundles.checked }));
  ui.ana.onchange = () => app.set_settings(JSON.stringify({ ana: ui.ana.checked }));
  ui.ghost.onchange = () => app.set_settings(JSON.stringify({ ghost: ui.ghost.checked }));
  ui.ca.onchange = () => app.set_settings(JSON.stringify({ ca: ui.ca.checked }));
  ui.vig.onchange = () => app.set_settings(JSON.stringify({ vig: ui.vig.checked }));
  ui.cinemaBarsToggle.onchange = () => {
    app.set_settings(JSON.stringify({ cinema_bars: ui.cinemaBarsToggle.checked }));
    syncControls();
  };

  ui.tabGraphics.onclick = () => setActiveTab('graphics');
  ui.tabScience.onclick = () => setActiveTab('science');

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
  // One pointer turns the view; two pinch to zoom.
  const pointers = new Map();
  let span = 0;
  const spread = () => {
    const [a, b] = pointers.values();
    return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
  };
  const grab = () => {
    span = pointers.size === 2 ? spread() : 0;
    if (pointers.size === 1) app.pointer_down(...pointers.values().next().value);
    else app.pointer_up();
  };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    grab();
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) app.pointer_move(e.clientX, e.clientY);
    if (pointers.size !== 2) return;
    // `wheel` scales the distance by 1 + 0.0012 per pixel.
    const now = spread();
    app.wheel((span / now - 1) / 0.0012);
    span = now;
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => {
    if (!pointers.delete(e.pointerId)) return;
    grab();
    navigation.release();
    if (!controls.hidden) syncOrbitSliders();
    if (type === 'pointerup') syncViewUrl();
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    app.wheel(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
    navigation.release();
    if (!controls.hidden) syncOrbitSliders();
    syncViewUrl();
  }, { passive: false });
  addEventListener('keydown', e => {
    // The browser's own shortcuts, and the keys of an open dialog.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (shortcutsDialog.open) {
      if (e.key === '?') shortcutsDialog.close();
      return;
    }
    if (e.key === 'Escape') {
      if (!controls.hidden) setControlsOpen(false);
      else setConsole(false);
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLButtonElement && e.key === ' ')) return;
    const key = e.key.toLowerCase();
    if (!e.repeat) {
      if (key === 'h') { setHudOpen(hud.hidden); return; }
      if (key === 't') { setSciOpen(sciHud.hidden); return; }
      if (key === 'n') { navigation.toggle(); return; }
      if (key === 'j') { navigation.next(); return; }
      if (key === 'o') { setControlsOpen(controls.hidden); return; }
      if (key === '?') { shortcutsDialog.showModal(); return; }
      if (key === 'u') { setSound(!ui.sound.checked); return; }
      if (key === 's' && !['free', 'nebula'].includes(settings().cam)) { downloadPng(app); return; }
    }
    if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    toast(app.key_down(e.key, e.shiftKey, e.repeat));
    if (key === 'm' && !e.repeat) setSciOpen(atBody());
    syncControls();
    if (['c', 'p', 'm', 'f', 'g', 'r', 'k', 'x', ' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', '+', '=', '-'].includes(key)) {
      syncViewUrl();
    }
  });
  addEventListener('keyup', e => app.key_up(e.key, e.shiftKey));
  // Keys and pointers let go outside the page never say so.
  addEventListener('blur', () => { pointers.clear(); app.release_input(); });

  const assetsDone = bakeSkyAssets(app, settings().sky_res, true);

  window.gargantua = app;
  window.gargantuaAssets = assetsDone;
  window.gargantuaSound = sound;
  assetsDone.catch(e => fail('Préparation du ciel impossible : ' + (e?.message || e)));

  let lastHud = 0;
  const updateHud = now => {
    if (now - lastHud < 250) return;
    lastHud = now;
    const s = JSON.parse(app.stats());
    fpsBadge.textContent = `${s.fps.toFixed(0)} FPS`;
    if (ui.raycache.checked && !s.cache.enabled) {
      ui.raycache.checked = false;
      toast('Cache de rayons indisponible sur ce GPU — rendu direct actif');
    }
    if (!hud.hidden) {
      hud.textContent = [
        `${s.fps.toFixed(1)} img/s · ${s.frameMs.toFixed(1)} ms`,
        `GPU ${s.pilotSource === 'gpu' && s.pilotMedianMs ? s.pilotMedianMs.toFixed(1) + ' ms' : '—'}`,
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
  if (atBody()) setSciOpen(true);

  if (params.get('manual') !== '1') {
    // The first visit of a place compiles its shaders for a few seconds; the
    // last image stays, and past a blink the page says why.
    let waitingSince = null;
    const tick = now => {
      app.frame(now);
      hear(now);
      readConsole();
      if (app.compiling()) {
        waitingSince ??= now;
        if (now - waitingSince > 300) {
          status.textContent = 'Préparation des shaders…';
          status.hidden = false;
        }
      } else {
        waitingSince = null;
        if (!status.classList.contains('error')) status.hidden = true;
      }
      updateHud(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } else {
    status.hidden = true;
  }
  return app;
}

window.gargantuaReady = boot();
