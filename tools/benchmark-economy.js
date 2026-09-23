#!/usr/bin/env node
'use strict';
// Compare unchanged-quality images, then measure the raw Economy render cost.
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const median = xs => xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];

async function measure(baseline, quality, width, height){
  const o = F.options('benchmark',{...process.env,BASELINE:baseline || '',QUALITY:quality,WIDTH:String(width),HEIGHT:String(height),VIEW:'schwarzschild-far,kerr-far'});
  const run = await H.start(o), rows = [];
  try {
    for(const api of o.apis){
      const page = await H.openApp(run,o,api);
      for(const view of o.views){
        await H.prepare(page,o,view);
        // Manual harness measures raw completion latency, without frame pacing.
        if(!baseline) await page.evaluate(() => { calibrating = true; });
        await H.render(page,4);
        const times = [];
        for(let i=0;i<11;i++) times.push((await H.render(page,1)).completionMs);
        await H.prepare(page,o,view);
        const image = await H.render(page,8,true);
        rows.push({api,view:view.name,quality,hardware:page.testHardware,medianMs:median(times),times,image:Buffer.from(image.b64,'base64')});
      }
      H.check(page); await page.close();
    }
    return {metadata:run.metadata,rows};
  } finally { await run.close(); }
}

(async()=>{
  const baseline = process.env.BASELINE || 'ba163ea90a5aafbae32d4cc1ac595e19e78cdf2e';
  const before = await measure(baseline,'medium',640,360);
  const after = await measure(null,'medium',640,360);
  const parity = after.rows.map((row,i)=>{
    const stats = H.imageStats(row.image,before.rows[i].image);
    assert(stats.mean > 1,'blank capture');
    assert(stats.rmse <= 0.1 && stats.max <= 1,'unchanged-quality image regression: '+JSON.stringify(stats));
    return {api:row.api,view:row.view,...stats,beforeMs:before.rows[i].medianMs,afterMs:row.medianMs};
  });
  const standard = await measure(null,'medium',1280,720);
  const economy = await measure(null,'economy',1280,720);
  const rows = economy.rows.map((row,i)=>({api:row.api,view:row.view,hardware:row.hardware,standardMs:standard.rows[i].medianMs,economyMs:row.medianMs,ratio:standard.rows[i].medianMs/row.medianMs}));
  const report = {metadata:economy.metadata,note:'Headless raw completion latency including CPU submission and GPU completion, not presented FPS or a low-end device guarantee. Economy normally caps at 30 fps; pacing is bypassed for this measurement.',parity,rows};
  H.writeReport(report);
  console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
