#!/usr/bin/env node
'use strict';
// CPU tests of the large-effect verdict (tools/large-effect-timing.js) on
// simulated draws; no browser.
const assert=require('node:assert/strict'),S=require('./paired-performance-stats');
const {LIMITS,verdict,judgeCampaign}=require('./large-effect-timing');

assert.equal(LIMITS.gainUpper,.85,'gain threshold fixed by the plan');
assert.equal(LIMITS.regressionLower,1.05,'regression threshold fixed by the plan');
assert.equal(LIMITS.aaMaxBias,.05,'A/A bias limit fixed before the first render');

// A loaded shared machine: each fresh page has its own offset (sd 2 % per
// page, about the 0.026 between-draw spread of the 7 November film-gesture
// pilot), both pages share a slow load drift, and each frame has 12 % noise.
function simulate(trueRatio,{draws=8,pairs=64,seed=1,pageSd=.02,frameSd=.12,base=15}={}){
  const rng=S.random(seed),normal=()=>Math.sqrt(-2*Math.log(1-rng()))*Math.cos(2*Math.PI*rng());
  return Array.from({length:draws},()=>{
    const pageA=Math.exp(pageSd*normal()),pageB=Math.exp(pageSd*normal()),a=[],b=[];
    for(let i=0;i<pairs;i++){const load=1+.3*Math.sin(i/9);a.push(base*load*pageA*Math.exp(frameSd*normal()));b.push(base*trueRatio*load*pageB*Math.exp(frameSd*normal()));}
    return {a,b};
  });
}

// Clear gain and clear regression are recognised.
for(let seed=1;seed<=20;seed++){
  const g=verdict(simulate(.7,{seed}),{planned:8});
  assert.equal(g.verdict,'gain',`true ratio 0.7, seed ${seed}: ${g.reason}`);assert(g.upper<=.85&&g.ratio>.6&&g.ratio<.8);
  const r=verdict(simulate(1.2,{seed}),{planned:8});
  assert.equal(r.verdict,'regression',`true ratio 1.2, seed ${seed}: ${r.reason}`);assert(r.lower>=1.05);
}
// A 3 % difference and an A/A are inconclusive; the A/A campaign is valid.
for(let seed=1;seed<=20;seed++){
  const small=verdict(simulate(1.03,{seed}),{planned:8});
  assert.equal(small.verdict,'inconclusive',`3 % must stay inconclusive, seed ${seed}: ${small.reason}`);
  const smallGain=verdict(simulate(.97,{seed}),{planned:8});
  assert.equal(smallGain.verdict,'inconclusive',`-3 % must stay inconclusive, seed ${seed}`);
  const aa=simulate(1,{seed:100+seed}),ab=simulate(.7,{seed:200+seed});
  const j=judgeCampaign(aa,ab,{planned:8});
  assert.equal(j.aa.verdict,'inconclusive');assert.equal(j.status,'valid',`seed ${seed}: ${j.reason}`);assert(Math.abs(j.aa.ratio-1)<=.05);
  assert.equal(j.ab.verdict,'gain');
}

// A biased A/A invalidates the campaign, and no A/B verdict is rendered.
const biased=judgeCampaign(simulate(1.15,{seed:3,pageSd:.01}),simulate(.7,{seed:4}),{planned:8});
assert.equal(biased.status,'invalid');assert.equal(biased.ab,null);assert.match(biased.reason,/A\/A verdict "regression"/);
// An A/A that is inconclusive (wide bounds) but whose point is 7 % off is invalid too.
const flat=n=>Array(n).fill(10);
const offCentre=[.75,1.5,.75,1.5].map(f=>({a:flat(32),b:flat(32).map(x=>x*1.07*f/Math.sqrt(.75*1.5))}));
const off=verdict(offCentre);assert.equal(off.verdict,'inconclusive');assert(Math.abs(off.ratio-1.07)<1e-9);
const offJ=judgeCampaign(offCentre,simulate(.7,{draws:4,seed:5}));
assert.equal(offJ.status,'invalid');assert.equal(offJ.ab,null);assert.match(offJ.reason,/outside 1/);
// An A/A that shows a gain is invalid as well.
assert.equal(judgeCampaign(simulate(.8,{seed:6,pageSd:.01}),simulate(1,{seed:7})).status,'invalid');

// One draw, too few draws or missing data never give a gain.
const huge=simulate(.3,{seed:8,pageSd:0,frameSd:.01});
for(const draws of [huge.slice(0,1),huge.slice(0,3),[],null,undefined]){
  const v=verdict(draws);assert.equal(v.verdict,'inconclusive');assert.equal(v.ratio,null);assert.match(v.reason,/insufficient data/);
}
assert.equal(verdict(huge).verdict,'gain','control: the same data in full is a gain');
assert.equal(verdict(huge.slice(0,6),{planned:8}).verdict,'inconclusive','fewer draws than planned');
const broken=[
  huge.map((d,i)=>i?d:{a:d.a.slice(1),b:d.b}),
  huge.map((d,i)=>i?d:{a:d.a.map((x,j)=>j?x:NaN),b:d.b}),
  huge.map((d,i)=>i?d:{a:d.a,b:d.b.map((x,j)=>j?x:0)}),
  huge.map((d,i)=>i?d:{a:d.a.slice(0,8),b:d.b.slice(0,8)}),
  huge.map((d,i)=>i?d:null),
  huge.map((d,i)=>i?d:{a:d.a})
];
for(const draws of broken){const v=verdict(draws);assert.equal(v.verdict,'inconclusive');assert.match(v.reason,/draw 0/);}
// A campaign whose A/A data is missing is invalid, never judged.
assert.equal(judgeCampaign(huge.slice(0,1),huge).status,'invalid');

// Verdict is a pure function: same input, same output, input untouched.
const input=simulate(.7,{seed:9}),copy=JSON.parse(JSON.stringify(input));
assert.deepEqual(verdict(input),verdict(input));assert.deepEqual(input,copy);

// The thresholds work on the bounds: a point at 0.84 with wide bounds is not a gain.
const noisy=simulate(.84,{seed:10,pageSd:.2});const nv=verdict(noisy);
assert(nv.upper>.85);assert.equal(nv.verdict,'inconclusive');

console.log('ok    large-effect verdict: gain 0.7 and regression 1.2 recognised on 20 seeds; 3 % and A/A inconclusive; biased A/A invalidates; one draw or missing data never a gain');
