#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),F=require('./fixtures'),H=require('./browser-harness');
// Actual render-graph regression: summing overlapping Metal pass intervals
// produced 8–100 ms "GPU frames" inside 3–16 ms completed browser frames.
(async()=>{
  const o=F.options('browser',{WIDTH:'640',HEIGHT:'360',SAMPLES:'1'});o.timestamps=true;o.isolatedTiming=true;
  const run=await H.start(o),report={...run.metadata,checks:[]};
  try{
    for(const api of o.apis){
      const page=await H.openApp(run,o,api);
      assert.equal(page.testHardware.timing.crossOriginIsolated,true,'high-resolution timing context');
      if(api==='webgpu')assert(await page.evaluate(()=>window.testGPU.features.has('timestamp-query')),'GPU timestamp support');
      for(const name of ['schwarzschild-far','kerr-far']){
        await H.prepare(page,o,F.catalog.find(v=>v.name===name));
        for(let i=0;i<4;i++)await H.render(page,1,false,true);
        for(let i=0;i<8;i++){
          const r=await H.render(page,1,false,true);
          assert(Number.isFinite(r.completionMs)&&r.completionMs>=r.submitMs);
          if(api==='webgpu')assert(Number.isFinite(r.gpuMs)&&r.gpuMs>0,'GPU envelope available');
          if(r.gpuMs!==null)assert(r.gpuMs<=r.completionMs+1,'GPU frame cannot exceed wall-clock completion');
          report.checks.push({api,view:name,completionMs:r.completionMs,gpuMs:r.gpuMs});
        }
      }
      H.check(page);await page.close();
    }
    report.status='passed';H.writeReport(report);console.log(JSON.stringify({status:report.status,checks:report.checks.length}));
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
