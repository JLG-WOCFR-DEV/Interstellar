#!/usr/bin/env node
'use strict';
// AM2 large-effect timing, outside KC1b. Measures the cost ratio B/A of two
// variants (two INPUT_DIRs, or one page switch set by page.evaluate) on two
// pages of the same browser, frames alternated, over several draws of fresh
// page pairs; one-sided 95 % Student bounds between draws (acrossDraws).
// Verdict on the B/A median ratio: "gain" if the upper bound <= 0.85,
// "regression" if the lower bound >= 1.05, otherwise "inconclusive". An A/A
// control precedes every campaign in the same run; unless it is inconclusive
// with a point ratio within 1 +/- 0.05, the campaign is invalid and no A/B
// verdict is rendered. Machine load is recorded, never gated, no draw redone.
// It cannot validate a difference of a few per cent (KC1b's 5 % target): a
// small gain or regression always comes out "inconclusive". It does not
// replace KC1b.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const S=require('./paired-performance-stats');

// Fixed by the plan (AMELIORATION-2026-11.md, AM2); never tuned on results.
// aaMaxBias was fixed on 11 November before the first render: a page-pair
// offset of 5 % equals the regression margin, so a larger A/A offset could by
// itself produce a regression verdict on an unchanged program.
// minDraws is the floor of the Student bounds (3 degrees of freedom);
// minPairs keeps a per-draw median from resting on a handful of frames.
const LIMITS=Object.freeze({gainUpper:.85,regressionLower:1.05,aaMaxBias:.05,minDraws:4,minPairs:16});

// Campaign plan, fixed on 11 November before the first render. One campaign
// per API: 8 A/A draws then 8 A/B draws (even counts balance which page opens
// first), 64 alternated frame pairs per draw after 12 warm-up frames per page,
// 1280x720 Medium, film view in a yaw drag. Aim: A/A + A/B on both APIs in
// under 15 minutes. DRAWS, PAIRS, WARMUP, WIDTH, HEIGHT and API may reduce it
// for a short rehearsal; a reduced run is labelled "short" in its report.
const PLAN=Object.freeze({draws:8,pairs:64,warmup:12,width:1280,height:720,quality:'medium',apis:['webgl2','webgpu']});

// Views, each in a horizontal rotation gesture (production accumulation,
// animated disk, one ray per pixel while dragging). VIEWS=a,b selects others.
const VIEWS=Object.freeze({
  'film-yaw':{fixture:'kerr-far',pitch:.06,film:true},
  'inclined-yaw':{fixture:'kerr-far',pitch:.4,film:true},
  'schwarzschild-yaw':{fixture:'schwarzschild-far',film:true},
  'physics-yaw':{fixture:'kerr-zero-physics',film:false}
});
const DEFAULT_VIEWS=['film-yaw'],YAW_RATE=.15;

const finitePositive=x=>Number.isFinite(x)&&x>0;
// Pure verdict on draws [{a:[ms],b:[ms]}]. Any missing, short or non-finite
// draw, a draw count below the floor or different from the plan, gives
// "inconclusive": incomplete data never yields a gain or a regression.
function verdict(draws,{planned=null,limits=LIMITS}={}){
  const problems=[];
  if(!Array.isArray(draws))return {verdict:'inconclusive',reason:'insufficient data: no draws',k:0,ratio:null,lower:null,upper:null};
  if(planned!==null&&draws.length!==planned)problems.push(`${draws.length} of ${planned} planned draws`);
  if(draws.length<limits.minDraws)problems.push(`${draws.length} draws, at least ${limits.minDraws} needed`);
  draws.forEach((d,i)=>{
    const ok=d&&Array.isArray(d.a)&&Array.isArray(d.b)&&d.a.length===d.b.length&&d.a.length>=limits.minPairs&&d.a.every(finitePositive)&&d.b.every(finitePositive);
    if(!ok)problems.push(`draw ${i} missing, unpaired, shorter than ${limits.minPairs} pairs or not finite`);
  });
  if(problems.length)return {verdict:'inconclusive',reason:'insufficient data: '+problems.join('; '),k:draws.length,ratio:null,lower:null,upper:null};
  const s=S.acrossDraws(draws.map(d=>({a:d.a,b:d.b}))),{lower,upper}=s.ci.medianRatio,ratio=s.point.medianRatio;
  const base={k:s.k,ratio,lower,upper,sdLogRatio:s.sd.logMedianRatio,perDraw:draws.map(d=>S.metrics(d.a,d.b).medianRatio),
    method:s.method,oneSidedConfidence:s.oneSidedConfidence};
  if(![ratio,lower,upper].every(Number.isFinite))return {...base,verdict:'inconclusive',reason:'non-finite bounds'};
  if(upper<=limits.gainUpper)return {...base,verdict:'gain',reason:`upper bound ${upper.toFixed(3)} <= ${limits.gainUpper}`};
  if(lower>=limits.regressionLower)return {...base,verdict:'regression',reason:`lower bound ${lower.toFixed(3)} >= ${limits.regressionLower}`};
  return {...base,verdict:'inconclusive',reason:`bounds [${lower.toFixed(3)}, ${upper.toFixed(3)}] cross neither ${limits.gainUpper} nor ${limits.regressionLower}`};
}
// Pure campaign judgement: the A/A control decides whether the A/B verdict is
// rendered at all.
function judgeCampaign(aaDraws,abDraws,{planned=null,limits=LIMITS}={}){
  const aa=verdict(aaDraws,{planned,limits}),problems=[];
  if(aa.verdict!=='inconclusive')problems.push(`A/A verdict "${aa.verdict}"`);
  if(aa.ratio===null)problems.push('A/A without a ratio ('+aa.reason+')');
  else if(Math.abs(aa.ratio-1)>limits.aaMaxBias)problems.push(`A/A ratio ${aa.ratio.toFixed(3)} outside 1 +/- ${limits.aaMaxBias}`);
  if(problems.length)return {status:'invalid',reason:problems.join('; '),aa,ab:null};
  return {status:'valid',aa,ab:verdict(abDraws,{planned,limits})};
}

// ---------------------------------------------------------------- browser --
function integerEnv(name,fallback,min,max){
  const v=process.env[name]===undefined?fallback:Number(process.env[name]);
  assert(Number.isInteger(v)&&v>=min&&v<=max,`${name} must be an integer in [${min}, ${max}]`);return v;
}
function config(env=process.env){
  const F=require('./fixtures');
  const draws=integerEnv('DRAWS',PLAN.draws,LIMITS.minDraws,64),pairs=integerEnv('PAIRS',PLAN.pairs,LIMITS.minPairs,1024),warmup=integerEnv('WARMUP',PLAN.warmup,1,256);
  assert(draws%2===0,'DRAWS must be even: the opening order alternates by draw');
  const width=integerEnv('WIDTH',PLAN.width,64,4096),height=integerEnv('HEIGHT',PLAN.height,64,4096);
  const apis=env.API?env.API.split(','):PLAN.apis;apis.forEach(a=>assert(PLAN.apis.includes(a),'unknown API: '+a));
  const names=env.VIEWS?env.VIEWS.split(','):DEFAULT_VIEWS;names.forEach(n=>assert(VIEWS[n],'unknown view: '+n));
  const views=names.map(name=>{
    const d=VIEWS[name],v=F.catalog.find(x=>x.name===d.fixture);
    return {...v,...(d.pitch===undefined?{}:{pitch:d.pitch}),...(d.film?{expo:.25,vig:true,doppler:false}:{}),
      name,time:6,bundles:true,speed:1,paused:false,diskAnimated:true,accumulationMode:'production',cameraYawRate:YAW_RATE,expectedRays:1};
  });
  // Variants: two source directories, or one page switch (default
  // temporalStabilization false for A, true for B).
  let variants,mode;
  if(env.INPUT_DIR_A||env.INPUT_DIR_B){
    assert(env.INPUT_DIR_A&&env.INPUT_DIR_B,'INPUT_DIR_A and INPUT_DIR_B go together');assert(!env.SWITCH,'either source directories or a page switch');
    mode='directories';
    variants={A:{sourceDir:path.resolve(env.INPUT_DIR_A)},B:{sourceDir:path.resolve(env.INPUT_DIR_B)}};
    for(const v of Object.values(variants))assert(fs.existsSync(path.join(v.sourceDir,'index.html')),'no index.html in '+v.sourceDir);
  }else{
    mode='switch';
    const name=env.SWITCH||'temporalStabilization';assert(/^[A-Za-z_$][\w$]*$/.test(name),'SWITCH must be a page global name');
    const parse=(x,fallback)=>x===undefined?fallback:JSON.parse(x);
    const sourceDir=env.INPUT_DIR?path.resolve(env.INPUT_DIR):null;
    variants={A:{sourceDir,switch:name,value:parse(env.SWITCH_A,false)},B:{sourceDir,switch:name,value:parse(env.SWITCH_B,true)}};
    assert.notDeepEqual(variants.A.value,variants.B.value,'A and B switch values must differ');
  }
  const o=F.options('browser',{API:apis[0],WIDTH:String(width),HEIGHT:String(height),QUALITY:PLAN.quality,SAMPLES:'1'});
  const short=draws<PLAN.draws||pairs<PLAN.pairs||warmup<PLAN.warmup||width<PLAN.width||height<PLAN.height||apis.length<PLAN.apis.length;
  return {draws,pairs,warmup,width,height,apis,views,mode,variants,o,short,plan:PLAN,limits:LIMITS,yawRate:YAW_RATE};
}
const workloadFields=['steps','bundleSamples','diskTime','sampleCount','camPos','camRot','focal','kerr','spin','style'];
function sameWorkload(a,b,c,view){
  if(c.mode==='switch')return require('./kerr-timing-contract').sameWorkload(a,b,view);
  // Different builds may add state fields: compare only the pose and budget.
  for(const f of workloadFields)assert.deepEqual(a[f],b[f],'unequal workload: '+f);
  assert.equal(a.bundleSamples,view.expectedRays,'native ray regime');
}
async function setSwitch(page,name,value){
  await page.evaluate(({name,value})=>{(0,eval)(name+'='+JSON.stringify(value));},{name,value});
  const now=await page.evaluate(name=>(0,eval)(name),name);
  assert.deepEqual(now,value,'page switch '+name+' applied');
}
function loadAverage(){return os.loadavg().map(x=>+x.toFixed(2));}
async function measureDraw(c,api,view,phase,draw){
  const H=require('./browser-harness'),U=require('./gpu-usage');
  const order=draw%2?['B','A']:['A','B'],variantOf={A:'A',B:phase==='aa'?'A':'B'};
  const row={api,view:view.name,phase,draw,order,variants:{A:variantOf.A,B:variantOf.B},startedAt:new Date().toISOString(),a:[],b:[],submitA:[],submitB:[],
    load:{loadAverageBefore:loadAverage()}};
  const t0=Date.now(),start=U.snapshot(),runs=[],pages={},stabilize={A:[],B:[]};
  try{
    for(const slot of order){
      const v=c.variants[variantOf[slot]],o={...c.o,...(v.sourceDir?{sourceDir:v.sourceDir}:{}),isolatedTiming:true,views:[view]};
      const run=await H.start(o,runs[0]?.browser);runs.push(run);
      if(runs.length===2)assert.equal(run.browser,runs[0].browser,'one browser for both pages');
      const page=await H.openApp(run,o,api);pages[slot]=page;
      assert.equal(page.testHardware.software,false,'hardware GPU required');
      assert.equal(page.testHardware.timing.crossOriginIsolated,true,'isolated high-resolution clock');
      if(v.switch)await setSwitch(page,v.switch,v.value);
      row.hashes=row.hashes||{};row.hashes[slot]=run.metadata.revision.applicationHashes;
    }
    if(phase==='aa')assert.deepEqual(row.hashes.A,row.hashes.B,'A/A pages serve the same source');
    for(const slot of order){await H.prepare(pages[slot],c.o,view);for(let i=0;i<c.warmup;i++)await H.render(pages[slot],1);H.check(pages[slot]);}
    let first,last;
    for(let pair=0;pair<c.pairs;pair++){
      const r={};
      for(const slot of pair%2?['B','A']:['A','B'])r[slot]=await H.render(pages[slot],1);
      sameWorkload(r.A.state,r.B.state,c,view);first=first||r.A.state;last=r.A.state;
      for(const slot of ['A','B'])stabilize[slot].push(!!r[slot].state.stabilize);
      row.a.push(r.A.completionMs);row.b.push(r.B.completionMs);row.submitA.push(r.A.submitMs);row.submitB.push(r.B.submitMs);
    }
    const moved=Math.hypot(...last.camPos.map((x,i)=>x-first.camPos[i]));
    assert(last.diskTime>first.diskTime,'animated disk clock');assert(moved>1e-4,'real rotation gesture');
    for(const slot of order)H.check(pages[slot]);
    row.stabilizedFrames={A:stabilize.A.filter(Boolean).length,B:stabilize.B.filter(Boolean).length,of:c.pairs};
    if(c.mode==='switch'&&c.variants.A.switch==='temporalStabilization')for(const slot of ['A','B']){
      const want=c.variants[variantOf[slot]].value;assert(stabilize[slot].every(s=>s===!!want),`page ${slot}: stabilisation ${want?'on':'off'} on every measured frame`);
    }
    row.scene=pages.A.testHardware.sceneSize;row.adapter=pages.A.testHardware.adapter;row.browser=runs[0].metadata.browser;row.cameraTravel=moved;
  }finally{for(const run of [...runs].reverse())await run.close();}
  // Recorded only. During our draw, the per-process attribution credits small
  // foreign clients with part of our own load (KC1b v4); it gates nothing.
  Object.assign(row.load,{foreignGpu:U.foreign(start,U.snapshot(),U.descendants()),foreignCpu:U.foreignCpu(),loadAverageAfter:loadAverage(),
    freeMemoryMiB:Math.round(os.freemem()/1048576)});
  row.load.foreignGpu.top=row.load.foreignGpu.top.slice(0,3);
  row.seconds=(Date.now()-t0)/1000;
  return row;
}
const median=v=>v.length?S.quantile(v,.5):null;
function loadSummary(rows){
  const g=rows.map(r=>r.load.foreignGpu.share),cpu=rows.map(r=>r.load.foreignCpu),la=rows.map(r=>r.load.loadAverageAfter[0]);
  const names={};for(const r of rows)for(const t of r.load.foreignGpu.top)names[t.name]=Math.max(names[t.name]||0,t.share);
  return {foreignGpuShare:{median:median(g),max:Math.max(...g)},foreignCpuPercent:{median:median(cpu),max:Math.max(...cpu)},loadAverage1m:{median:median(la),max:Math.max(...la)},
    topForeignGpu:Object.entries(names).sort((x,y)=>y[1]-x[1]).slice(0,5).map(([name,share])=>({name,maxShare:+share.toFixed(3)}))};
}
async function main(){
  const c=config();
  assert(process.env.OUTPUT_DIR,'OUTPUT_DIR is required (a new campaign directory)');
  const out=path.resolve(process.env.OUTPUT_DIR),file=path.join(out,'report.json');assert(!fs.existsSync(file),'Output already exists: use a new campaign directory');
  const report={schema:1,tool:'large-effect-timing',status:'running',
    purpose:c.short?'Short rehearsal: reduced plan, verdicts carry no decision value':'Large-effect cost ratio B/A; cannot validate a few per cent; does not replace KC1b',
    short:c.short,limits:LIMITS,plan:PLAN,config:{draws:c.draws,pairs:c.pairs,warmup:c.warmup,width:c.width,height:c.height,quality:PLAN.quality,apis:c.apis,
      views:c.views.map(v=>({name:v.name,fixture:v.metric+'/'+v.style,pitch:v.pitch,dist:v.dist,yawRate:v.cameraYawRate})),mode:c.mode,variants:c.variants,gpuArgs:process.env.GPU_ARGS||null},
    startedAt:new Date().toISOString(),draws:[],campaigns:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>{fs.writeFileSync(file+'.tmp',JSON.stringify(report,null,1)+'\n');fs.renameSync(file+'.tmp',file);};write();
  const t0=Date.now();
  try{
    for(const api of c.apis)for(const view of c.views){
      const rows={aa:[],ab:[]};
      // The A/A control comes first, in the same run, with the same settings.
      for(const phase of ['aa','ab'])for(let draw=0;draw<c.draws;draw++){
        const row=await measureDraw(c,api,view,phase,draw);rows[phase].push(row);report.draws.push(row);write();
        console.log(JSON.stringify({api,view:view.name,phase,draw,order:row.order.join(''),ratio:+S.metrics(row.a,row.b).medianRatio.toFixed(4),
          aMedianMs:+S.quantile(row.a,.5).toFixed(3),foreignGpu:+row.load.foreignGpu.share.toFixed(3),foreignCpu:Math.round(row.load.foreignCpu),seconds:+row.seconds.toFixed(1)}));
      }
      const j=judgeCampaign(rows.aa,rows.ab,{planned:c.draws});
      const campaign={api,view:view.name,...j,load:loadSummary([...rows.aa,...rows.ab]),seconds:[...rows.aa,...rows.ab].reduce((s,r)=>s+r.seconds,0)};
      report.campaigns.push(campaign);write();
      console.log(JSON.stringify({api,view:view.name,status:j.status,reason:j.reason,aa:{verdict:j.aa.verdict,ratio:j.aa.ratio,lower:j.aa.lower,upper:j.aa.upper},
        ab:j.ab&&{verdict:j.ab.verdict,ratio:j.ab.ratio,lower:j.ab.lower,upper:j.ab.upper}}));
    }
    report.status='complete';report.finishedAt=new Date().toISOString();report.seconds=(Date.now()-t0)/1000;write();
    console.log(JSON.stringify({status:report.status,seconds:report.seconds,report:file}));
  }catch(e){report.status='failed';report.error=String(e.stack||e);write();throw e;}
}
module.exports={LIMITS,PLAN,VIEWS,verdict,judgeCampaign};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
