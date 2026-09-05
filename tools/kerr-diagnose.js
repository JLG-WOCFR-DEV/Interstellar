#!/usr/bin/env node
'use strict';
// Bounded K0 investigation. Production budgets, tolerances and colors unchanged.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),R=require('./trace-runner'),A=require('./trace-analysis'),P=require('./physics-reference'),D=require('./disk-profile');
const allCases=require('./fixtures/kerr-diagnostic.json').cases;
function seedFor(c){
  const v=F.catalog.find(v=>v.name===c.view),cam=F.camera(v),n=P.norm(c.direction);
  const world=[0,1,2].map(k=>cam.rot[k]*n[0]+cam.rot[k+3]*n[1]+cam.rot[k+6]*n[2]);
  return P.launch(cam.pos,world,v.spin/2,v.beta);
}
// Independent numerical-Hamiltonian RK4 path, without the oracle's early
// capture shortcut. Stop before the stiff plunge; do not label this a complete
// radiative oracle. Land on common affine times for refinement comparisons.
function reference(seed,a,refinement){
  const surface=.5+Math.sqrt(.25-a*a)+.025,checkpoints=[],times=[.25,.5,1,2,3,4,6,8,16,32,64];
  let ray=seed,lambda=0,next=0,maxH=0,steps=0,crossings=0,reason='budget';
  for(;steps<100000;steps++){
    const r=P.geometry(ray.x,a).r,d=P.derivative(ray,a),h0=Math.abs(P.hamiltonian(ray.x,ray.p,ray.pt,a));maxH=Math.max(maxH,h0);
    if(h0>1e-3){reason='invalid-reference-constraint';break;}
    if(r<=surface){reason='pre-horizon-surface';break;}
    if(r>=80&&P.dot(ray.x,d.x)>0){reason='escaped';break;}
    let h=Math.min(.06,.005*r/Math.max(Math.hypot(...d.x),.15))/refinement;
    if(next<times.length)h=Math.min(h,times[next]-lambda);
    const out=P.step(ray,a,h);assert(out.x.concat(out.p).every(Number.isFinite),'nonfinite CPU reference');
    if((ray.x[1]>0&&out.x[1]<=0)||(ray.x[1]<0&&out.x[1]>=0))crossings++;
    ray=out;lambda+=h;
    if(next<times.length&&Math.abs(lambda-times[next])<1e-10){checkpoints.push({lambda,x:ray.x,p:ray.p});next++;}
  }
  const terminal=P.trace(seed,a,refinement); // Separate sky-only classification.
  return {refinement,reason,steps,lambda,radius:P.geometry(ray.x,a).r,maxRawHamiltonian:maxH,crossings,checkpoints,
    skyOnlyStatus:terminal.status,skyOnlyUsedInitialCaptureShortcut:P.doomed(seed,a),
    skyDirection:terminal.status===2?P.norm(P.derivative(terminal,a).x):null};
}
function cpuComparison(a,b){
  const checkpoints=a.checkpoints.filter(x=>b.checkpoints.some(y=>y.lambda===x.lambda));
  let pos=0,momentum=0;
  for(const x of checkpoints){const y=b.checkpoints.find(y=>y.lambda===x.lambda);
    pos=Math.max(pos,Math.hypot(...P.add(x.x,y.x,-1))/Math.max(1,Math.hypot(...y.x)));
    momentum=Math.max(momentum,Math.hypot(...P.add(x.p,y.p,-1))/Math.max(1,Math.hypot(...y.p)));
  }
  return {commonCheckpoints:checkpoints.length,maxRelativePosition:pos,maxRelativeMomentum:momentum,
    skyAngle:a.skyDirection&&b.skyDirection?Math.acos(Math.max(-1,Math.min(1,P.dot(a.skyDirection,b.skyDirection)))):null};
}
async function main(){
  const o=F.options('stats');
  let cases=allCases.filter(c=>o.views.some(v=>v.name===c.view));
  if(process.env.CASE){const names=process.env.CASE.split(',');names.forEach(n=>assert(cases.some(c=>c.name===n),'unknown CASE for selected views: '+n));cases=cases.filter(c=>names.includes(c.name));}
  assert(cases.length,'No Kerr diagnostic cases for selected VIEW');
  const run=await H.start(o),report={...run.metadata,cases,referenceNote:'CPU path is validated only to the recorded stop surface or escape; no independent CPU textured-emission oracle. Extended GPU precision is a convergence experiment, not ground truth.',results:[],cpu:[]};
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    const variants=[{}, {budget:64},{budget:128},{budget:320},{budget:1024},{budget:4096},{budget:4096,precision:4},{budget:4096,precision:16}];
    const groups=[...new Set(cases.map(c=>c.view))];
    for(const api of o.apis)for(const name of groups){
      const view=F.catalog.find(v=>v.name===name),selected=cases.filter(c=>c.view===name),rows=[];
      for(const variant of variants){
        const r=await R.trace(page,o,api,view,selected,variant);A.summarize(r.records);
        rows.push({variant,records:r.records,hardware:r.hardware,software:r.software});
      }
      selected.forEach((c,i)=>{
        const states=rows.map(r=>({variant:r.variant,...r.records[i]})),base=states[0],extended=states[5],fine=states[6],finer=states[7];
        const maxDelta=(a,b,key)=>Math.max(...a[key].map((n,j)=>Math.abs(n-b[key][j])));
        const seed=seedFor(c),a=view.spin/2;
        const drift=s=>Math.abs(s.carterQ-P.carterQ(seed,a))/Math.max(1,Math.abs(P.carterQ(seed,a)));
        const row={name:c.name,api,hardware:rows[0].hardware,software:rows[0].software,baseStatus:base.status,extendedStatus:extended.status,
          productionBudget:Math.min(640,Math.max(96,o.steps*2)),belowISCO:base.radius<D.iscoR(view.spin),isco:D.iscoR(view.spin),
          deltaDiskAfterBudget:maxDelta(base,extended,'disk'),deltaArtAfterBudget:maxDelta(base,extended,'art'),deltaSkyAfterBudget:maxDelta(base,extended,'sky'),
          extendedVsFine:{disk:maxDelta(extended,fine,'disk'),art:maxDelta(extended,fine,'art'),statusSame:extended.status===fine.status},
          fineVsFiner:{disk:maxDelta(fine,finer,'disk'),art:maxDelta(fine,finer,'art'),statusSame:fine.status===finer.status},
          diagnosticCarterDrift:drift(base),states};
        report.results.push(row);console.log(JSON.stringify({...row,states:states.map(s=>({variant:s.variant,status:s.status,attempts:s.attempts,r:s.radius,T:s.transmission,nextStep:s.nextStep}))}));
      });
    }
    for(const c of cases){
      const seed=seedFor(c),a=F.catalog.find(v=>v.name===c.view).spin/2;
      const refs=[1,2,4].map(n=>reference(seed,a,n)),coarseToFine=cpuComparison(refs[0],refs[1]),fineToFiner=cpuComparison(refs[1],refs[2]);
      assert(fineToFiner.commonCheckpoints>0);assert(fineToFiner.maxRelativePosition<1e-4,'CPU checkpoint position convergence');
      assert(fineToFiner.maxRelativeMomentum<1e-4,'CPU checkpoint momentum convergence');
      if(fineToFiner.skyAngle!==null)assert(fineToFiner.skyAngle<.003,'CPU sky convergence');
      report.cpu.push({name:c.name,coarseToFine,fineToFiner,references:refs});
      console.log(JSON.stringify({cpu:c.name,stops:refs.map(r=>r.reason),fineToFiner}));
    }
    report.gpuVsCPU=[];
    for(const row of report.results){
      const cpu=report.cpu.find(r=>r.name===row.name).references.at(-1),view=F.catalog.find(v=>v.name===cases.find(c=>c.name===row.name).view);
      for(const state of [row.states[0],...row.states.slice(5)]){
        if(state.status===1||state.status===2)assert.equal(state.status,cpu.skyOnlyStatus,'GPU/CPU terminal classification');
        const direction=state.status===2?P.norm(P.derivative({x:state.x,p:state.p,pt:state.pt},view.spin/2).x):null;
        const angle=direction&&cpu.skyDirection?Math.acos(Math.max(-1,Math.min(1,P.dot(direction,cpu.skyDirection)))):null;
        if(angle!==null)assert(angle<.003,'GPU vs CPU escaped direction');
        report.gpuVsCPU.push({name:row.name,api:row.api,variant:state.variant,gpuStatus:state.status,cpuSkyStatus:cpu.skyOnlyStatus,angle,
          interpretation:state.status===0||state.status===3?'GPU radiative stop is not a sky terminal classification':'terminal classification checked'});
      }
    }
    for(const row of report.results)for(const s of [row.states[0],...row.states.slice(5)]){
      s.invariantGuard={threshold:3e-4,carterWithinTarget:s.reconstructedInvariants.carterRelativeDrift<3e-4,angularMomentumWithinGuard:s.reconstructedInvariants.angularMomentumRelativeDrift<3e-4};
    }
    H.writeReport(report);
  }finally{await run.close();}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={seedFor,reference,cpuComparison};
