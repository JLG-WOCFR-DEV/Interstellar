#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const D = require('./disk-profile');

assert.equal(D.iscoR(0), 3);
assert(D.iscoR(0.998) < 0.7 && D.iscoR(0.998) > 0.5, 'high-spin ISCO: ' + D.iscoR(0.998));
assert(D.iscoR(0.6) < D.iscoR(0) && D.iscoR(0.6) > D.iscoR(0.998));

let peak = 0, rPeak = 0;
for(let R = 3.01; R < 9; R += 0.002){
  const f = D.schwarzschildFlux(R);
  if(f > peak){ peak = f; rPeak = R; }
}
assert(Math.abs(peak - 0.00091671575) < 2e-11, 'NT_PEAK: ' + peak);
assert(rPeak > 4.5 && rPeak < 5.1, 'Sch peak radius: ' + rPeak);
assert.equal(D.schwarzschildFlux(3), 0);
assert.equal(D.pageThorneFlux(3, 0), 0);
assert.equal(D.pageThorneFlux(D.iscoR(0.998), 0.998), 0);

for(const R of [3.5, 4, 4.775, 6, 8]){
  const a0 = D.pageThorneFlux(R, 0);
  const sch = D.schwarzschildFlux(R);
  assert(Math.abs(a0 - sch) < 1e-15, 'a★=0 matches Sch at R=' + R);
}

// Independent surface-flux oracle: integrate (E - Omega L) dL/dr rather
// than repeating the closed-form roots/logarithms in pageThorneFlux.
// Page–Thorne (1974); Kulkarni et al. (2011), appendix A, eqs. A1/A7:
// https://academic.oup.com/mnras/article/414/2/1183/977096
function integratedFlux(R, a, n = 4096){
  const r = R / D.M, r0 = D.iscoR(a) / D.M;
  const integrand = r => {
    const x = Math.sqrt(r), C = x ** 3 - 3 * x + 2 * a, N = x ** 4 - 2 * a * x + a * a;
    const gap = x ** 1.5 * Math.sqrt(C) / (x ** 3 + a); // E - Omega L
    const L = N / (x ** 1.5 * Math.sqrt(C));
    const dL = L * ((4 * x ** 3 - 2 * a) / N - 1.5 / x - (3 * x * x - 3) / (2 * C)) / (2 * x);
    return gap * dL;
  };
  const h = (r - r0) / n;
  let sum = integrand(r0) + integrand(r);
  for(let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * integrand(r0 + i * h);
  const x = Math.sqrt(r), gap = x ** 1.5 * Math.sqrt(x ** 3 - 3 * x + 2 * a) / (x ** 3 + a);
  const minusDOmega = 1.5 * x / (x ** 3 + a) ** 2;
  return (2 / 3) * minusDOmega * (sum * h / 3) / (r * gap * gap) / D.M ** 3;
}
for(const a of [0, 1e-5, 1e-4, 0.001, 0.01, 0.6, 0.998]){
  for(const R of [D.iscoR(a) * 1.01, D.iscoR(a) * 1.1, 5, 9]){
    const expected = integratedFlux(R, a);
    assert(Math.abs(D.pageThorneFlux(R, a) / expected - 1) < 1e-6, 'surface flux oracle a=' + a + ' R=' + R);
  }
  const far = D.pageThorneFlux(1e6, a), farther = D.pageThorneFlux(2e6, a);
  assert(Math.abs(far / farther - 8) < 0.02, 'Newtonian R^-3 falloff a=' + a);
}
for(const R of [3.5, 5, 9]){
  assert(Math.abs(D.pageThorneFlux(R, 1e-5) / D.schwarzschildFlux(R) - 1) < 1e-4, 'continuous zero-spin limit R=' + R);
}

const p0 = D.peakFlux(0), p6 = D.peakFlux(0.6), p9 = D.peakFlux(0.998);
assert(p6 > p0, 'spin raises peak flux: ' + p0 + ' -> ' + p6);
assert(p9 > p6, 'high spin raises peak further: ' + p9);
let r6 = 0, f6 = 0;
for(let R = D.iscoR(0.6) + 0.01; R < 9; R += 0.01){
  const f = D.pageThorneFlux(R, 0.6);
  if(f > f6){ f6 = f; r6 = R; }
}
assert(r6 < rPeak, 'spin moves the peak inward: ' + r6 + ' vs ' + rPeak);

for(const a of [0, 0.6, 0.998]){
  const rIn = D.iscoR(a);
  let last = 0, rose = false;
  for(let R = rIn + 0.02; R < rIn + 0.4; R += 0.02){
    const f = D.pageThorneFlux(R, a);
    if(f > last) rose = true;
    last = f;
  }
  assert(rose, 'flux rises from ISCO a=' + a);
}

function runSlab(n, y0, y1, dens, emis, thick){
  const dy = y1 - y0, len = Math.hypot(1, dy); // unit x, vertical dy
  let T = 1, col = 0;
  for(let i = 0; i < n; i++){
    const a = y0 + dy * i / n, b = y0 + dy * (i + 1) / n;
    const out = D.slabStep(T, col, a, b, len / n, dens, emis, thick);
    T = out.T; col = out.col;
  }
  return { T, col };
}
{
  const thick = 0.020, dens = 0.8, emis = 1;
  const one = runSlab(1, 0.4, -0.4, dens, emis, thick);
  const many = runSlab(16, 0.4, -0.4, dens, emis, thick);
  const more = runSlab(64, 0.4, -0.4, dens, emis, thick);
  assert(Math.abs(one.T - many.T) < 1e-12, 'transmittance 1 vs 16 steps: ' + one.T + ' ' + many.T);
  assert(Math.abs(many.T - more.T) < 1e-12, 'transmittance 16 vs 64 steps: ' + many.T + ' ' + more.T);
  assert(Math.abs(one.col - many.col) < 1e-12, 'emission 1 vs 16 steps: ' + one.col + ' ' + many.col);
  const miss = runSlab(8, 0.5, 0.4, dens, emis, thick);
  assert(Math.abs(miss.col) < 1e-12 && Math.abs(miss.T - 1) < 1e-12, 'misses the slab');
  const thin1 = runSlab(1, 0.2, -0.2, dens, emis, 0);
  for(const n of [2, 9, 16, 64]) for(const sign of [-1, 1]){
    const thinN = runSlab(n, sign * 0.2, -sign * 0.2, dens, emis, 0);
    assert(Math.abs(thin1.col - thinN.col) < 1e-12, 'thin disk counts one crossing n=' + n);
  }
  for(const y of [0, 0.01]) for(const n of [1, 16, 64]){
    const parallel = runSlab(n, y, y, 0.02, emis, thick);
    const expected = Math.exp(-0.02 * (0.55 + 0.6 * 0.02) / 0.030);
    assert(Math.abs(parallel.T - expected) < 1e-12, 'parallel ray Beer law n=' + n);
    const grazing = runSlab(n, y, y + 1e-8, 0.02, emis, thick);
    assert(Math.abs(grazing.T - expected) < 1e-12, 'almost parallel ray n=' + n);
  }
  const contact = runSlab(1, 0.2, thick, dens, emis, thick);
  assert.equal(contact.T, 1, 'touching slab without entering has zero optical depth');
  const boundary = runSlab(16, 0.4, -0.4, dens, emis, 1e-4);
  const boundaryOne = runSlab(1, 0.4, -0.4, dens, emis, 1e-4);
  assert(Math.abs(boundary.T - boundaryOne.T) < 1e-12, 'thickness threshold uses the slab consistently');
}
const P = require('./physics-reference');
function geodesicDisk(pos, n, h){
  let ray = P.launch(pos, P.norm(n), 0);
  let prev = ray.x.slice(), T = 1, col = 0, hits = 0;
  for(let i = 0; i < 8000; i++){
    const r = P.geometry(ray.x, 0).r, d = P.derivative(ray, 0);
    if(r < 1.05) break;
    if(r >= 80 && P.dot(ray.x, d.x) > 0) break;
    ray = P.step(ray, 0, h);
    const y0 = prev[1], y1 = ray.x[1];
    const len = Math.hypot(ray.x[0] - prev[0], ray.x[1] - prev[1], ray.x[2] - prev[2]);
    const before = col;
    const out = D.slabStep(T, col, y0, y1, len, 0.7, 1, 0.020);
    T = out.T; col = out.col;
    if(col > before + 1e-8) hits++;
    prev = ray.x.slice();
  }
  return { T, col, hits };
}
{
  const pos = [0, 2, 17], n = [0.25, -0.12, -1];
  const coarse = geodesicDisk(pos, n, 0.04);
  const fine = geodesicDisk(pos, n, 0.01);
  assert(coarse.hits > 0 && fine.hits > 0, 'geodesic hits the slab');
  assert(Math.abs(coarse.T - fine.T) / Math.max(coarse.T, 1e-3) < 0.08, 'geodesic T coarse vs fine: ' + coarse.T + ' ' + fine.T);
  assert(Math.abs(coarse.col - fine.col) / Math.max(coarse.col, 1e-3) < 0.08, 'geodesic col coarse vs fine: ' + coarse.col + ' ' + fine.col);
}
console.log('ok    Page-Thorne surface flux vs independent integral, continuous spin limit, R^-3 falloff; slab Beer law, parallel rays and shared endpoints');
