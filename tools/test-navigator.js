'use strict';
// Headless check of the destination menu in both web editions, at desktop and
// phone sizes: cards, steps, keys, and a pill that covers no other control;
// at the Sun, its three options (activity, loops, corona); among the Pillars of
// Creation, its views, its keys and the way back.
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

// The Sun's options as each edition shows and stores them.
function sunOptions([edition, set]) {
  const ids = edition === 'rust' ? ['sunActivity', 'sunLoops', 'sunCorona'] : ['oSunActivity', 'oSunLoops', 'oSunCorona'];
  const [activity, loops, corona] = ids.map(id => document.getElementById(id));
  if (set) {
    activity.value = String(set[0]);
    loops.checked = set[1];
    corona.checked = set[2];
    for (const el of [activity, loops, corona]) el.dispatchEvent(new Event('change'));
  }
  const shown = edition === 'rust' ? !activity.hidden && !loops.hidden && !corona.hidden
    : document.getElementById('sunRow').classList.contains('open');
  let stored;
  if (edition === 'rust') {
    const s = JSON.parse(window.gargantua.settings());
    stored = [s.sun_activity, s.sun_loops, s.sun_corona];
  } else {
    stored = [settings.sunActivity, settings.sunLoops, settings.sunCorona];
  }
  return { shown, stored, ui: [Number(activity.value), loops.checked, corona.checked] };
}

async function visit(browser, url, options, [width, height], edition) {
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

  // The shots of the place: each answers at its centre and moves the camera.
  const shots = () => page.$$eval('.nav-shots button', els => els.map(el => {
    el.scrollIntoView({ inline: 'center' });
    const r = el.getBoundingClientRect();
    return { id: el.dataset.shot, hit: document.elementFromPoint(r.x + r.width/2, r.y + r.height/2) === el, on: el.hasAttribute('aria-current') };
  }));
  const seen = await shots();
  assert.deepEqual(seen.map(s => s.id), ['wide', 'gas', 'edge', 'flyby', 'fall', 'burst', 'ship', 'cabin']);
  assert.ok(seen.every(s => s.hit && !s.on), JSON.stringify(seen));
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['gas'], 'J first leaves the view the place opens on');
  await page.click('.nav-shots [data-shot="edge"]');
  await page.waitForFunction(edition => (edition === 'rust' ? JSON.parse(gargantua.camera_orbit()).dist : dist) < 4.7, edition, { timeout: 20000 });
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['edge']);
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['flyby'], 'J takes the next shot');
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['fall']);
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['burst']);
  // The loop of the shot rises later: E tears one off now, and only one.
  await page.keyboard.press('e');
  assert.equal(await page.textContent('#toast'), 'Éruption');
  await page.keyboard.press('e');
  assert.equal(await page.textContent('#toast'), 'Éruption en cours');
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['ship']);
  await page.waitForFunction(edition => (edition === 'rust' ? JSON.parse(gargantua.settings()).cam : settings.cam) === 'ship', edition);
  await at('gargantua');
  await page.waitForTimeout(2500);
  assert.deepEqual(errors, [], 'errors behind the ship');
  await page.keyboard.press('j');
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['cabin']);
  await page.waitForFunction(edition => (edition === 'rust' ? JSON.parse(gargantua.settings()).cam : settings.cam) === 'cabin', edition);
  await at('gargantua');
  await page.waitForTimeout(2500);
  assert.deepEqual(errors, [], 'errors aboard the ship');

  await page.click('.nav-here');
  const cards = await page.$$eval('.nav-card', els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { id: el.dataset.id, top: Math.round(r.top), inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      picture: getComputedStyle(el.querySelector('.nav-shot')).backgroundImage.startsWith('url("data:image/webp') };
  }));
  assert.deepEqual(cards.map(c => c.id), ['gargantua', 'planet', 'ice', 'sun', 'nebula']);
  assert.ok(cards.every(c => c.inside && c.picture), JSON.stringify(cards));
  // On a wide screen the five places fit on one row.
  if (width >= 1200) assert.equal(new Set(cards.map(c => c.top)).size, 1, JSON.stringify(cards));
  await page.click('.nav-card[data-id="planet"]');
  await at('planet');
  assert.equal(await open(), false, 'a choice closes the menu');
  const over = await shots();
  assert.deepEqual(over.map(s => s.id), ['arrival', 'tour', 'clouds', 'sea', 'sea-cabin']);
  assert.ok(over.every(s => s.hit), JSON.stringify(over));
  await page.click('.nav-shots [data-shot="sea"]');
  await page.waitForTimeout(1500);
  assert.deepEqual(errors, [], 'errors on the way down to the sea');
  await page.click('.nav-shots [data-shot="sea-cabin"]');
  await page.waitForTimeout(1500);
  assert.deepEqual(errors, [], 'errors aboard, over the sea');
  await page.click('.nav-shots [data-shot="tour"]');
  await page.waitForTimeout(1500);
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['tour']);
  assert.deepEqual(errors, [], 'errors on the guided flight');
  // The frozen planet: its own views, down between the clouds.
  await page.click('.nav-step[data-step="1"]');
  await at('ice');
  assert.deepEqual((await shots()).map(s => s.id), ['ice-arrival', 'ice-tour', 'ice-cliffs', 'ice-ground', 'ice-cabin']);
  await page.click('.nav-shots [data-shot="ice-cliffs"]');
  await page.waitForTimeout(2500);
  await at('ice');
  assert.deepEqual(errors, [], 'errors over the ice');
  await page.click('.nav-step[data-step="1"]');
  await at('sun');
  // The Sun's own pipeline compiles and draws without a WebGPU error.
  await page.waitForTimeout(2500);
  assert.deepEqual(errors, [], 'errors at the Sun');
  // Its options show there, start at their defaults, and are stored when set.
  let o = await page.evaluate(sunOptions, [edition]);
  assert.deepEqual(o, { shown: true, stored: [1, true, true], ui: [1, true, true] }, 'Sun options at the Sun');
  o = await page.evaluate(sunOptions, [edition, [2, false, false]]);
  assert.deepEqual(o.stored, [2, false, false], 'Sun options stored');
  await page.waitForTimeout(500);
  o = await page.evaluate(sunOptions, [edition, [0, true, true]]);
  assert.deepEqual(o.stored, [0, true, true], 'Sun options stored');
  await page.waitForTimeout(500);
  assert.deepEqual(errors, [], 'errors with the Sun options');
  // The Pillars of Creation: carved on the first visit, then drawn, without error.
  await page.click('.nav-step[data-step="1"]');
  await at('nebula');
  assert.deepEqual((await shots()).map(s => s.id), ['nebula-face', 'nebula-tour', 'nebula-heads', 'nebula-jet', 'nebula-cluster']);
  await page.waitForTimeout(2500);
  const tells = () => page.evaluate(edition => edition === 'rust' ? gargantua.telemetry() : document.getElementById('hud').textContent, edition);
  assert.match(await tells(), /PILIERS DE LA CRÉATION[^]*Couleurs conventionnelles/, 'what is true of the picture is told');
  assert.deepEqual(errors, [], 'errors among the pillars');
  await page.click('.nav-shots [data-shot="nebula-tour"]');
  await page.waitForTimeout(1500);
  assert.deepEqual((await shots()).filter(s => s.on).map(s => s.id), ['nebula-tour']);
  // A walking key takes over from the flight, and S walks: it saves no picture.
  await page.evaluate(() => document.activeElement?.blur());
  const [far] = (await tells()).match(/[\d,]+ années/);
  await page.keyboard.down('s'); await page.waitForTimeout(700); await page.keyboard.up('s');
  await page.waitForTimeout(600);
  const [walked] = (await tells()).match(/[\d,]+ années/);
  await page.waitForTimeout(600);
  assert.equal((await tells()).match(/[\d,]+ années/)[0], walked, 'the flight gave way');
  assert.notEqual(walked, far, 'S walks back');
  assert.deepEqual(errors, [], 'errors on the flight among the pillars');
  await page.click('.nav-step[data-step="1"]');
  await at('gargantua');
  assert.equal((await page.evaluate(sunOptions, [edition])).shown, false, 'Sun options only at the Sun');

  await page.keyboard.press('m');
  await at('planet');
  // The keys follow the letter, not its place: AZERTY prints M beside L.
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'Semicolon', bubbles: true })));
  await at('gargantua');
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { key: 'm', code: 'Semicolon', bubbles: true })));
  // Arrows and +/- move the camera around every place.
  if (edition === 'js') for (const cam of ['planet', 'sun', 'nebula', 'ship', 'cabin']) {
    const eye = () => page.evaluate(cam => { const c = { planet: planetCam, sun: sunCam, nebula: nebulaCam, ship: shipCam, cabin: cabinCam }[cam]; return [c.yaw, c.pitch, c.dist]; }, cam);
    await page.evaluate(cam => { setCameraMode(cam); glide = null; }, cam);
    const before = await eye();
    for (const key of ['ArrowRight', 'ArrowUp', '+']) await page.keyboard.press(key);
    const after = await eye();
    assert.ok(after[0] > before[0] && after[1] > before[1] && after[2] < before[2], `${cam}: ${before} -> ${after}`);
  }
  if (edition === 'js') await page.evaluate(() => travel('gargantua'));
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

// VA1: board the tracked ship (6.2 Rs), reload from its URL, and return to the previous chase pose.
async function testBoarding(browser, url, edition) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => window.gargantuaReady);
  await page.waitForSelector('.nav');

  const snap = () => page.evaluate(edition => {
    if (edition === 'rust') {
      const s = JSON.parse(window.gargantua.settings());
      const v = JSON.parse(window.gargantua.view_state());
      const h = window.gargantua.heard();
      return { cam: s.cam, aboard: v.aboard, hyaw: v.hyaw, hpitch: v.hpitch, hdist: v.hdist, cyaw: v.cyaw, cdist: v.cdist, load: h[5], inside: h[1] > 0, url: location.href };
    }
    return { cam: settings.cam, aboard: shipAboard, hyaw: shipCam.yaw, hpitch: shipCam.pitch, hdist: shipCam.dist, cyaw: cabinCam.yaw, cdist: cabinCam.dist, load: 0.5 + 0.5 * Math.sin(0.29 * diskTime), inside: pilots(), url: location.href };
  }, edition);

  const btn = edition === 'rust' ? '#dockBoard' : '#boardBtn';
  assert.equal(await page.isVisible(btn), false, `${edition}: no board button away from the ship`);
  await page.click('.nav-shots [data-shot="ship"]');
  await page.waitForFunction(edition => (edition === 'rust' ? JSON.parse(gargantua.settings()).cam : settings.cam) === 'ship', edition);
  await page.evaluate(edition => {
    if (edition === 'rust') window.gargantua.apply_view(JSON.stringify({ hyaw: -0.92, hpitch: 0.24, hdist: 0.21 }));
    else { glide = null; Object.assign(shipCam, { yaw: -0.92, pitch: 0.24, dist: 0.21 }); syncViewUrl(); }
  }, edition);
  const ext = await snap();
  assert.equal(ext.cam, 'ship');
  assert.equal(ext.aboard, false);
  assert.equal(await page.isVisible(btn), true, `${edition}: board button visible in ship mode`);

  // Board via keyboard (C) and wait for the rendered frame to reflect `inside`
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('c');
  await page.waitForFunction(edition => (edition === 'rust' ? window.gargantua.heard()[1] > 0 : pilots()), edition, { timeout: 10000 });
  const aboard1 = await snap();
  assert.equal(aboard1.cam, 'ship');
  assert.equal(aboard1.aboard, true);
  assert.equal(aboard1.inside, true);
  assert.ok(Math.abs(aboard1.hyaw - -0.92) < 1e-3 && Math.abs(aboard1.hdist - 0.21) < 1e-3, 'chase pose kept');
  const u1 = new URL(aboard1.url);
  assert.equal(u1.searchParams.get('cam'), 'ship');
  assert.equal(u1.searchParams.get('aboard'), '1');

  // Turn head and zoom while aboard
  for (const key of ['ArrowRight', 'ArrowRight', '+']) await page.keyboard.press(key);
  const aboard2 = await snap();
  assert.ok(Math.abs(aboard2.cyaw) > 0.01 && aboard2.cdist < aboard1.cdist, `${edition}: head steered while aboard`);
  assert.ok(Math.abs(aboard2.hyaw - -0.92) < 1e-3, `${edition}: chase pose untouched while aboard`);

  // Reload from URL and verify boarded state + chase pose are restored
  const reloadUrl = aboard2.url;
  await page.goto(reloadUrl);
  await page.evaluate(() => window.gargantuaReady);
  await page.waitForFunction(edition => (edition === 'rust' ? window.gargantua.heard()[1] > 0 : pilots()), edition, { timeout: 10000 });
  const reloaded = await snap();
  assert.equal(reloaded.cam, 'ship', `${edition}: cam after URL reload`);
  assert.equal(reloaded.aboard, true, `${edition}: aboard after URL reload`);
  assert.equal(reloaded.inside, true, `${edition}: inside after URL reload`);
  assert.ok(Math.abs(reloaded.cyaw - aboard2.cyaw) < 5e-3, `${edition}: cyaw restored (${reloaded.cyaw} vs ${aboard2.cyaw})`);
  assert.ok(Math.abs(reloaded.hyaw - -0.92) < 5e-3 && Math.abs(reloaded.hdist - 0.21) < 5e-3, `${edition}: chase pose restored`);

  // Exit via button -> back to exterior chase pose
  await page.click(btn);
  await page.waitForFunction(edition => (edition === 'rust' ? window.gargantua.heard()[1] === 0 : !pilots()), edition, { timeout: 10000 });
  const back = await snap();
  assert.equal(back.cam, 'ship');
  assert.equal(back.aboard, false);
  assert.equal(back.inside, false);
  assert.ok(Math.abs(back.hyaw - -0.92) < 5e-3 && Math.abs(back.hdist - 0.21) < 5e-3, `${edition}: chase pose after exit`);
  assert.equal(new URL(back.url).searchParams.get('aboard'), null, `${edition}: aboard cleared in URL`);
  assert.deepEqual(errors, [], `${edition}: errors during boarding`);
  await page.close();
}

(async () => {
  const server = await serve(), base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ARGS });
  try {
    for (const [name, url, options] of [['rust', '/web/', '#btnOptions'], ['js', '/?nointro=1', '#gear']]) {
      for (const size of [[1440, 810], [390, 844]]) {
        await visit(browser, base + url, options, size, name);
        console.log(`ok    navigator ${name} ${size.join('x')}`);
      }
      await testBoarding(browser, base + url, name);
      console.log(`ok    boarding ${name} (VA1 URL reload + return)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
