'use strict';
const assert=require('node:assert/strict'),F=require('./fixtures'),S=require('./paired-performance-stats');
const fields=['steps','bundleSamples','diskTime','sampleCount','historyWeight','jx','jy','camPos','camRot','focal','beta','kerr','spin','style','lensing','doppler','jets','stars','skyGain','bloomOn','expo','bloom','ana','ghost','ca','vig','hdr','compare','leftKerr','rightKerr'];
function options(env=process.env){
  const mode=env.MODE||'smoke';assert(['smoke','pilot'].includes(mode),'MODE must be smoke or pilot');
  if(mode==='pilot')assert.equal(env.M4_QUIET,'1','The pilot requires a confirmed quiet M4 window (M4_QUIET=1)');
  const apis=env.API?[env.API]:['webgl2','webgpu'];apis.forEach(api=>assert(['webgl2','webgpu'].includes(api),'Unknown API'));
  const base={...F.catalog.find(v=>v.name==='kerr-far'),time:6,expo:.25,vig:true,doppler:false,bundles:true,speed:1,paused:false,diskAnimated:true,accumulationMode:'production'};
  const views=[['film',.06],['inclined',.4]].flatMap(([name,pitch])=>[
    {...base,name:name+'-gesture',pitch,cameraYawRate:.15,expectedRays:1},
    {...base,name:name+'-rest4',pitch,cameraYawRate:0,expectedRays:4}
  ]);
  // Keep the pilot matrix fixed. A changed matrix is a new protocol version.
  return {protocol:'kerr-pilot-v1',mode,apis,views,width:mode==='pilot'?1280:480,height:mode==='pilot'?720:270,
    pairs:mode==='pilot'?511:8,warmup:mode==='pilot'?32:2,skyRes:mode==='pilot'?4096:1024,
    blocks:[8,16,32],bootstrapRepetitions:4000,seed:20261017};
}
function sameWorkload(a,b,view){
  assert(a&&b,'missing rendered state');
  for(const field of fields){assert(a[field]!==undefined&&b[field]!==undefined,'missing workload field: '+field);assert.deepEqual(a[field],b[field],'unequal workload: '+field);}
  assert.equal(a.steps,130,'fixed integration budget');assert.equal(a.bundleSamples,view.expectedRays,'native ray regime');
}
function estimateN(n,ci){
  const width={medianRatio:ci.medianRatio.upper-ci.medianRatio.lower,p95DeltaMs:ci.p95DeltaMs.upper-ci.p95DeltaMs.lower};
  assert(n>0&&Object.values(width).every(v=>Number.isFinite(v)&&v>=0));
  const projected=Math.ceil(n*Math.max(1,(width.medianRatio/.02)**2,(width.p95DeltaMs/1)**2)-1e-9);
  return {width,projectedPairs:projected,candidatePairs:[511,1023,2047].find(v=>v>=projected)||null,
    note:'1/sqrt(n) planning heuristic only; review stationarity, freeze parameters, then run a distinct A/A control.'};
}
// Protocol v4. These values were fixed before the first v4 draw. v3 is archived
// in artifacts/kerr-cache-2026-10-17/v3-pilot-20261108/tools-v3; v2 in
// artifacts/kerr-cache-2026-10-17/replicated-pilot-20261107/tools-v2.
// v4 judges other processes' GPU time only while our browser is closed: under
// our load the attribution credits any small foreign client with 5-28 %.
// The 10 % limit, chosen on 9 November before the first v4 pilot from a smoke
// rehearsal's load alone, admits the permanent DTServiceHub, WindowServer and
// Claude clients and still stops a simulator (~70 %) or a video decoder (~90 %).
const V4={protocol:'kerr-replicated-v4',pilotDraws:12,smokeDraws:4,pairs:128,pilotSeed:20261110,controlSeed:20261111,sizes:[16,24,32,48,64],sdMargin:1.25,
  targets:{medianRatio:.02,p95DeltaMs:1},maxExcluded:3,maxDrift:.05,
  quiet:{foreignGpu:.1,idle:75,windowMs:5000,waitHours:8},after:{settleMs:2000,windowMs:5000},
  clean:{foreignGpu:.1,foreignCpu:150},maxRedone:.1};
const cellsOf=c=>c.apis.flatMap(api=>c.views.map(view=>api+'/'+view.name));
function replicatedOptions(env=process.env,manifest=null){
  const mode=env.MODE||'smoke';assert(['smoke','pilot','control'].includes(mode),'MODE must be smoke, pilot or control');
  const c=options({...env,MODE:mode==='smoke'?'smoke':'pilot'}),cells=cellsOf(c);
  let draws;
  if(mode==='control'){
    assert.equal(manifest?.protocol,V4.protocol,'The control requires a frozen manifest');
    assert.deepEqual(Object.keys(manifest.draws).sort(),[...cells].sort(),'manifest covers every cell');
    for(const k of Object.values(manifest.draws))assert(V4.sizes.includes(k),'Preregistered draw count');
    draws=manifest.draws;
  }else draws=Object.fromEntries(cells.map(cell=>[cell,mode==='smoke'?V4.smokeDraws:V4.pilotDraws]));
  return {...c,protocol:V4.protocol,mode,draws,pairs:mode==='smoke'?32:V4.pairs,seed:mode==='control'?V4.controlSeed:V4.pilotSeed,blocks:[16],bootstrapRepetitions:1000};
}
// Round r measures every cell that still needs a draw, in a seeded order; the
// opening order alternates by round, so each even k is balanced.
function schedule(c){
  const rng=S.random(c.seed),rows=[],max=Math.max(...Object.values(c.draws));
  for(const k of Object.values(c.draws))assert(k%2===0,'an even draw count balances the opening order');
  for(let draw=0;draw<max;draw++){
    const round=Object.keys(c.draws).filter(cell=>c.draws[cell]>draw);
    for(let i=round.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[round[i],round[j]]=[round[j],round[i]];}
    for(const cell of round){const [api,view]=cell.split('/');rows.push({api,view,draw,order:draw%2?['B','A']:['A','B']});}
  }
  return rows;
}
// A draw is clean when other processes left the GPU alone in the windows just
// before and just after it, and left the CPU alone while it ran. The in-draw
// GPU attribution is recorded but not judged. The criterion never looks at the
// timings, so redoing a dirty draw selects nothing.
const clean=d=>[d.beforeGpu,d.afterGpu,d.foreignCpu].every(Number.isFinite)&&d.beforeGpu<=V4.clean.foreignGpu&&d.afterGpu<=V4.clean.foreignGpu&&d.foreignCpu<=V4.clean.foreignCpu;
const half=(k,sd)=>2*S.student95(k-1)*sd/Math.sqrt(k);
function planDraws(cells){
  const plan={};
  for(const c of cells)plan[c.cell]=V4.sizes.find(k=>half(k,c.sd.logMedianRatio*V4.sdMargin)<=V4.targets.medianRatio&&half(k,c.sd.p95DeltaMs*V4.sdMargin)<=V4.targets.p95DeltaMs)||null;
  return {perCell:plan,total:Object.values(plan).every(Boolean)?Object.values(plan).reduce((s,k)=>s+k,0):null};
}
function drift(draws){
  const k=draws.length,part=(lo,hi)=>S.quantile(draws.slice(lo,hi).flatMap(d=>d.a),.5),first=part(0,k>>1),second=part(k>>1,k);
  return {first,second,change:second/first-1};
}
function judge(cells,campaign){
  const excluded=cells.reduce((n,c)=>n+c.excludesNull.medianRatio+c.excludesNull.p95DeltaMs,0);
  const checks={clean:campaign.redone<=campaign.maxRedone,drift:cells.every(c=>Math.abs(c.drift.change)<=V4.maxDrift),calibration:excluded<=V4.maxExcluded};
  return {excluded,redone:campaign.redone,maxRedone:campaign.maxRedone,checks,passed:Object.values(checks).every(Boolean)};
}
function judgeControl(cells,common){
  const conforming=cells.every(c=>c.relativeConclusion==='conforming'),precise=cells.every(c=>c.width.medianRatio<=V4.targets.medianRatio&&c.width.p95DeltaMs<=V4.targets.p95DeltaMs);
  return {conforming,precise,passed:conforming&&precise&&common.passed};
}
module.exports={options,sameWorkload,estimateN,V4,cellsOf,replicatedOptions,schedule,clean,planDraws,drift,judge,judgeControl};
