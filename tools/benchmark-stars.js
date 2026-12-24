#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fixtures = require('./fixtures');
const harness = require('./browser-harness');

function median(samples){
  return samples.sort((a,b) => a-b)[Math.floor(samples.length/2)];
}

async function measure(page, options, view){
  await harness.prepare(page, options, {...view, rayCache:false, speed:0});
  await page.evaluate(() => {
    const draw = window.originalDraw;
    window.originalDraw = state => draw({...state, pointStars:window.fixture.pointStars});
  });
  async function draw(points){
    await page.evaluate(points => {
      window.fixture.pointStars = points;
      window.fixture.index = 0;
      resetAccum();
    }, points);
    const frame = await harness.render(page, 1, false, true);
    assert(frame.gpuMs > 0, frame.gpuReason || 'Missing GPU timestamps');
    return frame.gpuMs;
  }

  await draw(0);
  await draw(1);
  await page.evaluate(() => Promise.all(window.fixturePipelines));
  const series = [];
  for(let run=0; run<3; run++){
    const enabled = [], disabled = [], overhead = [];
    for(let i=0; i<37; i++){
      const first = i%2, a = await draw(first), b = await draw(1-first);
      if(i<6) continue;
      const on = first ? a : b, off = first ? b : a;
      enabled.push(on);
      disabled.push(off);
      overhead.push(100*(on-off)/off);
    }
    series.push({pointsMs:median(enabled), bakedMs:median(disabled), overheadPercent:median(overhead)});
  }
  return {view:view.name, ...page.testHardware, pairsPerSeries:31, series};
}

(async () => {
  const options = {...fixtures.options('benchmark', {
    QUALITY:'high', WIDTH:'1280', HEIGHT:'720', VIEW:'schwarzschild-far', ...process.env
  }), timestamps:true, waitForPipelines:true};
  const run = await harness.start(options);
  try {
    for(const view of options.views){
      const page = await harness.openApp(run, options, 'webgpu');
      assert.equal(page.testHardware.software, false, 'Hardware adapter required');
      console.log(JSON.stringify(await measure(page, options, view)));
      harness.check(page);
      await page.close();
    }
  } finally { await run.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
