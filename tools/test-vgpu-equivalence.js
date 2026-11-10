#!/usr/bin/env node
'use strict';
// Image equivalence for cost-only shader changes, including ray bundles,
// Physics, a dark sky and comparison layouts. Uses the repeatability tolerance.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const before=path.resolve(process.env.BEFORE_DIR||'artifacts/vgpu-2026-10-16/combined-source');
const output=process.env.REPORT||'artifacts/vgpu-2026-10-16/equivalence.json';
const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,time:98.57};
const specs=[
  {name:'one-ray',v:{...base,rays:1}},
  {name:'two-rays',v:{...base,rays:2,bundles:true}},
  {name:'four-rays',v:{...base,rays:4,bundles:true}},
  {name:'physics',v:{...base,rays:1,style:'physics'}},
  {name:'stars-off',v:{...base,rays:1,stars:false}},
  {name:'compare',v:{...base,rays:2,bundles:true,compare:true,jets:true,pitch:.5}},
  {name:'portrait',v:{...base,rays:1,compare:true},width:390,height:844}
];
const report={status:'running',runs:[],checks:[]},images=new Map();
function write(){fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');}
(async()=>{
  for(const api of ['webgl2','webgpu'])for(const phase of ['before','after']){
    const o=F.options('browser',{API:api,WIDTH:'640',HEIGHT:'360',SAMPLES:'8'});
    if(phase==='before')o.sourceDir=before;
    const run=await H.start(o);report.runs.push({phase,api,...run.metadata});write();
    try{
      const page=await H.openApp(run,o,api);assert.equal(page.testHardware.software,false);
      let wrapped=false;
      for(const spec of specs){
        const width=spec.width||640,height=spec.height||360;
        await page.setViewportSize({width,height});await page.waitForTimeout(180);
        await page.evaluate(()=>clearTimeout(resizeTimer));
        await H.prepare(page,{...o,width,height},spec.v);
        if(!wrapped){
          await page.evaluate(()=>{
            const draw=window.originalDraw;
            window.originalDraw=state=>{
              state.bundleSamples=window.fixture.v.rays;
              window.fixture.last.bundleSamples=state.bundleSamples;
              draw(state);
            };
          });wrapped=true;
        }
        const capture=await H.render(page,8,true),rgb=Buffer.from(capture.b64,'base64');
        assert.equal(capture.state.bundleSamples,spec.v.rays);
        const key=api+'/'+spec.name;
        if(phase==='before')images.set(key,rgb);
        else{
          const delta=H.imageStats(images.get(key),rgb);
          const row={api,view:spec.name,...delta,pass:delta.rmse<=.1&&delta.max<=1};
          report.checks.push(row);console.log(JSON.stringify(row));write();
        }
      }
      H.check(page);
    }finally{await run.close();}
  }
  report.status=report.checks.every(c=>c.pass)?'passed':'failed';write();
  assert.equal(report.status,'passed','cost optimization must preserve images');
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
