# Optimisations WebGPU après `9ff828b`

Mesures sur GeForce GTX 1070 (adaptateur NVIDIA Pascal matériel), avec Playwright headless, ANGLE/Vulkan et les horodatages GPU. Les variantes isolées partent de `9ff828b`. Sauf indication contraire, la résolution est de 1280 × 720, en qualité haute, avec les étoiles ponctuelles et sans cache de rayons. Les temps de tracé couvrent la première passe GPU. Les temps d’image représentent la somme des passes GPU. Les gains mesurés séparément ne s’additionnent pas.

## Démarrage

Huit contextes neufs par version, en quatre groupes alternés avant/après/après/avant, avec un ciel à 2048 et les tables activées. La première soumission du rendu passe de 190 à 175 ms en médiane. Le navigateur dispose de toutes les ressources à **1 356 ms**, contre **2 305 ms** auparavant. Le gain de 949 ms porte principalement sur la disponibilité du ciel et des tables.

Les tables et le ciel se calculent dans deux workers. Les deux résolutions de ciel partagent le décodage du catalogue et la carte de la Voie lactée. Sur trois paires d’essais CPU avec le catalogue réel, la génération passe de 1 702 à 1 071 ms. Les empreintes du ciel, du fond diffus, de la grille et des tables concordent. La modification du générateur renouvelle une fois la clé du cache local.

## Rendu et mémoire

| Mesure isolée | Référence | Variante |
|---|---:|---:|
| Image GPU, Schwarzschild loin, première image d’accumulation, 1080p | 2,64 ms | 2,41–2,43 ms |
| Image GPU, même caméra en mouvement, 1080p | 1,71–1,72 ms | 1,48–1,49 ms |
| Recomposition du cache chaud, Schwarzschild loin | 0,304 ms | 0,211 ms |
| Recomposition du cache chaud, Kerr loin | 0,841 ms | 0,758 ms |
| Tables de Schwarzschild résidentes sur GPU | 400 Kio | 196 Kio |

Une image fraîche initialise directement la texture d’historique. Une image mobile de résolution réduite y est agrandie. Les images suivantes conservent le mélange temporel. Les images de cache sans traversée du disque lisent uniquement la première texture. La comparaison RGB est exacte dans les deux vues de cache mesurées. Les tables utilisent `rg32float` pour la déflexion et le rayon inverse, et `r32float` pour l’apside. Les deux vues Schwarzschild donnent une image identique avec ces formats.

Pour la passe finale, une mire déterministe a été rendue dans une cible `rgba16float` avec les trois modes de sortie (SDR, HDR étendu, PQ), effets coupés, bloom seul et tous effets actifs. L’écart absolu maximal en sortie est de 0,000489. Le test porte sur le signal du shader, avant affichage sur un moniteur.

## Kerr

Le gradient analytique de la coordonnée radiale utilise le discriminant déjà disponible dans `kerrFlow`. La factorisation de la dérivée de la fonction métrique réduit les multiplications et divisions nécessaires. Le temps de tracé passe d’environ 16,3 à 14,8–15,4 ms au loin et de 47,2 à 43,3 ms à spin 0,998. Le test GPU des invariants et des événements terminaux passe.

Les opérations en f32 changent l’arrondi et parfois les pas acceptés. À un échantillon, en Kerr équatorial, l’écart quadratique moyen (RMSE, codes RGB sur 255) est de 2,21 et 0,22 % des pixels ont un écart supérieur à 32 sur un canal. Après 16 échantillons, le RMSE est de 0,93 et cette fraction tombe à 0,020 %. Au loin et à haut spin, les RMSE correspondants sont de 0,75 et 0,052.

Le CPU calcule le rayon ISCO et les trois racines du modèle de Page–Thorne au changement de spin. Dans la variante isolée, la recomposition du cache Kerr loin passe de 0,842 à 0,721 ms. Le maximum d’écart sur la vue directe à haut spin est de 1 code RGB. Dans le cache à haut spin, il atteint 9 codes (RMSE 0,024).

Le pipeline Kerr Cinéma 1× spécialise aussi la lentille, les jets et la sonde. Il se compile à la première utilisation. La comparaison, le mode Physique, les faisceaux 2×2, les jets et la sonde utilisent le pipeline général. Les temps suivants portent sur **l’image GPU complète** et la médiane de trois séries de 31 images, après observation du pipeline attendu sur les passes réelles.

| Kerr Cinéma, 720p | `9ff828b` | Optimisations intégrées |
|---|---:|---:|
| Loin, spin 0,6 | 16,69 ms | 11,72 ms |
| Près, spin 0,6 | 21,07 ms | 9,50 ms |
| Près, spin 0,998 | 47,84 ms | 30,20 ms |

### Capture sous le bord intérieur du disque

Après un pas accepté et le contrôle de l’absorption, le shader peut terminer un rayon rentrant, sans jets ni sonde, si deux conditions sont réunies.

1. Le rayon n’atteindra plus de matière émissive. En coordonnées du shader, son rayon cylindrique est au plus √(r² + a²). La preuve exige une marge de 6 % par rapport au rayon cylindrique du bord intérieur du disque. Le test du disque Physique est une interpolation linéaire. Pour le disque Cinéma, le point interpolé est une combinaison convexe des deux extrémités, augmentée de s(1−s)h·dx. L’écart est au plus h|dx|/4 ≤ 0,025r sous le bord intérieur. La marge couvre donc aussi les échantillons enregistrés dans le cache.
2. Le mouvement radial ne peut pas se retourner. Sur l’intervalle entre l’horizon et la position courante, Δ croît et P = E(r²+a²)−aL est monotone. Si P garde son signe, le plus petit P² aux deux extrémités minore P² sur l’intervalle. Le shader le compare à un majorant de la barrière centrifuge, avec des marges relative (0,001) et absolue (0,02). Il effectue le contrôle avec les invariants de lancement puis avec ceux reconstruits au point d’arrêt. Pour le second test, la borne inclut le résidu du Hamiltonien f32 et une marge d’arrondi. Le ciel et l’anneau ne contribuent pas aux rayons capturés.

**Contrôle GPU.** Sur 6 728 rayons, 1 864 s’arrêtent plus tôt. Sur ces rayons, le tracé prolongé à 4 096 tentatives retrouve exactement la classification, la transmission et la couleur linéaire de la variante intégrée. Les 960 rayons de la vue avec jets et les 960 de la vue avec sonde conservent leur nombre de tentatives. Une première version testait la capture à l’itération suivante. Les fixtures aux budgets de 53, 85 et 252 tentatives ont révélé qu’elle pouvait déclarer le rayon non résolu au dernier pas. La version intégrée teste la capture dès ce pas accepté.

**Contrôle CPU indépendant.** Les 1 864 trajectoires ont été reprises depuis leur point d’arrêt en f64, avec deux tailles de pas RK4. Toutes atteignent la surface numérique r₊ + 0,008 en restant rentrantes. Le minimum du potentiel radial, évalué aux extrémités et aux points stationnaires sur l’intervalle, vaut au moins 0,02339 avec les constantes locales et le résidu de masse effectif. La division du pas par deux déplace la position finale d’au plus 3,65 × 10⁻⁷. Ces chiffres décrivent le corpus testé. La régression de la classification et du transfert sur les fixtures fait partie de `node tools/test-gpu-kerr.js`.

La différence de coût dépend de la portion de l’image occupée par les captures. Avant l’ajout de l’arrêt anticipé, la version avec gradient simplifié, constantes de spin et spécialisation Cinéma prenait 11,57 ms au loin, 16,14 ms près du disque et 36,39 ms à haut spin. L’arrêt fait gagner 6 à 7 ms sur les deux vues proches, au prix d’environ 0,15 ms au loin.

### Plongée près de l’extrémalité

À spin 0,998, dans la vue proche (r = 3, inclinaison 1 rad), les rayons capturés coûtaient 81 % des tentatives d’intégration, soit environ 205 tentatives par rayon (grille 64 × 36, qualité haute). Ils tournent longtemps dans la gorge proche de l’horizon. Ils restent alors entre le bord intérieur du disque (r = 0,618) et le cylindre de l’arrêt précédent (r = 0,556), sans revenir vers le disque.

Au-dessus de ce cylindre, un rayon rentrant s’arrête désormais s’il atteint de façon prouvable le rayon d’arrêt rₛ avant que |y| puisse revenir dans la tranche émissive. Le rayon d’arrêt rₛ est celui du cylindre ou, à défaut, la surface de capture. La tranche émissive correspond à la couche Physique (|y| ≤ 0,02) ou à trois hauteurs d’échelle Cinéma, évaluées au rayon cylindrique √(r² + a²). La comparaison se fait en temps de Mino, dans lequel r et cos θ évoluent séparément.

1. **Chute radiale.** Le temps de chute est majoré par Σ Δr/√R_min sur six sous-intervalles de [rₛ, r]. Sur chacun, R = P² − ΔK est minoré comme dans le test précédent, avec les mêmes marges (0,001 et 0,02). Deux sous-intervalles sur [r₊, rₛ] excluent un point de retournement après l’arrêt.
2. **Retour vers le disque.** Avec u = cos θ et w = u², (du/dλ)² = Q − Bw − Cw² est concave en w. Son maximum sur deux sous-intervalles minore le temps nécessaire pour que |u| descende jusqu’à la tranche. Si le rayon s’éloigne de l’équateur, l’aller-retour jusqu’au point de retournement s’ajoute. Ce point est calculé avec un Q minoré, pour ne jamais le placer trop loin.
3. **Arrondis.** Les invariants sont reconstruits au point courant. Q est élargi de 0,1 % + 0,02 et du résidu du Hamiltonien f32. Le rayon s’arrête si le temps polaire dépasse 1,25 fois le temps radial, plus 0,001.

Le test est évalué un pas accepté sur 32. L’évaluer plus souvent coûte davantage : à spin 0,998, l’image passe à 25,5 ms pour un test tous les 4 pas, 21,7 ms tous les 16 pas et 21,1 ms tous les 32 pas. Sur ce GPU, la simple présence du code ralentit d’environ 3 % les vues où il n’arrête aucun rayon (allocation des registres). La constante de pipeline `plungeRace` le retire donc du pipeline Kerr Cinéma sous un spin de 0,975. Le pipeline général le conserve. Sur des grilles de 48 × 27 rayons à 3 et 6 de distance, le test réduit le nombre moyen de tentatives de 0 à 3 % à spin 0,95, de 3 à 4 % à 0,97, de 7 à 9 % à 0,98, de 12 à 21 % à 0,99, de 19 à 32 % à 0,995 et de 35 à 49 % à 0,998.

**Contrôle GPU.** `node tools/test-gpu-plunge.js` compare l’arrêt anticipé avec la plongée intégrale, au budget de 4 096 tentatives, sur huit vues de 1 296 rayons. Les spins vont de 0,3 à 0,998, en Cinéma et en Physique. La classification, la transmission et la lumière linéaire sont identiques au bit près pour tous les rayons. Le nouveau critère arrête 2 156 rayons dans les quatre vues à spin 0,998. Le cylindre en arrête 3 768.

**Contrôle CPU indépendant.** Les 2 156 trajectoires sont reprises depuis leur état d’arrêt GPU en f64, avec des pas RK4 d’au plus 0,004, jusqu’à rₛ. Le rayon décroît strictement à chaque pas. |y| reste au moins 1,72 fois supérieur à la demi-épaisseur de la tranche. Dans `test-gpu-kerr.js`, la plongée lente passe de 2 352 à 160 tentatives. Le rayon `high-spin-emitting-unresolved`, autrefois non résolu au budget de production, est capturé en 128 tentatives. Le témoin de calibration de densité, qui doit épuiser son budget, s’exécute donc sans le nouveau critère (variante `noRace`).

Temps GPU de l’image complète, médianes de trois séries de 31 images, deux alternances avant/après :

| Kerr Cinéma, 720p | `4148c33` | Plongée près de l’extrémalité |
|---|---:|---:|
| Loin, spin 0,6 | 11,34–11,46 ms | 11,35–11,38 ms |
| Près, spin 0,6 | 9,02–9,13 ms | 9,15–9,19 ms |
| Près, spin 0,998 | 29,39–29,59 ms | 20,99–21,17 ms |

Captures RGB de production après 16 échantillons, à 640 × 360, avant et après la modification. Kerr lointain, Kerr proche, Kerr équatorial et Kerr à haut spin en Physique sont identiques. En Cinéma à spin 0,998, l’écart maximal est d’un niveau sur 255 (RMSE 0,0012). Ce cas utilise le nouveau pipeline spécialisé. La version intégrée passe `npm run verify` et les huit suites de `npm run verify:gpu`.

## Bord du disque Kerr Cinéma en escalier

Loin du trou, les pas d’intégration Kerr sont plus longs que la tranche gaussienne n’est épaisse. L’ancienne version prenait une seule hauteur d’échelle par pas et échantillonnait la matière au croisement du plan équatorial. Le point d’échantillonnage sautait d’un pixel à l’autre quand les bornes des pas glissaient, ce qui découpait le bord externe en marches et en peigne. Le défaut touchait la version JS et la version Rust/WASM, qui partagent `scene.wgsl`.

`hitKerrDisk` suit désormais la courbe du pas en un ou deux morceaux. Le découpage s’applique aux pas plus longs que 0,6 ou courbés de plus de 0,02. Pour un pas qui traverse le plan, la coupure est placée à un demi-pas du croisement. Chaque morceau est découpé selon la hauteur d’échelle lue en son milieu. Le pas est échantillonné une seule fois, avec la somme des poids de trajet, au barycentre des centres de densité des morceaux. Ce point et ce poids varient continûment d’un pixel à l’autre. Le cache de rayons enregistre le même échantillon unique. Il range les couches Cinéma par grappes de points proches, dans l’ordre du rayon, et stocke l’extinction et la source intégrées par rapport au point d’ombrage. Physique et Schwarzschild gardent le schéma avant/arrière d’origine, avec des écarts identiques au test du cache.

Écart RMSE cache/direct (`npm run test:cache`, seuils inchangés : 0,75, et 3 au-delà d’un spin de 0,99) :

| Vue | Avant | Après |
|---|---:|---:|
| Kerr loin | 0,706 | 0,375 |
| Kerr équatorial | 0,645 | 0,390 |
| Kerr haut spin | 2,225 (0,16 % de pixels chauds) | 0,768 (0,003 %) |
| Comparaison | 0,560 | 0,342 |

Temps GPU de l’image complète, 1280 × 720, qualité haute, sans cache. Médianes de deux séries de 31 images :

| Kerr Cinéma | `0e0f9d2` | Bord continu |
|---|---:|---:|
| Loin, spin 0,6 | 11,34–11,42 ms | 12,33 ms |
| Près, spin 0,6 | 9,11–9,17 ms | 10,25 ms |
| Spin 0,998 | 21,01–21,16 ms | 23,11–23,15 ms |

Variantes écartées :
- un second échantillon de matière par morceau coûtait de 0,2 à 0,7 ms de plus, et l’écart du cache montait à 0,69 ;
- un découpage à partir de 1,2 seulement laissait un peigne visible au bord en vue rasante ;
- échantillonner au croisement exact ramenait l’escalier.

Le calcul commun du poids de trajet et du centre (`cinemaPiece`) économise de 0,25 à 0,5 ms. Les délais de lumière du test GPU restent à moins de 5 × 10⁻⁴ de la référence.

## Stries du cache de rayons en vue rasante

En vue rasante (tangage 0,008, distance 17,5), le cache de rayons montrait des stries au bord de la bande avant, un pointillé sous elle et des étincelles dans l’ombre. Le rendu direct sur une seule image a les mêmes défauts : un seul échantillon de matière par pas représente un long segment du rayon dans la tranche, et le bruit fin y est sous-échantillonné de façon chaotique d’un pixel à l’autre. Le rendu direct cache ce crénelage en accumulant des rayons décalés d’une image à l’autre. Le cache trace un seul rayon fixe par pixel, il le laisse donc visible. Avec l’animation, l’historique ne pondère qu’environ trois images : un cache reconstruit par fractions ne convergerait pas.

Le bruit de matière Kerr Cinéma est désormais préfiltré sur la longueur de rayon où la tranche gaussienne garde sa densité, projetée sur le plan du disque. Cette longueur vaut le quart de √(2π)·H·|rayon.xz|/|rayon.y|, plafonné à 2 (`cinemaFoot`). Elle dépend continûment de la direction locale du rayon et de la hauteur d’échelle. Une largeur tirée de la longueur des pas faisait revenir des marches en vue large. Un facteur 0,5 adoucissait trop les filaments. Le cache stocke par pixel le log₂ de |rayon.xz|/|rayon.y|, moyenné et pondéré par la lumière des échantillons, dans l’octet libre du quatrième canal des émissions avant. Il applique le même préfiltre à l’ombrage des couches Kerr Cinéma. Les autres couches, Schwarzschild et Physique, ne changent pas.

Écart RMSE cache/direct (`npm run test:cache`, seuils inchangés) :

| Vue | Bord continu | Préfiltre |
|---|---:|---:|
| Kerr loin | 0,375 | 0,265 |
| Kerr équatorial | 0,390 | 0,246 |
| Kerr haut spin | 0,768 | 0,697 |
| Comparaison | 0,342 | 0,242 |

Les vues Schwarzschild et Physique gardent leurs valeurs : 0,176, 0,090, 0,219, 1,432 et 0,133. En vue rasante à 960 × 540, l’écart moyen entre cache et direct est de 0,22 niveau sur 255.

Le préfiltre retire des octaves de bruit et accélère le rendu. Temps GPU de l’image complète à 1280 × 720, qualité haute, sans cache, médianes de trois séries de 31 images :

| Kerr Cinéma | `73ab87e` | Préfiltre |
|---|---:|---:|
| Loin, spin 0,6 | 12,39–12,41 ms | 11,21–11,59 ms |
| Près, spin 0,6 | 10,33–10,35 ms | 9,95–9,96 ms |
| Spin 0,998 | 23,23–23,25 ms | 21,79–21,83 ms |

Le rendu direct change d’aspect : RMSE de 2,5 en vue large et de 4,8 en vues lointaines face à `73ab87e`, avec une bande vue par la tranche plus lisse.

## Étoiles faibles ponctuelles et bloom sans pointillés

Deux défauts rendaient le ciel pixellisé, surtout en HYG. Les étoiles de magnitude supérieure à 6,2, environ 77 000 sur 83 479, étaient cuites dans la cubemap diffuse de 320² texels par face. Un texel y couvre 4,9 mrad, soit huit pixels à 46° de champ sur 1 288 lignes. Chaque étoile faible devenait donc une tache floue d’une dizaine de pixels. Le filtrage par le jacobien et les petites erreurs de direction d’échappement l’étiraient en ellipse tangentielle, avec des anneaux concentriques. Le bloom, lui, espace ses prises selon un rayon optique fixé pour 540 lignes. À 900 lignes de scène, l’étage montant prend ses huit prises à 1,2 texel, sans prise centrale : chaque étoile brillante devenait un réseau de points.

- **Toutes les étoiles sont ponctuelles.** `bakeStarGrid` (JS) et `bake_star_grid` (Rust) gardent tout le catalogue. La cubemap diffuse ne contient plus que la Voie lactée. Deux étoiles à moins de 1/16 de cellule fusionnent, ce qui arrive 518 fois. Une étoile distincte dans une cellule déjà occupée part dans une liste de débordement et garde sa position, ce qui arrive 8 533 fois. L’atlas passe de 8 à 47 couches de 256² (49 Mo) et se construit en 0,1 s environ. Les ateliers JS et Rust produisent le même atlas, sauf 128 fiches où deux étoiles quasi confondues, à 0,025 cellule l’une de l’autre, départagent différemment leur position (comparaison flottante f64/f32).
- **Troisième niveau de liste.** Chaque cellule commence par les candidates à moins de 0,5 cellule, puis celles à 1,3 cellule, puis le reste. Le compte du premier niveau occupe les bits 20 à 23 de l’en-tête, et la valeur 15 renvoie à la liste proche. L’adresse photométrique passe ainsi à 20 bits. Le choix de liste utilise la boîte englobante exacte de l’ellipse de portée, c’est-à-dire la norme des lignes du jacobien. Le fondu vers le ciel cuit garde sa mesure.
- **Direction à l’infini.** Les rayons Kerr s’arrêtent après le pas qui franchit r = 80, jusqu’à r ≈ 97. `escapeDir` ajoute la déviation de champ faible restante, 2M/b·(1 − s/r), écrite b²/(r(r+s)) pour éviter les annulations.
- **Bloom dense.** Quand le décalage dépasse un texel source à la descente, ou un demi-texel à la remontée, `denseGaussian` applique la même variance (0,5·o² ou 4/3·o²). Elle utilise des prises bilinéaires sur les coins de texels, deux texels apart, avec des poids séparables et une portée de ±2σ. Sous ces seuils, le chemin d’origine est inchangé, y compris aux tailles de `test:bloom`.

Temps GPU à 1280 × 720 sur GTX 1070, qualité haute, sans cache. Trois séries de 31 paires alternent les points actifs et le ciel cuit :

| Vue | Points / ciel cuit | Surcoût des points |
|---|---:|---:|
| Schwarzschild loin | 1,500–1,503 / 1,150–1,153 ms | +29,9 à +30,4 % (≈ +14,5 % avant) |
| Schwarzschild proche | 0,958–0,962 / 0,911–0,914 ms | +4,8 à +5,5 % |
| Kerr loin | 11,454–11,456 / 11,017–11,024 ms | +3,9 à +4,0 % |

Au loin en Schwarzschild, la vue la moins chère, le seuil de 15 % n’est plus tenu : on paie environ 0,35 ms pour treize fois plus d’étoiles nettes. Limiter la boucle à une candidate ramène le surcoût à 14 %. La boucle de candidates est donc bien le coût. Le chargement anticipé de la candidate suivante n’a rien changé. Le bloom dense coûte 0,08 ms de plus à 720p (0,15 → 0,23 ms, mesure alternée bloom actif/coupé dans la même page).

`npm run verify`, les huit suites de `npm run verify:gpu`, `test:bloom`, `cargo test` (cœur et wgpu) et `test:web` passent. Dans `test-sky.js`, l’assertion « seules les sources brillantes entrent dans la recherche » devient « toutes les sources ». Le niveau diffus est désormais vérifié sans étoile du catalogue, et la liste de débordement est testée.

### Spécialisation Schwarzschild Cinéma avec tables

Le pipeline direct se spécialise à la première vue Schwarzschild Cinéma avec lentille, tables chargées et sonde désactivée. Le shader peut ainsi éliminer les branches du solveur numérique, du rendu sans lentille et de la sonde.

Sur GTX 1070 à 720p, trois séries de 31 paires alternent dans la même page le pipeline général Schwarzschild et la spécialisation, avec puis sans étoiles ponctuelles. Le surcoût passe de **+27,7–28,1 % à +22,1–22,5 %** en vue lointaine. Les deux premières séries, à fréquence GPU comparable, donnent un gain de **0,24 ms par image** avec les étoiles. Le seuil de 15 % reste à atteindre. Sur six vues comparées, l’écart maximal est d’un niveau RGB sur 255. Les variantes par paires et par masques d’occupation ont ralenti le rendu sur cet adaptateur.

## Autres variantes mesurées

- **Étoiles sans fusion.** La grille 64 × 64 par face et ses fiches occupent 195,7 Kio contre 6 Mio. Elle distingue 6 383 étoiles brillantes et restitue 146 entrées auparavant fusionnées. En Schwarzschild loin, les trois médianes de 31 images donnent environ 1,281 ms avec les points et 0,958 ms sans eux, soit **+33,7 %**. La grille de référence donne 1,295 et 0,957 ms (+35 %). En Schwarzschild proche, la variante atteint +8,6 %. En Kerr loin, le temps avec les points reste autour de 16,66 ms. La grille dense et le rendu diffus actuel sont conservés.
- **Surcoût des étoiles dans la version intégrée.** Avec la grille dense et le pipeline spécialisé, les images consécutives dans la même page alternent points actifs et coupés, puis inversent l’ordre. Sur trois séries de 31 paires, les médianes de surcoût de l’image GPU complète sont de +40,0 à +40,5 % au loin et de +10,6 à +11,2 % de près. Les durées absolues varient avec la fréquence du GPU. Le seuil de 15 % est atteint sur la vue proche.
- **Filtrage matériel de la déflexion.** Avec `float32-filterable`, le tracé Schwarzschild loin passe de 0,98 à 0,95 ms. L’écart atteint 13 codes RGB au loin. Les lectures manuelles restent le chemin commun aux adaptateurs.
- **Premier étage après rejet.** Réutiliser le premier étage seul coûte environ 48,5 ms à haut spin. Renvoyer aussi le rayon et sa dérivée dans la variante au gradient simplifié donne 43,25 ms, très près des 43,3 ms du gradient seul. Le déplacement de la vitesse initiale dans la branche sans lentille laisse les temps de tracé pratiquement identiques.
- **Tétrade caméra sur CPU.** Deux matrices affines permettent le mode comparaison. L’erreur maximale de composante face à la référence CPU est de 2,29 × 10⁻⁷ sur 1 536 photons. Le temps de tracé passe de 16,34 à 15,54 ms en Kerr loin et de 47,49 à 45,27 ms à haut spin, mais de 0,98 à 1,10 ms en Schwarzschild loin. La variante reste expérimentale.
- **Pipeline Kerr spécialisé.** En Kerr 1×, l’écart reste inférieur à 0,1 ms dans les deux vues. La réduction mesurée pour la variante Cinéma ci-dessus nécessite également la spécialisation des options de rendu.
- **Puissance 1,5.** L’écriture `r*sqrt(r)` ne donne pas de gain reproductible sur les deux vues Kerr (16,5 et 48,0 ms dans cette série).

Pour reproduire les mesures de rendu du dépôt, exécuter `VIEW=kerr-far,kerr-high-spin WIDTH=1280 HEIGHT=720 QUALITY=high SERIES=3 npm run benchmark` avec puis sans `BASELINE=9ff828b`. Pour les passes plein écran, utiliser `VIEW=schwarzschild-far WIDTH=1920 HEIGHT=1080`, puis répéter avec `MOTION=1`.

La version intégrée passe `npm run verify` et les huit suites de `npm run verify:gpu` sur l’adaptateur matériel. Le benchmark attend les compilations de pipelines demandées par le premier rendu avant de commencer ses séries.

## Projection cubique des étoiles

Le shader sélectionne une seule fois les axes de la face pour projeter les trois directions nécessaires à la reconstruction de l’empreinte du pixel. La grille, le filtre du fond diffus et le profil de luminosité des étoiles sont conservés.

Sur la GTX 1070 à 720p, deux pipelines précompilés ont alterné dans la même page, points actifs, pendant trois séries de 31 paires. La projection groupée réduit le temps GPU total de 3,6 à 3,8 % au loin et de 2,6 à 2,8 % de près. Une mesure séparée alterne points coupés, points actifs et fond diffus seul. Dans cette mesure, le surcoût des étoiles passe de 39,3–40,6 % à **34,3–35,0 %** au loin, et de 10,8–11,2 % à **8,1–8,4 %** de près. Au loin, les médianes de la version intégrée sont d’environ 1,04 ms points coupés, 1,13 ms pour le fond diffus seul et 1,40 ms pour le ciel ponctuel complet.

Deux index ont été essayés dans les 16 bits libres de chaque cellule de la grille dense. Une liste de deux voisins avec repli sur la recherche complète donne 38,4–38,9 % de surcoût au loin. Un masque glissant de 4 × 4 cellules donne 38,1–38,6 %. Ces variantes restent hors du moteur.

Les comparaisons RGB de la projection groupée sont identiques en Schwarzschild loin et près et en Kerr loin. Sur l’image Kerr à haut spin, un canal diffère d’un niveau sur 255. Les tests GPU des huit coins du cube, des niveaux de mip, du ciel et du cache de rayons passent, ainsi que `npm run verify`.

## Index des étoiles par cellule de réception

Le worker projette les étoiles brillantes sur chaque face du cube où leur profil peut atteindre un pixel. Chaque cellule contient directement sa première candidate et deux longueurs de liste, pour des empreintes allant jusqu’à 1,3 ou 2,5 cellules. Les candidates supplémentaires sont contiguës et partagent les mêmes données photométriques entre les faces. Le shader applique ensuite le test elliptique et le profil de luminosité habituels. Le catalogue et le filtrage du fond diffus sont conservés.

Sur la GTX 1070 à 720p, trois séries de 31 paires alternent points actifs et ciel précalculé, dans les deux ordres, sans cache de rayons. En Schwarzschild lointain, les médianes de chaque série sont de **+16,2 à +16,6 %** (1,225–1,227 ms avec les points et 1,051–1,054 ms sans eux). Une autre exécution a donné +16,8 à +17,0 %. En Schwarzschild proche, le surcoût est de **+5,9 à +6,5 %**. Cette première version de l’index dépasse encore le seuil de +15 % au loin. Pour reproduire les deux vues, lancer `VIEW=schwarzschild-far,schwarzschild-near node tools/benchmark-stars.js`.

La différence maximale entre les captures RGB avant et après l’indexation est d’un niveau sur 255 en Schwarzschild loin, Kerr loin et Kerr à haut spin. L’image Schwarzschild proche est identique. Le test des huit coins du cube compare également 512 pixels à une somme indépendante, dont 48 reçoivent des étoiles de trois faces.

## Validation en Schwarzschild lointain

Le shader choisit la face du cube et ses axes en un seul branchement. Il partage la division de projection entre les deux coordonnées et utilise une forme équivalente de la plus grande valeur singulière pour filtrer le fond diffus. Le worker décode les trois radiances de chaque étoile une seule fois. La taille du cube diffus et le plancher d’angle solide sont fournis au shader pour chaque image.

Sur la version intégrée, deux exécutions indépendantes du benchmark sur GTX 1070 ont chacune mesuré trois séries de 31 paires à 1280 × 720, qualité haute. Chaque paire compare l’image GPU complète avec et sans étoiles ponctuelles, en alternant l’ordre. Le fond diffus garde son filtrage et les deux états utilisent le même cache de rayons désactivé.

| Schwarzschild lointain | Série 1 | Série 2 | Série 3 |
|---|---:|---:|---:|
| Première exécution | +14,41 % | +14,96 % | +14,62 % |
| Deuxième exécution | +14,06 % | +14,20 % | +14,56 % |

La deuxième exécution donne 1,117 à 1,123 ms avec les points et 0,979 à 0,980 ms avec le ciel précalculé. Sur la vue proche, les trois médianes vont de +5,04 à +5,70 %. Ces résultats caractérisent ces vues, cette résolution et cet adaptateur.

Sur cinq vues comparées au premier atlas (`704c173`), les deux Schwarzschild, Kerr lointain et Kerr à haut spin en style Physique donnent des captures RGB identiques. En style Cinéma à haut spin, un seul canal diffère d’un niveau sur 255. Les coins du cube et le filtrage des mips sont également contrôlés par les fixtures GPU.
