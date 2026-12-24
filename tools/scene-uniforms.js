'use strict';
// Diagnostics dispatch the WGSL directly, outside the application renderer.
// Use the application's spin constants for the scene uniform in those passes.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const math = html.slice(html.indexOf('const GEO_M ='), html.indexOf('function kerrBLRjs'));
module.exports = vm.runInNewContext(math + '\ndiskSpinConstants');
