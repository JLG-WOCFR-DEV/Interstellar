# Chantier Matière — être dans l'image, plus devant

Décembre 2026. Jusqu'ici, Gargantua et la planète se regardaient de loin. De
près, le disque devenait une nappe plate et la planète une bille. Le but de ce
chantier : que chaque endroit où la caméra peut aller ait de la matière, comme
dans les plans rapprochés d'*Interstellar*.

Règles du chantier :

- **Un seul module** `scene.wgsl` pour les trois éditions (JS, Rust/WASM, gpui).
- **Pas de triche sur la lumière.** Les rayons restent ceux de Kerr. La matière
  est artistique en Cinéma ; Physique garde sa nappe grise sans volume.
- **La même image au repos et en mouvement.** Un détail qui apparaît quand la
  caméra s'arrête est un défaut.
- **Pas de grain par pixel** pour cacher un échantillonnage trop lâche. Les
  points de lecture suivent la géométrie (hauteur, sphères autour de la
  caméra), jamais le bout d'un pas d'intégration.
- **Budget mesuré** sur GTX 1070 à 1280 × 720, cinq vues au moins, valeurs
  avant et après prises au même moment.

Mesures et preuves : [MATIERE](../validation/MATIERE.md).

## Livré

| ID | Livrable |
| --- | --- |
| MA1 | Gaz en volume dans le disque proche (Kerr, Cinéma) : volutes, trouées, cœurs incandescents, dessus éclairé du côté du trou |
| MA2 | Nappe lointaine lue par « runs » : filaments continus, identiques avec et sans cache de rayons |
| MA3 | Planète océan jusqu'au ras de l'eau : nuages en volume, houle, vagues géantes en relief avec écume |
| MA4 | Plans à choisir (touche `J`, rangée du menu) et survol filmé de 34 s |
| MA5 | Première image en 3,3 s à froid : les pipelines se compilent un par un, les autres scènes en arrière-plan |
| MA6 | Audit : 16 défauts d'état corrigés, tests tirés au hasard sur le moteur |
| MA7 | 60 i/s dans le gaz, au bord, en survol et au ras des vagues : deux échelles, puis nouvel intégrateur de Kerr ; gaz crémeux, rendu de film et HDR |
| MA8 | Gaz qui se porte ombre : les bancs s'ombrent les uns les autres, leurs bords brillent à contre-jour |
| MA9 | Planète de glace : plaques de nuages gelés, canyons, glaciers et neige portée par le vent ; arrivée, falaises, ras de la glace |
| MA10 | Vaisseau à l'échelle : son propre plan, dans le survol et au ras des vagues |
| MA11 | Vague géante qui déferle : lèvre, creux, embruns, écume ; la caméra fuit devant, puis passe par-dessus |
| MA12 | Plongée jusqu'à l'horizon : la matière tombe entre l'ISCO et l'horizon, plan « Chute » de 40 s qui passe par le gaz, l'anneau et le noir |
| MA13 | Éruptions du disque : une boucle de gaz arrachée au disque, qui s'allume, passe devant l'ombre et se cisaille ; plan « Éruption » et touche `E` |
| MA14 | Le gaz sans rotation : volume, chute, éruptions et plans rapprochés en Schwarzschild aussi, et des deux côtés de la comparaison |
| MA15 | Anneau photonique sans pointillés, au repos et en mouvement, sur toutes les vues |
| MA16 | Film hors ligne : survol ou chute en 4K, flou de bougé de 16 instants, HEVC 10 bits ou HDR10, reprise après un arrêt (`npm run film`) |
| MA17 | Air autour du vaisseau : tremblement de chaleur derrière les moteurs, voile de gaz chaud, poussières et étincelles qui filent |
| MA18 | Lumière volumétrique, en option : nuages qui s'éclairent entre eux, cœurs brûlants, vagues d'énergie qui traversent l'anneau |
| MA19 | Cockpit : le trou derrière la verrière, une cabine en relief éclairée par le disque, la tête tourne |
| MA20 | Cockpit d'après le film : pénombre, vitres arrondies cerclées de métal, écrans cyan lisibles, console suspendue, baies d'équipement |
| MA23 | Gaz sans ridules ni pointillés : bancs lus en continu, ligne de lumière lisse autour de l'ombre, éruption sans coupure ([mesures](../validation/MATIERE.md#gaz-sans-ridules-ma23)) |
| MA24 | Décor allégé de 4 ms dans le plan Vaisseau, couture verticale du gaz effacée ([mesures](../validation/MATIERE.md#décor-allégé-sans-couture-ma24)) |

## Ce qui n'est pas prévu

- Simulation de fluide (MHD) en temps réel : hors de portée d'une GTX 1070 avec
  des géodésiques par pixel.
- Repli WebGL2.
- Images, musiques ou modèles repris du film.
