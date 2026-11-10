#!/usr/bin/env node
'use strict';
// KC1b diagnostic. Does an A/A bias belong to the page instances? Never an acceptance measure.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness'),S=require('./paired-performance-stats'),C=require('./kerr-timing-contract');
const cells=[['webgl2','film-gesture'],['webgpu','film-rest4']];
const replicates=Number(process.env.REPLICATES||6),prepares=2,pairs=128;
async function main(){
  const c=C.options(),source=path.resolve(process.env.INPUT_DIR||'artifacts/kerr-cache-2026-10-17/reference/source');
  const out=path.resolve(process.env.OUTPUT_DIR),file=path.join(out,'report.json');assert(!fs.existsSync(file),'Output already exists: use a new campaign directory');
  const report={schema:1,status:'running',purpose:'Page-instance diagnostic only; no performance acceptance',replicates,prepares,pairs,source,rows:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>fs.writeFileSync(file,JSON.stringify(report,null,1)+'\n');write();
  for(const [api,name] of cells){
    const view=c.views.find(v=>v.name===name);
    for(let replicate=0;replicate<replicates;replicate++){
      const runs=[],pages=[];
      try{
        for(let i=0;i<2;i++){
          const o={...F.options('browser',{API:api,WIDTH:String(c.width),HEIGHT:String(c.height),SAMPLES:'1'}),sourceDir:source,isolatedTiming:true,views:c.views};
          const run=await H.start(o,runs[0]?.browser);runs.push(run);
          const page=await H.openApp(run,o,api);pages.push(page);
          assert.equal(page.testHardware.software,false,'hardware GPU required');
          await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},c.skyRes);
        }
        const o=F.options('browser',{API:api,WIDTH:String(c.width),HEIGHT:String(c.height),SAMPLES:'1'});
        for(let prepare=0;prepare<prepares;prepare++){
          for(const page of pages){await H.prepare(page,o,view);for(let i=0;i<c.warmup;i++)await H.render(page,1);H.check(page);}
          const a=[],b=[];
          for(let pair=0;pair<pairs;pair++){
            const draws=[];
            for(const i of (pair%2?[1,0]:[0,1]))draws[i]=await H.render(pages[i],1);
            C.sameWorkload(draws[0].state,draws[1].state,view);a.push(draws[0].completionMs);b.push(draws[1].completionMs);
          }
          const s=S.analyze(a,b,{blockLength:16,repetitions:1000,seed:c.seed});
          report.rows.push({api,view:name,replicate,prepare,scene:pages[0].testHardware.sceneSize,aMedian:S.quantile(a,.5),point:s.point,ci:s.ci,raw:{a,b}});write();
          console.log(JSON.stringify({api,view:name,replicate,prepare,...s.point,lower:s.ci.medianRatio.lower,upper:s.ci.medianRatio.upper}));
        }
      }finally{for(const run of [...runs].reverse())await run.close();}
    }
  }
  report.status='collected';write();
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
