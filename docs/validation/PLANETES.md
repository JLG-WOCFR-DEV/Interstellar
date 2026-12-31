# Planètes : mesures

Vues de `scene_views` à 1280 × 720 sur GTX 1070, `TIME=54`, meilleur de plusieurs
passes. Feuille de route : [ROADMAP](../../ROADMAP.md#planètes-en-rotation).

## Temps rendu (PL0)

Chaque partie du shader a été coupée tour à tour. Temps d'une image, en ms :

| Vue | Complet | Sans la planète | Sans le gaz du trou | Air en 1 pas | Demi-image seule |
| --- | ---: | ---: | ---: | ---: | ---: |
| Arrivée, océan | 27,8 | 21,2 | 11,8 | 28,2 | 13,7 |
| Près de la mer | 23,6 | 17,9 | 13,2 | 25,7 | 16,2 |
| Tours de nuages | 21,4 | 17,0 | 8,9 | 21,6 | 12,8 |
| Mer de nuages | 20,0 | 17,5 | 7,7 | 19,7 | 11,8 |
| Arrivée, glace | 27,2 | 20,6 | 11,4 | 28,2 | 15,5 |
| Descente, glace | 16,7 | 6,1 | 13,6 | 17,0 | 9,1 |
| Falaises de glace | 20,4 | 17,8 | 12,4 | 20,7 | 12,3 |

**Ce n'est pas la planète qui coûte, c'est le trou derrière elle** : son gaz prend 8 à
16 ms, la planète 2,5 à 6,6 (10,6 pour la descente sur la glace). Environ un tiers à la
moitié du temps va aux pixels recalculés en taille réelle.

Deux changements :

- **La planète n'est plus cherchée une fois rencontrée.** Près du sol, chaque pas vers
  le trou la cherchait encore et se raccourcissait pour elle.
- **Le trou vu à travers l'air est jugé comme sans air** (`fsFill`) : il suivait la
  tolérance du sol, deux fois plus stricte, et ses arcs étaient recalculés.

| Vue | Avant | Après | Écart à l'image pleine : avant | après |
| --- | ---: | ---: | ---: | ---: |
| Ras des vagues | 17,3 | 15,0 | 0,44 | 0,47 |
| Près de la mer | 23,6 | 20,1 | 0,45 | 0,51 |
| Tours de nuages | 21,4 | 17,4 | 0,51 | 0,68 |
| Mer de nuages | 20,0 | 16,1 | 0,74 | 0,90 |
| Falaises de glace | 20,4 | 18,6 | 1,39 | 1,41 |
| Arrivée, océan | 27,8 | 27,9 | 0,68 | 0,68 |

(Écart moyen sur 255, une image sans accumulation.)

Les deux arrivées ne gagnent rien : elles coûtent ce que coûte le gaz vu de près, comme
la vue rasante. En « Auto », le pilote y baisse la résolution.

Essayé et abandonné : tolérances plus larges (1,5 ms au plus, image moins fidèle),
lectures de la nappe plus espacées (0,3 ms, écart doublé), intégration plus lâche
(rien), arrêt des rayons dès que les premières couches de gaz sont opaques (0,5 à
2,3 ms, pour un tracé en deux temps bien plus compliqué).

## Vague (PL1, PL2)

But : une montagne d'eau sombre, comme dans le film, et non un rouleau de plage.

- **Nouveau bruit précalculé** (`cells` dans `noise.wgsl`, texture 64³) : distance à la
  cellule la plus proche, arêtes entre cellules, billes rongées. Il sert à l'écume et aux
  embruns ; les nuages et la glace le prendront ensuite.
- **Face** : eau sombre gris-vert, clapots qui la gravissent (`waveSkin`), ciel qu'elle
  voit à moitié. Le jade reste à la lèvre, où l'eau est mince.
- **Écume** : longs filets fins rassemblés en traînées (`waveLace`), dentelle seulement
  en crête et là où la lèvre retombe. Devant la vague, la mer est lisse et reflète le mur.
- **Embruns** : par rafales le long de la crête. Au-dessus de la ligne d'ombre ils
  s'allument devant le disque ; au pied, ils restent gris. Le bord vertical a disparu.
- **Air** devant la vague dans son ombre : c'est lui qui la délavait.
- **Contour** : un rayon qui frôle la crête en prend une part (`waveRim`), et le dos
  tourne en lèvre sans marche.

| Vue | Avant | Après |
| --- | ---: | ---: |
| Ras des vagues | 15,0 | 15,4 |
| Près de la mer | 21,6 | 20,4 |
| Tours de nuages | 17,4 | 17,3 |
| À trois hauteurs de la vague | 12,0 | 12,9 |

(ms, meilleur de deux séries alternées ; une seule pour la dernière ligne.)

Vues du trou (large, approche, rasant, survol, bord, vaisseau, cockpit) identiques au bit
près. Descente de 0,16 à 0,02 rayon : pas de couture sur la vague.

Vu et laissé pour PL4 : une trame fine sur les nuages à mi-distance et sous la couche,
présente avant ce lot, et une ligne claire là où les nuages passent derrière la mer.

Écarté : un disque plus ambré pour toute la planète (`PLANET_SUN` à 1,03 / 0,92 / 0,76).
Les blancs jaunissent sans que l'image gagne en contraste.

## Nuages (PL4)

- **Étages** : une nappe basse, et des tours qui en sortent là où la masse est forte
  (`cloudHigh`). Les vents et les cyclones dessinent les bords ; les cellules ne font que
  les têtes et les volutes, et s'effacent vues d'orbite.
- **Ombre portée** : deux lectures vers le disque, plus la colonne au-dessus du point. Les
  bras du cyclone et le dessous des nuages en sortent.
- **Marche** (`cloudDeck`) : grands pas dans l'air clair, courts près des nuages, plus
  longs avec la distance, le bruit étant lissé à la taille du pas. Le tirage aléatoire par
  pixel a disparu, et avec lui la trame à mi-distance.
- **Demi-image** : tolérance du sol portée de 0,08 à 0,10.

| Vue | Avant PL0 | Avant PL4 | Après PL4 |
| --- | ---: | ---: | ---: |
| Mer de nuages | 20,0 | 16,3 | 18,4 |
| Près de la mer | 23,6 | 20,3 | 22,4 |
| Tours de nuages | 21,4 | 17,5 | 18,3 |
| Sous les nuages | — | 9,2 | 9,3 |
| Ras des vagues | 17,3 | 15,2 | 14,4 |
| Globe au jour | — | 7,4 | 8,0 |
| Arrivée, océan | 27,8 | 28,3 | 30,1 |

(ms, 1280 × 720, GTX 1070 ; une autre tâche utilisait parfois le GPU, meilleure passe
retenue.) Le critère « pas plus lent qu'après PL0 » n'est donc pas tenu ici : 1 à 2 ms de
plus. Il est ramené à « pas plus lent qu'avant PL0 » près du sol. L'arrivée, elle, prend
2 ms de plus.

Écart moyen à l'image pleine, sur 255, avant et après : globe au jour 1,77 et 1,08 ; mer
de nuages 0,84 et 0,35 ; arrivée 0,68 et 0,82.

Vues du trou et de la glace (arrivée, ras) identiques au bit près. Descente de 0,45 à
0,014 rayon sans couture. Reste, dans la couche, un léger escalier sur quelques petits
nuages isolés au loin.

## Glace (PL5, PL6)

Référence : une image du film sur la planète gelée. Lumière gris-vert, plafond de glace
froissé comme de la roche, sol de cendre noire givrée, brume pâle.

- **Nuages gelés** (`iceCloud`, détails 1 à 4) : plis à crête vive étirés par le vent,
  creux fondus côte à côte, bancs et cannelures sur les parois seulement. Les têtes
  rondes ont disparu. La forme d'ensemble (détail 0), que caméra et vaisseau recopient,
  n'a pas changé.
- **Creux** : une lecture vers l'extérieur dit si le point est enfoui ; il s'assombrit et
  laisse moins passer la lumière.
- **Sol** : gravier noir, givré par la pente, par congères, par plaques puis grain par
  grain. Chaque échelle s'efface avant d'atteindre le pixel. Lames de glace sur les
  glaciers.
- **Brume** : poussière de glace posée au sol, sur 0,003 rayon.
- **Crête** : une lamelle se détachait des collines, la marche sautant par-dessus. Pas du
  sol ramené de 0,75 à 0,55, jusqu'à 140 pas au lieu de 110.

| Vue | Avant | Après |
| --- | ---: | ---: |
| Entre les falaises, vaisseau | 18,7 | 16,6 |
| Au sol, vaisseau | 17,3 | 18,5 |
| Ras du sol | 15,9 | 15,9 |
| Falaises | 15,6 | 15,8 |
| Plaques | 17,9 | 18,8 |
| Descente | 18,3 | 13,8 |
| Arrivée, glace | 30,7 | 28,2 |
| Globe | 4,5 | 4,6 |

(ms, 1280 × 720, GTX 1070, meilleure de deux à cinq passes alternées. Une autre tâche
utilisait le GPU jusqu'à 76 % : seules les différences entre colonnes comptent.) Deux vues
prennent environ 1 ms de plus : le givre fin fait recalculer plus de pixels en pleine
définition. Le critère « pas plus lent qu'avant PL0 » y est donc manqué de 5 à 7 %.

Vues du trou (sept) et de l'océan (neuf) identiques au bit près. Descente de 1,35 à 1,036
rayon : pas de couture. Écart moyen à l'image pleine, sur 255 : au ras
du sol 1,7 (1,6 avant), descente 1,0 (1,4 avant), falaises 2,6 (1,2 avant).

Le test `the_core_knows_the_ice` trouve toujours la caméra hors de la glace, avec tous les
reliefs. `lands_render_natively` compare désormais glace et océan pixel par pixel : les
deux vues sont devenues presque aussi claires l'une que l'autre.

Reste pour PL7 : vue de loin, la planète ressemble encore à du marbre.

## Eau (PL3)

- **Vagues de vent** (`seaSkin`) : neuf trains qui se croisent, de la houle à la ride.
  Chacun s'efface avant le pixel, compté tel qu'il s'allonge sur l'eau rasante ; ce qui
  s'efface élargit le reflet. Un premier essai à crêtes vives donnait des dunes : les
  ondes sont rondes et plates.
- **Traînée du disque** (`seaGlitter`) : la mer reflète l'anneau, en colonne brisée sous
  le trou, et reste bleue à côté. Au loin elle renvoie moins qu'un miroir.
- **Brume** : allégée devant la mer, dont elle blanchissait les creux.
- **Écume** au pied de la vague : flocons et miettes, au lieu d'un filet régulier.
- **Arrondi** : près de l'eau, la ligne de vue part de la caméra, comme déjà pour la
  glace. Les rides fines tremblaient d'une image à l'autre.

| Vue | Avant | Après |
| --- | ---: | ---: |
| Au large, vaisseau | 18,4 | 18,6 |
| Devant la vague | 12,2 | 12,7 |
| Près de la mer, vaisseau | 14,3 | 14,6 |
| Près de la mer | 22,0 | 21,9 |
| Ras des nuages | 13,4 | 13,6 |
| Arrivée, océan | 29,6 | 30,4 |

(ms, 1280 × 720, GTX 1070, meilleure de deux ou trois passes alternées.)

D'une image à la suivante, la mer lointaine change moins qu'avant : 0,21 contre 0,38 sur
255. Vues du trou (sept), de la glace (quatre) et globe de l'océan identiques au bit près.
Descente de 1,30 à 1,0015 rayon sans couture.

Écarté : le fond de sable vu à travers l'eau. Le disque est trop bas sur l'horizon, il ne
se distinguait presque pas. Les hauts-fonds restent visibles d'en haut.

## Corrections (PL12)

Cinq signalements vérifiés sur le code et à l'image avant d'y toucher.

- **Couture du sol gelé** : côté nuit, au méridien 180°, le givre se coupait net sur une
  ligne verticale, là où la longitude saute de π à −π. Les bruits étirés le long des
  parallèles comptent désormais un nombre entier de tuiles par tour (sol, neige soufflée,
  vagues). Coût nul. La même coupure n'était pas visible sur la mer.
- **Horizon** : près du sol, le tir se décide avec le rayon parti de la caméra, mais la
  lumière du fond suivait encore l'ancien calcul. Un seul résultat pour les deux.
- **Vagues près des pôles** : les longitudes s'y resserrent, le filtre en tient compte. Les
  vagues y restent étirées, à reprendre en PL9.
- **Relief du sol gelé** : la pente ajoutée à la normale reste dans le plan du sol.
- **Touches** : M se lit à la lettre et non à la place de la touche (en AZERTY, l'édition
  JS ne répondait pas). Flèches et +/− tournent et rapprochent dans toutes les vues, comme
  dans les éditions Rust ; un appui y tournait de 40°, il tourne de 6° partout.

Vues près du sol, avant puis après (ms, meilleure de quatre passes) : mer 22,1 et 22,1,
ras des nuages 13,9 et 13,7, falaises 15,4 et 15,4, sol gelé 15,1 et 15,8.

## Les deux globes (PL7)

Repères : les deux vues du film prises d'une orbite (nuages fissurés, eau presque noire,
lumière rasante du disque).

**Océan**

- **Nuages fissurés** : les troisième et quatrième octaves des nappes sont pliées et
  renforcées (`cloudPuff`). Elles se fendent en bancs, avec l'eau sombre entre eux ; les
  bras des cyclones prennent du relief. Aucune lecture de plus.
- **Œil du cyclone** : un entonnoir au bord irrégulier, ceint des plus hautes tours, avec
  des nuages bas au fond et l'ombre du mur du côté du disque.
- **Voile de cirrus** (`cloudVeil`, prévu en PL8) : des fils peignés par les vents, au-
  dessus des nappes. Vu de la mer, l'anneau brille au travers. Il s'efface de profil, où
  sa coque traçait une ligne dans le ciel. Coût mesuré nul.
- **Eau** plus sombre, hauts-fonds moins turquoise, reflet du disque plus net.
- **Aube** (`planetDawn`) : nuages, voile et mer se dorent là où le disque est bas. L'air
  n'est pas teinté. Un premier réglage plus cuivré donnait des nuages couleur de sable.

**Glace**

- **Ombres et plis** : de loin, les plaques portaient leur ombre à 20 % seulement ; elle
  est désormais presque entière. Le vent a laissé de longs plis que la lumière basse
  révèle.
- **Failles** sombres et bleues, au tracé brisé : la forme des plaques change donc aussi
  de près, dans le shader, `ice.rs` et `index.html`. Le canyon de la vue « Falaises » est
  plus étroit. Les deux octaves fines sont tournées : elles s'alignaient en rangées.
- **Givre** : ce qu'un pixel ne contient pas s'efface vers sa moyenne.

| Vue | Avant | Après |
| --- | ---: | ---: |
| Globe, océan | 5,3 | 6,0 |
| Côté jour | 8,4 | 9,5 |
| Arrivée, océan | 30,2 | 31,1 |
| Près de la mer | 22,0 | 22,6 |
| Près de la mer, vaisseau | 14,6 | 14,8 |
| Ras des nuages | 13,6 | 14,3 |
| Tours d'orage | 18,3 | 18,7 |
| Au large, vaisseau | 18,5 | 18,8 |
| Globe, glace | 4,8 | 5,7 |
| Arrivée, glace | 27,9 | 30,6 |
| Descente | 13,9 | 13,9 |
| Falaises | 15,8 | 15,6 |
| Ras du sol | 16,1 | 16,0 |
| Au sol, vaisseau | 16,4 | 16,5 |
| Entre les falaises, vaisseau | 16,8 | 13,7 |

(ms, 1280 × 720, GTX 1070, meilleure de trois ou quatre passes alternées ; une autre tâche
utilisait le GPU par moments.) L'océan paie 0,2 à 0,7 ms près de l'eau. L'arrivée sur la
glace paie 2,7 ms : ses contrastes font recalculer plus de pixels en pleine définition. La
tolérance de la glace passe de 0,160 à 0,180 pour garder les vues au sol à leur temps :
l'écart moyen à l'image pleine y passe de 1,6 à 1,8 sur 255 ; il baisse à l'arrivée et
entre les falaises.

Vues du trou (sept) identiques au bit près. Descente de 1,60 à 1,018 rayon sur les deux
planètes, à travers le voile : pas de couture. Les images du menu des deux planètes sont
refaites.

Reste : au bord des petites nappes, vues de l'orbite, une découpe encore un peu nette ;
les pôles (PL9).

## Le trou gardé d'une image à l'autre (PL11)

Près d'une planète, l'essentiel du temps passait dans le trou derrière elle. Mesure de
départ, en le supprimant : 8 à 13 ms de gagnées dans presque toutes les vues avec du ciel.
Seconde mesure : trois images plus tard, le gaz n'a presque pas changé à l'écran, car il
file le long de ses propres traînées ; tout l'écart vient des étoiles.

**Ce qui est fait** (`fsHole`, `fsHoldHalf`, `fsHold` dans `scene.wgsl`, `hold.rs`,
`heldFrom` dans `index.html`)

- À chaque image, **un rayon du trou sur quatre** est retracé, en demi-résolution et sans
  la planète. Les trois autres sont repris de l'image précédente, là où ils regardaient la
  même direction. La planète, elle, est calculée en entier à chaque image.
- **Les étoiles restent exactes** : la caméra tourne avec la planète autour du trou, donc
  le ciel derrière une direction tourne du même angle.
- **En pleine définition**, un pixel ne retrace le trou que là où les rayons gardés ne
  s'accordent pas : arcs fins, bord de l'ombre, horizon.
- Tout est retracé après un saut : plus de 0,06 de temps du disque entre deux images, plus
  de 0,004 rayon du trou de déplacement, autre vue, autre taille.
- S'applique jusqu'à 5 rayons de la planète. Une image de la planète renvoyée par le trou
  n'est jamais gardée : ces pixels sont tracés en entier.
- Le réglage « Cache de rayons » le coupe. Le film hors ligne et les images seules ne
  l'utilisent pas : elles ne dépendent que de leur instant.

| Vue | Tout retracé | Trou gardé | Écart moyen (sur 255) |
| --- | ---: | ---: | ---: |
| Arrivée, océan | 31,9 | 28,3 | 0,15 |
| Arrivée, glace | 31,1 | 25,7 | 0,17 |
| Près de la mer | 23,9 | 18,4 | 0,04 |
| Tours d'orage | 19,5 | 15,2 | 0,08 |
| Au large, vaisseau | 19,2 | 15,5 | 0,07 |
| Plaques de glace | 17,9 | 14,3 | 0,08 |
| Falaises | 16,0 | 13,0 | 0,07 |
| Près de la mer, vaisseau | 15,5 | 13,0 | 0,02 |
| Devant la vague | 15,2 | 12,7 | 0,02 |
| Ras des nuages | 14,7 | 12,1 | 0,07 |
| Descente, glace | 14,0 | 12,0 | 0,17 |
| Lever | 12,7 | 9,5 | 0,11 |
| Sol gelé (deux vues) | 16,3 et 16,8 | 16,2 et 16,5 | 0,00 |
| Côté jour | 9,7 | 10,5 | 0,01 |

(ms, 1280 × 720, GTX 1070, vue qui avance à 60 images par seconde, meilleure de deux
passes alternées. L'arrivée sur l'océan a donné 25,9 à 28,3 selon les passes.) Le critère,
4 ms sur une vue face à la mer, est tenu : 5,5.

**Contrôles**

- Vacillement d'une image à l'autre (cinq images de suite, trois vues) : 1,38 contre 1,37,
  1,52 contre 1,47, 2,34 contre 2,30.
- Caméra qui tourne, 30 images par seconde, image à l'arrêt après 48 passes : écart moyen
  de 0,01 à 0,36.
- Sept vues du trou identiques au bit près.
- Tests : `tools/test-held-hole.js` (JS), un test GPU et trois tests de calcul en Rust.

**Trouvé en chemin** : à l'arrêt, le petit décalage qui lisse les bords change à chaque
image. Les rayons gardés ne tombaient plus sur une même grille, et tout était retracé. La
demi-image reste donc fixe ; seuls les pixels tracés en pleine définition sont décalés.

Essayé et retiré : garder aussi un liseré du trou derrière les bords de la planète (aucun
gain mesuré). Les 4 ms qui restent au trou vont à ses arcs fins.

## Le temps qu'il fait (PL8)

**Pluie et rayons** (`planetRain` dans `scene.wgsl`)

- Sous les nuages, chaque averse est une colonne à part, portée par les vents, traînée en
  biais et rayée de stries. Le rayon calcule d'un coup son passage au plus près de
  chacune : la pluie ne dépend pas d'un pas de marche, donc ni grain ni bandes.
- La brume perd la lumière du disque là où un nuage la lui cache. Le ciel sous les nuages
  y gagne du contraste, et des rayons descendent par les trouées.
- Les averses s'effacent près de l'œil : la pluie reste au loin. Tout s'éteint en montant
  au-dessus des nuages.

**Neige** (`snow.wgsl`, module à part) : 2 600 flocons dans une boîte d'air qui suit la
caméra, chacun un trait aussi long que son chemin pendant un instant de l'œil. Un sur six
est un cristal qui scintille. Elle vole jusque dans les canyons de nuages gelés, s'éclaircit
en montant et n'existe ni au-dessus des plaques, ni en Physique, ni sur l'océan.

**Cockpit au-dessus des planètes** : un plan « Cockpit » de plus pour chacune. La caméra
est le pilote et penche avec le vaisseau. Sur l'océan, des gouttes perlent, ruissellent et
montrent le paysage à l'envers ; dans le canyon, le givre pousse en aiguilles depuis les
montants. L'adresse de l'édition JS garde la place à bord (`&aboard=1`).

| Vue | Avant | Après |
| --- | ---: | ---: |
| Près de la mer | 18,2 | 19,5 |
| Devant la vague | 9,9 | 10,9 |
| Près de la mer, vaisseau | 12,4 | 13,3 |
| Tours d'orage | 14,9 | 15,3 |
| Sol gelé | 15,8 | 15,7 |
| Sol gelé, vaisseau | 16,1 | 16,3 |
| Falaises | 12,5 | 13,0 |
| Entre les falaises, vaisseau | 12,7 | 13,1 |
| Cockpit, océan | — | 18,1 |
| Cockpit, glace | — | 17,0 |

(ms, 1280 × 720, GTX 1070, vue qui avance à 60 images par seconde, meilleure passe sans
autre tâche sur le GPU.) La pluie prend 0,4 à 1,3 ms des 2 à 5,5 rendues par PL11, la
neige 0,5 au plus.

**Contrôles**

- Vues du trou, cockpit de Gargantua, globe, arrivée et descente de la glace : identiques
  au bit près. De l'orbite, l'océan change de 12 sur 255 au plus, sur quelques pixels.
- Tests en Rust : pas de saut dans les averses d'un regard à l'autre ; neige aux bons
  endroits et pas ailleurs ; vitre marquée mais transparente ; le pilote penche sans à-coup
  et tout autre plan quitte le siège. En JS : `tools/test-weather.js`.

**Trouvé en chemin, par ces tests** : les averses débordaient de leur case et s'y
coupaient net ; leurs stries lointaines étaient plus fines qu'un pixel ; la neige manquait
dans le canyon, là où se tient le cockpit de la glace.

Essayé et retiré : une pluie calculée par pas le long du rayon (voile uniforme) ; des
averses bleues ou très denses (elles se lisaient comme des trous dans les nuages).

## Survol guidé (PL13)

Un plan de plus par planète, « Survol guidé », 70 secondes (`tour.rs`, et `seaTour`,
`iceTour`, `tourAt` dans `index.html`) :

- **0 à 16 s** : la face éclairée depuis l'orbite, puis la nuit, ses orages, l'anneau qui
  dépasse du bord ;
- **16 à 34 s** : le trou noir se lève au-dessus des nuages ;
- **34 à 61 s** : descente jusqu'à la mer, devant la plus haute vague du moment ; ou, sur la
  glace, par la plus large trouée entre les nuages gelés, au ras du sol puis dans le canyon ;
- **61 à 70 s** : remontée face à Gargantua.

Le chemin passe par dix places sans s'y arrêter ni les dépasser. Au ras de l'eau, il suit la
vague là où elle est vraiment, même si l'on change la vitesse du temps. La pause le suspend ;
un geste ou une flèche rend la caméra.

**Contrôles**

- Les deux éditions suivent le même chemin (dix places communes, à 3 millionièmes près).
- **Chaque image est comparée à la suivante**, de l'orbite au sol et retour, sur les deux
  planètes (`the_guided_flights_have_no_seam`). C'est la première fois que toute la descente
  est vérifiée en mouvement, et non sur des vues arrêtées.
- Film hors ligne : `--plan ocean` et `--plan glace`.

**Trouvé en chemin, par ce contrôle**, deux défauts d'avant ce lot :

- les embruns de la vague étaient coupés net à 1,9 fois sa hauteur : en descendant sous
  cette limite, la caméra voyait tout le ciel se couvrir en une image. Ils s'éteignent
  maintenant avant ;
- le voile de haute altitude pouvait faire de même à sa traversée : il s'efface près de
  l'œil.

Les vues arrêtées de l'océan changent peu (0,7 sur 255 en moyenne au plus, face à la vague) ;
la glace et le trou ne changent pas.

**Trouvé en regardant le film de la glace** : les flocons y sortaient par trois traits
séparés. Leur vent était porté par des axes qui tournent quand la caméra avance, puis
multiplié par le temps écoulé : chaque pas les déplaçait donc d'autant plus que l'application
tournait depuis longtemps. Le vent est maintenant fixe dans le repère du sol. Contrôle ajouté
à `snow_flies_low_over_the_ice` : dix minutes plus tard, si la caméra bouge d'un cheveu,
97 % des pixels de neige restent en place (5 % avant). Pluie, embruns, mer et poussière,
relus, n'ont pas ce défaut.

## Finition (PL9)

**Les pôles.** Vagues, congères et neige soufflée étaient dessinées en longitude et
latitude : à 77° elles s'étiraient jusqu'à cinquante fois. La planète est maintenant
partagée en ceintures. Chacune a son propre nombre de motifs par tour, donc des motifs de la même taille
partout, et deux ceintures voisines se fondent l'une dans l'autre. La distance à la crête d'une vague est
la vraie distance, y compris dans les calculs du processeur (`sea.rs`, `seaSwell`).

- Test ajouté, `patterns_keep_their_shape_up_to_the_poles` : à douze latitudes, un motif
  n'est jamais plus de trois fois plus long que large par rapport à ce qu'il est à
  l'équateur, et ni le méridien 180° ni le passage d'une ceinture à l'autre ne se voient.
- Il a trouvé un vrai défaut avant livraison : la houle disparaissait au début de chaque
  ceinture.
- La neige soufflée, qui ressemblait à des rubans peints, est faite de fils effilochés
  et s'efface sur les pentes.

**Comparaison au film.** Trois images côte à côte (mer, glace, orbite) :

- la **mer** vue de près était l'écart le plus visible, trop lisse et trop bleue : elle est
  plus grise, plus hachée, et le dos des vagues est plus sombre ;
- le **ciel de la glace** était trop bleu : gris acier ;
- les flocons collés à l'objectif, de grandes taches floues, ne sont plus dessinés ;
- de l'orbite, les nuages de l'océan restent plus roses et plus ronds que les nappes
  fissurées du film. C'est le choix des lots précédents, laissé tel quel.

**Réglage « PC léger »**, au repos et en mouvement (ms, GTX 1070, fenêtre de 1280 × 720) :

| Vue | En mouvement | Au repos |
| --- | ---: | ---: |
| Près de la mer | 4,1 | 5,9 |
| Devant la vague | 2,6 à 2,9 | — |
| Tours d'orage | 3,5 | 4,6 |
| Cockpit, océan | 3,9 | 5,3 |
| Sol gelé | 2,7 | 3,6 |
| Falaises | 3,0 | 4,0 |
| Cockpit, glace | 3,9 | 4,8 |
| Arrivée, océan | 4,4 | 6,7 |
| Arrivée, glace | 4,9 | 6,4 |

**Remplissage en demi-résolution sur la mer**, contre la même image entièrement calculée
(moyenne de deux instants, 1280 × 720). Le seuil de 0,070 est gardé : plus fin, il coûte 1 à 2 ms pour une
différence invisible ; plus large, il arrondit l'écume pour moins d'une milliseconde.

| Seuil | Près de la mer | Devant les vagues | Pixels à plus de 8/255 (vagues) |
| --- | ---: | ---: | ---: |
| 0,040 | 21,6 ms | 15,9 ms | 0,04 % |
| **0,070** | 20,4 ms | 13,8 ms | 0,13 % |
| 0,100 | 20,0 ms | 12,9 ms | 0,21 % |
| 0,140 | 20,3 ms | 13,0 ms | 0,32 % |

**Les sons** suivent les plans ajoutés depuis SON2 (`sound.rs`, `web/sound.js`) :

- dans le cockpit, au-dessus de l'océan, **la pluie bat la verrière** : une trentaine de
  gouttes distinctes par seconde sur un fond plus fin, là où l'eau se voit sur la vitre ; le
  sable, qui n'avait rien à y faire, ne tombe plus que près du trou et sur la glace ;
- à bord, **l'air du dehors est étouffé** : le grondement passe, l'écume et les sifflements
  presque plus. Avant, on les entendait comme sans vitre ;
- au ras de la glace, **la neige siffle** avec le vent.

| Niveau (dB) | Avant | Après | Aigus avant | Aigus après |
| --- | ---: | ---: | ---: | ---: |
| Cockpit, océan | −23,8 | −25,9 | −35,8 | −41,8 |
| Cockpit, glace | −26,6 | −28,3 | −42,6 | −51,9 |
| Ras de la glace | −34,7 | −34,2 | −47,6 | −44,6 |

Cockpit de Gargantua, ras des vagues et falaises : inchangés. Pendant les survols guidés, le
son monte et descend sans à-coup : silence en orbite, premier souffle vers 22 s, le plus fort
devant la vague. Test ajouté : `rain_on_the_glass`. Les niveaux et le spectre sont mesurés sur des
fichiers ; personne ne les a encore écoutés.

**Temps et contrôles.** Les ceintures ne coûtent rien de mesurable : près de la mer 19,6 → 19,5 ms,
sol gelé 15,8 → 15,7, falaises 12,7 → 12,7, mer avec le vaisseau 13,1 → 13,3. Toutes les vues du trou, le
vaisseau, le cockpit de Gargantua et l'océan vu de l'orbite sont
identiques au bit près.

## Le budget des arrivées (PL14)

L'arrivée sur chaque planète montre à la fois un globe entier et le trou : c'étaient les vues les
plus lentes, 25 à 28 ms. Où passait le temps, sur l'océan (27,4 ms) : 10 ms de base, 11 ms pour
retracer le trou en pleine définition sur 15 % des pixels (arcs fins, bords), 6 ms pour la
planète en pleine définition.

**Ce qui est fait** (`fsHoldFill`, `fsHoldSort`, `fsHoldKnown`, `fsHold` dans `scene.wgsl`,
`hold.rs`, `heldFrom` dans `index.html`)

- **Le trou est aussi gardé en pleine définition**, là où la demi-image ne suffit pas : par
  carreaux de 16 pixels, un sur quatre retracé à chaque image.
- **Quand la caméra reste en place**, à plus de 0,25 rayon d'altitude, **toute la lumière du pixel
  est gardée** : la planète, et les bords où le trou seul ne peut pas être repris. Chaque pixel
  a donc au plus trois images de retard, soit 50 ms.
- **Les éclairs ne sont pas gardés** : un nuage qui brille, ou qui va briller, est recalculé à
  chaque image. Sans cela, les carreaux se voyaient dans l'éclair.
- **À l'arrêt complet**, rien de tout cela : l'image s'affine passe après passe, comme avant.

| Vue (ms, 1280 × 720) | Avant | Après |
| --- | ---: | ---: |
| Arrivée, océan | 27,3 à 28,2 | **15,4** |
| Arrivée, glace | 24,9 à 25,3 | **11,8** |
| Arrivée, océan, caméra qui tourne (0,3 rad/s) | 29,0 | 25,5 |
| Arrivée, glace, caméra qui tourne | 26,6 | 22,6 |
| Arrivée, océan, en pause | 32,2 | 25,8 |
| Côté jour | 10,5 | 6,7 |
| Globe, océan et glace | 5,7 et 4,8 | 4,4 et 3,3 |
| Plaques et falaises de glace | 13,9 et 12,7 | 11,8 et 11,1 |
| Tours d'orage | 15,6 | 14,4 |
| Près de la mer | 19,8 | 19,5 |
| Ras des nuages | 8,1 | 9,0 |
| Devant la vague | 11,2 | 11,7 |
| Ras de la glace, cockpits | 15,6 ; 18,1 et 17,0 | 15,5 ; 18,4 et 16,9 |

L'arrivée sur l'océan passe de 55 à 33 ms en 1080p et de 155 à 95 ms en 4K. En réglage léger
(58 pas) : de 18,4 à 13,9 ms sur l'océan, de 19,3 à 12,6 ms sur la glace.

**Deux choses apprises sur la carte graphique**

- Elle calcule les pixels par paquets et attend le plus lent. Mélanger des pixels connus et des
  pixels à retracer annulait presque tout le gain. Une passe très courte les trie donc d'abord,
  **par carrés de 2 × 2** : un voisin manquant dans un carré est calculé quand même. Ce tri seul a fait passer
  l'arrivée sur l'océan de 19,6 à 15,6 ms.
- Un shader qui contient `discard` est exécuté en entier même là où la profondeur est fermée.
  Le tri marque la profondeur, et les passes coûteuses n'en contiennent plus aucun.

La passe des pixels connus est compilée sans le calcul du trou (`holeGiven`). Au tout premier
passage, cache du pilote vide, le trou gardé arrive donc aussi vite qu'avant dans l'édition
JavaScript : 35 s contre 34 s (45 s sans cela). Première image de la page : 2,4 s, inchangé.

**Fidélité**

- Chaque pixel gardé est celui d'une des quatre dernières images entièrement calculées : écart
  moyen de 0,06 sur 255 à l'arrivée, océan, glace et face de nuit. C'est la règle du test, en
  Rust et en JavaScript, avec les mêmes seuils qu'en PL11.
- Aucun bord de carreau mesurable, à 60 comme à 20 images par seconde.
- Caméra qui tourne vite : écart moyen de 0,93, contre 0,67 avant. Les filets fins ont jusqu'à trois
  images de retard. L'interpolation débordait aussi de part et d'autre d'un filet, en points
  sombres ; elle est bornée aux rayons voisins, et le grain est tombé au niveau de l'image de
  référence.
- Les 60 images fixes de contrôle (trou, vaisseau, planètes, cockpits, survols) sont identiques au
  bit près.

Coût : deux textures de plus à la taille du rendu, 33 Mo en 1080p, seulement près d'une planète.

## La fluidité au pilotage (PL15)

Après PL14, une arrivée tenait 60 images par seconde caméra immobile, mais plus dès qu'on tournait
autour de la planète : rien du globe n'était gardé, et une partie du ciel était retracée pour rien.

**Ce qui est fait** (`landBefore`, `landSight`, `keptAt`, `seenBefore`, `rayTurn` dans `scene.wgsl`,
`hold.rs`, `heldFrom` dans `index.html`)

- **Le globe est gardé pendant qu'on tourne** : chaque pixel montre un point de la planète, repris
  là où il était dans l'image précédente. Son altitude est gardée avec lui (sommet d'un nuage, mer,
  glace), et l'aberration est comptée : la caméra suit la planète à 22 % de la vitesse de la
  lumière, ce qui déplace les points de quelques centièmes. Sans ces deux corrections, les nuages
  prenaient 0,3 pixel de retard ; il en reste environ 0,1 au pire. Ni le bord du globe ni les
  éclairs ne sont repris.
- **Le trou est suivi quand la caméra s'en approche ou s'en éloigne**, ce que tourner autour de la
  planète fait toujours : le même rayon courbe est relu là où il passait.
- **Le rayon retracé est le plus ancien de son carré de quatre.** L'ordre était fixe : là où le ciel
  défilait d'un pixel par image, il avançait avec cet ordre et certains rayons n'étaient jamais
  refaits. Une tache de ciel était alors entièrement retracée, et grandissait avec le temps.
- **Un éclair n'est recalculé que là où il se voit** : ceux du côté jour l'étaient aussi.
- **Les arcs les plus fins** (rayons qui traversent trois fois le disque) sont gardés pixel par
  pixel.

Mesures sur GTX 1070, 1280 × 720, horodatage de la carte graphique, 30 s de rotation à 0,3 rad/s,
soit plus d'un tour :

| Arrivée (ms) | Médiane avant | Médiane après | 95ᵉ centile avant | 95ᵉ centile après |
| --- | ---: | ---: | ---: | ---: |
| Océan | 16,2 | **13,5** | 26,3 | **19,6** |
| Glace | 16,5 | **11,7** | 25,5 | **17,4** |

Les 5 premières secondes, le 95ᵉ centile selon la vitesse, avant les deux derniers réglages :

| Vitesse (rad/s) | Océan avant | Océan après | Glace avant | Glace après |
| --- | ---: | ---: | ---: | ---: |
| 0,1 | 26,1 | 19,4 | 23,2 | 16,5 |
| 0,3 | 23,1 | 18,2 | 20,8 | 15,8 |
| 0,6 | 29,2 | 18,7 | 28,6 | 15,8 |
| 1,0 | 31,1 | 18,0 | 29,5 | 15,3 |

En 1080p, en tournant à 0,3 rad/s, la médiane passe de 53 à 34 ms sur l'océan et de 47 à 28 ms
sur la glace ; pas de mémoire en plus. Caméra immobile : inchangé (15 et 12 ms). Ras des nuages :
inchangé (8,5 ms). Près de la mer et devant les tours : 0,2 à 0,3 ms de plus.

Au tout premier passage, cache du pilote vide, dans l'édition JavaScript : première image en 2,4 s,
inchangé ; l'arrivée est gardée après 44 s, contre 42 s juste avant, carte partagée avec d'autres
programmes.

**Fidélité**

- Test natif, écart moyen sur 255 : 0,06 à l'arrivée, 0,50 en tournant à 0,3 rad/s sur l'océan
  (limite 0,5, inchangée). Un cas est ajouté, la glace à 0,6 rad/s : 0,62, limite 0,7. À cette
  vitesse rien n'était gardé avant ; les quatre dernières images ne se superposent plus, et le
  retard du gaz compte alors comme un écart.
- En tournant, la planète perd environ un dixième de son détail le plus fin.
- Les 60 images fixes de contrôle sont identiques au bit près.
- Reste visible à la loupe : de petits tirets dans les filets fins du disque quand la vue tourne.
  Ils existaient avant ; c'est l'objet de MA22.

## La mer de Miller au ras des vagues (PL16)

C'était la vue la plus lente du programme : 20 ms par image à 1280 × 720, au-dessus des 16,7 ms
qu'il faut pour 60 images par seconde.

**Où passait le temps**, chaque passe vidée à son tour : 5,5 ms pour les pixels retracés un à un,
qui ne sont que 5 % de l'image ; 5,6 ms pour les nuages, où un rayon fait 18 pas dont un seul ou
deux touchent un nuage ; le reste pour la mer, la pluie, le trou et le tirage final.

**Ce qui est fait** (`scene.wgsl`)

- **Le contour invisible des nuages n'est plus retracé** (`fillFrom`). Là où un nuage devient tout à
  fait opaque, l'image ne montre rien de particulier, mais ce contour comptait comme un bord et
  chacun de ses pixels était recalculé. Il est comblé quand la lumière est presque la même des deux
  côtés et que le ciel derrière est presque éteint. C'est la règle du gaz ([MA25](MATIERE.md)),
  étendue aux planètes. C'est le plus gros gain.
- **Les rayons traversent l'air clair à plus grands pas** (`planetShade`), d'autant plus qu'ils
  rasent la couche. Le pas s'arrête au plus haut nuage possible à cet endroit.
- **La planète, sa mer et ses nuages ne sont écrits qu'une fois** dans chaque programme
  (`traceWorld`, `planetAhead`). Ils y étaient deux fois, et la mer trois ou quatre.
- **L'image de la planète courbée autour du trou** est laissée à la pleine taille quand le trou est
  gardé (`planetBefore`) : quelques pixels, dont le calcul ralentissait tous les autres.

Mesures sur GTX 1070, 1280 × 720, en marche, passages alternés avant et après :

| Vue (ms par image) | Avant | Après |
| --- | ---: | ---: |
| Mer de Miller au ras des vagues | 20,2 | **16,2** |
| Face à la vague | 14,9 | **13,3** |
| Sous la vague | 13,4 | **11,2** |
| Cockpit au ras des vagues | 12,7 | **12,0** |
| Ras des nuages | 11,9 | **10,9** |
| Mer de nuages | 9,0 | **8,1** |
| Arrivée, océan | 14,9 | **13,6** |
| Océan, côté jour | 7,2 | **5,9** |
| Ras de la glace | 16,5 | **16,2** |
| Autres vues de la glace | 11,6 à 12,6 | 11,4 à 12,5 |

Toutes les vues de planète mesurées passent sous 16,7 ms à caméra fixe. En tournant vite au ras de
la glace, une image prend encore environ 17,7 ms (18,3 avant). Au tout premier passage, cache du
pilote vide, la planète se compile en 9 s contre 16 dans le programme natif.

**Fidélité**

- L'écart avec des nuages parcourus aux pas les plus fins est le même avant et après, caméra fixe et
  pour trois rotations.
- Scintillement en mouvement au-dessus de l'océan et de la glace : inchangé.
- Vues du trou noir, du gaz et du vaisseau : identiques au bit près. Celles des planètes diffèrent
  par des pixels isolés et, vues d'orbite, par le grain des nuages.
- Les tests de calcul de la lumière appellent le tracé du trou sans les planètes : ils déclarent
  maintenant eux-mêmes la texture que seules les planètes lisent. Aucun seuil n'a changé.

**Essayé et écarté**

- Garder d'un pas à l'autre les larges motifs des nuages : 1 ms de plus, pas de moins.
- Un pas arrêté au nuage présent sous le rayon, plutôt qu'au plus haut possible : 0,1 ms de mieux,
  mais des points clairs semés sous un banc de nuages quand la vue tourne.
- Combler des écarts de lumière plus grands : 0,7 ms de mieux, mais des marches au bord des nuages
  lointains.

## Le désert d'Edmunds (PL10)

Une troisième planète, sur l'orbite de l'océan et à sa place : sixième destination des
trois éditions, avec cinq plans (arrivée, survol guidé, ras des dunes, tables de roche,
cockpit).

**Ce qui est fait** (`sandLand`, `sandMarch`, `sandLook` dans `scene.wgsl`)

- **Dunes** : les lignes de niveau d'un bruit, qui courent côte à côte, se courbent et se
  rejoignent. Le versant au vent est long, l'autre raide ; une dune étroite est basse, une
  large est haute. Deux tailles, puis des rides au pied de la caméra.
- **Tables de roche** : de larges bosses taillées en cinq marches, un lit dur sur un lit
  tendre, avec des strates rouille, brunes et crème, des fissures et du sable contre leur pied.
- **Couleurs par provinces** : sable blond, rouge ou cendré ; givre aux pôles.
- **Poussière** en bancs dans l'air, sable qui court au ras du sol, grains devant la caméra,
  film de poussière sur la verrière. Rien de tout cela n'est un grain par pixel.
- **Lumière** : ombres douces d'une source large, reflet des faces claires dans l'ombre,
  crépuscule où seules les crêtes prennent le jour.
- **Son** : un vent sec, un grondement au ras des crêtes, le chuintement du sable.
- Le relief est **calculé**, sans texture ni image ajoutée, hormis la vignette du menu (15 Ko).
- Un seul réglage `world` (`ocean`, `ice`, `sand`) remplace la case « glace » : deux
  planètes ne peuvent pas être actives à la fois. Les anciens liens `ice=1` restent valables.

**Temps de calcul** (GTX 1070, 1280 × 720, carte libre, médiane, deux passages ; même
pose sur la planète de glace)

| Pose | Désert | Glace |
|---|---|---|
| Arrivée (-1,0 ; 0,35 ; 1,9) | 11,4–11,5 ms | 12,0–12,1 ms |
| Descente (2,0 ; 0,3 ; 1,12) | 12,3–12,5 ms | 12,6–13,0 ms |
| Basse altitude (1,9 ; 0,10 ; 1,016) | 10,0–10,2 ms | 13,7–13,8 ms |
| Ras des dunes (1,62 ; 0,55 ; 1,0075) | 13,8–14,1 ms | 14,1–14,4 ms |
| Tables de roche (1,52 ; -0,20 ; 1,009) | 12,8–13,1 ms | 12,1–12,2 ms |
| Au plus bas (1,60 ; -0,2 ; 1,007) | 14,2–14,7 ms | 12,5–13,2 ms |
| Depuis le cockpit (1,46 ; 0,05 ; 1,012) | 13,3–13,6 ms | 16,2–16,6 ms |

Toutes sous 16,7 ms. Le désert coûte 0,6 à 2 ms de plus que la glace près des tables de roche
et au plus bas, moins ou autant ailleurs.

**Fidélité**

- Vues de l'océan, de la glace, du trou et des cockpits : huit vues identiques au bit près.
- Descente de 1,30 à 1,012 rayon, pôle, midi et face nuit : pas de couture.
- Scintillement en tournant (différence seconde moyenne entre trois images, sur 255) : 1,0 à
  1,2 sur le sable, contre 1,2 à 6,0 sur la glace aux mêmes places.
- Au pied de la caméra, les crêtes étaient dentelées : la carte lit une texture par paliers
  de 1/256 entre deux texels. Là où la lumière tombe sur le sable proche, le bruit est relu
  exactement (`noiseExact`), une fois par pixel.

**Essayé et écarté** : roche en cellules (elle ressemblait à des galets) ; pentes par
différences finies (le sable scintillait) ; remplissage aussi large que sur la glace
(les crêtes se cassaient en escalier) ; poussière très serrée en latitude (traînées verticales).

**Contrôles** : `npm run check`, `npm run lint` et `npm test` passent. Suite wgpu : 47 tests
réussis, 3 ignorés (ils se lancent à la main). Suites navigateur : menu, météo des planètes,
sons et édition Rust/WASM. Le désert a été vu dans les trois éditions : page JavaScript,
page Rust et application native. La cadence de l'application native n'a pas été mesurée.

## Tourner vite au ras de la glace (PL17)

C'était la dernière vue connue au-dessus des 16,7 ms : environ 17,7 ms par image quand la caméra
tourne vite au ras de la glace.

**Où passait le temps**, lu passe par passe aux horloges de la carte : 8,3 ms pour l'image à
demi-taille et 5,6 ms pour les pixels retracés, presque tout dans la marche des rayons. Un rayon
faisait 30 à 60 pas pour atteindre un sol tout proche, et plus de 100 vers l'horizon.

**Ce qui est fait** (`scene.wgsl`)

- **Des pas à la mesure de l'angle** (`iceMarch`, `sandMarch`) : un rayon qui rase le sol peut aller
  plus loin qu'un rayon qui plonge. Avant, tous avançaient comme s'ils plongeaient. En hauteur, là où
  les parois sont les plus raides, un rayon rasant garde des pas courts (voir la correction plus bas).
- **Un rayon large par carré de 8 × 8 pixels** (`fsAhead`, `worldAhead`) part devant et note jusqu'où
  la voie est libre ; les 64 pixels partent de là. Cette passe coûte 0,1 à 0,2 ms. Un pixel qui
  partirait de l'intérieur d'un relief recommence depuis la caméra.
- **Sous les nuages gelés** : un rayon loin de la couche ne lit plus qu'un bruit au lieu de six, et
  celui qui la longe avance à plus grands pas (`iceSkim`).
- **Un trait clair courait sur l'horizon** : des rayons à bout de pas comptaient pour des nuages. Il
  a disparu.

Temps de la carte par image (GTX 1070, 1280 × 720, somme des passes), en tournant à 0,6 rad/s :

| Pose sur la glace | Avant | Après |
| --- | ---: | ---: |
| Ras du sol (1,66 ; 0,10 ; 1,005) | 15,9 | **14,0** |
| Au plus bas (1,60 ; -0,2 ; 1,007) | 12,6 | **11,2** |
| Sous les plaques, sans cockpit (1,46 ; 0,05 ; 1,012) | 17,9 | 17,6 |
| Au-dessus des plaques (1,75 ; 0,30 ; 1,035) | **13,5** | 14,2 |
| Plaine vue de haut (0,9 ; 0,6 ; 1,012) | **10,8** | 13,5 |

Les deux dernières prennent 0,7 et 2,7 ms de plus, en restant sous les 16,7 ms. Sur la plaine,
l'ancienne marche s'arrêtait à bout de pas et peignait un faux sol lisse : c'est maintenant le vrai
relief. Sous les plaques, le gain est presque nul et l'image dépasse encore de 0,9 ms les 16,7 ms. Le
désert gagne 0,4 à 0,7 ms près du sol. Ces chiffres laissent de côté l'attente entre deux images : au
chronomètre, sur une carte libre, le ras du sol est passé de 17,3 à 15,7 ms.

**Correction du 31 décembre 2026** : la première version de ce lot, déjà en ligne, supposait qu'aucune
paroi ne monte à plus de 45°. Certains pics sont plus raides : leur sommet disparaissait, et des
morceaux flottaient au-dessus de la crête. Aucun test ne l'avait vu, et les écarts moyens sur toute
l'image le cachaient. Les pas tiennent maintenant compte des parois raides, pour le rayon large comme
pour les pixels, sur la glace et sur le sable ; il en coûte 0,7 ms au ras du sol. Un nouveau test,
`npm run test:ground`, compare les pires carrés de 16 pixels à une marche à très petits pas : 24,0 avec
le défaut, 15,7 après, pour une limite de 20.

**Fidélité**

- Pires carrés de 16 pixels face à une marche de référence (pas bien plus fins), sur 39 vues près du
  sol : 46 carrés s'en écartaient nettement avant ce lot, 19 après.
- Écart moyen à cette référence, sur 255 : 1,52 avant et 1,39 après sous les plaques, 1,25 et 1,01 sur
  la plaine, 1,97 et 1,98 au ras du sol.
- Les écarts entre l'ancienne et la nouvelle image ne se groupent pas au bord des carrés.
- Scintillement en tournant : inchangé, sur la glace comme sur le sable.
- À froid, cache du pilote vide : 17 à 22 s avant comme après dans l'outil de test.

**Essayé et écarté** : un rayon large qui s'arrête au ras des nuages (des carrés plats sur les
parois) ; abaisser le plafond du relief (des crêtes le dépassent) ; une pente de 0,7 ou de 1 pour toutes
les parois (elles coupent les pics) ; une pente lue sous le rayon (sur un plateau, elle ne voit pas la
paroi qui vient) ; lire moins de bruits pour la neige soufflée et le sol (aucun gain mesurable).

**Contrôles** : suite complète (calculs sur la carte, rendu, navigateur, éditions Rust), `npm test`,
`npm run check` et `npm run lint` passent. Aucun seuil n'a changé, un test a été ajouté. Vu dans les
deux pages web ; l'application native partage le rendu Rust et n'a pas été ouverte pour ce lot.

## Un sol qui ne tremble plus (PL18)

Caméra immobile au ras de la glace, le sol changeait d'une image à l'autre, et de plus en plus à
mesure que la scène tournait.

**La cause.** Le shader recalculait la place de la planète autour du trou, à 12 rayons de là, puis la
retranchait de celle de la caméra. Les deux nombres sont presque égaux et arrondis chacun de leur côté :
l'erreur valait une fraction de pixel au départ, puis grandissait avec le temps. Au bout d'une heure sur
la glace, elle pouvait mettre la caméra sous le sol, et le paysage disparaissait.

**La correction.** La place de la caméra vue de la planète est calculée en double précision hors du
shader (`planetEye` dans `index.html`, `planet_eye` dans `camera.rs`), puis envoyée telle quelle
(`eye` dans `struct U`), avec l'angle de la planète sur son orbite. La marche du sol, la neige et
l'occultation du vaisseau s'en servent.

Écart entre trois images de suite, caméra immobile, avant → après (sur 255 ; ce qui reste vient
surtout de la neige, du sable soufflé et des vagues) :

| Temps écoulé dans la scène | Glace | Sable | Océan |
| --- | ---: | ---: | ---: |
| 37 s | 4,7 → 2,0 | 1,1 → 1,0 | 0,8 → 0,8 |
| 10 min | 13,9 → 1,7 | 1,8 → 1,2 | 1,3 → 0,6 |
| 1 h | 29,5 → 1,7 | 2,2 → 1,0 | 1,9 → 0,6 |
| 10 h | 33,2 → 2,0 | 39,5 → 1,0 | 63,7 → 0,7 |

Le temps de calcul ne change pas (13,8 ms au ras de la glace).

**Une mesure à corriger** : en tournant à 0,02 rad/s, la glace semblait scintiller six fois plus que le
sable. Au ras du sol, une telle rotation déplace vite la caméra, et la mesure comptait surtout ce
mouvement.

**Contrôles** : `npm run test:ground` compare deux images de suite après dix heures (7,6 à 27,9 avant,
0,1 à 1,3 après, limite 4), et un test de `gargantua-core` vérifie que la caméra garde sa place. La suite
complète, `npm test`, `npm run check` et `npm run lint` passent. L'application native partage le rendu
Rust et n'a pas été ouverte pour ce lot.
