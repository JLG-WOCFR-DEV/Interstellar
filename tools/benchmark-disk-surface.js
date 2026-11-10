#!/usr/bin/env node
'use strict';
// Alternate baseline/candidate frames so background load and thermal drift
// affect both versions. No capture or timestamp readback in measured frames.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const os=require('node:os'),{execFileSync}=require('node:child_process');
const F=require('./fixtures'),H=require('./browser-harness');
const before=path.resolve(process.env.BEFORE_DIR||'artifacts/disk-surface-2026-10-11/before');
const after=process.env.AFTER_DIR?path.resolve(process.env.AFTER_DIR):null;
const skyRes=Number(process.env.SKY_RES||1024);
const gpuProfile=process.env.GPU_PROFILE==='1';
const sharedGpuProcess=process.env.SHARED_GPU_PROCESS==='1';
const pairs=F.integer(process.env.PERF_PAIRS,63,'PERF_PAIRS',63,2047);
assert([1024,2048,4096].includes(skyRes),'SKY_RES must be 1024, 2048 or 4096');
const output=path.resolve(process.env.REPORT||'artifacts/disk-surface-2026-10-11/paired-costs.json');
assert(fs.existsSync(path.join(before,'index.html')),'BEFORE_DIR must contain the reference application');
if(after)assert(fs.existsSync(path.join(after,'index.html')),'AFTER_DIR must contain the candidate application');
const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,vig:true};
const specs=[
  {name:'film',w:1280,h:720,v:{...base,pitch:.060,doppler:false}},
  {name:'schwarzschild',w:1280,h:720,v:{...base,metric:'schwarzschild',spin:0}},
  {name:'kerr',w:1280,h:720,v:base},
  {name:'kerr-moving',w:1280,h:720,v:{...base,bundles:true},moving:true},
  {name:'compare',w:960,h:960,v:{...base,yaw:-.2439,pitch:.9294,dist:21.886,compare:true,bundles:true,jets:true}}
].filter(s=>!process.env.PERF_VIEWS||process.env.PERF_VIEWS.split(',').includes(s.name));
assert(specs.length,'at least one performance fixture');
const report={status:'running',pairs,protocol:`8 warm-up frames per version; ${pairs} alternating AB/BA pairs per pose; same pixels, time, steps and rays; manual completed frames without capture or timestamp queries; isolated test documents for high-resolution wall clocks.`,runs:[],costs:[],load:[]};
if(gpuProfile)report.protocol+=' Diagnostic override: timestamp queries enabled; this is not a frame-cost acceptance run.';
if(sharedGpuProcess)report.protocol+=' Both versions use the same browser/GPU process, separate fixture origins and contexts.';
function write(){fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');}
function distribution(values){const a=[...values].sort((x,y)=>x-y);return {median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1]};}
function observeLoad(api,view,phase){
  if(process.env.OBSERVE_LOAD!=='1')return;
  const sample={at:new Date().toISOString(),api,view,phase,loadAverage:os.loadavg(),freeMemoryMiB:Math.round(os.freemem()/1048576)};
  try{sample.processes=execFileSync('ps',['-axo','pid,ppid,%cpu,comm','-r'],{encoding:'utf8'}).trim().split('\n').slice(1,13).map(s=>{
    const m=s.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/);return m?{pid:Number(m[1]),ppid:Number(m[2]),cpu:Number(m[3]),command:path.basename(m[4])}:null;
  }).filter(Boolean);}catch(e){sample.error='Process metrics unavailable';}
  report.load.push(sample);write();
}
(async()=>{
  for(const api of F.options('browser').apis){
    const runs=[],pages=[];
    try{
      for(const phase of ['before','after']){
        const o=F.options('browser',{API:api,WIDTH:'1280',HEIGHT:'720',SAMPLES:'1'});
        o.materialTiming=true;o.isolatedTiming=true;o.timestamps=gpuProfile;if(phase==='before')o.sourceDir=before;else if(after)o.sourceDir=after;
        const run=await H.start(o,sharedGpuProcess?runs[0]?.browser:null);runs.push(run);
        if(sharedGpuProcess)assert.equal(run.browser,runs[0].browser,'shared timing browser');
        const page=await H.openApp(run,o,api);pages.push(page);
        const skyBakeMs=skyRes===1024?null:await page.evaluate(n=>{
          settings.skyRes=n;const start=performance.now(),levels=bakeSky(n),ms=performance.now()-start;
          renderer.setSky(levels);return ms;
        },skyRes);
        assert.equal(page.testHardware.software,false,'hardware GPU required');
        report.runs.push({phase,api,...run.metadata,skyRes,skyBakeMs,hardware:page.testHardware,bakeMs:await page.evaluate(()=>window.testDiskBakeMs)});write();
      }
      for(const spec of specs){
        const costs=[[],[]],deltas=[],gpuCosts=[[],[]],sceneCosts=[[],[]];
        for(const page of pages){
          await page.setViewportSize({width:spec.w,height:spec.h});await page.waitForTimeout(180);
          await page.evaluate(()=>clearTimeout(resizeTimer));
          const o=F.options('browser',{API:api,WIDTH:String(spec.w),HEIGHT:String(spec.h),SAMPLES:'1'});
          await H.prepare(page,o,spec.v);await page.evaluate(moving=>{dragging=moving;},!!spec.moving);
          assert.equal(await page.evaluate(()=>settings.paused),false,'timed frames must not hit converged-pause early exit');
          for(let i=0;i<8;i++)await H.render(page,1);
          H.check(page);
        }
        observeLoad(api,spec.name,'before');
        for(let pair=0;pair<pairs;pair++){
          const order=pair%2?[1,0]:[0,1],r=[];
          for(const i of order){
            r[i]=await H.render(pages[i],1,false,gpuProfile);costs[i].push(r[i].completionMs);
            if(r[i].gpuMs!==null)gpuCosts[i].push(r[i].gpuMs);
            if(r[i].gpuPassMs?.length)sceneCosts[i].push(r[i].gpuPassMs[0]);
          }
          assert.equal(r[0].state.steps,r[1].state.steps,'equal integration budget');
          assert.equal(r[0].state.bundleSamples,r[1].state.bundleSamples,'equal ray count');
          deltas.push(r[1].completionMs-r[0].completionMs);
        }
        const row={api,view:spec.name,canvas:[spec.w,spec.h],scene:await pages[0].evaluate(()=>renderer.sceneSize),steps:130,
          rays:await pages[0].evaluate(()=>window.fixture.last.bundleSamples),before:distribution(costs[0]),after:distribution(costs[1]),pairedDeltaMs:distribution(deltas),raw:{before:costs[0],after:costs[1]}};
        if(gpuProfile)row.gpuDiagnostic={envelope:gpuCosts.map(a=>a.length?distribution(a):null),scene:sceneCosts.map(a=>a.length?distribution(a):null)};
        row.acceptance={median:row.after.median<=row.before.median*1.05,p95:row.after.p95<=row.before.p95+1,
          webgpuGesture:api!=='webgpu'||spec.name!=='kerr-moving'||row.after.p95<16.7};
        report.costs.push(row);write();console.log(JSON.stringify({...row,raw:undefined}));
        observeLoad(api,spec.name,'after');
      }
      for(const page of pages)H.check(page);
    }finally{for(const run of runs)await run.close();}
  }
  report.status='measured';write();
  if(process.env.PERF_CONTRACT==='1'){
    assert(!gpuProfile,'timestamp diagnostics cannot validate the wall-clock performance contract');
    assert(report.costs.every(r=>Object.values(r.acceptance).every(Boolean)),'film performance contract: '+report.costs.filter(r=>!Object.values(r.acceptance).every(Boolean)).map(r=>r.api+'/'+r.view).join(', '));
    report.status='passed';write();
  }
})().catch(e=>{report.status='failed';report.error=String(e.message||e);write();console.error(e);process.exitCode=1;});
