#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U5');
fs.mkdirSync(outDir, {recursive: true});

function overlap(a, b){
  if(!a || !b) return false;
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
function rect(r){
  return {x: r.x, y: r.y, width: r.width, height: r.height};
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
  const viewports = [
    {id: '1280x720', width: 1280, height: 720, dpr: 1, touch: false},
    {id: '390x844', width: 390, height: 844, dpr: 2, touch: true},
    {id: '320x640', width: 320, height: 640, dpr: 1, touch: true},
    {id: '844x390', width: 844, height: 390, dpr: 1, touch: false}
  ];
  const report = {ok: 'U5 panels', cases: []};
  const scale = F.qualities.medium.scale;
  const dprCap = 1.2;
  try {
    for(const vp of viewports){
      const dpr = Math.min(vp.dpr, dprCap);
      const spec = {
        ...o,
        width: vp.width,
        height: vp.height,
        dpr,
        sceneSize: [
          Math.max(2, Math.round(Math.round(vp.width * dpr) * scale)),
          Math.max(2, Math.round(Math.round(vp.height * dpr) * scale))
        ]
      };
      const context = await run.browser.newContext({
        viewport: {width: vp.width, height: vp.height},
        deviceScaleFactor: vp.dpr,
        isMobile: vp.touch, hasTouch: vp.touch
      });
      const page = await H.openApp(run, spec, 'webgl2', true, spec.table, context);
      await page.evaluate(() => {
        settings.compare = true;
        settings.guides = true;
        guideTextOpen = true;
        $('oCompare').checked = true;
        $('oGuides').checked = true;
        syncSplitUi();
        syncKerrRows();
        syncGuideOverlay();
      });
      const labels = await page.evaluate(() => {
        const nums = $('guideNums').textContent;
        const mode = compareLayout(innerWidth, innerHeight).mode;
        const note = $('guideNote').getBoundingClientRect();
        const menuClosed = !$('menu').classList.contains('open');
        const stack = mode === 'stack';
        const kerrCenter = stack
          ? {x: innerWidth * 0.3, y: innerHeight * 0.62, width: innerWidth * 0.4, height: innerHeight * 0.1}
          : {x: innerWidth * 0.68, y: innerHeight * 0.42, width: innerWidth * 0.22, height: innerHeight * 0.16};
        return {
          nums, mode, stack,
          hasGauche: /Gauche/.test(nums),
          hasDroite: /Droite/.test(nums),
          hasSch: /Schwarzschild/.test(nums),
          hasKerr: /Kerr/.test(nums),
          hasHaut: /haut/.test(nums),
          hasBas: /bas/.test(nums),
          noteOn: $('guideNote').classList.contains('on'),
          menuOpen: !menuClosed,
          note: {x: note.x, y: note.y, width: note.width, height: note.height},
          kerrCenter,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1
        };
      });
      assert.equal(labels.hasGauche, false, vp.id + ' no Gauche');
      assert.equal(labels.hasDroite, false, vp.id + ' no Droite');
      assert.equal(labels.hasSch, true);
      assert.equal(labels.hasKerr, true);
      if(labels.stack){
        assert.equal(labels.hasHaut, true, vp.id + ' stacked uses haut');
        assert.equal(labels.hasBas, true, vp.id + ' stacked uses bas');
      }
      assert.equal(labels.noteOn, true);
      assert.equal(labels.menuOpen, false);
      assert.equal(overlap(labels.note, labels.kerrCenter), false, vp.id + ' note vs Kerr center');
      assert.equal(labels.overflowX, false);

      await page.locator('#gear').click();
      const afterMenu = await page.evaluate(() => {
        const menu = $('menu').getBoundingClientRect();
        const noteOn = $('guideNote').classList.contains('on');
        const chip = $('guideChip');
        return {
          menuOpen: $('menu').classList.contains('open'),
          noteOn,
          chip: !chip.hidden,
          menu: {x: menu.x, y: menu.y, width: menu.width, height: menu.height},
          menuFits: menu.x >= -1 && menu.x + menu.width <= innerWidth + 1
        };
      });
      assert.equal(afterMenu.menuOpen, true);
      assert.equal(afterMenu.noteOn, false, vp.id + ' opening Options closes the note');
      assert.equal(afterMenu.chip, true);
      assert.equal(afterMenu.menuFits, true);

      await page.locator('#guideChip').click();
      const afterChip = await page.evaluate(() => ({
        noteOn: $('guideNote').classList.contains('on'),
        menuOpen: $('menu').classList.contains('open'),
        focus: document.activeElement && document.activeElement.id
      }));
      assert.equal(afterChip.noteOn, true);
      assert.equal(afterChip.menuOpen, false);
      assert.equal(afterChip.focus, 'guideClose');

      await page.locator('#guideClose').click();
      const afterClose = await page.evaluate(() => ({
        noteOn: $('guideNote').classList.contains('on'),
        guides: settings.guides,
        overlay: $('guideCv').classList.contains('on'),
        chip: !$('guideChip').hidden,
        focus: document.activeElement && document.activeElement.id
      }));
      assert.equal(afterClose.noteOn, false);
      assert.equal(afterClose.guides, true, 'close hides text, not overlays');
      assert.equal(afterClose.overlay, true);
      assert.equal(afterClose.chip, true);
      assert.equal(afterClose.focus, 'guideChip');

      if(vp.touch){
        const closeH = await page.locator('#guideChip').evaluate(el => el.getBoundingClientRect().height);
        assert(closeH >= 44, vp.id + ' chip 44px, got ' + closeH);
      }

      if(vp.id === '390x844' || vp.id === '1280x720'){
        await page.evaluate(() => setGuideTextOpen(true));
        await page.screenshot({path: path.join(outDir, 'guides-' + vp.id + '.png'), type: 'png'});
      }
      report.cases.push({id: vp.id, mode: labels.mode, stack: labels.stack});
      H.check(page);
      await context.close();
    }
    fs.writeFileSync(path.join(outDir, 'u5-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
