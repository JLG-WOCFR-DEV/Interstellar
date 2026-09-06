# Gargantua

Reprise de développement : lire [HANDOFF_GROK.md](HANDOFF_GROK.md), puis
[ROADMAP.md](ROADMAP.md). `v51-dev` est sur `handoff/grok` : P0–P3 livrés,
profil et opacité P4 corrigés, validation CPU/GPU étendue. Les limites P4 et
la comparaison complète P5 restent documentées dans la roadmap.
La première tranche M0/M1/M2/K0 est livrée : [preuves et diagnostic Kerr](docs/validation/K0.md).
K1 corrige les pas et événements Kerr, ainsi que l'anneau Cinéma dans l'ombre :
[résultats et limites](docs/validation/K1.md). R0 définit le
[contrat radiométrique cible](docs/physics/RADIOMETRY.md), testé sur CPU ;
R1 unifie maintenant le transfert Physique et corrige le dédoublement WebGPU :
[validation](docs/validation/R1.md). Prochaine étape : R2, couleur thermique.
La roadmap propose des lots exécutables, des critères de validation et des
budgets indicatifs de tokens ; les [consignes d'exécution IA](docs/roadmap/EXECUTION-IA.md)
expliquent comment limiter les relectures et les tests inutiles.
Le style d'image Cinéma / Physique est un réglage distinct
de la caméra « Tour cinématique » et du format 2,39:1.

Gargantua est un visualiseur interactif de trou noir qui calcule en temps réel
la trajectoire de la lumière autour d'un espace-temps de Schwarzschild ou de
Kerr.

L'application tient dans une page web autonome, sans framework ni étape de
compilation obligatoire. Le rendu fonctionne avec WebGL2 par défaut et propose
également un chemin WebGPU.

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
transforme ces données en texture céleste et y ajoute un fond procédural pour la
Voie lactée.

## Organisation du projet

```text
index.html             application autonome et shaders embarqués
stars.js               catalogue stellaire compressé
shaders/glsl/          sources WebGL2
shaders/wgsl/          sources WebGPU
tools/embed-shaders.js synchronisation des shaders avec index.html
tools/check.js         contrôles statiques et compilation GLSL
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

Les tests numériques et temporels sans dépendance supplémentaire se lancent
avec :

```bash
npm test
```

Les commandes `npm run test:gpu`, `npm run test:browser` et `npm run benchmark`
utilisent Playwright et Chromium pour vérifier les shaders, le rendu et le
temps de calcul. Le test GPU comprend 52 trajectoires et 299 cas de flux et
d'opacité par API, puis les huit cas Kerr K1, les événements au dernier pas et
six contrôles de Carter Q. Le test navigateur couvre aussi le style Physique, les
vues équatoriales et le tour cinématique. Ces commandes ne font pas partie de
`npm test`. L'installation locale et les limites connues sont documentées
dans [HANDOFF_GROK.md](HANDOFF_GROK.md).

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
