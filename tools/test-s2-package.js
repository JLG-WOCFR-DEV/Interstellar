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
const dest = path.join(root, 'artifacts/gargantua-j3');
const pack = spawnSync(process.execPath, [path.join(root, 'tools/package-j3.js')], {
  encoding: 'utf8', cwd: root
});
assert.equal(pack.status, 0, pack.stderr || pack.stdout);
const listed = ['index.html', 'stars.js', 'DEMARRER.txt', 'manifest.json'];
for (const f of listed) assert.ok(fs.existsSync(path.join(dest, f)), f);
const man = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8'));
assert.equal(man.version, '1.1.0');
assert.equal(man.jalon, 'J3');
for (const file of ['index.html', 'stars.js']) {
  const hex = createHash('sha256').update(fs.readFileSync(path.join(dest, file))).digest('hex');
  assert.equal(man.files[file], hex);
}
assert.equal(fs.readFileSync(path.join(dest, 'index.html'), 'utf8'), fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
assert.match(fs.readFileSync(path.join(dest, 'DEMARRER.txt'), 'utf8'), /python3 -m http.server/);
const html = fs.readFileSync(path.join(dest, 'index.html'), 'utf8');
assert.match(html, /RENDER_VER = 'v1\.1\.0'/);
assert.ok(!html.includes('node_modules'));
assert.ok(!fs.existsSync(path.join(dest, 'package.json')));

process.env.DISTRIBUTION_DIR = dest;
const o = F.options('browser', { ...process.env, QUALITY: 'low', API: 'webgl2', WIDTH: '640', HEIGHT: '360', TABLE: '0' });
o.views = [];
(async () => {
  const run = await H.start(o);
  try {
    const context = await run.browser.newContext({ viewport: { width: 640, height: 360 } });
    const page = await H.openApp(run, o, 'webgl2', true, false, context);
    const out = await page.evaluate(() => {
      applyNamedPreset('pair');
      const u = viewUrl();
      return {
        compare: settings.compare,
        hrefCompare: u.searchParams.get('compare'),
        api: renderer.api,
        ver: /v1\.1\.0/.test(renderer.api)
      };
    });
    assert.equal(out.compare, true);
    assert.equal(out.hrefCompare, '1');
    assert.equal(out.ver, true);
    H.check(page);
    await context.close();
    console.log(JSON.stringify({ ok: 'S2 package', directory: dest, files: man.files, boot: out }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
