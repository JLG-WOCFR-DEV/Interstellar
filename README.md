# Gargantua

Gargantua est un visualiseur interactif de trou noir qui calcule en temps réel
la trajectoire de la lumière autour d’un espace-temps de Schwarzschild ou de Kerr.
La V2 s’ouvre sur le preset **Interstellar** à la première visite. Les réglages
enregistrés et ceux d’un lien partagé gardent la priorité.

La V1 WebGL2 figée est incluse dans [`legacy/`](legacy/).
[Notes V2](RELEASE_V2.md) · [Validation V2](docs/validation/V2.md) ·
[Roadmap](ROADMAP.md).

L'application tient dans une page web autonome, sans framework ni étape de
compilation obligatoire. Le rendu requiert WebGPU et un contexte sécurisé (HTTPS ou localhost).
Sans API, adaptateur ou périphérique utilisable au démarrage, la page redirige
vers la V1 de secours en conservant les paramètres de vue, sans `api`.
Après une perte du périphérique en session, l’écran de reprise propose un nouvel
essai ou la V1. `?api=webgpu` reste accepté ; les anciens sélecteurs `api` sont
ignorés et retirés de l’URL.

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
- [V1 figée de secours](http://127.0.0.1:4173/legacy/)

L’exposition va de **−8 à +1 EV** ; chaque cran de −1 EV divise la lumière
par deux. Le réglage initial est −4 EV. Les anciens réglages enregistrés sont conservés.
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

## Scènes, son et outils scientifiques

- **Scènes** (menu Essentiel ou touches 1–4) : Gargantua extrême (a★ = 0,998),
  M87\* (vue à 17° avec jet), Sgr A\* (point chaud en orbite), anneau
  d’Einstein (centre galactique derrière le trou noir).
- **Son** (M) : nappe générative dont la hauteur suit l’horloge de la caméra
  vue de l’infini (dτ/dt) ; le souffle du plasma grandit près du disque.
- **Vue scientifique** (V) : carte du décalage g ou ordre d’image n (0 direct,
  1 secondaire, 2+ sous-anneaux photoniques).
- **Sonde de rayon** (X puis clic) : retrace le rayon d’un pixel et affiche
  r_min, E, b, Carter Q, les traversées du disque avec leur g et un tracé 2D.
- **Décalage du ciel** (g = 1/E), **point chaud**, **spin rétrograde**
  (a★ négatif) et **plongée** géodésique (J) dans Options.

- **Comparaison côte à côte** (B) : deux images complètes, Schwarzschild | Kerr,
  sans | avec Doppler, ou Cinéma | Physique ; **repères** lentillés (horizon,
  ergosphère, orbites photoniques, ISCO).
- Le style **Physique** utilise un vrai spectre de corps noir (R2) ; le ciel
  est une cubemap ; l’adaptation d’exposition est mesurée sur le GPU ; une
  reprojection temporelle adoucit le mouvement.

Détails et limites : [E1](docs/validation/E1.md), [E2](docs/validation/E2.md).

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
- `I` : preset Interstellar ;
- `R` : réinitialiser la vue ;
- `S` : enregistrer une capture ;
- `L` : copier un lien vers la vue ;
- `O` : ouvrir les options Essentiel et Avancé ;
- `H` : afficher le HUD de performance ;
- `?` : afficher les raccourcis.

## Stack technique

### Application

- HTML et CSS natifs ;
- JavaScript sans framework ;
- aucune dépendance nécessaire dans le navigateur ;
- réglages conservés dans `localStorage` et partageables par paramètres d'URL.

### Rendu GPU

Un seul moteur est maintenu : WebGPU avec des shaders WGSL. La V1 de secours
conserve son ancien moteur WebGL2, sans maintenance ni évolution.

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
Le mode Auto s’appuie sur le temps GPU, avec l’intervalle entre images
en repli. En mouvement, le tracé utilise une scène réduite puis un upscale
Catmull–Rom. Au repos, caméra fixe et disque animé, le cache permet de
ré-ombrer les trajectoires. Schwarzschild utilise un cache compact dans les
configurations à faible qualité ou au-delà de 48 Mio pour le format complet.
Le ciel et les tables se préparent en arrière-plan et sont conservés dans
IndexedDB.

### Ciel étoilé

Le catalogue d'étoiles est compressé dans `stars.js`. Chaque étoile stocke une
position, une magnitude et un indice de couleur. Au démarrage, le navigateur
prépare une cubemap étoilée avec le fond de Voie lactée de `milkyway.js`.
L'option **Étoiles ponctuelles** dans **Graphismes** charge un atlas des
41 411 étoiles et affine leur rendu en Cinéma et en Physique, avec un coût
GPU plus élevé. La taille apparente des points tient compte des rayons
voisins. Le rendu passe progressivement à la cubemap filtrée si ces rayons
couvrent une trop grande portion du ciel.
Le fond est un WebP 2048 × 1024 en coordonnées ICRF/J2000. Si le fichier
manque ou si le décodage échoue ou dépasse 4 s, la bande procédurale sert
de repli. [Mesures des étoiles à l'écran](docs/validation/E5.md).

Fond de Voie lactée : NASA/Goddard Space Flight Center Scientific Visualization Studio (Deep Star Maps 2020, SVS 4851). Gaia DR2 : ESA/Gaia/DPAC. Cette utilisation n’implique aucune approbation de la NASA.
[Source NASA](https://svs.gsfc.nasa.gov/4851/) · [Mesures et question de licence Gaia](docs/validation/E4.md).

Pour régénérer le fond, lancer `node tools/build-milkyway.js /chemin/vers/milkyway_2020_4k.exr`
avec FFmpeg et cwebp. L’EXR source (36,4 Mo) reste hors Git et l’outil vérifie
son empreinte SHA-256.

## Organisation du projet

```text
index.html             application autonome et shaders embarqués
stars.js               catalogue stellaire compressé
milkyway.js            fond de Voie lactée NASA compressé
legacy/index.html      V1 figée, seul le chemin de stars.js est adapté
shaders/wgsl/          sources WebGPU
tools/embed-shaders.js synchronisation des shaders avec index.html
tools/check.js         contrôles statiques et identité WGSL source/embarqué
tools/lint-js.js       règles JavaScript du projet
tools/build-stars.js   génération du catalogue stellaire
```

Après une modification dans `shaders/`, il faut réintégrer les sources dans la
page autonome :

```bash
npm run embed
npm run check
npm run lint
```

La vérification CPU regroupe les tests numériques et temporels, le contrôle
des sources et le lint. Le test du fond NASA utilise FFmpeg pour décoder le
WebP sur le CPU. La suite GPU complète ces vérifications dans un environnement
Chromium configuré comme indiqué dans le guide de validation.

```bash
npm run verify
npm run verify:gpu
```

Les commandes `npm run test:gpu`, `npm run test:browser` et `npm run benchmark`
utilisent Playwright et Chromium pour vérifier les shaders, le rendu et le
temps de calcul. Le test GPU comprend 52 trajectoires et 299 cas de flux et
d'opacité WebGPU, puis les huit cas Kerr K1, les événements au dernier pas et
six contrôles de Carter Q. Le test navigateur couvre aussi le style Physique, les
vues équatoriales et le tour cinématique. Ces commandes ne font pas partie de
`npm test`. L'installation locale et les limites connues sont documentées
dans [EXECUTION-IA.md](docs/roadmap/EXECUTION-IA.md).
Les essais matériels exigent `HEADFUL=1` (affichage disponible), voir
[W0](docs/validation/W0.md). `API=webgl2` est refusé par les outils.
Les comparaisons `BASELINE=<commit>` utilisent WebGPU, même pour un ancien commit.

Pour distribuer la page et son secours : `npm run package` génère
`artifacts/gargantua/` avec `index.html`, `stars.js`, `milkyway.js`, `legacy/index.html`,
les instructions de lancement et un manifeste SHA-256. Le dossier fonctionne
hors ligne quand il est servi sur localhost.
Les contrôles de migration sont décrits dans [W.md](docs/validation/W.md).

Le style **Physique** (`?style=physics`) retire l'anneau émissif peint, le
renforcement des images secondaires et la compression de beaming. Il ne
remplace pas un transfert radiatif de plasma. Le style **Cinéma** (défaut)
conserve l'apparence actuelle. Ce n'est pas le format 2,39:1 ni la caméra
« Tour cinématique ».

## Limites du modèle

Gargantua cherche un équilibre entre plausibilité relativiste, lisibilité et
rendu interactif. Ce n'est pas une simulation astrophysique complète :

- le disque est un modèle mince et idéalisé ;
- la dynamique du plasma et des champs magnétiques n'est pas calculée ;
- le transfert radiatif est simplifié ;
- les jets sont une représentation visuelle, pas une simulation
  magnétohydrodynamique ;
- les trajectoires sont des approximations numériques dont la précision dépend
  du nombre de pas choisi.

Le résultat permet néanmoins d'explorer les principaux effets visuels de la
relativité générale en temps réel dans un navigateur.
