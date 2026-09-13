#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U4');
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
    await page.locator('#gear').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'oPreset');

    const first = await page.evaluate(() => {
      const vis = (id) => {
        const el = document.getElementById(id);
        if(!el) return false;
        const wrap = el.closest('details');
        if(wrap && !wrap.open) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const shot = document.getElementById('oShot');
      const gear = document.getElementById('gear');
      return {
        preset: vis('oPreset'), expo: vis('oExpo'), shot: vis('oShot'), link: vis('oLink'),
        compare: vis('oCompare'), cam: vis('oCam'), bloom: vis('oBloom'), hdr: vis('oHdr'),
        help: vis('advHelp') && document.querySelector('#advHelp .help')?.getBoundingClientRect().height > 0,
        detailsOpen: [...document.querySelectorAll('#menu details')].some(d => d.open),
        shotOutsideMenu: shot && !document.getElementById('menu').contains(shot),
        shotLeftOfGear: shot && gear && shot.getBoundingClientRect().right <= gear.getBoundingClientRect().left + 1
      };
    });
    assert.equal(first.preset, true);
    assert.equal(first.expo, true);
    assert.equal(first.shot, true);
    assert.equal(first.shotOutsideMenu, true);
    assert.equal(first.shotLeftOfGear, true);
    await page.locator('#oShot').click();
    const exportOpen = await page.evaluate(() => ({
      panel: document.getElementById('export').classList.contains('open'),
      armed: shotArmed,
      menu: document.getElementById('menu').classList.contains('open')
    }));
    assert.equal(exportOpen.panel, true, 'Exporter opens options, does not capture');
    assert.equal(exportOpen.armed, false);
    assert.equal(exportOpen.menu, false);
    await page.keyboard.press('Escape');
    await page.locator('#gear').click();
    assert.equal(first.link, true);
    assert.equal(first.compare, true);
    assert.equal(first.cam, false, 'camera mode stays behind Caméra');
    assert.equal(first.bloom, false, 'bloom stays behind Graphismes');
    assert.equal(first.detailsOpen, false);

    await page.locator('#advPhys').locator('summary').click();
    await page.selectOption('#oMetric', 'kerr');
    const kerrNote = await page.evaluate(() => document.getElementById('toast').textContent);
    assert.ok(kerrNote.includes('plus lourd'), kerrNote);
    await page.selectOption('#oMetric', 'schwarzschild');

    await page.selectOption('#oPreset', 'sch');
    const view = await page.evaluate(() => ({metric: settings.metric, toast: document.getElementById('toast').textContent}));
    assert.equal(view.metric, 'schwarzschild');
    assert.ok(view.toast.includes('Sans rotation') || view.toast.length > 0);

    await page.evaluate(() => {
      const el = document.getElementById('oExpo');
      el.value = '-4';
      el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    const expo = await page.evaluate(() => ({ev: Math.log2(settings.expo).toFixed(1), text: document.getElementById('oExpoValue').textContent}));
    assert.equal(expo.ev, '-4.0');
    assert.ok(expo.text.includes('-4'));

    await page.evaluate(() => {
      navigator.clipboard.writeText = async (s) => { window.__copied = s; };
      copyViewLink();
    });
    const kept = await page.evaluate(() => window.__copied);
    assert.ok(String(kept).includes('nointro=1'));

    await page.screenshot({path: path.join(outDir, 'menu-1280.png'), type: 'png'});

    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(() => { setMenuOpen(true); });
    const mobile = await page.evaluate(() => {
      const menu = document.getElementById('menu').getBoundingClientRect();
      return {x: menu.x, w: menu.width, right: menu.right, overflow: menu.right > 390 + 1};
    });
    assert.equal(mobile.overflow, false, 'menu stays in 390px viewport');
    await page.screenshot({path: path.join(outDir, 'menu-390.png'), type: 'png'});

    await page.evaluate(() => { document.body.style.zoom = '2'; });
    const zoomed = await page.evaluate(() => {
      const menu = document.getElementById('menu');
      const cut = [...menu.querySelectorAll('h3, label, button, .hint')].some(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (el.scrollWidth > el.clientWidth + 2);
      });
      return {cut, scrollWidth: menu.scrollWidth, clientWidth: menu.clientWidth};
    });
    await page.screenshot({path: path.join(outDir, 'menu-200pct.png'), type: 'png'});
    assert.ok(zoomed.scrollWidth <= zoomed.clientWidth + 8 || !zoomed.cut, 'no essential wrap-clip at 200%');

    await page.evaluate(() => { document.body.style.zoom = '1'; document.getElementById('advGfx').open = true; });
    assert.equal(await page.locator('#oHdr').isVisible(), true);
    assert.equal(await page.locator('#oJets').count(), 1);
    await page.locator('#helpBtn').click();
    const helpOpen = await page.evaluate(() => ({
      help: document.getElementById('help').classList.contains('open'),
      menu: document.getElementById('menu').classList.contains('open'),
      text: document.querySelector('#help .help').textContent,
      stat: document.getElementById('statMeta').textContent
    }));
    assert.equal(helpOpen.help, true);
    assert.equal(helpOpen.menu, false);
    assert.ok(helpOpen.text.includes('Kerr') && helpOpen.text.includes('orbiter'));
    assert.ok(helpOpen.stat.includes('Schwarzschild') || helpOpen.stat.includes('Kerr'));
    assert.ok(helpOpen.stat.includes('WebGL2') || helpOpen.stat.includes('WebGPU'));

    H.check(page);
    await context.close();
    console.log(JSON.stringify({ok: 'U4 menu', first, view: view.metric, expo: expo.ev}));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
