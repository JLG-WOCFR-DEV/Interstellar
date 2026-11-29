#!/usr/bin/env node
'use strict';
// Cold Worker generation, IndexedDB reuse, and visible peaks in a fixed sky field.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness');

function countPeaks(frame){
  const {w,h} = frame, rgb = Buffer.from(frame.b64,'base64'), luma = new Float32Array(w*h);
  for(let i=0;i<luma.length;i++) luma[i] = .2126*rgb[i*3]+.7152*rgb[i*3+1]+.0722*rgb[i*3+2];
  let peaks = 0;
  for(let y=4;y<h-4;y++) for(let x=4;x<w-4;x++){
    const i = y*w+x;
    let neighbour = -Infinity, background = 0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
      if(!dx && !dy) continue;
      neighbour = Math.max(neighbour,luma[i+dy*w+dx]);
      background += luma[i+4*(dy*w+dx)];
    }
    if(luma[i]>neighbour && luma[i]-background/8>10) peaks++;
  }
  return peaks;
}

(async()=>{
  const options = F.options('browser',{...process.env,WIDTH:'1280',HEIGHT:'720',QUALITY:'high',VIEW:'schwarzschild-far'});
  const run = await H.start(options), results = [];
  try {
    // Observe the complete loader promise (including the cache write). Boot and
    // the first frame precede this interval. Pin the shipped hardware sky size.
    const html = H.source(options,'index.html').replace('async function loadRendererAssets(', `
      async function loadRendererAssets(...args){
        const start = performance.now();
        await measuredLoad(...args);
        window.assetMs = performance.now()-start;
      }
      async function measuredLoad(`).replace('settings.skyRes ??= renderer.defaultSkyRes;', 'settings.skyRes = 2048;');
    for(let i=0;i<3;i++){
      const context = await run.browser.newContext({viewport:{width:options.width,height:options.height}});
      await context.route(run.url+'/?*',route=>route.fulfill({contentType:'text/html',body:html}));
      await context.addInitScript(()=>{
        window.workerMs = {};
        window.Worker = class extends Worker {
          postMessage(request){
            const start = performance.now();
            this.addEventListener('message',e=>{ workerMs[e.data.kind] = performance.now()-start; });
            super.postMessage(request);
          }
        };
      });
      for(const warm of [false,true]){
        const page = await H.openApp(run,options,'webgpu',true,true,context);
        await page.waitForFunction(()=>window.assetMs>0,null,{polling:100});
        const timing = await page.evaluate(()=>({assetMs,workerMs,resolution:settings.skyRes}));
        assert.equal(timing.resolution,2048);
        assert.equal(Object.hasOwn(timing.workerMs,'point'),!warm);
        const row = {warm,...timing};
        if(!warm && i===0){
          await H.prepare(page,options,{...options.views[0],lensing:false,expo:.0625,bloomOn:false,
            doppler:false,rayCache:false,style:'physics',fov:46});
          await page.evaluate(()=>{
            const draw = window.originalDraw;
            window.originalDraw = state=>draw({...state,camPos:[0,0,17],camRot:[-1,0,0,0,1,0,0,0,-1],skyGain:1,useCache:false});
          });
          row.visiblePeaks = countPeaks(await H.render(page,8,true));
          row.hardware = page.testHardware;
        }
        H.check(page);
        results.push(row);
        await page.close();
      }
      await context.close();
    }
    console.log(JSON.stringify(results));
    H.writeReport({...run.metadata,results});
  } finally { await run.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
