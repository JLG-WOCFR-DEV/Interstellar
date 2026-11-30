#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const P = require('./physics-reference');
const T = require('./schwarzschild-table');

const D = T.generateDeflection(128, 128, 3e-4);
const U = T.generateInverseRadius(128, 64, 2e-4);
assert.equal(D.data.length, 128 * 128 * 2);
assert.equal(U.data.length, 128 * 64 * 2);
assert(T.uApsis(T.MU - 1e-6) < 2 / 3);
assert(Math.abs(T.uApsis(0) - 0) < 1e-3 || T.uApsis(0) < 0.02);

for(const impact of [2.2, 2.5, 2.58, 2.597, 2.599, 2.62, 2.7, 3, 4, 7]){
  const alpha = Math.asin(impact * Math.sqrt(1 - 1 / 17) / 17);
  const n = [Math.sin(alpha), 0, -Math.cos(alpha)];
  const ray = P.launch([0, 0, 17], n, 0);
  const u = 1 / P.geometry(ray.x, 0).r;
  const d = P.derivative(ray, 0);
  const L = Math.hypot(...P.cross(ray.x, d.x));
  const w = -P.dot(d.x, P.norm(ray.x)) / L;
  const e2 = w * w + u * u * (1 - u);
  const expect = impact < 1.5 * Math.sqrt(3) ? 1 : 2;
  const got = T.traceRay(D, U, 17, Math.sign(w), e2);
  assert.equal(got.status, expect, 'table status b=' + impact + ' e2=' + e2 + ' got=' + got.status);
  if(expect === 2){
    const ref = P.trace(ray, 0);
    const refDir = P.norm(P.derivative(ref, 0).x);
    // Deflection maps the outgoing polar angle in the orbit plane.
    assert(Number.isFinite(got.deflection), 'finite deflection b=' + impact);
    assert(Math.abs(got.deflection) < 40, 'deflection range b=' + impact + ': ' + got.deflection);
    assert.equal(ref.status, 2);
    assert(P.geometry(ref.x, 0).r >= 80 * 0.99);
  }
}
const circular = P.launch([0, 0, 1.5], [1, 0, 0], 0);
const uc = 1 / 1.5, dc = P.derivative(circular, 0);
const Lc = Math.hypot(...P.cross(circular.x, dc.x));
const wc = -P.dot(dc.x, P.norm(circular.x)) / Lc;
const e2c = wc * wc + uc * uc * (1 - uc);
assert(Math.abs(e2c - T.MU) < 5e-3, 'circular photon e² ≈ μ: ' + e2c);

function rkDeflection(e, uStop){
  let u = 1e-6, w = e, phi = 0;
  const h = 2e-4;
  for(let n = 0; n < 200000; n++){
    if(u >= uStop) break;
    const k1 = [w, 1.5 * u * u - u];
    const u2 = u + 0.5 * h * k1[0], w2 = w + 0.5 * h * k1[1];
    const k2 = [w2, 1.5 * u2 * u2 - u2];
    const u3 = u + 0.5 * h * k2[0], w3 = w + 0.5 * h * k2[1];
    const k3 = [w3, 1.5 * u3 * u3 - u3];
    const u4 = u + h * k3[0], w4 = w + h * k3[1];
    const k4 = [w4, 1.5 * u4 * u4 - u4];
    u += h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    w += h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    phi += h;
  }
  return phi - Math.atan2(u, w);
}
for(const impact of [2.7, 3, 4, 7]){
  const e = 1 / impact, e2 = e * e;
  const rk = rkDeflection(e, 1 / 17);
  const tab = T.lookupDeflection(D, e2, 1 / 17).now[1];
  assert(Math.abs(rk - tab) < 5e-5, 'D(e,u) vs RK4 b=' + impact + ': ' + (rk - tab));
}
const A = T.generateApsis(1024, 6e-5);
let maxSky = 0;
for(const impact of [2.599, 2.62, 2.7, 3, 4, 7]){
  const alpha = Math.asin(impact * Math.sqrt(1 - 1 / 17) / 17);
  const n = [Math.sin(alpha), 0, -Math.cos(alpha)];
  const ray = P.launch([0, 0, 17], n, 0);
  const u = 1 / P.geometry(ray.x, 0).r;
  const d = P.derivative(ray, 0);
  const L = Math.hypot(...P.cross(ray.x, d.x));
  const er = P.norm(ray.x), ep = P.norm(P.cross(P.cross(ray.x, d.x), ray.x));
  const w = -P.dot(d.x, er) / L;
  const e2 = w * w + u * u * (1 - u);
  const sky = T.skyDir(er, ep, u, w, e2, D, A, 80);
  assert.equal(sky.status, 2, 'sky status b=' + impact);
  const ref = P.trace(ray, 0);
  const refDir = P.norm(P.derivative(ref, 0).x);
  const ang = Math.acos(Math.min(1, Math.max(-1, P.dot(refDir, sky.dir))));
  maxSky = Math.max(maxSky, ang);
  assert(ang < 0.003, 'table sky angle b=' + impact + ': ' + ang);
}
// Point-source flux is inversely proportional to the solid angle mapped by a
// pixel. Compare the cube shader's vector-area construction on table rays to
// the area ratio of two spherical annuli traced independently by RK4.
const observerRadius = 17, pixelAngle = 1e-4;
function escapeDirection(theta, phi, reference){
  const n = [Math.sin(theta)*Math.cos(phi), Math.sin(theta)*Math.sin(phi), -Math.cos(theta)];
  const ray = P.launch([0, 0, observerRadius], n, 0);
  if(reference){
    const out = P.trace(ray, 0, 2);
    assert.equal(out.status, 2);
    return P.norm(P.derivative(out, 0).x);
  }
  const u = 1/observerRadius, v = P.derivative(ray, 0).x, er = P.norm(ray.x);
  const angularMomentum = P.cross(ray.x, v);
  const ep = P.norm(P.cross(angularMomentum, ray.x));
  const w = -P.dot(v, er)/Math.hypot(...angularMomentum);
  return T.skyDir(er, ep, u, w, w*w + u*u*(1-u), D, A).dir;
}
const amplification = [];
for(const theta of [0.36, 0.38, 0.4, 0.42]){
  const lo = theta - pixelAngle/2, hi = theta + pixelAngle/2;
  const sourceLo = escapeDirection(lo, 0, true), sourceHi = escapeDirection(hi, 0, true);
  // cos(source angle) is -dir.z. Common azimuthal width cancels.
  const expected = Math.abs((Math.cos(lo) - Math.cos(hi))/(sourceHi[2] - sourceLo[2]));
  const az = pixelAngle/Math.sin(theta);
  const delta = (a, b) => a.map((x, i) => x - b[i]);
  const dx = delta(escapeDirection(hi, 0, false), escapeDirection(lo, 0, false));
  const dy = delta(escapeDirection(theta, az/2, false), escapeDirection(theta, -az/2, false));
  const actual = pixelAngle**2/Math.hypot(...P.cross(dx, dy));
  assert(expected > 1 && Math.abs(actual/expected - 1) < 0.02,
    `magnification at ${theta} rad: ${actual}, RK4 ${expected}`);
  amplification.push([theta, +actual.toFixed(3), +expected.toFixed(3)]);
}
console.log('ok    E1 Schwarzschild magnification [angle, Jacobian, RK4]', JSON.stringify(amplification));
function rkU(e, phiStop){
  let u = 1e-6, w = e, phi = 0;
  const h = 2e-4;
  for(let n = 0; n < 200000; n++){
    if(phi >= phiStop) break;
    if(u >= 0.999) break;
    const k1 = [w, 1.5 * u * u - u];
    const u2 = u + 0.5 * h * k1[0], w2 = w + 0.5 * h * k1[1];
    const k2 = [w2, 1.5 * u2 * u2 - u2];
    const u3 = u + 0.5 * h * k2[0], w3 = w + 0.5 * h * k2[1];
    const k3 = [w3, 1.5 * u3 * u3 - u3];
    const u4 = u + h * k3[0], w4 = w + h * k3[1];
    const k4 = [w4, 1.5 * u4 * u4 - u4];
    u += h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    w += h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    phi += h;
  }
  return u;
}
let maxU = 0;
for(const impact of [2.7, 3, 4, 7]){
  const e = 1 / impact, e2 = e * e;
  const pub = T.phiUb(e2);
  for(const frac of [0.2, 0.5, 0.8]){
    const phi = frac * Math.min(pub, 0.8);
    const rk = rkU(e, phi);
    const tab = T.lookupInverseRadius(U, e2, phi)[0];
    const err = Math.abs(rk - tab);
    maxU = Math.max(maxU, err);
    assert(err < 5e-4, 'U(e,φ) vs RK4 b=' + impact + ' φ=' + phi + ': ' + err);
  }
}
function numericalDiskHits(pos, n){
  let ray = P.launch(pos, n, 0);
  const hits = [];
  let prev = ray.x.slice();
  for(let i = 0; i < 25000; i++){
    const r = P.geometry(ray.x, 0).r, d = P.derivative(ray, 0);
    if(r < 1.02) break;
    if(r >= 80 && P.dot(ray.x, d.x) > 0) break;
    const h = Math.min(0.03, 0.004 * r / Math.max(Math.hypot(...d.x), 0.15));
    ray = P.step(ray, 0, h);
    if(prev[1] * ray.x[1] <= 0 && Math.abs(prev[1] - ray.x[1]) > 1e-12){
      const f = prev[1] / (prev[1] - ray.x[1]);
      const p = prev.map((v, i) => v + f * (ray.x[i] - v));
      const R = Math.hypot(p[0], p[2]);
      if(R >= 3 && R <= 9) hits.push(R);
    }
    prev = ray.x.slice();
  }
  return hits;
}
let maxDisk = 0, nDisk = 0;
for(const pos of [[0, 2, 17], [0, 3, 14], [2, 1.5, 16]]){
  for(const n of [[0, -0.15, -1], [0.25, -0.12, -1], [-0.3, -0.08, -1], [0.1, 0.05, -1]].map(P.norm)){
    const ray = P.launch(pos, n, 0);
    const u = 1 / P.geometry(ray.x, 0).r;
    const d = P.derivative(ray, 0);
    const L = Math.hypot(...P.cross(ray.x, d.x));
    if(L < 2e-5) continue;
    const er = P.norm(ray.x), ep = P.norm(P.cross(P.cross(ray.x, d.x), ray.x));
    const w = -P.dot(d.x, er) / L;
    const e2 = w * w + u * u * (1 - u);
    const tab = T.diskHits(er, ep, u, w, e2, d.x, D, U, A);
    if(tab.equatorial) continue;
    const ref = numericalDiskHits(pos, n);
    if(!ref.length && !tab.hits.length) continue;
    nDisk++;
    const tr = tab.hits.map(h => h.r).sort((a, b) => a - b);
    const rr = ref.slice().sort((a, b) => a - b);
    assert(tr.length === rr.length, 'disk hit count pos=' + pos + ' n=' + n + ' table=' + tr + ' num=' + rr);
    for(let i = 0; i < tr.length; i++){
      const err = Math.abs(tr[i] - rr[i]);
      maxDisk = Math.max(maxDisk, err);
      assert(err < 0.08, 'disk r table=' + tr[i] + ' num=' + rr[i] + ' pos=' + pos);
    }
  }
}
assert(nDisk >= 4, 'expected several tilted-orbit disk tests, got ' + nDisk);
console.log('ok    Bruneton Schwarzschild tables: capture/escape vs CPU, D(e,u) vs RK4, sky < 0.003 rad (max ' + maxSky.toExponential(2) + '), U < 5e-4 (max ' + maxU.toExponential(2) + '), disk r < 0.08 (max ' + maxDisk.toExponential(2) + ', n=' + nDisk + ')');
