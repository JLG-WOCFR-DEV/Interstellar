#!/usr/bin/env node
'use strict';
// S1 revalidation of the C1/C2 comparison path: keyboard, small screen, pause.
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

function overlap(a, b){
  if(!a || !b) return false;
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 1280; o.height = 720;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const run = await H.start(o);
  const report = { ok: 'S1 compare', desktop: {}, mobile: {} };
  try {
    const desktop = await run.browser.newContext({
      viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1
    });
    const page = await H.openApp(run, o, 'webgl2', true, o.table, desktop);
    await page.evaluate(() => { settings.compare = false; syncSplitUi(); });
    await page.locator('#c').focus();
    await page.keyboard.press('KeyB');
    const on = await page.evaluate(() => ({
      compare: settings.compare,
      lab: $('splitLab').classList.contains('on'),
      stack: $('splitLab').classList.contains('stack'),
      layout: compareLayout(innerWidth, innerHeight).mode,
      href: viewUrl().searchParams.get('compare'),
      checked: $('oCompare').checked
    }));
    assert.equal(on.compare, true);
    assert.equal(on.lab, true);
    assert.equal(on.stack, false);
    assert.equal(on.layout, 'side');
    assert.equal(on.href, '1');
    assert.equal(on.checked, true);

    await page.locator('#gear').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'oPreset');
    await page.locator('#oPreset').press('KeyB');
    assert.equal(await page.evaluate(() => settings.compare), true, 'widget does not toggle compare');
    const boxes = await page.evaluate(() => {
      const lab = $('splitLab').getBoundingClientRect();
      const spans = [...$('splitLab').children].map(el => el.getBoundingClientRect());
      return {
        pause: $('pause').getBoundingClientRect(),
        gear: $('gear').getBoundingClientRect(),
        lab,
        left: spans[0],
        right: spans[1]
      };
    });
    assert.equal(overlap(boxes.pause, boxes.left), false, 'pause vs Schwarzschild label');
    assert.equal(overlap(boxes.gear, boxes.right), false, 'Options vs Kerr label');
    await page.locator('#oCompare').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#oCompare').isVisible(), true);
    await page.locator('#oPreset').press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gear');

    const yaw0 = await page.evaluate(() => yaw);
    await page.locator('#c').focus();
    await page.keyboard.press('ArrowRight');
    assert((await page.evaluate(() => yaw)) > yaw0, 'orbit keys in compare');
    await page.evaluate(() => { setCameraMode('cinematic'); });
    await page.mouse.move(400, 200);
    await page.mouse.down();
    await page.mouse.move(440, 210);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => settings.cam), 'orbit', 'drag exits cinematic in compare');
    assert.equal(await page.evaluate(() => $('pause').getBoundingClientRect().width > 0), true);
    report.desktop = { compare: true, side: true, shortcutIsolated: true, labelsClear: true };
    H.check(page);
    await desktop.close();

    const mobile = await run.browser.newContext({
      viewport: { width: 360, height: 740 }, deviceScaleFactor: 2,
      isMobile: true, hasTouch: true, reducedMotion: 'reduce'
    });
    const mpage = await mobile.newPage();
    mpage.testErrors = [];
    mpage.on('pageerror', e => mpage.testErrors.push(e.message));
    await mpage.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem('gargantua_settings_v11', JSON.stringify({ speed: 0, cam: 'orbit', hdrMode: 0, skyRes: 1024 }));
      window.requestAnimationFrame = () => 0;
    });
    await mpage.goto(run.url + '/?nointro=1&quality=' + o.quality + '&api=webgl2&table=0');
    await mpage.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    assert.equal(await mpage.evaluate(() => settings.paused), true);
    await mpage.evaluate(() => {
      settings.compare = true;
      syncSplitUi();
      syncKerrRows();
      $('oCompare').checked = true;
    });
    const mob = await mpage.evaluate(() => {
      const layout = compareLayout(innerWidth, innerHeight);
      const pause = $('pause').getBoundingClientRect();
      const gear = $('gear').getBoundingClientRect();
      const spans = [...$('splitLab').children].map(el => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      return {
        layout: layout.mode,
        stack: $('splitLab').classList.contains('stack'),
        pauseH: pause.height,
        pause: { x: pause.x, y: pause.y, width: pause.width, height: pause.height },
        gear: { x: gear.x, y: gear.y, width: gear.width, height: gear.height },
        top: spans[0], bot: spans[1],
        labOn: $('splitLab').classList.contains('on')
      };
    });
    assert.equal(mob.layout, 'stack');
    assert.equal(mob.stack, true);
    assert.equal(mob.labOn, true);
    assert(mob.pauseH >= 32, 'pause visible');
    assert.equal(overlap(mob.pause, mob.top), false, 'pause vs stacked Schwarzschild');
    assert.equal(overlap(mob.gear, mob.top), false, 'Options vs stacked label');
    await mpage.locator('#gear').click();
    const menuBox = await mpage.locator('#menu').boundingBox();
    assert(menuBox.x >= 0 && menuBox.x + menuBox.width <= 360 + 1);
    assert(menuBox.y + menuBox.height <= 740 + 1);
    await mpage.locator('#oCompare').scrollIntoViewIfNeeded();
    const tglH = await mpage.locator('#oCompare').evaluate(el => el.closest('.tgl').getBoundingClientRect().height);
    assert(tglH >= 44, 'compare toggle 44px under 720px, got ' + tglH);
    await mpage.locator('#oPreset').scrollIntoViewIfNeeded();
    assert.equal(await mpage.locator('#oPreset').isVisible(), true);
    await mpage.locator('#oPreset').press('Escape');
    const d0 = await mpage.evaluate(() => dist);
    const cdp = await mobile.newCDPSession(mpage);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 400, id: 1 }, { x: 200, y: 400, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 80, y: 400, id: 1 }, { x: 240, y: 400, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert((await mpage.evaluate(() => dist)) < d0, 'pinch still zooms in stacked compare');
    await cdp.detach();
    report.mobile = { stack: true, toggle44: true, menuFits: true, reducedMotionPaused: true, pinch: true };
    H.check(mpage);
    await mobile.close();
    console.log(JSON.stringify(report));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
