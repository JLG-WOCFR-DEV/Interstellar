#!/usr/bin/env node
'use strict';
/**
 * Lint the drop-in page's JS (shaders stripped). No npm deps.
 *   node tools/lint-js.js
 */
const fs = require('fs');
const path = require('path');

function stripShaders(js){
  return js.replace(/const WGSL_\w+ = `[\s\S]*?`;/g, 'const SHADER="";');
}

function lintJs(js){
  const fails = [];
  const oks = [];
  const body = stripShaders(js);
  const lines = body.split(/\n/);

  // Keep template interpolations (notably the Worker source) visible.
  const code = body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,
    token => token.startsWith('`') ? token : token.replace(/[^\n]/g, ' '));
  // Top-level declarations in the page use column zero. Indented declarations
  // belong to the renderer, a Worker helper or another nested scope.
  const funcs = Array.from(code.matchAll(/^(?:async\s+)?function\s+(\w+)\s*\(/gm), m => m[1]);
  const unused = [];
  for(const f of funcs){
    const re = new RegExp('\\b' + f + '\\b', 'g');
    const n = (code.match(re) || []).length;
    if(n <= 1) unused.push(f);
  }
  if(unused.length) fails.push('unused function: ' + unused.join(', '));
  else oks.push('no unused top-level functions (' + funcs.length + ')');

  const eq = [];
  for(let i = 0; i < lines.length; i++){
    const line = lines[i];
    if(/(?<![=!<>])==(?!=)/.test(line) || /(?<![=!])!=(?!=)/.test(line))
      eq.push(String(i + 1));
  }
  if(eq.length) fails.push('use === / !== (lines ' + eq.join(', ') + ')');
  else oks.push('strict equality in JS');

  if(/\beval\s*\(/.test(body)) fails.push('eval() is forbidden');
  if(/document\.write\s*\(/.test(body)) fails.push('document.write is forbidden');
  if(/innerHTML\s*\+=/.test(body) || /innerHTML\s*=\s*[^'"`\n]*\+/.test(body))
    fails.push('innerHTML concatenation');
  else oks.push('no eval / innerHTML concat');

  return { fails, oks };
}

function lintFile(htmlPath){
  const html = fs.readFileSync(htmlPath, 'utf8');
  const start = html.lastIndexOf('<script>');
  const end = html.lastIndexOf('</script>');
  if(start < 0 || end <= start) return { fails: ['no inline script'], oks: [] };
  return lintJs(html.slice(start + 8, end));
}

if(require.main === module){
  const root = path.resolve(__dirname, '..');
  const r = lintFile(path.join(root, 'index.html'));
  for(const o of r.oks) console.log('ok    ' + o);
  for(const f of r.fails) console.error('FAIL  ' + f);
  process.exit(r.fails.length ? 1 : 0);
}

module.exports = { stripShaders, lintJs, lintFile };
