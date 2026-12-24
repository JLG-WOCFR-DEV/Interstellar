#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const H = require('./browser-harness'), F = require('./fixtures');
const P = require('./physics-reference'), R = require('./trace-runner');
const {iscoR} = require('./disk-profile');

// Independent Cartesian RK4 trajectory and coordinate time from the null
// condition at each step (ingoing Kerr-Schild metric, past-directed root).
function reference(view, direction){
  const {pos,rot} = F.camera(view), n = P.norm(direction);
  const spin = view.spin/2;
  let ray = P.launch(pos, [0,1,2].map(i=>rot[i]*n[0]+rot[i+3]*n[1]+rot[i+6]*n[2]), spin);
  let elapsed = 0;
  const hits = [];
  const inner = iscoR(view.spin);
  function rate(s){
    const {f,k} = P.geometry(s.x,spin), v = P.derivative(s,spin).x;
    const b = f*P.dot(k,v), c = P.dot(v,v)+f*P.dot(k,v)**2;
    return c/(Math.sqrt(b*b+(1-f)*c)+b);
  }
  let startRate = rate(ray);
  while(elapsed < 120 && hits.length < 2 && Math.hypot(...ray.x)>1.1){
    const h = .01, next = P.step(ray,spin,h), endRate = rate(next);
    const dt = .5*h*(startRate+endRate);
    if(ray.x[1]*next.x[1]<0){
      const t = ray.x[1]/(ray.x[1]-next.x[1]);
      const r = P.geometry(ray.x.map((v,i)=>v+t*(next.x[i]-v)),spin).r;
      if(r>=inner && r<=9) hits.push(elapsed+t*dt);
    }
    elapsed += dt; ray = next; startRate = endRate;
  }
  assert.equal(hits.length,2,JSON.stringify({direction,hits}));
  return hits;
}
(async()=>{
  const o=F.options('stats'), run=await H.start(o);
  try{
    const page=await run.browser.newPage(); await page.goto(run.url+'/diagnostic');
    const view={...F.catalog[0],pitch:.35};

    for(const [metric,table] of [['schwarzschild',true],['schwarzschild',false],['kerr',false]]){
      // Without spin only Physique leaves Kerr's tracer.
      Object.assign(view,{metric,spin:metric==='kerr' ? .3 : 0,style:metric==='kerr' ? 'cinema' : 'physics'});
      const directions = metric === 'kerr' ? [[.07,-.20,-1],[.11,-.14,-1],[.15,-.08,-1]] :
        [[.07,-.18,-1],[.12,-.12,-1],[.16,-.04,-1]];
      const inputs=directions.map(direction=>({direction}));
      const refs=inputs.map(i=>reference(view,i.direction));
      const {records}=await R.trace(page,{...o,table},'webgpu',view,inputs,{delays:true,densityScale:0});
      records.forEach(({delays},i)=>{
        const ref=refs[i]; assert.equal(delays.length,2);
        for(const [a,b] of [[delays[0],ref[0]],[delays[1],ref[1]],[delays[1]-delays[0],ref[1]-ref[0]]]){
          assert(Math.abs(a/b-1)<.01,JSON.stringify({metric,table,i,delays,ref,a,b}));
        }
        console.log(JSON.stringify({metric,table,i,delays,ref}));
      });
    }
    // Neighbouring sight lines hit the disk just before and just after
    // periapsis (~4.25 Rs). Both table branches must meet continuously.
    Object.assign(view,{metric:'schwarzschild',spin:0,style:'physics'});
    const seam = [.00272,.00284].map(y=>({direction:[.28,y,-1]}));
    const {records}=await R.trace(page,{...o,table:true},'webgpu',view,seam,{delays:true,densityScale:0});
    const join = records.map(r=>r.delays[0]);
    assert(Math.abs(join[0]-join[1]) < .02, 'time discontinuity at periapsis: '+join);
    console.log(JSON.stringify({periapsisDelays:join}));
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
