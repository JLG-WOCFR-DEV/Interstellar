#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const source = html.match(/^function historyWeight\([^]*?^}/m);
assert(source, 'historyWeight must be available for numerical validation');
const weight = vm.runInNewContext(source[0] + '; historyWeight');

// This sequence must converge to its arithmetic mean, independent of order.
for(const samples of [[1, 5, 2, 9, 3, 0], [0, 3, 9, 2, 5, 1]]){
  let image = 999, sum = 0;
  samples.forEach((value, i) => {
    const w = weight(i+1, 1/60, 0);
    image = w*image + (1-w)*value;
    sum += value;
    assert(Math.abs(image-sum/(i+1)) < 1e-12, 'frozen sequence arithmetic mean');
  });
}
assert.equal(weight(1, 1/60, 1), 0, 'reset discards all previous camera radiance');
assert(Math.abs(weight(100, 1/30, 1)-weight(100, 1/60, 1)**2) < 1e-12,
  'animated history decays by elapsed time, not frame rate');
assert(weight(100, 1/60, 2) < weight(100, 1/60, 1), 'fast disk has shorter history');
assert(weight(100000, 1/60, 0) < 1, 'half-float accumulation retains current samples');
console.log('ok    temporal mean, reset, time-based animated history, bounded accumulation');

function declaration(name){
  const match = html.match(new RegExp('^function ' + name + '\\([^]*?^}', 'm'));
  assert(match, name + ' must be available for camera validation');
  return match[0];
}
const cameraCode = html.slice(html.indexOf('const GEO_M'), html.indexOf('/* ---------------- shared frame state'));
const controllers = ['lookMatrixToward', 'applyLookOffset', 'posFromOrbit', 'stepCameraInertia',
  'orbitPose', 'stepOrbitCamera', 'stepFreeCamera', 'smootherstep', 'stepCinematicCamera', 'stepGeodesicCamera'];
const camera = vm.runInNewContext(cameraCode + '\n' +
  html.match(/^const CINEMATIC_PERIOD = .*;/m)[0] + '\n' +
  html.match(/^const CINEMATIC_SHOTS = \[[^]*?^\];/m)[0] + '\n' +
  controllers.map(declaration).join('\n') +
  '\n;({stepOrbitCamera, stepFreeCamera, stepCinematicCamera, stepGeodesicCamera})');

const orbit = Object.freeze({yaw:0, pitch:1.3, vyaw:.2, vpitch:.1, dist:17.5, intro:false});
const orbitInputs = {paused:false, dragging:false, minDist:4};
const orbitNext = camera.stepOrbitCamera(orbit, 16, orbitInputs);
assert.equal(orbitNext.yaw, .2);
assert.equal(orbitNext.pitch, 1.35);
assert.equal(orbitNext.vyaw, .2*.85);
assert.equal(orbitNext.vpitch, .1*.85);
assert.equal(camera.stepOrbitCamera({...orbit, pitch:-1.3, vpitch:-.1}, 16, orbitInputs).pitch, -1.35);
assert.equal(camera.stepOrbitCamera({...orbit, vyaw:1e-5, vpitch:1e-5}, 16, orbitInputs).vyaw, 0);
for(const inputs of [{paused:true}, {dragging:true}]){
  assert.equal(camera.stepOrbitCamera(orbit, 16, {...orbitInputs, ...inputs}).yaw, orbit.yaw);
}

const free = Object.freeze({...orbit, pitch:0, vyaw:0, vpitch:0, pos:Object.freeze([0,0,10])});
const freeNext = camera.stepFreeCamera(free, 1/60, {keys:{KeyW:true}, metric:'schwarzschild'});
assert.deepEqual(Array.from(freeNext.pos), [0,0,10-3/60]);
assert.equal(freeNext.camMoved, true);

const start = Object.freeze({yaw:.28, pitch:.06, dist:17.5});
const tourInputs = {paused:false, minDist:4};
const tour = camera.stepCinematicCamera(start, 7000, tourInputs);
const wrapped = camera.stepCinematicCamera(start, 55000, tourInputs);
assert(Math.abs(wrapped.yaw - tour.yaw - 2*Math.PI) < 1e-12, 'one continuous yaw revolution per tour');
assert.deepEqual(Array.from(wrapped.camPos), Array.from(tour.camPos), 'tour repeats its position');
assert.deepEqual(Array.from(wrapped.rot), Array.from(tour.rot), 'tour repeats its orientation');
const step = (ms, inputs = tourInputs) => camera.stepCinematicCamera(start, ms, inputs);
const position = ms => {
  const {yaw, pitch, dist} = step(ms);
  // Use double precision rather than the renderer's Float32 pose for derivatives.
  return [dist*Math.cos(pitch)*Math.sin(yaw), dist*Math.sin(pitch), dist*Math.cos(pitch)*Math.cos(yaw)];
};
assert.deepEqual([step(0).yaw, step(0).pitch, step(0).dist], [start.yaw, start.pitch, start.dist]);
assert.equal(step(12000).pitch, .34);
assert.equal(step(26000).dist, 10);
assert(step(38000).yaw - step(26000).yaw > 2*Math.PI*12/48, 'lateral track accelerates in yaw');
assert.equal(step(7000, {...tourInputs, paused:true}).camMoved, false);
assert.deepEqual(step(7000, {...tourInputs, paused:true}).camPos, tour.camPos);
for(const boundary of [0, 3000, 12000, 26000, 38000, 48000, 96000]){
  const h = .1; // milliseconds
  const before = position(boundary-h), at = position(boundary), after = position(boundary+h);
  const left = at.map((v, i) => (v-before[i])*1000/h);
  const right = at.map((v, i) => (after[i]-v)*1000/h);
  assert(Math.hypot(...left)*h/1000 < .001 && Math.hypot(...right)*h/1000 < .001,
    'continuous Cartesian position at ' + boundary + ' ms');
  assert(Math.hypot(...left.map((v, i) => v-right[i])) < 1e-4,
    'continuous Cartesian velocity at ' + boundary + ' ms');
}

const geo = Object.freeze({r:10, ur:0, en:1, l:2, phi:0, tau:0, playing:true, captured:false,
  e1:Object.freeze([1,0,0]), e2:Object.freeze([0,0,1])});
for(const metric of ['schwarzschild', 'kerr']){
  const inputs = {paused:false, speed:1, metric, spin:.6, lookYaw:0, lookPitch:0};
  const next = camera.stepGeodesicCamera(geo, 1/60, inputs);
  assert(next.camMoved && next.orbit.phi > 0);
  assert.equal(next.orbit.tau, (1/60)*18);
  assert(next.beta.every(Number.isFinite));
  const paused = camera.stepGeodesicCamera(geo, 1/60, {...inputs, paused:true});
  assert.equal(paused.camMoved, false);
  assert.equal(paused.orbit.phi, geo.phi);
}
// Eruptions of the disk: the numbers of burst.rs, bit for bit.
const burst = vm.runInNewContext([
  /^const BURST_LIFE = 24, .*;$/m, ...['hash3', 'burstPlace', 'burstEvents', 'placeBurst', 'posFromOrbit', 'lookMatrixToward']
    .map(name => new RegExp('^function ' + name + '\\([^]*?^}', 'm'))
].map(re => html.match(re)[0]).join('\n') + ';({burstEvents, placeBurst, posFromOrbit, lookMatrixToward})');
for(const [t, code, age] of [[5, 0, 0], [80, -740616, 4.48291015625], [150, -3110914, .81298828125], [230, -2001499, 11.72216796875], [500, 0, 0]]){
  assert.deepEqual(Array.from(burst.burstEvents(t, {t0:null}, 17, false)), [code, age, 0, 0]);
}
assert.deepEqual(Array.from(burst.burstEvents(103, {t0:100, place:1234}, 9, true)), [-(1235 + 4194304), 3, 0, 0]);
for(const [yaw, pitch, dist, code, light] of [[.28, .07, 9.5, 883146, 6.3820], [2, .3, 12, 1161494, 9.5996], [-1, -.12, 6, 2405000, 2.9394]]){
  const pos = Array.from(burst.posFromOrbit(yaw, pitch, dist));
  const {place, way} = burst.placeBurst(pos, burst.lookMatrixToward(pos.map(x => -x/dist)), 2.356, .3);
  assert.equal(place, code);
  assert(Math.abs(way - light) < 1e-3, 'time the light of an eruption takes');
}
console.log('ok    eruptions of the disk: schedule and places of the Rust edition');
console.log('ok    camera inertia, pitch bounds, free motion, cinematic continuity and period, geodesic step and pause');

// Adaptive _dprCap and small-GPU starting defaults in createQualityPilot.
{
  const storage = new Map();
  let resizes = 0, resets = 0;
  const ctx = vm.createContext({
    Math, Number, JSON, Array, Object,
    DEFAULT_MOTION_SCALE: 0.6,
    devicePixelRatio: 2,
    autoQuality: true,
    _q: 0.7, _motionScale: 0.6, _steps: 120, _dprCap: 1.25,
    kerrRays: () => true,
    clampNum(v, lo, hi, fb){ const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb; },
    localStorage: {getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v))},
    resizeRenderer(){ resizes++; ctx.pilot.reset(); },
    resetAccum(){ resets++; }
  });
  vm.runInContext(
    ['isSoftwareAdapter', 'isLowPowerAdapter', 'autoDprCap', 'createQualityPilot']
      .map(declaration).join('\n'),
    ctx
  );

  // Software GPU starts at low scale, steps, and 1.0 DPR even on HiDPI screens.
  ctx.pilot = ctx.createQualityPilot({description: 'llvmpipe'});
  ctx.pilot.start();
  assert.deepEqual([ctx._q, ctx._steps, ctx._dprCap], [0.35, 48, 1]);

  // Modest iGPU starts gently at 1.0 DPR.
  ctx.pilot = ctx.createQualityPilot({vendor: 'intel', description: 'Intel(R) UHD Graphics 620'});
  ctx.pilot.start();
  assert.deepEqual([ctx._q, ctx._steps, ctx._dprCap], [0.55, 80, 1]);

  // Fast HiDPI GPU starts at 1.25 DPR, drops to 1.0 when slow, and rises up to 1.5/2.0 with headroom.
  ctx.pilot = ctx.createQualityPilot({vendor: 'apple', description: 'Apple M4'});
  ctx.pilot.start();
  assert.deepEqual([ctx._q, ctx._steps, ctx._dprCap], [0.7, 120, 1.25]);

  const feed = (n, ms, moving, t0) => {
    for(let i = 0; i < n; i++){
      ctx.pilot.track({moving, intro: false, now: t0 + i * 20, timestamps: true}).report(ms);
    }
  };
  resizes = 0;
  feed(12, 60, false, 3000);
  assert(ctx._q <= 0.55, 'slow rest lowers scale');
  assert.equal(ctx._dprCap, 1, 'slow rest lowers _dprCap to 1');
  assert.equal(resizes, 1, 'at most one resize at rest');
  // Further slow samples at rest must not trigger extra resizes.
  feed(30, 60, false, 10000);
  assert.equal(resizes, 1, 'resting tune stays single-resize');

  // Hysteresis: moderate scale between 0.56 and 0.71 keeps 1.0 DPR without ping-pong.
  assert.equal(ctx.autoDprCap(0.65, 120, 1, 2, 1.2), 1);
  assert.equal(ctx.autoDprCap(0.75, 120, 1, 2, 1.2), 1.25);
  assert.equal(ctx.autoDprCap(0.95, 150, 1.25, 2, 1.3), 1.5);
  assert.equal(ctx.autoDprCap(1.0, 190, 1.5, 2, 1.4), 2);
  assert.equal(ctx.autoDprCap(1.0, 190, 1.5, 1, 1.4), 1);

  // Restoring from saved profile keeps dprCap and clamps to current screen DPR.
  ctx._q = 1; ctx._steps = 190; ctx._dprCap = 1.5; resizes = 0;
  ctx.pilot.reset();
  feed(30, 8, false, 20000);
  assert.equal(ctx._dprCap, 2, 'high headroom at rest steps _dprCap up to 2');
  assert.equal(resizes, 1, 'stepping _dprCap up resizes cleanly');
  const saved = JSON.parse([...storage.values()].at(-1));
  assert.equal(saved.dprCap, 2, 'dprCap persisted in calibration profile');
  ctx.devicePixelRatio = 1;
  ctx.pilot.start();
  assert.equal(ctx._dprCap, 1, 'saved dprCap clamps to 1x screen');
  console.log('ok    quality pilot: adaptive _dprCap, hysteresis, iGPU/software defaults and persistence');
}
