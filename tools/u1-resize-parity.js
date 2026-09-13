#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');
const outDir = path.join(__dirname, '..', 'docs/validation/ux/U1');
const v = {
  ...F.catalog.find(x => x.name === 'schwarzschild-far'),
  expo: 0.0625, bloomOn: true, ana: true, ghost: true, ca: true, vig: true, style: 'cinema'
};
function ppm(name, r, buf){
  fs.writeFileSync(path.join(outDir, name), Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`), buf]));
}
function sceneSizeFor(w, h){
  return [Math.max(2, Math.round(w * 0.7)), Math.max(2, Math.round(h * 0.7))];
}
function opts(base, w, h){
  return {...base, width: w, height: h, sceneSize: sceneSizeFor(w, h)};
}
(async () => {
  const o = F.options('browser');
  o.samples = 24;
  o.apis = ['webgl2'];
  const run = await H.start(opts(o, 640, 360));
  const frames = {};
  try {
    const warmup = process.env.WARMUP === '1';
    if(warmup){
      const page = await H.openApp(run, opts(o, 320, 180), 'webgl2');
      await page.close();
      console.log(JSON.stringify({tag: 'warmup-closed'}));
    }
    const capture = async (openW, openH, capW, capH, tag) => {
      const page = await H.openApp(run, opts(o, openW, openH), 'webgl2');
      await page.setViewportSize({width: capW, height: capH});
      await page.waitForTimeout(180);
      await page.evaluate(() => clearTimeout(resizeTimer));
      await H.prepare(page, opts(o, capW, capH), v);
      const r = await H.render(page, o.samples, true);
      const buf = Buffer.from(r.b64, 'base64');
      ppm(`resize-${tag}.ppm`, r, buf);
      frames[tag] = buf;
      console.log(JSON.stringify({
        tag,
        scene: await page.evaluate(() => renderer.sceneSize),
        canvas: await page.evaluate(() => [canvas.width, canvas.height]),
        w: r.w, h: r.h
      }));
      await page.close();
    };
    await capture(320, 180, 320, 180, 'native-320');
    await capture(640, 360, 320, 180, 'after-640');
    console.log(JSON.stringify({compare: 'native vs after-640', ...H.imageStats(frames['native-320'], frames['after-640'])}));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
