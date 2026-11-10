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

const stabSource = html.match(/^function stabilizeWeight\([^]*?^}/m);
assert(stabSource, 'stabilizeWeight must be available for numerical validation');
const stab = vm.runInNewContext(stabSource[0] + '; stabilizeWeight');
assert(Math.abs(stab(1/30) - stab(1/60)**2) < 1e-12, 'motion history decays by elapsed time, not frame rate');
assert(stab(1/60) > 0.6 && stab(1/60) < 0.7 && stab(1/30) > 0.4 && stab(1/30) < 0.5, '40 ms of motion history');
assert(stab(1) === stab(0.1) && stab(0.1) < 0.1, 'a stalled frame keeps almost nothing');
assert(stab(-1) === 1 && stab(0) === 1, 'no elapsed time keeps the clipped image');
// Only camera motion and ray-count changes keep a clipped prior; every setting
// or scene change still discards it.
const frameSrc = html.match(/^function frame\([^]*?^}/m)[0];
assert(/if\(moving\)\{\s*restartAccum\(\);/.test(frameSrc) && /if\(wasMoving\) restartAccum\(\);/.test(frameSrc), 'motion restarts softly');
assert(/lastBundleSamples = bundleSamples; restartAccum\(\);/.test(frameSrc), 'a ray-count change restarts softly');
assert(/pausedKey = key; pausedPose = pose; resetAccum\(\);/.test(frameSrc), 'a paused settings change discards history');
assert(/stabilize: temporalStabilization && sampleCount === 1 && !historyBroken/.test(frameSrc), 'only a restarted, unbroken history is stabilised');
// Off by default since the 60-cell proof of 10 November; opt-in by URL.
const flagSource = html.match(/^let temporalStabilization = .*;$/m);
assert(flagSource, 'stabilisation switch must be readable');
const flag = search => vm.runInNewContext(flagSource[0] + ' temporalStabilization', {location:{search}});
assert.equal(flag(''), false, 'stabilisation is off by default');
assert.equal(flag('?api=webgpu'), false, 'unrelated parameters leave it off');
assert.equal(flag('?stabilize=0'), false, 'explicit 0 keeps it off');
assert.equal(flag('?stabilize=1'), true, '?stabilize=1 enables it');
assert.equal(flag('?api=webgl2&stabilize=1&x=2'), true, 'the switch works among other parameters');
assert.equal(flag('?stabilize=10'), false, 'only the exact value 1 enables it');
assert.equal((html.match(/restartAccum\(\)/g) || []).length, 9, 'soft restarts stay limited to camera input and motion');
assert.equal((html.match(/uniform float uClip;/g) || []).length, 1, 'WebGL2 clip uniform');
assert(/if\(w\.y > 0\.5\)\{/.test(html), 'WebGPU clip flag');
console.log('ok    gesture stabilisation: off by default, time-based weight, soft restarts limited to motion, hard resets preserved');
