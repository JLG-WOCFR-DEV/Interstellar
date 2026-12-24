#!/usr/bin/env node
'use strict';
// E2 CPU fixture: the cubemap sky carries the same integrated flux for every
// star, whatever its latitude or position on a face, and its mips keep it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const generators = html.slice(html.indexOf('const _f32 ='), html.indexOf('/* ---------------- geodesic camera'));
// A function scope, not node:vm: vm global lookups make the bake ~20x slower.
const S = new Function('atob', generators +
  '\nreturn {toHalf, bvTemperature, kelvinRGB, bakeStarGrid, skyCubeSize, skyCubeLocate, skyCubeDir, skyCubeAreas, skyMilkyWayCube, skyCubeMips, bakeSky};')(
  s => Buffer.from(s, 'base64').toString('latin1'));

const half = h => {
  const e = (h >> 10) & 31, f = h & 1023, v = e === 0 ? f*2**-24 : (1 + f/1024)*2**(e - 15);
  return h & 0x8000 ? -v : v;
};
const catalog = stars => {
  const b = Buffer.alloc(stars.length*6);
  stars.forEach(([lon, lat, mag, bv], i) => {
    const o = i*6;
    b.writeUInt16BE(Math.round(((lon % 360 + 360) % 360)/360*65536) & 65535, o);
    b.writeUInt16BE(Math.min(65535, Math.round((lat/180 + 0.5)*65536)), o + 2);
    b[o + 4] = Math.round((mag + 2)/11*255);
    b[o + 5] = Math.round((bv + 0.5)/2.5*255);
  });
  return b.toString('base64');
};
// Decoded values, as bakeSky reads them back.
const decoded = (mag, bv) => [Math.round((mag + 2)/11*255)/255*11 - 2, Math.round((bv + 0.5)/2.5*255)/255*2.5 - 0.5];

// 1. Face selection and texel directions are inverse maps; texel areas tile the sphere.
for(let k = 0; k < 2000; k++){
  const z = 2*((k*0.618034) % 1) - 1, phi = k*2.399963, r = Math.sqrt(1 - z*z);
  const d = [r*Math.cos(phi), z, r*Math.sin(phi)];
  const [f, u, v] = S.skyCubeLocate(...d);
  const e = S.skyCubeDir(f, 2*u - 1, 2*v - 1), n = Math.hypot(...e);
  assert(Math.hypot(e[0]/n - d[0], e[1]/n - d[1], e[2]/n - d[2]) < 1e-12, 'locate/dir round trip');
}
for(const n of [5, 20, 640]){
  const a = S.skyCubeAreas(n);
  assert(Math.abs(a.reduce((s, x) => s + x, 0)*6 - 4*Math.PI) < 1e-9, 'texel solid angles sum to 4 pi');
}

// 2. Same integrated flux per star at every latitude, including poles and cube corners.
const skyRes = 1024, N = S.skyCubeSize(skyRes), mwW = Math.min(skyRes, 512);
const base = S.skyMilkyWayCube(N, mwW);
const flux = levels => levels.map(lv => {
  const area = S.skyCubeAreas(lv.w), CH = 3;
  let sum = 0;
  for(let f = 0; f < 6; f++) for(let t = 0; t < lv.w*lv.w; t++){
    const i = f*lv.w*lv.w + t;
    let rad = 0;
    for(let ch = 0; ch < CH; ch++) rad += half(lv.data[i*4 + ch]) - (lv === levels[0] ? base[i*4 + ch] : 0);
    sum += rad*area[t];
  }
  return sum;
});
const mag = 3, bv = 0.6, [magD, bvD] = decoded(mag, bv);
const F = Math.pow(10, -0.4*(Math.max(magD, -1.4) - 4.6));
const col = S.kelvinRGB(S.bvTemperature(bvD));
const expected = Math.min(6.2, F/(1 + 0.62*F))*0.95*(2*Math.PI/1024)**2*(col[0] + col[1] + col[2]);
const bands = [-89.99, -75, -60, -35.26, -20, 0, 10, 35.26, 45, 70, 85, 89.99];
const rows = [];
for(const lat of bands){
  const stars = [];
  for(let i = 0; i < 24; i++) stars.push([i*15 + 7.5*(lat > 0), lat, mag, bv]);
  if(Math.abs(lat) === 35.26) stars.push([45, lat, mag, bv], [135, lat, mag, bv]); // cube corners
  const levels = S.bakeSky(skyRes, catalog(stars), stars.length);
  // Stars only: subtract the Milky Way at level 0; mips compare against a Milky Way bake.
  const totals = flux(levels);
  const ratio = totals[0]/(expected*stars.length);
  rows.push({lat, ratio: +ratio.toFixed(5)});
  assert(Math.abs(ratio - 1) < 0.01, `star flux at latitude ${lat}: ratio ${ratio}`);
}
// 3. Mips keep the flux of the whole sky (area-weighted averaging).
const all = S.bakeSky(skyRes, catalog(bands.flatMap(lat => [[10, lat, mag, bv], [200, lat, mag, bv]])), 2*bands.length);
const total = lv => {
  const area = S.skyCubeAreas(lv.w);
  let s = 0;
  for(let i = 0; i < 6*lv.w*lv.w; i++) s += (half(lv.data[i*4]) + half(lv.data[i*4 + 1]) + half(lv.data[i*4 + 2]))*area[i % (lv.w*lv.w)];
  return s;
};
const t0 = total(all[0]);
const mipRows = all.map(lv => +(total(lv)/t0).toFixed(5));
// Odd sizes drop their last row and column (5 -> 2); stop before that.
all.forEach((lv, i) => { if(lv.w >= 10) assert(Math.abs(total(lv)/t0 - 1) < 0.01, `mip ${i} (${lv.w}) keeps flux`); });
console.log('ok    E2 sky cubemap: per-star flux by latitude', JSON.stringify(rows), 'mips', JSON.stringify(mipRows));

// E3 alpha carries a luminance-weighted temperature through interpolation and
// mips. An isolated stellar population mixes only with the 5000 K background.
const thermal = S.bakeSky(skyRes, catalog([[0, 0, mag, bv]]), 1);
const diffuse = S.skyCubeMips(base, N);
const luma = rgb => .2126*rgb[0] + .7152*rgb[1] + .0722*rgb[2];
const temp = S.bvTemperature(bvD);
thermal.forEach((lv, i) => {
  // The synthetic star is at the centre of +X (including its coarsest mip).
  const offset = (Math.floor(lv.w/2)*lv.w + Math.floor(lv.w/2))*4;
  const rgb = a => Array.from(a.subarray(offset, offset+3), half);
  const y = luma(rgb(lv.data)), bg = luma(rgb(diffuse[i].data));
  const expected = (bg*5000 + (y-bg)*temp)/y;
  assert(Math.abs(10000*half(lv.data[offset+3])/y - expected) < 12, 'thermal sky mip '+i);
});
// Two stars at the same position retain their joint temperature in the grid.
const indices = [-0.25, 1.6], grid = S.bakeStarGrid(8, catalog(indices.map(b => [0, 0, mag, b])), 2);
assert.equal(grid.stats.merged, 1);
const offset = grid.data.findIndex((v,i) => i%4 === 0 && v !== 0);
const y = luma([half(grid.data[offset]&65535), half(grid.data[offset]>>>16), half(grid.data[offset+1])]);
const temps = indices.map(b => S.bvTemperature(decoded(mag,b)[1]));
const weights = temps.map(t => luma(S.kelvinRGB(t)));
const mergedTemperature = (temps[0]*weights[0]+temps[1]*weights[1])/(weights[0]+weights[1]);
assert(Math.abs(new Float32Array(grid.data.buffer)[offset+3]*10000/y - mergedTemperature) < 12, 'merged stellar temperature');

// Every catalogue star is a point source: the full cube still carries both
// stars, the diffuse level under the points keeps only the Milky Way, and
// both stars enter the per-pixel search.
const pair = [[0, 0, 3, .6], [180, 0, 9, .6]], pairCatalog = catalog(pair);
for(const faintOnly of [false,true]){
  const levels = S.bakeSky(1024, pairCatalog, 2, faintOnly);
  const n = levels[0].w, sky = levels[0].data, background = S.skyMilkyWayCube(n, 512);
  for(const [face,mag] of [[0,3],[1,9]]){
    const pixel = (face*n + (n>>1))*n + (n>>1);
    const red = half(sky[pixel*4]), rest = half(S.toHalf(background[pixel*4]));
    if(faintOnly) assert.equal(red,rest,'diffuse level without catalogue stars at V='+mag);
    else assert(red > rest, 'catalogue star visible in cube at V='+mag);
  }
}
assert.equal(S.bakeStarGrid(8,pairCatalog,2).stats.stars,2,'all sources enter the per-pixel search');
// Two distinct stars in one cell keep their own positions: the second goes to
// the overflow list instead of merging into the first.
const shared = S.bakeStarGrid(8, catalog([[0, 0, 5, .6], [0, 2, 5, .6]]), 2);
assert.deepEqual([shared.stats.merged, shared.stats.overflow, shared.extra.length], [0, 1, 5], 'overflow star');
