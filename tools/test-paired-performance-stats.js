#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),S=require('./paired-performance-stats');
// Strongly correlated, drifting series: preserving the pair is essential.
const a=Array.from({length:511},(_,i)=>20+4*Math.sin(i/17)+Math.floor(i/64)*.2);
const identity=S.analyze(a,a,{blockLength:16});
assert.deepEqual(identity.ci,{medianRatio:{lower:1,upper:1},p95DeltaMs:{lower:0,upper:0}});
assert.equal(identity.relativeConclusion,'conforming');
const slow=S.analyze(a,a.map(x=>x+5),{blockLength:16});
assert.equal(slow.relativeConclusion,'regression');assert(Math.abs(slow.ci.p95DeltaMs.lower-5)<1e-10);assert(Math.abs(slow.ci.p95DeltaMs.upper-5)<1e-10);
assert.deepEqual(S.analyze(a,a,{blockLength:16}),identity,'seed reproducibility');
assert.throws(()=>S.analyze(a,a.slice(1)),/paired/);assert.throws(()=>S.analyze(a,a.map((x,i)=>i?x:NaN)),/finite/);
assert.throws(()=>S.analyze(a,a,{blockLength:15}),/even/);
assert.equal(S.quantile([5,1,3,4,2],.5),3);assert.equal(S.quantile([5,1,3,4,2],.95),5);
assert(Math.abs(S.student95(3)-2.3534)<2e-3,"smoke-only accuracy at df=3");
for(const [df,t] of [[5,2.015],[11,1.7959],[15,1.7531],[23,1.7139],[31,1.6955],[47,1.6779]])assert(Math.abs(S.student95(df)-t)<5e-4,'Student quantile df='+df);
assert.throws(()=>S.student95(2),/degrees/);
// Simulated A/A with a page-pair effect and the two-level state seen on 7 November.
// A within-draw bootstrap misses this spread; the between-draw bounds must not.
const rng=S.random(7),normal=()=>Math.sqrt(-2*Math.log(1-rng()))*Math.cos(2*Math.PI*rng());
const draw=()=>{const shift=.02*normal()+(rng()<.5?-1:1)*.015,a=[],b=[];for(let i=0;i<64;i++){const noise=12*(1+.01*normal());a.push(noise*(1+.004*normal()));b.push(noise*(1+shift)*(1+.004*normal()));}return {a,b};};
let excluded=0,trials=1000,internal=0;
for(let t=0;t<trials;t++){
  const set=Array.from({length:16},draw),c=S.acrossDraws(set);
  assert(c.ci.medianRatio.lower<=c.point.medianRatio&&c.point.medianRatio<=c.ci.medianRatio.upper);
  excluded+=c.excludesNull.medianRatio;
  if(t<100){const i=S.analyze(set[0].a,set[0].b,{blockLength:8,repetitions:1000,seed:t});internal+=i.ci.medianRatio.lower>1||i.ci.medianRatio.upper<1;}
}
assert(excluded/trials>.06&&excluded/trials<.14,'two-sided 90 % coverage across draws: '+excluded/trials);
assert(internal/100>.5,'a single draw bootstrap misses the page effect: '+internal/100);
const shifted=S.acrossDraws(Array.from({length:16},(_,i)=>({a:Array(32).fill(10),b:Array(32).fill(11+(i%2)*.01)})));
assert.equal(shifted.relativeConclusion,'regression');assert.equal(shifted.excludesNull.medianRatio,true);
assert.throws(()=>S.acrossDraws([{a,b:a},{a,b:a},{a,b:a}]),/4 finite draws/);
console.log('paired performance statistics: exact paired identity, known regression, seed, input guards and between-draw coverage passed');
