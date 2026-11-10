#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const S=require('./paired-performance-stats');
const input=path.resolve(process.env.INPUT_REPORT||'artifacts/vgpu-2026-10-16/performance-validation-511/calibration/trial-1.json');
const output=path.resolve(process.env.REPORT||'artifacts/kerr-cache-2026-10-17/aa-analysis/report.json');
const data=fs.readFileSync(input),source=JSON.parse(data);
const report={status:'diagnostic-only',input,inputSha256:crypto.createHash('sha256').update(data).digest('hex'),
  interpretation:'Retrospective sensitivity analysis, not a new acceptance decision. Historical failures stay unchanged. Calm pilot and preregistered control remain required.',
  multipleComparisons:'Descriptive per-cell intervals only. No familywise conclusion from this retrospective report.',results:[]};
for(const row of source.costs){
  const runs=source.runs.filter(r=>r.api===row.api);assert.equal(runs.length,2);assert.deepEqual(runs[0].revision.applicationHashes,runs[1].revision.applicationHashes,'A/A source identity');
  const a=row.raw.before,b=row.raw.after;
  const result={api:row.api,view:row.view,scene:row.scene,rays:row.rays,originalAcceptance:row.acceptance,series:S.describeSeries(a,b),blocks:[8,16,32].map(blockLength=>S.analyze(a,b,{blockLength}))};
  report.results.push(result);console.log(JSON.stringify({api:result.api,view:result.view,blocks:result.blocks.map(r=>({length:r.blockLength,ci:r.ci,relativeConclusion:r.relativeConclusion}))}));
}
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
