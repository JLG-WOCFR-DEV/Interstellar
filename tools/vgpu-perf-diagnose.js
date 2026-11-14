#!/usr/bin/env node
'use strict';
// Ablation diagnostics only. Deliberately incomplete images remain in artifacts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const input=path.resolve(process.env.INPUT_DIR||'artifacts/vgpu-2026-10-16/packed-source');
const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/vgpu-2026-10-16/sky-diagnostic');
const original=fs.readFileSync(path.join(input,'index.html'),'utf8');
function block(source,token){
  const start=source.indexOf(token);assert(start>=0,token);
  const open=source.indexOf('{',start);let depth=1,end=open+1;
  for(;depth&&end<source.length;end++)depth+=(source[end]==='{')-(source[end]==='}');
  assert.equal(depth,0);return {start,end};
}
function snapshot(name,edit,omitBindings=[]){
  const dir=path.join(out,name);let html=original;
  for(const language of ['glsl','wgsl']){
    const file=`shaders/${language}/scene.${language}`;
    const source=fs.readFileSync(path.join(input,file),'utf8'),changed=edit(source,language);
    assert.equal(html.split(source).length,2,'embedded source');html=html.replace(source,changed);
    fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),changed);
  }
  for(const binding of omitBindings){
    const re=new RegExp('^        \\{ binding: '+binding+', resource: viewOf\\([^\\n]+\\n','m');
    assert(re.test(html),'diagnostic binding '+binding);html=html.replace(re,'');
  }
  fs.writeFileSync(path.join(dir,'index.html'),html);fs.copyFileSync(path.join(input,'stars.js'),path.join(dir,'stars.js'));
  if(fs.existsSync(path.join(input,'milkyway.js')))fs.copyFileSync(path.join(input,'milkyway.js'),path.join(dir,'milkyway.js'));
  return dir;
}
const current=snapshot('current',s=>s);
const noPoints=snapshot('no-points',s=>{
  const {start,end}=block(s,'if(unresolved<1.0 && abs(determinant)>1e-12');
  return s.slice(0,start)+s.slice(end);
},[10]);
const noSky=snapshot('no-sky', (s,language)=>{
  const {start,end}=block(s,language==='glsl'?'vec3 resolveSky(':'fn resolveSky(');
  return s.slice(0,start)+(language==='glsl'?'vec3 resolveSky(int index, vec3 dx, vec3 dy){ return vec3(0.0); }':'fn resolveSky(index: i32, dx: vec3f, dy: vec3f) -> vec3f { return vec3f(0.0); }')+s.slice(end);
},[10,11]);
const probes=[['same-code',current],['point-loop',noPoints],['all-sky',noSky]];
const summary=[];
for(const [name,after] of probes){
  if(process.env.PROBES&&!process.env.PROBES.split(',').includes(name))continue;
  const report=path.join(out,name+'.json');
  execFileSync(process.execPath,[path.join(root,'tools/benchmark-disk-surface.js')],{
    cwd:root,stdio:'inherit',env:{...process.env,BEFORE_DIR:current,AFTER_DIR:after,GPU_PROFILE:'1',PERF_VIEWS:'kerr-moving',SKY_RES:'4096',REPORT:report,PERF_CONTRACT:'0'}
  });
  const result=JSON.parse(fs.readFileSync(report));
  summary.push({name,status:result.status,costs:result.costs.map(({raw,...c})=>c)});
}
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
