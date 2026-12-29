# Vaisseau — les détails de près

[Feuille de route](../../ROADMAP.md) · 29 décembre 2026 · [DET1 à DET4](#résultats-det1-à-det4) et [DET5](#résultats-det5) validés dans les trois éditions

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
| 3 | Un pupitre en trois zones, avec interrupteurs et grands écrans | [DET6](#det6--pupitre) | M | À faire |
| 3 | Un moyeu d’amarrage, ses verrous et ses projecteurs | [DET7](#det7--moyeu-bras-et-radiateurs) | M | À faire |
| 3 | La navette de près : tuiles, feutre côtelé, hublots rivetés | [DET8](#det8--coque-de-la-navette) | M | À faire |
| 4 | L’anneau qui s’éloigne derrière le hublot du toit | [DET9](#det9--le-détachement) | L | À faire, après DET7 et DET8 |
| – | Un reflet étiré dans l’objectif | DET10 | S | En option |

Le cockpit a retrouvé de la marge avec DET5 : DET6 peut l’enrichir. Le plan Vaisseau,
lui, dépasse encore le budget de 16,7 ms à 720p : DET7 commence par l’alléger.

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

## DET6 — Pupitre

À gauche, quatre blocs encadrés d’interrupteurs à témoin ambre. Au centre, deux
grands écrans denses, bordés de touches. À droite, la radio, une glissière de
poussée et un clavier. L’écran des moteurs garde sa place, son mot et sa lecture en
[gros plan](../validation/VAISSEAU.md#gros-plan-du-pupitre-qa1).

## DET7 — Moyeu, bras et radiateurs

D’abord alléger la coque, qui prend 10 ms à elle seule à 720p, sans changer son
image. Ensuite seulement, ajouter les détails.

Une couronne de verrous autour du port d’amarrage, deux projecteurs, des bras
segmentés par des cerclages sombres, de petits feux fixes sur les modules. Comparer
des radiateurs noirs et clairs sur la même vue avant de choisir.

## DET8 — Coque de la navette

Tuiles de céramique crème, bande thermique en feutre côtelé par blocs, cadres noirs
rivetés autour des hublots. Le nez devient visible depuis le poste de pilotage.

## DET9 — Le détachement

Assis dans la navette, on voit l’anneau s’éloigner et tourner derrière le hublot du
toit, puis le regard descend vers la verrière et le trou noir. Il faut dessiner
la cabine et le vaisseau dans la même image, ce que le rendu ne sait pas encore faire.
