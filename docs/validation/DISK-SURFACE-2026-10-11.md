# Surface du disque — 11 octobre 2026

Statut : candidat local inspecté, avec un contrôle strict de parité en échec.
La référence est le rendu publié du commit
`aaf56abbbb4094b4b3b0e877f0034eb223d54f2c`, copié dans
`artifacts/disk-surface-2026-10-11/before/` avant les changements.

## Direction visuelle et coût

Le [papier des auteurs de DNGR](https://arxiv.org/html/1502.03808), section
4.3.2 et annexe A.6, décrit plusieurs représentations artistiques du disque,
dont des textures procédurales pour les plans proches et des couches d'images.
Ces détails étaient parfois coûteux dans leur pipeline de rendu hors ligne.
Leur emploi motive ici une texture de surface précalculée, filtrée et animée
par rotation différentielle. Cette passe enrichit la matière Cinéma ; elle
ne constitue pas une reproduction du pipeline DNGR ni une simulation du plasma.

Les filaments sont allongés dans le sens azimutal et courbés par un champ à
basse fréquence. Une granulation plus fine casse la régularité des bandes.
Le canal alpha auparavant constant du matériau RGBA8 contient ce champ ;
les trois canaux RGB et tous leurs mipmaps restent identiques à la référence.
La surface module seulement l'émission Cinéma (facteur borné 0,74–1,14).
L'opacité, la géométrie, les rayons et les pas restent ceux de la référence.

- Texture : 1024×256, onze niveaux, **1 398 108 octets**, sans allocation ajoutée.
- Une lecture de texture par appel Cinéma à `diskAt`, comme auparavant.
- Précalcul au chargement, cache réutilisé ; aucun bruit procédural supplémentaire
  par image. Le shader ajoute le calcul de modulation d'émission.
- Échantillonnage placé après les calculs Doppler et thermiques pour raccourcir
  la durée de vie de la valeur de surface dans le shader.
- Filtrage par mipmaps existant conservé. La boucle conserve un maximum d'une
  image GPU en vol et l'adaptation 1 → 2 → 4 rayons après les gestes.

L'inspection groupée puis la confirmation couvrent desktop, portrait et
comparaison des métriques. Le détail est surtout visible sur une surface
inclinée ; la vue frontale conserve ses bandes et sa silhouette.

## Mesures alternées sur Apple M4

Chromium 153.0.8010.12, macOS arm64, ANGLE Metal demandé et adaptateur matériel
vérifié. Qualité medium, DPR 1, 130 pas. Chaque version reçoit huit images de
chauffe ; 63 paires alternent l'ordre avant/après puis après/avant. Les pages
sont figées et pilotées manuellement, sans capture ni requêtes d'horodatage
dans les images mesurées. Cela réduit la dérive de charge observée dans les
premières mesures qui exécutaient toutes les vues d'une version à la suite.

Les chiffres sont des temps jusqu'à la fin GPU d'une image complète ; ils
ne mesurent pas directement la cadence de présentation de l'interface.

| Vue | WebGL2 médiane avant → après | WebGPU médiane avant → après | WebGL2 p95 avant → après | WebGPU p95 avant → après |
| --- | --- | --- | --- | --- |
| Schwarzschild 1280×720 | 2,2 → 2,5 ms | 1,8 → 1,9 ms | 4,2 → 4,6 ms | 4,4 → 3,7 ms |
| Kerr 1280×720 | 13,9 → 14,9 ms | 12,8 → 13,1 ms | 16,1 → 17,3 ms | 14,3 → 14,1 ms |
| Kerr pendant un geste 1280×720 | 14,1 → 14,8 ms | 12,8 → 13,2 ms | 16,1 → 16,9 ms | 14,5 → 14,8 ms |
| Comparaison 960×960, quatre rayons au repos | 36,9 → 36,7 ms | 36,2 → 35,5 ms | 41,9 → 40,5 ms | 39,3 → 38,6 ms |

Les vues 1280×720 calculent une scène 896×504. La comparaison utilise deux
panneaux, chacun à 336×672. Le coût supplémentaire reste limité sur ce M4,
mais il existe : surtout environ 1 ms en Kerr WebGL2. La comparaison au repos
reste coûteuse dans les deux versions. Aucun gain universel ni absence de
saccades sur tous les appareils n'est établi. Aucun téléphone physique n'a
été mesuré ; le portrait est un viewport de navigateur.

Le précalcul du matériau dans les captures finales prend 39,2/43,3 ms avant et
54,3/40,1 ms après, respectivement sur les sessions WebGL2/WebGPU. Il reste
ponctuel au démarrage. Le temps du test Node/VM est beaucoup plus élevé et ne
représente pas le coût du navigateur.

## Vérifications

| Contrôle | Résultat |
| --- | --- |
| `check`, `lint`, shaders embarqués | Passants ; douze sources embarquées identiques, 62 fonctions de scène alignées |
| `test:disk-material` | Passant ; cache, mipmaps, couture périodique et RGB exact sur tous les niveaux |
| Texture de surface | Moyenne alpha 127,46 ; écart type 41,95 ; dernier mip conserve la moyenne à moins de 3 unités |
| GPU disque final sur Metal | 337 cas et 96 cas de matériau par API, passants ; erreur absolue maximale 1,8543e-5 |
| Texture GPU inter-API | Écart relatif maximal 1,1921e-7 |
| `test:fluidity`, boucle rAF native et vrais gestes | Passant sur les deux API ; une image en vol, 130 pas, 4 → 1 → 2 → 4 rayons |
| Pause, reprise, modification en pause, portrait | Passants sur les deux API |
| `npm test` | Passant ; invariants, profil, radiométrie, quadrature, terminaison, qualités et liens |
| Physique Schwarzschild et Kerr, avant/après | Exactement identique sur les deux API : RMSE 0, maximum 0 |
| Portrait figé répété | Exactement identique sur les deux API : RMSE 0, maximum 0 |
| Contrat d'image WebGL2/WebGPU | Passant sur les huit vues : RMSE < 12 et fraction de pixels avec écart >32 <6 % |
| Non-régression inter-API plus stricte | **Échec sur la comparaison** : RMSE 2,32545234 → 2,32870814 ; les sept autres vues passent |

Le contrôle strict impose `RMSE_après <= max(2, RMSE_avant)` ; ses assertions
n'ont pas été relâchées. L'écart de comparaison augmente de 0,00326 unité,
soit environ 0,14 %. Le maximum baisse de 57 à 43 et la fraction d'écarts forts
de 0,08507 % à 0,08485 %. Ces autres mesures ne rendent pas le contrôle strict
passant. Le rapport original conserve son statut `failed` ; une analyse
séparée des captures couvre aussi les vues suivant le premier échec.

Le diagnostic Kerr général sur Metal, déjà signalé dans la validation du
2 octobre, n'a pas été relancé. Les vérifications GPU de cette passe portent
sur le disque modifié et le rendu complet capturé. `glslangValidator` est
absent ; les deux shaders compilent dans les navigateurs de test.

## Artefacts et reproduction

Tous les jobs ont été exécutés avec `portly temp` puis `portly wait`.
Le serveur Portly `Gargantua/app` sert le candidat local sur le port 3007.

- `artifacts/disk-surface-2026-10-11/validated/preview.html` : comparaison visuelle.
- `validated/report.json` : captures, première série de coûts et contrôle strict.
- `validated/all-parity.json` : parité des huit paires à partir des mêmes captures.
- `paired-costs.json` : mesures alternées et toutes les durées brutes.
- `before/` : référence préalable (HTML, catalogue et shaders).

```sh
npm run embed
npm run check
npm run lint
npm run test:disk-material
GPU_ARGS=--use-angle=metal node tools/test-gpu-disk.js
GPU_ARGS=--use-angle=metal npm run test:fluidity
npm test
GPU_ARGS=--use-angle=metal BEFORE_DIR=artifacts/disk-surface-2026-10-11/before node tools/benchmark-disk-surface.js
GPU_ARGS=--use-angle=metal MATERIAL_TIMING=1 BEFORE_DIR=artifacts/disk-surface-2026-10-11/before OUTPUT_DIR=artifacts/disk-surface-2026-10-11/validated npm run proof:visual-fluidity
```

La dernière commande échoue actuellement sur le contrôle strict indiqué.
Il n'y a eu ni commit, ni push, ni publication de ce candidat.

Empreintes du rendu capturé et chronométré :

```text
index.html               6ecee2ec5a73d1c087679ec5b6b1d6a10eb86e976e5207db8de6057a2b49f5ef
shaders/glsl/scene.glsl   5d55547ac4ef7018f465428c4c75de90b31b9c1291c57f313962a20333748663
shaders/wgsl/scene.wgsl   5c85a121c35e033034b9d32342c7265b26f424a53062ca7e6a9ccaaef4bd346c
```
