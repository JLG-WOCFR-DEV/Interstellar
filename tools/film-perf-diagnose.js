#!/usr/bin/env node
'use strict';
// Diagnostic only: single-variable variants live in ignored artifacts, never
// in production sources. Timestamped frames are separate from the F6 contract.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const F=require('./fixtures'),H=require('./browser-harness');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.env.OUTPUT_DIR||'artifacts/film-2026-10-11/perf-diagnostic');
const input=path.resolve(process.env.INPUT_DIR||'artifacts/film-2026-10-11/perf-optimization-trial/current');
assert(fs.existsSync(path.join(input,'index.html')),'INPUT_DIR must contain the original Film candidate snapshot');
const names=['scene','accumulation','bright','halo-narrow-x','halo-narrow-y','halo-wide-x','halo-wide-y','final'];
const source=fs.readFileSync(path.join(input,'index.html'),'utf8');
function replaceOnce(text,from,to){assert.equal(text.split(from).length,2,'one diagnostic replacement');return text.replace(from,to);}
function snapshot(name,html,overrides={}){
  const dir=path.join(out,name);fs.mkdirSync(dir,{recursive:true});
  for(const file of ['index.html','stars.js','milkyway.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl','shaders/glsl/final.glsl','shaders/wgsl/final.wgsl']){
    if(file==='milkyway.js'&&!fs.existsSync(path.join(input,file)))continue; // snapshots before D7
    const dest=path.join(dir,file);fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,file==='index.html'?html:overrides[file]||fs.readFileSync(path.join(input,file)));
  }
  return dir;
}
function distribution(values){const a=[...values].sort((x,y)=>x-y);return {median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1]};}
function load(){
  // Read-only process names and CPU use; no arguments, environment or secrets.
  const lines=execFileSync('ps',['-axo','pid,ppid,%cpu,comm','-r'],{encoding:'utf8'}).trim().split('\n').slice(1,13);
  return {at:new Date().toISOString(),processes:lines.map(s=>s.trim().replace(/\s+/g,' '))};
}
const report={status:'running',note:'WebGPU timestamped diagnostic, 8 warm-up + AB/BA pairs. GPU total is the envelope of timestamps; individual pass intervals overlap and must not be added. A/A controls use the exact same HTML. Not a replacement for uninstrumented F6 acceptance.',probes:[],load:[]};
function write(){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
(async()=>{
  const current=snapshot('current',source);
  const ivoryFrom='  let Y = vec3f(0.2126, 0.7152, 0.0722);\n  return ivory * (dot(c,Y) / max(dot(ivory,Y), 1e-5));';
  const noIvory=snapshot('no-ivory',replaceOnce(source,ivoryFrom,'  return c;'),{'shaders/wgsl/scene.wgsl':replaceOnce(fs.readFileSync(path.join(input,'shaders/wgsl/scene.wgsl'),'utf8'),ivoryFrom,'  return c;')});
  const narrow=snapshot('narrow-halo',replaceOnce(source,'[14.0/sc0.width,0],[0,14.0/sc0.height]','[4.4/sc0.width,0],[0,4.4/sc0.height]'));
  const compactFiles={};let compactHtml=source;
  for(const api of ['glsl','wgsl']){
    const file=`shaders/${api}/scene.${api}`,text=fs.readFileSync(path.join(input,file),'utf8');
    const from=api==='glsl'?'  vec3 ivory = mix(c, vec3(1.00, 0.96, 0.84), smoothstep(0.52, 1.0, t));\n  vec3 Y = vec3(0.2126, 0.7152, 0.0722);\n  return ivory * (dot(c,Y) / max(dot(ivory,Y), 1e-5));':'  let ivory = mix(c, vec3f(1.00, 0.96, 0.84), smoothstep(0.52, 1.0, t));\n  let Y = vec3f(0.2126, 0.7152, 0.0722);\n  return ivory * (dot(c,Y) / max(dot(ivory,Y), 1e-5));';
    const to=api==='glsl'?'  float blend = smoothstep(0.52, 1.0, t);\n  float luminance = dot(c, vec3(0.2126, 0.7152, 0.0722));\n  return mix(c, vec3(1.00, 0.96, 0.84), blend) * (luminance / mix(luminance, 0.95984, blend));':'  let blend = smoothstep(0.52, 1.0, t);\n  let luminance = dot(c, vec3f(0.2126, 0.7152, 0.0722));\n  return mix(c, vec3f(1.00, 0.96, 0.84), blend) * (luminance / mix(luminance, 0.95984, blend));';
    compactFiles[file]=replaceOnce(text,from,to);compactHtml=replaceOnce(compactHtml,from,to);
  }
  const compact=snapshot('compact-color',compactHtml,compactFiles);
  const finalFiles={};let fastHtml=source;
  for(const api of ['glsl','wgsl']){
    const file=`shaders/${api}/final.${api}`,original=fs.readFileSync(path.join(input,file),'utf8');let text;
    if(api==='glsl'){
      const from='  col.r = texture(uScene, uv-off).r;\n  col.g = texture(uScene, uv).g;\n  col.b = texture(uScene, uv+off).b;';
      text=replaceOnce(original,from,'  if(uLook > 0.5 && uFx.z == 0.0){\n    col = texture(uScene, uv).rgb;\n  } else {\n'+from.split('\n').map(l=>'  '+l).join('\n')+'\n  }');
      const re=/    float (luma0|luma) = dot\(col, vec3\(0\.2126, 0\.7152, 0\.0722\)\);\n    col = mix\(vec3\(\1\), col, saturation\);/g;
      assert.equal([...text.matchAll(re)].length,3);text=text.replace(re,s=>'    if(!cinema){\n'+s.split('\n').map(l=>'  '+l).join('\n')+'\n    }');
    }else{
      const from='  var col = vec3f(\n    textureSample(sceneT, samp, uv-off).r,\n    textureSample(sceneT, samp, uv).g,\n    textureSample(sceneT, samp, uv+off).b\n  );';
      text=replaceOnce(original,from,'  var col: vec3f;\n  if(cinema && fx.z == 0.0){\n    col = textureSample(sceneT, samp, uv).rgb;\n  } else {\n    col = vec3f(\n      textureSample(sceneT, samp, uv-off).r,\n      textureSample(sceneT, samp, uv).g,\n      textureSample(sceneT, samp, uv+off).b\n    );\n  }');
      const re=/    let (luma0|luma) = dot\(col, vec3f\(0\.2126, 0\.7152, 0\.0722\)\);\n    col = mix\(vec3f\(\1\), col, saturation\);/g;
      assert.equal([...text.matchAll(re)].length,3);text=text.replace(re,s=>'    if(!cinema){\n'+s.split('\n').map(l=>'  '+l).join('\n')+'\n    }');
    }
    finalFiles[file]=text;fastHtml=replaceOnce(fastHtml,original,text);
  }
  const finalFast=snapshot('final-fast',fastHtml,finalFiles);
  const probes=[['same-code',current,current],['pre-film',path.join(root,'artifacts/film-2026-10-11/before'),current],['ivory-cost',current,noIvory],['halo-cost',current,narrow],['compact-color',current,compact],['final-fast',current,finalFast]].filter(p=>!process.env.PROBES||process.env.PROBES.split(',').includes(p[0]));
  const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,vig:true};
  const views=[{name:'schwarzschild',v:{...base,metric:'schwarzschild',spin:0}},{name:'kerr-moving',v:{...base,bundles:true},moving:true}].filter(v=>!process.env.DIAG_VIEWS||process.env.DIAG_VIEWS.split(',').includes(v.name));
  const pairs=F.integer(process.env.DIAG_PAIRS,63,'DIAG_PAIRS',1,127);
  for(const [name,before,after] of probes){
    const runs=[],pages=[],probe={name,runs:[],views:[]};report.probes.push(probe);
    try{
      for(const dir of [before,after]){
        const o=F.options('browser',{API:'webgpu',WIDTH:'1280',HEIGHT:'720',SAMPLES:'1'});o.sourceDir=dir;o.timestamps=true;o.isolatedTiming=true;
        const run=await H.start(o);runs.push(run);const page=await H.openApp(run,o,'webgpu');pages.push(page);
        assert.equal(page.testHardware.software,false,'hardware adapter');
        assert(await page.evaluate(()=>window.testGPU.features.has('timestamp-query')),'timestamp-query required');
        probe.runs.push({...run.metadata,hardware:page.testHardware});
      }
      for(const spec of views){
        const o=F.options('browser',{API:'webgpu',WIDTH:'1280',HEIGHT:'720',SAMPLES:'1'});
        for(const page of pages){await H.prepare(page,o,spec.v);await page.evaluate(m=>{dragging=m;},!!spec.moving);for(let i=0;i<8;i++)await H.render(page,1,false,true);}
        report.load.push({probe:name,view:spec.name,...load()});write();
        const values=[[],[]];
        for(let pair=0;pair<pairs;pair++)for(const i of pair%2?[1,0]:[0,1]){
          const r=await H.render(pages[i],1,false,true);
          assert.equal(r.state.steps,130);assert.equal(r.state.bundleSamples,1);assert.equal(r.gpuPassMs.length,names.length);
          assert(r.gpuMs<=r.completionMs+1,'GPU envelope must fit within completed-frame wall time');
          values[i].push({submitMs:r.submitMs,completionMs:r.completionMs,gpuMs:r.gpuMs,passes:r.gpuPassMs,timestampNs:r.gpuTimestampNs});
        }
        const summarise=rows=>({submit:distribution(rows.map(r=>r.submitMs)),completion:distribution(rows.map(r=>r.completionMs)),gpu:distribution(rows.map(r=>r.gpuMs)),passes:Object.fromEntries(names.map((n,i)=>[n,distribution(rows.map(r=>r.passes[i]))]))});
        const row={name:spec.name,before:summarise(values[0]),after:summarise(values[1]),raw:values};probe.views.push(row);write();
        console.log(JSON.stringify({probe:name,...row,raw:undefined}));
      }
      for(const page of pages)H.check(page);
    }finally{for(const run of runs)await run.close();}
  }
  report.status='measured';write();
})().catch(e=>{report.status='failed';report.error=String(e.stack||e);write();console.error(e);process.exitCode=1;});
