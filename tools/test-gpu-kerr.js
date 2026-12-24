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
        // Escape versus absorption depends on the disk texture; compare K0/K1 geometry through a transparent disk.
        const legacyGeometry=await R.trace(page,{...o,baseline:'b58b9e4'},api,view,selected,{budget:4096,densityScale:0});
        const extendedGeometry=await R.trace(page,o,api,view,selected,{budget:4096,densityScale:0});
        selected.forEach((c,i)=>{
          const b=now.records[i],e=extended.records[i],old=legacy.records[i];
          assert.notEqual(b.status,4,'invalid production ray');
          assert.equal(extendedGeometry.records[i].status,legacyGeometry.records[i].status,'extended terminal status changed');
          if(e.status===3)assert(e.transmission<.012,'absorption requires physical opacity');
          assert(b.reconstructedInvariants.angularMomentumRelativeDrift<3e-4,'production Lz');
          assert(b.reconstructedInvariants.carterRelativeDrift<3e-4,'production reconstructed Q');
          assert(e.reconstructedInvariants.angularMomentumRelativeDrift<3e-4,'extended Lz');
          for(const s of [b,e])if(s.status===1)assert.deepEqual(s.art,[0,0,0],'captured ray must not paint the high-spin shadow');
          if(c.name==='high-spin-slow-plunge'||c.name==='high-spin-emitting-unresolved')assert(e.attempts<old.attempts*.5,'slow plunge cost');
          result.cases.push({name:c.name,oldAttempts:old.attempts,newAttempts:e.attempts,productionStatus:b.status,
            productionInvariants:b.reconstructedInvariants,extendedInvariants:e.reconstructedInvariants});
        });
      }
      // Compare the entire linear-light transfer for rays certified inside the ISCO.
      // Jets can still emit there, and so can a probe that dips inside r = 4: they
      // require the full plunge. One that orbits farther out does not.
      const probeRay=cases.find(c=>c.name==='high-spin-deep-plunge');
      const plungeView=F.catalog.find(v=>v.name===probeRay.view);
      for(const options of [{style:'physics'},{style:'cinema'},{jets:true},{probe:[1,12,0,.3]},{probe:[1,4.2,0,.3]}]){
        const v={...plungeView,...options};
        const full=(await R.trace(page,o,api,v,[probeRay],{budget:4096,fullPlunge:true})).records[0];
        const shortcut=(await R.trace(page,o,api,v,[probeRay],{budget:4096})).records[0];
        assert.equal(shortcut.status,full.status,'capture classification');
        assert.equal(shortcut.transmission,full.transmission,'disk transmission');
        assert.deepEqual(shortcut.linear,full.linear,'retained disk, sky, jets, probe and ring');
        if(v.jets || v.probe?.[1]<4.5)assert.equal(shortcut.accepted,full.accepted,'optional source retains the suffix');
        else assert(shortcut.accepted<full.accepted,'certified plunge saves integration steps');
      }
      for(const name of ['high-spin-deep-plunge','near-budget-boundary','far-critical-escape']){
        const c=cases.find(c=>c.name===name),view=F.catalog.find(v=>v.name===c.view);
        const full=(await R.trace(page,o,api,view,[c],{budget:1024})).records[0];
        const budget=full.accepted+full.rejected;
        const exact=(await R.trace(page,o,api,view,[c],{budget})).records[0];
        assert.equal(exact.status,full.status,'terminal event on last allowed step '+name);
        assert.equal(exact.attempts,budget,'no extra integration attempt');
        result.lastStepEvents.push({name,budget,status:exact.status});
      }
      const c=cases.find(c=>c.name==='high-spin-emitting-unresolved'),view=F.catalog.find(v=>v.name===c.view);
      const old=(await R.trace(page,{...o,baseline:'b58b9e4'},api,view,[c],{budget:1024})).records[0];
      assert(old.status===3&&old.transmission>=.012,'legacy artistic absorption witness');
      for(const budget of [0,64,128,260,320,1024]){
        const s=(await R.trace(page,o,api,view,[c],{budget})).records[0];
        assert(!(s.status===3&&s.transmission>=.012),'art must not turn budget exhaustion into absorption');
        if(s.status===0)assert.deepEqual(s.art,[0,0,0],'unresolved ray has no painted ring');
        result.physicalStops.push({budget,status:s.status,transmission:s.transmission});
      }
      // The termination regression must survive disk texture changes. Calibrate
      // density only in the diagnostic shader, targeting the inside of the
      // original interval; do not replace transmission or bypass the transfer.
      // The Mino-time plunge test now certifies this ray as captured before the
      // budget; disable it here so the witness still exhausts its budget.
      // The near volume counts gas below 3% transmission as opaque: aim above.
      const witnessBudget=128,target=.034,calibration=[];
      let low=0,high=64,densityScale;
      // This ray winds through the falling gas: only a very thin one lets it by.
      for(let i=0;i<20;i++){
        densityScale=(low+high)/2;
        const s=(await R.trace(page,o,api,view,[c],{budget:witnessBudget,densityScale,noRace:true})).records[0];
        assert(Number.isFinite(s.transmission)&&s.transmission>=0&&s.transmission<=1,'density calibration transmission');
        assert(s.status===0||s.status===3,'density calibration must exhaust budget or physically absorb');
        calibration.push({densityScale,status:s.status,transmission:s.transmission});
        if(Math.abs(s.transmission-target)<=target*.05)break;
        if(s.transmission>target)low=densityScale;else high=densityScale;
      }
      const stops=[];
      let witness=false;
      for(const budget of [0,64,128,260,320,1024]){
        const s=(await R.trace(page,o,api,view,[c],{budget,densityScale,noRace:true})).records[0];
        assert(!(s.status===3&&s.transmission>=.012),'art must not turn budget exhaustion into absorption');
        if(s.status===0){assert.deepEqual(s.art,[0,0,0],'unresolved ray has no painted ring');if(s.transmission>=.012&&s.transmission<.012/.28)witness=true;}
        stops.push({budget,status:s.status,transmission:s.transmission});
      }
      result.densityWitness={budget:witnessBudget,target,densityScale,calibration,stops};
      assert(witness,'unfinished ray with transmission in the artistic-threshold interval');
      report.results.push(result);console.log(JSON.stringify(result));
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
