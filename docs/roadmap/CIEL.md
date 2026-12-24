# Chantier E : ciel physique (novembre 2026)

But : rattraper puis dépasser le rendu du ciel du portage de Bruneton
([jeantimex/black-hole](https://github.com/jeantimex/black-hole)) sans perdre
Kerr, le cache ni le paquet hors-ligne. Décision du 29 novembre 2026 : **pas de
chemin WebGL2**, ni maintenu ni réintroduit pour ce chantier.

## État de départ

- (Avant E2.) `bakeSky` (`index.html`) estampille 41 411 étoiles (mag ≤ 6,2) dans une
  texture équirectangulaire RGBA16F de 2048 × 1024, avec mips pondérés par
  l'aire des lignes. Une étoile occupe environ 3 × 3 texels, soit à peu près
  0,5° à 2048.
- `background` et `backgroundFoot` (`shaders/wgsl/scene.wgsl`) lisent cette
  texture à la direction d'échappement. Leur LOD vient d'heuristiques
  (`skyFoot`, rabattement de longitude et mip 4,2 près des pôles, flou lié à
  `rMin`), pas de l'empreinte réelle du pixel.
- Le tracé conserve l'intensité spécifique. À convergence de l'accumulation,
  le flux total d'une tache de texture est donc déjà amplifié par la lentille,
  mais comme une source étendue de la taille d'un texel. Une étoile amplifiée
  devient une tache ou un arc large, pas un point plus brillant. En Cinéma,
  `background` assombrit en plus le ciel près de l'orbite des photons
  (`1 − 0,58·…`), à l'inverse de l'amplification.
- Le baking ne corrige pas `cos(lat)` : une étoile proche d'un pôle a un flux
  sur la sphère plus faible qu'à l'équateur pour la même magnitude.
- La caméra géodésique applique l'aberration (`launchPhoton`), mais pas le
  décalage de fréquence ni l'intensité du ciel (`g`). Le disque, lui, les
  applique.
- Le disque est animé avec le même `time` pour toutes ses images : pas de
  retard de propagation entre image primaire et secondaire.

## E1

**Étoiles ponctuelles amplifiées par la lentille.**

1. Construire une grille d'étoiles sur 6 faces de cube (une étoile par
   cellule : flux RGB et position sous-cellule). Compter et traiter les
   collisions.
2. Séparer le fond diffus (Voie lactée) des étoiles ponctuelles.
3. Dans le fragment shader, au niveau supérieur (flot uniforme), dériver la
   direction d'échappement (`dpdxFine`/`dpdyFine`) pour obtenir le jacobien
   pixel → ciel. Projeter chaque étoile voisine en pixels, l'étaler sur une
   PSF normalisée et diviser par l'angle solide source du pixel :
   l'amplification vient de ce rapport, sans facteur ajouté.
4. Revenir à la texture actuelle quand le quad 2 × 2 n'est pas entièrement
   échappé (horizon, disque opaque, bord d'image) ou quand l'empreinte couvre
   trop de cellules (rayons démagnifiés). Le passage doit être continu.
5. Couvrir aussi le tracé du cache (`rcTraceRay`) ; le repassage d'ombrage
   réutilise la couleur du ciel stockée.

Acceptation : le flux total d'une étoile non lentillée est le même qu'avec la
texture, à 2 % près, et les étoiles restent des points à toute distance. Près de
l'anneau d'Einstein, le flux suit l'amplification attendue pour une lentille
de Schwarzschild (fixture CPU). Image identique quand le mode est coupé. Le
coût GPU sur la GTX 1070 est mesuré, avec 15 % proposés comme cible.
Le mode ponctuel est actif par défaut. `?pstars=0` rétablit la texture sur tout le champ ([mesures](../validation/E1.md)).
Grille de 6 × 256² cellules : à 512, l'empreinte de recherche dépassait le seuil
de repli sur une grande partie du champ.

## E2

**Fond diffus sans artefact polaire et flux corrigé.**

1. Corriger le flux des étoiles selon `cos(lat)` (ou rendre E1 seul
   responsable des étoiles brillantes).
2. Remplacer le rabattement de longitude et le mip forcé aux pôles par une
   projection sans singularité (cubemap ou correction équivalente) pour le
   fond diffus.
3. Choisir le LOD d'après l'empreinte réelle (dérivées d'E1) plutôt que par
   `skyFoot` ; garder `skyFoot` si le résultat est meilleur, preuves à l'appui.

Acceptation : capture d'un pôle céleste sans croix ni flou forcé ; flux par
bande de latitude constant à 1 % sur une fixture à magnitude uniforme.
Fait par une cubemap. Le niveau de détail suit maintenant l’empreinte des
rayons, avec `skyFoot` en repli ([validation E2](../validation/E2.md)).

## E3

**Doppler et intensité du ciel pour l'observateur.**

1. Calculer `g = ν_obs/ν_∞` du photon du ciel : énergie locale sur énergie à
   l'infini, pour l'observateur réellement utilisé (statique, ZAMO, géodésique
   avec `beta`).
2. Étoiles : convertir l'indice B−V en température, la décaler (`T·g`), et
   multiplier la radiance par `g⁴`. Fond diffus : même loi sur une
   température effective documentée.
3. Garder le réglage Doppler existant comme interrupteur commun disque et ciel.

Acceptation : à `g = 1`, image inchangée. Observateur statique à r = 5 Rs :
radiance du ciel × 1,25² = 1,5625 (`g = 1/√(1 − 1/r)`). En caméra géodésique, le
ciel avant est plus bleu et plus brillant, et l'arrière plus rouge et plus
sombre, avec des valeurs vérifiées par une fixture CPU.
Implémenté et mesuré sur le GPU ([validation E3](../validation/E3.md)).

## E4

**Retard de propagation sur le disque.**

1. Accumuler le temps de coordonnée le long du rayon : intégrer `dt/dλ` en
   Kerr ; utiliser ou ajouter un canal de temps dans les tables Schwarzschild.
2. Animer le disque à `time − Δt` à chaque traversée.
3. Vérifier la compatibilité avec le cache, qui ré-ombre à temps variable.

Acceptation : l'image secondaire est décalée d'un délai égal à la référence
CPU, à 1 % près, sur une fixture Schwarzschild. Aucune couture visible entre
images d'ordres différents ; coût mesuré.
Implémenté dans le tracé direct et les deux formats de cache ([validation E4](../validation/E4.md)).

## E5

**Catalogue plus dense.**

1. Construire un extrait (Hipparcos/Tycho-2 ou Gaia) jusqu'à mag ≈ 9–10,
   avec licence et attribution vérifiées.
2. Le garder compatible avec le paquet hors-ligne, avec un plafond proposé
   de 8 Mo compressés.
3. Alimenter la grille E1 avec plusieurs étoiles par cellule si nécessaire,
   ou avec des niveaux de détail.

Acceptation : densité visible accrue sans hausse du coût GPU au-delà de la
cible d'E1 ; démarrage à froid mesuré (Worker et IndexedDB, F2).
Implémenté avec le catalogue HYG v4.0 et deux niveaux de détail ([validation E5](../validation/E5.md)).

## E6 (optionnel)

**Sonde en orbite lentillée.** Un petit objet sur une géodésique de genre
temps, dont les images multiples sont visibles. Pédagogique.

1. Sphère opaque et lumineuse (rayon 0,3 Rs) sur une orbite circulaire de
   rayon `probeR` (12 Rs par défaut). Inclinaison `probeInc` en
   Schwarzschild ; plan équatorial en Kerr, où l'orbite circulaire est exacte.
2. Position au temps retardé, avec le temps de propagation d'E4 ; décalage
   `g` de l'émetteur en orbite (`diskG`), radiance en `g⁴` et couleur décalée.
3. Le mode remplace les tables de Schwarzschild par l'intégration et coupe
   le cache de rayons, qui ne connaît pas la sonde.

Acceptation : mode coupé identique ; sur GPU, rayons touchés identiques à un
oracle CPU indépendant, deux images au moins derrière le trou noir, luminance à
3 % ; coût mesuré. Fait ([preuve](../validation/E6.md)).

## E7

**Étoiles ponctuelles dans le rendu Kerr par faisceaux 2 × 2.** Le mode
`bundles` trace quatre sous-rayons par pixel. Ils écrasaient les globales du
ciel, ce qui obligeait à revenir à la texture sur tout le champ.

1. Remettre `gSkyW` à zéro avant chaque sous-rayon et appeler
   `skyQuadStars` après chacun : le même sous-rayon dans les pixels voisins
   donne un jacobien d'un pixel, et la PSF est évaluée à son décalage.
2. `kerrOn()` dépend du pixel en comparaison : la boucle des sous-rayons
   sort de sa branche pour que les dérivées restent en flot uniforme.

Acceptation : image des faisceaux proche de celle du rayon unique, avec les
étoiles en points et non en texture ; surcoût mesuré sur la GTX 1070.
Fait ([mesures](../validation/E7.md)).
