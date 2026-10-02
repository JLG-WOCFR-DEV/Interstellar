#!/usr/bin/env node
'use strict';
// Production rAF, real pointer input, queue back pressure and frozen invalidations.
const assert = require('node:assert/strict'), F = require('./fixtures'), H = require('./browser-harness');
(async()=>{
  const o = F.options('browser',{API:'webgl2',WIDTH:'640',HEIGHT:'360'});
  const run = await H.start(o);
  try {
    for(const api of process.env.API?[process.env.API]:['webgl2','webgpu']){
      const page = await H.openApp(run,o,api,false);
      await page.evaluate(()=>{
        window.motionProof = {samples:[],inFlight:0,maxInFlight:0,draws:0};
        const draw = renderer.draw.bind(renderer), wait = renderer.waitForGpu.bind(renderer);
        renderer.draw = state => {
          const p = window.motionProof; p.draws++;
          p.samples.push({samples:state.bundleSamples,steps:state.steps,yaw,pending:p.inFlight});
          if(p.samples.length>1000) p.samples.shift();
          draw(state);
        };
        renderer.waitForGpu = () => {
          const p = window.motionProof; p.inFlight++;p.maxInFlight=Math.max(p.maxInFlight,p.inFlight);
          return wait().finally(()=>p.inFlight--);
        };
        Object.assign(settings,{metric:'kerr',spin:.6,bundles:true,paused:true,cam:'orbit',quality:'medium',speed:1});
        intro=false;vyaw=vpitch=0;applySettings();syncPause();
      });
      await page.waitForFunction(()=>window.motionProof.samples.some(s=>s.samples===4));
      await page.mouse.move(220,160); await page.mouse.down(); await page.mouse.move(280,180,{steps:6});
      await page.waitForFunction(()=>window.motionProof.samples.some(s=>s.samples===1));
      await page.evaluate(()=>{window.motionProof.samples=[];});
      await page.mouse.up();
      await page.waitForFunction(()=>window.motionProof.samples.some(s=>s.samples===2)&&window.motionProof.samples.some(s=>s.samples===4));
      const movement = await page.evaluate(()=>({...window.motionProof,samples:window.motionProof.samples.slice(0,20),q:_q,steps:_steps}));
      assert.equal(movement.q,.7);assert.equal(movement.steps,130);
      assert.equal(movement.maxInFlight,1,'GPU queue must remain bounded');
      assert(movement.samples.every(s=>s.steps===130 && s.pending<=1),'manual geodesic precision remains fixed');
      await page.waitForFunction(()=>sampleCount>256,null,{timeout:30000});
      const frozen = await page.evaluate(()=>({draws:window.motionProof.draws,diskTime,visualTime}));
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(()=>window.motionProof.draws),frozen.draws,'converged pause stops GPU work');
      await page.evaluate(()=>{settings.expo=.125;resetAccum();});
      await page.waitForFunction(draws=>window.motionProof.draws>draws,frozen.draws);
      assert.equal(await page.evaluate(()=>diskTime),frozen.diskTime,'paused edit does not advance the disk');
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>canvas.width===390 && canvas.height===844);
      const resize = await page.evaluate(()=>({scene:renderer.sceneSize,draws:window.motionProof.draws}));
      assert.deepEqual(resize.scene,[273,591]);
      await page.evaluate(()=>{settings.paused=false;syncPause();resetAccum();});
      await page.waitForFunction(t=>diskTime>t,frozen.diskTime);
      const resumed = await page.evaluate(()=>({maxInFlight:window.motionProof.maxInFlight,diskTime,q:_q,steps:_steps}));
      assert.equal(resumed.maxInFlight,1);assert.equal(resumed.steps,130);
      H.check(page);console.log(JSON.stringify({api,movement,resize,resumed}));await page.close();
    }
  } finally {await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
