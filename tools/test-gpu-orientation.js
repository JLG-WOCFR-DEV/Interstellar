#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),F=require('./fixtures'),H=require('./browser-harness');
(async()=>{
 if(process.env.API==='webgl2'){console.log('skip  WebGPU orientation (API=webgl2)');return;}
 const o=F.options('repeat'),run=await H.start(o);
 try{
  const page=await run.browser.newPage();await page.goto(run.url+'/diagnostic');
  const rows=await page.evaluate(async({vs,fragment})=>{
   const adapter=await navigator.gpu.requestAdapter(),device=await adapter.requestDevice();
   try{
    const pipe=await device.createRenderPipelineAsync({layout:'auto',vertex:{module:device.createShaderModule({code:vs}),entryPoint:'vs'},fragment:{module:device.createShaderModule({code:fragment}),entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});
    const size=[8,6],usage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC;
    const input=device.createTexture({size,format:'rgba8unorm',usage}),out=[0,1].map(()=>device.createTexture({size,format:'rgba8unorm',usage}));
    const pixels=new Uint8Array(8*6*4);for(let y=0;y<6;y++)for(let x=0;x<8;x++)pixels.set([20+y*35,10+x*25,5+y*10+x,255],(y*8+x)*4);
    device.queue.writeTexture({texture:input},pixels,{bytesPerRow:32},size);
    const uniform=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
    const read=device.createBuffer({size:256*6,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),sampler=device.createSampler();
    const rows=[];
    for(let n=1;n<=6;n++){
     const dest=out[(n-1)%2],prev=n===1?input:out[n%2];device.queue.writeBuffer(uniform,0,new Float32Array([1-1/n,0,0,0]));
     const bg=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:prev.createView()},{binding:1,resource:input.createView()},{binding:2,resource:sampler},{binding:3,resource:{buffer:uniform}}]});
     const enc=device.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:dest.createView(),loadOp:'clear',storeOp:'store'}]});pass.setPipeline(pipe);pass.setBindGroup(0,bg);pass.draw(3);pass.end();
     enc.copyTextureToBuffer({texture:dest},{buffer:read,bytesPerRow:256},size);device.queue.submit([enc.finish()]);await read.mapAsync(GPUMapMode.READ);
     const got=new Uint8Array(read.getMappedRange());let max=0;for(let y=0;y<6;y++)for(let x=0;x<32;x++)max=Math.max(max,Math.abs(got[y*256+x]-pixels[y*32+x]));read.unmap();rows.push({samples:n,maxChannelError:max});
    }return {adapter:adapter.info.description||adapter.info.architecture,rows};
   }finally{device.destroy();}
  },{vs:H.source(o,'shaders/wgsl/vs.wgsl'),fragment:H.source(o,'shaders/wgsl/accum.wgsl')});
  console.log(JSON.stringify(rows));H.writeReport({...run.metadata,...rows});
  for(const row of rows.rows)assert(row.maxChannelError<=1,'texture orientation/history at sample '+row.samples);
 }finally{await run.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
