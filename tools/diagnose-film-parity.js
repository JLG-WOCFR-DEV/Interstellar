#!/usr/bin/env node
'use strict';
// Isolate authored surface emission from the pre-existing Metal API difference.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve('artifacts/film-2026-10-11/diagnostic');
const before=path.resolve('artifacts/film-2026-10-11/before');
const neutral=path.join(out,'neutral-surface');
fs.mkdirSync(out,{recursive:true});fs.cpSync(before,neutral,{recursive:true});
for(const name of ['index.html','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){
  const file=path.join(neutral,name),text=fs.readFileSync(file,'utf8');
  const changed=text.replaceAll('mix(0.74,1.14,smoothstep(0.22,0.78,field.a))','1.0');
  assert.notEqual(changed,text,'surface diagnostic anchor '+name);fs.writeFileSync(file,changed);
}
const report={status:'running',protocol:'Same comparison pose, 16 deterministic samples; production snapshot vs emission-neutral diagnostic vs published commit.',runs:[],checks:[]};
const write=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
(async()=>{
  for(const variant of ['published','surface','neutral']){
    const frames={};
    for(const api of ['webgl2','webgpu']){
      const o=F.options('browser',{API:api,WIDTH:'960',HEIGHT:'960',SAMPLES:'16'});
      if(variant==='published')o.baseline='aaf56ab';else o.sourceDir=variant==='surface'?before:neutral;
      const run=await H.start(o);report.runs.push({variant,api,...run.metadata});write();
      try{
        const page=await H.openApp(run,o,api);
        const v={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,vig:true,yaw:-.2439,pitch:.9294,dist:21.886,compare:true,bundles:true,jets:true};
        await H.prepare(page,o,v);const r=await H.render(page,o.samples,true);frames[api]=Buffer.from(r.b64,'base64');
        H.check(page);
      }finally{await run.close();}
    }
    const row={variant,...H.imageStats(frames.webgl2,frames.webgpu)};report.checks.push(row);write();console.log(JSON.stringify(row));
  }
  report.status='measured';write();
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
