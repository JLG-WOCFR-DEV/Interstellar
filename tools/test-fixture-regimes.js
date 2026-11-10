#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const F=require('./fixtures'),H=require(process.env.HARNESS_PATH?path.resolve(process.env.HARNESS_PATH):'./browser-harness');
(async()=>{
  const o=F.options('browser',{WIDTH:'480',HEIGHT:'270',SAMPLES:'1'});
  const run=await H.start(o),report={...run.metadata,checks:[],purpose:'fixture behavior, not performance acceptance'};
  const base={...F.catalog.find(v=>v.name==='kerr-far'),bundles:true,expo:.25,dt:1/60};
  const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  async function frames(page,n){const all=[];for(let i=0;i<n;i++)all.push((await H.render(page,1)).state);return all;}
  try{
    for(const api of o.apis){
      const page=await H.openApp(run,o,api);
      await H.prepare(page,o,{...base,diskAnimated:true,cameraYawRate:0,accumulationMode:'production'});
      const rest=await frames(page,8);
      assert(rest[7].diskTime>rest[0].diskTime,'animated disk must advance with fixed camera');
      assert.equal(distance(rest[7].camPos,rest[0].camPos),0,'rest camera must stay fixed');
      assert(rest.every(r=>r.bundleSamples===4),'native rest uses four rays');
      assert(rest[7].historyWeight>0&&rest[7].historyWeight<.8,'keep animated production accumulation');
      assert(rest.slice(1).some(r=>r.jx!==0||r.jy!==0),'rest phases must rotate');
      report.checks.push({api,case:'animated-rest',rays:rest[7].bundleSamples,timeDelta:rest[7].diskTime-rest[0].diskTime,historyWeight:rest[7].historyWeight});
      await H.prepare(page,o,{...base,diskAnimated:false,cameraYawRate:.15,accumulationMode:'production'});
      const moving=await frames(page,8);
      assert.equal(moving[7].diskTime,moving[0].diskTime,'fixed disk independent of camera');
      assert(distance(moving[7].camPos,moving[0].camPos)>1e-3,'actual camera rotation, not only dragging flag');
      assert(moving.every(r=>r.bundleSamples===1&&r.sampleCount===1),'native gesture uses one ray and resets history');
      report.checks.push({api,case:'rotation-fixed-disk',cameraDistance:distance(moving[7].camPos,moving[0].camPos)});
      await H.prepare(page,o,{...base,diskAnimated:true,accumulationMode:'production',cameraSegments:[{duration:.1,yawRate:0},{duration:.1,yawRate:.15},{duration:.5,yawRate:0}]});
      const mixed=await frames(page,40),rays=[...new Set(mixed.map(r=>r.bundleSamples))];
      assert.deepEqual([...rays].sort(),[1,2,4],'real 1/2/4 transition');
      assert.equal(mixed[0].bundleSamples,4);assert.equal(mixed[6].bundleSamples,1);assert.equal(mixed[39].bundleSamples,4);
      assert(distance(mixed[13].camPos,mixed[39].camPos)<1e-6,'camera must not jump back when rotation stops');
      report.checks.push({api,case:'rest-gesture-rest',rays,movingFrames:mixed.filter(r=>r.bundleSamples===1).length});
      await H.prepare(page,o,{...base,diskAnimated:false,cameraYawRate:0,forcedBundleSamples:2,accumulationMode:'reset'});
      const controlled=await frames(page,2);assert(controlled.every(r=>r.bundleSamples===2&&r.sampleCount===1));
      await H.prepare(page,o,base);const legacy=await frames(page,3);assert.equal(legacy[2].sampleCount,3);assert(Math.abs(legacy[2].historyWeight-2/3)<1e-12);
      report.checks.push({api,case:'controlled-rays-and-legacy',pass:true});
      H.check(page);await page.close();
    }
    report.status='passed';H.writeReport(report);console.log(JSON.stringify({status:'passed',checks:report.checks}));
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
