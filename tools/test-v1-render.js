#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('./fixtures'),H=require('./browser-harness');
const NAMES=['schwarzschild-far','schwarzschild-near','kerr-far','kerr-near','kerr-high-spin','kerr-zero-physics','kerr-high-physics'];
function half(p,w,h){const q=Buffer.alloc(w*h*3/4);for(let y=0;y<h/2;y++)for(let x=0;x<w/2;x++)for(let c=0;c<3;c++)q[(y*w/2+x)*3+c]=Math.round((p[(y*2*w+x*2)*3+c]+p[(y*2*w+x*2+1)*3+c]+p[((y*2+1)*w+x*2)*3+c]+p[((y*2+1)*w+x*2+1)*3+c])/4);return q;}
(async()=>{
 const o=F.options('browser');
 const wanted=process.env.VIEW?process.env.VIEW.split(','):NAMES;
 o.views=F.catalog.filter(v=>wanted.includes(v.name)).map(v=>({...v,expo:.0625,bloomOn:true,ana:true,ghost:true,ca:true,vig:true}));
 assert(o.views.length,'unknown VIEW filter: '+wanted.join(','));
 const run=await H.start(o),report={...run.metadata,protocol:'320x180 and 640x360; seven fixed views unless VIEW=; all photographic effects; exact repetition; displayed 8-bit RGB',status:'running',current:null,results:[],portrait:[]};
 const frames={};
 const finish=status=>{report.status=status;report.finishedAt=new Date().toISOString();H.writeReport(report);};
 const capture=async(page,api,v,width,height)=>{
  report.current=api+' '+v.name+' '+width+'x'+height;
  console.log(JSON.stringify({progress:report.current}));
  await page.setViewportSize({width,height});await page.waitForTimeout(180);await page.evaluate(()=>clearTimeout(resizeTimer));await H.prepare(page,{...o,width,height},v);const r=await H.render(page,o.samples,true),p=Buffer.from(r.b64,'base64');
  if(process.env.OUTPUT_DIR){fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.OUTPUT_DIR,`${api}-${v.name}-${width}.ppm`),Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),p]));}return p;
 };
 try{
  for(const api of o.apis){const page=await H.openApp(run,o,api);
   for(const v of o.views){
    const small=await capture(page,api,v,320,180),large=await capture(page,api,v,640,360),scaled=half(large,640,360),difference=H.imageStats(small,scaled);
    assert(difference.rmse<12&&difference.hotFrac<.06,'resolution agreement '+v.name+JSON.stringify(difference));
    const repeated=await capture(page,api,v,640,360),repeat=H.imageStats(large,repeated);assert(repeat.rmse<=.1&&repeat.max<=1,'frozen effects repeat exactly '+api+' '+v.name+' '+JSON.stringify(repeat));
    frames[api+v.name]=small;report.results.push({api,name:v.name,resolution:difference,repeat});
    H.writeReport(report);
   }
   const v=o.views[0],portrait=await capture(page,api,v,360,640),stats=H.imageStats(portrait,portrait);assert(stats.mean>1);report.portrait.push({api,...stats});
   H.check(page);await page.close();
  }
  if(o.apis.length===2)for(const v of o.views){const d=H.imageStats(frames['webgl2'+v.name],frames['webgpu'+v.name]);assert(d.rmse<2,'effects API parity '+v.name+JSON.stringify(d));report.results.push({name:v.name,crossAPI:d});}
  finish('passed');
  console.log(JSON.stringify(report.results));
 }catch(e){
  report.failed=String(e && e.message || e);
  finish('failed');
  console.error(e);
  process.exitCode=1;
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
