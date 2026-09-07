'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { COMPARE_CONTRACT } = require('./compare-contract');

const ids = COMPARE_CONTRACT.scenarios.map(s => s.id);
assert.deepStrictEqual(ids.sort(), ['geodesic', 'pause', 'resize', 'spin-zero', 'url-restore'].sort());
for(const s of COMPARE_CONTRACT.scenarios){
  assert.equal(typeof s.cam, 'string');
  assert.equal(s.compare, true);
  assert.equal(typeof s.spin, 'number');
  assert.equal(typeof s.paused, 'boolean');
  assert.ok(s.note);
}

assert.equal(COMPARE_CONTRACT.pair.left, 'schwarzschild');
assert.equal(COMPARE_CONTRACT.pair.right, 'kerr');
assert.equal(COMPARE_CONTRACT.camera.geodesicReference, 'kerr');
assert.equal(COMPARE_CONTRACT.camera.geodesicStrictLock, false);
assert.equal(COMPARE_CONTRACT.layout.sideBySideMinCssWidth, 720);
assert.equal(COMPARE_CONTRACT.layout.fovAxis, 'vertical');
assert.equal(COMPARE_CONTRACT.exposure.adaptFrozenInCompare, true);
assert.equal(COMPARE_CONTRACT.url.flag, 'compare');
assert.equal(COMPARE_CONTRACT.url.viewLinkWithoutFlagDisables, true);
assert.ok(COMPARE_CONTRACT.frameStateKeys.includes('camPos'));
assert.ok(COMPARE_CONTRACT.frameStateKeys.includes('expo'));
assert.ok(!COMPARE_CONTRACT.frameStateKeys.includes('kerrOn'));

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const garg = html.match(/function applyGargantuaPreset\(\)\{[\s\S]*?\n\}/);
assert.ok(garg, 'applyGargantuaPreset');
assert.ok(!/settings\.expo\s*=/.test(garg[0]), 'Gargantua preset must not assign settings.expo');

const toggle = html.match(/\$\('oCompare'\)\.addEventListener\('change',[\s\S]*?\n  \}\);/);
assert.ok(toggle, 'oCompare change');
assert.ok(!/settings\.expo\s*=/.test(toggle[0]), 'compare toggle must not assign settings.expo');

assert.ok(html.includes("if(_qs.has('compare')) settings.compare = _qs.get('compare') === '1';"));
assert.ok(html.includes('else if(viewLink) settings.compare = false;'));
assert.ok(html.includes('settings.expoAuto && !settings.compare'));
assert.ok(!/if\(uCompare > 0\.5\) return \(vUv\.x >= 0\.5\)/.test(html), 'C1: no UV metric split');
assert.ok(/float kerrOn\(\)\{\s*return uPhys\.z;\s*\}/.test(html));

const {compareLayout, compareCanvasRects, comparePanelSize} = require('./compare-contract');
assert.equal(compareLayout(1280, 720).mode, 'side');
assert.equal(compareLayout(360, 740).mode, 'stack');
assert.equal(compareLayout(800, 900).mode, 'stack');
const side = compareCanvasRects(641, 360, 'side');
assert.equal(side[0].w + side[1].w, 641);
assert.equal(side[0].h, 360);
const stack = compareCanvasRects(360, 741, 'stack');
assert.equal(stack[0].h + stack[1].h, 741);
assert.deepStrictEqual(comparePanelSize(640, 360, 'side', 0.7), [224, 252]);
assert.deepStrictEqual(comparePanelSize(360, 740, 'stack', 0.7), [252, 259]);
const pxSide = 2 * comparePanelSize(640, 360, 'side', 0.7).reduce((a,b)=>a*b);
const full = Math.max(2, Math.round(640*0.7)) * Math.max(2, Math.round(360*0.7));
assert(pxSide <= full * 1.02, 'panel pixels must not silently double');

console.log(JSON.stringify({
  ok: 'C0 compare contract',
  scenarios: ids,
  currentRenderer: COMPARE_CONTRACT.currentRenderer,
  geodesic: COMPARE_CONTRACT.camera.geodesicReference
}));
