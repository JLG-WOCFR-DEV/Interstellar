#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');
const dest = path.resolve(process.env.OUTPUT_DIR || path.join(root, 'artifacts/gargantua-ux1'));
fs.mkdirSync(dest, { recursive: true });
const files = {};
for (const file of ['index.html', 'stars.js', 'milkyway.js']) {
  const data = fs.readFileSync(path.join(root, file));
  fs.writeFileSync(path.join(dest, file), data);
  files[file] = createHash('sha256').update(data).digest('hex');
}
fs.writeFileSync(path.join(dest, 'DEMARRER.txt'),
  'Gargantua UX1 (candidat local)\n\n' +
  'Dans ce dossier : python3 -m http.server 4173 --bind 127.0.0.1\n' +
  'Puis ouvrir http://127.0.0.1:4173/\n\n' +
  'WebGL2 : moteur livrable. WebGPU : expérimental, identifié Apple Metal\n' +
  'sur la machine de preuve ; pas une certification universelle.\n' +
  'Deux vues S | K (B), repères H, vues nommées, lien L, capture S.\n' +
  'snap=1 fige un instant ; un tour cinématique reprend au début.\n' +
  'PNG SDR, pas un export HDR. Physique approximative.\n' +
  'Ce dossier n’est pas la livraison J3 et n’est pas un tag de version.\n'
);
fs.writeFileSync(path.join(dest, 'manifest.json'), JSON.stringify({
  version: '1.1.0',
  jalon: 'UX1',
  files
}, null, 2) + '\n');
console.log(JSON.stringify({ directory: dest, version: '1.1.0', jalon: 'UX1', files }));
