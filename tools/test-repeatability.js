#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
  const o=F.options('repeat'),run=await H.start(o),report={...run.metadata,results:[]};
  try{
    for(const api of o.apis){
      const page=await H.openApp(run,o,api);
      for(const view of o.views){
        await H.prepare(page,o,view);const a=await H.render(page,o.samples,true);
        await H.prepare(page,o,view);const b=await H.render(page,o.samples,true);
        const s=H.imageStats(Buffer.from(a.b64,'base64'),Buffer.from(b.b64,'base64'));
        assert(s.mean>1,'black capture');assert(s.rmse<=.1&&s.max<=1,'repeatability '+api+' '+view.name+': '+JSON.stringify(s));
        assert.deepEqual(a.state,b.state,'draw states differ');assert.equal(a.state.steps,o.steps);
        const cam=F.camera(view,view.time+(view.animated?(o.samples-1)*view.dt:0));
        for(const [key,expected] of [['camPos',cam.pos],['camRot',cam.rot]]) expected.forEach((n,i)=>assert(Math.abs(a.state[key][i]-n)<2e-6,'shared camera mismatch'));
        assert.equal(a.state.expo,view.expo);assert.equal(a.state.sampleCount,view.animated?1:o.samples);
        if(view.animated){assert(a.state.diskTime>view.time);assert(Math.abs(a.state.camPos[0]-F.camera(view).pos[0])>.01,'animation camera did not advance');}
        const row={name:view.name,...page.testHardware,...s,state:a.state};report.results.push(row);
        console.log(JSON.stringify({api,name:view.name,rmse:s.rmse,max:s.max}));
      }
      H.check(page);await page.close();
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
