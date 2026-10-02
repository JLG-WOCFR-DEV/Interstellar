# Image et fluidité — 2 octobre 2026

Cette passe met en œuvre les six améliorations autorisées après la comparaison
avec `jeantimex/black-hole`. La référence est une copie du **travail local réel**
avant cette passe, comprenant déjà les retouches du ciel et du disque décrites
dans `SCENE-DETAIL-2026-10-02.md`, et non le seul commit `04422dc`.

## Changements

- Pendant un geste, Kerr utilise un rayon par pixel. Avec les faisceaux activés,
  le rendu revient à deux puis quatre échantillons à l'arrêt. La résolution
  choisie et le budget d'intégration restent identiques.
- Une seule image est soumise à la fois au GPU, y compris avec les qualités
  manuelles. Une caméra glissée pendant la pause converge désormais correctement.
- Matière Cinéma périodique précalculée en coordonnées polaires : 1024×256,
  onze niveaux de mipmaps RGBA8, 1 398 108 octets. La rotation différentielle
  advecte cette texture sans la reconstruire à chaque image.
- Hautes lumières moins fortes, teinte ambrée et bandes sombres mieux conservées.
- Bloom Cinéma resserré : quatre passes de flou au lieu de huit. Le bloom
  Physique garde son pipeline antérieur ; l'option anamorphique reste disponible.
- Filtrage des étoiles adapté à la taille réelle du catalogue et à la latitude ;
  moins de mélange avec le ciel moyen près de l'anneau en Cinéma.
- Jets Cinéma plus étroits à la base, atténués en hauteur et moins lumineux.

Ces changements de matière et de jets restent artistiques. Le profil
Page–Thorne et le transfert du mode Physique sont conservés.

## Mesures sur Apple M4

Chromium 153, macOS arm64, ANGLE Metal demandé et adaptateur matériel vérifié
sur les deux API. Chaque pose utilise les mêmes dimensions, réglages, temps
figé et 130 pas. Huit images de chauffe précèdent 31 mesures, sans capture
pendant les images chronométrées. Les chiffres ci-dessous mesurent le temps
jusqu'à la fin GPU d'une image, pas les FPS de l'interface.

| Pose | WebGL2 médiane avant → après | WebGPU médiane avant → après |
| --- | --- | --- |
| Schwarzschild 1280×720 | 3,3 → 2,5 ms | 1,9 → 2,1 ms |
| Kerr 1280×720 | 16,0 → 15,0 ms | 13,1 → 14,2 ms |
| Comparaison 960×960 | 35,2 → 31,6 ms | 35,7 → 33,2 ms |
| Kerr haut spin 640×360 | 8,3 → 9,1 ms | 7,5 → 6,8 ms |
| Kerr pendant un geste 1280×720 | **51,7 → 17,0 ms** | **47,5 → 14,7 ms** |

Pendant le geste, le nombre de rayons passe intentionnellement de quatre à un,
avec les mêmes pixels et pas d'intégration. Ce gain de 67–69 % échange
temporairement de la finesse spatiale contre de la réactivité ; la finesse
revient après le geste. Les poses immobiles montrent des résultats mixtes :
il n'y a pas de gain universel établi. Les horodatages GPU bruts sont également
enregistrés mais leurs échelles diffèrent selon le backend ; ils ne servent
pas de comparaison absolue entre API.

## Vérifications terminées

| Contrôle | Résultat |
| --- | --- |
| Tests CPU, ciel et matériau | Passants ; couture périodique, mipmaps, cache et valeurs finis |
| `check`, `lint`, cohérence des shaders embarqués | Passants ; compilation navigateur des deux API vérifiée, `glslangValidator` absent |
| GPU physique | 52 cas par API, passants sur le backend logiciel de référence |
| Kerr WebGPU sur Metal | Six lancements polaires, huit rayons, invariants, trois événements au dernier pas et neuf budgets de transmission passants |
| GPU disque | 337 cas par API, passants en logiciel et sur Metal ; erreur absolue Metal maximale 1,86e-5 |
| Matériau WebGL2 / WebGPU sur Metal | Écart relatif maximal 1,20e-7 |
| Images figées répétées, portrait | Identiques : RMSE 0, maximum 0 sur les deux API |
| Physique Schwarzschild et Kerr, ciel et bloom actifs | Avant/après identique : RMSE 0, maximum 0 sur les deux API |
| Gestes réels et boucle native | 4 → 1 → 2 → 4 échantillons, résolution et 130 pas conservés, une image en vol au maximum |
| Pause, reprise, modification en pause, portrait 390×844 | Passants sur les deux API ; arrêt après convergence et temps de disque figé |
| Exposition, stockage, liens, spin nul | `test:render` passant sur Metal, deux API |
| Comparaison | Isolation des panneaux, DPR2, portrait et captures passants sur Metal |
| Cycle de vie | Perte/recréation GPU, erreurs d'initialisation, commandes, capture, pincement et ressources passants sur Metal |

La parité d'image respecte le contrat existant (RMSE < 12, fraction d'écarts
forts < 6 %) et exige de ne pas régresser par rapport à la référence réelle,
avec un plancher RMSE de 2. La vue Kerr critique en comparaison avait déjà
un RMSE inter-API de 5,294 ; il baisse à 2,325. Les vues Schwarzschild, Kerr,
portrait, jets et haut spin sont respectivement à 0,520, 1,799, 0,516, 1,465
et 0,408 après cette passe.

La fraction de pixels ayant au moins un canal ≥250 baisse de 1,05 % à 0,36 %
en Kerr lointain, et de 4,15 % à 1,14 % avec jets. Les vues proches à haut spin
peuvent encore saturer à exposition 0,25 ; le réglage d'exposition permet
de récupérer les détails, ce que vérifie `test:render`.

## Adaptation des fixtures

Les outils GPU chargent maintenant les texels du matériau de production.
Le buffer d'entrée du traceur de diagnostic passe au binding 8 pour laisser
le binding 7 au matériau. Le dernier point d'un segment de quadrature est
construit exactement à la coordonnée demandée afin qu'un arrondi Metal ne
transforme pas un contact avec le plan en segment situé au-dessus du disque.
Les assertions analytiques et leurs tolérances sont conservées.

La fixture `near-multiple-crossings` passe d'échappement à absorption en
Cinéma : transmission 0,142 → 0,0043. Le contrôle Kerr compare donc la
capture/l'échappement historique avec transfert désactivé, et vérifie
séparément la terminaison du matériau et le seuil d'absorption <0,012.
Les dérives de Lz et Q, le dernier pas permis et la distinction entre budget
épuisé et absorption restent contrôlés. La boucle rAF native est testée
séparément des fixtures déterministes qui appellent explicitement `frame(now,false)`.

La fixture du dernier pas excluait aussi une tentative de vérification de
capture ajoutée par l'optimisation K2 antérieure à cette passe : elle échouait
déjà sur la copie avant (48 tentatives autorisées pour une capture décidée
à la 49e). Le budget inclut maintenant cette vérification pour les captures,
et continue d'exclure la vérification suivante pour tester l'échappement
reconnu après le dernier pas accepté. Aucune tentative supplémentaire n'est
permise par le test.

Des budgets de 80, 96 et 108 tentatives complètent ceux de 0, 64, 128,
260, 320 et 1024 afin d'observer l'intervalle émissif non terminé du plongeon
K2, qui se termine vers 110 tentatives. Les anciens budgets et l'obligation
de trouver un rayon non terminé dans l'intervalle artistique restent présents.

## Artefacts et reproduction

Les artefacts ignorés par Git sont dans `artifacts/visual-fluidity/` :
`before/` contient la référence, `report.json` les mesures et `preview.html`
les paires d'images. `kerr-webgpu-report.json` conserve la validation Kerr
matérielle et `diagnose-metal-art.log` la preuve du défaut WebGL2 préexistant.
Le serveur Portly `Gargantua/app` reste sur le port 3007 ; l'empreinte du HTML
servi correspond au fichier validé.

```bash
GPU_ARGS=--use-angle=metal npm run proof:visual-fluidity
GPU_ARGS=--use-angle=metal npm run test:fluidity
GPU_ARGS=--use-angle=metal node tools/test-gpu-disk.js
GPU_ARGS=--use-angle=metal SAMPLES=12 npm run test:render
GPU_ARGS=--use-angle=metal npm run test:compare-isolation
GPU_ARGS=--use-angle=metal npm run test:v1
API=webgpu GPU_ARGS=--use-angle=metal node tools/test-gpu-kerr.js
npm run test:gpu
```

Ces commandes sont exécutées comme jobs bornés avec `portly temp` puis
`portly wait`. Pour reproduire la comparaison, fournir `BEFORE_DIR` contenant
la copie préalable de `index.html`, `stars.js` et `shaders/`.

Détecteur Impeccable exécuté une fois : deux avertissements préexistants
(hiérarchie de titres et barres animées du bouton Pause), hors de cette passe.
Le code de sortie 2 correspond à ces avertissements. Aucun téléphone physique
n'a été mesuré : le portrait est une simulation de viewport.

Le diagnostic général `test-gpu-kerr` n'est pas vert sur Metal : il signale
des valeurs non finies dans sa décomposition artistique de certains rayons
WebGL2 capturés. Ce défaut de diagnostic était déjà documenté dans `R2.md`.
La comparaison directe du shader de la copie avant et du shader final est
conservée dans les logs `diagnose-metal-art`. Le rendu complet, ses comparaisons
d'images et le transfert du disque passent les contrôles matériels décrits
ci-dessus. La tentative du diagnostic complet sur SwiftShader a été arrêtée
après 491 secondes sans résultat final ; elle ne constitue pas une validation.

## Empreintes du rendu vérifié

```text
index.html               a31a221ee180ca3fdb79425b4576a33ee8b7ba9a050b1d5d15d5b9a5eeb41a18
shaders/glsl/scene.glsl   624c44f5bef96ec7c8fe147ec6a01ad04ced3eee69f3d19b9bfbae72f25e80fa
shaders/wgsl/scene.wgsl   bff982e3d48c0cb6bbf48beed328174f9cd24123c53aedd892b77fb98cb198bd
```
