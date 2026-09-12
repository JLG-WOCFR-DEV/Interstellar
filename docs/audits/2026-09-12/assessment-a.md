# Assessment A — Gargantua

Méthode : évaluation design indépendante par `/root/design_a`, avant tout accès aux résultats du détecteur ou à Assessment B. Cible : `/Volumes/Dev/Code/Interstellar/index.html`. Référence produit : README, V1 contemplative. Inspection CUA dans un nouvel onglet du navigateur intégré, WebGL2/SDR, 1280 × 720 puis 390 × 844. Aucun fichier de l’application modifié, aucun détecteur exécuté. Le format mobile est un viewport étroit ; le pointeur tactile et un lecteur d’écran réel n’ont pas été émulés.

## Verdict de spécificité

**Le parti pris est spécifique et cohérent ; l’interface de réglage reste beaucoup moins dessinée que l’expérience qu’elle accompagne.** Le plein écran noir, le disque chaud, les commandes en périphérie et les petites capitales serif servent bien une rencontre contemplative avec Gargantua. Ce n’est pas une composition générique de landing page : ni cartes répétées, ni hero marketing, ni dégradés sans fonction. Il faut conserver ce silence visuel.

Le panneau Options ressemble toutefois à l’inventaire direct du moteur : caméra, métrique, calcul GPU, effets photographiques et export se succèdent presque au même niveau. La meilleure progression n’est pas une couche de décoration ; c’est une hiérarchie qui distingue regarder, explorer et régler finement.

**Limite visuelle majeure de cette session :** les captures montrent une grande région noire avec des bords rectilignes/en marches, qui masque l’essentiel du disque, en Schwarzschild puis Kerr, en pause puis en lecture. Aucun avertissement ou erreur console n’est apparu dans cet onglet ; `#recovery` restait masqué. C’est un constat reproductible dans ce navigateur, pas une cause démontrée dans le shader ni une conclusion universelle sur tous les GPU. Il limite le jugement sur la beauté et la lisibilité effectives du rendu. Voir `a-initial.png`, `a-compare.png` et `a-options-lower.png`.

## Scores Nielsen

Les dix heuristiques sont applicables : la surface contemplative propose aussi une exploration instrumentée, des réglages et des exports.

| # | Heuristique | Score /4 | Justification |
|---|---|---:|---|
| 1 | Visibilité de l’état | 2 | Pause/Reprendre, toasts et sélection des modes sont utiles. La scène observée est très peu lisible sans diagnostic, et la plupart des curseurs n’affichent pas leur valeur. |
| 2 | Correspondance avec le monde réel | 2 | « Recentrer », « Vues », « Exposition » sont directs. « S \| K », « ISCO », « Pas géodésiques », « Faisceaux 2×2 » et « redshift » demandent une expertise absente du parcours initial. |
| 3 | Contrôle et liberté | 3 | Pause persistante, recentrage, Escape et restitution du focus fonctionnent. Pas de retour évident aux réglages précédents après exploration de plusieurs curseurs. |
| 4 | Cohérence et standards | 3 | Contrôles natifs, couleurs cohérentes, focus visible. Les sens de « Cinéma », « Tour cinématique » et « Format cinéma » sont distincts mais expliqués tard ; les guides parlent de gauche/droite sur l’empilement mobile. |
| 5 | Prévention des erreurs | 3 | Plages contraintes, qualité Auto, pause initiale en mouvement réduit, réglages persistants. Les paramètres graphiques avancés restent faciles à modifier sans comprendre leur coût ni retrouver leur valeur initiale. |
| 6 | Reconnaissance plutôt que mémorisation | 2 | Labels présents et valeurs accessibles aux contrôles natifs. Aide clavier enfouie au fond, instruction de manipulation effacée après 8 s, valeurs chiffrées généralement invisibles. |
| 7 | Flexibilité et efficacité | 3 | Nombreux raccourcis, presets, partage de vue, manipulation directe, recentrage. Les raccourcis sont désactivés tant qu’un bouton/select garde le focus ; ce périmètre n’est pas annoncé. |
| 8 | Esthétique et minimalisme | 3 | Très bonne priorité à la scène dans l’état fermé. Le panneau ouvert présente une longue liste serrée et une aide en 10 px ; il ne répartit pas suffisamment les niveaux d’usage. |
| 9 | Comprendre et récupérer des erreurs | 3 | Le code prévoit un message intelligible, une vue conservée et des liens Réessayer/WebGL2 avec focus. Aucun échec GPU n’a été provoqué pendant cette inspection ; ce score évalue le dispositif prévu, pas un scénario de panne validé. |
| 10 | Aide et documentation | 2 | Une documentation riche existe dans README et une note pédagogique existe dans la page. Le point d’entrée visible reste « Repères horizon / ISCO », et l’aide générale arrive après tous les graphismes. |
| | **Total** | **26/40** | **Acceptable — amélioration significative de l’exploration nécessaire.** |

## Forces

1. **La scène possède l’écran.** Deux commandes discrètes aux coins suffisent à maintenir le contrôle sans installer une interface permanente devant le sujet.
2. **Les fondations d’interaction sont solides.** Focus doré visible, vrais labels et contrôles natifs, Escape, recentrage, pause et respect initial du mouvement réduit évitent beaucoup de friction habituelle dans les démos WebGL.
3. **Les vues partagées et la comparaison ont un vrai potentiel de produit.** Deux images complètes utilisent la même pose, le format étroit les empile, et les explications distinguent orbite des photons, ombre et anneau artistique. Cette honnêteté est utile ; elle mérite une entrée plus simple.

## Charge cognitive

L’écran fermé présente une charge faible : une scène, Pause/Reprendre et Options. Le panneau ouvert échoue à **4 éléments sur 8** de la checklist :

| Élément | Résultat |
|---|---|
| Une focalisation principale | Réussi dans la vue contemplative ; l’image reste le sujet. |
| Découpage en petits groupes | Échec : environ 18 réglages se suivent sous Graphismes. |
| Regroupement visuel | Réussi : trois sections et séparateurs identifiables. |
| Hiérarchie visuelle | Réussi à l’échelle de l’écran ; faible à l’intérieur des sections. |
| Une décision à la fois | Échec : cadrage, mode physique et qualité du calcul sont exposés dans un seul parcours. |
| Choix limités | Échec : 6 vues prédéfinies, 7 niveaux de qualité dont Perso, et de nombreux réglages simultanés. |
| Mémoire de travail | Globalement réussi grâce à la scène qui reste visible ; les valeurs sans affichage constituent néanmoins une friction. |
| Divulgation progressive | Échec à l’intérieur du panneau : ouvrir Options révèle également les paramètres du moteur. |

Les listes Vues et Qualité ne montrent leurs 6/7 choix que lorsqu’elles sont ouvertes : il ne faut pas les compter comme toutes visibles dans l’état initial. La densité du panneau, en revanche, est bien observée. La charge élevée se concentre sur l’exploration des options et ne décrit pas toute l’application.

## Parcours émotionnel

**Arrivée :** promesse de silence et d’échelle cosmique ; l’interface s’efface correctement. Dans l’environnement observé, le masque noir rectiligne transforme néanmoins l’attente de découverte en doute sur le rendu.

**Premier geste :** l’orbite et le recentrage rendent l’exploration réversible. C’est le point où le produit doit donner envie de continuer sans explication obligatoire.

**Options :** creux émotionnel. Le visiteur passe brutalement d’une expérience sensorielle à un inventaire technique. Il voit beaucoup de leviers avant de savoir lesquels produiront un résultat intéressant.

**Comparaison :** possible deuxième pic, car deux modèles partagent une pose. Sur petit écran, la note masque la seconde vue et son texte gauche/droite ne correspond plus à l’espace : le moment d’apprentissage devient du décodage.

**Fin :** Capture et Lien sont de bons aboutissements pour conserver une belle vue. Ils sont cependant noyés parmi les réglages caméra et suivis d’un champ vide visible avant toute copie, ce qui enlève du soin à cette sortie.

## Priorités

### 1. [P1, à confirmer sur le navigateur cible] Résoudre le rendu très sombre et les contours rectilignes avant le travail de finition

**Preuve :** `a-initial.png` montre deux petites extensions lumineuses et une large région noire aux bords en marches ; Kerr et comparaison reproduisent l’anomalie dans les captures suivantes. Le problème subsiste après Preset Gargantua, Reprendre et Recentrer. Aucun message d’échec n’est affiché et les logs d’avertissement/erreur de cet onglet sont vides.

**Impact :** le rendu est le produit. Si cet état atteint un utilisateur, il ne peut pas savoir s’il observe correctement le trou noir ni si Options permettra de retrouver l’image attendue.

**Action :** reproduire avec les mêmes vues sur le navigateur/GPU de référence, comparer une capture PNG interne au screenshot de navigateur, puis corriger le chemin de rendu concerné si confirmé. Ne pas attribuer la cause à l’esthétique ou aux shaders sans ce contrôle. Donner un chemin « Retrouver la vue initiale » distinct d’un simple recentrage si un réglage peut rendre la scène inexploitable.

**Localisation :** canvas `index.html:163`, démarrage/moteur et récupération `index.html:4817`. **Commande suggérée :** `$impeccable harden` après diagnostic ciblé.

### 2. [P1] Organiser Options autour des intentions du visiteur

**Preuve :** `a-options.png`, `a-options-lower.png`, `a-mobile-options.png`. Une colonne de 304 px rassemble les modes de caméra, presets, captures, métriques, repères, effets et 18 réglages graphiques. L’aide vient tout à la fin.

**Impact :** la complexité du moteur devient celle du visiteur. Pour une V1 contemplative, trouver une belle vue doit être plus simple que comprendre une échelle de rendu ou un budget de pas.

**Action :** garder au premier niveau trois ou quatre intentions — Vues, Caméra, Lumière, Comprendre — avec Vues et Exposition immédiatement accessibles. Déplacer qualité détaillée, résolution du ciel, pas et effets optiques sous Réglages avancés. Donner à Capture/Lien un groupe cohérent pour conserver la vue. Conserver Auto comme choix courant et révéler les paramètres manuels à la demande.

**Localisation :** `index.html:171`, `index.html:185`, `index.html:201`, `index.html:219`, `index.html:257`. **Commande suggérée :** `$impeccable distill`.

### 3. [P2] Faire cohabiter explication et comparaison sur petit écran

**Preuve :** `a-mobile-guide.png` à 390 × 844. Le panneau de texte commence vers y=477 et finit près de y=827 ; il couvre presque toute la région centrale de l’image Kerr. Le premier paragraphe annonce « Gauche » et « Droite » tandis que les vues sont en haut et en bas. La note n’a pas de bouton de fermeture propre.

**Impact :** le visiteur perd précisément l’objet qu’il essaie de comprendre et doit retourner dans Options pour cacher l’explication. C’est une friction du parcours secondaire de comparaison ; ce n’est pas un prérequis à la contemplation V1.

**Action :** proposer un résumé court rétractable, avec Lire l’explication et Fermer. En format étroit, associer le texte à Schwarzschild/Kerr ou Haut/Bas et réserver une zone qui laisse les deux images consultables. Éviter qu’une explication persistante recouvre l’image comparée.

**Localisation :** `index.html:117`, `index.html:263`, `index.html:3796`. **Commande suggérée :** `$impeccable adapt`.

### 4. [P2] Rendre les réglages mesurables et le retour à une valeur connue évident

**Preuve :** Exposition affiche −2,0 EV ; Spin a★, Champ de vision, Pas géodésiques, Échelle de rendu, Étoiles et Bloom présentent surtout une position de curseur. Le texte « Interstellar ≈ 0,6 » est statique, même si le spin est modifié. La valeur exacte existe dans le contrôle natif mais n’est pas affichée visuellement.

**Impact :** le visiteur ajuste par essais, sans pouvoir relier clairement l’effet à la valeur ni reproduire un réglage mémorisé. Un curseur graphique fait passer la qualité à Perso automatiquement ; le changement manque de contexte.

**Action :** appliquer le bon modèle déjà utilisé pour Exposition : sortie numérique, unité ou facteur utile, effet attendu en une phrase, retour à la valeur par défaut. Faire de la qualité personnalisée un état lisible au moment où le réglage la déclenche.

**Localisation :** `index.html:206`, `index.html:231`, `index.html:239`, `index.html:4919`. **Commande suggérée :** `$impeccable clarify`.

### 5. [P2] Donner une aide accessible au moment où elle devient utile

**Preuve :** la phrase Glisser/Molette est effacée après 8 secondes (`#ui` observé à opacity 0). Les raccourcis et explications sont un bloc de 10 px au fond d’Options. Le canvas est nommé seulement « Visualisation de Gargantua » ; le nom ne donne ni la métrique actuelle, ni le mode comparé, ni les commandes disponibles. Les labels visuels Schwarzschild/Kerr sont `aria-hidden`.

**Impact :** Jordan ne trouve pas facilement « ce que je vois » ; Sam peut atteindre les commandes mais reçoit peu de contexte sur le résultat. Lire l’explication exige déjà de connaître ISCO ou les repères pour activer le bon contrôle.

**Action :** exposer une entrée courte « Comprendre l’image » et une aide clavier consultable sans parcourir tous les réglages. Lier au canvas une description textuelle de l’état et des gestes/clés. Rendre accessibles les deux métriques comparées. Garder le contenu astrophysique détaillé secondaire pour respecter la V1 contemplative.

**Localisation :** `index.html:66`, `index.html:163`, `index.html:257`, `index.html:260`, `index.html:5418`. **Commande suggérée :** `$impeccable onboard` / `$impeccable clarify`.

## Personas

**Jordan, première visite.** Trouve Options, puis voit Orbitale, Géodésique, Métrique et ISCO sans distinction entre « une belle vue » et « un modèle à étudier ». L’entrée pédagogique porte un terme technique. Recentrer donne une sortie, mais l’instruction de manipulation a disparu et la page ne fournit pas d’entrée simple pour apprendre le prochain geste.

**Sam, clavier et basse vision.** Le focus visible et les contrôles natifs sont des points solides. Le canvas est focusable, les flèches existent et Escape rend le focus à Options. Les problèmes sont le texte 10–12 px, les valeurs graphiques non affichées, les labels de comparaison masqués à l’accessibilité et la faible description textuelle de l’image. Aucun résultat de test VoiceOver/NVDA ni ratio WCAG mesuré n’est revendiqué ici.

**Casey, consultation sur petit écran.** Options occupe environ 304/390 px de largeur, avec beaucoup de défilement ; ouvrir Repères masque ensuite une grande partie de Kerr. Les labels gauche/droite sont incorrects dans cette disposition. Les règles CSS pour pointeur grossier prévoient bien des hauteurs 44 px : les dimensions desktop vues dans ce viewport ne doivent pas être présentées comme un échec démontré sur téléphone tactile.

Il n’existe pas de Design Context dans AGENTS.md ; aucun persona métier additionnel n’est inventé.

## Observations mineures

- Champ de lien vide visible avant copie : `#linkRow` porte `hidden`, mais son style calculé est `display:flex` à cause de la règle `.row`. Preuve directe dans l’inspection DOM et `a-options.png`. Ajouter une règle de masquage effective pour cet état évitera cette impression d’élément incomplet (`index.html:44`, `index.html:200`).
- « Preset Gargantua », « R reset » et plusieurs termes anglais détonnent dans une interface principalement française. « Vue Gargantua » et « R recentrer » seraient plus cohérents.
- Le mode Cinéma, le format cinéma et le tour cinématique correspondent à trois concepts légitimes. La distinction existe dans la documentation, mais elle devrait être visible à proximité des commandes.
- Dans la session, B n’a rien fait après un clic sur Pause ; B a fonctionné dès que le canvas a repris le focus. Le garde-fou des contrôles est explicite dans `index.html:5118`. Le conserver pour la saisie et améliorer la découverte du contexte des raccourcis est préférable à supprimer cette protection sans analyse.

## Questions de direction

- Quelle est la première découverte que le visiteur devrait faire après avoir simplement contemplé Gargantua ?
- Quels quatre réglages suffiraient à créer une vue que l’on a envie de conserver ?
- La comparaison doit-elle permettre d’abord de voir une différence ou de lire sa démonstration ?

## Preuves et fin d’inspection

Captures : `a-initial.png`, `a-options.png`, `a-options-lower.png`, `a-compare.png`, `a-mobile-compare.png`, `a-mobile-options.png`, `a-mobile-guide.png`.

Le viewport a été réinitialisé, le nouvel onglet fermé. La comparaison et les guides ont été désactivés et le mode Schwarzschild/pause restauré via les contrôles. Aucun script injecté dans la page, aucun serveur modifié. Cette note ne contient ni constat de détecteur ni résultat d’Assessment B.
