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
  const legacy = rendererSource(before, start, end);
  let legacyRenderer = legacy;
  function patch(from, to){
    assert.equal(legacyRenderer.split(from).length, 2, 'reference renderer anchor: '+from.split('\n')[0]);
    legacyRenderer = legacyRenderer.replace(from, () => to);
  }
  // The reference renderer predates the 144-byte scene uniform (fx block);
  // zeroed extra fields keep the new scene features off on both sides.
  patch('const sceneUB = device.createBuffer({ size: 128, usage: ubUsage });', 'const sceneUB = device.createBuffer({ size: 144, usage: ubUsage });');
  patch('const sceneData = new Float32Array(32);', 'const sceneData = new Float32Array(36);');
  // Use the same scene resources and bindings on both sides. The reference
  // still runs its own accumulation, bloom and final pass.
  patch(rendererSource(legacy, '  const sampSky', '  const ubUsage'),
    '  const assets = createSceneAssets(device, hdr);\n  const {blackTex} = assets;\n');
  patch('  let skyTex = null;\n  let blackTex = null;', '  let cssHeight = 1;');
  patch('  const sceneLayout  = pScene.getBindGroupLayout(0);\n', '');
  patch(rendererSource(legacy, '  const sceneGroups', '  const accBG'),
    '  const {sceneBG, invalidateSkyBG} = createBindGroupCache(device, {pScene, pAccum, pFinal, sampClamp, sceneUB, wUB, finalUB, fxUB, targets, assets});\n');
  patch(rendererSource(legacy, '  {\n    blackTex =', '  function pass'), '');
  patch('for(const tex of new Set([skyTex, blackTex, deflTex, apsisTex, invTexGpu])) tex?.destroy();', 'assets.destroy();');
  patch(rendererSource(legacy, '    setSky(', '    cacheInfo:'),
    '    setSky(sky){ assets.uploadSky(sky); invalidateAssets(); },\n' +
    '    setTables(tables){ if(assets.setTables(tables)) invalidateAssets(); },\n');
  patch('  function drawFinal(', '  function invalidateAssets(){\n' +
    '    invalidateSkyBG(); rayCache.invalidate(); sceneHeld = false; resetAccum();\n' +
    '  }\n\n  function drawFinal(');
  patch('    resize(cssW, cssH){', '    resize(cssW, cssH){\n      cssHeight = Math.max(1, cssH);');
  patch('state.bundles?1:0; ub[30]', '(state.bundles?1:-1)*sc.height/cssHeight; ub[30]');
  patch('ub[31]=tableReady;', 'ub[31]=assets.tableReady;');
  patch('[tableReady, state.steps', '[assets.tableReady, state.steps');
  const sceneSupport = rendererSource(current, 'function createSceneAssets', 'async function createBloomChain');
  html = html.replace(rendererSource(html, start, end), () => sceneSupport + legacyRenderer);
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
