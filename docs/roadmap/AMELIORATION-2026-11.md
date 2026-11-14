# Plan d'amélioration — novembre 2026

Plan rédigé le 10 novembre 2026 pour une exécution par IA, lot par lot. Il ne lance aucun lot. Il complète la [séquence fluidité](KERR-CACHE-IA.md) sans la remplacer : ses statuts restent dans [l'index](../../ROADMAP.md).

## Pourquoi ce plan

Trois constats tirés des travaux du 7 au 10 novembre orientent l'ordre des lots.

1. **La mesure fine du coût est bloquée par la machine, pas par le code.** Du 7 au 9 novembre, cinq pilotes KC1b (un v2, trois v3, un v4) se sont arrêtés sur la charge d'autres applications : simulateur iOS, Réglages, analyses de fond de macOS, Piano Lab. Le 10, deux relances n'ont fait aucun tirage : Portly a redémarré pendant la première, et la porte de la seconde n'a trouvé aucun créneau calme en 14 heures. Le protocole cherche un écart de 5 % ; la machine partagée ne l'offre pas. [Détail](../validation/KERR-CACHE-2026-10-17.md).
2. **Les gestes sont proches de 60 images par seconde, mais l'Auto les plafonne à 30.** Dernière série mesurée, sous charge concurrente : 14,9 ms en médiane et 17,6 à 18,2 ms au 95e centile en WebGPU, pour une cible de 16,7 ms. `autoFrameMs()` ne passe à 60 que si `_q >= 0.95` et si le coût est sous 14 ms. `autoQualityDecide()` vise 24 à 27 images par seconde, puis monte la résolution.
3. **La stabilisation des gestes (commit `661d857`) change ce qui est possible.** L'image précédente survit au mouvement. On peut donc tracer moins de pixels pendant un geste sans que l'image scintille, ce qui était exclu tant que chaque image repartait de zéro. [Mesure](../validation/VISUEL-2026-11.md#stabilisation-des-gestes).

**Révision du 10 novembre, après AM1.** Le constat 3 est trop large. La [preuve élargie](../validation/VISUEL-2026-11.md#stabilisation-des-gestes) montre que la stabilisation ne tient ses critères que sur 12 cellules sur 60 : la vue film et la vue de près, en rotation et en pause avec glisser. Ailleurs elle dégrade l'image, jusqu'à 2,4× d'erreur, et d'autant plus que le geste est rapide. L'erreur ajoutée se concentre sur le disque. Hypothèse non isolée : les 40 ms d'historique agissent comme un retard que la boîte 3×3 ne retient pas sur une texture. AM5 passe donc avant AM3, et AM3 n'a d'objet que si AM5 réussit.

**Ajout du 10 novembre : les étoiles.** Retour utilisateur sur une capture Kerr en qualité Haute : les étoiles des bords « font faux ». Dans la version commitée, elles sont cuites dans la texture du ciel : à 1024, un texel couvre 0,35°, soit environ sept pixels d'écran sur cette capture, et la lentille étire ensuite ces taches. Un prototype de points analytiques existe (commit `ce9a88c`, [V1](VGPU-IDEAS.md)), limité au look Cinéma et aux 5 044 étoiles de magnitude ≤ 6, au coût non validé. Le lot [AM8](#am8) le termine.

Conséquence : le plan vise d'abord des gains à **grand effet** (au moins 25 % de coût, ou 20 % de scintillement), qui se mesurent malgré la charge. Les gains de quelques pour cent (KG1, cache) attendent une machine calme.

## Règles d'exécution

Elles s'ajoutent à [EXECUTION-IA](EXECUTION-IA.md) et à [AGENTS](../../AGENTS.md).

- **Portly pour tout.** Tests, mesures et serveurs passent par `portly temp` puis `portly wait`. `GPU_ARGS=--use-angle=metal` est obligatoire pour toute mesure GPU.
- **Un job GPU à la fois.** KC1b est en pause depuis le 11 novembre (D1) : aucune campagne ne tourne. Vérifier quand même avec `portly status` qu'aucun autre job de ce projet ne rend avant d'en lancer un.
- **Fichiers libérés le 11 novembre.** `tools/browser-harness.js`, `tools/fixtures.js`, `tools/kerr-*.js`, `tools/gpu-usage.js` et `tools/paired-performance-stats.js` étaient figés par KC1b. Aucun pilote n'a suffi, donc aucun manifeste n'a été figé : les modifier ne casse aucune mesure. Deux précautions restent : un changement du harnais ou des fixtures doit laisser identiques les images de référence existantes (`npm run test:browser`, `test:compare` avec `GPU_ARGS=--use-angle=metal`) ; un changement du contrat de mesure (`kerr-timing-contract.js`) impose une nouvelle version du protocole avant toute reprise.
- **Shaders.** Les sources sont dans `shaders/glsl` et `shaders/wgsl` ; `index.html` en contient une copie. Après une modification, synchroniser avec `node tools/embed-shaders.js` (ou `--extract` si l'édition a eu lieu dans `index.html`), puis `node tools/check.js`. Tout changement de rendu est porté en GLSL et en WGSL dans le même lot.
- **Critères avant mesure.** Chaque lot écrit ses seuils dans son outil avant le premier rendu, et ne les change pas ensuite. Un résultat négatif documenté clôt une expérience.
- **Deux échecs GPU connus.** Sur Metal, `test-gpu-physics` échoue au cas 30 (angle 0,003097 rad pour 0,003), [classé par M3](../validation/M3.md). `test-gpu-kerr` échoue sur « captured ray must not paint the high-spin shadow », y compris sur le commit `661d857` ; M3 classe un échec de ce test sur la même famille de cas, mais avec un autre libellé, et AM0 vérifie que c'est bien le même. Ne pas les corriger ni relâcher leurs seuils dans ce plan ; vérifier seulement qu'un lot ne change pas leurs valeurs.
- **Commits.** Un lot, un commit, seulement à la demande de l'utilisateur. Depuis AM0, l'arbre de travail est propre hors `docs/validation/ux/U1`. S'il contient de nouveau d'autres travaux, préparer l'index avec les seules lignes du lot (`git apply --cached` d'un correctif isolé), puis vérifier ce contenu extrait dans un dossier à part. Ne jamais pousser sans demande.
- **Ne pas arrêter les applications des autres projets.** Les signaler à l'utilisateur.

## Décisions de l'utilisateur

Ces points ne sont pas à trancher par l'exécutant. Les poser quand le lot concerné commence.

| ID | Décision | Options | Recommandation |
| --- | --- | --- | --- |
| D1 | Suite de KC1b après le pilote du 10 novembre | **Décidé le 11 novembre : KC1b en pause, fichiers figés libérés.** Les deux relances du 10 n'ont fait aucun tirage. Reprise possible sur une machine calme, par un nouveau pilote v4 | Fait |
| D2 | Cadence visée pendant les gestes en Auto | 60 images par seconde à résolution réduite, ou 30 à pleine résolution comme aujourd'hui | 60, si AM3 passe ses critères |
| D3 | Cache Kerr (KC2b à KC4) | Poursuivre après KC1b, ou suspendre | Suspendre : AM3 et AM4 visent le même besoin à moindre risque |
| D4 | Regroupement et commit de l'arbre de travail | **Décidé le 10 novembre : six commits, `2f0dd60` à `22d34b7`, non poussés.** Reste à classer : les captures `docs/validation/ux/U1` | Fait |
| D5 | Fusion dans `main` et étiquette de version | Fusionner la branche (46 commits d'avance sur `main`), ou attendre | Décider après AM6 |
| D6 | Stabilisation par défaut, après l'échec d'AM1 | **Décidé le 10 novembre : désactivée par défaut.** `?stabilize=1` l'active. Elle ne redevient le défaut que si AM5 passe toute la matrice | Fait : elle dégradait 48 cellules sur 60 |
| D7 | Fond de Voie lactée | Garder la bande procédurale, ou charger un panorama photographique (fichier externe d'un à quelques Mo, licence à citer, l'app n'est plus un seul fichier) | **Décidé le 13 novembre : carte NASA 2048×1024 intégrée** ([étude](D7-VOIE-LACTEE-2026-11.md), [intégration](../validation/MILKYWAY-2026-11.md)), non commitée ; critère des étoiles en échec (largeur 1,48–1,68 px), à arbitrer | Fait, sauf l'arbitrage des étoiles |

## Vue d'ensemble

| Ordre | Lot | Résultat attendu | Effort | Tokens estimés | Dépend de |
| --- | --- | --- | --- | --- | --- |
| 1 | [AM0](#am0) | Arbre de travail trié, prêt à commiter par groupes | S | 4–7k | D4 |
| 2 | [AM1](#am1) | Preuve de la stabilisation élargie à sept vues et six gestes | S/M | 6–10k | — |
| 3 | [AM2](#am2) | Mesure de coût à grand effet, utilisable sur machine partagée | M | 8–12k | — |
| 4 | [AM8](#am8) | Étoiles ponctuelles sur tous les modes, catalogue jusqu'à la magnitude 8 | L | 23–38k | AM0, AM2 (coût) |
| 5 | [AM5](#am5) | Stabilisation passante sur toute la matrice, ou abandonnée | M/L | 12–20k | AM1, D6 |
| 6 | [AM3](#am3) | Résolution dynamique pendant les gestes | L | 18–30k | AM5 réussi, AM2 |
| 7 | [AM4](#am4) | 60 images par seconde en geste dans l'Auto | M/L | 10–16k | AM3, D2 |
| 8 | [AM6](#am6) | Démarrage mesuré, puis allégé si nécessaire | S, puis M | 4–6k, puis 8–12k | — |
| 9 | [AM7](#am7) | Bilan, coût de la suite visuelle et passation | S/M | 5–8k | Lots retenus |

**État au 11 novembre.** AM8.a est exécuté : les deux tests d'étoiles mesuraient catalogue et champ faible AG3 ensemble, ils isolent de nouveau le catalogue et passent, critères inchangés ; `tools/star-quality.js` mesure les étoiles à l'écran. Les étoiles texturées (`661d857`) échouent largeur et axes (2,35 px, 1,50) ; HEAD passe les axes en Cinéma (1,13) mais reste à 1,20–1,38 px de largeur, la vue Physique n'est pas jugeable, et l'erreur temporelle Cinéma est ×2,85, surtout due au grain du ciel ; proposition : grain, puis AM8.c avant AM8.b ([détail](../validation/STARS-2026-11.md)). Le sous-lot du grain du ciel est exécuté avec un résultat négatif : sans grain, l'erreur temporelle tombe de 2,645 à 1,337 (× 1,44 face à `661d857`), mais aucun des trois grains limités en fréquence ne reste sous 1,05 × ce niveau (au mieux × 1,33) ; sur décision de l'utilisateur, le grain est supprimé le 12 novembre (disque et vue Physique identiques, tests passants, coût non concluant ; [détail](../validation/STARS-2026-11.md#grain-du-ciel-am8-11-novembre)). AM8.c est exécuté le 12 novembre : M8 porté, les 41 411 étoiles du catalogue sont des points en Cinéma, `deepStars()` sort de l'atlas (4,0 Mo, aucune cellule saturée) ; face à l'arbre d'avant, erreur temporelle × 0,94, largeur 1,15–1,20 px (0,99 en Haute), disque et vue Physique identiques, coût non concluant, tests passants ; la cible temporelle du lot reste en échec (× 1,35 de `661d857`) ; la variation sous-pixel extrême venait de l'anneau d'Einstein, pas de l'atlas ; source et licence du catalogue non établies ([détail](../validation/STARS-2026-11.md#am8c--étoiles-jusquà-la-magnitude-7-ou-8-12-novembre)). AM8.a, la suppression du grain et AM8.c sont commités (`2a76fe3`, `83b6805`, `b5cceb4`). AM8.b est exécuté le 12 novembre avec un résultat négatif : le candidat unique (points du catalogue en Physique, loi et plafond du Cinéma, `deepStars()` gardé dans la texture) donne des points nets en Haute (1,06 px, axes 1,14) et rend la vue Physique jugeable, mais échoue en Moyenne la largeur (1,24–1,25 px), le sous-pixel (11–12 %), l'erreur temporelle (× 3,44 de l'arbre d'avant) et l'éclat du bord (+70 %), plus un écart minime en Schwarzschild Cinéma WebGL2 ; coût non concluant ; rendu inchangé et, selon la règle d'arrêt, points gardés au seul look Cinéma ([détail](../validation/STARS-2026-11.md#am8b--points-en-look-physique-12-novembre)). AM8.d est exécuté le 12 novembre, et l'utilisateur a retenu le candidat C après essai en rotation (niveau des points × 2,17, compression gardée ; erreur temporelle × 1,62 de l'état précédent, acceptée) : P0 suit déjà la loi physique sur les magnitudes visibles du cadre `film` (−0,40 dex par magnitude) mais porte 4 à 8 fois moins de lumière par étoile que `661d857` (122 étoiles visibles hors du disque en Moyenne contre 270) et le bloom n'atteint presque aucune étoile ; teintes B−V des dix étoiles connues justes (test `test:star-colours`). Trois candidats d'éclat (A loi physique, B loi physique × 2,17, C niveau × 2,17 seul) tiennent forme, parité, disque et vue Physique, mais échouent tous le garde-fou temporel (× 1,13 à × 1,78 de P0) ; C est porté (`014d954`) ([détail](../validation/STARS-2026-11.md#am8d--profil-optique--candidats-12-novembre)). AM8.b est repris le 12 novembre sur critères réécrits et approuvés : **Q2 est porté** (non commité). Les points du catalogue sont aussi dessinés en Physique ; chacun porte l'énergie de scène de la tache cuite qu'il remplace (facteur 0,8432 calculé et vérifié sur CPU ; énergie du ciel au bord à 0,15 % de l'arbre d'avant) et compense les sommes de colonnes de l'agrandissement bilinéaire. Sur la vue de mesure : largeur 1,18–1,19 px, axes 1,15, sous-pixel 9,2–9,4 %, erreur temporelle × 1,017 du look Cinéma sur la même vue ; disque inchangé, Cinéma inchangé sauf `sch` WebGL2 (RMSE 0,0068), parité × 0,97–0,98, coût non concluant (WebGL2 1,048 [1,032 ; 1,065]), tests passants. Q1, sans la compensation, échouait le sous-pixel (11,1–11,5 %) ; `deepStars()` reste cuit en Physique, à décider ([détail](../validation/STARS-2026-11.md#am8b-second-essai--points-en-look-physique-12-novembre)). AM2 est exécuté : `tools/large-effect-timing.js` mesure un rapport de coût B/A et ne conclut que sur un grand effet ; contrôle A/A valide sur les deux API, et la stabilisation des gestes en rotation sort « non concluant » comme prévu (WebGL2 1,001 [0,994 ; 1,007], WebGPU 1,015 [0,982 ; 1,049]) ; l'outil ne remplace pas KC1b ([détail](../validation/KERR-PERFORMANCE-PROTOCOL.md#grand-effet)). AM1 est exécuté : la mesure est faite et son résultat est un échec de la stabilisation sur 48 cellules sur 60. AM0 est exécuté : l'arbre de travail est commité en six groupes vérifiés, `2f0dd60` à `22d34b7`, non poussés ([détail](AM0-GROUPES-2026-11.md)). KC1b est en pause depuis le 11 novembre (D1) et ses fichiers sont libérés. Restes ouverts : l'échec de `test-gpu-kerr` distinct de celui classé par M3, les captures `ux/U1` à classer. Aucun autre lot n'est lancé. D7 est exécuté le 13 novembre : la Voie lactée vient de la carte « Milky Way background » de la NASA (2048×1024, `milkyway.js`, 795 Ko), bande procédurale gardée en repli exact ; fidélité, poids, orientation, repli, disque, stabilité (× 1,18), coût et tests tiennent, mais le critère des étoiles échoue (largeur 1,48–1,68 px, sans doute le fond texturé sous la mesure) : candidat laissé dans l'arbre, non commité, à arbitrer ([détail](../validation/MILKYWAY-2026-11.md)).

Total nominal : 90 à 147k tokens, 117 à 191k avec 30 % de réserve (AM8 compris, sans le panorama de D7). Ce sont des enveloppes de planification, pas des mesures. AM0, AM2 et AM6 sont indépendants. AM8 ne dépend ni d'AM5 ni d'AM3 ; il passe avant eux parce qu'il répond au défaut que l'utilisateur juge le plus visible. AM5 est devenu le lot charnière : s'il échoue, AM3 et AM4 sont sans objet.

## Lots

<a id="am0"></a>

### AM0 — Trier l'arbre de travail

Quatorze fichiers suivis sont modifiés et près de cinquante ne sont pas suivis. Proposer à l'utilisateur un regroupement en commits, sans rien commiter avant son accord (D4) :

1. protocole et outils KC1b (`tools/kerr-*.js`, `tools/gpu-usage.js`, `tools/paired-performance-stats.js`, leurs tests, `docs/validation/KERR-*`, `docs/roadmap/KERR-CACHE-*`) ;
2. adaptations vgpu, étoiles faibles AG3 et grain du ciel (shaders `scene`, outils `starfield-*`, `test-star-*`, `vgpu-*`, `docs/roadmap/VGPU-IDEAS.md`, `docs/validation/STARS-2026-10-16.md`) ;
3. mise à jour des dépendances (`package.json`, verrous, `docs/validation/DEPENDENCIES-2026-10-23.md`) ;
4. fichiers `.DS_Store` à ignorer, captures `docs/validation/ux/U1` à classer.

Le groupe 2 attend toujours sa validation de fluidité : le dire dans la proposition. Vérifier aussi, avec `npm run test:gpu-metal-cases`, que l'échec actuel de `test-gpu-kerr` est celui que M3 a classé ; sinon l'ajouter aux restes ouverts de l'index. Les lignes de `index.html` et de `ROADMAP.md` appartiennent à plusieurs groupes ; les séparer par correctifs isolés.

**Sortie :** tableau fichier par groupe, contenu de chaque commit vérifié par `tools/check.js` et `npm test` sur un extrait de l'index, aucun fichier orphelin.

<a id="am1"></a>

### AM1 — Élargir la preuve de la stabilisation

`tools/gesture-stability.js` ne couvre que la vue film Kerr en rotation horizontale. Ajouter, sans changer les critères (scintillement ≤0,9×, erreur ≤1,02×) :

- des vues : Kerr inclinée (`pitch` 0,4), Kerr de près (`kerr-near`), haut spin, Schwarzschild, style Physique, et la comparaison côte à côte ;
- des gestes : inclinaison (`pitch`), zoom (`dist`), et pause avec glisser (chemin `pausedPose` de `frame`) ;
- un contrôle des traînées : erreur maximale par pixel sur les étoiles brillantes en rotation rapide, comparée à la version sans stabilisation.

Le harnais étant figé, piloter `pitch` et `dist` depuis l'outil lui-même, par `page.evaluate`, sans toucher `browser-harness.js`.

**Sortie :** rapport par cellule dans `artifacts/gesture-stability-<date>/`, tableau ajouté à la section du 9 novembre. Si une cellule échoue : la minimiser, documenter, et proposer soit une correction bornée (poids ou boîte propres à ce cas), soit l'exclusion de ce cas par un retour à l'ancien comportement. Ne pas ajuster les seuils.

<a id="am2"></a>

### AM2 — Mesurer un grand effet sur machine partagée

Créer `tools/large-effect-timing.js`, distinct des outils KC1b. Principe : A et B sur deux pages du même navigateur, images alternées, plusieurs paires de pages neuves, bornes de Student entre paires avec `acrossDraws` (lecture seule de `paired-performance-stats.js`).

- Le verdict ne porte que sur un grand effet : gain accepté si la borne supérieure à 95 % du rapport B/A est ≤0,85 ; régression si la borne inférieure est ≥1,05 ; sinon « non concluant ».
- Un contrôle A/A précède chaque campagne. Il doit donner « non concluant » avec un rapport proche de 1 ; sinon la campagne est invalide.
- La charge est enregistrée (`gpu-usage.js`, lecture seule), sans porte ni tirage refait : c'est ce qui rend l'outil utilisable ici, et c'est pourquoi il ne peut pas valider un écart de 5 %.
- Les deux variantes viennent de `INPUT_DIR` distincts ou d'un interrupteur de page (`temporalStabilization`, puis celui d'AM3).

**Sortie :** tests CPU du verdict sur séries simulées, contrôle A/A réel, et première mesure utile : coût de la stabilisation seule (`?stabilize=1` contre défaut), attendu « non concluant ». Écrire dans le protocole que cet outil ne remplace pas KC1b.

<a id="am8"></a>

### AM8 — Étoiles ponctuelles crédibles

**Défaut visé.** Taches molles d'une dizaine de pixels, étirées par la lentille et la perspective, d'éclats trop semblables. Une étoile est une source ponctuelle : la lentille la déplace et change son éclat, elle ne l'allonge pas.

**Point de départ, commit `ce9a88c`.** `resolveSky` (GLSL et WGSL) dessine les 5 044 étoiles de `tools/stars.6.json` comme des points : position sous-cellule dans un atlas 512×256, jacobien de la projection pour revenir aux pixels, profil intégré sur le pixel, largeur bornée à 0,72–1,10 pixel CSS, gain proportionnel à l'amplification mais plafonné. Il ne s'applique qu'au look Cinéma (`deferSky=cinemaLook()>0.5`). Sa stabilité passe (`css-stability`), son coût est resté rouge à la dernière mesure (WebGL +8,8 % de médiane en geste). `tools/stars.8.json` contient déjà 41 411 étoiles jusqu'à la magnitude 8 (15 544 jusqu'à 7).

**Références de méthode**, à relire avant de s'en inspirer, sans copier de code : James, von Tunzelmann, Franklin et Thorne (2015), faisceaux et amplification des sources ponctuelles pour le film ; Bruneton (2020), rendu temps réel avec catalogue en grille, points de taille fixée à l'écran et éclat amplifié.

- **AM8.a — Mesurer le défaut (S, 4–6k).** Nouvel outil `tools/star-quality.js`, qui lit le harnais sans le modifier. Trois vues (film, Schwarzschild, Physique de côté), deux API, version commitée contre arbre de travail. Sur les étoiles isolées hors disque : largeur RMS en pixels CSS, rapport d'axes, histogramme des éclats. Critères écrits dans l'outil avant le premier rendu : largeur RMS médiane ≤ 1,2 pixel CSS ; rapport d'axes médian ≤ 1,3 hors d'un anneau autour de la courbe critique ; variation d'éclat ≤ 10 % entre positions sous-pixel ; erreur temporelle au plus +5 % face à la référence 2× de `tools/starfield-stability.js`. Demander à l'utilisateur de quelle version vient sa capture, et joindre une capture de la même vue pour chaque version.
- **AM8.b — Tous les modes (M, 8–14k).** Étendre les points au look Physique, en GLSL et en WGSL. Vérifier d'abord par une capture que Schwarzschild en Cinéma les reçoit déjà : le report du ciel dépend du look, pas de la métrique, mais ce cas n'a pas de preuve écrite. Le disque Physique seul reste identique (RMSE 0), la parité WebGL2/WebGPU ne recule pas, les quatre critères d'AM8.a passent sur les trois vues.
- **AM8.c — Catalogue plus profond (M, 6–10k).** Passer à la magnitude 7, puis 8 si les critères tiennent. Mesurer avant de choisir : cellules de l'atlas à plus de huit points, mémoire des textures, durée du précalcul au démarrage (à verser dans AM6). Éclat suivant la magnitude réelle, avec la compression existante. Retirer le champ procédural `deepStars()` sur la plage que le catalogue couvre désormais. Écrire dans le README la source du catalogue et sa licence, absentes aujourd'hui.
- **AM8.d — Profil optique (S/M, 5–8k).** Cœur net, halo réservé aux étoiles brillantes et confié au bloom existant, teintes B−V vérifiées sur dix étoiles connues. Puis poser D7.

**Coût.** Mesuré avec l'outil d'AM2 après chaque sous-lot : un verdict « régression » fait rejeter le sous-lot. Cet outil ne voit qu'un grand effet ; une hausse de quelques pour cent reste donc « non validée » tant que la machine ne permet pas une mesure fine, et le document doit le dire.

**Arrêt.** Si AM8.b ne tient pas ses critères sur les trois vues, garder les points au look Cinéma seul, documenter l'écart et s'arrêter là.

**Sortie :** section datée dans `docs/validation/` avec captures avant/après et tableau des critères ; statut de V1 mis à jour dans [VGPU-IDEAS](VGPU-IDEAS.md) ; `npm run test:sky`, `test:star-footprint`, `test:star-points` passants.

<a id="am5"></a>

### AM5 — Faire passer la stabilisation sur toute la matrice

AM1 a montré un défaut qui croît avec la vitesse du geste et se concentre sur le disque. Ce lot cherche un réglage qui passe les 60 cellules de `tools/gesture-stability.js`, seuils inchangés (scintillement ≤0,9×, erreur ≤1,02×, contrôle des traînées). Le rendu est modifiable ici ; la matrice et ses critères ne le sont pas.

Sous-étapes, dans cet ordre, en s'arrêtant à la première qui passe tout :

- **AM5.a — Isoler la cause.** Vérifier l'hypothèse du retard avant de corriger : mesurer l'erreur en fonction du poids d'historique (0 ; 0,2 ; 0,44 ; 0,66) sur trois cellules en échec, puis avec une boîte 3×3 plus étroite (γ 0,5 ; 0,75 ; 1,0). Si l'erreur ne suit pas le poids, l'hypothèse est fausse : s'arrêter et le documenter.
- **AM5.b — Poids selon la vitesse à l'écran.** Estimer le déplacement apparent par image à partir de la variation de `yaw`, `pitch`, `dist` et de l'horloge du disque, ramené en pixels de scène. Historique plein sous environ 0,25 pixel par image, nul au-delà d'environ 1 pixel, fondu entre les deux. Les bornes sont à fixer d'après AM5.a, avant de mesurer la matrice.
- **AM5.c — Bornage plus strict sur texture.** Seulement si AM5.b ne suffit pas : boîte min/max au lieu de la variance, ou γ plus petit, à choisir sur la vue film et à confirmer sur toute la matrice sans rechoisir.

Le repos animé (historique de 45 ms sans bornage) reste une expérience possible ensuite, avec le même outil et une référence à date de disque fixe ; elle ne fait plus partie des conditions d'AM3.

**Sortie :** soit les 60 cellules passent en WebGL2 et en WebGPU, avec le réglage retenu et sa justification ; soit la stabilisation reste désactivée par défaut, le résultat négatif est documenté, et AM3 et AM4 sont retirés de l'index. Un réglage qui ne passe qu'une partie de la matrice n'est pas activé par défaut.

<a id="am3"></a>

### AM3 — Résolution dynamique pendant les gestes

Ce lot ne commence que si AM5 a fait passer toute la matrice. Idée : pendant un geste, tracer la scène dans un sous-rectangle de la cible existante, à l'échelle linéaire `g` (candidats 0,8 et 0,65, soit 64 % et 42 % des pixels). La passe d'accumulation agrandit l'image courante et la mélange à l'historique borné, resté à pleine taille. Au repos, `g` revient à 1. Aucune texture n'est réallouée, donc aucun historique n'est perdu.

Sous-étapes, une session chacune :

- **AM3.a — Décalage sous-pixel en mouvement.** Activer le décalage de Halton pendant les gestes, à pleine résolution. C'est l'essai le moins cher, et AM3.c en a besoin. Critère : sur toute la matrice d'AM1, erreur ≤0,97× la stabilisation retenue par AM5, scintillement ≤1,0×. Sinon, ne pas l'adopter seul et noter le résultat.
- **AM3.b — Contrat.** Écrire dans la fiche ce que `g` change et ne change pas : `uRes`, `uJitter`, `uStarScale`, l'empreinte du ciel par dérivées, les rayons groupés, le rectangle de la vue comparée. Fixer les critères avant tout rendu : face à l'image d'avant le 9 novembre (sans stabilisation, pleine résolution), erreur ≤1,0× et scintillement ≤0,9× ; coût du geste ≤0,75× par AM2.
- **AM3.c — WebGL2.** Viewport réduit pour la passe `scene`, échelle d'UV dans `accum`, lecture bicubique de l'image courante. Interrupteur de page pour comparer.
- **AM3.d — WebGPU et parité.** `setViewport`, même contrat, RMSE WebGL2/WebGPU sur les images en mouvement ≤ celle d'aujourd'hui (1,76 lent, 1,58 rapide).
- **AM3.e — Relâchement.** Retour de `g` à 1 puis passage à 2 et 4 rayons, sans saut visible : cas « relâchement » de l'outil, plus un cas « geste repris pendant le retour ».

Points de vigilance : les étoiles ponctuelles (taille liée à `uStarScale`), le flou lumineux qui lit l'accumulation à pleine taille, le bord du sous-rectangle (pas de lecture hors zone tracée), les deux panneaux de la comparaison, la capture d'image pendant un geste.

**Sortie :** critères AM3.b passants sur les 60 cellules d'AM1, pour la plus petite valeur de `g` qui les respecte ; sinon lot abandonné avec ses mesures. Tests CPU de la logique de `g` dans `tools/test-temporal.js`. Si aucun `g` ne passe, AM4 est sans objet.

<a id="am4"></a>

### AM4 — 60 images par seconde en geste dans l'Auto

Reprend la partie cadence de [KA1](KERR-CACHE-IA.md#ka1), limitée aux gestes. Après la décision D2 :

- `autoFrameMs()` autorise l'intervalle de l'écran pendant un geste quand le coût estimé du geste, à l'échelle `g` choisie, tient sous 14 ms ;
- un estimateur de coût propre au régime « geste » (aujourd'hui `renderCostMs` mélange repos et mouvement) choisit `g` parmi les valeurs validées en AM3, avec hystérésis ;
- `autoQualityDecide()` ne compte plus les images de geste pour monter ou baisser `_q` au repos ;
- le retour à 30 images par seconde reste automatique si le coût remonte (machine plus lente, fenêtre plus grande).

Tests de politique dans `tools/test-quality-auto.js`, avec des coûts simulés : machine rapide, machine lente, coût qui oscille autour du seuil, écran à 120 Hz, onglet masqué. Puis un test réel avec `tools/test-fluidity-app.js`.

**Sortie :** en Auto sur le M4, cadence médiane d'un geste ≥55 images par seconde sur la vue film à 1280×720, sans oscillation de `g` plus d'une fois par seconde ; presets nommés inchangés ; critères d'image d'AM3 toujours passants. Sur une machine où le coût ne tient pas, comportement actuel conservé et testé.

<a id="am6"></a>

### AM6 — Mesurer le démarrage, l'alléger si nécessaire

`bakeSky()` et la préparation du matériau du disque s'exécutent sur le fil principal. Leur durée n'est documentée nulle part.

- **AM6.a (S).** Mesurer, par API et pour un ciel de 1024 et de 4096 : délai jusqu'à la première image, durée de chaque précalcul, plus long blocage du fil principal. Dix démarrages à froid, médiane et maximum.
- **AM6.b (M), seulement si** la première image dépasse 2 s ou si un blocage dépasse 200 ms pendant que l'interface est visible : déplacer le précalcul du ciel dans un `Worker`, image identique au bit près, repli sur le fil principal si le `Worker` échoue.

**Sortie :** tableau de mesures dans `docs/validation/` ; AM6.b lancé ou écarté avec son motif.

<a id="am7"></a>

### AM7 — Bilan et passation

- Mesurer avec AM2 le coût cumulé de la suite visuelle AG et des lots retenus, face au dernier commit d'avant AG1 (à retrouver par `git log`) ; écrire « non concluant » quand c'est le cas.
- Harnais : rien à forcer tant que la stabilisation reste désactivée par défaut (D6). Si AM5 la réactive, forcer alors `stabilize:false` dans les fixtures `reset` et `average` de `tools/browser-harness.js`, et vérifier que les références d'image ne bougent pas.
- Mettre à jour la table des statuts et le bloc « Passation active » de l'index, puis poser D5.

**Sortie :** un seul état courant dans l'index, limites écrites, aucune promesse de cadence au-delà de ce qui est mesuré.

## Ce que ce plan n'inclut pas

- **Migration vers three.js** : écartée le 9 novembre ; le coût est dans nos shaders de tracé.
- **Reprojection temporelle exacte et débruitage de type SVGF complet** : ils demandent une correspondance entre images que la lentille gravitationnelle ne fournit pas (X2 reste hors lot).
- **Optimisation fine du tracé (KG1) et cache (KC2b à KC4)** : gains attendus de quelques pour cent à quelques dizaines, non mesurables aujourd'hui ; ils attendent la reprise de KC1b, en pause depuis le 11 novembre (D1), et la décision D3.
- **Corrections des deux écarts Metal classés par M3.**

## Prompt de reprise

```text
Projet Gargantua, branche m3-metal-gpu-diag. Lis AGENTS.md, puis
docs/roadmap/AMELIORATION-2026-11.md en entier, puis la ligne de reprise de
ROADMAP.md. Exécute le lot <ID> seulement. Commence par `git status --short
--branch` et `portly status`. Écris les critères du lot dans son outil avant
toute mesure. Passe chaque test et chaque mesure par `portly temp` puis
`portly wait`, avec GPU_ARGS=--use-angle=metal pour le GPU. Ne commite et ne
pousse que si je le demande. Termine
par : ce qui est fait, ce qui est mesuré, ce qui reste ouvert, et la décision
que tu attends de moi.
```
