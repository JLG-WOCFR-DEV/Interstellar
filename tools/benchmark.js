#!/usr/bin/env node
'use strict';
const F=require('./fixtures'),H=require('./browser-harness');
function distribution(xs){const a=[...xs].sort((a,b)=>a-b);return {medianMs:a[Math.floor(a.length/2)],p95Ms:a[Math.ceil(a.length*.95)-1],minMs:a[0],maxMs:a[a.length-1]};}
(async()=>{
  const o={...F.options('benchmark'),timestamps:true,waitForPipelines:true},series=F.integer(process.env.SERIES,1,'SERIES',1,10),run=await H.start(o);
  const moving=process.env.MOTION==='1';
  const report={...run.metadata,moving,note:'Synchronous wall-clock frame latency, not FPS. JS includes application state, encoding and submission; completion includes that work plus GPU completion. No capture in timed frames.',results:[]};
  try{
    for(const api of o.apis){const page=await H.openApp(run,o,api);
      for(const view of o.views){
        await H.prepare(page,o,{...view,animated:moving,speed:0,rayCache:false});
        await page.evaluate(()=>{settings.rayCache=false;});
        const draw=async()=>{
          await page.evaluate(moving=>{
            const f=window.fixture;
            if(moving) lastInteract=(f.index+1)*f.v.dt*1000;
            else f.index=0;
            resetAccum();
          },moving);
          return H.render(page,1,false,true);
        };
        // The first draw can request a metric-specific pipeline. Finish its
        // compilation before collecting samples on the steady-state renderer.
        await draw();
        await page.evaluate(()=>Promise.allSettled(window.fixturePipelines));
        for(let i=0;i<8;i++)await draw();
        const rows=[];
        for(let s=0;s<series;s++){const js=[],completion=[],gpu=[],trace=[];let gpuReason=null;
          for(let i=0;i<31;i++){
            const r=await draw();
            js.push(r.submitMs);completion.push(r.completionMs);
            if(r.gpuMs!==null)gpu.push(r.gpuMs);else gpuReason=r.gpuReason;
            if(r.firstPassGpuMs!==null)trace.push(r.firstPassGpuMs);
          }
          rows.push({jsSubmit:distribution(js),frameCompletion:distribution(completion),
            gpuTimestamp:gpu.length?distribution(gpu):null,traceTimestamp:trace.length?distribution(trace):null,
            gpuSamples:gpu.length,gpuUnavailableReason:gpuReason,raw:{js,completion,gpu,trace}});
        }
        const row={name:view.name,...page.testHardware,samplesPerSeries:31,series:rows,
          gpuTimestampScope:'Sum of render pass GPU durations; gaps and copies excluded',
          presentedIntervalMs:null,presentedIntervalReason:'Manual headless stepping has no presentation timing contract.'};
        report.results.push(row);console.log(JSON.stringify({...row,series:rows.map(({raw,...r})=>r)}));
      }
      H.check(page);await page.close();
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
