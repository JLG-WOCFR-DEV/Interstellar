# Nébuleuse — les Piliers de la Création

[Feuille de route](../../ROADMAP.md) · 30 décembre 2026 · [NEB0](#résultats-neb0), [NEB1, NEB2](#résultats-neb1-et-neb2) et [NEB3](#résultats-neb3) validés en maquette, [NEB4](#résultats-neb4), [NEB5](#résultats-neb5) et [NEB6](#résultats-neb6) dans l’application

**Le premier plan commence face aux trois piliers.** La caméra glisse de côté,
révèle l’espace entre les colonnes, puis traverse un filet de poussière.
À sa sortie, une tête brun sombre masque l’amas. Un liseré crème se détache sur le gaz bleu.
Ce passage doit suffire pour décider si le lieu mérite une cinquième destination.

L’[animation de Denys Bondartsov](https://x.com/ZimOby/status/2136320995426189518)
sert de référence visuelle. Sa licence reste inconnue. Construire une géométrie
et une lumière originales, sans importer d’images ou de code du post.

## NEB0

**Question à trancher** — la même matière reste-t-elle convaincante depuis
la vue d’ensemble jusque dans la poussière, sur la GTX 1070 ?

Construire une maquette WebGPU isolée. Trois volumes irréguliers reliés à leur
socle suffisent. Calculer une première fois la densité, puis la lumière reçue
depuis l’amas. Comparer un volume seul à la même base enrichie de détails
procéduraux de près. Conserver la forme, l’éclairage, l’exposition et le parcours
entre les deux variantes.
Comparer les deux techniques à 128³ et à 256³, soit quatre essais.

| Plan de contrôle | Ce qu’on doit pouvoir juger | Défaut à rechercher |
| --- | --- | --- |
| Face, pose fixe | Les trois silhouettes se détachent et le cœur reste sombre | Contours brûlés, aplats opaques |
| Quart de tour latéral | Les têtes se décalent selon leur profondeur | Décor plat, texture alignée sur la caméra |
| Passage entre deux têtes | Le liseré reste du côté de l’amas | Halo uniforme, marches dans les ombres |
| Entrée et sortie de la poussière | La lumière s’atténue puis revient progressivement | Mur, bord de boîte, grain immobile à l’écran, bandes |

**Mesures proposées.** À 1280 × 720, répéter le trajet de 30 s à qualité fixe.
Séparer le temps de préparation à froid du temps par image en vol. Donner
médiane et 95ᵉ centile GPU pour chaque passage, mémoire maximale, dimensions et
format des textures. Mesurer aussi la mémoire après avoir quitté la maquette.
Le budget cible est une médiane de 16,7 ms ou moins, y compris dans la poussière.

**Pourquoi tester deux résolutions.** À titre de calcul, une texture volumique
avec deux canaux de 16 bits par voxel occupe 8 Mio à 128³ et 64 Mio à 256³,
hors niveaux de détail, copies et textures temporaires. Vérifier si le détail
calculé près de la caméra permet de garder le petit volume. Inclure son coût GPU
dans la comparaison.

**Décision à l’issue de NEB0**

- Si le relief se lit, que la traversée ne révèle aucun bord et que le budget
  tient, passer à NEB1 avec la variante la moins coûteuse qui remplit ces critères.
- Si seule la vue lointaine convainc, conserver cette étude pour un fond de ciel.
  Tester la réduction du coût de la traversée avant d’engager la destination.
- Si le volume paraît plat en rotation, reprendre la profondeur et l’éclairage
  avant de détailler les têtes. Si la silhouette reste peu convaincante après
  NEB1, suspendre l’intégration et consigner ce qui manque.

## Résultats NEB0

**Continuer vers NEB1 avec le volume 256³ simple.** La [maquette WebGPU](../../tools/nebula/index.html)
fonctionne en ouvrant le fichier localement dans un navigateur compatible.
Lecture lance un vol de 30 s. Les cinq boutons donnent les poses fixes.
La résolution et les détails de près peuvent changer en gardant la pose.
Cette étude reste séparée des quatre destinations et de leur démarrage.

### Lecture des plans

- **Face, 0 s.** Les trois sommets se distinguent du ciel et du socle.
  En 256³ simple, 27,2 % des pixels restent sous 0,24 de luminosité à
  l’écran et environ 0,1 % dépassent 0,98. Les deux sommets de gauche
  étaient confondus au premier essai. Leur écart a été augmenté.
- **Profil, 10 s.** Les piliers changent d’ordre avec la profondeur. Le creux
  au centre reste ouvert. Au pas initial de 0,019, la variation régulière
  du départ des rayons dessinait des stries diagonales sur les têtes.
  L’échantillonnage au milieu de chaque pas de 0,0085 les supprime sur les poses.
- **Entre les têtes, 20 s.** Le côté de l’amas est éclairé, les revers restent
  bruns. Les silhouettes en 128³ sont plus floues. Le détail procédural affine
  le voile de près mais ne rétablit pas les bords lointains.
- **Poussière, 26 s, puis sortie à 30 s.** Le voile s’éclaircit, l’amas apparaît
  puis passe derrière la tête centrale. Aucun bord du cube n’est visible sur les
  vues examinées. La transition du cou au sommet de droite reste trop abrupte.
  Pour NEB1, retravailler cette jonction et le relief des têtes en gardant le
  même parcours. Les couleurs et la profondeur sont une interprétation artistique.

### Coût GPU

GTX 1070, Linux, Chromium 151 sans fenêtre, Vulkan, 1280 × 720, sans adaptation
de qualité. Chaque variante rejoue 1 800 images espacées de 1/60 s dans la
simulation. Chaque paire indique la médiane et le 95ᵉ centile en millisecondes
de la passe de rendu WebGPU, mesurés par horodatage GPU, hors présentation.
Le temps initial va de la demande d’adaptateur à la fin de la première image,
avec un nouveau périphérique par variante. Le navigateur et ses caches sont partagés.

| Volume | Initial (ms) | Face 0–5 s | Profil 5–15 s | Passage 15–23 s | Poussière 23–30 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 128³ simple | 85 | 2,81 / 3,22 | 2,86 / 3,38 | 3,03 / 3,27 | 2,40 / 2,81 |
| 128³ détaillé | 116 | 3,26 / 3,32 | 3,54 / 6,20 | 8,08 / 9,01 | 6,09 / 7,87 |
| **256³ simple** | **177** | **3,30 / 3,33** | **3,42 / 3,87** | **3,21 / 3,67** | **2,55 / 2,95** |
| 256³ détaillé | 190 | 3,74 / 3,79 | 4,04 / 6,44 | 8,11 / 9,06 | 6,14 / 7,90 |

Les quatre variantes respectent le budget médian de 16,7 ms. Le 128³ simple
reste pertinent pour limiter la mémoire. En 256³, le détail rapproche le coût
du passage de 8 ms sans changer la silhouette de face. Le conserver pour
comparaison. Réévaluer le coût avec la composition du moteur avant NEB4.

### Mémoire

La [première passe](../../tools/nebula/volume.js) écrit la densité et les
variations de matière. La seconde intègre l’extinction vers l’amas sur
40 points et écrit le volume éclairé. Les deux textures 3D sont au format
RGBA8Unorm, sans mipmaps. Elles occupent ensemble 16 ou 128 Mio à la préparation,
puis 8 ou 64 Mio en vol après destruction de la première. La cible 1280 × 720
RGBA8Unorm et la copie de lecture du test ajoutent 3,52 Mio chacune.
La fermeture détruit explicitement le volume, les tampons et le périphérique.

| Mémoire totale de la carte (Mio) | Avant | Pic relevé pendant préparation et vol | 800 ms après fermeture |
| --- | ---: | ---: | ---: |
| 128³ simple | 3 048 | 3 078 | 3 048 |
| 128³ détaillé | 3 060 | 3 080 | 3 055 |
| 256³ simple | 3 060 | 3 738 | 3 060 |
| 256³ détaillé | 3 072 | 3 216 | 3 048 |

Ces relevés de `nvidia-smi` toutes les 50 ms incluent les autres programmes
et peuvent manquer des pics brefs. Le pic de 3 738 Mio ne peut pas être imputé
à la seule maquette. La mémoire de la carte revient au niveau de départ ou
en dessous après chaque essai.

### Reproduire

Depuis la racine, avec Playwright, Chromium et un GPU prenant en charge
`timestamp-query`, exécuter `node tools/bench-nebula.js`. L’option `--quick`
échantillonne seulement 60 images par variante. Le [test](../../tools/bench-nebula.js)
enregistre les vingt poses et les temps bruts dans `artifacts/nebula/`.
Sans `nvidia-smi`, seules les mesures de mémoire de la carte sont omises.

## Résultats NEB1 et NEB2

**Les piliers ne sont plus dessinés, ils sont érodés.** Un champ de gaz irrégulier
part avec trois colonnes et seize nœuds denses. Une lumière lointaine le ronge en
douze passes (`erode`, 128³) : ce qu’elle atteint perd une couche, ce qui reste à
l’ombre d’un nœud dense survit. Têtes en surplomb, pic secondaire, crochet du pilier
droit et globules détachés viennent de là. Les deux lots sont menés ensemble : la
forme ne se juge pas sous un éclairage qui la fait ressembler à de la terre.

- **Bords nets de près.** Le volume garde la distance à l’érosion, pas une densité.
  Une pente reste nette entre deux points de la grille, un seuil non. Trois étages de
  plis fins, étirés dans le sens de la lumière, s’ajoutent tant qu’un pixel peut les
  montrer, puis s’effacent en fondu.
- **Lumière.** Une peau de gaz mince brille du côté de l’amas, crème puis bleu-vert en
  s’éloignant. La poussière dessous reste brune et rougit ce qu’elle voile. L’éclat est
  renforcé sur les plis vus par la tranche et à contre-jour : choix artistique.
- **Fond.** Le gaz bleu se concentre autour de l’amas. Le bas tire vers l’ocre, comme
  sur l’image de Hubble. Un nouveau bruit supprime des cassures droites dans le ciel.

**Contrôles** ([test](../../tools/bench-nebula.js), image de Hubble en regard) :

| Contrôle | Résultat |
| --- | --- |
| Amas masqué, vue de face | Le liseré passe de 0,54 % des pixels à 0,002 % |
| Saut de forme ou de détail en vol (451 images) | Plus forte variation : 1,07 fois celle des images voisines (limite 1,6) |
| Pas de calcul cinq fois plus fins, quatre poses | Écart moyen de 0,5 à 1,2 sur 255. Un motif en écailles près de l’œil, à 28 s, a été corrigé |
| Bords du cube, image éclaircie, douze poses de 0 à 13 s | Aucun visible, après correction du halo ocre et du pied des piliers |
| Volume 128³ contre 256³, quatre poses | Écart moyen de 0,8 à 1,7 sur 255 |

Mêmes conditions que NEB0, médiane / 95ᵉ centile en millisecondes :

| Volume | Initial (ms) | Face 0–5 s | Profil 5–15 s | Passage 15–23 s | Poussière 23–30 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 128³ simple | 304 | 4,18 / 4,24 | 4,33 / 7,20 | 6,53 / 7,10 | 5,70 / 6,13 |
| **128³ détaillé** | **342** | **4,60 / 4,75** | **4,85 / 7,63** | **6,97 / 7,51** | **5,82 / 6,42** |
| 256³ simple | 397 | 4,22 / 4,32 | 4,49 / 7,31 | 6,64 / 7,24 | 5,63 / 6,11 |
| 256³ détaillé | 503 | 4,95 / 5,04 | 5,10 / 7,67 | 7,04 / 7,67 | 5,87 / 6,52 |

**Le 128³ détaillé devient le candidat pour l’application** : 8 Mio en vol au lieu de
64, plus 1 Mio de bruit. L’érosion demande 32 Mio de plus, libérés ensuite. Le 256³
reste le réglage par défaut de la maquette. Le temps initial varie d’un essai à
l’autre, de 230 à 790 ms sur les essais de réglage.

## Résultats NEB3

**Chaque étoile sait ce qui la cache.** Le disque blanc et les points du fond laissent
place à 9 000 étoiles dessinées une par une (`starVertex`). Avant de se dessiner, chacune
mesure la poussière entre elle et l’œil. Elle rougit au bord d’un pilier, puis s’éteint
derrière lui.

- **Amas.** Vingt-six étoiles bleu-blanc, serrées au centre, éclairent la scène.
- **Étoiles naissantes.** Cinq points orange, posés à la main juste sous la surface des
  têtes et des flancs, réchauffent la poussière autour d’eux.
- **Jet.** Deux faisceaux fins et noueux partent de la tête de gauche. Chacun finit sur
  un arc de gaz choqué. C’est une évocation, pas un objet mesuré.
- **Poussière traversée.** Le voile informe devient un paquet de filaments sculptés,
  bordés de lumière comme les piliers.
- **Pied des piliers.** La matière s’y déchire en lambeaux et laisse passer l’ocre.
- **Image finale.** La scène est calculée en lumière linéaire (rgba16float), puis
  développée dans une seconde passe, comme dans le moteur.

| Contrôle ([test](../../tools/bench-nebula.js)) | Résultat |
| --- | --- |
| Étoiles suivies pendant cinq secondes de vol | 339 passent de visibles à cachées ; 1036 relevés de rougissement, 0 de bleuissement |
| Amas masqué, vue de face | Le liseré passe de 1,01 % des pixels à 0,009 % |
| Saut en vol (451 images) | Plus forte variation : 1,43 fois celle des images voisines (limite 1,6), à 26,5 s : l’œil sort d’un filament, en fondu sur une dizaine d’images |
| Pas de calcul cinq fois plus fins, huit poses | Écart moyen de 0,2 à 3,2 sur 255, le plus fort dans la poussière à 24 s |

Mêmes conditions que NEB0, médiane / 95ᵉ centile en millisecondes, étoiles et
développement compris :

| Volume | Initial (ms) | Face 0–5 s | Profil 5–15 s | Passage 15–23 s | Poussière 23–30 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 128³ simple | 144 | 5,94 / 6,38 | 6,28 / 9,48 | 9,16 / 10,36 | 10,38 / 12,27 |
| 128³ détaillé | 136 | 6,49 / 7,16 | 6,81 / 9,83 | 9,63 / 12,06 | 12,13 / 14,73 |
| 256³ simple | 228 | 6,12 / 6,73 | 6,54 / 9,67 | 9,21 / 10,42 | 10,08 / 12,34 |
| 256³ détaillé | 202 | 6,86 / 7,50 | 7,24 / 10,09 | 9,74 / 11,92 | 12,07 / 14,85 |

Les étoiles seules coûtent 0,1 à 0,3 ms. Le reste du surcoût vient des filaments, que
le rayon traverse sans jamais s’arrêter.

**Défauts trouvés en route.** Les premiers filaments, trop minces, étaient enjambés par
le calcul : trous et courbes de niveau. Leur distance est maintenant normalisée, leur
épaisseur ajustée, et la lumière de la peau est sommée exactement entre deux points.

**Reste à voir.** Le budget tient à 720p. À 1080p, la poussière dépassera sans doute
16,7 ms : prévoir le calcul à demi-définition déjà utilisé par le moteur (NEB4).

## Résultats NEB4

**Les Piliers de la Création sont la cinquième destination du menu**, dans la page JS,
l’édition Rust/Wasm et l’application native. Les trois lisent le même
[shader](../../shaders/wgsl/nebula.wgsl) et la même caméra, écrite en Rust
([`nebula.rs`](../../crates/gargantua-core/src/nebula.rs)) et recopiée dans `index.html`.

- **Visiter.** On arrive en glissant vers les trois piliers. Glisser tourne autour du point
  regardé, la molette approche, `ZQSD` ou `WASD` avance. L’œil reste hors des colonnes.
- **Cinq plans.** Face, survol guidé de 55 s, entre les têtes, jet, amas. Le survol part de
  la face, passe par le profil, traverse la poussière et monte vers l’amas. Toute touche
  de déplacement, tout geste ou la molette rend la main. La pause le suspend.
- **Entendre.** Un accord large, un souffle qui monte quand la matière est proche, quelques
  notes lointaines. Tout est synthétisé, rien n’est repris du film. Le son s’éteint
  en une seconde environ quand on part.
- **Dire ce qui est vrai.** Le panneau de la vue indique la distance à l’amas, et rappelle que les
  couleurs sont conventionnelles et les faces cachées reconstituées.

| Contrôle | Relevé |
| --- | --- |
| Autres destinations | 60 vues témoins de la scène native, 640 × 360, identiques au bit près à `a329e68` |
| Démarrage de la page JS, sans cache de shaders | 2,4 s avant et après |
| Première visite, page JS | 0,4 s entre le clic et la première image, shaders et volume compris |
| Mémoire | 9 Mo gardés, 40 de plus pendant la préparation |
| Rotation du regard dans le survol | 0,27 rad/s au plus |

Temps par image du survol, rendu natif, halo et étoiles compris, GTX 1070 :

| Définition | Face 0 s | Profil 14 s | Têtes 22 s | Poussière 26,5 s | Amas 55 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1280 × 720 | 7,6 ms | 8,4 ms | 10,7 ms | 14,1 ms | 12,0 ms |
| 1920 × 1080 | 16,8 ms | 18,2 ms | 23,9 ms | 30,9 ms | 26,2 ms |

**Limites.** Le budget de 16,7 ms tient à 720p, pas à 1080p en pleine définition. Là, la qualité
automatique réduit la définition de la matière. Les étoiles, elles, sont toujours
dessinées à la taille de l’image. Les styles Cinéma et Physique donnent la même vue.
Le lien partagé garde la pose dans la page JS seulement, comme pour le Soleil.
Le réglage du nombre de pas n’a pas d’effet ici.

**Défauts trouvés en route.** Les tests ont montré la cinquième carte seule sur une seconde
ligne : la grille du menu a été refaite. L’édition Rust/Wasm affichait « Monter à bord » loin du vaisseau,
depuis VA1. Sept tests GPU ne compilaient plus depuis MA22, à cause de l’ordre des fonctions
dans `scene.wgsl`. Les deux sont corrigés, sans changer un pixel des vues témoins.

**Différence avec la maquette.** Le pied du banc se défait en lambeaux, car la
caméra libre pouvait en voir la coupe d’en dessous. La maquette reste figée comme étude.

## Résultats NEB5

**Les Piliers peuvent se dresser derrière Gargantua**, dans les trois éditions. L’option
« Piliers de la Création (fiction) » est coupée par défaut. Elle rallume le ciel étoilé
s’il est éteint, et le bouton Interstellar la coupe. Un lien la garde avec `pillars=1`.

La lentille étire les colonnes en arcs d’un côté du trou, et en montre une seconde image,
petite et retournée, de l’autre côté. Rien n’est dessiné à la main dans l’image : c’est le ciel qui change.

- **Une fois pour toutes.** Le volume est rendu une fois dans une copie du ciel : le
  cube sans étoiles, celui qui les contient, et l’atlas des étoiles ponctuelles.
  Celles que la poussière cache s’éteignent et rougissent. `scene.wgsl` n’a pas changé.
- **Pas de bord droit.** Le nuage se déchire sur ses bords, et la matière s’amincit avant les
  parois du volume.
- **Pas de cercle dur.** Le bord d’un pilier placé juste derrière le trou devient un
  cercle net, l’anneau d’Einstein. Les piliers sont donc décalés de quelques degrés.
- **Où on les voit.** Surtout de loin et en approche. Depuis le cockpit et près du gaz, ils sont
  presque toujours hors du champ. Le Soleil, la nébuleuse et le trou de ver gardent leur ciel.

| Contrôle | Relevé |
| --- | --- |
| Option coupée | 60 vues témoins, 640 × 360, identiques au bit près à `de5674a` |
| Allumer puis éteindre | Mêmes pixels qu’avant, dans les deux pages et dans le test natif |
| Visite des Piliers (NEB4) | 6 vues identiques au bit près |
| Ciel dans le dos de la caméra | Deux niveaux sur 255 d’écart au plus, étoiles comprises |
| Temps par image, 1280 × 720 | De loin 2,1 ms, en approche 15,7 ms, avec ou sans |
| Première activation, dans les pages | Une image retardée de 0,2 s ; les suivantes de 20 ms environ |
| Mémoire | Environ 100 Mo, rendus quand on coupe l’option (calculé, non relevé) |

Dans l’application native, le panneau d’options passe sous la rangée de plans, qui en
recouvrait le titre, et deux libellés trop longs ne poussent plus leur interrupteur dehors.

Contrôle : `cargo test --release -p gargantua-wgpu pillars`. `PILLARS=1` allume l’option dans `scene_views`.

## Résultats NEB6

**Les Piliers se regardent aussi en infrarouge**, dans les trois éditions. Le bouton
« Infrarouge », au bout de la rangée des plans, ou la touche `X` : en 2,5 s la poussière
devient transparente et dévoile les étoiles qu’elle cachait. Un second appui revient à
la lumière visible.

- **Même place, même forme.** Ni la caméra ni le volume ne bougent. Le survol guidé continue, et
  le fondu avance même en pause. Avec les animations réduites, le changement est immédiat.
- **Ce qui change.** La poussière n’arrête plus qu’un vingtième de la lumière. Les parois virent au
  cuivre, le gaz au bleu. 9 000 étoiles s’ajoutent, dont 90 enfouies dans les colonnes.
- **Une manière de voir, pas un plan.** Le bouton porte un voyant. La touche `J` ne s’y arrête pas.
  Un lien le garde avec `infrared=1`.
- **Dire ce qui est vrai.** Le panneau de la vue précise « Infrarouge, interprété d’après les images de
  Webb ». Les étoiles enfouies sont tirées au hasard, pas relevées sur les images.

| Contrôle | Relevé |
| --- | --- |
| Autres destinations | 60 vues témoins, 640 × 360, identiques au bit près |
| Piliers en lumière visible | 6 vues, 1280 × 720, identiques au bit près à `21a28d6` |
| Temps par image, 1280 × 720, GTX 1070 | Infrarouge 9,0 à 13,7 ms ; lumière visible 8 à 12,5 ms |
| Pendant le fondu, dans les pages | 60 images/s, aucune image de plus de 20 ms |
| Aller puis retour | Même image, à un niveau sur 255 près |

Contrôle : `node tools/test-navigator.js`, `cargo test --release -p gargantua-core infrared`.
`INFRARED=0..1` règle le fondu dans `nebula_views`.

## De la maquette à la visite

| Lot | Dépend de | Effort | Résultat attendu et contrôle |
| --- | --- | --- | --- |
| NEB1 · Formes | NEB0 | L | Têtes en bulbe, cavités, filaments arrachés et globules détachés. Comparer face et profil. Vérifier qu’aucune silhouette ne saute au changement de détail. |
| NEB2 · Lumière | NEB1 | M | Cœur brun sombre, liseré crème ionisé, voile lumineux et gaz bleu en profondeur. Masquer l’amas pour vérifier la disparition du liseré direct. Régler exposition et halo sans modifier les autres vues. |
| NEB3 · Étoiles | NEB2 | M | Amas, étoiles enfouies et jet fin. Suivre une étoile devant puis derrière une colonne et vérifier son atténuation par la poussière. |
| NEB4 · Destination | NEB3 et décision d’intégrer | M | Menu, caméra libre, survol guidé et ambiance originale. Parcourir le même vol dans les pages JS et Rust/Wasm et dans l’application native. Revenir aux quatre destinations actuelles sans résidu sonore ou visuel. |

Le survol guidé reprend les quatre plans de NEB0, puis remonte le long d’une
tête jusqu’à l’amas. L’utilisateur peut à tout moment prendre la main et revenir
à la vue d’ensemble.

## Deux options indépendantes

- **NEB5 · Derrière Gargantua (M, après NEB2 et E2).** Fait ([résultats](#résultats-neb5)).
- **NEB6 · Infrarouge (S, après NEB3).** Fait ([résultats](#résultats-neb6)).

## Ce que le moteur peut réutiliser

| Besoin | Point d’appui existant |
| --- | --- |
| Éclairage précalculé et ombres | [Gaz du disque, MA8](../validation/MATIERE.md#ombres-du-gaz-ma8) et [nuages, PL4](../validation/PLANETES.md#nuages-pl4) |
| Petites structures et détails à distance | [Bruits de matière, PL1](../validation/PLANETES.md#vague-pl1-pl2) et [étoiles, E1](CIEL.md#e1) |
| Ciel lentillé | [Fond diffus, E2](CIEL.md#e2) |
| Destination, caméra et film | [Soleil](SOLEIL.md), [survol guidé, PL13](../validation/PLANETES.md#survol-guidé-pl13) et [film, MA16](../validation/MATIERE.md#film-hors-ligne-ma16) |

Préparer le volume à la première visite. Mesurer le démarrage de l’application
avant et après intégration. Hors vignette du menu, ne pas ajouter d’image aux pages.
Comparer les vues témoins des autres destinations bit à bit avec NEB5 désactivé.
Vérifier sur les mêmes poses que le passage du mouvement à l’arrêt conserve la
forme et la lumière, sans apparition de bandes.

## Repères visuels

Les Piliers de la Création se trouvent dans la nébuleuse de l’Aigle (M16).
Les [observations de Webb](https://science.nasa.gov/universe/nasas-webb-takes-star-filled-portrait-of-pillars-of-creation/)
donnent l’échelle des piliers, environ cinq années-lumière, et montrent les étoiles enfouies. Utiliser la [reconstruction de l’ESO](https://eso.org/public/news/eso1518/)
pour placer le pilier de gauche derrière l’amas NGC 6611 et les autres devant.
Utiliser la [palette de Hubble](https://svs.gsfc.nasa.gov/30774) pour comparer la vue de face.
Indiquer dans la destination que les couleurs sont conventionnelles et que les
faces invisibles depuis la Terre sont reconstituées.
