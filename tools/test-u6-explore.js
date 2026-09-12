#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U6');
fs.mkdirSync(outDir, {recursive: true});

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
    const context = await run.browser.newContext({
      viewport: {width: o.width, height: o.height}, deviceScaleFactor: o.dpr
    });
    const page = await H.openApp(run, o, 'webgl2', true, o.table, context);
    await page.evaluate(() => {
      settings.metric = 'kerr';
      settings.spin = 0.6;
      settings.compare = false;
      settings.guides = false;
      settings.doppler = true;
      settings.lensing = true;
      settings.style = 'cinema';
      settings.expo = 0.25;
      yaw = 0.28; pitch = 0.068; dist = 17.5;
      setCameraMode('orbit');
      $('oMetric').value = 'kerr';
      $('oLens').checked = true;
      $('oDoppler').checked = true;
      saveSettings();
    });
    const home = await page.evaluate(() => ({
      metric: settings.metric, spin: settings.spin, dist, pitch, expo: settings.expo,
      lensing: settings.lensing, doppler: settings.doppler, compare: settings.compare
    }));

    await page.evaluate(() => startExplore('disk'));
    const disk = await page.evaluate(() => ({
      id: exploreId, metric: settings.metric, pitch, dist, expo: settings.expo,
      lensing: settings.lensing, q: $('exploreQ').textContent, shot: !!$('oShot'), link: !!$('oLink'),
      run: !$('exploreRun').hidden
    }));
    assert.equal(disk.id, 'disk');
    assert.equal(disk.metric, 'schwarzschild');
    assert.equal(disk.pitch, 0.35);
    assert.equal(disk.expo, 0.25, 'exploration must not change exposure');
    assert.equal(disk.lensing, true);
    assert.ok(disk.q.includes('disque'));
    assert.equal(disk.shot, true);
    assert.equal(disk.link, true);
    assert.equal(disk.run, true);

    await page.locator('#gExploreToggle').click({force: true});
    const diskOff = await page.evaluate(() => ({lensing: settings.lensing, pitch, expo: settings.expo}));
    assert.equal(diskOff.lensing, false);
    assert.equal(diskOff.pitch, 0.35);
    assert.equal(diskOff.expo, 0.25);

    await page.evaluate(() => { dist = 10; });
    await page.locator('#gExploreBack').click();
    const back1 = await page.evaluate(() => ({
      id: exploreId, metric: settings.metric, dist, pitch, expo: settings.expo,
      lensing: settings.lensing, spin: settings.spin
    }));
    assert.equal(back1.id, null);
    assert.equal(back1.metric, home.metric);
    assert.equal(back1.dist, home.dist, 'Revenir restores the snapshot, not mid-exploration tweaks');
    assert.equal(back1.pitch, home.pitch);
    assert.equal(back1.expo, home.expo);
    assert.equal(back1.lensing, true);
    assert.equal(back1.spin, 0.6);

    await page.evaluate(() => startExplore('bright'));
    const bright = await page.evaluate(() => ({
      style: settings.style, pitch, doppler: settings.doppler, yaw, expo: settings.expo
    }));
    assert.equal(bright.style, 'physics');
    assert.equal(bright.pitch, 0);
    assert.equal(bright.doppler, true);
    assert.equal(bright.yaw, 0.28);
    await page.locator('#gExploreToggle').click({force: true});
    const brightOff = await page.evaluate(() => ({doppler: settings.doppler, yaw, expo: settings.expo}));
    assert.equal(brightOff.doppler, false);
    assert.equal(brightOff.yaw, 0.28);
    assert.equal(brightOff.expo, 0.25);
    await page.evaluate(() => exitExplore());

    await page.evaluate(() => startExplore('spin'));
    const spin0 = await page.evaluate(() => ({compare: settings.compare, spin: settings.spin, guides: settings.guides}));
    assert.equal(spin0.compare, true);
    assert.equal(spin0.spin, 0);
    assert.equal(spin0.guides, true);
    await page.locator('#gExploreToggle').click({force: true});
    const spin1 = await page.evaluate(() => ({spin: settings.spin, compare: settings.compare}));
    assert.equal(spin1.spin, 0.6);
    assert.equal(spin1.compare, true);
    await page.evaluate(() => exitExplore());
    const done = await page.evaluate(() => ({
      id: exploreId, metric: settings.metric, compare: settings.compare, spin: settings.spin,
      start: !$('exploreStart').hidden, backChip: $('exploreBackChip').hidden
    }));
    assert.equal(done.id, null);
    assert.equal(done.metric, 'kerr');
    assert.equal(done.compare, false);
    assert.equal(done.spin, 0.6);
    assert.equal(done.start, true);
    assert.equal(done.backChip, true);

    await page.evaluate(() => { settings.guides = true; guideTextOpen = true; startExplore('disk'); });
    await page.screenshot({path: path.join(outDir, 'explore-disk.png'), type: 'png'});
    H.check(page);
    await context.close();
    console.log(JSON.stringify({ok: 'U6 explore', restoredDist: back1.dist, dopplerToggle: brightOff.doppler, spinOn: spin1.spin}));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
