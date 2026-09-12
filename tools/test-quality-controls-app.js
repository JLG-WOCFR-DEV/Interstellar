#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 640; o.height = 360;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const run = await H.start(o);
  try {
    const api = o.apis[0];
    const context = await run.browser.newContext({
      viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr
    });
    const page = await H.openApp(run, o, api, true, o.table, context);
    const q = '&api=' + api + (o.table ? '' : '&table=0');
    await page.goto(run.url + '/?nointro=1&quality=low' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const low = await page.evaluate(() => {
      applySettings();
      return {
        quality: settings.quality,
        q: _q,
        steps: _steps,
        scaleSlider: +$('oScale').value,
        stepsSlider: +$('oSteps').value,
        scaleText: $('oScaleValue').textContent,
        stepsText: $('oStepsValue').textContent,
        storedScale: settings.scale,
        storedSteps: settings.steps
      };
    });
    assert.equal(low.quality, 'low');
    assert.equal(low.q, 0.45);
    assert.equal(low.steps, 80);
    assert.equal(low.scaleSlider, 0.45);
    assert.equal(low.stepsSlider, 80);
    assert.equal(low.scaleText, '0,45');
    assert.equal(low.stepsText, '80');

    const afterSteps = await page.evaluate(() => {
      applyCustomEdit('steps', 90);
      return {
        quality: settings.quality,
        q: _q,
        steps: _steps,
        scaleSlider: +$('oScale').value,
        stepsSlider: +$('oSteps').value,
        storedScale: settings.scale,
        storedSteps: settings.steps
      };
    });
    assert.equal(afterSteps.quality, 'custom');
    assert.equal(afterSteps.q, 0.45, 'editing steps must not restore a hidden scale');
    assert.equal(afterSteps.steps, 90);
    assert.equal(afterSteps.scaleSlider, 0.45);
    assert.equal(afterSteps.storedScale, 0.45);
    assert.equal(afterSteps.storedSteps, 90);

    await page.evaluate(() => { settings.quality = 'medium'; applySettings(); });
    const medium = await page.evaluate(() => ({
      q: _q, steps: _steps, scaleSlider: +$('oScale').value, stepsSlider: +$('oSteps').value,
      scaleText: $('oScaleValue').textContent, stepsText: $('oStepsValue').textContent
    }));
    assert.equal(medium.q, 0.7);
    assert.equal(medium.steps, 130);
    assert.equal(medium.scaleSlider, 0.7);
    assert.equal(medium.stepsSlider, 130);
    assert.equal(medium.scaleText, '0,70');
    assert.equal(medium.stepsText, '130');

    const high = await page.evaluate(() => {
      settings.quality = 'high'; applySettings();
      return { q: _q, steps: _steps, scaleSlider: +$('oScale').value, stepsSlider: +$('oSteps').value };
    });
    assert.equal(high.q, 1);
    assert.equal(high.steps, 150);
    assert.equal(high.scaleSlider, 1);
    assert.equal(high.stepsSlider, 150);

    const autoTakeover = await page.evaluate(() => {
      _q = 0.55; _steps = 260; settings.quality = 'auto'; autoQuality = true;
      syncQualityControls();
      const before = { scaleSlider: +$('oScale').value, stepsText: $('oStepsValue').textContent, move: qualityControlView('auto', settings.scale, settings.steps, _q, _steps).moveSliders };
      applyCustomEdit('scale', 0.6);
      return {
        before,
        quality: settings.quality,
        q: _q,
        steps: _steps
      };
    });
    assert.equal(autoTakeover.before.move, false);
    assert.equal(autoTakeover.before.stepsText, '260');
    assert.equal(autoTakeover.quality, 'custom');
    assert.equal(autoTakeover.q, 0.6);
    assert.equal(autoTakeover.steps, 220);

    H.check(page);
    await context.close();
    console.log(JSON.stringify({ ok: 'U2.c quality controls', low: [low.scaleSlider, low.stepsSlider], customKeepsScale: afterSteps.q }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
