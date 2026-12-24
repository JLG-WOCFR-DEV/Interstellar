#!/usr/bin/env node
'use strict';
// Early plunge termination against the full plunge, on whole ray grids.
// A stopped ray must keep its classification, transmission and linear light
// bit for bit. Rays stopped above the cutoff cylinder (the Mino-time race) are
// then continued in f64 with small RK4 steps: they must fall monotonically to
// the stop radius without entering the emitting slab.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),R=require('./trace-runner'),P=require('./physics-reference');
const diskSpinConstants=require('./scene-uniforms');
const base=F.catalog.find(v=>v.name==='kerr-far');
const views=[
  F.catalog.find(v=>v.name==='kerr-high-spin'),
  F.catalog.find(v=>v.name==='kerr-high-physics'),
  F.catalog.find(v=>v.name==='kerr-near'),
  F.catalog.find(v=>v.name==='kerr-far'),
  {...base,name:'spin-0.9-close',spin:.9,dist:3,pitch:.6},
  {...base,name:'spin-0.998-grazing',spin:.998,dist:6,pitch:.25},
  {...base,name:'spin-0.998-polar-physics',spin:.998,dist:2,pitch:1.4,style:'physics'},
  {...base,name:'spin-0.3-close',spin:.3,dist:2.5,pitch:.8}
];
function slabHalfHeight(x){
  const rho=Math.hypot(x[0],x[2]),t=Math.min(Math.max((Math.min(rho,9)-3)/6,0),1);
  // The falling gas swells by up to .018 (FALL_SWELL) towards the hole.
  const near=Math.min(Math.max((2.1-Math.min(rho,9))/1.2,0),1),swell=.018*near*near*(3-2*near);
  return Math.max(.02,3*(Math.max(rho,.2)*(.01+.02*t)+swell));
}
// Continue a stopped GPU state in f64 down to the stop radius rs.
function continuation(record,a,rs){
  let s={x:record.x.map(Number),p:record.p.map(Number),pt:record.pt},r=P.geometry(s.x,a).r,clearance=Math.abs(s.x[1])/slabHalfHeight(s.x),steps=0;
  while(r>rs){
    const d=P.derivative(s,a),h=Math.min(.004,.002*r/Math.max(Math.hypot(...d.x),.15));
    const next=P.step(s,a,h),rn=P.geometry(next.x,a).r;
    assert(rn<r,'radial turn after an early stop');
    clearance=Math.min(clearance,Math.abs(next.x[1])/slabHalfHeight(next.x));
    s=next;r=rn;steps++;
    assert(steps<2e6,'f64 continuation budget');
  }
  return {clearance,steps};
}
(async()=>{
  const o=F.options('stats'),W=F.integer(process.env.GRID_WIDTH,48,'GRID_WIDTH',1,128),Hh=F.integer(process.env.GRID_HEIGHT,27,'GRID_HEIGHT',1,128);
  const run=await H.start(o),report={...run.metadata,grid:[W,Hh],results:[]};
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    for(const api of o.apis)for(const view of views){
      const inputs=R.rays({...o,views:[view]},W,Hh);
      const shortcut=(await R.trace(page,o,api,view,inputs,{budget:4096})).records;
      const full=(await R.trace(page,o,api,view,inputs,{budget:4096,fullPlunge:true})).records;
      const a=view.spin/2,rp=.5+Math.sqrt(.25-a*a),inner=diskSpinConstants(Math.fround(view.spin))[0];
      const cutoff2=.94*.94*(inner*inner+a*a)-a*a,rs=Math.max(Math.sqrt(Math.max(cutoff2,0)),rp+.008);
      const row={name:view.name,api,rays:inputs.length,stopped:0,cylinder:0,race:0,savedAttempts:0,fullAttempts:0,minClearance:Infinity,f64Steps:0};
      shortcut.forEach((s,i)=>{
        const f=full[i];
        row.fullAttempts+=f.attempts;
        assert.equal(s.status,f.status,view.name+' classification '+i);
        assert.equal(s.transmission,f.transmission,view.name+' transmission '+i);
        assert.deepEqual(s.linear,f.linear,view.name+' linear light '+i);
        if(s.accepted===f.accepted)return;
        assert.equal(s.status,1,'only captured rays stop early');
        assert(s.accepted<f.accepted,'an early stop saves steps');
        row.stopped++;row.savedAttempts+=f.attempts-s.attempts;
        if(s.radius*s.radius<cutoff2){row.cylinder++;return;}
        row.race++;
        const c=continuation(s,a,rs);
        row.minClearance=Math.min(row.minClearance,c.clearance);row.f64Steps+=c.steps;
        assert(c.clearance>1,view.name+' f64 continuation enters the emitting slab '+i);
      });
      report.results.push(row);console.log(JSON.stringify(row));
    }
    assert(report.results.some(r=>r.race>0),'the Mino-time race stops some rays');
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
