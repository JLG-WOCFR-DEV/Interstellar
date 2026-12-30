# Vaisseau — les détails de près

[Feuille de route](../../ROADMAP.md) · 30 décembre 2026 · [DET1 à DET4](#résultats-det1-à-det4), [DET5](#résultats-det5), [DET6](#résultats-det6), [DET7](#résultats-det7), [DET8](#résultats-det8), [DET9](#résultats-det9), [DET10](#résultats-det10), [DET11](#résultats-det11), [DET12](#résultats-det12) et [DET13](#résultats-det13) validés dans les trois éditions

**Le modèle à atteindre tient en vingt secondes.** Une
[reconstitution en 3D](https://x.com/coolish/status/2133449115992506742) de la scène
d’amarrage montre l’anneau qui s’éloigne derrière un hublot bordé de petites lampes,
puis le pupitre et la coque claire de la navette. Sa licence est inconnue :
elle sert de référence visuelle, sans reprise d’image, de modèle ni de code.

## Ordre des lots

| Ordre | Ce que l’on verra | Lot | Effort | État |
| --- | --- | --- | --- | --- |
| 1 | Des cadres de vitres nets, à double feuillure, soulignés par un ruban de lampes | DET1 | M | Validé |
| 1 | Un verre qui a vécu : traînées, poussière près du joint, reflets du pupitre | DET2 | S | Validé |
| 1 | Une cabine plus sombre, rasée par la lumière chaude du disque | DET3 | S | Validé |
| 1 | Des tuyères chauffées à blanc et des arêtes dorées à contre-jour | DET4 | S | Validé |
| 2 | La même image du cockpit, calculée plus vite | [DET5](#résultats-det5) | M | Validé |
| 3 | Un pupitre en trois zones, avec interrupteurs et grands écrans | [DET6](#résultats-det6) | M | Validé |
| 3 | Un moyeu d’amarrage, ses verrous et ses projecteurs | [DET7](#résultats-det7) | M | Validé |
| 3 | La navette de près : tuiles, feutre côtelé, hublots rivetés | [DET8](#résultats-det8) | M | Validé |
| 4 | L’anneau qui s’éloigne derrière le hublot du toit | [DET9](#résultats-det9) | L | Validé |
| 5 | Le même vaisseau, calculé plus vite, surtout de près | [DET11](#résultats-det11) | M | Validé |
| 6 | Des arêtes plus calmes en mouvement, et des vues proches plus rapides | [DET12](#résultats-det12) | M | Validé |
| 7 | Un reflet étiré dans l’objectif, face au disque | [DET10](#résultats-det10) | S | Validé |
| 8 | Le vaisseau à mi-distance, aussi fluide que de près | [DET13](#résultats-det13) | M | Validé |

Le cockpit a retrouvé de la marge avec DET5, et DET6 n’en reprend qu’une petite part.
DET7 a allégé la coque, mais le plan Vaisseau dépasse encore le budget de 16,7 ms à 720p :
le décor derrière lui en prend 15,7 à lui seul. [MA23](../validation/MATIERE.md#gaz-sans-ridules-ma23)
en a corrigé l’image, pour environ 1 ms de plus. [MA24](../validation/MATIERE.md#décor-allégé-sans-couture-ma24)
l’a ramené à 12,3 ms. [DET11](#résultats-det11) met le plan entier dans le budget, à 16,3 ms ;
de tout près, il restait de 17 à 20 ms. Avec [DET12](#résultats-det12), les vues au ras de la
coque passent sous le budget ; à mi-distance, il restait jusqu’à 19 ms, que
[DET13](#résultats-det13) ramène à 16,5 ms au plus.

## Règles communes

- Même dessin dans les trois éditions, sans image ajoutée aux pages.
- Aucun détail plus fin que le pixel : il s’efface ou se fond avec la distance.
  `tools/test-cockpit-aa.js` garde ses limites actuelles (160 et 80 pixels).
- Les vues sans vaisseau ni cockpit restent identiques au bit près.
- Coût mesuré sur la GTX 1070 à 1280 × 720, avant et après, en alternance.

## Résultats DET1 à DET4

**DET1 · Cadres.** Un défaut plus ancien passait avant les ajouts : aux angles, les
cadres de deux vitres voisines se coupaient et laissaient des flèches et des
lambeaux. Deux panneaux qui se touchent ignoraient leur arête commune, et la
distance aux vitres était surestimée dans les coins. Chaque vitre appartient
maintenant à un seul panneau et s’arrête à la même distance de tous ses voisins.
Les vitres latérales et celles du toit y gagnent leur forme de pentagone arrondi.
Une bague en biseau, une seconde feuillure et des lampes tous les 15 mm complètent
le cadre. De loin, les lampes se fondent en un trait.

**DET2 · Verre.** Les traînées et la poussière apparaissent face à la lumière et
près du ruban. Les écrans et les touches du pupitre se reflètent deux fois plus
qu’avant, toujours discrètement.

**DET3 · Lumière.** Moins de lumière diffuse, davantage de lumière directe. Elle
sort désormais par la face extérieure de la coque : les feuillures la reçoivent
aussi. Le capot du pupitre prend un reflet long et chaud.

**DET4 · Extérieur.** Le fond des douze tuyères passe du bleu au blanc, le bord
reste bleu. À contre-jour, la lumière du disque enveloppe les arêtes de la coque.

| Contrôle | Résultat |
| --- | --- |
| 60 vues témoins, 640 × 360 | 44 identiques au bit près. Les 16 autres montrent le cockpit ou le vaisseau |
| Scintillement, cockpit à 2,6 m | 149 pixels (< 160), contre 131 avant |
| Scintillement, pupitre à 1,9 m | 63 pixels (< 80), contre 22 avant |
| Coût du cockpit au repos, 720p | 19,9 ms contre 19,2 à 19,7 ms selon les séries |
| Coût du vaisseau au repos, 720p | 25,4 ms contre 25,3 ms |
| Compilation à froid, plan Cockpit (GTX 1070, natif) | 10,3 à 10,5 s contre 10,1 à 10,3 s |

**Limites.** Les radiateurs restent clairs à bande bleue, réglés sur les images
du film ; la reconstitution les montre noirs. Le choix se fera avec DET7. Rendu
jugé sur la GTX 1070 seulement, sur un écran standard.

## Résultats DET5

Le trou noir était calculé sur toute l’image, y compris derrière les parois. La
cabine est maintenant dessinée en premier, à part. Elle ferme les pixels qu’elle
cache, la scène ne lance ses rayons que dans les vitres, puis la cabine est posée
par-dessus (`shaders/wgsl/blind.wgsl`). La première passe, à demi-résolution, garde
une marge autour des vitres pour les pixels qui lisent leurs voisins.

Coût au repos à 1280 × 720 dans l’édition native, GTX 1070, en alternance :

| Vue | Avant | Après |
| --- | --- | --- |
| Cockpit devant Gargantua | 20,2 ms | 11,6 ms |
| Le même, le nez à la vitre | 17,1 ms | 13,4 ms |
| Le même, tourné vers le fond de la cabine | 7,4 ms | 6,2 ms |
| Cockpit au ras des vagues, en marche | 18,6 ms | 12,0 ms |
| Cockpit dans le canyon de glace, en marche | 17,0 ms | 11,1 ms |

Dans l’édition JavaScript, le même plan à 1088 × 612 passe de 17,2 à 9,2 ms.

| Contrôle | Résultat |
| --- | --- |
| Trois cockpits, trois cadrages, au repos et à définition réduite | Identiques au bit près (`the_scene_leaves_out_what_the_cockpit_hides`) |
| Édition JavaScript, cockpit et pupitre | Identiques au bit près (`tools/test-cockpit-aa.js`) |
| Au-dessus d’une planète, l’horizon qui tourne | Au plus 115 pixels sur 230 400 changent de plus de 2 niveaux au bord des vitres ; l’écart avec une image entièrement recalculée baisse un peu |

**Limite.** Vu de l’extérieur, le vaisseau reste à 25 ms : 15 ms de scène et 10 ms de
coque. Mesures faites sur la GTX 1070 seulement.

## Résultats DET6

Le pupitre se lit en trois zones, dessinées à partir de la reconstitution sans en
reprendre d’image ni de modèle.

- **À gauche**, quatre blocs encadrés : pilote, vérins, pression, air. Chacun porte
  quatre interrupteurs en relief, avec une bague peinte, un nom et un témoin ambre.
- **Au centre**, chaque pilote a deux grands écrans bordés de touches. La page du haut
  ne change pas de place ; dessous, dix cuves et leurs tuyaux, puis la navette vue de
  dessus entre deux listes.
- **À droite**, deux postes de radio, un pavé et une glissière qui suit la vraie poussée
  des moteurs.
- **Au-dessus**, le capot gagne une lèvre arrondie, qui prend la lumière du disque.

L’écran des moteurs garde sa place, son mot et sa lecture en
[gros plan](../validation/VAISSEAU.md#gros-plan-du-pupitre-qa1). Les réglages des
interrupteurs et les chiffres des pages du bas sont un décor ; seuls la poussée, la
distance au trou, le ralentissement du temps et le roulis sont calculés.

| Contrôle | Résultat |
| --- | --- |
| Autres vues | 57 sur 60 identiques au bit près ; seuls les trois cockpits changent |
| Vue normale, GTX 1070, 1280 × 720 | 11,7 → 12,0 ms |
| Cockpit sur l’océan, sur la glace | 11,8 → 12,0 ms et 11,4 → 11,5 ms |
| Contre la vitre, dos tourné | 13,7 ms sans changement, 6,2 → 6,3 ms |
| Gros plan du pupitre | 5,1 → 5,9 ms |
| Pixels qui scintillent, vue normale et pupitre | 148 (limite 160) et 69 (limite 80) |
| Première ouverture, sans cache de shaders | Inchangée : l’écart est plus petit que celui entre deux essais |

Au pupitre, le scintillement passe de 63 à 69 pixels. Les limites n’ont pas été
modifiées. Les temps sont le meilleur de plusieurs séries alternées, car la carte servait
aussi à d’autres programmes.

## Résultats DET7

**La coque d’abord allégée.** En mouvement, chaque arête du vaisseau est calculée par
quatre rayons, pour ne pas scintiller. Deux défauts rendaient ce lissage très cher :

- des faces plates entières, vues de biais, passaient pour des arêtes ;
- les pixels voisins attendaient ceux des arêtes, car la carte les calcule par groupes.

Un premier dessin marque maintenant les vraies arêtes dans le tampon de profondeur, un
second les remplit. Les flammes et les balises sont calculées une fois par pixel.

**Puis les détails.**

- **Moyeu** : de chaque côté, un collier, douze verrous d’acier et de petites lampes
  rouges et blanches entourent le port où s’amarre la navette.
- **Projecteurs** : deux paires de lampes, qui éclairent la navette et le collier.
- **Bras** : des cerclages sombres, et des panneaux presque noirs devant et derrière.
- **Modules** : de petits feux fixes aux angles ; une trappe ronde, ses boulons et des
  grilles sur les modules des moteurs, jusque-là nus.
- **Radiateurs** : presque noirs dans un cadre de métal. Comparés aux clairs sur la même
  vue, ils détachent mieux les modules.

| Contrôle | Résultat |
| --- | --- |
| Plan Vaisseau, GTX 1070, 1280 × 720 | 25,1 → 21,8 ms, dont 15,7 pour le décor |
| Près de la coque | 25,5 → 17,2 ms |
| Au plus près | 49,7 → 32,7 ms |
| Allègement seul, vaisseau au repos (64 images) | 611 pixels sur 921 600 changent, d’un niveau au plus |
| Autres vues | 47 sur 60 identiques au bit près ; seules celles où l’on voit le vaisseau changent |
| Scintillement `d_p95` au ralenti, à pleine poussée | 4,43 → 4,79 et 5,28 → 5,64 |
| Démarrage de l’édition JS | Inchangé : 5,2 s pour les deux versions |

Le scintillement est mesuré avec le harnais de MA22, sur dix images et une référence à seize
points au lieu de quatre. Il monte un peu ; sans lissage du tout, il atteint 6,7 au ralenti.

## Résultats DET8

**On peut s’approcher.** La molette s’arrêtait à la hauteur de l’anneau. Elle continue
maintenant à l’intérieur : la caméra glisse du moyeu vers la navette de son côté, et
contourne l’anneau quand elle vole à sa hauteur.

**La coque.**

- **Dessus** : des tuiles crème et une petite plaque ocre. Les hublots sont bordés de
  cadres noirs rivetés, en retrait.
- **Flancs et nez** : du feutre côtelé, par blocs.
- **Ventre** : des tuiles noires.
- **Ailerons** : crème, avec une bande noire et un bout d’acier.
- **Atterrisseurs** : des plaques, des grilles et un hublot, visibles de près seulement.
- **Depuis le cockpit** : le nez dépasse au bas de la vitre, et davantage quand on se penche.

**L’image ne saute pas en chemin.** Les rayons du vaisseau étaient déduits des quatre
coins de son cadre. Or la vitesse de la caméra courbe l’image : l’erreur atteignait
quelques pixels une fois le vaisseau en grand. Chaque pixel a maintenant son propre rayon,
exact, sans coût mesurable.

**Un défaut trouvé au passage.** Dans l’édition web Rust, une vue demandée pendant un
déplacement de la caméra était perdue. Elle arrête maintenant ce déplacement.

| Contrôle | Résultat |
| --- | --- |
| Plan Vaisseau, GTX 1070, 1280 × 720 | 22,6 ms, inchangé |
| Au plus près jusqu’ici (0,055) | 33,2 → 36,3 ms |
| Au plus près de la navette (0,0165) | 36,4 ms |
| Cockpit, avec le nez | 12,2 → 12,2 ms |
| Scintillement `d_p95`, au ralenti et à pleine poussée | 3,86 → 3,21 et 3,93 → 3,50 |
| Passage à la vue rapprochée | 0,38 niveau d’écart moyen de part et d’autre (limite du test : 1) |
| Autres vues | 44 sur 60 identiques au bit près ; seules changent celles du vaisseau et du cockpit |

De tout près, l’image tourne donc autour de 27 images par seconde à 720p sur cette carte.

## Résultats DET9

**Un nouveau plan, « Détachement », juste après « Cockpit ».** On est assis à gauche dans la
navette, les yeux levés vers le hublot du toit.

| Temps | Ce que l’on voit |
| --- | --- |
| 0 à 1 s | La porte d’amarrage de près : joint, boulons, douze lampes, croix de visée. Les verrous claquent, l’air s’échappe |
| 1 à 12 s | La navette descend ; le moyeu, les atterrisseurs puis les modules entrent dans la vitre |
| 12 à 18 s | L’anneau glisse dans la vitre de gauche et passe derrière le montant |
| 18 à 25 s | Le regard descend vers la verrière ; l’anneau reparaît devant l’arche du disque |
| 25 à 160 s | Il rapetisse jusqu’à un point, et la vue reste celle du cockpit |

La tête et la molette restent libres pendant toute la scène, et la pause l’arrête. Avec les
animations réduites, elle commence à 25 s, le regard déjà revenu. Dans les deux éditions web,
le lien garde l’instant (`undock`, en secondes).

**Deux vaisseaux dans la même image.** L’anneau a son propre bloc de données et passe
entre le décor et la cabine. Il ne calcule pas ce que les murs de la cabine cachent : au
plus lourd, la scène est descendue de 21 à moins de 15 ms.

**Les sons.** Verrous, structure, air, pompes : ils viennent des bruits déjà présents, joués
une seule fois.

| Contrôle | Résultat |
| --- | --- |
| Scène entière, GTX 1070, 1280 × 720 | 9 à 14,4 ms selon l’instant (budget : 16,7) |
| Cockpit seul | 11,4 ms, inchangé |
| Apparition de l’anneau, web | 0,1 à 0,4 s après un clic, avant que la navette bouge ; 2 à 4 s à l’ouverture d’un lien |
| Trajet, image par image sur 160 s | Aucun saut ; l’anneau finit à moins de deux pixels |
| Murs de la cabine | Même image au bit près, qu’ils servent ou non à alléger le calcul |
| Autres vues | 60 sur 60 identiques au bit près |

L’air et la poussière qui entourent le vaisseau dans le plan « Vaisseau » ne sont pas
dessinés ici.

## Résultats DET11

**Le plan Vaisseau tient dans le budget.** L’image ne change pas ; seul le calcul est
plus court.

- **Une seule évaluation de la coque à la fois.** La carte graphique recopie la formule de la
  coque à chaque endroit qui l’appelle. Elle l’était dix fois ; elle ne l’est plus que deux :
  une pour la marche des rayons, une pour la couleur, l’usure et l’ombre.
- **Pas de décor derrière la coque.** Le vaisseau se dessine d’abord, dans sa propre
  image. Le décor n’est pas calculé là où il est caché, comme pour le cockpit.
- **Modules repérés par pliage**, sans calcul d’angle.

| Contrôle, GTX 1070, 1280 × 720 | Avant | Après |
| --- | ---: | ---: |
| Plan Vaisseau | 18,4 ms | **16,3 ms** |
| Vaisseau en grand (distance 0,055) | 31,1 ms | **20,2 ms** |
| En chemin vers la navette (0,03) | 29,5 ms | **18,0 ms** |
| Au ras de la navette (0,0165) | 24,7 ms | **17,0 ms** |
| Premier affichage à froid | 2,3 s | **1,6 s** |

Le décor caché ne change rien, au bit près : un test le vérifie à trois distances. Le reste
diffère d’arrondis (au plus 9 pixels sur 921 600 s’écartent de plus de 2 niveaux sur 255). Parmi
les 60 autres vues, 58 sont identiques au bit près, et les deux dernières à un niveau
près sur 13 pixels au plus. De loin, au-dessus des planètes et dans le survol, les temps
ne bougent pas.

De près, l’image dépasse encore le budget de 0,3 à 3,5 ms. Sauter les pièces éloignées
du moyeu n’y a rien gagné : cet essai n’a pas été gardé.

## Résultats DET12

**Au ras de la coque, l’image tient dans le budget, et ses arêtes tremblent moins.** Le vaisseau
se dessine en deux fois : un rayon par pixel, puis quatre rayons pour les arêtes. Cette
seconde passe prenait à elle seule 7 ms, pour environ 4 % de l’image.

- **Une seule boucle par rayon.** Marche, normale, usure et ombre demandent toutes la forme de
  la coque. Elles la demandent maintenant au même endroit du calcul, qui ne contient plus
  qu’une copie de la formule au lieu de deux.
- **Moins de valeurs gardées en mémoire.** Le rayon du milieu se calcule après les quatre
  autres, et la première passe ne garde plus rien pour une seconde couleur.
- **Quatre rayons seulement où il le faut.** Un biseau à peine marqué, vu d’assez loin, n’en demande qu’un.
- **Flammes écartées plus tôt**, sans changer un seul pixel.

| Contrôle, GTX 1070, 1280 × 720 | Avant | Après |
| --- | ---: | ---: |
| Plan Vaisseau (distance 0,14) | 16,2 ms | **15,7 ms** |
| À mi-distance (0,08) | 19,4 ms | **18,7 ms** |
| Vaisseau en grand (0,055) | 20,5 ms | **18,9 ms** |
| En chemin vers la navette (0,03) | 18,1 ms | **16,0 ms** |
| Au ras de la navette (0,0165) | 16,3 ms | **14,3 ms** |

En mouvement, l’écart d’une image à l’autre avec un calcul très fin baisse aux quatre distances
mesurées : de 1 % en grand, de 3 % dans le plan Vaisseau, de 6 % en chemin et de 11 % au ras
de la navette. Parmi les 60 vues témoins, 47 sont identiques au bit près ; les 13 autres montrent
toutes le vaisseau, et n’en diffèrent que par ses arêtes.

**Ce qui reste.** Entre 0,04 et 0,10 de distance, l’image dépasse encore le budget de 1,5 à 2,2 ms. Le décor
y prend déjà 14 ms sans le vaisseau.

**Essais écartés.** Un seuil plus haut de près gagnait 1 ms, mais dessinait des pointillés sur les
arêtes. Partager la peinture entre les quatre rayons, n’en tirer que deux, allonger les pas, ou
faire partir les rayons d’un même point : le gain était trop faible, ou l’image changeait trop.

## Résultats DET10

**Une fine traînée bleue traverse l’image quand Gargantua éblouit la caméra**, comme dans un
objectif de cinéma anamorphique. Elle part de l’arc le plus vif, s’étire à l’horizontale et
s’éteint vers les bords. Elle est active dans l’ambiance Cinéma et se coupe dans les réglages
(« Reflet étiré »).

- **Un vrai flux horizontal.** L’ancien réglage « anamorphique » n’était qu’un flou court, presque
  invisible. Chaque colonne reçoit maintenant la lumière de toutes les autres colonnes de sa ligne.
  Le calcul se fait dans une petite image de 96 × 360, la même quelle que soit la taille de l’écran.
- **Une ligne, pas un voile.** Le disque est si large que sa traînée couvrirait tout. Seules restent
  les lignes nettement plus vives que leurs voisines du dessus et du dessous.
- **Dans le ciel sombre seulement.** Posé sur le gaz orange, le bleu tournait au violet. La traînée
  s’efface donc là où l’image est déjà éclairée : la matière et le vaisseau gardent leurs couleurs.
  Un premier réglage laissait encore des barres bleues sur la coque vue de près, à l’ombre ; il est
  devenu plus strict, et la traînée est coupée à bord, où elle barrait les sièges.
- **Les étoiles n’en tirent pas.** Un point isolé, même très vif, ne compte presque pas.
- **Autour du trou seulement.** Sur les planètes, les nuages éclairés et la glace tiraient des traits
  sans raison. Le Soleil, la nébuleuse et le trou de ver restent aussi sans traînée.

| Contrôle, GTX 1070, 1280 × 720 | Résultat |
| --- | --- |
| Coût | Environ 0,15 ms par image |
| Caméra qui monte et tourne, 24 images | La traînée suit l’arc ; son intensité varie sans à-coup |
| Effet coupé | 60 vues sur 60 identiques au bit près |

Un réglage enregistré avec l’ancien effet ne coupe pas le nouveau.

## Résultats DET13

**À mi-distance aussi, le vaisseau tient dans le budget.** Entre 0,04 et 0,10 de distance, ses arêtes
coûtaient plus que tout le reste de la coque.

- **Un rayon large en éclaireur.** Il part devant chaque carré de 8 × 8 pixels et s’arrête à l’approche
  de la coque. Les rayons du carré commencent là, au lieu de retraverser le même vide.
- **Les arêtes calculées en groupe.** Une carte graphique dessine par blocs de quatre pixels : une
  arête isolée faisait calculer trois voisins pour rien. La première passe marque maintenant ces
  pixels, puis un calcul à part les traite par paquets.
- **Des verrous entiers.** Pendant la première seconde du détachement, un rayon pouvait sauter
  par-dessus les verrous du moyeu et y laisser un triangle brun. La forme leur garde maintenant sa place.

| Contrôle, GTX 1070, 1280 × 720 | Avant | Après |
| --- | ---: | ---: |
| Plan Vaisseau (distance 0,14) | 15,6 ms | **14,8 ms** |
| À mi-distance (0,10) | 16,9 ms | **15,5 ms** |
| À mi-distance (0,08) | 18,6 ms | **16,5 ms** |
| Vaisseau en grand (0,055) | 18,7 ms | **15,6 ms** |
| Plus près encore (0,04) | 19,9 ms | **15,6 ms** |

L’écart d’une image à l’autre avec un calcul très fin ne change pas (0,83, 1,05 et 0,96 niveau aux
distances 0,05, 0,08 et 0,14). Les vues sans vaisseau sont identiques ; les autres ne diffèrent
que par ses arêtes, de 0,02 niveau en moyenne dans le plan Vaisseau.

**Essais écartés.** Partager l’ombre entre les quatre rayons était plus lent. Supprimer le fondu entre
deux arêtes superposées gagnait 0,7 à 1 ms, mais l’image tremblait de 2 à 4 % de plus.
