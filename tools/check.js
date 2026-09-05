#!/usr/bin/env node
'use strict';
/**
 * Static checks for the drop-in visualizer (no npm deps).
 *   node tools/check.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
let failed = 0;

function fail(msg){
  console.error('FAIL  ' + msg);
  failed++;
}
function ok(msg){ console.log('ok    ' + msg); }

function run(cmd, args, opts){
  return spawnSync(cmd, args, Object.assign({ encoding: 'utf8' }, opts));
}

const start = html.lastIndexOf('<script>');
const end = html.lastIndexOf('</script>');
if(start < 0 || end <= start){
  fail('index.html: no trailing inline <script>');
} else {
  const js = html.slice(start + 8, end);
  const tmp = path.join(os.tmpdir(), 'gargantua-check.js');
  fs.writeFileSync(tmp, js);
  const r = run(process.execPath, ['--check', tmp]);
  if(r.status !== 0){
    fail('JS syntax: ' + (r.stderr || r.stdout || 'node --check failed').trim());
  } else {
    ok('inline JS syntax (' + js.split(/\n/).length + ' lines)');
  }
}

const ids = [];
const idRe = /\bid=["']([^"']+)["']/g;
let m;
while((m = idRe.exec(html))) ids.push(m[1]);
const seen = Object.create(null);
let dupId = false;
for(const id of ids){
  if(seen[id]){ fail('duplicate id="' + id + '"'); dupId = true; }
  else seen[id] = true;
}
if(!dupId) ok('unique HTML ids (' + ids.length + ')');

if(!/<meta\s+name=["']viewport["']/i.test(html)) fail('missing <meta name="viewport">');
else ok('viewport meta');

const btnRe = /<button\b([^>]*)>/g;
while((m = btnRe.exec(html))){
  const attrs = m[1];
  if(!/\btype\s*=/.test(attrs)) fail('button without type:' + attrs.trim());
}
ok('button type attributes');

{
  if(!fs.existsSync(path.join(root, 'stars.js'))) fail('stars.js missing');
  else {
    const stars = fs.readFileSync(path.join(root, 'stars.js'), 'utf8');
    if(!/window\.STAR_COUNT=\d+/.test(stars) || !/window\.STARS_B64="/.test(stars))
      fail('stars.js missing STAR_COUNT / STARS_B64');
    else ok('stars.js catalog');
  }
}
const build = path.join(__dirname, 'build-stars.js');
{
  const r = run(process.execPath, ['--check', build]);
  if(r.status !== 0) fail('build-stars.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/build-stars.js syntax');
}
{
  const r = run(process.execPath, ['--check', path.join(__dirname, 'compare-table-image.js')]);
  if(r.status !== 0) fail('compare-table-image.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/compare-table-image.js syntax');
}
{
  const r = run(process.execPath, ['--check', path.join(__dirname, 'trace-stats.js')]);
  if(r.status !== 0) fail('trace-stats.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/trace-stats.js syntax');
}
{
  const r = run(process.execPath, ['--check', path.join(__dirname, 'disk-profile.js')]);
  if(r.status !== 0) fail('disk-profile.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/disk-profile.js syntax');
}

function grabConst(name){
  const re = new RegExp('const ' + name + ' = `([\\s\\S]*?)`;');
  const mm = html.match(re);
  return mm ? mm[1] : null;
}

const shaderList = require('./shaders.json');
{
  let count = 0;
  for(const s of shaderList){
    const src = fs.readFileSync(path.join(root, s.file), 'utf8');
    const constants = {};
    for(const c of src.matchAll(/const\s+(?:float\s+)?(\w+)\s*=\s*([\d.]+);/g)) constants[c[1]] = +c[2];
    for(const call of src.matchAll(/smoothstep\(\s*([^,()]+),\s*([^,()]+),/g)){
      const evaluate = text => {
        if(!/^[\w.\s+*/-]+$/.test(text)) return NaN;
        try { return vm.runInNewContext(text, constants, { timeout: 20 }); } catch { return NaN; }
      };
      const a = evaluate(call[1]), b = evaluate(call[2]);
      if(Number.isFinite(a) && Number.isFinite(b)){
        count++;
        if(a >= b) fail(s.file + ': undefined smoothstep edges ' + call[1] + ', ' + call[2]);
      }
    }
  }
  ok('ordered constant smoothstep bounds (' + count + ')');
}
{
  const r = run(process.execPath, ['--check', path.join(__dirname, 'embed-shaders.js')]);
  if(r.status !== 0) fail('embed-shaders.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/embed-shaders.js syntax');
}
{
  const r = run(process.execPath, ['--check', path.join(__dirname, 'lint-js.js')]);
  if(r.status !== 0) fail('lint-js.js: ' + (r.stderr || 'syntax error').trim());
  else ok('tools/lint-js.js syntax');
}
{
  const lint = require('./lint-js');
  const r = lint.lintFile(htmlPath);
  for(const o of r.oks) ok(o);
  for(const f of r.fails) fail('lint: ' + f);
}
{
  let drift = 0;
  for(const s of shaderList){
    const disk = fs.readFileSync(path.join(root, s.file), 'utf8');
    const inline = grabConst(s.name);
    if(inline === null){ fail(s.name + ' missing in index.html'); drift++; continue; }
    if(disk !== inline){ fail(s.name + ' drifted from ' + s.file + ' — run node tools/embed-shaders.js'); drift++; }
  }
  if(!drift) ok('HTML shaders match shaders/ (' + shaderList.length + ')');
}

{
  const derRe = /\b(dpdx|dpdy|dpdxCoarse|dpdyCoarse|fwidth)\s*\(/;
  let derOk = true;
  for(const s of shaderList){
    if(!String(s.name).startsWith('WGSL_')) continue;
    const src = fs.readFileSync(path.join(root, s.file), 'utf8');
    if(derRe.test(src)){
      fail(s.name + ' uses dpdx/dpdy (Tint rejects derivatives in non-uniform helper flow)');
      derOk = false;
    }
  }
  if(derOk) ok('WGSL has no dpdx/dpdy helpers');
}
{
  for(const s of shaderList){
    if(!s.stage) continue;
    const file = path.join(root, s.file);
    const r = run('glslangValidator', ['-S', s.stage, file]);
    if(r.error && r.error.code === 'ENOENT'){
      console.log('skip  glslangValidator not in PATH');
      break;
    }
    if(r.status !== 0){
      fail(s.name + ':\n' + ((r.stdout || '') + (r.stderr || '')).trim());
    } else {
      ok(s.name + ' glslang');
    }
  }
}

{
  const glsl = fs.readFileSync(path.join(root, 'shaders/glsl/scene.glsl'), 'utf8');
  const wgsl = fs.readFileSync(path.join(root, 'shaders/wgsl/scene.wgsl'), 'utf8');
  const gFns = new Set([...glsl.matchAll(/^(?:void|float|vec[234]|mat[234]|bool|int|uint|Disk|TraceResult)\s+(\w+)\s*\(/gm)].map(x => x[1]));
  const wFns = new Set([...wgsl.matchAll(/^fn\s+(\w+)\s*\(/gm)].map(x => x[1]));
  gFns.delete('main');
  const onlyG = [...gFns].filter(n => !wFns.has(n)).sort();
  const onlyW = [...wFns].filter(n => !gFns.has(n)).sort();
  if(onlyG.length || onlyW.length){
    fail('GLSL/WGSL scene fn drift — GLSL-only: ' + (onlyG.join(', ') || '—') + ' ; WGSL-only: ' + (onlyW.join(', ') || '—'));
  } else {
    ok('GLSL/WGSL scene fns aligned (' + gFns.size + ')');
  }
  if(!glsl.includes('void orbitRK4')) fail('GLSL missing orbitRK4');
  else if(!wgsl.includes('fn orbitRK4')) fail('WGSL missing orbitRK4');
  else ok('Sch orbitRK4 present in both scenes');
  if(!glsl.includes('rph = 1.502') && !glsl.includes('rph=1.502')) fail('GLSL Sch photon ring constant missing');
  else if(!wgsl.includes('rph = 1.502')) fail('WGSL Sch photon ring constant missing');
  else ok('Sch photon ring rph=1.502 in both scenes');
  for(const c of ['DISK_IN = 3.0', 'DISK_OUT = 9.0', 'NT_PEAK = 0.00091671575', 'SCH_MU = 4.0/27.0']){
    if(!glsl.includes(c) || !wgsl.includes(c)) fail('constant mismatch: ' + c);
  }
  ok('shared scene constants match');
}
{
  const gb = fs.readFileSync(path.join(root, 'shaders/glsl/bright.glsl'), 'utf8');
  const wb = fs.readFileSync(path.join(root, 'shaders/wgsl/bright.wgsl'), 'utf8');
  for(const c of ['0.03125', '0.0625', '0.125', '6.8', '4.0']){
    if(!gb.includes(c) || !wb.includes(c)) fail('Karis/knee mismatch: ' + c);
  }
  ok('Karis bloom weights match GLSL/WGSL');
}

if(failed){
  console.error('\n' + failed + ' check(s) failed');
  process.exit(1);
}
console.log('\nall checks passed');
