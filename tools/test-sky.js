#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const source = html.slice(html.indexOf('const _f32 ='), html.indexOf('function padHalfRows('));
assert(source.startsWith('const _f32 ='), 'production sky block');
const context = vm.createContext({window: {}, atob: s => Buffer.from(s, 'base64').toString('binary')});
vm.runInContext(source, context);
const sky = context.bakeSky, rgb = context.milkyWayRgb;
const centre = context.galLB(266.4051, -28.936175);
assert(Math.abs(centre[0]) < 3e-5 && Math.abs(centre[1]) < 3e-5, 'galactic centre at l=b=0 (J2000)');
assert(Math.abs(context.galLB(192.85948, 27.12825)[1] - Math.PI/2) < 1e-6, 'north galactic pole');
for(const b of [-0.4, -0.1, 0, 0.1, 0.4]){
  const a = rgb(-Math.PI, b), c = rgb(Math.PI, b);
  a.forEach((v, i) => assert(Math.abs(v-c[i]) < 1e-10, 'diffuse sky wraps without a longitude seam'));
}
const bytes = levels => levels.map(l => Buffer.from(l.data.buffer));
const finite = levels => levels.forEach(l => {
  assert.equal(l.data.length, l.w*l.h*4);
  for(let i=0;i<l.data.length;i++) assert((l.data[i]&0x7c00) !== 0x7c00, 'finite half-float sky');
});
const fallback = sky(256);
finite(fallback);
assert.deepEqual(bytes(fallback), bytes(sky(256)), 'missing catalogue has a reproducible fallback');
// An invisible ninth-magnitude control isolates the diffuse background.
const star = mag => Buffer.from([0x40, 0, 0x80, 0, Math.round((mag+2)/11*255), 128]).toString('base64');
context.window.STAR_COUNT = 1;
context.window.STARS_B64 = star(9);
const empty = sky(256)[0].data;
context.window.STARS_B64 = star(7.5);
const faint = sky(256)[0].data;
assert(faint.some((v, i) => i%4 !== 3 && v > empty[i]), 'faint catalogue stars contribute to the actual texture');
vm.runInContext(fs.readFileSync(path.join(root, 'stars.js'), 'utf8'), context);
const catalogue = sky(512);
finite(catalogue);
assert.deepEqual(bytes(catalogue), bytes(sky(512)), 'catalogue sky repeats exactly');
assert.equal(catalogue.at(-1).w, 1);
assert.equal(catalogue.at(-1).h, 1);
console.log(JSON.stringify({ok:'sky',stars:context.window.STAR_COUNT,galacticCentre:Array.from(centre),checks:['galactic alignment','longitude seam','faint stars','finite mipmaps','catalogue and fallback repeatability']}));
