#!/usr/bin/env node
'use strict';
/**
 * Keep index.html drop-in: shaders live in shaders/, then:
 *   node tools/embed-shaders.js            # files -> index.html
 *   node tools/embed-shaders.js --extract  # index.html -> files
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const list = require('./shaders.json');

function grab(html, name){
  const m = html.match(new RegExp('const ' + name + ' = `([\\s\\S]*?)`;'));
  if(!m) throw new Error('missing const ' + name + ' in index.html');
  return m[1];
}

function wrap(name, src){
  if(src.includes('`') || src.includes('${'))
    throw new Error(name + ': shader contains ` or ${ — cannot embed in a JS template');
  return 'const ' + name + ' = `' + src + '`;';
}

const extract = process.argv.includes('--extract');
if(extract){
  const html = fs.readFileSync(htmlPath, 'utf8');
  for(const s of list){
    const dest = path.join(root, s.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, grab(html, s.name));
    console.log('extract', s.file);
  }
  process.exit(0);
}

let html = fs.readFileSync(htmlPath, 'utf8');
let n = 0;
for(const s of list){
  const src = fs.readFileSync(path.join(root, s.file), 'utf8');
  const re = new RegExp('const ' + s.name + ' = `[\\s\\S]*?`;');
  if(!re.test(html)) throw new Error('cannot replace ' + s.name);
  html = html.replace(re, () => wrap(s.name, src));
  n++;
  console.log('embed', s.name, '←', s.file);
}
fs.writeFileSync(htmlPath, html);
console.log('wrote index.html (' + n + ' shaders)');
