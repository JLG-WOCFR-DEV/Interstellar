#!/usr/bin/env node
'use strict';
// Exercises Auto's real browser startup with a GeForce 4080 renderer hint.
// The GPU doing the work is the host GPU; this does not emulate NVIDIA timings.
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

(async () => {
  const o = F.options('browser', {...process.env, API:'webgl2'});
  const masked = process.env.MASK_RENDERER === '1';
  const rendererName = masked ? 'ANGLE (Unknown Adapter)'
    : 'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0)';
  const run = await H.start(o);
  try {
    const context = await run.browser.newContext({viewport:{width:960,height:540},deviceScaleFactor:1});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(rendererName => {
      localStorage.clear();
      Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:16});
      Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,value:16});
      const original = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function(parameter){
        if(parameter === 0x9246 || parameter === this.RENDERER)
          return rendererName;
        return original.call(this,parameter);
      };
    },rendererName);
    await page.goto(run.url+'/?nointro=1&quality=auto&api=webgl2');
    await page.waitForFunction(() => typeof renderState !== 'undefined' && renderState === 'ready', null, {timeout:90000});
    const start = await page.evaluate(() => ({tier:machineTier,profile:performanceProbe.selected,trials:performanceProbe.trials.map(x=>x.name),label:qualityLabel(),q:_q,steps:_steps,renderer:gpuRendererName}));
    assert.equal(start.tier,masked ? 'low' : 'high','unexpected hardware-hint classification');
    assert(start.trials.includes('high'),'Auto must actually measure a high-quality candidate');
    assert(['high','ultra'].includes(start.profile),'fast host GPU with RTX 4080 hint must reach a high-quality profile: '+JSON.stringify(start));
    await page.setViewportSize({width:1600,height:900});
    await page.waitForTimeout(200);
    const pixels = await page.evaluate(() => canvas.width * canvas.height);
    assert(pixels > 921600,'high-end Auto must lift the economy framebuffer limit');
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({ok:masked?'masked adapter Auto startup':'RTX 4080 Auto startup',start,pixels}));
    await context.close();
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
