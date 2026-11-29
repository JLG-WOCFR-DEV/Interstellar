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
  '\nreturn {toHalf, bvToRGB, skyCubeSize, skyCubeLocate, skyCubeDir, skyCubeAreas, skyMilkyWayCube, bakeSky};')(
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
    for(let ch = 0; ch < CH; ch++) rad += half(lv.data[i*4 + ch]) - (lv === levels[0] ? base[i*CH + ch] : 0);
    sum += rad*area[t];
  }
  return sum;
});
const mag = 3, bv = 0.6, [magD, bvD] = decoded(mag, bv);
const F = Math.pow(10, -0.4*(Math.max(magD, -1.4) - 4.6));
const col = S.bvToRGB(bvD);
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
