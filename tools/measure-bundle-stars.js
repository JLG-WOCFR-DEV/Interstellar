#!/usr/bin/env node
'use strict';
// E7: point stars in the Kerr 2x2 bundle render. Compares bundles on/off and
// point stars on/off on kerr-far: frame flux, visible peaks and GPU time.
const F = require('./fixtures'), H = require('./browser-harness');

function stats(frame){
  const {w,h} = frame, rgb = Buffer.from(frame.b64,'base64'), luma = new Float32Array(w*h);
  let sum = 0;
  for(let i=0;i<luma.length;i++){ luma[i] = .2126*rgb[i*3]+.7152*rgb[i*3+1]+.0722*rgb[i*3+2]; sum += luma[i]; }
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
  return {flux:sum, peaks};
}
const median = a => { const s=[...a].sort((x,y)=>x-y); return s[s.length>>1]; };

(async()=>{
  const base = F.options('browser',{...process.env,WIDTH:process.env.WIDTH||'1280',HEIGHT:process.env.HEIGHT||'720',
    QUALITY:process.env.QUALITY||'high',VIEW:'kerr-far'});
  const results = [], frames = {};
  for(const pointStars of [1,0]){
    const options = {...base,pointStars,timestamps:true};
    const run = await H.start(options);
    try {
      const page = await H.openApp(run,options,'webgpu');
      for(const lensing of [true,false]) for(const bundles of [false,true]){
        // Low exposure and no bloom keep the stars below 8-bit saturation.
        await H.prepare(page,options,{...options.views[0],lensing,bundles,expo:.0625,bloomOn:false,
          doppler:false,rayCache:false,style:'physics',jets:false});
        const frame = await H.render(page,8,true);
        frames[[pointStars,lensing,bundles].join()] = Buffer.from(frame.b64,'base64');
        const s = stats(frame);
        const gpu = [];
        for(let k=0;k<3;k++){
          const times = [];
          for(let i=0;i<31;i++){ const r = await H.render(page,1,false,true); if(i>=8) times.push(r.gpuMs); }
          gpu.push(median(times));
        }
        results.push({pointStars,lensing,bundles,...s,gpuMs:gpu.map(x=>+x.toFixed(3)),gpuMedian:+median(gpu).toFixed(3)});
      }
      H.check(page);
      results.hardware = page.testHardware;
    } finally { await run.close(); }
  }
  for(const r of results) console.log(JSON.stringify(r));
  console.log(JSON.stringify(results.hardware));
  // Bundled points should reproduce single-ray points, not the texture sky.
  const diff = (a,b) => { const r = H.imageStats(frames[a],frames[b]); return {rmse:+r.rmse.toFixed(3),max:r.max,hotFrac:+r.hotFrac.toExponential(2)}; };
  results.diffs = {
    bundledPointsVsSinglePoints: diff('1,true,true','1,true,false'),
    bundledTextureVsSingleTexture: diff('0,true,true','0,true,false'),
    bundledPointsVsBundledTexture: diff('1,true,true','0,true,true'),
  };
  console.log(JSON.stringify(results.diffs));
  H.writeReport({...base,results,diffs:results.diffs,hardware:results.hardware});
})().catch(e=>{ console.error(e); process.exitCode=1; });
