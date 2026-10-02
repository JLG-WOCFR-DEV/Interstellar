#!/usr/bin/env node
'use strict';
// Bounded before/after captures and rendering contracts for the authored look.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {execFileSync} = require('node:child_process');
const F = require('./fixtures'), H = require('./browser-harness');
const out = path.resolve(process.env.OUTPUT_DIR || 'artifacts/scene-detail');
fs.mkdirSync(out, {recursive:true});
const base = name => ({...F.catalog.find(v => v.name === name),expo:.25,skyGain:1.25});
const frames = new Map();
const report = {status:'running',captures:[],checks:[],runs:[]};
const writeReport = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report,null,2)+'\n');
function save(name, r){
  const pixels = Buffer.from(r.b64,'base64');
  const ppm = path.join(out,name+'.ppm');
  fs.writeFileSync(ppm,Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),pixels]));
  execFileSync('cwebp',['-quiet','-lossless',ppm,'-o',path.join(out,name+'.webp')]);
  return pixels;
}
(async()=>{
  const apis = process.env.API === 'both' ? ['webgl2','webgpu'] : [process.env.API || 'webgl2'];
  apis.forEach(api => assert(['webgl2','webgpu'].includes(api),'API must be webgl2, webgpu or both'));
  for(const phase of ['before','after']){
    for(const api of apis){
    const o = F.options('browser',{API:'webgl2',WIDTH:'1280',HEIGHT:'720',SAMPLES:'16'});
    if(phase === 'before') o.baseline = 'HEAD';
    const run = await H.start(o);
    report.runs.push({phase,api,...run.metadata});
    try{
        const page = await H.openApp(run,o,api);
        const views = [
          {name:'schwarzschild-far',size:'desktop',width:1280,height:720},
          {name:'kerr-far',size:'desktop',width:1280,height:720},
          {name:'schwarzschild-far',size:'mobile',width:390,height:844},
          {name:'kerr-high-spin',size:'close',width:640,height:360},
          {name:'schwarzschild-physics',size:'physics',width:640,height:360}
        ];
        for(const spec of views){
          const v = base(spec.name);
          if(spec.size === 'physics'){ v.stars=false;v.bloomOn=false; }
          await page.setViewportSize({width:spec.width,height:spec.height});
          await page.waitForTimeout(180);
          await page.evaluate(()=>clearTimeout(resizeTimer));
          await H.prepare(page,{...o,width:spec.width,height:spec.height},v);
          const r = await H.render(page,o.samples,true);
          const key = api+'-'+spec.name+'-'+spec.size;
          const pixels = save(phase+'-'+key,r);
          frames.set(phase+'-'+key,pixels);
          const image = {phase,api,...spec,hardware:page.testHardware.adapter,completionMs:r.completionMs/o.samples};
          report.captures.push(image);console.log(JSON.stringify(image));writeReport();
          if(phase === 'after'){
            if(spec.size === 'physics'){
              const d = H.imageStats(frames.get('before-'+key),pixels);
              assert(d.rmse<=.1 && d.max<=1,'Physique disk unchanged '+api+' '+JSON.stringify(d));
              report.checks.push({name:'unchanged-physics',api,...d});
            }
            if(spec.size === 'mobile'){
              await H.prepare(page,{...o,width:spec.width,height:spec.height},v);
              const repeated = await H.render(page,o.samples,true);
              const d = H.imageStats(pixels,Buffer.from(repeated.b64,'base64'));
              assert(d.rmse<=.1 && d.max<=1,'frozen image repeats '+api+' '+JSON.stringify(d));
              report.checks.push({name:'frozen-repeat',api,...d});
            }
          }
        }
        H.check(page);await page.close();
    }finally{await run.close();}
    }
  }
  if(apis.length===2){
    for(const [name,size] of [['schwarzschild-far','desktop'],['kerr-far','desktop'],['schwarzschild-far','mobile'],['kerr-high-spin','close']]){
      const a = frames.get('after-webgl2-'+name+'-'+size),b = frames.get('after-webgpu-'+name+'-'+size);
      const d = H.imageStats(a,b);
      assert(d.rmse<2,'API parity '+name+' '+size+' '+JSON.stringify(d));
      report.checks.push({name:'API-parity',view:name,size,...d});
    }
  }
  const pairs = [['schwarzschild-far','desktop'],['kerr-far','desktop'],['schwarzschild-far','mobile']];
  const body = pairs.map(([name,size])=>`<section><h2>${name} · ${size}</h2><div class="pair"><figure><img src="before-webgl2-${name}-${size}.webp"><figcaption>Avant</figcaption></figure><figure><img src="after-webgl2-${name}-${size}.webp"><figcaption>Après</figcaption></figure></div></section>`).join('');
  fs.writeFileSync(path.join(out,'preview.html'),`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Gargantua · ciel et disque</title><style>body{margin:0;padding:24px;background:#08080a;color:#e8e2d4;font:15px system-ui}h1{font-size:24px}h2{font-size:16px;margin-top:32px}.pair{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}img{width:100%;height:auto;display:block}figcaption{margin-top:8px;color:#cfc8b8}@media(max-width:700px){.pair{flex-direction:column}}</style><h1>Gargantua · ciel et disque</h1>${body}</html>`);
  report.status='passed';writeReport();console.log(JSON.stringify({status:report.status,checks:report.checks,out}));
})().catch(e=>{report.status='failed';report.error=String(e.message||e);writeReport();console.error(e);process.exitCode=1;});
