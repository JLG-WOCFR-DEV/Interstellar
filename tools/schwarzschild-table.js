'use strict';
// Bruneton 2020 tables for Schwarzschild (horizon radius = 1 = our Rs).
// D(e,u) = [t, deflection], U(e,φ) = [t, u]. Mappings from arXiv:2010.08735.
const MU = 4 / 27;
const SQRT_2_3 = Math.sqrt(2 / 3);
const SQRT_1_3 = Math.sqrt(1 / 3);

function uApsis(e2){
  const x = (2 / MU) * e2 - 1;
  return 1 / 3 + (2 / 3) * Math.sin(Math.asin(Math.max(-1, Math.min(1, x))) / 3);
}
function texUfromE2(e2){
  if(e2 < MU) return 0.5 - Math.sqrt(-Math.log(Math.max(1e-12, 1 - e2 / MU)) / 50);
  return 0.5 + Math.sqrt(-Math.log(Math.max(1e-12, 1 - MU / Math.max(e2, MU + 1e-12))) / 50);
}
function texVfromE2U(e2, u){
  if(e2 > MU){
    const x = u < 2 / 3 ? -Math.sqrt(Math.max(0, 2 / 3 - u)) : Math.sqrt(Math.max(0, u - 2 / 3));
    return (SQRT_2_3 + x) / (SQRT_2_3 + SQRT_1_3);
  }
  return 1 - Math.sqrt(Math.max(0, 1 - u / Math.max(uApsis(e2), 1e-8)));
}
function phiUb(e2){
  return (1 + e2) / (1 / 3 + 2 * e2 * Math.sqrt(e2));
}
function texUinv(e2){
  return 1 / (1 + 6 * e2);
}
function unitToTexel(x, n){
  return 0.5 / n + x * (1 - 1 / n);
}
function sampleBilinear(data, width, height, channels, u, v){
  const x = Math.max(0, Math.min(width - 1.0001, u * width - 0.5));
  const y = Math.max(0, Math.min(height - 1.0001, v * height - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const at = (i, j) => {
    const o = (j * width + i) * channels;
    return data.subarray(o, o + channels);
  };
  const a = at(x0, y0), b = at(x1, y0), c = at(x0, y1), d = at(x1, y1);
  const out = new Float32Array(channels);
  for(let k = 0; k < channels; k++) out[k] = (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy;
  return out;
}

function orbitDeriv(u, w){
  return [w, 1.5 * u * u - u];
}
function orbitRK4(u, w, h){
  const k1 = orbitDeriv(u, w);
  const k2 = orbitDeriv(u + 0.5 * h * k1[0], w + 0.5 * h * k1[1]);
  const k3 = orbitDeriv(u + 0.5 * h * k2[0], w + 0.5 * h * k2[1]);
  const k4 = orbitDeriv(u + h * k3[0], w + h * k3[1]);
  return [
    u + h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
    w + h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
  ];
}

function generateDeflection(width = 256, height = 256, dphi = 2e-4){
  const data = new Float32Array(width * height * 2);
  for(let i = 0; i < width; i++){
    const texu = (i + 0.5) / width;
    let e2;
    if(texu < 0.5){
      const s = (0.5 - texu) * (0.5 - texu) * 50;
      e2 = MU * (1 - Math.exp(-s));
    } else {
      const s = (texu - 0.5) * (texu - 0.5) * 50;
      e2 = MU / Math.max(1e-8, 1 - Math.exp(-s));
    }
    const e = Math.sqrt(Math.max(e2, 0));
    let u = 1e-6, w = e, phi = 0, t = 0;
    const us = [], ts = [], ds = [];
    for(let n = 0; n < 80000; n++){
      if(u >= 0.999 || !Number.isFinite(u)) break;
      if(w >= 0){
        us.push(u); ts.push(t); ds.push(phi - Math.atan2(u, Math.max(w, 1e-12)));
      }
      if(w < 0 && phi > Math.PI) break;
      const dt = u > 1e-8 ? e * dphi / Math.max(u * u * (1 - u), 1e-12) : 0;
      const next = orbitRK4(u, w, dphi);
      t += dt; phi += dphi; u = next[0]; w = next[1];
    }
    const interp = (arr, targetU) => {
      if(!us.length) return 0;
      if(targetU <= us[0]) return arr[0];
      if(targetU >= us[us.length - 1]) return arr[arr.length - 1];
      let lo = 0, hi = us.length - 1;
      while(hi - lo > 1){
        const mid = (lo + hi) >> 1;
        if(us[mid] <= targetU) lo = mid; else hi = mid;
      }
      const f = (targetU - us[lo]) / Math.max(us[hi] - us[lo], 1e-12);
      return arr[lo] * (1 - f) + arr[hi] * f;
    };
    for(let j = 0; j < height; j++){
      const texv = (j + 0.5) / height;
      let targetU;
      if(e2 > MU){
        const den = SQRT_2_3 + SQRT_1_3;
        const x = texv * den - SQRT_2_3;
        targetU = x < 0 ? 2 / 3 - x * x : 2 / 3 + x * x;
      } else {
        const ua = uApsis(e2);
        const s = 1 - texv;
        targetU = ua * (1 - s * s);
      }
      const o = (j * width + i) * 2;
      data[o] = interp(ts, targetU);
      data[o + 1] = interp(ds, targetU);
    }
  }
  return {width, height, channels: 2, data};
}

function generateInverseRadius(width = 64, height = 32, dphi = 2e-4){
  const data = new Float32Array(width * height * 2);
  for(let i = 0; i < width; i++){
    const texu = (i + 0.5) / width;
    const e2 = texu > 1e-6 ? (1 / texu - 1) / 6 : 1e6;
    const e = Math.sqrt(Math.max(e2, 0));
    const pub = phiUb(e2);
    let u = 1e-6, w = e, phi = 0, t = 0;
    const samples = [{phi: 0, u: 0, t: 0}];
    for(let n = 0; n < 200000; n++){
      if(u >= 0.999 || !Number.isFinite(u) || phi > Math.PI) break;
      const dt = u > 1e-8 ? e * dphi / Math.max(u * u - u * u * u, 1e-12) : 0;
      const next = orbitRK4(u, w, dphi);
      t += dt; phi += dphi; u = next[0]; w = next[1];
      samples.push({phi, u, t});
    }
    for(let j = 0; j < height; j++){
      const texv = (j + 0.5) / height;
      const targetPhi = texv * pub;
      let best = samples[0];
      for(const s of samples){
        if(Math.abs(s.phi - targetPhi) < Math.abs(best.phi - targetPhi)) best = s;
      }
      const o = (j * width + i) * 2;
      data[o] = best.u;
      data[o + 1] = best.t;
    }
  }
  return {width, height, channels: 2, data};
}

function lookupDeflection(table, e2, u){
  const tu = unitToTexel(texUfromE2(e2), table.width);
  const tv = unitToTexel(texVfromE2U(e2, u), table.height);
  const tvA = unitToTexel(1, table.height);
  return {
    now: sampleBilinear(table.data, table.width, table.height, 2, tu, tv),
    apsis: sampleBilinear(table.data, table.width, table.height, 2, tu, tvA)
  };
}
function lookupInverseRadius(table, e2, phi){
  const tu = unitToTexel(texUinv(e2), table.width);
  const tv = unitToTexel(Math.max(0, Math.min(1, phi / phiUb(e2))), table.height);
  return sampleBilinear(table.data, table.width, table.height, 2, tu, tv);
}

function traceRay(D, U, r, uDotSign, e2){
  const u = 1 / r;
  if(e2 < MU && u > 2 / 3) return {status: 1, deflection: Infinity};
  const look = lookupDeflection(D, e2, u);
  let delta = look.now[1];
  if(uDotSign > 0){
    if(e2 < MU) delta = 2 * look.apsis[1] - delta;
    else return {status: 1, deflection: Infinity};
  }
  return {status: 2, deflection: delta, t: look.now[0], apsis: look.apsis};
}

module.exports = {
  MU, uApsis, texUfromE2, texVfromE2U, phiUb, texUinv,
  generateDeflection, generateInverseRadius,
  lookupDeflection, lookupInverseRadius, traceRay
};
