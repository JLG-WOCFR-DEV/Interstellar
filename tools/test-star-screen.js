#!/usr/bin/env node
'use strict';
// Exercise production sky shading with one catalogue point. Only the diffuse
// Milky Way is removed, so measured width/brightness belongs to the point.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const root=path.join(__dirname,'..'),out=path.resolve(process.env.OUTPUT_DIR||'artifacts/vgpu-2026-10-16/isolated');
const src=path.join(out,'source');
fs.mkdirSync(src,{recursive:true});
let html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html.split('function milkyWayRgb(l, b){').length,2);
html=html.replace('function milkyWayRgb(l, b){','function milkyWayRgb(l, b){ return [0,0,0];');
fs.writeFileSync(path.join(src,'index.html'),html);
const lon=Math.round(280/360*65536),lat=Math.round((.5+15/180)*65536);
const bin=Buffer.from([lon>>8,lon&255,lat>>8,lat&255,Math.round(4/11*255),128]);
fs.writeFileSync(path.join(src,'stars.js'),`window.STAR_COUNT=1;window.STARS_B64="${bin.toString('base64')}";`);
for(const file of ['shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){
  fs.mkdirSync(path.dirname(path.join(src,file)),{recursive:true});fs.copyFileSync(path.join(root,file),path.join(src,file));
}
const report={status:'running',runs:[],results:[]};
function write(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
function measure(r){
  const p=Buffer.from(r.b64,'base64');let sum=0,peak=0,x=0,y=0,xx=0,yy=0;
  for(let j=0;j<r.h*.40;j++)for(let i=0;i<r.w;i++){
    const o=(j*r.w+i)*3,v=.2126*p[o]+.7152*p[o+1]+.0722*p[o+2];
    sum+=v;x+=i*v;y+=j*v;xx+=i*i*v;yy+=j*j*v;peak=Math.max(peak,v);
  }
  return {energy:sum,peak,sigma:Math.sqrt(Math.max(0,(xx+yy)/sum-(x*x+y*y)/(sum*sum))/2)};
}
(async()=>{
  for(const api of ['webgl2','webgpu']){
    const o=F.options('browser',{API:api,WIDTH:'512',HEIGHT:'512',SAMPLES:'1'});o.sourceDir=src;
    const run=await H.start(o);report.runs.push({api,...run.metadata});write();
    try{
      const page=await H.openApp(run,o,api);
      for(const skyRes of [1024,4096]){
        await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},skyRes);
        const v={...F.catalog.find(v=>v.name==='kerr-far'),yaw:0,pitch:0,lensing:false,bloomOn:false,expo:.25,skyGain:1.25,style:'cinema'};
        const samples=[];
        for(let i=0;i<8;i++){
          await H.prepare(page,o,{...v,yaw:i*.0005});
          samples.push(measure(await H.render(page,1,true)));
        }
        const energy=samples.map(s=>s.energy),average=energy.reduce((a,b)=>a+b)/energy.length;
        const row={api,skyRes,samples,energyVariation:(Math.max(...energy)-Math.min(...energy))/average};
        row.pass=samples.every(s=>s.peak>20&&s.sigma<2.5)&&row.energyVariation<.15;
        report.results.push(row);console.log(JSON.stringify(row));write();
      }
      H.check(page);
    }finally{await run.close();}
  }
  report.status=report.results.every(r=>r.pass)?'passed':'failed';write();
  assert.equal(report.status,'passed','point width and subpixel energy');
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
