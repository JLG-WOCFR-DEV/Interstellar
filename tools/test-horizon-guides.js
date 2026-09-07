#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const { iscoR: diskIsco } = require('./disk-profile');
const G = require('./horizon-guides');

assert.equal(G.rHorizon(0), 1);
assert.equal(G.iscoR(0), 3);
assert.equal(G.iscoR(0), diskIsco(0));
assert.equal(G.equatorialRho(1, 0), 1);
assert.equal(G.equatorialRho(3, 0), 3);

const hi = G.markerSet(0.998);
assert.equal(hi.iscoBL, diskIsco(0.998));
assert.ok(hi.horizonBL > 0.53 && hi.horizonBL < 0.54, 'high-spin r₊ '+hi.horizonBL);
assert.ok(hi.iscoBL > hi.horizonBL, 'ISCO outside horizon');
assert.ok(hi.iscoBL < 0.62, 'high-spin ISCO stays near the horizon '+hi.iscoBL);
assert.ok(hi.horizonRho > hi.horizonBL, 'Kerr equatorial ρ² = r²+a²');
assert.ok(Math.abs(hi.horizonRho - Math.sqrt(hi.horizonBL * hi.horizonBL + 0.499 * 0.499)) < 1e-12);

const lines = G.legendLines(0.6);
assert.ok(lines.some(s => /coupe équatoriale/i.test(s)));
assert.ok(lines.some(s => /ISCO/.test(s) && /Rs/.test(s)));
assert.ok(lines.some(s => /ombre/.test(s)));
assert.ok(lines.some(s => /anneau Cinéma/.test(s)));
assert.ok(!lines.some(s => /silhouette|lensed shadow/i.test(s)));

assert.ok(Math.abs(G.rPhoton(0, false) - 1.5) < 1e-12);
assert.ok(Math.abs(G.rPhoton(0, true) - 1.5) < 1e-12);
assert.equal(G.rPhoton(0.6, false) < G.rPhoton(0.6, true), true);
const ph = G.markerSet(0.998);
assert.ok(ph.photonProgradeBL > ph.horizonBL, 'prograde photons outside horizon');
assert.ok(ph.photonRetrogradeBL > ph.photonProgradeBL);
assert.ok(Math.abs(G.schwarzschildShadowB() - 1.5 * Math.sqrt(3)) < 1e-12);
assert.ok(G.schwarzschildShadowB() > G.rPhoton(0, false), 'shadow impact > photon orbit');

console.log(JSON.stringify({
  ok: 'C3 horizon guides',
  spinZero: G.markerSet(0),
  highSpin: hi,
  photon: { pro: G.rPhoton(0.6, false), ret: G.rPhoton(0.6, true), shadowB: G.schwarzschildShadowB() }
}));
