'use strict';
// Diagnostic evidence: executes the current production functions unchanged.
// This records defects; it is intentionally not part of the passing test suite.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
function production(name) {
  const match = html.match(new RegExp('function ' + name + '\\([^]*?\\n}'));
  if (!match) throw new Error('Missing production function: ' + name);
  return match[0];
}
const settings = {metric:'schwarzschild', cam:'orbit', spin:.6, fov:46,
  expo:.25, expoAuto:true, paused:true, doppler:true, lensing:true, stars:true,
  bloomOn:true, speed:1, hdrMode:0, style:'cinema', quality:'low', scale:.7, steps:130};
const ctx = vm.createContext({URL, URLSearchParams, settings, Math,
  location:{href:'http://localhost/?metric=kerr'}, yaw:.28, pitch:.068, dist:17.5,
  diskTime:0, hdrMode:()=>0, _qs:new URLSearchParams(),
  PRESETS:{low:{q:.45,steps:80,dpr:1}}, resizeRenderer:()=>{}, resetAccum:()=>{},
  geoRmin:()=>1.02, orbitDistMin:()=>4});
vm.runInContext(['qNum','viewUrl','applyUrlPhysics','applySettings','clampOrbitDist'].map(production).join('\n'), ctx);
const link = vm.runInContext('viewUrl().toString()', ctx);
ctx._qs = new URL(link).searchParams;
vm.runInContext('applyUrlPhysics()', ctx);
const alias = {id:'BUG-01', expected:'schwarzschild', actual:ctx.settings.metric,
  query:new URL(link).search, reproduced:ctx.settings.metric !== 'schwarzschild'};
vm.runInContext('applySettings()', ctx);
const quality = {id:'BUG-02', quality:settings.quality,
  effective:{scale:ctx._q,steps:ctx._steps},
  controlsBoundTo:{scale:settings.scale,steps:settings.steps},
  reproduced:ctx._q !== settings.scale || ctx._steps !== settings.steps};
ctx._qs = new URLSearchParams('cam=geodesic');
ctx.settings.cam = 'orbit'; ctx.dist = 2;
vm.runInContext('clampOrbitDist()', ctx);
const clamp = {id:'BUG-03', initialUrlCamera:'geodesic', currentCamera:'orbit',
  actualMinApplied:ctx.dist, expectedMin:4, reproduced:ctx.dist < 4};
const report = {method:'Node vm executing extracted production functions; BUG-01 also reproduced in live browser',
  findings:[alias,quality,clamp]};
console.log(JSON.stringify(report,null,2));
