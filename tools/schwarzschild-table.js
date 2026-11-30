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
    const ua = e2 < MU ? uApsis(e2) : 1;
    let u = 1e-6, w = e, phi = 0, t = 0;
    const us = [], ts = [], ds = [];
    for(let n = 0; n < 400000; n++){
      if(u >= 0.999 || !Number.isFinite(u)) break;
      if(w >= 0){
        us.push(u); ts.push(t); ds.push(phi - Math.atan2(u, Math.max(w, 1e-12)));
      }
      if(w < 0 && (e2 > MU || u <= ua * 1.0001)) break;
      let h = dphi;
      if(e2 < MU && w > 0){
        const remain = Math.max(ua - u, 1e-6);
        h = Math.min(h, 0.04 * remain / Math.max(w, 1e-4));
      }
      if(Math.abs(w) < 0.02) h = Math.min(h, 5e-5);
      h = Math.max(h, 2e-6);
      // Regularized ingoing Schwarzschild time t + r*, finite at infinity.
      const next = orbitRK4(u, w, h);
      t += h / Math.max(e + 0.5*(w + next[1]), 1e-12); phi += h; u = next[0]; w = next[1];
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
    const phis = [0], us = [0], ts = [0];
    for(let n = 0; n < 400000; n++){
      if(u >= 0.999 || !Number.isFinite(u) || phi > Math.PI) break;
      let h = dphi;
      if(Math.abs(w) < 0.02) h = Math.min(h, 5e-5);
      h = Math.max(h, 2e-6);
      // Regularized ingoing Schwarzschild time t + r*, finite at infinity.
      const next = orbitRK4(u, w, h);
      t += h / Math.max(e + 0.5*(w + next[1]), 1e-12); phi += h; u = next[0]; w = next[1];
      phis.push(phi); us.push(u); ts.push(t);
    }
    const interp = (arr, targetPhi) => {
      if(!phis.length) return 0;
      if(targetPhi <= phis[0]) return arr[0];
      if(targetPhi >= phis[phis.length - 1]) return arr[arr.length - 1];
      let lo = 0, hi = phis.length - 1;
      while(hi - lo > 1){
        const mid = (lo + hi) >> 1;
        if(phis[mid] <= targetPhi) lo = mid; else hi = mid;
      }
      const f = (targetPhi - phis[lo]) / Math.max(phis[hi] - phis[lo], 1e-12);
      return arr[lo] * (1 - f) + arr[hi] * f;
    };
    for(let j = 0; j < height; j++){
      const texv = (j + 0.5) / height;
      const targetPhi = texv * pub;
      const o = (j * width + i) * 2;
      data[o] = interp(us, targetPhi);
      data[o + 1] = interp(ts, targetPhi);
    }
  }
  return {width, height, channels: 2, data};
}

function generateApsis(n = 1024, dphi = 8e-5){
  const data = new Float32Array(n);
  for(let i = 0; i < n; i++){
    const texu = (i + 0.5) / n;
    let e2;
    if(texu < 0.5){
      const s = (0.5 - texu) * (0.5 - texu) * 50;
      e2 = MU * (1 - Math.exp(-s));
    } else {
      const s = (texu - 0.5) * (texu - 0.5) * 50;
      e2 = MU / Math.max(1e-8, 1 - Math.exp(-s));
    }
    if(e2 >= MU){
      data[i] = NaN;
      continue;
    }
    const e = Math.sqrt(e2);
    const ua = uApsis(e2);
    let u = 1e-6, w = e, phi = 0;
    for(let nstep = 0; nstep < 400000; nstep++){
      if(w <= 0 || u >= ua - 1e-9) break;
      let h = dphi;
      const remain = Math.max(ua - u, 1e-7);
      h = Math.min(h, 0.02 * remain / Math.max(w, 1e-4));
      if(w < 0.02) h = Math.min(h, 3e-5);
      h = Math.max(h, 1e-6);
      const next = orbitRK4(u, w, h);
      phi += h; u = next[0]; w = next[1];
    }
    data[i] = phi - Math.atan2(u, Math.max(w, 1e-12));
  }
  return {n, data};
}
function lookupApsis(table, e2){
  if(e2 >= MU) return Infinity;
  const tu = texUfromE2(e2);
  const x = Math.max(1, Math.min(table.n - 3, tu * table.n - 0.5));
  const i = Math.floor(x), f = x - i;
  const at = j => table.data[Math.max(0, Math.min(table.n - 1, j))];
  const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
  return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
}

function skyDir(er, ep, u, w, e2, D, apsis, rEsc = 80){
  if(e2 < MU && u > 2 / 3) return {status: 1};
  if(e2 >= MU && w > 0) return {status: 1};
  const look = lookupDeflection(D, e2, u);
  const Da = apsis ? lookupApsis(apsis, e2) : look.apsis[1];
  if(!(w > 0 && e2 < MU) && !(w < 0 && e2 < MU) && e2 >= MU){
    if(w > 0) return {status: 1};
  }
  const uEsc = 1 / rEsc;
  const wInEsc = Math.sqrt(Math.max(1e-16, e2 - uEsc * uEsc * (1 - uEsc)));
  const lookEsc = lookupDeflection(D, e2, uEsc);
  const phiA = Da + Math.PI / 2;
  const phiCam = look.now[1] + Math.atan2(u, Math.max(Math.abs(w), 1e-12));
  const phiEscIn = lookEsc.now[1] + Math.atan2(uEsc, wInEsc);
  const phi = 2 * phiA - phiEscIn - phiCam;
  const c = Math.cos(phi), s = Math.sin(phi);
  const rhat = [er[0] * c + ep[0] * s, er[1] * c + ep[1] * s, er[2] * c + ep[2] * s];
  const phat = [-er[0] * s + ep[0] * c, -er[1] * s + ep[1] * c, -er[2] * s + ep[2] * c];
  const ww = -Math.sqrt(Math.max(0, e2 - uEsc * uEsc * (1 - uEsc)));
  const dir = [
    -ww * rhat[0] + uEsc * phat[0],
    -ww * rhat[1] + uEsc * phat[1],
    -ww * rhat[2] + uEsc * phat[2]
  ];
  const nrm = Math.hypot(...dir);
  return {status: 2, phi, dir: dir.map(v => v / nrm), Da};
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
  const n = table.width, m = table.height;
  const x = Math.max(0, Math.min(n - 1.0001, texUinv(e2) * n - 0.5));
  const i = Math.floor(x), fu = x - i;
  const column = col => {
    const texu = (col + 0.5) / n;
    const e2c = texu > 1e-6 ? (1 / texu - 1) / 6 : 1e6;
    const y = Math.max(0, Math.min(m - 1.0001, Math.max(0, Math.min(1, phi / phiUb(e2c))) * m - 0.5));
    const j = Math.floor(y), fv = y - j;
    const at = (ii, jj) => {
      const o = (jj * n + ii) * 2;
      return [table.data[o], table.data[o + 1]];
    };
    const a = at(col, j), b = at(col, Math.min(j + 1, m - 1));
    return [a[0] * (1 - fv) + b[0] * fv, a[1] * (1 - fv) + b[1] * fv];
  };
  const a = column(i), b = column(Math.min(i + 1, n - 1));
  return new Float32Array([a[0] * (1 - fu) + b[0] * fu, a[1] * (1 - fu) + b[1] * fu]);
}

function diskHits(er, ep, u, w, e2, vel, D, U, apsis){
  const nOrbit = [
    er[1] * ep[2] - er[2] * ep[1],
    er[2] * ep[0] - er[0] * ep[2],
    er[0] * ep[1] - er[1] * ep[0]
  ];
  let tvec = [nOrbit[2], 0, -nOrbit[0]];
  const tlen = Math.hypot(tvec[0], tvec[1], tvec[2]);
  if(tlen < 1e-4) return {equatorial: true, hits: []};
  tvec = tvec.map(v => v / tlen);
  if(tvec[0] * ep[0] + tvec[1] * ep[1] + tvec[2] * ep[2] < 0) tvec = tvec.map(v => -v);
  const alpha = Math.acos(Math.min(1, Math.max(-1, er[0] * tvec[0] + er[1] * tvec[1] + er[2] * tvec[2])));
  const vn = Math.hypot(vel[0], vel[1], vel[2]);
  const delta = Math.acos(Math.min(1, Math.max(-1, (er[0] * vel[0] + er[1] * vel[1] + er[2] * vel[2]) / vn)));
  const look = lookupDeflection(D, e2, u);
  const Da = apsis ? lookupApsis(apsis, e2) : look.apsis[1];
  const phiA = Da + Math.PI / 2;
  const s = Math.sign(w) || -1;
  let phi = look.now[1] + (s > 0 ? Math.PI - delta : delta) + s * alpha;
  const hits = [];
  const consider = (phiQuery, uHit, phiOut) => {
    if(!(uHit > 0) || !Number.isFinite(uHit)) return;
    const r = 1 / uHit;
    if(r < 3 || r > 9) return;
    const c = Math.cos(phiOut), sn = Math.sin(phiOut);
    hits.push({
      u: uHit,
      r,
      phi: phiOut,
      p: [(er[0] * c + ep[0] * sn) / uHit, (er[1] * c + ep[1] * sn) / uHit, (er[2] * c + ep[2] * sn) / uHit]
    });
  };
  let phi0 = ((phi % Math.PI) + Math.PI) % Math.PI;
  const ui0 = lookupInverseRadius(U, e2, phi0);
  if(phi0 < phiA){
    const side = s * (ui0[0] - u);
    if(side > 1e-3 || (side > -1e-3 && alpha < delta)) consider(phi0, ui0[0], alpha + phi - phi0);
  }
  phi = 2 * phiA - phi;
  const phi1 = ((phi % Math.PI) + Math.PI) % Math.PI;
  const ui1 = lookupInverseRadius(U, e2, phi1);
  if(e2 < MU && s > 0 && phi1 < phiA) consider(phi1, ui1[0], alpha + phi - phi1);
  return {equatorial: false, alpha, delta, phiA, hits};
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
  generateDeflection, generateInverseRadius, generateApsis,
  lookupDeflection, lookupInverseRadius, lookupApsis, skyDir, diskHits, traceRay
};
