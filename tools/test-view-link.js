#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./view-link');

assert.equal(L.VIEW_LINK_VERSION, 1);
assert.deepEqual(Object.keys(L.VIEW_PRESETS).sort(), ['doppler', 'equator', 'film', 'high', 'pair', 'sch', 'tour']);

const film = L.decodeView(new URLSearchParams('preset=film'));
assert.equal(film.doppler, false, 'Film keeps its artistic symmetry');
assert.equal(film.spin, .6);assert.equal(film.style, 'cinema');
assert.equal(L.decodeView(L.encodeView(film)).doppler, false, 'Film survives shared links');
assert.equal(L.decodeView(new URLSearchParams('preset=film&doppler=1')).doppler, true, 'explicit URL overrides preset');

const old = L.decodeView(new URLSearchParams('kerr=1&yaw=0.28&spin=0.6'));
assert.equal(old.metric, 'kerr');
assert.equal(old.compare, false, 'old view link without compare stays off');
assert.equal(old.guides, false);
assert.equal(old.doppler, true);
assert.equal(old.style, 'cinema');

assert.equal(L.decodeView(new URLSearchParams('metric=kerr&kerr=0')).metric, 'schwarzschild', 'kerr=0 wins over leftover metric=kerr');
assert.equal(L.decodeView(new URLSearchParams('metric=schwarzschild&kerr=1')).metric, 'kerr', 'kerr=1 wins over leftover metric=schwarzschild');
assert.equal(L.decodeView(new URLSearchParams('metric=kerr&kerr=1')).metric, 'kerr');
assert.equal(L.decodeView(new URLSearchParams('metric=schwarzschild&kerr=0')).metric, 'schwarzschild');
assert.equal(L.decodeView(new URLSearchParams('metric=kerr')).metric, 'kerr', 'metric-only kerr still reads');
assert.equal(L.decodeView(new URLSearchParams('metric=schwarzschild')).metric, 'schwarzschild', 'metric-only schwarzschild still reads');
assert.equal(L.decodeView(new URLSearchParams('kerr=0')).metric, 'schwarzschild');

const schEmit = L.encodeView({ metric: 'schwarzschild', yaw: 0.28, pitch: 0.068, dist: 17.5 });
assert.equal(schEmit.get('kerr'), '0');
assert.equal(schEmit.get('metric'), 'schwarzschild', 'emit kerr and metric together, never contradictory');
const kerrEmit = L.encodeView({ metric: 'kerr', yaw: 0.28, pitch: 0.068, dist: 17.5, spin: 0.6 });
assert.equal(kerrEmit.get('kerr'), '1');
assert.equal(kerrEmit.get('metric'), 'kerr');
assert.equal(L.decodeView(schEmit).metric, 'schwarzschild');
assert.equal(L.decodeView(kerrEmit).metric, 'kerr');

const pair = L.decodeView(new URLSearchParams('preset=pair'));
assert.equal(pair.compare, true);
assert.equal(pair.spin, 0);
assert.equal(pair.style, 'physics');

const clamped = L.decodeView(new URLSearchParams('spin=4&fov=9&expo=99&pitch=8'));
assert.equal(clamped.spin, 0.998);
assert.equal(clamped.fov, 35);
assert.equal(clamped.expo, 2);
assert.equal(clamped.pitch, 1.35);
assert.equal(L.decodeView(new URLSearchParams('fov=900')).fov, 80);

const snap = L.decodeView(new URLSearchParams('cam=cinematic&snap=1&yaw=1&pitch=0.1&dist=12&time=3.5'));
assert.equal(snap.cam, 'orbit', 'frozen cinematic becomes an orbit snapshot');
assert.equal(snap.paused, true);
assert.equal(snap.time, 3.5);

const live = L.decodeView(new URLSearchParams('preset=tour'));
assert.equal(live.cam, 'cinematic');
assert.equal(live.snap, false);
const liveQs = L.encodeView(live);
assert.equal(liveQs.get('cam'), 'cinematic');
assert.equal(liveQs.has('snap'), false, 'live tour does not claim a frozen instant');

const pairQs = L.encodeView(L.VIEW_PRESETS.pair);
assert.equal(pairQs.get('compare'), '1');
assert.equal(pairQs.get('style'), 'physics');
assert.equal(pairQs.get('preset'), 'pair');
const pairRt = L.decodeView(pairQs);
assert.equal(pairRt.compare, true);
assert.equal(pairRt.spin, 0);
assert.equal(pairRt.style, 'physics');

const fromStore = L.decodeView(new URLSearchParams('kerr=1&yaw=0.28'), { compare: true, spin: 0.998, style: 'physics' });
assert.equal(fromStore.compare, false, 'view link without compare disables leftover storage');
assert.equal(fromStore.style, 'cinema', 'legacy kerr+yaw links stay cinema');

const round = L.decodeView(L.encodeView(L.VIEW_PRESETS.high));
assert.equal(round.metric, 'kerr');
assert.equal(round.spin, 0.998);
assert.equal(round.dist, 3);

const bogus = L.decodeView(new URLSearchParams('preset=nope&spin=0.2'));
assert.equal(bogus.spin, 0.2);
assert.equal(bogus.compare, false);

assert.equal(L.captureFilename(L.VIEW_PRESETS.pair), 'gargantua-compare-a0.000-physics.png');
assert.equal(L.captureFilename({ metric: 'kerr', spin: 0.6, guides: true, paused: true }), 'gargantua-kerr-a0.600-guides-snap.png');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
for(const id of Object.keys(L.VIEW_PRESETS)){
  assert.ok(html.includes('value="'+id+'"') || html.includes("'"+id+"'") || html.includes('"'+id+'":'), 'preset '+id+' in app');
}
assert.ok(html.includes("searchParams.set('doppler'"));
assert.ok(html.includes("searchParams.set('snap'"));
assert.ok(html.includes('captureFilename'));
assert.ok(!/settings\.expo\s*=/.test(html.match(/function applyNamedPreset[\s\S]*?\n\}/)?.[0] || 'function applyNamedPreset(){}'), 'named presets must not assign expo');

console.log(JSON.stringify({
  ok: 'C5 view link',
  presets: Object.keys(L.VIEW_PRESETS),
  oldCompare: old.compare,
  snapCam: snap.cam,
  filename: L.captureFilename(L.VIEW_PRESETS.high)
}));
