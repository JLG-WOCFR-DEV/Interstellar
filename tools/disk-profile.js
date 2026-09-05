'use strict';
// Page–Thorne 1974 thin-disk flux. r is in our units (Rs=2M=1, M=0.5).
// a★ is dimensionless. The a★=0 branch is the existing Schwarzschild profile.
const M = 0.5;
function iscoR(astar){
  astar = Math.max(0, Math.min(0.998, astar));
  const as2 = astar * astar;
  const Z1 = 1 + Math.pow(Math.max(1 - as2, 0), 1 / 3) * (Math.pow(1 + astar, 1 / 3) + Math.pow(Math.max(1 - astar, 0), 1 / 3));
  const Z2 = Math.sqrt(3 * as2 + Z1 * Z1);
  const rM = 3 + Z2 - Math.sqrt(Math.max((3 - Z1) * (3 + Z1 + 2 * Z2), 0));
  return rM * M;
}
function schwarzschildFlux(R){
  if(R <= 3) return 0;
  const sR = Math.sqrt(R), s3 = Math.sqrt(3), s32 = Math.sqrt(1.5);
  const Q = sR - s3 + 0.5 * s32 * Math.log((sR + s32) / Math.max(sR - s32, 1e-5) * (s3 - s32) / (s3 + s32));
  return Math.max(Q / ((R - 1.5) * R * R * Math.sqrt(R)), 0);
}
function pageThorneFlux(R, astar){
  astar = Math.max(0, Math.min(0.998, astar));
  const rIn = iscoR(astar);
  if(R <= rIn) return 0;
  if(astar === 0) return schwarzschildFlux(R);
  const x = Math.sqrt(R / M), x0 = Math.sqrt(rIn / M);
  const th = Math.acos(Math.max(-1, Math.min(1, astar))) / 3;
  const x1 = 2 * Math.cos(th - Math.PI / 3);
  const x3 = -2 * Math.cos(th);
  const x2 = -2 * astar / (x1 * x3);
  const term = (xi, xj, xk) => {
    if(Math.abs(xi) < 1e-8) return 0;
    const den = xi * (xi - xj) * (xi - xk);
    if(Math.abs(den) < 1e-10) return 0;
    const num = (x - xi) / (x0 - xi);
    if(num <= 0) return 0;
    return 3 * (xi - astar) * (xi - astar) / den * Math.log(num);
  };
  const brace = x - x0 - 1.5 * astar * Math.log(x / x0) - term(x1, x2, x3) - term(x2, x1, x3) - term(x3, x1, x2);
  // Page–Thorne (15n) gives f; the surface flux has one more factor 1/r.
  // M^-3 retains the existing Schwarzschild normalization (F ~ R^-3).
  return Math.max(brace / (M ** 3 * x ** 4 * (x ** 3 - 3 * x + 2 * astar)), 0);
}
function peakFlux(astar, n = 256){
  const r0 = iscoR(astar) * 1.001, r1 = 9;
  let peak = 0;
  for(let i = 0; i < n; i++){
    const R = r0 + (r1 - r0) * (i + 0.5) / n;
    peak = Math.max(peak, pageThorneFlux(R, astar));
  }
  return peak;
}

function slabStep(T, col, y0, y1, len, dens, emis, thick){
  let path = 0.030;
  if(thick < 1e-4){
    // Half-open segments: a crossing at a shared endpoint belongs to its arrival.
    if(!((y0 > 0 && y1 <= 0) || (y0 < 0 && y1 >= 0))) return { T, col };
  } else if(y0 === y1){
    if(Math.abs(y0) > thick) return { T, col };
    path = len;
  } else {
    const a = (-thick - y0) / (y1 - y0), b = (thick - y0) / (y1 - y0);
    path = len * Math.max(0, Math.min(1, Math.max(a, b)) - Math.max(0, Math.min(a, b)));
  }
  const tau = dens * (0.55 + 0.6 * Math.max(0, Math.min(dens, 1))) * path / 0.030;
  col += T * emis * (1 - Math.exp(-tau));
  T *= Math.exp(-tau);
  return { T, col };
}

module.exports = { M, iscoR, schwarzschildFlux, pageThorneFlux, peakFlux, slabStep };
