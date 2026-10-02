#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict'), {bake} = require('./disk-material');
const start = performance.now(), levels = bake(), elapsed = performance.now()-start;
assert.equal(bake(),levels,'material is built once and reused');
assert.equal(levels[0].w,1024);assert.equal(levels[0].h,256);
assert.equal(levels.at(-1).w,1);assert.equal(levels.at(-1).h,1);
let bytes = 0;
for(const lv of levels){
  assert.equal(lv.data.length,lv.w*lv.h*4);bytes+=lv.data.length;
  for(let i=3;i<lv.data.length;i+=4) assert.equal(lv.data[i],255);
}
// Both seam neighbours represent the same smooth periodic field; small local
// differences are expected because texels sit on either side of the seam.
const lv = levels[0];let seam = 0, interior = 0;
for(let y=0;y<lv.h;y++) for(let c=0;c<3;c++){
  const first = lv.data[(y*lv.w)*4+c],last = lv.data[(y*lv.w+lv.w-1)*4+c];
  seam+=Math.abs(first-last);
  interior+=Math.abs(first-lv.data[(y*lv.w+1)*4+c]);
}
assert(seam/(lv.h*3)<12,'periodic edge has no material discontinuity');
assert(seam<interior*2,'edge variation stays within local texture variation');
console.log(JSON.stringify({levels:levels.length,bytes,bakeMs:elapsed,seamMean:seam/(lv.h*3)}));
