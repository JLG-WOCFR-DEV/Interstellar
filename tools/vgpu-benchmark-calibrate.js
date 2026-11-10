#!/usr/bin/env node
'use strict';
// Calibrate the relative performance gates against identical application code.
// Absolute 16.7 ms remains a separate application gate, not a timing control.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),input=path.resolve(process.env.INPUT_DIR||'artifacts/vgpu-2026-10-16/packed-source');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/vgpu-2026-10-16/shared-calibration');
fs.mkdirSync(out,{recursive:true});
const pairs=Number(process.env.PERF_PAIRS||511);
assert(Number.isInteger(pairs)&&pairs>=63&&pairs<=2047,'bounded pair count');
const report={status:'running',protocol:`Up to three independent identical-code A/A controls; ${pairs} AB/BA pairs each, medium, 130 steps, one ray, 896x504 scene, same browser/GPU process, no timestamps. Stop on the first failed relative gate; all three must pass before acceptance.`,trials:[]};
function write(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
for(let trial=1;trial<=3;trial++){
  const output=path.join(out,`trial-${trial}.json`);
  execFileSync(process.execPath,[path.join(root,'tools/benchmark-disk-surface.js')],{cwd:root,stdio:'inherit',env:{
    ...process.env,BEFORE_DIR:input,AFTER_DIR:input,GPU_PROFILE:'0',SHARED_GPU_PROCESS:'1',PERF_VIEWS:'kerr-moving',SKY_RES:'4096',REPORT:output,PERF_CONTRACT:'0',PERF_PAIRS:String(pairs)
  }});
  const r=JSON.parse(fs.readFileSync(output));
  for(const api of ['webgl2','webgpu']){
    const runs=r.runs.filter(x=>x.api===api);
    assert.equal(runs.length,2);
    assert.deepEqual(runs[0].revision.applicationHashes,runs[1].revision.applicationHashes,'A/A code identity');
  }
  report.trials.push({trial,costs:r.costs.map(({raw,...c})=>c)});write();
  if(!r.costs.every(c=>c.acceptance.median&&c.acceptance.p95)){
    report.status='failed';write();break;
  }
}
report.status=report.trials.length===3&&report.trials.every(t=>t.costs.every(c=>c.acceptance.median&&c.acceptance.p95))?'passed':'failed';write();
assert.equal(report.status,'passed','identical code must fit unchanged relative timing gates');
