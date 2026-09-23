# Preuves de validation

La calibration préalable et le nouveau mode Économie sont décrits dans
[Économie — septembre 2026](economy/README.md), avec mesures et limites.

La référence initiale est `24d1e5b` ; [K1](K1.md) décrit la correction applicative
courante et ses preuves. Le [manifeste M0](baseline-24d1e5b.json)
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
À M0, WebGPU matériel n'était pas exécuté. [M3](M3.md) identifie depuis Apple Metal 3.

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
`VIEW=nom[,nom]`, `API=webgl2|webgpu`, `QUALITY=economy|ultralow|low|medium|high|ultra|extreme`,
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

## Statistiques et radiance (M2)

```bash
REPORT=artifacts/stats.json npm run test:stats
VIEW=kerr-high-spin GRID_WIDTH=16 GRID_HEIGHT=9 npm run test:stats
VIEW=kerr-far REPORT=artifacts/bench.json npm run benchmark
```

`test:stats` exécute GLSL et WGSL sur la même grille (64×36 par défaut), avec
les paramètres M1, 130 pas effectifs, un échantillon sans jitter. Les coordonnées
pixel partent du coin supérieur gauche. La taille interne 448×252 reste celle
utilisée pour l'empreinte angulaire ; la grille est un sous-échantillonnage du
champ, pas une image de l'application redimensionnée à 64×36.

L'instrumentation de `trace-instrumentation.js` ajoute des sorties aux fonctions
réelles dans le harnais uniquement. Elle vérifie ses points d'insertion et
échoue si les sources ont changé. Elle sépare radiance du disque, anneau
artistique et ciel **avant** exposition/tonemapping ; leur somme est vérifiée.
Le ciel diagnostique est blanc uniforme. L'erreur table/intégrateur est donnée
pour chaque canal, l'image entière et les pixels voisins d'un changement de
statut (proxy du bord critique). Ce n'est pas une référence analytique de ce
bord, ni une comparaison du catalogue d'étoiles. `test:table` mesure séparément
l'image affichée avec le ciel réel et les passes de post-traitement.

Les sorties par rayon contiennent état final, rayon BL, contrainte normalisée
(Kerr) ou dérive orbitale (Schwarzschild), Q de Carter diagnostique, transmission
avant atténuation artistique, traversées équatoriales, segments émissifs et
plage des pas tentés. Dans M2/K0, Q conserve l'ancienne approximation par
différences finies, impropre près de l'horizon. K1 utilise une forme cartésienne
régulière ; la reconstruction indépendante en f64 reste le contrôle d'invariant.
Les traversées ne sont pas toutes des impacts sur le disque. Les positions de
capture/absorption retournées par les tables sont des placeholders : le rayon
final et Q y sont `null`, avec `terminalGeometryAvailable: false`.
Un compteur absent vaut `null` ; les tables n'intègrent aucun pas.

Les **rejets réels** sont maintenant comptés au branchement de rejet. L'ancien
`tentatives - acceptations` comptait aussi l'itération de constat de capture ou
d'échappement. Le rapport distingue ces contrôles terminaux. Les statuts doivent
totaliser la grille et les compteurs être cohérents. Des variantes réservées
au test forcent un budget nul et le branchement invalide, séparément, sur les
deux API. Elles ne changent pas les seuils du rendu distribué.

Le benchmark sépare encodage/soumission JS, achèvement synchrone de frame et
horodatage GPU. WebGL2 utilise `EXT_disjoint_timer_query_webgl2` s'il est présent ;
WebGPU demande `timestamp-query` dans la page de benchmark si l'adaptateur le
propose, puis additionne les durées des passes de rendu. Cette somme exclut les
copies et intervalles entre passes. L'attente des résultats d'horodatage est
hors de la latence de frame. Capacité absente, horloge disjointe ou délai dépassé
produisent `null` avec raison. L'intervalle présenté reste `null` car le pilotage
manuel headless ne mesure pas la présentation à l'écran. Une durée JS arrondie
à zéro peut provenir de la résolution de l'horloge ; les compteurs indisponibles
ne sont jamais remplacés par zéro.

Les rapports portent aussi les SHA-256 des fichiers applicatifs et du harnais.
Le JSON complet contenant les rayons reste hors du dépôt ; le résumé retenu
[M2](m2.json) conserve l'environnement, les distributions et erreurs par espace.

## Diagnostic K0

Lire la [décision et les limites](K0.md), puis les [données retenues](k0.json)
si nécessaire. `npm run diagnose:kerr` rejoue huit cas ; `CASE=nom[,nom]`
et `VIEW=nom[,nom]` limitent le diagnostic. Les dépassements d’invariants des
variantes longues sont des limites diagnostiques, pas des seuils assouplis.

## Correction K1

[Décision et mesures](K1.md), [rapport compact](k1.json). `npm test` inclut
le prototype CPU comparant les politiques de pas ; `npm run test:gpu` inclut
`test-gpu-kerr.js` : Q régulier, invariants sur les huit cas, coût des plongées,
événements au dernier pas, absorption indépendante de Cinéma et ombre préservée.
La comparaison GPU conserve `b58b9e4` comme stratégie précédente. Les variantes
prolongées restent réservées au diagnostic : aucune hausse du budget distribué.

## Contrat R0

[Équations et domaine](../physics/RADIOMETRY.md), [validation](R0.md),
[résultats scalaires](r0.json). `npm run test:radiometry` rejoue neuf cas CPU ;
ils sont aussi inclus dans `npm test`. R0 ne modifie ni les shaders ni l'image.
La couleur thermique GPU est R2, la quadrature du disque texturé est R3.

## Couleur thermique R2

[Décision et limites](R2.md). `npm run test:thermal` est inclus dans `npm test`.
`test:gpu` compare aussi l'émission Physique locale à la table CPU.

## Convergence du disque R3

[Décision et limites](R3.md). `npm run test:quadrature` est inclus dans `npm test`.
`test:gpu-disk` compare trois cordes adaptatives GPU au CPU sans bruit.

## Terminaison émissive K2

[Décision et limites](K2.md), [rapport compact](k2.json).
`npm run test:kerr-termination` rejoue les huit cas K0 ; il est inclus dans
`npm test`. Variante B retenue ; A rejetée (jets restants sous l'ISCO).
Le chemin sans émission est inchangé.

## Profils de qualité K3

[Décision et limites](K3.md), [rapport compact](k3.json).
`npm run test:quality-profiles` aligne PRESETS, fixtures et pas gelés ; il
est inclus dans `npm test`. La cible « moitié des inachevés visibles à coût
fixé » est publiée comme hors d'atteinte après K2.

## Qualité automatique K4

[Décision et limites](K4.md), [rapport compact](k4.json).
`npm run test:quality-auto` compare 30/60 Hz et la politique d'auto ; il est
inclus dans `npm test`. Pas de hausse en mouvement ; pas de reprojection X2.

## Bilan Kerr K5

[Décision et limites](K5.md), [rapport compact](k5.json).
`npm run k5:status` compte les statuts même si l'anneau Cinéma n'est pas fini.
Avant `b58b9e4`, après `19754a9`, medium identique. Loin GPU non concluant.

## Modèle P4 (R5)

[Modèle versionné](../physics/P4.md), [clôture](R5.md). Aucun nouveau harnais :
les preuves sont celles de R0–R4 et K5. WebGPU matériel : [M3](M3.md).

## Contrat de comparaison C0

[Contrat](../physics/COMPARE.md), [clôture](C0.md).
`npm run test:compare-contract` est inclus dans `npm test`. C1 implémente
les deux images ; [preuve](C1.md). `npm run test:compare` capture les panneaux.
C2 isole le post-traitement ; [preuve](C2.md). `npm run test:compare-isolation`.
C3 ajoute des repères optionnels ; [preuve](C3.md). `npm run test:horizon-guides`.
C4 explique la région photonique ; [preuve](C4.md).
C5 partage presets et liens ; [preuve](C5.md). `npm run test:view-link`.
M3 identifie WebGPU Apple Metal 3 ; [preuve](M3.md). `npm run test:webgpu-hardware`.
Complément cas Metal : [m3-metal-cases.json](m3-metal-cases.json). `npm run test:gpu-metal-cases`.
S1 revalide la comparaison ; [preuve](S1.md). `npm run test:s1-compare`.
S0 revalide pannes et ressources en paire ; [preuve](S0.md). `npm run test:s0-compare`.
S2 livre J3 ; [preuve](S2.md), [notes](../../RELEASE_J3.md). `npm run package:j3`.
X0 abandonne vgpu ; [preuve](X0.md). `npm run test:x0-vgpu` (hors `npm test`).

## Transfert R1 et exposition R4 partielle

[Décision et limites](R1.md), [rapport retenu](r1.json). `test:gpu` couvre
299 cas disque par API, dont 72 valeurs locales du matériau, ainsi que
`test-gpu-orientation.js` : texture asymétrique 8×6 dans six accumulations WebGPU.

```bash
SAMPLES=12 REPORT=artifacts/render.json OUTPUT_DIR=artifacts/render npm run test:render
VIEW=kerr-zero-physics,kerr-high-physics REPORT=artifacts/physics.json npm run test:stats
```

`test:render` pilote les vrais contrôles avant toute surcharge de rendu :
valeur par défaut, minimum transmis au moteur, stockage, ancien multiplicateur
et lien partagé rechargés. Puis dix fixtures explicites par API comparent quatre
expositions Cinéma et deux vues Physique à spin nul sans bloom/étoiles.
Le contrôle Cinéma avant/après utilise `b3b4550` en WebGL2 à exposition identique.
Le presque blanc signifie min(R,G,B) ≥245 ; l’écrêtage signifie max(R,G,B) ≥250,
sur les pixels affichés 8 bits. Ce sont des indicateurs visuels, pas des erreurs
radiométriques. Les preuves historiques M0–R0 restent inchangées.

## V1 contemplative (J1)

[Preuve et périmètre](V1.md), [résumé de matrice](v1.json).
`npm run test:v1` couvre pertes/reprises, refus initiaux, ressources, exports,
clavier, pause, tactile natif émulé et petit écran. `npm run test:v1-render`
compare sept vues avec effets photographiques à deux résolutions et les
répète à temps fixé. Le délai de redimensionnement est terminé avant capture.
`npm run package:v1` prépare les fichiers autonomes ; `DISTRIBUTION_DIR` permet
au harnais de servir cette copie, tout en gardant les références Git isolées.
