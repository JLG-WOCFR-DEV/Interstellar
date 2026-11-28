# Gargantua

La **V1 contemplative** correspond au jalon J1 de la [roadmap](ROADMAP.md).
Voir les [notes de version et limites](RELEASE_V1.md) et la
[validation V1](docs/validation/V1.md). WebGL2/SDR est le périmètre de validation ;
WebGPU et HDR restent expérimentaux. La physique approfondie et la comparaison
pédagogique complète constituent la suite, pas des prérequis pour utiliser la V1.

Pour reprendre le développement, lire la roadmap et le
[handoff UX/UI détaillé pour Grok](docs/roadmap/UX-UI-HANDOFF-GROK.md).
La [passation](HANDOFF_GROK.md) conserve aussi les étapes antérieures.
Le [bilan UX/UI, bugs et concurrence du 12 septembre 2026](docs/audits/2026-09-12/BILAN.md)
rassemble les priorités produit, les preuves et la mise à jour des dépendances.

Gargantua est un visualiseur interactif de trou noir qui calcule en temps réel
la trajectoire de la lumière autour d'un espace-temps de Schwarzschild ou de
Kerr.

L'application tient dans une page web autonome, sans framework ni étape de
compilation obligatoire. Le rendu fonctionne avec WebGL2 par défaut et propose
également un chemin WebGPU expérimental.

## Lancer l'application

Depuis la racine du projet :

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Puis ouvrir :

- [vue standard](http://127.0.0.1:4173/)
- [Kerr en qualité moyenne](http://127.0.0.1:4173/?metric=kerr&quality=medium)
- [tour cinématique autour de Kerr](http://127.0.0.1:4173/?metric=kerr&quality=medium&cam=cinematic&nointro=1)
- [style Physique](http://127.0.0.1:4173/?metric=kerr&quality=medium&style=physics&nointro=1)
- [rendu WebGPU](http://127.0.0.1:4173/?api=webgpu)

L’exposition va de **−8 à +1 EV** ; chaque cran de −1 EV divise la lumière
par deux. Le nouveau réglage initial est −2 EV. Pour un disque trop blanc,
essayer −4 EV, puis ajuster. Les anciens réglages enregistrés sont conservés.
Le lien de partage inclut l’exposition (`expo` est le multiplicateur linéaire :
`0.0625` correspond à −4 EV).

Le bouton **Pause** fige les mouvements automatiques, le disque et le grain.
Dans Options, l’adaptation d’exposition peut être désactivée. Les flèches
permettent d’orbiter au clavier, +/− de zoomer et R de recentrer la caméra.

## Ce que montre l'image

Pour chaque pixel, le GPU lance un rayon lumineux depuis la caméra et remonte
sa trajectoire. Le rayon peut finir par :

- atteindre le ciel étoilé ;
- traverser le disque d'accrétion ;
- tomber sous l'horizon du trou noir.

Cette méthode explique pourquoi le disque semble aussi visible au-dessus et en
dessous du trou noir : il ne s'agit pas de plusieurs disques. Ce sont des images
du même disque, produites par des rayons qui ont contourné le trou noir avant
d'arriver jusqu'à la caméra.

La région centrale reste noire lorsque les rayons franchissent l'horizon et ne
peuvent plus rejoindre le ciel ou le disque.

## La science, sans les équations

### Schwarzschild

La métrique de Schwarzschild décrit un trou noir immobile, sans charge et
parfaitement symétrique. La lumière est déviée par la courbure de l'espace-temps.
À proximité de l'orbite des photons, elle peut effectuer une partie de tour — ou
plusieurs tours — avant de s'échapper.

### Kerr

La métrique de Kerr décrit un trou noir en rotation. Sa rotation entraîne
l'espace-temps avec elle : c'est le *frame dragging*, ou entraînement des
référentiels.

La rotation modifie notamment :

- la forme des trajectoires lumineuses ;
- la position de l'horizon ;
- l'orbite des photons ;
- l'ISCO, la dernière orbite circulaire stable de la matière.

Pour une orbite dans le sens de rotation du trou noir, l'ISCO peut se rapprocher
de l'horizon. Le disque peut donc rester stable plus profondément dans le puits
gravitationnel qu'autour d'un trou noir sans rotation.

Le paramètre `a★` règle la rotation. Il est limité à `0,998` afin d'éviter le cas
extrême idéal et ses difficultés numériques.

### Disque, Doppler et décalage gravitationnel

Le disque mince utilise un profil d'émission inspiré du modèle relativiste de
Page–Thorne. La matière qui se rapproche de l'observateur paraît plus lumineuse
et plus bleue ; celle qui s'éloigne paraît plus rouge et plus sombre. À cela
s'ajoute le décalage gravitationnel vers le rouge, qui augmente près de
l'horizon.

L'asymétrie lumineuse visible dans l'image vient donc à la fois du mouvement de
la matière et de la gravité.

### Unités

Le calcul utilise les unités géométriques `G = c = 1`. Le rayon de Schwarzschild
vaut `Rs = 1`, ce qui donne une masse géométrique `M = 0,5`. Les distances
affichées sont exprimées en rayons de Schwarzschild plutôt qu'en kilomètres.

## Modes de caméra

- **Orbitale** : rotation manuelle autour du trou noir.
- **Tour cinématique** : orbite automatique de 48 secondes, avec variations
  douces de hauteur et de distance. Un clic, un glissement ou la molette rend
  immédiatement le contrôle manuel.
- **Libre** : déplacement direct avec le clavier et orientation à la souris.
- **Géodésique** : déplacement d'un observateur suivant une trajectoire orbitale
  calculée dans la métrique sélectionnée.

Le tour cinématique est une trajectoire artistique. Il ne représente pas une
chute libre ou l'orbite physique d'un observateur.

## Contrôles

- glisser : faire tourner la caméra ;
- molette : zoomer ;
- `F` : caméra libre ;
- `G` : caméra géodésique ;
- `K` : basculer entre Schwarzschild et Kerr ;
- `B` : comparaison côte à côte ;
- `I` : preset Gargantua ;
- `R` : réinitialiser la vue ;
- `S` : enregistrer une capture ;
- `L` : copier un lien vers la vue ;
- `O` : ouvrir les options.

## Stack technique

### Application

- HTML et CSS natifs ;
- JavaScript sans framework ;
- aucune dépendance nécessaire dans le navigateur ;
- réglages conservés dans `localStorage` et partageables par paramètres d'URL.

### Rendu GPU

Deux implémentations parallèles sont maintenues :

- WebGL2 avec des shaders GLSL ES 3.0 ;
- WebGPU avec des shaders WGSL.

Le pipeline comprend plusieurs passes :

1. lancer et intégrer les rayons lumineux ;
2. accumuler temporellement les échantillons ;
3. extraire les zones brillantes ;
4. calculer les flous et le bloom ;
5. appliquer exposition, vignettage, aberration chromatique et composition HDR.

La scène intermédiaire utilise une texture flottante `RGBA16F` lorsque le GPU
la prend en charge.

### Intégration des géodésiques

Schwarzschild utilise des tables de déviation et d'intersection disque,
avec repli sur une intégration angulaire Cash–Karp 5(4), adaptée à sa symétrie
sphérique. `?table=0` force ce repli ; le RK4 angulaire de référence est
conservé. Kerr utilise aussi Cash–Karp 5(4) : le
GPU compare deux ordres d'intégration, accepte ou rejette le pas, puis ajuste sa
taille. Les rayons capturés, échappés, absorbés ou restés sans budget sont
distingués ; un rayon inachevé ne prélève jamais une direction arbitraire dans
le ciel.

Kerr est sensiblement plus coûteux que Schwarzschild : ses équations sont plus
complexes et plusieurs évaluations du flot sont nécessaires à chaque tentative
et pour chaque pixel. Le RK4 de référence reste disponible dans les outils de
validation CPU afin de contrôler la convergence de cette intégration.

Le nombre de pas et la résolution interne changent selon le preset de qualité.
Le mode automatique adapte également ces paramètres au débit d'images mesuré.

### Ciel étoilé

Le catalogue d'étoiles est compressé dans `stars.js`. Chaque étoile stocke une
position, une magnitude et un indice de couleur. Au démarrage, le navigateur
transforme ces données en texture céleste et y ajoute le fond de la Voie
lactée, tiré de `milkyway.js` (voir plus bas).

Le ciel utilise les 41 411 étoiles du catalogue, jusqu'à la magnitude 8,1.
En style **Cinéma**, toutes sont dessinées comme des points analytiques (atlas
de 4 Mo, cellules de 25 entrées au plus) ; la couche faible ne garde que le
fond diffus. Le style **Physique** et le repli des zones non résolues lisent
encore la texture cuite, qui ajoute un champ procédural d'étoiles faibles.
Les cœurs stellaires conservent leur flux angulaire lorsque la résolution du
ciel change. Le fond et ses mipmaps sont calculés au chargement. Le ciel de
secours est reproductible si le catalogue est absent.

**Voie lactée (D7).** Le fond diffus vient de la couche « Milky Way background »
des *Deep Star Maps 2020* de la NASA (Scientific Visualization Studio, n° 4851,
<https://svs.gsfc.nasa.gov/4851>), en coordonnées célestes, construite à partir
de Gaia DR2 sans les étoiles Hipparcos et Tycho. `tools/build-milkyway.js`
(`npm run milkyway -- <chemin de milkyway_2020_4k.exr>`) en tire `milkyway.js` :
2048×1024, niveau de l'essai du 12 novembre, 8 bits en gamma 4, WebP q90 encodé
en base64 (795 Ko). L'original EXR (34,7 Mo) n'est pas dans le dépôt ; l'outil
vérifie son SHA-256. L'image est décodée avant la première cuisson du ciel ; si
`milkyway.js` manque ou ne se décode pas en 4 s, l'application garde la bande
procédurale d'avant (nuages, poussière et halo orientés en coordonnées
galactiques) et le signale une fois dans la console. Les tests CPU passent par
ce repli.

Crédits demandés par les sources :
« NASA/Goddard Space Flight Center Scientific Visualization Studio » ;
« Gaia DR2: ESA/Gaia/DPAC ». Le contenu de la NASA n'est en général pas soumis
au droit d'auteur aux États-Unis ; son usage ne vaut pas approbation par la
NASA. Ces crédits figurent aussi dans l'application, panneau « Aide » des
options, et dans l'en-tête de `milkyway.js`.

Deux réserves :

- les étoiles de magnitude 8 à 11,5 environ ne sont ni dans les points du
  catalogue (qui s'arrête à 8) ni dans ce fond (qui omet Hipparcos et Tycho) ;
  leur lumière cumulée manque ;
- une page de l'archive ESA cite une licence non commerciale (CC BY-NC 3.0 IGO)
  pour les données Gaia ; son applicabilité à cette image dérivée, publiée par
  la NASA, n'est pas établie. À vérifier avant tout usage commercial.

[Mesures de l'intégration](docs/validation/MILKYWAY-2026-11.md).

**Source et licence du catalogue : non établies.** `stars.js` est produit par
`tools/build-stars.js` à partir de `tools/stars.8.json` : une `FeatureCollection`
GeoJSON de 41 411 points (ascension droite et déclinaison en degrés,
propriétés `mag` et `bv`, identifiant numérique de 3 à 120 404), magnitudes de
−1,44 à 8,0. `tools/stars.6.json`, au même format, en est le sous-ensemble des
5 044 étoiles de magnitude ≤ 6. Les deux fichiers sont entrés dans le dépôt
avec le premier commit (`aa244c7`, 4 septembre 2026), sans mention d'origine,
d'auteur ni de licence ; aucun document du dépôt ne les cite. Le catalogue
d'origine et ses conditions de réutilisation restent à retrouver avant toute
diffusion qui l'exigerait.

En style **Cinéma**, la matière du disque forme des filaments irréguliers qui
évoluent avec la rotation différentielle. Leur texture module aussi l'émission,
ce qui conserve du détail dans les zones opaques. Il s'agit d'une direction
artistique ; le profil, la couleur thermique et le transfert du disque
**Physique** conservent leur modèle existant.

La palette Cinéma évolue vers l'ivoire dans les zones chaudes et conserve
l'ambre dans les zones moins lumineuses. Le halo diffus réutilise les quatre
passes de flou existantes et l'anneau artistique au bord de l'ombre est plus
discret. Le préréglage **Film — Gargantua**, dans le menu Vue, règle Kerr à un
spin de 0,6 et désactive les décalages Doppler pour une composition inspirée du
film. Il conserve la qualité et le moteur choisis ; `?preset=film` permet
d'ouvrir cette vue directement.

La matière Cinéma est précalculée dans une texture polaire périodique de
1024×256 pixels avec mipmaps (environ 1,4 Mo). Elle tourne sans être reconstruite
à chaque image. Son canal alpha porte une seconde couche de filaments courbes
et de granulation fine qui module l'émission Cinéma. Les canaux RGB et leurs
mipmaps conservent exactement la matière qui définit l'opacité. Cette couche
utilise la même lecture de texture et le même nombre de rayons ; elle ajoute
un petit calcul de contraste dans le shader.
Les hautes lumières sont plus contenues, le bloom utilise quatre
flous à demi/quart résolution, et les jets ont un cœur fin qui s'élargit puis
s'atténue. Le filtrage du ciel tient compte de sa résolution et de la latitude.

Lorsque la finesse Kerr est activée, les gestes utilisent un rayon par pixel,
puis deux pendant la stabilisation et quatre au repos. Les pas d'intégration et
la résolution du preset sont conservés. La file GPU est bornée aussi avec les
presets manuels. Un geste effectué en pause retrouve maintenant la convergence
au lieu de rester classé comme un mouvement d'inertie.

## Organisation du projet

```text
index.html             application autonome et shaders embarqués
stars.js               catalogue stellaire compressé
milkyway.js            fond de Voie lactée (carte NASA, WebP en base64)
shaders/glsl/          sources WebGL2
shaders/wgsl/          sources WebGPU
tools/embed-shaders.js synchronisation des shaders avec index.html
tools/check.js         contrôles statiques et compilation GLSL
tools/lint-js.js       règles JavaScript du projet
tools/build-stars.js   génération du catalogue stellaire
tools/build-milkyway.js génération de milkyway.js depuis l'EXR de la NASA
tools/milkyway-quality.js critères et mesures de la Voie lactée (D7)
tools/test-milkyway-app.js chargement de la carte et repli, dans le navigateur
```

Après une modification dans `shaders/`, il faut réintégrer les sources dans la
page autonome :

```bash
npm run embed
npm run check
npm run lint
```

Les tests numériques et temporels sans dépendance supplémentaire se lancent
avec :

```bash
npm test
```

`npm run test:sky` contrôle l'orientation galactique, la continuité du fond,
les étoiles faibles et la répétabilité. `node tools/scene-detail-proof.js`
produit les captures avant/après de `HEAD` et du travail local dans
`artifacts/scene-detail`, avec contrôle du disque Physique et du rendu figé.
Le moteur stable WebGL2 est utilisé par défaut ; `API=both` demande aussi WebGPU.
Pour contrôler une modification d'exposition sans modifier le look,
`CINEMA_BASELINE=<commit> npm run test:render` active la comparaison avec cette
référence ; une retouche artistique demande sa propre inspection avant/après.

`npm run test:disk-material` contrôle la texture et sa couture périodique ;
`npm run test:fluidity` contrôle les vrais gestes, la file GPU, la pause et la
reprise sur les deux moteurs. `npm run proof:visual-fluidity` compare le travail
local à un dossier `BEFORE_DIR` contenant le snapshot précédent (index, catalogue
et shaders). Captures et mesures sont écrites dans `artifacts/visual-fluidity`.
Sur macOS, `GPU_ARGS=--use-angle=metal` demande ANGLE Metal ; le rapport indique
l'adaptateur effectivement utilisé. Voir la
[validation du 2 octobre](docs/validation/VISUAL-FLUIDITY-2026-10-02.md).

`node tools/benchmark-disk-surface.js` alterne les versions de `BEFORE_DIR` et
du travail local, sans captures pendant les mesures. La
[validation de surface du 11 octobre](docs/validation/DISK-SURFACE-2026-10-11.md)
documente le surcoût mesuré et le contrôle strict de parité restant en échec.

La [séquence Film F0–F6](docs/roadmap/FILM.md) décrit la passe suivante.
Son [bilan local](docs/validation/FILM-2026-10-11.md) conserve les critères de
fluidité en échec ; la parité finale et les contrôles fonctionnels passent.
La [poursuite de fluidité](docs/validation/FILM-FLUIDITY-2026-10-11.md) simplifie
la palette sans modifier le look, corrige le total des horodatages GPU
chevauchants et utilise une horloge de test plus précise. La confirmation
complète reste rouge ; `npm run test:browser-timing` vérifie le chronométrage.
`node tools/film-stability-proof.js` compare 24 images en mouvement à une
référence à deux fois la résolution. `BEFORE_DIR` désigne le look sans nouveau
filtrage et `AFTER_DIR` une copie du candidat testé ; les snapshots isolent
le filtrage des autres retouches artistiques.

Les commandes `npm run test:gpu`, `npm run test:browser` et `npm run benchmark`
utilisent Playwright et Chromium pour vérifier les shaders, le rendu et le
temps de calcul. Installer les outils de développement et leur navigateur avec :

```bash
npm ci
npx playwright install chromium
```

Node.js 20 ou plus récent est requis par Playwright. Le navigateur installé par
Playwright est utilisé par défaut sur macOS, Linux et Windows ; `CHROMIUM_PATH`
permet de sélectionner un autre exécutable. Pour ne vérifier que le périmètre
stable WebGL2 : `API=webgl2 npm run test:browser`.

L'expérience isolée X0 utilise son propre verrouillage :
`npm ci --prefix experiments/x0-vgpu --omit=peer`.
Ces dépendances servent aux outils de développement ; la page publiée reste
autonome et sans dépendance npm à l'exécution.

La [validation des dépendances du 23 octobre 2026](docs/validation/DEPENDENCIES-2026-10-23.md)
documente Playwright 1.64.1, la migration X0 vers vgpu 0.6.0 et l'override MCP
de cette expérience.

Le test GPU comprend 52 trajectoires et 299 cas de flux et
d'opacité par API, puis les huit cas Kerr K1, les événements au dernier pas et
six contrôles de Carter Q. Le test navigateur couvre aussi le style Physique, les
vues équatoriales et le tour cinématique. Ces commandes ne font pas partie de
`npm test`. L'installation locale et les limites connues sont documentées
dans [HANDOFF_GROK.md](HANDOFF_GROK.md).

Le style **Physique** (`?style=physics`) retire l'anneau émissif peint, le
renforcement des images secondaires et la compression de beaming. La couleur du
disque y suit un polynôme thermique (Planck 380–780 nm, calibration 6500 K),
sans prétendre mesurer une température astrophysique. Le style **Cinéma** (défaut)
conserve l'apparence actuelle. Ce n'est pas le format 2,39:1 ni la caméra
« Tour cinématique ». Le [modèle P4](docs/physics/P4.md) rassemble équations et
limites.

## Limites du modèle

Gargantua cherche un équilibre entre plausibilité relativiste, lisibilité et
rendu interactif. Ce n'est pas une simulation astrophysique complète :

- le disque est un modèle mince et idéalisé ;
- la dynamique du plasma et des champs magnétiques n'est pas calculée ;
- le transfert radiatif est une dalle grise de rendu, pas un volume covariant ;
- en Kerr Physique à haut spin, 48 / 2304 rayons restent inachevés à 130 pas
  (tous déjà lumineux) ; le Cinéma medium n'en a plus.
- les jets sont une représentation visuelle, pas une simulation
  magnétohydrodynamique ;
- les trajectoires sont des approximations numériques dont la précision dépend
  du nombre de pas choisi.

Le résultat permet néanmoins d'explorer les principaux effets visuels de la
relativité générale en temps réel dans un navigateur.
