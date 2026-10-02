#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const base=name=>({...F.catalog.find(v=>v.name===name)});
function metrics(p){let white=0,clipped=0,sum=0;for(let i=0;i<p.length;i+=3){if(Math.min(p[i],p[i+1],p[i+2])>=245)white++;if(Math.max(p[i],p[i+1],p[i+2])>=250)clipped++;sum+=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];}return {whiteFraction:white/(p.length/3),clippedFraction:clipped/(p.length/3),meanLuminance:sum/(p.length/3)};}
(async()=>{
 const o=F.options('browser');
 o.views=['schwarzschild-far','kerr-high-spin'].flatMap(name=>[.6,.25,.0625,1/256].map(expo=>({...base(name),expo})));
 o.views.push(...['schwarzschild-physics','kerr-zero-physics'].map(name=>({...base(name),expo:.1,bloomOn:false,stars:false})));
 const run=await H.start(o),report={...run.metadata,controls:[],images:[],comparisons:[]},frames={};
 const capture=async(page,api,view,name)=>{
  await H.prepare(page,o,view);const r=await H.render(page,o.samples,true),p=Buffer.from(r.b64,'base64');frames[api+'-'+name]=p;
  const row={api,name,...metrics(p)};report.images.push(row);
  if(process.env.OUTPUT_DIR){fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.OUTPUT_DIR,api+'-'+name+'.ppm'),Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),p]));}
  return row;
 };
 try{
  for(const api of o.apis){
   const context=await run.browser.newContext({viewport:{width:o.width,height:o.height},deviceScaleFactor:o.dpr});
   const page=await H.openApp(run,o,api,true,o.table,context);
   // Real controls and frame state, before the deterministic draw wrapper.
   const control=await page.evaluate(()=>{
    const initial=settings.expo,draw=renderer.draw.bind(renderer);renderer.draw=s=>{window.exposureDraw=s.expo;draw(s);};
    const input=document.getElementById('oExpo');input.value='-8';input.dispatchEvent(new Event('input'));frame(16);
    return {initial,min:settings.expo,draw:window.exposureDraw,stored:readStoredSettings().expo,url:viewUrl().toString(),label:document.getElementById('oExpoValue').textContent};
   });
   assert.equal(control.initial,.25,'new default');assert.equal(control.min,1/256);assert.equal(control.stored,1/256);assert.equal(control.draw,1/256,'minimum reaches actual renderer');
   const restored=await page.context().newPage(),errors=[];restored.on('pageerror',e=>errors.push(e.message));
   await restored.addInitScript(()=>{window.requestAnimationFrame=()=>0;});
   const boot=async url=>{await restored.goto(url);await restored.waitForFunction(()=>document.getElementById('boot').classList.contains('hide'),null,{polling:100,timeout:90000});return restored.evaluate(()=>({expo:settings.expo,slider:document.getElementById('oExpo').value}));};
   assert.equal((await boot(run.url+'/?nointro=1&api='+api+'&quality='+o.quality)).expo,1/256,'low exposure survives reload');
   await page.evaluate(()=>{settings.expo=.8;saveSettings();});
   assert.equal((await boot(run.url+'/?nointro=1&api='+api+'&quality='+o.quality)).expo,.8,'legacy multiplier retained');
   assert.equal((await boot(control.url)).expo,1/256,'shared URL overrides stored exposure');
   assert.deepEqual(errors,[]);await restored.close();report.controls.push({api,...control});
   for(const name of ['schwarzschild-far','kerr-high-spin']){
    const rows=[];for(const expo of [.6,.25,.0625,1/256])rows.push(await capture(page,api,{...base(name),expo},name+'-expo-'+expo));
    assert(rows[3].meanLuminance<rows[0].meanLuminance*.35,'minimum recovers highlights '+name);
    assert(rows[3].whiteFraction<.001,'minimum is not burnt white '+name);
    assert(rows[1].clippedFraction<rows[0].clippedFraction,'default reduces clipping '+name);
   }
   for(const name of ['schwarzschild-physics','kerr-zero-physics'])await capture(page,api,{...base(name),expo:.1,bloomOn:false,stars:false},name);
   const sch=frames[api+'-schwarzschild-physics'],kerr=frames[api+'-kerr-zero-physics'],diff=H.imageStats(sch,kerr);
   assert(diff.rmse<12&&diff.hotFrac<.06,'spin-zero image agreement '+JSON.stringify(diff));report.comparisons.push({api,kind:'spin-zero',...diff});
   H.check(page);await context.close();
  }
  if(o.apis.length===2)for(const name of ['schwarzschild-far-expo-0.25','kerr-high-spin-expo-0.25','schwarzschild-physics','kerr-zero-physics']){
   const diff=H.imageStats(frames['webgl2-'+name],frames['webgpu-'+name]);
   assert(diff.rmse<2,'API image agreement '+name+' '+JSON.stringify(diff));report.comparisons.push({name,kind:'cross-API',...diff});
  }
  // Optional same-look reference for exposure-only work. Authored Cinema
  // changes deliberately invalidate the old exposure candidate's appearance.
  if(process.env.CINEMA_BASELINE && o.apis.includes('webgl2')){
   const beforeOptions={...o,baseline:process.env.CINEMA_BASELINE},before=await H.start(beforeOptions);
   try{const page=await H.openApp(before,beforeOptions,'webgl2');
    for(const name of ['schwarzschild-far','kerr-high-spin']){
     await H.prepare(page,beforeOptions,{...base(name),expo:.6});const r=await H.render(page,o.samples,true);
     const diff=H.imageStats(Buffer.from(r.b64,'base64'),frames['webgl2-'+name+'-expo-0.6']);
     assert(diff.rmse<=.1&&diff.max<=1,'Cinema reference '+name);report.comparisons.push({name,kind:'Cinema-before-after',...diff});
    }H.check(page);await page.close();report.baseline=before.metadata;
   }finally{await before.close();}
  }
  H.writeReport(report);console.log(JSON.stringify({controls:report.controls.length,images:report.images,comparisons:report.comparisons}));
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
