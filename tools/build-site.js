#!/usr/bin/env node
'use strict';
// Static bundle for OpenAI Sites (.openai/hosting.json) and other hosts:
// the drop-in page, its sky assets and the frozen WebGL2 fallback.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
fs.rmSync(output, { recursive: true, force: true });
for (const name of ['index.html', 'stars.js', 'milkyway.js', 'legacy/index.html']) {
  fs.mkdirSync(path.dirname(path.join(output, name)), { recursive: true });
  fs.copyFileSync(path.join(root, name), path.join(output, name));
}
console.log('Static site ready in dist/');
