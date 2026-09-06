#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const K=require('./kerr-termination');
const report=K.report();
const by=Object.fromEntries(report.rows.map(r=>[r.name,r]));
const captured=['high-spin-deep-plunge','high-spin-slow-plunge','high-spin-emitting-unresolved','near-budget-boundary','far-long-capture'];
const escaped=['far-critical-escape','near-multiple-crossings','high-spin-absorbed'];

for(const name of escaped){
  const r=by[name];
  assert.equal(r.reason,'escaped',name);
  assert.equal(r.firedA,false,name+' must not stop an escaping ray');
  assert.equal(r.firedB,false,name+' must not stop an escaping ray');
}
for(const name of captured){
  const r=by[name];
  assert.equal(r.reason,'pre-horizon',name);
  assert.equal(r.firedB,true,name+' variant B must fire');
  assert.equal(r.afterB.disk,K.TARGET_DISK_HITS,name+' remaining disk');
  assert.equal(r.afterB.jet,K.TARGET_JET_HITS,name+' remaining jets');
  assert(r.first.doomedOutside&&r.first.doomedOutside.r>=r.din,name+' doomed while still outside ISCO');
  assert(r.afterB.steps>0,name+' must save plunge steps');
}
assert(by['high-spin-deep-plunge'].afterA.jet>K.TARGET_JET_HITS,'variant A misses jets');
assert(by['near-budget-boundary'].afterA.jet>K.TARGET_JET_HITS,'variant A misses jets at a★=0.6');
assert.equal(by['high-spin-emitting-unresolved'].crossings,1,'emitting case still crossed the disk before the stop');
assert.equal(by['near-multiple-crossings'].crossings,1);

console.log(JSON.stringify({
  ok:'K2 termination study',chosen:'variantB',
  captured:captured.length,escaped:escaped.length,
  variantARejected:'jets remain after ISCO stop',
  maxSavedSteps:Math.max(...captured.map(n=>by[n].afterB.steps))
}));
