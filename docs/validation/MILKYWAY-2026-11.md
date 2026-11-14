# D7 — Voie lactée de la NASA : intégration (13 novembre 2026)

Lot exécuté sur décision de l'utilisateur (D7 du
[plan d'amélioration](../roadmap/AMELIORATION-2026-11.md), prise sur les images
du [second essai](../roadmap/D7-VOIE-LACTEE-2026-11.md#second-essai-sur-loriginal-linéaire-12-novembre)) :
la bande procédurale est remplacée par la couche « Milky Way background » de la
NASA, réduite à 2048×1024. **Décision : porté, avec l'échec du critère 7
(étoiles) à arbitrer par l'utilisateur.** Rien n'est commité.

Référence « avant » **P0** : `68587f1`. Apple M4, `GPU_ARGS=--use-angle=metal`,
un job GPU à la fois, tout par `portly temp`. Sorties :
`artifacts/milkyway-2026-11-13/` (hors dépôt, ignoré par Git).

## Ce qui est construit

- **`tools/build-milkyway.js`** (`npm run milkyway -- <exr>`) : vérifie le
  SHA-256 de l'EXR (gardé hors dépôt), le décode avec `ffmpeg` en flottant
  linéaire, le retourne dans l'orientation de l'application (la colonne x de
  l'application lit la colonne 2047−x de la carte NASA, centrée sur 0 h et
  croissante vers la gauche), le réduit à 2048×1024 par moyenne 2×2, applique
  le niveau, le code sur 8 bits (code = 255 × (v / max)^(1/4), max = 99,99e
  centile de luminance × niveau = 2,6207) et le compresse avec `cwebp`. Il
  écrit `milkyway.js` : en-tête (source, crédits, date fixe, paramètres),
  `window.MILKY_WAY_PARAMS` et `window.MILKY_WAY_B64`. Sortie identique octet
  pour octet sur deux exécutions ; l'image WebP est identique à celle de
  l'essai que l'utilisateur a vu.
- **Niveau** : constante `MILKY_WAY_LEVEL = 3,542560683086144` dans
  `tools/build-milkyway.js`, celle de l'essai (luminance égale à la bande
  procédurale à moins de 10° du plan galactique) ; l'outil la recalcule à
  chaque exécution (3,542560683086145). Le même niveau sert aux deux looks.
- **`milkyway.js`** (794 535 octets), suivi par Git, chargé par
  `<script src="milkyway.js">` après `stars.js` : l'application marche aussi
  ouverte en fichier local (vérifié en `file://`, WebGL2 et WebGPU).
- **Chargement** (`index.html`, `loadMilkyWay()`) : l'image est décodée
  (`createImageBitmap`, puis lecture des pixels) au début du démarrage, avant
  la création du moteur, donc avant toute cuisson du ciel : aucun basculement
  visible. Fichier absent ou vide, décodage en échec, ou plus long que
  `MILKY_WAY_TIMEOUT_MS` = 4 000 ms : la bande procédurale reste, avec un seul
  avertissement console « Voie lactée : bande procédurale de repli (…) ».
  `window.milkyWayStatus` donne l'issue. Dans Node (tests CPU), `milkyWayImage`
  reste `null` : le repli s'exécute, les tests CPU n'ont pas changé.
- **Résolution** : `faintSkyRes()` donne 2048 avec la carte, 1024 en repli ;
  les couches faibles Cinéma et « faible Physique » sont cuites à cette taille.
  Le niveau de détail de la couche faible Cinéma se calcule sur la taille
  réelle de la texture (`textureSize` en GLSL, `textureDimensions` en WGSL ;
  à 1024, le facteur vaut exactement 2,0 comme avant). Le ciel complet reste à
  `settings.skyRes` (1024 par défaut ; la carte y est réduite 2×2).
- **Inchangés** : `deepStars()`, profil et éclat des étoiles, disque, bande
  procédurale (gardée comme repli). Effet de bord déduit, non corrigé : en
  Physique, les taches de `deepStars()` cuites dans la couche faible à 2048
  sont 20 % plus étroites en angle (σ de 0,48 texel à 2048 contre 0,30 à
  1024, plancher du code existant), à énergie égale.
- **Outils** : `tools/milkyway-quality.js` (critères fixés avant tout rendu
  du candidat ; modes `--file`, `--judge`, `--startup`) ;
  `tools/test-milkyway-app.js` (`npm run test:milkyway`).

### Inventaires de fichiers mis à jour

Trouvés en cherchant `stars.js` dans `tools/` :
`browser-harness.js` (sert `milkyway.js` s'il existe, 404 sinon ; empreinte
`applicationHashes['milkyway.js']`, `null` quand absent ; `DISTRIBUTION_DIR`),
`build-site.js`, `check.js` (présence et format), `package-j3.js`,
`package-ux1.js`, `package-v1.js`, `film-perf-diagnose.js`,
`vgpu-perf-diagnose.js`, `vgpu-validate-performance.js`, `u1-mask-repro.js`.
Laissés : `kerr-cache-reference.js`, `kerr-replicated-timing.js`,
`kerr-timing-pilot.js` (empreintes du protocole KC1b en pause ; le harnais
porte désormais l'empreinte de `milkyway.js`), `star-profile-quality.js` et
`star-depth-quality.js` (versions historiques fixes, sans carte).

## Format retenu

| Codage (gamma 4, 2048×1024) | Image | `milkyway.js` | Fidélité \|b\|>30° | \|b\|<10° | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| **WebP q90 -m 6 (retenu, = essai)** | 594 832 | 794 535 | 3,8 % | 3,9 % | 1 et 2 tenus |
| WebP q85 | 441 998 | 590 755 | 5,3 % | 4,3 % | tenus |
| WebP q92 | 695 152 | 928 295 | 3,3 % | 3,5 % | poids en échec |
| WebP q90 `-sharp_yuv` | 609 936 | 814 682 | 3,9 % | 3,7 % | poids en échec |
| JPEG q:v 3, 4:2:0 | 405 074 | 541 526 | 5,3 % | 4,0 % | tenus |
| JPEG q:v 3, 4:4:4 | 426 724 | 570 394 | 5,3 % | 3,9 % | tenus |
| JPEG q:v 2, 4:4:4 | 608 817 | 813 182 | 4,0 % | 3,4 % | poids en échec |

WebP q90 est retenu : meilleure fidélité sous 800 Ko et image identique à celle
que l'utilisateur a jugée. WebP q85 et JPEG q3 économiseraient 200 à 250 Ko au
prix d'environ 1,5 point d'erreur aux hautes latitudes ; non mesurés en rendu.
Le décodage du navigateur (libwebp) diffère de celui de `ffmpeg` utilisé par le
critère 1 : écart quadratique 0,49 code, au plus 5 codes (64 861 échantillons).

## Critères (fixés dans `tools/milkyway-quality.js` avant le premier rendu)

| # | Critère | P0 | Candidat | Verdict |
| --- | --- | --- | --- | --- |
| 1 | Fidélité de la luminance après lissage 3×3 : ≤ 10 % (\|b\|>30°), ≤ 5 % (\|b\|<10°) | — | 3,83 % ; 3,88 % | passe |
| 2 | `milkyway.js` ≤ 800 000 octets | — | 794 535 | passe |
| 3 | Maximum lissé (σ 5°) à < 5° du centre galactique ; GNM ≥ 2 × son anneau 10–15° | — | 4,48° (RA 271,5°, Dec −29,5°) ; 4,41 (position miroir : 1,02) | passe |
| 4 | Repli exact, `film`, `sch`, `doppler`, deux API | — | RMSE 0 partout | passe |
| 5 | Disque seul, trois vues, deux API ; `test-gpu-disk` | — | RMSE 0 partout ; sortie identique à P0 | passe |
| 6 | Erreur temporelle ≤ 1,25 × P0, `film` et `sch`, deux API | 2,048 ; 2,041 | 2,415 (× 1,179) ; 2,411 (× 1,181) | passe |
| 7 | Largeur RMS ≤ 1,2 px, axes ≤ 1,3, sous-pixel ≤ 10 % | voir ci-dessous | voir ci-dessous | **échoue** |
| 8 | `large-effect-timing.js`, A = P0, B = candidat, pas de « régression » | — | non concluant partout | passe |
| 9 | Tests | — | passants ; deux échecs connus aux valeurs de P0 | passe |

Critère 4 : la copie de repli remplace `milkyway.js` par un fichier qui ne
définit rien (le harnais compte comme erreur le « 404 » d'un fichier absent) ;
le blocage réseau réel est couvert par `test:milkyway`.

**Critère 7** (matrice 1280×592, Moyenne ; WebGL2 / WebGPU) :

| Vue | Largeur P0 | Largeur candidat | Axes P0 | Axes candidat | Sous-pixel P0 | Sous-pixel candidat |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `film` | 1,14 / 1,14 | **1,48 / 1,48** | 1,12 / 1,12 | 1,29 / 1,29 | 4,9 % / 4,8 % | 7,0 % / 6,9 % |
| `sch` | 1,15 / 1,15 | **1,49 / 1,49** | 1,15 / 1,15 | 1,29 / 1,29 | 5,2 % / 5,2 % | 6,7 % / 6,7 % |
| `doppler-e1` | 1,18 / 1,19 | **1,68 / 1,67** | 1,15 / 1,15 | **1,31 / 1,31** | 9,2 % / 9,4 % | 9,2 % / 9,1 % |

Lecture (déduction, non vérifiée par un rendu dédié) : le code des points n'a
pas changé et le disque est identique. Sur `film`, 225 des 262 étoiles isolées
du candidat sont aussi détectées dans P0 ; ces mêmes étoiles mesurent 1,08 px
dans P0 et 1,44 px dans le candidat. L'élargissement vient donc surtout du fond
texturé sous la fenêtre de moments 11×11 de `star-quality.js` (la médiane de
l'anneau ne retire pas un fond structuré), et en partie de 37 nouvelles
détections plus larges (1,97 px), probablement des nœuds de la carte. Même
tableau sur `sch` (1,13 → 1,45) et `doppler-e1` (1,06 → 1,51 ; 110 nouvelles
détections). En Haute 2000×924, `film` passe de 0,97 à 1,44 px. Selon la
consigne, rien n'est corrigé et le fond reste dans l'arbre.

## Mesures sans seuil

**Parité WebGL2/WebGPU** (RMSE de l'image au repos, étoiles actives) :
`film` 1,404 → 1,412 ; `sch` 0,098 → 0,097 ; `doppler` 0,471 → 0,548 (× 1,16) ;
`doppler-e1` 0,509 → 0,540 (× 1,06). Repli : identique à P0.

**Démarrage** (médiane de 10 démarrages à froid, navigateur neuf à chaque
fois, 1280×592 Moyenne, copies instrumentées ; job `tmp_68b2665f`) :

| | Première image | Décodage | Cuissons du ciel |
| --- | ---: | ---: | --- |
| WebGPU P0 | 1 240 ms | — | 157 ms (ciel 1024 : 51 ; couche faible 1024 : 105) |
| WebGPU candidat | 1 250 ms (+10) | 42 ms | 131 ms (ciel 1024 : 55 ; couche faible 2048 : 75) |
| WebGL2 P0 | 1 275 ms | — | 180 ms (ciel : 49 ; deux couches faibles 1024 : 131) |
| WebGL2 candidat | 1 363 ms (+89) | 44 ms | 208 ms (ciel : 54 ; deux couches faibles 2048 : 154) |

La couche faible est plus rapide à 2048 avec la carte qu'à 1024 avec la bande,
dont le calcul procédural coûte. En WebGL2, deux couches faibles sont cuites :
la sonde `warmGL2()` crée un moteur jetable qui cuit la sienne. Allongement
bien sous 500 ms ; aucune atténuation nécessaire. Piste si besoin : ne pas
cuire de ciel dans le moteur de sonde.

**Mémoire des textures du ciel** (calcul d'après les formats, RGBA16F, mipmaps
complets) : ciel complet 1024 : 5,59 Mo, inchangé ; couche faible Cinéma
5,59 → 22,37 Mo ; couche faible Physique (créée au premier usage) 5,59 →
22,37 Mo. Total 11,2 → 28,0 Mo en Cinéma, 16,8 → 50,3 Mo après passage en
Physique. Côté processeur, les codes décodés restent en mémoire (8,4 Mo) ;
la carte linéaire (25 Mo) n'existe que pendant une cuisson. Le tas JavaScript
relevé au démarrage varie trop d'un démarrage à l'autre pour être cité.

**Coût par image** (`large-effect-timing.js`, jobs `tmp_d403119e`, contrôles
A/A valides) : `film-yaw` WebGL2 1,027 [1,018 ; 1,037], WebGPU 1,000
[0,988 ; 1,013] ; `physics-yaw` WebGL2 1,000 [0,998 ; 1,002], WebGPU 0,998
[0,992 ; 1,003]. Tous « non concluant ». La borne basse de `film-yaw` WebGL2
au-dessus de 1 suggère un surcoût de 2 à 4 %, que l'outil ne sait pas valider.

## Tests (critère 9)

`node tools/check.js`, `npm run lint`, `npm test`, `test:sky`,
`test:star-points`, `test:star-footprint`, `test:star-quality`,
`test:star-colours`, `npm run build` : passants (job `tmp_25125430`).
Sur Metal : `test:browser`, `test:compare`, `test-gpu-orientation` passants ;
`test-gpu-physics` (cas 30, 0,0030970 rad) et `test-gpu-kerr` (« captured ray
must not paint the high-spin shadow ») échouent avec une sortie identique à P0
(jobs `tmp_7338eb02`, `tmp_452dd73e`) ; `test-gpu-disk` identique à P0
(`tmp_e8d049a0`) ; `test:milkyway` passant (`tmp_a43e6ac9`). Aucun test à image
de référence enregistrée n'a échoué.

## Limites

- Les étoiles de magnitude 8 à 11,5 environ ne sont ni dans les points du
  catalogue ni dans le fond (la couche NASA omet Hipparcos et Tycho).
- L'applicabilité d'une licence non commerciale des données Gaia (CC BY-NC 3.0
  IGO citée par l'archive ESA) à cette image dérivée publiée par la NASA n'est
  pas établie ; à vérifier avant tout usage commercial.
- L'application n'a pas d'endroit qui décrit ses sources : les crédits sont
  dans le README et dans l'en-tête de `milkyway.js`. Endroit proposé, non
  réalisé : une ligne dans le panneau « Aide » des options (`#advHelp`).
- Critère 7 en échec ; la cause avancée ci-dessus est une déduction.
- Non mesurés : coût exact sous 5 %, comportement en `skyRes` 4096 (carte
  agrandie de 2048), délai de repli réel sur une machine lente.

## Contrôle complémentaire du critère 7 (13 novembre)

L'échec du critère 7 était attribué par déduction à l'outil de mesure. Il est
maintenant vérifié par un rendu : une copie de diagnostic hors dépôt, identique
au candidat mais où l'éclat de chaque point vaut 0, donne le fond seul. La
différence, en lumière linéaire affichée, entre l'image du candidat et ce fond
isole les étoiles ; `star-quality.js` la mesure sans changer ses définitions
(matrice Moyenne, WebGPU, `artifacts/milkyway-2026-11-13/check7/`).

| Vue | P0 | Candidat, tel que mesuré | Candidat, fond soustrait | Fausses étoiles dans le fond seul |
| --- | --- | --- | --- | --- |
| `film` | 1,136 px ; axes 1,124 | 1,481 ; 1,287 | **0,934 ; 1,043** (383 étoiles) | 2 |
| `sch` | 1,152 ; 1,147 | 1,491 ; 1,295 | **0,942 ; 1,047** (374) | 3 |
| `doppler-e1` | 1,189 ; 1,153 | 1,671 ; 1,311 | **1,023 ; 1,049** (782) | 56 |

Les étoiles elles-mêmes tiennent donc largeur (≤ 1,2 px) et axes (≤ 1,3) sur
les trois vues : l'outil comptait le relief du fond dans sa fenêtre de 11×11,
et prenait quelques nœuds de la carte pour des étoiles. Le critère 7 reste
« échoué » tel qu'il était écrit ; la décision de garder le fond revient à
l'utilisateur, en connaissance de cette mesure.

Limites de ce contrôle : la soustraction se fait après la courbe de tons, donc
elle est approchée là où le fond est lumineux ; la population d'étoiles
mesurée change (plus d'étoiles faibles passent le seuil une fois le fond
retiré), ce qui interdit de comparer finement 0,93 à 1,14. La variation
sous-pixel et l'erreur temporelle n'ont pas été refaites sur l'image
soustraite. Suite utile : donner à `star-quality.js` un mode « fond soustrait »
pour les ciels texturés, sans toucher à ses seuils.

