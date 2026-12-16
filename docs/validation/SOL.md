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
