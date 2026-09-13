#!/usr/bin/env node
'use strict';
/** U7: measure draw cost. Does not change the renderer. */
const fs = require('node:fs');
const path = require('node:path');
const F = require('./fixtures');
const H = require('./browser-harness');

const outDir = path.join(__dirname, '..', 'docs/validation/ux/U7');
fs.mkdirSync(outDir, { recursive: true });

function dist(xs){
  const a = [...xs].sort((x, y) => x - y);
  return {
    n: a.length,
    medianMs: a[Math.floor(a.length / 2)],
    p95Ms: a[Math.max(0, Math.ceil(a.length * 0.95) - 1)],
    minMs: a[0],
    maxMs: a[a.length - 1]
  };
}

async function timed(page, n, label, extra){
  if(extra) await page.evaluate(extra);
  const js = [], completion = [], gpu = [];
  let gpuReason = null;
  for(let i = 0; i < n; i++){
    const r = await H.render(page, 1, false, true);
    js.push(r.submitMs);
    completion.push(r.completionMs);
    if(r.gpuMs != null) gpu.push(r.gpuMs);
    else gpuReason = r.gpuReason;
  }
  const sampleCount = await page.evaluate(() => sampleCount);
  const paused = await page.evaluate(() => settings.paused);
  return {
    label, sampleCount, paused,
    js: dist(js), completion: dist(completion),
    gpu: gpu.length ? dist(gpu) : null, gpuReason
  };
}

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.timestamps = true;
  o.apis = ['webgl2'];
  const v = {
    ...F.catalog.find(x => x.name === 'schwarzschild-far'),
    expo: 0.0625, bloomOn: true, ana: true, ghost: true, ca: true, vig: true, style: 'cinema'
  };
  const run = await H.start(o);
  const report = {
    lot: 'U7',
    protocol: 'WebGL2 timed draws + live rAF cadence; quality from fixture; no capture in timed frames',
    results: []
  };
  try {
    const page = await H.openApp(run, o, 'webgl2');
    report.hardware = page.testHardware;
    await H.prepare(page, o, v);
    report.results.push(await timed(page, 1, 'first-image'));
    report.results.push(await timed(page, 24, 'accumulating'));
    report.results.push(await timed(page, 16, 'rest-converged'));
    report.results.push(await timed(page, 16, 'paused', () => { settings.paused = true; syncPause(); }));
    report.results.push(await timed(page, 8, 'resumed', () => { settings.paused = false; syncPause(); }));
    report.results.push(await timed(page, 8, 'menu-open', () => { setMenuOpen(true); }));
    H.check(page);
    await page.close();

    const live = await H.openApp(run, o, 'webgl2', false);
    await live.evaluate(({ v }) => {
      Object.assign(settings, v, { quality: 'medium', cam: 'orbit', paused: false });
      yaw = v.yaw; pitch = v.pitch; dist = v.dist; intro = false; autoQuality = false;
      applySettings(); resetAccum();
    }, { v });
    const countFrames = async (ms, setup) => {
      if(setup) await setup();
      return live.evaluate(async (ms) => {
        const t0 = performance.now();
        const n0 = sampleCount;
        await new Promise(r => setTimeout(r, ms));
        return {
          ms,
          frames: sampleCount - n0,
          paused: settings.paused,
          hidden: document.hidden,
          sampleCount
        };
      }, ms);
    };
    const cadence = {};
    cadence.running = await countFrames(800);
    cadence.paused = await countFrames(800, () => live.evaluate(() => { settings.paused = true; syncPause(); }));
    try {
      const cdp = await live.context().newCDPSession(live);
      await cdp.send('Page.setWebLifecycleState', { state: 'hidden' });
      cadence.hiddenPaused = await countFrames(800);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await cdp.detach();
    } catch(e){
      cadence.hiddenPaused = { error: String(e && e.message || e) };
    }
    report.cadence = cadence;
    report.cadence.note = 'Live rAF; frames = sampleCount delta. Hidden uses CDP Page.setWebLifecycleState.';
    await live.close();
  } finally { await run.close(); }
  const dest = path.join(outDir, process.env.U7_OUT || 'cost.json');
  fs.writeFileSync(dest, JSON.stringify(report, null, 2) + '\n');
  for(const row of report.results){
    console.log(JSON.stringify({
      label: row.label, sampleCount: row.sampleCount, paused: row.paused,
      jsMedian: row.js.medianMs, gpuMedian: row.gpu && row.gpu.medianMs, gpuReason: row.gpuReason
    }));
  }
  console.log(JSON.stringify({ cadence: report.cadence }));
  console.log(JSON.stringify({ hardware: report.hardware, file: dest }));
})().catch(e => { console.error(e); process.exitCode = 1; });
