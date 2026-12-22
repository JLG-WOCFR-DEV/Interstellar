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
| MA7 (en partie) | Deux échelles : vues proches 1,3 à 2 fois plus rapides ; gaz crémeux, rendu de film et HDR |

## À faire, dans l'ordre

| ID | Livrable | Effort | Dépendances | Rendement |
| --- | --- | --- | --- | --- |
| [MA7](#ma7) | Finir les 60 i/s sans baisse de résolution | M | — | Élevé |
| [MA8](#ma8) | Gaz qui s'éclaire et se porte ombre | M | MA7 | Très élevé |
| [MA9](#ma9) | Planète de glace | L | MA7 | Très élevé |
| [MA10](#ma10) | Vaisseau à l'échelle | M | — | Très élevé |
| [MA11](#ma11) | Vague qui déferle, embruns | M | MA7 | Élevé |
| [MA12](#ma12) | Plongée jusqu'à l'horizon, dans la matière | L | MA8 | Élevé |
| [MA13](#ma13) | Éruptions du disque | M | MA8 | Élevé |
| [MA14](#ma14) | Volume en Schwarzschild | S–M | MA7 | Moyen |
| [MA15](#ma15) | Anneau photonique sans pointillés | S–M | — | Élevé |
| [MA16](#ma16) | Film hors ligne en 4K | M | — | Moyen |

### MA7

**60 i/s dans le gaz et au ras de l'eau.** Fait en partie : le point 2 est
livré (`fsHalf`, `fsFill`), les vues proches passent de 23–47 ms à 15–30 ms à
1280 × 720. La cible n'est tenue qu'au bord, en fin de survol et sur le globe entier ; ailleurs, le
pilote de qualité baisse encore la résolution en mouvement.

Reste : la demi-passe coûte 12 à 14 ms à elle seule. Pistes : point 1, ou une
troisième passe au quart pour les bancs lisses, sans perdre l'anneau fin.

1. Séparer la géodésique (≈ 12 ms, lisse, presque la même d'une image à
   l'autre) de l'ombrage du gaz. Ranger les positions du rayon dans le gaz,
   comme le cache le fait déjà pour la nappe, puis ne marcher que dans le gaz.
2. Tracer les géodésiques à demi-résolution et interpoler les points de lecture,
   sauf là où deux voisins n'ont pas la même issue.
3. Seulement si 1 et 2 ne suffisent pas : reprojection temporelle, avec rejet
   sur la profondeur. F7 et F8 ont échoué sur le cache lointain ; ne pas
   reprendre ces essais tels quels.

*Fini quand* : p95 ≤ 16,6 ms sur les vues gaz, bord, survol et ras des vagues ;
écart moyen avec la référence pleine résolution ≤ 1/255 et pas de traînée
derrière la planète.

### MA8

**Gaz qui s'éclaire et se porte ombre.** Aujourd'hui, l'éclairage vient d'une
simple pente de densité. Cuire une petite grille (R, φ, hauteur) de lumière
reçue du bord interne, mise à jour lentement, et la lire dans la marche. Les
volutes proches du trou passent à contre-jour et des rayons traversent les
trouées.

*Fini quand* : une volute isolée porte une ombre du bon côté dans un test à
géométrie fixée ; surcoût ≤ 2 ms.

### MA9

**Planète de glace.** Une deuxième planète en orbite, grise et blanche, sur le
modèle de l'océan : même pipeline (`planetShade`), même caméra, même lumière du
disque. Falaises et plaques de nuages gelés en volume, sol de glace bleue,
brume dans les creux, neige portée par le vent. Trois plans : arrivée, falaises,
ras de la glace.

*Fini quand* : la destination marche dans les trois éditions, aux mêmes budgets
que l'océan, et l'océan reste identique au bit près.

### MA10

**Vaisseau à l'échelle.** Rien ne dit aujourd'hui que le disque est immense. Un
vaisseau minuscule, en silhouette devant le gaz puis au ras des vagues, donne
l'échelle d'un coup. Dessin original (anneau de modules en rotation, forme
analytique ou SDF), éclairé par le disque et lentillé comme la sonde E6. Il
suit le survol et sert de cible à une caméra de poursuite.

*Fini quand* : une image fixe suffit à lire l'échelle ; coût ≤ 1 ms quand il
est à l'écran, nul sinon.

### MA11

**Vague qui déferle, embruns.** Le front actuel est un mur. Lui donner une lèvre
qui se courbe (déplacement horizontal de la crête), un nuage d'embruns arraché
par le vent, de l'écume qui reste derrière, et une eau peu profonde qui se
retire avant l'arrivée du mur.

*Fini quand* : la vue « Ras des vagues » se lit comme une vague sur une image
fixe comme en mouvement, au budget de MA7.

### MA12

**Plongée jusqu'à l'horizon.** La caméra géodésique traverse déjà la zone, mais
le gaz s'arrête au bord interne. Ajouter la matière qui tombe entre l'ISCO et
l'horizon (vitesses de chute libre, rougissement, densité qui chute), et un
plan « Chute » de 40 s qui passe par le gaz, l'anneau et le noir.

*Fini quand* : le décalage de la matière qui tombe suit la solution analytique
à 1 % près, contrôlé sur CPU.

### MA13

**Éruptions du disque.** Des boucles arrachées au disque, qui s'allument puis se
cisaillent. Reprendre les événements déterministes du Soleil (`sun_events`) :
même temps disque, même image. Touche `E`, comme au Soleil.

### MA14

**Volume en Schwarzschild.** Les plans rapprochés basculent aujourd'hui en Kerr,
seul mode qui possède le gaz. Brancher `volumeStep` sur le tracé direct sans
spin.

*Fini quand* : à spin nul, les deux chemins donnent la même image à 1/255 près.

### MA15

**Anneau photonique sans pointillés.** Le second anneau, plus fin qu'un pixel,
est net à l'arrêt mais apparaît en pointillés en mouvement. Calculer sa couverture à partir de la dérivée de
l'angle d'impact au lieu de l'échantillonner. Vaut aussi en vue large.

### MA16

**Film hors ligne en 4K.** `scene_views` rend déjà des images à temps fixé.
Ajouter un export du survol image par image, avec flou de bougé (16 instants
par image), puis un encodage local.

## Ce qui n'est pas prévu

- Simulation de fluide (MHD) en temps réel : hors de portée d'une GTX 1070 avec
  des géodésiques par pixel.
- Repli WebGL2.
- Images, musiques ou modèles repris du film.
