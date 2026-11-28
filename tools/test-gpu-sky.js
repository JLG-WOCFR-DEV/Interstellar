#!/usr/bin/env node
'use strict';
// The CPU cube convention (cubeDir/cubeFace) must match WebGPU cube sampling:
// each texel stores its own baked direction; sampling by direction returns it.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const F=require('./fixtures'),H=require('./browser-harness');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const code=html.slice(html.indexOf('function cubeDir('),html.indexOf('// Sky cubemap: six'));
const C=vm.runInNewContext(code+';({cubeDir,cubeFace})');
const N=64;
// CPU round trip first.
for(let i=0;i<2000;i++){
  const d=[Math.random()*2-1,Math.random()*2-1,Math.random()*2-1],l=Math.hypot(...d);
  const [f,s,t]=C.cubeFace(d),e=C.cubeDir(f,s,t),m=Math.hypot(...e);
  assert(Math.abs((d[0]*e[0]+d[1]*e[1]+d[2]*e[2])/(l*m)-1)<1e-12,'cubeFace/cubeDir round trip');
}
(async()=>{
  const o=F.options('repeat'),run=await H.start(o);
  try{
    const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
    const texels=[];
    for(let f=0;f<6;f++)for(let y=0;y<N;y++)for(let x=0;x<N;x++){const d=C.cubeDir(f,(x+0.5)/N*2-1,(y+0.5)/N*2-1),l=Math.hypot(...d);texels.push(d[0]/l,d[1]/l,d[2]/l,1);}
    const dirs=[];for(let i=0;i<4096;i++){const d=[Math.random()*2-1,Math.random()*2-1,Math.random()*2-1],l=Math.hypot(...d);dirs.push(d[0]/l,d[1]/l,d[2]/l,0);}
    const got=await page.evaluate(async({N,texels,dirs})=>{
      const adapter=await navigator.gpu.requestAdapter(),device=await adapter.requestDevice();
      try{
        const tex=device.createTexture({size:[N,N,6],format:'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
        device.queue.writeTexture({texture:tex},new Float32Array(texels),{bytesPerRow:N*16,rowsPerImage:N},{width:N,height:N,depthOrArrayLayers:6});
        const code=`@group(0) @binding(0) var cube: texture_cube<f32>; @group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var<storage,read> inp: array<vec4f>; @group(0) @binding(3) var<storage,read_write> out: array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u){ if(id.x>=arrayLength(&inp)){return;} out[id.x]=textureSampleLevel(cube,smp,inp[id.x].xyz,0.0); }`;
        const layout=device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:'unfilterable-float',viewDimension:'cube'}},
          {binding:1,visibility:GPUShaderStage.COMPUTE,sampler:{type:'non-filtering'}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
          {binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]});
        const pipe=device.createComputePipeline({layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
        const data=new Float32Array(dirs),inp=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(inp,0,data);
        const out=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),read=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        const bg=device.createBindGroup({layout,entries:[{binding:0,resource:tex.createView({dimension:'cube'})},{binding:1,resource:device.createSampler({magFilter:'nearest',minFilter:'nearest'})},
          {binding:2,resource:{buffer:inp}},{binding:3,resource:{buffer:out}}]});
        const enc=device.createCommandEncoder(),p=enc.beginComputePass();p.setPipeline(pipe);p.setBindGroup(0,bg);p.dispatchWorkgroups(Math.ceil(data.length/4/64));p.end();
        enc.copyBufferToBuffer(out,0,read,0,data.byteLength);device.queue.submit([enc.finish()]);await read.mapAsync(GPUMapMode.READ);
        return Array.from(new Float32Array(read.getMappedRange()));
      }finally{device.destroy();}
    },{N,texels,dirs});
    let worst=0;
    for(let i=0;i<dirs.length;i+=4){const c=dirs[i]*got[i]+dirs[i+1]*got[i+1]+dirs[i+2]*got[i+2];worst=Math.max(worst,Math.acos(Math.min(1,c)));}
    // Nearest texel: at most half a texel diagonal, 2/N * sqrt(2)/2 rad at a face centre.
    assert(worst<1.5/N,'cube orientation: worst angle '+worst);
    console.log('ok    sky cubemap convention matches WebGPU sampling (worst '+worst.toExponential(2)+' rad, N='+N+')');
  }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
