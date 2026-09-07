#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const G = require('./horizon-guides');

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 1280; o.height = 720;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const view = {
    ...F.catalog.find(v => v.name === 'kerr-zero-physics'),
    compare: true, bloomOn: false, stars: false, expo: 1, animated: false
  };
  const run = await H.start(o);
  try {
    const api = o.apis[0];
    const context = await run.browser.newContext({
      viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr
    });
    const page = await H.openApp(run, o, api, true, o.table, context);
    await H.prepare(page, o, view);
    await H.render(page, 1, false);
    const off = await page.evaluate(() => ({
      setting: settings.guides,
      box: $('oGuides').checked,
      overlay: $('guideCv').classList.contains('on')
    }));
    assert.equal(off.setting, false, 'guides off by default');
    assert.equal(off.box, false);
    assert.equal(off.overlay, false);

    const on = await page.evaluate(() => {
      settings.guides = true;
      $('oGuides').checked = true;
      syncGuideOverlay();
      const el = $('guideCv');
      const img = el.getContext('2d').getImageData(0, 0, el.width, el.height);
      let lit = 0;
      for(let i=0;i<img.data.length;i+=4)
        if(img.data[i]+img.data[i+1]+img.data[i+2] > 40) lit++;
      return {
        overlay: el.classList.contains('on'),
        note: $('guideNote').classList.contains('on'),
        lit,
        schH: kerrHorizonRjs(0),
        schI: kerrIscoRjs(0),
        schP: kerrPhotonRjs(0, false),
        hiH: kerrHorizonRjs(0.998),
        hiI: kerrIscoRjs(0.998),
        hiP: kerrPhotonRjs(0.998, false),
        hiR: kerrPhotonRjs(0.998, true)
      };
    });
    assert.equal(on.overlay, true);
    assert.equal(on.note, true);
    assert.ok(on.lit > 200, 'illustrative cut is painted '+on.lit);
    assert.equal(on.schH, G.rHorizon(0));
    assert.equal(on.schI, G.iscoR(0));
    assert.ok(Math.abs(on.schP - G.rPhoton(0, false)) < 1e-12);
    assert.ok(Math.abs(on.hiH - G.rHorizon(0.998)) < 1e-12);
    assert.ok(Math.abs(on.hiI - G.iscoR(0.998)) < 1e-12);
    assert.ok(Math.abs(on.hiP - G.rPhoton(0.998, false)) < 1e-12);
    assert.ok(Math.abs(on.hiR - G.rPhoton(0.998, true)) < 1e-12);

    const cap = await page.evaluate(() => {
      frame(lastFrameT + 16);
      const c = capturePairCanvas();
      const ctx = c.getContext('2d');
      const img = ctx.getImageData(0, c.height - 80, 420, 70);
      let sum = 0;
      for(let i=0;i<img.data.length;i+=4) sum += img.data[i]+img.data[i+1]+img.data[i+2];
      return { mean: sum / (img.data.length / 4) };
    });
    assert.ok(cap.mean > 8, 'capture bakes guide legend '+cap.mean);
    H.check(page);
    await context.close();
    console.log(JSON.stringify({ ok: 'C3 horizon overlay', lit: on.lit, capture: cap.mean, api }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
