#!/usr/bin/env node
'use strict';
// Dev-only dependency: npm install --no-save playwright, or use NODE_PATH.
// CHROMIUM_PATH selects an existing browser. BASELINE=1 serves committed files.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const views = [
  { name: 'schwarzschild', metric: 'schwarzschild', spin: 0, style: 'cinema', dist: 17.5, pitch: 0.068 },
  { name: 'kerr', metric: 'kerr', spin: 0.6, style: 'cinema', dist: 17.5, pitch: 0.068 },
  { name: 'kerr-zero-physics', metric: 'kerr', spin: 0, style: 'physics', dist: 17.5, pitch: 0.35 },
  { name: 'kerr-high-physics', metric: 'kerr', spin: 0.998, style: 'physics', dist: 3, pitch: 1 },
  { name: 'sch-equatorial', metric: 'schwarzschild', spin: 0, style: 'cinema', dist: 17.5, pitch: 0 },
  { name: 'kerr-equatorial', metric: 'kerr', spin: 0.6, style: 'cinema', dist: 17.5, pitch: 0 }
];

(async () => {
  const server = http.createServer((req, res) => {
    let name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
    if(name === 'favicon.ico') { res.writeHead(204).end(); return; }
    if(name.includes('..') || name.startsWith('.')) { res.writeHead(403).end(); return; }
    try {
      const content = process.env.BASELINE ? execFileSync('git', ['show', 'HEAD:'+name], { cwd: root, maxBuffer: 20000000 }) : fs.readFileSync(path.join(root, name));
      res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
      res.end(content);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.HEADFUL !== '1', executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)] });
    for(const api of (process.env.API ? [process.env.API] : ['webgl2', 'webgpu'])){
      const page = await browser.newPage({ viewport: { width: Number(process.env.WIDTH || 320), height: Number(process.env.HEIGHT || 180) } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if(m.type() === 'error') errors.push(m.text());
        if(m.type() === 'error' || m.type() === 'warning') console.error(api, m.type(), m.text());
      });
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('gargantua_settings_v11', JSON.stringify({ speed: 0, ca: false, vig: false, bloomOn: false }));
      });
      await page.goto('http://127.0.0.1:'+server.address().port+'/?nointro=1&quality=medium&api='+api);
      await page.waitForFunction(() => document.getElementById('boot').classList.contains('hide'), null, { timeout: 90000 });
      const actual = await page.locator('#oApi').textContent();
      assert(actual.toLowerCase().includes(api), 'requested backend unavailable: '+actual);
      for(const view of views){
        await page.evaluate(view => {
          Object.assign(settings, { metric: view.metric, spin: view.spin, style: view.style, speed: 0, cam: 'orbit' });
          yaw = 0.28; pitch = view.pitch; dist = view.dist; vyaw = vpitch = 0; diskTime = 0;
          autoQuality = false; _steps = 130;
          applySettings();
          resetAccum();
        }, view);
        try { await page.waitForFunction(() => sampleCount >= 18, null, { timeout: 60000 }); }
        catch(e){ console.error(await page.evaluate(() => ({samples:sampleCount,lost:renderer?.contextLost(),intro,cam:settings.cam,dragging,vyaw,vpitch,camPos:posFromOrbit()}))); throw e; }
        const info = await page.evaluate(async api => {
          const adapter = api === 'webgpu' ? await navigator.gpu.requestAdapter() : null;
          const hardware = adapter ? [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.description].filter(Boolean).join(' / ') : null;
          return { api: document.getElementById('oApi').textContent, metric: settings.metric,
            size: renderer.sceneSize, samples: sampleCount, hardware,
            software: api === 'webgl2' ? isSoftwareGL : (hardware ? /swiftshader|llvmpipe|lavapipe|software/i.test(hardware) : null) };
        }, api);
        if(process.env.OUTPUT_DIR){
          fs.mkdirSync(process.env.OUTPUT_DIR, { recursive: true });
          await page.locator('#c').screenshot({ path: path.join(process.env.OUTPUT_DIR, api+'-'+view.name+'.png') });
        }
        console.log(JSON.stringify({ view: view.name, ...info }));
      }
      await page.evaluate(() => setCameraMode('cinematic'));
      await page.waitForFunction(() => yaw > cinematicYaw0 + 0.03, null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => renderer.contextLost()), false, 'cinematic renderer lost');
      await page.locator('#c').dispatchEvent('wheel', { deltaY: 1 });
      assert.equal(await page.evaluate(() => settings.cam), 'orbit', 'wheel exits cinematic mode');
      assert.deepEqual(errors, [], 'browser errors');
      await page.close();
    }
  } finally { if(browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
