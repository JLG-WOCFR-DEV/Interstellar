#!/usr/bin/env node
'use strict';
// Functional native-rAF probe. No timing acceptance or presentation-latency claim.
const assert=require('node:assert/strict'),F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
  const o=F.options('browser',{WIDTH:'640',HEIGHT:'360',SAMPLES:'1'}),run=await H.start(o);
  const report={...run.metadata,purpose:'native rAF and actual pointer transition; instrumented CPU event/draw observations only',runs:[]};
  try{
    for(const api of o.apis){
      const page=await H.openApp(run,o,api,false);
      await page.evaluate(()=>{
        Object.assign(settings,{quality:'medium',metric:'kerr',spin:.6,style:'cinema',speed:1,paused:false,bundles:true,cam:'orbit',compare:false});
        intro=false;yaw=.28;pitch=.06;dist=17.5;vyaw=vpitch=0;dragging=false;lastInteract=-1e9;detailRestT=-1e9;
        applySettings();resetAccum();
        window.nativeProbe={frames:[],inputs:[]};const draw=renderer.draw.bind(renderer);
        renderer.draw=state=>{const row={at:performance.now(),camera:Array.from(state.camPos),time:state.diskTime,rays:state.bundleSamples,history:state.historyWeight,sample:state.sampleCount,jitter:[state.jx,state.jy]};draw(state);row.submitted=performance.now();if(nativeProbe.frames.length<512)nativeProbe.frames.push(row);};
        for(const type of ['pointerdown','pointermove','pointerup'])window.addEventListener(type,e=>{
          if(type!=='pointermove'||e.buttons)nativeProbe.inputs.push({type,at:performance.now(),gpuPending,buttons:e.buttons});
        },true);
      });
      await page.waitForFunction(()=>nativeProbe.frames.length>=10,null,{timeout:20000});
      const rest=await page.evaluate(()=>nativeProbe.frames.slice());
      assert(rest.some(f=>f.rays===4),'native rest must reach four rays');assert(rest.at(-1).time>rest[0].time,'native disk animation');
      const lastRest=rest.at(-1);await page.mouse.move(320,210);await page.mouse.down();
      await page.mouse.move(365,215,{steps:4});
      await page.waitForFunction(()=>nativeProbe.frames.some(f=>f.rays===1&&Math.abs(f.camera[0]-Math.sin(.28)*17.5*Math.cos(.06))>.01),null,{timeout:20000});
      await page.mouse.up();
      // End the fixture's drag without a long inertial coast. Inertia has its
      // own application tests; this probe isolates the native detail transition.
      await page.evaluate(()=>{vyaw=vpitch=0;lastInteract=-1e9;});
      await page.waitForFunction(()=>{const p=nativeProbe;const release=p.inputs.find(e=>e.type==='pointerup');return release&&p.frames.some(f=>f.at>release.at+200&&f.rays===4);},null,{timeout:20000});
      const probe=await page.evaluate(()=>nativeProbe),move=probe.inputs.find(e=>e.type==='pointermove'&&e.buttons),release=probe.inputs.find(e=>e.type==='pointerup');
      assert(move&&release);const changed=probe.frames.find(f=>f.at>=move.at&&Math.hypot(...f.camera.map((x,i)=>x-lastRest.camera[i]))>1e-4);
      assert(changed,'actual input must change rendered camera');assert.equal(changed.rays,1);
      assert(probe.frames.some(f=>f.at>release.at&&f.rays===2),'native intermediate two-ray detail');
      const row={api,hardware:page.testHardware,eventToChangedDrawCpuMs:changed.at-move.at,interpretation:'CPU event to start of first changed draw; neither GPU completion nor screen presentation',...probe};
      report.runs.push(row);H.check(page);await page.close();
      console.log(JSON.stringify({api,status:'passed',frames:probe.frames.length,rays:[...new Set(probe.frames.map(f=>f.rays))],eventToChangedDrawCpuMs:row.eventToChangedDrawCpuMs}));
    }
    report.status='passed';H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
