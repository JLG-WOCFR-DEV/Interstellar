# Fluidité Gargantua — roadmap IA après revue Claude

Préparée le 17 octobre 2026. Le [plan technique révisé](KERR-CACHE-PLAN.md) intègre la [revue originale](KERR-CACHE-REVIEW-CLAUDE.txt), avec vérification dans les sources. Les statuts courants sont dans [ROADMAP](../../ROADMAP.md#sequence-fluidite-apres-revue-claude). L'exécution a été engagée ensuite sur demande ; [preuves et reprise](../validation/KERR-CACHE-2026-10-17.md).

## Décision et périmètre

La priorité est la fluidité pendant les gestes. Le cache géométrique est une piste distincte pour le repos animé ; il doit prouver son intérêt avant son intégration. L'Auto sera conçu pour conserver les gains sans augmenter le coût du prochain geste. La migration vgpu est retirée de cette séquence.

Le point de départ est le candidat local avec les étoiles affinées, les filaments et le bord de disque améliorés. Préserver ce rendu, les modes Physique et Schwarzschild, WebGL2 et les fonctionnalités acquises. Une réduction silencieuse des pixels, des pas ou des rayons ne prouve pas une optimisation à qualité constante.

Les remarques changent substantiellement l'ordre : diagnostic mémoire avant le prototype, mesures des vrais gestes et du repos à quatre rayons, Auto avant l'intégration, cache limité aux rayons coûteux sur toutes les phases. Le plan complète aussi les propositions sur l'absorption, les jets, les dérivées du ciel, la validité des banques et l'incertitude statistique.

<a id="effort-estime"></a>

## Effort estimé

`k = 1 000 tokens`. Estimations couvrant reprise ciblée, conception, implémentation, une correction normale, vérification et passation. Ce ne sont ni des consommations mesurées, ni un plafond automatique, ni un engagement de résultat. L'attente du M4 et les durées de calcul sont distinctes de l'effort IA. Travail séquentiel avec l'agent courant, tests GPU séparés.

| Ordre | Lot | Livrable | Effort IA | Tokens estimés | Dépendances |
| --- | --- | --- | --- | --- | --- |
| 1 | [KC0](#kc0) | Référence locale, manifeste et périmètre | S | 2–3k | — |
| 2 | [KC2a](#kc2a) | Histogrammes d'événements et faisabilité mémoire | M/L | 6–10k | KC0 |
| 3 | [KC1a](#kc1a) | Protocole statistique et fixtures indépendantes | M | 6–9k | KC0 |
| 4 | [KC1b](#kc1b) | Calibration calme et coût réel 1/4 rayons | M | 4–7k | KC1a, créneau M4 |
| 5 | [KG1](#kg1) | Optimisation du tracé pendant les gestes | L | 10–18k | KC1b |
| 6 | [KA1](#ka1) | Auto fondé sur le coût par régime | M/L | 6–10k | KC1b, décision KG1 |
| 7 | [KC2b](#kc2b) | Expérience de coût et décision sur le cache | L | 8–14k | KC2a, KC1b, contrat KA1 |
| 8 | [KC3](#kc3) | Prototype fidèle sur les rayons sélectionnés | XL | 12–20k | Décision favorable KC2b |
| 9 | [KC4](#kc4) | Intégration des ressources, invalidations et Auto | L | 8–14k | KC3, KA1 |
| 10 | [KV1](#kv1) | Validation, galerie, rapports et passation | M | 6–10k | Décisions des lots précédents |

| Ensemble | Lots | Tokens estimés |
| --- | --- | --- |
| Diagnostic et protocole | KC0, KC2a, KC1a, KC1b | 18–29k |
| Gestes et Auto | KG1, KA1 | 16–28k |
| Cache conditionnel | KC2b, KC3, KC4 | 28–48k |
| Validation finale | KV1 | 6–10k |
| **Total nominal, si tout est poursuivi** | **10 lots** | **68–115k** |

**Enveloppe initiale avec 30 % de réserve : 89–150k tokens**, arrondie vers le haut. KG1 dépend du goulot mesuré et KC3 reste de la recherche algorithmique. L'abandon précoce du cache évite les lots restants ; aucune économie précise n'est garantie avant la décision. Le tableau conserve l'estimation établie avant l'exécution ; le point de contrôle suivant la révise.

**Révision du suivi d'effort au début de la préparation KC1b :** le compteur de l'objectif « vas-y » indique déjà **190 530 tokens**, sans ventilation par lot. L'enveloppe initiale est dépassée et ne doit plus servir de prévision du coût total. Source : lecture `get_goal`, conservée dans le [point de contrôle](../../artifacts/kerr-cache-2026-10-17/usage-checkpoint.json). Le reliquat arithmétique des anciennes estimations est 54–93k pour sept lots, mais il n'est pas une prévision fiable au vu de cet écart. La réestimation opérationnelle conserve un effort L/XL dominant, avec une décision sur 28–48k initialement affectés au cache ; un nouveau chiffrage global dépend du pilote KC1b et de l'arbitrage de cette piste. Le prochain travail borné est le pilote puis son contrôle ; aucun plafond automatique n'est ajouté.

La variante A, quatre décalages fixes sans rotation Halton au repos, est hors total : **+6–10k** pour son étude visuelle et temporelle, puis réestimation de l'implémentation si retenue. Elle change l'échantillonnage et demande une décision explicite ; ce n'est pas un repli automatique de B.

## Lots et preuves de sortie

<a id="kc0"></a>

### KC0 — Figer le bon point de départ

Identifier branche, HEAD, modifications locales et fichiers étrangers au chantier. Capturer les sources du candidat, les paramètres des vues et les empreintes ; distinguer le commit publié du candidat non commité. Reprendre les preuves existantes sans refaire leurs rendus.

**Sortie :** manifeste permettant de reconstruire exactement A et B, références reliées aux hashes et liste des critères encore rouges. Ne pas réinitialiser le travail local. Lectures : index, références du plan et état Git ; pas de relecture de tout l'historique.

<a id="kc2a"></a>

### KC2a — Écarter rapidement un cache irréalisable

Ajouter une instrumentation de diagnostic distincte du chemin de livraison : pas acceptés dans la dalle, événements, `nHit`, statuts, prolongation après absorption et débordements. Commencer par les quatre vues et deux temps du plan, une phase et quatre décalages. Étendre aux huit phases et au haut spin avant une décision favorable.

Chiffrer en octets les en-têtes, événements, adressage clairsemé, sélection, scratch et ressources encore en vol. B sélectionne les rayons coûteux dans toutes les phases ; ni flux dense à 32 banques, ni cache de quelques phases seulement. Vérifier les limites effectives du device.

**Sortie :** histogrammes et représentation candidate ≤128 Mio par vue Kerr, ou décision argumentée d'arrêter B. Le budget est doublé pour les tests à deux panneaux Kerr. Les volumes d'A peuvent être estimés ici sans choisir son changement de rendu. Ce diagnostic fonctionnel GPU peut précéder un créneau calme ; ses durées ne servent pas de preuve de fluidité.

<a id="kc1a"></a>

### KC1a — Rendre les comparaisons interprétables

Analyser les données A/A existantes hors GPU : stationnarité, autocorrélation et sensibilité aux blocs. Préparer le bootstrap apparié par blocs et la décision sur intervalles de confiance ; conserver les marges +5 % médiane et +1 ms p95. Les données historiques sous charge n'établissent pas la précision d'une session calme.

Séparer temps du disque, mouvement réel de caméra, accumulation et nombre de rayons dans le harnais. Ajouter les scénarios repos animé à quatre rayons, rotation à un rayon, transitions 1/2/4, premier geste et boucle rAF. Distinguer les différentes horloges de latence.

**Sortie :** fixtures déterministes, analyse A/A, protocole versionné avec pilote puis contrôle unique, graine et règle de sélection de n. Pas d'allongement des séries jusqu'à obtenir un résultat vert. Le plan de comparaisons multiples est fixé avant A/B. Lectures : harnais, benchmark et rapports bruts ciblés.

<a id="kc1b"></a>

### KC1b — Mesurer les régimes réellement utilisés

**En pause depuis le 11 novembre 2026** (décision D1 du [plan d'amélioration](AMELIORATION-2026-11.md)). Du 7 au 10 novembre, cinq pilotes se sont arrêtés sur la charge d'autres applications et deux relances n'ont fait aucun tirage ; aucun manifeste n'a été figé et aucun contrôle n'a tourné. La reprise demande une machine calme et repart d'un nouveau pilote sous le [protocole v4](../validation/KERR-PERFORMANCE-PROTOCOL.md#version-4). KG1, KA1 et KC2b attendent cette reprise. [Preuves](../validation/KERR-CACHE-2026-10-17.md).

Sur un M4 disponible, lancer le pilote A/A, fixer n et les paramètres statistiques, puis exécuter le contrôle prévu. Mesurer la référence à un et quatre rayons, pixels et pas identiques, puis les vrais gestes et leur démarrage depuis le repos. Séparer préparation CPU, GPU et durée complète.

**Sortie :** précision suffisante ou résultat explicitement inconclusif ; coût 4/1, référence des gestes et goulot prioritaire pour KG1. Si le contrôle échoue, conserver les données et la cause possible ; ne pas interpréter A/B comme une validation. Les autres applications ne sont pas arrêtées sans demande de l'utilisateur.

<a id="kg1"></a>

### KG1 — Accélérer le tracé à un rayon

Choisir une hypothèse à partir de KC1b : calculs invariants, coût du transfert de disque, opérations répétées ou branchements mesurés du tracé. Ne pas réécrire l'intégrateur ni modifier sa précision sans diagnostic. Deux candidats ciblés au maximum dans l'estimation ; réestimer si le goulot exige une autre architecture.

Conserver la définition des rayons, les pixels, les pas, les images secondaires et la finesse des étoiles. Porter les modifications algorithmiques communes dans GLSL et WGSL. Une optimisation propre à WebGPU garde le chemin WebGL2 et ses contrôles.

**Sortie :** coût avant/après sur une vraie rotation et les modes de caméra continus, fidélité et stabilité passantes. La cible globale demeure p95 WebGPU <16,7 ms. Un gain partiel peut être conservé et documenté, mais ce critère reste ouvert tant qu'il n'est pas atteint. En l'absence de gain, conserver la référence et l'analyse ; poursuivre la décision Auto/cache sans présenter le problème des gestes comme résolu.

<a id="ka1"></a>

### KA1 — Empêcher l'Auto de consommer le gain

Concevoir puis implémenter des estimateurs distincts pour tracé 1 rayon, tracé 4 rayons, enregistrement et relecture. Utiliser le coût non caché pour la qualité ; empêcher les montées spéculatives et conserver les baisses de secours. Définir ancienneté, coût des sondes et hystérésis.

Réexaminer le plafond à 30 i/s lorsque q<0,95 ; autoriser une cadence supérieure seulement avec un coût compatible. Les futurs événements du cache sont définis ici ; ils seront branchés au renderer dans KC4. Les tests de politique utilisent des coûts contrôlés avant le test réel.

**Sortie :** contrat Auto stable, absence d'oscillation de qualité sur les scénarios contrôlés et conservation des presets manuels. L'essai réel de 120 s et les transitions avec le cache appartiennent à KC4/KV1. Ce lot reste utile si le cache est abandonné, avec les seuls régimes disponibles.

<a id="kc2b"></a>

### KC2b — Prouver un potentiel avant l'intégration

Construire une expérience bornée, hors chemin de livraison : tracé 4 rayons, relecture idéale sans repli de la même géométrie et tracé avec enregistrement. Respecter la phase relue ; ne pas confondre une représentation expérimentale partielle avec la mémoire du produit final. Mesurer aussi le rapport 4/1 et le coût complet sans instrumentation.

**Sortie :** décision B ou C avec mémoire, fidélité minimale et rapports. Potentiel suffisant si relecture/tracé ≤0,35 ; rejet si >0,50 ; une analyse ciblée entre les deux. Rejeter la variante d'enregistrement si son ratio dépasse 1,15. Ces seuils ne remplacent pas l'amortissement et les pics de la séquence réelle. Définir le format, l'adressage et les cas de repli avant KC3.

Si B échoue, terminer la piste cache par une décision documentée. Proposer A uniquement comme étude optique distincte ; continuer gestes et Auto. Ne pas engager KC3/KC4 par inertie.

<a id="kc3"></a>

### KC3 — Préserver les invariants dans un cache sélectif

Implémenter le flux d'événements et la sélection sur toutes les phases. Certifier la borne d'opacité avec les sorties anticipées et les arrondis, ou conserver une prolongation/repli exact. Préserver les jets jusqu'au pas réellement visité, le `rMin` de préfixe, les directions f32 et les lanes masquées du ciel. Un cache incomplet ne devient jamais valide simplement parce que la passe GPU est terminée.

Comparer séparément états discrets et erreur maximale de radiance, selon le contrat du plan. Inclure absorptions variables avec le temps, rayons rasants, images secondaires et mélanges de rayons cachés/non cachés. Mesurer le coût pondéré des replis par phase.

**Sortie :** format fidèle, limites mémoire respectées, données complètes/tronquées/débordantes explicites et repli vérifié. Réestimer dès qu'une compression ou un autre échantillonnage serait nécessaire ; ces changements sortent de la variante exacte prévue.

<a id="kc4"></a>

### KC4 — Intégrer sans créer de saccades

Brancher les trois pipelines au renderer et à KA1. Construire la clé à partir des bits d'uniformes et des versions, normaliser les décalages pour partager le sous-ensemble à deux rayons, gérer générations, invalidations, ressources en vol et perte de device.

Mesurer remplissage, séquence mixte de 30 s, Auto 120 s, démarrage du geste, p99/pics et pic mémoire. Le remplissage en huit phases ne vaut pas preuve d'amortissement : compter le coût cumulé jusqu'au bénéfice positif.

**Sortie :** amortissement ≤2 s, gain chaud et marges de la séquence mixte du plan, aucun cache périmé ni pic nouveau >50 ms. Budget mémoire respecté en comparaison et pendant le resize. En cas de régression, désactiver le candidat et documenter la décision ; conserver les améliorations indépendantes acceptées.

<a id="kv1"></a>

### KV1 — Livrer des preuves au même code

Exécuter les contrôles exigés par les changements retenus, sur les deux API, puis la matrice complète du plan : physique, comparaison, paramètres, captures, perte de device, images et stabilité temporelle. Une inspection visuelle groupée, une correction groupée puis une confirmation ; une correction du code invalide les mesures affectées et exige leur reprise.

Produire galerie avant/après, rapports de fidélité et de fluidité avec empreintes, décision par lot et passation. Comparer à la référence locale KC0, en distinguant les gains des gestes, de l'Auto et du cache. Les essais partiels servent au diagnostic ; la validation finale utilise un candidat unique.

**Sortie :** conclusions conformes, régressions ou résultats inconclusifs explicitement séparés. Un abandon de cache clôt sa faisabilité, pas l'objectif général. Les échecs historiques restent datés ; une nouvelle preuve ne les réécrit pas. La livraison prévue ici est locale et mesurée ; commit/push/publication suivent leur propre demande.

## Organisation pratique et reprise

Les identifiants du premier plan sont affinés : KC1 devient KC1a/KC1b ; KC2 devient KC2a/KC2b ; les gestes et l'Auto deviennent KG1/KA1 ; la validation finale devient KV1. Les anciens budgets ne s'ajoutent pas aux nouveaux.

Ordre de travail : KC0 → KC2a → KC1a ; KC1b attend le créneau calme demandé précédemment. Aucun gain ne peut être annoncé avant les mesures. Après KC1b, priorité à KG1 puis KA1 ; la poursuite du cache dépend de KC2b. Les statuts et la prochaine action restent dans l'index.

Tous les tests, générations et expériences s'exécutent en jobs Portly bornés, GPU séquentiel. Commencer par `portly status`, réutiliser le serveur sain, puis utiliser `portly temp` et `portly wait` selon [AGENTS](../../AGENTS.md). Appliquer [EXECUTION-IA](EXECUTION-IA.md) : lectures ciblées, résultats compacts et preuves persistées. Après deux essais sans progrès, revenir au cas minimal ; réestimer plutôt que multiplier les variantes.

Prompt de reprise, pour une future demande d'exécution :

```text
Reprends la roadmap KERR-CACHE-IA.md, en commençant par KC0 puis KC2a.
Lis ROADMAP.md, le lot actif et les contrats utiles de KERR-CACHE-PLAN.md.
Préserve le candidat local et les fichiers étrangers ; fige les empreintes.
Exécute les jobs via Portly, sans tests GPU concurrents.
KC2a produit un diagnostic de mémoire, sans conclusion chronométrique.
Ne passe pas au prototype complet avant la décision de faisabilité et KC2b.
Mets à jour le statut, les preuves, les limites et la prochaine action.
```
