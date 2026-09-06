#!/usr/bin/env node
'use strict';
// R3 CPU: quadrature on a fixed chord. Thresholds frozen from the n=256
// envelope/noise survey before the adaptive hitPlane change: L1 relative ≤2 %
// when Σ|RGB|≥10⁻³; otherwise absolute 10⁻³. Path ≤2 Rs is the qualified
// domain; longer grazing is reported as the critical band, not dropped.
const assert=require('node:assert/strict');
const Q=require('./disk-quadrature');

function accept(err,label){
  if(err.dark){assert(err.abs<Q.ABS_FLOOR,label+' dark '+err.abs);return;}
  assert(err.rel<=Q.TARGET_REL,label+' '+err.rel);
}

const chords=[
  {name:'full slab',a:[5,0.4,0],b:[5.03,-0.4,0]},
  {name:'vertical',a:[5,0.4,0],b:[5,-0.4,0],exact:true},
  {name:'partial entry',a:[5,0.04,0],b:[5.1,0.01,0]},
  {name:'equatorial 1 Rs',a:[5,0,0],b:[6,0,0]},
  {name:'grazing 4 Rs',a:[4,0.015,0],b:[8,0.015,0],critical:true},
  {name:'inner edge',a:[2.95,0.01,0],b:[3.25,0.01,0]},
  {name:'outer edge',a:[8.4,0.01,0],b:[9.1,0.01,0]}
];

const miss=Q.integrateAdaptive([5,0.4,0],[5,0.3,0],1,0,0.020,{noise:false});
assert.equal(miss.T,1);
assert.deepEqual(miss.col,[0,0,0]);

const zero=Q.integrateChord([5,0,0],[5,0,0],8,1,0,0.020,{noise:false});
assert.equal(zero.T,1);
assert.deepEqual(zero.col,[0,0,0]);

const vertical=Q.levels([5,0.4,0],[5,-0.4,0],{noise:false,doppler:false,ns:[1,2,64,256]});
assert(vertical.productionVsFinest.rel===null||vertical.productionVsFinest.rel<1e-12||vertical.productionVsFinest.abs<1e-12);

let col=[0,0,0],T=1;
const first=Q.hitPlane(col,T,[4,0.4,0],[4,-0.4,0],1,0,0.020,{noise:false});
const twice=Q.hitPlane(first.col,first.T,[7,0.4,0],[7,-0.4,0],1,0,0.020,{noise:false});
const skip=Q.hitPlane(first.col,first.T,[7,0.4,0],[7,0.4,0],1,0,0.020,{noise:false});
assert.equal(skip.T,first.T);
assert(Q.l1(skip.col,first.col)<1e-15,'a null second segment must not add energy');
assert(twice.T<first.T,'a second crossing must consume transmission');

const report=[];
for(const noise of [false,true]){
  for(const [E,Lz] of [[1,0],[0.7,0.5]]){
    for(const c of chords){
      const fine=Q.integrateChord(c.a,c.b,256,E,Lz,0.020,{noise});
      const finer=Q.integrateChord(c.a,c.b,128,E,Lz,0.020,{noise});
      const ad=Q.integrateAdaptive(c.a,c.b,E,Lz,0.020,{noise});
      const pair=Q.l1rel(finer.col,fine.col);
      const vs=Q.l1rel(ad.col,fine.col);
      accept(pair,c.name+' 128vs256 noise='+noise);
      accept(vs,c.name+' adaptive noise='+noise+' E='+E);
      if(c.exact&&!noise)assert(vs.dark||vs.rel<1e-9||vs.abs<1e-12,c.name+' exact');
      report.push({name:c.name,noise,E,Lz,critical:!!c.critical,n:ad.n,path:ad.path,
        pair:pair.rel,adaptive:vs.rel,abs:vs.abs,dark:vs.dark,T:fine.T});
    }
  }
}

const tableDir=[0.1,-0.3,0],pHit=[5,0,0];
const tab=Q.tableHit(pHit,tableDir,1,0,{noise:false,doppler:false});
const nd=tableDir.map(v=>v/Math.hypot(...tableDir));
const path=0.04/Math.max(Math.abs(nd[1]),1e-4);
const a=pHit.map((v,i)=>v-0.5*path*nd[i]),b=pHit.map((v,i)=>v+0.5*path*nd[i]);
const num=Q.integrateAdaptive(a,b,1,0,0.020,{noise:false,doppler:false});
const tableVsNum=Q.l1rel(tab.col,num.col);
accept(tableVsNum,'table vs adaptive slab');

const qualified=report.filter(r=>!r.critical&&!r.dark);
const worstAd=qualified.reduce((w,r)=>Math.max(w,r.adaptive||0),0);
const worstPair=report.filter(r=>!r.dark).reduce((w,r)=>Math.max(w,r.pair||0),0);
const critical=report.filter(r=>r.critical).map(r=>({name:r.name,noise:r.noise,adaptive:r.adaptive,abs:r.abs}));
const summary={
  targetRelative:Q.TARGET_REL,absFloor:Q.ABS_FLOOR,quadMin:Q.QUAD_MIN,quadDs:Q.QUAD_DS,quadEdgeDs:Q.QUAD_EDGE_DS,
  worstAdaptiveQualified:worstAd,worstFinestPair:worstPair,tableVsNumerical:tableVsNum,
  criticalBand:{maxPathRs:2,tableSy:0.02,cases:critical},
  cases:report
};
if(process.env.REPORT){
  const fs=require('node:fs');
  fs.mkdirSync(require('node:path').dirname(process.env.REPORT),{recursive:true});
  fs.writeFileSync(process.env.REPORT,JSON.stringify(summary,null,2));
}
console.log(JSON.stringify({
  ok:'disk quadrature',targetRelative:Q.TARGET_REL,absFloor:Q.ABS_FLOOR,
  worstAdaptiveQualified:worstAd,worstFinestPair:worstPair,
  tableVsNumerical:tableVsNum.rel,criticalPathRs:2,cases:report.length
}));
