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
  if(astar < 1e-5) return schwarzschildFlux(R);
  const x = Math.sqrt(R / M), x0 = Math.sqrt(rIn / M);
  const th = Math.acos(Math.max(-1, Math.min(1, astar))) / 3;
  const x1 = 2 * Math.cos(th - Math.PI / 3);
  const x2 = 2 * Math.cos(th + Math.PI / 3);
  const x3 = -2 * Math.cos(th);
  const term = (xi, xj, xk) => {
    if(Math.abs(xi) < 1e-3) return 0;
    const den = xi * (xi - xj) * (xi - xk);
    if(Math.abs(den) < 1e-10) return 0;
    const num = (x - xi) / (x0 - xi);
    if(num <= 0) return 0;
    return 3 * (xi - astar) * (xi - astar) / den * Math.log(num);
  };
  const brace = x - x0 - 1.5 * astar * Math.log(x / x0) - term(x1, x2, x3) - term(x2, x1, x3) - term(x3, x1, x2);
  const pref = (1 + astar / (x * x * x)) / Math.sqrt(Math.max(1 - 3 / (x * x) + 2 * astar / (x * x * x), 1e-12)) / x;
  return Math.max(pref * brace / (x * x * x * x), 0);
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

module.exports = { M, iscoR, schwarzschildFlux, pageThorneFlux, peakFlux };
