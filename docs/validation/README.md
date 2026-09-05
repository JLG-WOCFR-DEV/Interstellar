# Preuves de validation

La référence applicative est `24d1e5b`. Le [manifeste M0](baseline-24d1e5b.json)
conserve une nouvelle exécution WebGL2, avec SHA applicatif et harnais, machine,
dimensions, paramètres et latences. Une seule série : aucun gain revendiqué.
Le temps du grain et l'adaptation d'exposition de cet ancien harnais varient ;
M1 doit les fixer avant de comparer des changements.

Reproduction depuis la racine, avec Playwright installé comme outil de
développement (`NODE_PATH` peut pointer vers une installation existante) :

```bash
export CHROMIUM_PATH=/usr/bin/chromium
export GPU_ARGS='--ignore-gpu-blocklist --use-gl=angle --use-angle=gl'
API=webgl2 BASELINE=24d1e5b REPORT=/tmp/interstellar-m0-reference.json node tools/benchmark.js
```

Les rapports compacts retenus sont versionnés ici. Captures, sorties brutes et
trajectoires complètes vont dans `artifacts/`, `docs/validation/raw/` (ignorés)
ou `/tmp` (éphémère). Les anciennes valeurs de HANDOFF_GROK sont historiques :
leurs fichiers `/tmp` ne constituent pas une archive distribuée. Les suites
CPU/GPU et les six vues passées à la reprise ne sont pas réexécutées pour M0.
WebGPU matériel reste non exécuté ; SwiftShader ne le remplace pas.

## Seuils hérités, inchangés

| Contrôle | Seuil et source |
| --- | --- |
| GPU trajectoires | erreur relative composants `< 3e-5`, contrainte initiale `< 2e-5`, dérive Lz `< 3e-4`, angle de sortie `< 0.003 rad` ; `tools/test-gpu-physics.js` |
| Schwarzschild critique | classification exacte, invariant `< 2e-4` ; même suite |
| GPU disque | flux `max(1e-9, abs(référence)*0.001)`, transfert `< 3e-5` ; `tools/test-gpu-disk.js` |
| CPU flux | oracle relatif `< 1e-6`, limite spin nul `< 1e-4` ; `tools/test-disk-profile.js` |
| CPU transfert | dalle uniforme `< 1e-12`, intégration géodésique grossière/fine `< 8 %` ; même suite |
| Images table/numérique | RMSE `< 12/255`, fraction de pixels avec écart canal `> 32/255` `< 6 %` ; contrôle Kerr RMSE `< 1.5/255` ; `tools/compare-table-image.js` |
| Statuts émissifs | invalides `0`, Sch non résolus `0`, Kerr loin `< 1 %`, près `< 5 %`, haut spin `< 75 %` ; `tools/trace-stats.js` |
| Navigateur | API demandée disponible, aucune erreur, accumulation ≥ 18, tour puis sortie par molette ; `tools/browser-check.js` |

Les tests CPU complets font autorité pour leurs autres assertions détaillées.
Le seuil historique de latence `> 0.2 ms` n'est pas un objectif de performance
et ne prouve pas à lui seul un achèvement GPU. M1/M2 doivent mesurer explicitement
la soumission et l'achèvement. Les mesures synchrones ne sont pas des FPS.

## Harnais commun (M1)

`tools/fixtures.js` définit les vues des quatre harnais et du test de répétabilité.
`VIEW=nom[,nom]`, `API=webgl2|webgpu`, `QUALITY=low|medium|high|ultra|extreme`,
`WIDTH`, `HEIGHT`, `STEPS=48..300`, `SAMPLES=1..256`, `TABLE=0|1`,
`BASELINE=<SHA>` (`1` = HEAD) sont validés avant le démarrage. Sans `API`, les
captures, le benchmark et le smoke test exécutent les deux API successivement.
Le DPR vaut 1. Qualité medium : scène à 70 %, 130 pas **effectifs** fixes.
`REPORT` écrit le JSON complet ; `OUTPUT_DIR` conserve les images table/numérique
ou du smoke test. `SERIES=3` sélectionne trois séries de benchmark séquentielles.

```bash
REPORT=artifacts/repeat.json npm run test:repeat
API=webgl2 REPORT=artifacts/table.json npm run test:table
API=webgl2 VIEW=kerr-high-spin SERIES=3 REPORT=artifacts/bench.json npm run benchmark
WIDTH=320 HEIGHT=180 REPORT=artifacts/browser.json npm run test:browser
```

Les pages de capture sont isolées : RAF désactivé, `frame()` appelé à temps
imposé, `renderer.draw` enveloppé uniquement dans le navigateur de test. Les
shaders et les passes de rendu restent ceux de l'application. Le harnais fixe
le temps du disque/grain, l'exposition, les pas effectifs, le jitter et le poids
d'historique. Il repart de l'échantillon 1 pour chaque capture. La fixture
`orbit-animation` avance le disque et le lacet à 60 Hz, sans histoire accumulée.
Le test ordinaire `test:browser` garde RAF, le tour cinématique et l'exposition
adaptative de l'application : ce n'est pas une capture déterministe.

`test:repeat` compare deux états complets et leurs pixels, avec un seuil de
répétition RMSE ≤ 0.1 niveau 8 bits, écart maximal ≤ 1 ; il exige une image non
noire et une caméra animée qui avance. Les seuils table/numérique historiques
restent inchangés. Les résultats M0 et M1 ne sont pas des avant/après comparables :
les conditions de mesure ont été corrigées, notamment le temps et l'exposition.

Résultat retenu : [M1](m1.json), répétition exactement identique sur trois scènes
et deux API ; comparaisons table/intégrateur sous les seuils ; smoke test des
six vues et tour cinématique passé sur les deux API à 320×180.
