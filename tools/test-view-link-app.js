#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const L = require('./view-link');

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 1280; o.height = 720;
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
    const q = '&quality=' + o.quality + '&api=' + api + (o.table ? '' : '&table=0');
    await page.goto(run.url + '/?nointro=1&preset=pair' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const pair = await page.evaluate(() => {
      const href = viewUrl().toString();
      const u = new URL(href);
      settings.paused = true;
      const frozen = viewUrl();
      return {
        compare: settings.compare,
        spin: settings.spin,
        style: settings.style,
        metric: settings.metric,
        expo: settings.expo,
        href,
        hasCompare: u.searchParams.get('compare'),
        v: u.searchParams.get('v'),
        snap: frozen.searchParams.get('snap'),
        cam: frozen.searchParams.get('cam'),
        file: captureFilename(),
        fallback: typeof showLinkFallback === 'function',
        select: document.getElementById('oPreset')?.value
      };
    });
    assert.equal(pair.compare, true);
    assert.equal(pair.spin, 0);
    assert.equal(pair.style, 'physics');
    assert.equal(pair.metric, 'kerr');
    assert.equal(pair.hasCompare, '1');
    assert.equal(pair.v, '1');
    assert.equal(pair.snap, '1');
    assert.equal(pair.cam, 'orbit');
    assert.equal(pair.select, 'pair');
    assert.equal(pair.file, L.captureFilename({ compare: true, spin: 0, style: 'physics', paused: true }));
    assert.equal(pair.fallback, true);

    await page.goto(run.url + '/?nointro=1&kerr=1&yaw=0.28' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const legacy = await page.evaluate(() => ({
      compare: settings.compare,
      style: settings.style,
      snap: new URL(viewUrl()).searchParams.get('snap'),
      cam: settings.cam
    }));
    assert.equal(legacy.compare, false, 'legacy kerr+yaw does not force compare');
    assert.equal(legacy.style, 'cinema');

    await page.goto(run.url + '/?nointro=1&preset=tour' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const tour = await page.evaluate(() => {
      const u = new URL(viewUrl());
      return { cam: settings.cam, snap: u.searchParams.get('snap'), hrefCam: u.searchParams.get('cam') };
    });
    assert.equal(tour.cam, 'cinematic');
    assert.equal(tour.hrefCam, 'cinematic');
    assert.equal(tour.snap, null, 'live tour is not a frozen instant');

    H.check(page);
    await context.close();
    console.log(JSON.stringify({ ok: 'C5 view link app', file: pair.file, presets: ['pair', 'tour'] }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
