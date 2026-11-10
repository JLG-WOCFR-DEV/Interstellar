#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/stars-2026-10-16/proof');
const before=path.resolve(process.env.BEFORE_DIR||'artifacts/stars-2026-10-16/before');
const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,vig:true,time:98.570};
const views=[
  {name:'reported',w:1084,h:1228,skyRes:4096,v:{...base,yaw:.4744,pitch:.0301,dist:24.026,skyGain:3.5,bloom:2}},
  {name:'default',w:1280,h:720,skyRes:1024,v:base},
  {name:'portrait',w:390,h:844,skyRes:1024,v:base},
  {name:'unlensed',w:768,h:768,skyRes:4096,v:{...base,lensing:false,bloomOn:false,skyGain:3.5}},
  {name:'high-spin',w:640,h:360,skyRes:1024,v:{...base,spin:.998,pitch:.55}},
  {name:'disk-control',w:640,h:360,skyRes:1024,v:{...base,style:'physics',stars:false}}
];
const report={status:'running',protocol:'Frozen time; 16 accumulated samples; medium, 130 steps, same viewport and catalogue per pair. Reported pose uses 4096 sky, stars 3.5, bloom 2, fixed exposure .25 (auto-exposure disabled for reproducibility).',runs:[],captures:[],checks:[]};
const images=new Map();fs.mkdirSync(out,{recursive:true});
function write(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
function save(name,r){const p=Buffer.from(r.b64,'base64'),file=path.join(out,name+'.ppm');
  fs.writeFileSync(file,Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),p]));
  execFileSync('cwebp',['-quiet','-lossless',file,'-o',path.join(out,name+'.webp')]);return p;
}
(async()=>{
  for(const phase of ['before','after'])for(const api of ['webgl2','webgpu']){
    const o=F.options('browser',{API:api,WIDTH:'640',HEIGHT:'360',SAMPLES:'16'});
    if(phase==='before')o.sourceDir=before;
    const run=await H.start(o);report.runs.push({phase,api,...run.metadata});write();
    try{
      const page=await H.openApp(run,o,api);let skyRes=1024;
      for(const spec of views){
        await page.setViewportSize({width:spec.w,height:spec.h});await page.waitForTimeout(180);
        await page.evaluate(()=>clearTimeout(resizeTimer));
        if(skyRes!==spec.skyRes){await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},spec.skyRes);skyRes=spec.skyRes;}
        await H.prepare(page,{...o,width:spec.w,height:spec.h},spec.v);
        const r=await H.render(page,16,true),key=`${phase}-${api}-${spec.name}`;
        images.set(key,save(key,r));report.captures.push({phase,api,name:spec.name,canvas:[r.w,r.h],skyRes,hardware:page.testHardware.adapter});
        console.log(JSON.stringify({phase,api,view:spec.name}));write();
      }
      H.check(page);
    }finally{await run.close();}
  }
  for(const spec of views){
    const a=H.imageStats(images.get(`before-webgl2-${spec.name}`),images.get(`before-webgpu-${spec.name}`));
    const b=H.imageStats(images.get(`after-webgl2-${spec.name}`),images.get(`after-webgpu-${spec.name}`));
    report.checks.push({name:'parity',view:spec.name,before:a,after:b,pass:b.rmse<=Math.max(2,a.rmse)});
  }
  for(const api of ['webgl2','webgpu']){
    const d=H.imageStats(images.get(`before-${api}-disk-control`),images.get(`after-${api}-disk-control`));
    report.checks.push({name:'unchanged-disk',api,...d,pass:d.rmse===0});
  }
  const titles={reported:'Vue signalée · étoiles et bloom au maximum',default:'Réglages habituels',portrait:'Portrait',unlensed:'Sans déformation gravitationnelle ni bloom','high-spin':'Spin élevé','disk-control':'Contrôle du disque · ciel désactivé'};
  const body=views.map(v=>`<section><h2>${titles[v.name]} · ciel ${v.skyRes}</h2><div class="pair">${['before','after'].map(p=>`<figure><img src="${p}-webgpu-${v.name}.webp"><figcaption>${p==='before'?'Avant':'Après'}</figcaption></figure>`).join('')}</div></section>`).join('');
  fs.writeFileSync(path.join(out,'preview.html'),`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Gargantua · étoiles plus fines</title><style>body{margin:0;padding:24px;background:#08080a;color:#e8e2d4;font:15px system-ui}h1{font-size:24px}h2{font-size:16px;margin-top:32px}.pair{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}img{width:100%;height:auto;display:block}figcaption{margin-top:8px;color:#cfc8b8}@media(max-width:700px){.pair{flex-direction:column}}</style><h1>Des étoiles plus fines</h1><p>Mêmes réglages, même caméra, même résolution. Les points lumineux sont plus fins, avec moins de lumière étalée autour. Le disque et les trajectoires sont conservés.</p><a href="report.json">Rapport de comparaison</a>${body}</html>`);
  report.status=report.checks.every(c=>c.pass)?'passed':'failed';write();
  assert.equal(report.status,'passed','starfield rendering contracts');
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
