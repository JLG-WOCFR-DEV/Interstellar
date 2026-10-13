#!/usr/bin/env node
'use strict';
// Ray cache (WebGL2): a cache built at one disk time and re-shaded at another
// must match the direct trace at that time; it must not rebuild for a new disk
// time and must rebuild for a new camera. Also checks the held still image.
const assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const names=['schwarzschild-far','schwarzschild-near','kerr-far','kerr-near','kerr-high-spin',
  'schwarzschild-physics','kerr-high-physics','sch-equatorial','kerr-equatorial'];
const views=[...names.map(name=>({...F.catalog.find(v=>v.name===name)})),
  {...F.catalog.find(v=>v.name==='kerr-far'),name:'compare',compare:true}];
// 8-bit canvas after tone mapping. Residuals: one density sample per layer
// (front/back of a traversal), depth of 4th+ traversals lumped into the last
// back layer, unorm16/half packing, terminal light kept behind an opaque disk.
// At a★=0.998 near the horizon, dragged rays sweep long arcs inside the slab:
// only the one-pixel rim of the shadow keeps a visible difference.
const LIMIT={rmse:0.75,hotFrac:0.0005},EXTREME={rmse:3,hotFrac:0.005};
const limit=v=>v.spin>0.99?EXTREME:LIMIT;
(async()=>{
  const o=F.options('browser',{...process.env,API:'webgl2'});
  o.views=process.env.VIEW?o.views:views;
  const run=await H.start(o),report={...run.metadata,views:[]};
  try{
    const page=await H.openApp(run,o,'webgl2');
    for(const v of o.views){
      await H.prepare(page,o,{...v,speed:1});
      await H.render(page,1);
      const r=await page.evaluate(async({t0,t1})=>{
        const gl=window.testGL,w=canvas.width,h=canvas.height,last=window.fixture.last;
        const base={...last,camPos:Float32Array.from(last.camPos),camRot:Float32Array.from(last.camRot),
          sampleCount:1,historyWeight:0,jx:0,jy:0,reuseScene:false};
        const at=(t,extra)=>({...base,diskTime:t,t,...extra});
        const read=()=>{const p=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
          const rgb=new Uint8Array(w*h*3);for(let i=0;i<w*h;i++)rgb.set(p.subarray(i*4,i*4+3),i*3);return rgb;};
        const b64=a=>{let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(s);};
        for(let i=0;i<200&&!renderer.cacheInfo().ready;i++){originalDraw(at(t0,{useCache:true}));gl.finish();await new Promise(r=>setTimeout(r,20));}
        if(!renderer.cacheInfo().ready)return {error:'cache not ready',info:renderer.cacheInfo()};
        originalDraw(at(t1,{useCache:false}));const direct=read();
        originalDraw(at(t1,{useCache:false,reuseScene:true}));const held=read();
        const rot=Float32Array.from(base.camRot);rot[0]+=1e-3;
        originalDraw({...at(t0,{useCache:true}),camRot:rot});
        const b0=renderer.cacheInfo().builds;
        originalDraw(at(t0,{useCache:true}));
        originalDraw(at(t1,{useCache:true}));const cached=read();
        const b1=renderer.cacheInfo().builds;
        originalDraw({...at(t1,{useCache:true}),camRot:rot});
        const b2=renderer.cacheInfo().builds;
        if(gl.getError()!==gl.NO_ERROR)return {error:'GL error'};
        return {size:[w,h],direct:b64(direct),held:b64(held),cached:b64(cached),builds:[b0,b1,b2],info:renderer.cacheInfo()};
      },{t0:v.time,t1:v.time+1.37});
      assert(!r.error,v.name+': '+r.error+' '+JSON.stringify(r.info||{}));
      const buf=k=>Buffer.from(r[k],'base64');
      const diff=H.imageStats(buf('direct'),buf('cached')),held=H.imageStats(buf('direct'),buf('held'));
      if(process.env.OUTPUT_DIR){
        const fs=require('node:fs'),path=require('node:path'),[w,h]=r.size;fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});
        for(const k of ['direct','cached'])fs.writeFileSync(path.join(process.env.OUTPUT_DIR,v.name+'-'+k+'.ppm'),Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`),buf(k)]));
      }
      const row={name:v.name,builds:r.builds,cache:diff,held:{rmse:held.rmse,max:held.max}};
      report.views.push(row);console.log(JSON.stringify(row));
      assert(r.builds[1]-r.builds[0]===1,v.name+': one build for two disk times');
      assert(r.builds[2]-r.builds[1]===1,v.name+': camera change rebuilds');
      assert(diff.rmse<limit(v).rmse&&diff.hotFrac<limit(v).hotFrac,v.name+': cache vs direct '+JSON.stringify(diff));
      assert(held.max===0,v.name+': held scene redraws the same image');
    }
    report.bytes=(await page.evaluate(()=>renderer.cacheInfo())).bytes;
    H.check(page);await page.close();H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
