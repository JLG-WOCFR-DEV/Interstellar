#!/usr/bin/env node
'use strict';
/**
 * The sounds of web/sound.js, held with those of crates/gargantua-core/src/sound.rs
 * to one fixture:
 *   node tools/test-sound.js
 *   node tools/test-sound.js --write   # after a change of the sounds
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const file = path.join(root, 'tools/fixtures/sound.json');
const clips = JSON.parse(fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/const SOUND_CLIPS = (\{[^}]+\});/)[1]);
const { soundBank, soundCues, soundFront, soundNear, soundBurn } = new Function('SOUND_CLIPS',
  fs.readFileSync(path.join(root, 'web/sound.js'), 'utf8') + '\nreturn { soundBank, soundCues, soundFront, soundNear, soundBurn };')(clips);

assert.deepEqual(soundBurn(null, 0.9), [], 'entering at high thrust');
assert.deepEqual(soundBurn(0.9, 0.2), [], 'throttling down');
assert.deepEqual(soundBurn(0.4, 0.9), [[15, 1, -0.46, 1], [16, 1, 0.18, 1]]);
assert.deepEqual(soundBurn(0.4, 0.56).concat(soundBurn(0.56, 0.82), soundBurn(0.82, 0.9)), soundBurn(0.4, 0.9));

const PARTS = 16;
const bank = soundBank.make.map(make => {
  let data = make();
  if (data.next) { let slice; while (!(slice = data.next()).done); data = slice.value; }
  const levels = Array.from({ length: PARTS }, (_, k) => {
    const part = data.subarray(Math.floor(k*data.length/PARTS), Math.floor((k + 1)*data.length/PARTS));
    return Math.sqrt(part.reduce((sum, x) => sum + x*x, 0)/part.length);
  });
  return { length: data.length, levels: levels.map(x => +x.toFixed(8)) };
});
const cues = soundCues(0, 120, true);
if (process.argv.includes('--write')) {
  fs.writeFileSync(file, '{"bank": [\n' + bank.map(x => JSON.stringify(x)).join(',\n') + '\n], "cues": [\n' + cues.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n');
  console.log('wrote tools/fixtures/sound.json');
  process.exit(0);
}
const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(bank.length, fixture.bank.length);
for (const [i, { length, levels }] of bank.entries()) {
  assert.equal(length, fixture.bank[i].length, `length of sound ${i}`);
  levels.forEach((x, k) => assert.ok(Math.abs(x - fixture.bank[i].levels[k]) < 1e-5, `sound ${i}, part ${k}: ${x}`));
}
assert.deepEqual(cues, fixture.cues);
let cut = 0;
for (let i = 0; i < 7200; i++) cut += soundCues(i/60, (i + 1)/60, true).length;
assert.equal(cut, cues.length, 'cut in images, the time starts the same sounds');
assert.ok(soundCues(0, 120, false).every(([sound]) => sound < 12), 'dust only in Cinema');
// Every 21 units of the disk's time, and never on a jump of it.
let fronts = 0;
for (let t = 0; t < 84; t += 0.016) fronts += soundFront(t, t + 0.016, 12.6);
assert.equal(fronts, 4);
assert.equal(soundFront(0, 50, 12.6), false);
assert.ok(soundNear(17) === 0 && soundNear(3) === 1);
console.log('ok    sounds and cues match the fixture');
