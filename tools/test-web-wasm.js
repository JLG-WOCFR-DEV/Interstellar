'use strict';
// Headless check of the Rust/WASM WebGPU entry point (web/index.html + web/pkg).
// Build first with tools/build-web.sh. Runs Playwright's headless Chromium on
// the real GPU (Vulkan through ANGLE) and checks:
//   - WebGPU starts on a hardware adapter, the Worker-baked assets upload, and
//     no WebGPU validation error is reported;
//   - the image is a lit disk around a dark shadow;
//   - with the same deterministic frame sequence, the storage-buffer ray cache
//     (GPUI Fast's layout) gives the same pixels as the attachment cache;
//   - input (drag) moves the camera.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const web = path.join(__dirname, '..', 'web');
const W = 640, H = 360;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(web, p === '/' ? 'index.html' : p);
    if (!file.startsWith(web + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function openPage(browser, url, query) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url + '/?' + query);
  const t0 = Date.now();
  await page.evaluate(() => window.gargantuaReady);
  const bootMs = Date.now() - t0;
  const assetsMs = await page.evaluate(() => window.gargantuaAssets);
  const status = page.locator('#status');
  // It may still say that shaders are compiling: seconds with a cold driver cache.
  await status.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  assert.equal(await status.isVisible(), false, 'startup overlay must disappear after boot');
  assert.equal(await status.evaluate(el => getComputedStyle(el).backdropFilter), 'none',
    'the startup overlay must never blur the entire canvas');
  page.testErrors = errors;
  page.timing = { bootMs, assetsMs };
  return page;
}

// Same frame times on every page, so the camera, jitter and accumulation match.
// The app skips a frame while two are still on the GPU: give it again until it
// is drawn, or a busy GPU would leave each page with its own number of samples.
async function runFrames(page, from, count) {
  const drawn = await page.evaluate(async ([from, count]) => {
    const frames = () => JSON.parse(window.gargantua.stats()).frames;
    const start = frames(), end = performance.now() + 30000;
    for (let i = 0; i < count; i++) {
      while (frames() === start + i && performance.now() < end) {
        window.gargantua.frame(from + i * 16);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    return frames() - start;
  }, [from, count]);
  assert.equal(drawn, count, 'frames were lost');
}

async function snapshot(page) {
  return page.evaluate(async () => {
    const s = await window.gargantua.snapshot();
    const d = s.data, w = s.width, h = s.height;
    let sum = 0, lit = 0, center = 0, centerN = 0;
    const r = Math.min(w, h) * 0.04;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sum += l;
      if (l > 24) lit++;
      if (Math.hypot(x - w / 2, y - h * 0.4) < r) { center += l; centerN++; }
    }
    let hash = 2166136261;
    for (let i = 0; i < d.length; i++) hash = Math.imul(hash ^ d[i], 16777619) >>> 0;
    return { w, h, format: s.format, mean: sum / (w * h), lit: lit / (w * h), center: center / centerN,
      hash, data: Array.from(d) };
  });
}

function diff(a, b) {
  let max = 0, total = 0, n = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 4 === 3) continue;
    const d = Math.abs(a[i] - b[i]);
    max = Math.max(max, d); total += d; n++;
  }
  return { max, mean: total / n };
}

async function main() {
  if (!fs.existsSync(path.join(web, 'pkg', 'gargantua_web_bg.wasm'))) {
    throw new Error('web/pkg missing: run tools/build-web.sh first');
  }
  const server = await serve();
  const url = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
      '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan'],
  });
  try {
    const fixed = 'manual=1&quality=high&raycache=1&metric=kerr&spin=0.6';
    const results = {};
    for (const cache of ['auto', 'storage']) {
      const page = await openPage(browser, url, fixed + (cache === 'storage' ? '&cache=storage' : ''));
      const fallback = await page.evaluate(async () => (await navigator.gpu.requestAdapter())?.info?.isFallbackAdapter);
      assert.notEqual(fallback, true, 'software WebGPU adapter');
      await runFrames(page, 1000, 24);
      const stats = JSON.parse(await page.evaluate(() => window.gargantua.stats()));
      const shot = await snapshot(page);
      results[cache] = { page, stats, shot };
      if (process.env.WEB_WASM_DUMP) fs.writeFileSync(path.join(process.env.WEB_WASM_DUMP, cache + '.rgba'), Buffer.from(shot.data));
      console.log(`${cache.padEnd(7)} boot ${page.timing.bootMs} ms, assets ${page.timing.assetsMs.toFixed(0)} ms ` +
        `(bake ${JSON.stringify(stats.assets.bakeMs, (k, v) => typeof v === 'number' ? Math.round(v) : v)}), ` +
        `cache ${stats.cache.layout} used=${stats.cache.used} builds=${stats.cache.builds} shades=${stats.cache.shades}, ` +
        `${shot.w}x${shot.h} ${shot.format} mean=${shot.mean.toFixed(1)} lit=${(shot.lit * 100).toFixed(1)}% center=${shot.center.toFixed(1)}`);
      assert.deepEqual(page.testErrors, [], 'page errors');
      assert.deepEqual(stats.gpuErrors, [], 'WebGPU validation errors');
      assert(stats.assets.ready, 'assets not ready');
      assert.deepEqual(stats.out, [W, H], 'canvas size');
      assert(stats.cache.supported, 'ray cache unsupported');
      assert(stats.cache.used && stats.cache.builds >= 1 && stats.cache.shades >= 1, 'ray cache not used');
      if (cache === 'storage') assert.equal(stats.cache.layout, 'storage');
      else assert.notEqual(stats.cache.layout, 'storage', 'auto layout fell back to storage');
      assert(shot.mean > 8 && shot.lit > 0.02, 'image too dark');
      // The disk crosses the middle; the shadow sits just above it.
      assert(shot.center < shot.mean * 0.25, 'no dark shadow above the disk');
    }

    const d = diff(results.auto.shot.data, results.storage.shot.data);
    console.log(`storage vs ${results.auto.stats.cache.layout}: max |Δ| = ${d.max}, mean |Δ| = ${d.mean.toFixed(4)}`);
    assert.equal(d.max, 0, 'storage cache differs from the attachment cache');

    // Input: a drag rotates the camera, so the image changes.
    const page = results.auto.page;
    const before = results.auto.shot.hash;
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();
    await page.mouse.move(W / 2 + 120, H / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await runFrames(page, 1000 + 24 * 16, 12);
    const after = await snapshot(page);
    assert.notEqual(after.hash, before, 'drag did not move the camera');

    await Promise.all(Object.values(results).map(({ page }) => page.close()));

    // Free-running requestAnimationFrame loop, for an indicative frame rate.
    const live = await openPage(browser, url, 'quality=high&metric=kerr&spin=0.6');
    await live.waitForTimeout(3000);
    const ls = JSON.parse(await live.evaluate(() => window.gargantua.stats()));
    console.log(`rAF loop: ${ls.frames} frames, ${ls.fps.toFixed(1)} img/s, scene ${ls.scene.join('x')}, ${ls.adapter}`);
    assert(ls.frames > 30, 'rAF loop stalled');
    // The quality pilot times frames on the GPU whenever the adapter can.
    const stamps = await live.evaluate(async () =>
      (await navigator.gpu.requestAdapter({powerPreference:'high-performance'}))?.features.has('timestamp-query'));
    console.log(`GPU timing: ${ls.gpuTiming ?? 'none'}, pilot ${ls.pilotSource} ${ls.pilotMedianMs?.toFixed(2) ?? '–'} ms`);
    if (stamps) {
      assert.equal(ls.gpuTiming, 'timestamps', 'timestamp-query not used');
      assert(ls.pilotSource === 'gpu' && ls.pilotMedianMs > 0, 'pilot not fed GPU times');
    }
    const playback = live.getByRole('button', {name:'Mettre en pause'});
    await playback.click();
    assert.equal(await live.evaluate(() => JSON.parse(window.gargantua.settings()).paused), true);
    await live.getByRole('button', {name:'Reprendre la lecture'}).press('Space');
    assert.equal(await live.evaluate(() => JSON.parse(window.gargantua.settings()).paused), false);
    // The paused Schwarzschild view uses the direct Cinema pipeline with tables.
    await live.locator('#metric').selectOption('schwarzschild');
    await live.getByRole('button', {name:'Mettre en pause'}).click();
    await live.evaluate(() => window.gargantua.frame(performance.now()));
    assert((await snapshot(live)).lit > 0.02, 'Schwarzschild Cinema failed to draw');
    assert.deepEqual(live.testErrors, [], 'page errors (rAF)');
    assert.deepEqual(JSON.parse(await live.evaluate(() => window.gargantua.stats())).gpuErrors, [],
      'WebGPU validation errors (rAF and Schwarzschild Cinema)');
    console.log('web wasm: ok');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
