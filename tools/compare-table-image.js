#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
  const o=F.options('table'),run=await H.start(o),report={...run.metadata,comparison:'table vs numerical; fixed linear exposure, time and effective steps',results:[]};
  try{
    for(const api of o.apis){
      const frames=[];
      for(const table of [true,false]){
        const page=await H.openApp(run,o,api,true,table),rows=[];
        for(const view of o.views){await H.prepare(page,o,view);rows.push({...await H.render(page,o.samples,true),hardware:page.testHardware});}
        H.check(page);await page.close();frames.push(rows);
      }
      o.views.forEach((view,i)=>{
        const a=frames[0][i],b=frames[1][i],pa=Buffer.from(a.b64,'base64'),pb=Buffer.from(b.b64,'base64');
        const s=H.imageStats(pa,pb);
        assert(s.mean>1&&H.imageStats(pb,pb).mean>1,'black capture');
        const row={name:view.name,...a.hardware,size:[a.w,a.h],...s};report.results.push(row);console.log(JSON.stringify(row));
        if(process.env.OUTPUT_DIR){fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});
          for(const [name,pix] of [['table',pa],['numeric',pb]])fs.writeFileSync(path.join(process.env.OUTPUT_DIR,api+'-'+view.name+'-'+name+'.ppm'),Buffer.concat([Buffer.from(`P6\n${a.w} ${a.h}\n255\n`),pix]));}
        // Cinema never reads the tables: Kerr's tracer draws it, with or without spin.
        if(view.metric==='kerr'||view.style==='cinema')assert(s.rmse<1.5,'table independence '+view.name);
        else{assert(s.rmse<12,'table RMSE '+view.name);assert(s.hotFrac<.06,'table hot fraction '+view.name);}
      });
    }
    H.writeReport(report);
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
