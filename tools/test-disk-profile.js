#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const D = require('./disk-profile');

assert.equal(D.iscoR(0), 3);
assert(D.iscoR(0.998) < 0.7 && D.iscoR(0.998) > 0.5, 'high-spin ISCO: ' + D.iscoR(0.998));
assert(D.iscoR(0.6) < D.iscoR(0) && D.iscoR(0.6) > D.iscoR(0.998));

let peak = 0, rPeak = 0;
for(let R = 3.01; R < 9; R += 0.002){
  const f = D.schwarzschildFlux(R);
  if(f > peak){ peak = f; rPeak = R; }
}
assert(Math.abs(peak - 0.00091671575) < 2e-11, 'NT_PEAK: ' + peak);
assert(rPeak > 4.5 && rPeak < 5.1, 'Sch peak radius: ' + rPeak);
assert.equal(D.schwarzschildFlux(3), 0);
assert.equal(D.pageThorneFlux(3, 0), 0);
assert.equal(D.pageThorneFlux(D.iscoR(0.998), 0.998), 0);

for(const R of [3.5, 4, 4.775, 6, 8]){
  const a0 = D.pageThorneFlux(R, 0);
  const sch = D.schwarzschildFlux(R);
  assert(Math.abs(a0 - sch) < 1e-15, 'a★=0 matches Sch at R=' + R);
}

const p0 = D.peakFlux(0), p6 = D.peakFlux(0.6), p9 = D.peakFlux(0.998);
assert(p6 > p0, 'spin raises peak flux: ' + p0 + ' -> ' + p6);
assert(p9 > p6, 'high spin raises peak further: ' + p9);
let r6 = 0, f6 = 0;
for(let R = D.iscoR(0.6) + 0.01; R < 9; R += 0.01){
  const f = D.pageThorneFlux(R, 0.6);
  if(f > f6){ f6 = f; r6 = R; }
}
assert(r6 < rPeak, 'spin moves the peak inward: ' + r6 + ' vs ' + rPeak);

for(const a of [0, 0.6, 0.998]){
  const rIn = D.iscoR(a);
  let last = 0, rose = false;
  for(let R = rIn + 0.02; R < rIn + 0.4; R += 0.02){
    const f = D.pageThorneFlux(R, a);
    if(f > last) rose = true;
    last = f;
  }
  assert(rose, 'flux rises from ISCO a=' + a);
}

console.log('ok    Page-Thorne disk: a★=0 matches Schwarzschild, ISCO, peak moves in with spin');
