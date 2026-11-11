# Protocole de mesure Kerr — KC1a

Version 4, 9 novembre 2026. Contrat préparé avant les optimisations ; le pilote calme KC1b fixe les paramètres de précision avant A/B. La [version 4](#version-4) est en vigueur. Elle reprend la [version 3](#version-3) en jugeant le GPU étranger navigateur fermé, juste avant et juste après chaque tirage. Les versions 1 à 3 restent plus bas pour l'historique. La [roadmap](../roadmap/KERR-CACHE-IA.md) décrit les lots et le [plan](../roadmap/KERR-CACHE-PLAN.md) les seuils applicatifs. Les anciennes mesures restent historiques.

**Statut au 11 novembre 2026 : campagne KC1b en pause** (décision de l'utilisateur). Aucun pilote v4 n'a suffi, aucun manifeste n'est figé. La version 4 reste le contrat à appliquer à la reprise, seuils inchangés ; toute modification de `tools/kerr-timing-contract.js` d'ici là impose une version 5 écrite avant son pilote.

## Sources, machine et charge

- A est le snapshot local KC0, B un snapshot distinct. Un manifeste relie HTML, shaders, catalogue, harnais, fixtures et analyseur aux rapports.
- M4 matériel vérifié, medium, scène 896×504, 130 pas, viewport 1280×720, DPR 1, mêmes textures, exposition et options. Portrait et comparaison ont leurs dimensions propres, égales entre A et B.
- Un seul job GPU à la fois. Serveurs et jobs sous Portly ; ne pas arrêter les applications étrangères. Confirmer le créneau calme avant les mesures destinées à l'acceptation.
- Séparer timestamps GPU de diagnostic, temps complets sans timestamps, et cadence native rAF. Ni `readPixels` ni capture dans les images chronométrées. Garder les journaux de charge, navigateur, adaptateur et résolution de l'horloge.

## Scénarios et harnais

Les nouveaux champs du harnais manuel sont indépendants :

| Champ | Usage |
| --- | --- |
| `diskAnimated` | Fait avancer uniquement le temps du disque |
| `cameraYawRate` | Rotation réelle, ou zéro pour caméra fixe ; active le régime de geste si non nul |
| `cameraSegments` | Durées et vitesses successives, angle continu entre mouvement et repos |
| `accumulationMode` | `production`, `reset` ou moyenne déterministe `average` |
| `forcedBundleSamples` | 1, 2 ou 4 pour une comparaison contrôlée ; omettre pour tester le choix natif |

Les fixtures historiques conservent leur comportement si ces champs sont absents. `animated` est conservé pour compatibilité, mais les nouvelles mesures utilisent les champs explicites. Un scénario qui ne déplace pas la caméra ne s'appelle plus « geste ».

Les tests fonctionnels couvrent les deux API : repos animé à quatre rayons, rotation à un rayon avec temps indépendant, transitions natives 4→1→2→4, accumulation et jitter. Un second test utilise la vraie boucle rAF et de vrais événements pointeur. Ses temps événement/début de dessin sont des observations CPU instrumentées, pas des latences de présentation ni une preuve du seuil 16,7 ms.

Pour KC1b, mesurer Film et Kerr incliné à 1 puis 4 rayons. Ajouter les vrais gestes, le premier geste depuis le repos, portrait, comparaison et contrôle Schwarzschild avant validation globale. Étiqueter le régime et enregistrer les pixels, pas, rayons, temps du disque et pose effectivement envoyés.

## Analyse des paires manuelles

Le module `tools/paired-performance-stats.js` rééchantillonne des blocs contigus de **paires A/B**, sans casser l'appariement. Blocs de longueur paire, départs dans les deux orientations AB/BA ; la dernière paire d'une série impaire reste admissible. Méthode : bootstrap mobile non circulaire, quantiles empiriques. Elle suppose une série suffisamment stable ; elle ne répare ni une dérive forte ni une saturation.

À chaque rééchantillonnage, recalculer séparément `médiane(B)/médiane(A)` et `p95(B)−p95(A)`. Ne pas remplacer ce dernier par le p95 des différences appariées. Les quantiles 5 % et 95 % sont deux bornes **unilatérales à 95 %**, pas un intervalle bilatéral à 95 %.

Décision par cellule : borne supérieure ≤1,05 et ≤+1 ms pour la conformité relative ; borne inférieure au-dessus d'une marge pour une régression nominale ; sinon inconclusif. Les seuils absolus et les gains requis pour le cache s'ajoutent, ils ne sont pas remplacés par ce contrôle de non-régression.

La conformité globale exige que **toutes** les cellules principales fixées avant A/B passent : test d'intersection des critères, aucune sélection des vues favorables. Une régression détectée dans une cellule reste rapportée avec son niveau nominal ; toute affirmation de détection familiale doit utiliser une correction préenregistrée, par exemple Bonferroni sur le nombre de cellules et critères. Les analyses exploratoires supplémentaires sont séparées.

## Pilote calme, puis contrôle unique

Étapes de la version 1, remplacées par la [version 2](#version-2). Elles restent ici pour lire les pilotes du 6 et du 7 novembre.

1. Pilote A/A de 511 paires par régime prioritaire, après 32 images de chauffe par version, dans un même processus navigateur/GPU. Les deux versions doivent avoir les mêmes empreintes applicatives. Graine des rééchantillonnages : 20261017 ; 4 000 répétitions.
2. Examiner les quarts de série, l'autocorrélation et la sensibilité aux blocs 8/16/32. Fixer la longueur avant le contrôle. Si aucune longueur étudiée ne capture la dépendance observée, élargir l'étude du pilote et la documenter ; ne pas choisir la longueur dont le verdict est favorable.
3. Pour une série stable, estimer la taille nécessaire depuis la largeur des bornes du pilote : cible de largeur totale 1 ms pour la différence des p95 et 0,02 pour le rapport des médianes. La projection en `1/√n` est une approximation de planification, à confirmer. Choisir la première taille de 511/1023/2047 paires couvrant la projection, avec le maximum requis sur les cellules principales.
4. Enregistrer un manifeste de contrôle : vues, taille, blocs, graine, répétitions, marges, ordre, limites de charge et budget de jobs. Si la projection dépasse l'enveloppe ou si la stationnarité est douteuse, déclarer le pilote insuffisant et réviser le protocole avant toute A/B.
5. Exécuter **un contrôle A/A préenregistré**, distinct du pilote. Exiger à la fois la conformité relative et la précision prévue. S'il est insuffisant, résultat inconclusif ; aucune A/B d'acceptation et aucun allongement opportuniste jusqu'au vert.
6. Ensuite seulement, exécuter A/B au protocole figé. Conserver toutes les séries, y compris les échecs. Un nouveau pilote motivé par un changement de conditions constitue une nouvelle campagne datée.

L'analyse des 511 paires du 16 octobre est rétrospective. Elle ne fixe pas n pour le M4 calme et ne fournit pas un taux universel de faux échecs. Un éventuel rééchantillonnage sous hypothèse nulle doit être étiqueté comme estimation conditionnelle à ces données.

## Boucle rAF, Auto et premier geste

La boucle native constitue une expérience séparée. Ne pas faire tourner les deux versions simultanément : exécuter des séquences complètes alternées AB/BA, une seule page rend à la fois. Séquence de 30 s : mouvement 5 s, repos animé 10 s, mouvement 5 s, repos 10 s ; suivre une trajectoire définie par le temps et conserver les événements bruts.

Les changements de régime rendent la série non stationnaire par construction. Pour l'incertitude de cette expérience, l'unité de répétition est la séquence complète appariée ; ne pas rééchantillonner indistinctement ses images avec l'analyseur des paires manuelles. Le pilote calme fixe séparément le nombre de répétitions natives et leurs critères de précision avant A/B.

Rapporter cadence réelle, p95/p99, pics, interruptions, remplissage, amortissement cumulé et réglages Auto. Ajouter l'essai Auto de 120 s prévu par le plan. Distinguer réception d'entrée, premier dessin modifié, soumission, fin GPU et présentation observée. Si la présentation n'est pas mesurée, ne pas attribuer les autres horloges à l'écran.

Ces essais complets appartiennent à KC1b/KC4/KV1. Les tests fonctionnels courts de KC1a vérifient le chemin de mesure et les transitions, sans valider une fluidité applicative.

<a id="version-4"></a>

## Version 4 — préparée le 9 novembre 2026

Les [trois pilotes v3 du 8 novembre](KERR-CACHE-2026-10-17.md#troisième-pilote-v3-du-8-novembre--insuffisant-même-motif-avec-un-autre-processus) ont tous été arrêtés par la règle de propreté. Pendant un tirage, la mesure par processus crédite tout petit client GPU étranger de 5 à 28 % selon la cellule mesurée. Deux processus sans rapport, l'extension Mise à jour de Réglages puis `DTServiceHub` de Xcode, ont reçu les mêmes valeurs cellule par cellule, pour 3,4–5 % au repos. Ce temps vient donc de notre propre charge. La version 4 ne change qu'une chose : le GPU étranger est jugé quand notre navigateur est fermé. Tout ce qui suit est fixé avant le premier tirage v4. Le reste de la version 3 s'applique sans changement : tirages, analyse entre tirages, seuils de décision, calibration, dérive, tirages par cellule, refaits et contrôle unique.

**Fenêtres encadrantes.**

- *Avant* : la vérification d'avant tirage de la v3, limite relevée à 10 %. Navigateur fermé, GPU étranger ≤10 % sur 5 s et CPU inactif ≥75 %, sinon attente, dans la limite de 8 h pour la campagne.
- *Après* : 2 s après la fermeture du navigateur, une fenêtre de 5 s doit montrer un GPU étranger ≤10 %.
- *Pendant* : seul le CPU étranger est jugé (≤150 %, somme des `%cpu` de `ps` hors outil, relevée à la fermeture). Le GPU étranger attribué pendant le tirage est enregistré, pas jugé.
- Un tirage est propre si les trois conditions passent. Sinon il est conservé, exclu de l'analyse et remesuré en fin de file ; au-delà de 10 % de refaits, la campagne est insuffisante, ou inconclusive pour un contrôle. Le critère ne regarde jamais les temps mesurés.

**Ce que la v4 accepte de ne pas voir.** Une perturbation GPU qui commence et finit à l'intérieur d'un tirage, entre deux fenêtres, passe inaperçue. Un tirage dure environ 15–25 s. Une charge lourde et durable (simulateur, décodage vidéo) déborde sur au moins une fenêtre ; une rafale de quelques secondes peut passer. Les paires d'images sont entrelacées, si bien qu'une rafale touche A et B presque à parts égales.

**Graines.** Pilote : 20261110. Contrôle : 20261111. Les graines v3 ne sont pas réutilisées.

**Répétition fonctionnelle du 9 novembre.** `artifacts/kerr-cache-2026-10-17/v4-smoke-20261109/`, statut `functional-passed`, sans valeur de performance. Les fenêtres fonctionnent : `VTDecoderXPCService`, un décodeur vidéo apparu vers 13 h 55, y est vu à 84–94 % avant et après les tirages. Hors décodeur, le GPU étranger total vaut 4,5–9,7 % avant et 5,1–7,4 % après : `DTServiceHub` (3–5 %), WindowServer (1–2 %) et l'application Claude (0–2 %). Aucun tirage n'est sous 5 % dans les deux fenêtres.

**Limite de 10 %, décidée le 9 novembre avant le pilote.** Avec ces trois clients permanents, la limite de 5 % n'est pas atteinte sur cette machine. La limite passe à 10 % dans les deux fenêtres et dans la vérification d'avant tirage : elle laisse passer ces clients et arrête encore le simulateur (environ 70 %) ou le décodeur vidéo (environ 90 %). Le choix ne s'appuie sur aucun temps mesuré, seulement sur la charge relevée par la répétition. Il reste juste : `DTServiceHub` a été vu à 10,4 % sur 5 s le 9 novembre. La porte de départ, sur `Device Utilization %`, ne change pas.

Outils v3 archivés dans `artifacts/kerr-cache-2026-10-17/v3-pilot-20261108/tools-v3/` ; leurs empreintes correspondent à celles des rapports v3.

```bash
# Répétition fonctionnelle, sans valeur de performance : elle relève la charge sans attendre ni refaire de tirage.
GPU_ARGS=--use-angle=metal MODE=smoke OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v4-smoke node tools/kerr-replicated-timing.js

# Pilote derrière la porte ; répertoire inédit obligatoire.
GATE_TOOL=kerr-replicated-timing.js DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v4-pilot node tools/kerr-quiet-gate.js

# Après examen du pilote : figer, puis contrôle unique.
MODE=freeze PILOT=artifacts/kerr-cache-2026-10-17/v4-pilot/report.json MANIFEST=artifacts/kerr-cache-2026-10-17/v4-manifest.json node tools/kerr-replicated-timing.js
GATE_TOOL=kerr-replicated-timing.js GATE_MODE=control MANIFEST=artifacts/kerr-cache-2026-10-17/v4-manifest.json DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v4-control node tools/kerr-quiet-gate.js
```

<a id="version-3"></a>

## Version 3 — préparée le 8 novembre 2026

Remplacée par la [version 4](#version-4). Outils archivés dans `artifacts/kerr-cache-2026-10-17/v3-pilot-20261108/tools-v3/` ; les commandes ci-dessous ne s'appliquent qu'à ces copies.

La version 2 a trouvé la bonne méthode d'analyse, mais son [pilote](KERR-CACHE-2026-10-17.md#pilote-répliqué-v2-du-7-novembre--insuffisant) était contaminé. Le relevé à 82–97 % venait du simulateur iOS (`SimMetalHost`), qui occupait environ 75 % du GPU pour presque aucun CPU. La porte l'avait laissé passer, car il était au repos pendant ses 5 minutes d'observation. Les écarts-types de ce pilote, dont les 3,9 % en WebGL2 incliné geste, ne servent donc pas à planifier. Tout ce qui suit est fixé avant le premier tirage v3. Le reste de la version 2 s'applique sans changement : tirages, analyse entre tirages, seuils de décision, calibration, dérive et contrôle unique.

**Charge attribuée.** `tools/gpu-usage.js` lit dans `ioreg` le temps GPU cumulé de chaque processus. Le temps de nos navigateurs est exclu ; tout le reste est étranger, y compris WindowServer.

- Avant chaque tirage, navigateur fermé : GPU étranger ≤5 % sur 5 s et CPU inactif ≥75 %. Sinon, l'outil attend, sans limite par tirage, dans la limite de 8 h pour la campagne.
- Pendant chaque tirage : GPU étranger ≤5 % du temps du tirage, et CPU étranger (somme des `%cpu` de `ps` hors outil) ≤150 %.
- Un tirage qui dépasse est conservé dans le rapport, exclu de l'analyse et remesuré en fin de file, avec la même cellule et le même ordre d'ouverture. Ce critère ne regarde jamais les temps mesurés ; le refaire ne sélectionne donc pas un résultat. Au-delà de 10 % de tirages refaits, la campagne est insuffisante, ou inconclusive pour un contrôle.
- Le relevé `Device Utilization %` de la version 2 est abandonné entre les tirages. La porte de départ reste inchangée.

**Tirages par cellule.** Le pilote garde 12 tirages par cellule, avec la graine 20261108. La projection se fait cellule par cellule : premier k de 16, 24, 32, 48 ou 64 donnant les largeurs 0,02 et 1 ms, écart-type majoré de 25 %. Le pilote est insuffisant si une cellule dépasse 64. Le contrôle, avec la graine 20261109, mesure chaque cellule à son propre k. Un tour mesure les cellules qui ont encore besoin d'un tirage, et l'ordre d'ouverture alterne par tour, si bien que chaque k pair reste équilibré. L'A/B reprend les mêmes k.

Coût : 17,4 s par tirage au pilote v2, plus environ 7 s de vérification. Si les écarts-types propres restent ceux du diagnostic du 7 novembre (2,6 % en geste WebGL2, sous 1,5 % ailleurs), le contrôle demanderait environ 2×32 + 6×16 = 160 tirages, soit à peu près 1 h 05. C'est une estimation à confirmer par le pilote. Le maximum est de 512 tirages, environ 3 h 30.

```bash
# Répétition fonctionnelle, sans valeur de performance : elle relève la charge sans attendre ni refaire de tirage.
GPU_ARGS=--use-angle=metal MODE=smoke OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v3-smoke node tools/kerr-replicated-timing.js

# Pilote derrière la porte ; répertoire inédit obligatoire.
GATE_TOOL=kerr-replicated-timing.js DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v3-pilot node tools/kerr-quiet-gate.js

# Après examen du pilote : figer, puis contrôle unique.
MODE=freeze PILOT=artifacts/kerr-cache-2026-10-17/v3-pilot/report.json MANIFEST=artifacts/kerr-cache-2026-10-17/v3-manifest.json node tools/kerr-replicated-timing.js
GATE_TOOL=kerr-replicated-timing.js GATE_MODE=control MANIFEST=artifacts/kerr-cache-2026-10-17/v3-manifest.json DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/v3-control node tools/kerr-quiet-gate.js
```

<a id="version-2"></a>

## Version 2 — adoptée le 7 novembre 2026

Remplacée par la [version 3](#version-3). Outils archivés avec le rapport du pilote, dans `artifacts/kerr-cache-2026-10-17/replicated-pilot-20261107/tools-v2/` ; leurs empreintes correspondent à celles du rapport. Les commandes ci-dessous ne s'appliquent qu'à ces copies.

Le [diagnostic du 7 novembre](KERR-CACHE-2026-10-17.md#pilote-de-la-nuit-du-7-novembre--biais-aa-par-instance-de-page) montre que l'unité indépendante est la paire de pages, pas la paire d'images : deux versions identiques diffèrent jusqu'à ±4 % selon la paire ouverte, et le bootstrap interne ne le voit pas. Cette version remplace la section « Pilote calme, puis contrôle unique » et la règle de décision de « Analyse des paires manuelles ». Le reste du protocole et la matrice des huit cellules ne changent pas. Tout ce qui suit a été fixé avant le premier tirage.

**Tirage.** Un tirage est une mesure d'une cellule : nouveau processus navigateur, deux pages neuves, ciel 4096, 32 images de chauffe, 128 paires d'images. Un tour mesure une fois chaque cellule, dans un ordre mélangé par la graine de la campagne. L'ordre d'ouverture des pages alterne à chaque tour (A puis B, B puis A) ; k est donc pair. Les charges sont relevées navigateur fermé, 3 s après sa fermeture, entre deux tirages : juste après, le compteur GPU reflète encore le rendu terminé.

**Analyse.** Pour chaque tirage, `r = médiane(B)/médiane(A)` et `d = p95(B)−p95(A)`. Les bornes sont calculées entre tirages, avec Student à k−1 degrés de liberté, sur `log r` et sur `d` : bornes unilatérales à 95 %, comme en version 1. Les seuils de décision restent ≤1,05 et ≤+1 ms sur la borne supérieure, et toutes les cellules doivent passer. Le bootstrap par blocs reste un diagnostic interne à chaque tirage, sans rôle dans la décision. Les effets propres à chaque paire de pages sont moyennés, pas expliqués : leur mécanisme reste inconnu.

**Pilote.** 12 tirages par cellule, graine 20261107, A/A sur le snapshot KC0, derrière la porte de charge. Il est suffisant si les quatre critères passent ; sinon la campagne s'arrête et le protocole est révisé avant toute A/B.

| Critère | Limite |
| --- | --- |
| Charge navigateur fermé | GPU médian ≤5 %, p95 ≤15 %, CPU inactif médian ≥75 % sur toute la campagne |
| Dérive | Médiane des temps A stable à ±5 % entre la première et la seconde moitié des tirages, dans chaque cellule |
| Calibration A/A | Au plus 3 des 16 intervalles (huit cellules, deux métriques) excluent la valeur nulle ; une méthode juste en exclut environ 1,6 |
| Projection | Premier k de 16, 24, 32 ou 48 donnant les largeurs cibles 0,02 et 1 ms, avec l'écart-type du pilote majoré de 25 %, maximum sur toutes les cellules |

**Contrôle.** Un manifeste figé après le pilote fixe k, la graine 20261108 et les empreintes des sources et des outils ; l'exécutable refuse de démarrer si elles ont changé. Le contrôle A/A s'exécute une seule fois, distinct du pilote. Il est réussi si toutes les cellules sont conformes, si les largeurs cibles sont atteintes et si les critères de charge, de dérive et de calibration passent. Sinon il est inconclusif : pas d'A/B d'acceptation, pas d'allongement jusqu'au vert.

**A/B.** Ensuite seulement, au protocole figé, avec le même k et les mêmes cellules. Toutes les séries sont conservées, échecs compris. Un nouveau pilote motivé par un changement de conditions reste une nouvelle campagne datée.

**Résultat du 7 novembre : pilote insuffisant.** [Détail](KERR-CACHE-2026-10-17.md#pilote-répliqué-v2-du-7-novembre--insuffisant). La calibration et la dérive passent. La projection échoue en WebGL2 incliné geste (environ 64 tirages), et le relevé GPU entre tirages lit 82–97 % sans cause identifiée. Cause trouvée le 8 novembre : le simulateur iOS occupait le GPU. Voir la version 3.

Planification : à k=20, un écart-type de 2,6 % donne la largeur 0,02. La majoration de 25 % pousse vers k=32 si le pilote confirme ce chiffre, soit environ 1 h 30 de GPU pour les huit cellules (estimation à vérifier sur le pilote).

```bash
# Répétition fonctionnelle, sans valeur de performance.
GPU_ARGS=--use-angle=metal MODE=smoke OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/replicated-smoke node tools/kerr-replicated-timing.js

# Pilote derrière la porte ; répertoire inédit obligatoire.
GATE_TOOL=kerr-replicated-timing.js DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/replicated-pilot node tools/kerr-quiet-gate.js

# Après examen du pilote : figer, puis contrôle unique.
MODE=freeze PILOT=artifacts/kerr-cache-2026-10-17/replicated-pilot/report.json MANIFEST=artifacts/kerr-cache-2026-10-17/replicated-manifest.json node tools/kerr-replicated-timing.js
GATE_TOOL=kerr-replicated-timing.js GATE_MODE=control MANIFEST=artifacts/kerr-cache-2026-10-17/replicated-manifest.json DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/replicated-control node tools/kerr-quiet-gate.js
```

<a id="executable-du-pilote"></a>

## Exécutable du pilote

Outil de la version 1. La version 2 utilise `tools/kerr-replicated-timing.js`. La porte de charge est commune.

`tools/kerr-timing-pilot.js` implémente deux modes. `smoke` répète huit paires par cellule à 336×189 pixels de scène ; il valide le déroulement, jamais une performance. `pilot` collecte 511 paires après 32 images de chauffe, à 896×504 et ciel 4096, sur les quatre régimes prioritaires et les deux API. Les options du ciel, le temps, la caméra, l'accumulation et les réglages réellement envoyés doivent être égaux à chaque paire.

Les deux versions A/A lisent le même snapshot immuable KC0 dans un seul processus navigateur/GPU. Les observations de charge sont prises entre les paires ; l'analyse statistique ne commence qu'après la fin de tous les rendus. Les outils et les sources ont leurs empreintes dans le rapport. Un rapport existant n'est jamais écrasé.

Toutes les commandes restent des jobs Portly bornés. La variable `M4_QUIET=1` enregistre la confirmation d'un créneau disponible ; elle ne mesure pas la charge et ne doit pas être ajoutée en l'absence de cette confirmation. Depuis la demande du 17 octobre « je ne sais pas, vérifie », cette vérification est déléguée à l'agent : relever la charge CPU/GPU et les jobs actifs, conserver les observations et décider si les conditions permettent le pilote. Aucune nouvelle confirmation humaine n'est nécessaire. Une charge concurrente soutenue impose de différer ; un relevé calme autorise le pilote mais ne garantit pas sa stabilité, à contrôler dans ses propres journaux.

```bash
# Contrat et répétition fonctionnelle, sans pilote de performance.
node tools/test-kerr-timing-contract.js
GPU_ARGS=--use-angle=metal MODE=smoke OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/timing-smoke node tools/kerr-timing-pilot.js

# Après confirmation du créneau ; répertoire inédit obligatoire.
GPU_ARGS=--use-angle=metal MODE=pilot M4_QUIET=1 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/timing-pilot node tools/kerr-timing-pilot.js
```

`tools/kerr-quiet-gate.js` automatise cette vérification déléguée. Il relève GPU, CPU et charge toutes les 10 s, et ne lance le pilote que si les 30 derniers relevés (5 min) respectent les limites fixées d'avance : GPU médian ≤5 %, p95 ≤15 %, CPU inactif médian ≥75 %, charge médiane ≤2,5 sur 10 cœurs (durcies après le pilote du 6 novembre, qui avait passé ≤10 %, ≤30 %, ≥50 %, ≤5 avec des tests iOS actifs). Un pic GPU isolé est toléré ; le CPU compte, car un GPU au repos peut coexister avec un CPU saturé. Sans créneau avant l'échéance, il sort avec le code 3 sans rien mesurer. Relevés conservés dans `availability.json`, à côté du rapport. Changer une limite ouvre une nouvelle campagne.

```bash
# Répertoire inédit à chaque campagne. Attend jusqu'à 14 h, puis enchaîne le pilote si le créneau se présente.
DEADLINE_HOURS=14 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/timing-pilot-20261106-nuit node tools/kerr-quiet-gate.js
```

Le pilote terminé porte le statut `pilot-collected`, avec `acceptance=not-evaluated`. Il produit la sensibilité 8/16/32 et les projections de taille ; il ne choisit pas automatiquement le bloc ni ne transforme le pilote en contrôle. Le manifeste de contrôle unique est à figer après examen du pilote. Les essais natifs complets restent distincts.
