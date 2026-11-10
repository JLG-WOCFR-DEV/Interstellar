#!/usr/bin/env node
'use strict';
// KC0: immutable local reference, including uncommitted source and test tools.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const out=path.resolve(process.env.OUTPUT_DIR||path.join(root,'artifacts/kerr-cache-2026-10-17/reference'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024});
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
assert(!fs.existsSync(out),'Reference already exists; do not overwrite it');
const files=git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(Boolean).sort();
const records=[],foreign=[];
fs.mkdirSync(path.join(out,'source'),{recursive:true});
for(const name of files){
  const from=path.join(root,name);
  if(!fs.existsSync(from)){records.push({file:name,missing:true});continue;}
  const data=fs.readFileSync(from),entry={file:name,bytes:data.length,sha256:sha(data)};
  if(name.endsWith('.DS_Store')||name.startsWith('docs/validation/ux/U1/')){foreign.push(entry);continue;}
  const to=path.join(out,'source',name);fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,data);
  assert.equal(sha(fs.readFileSync(to)),entry.sha256);records.push(entry);
}
const diff=git('diff','--binary','HEAD');fs.writeFileSync(path.join(out,'working-tree.patch'),diff);
const application=['index.html','stars.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl'].map(file=>records.find(r=>r.file===file));
for(const entry of application){
  assert(entry&&!entry.missing);
  const previous=path.join(root,'artifacts/vgpu-2026-10-16/packed-source',entry.file);
  assert(fs.existsSync(previous)&&sha(fs.readFileSync(previous))===entry.sha256,'Previous candidate mismatch: '+entry.file);
}
const manifest={schema:1,createdAt:new Date().toISOString(),branch:git('branch','--show-current').trim(),head:git('rev-parse','HEAD').trim(),
  gitStatus:git('status','--short'),reference:'local candidate, not HEAD',application,files:records,foreignPreserved:foreign,
  priorEvidence:['artifacts/vgpu-2026-10-16/final-proof','artifacts/vgpu-2026-10-16/final-stability','artifacts/vgpu-2026-10-16/performance-validation-511'],
  openCriteria:['calm M4 timing precision','real gesture p95 < 16.7 ms','4-ray animated rest cost','cache feasibility'],
  note:'No new render. Prior visual proofs are linked by application hashes. Foreign files were fingerprinted, not modified.'};
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({status:'pass',reference:out,files:records.length,foreignPreserved:foreign.length,application}));
