#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('./fixtures'),H=require('./browser-harness');
function half(p,w,h){const q=Buffer.alloc(w*h*3/4);for(let y=0;y<h/2;y++)for(let x=0;x<w/2;x++)for(let c=0;c<3;c++)q[(y*w/2+x)*3+c]=Math.round((p[(y*2*w+x*2)*3+c]+p[(y*2*w+x*2+1)*3+c]+p[((y*2+1)*w+x*2)*3+c]+p[((y*2+1)*w+x*2+1)*3+c])/4);return q;}
(async()=>{
 const o=F.options('browser');o.views=F.catalog.filter(v=>['schwarzschild-far','schwarzschild-near','kerr-far','kerr-near','kerr-high-spin','kerr-zero-physics','kerr-high-physics'].includes(v.name)).map(v=>({...v,expo:.0625,bloomOn:true,ana:true,ghost:true,ca:true,vig:true}));
 const run=await H.start(o),report={...run.metadata,protocol:'320x180 and 640x360; seven fixed views, all photographic effects; exact repetition; displayed 8-bit RGB',results:[],portrait:[]};
 const capture=async(page,api,v,options)=>{
  await H.prepare(page,options,v);const r=await H.render(page,options.samples,true),p=Buffer.from(r.b64,'base64');
  assert.deepEqual([r.w,r.h],[options.width,options.height],'fixture canvas dimensions');
  if(process.env.OUTPUT_DIR){fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.OUTPUT_DIR,`${api}-${v.name}-${r.w}.ppm`),Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),p]));}return p;
 };
 try{
  for(const api of o.apis){
   // Keep the browser swap chain at a fixed viewport for each size.
   const options=(width,height)=>F.options('browser',{...process.env,WIDTH:String(width),HEIGHT:String(height)});
   const smallOptions=options(320,180),largeOptions=options(640,360),portraitOptions=options(360,640);
   const smallPage=await H.openApp(run,smallOptions,api),largePage=await H.openApp(run,largeOptions,api);
   for(const v of o.views){
    const small=await capture(smallPage,api,v,smallOptions),large=await capture(largePage,api,v,largeOptions),scaled=half(large,640,360),difference=H.imageStats(small,scaled);
    assert(difference.rmse<12&&difference.hotFrac<.06,'resolution agreement '+v.name+JSON.stringify(difference));
    const repeated=await capture(largePage,api,v,largeOptions),repeat=H.imageStats(large,repeated);assert(repeat.rmse<=.1&&repeat.max<=1,'frozen effects repeat exactly '+api+' '+v.name+' '+JSON.stringify(repeat));
    report.results.push({api,name:v.name,resolution:difference,repeat});
   }
   for(const page of [smallPage,largePage]){H.check(page);await page.close();}
   const portraitPage=await H.openApp(run,portraitOptions,api),v=o.views[0];
   const portrait=await capture(portraitPage,api,v,portraitOptions),stats=H.imageStats(portrait,portrait);
   assert(stats.mean>1);report.portrait.push({api,...stats});
   H.check(portraitPage);await portraitPage.close();
  }
  H.writeReport(report);console.log(JSON.stringify(report.results));
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
