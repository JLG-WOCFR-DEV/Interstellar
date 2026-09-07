#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const { compareLayout, compareCanvasRects, comparePanelSize } = require('./compare-contract');

function crop(rgb, w, h, rect){
  const out = Buffer.alloc(rect.w * rect.h * 3);
  for(let y=0; y<rect.h; y++){
    const src = ((rect.y + y) * w + rect.x) * 3;
    rgb.copy(out, y * rect.w * 3, src, src + rect.w * 3);
  }
  return out;
}

(async () => {
  const o = F.options('browser');
  o.samples = Math.min(o.samples, 12);
  o.width = 1280; o.height = 720;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const physics = {
    ...F.catalog.find(v => v.name === 'kerr-zero-physics'),
    compare: true, bloomOn: false, stars: false, expo: 0.1, animated: false
  };
  const twinSch = { ...physics, leftKerr: false, rightKerr: false, metric: 'schwarzschild', spin: 0 };
  const twinKerr = { ...physics, leftKerr: true, rightKerr: true, metric: 'kerr', spin: 0 };
  const pair = { ...physics, leftKerr: false, rightKerr: true, metric: 'kerr', spin: 0 };
  const report = { images: [], comparisons: [], layout: [], memory: [] };
  const run = await H.start(o);
  try {
    for(const api of o.apis){
      const context = await run.browser.newContext({
        viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr
      });
      const page = await H.openApp(run, o, api, true, o.table, context);
      const mode = compareLayout(o.width, o.height).mode;
      assert.equal(mode, 'side', '1280×720 must be side-by-side');
      const capture = async (view, name) => {
        await H.prepare(page, o, view);
        const size = await page.evaluate(() => renderer.sceneSize);
        const expect = comparePanelSize(o.width, o.height, mode, F.qualities[o.quality].scale);
        assert.deepEqual(size, expect, 'panel sceneSize '+name);
        const r = await H.render(page, o.samples, true);
        const rgb = Buffer.from(r.b64, 'base64');
        const rects = compareCanvasRects(r.w, r.h, mode);
        const left = crop(rgb, r.w, r.h, rects[0]);
        const right = crop(rgb, r.w, r.h, rects[1]);
        const shared = await page.evaluate(() => {
          const s = window.fixture.last;
          return {
            camPos: s.camPos, expo: s.expo, diskTime: s.diskTime,
            compare: s.compare, leftKerr: s.leftKerr, rightKerr: s.rightKerr
          };
        });
        return { name, api, rgb, left, right, shared, w: r.w, h: r.h, rects, size };
      };

      const tSch = await capture(twinSch, 'twin-sch');
      const dSch = H.imageStats(tSch.left, tSch.right);
      assert(dSch.rmse < 1.5 && dSch.max <= 3, 'identical Sch panels '+JSON.stringify(dSch));
      report.comparisons.push({ api, kind: 'twin-sch', ...dSch });

      const tKerr = await capture(twinKerr, 'twin-kerr-a0');
      const dKerr = H.imageStats(tKerr.left, tKerr.right);
      assert(dKerr.rmse < 1.5 && dKerr.max <= 3, 'identical Kerr a*=0 panels '+JSON.stringify(dKerr));
      report.comparisons.push({ api, kind: 'twin-kerr', ...dKerr });

      const tPair = await capture(pair, 'sch-vs-kerr-a0');
      const dPair = H.imageStats(tPair.left, tPair.right);
      assert(dPair.rmse < 12 && dPair.hotFrac < 0.06, 'spin-zero pair '+JSON.stringify(dPair));
      report.comparisons.push({ api, kind: 'spin-zero-pair', ...dPair });

      assert.deepEqual(tPair.shared.camPos, tSch.shared.camPos);
      assert.equal(tPair.shared.expo, 0.1);
      assert.equal(tPair.shared.diskTime, pair.time);
      report.layout.push({ api, mode, canvas: [tPair.w, tPair.h], panel: tPair.size, rects: tPair.rects });
      const [pw, ph] = tPair.size;
      report.memory.push({
        api, panelPixels: pw * ph, pairPixels: 2 * pw * ph,
        fullPixels: o.sceneSize[0] * o.sceneSize[1]
      });
      H.check(page);
      await context.close();
    }
    H.writeReport(report);
    console.log(JSON.stringify({
      ok: 'C1 compare images',
      apis: o.apis,
      comparisons: report.comparisons,
      memory: report.memory
    }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
