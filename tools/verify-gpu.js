#!/usr/bin/env node
'use strict';
const { spawnSync } = require('node:child_process');

const suites = ['test:gpu', 'test:cache', 'test:held', 'test:ground', 'test:render', 'test:weather', 'test:v1-render',
  'test:repeat', 'test:bloom', 'test:browser', 'test:table'];
const results = [];
for(const suite of suites){
  console.log('\n=== ' + suite + ' ===');
  const {status, signal, error} = spawnSync('npm', ['run', suite], {stdio:'inherit', shell:process.platform === 'win32'});
  if(error) console.error(error.message);
  results.push({suite, result:status === 0 ? 'PASS' : 'FAIL (' + (error?.code || signal || status) + ')'});
}
console.table(results);
if(results.some(row => row.result !== 'PASS')) process.exitCode = 1;
