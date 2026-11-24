#!/usr/bin/env node
'use strict';
// Exercise the live RAF loop. For the historical comparison use BASELINE and
// MEASURE_ONLY=1. HEADFUL=0 avoids occlusion throttling in nested desktops.
const assert=require('node:assert/strict'),fs=require('node:fs');
const F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
  const o=F.options('benchmark'),run=await H.start(o);
  try{
    const page=await H.openApp(run,o,'webgpu');
    await page.evaluate(()=>{
      Object.assign(settings,{quality:'auto',metric:'kerr',spin:.6,rayCache:false,speed:1,expo:.0625,expoAuto:false});
      applySettings();
      if(typeof qualityPilot==='undefined' && isSoftwareGPU){
        _q=.4;_steps=36;resizeRenderer();
      }
      const dimensions=[];
      let draws=0, moving=true, pendingCapture=null;
      const draw=renderer.draw, resize=renderer.resize;
      renderer.draw=state=>{
        draws++;
        const result=draw(state);
        if(pendingCapture){
          const copy=document.createElement('canvas');
          copy.width=canvas.width;copy.height=canvas.height;
          copy.getContext('2d').drawImage(canvas,0,0);
          pendingCapture(copy.toDataURL().split(',')[1]);
          pendingCapture=null;
        }
        return result;
      };
      renderer.resize=(...args)=>{resize(...args);dimensions.push(renderer.sceneSize);};
      function drag(now){
        if(!moving) return;
        yaw+=.003;
        lastInteract=now;
        requestAnimationFrame(drag);
      }
      window.requestAnimationFrame=window.fixtureRaf;
      lastFrameT=performance.now();
      requestAnimationFrame(drag);
      requestAnimationFrame(frame);
      window.qualityRun={
        count:()=>draws,
        capture:()=>new Promise(resolve=>{pendingCapture=resolve;}),
        stop(){moving=false;settings.rayCache=true;dimensions.length=0;},
        stats:()=>({draws,dimensions,size:renderer.sceneSize,scale:_q,steps:_steps,
          timer:typeof qualityPilot==='undefined'?null:qualityPilot.stats,
          profile:Object.keys(localStorage).filter(k=>k.startsWith('gargantua_auto_v1:')).map(k=>JSON.parse(localStorage[k])),
          cache:renderer.cacheInfo(),lost:renderer.contextLost()})
      };
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'h',code:'KeyH',bubbles:true}));
    });
    async function capture(tag){
      if(!process.env.OUTPUT_DIR) return;
      const png=await page.evaluate(()=>qualityRun.capture());
      fs.writeFileSync(process.env.OUTPUT_DIR+'-'+tag+'.png',Buffer.from(png,'base64'));
    }
    await page.waitForTimeout(Number(process.env.WARMUP_MS||12000));
    const before=await page.evaluate(()=>({draws:qualityRun.count(),now:performance.now()}));
    await page.waitForTimeout(5000);
    const moving=await page.evaluate(()=>({...qualityRun.stats(),now:performance.now()}));
    moving.fps=(moving.draws-before.draws)*1000/(moving.now-before.now);
    console.log(JSON.stringify({adapter:page.testHardware.adapter,moving}));
    await capture('moving');
    await page.evaluate(()=>qualityRun.stop());
    await page.waitForTimeout(Number(process.env.REST_MS||60000));
    const rest=await page.evaluate(()=>qualityRun.stats());
    console.log(JSON.stringify({rest}));
    await capture('rest');
    H.check(page);
    H.writeReport({...run.metadata,hardware:page.testHardware,moving,rest});
    if(process.env.MEASURE_ONLY!=='1'){
      assert(!moving.lost&&!rest.lost,'GPU device survives');
      assert(moving.fps>=30,'motion remains at 30 FPS');
      assert(rest.dimensions.length<=1,'at most one resting resize');
      assert.equal(moving.profile.length,1,'adapter calibration persisted');
    }
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
