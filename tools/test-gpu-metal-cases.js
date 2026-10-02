#!/usr/bin/env node
'use strict';
// Measure the two Metal WebGPU misses published in M3. Thresholds stay frozen.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const P = require('./physics-reference');
const F = require('./fixtures');
const H = require('./browser-harness');
const R = require('./trace-runner');
const cases = require('./fixtures/kerr-diagnostic.json').cases;
const root = path.join(__dirname, '..');
const ANGLE = 0.003;
const CRITICAL_B = 1.5 * Math.sqrt(3);

function impactCases() {
  const out = [];
  for (const impact of [2.597, 2.599, 2.62]) {
    for (const steps of [80, 130, 260]) {
      const alpha = Math.asin(impact * Math.sqrt(1 - 1 / 17) / 17);
      out.push({
        name: 'b=' + impact + ' steps=' + steps,
        spin: 0, x: [0, 0, 17], beta: [0, 0, 0],
        n: [Math.sin(alpha), 0, -Math.cos(alpha)],
        impact, steps,
        expectCapture: impact < CRITICAL_B
      });
    }
  }
  return out;
}

function escapeAngle(out, ray) {
  const ref = P.trace(ray, 0);
  if (ref.status !== 2) return { refStatus: ref.status, angle: null };
  const actualDir = P.norm(P.derivative({ x: out.slice(0, 3), p: out.slice(4, 7), pt: ray.pt }, 0).x);
  const refDir = P.norm(P.derivative(ref, 0).x);
  return { refStatus: ref.status, angle: Math.acos(Math.min(1, P.dot(refDir, actualDir))) };
}

async function physicsOnPage(page, api, rows) {
  const src = fs.readFileSync(path.join(root, 'shaders', api === 'webgl2' ? 'glsl/scene.glsl' : 'wgsl/scene.wgsl'), 'utf8');
  return page.evaluate(async ({ api, src, rows }) => {
    if (api === 'webgl2') {
      const canvas = document.createElement('canvas'); canvas.width = 3; canvas.height = 1;
      const gl = canvas.getContext('webgl2');
      if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('float WebGL2 unavailable');
      const compile = (type, code) => {
        const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, '#version 300 es\nout vec2 vUv; void main(){ vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=q;gl_Position=vec4(q*2.-1.,0.,1.);}'));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, src.slice(0, src.indexOf('void main(){')) + `
uniform vec3 testDirection;
void main(){
 vec4 photon=launchPhoton(testDirection);
 TraceResult ray=traceKerrSky(uCamPos,photon,0.0,false);
 int mode=int(gl_FragCoord.x);
 fragColor=mode==0?vec4(ray.x,0):mode==1?vec4(ray.p,0):ray.stats;
}`));
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      gl.useProgram(p);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 3, 1, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const loc = name => gl.getUniformLocation(p, name);
      const sky = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sky);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(loc('uSky'), 0);
      const dummy = () => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 2, 2, 0, gl.RGBA, gl.FLOAT, new Float32Array(16));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      };
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, dummy()); if (loc('uDefl')) gl.uniform1i(loc('uDefl'), 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, dummy()); if (loc('uApsis')) gl.uniform1i(loc('uApsis'), 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dummy()); if (loc('uInv')) gl.uniform1i(loc('uInv'), 3);
      if (loc('uTable')) gl.uniform1f(loc('uTable'), 0);
      gl.uniform1f(loc('uSkyGain'), 1); gl.uniform2f(loc('uRes'), 640, 360); gl.uniform1f(loc('uFocal'), 2.35);
      gl.uniformMatrix3fv(loc('uCamRot'), false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
      gl.viewport(0, 0, 3, 1);
      const values = rows.map(c => {
        gl.uniform3fv(loc('uCamPos'), c.x); gl.uniform3fv(loc('testDirection'), c.n);
        gl.uniform4fv(loc('uBeta'), [...c.beta, 0]); gl.uniform4f(loc('uPhys'), 1, 1, 1, c.spin);
        gl.uniform1f(loc('uSteps'), c.steps);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const out = new Float32Array(12); gl.readPixels(0, 0, 3, 1, gl.RGBA, gl.FLOAT, out);
        return Array.from(out);
      });
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL metal-case readback');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return { hardware: 'webgl2', layout: 'gl-3', values };
    }
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU unavailable');
    const info = adapter.info || {};
    const device = await adapter.requestDevice();
    const shader = device.createShaderModule({
      code: src.slice(0, src.indexOf('@fragment fn fs')) + `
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
}`
    });
    const compilation = await shader.getCompilationInfo();
    if (compilation.messages.some(m => m.type === 'error')) throw new Error(compilation.messages.map(m => m.message).join('\n'));
    const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: shader, entryPoint: 'test' } });
    const ub = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const out = device.createBuffer({ size: 192, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const read = device.createBuffer({ size: 192, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const sky = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: sky }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
    const tableTex = (w, h, data) => {
      const t = device.createTexture({ size: [w, h], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      const bpr = Math.max(256, Math.ceil(w * 16 / 256) * 256);
      const padded = new Float32Array((bpr / 4) * h);
      const src = new Float32Array(data);
      for (let y = 0; y < h; y++) padded.set(src.subarray(y * w * 4, (y + 1) * w * 4), y * (bpr / 4));
      device.queue.writeTexture({ texture: t }, padded, { bytesPerRow: bpr }, { width: w, height: h });
      return t;
    };
    const dummy = tableTex(2, 2, new Float32Array(16));
    const samp = device.createSampler();
    const group = device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: ub } },
        { binding: 1, resource: sky.createView() },
        { binding: 2, resource: samp },
        { binding: 3, resource: dummy.createView() },
        { binding: 4, resource: dummy.createView() },
        { binding: 5, resource: dummy.createView() },
        { binding: 6, resource: { buffer: out } },
        { binding: 7, resource: sky.createView() }
      ]
    });
    const values = [];
    for (const c of rows) {
      const data = new Float32Array(32);
      data[0] = 640; data[1] = 360; data[3] = c.steps;
      data.set(c.x, 4); data[7] = 2.35; data.set(c.n, 8); data[11] = 1;
      data[22] = 1; data[23] = c.spin; data.set(c.beta, 24);
      device.queue.writeBuffer(ub, 0, data);
      const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
      pass.setPipeline(pipe); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
      enc.copyBufferToBuffer(out, 0, read, 0, 192); device.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      values.push(Array.from(new Float32Array(read.getMappedRange())));
      read.unmap();
    }
    device.destroy();
    return {
      hardware: [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' / '),
      layout: 'physics-12',
      values
    };
  }, { api, src, rows });
}

(async () => {
  const rows = impactCases();
  const report = {
    id: 'M3-metal-cases',
    criticalB: CRITICAL_B,
    angleThreshold: ANGLE,
    thresholdsUnchanged: true,
    physics: [],
    lastStep: [],
    display: { resolution: '1920x1080', hdrReported: false }
  };
  const server = http.createServer((req, res) => res.end('<!doctype html><title>M3 metal cases</title>'));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--enable-unsafe-webgpu']
    });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    for (const api of process.env.API ? [process.env.API] : ['webgl2', 'webgpu']) {
      const raw = await physicsOnPage(page, api, rows);
      const measured = rows.map((c, i) => {
        const out = raw.values[i];
        const gpuX = raw.layout === 'physics-12' || out.length >= 48 ? out.slice(20, 23) : out.slice(0, 3);
        const gpuP = raw.layout === 'physics-12' || out.length >= 48 ? out.slice(24, 27) : out.slice(4, 7);
        const status = raw.layout === 'physics-12' || out.length >= 48 ? out[28] : out[8];
        const packed = [...gpuX, 0, ...gpuP, 0];
        const ray = P.launch(c.x, c.n, 0, c.beta);
        const esc = escapeAngle(packed, ray);
        const over = esc.angle != null && esc.angle >= ANGLE;
        const classOk = status === (c.expectCapture ? 1 : 2);
        if (api === 'webgl2') {
          if (esc.angle != null) assert(esc.angle < ANGLE, 'WebGL2 must stay under 0.003 rad: ' + c.name + ' ' + esc.angle);
          assert.equal(status, c.expectCapture ? 1 : 2, api + ' classification ' + c.name);
        }
        return {
          name: c.name, api, status, expectCapture: c.expectCapture, classOk,
          angle: esc.angle, overThreshold: over, hardware: raw.hardware
        };
      });
      report.physics.push(...measured);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  const o = F.options('stats');
  const run = await H.start(o);
  try {
    const page = await run.browser.newPage();
    await page.goto(run.url + '/diagnostic');
    for (const api of o.apis) {
      for (const name of ['high-spin-deep-plunge', 'near-budget-boundary', 'far-critical-escape']) {
        const c = cases.find(x => x.name === name);
        const view = F.catalog.find(v => v.name === c.view);
        const tracedFull = await R.trace(page, o, api, view, [c], { budget: 1024 });
        const full = tracedFull.records[0];
        const budget = full.accepted + full.rejected;
        const tracedExact = await R.trace(page, o, api, view, [c], { budget });
        const exact = tracedExact.records[0];
        report.lastStep.push({
          name, api, budget,
          fullStatus: full.status, exactStatus: exact.status,
          fullAttempts: full.accepted + full.rejected, exactAttempts: exact.attempts,
          match: exact.status === full.status,
          hardware: tracedFull.hardware
        });
      }
    }
  } finally { await run.close(); }

  const physicsMiss = report.physics.filter(r => r.overThreshold || !r.classOk);
  const lastStepMiss = report.lastStep.filter(r => !r.match);
  report.summary = {
    physicsOverThreshold: report.physics.filter(r => r.overThreshold).map(r => r.api + ' ' + r.name + ' ' + r.angle),
    physicsClassMiss: report.physics.filter(r => !r.classOk).map(r => r.api + ' ' + r.name + ' status=' + r.status),
    lastStepMismatch: lastStepMiss.map(r => r.api + ' ' + r.name + ' exact=' + r.exactStatus + ' full=' + r.fullStatus)
  };
  const out = path.join(root, 'docs', 'validation', 'm3-metal-cases.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({
    ok: true,
    physicsMiss: physicsMiss.map(r => r.api + ' ' + r.name + ' status=' + r.status + ' angle=' + r.angle),
    lastStepMiss: report.summary.lastStepMismatch
  }, null, 2));
  const glPhysics = report.physics.filter(r => r.api === 'webgl2' && (!r.classOk || r.overThreshold));
  if (glPhysics.length) {
    console.error('WebGL2 physics miss', glPhysics);
    process.exitCode = 1;
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
