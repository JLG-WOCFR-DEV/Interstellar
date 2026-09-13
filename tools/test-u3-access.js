#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U3');
fs.mkdirSync(outDir, {recursive: true});

function contrast(fg, bg){
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const a = lum(fg), b = lum(bg);
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}
function parseRgb(s){
  const m = String(s).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  assert(m, 'rgb parse ' + s);
  return [+m[1], +m[2], +m[3]];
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
  try {
    const api = 'webgl2';
    const context = await run.browser.newContext({
      viewport: {width: o.width, height: o.height}, deviceScaleFactor: o.dpr
    });
    const page = await H.openApp(run, o, api, true, o.table, context);
    await page.waitForFunction(() => {
      const b = document.getElementById('boot');
      return !b || b.style.display === 'none' || getComputedStyle(b).opacity === '0';
    }, null, {timeout: 2000}).catch(() => {});

    await page.keyboard.press('Tab');
    const firstTab = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : {};
      const r = el ? el.getBoundingClientRect() : null;
      return {
        id: el && el.id,
        outline: cs.outline,
        offset: cs.outlineOffset,
        box: r && {x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom}
      };
    });
    assert.equal(firstTab.id, 'c', 'first Tab lands on the canvas');
    const offset = parseFloat(firstTab.offset);
    assert.ok(offset < 0, 'canvas focus outline is inset, got ' + firstTab.offset);
    assert.ok(firstTab.box.x >= 0 && firstTab.box.y >= 0);
    assert.ok(firstTab.box.right <= 1280 + 0.5 && firstTab.box.bottom <= 720 + 0.5);
    await page.screenshot({path: path.join(outDir, 'focus-canvas-1280.png'), type: 'png'});

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('KeyO');
    const afterO = await page.evaluate(() => ({
      menu: document.getElementById('menu').classList.contains('open'),
      focus: document.activeElement && document.activeElement.id
    }));
    assert.equal(afterO.menu, true);
    await page.keyboard.press('Escape');
    const afterEsc = await page.evaluate(() => ({
      menu: document.getElementById('menu').classList.contains('open'),
      focus: document.activeElement && document.activeElement.id
    }));
    assert.equal(afterEsc.menu, false);
    assert.equal(afterEsc.focus, 'gear');

    const hidden = await page.evaluate(() => {
      const row = document.getElementById('linkRow');
      const cs = getComputedStyle(row);
      return {hidden: row.hidden, display: cs.display};
    });
    assert.equal(hidden.hidden, true);
    assert.equal(hidden.display, 'none', 'BUG-04: #linkRow[hidden] must not display');

    await page.locator('#gear').click();
    const stillHidden = await page.evaluate(() => {
      const row = document.getElementById('linkRow');
      return {display: getComputedStyle(row).display, visible: row.offsetParent !== null};
    });
    assert.equal(stillHidden.display, 'none');
    assert.equal(stillHidden.visible, false);

    const tabIds = [];
    for(let i = 0; i < 14; i++){
      await page.keyboard.press('Tab');
      tabIds.push(await page.evaluate(() => document.activeElement && document.activeElement.id));
    }
    assert.ok(!tabIds.includes('linkFallback'), 'hidden fallback is not in the Tab cycle: ' + tabIds.join(','));

    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
      copyViewLink();
    });
    const fallback = await page.evaluate(() => {
      const row = document.getElementById('linkRow');
      const inp = document.getElementById('linkFallback');
      return {
        hidden: row.hidden,
        display: getComputedStyle(row).display,
        value: inp.value,
        focused: document.activeElement.id,
        menuOpen: document.getElementById('menu').classList.contains('open')
      };
    });
    assert.equal(fallback.hidden, false);
    assert.notEqual(fallback.display, 'none');
    assert.ok(fallback.value.includes('nointro=1'), 'fallback contains the view link');
    assert.equal(fallback.focused, 'linkFallback');
    assert.equal(fallback.menuOpen, true);

    const ui = await page.evaluate(() => {
      const el = document.getElementById('ui');
      const cs = getComputedStyle(el);
      el.classList.add('settled');
      const settled = getComputedStyle(el);
      const start = el.querySelector('.hint-start');
      const hold = el.querySelector('.hint-hold');
      return {
        color: cs.color,
        background: cs.backgroundColor,
        fontSize: cs.fontSize,
        startDisplay: getComputedStyle(start).display,
        holdDisplay: getComputedStyle(hold).display,
        holdText: hold.textContent,
        hasFine: !!el.querySelector('.hint-fine'),
        hasCoarse: !!el.querySelector('.hint-coarse'),
        opacity: settled.opacity,
        label: canvas.getAttribute('aria-label'),
        splitHidden: document.getElementById('splitLab').getAttribute('aria-hidden')
      };
    });
    const ratio = contrast(parseRgb(ui.color), parseRgb(ui.background));
    assert.ok(ratio >= 4.5, 'BUG-08 contrast ' + ratio + ' fg ' + ui.color + ' bg ' + ui.background);
    assert.equal(ui.holdDisplay, 'inline');
    assert.ok(ui.holdText.includes('raccourcis'));
    assert.equal(ui.opacity, '1');
    assert.ok(ui.label.includes('métrique'));
    assert.ok(ui.label.includes('O options'));
    assert.equal(ui.splitHidden, 'true');

    await page.evaluate(() => { settings.compare = true; syncSplitUi(); });
    const compared = await page.evaluate(() => ({
      label: canvas.getAttribute('aria-label'),
      splitHidden: document.getElementById('splitLab').getAttribute('aria-hidden')
    }));
    assert.ok(compared.label.includes('comparaison'));
    assert.equal(compared.splitHidden, null);

    await page.evaluate(() => { settings.compare = false; syncSplitUi(); setMenuOpen(false); });
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('#c').focus();
    const smallFocus = await page.evaluate(() => getComputedStyle(canvas).outlineOffset);
    assert.ok(parseFloat(smallFocus) < 0, 'small viewport inset outline');
    await page.screenshot({path: path.join(outDir, 'focus-canvas-390.png'), type: 'png'});

    H.check(page);
    await context.close();
    console.log(JSON.stringify({
      ok: 'U3 access',
      hiddenDisplay: hidden.display,
      contrast: ratio,
      canvasOffset: firstTab.offset,
      durableHelp: ui.holdText.trim()
    }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
