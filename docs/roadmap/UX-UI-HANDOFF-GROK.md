# Handoff Grok — qualité UX/UI de Gargantua

Date : 12 septembre 2026. Document d'exécution préparé à la demande de l'utilisateur après l'audit Impeccable. **La rédaction de ce handoff ne lance pas les corrections applicatives.**

Les statuts courants des lots U0–U8 sont tenus uniquement dans [ROADMAP.md](../../ROADMAP.md#sequence-uxui-issue-de-laudit-du-12-septembre-2026). Cette fiche décrit les contrats, les étapes, les preuves attendues et les points de décision. Les références aux lignes correspondent à l'audit ; rechercher les symboles après chaque modification.

## 1. Mission et résultat attendu

Faire de Gargantua une expérience contemplative soignée, agréable à explorer, compréhensible et fiable. La priorité donnée par l'utilisateur est **la qualité UX/UI, sans interface générique ni décoration gratuite**.

Le visiteur doit pouvoir :

1. Voir le trou noir et comprendre comment manipuler la scène.
2. Trouver une vue intéressante, régler sa luminosité et revenir facilement à un état connu.
3. Comprendre une différence physique en observant l'image.
4. Conserver ou partager une vue sans que l'application restitue silencieusement un autre état.

La scène reste le point focal. Les réglages servent cette expérience. Les pistes « Vues, Caméra, Lumière, Comprendre » sont une **proposition issue de l'audit**, à confronter au parcours existant pendant U4 ; elles ne constituent pas une maquette approuvée ni une obligation de quatre onglets.

Le candidat local **UX1** sera prêt quand U1–U6 et U8 auront leurs preuves. U7 est optionnel et ne conditionne UX1 que si ses changements sont inclus dans le candidat. UX1 est un nom de jalon de travail : ne pas renommer automatiquement la version `1.1.0`, créer un tag ou publier une release.

## 2. Reprise technique exacte

### État observé lors de la rédaction

| Élément | Valeur / conséquence |
|---|---|
| Dossier | `/Volumes/Dev/Code/Interstellar` |
| Branche locale | `m3-metal-gpu-diag`, suivant `origin/m3-metal-gpu-diag` |
| HEAD | `822019b5bce1236bd6be7490946328a8e7251603` |
| Sujet du commit | `docs: drop vgpu after the Node disk trial and classify the Metal GPU misses` |
| Travail local | Dépendances, harnais, documentation et preuves d'audit non commités à cette observation |
| Application auditée | `index.html` et shaders inchangés par l'audit |
| SHA-256 index audité | `5de919f73aa4fe02e8d449b45b3277c21f4aa6145c5967d5597b6235ac41c986` |
| Version applicative | `RENDER_VER = 'v1.1.0'` |
| Runtime publié | HTML/CSS/JS autonome + `stars.js`, pas de framework, pas de bundler obligatoire |
| Développement | Playwright `1.63.0`, Chromium `153.0.8010.12` installé lors de l'audit |
| Expérience isolée | `vgpu 0.4.1`, hors du moteur de production |
| Machine de preuve | Apple M4, ANGLE Metal en Chromium ; Metal 3 pour la sonde Node |

Ces valeurs sont une photographie. Relever l'état réel au démarrage ; ne pas supposer que la branche, les fichiers ou les exécutables sont toujours identiques. Le commit HEAD seul **ne contient pas** les changements non commités de l'audit.

### Travail local à préserver

- `package.json` et nouveau `package-lock.json` : Playwright déclaré et verrouillé.
- `experiments/x0-vgpu/package.json`, son verrouillage et `probe.js` : mise à jour 0.4.1, navigateur portable, version de sonde dynamique.
- `tools/browser-harness.js`, `tools/test-gpu-disk.js`, `tools/test-gpu-physics.js`, `tools/test-gpu-metal-cases.js` : Chromium géré par Playwright par défaut, surcharge `CHROMIUM_PATH` conservée.
- `README.md`, `AGENTS.md`, `.impeccable/critique/`, `docs/audits/2026-09-12/`, puis les documents de cette passation.

Ne pas faire de reset, nettoyage de fichiers non suivis ou restauration globale. Une reprise distante doit recevoir ces fichiers dans un commit ou un transfert explicite : un lien vers cette roadmap ne transfère pas le travail local. Un worktree créé depuis HEAD seul ne contiendrait pas les mises à jour ; choisir un mécanisme qui conserve effectivement cet état avant d'y travailler.

### Ordre de lecture

1. [AGENTS.md](../../AGENTS.md), état Git et section active de [ROADMAP.md](../../ROADMAP.md).
2. Cette fiche, sections 1–5, puis uniquement le lot à exécuter.
3. [Bilan de l'audit](../audits/2026-09-12/BILAN.md) et [résumé de validation](../audits/2026-09-12/validation-summary.json).
4. [CONTEXTE](CONTEXTE.md) pour les conventions physiques et la carte du code.
5. Fonctions et tests nommés dans le lot ; ouvrir les rapports A/B seulement pour leur preuve détaillée.

Ne pas relire les shaders embarqués et les sources équivalentes, `stars.js`, tous les JSON historiques et toutes les fiches M/K/R/C à chaque session.

## 3. Faits acquis et limites à conserver

| Preuve | Résultat de l'audit | Ce que cela ne prouve pas |
|---|---|---|
| `check`, `lint`, 15 suites CPU | Passants | Absence de bugs d'interface ou de rendu |
| Six scènes WebGL2 + sortie du tour | Passantes sur Chromium / Apple M4 | Beauté de toutes les images et toutes les résolutions |
| `test:v1` | Pause, clavier, export, pannes/reprise, ressources et tactile synthétique passants | Focus visuellement perceptible partout ; téléphone réel |
| Sonde Node vgpu 0.4.1 | Cinq cas passent sur Metal ; erreur max ≈ 1,8543×10⁻⁵ | Migration de production justifiée ou validation de la page WebGPU |
| `npm outdated` racine/X0 | Vides au contrôle | Versions futures toujours à jour |
| `npm audit` racine/X0 | Zéro vulnérabilité connue signalée | Audit de sécurité complet de l'application |
| `test:v1-render` | **Incomplet** : enveloppe commune V1 + images interrompue à 600 s | Ni réussite globale ni régression démontrée par ce seul timeout |
| Détecteur Impeccable | `[]` en **mode dégradé** | Absence de défaut : parseurs/contraste avancé non évalués |
| Compilation GLSL externe | `glslangValidator` absent | Une compilation externe effectuée ; Chromium compile ses shaders dans les tests exécutés |

Les scores 26/40 (design) et 11/20 (technique) sont des appréciations indépendantes documentées. Ne pas viser une hausse artificielle de score comme critère de livraison.

Le diagnostic M3 historique conserve deux écarts Metal : quasi-critique à 80 pas, et événement au dernier pas. Lire [M3](../validation/M3.md) seulement si la reproduction les implique. Ils ne sont ni causés ni résolus par la mise à jour des dépendances. X0 reste abandonné comme architecture ; X1/X2/X4 restent différés et X3 dépend d'un environnement HDR adapté.

## 4. Carte des problèmes et des lots

| Problème de l'audit | Lot propriétaire | Preuve / entrée de code |
|---|---|---|
| Masque noir rectiligne, cause inconnue | U1 | [Capture A](../audits/2026-09-12/a-initial.png), `createGL2Renderer`, `frame`, resize/accumulation |
| BUG-01 : `metric=kerr` contredit `kerr=0` | U2.a | `viewUrl`, `applyUrlPhysics`, `tools/view-link.js` |
| BUG-03 : borne de caméra fondée sur l'URL initiale | U2.b | `clampOrbitDist`, `_qs`, `setCameraMode`, `applyUrlCamera` |
| BUG-02 : curseurs qualité différents des valeurs effectives | U2.c | `applySettings`, `wireMenu`, `_q`, `_steps`, `toCustom` |
| BUG-04 : champ de secours visible malgré `hidden` | U3 | `#linkRow`, règle `#menu .row`, `showLinkFallback` |
| BUG-05 : contour du focus hors viewport | U3 | `canvas`, `:focus-visible`, `overflow:hidden` |
| BUG-08 : aide initiale à 2,61:1 sur noir | U3 | `#ui`, disparition à 8 s, aide clavier |
| Options trop denses, aide enfouie | U4 | HTML/CSS de `#menu`, `wireMenu`, `setMenuOpen` |
| BUG-06 : note/Options/Kerr superposés sur mobile | U5 | `#guideNote`, `#menu`, disposition de comparaison |
| BUG-07 : gauche/droite dans une pile haut/bas | U5 | `syncGuideNote`, `compareLayout` |
| Découverte scientifique difficile | U6 | `VIEW_PRESETS`, `applyGuideLesson`, guides et texte existants |
| Coût en pause et variations Auto à mesurer | U7 | `frame`, `historyWeight`, `resetAccum`, boucle Auto |
| Preuves finales, distribution et reprise fiables | U8 | harnais, packaging, notes et manifeste |

Les huit bugs de l'audit n'ont pas été corrigés. BUG-03 est confirmé par exécution isolée des fonctions de production ; sa reproduction de bout en bout dans le navigateur reste à écrire. Le masque noir est un constat visuel distinct dont l'explication n'est pas établie.

## 5. Séquencement et garde-fous

```text
U0 — reprise et preuves conservées
 ├─ U1 — diagnostic de rendu borné, puis résolution/requalification étayée
 ├─ U2 — état, URLs, caméra, qualité
 └─ U3 — accès clavier, masquage, contraste
       ↓
U4 — hiérarchie des réglages, sur U2/U3 stables et diagnostic U1 documenté
       ↓
U5 — panneaux et comparaison mobile
       ↓
U6 — découverte et explications contextuelles
       ↓
U8 — validation finale et candidat UX1

U7 — optimisation optionnelle après U1, avant U8 si incluse
```

Commencer par U0 et une courte passe U1. Si U1 nécessite une enquête plus longue, avancer U2/U3 sans mélanger leurs modifications aux shaders. La fin de U1 reste une condition de validation visuelle d'UX1 : « non reproduit » sans état comparable ne suffit pas. Ce graphe exprime des dépendances ; il ne demande pas le lancement d'agents parallèles. Un seul travail GPU/benchmark à la fois.

Conserver les contraintes suivantes :

- WebGL2/SDR est le périmètre stable. Maintenir WebGPU et documenter sa couverture réelle.
- Ne pas introduire de framework, bundler ou bibliothèque UI pour résoudre ces lots.
- Modifier un shader dans `shaders/`, puis l'embarquer avec `npm run embed`. Ne pas corriger seulement sa copie dans `index.html`.
- Préserver les unités, les signes, la géométrie Kerr, les oracles et les seuils acquis.
- Ne pas confondre style Cinéma, format 2,39:1 et caméra Tour cinématique.
- Aucun gain GPU, taux de réussite utilisateur ou résultat WCAG ne doit être annoncé sans mesure correspondante.
- La demande actuelle autorise la documentation. Cette fiche sert d'ordre de travail seulement lorsque Grok reçoit une demande d'exécution. Publication, fusion `main`, tag ou force push ne sont pas implicites.

<a id="u0"></a>

## U0 — reprendre un état testable et conserver les preuves

**Effort indicatif : S. Dépendances : aucune. Livrable : fiche de départ avec branche, SHA, diff local et commandes adaptées au poste.**

1. Relever `git status --short --branch`, HEAD et les changements hérités. Vérifier le manifeste racine, son verrouillage et celui de X0.
2. Contrôler que les preuves d'audit existent. Conserver l'audit du 12 septembre en lecture historique ; créer un nouveau dossier pour les lots, par exemple `docs/validation/ux/U0/`.
3. Vérifier les instructions Portly et les outils disponibles. Installer avec `npm ci` seulement si nécessaire. Pas d'ancienne variable `NODE_PATH` obligatoire ni de chemin `/usr/bin/chromium` imposé sur ce Mac.
4. Relever les versions réelles Node/Playwright/Chromium et l'adaptateur du navigateur de test. Les scripts natifs X0 avaient été bloqués par la politique npm, mais le binaire disponible a fonctionné ; ne pas élargir cette politique sans nécessité démontrée.
5. Distinguer la source applicative et le harnais. Les rapports précédents ont un SHA HEAD et `dirty:true`, plus les hashes applicatifs ; ne pas les attribuer à un nouveau candidat uniquement parce que HEAD est identique.

**Acceptation :** Grok peut nommer les modifications reçues, lancer un contrôle ciblé et retrouver les captures. Le dossier de travail conserve l'audit et les mises à jour npm. Une simple lecture ne déclenche pas toute la batterie GPU.

<a id="u1"></a>

## U1 — isoler le masque noir et terminer la preuve des images

**Effort indicatif : M, à réestimer si shader impliqué. Dépendance : U0. Livrables : état reproductible, diagnostic causal ou requalification démontrée, images avant/après et protocole exécutable.**

### U1.a — rendre le constat comparable

1. Lire les conditions de [A](../audits/2026-09-12/assessment-a.md). Les captures A à 1280×720 montrent le masque ; [le PNG V1](../audits/2026-09-12/render-reference.png) à 640×360 montre un disque complet. **Ce ne sont pas des paires avant/après à état identique.**
2. Construire une fixture explicite : URL, réglages stockés, métrique/spin, pose, exposition, style, format cinéma, guides, comparaison, temps, pause, API, viewport, DPR, échelle/pas effectifs et Auto actif ou non.
3. Dans un contexte neuf, commencer par WebGL2/SDR, vue simple, qualité fixe medium à 1280×720. Capturer un screenshot du navigateur et le PNG exporté par l'application pour le même état. Puis contrôler 640×360. Reprendre les réglages A autant que les preuves le permettent ; marquer ce qui manque au lieu de l'inventer.
4. Si la qualité fixe ne reproduit rien, réintroduire Auto et un redimensionnement. Changer un seul facteur par essai. Ne pas balayer toutes les options en une grille exhaustive.
5. Consigner erreurs, dimensions des textures/canvas, sampleCount et transitions de rendu. Comparer export interne et screenshot aide à distinguer rendu, post-traitement et composition navigateur ; cela n'attribue pas à lui seul la cause.

### U1.b — corriger seulement la cause démontrée

- Hypothèse liée à l'état/preset : corriger dans U2 et rejouer la fixture U1.
- Hypothèse resize/accumulation/post-traitement : réduire la séquence au minimum, puis vérifier les vues simples et doubles.
- Hypothèse shader : utiliser l'oracle concerné, les sources GLSL/WGSL et les contrôles de parité. Ne pas peindre une correction visuelle par-dessus un défaut de calcul.
- Hypothèse propre à l'environnement/capture : documenter le navigateur, l'adaptateur et le contrôle sur le navigateur cible. Un autre screenshot réussi n'est pas une preuve suffisante.

### U1.c — rendre le contrôle long exploitable

Le script `tools/test-v1-render.js` impose actuellement sept vues, deux résolutions, une répétition et un portrait. Il remplace la liste de vues provenant de `F.options` : **ne pas supposer que `VIEW=...` filtre ce script aujourd'hui**.

Si nécessaire, ajouter un filtrage explicite validé, un résultat partiel par cas et une écriture finale en cas d'échec. Garder les sept vues par défaut, les seuils et les répétitions. Les assertions multi-résolutions actuelles sont RMSE <12 et fraction chaude <0,06 ; répétition RMSE ≤0,1 et écart maximal ≤1 (RGB 8 bits). Aucun allègement silencieux pour éviter le timeout.

Faire tourner le contrôle d'images dans un job séparé de `test:v1`, avec une limite adaptée aux durées mesurées et une trace du cas en cours. Réutiliser le même candidat et fermer proprement le navigateur. Un résultat partiel peut débloquer le diagnostic ; il ne remplace pas la matrice complète avant U8.

**Acceptation :** cause corrigée et fixture passante, ou requalification étayée excluant le défaut du périmètre annoncé ; images inspectées sur les dimensions pertinentes, pas d'artefact rectiligne inexpliqué dans ce périmètre. Le contrôle global d'images a un statut final explicite. En cas d'échec persistant, U1 reste ouvert et UX1 n'est pas annoncé validé visuellement.

<a id="u2"></a>

## U2 — aligner état courant, commandes et vues partagées

**Effort indicatif : M, trois sous-lots séparables. Dépendance : U0. Fichiers : `index.html`, `tools/view-link.js`, tests URL/caméra/qualité.**

### U2.a — contrat d'URL et compatibilité, BUG-01

1. Reproduire : arrivée par `?metric=kerr`, sélection Schwarzschild, copier le lien puis l'ouvrir dans un contexte neuf et recharger l'onglet initial. Ajouter le trajet inverse.
2. Définir la clé canonique d'émission et la priorité en lecture quand `metric` et `kerr` coexistent. Conserver la lecture des anciens liens et supprimer/normaliser l'alias contradictoire à l'émission. Exercer les fonctions embarquées, pas uniquement le helper Node.
3. Tester l'interaction entre defaults, stockage local, `preset`, paramètres explicites et `snap=1`. Une URL explicite doit gagner sur des réglages locaux contradictoires dans le périmètre du contrat.
4. Documenter les champs réellement partagés. Le lien actuel ne sérialise pas toutes les intensités d'effets photographiques ; ne pas promettre une identité pixel à pixel universelle. Préserver au minimum le contrat existant et signaler toute extension nécessaire avant de changer son format.

**Acceptation :** quatre cas `metric/kerr` contradictoires ou cohérents, liens historiques `kerr+yaw`, presets pair/tour et capture figée sont couverts ; le modèle choisi survit au rechargement et au contexte neuf ; pas de perte d'exposition.

### U2.b — caméra actuelle et bornes, BUG-03

1. Transformer la reproduction isolée dans [state-bugs.json](../audits/2026-09-12/state-bugs.json) en scénario navigateur : URL Géodésique, passage Orbitale, zoom proche, recentrage.
2. Séparer la restauration initiale de la contrainte appliquée pendant l'usage. `_qs` reste une photographie de l'arrivée, pas l'autorité de chaque frame.
3. Contrôler les transitions Orbitale/Libre/Géodésique/Tour, les métriques et la comparaison. Garder leurs bornes propres ; ne pas imposer arbitrairement 4 Rs à toutes les caméras.

**Acceptation :** Orbitale Schwarzschild respecte sa borne 4 Rs, Orbitale Kerr sa borne actuelle 2,55 Rs ; les autres modes conservent leurs contrats. Aucun saut de pose non prévu en quittant le tour ou en recentrant. Les bornes ne dépendent plus d'un mode obsolète dans l'URL.

### U2.c — qualité effective et passage à Perso, BUG-02

1. Distinguer valeurs du preset, valeurs effectives Auto et valeurs personnalisées conservées. Écrire ce contrat avant de modifier le menu.
2. En preset fixe, exposer les valeurs appliquées. En Auto, présenter un état compréhensible et éviter de déplacer sans cesse un contrôle sous la main de l'utilisateur.
3. Lorsqu'un ajustement manuel déclenche Perso, initialiser l'autre valeur depuis l'état effectif selon le contrat retenu. Modifier les pas ne doit pas faire sauter la résolution à une ancienne valeur cachée, et inversement.
4. Ajouter des sorties numériques utiles aux curseurs, en réutilisant le modèle Exposition. Ne pas annoncer 260 pas Auto si le passage manuel est borné à 220 sans expliquer/traiter cette différence.

**Acceptation :** low affiche 0,45/80, medium 0,70/130 ; high/ultra/extreme et Auto sont cohérents ; clavier et pointeur produisent le même passage à Perso ; retour à un preset connu et persistance sont prévisibles. Aucune oscillation/resize supplémentaire causée par le simple rafraîchissement des labels.

**Tests U2 :** étendre `test-view-link.js`, `test-view-link-app.js`, `test-quality-profiles.js`, `test-quality-auto.js` ou un test navigateur ciblé selon le comportement ; conserver `test-temporal.js` et les cas de comparaison concernés. Le script d'audit qui affiche les défauts reste une preuve historique ; il ne doit pas devenir l'oracle attendu après correction.

<a id="u3"></a>

## U3 — éliminer les défauts d'accès et les états fantômes

**Effort indicatif : S/M. Dépendance : U0. Fichiers : CSS/HTML de `index.html`, `showLinkFallback`, `setMenuOpen`, aide.**

1. **BUG-04 :** garantir que `#linkRow[hidden]` ne s'affiche pas et ne reçoit pas le focus. Provoquer ensuite un refus de presse-papiers dans un contexte de test : le champ devient visible, contient le lien et permet sa copie manuelle. La correction de masquage ne doit pas casser le secours.
2. **BUG-05 :** dessiner le focus du canvas dans ses limites visibles. Vérifier à la première tabulation, avec flèches, puis O et Escape. Garder l'isolation des raccourcis dans les champs et selects.
3. **BUG-08 :** rendre l'instruction lisible sur un fond contrôlé et proposer une aide durable. Une scène mobile qui affiche « molette » comme seule explication de zoom n'est pas suffisante. Employer des instructions adaptées au pointeur quand possible.
4. Conserver la préférence de mouvement réduit, la pause JS et l'absence d'introduction forcée. Ne pas remplacer ce comportement par une simple suppression CSS des transitions.
5. Fournir au canvas une description concise de l'état et des commandes ; ne pas émettre une annonce live à chaque frame. Rendre les deux modèles compréhensibles aux technologies d'assistance lorsque la comparaison est active.

**Acceptation :** focus perceptible à 1280×720 et petit écran ; champ caché absent du parcours Tab ; secours fonctionnel ; texte normal essentiel à au moins 4,5:1 sur son fond prévu ; aide accessible après huit secondes ; O/Escape restaurent un focus cohérent. Une vérification géométrique de focus doit être complétée par une capture ou une inspection visuelle.

**Tests :** compléter les scénarios utiles de `test:v1`/`test-s1-compare`. Pas de snapshots massifs du CSS ni de tests qui se contentent de recopier une règle de style. Vérifier des résultats perceptibles et des comportements.

<a id="u4"></a>

## U4 — concevoir des réglages qui servent l'exploration

**Effort indicatif : M. Dépendances : U2/U3 stabilisés, diagnostic initial U1 documenté. Livrables : brief de la surface, menu restructuré, preuves des parcours.**

### Direction de conception

- Modes Impeccable : scène **Experience**, commandes **Operate**, explications **Read**.
- Garder l'identité de la scène et l'interface en périphérie. Le manque de PRODUCT.md/DESIGN.md est un manque de contexte formalisé, pas une raison de repartir sur un template.
- Utiliser Impeccable dans l'environnement de Grok ; lire le SKILL.md installé et suivre sa collecte de contexte. Pour une refonte nécessitant un brief humain selon cette version du skill, regrouper les décisions réellement ouvertes. Ne pas présenter les propositions de cette fiche comme des choix déjà confirmés.
- Avant les edits UI, charger la référence de qualité du skill. Le détecteur précédent était dégradé ; ne pas prendre son `[]` pour une référence « propre ».

### Architecture proposée, à ajuster avec le parcours

| Intention | Accessible immédiatement | Secondaire / Avancé |
|---|---|---|
| Trouver une vue | Quelques vues nommées par leur effet, Vue Gargantua, recentrage | Caméras spécialisées et réglages d'orbite |
| Ajuster l'image | Exposition avec valeur, style expliqué | Bloom détaillé, reflets, aberration/grain, résolution du ciel |
| Explorer la physique | Comparaison et entrée Comprendre | Paramètres qui demandent une explication préalable |
| Garder le résultat | Capture PNG et Copier le lien, retours lisibles | Limites SDR/HDR et contrat de partage consultables |
| Adapter la qualité | Auto, presets lisibles | Échelle, pas et état Perso |

1. Inventorier chaque contrôle existant et son nouvel emplacement. Conserver les fonctions : la divulgation progressive ne doit pas supprimer discrètement jets, faisceaux, HDR ou caméras.
2. Réduire les actions concurrentes au premier niveau. Préférer des groupes repliables ou une organisation simple ; ne pas imposer de cartes, de carrousel ou de navigation supplémentaire sans gain démontré.
3. Faire une hiérarchie typographique lisible. La serif peut rester une signature ; décider séparément de la police des réglages. Les valeurs et l'aide ne doivent pas rester à 10 px par imitation de l'ancien menu.
4. Extraire quelques tokens de couleur, surfaces, focus, espacement et typo. Préserver la palette ; ne pas ajouter de dégradés décoratifs, halos d'interface ou effets de verre répétés.
5. Donner des retours courts : vue appliquée, qualité personnalisée, lien copié/à copier, capture impossible. Le résultat métier prime sur les détails internes du moteur.
6. Adapter le focus d'ouverture au nouvel ordre. Les tests existants attendent parfois `oCam` : modifier cette attente seulement si le contrat de navigation change délibérément, pas pour masquer un échec.

**Acceptation :** trois parcours réalisables sans ouvrir Avancé : retrouver une vue, régler l'exposition, conserver le résultat. Tous les anciens réglages restent accessibles et nommés. Pas de texte coupé à 200 %, pas de contrôle essentiel masqué, pas d'explication obligatoire à l'arrivée. Captures desktop/mobile de la même version ; une passe de correction groupée puis une confirmation, sans boucle de finition indéfinie.

**Observation utilisateur proposée :** cinq essais courts sur « retrouver une vue, la rendre moins lumineuse, la partager ». Relever erreurs et hésitations. Ces essais nécessitent des personnes : s'ils ne sont pas faits, indiquer « non réalisé », sans inventer un taux de réussite.

<a id="u5"></a>

## U5 — comparaison et panneaux réellement utilisables sur mobile

**Effort indicatif : M. Dépendance : U4. Fichiers : `#menu`, `#guideNote`, `compareLayout`, `syncGuideNote`, événements d'ouverture/fermeture.**

1. **BUG-06 :** fixer un contrat de coexistence Options/Explication. Solution possible : un panneau principal actif à la fois et une note résumée rétractable. Éviter qu'un second panneau recouvre les contrôles du premier.
2. Donner à l'explication un bouton de fermeture et un retour du focus à son déclencheur. Distinguer « masquer le texte » et « masquer les repères » si leurs états deviennent indépendants.
3. En comparaison, garder chaque modèle consultable. Un panneau développé peut occuper une zone dédiée ; dans l'état d'observation, aucune note opaque ne doit cacher la région centrale d'un modèle.
4. **BUG-07 :** préférer les noms Schwarzschild/Kerr aux directions ; si des directions restent utiles, les dériver de la disposition courante. Appliquer la cohérence aux légendes d'export.
5. Tester les rotations portrait/paysage, l'augmentation de texte, le défilement du panneau et les safe areas mobiles. Les gestes sur le panneau ne doivent pas déplacer la caméra située dessous.

**Matrice minimale :** 1280×720, 390×844, 320×640, paysage étroit 844×390 ; DPR 1/2 ; contexte tactile séparé du simple redimensionnement desktop.

**Acceptation :** aucun chevauchement bloquant entre commandes ; aucune légende gauche/droite erronée en pile ; fermeture explicite ; contenu atteignable sans débordement horizontal ; cible tactile essentielle de 44 px dans le contexte tactile ; pinch et annulation de geste préservés. Le contrôle d'intersection doit couvrir Options + Repères, pas seulement Options + labels de comparaison comme certains anciens tests.

**Tests :** étendre `test-s1-compare.js`, `test-horizon-overlay.js`, contrôles de capture concernés. Documenter ce qui reste non vérifié sur appareil physique/Safari mobile.

<a id="u6"></a>

## U6 — comprendre l'image en la manipulant

**Effort indicatif : M. Dépendance : U5. Fichiers : presets, `applyGuideLesson`, notes, description accessible et aide.**

Construire trois petites explorations avec le contenu déjà disponible :

| Exploration | Manipulation / preuve visuelle | Message à préserver |
|---|---|---|
| Pourquoi le disque apparaît-il au-dessus ? | Vue permettant de voir les images déviées du même disque | Il ne s'agit pas de plusieurs disques physiques |
| Pourquoi un côté est-il plus lumineux ? | Une même pose, Doppler activé/désactivé | Mouvement de la matière et décalage gravitationnel influencent l'image |
| Que change la rotation ? | Comparaison spin nul puis rotation, contexte partagé | Horizons, ISCO, orbites des photons et ombre sont des notions distinctes |

1. Pour chaque exploration : une question, une manipulation, une explication courte et un retour à la vue précédente.
2. Réutiliser les presets ; inventorier les champs modifiés pour éviter de changer subrepticement exposition, effets ou caméra sans restitution.
3. Prévoir une sortie claire. Décider ce qui est conservé si le visiteur modifie lui-même la vue pendant une exploration, et tester ce contrat.
4. Distinguer clairement apparence Cinéma, couleur thermique du style Physique et température réellement mesurée. Ne pas ajouter de précision scientifique non soutenue par les contrats existants.
5. Renommer les formulations inutiles en anglais quand un français simple existe. Conserver les termes scientifiques nécessaires avec une explication proche.

**Acceptation :** chaque exploration produit la modification prévue et permet de revenir ; aucun écran d'onboarding obligatoire ; aucune note ne bloque la contemplation ; valeurs comparées et texte concordent ; capture et lien restent accessibles. Si le périmètre partagé est élargi, formaliser la compatibilité dans U2.a avant de le déclarer livré.

<a id="u7"></a>

## U7 — améliorer la fluidité et la consommation si les mesures le justifient

**Effort indicatif : M/L selon résultat. Dépendances : U1 clos, état U2 stable. Lot optionnel.**

1. Mesurer séparément : première image, interaction, repos après convergence, pause, reprise, onglet masqué et affichage des panneaux. Identifier le GPU et la qualité réellement appliquée.
2. Le code maintient une boucle en pause. Ne pas en déduire directement un gain batterie : mesurer le coût et l'utilité de l'accumulation avant d'implémenter un arrêt.
3. Si un rendu à la demande est retenu, définir toutes les invalidations : caméra, réglage, resize/DPR, ciel, comparaison, guides/capture, reprise et erreur GPU. La touche Capture doit fonctionner sur une image convergée en pause.
4. Contrôler la stabilité Auto sans lier ses statistiques aux frames supprimées en pause. Ne pas augmenter la qualité lors d'un temps GPU non mesuré.
5. Comparer avant/après avec les mêmes états, effets, dimensions et échantillons. Ne pas revendiquer des FPS gagnés en diminuant simplement les pas ou la résolution.

**Acceptation si modifié :** réduction de coût mesurée, sans perte de finesse ni gel au prochain geste, capture ou resize ; reprise temporelle continue ; images/reproductibilité préservées. Sinon, terminer l'étude par « non retenu » avec les mesures et garder la simplicité du moteur.

<a id="u8"></a>

## U8 — valider et remettre un candidat local exploitable

**Effort indicatif : M. Dépendances : critères U1–U6 acquis ; U7 seulement si ses changements sont inclus.**

1. Identifier le candidat exact : branche/SHA, diff résiduel, hashes applicatifs et du harnais. Séparer les modifications héritées, les correctifs et les nouvelles preuves.
2. Exécuter une fois la matrice finale correspondant aux fichiers modifiés. Les tests d'une ancienne version ne couvrent pas une nouvelle hiérarchie ou un nouveau comportement.
3. Compléter le contrôle multi-résolutions. Un timeout est « incomplet », jamais « passé » ; conserver le cas où il s'est arrêté. Un problème U1 encore inexpliqué dans le périmètre candidat interdit une validation visuelle globale.
4. Vérifier depuis une distribution autonome propre : HTML, étoiles, liens relatifs, presets, clipboard/secours, PNG, reload et paramètres partagés, sans `node_modules` ni dépendance à un cache de développement.
5. Attention : `test-s2-package.js` cible aujourd'hui J3 et `1.1.0`, avec un dossier de sortie fixe. Ne pas le présenter comme un test UX1 générique. Si une version change ultérieurement, adapter ensemble packaging, manifeste, assertions et notes ; ne pas retirer les assertions de version.
6. Réaliser une revue visuelle groupée desktop/mobile, corriger les défauts trouvés en un lot, confirmer une fois. Compléter l'audit clavier/contraste ; publier le résultat du détecteur avec son mode normal ou dégradé.
7. Écrire une note de livraison qui dit quels bugs sont clos, quels parcours sont vérifiés et quelles plateformes restent non couvertes. Conserver des images avant/après comparables.
8. Commit/push seulement si l'exécution reçue les autorise, sans inclure des changements étrangers. La préparation locale n'autorise pas une fusion, un tag ou un déploiement.

**Critère de fin UX1 :** pas de bug P1 ouvert dans le périmètre annoncé ; contrat de partage correct ; qualité et contrôles synchronisés ; focus/aide perceptibles ; Options et explications utilisables aux dimensions retenues ; preuve visuelle complète ; distribution autonome testée ; limites explicites. Les P2 différés doivent avoir une justification et ne pas invalider un de ces critères.

<a id="commandes"></a>

## 6. Commandes et matrice de validation

### Environnement courant

Lire [AGENTS.md](../../AGENTS.md) et utiliser Portly. Les anciens exports Linux de la passation historique ne sont pas le setup requis sur le Mac de l'audit. Laisser Playwright trouver son Chromium par défaut ; définir `CHROMIUM_PATH` uniquement pour un exécutable explicitement choisi. Ne pas injecter les anciens `GPU_ARGS` sans hypothèse précise.

Les commandes npm/Node ci-dessous sont les **commandes de travail**, à exécuter dans un job Portly. Les exemples de nom de lot et de fichier de résultat doivent être adaptés au lot actif. Créer le dossier de preuve avant toute redirection shell.

```bash
# Inventaire préalable : ne pas arrêter de serveur étranger.
portly status
git status --short --branch
git log -1 --format='%H %s'

# Seulement si les dépendances ne sont pas déjà installées au verrouillage.
setup_job="$(portly temp 'npm ci && npx playwright install chromium' --name gargantua-ux-setup --path /Volumes/Dev/Code/Interstellar --timeout 15m)"
portly wait "$setup_job"

# Prévisualisation temporaire : vérifier le port avant de créer ce job.
portly port 4187 --json
preview_job="$(portly temp 'python3 -m http.server 4187 --bind 127.0.0.1' --name gargantua-ux-preview --path /Volumes/Dev/Code/Interstellar --port 4187 --timeout 30m)"
# Inspecter http://127.0.0.1:4187/ ; noter l'identifiant pour le nettoyage.
portly stop "$preview_job"

# Exemple de contrôle ciblé ; adapter U2 au lot réel.
mkdir -p docs/validation/ux/U2
check_job="$(portly temp 'npm run test:view-link > docs/validation/ux/U2/view-link.log 2>&1' --name gargantua-ux-url --path /Volumes/Dev/Code/Interstellar --timeout 5m)"
portly wait "$check_job"
```

Si Portly nécessite une sortie de sandbox dans l'environnement d'agent, utiliser le mécanisme d'autorisation correspondant. Un lancement impossible n'autorise pas à contourner arbitrairement le superviseur. Ne pas créer de projet Portly permanent pour un simple audit.

| Lot / modification | Vérification courte | Avant clôture |
|---|---|---|
| Documentation seule | Liens locaux, IDs, cohérence des statuts | `git diff --check` ; aucun rendu GPU |
| U1 rendu | Fixture minimale dans le navigateur réel, export et screenshot | Tests de pipeline concernés, `test:v1-render` complet, WebGPU si moteur partagé modifié |
| U2 URL/caméra | `npm run test:view-link`, puis `API=webgl2 npm run test:view-link-app` enrichi | Scénarios navigateur réellement modifiés, qualité/temporalité, `check`, smoke WebGL2 et WebGPU disponible |
| U3 accès | Clavier, champ caché/secours, contraste et focus visibles | `API=webgl2 npm run test:v1`, cas S1 enrichis |
| U4/U5 menu/mobile | Parcours ciblés + dimensions/pointeur adéquats | `npm run test:s1-compare`, cas guides/capture concernés, passe visuelle |
| U6 découverte | Application/sortie d'une leçon, conservation/restauration de l'état | `test:view-link-app`, guides et comparaison concernés, revue du texte scientifique |
| U7 performance | Un cas, même qualité, coût GPU et invalidations | Répétabilité/images, pause/reprise/export, benchmark séquentiel avant/après |
| Shaders modifiés | Oracle concerné, `npm run embed`, `npm run check` | `npm test`, GPU ciblés sur les deux API ; ne pas ignorer les écarts Metal historiques |
| U8 candidat | Réutiliser les preuves acquises sur ce candidat exact | Matrice pertinente complète, distribution propre, manifeste et limites |

Notes sur les scripts existants :

- `check` inclut déjà le lint embarqué. Répéter `lint` ne crée pas une preuve supplémentaire.
- `test:browser` honore `API` et les vues de `F.options`. `test:v1-render` ne filtre pas ses vues via `VIEW` tant que U1.c n'a pas ajouté ce comportement.
- `test-s1-compare.js` teste principalement WebGL2 en dur : ajouter `API=webgpu` à la commande ne le transforme pas en test WebGPU.
- `REPORT` et `OUTPUT_DIR` ne sont pas universels ; vérifier chaque script. Pour les autres, archiver stdout/stderr et le code de sortie.
- `npm run test:x0-vgpu` écrit le rapport historique `docs/validation/x0.json`. Pour un smoke d'entretien sans le réécrire, utiliser `node experiments/x0-vgpu/probe.js vgpu` avec une sortie dans le nouveau dossier.
- Pas de benchmarks GPU simultanés. Une panne de matériel ou un contrôle sauté doit rester visible dans le manifeste.

## 7. Format des preuves et gestion d'une session

Créer `docs/validation/ux/<LOT>/` pour les rapports compacts et captures retenues ; garder les gros fichiers intermédiaires dans `artifacts/`. Ne pas écraser `docs/audits/2026-09-12` ou les validations historiques. Les captures nécessaires à une reprise distante doivent être versionnées/transférées avec la preuve, pas seulement laissées dans `artifacts/` ignoré.

Chaque compte rendu doit contenir :

```text
Lot / sous-lot :
Branche / base / SHA testé / diff local :
Hash index.html et harnais :
Défaut et reproduction :
Hypothèse retenue / éliminée :
Fichiers et fonctions modifiés :
Commandes exactes / codes de sortie :
Navigateur / API / adaptateur / dimensions / DPR / qualité effective :
Résultats avant / après et captures comparables :
Statut : à faire, prêt, en cours, bloqué, validé localement, livré, différé
Limites et tests non exécutés :
Prochaine action unique :
Temps calcul / attente ; tokens si mesurés, sinon non mesurés :
Serveurs / navigateurs / fichiers temporaires nettoyés :
```

Une session vise un sous-lot, une hypothèse et une preuve. Pour un diagnostic sans progrès après deux essais, revenir au cas minimal et expliciter le prochain facteur ; ne pas modifier les seuils. Pour la finition visuelle : une inspection groupée, un lot de corrections, une confirmation. Réestimer un lot incertain plutôt que lancer une boucle de captures/retouches.

Ne pas écrire « livré » pour du travail seulement local. La seule source de statut courant est la table U de ROADMAP ; mettre à jour son bloc de passation avec la prochaine action. Cette fiche ne demande ni commits automatiques ni publication.

## 8. Leçons concurrentielles à appliquer sans copier leur interface

Le comparatif sourcé et ses limites figurent dans [le bilan](../audits/2026-09-12/BILAN.md).

- **Bruneton → U2/U6 :** précision des valeurs, état partageable, petites expériences physiques. Garder l'avantage Kerr et la sobriété de Gargantua.
- **SpaceEngine → U2/U4 :** compromis qualité/coût expliqués. Conserver la faible friction d'une scène web, sans importer toute la complexité d'un simulateur généraliste.
- **Universe Sandbox → U6 :** une action et une conséquence observables, un moyen de revenir. Aucun besoin de créer un éditeur de systèmes à N corps.
- **NASA Eyes → U4/U6 :** une entrée par la découverte et les destinations. Employer des presets compréhensibles, pas une nouvelle landing page.

<a id="prompt-grok"></a>

## 9. Prompt prêt à transmettre à Grok

```text
Reprends Gargantua dans /Volumes/Dev/Code/Interstellar pour exécuter la roadmap
UX/UI du 12 septembre 2026. Priorité : une expérience de qualité, sans slop.

Lis AGENTS.md, la section U0–U8 de ROADMAP.md et
docs/roadmap/UX-UI-HANDOFF-GROK.md. Les statuts actuels sont uniquement dans ROADMAP.
Le point de départ observé est m3-metal-gpu-diag, HEAD 822019b5bce1236bd6be7490946328a8e7251603,
avec des mises à jour npm, des outils et des preuves NON COMMITÉS à préserver.
Vérifie l'état réel avant d'éditer ; un checkout de HEAD seul ne contient pas tout.

Commence par U0, puis la reproduction minimale U1. Si le diagnostic GPU se bloque,
documente-le et avance U2/U3, sans mélanger corrections d'état et shaders.
Ne passe pas à une refonte du menu avant d'avoir fixé les contrats d'état et d'accès.
Utilise Impeccable pour les lots UI, sur l'identité existante. Les regroupements
proposés sont une direction à éprouver, pas une maquette déjà approuvée.

Exécute les lots par sous-étapes vérifiables. Conserve l'app autonome,
WebGL2/SDR stable, les deux API, les seuils scientifiques et les anciens liens.
Les huit bugs de l'audit restent à corriger. Le masque noir est observé mais sa
cause est inconnue. Le contrôle multi-résolutions précédent est INCOMPLET,
et le détecteur Impeccable tournait en mode DÉGRADÉ.

Utilise Portly pour les serveurs et jobs ; un seul travail GPU à la fois.
Sauvegarde les preuves dans docs/validation/ux/<LOT>, sans écraser l'audit.
Ne relance pas une batterie globale après chaque détail. Suis la matrice de tests
et garde les contrôles sautés ou incomplets explicitement non validés.

À chaque fin de lot : comportement changé, preuve avant/après, tests et limites,
statut actualisé dans ROADMAP.md, prochaine action unique. Ne prétends pas qu'un
gain de score ou un smoke sans crash certifie la qualité visuelle.
Prépare un candidat UX1 local ; aucune fusion main, release, tag, déploiement ou
force push n'est demandé. Ne lance pas de travail GPU concurrent ni d'agents
supplémentaires par défaut. Arrête-toi sur une décision réellement nécessaire,
en ayant terminé les travaux indépendants et rendu le choix concret.
```
