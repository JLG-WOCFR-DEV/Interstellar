# Passation à Codex — finalisation de Gargantua (V2)

Candidat V2.0.0 sur `codex/phase-f`. WebGPU seul, V1 WebGL2 figée dans
`legacy/`. La [roadmap](ROADMAP.md) donne les statuts actuels, dont F6
validé pour Schwarzschild et F7/F8 prototypes non retenus. La
[preuve L1](docs/validation/V2.md) accompagne le candidat. L’ancien cahier des charges (F1, F2, I1–I3,
W1/W2, entièrement livrés) est archivé :
[HANDOFF_CODEX-2026-10-13](docs/roadmap/HANDOFF_CODEX-2026-10-13.md).

Objectif de ce document : **terminer l’application**. Trois chantiers, dans
l’ordre du §2 : nettoyer le code (N), corriger et embellir l’image (I),
finir la fluidité et l’interface (F, U), puis livrer la V2 (L1).

## 0. Règles de travail

- Lire `ROADMAP.md` (index), `docs/roadmap/CONTEXTE.md` (conventions), puis
  seulement la section du lot en cours ici. Ne pas afficher tout `index.html`.
- Shaders : éditer `shaders/wgsl/*`, puis `npm run embed`. Jamais dans
  `index.html`.
- Un lot = une branche `codex/<id>`, un commit (ou quelques-uns) en anglais au
  format du dépôt (`feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`).
  Si le bac à sable bloque `git` (`spawnSync git EPERM`), laisser le diff non
  commité et le dire dans le compte rendu : le relecteur commitera.
- Preuve courte dans `docs/validation/<ID>.md` (modèle au §3) ; statut mis à
  jour dans `ROADMAP.md` par le relecteur après validation GPU.
- **Ne jamais assouplir un seuil existant.** Un nouveau seuil se calibre avant
  l’implémentation. Si un test casse parce que l’apparence change *volontairement*,
  rendre l’assertion indépendante de l’apparence (voir §1), pas plus tolérante.
- **Interdit :** GitHub Actions ou toute CI hébergée (payant), achat, service
  externe, nouvelle dépendance réseau à l’exécution. La distribution reste
  `index.html` + `stars.js` + `legacy/`, sans framework ni bundler.
- Tests navigateur sur GPU matériel (GTX 1070), un seul test GPU à la fois :

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
export GPU_ARGS='--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan'
export HEADFUL=1 API=webgpu
```

Les navigateurs de test portent `--class=gargantua-gpu-test` : une règle
Hyprland locale (`~/.config/hypr/gargantua-tests.lua`) les envoie sur l’espace
spécial caché `gargantua`, sans focus et en rendu continu. Le mode sans tête
n’obtient que SwiftShader, pas le GPU matériel.

- Validation minimale d’un lot touchant le rendu : `npm test`, `npm run check`,
  `npm run lint` (CPU, à faire soi-même), puis `test:gpu`, `test:cache`,
  `test:render`, `test:v1-render`, `test:repeat`, `test:bloom` (GPU). Si le bac à
  sable empêche Chromium ou `git`, le noter : le relecteur lance la partie GPU.
- Toute sortie visuelle modifiée : captures avant/après aux mêmes réglages,
  **à l’exposition par défaut** (`expo=0.0625`, −4 EV ; les fixtures ont
  `expo=1`), inspectées et décrites dans la preuve.
- Coût : `benchmark` avec timestamps GPU, `SERIES=3`, cache coupé
  (`settings.rayCache=false` après `H.prepare`) pour le chemin direct ; critère
  par défaut `médiane après / médiane avant ≤ 1,10` par vue.

## 1. Leçons des lots précédents (à respecter)

- **Assertions dépendantes du matériau du disque.** Un changement de texture
  peut faire passer un rayon de « échappé » à « absorbé ». Utiliser la variante
  `densityScale` de `tools/trace-instrumentation.js` (densité forcée dans le
  seul shader de diagnostic) pour isoler la géométrie, comme
  `tools/test-gpu-kerr.js`. Calibrer un témoin **là où le rayon traverse
  réellement le disque** (vérifier le statut et `T` à chaque budget sur GPU).
- **`test:cache` dépend de l’ordre des vues.** Pour toute vue touchée, lancer
  la suite complète **et** `VIEW=<vue> node tools/test-ray-cache.js` seule.
- **Contraste du disque et cache.** L’écart cache/direct est piloté par le
  plancher des couloirs (`LANE_FLOOR` dans `diskNoise`) : à `0.08`, `kerr-far`
  dépasse le seuil 0,75 ; à `0.14`, 0,697. Toute modification du disque doit
  rejouer `kerr-far` seule.
- **WebGPU refuse les textures 0×0** (WebGL2 les tolérait) : toute nouvelle
  cible passe par `makeTex`, qui borne à 1 pixel.

## 2. Lots, dans l’ordre

Effort : S (≤ 1 session), M (plusieurs composants), L (invariants/pipeline).
Les lots shader (I5, I7, I4, I8, I9) et les lots JavaScript (N2, F3, F4, U1, U2)
peuvent avancer en parallèle dans des worktrees distincts ; **I4, I8 et I9
touchent tous `diskAtG`/`diskNoise` : les faire l’un après l’autre.**

### Phase A — Nettoyage (aucun changement d’image)

#### N1 — Code mort et documentation (S)

1. WGSL : supprimer `fbm`, `kerrFixNull`, `schMayHitDisk` de
   `shaders/wgsl/scene.wgsl` (jamais appelées, ni par la scène ni par les
   outils). Garder `kerrRK4` (instrumenté par `test-gpu-physics.js`) et
   `orbitRK4` (`schwarzschild-table.js`).
2. `tools/check.js` : nouveau contrôle « toute fonction WGSL est appelée »,
   avec liste blanche explicite : points d’entrée (`@vertex`, `@fragment`) et
   fonctions utilisées par les outils (`kerrRK4`, `orbitRK4`).
3. `tools/lint-js.js` : signaler les fonctions JS de premier niveau
   d’`index.html` jamais référencées. Supprimer celles trouvées.
4. Outils : supprimer `tools/stars.6.json` (657 ko, référencé nulle part).
   Garder `stars.8.json` (source de `build-stars.js`). Tout script de `tools/`
   doit être référencé par `package.json`, un autre outil ou une preuve ;
   lister les exceptions conservées dans la preuve.
5. Documentation : déplacer `HANDOFF_GROK.md` dans `docs/roadmap/` (archive) et
   corriger les liens ; README à jour (lancement, WebGPU, secours, tests,
   `npm run verify` de N3) ; `ROADMAP.md` : remplacer le bloc d’en-tête daté du
   6 septembre par un résumé de l’état actuel (5–8 lignes) ;
   `docs/roadmap/CONTEXTE.md` : carte du code d’`index.html` (sections,
   fonctions principales) et invariants WGSL seul ; `EXECUTION-IA.md` :
   commandes du §0.
6. Accepter : `npm test`, `check`, `lint` ; `test:repeat` et `test:render`
   avec `BASELINE=0e1d366` : images identiques au bit près.

#### N3 — Tests fiables et vérification locale (S)

1. `tools/test-ray-cache.js` : rendre chaque vue indépendante des précédentes
   (cause probable : état de rendu, LOD, ciel ou historique hérité de la vue
   d’avant). Diagnostiquer en comparant `kerr-far` seule et dans la suite, puis
   réinitialiser l’état en cause entre les vues. Critère : mêmes chiffres seule
   et dans la suite, seuils inchangés.
2. `package.json` : `"verify"` = `npm test && npm run check && npm run lint`,
   et `"verify:gpu"` qui enchaîne séquentiellement `test:gpu`, `test:cache`,
   `test:render`, `test:v1-render`, `test:repeat`, `test:bloom`, `test:browser`,
   `test:table`, puis affiche un tableau récapitulatif réussite/échec.
3. **Pas de CI hébergée.** Proposer un hook `pre-push` *optionnel*
   (`tools/hooks/pre-push`, installé par `npm run hooks`) qui lance `verify`.
   Q3 et X4 sont remplacés par ce lot.
4. Accepter : `verify` et `verify:gpu` passants ; `kerr-far` identique seule
   et dans la suite.

#### N2 — Découpage du moteur et de `frame()` (M, ex-Q2)

Aucun changement de rendu. Le fichier reste unique.

1. `createGPURenderer` (531 lignes) : extraire, dans `index.html`, des
   fabriques internes nommées : `createTargets(device, …)` (allocation,
   `makeTex`, destruction), `createBloomChain(…)` (pipelines, buffers,
   `getBloomBG`, encodage), `createBindGroupCache(…)` (les `WeakMap` de
   `sceneBG`, `getFinalBG`, etc.), le `rayCache` existant restant à part.
   `createGPURenderer` les assemble ; l’API `renderer.*` utilisée par les
   harnais ne change pas.
2. `frame()` (164 lignes) : extraire les contrôleurs de caméra (`orbit`,
   `free`, `geodesic`, `cinematic`) en fonctions pures
   `(état, dt, entrées) → état`, et `buildRenderState(…)` qui produit l’objet
   passé à `renderer.draw`. Tests unitaires dans `tools/test-temporal.js`
   (inertie, bornes de tangage, bouclage du tour).
3. Objectif indicatif : aucune fonction de plus de 120 lignes hors shaders
   embarqués et `buildSchwarzschildTables`/`bakeSky` (code de Worker).
4. Accepter : `test:repeat`, `test:render`, `test:cache`, `test:v1`,
   `test:browser` avec `BASELINE=<commit avant N2>` : identiques au bit près.

### Phase B — Image : défauts visibles

#### I5 — Étoiles nettes (M) — défaut le plus visible

Constat (GTX 1070, 1280×720, réglages par défaut, après 5 s) : les étoiles
apparaissent partout comme de **courts traits en arcs concentriques autour du
trou noir**, y compris loin de lui (vue à distance 40) et disque arrêté.

1. Reproduire sur une vue fixe, caméra immobile, `?paused=1` puis `speed > 0`.
   Basculer un terme à la fois : `skyFoot` (plancher `0.048` près de `rph`),
   `backgroundFoot` (LOD, mélange avec `meanC` à `lod + 2.4`, LOD de pôle),
   mips du ciel (`bakeSky`), jitter/historique d’accumulation, filtre du
   sampler `skySamp` (anisotropie absente sur une équirectangulaire), et
   l’éventuelle rotation automatique de caméra en mode orbite.
2. Corriger la cause, pas le symptôme ; conserver l’énergie des étoiles dans
   les mips (une étoile ne doit pas s’éteindre en s’étalant).
3. `skyRes` 2048 par défaut si `device.limits.maxTextureDimension2D ≥ 4096` et
   adaptateur non logiciel (calcul dans le Worker de F2, cache IndexedDB de F2
   à clé incluant la résolution).
4. Accepter : captures loin/défaut/près, étoiles ponctuelles hors de la zone
   de lentille forte ; arcs d’Einstein toujours visibles près de l’ombre ;
   `test:table`, `test:render`, `test:cache` passants.

#### I7 — Anneau photonique vu à travers le disque avant (S)

Constat : en vue proche (`schwarzschild`, distance 5, tangage 0,12), le fin
anneau doré peint en Cinéma (`col += Tr * … * pr` près de `rph` dans les
traceurs) se voit **par-dessus le disque avant**, comme une ligne qui le traverse.

1. Vérifier, sur ces pixels, la transmission `Tr` au moment du dépôt de
   l’anneau : les couloirs d’I1 sont peu denses, donc le disque est partiellement
   transparent. Déterminer si c’est physiquement attendu (couloir transparent)
   ou une erreur d’ordre de composition (anneau ajouté sans l’atténuation des
   traversées situées devant).
2. Si erreur : corriger dans les trois chemins (Schwarzschild, tables, Kerr) et
   dans le cache (`rcLayer`). Si attendu : atténuer l’anneau artistique par la
   *densité optique cumulée devant lui* (par ex. `Tr²`), en Cinéma seulement,
   sans toucher Physique.
3. Accepter : capture proche sans ligne visible à travers le disque ; anneau
   inchangé quand rien ne le masque (`schwarzschild-far`, `kerr-far`) ;
   `test:gpu` (cas « captured ray must not paint »), `test:cache`.

### Phase C — Fluidité

#### F8 — Cache réutilisé en rotation de lacet (M-L)

Kerr et Schwarzschild sont axisymétriques autour de `+Y` : une caméra orbitale
qui ne change que de lacet tourne toutes les géodésiques du même angle.

1. Cache : ne plus stocker la radiance terminale mais la **direction de sortie**
   (octaédrique, 2×16 bits) et les termes scalaires (anneau, limbe, empreinte du
   ciel) ; le ciel est lu au ré-ombrage. Les points d’impact du disque sont
   tournés de `−Δlacet` au ré-ombrage.
2. Clé d’invalidation sans le lacet ; tangage, distance, FOV, spin, style,
   jets et résolution l’invalident toujours. Le cache n’est valable que si le
   lacet est la seule différence avec la construction.
3. Envisager le stockage en buffer `storage` écrit par un shader de calcul si
   cela simplifie le format (WebGPU seul) ; sinon garder les cibles actuelles.
   Budget mémoire : ≤ 64 o/pixel comme aujourd’hui.
4. Accepter : image ré-ombrée après Δlacet ∈ {0,1 ; 0,5 ; 1,5} rad vs tracé
   direct au même lacet, mêmes seuils que `test:cache` ; glisser horizontal et
   inertie à coût de ré-ombrage (mesure `benchmark` avec lacet variable).

#### F3 — Pilote de qualité au temps GPU (M)

Remplacer le `setInterval` d’auto-qualité (fin de script, seuils 30/55 i/s).

1. Mesure : `timestamp-query` si l’adaptateur l’expose (anneau de 3 requêtes,
   lecture différée), sinon médiane glissante de l’intervalle entre images.
2. Régulateur sur la médiane de 30 images :
   `scale *= clamp(sqrt(budget / tGPU), 0.85, 1.1)`, appliqué si l’écart dépasse
   10 %, au plus toutes les 2 s, plage `[0,35 ; 1]` ; les pas géodésiques ne
   baissent qu’à l’échelle minimale.
3. Budgets séparés mouvement / repos ; la construction du cache est exclue de
   la mesure de repos.
4. Calibrage pendant l’intro (20 images), mémorisé dans `localStorage` par
   adaptateur (`adapter.info`).
5. Accepter : GPU bridé (Chromium `--use-angle=swiftshader` ou iGPU) ≥ 30 i/s
   en mouvement en Auto ; au plus un redimensionnement sur 60 s de repos ;
   harnais en qualité fixe inchangés.

#### F4 — Résolution réduite en mouvement (M)

1. Cible `motion` à `motionScale × scene` (défaut 0,6, piloté par F3) ; en
   mouvement, tracer dedans puis remonter vers `targets.scene` par une passe
   Catmull-Rom (`shaders/wgsl/upscale.wgsl`, 9 lectures bilinéaires) avant
   l’accumulation.
2. À l’arrêt : construction du cache à pleine échelle ; transition par
   l’historique existant, sans saut visible.
3. Accepter : temps GPU en mouvement ≈ ×`motionScale²` (+ passe) ; images au
   repos identiques (`test:repeat`, `test:render`).

### Phase D — Image : embellissements

#### I4 — Épaisseur et bords doux (M)

Profil vertical gaussien de la dalle (`h/R ≈ 0,01–0,03`, croissant avec R),
bord externe adouci sur ≈ 15 % du rayon externe (aujourd’hui coupé net), intérieur
plus opaque. Physique : transfert gris R1 inchangé. Compatible cache : seuls
`diskAtG` et les poids de couches changent. Accepter : captures loin, rasante
(`sch-equatorial`, `kerr-equatorial`) et proche ; coût ≤ +10 % ; `test:gpu`
(adapter seulement la partie texture via `densityScale`), `test:cache`
avec `kerr-far` seule.

#### I8 — Couleur Cinéma du disque (S)

Constat : le disque est uniformément crème-beige. Le film montre un dégradé
chaud : blanc légèrement doré près du bord interne, ambre, puis orange plus
sombre vers l’extérieur.

1. En Cinéma seulement, multiplier la chromaticité de l’émission par une rampe
   en `R/R_in` (indicatif : `(1.00, 0.93, 0.80)` → `(1.00, 0.72, 0.40)` →
   `(0.85, 0.45, 0.18)`), **normalisée en luminance Rec.709** pour ne pas
   déplacer l’exposition calibrée par I2.
2. Doppler actif : la rampe s’applique avant le décalage existant. Physique :
   inchangé (R1, R2 futurs).
3. Accepter : captures Cinéma à −4 EV avant/après, preset Interstellar
   (Doppler coupé) et Doppler actif ; `whiteFraction` du `test:render` sous les
   garde-fous actuels ; `test:cache`.

#### I9 — Détail du disque en vue rapprochée (S-M)

Constat : en vue proche (distance 5), le disque avant est une bande lisse et
floue ; les filaments d’I1 n’y apparaissent pas.

1. Mesurer le nombre d’octaves effectif `N` sur ces pixels (sortie de diagnostic
   ou capture de `N/4`). Si `N` sature à 4, ajouter jusqu’à deux octaves
   lorsque l’empreinte le permet (`clamp(…, 0, 6)`) ; sinon corriger l’empreinte
   (`d = coneWidth()*length(pos−camPos)/max(length(camPos),1)` surestime
   peut-être près de la caméra).
2. Garder le repli vers `0.5` des octaves non résolues (pas de crénelage).
3. Accepter : capture proche avec filaments visibles ; pas de scintillement en
   travelling ; `kerr-near` ≤ +10 % ; `test:cache` (`kerr-far` et `kerr-near`
   seules).

#### I6 — Tour cinématique v2 (S)

Trois ou quatre plans enchaînés (vue rasante type affiche, montée en tangage,
approche lente, travelling latéral), easing en S, sans à-coup au bouclage ;
la pause conserve son comportement. Utiliser les contrôleurs de N2 ; tests de
continuité (position et vitesse) dans `test-temporal.js`.

### Phase E — Interface

#### U1 — Menu à deux niveaux et HUD (S-M)

Le panneau Options est aujourd’hui une longue liste plate (Caméra, Physique,
Graphismes…).

1. « Essentiel » visible d’emblée : presets (Interstellar, Physique,
   Performance), pause, exposition, qualité, capture, lien.
2. « Avancé » replié : tout le reste, réglages inchangés.
3. HUD optionnel (touche `H`) : temps GPU (F3), échelle, état du cache
   (construit / ré-ombré / invalidé), mémoire du cache.
4. Accepter : `test:v1` (clavier, tactile, persistance) passant, adapté aux
   nouveaux sélecteurs sans retirer de cas ; capture du menu ouvert.

#### U2 — Premier lancement et finitions (S)

1. Premier lancement (aucun réglage enregistré, aucun paramètre d’URL) : preset
   **Interstellar** (Kerr a★ 0,6, Doppler coupé) au lieu de Schwarzschild avec
   Doppler. Les réglages enregistrés et les liens partagés restent prioritaires.
2. Harmoniser le bouton « Pause » (police système) avec « OPTIONS » ; l’aide en
   bas de l’écran s’estompe après la première interaction.
3. Aide raccourcis clavier (touche `?`), mise en page mobile vérifiée
   (portrait 390×844 et paysage) sans chevauchement du panneau.
4. Accepter : `test:v1`, `test:browser` ; captures desktop et mobile.

### Phase F — Optionnel puis livraison

- **F6 — Cache petite mémoire (S)** : variante 2 traversées (48 o/px) pour
  qualité basse ou si `scene.w × scene.h × 64 o > 48 Mo` ; libérer le cache après
  10 s de mouvement continu.
- **F7 — Anticrénelage des bords (M)** : suréchantillonner seulement les pixels
  de bord (anneau, limbe) en mode cache ; critère : bords équivalents à 8
  échantillons du mode pause pour un coût moyen < 15 % du tracé.

#### L1 — Livraison V2 (S)

1. `RENDER_VER` → `v2.0.0` ; `RELEASE_V2.md` (nouveautés, limites, matériel
   testé, secours V1) ; README final.
2. `npm run package` : distribution dans `artifacts/`, vérifiée hors ligne
   (ouvrir la page servie depuis le dossier produit).
3. `verify` et `verify:gpu` complets sur le commit candidat ; preuve
   `docs/validation/V2.md` avec chiffres avant/après de la V1 (fluidité,
   démarrage) et captures de référence.
4. Ne **pas** fusionner dans `main`, ni taguer, ni publier : le relecteur le
   propose à l’utilisateur.

## 3. Compte rendu attendu par lot

```text
Lot :
Commit testé (ou diff non commité sur <commit>) :
Changements (fichiers, symboles) :
Tests : commande → résultat ; tests GPU non lancés et pourquoi
Mesures avant/après (temps GPU, mémoire) :
Captures inspectées (exposition, vues) :
Limites et prochaine action :
```
