# D7 — Fond de Voie lactée : étude (12 novembre 2026)

Étude demandée par l'utilisateur pour la décision D7 du
[plan d'amélioration](AMELIORATION-2026-11.md). Aucun fichier n'a été
téléchargé et le rendu n'est pas modifié. Les informations de licence viennent
des pages citées, lues le 12 novembre ; les poids de fichiers convertis sont des
estimations, pas des mesures.

## Situation actuelle

- La Voie lactée est procédurale : `milkyWayRgb()` dans `index.html`, calculée
  sur une carte de 768×384 au plus (0,47° par point) puis interpolée. Sa forme
  est inventée : pas de vraies bandes de poussière, pas de Nuages de Magellan.
- Depuis la suppression du grain (`83b6805`), elle est lisse au repos.
- L'application pèse 630 Ko (`index.html` 304 Ko, `stars.js` 324 Ko) et ne
  charge aucun autre fichier. Elle n'a pas de fichier de licence.
- Les 41 411 étoiles jusqu'à la magnitude 8 sont dessinées en points. Un fond
  qui contiendrait déjà ces étoiles les montrerait deux fois, en taches sous
  les points : c'est le défaut qu'AM8 vient de retirer.

## Sources examinées

| Source | Contenu | Format le plus petit | Licence et crédit | Verdict |
| --- | --- | --- | --- | --- |
| NASA SVS, *Deep Star Maps 2020* (n° 4851), couche « Milky Way background » | Lumière des étoiles Gaia DR2 ; **omet les étoiles Hipparcos et Tycho** (jusqu'à la magnitude 11,5 environ) ; existe en coordonnées célestes et galactiques | Aperçu JPEG 1024×512, 69,6 Ko ; original EXR 4096×2048, 34,7 Mo | Contenu NASA, en général non soumis au droit d'auteur aux États-Unis ; source à citer : « NASA/Goddard Space Flight Center Scientific Visualization Studio », plus le crédit Gaia demandé par l'ESA ; pas d'usage laissant croire à un aval de la NASA | **Recommandée** |
| ESA, *The colour of the sky from Gaia's EDR3*, projection équirectangulaire | Flux et couleur de 1,8 milliard d'étoiles, étoiles brillantes comprises ; coordonnées galactiques | PNG 4000×2000, 17,3 Mo | CC BY-SA 3.0 IGO, crédit ESA/Gaia/DPAC ; le partage à l'identique s'applique au fichier dérivé | Écartée : étoiles brillantes incluses, reprojection nécessaire, licence plus contraignante |
| ESO/S. Brunier, panorama `eso0932a` | Photographie du ciel entier, toutes les étoiles visibles | JPEG 6000×3000, environ 7 Mo | CC BY 4.0 d'après la règle générale de l'ESO, crédit « ESO/S. Brunier » à garder tel quel ; l'original de 800 Mpx n'est pas diffusé | Écartée : toutes les étoiles y sont en taches |

Pages : [NASA SVS 4851](https://svs.gsfc.nasa.gov/4851),
[règles d'usage des médias NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/),
[ESA Gaia EDR3, projection équirectangulaire](https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection),
[ESO eso0932a](https://www.eso.org/public/images/eso0932a/),
[droits d'usage ESO](https://www.eso.org/public/outreach/copyright/).

## Pourquoi la couche de la NASA convient

- Elle est complémentaire du catalogue : aucune étoile jusqu'à la magnitude 8
  n'y figure, donc pas de double compte avec les points.
- Elle existe en coordonnées célestes équirectangulaires, la projection du ciel
  de l'application.
- Elle repose sur des données mesurées : vraies bandes de poussière, bulbe,
  Nuages de Magellan. Le look Physique y gagne un ciel fondé sur des données,
  et le champ d'étoiles inventées `deepStars()` qui y reste pourrait partir.

## Limites et points non vérifiés

- **Un trou entre les magnitudes 8 et 11,5.** Les étoiles Tycho de cette plage
  ne seraient ni dans les points ni dans le fond. Elles sont sous la magnitude
  limite affichée (7,5 en qualité Haute) ; leur lumière cumulée manquerait.
  Effet non chiffré.
- **Netteté.** À 1024 de large, le fond resterait aussi flou qu'aujourd'hui :
  le gain serait la forme, pas le détail. Le détail demande 2048 ou 4096.
- **Dynamique.** L'original est en flottant linéaire. Un JPEG 8 bits d'une
  lueur faible, agrandi par la lentille puis exposé, peut montrer des paliers.
  À tester avant tout choix de format.
- **Licence des données Gaia.** Une page de l'archive ESA cite CC BY-NC 3.0 IGO
  pour les données hébergées. Je n'ai pas établi si cela s'applique à une image
  dérivée publiée par la NASA. Sans conséquence pour un usage non commercial ;
  à vérifier avant tout usage commercial.
- **Aperçu JPEG.** Son nom contient « print » : sa courbe de luminosité n'est
  pas documentée, il peut ne pas être linéaire.

## Intégration : ce que cela coûte

| Variante | Poids ajouté (estimé) | Application |
| --- | --- | --- |
| A. Aperçu 1024×512 tel quel, encodé dans un fichier `.js` | environ 95 Ko | 630 → 725 Ko |
| B. 2048×1024 tiré de l'EXR, JPEG ou WebP | 0,3 à 0,5 Mo | environ 1 Mo |
| C. 4096×2048 tiré de l'EXR | 1,5 à 2,5 Mo | 2 à 3 Mo |

- **Chargement.** Le ciel est aujourd'hui cuit de façon synchrone au
  démarrage. Une image se décode de façon asynchrone : il faut soit retarder la
  première image, soit démarrer sur la bande procédurale et basculer.
- **Fichier local.** Lire les pixels d'une image chargée depuis `file://` est
  bloqué par le navigateur. Encoder l'image en base64 dans un `.js`, comme
  `stars.js`, contourne ce blocage au prix d'un tiers de poids en plus (compté
  dans le tableau).
- **Tests.** Les tests CPU du ciel tournent dans Node, qui ne décode pas
  d'image. La bande procédurale resterait donc comme repli et comme chemin
  testé ; le fond réel ne serait couvert que par les tests navigateur. Deux
  chemins de ciel à maintenir.
- **Conversion.** `ffmpeg` et `cwebp` sont installés et savent lire l'EXR ;
  aucune dépendance nouvelle.
- **Étalonnage.** Le niveau du fond doit être réglé sur celui de la bande
  actuelle, avec un critère d'énergie fixé avant la mesure, comme pour AM8.b.
- **Crédits.** Mention dans le README et dans l'aide de l'application.

Effort : essai S ; intégration M (chargement, repli, deux looks, tests,
étalonnage, crédits).

## Recommandation

Retenir la couche « Milky Way background » de la NASA, en deux temps :

1. **Essai sans engagement.** Télécharger l'aperçu de 69,6 Ko, le placer dans
   une copie de diagnostic hors dépôt, et comparer sur images avec la bande
   actuelle, dans les deux looks. Aucun changement du rendu.
2. **Si l'essai plaît**, télécharger l'EXR 4096×2048 (34,7 Mo, gardé hors
   dépôt), produire les variantes B et C, mesurer paliers, poids, mémoire GPU
   et durée de démarrage, puis choisir la taille.

Ne rien intégrer avant l'essai : le gain attendu est la forme réelle de la
Voie lactée, et seule une image dira s'il vaut un fichier de plus.

## Essai sur l'aperçu (12 novembre)

Avec l'accord de l'utilisateur, l'aperçu `milkyway_2020_4k_print.jpg`
(71 247 octets, 1024×512, SHA-256 `1ebe9580…e2df0`) a été téléchargé dans un
dossier isolé, hors dépôt. Deux copies de diagnostic de `68587f1`, hors dépôt
elles aussi, remplacent la bande procédurale par cette carte ; le rendu du
dépôt n'est pas modifié.

- **Orientation vérifiée.** Carte centrée sur 0 h d'ascension droite, croissante
  vers la gauche : corrélation de 0,76 avec la bande procédurale dans cette
  hypothèse, 0,19 sans le retournement. Centre galactique et Nuages de Magellan
  aux positions attendues.
- **Niveaux.** L'aperçu est décodé comme du sRGB, faute de documentation sur sa
  courbe. T1 : multiplié par 3,59 pour égaler la luminance de la bande
  procédurale à moins de 10° du plan galactique. T2 : même principe après
  soustraction du fond des hautes latitudes (facteur 3,76).
- **Contraste bande/fond.** 335 pour la bande procédurale, 21 pour l'aperçu.
  Le ciel réel hors de la Voie lactée n'est pas noir ; l'ordre de grandeur de
  l'aperçu est plausible, mais sa courbe inconnue interdit de conclure.

Constats sur les captures (vue `film` et vue `doppler`, WebGPU, Haute
2000×924, `artifacts/stars-2026-11-11/d7-trial/`) :

- La forme est réelle : bandes de poussière, bulbe, arc de Voie lactée déformé
  par la lentille avec du relief.
- À 1024, la bande reste floue : des nuages bruns en taches d'une quinzaine de
  pixels. Le gain est la forme, pas le détail, comme prévu.
- La teinte est nettement plus chaude (brun orangé) que la bande grise
  actuelle, surtout en look Physique. C'est un changement d'aspect.
- Autour du trou noir, la lentille étire cette texture grossière en traînées
  concentriques visibles, là où la bande procédurale donne un halo lisse.
- T1 et T2 se distinguent à peine à l'œil.

Lecture : l'essai ne permet pas de trancher. Ses deux défauts (flou, traînées)
tiennent à la résolution et au 8 bits de l'aperçu, et sa teinte à une courbe
non documentée. L'original EXR 4096×2048 (34,7 Mo, linéaire) est nécessaire
pour juger équitablement. Décision en attente.

## Second essai, sur l'original linéaire (12 novembre)

Avec l'accord de l'utilisateur, `milkyway_2020_4k.exr` (36 436 668 octets,
4096×2048, demi-flottant linéaire, SHA-256 `2eb802d6…e74fdb`) a été téléchargé
dans un dossier isolé, hors dépôt, et converti avec `ffmpeg`. Deux copies de
diagnostic de `68587f1`, hors dépôt, utilisent la carte réduite à 2048×1024 et
la carte entière ; leurs couches de ciel et le niveau de détail de la couche
faible sont portés à la résolution de la carte. Le rendu du dépôt n'est pas
modifié.

**Ce que disent les données**

- Contraste bande/fond : 17,8 dans l'original linéaire, contre 335 pour la
  bande procédurale. L'aperçu (21) était donc fidèle : le ciel réel hors de la
  Voie lactée n'est pas noir.
- Teinte de la bande : rouge/vert 1,24 et bleu/vert 0,83, contre 1,03 et 1,08
  pour la bande procédurale. Le brun vient des données, pas d'un réglage.
- Niveau : carte multipliée par 3,54 pour égaler la luminance de la bande
  procédurale à moins de 10° du plan galactique. C'est un choix d'essai.

**Poids** (carte codée sur 8 bits avec une courbe gamma, puis compressée)

| Taille | WebP q85, gamma 2,4 | WebP q90, gamma 4 (essai) | JPEG, gamma 4 |
| --- | --- | --- | --- |
| 2048×1024 | 257 Ko | 595 Ko | 427 Ko |
| 4096×2048 | 1,67 Mo | 2,99 Mo | 2,30 Mo |

Le premier codage (gamma 2,4) plaçait le fond du ciel au code 23 sur 255 et
aurait montré le bruit de compression ; l'essai utilise le gamma 4 (fond au
code 72). Encodé en base64 dans un `.js`, compter un tiers de plus.

**Mesures** (`star-quality.js`, matrice Moyenne, WebGPU ; cellules dans `artifacts/stars-2026-11-11/d7-trial2/cells/`)

| | Actuel | 2048 | 4096 |
| --- | --- | --- | --- |
| Erreur temporelle, `film` | 2,049 | 2,414 (×1,18) | 3,378 (×1,65) |
| Erreur temporelle, Schwarzschild | 2,041 | 2,410 (×1,18) | 3,373 (×1,65) |
| Variation sous-pixel médiane des étoiles, `film` | 4,8 % | 6,8 % | 8,3 % |

**Constats sur les captures** (`d7-trial2/`, vue `film` et vue `doppler`,
WebGPU, Haute 2000×924)

- À 2048 et surtout à 4096, la Voie lactée a l'aspect d'une photographie :
  bandes de poussière nettes, nuages d'étoiles, grain stellaire.
- Près du trou noir, le halo lisse de la bande procédurale laisse place à un
  ciel plus sombre où la lentille étire le fond en arcs fins ; quelques objets
  compacts du fond deviennent des traits brillants.
- Le grain fin de la carte 4096 est proche de l'échelle du pixel : il se
  comporte en rotation comme le grain supprimé le 12 novembre (×1,65 d'erreur).
  La carte 2048 en ajoute beaucoup moins (×1,18).
- En look Physique, la bande est franchement orangée et lumineuse.

**Non mesuré** : mémoire GPU et durée de démarrage aux deux tailles, coût par
image, comportement en WebGL2, paliers éventuels dans les dégradés sombres
après une compression plus forte, trou des magnitudes 8 à 11,5.

**Lecture.** La carte 2048 est le compromis : forme et relief réels pour
0,3 à 0,6 Mo et 18 % d'erreur temporelle en plus. La carte 4096 est la plus
belle au repos, mais elle rend la moitié du scintillement que la suppression
du grain avait retiré, et pèse 2 à 3 Mo. Dans les deux cas l'aspect change :
teinte brune, ciel moins noir, arcs au lieu du halo. Décision en attente.


## Intégration (13 novembre)

Décision de l'utilisateur : la carte 2048×1024 de l'essai remplace la bande
procédurale, au niveau de l'essai, dans les deux looks ; la bande reste comme
repli. Construit : `tools/build-milkyway.js`, `milkyway.js` (WebP q90,
794 535 octets, image identique à celle de l'essai), chargement avant la
première cuisson du ciel, couches faibles à 2048. Critères 1 à 6, 8 et 9
tenus ; **le critère des étoiles échoue** (largeur 1,48–1,68 px contre 1,2),
vraisemblablement par le fond texturé sous la mesure : candidat laissé dans
l'arbre, à arbitrer. Détail : [MILKYWAY-2026-11](../validation/MILKYWAY-2026-11.md).
