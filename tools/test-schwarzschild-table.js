#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const P = require('./physics-reference');
const T = require('./schwarzschild-table');

const D = T.generateDeflection(128, 128, 3e-4);
const U = T.generateInverseRadius(64, 32, 3e-4);
assert.equal(D.data.length, 128 * 128 * 2);
assert.equal(U.data.length, 64 * 32 * 2);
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
console.log('ok    Bruneton Schwarzschild tables: capture/escape vs CPU, D(e,u) vs RK4, sky < 0.003 rad (max ' + maxSky.toExponential(2) + ')');
