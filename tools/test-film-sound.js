#!/usr/bin/env node
'use strict';
// Local SON5 integration check, with a real GPU, ffmpeg and ffprobe.
// With --full, render all 70 seconds of each flight instead of a short cut.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gargantua-film-'));
const full = process.argv.includes('--full');
const [start, end] = full ? [0, 70] : [37, 40];
const rate = 48000, stride = 4;
const run = (cmd, args) => execFileSync(cmd, args, {
  cwd: path.join(__dirname, '..'), maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
});

function render(name, fps, instants, from, to, audio) {
  const file = path.join(dir, name);
  run('cargo', ['run', '--release', '-q', '-p', 'gargantua-wgpu', '--example', 'film', '--',
    file, '--plan', 'ocean', '--de', String(from), '--a', String(to), '--ips', String(fps),
    '--instants', String(instants), '--taille', '128x72', '--pas', '48', '--h264', ...audio]);
  const { streams } = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]));
  const [video, sound] = streams;
  assert.equal(video.codec_type, 'video');
  if (name.endsWith('.png') || !audio.includes('--son')) {
    assert.equal(streams.length, 1, name);
    return;
  }
  assert.equal(sound.codec_name, name.endsWith('.mkv') ? 'flac' : 'aac');
  assert.equal(sound.channels, 2);
  assert.equal(Number(sound.sample_rate), rate);
  assert.equal(Number(video.start_time), 0);
  assert.equal(Number(sound.start_time), 0);
  if (name.endsWith('.mp4')) {
    assert.equal(Number(video.nb_frames), fps * (to - from));
    assert.ok(Math.abs(Number(sound.duration) - (to - from)) < 1 / fps);
  }
  const bytes = run('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-f', 's16le', '-']);
  const size = stride * rate * (to - from);
  // AAC can pad the final block to 1024 samples.
  assert.ok(bytes.length >= size && bytes.length < size + 1024 * stride, name);
  return bytes.subarray(0, size);
}

try {
  // Compare the decoded wave to a lossless cut, spanning a two-second join.
  const ref = render('wave.mkv', 24, 1, 37, 40, ['--son']);
  let first;
  for (const fps of [24, 60]) for (const instants of [1, 16]) {
    const name = fps + '-' + instants + '.mp4';
    const track = render(name, fps, instants, start, end, ['--son']);
    if (first) assert.ok(first.equals(track), name + ' changes the decoded mix');
    first = track;
    const offset = (37 - start) * stride * rate;
    let error = 0, power = 0;
    for (let i = 0; i < ref.length; i += 2) {
      const expected = ref.readInt16LE(i);
      error += (track.readInt16LE(offset + i) - expected) ** 2;
      power += expected ** 2;
    }
    assert.ok(power > 0 && error / power < 0.1, name + ' missing or displaced wave');
    console.log('ok    ' + name + ' relative audio error ' + (error / power).toFixed(4));
  }
  render('silent.mp4', 24, 1, 37, 37.5, []);
  render('still.png', 24, 1, 37, 37.5, ['--son']);
  console.log('ok    silent film and still');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
