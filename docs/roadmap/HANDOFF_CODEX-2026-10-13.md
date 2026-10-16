# Passation à Codex — fluidité et look Interstellar

État du 13 octobre 2026. Base `main` à `dda4251` + le lot **F0** (cache
géodésique WebGL2), livré et mesuré : [preuve F0](docs/validation/F0.md).
Le bilan, la liste priorisée et la roadmap complète sont dans
[docs/roadmap/FLUIDITE-LOOK.md](docs/roadmap/FLUIDITE-LOOK.md). Ce fichier dit
**exactement quoi coder**, lot par lot, dans l’ordre.

## 0. Règles de travail (à lire une fois)

- Lire `ROADMAP.md` (index), `docs/roadmap/CONTEXTE.md` (conventions), puis
  seulement la section du lot en cours ici. Ne pas afficher tout `index.html`.
- Shaders : éditer `shaders/glsl/*` et `shaders/wgsl/*`, puis `npm run embed`.
  Ne jamais éditer les shaders dans `index.html`.
- Un lot = une branche, un commit (ou quelques commits) en anglais au format
  du dépôt (`feat:`, `fix:`, `perf:`, `test:`, `docs:`), statut mis à jour dans
  `ROADMAP.md` et une preuve courte dans `docs/validation/<ID>.md`.
- Ne jamais assouplir un seuil existant pour faire passer un changement.
  Les nouveaux seuils se calibrent **avant** l’implémentation.
- Environnement des tests navigateur :

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
export GPU_ARGS='--ignore-gpu-blocklist --use-gl=angle --use-angle=gl'
```

- Validation minimale de chaque lot touchant le rendu : `npm test`,
  `npm run check`, `npm run lint`, `API=webgl2 npm run test:gpu`,
  `node tools/test-ray-cache.js`, `API=webgl2 npm run test:render`, puis les
  mêmes avec `API=webgpu` quand WGSL est modifié. Un seul test GPU à la fois.

## 1. Ce que F0 a mis en place (à connaître avant de toucher la scène)

- `shaders/glsl/scene.glsl` compile en trois variantes : défaut, `RAY_CACHE_TRACE`,
  `RAY_CACHE_SHADE` (un `#define` injecté après `#version 300 es` par
  `createGLRayCache` dans `index.html`).
- `diskAt(pos, E, Lz)` = `diskAtG(pos, diskG(R, E, Lz))`. **Toute évolution de
  l’émission/texture du disque se fait dans `diskAtG`** ; le cache la reprend
  automatiquement. Si une nouvelle grandeur dépend du rayon (pas seulement du
  point du disque et du temps), elle doit être stockée par `rcRecord`.
- `hitPlane`, `hitKerrDisk`, `tableApplyHit` appellent `rcRecord(p, a, b, E,
  Lz, kTau, kEmit)` en mode tracé (`kTau > 0` : dalle grise ; `kTau < 0` :
  dalle Cinéma Kerr) ; `rcLayer` refait le même transfert au ré-ombrage.
- Format d’un texel (4 × `RGBA32UI`) : voir le commentaire au-dessus de
  `rcWrite`. 3 traversées × (couche avant + couche arrière).
- JS : `createGLRayCache(gl)` (liens via `KHR_parallel_shader_compile`, cible
  MRT, clé d’invalidation), `renderer.cacheInfo()`. Dans `frame()` :
  `cacheMode`, `reuseScene`, saut d’image via `lastPostKey`. `?cache=0`
  désactive le cache.
- `tools/test-ray-cache.js` : cache vs tracé direct, nombre de constructions,
  image figée. `tools/check.js` tolère temporairement les fonctions GLSL du
  cache absentes du WGSL (`pendingWgsl`) : **F1 doit vider cette liste.**

## 1 bis. Décision du 15 octobre 2026 : WebGPU seul

Toute la suite est **WebGPU uniquement** ; la V1 WebGL2 (`2d7f1f7`) reste figée
en page de secours. Les consignes WebGL2/GLSL des lots ci-dessous sont
caduques une fois W2 livré : ne coder qu’en WGSL. Tests sur GPU matériel :

```bash
export GPU_ARGS='--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan'
```

### W1 + W2 — WebGPU par défaut, secours V1, retrait de WebGL2

1. **Secours V1** : créer `legacy/index.html` = `git show 2d7f1f7:index.html`,
   avec pour seule modification `<script src="../stars.js">` (le catalogue est
   identique depuis la V1). Aucun autre changement dans ce fichier figé.
2. **Détection** (début de l’amorçage) : sans `navigator.gpu`, sans adaptateur,
   ou si `requestDevice`/la création des pipelines échoue au premier lancement,
   rediriger vers `legacy/` en conservant la requête (`location.search`, sans
   `api`) : les paramètres de vue V1 restent compatibles. Une perte de device
   en cours de session garde l’écran de reprise actuel, dont le lien de repli
   pointe vers `legacy/`.
3. **WebGPU par défaut** : `?api=` n’est plus lu (accepter `api=webgpu`, ignorer
   `api=webgl2` en le retirant de l’URL). Retirer « expérimental » de l’API affichée.
4. **Retrait WebGL2** dans `index.html` : `createGL2Renderer`,
   `createGLRayCache`, `applyGlColorSpace`, `compileGL`, `makeProgram`, constantes
   `GLSL_*`, `isSoftwareGL` côté GL (garder la détection logiciel via
   `adapter.info.isFallbackAdapter`), textes d’interface et d’aide mentionnant
   WebGL2. Garder intacts le cache, `reuseScene`, F2 et l’API `renderer.*` utilisée
   par les harnais.
5. **Shaders** : supprimer `shaders/glsl/` et les entrées GLSL de
   `tools/shaders.json`. `tools/check.js` : retirer glslang, le contrôle de
   dérive GLSL/WGSL et les constantes partagées ; à la place, vérifier que chaque
   entrée WGSL de `shaders.json` est embarquée à l’identique.
6. **Outils et tests** : `tools/fixtures.js` (APIs par défaut `['webgpu']`,
   `API=webgl2` refusé avec un message clair), `browser-harness.js` (chemins
   `testGL` retirés, lecture canvas WebGPU), `trace-runner.js`,
   `test-gpu-*.js`, `test-render-contract.js`, `test-v1*.js`,
   `test-ray-cache.js`, `test-repeatability.js`, `benchmark.js`
   (`timestamp-query`), `compare-table-image.js`, `test-startup.js`,
   `package-v1.js` → `package.js` incluant `legacy/`. Supprimer les comparaisons
   inter-API ; **ne relâcher aucun autre seuil**. Les comparaisons à des commits
   de référence antérieurs (`BASELINE`) sont faites en WebGPU.
7. **Documentation** : README (lancement, WebGPU requis, secours V1),
   `docs/roadmap/CONTEXTE.md` (invariants : WGSL seul), `EXECUTION-IA.md`
   (commandes, `GPU_ARGS` Vulkan), `RELEASE_V1.md` inchangé (historique).
8. Accepter : `npm test`, `npm run check`, `npm run lint`, puis, sur GPU
   matériel (fait par le relecteur) `test:gpu`, `test:cache`, `test:render`,
   `test:v1`, `test:v1-render`, `test:repeat`, `test:browser`, `test:table`,
   `test-startup.js` passants ; navigateur sans WebGPU → `legacy/` affiche la V1.
   Preuve : `docs/validation/W.md`.

## 2. Lots à coder, dans l’ordre

### Q1 — Outillage (petit, à faire en premier)

1. `package.json` : `test:cache` existe déjà ; ajouter `playwright` en
   `devDependencies` avec une version exacte (celle du runtime actuel :
   `node -e "console.log(require('playwright/package.json').version)"`).
2. `docs/roadmap/EXECUTION-IA.md` §6 : documenter `npm ci` comme alternative
   au `NODE_PATH` codé en dur ; ajouter `test:cache` à la matrice.
3. Accepter : `npm run test:cache` passe ; aucun fichier distribué modifié.

### F1 — Port WGSL/WebGPU du cache (prioritaire)

But : même comportement que F0 en WebGPU. Fichiers : `shaders/wgsl/scene.wgsl`,
`createGPURenderer` dans `index.html`, `tools/test-ray-cache.js`, `tools/check.js`.

1. **WGSL n’a pas de préprocesseur.** Ajouter deux points d’entrée
   `@fragment fn fsCacheTrace(...) -> CacheOut` (struct de 4 `@location(i)
   vec4u`) et `@fragment fn fsCacheShade(...) -> @location(0) vec4f`.
   Les placer **après** `@fragment fn fs` : les outils (`trace-instrumentation.js`,
   `test-gpu-*.js`) coupent la source au premier `@fragment fn fs`.
2. Mode tracé : `var<private> rcTrace: bool = false;` mis à `true` au début de
   `fsCacheTrace`. Dans `hitPlane`, `hitKerrDisk`, `tableApplyHit` (qui
   retournent `vec4f(col, T)`), si `rcTrace`, appeler `rcRecord` et retourner
   `vec4f(col, T)` inchangé. Ainsi `T` reste 1 et les arrêts `T < 0.012` ne se
   déclenchent pas, exactement comme en GLSL.
3. Porter `diskG`, `diskAtG`, `rcRecord`, `rcLayer`, `rcWrite` (noms identiques
   pour `check.js`) ; état en `var<private>` (`rcPos`, `rcTau`, `rcG`,
   `rcCount`, `rcEnd`). Correspondances : `packHalf2x16` → `pack2x16float`,
   `packUnorm2x16` → `pack2x16unorm` (idem `unpack…`). Désactiver les
   faisceaux 2×2 dans `fsCacheTrace` comme en GLSL.
4. `diskAt` WGSL a la signature `(pos, E, Lz, time, doppler)` : garder cette
   signature pour le chemin direct, ajouter `diskAtG(pos, g, time)` et
   `diskG(R, E, Lz, doppler)`. Le chemin direct doit rester identique au bit
   près (comparer à `HEAD` avec `BASELINE` dans `test:render`/`test:repeat`).
5. Pipelines : cible de tracé 4 × `rgba32uint`. **Limite WebGPU :**
   `maxColorAttachmentBytesPerSample` vaut 32 par défaut ; il faut 64.
   Demander `requiredLimits: { maxColorAttachmentBytesPerSample: 64 }` si
   `adapter.limits` le permet, sinon cache désactivé (repli direct). Lecture au
   ré-ombrage par `textureLoad` sur `texture_2d<u32>` dans un groupe de liaison
   séparé (attention aux layouts `auto` qui omettent les liaisons inutilisées).
6. JS : reproduire `rayCache.draw` (clé identique, `invalidate` dans `setSky`,
   `setTables`, `resize`), `cacheInfo()`, `reuseScene` (sauter scène,
   accumulation et bloom quand l’image est figée). Création des pipelines via
   `createRenderPipelineAsync` pour ne pas bloquer.
7. Tests : `test-ray-cache.js` paramétré par `API` (lecture canvas comme
   `browser-harness.render` en WebGPU), mêmes seuils. Ajouter la parité
   inter-API des images ré-ombrées (RMSE < 2) pour les vues non extrêmes.
   Vider `pendingWgsl` dans `check.js`.
8. Rejouer `API=webgpu npm run test:repeat` (interrompu, code 137, dans la
   session F0) et `API=webgpu npm run test:gpu`.
9. Accepter : critères ci-dessus ; mesure du temps GPU avant/après en WebGPU
   (`timestamp-query`, même protocole que F0) dans `docs/validation/F1.md`.

### F2 — Démarrage sans gel

Fichiers : `index.html` (bloc d’amorçage en fin de script, `bakeSky`,
`buildSchwarzschildTables`, `#boot`).

1. Créer un Worker depuis un `Blob` contenant le code source de `bakeSky`,
   `buildSchwarzschildTables` et de leurs dépendances (obtenu par
   `Function.prototype.toString`, ou en déplaçant ce code dans une chaîne
   unique réutilisée par le fil principal et le Worker). `STARS_B64` est
   transmis au Worker. Résultats transférés (`postMessage(..., [buffers])`).
2. Amorçage : créer le renderer, dessiner la **première image sans tables ni
   ciel** (le shader a déjà le repli numérique `uTable = 0` et un ciel noir),
   masquer `#boot` dès cette image ; appeler `setSky`/`setTables` à
   l’arrivée des résultats (ils invalident déjà accumulation et cache).
3. IndexedDB : base `gargantua`, magasin `assets`, clé = SHA-256 (via
   `crypto.subtle`) du code de génération + `skyRes`. Lecture avant le Worker,
   écriture après. Toute erreur → chemin sans cache, sans message.
4. Repli : si `Worker` est indisponible, calcul actuel sur le fil principal
   mais **après** la première image (`setTimeout`).
5. Tests : les harnais attendent `#boot.hide` ; ajouter une attente explicite
   de `tableReady`/ciel (exposer `renderer.assetsReady` ou un événement) avant
   les captures, sinon les images de `test:table` changent.
6. Accepter : DevTools CPU ×6, aucune tâche longue > 200 ms après navigation ;
   première image < 1,5 s ; `test:table`, `test:browser`, `test:v1` inchangés.

### I2 — Tone mapping filmique

Fichiers : `shaders/glsl/final.glsl`, `shaders/wgsl/final.wgsl`, `settings`
(défaut `expo`), `tools/test-render-contract.js`.

1. Avant de coder : capturer `schwarzschild-far`, `kerr-far`, `kerr-near` à
   l’exposition par défaut et noter `whiteFraction`/`clippedFraction`
   (fonction `metrics` du test). Cible proposée : `whiteFraction` < 0,2 %.
2. Remplacer `aces()` par une approximation AgX (matrice d’entrée, sigmoïde
   polynomiale en log2, matrice de sortie) ou Hable, avec désaturation des
   hautes lumières ; même code dans les deux API ; HDR/PQ inchangés en
   structure.
3. Recaler l’exposition par défaut (nouvelle valeur dans `settings`,
   persistance V1 respectée : un réglage enregistré n’est pas écrasé).
4. Le test `Cinema-before-after` compare au rendu `b3b4550` : c’est un
   changement d’apparence voulu, donc remplacer cette comparaison par une
   référence au nouveau commit **et** garder les assertions de récupération
   des hautes lumières. Documenter la décision dans `docs/validation/I2.md`.

### I3 — Preset « Interstellar »

`applyGargantuaPreset` devient le preset Interstellar : Kerr a★ 0,6, style
Cinéma, `doppler = false` (le film a coupé beaming et décalage de couleur),
FOV 46, tangage 0,06, distance 17,5, exposition I2, `ana/ghost/ca` coupés,
vignettage et grain légers. Bouton renommé, lien partagé reproductible
(`viewUrl`). Test : un cas dans `test-v1.js` vérifiant les réglages et l’URL.

### I1 — Disque filamentaire cisaillé (après F1)

Fichiers : `diskNoise`/`diskAtG` dans les deux scènes ; `tools/test-gpu-disk.js`
(seulement si des cas de texture changent).

1. Calculer `Ω(R) = 1/(R^1.5/√M + a)` (même formule que `diskG`).
2. Flow-noise : période `P = 6.0` (en unités de `uTime`), deux phases
   `t_k = fract(uTime/P + k/2)·P`, poids `w_k = 1 − |2·fract(uTime/P + k/2) − 1|`,
   azimut advecté `φ_k = φ − Ω(R)·t_k`. Échantillonner le bruit avec chaque
   `φ_k` et mélanger avec `w_k`. Résultat : rotation différentielle sans
   enroulement infini.
3. Bruit : coordonnées `(ln R · Kr, φ_k · Kφ)` avec `Kφ/Kr ≈ 1/10` (filaments
   allongés en azimut). Périodicité en φ : utiliser un bruit 2D sur
   `(cos φ, sin φ)·ρ` ou un bruit périodique, pour éviter une couture à φ = ±π.
   4–5 octaves ; couloirs sombres à basse fréquence (amplitude 0,6–1,2).
4. LOD : nombre d’octaves effectif `≈ clamp(−log2(coneWidth() · dist(point,
   caméra) · Kfreq), 0, 5)` ; supprimer l’aplatissement `n = mix(n, 1.05,
   close*0.45)` et le `lod` Kerr actuel.
5. Garder l’enveloppe, le flux Page–Thorne et `dens`/`emis` comme aujourd’hui
   (seul `n` change), pour ne pas toucher R1.
6. Accepter : captures loin/près/rasante (Kerr et Schwarzschild) jointes et
   inspectées ; `test:gpu` passant ; coût direct en mouvement ≤ +10 %
   (mesure `benchmark`) ; `test:cache` passant (seuils inchangés).

### F3 — Pilote de qualité au temps GPU

Fichiers : `setInterval` d’auto-qualité en fin de script, `applySettings`,
`PRESETS`, `resizeRenderer`.

1. Mesure : `EXT_disjoint_timer_query_webgl2` (anneau de 3 requêtes, lecture
   différée, rejet si `GPU_DISJOINT_EXT`) ; WebGPU `timestamp-query` si
   disponible ; sinon médiane glissante de l’intervalle entre images.
2. Remplacer le contrôleur 30/55 i/s par un régulateur sur la médiane de
   30 images : `scale *= clamp(sqrt(budget / tGPU), 0.85, 1.1)`, appliqué
   seulement si l’écart dépasse 10 %, au plus toutes les 2 s ; plage
   `[0.35, 1]` ; les pas géodésiques baissent seulement à `scale` minimale.
3. Budgets séparés mouvement/repos (le tracé de cache unique est exclu de la
   mesure de repos).
4. Calibrage : pendant l’intro, mesurer 20 images et choisir l’échelle
   initiale ; mémoriser `{renderer, scale}` dans `localStorage`.
5. Accepter : GPU bridé (par ex. Chromium `--use-angle=swiftshader` ou
   iGPU) : ≥ 30 i/s en mouvement en Auto ; pas plus d’un redimensionnement
   sur 60 s de repos ; captures des tests inchangées (harnais en qualité fixe).

### F4 — Résolution de mouvement

1. Nouvelle cible `motion` à `motionScale × scene` ; en mouvement, la scène
   est tracée dedans puis remontée vers `targets.scene` par une passe
   Catmull-Rom (nouveau shader `upscale.glsl/.wgsl`, 9 lectures bilinéaires
   pondérées) avant l’accumulation existante.
2. `motionScale` vient de F3 (défaut 0,6). Au repos : comportement actuel
   (cache F0 à pleine échelle).
3. Accepter : temps GPU en mouvement ≈ ×`motionScale²` (+ coût de la passe) ;
   images au repos identiques (`test:repeat`, `test:render`).

### F5 — Bloom allégé

1. Immédiat : ne pas exécuter les 4 passes `anamA/anamB` si `!state.ana`
   (GL et WebGPU). Captures identiques quand `ana` est faux.
2. Ensuite : dual-filter (Kawase) en remplacement des chaînes gaussiennes, avec
   rayons normalisés à la hauteur (règle V1, `docs/validation/V1.md`).
   Calibrer `bloom` pour rester sous RMSE 2 sur les 7 vues de `test:v1-render`.

### I5 — Étoiles nettes

1. Reproduire les arcs concentriques sur une vue fixe, caméra immobile,
   `?paused=1` puis `speed > 0` ; isoler le terme en cause (`backgroundFoot`,
   `skyFoot`, mips, historique) par bascule d’un terme à la fois.
2. Corriger la cause ; conserver l’énergie des étoiles dans les mips.
3. `skyRes` 2048 par défaut si `MAX_TEXTURE_SIZE ≥ 4096` et non logiciel,
   calculé dans le Worker de F2.

### I4, F6, F7, I6, U1, Q2, Q3

Spécifications dans [FLUIDITE-LOOK.md](docs/roadmap/FLUIDITE-LOOK.md) §3 ;
à traiter après les lots ci-dessus, dans l’ordre de ce fichier.

## 3. Compte rendu attendu par lot

```text
Lot :
Commit testé :
Changements (fichiers, symboles) :
Tests : commande → résultat (WebGL2 / WebGPU)
Mesures avant/après (temps GPU, mémoire) :
Captures inspectées :
Limites et prochaine action :
```
