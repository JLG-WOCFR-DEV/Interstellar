#!/usr/bin/env node
'use strict';
// Trace through the production sky sampler before exposure or tonemapping.
// The trace harness supplies unit white RGBA: Y=1 and T=10,000 K.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness');
const P = require('./physics-reference'), R = require('./radiometry-reference');
const {trace} = require('./trace-runner');
(async () => {
  const o = F.options('stats'), run = await H.start(o);
  try {
    const page = await run.browser.newPage();
    await page.goto(run.url+'/diagnostic');
    const inputs = [[1,0,0], [-1,0,0]].map(direction => ({direction}));
    const weights = [.2126,.7152,.0722], speed = 1/Math.sqrt(8);
    for(const [metric, table, v, doppler] of [
      ['schwarzschild',true,0,true], ['schwarzschild',true,1/9,true], // receding ray has g=1
      ['schwarzschild',false,speed,true],
      ['kerr',true,0,true], ['kerr',true,speed,true], ['kerr',true,speed,false]
    ]){
      const spin = metric === 'kerr' ? .8 : 0;
      const view = {...o.views[0], dist:5, yaw:0, pitch:0, style:'physics', metric, spin,
        doppler, beta:[0,0,v], skyGain:1};
      const {records} = await trace(page,{...o,table},'webgpu',view,inputs,{densityScale:0});
      for(const ray of records){
        assert.equal(ray.status,2,'sky ray must escape');
        const seed = P.launch([0,0,5],ray.direction,spin/2,view.beta);
        const g = doppler ? 1/seed.pt : 1;
        // Planck spectra before and after the shift at 610, 550 and 460 nm.
        const bands = [610,550,460].map(nm => {
          const x = .01438776877/(nm*1e-9*10000);
          return R.observedSpectrum(x,1,g)/R.planck(x,1);
        });
        const sum = P.dot(bands,weights);
        const expected = bands.map(b => g**4*b/sum);
        ray.sky.forEach((val,i) => assert(Math.abs(val/expected[i]-1)<.001,
          metric+' Doppler='+doppler+' sky '+ray.sky+' expected '+expected));
        if(!doppler) assert.deepEqual(ray.sky,[1,1,1]);
        console.log(JSON.stringify({metric,table,v,doppler,direction:ray.direction[0],g,
          luminance:P.dot(ray.sky,weights),blueOverRed:ray.sky[2]/ray.sky[0]}));
      }
    }
  } finally { await run.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
