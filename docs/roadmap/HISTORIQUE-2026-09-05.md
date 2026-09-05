> Archive de la roadmap au commit applicatif `24d1e5b`. Les statuts et mesures
> historiques ne définissent pas le travail courant : voir [la roadmap active](../../ROADMAP.md).

# Interstellar — roadmap et état de reprise

État au 5 septembre 2026. Lire d'abord [HANDOFF_GROK.md](../../HANDOFF_GROK.md) :
il décrit la branche, les corrections de reprise et les commandes de validation.
Cette roadmap corrige les statuts trop larges de la version
précédente : tests CPU, exécution GPU et validation physique complète ne
constituent pas le même niveau de preuve.

Objectif : améliorer la fidélité et la fluidité de Schwarzschild et Kerr,
en conservant l'application autonome et ses deux moteurs WebGL2/WebGPU.
Le rendu cinématographique et la caméra automatique restent des usages importants.

Effort IA relatif : S = correction locale ; M = plusieurs composants et tests ;
L = algorithme avec validation numérique ; XL = nouveau chemin de rendu.
Ce ne sont pas des estimations en heures ou en tokens.

| Priorité | Lot | Résultat attendu | Effort IA | État réel |
| --- | --- | --- | --- | --- |
| P0 | Stabiliser les travaux `v51-dev` | Résoudre le cas Kerr qui épuise son budget ; valider Schwarzschild adaptatif | L | Livré ; `main` et `origin/main` sont à `441ada4` au début de cette reprise |
| P1 | Référence numérique et mesures reproductibles | Erreur, rayons non résolus et coût mesurés sur les deux API | M–L | Livré : grille Kerr, ODE sphérique, stats de tracé sur les vues de benchmark |
| P2 | Séparer styles Cinéma / Physique | Distinguer les choix esthétiques de l'émission calculée | L | Livré : `style=physics`, Cinéma par défaut |
| P3 | Précalcul Schwarzschild | Réduire le coût par pixel avec une erreur quantifiée | XL | Livré : lookup GPU, erreur d'image et benchmark GTX 1070 |
| P4 | Disque relativiste dépendant du spin | Profil d'émission, température et fréquence cohérents | L–XL | Profil et opacité corrigés après Grok ; référence indépendante et tests GPU ajoutés ; transfert spectral encore approximatif |
| P5 | Comparaison et pédagogie | Même caméra, même instant, vues complètes et repères expliqués | M | Comparaison actuelle par demi-images |

## Reprise après Grok — 5 septembre 2026

Point de départ : `handoff/grok` à `8b9e9d6`. P0–P3 étaient commités ; P4
contenait encore des modifications locales d'opacité et des tests CPU. Les
shaders embarqués n'avaient pas été synchronisés. La case P4 cochée localement
ne couvrait ni Kerr ni les rayons parallèles ni les extrémités partagées.

Corrections de cette reprise :

- Flux de surface Page–Thorne corrigé : limite continue vers Schwarzschild et
  décroissance `R^-3`, contrôlées par intégration indépendante de
  `(E−ΩL) dL/dr`. Les anciens tests comparaient le cas spin nul à lui-même.
- Raffinement des racines du polynôme dans les deux shaders : le nouveau test
  a détecté une erreur de flux WebGPU de 0,44 % près de l'ISCO à haut spin.
- Longueur traversée calculée par intersection du segment avec la dalle, sans
  bornage par pas, pour Schwarzschild **et** Kerr. Les rayons parallèles et
  presque parallèles contribuent ; une simple tangence n'ajoute pas d'opacité.
- Un passage du disque mince à une extrémité partagée est compté à l'arrivée.
  Les segments coplanaires n'incrémentent plus le compteur d'images Kerr.
- `npm run test:gpu` exécute 52 trajectoires puis 127 cas de flux/transfert sur
  chaque API. Le flux CPU est vérifié contre une intégrale indépendante ; le
  transfert GPU utilise un milieu uniforme et la loi de Beer analytique.

Les tests ne démontrent pas une indépendance exacte du rendu d'un disque
texturé vis-à-vis du pas : la quadrature spatiale, l'épaisseur et les choix
cinématographiques restent des approximations. P5 n'a pas été commencé.

Revue navigateur actuelle : six vues (deux métriques, styles, spin nul/haut,
équateur) et tour cinématique passent à 640×360. WebGL2 utilise la GTX 1070 ;
WebGPU utilise SwiftShader (logiciel), sans perte de device reproduite. Les
constats de perte de device plus bas sont historiques ; WebGPU matériel
reste à valider. Les latences WebGL2 de reprise sont dispersées, sans gain
de performance établi (voir la passation).

## Déjà livré : référence `1f0f12a`

- [x] Poids d'accumulation corrigés ; durée de l'historique liée à l'animation.
- [x] Historique invalidé au mouvement et aux changements de radiance.
- [x] Bornes constantes `smoothstep` ordonnées et contrôle anti-régression.
- [x] Lancement des photons dans un repère local orthonormé et conversion en
  quantité de mouvement canonique.
- [x] Intégrateur Kerr Cash–Karp adaptatif et statut des rayons.
- [x] Tests CPU, contrôles statiques et lint passants.

Ces acquis n'impliquent pas que les trajectoires complètes à haut spin ou près
de la frontière de l'ombre sont validées par intégration jusqu'à l'horizon. Le
cas 12 est une capture réelle, classée par le potentiel radial plutôt que par
un crawl numérique qui détruit la contrainte nulle.

## P0 — Fermer les travaux en cours avant une nouvelle fonctionnalité

1. Reproduire le cas 12 de `tools/test-gpu-physics.js`, séparément en WebGL2 et
   WebGPU. Spin `0.998`, position `[0,1,8]`, observateur immobile, direction
   normalisée `[0.4,-0.08,-1]`, réglage `steps=130`. Le GPU renvoie le statut
   `0` (non résolu), la référence CPU `1` (capture).
2. Examiner pas rejetés, pas acceptés, rayon final, contrainte nulle et moment
   cinétique. La tolérance Kerr a été resserrée de `2e-5` à `2e-7` dans le WIP ;
   mesurer le compromis précision/budget, sans déclarer arbitrairement une capture.
3. Vérifier le nouvel intégrateur Schwarzschild angulaire : capture, échappement
   localisé à `r=80`, orbite circulaire des photons et budget épuisé. Les pas du
   disque doivent conserver un transfert de lumière stable.
4. Revoir les limites de détection d'événements : franchissement d'horizon au
   dernier pas, directions quasi radiales, rayons sortants et non-finis.
5. Inspecter les images et la caméra cinématique après les changements. Comparer
   le disque à la version livrée, pas uniquement le ciel et l'ombre.

Acceptation :

- [x] Cas 12 résolu ou traitement de qualité explicitement conçu et validé.
- [x] Aucun rayon non résolu interprété comme du ciel ou une capture certaine.
- [x] Test GPU complet passant dans chacune des deux API, avec erreurs bornées.
- [x] Tests CPU, shaders embarqués, compilation, lint et test navigateur WebGL2 passants.
- [x] Revue visuelle des deux métriques, spin nul, haut spin et caméra cinématique.
- [x] Fusion P0 initiale vers `main` (`29177ac`), puis publication jusqu'à
  `441ada4`. Les développements suivants sont sur `handoff/grok`.

Le 5 septembre 2026, le cas 12 (Kerr `a★=0.998`, `[0,1,8]`, `steps=130`) a été
reproduit : le GPU épuisait 260 tentatives à `r≈0,58` (statut 0), tandis que le
RK4 CPU déclarait une capture après ~9000 pas avec `H≈0,04`. Cash–Karp double
atteint `rp+0,008` vers 2400 pas, trop tard pour le budget et après perte de
contrainte. Le potentiel radial `R(r)` construit avec `E`, `Lz` et la constante
de Carter n'a pas de racine entre l'horizon et le rayon courant : c'est une
vraie capture. GPU et CPU classent maintenant ce cas dès le lancement lorsque
l'émission du disque est désactivée. Le rendu avec émission continue
d'intégrer le chemin. On n'a pas converti un budget épuisé en capture.

Grille GPU, 49 cas, seuil angulaire `0,003 rad` :

| API | erreur rel. max | angle réf. max | Kerr `a=0` / Schwarzschild | dérive `Lz` |
| --- | --- | --- | --- | --- |
| WebGL2 | `2,1e-6` | `0,00289 rad` | `0,00245 rad` | `1,1e-5` |
| WebGPU | `2,1e-6` | `0,00249 rad` | `0,00205 rad` | `1,1e-5` |

Revue visuelle WebGL2, GTX 1070, 960×540, 25 échantillons, `1f0f12a` (v50)
contre `v51-dev`, mêmes poses. RMSE global 3–8 / 255 (disque 4–14). Le
nouvel intégrateur Schwarzschild change un peu l'anneau interne ; Kerr haut
spin est le plus proche (`rmse≈2,9`). Disque, ombre, beaming et tour
cinématique restent cohérents. WebGPU plein écran perd le device après un
échantillon, y compris sur `1f0f12a`.

Sans `GPU_ARGS='--ignore-gpu-blocklist --use-gl=angle --use-angle=gl'`,
Chromium headless utilise SwiftShader. Le benchmark WebGL2 force
`readPixels` pour mesurer l'achèvement GPU. Latences synchrones, scène
448×252, qualité moyenne, 130 pas, GTX 1070, Chromium 151 :

| Vue | v50 médiane | v51 médiane | v50 p95 | v51 p95 |
| --- | --- | --- | --- | --- |
| Schwarzschild loin | 0,8 ms | 1,0 ms | 1,2 ms | 1,6 ms |
| Schwarzschild près | 0,7 ms | 0,8 ms | 1,1 ms | 1,3 ms |
| Kerr `a★=0,6` loin | 3,0 ms | 4,1 ms | 3,6 ms | 4,4 ms |
| Kerr `a★=0,6` près | 8,5 ms | 9,1 ms | 8,7 ms | 10,1 ms |
| Kerr `a★=0,998` près | 9,3 ms | 9,1 ms | 9,5 ms | 9,3 ms |

Ce n'est pas une mesure de FPS interactifs. Kerr loin est plus coûteux avec
la tolérance `2e-7`. Le haut spin près est inchangé aux incertitudes de
horloge. Rapports bruts : `/tmp/interstellar-before-gl.json`,
`/tmp/interstellar-after-gl.json`.

## P1 — Rendre les résultats mesurables

- [x] Confirmer la convergence des échappements Schwarzschild près de la courbe
  critique (`b=2,599…4`) en divisant le pas CPU par deux (`< 5e-4 rad`).
- [x] Confirmer la convergence de la référence CPU Kerr complète en divisant son
  pas par deux, notamment près de l'horizon.
- [x] Étendre la grille aux trajectoires progrades, rétrogrades, inclinées et
  quasi polaires ; observateurs proches et lointains, fixes et mobiles.
- [x] Comparer la direction céleste Kerr `a★=0` / Schwarzschild et une référence
  indépendante. Mesurer en radians puis traduire en pixels au champ de vision choisi.
- [x] Contrôler capture/échappement et conservation de H, E et Lz ; Carter Q
  nulle à l'équateur, identité Schwarzschild `Q+Lz²=|x×p|²`, dérive `< 5e-3`
  sur 400 pas RK4.
- [x] Mesurer coût médian et p95, tentatives/rejets et taux de rayons non résolus,
  avec les mêmes vues, résolution, exposition et temps du disque.
- [x] Identifier navigateur, GPU réel ou moteur logiciel. Ne pas présenter un
  délai de calcul synchrone comme des FPS interactifs.
- [x] Exécuter les benchmarks WebGL2 avant/après séparément (GTX 1070, tableau
  P0). WebGPU plein écran non mesuré : perte de device déjà sur `1f0f12a`.

Le harnais `tools/benchmark.js` force maintenant `readPixels` en WebGL2.
`gl.finish()` seul renvoyait 0 ms sur ANGLE/NVIDIA.

Trace Kerr CPU, raffinement ×2 : max `2,1e-8 rad` (prograde, rétrograde, polaire,
observateur près de l'horizon `r≈1,09`). Kerr `a★=0` vs ODE sphérique
indépendante (`ü=1,5u²-u`) : max `2,5e-7 rad`, soit `< 0,001 px` à 540p et
`f=2,35`. Le seuil GPU `0,003 rad` vaut environ `1,9 px` dans ces conditions.

Stats de tracé WebGL2, grille 64×36, `steps=130`, FOV 46°, émission on, mêmes
caméras que le benchmark (`npm run test:stats`) :

| Vue | non-résolus | médiane tentatives | p95 | rejets |
| --- | --- | --- | --- | --- |
| Schwarzschild loin | 0 | 0 (table) | 0 | 0 |
| Schwarzschild près | 0 | 0 (table) | 0 | 0 |
| Kerr `a★=0,6` loin | 0,22 % | 32 | 85 | 7,5 % |
| Kerr `a★=0,6` près | 2,5 % | 194 | 246 | 1,9 % |
| Kerr `a★=0,998` près | 49 % | 260 | 260 | 0,8 % |

Un rayon non résolu reste noir. Le cas haut spin près est limité par le budget
Cash–Karp, pas converti en capture. Latences de frame : tableau P3.

## P2 — Styles Cinéma / Physique

- [x] Réglage de style persistant, pris en compte dans les liens et les deux API.
- [x] En Physique, retirer anneau émissif artificiel, renforcement des images
  secondaires, atténuations esthétiques et compression ad hoc du beaming.
- [x] En Cinéma, conserver l'apparence chaude et les effets optiques disponibles.
- [x] Ne pas présenter le style Physique comme une simulation complète du plasma.
- [x] Tester Schwarzschild / Kerr sans rotation sans artifices, aux mêmes réglages.

`style=physics` dans l'URL ; absent = Cinéma, y compris pour les liens de vue
existants. Distinct du format 2,39:1 et de la caméra « Tour cinématique ».
Revue GTX 1070 : l'anneau peint disparaît, le disque et le Doppler restent.

La caméra « Tour cinématique » et le format cinéma `2,39:1` existent déjà ;
ce nouveau style de rendu est un réglage différent. Éviter les paramètres ambigus
et les changements de comportement des liens existants.

## P3 — Accélération Schwarzschild par tables

- [x] Concevoir une paramétrisation qui résout la région critique et les rayons
  entrants/sortants ; vérifier les références Bruneton avant d'adopter une table.
- [x] Générer les tables de façon déterministe ; documenter précision et taille.
- [x] Calculer la déviation de ciel par consultation dans les deux API.
- [x] Calculer les intersections disque par consultation (orbites équatoriales encore numériques).
- [x] Garder l'intégrateur numérique sélectionnable comme référence et repli.
- [x] Mesurer l'erreur angulaire de ciel, y compris près de la courbe critique.
- [x] Mesurer intersections disque et erreur d'image aux frontières.
- [x] Publier un benchmark comparatif sur le même matériel ; conserver l'autonomie
  de distribution ou documenter tout nouvel asset indispensable.

Paramétrisation Bruneton (arXiv:2010.08735), unités `Rs=1` : `e² = u̇² + u²(1-u)`,
`μ=4/27`. Tables `D(e,u)` 128×128, apsides 1D 1024 et `U(e,φ)` 128×64, générées
au démarrage (aucun asset externe). Formule de ciel
`φ = 2φ_a − φ_in(u_esc) − φ_in(u_cam)`. CPU et GPU : ciel `< 0,003 rad` ;
`U` vs RK4 `< 5e-4` ; rayon d'impact disque `< 0,08` (max mesuré `≈ 4,5e-3`).
Les orbites quasi équatoriales gardent l'intégrateur (disque épais). Drapeau
`uTable` / `flags.w` : tests GPU numériques à `uTable=0` ; `?table=0` force
le repli.

Erreur d'image WebGL2 GTX 1070, 640×360, 24 échantillons, table vs `?table=0` :
Kerr inchangé (RMSE 0,42 / 255, max 1). Schwarzschild loin RMSE 8,6, près 1,8,
Physique 4,0 après parcours de dalle `0,040` sur chaque impact table (même
clamp `path/0,030` que `hitPlane`). L'écart restant est sur le limbe. `npm run test:table`.

Benchmark WebGL2 GTX 1070, scène 448×252, 130 pas, latence synchrone (pas des
FPS) : Schwarzschild loin 0,9 → 0,5 ms médiane, près 0,8 → 0,5 ms. Kerr
inchangé (~3,6 ms loin, ~9,2–9,7 ms près). `TABLE=0 npm run benchmark` pour
le repli numérique.

Ne pas transposer directement une table sphérique à Kerr : sa symétrie et ses
trajectoires demandent une autre méthode.

## P4 — Disque et transfert radiatif

- [x] Remplacer le redimensionnement du profil Schwarzschild par un profil mince
  relativiste dépendant du spin, avec limite `a★=0` testée.
- [ ] Achever la cohérence spectrale : température et beaming sont présents,
  mais `bbColor`, les bornes de fréquence et l'intensité restent approximatifs.
- [x] Documenter opacité, épaisseur, normalisation et approximations de couleur.
- [x] Vérifier l'opacité en milieu uniforme par rapport au découpage des pas,
  y compris rayons parallèles, contacts et extrémités partagées, sur CPU/GPU.
- [ ] Quantifier la convergence du rendu texturé complet avec le pas, notamment
  Kerr haut spin ; les tests uniformes n'éliminent pas toute erreur de quadrature.
- [x] Conserver les jets comme option visuelle explicitement idéalisée.

Flux Page–Thorne 1974 (eq. 15n) en `tools/disk-profile.js` et `ntFlux`. `a★=0`
reproduit le profil Schwarzschild existant (pic `NT_PEAK` à `R≈4,78`). Le pic
se rapproche de l'ISCO et s'élève avec le spin. En Physique : `T ∝ F^{1/4} g`
et un facteur de beaming `g^3`, avec bornes numériques et mapping d'intensité
encore approximatifs. En Cinéma : mapping conservé, profil `F(R,a★)` corrigé.
Opacité : longueur parcourue sans bornage par segment (Beer : `tau ∝ path`).
Schwarzschild utilise une dalle `±0,020` et la normalisation `path/0,030` ;
Kerr conserve son épaisseur `±clamp(0,003 r_cam, 0,018, 0,040)`, sa
normalisation `path/0,028` et son atténuation près de la caméra. Les coefficients
de densité diffèrent aussi : ce ne sont pas deux transferts identiques à spin nul.
Un disque mince (`thick=0`) compte un seul croisement, même à une extrémité.
Les jets restent un interrupteur visuel, pas un modèle MHD ; `bbColor` n'est
pas un spectre de corps noir complet.

Revalidation des images 640×360, 24 échantillons, WebGL2 matériel : RMSE table
vs numérique `2,04 / 255` (loin), `0,40` (près), `0,56` (Physique), contrôle
Kerr `0,42`. Les anciennes mesures P3 ci-dessus précèdent les corrections P4.

## P5 — Comparaison et lecture de l'image

- [ ] Deux vues complètes avec même cadrage, instant et exposition ; la séparation
  actuelle affiche deux moitiés d'une vue et ne suffit pas à une comparaison physique.
- [ ] Repères optionnels : horizon, région des orbites de photons, ISCO.
- [ ] Expliquer que Kerr possède une famille d'orbites de photons ; éviter de
  représenter toute sa région photonique par le seul rayon prograde équatorial.
- [ ] Presets partageables et vulgarisation distinguant ce qui est physique,
  approximatif et cinématographique.

## Références

- [Bruneton — rendu temps réel Schwarzschild](https://ebruneton.github.io/black_hole_shader/)
- [James et al. — DNGR et Interstellar](https://arxiv.org/html/1502.03808v2)
- [Page et Thorne — disque mince relativiste](https://ui.adsabs.harvard.edu/abs/1974ApJ...191..499P/abstract)
- [AART — tracé analytique Kerr](https://arxiv.org/abs/2211.07469)
- [GLSL ES 3.0 — spécification](https://registry.khronos.org/OpenGL/specs/es/3.0/GLSL_ES_Specification_3.00.pdf)
