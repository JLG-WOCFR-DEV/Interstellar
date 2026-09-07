'use strict';
// CPU markers for C3. Radii in Rs (G=c=1, Rs=2M=1, M=0.5).
// Equatorial overlay is a Euclidean cut, not the lensed silhouette.
const { iscoR } = require('./disk-profile');
const M = 0.5;

function rHorizon(astar){
  const a = Math.max(0, Math.min(0.998, astar)) * M;
  return M + Math.sqrt(Math.max(0, M * M - a * a));
}
function equatorialRho(rBL, astar){
  const a = Math.max(0, Math.min(0.998, astar)) * M;
  return Math.sqrt(rBL * rBL + a * a);
}
function markerSet(astar){
  const spin = Math.max(0, Math.min(0.998, astar));
  const rh = rHorizon(spin);
  const risco = iscoR(spin);
  return {
    astar: spin,
    horizonBL: rh,
    iscoBL: risco,
    horizonRho: equatorialRho(rh, spin),
    iscoRho: equatorialRho(risco, spin)
  };
}
function legendLines(astar){
  const m = markerSet(astar);
  return [
    'Coupe équatoriale (sans lensing)',
    'horizon r₊ ' + m.horizonBL.toFixed(3) + ' Rs · ISCO ' + m.iscoBL.toFixed(3) + ' Rs',
    'a★ ' + m.astar.toFixed(3) + ' — pas l\'ombre apparente'
  ];
}

module.exports = { M, rHorizon, iscoR, equatorialRho, markerSet, legendLines };
