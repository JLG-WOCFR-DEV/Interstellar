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
const stars = fs.readFileSync(path.join(__dirname, '../stars-hyg.js'), 'utf8');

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
    postMessage(data){ requests.push(data); this.thread.postMessage(data); }
    terminate(){ threads.delete(this.thread); this.thread.terminate(); }
  }
  const context = vm.createContext({
    Float32Array, Int32Array, Uint32Array, Uint16Array, Uint8Array, TextEncoder, Math, atob,
    setTimeout, clearTimeout, crypto: webcrypto, indexedDB: db, Worker: BrowserWorker,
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

(async () => {
  const f = fixture(), c = f.context, first = f.target();
  // First image and boot dismissal precede even the attempt to read IndexedDB.
  const order = [], timers = [];
  const boot = {classList: {add(value){ assert.equal(value, 'hide'); order.push('hide'); }}, style: {}};
  const init = vm.createContext({renderer: null, canvas: {}, renderState: 'loading', POINT_STARS: 1, settings: {}, _qs: new URLSearchParams(), navigator: {gpu: {}},
    innerWidth: 640, innerHeight: 360, isSoftwareGPU: false, PRESETS: {}, performance,
    $: id => id === 'boot' ? boot : {style: {}},
    createGPURenderer: async () => ({resize(){}, setTables(){}, assetsReady: undefined}),
    applyUrlPhysics(){}, clampOrbitDist(){}, wireMenu(){}, applyUrlCamera(){}, syncKerrRows(){}, syncSplitUi(){}, syncOrbitRow(){}, syncPlanetToggles(){}, sceneOptions: () => ({}),
    hdrMode: () => 0, applySettings(){}, setMenuOpen(){},
    createQualityPilot: () => ({}),
    frame(){ order.push('draw'); assert.equal(init.renderer.assetsReady, false); },
    loadRendererAssets(){ order.push('assets'); },
    failRendering(reason){ assert.fail(reason); }, setTimeout(fn, ms){ timers.push({fn, ms}); }});
  await vm.runInContext(bootstrap, init);
  assert.deepEqual(order, ['draw', 'hide']);
  timers.find(t => t.ms === 0).fn();
  assert.deepEqual(order, ['draw', 'hide', 'assets']);

  const expectedSky = c.bakeSky(64), expectedTables = c.buildSchwarzschildTables();
  let ticks = 0;
  const heartbeat = setInterval(() => ticks++, 1);
  try { await c.loadRendererAssets(first, 64, true); }
  finally { clearInterval(heartbeat); }
  assert(first.assetsReady); assert(ticks > 0, 'main event loop runs during asset generation');
  assert.equal(f.requests.length, 2);
  assert.deepEqual([...f.messages].sort(), ['sky', 'tables'], 'both results came from real Workers');
  assert.equal(f.requests[0].tables, false);
  assert.deepEqual(Object.keys(f.requests[1]), ['tables']);
  assert.deepEqual(f.workerErrors, []);
  assert.equal(f.requests[0].starsB64, c.STARS_B64);
  const generated = Object.fromEntries(first.calls);
  generated.sky.forEach((level, i) => equalData(level.data, expectedSky[i].data));
  for(const name of ['defl', 'apsis', 'inv']) equalData(generated.tables[name].data, expectedTables[name].data);
  assert.equal(f.urls.size, 0); assert.equal(f.threads.size, 0);
  assert.match(f.db.writes[0], /^[a-f0-9]{64}$/);

  const warm = f.target();
  await c.loadRendererAssets(warm, 64, true);
  assert(warm.assetsReady); assert.equal(f.requests.length, 2, 'warm cache bypasses Workers');
  const numeric = f.target();
  await c.loadRendererAssets(numeric, 64, false);
  assert(numeric.assetsReady); assert.deepEqual(numeric.calls.map(c => c[0]), ['sky'], '?table=0 ignores cached tables');
  const otherResolution = f.target();
  await c.loadRendererAssets(otherResolution, 128, false);
  assert(otherResolution.assetsReady); assert.equal(f.requests[2].tables, false);
  assert.notEqual(f.db.writes[0], f.db.writes[1], 'resolution invalidates cache');

  const stored = f.db.entries.get(f.db.writes[0]);
  stored.sky[0].data = new Uint16Array(4);
  const repaired = f.target(); await c.loadRendererAssets(repaired, 64, true);
  assert(repaired.assetsReady);
  assert.equal(f.requests.at(-1).sky, true); assert.equal(f.requests.at(-1).tables, false, 'malformed cached sky is regenerated without rebuilding valid tables');
  const oldKey = f.db.writes.at(-1);
  vm.runInContext('bakeSky = (' + c.bakeSky.toString().replace('const N =', '/* generation revision */ const N =') + ');', c);
  const revised = f.target(); await c.loadRendererAssets(revised, 64, false);
  assert(revised.assetsReady); assert.notEqual(f.db.writes.at(-1), oldKey, 'generator code invalidates cache');
  const codeKey = f.db.writes.at(-1);
  c.STARS_B64 = c.STARS_B64.slice(0, -4) + 'AAAA';
  const catalog = f.target(); await c.loadRendererAssets(catalog, 64, false);
  assert(catalog.assetsReady); assert.notEqual(f.db.writes.at(-1), codeKey, 'star catalog invalidates cache');

  const points = fixture();
  const pointTarget = () => Object.assign(points.target(), {
    wantsPointSky: true, setSky(levels, point){ this.calls.push(['sky', levels, point]); }
  });
  const coldPoints = pointTarget();
  await points.context.loadRendererAssets(coldPoints, 64, false);
  assert(coldPoints.assetsReady);
  assert.deepEqual(points.messages, ['sky', 'point']);
  const expectedPoint = points.context.bakePointSky(64);
  function checkPoint(renderer){
    assert.equal(renderer.calls.length, 1, 'sky and point grid installed together');
    const point = renderer.calls[0][2];
    assert(point.grid.stats.stars > 6000);
    equalData(point.grid.data, expectedPoint.grid.data);
    point.diffuse.forEach((level, i) => equalData(level.data, expectedPoint.diffuse[i].data));
  }
  checkPoint(coldPoints);
  const warmPoints = pointTarget();
  await points.context.loadRendererAssets(warmPoints, 64, false);
  assert.equal(points.requests.length, 1, 'cached point sky skips the Worker');
  checkPoint(warmPoints);
  points.db.entries.get(points.db.writes[0]).point.grid.data = new Uint32Array(4);
  const fixedPoints = pointTarget();
  await points.context.loadRendererAssets(fixedPoints, 64, false);
  assert.equal(points.requests.at(-1).sky, false);
  assert.equal(points.requests.at(-1).point, true);
  checkPoint(fixedPoints);
  points.context.Worker = undefined;
  points.context.crypto = undefined;
  const fallbackPoints = pointTarget();
  await points.context.loadRendererAssets(fallbackPoints, 64, false);
  checkPoint(fallbackPoints);
  assert.deepEqual(points.workerErrors, []);
  assert.deepEqual(points.warnings, []);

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
    postMessage(job){ setTimeout(() => {
      if(job.sky) this.onmessage({data: {kind: 'sky', value: expectedSky}});
      else { assert.equal(c.renderer.assetsReady, false); this.onerror({preventDefault(){}}); }
    }, 0); }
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
  assert.equal(f.urls.size, 0); assert.deepEqual(f.warnings, []); assert.deepEqual(f.workerErrors, []);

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
  selectSky(128);
  const [initial, oldTables, replacement, newTables] = workers;
  assert.equal(oldTables.terminations, 1);
  assert.equal(initial.terminations, 1, 'changing resolution stops the startup Worker');
  assert.equal(replacement.request.skyRes, 128);
  assert.equal(newTables.request.tables, true, 'unfinished startup tables are still requested');
  replacement.deliver('sky', [{w: 128}]);
  assert.equal(renderer.assetsReady, false, 'sky alone does not complete startup');
  newTables.deliver('tables', expectedTables);
  initial.deliver('sky', expectedSky);
  oldTables.deliver('tables', expectedTables);
  await startup;
  assert.deepEqual(renderer.calls, [['sky', [{w: 128}]], ['tables', expectedTables]], 'late startup messages and fallback cannot replace the new assets');
  assert.equal(renderer.assetsReady, true);

  selectSky(256);
  selectSky(64);
  const [superseded, latest] = workers.slice(4);
  assert.equal(superseded.terminations, 1);
  assert.equal(latest.request.tables, false, 'changing the sky does not rebuild installed tables');
  assert.equal(renderer.calls.length, 2, 'the current sky remains installed during generation');
  latest.deliver('sky', expectedSky);
  superseded.deliver('sky', [{w: 256}]);
  assert.deepEqual(renderer.calls.at(-1), ['sky', expectedSky]);
  assert.equal(renderer.calls.length, 3);
  assert.equal(renderer.assetsReady, true);
  assert.equal(race.urls.size, 0);
  assert.deepEqual(race.warnings, []);
  console.log('ok    F2: first draw before assets, Worker/main parity, cache hit/invalidation, table=0, fallback, cancellation and latest sky selection');
})().catch(e => { console.error(e); process.exitCode = 1; });
