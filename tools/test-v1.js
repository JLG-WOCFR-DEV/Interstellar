#!/usr/bin/env node
'use strict';
// V1 acceptance: real browser lifecycle, controls and fixed post-process fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('./fixtures'),H=require('./browser-harness');
const out=process.env.OUTPUT_DIR||'artifacts/v1-review';fs.mkdirSync(out,{recursive:true});
(async()=>{
 const o=F.options('browser',{...process.env,QUALITY:'low'});o.views=[];const run=await H.start(o),report={...run.metadata,lifecycle:[],controls:[],render:[]};
 const open=async(api,mode='',viewport={width:640,height:360},reduced=false)=>{
  const context=await run.browser.newContext({viewport,deviceScaleFactor:viewport.width===360?2:1,isMobile:viewport.width===360,hasTouch:viewport.width===360,reducedMotion:reduced?'reduce':'no-preference'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({mode})=>{
   window.requestAnimationFrame=()=>0;
   window.resources={};
   const track=(obj,create,remove,name)=>{
    const live=new Set(),make=obj[create],drop=obj[remove];window.resources[name]=live;
    obj[create]=function(...args){const r=make.apply(this,args);if(r)live.add(r);return r;};
    obj[remove]=function(r){live.delete(r);return drop.call(this,r);};
   };
   const glp=WebGL2RenderingContext.prototype;
   for(const type of ['Texture','Framebuffer','Buffer','Program','Shader','VertexArray'])track(glp,'create'+type,'delete'+type,'gl'+type);
   const get=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(kind,...args){if(mode==='no-gl'&&kind==='webgl2')return null;const r=get.call(this,kind,...args);if(kind==='webgl2')window.gl=r;return r;};
   if(mode==='compile')glp.getShaderParameter=function(){return false;};
   if(mode==='framebuffer')glp.checkFramebufferStatus=function(){return this.FRAMEBUFFER_INCOMPLETE_ATTACHMENT;};
   if(mode==='no-gpu'&&navigator.gpu)navigator.gpu.requestAdapter=async()=>null;
   if(window.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(...args){
    const d=await request.apply(this,args);window.device=d;
    for(const type of ['Texture','Buffer']){const make=d['create'+type].bind(d),live=new Set();window.resources['gpu'+type]=live;d['create'+type]=(...params)=>{const r=make(...params),destroy=r.destroy.bind(r);live.add(r);r.destroy=()=>{live.delete(r);destroy();};return r;};}
    if(mode==='gpu-pipeline')d.createRenderPipeline=()=>{throw new Error('Injected pipeline failure');};
    return d;
   };}
  },{mode});
  await page.goto(run.url+'/?nointro=1&quality=low&api='+api);
  await page.waitForFunction(()=>typeof renderState!=='undefined'&&['ready','failed'].includes(renderState),null,{polling:100,timeout:90000});
  return {page,context,errors};
 };
 const counts=page=>page.evaluate(()=>Object.fromEntries(Object.entries(resources).map(([k,v])=>[k,v.size])));
 try{
  for(const api of o.apis){
   const {page,context,errors}=await open(api);
   assert.equal(await page.evaluate(()=>renderState),'ready');
   await page.evaluate(()=>frame(performance.now(),false));
   await page.evaluate(()=>{for(const mode of [1,2,0]){settings.hdrMode=mode;applyCanvasHdr();frame(performance.now(),false);}});
   await context.grantPermissions(['clipboard-read','clipboard-write']);
   await page.locator('#gear').click();
   await page.locator('#oLink').click();
   const copied=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(new URL(copied).searchParams.get('expo'),'0.25');
   const downloading=page.waitForEvent('download');await page.locator('#oShot').click();await page.locator('#expPng').click();await page.evaluate(()=>frame(lastFrameT+16,false));
   const download=await downloading;await download.saveAs(path.join(out,api+'-capture.png'));assert(fs.statSync(path.join(out,api+'-capture.png')).size>1000);
   await page.locator('#oShot').press('Escape');
   const initial=await counts(page);
   await page.evaluate(()=>{for(let i=0;i<5;i++){renderer.resize(320+i*16,240+i*8);renderer.setSky(bakeSky(64));}renderer.resize(innerWidth,innerHeight);frame(performance.now(),false);});
   assert.deepEqual(await counts(page),initial,'resource count stable across resize/sky replacements');
   await page.locator('#gear').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'oPreset');
   await page.locator('#oSpin').evaluate(el=>{el.value='.4';});
   await page.locator('#oPreset').press('KeyK');assert.equal(await page.evaluate(()=>settings.metric),'schwarzschild','widget does not activate shortcut');
   await page.locator('#oReset').click();assert.equal(await page.evaluate(()=>dist),17.5);
   await page.locator('#oPreset').press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.id),'gear');
   await page.locator('#c').focus();const yaw0=await page.evaluate(()=>yaw);await page.keyboard.press('ArrowRight');assert((await page.evaluate(()=>yaw))>yaw0);
   await page.evaluate(()=>{keys.KeyW=true;vyaw=.1;dispatchEvent(new Event('blur'));});assert.equal(await page.evaluate(()=>keys.KeyW||dragging||vyaw!==0),false);
   // Touch dispatch exercises the actual Pointer Events handlers, including cancellation.
   await page.evaluate(()=>{const send=(type,id,x)=>canvas.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:100,bubbles:true}));
    // Synthetic pointers cannot acquire capture, so cover capture separately with real mouse below.
    const capture=canvas.setPointerCapture;canvas.setPointerCapture=()=>{};
    send('pointerdown',1,100);send('pointerdown',2,200);send('pointermove',2,250);send('pointercancel',1,100);send('pointercancel',2,250);canvas.setPointerCapture=capture;
   });assert.equal(await page.evaluate(()=>pts.size===0&&!dragging&&vyaw===0),true);
   await page.mouse.move(160,200);await page.mouse.down();await page.mouse.move(200,220);await page.mouse.up();assert.equal(await page.evaluate(()=>pts.size===0&&!dragging),true);
   await page.evaluate(()=>{settings.speed=1;setCameraMode('cinematic');frame(performance.now(),false);});
   await page.locator('#pause').click();
   const paused=await page.evaluate(()=>{frame(lastFrameT+16,false);const a=[yaw,diskTime,visualTime];frame(lastFrameT+250,false);return {a,b:[yaw,diskTime,visualTime]};});assert.deepEqual(paused.a,paused.b,'pause freezes camera, disk and grain');
   await page.locator('#pause').click();const resumed=await page.evaluate(()=>{const a=yaw;frame(lastFrameT+16,false);return yaw-a;});assert(resumed>0&&resumed<.01,'resume without cinematic jump');
   const exposure=await page.evaluate(()=>{
    setCameraMode('orbit');dist=3;pitch=.05;settings.expo=.125;settings.expoAuto=false;
    const original=renderer.draw.bind(renderer),rows=[];renderer.draw=s=>{rows.push(s.expo);original(s);};
    frame(lastFrameT+16,false);const manual=rows.at(-1);settings.expoAuto=true;
    for(let i=0;i<6;i++)frame(lastFrameT+16,false);
    const auto=rows.slice(1);settings.compare=true;frame(lastFrameT+16,false);const common=rows.at(-1);settings.compare=false;
    renderer.draw=original;return {manual,auto,common};
   });assert.equal(exposure.manual,.125);assert.equal(exposure.common,.125);for(let i=1;i<exposure.auto.length;i++)assert(Math.abs(exposure.auto[i]-exposure.auto[i-1])<.01);
   report.controls.push({api,exposure,pause:true,keyboard:true,pointers:true,clipboard:true,pngDownload:true,resourceCounts:initial});
   await page.evaluate(()=>{settings.expo=.0625;yaw=.57;pitch=.33;dist=14;syncViewUrl();});
   if(api==='webgl2')await page.evaluate(()=>gl.getExtension('WEBGL_lose_context').loseContext());else await page.evaluate(()=>device.destroy());
   await page.waitForFunction(()=>renderState==='failed',null,{polling:50});
   const failed=await page.evaluate(()=>{const u=new URL(document.getElementById('retry').href),n=sampleCount;frame(lastFrameT+16,false);frame(lastFrameT+32,false);return {n,after:sampleCount,yaw:u.searchParams.get('yaw'),expo:u.searchParams.get('expo')};});assert.equal(failed.n,failed.after);assert.equal(failed.expo,'0.0625');assert.equal(failed.yaw,'0.5700');
   assert(Object.values(await counts(page)).every(n=>n===0),'resources released on failure');
   await page.locator(api==='webgpu'?'#fallback':'#retry').click();
   await page.waitForFunction(()=>renderState==='ready',null,{polling:100,timeout:90000});assert.equal(await page.evaluate(()=>settings.expo),.0625);
   if(api==='webgpu')assert((await page.evaluate(()=>renderer.api)).startsWith('WebGL2'));
   await page.evaluate(()=>{window.failedDraws=0;renderer.draw=()=>{failedDraws++;throw new Error('Injected draw failure');};frame(lastFrameT+16,false);frame(lastFrameT+32,false);});
   assert.equal(await page.evaluate(()=>failedDraws),1,'draw failure reported once');
   assert.equal(await page.evaluate(()=>renderState),'failed');
   assert.deepEqual(errors,[]);report.lifecycle.push({api,loss:true,stopsDrawing:true,recovery:true,drawFailureStops:true,hdrFallbackNoException:true});await context.close();
  }
  for(const [api,modes] of [['webgl2',['no-gl','compile','framebuffer']],['webgpu',['no-gpu','gpu-pipeline']]]){
   if(!o.apis.includes(api))continue;
   for(const mode of modes){const {page,context,errors}=await open(api,mode);assert.equal(await page.evaluate(()=>renderState),'failed',mode);assert(await page.locator('#retry').isVisible());assert.deepEqual(errors,[]);report.lifecycle.push({api,initializationFailure:mode,recoveryAction:true});await context.close();}
  }
  // Narrow portrait, DPR 2 and reduced motion, with production controls visible.
  const {page,context,errors}=await open('webgl2','',{width:360,height:740},true);
  assert.equal(await page.evaluate(()=>settings.paused),true);await page.evaluate(()=>frame(performance.now(),false));
  await page.locator('#gear').click();await page.locator('#oExpo').scrollIntoViewIfNeeded();
  const bounds=await page.locator('#menu').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=360&&bounds.y+bounds.height<=740);
  await page.waitForTimeout(650);await page.screenshot({path:path.join(out,'mobile-options.png')});
  await page.locator('#advGfx').locator('summary').click();
  await page.locator('#oHdr').scrollIntoViewIfNeeded();assert(await page.locator('#oHdr').isVisible());
  await page.locator('#oHdr').press('Escape');
  const cdp=await context.newCDPSession(page),d0=await page.evaluate(()=>dist);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:100,y:300,id:1},{x:200,y:300,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:80,y:300,id:1},{x:240,y:300,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert((await page.evaluate(()=>dist))<d0,'native browser pinch zoom');
  assert.equal(await page.evaluate(()=>pts.size),0);await cdp.detach();
  report.controls.push({viewport:[360,740],dpr:2,reducedMotionPaused:true,nativeTouchPinch:true,menuBounds:bounds});assert.deepEqual(errors,[]);await context.close();
  H.writeReport(report);console.log(JSON.stringify(report));
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
