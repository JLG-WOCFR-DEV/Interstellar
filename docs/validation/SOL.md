# SOL — Soleil

Plan et lots : [SOLEIL](../roadmap/SOLEIL.md). GTX 1070 Pascal, Linux,
WebGPU Vulkan matériel ; Chromium headless-shell (Playwright) pour les
éditions web, sway headless isolé pour l'application gpui.

## SOL0 — Destination, caméra, pipeline

- **Livré.** Quatrième destination « Soleil » dans les trois éditions : carte
  du menu (image provisoire tirée du prototype), mode de caméra `Sun`,
  approche de 7 s de 9 R☉ à 1,45 R☉, limbe en travers de l'image, glisser
  ralenti près de la surface, molette sur l'altitude (1,06 à 12 R☉), HUD
  (distance, altitude, regard, échelle de temps). URL de l'édition JS :
  `?cam=sun&syaw=&spitch=&sdist=`.
- **Rendu.** `shaders/wgsl/sun.wgsl` après `scene.wgsl`, point d'entrée
  `fsSun`, pipeline compilé à la première visite. En JS, une disposition
  explicite garde valide le groupe de liaisons de la scène ; tant que le
  pipeline compile, l'image précédente reste. Contenu volontairement simple :
  centre-bord en trois bandes, deux taches par région active (6 régions en
  littéraux, lois de Joy et de Hale), plages, couronne de Baumbach comprimée en
  Cinéma, ciel HYG atténué, limbe filtré analytiquement.
- **Exclusions.** Au Soleil : ni sonde, ni planète, ni trou de ver, ni écran
  scindé, ni cache de rayons. Demander l'un d'eux ramène au trou noir. En
  quittant le Soleil, la caméra retrouve sa dernière orbite.
- **Écart au plan.** Gain Cinéma 3,0 au lieu de 7,1 : au-delà, l'épaule de
  l'AgX de `final.wgsl` blanchit l'orange (le prototype utilisait un AgX
  différent). En lumière blanche, l'AgX comprime l'assombrissement du bord :
  0,45 du centre à μ = 0,3 s'affiche à 0,86 de sa valeur d'écran. À reprendre
  en SOL5.

| Contrôle | Résultat |
| --- | --- |
| `cargo test -p gargantua-core` | 9/9, dont le tour des 4 destinations |
| `cargo test -p gargantua-wgpu` | 6/6 ; `sun_renders_natively` : naga, limites gpui, centre > bord, bord plus rouge, couronne en Cinéma, même image deux fois, **Gargantua identique à l'octet après la visite** |
| `npm run verify` | ok |
| `npm run test:web` | ok ; menu à 4 cartes sur une ligne à 1440 px, passage par le Soleil sans erreur, Rust et JS, 1440 × 810 et 390 × 844 |
| `npm run verify:gpu` | 8/8 PASS |
| Images par seconde, arrivée | 60 (Rust et JS, 1280 × 720) ; gpui 56–60 (1440 × 810) |

## SOL1 — Photosphère

- **Livré.** Lumière blanche (style Physique) dans `sun.wgsl` :
  - **granules** de 1,5 Mm en diagramme de puissance à poids pulsés (naissance,
    croissance, disparition en 8 à 20 s d'écran), joints doux de largeur
    variable, cœurs arrondis, granules explosifs à centre sombre ;
  - **réseau supergranulaire** à 30 Mm, à 2 % au centre du disque et plus
    marqué vers le bord ;
  - **taches** : pénombre de quelques centaines de filaments radiaux,
    légèrement tordus, à têtes claires côté ombre ; ombre à 2 % avec points
    ombraux rares ; pont de lumière sur certaines taches de tête ; pénombre
    d'un seul côté sur certaines taches de queue ; pores sans pénombre ;
  - **effet Wilson** : l'ombre est lue 600 km plus bas, décalée vers le
    centre du disque ;
  - **facules** en `(1 − μ)²` autour des régions, à partir de μ ≈ 0,8.
- **Anti-crénelage.** Chaque motif (granules, réseau, filaments, points
  ombraux) s'efface vers sa moyenne quand l'empreinte du pixel approche sa
  taille. L'empreinte suit la distance et l'inclinaison. Une descente de 12 à
  1,06 R☉ ne montre pas de moiré.
- **Mesure des temps.** Temps de mur, images enchaînées sans attente, et
  minimum de quatre passes de cinq lots. Une autre session faisait tourner
  des tests GPU en même temps : ces temps sont des majorants.
- **Écarts au plan.**
  - Les cellules cherchent 27 germes et non 8. Avec 8 germes, un germe lourd
    hors du bloc l'emportait et laissait des coutures. Le coût reste dans le
    budget.
  - Le réseau est une crête de bruit, pas un second jeu de cellules :
    celui-ci coûtait autant que les granules pour un motif à 2 %.
  - La pénombre est plus sombre qu'en vrai : 0,56 en moyenne contre environ
    0,75. Avec l'AgX actuel, une pénombre à 0,7 paraissait plus claire que les
    granules autour (à reprendre en SOL5).
  - Le test prévu `tools/test-gpu-sun.js` est remplacé par des tests natifs
    dans `headless.rs`. Ils lisent la luminance avant tone mapping, ce que la
    page web ne permet pas sans modifier la chaîne.

| Contrôle | Résultat |
| --- | --- |
| `sun_photosphere_profile` : profil hors régions ÷ `sunLimb`, μ de 0,2 à 1, trois empreintes, 7 100 points chacune | écart max 0,23 % (seuil 2 %), trois bandes |
| Granulation, contraste rms au centre, résolue / à 0,6 granule / de loin | 14,4 % / 8,7 % / 0,02 % |
| Ombre (cœur des 12 taches, avant tone mapping) | 0,022 à 0,024 du Soleil calme ; à l'écran ≈ 31/255 |
| Pas de NaN à μ = 0 et 10⁻⁴, ni à 1,06 et 12 R☉ | ok ; vérifié en injectant un NaN : les deux tests échouent |
| Photosphère seule, 1280 × 720 (vue − ciel vide, `sun_views` avec `SUN_BENCH`) | gros plan des granules 1,12 ms ; région active 1,37 ; grande tache 1,40 ; groupe de taches 1,44 ; tache près du bord 0,90 ; limbe 0,53 ; disque entier ≈ 0 (budget 1,5) |
| `cargo test -p gargantua-wgpu` | 7/7 (+ `sun_views` ignoré, outil de capture) |
| `npm run verify`, `npm run test:web` | ok ; 60 i/s, Rust et JS identiques, aucune erreur |
