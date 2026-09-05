#!/usr/bin/env node
'use strict';
const F=require('./fixtures'),H=require('./browser-harness');
function distribution(xs){const a=[...xs].sort((a,b)=>a-b);return {medianMs:a[Math.floor(a.length/2)],p95Ms:a[Math.ceil(a.length*.95)-1],minMs:a[0],maxMs:a[a.length-1]};}
(async()=>{
  const o=F.options('benchmark'),series=F.integer(process.env.SERIES,1,'SERIES',1,10),run=await H.start(o);
  const report={...run.metadata,note:'Synchronous wall-clock frame latency, not FPS. JS includes application state, encoding and submission; completion includes that work plus GPU completion. No capture in timed frames.',results:[]};
  try{
    for(const api of o.apis){const page=await H.openApp(run,o,api);
      for(const view of o.views){await H.prepare(page,o,view);
        const draw=async()=>{await page.evaluate(()=>{window.fixture.index=0;resetAccum();});return H.render(page,1);};
        for(let i=0;i<8;i++)await draw();
        const rows=[];
        for(let s=0;s<series;s++){const js=[],completion=[];
          for(let i=0;i<31;i++){const r=await draw();js.push(r.submitMs);completion.push(r.completionMs);}
          rows.push({jsSubmit:distribution(js),frameCompletion:distribution(completion),raw:{js,completion}});
        }
        const row={name:view.name,...page.testHardware,samplesPerSeries:31,series:rows,
          gpuTimestampMs:null,gpuTimestampReason:'Not enabled by the application device; synchronous queue completion is measured.',
          presentedIntervalMs:null,presentedIntervalReason:'Manual headless stepping has no presentation timing contract.'};
        report.results.push(row);console.log(JSON.stringify({...row,series:rows.map(({raw,...r})=>r)}));
      }
      H.check(page);await page.close();
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
