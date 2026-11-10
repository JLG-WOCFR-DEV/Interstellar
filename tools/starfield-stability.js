#!/usr/bin/env node
'use strict';
// Compare the changing spatial-sampling error against a 2x reference of each
// look separately. A sharper look must not be scored against the old blur.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/stars-2026-10-16/stability');
const before=path.resolve(process.env.BEFORE_DIR||'artifacts/stars-2026-10-16/before');
const w=384,h=432,frames=24;
const v={...F.catalog.find(v=>v.name==='kerr-far'),yaw:.4744,pitch:.0301,dist:24.026,expo:.25,skyGain:3.5,bloom:2,vig:true,time:98.570,animated:true,speed:1};
const sameViewport=process.env.REFERENCE_DPR==='2';
const report={status:'running',reference:sameViewport?'Same CSS viewport, doubled backing resolution':'Double CSS viewport and backing resolution',protocol:'24 frames, 0.15 rad/s, no history; medium, 130 steps, 1 ray. Each look compared with its own 2x spatial reference. Error measured in left/right background corners, excluding the disk. Relative temporal error <= baseline x1.05.',runs:[],results:[]};
fs.mkdirSync(out,{recursive:true});
function write(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
function reduce(p){const a=new Float32Array(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
  const i=(y*2*w*2+x*2)*3+c;a[(y*w+x)*3+c]=(p[i]+p[i+3]+p[i+w*6]+p[i+w*6+3])*.25;
}return a;}
function metric(seq,ref){let temporal=0,spatial=0,n=0,sn=0;
  for(let t=0;t<frames;t++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if((x>=w*.28&&x<w*.72)||(y>=h*.35&&y<h*.65))continue;
    for(let c=0;c<3;c++){const i=(y*w+x)*3+c,e=seq[t][i]-ref[t][i];spatial+=e*e;sn++;
      if(t){const prev=seq[t-1][i]-ref[t-1][i];temporal+=(e-prev)**2;n++;}}
  }return {temporalRmse:Math.sqrt(temporal/n),spatialRmse:Math.sqrt(spatial/sn)};
}
(async()=>{
  for(const api of ['webgl2','webgpu'])for(const skyRes of [1024,4096]){
    const row={api,skyRes};
    for(const phase of ['before','after']){
      const seqs={};
      for(const scale of [1,2]){
        const o=F.options('browser',{API:api,WIDTH:String(w*scale),HEIGHT:String(h*scale),SAMPLES:'1'});
        if(phase==='before')o.sourceDir=before;
        const run=await H.start(o);report.runs.push({phase,scale,skyRes,api,...run.metadata});write();
        try{
          const page=await H.openApp(run,o,api);
          assert.equal(page.testHardware.software,false,'hardware GPU required');
          if(skyRes!==1024)await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},skyRes);
          await H.prepare(page,o,v);
          if(scale===2 && sameViewport){
            await page.setViewportSize({width:w,height:h});await page.waitForTimeout(180);
            await page.evaluate(()=>{clearTimeout(resizeTimer);Object.defineProperty(window,'devicePixelRatio',{value:2});_dprCap=2;resizeRenderer();});
            assert.deepEqual(await page.evaluate(()=>[canvas.width,canvas.height]),[w*2,h*2],'2x backing at unchanged CSS size');
          }
          const seq=[];
          for(let i=0;i<frames;i++){
            const r=await H.render(page,1,true);assert.equal(r.state.historyWeight,0,'no temporal history');assert.equal(r.state.bundleSamples,1);
            const p=Buffer.from(r.b64,'base64');seq.push(scale===2?reduce(p):p);
          }
          seqs[scale]=seq;H.check(page);
        }finally{await run.close();}
      }
      row[phase]=metric(seqs[1],seqs[2]);console.log(JSON.stringify({api,skyRes,phase,...row[phase]}));
    }
    row.relativeChange=row.after.temporalRmse/row.before.temporalRmse-1;
    row.pass=row.relativeChange<=.05;report.results.push(row);write();
  }
  report.status=report.results.every(r=>r.pass)?'passed':'failed';write();assert.equal(report.status,'passed','temporal starfield contract');
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
