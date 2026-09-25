'use strict';
// K4: time-based orbit coasting and hysteresis for auto quality.
// Named presets do not call these; only quality=auto and pointer coasting.
const INERTIA_REF_HZ = 60;
const INERTIA_PER_FRAME = 0.85;
const INERTIA_STOP = 2e-4;
const PITCH_MIN = -1.35, PITCH_MAX = 1.35;
const AUTO = {
  warmupMs: 1000,
  minFrames: 1,
  minWindowS: 0.5,
  fpsDown: 24,
  fpsUp: 27,
  consecutive: 2,
  minChangeMs: 1500,
  minResizeMs: 2500,
  qMin: 0.1,
  qMax: 1,
  qDownFactor: 0.8,
  qUrgentFactor: 0.65,
  qUp: 0.12,
  sMin: 48,
  sDown: 20,
  sUp: 10,
  sMaxSch: 150,
  sMaxKerr: 150
};
function inertiaAdvance(yaw, pitch, vyaw, vpitch, dt){
  if(!(dt > 0)) return {yaw, pitch, vyaw, vpitch};
  const r = INERTIA_PER_FRAME, k = dt * INERTIA_REF_HZ;
  const gain = (1 - Math.pow(r, k)) / (1 - r);
  yaw += vyaw * gain;
  pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, pitch + vpitch * gain));
  const decay = Math.pow(r, k);
  vyaw *= decay;
  vpitch *= decay;
  if(Math.abs(vyaw) < INERTIA_STOP && Math.abs(vpitch) < INERTIA_STOP){ vyaw = 0; vpitch = 0; }
  return {yaw, pitch, vyaw, vpitch};
}
function autoQualityDecide(input){
  const q = input.q, steps = input.steps, fps = input.fps;
  const qMax = input.qMax || 1, sMax = input.sMax || 150;
  if(input.ageMs < 1000 && fps >= 12){
    return {q, steps, resize:false, reset:false, streakDown:0, streakUp:0, reason:'warmup'};
  }
  let down = 0, up = 0;
  if(fps < 24){ down = input.streakDown + 1; }
  else if(!input.moving && fps >= 27 && input.renderMs < 24){ up = input.streakUp + 1; }
  const urgent = fps < 12;
  const blocked = input.sinceChangeMs < (urgent ? 500 : 1500);
  let nq = q, ns = steps, reason = 'hold';
  if(!blocked && (urgent || down >= 2)){
    nq = Math.max(0.1, q * (urgent ? 0.65 : 0.8));
    // Reduce pixel count before reducing ray integration accuracy.
    if(q <= 0.2) ns = Math.max(48, steps - 20);
    reason = 'down';
  } else if(!blocked && up >= 4 && input.sinceChangeMs >= 8000){
    if(q < qMax && input.sinceResizeMs >= 2500){
      nq = Math.min(qMax, q + (input.renderMs < 12 ? 0.12 : 0.05));
      reason = 'up-q';
    } else if(steps < sMax){
      ns = Math.min(sMax, steps + 10);
      reason = 'up-s';
    }
  }
  const resize = Math.abs(nq - q) > 1e-4;
  const reset = resize || Math.abs(ns - steps) > 1;
  if(!reset) return {q, steps, resize:false, reset:false, streakDown:down, streakUp:up, reason};
  return {q:nq, steps:ns, resize, reset, streakDown:0, streakUp:0, reason};
}
function autoWindowReady(frames, elapsedS){
  return frames >= 1 && elapsedS >= 0.5;
}
// Hardware hints only bound calibration candidates. Auto always starts in
// Economy and promotes after measuring real frames. Named presets stay manual.
function classifyCapability(input){
  input = input || {};
  const reasons = [];
  const blob = String(input.renderer || '').toLowerCase();
  if(input.software === true || input.fallback === true){
    return {tier:'ultralow', score:0, reasons:['software-or-fallback']};
  }
  if(/swiftshader|llvmpipe|softpipe|lavapipe|software rasterizer|basic render/.test(blob)){
    return {tier:'ultralow', score:0, reasons:['software-renderer']};
  }
  let score = 40;
  let canMedium = false, canHigh = false;
  const mem = +input.deviceMemory;
  if(Number.isFinite(mem)){
    if(mem <= 2){ score -= 25; reasons.push('ram<=2'); }
    else if(mem <= 4){ score -= 12; reasons.push('ram<=4'); }
    else if(mem >= 16){ score += 15; reasons.push('ram>=16'); }
    else if(mem >= 8){ score += 8; reasons.push('ram>=8'); }
  } else {
    reasons.push('ram-unknown');
  }
  const cores = +input.cores;
  if(Number.isFinite(cores)){
    if(cores <= 2){ score -= 20; reasons.push('cores<=2'); }
    else if(cores <= 4){ score -= 8; reasons.push('cores<=4'); }
    else if(cores >= 8){ score += 5; reasons.push('cores>=8'); }
  }
  if(input.saveData){ score -= 12; reasons.push('save-data'); }
  if(/\b(?:geforce\s*)?rtx\s*(?:4070|4080|4090|5070|5080|5090)\b|\bradeon\s*rx\s*(?:7800|7900|8800|8900|9070)\b/.test(blob)){
    score += 30; canMedium = canHigh = true; reasons.push('high-end-gpu');
  } else if(/intel(\s+|-)(hd|uhd)|hd graphics|intel iris/.test(blob)){
    score -= 18; reasons.push('intel-integrated');
  } else if(/\b(mali|adreno|powervr|videocore)\b/.test(blob)){
    score -= 18; reasons.push('mobile-gpu');
  } else if(/apple m[2-9]|geforce rtx|radeon rx/.test(blob)){
    score += 18; canMedium = true; reasons.push('discrete-or-apple-m2+');
  } else if(/apple m1|apple gpu|\bapple\b|geforce|nvidia|radeon/.test(blob)){
    score += 10; canMedium = true; reasons.push('capable-gpu');
  } else if(input.webgpu && /mac/i.test(input.platform || '') && (+input.cores || 0) >= 6){
    score += 10; canMedium = true; reasons.push('mac-webgpu');
  } else if(/\bintel\b/.test(blob) && !/\barc\b/.test(blob)){
    score -= 10; reasons.push('intel');
  }
  const dpr = +input.dpr || 1;
  const css = +input.cssPixels;
  if(Number.isFinite(css) && css * dpr * dpr >= 1920 * 1080 * 1.25){
    score -= 6; reasons.push('large-framebuffer');
  }
  let tier = 'low';
  if(score <= 18) tier = 'ultralow';
  else if(canHigh && score >= 50) tier = 'high';
  else if(canMedium && score > 48) tier = 'medium';
  return {tier, score, reasons};
}
function autoStartProfile(tier){
  if(tier === 'economy') return {name:'economy', q:0.25, steps:48, dpr:1};
  if(tier === 'ultralow') return {name:'ultralow', q:0.3, steps:48, dpr:1};
  if(tier === 'medium') return {name:'medium', q:0.7, steps:130, dpr:1.2};
  if(tier === 'high') return {name:'high', q:1, steps:150, dpr:1.25};
  return {name:'low', q:0.45, steps:80, dpr:1};
}
function autoCandidates(tier, software){
  if(software || tier === 'ultralow') return ['economy'];
  if(tier === 'high') return ['high','medium','low','economy'];
  if(tier === 'medium') return ['medium','low','economy'];
  return ['medium','low','economy'];
}
function autoPixelBudget(quality, q, steps){
  if(quality === 'economy') return 921600;
  if(quality !== 'auto') return Infinity;
  // Canvas sharpness follows scene scale; ray steps control a different cost.
  if(q >= 0.9) return 3000000;
  if(q >= 0.6) return 2000000;
  return 921600;
}
// Round down to keep the output budget on ultrawide / high-DPI screens.
function outputSize(cssW, cssH, dpr, budget){
  const w = Math.max(2, cssW * dpr), h = Math.max(2, cssH * dpr);
  const ratio = Math.min(1, Math.sqrt(budget / (w * h)));
  return [Math.max(2, Math.floor(w * ratio)), Math.max(2, Math.floor(h * ratio))];
}
function probeAccept(samples){
  if(samples.length < 3 || samples.some(ms => !Number.isFinite(ms) || ms <= 0)) return false;
  const sorted = samples.slice().sort((a,b) => a-b);
  // One incidental browser or OS scheduling spike should not veto the GPU.
  return sorted[Math.floor(sorted.length / 2)] <= 28;
}
module.exports = {INERTIA_REF_HZ, INERTIA_PER_FRAME, INERTIA_STOP, PITCH_MIN, PITCH_MAX, AUTO, inertiaAdvance, autoQualityDecide, autoWindowReady, classifyCapability, autoStartProfile, autoCandidates, autoPixelBudget, outputSize, probeAccept};
