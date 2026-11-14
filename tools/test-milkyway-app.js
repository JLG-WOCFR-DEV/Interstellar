#!/usr/bin/env node
'use strict';
// D7: the application loads the NASA Milky Way map from milkyway.js, and falls
// back to the procedural band when the file is blocked or cannot be decoded.
// GPU_ARGS=--use-angle=metal node tools/test-milkyway-app.js   (through Portly)
// Cases, WebGL2 and WebGPU: map loaded; milkyway.js blocked by the network;
// milkyway.js present but its image corrupt. In every case the app starts,
// draws a frame, raises no page error and logs no console error of its own
// (the browser's own "failed to load" line of a blocked request is the only
// console error accepted, and only for milkyway.js); the fallback warns once.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const H=require('./browser-harness'),F=require('./fixtures');
const root=path.join(__dirname,'..');

function ffmpegCodes(){
  const B=require('./build-milkyway'),r=B.readJs(path.join(root,'milkyway.js'));return r.codes;
}
async function runCase(api,kind){
  const o=F.options('browser',{API:api,WIDTH:'640',HEIGHT:'360',QUALITY:'low',SAMPLES:'1',TABLE:'0'});
  const run=await H.start(o);
  const log=[];
  try{
    const context=await run.browser.newContext({viewport:{width:o.width,height:o.height},deviceScaleFactor:1});
    if(kind==='blocked')await context.route('**/milkyway.js',r=>r.abort());
    if(kind==='corrupt')await context.route('**/milkyway.js',r=>r.fulfill({contentType:'text/javascript',
      body:'window.MILKY_WAY_PARAMS={"format":"image/webp","width":2048,"height":1024,"gamma":4,"max":2.6};window.MILKY_WAY_B64="'+Buffer.from('not an image').toString('base64')+'";'}));
    context.on('page',page=>{
      page.on('pageerror',e=>log.push({type:'pageerror',text:e.message}));
      page.on('console',m=>log.push({type:m.type(),text:m.text(),url:m.location()?.url||''}));
    });
    const page=await H.openApp(run,o,api,true,false,context);
    await H.prepare(page,o,{...o.views[0],animated:false});
    const frame=await H.render(page,1,true);
    assert.equal(frame.w,o.width,'a frame is drawn');
    const state=await page.evaluate(()=>({status:window.milkyWayStatus,faint:faintSkyRes(),image:milkyWayImage?{w:milkyWayImage.w,h:milkyWayImage.h}:null,
      sample:milkyWayImage?Array.from(milkyWayImage.rgba.filter((_,i)=>i%4!==3&&i%97===0)):null}));
    const pageErrors=log.filter(e=>e.type==='pageerror'),errors=log.filter(e=>e.type==='error'),warnings=log.filter(e=>e.type==='warning'&&/^Voie lactée/.test(e.text));
    assert.deepEqual(pageErrors,[],'no page error');
    const own=errors.filter(e=>!(kind==='blocked'&&/milkyway\.js$/.test(e.url)&&/Failed to load resource/.test(e.text)));
    assert.deepEqual(own,[],'no console error from the application');
    const result={api,kind,status:state.status,faintSkyRes:state.faint,consoleErrors:errors.map(e=>e.text),warnings:warnings.map(e=>e.text)};
    if(kind==='loaded'){
      assert.equal(state.status.source,'nasa','map loaded, not the fallback');
      assert.deepEqual(state.image,{w:2048,h:1024});assert.equal(state.faint,2048,'faint layers at the map size');
      assert.equal(warnings.length,0,'no fallback warning');
      // Browser decoding (libwebp) against ffmpeg's, reported without threshold.
      const codes=ffmpegCodes();let n=0,se=0,max=0;
      for(let i=0,k=0;i<2048*1024*4;i++){if(i%4===3||i%97!==0)continue;const c=codes[(i>>2)*3+(i%4)],d=state.sample[k++]-c;se+=d*d;max=Math.max(max,Math.abs(d));n++;}
      result.browserVsFfmpeg={samples:n,rmseCodes:Math.sqrt(se/n),maxCodes:max};
    }else{
      assert.equal(state.status.source,'procedural','fallback active');
      assert.equal(state.image,null);assert.equal(state.faint,1024,'faint layers at 1024, as before D7');
      assert.equal(warnings.length,1,'the fallback is reported once');
    }
    console.log(JSON.stringify(result));
    return result;
  }finally{await run.close();}
}
(async()=>{
  assert(fs.existsSync(path.join(root,'milkyway.js')),'milkyway.js in the repository');
  execFileSync('ffmpeg',['-version'],{stdio:'ignore'});
  const results=[];
  for(const api of ['webgl2','webgpu'])for(const kind of ['loaded','blocked','corrupt'])results.push(await runCase(api,kind));
  if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify(results,null,1)+'\n');
  console.log(JSON.stringify({ok:'milkyway app',cases:results.length}));
})().catch(e=>{console.error(e);process.exitCode=1;});
