#!/usr/bin/env node
'use strict';
// E6: the orbiting probe seen through the real tracers, against a CPU oracle.
// The oracle integrates each ray in Kerr-Schild coordinates (physics-reference),
// accumulates the light-travel time and tests the probe at its retarded
// position with small steps. The GPU must agree ray by ray (outside a thin
// edge band), show at least two separate images when the probe is behind the
// hole, and emit the expected redshifted luminance.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness'), R = require('./trace-runner'), P = require('./physics-reference');

const ORBIT = 12, BODY = 1.0, SQRT_M = Math.SQRT1_2;
const LUMA = [0.2126, 0.7152, 0.0722], REST = [0.80, 0.90, 1.00], GAIN = 9.0;
const restY = REST.reduce((s, c, i) => s + c*LUMA[i], 0);

function omega(a){ return 1/(Math.pow(ORBIT, 1.5)/SQRT_M + a); }
function center(t, a, inc){
  const ph = omega(a)*t, rho = Math.sqrt(ORBIT*ORBIT + a*a);
  return [rho*Math.cos(ph), rho*Math.sin(inc)*Math.sin(ph), rho*Math.cos(inc)*Math.sin(ph)];
}
function redshift(a, E, Ln){
  let ut = 1/Math.sqrt(1 - 1.5/ORBIT);
  if(a > 1e-6){
    const r32 = Math.pow(ORBIT, 1.5);
    ut = (r32 + a*SQRT_M)/Math.sqrt(ORBIT**3 - 1.5*ORBIT**2 + 2*a*SQRT_M*r32);
  }
  return Math.min(2.15, Math.max(0.18, 1/(ut*(E - omega(a)*Ln))));
}
// Closest approach of the ray to the retarded probe centre, and the first
// crossing of the probe surface if any.
function oracle(seed, a, inc, time){
  const normal = [0, -Math.cos(inc), Math.sin(inc)];
  const Ln = P.dot(P.cross(seed.x, seed.p), normal);
  const horizon = 0.5 + Math.sqrt(0.25 - a*a);
  let s = seed, delay = 0, best = Infinity, hit = null;
  const rate = st => { const g = P.geometry(st.x, a); return st.pt - g.f*(-st.pt + P.dot(g.k, st.p)); };
  for(let i = 0; i < 200000; i++){
    const g = P.geometry(s.x, a), d = P.derivative(s, a);
    if(g.r < horizon + 0.01) break;
    const out = P.dot(s.x, d.x) > 0;
    if(out && g.r > ORBIT + BODY + 1) break;
    const near = Math.abs(g.r - ORBIT) < BODY + 1;
    const h = near ? 0.03 : Math.min(0.2, 0.02*g.r)/Math.max(Math.hypot(...d.x), 0.15);
    const next = P.step(s, a, h), r0 = rate(s), r1 = rate(next);
    const d1 = delay + 0.5*h*(r0 + r1);
    if(near){
      const c = center(time - 0.5*(delay + d1), a, inc);
      const dist = Math.hypot(...P.add(next.x, c, -1));
      best = Math.min(best, dist);
      if(!hit && dist < BODY){
        // Entry point on the chord, then the surface normal there.
        const dvec = P.add(next.x, s.x, -1), oc = P.add(s.x, c, -1);
        const A = P.dot(dvec, dvec), B = P.dot(oc, dvec), C = P.dot(oc, oc) - BODY*BODY;
        const t = Math.max(0, (-B - Math.sqrt(Math.max(B*B - A*C, 0)))/A);
        const n = P.norm(P.add(P.add(s.x, dvec, t), c, -1));
        hit = {mu: Math.max(0, -P.dot(n, P.norm(dvec)))};
      }
    }
    s = next; delay = d1;
  }
  return {best, hit, Ln};
}
function components(grid, n){
  const seen = new Set(); let count = 0, sizes = [];
  for(let i = 0; i < n*n; i++){
    if(!grid[i] || seen.has(i)) continue;
    count++; let size = 0; const stack = [i]; seen.add(i);
    while(stack.length){
      const k = stack.pop(); size++;
      const x = k % n, y = (k/n)|0;
      for(const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]){
        const xx = x+dx, yy = y+dy, j = yy*n + xx;
        if(xx >= 0 && yy >= 0 && xx < n && yy < n && grid[j] && !seen.has(j)){ seen.add(j); stack.push(j); }
      }
    }
    sizes.push(size);
  }
  return {count, sizes};
}

(async () => {
  const o = {...F.options('stats', {...process.env, VIEW: 'kerr-far'}), steps: 260};
  const run = await H.start(o), report = {...run.metadata, results: []};
  try {
    const page = await run.browser.newPage(); await page.goto(run.url + '/diagnostic');
    const N = 40, span = 0.62, focal = 1/Math.tan(46*Math.PI/360);
    const inputs = [];
    for(let y = 0; y < N; y++) for(let x = 0; x < N; x++)
      inputs.push({pixel: [x, y], direction: [((x+0.5)/N*2 - 1)*span, (1 - (y+0.5)/N*2)*span, -focal]});
    for(const c of [
      {name: 'kerr-0.6-equatorial', metric: 'kerr', spin: 0.6, inc: 0},
      {name: 'kerr-0-equatorial', metric: 'kerr', spin: 0, inc: 0},
      // Both tracers count ingoing Kerr-Schild time, like the oracle: the
      // Schwarzschild delay carries the ln(r - 1) terms itself. A clock shift of
      // ln(r_cam - 1) - ln(r_orbit - 1) breaks this case (15-19 % luminance).
      {name: 'schwarzschild-equatorial', metric: 'schwarzschild', spin: 0, inc: 0},
      {name: 'schwarzschild-inclined', metric: 'schwarzschild', spin: 0, inc: 0.35}
    ]){
      const a = c.metric === 'kerr' ? c.spin/2 : 0;
      const view = {name: c.name, metric: c.metric, spin: c.spin, dist: 25, pitch: 0.12, yaw: 0.3, fov: 46,
        beta: [0, 0, 0], skyGain: 1, doppler: true, style: 'physics', jets: false, animated: false, time: 0,
        probe: [1, ORBIT, c.inc, BODY]};
      const cam = F.camera(view), rc = Math.hypot(...cam.pos);
      // Probe behind the hole for rays of roughly (camera distance + orbit) delay.
      const behind = Math.atan2(-cam.pos[2], -cam.pos[0]);
      view.time = behind/omega(a) + rc + ORBIT + 3;
      const traced = await R.trace(page, o, 'webgpu', view, inputs, {densityScale: 0});
      const gpuHit = traced.records.map(r => r.status === 3);
      const cpu = inputs.map(input => {
        const n = P.norm(input.direction), world = [0, 1, 2].map(k => cam.rot[k]*n[0] + cam.rot[k+3]*n[1] + cam.rot[k+6]*n[2]);
        const seed = P.launch(cam.pos, world, a, view.beta);
        return {seed, ...oracle(seed, a, c.inc, view.time)};
      });
      let agree = 0, edge = 0, disagree = [], lumErr = 0, lumN = 0;
      cpu.forEach((ref, i) => {
        const cpuHit = ref.best < BODY;
        if(Math.abs(ref.best - BODY) < 0.06){ edge++; return; }
        if(cpuHit === gpuHit[i]) agree++; else disagree.push({pixel: inputs[i].pixel, best: +ref.best.toFixed(3), gpu: traced.records[i].status});
        if(cpuHit && gpuHit[i] && ref.hit && ref.best < 0.8*BODY){
          const g = redshift(a, ref.seed.pt, ref.Ln);
          const expected = restY*g**4*GAIN*(0.35 + 0.65*ref.hit.mu);
          const lin = traced.records[i].linear, Y = lin.reduce((s, v, k) => s + v*LUMA[k], 0);
          lumErr = Math.max(lumErr, Math.abs(Y/expected - 1)); lumN++;
        }
      });
      const images = components(gpuHit, N);
      const result = {name: c.name, hits: gpuHit.filter(Boolean).length, agree, edge, disagree: disagree.length,
        images: images.count, imageSizes: images.sizes, maxLuminanceError: +lumErr.toFixed(4), luminanceSamples: lumN,
        hardware: traced.hardware, software: traced.software};
      report.results.push(result);
      console.log(JSON.stringify(result));
      assert(disagree.length === 0, c.name + ' GPU and CPU probe hits disagree: ' + JSON.stringify(disagree.slice(0, 8)));
      assert(images.count >= 2, c.name + ' shows at least two images of the probe behind the hole');
      assert(lumN > 3 && lumErr < 0.03, c.name + ' probe luminance follows g^4 (max error ' + lumErr + ')');
    }
  } finally { await run.close(); }
  H.writeReport(report);
})().catch(e => { console.error(e); process.exitCode = 1; });
