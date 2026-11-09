#!/usr/bin/env node
'use strict';
// Gesture image quality with and without temporal stabilisation, on the same
// page and the same camera path. Each moving frame is compared with a
// converged reference of the same pose and disk time (4 rays, 16 jittered
// samples). Error measures fidelity, including ghosting; flicker measures the
// frame-to-frame change of that error, the shimmer a viewer sees.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/gesture-stability');
const frames=Number(process.env.FRAMES||12),warmup=Number(process.env.WARMUP||8),refSamples=Number(process.env.REF_SAMPLES||16);
const speeds=(process.env.SPEEDS||'0.15,0.8').split(',').map(Number);
// 'settle': a fast gesture released halfway through the captured frames, so
// the transition to rest (ray-count changes included) is measured too.
const cases=[...speeds.map(rate=>({name:String(rate),rate})),{name:'settle',rate:.8,releaseFrame:warmup+frames/2}];
// Acceptance, fixed before the first run: less shimmer on every cell, and no
// loss of fidelity beyond 2 % (ghosting would show here first).
const limits={flickerRatio:.9,errorRatio:1.02};
function decode(b64){return Uint8Array.from(Buffer.from(b64,'base64'));}
function rms(values){let s=0;for(const v of values)s+=v*v;return Math.sqrt(s/values.length);}
function errorOf(img,ref){const e=new Float32Array(img.length);for(let i=0;i<img.length;i++)e[i]=img[i]-ref[i];return e;}
function measure(images,refs){
  const errors=images.map((img,i)=>errorOf(img,refs[i]));
  const flicker=errors.slice(1).map((e,i)=>{const d=new Float32Array(e.length),p=errors[i];for(let j=0;j<e.length;j++)d[j]=e[j]-p[j];return rms(d);});
  const mean=v=>v.reduce((s,x)=>s+x,0)/v.length;
  return {error:mean(errors.map(rms)),flicker:mean(flicker)};
}
async function main(){
  const o=F.options('browser',{API:process.env.API,WIDTH:process.env.WIDTH||'640',HEIGHT:process.env.HEIGHT||'360',QUALITY:process.env.QUALITY||'medium',SAMPLES:'1'});
  const view={...F.catalog.find(v=>v.name==='kerr-far'),pitch:.06,time:6,expo:.25,vig:true,doppler:false,bundles:true,speed:1,paused:false,dt:1/30};
  const report={status:'running',purpose:'Gesture stabilisation: fidelity and shimmer against converged references; no timing',limits,frames,warmup,refSamples,speeds,cases,cells:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');write();
  for(const api of o.apis){
    const run=await H.start({...o,views:[view]});
    try{
      const page=await H.openApp(run,o,api);
      report.hardware=page.testHardware;
      for(const c of cases){
        const rate=c.rate,release=c.releaseFrame;
        const moving={...view,accumulationMode:'production',diskAnimated:true,
          ...(release?{cameraSegments:[{duration:release*view.dt,yawRate:rate},{duration:1e6,yawRate:0}]}:{cameraYawRate:rate})};
        const variants={};
        for(const stabilize of [false,true]){
          await page.evaluate(s=>{temporalStabilization=s;},stabilize);
          await H.prepare(page,o,moving);
          await H.render(page,warmup);
          const images=[],states=[];
          for(let i=0;i<frames;i++){const r=await H.render(page,1,true);images.push(decode(r.b64));states.push({diskTime:r.state.diskTime,camPos:r.state.camPos,stabilize:r.state.stabilize});}
          H.check(page);variants[stabilize?'on':'off']={images,states};
          assert(release||states.every(st=>st.stabilize===stabilize),'stabilisation applied as requested');
        }
        // The path is deterministic, so both variants share the same poses.
        const fixtureYaw=i=>view.yaw+Math.min(warmup+i,release??Infinity)*view.dt*rate;
        for(let i=0;i<frames;i++)assert.deepEqual(variants.on.states[i].camPos,variants.off.states[i].camPos,'shared camera path');
        const refs=[];
        for(let i=0;i<frames;i++){
          const diskTime=variants.on.states[i].diskTime;
          assert.equal(diskTime,variants.off.states[i].diskTime,'shared disk clock');
          await H.prepare(page,o,{...view,yaw:fixtureYaw(i),cameraYawRate:0,diskAnimated:false,time:diskTime,accumulationMode:'average',forcedBundleSamples:4});
          const r=await H.render(page,refSamples,true);refs.push(decode(r.b64));
          const d=r.state.camPos.map((x,j)=>x-variants.on.states[i].camPos[j]);assert(Math.hypot(...d)<1e-4,'reference pose matches the moving frame');
        }
        H.check(page);
        const off=measure(variants.off.images,refs),on=measure(variants.on.images,refs);
        const cell={api,case:c.name,rate,off,on,flickerRatio:on.flicker/off.flicker,errorRatio:on.error/off.error};
        cell.passed=cell.flickerRatio<=limits.flickerRatio&&cell.errorRatio<=limits.errorRatio;
        report.cells.push(cell);write();console.log(JSON.stringify(cell));
        for(const [k,v] of Object.entries(variants))fs.writeFileSync(path.join(out,`${api}-${c.name}-${k}.ppm`),Buffer.concat([Buffer.from(`P6 ${o.width} ${o.height} 255\n`),Buffer.from(v.images.at(-1))]));
        fs.writeFileSync(path.join(out,`${api}-${c.name}-ref.ppm`),Buffer.concat([Buffer.from(`P6 ${o.width} ${o.height} 255\n`),Buffer.from(refs.at(-1))]));
      }
    }finally{await run.close();}
  }
  report.status=report.cells.every(c=>c.passed)?'passed':'failed';write();
  console.log(JSON.stringify({status:report.status,report:path.join(out,'report.json')}));
  if(report.status!=='passed')process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
