#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');

(async () => {
  const o = F.options('browser');
  const run = await H.start(o);
  const results = [];
  try {
    for(const api of o.apis){
      const context = await run.browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        // Deterministic slow completion, not a claim of emulating mobile hardware.
        window.gpuDelay = 120;
        const fences = new WeakMap();
        const fence = WebGL2RenderingContext.prototype.fenceSync;
        WebGL2RenderingContext.prototype.fenceSync = function(...args){
          const result = fence.apply(this,args);
          if(result) fences.set(result,performance.now());
          return result;
        };
        const wait = WebGL2RenderingContext.prototype.clientWaitSync;
        WebGL2RenderingContext.prototype.clientWaitSync = function(sync,...args){
          if(performance.now()-fences.get(sync) < window.gpuDelay) return this.TIMEOUT_EXPIRED;
          return wait.call(this,sync,...args);
        };
        if(window.GPUQueue){
          const done = GPUQueue.prototype.onSubmittedWorkDone;
          GPUQueue.prototype.onSubmittedWorkDone = function(){
            return Promise.all([done.call(this),new Promise(r=>setTimeout(r,window.gpuDelay))]);
          };
        }
      });
      await page.goto(run.url+'/?nointro=1&quality=auto&api='+api);
      await page.waitForFunction(() => typeof renderState !== 'undefined' && renderState === 'ready', null, {timeout:90000});
      const startup = await page.evaluate(() => ({probe:performanceProbe,canvas:[canvas.width,canvas.height],q:_q,steps:_steps,auto:autoQuality}));
      assert.equal(startup.probe.selected,'economy','slow completion must select Economy before playback');
      assert.equal(startup.auto,true);
      assert.equal(startup.steps,48);
      assert.deepEqual(startup.canvas,[390,844],'phone DPR must not multiply rendering work');
      await page.waitForFunction(() => _q < 0.2, null, {timeout:12000});
      const reduced = await page.evaluate(() => _q);
      await page.evaluate(() => {
        window.gpuDelay = 0;
        settings.quality = 'economy'; applySettings();
        window.draws = 0;
        const draw = renderer.draw.bind(renderer);
        renderer.draw = state => { window.draws++; draw(state); };
      });
      const begin = await page.evaluate(() => ({time:performance.now(),draws:window.draws}));
      await page.waitForTimeout(1500);
      const finish = await page.evaluate(() => ({time:performance.now(),draws:window.draws}));
      const fps = (finish.draws-begin.draws)*1000/(finish.time-begin.time);
      assert(fps > 0 && fps <= 32, 'Economy must pace rendering to at most 30 fps: '+fps);
      await page.setViewportSize({width:3840,height:2160});
      await page.waitForTimeout(300);
      const large = await page.evaluate(() => ({canvas:[canvas.width,canvas.height],scene:renderer.sceneSize}));
      assert.deepEqual(large.canvas,[1280,720]);
      assert.deepEqual(large.scene,[320,180]);
      await page.evaluate(() => {
        settings.paused = true; resetAccum();
      });
      await page.waitForTimeout(100);
      await page.evaluate(() => { sampleCount = 257; });
      const stopped = await page.evaluate(() => window.draws);
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.draws),stopped,'converged paused image must stop GPU submissions');
      await page.evaluate(() => { settings.expo *= 1.1; });
      await page.waitForFunction(n => window.draws > n, stopped);
      await page.evaluate(() => {
        Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const hidden = await page.evaluate(() => window.draws);
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.draws),hidden,'hidden page must not draw');
      await page.evaluate(() => {
        Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForFunction(n => window.draws > n, hidden);
      assert.deepEqual(errors,[]);
      results.push({api,startup,reduced,fps,large});
      await context.close();
    }
    console.log(JSON.stringify({ok:'economy startup, slow GPU, pacing, resize, pause and visibility',results}));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
