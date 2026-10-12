#!/usr/bin/env node
'use strict';
// Temporal aliasing is the change in error against a spatially supersampled
// reference at the same physical times, not merely the change between frames.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const F=require('./fixtures'),H=require('./browser-harness');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/film-2026-10-11/stability');
const before=path.resolve(process.env.BEFORE_DIR||'artifacts/film-2026-10-11/unfiltered');
const frames=24,w=640,h=360;
const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,vig:true,doppler:false,animated:true,speed:1,time:2,dt:1/60,bundles:false};
const views=[{name:'film-pan',v:{...base,pitch:.060}},{name:'inclined-pan',v:{...base,pitch:.55}}];
const report={status:'running',protocol:'24 one-ray frames per sequence, deterministic rotation 0.15 rad/s, 60 Hz physical time, same 130 steps. Reference: unfiltered authored look at 2x viewport and scene resolution, 2x2 box reduction. No temporal history.',runs:[],results:[]};
fs.mkdirSync(out,{recursive:true});
function write(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
function reduce2x(p){const a=new Float32Array(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
  const i=((2*y)*(w*2)+2*x)*3+c;a[(y*w+x)*3+c]=(p[i]+p[i+3]+p[i+w*6]+p[i+w*6+3])*.25;
}return a;}
function save(name,p){const ppm=path.join(out,name+'.ppm');fs.writeFileSync(ppm,Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`),p]));execFileSync('cwebp',['-quiet','-lossless',ppm,'-o',path.join(out,name+'.webp')]);}
(async()=>{
  for(const api of ['webgl2','webgpu'])for(const view of views){
    const sequences={};
    for(const phase of ['reference','before','after']){
      const scale=phase==='reference'?2:1;
      const o=F.options('browser',{API:api,WIDTH:String(w*scale),HEIGHT:String(h*scale),SAMPLES:'1'});
      if(phase!=='after')o.sourceDir=before;
      else if(process.env.AFTER_DIR)o.sourceDir=path.resolve(process.env.AFTER_DIR);
      const run=await H.start(o);report.runs.push({phase,view:view.name,api,...run.metadata});write();
      try{
        const page=await H.openApp(run,o,api);assert.equal(page.testHardware.software,false,'hardware GPU required');
        await H.prepare(page,o,view.v);const seq=[];
        for(let i=0;i<frames;i++){
          const r=await H.render(page,1,true),p=Buffer.from(r.b64,'base64');
          assert.equal(r.state.historyWeight,0,'no temporal smear');assert.equal(r.state.bundleSamples,1,'same one-ray budget');
          seq.push(phase==='reference'?reduce2x(p):p);
          if(phase!=='reference'&&(i===0||i===frames-1))save(phase+'-'+api+'-'+view.name+'-'+i,p);
        }
        sequences[phase]=seq;H.check(page);
      }finally{await run.close();}
    }
    function metric(seq){let temporal=0,spatial=0,n=0;
      for(let t=0;t<frames;t++)for(let i=0;i<seq[t].length;i++){
        const error=seq[t][i]-sequences.reference[t][i];spatial+=error*error;
        if(t){const prev=seq[t-1][i]-sequences.reference[t-1][i],d=error-prev;temporal+=d*d;n++;}
      }
      return {temporalRmse:Math.sqrt(temporal/n),spatialRmse:Math.sqrt(spatial/(frames*w*h*3))};
    }
    const a=metric(sequences.before),b=metric(sequences.after);
    const row={api,view:view.name,before:a,after:b,reduction:1-b.temporalRmse/a.temporalRmse,
      accepted:b.temporalRmse<=a.temporalRmse*.9};
    report.results.push(row);write();console.log(JSON.stringify(row));
  }
  report.status=report.results.every(r=>r.accepted)?'passed':'not-retained';write();
  console.log(JSON.stringify({status:report.status,out}));
})().catch(e=>{report.status='failed';report.error=String(e);write();console.error(e);process.exitCode=1;});
