# Tracé Kerr et cache au repos après revue Claude

Révision du 17 octobre 2026, après vérification de la [revue fournie](KERR-CACHE-REVIEW-CLAUDE.txt) dans le code. La [roadmap IA et effort](KERR-CACHE-IA.md) fixe l'ordre, les estimations et les décisions de poursuite. L'exécution demandée ensuite est consignée dans le [bilan de diagnostic](../validation/KERR-CACHE-2026-10-17.md).

## 1. Deux objectifs distincts

**Priorité : les gestes à un rayon.** Réduire le coût du tracé non caché et mesurer la latence du premier geste depuis le repos. Cela couvre aussi l'intro et les caméras cinématique et géodésique. Le cache au repos ne résout pas le mouvement continu.

**Deuxième objectif : le repos animé à quatre rayons.** Réutiliser la géométrie en conservant le disque et les étoiles. Son gain sera distingué de celui des gestes. Raccourcir l'image déjà en vol au démarrage d'un geste est un bénéfice possible, à mesurer.

La migration vgpu sort du chantier. Une étude séparée serait rouverte si le coût CPU de préparation/soumission dépasse 2 ms au p95, est attribuable aux passes/bindings et suggère un bénéfice de la bibliothèque. Ce seuil déclenche une étude, pas une conclusion de performance.

## 2. Références

La référence principale reste le candidat local avec les étoiles fines, les filaments renouvelés et le bord irrégulier. Le commit publié `797a916dfda42df994bdc4ce1a87f1c2d216f405` est secondaire : HEAD seul ne contient pas ces améliorations.

| Fichier | SHA-256 vérifié le 17 octobre |
| --- | --- |
| `index.html` | `b11f1b980ccc315fab24ee91de34918a072943b2e4d19d2a172d505ebbd45f28` |
| `shaders/wgsl/scene.wgsl` | `410e51e6e874ed040ecf91a35eace533c9ba3ab260f89ddcb7c3c6d303cc42df` |
| `shaders/glsl/scene.glsl` | `04686e9ce690d9974ebbe77f8be5f87a146e13831b38a887026a4422e1814ee2` |

Dans `artifacts/vgpu-2026-10-16/`, `packed-source/` conserve le candidat ; `final-proof/` et `final-stability/` ses preuves visuelles. `performance-validation-511/` reste une calibration en échec, sans acceptation applicative. Le p95 historique de 34–35 ms sous charge ne prouve pas une limite intrinsèque du M4 ni une latence réelle de geste : la fixture ne déplace pas la caméra.

L'ancien plan est conservé dans `artifacts/kerr-cache-plan-2026-10-17/plan-v1.md`.

## 3. Traitement des remarques

| Remarque | Décision après vérification |
| --- | --- |
| P1 mémoire | Acceptée : rejeter les 32 banques denses et la couverture limitée à quelques phases. Sélectionner les rayons coûteux sur toutes les phases. |
| P2 Auto | Acceptée : coût par régime et politique Auto conçus avant l'intégration. |
| P3 gestes | Acceptée : chantier indépendant et prioritaire. |
| P4 absorption | Acceptée ; compléter la borne avec les sorties anticipées et les arrondis du shader. |
| P5 ciel | Acceptée ; restaurer les valeurs par défaut des lanes masquées avant les dérivées. |
| P6 événements | Acceptée : compter les segments dans la dalle, pas les seuls croisements. |
| P7 jets | Agrégation valide sur un intervalle complet ; préserver le préfixe au pas d'absorption et vérifier les arrondis. |
| P8 fidélité | Acceptée : états discrets exacts et erreur maximale ; tolérance absolue près de zéro. |
| P9 enregistrement | Première variante à tester ; travail supplémentaire non nul. Remplissage en huit images et amortissement sont distincts. |
| P10 clé | Acceptée avec version du layout, sous-rayons normalisés et exclusions testées. Préserver les tests à deux vues Kerr. |
| P11 statistiques | Acceptée : IC par blocs et contrôle préenregistré ; le bootstrap ne corrige pas une machine saturée. |

Deux rectifications : le pipeline Cinéma avec bloom exécute huit passes par vue (scène, accumulation, bright, quatre flous, final), et non cinq. `TraceResult.stats` existe, mais ne contient pas les segments dans la dalle, `nHit` ou la prolongation après absorption ; ces compteurs restent à ajouter.

## 4. Mémoire et choix du cache

À 896×504, huit phases × quatre rayons donnent 14 450 688 rayons. 128 Mio laissent **9,29 octets par rayon**. Des en-têtes de 20–24 octets prendraient déjà 275,625–330,75 Mio avant les événements. Le stockage dense est exclu dans ce budget.

Les décalages du jeu à deux rayons, `(-,-)` et `(+,+)`, sont inclus dans le jeu à quatre. Le rayon central reste distinct. Indexer par décalage effectif et phase Halton, y compris le jitter nul de démarrage. `dither0` est inutilisé dans le tracé Kerr actuel : l'exclure tant que ce contrat est vrai.

| Option | Décision |
| --- | --- |
| B : rayons coûteux sur toutes les phases | Voie principale à échantillonnage inchangé ; adressage clairsemé lui aussi compté en mémoire. |
| A : quatre décalages fixes au repos | Variante optique à arbitrer si B échoue. Comparaison 2× et inspection ; retirer Halton n'est pas une optimisation à qualité identique. |
| C : abandon du cache | Possible si mémoire ou coût insuffisants ; le chantier gestes continue. |

Une phase cachée laisserait des images lentes récurrentes. Mesurer B par phase, la divergence GPU et le coût pondéré des replis. Un dépassement utilise le tracé complet, sans événement tronqué silencieusement.

Le relevé KC2a retient comme candidate une sélection par coût observé avec masque et rangs compacts. À t=0, le modèle complet avec scratch atteint environ 120,18 Mio en Film et 76,12 Mio en vue inclinée, pour seulement 19,84 % et 12,58 % des tentatives de référence couvertes. Ce rapport de tentatives n'est pas un gain GPU. Le budget impose une seule génération résidente ; la construction de la sélection et le pic réel restent à mesurer. Le jitter nul de démarrage est tracé sans cache.

Budget proposé : 128 Mio par vue Kerr éligible en medium, scratch compris ; 256 Mio si deux vues Kerr sont actives. La comparaison normale n'en a qu'une, mais `panelKerrOn` et les tests en autorisent deux. Inclure les anciennes ressources encore en vol lors d'un resize dans le pic mémoire.

`requestDevice()` ne demande pas de limites augmentées. Les défauts documentés sont 128 Mio par binding storage et 256 Mio par buffer, distincts d'un plafond mémoire global. Relever les limites effectives, alignements et nombre de bindings avant de choisir le format. [Référence WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/GPUSupportedLimits).

## 5. Contrat radiatif corrigé

### Absorption et événements

La trajectoire est indépendante du temps, la densité de `diskAt` ne l'est pas. Enregistrer uniquement jusqu'à `Tr < 0.012` à t0 peut perdre des contributions à t1. Un événement correspond à un segment accepté potentiellement émissif dans la dalle, même sans croisement du plan.

Le format doit reconstruire position, `path`, `nearFade`, code de `fade`, `rMin` du préfixe après le segment, statuts et jets. `E` et `Lz` peuvent être recalculés par le même `launchPhoton`. Conserver les protections et pas du chemin `emission=true` ; `emission=false` suit d'autres règles près de la dalle.

Borne indépendante du temps, à certifier avant usage :

- `diskField` est clampé dans [0,1] : `n_min = 0.32×0.65×0.80 = 0.1664`.
- `rim ≥ −0.4` : enveloppe inférieure avec début de fade `9×0.52−0.4 = 4.28`, en gardant le facteur interne `smoothstep(din,din+0.06,R)`.
- Déduire `dens_min` avec `(0.32+0.95×temp)`, puis `tau_min = dens_min×mix(0.50,1.05,clamp(dens_min,0,1))×path/0.028×nearFade`.
- **Mettre `tau_min=0`** si le shader sort tôt : hors disque, `env < 0.001`, `nearFade < 0.02`, ou `dens_min < 0.0002`.
- Propager une borne supérieure de transmission conservatrice jusque dans les arrondis. Arrêter uniquement si l'absorption future est garantie.

Sans preuve numérique, prolonger jusqu'à la terminaison géométrique ou marquer le flux tronqué. À la relecture, si le rayon n'est pas absorbé dans ce préfixe, refaire le tracé complet et remplacer le résultat partiel. Mesurer ce double travail. Le statut et l'anneau d'un rayon absorbé utilisent son préfixe réel, jamais le `rMin` du rayon prolongé.

### Jets

Sur un intervalle de transmission constante, en arithmétique réelle :

`Σ(Tr_k×C×j_i) = Tr_k×C×Σj_i`, avec `C=(0.48,0.68,0.94)` et `j_i=spine_i×along_i×1.7×h_i`.

Mais la référence s'arrête après le pas d'absorption. Ajouter tout l'intervalle suivant compterait des jets jamais visités. Représentation candidate : `J_before` avant chaque événement, `J_step` du pas de cet événement, puis un résidu terminal. Ordre : jets avant, disque, jets du pas avec le nouveau Tr, test d'arrêt. Résidu et intervalles futurs ne sont ajoutés que si le rayon continue.

L'agrégation change les arrondis f32. Tester l'erreur maximale et les absorptions au premier événement, à un événement intermédiaire et au dernier.

### Ciel et fidélité

Stocker D en f32 pour les rayons géométriquement échappés. À chaque image, recalculer l'état radiatif et le seuil `Tr > 0.008` **après** l'atténuation artistique. Une lane sans `recordSky` garde ses valeurs par défaut, dont D=(0,0,1), avant `dpdx`/`dpdy`. Charger D partout changerait les dérivées des voisines.

Relecture et replis rejoignent le même `fs` avant les dérivées uniformes. Tester pôles, coutures, voisins échappés/absorbés, spin élevé et transitions.

À échantillonnage inchangé : états discrets exacts (statuts, événements, `nHit`, masque du ciel), puis par canal en radiance linéaire :

`abs(L_cache−L_ref) ≤ 1e−6 + 1e−5×abs(L_ref)`.

Le terme absolu évite la division par zéro ; il est proposé à figer avant le prototype. Vérifier aussi les directions rechargées. Pas de promesse d'identité bit à bit des couleurs, ni de validation par la seule RMS. Les anciennes tolérances SDR larges ne valident pas ce cache exact ; elles ne seraient réexaminées que pour une variante optique ou une compression distincte, avec référence 2×.

## 6. Enregistrement, validité et clé

Trois pipelines de scène : tracé seul, tracé avec enregistrement, relecture avec repli. Les phases rencontrées au repos remplissent les rayons sélectionnés pendant le rendu. Cela évite une passe dédiée dans la première variante, mais ajoute écritures, registres et éventuelle prolongation géométrique.

Pour B, une sélection fondée sur le coût du préfixe n'est connue qu'après son tracé. Compter le coût d'une observation préalable, du masque, du scan et des offsets, ou démontrer une autre construction bornée. Ne pas compter ce masque comme une donnée gratuite. La sélection reste fixe pendant une génération ; la faire évoluer avec le temps impose une reconstruction explicite.

L'accumulateur visible s'arrête comme la référence ; l'état géométrique peut continuer pour le cache sans ajouter cette lumière à l'image. Huit phases sont rencontrées en huit images seulement en régime stable à quatre rayons. Cela ne prouve ni complétude ni amortissement.

Chaque banque porte une génération ; chaque rayon est absent, complet, tronqué ou débordant. La file GPU garantit l'ordre des écritures, pas leur validité sémantique. Une génération obsolète n'est pas consommée. Garder une image en vol, un adressage sans collisions et des layouts compatibles explicites. Mesurer avant de retenir la variante.

Clé tirée des bits des uniformes envoyés, copiés avant réutilisation du buffer CPU, avec version du layout et exclusions testées :

| Indices f32 actuels | Traitement |
| --- | --- |
| 2, 11, 19 | Temps, gain du ciel, Doppler exclus de la géométrie ; relus à chaque image |
| 20–21 | Phase de jitter exacte, y compris zéro |
| 27 | Jets exclus seulement si J est toujours enregistré |
| 28 | Échelle des étoiles exclue ; conserver la taille de scène 0–1 |
| 29 | Nombre de rayons remplacé par les décalages normalisés ; moyenne et lanes gardent l'organisation de l'image courante |
| 31 | Table Schwarzschild exclue uniquement pour le cache Kerr |
| Autres | Inclus, aucun oubli implicite |

Ajouter hash WGSL, version du format/intégrateur, panneau, génération du device et de la sélection. Invalider si un changement du matériau rend la borne d'opacité périmée. Le rayon central reste distinct des décalages du jeu à quatre.

## 7. Auto conçu avec le cache

La moyenne `renderCostMs` mélange les régimes. Une relecture rapide pourrait déclencher `up-q`/`up-s`, s'invalider puis renchérir les gestes. `autoFrameMs` garde aussi 30 i/s pour `_q < 0.95`.

- Coûts distincts : tracé 1 rayon, tracé 4 rayons, enregistrement, relecture, avec paramètres et ancienneté.
- Aucun `up-q`/`up-s` fondé sur la relecture ; montées gelées pendant le cache. Les baisses de secours restent possibles.
- Garder le coût non caché ; s'il est périmé, éviter une montée spéculative. Toute sonde doit être budgétée.
- Hystérésis de cadence et qualité. Évaluer 60 i/s à q=0,7 seulement si le coût le permet ; presets manuels conservés.

Mesurer la séquence mixte et un essai Auto d'au moins 120 s : qualité, pas, invalidations, coûts par état et premier geste. Distinguer réception d'entrée, soumission, achèvement GPU et présentation observée ; un timestamp CPU n'est pas une mesure directe de latence à l'écran.

## 8. Diagnostics et mesures

KC2a est un diagnostic GPU borné **non chronométré**, possible sans créneau M4 isolé : Film, incliné, rasant, proche, t=0/98,57, une phase × quatre décalages au départ. Étendre aux huit phases et spin élevé avant de retenir B. Compter statuts, tentatives, pas acceptés, segments dans la dalle, `nHit`, événements potentiels/visibles, prolongations, débordements et mémoire. Un GPU fonctionnel reste nécessaire ; les temps de ce job ne prouvent aucun gain.

Le harnais initial couplait temps, caméra et accumulation avec `animated`. KC1a ajoute les dimensions indépendantes et les contrôles de rotation réelle, transitions 1/2/4 et premier geste dans la boucle rAF. Utiliser le [protocole de mesure](../validation/KERR-PERFORMANCE-PROTOCOL.md) pour le pilote calme et les essais d'acceptation.

### Statistiques

Remplacer dans le futur protocole les trois succès A/A successifs par une calibration de précision puis un contrôle préenregistré. Analyser d'abord les données brutes : autocorrélation, sensibilité aux blocs et erreurs de décision conditionnelles. Le p95 des différences appariées n'est pas l'erreur standard de la différence des deux p95.

Bootstrap par blocs de paires AB/BA, graine fixée, longueur justifiée (16 comme point de départ), politique de comparaisons multiples préenregistrée. Les séries sous charge non stationnaire ne suffisent pas à établir un taux universel de faux échecs ou la taille n d'une session calme.

Un pilote A/A dans les conditions visées fixe n, vues, blocs et budget avant les résultats A/B. Un contrôle préenregistré vérifie ensuite la précision. Si elle manque, résultat inconclusif ; ni allongement opportuniste ni sélection des essais verts. Le bootstrap ne corrige pas une machine saturée. Les anciens rapports restent rouges et datés.

Décision par borne supérieure unilatérale à 95 % : rapport des médianes ≤ 1,05 et différence des p95 ≤ +1 ms. Borne supérieure sous la marge : conforme ; borne inférieure au-dessus : régression établie ; sinon inconclusif.

### Expériences de coût

Sur M4 disponible, medium 896×504 et 130 pas : tracé 1 rayon, tracé 4 rayons animé, relecture idéale 4 rayons sans repli, enregistrement, puis cache réel. La relecture idéale indique un potentiel, pas la viabilité du format final. La géométrie correspond exactement à la phase relue.

Timestamps GPU pour le diagnostic ; temps complets sans instrumentation et boucle rAF pour l'acceptation. Horloges identiques entre versions. Séquence mixte 30 s : mouvement 5 s, repos animé 10 s, mouvement 5 s, repos 10 s. Inclure remplissage, p99, pics, mémoire, taux de cache et replis.

## 9. Critères et validation finale

| Critère | Proposition à geler avant les essais |
| --- | --- |
| Mémoire B | ≤ 128 Mio tout compris par vue éligible, sinon non retenu |
| Relecture idéale / tracé 4 rayons | ≤ 0,35 : potentiel suffisant ; > 0,50 : rejeter ; entre les deux : une analyse ciblée |
| Enregistrement / tracé seul | > 1,15 : rejeter cette variante ; être en dessous ne valide pas encore la fluidité de construction |
| Replis de troncature | > 10 % des pixels du disque : alerte de rejet, à examiner avec leur coût GPU pondéré par phase |
| Cache chaud complet | Médiane −25 % et p95 −10 % sur Film et Kerr incliné |
| Amortissement | Gain cumulé positif en ≤ 2 s de caméra stable, remplissage inclus |
| Séquence mixte | Marges 1,05 / +1 ms ; aucune génération périmée ni saccade périodique ; aucun nouveau pic cache > 50 ms |
| Gestes WebGPU | p95 < 16,7 ms dans les conditions définies ; critère global du chantier gestes |
| Parité | `RMSE_après ≤ max(2, RMSE_référence)` ; oracles physiques conservés |

Rejeter le cache ne clôt pas l'objectif de gestes fluides. À échantillonnage inchangé, respecter la section 5 et l'erreur temporelle 24 images ≤ référence × 1,05 contre une référence 2× à viewport CSS constant.

Matrice : Film, incliné, vue signalée, spin 0/0,998, proche/rasant, jets, étoiles 1024/4096, portrait, comparaison normale et deux panneaux Kerr de test ; toutes phases et transitions ; temps 0, 6, 12, 98,57, 600 s. Vérifier pause/reprise, lensing, Doppler, vitesse, exposition, presets/liens, captures, resize/DPR, HDR numérique et perte de device. Physique, Schwarzschild et WebGL2 gardent leurs chemins et contrôles.

Sources ciblées : `traceKerrSky`, `hitKerrDisk`, `diskAt`, `recordSky`, `fs` ; renderer WebGPU, `fillScene`, `panelKerrOn`, `frame`, `autoFrameMs`, `autoQualityDecide` ; fixtures, harness et tests de fluidité. Shaders sources puis `npm run embed`. Tests et génération sous Portly, GPU séquentiel, jobs bornés et validation finale aux mêmes empreintes.

Livrables : diagnostic, décision B/A/C, contrats, mesures, galerie et passation. Aucun commit, push ou déploiement ne découle de cette demande de roadmap.
