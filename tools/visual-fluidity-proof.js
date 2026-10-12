#!/usr/bin/env node
'use strict';
// Paired images and GPU costs against a snapshot of the user's working tree.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const F = require('./fixtures'), H = require('./browser-harness');
const out = path.resolve(process.env.OUTPUT_DIR || 'artifacts/visual-fluidity');
const before = path.resolve(process.env.BEFORE_DIR || path.join(out,'before'));
const preserve = process.env.PRESERVE_DIR ? path.resolve(process.env.PRESERVE_DIR) : null;
assert(fs.existsSync(path.join(before,'index.html')),'BEFORE_DIR must contain the pre-change working tree');
fs.mkdirSync(out,{recursive:true});
const base = name => ({...F.catalog.find(v=>v.name===name),expo:.25,vig:true});
const specs = [
  {key:'film',w:1280,h:720,v:{...base('kerr-far'),pitch:.060,doppler:false},timed:true},
  {key:'film-mobile',w:390,h:844,v:{...base('kerr-far'),pitch:.060,doppler:false}},
  {key:'schwarzschild',w:1280,h:720,v:base('schwarzschild-far'),timed:true},
  {key:'kerr',w:1280,h:720,v:base('kerr-far'),timed:true},
  {key:'mobile',w:390,h:844,v:base('schwarzschild-far')},
  {key:'jets',w:1280,h:720,v:{...base('kerr-far'),pitch:.55,jets:true},timed:true},
  {key:'compare',w:960,h:960,v:{...base('kerr-far'),yaw:-.2439,pitch:.9294,dist:21.886,compare:true,bundles:true,jets:true},timed:true},
  {key:'high-spin',w:640,h:360,v:base('kerr-high-spin'),timed:true},
  {key:'physics-sch',w:640,h:360,v:base('schwarzschild-physics'),physical:true},
  {key:'physics-kerr',w:640,h:360,v:base('kerr-high-physics'),physical:true}
];
const report = {status:'running',protocol:'Identical poses, dimensions, steps and samples before/after; no captures in timed frames. Moving Kerr uses one ray in both versions.',runs:[],images:[],costs:[],checks:[]};
if(preserve)report.preservedReference={directory:preserve,runs:JSON.parse(fs.readFileSync(path.join(preserve,'report.json'),'utf8')).runs.filter(r=>r.phase==='after').map(r=>({api:r.api,revision:r.revision}))};
const frames = new Map();
const write = () => fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
function distribution(values){
  const a = [...values].sort((x,y)=>x-y);
  return {median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1]};
}
function metrics(p){
  let clipped = 0, white = 0;
  for(let i=0;i<p.length;i+=3){
    if(Math.max(p[i],p[i+1],p[i+2])>=250) clipped++;
    if(Math.min(p[i],p[i+1],p[i+2])>=245) white++;
  }
  return {clippedFraction:clipped/(p.length/3),whiteFraction:white/(p.length/3)};
}
function save(name,r){
  const rgb = Buffer.from(r.b64,'base64'), ppm = path.join(out,name+'.ppm');
  fs.writeFileSync(ppm,Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),rgb]));
  execFileSync('cwebp',['-quiet','-lossless',ppm,'-o',path.join(out,name+'.webp')]);
  return rgb;
}
async function time(page){
  const completion = [], gpu = [], submit = [];
  for(let i=0;i<8;i++) await H.render(page,1,false,true);
  for(let i=0;i<31;i++){
    const r = await H.render(page,1,false,true);
    completion.push(r.completionMs); submit.push(r.submitMs);
    if(r.gpuMs!==null) gpu.push(r.gpuMs);
  }
  return {completionMs:distribution(completion),submitMs:distribution(submit),gpuMs:gpu.length?distribution(gpu):null,gpuSamples:gpu.length};
}
(async()=>{
  for(const phase of ['before','after']) for(const api of process.env.API?[process.env.API]:['webgl2','webgpu']){
    const o = F.options('browser',{API:api,WIDTH:'1280',HEIGHT:'720',SAMPLES:process.env.SAMPLES||'16'});
    o.timestamps = true; o.materialTiming=process.env.MATERIAL_TIMING==='1';
    if(phase==='before') o.sourceDir = before;
    const run = await H.start(o); report.runs.push({phase,api,...run.metadata}); write();
    try {
      const page = await H.openApp(run,o,api);
      if(o.materialTiming){
        const cpuMs=await page.evaluate(()=>window.testDiskBakeMs);
        assert(Number.isFinite(cpuMs)&&cpuMs>=0,'production material timing');
        report.checks.push({name:'material-startup',phase,api,cpuMs});write();
      }
      for(const spec of specs){
        await page.setViewportSize({width:spec.w,height:spec.h});
        await page.waitForTimeout(180);
        await page.evaluate(()=>clearTimeout(resizeTimer));
        const current = {...o,width:spec.w,height:spec.h};
        await H.prepare(page,current,spec.v);
        const r = await H.render(page,o.samples,true);
        const key = api+'-'+spec.key, rgb = save(phase+'-'+key,r);
        frames.set(phase+'-'+key,rgb);
        const sizes = await page.evaluate(()=>({scene:renderer.sceneSize,canvas:[canvas.width,canvas.height]}));
        const row = {phase,api,view:spec.key,...sizes,adapter:page.testHardware.adapter,software:page.testHardware.software,...metrics(rgb)};
        report.images.push(row); console.log(JSON.stringify(row)); write();
        if(phase==='after' && preserve){
          const saved=fs.readFileSync(path.join(preserve,'after-'+key+'.ppm'));
          const header=Buffer.from(`P6\n${r.w} ${r.h}\n255\n`);
          assert(saved.subarray(0,header.length).equals(header),'preserved image dimensions');
          const diff=H.imageStats(saved.subarray(header.length),rgb);
          assert(diff.rmse<=.1 && diff.max<=1,'unchanged Film candidate '+key+' '+JSON.stringify(diff));
          report.checks.push({name:'unchanged-film-candidate',view:spec.key,api,...diff});write();
        }
        if(phase==='after' && spec.physical){
          const diff = H.imageStats(frames.get('before-'+key),rgb);
          assert(diff.rmse<=.1 && diff.max<=1,'unchanged physical image '+key+' '+JSON.stringify(diff));
          report.checks.push({name:'unchanged-physics',view:spec.key,api,...diff});
        }
        if(phase==='after' && spec.key==='mobile'){
          await H.prepare(page,current,spec.v);
          const repeat = await H.render(page,o.samples,true), diff = H.imageStats(rgb,Buffer.from(repeat.b64,'base64'));
          assert(diff.rmse<=.1 && diff.max<=1,'frozen repeat '+JSON.stringify(diff));
          report.checks.push({name:'frozen-repeat',api,...diff});
        }
        if(spec.timed){
          await H.prepare(page,current,spec.v);
          const cost = {phase,api,view:spec.key,steps:o.steps,...sizes,...await time(page)};
          report.costs.push(cost); console.log(JSON.stringify(cost)); write();
        }
      }
      // Same Kerr pose and pixel count: requested four rays, camera moving.
      await page.setViewportSize({width:1280,height:720}); await page.waitForTimeout(180);
      await page.evaluate(()=>clearTimeout(resizeTimer));
      await H.prepare(page,o,{...base('kerr-far'),bundles:true});
      await page.evaluate(()=>{dragging=true;});
      const moving = {phase,api,view:'kerr-moving',steps:o.steps,...await time(page)};
      report.costs.push(moving); console.log(JSON.stringify(moving));
      await page.evaluate(()=>{dragging=false;});
      H.check(page); await page.close(); write();
    } finally {await run.close();}
  }
  const parityErrors=[];
  if(!process.env.API){
    for(const spec of specs){
      const diff = H.imageStats(frames.get('after-webgl2-'+spec.key),frames.get('after-webgpu-'+spec.key));
      const reference = H.imageStats(frames.get('before-webgl2-'+spec.key),frames.get('before-webgpu-'+spec.key));
      // Match the project's image contract and require no regression from the
      // actual reference. Near-critical Kerr already differs across Metal APIs.
      let status='passed';
      try{
        assert(diff.rmse<12 && diff.hotFrac<.06,'API image contract '+spec.key+' '+JSON.stringify(diff));
        assert(diff.rmse<=Math.max(2,reference.rmse),'API agreement regressed '+spec.key+' '+JSON.stringify(diff));
      }catch(e){status='failed';parityErrors.push(e.message);}
      report.checks.push({name:'API-parity',view:spec.key,status,reference,...diff});
    }
  }
  const pairs = specs.filter(s=>!s.physical).map(s=>`<section><h2>${s.key}</h2><div><figure><img src="before-webgl2-${s.key}.webp" alt="${s.key}, avant"><figcaption>Avant</figcaption></figure><figure><img src="after-webgl2-${s.key}.webp" alt="${s.key}, après"><figcaption>Après</figcaption></figure></div></section>`).join('');
  const verdict=parityErrors.length?'Contrôle de parité en échec — voir le rapport.':'Contrôles de parité, Physique et répétabilité passants.';
  fs.writeFileSync(path.join(out,'preview.html'),`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Gargantua · image et fluidité</title><style>body{margin:0;padding:24px;background:#08080a;color:#e8e2d4;font:15px/1.5 system-ui}h1{font-size:24px}h2{font-size:16px;margin-top:32px}p{max-width:75ch}a{color:#edc977}section>div{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}img{width:100%;display:block}figcaption{margin-top:8px;color:#cfc8b8}@media(max-width:700px){section>div{flex-direction:column}}</style><h1>Gargantua · image et fluidité</h1><p>${verdict} <a href="report.json">Rapport</a> · <a href="/?preset=film&amp;api=webgpu&amp;quality=medium&amp;nointro=1">Ouvrir Film — Gargantua</a></p>${pairs}</html>`);
  if(parityErrors.length)throw new Error(parityErrors.join('\n'));
  report.status='passed';write();console.log(JSON.stringify({status:'passed',checks:report.checks,out}));
})().catch(e=>{report.status='failed';report.error=String(e.message||e);write();console.error(e);process.exitCode=1;});
