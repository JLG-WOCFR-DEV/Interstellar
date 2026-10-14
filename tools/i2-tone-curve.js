#!/usr/bin/env node
'use strict';
// CPU stand-in for agx() in shaders/glsl/final.glsl and shaders/wgsl/final.wgsl.
// Matrices are the row-major form of the GLSL column-major constructors.
// Linearize (pow 2.2) around the Rec.2020→sRGB matrix, then re-encode. The SDR grade (clamp, ×1.18 chroma, pow 1.03)
// matches the uHdr <= 0.5 branch. This does not measure whiteFraction.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const AgxMinEv = -12.47393;
const AgxMaxEv = 4.026069;
const SRGB_TO_REC2020 = [
  [0.6274, 0.3293, 0.0433],
  [0.0691, 0.9195, 0.0113],
  [0.0164, 0.0880, 0.8956]
];
const REC2020_TO_SRGB = [
  [1.6605, -0.5876, -0.0728],
  [-0.1246, 1.1329, -0.0083],
  [-0.0182, -0.1006, 1.1187]
];
const AGX_INSET = [
  [0.856627153315983, 0.0951212405381588, 0.0482516061458583],
  [0.137318972929847, 0.761241990602591, 0.101439036467562],
  [0.11189821299995, 0.0767994186031903, 0.811302368396859]
];
const AGX_OUTSET = [
  [1.1271005818144368, -0.11060664309660323, -0.016493938717834573],
  [-0.1413297634984383, 1.157823702216272, -0.016493938717834257],
  [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405]
];
const mul = (m, v) => m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const clamp3 = v => v.map(x => clamp(x, 0, 1));
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function agxContrast(x) {
  const x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
function agx(color) {
  let c = mul(AGX_INSET, mul(SRGB_TO_REC2020, color));
  c = c.map(x => Math.max(x, 1e-10));
  c = c.map(x => clamp((Math.log2(x) - AgxMinEv) / (AgxMaxEv - AgxMinEv), 0, 1));
  c = mul(AGX_OUTSET, c.map(agxContrast));
  c = clamp3(mul(REC2020_TO_SRGB, c.map(x => Math.pow(Math.max(x, 0), 2.2)))).map(x => Math.pow(x, 1 / 2.2));
  const peak = Math.max(c[0], c[1], c[2]);
  const luma = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const t = smoothstep(0.72, 1, peak);
  return c.map(x => luma + (x - luma) * (1 - t * 0.55));
}
function aces(color) {
  return color.map(v => (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14));
}
function sdrGrade(c) {
  c = clamp3(c);
  const luma = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return c.map(x => Math.pow(Math.max(luma + (x - luma) * 1.18, 0), 1.03));
}
function bytes(c) {
  return c.map(x => Math.round(clamp(x, 0, 1) * 255));
}
const tokens = ['0.856627153315983', '-12.47393', '4.026069', '15.5', '40.14', '0.72', '0.55', 'fn agx', 'vec3 agx'];
const glsl = fs.readFileSync(path.join(root, 'shaders/glsl/final.glsl'), 'utf8');
const wgsl = fs.readFileSync(path.join(root, 'shaders/wgsl/final.wgsl'), 'utf8');
const missing = tokens.filter(token => (token === 'fn agx' ? !wgsl.includes(token) : token === 'vec3 agx' ? !glsl.includes(token) : !glsl.includes(token) || !wgsl.includes(token)));
if (/\baces\s*\(/.test(glsl) || /\baces\s*\(/.test(wgsl)) missing.push('aces() still referenced');
const grey = agx([0.18, 0.18, 0.18]);
const peak = bytes(sdrGrade(agx([67, 52, 19].map(v => v * 0.0625))));
const core = bytes(sdrGrade(agx([12.6, 9.8, 3.5].map(v => v * 0.0625))));
const coreDim = bytes(sdrGrade(agx([12.6, 9.8, 3.5].map(v => v * 0.0625 / 1.5))));
const luma = b => 0.2126 * b[0] + 0.7152 * b[1] + 0.0722 * b[2];
let failed = 0;
function fail(msg) { failed++; console.error('fail ' + msg); }
if (missing.length) fail('shader literals: ' + missing.join(', '));
if (Math.abs(grey[0] - 0.4968) > 0.01 || Math.abs(grey[1] - grey[0]) > 1e-3) fail('middle grey ' + grey.join(','));
if (Math.min(...peak) >= 245) fail('peak still white ' + peak.join(','));
if (luma(core) - luma(coreDim) < 8) fail('core texture step ' + (luma(core) - luma(coreDim)));
const rows = [
  ['core', [12.6, 9.8, 3.5]],
  ['coreHot', [29.6, 23.1, 8.3]],
  ['doppler', [40, 30, 10]],
  ['peak', [67, 52, 19]]
];
console.log('middleGrey', grey.map(v => +v.toFixed(4)).join(','));
console.log('defaultExpo', 0.0625);
for (const [name, rgb] of rows) {
  const oldB = bytes(sdrGrade(aces(rgb.map(v => v * 0.25))));
  const newB = bytes(sdrGrade(agx(rgb.map(v => v * 0.0625))));
  console.log(name, 'ACES@0.25', oldB.join(','), 'AgX@0.0625', newB.join(','), 'min', Math.min(...newB));
}
if (failed) process.exit(1);
console.log('ok');
