#!/usr/bin/env node
'use strict';
/**
 * GPU time of the Sun's views in the JS edition, pass by pass (SOL7).
 *   node tools/bench-sun.js [views] [styles] [frames]
 * views: comma list of the names below (default all), styles: cinema,physics.
 * 1440 x 810, scene scale 0.70 (SCALE=), the motion target at the same size
 * (MOTION=, a share of the scene), at rest then moving (REST=1: rest only).
 * STEPS= pins the step budget, which sets the Sun's detail (sunDetail).
 * OPTIONS=activity,loops,corona sets the Sun's options, e.g. 2,1,1.
 * Prints the median and 95th percentile of the scene pass and of the frame.
 */
const H = require('./browser-harness');

// The views of sun_views in crates/gargantua-wgpu/src/headless.rs: camera
// position and the point looked at, in solar radii. arrivee: the app's own
// camera at the end of the arrival.
const VIEWS = {
  disque: [[0, 0.1, 3.4], [0, 0, 0]],
  limbe: [[0.7914, -0.7655, 0.8679], [1.0188, -0.0774, 0.3342]],
  boucles: [[0.9364, 0.9881, 0.0573], [1.0878, 0.2461, 0.1653]],
  region: [[0.6394, 0.6563, 0.9859], [0.5175, 0.4186, 0.8441]],
  rideau: [[-0.5153, -0.3816, 1.0797], [-0.8775, -0.2772, 0.4898]],
  filament: [[-0.4785, -0.1088, 1.3644], [-0.33, -0.075, 0.941]],
  taches: [[0.6499, 0.5257, 1.0601], [0.48143, 0.38942, 0.78523]],
  tache: [[0.6005, 0.4222, 0.8459], [0.5362, 0.377, 0.7552]],
  granules: [[0.2065, -0.5161, 0.8671], [0.2004, -0.5011, 0.8419]],
  oblique: [[1.0413, 0.2243, 0.3678], [0.9748, 0.2099, 0.0757]],
  ciel: [[0, 0, 3], [0, 0, 6]],
  arrivee: null
};
const names = (process.argv[2] || Object.keys(VIEWS).join(',')).split(',');
for(const n of names) if(!(n in VIEWS)) throw new Error('unknown view: ' + n);
const styles = (process.argv[3] || 'cinema,physics').split(',');
const frames = Number(process.argv[4] || 60);
const opts = {scale: Number(process.env.SCALE || 0.70), motion: Number(process.env.MOTION || 1),
  steps: Number(process.env.STEPS || 0), options: (process.env.OPTIONS || '1,1,1').split(',').map(Number)};
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p*s.length))]; };

(async() => {
  const run = await H.start({width:1440, height:810, dpr:1, quality:'auto', steps:120, samples:1, table:false, views:[]});
  try {
    const page = await run.browser.newPage({viewport:{width:1440, height:810}, deviceScaleFactor:1});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if(m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem('gargantua_settings_v11', JSON.stringify({speed:1, cam:'orbit', hdrMode:0, skyRes:1024}));
      // Frames are stepped by hand, one at a time.
      window.requestAnimationFrame = () => 0;
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function(desc = {}){
        window.testAdapter = this;
        const features = [...new Set([...(desc.requiredFeatures || []), 'timestamp-query'])];
        const device = await request.call(this, {...desc, requiredFeatures:features});
        window.testGPU = device;
        return device;
      };
    });
    await page.goto(run.url + '/?nointro=1');
    await page.waitForFunction(() => typeof renderer !== 'undefined' && renderer && renderer.assetsReady === true,
      null, {timeout:90000, polling:100});
    const info = await page.evaluate(async opts => {
      const device = window.testGPU;
      // Every render pass is timed: the scene is the first.
      const T = {set:device.createQuerySet({type:'timestamp', count:64}), count:0,
        resolve:device.createBuffer({size:512, usage:GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC}),
        read:device.createBuffer({size:512, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ})};
      const create = device.createCommandEncoder.bind(device);
      device.createCommandEncoder = (...a) => {
        const e = create(...a), begin = e.beginRenderPass.bind(e), finish = e.finish.bind(e);
        e.beginRenderPass = d => {
          const n = T.count;
          T.count += 2;
          return begin({...d, timestampWrites:{querySet:T.set, beginningOfPassWriteIndex:n, endOfPassWriteIndex:n + 1}});
        };
        e.finish = (...x) => {
          if(T.count){
            e.resolveQuerySet(T.set, 0, T.count, T.resolve, 0);
            e.copyBufferToBuffer(T.resolve, 0, T.read, 0, T.count*8);
          }
          return finish(...x);
        };
        return e;
      };
      enterSun();
      [settings.sunActivity, settings.sunLoops, settings.sunCorona] = [opts.options[0], !!opts.options[1], !!opts.options[2]];
      window.benchOpts = opts;
      window.benchPose = null;
      const draw = renderer.draw.bind(renderer);
      renderer.draw = s => {
        if(benchOpts.steps) s.steps = benchOpts.steps;
        if(benchPose){ s.camPos = new Float32Array(benchPose.pos); s.camRot = lookMatrixToward(benchPose.fwd); }
        return draw(s);
      };
      let now = 0;
      window.benchStep = async moving => {
        now += 1000/60;
        if(moving) lastInteract = now;
        T.count = 0;
        frame(now);
        await device.queue.onSubmittedWorkDone();
        if(!T.count) return null;
        await T.read.mapAsync(GPUMapMode.READ);
        const t = new BigUint64Array(T.read.getMappedRange(0, T.count*8));
        const passes = [];
        for(let j = 0; j < T.count; j += 2) passes.push(Number(t[j + 1] - t[j])/1e6);
        T.read.unmap();
        return passes;
      };
      for(let i = 0; i < 600 && !renderer.sunReady(); i++){
        await benchStep(false);
        await new Promise(r => setTimeout(r, 20));
      }
      const a = window.testAdapter.info;
      return {adapter:[a.vendor, a.architecture, a.description].filter(Boolean).join(' / '), sunReady:renderer.sunReady()};
    }, opts);
    console.log(JSON.stringify(info));
    for(const style of styles){
      for(const name of names){
        for(const moving of process.env.REST ? [false] : [false, true]){
          const r = await page.evaluate(async({v, style, moving, frames}) => {
            settings.style = style;
            applySettings();
            autoQuality = false;
            _q = benchOpts.scale;
            _motionScale = benchOpts.motion;
            resizeRenderer();
            const fwd = v && v[1].map((x, i) => x - v[0][i]);
            const pose = v && {pos:v[0], fwd:fwd.map(x => x/Math.hypot(...fwd))};
            benchPose = pose;
            resetAccum();
            const scene = [], total = [];
            let a = 0;
            for(let i = 0; i < frames + 30; i++){
              // Moving: a slow turn about the Sun's axis.
              if(moving && pose){
                a += 0.0015;
                const c = Math.cos(a), s = Math.sin(a), P = pose.pos, F = pose.fwd;
                benchPose = {pos:[c*P[0] + s*P[2], P[1], -s*P[0] + c*P[2]], fwd:[c*F[0] + s*F[2], F[1], -s*F[0] + c*F[2]]};
              }
              const p = await benchStep(moving);
              if(i >= 30 && p){ scene.push(p[0]); total.push(p.reduce((x, y) => x + y, 0)); }
            }
            return {scene, total, size:renderer.sceneSize};
          }, {v:VIEWS[name], style, moving, frames});
          console.log([style, name, moving ? 'moving' : 'rest', r.size.join('x'),
            'scene', pct(r.scene, 0.5).toFixed(2), 'p95', pct(r.scene, 0.95).toFixed(2),
            'frame', pct(r.total, 0.5).toFixed(2), 'p95', pct(r.total, 0.95).toFixed(2)].join(' '));
        }
      }
    }
    if(errors.length){ console.error('errors:', errors.slice(0, 5)); process.exitCode = 1; }
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
