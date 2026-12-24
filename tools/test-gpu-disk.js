#!/usr/bin/env node
'use strict';
const diskSpinConstants = require('./scene-uniforms');
// Execute the production flux and disk intersection functions on WebGPU.
// A uniform emitting medium replaces diskAt only, so the analytic Beer law
// can test geometry independently of spatial texture and temperature changes.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const D = require('./disk-profile'), F = require('./fixtures');
F.selectedAPIs();
const root = path.join(__dirname, '..');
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
// Independent midpoint quadrature of the Gaussian column at R = 5.
function gaussianFraction(y0, y1, thick){
  const height = 5*(0.01 + 0.02*(5 - 3)/(9 - 3));
  const dy = (y1 - y0)/height, z0 = y0/height;
  if(dy === 0) return Math.abs(z0) <= 3 ? 2*thick/height*Math.exp(-0.5*z0*z0)/Math.sqrt(2*Math.PI) : 0;
  const low = Math.max(-3, Math.min(z0,z0+dy)), high = Math.min(3, Math.max(z0,z0+dy));
  if(high <= low) return 0;
  const step = (high-low)/4096;
  let integral = 0;
  for(let i=0;i<4096;i++) integral += Math.exp(-0.5*(low+(i+0.5)*step)**2);
  return 2*thick/height * integral*step/(Math.sqrt(2*Math.PI)*Math.abs(dy));
}
for(const style of [1, 0]) for(const mode of [1, 2]) for(const p of paths){
  if(mode === 2 && p.thin) continue; // Kerr always uses a finite slab.
  for(const n of [1, 2, 16, 64]){
    const thick = p.thin ? 0 : (p.thick ?? 0.020);
    const fraction = style && mode === 2 ? gaussianFraction(p.y0,p.y1,thick) : p.fraction;
    const length = p.thin ? (p.miss ? 0 : 0.030) : Math.hypot(0.03, p.y1 - p.y0) * fraction;
    const tau = (mode === 1 || style === 0) ? 0.1 * 0.61 * length / 0.030 : 0.1 * 0.555 * length / 0.028;
    const T = Math.exp(-tau);
    cases.push({ name: (style ? 'Cinema ' : 'Physique ') + (mode === 1 ? 'Sch ' : 'Kerr ') + p.name + ' n=' + n,
      mode, style, cam: style ? [0,0,17] : [5,0,0], y0: p.y0, y1: p.y1, thick, n,
      expected: [1 - T, 1 - T, 1 - T, T] });
  }
}

// The tables only draw Physique.
for(const sy of [.1,.3,.7,1]){
  const T=Math.exp(-.1*.61*.04/(sy*.030));
  cases.push({name:'table grey slab '+sy,mode:4,style:0,metric:0,y0:sy,expected:[1-T,1-T,1-T,T]});
}
// Actual diskAt, same physical point and photon invariants in both metrics.
for(const R of [3.02,4.775,8.5])for(const phase of [0,.7])for(const [E,Lz] of [[1,0],[.7,.5],[1.3,-.4]]){
  const pair=JSON.stringify([R,phase,E,Lz]);
  for(const metric of [0,1])for(const cam of [[0,0,3],[0,0,17]])
    cases.push({name:'local Physique '+pair,mode:3,style:0,metric,cam,R,y0:E,y1:Lz,thick:phase,n:1,doppler:1,pair});
}

(async () => {
  const server = http.createServer((req, res) => res.end('<!doctype html><title>Disk GPU validation</title>'));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.HEADFUL !== '1', executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS||(!process.env.CHROMIUM_PATH||/headless[_-]shell/.test(process.env.CHROMIUM_PATH)?'--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan':'--ignore-gpu-blocklist --use-angle=gl-egl')).split(' ').filter(Boolean)] });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    for(const api of F.selectedAPIs()){
      let src = fs.readFileSync(path.join(root, 'shaders', 'wgsl/scene.wgsl'), 'utf8');
      src = src.slice(0, src.indexOf('@fragment fn fs'));
      src = src.replace(/fn diskAt\([^]*?\n}\n/, m=>m.replace('fn diskAt(', 'fn realDiskAt(')+'fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f { if(abs(u.rot1_physx.x-3.0) < 0.25){ return realDiskAt(pos,E,Lz,time,doppler); } return vec4f(1.0,1.0,1.0,0.1); }\n');
      src += `
@group(0) @binding(6) var<storage, read_write> result: vec4f;
@compute @workgroup_size(1) fn test(){
  let ray = u.rot0_sky; let mode = u.rot1_physx.x; let R = u.rot1_physx.y;
  if(mode > 3.5){ result=tableApplyHit(vec3f(0),1.0,vec3f(5,0,0),1.0,0.0,0.0,0.0,vec3f(sqrt(1.0-ray.x*ray.x),-ray.x,0.0)); return; }
  if(abs(mode-3.0) < 0.25){ result=diskAt(vec3f(R*cos(ray.z),0.0,R*sin(ray.z)),ray.x,ray.y,2.0,u.rot2_physy.w); return; }
  if(mode < 0.5){ result = vec4f(ntFlux(R,diskIn()),0,0,0); return; }
  var acc = vec4f(0,0,0,1);
  let start = vec3f(5.0,ray.x,0.0); let delta = select(vec3f(0.03,ray.y-ray.x,0.0), vec3f(0.0,ray.y-ray.x,0.03), mode > 1.5 && cinemaLook() > 0.5);
  for(var i=0; i<64; i++){
    if(f32(i) >= ray.w){ break; }
    let a = start + delta*(f32(i)/ray.w); let b = start + delta*(f32(i+1)/ray.w);
    if(mode < 1.5){ acc = hitPlane(acc.xyz,acc.w,a,b,1.0,0.0,0.0,0.0,ray.z); }
    else { acc = hitKerrDisk(acc.xyz,acc.w,a,b,delta,1.0/ray.w,1.0,0.0,0.0,0.0,1.0,ray.z); }
  }
  // Kerr Cinema shades the slab once the ray is done.
  if(runSum.w > 0.0){ acc = slabFlush(acc,1.0); }
  if(runCount > 0){ acc = slabShade(acc,1.0,0.0,0.0,0.0); }
  result = acc;
}`;
      const values = await page.evaluate(async ({ api, src, cases }) => {
        const adapter = await navigator.gpu?.requestAdapter();
        if(!adapter) throw new Error('WebGPU unavailable');
        const device = await adapter.requestDevice();
        try {
          const module = device.createShaderModule({ code: src });
          const info = await module.getCompilationInfo();
          if(info.messages.some(m => m.type === 'error')) throw new Error(info.messages.map(m => m.message).join('\n'));
          const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'test' } });
          const ub = device.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
          const output = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
          const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const group = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: ub } }, { binding: 6, resource: { buffer: output } },
            { binding: 2, resource: device.createSampler() },
            { binding: 8, resource: device.createTexture({size:[1,1,1],dimension:'3d',format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING}).createView() },
            { binding: 9, resource: device.createTexture({size:[1,1,1],dimension:'3d',format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING}).createView() },
            { binding: 10, resource: device.createTexture({size:[1,1,1],dimension:'3d',format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING}).createView() }
          ] });
          const values = [];
          for(const c of cases){
            const u = new Float32Array(44); u.set(c.cam||[0,0,17],4);u[2]=2;
            u.set([c.y0 || 0, c.y1 || 0, c.thick || 0, c.n || 1], 8);
            u[12] = c.mode; u[13] = c.R || 5; u[19]=c.doppler||0;u[22] = c.metric??1; u[23] = c.spin || 0;u[30]=c.style??1;
            u.set(c.diskSpin, 40);
            device.queue.writeBuffer(ub, 0, u);
            const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
            pass.setPipeline(pipe); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
            enc.copyBufferToBuffer(output, 0, read, 0, 16); device.queue.submit([enc.finish()]);
            await read.mapAsync(GPUMapMode.READ);
            values.push(Array.from(new Float32Array(read.getMappedRange()))); read.unmap();
          }
          return values;
        } finally { device.destroy(); }
      }, { api, src, cases: cases.map(c => ({...c, diskSpin:diskSpinConstants(Math.fround(c.spin || 0))})) });
      let maxError = 0,maxMaterialError=0;const paired=new Map();
      for(let i = 0; i < cases.length; i++){
        const c = cases[i];
        if(c.pair){
          const reference=paired.get(c.pair);if(!reference)paired.set(c.pair,values[i]);
          else values[i].forEach((v,j)=>{const err=Math.abs(v-reference[j])/Math.max(1,Math.abs(reference[j]));maxMaterialError=Math.max(maxMaterialError,err);assert(err<3e-5,api+' local material mismatch '+c.name+' '+err);});
          continue;
        }
        c.expected.forEach((v, j) => {
          const err = Math.abs(values[i][j] - v);
          maxError = Math.max(maxError, err);
          const tolerance = c.mode === 0 ? Math.max(1e-9, Math.abs(v) * 0.001) : 3e-5;
          assert(err < tolerance, api + ' ' + c.name + ' component ' + j + ': ' + values[i][j] + ' vs ' + v);
        });
      }
      console.log(JSON.stringify({ api, diskCases: cases.length, maxAbsoluteError: maxError, materialCases:cases.filter(c=>c.pair).length,maxMaterialRelativeError:maxMaterialError }));
    }
  } finally { if(browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
