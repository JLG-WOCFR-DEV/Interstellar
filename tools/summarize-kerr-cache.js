#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {memory}=require('./kerr-cache-diagnostic');
const dir=path.resolve(process.env.INPUT_DIR||'artifacts/kerr-cache-2026-10-17');
const read=name=>{const file=path.join(dir,name,'report.json'),data=fs.readFileSync(file),report=JSON.parse(data);assert.equal(report.status,'passed',name);return {report,sha256:crypto.createHash('sha256').update(data).digest('hex')};};
const sampled=read('diagnostic-phases'),full=read('diagnostic-full');
assert.equal(sampled.report.runs.length,90);assert.equal(full.report.runs.length,16);
const rows=[...sampled.report.runs,...full.report.runs],sum=(a,f)=>a.reduce((s,x)=>s+f(x),0),max=f=>Math.max(...rows.map(f));
const summary={status:'diagnostic-complete',sourceHash:full.report.sourceHash,inputs:{sampled:sampled.sha256,full:full.sha256},
  rays:sum(rows,r=>r.summary.rays),discreteMismatches:sum(rows,r=>r.summary.controls.discreteMismatches),maxRadianceRatio:max(r=>r.summary.maxRadianceRatio),
  maxDirectionError:max(r=>r.summary.maxDirectionError),maxFloorExcess:max(r=>r.summary.maxFloorExcess),maxEvents:max(r=>Math.max(...Object.keys(r.summary.histograms.extendedEvents).map(Number))),
  totalAbsorbed:sum(rows,r=>r.summary.absorbed),floorReached:sum(rows,r=>r.summary.floorReached),views:[],hardware:full.report.hardware,
  decision:'B remains a memory-feasible candidate for the cost experiment, not an accepted application cache. Dense storage rejected. Optical variant A not selected.',
  limits:['Compute diagnostic, no frame-time claim or full image equivalence','Full grid at t=0 for Film/inclined; other views and t=98.57 sampled','Opacity floor uncertified, never used to stop the trace','Rank construction, selection cost, divergence and old-generation overlap unmeasured','Prefix-based selection depends on recording time and must stay frozen until invalidation','Eight persistent phases; zero jitter stays on uncached startup path']};
summary.memoryModel={version:2,headerBytes:32,eventBytes:32,rankIndexBytesPer32Rays:8,scratchBytesPerPixel:32,fixedScratchBytes:65536,
  reason:'Two u32 staging arrays for four sub-rays of one phase, plus hierarchical scan. Supersedes the provisional smaller scratch estimate in raw reports; ray counts are unchanged.'};
const scenePixels=full.report.scene[0]*full.report.scene[1];
for(const name of ['film','inclined']){
  const rr=full.report.runs.filter(r=>r.name===name);assert.deepEqual(rr.map(r=>r.phase).sort(),[0,1,2,3,4,5,6,7]);
  const candidates=[40,48,56,64].map(threshold=>{
    const a=rr.map(r=>memory(r.summary,scenePixels).find(m=>m.minAttempts===threshold));
    const g=rr.map(r=>memory(r.summary,scenePixels,true).find(m=>m.minAttempts===threshold));
    return {threshold,meanBitRankMiB:sum(a,x=>x.estimatedBitRankBytes)/8/1048576,meanDenseIndexMiB:sum(a,x=>x.estimatedBytes)/8/1048576,
      selectedFraction:sum(a,x=>x.selectedFraction)/8,attemptFraction:sum(a,x=>x.selectedAttemptFraction)/8,
      geometrySelectionMiB:sum(g,x=>x.estimatedBitRankBytes)/8/1048576,geometryAttemptFraction:sum(g,x=>x.selectedAttemptFraction)/8};
  });
  summary.views.push({name,fullGridRays:sum(rr,r=>r.summary.rays),denseAllMiB:sum(rr,r=>memory(r.summary,scenePixels)[0].estimatedBytes)/8/1048576,candidates});
}
assert.equal(summary.discreteMismatches,0);assert(summary.maxRadianceRatio<=1);assert(summary.maxDirectionError<=1e-6);
fs.writeFileSync(path.join(dir,'diagnostic-summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
