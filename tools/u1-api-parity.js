#!/usr/bin/env node
'use strict';
/** One-view WebGL2 vs WebGPU capture. Isolates scene vs photographic post. */
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U1');
const base = F.catalog.find(v => v.name === 'schwarzschild-far');
const variants = [
  {id: 'scene', bloomOn: false, ana: false, ghost: false, ca: false, vig: false, expo: 0.0625},
  {id: 'fx', bloomOn: true, ana: true, ghost: true, ca: true, vig: true, expo: 0.0625}
];

(async () => {
  const o = F.options('browser');
  o.samples = 24;
  o.width = 320; o.height = 180;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const run = await H.start(o);
  const report = {lot: 'U1-parity', results: []};
  try {
    for (const variant of variants) {
      const v = {...base, ...variant, style: 'cinema'};
      const frames = {};
      for (const api of ['webgl2', 'webgpu']) {
        const page = await H.openApp(run, o, api);
        await page.setViewportSize({width: 320, height: 180});
        await page.waitForTimeout(80);
        await page.evaluate(() => clearTimeout(resizeTimer));
        await H.prepare(page, {...o, width: 320, height: 180}, v);
        const r = await H.render(page, o.samples, true);
        const buf = Buffer.from(r.b64, 'base64');
        frames[api] = buf;
        const ppm = path.join(outDir, `parity-${variant.id}-${api}.ppm`);
        fs.writeFileSync(ppm, Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`), buf]));
        await page.close();
      }
      const d = H.imageStats(frames.webgl2, frames.webgpu);
      report.results.push({id: variant.id, ...d});
      console.log(JSON.stringify({id: variant.id, ...d}));
    }
  } finally { await run.close(); }
  fs.writeFileSync(path.join(outDir, 'parity-scene-vs-fx.json'), JSON.stringify(report, null, 2));
})().catch(e => { console.error(e); process.exitCode = 1; });
