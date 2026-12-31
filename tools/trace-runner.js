'use strict';
const diskSpinConstants = require('./scene-uniforms');
const F=require('./fixtures'),H=require('./browser-harness'),I=require('./trace-instrumentation'),T=require('./schwarzschild-table'),P=require('./physics-reference');
const invariants=require('./kerr-invariants');
let cachedTables;
function tables(){
  if(cachedTables)return cachedTables;
  const pack=(src,w,h,ch)=>{const data=new Float32Array(w*h*4);for(let i=0;i<w*h;i++){for(let j=0;j<ch;j++)data[i*4+j]=Number.isFinite(src[i*ch+j])?src[i*ch+j]:0;data[i*4+3]=1;}return {w,h,data:Array.from(data)};};
  return cachedTables={defl:pack(T.generateDeflection(128,128,3e-4).data,128,128,2),apsis:pack(T.generateApsis(1024,6e-5).data,1024,1,1),inv:pack(T.generateInverseRadius(128,64,2e-4).data,128,64,2)};
}
function rays(o,W,Hh){const out=[];for(let y=0;y<Hh;y++)for(let x=0;x<W;x++)out.push({pixel:[x,y],direction:[((x+.5)/W*2-1)*o.width/o.height,1-(y+.5)/Hh*2,-1/Math.tan(o.views[0].fov*Math.PI/360)]});return out;}
// Nine vec4 outputs per ray: status/cost/H; x/pt; p/CarterQ;
// raw transfer/min-radius/plane crossings/next step; disk/R; ring/G; sky/B;
// min attempted step/max step/last scaled trial error/last attempted step.
async function trace(page,o,api,view,inputs,variant={}){
  if(api !== 'webgpu') throw new Error('Only WebGPU traces are supported');
  const src=I.instrument(H.source(o,'shaders/wgsl/scene.wgsl'),api,variant);
  const cam=F.camera(view),W=Math.min(64,inputs.length),height=Math.ceil(inputs.length/W);
  const data=await page.evaluate(async({src,o,view,cam,inputs,tables,W,height,diskSpin,delayProbe})=>{
    const N=W*height,dirs=new Float32Array(N*4);
    inputs.forEach((r,i)=>dirs.set(r.direction,i*4));
    const focal=1/Math.tan(view.fov*Math.PI/360),errors=[];
    let hardware,values;
    const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw new Error('WebGPU unavailable');
    hardware=[adapter.info?.vendor,adapter.info?.architecture,adapter.info?.device,adapter.info?.description].filter(Boolean).join(' / ');
    const device=await adapter.requestDevice();device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
    try{
      const main=`
@group(0) @binding(6) var<storage,read_write> output:array<vec4f>;
@group(0) @binding(7) var<storage,read> inputs:array<vec4f>;
@compute @workgroup_size(32) fn test(@builtin(global_invocation_id) id:vec3u){
 ${src.includes('cellTex')?'_=cellTex; // only the planets read it, which traceKerrSky does not draw':''}
 let i=id.x;if(i>=${inputs.length}u){return;}
 let rot=mat3x3f(u.rot0_sky.xyz,u.rot1_physx.xyz,u.rot2_physy.xyz);
 let photon=launchPhoton(normalize(inputs[i].xyz),rot,u.camPos_focal.xyz,u.beta_pad.xyz);
 var ray:TraceResult;
 if(kerrOn()>0.5){ray=traceKerrSky(u.camPos_focal.xyz,photon,0.0,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,u.beta_pad.w,true);}
 else{ray=traceSchwarzschildSky(u.camPos_focal.xyz,photon,u.res_time_steps.z,u.rot2_physy.w,u.res_time_steps.w,true);}
 let a=select(0.0,u.jitter_pad.w*0.5,u.jitter_pad.z>0.5);
 let Q=kerrCarterQ(ray.x,ray.p,photon.w,a,photon.w,-cross(u.camPos_focal.xyz,photon.xyz).y);
 if(dTransfer.x<0.0){dSky=ray.color;}
 output[i*9]=ray.stats;output[i*9+1]=vec4f(ray.x,photon.w);output[i*9+2]=vec4f(ray.p,Q);output[i*9+3]=dTransfer;
 output[i*9+4]=vec4f(dDisk,ray.color.r);output[i*9+5]=vec4f(dArt,ray.color.g);output[i*9+6]=vec4f(dSky,ray.color.b);output[i*9+7]=dSteps;output[i*9+8]=${delayProbe?'vec4f(layerTimes.xy,0,layerTimes.z)':'dCost'};
}`;
      const module=device.createShaderModule({code:src+main}),info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw new Error(info.messages.map(m=>m.message).join('\n'));
      const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'test'}});
      const buffer=(size,usage)=>device.createBuffer({size,usage});
      const ub=buffer(192,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),out=buffer(N*144,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),read=buffer(N*144,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST),ib=buffer(dirs.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);
      const u=new Float32Array(48);u.set([...o.sceneSize,view.time,o.steps]);u.set([...cam.pos,focal],4);u.set([...cam.rot.slice(0,3),view.skyGain],8);u.set([...cam.rot.slice(3,6),1],12);u.set([...cam.rot.slice(6,9),view.doppler?1:0],16);u[22]=view.metric==='kerr'?1:0;u[23]=view.spin;u.set([...view.beta,view.jets?1:0],24);u[30]=view.style==='physics'?0:1;u[31]=o.table?1:0;if(view.probe)u.set(view.probe,36);
      // Historical shader revisions consume the same uniform prefix.
      u.set(diskSpin,40);
      // Where the probe is on its orbit (planetEye in index.html).
      if(view.probe)u[47]=view.time/(view.probe[1]**1.5/Math.SQRT1_2+0.5*view.spin);
      device.queue.writeBuffer(ub,0,u);device.queue.writeBuffer(ib,0,dirs);
      const tex=(w,h,data,byte=false)=>{const t=device.createTexture({size:[w,h],format:byte?'rgba8unorm':'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});device.queue.writeTexture({texture:t},data,{bytesPerRow:w*(byte?4:16)},{width:w,height:h});return t;};
      // E2 sky is a cube; replayed baselines still declare a 2D sky.
      const cube=src.includes('skyTex: texture_cube'),layers=cube?6:1;
      const sky=device.createTexture({size:[1,1,layers],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});device.queue.writeTexture({texture:sky},new Uint8Array(4*layers).fill(255),{bytesPerRow:4,rowsPerImage:1},{width:1,height:1,depthOrArrayLayers:layers});const samp=device.createSampler(),ts=['defl','apsis','inv'].map(k=>tex(tables[k].w,tables[k].h,new Float32Array(tables[k].data)));
      // Even noise, at its mean and without slope: a disk of plain gas. Zeros
      // would be a hole everywhere, and no ray would meet matter.
      const tex3=(...texel)=>{const t=device.createTexture({size:[1,1,1],dimension:'3d',format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});device.queue.writeTexture({texture:t},new Uint8Array(4).map((_,i)=>texel[i%texel.length]),{bytesPerRow:4},[1,1,1]);return t;};
      const noise=tex3(128,0,0,0);
      const bg=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:ub}},{binding:1,resource:sky.createView({dimension:cube?'cube':'2d'})},{binding:2,resource:samp},...ts.map((t,i)=>({binding:i+3,resource:t.createView()})),{binding:6,resource:{buffer:out}},{binding:7,resource:{buffer:ib}},
        // The gas volume near the disk (older revisions have none).
        ...(src.includes('noiseTex')?[{binding:8,resource:noise.createView()}]:[]),
        // Full light among it.
        ...(src.includes('gasLight')?[{binding:9,resource:tex3(255).createView()}]:[]),
        ...(src.includes('gasGlow:')?[{binding:10,resource:tex3(0).createView()}]:[]),
        ...(src.includes('cellTex')?[{binding:11,resource:tex3(128).createView()}]:[])]});
      const enc=device.createCommandEncoder(),pass=enc.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,bg);pass.dispatchWorkgroups(Math.ceil(inputs.length/32));pass.end();enc.copyBufferToBuffer(out,0,read,0,N*144);device.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);values=new Float32Array(read.getMappedRange().slice(0));read.unmap();await device.queue.onSubmittedWorkDone();if(errors.length)throw new Error(errors.join('\n'));
    }finally{device.destroy();}
    return {hardware,software:adapter.info?.isFallbackAdapter ?? null,values:Array.from(values).slice(0,inputs.length*36)};
  },{src,o,view,cam,inputs,tables:tables(),W,height,diskSpin:diskSpinConstants(Math.fround(view.spin)),delayProbe:!!variant.delays});
  const records=inputs.map((input,i)=>{
    const v=data.values.slice(i*36,(i+1)*36),x=v.slice(4,7),p=v.slice(8,11),pt=v[7],spin=view.metric==='kerr'?view.spin/2:0;
    const n=P.norm(input.direction),world=[0,1,2].map(k=>cam.rot[k]*n[0]+cam.rot[k+3]*n[1]+cam.rot[k+6]*n[2]);
    const seed=P.launch(cam.pos,world,spin,view.beta);
    const known=v[12]>=0,geometryKnown=!(view.metric==='schwarzschild'&&v[1]===0&&v[0]!==2);
    return {...(variant.delays ? {delays:v.slice(32,32+v[35])} : {}),pixel:input.pixel,direction:input.direction,terminationCause:v[0]===3&&known&&v[12]>=.012?'artistic-attenuation-after-budget': ['budget','captured','escaped','absorption','invalid'][v[0]],status:v[0],attempts:v[1],accepted:v[2],rejected:v[32],terminalChecks:v[1]-v[2]-v[32],emittingSegments:view.metric==='kerr'?v[33]:null,invariant:v[3],x,p,pt,
      reconstructedInvariants:view.metric==='kerr'?invariants.diagnostics({x,p,pt},seed,spin):null,terminalGeometryAvailable:geometryKnown,radius:geometryKnown?P.geometry(x,spin).r:null,carterQ:geometryKnown?v[11]:null,initialQ:P.carterQ(seed,spin),transmission:known?v[12]:null,minRadius:known?v[13]:null,
      planeCrossings:v[14]>=0?v[14]:null,nextStep:known?v[15]:null,disk:v.slice(16,19),art:v.slice(20,23),sky:v.slice(24,27),linear:[v[19],v[23],v[27]],
      stepRange:view.metric==='kerr'&&v[1]>0&&!variant.invalid?{min:v[28],max:v[29],lastError:v[30],last:v[31]}:null};
  });
  return {api,hardware:data.hardware,software:data.software,records,variant};
}
module.exports={trace,rays};
