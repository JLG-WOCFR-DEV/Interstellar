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
const { createHash } = require('crypto');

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
  for(const name of ['stars-hyg.js', 'stars.js']){
    const stars = fs.readFileSync(path.join(root, name), 'utf8');
    const count = Number(stars.match(/window\.STAR_COUNT=(\d+)/)?.[1]);
    const payload = stars.match(/window\.STARS_B64="([A-Za-z0-9+/=]+)"/)?.[1];
    if(!count || !payload || Buffer.from(payload, 'base64').length !== 6*count)
      fail(name+' inconsistent catalogue length');
    else ok(name+' catalog');
  }
}
{
  // Frozen 2d7f1f7:index.html with only src="../stars.js" adapted.
  const legacy = path.join(root, 'legacy/index.html');
  const expected = '90bcc5380459c0cda87c98cf2e4886411c0bbd241a2807babea7e594a78dbd24';
  if(!fs.existsSync(legacy)) fail('legacy/index.html missing');
  else if(createHash('sha256').update(fs.readFileSync(legacy)).digest('hex') !== expected)
    fail('legacy/index.html differs from the frozen V1 (2d7f1f7 + stars.js path)');
  else ok('frozen V1 fallback integrity');
}
// Check every development entry point and helper; new harness files must not
// silently escape the syntax check when the catalog grows.
const failuresBeforeSyntax = failed;
for(const name of fs.readdirSync(__dirname).filter(n=>n.endsWith('.js'))){
  const r = run(process.execPath, ['--check', path.join(__dirname, name)]);
  if(r.status !== 0) fail(name + ': ' + (r.stderr || 'syntax error').trim());
}
if(failed === failuresBeforeSyntax) ok('development JavaScript syntax');

function grabConst(name){
  const re = new RegExp('const ' + name + ' = `([\\s\\S]*?)`;');
  const mm = html.match(re);
  return mm ? mm[1] : null;
}

const shaderList = require('./shaders.json');
{
  const entryPoints = new Set(['vertex', 'fragment', 'compute']);
  const diagnosticFunctions = new Map([
    ['shaders/wgsl/scene.wgsl', new Set(['kerrRK4', 'orbitRK4'])]
  ]);
  const before = failed;
  for(const s of shaderList){
    const src = fs.readFileSync(path.join(root, s.file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
    const declarations = /((?:@\w+(?:\([^)]*\))?\s*)*)\bfn\s+(\w+)\s*\(/g;
    const calls = src.replace(declarations, '').matchAll(/\b(\w+)\s*\(/g);
    const called = new Set(Array.from(calls, m => m[1]));
    for(const [, attributes, name] of src.matchAll(declarations)){
      const stages = Array.from(attributes.matchAll(/@(\w+)/g), m => m[1]);
      if(stages.some(stage => entryPoints.has(stage)) || diagnosticFunctions.get(s.file)?.has(name)) continue;
      if(!called.has(name)) fail(s.file + ': unused WGSL function ' + name);
    }
  }
  if(failed === before) ok('WGSL functions are called or explicitly allowed');
}
{
  // Tint refuses a && b || c without parentheses; naga lets it through.
  const before = failed;
  for(const s of shaderList){
    const src = fs.readFileSync(path.join(root, s.file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, c => c.replace(/[^\n]/g, ' '));
    let line = 1;
    const groups = [''];
    for(const [token] of src.matchAll(/\n|&&|\|\||[(){}[\],;]/g)){
      if(token === '\n') line++;
      else if('([{'.includes(token)) groups.push('');
      else if(')]}'.includes(token)) groups.pop();
      else if(token === ',' || token === ';') groups[groups.length - 1] = '';
      else if(!groups.at(-1)) groups[groups.length - 1] = token;
      else if(groups.at(-1) !== token) fail(s.file + ':' + line + ': && and || need parentheses');
    }
  }
  if(failed === before) ok('WGSL && and || are never mixed');
}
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
  // Tint rejects derivatives in non-uniform flow. Only skyQuadStars (E1) may
  // use them, and only entry-point bodies may call it, after their branches;
  // fillFrom is the body of fsFill and fsHoldFill. fsHoldSort sorts by quads.
  const derRe = /\b(dpdx|dpdy|dpdxCoarse|dpdyCoarse|dpdxFine|dpdyFine|fwidth|fwidthFine|fwidthCoarse)\s*\(/;
  const allowed = 'skyQuadStars';
  let derOk = true;
  for(const s of shaderList){
    if(!String(s.name).startsWith('WGSL_')) fail('non-WGSL shader entry: ' + s.name);
    const src = fs.readFileSync(path.join(root, s.file), 'utf8');
    const fns = src.split(/\n(?=(?:@\w+(?:\([^)]*\))?\s+)*fn\s)/);
    for(const chunk of fns){
      if(!derRe.test(chunk)) continue;
      const name = (chunk.match(/\bfn\s+(\w+)/) || [])[1];
      if(name !== allowed && name !== 'fsHoldSort'){
        fail(s.name + ': ' + (name || 'top level') + ' uses derivatives (only ' + allowed + ' may)');
        derOk = false;
      }
    }
    const callers = new Set();
    for(const chunk of fns){
      const name = (chunk.match(/\bfn\s+(\w+)/) || [])[1];
      if(name && name !== allowed && new RegExp('\\b' + allowed + '\\s*\\(').test(chunk)) callers.add(name);
    }
    for(const name of callers){
      if(!['sceneLight', 'fillFrom', 'rcTraceRay', 'fsSun'].includes(name)){
        fail(s.name + ': ' + name + ' calls ' + allowed + ' (entry points only)');
        derOk = false;
      }
    }
    // sceneLight is the body shared by fs, fsHalf and the four that keep the
    // hole behind a planet: nothing else may enter it.
    for(const chunk of fns){
      const name = (chunk.match(/\bfn\s+(\w+)/) || [])[1];
      if(!name || ['sceneLight', 'fs', 'fsHalf', 'fsHole', 'fsHoldHalf', 'fsHoldKnown', 'fsHold'].includes(name) || !/\bsceneLight\s*\(/.test(chunk)) continue;
      fail(s.name + ': ' + name + ' calls sceneLight (entry points of the scene only)');
      derOk = false;
    }
    for(const chunk of fns){
      const name = (chunk.match(/\bfn\s+(\w+)/) || [])[1];
      if(!name || ['fillFrom', 'fsFill', 'fsHoldFill'].includes(name) || !/\bfillFrom\s*\(/.test(chunk)) continue;
      fail(s.name + ': ' + name + ' calls fillFrom (fsFill and fsHoldFill only)');
      derOk = false;
    }
  }
  if(derOk) ok('WGSL derivatives confined to skyQuadStars and fsHoldSort at entry level');
}

if(failed){
  console.error('\n' + failed + ' check(s) failed');
  process.exit(1);
}
console.log('\nall checks passed');
