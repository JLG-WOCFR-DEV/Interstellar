#!/usr/bin/env node
'use strict';
// M3: identify the WebGPU adapter. SwiftShader/lavapipe/isFallbackAdapter do not close hardware.
const os = require('node:os');
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

function classify(info, glRenderer){
  const blob = [info.vendor, info.architecture, info.device, info.description, glRenderer]
    .filter(Boolean).join(' ').toLowerCase();
  if(/swiftshader|llvmpipe|lavapipe|software rasterizer/.test(blob)) return 'software';
  if(info.isFallbackAdapter === true) return 'fallback';
  if(!blob.trim() && info.isFallbackAdapter !== false) return 'unknown';
  return 'hardware-candidate';
}

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = F.integer(process.env.WIDTH, 640, 'WIDTH', 160, 3840);
  o.height = F.integer(process.env.HEIGHT, 360, 'HEIGHT', 90, 2160);
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const run = await H.start(o);
  const report = {
    schema: 'interstellar-m3-1',
    lot: 'M3',
    measuredAt: new Date().toISOString(),
    os: [os.type(), os.release(), os.arch()].join(' '),
    browser: run.metadata.browser,
    args: run.metadata.args,
    viewport: [o.width, o.height],
    quality: o.quality,
    gpuArgsCopied: !!process.env.GPU_ARGS,
    adapter: null,
    features: [],
    limits: null,
    webgl2: null,
    class: null,
    smoke: []
  };
  try {
    const context = await run.browser.newContext({
      viewport: { width: o.width, height: o.height }, deviceScaleFactor: 1
    });
    const page = await H.openApp(run, o, 'webgpu', false, o.table, context);
    const ident = await page.evaluate(async () => {
      const adapter = window.testAdapter || await navigator.gpu?.requestAdapter();
      const info = adapter?.info ? {
        vendor: adapter.info.vendor || '',
        architecture: adapter.info.architecture || '',
        device: adapter.info.device || '',
        description: adapter.info.description || '',
        subgroupMinSize: adapter.info.subgroupMinSize ?? null,
        subgroupMaxSize: adapter.info.subgroupMaxSize ?? null,
        isFallbackAdapter: adapter.info.isFallbackAdapter
      } : null;
      const features = adapter ? [...adapter.features].sort() : [];
      const limits = adapter ? {
        maxTextureDimension2D: adapter.limits.maxTextureDimension2D,
        maxBufferSize: adapter.limits.maxBufferSize,
        maxComputeWorkgroupSizeX: adapter.limits.maxComputeWorkgroupSizeX
      } : null;
      const c2 = document.createElement('canvas');
      const gl = c2.getContext('webgl2');
      let webgl2 = null;
      if(gl){
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        webgl2 = {
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)
        };
      }
      return {
        api: renderer.api,
        preferredFormat: navigator.gpu?.getPreferredCanvasFormat?.() || null,
        info, features, limits, webgl2,
        software: pageHardwareHint(info, webgl2)
      };
      function pageHardwareHint(info, webgl2){
        const blob = [info?.vendor, info?.architecture, info?.device, info?.description, webgl2?.renderer]
          .filter(Boolean).join(' ');
        return /swiftshader|llvmpipe|lavapipe|software/i.test(blob);
      }
    });
    report.adapter = ident.info;
    report.features = ident.features;
    report.limits = ident.limits;
    report.webgl2 = ident.webgl2;
    report.preferredFormat = ident.preferredFormat;
    report.class = classify(ident.info || {}, ident.webgl2?.renderer || '');
    assert.equal(ident.api.toLowerCase().includes('webgpu'), true, 'requested WebGPU');
    assert.equal(ident.software, false, 'software adapter must not close M3');

    if(process.env.M3_SMOKE !== '0'){
    for(const view of o.views){
      await page.evaluate(({ v, steps }) => {
        Object.assign(settings, v, { cam: 'orbit', speed: 0, sky: v.skyGain, hdrMode: v.hdr });
        yaw = v.yaw; pitch = v.pitch; dist = v.dist; vyaw = vpitch = 0;
        diskTime = v.time; autoQuality = false; _steps = steps;
        applySettings(); resetAccum();
      }, { v: view, steps: o.steps });
      await page.waitForFunction(() => sampleCount >= 18, null, { timeout: 90000 });
      const row = await page.evaluate(v => ({
        name: v, samples: sampleCount, lost: renderer.contextLost(),
        sceneSize: renderer.sceneSize, canvas: [canvas.width, canvas.height]
      }), view.name);
      assert.equal(row.lost, false, view.name + ' context lost');
      report.smoke.push(row);
    }

    await page.evaluate(() => setCameraMode('cinematic'));
    await page.waitForFunction(() => yaw > cinematicYaw0 + 0.03, null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => renderer.contextLost()), false, 'cinematic lost');
    await page.locator('#c').dispatchEvent('wheel', { deltaY: 1 });
    assert.equal(await page.evaluate(() => settings.cam), 'orbit', 'wheel exits cinematic');
    report.cinematic = { exitedToOrbit: true };

    const before = await page.evaluate(() => [innerWidth, innerHeight, canvas.width, canvas.height]);
    await page.setViewportSize({ width: Math.min(1920, o.width * 2), height: Math.min(1080, o.height * 2) });
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      inner: [innerWidth, innerHeight],
      canvas: [canvas.width, canvas.height],
      lost: renderer.contextLost()
    }));
    assert.equal(after.lost, false, 'resize context lost');
    assert.notEqual(after.canvas.join('x'), before.slice(2).join('x'), 'resize should change backing store');
    report.resize = { before, after };
    }

    H.check(page);
    await context.close();
    H.writeReport(report);
    console.log(JSON.stringify({
      ok: 'M3 WebGPU identity',
      class: report.class,
      adapter: report.adapter,
      webgl2: report.webgl2?.renderer,
      views: report.smoke.map(s => s.name),
      gpuArgsCopied: report.gpuArgsCopied
    }));
    if(report.class !== 'hardware-candidate') process.exitCode = 2;
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
