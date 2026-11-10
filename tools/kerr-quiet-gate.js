#!/usr/bin/env node
'use strict';
// KC1b availability gate. Waits for a measured quiet window, then starts the pilot.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync,spawnSync}=require('node:child_process');
// Fixed before seeing any pilot result; a changed limit is a new campaign.
const limits={samples:30,gpuMedian:5,gpuP95:15,idleMedian:75,loadMedian:2.5};
const median=v=>[...v].sort((a,b)=>a-b)[Math.floor(v.length/2)];
const p95=v=>[...v].sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*.95))];
function verdict(samples,l=limits){
  const w=samples.slice(-l.samples),gpu=w.map(s=>s.gpu),idle=w.map(s=>s.idle),load=w.map(s=>s.load);
  const seen=w.length?{gpuMedian:median(gpu),gpuP95:p95(gpu),idleMedian:median(idle),loadMedian:median(load)}:null;
  const quiet=w.length===l.samples&&seen.gpuMedian<=l.gpuMedian&&seen.gpuP95<=l.gpuP95&&seen.idleMedian>=l.idleMedian&&seen.loadMedian<=l.loadMedian;
  return {quiet,seen};
}
function probe(){
  const gpu=Number(execFileSync('ioreg',['-r','-c','IOAccelerator'],{encoding:'utf8',maxBuffer:50000000}).match(/"Device Utilization %"=(\d+)/)?.[1]);
  const top=execFileSync('top',['-l','2','-n','0','-s','1'],{encoding:'utf8'}).match(/([\d.]+)% idle/g);
  const idle=parseFloat(top.at(-1)),[load]=os.loadavg();
  if(![gpu,idle,load].every(Number.isFinite))throw new Error('Unreadable load sample');
  return {at:new Date().toISOString(),gpu,idle,load};
}
async function gate({sample,launch,wait,deadline,now=Date.now,record=()=>{}}){
  const samples=[];
  while(now()<deadline){
    samples.push(sample());
    const v=verdict(samples);record(samples,v);
    if(v.quiet)return {status:'launched',seen:v.seen,code:launch(samples,v)};
    await wait();
  }
  return {status:'no-quiet-window',seen:verdict(samples).seen,code:3};
}
async function main(){
  const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/kerr-cache-2026-10-17/timing-pilot'),file=path.join(out,'availability.json');
  const report=path.join(out,'report.json');if(fs.existsSync(report))throw new Error('Output already exists: use a new campaign directory');
  fs.mkdirSync(out,{recursive:true});
  const startedAt=new Date().toISOString(),deadline=Date.now()+Number(process.env.DEADLINE_HOURS||16)*36e5;
  const write=(samples,v,status)=>{fs.writeFileSync(file+'.tmp',JSON.stringify({purpose:'Load gate before KC1b; no render or benchmark',status,startedAt,logicalCPUs:os.cpus().length,limits,verdict:v,samples},null,1)+'\n');fs.renameSync(file+'.tmp',file);};
  let last=[[],null];
  const r=await gate({sample:probe,deadline,wait:()=>new Promise(done=>setTimeout(done,Number(process.env.SAMPLE_MS||10000))),
    record:(s,v)=>{last=[s,v];if(v.quiet||s.length%30===0)write(s,v,v.quiet?'quiet':'waiting');},
    launch:(s,v)=>{console.log(JSON.stringify({gate:'quiet',...v.seen}));
      return spawnSync(process.execPath,[path.join(__dirname,process.env.GATE_TOOL||'kerr-timing-pilot.js')],{stdio:'inherit',env:{...process.env,MODE:process.env.GATE_MODE||'pilot',M4_QUIET:'1',OUTPUT_DIR:out,GPU_ARGS:process.env.GPU_ARGS||'--use-angle=metal'}}).status??1;}});
  write(...last,r.status);console.log(JSON.stringify(r));process.exitCode=r.code;
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={limits,verdict,gate,probe};
