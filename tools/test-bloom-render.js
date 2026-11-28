#!/usr/bin/env node
'use strict';
// F5: compare post-processing against the pre-F5 renderer, using the CURRENT
// scene/cache shaders on both sides so independent scene work cannot mask a
// bloom regression. Both phases use WebGPU, as in test-v1-render.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {execFileSync} = require('node:child_process');
const F = require('./fixtures'), H = require('./browser-harness');
const root = path.join(__dirname, '..');
const reference = process.env.BASELINE || '318612d';
const before = execFileSync('git', ['show', reference+':index.html'], {cwd:root, encoding:'utf8', maxBuffer:20000000});
const current = fs.readFileSync(path.join(process.env.DISTRIBUTION_DIR || root, 'index.html'), 'utf8');
function rendererSource(html, start, end){
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert(a >= 0 && b > a, 'renderer boundaries');
  return html.slice(a, b);
}
function referencePost(){
  let html = current;
  const start = '/* ---------------- WebGPU renderer', end = '/* ---------------- UI + main';
  // The reference renderer predates the 144-byte scene uniform (fx block);
  // zeroed extra fields keep the new scene features off on both sides.
  const legacyRenderer = rendererSource(before, start, end)
    .replace('const sceneUB = device.createBuffer({ size: 128, usage: ubUsage });', 'const sceneUB = device.createBuffer({ size: 144, usage: ubUsage });')
    .replace('const sceneData = new Float32Array(32);', 'const sceneData = new Float32Array(36);')
    // The current scene shader samples a sky cubemap (E2): upload and bind the
    // baked cube faces in the reference renderer too.
    .replace('    skyTex = blackTex;\n  }', '    skyTex = blackTex;\n  }\n  const blackCube = device.createTexture({ size: [1,1,6], format: hdr, usage: GPUTextureUsage.TEXTURE_BINDING });')
    .replace('size: [levels[0].w, levels[0].h], format: hdr, mipLevelCount: levels.length,', 'size: [levels[0].w, levels[0].h, 6], format: hdr, mipLevelCount: levels.length,')
    .replace('const padded = padHalfRows(lv.data, lv.w, lv.h);', 'const padded = padHalfRows(lv.data, lv.w, lv.h*6);')
    .replace('{ bytesPerRow: padded.bytesPerRow },\n        { width: lv.w, height: lv.h }', '{ bytesPerRow: padded.bytesPerRow, rowsPerImage: lv.h },\n        { width: lv.w, height: lv.h, depthOrArrayLayers: 6 }')
    .replace('{ binding: 1, resource: viewOf(starsOn ? skyTex : blackTex) },', "{ binding: 1, resource: (starsOn && skyTex !== blackTex ? skyTex : blackCube).createView({ dimension: 'cube' }) },");
  for(const marker of ['const blackCube', 'depthOrArrayLayers: 6', "dimension: 'cube'", 'lv.h*6'])
    assert(legacyRenderer.includes(marker), 'reference renderer cube patch: '+marker);
  html = html.replace(rendererSource(html, start, end), () => legacyRenderer);
  // The final pass gained a Catmull-Rom upscale (E3, from the Mac branch):
  // both sides use the current one so the comparison still isolates bloom.
  for(const name of ['BRIGHT','BLUR']){
    const re = new RegExp('const WGSL_'+name+' = `[\\s\\S]*?`;');
    const shader = before.match(re);
    assert(shader, 'reference post shader '+name);
    html = html.replace(re, () => shader[0]);
  }
  return html;
}
(async()=>{
  const o = F.options('browser', {...process.env, BASELINE:undefined, SAMPLES:process.env.SAMPLES || '12'});
  const names = ['schwarzschild-far','schwarzschild-near','kerr-far','kerr-near','kerr-high-spin','kerr-zero-physics','kerr-high-physics'];
  o.views = names.map(name => ({...F.catalog.find(v=>v.name === name), expo:.0625, bloomOn:true, ghost:true, ca:true, vig:true}));
  const frames = new Map(), report = {referencePost:reference, scene:'working-tree on both sides', runs:[], results:[]};
  for(const phase of ['before','after']){
    const run = await H.start(o);
    report.runs.push({phase,...run.metadata});
    try {
      for(const [width,height] of [[320,180],[640,360]]){
        const options = F.options('browser', {...process.env, BASELINE:undefined, SAMPLES:String(o.samples),
          WIDTH:String(width), HEIGHT:String(height)});
        // A fixed viewport keeps canvas presentation separate from the comparison.
        const context = await run.browser.newContext({viewport:{width,height},deviceScaleFactor:o.dpr});
        if(phase === 'before'){
          const html = referencePost();
          await context.route(run.url+'/**', async route=>{
            const pathname = new URL(route.request().url()).pathname;
            if(pathname === '/' || pathname === '/index.html') await route.fulfill({status:200, contentType:'text/html', body:html});
            else await route.continue();
          });
        }
        for(const api of o.apis){
          const page = await H.openApp(run, options, api, true, o.table, context);
          report.runs.at(-1).hardware = page.testHardware;
          for(const ana of [false,true]) for(const v of o.views){
            await H.prepare(page, options, {...v,ana});
            const r = await H.render(page, o.samples, true), pixels = Buffer.from(r.b64, 'base64');
            assert.deepEqual([r.w,r.h],[width,height],'fixture canvas dimensions');
            const key = `${api}-${v.name}-${width}-ana${Number(ana)}`;
            if(phase === 'before') frames.set(key, pixels);
            else {
              const difference = H.imageStats(frames.get(key), pixels);
              report.results.push({api, name:v.name, width, height, ana, ...difference});
            }
            if(process.env.OUTPUT_DIR){
              fs.mkdirSync(process.env.OUTPUT_DIR, {recursive:true});
              fs.writeFileSync(path.join(process.env.OUTPUT_DIR, `${phase}-${key}.ppm`), Buffer.concat([Buffer.from(`P6\n${r.w} ${r.h}\n255\n`),pixels]));
            }
          }
          H.check(page);
          await page.close();
        }
        await context.close();
      }
    } finally { await run.close(); }
  }
  H.writeReport(report);
  console.log(JSON.stringify(report.results));
  const failures = report.results.filter(r=>!(r.rmse < 2));
  assert.equal(failures.length, 0, 'F5 appearance RMSE < 2: '+JSON.stringify(failures));
})().catch(e=>{console.error(e);process.exitCode=1;});
