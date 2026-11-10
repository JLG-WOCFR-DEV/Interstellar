#!/usr/bin/env node
'use strict';
// KC1b protocol v4. Every draw is a new browser with two fresh pages; decisions
// use the spread between draws. Other processes' GPU time is judged in windows
// just before and just after each draw, while our browser is closed.
// Smoke never qualifies a timing environment.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),S=require('./paired-performance-stats'),C=require('./kerr-timing-contract'),G=require('./kerr-quiet-gate'),U=require('./gpu-usage'),{loadSample}=require('./kerr-timing-pilot');
const root=path.resolve(__dirname,'..'),source=path.resolve(process.env.INPUT_DIR||'artifacts/kerr-cache-2026-10-17/reference/source');
const appFiles=['index.html','stars.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl'];
const toolFiles=['kerr-replicated-timing.js','kerr-timing-pilot.js','kerr-timing-contract.js','kerr-quiet-gate.js','gpu-usage.js','paired-performance-stats.js','browser-harness.js','fixtures.js'];
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
const hashes=()=>({applicationHashes:Object.fromEntries(appFiles.map(f=>[f,sha(path.join(source,f))])),toolHashes:Object.fromEntries(toolFiles.map(f=>[f,sha(path.join(root,'tools',f))]))});
function freeze(){
  const pilotFile=path.resolve(process.env.PILOT),file=path.resolve(process.env.MANIFEST),pilot=JSON.parse(fs.readFileSync(pilotFile));
  assert(!fs.existsSync(file),'A frozen manifest is never replaced');
  assert.equal(pilot.config.protocol,C.V4.protocol,'pilot from the same protocol');assert.equal(pilot.status,'pilot-sufficient','Only a sufficient pilot can open a control');
  const manifest={protocol:C.V4.protocol,frozenAt:new Date().toISOString(),draws:pilot.judgement.projectedDraws.perCell,pairs:C.V4.pairs,seed:C.V4.controlSeed,blockLength:16,
    rules:C.V4,gateLimits:G.limits,pilotReport:sha(pilotFile),...hashes()};
  fs.writeFileSync(file,JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({manifest:file,draws:manifest.draws}));
}
// Browser closed: everything on the GPU belongs to someone else.
async function foreignWindow(ms){const a=U.snapshot();await sleep(ms);return U.foreign(a,U.snapshot(),U.descendants());}
async function waitQuiet(deadline,log,enforce){
  for(;;){
    const gpu=await foreignWindow(C.V4.quiet.windowMs),{idle}=G.probe();
    const row={at:new Date().toISOString(),foreignGpu:gpu.share,top:gpu.top.slice(0,3),idle,quiet:gpu.share<=C.V4.quiet.foreignGpu&&idle>=C.V4.quiet.idle};
    log(row);if(row.quiet||!enforce)return row;
    assert(Date.now()<deadline,'no quiet window before the deadline');
    await sleep(20000);
  }
}
async function measure(c,slot,view,applicationHashes,before){
  const o={...F.options('browser',{API:slot.api,WIDTH:String(c.width),HEIGHT:String(c.height),SAMPLES:'1'}),sourceDir:source,isolatedTiming:true,views:c.views};
  const runs=[],pages={},row={...slot,startedAt:new Date().toISOString(),raw:{a:[],b:[],submitA:[],submitB:[]}};
  const start=U.snapshot();
  try{
    for(const version of slot.order){
      const run=await H.start(o,runs[0]?.browser);runs.push(run);
      assert.deepEqual(run.metadata.revision.applicationHashes,applicationHashes,'immutable A/A source');
      if(runs.length===2)assert.equal(run.browser,runs[0].browser,'one browser/GPU process');
      const page=await H.openApp(run,o,slot.api);pages[version]=page;
      assert.equal(page.testHardware.software,false,'hardware GPU required');assert.equal(page.testHardware.timing.crossOriginIsolated,true,'isolated high-resolution clock');
      await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},c.skyRes);
    }
    for(const version of slot.order){await H.prepare(pages[version],o,view);for(let i=0;i<c.warmup;i++)await H.render(pages[version],1);H.check(pages[version]);}
    let first,last;
    for(let pair=0;pair<c.pairs;pair++){
      const draws={};
      for(const version of pair%2?['B','A']:['A','B'])draws[version]=await H.render(pages[version],1);
      C.sameWorkload(draws.A.state,draws.B.state,view);first=first||draws.A.state;last=draws.A.state;
      row.raw.a.push(draws.A.completionMs);row.raw.b.push(draws.B.completionMs);row.raw.submitA.push(draws.A.submitMs);row.raw.submitB.push(draws.B.submitMs);
    }
    const moved=Math.hypot(...last.camPos.map((x,i)=>x-first.camPos[i]));
    assert(last.diskTime>first.diskTime,'animated disk clock');assert(view.expectedRays===1?moved>1e-4:moved===0,'real fixture motion');
    for(const version of slot.order)H.check(pages[version]);
    row.scene=pages.A.testHardware.sceneSize;row.cameraTravel=moved;row.hardware=pages.A.testHardware;row.browser=runs[0].metadata.browser;
  }finally{for(const run of [...runs].reverse())await run.close();}
  // Right after closing, as in v3: ps %cpu is a decaying average over the draw.
  const foreignCpu=U.foreignCpu(),during=U.foreign(start,U.snapshot(),U.descendants());
  await sleep(C.V4.after.settleMs);const after=await foreignWindow(C.V4.after.windowMs);
  Object.assign(row,{beforeGpu:before.foreignGpu,beforeTop:before.top,afterGpu:after.share,afterTop:after.top.slice(0,3),foreignCpu,
    duringGpu:during.share,duringTop:during.top.slice(0,3),duringNote:'recorded only; under our load the attribution inflates small foreign clients'});
  row.clean=C.clean(row);
  return row;
}
function analyze(c,report){
  // Smoke records cleanliness but never redoes a draw, so it stays a short rehearsal.
  const used=report.draws.filter(d=>d.clean||c.mode==='smoke');
  const cells=Object.keys(c.draws).map(name=>{
    const rows=used.filter(d=>d.api+'/'+d.view===name),draws=rows.map(d=>({a:d.raw.a,b:d.raw.b})),stats=S.acrossDraws(draws);
    assert.equal(rows.length,c.draws[name],'every planned draw measured cleanly');
    const opened=first=>rows.filter(d=>d.order[0]===first).map(d=>Math.log(S.metrics(d.raw.a,d.raw.b).medianRatio)),mean=v=>Math.exp(v.reduce((s,x)=>s+x,0)/v.length);
    return {cell:name,...stats,drift:C.drift(draws),order:{aFirst:mean(opened('A')),bFirst:mean(opened('B'))},
      within:rows.map(d=>{const s=S.analyze(d.raw.a,d.raw.b,{blockLength:16,repetitions:c.bootstrapRepetitions,seed:c.seed});return {draw:d.draw,lower:s.ci.medianRatio.lower,upper:s.ci.medianRatio.upper};})};
  });
  const common=C.judge(cells,report.campaign);
  return {cells,judgement:c.mode==='control'?{...common,...C.judgeControl(cells,common),draws:c.draws}:{...common,projectedDraws:C.planDraws(cells)}};
}
async function main(){
  if(process.env.MODE==='freeze')return freeze();
  const manifest=process.env.MANIFEST?JSON.parse(fs.readFileSync(path.resolve(process.env.MANIFEST))):null,c=C.replicatedOptions(process.env,manifest);
  const out=path.resolve(process.env.OUTPUT_DIR),output=path.join(out,'report.json');assert(!fs.existsSync(output),'Output already exists: use a new campaign directory');
  const {applicationHashes,toolHashes}=hashes();
  if(c.mode==='control'){assert.deepEqual(applicationHashes,manifest.applicationHashes,'manifest source changed');assert.deepEqual(toolHashes,manifest.toolHashes,'manifest tools changed');}
  const queue=C.schedule(c),deadline=Date.now()+C.V4.quiet.waitHours*36e5;
  const report={schema:4,status:'running',purpose:c.mode==='smoke'?'Functional rehearsal only; no performance acceptance':c.mode==='pilot'?'Replicated A/A pilot; a distinct preregistered control is still required':'Preregistered A/A control',
    config:c,source,applicationHashes,toolHashes,manifest,campaign:{planned:queue.length,redone:0,maxRedone:Math.ceil(C.V4.maxRedone*queue.length)},draws:[],quiet:[],load:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>{fs.writeFileSync(output+'.tmp',JSON.stringify(report,null,1)+'\n');fs.renameSync(output+'.tmp',output);};write();
  try{
    for(let i=0;i<queue.length;i++){
      const slot=queue[i];
      const before=await waitQuiet(deadline,row=>{report.quiet.push(row);write();},c.mode!=='smoke');
      const row=await measure(c,slot,c.views.find(v=>v.name===slot.view),applicationHashes,before);
      report.draws.push(row);report.load.push(loadSample(slot.api,slot.view,'after-draw'));
      // A dirty draw is kept in the report, left out of the analysis and measured again at the end.
      if(!row.clean&&c.mode!=='smoke'){report.campaign.redone++;queue.push(slot);}
      write();
      console.log(JSON.stringify({done:report.draws.length,of:queue.length,api:slot.api,view:slot.view,draw:slot.draw,order:slot.order.join(''),...S.metrics(row.raw.a,row.raw.b),beforeGpu:+row.beforeGpu.toFixed(3),afterGpu:+row.afterGpu.toFixed(3),duringGpu:+row.duringGpu.toFixed(3),foreignCpu:Math.round(row.foreignCpu),clean:row.clean}));
      if(report.campaign.redone>report.campaign.maxRedone)break;
    }
    for(const f of appFiles)assert.equal(sha(path.join(source,f)),applicationHashes[f],'source changed during measurement');
    if(report.campaign.redone>report.campaign.maxRedone){report.status=c.mode==='control'?'control-inconclusive':'pilot-insufficient';report.reason='too many draws disturbed by other processes';}
    else{
      Object.assign(report,analyze(c,report));
      const j=report.judgement;
      report.status={smoke:'functional-passed',pilot:j.passed&&j.projectedDraws.total?'pilot-sufficient':'pilot-insufficient',control:j.passed?'control-passed':'control-inconclusive'}[c.mode];
    }
    report.acceptance=c.mode==='control'&&report.status==='control-passed'?'ab-allowed':'not-evaluated';write();
    console.log(JSON.stringify({status:report.status,reason:report.reason,judgement:report.judgement,report:output}));
  }catch(e){report.status='failed';report.error=String(e.stack||e);write();throw e;}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
