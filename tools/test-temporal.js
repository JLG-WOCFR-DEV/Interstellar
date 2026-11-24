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
console.log('ok    camera inertia, pitch bounds, free motion, cinematic continuity and period, geodesic step and pause');
