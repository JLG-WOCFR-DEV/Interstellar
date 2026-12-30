#!/usr/bin/env node
'use strict';
// V1 acceptance: real browser lifecycle, controls and fixed post-process fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('./fixtures'),H=require('./browser-harness');
const out=process.env.OUTPUT_DIR||'artifacts/v1-review';fs.mkdirSync(out,{recursive:true});
(async()=>{
 const o=F.options('browser',{...process.env,QUALITY:'low'});o.views=[];o.legacyRequired=true;const run=await H.start(o),report={...run.metadata,lifecycle:[],controls:[],render:[]};
 const open=async(api,mode='',viewport={width:640,height:360},reduced=false,startUrl)=>{
  const context=await run.browser.newContext({viewport,deviceScaleFactor:viewport.width===360?2:1,isMobile:viewport.width===360,hasTouch:viewport.width===360,reducedMotion:reduced?'reduce':'no-preference'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({mode})=>{
   window.requestAnimationFrame=()=>0;
   window.resources={};
   if(mode==='no-gpu')Object.defineProperty(navigator,'gpu',{value:undefined});
   if(mode==='no-adapter'&&navigator.gpu)navigator.gpu.requestAdapter=async()=>null;
   if(mode==='device'&&window.GPUAdapter)GPUAdapter.prototype.requestDevice=async()=>{throw new Error('Injected device failure');};
   if(window.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(...args){
    const d=await request.apply(this,args);window.device=d;
    for(const type of ['Texture','Buffer']){const make=d['create'+type].bind(d),live=new Set();window.resources['gpu'+type]=live;d['create'+type]=(...params)=>{const r=make(...params),destroy=r.destroy.bind(r);live.add(r);r.destroy=()=>{live.delete(r);destroy();};return r;};}
    if(mode==='gpu-pipeline'){d.createRenderPipeline=()=>{throw new Error('Injected pipeline failure');};d.createRenderPipelineAsync=()=>Promise.reject(new Error('Injected pipeline failure'));}
    return d;
   };}
  },{mode});
  await page.goto(run.url+(startUrl ?? '/?nointro=1&quality=low&yaw=0.2800&expo=0.0625'+(api?'&api='+api:'')));
  if(mode){
   await page.waitForURL(url=>url.pathname==='/legacy/',{timeout:90000});
   await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{polling:100,timeout:90000});
   return {page,context,errors};
  }
  await page.waitForFunction(()=>typeof renderState!=='undefined'&&['ready','failed'].includes(renderState),null,{polling:100,timeout:90000});
  if(await page.evaluate(()=>renderState === 'ready')) await H.waitForAssets(page);
  return {page,context,errors};
 };
 const counts=page=>page.evaluate(()=>Object.fromEntries(Object.entries(resources).map(([k,v])=>[k,v.size])));
 try{
  for(const api of o.apis){
   const {page,context,errors}=await open(api);
   assert.equal(await page.evaluate(()=>renderState),'ready');
   assert.equal(await page.locator('#ui').evaluate(el=>el.classList.contains('dismissed')),false);
   await page.locator('#c').focus();
   await page.keyboard.press('?');
   assert.equal(await page.locator('#shortcuts').evaluate(el=>el.open),true);
   assert.equal(await page.locator('#ui').evaluate(el=>el.classList.contains('dismissed')),true);
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('#shortcuts').evaluate(el=>el.open),false);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'c');
   await page.evaluate(()=>frame(performance.now()));
   await page.evaluate(()=>{for(const mode of [1,2,0]){settings.hdrMode=mode;applyCanvasHdr();frame(performance.now());}});
   await context.grantPermissions(['clipboard-read','clipboard-write']);
   await page.locator('#gear').click();
   await page.locator('#oLink').click();
   const copied=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(new URL(copied).searchParams.get('expo'),'0.0625');
   const downloading=page.waitForEvent('download');await page.locator('#oShot').click();await page.evaluate(()=>frame(lastFrameT+16));
   const download=await downloading;await download.saveAs(path.join(out,api+'-capture.png'));assert(fs.statSync(path.join(out,api+'-capture.png')).size>1000);
   await page.locator('#oShot').press('Escape');
   const initial=await counts(page);
   await page.evaluate(()=>{for(let i=0;i<5;i++){renderer.resize(320+i*16,240+i*8);renderer.setSky(bakeSky(64));}renderer.resize(innerWidth,innerHeight);frame(performance.now());});
   assert.deepEqual(await counts(page),initial,'resource count stable across resize/sky replacements');
   await page.locator('#gear').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'oGargantua');
   const advanced=page.locator('#advanced');
   assert.equal(await advanced.evaluate(el=>el.open),false);
   for(const id of ['oGargantua','oPhysics','oPerformance','oPause','oExpo','oQuality','oShot','oLink'])
    assert(await page.locator('#'+id).isVisible());
   await page.locator('#oPhysics').click();
   assert.equal(await page.evaluate(()=>settings.style),'physics');
   assert.equal(new URL(page.url()).searchParams.get('style'),'physics');
   await page.locator('#oQuality').selectOption('medium');
   await page.locator('#oPerformance').click();
   assert.equal(await page.evaluate(()=>settings.quality),'low');
   assert.equal(await page.locator('#oQuality').inputValue(),'low');
   await page.locator('#oPause').click();
   assert.equal(await page.locator('#pause').getAttribute('aria-pressed'),'true');
   await page.locator('#pause').click();
   assert.equal(await page.locator('#oPause').getAttribute('aria-pressed'),'false');
   await advanced.locator('summary').click();
   assert.equal(await advanced.evaluate(el=>el.open),true);
   await page.locator('#oSpin').evaluate(el=>{el.value='.4';});
   await page.locator('#oCam').press('KeyK');assert.equal(await page.evaluate(()=>settings.metric),'schwarzschild','widget does not activate shortcut');
   await page.locator('#oReset').click();assert.equal(await page.evaluate(()=>dist),17.5);
   await page.locator('#oCam').press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.id),'gear');
   await page.locator('#c').focus();const yaw0=await page.evaluate(()=>yaw);await page.keyboard.press('ArrowRight');assert((await page.evaluate(()=>yaw))>yaw0);
   const hud=page.locator('#performanceHud');
   await page.keyboard.press('KeyH');assert(await hud.isVisible());
   const gpuTiming=await page.evaluate(()=>renderer.timestamps === true);
   for(let i=0;i<3;i++) await page.evaluate(async()=>{
    frame(lastFrameT+600);
    await device.queue.onSubmittedWorkDone();
   });
   if(gpuTiming){
    await page.waitForFunction(()=>qualityPilot.stats.source==='gpu',null,{polling:50});
    await page.evaluate(()=>frame(lastFrameT+600));
   }
   const stats=await hud.textContent();
   assert.match(stats,/FPS \(rendu\)\s+\d+\.\d+\s+Scène\s+\d+ × \d+(?: \(\d+\.\d+×(?: \/ mouvement \d+\.\d+×)?\))?\s+Cache\s+.+/);
   assert.match(stats,gpuTiming?/Temps GPU\s+\d+\.\d+ ms/:/Temps GPU\s+—/);
   await page.keyboard.press('KeyH');assert(!(await hud.isVisible()));
   await page.evaluate(()=>{keys.KeyW=true;vyaw=.1;dispatchEvent(new Event('blur'));});assert.equal(await page.evaluate(()=>keys.KeyW||dragging||vyaw!==0),false);
   // Touch dispatch exercises the actual Pointer Events handlers, including cancellation.
   await page.evaluate(()=>{const send=(type,id,x)=>canvas.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:100,bubbles:true}));
    // Synthetic pointers cannot acquire capture, so cover capture separately with real mouse below.
    const capture=canvas.setPointerCapture;canvas.setPointerCapture=()=>{};
    send('pointerdown',1,100);send('pointerdown',2,200);send('pointermove',2,250);send('pointercancel',1,100);send('pointercancel',2,250);canvas.setPointerCapture=capture;
   });assert.equal(await page.evaluate(()=>pts.size===0&&!dragging&&vyaw===0),true);
   await page.mouse.move(160,200);await page.mouse.down();await page.mouse.move(200,220);await page.mouse.up();assert.equal(await page.evaluate(()=>pts.size===0&&!dragging),true);
   await page.evaluate(()=>{settings.speed=1;setCameraMode('cinematic');frame(performance.now());});
   await page.locator('#pause').click();
   const paused=await page.evaluate(()=>{frame(lastFrameT+16);const a=[yaw,diskTime,visualTime];frame(lastFrameT+250);return {a,b:[yaw,diskTime,visualTime]};});assert.deepEqual(paused.a,paused.b,'pause freezes camera, disk and grain');
   await page.locator('#pause').click();const resumed=await page.evaluate(()=>{const a=yaw;frame(lastFrameT+16);return yaw-a;});assert(resumed>0&&resumed<.01,'resume without cinematic jump');
   const exposure=await page.evaluate(()=>{
    setCameraMode('orbit');dist=3;pitch=.05;settings.expo=.125;settings.expoAuto=false;
    const original=renderer.draw.bind(renderer),rows=[];renderer.draw=s=>{rows.push(s.expo);original(s);};
    frame(lastFrameT+16);const manual=rows.at(-1);settings.expoAuto=true;
    for(let i=0;i<6;i++)frame(lastFrameT+16);
    const auto=rows.slice(1);settings.compare=true;frame(lastFrameT+16);const common=rows.at(-1);settings.compare=false;
    renderer.draw=original;return {manual,auto,common};
   });assert.equal(exposure.manual,.125);assert.equal(exposure.common,.125);for(let i=1;i<exposure.auto.length;i++)assert(Math.abs(exposure.auto[i]-exposure.auto[i-1])<.01);
   report.controls.push({api,exposure,pause:true,keyboard:true,pointers:true,clipboard:true,pngDownload:true,resourceCounts:initial});
   await page.evaluate(()=>{settings.expo=.0625;yaw=.57;pitch=.33;dist=14;syncViewUrl();});
   await page.evaluate(()=>device.destroy());
   await page.waitForFunction(()=>renderState==='failed',null,{polling:50});
   const failed=await page.evaluate(()=>{const u=new URL(document.getElementById('retry').href),n=sampleCount;frame(lastFrameT+16);frame(lastFrameT+32);return {n,after:sampleCount,yaw:u.searchParams.get('yaw'),expo:u.searchParams.get('expo')};});assert.equal(failed.n,failed.after);assert.equal(failed.expo,'0.0625');assert.equal(failed.yaw,'0.5700');
   assert(Object.values(await counts(page)).every(n=>n===0),'resources released on failure');
   const fallback=await page.locator('#fallback').getAttribute('href');
   const fallbackUrl=new URL(fallback);assert.equal(fallbackUrl.pathname,'/legacy/');
   assert.equal(fallbackUrl.searchParams.has('api'),false);
   assert.equal(fallbackUrl.searchParams.get('yaw'),'0.5700');
   assert.equal(fallbackUrl.searchParams.get('expo'),'0.0625');
   await page.locator('#retry').click();
   await page.waitForFunction(()=>renderState==='ready',null,{polling:100,timeout:90000});await H.waitForAssets(page);assert.equal(await page.evaluate(()=>settings.expo),.0625);
   assert((await page.evaluate(()=>renderer.api)).startsWith('WebGPU'));
   await page.evaluate(()=>{window.failedDraws=0;renderer.draw=()=>{failedDraws++;throw new Error('Injected draw failure');};frame(lastFrameT+16);frame(lastFrameT+32);});
   assert.equal(await page.evaluate(()=>failedDraws),1,'draw failure reported once');
   assert.equal(await page.evaluate(()=>renderState),'failed');
   await page.goto(fallback);
   await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{polling:100,timeout:90000});
   assert.equal(await page.evaluate(()=>settings.expo),.0625);
   assert.equal(await page.evaluate(()=>yaw),.57);
   const legacyMean=await page.evaluate(()=>{
    frame(lastFrameT+16);
    const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;
    const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);
    const p=ctx.getImageData(0,0,c.width,c.height).data;let sum=0;
    for(let i=0;i<p.length;i+=4)sum+=p[i]+p[i+1]+p[i+2];
    return sum/(c.width*c.height*3);
   });assert(legacyMean>1,'frozen V1 displays a non-black image');
   assert.deepEqual(errors,[]);report.lifecycle.push({api,loss:true,stopsDrawing:true,recovery:true,legacyFallback:true,legacyMean,drawFailureStops:true,hdrFallbackNoException:true});await context.close();
  }
  for(const mode of ['no-gpu','no-adapter','device','gpu-pipeline']){
   const {page,context,errors}=await open('webgpu',mode);
   const url=new URL(page.url());assert.equal(url.pathname,'/legacy/');
   assert.equal(url.searchParams.has('api'),false);
   assert.equal(url.searchParams.get('yaw'),'0.2800');assert.equal(url.searchParams.get('expo'),'0.0625');
   assert.equal(await page.evaluate(()=>settings.expo),.0625);
   assert.deepEqual(errors,[]);report.lifecycle.push({api:'webgpu',initializationFailure:mode,legacyRedirect:true});await context.close();
  }
  // Default startup and obsolete selectors all select the current renderer.
  for(const selector of ['', 'webgpu', 'webgl2']){
   const {page,context,errors}=await open(selector);
   assert((await page.evaluate(()=>renderer.api)).startsWith('WebGPU'));
   assert.equal(new URL(page.url()).searchParams.has('api'),false);
   assert(!(await page.locator('#oApi').textContent()).includes('expérimental'));
   assert.deepEqual(errors,[]);report.lifecycle.push({selector,webgpu:true});await context.close();
  }
  // Narrow portrait, DPR 2 and reduced motion, with production controls visible.
  const {page,context,errors}=await open('webgpu','',{width:360,height:740},true);
  assert.equal(await page.evaluate(()=>settings.paused),true);await page.evaluate(()=>frame(performance.now()));
  await page.locator('#gear').click();await page.locator('#oExpo').scrollIntoViewIfNeeded();
  const bounds=await page.locator('#menu').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=360&&bounds.y+bounds.height<=740);
  await page.waitForTimeout(650);await page.screenshot({path:path.join(out,'mobile-options.png')});
  await page.locator('#advanced summary').tap();
  await page.locator('#oHdr').scrollIntoViewIfNeeded();assert(await page.locator('#oHdr').isVisible());
  await page.locator('#oHdr').press('Escape');
  const cdp=await context.newCDPSession(page),d0=await page.evaluate(()=>dist);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:100,y:300,id:1},{x:200,y:300,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:80,y:300,id:1},{x:240,y:300,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert((await page.evaluate(()=>dist))<d0,'native browser pinch zoom');
  assert.equal(await page.evaluate(()=>pts.size),0);await cdp.detach();
  await page.setViewportSize({width:844,height:390});
  await page.locator('#gear').tap();
  const landscape=await page.locator('#menu').boundingBox();
  const disclosure=await page.locator('#advanced summary').boundingBox();
  assert(landscape.y+landscape.height<=390 && disclosure.y+disclosure.height<=landscape.y+landscape.height,
    'essential controls and advanced disclosure fit on the landscape viewport');
  report.controls.push({viewport:[360,740],dpr:2,reducedMotionPaused:true,nativeTouchPinch:true,
   menuBounds:bounds,landscapeMenuBounds:landscape});assert.deepEqual(errors,[]);await context.close();
  // I3 — Interstellar preset: applied settings, produced URL, and doppler round-trip.
  {
   const api=o.apis[0];
   const {page,context,errors}=await open(api);
   assert.equal(await page.evaluate(()=>document.getElementById('oGargantua').textContent),'Interstellar');
   assert.match(await page.locator('#shortcuts').textContent(),/I\s*Interstellar/);
   const dirty=()=>page.evaluate(()=>{
    settings.metric='schwarzschild';settings.spin=0.2;settings.style='physics';settings.doppler=true;
    settings.expo=0.25;settings.ana=true;settings.ghost=true;settings.ca=true;settings.vig=false;
    settings.fov=70;settings.jets=true;settings.compare=true;settings.cam='free';settings.filmBurn=true;settings.gasGlow=true;settings.pillars=true;
    yaw=1.2;pitch=0.4;dist=8;vyaw=vpitch=0;
   });
   const read=()=>page.evaluate(()=>{
    const u=viewUrl(),p=u.searchParams;
    return {
     metric:settings.metric,spin:settings.spin,style:settings.style,doppler:settings.doppler,
     fov:settings.fov,pitch,dist,yaw,expo:settings.expo,ana:settings.ana,ghost:settings.ghost,
     filmBurn:settings.filmBurn,filmBox:document.getElementById('oFilmBurn').checked,film:p.get('film'),
     gasGlow:settings.gasGlow,glowBox:document.getElementById('oGasGlow').checked,glow:p.get('glow'),
     pillars:settings.pillars,pillarBox:document.getElementById('oPillars').checked,pillarLink:p.get('pillars'),
     ca:settings.ca,vig:settings.vig,jets:settings.jets,compare:settings.compare,cam:settings.cam,
     dopplerBox:document.getElementById('oDoppler').checked,
     anaBox:document.getElementById('oAna').checked,ghostBox:document.getElementById('oGhost').checked,
     caBox:document.getElementById('oCA').checked,vigBox:document.getElementById('oVig').checked,
     expoLabel:document.getElementById('oExpoValue').textContent,
     barDoppler:new URL(location.href).searchParams.get('doppler'),
     url:u.toString(),copied:copyViewLink(),
     params:{
      kerr:p.get('kerr'),spin:p.get('spin'),yaw:p.get('yaw'),pitch:p.get('pitch'),dist:p.get('dist'),
      fov:p.get('fov'),expo:p.get('expo'),doppler:p.get('doppler'),style:p.get('style'),cam:p.get('cam'),
      jets:p.get('jets'),compare:p.get('compare')
     }
    };
   });
   const expectPreset=s=>{
    assert.equal(s.metric,'kerr');assert.equal(s.spin,0.6);assert.equal(s.style,'cinema');
    assert.equal(s.doppler,false);assert.equal(s.fov,46);assert.equal(s.pitch,0.06);assert.equal(s.dist,17.5);
    assert.equal(s.yaw,0.28);assert.equal(s.expo,0.0625);assert.equal(s.ana,false);assert.equal(s.ghost,false);
    assert.equal(s.ca,false);assert.equal(s.vig,true);assert.equal(s.jets,false);assert.equal(s.compare,false);
    assert.equal(s.cam,'orbit');assert.equal(s.dopplerBox,false);assert.equal(s.anaBox,false);
    assert.equal(s.ghostBox,false);assert.equal(s.caBox,false);assert.equal(s.vigBox,true);
    assert.equal(s.expoLabel,'-4.0 EV');assert.equal(s.barDoppler,'0');assert.equal(s.copied,s.url);
    assert.equal(s.filmBurn,false);assert.equal(s.filmBox,false);assert.equal(s.film,null);
    assert.equal(s.gasGlow,false);assert.equal(s.glowBox,false);assert.equal(s.glow,null);
    assert.equal(s.pillars,false);assert.equal(s.pillarBox,false);assert.equal(s.pillarLink,null);
    assert.equal(s.params.kerr,'1');assert.equal(s.params.spin,'0.6');assert.equal(s.params.yaw,'0.2800');
    assert.equal(s.params.pitch,'0.0600');assert.equal(s.params.dist,'17.500');assert.equal(s.params.fov,'46');
    assert.equal(s.params.expo,'0.0625');assert.equal(s.params.doppler,'0');assert.equal(s.params.style,null);
    assert.equal(s.params.cam,'orbit');assert.equal(s.params.jets,null);assert.equal(s.params.compare,null);
   };
   await dirty();
   await page.locator('#gear').click();
   await page.locator('#oGargantua').click();
   const clicked=await read();
   expectPreset(clicked);
   await dirty();
   await page.locator('#c').focus();
   await page.keyboard.press('KeyI');
   const keyed=await read();
   expectPreset(keyed);
   const ready=async()=>{
    await page.waitForFunction(()=>typeof renderState!=='undefined'&&['ready','failed'].includes(renderState),null,{polling:100,timeout:90000});
    assert.equal(await page.evaluate(()=>renderState),'ready');
   };
   // The overexposed film: its box, its link, and the state the renderer gets.
   const film=()=>page.evaluate(()=>({on:settings.filmBurn,box:document.getElementById('oFilmBurn').checked,link:viewUrl().searchParams.get('film')}));
   // The volumetric light goes the same way.
   const glow=()=>page.evaluate(()=>({on:settings.gasGlow,box:document.getElementById('oGasGlow').checked,link:viewUrl().searchParams.get('glow')}));
   // So do the pillars in the sky, which bring it back.
   const pillars=()=>page.evaluate(()=>({on:settings.pillars,box:document.getElementById('oPillars').checked,sky:settings.stars,link:viewUrl().searchParams.get('pillars')}));
   await page.evaluate(()=>document.getElementById('oStars').click());
   assert.equal((await pillars()).sky,false);
   await page.evaluate(()=>document.getElementById('oPillars').click());
   assert.deepEqual(await pillars(),{on:true,box:true,sky:true,link:'1'});
   await page.evaluate(()=>document.getElementById('oFilmBurn').click());
   await page.evaluate(()=>document.getElementById('oGasGlow').click());
   assert.deepEqual(await glow(),{on:true,box:true,link:'1'});
   assert.deepEqual(await film(),{on:true,box:true,link:'1'});
   await page.goto(await page.evaluate(()=>viewUrl().toString()));
   await ready();
   assert.deepEqual(await film(),{on:true,box:true,link:'1'},'the link keeps the film');
   assert.deepEqual(await glow(),{on:true,box:true,link:'1'},'the link keeps the light');
   assert.deepEqual(await pillars(),{on:true,box:true,sky:true,link:'1'},'the link keeps the pillars');
   await page.goto(clicked.copied);
   await ready();
   assert.deepEqual(await film(),{on:false,box:false,link:null},'a link without it is the default image');
   assert.deepEqual(await glow(),{on:false,box:false,link:null});
   assert.deepEqual(await pillars(),{on:false,box:false,sky:true,link:null});
   const reloaded=await page.evaluate(()=>({
    metric:settings.metric,spin:settings.spin,style:settings.style,doppler:settings.doppler,
    fov:settings.fov,pitch,dist,yaw,expo:settings.expo,cam:settings.cam,
    box:document.getElementById('oDoppler').checked
   }));
   assert.equal(reloaded.metric,'kerr');assert.equal(reloaded.spin,0.6);assert.equal(reloaded.style,'cinema');
   assert.equal(reloaded.doppler,false);assert.equal(reloaded.box,false);assert.equal(reloaded.fov,46);
   assert.equal(reloaded.pitch,0.06);assert.equal(reloaded.dist,17.5);assert.equal(reloaded.yaw,0.28);
   assert.equal(reloaded.expo,0.0625);assert.equal(reloaded.cam,'orbit');
   const legacy=new URL(run.url+'/?nointro=1&quality=low&api='+api+'&kerr=1&yaw=0.2800&pitch=0.0600&dist=17.500&fov=46&spin=0.6&expo=0.0625');
   await page.evaluate(()=>localStorage.clear());
   await page.goto(legacy.toString());
   await ready();
   assert.equal(await page.evaluate(()=>settings.doppler),true,'old view link keeps the default doppler on');
   assert.equal(await page.evaluate(()=>document.getElementById('oDoppler').checked),true);
   await page.evaluate(()=>localStorage.setItem('gargantua_settings_v11',JSON.stringify({doppler:false,speed:0,cam:'orbit',hdrMode:0,skyRes:1024})));
   await page.goto(legacy.toString());
   await ready();
   assert.equal(await page.evaluate(()=>settings.doppler),false,'absent doppler keeps the stored value');
   legacy.searchParams.set('doppler','1');
   await page.goto(legacy.toString());
   await ready();
   assert.equal(await page.evaluate(()=>settings.doppler),true,'doppler=1 overrides a stored false');
   legacy.searchParams.set('doppler','0');
   await page.goto(legacy.toString());
   await ready();
   assert.equal(await page.evaluate(()=>settings.doppler),false);
   assert.deepEqual(errors,[]);
   report.controls.push({interstellarPreset:true,api,dopplerParam:'0',legacyDoppler:true});
   await context.close();
  }
  // U2 — The base URL uses Interstellar only when no saved settings exist.
  {
   const {page,context,errors}=await open('', '', undefined, false, '/');
   const state=()=>page.evaluate(()=>({metric:settings.metric,spin:settings.spin,style:settings.style,
    doppler:settings.doppler,expo:settings.expo,yaw,pitch,dist}));
   assert.deepEqual(await state(),{metric:'kerr',spin:.6,style:'cinema',doppler:false,expo:.0625,yaw:.28,pitch:.06,dist:17.5});
   await page.evaluate(()=>localStorage.setItem('gargantua_settings_v11',
    JSON.stringify({metric:'schwarzschild',doppler:true,expo:.125,style:'physics'})));
   await page.reload();
   await page.waitForFunction(()=>renderState==='ready',null,{polling:100,timeout:90000});
   const saved=await state();
   assert.equal(saved.metric,'schwarzschild');assert.equal(saved.doppler,true);
   assert.equal(saved.expo,.125);assert.equal(saved.style,'physics');
   await page.goto(run.url+'/?kerr=1&doppler=0&expo=0.0625&yaw=0.5&nointro=1');
   await page.waitForFunction(()=>renderState==='ready',null,{polling:100,timeout:90000});
   assert.deepEqual(await state(),{metric:'kerr',spin:.6,style:'cinema',doppler:false,expo:.0625,yaw:.5,pitch:.068,dist:17.5});
   // MA14 — Without spin the shots keep the hole, and its gas is Kerr's.
   const still=await page.evaluate(()=>{
    const view=(metric,spin,dist)=>{Object.assign(settings,{metric,spin});
     return buildRenderState({camPos:new Float32Array([0,.12*dist,dist]),rot:[1,0,0,0,1,0,0,0,1]},
      {dt:0,expo:1,t:0,jx:0,jy:0,cacheMode:false,reuseScene:false});};
    const pick=s=>({kerr:s.kerr,spin:s.spin,nearDisk:s.nearDisk,gasDepth:s.gasDepth,steps:s.steps});
    const near=pick(view('schwarzschild',.6,5)),kerr=pick(view('kerr',0,5)),far=pick(view('schwarzschild',.6,17.5));
    settings.metric='schwarzschild';shoot('edge');
    const kept=settings.metric,burst=canBurst(),closest=orbitDistMin();
    settings.style='physics';
    const grey=pick(view('schwarzschild',.6,5)),tables=orbitDistMin();
    setCameraMode('fall');
    return {near,kerr,far,kept,burst,closest,grey,tables,fall:settings.metric};
   });
   assert.deepEqual(still.near,{...still.kerr,kerr:false});
   assert.equal(still.near.gasDepth,1);assert.equal(still.far.nearDisk,false);
   assert.equal(still.kept,'schwarzschild');assert(still.burst);assert.equal(still.closest,2.55);
   assert.equal(still.grey.gasDepth,0);assert.equal(still.tables,4);
   assert.equal(still.fall,'kerr','in Physique only Kerr is traced that far down');
   assert.deepEqual(errors,[]);
   report.controls.push({freshInterstellar:true,persistedSettings:true,sharedLinkOverrides:true,shortcutHelp:true});
   await context.close();
  }
  H.writeReport(report);console.log(JSON.stringify(report));
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
