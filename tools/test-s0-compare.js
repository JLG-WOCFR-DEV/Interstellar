#!/usr/bin/env node
'use strict';
// S0 revalidation with compare on: resource stability, loss, recovery URL.
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

(async () => {
  const o = F.options('browser', { ...process.env, QUALITY: 'low' });
  o.views = [];
  const run = await H.start(o);
  const report = { ok: 'S0 compare', apis: [] };
  const open = async (api) => {
    const context = await run.browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.requestAnimationFrame = () => 0;
      window.resources = {};
      const track = (obj, create, remove, name) => {
        const live = new Set(), make = obj[create], drop = obj[remove];
        window.resources[name] = live;
        obj[create] = function (...args) {
          const r = make.apply(this, args);
          if (r) live.add(r);
          return r;
        };
        obj[remove] = function (r) {
          live.delete(r);
          return drop.call(this, r);
        };
      };
      const glp = WebGL2RenderingContext.prototype;
      for (const type of ['Texture', 'Framebuffer', 'Buffer', 'Program', 'Shader', 'VertexArray'])
        track(glp, 'create' + type, 'delete' + type, 'gl' + type);
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        const r = get.call(this, kind, ...args);
        if (kind === 'webgl2') window.gl = r;
        return r;
      };
      if (window.GPUAdapter) {
        const request = GPUAdapter.prototype.requestDevice;
        GPUAdapter.prototype.requestDevice = async function (...args) {
          const d = await request.apply(this, args);
          window.device = d;
          for (const type of ['Texture', 'Buffer']) {
            const make = d['create' + type].bind(d), live = new Set();
            window.resources['gpu' + type] = live;
            d['create' + type] = (...params) => {
              const r = make(...params), destroy = r.destroy.bind(r);
              live.add(r);
              r.destroy = () => { live.delete(r); destroy(); };
              return r;
            };
          }
          return d;
        };
      }
    });
    await page.goto(run.url + '/?nointro=1&quality=low&api=' + api + '&compare=1');
    await page.waitForFunction(() => typeof renderState !== 'undefined' && ['ready', 'failed'].includes(renderState), null, { polling: 100, timeout: 90000 });
    page.testErrors = errors;
    return { page, context, errors };
  };
  const counts = page => page.evaluate(() => Object.fromEntries(Object.entries(resources).map(([k, v]) => [k, v.size])));
  try {
    for (const api of o.apis) {
      const { page, context, errors } = await open(api);
      assert.equal(await page.evaluate(() => renderState), 'ready');
      assert.equal(await page.evaluate(() => settings.compare), true);
      await page.evaluate(() => frame(performance.now()));
      const on = await counts(page);
      await page.evaluate(() => {
        for (let i = 0; i < 5; i++) {
          renderer.resize(320 + i * 16, 240 + i * 8);
          renderer.setSky(bakeSky(64));
        }
        renderer.resize(innerWidth, innerHeight);
        frame(performance.now());
      });
      assert.deepEqual(await counts(page), on, api + ' compare resize/sky must not leak');
      await page.evaluate(() => {
        settings.compare = false;
        if ($('oCompare')) $('oCompare').checked = false;
        syncSplitUi();
        resizeRenderer();
        frame(performance.now());
      });
      const off = await counts(page);
      if (api === 'webgl2') {
        assert(off.glTexture < on.glTexture, 'leaving compare frees panel textures');
        assert(off.glFramebuffer < on.glFramebuffer, 'leaving compare frees panel framebuffers');
      } else {
        assert(off.gpuTexture < on.gpuTexture, 'leaving compare frees GPU panel textures');
      }
      await page.evaluate(() => {
        settings.compare = true;
        if ($('oCompare')) $('oCompare').checked = true;
        syncSplitUi();
        resizeRenderer();
        frame(performance.now());
      });
      assert.deepEqual(await counts(page), on, api + ' re-entering compare restores the same live count');
      await page.evaluate(() => { yaw = 0.57; settings.expo = 0.0625; syncViewUrl(); });
      if (api === 'webgl2') await page.evaluate(() => gl.getExtension('WEBGL_lose_context').loseContext());
      else await page.evaluate(() => device.destroy());
      await page.waitForFunction(() => renderState === 'failed', null, { polling: 50 });
      const failed = await page.evaluate(() => {
        const u = new URL(document.getElementById('retry').href);
        const n = sampleCount;
        frame(lastFrameT + 16);
        frame(lastFrameT + 32);
        return {
          n, after: sampleCount,
          compare: u.searchParams.get('compare'),
          yaw: u.searchParams.get('yaw'),
          expo: u.searchParams.get('expo'),
          recovery: !document.getElementById('recovery').hidden
        };
      });
      assert.equal(failed.n, failed.after, api + ' no submit after loss');
      assert.equal(failed.compare, '1', api + ' retry keeps compare');
      assert.equal(failed.yaw, '0.5700');
      assert.equal(failed.expo, '0.0625');
      assert.equal(failed.recovery, true);
      assert(Object.values(await counts(page)).every(n => n === 0), api + ' resources released on compare loss');
      await page.evaluate(() => {
        window.failedDraws = 0;
      });
      // Recovery navigation is already covered by V1; here we only require the failed compare page stays inert.
      assert.equal(await page.evaluate(() => $('gear').disabled && $('pause').disabled), true);
      H.check(page);
      report.apis.push({ api, on, off, compareKept: true, released: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
    H.writeReport(report);
    console.log(JSON.stringify(report));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
