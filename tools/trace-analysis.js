'use strict';
const assert=require('node:assert/strict');
const names=['unresolved','captured','escaped','absorbed','invalid'];
function distribution(xs){const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);if(!a.length)return null;const q=p=>a[Math.min(a.length-1,Math.floor((a.length-1)*p))];return {min:a[0],median:q(.5),p95:q(.95),max:a.at(-1)};}
function summarize(records){
  assert(records.length,'empty ray grid');const counts=Object.fromEntries(names.map(n=>[n,0]));let rejects=0,attempts=0;
  for(const r of records){
    assert(Number.isInteger(r.status)&&names[r.status],'unknown ray status');counts[names[r.status]]++;
    for(const k of ['attempts','accepted','rejected','terminalChecks'])assert(Number.isInteger(r[k])&&r[k]>=0,'invalid '+k);
    assert.equal(r.attempts,r.accepted+r.rejected+r.terminalChecks);
    assert(r.linear.every(Number.isFinite),'non-finite radiance');
    for(let i=0;i<3;i++)assert(Math.abs(r.linear[i]-r.disk[i]-r.art[i]-r.sky[i])<2e-5*Math.max(1,Math.abs(r.linear[i])),'linear channels do not reconstruct total');
    attempts+=r.attempts;rejects+=r.rejected;
  }
  assert.equal(Object.values(counts).reduce((a,b)=>a+b),records.length);
  const unresolved=records.filter(r=>r.status===0);
  return {samples:records.length,counts,status:Object.fromEntries(names.map(n=>[n,counts[n]/records.length])),
    attempts:distribution(records.map(r=>r.attempts)),rejectRate:attempts?rejects/attempts:null,
    finalRadius:distribution(records.map(r=>r.radius)),absInvariant:distribution(records.map(r=>Math.abs(r.invariant))),
    transmission:distribution(records.map(r=>r.transmission)),planeCrossings:distribution(records.map(r=>r.planeCrossings)),
    unresolved:{transmission:distribution(unresolved.map(r=>r.transmission)),diskLuminance:distribution(unresolved.map(r=>.2126*r.disk[0]+.7152*r.disk[1]+.0722*r.disk[2]))}};
}
function linearError(a,b,W){
  assert.equal(a.length,b.length);const critical=new Set();
  for(const rays of [a,b])for(let i=0;i<rays.length;i++)for(const j of [i%W<W-1?i+1:-1,i+W])if(j>=0&&j<rays.length&&rays[i].status!==rays[j].status){critical.add(i);critical.add(j);}
  const metric=(key,mask)=>{let n=0,sq=0,ref=0,max=0;for(let i=0;i<a.length;i++){if(mask&&!mask.has(i))continue;for(let c=0;c<3;c++){const d=a[i][key][c]-b[i][key][c];sq+=d*d;ref+=b[i][key][c]**2;max=Math.max(max,Math.abs(d));n++;}}return n?{samples:n/3,rmse:Math.sqrt(sq/n),relativeL2:ref>1e-20?Math.sqrt(sq/ref):null,max}:null;};
  return {space:'linear scene radiance; unit-white diagnostic sky; no exposure, history or post-processing',
    total:metric('linear'),disk:metric('disk'),artisticRing:metric('art'),sky:metric('sky'),criticalBoundary:metric('linear',critical),
    boundaryDefinition:'4-neighbor terminal-status transitions in either image; diagnostic proxy, not an analytic critical curve',
    displayed:null,displayedReason:'Measured separately by test:table on the real star field and production post-processing.'};
}
module.exports={summarize,linearError,distribution};
