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
  qMin: 0.45,
  qMax: 1,
  qDown: 0.15,
  qUp: 0.1,
  sMin: 50,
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
module.exports = {INERTIA_REF_HZ, INERTIA_PER_FRAME, INERTIA_STOP, PITCH_MIN, PITCH_MAX, AUTO, inertiaAdvance, autoQualityDecide, autoWindowReady};
