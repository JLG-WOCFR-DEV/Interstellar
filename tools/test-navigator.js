'use strict';
// Headless check of the destination menu in both web editions, at desktop and
// phone sizes: cards, steps, keys, and a pill that covers no other control.
// Build the Rust edition first (npm run build:web).
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const ARGS = ['--no-sandbox', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
  '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan'];

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function visit(browser, url, options, [width, height]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => window.gargantuaReady);
  await page.waitForSelector('.nav');
  const at = id => page.waitForFunction(id => document.querySelector('.nav').dataset.at === id, id, { timeout: 5000 });
  const open = () => page.evaluate(() => !document.querySelector('.nav-panel').hidden);
  await at('gargantua');

  // Each control of the page answers at its own centre, the pill included.
  const covered = await page.evaluate(selectors => selectors.filter(selector => {
    const el = document.querySelector(selector), r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
    return !el.contains(top);
  }), [options, '.nav-here', '.nav-step[data-step="1"]', '.nav-step[data-step="-1"]']);
  assert.deepEqual(covered, [], 'controls covered or off screen');

  await page.click('.nav-here');
  const cards = await page.$$eval('.nav-card', els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { id: el.dataset.id, top: Math.round(r.top), inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      picture: getComputedStyle(el.querySelector('.nav-shot')).backgroundImage.startsWith('url("data:image/webp') };
  }));
  assert.deepEqual(cards.map(c => c.id), ['gargantua', 'planet', 'wormhole', 'sun']);
  assert.ok(cards.every(c => c.inside && c.picture), JSON.stringify(cards));
  // On a wide screen the four places fit on one row.
  if (width >= 1200) assert.equal(new Set(cards.map(c => c.top)).size, 1, JSON.stringify(cards));
  await page.click('.nav-card[data-id="planet"]');
  await at('planet');
  assert.equal(await open(), false, 'a choice closes the menu');
  await page.click('.nav-step[data-step="1"]');
  await at('wormhole');
  await page.click('.nav-step[data-step="1"]');
  await at('sun');
  // The Sun's own pipeline compiles and draws without a WebGPU error.
  await page.waitForTimeout(2500);
  assert.deepEqual(errors, [], 'errors at the Sun');
  await page.click('.nav-step[data-step="1"]');
  await at('gargantua');

  await page.keyboard.press('m');
  await at('planet');
  await page.keyboard.press('m');
  await at('gargantua');
  await page.keyboard.press('n');
  assert.equal(await open(), true, 'N opens the menu');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await at('planet');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('n');
  await page.keyboard.press('Escape');
  assert.equal(await open(), false, 'Escape closes the menu');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const server = await serve(), base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ARGS });
  try {
    for (const [name, url, options] of [['rust', '/web/', '#btnOptions'], ['js', '/?nointro=1', '#gear']]) {
      for (const size of [[1440, 810], [390, 844]]) {
        await visit(browser, base + url, options, size);
        console.log(`ok    navigator ${name} ${size.join('x')}`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
