#!/usr/bin/env node
'use strict';
// Execute the production flux and disk intersection functions on both APIs.
// A uniform emitting medium replaces diskAt only, so the analytic Beer law
// can test geometry independently of spatial texture and temperature changes.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const D = require('./disk-profile');
const Q = require('./disk-quadrature');
const root = path.join(__dirname, '..');
const materialLevels = require('./disk-material').bake().map(lv=>({...lv,data:Array.from(lv.data)}));
const cases = [];
for(const spin of [0, 1e-5, 1e-4, 0.001, 0.01, 0.6, 0.998]){
  for(const R of [D.iscoR(spin) * 1.1, 3.5, 5, 9, 1000]){
    cases.push({ name: 'flux a=' + spin + ' R=' + R, mode: 0, spin, R,
      expected: [D.pageThorneFlux(R, spin), 0, 0, 0] });
  }
}
const paths = [
  { name: 'crossing', y0: 0.4, y1: -0.4, fraction: 0.05 },
  { name: 'reverse crossing', y0: -0.4, y1: 0.4, fraction: 0.05 },
  { name: 'equatorial', y0: 0, y1: 0, fraction: 1 },
  { name: 'parallel inside', y0: 0.01, y1: 0.01, fraction: 1 },
  { name: 'almost parallel', y0: 0, y1: 1e-8, fraction: 1 },
  { name: 'grazing crossing', y0: 1e-8, y1: -1e-8, fraction: 1 },
  { name: 'partial entry', y0: 0.04, y1: 0.01, fraction: 1 / 3 },
  { name: 'parallel outside', y0: 0.03, y1: 0.03, fraction: 0 },
  { name: 'contact only', y0: 0.04, y1: 0.02, fraction: 0 },
  { name: 'thin endpoint', y0: 0.4, y1: -0.4, thin: true },
  { name: 'thin reverse endpoint', y0: -0.4, y1: 0.4, thin: true },
  { name: 'thin coplanar', y0: 0, y1: 0, thin: true, miss: true },
  { name: 'thickness threshold', y0: 0.4, y1: -0.4, thick: 1e-4, fraction: 0.00025 }
];
for(const style of [1, 0]) for(const mode of [1, 2]) for(const p of paths){
  if(mode === 2 && p.thin) continue; // Kerr always uses a finite slab.
  for(const n of [1, 2, 16, 64]){
    const length = p.thin ? (p.miss ? 0 : 0.030) : Math.hypot(0.03, p.y1 - p.y0) * p.fraction;
    const tau = (mode === 1 || style === 0) ? 0.1 * 0.61 * length / 0.030 : 0.1 * 0.555 * length / 0.028;
    const T = Math.exp(-tau);
    cases.push({ name: (style ? 'Cinema ' : 'Physique ') + (mode === 1 ? 'Sch ' : 'Kerr ') + p.name + ' n=' + n,
      mode, style, cam: style ? [0,0,17] : [5,0,0], y0: p.y0, y1: p.y1, thick: p.thin ? 0 : (p.thick ?? 0.020), n,
      expected: [1 - T, 1 - T, 1 - T, T] });
  }
}

for(const style of [0,1])for(const sy of [.1,.3,.7,1]){
  const T=Math.exp(-.1*.61*.04/(sy*.030));
  cases.push({name:'table grey slab '+sy,mode:4,style,metric:0,y0:sy,expected:[1-T,1-T,1-T,T]});
}
// Actual diskAt, same physical point and photon invariants in both metrics.
for(const R of [3.02,4.775,8.5])for(const phase of [0,.7])for(const [E,Lz] of [[1,0],[.7,.5],[1.3,-.4]]){
  const pair=JSON.stringify([R,phase,E,Lz]);
  for(const metric of [0,1])for(const cam of [[0,0,3],[0,0,17]])
    cases.push({name:'local Physique '+pair,mode:3,style:0,metric,cam,R,y0:E,y1:Lz,thick:phase,n:1,doppler:1,pair});
}
const T=require('./thermal-color');
// Exercise the actual authored Cinema material, including the azimuth seam,
// its animation and the spin-zero agreement between the two metrics.
for(const R of [3.2,4.775,7.5])for(const phase of [0,.7,Math.PI-1e-7,-Math.PI+1e-7]){
  for(const metric of [0,1]) cases.push({name:'local Cinema R='+R+' phi='+phase,mode:3,style:1,metric,
    cam:[0,0,17],R,y0:1,y1:.4,thick:phase,n:1,doppler:1,pair:'cinema '+R+' '+phase,texture:true});
}
for(const time of [0,2]) cases.push({name:'animated Cinema '+time,mode:3,style:1,metric:0,
  cam:[0,0,17],R:4.775,y0:1,y1:.4,thick:.7,n:1,doppler:1,time,texture:true});
// The material must cross both phase-reset boundaries continuously, including
// after several minutes. Exercise actual GPU diskAt rather than a CPU copy.
for(const R of [3.2,4.775,7.5])for(const phase of [0,.7])for(const boundary of [6,12,120,600])for(const side of [-1,1]){
  const flowPair=JSON.stringify([R,phase,boundary]);
  cases.push({name:'flow '+flowPair+' '+side,mode:3,style:1,metric:0,cam:[0,0,17],
    R,y0:1,y1:.4,thick:phase,n:1,doppler:1,time:boundary+side*.0001,texture:true,flowPair});
}
for(const R of [3.02,4.775,8.5])for(const [E,Lz] of [[1,0],[.7,.5],[1.3,-.4]]){
  cases.push({name:'thermal Physique R='+R+' E='+E,mode:3,style:0,metric:0,cam:[0,0,17],R,y0:E,y1:Lz,thick:0,n:1,doppler:1,
    expected:T.diskSourceRgb(R,E,Lz,0,true),thermal:true});
}
for(const c of [
  {name:'adaptive full slab',a:[5,0.4,0],b:[5.03,-0.4,0]},
  {name:'adaptive grazing',a:[4,0.015,0],b:[8,0.015,0]},
  {name:'adaptive inner',a:[2.95,0.01,0],b:[3.25,0.01,0]}
]){
  const r=Q.integrateAdaptive(c.a,c.b,1,0,0.020,{noise:false,doppler:true});
  cases.push({name:c.name,mode:5,style:0,metric:0,doppler:1,cam:[0,0,17],
    y0:c.a[1],y1:c.b[1],thick:0.020,n:c.b[0],R:c.a[0],expected:[...r.col,r.T],quad:true});
}

(async () => {
  const server = http.createServer((req, res) => res.end('<!doctype html><title>Disk GPU validation</title>'));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)] });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const textureReference=new Map();
    for(const api of process.env.API ? [process.env.API] : ['webgl2', 'webgpu']){
      let src = fs.readFileSync(path.join(process.env.SHADER_DIR || path.join(root,'shaders'), api === 'webgl2' ? 'glsl/scene.glsl' : 'wgsl/scene.wgsl'), 'utf8');
      const materialEnabled = src.includes('diskMaterial') || src.includes('uDiskMaterial');
      if(api === 'webgl2'){
        src = src.slice(0, src.indexOf('void main(){'));
        src = src.replace('uniform vec4 uPhys;', 'uniform vec4 uPhys;\nuniform vec4 testRay;\nuniform vec2 testModeRadius;');
        src = src.replace('float diskNoise(float r, vec2 xz, float lod){',
          'float diskNoise(float r, vec2 xz, float lod){ if(abs(testModeRadius.x-5.0)<0.25) return 1.0;');
        src = src.replace(/Disk diskAt\([^]*?\n}\n/, m=>m.replace('Disk diskAt(', 'Disk realDiskAt(')+'Disk diskAt(vec3 pos, float E, float Lz){ if(abs(testModeRadius.x-3.0) < 0.25 || abs(testModeRadius.x-5.0) < 0.25) return realDiskAt(pos,E,Lz); return Disk(vec3(1.0), 0.1); }\n');
        src += `
void main(){
  if(testModeRadius.x > 3.5 && testModeRadius.x < 4.5){ vec3 col=vec3(0); float T=1.0; tableApplyHit(col,T,vec3(5,0,0),1.0,0.0,0.0,vec3(sqrt(1.0-testRay.x*testRay.x),-testRay.x,0)); fragColor=vec4(col,T); return; }
  if(abs(testModeRadius.x-5.0) < 0.25){ vec3 col=vec3(0); float T=1.0; hitPlane(col,T,vec3(testModeRadius.y,testRay.x,0.0),vec3(testRay.w,testRay.y,0.0),1.0,0.0,0.0,testRay.z); fragColor=vec4(col,T); return; }
  if(abs(testModeRadius.x-3.0) < 0.25){ Disk d=diskAt(vec3(testModeRadius.y*cos(testRay.z),0.0,testModeRadius.y*sin(testRay.z)),testRay.x,testRay.y); fragColor=vec4(d.emis,d.dens); return; }
  if(testModeRadius.x < 0.5){ fragColor = vec4(ntFlux(testModeRadius.y, iscoR(uPhys.w)), 0, 0, 0); return; }
  vec3 col = vec3(0.0); float T = 1.0;
  vec3 start = vec3(5.0, testRay.x, 0.0), delta = vec3(0.03, testRay.y-testRay.x, 0.0);
  for(int i=0; i<64; i++){
    if(float(i) >= testRay.w) break;
    vec3 a = start + delta*(float(i)/testRay.w), b = start + delta*(float(i+1)/testRay.w);
    // Preserve the requested endpoint exactly. Fused Metal arithmetic can put
    // start + delta*1 a fraction above the plane when the fixture ends at y=0.
    if(float(i+1) >= testRay.w) b.y = testRay.y;
    if(testModeRadius.x < 1.5) hitPlane(col,T,a,b,1.0,0.0,0.0,testRay.z);
    else hitKerrDisk(col,T,a,b,delta,1.0/testRay.w,1.0,0.0,1.0,testRay.z);
  }
  fragColor = vec4(col,T);
}`;
      } else {
        src = src.slice(0, src.indexOf('@fragment fn fs'));
        src = src.replace('fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 {',
          'fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 { if (abs(u.rot1_physx.x-5.0) < 0.25) { return 1.0; }');
        src = src.replace(/fn diskAt\([^]*?\n}\n/, m=>m.replace('fn diskAt(', 'fn realDiskAt(')+'fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f { if(abs(u.rot1_physx.x-3.0) < 0.25 || abs(u.rot1_physx.x-5.0) < 0.25){ return realDiskAt(pos,E,Lz,time,doppler); } return vec4f(1.0,1.0,1.0,0.1); }\n');
        src += `
@group(0) @binding(6) var<storage, read_write> result: vec4f;
@compute @workgroup_size(1) fn test(){
  let ray = u.rot0_sky; let mode = u.rot1_physx.x; let R = u.rot1_physx.y;
  if(mode > 3.5 && mode < 4.5){ result=tableApplyHit(vec3f(0),1.0,vec3f(5,0,0),1.0,0.0,0.0,0.0,0.0,vec3f(sqrt(1.0-ray.x*ray.x),-ray.x,0.0)); return; }
  if(abs(mode-5.0) < 0.25){ result=hitPlane(vec3f(0),1.0,vec3f(R,ray.x,0.0),vec3f(ray.w,ray.y,0.0),1.0,0.0,2.0,u.rot2_physy.w,0.0,ray.z); return; }
  if(abs(mode-3.0) < 0.25){ result=diskAt(vec3f(R*cos(ray.z),0.0,R*sin(ray.z)),ray.x,ray.y,u.res_time_steps.z,u.rot2_physy.w); return; }
  if(mode < 0.5){ result = vec4f(ntFlux(R,iscoR(u.jitter_pad.w)),0,0,0); return; }
  var acc = vec4f(0,0,0,1);
  let start = vec3f(5.0,ray.x,0.0); let delta = vec3f(0.03,ray.y-ray.x,0.0);
  for(var i=0; i<64; i++){
    if(f32(i) >= ray.w){ break; }
    let a = start + delta*(f32(i)/ray.w); var b = start + delta*(f32(i+1)/ray.w);
    if(f32(i+1) >= ray.w){ b.y = ray.y; }
    if(mode < 1.5){ acc = hitPlane(acc.xyz,acc.w,a,b,1.0,0.0,0.0,0.0,0.0,ray.z); }
    else { acc = hitKerrDisk(acc.xyz,acc.w,a,b,delta,1.0/ray.w,1.0,0.0,0.0,0.0,1.0,ray.z); }
  }
  result = acc;
}`;
      }
      const values = await page.evaluate(async ({ api, src, cases, materialLevels, materialEnabled }) => {
        if(api === 'webgl2'){
          const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
          const gl = canvas.getContext('webgl2');
          if(!gl?.getExtension('EXT_color_buffer_float')) throw new Error('float WebGL2 unavailable');
          const compile = (type, code) => {
            const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
            if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
            return s;
          };
          const p = gl.createProgram();
          gl.attachShader(p, compile(gl.VERTEX_SHADER, '#version 300 es\nout vec2 vUv; void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.-1.,0.,1.);}'));
          gl.attachShader(p, compile(gl.FRAGMENT_SHADER, src)); gl.linkProgram(p);
          if(!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
          gl.useProgram(p);
          const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 1, 1);
          const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float framebuffer');
          const loc = name => gl.getUniformLocation(p, name);
          const material = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,material);
          for(const [i,lv] of materialLevels.entries())
            gl.texImage2D(gl.TEXTURE_2D,i,gl.RGBA8,lv.w,lv.h,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(lv.data));
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
          gl.uniform1i(loc('uDiskMaterial'),1);
          gl.uniform3f(loc('uCamPos'), 0, 0, 17); gl.viewport(0, 0, 1, 1);
          const values = cases.map(c => {
            gl.uniform4f(loc('uPhys'), 1, c.doppler||0, c.metric??1, c.spin || 0);
            gl.uniform1f(loc('uLook'),c.style??1);gl.uniform1f(loc('uTime'),c.time??2);
            gl.uniform2f(loc('uRes'),c.texture?1280:0,c.texture?720:0);
            gl.uniform1f(loc('uFocal'),c.texture?2.35:0);
            gl.uniform3fv(loc('uCamPos'),c.cam||[0,0,17]);
            gl.uniform4f(loc('testRay'), c.y0 || 0, c.y1 || 0, c.thick || 0, c.n || 1);
            gl.uniform2f(loc('testModeRadius'), c.mode, c.R || 5);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            const out = new Float32Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, out);
            return Array.from(out);
          });
          if(gl.getError() !== gl.NO_ERROR) throw new Error('WebGL disk readback');
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return values;
        }
        const adapter = await navigator.gpu?.requestAdapter();
        if(!adapter) throw new Error('WebGPU unavailable');
        const device = await adapter.requestDevice();
        try {
          const module = device.createShaderModule({ code: src });
          const info = await module.getCompilationInfo();
          if(info.messages.some(m => m.type === 'error')) throw new Error(info.messages.map(m => m.message).join('\n'));
          const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'test' } });
          const ub = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
          const output = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
          const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const material = device.createTexture({size:[materialLevels[0].w,materialLevels[0].h],format:'rgba8unorm',
            mipLevelCount:materialLevels.length,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
          for(const [i,lv] of materialLevels.entries())
            device.queue.writeTexture({texture:material,mipLevel:i},new Uint8Array(lv.data),{bytesPerRow:lv.w*4},{width:lv.w,height:lv.h});
          const sampler = device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',addressModeU:'repeat',addressModeV:'clamp-to-edge'});
          const entries = [{binding:0,resource:{buffer:ub}},{binding:6,resource:{buffer:output}}];
          if(materialEnabled) entries.push({binding:2,resource:sampler},{binding:7,resource:material.createView()});
          const group = device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries});
          const values = [];
          for(const c of cases){
            const u = new Float32Array(32); u.set(c.cam||[0,0,17],4);u[2]=c.time??2;
            if(c.texture){ u[0]=1280;u[1]=720;u[7]=2.35; }
            u.set([c.y0 || 0, c.y1 || 0, c.thick || 0, c.n || 1], 8);
            u[12] = c.mode; u[13] = c.R || 5; u[19]=c.doppler||0;u[22] = c.metric??1; u[23] = c.spin || 0;u[30]=c.style??1;
            device.queue.writeBuffer(ub, 0, u);
            const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
            pass.setPipeline(pipe); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
            enc.copyBufferToBuffer(output, 0, read, 0, 16); device.queue.submit([enc.finish()]);
            await read.mapAsync(GPUMapMode.READ);
            values.push(Array.from(new Float32Array(read.getMappedRange()))); read.unmap();
          }
          return values;
        } finally { device.destroy(); }
      }, { api, src, cases, materialLevels, materialEnabled });
      let maxError = 0,maxMaterialError=0,maxTextureError=0,maxFlowJump=0;const paired=new Map(),animated=[],flows=new Map();
      for(let i = 0; i < cases.length; i++){
        const c = cases[i];
        if(c.texture){
          values[i].forEach(v=>assert(Number.isFinite(v)&&v>=0,'finite Cinema material '+api));
          const key=c.name+' metric='+c.metric,reference=textureReference.get(key);
          if(reference) values[i].forEach((v,j)=>{
            const err=Math.abs(v-reference[j])/Math.max(1,Math.abs(reference[j]));
            maxTextureError=Math.max(maxTextureError,err);assert(err<.003,'Cinema API material parity '+key+' '+err);
          });
          else textureReference.set(key,values[i]);
          if(c.name.startsWith('animated Cinema ')) animated.push(values[i]);
          if(c.flowPair){
            const previous=flows.get(c.flowPair);
            if(previous)values[i].forEach((v,j)=>{
              const jump=Math.abs(v-previous[j])/Math.max(1,Math.abs(previous[j]));
              maxFlowJump=Math.max(maxFlowJump,jump);
              assert(jump<.005,'continuous Cinema flow '+api+' '+c.flowPair+' '+jump);
            });
            else flows.set(c.flowPair,values[i]);
          }
          if(!c.pair) continue;
        }
        if(c.pair){
          const reference=paired.get(c.pair);if(!reference)paired.set(c.pair,values[i]);
          else values[i].forEach((v,j)=>{const err=Math.abs(v-reference[j])/Math.max(1,Math.abs(reference[j]));maxMaterialError=Math.max(maxMaterialError,err);assert(err<3e-5,api+' local material mismatch '+c.name+' '+err);});
          continue;
        }
        c.expected.forEach((v, j) => {
          const err = Math.abs(values[i][j] - v);
          maxError = Math.max(maxError, err);
          const tolerance = c.quad || c.thermal ? Math.max(1e-5, Math.abs(v) * 1e-3)
            : c.mode === 0 ? Math.max(1e-9, Math.abs(v) * 0.001) : 3e-5;
          assert(err < tolerance, api + ' ' + c.name + ' component ' + j + ': ' + values[i][j] + ' vs ' + v);
        });
      }
      assert(animated.length===2&&animated[0].some((v,j)=>Math.abs(v-animated[1][j])>1e-3),'Cinema material moves with time '+api);
      for(const R of [3.2,4.775,7.5]){
        const a=paired.get('cinema '+R+' '+(Math.PI-1e-7)),b=paired.get('cinema '+R+' '+(-Math.PI+1e-7));
        a.forEach((v,j)=>assert(Math.abs(v-b[j])/Math.max(1,Math.abs(v))<3e-5,'Cinema azimuth wraps '+api));
      }
      console.log(JSON.stringify({ api, diskCases: cases.length, maxAbsoluteError: maxError, materialCases:cases.filter(c=>c.pair).length,maxMaterialRelativeError:maxMaterialError,maxTextureRelativeError:maxTextureError,flowTransitions:flows.size,maxFlowJump }));
    }
  } finally { if(browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
