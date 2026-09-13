#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const F = require('./fixtures');
const H = require('./browser-harness');

const root = path.join(__dirname, '..');
const dest = path.join(root, 'artifacts/gargantua-ux1');
const outDir = path.join(root, 'docs/validation/ux/U8');
fs.mkdirSync(outDir, { recursive: true });

const pack = spawnSync(process.execPath, [path.join(root, 'tools/package-ux1.js')], {
  encoding: 'utf8', cwd: root
});
assert.equal(pack.status, 0, pack.stderr || pack.stdout);
const listed = ['index.html', 'stars.js', 'DEMARRER.txt', 'manifest.json'];
for (const f of listed) assert.ok(fs.existsSync(path.join(dest, f)), f);
const man = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8'));
assert.equal(man.version, '1.1.0');
assert.equal(man.jalon, 'UX1');
for (const file of ['index.html', 'stars.js']) {
  const hex = createHash('sha256').update(fs.readFileSync(path.join(dest, file))).digest('hex');
  assert.equal(man.files[file], hex);
}
assert.equal(fs.readFileSync(path.join(dest, 'index.html'), 'utf8'), fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
assert.match(fs.readFileSync(path.join(dest, 'DEMARRER.txt'), 'utf8'), /python3 -m http.server/);
assert.match(fs.readFileSync(path.join(dest, 'DEMARRER.txt'), 'utf8'), /UX1/);
const html = fs.readFileSync(path.join(dest, 'index.html'), 'utf8');
assert.match(html, /RENDER_VER = 'v1\.1\.0'/);
assert.match(html, /function warmGL2\(/);
assert.ok(!html.includes('node_modules'));
assert.ok(!fs.existsSync(path.join(dest, 'package.json')));
assert.ok(!fs.existsSync(path.join(dest, 'tools')));

process.env.DISTRIBUTION_DIR = dest;
const o = F.options('browser', { ...process.env, QUALITY: 'low', API: 'webgl2', WIDTH: '1280', HEIGHT: '720', TABLE: '0' });
o.views = [];
(async () => {
  const run = await H.start(o);
  try {
    const context = await run.browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await H.openApp(run, o, 'webgl2', true, false, context);
    const boot = await page.evaluate(() => {
      applyNamedPreset('pair');
      const u = viewUrl();
      return {
        compare: settings.compare,
        hrefCompare: u.searchParams.get('compare'),
        api: renderer.api,
        ver: /v1\.1\.0/.test(renderer.api),
        fromDist: !location.pathname.includes('node_modules')
      };
    });
    assert.equal(boot.compare, true);
    assert.equal(boot.hrefCompare, '1');
    assert.equal(boot.ver, true);

    await page.evaluate(() => { navigator.clipboard.writeText = async (s) => { window.__copied = s; }; copyViewLink(); });
    const link = await page.evaluate(() => window.__copied);
    assert.ok(String(link).includes('nointro=1'));
    assert.ok(String(link).includes('compare=1'));

    await page.evaluate(() => {
      settings.compare = false;
      applySettings();
      for (let i = 0; i < 16; i++) frame(i * 16);
    });
    await page.locator('#gear').click();
    const menu = await page.evaluate(() => ({
      preset: document.activeElement.id,
      headings: [...document.querySelectorAll('#menu h3')].map(s => s.textContent.trim()),
      details: [...document.querySelectorAll('#menu details summary')].map(s => s.textContent.trim())
    }));
    assert.equal(menu.preset, 'oPreset');
    assert.ok(menu.headings.includes('Vue'));
    assert.ok(menu.headings.includes('Image'));
    assert.ok(menu.headings.includes('Garder'));
    assert.ok(menu.headings.includes('Physique'));
    assert.ok(menu.details.includes('Caméra'));
    assert.ok(menu.details.includes('Graphismes'));

    await page.screenshot({ path: path.join(outDir, 'dist-menu-1280.png'), type: 'png' });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { setMenuOpen(true); });
    const mobile = await page.evaluate(() => {
      const menuBox = document.getElementById('menu').getBoundingClientRect();
      const hint = document.getElementById('ui');
      return {
        menuW: menuBox.width,
        menuH: menuBox.height,
        hintText: hint ? hint.textContent : '',
        linkHidden: document.getElementById('linkRow').hidden
      };
    });
    assert.ok(mobile.menuW <= 390);
    assert.ok(mobile.menuH > 40);
    await page.screenshot({ path: path.join(outDir, 'dist-menu-390.png'), type: 'png' });

    H.check(page);
    await context.close();
    const report = { ok: 'U8 package', directory: dest, files: man.files, boot, menu, mobile };
    fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
