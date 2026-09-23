'use strict';
// Named quality profiles: four axes, not one slider. The HTML PRESETS and
// fixtures.qualities must match this table. Named presets do not add rest
// steps; auto quality may change `_steps` itself (K4).
const PROFILES = {
  economy: {scale: 0.25, steps: 48, dpr: 1.0},
  ultralow: {scale: 0.3, steps: 48, dpr: 1.0},
  low: {scale: 0.45, steps: 80, dpr: 1.0},
  medium: {scale: 0.7, steps: 130, dpr: 1.2},
  high: {scale: 1.0, steps: 150, dpr: 1.25},
  ultra: {scale: 1.0, steps: 190, dpr: 1.5},
  extreme: {scale: 1.0, steps: 220, dpr: 2.0}
};
const NAMES = Object.keys(PROFILES);
const CUSTOM_STEPS_MIN = 48;
const CUSTOM_STEPS_MAX = 220;
const VISUAL_DISK_FLOOR = 1e-3;
const ROLES = {
  test: {profile: 'medium', dpr: 1, samples: 1, note: 'harness M1/M2: scale 0.7, 130 steps, DPR 1'},
  stationary: {profile: 'medium', samples: 256, extraSteps: 0, note: 'accumulate; named steps stay fixed'},
  motion: {profile: 'auto', samples: 1, note: 'time-based 45 ms history; auto may drop scale/steps'}
};
function attemptBudget(steps){
  return Math.min(640, Math.max(96, steps * 2));
}
function effectiveSteps(steps, kerr){
  return Math.min(kerr ? 300 : 220, steps);
}
function visuallySignificant(diskRgb){
  return 0.2126 * diskRgb[0] + 0.7152 * diskRgb[1] + 0.0722 * diskRgb[2] >= VISUAL_DISK_FLOOR;
}
function clampCustomSteps(steps){
  steps = +steps;
  return Number.isFinite(steps) ? Math.max(CUSTOM_STEPS_MIN, Math.min(CUSTOM_STEPS_MAX, steps)) : 130;
}
function formatQualityScale(q){
  return Number(q).toFixed(2).replace('.', ',');
}
function qualityControlView(quality, storedScale, storedSteps, qEff, stepsEff){
  const p = PROFILES[quality];
  if(p) return {scale: p.scale, steps: p.steps, moveSliders: true};
  if(quality === 'custom') return {scale: storedScale, steps: storedSteps, moveSliders: true};
  return {scale: qEff, steps: stepsEff, moveSliders: false};
}
function beginCustom(edited, next, qEff, stepsEff){
  return {
    quality: 'custom',
    scale: edited === 'scale' ? next : qEff,
    steps: clampCustomSteps(edited === 'steps' ? next : stepsEff)
  };
}
module.exports = {PROFILES, NAMES, CUSTOM_STEPS_MIN, CUSTOM_STEPS_MAX, VISUAL_DISK_FLOOR, ROLES, attemptBudget, effectiveSteps, visuallySignificant, clampCustomSteps, formatQualityScale, qualityControlView, beginCustom};
