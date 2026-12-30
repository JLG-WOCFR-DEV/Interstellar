# MATIERE — MA1 à MA16

Fiches et suite : [MATIERE](../roadmap/MATIERE.md). GTX 1070, Linux, Vulkan ;
Chromium headless-shell pour le web, sway headless isolé pour gpui.
22 décembre 2026.

![Vues rapprochées](matiere.webp)

De gauche à droite : dans le gaz, survol (13 s), au bord, survol (21 s),
arrivée à la planète, descente vers les vagues, mer de nuages, vue large.
Images du moteur Rust, 16 images accumulées, sans retouche. Les quatre
premières sont celles de MA7.

## MA7 — deux échelles et rendu de film

### Coût

Temps GPU à 1280 × 720, une seule passe contre deux échelles, même image, même
moment, pilote de qualité arrêté (`BENCH=1 FRAMES=1`, `ONE=1` pour la passe
unique) :

| Vue | Une passe | Deux échelles | Gain |
| --- | ---: | ---: | ---: |
| Globe entier | 8,6 ms | **5,0 ms** | 1,7 × |
| Au bord | 23,1 ms | **14,9 ms** | 1,6 × |
| Survol, 21 s | 25,4 ms | **15,8 ms** | 1,6 × |
| Survol, 18 s | 26,7 ms | 17,2 ms | 1,6 × |
| Descente vers les vagues | 30,4 ms | 17,3 ms | 1,8 × |
| Survol, 7 s | 35,9 ms | 21,3 ms | 1,7 × |
| Ras des vagues | 44,7 ms | 22,8 ms | 2,0 × |
| Dans le gaz | 39,1 ms | 23,1 ms | 1,7 × |
| Survol, 13 s | 40,3 ms | 23,1 ms | 1,7 × |
| Mer de nuages | 38,5 ms | 24,7 ms | 1,6 × |
| Arrivée à la planète | 40,0 ms | 30,2 ms | 1,3 × |

En gras, les vues sous 16,6 ms. Ce sont les plus petites valeurs de cinq séries
alternées, chaque valeur étant une moyenne de douze images : d'autres programmes
occupaient le GPU. Le p95 a été mesuré plus tard : voir
[60 i/s](#ma7--60-is-dans-le-gaz-et-au-ras-de-leau).

L'objectif de 16,6 ms est atteint au bord, en fin de survol et sur le globe
entier, **pas dans les autres vues**. Le pilote de qualité comble le reste
en baissant la résolution en mouvement ; les applications affichent 40 à 60 i/s
dans le gaz, et environ 30 à l'arrivée à la planète. La suite de MA7, plus bas,
règle ce point pour les vues de la fiche.

### Écart avec la passe unique

Une image, sans accumulation, écart moyen sur 255 :

| Vue | Moyen | 99ᵉ centile |
| --- | ---: | ---: |
| Globe entier | 0,16 | 3 |
| Ras des vagues | 0,58 | 7 |
| Descente vers les vagues | 0,70 | 9 |
| Au bord | 1,07 | 10 |
| Mer de nuages | 1,04 | 11 |
| Dans le gaz | 1,48 | 15 |
| Arrivée à la planète | 1,61 | 20 |
| Survol (7, 13, 18, 21 s) | 1,66 à 2,35 | 15 à 18 |

La cible de 1 sur 255 n'est donc tenue que dans trois vues. Les contrastes de la
fumée l'ont creusé, et la tolérance du remplissage est passée de 0,11 à 0,15 pour
ne pas payer ces contrastes en temps. Le reste vient du filtrage plus doux de la demi-passe, voulu : sans lui, les brins de l'arche se
changent en pointillés.

### Grain

Le pas de marche était décalé au hasard par pixel contre les peignes, ce qui
tissait une trame en mouvement. Il suit maintenant quatre niveaux sur 2 × 2
rayons, que le remplissage moyenne, avec des pas plus courts dans les bancs.
Contre une référence à pas quatre fois plus fins : grain 1,58 → 0,94 et écart
moyen 1,98 → 1,40 au survol (13 s) ; 1,34 → 0,65 et 1,03 → 0,68 en approche.

### Comparaison avec le film

Six images fixes du film, vues au même cadrage côte à côte. Elles servent de
référence et ne sont pas dans le dépôt.

| Couleur moyenne, six images (sRGB) | Film | Rendu |
| --- | --- | --- |
| Tons moyens hauts | 238/193/141 | 246/194/130 |
| Zones brûlées | 243/231/190 | 253/232/191 |

- **Texture** : bancs crémeux, bords adoucis, comme dans le film.
- **Fumée** (`smokeAt`) : en s'éloignant du trou, des bancs entiers passent à
  l'orange, au brun puis presque au noir ; l'arche se défait en fils orange sur
  du noir. Près du trou, le gaz reste blanc. Nos bruns sont plus rouges que
  ceux du film (130/69/37 contre 98/73/51 sur l'image de l'arche).
- **Vue large** (`diskAtG`) : la nappe lointaine suit les mêmes teintes, du blanc
  à l'orange puis au brun, pour passer de loin à près sans saut de couleur.
- **Déformation** : le repli entre le disque et l'arche est là, avec ses
  volutes. L'arche du film monte plus droit et ses brins extérieurs sont plus
  séparés et plus sombres.
- **Lumière** : halo chaud, voile et blancs crème. En HDR, la crête monte entre
  1,3 et 1,9 fois le blanc codé ; en SDR, elle reste à 1.
- **Vitesse : non vérifiée.** La vidéo n'a pas pu être lue, et des images fixes
  n'en disent rien. La matière est ralentie de moitié dans le gaz, au jugé.

### Défauts trouvés en route

- Bornes de `smoothstep` inversées dans deux bruits : résultat non défini en
  WGSL, juste par chance sur ce pilote.
- Le banc des rayons (`trace-runner.js`) donnait au gaz un bruit nul, que la
  nouvelle densité lit comme un trou partout : plus aucun rayon ne touchait de
  matière, et des tests passaient à vide. Il reçoit un bruit moyen.
- La texture de profondeur au repos naissait à la demande ; elle est allouée
  avec les autres.
- `warmUp` lisait les réglages de la page depuis le moteur.
- `J` depuis la vue d'ouverture rejouait la vue large au lieu d'aller dans le
  gaz.


## MA7 — 60 i/s dans le gaz et au ras de l'eau

### Coût

Temps GPU à 1280 × 720, sans vaisseau, pilote de qualité arrêté. « Avant » et
« Après » : somme des passes, médiane. p95 : du premier au dernier horodatage
d'une image, sur 27 images, GPU libre de tout autre programme.

| Vue | Avant | Après | p95 |
| --- | ---: | ---: | ---: |
| Dans le gaz (approche) | 23,1 ms | 14,2 ms | **14,5 ms** |
| Au bord | 14,3 ms | 8,5 ms | **8,8 ms** |
| Survol | 16,1 ms | 11,0 ms | **11,4 ms** |
| Survol, 13 s | 24,0 ms | 16,1 ms | **16,5 ms** |
| Ras des vagues | 24,5 ms | 14,9 ms | **15,4 ms** |
| Du dessus | 12,0 ms | 7,5 ms | **7,7 ms** |
| Rasant | 24,1 ms | 16,6 ms | 17,0 ms |
| Arrivée à la planète | 31,2 ms | 23,0 ms | — |
| Près de la mer | 25 ms | 20,9 ms | — |

La cible de 16,6 ms est tenue dans les quatre vues de la fiche : gaz, bord,
survol et ras des vagues. Elle ne l'est pas en vue rasante (0,4 ms de trop), à
l'arrivée à la planète, près de la mer ni au-dessus des nuages (18 ms) : le
pilote y baisse encore un peu la résolution. Le vaisseau ajoute environ 0,2 ms.

### Ce qui a changé

- **Nouvel intégrateur de Kerr** (`minoRay`, `minoTrial`). L'inverse du rayon et
  la direction suivent chacun une équation simple en temps de Mino, sans
  vitesse dans la force ni pôle singulier. Un pas demande 3 forces courtes au
  lieu de 6 évaluations complètes du flot, et presque aucun n'est rejeté.
- **Pas plus longs** : 0,30 r au lieu de 0,22 r, et 0,15 r au lieu de 0,10 r
  près du trou. Hors du disque, un ou deux pas mènent au ciel. Le gaz est lu sur
  une parabole à la courbure moyenne du pas : partie de la tangente du départ,
  elle amincissait le gaz.
- **Rayons condamnés reconnus plus vite** : `capturedBeforeEmission` lit les
  constantes du rayon au lieu de les recalculer.
- **Dans l'air de la planète**, les nuages et les vagues sont lus avant le trou.
  Les rayons qu'ils arrêtent ne vont pas plus loin.
- **Nappe et gaz** : la fin d'un pas sert de début au suivant. Le reste de
  lumière d'un rayon arrêté par le gaz (moins de 3 %) va à ce gaz ; il était
  perdu, ce qui assombrissait un peu l'image.
- Tolérance du remplissage de la planète : 0,045 → 0,080 (`SPREAD_PLANET`).

### Écart avec la passe unique

Une image, sans accumulation, écart moyen sur 255 : approche 0,75, bord 0,85,
dessus 0,67, ras des vagues 0,54, rasant 0,75, survol 0,82, survol à 13 s 1,06.
La cible de 1 est tenue, sauf à 13 s (1,07 avant : inchangé) et à l'arrivée à la planète, hors
de la liste de la fiche (1,17).

En contrepartie, des pas plus longs éloignent un peu l'image du calcul à pas
très fins. Mesuré avant les deux dernières retouches de la nappe et du gaz, qui
changent l'image de 0,1 en moyenne :

| Écart moyen à l'image convergée | Avant | Après |
| --- | ---: | ---: |
| Bord | 0,52 | 0,93 |
| Du dessus | 1,47 | 1,74 |
| Nappe | 0,13 | 0,25 |
| Rasant | 0,13 | 0,33 |
| Survol | 0,33 | 0,82 |
| Survol, 13 s | 0,24 | 0,49 |

### Essayé et abandonné

- Nuages lus un pas sur deux : 0,5 ms de gagnées sur la mer de nuages, mais des
  rayures sur le plafond vu d'en dessous.
- Arrêt du gaz à 5 % de lumière restante au lieu de 3 % : 0,3 ms, mais
  `test-gpu-kerr` ne peut plus contrôler les rayons inachevés.
- Bruit en huit bits, moins de coupes par rayon, anneau tracé avant la
  demi-passe, tolérance du gaz à 0,20 : aucun gain, ou des tirets en plus.

### Défauts trouvés en route

- Le temps était supposé régulier le long d'un pas : sur un pas long, la planète
  et ses vagues se décalaient. Il suit maintenant une parabole (`segEase`).
- À la fin d'un rayon capturé, la position avait un peu dérivé de la quantité de
  mouvement, énorme à cet endroit : le moment cinétique semblait changer de
  1,5 × 10⁻³. Elle est relue depuis l'état : 4,3 × 10⁻⁵.
- `warmUp` (édition JS) préparait toutes les scènes sauf la principale de Kerr :
  en arrivant de Schwarzschild, les premières images passaient par le pipeline
  général, plus lent, aux derniers bits différents. `test-repeatability` l'a
  signalé ; Kerr se répète maintenant au bit près.

### Contrôles

`npm run verify`, `cargo test` (28 et 17), les 19 tests GPU et navigateur,
compilation des éditions web et gpui : tous passent. Les trois éditions ont été
lancées dans le gaz (60 i/s dans les deux éditions web) et au ras des vagues
(gpui : 26 à 32 i/s, mais un autre programme prenait 20 à 60 % du GPU à chaque
essai ; à refaire au calme).

Seuils des tests inchangés. `trace-instrumentation` suit la nouvelle ligne de
tolérance ; sa variante sans arrêt anticipé garde le test dans le code, sans quoi
le compilateur arrondit la boucle autrement et les derniers bits diffèrent.

## Coût avant MA7

Temps GPU à 1280 × 720, `scene_views` (`BENCH=1 FRAMES=16`), pilote de qualité
arrêté :

| Vue | Temps |
| --- | ---: |
| Vue large, au repos (cache) | 1,0 ms |
| Planète, globe entier | 8 ms |
| Au bord | 27 ms |
| Dans le gaz | 31 ms |
| Survol, trois instants | 31 à 45 ms |
| Mer de nuages | 41 ms |
| Arrivée à la planète | 43 ms |
| Ras des vagues | 47 ms |

**Les vues rapprochées coûtent plus cher qu'avant** : la vue « dans le gaz »
prenait environ 20 ms avec l'ancienne nappe. Le tracé de Kerr seul est passé de
16,7 à 12,5 ms, ce qui n'absorbe pas le volume. Le pilote baisse donc la
résolution en mouvement ; l'application native tient 39 à 61 i/s dans ces plans.
C'est l'objet de MA7.

Première image, cache de shaders du pilote vide : JS 9,5 → 3,3 s ;
Rust/WASM 33,5 → 3,3 s. Les autres scènes se compilent ensuite en arrière-plan
(jusqu'à 25 s pour la variante générale) ; l'image précédente reste affichée si
on y va avant.

## Défauts d'image trouvés et corrigés

| Défaut | Cause | Correction |
| --- | --- | --- |
| Filaments déchirés à l'arrêt | Le cache échantillonnait la nappe autrement que le tracé direct | Mêmes runs dans le cache : écart 5,4 → 0,30 (RMSE sur 255) |
| Plumes, coutures dans la bande avant | Points de lecture liés aux pas d'intégration | Runs bornés au bord du disque et aux strates |
| Trame sur les volutes | Décalage tiré par pixel | Premier échantillon sur des sphères autour de la caméra |
| Briques vues d'en haut | Première sphère plus loin que l'épaisseur du gaz | Échantillons à hauteurs fixes quand le rayon plonge |
| Disque absent sur certains rayons | `break` quand la traversée tombe à mi-pas | `continue` |
| Rayure sur l'océan vu d'orbite | Mur de vague plus fin que le pixel | Relief et écume pondérés par l'empreinte du pixel |

## Défauts d'état corrigés (audit)

1. Image noire après un redimensionnement en pause.
2. Caméra géodésique sous l'horizon après un changement de spin.
3. Caméra de la planète à travers l'horizon, orbite à travers la planète.
4. Anciennes étoiles gardées par le cache de rayons.
5. Ciel et tables non rechargés après une perte du GPU (gpui).
6. Inertie d'une caméra inactive qui empêchait la convergence.
7. Preset « Plongée » qui ne plongeait jamais.
8. Temps propre nul dans l'ergosphère.
9. HDR annoncé mais absent (Rust/WASM). Le canvas passe maintenant en
   `rgba16float` étendu ; rendu non jugé sur un écran HDR.
10. Films qui sautaient au retour d'un onglet caché.
11. Deux cuissons du ciel en concurrence : la plus lente gagnait.
12. Saut de la caméra à deux doigts, pas de pincement (Rust/WASM).
13. Molette en caméra libre qui changeait une distance cachée.
14. Liens partagés et réglages du Soleil perdus (JS).
15. Raccourcis actifs avec Ctrl ou derrière l'aide (Rust/WASM).
16. Glisser en pause : vitesse jamais amortie. Trouvé par les tests au hasard.

## Contrôles

| Contrôle | Résultat |
| --- | --- |
| `npm run verify` | ok |
| `cargo test -p gargantua-core` | 20/20, dont les parcours tirés au hasard |
| `cargo test -p gargantua-wgpu --release` | 12/12 |
| Tests GPU JS (17 scripts), `test-web-wasm`, `test-navigator` | tous ok |
| Référence Kerr | écart maximal 0,00297 rad, limite 0,003 inchangée |
| Style Physique | aucune matière en volume, nappe grise |

Tests adaptés, sans changement de seuil : `test-ray-cache` (une vue proche ne
doit pas construire le cache) ; `test-gpu-kerr` (cible du rayon témoin et place
de la sonde, le gaz proche étant opaque plus tôt) ; `test-webgpu-startup`
(pipelines compilés à la demande).

Pour MA7, seuils inchangés aussi : `test-bloom-render` et le test natif de la
planète coupent le rendu de film (`filmLook`, `set_film_look`), que leur
référence n'a pas ; ce dernier juge aussi le disque sur sa zone la plus chaude,
son bord étant désormais brun ; `trace-instrumentation` suit la nouvelle ligne de densité ;
`check.js` autorise les dérivées dans `sceneLight` et `fsFill`, et vérifie que
seuls `fs` et `fsHalf` appellent `sceneLight`. `near_gas_hdr_and_two_scales`
est nouveau.

## Anneau photonique (MA15)

Au bord de l'ombre, les images du disque s'empilent, chacune environ 23 fois
plus fine que la précédente. Trois défauts s'ajoutaient :

| Défaut | Cause | Correction |
| --- | --- | --- |
| Ligne fine en pointillés, même à l'arrêt | Image plus fine qu'un pixel, un seul rayon par pixel | `fsRingTrace` déroule le bord de l'ombre dans une texture de 512 directions × 15 distances, espacées en logarithme ; `fsRing` la pose sur la scène |
| Bande large qui scintille de près | La marche dans le gaz, réglée pour la première image, rate celles qui sont comprimées | Après avoir contourné le trou près de la courbe critique (`criticalGap`), un rayon lit la nappe filtrée |
| Force irrégulière de l'anneau peint | Rayon minimal relevé au bout des pas d'intégration | Point de retournement calculé à l'intérieur du pas |

Écart d'une seule image à 256 rayons par pixel cumulés en HDR sous le même
filtre, sur les pixels que la passe change (480 × 270, sur 255) :

| Vue | Sans | Avec |
| --- | --- | --- |
| Large | 64,5 | 24,8 |
| De haut | 58,7 | 13,8 |
| Approche | 95,8 | 25,9 |

Coût à 1280 × 720 (GTX 1070, partagée avec d'autres programmes ; meilleure de
deux séries de huit) :

| Vue | Sans | Avec |
| --- | --- | --- |
| Large, avec cache | 0,98 ms | 3,27 ms |
| De haut, avec cache | 2,00 ms | 3,76 ms |
| Au bord | 14,02 ms | 15,02 ms |
| Survol, 13 s | 22,19 ms | 23,80 ms |
| Survol, 21 s | 14,62 ms | 15,86 ms |
| Planète, arrivée | 29,84 ms | 32,10 ms |

Essais écartés : tracer les rayons l'un après l'autre dans chaque pixel (+ 30 à
50 ms : quelques pixels très longs, le reste du GPU attend) ; un rayon par
instance du triangle (+ 6 à 20 ms).

Limites : le bord extérieur de la bande, au-delà de 4 pixels, garde un rayon par
pixel ; les étoiles ponctuelles ne sont pas dessinées sur l'anneau ; la passe
est absente en comparaison et au trou de ver.

Tests : `edge_of_the_shadow_without_dots` est nouveau. `test-bloom-render` coupe
la passe (`shadowRing`), que sa référence n'a pas. `test-bloom-passes` compte
les pipelines par étiquette, l'anneau ayant les siens. Aucun seuil changé.

## Ombres du gaz (MA8)

Avant, un banc de gaz était éclairé d'après sa seule pente : il ne cachait rien
à ce qui se trouvait derrière lui. La fiche prévoyait une petite grille mise à
jour lentement. Elle est cuite une seule fois : le motif du gaz est fixe dans
les coordonnées portées par l'orbite, et le retard de la lumière, différent en
chaque point, ne décale donc pas les ombres.

Pour chaque texel, quatre rayons partent vers le trou, deux vers l'arche du
disque et deux vers son image du dessous (pentes 0,14 et 0,38), en 14 pas.
L'extinction y est plus faible que dans l'image : la lumière diffuse dans le
gaz. À contre-jour, les bords minces brillent et la face tournée vers nous
s'assombrit.

Moyenne et écart type de la moitié basse de l'image, en lumière linéaire :

| Vue | Moyenne avant → après | Écart type avant → après |
| --- | --- | --- |
| Survol à basse hauteur | 0,149 → 0,143 | 0,181 → 0,196 |
| De dessus | 0,211 → 0,164 | 0,235 → 0,203 |
| Survol, 16 s | 0,182 → 0,171 | 0,219 → 0,230 |
| Survol, 18 s | 0,229 → 0,228 | 0,208 → 0,235 |
| Survol, 21 s | 0,308 → 0,289 | 0,228 → 0,238 |

Coût à 1280 × 720 (GTX 1070, partagée ; médiane de six séries, ordre des deux
versions alterné) :

| Vue | Avant | Après |
| --- | --- | --- |
| Approche | 24,29 ms | 25,78 ms |
| Rasante | 24,66 ms | 26,27 ms |
| Survol à basse hauteur | 17,52 ms | 18,80 ms |
| Dans la nappe | 19,70 ms | 20,97 ms |
| De dessus | 12,89 ms | 14,50 ms |
| Au bord | 15,84 ms | 16,91 ms |
| Survol, 13 s | 24,51 ms | 26,10 ms |
| Survol, 16 s | 18,70 ms | 20,05 ms |
| Survol, 21 s | 16,62 ms | 18,12 ms |
| Large, avec cache | 3,66 ms | 3,67 ms |

Soit 1,1 à 1,6 ms de plus dans le gaz, sous les 2 ms de la fiche. La cuisson
prend environ 5 ms au démarrage.

Essais écartés : une brume éclairée entre les bancs (elle délavait les creux
noirs) ; ne pas lire l'ombre dans la fumée épaisse (aucun gain mesurable) ; un
volume deux fois plus petit par côté (aucun gain non plus).

Limites : l'ombre des plus fins détails (troisième octave) vient toujours de la
pente ; la nappe lointaine et l'arche ne portent pas d'ombre ; de dessus,
l'image perd un cinquième de sa lumière ; pas de rayons visibles dans le vide.

Tests : `a_bank_of_gas_casts_its_shadow_outwards` est nouveau : un banc isolé
fait de l'ombre du côté opposé au trou, nulle part ailleurs, et cette ombre se
décale avec le cisaillement. `test-bloom-render` compare deux halos sur une
même scène ; son écart maximal montait de 1,96 à 2,25 pour une limite de 2,
parce que le bord interne est plus clair. Il garde donc, des deux côtés,
l'éclairage égal sous lequel cette limite a été fixée, et retrouve 1,96. Aucun
seuil changé.

## Vaisseau à l'échelle (MA10)

Rien ne disait que le disque est immense. Un vaisseau en anneau de 0,06 Rs de
diamètre traverse maintenant le survol (de 8,5 à 20,5 s, au plus près à
16,5 s), a son propre plan au-dessus du gaz et longe la crête des vagues
géantes. Il reprend l'allure de l'Endurance d'Interstellar : douze modules
(quatre habitats, quatre capsules, quatre blocs de trois moteurs), tunnels et
sas, un rayon vers le moyeu, deux navettes et deux atterrisseurs amarrés. La
forme est calculée dans le shader : aucun modèle ni image du film n'est repris.

Le détail suit la taille d'un pixel : plaques, relief, lattes et hublots de
près ; panneaux creusés à moyenne distance ; panneaux seulement peints au loin.
Chaque niveau s'efface en fondu, et ce qui ne se voit pas n'est pas calculé.

Les matériaux sont physiques (GGX, source large, reflets selon la rugosité) et
réglés sur les images du film : peinture blanche mate et salie, tuiles cousues
des tunnels, tôle galvanisée des atterrisseurs, acier bleu brossé et céramique
des navettes, verre, bols de moteur en métal battu. Taches, stries et grain
viennent du bruit 3D du moteur, lu à la position sur la coque : rien ne s'étire,
et ses niveaux réduits l'empêchent d'être plus fin qu'un pixel.

Il ne passe pas par le traceur : un carré le couvre, posé là où la lumière
courbée l'amène. Il est éclairé par le bord brûlant du disque et par la nappe
sous lui, ou par la lumière et l'air de la planète. Le gaz et les vagues qui
passent devant le cachent.

Coût de sa passe à 1280 × 720 (GTX 1070). Avec et sans vaisseau, l'écart se
perdait dans le bruit du bureau : la passe est donc dessinée 1 fois puis
21 fois par image, et la différence divisée par 20 (médiane de cinq mesures).

| Vue | Passe du vaisseau |
| --- | --- |
| Son plan (0,14 Rs) | 0,94 ms |
| Survol, 16 s | 0,10 ms |
| Ras des vagues | 0,13 ms |
| De près (0,075 Rs), à contre-jour | 2,52 ms |
| Au plus près (0,055 Rs), à contre-jour | 3,37 ms |
| Au plus près, côté éclairé | 3,80 ms |

La limite de 1 ms est tenue dans les trois plans prévus. Elle est dépassée si
l'on s'approche à la molette. Hors de ces vues, aucune passe n'est lancée.

Défauts trouvés en route :

- la sphère de marche coupait le côté lointain de l'anneau : le point de départ,
  interpolé entre les coins, n'était plus le plus proche du centre. Le carré
  interpole maintenant un œil et une direction, exacts entre les coins ;
- au-dessus de l'océan, le vaisseau flottait 12° trop haut : la planète file à
  0,21 c, et la passe tenait compte de l'aberration sans le retard de la
  lumière ;
- la coque laissait passer 5 % de la lumière derrière elle, assez pour voir le
  disque à travers : un rayon qui touche s'arrête maintenant sur une surface
  opaque ;
- l'ombre propre dessinait des veines : elle prenait pour un obstacle la
  distance prudente rendue loin de l'anneau ou du moyeu ;
- à contre-jour, les arêtes plus fines qu'un pixel brillaient en pointillés : le
  reflet rasant du disque y est maintenant retenu.

Tests : `the_ship_stands_where_it_flies` compare la place dessinée à celle que
voit un observateur local, calculée à part ; il échoue si l'on retire le retard
de la lumière (0,50 au lieu de 0,06, en demi-hauteurs d'image). Il vérifie
aussi que l'image large ne change pas. `ship.rs` contrôle que le vaisseau entre
et sort hors d'un cadre 21:9, reste au-dessus du gaz et loin de l'objectif.
`test-navigator` ouvre le plan « Vaisseau » dans les deux éditions Web.

Limites : le vaisseau ne projette pas d'ombre sur le gaz ; il n'a pas d'image
secondaire autour du trou ; il est absent en comparaison, au trou de ver et
sans lentille gravitationnelle. Son échelle est un choix de mise en scène.

## Vague qui déferle (MA11)

![La vague géante](vague.webp)

Dans l'ordre de lecture : devant la vague, une section qui déferle, le passage
de la crête (3 min 03 s après le début), la mer laissée derrière elle.

Le front était un mur. La vague a maintenant une coupe : un long dos, une face
creuse et une lèvre qui s'avance au-dessus du vide, plus ou moins selon
l'endroit de la crête (`swellAt`, `waveBody`). Le haut laisse passer la lumière
en vert ; l'écume coule le long de la face, reste sur le dos et file sur la mer
devant. Le vent arrache des embruns à la crête, d'autres montent là où la lèvre
retombe.

La vue « Ras des vagues » choisit la plus haute vague sous Gargantua et vole
devant elle. Quand le trou va se coucher, la vague rattrape la caméra, la
soulève et la laisse sur une mer calme. À la main, la caméra descend plus bas
qu'avant (0,0024 rayon au lieu de 0,0112), portée par l'eau qui passe. Le
vaisseau vole entre la caméra et la vague, deux fois plus petit qu'avant sur
cette vue, ce qui donne sa taille à la vague.

Temps GPU à 1280 × 720, sans vaisseau, médiane de trois mesures par instant
(chaque version à sa propre vue « Ras des vagues ») :

| Temps du disque | Avant | Après |
| --- | ---: | ---: |
| 37 s | 23,1 ms | 24,9 ms |
| 90 s | 22,6 ms | 26,6 ms |
| 150 s | 25,4 ms | 26,0 ms |
| 200 s | 22,4 ms | 24,0 ms |
| 300 s | 18,3 ms | 24,0 ms |

Soit 0,6 à 5,6 ms de plus. **La cible de 16,6 ms n'est pas tenue**, pas plus
qu'avant : MA7 l'a atteinte ensuite. Au ras de l'eau, la tolérance du remplissage
passe de 0,045 à 0,070 (`SPREAD_SEA`), sans quoi l'écume faisait retracer
presque toute l'image (32,0 ms à 90 s). Écart avec la passe unique : 0,53 à
0,61 sur 255 en moyenne, 5 à 6 au 99ᵉ centile.

Les seize vues du trou comparées au commit précédent sont identiques à l'octet
près, comme le globe entier. Vues d'altitude, les vagues ont changé.

Défauts trouvés en route :

- la caméra se retrouvait dans l'eau : le calcul du CPU prenait le bruit exact,
  alors que la texture l'interpole entre quatre points par maille, ce qui
  déplaçait la crête d'une demi-hauteur ;
- la fin du dos dessinait un pointillé sur la mer ; elle plonge maintenant
  dessous ;
- les embruns, lus à des points tirés au hasard, tissaient une trame ; les points
  suivent la vague ;
- trois `smoothstep` aux bornes inversées, non définis en WGSL, signalés par
  `npm run check`.

Tests : `the_core_knows_the_waves` compare 24 576 points du GPU au Rust (crête à
0,0005 rayon près, l'eau toujours sous la caméra) ; `the_wave_catches_the_sea_view`
vit le passage image par image à trois vitesses, sans saut ni plongeon ;
`tools/test-physics.js` tient le JS aux mêmes nombres. Les bornes de
`skims_the_ocean` (hauteur et distance du vaisseau) ont suivi sa nouvelle place,
et `any_input_keeps_the_camera_valid` compare la caméra à l'eau sous elle, au lieu
d'une altitude fixe qui n'est plus la limite.

Limites : l'eau ne se retire pas vraiment devant la vague, seule l'écume y est
étirée ; aucune goutte sur l'objectif ; la lèvre retombe dans les embruns, sans
rebond.

## Planète de glace (MA9)

![La planète de glace](glace.webp)

Dans l'ordre de lecture : arrivée, globe en plein jour, au-dessus d'un canyon,
descente, « Falaises », « Ras de la glace ». Moteur Rust, 16 images accumulées.

Même orbite, même caméra et même lumière que l'océan (`iceLook` prend la place de
`planetShade`). Sol et nuages sont marchés comme des surfaces (`iceMarch`) :
`iceLand` donne des crêtes érodées et de la glace nue, `iceCloud` des plaques
étirées par le vent, fendues par des canyons, avec des bosses, des cannelures et
des strates. La lumière traverse les bords minces, les nuages portent ombre au
sol, la neige court sur la glace avec le temps du disque.

Temps GPU à 1280 × 720, sans vaisseau, GPU au repos, 95ᵉ centile de 27 images :

| Vue de glace | ms | Vue de l'océan | ms |
| --- | ---: | --- | ---: |
| Arrivée | 23,2 | Arrivée | 23,5 |
| Falaises | 17,8 | Mer de nuages | 18,1 |
| Au-dessus d'un canyon | 16,7 | Mer de nuages | 18,1 |
| Descente | 16,4 | Mer de nuages | 18,1 |
| Ras de la glace | 13,5 | Ras des vagues | 15,3 |

Les budgets de l'océan sont tenus. **L'arrivée et les falaises restent au-dessus
de 16,6 ms**, comme l'arrivée à l'océan : le pilote baisse la résolution.

L'océan et le trou n'ont pas bougé : les seize vues comparées au commit
précédent sont identiques à l'octet près.

Écart avec la passe unique : 0,6 à 1,5 sur 255 en moyenne, 13 à 21 au
99ᵉ centile. C'est plus que sur l'océan (5 à 6) : la glace est creusée partout, et
la tolérance du remplissage est plus large (`SPREAD_ICE`, 0,145), sans quoi l'arrivée
prenait 27 ms. Les plus fins reliefs sont un peu plus doux.

Défauts trouvés en route :

- le sol proche était fait de carreaux : la carte pèse les texels par marches de
  1/256, visibles de très près. `noiseF` lit sur une marche et finit avec la pente ;
- les contours étaient déchiquetés au pixel : loin du trou, l'arrondi d'une
  position vaut plusieurs pixels au ras du sol. Le rayon part maintenant de la
  caméra elle-même (`planetMeet`, glace seulement) ;
- la caméra se retrouvait dans une plaque : `ice.rs` connaît le sol et les nuages,
  et la fait passer au-dessus ou au-dessous ;
- des rayons à bout de pas laissaient des bandes claires dans les vallées ;
- depuis l'orbite, un trait sombre cernait chaque plaque, comme sur une carte.

Tests : `the_core_knows_the_ice` compare 16 384 points du GPU au Rust à sept
altitudes (aucune caméra dans un nuage, sol à 0,0003 rayon près, moins que la
marge de 0,0007) ; `flights_are_smooth_and_clear` et
`the_land_is_flown_without_a_jump` suivent des vols entiers ; `lands_render_natively`
compare les deux pipelines et vérifie que l'océan revient intact ;
`tools/test-physics.js` tient le JS aux mêmes nombres ; `test-navigator` visite la
planète dans les deux éditions web. Attentes complétées, sans toucher un seuil :
listes de destinations et de pipelines, fonction factice de `test-startup`.

Limites : le vaisseau ne porte pas d'ombre sur la glace et ne reçoit pas celle des
nuages ; de petits morceaux de nuage flottent encore près des plaques ; la neige
portée est un voile sur le sol, sans flocons dans l'air ; pas comparé au film
image par image.

## Plongée jusqu'à l'horizon (MA12)

![Le plan « Chute »](chute.webp)

Dans l'ordre de lecture : le plan « Chute » à 3, 9, 15, 21, 25, 29, 33, 36 et
38 s. Moteur Rust, images accumulées, sans retouche.

Le gaz s'arrêtait net à l'ISCO. Il garde maintenant son énergie et son moment
cinétique et tombe : `fallFlow` donne sa vitesse exacte, `fallG` son décalage,
`fallShare` et `fallGlow` sa densité et son éclat, qui baissent vers l'horizon
(ces deux-là sont artistiques). Le disque et la chute partagent un seul dessin
(`gasTrack`), sans raccord. En Physique, le disque reste une nappe grise qui
s'arrête à l'ISCO.

### Critère : 1 % sur le décalage

| Contrôle | Écart le plus grand |
| --- | ---: |
| Décalage, CPU contre intégration indépendante de la géodésique | 2,5 × 10⁻¹² |
| Vitesse radiale, même contrôle | 4,8 × 10⁻⁶ |
| Décalage, shader contre CPU | 0,004 % |

37 716 rayons, spins 0, 0,3, 0,6, 0,9 et 0,98. L'intégration indépendante se
fait en coordonnées de Kerr-Schild, sans la formule du shader.

Le dessin des filets, lui, est un ajustement : il s'écarte de la vraie
trajectoire de 0,18 à 0,32 rad jusqu'au spin 0,9, et de 0,76 rad à 0,97.

### Coût

Somme des passes en ms, GTX 1070, 1280 × 720, sans vaisseau, mêmes instants,
mesures alternées :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Large | 1,9 | 2,1 |
| Au bord | 9,5 | 13,1 |
| Approche | 15,3 | 18,8 |
| Survol | 11,2 | 14,8 |
| Rasante | 19,7 | 24,8 |
| Nappe | 11,6 | 15,5 |
| Vaisseau | 12,4 | 16,0 |
| Dessus | 6,1 | 7,7 |
| Tranche | 12,7 | 15,4 |

**Les vues proches coûtent 20 à 40 % de plus.** L'approche passe au-dessus de
16,6 ms et la vue rasante s'en éloigne encore : le pilote y baisse la
résolution.

Le plan « Chute », 95ᵉ centile de 27 images :

| Instant | 9 s | 12 s | 15 s | 18 s | 21 s | 24 s | 27 s | 30 s | 33 s | 36 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ms | 20,9 | 18,4 | 11,8 | 10,0 | 9,1 | 8,7 | 8,3 | 10,3 | 11,6 | 10,6 |

Il tient 60 i/s à partir de 15 s, pas à 9 ni à 12 s.

### Défauts trouvés en route

- le dessin du gaz tournait à l'envers du trou, alors que son décalage Doppler
  était juste. Il tourne maintenant dans le bon sens, et le vaisseau avec lui :
  les vues au bord et en survol changent donc un peu ;
- un trait pointillé suivait l'ISCO, puis une coupure verticale apparaissait au
  pied de l'arche entre 25 et 29 s : le passage du volume à la nappe dépendait
  des pas d'intégration. C'est maintenant un mélange continu ;
- vu de loin, le gaz tombant noyait l'anneau de photons : son éclat baisse plus
  vite ;
- l'arrêt anticipé des rayons capturés (spin proche de 1) ignorait que le gaz qui
  tombe est plus épais : la borne compte ce gonflement et la hauteur du volume ;
- Chromium refuse `&&` et `||` mêlés sans parenthèses, que naga accepte : les
  pages web ne compilaient plus. `npm run check` le refuse maintenant.

Tests : quatre dans `fall.rs` (solution exacte, raccord au disque et à
l'horizon, descente du film, images de référence), `falling_gas_matches_cpu`
pour le shader, les mêmes images de référence côté JS dans
`tools/test-physics.js`, et le plan dans `test-navigator`.
Deux outils de diagnostic complétés, sans toucher un seuil :
`test-gpu-plunge` connaît l'épaisseur du gaz qui tombe, et `test-gpu-kerr` met
aussi à l'échelle la densité de la nappe proche, avec 20 dichotomies au lieu de 12.

Avec le décalage Doppler allumé (éteint par défaut), le ciel bleuit et s'avive en
fin de film : c'est l'effet attendu près de l'horizon.

Limites : un léger zigzag au pied de l'arche entre 20 et 24 s, et un fin trait
vertical pâle dans les mêmes vues, tous deux plus anciens que ce lot ; le dessin
des filets devient approximatif près du spin 1 ; les planètes tournent encore à
l'envers du trou ; le vaisseau ne porte pas d'ombre sur le gaz.

## Éruptions du disque (MA13)

![Une éruption du disque](eruptions.webp)

Dans l'ordre de lecture : une éruption vue d'approche 1, 2, 4, 6, 9, 13, 17 et
21 s après l'arrivée de sa première lumière, puis une autre en vue large, à 5 s.
Moteur Rust, 16 images accumulées, sans retouche.

Une éruption ne dépend que du temps du disque (`burst.rs`, mêmes nombres dans
`index.html`) : même temps, même image. Il y en a une à la fois, celle qu'on
demande ou celle du calendrier (une toutes les 72 s de temps disque ; deux fois
moins souvent près du gaz, où ce temps est ralenti). Elle dure 24 s.

- La boucle vit dans le repère de l'orbite de chaque point : le cisaillement
  vient tout seul.
- La lumière met le temps qu'il faut pour arriver, retard de Shapiro compris.
  Une éruption demandée part donc d'autant plus tôt, pour se voir aussitôt, et
  son écho autour du trou s'allume plus tard.
- `E` la place face à la caméra : à côté du centre, de profil, du bon côté du
  disque, sans que le trou la cache.

### Coût

Temps par image en ms, GTX 1070, 1280 × 720, sans vaisseau ni cache de rayons,
meilleure de trois séries :

| Vue | Sans éruption | À 5 s | À 12 s |
| --- | ---: | ---: | ---: |
| Large | 12,7 | 14,9 | 15,0 |
| Approche | 19,1 | 27,5 | 27,8 |
| Rasante | 24,0 | 37,2 | 34,7 |
| Nappe | 16,4 | 28,3 | 25,6 |
| Tranche | 15,7 | 22,9 | 23,2 |
| Dessus | 7,5 | 12,7 | 10,1 |

**Sans éruption, rien ne change** : elle a son propre pipeline. **Pendant une
éruption, les vues proches coûtent 34 à 73 % de plus** ; le pilote de qualité
baisse alors la résolution. Dans la page, le plan « Éruption » tourne à 60 i/s
en 1280 × 720, avec une scène tracée en 816 × 459.

La vue large passe de 2 ms, avec le cache de rayons, à 15 ms : une éruption ne
peut pas se lire dans ce cache. Elle reste sous 16,6 ms.

### Défauts trouvés en route

- dans l'édition Rust du web, un GPU trop lent mettait les images en file : la
  page prenait jusqu'à 4 s de retard sur les gestes. Pas plus de deux images en
  attente désormais, comme dans l'édition JS (40 ms de retard mesurés) ;
- une vue au repos gardait sa résolution quand l'éruption commençait, et tombait
  à 43 i/s : le pilote la baisse alors une fois, d'un coup jusqu'au budget, et la
  remonte à la fin. Si l'éruption tient dans le budget, rien ne bouge ;
- à basse résolution, la boucle pâlissait d'un tiers : les filets trop fins pour
  un pixel sont remplacés par leur vraie moyenne (7 % d'écart entre 320 × 180 et
  1280 × 720) ;
- les tests natifs plantaient parfois à la fermeture (trois fois en trois
  jours) : le fil qui chronomètre le GPU rendait le périphérique pendant l'arrêt
  du pilote graphique. Il est maintenant attendu ;
- le banc d'essai du web ne préparait pas les pipelines du spin 0,998 : l'un
  d'eux arrivait au milieu de `test-ray-cache`, qui échouait par moments, déjà
  sur la version précédente. Il les attend désormais, sans seuil changé.

Tests : quatre dans `burst.rs` (calendrier, place, codage, cadrage depuis 224
caméras), les mêmes nombres dans `tools/test-temporal.js`, `the_disk_erupts`
sur le GPU, et le plan avec la touche `E` dans `test-navigator`.

Limites : une demande remplace d'un coup l'éruption du calendrier ; un rayon ne
garde qu'un passage près de la boucle, donc un petit bout de l'écho peut manquer
derrière elle ; le trait fin de l'anneau de photons se voit encore à travers ;
pas d'éruption en Physique, ni avec des jets, des faisceaux,
la comparaison ou un corps en orbite.

## Gaz sans rotation (MA14)

![Avant, après, comparaison](sans-rotation.webp)

À gauche, un trou noir sans rotation avant ; au milieu, après ; à droite, la
comparaison (spin nul, puis 0,6) et, en bas, le bord interne à spin nul. Moteur
Rust, 16 images accumulées, sans retouche.

Un trou noir sans rotation est celui de Kerr à spin nul. Plutôt que de recopier
le gaz dans le tracé de Schwarzschild, toutes les vues Cinéma passent par le
tracé de Kerr : volume, gaz qui tombe, éruptions, deux échelles et anneau
photonique viennent avec. Les tables de Schwarzschild ne servent plus qu'en
Physique, et le code qui y peignait le disque du Cinéma est retiré. Les plans
« Dans le gaz », « Au bord », « Survol », « Chute », « Éruption » et
« Vaisseau » gardent le trou noir choisi ; seule la chute en Physique passe
encore en Kerr. La caméra d'orbite descend à 2,55 Rs, comme en Kerr.

### Critère : même image à 1/255 près

`schwarzschild_has_the_gas_of_kerr` compare Schwarzschild et Kerr à spin nul
sur quatre vues, de 17,5 à 4,6 Rs, avec et sans cache : 1/255 d'écart au plus.
Il vérifie aussi que chaque moitié de la comparaison est l'image du trou noir
qu'elle nomme (moins de dix pixels d'écart sur 57 600, là où un rayon s'enroule).

### Coût

Temps par image en ms, 1280 × 720, GPU libre, meilleure de plusieurs mesures ;
versions d'avant et d'après prises en alternance.

| Vue, sans rotation | Mouvement avant | après | Repos avant | après |
| --- | --- | --- | --- | --- |
| Large | 1,50 | 11,91 | 0,90 | 1,88 |
| Haut | 2,17 | 17,87 | 1,23 | 2,89 |
| Approche | 1,90 | 17,48 | 1,14 | 17,55 |
| Rasant | 2,12 | 23,02 | 1,41 | 23,21 |
| Dessus | 2,20 | 7,85 | 1,41 | 7,91 |

C'est le coût de Kerr. Les autres modes ne ralentissent pas :

| Vue | Kerr 0,6 avant | après | Comparaison avant | après | Physique avant | après |
| --- | --- | --- | --- | --- | --- | --- |
| Large | 12,65 | 12,50 | 15,59 | 11,56 | 1,87 | 1,78 |
| Haut | 18,50 | 18,27 | 21,15 | 17,68 | 2,50 | 2,43 |
| Approche | 19,01 | 18,75 | 31,21 | 28,72 | 2,21 | 2,13 |
| Rasant | 23,99 | 23,52 | 41,97 | 40,28 | 2,29 | 2,20 |
| Dessus | 7,41 | 7,26 | 17,03 | 13,87 | 2,32 | 2,32 |

La comparaison a son propre pipeline : dans le pipeline général, le gaz de la
moitié gauche la faisait passer à 63 ms en vue rasante.

Le mode « PC léger » (Basse, 448 × 252, 56 pas) passe de 0,35–0,47 ms à
2,3–6,1 ms sur cette carte. Il choisissait Schwarzschild parce que c'était le
tracé rapide ; en Cinéma ce n'est plus le cas.

### Défaut trouvé en route

Dans la comparaison, seule la moitié droite avait le gaz : les deux trous noirs
différaient par leur matière autant que par leur spin.

Limites : pas de gaz en Physique, par choix ; la comparaison près du disque est
tracée d'une seule passe, donc presque deux fois plus lente que Kerr seul.

## Film hors ligne (MA16)

`npm run film -- films/survol.mp4` calcule un plan filmé image par image, puis
l'encode sur la machine. Même moteur, même `scene.wgsl` que le direct.

![Image du survol en 4K, et le trait de l'anneau avant et après](film-4k.webp)

À gauche, l'image à 13 s. À droite, un détail au bord de l'ombre : en haut avant
la correction de l'anneau, en bas après.

### Une image

- 16 instants pendant que l'obturateur est ouvert (180°, soit 1/48 s à 24 i/s).
  Leur lumière s'additionne en linéaire, avant le bloom et la courbe : un point
  brillant laisse une traînée, il ne pâlit pas.
- Chaque instant tombe aussi à un autre endroit du pixel : l'anticrénelage est
  compris dans le même coût.
- 220 pas, gaz en pleine résolution, pas de cache de rayons.
- Sortie 10 bits, sans conversion par le processeur ; HEVC 10 bits en BT.709, ou
  BT.2020 et PQ avec `--hdr`, ou H.264 8 bits avec `--h264`.

### Contrôles

- La caméra passe aux mêmes endroits avec 1 et 16 instants
  (`blur_does_not_bend_the_path`) ; l'obturateur est ouvert la moitié du temps et
  chaque instant pèse autant (`the_shutter_is_open_half_of_the_time`).
- Une image est la somme de ses instants : 0,46 niveau d'écart moyen, contre 1,49
  avec le premier instant seul (`a_film_adds_up_its_instants`).
- Film arrêté net après deux tronçons puis repris : identique au bit près à celui
  fait d'une traite.
- Aucune image en trop, en moins ou décalée au collage des tronçons.
- Couleurs relues dans le film, comparées à l'image PNG : 39,9 dB.
- Survol entier passé en revue (816 images) : aucun saut.

### Coût

Survol entier, 34 s, sur la GTX 1070 :

| Film | Par image | En tout | Fichier |
| --- | ---: | ---: | ---: |
| 3840 × 2160, 16 instants | 4,1 s | 55 min | 57 Mo |
| Brouillon : 960 × 540, 4 instants, `--rapide`, 140 pas | 0,09 s | 1 min 13 s | — |

Le bureau reste utilisable : pendant le calcul en 4K, une image légère en
1280 × 720 passe de 2,6 à 5,2 ms.

### Défaut trouvé en route

En 4K, un trait vertical descendait de chaque côté de l'ombre, par-dessus le
gaz. La passe qui redessine l'anneau photonique le posait aussi là où un gaz
opaque le cache. Il se voyait également en direct, plus discret, dans les trois
éditions. L'anneau s'efface maintenant là où presque rien ne traverse le gaz
(`no_ring_over_thick_gas` : 107 valeurs changées sur le gaz avant, 0 après). Coût
inchangé, à 0,1 ms près, sur cinq vues.

Limites : les étoiles que la lentille déplace très vite laissent une traînée
pointillée (`--instants 32` la resserre) ; le HDR n'a pas été vu sur un écran
HDR ; pas de son.

## Pavés dans le gaz rasant

Près du disque, des pavés ternes et de fins traits horizontaux coupaient les
filaments. Le rendu y calcule d'abord un rayon sur quatre, puis remplit les pixels
dont les neuf rayons voisins s'accordent. Ces rayons lisaient le gaz deux fois plus
flou que les autres, parce qu'ils sont deux pixels plus écartés. Un gaz flou
s'accorde presque toujours : le remplissage effaçait des filaments que le rayon
d'à côté dessinait net. Tous les rayons lisent maintenant le gaz avec la même
finesse, et le remplissage ne prend plus que ce qui est vraiment uni.

Part des pixels qui s'écartent de plus de 12 sur 255 d'une référence (un rayon par
pixel, huit images), à 1280 × 720 au temps 54, et coût d'une image sur GTX 1070 :

| Vue | Avant | Après | Coût avant | Coût après |
|---|---|---|---|---|
| Rasante | 4,36 ‰ | 2,01 ‰ | 23,4 ms | 23,5 ms |
| Bord | 6,74 ‰ | 1,90 ‰ | 11,35 ms | 11,8 ms |
| Survol | 6,34 ‰ | 1,82 ‰ | 13,2 ms | 13,65 ms |
| Approche | 4,76 ‰ | 1,57 ‰ | 18,9 ms | 19,2 ms |
| Nappe | 3,26 ‰ | 1,38 ‰ | 15,95 ms | 16,1 ms |
| Vue large | | | 2,1 ms | 2,15 ms |
| Cockpit | | | 18,5 ms | 18,9 ms |

Pendant une éruption, la vue rasante passe de 36,6 à 37,0 ms et le survol de 20,8 à
21,2 ms.

Limite : là où le gaz passe derrière son propre horizon (bord, survol), un damier de
deux à trois pixels de haut reste visible en mouvement ; l'accumulation le lisse à
l'arrêt. Des pas plus fins, un départ sans décalage et une lecture plus large n'y
changent rien.

## Mode « PC léger » (OPT1)

La qualité « Basse » calculait très peu de pixels (35 % de la largeur, et 12 % dès que
la caméra bougeait) avec tout le travail par pixel. Le préréglage retirait en plus la
rotation du trou et le halo. Mesurée de près, cette rotation ne coûte presque rien :
6,9 ms avec, 7,3 ms sans, en vue rasante. Le mode garde donc maintenant la vue et
l'image du film, et économise ailleurs :

- **la matière est lue comme si les pixels étaient deux fois plus larges** (`thrift`,
  `readAng` dans `scene.wgsl`) : la plus fine couche de bruit disparaît, les pas dans
  le gaz s'allongent de 30 % et le remplissage accepte des écarts plus grands ;
- **l'anneau autour du trou se calcule selon la taille de l'image** (`ringColumns`) :
  de 128 à 512 directions. Il coûtait 1,2 à 1,8 ms même pour une vignette ;
- **le temps gagné paie des pixels** : 45 % de la largeur au repos et 34 % en
  mouvement, sans jamais dépasser 280 000 pixels, quel que soit l'écran.

Le même allègement agit dans toutes les qualités quand l'image calculée descend sous
440 lignes, donc en « Auto » sur une carte modeste. Au-dessus, rien ne change : douze
vues à 1280 × 720 sont identiques au bit près, pour le même temps.

Coût d'une image sur GTX 1070, en ms (le meilleur de 60 passes) :

| Vue | Basse 720p avant (448 × 252) | après (576 × 324) | en mouvement avant (157 × 88) | après (432 × 243) | Auto à 512 × 288 avant | après |
|---|---|---|---|---|---|---|
| Large | 1,0 | 0,8 | 1,0 | 0,7 | 1,1 | 0,8 |
| Approche | 5,0 | 5,0 | 2,5 | 3,7 | 6,6 | 4,8 |
| Rasante | 6,9 | 6,2 | 3,3 | 4,7 | 8,6 | 5,9 |
| Survol | 4,9 | 4,0 | 2,6 | 3,8 | 6,2 | 5,1 |
| Près de la mer | 6,0 | 6,5 | 2,7 | 4,7 | 7,3 | 6,1 |
| Ras des vagues | 4,6 | 4,9 | 2,5 | 3,7 | 5,7 | 4,4 |
| Glace | 4,9 | 4,9 | 2,1 | 3,6 | 6,0 | 4,5 |
| Cockpit | 4,9 | 5,4 | 2,5 | 4,0 | 6,0 | 5,0 |

À 1920 × 1080, la qualité « Basse » passe de 7,7 à 6,5 ms en approche et de 9,8 à
7,9 ms en vue rasante.

Limites : aucune carte modeste n'a servi aux mesures. En comptant quatre fois plus
lent que la GTX 1070, les vues proches donneraient 40 à 60 images par seconde en 720p
et 28 à 50 en 1080p ; c'est une estimation. En mouvement, le mode coûte plus qu'avant,
le prix d'une image lisible. Une légère trame reste dans le gaz sombre.

## Pellicule surexposée

Réglage à part, éteint au départ. Il suit les dernières images du film données
en référence : disque brûlé jaune crème, bord orangé, lueur large, brume bleu
nuit. Jugé à l'œil, à côté de ces images, sur la vue large, le survol, la nappe
et le vaisseau.

L'image par défaut n'en change pas : cinq vues comparées à la version d'avant,
quatre identiques au bit près, la cinquième (le vaisseau) à un arrondi près sur
un pixel.

Passe finale à 1280 × 720 (GTX 1070), dessinée 1 fois puis 21 fois par image,
médiane de sept mesures :

| Vue | Sans | Avec |
| --- | --- | --- |
| Large | 0,13 ms | 0,31 ms |
| Survol, 16 s | 0,19 ms | 0,30 ms |

Le coût suit la taille de la fenêtre. Hors du gaz s'ajoutent les deux
réductions du voile, à 1/32 de la résolution.

Défauts trouvés en route :

- la lueur large, prise en vingt points dans la passe finale, coûtait 1,31 ms :
  elle vient maintenant de la chaîne du bloom ;
- la grille du bloom se voyait dans le trou : lecture par B-spline, et un grain
  fin à la place des lignes ;
- le bord du trou était crénelé : les étoiles étaient retenues d'après l'image
  déjà mêlée au bloom.

Tests : `overexposed_film` (brume froide, crème, image tenue),
`overexposed_film_around_the_hole_only`, et `test-v1` pour la case et le lien.

Limites : la sortie HDR n'a pas été jugée sur un écran HDR. Dans le film, la
lueur noie presque le trou sur les plans larges ; ici il reste lisible.

## Air autour du vaisseau (MA17)

Le vaisseau semblait posé sur l'image. Il traverse maintenant quelque chose : en
Cinéma seulement, dans le plan « Vaisseau », le survol et au-dessus de la planète.

- **Air brûlant** : derrière les quatre modules à moteurs, et un peu autour de la
  coque, l'image tremble. La coque écrit sa profondeur (`hullFar`), ce qui permet
  de déplacer le fond sans toucher à ce qui se trouve devant.
- **Gaz léger** : une onde ambrée devant l'anneau, des lambeaux dans le sillage.
- **Poussières et étincelles** : 600 traits, un petit quad chacun, allongés par la
  vitesse, éclairés à contre-jour. Au-dessus de la planète, pas d'étincelles.

Tout est calculé d'après l'heure du vaisseau : une image fixe ne bouge pas, et le
motif se referme toutes les 200 s, comme les feux.

Coût à 1280 × 720 (GTX 1070), image complète, avec et sans l'air, meilleure de
huit séries de douze images, deux passages alternés :

| Vue | Sans | Avec | Écart |
| --- | --- | --- | --- |
| Vaisseau | 16,1 ms | 16,5 ms | 0,45 ms |
| Vaisseau, au plus près (0,06) | 17,8 ms | 18,6 ms | 0,7 ms |
| Survol, 13 s | 18,6 ms | 18,9 ms | 0,35 ms |
| Survol, 16 s | 14,5 ms | 14,8 ms | 0,3 ms |
| Ras des vagues | 16,2 ms | 16,4 ms | 0,2 ms |
| Ras de la glace | 13,7 ms | 14,0 ms | 0,2 ms |

Défauts trouvés en route : les tuyères et le bord arrière des modules ondulaient
eux aussi ; l'échantillonnage du fond rebouclait et tirait un liseré en bas de
l'image.

Tests : `the_air_streams_past_the_ship` (l'air bouge d'un instant à l'autre, une
image fixe est identique au bit près, Physique et la vue large ne changent pas).
`the_ship_stands_where_it_flies` juge la coque seule.

Limites : la poussière est un décor, elle ne vient pas du gaz traversé ; de loin,
dans le survol, elle ne se voit presque plus.

## Lumière volumétrique (MA18)

Une option, éteinte par défaut, en Cinéma et dans le gaz proche seulement.

- **Nuages éclairés** : `bakeGasGlow` calcule une fois ce que chaque point du gaz
  reçoit des nuages chauds autour de lui, à travers le gaz qui les sépare (grille
  256 × 128 × 16, 32 directions). Elle est cuite à la première activation :
  43 à 47 ms.
- **Cœurs brûlants** : des noyaux clairs dans l'épaisseur de certains nuages.
- **Vagues d'énergie** : un front part du trou toutes les 21 unités de temps du
  disque et éclaire jusqu'aux creux sombres. Il avance à 0,47 c : au-delà de c,
  on le verrait courir vers le trou au lieu de venir vers la caméra.
- Une éruption éclaire aussi le gaz autour de ses pieds.

La scène a ses propres pipelines (`glowScene`). Option éteinte, l'image est
identique au bit près à celle du commit précédent sur douze vues, au même coût.

Coût à 1280 × 720 (GTX 1070), éteinte puis allumée, au même instant, deux
passages alternés :

| Vue | Instant 34 | Instant 54 | Écart |
| --- | --- | --- | --- |
| Approche | 18,1 → 20,7 ms | 19,0 → 21,5 ms | 2,5 ms |
| Rasant | 21,8 → 25,2 ms | 23,4 → 27,2 ms | 3,4 à 3,9 ms |
| Survol à la main | 13,5 → 15,1 ms | 13,3 → 14,5 ms | 1,2 à 1,6 ms |
| Dans la nappe | 12,8 → 14,3 ms | 16,0 → 18,0 ms | 1,5 à 2,0 ms |
| Dessus | 8,7 → 10,0 ms | 8,5 → 9,6 ms | 1,1 à 1,3 ms |
| Vaisseau | 16,6 → 17,7 ms | 15,5 → 16,3 ms | 0,8 à 1,1 ms |
| Survol, 16 s | 15,5 → 17,4 ms | 15,5 → 17,5 ms | 1,8 à 2,0 ms |

Défauts trouvés en route : au milieu d'un nuage, cette lumière noyait les noirs ;
elle s'efface maintenant près de l'œil, sauf au passage d'une vague. Un premier
lancement avec `?film=1` ou `?glow=1` seul ouvrait, en édition JS, l'ancien trou
sans rotation.

Tests : `the_volumetric_light_is_asked_for` (image fixe identique au bit près,
Physique et vue large inchangées, plus de lumière au passage du front),
`volumetric_light_only_on_demand`, et la case et le lien dans `test-v1.js`.

Limites : c'est un effet artistique, pas un transfert de lumière exact ; la grille
ne suit pas les éruptions, qui ajoutent leur lueur à part ; l'arche lointaine ne
reçoit que les vagues.

## Cockpit (MA19)

Le plan « Cockpit » suit le plan « Vaisseau ». Le vaisseau y vole plus haut et plus
loin (12,5 Rs, 1,25 Rs au-dessus du disque), l'étrave vers le trou, avec un
léger roulis. La cabine se dessine par-dessus la scène, en une passe
(`cabin.wgsl`) ; le ciel, le trou et le gaz ne changent pas.

- **Cabine** : des parois planes, trois vitres à l'avant et une de chaque côté ;
  les sièges, le pupitre, les manettes, le plafonnier et le sas sont des volumes
  suivis par rayon.
- **Lumière** : le disque et la nappe de gaz éclairent à travers les vitres, avec
  l'ombre des montants ; deux lampes faibles éclairent le reste.
- **Écrans** : horizon, orbite, tracés et chiffres sont calculés. L'horizon suit
  le roulis réel du vaisseau ; les autres sont un décor.

Coût à 1280 × 720 (GTX 1070), image complète, sans puis avec la cabine :

| Regard | Sans | Avec | Écart |
| --- | --- | --- | --- |
| Devant, au fond de la cabine | 14,7 ms | 18,0 ms | 3,3 ms |
| Vers le pupitre | 13,4 ms | 16,0 ms | 2,6 ms |
| Contre la vitre | 14,7 ms | 16,1 ms | 1,4 ms |
| De côté | 11,2 ms | 14,6 ms | 3,4 ms |
| Vers le sas | 2,0 ms | 5,6 ms | 3,6 ms |
| Vers le plafond | 2,1 ms | 4,4 ms | 2,3 ms |

Les autres vues sont identiques au bit près à celles d'avant le cockpit (37 vues).

Tests : `its_cockpit_faces_the_hole` (le trou reste devant, la tête tourne du bon
côté), `the_cockpit_frames_the_view` (image fixe identique au bit près, trou
inchangé derrière la vitre, cabine pleine vers l'arrière), et la touche J dans
`test-navigator.js`.

Limites : dessin original, sans équipage ; la gravité artificielle de l'anneau
n'est pas montrée ; les vitres n'ont pas de reflets ; pas de cockpit au-dessus des
planètes.

## Cockpit d'après le film (MA20)

La cabine de MA19 est redessinée en regardant l'intérieur du vaisseau dans un
extrait du film. Aucun dessin, texte ni image du film n'est repris.

- **Vitres** : trapèzes à coins arrondis, avec un joint noir, un cerclage de métal
  clair et une bride boulonnée. Chaque vitre s'arrête à son propre panneau.
- **Écrans** : six pages au trait cyan, avec une police de 3 × 5 points. L'orbite
  donne la distance réelle au trou (Rs) et le rapport des temps d'une orbite
  circulaire de Kerr, `(1 + a/r^1,5) / √(1 − 3/r + 2a/r^1,5)` avec r en GM/c².
  L'horizon et le roulis sont ceux du vaisseau. Moteurs, ergols, tableaux et
  tracés sont un décor.
- **Cabine** : console suspendue devant la verrière, touches éclairées par
  l'arrière, voyants ambre, baies d'équipement entre les arceaux, sièges de cuir
  gris-bleu abaissés pour dégager les vitres latérales, sas au pochoir.
- **Lumière** : moins de lumière diffuse, pour que le disque et les écrans
  éclairent presque seuls.
- **Finesse** : un mot trop petit s'efface en une ligne pâle, sans scintiller.

Coût à 1280 × 720 (GTX 1070), image complète, mesures faites à la suite :

| Regard | Sans cabine | MA19 | MA20 |
| --- | --- | --- | --- |
| Devant, au fond de la cabine | 14,8 ms | 18,7 ms | 18,8 ms |
| Vers le pupitre | 13,5 ms | 16,3 ms | 16,3 ms |
| Contre la vitre | 14,9 ms | 16,5 ms | 16,5 ms |
| De côté | 11,6 ms | 14,9 ms | 15,3 ms |
| Vers le sas | 2,0 ms | 5,8 ms | 6,3 ms |
| Vers le plafond | 2,2 ms | 4,6 ms | 4,8 ms |

Loin des parois, la marche ignore les vitres et les cadres ; la sortie d'un rayon
par les parois est écrite plan par plan. Ce gain paie les nouveaux détails.

`test-cockpit-aa.js` compte les pixels qui changent de plus de 32/255 entre une
image seule et douze accumulées, à 768 × 432 : 133 devant (limite 160) et 32 sur
les instruments (limite 80), contre 95 et 23 avant.

Limites : textes lisibles à partir de 1280 × 720, ou en s'approchant ; une seule
disposition des baies, répétée en miroir de l'autre côté ; pas d'équipage.

## Sons du vaisseau (SON1)

Une option, éteinte par défaut. Le vide ne porte pas le son : le vaisseau s'entend à
bord, dans le plan « Cockpit », et tout s'arrête en 0,1 s quand on en sort. Près du
trou reste une note très basse (31 à 82 Hz), une licence artistique. En pause et
fenêtre cachée, rien.

Le mix associe quatre boucles à seize sons courts. Trois prises créées avec
Sound fournissent les quatre fichiers mono de `assets/sound`. La vanne et le
souffle continu viennent de la même prise de cabine. Le réacteur et les vibrations
des panneaux proviennent chacun d’une prise distincte. La coque, les contacts,
les instruments, les poussières et le grave du trou restent procéduraux.

- Les deux boucles enregistrées ont un raccord à puissance constante sur 1,35 s.
  Les quatre fichiers sont en μ-law brut à 12 kHz (366 000 octets au total).
  Le moteur les interpole à 24 kHz. `node tools/embed-navigator.js` les inclut
  dans les deux pages. Rust les embarque avec `include_bytes!`.
- Le tangage de la cabine sert d’indicateur de poussée. Ce choix artistique
  suit le mouvement du vaisseau indépendamment de la direction du regard.
  Le gain et la vitesse de lecture du réacteur suivent la charge avec une
  constante de temps de 320 ms. À la montée, la vanne souffle à 56 % et les
  panneaux vibrent à 82 %. Une coupe en pleine poussée ne rejoue pas ces attaques.
- Du sable crépite sur la verrière toutes les 20 s environ : une pincée de 1,5 s, une
  rafale de 2,8 s ou un passage de 4,2 s. Chaque grain fait tinter une des cinq
  résonances du verre, les plus lourds cognent la coque, les plus fins ne font qu'un
  souffle. Une rafale passe 10 à 16 dB au-dessus du fond de la cabine dans l'aigu, sans
  changer la crête du mix. Réglé sur des mesures, pas à l'oreille.
- Les poussières et le sable s’entendent seulement en Cinéma. La pulsation grave suit les
  fronts de `flashAt` quand la lumière volumétrique est active.
- `web/sound.js` alimente Web Audio et `gargantua-core/src/sound.rs` alimente
  la sortie native `cpal`. Les niveaux par tranche et les événements aléatoires
  sont comparés à `tools/fixtures/sound.json`. Pour actualiser cette référence,
  régénérer les pages puis lancer `node tools/test-sound.js --write`.

`cargo run --release -p gargantua-core --example sound -- visite.wav cabin:23 ship:4 cabin:25`
écrit une visite dans un fichier.

Sur cette visite de 52 s au volume par défaut (0,6), la crête vaut 0,31 de la
pleine échelle. Le niveau efficace est de −22,3 dBFS en poussée (7–13 s),
−31,0 dBFS dehors (24–26 s) et −28,8 dBFS au régime bas (30–36 s).

Tests : `sounds_are_those_of_the_web` et `silence_outside` (cœur), `test-sound.js`
(édition JS contre la même référence), `test-web-sound.js` (le son qui sort des deux
pages : à bord, dehors, retour, pause, arrêt). `plays_aboard`, à lancer à la main,
essaie la sortie native.

Le Soleil reste muet. Les planètes ont leurs sons (SON2) et l’export hors ligne
dispose de l’option [`--son`](VAISSEAU.md#films-sonorisés-son5). Sous Linux, compiler
l’application native demande les en-têtes ALSA.

## Sons des planètes (SON2)

Là où il y a de l'air, le son revient. Il s'éteint en montant, de façon continue, et il
n'y en a plus aucun à partir de 0,12 rayon de planète d'altitude. L'échelle est
artistique : la vraie atmosphère serait bien plus mince.

- **Vent** : une boucle de 19 s à rafales. Au-dessus des nuages il est faible ; près
  de la mer et sous une vague, il monte en niveau et en vitesse.
- **Vagues** : le grondement et l'écume suivent la vague dessinée (`sea::swell`) : la
  distance à la crête, sa hauteur, et combien elle déferle. Quand la crête rattrape la
  caméra, elle tombe une fois ; sauter par-dessus d'un coup de souris ne compte pas.
- **Glace** : trois sifflements qui dérivent, les plus forts à la hauteur des
  falaises de nuages. Au loin, des craquements dont le cri descend, parce que dans une
  plaque de glace les sons aigus voyagent plus vite que les graves, et une plaque qui
  gémit. Trois échos les renvoient.

Tout est calculé, sans aucun enregistrement : huit sons de plus, quatre boucles et
quatre sons courts. Les niveaux, les instants et les formules de `web/sound.js` et de
`gargantua-core/src/sound.rs` sont comparés à la même référence,
`tools/fixtures/sound.json`.

Niveau efficace au volume par défaut, par seconde et une fois le son
monté, sur des visites enregistrées avec
l'exemple `sound` :

| Lieu | Niveau |
|---|---|
| Cockpit, pour comparer | −27 à −21 dBFS |
| Ras des vagues | −28 à −21 dBFS |
| Mer de nuages | −45 à −30 dBFS |
| Falaises de glace | −34 à −27 dBFS |
| Ras de la glace | −39 à −28 dBFS |
| Arrivée, sur les deux planètes | silence |

Au passage de la vague, 229 s après l'arrivée au « Ras des vagues », le niveau atteint
−22 dBFS, puis descend à −33 derrière la crête ; la crête du signal vaut 0,43 de la
pleine échelle.

Tests : `silence_outside` (six vues, dont le silence vu de l'espace et en pause),
`one_crash_per_wave` (dix minutes de mer : deux vagues, deux chutes),
`sounds_are_those_of_the_web`, `test-sound.js`, et `test-web-sound.js` sur le son qui
sort des deux pages. Le rendu sonore a été réglé sur des mesures et des
spectrogrammes ; il n'a pas été jugé à l'oreille.

## Orgue (SON3)

Une option, éteinte par défaut, qui joue par-dessus les bruitages. Ce n'est pas un son
de la scène : il s'entend aussi dans l'espace. Il se tait en pause, et l'activer allume
le son.

- **Composition originale** : huit accords de 8,4 s, une pédale et quatre voix, dans
  l'esprit d'un orgue d'église. Aucun thème ni accompagnement du film n'est repris.
  Les accords reviennent toutes les 67 s, mais une voix se repose de temps en temps
  et une flûte se promène au-dessus, selon un tirage qui ne se répète pas.
- **Quatre jeux** (pédale, deux principaux, flûte) calculés une fois : des partiels sur
  deux rangs légèrement désaccordés, un souffle, puis un long écho de pierre. Chaque
  note lit le jeu le plus proche, à la bonne hauteur, à moins de six demi-tons.
- **Près du trou**, l'orgue s'amplifie de 70 %, avec la note grave.

Les jeux ne se calculent, dans les pages web, que lorsqu'on demande l'orgue : éteint,
il ne coûte rien. Dans l'application native ils sont préparés avec les autres sons,
hors de l'interface.

Seul, au volume par défaut, il se tient entre −36 et −30 dBFS, sous les bruitages du
cockpit (−27 à −21). Avec le cockpit, la mer et la glace, la crête reste sous 0,45 de
la pleine échelle.

Tests : notes, niveaux et hauteurs sont comparés à `tools/fixtures/sound.json` dans les
deux moteurs ; `silence_outside` vérifie qu'il s'entend dans l'espace et se tait en
pause ; `test-web-sound.js` l'allume et l'éteint dans les deux pages. Comme les autres
sons, il a été réglé sur des mesures, sans être jugé à l'oreille.

## Crénelage du cockpit

Les chiffres et les barres changeaient d’état en bloc au passage d’un pixel.
Le shader intègre désormais la largeur couverte par chaque trait. Les détails
du cockpit et de la coque tiennent compte de l’angle de vue, et les stries
usinées des tuyères s’estompent avant que leur période tombe sous deux pixels.
Sur la verrière, les rayures font exactement six tours de texture entre −π et π.
Les salissures restent fixées sur le vitrage quand le pas du rayon change.

`node tools/test-cockpit-aa.js` fixe la caméra et les horloges, coupe les étoiles
et la lumière volumétrique puis compare la première image à douze échantillons
accumulés. À 768 × 432 en Ultra sur GTX 1070, les pixels dont la luminance
diffère de plus de 32 sur 255 passent de 205 à 95 dans le cockpit et de 146 à 23
sur le tableau de bord par rapport à `2c5c018`. En qualité moyenne, aux mêmes
dimensions de sortie, les comptes passent respectivement de 38 à 30 et de 55
à 12. Cet écart mesure la sensibilité à
l’échantillonnage spatial. Il reste des écarts sur les silhouettes très contrastées
et près du disque en vue extérieure.

## Stabilité en mouvement (MA22)

Harnais rejouable : [`crates/gargantua-wgpu/examples/ma22.rs`](../../crates/gargantua-wgpu/examples/ma22.rs)
(`FRAMES=300 SSAA=4 STARS=1 PL15=1 cargo run --release -p gargantua-wgpu --example ma22`).
Chaque séquence dure 5 s à 60 images/s (300 images) à 1280 × 720 sur GTX 1070 (Vulkan),
horloges, pose, exposition et résolution verrouillées. Chaque image en direct est comparée
à la référence spatiale suréchantillonnée au même instant (4× RGSS sans biais ni flou de
mouvement) : écart de luminance `e_k(p) = Y(I_k(p)) - Y(R_k(p))`, instabilité temporelle
`d_k(p) = |e_k(p) - e_{k-1}(p)|`, publiée par son 95ᵉ centile (`d_p95`) et l'écart spatial
moyen (`mean_err = mean(|e_k|)`).

**Causes isolées et corrigées** (`shaders/wgsl/scene.wgsl`, `shaders/wgsl/ship.wgsl`,
`crates/gargantua-wgpu/src/renderer.rs`, `index.html`) :

1. **Arcs du disque derrière la planète** (`ocean` à 0,3 rad/s, `ice` à 0,6 rad/s, masque
   suivant la projection du trou noir hors disque planétaire) :
   - `fsHoldHalf` lit désormais `heldWhole` (pleine résolution, Catmull-Rom 4×4) au lieu de
     se contenter de `heldLight` (demi-résolution 3×3) lors de la reprojection des rayons du
     trou, sans tracer de rayon supplémentaire.
   - Préfiltrage Nyquist de l'octave `n1` et des octaves hautes de `strands()` sur les arcs
     lentillés (`plain` et empreinte rasante `0.45 * rayFoot`).
   - Reconstruction parabolique bornée (`across` clampé aux 4 voisins) à la place du filtre
     B-spline flou `soft` dans `fillFrom` et `holeAround`, complétée par un critère de
     courbure (`curveLimit`).
2. **Gaz rasant et bord du gaz** (`graze`, survol `t = 13 → 18 s` ; `edge`, ras du bord) :
   - Retrait du tremblement par image et par damier 2×2 (`gDither` et `gEven`) dans le pas
     `pace` de `volumeStep` (phase réservée à l'accumulation au repos `still()`).
   - Empreinte le long du rayon (`stepFoot`) dans `gasAt` pour estomper `n2` avant le
     repliement en vol rasant, plus `curveLimit` (`0.40 * gas`) hors planète dans `fillFrom`.
3. **Vaisseau en rotation** (`ship-idle` au ralenti, `ship-thrust` à pleine poussée) :
   - La déformation thermique (`fsAir`) n'est pas à l'origine du scintillement (l'écart est
     légèrement plus élevé sans `fsAir`, et les étoiles voisines restent stables).
   - Anticrénelage spéculaire par courbure SDF sans appel supplémentaire (`hullNormal`),
     couverture continue des silhouettes et rasants internes, occlusion progressive des jets
     et balises (`flames`, `beacons`), et suréchantillonnage 4× RGSS adaptatif limité aux
     pixels d'arêtes et de tuyères (`edge && !still()`).

Mesures avant / après sur 300 images (5 s à 60 img/s, 1280 × 720, GTX 1070 Vulkan) :

| Séquence | Variante | Zone | `mean_err` avant → après | `d_p95` avant → après | Gain `d_p95` |
| --- | --- | --- | ---: | ---: | ---: |
| `ocean` (0,3 rad/s) | `hold=1` (direct) | `disk-arcs` | 1,440 → 0,910 | 6,294 → 4,285 | **−31,9 %** |
| `ocean` (0,3 rad/s) | `hold=0` (2scale) | `disk-arcs` | 1,059 → 0,541 | 4,507 → 2,647 | **−41,3 %** |
| `ice` (0,6 rad/s) | `hold=1` (direct) | `disk-arcs` | 1,635 → 1,103 | 8,630 → 6,353 | **−26,4 %** |
| `ice` (0,6 rad/s) | `hold=0` (2scale) | `disk-arcs` | 1,127 → 0,615 | 5,493 → 3,434 | **−37,5 %** |
| `graze` (13 → 18 s) | `scale=1.0` (2scale) | `gas-horizon` | 1,589 → 0,923 | 4,503 → 2,503 | **−44,4 %** |
| `graze` (13 → 18 s) | `scale=0.7` (mouvement) | `gas-horizon` | 2,160 → 1,260 | 5,085 → 2,647 | **−47,9 %** |
| `graze` (13 → 18 s) | `scale=1.0` (1pass) | `gas-horizon` | 1,069 → 0,636 | 5,081 → 2,140 | **−57,9 %** |
| `edge` (bord du gaz) | `scale=0.7` (mouvement) | `gas-limb` | 2,074 → 1,259 | 1,575 → 0,928 | **−41,1 %** |
| `edge` (bord du gaz) | `scale=1.0` (1pass) | `gas-limb` | 1,126 → 0,702 | 1,647 → 0,787 | **−52,2 %** |
| `ship-idle` | `air=1` (direct) | `ship-body` | 1,014 → 0,599 | 6,000 → 3,715 | **−38,1 %** |
| `ship-thrust` | `air=1` (direct) | `ship-body` | 1,054 → 0,629 | 6,571 → 3,856 | **−41,3 %** |

**Temps GPU sur le parcours PL15 (30 s à 0,3 rad/s, 1800 images, 1280 × 720, GTX 1070)** :

| Arrivée | Médiane avant → après | 95ᵉ centile avant → après | Plafond |
| --- | ---: | ---: | ---: |
| Océan | 13,45 → **13,70 ms** | 19,37 → **19,71 ms** | 16,7 / 20,0 ms |
| Glace | 11,51 → **11,44 ms** | 17,41 → **17,03 ms** | 16,7 / 20,0 ms |

**Contrôles de non-régression** :

- Étoiles ponctuelles (coin supérieur gauche du ciel) : `194` pics, aire moyenne à > 25 % du pic
  `5,39 px²` avant et après (aucun élargissement).
- Cockpit AA (`node tools/test-cockpit-aa.js`, 768 × 432) : `131` pixels (< 160) en vue normale,
  `22` pixels (< 80) au pupitre.
- `npm run verify`, `npm run test:held` (`ocean, turning` rmse 1,569 ; `ice, turning fast` 2,222),
  `npm run test:render`, `npm run test:weather`, `npm run test:web`, `npm run test:bloom`,
  `npm run test:cache`, `cargo test --release -p gargantua-core` (50/50),
  `cargo test --release -p gargantua-wgpu --lib` (41/41), `cargo check -p gargantua-gpui` : tous au vert.

**Essais écartés** : rafraîchissement 1 sur 2 de tuiles 8×8 ou 1×1 dans `fsHoldHalf` (+4 à +6 ms
au 95ᵉ centile PL15) ; tuiles 8×8 dans `fsHole` (dérive de 3 images sans voisin frais) ; rejet
par pixel d'âge disque dans `holeAgain` (+3 à +4 ms PL15) ; marge d'overshoot `pad = 0.10` dans
`holeBefore` / `keptAt` (amplifie le contraste sur 3 reprojections).

**Limites** : sur la glace en rotation rapide (`0,6 rad/s`) avec `hold=1` sur les 5 s complètes,
le gain est de −26,4 % (−33,1 % à l'arrivée, −37,5 % sans cache `hold=0`, `mean_err` −32,5 %) :
à 3,5 pixels/image, la reprojection sur 4 images laisse un décalage résiduel que seule une
réduction de période de rafraîchissement dépassant le budget PL15 de 20 ms pourrait effacer.
Sur `edge` à `scale=1.0` (`2scale`), `d_p95` descend à `0,860` (−29,1 %, `d_p99` −50,0 %), au
plancher de quantification 8 bits.

## Gaz sans ridules (MA23)

Près du disque, le gaz montrait de fines rayures parallèles, un chapelet de points sous
l’ombre et des coupures nettes dans les parties sombres. Rien de tout cela n’existe dans
un calcul très fin de la même scène : c’étaient des défauts de lecture.

| Ce que l’on voyait | Cause | Correction (`shaders/wgsl/scene.wgsl`) |
| --- | --- | --- |
| Rayures parallèles dans le gaz proche | Le bord d’un banc tombait entre deux points de lecture | Le gaz est interpolé entre deux points, en deux tranches (`volumeStep`) |
| Marches dans le gaz sombre | La lumière changeait de côté d’un coup au milieu de la couche | Elle passe d’un côté à l’autre progressivement (`gasAt`) |
| Points sous l’ombre | Des pas trop longs au bord intérieur du disque | Pas resserrés à cet endroit (`rimmed`) |
| Ligne de lumière en escalier | La bande dessinée autour de l’ombre était trop étroite | De 4 à 7 pixels selon la taille du trou à l’image (`ringReach`) |
| Éruption coupée net et pointillée | Ordre des couches tiré de la direction du rayon, pas trop longs | Ordre tiré du côté d’entrée, pas trois fois plus courts |

La lecture commence aussi plus bas : aucun banc ne monte au-dessus de 3,3 hauteurs
d’échelle, et l’ancien départ à 4,6 gaspillait des points dans le vide.

**Écart avec le calcul très fin**, à 1280 × 720, sur les petits détails (99,9ᵉ centile, sur 255) :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Vaisseau | 18 | 10 |
| Bord du gaz | 19 | 9 |
| Survol | 11 | 9 |
| Nappe | 11 | 11 |

Sur la nappe, le maximum ne bouge pas mais l’écart moyen des petits détails passe de 1,08 à 0,76.

**Temps GPU**, image complète, 1280 × 720, GTX 1070, meilleur de trois passages alternés :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Vaisseau | 20,5 ms | 21,6 ms |
| Cockpit | 11,7 ms | 11,9 ms |
| Océan, terminateur | 14,6 ms | 15,5 ms |
| Glace, falaises | 11,0 ms | 11,2 ms |

Planètes en rotation (parcours PL15, 900 images, 339 mesurées) :

| Arrivée | Médiane | 95ᵉ centile | Plafond |
| --- | ---: | ---: | ---: |
| Océan | 13,3 → 13,8 ms | 18,0 → 18,5 ms | 16,7 / 20,0 ms |
| Glace | 10,1 → 11,1 ms | 14,9 → 15,5 ms | 16,7 / 20,0 ms |

**En mouvement**, avec le harnais de MA22 (8 images par séquence, référence à 4 points par
pixel), à pleine définition : l’écart moyen au bord du gaz passe de 1,02 à 0,58 et celui de
l’arche de 0,39 à 0,31. L’horizon rasant scintille un peu plus : `d_p95` de 0,93 à 1,00.

L’image est plus juste, mais elle coûte un peu plus cher. La compilation des shaders
prend environ 5 % de calcul en plus (deux essais de chaque version).

**Bord de l’ombre.** Une bande de 7 pixels partout brouillait le disque quand le trou est
petit : `edge_of_the_shadow_without_dots` l’a refusée. Avec la largeur variable, ce test
retrouve ses écarts d’avant (12,8, 9,0 et 9,6), sans changement de limite.

**Reste visible.** De fines stries le long de l’arche, vues depuis les planètes, et
quelques lignes pâles au premier plan, au ras du bord du gaz.

## Décor allégé, sans couture (MA24)

Le plan Vaisseau passait 15,9 ms sur le gaz et le trou, avant même de dessiner le
vaisseau. Quatre changements l’allègent, et une couture verticale du gaz disparaît.

| Changement | Pourquoi l’image ne s’en ressent pas |
| --- | --- |
| Près du bord, les pas dans le gaz se comptent en rayon, plus en longueur | Les filaments suivent les orbites : seul le chemin fait vers le trou les croise |
| La nappe lointaine ferme ses segments à un seul endroit du code | Même calcul, écrit une fois au lieu de quatre |
| Les pixels lisses sont remplis par une courbe à seize points au lieu de quatre | Elle suit mieux les dégradés : moins de pixels sont à recalculer |
| Coque et arêtes du vaisseau passent par le même calcul de couleur | Image identique au bit près |

La courbe lit un point plus loin : le cache qui évite de calculer ce que la cabine masque a
reçu la marge correspondante (`the_scene_leaves_out_what_the_cockpit_hides`, au bit près).

**La couture.** Le gaz se lisait 2,2 fois plus flou pour un rayon qui contourne le trou
que pour son voisin arrêté avant par le gaz. La limite entre les deux se voyait depuis le
cockpit, à droite du nez, et sur la planète Miller, à droite du trou. Tous les rayons ont
maintenant la même lecture.

**Temps GPU**, image complète, 1280 × 720, GTX 1070, meilleur de trois ou quatre passages alternés :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Vaisseau | 22,2 ms | 18,1 ms |
| Vaisseau, sans le dessiner | 16,0 ms | 12,3 ms |
| Navette à 0,055 | 22,6 ms | 22,2 ms |
| Cockpit | 12,3 ms | 11,2 ms |
| Nappe | 17,7 ms | 15,6 ms |
| Survol | 13,4 ms | 11,7 ms |
| Horizon rasant | 26,1 ms | 22,7 ms |
| Bord du gaz | 13,1 ms | 10,5 ms |
| Survol guidé à 21,5 s | 14,8 ms | 12,1 ms |
| Glace, falaises | 11,2 ms | 11,0 ms |

Une autre tâche utilisait parfois la carte graphique : les passages gênés ont été écartés
par le choix du meilleur. Les planètes ne gagnent pas de temps mesurable.

**En mouvement**, avec le harnais de MA22 (30 images par séquence, référence à 16 points par
pixel), en direct : l’arche vue de Miller scintille moins (`d_p95` 6,79 → 4,65), celle vue de
Mann aussi (8,01 → 6,15). Le vaisseau (3,28 → 3,29), l’horizon rasant (1,00) et les étoiles
autour du vaisseau (1,86 → 1,93) ne bougent pas.

**Reste à faire.** Le plan Vaisseau dépasse encore 16,7 ms, l’horizon rasant et la navette de
près aussi. De fines stries restent le long de l’arche vue des planètes, et des bandes très
pâles au bout droit du disque à la septième seconde du survol guidé, comme avant.

## Gaz rasant allégé, sans faux remous (MA25)

L’horizon rasant restait la vue la plus lente : 22,4 ms. Chaque rayon y lisait le gaz
65 fois, dont la moitié tout près de la caméra, où ces lectures donnaient presque la même
valeur. Les pas y sont maintenant plus longs, proportionnels au rayon de l’orbite. Une partie
du temps gagné sert plus loin, où les pas étaient trop longs.

| Changement | Effet |
| --- | --- |
| Pas près de la caméra : au moins 1 % du rayon de l’orbite | Près de deux fois moins de lectures du gaz |
| Pas au loin plus courts, sans allongement derrière le gaz sombre | Les faux remous sous le disque s’effacent |
| Ciel presque caché par le gaz (moins de 6 %) : plus de second calcul | Une ligne de pixels était recalculée pour rien |
| Remplissage des zones lisses un peu plus large (courbure 0,57 → 0,65) | Moins de pixels recalculés |

**Les faux remous.** À la septième seconde du survol guidé, des ovales et des bandes
pâles se dessinaient sous le disque. Ce n’était pas du gaz, mais la trace des points de
lecture : un calcul très fin (pas presque sept fois plus courts) ne les montre pas.

**Écart avec ce calcul très fin**, 1280 × 720, en niveaux sur 255 :

| Vue | Moyenne avant | Moyenne après | Pixels à plus de 8 niveaux |
| --- | ---: | ---: | ---: |
| Survol guidé à 7 s | 0,75 | 0,42 | 1,84 % → 0,27 % |
| Survol guidé à 16 s | 0,73 | 0,54 | 0,54 % → 0,21 % |
| Bord du gaz | 1,08 | 0,97 | 0,51 % → 0,16 % |
| Horizon rasant | 0,35 | 0,32 | 0,13 % → 0,09 % |
| Nappe | 0,23 | 0,41 | 0,09 % → 0,07 % |

La nappe s’en éloigne un peu, d’une fraction de niveau, sans différence visible.

**Temps GPU**, image complète, 1280 × 720, GTX 1070, meilleur de trois passages alternés :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Horizon rasant | 22,4 ms | 17,2 ms |
| Nappe | 15,6 ms | 12,7 ms |
| Survol guidé à 7 s | 16,4 ms | 14,7 ms |
| Approche | 16,1 ms | 15,6 ms |
| Survol | 11,2 ms | 11,0 ms |
| Vaisseau | 16,0 ms | 16,1 ms |
| Bord du gaz | 10,5 ms | 10,9 ms |
| Survol guidé à 16 s | 12,6 ms | 12,9 ms |
| Survol guidé à 21,5 s | 12,0 ms | 12,6 ms |
| Survol guidé à 24 s | 11,7 ms | 12,2 ms |

**En mouvement** (harnais de MA22, 20 images, référence à 9 points par pixel), le gaz
devant l’horizon scintille moins : `graze` `gas-horizon`, `d_p99` 1,93 → 1,00 en pleine
résolution et 1,93 → 1,07 en direct. L’arche ne bouge pas.

**Essayé sans gain** : bruit du gaz en 8 bits, saut direct jusqu’au gaz, segments de la nappe
rangés plus serré, moins de lectures au remplissage.

**Reste à faire.** L’horizon rasant dépassait encore le budget d’un demi-milliseconde
([MA26](#horizon-rasant-dans-le-budget-ma26)). La mer de Miller au ras des vagues
(environ 19 ms) devenait la vue la plus lente (PL16).

## Horizon rasant dans le budget (MA26)

La vue restait à 17,2 ms. Le temps n’y dépend presque pas du nombre de pixels calculés :
la carte graphique attend les rayons les plus lents. Sur la ligne d’horizon, moins d’un pixel
sur cent suivait la nappe de bout en bout et lisait le gaz de 130 à 320 fois.

**Changement.** Passé soixante lectures, les pas d’un rayon s’allongent peu à peu, jusqu’à
tripler. Le bord intérieur du disque, éblouissant, garde ses pas fins : les allonger y
semait des perles.

**Temps GPU**, image complète, 1280 × 720, GTX 1070, meilleur de trois passages alternés :

| Vue | Avant | Après |
| --- | ---: | ---: |
| Horizon rasant | 17,1 ms | 16,3 ms |
| Nappe | 12,7 ms | 11,7 ms |
| Approche | 15,6 ms | 15,7 ms |
| Survol guidé à 7 s | 14,6 ms | 14,8 ms |

Les autres vues du gaz bougent de moins de 0,4 ms, dans un sens ou dans l’autre : c’est le bruit de la mesure.

**L’image.** Sur 60 vues témoins, 57 sont identiques au bit près ; seuls l’horizon rasant, la
nappe et, d’un niveau, le bord du gaz changent. Écart avec un calcul très fin, en niveaux sur 255 :

| Vue | Moyenne avant | Moyenne après | Valeurs à plus de 8 niveaux |
| --- | ---: | ---: | ---: |
| Horizon rasant | 0,162 | 0,163 | 0,035 % → 0,040 % |
| Nappe | 0,204 | 0,206 | 0,024 % → 0,026 % |

**En mouvement**, la caméra avançant sur huit images, le scintillement moyen de ces deux vues
monte un peu : 0,217 → 0,231 et 0,370 → 0,378 niveau. Rien ne se voit à l’œil.

**Essayé sans gain**
- Tracer d’abord un carré de rayons sur quatre et combler les zones sombres et lisses :
  image juste, mais la zone sombre ne coûtait que 0,1 ms.
- Reprendre moins de pixels là où le gaz devient opaque : les deux tiers des reprises ne
  changent rien de visible, mais les supprimer ne rend que 0,1 ms.
