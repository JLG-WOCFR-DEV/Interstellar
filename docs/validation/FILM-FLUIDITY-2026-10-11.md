# Film — poursuite de fluidité du 11 octobre 2026

Une simplification de la palette Cinéma est conservée dans le candidat local.
L'image Film précédente est préservée selon les tolérances existantes et la
parité passe. **La confirmation complète du budget de fluidité reste en échec.**
Ce bilan complète la [première séquence F0–F6](FILM-2026-10-11.md).

## Correction retenue et essais écartés

La normalisation ivoire utilise la linéarité de la luminance :
`Y(mix(c, ivoire, b)) = mix(Y(c), 0.95984, b)`. Les deux extrémités étant
positives, le calcul passe de deux produits scalaires à un seul et supprime
une garde inutile. GLSL et WGSL utilisent la même expression. Le calcul
Physique, les textures, les passes, les pixels, les pas et les rayons sont
conservés.

Dans l'essai isolant cette expression, les médianes GPU WebGPU passent de
1,2470 à 1,2076 ms en Schwarzschild et de 11,6452 à 11,2420 ms pendant un
geste Kerr, soit environ −3 %. Ce sont des observations de cet essai, pas un
gain global établi : son p95 Kerr augmente et le poste reste partagé.

L'essai du post-traitement évitant les prélèvements identiques et les mélanges
de saturation à 1 est **non retenu** : son résultat est irrégulier et la
médiane Schwarzschild se dégrade. Réduire provisoirement le halo à 4,4 pixels
n'a pas révélé de gain net ; le halo Film de 14 pixels est conservé.
Le filtre F5 demeure non retenu pour les raisons du premier bilan.

## Chronométrage fiabilisé

Le contrôle A/A compare deux copies strictement identiques. Il montre que des
écarts de quelques dixièmes de milliseconde existent sans changement de code.
Les rapports de diagnostic conservent ce contrôle et leurs variantes.

Les intervalles de passes GPU se chevauchent sur le chemin Metal observé.
L'ancien outil additionnait ces intervalles : il pouvait annoncer environ
95 ms GPU à l'intérieur d'une image terminée en 15 ms. Le total WebGPU est
désormais l'enveloppe entre le début le plus ancien et la fin la plus tardive.
Les intervalles individuels restent exposés à des fins de diagnostic et ne
doivent pas être additionnés. Les premières valeurs GPU de
`perf-diagnostic-fixed/report.json` ne sont pas exploitables comme coûts
totaux ou coûts exclusifs des passes. Les anciennes assertions F6 reposaient
sur la durée d'image terminée, donc cette correction ne les transforme pas
en succès.

Le serveur de **test** peut activer COOP/COEP pour isoler les documents et
affiner `performance.now()`. Le quantum observé est de 0,005 ms, contre
environ 0,1 ms précédemment ; ce dernier représentait déjà près de 5 % d'une
image Schwarzschild de 2 ms. Cette différence suit le contrat de
[High Resolution Time](https://www.w3.org/TR/hr-time-3/). Les mêmes en-têtes
s'appliquent aux deux versions ; le serveur applicatif n'est pas modifié.
Les seuils d'acceptation restent inchangés.

Le test réel `test:browser-timing` vérifie 32 images sur les deux API, dont le
contrat « durée GPU incluse dans la durée d'image terminée ». Il passe.
Les mesures d'acceptation restent sans captures ni requêtes GPU chronométriques.

## Image et vérifications

`optimized-proof/report.json` compare les dix poses sur les deux API à F0,
et chaque image après optimisation à l'image Film précédente de `confirmed/`.
Les 20 contrôles de préservation passent : RMSE maximal **0,001424**, écart
maximal **1/255**. Film desktop, Kerr, vue inclinée et haut spin sont identiques
octet par octet sur les deux API. Les images Physique et les portraits figés
répétés restent identiques octet par octet.

La parité des dix vues passe sans changer les assertions ; RMSE de comparaison
**2,30016511**, contre 2,32870814 à F0. Les shaders embarqués, `check`, `lint`
et `npm test` passent. La vérification d'image est numérique ; aucune nouvelle
retouche esthétique ni tournée d'inspection visuelle n'a été ajoutée.

## Coûts et échecs conservés

M4 matériel, Chromium 153.0.8010.12, medium, DPR 1, huit images de chauffe,
63 paires alternant AB/BA. Même scène de 896×504 pour le canvas 1280×720,
130 pas et un rayon ; comparaison 960×960, panneaux 336×672, quatre rayons.
Les valeurs ci-dessous sont des durées d'images terminées, pas des FPS affichés.

Dans `paired-costs-optimized.json`, les quatre échecs de la précédente passe
sont absents, mais le p95 comparaison WebGPU augmente de 2,33 ms. Un contrôle
A/A ciblé passe (p95 36,015 → 35,125 ms), puis la comparaison référence/candidat
passe aussi (34,975 → 35,185 ms). Ces deux contrôles ne suffisent pas à valider
le budget de toutes les vues.

**Dernière confirmation complète**, `paired-costs-confirmation.json` :

| Vue | API | Médiane avant → après | p95 avant → après |
| --- | --- | --- | --- |
| Film | WebGL2 | 12,600 → 13,175 ms | 15,875 → 17,095 ms |
| Schwarzschild | WebGL2 | 2,285 → 2,375 ms | 3,065 → 3,735 ms |
| Kerr | WebGL2 | 12,715 → 13,225 ms | 17,050 → 16,670 ms |
| Geste Kerr | WebGL2 | 12,415 → 13,115 ms | 14,255 → 15,460 ms |
| Comparaison | WebGL2 | 32,265 → 32,965 ms | 36,190 → 37,255 ms |
| Film | WebGPU | 12,530 → 12,220 ms | 14,550 → 14,755 ms |
| Schwarzschild | WebGPU | 2,190 → 2,285 ms | 3,315 → 3,175 ms |
| Kerr | WebGPU | 15,155 → 14,910 ms | 17,670 → 17,245 ms |
| Geste Kerr | WebGPU | 14,855 → 14,940 ms | 17,605 → 18,210 ms |
| Comparaison | WebGPU | 30,285 → 30,390 ms | 33,870 → 33,385 ms |

Quatre scénarios échouent sur cinq critères obligatoires :

- Film WebGL2 : p95 +1,220 ms, au-delà de +1 ms.
- Geste Kerr WebGL2 : médiane +5,64 % et p95 +1,205 ms.
- Comparaison WebGL2 : p95 +1,065 ms.
- Geste Kerr WebGPU : p95 18,210 ms, au-delà de 16,7 ms. La référence est
  elle-même au-delà de la cible absolue dans cette série.

Les instantanés de charge avant/après chaque pose figurent dans le rapport :
moyenne de charge sur une minute d'environ 16–19, navigateurs et autres
processus actifs, pics d'un navigateur headless au-delà de 500 % CPU.
Les deux onglets Gargantua visibles sont des galeries statiques, sans rendu
animé à suspendre. Ces observations expliquent pourquoi une session maîtrisée
est nécessaire ; elles ne prouvent pas que chaque écart vient de la charge.
Les travaux extérieurs n'ont pas été interrompus.

## Livraison, empreintes et suite

Le candidat reste local, sans commit ni publication dans cette passe.
Galerie courante : `artifacts/film-2026-10-11/optimized-proof/preview.html`.
Les rapports rouges précédents sont conservés. F6 reste ouvert : refaire
une confirmation complète lorsque le poste est disponible sans autre campagne
GPU ou compilation ; si un dépassement se confirme, minimiser ce cas avant
de modifier le rendu. Aucun seuil n'est à relâcher.

```text
index.html                 e8a62fde2ad3f45fe7e89899e37812f68bfed330241aca53a4dd2725dc29bb34
shaders/glsl/scene.glsl     8ad54e0aa26c594a09b5d5bb224d63aa7cb771fbb34fef416781763237cbc2e5
shaders/wgsl/scene.wgsl     f4c85a4556810611bb2428f1f707175e6187ca57f7588bb438e6e78c6ce68535
```

Commandes à exécuter dans un job borné `portly temp`, puis `portly wait` :

```sh
GPU_ARGS=--use-angle=metal npm run test:browser-timing
GPU_ARGS=--use-angle=metal INPUT_DIR=artifacts/film-2026-10-11/perf-optimization-trial/current OUTPUT_DIR=artifacts/film-2026-10-11/perf-diagnostic-recheck node tools/film-perf-diagnose.js
GPU_ARGS=--use-angle=metal BEFORE_DIR=artifacts/film-2026-10-11/before PRESERVE_DIR=artifacts/film-2026-10-11/confirmed OUTPUT_DIR=artifacts/film-2026-10-11/proof-recheck npm run proof:visual-fluidity
GPU_ARGS=--use-angle=metal OBSERVE_LOAD=1 BEFORE_DIR=artifacts/film-2026-10-11/before REPORT=artifacts/film-2026-10-11/costs-recheck.json PERF_CONTRACT=1 node tools/benchmark-disk-surface.js
```

Pour un contrôle A/A, définir `BEFORE_DIR` et `AFTER_DIR` sur le même snapshot.
`API` et `PERF_VIEWS` limitent une reprise au cas à minimiser. La consommation
IA réelle reste non mesurée.
