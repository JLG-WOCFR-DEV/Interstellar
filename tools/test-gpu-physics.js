#!/usr/bin/env node
'use strict';
// Run the actual shader functions on each backend and compare to a CPU oracle.
const { chromium }=require('playwright');
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const assert=require('node:assert/strict'), P=require('./physics-reference');
const root=path.join(__dirname,'..');
const cases=[];
for(const spin of [0,0.6,0.998]) for(const x of [[0,1,8],[2,0.4,1],[0.01,4,0.01]])
  for(const beta of [[0,0,0],[0.1,0.2,0.3]]) cases.push({spin,x,beta,n:P.norm([0.4,-0.08,-1])});
for(const impact of [2.2,2.5,2.58,2.62,2.7,3,4,7]) for(const steps of [80,130,260]){
  const alpha=Math.asin(impact*Math.sqrt(1-1/17)/17);
  cases.push({spin:0,x:[0,0,17],beta:[0,0,0],n:[Math.sin(alpha),0,-Math.cos(alpha)],impact,steps});
}

(async()=>{
  const server=http.createServer((req,res)=>res.end('<!doctype html><title>Interstellar shader validation</title>'));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
      args:['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS||'').split(' ').filter(Boolean)]});
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    for(const api of (process.env.API?[process.env.API]:['webgl2','webgpu'])){
      const src=fs.readFileSync(path.join(root,'shaders/'+(api==='webgl2'?'glsl/scene.glsl':'wgsl/scene.wgsl')),'utf8');
      const values=await page.evaluate(async({api,src,cases})=>{
        if(api==='webgl2'){
          const canvas=document.createElement('canvas'); canvas.width=8; canvas.height=1;
          const gl=canvas.getContext('webgl2');
          if(!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('float WebGL2 unavailable');
          const compile=(type,code)=>{const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);
            if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;};
          const p=gl.createProgram();
          gl.attachShader(p,compile(gl.VERTEX_SHADER,'#version 300 es\nout vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.-1.,0.,1.);}'));
          gl.attachShader(p,compile(gl.FRAGMENT_SHADER,src.slice(0,src.indexOf('void main(){'))+`
uniform vec3 testDirection;
void main(){
 vec4 p=launchPhoton(testDirection); vec3 dx,dp;
 kerrFlow(uCamPos,p.xyz,p.w,uPhys.w*0.5,dx,dp);
 vec3 x=uCamPos, q=p.xyz;
 for(int i=0;i<100;i++) kerrRK4(x,q,p.w,uPhys.w*0.5,0.01);
 TraceResult ray=traceKerrSky(uCamPos,p,0.0,false);
 int mode=int(gl_FragCoord.x);
 fragColor=mode==0?p:(mode==1?vec4(dx,0):mode==2?vec4(dp,0):mode==3?vec4(x,0):mode==4?vec4(q,0):mode==5?vec4(ray.x,0):mode==6?vec4(ray.p,0):ray.stats);
}`));
          gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
          gl.useProgram(p);
          const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,8,1,0,gl.RGBA,gl.FLOAT,null);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('float framebuffer');
          const loc=name=>gl.getUniformLocation(p,name);
          const sky=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,sky);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.uniform1i(loc('uSky'),0);
          gl.uniformMatrix3fv(loc('uCamRot'),false,[1,0,0,0,1,0,0,0,1]);
          gl.viewport(0,0,8,1);
          const all=[];
          for(const c of cases){
            gl.uniform3fv(loc('uCamPos'),c.x);gl.uniform3fv(loc('testDirection'),c.n);
            gl.uniform4fv(loc('uBeta'),[...c.beta,0]);gl.uniform4f(loc('uPhys'),1,1,1,c.spin);
            gl.uniform1f(loc('uSteps'),c.steps||130);
            gl.drawArrays(gl.TRIANGLES,0,3);const out=new Float32Array(32);gl.readPixels(0,0,8,1,gl.RGBA,gl.FLOAT,out);all.push(Array.from(out));
          }
          if(gl.getError()!==gl.NO_ERROR)throw new Error('WebGL numerical readback');
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return all;
        }
        const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw new Error('WebGPU unavailable');
        const device=await adapter.requestDevice();
        const shader=device.createShaderModule({code:src.slice(0,src.indexOf('@fragment fn fs'))+`
@group(0) @binding(3) var<storage, read_write> output: array<vec4f>;
@compute @workgroup_size(1) fn test(){
 let p=launchPhoton(u.rot0_sky.xyz,mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1)),u.camPos_focal.xyz,u.beta_pad.xyz);
 let d=kerrFlow(u.camPos_focal.xyz,p.xyz,p.w,u.jitter_pad.w*0.5);
 var x=u.camPos_focal.xyz;var q=p.xyz;
 for(var i=0;i<100;i++){let next=kerrRK4(x,q,p.w,u.jitter_pad.w*0.5,0.01);x=next.x;q=next.p;}
 output[0]=p;output[1]=vec4f(d.dx,0);output[2]=vec4f(d.dp,0);output[3]=vec4f(x,0);output[4]=vec4f(q,0);
 let ray=traceKerrSky(u.camPos_focal.xyz,p,0.0,0.0,0.0,u.res_time_steps.w,0.0,false);
 output[5]=vec4f(ray.x,0);output[6]=vec4f(ray.p,0);output[7]=ray.stats;
}`});
        const compilation=await shader.getCompilationInfo();
        if(compilation.messages.some(m=>m.type==='error'))throw new Error(compilation.messages.map(m=>m.message).join('\n'));
        const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'test'}});
        const ub=device.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
        const out=device.createBuffer({size:128,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
        const read=device.createBuffer({size:128,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        const sky=device.createTexture({size:[1,1],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING});
        const bg=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:ub}},{binding:1,resource:sky.createView()},{binding:2,resource:device.createSampler()},{binding:3,resource:{buffer:out}}]});
        const all=[];
        for(const c of cases){
          const data=new Float32Array(32);data[3]=c.steps||130;data.set(c.x,4);data.set(c.n,8);data[22]=1;data[23]=c.spin;data.set(c.beta,24);
          device.queue.writeBuffer(ub,0,data);
          const enc=device.createCommandEncoder(),pass=enc.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,bg);pass.dispatchWorkgroups(1);pass.end();enc.copyBufferToBuffer(out,0,read,0,128);device.queue.submit([enc.finish()]);
          await read.mapAsync(GPUMapMode.READ);all.push(Array.from(new Float32Array(read.getMappedRange())));read.unmap();
        }
        device.destroy();return all;
      },{api,src,cases});
      let maxError=0,maxH=0;
      const tracing=[];
      values.forEach((out,i)=>{
        const c=cases[i],a=c.spin/2,ray=P.launch(c.x,c.n,a,c.beta),d=P.derivative(ray,a);
        let end=ray;for(let j=0;j<100;j++)end=P.step(end,a,0.01);
        const expected=[...ray.p,ray.pt,...d.x,0,...d.p,0,...end.x,0,...end.p,0];
        expected.forEach((v,j)=>{
          const err=Math.abs(v-out[j])/Math.max(1,Math.abs(v));maxError=Math.max(maxError,err);
          assert(err<3e-5,api+' oracle mismatch case '+i+' component '+j+': '+out[j]+' vs '+v);
        });
        const H=Math.abs(P.hamiltonian(c.x,out.slice(0,3),out[3],a));maxH=Math.max(maxH,H);
        assert(H<2e-5,api+' initial null constraint');
        if(c.impact){
          const status=out[28],expectedStatus=c.impact<1.5*Math.sqrt(3)?1:2;
          assert.equal(status,expectedStatus,api+' critical shadow classification b='+c.impact+' quality='+c.steps);
          tracing.push({impact:c.impact,steps:c.steps,attempts:out[29],accepted:out[30],nullError:out[31]});
        }
      });
      console.log(JSON.stringify({api,cases:cases.length,maxRelativeError:maxError,maxInitialHamiltonian:maxH}));
      console.log(JSON.stringify({api,tracing}));
    }
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
