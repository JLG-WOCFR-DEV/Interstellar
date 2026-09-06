#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Q = require('./quality-profiles');
const F = require('./fixtures');

assert.deepEqual(Q.NAMES, ['low', 'medium', 'high', 'ultra', 'extreme']);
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

console.log(JSON.stringify({
  ok: 'K3 quality profiles',
  profiles: Q.NAMES,
  mediumAttempts: Q.attemptBudget(Q.PROFILES.medium.steps),
  visualFloor: Q.VISUAL_DISK_FLOOR
}));
