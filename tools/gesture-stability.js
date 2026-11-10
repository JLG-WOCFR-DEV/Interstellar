#!/usr/bin/env node
'use strict';
// Gesture image quality with and without temporal stabilisation, on the same
// page and the same camera path. Each moving frame is compared with a
// converged reference of the same pose and disk time (4 rays, 16 jittered
// samples). Error measures fidelity, including ghosting; flicker measures the
// frame-to-frame change of that error, the shimmer a viewer sees.
//
// Matrix (AM1): views x gestures x APIs. VIEWS=... and GESTURES=... restrict
// it (comma lists of the names below) to minimise a failing cell.
// Yaw gestures use the harness camera path. Pitch, zoom and paused drag drive
// the page globals themselves before each single-frame render: the frozen
// harness leaves yaw fixed and `dragging` untouched when a view has no
// cameraYawRate and is not animated.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/gesture-stability');
const frames=Number(process.env.FRAMES||12),warmup=Number(process.env.WARMUP||8),refSamples=Number(process.env.REF_SAMPLES||16);
// Acceptance, fixed before the first run: less shimmer on every cell, and no
// loss of fidelity beyond 2 % (ghosting would show here first).
const limits={flickerRatio:.9,errorRatio:1.02};
// Bright-star trail check, fixed before the first AM1 render and applied to
// every fast-yaw cell. Stars are isolated local maxima of the reference
// (max channel >= starLevel, 5x5 ring mean <= starContrast x peak), footprint
// dilated by one pixel. Per frame:
//  - starError: maximum absolute per-pixel channel error over the footprints
//    of the current and two previous references (dimmed or lagging stars);
//  - trailExcess: maximum positive excess (image brighter than reference)
//    where a star was in the two previous references but is not now (the
//    footprint of current stars dilated by two pixels is excluded).
// Means over frames. Pass: starError on/off <= starErrorRatio, and
// trailExcess on <= off + trailMargin (8-bit levels). A cell whose references
// hold fewer than minStars stars per frame on average is reported as not
// applicable rather than passed.
const trailLimits={starLevel:64,starContrast:.35,minStars:10,starErrorRatio:1.02,trailMargin:8};

const film={expo:.25,vig:true,doppler:false};
const base={time:6,bundles:true,speed:1,paused:false,dt:1/30};
const fixture=name=>F.catalog.find(v=>v.name===name);
const allViews=[
  {name:'kerr-film',v:{...fixture('kerr-far'),pitch:.06,...film}},
  {name:'kerr-tilted',v:{...fixture('kerr-far'),pitch:.4,...film}},
  {name:'kerr-near',v:{...fixture('kerr-near'),...film}},
  {name:'kerr-high-spin',v:{...fixture('kerr-high-spin'),...film}},
  {name:'schwarzschild',v:{...fixture('schwarzschild-far'),...film}},
  {name:'physics',v:{...fixture('kerr-zero-physics')}},
  {name:'compare',v:{...fixture('kerr-far'),pitch:.06,...film,compare:true}}
].map(x=>({...x,v:{...x.v,...base}}));
// Pose of the frame drawn with fixture index k (k = elapsed frames).
const allGestures=[
  {name:'yaw-slow',kind:'yaw',rate:.15,only:['kerr-film']},
  {name:'yaw-fast',kind:'yaw',rate:.8,trail:true},
  // A fast gesture released halfway through the captured frames, so the
  // transition to rest (ray-count changes included) is measured too.
  {name:'settle',kind:'yaw',rate:.8,releaseFrame:warmup+frames/2,only:['kerr-film']},
  {name:'pitch',kind:'drive',rate:-.8,pose:(v,k)=>({yaw:v.yaw,pitch:v.pitch-.8*k*v.dt,dist:v.dist,drag:true})},
  // Wheel zoom: no drag, motion comes from the 250 ms interaction window.
  {name:'zoom',kind:'drive',rate:.6,pose:(v,k)=>({yaw:v.yaw,pitch:v.pitch,dist:v.dist*Math.exp(.6*k*v.dt),drag:false})},
  // Paused scene dragged in yaw: the pausedPose path of frame(); frozen disk.
  {name:'paused-drag',kind:'yaw',rate:.8,paused:true}
];
const pick=(list,env)=>{if(!env)return list;const names=env.split(',');names.forEach(n=>assert(list.some(x=>x.name===n),'unknown name: '+n));return list.filter(x=>names.includes(x.name));};
const views=pick(allViews,process.env.VIEWS);
// RATE_SCALE (default 1) slows or speeds every gesture, to minimise a failing
// cell; it never changes the acceptance limits.
const rateScale=Number(process.env.RATE_SCALE||1);assert(rateScale>0,'RATE_SCALE must be positive');
const gestures=pick(allGestures,process.env.GESTURES).map(g=>rateScale===1?g:{...g,rate:g.rate*rateScale,
  ...(g.pose?{pose:(v,k)=>g.pose({...v,dt:v.dt*rateScale},k)}:{})});

function decode(b64){return Uint8Array.from(Buffer.from(b64,'base64'));}
function rms(values){let s=0;for(const v of values)s+=v*v;return Math.sqrt(s/values.length);}
function errorOf(img,ref){const e=new Float32Array(img.length);for(let i=0;i<img.length;i++)e[i]=img[i]-ref[i];return e;}
const mean=v=>v.reduce((s,x)=>s+x,0)/v.length;
function measure(images,refs){
  const errors=images.map((img,i)=>errorOf(img,refs[i]));
  const flicker=errors.slice(1).map((e,i)=>{const d=new Float32Array(e.length),p=errors[i];for(let j=0;j<e.length;j++)d[j]=e[j]-p[j];return rms(d);});
  return {error:mean(errors.map(rms)),flicker:mean(flicker)};
}
// Star footprint of a reference: Uint8Array mask, isolated peaks dilated by r.
function stars(ref,w,h,r){
  const L=new Float32Array(w*h);for(let p=0;p<w*h;p++)L[p]=Math.max(ref[p*3],ref[p*3+1],ref[p*3+2]);
  const peaks=[];
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const p=y*w+x,v=L[p];if(v<trailLimits.starLevel)continue;
    let peak=true,ring=0;
    for(let j=-1;j<=1&&peak;j++)for(let i=-1;i<=1;i++)if((i||j)&&L[p+j*w+i]>v){peak=false;break;}
    if(!peak)continue;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)if(Math.max(Math.abs(i),Math.abs(j))===2)ring+=L[p+j*w+i];
    if(ring/16<=trailLimits.starContrast*v)peaks.push([x,y]);
  }
  const m=new Uint8Array(w*h);
  for(const [x,y] of peaks)for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<w&&Y<h)m[Y*w+X]=1;}
  return {mask:m,count:peaks.length};
}
function trailMeasure(images,refs,w,h){
  const s1=refs.map(r=>stars(r,w,h,1)),s2=refs.map(r=>stars(r,w,h,2));
  const starError=[],trailExcess=[];
  for(let i=2;i<images.length;i++){
    const img=images[i],ref=refs[i];let se=0,te=0;
    for(let p=0;p<w*h;p++){
      const prev=s1[i-1].mask[p]||s1[i-2].mask[p];
      if(!(s1[i].mask[p]||prev))continue;
      let abs=0,pos=0;
      for(let c=0;c<3;c++){const d=img[p*3+c]-ref[p*3+c];abs=Math.max(abs,Math.abs(d));pos=Math.max(pos,d);}
      se=Math.max(se,abs);
      if(prev&&!s2[i].mask[p])te=Math.max(te,pos);
    }
    starError.push(se);trailExcess.push(te);
  }
  return {stars:mean(s1.map(s=>s.count)),starError:mean(starError),trailExcess:mean(trailExcess)};
}
const ppm=(o,img)=>Buffer.concat([Buffer.from(`P6 ${o.width} ${o.height} 255\n`),Buffer.from(img)]);

async function main(){
  const o=F.options('browser',{API:process.env.API,WIDTH:process.env.WIDTH||'640',HEIGHT:process.env.HEIGHT||'360',QUALITY:process.env.QUALITY||'medium',SAMPLES:'1'});
  const report={status:'running',purpose:'Gesture stabilisation: fidelity and shimmer against converged references; no timing',
    limits,trailLimits,frames,warmup,refSamples,rateScale,
    views:views.map(x=>({name:x.name,fixture:x.v.name,pitch:x.v.pitch,dist:x.v.dist,style:x.v.style,compare:!!x.v.compare})),
    gestures:gestures.map(g=>({name:g.name,kind:g.kind,rate:g.rate,releaseFrame:g.releaseFrame,paused:!!g.paused,trail:!!g.trail})),cells:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');write();
  for(const api of o.apis){
    const run=await H.start({...o,views:views.map(x=>x.v)});
    try{
      const page=await H.openApp(run,o,api);
      report.hardware=page.testHardware;
      for(const {name:viewName,v:view} of views)for(const g of gestures){
        if(g.only&&!g.only.includes(viewName))continue;
        const release=g.releaseFrame;
        let moving;
        if(g.kind==='yaw')moving={...view,accumulationMode:'production',diskAnimated:!g.paused,paused:!!g.paused,
          ...(release?{cameraSegments:[{duration:release*view.dt,yawRate:g.rate},{duration:1e6,yawRate:0}]}:{cameraYawRate:g.rate})};
        else moving={...view,accumulationMode:'production',diskAnimated:true,animated:false};
        const poseOf=k=>g.kind==='yaw'?{yaw:view.yaw+Math.min(k,release??Infinity)*view.dt*g.rate,pitch:view.pitch,dist:view.dist}:g.pose(view,k);
        // One frame of the gesture: drive the pose first when the harness does not.
        const step=async capture=>{
          if(g.kind==='drive')await page.evaluate(p=>{
            const k=window.fixture.index;
            pitch=p[k].pitch;dist=p[k].dist;dragging=p[k].drag;
            if(!p[k].drag)lastInteract=(k+1)*window.fixture.v.dt*1000;
          },Array.from({length:warmup+frames},(_,k)=>poseOf(k)));
          return H.render(page,1,capture);
        };
        const variants={};
        for(const stabilize of [false,true]){
          await page.evaluate(s=>{temporalStabilization=s;},stabilize);
          await H.prepare(page,o,moving);
          for(let i=0;i<warmup;i++)await step(false);
          const images=[],states=[];
          for(let i=0;i<frames;i++){const r=await step(true);images.push(decode(r.b64));states.push({diskTime:r.state.diskTime,camPos:r.state.camPos,stabilize:r.state.stabilize,paused:await page.evaluate(()=>settings.paused)});}
          H.check(page);variants[stabilize?'on':'off']={images,states};
          assert(release||states.every(st=>st.stabilize===stabilize),'stabilisation applied as requested');
          assert(states.every(st=>st.paused===!!g.paused),'pause state as requested');
        }
        // The path is deterministic, so both variants share the same poses.
        for(let i=0;i<frames;i++)assert.deepEqual(variants.on.states[i].camPos,variants.off.states[i].camPos,'shared camera path');
        const refs=[];
        for(let i=0;i<frames;i++){
          const diskTime=variants.on.states[i].diskTime;
          assert.equal(diskTime,variants.off.states[i].diskTime,'shared disk clock');
          const p=poseOf(warmup+i);
          await H.prepare(page,o,{...view,...p,cameraYawRate:0,diskAnimated:false,time:diskTime,accumulationMode:'average',forcedBundleSamples:4});
          const r=await H.render(page,refSamples,true);refs.push(decode(r.b64));
          const d=r.state.camPos.map((x,j)=>x-variants.on.states[i].camPos[j]);assert(Math.hypot(...d)<1e-4,'reference pose matches the moving frame');
        }
        H.check(page);
        const off=measure(variants.off.images,refs),on=measure(variants.on.images,refs);
        const cell={api,view:viewName,gesture:g.name,rate:g.rate,off,on,flickerRatio:on.flicker/off.flicker,errorRatio:on.error/off.error};
        cell.passed=cell.flickerRatio<=limits.flickerRatio&&cell.errorRatio<=limits.errorRatio;
        if(g.trail){
          const tOff=trailMeasure(variants.off.images,refs,o.width,o.height),tOn=trailMeasure(variants.on.images,refs,o.width,o.height);
          const t={stars:tOn.stars,off:{starError:tOff.starError,trailExcess:tOff.trailExcess},on:{starError:tOn.starError,trailExcess:tOn.trailExcess},
            starErrorRatio:tOn.starError/tOff.starError,trailExcessDelta:tOn.trailExcess-tOff.trailExcess};
          t.applicable=t.stars>=trailLimits.minStars;
          t.passed=t.applicable?t.starErrorRatio<=trailLimits.starErrorRatio&&t.trailExcessDelta<=trailLimits.trailMargin:null;
          cell.trail=t;
        }
        report.cells.push(cell);write();console.log(JSON.stringify(cell));
        if(!cell.passed||cell.trail?.passed===false||(viewName==='kerr-film'&&g.name==='yaw-fast')){
          const stem=`${api}-${viewName}-${g.name}`;
          for(const [k,v] of Object.entries(variants))fs.writeFileSync(path.join(out,`${stem}-${k}.ppm`),ppm(o,v.images.at(-1)));
          fs.writeFileSync(path.join(out,`${stem}-ref.ppm`),ppm(o,refs.at(-1)));
        }
      }
    }finally{await run.close();}
  }
  report.status=report.cells.every(c=>c.passed&&c.trail?.passed!==false)?'passed':'failed';write();
  console.log(JSON.stringify({status:report.status,report:path.join(out,'report.json')}));
  if(report.status!=='passed')process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
