# Rust, GPUI Fast et Web (WASM/WebGPU)

L’application existe en trois coques autour d’un même moteur Rust :

| Crate | Rôle |
|---|---|
| `crates/gargantua-core` | Physique, caméras, pilote de qualité, tables de Schwarzschild, ciel HYG et atlas d’étoiles. Natif avec Rayon, monothread en `wasm32`. |
| `crates/gargantua-wgpu` | Rendu `wgpu` 30. Compile directement `shaders/wgsl/*.wgsl`, les mêmes sources que `index.html`. |
| `crates/gargantua-gpui` | Application native GPUI Kit / GPUI Fast. Rend sans copie dans la texture partagée de GPUI. |
| `crates/gargantua-web` | Point d’entrée Web : `wasm32-unknown-unknown`, canvas WebGPU, page `web/`. |

`index.html` reste l’application JavaScript de référence. Après toute modification de `shaders/wgsl/`, il faut relancer `node tools/embed-shaders.js`.

## Cache de rayons en buffers `storage`

GPUI Fast ouvre son device partagé avec `wgpu::Limits::downlevel_defaults()`, soit 32 octets de couleur par échantillon. Le cache de rayons à attachements demande 48 octets (Schwarzschild, trois `rgba32uint`) ou 64 octets (Kerr, quatre `rgba32uint`). Il était donc désactivé dans GPUI.

La disposition `storage` garde `q0` dans une seule cible `rgba32uint` (16 octets) et écrit `q1..q3` dans trois buffers `storage` de 16 octets par pixel (`fsStoreCacheTrace`, `fsStoreCacheShade`, groupe 2). Elle demande trois buffers `storage` par étage et trois groupes de liaison, ce que `downlevel_defaults` accorde. En 4K, chaque buffer fait 127 Mio, sous la limite de liaison de 128 Mio.

Choix de la disposition (`CachePreference::Auto`) : compacte pour une petite scène Schwarzschild, complète si le device accepte 64 octets, sinon `storage`. `CachePreference::Storage` force la disposition `storage`.

Mesures sur GeForce GTX 1070, 1280 × 720, Kerr a* = 0,6, `cargo run --release --example bench_native -p gargantua-wgpu` :

| Limites du device | Disposition | Construction du cache | Recomposition |
|---|---|---:|---:|
| 64 octets par échantillon | complète | 13,33 ms | 1,11 ms |
| GPUI Fast (`GPUI_LIMITS=1`) | `storage` | 12,71 ms | 1,10 ms |

Les tests `cargo test --release -p gargantua-wgpu` comparent les deux dispositions en Kerr 0,6, Kerr 0,998 et Schwarzschild : les images sont identiques à l’octet. Le test Web ci-dessous fait la même comparaison dans Chromium.

En Kerr Cinéma, les six couches du cache gardent les « runs » du tracé direct (`rcRuns`) : les morceaux du rayon dans chaque strate de la nappe, réunis deux à deux quand il y en a plus de six. L’image au repos est donc la même qu’en mouvement. Le cache ne sert pas quand la caméra est assez près du disque pour voir le gaz en volume (`near_disk`).

## Ombres du gaz

Les bancs de gaz s’ombrent les uns les autres. Leur motif est porté par l’orbite : dans ses propres coordonnées (tour du disque, logarithme du rayon, hauteur), la lumière qui les traverse ne change presque pas. `bakeGasLight` (`scene.wgsl`) la calcule donc une seule fois, au démarrage, dans un volume de 256 × 128 × 16 texels (`rgba8unorm`, 2 Mo). Les canaux portent les deux couches du gaz, au début puis à la fin de leur vie, pour suivre le cisaillement. `gasAt` y fait une lecture par couche. Ce volume est lié au groupe 0, emplacement 9.

## Vues proches en deux échelles

Près du gaz et de la planète, la scène ne vient pas du cache. Elle est tracée en trois temps (`scene.wgsl`, `draw_scene` dans `renderer.rs`, `drawScene` dans `index.html`) :

1. `fsHalf` trace l’image à demi-résolution. Il écrit la lumière du gaz (`rgba16float`) et, à part, le ciel vu par le rayon : direction, poids, décalage, flou (`rgba32uint`).
2. `fsFill` remplit en pleine résolution chaque pixel dont les neuf rayons voisins s’accordent, et ferme la profondeur. Le ciel est relu à la direction interpolée, donc les étoiles restent nettes.
3. `fs` trace les pixels restants : bords, anneau de photons, horizon de la planète. Le test de profondeur écarte les autres.

`set_two_scales(false)` revient au tracé complet, qui sert de référence. Le banc `scene_views` compare les deux :

```sh
SHOTS=dossier BENCH=1 FRAMES=16 cargo test -p gargantua-wgpu --release scene_views -- --ignored --nocapture
```

`ONE=1` donne la référence, `RING=0` retire l’anneau, `SPIN=…` et `STYLE=physics` changent la scène, `VIEW=a,b` choisit les vues, `SIZE=1280x720` la taille, `FOV=degrés` le champ, `AIM="x,y,z,x,y,z;…"` ajoute des vues (position puis cible).

## Bord de l’ombre

Les images du disque plus fines qu’un pixel ont leur propre passe, après la scène directe ou celle du cache (`draw_ring` dans `renderer.rs`, `ringPass` dans `index.html`). `fsRingTrace` déroule le bord de l’ombre dans une petite texture : une colonne par direction, une ligne par distance à la courbe critique. `fsRing` la pose sur l’image. Quand son pipeline finit de compiler, l’accumulation repart (`late_arrived`), sinon une image fixe garderait ses pointillés.

`set_ring(false)`, ou `shadowRing = false` dans l’édition JS, retire cette passe.

## Vaisseau

`ship.wgsl`, ajouté à la suite de `scene.wgsl` dans un module à part, a son propre pipeline et sa propre passe, après l’anneau (`draw_over` dans `renderer.rs`, `shipPass` dans `index.html`). Rien n’est lancé quand la vue ne le montre pas.

1. `vsShip` cherche les quatre coins du carré qui le couvre : une méthode de Newton trouve le rayon courbé qui passe par son centre. Au-dessus de l’océan, le rayon est suivi dans le repère de la planète, comme dans `planetLocate`.
2. `fsShip` marche dans sa forme (`hullAt`, dont le détail suit la taille d’un pixel), calcule la couverture du bord, l’éclairage, l’ombre propre, les lampes et les flammes, puis le gaz ou la vague qui passe devant.

Sa place vient du CPU : `ship.rs` et les fonctions `ship…` d’`index.html` portent les mêmes trajets (`RenderState::ship`). `set_ship(false)` le retire. Dans `scene_views`, la vue `vaisseau` le montre, `SHIP=lacet,tangage,distance` tourne autour, `SHIP=0` l’enlève.

## Vagues géantes

`planetWaveHit` (`scene.wgsl`) marche vers la vague : `swellAt` dit à quelle distance de la crête se trouve un point, la hauteur de cette crête et combien elle déferle ; `waveBody` donne la coupe de l’eau (dos, creux, lèvre) en hauteurs de crête ; `waveSpray` les embruns. Depuis l’orbite, `planetWave` garde l’ancien front, moins cher.

`sea.rs` et les fonctions `sea…` d’`index.html` refont `swellAt` sur le CPU, avec la même interpolation du bruit que la texture, pour tenir la caméra et le vaisseau hors de l’eau. Toute retouche de `swellAt` ou de `waveBody` doit y passer aussi : `the_core_knows_the_waves` compare le GPU au Rust, `tools/test-physics.js` le Rust au JS.

Dans `scene_views`, la vue `vagues` prend `TIME=secondes`, `SEA=hauteurs de vague,altitude` pour placer la caméra, et `WAIT=secondes` pour vivre la fin de l’attente pas à pas.

## Pellicule surexposée

`Settings::film_burn` (`filmBurn` dans `index.html`) ajoute 2 à `film_of`, que `final.wgsl` lit dans `u.w`. `burntFilm` y remplace alors la courbe de tons, sauf les fausses couleurs : le rouge sature d’abord, puis le vert, et le bleu presque pas. `burntHalo` ajoute la lueur chaude. La lueur pâle et la brume viennent de `veilB` : `bloom-down.wgsl` garde dans l’alpha la clarté du niveau d’avant, donc une seule texture porte les deux largeurs.

Ces niveaux grossiers sont lus par une B-spline cubique (`splined`) : amplifiée, une lecture bilinéaire laisse voir leur grille dans le trou. Une image fixe garde sa scène mais est redessinée une fois si le voile manquait (`held_veil`). `BURN=1` l’allume dans `scene_views`.

## Lumière volumétrique

`Settings::gas_glow` (`gasGlow` dans `index.html`) choisit les pipelines `GLOW_SCENES`, avec la constante `glowScene`. `glow_for` les demande à la première activation, puis cuit la grille `gasGlow` (`bakeGasGlow`). Tant qu’ils ne sont pas prêts, l’image reste celle sans l’option ; `late_arrived` redémarre ensuite l’accumulation. `GLOW=1` l’allume dans `scene_views`.

## Piliers derrière le trou

`Settings::pillars` (`pillars` dans `index.html`) remplace le ciel lié à la scène par une copie où la nébuleuse est dessinée une fois : `PillarSky` dans `nebula.rs`, entrées `fsFace`, `fsShrink`, `fsStarry` et `veilStars` de `nebula.wgsl`. Il y a deux cubes et un atlas, car `skyQuadStars` lit le cube avec étoiles là où la lentille écrase le ciel. La copie est refaite si le ciel change, et rendue quand l’option s’éteint. En attendant ses pipelines, l’image garde le ciel ordinaire. `PILLARS=1` l’allume dans `scene_views`.

## Sortie HDR

En HDR, ce que la courbe de tons écrase sous le blanc repasse au-dessus, jusqu’à environ trois fois la lumière du blanc (`shone` dans `final.wgsl`). La sortie PQ convertit en BT.2020 avec un blanc à 203 nits. En SDR, l’image est bornée à 1 après la saturation et le grain. Le test `near_gas_hdr_and_two_scales` contrôle les deux crêtes sur une cible flottante. Aucun écran HDR n’a servi à juger le résultat.

## Pipelines compilés à la demande

`crates/gargantua-wgpu/src/lazy.rs` : chaque scène (`Scene` dans `renderer.rs`) a son pipeline, compilé à la première demande. Avec `set_background_compile(true)`, les coques Web et gpui compilent sans bloquer et gardent l’image précédente en attendant ; `warm_up()` prépare ensuite les autres scènes une à une. Sans cet appel (tests, `manual=1`), la compilation reste synchrone. `index.html` fait la même chose avec `createRenderPipelineAsync`. Sans cache du pilote, la première image Web arrive en 3,3 s au lieu de 33,5 s.

## Point d’entrée Web

Prérequis :

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # version de Cargo.lock
```

Construction puis service statique de `web/` (le `.wasm` doit être servi en `application/wasm`) :

```sh
npm run build:web        # tools/build-web.sh → web/pkg/
npm run test:web         # Chromium headless, vrai GPU
```

`web/main.js` pilote la boucle `requestAnimationFrame` et transmet les entrées (glisser, molette, raccourcis clavier de l’application native). Des Web Workers (`web/bake-worker.js`) chargent le même module WASM et cuisent en parallèle le ciel, le fond diffus, l’atlas et les tables. Les tables, le travail le plus long, sont réparties en parts entrelacées (jusqu’à quatre, selon `navigator.hardwareConcurrency`) : chaque part calcule les colonnes d’indice congru à son numéro, et l’assemblage redonne les tables natives au bit près (test `interleaved_parts_merge_to_the_full_tables`). Les buffers sont transférés sans copie à la page, puis copiés une fois dans la mémoire WASM. Sans Worker, la cuisson se fait sur le fil principal.

Paramètres d’URL : `cache=storage`, `metric=kerr`, `spin=0.9`, `quality=high`, `raycache=1`, `hud=1`, `manual=1` (pas de boucle rAF, pour les tests). Touches : `h` affiche le HUD, `o` les réglages, `j` le plan suivant.

API exposée par `window.gargantua` : `frame(t)`, `settings()`, `set_settings(json)`, `stats()`, `snapshot()`, `pointer_*`, `wheel`, `key_down`, `key_up`.

Le pilote de qualité reçoit le temps GPU des images, comme dans `index.html` (`crates/gargantua-wgpu/src/timer.rs`). Le device demande `timestamp-query` quand l’adaptateur l’offre. Chaque passe d’une image mesurée écrit alors deux horodatages. Les trois tampons de lecture tournent et ne bloquent jamais le rendu : un tampon encore occupé fait sauter la mesure. L’application native partage le device de GPUI, créé sans cette extension. Elle mesure donc le temps entre la soumission d’une image et l’appel de fin de travail du GPU, déclenché par un fil qui interroge le device sans bloquer. Une attente bloquante garderait le verrou des ressources de wgpu et retarderait la présentation de GPUI. Chaque image porte l’époque du pilote : une mesure prise avant un changement d’échelle est ignorée. Le HUD affiche « GPU » et `stats()` donne `gpuTiming` (`timestamps`, `completion` ou `null`) et `pilotSource` (`gpu` ou `frame`). Sans mesure GPU, l’intervalle entre images reste le repli.

`tools/test-web-wasm.js` vérifie, sur l’adaptateur matériel :

- démarrage WebGPU, cuisson et téléversement des assets, aucune erreur de validation ;
- image attendue (disque éclairé, ombre au-dessus du disque) ;
- cache utilisé en disposition complète et `storage`, images identiques à l’octet sur la même séquence d’images ;
- le glisser de la souris déplace la caméra, et la boucle rAF tourne.

Mesure du 2 décembre 2026 (GTX 1070, 640 × 360, ciel 2048) : module prêt en 50 à 130 ms, assets prêts en **0,52 à 0,54 s** (1,36 s pour l’application JavaScript, mesurée dans `docs/validation/optimisations-webgpu.md`). Le ciel devient le chemin critique (0,45 s), devant le fond diffus (0,25 s), les tables en quatre parts (0,20 s) et l’atlas (0,06 s). Avec les tables dans un seul Worker, les assets étaient prêts en 0,96 s, dont 0,92 s pour les tables.

## Planète de glace

`Settings::ice` (`u.probe.x` = 2,25) met la planète de glace à la place de l’océan ; elle a son pipeline (`iceScene`, `Scene::Ice`), pour que l’océan ne paie rien. `iceMarch` (`scene.wgsl`) cherche le sol (`iceLand`) et les nuages gelés (`iceCloud`), `iceLook` les éclaire. `ice.rs` et les fonctions `ice…` d’`index.html` portent les mêmes formes, pour que caméra et vaisseau volent entre les deux : tout changement de forme se fait aux trois endroits. Dans `scene_views`, les vues `g-…` la montrent.
