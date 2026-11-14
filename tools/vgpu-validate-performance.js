#!/usr/bin/env node
'use strict';
// Run inside one bounded Portly job. Do not attempt acceptance if the timing
// control cannot distinguish identical code at the unchanged relative gates.
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const output=path.resolve(process.env.OUTPUT_DIR||'artifacts/vgpu-2026-10-16/performance-validation');
const source=path.join(output,'candidate');
for(const file of ['index.html','stars.js','milkyway.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){
  fs.mkdirSync(path.dirname(path.join(source,file)),{recursive:true});
  fs.copyFileSync(path.join(root,file),path.join(source,file));
}
const report={status:'running',source,calibration:'calibration/report.json',acceptance:null};
function write(){fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
write();
try{
  execFileSync(process.execPath,[path.join(root,'tools/vgpu-benchmark-calibrate.js')],{cwd:root,stdio:'inherit',env:{
    ...process.env,INPUT_DIR:source,OUTPUT_DIR:path.join(output,'calibration'),OBSERVE_LOAD:'1',PERF_PAIRS:'511'
  }});
}catch(e){
  report.status='timing-control-failed';report.error='Acceptance was not run because identical-code calibration failed.';write();process.exit(1);
}
try{
  report.acceptance='acceptance.json';write();
  execFileSync(process.execPath,[path.join(root,'tools/benchmark-disk-surface.js')],{cwd:root,stdio:'inherit',env:{
    ...process.env,BEFORE_DIR:path.join(root,'artifacts/stars-2026-10-16/before'),AFTER_DIR:source,
    SHARED_GPU_PROCESS:'1',GPU_PROFILE:'0',SKY_RES:'4096',PERF_VIEWS:'film,schwarzschild,kerr,kerr-moving,compare',
    OBSERVE_LOAD:'1',PERF_CONTRACT:'1',REPORT:path.join(output,'acceptance.json'),PERF_PAIRS:'511'
  }});
  report.status='passed';write();
}catch(e){report.status='acceptance-failed';report.error='See acceptance.json for the unchanged failed gates.';write();process.exitCode=1;}
