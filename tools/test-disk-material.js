#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict'), {bake,fromHtml} = require('./disk-material');
const {execFileSync} = require('node:child_process');
const start = performance.now(), levels = bake(), elapsed = performance.now()-start;
assert.equal(bake(),levels,'material is built once and reused');
assert.equal(levels[0].w,1024);assert.equal(levels[0].h,256);
assert.equal(levels.at(-1).w,1);assert.equal(levels.at(-1).h,1);
let bytes = 0;
for(const lv of levels){
  assert.equal(lv.data.length,lv.w*lv.h*4);bytes+=lv.data.length;
}
// The surface-only change must leave all optical-depth texels and their mips
// identical to the published reference, not merely close in mean density.
const reference = fromHtml(execFileSync('git',['show','aaf56ab:index.html'],{encoding:'utf8',maxBuffer:20000000}))();
for(const [level,lv] of levels.entries())for(let i=0;i<lv.data.length;i++)
  if(i%4!==3)assert.equal(lv.data[i],reference[level].data[i],'optical-depth texel changed');
let surfaceSum=0,surfaceSq=0;
for(let i=3;i<levels[0].data.length;i+=4){const a=levels[0].data[i];surfaceSum+=a;surfaceSq+=a*a;}
const pixels=levels[0].w*levels[0].h,mean=surfaceSum/pixels,sd=Math.sqrt(surfaceSq/pixels-mean*mean);
assert(sd>20 && sd<60,'surface contains bounded visible texture');
assert(Math.abs(levels.at(-1).data[3]-mean)<3,'mips preserve mean surface emission');
// Both seam neighbours represent the same smooth periodic field; small local
// differences are expected because texels sit on either side of the seam.
const lv = levels[0];let seam = 0, interior = 0;
for(let y=0;y<lv.h;y++) for(let c=0;c<4;c++){
  const first = lv.data[(y*lv.w)*4+c],last = lv.data[(y*lv.w+lv.w-1)*4+c];
  seam+=Math.abs(first-last);
  interior+=Math.abs(first-lv.data[(y*lv.w+1)*4+c]);
}
assert(seam/(lv.h*4)<12,'periodic edge has no material discontinuity');
assert(seam<interior*2,'edge variation stays within local texture variation');
console.log(JSON.stringify({levels:levels.length,bytes,bakeMs:elapsed,seamMean:seam/(lv.h*4),surface:{mean,sd}}));
