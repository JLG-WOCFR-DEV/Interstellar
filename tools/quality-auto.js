'use strict';
// K4: time-based orbit coasting and hysteresis for auto quality.
// Named presets do not call these; only quality=auto and pointer coasting.
const INERTIA_REF_HZ = 60;
const INERTIA_PER_FRAME = 0.85;
const INERTIA_STOP = 2e-4;
const PITCH_MIN = -1.35, PITCH_MAX = 1.35;
const AUTO = {
  warmupMs: 3000,
  minFrames: 10,
  minWindowS: 0.5,
  fpsDown: 28,
  fpsUp: 52,
  consecutive: 2,
  minChangeMs: 4000,
  minResizeMs: 2500,
  qMin: 0.3,
  qMax: 1,
  qDown: 0.15,
  qUp: 0.1,
  sMin: 48,
  sDown: 25,
  sUp: 15,
  sMaxSch: 200,
  sMaxKerr: 260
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
  const sMax = input.kerr ? AUTO.sMaxKerr : AUTO.sMaxSch;
  if(input.ageMs < AUTO.warmupMs){
    return {q, steps, resize:false, reset:false, streakDown:0, streakUp:0, reason:'warmup'};
  }
  let down = 0, up = 0;
  if(fps < AUTO.fpsDown){ down = input.streakDown + 1; }
  else if(!input.moving && fps > AUTO.fpsUp){ up = input.streakUp + 1; }
  const blocked = input.sinceChangeMs < AUTO.minChangeMs;
  let nq = q, ns = steps, reason = 'hold';
  if(!blocked && down >= AUTO.consecutive){
    nq = Math.max(AUTO.qMin, q - AUTO.qDown);
    ns = Math.max(AUTO.sMin, steps - AUTO.sDown);
    reason = 'down';
  } else if(!blocked && up >= AUTO.consecutive){
    if(q < AUTO.qMax && input.sinceResizeMs >= AUTO.minResizeMs){
      nq = Math.min(AUTO.qMax, q + AUTO.qUp);
      reason = 'up-q';
    } else if(steps < sMax){
      ns = Math.min(sMax, steps + AUTO.sUp);
      reason = 'up-s';
    }
  }
  const resize = Math.abs(nq - q) > 0.01;
  const reset = resize || Math.abs(ns - steps) > 1;
  if(!reset) return {q, steps, resize:false, reset:false, streakDown:down, streakUp:up, reason};
  return {q:nq, steps:ns, resize, reset, streakDown:0, streakUp:0, reason};
}
function autoWindowReady(frames, elapsedS){
  return frames >= AUTO.minFrames && elapsedS >= AUTO.minWindowS;
}
// Conservative probe used only to pick Auto's first scale/steps. Named URL
// presets are left alone. Unknown GPUs start at low, never high.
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
  let canMedium = false;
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
  if(/intel(\s+|-)(hd|uhd)|hd graphics|intel iris/.test(blob)){
    score -= 18; reasons.push('intel-integrated');
  } else if(/\b(mali|adreno|powervr|videocore)\b/.test(blob)){
    score -= 18; reasons.push('mobile-gpu');
  } else if(/apple m[2-9]|geforce rtx|radeon rx/.test(blob)){
    score += 18; canMedium = true; reasons.push('discrete-or-apple-m2+');
  } else if(/apple m1|apple gpu|geforce|nvidia|radeon/.test(blob)){
    score += 10; canMedium = true; reasons.push('capable-gpu');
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
  else if(canMedium && score > 48) tier = 'medium';
  return {tier, score, reasons};
}
function autoStartProfile(tier){
  if(tier === 'ultralow') return {name:'ultralow', q:0.3, steps:48, dpr:1};
  if(tier === 'medium') return {name:'medium', q:0.7, steps:130, dpr:1.2};
  return {name:'low', q:0.45, steps:80, dpr:1};
}
module.exports = {INERTIA_REF_HZ, INERTIA_PER_FRAME, INERTIA_STOP, PITCH_MIN, PITCH_MAX, AUTO, inertiaAdvance, autoQualityDecide, autoWindowReady, classifyCapability, autoStartProfile};
