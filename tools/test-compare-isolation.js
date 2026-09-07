#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const { compareLayout, compareCanvasRects } = require('./compare-contract');

function pixel(rgb, w, x, y){
  const i = (y * w + x) * 3;
  return [rgb[i], rgb[i+1], rgb[i+2]];
}
function blockMean(rgb, w, x0, y0, bw, bh){
  let r=0,g=0,b=0,n=0;
  for(let y=y0; y<y0+bh; y++) for(let x=x0; x<x0+bw; x++){
    const p = pixel(rgb, w, x, y); r+=p[0]; g+=p[1]; b+=p[2]; n++;
  }
  return [r/n, g/n, b/n];
}
function leak(left, right){
  return {
    leftBlueOnRed: left[2],
    rightRedOnBlue: right[0],
    leftDom: left[0] - left[2],
    rightDom: right[2] - right[0]
  };
}

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 1280; o.height = 720;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const sentinelView = {
    ...F.catalog.find(v => v.name === 'kerr-zero-physics'),
    compare: true, bloomOn: true, ana: true, ghost: true, ca: true, vig: false,
    stars: false, expo: 1, bloom: 0.5, animated: false,
    sentinel: [[1, 0, 0], [0, 0, 1]]
  };
  const diskView = {
    ...F.catalog.find(v => v.name === 'kerr-zero-physics'),
    compare: true, bloomOn: true, stars: false, expo: 0.1, animated: false
  };
  const run = await H.start(o);
  const report = { isolation: [], layout: [], capture: [], policy: [] };
  try {
    for(const api of o.apis){
      const context = await run.browser.newContext({
        viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr
      });
      const page = await H.openApp(run, o, api, true, o.table, context);

      await H.prepare(page, o, sentinelView);
      const raw = await H.render(page, 1, true);
      const rgb = Buffer.from(raw.b64, 'base64');
      const mode = compareLayout(o.width, o.height).mode;
      const rects = compareCanvasRects(raw.w, raw.h, mode);
      const midY = rects[0].y + (rects[0].h >> 1);
      const joinX = rects[1].x;
      const leftM = blockMean(rgb, raw.w, joinX - 12, midY - 8, 8, 16);
      const rightM = blockMean(rgb, raw.w, joinX + 4, midY - 8, 8, 16);
      const L = leak(leftM, rightM);
      assert(L.leftDom > 40, 'left stays red-dominant '+JSON.stringify({leftM, L}));
      assert(L.rightDom > 40, 'right stays blue-dominant '+JSON.stringify({rightM, L}));
      assert(L.leftBlueOnRed < 80, 'bloom must not dump blue into left join '+JSON.stringify(L));
      assert(L.rightRedOnBlue < 80, 'bloom must not dump red into right join '+JSON.stringify(L));
      report.isolation.push({ api, kind: 'sentinel-side', ...L, leftM, rightM });

      const overlay = await page.evaluate(() => {
        frame(lastFrameT + 16);
        const c = capturePairCanvas();
        const ctx = c.getContext('2d');
        const img = ctx.getImageData(0, 0, c.width, c.height);
        let bin = '';
        const rgb = new Uint8Array(c.width * c.height * 3);
        for(let i=0,p=0;i<img.data.length;i+=4,p+=3) rgb.set(img.data.subarray(i, i+3), p);
        for(let i=0;i<rgb.length;i+=0x8000) bin += String.fromCharCode(...rgb.subarray(i, i+0x8000));
        return { w:c.width, h:c.height, b64:btoa(bin) };
      });
      const ov = Buffer.from(overlay.b64, 'base64');
      const lab = blockMean(ov, overlay.w, rects[0].x + 12, rects[0].y + 8, 40, 16);
      assert(lab[0] + lab[1] + lab[2] > 30, 'labels baked into capture');
      assert(Math.abs(lab[0] - leftM[0]) + Math.abs(lab[2] - leftM[2]) > 20, 'label is not raw sentinel');
      report.capture.push({ api, kind: 'labels', lab });

      await page.evaluate(() => {
        settings.cinema = true;
        $('bars').classList.add('on');
        syncCinemaBars();
      });
      const cine = await page.evaluate(() => {
        frame(lastFrameT + 16);
        const c = capturePairCanvas();
        const ctx = c.getContext('2d');
        const top = ctx.getImageData(0, 0, c.width, 4);
        let sum = 0;
        for(let i=0;i<top.data.length;i+=4) sum += top.data[i]+top.data[i+1]+top.data[i+2];
        return { bar: cinemaBarFrac(), mean: sum / (top.data.length / 4) };
      });
      assert(cine.bar > 0, '2.39 bars on landscape');
      assert(cine.mean < 8, 'cinema bars painted in capture '+cine.mean);
      report.capture.push({ api, kind: 'cinema', ...cine });
      await page.evaluate(() => { settings.cinema = false; $('bars').classList.remove('on'); });

      await H.prepare(page, o, diskView);
      await H.render(page, 4, false);
      const pol = await page.evaluate(() => {
        const n = sampleCount;
        const yaw0 = yaw;
        setMetric(settings.metric === 'kerr' ? 'schwarzschild' : 'kerr');
        return { n, after: sampleCount, metric: settings.metric, yaw: yaw === yaw0 };
      });
      assert.equal(pol.after, pol.n, 'metric change in compare does not resetAccum');
      assert.equal(pol.yaw, true, 'metric change does not move the camera');
      report.policy.push({ api, ...pol });

      const cineCam = await page.evaluate(() => {
        setCameraMode('cinematic');
        resetAccum();
        const y0 = yaw;
        frame(cinematicT0 + 800);
        return { moved: Math.abs(yaw - y0) > 1e-4, compare: settings.compare };
      });
      assert.equal(cineCam.compare, true);
      assert.equal(cineCam.moved, true, 'cinematic advances the shared camera');
      const pause = await page.evaluate(() => {
        const t0 = diskTime;
        settings.paused = true;
        frame(lastFrameT + 800);
        const t1 = diskTime;
        settings.paused = false;
        return { frozen: t1 === t0, compare: settings.compare };
      });
      assert.equal(pause.frozen, true, 'pause freezes shared diskTime');
      await page.evaluate(() => setCameraMode('orbit'));
      H.check(page);
      await context.close();
    }

    const stackCtx = await run.browser.newContext({
      viewport: { width: 360, height: 740 },
      deviceScaleFactor: 1,
      hasTouch: true
    });
    o.width = 360; o.height = 740;
    o.sceneSize = [
      Math.max(2, Math.round(360 * F.qualities[o.quality].scale)),
      Math.max(2, Math.round(740 * F.qualities[o.quality].scale))
    ];
    const page = await H.openApp(run, o, o.apis[0], true, o.table, stackCtx);
    assert.equal(compareLayout(360, 740).mode, 'stack');
    await H.prepare(page, o, sentinelView);
    const raw = await H.render(page, 1, true);
    const rgb = Buffer.from(raw.b64, 'base64');
    const rects = compareCanvasRects(raw.w, raw.h, 'stack');
    const joinY = rects[1].y;
    const midX = rects[0].x + (rects[0].w >> 1);
    const topM = blockMean(rgb, raw.w, midX - 8, joinY - 12, 16, 8);
    const botM = blockMean(rgb, raw.w, midX - 8, joinY + 4, 16, 8);
    const S = leak(topM, botM);
    assert(S.leftDom > 40 && S.rightDom > 40, 'stacked sentinel '+JSON.stringify({topM, botM, S}));
    await page.locator('#gear').click();
    const box = await page.evaluate(() => {
      const row = $('oCompare').closest('.tgl');
      return row.getBoundingClientRect();
    });
    assert(box.height >= 44 && box.width > 80, 'compare control reachable on small screen '+JSON.stringify(box));
    report.layout.push({ kind: 'stack-360', joinY, ...S });
    H.check(page);
    await stackCtx.close();

    const dprCtx = await run.browser.newContext({
      viewport: { width: 960, height: 540 },
      deviceScaleFactor: 2
    });
    const dprCap = 1.2;
    const backing = (cssW, cssH) => [
      Math.round(cssW * Math.min(2, dprCap)),
      Math.round(cssH * Math.min(2, dprCap))
    ];
    const [bw, bh] = backing(960, 540);
    o.width = 960; o.height = 540;
    o.sceneSize = [
      Math.max(2, Math.round(bw * F.qualities[o.quality].scale)),
      Math.max(2, Math.round(bh * F.qualities[o.quality].scale))
    ];
    const dprPage = await H.openApp(run, o, o.apis[0], true, o.table, dprCtx);
    assert.equal(compareLayout(960, 540).mode, 'side');
    await H.prepare(dprPage, o, sentinelView);
    const dprRaw = await H.render(dprPage, 1, true);
    assert.equal(dprRaw.w, bw, 'DPR-capped backing width');
    assert.equal(dprRaw.h, bh, 'DPR-capped backing height');
    const cap = await dprPage.evaluate(() => {
      frame(lastFrameT + 16);
      const c = capturePairCanvas();
      return { w: c.width, h: c.height, cw: canvas.width, ch: canvas.height };
    });
    assert.equal(cap.w, bw, 'capture matches backing');
    assert.equal(cap.h, bh);
    await dprPage.setViewportSize({ width: 1280, height: 720 });
    await dprPage.evaluate(() => { resizeRenderer(); syncSplitUi(); });
    const [rw, rh] = backing(1280, 720);
    const after = await dprPage.evaluate(() => ({
      mode: compareLayout(innerWidth, innerHeight).mode,
      vw: innerWidth, vh: innerHeight, cw: canvas.width, ch: canvas.height
    }));
    assert.equal(after.mode, 'side');
    assert.equal(after.vw, 1280);
    assert.equal(after.cw, rw, 'resize keeps quality DPR cap '+JSON.stringify(after));
    assert.equal(after.ch, rh);
    const resized = await H.render(dprPage, 1, true);
    assert.equal(resized.w, rw);
    const rrects = compareCanvasRects(resized.w, resized.h, 'side');
    assert.equal(rrects[0].w + rrects[1].w, rw);
    report.layout.push({ kind: 'dpr2-resize', capture: cap, after, joinX: rrects[1].x });
    H.check(dprPage);
    await dprCtx.close();

    H.writeReport(report);
    console.log(JSON.stringify({ ok: 'C2 panel isolation', isolation: report.isolation, policy: report.policy, layout: report.layout, capture: report.capture }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
