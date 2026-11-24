# Bilan d’octobre 2026 : fluidité, look Interstellar, code

État au 13 octobre 2026, sur `main` après la V1 (`dda4251`). Ce document
dresse le bilan, la liste des améliorations et la roadmap détaillée de trois
chantiers : **F** (fluidité, y compris sur petites machines), **I** (look
Interstellar) et **Q** (qualité du code). Il complète [ROADMAP.md](../../ROADMAP.md)
sans remplacer les lots scientifiques R/K/C. Le lot F0, le plus difficile, est
livré ; la suite est confiée à Codex via [HANDOFF_CODEX.md](../../HANDOFF_CODEX.md).

## 1. Bilan

### Forces

- Physique sérieuse : Kerr–Schild cartésien en Cash–Karp adaptatif, tables
  de Bruneton pour Schwarzschild, flux Page–Thorne, potentiel radial pour la
  capture. Oracles CPU indépendants et 52 + 299 cas GPU.
- Outillage de validation rare pour un projet de ce type : harnais Playwright
  déterministe, captures, comparaisons inter-API, injection de pannes.
- Distribution autonome (un `index.html` + `stars.js`), WebGL2 et WebGPU,
  reprise après perte de contexte, accessibilité clavier/tactile.

### Faiblesses mesurées

Machine de mesure : GTX 1070, Chromium, WebGL2, fenêtre 1024×768 au DPR 1,5,
qualité moyenne (scène 1128×1047). Temps GPU d’une image complète, médiane.

| Constat | Mesure | Conséquence |
| --- | --- | --- |
| Le disque est animé, donc **toutes les géodésiques étaient retracées à chaque image**, caméra immobile comprise | Kerr 23,5 ms, Schwarzschild 2,35 ms | Kerr < 45 i/s sur une GTX 1070 ; sur un iGPU (≈ 15× plus lent), quelques i/s |
| Image en pause et convergée : rendu complet continu | Même coût qu’en mouvement | Batterie et ventilateurs sans aucun bénéfice |
| Démarrage : tables de Schwarzschild et ciel calculés sur le fil principal | Tables 1,07 s, ciel 0,09 s (1024) à 0,38 s (4096) sur CPU rapide | 4 à 9 s de gel probable sur petite machine, écran « Chargement… » |
| Qualité auto : `setInterval` à 1,5 s, seuils 30/55 i/s plafonnés par la VSync, redimensionnement avec réallocation | — | Oscillations, à-coups, aucune mesure GPU réelle |
| Aucune résolution réduite pendant le mouvement, mise à l’échelle bilinéaire | — | Le cas le plus coûteux (caméra mobile) n’a pas de mode dégradé |
| Bloom : 13 passes, la chaîne anamorphique est calculée même désactivée | 4 passes inutiles par image | Coût fixe superflu |
| WebGPU : chemin expérimental, aucune optimisation ci-dessus | — | Parité à porter |

### Écarts au look Interstellar (inspection des captures)

- **Disque surexposé et plat** : à l’exposition par défaut, la partie centrale
  sature en crème uniforme ; le bruit du disque devient invisible.
- **Texture « galaxie »** : bras spiraux `sin(2φ + 6,4 ln r)` en rotation rigide.
  Le disque du film montre des filaments fins, concentriques, cisaillés par
  la rotation différentielle (képlérienne : l’intérieur tourne plus vite).
- **Détail supprimé de près** (`n = mix(n, 1.05, close*0.45)` et LOD Kerr) : en
  plan rapproché, le disque devient lisse, à l’inverse du film.
- **Doppler actif par défaut** : le film a volontairement retiré le beaming et
  le décalage de couleur pour le public (article DNGR, §4.1.2). Le preset
  « Gargantua » le laisse actif, d’où une forte asymétrie gauche/droite.
- **Tone mapping** : approximation ACES de Narkowicz qui vire au jaune-blanc
  saturé ; pas de désaturation douce des hautes lumières.
- **Ciel** : traînées en arcs concentriques autour du trou noir ; étoiles
  adoucies par le LOD près de l’orbite des photons.
- **Épaisseur** : tranche grise d’épaisseur constante ; le film montre un
  bord externe plus doux et diffus.

### Code

- `index.html` : 4 900 lignes (CSS, HTML, JS, GLSL et WGSL embarqués). Les
  sources de shaders sont bien séparées dans `shaders/` ; le JS ne l’est pas.
- Deux scènes de 930 lignes (GLSL/WGSL) à maintenir en parallèle ; `check.js`
  ne compare que les noms de fonctions.
- `frame()` (230 lignes) mélange caméras, HUD, exposition et rendu.
- Les tests navigateur dépendent d’un Playwright situé dans un runtime local
  (`NODE_PATH` de Codex), sans dépendance déclarée ; aucune CI.

## 2. Liste priorisée des améliorations

Rendement : bénéfice attendu / effort. ✅ = livré dans cette session.

| ID | Amélioration | Chantier | Effort | Rendement |
| --- | --- | --- | --- | --- |
| F0 ✅ | Cache géodésique WebGL2, image figée, images inutiles sautées | Fluidité | L | Très élevé |
| F1 | Port WGSL/WebGPU du cache géodésique | Fluidité | M | Élevé |
| F2 | Démarrage sans gel : Worker + cache IndexedDB, première image immédiate | Fluidité | M | Très élevé |
| F3 | Pilote de qualité au temps GPU (requêtes timer), calibrage initial | Fluidité | M | Très élevé |
| F4 | Résolution réduite en mouvement + mise à l’échelle nette | Fluidité | M | Élevé |
| F5 | Bloom allégé (passes inutiles, dual-filter) | Fluidité | S | Moyen |
| F6 | Cache « petite mémoire » (2 traversées, 48 o/px) et plafond mémoire | Fluidité | S | Moyen |
| F7 | Anticrénelage progressif en mode cache | Fluidité | M | Moyen |
| I1 | Disque filamentaire cisaillé (rotation képlérienne, flow-noise) | Look | M | Très élevé |
| I2 | Tone mapping filmique + exposition par défaut recalée | Look | S | Très élevé |
| I3 | Preset « Interstellar » fidèle (Doppler visuel coupé, cadrage) | Look | S | Élevé |
| I4 | Épaisseur et bords doux du disque | Look | M | Moyen |
| I5 | Étoiles nettes, suppression des arcs, ciel 2048 si possible | Look | M | Élevé |
| I6 | Tour cinématique v2 (plans du film, easing) | Look | S | Moyen |
| U1 | Menu en deux niveaux (Essentiel/Avancé) et HUD performance | UX | S | Élevé |
| Q1 | Playwright en devDependency épinglée, script `test:cache` | Code | S | Élevé |
| Q2 | Extraire caméras et état de rendu de `frame()` | Code | M | Moyen |
| Q3 | CI minimale (= X4) | Code | M | Moyen |

Synergie clé : avec F0, la texture du disque n’est plus évaluée qu’au
ré-ombrage (quelques échantillons par pixel au lieu de centaines de pas
d’intégration). **I1 et I4 peuvent donc s’offrir un bruit bien plus riche
sans coût sensible au repos.** Le chemin direct (caméra mobile) paie toujours
la texture : I1 doit rester raisonnable en mouvement (LOD par cône de rayon).

## 3. Roadmap détaillée

Ordre recommandé : **F1 → F2 → I2 → I3 → I1 → F3 → F4 → F5 → I5 → I4 → U1 → F6/F7 → I6**,
avec Q1 dès le début. F1 avant tout autre changement de shader de scène :
chaque modification de `diskAt` doit ensuite être portée dans les deux API.

### F0 — Cache géodésique (✅ livré, WebGL2)

Principe : les géodésiques dépendent de la caméra, pas du temps du disque.
Caméra au repos et disque animé : un tracé enregistre par pixel jusqu’à trois
traversées du disque et la radiance terminale (ciel, anneau, assombrissement
du limbe) ; chaque image ne fait plus qu’un ré-ombrage du disque animé.

- Variantes de `shaders/glsl/scene.glsl` par `#define` injecté après `#version` :
  `RAY_CACHE_TRACE` (sorties MRT `uvec4` ×4) et `RAY_CACHE_SHADE`.
- Une traversée = couche avant + couche arrière, chacune échantillonnée là où
  le tracé direct l’échantillonne (le pas coupe la traversée au plan et le
  fondu Cinéma change de part et d’autre). Au-delà de la 3ᵉ traversée, la
  profondeur s’ajoute à la dernière couche arrière.
- Format : 4 cibles `RGBA32UI` = 64 o/px (unorm16 pour x, z ; demi-flottants
  pour g, profondeurs, poids, radiance). Aucune extension float requise.
- `diskAt` = `diskG` (facteur de fréquence) + `diskAtG` (émission) ; le chemin
  direct reste identique au bit près à la référence.
- Image figée : après 257 échantillons en pause ou à vitesse nulle, la scène,
  l’historique et le bloom sont réutilisés ; en pause, aucune image n’est
  dessinée tant que l’exposition et les effets ne changent pas.
- Désactivable : `?cache=0` ou `settings.rayCache=false`. Désactivé avec jets
  ou faisceaux 2×2, et en WebGPU jusqu’à F1.

Mesures et limites : [preuve F0](../validation/F0.md).

### F1 — Port WGSL du cache (Codex)

Contrat : mêmes données et mêmes résultats que F0 sur WebGPU ; voir le cahier
des charges archivé [HANDOFF_CODEX-2026-10-13](HANDOFF_CODEX-2026-10-13.md) §F1. Critère : `API=webgpu` du test cache avec
les mêmes seuils ; parité inter-API RMSE < 2 sur les vues ré-ombrées.

### F2 — Démarrage sans gel (Codex)

1. Déplacer `buildSchwarzschildTables` et `bakeSky` dans un Worker créé depuis
   un Blob (la distribution reste deux fichiers). Transférer les buffers.
2. Première image immédiate : le shader a déjà un repli numérique sans table
   (`uTable = 0`) et un ciel noir ; masquer « Chargement… » dès la première
   image ; brancher tables et ciel à leur arrivée (`setTables`, `setSky`
   invalident déjà le cache).
3. Mettre en cache tables et ciel dans IndexedDB, clé = hash du code de
   génération + résolution du ciel ; repli silencieux si indisponible.
4. Critère : sur CPU bridé ×6 (DevTools), aucune tâche longue > 200 ms après
   l’ouverture ; première image < 1,5 s ; images identiques au mode actuel une
   fois les tables chargées (`test:table` inchangé).

### F3 — Pilote de qualité au temps GPU (Codex)

- Mesurer le temps GPU par image : `EXT_disjoint_timer_query_webgl2` (requête
  lue 2–3 images plus tard), `timestamp-query` en WebGPU ; sinon, temps entre
  images hors VSync estimé par médiane glissante.
- Régulateur : budget cible 14 ms (60 Hz) ou 28 ms si l’écran ne suit pas ;
  échelle continue `scale ∈ [0,35 ; 1]` avec hystérésis (±10 %) et pas maximum
  d’un redimensionnement toutes les 2 s ; pas géodésiques en second levier.
- Deux budgets séparés : **mouvement** (F4) et **repos** (cache F0 : le coût
  du tracé unique peut dépasser le budget sans saccade, il est amorti).
- Calibrage au premier lancement pendant l’intro (≈ 1 s), mémorisé par GPU
  (`UNMASKED_RENDERER`) dans le stockage local.
- Critère : sur iGPU ou GPU bridé, ≥ 30 i/s en mouvement en qualité Auto ;
  aucune oscillation de taille sur 60 s de repos.

### F4 — Résolution de mouvement (Codex)

- Pendant le mouvement, tracer à `motionScale` (défaut 0,6 de l’échelle de
  repos, piloté par F3) dans une cible dédiée ; remonter à l’échelle de repos
  par un filtre Catmull-Rom (9 lectures) + léger accent, dans la passe
  d’accumulation existante.
- À l’arrêt : un tracé du cache à pleine échelle (F0) ; transition par
  l’historique existant (45 ms) pour éviter un saut.
- Critère : coût du tracé en mouvement réduit d’environ `motionScale²` ;
  capture au repos identique à aujourd’hui.

### F5 — Bloom allégé (Codex)

- Ne pas calculer `anamA/anamB` si `state.ana` est faux (4 passes).
- Remplacer les deux chaînes gaussiennes par un dual-filter (Kawase) à
  3 niveaux descendants + 3 montants, en conservant les rayons normalisés à
  la hauteur (règle V1). Gel de l’apparence : RMSE < 2 sur les 7 vues de
  `test:v1-render`, réglage `bloom` recalibré si nécessaire.

### F6 — Cache petite mémoire (Codex)

- Variante 2 traversées dans 3 cibles (48 o/px) choisie pour les préréglages
  Basse/Auto-faible, ou si `scene.w × scene.h × 64 o` dépasse 48 Mo.
- Libérer les cibles du cache après 10 s de mouvement continu.

### F7 — Anticrénelage progressif en mode cache (Codex, optionnel)

Reconstruire le cache avec le décalage de Halton suivant toutes les N images
quand le budget le permet, et accumuler le résultat ré-ombré dans un historique
dédié au même temps de disque. Critère : bords de l’anneau photonique au repos
équivalents à 8 échantillons du mode pause, pour un coût moyen < 15 % du tracé.

### I1 — Disque filamentaire cisaillé (Codex, après F1)

Remplacer `diskNoise` (dans les deux API) :

- Coordonnées : `u = ln R` (radial), `φ` azimutal. Vitesse angulaire
  képlérienne `Ω(R) = 1/(R^{3/2}/√M + a)` (déjà calculée dans `diskG`).
- Le cisaillement enroule la texture à l’infini : utiliser deux phases
  décalées d’une demi-période `P` (≈ 6 s × vitesse), `φ_k = φ − Ω(R)·((t + kP/2) mod P)`,
  mélangées par un poids triangulaire (technique flow-noise).
- Bruit anisotrope : fbm 4–5 octaves étirées d’un facteur 8–14 le long de φ
  (filaments concentriques fins), modulé par un bruit lent de « couloirs »
  sombres ; pas de bras spiraux.
- LOD : atténuer les octaves fines selon `coneWidth()` × distance au point
  (anticrénelage) au lieu d’aplatir en plan rapproché ; supprimer `n = mix(n,
  1.05, close*0.45)`.
- Critère : captures Kerr loin/près/rasante au repos, inspectées ; temps GPU
  du chemin direct en mouvement ≤ +10 % ; `test:gpu` (cas disque) à ajuster
  seulement pour la partie texture, flux et transfert inchangés.

### I2 — Tone mapping filmique (Codex)

- Remplacer `aces()` par une courbe type AgX (ou Hable) avec désaturation des
  hautes lumières, appliquée identiquement en GLSL/WGSL ; garder SDR/HDR/PQ.
- Recaler l’exposition par défaut pour que le cœur du disque ne sature pas
  (cible : `whiteFraction` < 0,2 % sur `schwarzschild-far` et `kerr-far` à
  l’exposition par défaut) ; conserver la sémantique de `expo` dans les liens.
- Critère : `test:render` adapté (les seuils de clipping restent des garde-fous),
  captures avant/après jointes.

### I3 — Preset « Interstellar » (Codex)

Bouton/preset et lien : Kerr a★ = 0,6, Cinéma, `doppler` visuel coupé (le
décalage gravitationnel peut rester, ou tout `uPhys.y = 0` selon rendu),
FOV 46, tangage 0,06, distance 17,5, exposition et grain recalés, effets
optiques sobres. L’option Doppler reste disponible dans le menu.

### I4 — Épaisseur et bords doux (Codex)

Profil vertical gaussien de la dalle (échelle de hauteur croissante avec R,
`h/R ≈ 0,01–0,03`), bord externe adouci, transmission de l’intérieur du disque
plus opaque. Conserver le transfert gris R1 en style Physique. Compatible
cache : seuls `diskAtG` et les poids des couches changent ; si l’épaisseur
dépend du temps, l’exclure de `rcRecord`.

### I5 — Étoiles nettes (Codex)

- Diagnostiquer les arcs concentriques : LOD `backgroundFoot`/`skyFoot` près
  de `rph`, mips du ciel, historique 45 ms. Corriger la cause, pas le symptôme.
- Ciel 2048 par défaut si `MAX_TEXTURE_SIZE` et la mémoire le permettent.
- Étoiles brillantes : conserver l’énergie dans les mips (pas d’étalement
  qui les éteint), éventuellement sprites analytiques pour les ~500 plus
  brillantes.

### I6 — Tour cinématique v2 (Codex)

Trois ou quatre plans enchaînés (vue rasante type affiche, montée en tangage,
approche lente, travelling latéral), easing en S, sans à-coup au bouclage ;
la pause conserve son comportement V1.

### U1 — Menu à deux niveaux et HUD performance (Codex)

« Essentiel » : presets (Interstellar, Physique, Performance), pause, exposition,
qualité. « Avancé » : le reste. HUD optionnel : temps GPU, échelle, état du
cache (construit/ré-ombré), mémoire du cache.

### Q1–Q3 — Code (Codex)

- Q1 : `playwright` en `devDependencies` épinglée ; `npm run test:cache` ;
  documenter `CHROMIUM_PATH`/`GPU_ARGS` sans chemin Codex codé en dur.
- Q2 : extraire de `frame()` les contrôleurs de caméra (`orbit`, `free`,
  `geodesic`, `cinematic`) et la construction de l’état de rendu ; tests dans
  `test-temporal.js`. Aucun changement de rendu (captures identiques).
- Q3 : CI minimale (X4) : `npm test`, `npm run check`, `npm run lint` sur Linux.

## 4. Chantier W — WebGPU seul (décision du 15 octobre 2026)

Décision : tout le développement futur se fait en **WebGPU uniquement**. La V1
(WebGL2, commit `2d7f1f7`) est conservée **figée, sans maintenance**, comme page
de secours pour les navigateurs sans WebGPU. Raisons : un seul moteur et un seul
langage de shader ; accès aux requêtes de temps GPU, aux shaders de calcul, aux
buffers de stockage et aux subgroups. Risque accepté : les machines sans WebGPU
n’ont que la V1.

Mesure du 15 octobre (GTX 1070, Chromium 152, WebGPU matériel, adaptateur
`nvidia/pascal`, non repli) : Kerr qualité moyenne, tracé direct 27 i/s, cache
60 i/s (plafond VSync). Le harnais Playwright obtient le même adaptateur en
mode sans fenêtre avec
`GPU_ARGS='--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan'`.

| ID | Livrable | Contenu |
| --- | --- | --- |
| W0 | Tests sur WebGPU matériel | `GPU_ARGS` Vulkan par défaut dans la doc et les harnais ; suite WebGPU rejouée sur matériel ; M3 fermé |
| W1 | WebGPU par défaut, secours V1 | `legacy/` = V1 figée ; détection WebGPU et repli automatique vers `legacy/` avec la vue ; écran de reprise mis à jour |
| W2 | Retrait de WebGL2 | Suppression du moteur WebGL2, des shaders GLSL, des branches WebGL2 des outils et tests ; documentation |
| W3 | Exploiter WebGPU | Cache en buffer de stockage + calcul (F8, F7 révisé), pilote F3 sur `timestamp-query` |

Effets sur les lots ouverts : I1 et F5 sont repris en WGSL seul après W2 ;
les tests de parité inter-API disparaissent. F8 (cache réutilisé en rotation de
lacet, idée de l’exemple vgpu « optimized-black-hole ») et F7 révisé
(suréchantillonnage des seuls pixels de bord) se font directement en WebGPU.

### F8 — Cache réutilisé en rotation (WebGPU)

Kerr et Schwarzschild sont axisymétriques autour de l’axe de spin `+Y` : une
caméra orbitale qui ne change que de lacet tourne toutes les géodésiques d’un
même angle. Le cache peut donc être ré-ombré avec les points d’impact tournés
de `−Δlacet`, sans nouveau tracé, si la radiance terminale n’est plus stockée
mais remplacée par la direction de sortie (octaédrique) et les termes
scalaires (anneau, limbe, empreinte du ciel), le ciel étant lu au ré-ombrage.
Clé d’invalidation sans le lacet ; inclinaison, distance, FOV, spin, style
inchangés. Gain visé : glisser horizontalement, inertie et lacet du tour à
coût de ré-ombrage. Critère : image ré-ombrée après rotation vs tracé direct
au même lacet, mêmes seuils que F0.

## 5. Ce qui reste hors périmètre

Pas de réécriture en framework, pas de GRMHD. La reprojection temporelle
générale (X2) et un autre chemin de calcul Kerr (X1) restent des expériences ;
F4 et F7 couvrent l’essentiel du besoin de fluidité sans elles.
