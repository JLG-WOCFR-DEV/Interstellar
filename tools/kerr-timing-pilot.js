#!/usr/bin/env node
'use strict';
// KC1b executable preparation. Smoke does not qualify a timing environment.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const F=require('./fixtures'),H=require('./browser-harness'),S=require('./paired-performance-stats'),C=require('./kerr-timing-contract');
const root=path.resolve(__dirname,'..');
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function loadSample(api,view,phase){
  const row={at:new Date().toISOString(),api,view,phase,loadAverage:os.loadavg(),freeMemoryMiB:Math.round(os.freemem()/1048576)};
  try{row.processes=execFileSync('ps',['-axo','pid,ppid,%cpu,comm','-r'],{encoding:'utf8'}).trim().split('\n').slice(1,11).map(line=>{
    const m=line.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/);return m?{pid:Number(m[1]),parent:Number(m[2]),cpu:Number(m[3]),command:path.basename(m[4])}:null;
  }).filter(Boolean);}catch{row.processMetrics='unavailable';}
  return row;
}
async function main(){
  // Parse guards before launching browsers or creating an output directory.
  const c=C.options();
  const source=path.resolve(process.env.INPUT_DIR||'artifacts/kerr-cache-2026-10-17/reference/source');
  const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/kerr-cache-2026-10-17/timing-'+c.mode);
  const output=path.join(out,'report.json');assert(!fs.existsSync(output),'Output already exists: use a new campaign directory');
  const appFiles=['index.html','stars.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl'];
  const applicationHashes=Object.fromEntries(appFiles.map(f=>[f,sha(path.join(source,f))]));
  const toolFiles=['kerr-timing-pilot.js','kerr-timing-contract.js','paired-performance-stats.js','browser-harness.js','fixtures.js'];
  const report={schema:1,status:'running',purpose:c.mode==='smoke'?'Functional rehearsal only; no performance acceptance':'A/A pilot only; a distinct preregistered control is still required',
    config:c,source,applicationHashes,toolHashes:Object.fromEntries(toolFiles.map(f=>[f,sha(path.join(root,'tools',f))])),runs:[],cells:[],load:[],analysis:[]};
  fs.mkdirSync(out,{recursive:true});
  const write=()=>{fs.writeFileSync(output+'.tmp',JSON.stringify(report,null,2)+'\n');fs.renameSync(output+'.tmp',output);};write();
  try{
    for(const api of c.apis){
      const runs=[],pages=[];
      try{
        for(const version of ['A','B']){
          const o={...F.options('browser',{API:api,WIDTH:String(c.width),HEIGHT:String(c.height),SAMPLES:'1'}),sourceDir:source,isolatedTiming:true,views:c.views};
          const run=await H.start(o,runs[0]?.browser);runs.push(run);
          assert.deepEqual(run.metadata.revision.applicationHashes,applicationHashes,'immutable A/A source');
          if(runs.length===2)assert.equal(run.browser,runs[0].browser,'one browser/GPU process');
          const page=await H.openApp(run,o,api);pages.push(page);
          assert.equal(page.testHardware.software,false,'hardware GPU required');assert.equal(page.testHardware.timing.crossOriginIsolated,true,'isolated high-resolution clock');
          if(c.skyRes!==1024)await page.evaluate(n=>{settings.skyRes=n;renderer.setSky(bakeSky(n));},c.skyRes);
          report.runs.push({api,version,...run.metadata,hardware:page.testHardware,skyRes:c.skyRes});write();
        }
        for(const view of c.views){
          const o=F.options('browser',{API:api,WIDTH:String(c.width),HEIGHT:String(c.height),SAMPLES:'1'});
          for(const page of pages){
            await H.prepare(page,o,view);
            for(let i=0;i<c.warmup;i++)await H.render(page,1);
            H.check(page);
          }
          const cell={api,view:view.name,scene:pages[0].testHardware.sceneSize,pairs:c.pairs,expectedRays:view.expectedRays,
            raw:{a:[],b:[],submitA:[],submitB:[]},firstState:null,lastState:null,progressPairs:0};
          report.cells.push(cell);report.load.push(loadSample(api,view.name,'start'));write();
          for(let pair=0;pair<c.pairs;pair++){
            const draws=[];
            for(const i of (pair%2?[1,0]:[0,1]))draws[i]=await H.render(pages[i],1);
            C.sameWorkload(draws[0].state,draws[1].state,view);
            const a=draws[0],b=draws[1];assert([a.completionMs,b.completionMs,a.submitMs,b.submitMs].every(x=>Number.isFinite(x)&&x>=0));
            if(!cell.firstState)cell.firstState=a.state;cell.lastState=a.state;
            cell.raw.a.push(a.completionMs);cell.raw.b.push(b.completionMs);cell.raw.submitA.push(a.submitMs);cell.raw.submitB.push(b.submitMs);cell.progressPairs=pair+1;
            if((pair+1)%64===0){report.load.push(loadSample(api,view.name,'pair-'+(pair+1)));write();}
          }
          assert(cell.lastState.diskTime>cell.firstState.diskTime,'animated disk clock');
          const moved=Math.hypot(...cell.lastState.camPos.map((x,i)=>x-cell.firstState.camPos[i]));
          assert(view.expectedRays===1?moved>1e-4:moved===0,'real fixture motion');
          for(const page of pages)H.check(page);
          cell.cameraTravel=moved;report.load.push(loadSample(api,view.name,'end'));write();
          console.log(JSON.stringify({api,view:view.name,mode:c.mode,pairs:c.pairs,rays:cell.expectedRays,scene:cell.scene,workloadMatched:true}));
        }
      }finally{
        // The second server shares the first browser; close in reverse order.
        for(const run of [...runs].reverse())await run.close();
      }
    }
    for(const f of appFiles)assert.equal(sha(path.join(source,f)),applicationHashes[f],'source changed during measurement');
    // Analysis occurs after all GPU sampling, never between measured pairs.
    if(c.mode==='pilot')for(const cell of report.cells){
      const {a,b}=cell.raw;
      report.analysis.push({api:cell.api,view:cell.view,series:S.describeSeries(a,b),
        blocks:c.blocks.map(blockLength=>{const stats=S.analyze(a,b,{blockLength,repetitions:c.bootstrapRepetitions,seed:c.seed});return {...stats,planning:C.estimateN(c.pairs,stats.ci)};})});
      write();
    }
    report.status=c.mode==='smoke'?'functional-passed':'pilot-collected';report.acceptance='not-evaluated';write();
    console.log(JSON.stringify({status:report.status,cells:report.cells.length,report:output}));
  }catch(e){report.status='failed';report.error=String(e.stack||e);write();throw e;}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={main,loadSample};
