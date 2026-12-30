'use strict';
// Headless check of the sounds in both web editions, on the samples that leave
// the page: nothing until asked, the ship aboard, a dead stop outside, the air of
// the planets once down in it, silence in pause and once switched off. Nothing reaches the speakers.
// Build the Rust edition first (npm run build:web).
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const ARGS = ['--no-sandbox', '--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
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

// Level of the last third of a second: whole, and above 150 Hz, where only the ship is.
const levels = page => page.evaluate(async () => {
  const { context, output } = window.gargantuaSound;
  if (!output || context.state !== 'running') return [0, 0];
  if (!window.meters) {
    window.meters = [0, 150].map(f => {
      const meter = context.createAnalyser(), high = context.createBiquadFilter(), more = context.createBiquadFilter();
      meter.fftSize = 16384;
      for (const filter of [high, more]) { filter.type = 'highpass'; filter.frequency.value = f; }
      output.connect(high).connect(more).connect(meter);
      return meter;
    });
    await new Promise(go => setTimeout(go, 500));
  }
  return window.meters.map(meter => {
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    return Math.sqrt(data.reduce((sum, x) => sum + x*x, 0)/data.length);
  });
});

async function visit(browser, url, edition) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => window.gargantuaReady);
  await page.waitForSelector('.nav');
  const pressed = () => page.getAttribute('#btnSound', 'aria-pressed');
  for (const width of [390, 960]) {
    await page.setViewportSize({ width, height: 540 });
    const within = await page.evaluate(() => {
      const el = document.querySelector('#btnSound'), r = el.getBoundingClientRect();
      return r.right <= innerWidth && el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
    });
    assert.ok(within, `the button answers at its centre, ${width} wide`);
  }
  await page.click('.nav-shots [data-shot="cabin"]');
  assert.equal(await pressed(), 'false', 'off at first');
  assert.equal(await page.evaluate(() => window.gargantuaSound.context), null, 'and nothing made for it');
  await page.click('#btnSound');
  assert.equal(await pressed(), 'true');
  await page.waitForFunction(() => window.gargantuaSound.output, null, { timeout: 20000 });
  // The sound goes with the image, which may still be compiling.
  const reach = async test => {
    let level;
    for (let i = 0; i < 50 && !(level && test(level)); i++) { await page.waitForTimeout(400); level = await levels(page); }
    return level;
  };
  await reach(level => level[1] > 0.002);
  await page.waitForTimeout(1500);
  const ship = await levels(page);
  assert.ok(ship[0] > 0.008 && ship[1] > 0.002, `aboard: ${ship}`);
  const compare = () => page.evaluate(() => document.querySelector('#compare, #oCompare').click());
  await compare();
  if (edition === 'js') await page.click('#comparisonWarning [value="enable"]');
  const split = await reach(level => level[1] < ship[1]/12);
  assert.ok(split[1] < ship[1]/12, `hidden cockpit in comparison: ${split}, aboard ${ship}`);
  await compare();
  assert.ok((await reach(level => level[1] > ship[1]/3))[1] > ship[1]/3, 'back from comparison');
  await page.click('.nav-shots [data-shot="ship"]');
  const space = await reach(level => level[1] < ship[1]/12);
  assert.ok(space[1] < ship[1]/12, `outside: ${space}, aboard ${ship}`);
  // Nothing where a planet is seen from space; wind, waves and ice down there.
  const planets = [];
  for (const [place, low] of [['planet', 'sea'], ['ice', 'ice-cliffs'], ['sand', 'sand-dunes']]) {
    await page.click('.nav-here');
    await page.click(`.nav-card[data-id="${place}"]`);
    const far = await reach(level => level[0] < ship[0]/30);
    assert.ok(far[0] < ship[0]/30, `${place} from space: ${far}`);
    if (place === 'planet') {
      // The organ is the one thing heard from space, and only when asked for.
      const pull = () => page.evaluate(() => document.querySelector('#organ, #oOrgan').click());
      await pull();
      const organ = await reach(level => level[1] > ship[1]/8);
      assert.ok(organ[1] > ship[1]/8, `organ: ${organ}, aboard ${ship}`);
      await pull();
      const after = await reach(level => level[0] < ship[0]/30);
      assert.ok(after[0] < ship[0]/30, `organ off: ${after}`);
      planets.push(organ, after);
    }
    await page.click(`.nav-shots [data-shot="${low}"]`);
    const air = await reach(level => level[1] > ship[1]/3);
    assert.ok(air[1] > ship[1]/3, `${low}: ${air}, aboard ${ship}`);
    planets.push(far, air);
  }
  // Among the Pillars of Creation an ambience, which leaves with them.
  await page.click('.nav-here');
  await page.click('.nav-card[data-id="nebula"]');
  const adrift = await reach(level => level[0] > ship[0]/8);
  assert.ok(adrift[0] > ship[0]/8, `nebula: ${adrift}, aboard ${ship}`);
  await page.click('.nav-here');
  await page.click('.nav-card[data-id="planet"]');
  const left = await reach(level => level[0] < ship[0]/30);
  assert.ok(left[0] < ship[0]/30, `past the nebula: ${left}`);
  planets.push(adrift, left);
  await page.click('.nav-here');
  await page.click('.nav-card[data-id="gargantua"]');
  await page.click('.nav-shots [data-shot="cabin"]');
  await page.waitForTimeout(2500);
  const back = await levels(page);
  assert.ok(back[1] > ship[1]/3, `aboard again: ${back}`);
  await page.click(edition === 'rust' ? '#playback' : '#pause');
  await page.waitForTimeout(850);
  const paused = await levels(page);
  assert.ok(paused[0] < ship[0]/30, `in pause: ${paused}`);
  await page.click(edition === 'rust' ? '#playback' : '#pause');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('u');
  assert.equal(await pressed(), 'false', 'U switches it off');
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.gargantuaSound.context.state), 'suspended');
  assert.deepEqual(errors, []);
  await page.close();
  return [ship, split, space, ...planets, back, paused].map(x => x.map(y => y.toFixed(4)).join('/')).join('  ');
}

(async () => {
  const server = await serve(), base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ARGS });
  try {
    // Side by side: most of it is waiting for sounds to fade.
    await Promise.all([['rust', '/web/'], ['js', '/?nointro=1']].map(async ([name, url]) => console.log(`ok    sounds ${name}: aboard, split, outside, ocean from space, with the organ, without, at sea, ice alike, nebula, after it, back, paused ${await visit(browser, base + url, name)}`)));
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
