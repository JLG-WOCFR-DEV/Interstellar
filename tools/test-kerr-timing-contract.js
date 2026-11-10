#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),C=require('./kerr-timing-contract');
assert.throws(()=>C.options({MODE:'pilot'}),/quiet M4/);
assert.throws(()=>C.options({MODE:'ab',M4_QUIET:'1'}),/MODE/);
const pilot=C.options({MODE:'pilot',M4_QUIET:'1'}),smoke=C.options({MODE:'smoke'});
assert.equal(pilot.pairs,511);assert.equal(pilot.warmup,32);assert.equal(pilot.width,1280);assert.equal(pilot.skyRes,4096);
assert.equal(smoke.pairs,8);assert.equal(smoke.width,480);
assert.deepEqual(pilot.views.map(v=>v.expectedRays),[1,4,1,4]);assert(pilot.views.every(v=>v.diskAnimated&&v.accumulationMode==='production'));
const v=pilot.views[0],state={steps:130,bundleSamples:1,camPos:[1,2,3],camRot:[1,0,0,0,1,0,0,0,1],diskTime:6,sampleCount:1,historyWeight:0,jx:0,jy:0,
  focal:2.35,beta:[0,0,0],kerr:true,spin:.6,style:'cinema',lensing:true,doppler:false,jets:false,stars:true,skyGain:1.25,bloomOn:true,expo:.25,bloom:.28,ana:false,ghost:false,ca:false,vig:true,hdr:0,compare:false,leftKerr:false,rightKerr:true};
C.sameWorkload(state,{...state},v);
for(const changed of [{steps:129},{bundleSamples:4},{camPos:[1,2,4]},{diskTime:6.01},{sampleCount:2},{jx:.01}])assert.throws(()=>C.sameWorkload(state,{...state,...changed},v),/unequal workload/);
assert.throws(()=>C.sameWorkload(state,{...state,steps:undefined},v),/missing workload field/);
assert.equal(C.estimateN(511,{medianRatio:{lower:.99,upper:1.01},p95DeltaMs:{lower:-.2,upper:.2}}).candidatePairs,511);
assert.equal(C.estimateN(511,{medianRatio:{lower:.995,upper:1.005},p95DeltaMs:{lower:-.2,upper:.2}}).candidatePairs,511);
assert.equal(C.estimateN(511,{medianRatio:{lower:.99,upper:1.01},p95DeltaMs:{lower:-2,upper:2}}).candidatePairs,null);
console.log('Kerr timing contract: workload mismatch guards, pilot availability guard and precision planning passed');

{
  const cells=C.cellsOf(C.options({MODE:'pilot',M4_QUIET:'1'})),map=k=>Object.fromEntries(cells.map((c,i)=>[c,typeof k==='function'?k(i):k]));
  assert.throws(()=>C.replicatedOptions({MODE:'control',M4_QUIET:'1'}),/frozen manifest/);
  assert.throws(()=>C.replicatedOptions({MODE:'pilot'}),/quiet M4/);
  assert.throws(()=>C.replicatedOptions({MODE:'control',M4_QUIET:'1'},{protocol:C.V4.protocol,draws:map(20)}),/Preregistered/);
  assert.throws(()=>C.replicatedOptions({MODE:'control',M4_QUIET:'1'},{protocol:C.V4.protocol,draws:{'webgl2/film-gesture':16}}),/every cell/);
  const v4=C.replicatedOptions({MODE:'pilot',M4_QUIET:'1'});
  assert.deepEqual([Object.values(v4.draws).every(k=>k===12),v4.pairs,v4.warmup,v4.width,v4.skyRes,v4.seed],[true,128,32,1280,4096,20261110]);
  const plan=C.schedule(v4);assert.equal(plan.length,96);
  for(const cell of cells){const rows=plan.filter(p=>p.api+'/'+p.view===cell);assert.equal(rows.length,12);assert.equal(rows.filter(p=>p.order[0]==='A').length,6,'opening order balanced');}
  assert.notDeepEqual(plan.slice(0,8).map(p=>p.view),plan.slice(8,16).map(p=>p.view),'rounds are reshuffled');
  assert.deepEqual(C.schedule(v4),plan,'the schedule is reproducible');
  const mixed=C.replicatedOptions({MODE:'control',M4_QUIET:'1'},{protocol:C.V4.protocol,draws:map(i=>i<2?64:16)}),mp=C.schedule(mixed);
  assert.equal(mixed.seed,20261111);assert.equal(mp.length,2*64+6*16);
  for(const cell of cells){const rows=mp.filter(p=>p.api+'/'+p.view===cell);assert.equal(rows.filter(p=>p.order[0]==='A').length,rows.length/2,'balanced at every k');}
  assert(mp.slice(-16).every(p=>cells.slice(0,2).includes(p.api+'/'+p.view)),'late rounds hold only the cells that need them');
  assert.throws(()=>C.schedule({...v4,draws:{a:13}}),/even draw count/);
  const sd=(cell,logMedianRatio,p95DeltaMs)=>({cell,sd:{logMedianRatio,p95DeltaMs}});
  assert.deepEqual(C.planDraws([sd('x',.01,.5),sd('y',.0247,.55),sd('z',.038,.6)]),{perCell:{x:16,y:32,z:64},total:112});
  assert.deepEqual(C.planDraws([sd('x',.01,.5),sd('w',.06,.5)]),{perCell:{x:16,w:null},total:null},'beyond the envelope');
  const draw=(over={})=>({beforeGpu:.07,afterGpu:.095,foreignCpu:90,duringGpu:.28,...over});
  assert.equal(C.clean(draw()),true,'in-draw attribution is not judged; permanent small clients pass');
  assert.deepEqual([C.V4.quiet.foreignGpu,C.V4.clean.foreignGpu],[.1,.1]);
  assert.equal(C.clean(draw({beforeGpu:.75})),false,'a simulator on the GPU before the draw is dirty');
  assert.equal(C.clean(draw({afterGpu:.11})),false,'a foreign client still busy after the draw is dirty');
  assert.equal(C.clean(draw({foreignCpu:400})),false);
  assert.equal(C.clean(draw({afterGpu:undefined})),false,'a missing window is never clean');
  const cell=(over={})=>({excludesNull:{medianRatio:false,p95DeltaMs:false},drift:{change:.01},relativeConclusion:'conforming',width:{medianRatio:.015,p95DeltaMs:.8},...over});
  const ok={redone:2,maxRedone:10},pass=[cell(),cell()],excluded=cell({excludesNull:{medianRatio:true,p95DeltaMs:true}});
  assert.equal(C.judge(pass,ok).passed,true);
  assert.equal(C.judge(pass,{redone:11,maxRedone:10}).checks.clean,false);
  assert.equal(C.judge([excluded,cell({excludesNull:{medianRatio:true,p95DeltaMs:false}})],ok).checks.calibration,true);
  assert.equal(C.judge([excluded,excluded],ok).checks.calibration,false,'four excluded intervals is too many');
  assert.equal(C.judge([cell({drift:{change:-.06}})],ok).checks.drift,false);
  const common=C.judge(pass,ok);
  assert.equal(C.judgeControl(pass,common).passed,true);
  assert.equal(C.judgeControl([cell({width:{medianRatio:.03,p95DeltaMs:.8}})],common).passed,false,'imprecise A/A is inconclusive');
  assert.equal(C.judgeControl([cell({relativeConclusion:'inconclusive'})],common).passed,false);
  assert.equal(C.judgeControl(pass,{passed:false}).passed,false);
  const d=C.drift(Array.from({length:4},(_,i)=>({a:Array(8).fill(i<2?10:11)})));assert(Math.abs(d.change-.1)<1e-9);
  const U=require('./gpu-usage'),io=(sim,ours)=>`
    | "IOUserClientCreator" = "pid 669, WindowServer"
    | "AppUsage" = ({"API"="Metal","accumulatedGPUTime"=1000000},{"API"="Metal","accumulatedGPUTime"=0})
    | "IOUserClientCreator" = "pid 94321, SimMetalHost"
    | "AppUsage" = ({"API"="Metal","lastSubmittedTime"=1,"accumulatedGPUTime"=${sim}})
    | "IOUserClientCreator" = "pid 500, Google Chrome fo"
    | "AppUsage" = ({"API"="Metal","accumulatedGPUTime"=${ours}})`;
  const a=U.parse(io(0,0)),b=U.parse(io(750000000,900000000));
  assert.deepEqual(a[669],{name:'WindowServer',ns:1000000});
  const f=U.foreign({at:0,usage:a},{at:1000,usage:b},new Set([500]));
  assert(Math.abs(f.share-.75)<1e-9);assert.equal(f.top[0].name,'SimMetalHost');
  assert(Math.abs(U.foreign({at:0,usage:a},{at:1000,usage:b}).share-1.65)<1e-9,'own processes count unless excluded');
  assert(U.descendants().has(process.pid));
  console.log('Kerr replicated contract v4: manifest, per-cell schedule, planning, before/after clean-draw, drift, calibration and GPU attribution guards passed');
}

(async()=>{
  const G=require('./kerr-quiet-gate'),calm={gpu:2,idle:80,load:2},n=G.limits.samples;
  const row=(over={})=>({...calm,...over}),many=(s,c=n)=>Array.from({length:c},()=>s);
  assert.equal(G.verdict(many(row(),n-1)).quiet,false,'a short window is not quiet');
  assert.equal(G.verdict(many(row())).quiet,true);
  assert.equal(G.verdict(many(row({idle:8}))).quiet,false,'CPU saturation with an idle GPU is not quiet');
  assert.equal(G.verdict(many(row({load:24}))).quiet,false);
  assert.equal(G.verdict([...many(row(),n-3),...many(row({gpu:92}),3)]).quiet,false,'repeated GPU spikes are not quiet');
  assert.equal(G.verdict([...many(row({gpu:92})),...many(row())]).quiet,true,'only the latest window counts');
  let t=0,launched=0;
  const run=(rows,deadline)=>{let i=0;t=0;return G.gate({sample:()=>rows[Math.min(i++,rows.length-1)],launch:()=>{launched++;return 7;},wait:async()=>{t++;},now:()=>t,deadline});};
  const late=await run([...many(row({gpu:90}),4),...many(row())],100);
  // p95 tolerates one isolated spike in the window, so 33 samples suffice here.
  assert.deepEqual([late.status,late.code,launched,t],['launched',7,1,n+2],'launches once, after a quiet window');
  const none=await run(many(row({idle:0})),50);
  assert.deepEqual([none.status,none.code,launched],['no-quiet-window',3,1],'never launches without a window');
  console.log('Kerr quiet gate: window, spike, saturation and deadline guards passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
