#!/usr/bin/env node
'use strict';
// Exercise the distributed startup and recovery paths without a GPU or browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('./fixtures');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const urls = html.slice(html.indexOf('const _qs ='), html.indexOf('function qNum('));
const gpu = html.slice(html.indexOf('/* ---------------- WebGPU renderer'), html.indexOf('/* ---------------- UI + main'));
const recovery = html.slice(html.indexOf('function failRendering('), html.indexOf('function resizeRenderer('));
const boot = html.slice(html.lastIndexOf('(async () => {'), html.lastIndexOf('</script>'));

function fixture(selector = '', pstars){
  const initial = new URL('https://example.org/gargantua/index.html?yaw=0.57&expo=0.0625&tag=a&tag=b#view');
  if(pstars !== undefined) initial.searchParams.set('pstars', pstars);
  if(selector) initial.searchParams.set('api', selector);
  const location = {href: initial.href, search: initial.search, replace(url){ redirects.push(url); }};
  const redirects = [], elements = new Map();
  const context = vm.createContext({
    URL, URLSearchParams, location, navigator: {}, renderer: null, renderState: 'loading',
    isSoftwareGPU: false, settings: {}, canvas: {}, menuEl: {}, gearBtn: {},
    history: {replaceState(state, title, url){ location.href = String(url); location.search = new URL(url).search; }},
    $: id => { if(!elements.has(id)) elements.set(id, {style: {}, focus(){}}); return elements.get(id); },
    applyUrlPhysics(){}, clampOrbitDist(){}, wireMenu(){}, saveSettings(){},
    sceneOptions: () => ({kerr: true, style: 'cinema', lensing: true}),
    console: {warn(){}}, hdrMode: () => 0, hdrOn: () => false,
    GPUShaderStage: {VERTEX: 1, FRAGMENT: 2}, WGSL_NOISE: '', WGSL_SHIP: '', WGSL_CABIN: '', WGSL_BLIND: '', WGSL_SNOW: '', WGSL_VS: '', WGSL_SCENE: '', WGSL_ACCUM: '', WGSL_UPSCALE: '', WGSL_FINAL: '',
    WGSL_BRIGHT: '', WGSL_STREAK: '', WGSL_BLOOM_DOWN: '', WGSL_BLOOM_UP: ''
  });
  vm.runInContext(urls + gpu + recovery, context);
  return {context, redirects, elements};
}

(async () => {
  assert.deepEqual(F.selectedAPIs({}), ['webgpu']);
  assert.deepEqual(F.selectedAPIs({API: 'webgpu'}), ['webgpu']);
  assert.throws(() => F.selectedAPIs({API: 'webgl2'}), /only WebGPU.*legacy/);

  for(const [param, mode] of [[undefined, 1], ['0', 0], ['1', 1], ['2', 2]]){
    assert.equal(vm.runInContext('POINT_STARS', fixture('', param).context), mode);
  }

  for(const selector of ['', 'webgpu', 'webgl2']){
    const {context: c, redirects} = fixture(selector);
    await vm.runInContext(boot, c);
    assert.equal(redirects.length, 1);
    const url = new URL(redirects[0]);
    assert.equal(url.pathname, '/gargantua/legacy/');
    assert.equal(url.searchParams.has('api'), false);
    assert.equal(url.searchParams.get('yaw'), '0.57');
    assert.equal(url.searchParams.get('expo'), '0.0625');
    assert.deepEqual(url.searchParams.getAll('tag'), ['a', 'b']);
    assert.equal(url.hash, '#view');
    assert.equal(new URL(c.location.href).searchParams.has('api'), false);
  }

  for(const failure of ['adapter', 'device', 'pipeline']){
    const {context: c, redirects} = fixture('webgpu');
    let destroyed = 0, pipelineCalls = 0;
    const device = {
      lost: new Promise(() => {}), addEventListener(){}, createShaderModule(){ return {}; },
      createBindGroupLayout(){ return {}; }, createPipelineLayout(){ return {}; },
      createComputePipelineAsync: () => Promise.reject(new Error('pipeline')),
      pushErrorScope(){}, createRenderPipelineAsync(){ pipelineCalls++; return Promise.reject(new Error('pipeline')); },
      destroy(){ destroyed++; }
    };
    c.navigator.gpu = {
      requestAdapter: async () => failure === 'adapter' ? null : {
        limits: {maxColorAttachmentBytesPerSample: 64}, info: {isFallbackAdapter: true},
        requestDevice: async () => { if(failure === 'device') throw new Error('device'); return device; }
      }, getPreferredCanvasFormat: () => 'bgra8unorm'
    };
    c.canvas.getContext = kind => { assert.equal(kind, 'webgpu'); return {configure(){}}; };
    await vm.runInContext(boot, c);
    assert.equal(redirects.length, 1, failure + ' redirects at startup');
    assert.equal(new URL(redirects[0]).pathname, '/gargantua/legacy/');
    if(failure === 'pipeline'){
      // The first view's scene, the general one tried in its place, and 7 passes.
      assert.equal(pipelineCalls, 9); assert.equal(destroyed, 1);
      assert.equal(c.isSoftwareGPU, true);
    }
  }

  const {context: c, redirects, elements} = fixture();
  let destroyed = 0;
  c.renderState = 'ready'; c.renderer = {destroy(){ destroyed++; }};
  c.viewUrl = () => new URL('https://example.org/gargantua/?yaw=1.25&pitch=0.33&expo=0.125');
  c.failRendering('device lost');
  assert.equal(redirects.length, 0, 'session loss keeps the recovery screen');
  assert.equal(c.renderState, 'failed'); assert.equal(destroyed, 1);
  assert.equal(elements.get('recovery').hidden, false);
  const fallback = new URL(elements.get('fallback').href);
  assert.equal(fallback.pathname, '/gargantua/legacy/');
  assert.equal(fallback.searchParams.get('yaw'), '1.25');
  assert.equal(fallback.searchParams.get('expo'), '0.125');
  assert.equal(new URL(elements.get('retry').href).pathname, '/gargantua/');
  c.failRendering('duplicate'); assert.equal(destroyed, 1);
  console.log('ok    W: WebGPU-only selection, startup fallback with preserved query, device/pipeline failures, session recovery');
})().catch(e => { console.error(e); process.exitCode = 1; });
