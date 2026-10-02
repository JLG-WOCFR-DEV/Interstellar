#!/usr/bin/env node
'use strict';
// K1 regressions against the actual tracers; b58b9e4 keeps K0 replayable.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),R=require('./trace-runner'),I=require('./kerr-invariants');
const cases=require('./fixtures/kerr-diagnostic.json').cases;
(async()=>{
  const o=F.options('stats'),run=await H.start(o),report={...run.metadata,baseline:'b58b9e4',results:[]};
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    for(const api of o.apis){
      const result={api,cartesianQCases:0,maxQError:0,cases:[],lastStepEvents:[],physicalStops:[]};
      // These launch points include near-axis and exactly polar camera directions.
      for(const [spin,dist,pitch] of [[0,4,Math.PI/2],[.6,4,Math.PI/2],[.998,4,Math.PI/2],[.998,.7,1.5],[.6,3,.0001],[.998,3,1]]){
        const view={...F.catalog.find(v=>v.name==='kerr-far'),spin,dist,pitch};
        const traced=await R.trace(page,o,api,view,[{pixel:[0,0],direction:[.2,.1,-2.35]}],{budget:0});
        const s=traced.records[0],a=spin/2;
        const q=I.carter(s,a),expected=q===null?(s.radius*s.radius+a*a)*(s.p[0]**2+s.p[2]**2)-a*a*s.pt*s.pt:q;
        const error=Math.abs(s.carterQ-expected)/Math.max(1,Math.abs(expected));
        assert(error<3e-5,'GPU Cartesian Carter Q '+api);result.maxQError=Math.max(result.maxQError,error);result.cartesianQCases++;
        result.hardware=traced.hardware;result.software=traced.software;
      }
      for(const name of [...new Set(cases.map(c=>c.view))]){
        const view=F.catalog.find(v=>v.name===name),selected=cases.filter(c=>c.view===name);
        const legacy=await R.trace(page,{...o,baseline:'b58b9e4'},api,view,selected,{budget:4096});
        const now=await R.trace(page,o,api,view,selected),extended=await R.trace(page,o,api,view,selected,{budget:4096});
        // Cinema's authored density may absorb a ray that previously escaped.
        // Check the historical capture/escape contract with transfer disabled,
        // then verify real material absorption independently below.
        const oldGeometry=await R.trace(page,{...o,baseline:'b58b9e4'},api,view,selected,{budget:4096,emission:false});
        const geometry=await R.trace(page,o,api,view,selected,{budget:4096,emission:false});
        selected.forEach((c,i)=>{
          const b=now.records[i],e=extended.records[i],old=legacy.records[i],g=geometry.records[i];
          assert.notEqual(b.status,4,'invalid production ray '+c.name);
          assert.equal(g.status,oldGeometry.records[i].status,'extended geometric terminal status '+c.name);
          assert([1,2].includes(g.status),'geometry must terminate '+c.name);
          assert.equal(g.transmission,1,'disabled transfer '+c.name);
          assert(g.reconstructedInvariants.angularMomentumRelativeDrift<3e-4,'geometric Lz '+c.name);
          assert(g.reconstructedInvariants.carterRelativeDrift<3e-4,'geometric Q '+c.name);
          assert([1,2,3].includes(e.status),'extended material ray must terminate '+c.name);
          for(const s of [b,e])if(s.status===3)assert(s.transmission<.012,'material absorption threshold '+c.name);
          if(e.status!==3)assert.equal(e.status,g.status,'material must preserve geometric outcome '+c.name);
          assert(b.reconstructedInvariants.angularMomentumRelativeDrift<3e-4,'production Lz');
          assert(b.reconstructedInvariants.carterRelativeDrift<3e-4,'production reconstructed Q');
          assert(e.reconstructedInvariants.angularMomentumRelativeDrift<3e-4,'extended Lz');
          for(const s of [b,e])if(s.status===1)assert.deepEqual(s.art,[0,0,0],'captured ray must not paint the high-spin shadow');
          if(c.name==='high-spin-slow-plunge'||c.name==='high-spin-emitting-unresolved')assert(e.attempts<old.attempts*.5,'slow plunge cost');
          result.cases.push({name:c.name,oldAttempts:old.attempts,newAttempts:e.attempts,productionStatus:b.status,
            geometricStatus:g.status,geometricInvariants:g.reconstructedInvariants,
            productionInvariants:b.reconstructedInvariants,extendedInvariants:e.reconstructedInvariants});
        });
      }
      for(const name of ['high-spin-deep-plunge','near-budget-boundary','far-critical-escape']){
        const c=cases.find(c=>c.name===name),view=F.catalog.find(v=>v.name===c.view);
        const full=(await R.trace(page,o,api,view,[c],{budget:1024})).records[0];
        // The K2 radial-potential capture check occupies its own attempt before
        // integration. Escape can also be recognized after the last accepted
        // step; keep excluding its next-iteration check to exercise that path.
        const budget=full.accepted+full.rejected+(full.status===1?full.terminalChecks:0);
        const exact=(await R.trace(page,o,api,view,[c],{budget})).records[0];
        assert.equal(exact.status,full.status,'terminal event on last allowed step '+name);
        assert.equal(exact.attempts,budget,'no extra integration attempt');
        result.lastStepEvents.push({name,budget,status:exact.status});
      }
      const c=cases.find(c=>c.name==='high-spin-emitting-unresolved'),view=F.catalog.find(v=>v.name===c.view);
      const old=(await R.trace(page,{...o,baseline:'b58b9e4'},api,view,[c],{budget:1024})).records[0];
      assert(old.status===3&&old.transmission>=.012,'legacy artistic absorption witness');
      let witness=false;
      // K2 terminates this plunge at about 110 attempts instead of thousands.
      // Sample its unresolved, emitting interval as well as the old budgets.
      for(const budget of [0,64,80,96,108,128,260,320,1024]){
        const s=(await R.trace(page,o,api,view,[c],{budget})).records[0];
        assert(!(s.status===3&&s.transmission>=.012),'art must not turn budget exhaustion into absorption');
        if(s.status===0){assert.deepEqual(s.art,[0,0,0],'unresolved ray has no painted ring');if(s.transmission>=.012&&s.transmission<.012/.28)witness=true;}
        result.physicalStops.push({budget,status:s.status,transmission:s.transmission});
      }
      assert(witness,'unfinished ray with transmission in the artistic-threshold interval '+JSON.stringify(result.physicalStops));
      report.results.push(result);console.log(JSON.stringify(result));
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
