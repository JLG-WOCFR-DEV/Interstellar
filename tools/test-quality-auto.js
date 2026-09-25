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

const base = {q:0.7, steps:130, kerr:true, moving:false, ageMs:5000, sinceChangeMs:5000, sinceResizeMs:5000, streakDown:0, streakUp:0, renderMs:18};
assert.equal(Q.autoQualityDecide({...base, fps:30, ageMs:100}).reason, 'warmup');
assert.equal(Q.autoQualityDecide({...base, fps:30}).reset, false, '30 fps cap must not trigger a downgrade');
assert.equal(Q.autoQualityDecide({...base, fps:20}).reset, false, 'one marginal window must not flap');
const down = Q.autoQualityDecide({...base, fps:20, streakDown:1});
assert.equal(down.reason, 'down');
assert(Math.abs(down.q - 0.56) < 1e-10);
assert.equal(down.steps, 130, 'preserve integration accuracy while pixels can shrink');
const urgent = Q.autoQualityDecide({...base, fps:5, ageMs:200});
assert(urgent.q < base.q, 'very slow frames bypass warmup and streak delay');
assert.equal(Q.autoWindowReady(2, 1), true, 'slow devices must not wait for ten frames');
assert.equal(Q.autoWindowReady(0, 1), false);
assert.equal(Q.autoWindowReady(3, 0.3), false);
const pinned = Q.autoQualityDecide({...base, q:0.1, steps:48, fps:5});
assert.equal(pinned.reset, false);
const low = Q.autoQualityDecide({...base, q:0.2, steps:80, fps:20, streakDown:1});
assert.equal(low.steps, 60);
const headroom = {...base, q:0.25, qMax:0.3, sMax:48, steps:48, fps:30, renderMs:10, streakUp:7, sinceChangeMs:20000};
assert.equal(Q.autoQualityDecide(headroom).q, 0.3);
assert.equal(Q.autoQualityDecide({...headroom, moving:true}).reset, false);
assert.equal(Q.autoQualityDecide({...headroom, sinceChangeMs:5000}).reset, false, 'slow recovery avoids oscillation');
assert.equal(Q.autoQualityDecide({...headroom, q:0.3}).reset, false, 'never exceed the measured startup profile');
assert(Q.probeAccept([10, 18, 24]));
assert(Q.probeAccept([10, 18, 80]), 'one unrelated scheduling spike must not demote a capable GPU');
for(const sample of [[30, 32, 34], [2], [NaN, 3, 4]]) assert(!Q.probeAccept(sample));
assert.deepEqual(Q.outputSize(3840,2160,2,921600), [1280,720]);
assert.deepEqual(Q.outputSize(390,844,1,921600), [390,844]);
assert.deepEqual(Q.outputSize(1920,1080,2,Infinity), [3840,2160]);
assert.deepEqual(Q.autoStartProfile('economy'), {name:'economy',q:0.25,steps:48,dpr:1});
assert.deepEqual(Q.autoStartProfile('high'), {name:'high',q:1,steps:150,dpr:1.25});
assert.deepEqual(Q.autoCandidates('high',false), ['high','medium','low','economy']);
assert.deepEqual(Q.autoCandidates('medium',false), ['high','medium','low','economy']);
assert.deepEqual(Q.autoCandidates('low',false), ['economy','ultralow','low','medium','high']);
assert.deepEqual(Q.autoCandidates('ultralow',true), ['economy']);
assert.equal(Q.autoPixelBudget('auto',1,150),3000000);
assert.equal(Q.autoPixelBudget('auto',0.7,130),2000000);
assert.equal(Q.autoPixelBudget('economy',1,150),921600);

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
assert.equal(Q.classifyCapability({
  deviceMemory:16, cores:16, dpr:2, cssPixels:2560*1440,
  renderer:'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0)'
}).tier, 'high', 'RTX 4080 must be eligible for a high-resolution Auto candidate');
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
for(const name of ['outputSize','probeAccept','autoCandidates','autoPixelBudget']) assert.equal(extract(name).toString(), Q[name].toString());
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
