#!/usr/bin/env node
'use strict';
// K5: status counts even when artistic radiance is non-finite. Not a radiometric oracle.
const F=require('./fixtures'),H=require('./browser-harness'),R=require('./trace-runner');
const names=['unresolved','captured','escaped','absorbed','invalid'];
(async()=>{
  const o=F.options('stats'),W=F.integer(process.env.GRID_WIDTH,64,'GRID_WIDTH',1,128),height=F.integer(process.env.GRID_HEIGHT,36,'GRID_HEIGHT',1,128);
  const run=await H.start(o),out={schema:'interstellar-k5-status-1',grid:[W,height],quality:o.quality,steps:o.steps,results:[]};
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    for(const api of o.apis){
      for(const view of o.views){
        const inputs=R.rays({...o,views:[view]},W,height),r=await R.trace(page,o,api,view,inputs);
        const counts=Object.fromEntries(names.map(n=>[n,0]));let nan=0,attempts=0;
        for(const rec of r.records){
          counts[names[rec.status]]++;
          attempts+=rec.attempts;
          if(!rec.linear.every(Number.isFinite)) nan++;
        }
        const row={name:view.name,api,hardware:r.hardware,software:r.software,samples:r.records.length,counts,nanRadiance:nan,meanAttempts:attempts/r.records.length};
        out.results.push(row);console.log(JSON.stringify(row));
      }
    }
    H.writeReport(out);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
