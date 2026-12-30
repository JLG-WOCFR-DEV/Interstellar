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
const { soundUndock, soundBank, soundCues, soundFront, soundNear, soundBurn, soundAir, soundWave, soundCaught, soundNotes, SOUND_ABOARD, SOUND_DUSTY, SOUND_ICE, SOUND_FAR } = new Function('SOUND_CLIPS',
  fs.readFileSync(path.join(root, 'web/sound.js'), 'utf8') + '\nreturn { soundUndock, soundBank, soundCues, soundFront, soundNear, soundBurn, soundAir, soundWave, soundCaught, soundNotes, SOUND_ABOARD, SOUND_DUSTY, SOUND_ICE, SOUND_FAR };')(clips);

assert.deepEqual(soundBurn(null, 0.9), [], 'entering at high thrust');
assert.deepEqual(soundBurn(0.9, 0.2), [[22, 1, 0.44, 0.86]], 'throttling down');
assert.deepEqual(soundBurn(0.4, 0.9), [[18, 1, -0.46, 1], [20, 1, 0.08, 1], [19, 1, 0.18, 1]]);
assert.deepEqual(soundBurn(0.4, 0.56).concat(soundBurn(0.56, 0.82), soundBurn(0.82, 0.9)), soundBurn(0.4, 0.9));

assert.deepEqual(soundBurn(0.9, 0.95), [[21, 1, -0.32, 0.90]]);
assert.deepEqual(soundBurn(0.95, 1).concat(soundBurn(0.45, 0.2)), []);

// The latches of the undocking, once, from its start only.
const latches = [];
for (let i = 1; i < 480; i++) latches.push(...soundUndock(i > 1 ? (i - 1)/60 : null, i/60));
assert.deepEqual(latches.map(([sound]) => sound), [18, 18, 21, 22, 20, 19]);
assert.deepEqual([soundUndock(null, 4), soundUndock(3, null)], [[], []]);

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
const aboard = soundCues(0, 120, SOUND_DUSTY), cues = aboard.concat(soundCues(0, 120, SOUND_ICE), soundCues(0, 120, SOUND_FAR));
const notes = soundNotes(0, 200);
// [world (0 ocean, 1 ice, 2 sand), altitude, before the crest, its height, its foam], then what is heard of it
// in the open, and aboard.
const air = [
  [0, 0.003, 0.0312, 0.008, 0.7], [0, 0.0092, -0.001, 0.008, 1], [0, 0.003, 1, 0, 0], [0, 0.032, 0.02, 0.0078, 0.4],
  [0, 0.09, -0.03, 0.007, 0.2], [0, 0.9, 0.01, 0.007, 1], [1, 0.005, 0.01, 0.007, 1], [1, 0.0178, 0, 0, 0], [1, 0.06, 0, 0, 0],
  [2, 0.005, 0, 0, 0], [2, 0.03, 0.01, 0.007, 1],
].map(([world, high, s, crest, breaks]) => {
  const at = { world: ['ocean', 'ice', 'sand'][world], high, s, crest, breaks };
  return [world, high, s, crest, breaks, ...soundAir(at, false), ...soundAir(at, true), soundWave(at)];
});
if (process.argv.includes('--write')) {
  fs.writeFileSync(file, '{"bank": [\n' + bank.map(x => JSON.stringify(x)).join(',\n') + '\n], "cues": [\n' + cues.map(x => JSON.stringify(x)).join(',\n') + '\n], "notes": [\n' + notes.map(x => JSON.stringify(x)).join(',\n') + '\n], "air": [\n' + air.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n');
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
assert.deepEqual(air, fixture.air);
assert.deepEqual(notes, fixture.notes);
let played = 0;
for (let i = 0; i < 12000; i++) played += soundNotes(i/60, (i + 1)/60).length;
assert.equal(played, notes.length, 'cut in images, the organ plays the same notes');
let cut = 0;
for (let i = 0; i < 7200; i++) cut += soundCues(i/60, (i + 1)/60, SOUND_DUSTY).length;
assert.equal(cut, aboard.length, 'cut in images, the time starts the same sounds');
assert.ok(soundCues(0, 120, SOUND_ABOARD).every(([sound]) => sound < 12), 'dust only in Cinema');
// Every 21 units of the disk's time, and never on a jump of it.
let fronts = 0;
for (let t = 0; t < 84; t += 0.016) fronts += soundFront(t, t + 0.016, 12.6);
assert.equal(fronts, 4);
assert.equal(soundFront(0, 50, 12.6), false);
assert.ok(soundNear(17) === 0 && soundNear(3) === 1);
// Silence in space, and one crash when a crest goes by, none when the view jumps.
assert.deepEqual(soundAir({ world: 'ocean', high: 0.12, s: 0.01, crest: 0.008, breaks: 1 }, true).slice(0, 5), [0, 0, 0, 0, 0]);
assert.deepEqual(soundAir({ world: 'ice', high: 0.9, s: 1, crest: 0, breaks: 0 }, false).slice(0, 5), [0, 0, 0, 0, 0]);
const at = (x, world = 'ocean') => ({ world, high: 0.009, s: 0.008*x, crest: 0.008, breaks: 1 });
assert.ok(soundCaught(at(0.1), at(-0.1)) && !soundCaught(at(-0.1), at(0.1)) && !soundCaught(at(20), at(-20)));
assert.ok(!soundCaught(null, at(-0.1)) && !soundCaught(at(0.1, 'ice'), at(-0.1, 'sand')) && !soundCaught(at(-0.1), at(-0.2)));
console.log('ok    sounds and cues match the fixture');
