'use strict';
// Paired, non-circular moving-block bootstrap. This reports uncertainty; it
// cannot make a nonstationary or overloaded timing run representative.
const assert=require('node:assert/strict');
function quantile(values,p){assert(values.length&&p>=0&&p<=1);const a=[...values].sort((x,y)=>x-y);return a[Math.max(0,Math.ceil(a.length*p)-1)];}
function metrics(a,b){return {medianRatio:quantile(b,.5)/quantile(a,.5),p95DeltaMs:quantile(b,.95)-quantile(a,.95)};}
function random(seed){let x=seed>>>0;return ()=>{x+=0x6d2b79f5;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
function validate(a,b){assert(a.length===b.length&&a.length>=32,'at least 32 paired frames');assert(a.concat(b).every(x=>Number.isFinite(x)&&x>0),'positive finite frame durations');}
function analyze(a,b,{blockLength=16,repetitions=2000,seed=20261017,alpha=.05}={}){
  validate(a,b);assert(Number.isInteger(blockLength)&&blockLength>=2&&blockLength%2===0&&blockLength<=a.length/2,'even block length within half the sample');
  assert(Number.isInteger(repetitions)&&repetitions>=1000&&repetitions<=50000);assert(alpha>0&&alpha<.5);
  const rng=random(seed),ratios=[],deltas=[],starts=[];
  // Even blocks balance AB/BA order internally. Both starting orientations
  // are allowed, so an odd-length recording's final pair is not discarded.
  for(let i=0;i+blockLength<=a.length;i++)starts.push(i);
  for(let r=0;r<repetitions;r++){
    const x=[],y=[];
    while(x.length<a.length){const s=starts[Math.floor(rng()*starts.length)];for(let j=0;j<blockLength&&x.length<a.length;j++){x.push(a[s+j]);y.push(b[s+j]);}}
    const m=metrics(x,y);ratios.push(m.medianRatio);deltas.push(m.p95DeltaMs);
  }
  const interval=x=>({lower:quantile(x,alpha),upper:quantile(x,1-alpha)});
  const ci={medianRatio:interval(ratios),p95DeltaMs:interval(deltas)};
  return {n:a.length,method:'paired non-circular moving-block percentile bootstrap; even blocks balance AB/BA',blockLength,repetitions,seed,oneSidedConfidence:1-alpha,
    point:metrics(a,b),ci,...decide(ci)};
}
function decide(ci){
  const one=(c,limit)=>c.upper<=limit?'conforming':c.lower>limit?'regression':'inconclusive';
  const decision={median:one(ci.medianRatio,1.05),p95:one(ci.p95DeltaMs,1)};
  return {decision,relativeConclusion:Object.values(decision).every(v=>v==='conforming')?'conforming':Object.values(decision).includes('regression')?'regression':'inconclusive'};
}
// One-sided 95 % Student quantile (Abramowitz & Stegun 26.7.5).
function student95(df){
  assert(Number.isInteger(df)&&df>=3,'at least 3 degrees of freedom');
  const z=1.6448536269514722,p=n=>z**n;
  return z+(p(3)+z)/4/df+(5*p(5)+16*p(3)+3*z)/96/df**2+(3*p(7)+19*p(5)+17*p(3)-15*z)/384/df**3+(79*p(9)+776*p(7)+1482*p(5)-1920*p(3)-945*z)/92160/df**4;
}
function bounds(values){
  const k=values.length;assert(k>=4&&values.every(Number.isFinite),'at least 4 finite draws');
  const mean=values.reduce((s,x)=>s+x,0)/k,sd=Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/(k-1)),half=student95(k-1)*sd/Math.sqrt(k);
  return {mean,sd,lower:mean-half,upper:mean+half};
}
// Each draw is one independent pair of fresh pages, so the spread between draws
// carries the page-instance effect that a within-draw bootstrap cannot see.
function acrossDraws(draws){
  const points=draws.map(d=>metrics(d.a,d.b)),log=bounds(points.map(p=>Math.log(p.medianRatio))),delta=bounds(points.map(p=>p.p95DeltaMs));
  const ci={medianRatio:{lower:Math.exp(log.lower),upper:Math.exp(log.upper)},p95DeltaMs:{lower:delta.lower,upper:delta.upper}};
  const excludes=(c,zero)=>c.lower>zero||c.upper<zero;
  return {k:draws.length,method:'Student bounds across independent page-pair draws, on log median ratio and p95 delta',oneSidedConfidence:.95,
    point:{medianRatio:Math.exp(log.mean),p95DeltaMs:delta.mean},sd:{logMedianRatio:log.sd,p95DeltaMs:delta.sd},ci,
    width:{medianRatio:ci.medianRatio.upper-ci.medianRatio.lower,p95DeltaMs:ci.p95DeltaMs.upper-ci.p95DeltaMs.lower},
    excludesNull:{medianRatio:excludes(ci.medianRatio,1),p95DeltaMs:excludes(ci.p95DeltaMs,0)},...decide(ci)};
}
function autocorrelation(a,lag){const mean=a.reduce((s,x)=>s+x,0)/a.length;let den=0,num=0;for(let i=0;i<a.length;i++){den+=(a[i]-mean)**2;if(i>=lag)num+=(a[i]-mean)*(a[i-lag]-mean);}return den?num/den:0;}
function describeSeries(a,b){validate(a,b);const delta=a.map((x,i)=>b[i]-x);return {
  quarters:Array.from({length:4},(_,q)=>{const lo=Math.floor(q*a.length/4),hi=Math.floor((q+1)*a.length/4);return {pairs:[lo,hi],aMedian:quantile(a.slice(lo,hi),.5),bMedian:quantile(b.slice(lo,hi),.5),...metrics(a.slice(lo,hi),b.slice(lo,hi))};}),
  autocorrelation:[1,2,4,8,16,32].filter(lag=>lag<a.length).map(lag=>({lag,a:autocorrelation(a,lag),b:autocorrelation(b,lag),pairedDelta:autocorrelation(delta,lag)})),
  pairedDeltaP95:quantile(delta,.95),note:'The p95 of paired differences is not the standard error of p95(B)-p95(A).'
};}
module.exports={analyze,acrossDraws,describeSeries,metrics,quantile,random,student95};
