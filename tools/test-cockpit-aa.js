#!/usr/bin/env node
'use strict';
// In a still cockpit, compare a single frame (as when dragging) to twelve
// accumulated samples. Hard steps on the small displays flash in whole rows.
// And the scene leaves out what the cockpit hides without a trace.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness');

(async () => {
  const o = F.options('browser', { WIDTH: '768', HEIGHT: '432', QUALITY: 'ultra', BASELINE: process.env.BASELINE });
  const run = await H.start(o);
  try {
    const page = await H.openApp(run, o, 'webgpu');
    console.log(page.testHardware);
    const kerr = F.catalog.find(v => v.name === 'kerr-far');
    for (const [pitch, dist, limit] of [[0, 2.6, 160], [-0.28, 1.9, 80]]) {
      await H.prepare(page, o, { ...kerr, expo: 0.0625, gasGlow: false, doppler: false, stars: false });
      await page.evaluate(({ pitch, dist }) => {
        visualTime = 2;
        settings.paused = true;
        settings.cam = 'cabin';
        Object.assign(cabinCam, { yaw: 0, pitch, dist });
      }, { pitch, dist });
      const first = await H.render(page, 1, true), last = await H.render(page, 11, true);
      assert.ok(first.state.inside && first.state.ship && last.state.sampleCount === 12);
      const a = Buffer.from(first.b64, 'base64'), b = Buffer.from(last.b64, 'base64');
      assert.ok(H.imageStats(a, b).mean > 10, 'missing scene');
      let hot = 0;
      for (let i = 0; i < a.length; i += 3) {
        const delta = k => a[i+k] - b[i+k];
        if (Math.abs(0.21*delta(0) + 0.72*delta(1) + 0.07*delta(2)) > 32) hot++;
      }
      console.log({ pitch, dist, hot });
      assert.ok(hot < limit, `cockpit: ${hot} pixels differ by more than 32/255`);
      await page.evaluate(() => { blinds = false; renderer.invalidate?.(); resetAccum(); window.fixture.index = 0; });
      const whole = await H.render(page, 1, true);
      await page.evaluate(() => { blinds = true; });
      assert.ok(whole.state.sampleCount === 1 && whole.b64 === first.b64, 'the scene shows where the cockpit hid it');
    }
    H.check(page);
  } finally { await run.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
