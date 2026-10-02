#!/usr/bin/env node
'use strict';
// Run the actual shader functions on each backend and compare to a CPU oracle.
const { chromium }=require('playwright');
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const assert=require('node:assert/strict'), P=require('./physics-reference');
const T=require('./schwarzschild-table');
const root=path.join(__dirname,'..');
const referenceCache=new Map();
const reports=[];
const cases=[];
function packTable(src,w,h,ch){
  const out=new Float32Array(w*h*4);
  for(let i=0;i<w*h;i++){
    const a=src[i*ch], b=ch>1?src[i*ch+1]:0;
    out[i*4]=Number.isFinite(a)?a:0;
    out[i*4+1]=Number.isFinite(b)?b:0;
    out[i*4+3]=1;
  }
  return {width:w,height:h,data:Array.from(out)};
}
const D=T.generateDeflection(128,128,3e-4);
const A=T.generateApsis(1024,6e-5);
const tables={defl:packTable(D.data,128,128,2),apsis:packTable(A.data,1024,1,1)};
for(const spin of [0,0.6,0.998]) for(const x of [[0,1,8],[2,0.4,1],[0.01,4,0.01]])
  for(const beta of [[0,0,0],[0.1,0.2,0.3]]) cases.push({spin,x,beta,n:P.norm([0.4,-0.08,-1])});
for(const impact of [2.2,2.5,2.58,2.597,2.599,2.62,2.7,3,4,7]) for(const steps of [80,130,260]){
  const alpha=Math.asin(impact*Math.sqrt(1-1/17)/17);
  cases.push({spin:0,x:[0,0,17],beta:[0,0,0],n:[Math.sin(alpha),0,-Math.cos(alpha)],impact,steps});
}
cases.push({spin:0,x:[0,0,1.5],beta:[0,0,0],n:[1,0,0],steps:48,circular:true});
cases.push({spin:0.998,x:[0,0,17],beta:[0,0,0],n:P.norm([-0.22,0,-1]),steps:130,label:'retrograde'});
cases.push({spin:0.6,x:[0,12,0.05],beta:[0,0,0],n:P.norm([0.4,-0.5,0.2]),steps:130,label:'polar'});
cases.push({spin:0.998,x:[0,0.05,1.2],beta:[0,0,0],n:P.norm([0.1,0.05,1]),steps:130,label:'near-horizon'});

(async()=>{
  const server=http.createServer((req,res)=>res.end('<!doctype html><title>Interstellar shader validation</title>'));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
      args:['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS||'').split(' ').filter(Boolean)]});
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    for(const api of (process.env.API?[process.env.API]:['webgl2','webgpu'])){
      const src=fs.readFileSync(path.join(root,'shaders/'+(api==='webgl2'?'glsl/scene.glsl':'wgsl/scene.wgsl')),'utf8');
      const values=await page.evaluate(async({api,src,cases,tables})=>{
        if(api==='webgl2'){
          const canvas=document.createElement('canvas'); canvas.width=12; canvas.height=1;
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
 TraceResult sch=traceSchwarzschildSky(uCamPos,p,false);
 int mode=int(gl_FragCoord.x);
 fragColor=mode==0?p:(mode==1?vec4(dx,0):mode==2?vec4(dp,0):mode==3?vec4(x,0):mode==4?vec4(q,0):mode==5?vec4(ray.x,0):mode==6?vec4(ray.p,0):mode==7?ray.stats:mode==8?vec4(sch.x,0):mode==9?vec4(sch.p,0):mode==10?sch.stats:vec4(sch.color,1));
}`));
          gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
          gl.useProgram(p);
          const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,12,1,0,gl.RGBA,gl.FLOAT,null);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('float framebuffer');
          const loc=name=>gl.getUniformLocation(p,name);
          const sky=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,sky);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.uniform1i(loc('uSky'),0);
          const dummyTable=()=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,2,2,0,gl.RGBA,gl.FLOAT,new Float32Array(16));
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;};
          const deflTex=dummyTable(), apsisTex=dummyTable(), invTex=dummyTable();
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,deflTex);if(loc('uDefl')) gl.uniform1i(loc('uDefl'),1);
          gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,apsisTex);if(loc('uApsis')) gl.uniform1i(loc('uApsis'),2);
          gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,invTex);if(loc('uInv')) gl.uniform1i(loc('uInv'),3);
          if(loc('uTable')) gl.uniform1f(loc('uTable'),0);
          gl.uniform1f(loc('uSkyGain'),1);gl.uniform2f(loc('uRes'),640,360);gl.uniform1f(loc('uFocal'),2.35);
          gl.uniformMatrix3fv(loc('uCamRot'),false,[1,0,0,0,1,0,0,0,1]);
          gl.viewport(0,0,12,1);
          const drawCase=c=>{
            gl.uniform3fv(loc('uCamPos'),c.x);gl.uniform3fv(loc('testDirection'),c.n);
            gl.uniform4fv(loc('uBeta'),[...c.beta,0]);gl.uniform4f(loc('uPhys'),1,1,1,c.spin);
            gl.uniform1f(loc('uSteps'),c.steps||130);
            gl.drawArrays(gl.TRIANGLES,0,3);const out=new Float32Array(48);gl.readPixels(0,0,12,1,gl.RGBA,gl.FLOAT,out);return Array.from(out);
          };
          const all=cases.map(drawCase);
          if(gl.getError()!==gl.NO_ERROR)throw new Error('WebGL numerical readback');
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,deflTex);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,tables.defl.width,tables.defl.height,0,gl.RGBA,gl.FLOAT,new Float32Array(tables.defl.data));
          gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,apsisTex);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,tables.apsis.width,tables.apsis.height,0,gl.RGBA,gl.FLOAT,new Float32Array(tables.apsis.data));
          if(loc('uTable')) gl.uniform1f(loc('uTable'),1);
          const table=cases.map(c=>c.impact?drawCase(c):null);
          if(gl.getError()!==gl.NO_ERROR)throw new Error('WebGL table readback');
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return {numerical:all, table};
        }
        const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw new Error('WebGPU unavailable');
        const device=await adapter.requestDevice();
        const shader=device.createShaderModule({code:src.slice(0,src.indexOf('@fragment fn fs'))+`
@group(0) @binding(6) var<storage, read_write> output: array<vec4f>;
@compute @workgroup_size(1) fn test(){
 let p=launchPhoton(u.rot0_sky.xyz,mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1)),u.camPos_focal.xyz,u.beta_pad.xyz);
 let d=kerrFlow(u.camPos_focal.xyz,p.xyz,p.w,u.jitter_pad.w*0.5);
 var x=u.camPos_focal.xyz;var q=p.xyz;
 for(var i=0;i<100;i++){let next=kerrRK4(x,q,p.w,u.jitter_pad.w*0.5,0.01);x=next.x;q=next.p;}
 output[0]=p;output[1]=vec4f(d.dx,0);output[2]=vec4f(d.dp,0);output[3]=vec4f(x,0);output[4]=vec4f(q,0);
 let ray=traceKerrSky(u.camPos_focal.xyz,p,0.0,0.0,0.0,u.res_time_steps.w,0.0,false);
 output[5]=vec4f(ray.x,0);output[6]=vec4f(ray.p,0);output[7]=ray.stats;
 let sch=traceSchwarzschildSky(u.camPos_focal.xyz,p,0.0,0.0,u.res_time_steps.w,false);
 output[8]=vec4f(sch.x,0);output[9]=vec4f(sch.p,0);output[10]=sch.stats;output[11]=vec4f(sch.color,1);
}`});
        const compilation=await shader.getCompilationInfo();
        if(compilation.messages.some(m=>m.type==='error'))throw new Error(compilation.messages.map(m=>m.message).join('\n'));
        const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'test'}});
        const ub=device.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
        const out=device.createBuffer({size:192,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
        const read=device.createBuffer({size:192,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        const sky=device.createTexture({size:[1,1],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
        device.queue.writeTexture({texture:sky},new Uint8Array([255,255,255,255]),{bytesPerRow:4},{width:1,height:1});
        const tableTex=(w,h,data)=>{
          const t=device.createTexture({size:[w,h],format:'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
          const bpr=Math.max(256,Math.ceil(w*16/256)*256);
          const padded=new Float32Array((bpr/4)*h);
          const src=new Float32Array(data);
          for(let y=0;y<h;y++) padded.set(src.subarray(y*w*4,(y+1)*w*4),y*(bpr/4));
          device.queue.writeTexture({texture:t},padded,{bytesPerRow:bpr},{width:w,height:h});
          return t;
        };
        const dummy=tableTex(2,2,new Float32Array(16));
        const layout=pipe.getBindGroupLayout(0);
        const samp=device.createSampler();
        const bg=device.createBindGroup({layout,entries:[{binding:0,resource:{buffer:ub}},{binding:1,resource:sky.createView()},{binding:2,resource:samp},{binding:3,resource:dummy.createView()},{binding:4,resource:dummy.createView()},{binding:5,resource:dummy.createView()},{binding:6,resource:{buffer:out}},{binding:7,resource:sky.createView()}]});
        const run=async(c,tableOn,group)=>{
          const data=new Float32Array(32);data[0]=640;data[1]=360;data[3]=c.steps||130;data.set(c.x,4);data[7]=2.35;data.set(c.n,8);data[11]=1;data[22]=1;data[23]=c.spin;data.set(c.beta,24);data[31]=tableOn;
          device.queue.writeBuffer(ub,0,data);
          const enc=device.createCommandEncoder(),pass=enc.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();enc.copyBufferToBuffer(out,0,read,0,192);device.queue.submit([enc.finish()]);
          await read.mapAsync(GPUMapMode.READ);const v=Array.from(new Float32Array(read.getMappedRange()));read.unmap();return v;
        };
        const all=[];
        for(const c of cases) all.push(await run(c,0,bg));
        const deflReal=tableTex(tables.defl.width,tables.defl.height,tables.defl.data);
        const apsisReal=tableTex(tables.apsis.width,tables.apsis.height,tables.apsis.data);
        const bgTable=device.createBindGroup({layout,entries:[{binding:0,resource:{buffer:ub}},{binding:1,resource:sky.createView()},{binding:2,resource:samp},{binding:3,resource:deflReal.createView()},{binding:4,resource:apsisReal.createView()},{binding:5,resource:dummy.createView()},{binding:6,resource:{buffer:out}},{binding:7,resource:sky.createView()}]});
        const table=[];
        for(const c of cases) table.push(c.impact?await run(c,1,bgTable):null);
        device.destroy();return {numerical:all, table};
      },{api,src,cases,tables});
      let maxError=0,maxH=0,maxReferenceAngle=0,maxSphericalAngle=0,maxAngularMomentumDrift=0,maxTableAngle=0,maxKerrAttempts=0,unresolved=0;
      const tracing=[];
      values.numerical.forEach((out,i)=>{
        const c=cases[i],a=c.spin/2,ray=P.launch(c.x,c.n,a,c.beta),d=P.derivative(ray,a);
        let end=ray;for(let j=0;j<100;j++)end=P.step(end,a,0.01);
        const expected=[...ray.p,ray.pt,...d.x,0,...d.p,0,...end.x,0,...end.p,0];
        expected.forEach((v,j)=>{
          const err=Math.abs(v-out[j])/Math.max(1,Math.abs(v));maxError=Math.max(maxError,err);
          assert(err<3e-5,api+' oracle mismatch case '+i+' component '+j+': '+out[j]+' vs '+v);
        });
        const H=Math.abs(P.hamiltonian(c.x,out.slice(0,3),out[3],a));maxH=Math.max(maxH,H);
        assert(H<2e-5,api+' initial null constraint');
        if(!c.circular){
          maxKerrAttempts=Math.max(maxKerrAttempts,out[29]||0);
          if(out[28]===0) unresolved++;
          const key=JSON.stringify([c.spin,c.x,c.n,c.beta]);
          if(!referenceCache.has(key)) referenceCache.set(key,P.trace(ray,a));
          const ref=referenceCache.get(key);
          assert.equal(out[28],ref.status,api+' Kerr reference terminal status, case '+i);
          const drift=Math.abs(-P.cross(out.slice(20,23),out.slice(24,27))[1]-ray.Lz)/Math.max(1,Math.abs(ray.Lz));
          maxAngularMomentumDrift=Math.max(maxAngularMomentumDrift,drift);
          assert(drift<3e-4,api+' Kerr angular momentum drift, case '+i+': '+drift);
          if(ref.status===2){
            const refDir=P.norm(P.derivative(ref,a).x);
            const actualDir=P.norm(P.derivative({x:out.slice(20,23),p:out.slice(24,27),pt:ray.pt},a).x);
            const angle=Math.acos(Math.min(1,P.dot(refDir,actualDir)));
            maxReferenceAngle=Math.max(maxReferenceAngle,angle);
            assert(angle<0.003,api+' Kerr CPU reference escape angle, case '+i+': '+angle);
          }
        }
        if(c.impact){
          const status=out[28],expectedStatus=c.impact<1.5*Math.sqrt(3)?1:2;
          assert.equal(status,expectedStatus,api+' critical shadow classification b='+c.impact+' quality='+c.steps);
          assert.equal(out[40],expectedStatus,api+' Schwarzschild shadow classification b='+c.impact+' quality='+c.steps);
          assert(Math.abs(out[43])<2e-4,api+' Schwarzschild orbit invariant');
          if(expectedStatus===2){
            const kDir=P.norm(P.derivative({x:out.slice(20,23),p:out.slice(24,27),pt:ray.pt},0).x);
            const sDir=P.norm(P.derivative({x:out.slice(32,35),p:out.slice(36,39),pt:ray.pt},0).x);
            const angle=Math.acos(Math.min(1,P.dot(kDir,sDir)));
            maxSphericalAngle=Math.max(maxSphericalAngle,angle);
            assert(angle<0.003,api+' Kerr a=0 / Schwarzschild escape angle: '+angle+' b='+c.impact);
          }
          tracing.push({impact:c.impact,steps:c.steps,kerrAttempts:out[29],schAttempts:out[41],nullError:out[31],orbitDrift:out[43]});
        }
        if(c.circular){
          assert.equal(out[40],0,api+' circular photon must remain unresolved');
          assert.deepEqual(out.slice(44,47),[0,0,0],api+' unresolved photon must not sample the white sky');
        }
      });
      values.table.forEach((out,i)=>{
        if(!out) return;
        const c=cases[i], expected=c.impact<1.5*Math.sqrt(3)?1:2;
        assert.equal(out[40],expected,api+' table Sch status b='+c.impact+' quality='+c.steps);
        if(expected===2){
          const ray=P.launch(c.x,c.n,0);
          const key=JSON.stringify([0,c.x,c.n,[0,0,0]]);
          if(!referenceCache.has(key)) referenceCache.set(key,P.trace(ray,0));
          const ref=referenceCache.get(key);
          const refDir=P.norm(P.derivative(ref,0).x);
          const sDir=P.norm(P.derivative({x:out.slice(32,35),p:out.slice(36,39),pt:ray.pt},0).x);
          const angle=Math.acos(Math.min(1,Math.max(-1,P.dot(refDir,sDir))));
          maxTableAngle=Math.max(maxTableAngle,angle);
          assert(angle<0.003,api+' table Sch sky angle b='+c.impact+': '+angle);
        }
      });
      assert.equal(unresolved,0,api+' unexpected unresolved Kerr rays');
      const report={api,cases:cases.length,maxRelativeError:maxError,maxInitialHamiltonian:maxH,maxReferenceAngleRad:maxReferenceAngle,
        maxReferenceAnglePx540:maxReferenceAngle*(270*2.35),maxKerrSchwarzschildAngleRad:maxSphericalAngle,
        maxTableSkyAngleRad:maxTableAngle,maxAngularMomentumDrift,maxKerrAttempts,unresolved,tracing};
      reports.push(report);
      console.log(JSON.stringify({...report,tracing:process.env.VERBOSE ? tracing : undefined}));
    }
    if(process.env.REPORT) fs.writeFileSync(process.env.REPORT,JSON.stringify(reports,null,2)+'\n');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
