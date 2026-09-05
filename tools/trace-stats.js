#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),R=require('./trace-runner'),A=require('./trace-analysis');
(async()=>{
  const o=F.options('stats'),W=F.integer(process.env.GRID_WIDTH,64,'GRID_WIDTH',1,128),height=F.integer(process.env.GRID_HEIGHT,36,'GRID_HEIGHT',1,128);
  const run=await H.start(o),report={...run.metadata,grid:[W,height],sky:'unit white diagnostic texture',sampleCount:1,jitter:[0,0],results:[],controls:[]};
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    for(const api of o.apis){
      for(const view of o.views){
        const inputs=R.rays({...o,views:[view]},W,height),r=await R.trace(page,o,api,view,inputs),stats=A.summarize(r.records);
        const alt=await R.trace(page,{...o,table:!o.table},api,view,inputs);
        const row={name:view.name,api,hardware:r.hardware,software:r.software,...stats,tableVsNumerical:A.linearError(o.table?r.records:alt.records,o.table?alt.records:r.records,W)};
        report.results.push({...row,records:r.records});console.log(JSON.stringify(row));
        assert.equal(stats.counts.invalid,0,'invalid rays '+view.name);
        const rate=stats.status.unresolved;
        if(view.metric==='schwarzschild')assert.equal(rate,0,'Sch unresolved');
        else assert(rate<(view.name==='kerr-far'?.01:view.name==='kerr-near'?.05:.75),'unresolved guard '+view.name);
      }
      const view=F.catalog.find(v=>v.name==='kerr-far'),inputs=R.rays({...o,views:[view]},2,2);
      for(const [variant,status] of [[{budget:0},0],[{invalid:true},4]]){
        const r=await R.trace(page,o,api,view,inputs,variant),stats=A.summarize(r.records);
        assert.equal(stats.counts[status===0?'unresolved':'invalid'],inputs.length,'forced status control');report.controls.push({api,variant,...stats});
      }
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
