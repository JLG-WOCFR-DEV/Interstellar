#!/usr/bin/env node
'use strict';
// CPU-only F2 regression: execute the distributed generators and Blob source in a real thread.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {Worker: Thread} = require('node:worker_threads');
const {webcrypto} = require('node:crypto');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const generators = html.slice(html.indexOf('const _f32 ='), html.indexOf('/* ---------------- geodesic camera'));
const helpers = html.slice(html.indexOf('/* ---------------- asynchronous startup assets'), html.lastIndexOf('(async () => {'));
const bootstrap = html.slice(html.lastIndexOf('(async () => {'), html.lastIndexOf('</script>'));
const skyControl = html.slice(html.indexOf("  $('oSkyRes').addEventListener"), html.indexOf("  $('oExpo').addEventListener"));
const stars = fs.readFileSync(path.join(__dirname, '../stars.js'), 'utf8');

function memoryDB(){
  const entries = new Map(), reads = [], writes = [];
  let created = false;
  return {entries, reads, writes, open(name, version){
    assert.equal(name, 'gargantua'); assert.equal(version, 1);
    const request = {};
    queueMicrotask(() => {
      request.result = {
        objectStoreNames: {contains: name => created && name === 'assets'},
        createObjectStore(name){ assert.equal(name, 'assets'); created = true; },
        close(){},
        transaction(name, mode){
          assert.equal(name, 'assets');
          const tx = {objectStore: () => ({
            get(key){
              assert.equal(mode, 'readonly'); reads.push(key);
              const req = {};
              queueMicrotask(() => { req.onsuccess({target: {result: structuredClone(entries.get(key))}}); tx.oncomplete(); });
              return req;
            },
            put(value, key){
              assert.equal(mode, 'readwrite'); writes.push(key);
              queueMicrotask(() => { entries.set(key, structuredClone(value)); tx.oncomplete(); });
            }
          })};
          return tx;
        }
      };
      if(!created) request.onupgradeneeded();
      request.onsuccess();
    });
    return request;
  }};
}
function fixture(){
  const urls = new Map(), threads = new Set(), warnings = [], requests = [], messages = [], workerErrors = [], db = memoryDB();
  let serial = 0;
  class BrowserWorker {
    constructor(url){
      const prelude = `const {parentPort} = require('node:worker_threads');
        globalThis.self = globalThis;
        self.postMessage = (data, buffers) => {
          parentPort.postMessage(data, buffers);
          if(buffers.some(b => b.byteLength !== 0)) throw new Error('buffers were not transferred');
        };
        parentPort.on('message', data => self.onmessage({data}));\n`;
      this.thread = new Thread(prelude + urls.get(url), {eval: true});
      threads.add(this.thread);
      this.thread.on('message', data => { messages.push(data.kind); this.onmessage?.({data}); });
      this.thread.on('error', error => { workerErrors.push(error.message); this.onerror?.({preventDefault(){}}); });
    }
    postMessage(data, buffers = []){
      requests.push(data);
      this.thread.postMessage(data, buffers);
      assert(buffers.every(buffer => buffer.byteLength === 0), 'input buffers transferred');
    }
    terminate(){ threads.delete(this.thread); this.thread.terminate(); }
  }
  const context = vm.createContext({
    Float32Array, Int32Array, Uint32Array, Uint16Array, Uint8Array, TextEncoder, Math, atob,
    setTimeout, clearTimeout, performance, crypto: webcrypto, indexedDB: db, Worker: BrowserWorker,
    settings: {starPoints: true},
    Blob: class { constructor(parts){ this.source = parts.join(''); } },
    URL: {createObjectURL(blob){ const url = 'blob:' + serial++; urls.set(url, blob.source); return url; },
      revokeObjectURL(url){ urls.delete(url); }},
    console: {warn: (...args) => warnings.push(args)}, renderState: 'ready', renderer: null
  });
  context.window = context;
  vm.runInContext(stars + '\n' + generators + '\n' + helpers, context);
  function target(){
    const calls = [];
    const renderer = {calls, assetsReady: false, lost: false, contextLost(){ return this.lost; },
      destroy(){ this.lost = true; }, setSky(value){ calls.push(['sky', value]); },
      setTables(value){ calls.push(['tables', value]); }};
    context.renderer = renderer;
    return renderer;
  }
  return {context, target, db, requests, messages, workerErrors, urls, warnings, threads};
}
function equalData(a, b){
  assert.equal(a.byteLength, b.byteLength);
  assert(Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength)), 'generator bytes identical');
}
function equalSky(a, b){
  for(const kind of ['full', 'diffuse']){
    if(b[kind] === null){ assert.equal(a[kind], null); continue; }
    assert.equal(a[kind].length, b[kind].length);
    a[kind].forEach((level, i) => equalData(level.data, b[kind][i].data));
  }
  if(b.points === null) assert.equal(a.points, null);
  else equalData(a.points, b.points);
}
function verifyStarBins(c, atlas){
  const {cubeFace, packStarBins, STAR_GRID} = vm.runInContext('({cubeFace, packStarBins, STAR_GRID})', c);
  const cell = v => Math.max(0, Math.min(STAR_GRID-1, Math.floor((v+1)*STAR_GRID/2)));
  const contains = (data, coords, face, s, t) => {
    const header = 4*((face*STAR_GRID+cell(t))*STAR_GRID+cell(s));
    for(let i=data[header]; i<data[header+1]; i++){
      if(coords[4*i] === Math.fround(s) && coords[4*i+1] === Math.fround(t)) return true;
    }
    return false;
  };
  const coords = new Float32Array(atlas.buffer), bin = atob(c.STARS_B64);
  for(let i=0; i<c.STAR_COUNT; i++){
    const o = 6*i;
    const ra = (((bin.charCodeAt(o)<<8)|bin.charCodeAt(o+1))/65536)*360 * Math.PI/180;
    const dec = ((((bin.charCodeAt(o+2)<<8)|bin.charCodeAt(o+3))/65536)-0.5)*180 * Math.PI/180;
    const dir = [Math.cos(dec)*Math.cos(ra), Math.sin(dec), Math.cos(dec)*Math.sin(ra)];
    assert(contains(atlas, coords, ...cubeFace(dir)), 'missing catalogue point ' + i);
  }
  const corner = packStarBins([{dir:[1, 0.997, 0.996], rgb:[1, 1, 1]}]);
  const st = new Float32Array(corner.buffer);
  assert(contains(corner, st, 0, -0.996, -0.997), 'point on the dominant face');
  assert(contains(corner, st, 2, 1/0.997, 0.996/0.997), 'point extends across the +Y seam');
  assert(contains(corner, st, 4, 1/0.996, -0.997/0.996), 'point extends across the +Z seam');
  console.log('ok    E5: ' + c.STAR_COUNT + ' catalogue points, three-face corner, ' + atlas.byteLength + ' atlas bytes');
}

async function testMilkyWay(expectedSky){
  const f = fixture(), c = f.context;
  const pixels = Uint8ClampedArray.of(24, 40, 80, 255, 215, 160, 96, 255, 32, 18, 16, 255, 120, 72, 50, 255);
  const params = {width: 2, height: 2, format: 'image/webp', gamma: 4, max: 2.62, sha256: 'a'.repeat(64)};
  let decodes = 0, closed = 0, failure = null;
  Object.assign(c, {
    MILKY_WAY_PARAMS: params, MILKY_WAY_B64: 'AA==',
    async createImageBitmap(blob, options){
      decodes++;
      assert.equal(options.colorSpaceConversion, 'none');
      assert.equal(options.premultiplyAlpha, 'none');
      if(failure) throw new Error(failure);
      return {width: 2, height: 2, close(){ closed++; }};
    },
    document: {createElement: () => ({getContext: () => ({
      drawImage(){},
      getImageData: () => ({data: pixels})
    })})}
  });
  const expected = c.bakeSky(64, c.STARS_B64, c.STAR_COUNT, {w: 2, h: 2, data: pixels, lut: c.milkyWayLut(params.gamma, params.max)}, true);
  const verifySky = (target, sky) => {
    assert(target.assetsReady);
    equalSky(target.calls[0][1], sky);
  };
  const reload = () => vm.runInContext('milkyWayLoad = undefined;', c);
  const cold = f.target(); await c.loadRendererAssets(cold, 64, false);
  verifySky(cold, expected);
  assert(!Buffer.from(expected.diffuse[0].data.buffer).equals(Buffer.from(expectedSky.diffuse[0].data.buffer)), 'the NASA sky replaces the diffuse procedural band');
  equalData(expected.points, expectedSky.points);
  assert.deepEqual(f.messages, ['sky']);
  assert.equal(f.requests[0].milkyWay.data.byteLength, 0);
  assert.equal(c.milkyWayStatus.source, 'nasa');
  const nasaKey = f.db.writes[0];
  assert.match(f.db.entries.get(nasaKey).skyBackground, /^nasa:a{16}:/);

  const warm = f.target(); await c.loadRendererAssets(warm, 64, false);
  verifySky(warm, expected);
  assert.equal(decodes, 1, 'the page decodes the image only once');
  assert.equal(f.requests.length, 1, 'cached NASA sky bypasses Worker');
  f.db.entries.get(nasaKey).skyBackground = 'procedural';
  const repaired = f.target(); await c.loadRendererAssets(repaired, 64, false);
  verifySky(repaired, expected);
  assert.equal(f.requests.length, 2, 'cached sky with a mismatched source is regenerated');

  reload(); c.MILKY_WAY_B64 = 'AQ=='; params.sha256 = 'b'.repeat(64);
  const revised = f.target(); await c.loadRendererAssets(revised, 64, false);
  verifySky(revised, expected);
  const revisedKey = f.db.writes.at(-1);
  assert.notEqual(revisedKey, nasaKey, 'new image checksum invalidates NASA sky');
  assert.equal(closed, 2);

  reload(); failure = 'image decode failed';
  const fallback = f.target(); await c.loadRendererAssets(fallback, 64, false);
  verifySky(fallback, expectedSky);
  assert.equal(c.milkyWayStatus.source, 'procedural');
  assert.equal(c.milkyWayStatus.reason, failure);
  const fallbackKey = f.db.writes.at(-1);
  assert.notEqual(fallbackKey, revisedKey, 'decode fallback has a separate cache entry');
  assert.equal(f.db.entries.get(fallbackKey).skyBackground, 'procedural');
  assert.equal(f.requests.at(-1).milkyWay, undefined);

  reload(); failure = null;
  f.db.entries.delete(revisedKey);
  let transferred = false;
  c.Worker = class {
    postMessage(request, buffers){
      assert.equal(buffers[0], request.milkyWay.data.buffer);
      structuredClone(request, {transfer: buffers});
      assert.equal(request.milkyWay.data.byteLength, 0);
      transferred = true;
      queueMicrotask(() => this.onerror({preventDefault(){}}));
    }
    terminate(){}
  };
  const main = f.target(); await c.loadRendererAssets(main, 64, false);
  verifySky(main, expected);
  assert(transferred, 'the main-thread fallback runs after input transfer');
  assert.equal(f.db.writes.at(-1), revisedKey, 'successful decode bypasses the procedural cache');
  assert.equal(f.warnings.length, 1);
  assert.deepEqual(f.workerErrors, []);

  reload();
  let finishDecode, lateBitmapClosed = false, readback = false;
  c.createImageBitmap = () => new Promise(resolve => { finishDecode = resolve; });
  c.document = {createElement(){ readback = true; }};
  c.setTimeout = (fn, ms) => setTimeout(fn, ms === 4000 ? 0 : ms);
  const timedOut = f.target(); await c.loadRendererAssets(timedOut, 64, false);
  verifySky(timedOut, expectedSky);
  assert.equal(c.milkyWayStatus.source, 'procedural');
  assert.match(c.milkyWayStatus.reason, /4000 ms/);
  finishDecode({close(){ lateBitmapClosed = true; }});
  await new Promise(setImmediate);
  assert(lateBitmapClosed && !readback, 'late bitmap is discarded after the timeout');
}

(async () => {
  const f = fixture(), c = f.context, first = f.target();
  // First image and boot dismissal precede even the attempt to read IndexedDB.
  const order = [], timers = [];
  const boot = {classList: {add(value){ assert.equal(value, 'hide'); order.push('hide'); }}, style: {}};
  const init = vm.createContext({renderer: null, canvas: {}, renderState: 'loading', settings: {}, _qs: new URLSearchParams(), navigator: {gpu: {}},
    innerWidth: 640, innerHeight: 360, isSoftwareGPU: false, PRESETS: {}, performance,
    $: id => id === 'boot' ? boot : {style: {}},
    createGPURenderer: async () => ({resize(){}, setTables(){}, assetsReady: undefined}),
    applyUrlPhysics(){}, clampOrbitDist(){}, wireMenu(){}, applyUrlCamera(){}, syncKerrRows(){}, syncSplitUi(){},
    hdrMode: () => 0, applySettings(){}, setMenuOpen(){}, revealScene(){}, bootReadyT: 0,
    createQualityPilot: () => ({}),
    frame(){ order.push('draw'); assert.equal(init.renderer.assetsReady, false); },
    loadRendererAssets(){ order.push('assets'); },
    failRendering(reason){ assert.fail(reason); }, setTimeout(fn, ms){ timers.push({fn, ms}); }});
  await vm.runInContext(bootstrap, init);
  assert.deepEqual(order, ['draw', 'hide']);
  timers.find(t => t.ms === 0).fn();
  assert.deepEqual(order, ['draw', 'hide', 'assets']);

  const expectedSky = c.bakeSky(64, undefined, undefined, null, true), expectedTables = c.buildSchwarzschildTables();
  verifyStarBins(c, expectedSky.points);
  await testMilkyWay(expectedSky);
  let ticks = 0;
  const heartbeat = setInterval(() => ticks++, 1);
  try { await c.loadRendererAssets(first, 64, true); }
  finally { clearInterval(heartbeat); }
  assert(first.assetsReady); assert(ticks > 0, 'main event loop runs during asset generation');
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.messages, ['sky', 'tables'], 'both results came from the real Worker');
  assert.deepEqual(f.workerErrors, []);
  assert.equal(f.requests[0].starsB64, c.STARS_B64);
  assert.equal(first.calls[0][0], 'sky'); assert.equal(first.calls[1][0], 'tables');
  equalSky(first.calls[0][1], expectedSky);
  for(const name of ['defl', 'apsis', 'inv']) equalData(first.calls[1][1][name].data, expectedTables[name].data);
  assert.equal(f.urls.size, 0); assert.equal(f.threads.size, 0);
  assert.match(f.db.writes[0], /^[a-f0-9]{64}$/);

  const warm = f.target();
  await c.loadRendererAssets(warm, 64, true);
  assert(warm.assetsReady); assert.equal(f.requests.length, 1, 'warm cache bypasses Worker');
  const numeric = f.target();
  await c.loadRendererAssets(numeric, 64, false);
  assert(numeric.assetsReady); assert.deepEqual(numeric.calls.map(c => c[0]), ['sky'], '?table=0 ignores cached tables');
  c.settings.starPoints = false;
  await c.loadRendererAssets(numeric, 64, false);
  const baked = c.bakeSky(64);
  equalSky(numeric.calls.at(-1)[1], baked);
  assert.equal(baked.points, null, 'the baked sky needs no atlas');
  assert.equal(baked.diffuse, null, 'the baked sky needs no separate diffuse cube');
  assert.notDeepEqual(baked.full[0].data, expectedSky.full[0].data, 'the baked sky keeps the magnitude cutoff');
  assert.notEqual(f.db.writes[0], f.db.writes.at(-1), 'star mode has a separate asset cache entry');
  c.settings.starPoints = true;
  const otherResolution = f.target();
  await c.loadRendererAssets(otherResolution, 128, false);
  assert(otherResolution.assetsReady); assert.equal(f.requests.at(-1).tables, false);
  assert.notEqual(f.db.writes[0], f.db.writes.at(-1), 'resolution invalidates cache');

  const stored = f.db.entries.get(f.db.writes[0]);
  stored.sky.diffuse[0].data = new Uint16Array(4);
  const repaired = f.target(); await c.loadRendererAssets(repaired, 64, true);
  assert(repaired.assetsReady);
  assert.equal(f.requests.at(-1).sky, true); assert.equal(f.requests.at(-1).tables, false, 'malformed cached sky is regenerated without rebuilding valid tables');
  f.db.entries.get(f.db.writes.at(-1)).sky.points = new Uint32Array(4);
  const missingAtlas = f.target(); await c.loadRendererAssets(missingAtlas, 64, true);
  assert(missingAtlas.assetsReady);
  assert.equal(f.requests.at(-1).sky, true); assert.equal(f.requests.at(-1).tables, false, 'an incomplete atlas is regenerated');
  const oldKey = f.db.writes.at(-1);
  vm.runInContext('bakeSky = (' + c.bakeSky.toString().replace('const CH =', '/* generation revision */ const CH =') + ');', c);
  const revised = f.target(); await c.loadRendererAssets(revised, 64, false);
  assert(revised.assetsReady); assert.notEqual(f.db.writes.at(-1), oldKey, 'generator code invalidates cache');
  const codeKey = f.db.writes.at(-1);
  c.STARS_B64 = c.STARS_B64.slice(0, -4) + 'AAAA';
  const catalog = f.target(); await c.loadRendererAssets(catalog, 64, false);
  assert(catalog.assetsReady); assert.notEqual(f.db.writes.at(-1), codeKey, 'star catalog invalidates cache');

  // No Worker and denied cache/hash APIs: fallback is deferred and still produces both assets.
  c.Worker = undefined; c.crypto = undefined;
  c.indexedDB = {open(){ throw new Error('storage denied'); }};
  assert.equal(await c.cachedAssets('denied'), null);
  for(const event of ['onerror', 'onblocked']){
    c.indexedDB = {open(){ const req = {}; queueMicrotask(() => req[event]()); return req; }};
    assert.equal(await c.cachedAssets('unavailable'), null, event + ' is silent');
  }
  c.indexedDB = {open(){
    const req = {result: {objectStoreNames: {contains: () => false}, createObjectStore(){ throw new Error('upgrade denied'); }}};
    queueMicrotask(() => req.onupgradeneeded()); return req;
  }};
  assert.equal(await c.cachedAssets('upgrade'), null, 'upgrade failure is silent');
  c.indexedDB = {open(){
    const req = {result: {close(){}, transaction(){ throw new Error('transaction denied'); }}};
    queueMicrotask(() => req.onsuccess()); return req;
  }};
  assert.equal(await c.cachedAssets('quota', {sky: expectedSky}), null, 'write failure is silent');
  c.testSky = expectedSky; c.testTables = expectedTables;
  vm.runInContext('bakeSky = () => globalThis.testSky; buildSchwarzschildTables = () => globalThis.testTables;', c);
  const fallback = f.target(), pending = c.loadRendererAssets(fallback, 64, true);
  assert.equal(fallback.calls.length, 0, 'fallback yields before CPU work');
  await pending; assert(fallback.assetsReady); assert.equal(fallback.calls.length, 2);

  // A Worker may die after delivering the sky; only missing tables are recomputed.
  c.Worker = class {
    postMessage(){ setTimeout(() => { this.onmessage({data: {kind: 'sky', value: expectedSky}});
      assert.equal(c.renderer.assetsReady, false); this.onerror({preventDefault(){}}); }, 0); }
    terminate(){}
  };
  const partial = f.target(); await c.loadRendererAssets(partial, 64, true);
  assert(partial.assetsReady); assert.deepEqual(partial.calls.map(c => c[0]), ['sky', 'tables']);

  let started;
  const workerStarted = new Promise(resolve => { started = resolve; });
  c.Worker = class {postMessage(){ started(); } terminate(){} };
  const cancelled = f.target(), loading = c.loadRendererAssets(cancelled, 64, true);
  await workerStarted; cancelled.destroy(); await loading;
  assert.equal(cancelled.calls.length, 0, 'destroy cancels uploads and fallback');
  assert.equal(cancelled.assetsReady, false);
  assert.equal(f.urls.size, 0); assert.equal(f.warnings.length, 1); assert.deepEqual(f.workerErrors, []);

  const race = fixture(), ctx = race.context, renderer = race.target(), workers = [];
  let changeSky;
  Object.assign(ctx, {
    crypto: undefined, settings: {skyRes: 64}, _qs: new URLSearchParams(),
    $: () => ({addEventListener: (event, handler) => { assert.equal(event, 'change'); changeSky = handler; }}),
    saveSettings(){},
    Worker: class {
      constructor(){ this.terminations = 0; workers.push(this); }
      postMessage(request){ this.request = request; }
      terminate(){ this.terminations++; }
      deliver(kind, value){ this.onmessage({data: {kind, value}}); }
    }
  });
  vm.runInContext(skyControl, ctx);
  const selectSky = value => changeSky({target: {value: String(value)}});
  const startup = ctx.loadRendererAssets(renderer, 64);
  await Promise.resolve();
  selectSky(128);
  await Promise.resolve();
  const [initial, replacement] = workers;
  assert.equal(initial.terminations, 1, 'changing resolution stops the startup Worker');
  assert.equal(replacement.request.skyRes, 128);
  assert.equal(replacement.request.tables, true, 'unfinished startup tables are still requested');
  const newSky = {full: [{w: 128}]};
  replacement.deliver('sky', newSky);
  assert.equal(renderer.assetsReady, false, 'sky alone does not complete startup');
  replacement.deliver('tables', expectedTables);
  initial.deliver('sky', expectedSky);
  initial.deliver('tables', expectedTables);
  await startup;
  assert.deepEqual(renderer.calls, [['sky', newSky], ['tables', expectedTables]], 'late startup messages and fallback cannot replace the new assets');
  assert.equal(renderer.assetsReady, true);

  selectSky(256);
  await Promise.resolve();
  selectSky(64);
  await Promise.resolve();
  const [, , superseded, latest] = workers;
  assert.equal(superseded.terminations, 1);
  assert.equal(latest.request.tables, false, 'changing the sky does not rebuild installed tables');
  assert.equal(renderer.calls.length, 2, 'the current sky remains installed during generation');
  latest.deliver('sky', expectedSky);
  superseded.deliver('sky', {full: [{w: 256}]});
  assert.deepEqual(renderer.calls.at(-1), ['sky', expectedSky]);
  assert.equal(renderer.calls.length, 3);
  assert.equal(renderer.assetsReady, true);
  assert.equal(race.urls.size, 0);
  assert.equal(race.warnings.length, 1);
  console.log('ok    F2/E4: first draw before assets, procedural and NASA Worker/main parity, cache hit/invalidation, table=0, fallback, cancellation and latest sky selection');
})().catch(e => { console.error(e); process.exitCode = 1; });
