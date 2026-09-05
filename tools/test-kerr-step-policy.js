#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),K=require('./kerr-step-policy'),P=require('./physics-reference'),F=require('./fixtures');
const {seedFor}=require('./kerr-diagnose');
const results=[];
for(const c of require('./fixtures/kerr-diagnostic.json').cases){
  const seed=seedFor(c),a=F.catalog.find(v=>v.name===c.view).spin/2,ref=P.trace(seed,a,2);
  const rows=['legacy','radial'].map(policy=>K.trace(seed,a,{policy}));
  for(const row of rows){
    assert.equal(row.status,ref.status,c.name+' CPU classification');
    assert(row.angularMomentumRelativeDrift<3e-4,c.name+' CPU Lz');
    assert(row.carterRelativeDrift<3e-4,c.name+' CPU Q');
    if(ref.status===2){const u=P.norm(P.derivative(row.state,a).x),v=P.norm(P.derivative(ref,a).x);row.skyAngle=Math.acos(Math.min(1,P.dot(u,v)));assert(row.skyAngle<.003,c.name+' CPU sky angle');}
  }
  if(c.name==='high-spin-slow-plunge'||c.name==='high-spin-emitting-unresolved')assert(rows[1].attempts<rows[0].attempts*.5,'targeted attempt reduction');
  results.push({name:c.name,rows:rows.map(({state,...r})=>r)});
  console.log(JSON.stringify(results.at(-1)));
}
if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({note:'CPU trajectory experiment, emission stopping disabled, same equatorial step guard. Independent RK4 oracle unchanged.',results},null,2)+'\n');
