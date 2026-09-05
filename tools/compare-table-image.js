#!/usr/bin/env node
'use strict';
// Compare Schwarzschild frames with lookup tables vs the numerical integrator.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const views = [
  { name: 'schwarzschild-far', metric: 'schwarzschild', dist: 17.5, pitch: 0.068, style: 'cinema' },
  { name: 'schwarzschild-near', metric: 'schwarzschild', dist: 4, pitch: 0.6, style: 'cinema' },
  { name: 'schwarzschild-physics', metric: 'schwarzschild', dist: 17.5, pitch: 0.35, style: 'physics' },
  { name: 'kerr-control', metric: 'kerr', dist: 17.5, pitch: 0.068, spin: 0.6, style: 'cinema' }
];

function unpack(b64){
  return Buffer.from(b64, 'base64');
}
function stats(a, b){
  let sum = 0, max = 0, hot = 0;
  const n = a.length, pixels = n / 3;
  for(let i = 0; i < n; i += 3){
    const dr = a[i] - b[i], dg = a[i + 1] - b[i + 1], db = a[i + 2] - b[i + 2];
    sum += dr * dr + dg * dg + db * db;
    const mag = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
    if(mag > max) max = mag;
    if(mag > 32) hot++;
  }
  return { rmse: Math.sqrt(sum / n), max, hotFrac: hot / pixels };
}

(async()=>{
  const server = http.createServer((req, res) => {
    let name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
    if(name === 'favicon.ico'){ res.writeHead(204).end(); return; }
    if(name.includes('..') || name.startsWith('.')){ res.writeHead(403).end(); return; }
    try {
      const content = fs.readFileSync(path.join(root, name));
      res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
      res.end(content);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  const report = { viewport: [640, 360], samples: 24, results: [] };
  try {
    browser = await chromium.launch({
      headless: process.env.HEADFUL !== '1',
      executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)]
    });
    const api = process.env.API || 'webgl2';
    const capture = async tableOn => {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if(m.type() === 'error') errors.push(m.text()); });
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('gargantua_settings_v11', JSON.stringify({ speed: 0, ca: false, vig: false, bloomOn: true, cam: 'orbit' }));
      });
      const qs = '?nointro=1&quality=medium&api=' + api + (tableOn ? '' : '&table=0');
      await page.goto('http://127.0.0.1:' + server.address().port + '/' + qs);
      await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000 });
      const frames = {};
      for(const view of views){
        await page.evaluate(view => {
          ['boot', 'gear', 'ui', 'menu', 'toast', 'hud', 'bars', 'splitLab', 'splitLine'].forEach(id => {
            const el = document.getElementById(id);
            if(el) el.style.display = 'none';
          });
          Object.assign(settings, {
            metric: view.metric, spin: view.spin || 0, speed: 0, cam: 'orbit',
            style: view.style, compare: false, bundles: false, jets: false
          });
          yaw = 0.28; pitch = view.pitch; dist = view.dist; vyaw = vpitch = 0; intro = false;
          autoQuality = false; _steps = 130; diskTime = 0;
          applySettings();
          resetAccum();
        }, view);
        await page.waitForFunction(() => sampleCount >= 24, null, { timeout: 45000 });
        frames[view.name] = await page.evaluate(() => {
          frame(performance.now());
          const c = document.getElementById('c');
          const gl = c.getContext('webgl2');
          const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
          const pix = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pix);
          const rgb = new Uint8Array(w * h * 3);
          for(let y = 0; y < h; y++){
            const src = (h - 1 - y) * w * 4, dst = y * w * 3;
            for(let x = 0; x < w; x++){
              rgb[dst + x * 3] = pix[src + x * 4];
              rgb[dst + x * 3 + 1] = pix[src + x * 4 + 1];
              rgb[dst + x * 3 + 2] = pix[src + x * 4 + 2];
            }
          }
          let bin = '';
          for(let i = 0; i < rgb.length; i += 0x8000)
            bin += String.fromCharCode.apply(null, rgb.subarray(i, Math.min(i + 0x8000, rgb.length)));
          let mean = 0;
          for(let i = 0; i < rgb.length; i++) mean += rgb[i];
          return { w, h, b64: btoa(bin), mean: mean / rgb.length, api: renderer.api, software: isSoftwareGL };
        });
      }
      assert.deepEqual(errors, [], 'browser errors table=' + tableOn);
      await page.close();
      return frames;
    };
    const table = await capture(true);
    const numeric = await capture(false);
    if(process.env.OUTPUT_DIR) fs.mkdirSync(process.env.OUTPUT_DIR, { recursive: true });
    for(const view of views){
      const a = table[view.name], b = numeric[view.name];
      assert.equal(a.w, b.w);
      assert.equal(a.h, b.h);
      const pa = unpack(a.b64), pb = unpack(b.b64);
      const s = stats(pa, pb);
      assert(a.mean > 1 && b.mean > 1, view.name + ' capture was black');
      const row = { name: view.name, api: a.api, software: a.software, size: [a.w, a.h], rmse: s.rmse, max: s.max, hotFrac: s.hotFrac, meanTable: a.mean, meanNumeric: b.mean };
      report.results.push(row);
      if(process.env.OUTPUT_DIR){
        const writePpm = (name, buf) => {
          fs.writeFileSync(path.join(process.env.OUTPUT_DIR, name + '.ppm'), Buffer.concat([
            Buffer.from('P6\n' + a.w + ' ' + a.h + '\n255\n'), buf
          ]));
        };
        writePpm(view.name + '-table', pa);
        writePpm(view.name + '-numeric', pb);
      }
      if(view.name === 'kerr-control')
        assert(s.rmse < 1.5, view.name + ' should be unchanged by tables: RMSE ' + s.rmse);
      else {
        assert(s.rmse < 12, view.name + ' table vs numeric RMSE ' + s.rmse);
        assert(s.hotFrac < 0.06, view.name + ' hot fraction ' + s.hotFrac);
      }
      console.log(JSON.stringify(row));
    }
    if(process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2) + '\n');
  } finally {
    if(browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
