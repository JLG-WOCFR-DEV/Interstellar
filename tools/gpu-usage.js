'use strict';
// Per-process GPU time on Apple Silicon, from the AGX user clients in ioreg.
// Device Utilization % cannot tell whose work is running; this can.
const {execFileSync}=require('node:child_process');
function parse(text){
  const usage={};let who=null;
  for(const line of text.split('\n')){
    const c=line.match(/"IOUserClientCreator" = "pid (\d+), (.*)"/);if(c){who={pid:Number(c[1]),name:c[2]};continue;}
    const u=line.match(/"AppUsage" = (.*)/);
    if(u&&who){const ns=[...u[1].matchAll(/"accumulatedGPUTime"=(\d+)/g)].reduce((s,x)=>s+Number(x[1]),0);
      const row=usage[who.pid]||(usage[who.pid]={name:who.name,ns:0});row.ns+=ns;}
  }
  return usage;
}
function snapshot(){return {at:Date.now(),usage:parse(execFileSync('ioreg',['-r','-c','AGXDeviceUserClient','-l'],{encoding:'utf8',maxBuffer:1e8}))};}
// Share of one GPU used by processes outside `own` between two snapshots. A
// process that exited in between is not counted; ours are closed by then.
function foreign(a,b,own=new Set()){
  const ms=b.at-a.at,rows=[];
  for(const [pid,row] of Object.entries(b.usage)){
    if(own.has(Number(pid)))continue;
    const ns=row.ns-(a.usage[pid]?.ns||0);if(ns>0)rows.push({pid:Number(pid),name:row.name,share:ns/(ms*1e6)});
  }
  rows.sort((x,y)=>y.share-x.share);
  return {ms,share:rows.reduce((s,r)=>s+r.share,0),top:rows.slice(0,5)};
}
function descendants(root=process.pid){
  const rows=execFileSync('ps',['-axo','pid=,ppid='],{encoding:'utf8'}).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
  const own=new Set([root]);let grew=true;
  while(grew){grew=false;for(const [pid,ppid] of rows)if(own.has(ppid)&&!own.has(pid)){own.add(pid);grew=true;}}
  return own;
}
// Recent CPU of processes outside this tool, from ps (a decaying average).
function foreignCpu(own=descendants()){
  return execFileSync('ps',['-axo','pid=,%cpu=,comm='],{encoding:'utf8'}).trim().split('\n').map(l=>l.trim().match(/^(\d+)\s+([\d.]+)\s+(.*)$/)).filter(Boolean)
    .filter(m=>!own.has(Number(m[1]))).reduce((s,m)=>s+Number(m[2]),0);
}
module.exports={parse,snapshot,foreign,descendants,foreignCpu};
