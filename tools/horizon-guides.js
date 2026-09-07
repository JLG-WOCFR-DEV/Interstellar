'use strict';
// CPU markers for C3/C4. Radii in Rs (G=c=1, Rs=2M=1, M=0.5).
// Equatorial overlay is a Euclidean cut, not the lensed silhouette.
const { iscoR } = require('./disk-profile');
const M = 0.5;

function rHorizon(astar){
  const a = Math.max(0, Math.min(0.998, astar)) * M;
  return M + Math.sqrt(Math.max(0, M * M - a * a));
}
// Prograde (false) matches shaders/glsl rPhoton. Retrograde uses +a★.
function rPhoton(astar, retrograde){
  const chi = Math.max(0, Math.min(0.998, astar));
  const arg = retrograde ? chi : -chi;
  return 1 + Math.cos((2 / 3) * Math.acos(Math.max(-1, Math.min(1, arg))));
}
function schwarzschildShadowB(){
  return 3 * Math.sqrt(3) * M;
}
function equatorialRho(rBL, astar){
  const a = Math.max(0, Math.min(0.998, astar)) * M;
  return Math.sqrt(rBL * rBL + a * a);
}
function markerSet(astar){
  const spin = Math.max(0, Math.min(0.998, astar));
  const rh = rHorizon(spin);
  const risco = iscoR(spin);
  const rph = rPhoton(spin, false);
  const rphR = rPhoton(spin, true);
  return {
    astar: spin,
    horizonBL: rh,
    iscoBL: risco,
    photonProgradeBL: rph,
    photonRetrogradeBL: rphR,
    shadowB: spin === 0 ? schwarzschildShadowB() : null,
    horizonRho: equatorialRho(rh, spin),
    iscoRho: equatorialRho(risco, spin),
    photonProgradeRho: equatorialRho(rph, spin),
    photonRetrogradeRho: equatorialRho(rphR, spin)
  };
}
function legendLines(astar){
  const m = markerSet(astar);
  const photon = m.astar === 0
    ? 'orbite photons ' + m.photonProgradeBL.toFixed(3) + ' Rs · ombre b≈' + m.shadowB.toFixed(3) + ' Rs'
    : 'photons pro ' + m.photonProgradeBL.toFixed(3) + '–rét ' + m.photonRetrogradeBL.toFixed(3) + ' Rs';
  return [
    'Coupe équatoriale (sans lensing)',
    'horizon r₊ ' + m.horizonBL.toFixed(3) + ' Rs · ISCO ' + m.iscoBL.toFixed(3) + ' Rs',
    photon,
    'a★ ' + m.astar.toFixed(3) + ' — ni ombre apparente ni anneau Cinéma'
  ];
}

module.exports = {
  M, rHorizon, iscoR, rPhoton, schwarzschildShadowB,
  equatorialRho, markerSet, legendLines
};
