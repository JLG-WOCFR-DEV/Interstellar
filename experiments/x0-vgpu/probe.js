#!/usr/bin/env node
// X0: run production scene.wgsl disk helpers on Node/Dawn. Not part of the shipped page.
// Dawn forbids two native instances in one process (SIGSEGV); each backend runs as a child.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const D = require('../../tools/disk-profile.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const self = fileURLToPath(import.meta.url);
const mode = process.argv[2] || 'all';

const FLUX_TOL = (v) => Math.max(1e-9, Math.abs(v) * 0.001);
const SLAB_TOL = 3e-5;

function productionComputeShader() {
  let src = fs.readFileSync(path.join(root, 'shaders', 'wgsl', 'scene.wgsl'), 'utf8');
  src = src.slice(0, src.indexOf('@fragment fn fs'));
  src = src.replace('fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 {',
    'fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 { if (abs(u.rot1_physx.x-5.0) < 0.25) { return 1.0; }');
  src = src.replace(/fn diskAt\([^]*?\n}\n/, m => m.replace('fn diskAt(', 'fn realDiskAt(')
    + 'fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f { if(abs(u.rot1_physx.x-3.0) < 0.25 || abs(u.rot1_physx.x-5.0) < 0.25){ return realDiskAt(pos,E,Lz,time,doppler); } return vec4f(1.0,1.0,1.0,0.1); }\n');
  src += `
@group(0) @binding(6) var<storage, read_write> result: vec4f;
@compute @workgroup_size(1) fn test(){
  let ray = u.rot0_sky; let mode = u.rot1_physx.x; let R = u.rot1_physx.y;
  if(mode > 3.5 && mode < 4.5){ result=tableApplyHit(vec3f(0),1.0,vec3f(5,0,0),1.0,0.0,0.0,0.0,0.0,vec3f(sqrt(1.0-ray.x*ray.x),-ray.x,0.0)); return; }
  if(abs(mode-5.0) < 0.25){ result=hitPlane(vec3f(0),1.0,vec3f(R,ray.x,0.0),vec3f(ray.w,ray.y,0.0),1.0,0.0,2.0,u.rot2_physy.w,0.0,ray.z); return; }
  if(abs(mode-3.0) < 0.25){ result=diskAt(vec3f(R*cos(ray.z),0.0,R*sin(ray.z)),ray.x,ray.y,2.0,u.rot2_physy.w); return; }
  if(mode < 0.5){ result = vec4f(ntFlux(R,iscoR(u.jitter_pad.w)),0,0,0); return; }
  var acc = vec4f(0,0,0,1);
  let start = vec3f(5.0,ray.x,0.0); let delta = vec3f(0.03,ray.y-ray.x,0.0);
  for(var i=0; i<64; i++){
    if(f32(i) >= ray.w){ break; }
    let a = start + delta*(f32(i)/ray.w); let b = start + delta*(f32(i+1)/ray.w);
    if(mode < 1.5){ acc = hitPlane(acc.xyz,acc.w,a,b,1.0,0.0,0.0,0.0,0.0,ray.z); }
    else { acc = hitKerrDisk(acc.xyz,acc.w,a,b,delta,1.0/ray.w,1.0,0.0,0.0,0.0,1.0,ray.z); }
  }
  result = acc;
}`;
  return src;
}

function cinemaSchTau(y0, y1, fraction) {
  const length = Math.hypot(0.03, y1 - y0) * fraction;
  return 0.1 * 0.61 * length / 0.030;
}

function x0Cases() {
  const high = 0.998;
  const crossingT = Math.exp(-cinemaSchTau(0.4, -0.4, 0.05));
  return [
    { name: 'flux spin-0 R=5', mode: 0, spin: 0, R: 5, expected: [D.pageThorneFlux(5, 0), 0, 0, 0] },
    { name: 'flux high-spin ISCO*1.1', mode: 0, spin: high, R: D.iscoR(high) * 1.1,
      expected: [D.pageThorneFlux(D.iscoR(high) * 1.1, high), 0, 0, 0] },
    { name: 'flux a=0.6 R=5', mode: 0, spin: 0.6, R: 5, expected: [D.pageThorneFlux(5, 0.6), 0, 0, 0] },
    { name: 'Cinema Sch parallel outside n=16', mode: 1, style: 1, y0: 0.03, y1: 0.03, thick: 0.020, n: 16,
      expected: [0, 0, 0, 1] },
    { name: 'Cinema Sch crossing n=16', mode: 1, style: 1, y0: 0.4, y1: -0.4, thick: 0.020, n: 16,
      expected: [1 - crossingT, 1 - crossingT, 1 - crossingT, crossingT] }
  ];
}

function packUniform(c) {
  const u = new Float32Array(32);
  u.set(c.cam || [0, 0, 17], 4);
  u[2] = 2;
  u.set([c.y0 || 0, c.y1 || 0, c.thick || 0, c.n || 1], 8);
  u[12] = c.mode;
  u[13] = c.R || 5;
  u[19] = c.doppler || 0;
  u[22] = c.metric ?? 1;
  u[23] = c.spin || 0;
  u[30] = c.style ?? 1;
  return u;
}

function checkCases(label, cases, values) {
  let maxError = 0;
  const rows = [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const got = values[i];
    const tols = c.expected.map((v) => (c.mode === 0 ? FLUX_TOL(v) : SLAB_TOL));
    const errs = c.expected.map((v, j) => Math.abs(got[j] - v));
    maxError = Math.max(maxError, ...errs);
    const ok = errs.every((e, j) => e < tols[j]);
    rows.push({ name: c.name, ok, got, expected: c.expected, err: errs });
    if (!ok) throw new Error(`${label} ${c.name}: got ${got} vs ${c.expected} err ${errs}`);
  }
  return { maxError, rows };
}

function adapterRecord(info, extra) {
  const i = info || {};
  return {
    vendor: i.vendor || '',
    architecture: i.architecture || '',
    device: i.device || '',
    description: i.description || '',
    adapterType: i.adapterType || '',
    isFallbackAdapter: extra?.isFallbackAdapter ?? null,
    software: /llvmpipe|lavapipe|swiftshader|cpu/i.test(`${i.description} ${i.adapterType} ${i.device}`)
  };
}

async function runOnDevice(device, src, cases) {
  const module = device.createShaderModule({ code: src });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === 'error');
  if (errors.length) throw new Error(errors.map((m) => m.message).join('\n'));
  const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'test' } });
  const ub = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const output = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  // The current shader references material bindings even though these five
  // flux/slab cases do not sample them. Auto layout still requires both.
  const material = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const group = device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ub } },
      { binding: 6, resource: { buffer: output } },
      { binding: 2, resource: sampler },
      { binding: 7, resource: material.createView() }
    ]
  });
  const values = [];
  for (const c of cases) {
    device.queue.writeBuffer(ub, 0, packUniform(c));
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(output, 0, read, 0, 16);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    values.push(Array.from(new Float32Array(read.getMappedRange())));
    read.unmap();
  }
  return values;
}

async function modeDawn() {
  const { create, globals } = await import('webgpu');
  Object.assign(globalThis, globals);
  const cases = x0Cases();
  const src = productionComputeShader();
  const t0 = performance.now();
  const gpu = create([]);
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('Dawn requestAdapter returned null');
  const device = await adapter.requestDevice();
  const initMs = performance.now() - t0;
  const adapterInfo = adapterRecord(adapter.info, { isFallbackAdapter: adapter.isFallbackAdapter });
  if (adapterInfo.software) throw new Error('Dawn fell back to a software adapter');
  const tCold = performance.now();
  const values = await runOnDevice(device, src, cases);
  const coldMs = performance.now() - tCold;
  const tHot = performance.now();
  await runOnDevice(device, src, cases);
  const hotMs = performance.now() - tHot;
  const check = checkCases('dawn', cases, values);
  device.destroy();
  return { initMs, coldMs, hotMs, adapter: adapterInfo, check };
}

async function modeVgpu() {
  const { init, compute } = await import('vgpu/node');
  const { prepareShader } = await import('@vgpu/wgsl/prepare');
  const cases = x0Cases();
  const src = productionComputeShader();
  const t0 = performance.now();
  const gpu = await init({ adapter: 'hardware', label: 'x0-vgpu' });
  const initMs = performance.now() - t0;
  try {
    const adapter = adapterRecord(gpu.device.adapterInfo);
    if (adapter.software || gpu.adapter?.type === 'cpu') throw new Error('vgpu/node used a software adapter');
    const tRaw = performance.now();
    const values = await runOnDevice(gpu.gpu, src, cases);
    const rawDeviceMs = performance.now() - tRaw;
    const check = checkCases('vgpu-raw-device', cases, values);
    let overlay;
    let program;
    const tOv = performance.now();
    try {
      program = compute(gpu, prepareShader(src, 'x0-disk.wgsl'), { entry: 'test' });
      await program.compile();
      overlay = {
        ok: false,
        compiled: true,
        reason: 'compute() compiled the production module; this probe still uses raw-device bindings and readback',
        ms: performance.now() - tOv
      };
    } catch (e) {
      overlay = { ok: false, compiled: false, reason: String(e && e.message || e), ms: performance.now() - tOv };
    } finally {
      program?.dispose();
    }
    return { initMs, rawDeviceMs, adapter, described: gpu.adapter, check, overlay };
  } finally {
    gpu.dispose();
  }
}

async function modeChromium() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    return { skipped: true, reason: 'playwright not installed (run npm ci at the repository root)' };
  }
  const cases = x0Cases();
  const src = productionComputeShader();
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  const server = http.createServer((req, res) => res.end('<!doctype html><title>X0</title>'));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const cold0 = performance.now();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)]
    });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const launchMs = performance.now() - cold0;
    const run = () => page.evaluate(async ({ src, cases }) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error('WebGPU unavailable');
      const info = adapter.info || {};
      const device = await adapter.requestDevice();
      const module = device.createShaderModule({ code: src });
      const comp = await module.getCompilationInfo();
      if (comp.messages.some((m) => m.type === 'error')) throw new Error(comp.messages.map((m) => m.message).join('\n'));
      const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'test' } });
      const ub = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const output = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const material = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
      const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      const group = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: ub } },
          { binding: 6, resource: { buffer: output } },
          { binding: 2, resource: sampler },
          { binding: 7, resource: material.createView() }
        ]
      });
      const values = [];
      for (const c of cases) {
        const u = new Float32Array(32);
        u.set(c.cam || [0, 0, 17], 4); u[2] = 2;
        u.set([c.y0 || 0, c.y1 || 0, c.thick || 0, c.n || 1], 8);
        u[12] = c.mode; u[13] = c.R || 5; u[19] = c.doppler || 0; u[22] = c.metric ?? 1; u[23] = c.spin || 0; u[30] = c.style ?? 1;
        device.queue.writeBuffer(ub, 0, u);
        const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
        pass.setPipeline(pipe); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
        enc.copyBufferToBuffer(output, 0, read, 0, 16); device.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        values.push(Array.from(new Float32Array(read.getMappedRange()))); read.unmap();
      }
      device.destroy();
      return {
        values,
        adapter: {
          vendor: info.vendor, architecture: info.architecture, device: info.device,
          description: info.description, isFallbackAdapter: adapter.isFallbackAdapter
        }
      };
    }, { src, cases });
    const hot0 = performance.now();
    const first = await run();
    const firstMs = performance.now() - hot0;
    const hot1 = performance.now();
    const second = await run();
    const hotMs = performance.now() - hot1;
    checkCases('chromium', cases, first.values);
    checkCases('chromium-hot', cases, second.values);
    return { launchMs, firstMs, hotMs, adapter: first.adapter, check: checkCases('chromium', cases, first.values) };
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

function spawnMode(name) {
  const child = spawnSync(process.execPath, [self, name], {
    encoding: 'utf8',
    env: process.env,
    cwd: here,
    maxBuffer: 8 * 1024 * 1024
  });
  if (child.status !== 0) {
    throw new Error(`${name} child failed (${child.status}): ${child.stderr || child.stdout}`);
  }
  return JSON.parse(child.stdout);
}

function decide(r) {
  const overlayUseful = r.vgpu?.overlay?.ok === true;
  const reduction = r.timing?.reductionPctCold;
  const nativeOk = r.dawn?.adapter?.vendor === 'apple' && !r.dawn?.adapter?.software;
  const matches = r.dawn?.check && r.vgpu?.check;
  let keep = 'abandon';
  let why = 'Dawn/node (package webgpu) runs the production WGSL on this Mac; vgpu is only a bootstrap around that device and adds unused dependencies (MCP, reflection). The overlay did not replace the existing bind-group readback. Playwright remains required for WebGL2 and the full page. Retain neither vgpu nor a second Dawn test stack.';
  if (!matches || !nativeOk) {
    why = 'The Node path did not meet the disk thresholds or did not identify a hardware adapter.';
  } else if (overlayUseful && reduction != null && reduction >= 25) {
    keep = 'keep-tests';
    why = 'vgpu overlay plus a ≥25% cold wall-time cut would justify keeping it for Node tests.';
  }
  return { keep, why, overlayUseful, reductionPctCold: reduction ?? null };
}

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

if (mode === 'dawn') emit(await modeDawn());
else if (mode === 'vgpu') emit(await modeVgpu());
else if (mode === 'chromium') emit(await modeChromium());
else {
  const report = {
    id: 'X0',
    package: 'vgpu@' + JSON.parse(fs.readFileSync(path.join(here, 'node_modules', 'vgpu', 'package.json'), 'utf8')).version,
    studiedCommit: '993d6db71aa8261705fd18a90fa2ab2ba99f0c51',
    platform: `${process.platform}/${process.arch}`,
    node: process.version,
    mockUsed: false,
    cases: x0Cases().map((c) => c.name),
    historicalSetupAttempts: [
      { n: 1, what: 'npm install vgpu@0.4.0 --omit=peer', result: 'packages installed; adapter-node/webgpu postinstall scripts blocked by npm allowScripts' },
      { n: 2, what: 'stock webgpu@0.4.0 darwin-universal.dawn.node + vgpu/node init({adapter:"hardware"})', result: 'hardware Metal 3 adapter; vgpu prebuild is Linux arm64 only' }
    ]
  };
  try {
    report.dawn = spawnMode('dawn');
    report.vgpu = spawnMode('vgpu');
    report.chromium = spawnMode('chromium');
    if (!report.chromium.skipped) {
      const nodeCold = report.dawn.initMs + report.dawn.coldMs;
      const nodeWarm = report.vgpu.initMs + report.vgpu.rawDeviceMs;
      const chromeTotal = report.chromium.launchMs + report.chromium.firstMs;
      report.timing = {
        nodeColdInitPlusFive: nodeCold,
        nodeWarmVgpuInitPlusFive: nodeWarm,
        chromiumLaunchPlusFive: chromeTotal,
        reductionPctCold: chromeTotal > 0 ? 100 * (1 - nodeCold / chromeTotal) : null,
        reductionPctWarm: chromeTotal > 0 ? 100 * (1 - nodeWarm / chromeTotal) : null,
        nodeHotFive: report.dawn.hotMs,
        chromiumHotFive: report.chromium.hotMs
      };
    }
    report.decision = decide(report);
    fs.writeFileSync(path.join(root, 'docs', 'validation', 'x0.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({
      ok: true,
      dawn: report.dawn.adapter,
      vgpu: report.vgpu.described,
      maxError: report.vgpu.check.maxError,
      timing: report.timing,
      chromium: report.chromium.skipped ? report.chromium : report.chromium.adapter,
      decision: report.decision.keep
    }, null, 2));
  } catch (e) {
    report.error = String(e && e.stack || e);
    fs.writeFileSync(path.join(root, 'docs', 'validation', 'x0.json'), JSON.stringify(report, null, 2) + '\n');
    console.error(e);
    process.exitCode = 1;
  }
}
