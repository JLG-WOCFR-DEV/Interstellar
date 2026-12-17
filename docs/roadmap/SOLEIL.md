# Soleil — plan d'exécution (SOL0 à SOL8)

Rédigé le 16 décembre 2026 sur `feat/rust-gpui` (`5af39c1`), pour un agent
Opus qui n'a pas suivi la conception. Le plan se suffit à lui-même : les
numéros de ligne valent pour ce commit, les noms de fonctions font foi.

**But.** Une quatrième destination, « Soleil », dans les trois éditions
(Rust/WASM `web/`, native `crates/gargantua-gpui`, JS `index.html`). Vue de
loin, l'image doit se lire comme une photo d'observatoire ; de près, on doit
voir la surface bouillonner et les arches se dresser au-dessus de l'horizon.
60 i/s sur GTX 1070, comme le reste.

![Prototype](soleil/prototype.webp)

*Prototype de faisabilité : disque en style Cinéma puis Physique, limbe,
boucles, région active, taches en lumière blanche. C'est le **plancher** de
qualité, pas la cible.*

## 1. Le prototype, à lire en premier

`docs/roadmap/soleil/prototype.wgsl` contient des recettes qui tournent déjà,
avec leurs constantes. Le porter, ne pas repartir de zéro.

```bash
TMPDIR=$HOME/.cache/claude-pw-tmp BENCH=1 node docs/roadmap/soleil/prototype.js
# images dans artifacts/soleil/ (ignoré par git), sans fenêtre
```

Temps GPU médian à 1280 × 720, GTX 1070, sans le reste de la chaîne. « Sans X »
est l'image rendue en retirant X ; les écarts ne s'additionnent pas exactement.

| Vue | Tout | Sans surface | Sans boucles | Sans protubérances |
| --- | ---: | ---: | ---: | ---: |
| Disque entier, Cinéma | 2,15 ms | 1,76 | 1,31 | 1,31 |
| Limbe, arche au premier plan | 6,28 ms | 5,39 | 5,10 | **2,14** |
| Boucles de profil | 7,04 ms | 5,94 | **3,54** | 4,46 |
| Région active vue de dessus | **11,77 ms** | 7,97 | **1,99** | 11,51 |
| Protubérance en rideau | 1,39 ms | 0,52 | 1,31 | 0,98 |
| Taches et granules, Physique | 0,78 ms | 0,06 | — | — |

Ce que les essais ont tranché, à ne pas refaire :

- **Les boucles et les arches ne se marchent pas.** Le ray marching de bruit le
  long des lignes de champ donnait des pompons flous, et la même vue de dessus
  coûtait 53 ms en tout. Chaque brin est une courbe connue : on calcule la distance du
  rayon à la courbe. C'est net, sans bruit, filtré par la taille du pixel.
- **Les granules tiennent avec 8 germes au lieu de 27**, en pavage de Voronoï
  pondéré dont les poids pulsent : les cellules naissent, gonflent et meurent.
- **Les fibrilles viennent d'un bruit étalé le long du champ magnétique** (7
  prises), pas d'un bruit fractal orienté au hasard.
- **Une boîte englobante ajustée est obligatoire** pour les rideaux ; marcher
  dans toute la coquille coronale est hors budget.

Défauts connus du prototype, à corriger pendant les lots :

1. Brins trop réguliers, « fil de fer », surtout vus par la tranche.
2. Petites hachures près des taches, là où le champ tourne vite : les 7 prises
   ne suivent pas la courbure (SOL2).
3. Pétales de pénombre trop larges, pas de pont de lumière (SOL1).
4. Joints de granules un peu durs, aspect de terre craquelée en gros plan (SOL1).
5. Couronne peu structurée, aspect de fumée (SOL5).
6. Régions codées en dur et évaluées par pixel dans un `switch` (SOL0).
7. Vue de dessus à 11,8 ms, hors budget (SOL3).

## 2. Décisions

**Scène séparée, rayons droits.** Pas de trou noir près du Soleil : la
déviation au limbe vaut 1,75″, invisible. Le Soleil est à l'origine, l'unité
est le rayon solaire (R☉ = 695 700 km ; 1 Mm = 0,0014374). Aucune géodésique,
aucun disque, aucune table. Cela évite d'alourdir `scene.wgsl` et d'ajouter un
troisième objet au partage de `u.probe`.

**Fichier à part, même module.** `shaders/wgsl/sun.wgsl` est concaténé après
`WGSL_SCENE`. Il réutilise `U`, `SKY_BANDS` (610, 550 et 460 nm : les bandes du
prototype sont les mêmes), `hash13`, `pixAng`, `background` et `skyQuadStars`.
Point d'entrée `fsSun`, pipeline compilé à la demande. L'aval ne change pas :
accumulation, bloom, `final.wgsl`.

**Deux regards, avec le réglage de style existant** (`u.flags.z`) :

| | Cinéma (défaut) | Physique |
| --- | --- | --- |
| Ce qu'on voit | Photosphère en feu (granules, taches, plages), boucles, protubérances, couronne | Photosphère en lumière blanche |
| Équivalent réel | Aucun : **image de cinéma assumée**, à la manière des vues composites | Télescope à filtre neutre |
| Couleur | Rampe rouge sombre → orange → or → blanc chaud, vue par le look « Punchy » d'AgX | Corps noir et assombrissement centre-bord |
| Couronne | Comprimée pour être visible, dorée près du disque | Absente : un million de fois plus faible que le disque |

Le HUD le dit : « feu et couronne » ou « Lumière blanche ». *Jusqu'à SOL8,
le Cinéma montrait la chromosphère en Hα (fibrilles, rampe brun-rouge →
crème) : jugé terne, il a été refait après SOL8, voir
[SOL](../validation/SOL.md#après-sol8--soleil-en-feu-et-menu-à-trois-destinations).*
Ne pas peindre la photosphère en jaune en Physique : elle est blanche, un peu
plus chaude au bord.

**Temps.** Une seule échelle : **1 s = 1 min** à vitesse 1 (× 60), affichée dans
le HUD. Les granules vivent 8 à 20 s, les spicules 3 à 7 s, les boucles
évoluent en minutes. La rotation (14,7°/jour) reste imperceptible : c'est juste,
et l'utilisateur tourne autour à la souris. Utiliser `u.res_time_steps.z`
(`disk_time`), qui suit déjà la pause et la vitesse.

**Déterminisme.** Tout vient d'un hachage et du temps, sans état caché : mêmes
réglages, même image. Les tests en dépendent.

## 3. Constantes physiques

| Grandeur | Valeur | Source |
| --- | --- | --- |
| Température effective | 5 772 K | usuelle, déjà dans `black()` |
| Ombre, pénombre | 3 000–4 500 K, pénombre dès ~3 500 km | [Sunspot](https://en.wikipedia.org/wiki/Sunspot) |
| Taille des taches | 16 à 160 000 km, groupes bipolaires | idem |
| Granules | ~1 500 km, 8–20 min | [Granule](https://en.wikipedia.org/wiki/Solar_granule) |
| Supergranules | ~30 Mm, ~24 h | [Supergranulation](https://en.wikipedia.org/wiki/Supergranulation) |
| Spicules | 7 200 ± 2 000 km, 3–7 min, Ø 300–660 km | [arXiv:1207.3956](https://arxiv.org/abs/1207.3956) |
| Protubérances | arcades sur canaux de 50–70 Mm ; longueur record > 800 Mm | [Solar prominence](https://en.wikipedia.org/wiki/Solar_prominence) |
| Rotation | ω = 14,713 − 2,396 sin²φ − 1,787 sin⁴φ (°/jour) | [Solar rotation](https://en.wikipedia.org/wiki/Solar_rotation) |
| Couronne (Baumbach) | 10⁻⁶ · (0,0532 r⁻²·⁵ + 1,425 r⁻⁷ + 2,565 r⁻¹⁷) | [NASA, éq. 5.5](https://science.gsfc.nasa.gov/671/staff/bios/cs/Nelson_Reginald/Chapter5.pdf) |
| Centre-bord à 550 nm | 0,3 + 0,93 μ − 0,23 μ² | [Limb darkening](https://en.wikipedia.org/wiki/Limb_darkening) |

**À savoir.** `limb()` utilise un polynôme de degré 5 en μ dont les coefficients
dépendent de λ (Neckel, 2005). Je les ai notés **de mémoire, sans la source**.
Recoupement : leur somme vaut 1 au centre pour les trois bandes ; à 550 nm et
μ = 0,5, ils donnent 0,711 contre 0,708 par la formule du tableau ; au bord
exact, 0,270 contre 0,300. Suffisant pour l'image. Ne pas écrire « valeurs de
Neckel » dans le README tant que l'article n'a pas été consulté.

## 4. Contraintes du dépôt

Chaque ligne a déjà cassé quelque chose, ou le ferait ici.

- **`tools/check.js`** lit les shaders un par un. Toute fonction de `sun.wgsl`
  doit y être appelée. Ajouter `fsSun` à `['fs', 'rcTraceRay']` (l. 183), sinon
  `skyQuadStars` est refusée. Pas de `smoothstep` à bornes constantes
  inversées, ni accent grave, ni `${` dans le WGSL.
- **`skyQuadStars` dérive en flux uniforme** : l'appeler une seule fois, à la
  fin de `fsSun`, hors de tout `if`. Sur le disque, laisser `gSkyW = 0`.
- **Noms en collision** : `U`, `u` et `PI` existent dans `scene.wgsl`. Préfixer
  tout le reste (`sunCells`, `sunLoops`…) : le module est commun.
- **`layout: 'auto'` (édition JS)** retire les liaisons inutilisées, et
  `createBindGroup` refuse une entrée absente de la disposition. `sceneBG`
  (l. 5563) en fournit 8 ; le Soleil n'en garde que 0, 1, 2, 6 et 7. Filtrer les
  entrées pour ce pipeline. En natif, `scene_bgl` est explicite : rien à faire.
- **`lazyScene` (l. 6057) rend la scène générale en attendant** : on verrait
  Gargantua avec la caméra du Soleil. Garder l'image précédente tant que le
  pipeline manque, et lancer la compilation à l'ouverture du menu.
- **Littéraux** : naga a exigé le suffixe `f` pour un calcul de constantes
  (`renderer.rs:419`). Valider en natif **et** dans Chromium à chaque lot.
- **Bloom** : seuil de 7,4, genou de 3,2, **avant** exposition (`bright.wgsl`).
  Un disque trop brillant en entrée noie tout. Voir SOL5 pour les gains.
- **AgX relève les noirs** : une ombre à 7 % sort en gris moyen. Viser 0,02.
- **Écran scindé** : `compare` n'a pas de sens ici, le forcer à `false`.
- **GPU** : un seul test à la fois. Jamais de fenêtre ; application gpui
  seulement dans un sway isolé, jamais sur le bureau.
- **Ne pas** créer de GitHub Actions, publier, pousser ni toucher au site
  ChatGPT sans demande. Commits en anglais, un par lot validé.

## 5. Lots

Ordre : SOL0 → SOL1 → SOL2 → SOL3 → SOL4 → SOL5 → SOL6 → SOL7 → SOL8.
Pour chaque lot : coder, `npm run embed`, `npm run verify`, capturer les vues de
`vues.json` dans l'application, **regarder les images**, mesurer, commiter.

### SOL0 — Socle : une boule, partout — effort L

Livrer la destination de bout en bout avec un disque assombri au bord, avant
tout détail. Le shader est trivial ; le risque est dans le branchement.

**Cœur** (`crates/gargantua-core`) :

1. `settings.rs:103` : `CameraMode::Sun`. Près de la ligne 396, ajouter
   `sun_visible()` (= `cam == Sun`). Dans
   `clamp_all` (l. 386), le mode Soleil force
   `probe`, `planet`, `worm` et `compare` à `false`.
2. `camera.rs:121` : quatrième `Destination` :
   `{ id: "sun", name: "Soleil", tagline: "Taches, arches et vent de plasma" }`.
3. État `sun_yaw, sun_pitch, sun_dist, sun_vyaw, sun_vpitch, sun_pos`, sur le
   modèle de la planète : `set_mode`, `travel`, `step_glide`, `on_drag`, molette,
   `current_pos`, et les vitesses dans le calcul de `moving` (`step`).
   En quittant le Soleil, ne **pas** appeler `set_from_pos(sun_pos)` : ce sont
   d'autres unités. Revenir à la dernière orbite.
4. Caméra, en R☉ :
   - `SUN_DIST_MIN = 1.06`, `SUN_DIST_MAX = 12.0` ; molette en
     `(dist − 1)·k`, pour ralentir près du sol ;
   - visée : au centre dès `dist ≥ 3`, puis elle monte vers l'horizon. Angle du
     limbe `asin(1/dist)`, décalage `0,85·asin(1/dist)·(1 − smoothstep(1.4, 3.0, dist))` ;
   - arrivée en 7 s depuis `dist = 9` jusqu'à `≈ 1,45`, limbe en travers de
     l'image, une région active et une arche en vue. Repère : la vue `limbe`.
5. `RenderState` : champ `sun: bool`. Mode Soleil : `probe = false`,
   `use_cache = false`, `lensing = false`, `beta = 0`.
6. `update_exposure` : sortie anticipée `settings.expo * SUN_EXPO` (1,8), sans
   la correction de distance au trou noir.
7. `sun_hud()` : distance en R☉ et altitude en km, regard, échelle de temps.

**Rendu** (`crates/gargantua-wgpu`) :

1. `WGSL_SUN`, module `WGSL_SCENE + WGSL_SUN`, pipeline `p_scene_sun` en
   `OnceLock` sur le modèle de `p_scene_schwarzschild_cinema` (l. 1041).
   `make_scene_pipeline` (l. 373) reçoit le nom du point d'entrée.
2. `select_scene_pipeline` (l. 1031) : tester `state.sun` **avant** `compare`.
   `can_cache` (l. 1187) : ajouter `&& !state.sun`.
3. `uniforms.rs` : taille inchangée (176 octets). En mode Soleil, `probe` et
   `disk_spin` sont libres. Convention : `probe = [0, activité, éruption, phase]`.

**Régions actives.** Un `const` WGSL de 6 entrées (latitude, longitude, taille,
inclinaison) ; centre et axes précalculés en littéraux. Latitudes de 8 à 30°,
symétriques, tache de tête plus proche de l'équateur, polarités inversées d'un
hémisphère à l'autre. Au moins une près du limbe dans la vue d'arrivée.

**Éditions.** Suivre tous les points où `planet` apparaît :

- web : `web.rs:390`, `:601`, `destinations()` ; `web/main.js:217-219`, `:287-295`,
  `:413-440` ; `web/index.html:860` ; `web/navigator.css:13` (teinte `255, 196, 90`) ;
- native : `navigator.rs` (`picture`, `tint` ≈ `hsla(0.107, 1.0, 0.68, 1.0)`),
  `main.rs:118-141`, `:245`, `ui.rs:371-377`, `:833` ;
- JS : `index.html:491`, `:4808`, `:4921-4932`, `:5017`, `:5092-5105`, `:5250-5270`,
  `:5284-5345`, `:6023-6090`, `:6344`, `:6384-6403`, `:6528-6597`, `:6999-7077`.
  `makePipe2` (l. 5406) reçoit aussi le point d'entrée ;
- URL : `?cam=sun&syaw=&spitch=&sdist=`. Image provisoire dans
  `assets/destinations/sun.webp` (480 × 300, comme les autres) ;
- `tools/shaders.json` : `WGSL_SUN`.

**Accepté si** : on va et revient dans les trois éditions ; **l'image de
Gargantua est identique au pixel** avant et après un aller-retour ; `verify`,
`test:web` et `cargo test` passent ; démarrage et temps de trame de Gargantua
inchangés.

### SOL1 — Photosphère (Physique) — effort M

Porter `cells`, `spots`, `black` et `limb`. Puis :

- **Granules.** Période 1,5 Mm. Corps lumineux, joints sombres et larges, jamais
  un simple trait. Contraste efficace d'environ 15 % en gros plan. Adoucir les
  joints avec deux échelles de déformation ; quelques gros granules à centre
  sombre qui éclatent. Fondu vers la moyenne quand l'empreinte dépasse
  30 à 100 % d'un granule (`see`) : sinon, moiré.
- **Supergranulation** à 30 Mm, quasi invisible ici (2 %), réutilisée en SOL2.
- **Taches.** Filaments de pénombre fins (une centaine par grande tache), tête
  claire côté ombre, bord externe irrégulier sans pétales coupés. Ponts de
  lumière et points ombraux rares. Pores sans pénombre.
- **Effet Wilson** : déplacer l'ombre d'environ 600 km vers l'intérieur selon
  l'angle de vue, simple décalage des coordonnées. La pénombre côté centre du
  disque s'amincit près du limbe.
- **Facules** : claires près du limbe seulement, `(1 − μ)²`, autour des taches.

**Accepté si** : le profil radial moyen, hors taches et avant tone mapping,
suit `limb()` à 2 % près pour μ de 0,2 à 1 dans les trois bandes ; aucun moiré
en glissant de 12 à 1,06 R☉ ; ombre quasi noire à l'écran ; ≤ 1,5 ms à 720p.

### SOL2 — Chromosphère (Cinéma) — effort M

- Champ horizontal `field()` : deux pôles par région et un champ calme aléatoire.
- **Fibrilles** : bruit étalé le long du champ. Corriger les hachures en suivant
  la courbure (réévaluer la direction aux prises ± 2) **ou** en décalant les
  prises par pixel avec le tramage existant. Comparer, garder le moins cher.
- Calme : mouchetis court et peu contrasté. Les fibrilles longues sont réservées
  aux abords des régions, sinon le disque devient un pelage.
- Réseau supergranulaire, plages claires entre les taches, ombre visible à
  travers. Variation lente à grande échelle : jamais un disque uniforme.
- Petit liseré clair au bord, assombrissement plus doux qu'en lumière blanche.

**Accepté si** : à côté d'une photo Hα d'observatoire, la structure se lit
pareil : fibrilles rayonnantes autour des taches, calme ailleurs ; disque entier
sans fourmillement en rotation lente ; surface ≤ 4 ms en gros plan.

### SOL3 — Boucles coronales — effort L

Méthode de `loops()` : chaque brin est une ligne de dipôle enfoui,
`r = L sin²θ`. On projette 10 segments perpendiculairement au rayon, on garde
le plus proche, puis un pas de Newton sur la vraie courbe. Intensité gaussienne
élargie au pixel, flux conservé.

- **Naturel.** 5 à 10 faisceaux par région, 6 à 12 brins chacun, longueurs et
  éclats très inégaux, sommets flous, quelques brins dominants. Ajouter un
  balancement lent et un cisaillement par faisceau. Un halo large par faisceau
  donne le volume ; le prototype l'a par brin.
- **Deux branches.** Vu par la tranche, un brin passe deux fois devant le
  rayon : garder les deux minimums, sinon une moitié saute en tournant.
- **Profondeur.** Les pieds s'enfoncent dans la surface sans coupure nette ;
  les boucles derrière le limbe sont masquées par la boule.
- **Budget.** La vue de dessus est le pire cas. Dans l'ordre, jusqu'au budget :
  1. 48 brins au lieu de 72 (≈ 5,8 ms au lieu de 9,8, mesurés sur deux
     versions du prototype) ;
  2. test de la sphère du faisceau avant celui de ses brins ;
  3. points des courbes calculés côté CPU une fois par image et lus dans une
     petite texture : plus de sinus ni de hachage par pixel ;
  4. boucles en demi-résolution, composées avant le bloom.

**Accepté si** : aucun brin ne clignote ni ne saute en tournant d'un tour
complet ; on ne peut pas compter les segments ; ≤ 4 ms à 720p dans la vue
`region`.

### SOL4 — Protubérances, filaments, spicules — effort L

- **Arche** (`rope`) : 64 brins torsadés autour d'un axe arqué, opacité
  cumulée. Brun-rouge quand c'est fin, orange clair quand c'est épais. Rendre
  l'axe irrégulier, laisser retomber quelques brins. Réduire le coût de moitié
  (4,1 ms au limbe) avec une boîte englobante au lieu d'une sphère.
- **Rideau** (`hedge`) : 20 pas dans sa boîte, nappe ondulée, stries verticales,
  arcades à la base. Aucun bord de boîte visible, sous aucun angle.
- **Filament** : le même objet, sombre devant le disque, clair au-delà du
  limbe. La transition doit être continue pendant la rotation : c'est l'un des
  plus beaux effets à peu de frais.
- **Spicules** : tapis de jets au bord, 5 profondeurs, hauteur 5 à 10 Mm. Sous
  une dizaine de pixels de haut, se fondre en un simple liseré.
- 2 arches, 2 rideaux, 1 long filament, placés le long des lignes où la
  polarité s'inverse, entre les régions.

**Accepté si** : les trois vues `limbe`, `rideau` et `disque` tiennent sans bord
artificiel ; protubérances ≤ 3 ms à 720p.

### SOL5 — Couronne, exposition, éblouissement — effort M

- **Profil** : Baumbach, élevé à une puissance d'environ 0,6 en Cinéma. Jets en
  casque au-dessus des filaments, plumes polaires fines, trous coronaux sombres.
  Structure portée par la direction **et** le rayon, pour sortir du « halo de
  fumée ».
- **Gains.** Avec l'exposition 0,0625 × 1,8, partir d'un gain de 7,1 en Cinéma
  et de 2,2 en Physique. Le disque moyen reste juste sous le seuil du bloom ;
  plages, boucles et éruptions le dépassent.
- **Ciel réel** derrière : `background(dir, skyGain, 1e3, T, 1.0)` hors du
  disque, atténué par la couronne. En Physique, étoiles presque éteintes, comme
  une vraie pose ; en Cinéma, discrètes.
- Le réglage d'exposition de l'utilisateur reste multiplicatif. Vérifier ACES,
  Reinhard, HDR et le réglage EHT : aucun ne doit virer au blanc plat.

**Accepté si** : moins de 1 % de pixels saturés dans la vue `disque` ; les
fibrilles restent lisibles bloom actif ; passage Soleil ↔ Gargantua sans flash.

### SOL6 — Éruptions et vie — effort M

- **Éruption** déterministe : un créneau toutes les 60 à 90 s, région et énergie
  tirées par hachage du numéro de créneau. Montée en 1 à 2 s, deux rubans
  clairs qui s'écartent de part et d'autre de la ligne d'inversion, arcade de
  boucles qui s'illumine puis refroidit en 20 s. Le bloom fait le reste.
- **Pluie coronale** : perles claires qui descendent le long des brins, plus
  vite vers le pied.
- **Jaillissement** rare : une arche se détache et s'élève.
- `prefers-reduced-motion` : pas d'éclair, variation lente d'intensité. Garder
  toute hausse de luminosité globale progressive, sans clignotement.
- Touche et bouton « Éruption » pour la déclencher, dans les trois éditions.

**Accepté si** : même temps, même image ; pause et vitesse respectées ; surcoût
≤ 0,5 ms hors éruption.

### SOL7 — Fluidité — effort M

Cible : **scène ≤ 8 ms** à la résolution interne par défaut (échelle 0,70) pour
1440 × 810, soit 60 i/s avec le reste de la chaîne, dans toutes les vues.

- Mesurer avec le chronomètre GPU de l'application (`createGpuFrameTimer`), pas
  seulement avec le prototype.
- `u.res_time_steps.w` porte déjà la qualité : en dériver le nombre de brins,
  d'octaves et de pas. Vérifier que le pilote descend puis remonte.
- **Accumulation** : le Soleil change toujours un peu. Contrôler qu'elle lisse
  le tramage sans laisser de traînée sur les granules ; au besoin, plafonner
  `history_weight` en mode Soleil.
- Couper la branche entière par vue : pas de boucles en Physique, pas de
  spicules sur le disque, pas de rideau hors de sa boîte.

**Accepté si** : tableau avant/après dans `docs/validation/SOL.md` pour les
7 vues, en repos et en mouvement ; aucune vue sous 60 i/s sur GTX 1070.

### SOL8 — Finitions et preuves — effort S

- Vraie image du menu, tirée de l'application, 480 × 300, ≤ 25 Ko.
- Options : activité (minimum ↔ maximum solaire : nombre de régions et de
  taches), boucles, couronne. Trois réglages, pas plus.
- `README.md`, `docs/validation/SOL.md`, tableau de `ROADMAP.md`.
- Captures de référence dans les trois éditions, mêmes vues, côte à côte.
- Proposer ensuite le commit final, la poussée et la mise à jour de l'artefact ;
  ne rien publier sans accord.

### Plus tard, sur demande

- **Éclipse** : une lune noire s'aligne. Anneau de diamant, grains de Baily,
  couronne réelle non comprimée en Physique. Fort effet, shader court.
- Longueurs d'onde SDO (171, 193, 304 Å), chacune avec sa palette.
- Éjection de masse coronale ; Terre à l'échelle comme repère de taille.

## 6. Tests

| Test | Ce qu'il prouve |
| --- | --- |
| `gargantua-core` : destinations, `travel`, exclusivité, retour à l'orbite | Le Soleil ne laisse aucun réglage derrière lui |
| `headless.rs` : `sun_renders_natively` (modèle : `planet_renders_natively`) | naga accepte le shader ; centre plus clair que le bord, bord plus rouge ; coin noir en Physique ; lumière hors du limbe en Cinéma |
| `headless.rs` : `sun_photosphere_profile` (calcul sur GPU, avant tone mapping), et les rendus à 1,06 et 12 R☉ de `sun_renders_natively` | Profil centre-bord à 2 % ; même temps = même image ; pas de NaN à 1,06 ni à 12 R☉. Remplace le `tools/test-gpu-sun.js` prévu (SOL1) |
| `tools/test-navigator.js` : 4 cartes | Menu, clavier et mobile à 390 × 844 |
| `test-web-wasm.js` : passage par le Soleil | Aucune erreur WebGPU, retour à Gargantua |
| Image de Gargantua avant/après, au bit près | Aucune régression |

Ne jamais assouplir un seuil existant pour faire passer un lot.

## 7. Risques

| Risque | Parade |
| --- | --- |
| Compilation du pipeline : 0,36 s pour le prototype seul, plus avec `scene.wgsl` | La lancer à l'ouverture du menu ; si > 1 s, copier dans `sun.wgsl` les rares fonctions utiles et se passer de `scene.wgsl` |
| Rendu « jeu vidéo » : trop saturé, trop contrasté | Comparer aux photos à chaque lot ; baisser d'abord contraste et saturation |
| Fourmillement du disque entier | Filtrer chaque octave par l'empreinte, jamais après coup |
| Divergence des trois éditions | Un seul `sun.wgsl`, mêmes constantes de caméra, captures comparées |
| Temps de la vue de dessus | Paliers ordonnés de SOL3, à appliquer avant SOL4 |

Aucun code tiers n'est repris. Des shaders publics de Soleil existent, mais
leurs licences n'ont pas été vérifiées : inspiration visuelle seulement.

## 8. Consigne de lancement

```text
Lis docs/roadmap/SOLEIL.md en entier, puis docs/roadmap/soleil/prototype.wgsl.
Exécute les lots dans l'ordre, à partir de SOL0, un commit par lot validé.
À la fin de chaque lot : npm run verify, cargo test, captures regardées, temps
GPU notés dans docs/validation/SOL.md. Arrête-toi si un critère d'acceptation
échoue deux fois et explique pourquoi. Pas de fenêtre visible, un seul test GPU
à la fois, aucune publication.
```
