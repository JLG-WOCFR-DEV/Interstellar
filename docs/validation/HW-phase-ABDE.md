# Phases A, B, D et E sur GTX 1070

Commit applicatif testé `b21126335fe522117b173df227afe73c03add859`, Chromium 155.0.8059.84 avec fenêtre, WebGPU Vulkan, adaptateur `nvidia / pascal` non logiciel, pilote 580.178.04. Tests séquentiels. VRAM avant les commandes GPU entre 3028 et 3547 Mio sur 8192.

- `npm run verify` → succès.
- `npm run verify:gpu` → 8 suites sur 8, dont physique (52 cas), disque (299 cas), orientations (erreur maximale 0) et test interactif.
- `VIEW=kerr-far node tools/test-ray-cache.js` → RMSE 0,717317, fraction chaude 0,00009115.
- `VIEW=kerr-near node tools/test-ray-cache.js` → RMSE 0,135026, fraction chaude 0.
- Les vues isolées donnent les mêmes chiffres qu’en suite. Le cache occupe 7 225 344 octets pour 448 × 252 pixels, soit 64 octets/pixel. Aucun correctif antérieur nécessaire.

## Référence de coût

`SERIES=3 node tools/benchmark.js`, avec `settings.rayCache=false` explicitement après `H.prepare` dans une copie temporaire du script. Somme des durées des passes WebGPU, à 640 × 360, scène 448 × 252, qualité moyenne, 130 pas, 31 échantillons GPU par série. Médianes en ms.

| Vue | Série 1 | Série 2 | Série 3 |
| --- | ---: | ---: | ---: |
| Schwarzschild loin | 0,247 | 0,247 | 0,246 |
| Schwarzschild près | 0,209 | 0,210 | 0,210 |
| Kerr loin | 2,952 | 2,520 | 2,506 |
| Kerr près | 3,164 | 3,142 | 3,155 |
| Kerr spin 0,998 | 6,723 | 6,742 | 6,754 |

Captures PNG inspectées à `expo=0.0625`, après 24 échantillons, ([Schwarzschild loin](raw/phase-c/baseline/base-schwarzschild-far.png), [Kerr loin](raw/phase-c/baseline/base-kerr-far.png), [Kerr près](raw/phase-c/baseline/base-kerr-near.png)). Aux vues lointaines, disque doré stratifié et arêtes de lentille visibles. Au témoin Kerr proche, l’ombre occupe le cadre avec un arc fin à gauche.

Aucune suite demandée omise. Les mesures excluent la présentation, les copies et les intervalles entre passes.
