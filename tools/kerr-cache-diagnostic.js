#!/usr/bin/env node
'use strict';
// KC2a: test-only instrumentation of the frozen production tracer. No timing claims.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const F=require('./fixtures'),H=require('./browser-harness'),M=require('./disk-material');
const root=path.resolve(__dirname,'..');
function once(s,a,b){assert.equal(s.split(a).length,2,'KC2a anchor: '+a);return s.replace(a,b);}
function functionBlock(s,name){const start=s.indexOf('fn '+name+'(');assert(start>=0,name);const open=s.indexOf('{',start);let depth=1,end=open+1;for(;depth&&end<s.length;end++)depth+=(s[end]==='{')-(s[end]==='}');assert.equal(depth,0);return s.slice(start,end);}
function instrument(source){
  let hit=functionBlock(source,'hitKerrDisk').replace('fn hitKerrDisk(','fn diagHit(');
  hit=once(hit,'  var s = -1.0;','  dSlab += 1.0;\n  var s = -1.0;');
  hit=once(hit,'  let d = diskAt(hp, E, Lz, time, doppler);',`
  let diagnosticNear = smoothstep(0.9, 2.8, length(hp-u.camPos_focal.xyz));
  let diagnosticPath = length(b-a)*(span.y-span.x);
  let R = diskR(hp); let din = diskIn();
  let env = smoothstep(din,din+0.06,R)*pow(1.0-smoothstep(DISK_OUT*0.52,DISK_OUT,R),1.35);
  var tauFloor = 0.0;
  if(R>=din && R<=DISK_OUT && env>=0.001 && diagnosticNear>=0.02){
    dPotential += 1.0;
    let temp=pow(max(ntFlux(R,din)/NT_PEAK,0.0),0.38);
    let minEnv=smoothstep(din,din+0.06,R)*pow(1.0-smoothstep(4.28,DISK_OUT,R),1.35);
    let minDens=minEnv*0.1664*(0.32+0.95*temp);
    if(minDens>=0.0002){tauFloor=minDens*mix(0.50,1.05,clamp(minDens,0.0,1.0))*(diagnosticPath/0.028)*diagnosticNear;}
  }
  // Diagnostic estimate only: not a certified f32 bound, never a stop condition.
  dFloorT *= exp(-tauFloor);
  let d = diskAt(hp, E, Lz, time, doppler);`);
  hit=once(hit,'  let tau = d.w * mix(0.50, 1.05, clamp(d.w, 0.0, 1.0)) * (path/0.028) * nearFade;',
    '  let tau = d.w * mix(0.50, 1.05, clamp(d.w, 0.0, 1.0)) * (path/0.028) * nearFade;\n  dEmitting += 1.0; dFloorExcess=max(dFloorExcess,tauFloor-tau);');
  let trace=functionBlock(source,'traceKerrSky').replace('fn traceKerrSky(','fn diagTrace(').replace('hitKerrDisk(','diagHit(');
  trace=once(trace,'    if (Tr < 0.012) { break; }',`
    if(dFloorT<0.012 && dFloorAttempt==0.0){dFloorAttempt=attempts;dFloorAccepted=accepted;dFloorEvents=dPotential;}
    if(Tr<0.012 && dAbsorbAttempt==0.0){dAbsorbAttempt=attempts;}
    if(Tr<0.012 && !dExtend){break;}`);
  trace=once(trace,'  let absorbed = Tr < 0.012;','  let absorbed = Tr < 0.012 && !dExtend;');
  trace=once(trace,'  return TraceResult(col,x,p,vec4f(status,attempts,accepted,H));','  dHits=f32(nHit);\n  return TraceResult(col,x,p,vec4f(status,attempts,accepted,H));');
  const sourceWithoutEntry=source.slice(0,source.indexOf('@fragment fn fs'));
  assert(sourceWithoutEntry.length>0);
  return sourceWithoutEntry+`
var<private> dExtend:bool=false;
var<private> dSlab:f32=0;var<private> dPotential:f32=0;var<private> dEmitting:f32=0;var<private> dHits:f32=0;
var<private> dFloorT:f32=1;var<private> dFloorAttempt:f32=0;var<private> dFloorAccepted:f32=0;var<private> dFloorEvents:f32=0;
var<private> dAbsorbAttempt:f32=0;var<private> dFloorExcess:f32=0;
fn diagReset(extend:bool){dExtend=extend;dSlab=0;dPotential=0;dEmitting=0;dHits=0;dFloorT=1;dFloorAttempt=0;dFloorAccepted=0;dFloorEvents=0;dAbsorbAttempt=0;dFloorExcess=0;skyWeight[0]=0;skyDirection[0]=vec3f(0,0,1);}
`+hit+'\n'+trace+`
@group(0) @binding(6) var<storage,read_write> output:array<vec4f>;
@group(0) @binding(8) var<uniform> grid:vec4u;
@compute @workgroup_size(64) fn cacheDiagnostic(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=grid.w){return;}
 let pixel=i/4u;let k=i%4u;
 let x=pixel%grid.x;let y=pixel/grid.x+grid.z;
 let actualPixel=floor((vec2f(f32(x),f32(y))+0.5)*u.res_time_steps.xy/vec2f(grid.xy));
 var uv=(actualPixel+0.5)/u.res_time_steps.xy*2.0-1.0;uv.y=-uv.y;uv+=u.jitter_pad.xy;uv.x*=u.res_time_steps.x/u.res_time_steps.y;
 let offset=vec2f(select(-0.25,0.25,(k&1u)!=0u),select(-0.25,0.25,(k&2u)!=0u))*2.0/u.res_time_steps.y;
 let rot=mat3x3f(u.rot0_sky.xyz,u.rot1_physx.xyz,u.rot2_physy.xyz);
 let photon=launchPhoton(normalize(vec3f(uv+offset,-u.camPos_focal.w)),rot,u.camPos_focal.xyz,u.beta_pad.xyz);
 deferSky=true;skyIndex=0;diagReset(false);
 let baselineRay=traceKerrSky(u.camPos_focal.xyz,photon,0.0,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,u.beta_pad.w,true);
 let refSky=skyWeight[0];let refD=skyDirection[0];
 diagReset(false);
 let prefix=diagTrace(u.camPos_focal.xyz,photon,0.0,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,u.beta_pad.w,true);
 let delta=abs(prefix.color-baselineRay.color)/(vec3f(1e-6)+abs(baselineRay.color)*1e-5);
 let discrete=select(0.0,1.0,all(prefix.stats.xyz==baselineRay.stats.xyz) && ((skyWeight[0]>0.0)==(refSky>0.0)));
 output[i*8u]=vec4f(baselineRay.stats.xyz,dSlab);
 output[i*8u+1u]=vec4f(dPotential,dEmitting,dHits,discrete);
 output[i*8u+5u]=vec4f(max(max(delta.x,delta.y),delta.z),length(skyDirection[0]-refD),abs(skyWeight[0]-refSky),dFloorExcess);
 diagReset(true);
 let extended=diagTrace(u.camPos_focal.xyz,photon,0.0,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,u.beta_pad.w,true);
 output[i*8u+2u]=vec4f(extended.stats.xyz,dSlab);
 output[i*8u+3u]=vec4f(dPotential,dEmitting,dHits,dFloorAttempt);
 output[i*8u+4u]=vec4f(dAbsorbAttempt,dFloorAccepted,dFloorEvents,dFloorExcess);
 output[i*8u+6u]=vec4f(baselineRay.color,refSky);
 output[i*8u+7u]=vec4f(actualPixel,f32(k),dFloorT);
}
`;
}
function emptySelection(){return Object.fromEntries([0,16,24,32,40,48,56,64,80,96,128,160,192,224,256].map(n=>[n,{count:0,events:0,floorEvents:0,attempts:0,accepted:0}]));}
function newSummary(){return {rays:0,histograms:{status:{},attempts:{},accepted:{},slab:{},potential:{},emitting:{},crossings:{},extendedStatus:{},extendedAttempts:{},extendedEvents:{},extraAccepted:{},floorExtraAccepted:{}},maxRadianceRatio:0,maxDirectionError:0,maxSkyWeightError:0,maxFloorExcess:0,absorbed:0,floorReached:0,controls:{discreteMismatches:0},selection:emptySelection(),selectionByGeometry:emptySelection()};}
function fold(s,values){
  const hist=(name,n)=>{const h=s.histograms[name];h[n]=(h[n]||0)+1;};
  for(let i=0;i<values.length;i+=32){const v=values.subarray(i,i+32);assert(v.every(Number.isFinite),'nonfinite diagnostic');s.rays++;
    for(const [name,j] of [['status',0],['attempts',1],['accepted',2],['slab',3],['potential',4],['emitting',5],['crossings',6],['extendedStatus',8],['extendedAttempts',9],['extendedEvents',12]])hist(name,v[j]);
    hist('extraAccepted',v[10]-v[2]);hist('floorExtraAccepted',(v[15]>0?v[17]:v[10])-v[2]);
    s.maxRadianceRatio=Math.max(s.maxRadianceRatio,v[20]);s.maxDirectionError=Math.max(s.maxDirectionError,v[21]);s.maxSkyWeightError=Math.max(s.maxSkyWeightError,v[22]);s.maxFloorExcess=Math.max(s.maxFloorExcess,v[23],v[19]);
    s.controls.discreteMismatches+=v[7]!==1;s.absorbed+=v[0]===3;s.floorReached+=v[15]>0;
    for(const [selection,j] of [[s.selection,1],[s.selectionByGeometry,9]])for(const [threshold,q] of Object.entries(selection))if(v[j]>=Number(threshold)){
      q.count++;q.events+=v[12];q.floorEvents+=v[15]>0?v[18]:v[12];q.attempts+=v[1];q.accepted+=v[2];
    }
  }
  return s;
}
function memory(s,scenePixels,geometry=false){
  const totalRays=scenePixels*32,scale=totalRays/s.rays;
  // One four-ray phase of event counts + output offsets (2 x u32 per ray),
  // plus hierarchical scan scratch. Persistent masks/ranks are counted below.
  const map=totalRays*4,scratch=scenePixels*32+65536;
  // One selection bit per ray plus the exclusive rank before each 32-bit word.
  // Header index = word rank + popcount(selected lower bits). Construction cost
  // and old-generation overlap are deliberately not inferred from this size.
  const bitRankMap=Math.ceil(totalRays/32)*8;
  return Object.entries(geometry?s.selectionByGeometry:s.selection).map(([threshold,v])=>({minAttempts:Number(threshold),selectionRule:geometry?'extended geometry':'observed prefix at recording time',selectedFraction:v.count/s.rays,
    estimatedBytes:Math.ceil(map+scratch+scale*(v.count*32+v.events*32)),estimatedBytesWithUncertifiedFloor:Math.ceil(map+scratch+scale*(v.count*32+v.floorEvents*32)),
    estimatedBitRankBytes:Math.ceil(bitRankMap+scratch+scale*(v.count*32+v.events*32)),
    selectedAttemptFraction:v.attempts/Object.entries(s.histograms.attempts).reduce((a,[n,c])=>a+Number(n)*c,0)}));
}
async function main(){
  const input=path.resolve(process.env.INPUT_DIR||'artifacts/kerr-cache-2026-10-17/reference/source');
  const out=path.resolve(process.env.OUTPUT_DIR||'artifacts/kerr-cache-2026-10-17/diagnostic-pilot');fs.mkdirSync(out,{recursive:true});
  const gw=F.integer(process.env.GRID_WIDTH,112,'GRID_WIDTH',1,896),gh=F.integer(process.env.GRID_HEIGHT,63,'GRID_HEIGHT',1,504);
  const phases=(process.env.PHASES||'0').split(',').map(Number);phases.forEach(p=>assert(Number.isInteger(p)&&p>=-1&&p<8));
  const html=fs.readFileSync(path.join(input,'index.html'),'utf8'),source=fs.readFileSync(path.join(input,'shaders/wgsl/scene.wgsl'),'utf8');
  const halton=JSON.parse(/const HALTON = (\[\[.*?\]\]);/.exec(html)[1]);
  const base={...F.catalog.find(v=>v.name==='kerr-far'),pitch:.06,expo:.25,doppler:false,bundles:true};
  const catalog=[{...base,name:'film'},{...base,name:'inclined',pitch:.40},{...base,name:'grazing',pitch:.002},{...base,name:'near',dist:3,pitch:.35},{...base,name:'high-spin',spin:.998,pitch:.55}];
  const names=(process.env.VIEWS||'film,inclined,grazing,near').split(',');const views=names.map(name=>{const v=catalog.find(x=>x.name===name);assert(v,name);return v;});
  const times=(process.env.TIMES||'0,98.57').split(',').map(Number);times.forEach(t=>assert(Number.isFinite(t)&&t>=0));
  const o={...F.options('stats',{WIDTH:'1280',HEIGHT:'720',API:'webgpu',QUALITY:'medium'}),sourceDir:input,views};
  const src=instrument(source);fs.writeFileSync(path.join(out,'diagnostic.wgsl'),src);
  const report={schema:1,status:'running',purpose:'geometry/event diagnostic, not a benchmark',grid:[gw,gh],scene:o.sceneSize,phases,times,
    sourceHash:crypto.createHash('sha256').update(source).digest('hex'),instrumentedHash:crypto.createHash('sha256').update(src).digest('hex'),
    floor:'Exploratory f32 lower-opacity estimate. Not certified and never used to terminate the extended trace.',
    memoryModel:{version:2,phases:8,raysPerPhase:4,headerBytes:32,eventBytes:32,denseIndexBytesPerRay:4,scratchBytesPerPixel:32,fixedScratchBytes:65536,
      bitRankMap:'1 selection bit/ray and 4-byte prefix rank per 32 rays',
      note:'Steady-state model. Selected rays span all phases. Sampling estimates are not allocation guarantees; no old-generation overlap included. Attempt coverage is not a predicted GPU gain.'},runs:[]};
  const write=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');write();
  const run=await H.start(o);report.environment=run.metadata;write();
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    report.hardware=await page.evaluate(async({src,material})=>{
      const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw new Error('WebGPU unavailable');
      const device=await adapter.requestDevice(),errors=[];device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
      const module=device.createShaderModule({code:src}),info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw new Error(info.messages.map(m=>`${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
      const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'cacheDiagnostic'}});
      const ub=device.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
      const grid=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
      const sky=device.createTexture({size:[1,1],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
      device.queue.writeTexture({texture:sky},new Uint8Array([255,255,255,255]),{bytesPerRow:4},{width:1,height:1});
      const tex=device.createTexture({size:[material[0].w,material[0].h],format:'rgba8unorm',mipLevelCount:material.length,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
      for(const [i,lv] of material.entries())device.queue.writeTexture({texture:tex,mipLevel:i},new Uint8Array(lv.data),{bytesPerRow:lv.w*4},{width:lv.w,height:lv.h});
      const sampler=device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',addressModeU:'repeat'});
      window.diag={device,errors,pipe,ub,grid,sky,tex,sampler};
      return {info:{vendor:adapter.info.vendor,architecture:adapter.info.architecture,device:adapter.info.device,description:adapter.info.description},limits:{maxStorageBufferBindingSize:device.limits.maxStorageBufferBindingSize,maxBufferSize:device.limits.maxBufferSize,maxStorageBuffersPerShaderStage:device.limits.maxStorageBuffersPerShaderStage}};
    },{src,material:M.fromHtml(html)().map(lv=>({...lv,data:Array.from(lv.data)}))});write();
    const hardwareText=JSON.stringify(report.hardware.info);assert(!/swiftshader|llvmpipe|software/i.test(hardwareText),'Software adapter cannot establish feasibility');
    for(const view0 of views)for(const time of times)for(const phase of phases){
      const view={...view0,time},cam=F.camera(view),summary=newSummary();
      const jitter=phase===-1?[0,0]:[(halton[phase][0]-.5)*1.25/o.sceneSize[0],(halton[phase][1]-.5)*1.25/o.sceneSize[1]];
      const u=new Float32Array(32);u.set([...o.sceneSize,time,o.steps]);u.set([...cam.pos,1/Math.tan(view.fov*Math.PI/360)],4);u.set([...cam.rot.slice(0,3),1],8);u.set([...cam.rot.slice(3,6),1],12);u.set([...cam.rot.slice(6,9),view.doppler?1:0],16);u.set([...jitter,1,view.spin],20);u.set([...view.beta,view.jets?1:0],24);u.set([1,4,1,0],28);
      for(let row=0;row<gh;row+=16){
        const count=gw*Math.min(16,gh-row)*4;
        const b64=await page.evaluate(async({u,gw,gh,row,count})=>{
          const d=window.diag,{device}=d,bytes=count*128;
          const out=device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),read=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
          try{
            device.queue.writeBuffer(d.ub,0,new Float32Array(u));device.queue.writeBuffer(d.grid,0,new Uint32Array([gw,gh,row,count]));
            const bg=device.createBindGroup({layout:d.pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:d.ub}},{binding:1,resource:d.sky.createView()},{binding:2,resource:d.sampler},{binding:7,resource:d.tex.createView()},{binding:6,resource:{buffer:out}},{binding:8,resource:{buffer:d.grid}}]});
            const enc=device.createCommandEncoder(),pass=enc.beginComputePass();pass.setPipeline(d.pipe);pass.setBindGroup(0,bg);pass.dispatchWorkgroups(Math.ceil(count/64));pass.end();enc.copyBufferToBuffer(out,0,read,0,bytes);device.queue.submit([enc.finish()]);
            await read.mapAsync(GPUMapMode.READ);const raw=new Uint8Array(read.getMappedRange());let str='';for(let i=0;i<raw.length;i+=32768)str+=String.fromCharCode(...raw.subarray(i,i+32768));const b64=btoa(str);read.unmap();if(d.errors.length)throw new Error(d.errors.join('\n'));return b64;
          }finally{out.destroy();read.destroy();}
        },{u:Array.from(u),gw,gh,row,count});
        const raw=Buffer.from(b64,'base64');fold(summary,new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4));
      }
      assert.equal(summary.rays,gw*gh*4);assert.equal(summary.controls.discreteMismatches,0,'instrumentation changed discrete reference');assert(summary.maxRadianceRatio<=1,'instrumentation changed radiance');assert(summary.maxDirectionError<=1e-6,'instrumentation changed sky direction');assert(summary.maxSkyWeightError<=1e-6,'instrumentation changed sky weight');
      const result={name:view.name,time,phase,view,jitter,summary,memoryEstimates:memory(summary,o.sceneSize[0]*o.sceneSize[1]),memoryGeometryEstimates:memory(summary,o.sceneSize[0]*o.sceneSize[1],true),
        hypotheticalEventOverflow:Object.fromEntries([2,4,8,16,32,64].map(cap=>[cap,Object.entries(summary.histograms.extendedEvents).reduce((n,[events,count])=>n+(Number(events)>cap?count:0),0)]))};report.runs.push(result);write();
      console.log(JSON.stringify({view:view.name,time,phase,rays:summary.rays,absorbed:summary.absorbed,maxRadianceRatio:summary.maxRadianceRatio,maxEvents:Math.max(...Object.keys(summary.histograms.extendedEvents).map(Number)),memoryMiB:result.memoryEstimates.filter(v=>[0,40,48].includes(v.minAttempts)).map(v=>({threshold:v.minAttempts,MiB:Math.round(v.estimatedBytes/1048576),bitRankMiB:Math.round(v.estimatedBitRankBytes/1048576),coverage:Number(v.selectedFraction.toFixed(3)),attemptCoverage:Number(v.selectedAttemptFraction.toFixed(3))}))}));
    }
    await page.evaluate(()=>window.diag.device.destroy());report.status='passed';write();
  }catch(e){report.status='failed';report.error=String(e);write();throw e;}finally{await run.close();}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={instrument,fold,newSummary,memory};
