# SOL — Soleil

Plan et lots : [SOLEIL](../roadmap/SOLEIL.md). GTX 1070 Pascal, Linux,
WebGPU Vulkan matériel ; Chromium headless-shell (Playwright) pour les
éditions web, sway headless isolé pour l'application gpui.

## SOL0 — Destination, caméra, pipeline

- **Livré.** Quatrième destination « Soleil » dans les trois éditions : carte
  du menu (image provisoire tirée du prototype), mode de caméra `Sun`,
  approche de 7 s de 9 R☉ à 1,45 R☉, limbe en travers de l'image, glisser
  ralenti près de la surface, molette sur l'altitude (1,06 à 12 R☉), HUD
  (distance, altitude, regard, échelle de temps). URL de l'édition JS :
  `?cam=sun&syaw=&spitch=&sdist=`.
- **Rendu.** `shaders/wgsl/sun.wgsl` après `scene.wgsl`, point d'entrée
  `fsSun`, pipeline compilé à la première visite. En JS, une disposition
  explicite garde valide le groupe de liaisons de la scène ; tant que le
  pipeline compile, l'image précédente reste. Contenu volontairement simple :
  centre-bord en trois bandes, deux taches par région active (6 régions en
  littéraux, lois de Joy et de Hale), plages, couronne de Baumbach comprimée en
  Cinéma, ciel HYG atténué, limbe filtré analytiquement.
- **Exclusions.** Au Soleil : ni sonde, ni planète, ni trou de ver, ni écran
  scindé, ni cache de rayons. Demander l'un d'eux ramène au trou noir. En
  quittant le Soleil, la caméra retrouve sa dernière orbite.
- **Écart au plan.** Gain Cinéma 3,0 au lieu de 7,1 : au-delà, l'épaule de
  l'AgX de `final.wgsl` blanchit l'orange (le prototype utilisait un AgX
  différent). En lumière blanche, l'AgX comprime l'assombrissement du bord :
  0,45 du centre à μ = 0,3 s'affiche à 0,86 de sa valeur d'écran. À reprendre
  en SOL5. *Repris en SOL5 : gain 6,0 compensé par l'exposition, centre-bord
  creusé pour l'écran.*

| Contrôle | Résultat |
| --- | --- |
| `cargo test -p gargantua-core` | 9/9, dont le tour des 4 destinations |
| `cargo test -p gargantua-wgpu` | 6/6 ; `sun_renders_natively` : naga, limites gpui, centre > bord, bord plus rouge, couronne en Cinéma, même image deux fois, **Gargantua identique à l'octet après la visite** |
| `npm run verify` | ok |
| `npm run test:web` | ok ; menu à 4 cartes sur une ligne à 1440 px, passage par le Soleil sans erreur, Rust et JS, 1440 × 810 et 390 × 844 |
| `npm run verify:gpu` | 8/8 PASS |
| Images par seconde, arrivée | 60 (Rust et JS, 1280 × 720) ; gpui 56–60 (1440 × 810) |

## SOL1 — Photosphère

- **Livré.** Lumière blanche (style Physique) dans `sun.wgsl` :
  - **granules** de 1,5 Mm en diagramme de puissance à poids pulsés (naissance,
    croissance, disparition en 8 à 20 s d'écran), joints doux de largeur
    variable, cœurs arrondis, granules explosifs à centre sombre ;
  - **réseau supergranulaire** à 30 Mm, à 2 % au centre du disque et plus
    marqué vers le bord ;
  - **taches** : pénombre de quelques centaines de filaments radiaux,
    légèrement tordus, à têtes claires côté ombre ; ombre à 2 % avec points
    ombraux rares ; pont de lumière sur certaines taches de tête ; pénombre
    d'un seul côté sur certaines taches de queue ; pores sans pénombre ;
  - **effet Wilson** : l'ombre est lue 600 km plus bas, décalée vers le
    centre du disque ;
  - **facules** en `(1 − μ)²` autour des régions, à partir de μ ≈ 0,8.
- **Anti-crénelage.** Chaque motif (granules, réseau, filaments, points
  ombraux) s'efface vers sa moyenne quand l'empreinte du pixel approche sa
  taille. L'empreinte suit la distance et l'inclinaison. Une descente de 12 à
  1,06 R☉ ne montre pas de moiré.
- **Mesure des temps.** Temps de mur, images enchaînées sans attente, et
  minimum de quatre passes de cinq lots. Une autre session faisait tourner
  des tests GPU en même temps : ces temps sont des majorants.
- **Écarts au plan.**
  - Les cellules cherchent 27 germes et non 8. Avec 8 germes, un germe lourd
    hors du bloc l'emportait et laissait des coutures. Le coût reste dans le
    budget.
  - Le réseau est une crête de bruit, pas un second jeu de cellules :
    celui-ci coûtait autant que les granules pour un motif à 2 %.
  - La pénombre est plus sombre qu'en vrai : 0,56 en moyenne contre environ
    0,75. Avec l'AgX actuel, une pénombre à 0,7 paraissait plus claire que les
    granules autour (à reprendre en SOL5).
  - Le test prévu `tools/test-gpu-sun.js` est remplacé par des tests natifs
    dans `headless.rs`. Ils lisent la luminance avant tone mapping, ce que la
    page web ne permet pas sans modifier la chaîne.

| Contrôle | Résultat |
| --- | --- |
| `sun_photosphere_profile` : profil hors régions ÷ `sunLimb`, μ de 0,2 à 1, trois empreintes, 7 100 points chacune | écart max 0,23 % (seuil 2 %), trois bandes |
| Granulation, contraste rms au centre, résolue / à 0,6 granule / de loin | 14,4 % / 8,7 % / 0,02 % |
| Ombre (cœur des 12 taches, avant tone mapping) | 0,022 à 0,024 du Soleil calme ; à l'écran ≈ 31/255 |
| Pas de NaN à μ = 0 et 10⁻⁴, ni à 1,06 et 12 R☉ | ok ; vérifié en injectant un NaN : les deux tests échouent |
| Photosphère seule, 1280 × 720 (vue − ciel vide, `sun_views` avec `SUN_BENCH`) | gros plan des granules 1,12 ms ; région active 1,37 ; grande tache 1,40 ; groupe de taches 1,44 ; tache près du bord 0,90 ; limbe 0,53 ; disque entier ≈ 0 (budget 1,5) |
| `cargo test -p gargantua-wgpu` | 7/7 (+ `sun_views` ignoré, outil de capture) |
| `npm run verify`, `npm run test:web` | ok ; 60 i/s, Rust et JS identiques, aucune erreur |

## SOL2 — Chromosphère

- **Livré.** Style Cinéma (Hα, couleurs d'instrument) dans `sun.wgsl` :
  - **champ horizontal** `sunField` : les deux pôles de chaque région, de
    polarités opposées, sur un champ calme aléatoire ;
  - **fibrilles** : bruit étalé le long du champ sur sept prises, en trois
    octaves (4 Mm, 1,2 Mm, et 0,4 Mm pour les gros plans) ;
  - longues fibrilles autour des régions, mouchetis court et peu contrasté
    ailleurs ;
  - réseau supergranulaire en taches douces, plages claires entre les
    taches ;
  - ombre et pénombre visibles à travers ;
  - variation lente à grande échelle, assombrissement doux et liseré clair au
    bord.
- **Hachures (défaut 2 du prototype).** Le chemin des prises suit la
  courbure : la direction est relue à 1,5 prise de chaque côté. C'est la
  variante « courbure » du plan. Le tramage par pixel aurait laissé du bruit
  dans toute image prise caméra en mouvement, avant que l'accumulation ne le
  lisse. Aucune hachure visible autour des taches à pleine résolution.
- **Trois défauts trouvés en gros plan, et corrigés.**
  - Un arc net, là où le champ tourne de 90° en une prise et demie : le signe
    de la direction relue y basculait. Elle revient désormais en douceur vers
    la direction du pixel.
  - Des ondulations en travers des octaves fines. Leurs prises étaient
    espacées de 0,9 cellule ; elles le sont maintenant de 0,45 et 0,3.
  - Des coutures droites le long des plans de la grille du bruit le plus fin.
    Le hachage flottant de `scene.wgsl` y amplifiait un écart d'arrondi
    d'environ 1e-5 entre les deux faces d'une cellule. Il est remplacé par un
    hachage entier, exact. Les plis des granules en lumière blanche, attribués
    en SOL1 aux 8 germes, avaient la même cause.
- **Moiré.** Chaque octave (fibrilles, mouchetis, plages, réseau) s'efface
  avant d'atteindre deux pixels par période. Le disque entier ne garde que
  les grandes échelles, le réseau et les plages.
- **Coût.** Le hachage entier et les nouvelles octaves ont d'abord dépassé
  le budget de SOL1 en Physique. La division entière par germe dans les
  cellules a été retirée : trois boucles imbriquées, une seule conversion par
  cellule. Les 27 sinus des pulsations sont remplacés par une onde
  triangulaire lissée, et la déformation la plus fine des granules
  (amplitude 0,07) est supprimée. La Physique est maintenant plus rapide
  qu'en SOL1.
- **Mesure.** Une autre session faisait tourner des tests GPU en continu. Le
  banc garde le minimum de vingt lots de 40 images, ce qui retrouve les
  valeurs de SOL1 mesurées sur un GPU libre.

| Contrôle | Résultat |
| --- | --- |
| Cinéma, surface seule à 1280 × 720 (vue − ciel vide) | tache 3,20 ms ; groupe de taches 2,64 ; région 2,48 ; gros plan 2,34 ; tache près du bord 1,82 ; limbe 1,02 ; disque entier 0,26 (budget 4) |
| Physique, même mesure | 0,85 à 1,17 ms en gros plan (SOL1 : 1,12 à 1,46) |
| Disque Cinéma jamais uniforme (`sun_renders_natively`) | écart-type de la luminance 6,5 niveaux, seuil 5,5 (SOL1 : 4,2) |
| Profil de la photosphère après le changement de hachage | écart max 0,23 %, granulation 14,5 % rms |
| Hachures, arcs et coutures, gros plans agrandis × 2 | aucun |
| `cargo test -p gargantua-wgpu` | 7/7 |
| `npm run verify`, `npm run test:web` | ok ; 60 i/s, Rust et JS identiques, aucune erreur |

## SOL3 — Boucles coronales

- **Livré.** Boucles analytiques en Cinéma, `sunLoops` dans `sun.wgsl` :
  - six faisceaux par région, huit brins chacun (48 par région) ;
  - chaque brin est une ligne de dipôle enfoui, `r = L sin²θ`, de θ = 0,42 à
    2,72 ;
  - longueurs et éclats très inégaux, quelques brins dominants ;
  - balancement et cisaillement lents par faisceau ;
  - pieds répartis sur la région, pour que les faisceaux ne s'emboîtent pas ;
  - sommets élargis et flous, à flux constant, et nœuds qui descendent le
    long des jambes ;
  - halo large par faisceau, autour de son arche médiane ;
  - couleur de l'orange au crème selon la taille.
- **Méthode.** Recherche grossière sur 8 cordes projetées en travers du
  rayon, puis deux pas de Newton et la distance à la vraie courbe, pas à sa
  tangente. Gaussienne élargie au pixel, flux conservé, coupée à e⁻¹². Les
  points des cordes viennent d'une table de 9 constantes (sin²θ cos θ,
  sin³θ) : ni sinus ni cosinus avant le raffinement.
- **Deux branches.** Un minimum par jambe. Chaque jambe est raffinée dans sa
  moitié seulement. Sinon le pas de Newton d'une jambe franchit le sommet,
  prend le croisement de l'autre et le compte deux fois. Au sommet, les deux
  se rejoignent et ne comptent qu'une fois. Plus de tirets ni de couture au
  sommet.
- **Profondeur.** Les boucles derrière la boule sont masquées par elle. Les
  pieds s'enfoncent sous la surface avec un fondu de quelques Mm.
- **Défaut trouvé et corrigé.** Des traits droits prolongeaient les brins au
  sommet et aux bords des faisceaux. La distance était mesurée à la tangente
  du point de Newton : elle l'est maintenant à la courbe.
- **Coût, dans l'ordre du plan.**
  1. 48 brins par région.
  2. Boîtes ajustées au lieu de sphères, à trois niveaux : la région, le
     faisceau (et son halo), puis chaque brin. Chaque brin est un petit
     tournant du repère de son faisceau (`ax = axB + nB·skew`,
     `up = upB − nB·phi`). Le rayon passe une fois dans ce repère, et la
     boîte d'un brin se teste alors en quelques multiplications-additions.
     S'y ajoutent une portée par jambe (flou le plus large plus la flèche des
     cordes, 0,031 L) et le raffinement de la seule jambe à portée.
  3. La texture CPU n'a pas servi : retirer l'arithmétique ne changeait plus
     le temps. Le coût venait des registres. Dans `fsSun`, le code des
     boucles réduisait l'occupation du GPU pour toute la surface, même là où
     il n'y a pas de boucle.
  4. Les boucles ont donc leur propre point d'entrée, `fsSunLoops` (devenu
     `fsSunAtmosphere` en SOL4). Il est
     tiré dans la même passe que `fsSun` et ajouté par mélange additif, en
     Cinéma seulement, dans les trois éditions. La demi-résolution est restée
     inutile.
- **Exactitude des tests de rejet.** Images rendues avec les tests désactivés,
  y compris le tri par jambe : identiques au bit près sur les 82 images (vues
  de référence, descente, tour complet).

| Contrôle | Résultat |
| --- | --- |
| Boucles seules à 1280 × 720 (SOL3 − SOL2, mesurés en alternance) | **région 2,59 ms** (budget 4) ; boucles de profil 1,14 ; limbe 0,88 ; disque entier 0,61 ; groupe de taches 2,83 ; tache près du bord 3,65 ; tache vue de près, au milieu des boucles, 4,75 |
| Physique | inchangée (0,52 à 1,65 ms par vue) |
| Tour complet autour d'une région, 72 images (`SUN_TURN=72`) | aucun brin qui saute ou clignote ; écart entre images voisines continu, sans pic |
| Segments | invisibles, gros plans agrandis × 3 |
| Présence (`sun_renders_natively`) | 81 pixels clairs au sommet de l'arcade en Cinéma, 0 en Physique et 0 sans boucles |
| `cargo test -p gargantua-wgpu` | 7/7 |
| `npm run verify`, `npm run test:web` | ok ; 60 i/s ; boucles dans les éditions Rust et JS, aucune erreur |

La vue `tache` (0,12 R☉ au-dessus d'une tache, au milieu des boucles) dépasse
4 ms. Elle n'est pas le critère du lot ; SOL7 devra la ramener dans le budget
de la scène.

## SOL4 — Protubérances, filaments, spicules

- **Livré.** En Cinéma, dans `fsSunAtmosphere` (l'ancien `fsSunLoops`), après
  les boucles :
  - deux **arches** (`sunRope`) : 64 brins autour d'un axe arqué et
    irrégulier (hauteur, cambrure et dévers modulés), un cœur diffus
    grumeleux, des nœuds qui glissent le long des brins ; un brin sur dix
    retombe vers la surface ;
  - deux **rideaux** (`sunHedge`) : 20 pas dans leur boîte, nappe ondulée,
    épaisseur et densité qui varient le long de la nappe, stries verticales,
    arcades ouvertes à la base, sommet déchiqueté ;
  - un long **filament** : le même objet, plus bas, plus mince et sinueux ;
  - des **spicules** : cinq couches de jets de 2 à 15 Mm hors du disque.
- **Placement.** Sur les lignes d'inversion de polarité entre régions : arches
  entre les régions 2 et 5, puis 0 et 2 ; rideaux entre 1 et 3, puis 0 et 5 ;
  filament entre 1 et 4.
- **Transfert.** Chaque objet a une épaisseur optique τ et une fonction
  source S : `I = I_derrière·e^−τ + S·(1 − e^−τ)`. La sortie porte
  l'émission en couleur et l'absorption en alpha, mélangée par
  `One, OneMinusSrcAlpha`. Devant le disque l'objet cache presque tout
  (absorption 0,9) et paraît sombre, car S est plus faible que la
  chromosphère. Devant le ciel il ne cache que 0,45 de la couronne : en Hα
  cette lueur est une stylisation, étalée le long du rayon. Là, son émission
  est portée à 1,9 S pour se détacher de cette couronne claire. Le passage
  se fait par la couverture antialiasée du limbe, celle de `fsSun` : continu
  pendant la rotation.
- **Couleur.** Brun-rouge où c'est mince, orange clair où c'est épais :
  `mix((0,75 ; 0,16 ; 0,02), (1 ; 0,36 ; 0,07), a²)`, a étant l'opacité.
- **Défauts trouvés et corrigés.**
  1. Arêtes droites au sommet de l'arche : les deux moitiés y trouvaient le
     même croisement et le comptaient deux fois. Elles se rejoignent
     maintenant, comme pour les boucles.
  2. Brins en zigzag : une hélice de 5 à 8 radians échantillonnée en cordes
     se cassait. Torsion ramenée à 2 à 4,5 radians et retombées élargies : les
     brins suivent l'arche, comme les brins alignés sur le champ des photos.
  3. Rideau en carton découpé vu de face : opaque à saturation, ses stries
     disparaissaient. Épaisseur optique divisée par trois.
  4. Pointillé du rideau et du filament vus en enfilade : un pas franchissait
     plusieurs stries. Les stries se fondent vers leur moyenne (0,15, par
     Monte-Carlo) quand le pas couvre plus de 0,7 à 2,5 radians de leur
     phase.
  5. Grain des spicules résolus : des jets de 0,55 Mm faisaient 2 pixels de
     large. Ils font 1,2 Mm ; le liseré moyen règne sous 14 pixels pour
     10 Mm, la transition va jusqu'à 40.
- **Coût, dans l'ordre.**
  1. Boîtes englobantes dans le repère de chaque objet, au lieu de sphères.
  2. Masques de cordes : un bit par corde de l'axe proche du rayon.
  3. Parcours des seuls points utiles, bit après bit
     (`countTrailingZeros`), au lieu des 25 points de chaque brin :
     −1,4 ms au limbe.
  4. Masques par rayon de brin (0,09 ; 0,12 ; 0,15 H) : un brin mince ne
     visite que les cordes à sa portée (1,4 rad + 0,04 H).
  5. 16 cordes par brin au lieu de 24, nœuds par deux sinus au lieu d'un
     bruit 3D.
  6. Un tableau des points de l'axe partagé par les brins était plus lent
     (+0,9 ms sur le disque) : abandonné.
- **Exactitude des tests de rejet.** Boîte de l'arche et tous ses masques
  désactivés : les 38 images des vues de référence et de la descente sont
  identiques au bit près. La boîte du rideau sert aussi d'intervalle
  d'intégration. Agrandie de 20 à 60 %, à 60 pas dans les deux cas, elle ne
  change l'image que de 0,5 à 0,7 sur 65 535 en moyenne : du bruit
  d'échantillonnage.

| Contrôle | Résultat |
| --- | --- |
| Protubérances et spicules à 1280 × 720 (avec − sans, mesurés en alternance) | **limbe 2,68 ms, rideau 1,46, disque 1,19** (budget 3) ; filament vu de dessus 2,37 ; boucles de profil 2,94 ; région 1,04 |
| Prototype (arche seule au limbe) | 4,1 ms |
| Bords artificiels | aucun dans `limbe`, `rideau`, `disque` ; tours de 12 images au ras de la surface autour de l'arche, des deux rideaux et du filament (`SUN_TURN_AT`, `SUN_TURN_UP=0`) sans bord de boîte |
| Filament au limbe | sombre sur le disque, clair au-delà, sans saut pendant la rotation |
| Présence (`sun_renders_natively`) | bande du filament à 0,84 du disque autour ; arche 123 contre 93 pour le ciel à la même hauteur ; rien en Physique |
| Physique | inchangée : les protubérances ne sont tirées qu'en Cinéma |
| `cargo test -p gargantua-wgpu` | 7/7 |
| `npm run verify`, `npm run test:web` | ok ; 60 i/s ; protubérances dans les éditions Rust et JS, aucune erreur |

## SOL5 — Couronne, exposition, éblouissement

- **Livré : la couronne** (Cinéma, dans `fsSun`, `sunCorona`). Profil de
  Baumbach (K + F), comprimé par une puissance 0,62 comme avant, et porteur
  d'une structure :
  - **trous coronaux polaires** : à 0,36 du fond, bord à 31° du pôle au ras
    de la surface, évasé à 64° vers 2,6 R☉ (champ ouvert super-radial) ;
  - **plumes** dans les trous et **rais** fins ailleurs : un bruit lu au pied
    de la ligne de champ, donc constant le long d'elle ; les plumes
    s'évasent avec les trous ;
  - **jets en casque**, un au-dessus de chaque protubérance : une nappe le
    long du canal, en dôme pointu jusqu'à la cuspide (1,74 à 1,97 R☉), puis
    une tige étroite penchée vers l'équateur. Le gaz pincé dans la tige est
    plus dense (flux conservé à travers la nappe) et décroît plus lentement
    que la couronne calme (+0,1 r⁻³) : les tiges ressortent au loin. Une
    **cavité** sombre entoure la protubérance dans le bas du dôme.
- **Méthode.** Le fond suit le paramètre d'impact ρ du rayon. Les plumes et
  les rais sont lus là où le rayon traverse le plan qui passe par le centre
  et fait face à la caméra : une ligne radiale de ce plan reste droite à
  l'écran, même de près. Dos au Soleil, ce point file vers l'infini le long
  du rayon : on voit les structures radiales converger vers leur point de
  fuite. Les casques sont de vrais objets 3D : intégrale
  analytique d'une gaussienne anisotrope à travers la nappe, au point du
  rayon le plus proche de l'axe du casque. Face à la nappe on voit un
  éventail large et pâle, par la tranche un rai étroit et clair ; la
  parallaxe est juste quand la caméra tourne.
- **Défauts trouvés et corrigés.**
  1. **Couronne fantôme en regardant à l'opposé du Soleil** (déjà dans
     SOL0) : le profil ne dépendait que de ρ, nul dos au Soleil, donc
     maximal. La part du rayon devant la caméra vient maintenant d'une forme
     fermée pour une densité en r⁻⁴, et le profil est lu au rayon du gaz
     visible le plus proche : la caméra, une fois le Soleil derrière. Luma
     moyenne dos au Soleil à 3 R☉ : 126 → 5.
  2. Tiges sortant à l'antipode : la droite de l'axe traversait le Soleil.
     Rien sous la base.
  3. Coin lumineux près de la caméra : une tige vue dans sa longueur. La
     colonne est bornée (sin ψ ≥ 0,3), la coupure à la caméra suit la
     longueur de la colonne, et une tige vue de bout s'efface.
  4. Plumes en volutes de près, puis taches de camouflage au-dessus du
     limbe à 1,06 R☉ : lues au point le plus proche du centre, elles
     tournaient le long d'un même rayon de l'écran ; le fondu vers le plan
     face à la caméra mêlait deux directions. Une seule lecture, continue :
     là où le rayon traverse ce plan, point qui part le long du rayon quand
     on se détourne du Soleil, vers le point de fuite des structures
     radiales.
  5. Plumes en faisceaux de projecteur à l'arrivée : contraste ramené de
     4 à 2,4 entre plume et inter-plume (1,7 après compression).
  6. Risque de NaN : la cavité avait une largeur nulle à la cuspide. Elle
     ne se calcule plus qu'au-dessous, avec une largeur minimale.
- **Gains et exposition.** Le seuil effectif du bloom est vers 7,95 avant
  exposition : le genou de `bright.wgsl` ne laisse rien passer sous
  7,4 + 0,55. Avec le gain 3,0 de SOL0, le disque Cinéma valait 3,3 en médiane :
  rien ne dépassait. **Gain Cinéma 6,0, exposition Soleil Cinéma 0,9** au
  lieu de 1,8 (`SUN_EXPO_CINEMA`, Rust et JS) : le produit reste 5,4, l'écran
  ne change pas, mais la scène double. Le plan proposait de partir de 7,1 :
  le disque moyen aurait valu 8,6, au-dessus du seuil, et tout le disque
  aurait diffusé. Physique inchangée (gain 2,2, exposition 1,8).

  | Canal max avant exposition, vue `disque` | moyenne | p50 | p90 | p99 | > 7,95 |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | Cinéma | 7,25 | 7,27 | 8,33 | 9,29 | 27 % |
  | Physique | 5,55 | 5,70 | 6,35 | 6,52 | 0 % |

- **Centre-bord à l'écran** (lumière blanche). Les courbes de tons
  travaillent sur le logarithme de la lumière et divisaient par deux
  l'assombrissement : 0,73 du centre à μ = 0,3 au lieu de 0,56. `sunSurface`
  le creuse une fois de plus, en luminance seulement
  (`SUN_LIMB_DEEPEN = 0,7`) ; `sunPhotosphere`, testée par
  `sun_photosphere_profile`, n'a pas changé. Profil mesuré à l'écran (AgX,
  lumière linéaire) contre la formule à 550 nm :

  | μ | 1 | 0,8 | 0,6 | 0,5 | 0,4 | 0,3 | 0,2 |
  | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
  | Écran | 1 | 0,899 | 0,783 | 0,715 | 0,647 | 0,567 | 0,472 |
  | Formule | 1 | 0,897 | 0,775 | 0,708 | 0,635 | 0,558 | 0,477 |

- **Ciel.** Physique : étoiles à 0,015 au lieu de 0,06, la plus brillante
  à 64 sur 255 au lieu de 119, comme sur une vraie pose. Cinéma : 0,35
  inchangé en scène, donc moitié moins à l'écran avec l'exposition : la plus
  brillante à 162. L'atténuation par la couronne passe de 0,6 à 0,3, la
  couronne ayant doublé en scène.

| Contrôle | Résultat |
| --- | --- |
| Pixels saturés, vue `disque` | **0 %** en AgX (critère < 1 %) ; 0 % en ACES, Reinhard, HDR étendu et PQ ; aucun blanc plat. En EHT, 22 % du disque Physique a le rouge à 255 : l'orange de la palette, pas du blanc |
| Fibrilles avec le bloom | détail fin (écart type d'un passe-haut 9 × 9 sur le disque) à 0,98 de sa valeur sans bloom dans `disque` et `region`, 0,99 dans `limbe`, 1,00 dans `boucles` |
| Soleil ↔ Gargantua (`sun_switch_without_flash`) | aucun pic, ni en moyenne ni sur les 2 % les plus clairs, dans les deux sens et les deux regards : l'image passe directement de l'avant à l'après. Éditions JS et Rust web, 30 captures pendant chaque passage : pas de pic non plus |
| Structure (`sun_renders_natively`) | à 1,3 R☉ : pôles 43, ceinture 68, écart par angle 0,19 du moyen (halo de SOL4 : aucun) ; dos au Soleil : luma 5 (SOL4 : 126) ; centre-bord 0,52 en lumière linéaire, μ de 0,19 à 0,37 (SOL4 : 0,72) |
| Coût, Cinéma, 1280 × 720 (SOL5 − SOL4, deux tours en alternance) | disque +0,38 ms (2,94), limbe +0,33 (6,14), rideau +0,34 (4,95), boucles +0,38 (5,60), région +0,07, filament ≈ 0, ciel seul +0,39 ; Physique : 0 |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 8/8, 9/9 |
| `npm run verify`, `npm run test:web`, builds WASM et gpui | ok ; 60 i/s à l'arrivée, Rust et JS ; gpui dans un sway isolé, couronne visible |

## SOL6 — Éruptions et vie

- **Livré.**
  - **Éruptions** à heure fixe : un créneau de 75 s de temps disque, une
    éruption qui démarre entre 0 et 15 s après le début du créneau, donc
    60 à 90 s d'écart. Le numéro du créneau, haché, donne la région, l'énergie
    (0,35 à 1) et la montée (1 à 2 s). En Hα, deux rubans clairs naissent de
    part et d'autre de la ligne d'inversion de la région. Ils sont déchiquetés,
    avec des noyaux qui scintillent, recourbés à leurs bouts, et s'écartent
    (0,12 → 0,44 du rayon de la région en une trentaine de secondes) sur une
    plage qui s'éclaire. Puis l'arcade : les faisceaux bas s'allument blancs
    les premiers, les hauts jusqu'à 9 s plus tard, et chacun revient à
    l'orange en 9 s. Les grandes boucles du dessus ne prennent qu'un quart de
    cet éclat. Tout s'est éteint après 50 s. En lumière blanche, seules les
    éruptions d'énergie au-dessus de 0,6 montrent des noyaux, à peine
    visibles et brefs, comme sur le vrai Soleil.
  - **Pluie coronale** : deux perles par jambe sur un brin sur quatre, en
    continu, et sur tous les brins de l'arcade une fois refroidis. Une perle
    se forme au sommet et sa position suit le carré du temps : elle accélère
    vers le pied.
  - **Jaillissement** : un créneau de 240 s sur deux, une des deux arches
    se soulève. Ses pieds restent en place, son sommet monte de plus en plus
    vite et elle s'amincit (densité en 1/√g). À 20 s elle a disparu, à
    3,6 fois sa hauteur. Elle se reforme entre 40 et 75 s.
  - **Touche E et bouton « Éruption »** dans les trois éditions : dans le menu
    à côté de « Traverser » (JS), dans le panneau de commandes (Rust web),
    dans le menu Options (gpui). Ils déclenchent tout de suite une éruption
    d'énergie 1 sur la région active la plus proche du centre de l'image
    parmi celles tournées vers la caméra (région 0 à l'arrivée). Un toast
    confirme, ou prévient « temps arrêté » en pause. Le HUD du Soleil et
    l'aide des raccourcis citent la touche.
  - **`prefers-reduced-motion`** (JS et Rust web, lu et suivi par
    `matchMedia`) : montée en 8 s au lieu de 1 à 2, énergie × 0,6, et donc
    aucun éclair. gpui n'a pas de signal du système pour cette préférence :
    `CameraController::reduced_motion` reste à faux.
- **Méthode.** Les événements ne dépendent que du temps disque. `sun_events`
  (`camera.rs`), recopiée dans `index.html` sous le nom `sunEvents`, les
  calcule une fois par image en f64 : éruption programmée, éruption
  demandée (âge, énergie, montée, région), et hauteur et densité des deux
  arches. Au Soleil ils passent dans trois emplacements uniformes inutilisés
  là (`diskSpin`, `beta_pad`, `probe`). Le shader ne fait plus que les lire.
  La première version hachait le calendrier à chaque pixel, et dans les
  boucles pour chacune des 6 régions : +0,63 ms sur `rideau`, au-dessus du
  critère. Le même calcul fait par le CPU coûte 0,38 ms de moins. Un test
  fige le calendrier (`sun_events_schedule`), avec des valeurs relevées
  dans la version JS : les deux éditions tirent les mêmes éruptions.
- **Défauts trouvés et corrigés.**
  1. Les rubans ressemblaient à deux coups de pinceau droits et réguliers. La
     ligne ondule maintenant (bruit), la largeur et l'éclat varient le long du
     ruban, avec des tronçons faibles entre les noyaux.
  2. L'arcade éclairait aussi les grandes boucles, qui formaient des cercles
     blancs. Ces boucles ne prennent plus qu'un quart de l'éclat.
  3. Au déclenchement, toutes les boucles de la région passaient au blanc
     d'un coup : la teinte chaude s'appliquait avant que l'arcade ne
     s'allume. Le test `sun_flares` l'a vu : +1,6 de luma moyenne dès l'âge
     0. La chaleur suit maintenant l'allumage : 0 à l'âge 0.
  4. Jaillissement : au-delà de 4 fois sa hauteur, l'arche montrait des
     blocs rectangulaires, car ses fils sont des cordes de l'axe. Elle monte
     maintenant moins haut et disparaît à 3,6 fois sa hauteur.
- **Images regardées.**
  - Vue `region` à 0 ; 0,7 ; 1,5 ; 3 ; 6 ; 12 ; 20 ; 30 et 45 s : les rubans
    s'éclairent puis s'écartent, l'arcade s'allume à 6 s, est blanche à 12 s
    et redevient orange à 20 s, il reste des perles à 30 s, plus rien à 45 s.
  - Vue `boucles` de profil : arcade au-dessus du limbe, perles sur les
    boucles refroidies.
  - Vue `limbe` : l'arche monte, s'amincit, disparaît, se reforme, sans
    blocs.
  - Navigateur, vue d'arrivée en 1280 × 720 après E, JS comme Rust web :
    lueur des rubans à la base à 2 s, arcade blanche à 6 s, perles à 10 et
    14 s.

| Contrôle | Résultat |
| --- | --- |
| Même temps, même image (`sun_flares`) | rendu à t = 1000, puis à 1500, puis de nouveau à 1000 : octets identiques |
| Éruption demandée, 3 s après | 2,7 % des pixels gagnent plus de 25 de luma (critère du test > 0,5 %) ; luma moyenne +2,0 |
| Éruption programmée (créneau 11, région 0, 839,93 s) | 3,5 s après son début : 1,7 % des pixels plus clairs (critère > 0,5 %) |
| Mouvement réduit, 0,75 s après | luma moyenne +0,04 contre +1,21 sans la préférence (critère < 25 %) ; navigateur : rien de visible avant 2 s, puis une montée lente |
| Hausse de luminosité globale | vue `region`, éruption d'énergie 1, de 0,25 en 0,25 s : au plus +2,8 de luma moyenne par seconde (+7,7 au total sur 110, au sommet vers 10 s) ; en mouvement réduit +1,1 par seconde au plus, sommet +6,3 vers 16 s |
| Pause et vitesse (`sun_flare_asked_for`) | en pause le temps disque ne bouge pas et l'éruption non plus ; à la vitesse 2 il avance de 0,032 s en 16 ms |
| Coût hors éruption, Cinéma, 1280 × 720 (SOL6 − SOL5, deux tours en alternance) | disque +0,06 ms (3,00), limbe +0,07 (6,21), rideau +0,38 (5,32), boucles +0,04 (5,63), région +0,19 (6,80), filament +0,12 (5,92), ciel +0,01 (1,20) ; Physique : disque +0,01, région +0,02. Critère ≤ 0,5 ms : tenu |
| Coût pendant une éruption, vue `region` | +0,30 à +0,36 ms en plus |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 9/9 (+ `sun_flares`), 11/11 (+ `sun_flare_asked_for`, `sun_events_schedule`) |
| `npm run verify`, `npm run test:web`, builds WASM et gpui | ok. Touche E et bouton dans les trois éditions, toast « Éruption ». gpui dans un sway isolé : 60 i/s pendant toute l'éruption. Ce sway tombe à 25 i/s dès que le clavier virtuel `wtype` se ferme, éruption ou pas, et un binaire plus ancien fait de même : c'est l'environnement de test |

## SOL7 — Fluidité

- **Constat de départ.** La cible était déjà tenue avant tout changement.
  Mesuré au chronomètre GPU de l'édition JS (horodatage de chaque passe, la
  scène étant la première) sur GTX 1070, en 1440 × 810 à l'échelle 0,70
  (scène 1008 × 567) : au plus 5,39 ms de scène (vue `tache`, Cinéma, au
  repos) et 5,70 ms pour l'image entière. Le budget était de 8 ms pour la
  scène et de 16,7 ms pour l'image. Le lot porte donc sur les GPU plus
  faibles et sur les vérifications demandées.
- **Livré.**
  - **Le pilote de qualité règle le détail du Soleil.** Jusqu'ici, le budget
    de pas (`u.res_time_steps.w`) n'avait aucun effet au Soleil : sur un GPU
    faible, le pilote ne pouvait que baisser la résolution. `sunDetail()` en
    tire un facteur qui vaut 1 dès 120 pas (le défaut) et 0 au plancher de
    48 pas. De 1 à 0, on passe :
    - de 8 à 4 brins par faisceau de boucles ;
    - de 64 à 32 fils par arche ;
    - de 20 à 10 pas dans les rideaux et le filament ;
    - de 5 à 3 octaves dans le mouchetis.
    Chaque élément gardé compte pour ceux qu'il remplace, donc la lumière
    totale ne change pas. Au plancher, le coût baisse de 20 à 30 %
    (`tache` 5,59 → 4,24 ms, `boucles` 3,58 → 2,48, `limbe` 3,95 → 2,96).
    L'image reste propre : moins de brins, chacun un peu plus marqué, et
    l'arche garde sa forme.
  - **Pas de pas en plus au repos au Soleil** (JS et `camera.rs`). Au repos,
    le trou noir reçoit jusqu'à 48 pas de plus pour faire converger ses
    rayons. Au Soleil, ces pas ne servent qu'au détail : ils changeaient le
    détail à chaque arrêt de la caméra et alourdissaient le repos sur un GPU
    faible. Test `sun_steps_hold_at_rest`.
  - **Coupes par vue** : rien à ajouter. Les boucles ne sont dessinées qu'en
    Cinéma (passe `fsSunAtmosphere`), les spicules seulement hors du disque,
    et les rideaux, les arches et les boucles seulement dans leurs boîtes.
  - `tools/bench-sun.js` (banc JS, passe par passe) et `SUN_SIZE=WxH` pour
    `sun_views` (banc Rust).
- **Où va le temps** (vue `tache`, Cinéma, une partie coupée à la fois) :
  - toute l'atmosphère : 3,4 ms sur 5,7, dont 3,3 ms pour les boucles ;
  - les fibrilles : 1,3 ms ;
  - le mouchetis : 0,5 ms ;
  - les arches : 1,7 ms vues de profil (`limbe`), 0,1 à 0,3 ms ailleurs ;
  - le rideau : 0,1 à 0,3 ms ;
  - les spicules : rien de mesurable.
- **Défaut trouvé et corrigé.** Le nombre de brins, devenu variable,
  empêchait le compilateur de traiter la boucle des brins comme avant :
  +0,1 ms au détail par défaut sur `tache`. La boucle garde maintenant sa
  borne constante et s'arrête plus tôt quand il faut. La compensation
  s'applique une seule fois, à la somme. Reste +0,01 à +0,06 ms dans Chrome,
  rien de mesurable en Vulkan natif.
- **Pilote** (édition JS, vue `tache`, Cinéma, 1440 × 810). Le GTX 1070
  étant trop rapide, un GPU plus lent est simulé en multipliant les temps
  mesurés :
  - ×20, en mouvement : l'échelle passe de 0,60 à 0,51 et le pilote reste
    ensuite dans son budget de 28 ms ;
  - ×60, en mouvement : l'échelle descend à 0,25, puis le budget de pas de
    120 à 48. Le Soleil passe alors à son détail minimal ;
  - temps réels de nouveau : l'échelle remonte à 1,00 en une quinzaine de
    secondes, et les pas à 200.
  Le pilote ne corrige qu'une fois par arrêt de la caméra (0,70 → 0,49 au
  repos), comme ailleurs dans l'application. Je ne l'ai pas changé : les
  éditions Rust mesuraient alors l'intervalle entre images, qui ne descend
  pas sous 16,7 ms. Corriger sans cesse au repos ferait tomber n'importe quel
  GPU à 0,25. Elles mesurent depuis le temps GPU
  ([F3, éditions Rust](F3.md#éditions-rust)) : au Soleil, la scène Rust
  passe de 0,54 à 0,85, comme en JS.
- **Accumulation.** L'historique s'efface avec une constante de 45 ms de
  temps disque, quelle que soit la vitesse : à la vitesse 1, une image en
  garde environ 3 ; dès la vitesse 4, presque rien.
  - Image accumulée comparée à une image neuve au même instant : le même
    écart qu'entre deux images successives. Moyenne et 99ᵉ centile en luma :
    `granules` 0,30 et 1,0 ; `tache` 0,35 et 1,1 ; `limbe` 0,33 et 1,0. Aucune
    traînée, ni sur les granules ni ailleurs.
  - Lissage du tramage, comparé à une référence figée sur 240 images : à la
    vitesse 1, le pire pixel passe de 14 à 6 de luma sur `rideau`, de 14 à 10
    sur `limbe` et de 12 à 8 sur `region`. La moyenne ne change pas.
  - Pas de plafond de `history_weight` en mode Soleil : la constante de 45 ms
    joue déjà ce rôle.

Coût GPU dans l'édition JS, en ms : 1440 × 810, scène à l'échelle 0,70, cible
de mouvement à la même taille (l'application la réduit à 0,6 par défaut, ce
qui coûte encore moins). Chaque valeur est le minimum de deux tours de
60 images, les versions avant et après étant mesurées en alternance. Les
colonnes « image » comptent toutes les passes, bloom et sortie comprises.

| Vue (Cinéma) | Scène au repos, avant → après | Image au repos | Scène en mouvement, avant → après | Image en mouvement |
| --- | --- | --- | --- | --- |
| disque | 1,84 → 1,86 | 2,17 | 1,84 → 1,86 | 2,09 |
| limbe | 3,88 → 3,92 | 4,23 | 3,95 → 4,00 | 4,22 |
| boucles | 3,53 → 3,57 | 3,88 | 2,83 → 2,89 | 3,11 |
| région | 3,91 → 3,93 | 4,24 | 4,36 → 4,40 | 4,62 |
| rideau | 3,03 → 3,04 | 3,35 | 2,57 → 2,59 | 2,81 |
| filament | 3,32 → 3,33 | 3,64 | 3,28 → 3,30 | 3,52 |
| taches | 3,82 → 3,83 | 4,15 | 4,28 → 4,32 | 4,55 |
| tache | 5,39 → 5,42 | 5,73 | 2,99 → 3,02 | 3,24 |
| granules | 1,67 → 1,67 | 1,98 | 1,67 → 1,67 | 1,90 |
| oblique | 4,25 → 4,28 | 4,60 | 4,87 → 4,90 | 5,13 |
| ciel | 0,51 → 0,51 | 0,83 | 0,51 → 0,51 | 0,74 |
| arrivée | 2,93 → 2,96 | 3,28 | 2,93 → 2,96 | 3,18 |

En Physique, rien ne change : de 0,11 ms (`ciel`) à 0,74 ms (`tache`) de
scène, et au plus 1,05 ms pour l'image entière.

| Contrôle | Résultat |
| --- | --- |
| Pire vue, critère scène ≤ 8 ms | `tache` au repos, 5,42 ms de scène (p95 5,77 pour l'image) : tenu |
| Pendant une éruption, 8 s après | `tache` 5,80 ms de scène (6,11 pour l'image), `oblique` 4,56, `region` 4,12, arrivée 2,98 |
| Descente, caméra de l'application | 1,06 R☉ 5,50 ms ; 1,12 R☉ 5,59 ; 1,25 R☉ 3,91 ; 2 R☉ 2,73 ; 6 R☉ 1,23 |
| Édition Rust (`sun_views`, `SUN_SIZE=1008x567`, image entière, temps mur) | au plus 5,94 ms (`tache`, Cinéma), avant comme après, à 0,05 ms près |
| gpui, sway isolé 1440 × 810 | 61 à 63 i/s : arrivée, rotation, approche à 1,18 R☉, éruption, retour |
| Édition Rust web (`npm run test:web`) | 60,0 i/s, aucune erreur |
| Image au détail par défaut | `sun_views` avant et après : 35 images sur 38 identiques à l'octet ; dans les 3 autres, une seule valeur sur 1,5 million diffère d'une unité (un arrondi) |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 9/9, 12/12 (+ `sun_steps_hold_at_rest`) |
| `npm run verify`, `npm run build:web`, build gpui | ok |

## SOL8 — Finitions et preuves

- **Image du menu.** Tirée de l'application JS, comme sa capture PNG
  (`canvas.toBlob` juste après une image) : 960 × 600, échelle 1, style
  Cinéma, réglages par défaut, le disque entier vu de 3,4 R☉ après l'arrivée.
  Réduite en Lanczos à 480 × 300, WebP qualité 92 : **12 750 octets**
  (≤ 25 Ko), 43,6 dB de PSNR contre l'image réduite. Comme les autres cartes,
  l'objet entier au centre sur fond sombre : couronne, boucles au limbe,
  taches, filament. `assets/destinations/sun.webp`, intégrée par
  `npm run embed` dans les deux éditions web, et par `include_bytes!` dans
  gpui.
- **Trois options, au Soleil seulement.** Dans le cœur, `Settings` gagne
  `sun_activity` (0, 1, 2 ; 1 par défaut), `sun_loops` et `sun_corona` (vrais
  par défaut), avec leurs valeurs par défaut serde : un réglage enregistré
  avant SOL8 se relit. `RenderState::sun_options` les porte jusqu'au shader,
  dans des emplacements que le Soleil laisse libres : `u.rot1_physx.w`
  (lentille, toujours coupée au Soleil) et `u.jitter_pad.zw` (métrique et
  spin, inutiles au Soleil).
  - **Activité.** Minimum : régions 0 et 2, qui cadrent l'arrivée. Moyenne :
    les six régions d'avant. Maximum : quatre régions de plus (deux devant,
    deux derrière, latitudes 13 à 19°, lois de Joy et de Hale, à plus de 30°
    de toute région ou protubérance) et trois pores de plus par région. Les
    éruptions planifiées ne tombent que sur les régions affichées
    (`SUN_ACTIVE` dans `camera.rs` et `index.html`), et la touche E choisit
    parmi elles. Si l'activité baisse pendant une éruption, ses rubans
    disparaissent avec leur région. Les protubérances restent : elles
    existent aussi au minimum.
  - **Boucles** et **couronne** : interrupteurs, qui ne changent que le
    style Cinéma, le seul qui les dessine.
  - **Interfaces.** JS : menu Avancé, sous « Éruption », plus l'URL (`sact`,
    `sloops`, `scorona`, écrits hors des valeurs par défaut). Rust web :
    onglet Scientifique, sous « Éruption ». gpui : menu Options, sous
    « Éruption ». Les trois n'apparaissent qu'au Soleil.
- **Coût au défaut.** La première version ajoutait 0,15 à 0,25 ms (`region`,
  `tache`) : une boucle de 10 régions, un test d'activité par région et une
  boucle de pores à borne variable. Mesuré variante par variante, en A/B
  entrelacé sur le shader d'avant :
  - Ni la boucle des boucles coronales, ni la taille des tableaux ne
    coûtaient.
  - Trois branches par activité dans `sunSpots`, chacune à bornes
    constantes, coûtaient encore 0,10 ms : `sunSpot` y est appelé trois fois.
  - Le masquage des régions et celui des pores ne coûtent rien chacun seul,
    mais 0,09 ms ensemble. C'est un effet de seuil, sans doute l'occupation
    du GPU.
  - Retenu : la boucle d'avant, inchangée. Au minimum, les régions cachées
    tombent hors de la borne par les données (`m + 1e9`), sans branche de
    plus. Le maximum ajoute ses pores et ses régions dans une branche
    uniforme, après la boucle. Les pores ne baissent plus au minimum : les
    deux régions suffisent à le marquer.
  - Reste au défaut : `disque` +0,02 ms, `limbe` +0,04 à 0,05, `region` +0,06,
    `tache` +0,06. C'est l'ordre de grandeur accepté en SOL7.
- **Image au défaut identique.** Les 38 vues de `sun_views` sont
  identiques à l'octet avant et après SOL8, et identiques aux captures
  finales de SOL7.
- **Captures de référence, trois éditions.** Mêmes touches partout : N,
  flèche gauche et Entrée jusqu'au Soleil, capture après l'arrivée ; E, puis
  capture 8 s plus tard ; six fois « − » (molette équivalente en JS, qui n'a
  pas de touche de zoom au Soleil), capture à 2,01 R☉ (lu dans le HUD des
  deux éditions web). Chaque édition capture sa propre scène, sans
  interface : `canvas.toBlob` (JS), `snapshot()` (Rust web), touche S
  (gpui, dans un sway isolé). 1440 × 810, Cinéma, réglages par défaut.
  Cadrage, arche, protubérance, rais de la couronne et éruption concordent.
  L'heure du disque diffère de quelques secondes d'une édition à l'autre.

![Les trois éditions : arrivée, éruption, recul à 2 R☉](sol8-editions.webp)

*De haut en bas : JS, Rust/WASM, gpui. De gauche à droite : arrivée, 8 s
après E, recul à 2,01 R☉. Image refaite après SOL8, avec le Soleil en feu :
voir plus bas.*

- **Écart constaté, non corrigé ici.** À 2 R☉, la surface est plus lisse
  dans les deux éditions Rust : leur pilote a réglé la scène à l'échelle
  0,54 (774 × 435), contre 0,93 en JS. C'est la limite déjà notée en SOL7 :
  elles mesurent l'intervalle entre images, qui ne descend pas sous 16,7 ms
  avec la synchronisation verticale. Cet intervalle dépasse le budget de
  repos de 14 ms, donc le pilote baisse la résolution, comme près du trou
  noir. Correctif possible, hors de ce lot : chronométrer le GPU dans les
  éditions Rust, comme en JS. *Corrigé ensuite (chronomètre GPU des éditions
  Rust) : à 2,01 R☉, l'édition Rust web règle sa scène à 1342 × 755, comme
  le JS.*

| Vue (Cinéma, scène au repos, ms) | Défaut | Minimum | Maximum | Sans boucles | Sans couronne |
| --- | --- | --- | --- | --- | --- |
| tache | 5,54 | 5,39 | 5,87 | 2,11 | 5,54 |
| oblique | 4,36 | 4,31 | 4,94 | 1,60 | 4,17 |
| région | 3,99 | 3,86 | 4,41 | 1,91 | 3,94 |
| limbe | 3,97 | 3,00 | 4,16 | 2,85 | 3,76 |
| boucles | 3,58 | 3,51 | 3,78 | 2,84 | 3,38 |
| disque | 1,87 | 1,58 | 2,11 | 1,38 | 1,65 |

Édition JS, chronomètre GPU, 1440 × 810 à l'échelle 0,70, GTX 1070 ;
`OPTIONS=… REST=1 node tools/bench-sun.js`. Le pire cas, `tache` au maximum,
coûte 5,87 ms de scène et 6,18 ms pour l'image : sous le budget de 8 ms.

| Contrôle | Résultat |
| --- | --- |
| Image du menu | 480 × 300, 12 750 octets, tirée de l'application |
| `sun_options` (nouveau, GPU) | pixels sombres sur le disque en lumière blanche, par activité : 7, 17, 36 ; boucles coupées : 1,4 % des pixels perdent plus de 15 en luma ; couronne coupée : ciel autour du disque de 40,3 à 2,0 ; en lumière blanche, boucles et couronne ne changent pas un octet |
| `sun_activity_regions` (nouveau, cœur) | éruptions planifiées sur {0, 2} au minimum, les 6 régions par défaut (calendrier épinglé inchangé), les 10 au maximum ; touche E vers une région affichée |
| `tools/test-navigator.js` | dans les deux éditions web, à 1440 × 810 et 390 × 844 : options visibles au Soleil seulement, valeurs par défaut, enregistrées quand on les change, aucune erreur |
| Rust natif (`sun_views`, temps mur, `tache`) | ancien et nouveau shader entrelacés : 7,10 / 6,96 ms contre 7,22 / 5,92 ms ; le bruit du temps mur dépasse l'écart |
| gpui, sway isolé 1440 × 900 | 60 i/s à l'arrivée, menu Options ouvert, options affichées |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 10/10 (+ 1 ignoré), 13/13 |
| `npm run verify`, `npm run build:web`, `npm run test:web`, build gpui | ok |

## Après SOL8 — Soleil en feu et menu à trois destinations

Retour d'usage : le Soleil Cinéma (chromosphère Hα, rampe brun-rouge →
crème) paraissait terne, et le trou de ver faisait doublon avec Gargantua
dans le menu.

- **Pourquoi l'orange était terne.** L'AgX minimal de `final.wgsl` ne sait pas
  afficher un orange saturé : son meilleur orange est environ
  srgb(181, 98, 53), et tout ce qui brille tourne au crème ou au saumon.
  Monter le gain ne fait que blanchir. Un émulateur Python de la chaîne
  (exposition, AgX, sRGB) l'a montré avant toute retouche du shader.
- **Look « Punchy » d'AgX, au Soleil Cinéma seulement.** Après le contraste
  d'AgX et avant l'outset : puissance 1,35 et saturation 1,4 autour de la
  luminance, comme le look du même nom dans Blender. Il est porté par le mot
  de mode de `final.wgsl` (`u.w` = hdr + 4 × tonemap + 16 × punchy), activé
  par `renderer.rs` et `index.html` quand `state.sun` et le style Cinéma.
  Le trou noir, la planète et la lumière blanche gardent l'AgX d'avant.
- **Rampe de feu résolue à rebours.** `sunFireRamp` part de couleurs d'écran
  visées : ombre (22, 4, 0), limbe (125, 18, 0), rouge-orange (178, 62, 4),
  orange (205, 118, 16), cœur or (218, 168, 62), blanc chaud
  (236, 214, 160). Chaque nœud est l'entrée qui, à travers exposition,
  Punchy, AgX et sRGB, donne cette couleur.
- **Surface.** `sunFire` remplace la chromosphère Hα : granules contrastés
  (× 1,5), réseau, houle lente, plages, taches à ombre noire et pénombre
  rouge (température tirée du recouvrement des taches), centre-bord en
  puissance 1,6. Les éruptions chauffent toute la région et posent des
  rubans blanc chaud au-delà du blanc d'écran. Code mort retiré :
  `sunRamp`, `sunField*`, `sunAlong`, `sunFibrils`, `sunChromosphere`.
- **Atmosphère.** Couronne dorée près du disque, plus froide et nacrée
  au-delà de 1,6 R☉, en puissance 1,1 : un halo serré qui s'éteint dans le
  noir, au lieu d'une brume brun moutarde. Boucles or-orange, × 2,8 sur
  l'ancien blanc, encore blanches quand une éruption les chauffe.
  Protubérances rouge à orange vif, plus opaques hors du disque (alpha 0,8),
  pour que la couronne ne les délave pas en saumon. Libellé HUD :
  « feu et couronne ».
- **Lumière blanche inchangée.** Les 19 vues Physique de `sun_views` sont
  identiques à l'octet avant et après.
- **Trou de ver hors du menu.** `DESTINATIONS` passe à trois entrées
  (Gargantua, Planète océan, Soleil) dans le cœur et en JS. Les cartes, la
  teinte et l'image `wormhole.webp` sont retirées des trois éditions. La
  scène reste accessible par la caméra « Trou de ver » des options, comme
  avant le menu.
- **Captures des trois éditions refaites** par les scripts de SOL8 (mêmes
  touches, 1440 × 810, Cinéma, réglages par défaut) :
  [`sol8-editions.webp`](sol8-editions.webp), 111 454 octets. Les trois
  éditions concordent : surface, boucles, éruption, couronne. À 2,01 R☉, le
  pilote de l'édition Rust web, désormais réglé sur le chronomètre GPU, garde
  la scène à 1342 × 755, comme le JS : la surface y garde son détail.
- **Image du menu** refaite par le même script qu'en SOL8 (application JS,
  960 × 600, disque entier à 3,4 R☉, Lanczos vers 480 × 300, WebP 92) :
  13 418 octets.

| Vue (Cinéma, scène au repos, ms) | SOL7 | Après |
| --- | --- | --- |
| tache | 5,42 | 4,54 |
| oblique | 4,28 | 3,80 |
| région | 3,93 | 3,40 |
| limbe | 3,92 | 3,63 |
| taches | 3,83 | 3,24 |
| boucles | 3,57 | 3,44 |
| filament | 3,33 | 2,81 |
| rideau | 3,04 | 2,67 |
| arrivée | 2,96 | 2,72 |
| disque | 1,86 | 2,00 |
| granules | 1,67 | 0,94 |
| ciel | 0,51 | 0,54 |

Édition JS, chronomètre GPU, scène 1008 × 567, GTX 1070 ;
`REST=1 node tools/bench-sun.js <vues> cinema 60`. Sans les fibrilles, le
Cinéma coûte moins cher partout sauf `disque` (+0,14 ms, p95 2,22) et `ciel`.

| Contrôle | Résultat |
| --- | --- |
| `sun_renders_natively` | boucles au-dessus du limbe : 654 pixels éclaircis de plus de 15 contre la même image sans boucles (seuil 400), 0 en lumière blanche. L'ancien critère, un niveau absolu de 120, supposait des boucles blanches sur une couronne grise à 109 ; le ciel est désormais à 46 et les boucles dorées à 71 |
| `sun_options` | boucles : 2,74 % des pixels éclaircis de plus de 15 ; couronne : ciel autour du disque de 10,6 à 0,2 (40,3 à 2,0 en SOL8 : la couronne s'éteint plus vite) |
| `tools/test-navigator.js` | trois cartes, flèche droite planète → Soleil → Gargantua, dans les deux éditions web, 1440 × 810 et 390 × 844 |
| gpui, sway isolé 1440 × 810 | menu à trois cartes ; Soleil à 61 i/s, HUD « feu et couronne » |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 11/11 (+ 1 ignoré), 14/14 |
| `npm run verify`, `npm run build:web`, `npm run test:web`, build gpui | ok |

### Retouche : volutes, rais fins, nœuds chauds

- **Surface.** La houle lente est déformée par un second bruit à grande
  échelle : de grandes volutes de convection aux crêtes incandescentes, qui
  tournent avec le Soleil. Elles s'effacent quand la surface n'est plus
  résolue. Plages plus marquées (× 0,46 au lieu de 0,30).
- **Couronne.** Rais plus fins et plus contrastés, fondus vers leur moyenne
  quand ils passent sous le pixel ; ton plus orange près du limbe.
- **Boucles.** Les nœuds compacts et brillants tirent vers le blanc chaud, les
  brins diffus restent plus froids.
- **Lumière blanche inchangée** : les 19 vues Physique de `sun_views` sont
  identiques à l'octet.
- **Image du menu** refaite par le même script : 19 036 octets.

| Vue (Cinéma, scène au repos, ms) | Avant | Après |
| --- | --- | --- |
| tache | 4,54 | 4,68 |
| oblique | 3,80 | 3,93 |
| limbe | 3,63 | 3,71 |
| région | 3,40 | 3,51 |
| boucles | 3,44 | 3,50 |
| taches | 3,24 | 3,34 |
| filament | 2,81 | 2,88 |
| arrivée | 2,72 | 2,79 |
| rideau | 2,67 | 2,78 |
| disque | 2,00 | 2,09 |
| granules | 0,94 | 1,00 |
| ciel | 0,54 | 0,58 |

Même banc qu'au-dessus : +0,04 à +0,14 ms, le pire cas (`tache`) à 4,68 ms.

| Contrôle | Résultat |
| --- | --- |
| `sun_renders_natively` | boucles au-dessus du limbe : 729 pixels éclaircis (seuil 400), 0 en lumière blanche |
| `sun_options` | boucles : 3,17 % des pixels éclaircis de plus de 15 ; couronne : ciel autour du disque de 9,5 à 0,2 |
| `cargo test -p gargantua-wgpu`, `-p gargantua-core` | 11/11 (+ 1 ignoré), 14/14 |
| `npm run verify`, `npm run build:web`, `npm run test:web`, build gpui | ok |
