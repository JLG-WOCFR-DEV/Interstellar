#!/usr/bin/env node
'use strict';
// Decode the shipped WebP with the build tool's CPU decoder and test the V2
// sampler and radiometric scale without a browser or GPU.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {readJs} = require('./build-milkyway');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const generators = html.slice(html.indexOf('const _f32 ='), html.indexOf('function padHalfRows('));
const transfer = html.slice(html.indexOf('const NASA_MW_MEAN_SCALE'), html.indexOf('// Decode once per page'));
const {proceduralMilkyWay, sampleMilkyWay, milkyWayLut} = vm.runInNewContext(
  generators + transfer + '\n({proceduralMilkyWay, sampleMilkyWay, milkyWayLut})', {Math}
);
const {params, codes} = readJs(path.join(root, 'milkyway.js'));
const {width: w, height: h, gamma, max} = params;
const rgba = new Uint8Array(w*h*4);
for(let i=0, j=0; i<codes.length; i+=3, j+=4){
  rgba[j] = codes[i]; rgba[j+1] = codes[i+1]; rgba[j+2] = codes[i+2]; rgba[j+3] = 255;
}
const nasa = {w, h, data: rgba, lut: milkyWayLut(gamma, max)};
const lum = (r, g, b) => .2126*r + .7152*g + .0722*b;
function sample(ra, dec){
  const rgb = new Float32Array(3);
  sampleMilkyWay(nasa, ra, dec, rgb, 0);
  return rgb;
}
const centre = lum(...sample(266.405, -28.936));
const poles = [lum(...sample(192.85948, 27.12825)), lum(...sample(12.85948, -27.12825))];
assert(centre > Math.max(...poles), 'the galactic centre is brighter than both galactic poles');
assert.deepEqual(sample(0, 23), sample(360, 23), 'RA wraps across the seam');
for(const sign of [-1, 1])
  assert.deepEqual(sample(42, sign*90), sample(42, sign*(90-90/h)), 'Dec clamps to the nearest row');

// The solid angle of a plate carrée texel is proportional to cos(Dec) at
// its centre (the omitted row-width factor is constant for a given grid).
function mean(map){
  const {w, h} = map, rgb = new Float32Array(3);
  let weighted = 0, sum = 0;
  for(let y=0; y<h; y++){
    const dec = (0.5-(y+0.5)/h)*180, weight = Math.cos(dec*Math.PI/180);
    for(let x=0; x<w; x++){
      sampleMilkyWay(map, (x+0.5)/w*360, dec, rgb, 0);
      weighted += weight*lum(...rgb);
    }
    sum += weight*w;
  }
  return weighted/sum;
}
const nasaMean = mean(nasa), proceduralMean = mean(proceduralMilkyWay(768, 384));
const ratio = nasaMean/proceduralMean;
assert(Math.abs(ratio - 1) <= 0.25, 'NASA/procedural mean luminance ratio ' + ratio);
console.log('ok    E4: NASA luminance ' + JSON.stringify({centre, poles, nasaMean, proceduralMean, ratio}));
