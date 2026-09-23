#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Q = require('./quality-profiles');
const F = require('./fixtures');

assert.deepEqual(Q.NAMES, ['economy', 'ultralow', 'low', 'medium', 'high', 'ultra', 'extreme']);
for(const name of Q.NAMES){
  const p = Q.PROFILES[name], f = F.qualities[name];
  assert.equal(p.steps, f.steps, name + ' steps');
  assert.equal(p.scale, f.scale, name + ' scale');
  assert.equal(Q.effectiveSteps(p.steps, false), p.steps, name + ' Sch named steps stay frozen');
  assert.equal(Q.effectiveSteps(p.steps, true), p.steps, name + ' Kerr named steps stay frozen');
  assert.equal(Q.attemptBudget(p.steps), Math.min(640, Math.max(96, p.steps * 2)));
}
assert.equal(Q.effectiveSteps(400, true), 300);
assert.equal(Q.effectiveSteps(400, false), 220);
assert.equal(Q.VISUAL_DISK_FLOOR, 1e-3);
assert.equal(Q.visuallySignificant([0, 0, 0]), false);
assert.equal(Q.visuallySignificant([0, 1e-3 / 0.7152, 0]), true);
assert.equal(Q.ROLES.stationary.extraSteps, 0);
assert.equal(Q.ROLES.test.profile, 'medium');
assert.equal(Q.ROLES.test.samples, 1);

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const block = html.match(/const PRESETS = \{([\s\S]*?)\};/);
assert(block, 'PRESETS missing');
const compact = block[1].replace(/\s+/g, '');
const lit = n => Number.isInteger(n) ? n + '(?:\\.0)?' : String(n);
for(const name of Q.NAMES){
  const p = Q.PROFILES[name];
  const re = new RegExp(name + ':\\{q:' + lit(p.scale) + ',steps:' + p.steps + ',dpr:' + lit(p.dpr) + '\\}');
  assert(re.test(compact), name + ' PRESETS mismatch in index.html');
}
assert(!html.includes('kerrExtra'), 'named rest-step bump must stay removed');
assert(!/sampleCount > 8 \? 48/.test(html), 'Sch rest-step bump must stay removed');

assert(html.includes('id="oScaleValue"'), 'scale output');
assert(html.includes('id="oStepsValue"'), 'steps output');
assert.equal(Q.formatQualityScale(0.45), '0,45');
assert.equal(Q.formatQualityScale(0.3), '0,30');
assert.equal(Q.formatQualityScale(0.7), '0,70');
assert.equal(Q.clampCustomSteps(260), 220);
assert.equal(Q.clampCustomSteps(10), 48);

const lowView = Q.qualityControlView('low', 0.7, 130, 0.9, 200);
assert.equal(lowView.scale, 0.45);
assert.equal(lowView.steps, 80);
assert.equal(lowView.moveSliders, true);
const ultraLowView = Q.qualityControlView('ultralow', 0.7, 130, 0.9, 200);
assert.equal(ultraLowView.scale, 0.3);
assert.equal(ultraLowView.steps, 48);
assert.equal(ultraLowView.moveSliders, true);
const autoView = Q.qualityControlView('auto', 0.7, 130, 0.55, 260);
assert.equal(autoView.scale, 0.55);
assert.equal(autoView.steps, 260);
assert.equal(autoView.moveSliders, false, 'Auto must not chase sliders');
const fromLow = Q.beginCustom('steps', 90, 0.45, 80);
assert.equal(fromLow.quality, 'custom');
assert.equal(fromLow.scale, 0.45, 'editing steps keeps effective scale, not stored 0.7');
assert.equal(fromLow.steps, 90);
const fromAuto = Q.beginCustom('scale', 0.6, 0.55, 260);
assert.equal(fromAuto.scale, 0.6);
assert.equal(fromAuto.steps, 220, 'Auto 260 steps clamp to manual max');

const vm = require('node:vm');
function htmlFn(name, extras){
  const src = html.match(new RegExp('function ' + name + '\\([^]*?\\n\\}'));
  assert(src, name + ' missing in index.html');
  return vm.runInNewContext((extras || '') + '\n' + src[0] + '\n' + name);
}
const presets = html.match(/const PRESETS = \{[\s\S]*?\n\};/)[0];
const htmlClamp = htmlFn('clampCustomSteps');
const htmlFormat = htmlFn('formatQualityScale');
const htmlView = htmlFn('qualityControlView', presets);
const htmlBegin = htmlFn('beginCustom', 'function clampCustomSteps(steps){ steps=+steps; return Number.isFinite(steps)?Math.max(48,Math.min(220,steps)):130; }');
assert.equal(htmlFormat(0.45), Q.formatQualityScale(0.45));
assert.equal(htmlClamp(260), 220);
assert.equal(JSON.stringify(htmlView('low', 0.7, 130, 0.9, 200)), JSON.stringify({scale:0.45, steps:80, moveSliders:true}));
assert.equal(JSON.stringify(htmlView('ultralow', 0.7, 130, 0.9, 200)), JSON.stringify({scale:0.3, steps:48, moveSliders:true}));
assert.equal(JSON.stringify(htmlView('auto', 0.7, 130, 0.55, 260)), JSON.stringify({scale:0.55, steps:260, moveSliders:false}));
assert.equal(JSON.stringify(htmlBegin('steps', 90, 0.45, 80)), JSON.stringify(fromLow));
assert.equal(JSON.stringify(htmlBegin('scale', 0.6, 0.55, 260)), JSON.stringify(fromAuto));
assert(html.includes("addEventListener('input', e => { applyCustomEdit('scale'"), 'pointer and keyboard share scale input');
assert(html.includes("addEventListener('input', e => { applyCustomEdit('steps'"), 'pointer and keyboard share steps input');

console.log(JSON.stringify({
  ok: 'K3 quality profiles',
  profiles: Q.NAMES,
  mediumAttempts: Q.attemptBudget(Q.PROFILES.medium.steps),
  visualFloor: Q.VISUAL_DISK_FLOOR,
  bug02: 'effective values drive custom takeover'
}));
