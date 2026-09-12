# Gargantua — bilan produit, bugs et dépendances

12 septembre 2026. Method: dual-agent (A: /root/design_a · B: /root/evidence_b).

## Verdict

**Gargantua a une identité visuelle et un sujet forts. Son principal retard produit est la qualité de l'exploration des réglages.** Le plein écran, le noir, la lumière chaude et les commandes périphériques sont adaptés à une expérience contemplative. La direction recommandée est de conserver cette composition et de mieux organiser les interactions : quelques choix immédiatement utiles, des valeurs lisibles et une explication attachée à ce qui est observé.

Le panneau actuel expose trop directement l'organisation du moteur. Il réunit caméra, physique, qualité numérique, effets photographiques et export dans une colonne de 304 px. L'ajout de décoration n'améliorerait pas ce parcours. Il faut d'abord réduire le nombre de décisions simultanées.

**Score heuristique indépendant : 26/40.** Il s'agit d'une appréciation de conception, pas d'une mesure d'utilisabilité issue d'un panel. Les preuves et les limites sont conservées dans [Assessment A](assessment-a.md) et [Assessment B](assessment-b.md).

| Heuristique | /4 | Constat principal |
|---|---:|---|
| État du système | 2 | Valeurs de réglages et qualité effective peu explicites |
| Langage et modèle mental | 2 | ISCO, S\|K, pas géodésiques sans entrée simple |
| Contrôle et liberté | 3 | Pause, recentrage et fermeture clavier utiles |
| Cohérence | 3 | Contrôles natifs ; ambiguïtés autour de « cinéma » |
| Prévention des erreurs | 3 | Bornes et Auto présents ; réglages experts exposés |
| Reconnaissance | 2 | Aide enfouie et curseurs sans valeur visible |
| Efficacité | 3 | Presets, manipulation directe, raccourcis et export |
| Esthétique et minimalisme | 3 | Scène prioritaire ; panneau insuffisamment hiérarchisé |
| Récupération | 3 | Écran de reprise et conservation de la vue prévus |
| Aide | 2 | Documentation riche mais éloignée du premier geste |
| **Total** | **26/40** | **Exploration à améliorer significativement** |

Audit technique B : **11/20** — accessibilité 2/4, performance 3/4, responsive 2/4, theming 1/4, intégrité 3/4. La note de theming pénalise les couleurs répétées sans tokens ; elle ne préconise pas un thème clair. Le détecteur automatique était dégradé : ces scores reposent sur les vérifications manuelles documentées.

## Ce qu'il faut préserver

- Une scène immédiatement accessible, sans compte ni écran marketing préalable.
- Un langage visuel sobre, spécifique au sujet : noir, lumière chaude, interface en périphérie.
- La distinction entre rendu Cinéma et Physique, les limites scientifiques documentées et la comparaison de deux vues complètes.
- Les contrôles natifs, les labels, le recentrage, la pause et le respect initial du mouvement réduit.
- La page autonome sans framework ni dépendance npm à l'exécution.

## Bugs et défauts confirmés

Les bugs de l'application ci-dessous sont **documentés, pas corrigés dans ce bilan**. Les changements livrés portent sur les dépendances et leurs outils de validation. Aucune modification d'`index.html` ou des shaders n'a été effectuée.

| ID | Priorité | Reproduction et impact | Cause / action recommandée |
|---|---|---|---|
| BUG-01 | P1 | Ouvrir `?metric=kerr`, choisir Schwarzschild, recharger : Kerr revient. Le lien partagé peut présenter un autre modèle que celui choisi. Confirmé dans le navigateur et par exécution des fonctions de production. | `viewUrl()` conserve `metric=kerr` tout en ajoutant `kerr=0`. `applyUrlPhysics()` donne priorité au premier cas vrai. Normaliser les alias et ajouter un test de rechargement. `index.html:3438`, `index.html:3562`. |
| BUG-02 | P2 | Avec qualité Basse, le moteur applique échelle 0,45 / 80 pas, tandis que les curseurs présentent les valeurs personnalisées conservées 0,70 / 130. Un premier ajustement peut provoquer un saut inattendu. | `applySettings()` modifie `_q/_steps`, `wireMenu()` expose `settings.scale/steps`. Afficher la qualité effective et initialiser Perso depuis celle-ci. `index.html:4865`, `index.html:4887`. |
| BUG-03 | P2 | Démarrer avec `cam=geodesic`, revenir en Orbitale : la borne de distance utilise encore le mode de l'URL initiale. La reproduction isolée accepte 2 Rs alors que la borne orbitale Schwarzschild est 4 Rs. | `clampOrbitDist()` consulte `_qs.get('cam')` avant l'état courant. Utiliser la caméra actuelle après initialisation. Preuve d'état exécutée, parcours complet navigateur non validé. `index.html:3377`. |
| BUG-04 | P2 | Dès l'ouverture d'Options, un champ de lien vide apparaît et entre dans le parcours clavier avant toute demande de copie. | `#linkRow` porte `hidden`, mais `.row { display:flex }` surclasse son masquage. Respecter `[hidden]`. `index.html:45`, `index.html:199`. |
| BUG-05 | P1 accessibilité | Le canvas reçoit le focus et les flèches fonctionnent, mais son contour de focus est extérieur au viewport et coupé par `overflow:hidden`. Le visiteur au clavier ne voit pas où il agit. | Le canvas mesure tout le viewport, avec `outline-offset:3px`. Prévoir un indicateur intérieur visible. `index.html:10`, `index.html:139`, `index.html:163`. |
| BUG-06 | P2 | Sur 390 × 844, ouvrir les repères avec la comparaison : la note couvre une grande partie de Kerr ; lorsqu'Options est ouvert, elle le recouvre également. | Deux panneaux fixes se superposent. Donner à la note un état replié, une fermeture propre et un emplacement compatible avec les deux vues. `index.html:117`, `index.html:263`. |
| BUG-07 | P2 | La comparaison est empilée sur mobile, mais la note indique encore « Gauche » et « Droite ». | Le texte de `syncGuideNote()` ne suit pas `compareLayout()`. Nommer Schwarzschild/Kerr ou adapter Haut/Bas. `index.html:3796`. |
| BUG-08 | P1 accessibilité | L'indication Glisser/Molette utilise un contraste calculé de 2,61:1 sur noir, puis disparaît après huit secondes. | Le texte 12 px `#cfc8b8` est atténué à 40 %. Augmenter son contraste et donner un accès durable à l'aide. Calcul à partir des couleurs CSS sur fond noir ; pas une analyse pixel par pixel de toute la scène. `index.html:13`, `index.html:5418`. |

Preuves exécutables : `node docs/audits/2026-09-12/reproduce-state-bugs.cjs`. Résultat archivé : [state-bugs.json](state-bugs.json). Ce script diagnostique l'état actuel ; il n'est pas ajouté à la suite de tests qui doit rester verte.

### Anomalie de rendu à confirmer

L'évaluation A a observé un large masque noir à contours rectilignes sur plusieurs captures, sans erreur console ni écran de récupération. Une capture de la session principale affichait au contraire le disque complet, avec d'autres dimensions et réglages. **Le défaut visuel est observé ; son déclencheur et sa cause ne sont pas établis.** Il ne faut ni le déclarer universel, ni conclure qu'un test de non-crash suffit à l'écarter.

Le PNG produit par le test de cycle de vie V1 avec Chromium 153 montre également le disque complet (640 × 360). Ce n'est pas une comparaison à paramètres identiques : il ne résout donc pas l'anomalie A.

![Rendu du test V1 à 640 × 360](render-reference.png)

![Anomalie de rendu observée à 1280 × 720](a-initial.png)

Prochaine vérification ciblée : même état explicite, qualité fixe, même viewport, export PNG interne et screenshot navigateur, puis comparaison sur Chromium/Safari. Vérifier notamment la qualité Auto et les changements de résolution avant de toucher aux shaders. Priorité P1 si reproduit dans le navigateur de référence.

## Comparaison avec les concurrents et références du genre

Recherche effectuée le 12 septembre 2026 sur les pages officielles. Cette comparaison porte sur les fonctions et les parcours documentés ; ce n'est pas un benchmark GPU ni une prise en main exhaustive des applications desktop payantes. Les recommandations dans la dernière colonne sont notre analyse.

| Produit | Ce qu'il apporte | Position de Gargantua | Leçon concrète pour l'UX |
|---|---|---|---|
| **Eric Bruneton — Black Hole Shader**, concurrent direct de démonstration relativiste web | Trou noir sans rotation, tables précalculées, panneaux caméra/orbite/physique et mesures distance, temps, dilatation ; vue partageable par URL. [Projet](https://ebruneton.github.io/black_hole_shader/), [démo](https://ebruneton.github.io/black_hole_shader/demo/demo.html). | Gargantua ajoute Kerr, deux vues complètes et une entrée contemplative plus dépouillée. La restitution précise des réglages doit être aussi fiable que la promesse de partage. | Montrer la valeur et l'effet des contrôles ; proposer des vues scientifiques qui expliquent une seule idée. |
| **SpaceEngine**, concurrent d'exploration et d'imagerie spatiales | Réglages de rendu très détaillés, explications de leurs coûts et modes de qualité documentés. [Manuel](https://spaceengine.org/manual/user-manual), [FAQ](https://spaceengine.org/manual/faq/). | Gargantua a l'avantage d'un sujet immédiatement disponible dans le navigateur. Sa portée est beaucoup plus étroite que celle d'un univers explorable. | Expliquer le compromis fluidité/détail et garder les budgets numériques sous Avancé. Ne pas reproduire tout le cockpit d'un simulateur généraliste. |
| **Universe Sandbox**, concurrent adjacent d'expérimentation physique | Modifier des propriétés, contrôler le temps et observer des conséquences ; référence des commandes dans Home > Help. [Éducation](https://www.universesandbox.com/education/), [Contrôles](https://www.universesandbox.com/support/controls/). | Gargantua est centré sur la trajectoire de la lumière et l'image d'un trou noir ; il n'a pas à devenir un bac à sable à N corps. | Concevoir des expériences courtes : activer Doppler, comparer spin nul/rotation, observer le changement, revenir à l'état précédent. |
| **NASA Eyes**, référence adjacente de médiation scientifique web | Exploration en navigateur, destinations identifiables et parcours interactifs autour de missions. [Suite](https://science.nasa.gov/eyes/), [Parcours](https://www.jpl.nasa.gov/news/explore-the-solar-system-with-nasas-new-and-improved-3d-eyes/). | Gargantua possède déjà la scène et des presets, mais son contenu pédagogique est derrière un intitulé technique. | Ajouter « Comprendre l'image » avec trois découvertes guidées et une explication courte à chaque étape. |

**Positionnement recommandé : une expérience contemplative de trou noir que l'on peut comprendre en manipulant.** Les avantages à développer sont l'accès immédiat, une image mémorable et une comparaison claire. La quantité de paramètres n'est pas le critère de différenciation à privilégier.

## Axes d'amélioration par ordre de valeur

### 1. Fiabilité et états — avant finition

Traiter BUG-01, BUG-05 et isoler l'anomalie de rendu. Puis BUG-02/03/04 : une sélection, un curseur et un lien doivent tous décrire le même état. Critère d'acceptation : le lien ouvert dans un contexte neuf restitue le modèle choisi ; aucun contrôle fantôme ; focus visible sans déplacer la scène.

Commande Impeccable : `harden` pour les états et `clarify` pour leur restitution.

### 2. Options : réduire les décisions simultanées

Proposer un premier niveau compact : **Vues, Caméra, Lumière, Comprendre**. Donner accès rapidement à l'exposition et à quelques vues nommées d'après leur résultat. Regrouper Capturer/Partager comme aboutissement de l'exploration. Mettre résolution, pas, détails de qualité et effets optiques sous **Avancé**. Conserver Auto comme option courante.

Critère : un novice peut retrouver une vue intéressante, régler sa luminosité et la conserver sans parcourir des paramètres GPU. Prévoir un essai sur cinq personnes avant de déclarer ce parcours réussi.

Commande Impeccable : `distill`, puis `clarify`.

### 3. Une aide attachée à ce que l'on voit

Trois petites explorations : « Pourquoi le disque apparaît-il au-dessus ? », « Pourquoi un côté est-il plus lumineux ? », « Que change la rotation ? ». Une explication, un changement visible, un retour. Réutiliser les presets et les comparaisons existants. Laisser la contemplation accessible sans tutoriel obligatoire.

Critère : les textes nomment les objets visibles, se replient et ne masquent pas la comparaison. La terminologie Cinéma / Tour cinématique / Format cinéma doit être expliquée près des contrôles.

Commande Impeccable : `onboard` et `adapt`.

### 4. Lisibilité et cohérence des détails

Afficher les valeurs des curseurs, avec unités ou facteurs utiles ; prévoir un retour à une valeur connue. Agrandir le texte de travail et l'aide, actuellement souvent à 10–12 px. Réserver la serif et les capitales espacées aux éléments d'identité si cela améliore la lecture des réglages. Centraliser la palette et les espacements existants en quelques tokens ; l'absence de thème clair n'est pas un défaut pour cette scène sombre.

Critère : textes lisibles à 200 %, navigation clavier visible, pas de chevauchement à 320/390 px, labels des deux métriques accessibles, contrôles tactiles vérifiés sur un appareil réel.

Commande Impeccable : `typeset`, `adapt`, puis `polish` sur la version stabilisée.

### 5. Qualité perçue et coût graphique

Mesurer le temps jusqu'à la première image, les variations de qualité Auto et la consommation en pause. Le code conserve une boucle de rendu en pause ; la pertinence d'un arrêt après convergence mérite une mesure GPU et batterie. Afficher un choix compréhensible « Fluidité / Équilibré / Détail » peut aider davantage que montrer le budget de pas au premier niveau.

Ce sont des pistes à mesurer, pas des régressions de performance démontrées. La page sans framework et les tables précalculées constituent déjà de bonnes bases.

Commande Impeccable : `optimize` après profilage.

## Dépendances et changements livrés

- Expérience isolée : **vgpu 0.4.0 → 0.4.1**, avec mise à jour du verrouillage et des paquets `@vgpu/*` liés. Version vérifiée au registre npm. L'expérience reste hors du moteur de production.
- Outils : **Playwright 1.63.0** déclaré explicitement comme dépendance de développement, avec un verrouillage racine. Il était auparavant requis par le code mais absent du manifeste.
- Chromium correspondant installé. Les cinq points de lancement utilisent par défaut le navigateur géré par Playwright, avec `CHROMIUM_PATH` toujours disponible comme surcharge.
- La sonde X0 indique désormais la version réellement installée et identifie les anciennes tentatives d'installation comme historiques.
- README complété pour `npm ci`, l'installation du navigateur, Node ≥20 et le périmètre stable WebGL2. Règles Portly ajoutées dans AGENTS.md pour les serveurs et travaux temporaires.

La décision historique d'abandonner vgpu comme architecture de production n'est pas inversée : maintenir l'expérience ne justifie pas sa migration dans la page. Sources des versions : [vgpu](https://www.npmjs.com/package/vgpu), [Playwright](https://playwright.dev/docs/browsers), reçus npm locaux.

Les inventaires `npm outdated` racine/X0 sont vides après mise à jour. `npm audit` ne signale aucune vulnérabilité connue sur les deux arborescences. Cela décrit les données du registre à la date du contrôle et ne remplace pas un audit de sécurité de l'application.

La sonde GPU vgpu 0.4.1 passe ses cinq cas de flux/dalle sur Apple M4 / Metal 3, avec erreur maximale 1,8543×10⁻⁵ sous les seuils du projet. L'overlay expérimental de vgpu reste inutilisé : il n'apporte pas la relecture du tampon requise. Les scripts d'installation natifs ont été bloqués par la politique npm existante ; les binaires disponibles ont suffi à cette validation, sans modifier cette politique.

Les résultats détaillés de validation sont conservés à côté de ce bilan. Les validations historiques sous `docs/validation` ne sont pas réécrites.

| Vérification | Résultat | Preuve |
|---|---|---|
| `npm run check`, `npm run lint`, `npm test` avant modifications | Réussite des contrôles et des 15 suites CPU | [baseline.log](baseline.log) |
| `npm run check` après changement des points de lancement | Réussite ; compilateur externe glslangValidator absent | [check.log](check.log) |
| `API=webgl2 npm run test:browser` | Six scènes et sortie de caméra cinématique passent sur Apple M4 ; Chromium 153.0.8010.12 | [browser.json](browser.json) |
| `API=webgl2 npm run test:v1` | Perte/reprise GPU, erreurs d'initialisation, clavier, pause, presse-papiers, PNG, ressources et gestes tactiles synthétiques passent | [lifecycle.json](lifecycle.json) |
| `API=webgl2 npm run test:v1-render` | **Incomplet** : le job commun V1 + rendu a atteint sa limite de dix minutes après la réussite V1. Les captures partielles existent, sans rapport final ni validation globale de la stabilité visuelle | [render.log](render.log), `artifacts/audit-2026-09-12/*.ppm` |
| Sonde `vgpu` 0.4.1 | Cinq cas passent sur matériel Metal | [vgpu.json](vgpu.json) |
| Versions et audit npm | Aucun paquet direct obsolète ; zéro vulnérabilité connue signalée | `outdated-*.json`, `npm-audit-*.json`, `dependencies-*.json` |

## Portée et limites

Inspection de l'application en WebGL2/SDR dans le navigateur intégré : desktop, 390 × 844 et 320 × 640 ; lecture du code ; exécution des tests existants et de reproductions d'état. Le test V1 ajoute un contexte Chromium 360 × 740/DPR 2 avec événements tactiles natifs synthétiques et mouvement réduit. Pas de panel utilisateur, de VoiceOver/NVDA réel ni de mesure de contraste exhaustive. Cela ne remplace pas un essai sur téléphone physique. WebGPU/HDR restent expérimentaux ; aucune certification complète de ces chemins n'est revendiquée.

Le détecteur Impeccable retourne `[]`, **en mode dégradé** car ses modules de parsing avancé ne sont pas installés. Ce résultat n'est pas un certificat de qualité ou d'accessibilité. Aucun overlay n'a été injecté : l'API CUA d'évaluation est en lecture seule. Les constats techniques reposent sur le DOM, l'arbre d'accessibilité, les captures et le code.

La mise à jour des outils est validée pour les parcours testés. **La qualité visuelle globale n'est pas certifiée** : anomalie A encore inexpliquée, contrôle des images multi-résolutions incomplet et absence de validation complète WebGPU/HDR.

Questions skipped: l'utilisateur a demandé un bilan et la mise à jour des dépendances ; les décisions de refonte restent des recommandations reviewables dans ce document.
