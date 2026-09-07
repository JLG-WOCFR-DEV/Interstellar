# Gargantua 1.1.0 — J3 pédagogique

Jalon J3 de la roadmap : deux vues comparables, repères, liens et presets
reproductibles, sur l’application autonome. La V1 contemplative reste
[RELEASE_V1.md](RELEASE_V1.md). Pas de tag GitHub ni fusion `main` dans ce lot.

## Démarrer

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Ouvrir http://127.0.0.1:4173/. `npm run package:j3` copie `index.html` et
`stars.js` dans `artifacts/gargantua-j3`, avec instructions et SHA-256.

## Comportement livré

- Paire S | K : deux images complètes, bloom isolé, capture libellée (C0–C2).
- Repères H : coupe équatoriale horizon / ISCO / photons, pas l’ombre (C3–C4).
- Six vues nommées, liens `v=1`, `snap=1` vs tour cinématique, repli copie (C5).
- Pannes en comparaison : cibles du second panneau libérées ; reprise avec
  `compare=1` (S0). Petit écran et clavier `B` (S1).
- WebGPU identifié Apple Metal 3 sur la machine M3 ; WebGL2 reste le défaut.

## Conditions testées

Chromium de test 151, Darwin arm64, Apple M4. `npm test`, `check`, `lint`,
`test:s0-compare`, `test:s1-compare`, `test:s2-package` (dossier autonome).

## Limites

- Deux suites GPU WebGPU restent hors seuil historique (cas photon quasi
  critique ; dernier pas Kerr). Ce n’est pas une certification WebGPU universelle.
- HDR/PQ expérimentaux. PNG SDR, pas un export HDR (X3).
- Physique : 48 rayons haut spin inachevés ; couleur thermique calibrée, pas
  une température mesurée.
- Tactile et DPR : émulation Chromium, pas un téléphone matériel.
- Tour `cam=cinematic` : reprise au début, pas un instant figé.
- Pas de comptes, galerie, CI GitHub Actions, ni expériences X0–X4.

Preuve : [S2.md](docs/validation/S2.md). Candidat : branche `s2-j3-delivery`.
