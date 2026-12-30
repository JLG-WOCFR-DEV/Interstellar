# Gargantua

Gargantua est un visualiseur interactif de trou noir qui calcule en temps réel
la trajectoire de la lumière autour d’un espace-temps de Schwarzschild ou de Kerr.
La V2 s’ouvre sur le preset **Interstellar** à la première visite. Les réglages
enregistrés et ceux d’un lien partagé gardent la priorité. La comparaison
côte à côte se demande dans les options, avec `B` ou via un lien contenant
`compare=1`. L’activation demande une confirmation, car la charge GPU peut
figer le navigateur ou faire planter l’ordinateur.

La V1 WebGL2 figée est incluse dans [`legacy/`](legacy/).
[Notes v2.1.0](RELEASE_V2_1.md) · [Notes v2.0.0](RELEASE_V2.md) ·
[Validation v2.0.0](docs/validation/V2.md) · [Roadmap](ROADMAP.md).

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
- pastille en haut de l’écran : aller à Gargantua, à la planète océan, à la
  planète de glace, à la planète de sable, au Soleil ou aux Piliers de la Création ; les flèches passent à la destination voisine (le trou de ver reste
  dans les options, caméra « Trou de ver ») ;
- `N` : ouvrir les destinations (flèches puis Entrée) ;
- `M` : aller à la planète océan, revenir à Gargantua ;
- `J` : plan suivant de la destination (vue large, dans le gaz, au bord,
  survol, chute, éruption, vaisseau, cockpit ; arrivée, survol guidé, mer de nuages, ras des
  vagues, cockpit ; arrivée, survol guidé, falaises, ras de la glace, cockpit ; arrivée, survol guidé, ras des dunes, tables de
  roche, cockpit ; globe, surface,
  éruption ; face, survol guidé, entre les têtes, jet, amas).
  Le menu des destinations les propose aussi ;
- `E` : déclencher une éruption, du disque ou du Soleil ;
- `F` : caméra libre ;
- `ZQSD` ou `WASD` : avancer, en caméra libre et aux Piliers de la Création (`Maj` : plus vite) ;
- `G` : caméra géodésique ;
- `K` : basculer entre Schwarzschild et Kerr ;
- `B` : comparaison côte à côte ;
- `I` : preset Interstellar ;
- `R` : réinitialiser la vue ;
- `S` : enregistrer une capture (en caméra libre et aux Piliers, `S` recule) ;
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
conservé. Kerr intègre l'inverse du rayon et la direction en temps de Mino, où
les deux mouvements se séparent, avec un schéma de Nyström d'ordre 4 à trois
forces par pas : le GPU estime l'erreur, accepte ou rejette le pas, puis ajuste
sa taille. Les rayons capturés, échappés, absorbés ou restés sans budget sont
distingués ; un rayon inachevé ne prélève jamais une direction arbitraire dans
le ciel.

En Cinéma, un trou noir sans rotation passe lui aussi par le tracé de Kerr, à
spin nul : c'est la même géométrie, et le seul tracé qui possède le gaz. Les
tables ne servent plus qu'en Physique, où Kerr est sensiblement plus coûteux que
Schwarzschild : ses équations sont plus complexes et plusieurs évaluations des
forces sont nécessaires à chaque tentative et pour chaque pixel. Le RK4 de
référence reste disponible dans les outils de validation CPU afin de contrôler
la convergence de cette intégration.

Le nombre de pas et la résolution interne changent selon le preset de qualité.
Le mode Auto s’appuie sur le temps GPU, avec l’intervalle entre images
en repli. Les trois éditions le mesurent : horodatage de chaque passe en
WebGPU (JS et Rust/WASM), temps de la soumission à sa fin dans l’application
native, dont le device partagé avec GPUI n’offre pas les timestamps
([F3](docs/validation/F3.md#éditions-rust)). En mouvement, le tracé utilise une scène réduite puis un upscale
Catmull–Rom. Au repos, caméra fixe et disque animé, le cache permet de
ré-ombrer les trajectoires. En Physique, Schwarzschild utilise un cache compact
dans les configurations à faible qualité ou au-delà de 48 Mio pour le format complet.
Le ciel et les tables se préparent en arrière-plan et sont conservés dans
IndexedDB.

### Ciel étoilé

Le catalogue embarqué HYG v4.0 de David Nash (AstroNexus) fournit
83 479 étoiles jusqu’à la magnitude apparente V = 9. L’extrait quantifié
est distribué sous [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Les étoiles plus faibles que la magnitude 6,2 sont intégrées à la texture du ciel. Par défaut, les étoiles brillantes restent ponctuelles et leur flux
varie avec l’amplification de la lentille. Le moteur utilise la texture du
ciel là où un pixel couvre trop d’étoiles et aux transitions entre ciel et
matière opaque. Le niveau de détail du fond diffus suit l’empreinte des rayons
voisins sur le ciel. En mode Kerr 2 × 2, chaque sous-rayon reçoit ses étoiles
ponctuelles et filtre le fond à l’échelle d’un demi-pixel. Pour utiliser le
rendu texturé partout, ajouter `?pstars=0` à l’URL.

### Sonde en orbite

L’option « Sonde en orbite » (ou `?probe=1`) ajoute une petite sphère
lumineuse sur une orbite circulaire de genre temps, à 12 Rs par défaut
(`probeR`, de 4 à 30). En Schwarzschild, `probeInc` incline l’orbite (en
degrés) ; en Kerr, elle reste dans le plan équatorial, seul plan où une orbite
circulaire est exacte. La sonde est dessinée à l’instant où sa lumière est
partie. Quand elle passe derrière le trou noir, on voit ses deux images, de
part et d’autre de l’ombre. Le décalage Doppler et gravitationnel (g⁴) suit
le réglage Doppler. Ce mode coupe les tables de Schwarzschild et le cache de
rayons : l’image coûte plus cher tant qu’il est actif.

### Destinations

Le menu des destinations est une liste : en ajouter une demande une entrée dans
`DESTINATIONS` (`crates/gargantua-core/src/camera.rs` et `index.html`), son
cas dans `travel`, et une image `assets/destinations/<id>.webp` à intégrer
avec `npm run embed` et à déclarer dans `crates/gargantua-gpui/src/navigator.rs`.

**Gargantua de près.** En Cinéma, avec ou sans rotation, le disque n'est plus
une nappe à moins de 7 Rs de la caméra : c'est un gaz en volume (`volumeStep`
dans `scene.wgsl`), des bancs de magma crémeux, blancs au bord interne, orange
puis fumée brune à noire vers l'extérieur, portés et cisaillés par l'orbite. Ils
s'ombrent les uns les autres et leurs bords brillent à contre-jour. Entre 4,8 et
7 Rs, il laisse la place à la nappe filamentaire. La caméra libre et les plans
« Dans le gaz », « Au bord », « Survol » et « Chute » y entrent, sans changer de
trou noir. Le volume est un choix artistique : en Physique, le disque reste une
nappe grise.

**La chute.** Sous la dernière orbite stable, le gaz ne s'arrête plus : il garde
son énergie et son moment cinétique, tombe en spirale et rougit jusqu'à
l'horizon. Son décalage suit la solution exacte de Kerr ; sa densité, son éclat
et le dessin de ses filets sont artistiques. Le plan « Chute » (40 s, en boucle)
y descend : le gaz, l'anneau de photons, puis le noir.

**Les éruptions.** De temps en temps, une boucle de gaz s'arrache au disque : ses
pieds s'allument, la lumière monte, elle passe devant l'ombre du trou, puis les
orbites la cisaillent et elle s'éteint. Les rayons, le retard de la lumière et
l'orbite des pieds sont ceux de Kerr ; la forme et l'éclat sont artistiques. Le
plan « Éruption » et la touche `E` en déclenchent une face à la caméra. Il n'y en
a qu'en Cinéma, sans jets, faisceaux, corps en orbite ni comparaison.

Dans le gaz, l'image prend un rendu de pellicule (`film` dans `final.wgsl`) :
halo chaud et large autour des zones brûlées, voile clair, blancs crème. Le
temps du disque y est ralenti de moitié, pour que la matière paraisse immense.
Les vues proches et la planète sont tracées en deux passes : une à
demi-résolution, puis une en pleine résolution là seulement où l'image change
vite ([détails](docs/rust-webgpu.md#vues-proches-en-deux-échelles)).

`J` passe au plan suivant et part de celui qui est à l'écran : depuis la vue
d'ouverture, le premier appui mène dans le gaz.

**Pellicule surexposée** (réglage à part, éteint au départ, Cinéma seulement)
prend l'image comme une pellicule trop exposée : disque brûlé jaune crème, bord
orangé, grande lueur pâle, brume bleu nuit jusque dans le trou. L'image par
défaut, brune, noire et orange, n'en change pas. Ni la planète ni le Soleil ne
la prennent. `?film=1` l'allume dans les deux éditions Web.

**Lumière volumétrique** (réglage à part, éteint au départ, Cinéma, pour un GPU
puissant) : dans le gaz, les nuages les plus chauds brûlent de l'intérieur et
éclairent leurs voisins ; de temps en temps, une vague d'énergie part du trou et
traverse l'anneau. `?glow=1` l'allume dans les deux éditions Web, `--lumiere`
dans l'outil de film. La première activation compile des shaders : la lumière
peut mettre quelques secondes à arriver.

**Le vaisseau** donne l'échelle (`shaders/wgsl/ship.wgsl`) : un anneau de
0,06 Rs de diamètre, d'après l'Endurance du film : douze modules qui tournent
autour d'un moyeu où sont amarrés deux navettes et deux atterrisseurs, et quatre
blocs de trois moteurs bleus. Le plan « Vaisseau » le suit au-dessus du gaz :
glisser tourne autour de lui, la molette s'en approche. De près, on distingue les
verrous du port d'amarrage, ses projecteurs et les feux des modules. Au plus près, la
caméra quitte le moyeu pour la navette : ses tuiles, son feutre côtelé et ses hublots
rivetés. Le vaisseau traverse aussi le survol, et vole devant la vague géante une fois le plan « Ras des vagues »
demandé. L'URL de l'édition JS garde la vue
(`?cam=ship&hyaw=&hpitch=&hdist=`). En Cinéma, l'air tremble derrière
ses moteurs, un voile de gaz chaud l'enveloppe, poussières et étincelles filent
autour de lui. Quand la poussée monte, les douze jets bleus s’allongent et
la distorsion à l’arrière s’accentue.

Dans le plan **Vaisseau**, appuyez sur **C** ou sur **Monter à bord** pour
prendre place dans le vaisseau suivi. Regardez autour de vous, puis appuyez
de nouveau sur **C** pour retrouver votre cadrage extérieur. Le plan **Cockpit**
du menu garde sa propre orbite, plus éloignée du trou noir.

Le plan **Détachement** commence sous la porte d’amarrage de l’anneau. Les verrous
s’ouvrent, la navette descend, et l’anneau s’éloigne dans le hublot du toit puis devant
Gargantua. Vous pouvez tourner la tête à tout moment.

À bord, appuyez sur **P** ou sur **Pupitre** pour lire de près l’écran des moteurs :
la poussée s’affiche en chiffres, avec un signe et un mot selon qu’elle monte, tient
ou baisse. **P**, **Échap** ou **Revenir** vous rend exactement votre vue.

**Le cockpit** (`shaders/wgsl/cabin.wgsl`) passe à bord d'une cabine sombre :
deux sièges, une console suspendue, des baies d'équipement et le trou noir
derrière la verrière, dont la lumière entre dans la cabine. Un ruban de petites lampes
borde chaque vitre ; le verre garde des traînées, visibles face à la lumière. À gauche du
pupitre, des interrupteurs en relief ; au centre, deux grands écrans par pilote ; à droite,
les radios et une glissière qui suit la poussée des moteurs. Approchez-vous pour lire
les écrans : l'un donne la vraie distance au trou, en rayons
de Schwarzschild, et le ralentissement du temps à cette distance (1,065 : une
heure à bord dure 1 h 04 au loin). Glisser tourne la tête, jusqu'au sas à l'arrière ; la
molette avance vers la vitre ou recule. L'URL de l'édition JS garde la vue
(`?cam=cabin&cyaw=&cpitch=&cdist=`).

Sur le pupitre de gauche, le schéma de l’anneau indique en ambre les quatre
blocs moteurs. La jauge **POUSS.** donne la poussée en pourcentage. Le mouvement
et la couleur suivent un cycle de mise en scène. Au-dessus des planètes, le
vaisseau reste à 30 % et l’horizon artificiel suit la verticale locale.

Chaque planète a son **Survol guidé** de 70 secondes : la face éclairée, la nuit, le lever du
trou noir, la descente jusqu'à la vague géante, dans le canyon de glace ou parmi les dunes, puis la
remontée face à Gargantua. La pause le suspend ; tourner ou zoomer rend la caméra. Le même
parcours se filme hors ligne (`npm run film -- ocean.mp4 --plan ocean`, `glace` ou `sable`).

Chaque planète a aussi son plan **Cockpit**. Vous êtes le pilote : le vaisseau penche et
le paysage avec lui. Au-dessus des vagues, des gouttes perlent et ruissellent sur la
verrière ; dans le canyon de glace, le givre gagne depuis les montants ; au-dessus
des dunes, la poussière se dépose le long du cadre. L'URL garde la
place à bord (`&aboard=1`).

**Sur un petit PC**, choisissez « PC léger » dans les options (touche 0 dans
l'édition Rust). La vue, la rotation du trou et le halo restent ; seuls les effets
les plus chers s'éteignent et l'image se calcule avec moins de détails. En « Auto »,
le programme fait le même choix de lui-même quand la carte graphique peine.

**Le son** est éteint au départ. Activez-le avec le bouton haut-parleur, la touche
U ou la case « Son » des options. Dans le plan **Cockpit**, écoutez la ventilation,
puis la vanne qui s’ouvre et la pompe qui monte en régime. À forte poussée, les
panneaux vibrent et la structure travaille à gauche du siège. À la baisse,
une soupape relâche la pression sur la droite. Vous pouvez tourner la tête
sans changer le régime du réacteur. De temps en temps, du sable crépite sur la verrière. Avec la
lumière volumétrique, une pulsation grave accompagne
le passage de chaque vague. En sortant du cockpit, seule subsiste une vibration
très grave près du trou.

Les planètes ont de l'air, donc du son. Descendez au « Ras des vagues » : le vent et
le grondement montent avec l'écume, et la vague tombe sur vous quand elle vous
rattrape. Sur la planète de glace, l'air siffle entre les falaises de nuages gelés, et
la glace craque au loin. Sur celle de sable, un vent sec gronde sur les crêtes et le sable
qu'il chasse chuinte. Dans leurs cockpits, la verrière étouffe tout cela ; sur l'océan,
la pluie tambourine dessus. Vues de l'espace, les trois planètes sont muettes.

L'option « Orgue », juste sous « Son », ajoute une musique lente. Elle s'entend
partout, même dans l'espace, et s'amplifie près du trou. L'activer allume aussi le
son.

Les bruitages et la musique sont originaux, intégrés aux pages et à l’application
native. Aucun son du film n’est utilisé.

**La planète océan** se visite jusqu'au ras de l'eau : nuages en volume, houle,
vagues géantes en relief qui font le tour de la planète, Gargantua à
l'horizon. La molette descend, et le regard se relève vers l'horizon en
approchant de la mer. « Ras des vagues » fuit devant une vague qui déferle,
avec sa lèvre, ses embruns et son écume ; au bout de quelques minutes elle
rattrape la caméra, la soulève et la laisse sur une mer calme. À la main, la
caméra peut raser l'eau partout : une vague qui arrive la porte. Au loin, des averses
pendent sous les nuages, et la brume s'assombrit à leur ombre.

**La planète de glace** prend la place de l'océan sur son orbite : des plaques de
nuages gelés hautes de falaises, séparées par des canyons, au-dessus de glaciers
bleus et de crêtes de neige. « Falaises » se tient dans un canyon, Gargantua et le
vaisseau au bout ; « Ras de la glace » se pose sous les nuages, là où le jour passe
par leurs trouées. La caméra vole entre le sol et les plaques sans entrer
dedans ; descendre à travers une plaque la traverse. En Cinéma, le vent y emporte de la
neige, et quelques cristaux scintillent. L'URL garde la vue
(`?cam=planet&ice=1&pyaw=&ppitch=&pdist=`).

**La planète de sable** prend elle aussi la place de l'océan : des mers de dunes blondes,
rouges ou cendrées, autour de tables de roche en strates, sous une brume de poussière ;
les pôles sont givrés. « Ras des dunes » survole le sable au crépuscule, là où la lumière
de Gargantua souligne les crêtes ; « Tables de roche » se tient devant une butte, le trou
noir derrière elle. En Cinéma, des grains passent devant la caméra. La caméra reste
au-dessus du relief sans en suivre chaque dune. L'URL garde la vue
(`?cam=planet&sand=1&pyaw=&ppitch=&pdist=`).

Suite prévue : [chantier Matière](docs/roadmap/MATIERE.md).

Le **Soleil** est une scène à part, sans trou noir : `shaders/wgsl/sun.wgsl`,
ajouté à la suite de `scene.wgsl` dans un même module, point d’entrée `fsSun`,
pipeline compilé à la première visite. En Cinéma, un second point d’entrée,
`fsSunAtmosphere`, ajoute dans la même passe les boucles coronales, les
protubérances et les spicules. Les longueurs y sont en rayons
solaires ; le style Physique montre la photosphère en lumière blanche :
granules qui naissent et meurent, taches à pénombre filamentaire, ponts de
lumière et points ombraux, effet Wilson et facules près du bord. Le style
Cinéma montre la même surface en feu : cœur or, orange puis limbe rouge
sombre, granules incandescents, taches noires à pénombre rouge, plages
dorées. Pour garder ces couleurs saturées, le rendu du Soleil en Cinéma passe
par le look « Punchy » d’AgX (`final.wgsl`), et sa rampe de couleurs a été
résolue à rebours à travers lui. Au-dessus des
régions actives, des faisceaux de boucles coronales suivent des lignes de
dipôle. Entre les régions, là où la polarité s’inverse, se dressent deux
arches de brins, deux rideaux striés et un long filament : sombres devant le
disque, ils brillent au-delà du limbe. Un tapis de spicules borde le limbe.
Autour, la couronne (Cinéma seulement) suit le profil de Baumbach : trous
coronaux sombres aux pôles, traversés de plumes qui s’évasent avec la
hauteur, rais fins ailleurs, et un jet en casque au-dessus de chaque
protubérance, avec sa cavité sombre et sa tige. En lumière blanche, le
centre-bord est creusé pour l’écran, comme sur une photo linéaire, et les
étoiles s’éteignent presque. Le Soleil vit à heure
fixe : toutes les 60 à 90 s de temps disque, une éruption sur une région
tirée au sort. Deux rubans s’écartent de part et d’autre de la ligne
d’inversion, puis une arcade de boucles s’allume, blanche, et refroidit en
une vingtaine de secondes. Ensuite la pluie coronale tombe le long des
brins, de plus en plus vite vers le pied. De temps en temps une arche se
soulève et disparaît, puis se reforme. La touche E ou le bouton « Éruption » en
déclenche une sur la région au centre de l’image. Avec
`prefers-reduced-motion`, elle monte lentement, sans éclair. Tout dépend du
seul temps disque (`sun_events` dans `camera.rs`, recopiée dans
`index.html`) : la pause et la vitesse s’appliquent, et un même instant
donne la même image. Sur une GTX 1070, la scène coûte au plus 5,5 ms à la
résolution interne par défaut de 1440 × 810. Sur un GPU faible, le pilote de
qualité baisse d’abord la résolution, puis le budget de pas. Au Soleil, ce
budget règle le détail : sous 120 pas, il y a moins de brins dans les boucles,
moins de fils dans les arches, moins de pas dans les rideaux et moins
d’octaves dans le mouchetis. Il ne grandit pas au repos, pour que le détail
ne change pas quand la caméra s’arrête.
Chaque motif s’efface
vers sa moyenne quand il devient plus fin que le pixel. Trois options, au
Soleil seulement : l’**activité** (minimum : deux régions actives ; moyenne,
par défaut : six ; maximum : dix, avec plus de pores), les **boucles
coronales** et la **couronne**, ces deux dernières dessinées en Cinéma
seulement. Elles sont dans le menu Avancé (JS), l’onglet Scientifique (Rust
web) et le menu Options (gpui), et dans l’URL de l’édition JS, qui garde la
vue (`?cam=sun&syaw=&spitch=&sdist=`, plus `sact=0|2`, `sloops=0`,
`scorona=0` hors des valeurs par défaut). Le plan des lots est dans
[SOLEIL](docs/roadmap/SOLEIL.md) ; les trois éditions côte à côte, dans
[SOL](docs/validation/SOL.md#sol8--finitions-et-preuves). Captures et temps des
vues de référence : `SUN_SHOTS=dossier SUN_BENCH=200 cargo test -p
gargantua-wgpu --release sun_views -- --ignored --nocapture`. `SUN_VIEW=nom`
limite le banc à une vue ; `SUN_TURN=72` ajoute un tour complet autour d’une
région, `SUN_TURN_AT=x,y,z` autour d’un autre point de la surface et
`SUN_TURN_UP=0` au ras de celle-ci. `SUN_TONE=aces|reinhard|eht`,
`SUN_HDR=1|2` et `SUN_BLOOM=0` changent la courbe de tons, la sortie et le
bloom des captures. `SUN_T=t` fixe le temps disque, `SUN_FLARE=i` ou
`i@a` demande une éruption sur la région i, partie à cet instant ou a
secondes plus tôt, `SUN_AGES=a,b,…` capture la vue à ces âges, et
`SUN_REDUCED=1` imite `prefers-reduced-motion`. `SUN_SIZE=1008x567` change
la taille du rendu et `SUN_OPTIONS=2,1,0` les options (activité, boucles,
couronne) ; `node tools/bench-sun.js` mesure les mêmes vues dans l’édition
JS, passe par passe, au chronomètre GPU (`OPTIONS=` pour les options).

## Film hors ligne

`npm run film -- films/survol.mp4` calcule le survol de 34 secondes image par
image, en 3840 × 2160 et 24 images par seconde, puis l’encode sur la machine
avec `ffmpeg`. Chaque image additionne la lumière de 16 instants, obturateur
ouvert la moitié du temps : le flou de bougé est celui d’une caméra, ajouté
avant l’éclat de l’objectif et la courbe de la pellicule. Le gaz est tracé en
pleine résolution, sans les deux échelles du direct.

```bash
npm run film -- films/ocean.mp4 --plan ocean --son
npm run film -- films/glace.mkv --plan glace --son --de 40 --a 50
npm run film -- films/chute.mp4 --plan chute       # la chute, 40 s
npm run film -- films/essai.mp4 --taille 1280x720 --de 12 --a 16
npm run film -- films/affiche.png --de 13          # une seule image
npm run film -- films/survol-hdr.mp4 --hdr         # HDR10
npm run film -- films/survol.mp4 --h264            # lu partout, 8 bits
```

Avec `--son`, le film reprend l’ambiance et les bruitages du plan, en stéréo
à 48 kHz. Le MP4 utilise AAC à 192 kbit/s et le MKV utilise FLAC sans perte.
Pendant le survol de l’océan, le vent et les vagues apparaissent à la descente.
Dans l’espace, seul le grave de Gargantua subsiste près du trou. L’orgue reste
désactivé. Sans `--son` ou avec `--muet`, le film reste silencieux. Les images
PNG n’ont jamais de piste audio.

Le mixeur suit la trajectoire depuis le départ, même pour un extrait avec
`--de`. Il écrit le son une fois, à l’assemblage final, y compris après une
interruption. Changer le flou de mouvement ne modifie pas les bruitages.

Sans argument, la commande affiche toute l’aide. Le film s’écrit par tronçons de
deux secondes : après un arrêt, la même commande reprend au dernier tronçon
fini. `films/` n’est pas suivi par git. Durées et preuves :
[MATIERE](docs/validation/MATIERE.md#film-hors-ligne-ma16).

### Piliers de la Création

Une scène à part elle aussi : `shaders/wgsl/nebula.wgsl`, `nebula.rs` dans `gargantua-core`
(caméra, survol) et dans `gargantua-wgpu` (rendu). À la première visite, le GPU sculpte puis
éclaire un volume de 128³ cellules. Les couleurs sont conventionnelles et les faces
cachées reconstituées. L’URL de l’édition JS garde la vue
(`?cam=nebula&nx=&ny=&nz=&nyaw=&npitch=&ndist=&nfield=`). Mesures et limites :
[NEBULEUSE](docs/roadmap/NEBULEUSE.md#résultats-neb4).

## Organisation du projet

```text
index.html             application autonome et shaders embarqués
stars-hyg.js           catalogue HYG de la V2
stars.js               catalogue historique de la V1
legacy/index.html      V1 figée, seul le chemin de stars.js est adapté
shaders/wgsl/          sources WebGPU
web/navigator.*        menu des destinations, commun aux deux éditions web
assets/destinations/   images de ce menu
tools/embed-shaders.js synchronisation des shaders avec index.html
tools/embed-navigator.js idem pour le menu, dans index.html et web/index.html
tools/check.js         contrôles statiques et identité WGSL source/embarqué
tools/lint-js.js       règles JavaScript du projet
tools/build-hyg.py     génération du catalogue HYG (npm run stars)
```

Après une modification dans `shaders/` ou du menu des destinations, il faut
réintégrer les sources dans les pages :

```bash
npm run embed
npm run check
npm run lint
```

La vérification CPU regroupe les tests numériques et temporels, le contrôle
des sources et le lint. La suite GPU les complète dans un environnement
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
Les essais matériels tournent sans fenêtre : le GPU réel passe par le
`chromium-headless-shell` de Playwright (binaire par défaut). `HEADFUL=1`
seulement si l’on demande explicitement à voir la fenêtre, voir
[EXECUTION-IA](docs/roadmap/EXECUTION-IA.md#6-commandes-disponibles). `API=webgl2` est refusé par les outils.
Les comparaisons `BASELINE=<commit>` utilisent WebGPU, même pour un ancien commit.

Pour distribuer la page et son secours : `npm run package` génère
`artifacts/gargantua/` avec `index.html`, `stars-hyg.js`, `stars.js`, `legacy/index.html`,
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
