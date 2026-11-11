# Kerr — référence, mémoire et préparation des mesures

Travail du 17 octobre 2026 sur `m3-metal-gpu-diag`, HEAD `797a916dfda42df994bdc4ce1a87f1c2d216f405`. Le rendu applicatif n'est pas modifié par cette séquence. Les statuts courants sont dans [ROADMAP](../../ROADMAP.md#sequence-fluidite-apres-revue-claude).

## KC0 — référence reproductible

[Manifeste](../../artifacts/kerr-cache-2026-10-17/reference/manifest.json) et [snapshot](../../artifacts/kerr-cache-2026-10-17/reference/source/index.html) : 316 fichiers conservés, 60 fichiers étrangers identifiés et laissés en place. Le patch local est également conservé. Les quatre fichiers applicatifs correspondent au candidat `packed-source` du 16 octobre ; les preuves visuelles antérieures restent pertinentes pour ce code.

Le commit HEAD seul ne représente pas ce candidat. Hash WGSL : `410e51e6e874ed040ecf91a35eace533c9ba3ab260f89ddcb7c3c6d303cc42df`. Les autres empreintes sont dans le manifeste et le plan. Le snapshot est immuable : sa commande refuse de l'écraser.

## KC2a — résultats du diagnostic

[Synthèse et décision](../../artifacts/kerr-cache-2026-10-17/diagnostic-summary.json), [matrice des phases](../../artifacts/kerr-cache-2026-10-17/diagnostic-phases/report.json), [relevé exhaustif](../../artifacts/kerr-cache-2026-10-17/diagnostic-full/report.json).

- GPU matériel Apple / Metal 3, limites effectives 128 Mio par binding storage et 256 Mio par buffer.
- 90 configurations échantillonnées : cinq vues, deux temps, huit phases et jitter nul de démarrage, quatre décalages ; grille 112×63 prélevant de vrais pixels de la scène 896×504.
- 16 configurations exhaustives : Film et Kerr incliné à t=0, huit phases, tous les pixels de la scène, soit 28 901 376 rayons. Avec la matrice échantillonnée : **31 441 536 rayons** dans la synthèse, sans compter les premiers essais.
- Aucun écart de statut, tentatives ou pas acceptés entre tracé original et tracé instrumenté arrêté normalement. Directions de ciel identiques ; erreur maximale de radiance pré-ciel égale à 0,6411 fois la tolérance mixte du plan. Ce contrôle du traceur compute ne remplace pas la comparaison finale des images.
- Jusqu'à **67 événements potentiels** sur un rayon dans l'échantillon haut spin. Les événements sont bien les segments dans la dalle, pas seulement les croisements du plan.
- La prolongation ignore l'arrêt radiatif et conserve les règles géométriques du chemin émissif. La borne d'opacité exploratoire n'arrête jamais le calcul ; aucun dépassement de l'opacité effectivement évaluée n'a été observé, mais cela ne certifie pas une borne f32 universelle.

Modèle mémoire corrigé v2 : en-tête 32 octets, événement 32 octets, masque de sélection et rang de chaque mot de 32 rayons, plus deux tableaux temporaires u32 par rayon d'une phase à quatre rayons et 64 Kio pour le scan. La synthèse recalcule ce budget depuis les comptes bruts ; elle remplace le scratch provisoire plus petit des rapports de diagnostic.

| Vue, t=0, huit phases exhaustives | Tous les rayons, adressage dense | Sélection après ≥48 tentatives, adressage compact | Rayons sélectionnés | Tentatives de référence couvertes |
| --- | --- | --- | --- | --- |
| Film | ≈680,37 Mio | **≈120,18 Mio** | 11,29 % | 19,84 % |
| Kerr incliné | ≈922,38 Mio | **≈76,12 Mio** | 6,42 % | 12,58 % |

La sélection dépend ici du coût du préfixe observé au moment de l'enregistrement. Son masque doit ensuite rester fixe jusqu'à invalidation. Une sélection fondée sur toute la trajectoire géométrique est plus coûteuse en mémoire ; au seuil 64, elle tient dans le modèle, mais couvre seulement environ 10 % / 8 % des tentatives de référence Film/incliné.

**Décision :** rejet du flux dense ; B reste candidate à l'expérience KC2b, A n'est pas choisie. Un budget mémoire plausible ne prouve pas un bénéfice GPU. Le coût d'une tentative varie, et la divergence des groupes GPU peut empêcher de convertir cette couverture en gain. La cible de gain de 25 % reste exigeante.

Le modèle ne couvre pas deux générations simultanées : KC4 devra réutiliser des pools bornés après la fin des travaux GPU ou démontrer que les anciennes ressources sont libérées avant les nouvelles. Le scratch chiffré permet une phase à la fois. Le jitter nul reste un tracé de démarrage non caché ; il ne doit pas être confondu avec une phase persistante. Construction de la sélection, scan et écriture sont des coûts à inclure : connaître les rayons coûteux n'est pas gratuit.

Les limites de capacité doivent produire un repli explicite dans le prototype. Les estimations des vues rasantes, proches et haut spin restent échantillonnées ; la garantie des allocations et leur pic est une validation du prototype, pas de ce diagnostic.

## KC1a — harnais et statistiques

[Protocole préparé](KERR-PERFORMANCE-PROTOCOL.md), [analyse A/A finale](../../artifacts/kerr-cache-2026-10-17/aa-analysis-inclusive/report.json), [fixtures déterministes](../../artifacts/kerr-cache-2026-10-17/fixture-regimes/report.json), [rAF natif](../../artifacts/kerr-cache-2026-10-17/runtime-regimes/report.json).

Le nouveau test échoue sur le harnais KC0 avec « animated disk must advance with fixed camera », puis passe avec le harnais corrigé sur les deux API. Il vérifie indépendamment le temps du disque, la caméra, l'accumulation et les rayons. La rotation déplace effectivement la caméra. Le test natif utilise de vrais événements pointeur et observe les états 4→1→2→4 ; ses horloges CPU ne sont pas des mesures de latence à l'écran.

L'analyseur conserve les paires, rééchantillonne des blocs et recalcule les deux statistiques. Tests : séries identiques fortement corrélées, ralentissement connu, graine reproductible et garde des entrées. L'analyse historique WebGPU est **inconclusive** pour les blocs 8/16/32. À 16, bornes unilatérales à 95 % : rapport des médianes 0,9778–1,0346 ; différence des p95 −1,71 à +1,79 ms. La borne supérieure dépasse +1 ms. Les anciens rapports ne changent pas de verdict.

Le pilote calme KC1b reste nécessaire pour fixer n et les blocs. Les scénarios natifs complets et l'Auto seront mesurés par séquences, séparément du bootstrap de paires manuelles.

## KC1b — préparation de l'exécutable

Le [rapport de répétition](../../artifacts/kerr-cache-2026-10-17/timing-smoke/report.json) comporte les huit cellules Film/incliné × geste/repos × deux API, avec huit paires chacune et scène 336×189. Les sources A/A sont identiques, le GPU est matériel, la caméra bouge effectivement dans les gestes, et les états envoyés aux deux versions correspondent. Les temps de cette répétition ne sont pas des preuves de performance.

Le test de contrat rejette les différences de pose, temps, rayons, budget d'intégration et accumulation ; il refuse aussi le mode pilote sans confirmation de disponibilité du M4. Le vrai pilote utilisera les paramètres du [protocole](KERR-PERFORMANCE-PROTOCOL.md#executable-du-pilote). Job de répétition : `tmp_25c0420f`, réussi. Le contrôle calme et le choix final de n restent à exécuter.

## Exécution et reprise

Toutes les commandes ci-dessous sont à lancer dans des jobs `portly temp`, suivis de `portly wait` ; GPU séquentiel. Commencer par `portly status`.

```bash
# KC0 a déjà été exécuté : ne pas écraser la référence.
node tools/kerr-cache-reference.js

# Diagnostic ; OUTPUT_DIR distinct pour un nouvel essai.
GPU_ARGS=--use-angle=metal VIEWS=film,inclined,grazing,near,high-spin PHASES=-1,0,1,2,3,4,5,6,7 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/diagnostic-phases node tools/kerr-cache-diagnostic.js
GPU_ARGS=--use-angle=metal GRID_WIDTH=896 GRID_HEIGHT=504 VIEWS=film,inclined TIMES=0 PHASES=0,1,2,3,4,5,6,7 OUTPUT_DIR=artifacts/kerr-cache-2026-10-17/diagnostic-full node tools/kerr-cache-diagnostic.js
node tools/summarize-kerr-cache.js

# Contrôles fonctionnels ; ces commandes n'acceptent pas une performance.
node tools/test-paired-performance-stats.js
REPORT=artifacts/kerr-cache-2026-10-17/aa-analysis-inclusive/report.json node tools/kerr-aa-analysis.js
GPU_ARGS=--use-angle=metal REPORT=artifacts/kerr-cache-2026-10-17/fixture-regimes/report.json node tools/test-fixture-regimes.js
GPU_ARGS=--use-angle=metal REPORT=artifacts/kerr-cache-2026-10-17/runtime-regimes/report.json node tools/test-runtime-regimes.js
```

Jobs de preuve : KC0 `tmp_adbd484b` ; matrice `tmp_93938985` ; exhaustif `tmp_9251f031` ; analyse finale `tmp_2706ce7b` ; contrôle rouge du harnais `tmp_d46a33c0` ; confirmation du harnais `tmp_a523e358` ; rAF natif `tmp_b0d4007a`.

Prochaine étape : pilote calme KC1b suivant le protocole. Aucun gain de fluidité ni cache intégré n'est annoncé. Les travaux applicatifs KG1/KA1/KC2b–KC4 et la validation KV1 restent à faire. Consommation IA par lot non mesurée.

## Audit initial du blocage de reprise

Le créneau M4 calme reste non confirmé sur trois tours consécutifs de l'objectif « vas-y ». Le premier a produit la référence et les diagnostics ; le deuxième a préparé et testé l'exécutable KC1b ; le troisième a revérifié les preuves et l'état des processus. Le contrôle de préparation `tmp_aa451303` est confirmé terminé avec succès par Portly. Aucun pilote calme ni contrôle préenregistré n'est en cours ou disponible dans les artefacts.

La disponibilité du M4 avait été différée par l'utilisateur (« Plus tard ») et la demande d'actualisation n'a pas reçu de nouvelle réponse. Les préparatifs indépendants utiles sont terminés. KG1 dépend du coût mesuré ; KA1 et la poursuite du cache dépendent de cette décision ; KV1 exige leurs preuves. La répétition courte ne permet pas de franchir ces étapes.

L'exécution est bloquée sur cette condition matérielle, sans réduire son périmètre. La reprise demande un créneau calme confirmé, puis le pilote KC1b décrit dans le protocole. Aucun travail applicatif n'est déclaré achevé sur la seule base des outils de mesure.

## Vérification de disponibilité déléguée — 17 octobre, 16 h 03

L'utilisateur a répondu « je ne sais pas, vérifie ». La disponibilité est désormais vérifiée directement, sans attendre une nouvelle confirmation humaine. [Relevé conservé](../../artifacts/kerr-cache-2026-10-17/availability/check-20261017-160357.json), job Portly `tmp_617ea76a`, réussi en 25 secondes ; observation seule, sans rendu ni benchmark.

Les quatre échantillons de 16:03:37 à 16:03:57, heure de Paris, donnent 0 à 0,15 % de CPU libre sur 10 cœurs logiques et 85 à 90 % d'utilisation du GPU Apple. Les observations préalables montrent plusieurs tests et processus Chromium actifs en parallèle. Aucun avertissement thermique n'est enregistré par `pmset` ; cela ne compense pas la contention mesurée.

**Décision :** conditions impropres au pilote KC1b. Aucun pilote de performance lancé, aucun gain accepté. Le blocage courant est la charge concurrente constatée, et non une autorisation manquante. Une nouvelle vérification de charge pourra établir la disponibilité ; elle devra précéder le pilote et son contrôle. Les autres applications et jobs ont été laissés en place.

### Reprise vers 19 h 13 — isoler la page Gargantua

Le tour précédent est classé **progrès** : il a remplacé l'incertitude sur la disponibilité par un relevé matériel conservé. À la reprise, le CPU avait temporairement plus de 50 % de marge, mais le GPU était encore à 86 %. L'inventaire du navigateur a révélé une page publiée de Gargantua animée, plus trois galeries locales d'images statiques.

La page animée a été mise temporairement en pause par son contrôle visible. Le [relevé après pause](../../artifacts/kerr-cache-2026-10-17/availability/check-20261017-191308.json), job Portly `tmp_e9fb3938` réussi en 28 secondes, donne quatre échantillons de 19:12:45 à 19:13:08 : CPU libre 5,98 %, 0,70 %, 0 %, 0,49 % ; GPU 41 %, 80 %, 80 %, 12 %. Le relevé n'attribue pas cette charge à une application particulière ; il montre que la pause de Gargantua ne suffit pas à établir un créneau calme.

L'animation a été rétablie et l'état « Animation en cours » vérifié dans l'interface. Aucun pilote lancé ni processus étranger interrompu. Prochaine action inchangée : vérifier un créneau stable, puis collecter le pilote A/A et figer le contrôle selon le protocole. Les lots applicatifs restent ouverts ; ces observations ne valent pas une amélioration de fluidité.

### Troisième vérification de reprise — 19 h 15

Le tour précédent est classé **progrès** : l'essai avec Gargantua en pause a éliminé cette action comme moyen suffisant de dégager le créneau. La présente vérification confirme le même blocage matériel : CPU libre à 18,99 puis 38,44 % (`top`, deux relevés), GPU à 71 % (`ioreg`), charge moyenne 21,51 / 16,32 / 14,43. `ps` montre notamment un compilateur TypeScript à 284,9 % CPU et Blender à 84,1 % ; ces pourcentages par processus comptent plusieurs cœurs et ne sont pas des parts de la charge GPU. Portly déclare 26 processus gérés en cours. Aucun de ces constats n'attribue précisément la charge GPU à une application.

Le même obstacle a persisté pendant le tour de réponse à « vérifie » puis les deux continuations. Aucun pilote ni contrôle A/A n'existe : le seul rapport `timing-*` reste la répétition fonctionnelle. Les préparatifs indépendants sont achevés ; KG1 exige le coût de référence, KA1 sa décision, KC2b une expérience chronométrique et KV1 leurs preuves. L'objectif complet reste non atteint. L'audit conclut au statut **bloqué**, jusqu'à changement des conditions de charge ; la prochaine action de reprise reste une vérification matérielle suivie du pilote si le créneau est calme.

### Vérification de reprise — 6 novembre, 15 h 12

GPU à 0–2 % sur quelques secondes, mais relevé de 5 min impropre : GPU médian 23 % (p95 94 %), CPU inactif médian 8 %, charge médiane 24 sur 10 cœurs. Charge étrangère : suites de tests Node et tests Rust `ChatGPT-Flame-lab-worktrees/C61`, laissés en place. Relevé dans `artifacts/kerr-cache-2026-10-17/availability/check-20261106-151209.json`.

**Décision :** pilote différé. Contrat et répétition fonctionnelle repassent (`timing-smoke-20261106`, huit cellules, sans verdict de performance). La [porte de charge](KERR-PERFORMANCE-PROTOCOL.md#executable-du-pilote) est confiée au job Portly `tmp_f37265f2`, qui a enchaîné le pilote ci-dessous. Le pilote ne fixe que n et les blocs ; contrôle A/A et A/B restent à faire ensuite.

## Pilote KC1b du 6 novembre : insuffisant

Porte franchie à 18 h 51 après 3 h 32 d'attente, seul passage sur 1 086 relevés : GPU médian 8 %, p95 19 %, CPU inactif 70 %, charge 4,8. Job `tmp_f37265f2`, 511 paires A/A, snapshot KC0, ciel 4096, scène 896×504, deux API. Statut `pilot-collected`, `acceptance=not-evaluated`. Données : `artifacts/kerr-cache-2026-10-17/timing-pilot/`.

**Décision (étape 4 du protocole) : pilote insuffisant.** Pas de manifeste, pas de contrôle A/A, pas d'A/B.

- Enveloppe dépassée : pour la largeur cible de 1 ms sur la différence des p95, WebGL2 film-rest4 projette 2 096–2 587 paires et inclined-rest4 2 859–3 131, au-delà de 2 047, quel que soit le bloc.
- Stationnarité douteuse : médiane par quart de 48,7 puis 42,9 ms en WebGPU film-rest4, pic de 46,1 ms au troisième quart en WebGL2 inclined-rest4.
- Cause probable : tests du simulateur iOS pendant la collecte (`xcodebuild`, `maestro-driver-ios`, `testmanagerd`, `SimMetalHost`) d'après les journaux de charge. La porte contrôle la minute d'avant, pas la suite.

| Cellule | Rayons | A médiane | A p95 | Largeur Δp95 (blocs 8/16/32) | Paires projetées |
| --- | --- | --- | --- | --- | --- |
| WebGL2 film geste | 1 | 12,21 | 13,66 | 0,39 / 0,37 / 0,34 | 511 |
| WebGL2 film repos | 4 | 45,19 | 53,17 | 2,25 / 2,12 / 2,02 | 2 096–2 587 |
| WebGL2 incliné geste | 1 | 11,48 | 12,71 | 0,58 / 0,59 / 0,59 | 511 |
| WebGL2 incliné repos | 4 | 43,52 | 52,81 | 2,41 / 2,36 / 2,47 | 2 859–3 131 |
| WebGPU film geste | 1 | 11,88 | 14,98 | 0,78 / 0,89 / 0,85 | 676–757 |
| WebGPU film repos | 4 | 44,08 | 51,96 | 1,67 / 1,61 / 1,67 | 1 325–1 434 |
| WebGPU incliné geste | 1 | 11,20 | 13,27 | 0,40 / 0,33 / 0,34 | 554–654 |
| WebGPU incliné repos | 4 | 41,33 | 44,75 | 1,03 / 1,10 / 1,13 | 548–653 |

Temps en ms. Lecture utile mais non acceptée : l'autocorrélation des différences appariées est faible dès le décalage 8, le bloc change peu les largeurs, et le rapport des médianes passe partout la cible 0,02 sauf en WebGPU à un rayon. Le p95 à quatre rayons porte la dépendance à la charge. Le coût 4/1 observé est d'environ 3,7, à titre indicatif, sur le snapshot KC0 et sous charge : ce n'est pas la mesure de sortie de KC1b, ni une preuve de fluidité (rendus manuels, pas de boucle rAF).

Nouvelle campagne datée, matrice et analyse inchangées, porte durcie à GPU ≤5 %, p95 ≤15 %, CPU inactif ≥75 %, charge ≤2,5. Ces limites auraient refusé tout l'après-midi. Sortie : `artifacts/kerr-cache-2026-10-17/timing-pilot-20261106-nuit/`.

## Pilote de la nuit du 7 novembre : biais A/A par instance de page

Campagne `timing-pilot-20261106-nuit`, job `tmp_79497139`, porte franchie à 1 h 13 : GPU médian 0 %, p95 1 %, CPU inactif 91 %, charge 1,95. Mêmes matrice et analyse. Séries stables par quart, aucune cellule hors enveloppe, projection maximale 749 paires, autocorrélation des différences négligeable dès le décalage 8.

| Cellule | Rayons | A médiane | A p95 | Rapport médianes, bornes à 5/95 % (bloc 16) |
| --- | --- | --- | --- | --- |
| WebGL2 film geste | 1 | 12,69 | 14,41 | 0,950–0,966 |
| WebGL2 film repos | 4 | 44,75 | 46,75 | 0,995–1,003 |
| WebGL2 incliné geste | 1 | 11,75 | 13,18 | 0,987–1,003 |
| WebGL2 incliné repos | 4 | 42,12 | 44,29 | 0,995–1,001 |
| WebGPU film geste | 1 | 11,55 | 12,87 | 0,991–1,011 |
| WebGPU film repos | 4 | 43,37 | 46,04 | 1,006–1,014 |
| WebGPU incliné geste | 1 | 10,93 | 12,18 | 0,991–1,006 |
| WebGPU incliné repos | 4 | 41,33 | 43,80 | 1,001–1,009 |

Temps en ms. Le rapport 4/1 est d'environ 3,6–3,8, à titre indicatif : snapshot KC0, rendus manuels, un seul tirage de pages.

**Décision : pilote insuffisant ; pas de manifeste, pas de contrôle A/A.** Les versions sont identiques, or trois intervalles sur huit excluent 1. Toutes les cellules sont pourtant « conforming », car ce critère tolère 5 %. Ajouter des paires ne corrigerait pas ce biais.

Diagnostic `tools/kerr-page-replicates.js`, job `tmp_19a5e47c` derrière la même porte : 6 tirages de pages neuves, 2 préparations par tirage, 128 paires. Données : `artifacts/kerr-cache-2026-10-17/page-replicates-20261107/`.

| Cellule | Rapport moyen | Extrêmes | Écart-type entre tirages | Écart-type vu dans un tirage | Intervalles excluant 1 |
| --- | --- | --- | --- | --- | --- |
| WebGL2 film geste | 0,994 | 0,959–1,042 | 2,6 % | 0,66 % | 6 sur 12 |
| WebGPU film repos | 0,999 | 0,989–1,007 | 0,5 % | 0,46 % | 3 sur 12 |

En WebGL2 film geste, le biais change de signe selon le tirage et se conserve entre les deux préparations d'un tirage : il appartient à la paire de pages, pas à la préparation de la vue. Il prend la forme d'un état à deux niveaux lié à l'ordre de rendu (par exemple A en second 12,8 ms, B en second 11,9 ms), absent de certains tirages. Son mécanisme n'est pas identifié. Le bootstrap ne rééchantillonne que dans un tirage : ses intervalles sont trop étroits dès que cet effet existe. Deux cellules seulement ont été étudiées, sur six tirages ; ces écarts-types sont des ordres de grandeur.

Conséquence : une comparaison sur une seule paire de pages ne peut pas trancher sous ±4 % en WebGL2 à un rayon. L'échec du contrôle A/A de 511 paires du 16 octobre pourrait avoir la même cause ; ce point n'est pas vérifié.

## Pilote répliqué v2 du 7 novembre : insuffisant

[Protocole version 2](KERR-PERFORMANCE-PROTOCOL.md#version-2), job `tmp_317a99ff`. La porte s'est ouverte à 21 h 55 après 1 h 22 d'attente (GPU médian 3 %, p95 4 %, CPU inactif 89 %, charge 2,33). 96 tirages A/A, 12 par cellule, en 28 min, soit 17,4 s par tirage. Données : `artifacts/kerr-cache-2026-10-17/replicated-pilot-20261107/`.

| Cellule | Rapport des médianes, bornes 5/95 % | Écart-type entre tirages | Δp95, bornes (ms) | Dérive A |
| --- | --- | --- | --- | --- |
| WebGL2 film geste | 1,004 (0,991–1,017) | 2,6 % | −0,65 à +0,06 | +2,0 % |
| WebGL2 film repos | 0,999 (0,997–1,001) | 0,5 % | −0,41 à −0,01 | −0,1 % |
| WebGL2 incliné geste | 0,995 (0,975–1,015) | 3,9 % | −0,42 à +0,22 | +0,7 % |
| WebGL2 incliné repos | 1,002 (0,998–1,005) | 0,7 % | −0,01 à +0,34 | 0,0 % |
| WebGPU film geste | 0,997 (0,991–1,004) | 1,2 % | −0,01 à +0,45 | −0,1 % |
| WebGPU film repos | 1,004 (1,001–1,007) | 0,6 % | −0,18 à +0,49 | +0,1 % |
| WebGPU incliné geste | 0,995 (0,988–1,003) | 1,4 % | −0,19 à +0,09 | +0,3 % |
| WebGPU incliné repos | 1,000 (0,996–1,004) | 0,8 % | −0,20 à +0,31 | 0,0 % |

| Critère préenregistré | Résultat |
| --- | --- |
| Calibration A/A | Passe : 2 intervalles sur 16 excluent la valeur nulle (limite 3) |
| Dérive | Passe : au plus 2,0 % (limite 5 %) |
| Projection | Échoue : WebGL2 incliné geste demande environ 64 tirages, hors de l'enveloppe 16–48 |
| Charge navigateur fermé | Échoue : GPU à 82–97 % à chacun des 96 relevés, CPU inactif médian 91 % |

**Décision : pilote insuffisant ; pas de manifeste, pas de contrôle A/A, pas d'A/B.**

- La méthode entre tirages corrige le défaut visé. À l'intérieur d'un tirage, le bootstrap exclut 1 dans 28 tirages sur 96 (29 %, pour 10 % attendus) ; entre tirages, 2 intervalles sur 16 seulement.
- La précision bloque. En WebGL2 à un rayon, l'écart-type entre paires de pages vaut 2,6 % en film et 3,9 % en incliné. Avec la majoration de 25 %, k=48 donne une largeur de 0,024 pour une cible de 0,02 ; sans majoration, 0,019.
- Le relevé GPU entre tirages n'est pas fiable. Aucun processus étranger ne dépasse 20 % de CPU. Trois essais isolés, dont un tirage à taille réelle, retombent à 0–4 % dans la seconde qui suit la fermeture, et une répétition à 22 h 25 lit 0–3 %. Une charge GPU étrangère à faible CPU, par exemple une machine virtuelle, n'est pas exclue. La cause n'est pas identifiée, donc ce critère ne peut ni valider ni invalider les tirages en l'état.
- Toutes les cellules sont « conforming », avec une borne supérieure d'au plus 1,017. Ce n'est pas une acceptation, puisque le pilote ne l'autorise pas.

**Cause du relevé GPU, trouvée le 8 novembre.** Mesuré processus par processus (`tools/gpu-usage.js`, temps GPU cumulé des clients AGX dans `ioreg`), le simulateur iOS `SimMetalHost` (pid 94321, lancé depuis six jours) occupait 75 % du GPU sur 5 s, pour un CPU presque nul. C'est la même famille de processus que pendant le pilote du 6 novembre. Le critère de charge avait donc raison : les 96 tirages ont très probablement partagé le GPU, et leurs écarts-types, dont les 3,9 % en WebGL2 incliné geste, ne servent pas à planifier. La [version 3](KERR-PERFORMANCE-PROTOCOL.md#version-3) mesure cette charge pendant chaque tirage.

## Pilote v3 du 8 novembre : insuffisant, machine partagée

[Protocole version 3](KERR-PERFORMANCE-PROTOCOL.md#version-3), job `tmp_cfdc61b9`. La porte s'est ouverte à 13 h 57 après 3 h 36 d'attente (GPU 3 %, CPU inactif 90 %). La campagne s'est arrêtée au 14e tirage, à 14 h 17, avec 11 tirages perturbés pour 10 autorisés. Seuls 3 tirages sont propres. Aucune analyse de performance, aucun manifeste. Données : `artifacts/kerr-cache-2026-10-17/v3-pilot-20261108/`.

- **Réglages de macOS.** La page Mise à jour de logiciels (`SoftwareUpdateSettingsExtension`, pid 94771) était ouverte. Elle prend 4–5 % du GPU en continu, à la limite de 5 %. Pendant les tirages à quatre rayons, son temps GPU mesuré monte à 17–28 %, contre 5–8 % pendant les gestes. Le temps cumulé semble donc s'allonger quand notre rendu occupe le GPU : un petit client permanent paraît plus gros sous charge. C'est une hypothèse, non vérifiée.
- **Simulateur iOS.** `SimMetalHost` est revenu vers 14 h 03, à 70–80 % du GPU. Les vérifications d'avant tirage ont alors attendu 14 minutes, jusqu'à l'arrêt.
- Les règles ont fonctionné comme prévu : chaque perturbation est attribuée, rien n'est sélectionné d'après les temps mesurés.

**Décision : pilote insuffisant.** Le protocole n'est pas en cause. Une nouvelle campagne v3 datée suppose une machine sans Réglages ni simulateur iOS actifs. Ne pas changer la limite de 5 % après avoir vu ce résultat.

## Deuxième pilote v3 du 8 novembre : insuffisant, Réglages toujours actif

Même protocole, job `tmp_aa2d69f6`. La porte s'est ouverte à 16 h 25 (GPU 3 %, CPU inactif 90 %, charge 1,7). La campagne s'est arrêtée au 15e tirage, à 16 h 30, avec 11 tirages perturbés pour 10 autorisés. Seuls 4 tirages sont propres. Aucune analyse de performance, aucun manifeste. Données : `artifacts/kerr-cache-2026-10-17/v3-pilot-20261108b/`.

- **Le simulateur s'est tu.** L'appareil `SEQUIOU_Qualification_20261001` est encore démarré, mais `SimMetalHost` n'apparaît plus dans les tirages.
- **Réglages tourne encore.** La fenêtre est fermée, mais le processus System Settings et son extension `SoftwareUpdateSettingsExtension` (pid 94771) sont toujours là. Avant les tirages, l'extension prend 4,5–4,7 % du GPU, juste sous la limite. C'est le seul client étranger de toute la campagne.
- **Le temps attribué dépend de notre cellule.** Pendant les quatre tirages WebGL2 à quatre rayons, l'extension est créditée de 27–28 % du GPU. Pendant les autres cellules, elle est créditée de 4–7 %. Le même motif apparaissait dans le premier pilote. Une extension sans fenêtre ne change pas de travail selon la cellule mesurée : il est probable que le temps GPU cumulé d'un petit client s'allonge quand notre rendu sature le GPU. L'hypothèse est maintenant reproduite, sans être démontrée.

| Cellule | Tirages | GPU étranger attribué | Propres |
|---|---:|---|---:|
| webgl2 / *-rest4 | 4 | 27,1–28,4 % | 0 |
| webgl2 / *-gesture | 4 | 5,9–6,6 % | 0 |
| webgpu / *-gesture | 4 | 3,6–5,6 % | 2 |
| webgpu / *-rest4 | 3 | 4,1–5,1 % | 2 |

**Décision : pilote insuffisant.** Ni la limite ni la règle de propreté ne changent après ce résultat. Tant qu'un client GPU étranger reste actif, même petit, la mesure par processus le gonfle sous notre charge. La prochaine campagne v3 suppose donc qu'aucun client étranger ne tourne : Réglages quitté (pas seulement sa fenêtre fermée) et simulateur iOS arrêté. Une règle qui corrige cet effet serait une version 4, à décider avant toute nouvelle mesure.

## Troisième pilote v3 du 8 novembre : insuffisant, même motif avec un autre processus

Même protocole, job `tmp_d2d19a85`. La porte s'est ouverte à 22 h 36 (GPU 3 %, CPU inactif 91 %, charge 1,7). La campagne s'est arrêtée au 18e tirage, à 22 h 42, avec 11 tirages perturbés pour 10 autorisés. Sept tirages sont propres. Aucune analyse de performance, aucun manifeste. Données : `artifacts/kerr-cache-2026-10-17/v3-pilot-20261108c/`.

- Réglages, son extension et l'appareil simulé étaient encore présents, mais aucun n'a utilisé le GPU pendant la campagne.
- Le seul client étranger est `DTServiceHub` de Xcode (pid 22309, lancé par launchd à 16 h 08, sans Xcode ni Instruments ouverts). Avant les tirages, il prend 3,4–5,0 % du GPU.
- Pendant les tirages, il est crédité de 26,5–28,7 % sur les quatre tirages WebGL2 à quatre rayons, de 5,9–7,6 % sur les gestes WebGL2, et de 5,0–5,1 % sur WebGPU. Ce sont les mêmes valeurs, cellule par cellule, que pour l'extension de Réglages au deuxième pilote.

**Constat.** Deux processus sans rapport entre eux, chacun presque inactif, reçoivent le même temps GPU selon la cellule que nous mesurons. Ce temps vient donc de notre charge, et non d'eux. Pendant un tirage, la mesure par processus ne distingue pas un perturbateur d'un petit client ralenti par notre rendu. La règle de propreté v3 n'est atteignable que si aucun client GPU étranger ne reste actif. Sur cette machine partagée, ce n'est pas réaliste.

**Décision : pilote insuffisant.** La v3 reste telle quelle. Corriger la règle serait une version 4, à décider avant toute nouvelle mesure.

## Pilote v4 du 9 novembre : insuffisant, CPU étranger

[Protocole version 4](KERR-PERFORMANCE-PROTOCOL.md#version-4), job `tmp_9edbbdf9`. La porte a attendu 6 h 32 (machine saturée l'après-midi : compilation Rust, Node, Chrome de test, CPU inactif à 0 %), puis s'est ouverte à 22 h 16 (GPU 4 %, CPU inactif 87 %, charge 2,2). La campagne s'est arrêtée au 79e tirage, à 22 h 58, avec 11 tirages perturbés pour 10 autorisés. 68 tirages sont propres. Aucune analyse de performance, aucun manifeste. Données : `artifacts/kerr-cache-2026-10-17/v4-pilot-20261109/`.

- **Les fenêtres GPU fonctionnent.** Avant et après chaque tirage, le GPU étranger vaut 5,1 % en médiane et 5,3 % au 9e décile, surtout Safari (environ 5 %). Aucun tirage n'est perturbé par le GPU.
- **Les onze tirages perturbés le sont par le CPU étranger**, à 155–280 % pour une limite de 150 % (médiane de la campagne 75 %, 9e décile 164 %). Processus en tête : `mediaanalysisd` et `textunderstandingd` (analyses de fond de macOS, 40–85 %), Piano Lab (20–40 %), une machine virtuelle, `aned` et `calaccessd` par moments.
- Aucun de ces tirages ne vient des travaux de cette session : le dernier, le commit `661d857`, date de 20 h 24.

**Décision : pilote insuffisant.** La limite de CPU, reprise de la v3, ne change pas après ce résultat. La règle GPU de la v4 a fait ce qu'on attendait d'elle. Une limite de CPU différente serait une version 5, à décider avant toute nouvelle mesure.

## Relance v4 du 10 novembre : interrompue à la porte

Job `tmp_bde894df`, lancé à 10 h 31 avec Piano Lab et le simulateur iOS encore actifs, à la demande de l'utilisateur. La porte a attendu 28 minutes sans s'ouvrir (120 relevés, dernier à 10 h 59). Portly a redémarré vers 11 h 08, sous une charge moyenne de 134, et le job a disparu avec lui. Aucun tirage n'a été mesuré : ce n'est ni un pilote insuffisant ni un résultat. Relevés de charge : `artifacts/kerr-cache-2026-10-17/v4-pilot-20261110/availability.json`. La campagne est relancée à l'identique dans un nouveau dossier.

## Seconde relance v4 du 10 novembre : aucun créneau calme en 14 heures

Job `tmp_29edb614`, même commande, lancé à 11 h 09. La porte a attendu ses 14 heures et s'est fermée le 11 novembre à 1 h 09 avec `no-quiet-window` (code 3). Aucun tirage n'a été mesuré : comme pour la relance précédente, ce n'est ni un pilote insuffisant ni un résultat.

Relevés : 3 741 échantillons, soit 3 712 fenêtres glissantes de 30. Aucune ne tient le seuil d'inactivité du processeur (médiane ≥ 75 %) ni celui de charge (médiane ≤ 2,5). Le GPU étranger tient sa médiane (≤ 5 %) sur 691 fenêtres et son 95e centile (≤ 15 %) sur 341.

| Heure (CET) | Processeur inactif, médiane | Charge, médiane | GPU étranger, médiane |
| --- | --- | --- | --- |
| 11 h à 19 h | 0 à 10 % | 13 à 86 | 14 à 81 % |
| 20 h à 22 h | 24 à 33 % | 8,7 à 11 | 29 à 59 % |
| 23 h | 57 % | 4,9 | 5 % |
| 0 h à 1 h | 62 % | 4,1 à 4,2 | 4 % |

Meilleure fenêtre, à 0 h 56 : 63,3 % d'inactivité, charge 4,3, GPU étranger 4 % en médiane et 5 % au 95e centile. Après 23 h, le GPU n'est donc plus l'obstacle ; il manque environ 12 points d'inactivité du processeur.

Charge restante relevée à 1 h 09, hors de ce projet et non arrêtée : un processus `vitest` du projet Water2D-Linux à environ 190 % d'un cœur depuis 13 h 43, Portly à 45 %, Piano Lab à 31 %, Synth Rust Lab à 11 %. La machine a dix cœurs logiques : ce seul `vitest` pèse environ 19 points d'inactivité. C'est un relevé ponctuel, pas une attribution mesurée sur les 14 heures.

Les seuils de la porte ne sont pas modifiés. La suite relève de la décision D1 du [plan d'amélioration](../roadmap/AMELIORATION-2026-11.md) ; rien n'est relancé. Relevés : `artifacts/kerr-cache-2026-10-17/v4-pilot-20261110b/availability.json`.

**Décision D1 du 11 novembre : KC1b est mis en pause.** Bilan des tentatives : un pilote v2, trois v3 et un v4 arrêtés sur la charge d'autres applications, puis deux relances v4 sans tirage. Aucun manifeste figé, aucun contrôle lancé, aucun gain ni coût validé par cette campagne. Les fichiers d'outils ne sont plus figés.
