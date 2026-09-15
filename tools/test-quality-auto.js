#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Q = require('./quality-auto');

function coast(dt, seconds, v0){
  let yaw = 0, pitch = 0, vyaw = v0, vpitch = 0;
  const n = Math.round(seconds / dt);
  for(let i = 0; i < n; i++){
    const s = Q.inertiaAdvance(yaw, pitch, vyaw, vpitch, dt);
    yaw = s.yaw; pitch = s.pitch; vyaw = s.vyaw; vpitch = s.vpitch;
  }
  return {yaw, vyaw};
}
const a = coast(1/60, 1, 0.1), b = coast(1/30, 1, 0.1);
assert(Math.abs(a.yaw - b.yaw) < 5e-4, 'coasting yaw matches at 30 and 60 Hz');
assert.equal(a.vyaw, 0); assert.equal(b.vyaw, 0);
const one = Q.inertiaAdvance(0, 0, 0.1, 0, 1/60);
assert(Math.abs(one.yaw - 0.1) < 1e-12, '60 Hz frame matches previous per-frame step');
assert(Math.abs(one.vyaw - 0.085) < 1e-12);

const base = {q:0.7, steps:130, kerr:true, moving:false, ageMs:5000, sinceChangeMs:5000, sinceResizeMs:5000, streakDown:0, streakUp:0};
function run(fps, moving, extra={}){
  let s = {...base, moving, ...extra};
  const rows = [];
  for(const f of fps){
    const o = Q.autoQualityDecide({...s, fps:f});
    rows.push(o);
    s = {...s, q:o.q, steps:o.steps, streakDown:o.streakDown, streakUp:o.streakUp, sinceChangeMs:o.reset ? 0 : s.sinceChangeMs + 1500, sinceResizeMs:o.resize ? 0 : s.sinceResizeMs + 1500, ageMs:s.ageMs + 1500};
  }
  return rows;
}
assert.equal(Q.autoQualityDecide({...base, fps:45, ageMs:100}).reason, 'warmup');
const hold = run([45, 45, 40, 50, 45, 45]);
assert(hold.every(r => r.reason === 'hold' && r.q === 0.7 && r.steps === 130), 'fixed scene does not flap');
const flap = run([29, 60, 29, 60, 29, 60]);
assert(flap.every(r => r.q === 0.7 && r.steps === 130), 'alternating fps does not change quality');
const down = run([20, 20, 20]);
assert.equal(down[0].reason, 'hold');
assert.equal(down[1].reason, 'down');
assert(Math.abs(down[1].q - 0.55) < 1e-12);
assert.equal(down[1].steps, 105);
assert.equal(down[1].resize, true);
const movingUp = run([60, 60, 60], true);
assert(movingUp.every(r => r.q === 0.7 && r.steps === 130), 'motion does not raise quality');
const up = run([60, 60, 60], false);
assert.equal(up[1].reason, 'up-q');
assert(Math.abs(up[1].q - 0.8) < 1e-12);
assert.equal(up[1].resize, true);
assert.equal(Q.autoWindowReady(9, 1.5), false);
assert.equal(Q.autoWindowReady(12, 0.4), false);
assert.equal(Q.autoWindowReady(12, 1.5), true);

const floor = Q.autoQualityDecide({...base, q:0.45, steps:80, fps:20, streakDown:1});
assert.equal(floor.reason, 'down');
assert(Math.abs(floor.q - 0.3) < 1e-12);
assert.equal(floor.steps, 55);
const pinned = Q.autoQualityDecide({...base, q:0.3, steps:48, fps:20, streakDown:1});
assert.equal(pinned.q, 0.3);
assert.equal(pinned.steps, 48);
assert.equal(pinned.reset, false);

assert.equal(Q.classifyCapability({software:true}).tier, 'ultralow');
assert.equal(Q.classifyCapability({fallback:true}).tier, 'ultralow');
assert.equal(Q.classifyCapability({renderer:'Google SwiftShader'}).tier, 'ultralow');
assert.equal(Q.classifyCapability({deviceMemory:2, cores:2}).tier, 'ultralow');
assert.equal(Q.classifyCapability({deviceMemory:4, cores:4, renderer:'Intel HD Graphics 620'}).tier, 'ultralow');
assert.equal(Q.classifyCapability({}).tier, 'low');
assert.equal(Q.classifyCapability({deviceMemory:8, cores:8}).tier, 'low', 'unknown GPU stays at low');
assert.equal(Q.classifyCapability({
  deviceMemory:16, cores:10, renderer:'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
}).tier, 'medium');
assert.equal(Q.autoStartProfile('ultralow').steps, 48);
assert.equal(Q.autoStartProfile('low').q, 0.45);
assert.equal(Q.autoStartProfile('medium').steps, 130);

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name){
  const src = html.match(new RegExp('^function ' + name + '\\([^]*?^}\\n', 'm'));
  assert(src, name + ' must be a top-level function');
  return vm.runInNewContext(src[0] + '; ' + name);
}
const htmlInertia = extract('inertiaAdvance');
const htmlAuto = extract('autoQualityDecide');
const htmlClassify = extract('classifyCapability');
const htmlStart = extract('autoStartProfile');
const s60 = Q.inertiaAdvance(0, 0, 0.08, 0, 1/60);
const h60 = htmlInertia(0, 0, 0.08, 0, 1/60);
assert.equal(h60.yaw, s60.yaw);
assert.equal(h60.pitch, s60.pitch);
assert.equal(h60.vyaw, s60.vyaw);
assert.equal(h60.vpitch, s60.vpitch);
const d = {q:0.7, steps:130, fps:20, moving:false, kerr:true, ageMs:8000, sinceChangeMs:8000, sinceResizeMs:8000, streakDown:1, streakUp:0};
assert.equal(JSON.stringify(htmlAuto(d)), JSON.stringify(Q.autoQualityDecide(d)));
assert.equal(JSON.stringify(htmlClassify({deviceMemory:2, cores:2})), JSON.stringify(Q.classifyCapability({deviceMemory:2, cores:2})));
assert.equal(JSON.stringify(htmlStart('ultralow')), JSON.stringify(Q.autoStartProfile('ultralow')));
assert(html.includes('autoWindowReady(frames'), 'interval must keep a short window');
assert(html.includes("qParam === 'auto'"), 'URL quality=auto must enable auto');
assert(html.includes('collectCapabilityHints'), 'boot must probe the machine before first resize');
assert(html.includes("value=\"ultralow\""), 'ultralow must be a named preset');

console.log(JSON.stringify({
  ok:'K4 auto quality',
  yaw30vs60:Math.abs(a.yaw-b.yaw),
  warmup:Q.AUTO.warmupMs,
  consecutive:Q.AUTO.consecutive
}));
