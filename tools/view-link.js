'use strict';
// C5 view-link schema. Query keys stay compatible with C0 (kerr+yaw).

const VIEW_LINK_VERSION = 1;

const VIEW_PRESETS = {
  film: {
    id: 'film', label: 'Film — Gargantua',
    metric: 'kerr', spin: 0.6, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0.060, dist: 17.5, fov: 46,
    style: 'cinema', doppler: false, lensing: true, stars: true, bloomOn: true, paused: false, snap: false
  },
  sch: {
    id: 'sch', label: 'Sans rotation',
    metric: 'schwarzschild', spin: 0, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0.068, dist: 17.5, fov: 46,
    style: 'cinema', doppler: true, lensing: true, paused: false, snap: false
  },
  pair: {
    id: 'pair', label: 'Spin nul comparé',
    metric: 'kerr', spin: 0, compare: true, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0.35, dist: 17.5, fov: 46,
    style: 'physics', doppler: true, lensing: true, paused: false, snap: false
  },
  doppler: {
    id: 'doppler', label: 'Doppler équatorial',
    metric: 'kerr', spin: 0.6, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0, dist: 17.5, fov: 46,
    style: 'physics', doppler: true, lensing: true, paused: false, snap: false
  },
  high: {
    id: 'high', label: 'Haut spin',
    metric: 'kerr', spin: 0.998, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0.35, dist: 3, fov: 46,
    style: 'cinema', doppler: true, lensing: true, paused: false, snap: false
  },
  equator: {
    id: 'equator', label: 'Vue équatoriale',
    metric: 'kerr', spin: 0.6, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0, dist: 17.5, fov: 46,
    style: 'cinema', doppler: true, lensing: true, paused: false, snap: false
  },
  tour: {
    id: 'tour', label: 'Tour contemplatif',
    metric: 'kerr', spin: 0.6, compare: false, guides: false,
    cam: 'cinematic', yaw: 0.28, pitch: 0.060, dist: 17.5, fov: 46,
    style: 'cinema', doppler: true, lensing: true, paused: false, snap: false
  }
};

function clamp(v, lo, hi, fallback){
  v = +v;
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
}
function flag(v, fallback){
  if(v === true || v === '1') return true;
  if(v === false || v === '0') return false;
  return !!fallback;
}
  function isViewLink(qs){
    const get = typeof qs.has === 'function' ? (k) => qs.has(k) : (k) => Object.prototype.hasOwnProperty.call(qs, k);
    const val = typeof qs.get === 'function' ? (k) => qs.get(k) : (k) => qs[k];
    if(get('kerr') && get('yaw')) return true;
    if(get('preset') && val('preset')) return true;
    const snap = val('snap');
    return snap === '1' || snap === true;
  }

function decodeView(qs, base){
  const get = (k) => {
    if(!qs) return undefined;
    if(typeof qs.get === 'function') return qs.has(k) ? qs.get(k) : undefined;
    return qs[k];
  };
  const has = (k) => {
    if(!qs) return false;
    if(typeof qs.has === 'function') return qs.has(k);
    return Object.prototype.hasOwnProperty.call(qs, k);
  };
  const out = Object.assign({
    metric: 'schwarzschild', spin: 0.6, compare: false, guides: false,
    cam: 'orbit', yaw: 0.28, pitch: 0.068, dist: 17.5, fov: 46,
    style: 'cinema', doppler: true, lensing: true, paused: false,
    snap: false, expo: 0.25, speed: 1, time: 0, jets: false, bundles: false,
    stars: true, bloomOn: true, hdr: 0
  }, base || {});
  const presetId = get('preset');
  if(presetId && VIEW_PRESETS[presetId]) Object.assign(out, VIEW_PRESETS[presetId]);
  const legacyView = has('kerr') && has('yaw');
  const intent = legacyView || !!(presetId && VIEW_PRESETS[presetId]) || get('snap') === '1';
  if(has('kerr')) out.metric = get('kerr') === '1' ? 'kerr' : 'schwarzschild';
  else if(has('metric')) out.metric = get('metric') === 'kerr' ? 'kerr' : 'schwarzschild';
  if(has('spin')) out.spin = clamp(get('spin'), 0, 0.998, out.spin);
  if(has('yaw')) out.yaw = clamp(get('yaw'), -1e3, 1e3, out.yaw);
  if(has('pitch')) out.pitch = clamp(get('pitch'), -1.35, 1.35, out.pitch);
  if(has('dist')) out.dist = clamp(get('dist'), 0.1, 40, out.dist);
  if(has('fov')) out.fov = clamp(get('fov'), 35, 80, out.fov);
  if(has('expo')) out.expo = clamp(get('expo'), 1 / 256, 2, out.expo);
  if(has('speed')) out.speed = clamp(get('speed'), 0, 3, out.speed);
  if(has('time')) out.time = clamp(get('time'), 0, 1e6, 0);
  if(has('cam')){
    const c = get('cam');
    out.cam = ['orbit', 'cinematic', 'free', 'geodesic'].includes(c) ? c : 'orbit';
  }
  if(has('style') || has('look')){
    const s = get('style') || get('look');
    out.style = s === 'physics' ? 'physics' : 'cinema';
  } else if(legacyView && !(presetId && VIEW_PRESETS[presetId])) out.style = 'cinema';
  if(has('compare')) out.compare = flag(get('compare'), false);
  else if(legacyView) out.compare = false;
  if(has('guides')) out.guides = flag(get('guides'), false);
  else if(legacyView) out.guides = false;
  if(has('jets')) out.jets = flag(get('jets'), false);
  else if(legacyView) out.jets = false;
  if(has('bundles')) out.bundles = flag(get('bundles'), false);
  else if(legacyView) out.bundles = false;
  if(has('doppler')) out.doppler = flag(get('doppler'), true);
  else if(intent) out.doppler = VIEW_PRESETS[presetId]?.doppler !== false;
  if(has('lensing')) out.lensing = flag(get('lensing'), true);
  else if(intent) out.lensing = true;
  if(has('paused')) out.paused = flag(get('paused'), false);
  if(has('stars')) out.stars = flag(get('stars'), true);
  else if(intent) out.stars = true;
  if(has('bloom')) out.bloomOn = flag(get('bloom'), true);
  else if(intent) out.bloomOn = true;
  if(has('adapt')) out.expoAuto = flag(get('adapt'), true);
  if(has('hdr')){
    const hv = get('hdr');
    out.hdr = hv === 'pq' || hv === '2' ? 2 : (hv === '1' || hv === 'on' ? 1 : 0);
  }
  out.snap = get('snap') === '1' || out.snap === true;
  if(out.snap){
    out.paused = true;
    if(out.cam === 'cinematic') out.cam = 'orbit';
  }
  if(out.metric !== 'kerr') out.metric = 'schwarzschild';
  return out;
}

function encodeView(state){
  const s = decodeView({}, state);
  const liveTour = s.cam === 'cinematic' && !s.paused && !s.snap;
  const qs = new URLSearchParams();
  qs.set('nointro', '1');
  qs.set('v', String(VIEW_LINK_VERSION));
  qs.set('kerr', s.metric === 'kerr' ? '1' : '0');
  qs.set('metric', s.metric === 'kerr' ? 'kerr' : 'schwarzschild');
  qs.set('spin', String(s.spin));
  qs.set('yaw', Number(s.yaw).toFixed(4));
  qs.set('pitch', Number(s.pitch).toFixed(4));
  qs.set('dist', Number(s.dist).toFixed(3));
  qs.set('fov', String(s.fov | 0));
  qs.set('expo', String(s.expo));
  qs.set('adapt', s.expoAuto !== false ? '1' : '0');
  qs.set('paused', s.paused ? '1' : '0');
  qs.set('cam', liveTour ? 'cinematic' : (s.cam === 'cinematic' ? 'orbit' : s.cam));
  qs.set('doppler', s.doppler ? '1' : '0');
  qs.set('lensing', s.lensing ? '1' : '0');
  qs.set('stars', s.stars !== false ? '1' : '0');
  qs.set('bloom', s.bloomOn !== false ? '1' : '0');
  qs.set('speed', String(s.speed));
  qs.set('time', Number(s.time || 0).toFixed(3));
  qs.set('hdr', String(s.hdr || 0));
  if(s.compare) qs.set('compare', '1');
  if(s.guides) qs.set('guides', '1');
  if(s.jets) qs.set('jets', '1');
  if(s.bundles) qs.set('bundles', '1');
  if(s.style === 'physics') qs.set('style', 'physics');
  if(!liveTour && (s.snap || s.paused)) qs.set('snap', '1');
  if(s.id && VIEW_PRESETS[s.id]) qs.set('preset', s.id);
  return qs;
}

function captureFilename(state){
  const s = Object.assign({ metric: 'schwarzschild', spin: 0, compare: false, style: 'cinema', guides: false, paused: false }, state);
  const bits = ['gargantua'];
  bits.push(s.compare ? 'compare' : (s.metric === 'kerr' ? 'kerr' : 'sch'));
  if(s.compare || s.metric === 'kerr') bits.push('a' + Number(s.spin).toFixed(3));
  if(s.style === 'physics') bits.push('physics');
  if(s.guides) bits.push('guides');
  if(s.paused || s.snap) bits.push('snap');
  return bits.join('-') + '.png';
}

module.exports = {
  VIEW_LINK_VERSION, VIEW_PRESETS, isViewLink, decodeView, encodeView, captureFilename, clamp, flag
};
