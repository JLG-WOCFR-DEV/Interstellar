# U1.c — parité Cinéma WebGL2/WebGPU

Lot / sous-lot : U1.c (retest)
Branche : `m3-metal-gpu-diag`, HEAD `127f60d`, working tree dirty
`index.html` SHA-256 : `cc0dba0367f5f50c6388a10b53f3aa56d8e345501c9e098c6409240a89c233fd`
Seuils : inchangés (résolution RMSE < 12 et hotFrac < 0,06 ; répétition RMSE ≤ 0,1 et max ≤ 1 ; parité API RMSE < 2)

## Cause

Ce n’est pas un écart de shader Cinéma, ni le masque Metal 1280, ni un composite bloom cassé au resize.

Le **premier** contexte WebGL2 du process Chromium / ANGLE Metal dessine le disque Cinéma en « casque » (cavité sombre, anneau en tirets). Le **deuxième** contexte WebGL2, et WebGPU, dessinent l’enroulement lisible.

Preuve isolateur `tools/u1-resize-parity.js`, Metal, `schwarzschild-far`, 24 samples, FX on :

| Séquence | native-320 vs 640→320 |
| --- | --- |
| Sans échauffement | RMSE 9,23, max 216 (casque puis enroulement) |
| Page WebGL2 jetée puis capture | RMSE 0, les deux enroulement |
| `warmGL2()` dans `index.html` | RMSE 0, les deux enroulement |

`test:v1-render` ouvre WebGL2 en premier : d’où RMSE 9,25 contre WebGPU. Une page isolée « scène vs FX » mélangeait le même ordre (première page casque, suivante enroulement), ce qui a d’abord ressemblé à un bug bloom.

L’utilisateur WebGL2 Metal n’a qu’un contexte : sans échauffement il voyait le casque.

## Correctif

`warmGL2()` crée un renderer WebGL2 sur un canvas 4×4, le redimensionne, le détruit, puis construit le renderer visible. Coût : compilation des shaders deux fois au boot WebGL2. Pas de changement de seuil, pas de `half()`, pas de désactivation du bloom.

## Retest

Commande : `GPU_ARGS=--use-angle=metal REPORT=docs/validation/ux/U1/c-v1-render.json OUTPUT_DIR=artifacts/ux-u1c npm run test:v1-render`

`c-v1-render.json` : `status` **passed**. 7 vues × 2 API, résolution, répétition, portraits, parité.

Parité API (RMSE, seuil 2) :

| Vue | RMSE | max |
| --- | --- | --- |
| schwarzschild-far | 0,68 | 2 |
| schwarzschild-near | 0,63 | 2 |
| kerr-far | 0,77 | 15 |
| kerr-near | 0,62 | 3 |
| kerr-high-spin | 0,78 | 2 |
| kerr-zero-physics | 0,69 | 2 |
| kerr-high-physics | 0,78 | 3 |

`npm run check` : ok.

## Limites

- Batterie 320/180 et 640/360 (le 1280 Metal reste U1.b)
- PPM d’artefacts non commitées
- Premier contexte ANGLE Metal toujours incorrect ; on le jette
- Portly `temp` a bloqué sur `zsh -l` (≈98 PTY) pendant cette session ; la batterie a tourné via `node` avec les mêmes `GPU_ARGS`
- Détecteur Impeccable toujours DEGRADED
- UX1 visuel : U1.c clos sur le contrat d’images ; U8 n’est pas fait

## Suite

U8 (candidat local UX1). U7 optionnel. Pas de fusion main.
