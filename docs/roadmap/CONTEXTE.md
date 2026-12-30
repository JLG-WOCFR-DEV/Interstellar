# Contexte minimal et références

Lire cette fiche une fois par nouvelle session, puis seulement le lot actif.
Référence initiale : `24d1e5b`, branche `handoff/grok`, 5 septembre 2026.
Référence applicative V1 : `2d7f1f7`, [preuves](../validation/V1.md).
R0 fixe le [contrat radiométrique cible](../physics/RADIOMETRY.md), avec neuf cas
CPU. R1 porte le transfert gris dans les shaders ; R2 doit encore remplacer
la palette et la loi d’intensité ensemble. R4 est validé en SDR pour la V1, avec S0/S1/S2.
Voir les [priorités actuelles](../../ROADMAP.md) et les [budgets du socle](SOCLE.md#lots-du-socle).

## Produit et définition du périmètre

Gargantua est un visualiseur autonome de Schwarzschild/Kerr destiné à la
contemplation et à la compréhension des effets relativistes. Depuis le 15 octobre 2026, il utilise
WebGPU/WGSL uniquement, sans framework ni bundler obligatoire pour utiliser
la version distribuée. La V1 `2d7f1f7` reste figée dans `legacy/` comme secours
WebGL2 ; seuls les shaders WGSL de l’application principale sont maintenus. Le style Cinéma demeure le défaut. Les améliorations
Physique doivent expliciter leur modèle et leurs limites.

La roadmap ne prévoit ni simulation GRMHD, ni plasma auto-cohérent, ni catalogue
astrophysique exhaustif, ni compte utilisateur, backend ou réécriture React.
Une dépendance de développement est possible si son bénéfice est mesuré et si
les fichiers distribués restent autonomes. Une extraction de code doit servir
un lot identifié, sans refonte générale du dépôt.

## État prouvé à la référence

| Domaine | Livré et vérifié | Limite à conserver dans les conclusions |
| --- | --- | --- |
| P0 | Accumulation, invalidation et statuts des rayons ; capture Kerr par potentiel radial sans émission | Une capture prouvée sans émission ne permet pas de supprimer les contributions du disque |
| P1 | Oracles CPU indépendants, 52 trajectoires GPU, statistiques et benchmark | M1/M2 livrés sur deux API ; [mesures actuelles](../validation/R1.md) |
| P2 | Styles persistants et partageables, anneau peint et plusieurs artifices retirés en Physique | R1 unifie la dalle Physique et retire la dépendance caméra ; palette encore approximative |
| P3 | Tables Schwarzschild de ciel et de disque, repli numérique | Région équatoriale et frontières demandent une quadrature adaptée |
| P4 | Flux Page–Thorne corrigé, intégrale CPU indépendante, 299 cas GPU flux/dalle/matériau | Couleur/intensité approximatives ; convergence du disque texturé non démontrée |
| P5 | Comparaison actuelle par demi-images et liens de vue | Deux images complètes synchronisées, repères et presets pédagogiques restent à faire |
| Plateforme | WebGPU matériel validé sur GTX 1070, Chromium 152 ([W0](../validation/W0.md)) | Tests matériels sans fenêtre via `chromium-headless-shell` (Vulkan) ; V1 figée pour les navigateurs sans WebGPU |

Les 52 cas sans émission et les 299 cas de disque sont deux suites distinctes.
Un test de dalle uniforme ne valide pas le rendu complet d'un disque bruité.
Les sources et nombres exacts de chaque future mesure doivent citer un commit.
K1 ajoute les régressions des huit cas réduits et fiabilise pas radial, Carter Q
et événements. La grille conserve environ 33,6 % de non résolus à haut spin ;
les invariants de certaines prolongations et le coût restent des limites ouvertes.

## Invariants techniques et scientifiques

- `G=c=1`, `Rs=2M=1`, `M=0.5`, `a=a★/2`, `0 ≤ a★ ≤ 0.998`.
- Spin autour de `+Y`, plan du disque `y=0`, photons tracés vers le passé.
- Conserver ensemble les conventions de `pt`, `E`, `Lz`, Carter Q et Kerr-Schild.
- Statuts : 0 non résolu, 1 capturé, 2 échappé, 3 absorbé, 4 invalide.
- Un rayon non résolu peut avoir accumulé de l'émission ; il ne prélève pas le
  ciel avec une direction arbitraire. L'absence de ciel n'est pas une capture.
- Préserver les oracles indépendants ; un résultat CPU n'est pas une vérité si
  sa convergence ou ses invariants échouent.
- Modifier uniquement `shaders/wgsl/`, puis `npm run embed`. Ne pas lire
  et éditer simultanément les mêmes shaders dans `index.html`.
- Le moteur principal conserve un seul pipeline WebGPU/WGSL. `npm run check`
  vérifie l’identité des huit shaders embarqués et signale leurs fonctions
  sans appel, avec exceptions pour les points d’entrée et les sondes GPU.
- Ne pas modifier `legacy/index.html` : copie exacte de `2d7f1f7:index.html`,
  seul `<script src="../stars.js">` est adapté. Les outils refusent `API=webgl2` ;
  les références `BASELINE` sont exécutées en WebGPU.
- Séparer style d'image, mode de caméra et format 2,39:1.
- Aucun gain FPS ne se déduit directement d'une latence synchrone `readPixels`.

## Carte de lecture du dépôt

Dans `index.html`, l’interface et les styles précèdent le catalogue
`stars.js` et le script principal. Le script commence par les constantes
`WGSL_*` générées, puis la préparation du ciel (`bakeSky`) et des tables
(`buildSchwarzschildTables`). Viennent ensuite la physique de la caméra,
les réglages et les liens, puis le moteur (`createGPURenderer`), les
contrôles (`wireMenu`, entrées clavier et pointeur) et la boucle `frame`.
`createTargets`, `createBindGroupCache`, `createBloomChain` et
`createRayCache` gèrent les ressources et les passes WebGPU. La boucle
applique les contrôleurs de caméra, puis construit l’état de rendu avec
`buildRenderState`.
La fin du script gère les ressources asynchrones (`assetWorkerMain`,
`cachedAssets`, `loadRendererAssets`) et l’amorçage WebGPU.

| Besoin | Fichiers | Symboles à rechercher avant une lecture ciblée |
| --- | --- | --- |
| Trajectoires Kerr | `shaders/*/scene.*`, `tools/physics-reference.js` | `traceKerrSky`, `minoRay`, `minoTrial`, `kerrFlow`, `kerrDoomed`, `trace` |
| Disque et spectre | mêmes shaders, `tools/disk-profile.js`, `tools/test-disk-profile.js` | `ntFlux`, `diskAt`, `bbColor`, `hitPlane`, `hitKerrDisk`, `slabInterval` |
| Tables Schwarzschild | `tools/schwarzschild-table.js`, shaders scène, JS de `index.html` | `buildSchwarzschildTables`, `tableSchwarzschildSky`, `schEquatorial` |
| État et liens | JavaScript de `index.html` | `settings`, `applyUrlPhysics`, `applyUrlCamera`, `viewUrl`, `applySettings` |
| Caméras | JavaScript de `index.html` | `setCameraMode`, `advanceCamera`, `stepOrbitCamera`, `stepFreeCamera`, `stepCinematicCamera`, `stepGeodesicCamera`, `geoBetaAndUt` |
| Rendu et accumulation | JavaScript de `index.html`, shaders accum/final | `createGPURenderer`, `draw`, `resize`, `historyWeight` |
| Exposition et effets | JavaScript de `index.html`, shaders bright/blur/final | `expoAdapt`, `expoEff`, `agx`, `uFx`, `uHdr` |
| Mesures | `tools/benchmark.js`, `tools/trace-stats.js`, `tools/compare-table-image.js` | `tools/fixtures.js`, `tools/browser-harness.js`, `tools/trace-runner.js`, `REPORT` |
| Non-régression | `tools/test-*.js`, `tools/browser-check.js`, `tools/check.js` | noms des cas, `cases`, `views`, seuils existants |

Les chemins contenant `*` sont des indications de recherche, pas des commandes.
Les nouveaux outils cités dans les fiches sont explicitement marqués « à créer ».

## Références à consulter au bon moment

Ces liens servent à retrouver une équation ou un contrat d'API précis. Ne pas
relire tous les articles à chaque lot. Noter section et convention dans le
compte rendu de la décision concernée.

- [Page–Thorne, article original](https://ui.adsabs.harvard.edu/abs/1974ApJ...191..499P/abstract) : profil du disque ; formule déjà corrigée, pas à réimplémenter sans échec nouveau.
- [Kulkarni et al., annexe A](https://academic.oup.com/mnras/article/414/2/1183/977096) : intégrale indépendante utilisée dans les tests du flux.
- [DNGR, §4.1.2 et annexe A.6](https://arxiv.org/html/1502.03808v2) : distinction entre décalage spectral, luminosité et choix de cinéma.
- [Bruneton et code de référence](https://ebruneton.github.io/black_hole_shader/) : tables Schwarzschild ; conserver cette symétrie comme limite de validité.
- [AART](https://arxiv.org/abs/2211.07469) : piste de recherche Kerr, à consulter uniquement si X1 est retenu.
- [Spécification WebGPU](https://gpuweb.github.io/gpuweb/) : capacités optionnelles, adaptateurs, formats et durée de vie des ressources.
- [API GPUAdapterInfo](https://gpuweb.github.io/types/interfaces/GPUAdapterInfo.html) : identité et indicateur d'adaptateur de repli ; vérifier la disponibilité réelle dans le navigateur testé.
- [Évaluation vgpu datée et épinglée](VGPU.md) : intérêt pour les outils, coûts de migration et protocole d'essai.

L'[historique archivé](HISTORIQUE-2026-09-05.md) conserve les anciennes mesures,
y compris celles qui précèdent les corrections P4. Il n'est pas le contexte
par défaut d'une nouvelle tâche.
