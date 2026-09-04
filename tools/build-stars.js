'use strict';
const fs = require('fs');
const path = require('path');
const catName = process.argv[2] || 'stars.8.json';
const catPath = path.isAbsolute(catName) ? catName : path.join(__dirname, catName);
const cat = require(catPath);

const feats = cat.features;
const buf = Buffer.alloc(feats.length * 6);
let n = 0;

for (const f of feats) {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  let mag = parseFloat(p.mag);
  if (!Number.isFinite(mag)) continue;
  let bv = parseFloat(p.bv);
  if (!Number.isFinite(bv)) bv = 0.5;
  bv = Math.min(2.0, Math.max(-0.5, bv));

  const o = n * 6;
  const lonN = ((lon % 360) + 360) % 360;
  const u = Math.round(lonN / 360 * 65535) & 0xffff;
  const v = Math.round((lat + 90) / 180 * 65535) & 0xffff;
  const m8 = Math.round(Math.min(255, Math.max(0, (Math.min(mag, 9) + 2) / 11 * 255)));
  const b8 = Math.round((bv + 0.5) / 2.5 * 255);

  buf[o]     = u >> 8;
  buf[o + 1] = u & 0xff;
  buf[o + 2] = v >> 8;
  buf[o + 3] = v & 0xff;
  buf[o + 4] = m8;
  buf[o + 5] = b8;
  n++;
}

const out = "window.STAR_COUNT=" + n + ";\n" +
            'window.STARS_B64="' + buf.slice(0, n * 6).toString("base64") + '";\n';
fs.writeFileSync(path.join(__dirname, '..', 'stars.js'), out);
console.log('wrote', n, 'stars from', path.basename(catPath) + ',', Math.round(n * 6 / 1024), 'KB raw,', Math.round(out.length / 1024), 'KB js');
