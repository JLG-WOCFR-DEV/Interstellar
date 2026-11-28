#!/usr/bin/env node
'use strict';
// R2: the shader's blackbody table vs an exact 0.25 nm quadrature.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const L=require('./planck-lut');
const src=fs.readFileSync(path.join(__dirname,'../shaders/wgsl/scene.wgsl'),'utf8');
const rows=L.table();
assert(src.includes(L.wgsl(rows)),'scene.wgsl PLANCK LUT is stale: run node tools/planck-lut.js --write');
// Independent check of the CMF fit: Y peaks near 555 nm, X has two lobes.
const ys=[];for(let l=380;l<=780;l++)ys.push([l,L.cmf(l)[1]]);
const peak=ys.reduce((a,b)=>b[1]>a[1]?b:a);assert(Math.abs(peak[0]-556)<=4,'Y peak '+peak[0]);
let maxY=0,maxC=0;
for(let i=0;i<=600;i++){
  const s=Math.exp(Math.log(L.S_MIN*1.0001)+Math.log(L.S_MAX/L.S_MIN/1.0002)*i/600);
  const ref=L.reference(s,0.25),got=L.lookup(rows,s);
  const Yg=0.2126*got[0]+0.7152*got[1]+0.0722*got[2],Yr=0.2126*ref.rgb[0]+0.7152*ref.rgb[1]+0.0722*ref.rgb[2];
  maxY=Math.max(maxY,Math.abs(Yg/Yr-1));
  const scale=Math.max(...ref.rgb);
  for(let k=0;k<3;k++) maxC=Math.max(maxC,Math.abs(got[k]-ref.rgb[k])/scale);
}
assert(maxY<=0.02,'luminance error '+maxY);
assert(maxC<=0.02,'RGB error (relative to max channel) '+maxC);
// g = 1, white point and monotonic warming with s.
const w=L.lookup(rows,1);assert(Math.abs(0.2126*w[0]+0.7152*w[1]+0.0722*w[2]-1)<0.02,'Y(1) = 1');
assert(Math.max(...w)/Math.min(...w)<1.1,'6500 K is near white');
let prev=0;for(let s=0.06;s<16;s*=1.1){const c=L.lookup(rows,s),Y=0.2126*c[0]+0.7152*c[1]+0.0722*c[2];assert(Y>prev,'monotonic');prev=Y;
  assert(c.every(Number.isFinite),'finite');}
assert.deepEqual(L.lookup(rows,0),[0,0,0]);assert.deepEqual(L.lookup(rows,0.01),[0,0,0]);
// Rayleigh-Jeans tail: doubling s beyond the table doubles the in-band radiance.
const a=L.lookup(rows,20),b=L.lookup(rows,40);assert(Math.abs(b[1]/a[1]-2)<1e-9,'RJ extrapolation');
// Redder at low s, bluer at high s.
const lo=L.lookup(rows,0.4),hi=L.lookup(rows,4);assert(lo[0]>lo[2]*3&&hi[2]>hi[0],'colour ordering');
console.log('ok    R2 Planck table: luminance '+(maxY*100).toFixed(3)+' %, RGB '+(maxC*100).toFixed(3)+' % vs 0.25 nm quadrature, 0.05 <= g*theta <= 16');
