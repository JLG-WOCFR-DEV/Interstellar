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
  html = html.replace(rendererSource(html, start, end), () => rendererSource(before, start, end));
  // The streak has replaced the reference's blur.
  for(const [name, now] of [['BRIGHT','BRIGHT'],['BLUR','STREAK'],['FINAL','FINAL']]){
    const at = n => new RegExp('const WGSL_'+n+' = `[\\s\\S]*?`;'), re = at(now);
    const shader = before.match(at(name));
    assert(shader, 'reference post shader '+name);
    html = html.replace(re, () => shader[0]);
  }
  return adaptSceneContract(html);
}
// The reference renderer predates the E1/E2/E6 scene contract: a 176-byte
// uniform, a cubemap sky and bindings 6/7 (diffuse sky, star grid) 8 (volume noise) and 9
// (light among the gas).
// Upload the current cube levels, feed it empty point-star inputs and bake the
// same volumes.
function adaptSceneContract(html){
  const noiseBake = rendererSource(current, 'async function bakeVolumeNoise', 'function createSceneAssets');
  const blackCube = '(device.__blackCube ||= device.createTexture({size:[1,1,6], format:hdr, usage:GPUTextureUsage.TEXTURE_BINDING}))';
  const patches = [
    ['const sceneUB = device.createBuffer({ size: 128, usage: ubUsage });',
     'const sceneUB = device.createBuffer({ size: 176, usage: ubUsage });'],
    ['const sceneData = new Float32Array(32);', 'const sceneData = new Float32Array(44);'],
    ['ub[23]=state.spin||0;', 'ub[23]=state.spin||0; ub.set(diskSpinConstants(ub[23]), 40);'],
    ['const padded = padFloatRows(src, w, h);', 'const padded = {data:src, bytesPerRow:w*16};'],
    ['      size: [levels[0].w, levels[0].h], format: hdr, mipLevelCount: levels.length,',
     '      size: [levels[0].w, levels[0].h, 6], format: hdr, mipLevelCount: levels.length,'],
    ['      const padded = padHalfRows(lv.data, lv.w, lv.h);\n      device.queue.writeTexture(\n        { texture: tex, mipLevel: i },\n        padded.data,\n        { bytesPerRow: padded.bytesPerRow },\n        { width: lv.w, height: lv.h }',
     '      const padded = padHalfRows(lv.data, lv.w, lv.h*6);\n      device.queue.writeTexture(\n        { texture: tex, mipLevel: i },\n        padded.data,\n        { bytesPerRow: padded.bytesPerRow, rowsPerImage: lv.h },\n        { width: lv.w, height: lv.h, depthOrArrayLayers: 6 }'],
    ['        { binding: 1, resource: viewOf(starsOn ? skyTex : blackTex) },',
     '        { binding: 1, resource: (starsOn && skyTex !== blackTex ? skyTex : ' + blackCube + ').createView({dimension:\'cube\'}) },'],
    ['        { binding: 5, resource: viewOf(invTexGpu) }\n      ]',
     '        { binding: 5, resource: viewOf(invTexGpu) },\n' +
     '        { binding: 6, resource: ' + blackCube + '.createView({dimension:\'cube\'}) },\n' +
     '        { binding: 7, resource: (device.__emptyStarGrid ||= (() => { const t = device.createTexture({size:[1,1,6], format:\'rgba32uint\', usage:GPUTextureUsage.TEXTURE_BINDING}); return t.createView({dimension:\'2d-array\'}); })()) },\n' +
     '        { binding: 8, resource: device.__noise.createView() },\n        { binding: 9, resource: device.__gasLight.createView() },\n        { binding: 10, resource: (device.__gasGlow ||= gasLightTexture(device)).createView() },\n        { binding: 11, resource: device.__cells.createView() }\n      ]'],
    ['  const sceneLayout  = pScene.getBindGroupLayout(0);',
     noiseBake + '\n  device.__noise = await bakeVolumeNoise(device, code => device.createShaderModule({code}));\n  device.__cells = await bakeVolumeNoise(device, code => device.createShaderModule({code}), \'cells\');\n' +
     '  device.__gasLight = await bakeGasLight(device, device.createShaderModule({code:WGSL_SCENE}), device.__noise, gasLightTexture(device));\n' +
     '  const sceneLayout  = pScene.getBindGroupLayout(0);'],
    ["mipmapFilter:'linear', addressModeU:'repeat', addressModeV:'clamp-to-edge' });",
     "mipmapFilter:'linear', addressModeU:'repeat', addressModeV:'repeat', addressModeW:'repeat' });"]
  ];
  for(const [from, to] of patches){
    assert.equal(html.split(from).length, 2, 'reference scene contract patch: ' + from.slice(0, 50));
    html = html.replace(from, () => to);
  }
  return html;
}
// Two blooms are compared here, on one scene. The banks of gas shade each other
// in it since MA8 (a_bank_of_gas_casts_its_shadow_outwards); on both sides they
// keep the even light under which the limit below was set.
function evenlyLit(html){
  const shaded = 'let reached = mix(0.08, 1.5, shade)*against;';
  assert.equal(html.split(shaded).length, 2, 'light among the gas');
  return html.replace(shaded, 'let reached = 1.0;');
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
        options.pointStars = 0; // The reference renderer only draws the baked sky.
        // A fixed viewport keeps canvas presentation separate from the comparison.
        const context = await run.browser.newContext({viewport:{width,height},deviceScaleFactor:o.dpr});
        const html = evenlyLit(phase === 'before' ? referencePost() : current);
        await context.route(run.url+'/**', async route=>{
          const pathname = new URL(route.request().url()).pathname;
          if(pathname === '/' || pathname === '/index.html') await route.fulfill({status:200, contentType:'text/html', body:html});
          else await route.continue();
        });
        for(const api of o.apis){
          const page = await H.openApp(run, options, api, true, o.table, context);
          report.runs.at(-1).hardware = page.testHardware;
          // Later than the reference: the film's glare among the gas (checked by
          // near_gas_hdr_and_two_scales), the two scales of the scene itself and
          // the edge of the shadow (edge_of_the_shadow_without_dots).
          if(phase === 'after') await page.evaluate(()=>{ filmLook = false; twoScales = false; shadowRing = false; });
          for(const v of o.views){
            await H.prepare(page, options, {...v,ana:false});
            const r = await H.render(page, o.samples, true), pixels = Buffer.from(r.b64, 'base64');
            assert.deepEqual([r.w,r.h],[width,height],'fixture canvas dimensions');
            const key = `${api}-${v.name}-${width}`;
            if(phase === 'before') frames.set(key, pixels);
            else {
              const difference = H.imageStats(frames.get(key), pixels);
              report.results.push({api, name:v.name, width, height, ...difference});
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
