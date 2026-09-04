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
