#!/usr/bin/env node
'use strict';
// A cache built at one disk time and re-shaded at another must match the
// direct trace, reuse disk-time changes, rebuild camera changes and hold still
// images. Default: both APIs and cached-image parity; API selects a single API.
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
  const o=F.options('browser');
  o.views=process.env.VIEW?o.views:views;
  const run=await H.start(o),report={...run.metadata,views:[],comparisons:[]},frames={};
  try{
    for(const api of o.apis){
      const page=await H.openApp(run,o,api);
      for(const v of o.views){
        await H.prepare(page,o,{...v,speed:1});
        await H.render(page,1);
        const r=await page.evaluate(async({t0,t1})=>{
          const gl=window.testGL,device=window.testGPU,w=canvas.width,h=canvas.height,last=window.fixture.last;
          const base={...last,camPos:Float32Array.from(last.camPos),camRot:Float32Array.from(last.camRot),
            sampleCount:1,historyWeight:0,jx:0,jy:0,reuseScene:false};
          const at=(t,extra)=>({...base,diskTime:t,t,...extra});
          // Draw + capture in one task, as in browser-harness.render. Normalize
          // to top-left rows for inter-API comparison; await completion after copy.
          const read=()=>{
            let rgba;
            if(gl){
              const p=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
              rgba=new Uint8Array(w*h*4);
              for(let y=0;y<h;y++)rgba.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);
            }else{
              const c=document.createElement('canvas');c.width=w;c.height=h;
              const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);rgba=ctx.getImageData(0,0,w,h).data;
            }
            const rgb=new Uint8Array(w*h*3);
            for(let i=0;i<w*h;i++)rgb.set(rgba.subarray(i*4,i*4+3),i*3);
            return rgb;
          };
          const draw=async(state,capture=false)=>{
            originalDraw(state);const rgb=capture?read():null;
            if(gl){gl.finish();if(gl.getError()!==gl.NO_ERROR)throw new Error('GL draw/readback error');}
            else await device.queue.onSubmittedWorkDone();
            return rgb;
          };
          const b64=a=>{let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(s);};
          for(let i=0;i<200&&!renderer.cacheInfo().ready;i++){
            await draw(at(t0,{useCache:true}));
            if(renderer.cacheInfo().failed)break;
            await new Promise(r=>setTimeout(r,20));
          }
          if(!renderer.cacheInfo().ready)return {error:'cache not ready',info:renderer.cacheInfo()};
          const direct=await draw(at(t1,{useCache:false}),true);
          const held=await draw(at(t1,{useCache:false,reuseScene:true}),true);
          const rot=Float32Array.from(base.camRot);rot[0]+=1e-3;
          await draw({...at(t0,{useCache:true}),camRot:rot});
          const b0=renderer.cacheInfo().builds;
          await draw(at(t0,{useCache:true}));
          const cached=await draw(at(t1,{useCache:true}),true);
          const b1=renderer.cacheInfo().builds;
          await draw({...at(t1,{useCache:true}),camRot:rot});
          const b2=renderer.cacheInfo().builds;
          return {size:[w,h],direct:b64(direct),held:b64(held),cached:b64(cached),builds:[b0,b1,b2],info:renderer.cacheInfo()};
        },{t0:v.time,t1:v.time+1.37});
        assert(!r.error,api+' '+v.name+': '+r.error+' '+JSON.stringify(r.info||{}));
        const buf=k=>Buffer.from(r[k],'base64');
        const diff=H.imageStats(buf('direct'),buf('cached')),held=H.imageStats(buf('direct'),buf('held'));
        assert(diff.mean>1,api+' '+v.name+': black capture');
        frames[api+'-'+v.name]=buf('cached');
        if(process.env.OUTPUT_DIR){
          const fs=require('node:fs'),path=require('node:path'),[w,h]=r.size;fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});
          for(const k of ['direct','cached'])fs.writeFileSync(path.join(process.env.OUTPUT_DIR,api+'-'+v.name+'-'+k+'.ppm'),Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`),buf(k)]));
        }
        const row={api,name:v.name,...page.testHardware,builds:r.builds,cache:diff,held:{rmse:held.rmse,max:held.max},info:r.info};
        report.views.push(row);console.log(JSON.stringify(row));
        assert(r.builds[1]-r.builds[0]===1,api+' '+v.name+': one build for two disk times');
        assert(r.builds[2]-r.builds[1]===1,api+' '+v.name+': camera change rebuilds');
        assert(diff.rmse<limit(v).rmse&&diff.hotFrac<limit(v).hotFrac,api+' '+v.name+': cache vs direct '+JSON.stringify(diff));
        assert(held.max===0,api+' '+v.name+': held scene redraws the same image');
      }
      H.check(page);await page.close();
    }
    if(o.apis.length===2)for(const v of o.views.filter(v=>v.spin<=0.99)){
      const diff=H.imageStats(frames['webgl2-'+v.name],frames['webgpu-'+v.name]);
      const row={name:v.name,kind:'cross-API-cache',...diff};report.comparisons.push(row);console.log(JSON.stringify(row));
      assert(diff.rmse<2,v.name+': cached API image agreement '+JSON.stringify(diff));
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
