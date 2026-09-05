#!/usr/bin/env node
'use strict';
// Ordinary requestAnimationFrame remains active: this is the interactive smoke test.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
  const o=F.options('browser'),run=await H.start(o),report={...run.metadata,timing:'interactive, at least 18 accumulated samples; effective steps may increase at rest',results:[]};
  try{
    for(const api of o.apis){const page=await H.openApp(run,o,api,false);
      for(const view of o.views){
        await page.evaluate(({v,steps})=>{
          Object.assign(settings,v,{cam:'orbit',speed:0,sky:v.skyGain,hdrMode:v.hdr});yaw=v.yaw;pitch=v.pitch;dist=v.dist;vyaw=vpitch=0;diskTime=v.time;autoQuality=false;_steps=steps;applySettings();resetAccum();
        },{v:view,steps:o.steps});
        await page.waitForFunction(()=>sampleCount>=18,null,{timeout:90000});
        const info=await page.evaluate(()=>({samples:sampleCount,lost:renderer.contextLost()}));assert.equal(info.lost,false);
        report.results.push({name:view.name,...page.testHardware,...info});console.log(JSON.stringify(report.results.at(-1)));
        if(process.env.OUTPUT_DIR){fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});await page.locator('#c').screenshot({path:path.join(process.env.OUTPUT_DIR,api+'-'+view.name+'.png')});}
      }
      await page.evaluate(()=>setCameraMode('cinematic'));
      await page.waitForFunction(()=>yaw>cinematicYaw0+.03,null,{timeout:15000});
      assert.equal(await page.evaluate(()=>renderer.contextLost()),false);
      await page.locator('#c').dispatchEvent('wheel',{deltaY:1});
      assert.equal(await page.evaluate(()=>settings.cam),'orbit','wheel exits cinematic');
      H.check(page);await page.close();
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
