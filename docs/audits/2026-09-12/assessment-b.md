# Assessment B — détecteur et preuves navigateur

Date : 12 septembre 2026. Cible : `index.html`, servie sur `http://127.0.0.1:4187/`.
Évaluateur indépendant : `/root/evidence_b`. Aucun rapport ni résultat de A consulté. Les résultats B sont restés isolés jusqu’au message du parent « A terminé ».

## Verdict d’intégrité

**Système visuel cohérent, intégrité technique à corriger.** La visualisation, les termes physiques, les modes de caméra et les commandes ne sont pas interchangeables avec un produit quelconque. La palette sombre et les contrôles natifs sont cohérents. Deux défauts de composition réelle subsistent : le champ de secours supposé caché apparaît vide ; le panneau des repères recouvre le menu sur mobile. Le détecteur ne les relève pas dans son mode dégradé.

## Score technique

| Dimension | Score /4 | Preuve principale |
|---|---:|---|
| Accessibilité | 2 | Libellés, clavier et retour du focus présents ; focus du canevas hors écran, texte initial trop peu contrasté. |
| Performance | 3 | Application sans framework, qualité automatique, redimensionnement différé, DPR plafonné ; profil GPU et réseau non mesuré. |
| Responsive | 2 | Pas de débordement horizontal à 390 et 320 px ; panneaux Options et Repères se recouvrent. |
| Theming | 1 | Palette cohérente mais entièrement répétée en valeurs CSS, aucun token de couleur. Un thème clair n’est pas requis par cette expérience. |
| Intégrité d’implémentation | 3 | Architecture de commandes cohérente ; défaut isolé de `hidden` et valeurs de réglages peu exposées. |
| **Total** | **11/20** | **Acceptable — corrections significatives nécessaires.** |

Le score est une appréciation technique documentée, pas une certification WCAG ni un benchmark de performances.

## Détecteur déterministe

- Commande exécutée **une seule fois** : `node /Users/legoussejerome/.agents/skills/impeccable/scripts/detect.mjs --json index.html`.
- Exécution gérée par Portly, job `tmp_6ebd0851`, terminé en environ 7 s, code de sortie **0**.
- JSON brut conservé dans `detector.json` : `[]` (3 octets avec retour à la ligne).
- **0 résultat, 0 règle signalée, 0 localisation signalée**. Aucun faux positif du détecteur à examiner.
- **Scan DEGRADED** : `htmlparser2`, `css-select`, `css-tree`, `domutils` indisponibles. Le moteur est retombé sur des expressions régulières. Les propriétés CSS personnalisées, la correspondance des sélecteurs et le contraste calculé **ne sont pas évalués**. Ce résultat est un sous-dénombrement possible et ne démontre pas l’absence de défauts.

Message stderr conservé :

```text
impeccable detect: DEGRADED - HTML parser modules unavailable (htmlparser2, css-select, css-tree, domutils).
Falling back to regex matching. Custom properties, selector matching and computed contrast are NOT evaluated; findings are an undercount, not a clean bill of health.
```

## Preuves navigateur

Nouvel onglet CUA indépendant dans Codex In-app Browser. Première observation : rendu WebGL2 effectif, intitulé « WebGL2 · RGBA16F · ANGLE · v1.1.0 ». Aucun message warning/error dans la lecture des logs initiaux. Cela ne couvre pas tous les moteurs, toutes les cartes graphiques ni les branches d’erreur.

L’API `playwright.evaluate` disponible est explicitement **read-only**. Aucune mutation de titre ni injection de script n’a été tentée contre cette restriction. Aucun overlay Impeccable n’a été injecté ou présenté ; aucun serveur d’overlay n’a été lancé. Le signal de remplacement est composé des captures du navigateur, arbres AX, mesures DOM et lecture du code. Les captures sont présentes dans les sorties CUA de cette évaluation ; aucun fichier image supplémentaire n’est revendiqué.

| État | Mesures et observation |
|---|---|
| Desktop 1280 × 720, menu fermé | Document et canevas 1280 × 720. Rendu visible. Pause 51,8 × 32 px ; Options 88,8 × 28 px. |
| Desktop, Options ouvert | Menu : clientHeight 648 / scrollHeight 1342 ; clientWidth = scrollWidth = 287. Défilement vertical présent et utile. |
| Mobile 390 × 844, Options | Document scrollWidth 390. Menu x72..376, y52..826, largeur 304 ; clientWidth = scrollWidth = 287 ; clientHeight 772 / scrollHeight 1692. Aucun descendant ne déborde horizontalement. |
| Mobile 390 × 844, Options + Repères | Note x14..376, y476..828 ; menu x72..376, y52..826. Intersection de **304 × 350 px**. La capture montre les contrôles inférieurs masqués par la note. |
| Étroit 320 × 640, Options | Document scrollWidth 320. Menu x14..306, y52..622, largeur 292 ; clientWidth = scrollWidth = 275 ; clientHeight 568 / scrollHeight 1743. Pas de débordement horizontal. Le texte Spin se replie. |

Le changement de viewport émule les dimensions, **pas un téléphone tactile**. Les petites tailles mesurées sous ce pointeur de bureau ne prouvent pas un défaut tactile : le CSS `@media (pointer: coarse)` prévoit des hauteurs minimales de 44 px pour boutons, selects et sliders ; les labels des cases atteignent déjà 44 px sous 720 px. La branche tactile n’a pas été exécutée dans cette passe.

### Interactions clavier vérifiées

- Tab depuis la page donne le focus au canevas `#c`.
- Flèche droite sur le canevas fonctionne : l’URL de la vue passe à `yaw=0.3200` depuis 0.28.
- `O` ouvre Options ; `aria-expanded` devient `true` ; le focus passe à `#oCam` et son contour doré est visible.
- Escape ferme Options, `aria-expanded=false`, et rend le focus à `#gear`.
- Le canevas conserve un focus techniquement actif mais sans contour visible dans la capture, comme détaillé ci-dessous.

### Contrastes calculés

Calcul sRGB WCAG, depuis les valeurs CSS observées, avec composition alpha sur le fond noir. Les arrière-plans du canevas sont variables ; ces valeurs ne constituent pas un échantillonnage de chaque pixel de l’animation.

| Texte | Contraste |
|---|---:|
| Texte menu `#cfc8b8` sur le panneau `rgba(8,8,10,.96)` / noir | 12,04:1 |
| Titres du menu, opacity .7 | 6,17:1 |
| Aide du menu, opacity .85 | 8,78:1 |
| API, opacity .65 | 5,43:1 |
| Pause sur `#111` | 11,34:1 |
| Indication initiale `#ui`, opacity .4, sur noir | **2,61:1** |

## Défauts vérifiés par priorité

**Bilan retenu : P0 0 ; P1 3 ; P2 3 ; P3 0.** Les observations de taille tactile non exécutées sont exclues de ce décompte.

### [P1] Le focus du canevas n’est pas visible

- **Localisation :** `index.html:10`, `index.html:11`, `index.html:139`, `index.html:163`.
- **Catégorie :** Accessibilité ; WCAG 2.4.7 Focus visible.
- **Preuve :** `document.activeElement.id === 'c'`, rectangle `[0,0,1280,720]`, outline doré 2 px et outline-offset 3 px. Le contour est dessiné hors viewport ; html/body ont `overflow:hidden`. Capture du canevas au focus : aucun contour visible.
- **Impact :** l’utilisateur ne peut pas reconnaître visuellement qu’il contrôle maintenant la scène au clavier.
- **Correction :** contour intérieur spécifique au canevas, ou autre indicateur de focus visible dans ses limites.
- **Commande suggérée :** `$impeccable harden`.

### [P1] L’indication initiale ne possède pas un contraste suffisant

- **Localisation :** `index.html:13`, `index.html:16`, `index.html:276`, `index.html:5418`.
- **Catégorie :** Accessibilité ; WCAG 1.4.3 Contraste minimum.
- **Preuve :** texte 12 px `#cfc8b8`, opacity .4, soit environ `rgb(83,80,74)` et **2,61:1** sur noir. Le script le fait ensuite disparaître après 8 s, et le DOM mesuré avait opacity 0.
- **Impact :** la seule instruction visible hors menu est peu lisible au démarrage puis indisponible. L’aide au clavier est accessible dans Options, mais ne remédie pas au contraste de cette instruction.
- **Correction :** garantir au moins 4,5:1 sur une sous-couche stable, et permettre de retrouver facilement les instructions.
- **Commande suggérée :** `$impeccable clarify`.

### [P1] Les repères masquent une grande partie des options sur mobile

- **Localisation :** `index.html:29`, `index.html:116`, `index.html:263`.
- **Catégorie :** Responsive.
- **Déclencheur :** à 390 × 844, ouvrir Options puis activer « Repères horizon / ISCO ».
- **Preuve :** deux panneaux `position:fixed; z-index:10` ; le dernier dans le DOM recouvre le premier. Intersection mesurée **304 × 350 px**, corroborée par la capture.
- **Impact :** les réglages de Physique/Graphismes deviennent masqués par une seconde surface défilante ; le parcours exige de refermer les repères pour les voir.
- **Correction :** une seule surface de panneau sur écran étroit, ou présentation des repères dans le flux du menu ; éviter deux zones fixes concurrentes.
- **Commande suggérée :** `$impeccable adapt`.

### [P2] Un champ de secours vide apparaît avant toute demande de lien

- **Localisation :** `index.html:45`, `index.html:199`.
- **Catégorie :** Intégrité / Accessibilité.
- **Preuve :** `#linkRow.hidden === true` mais computed display `flex`, car `#menu .row {display:flex}` surclasse la règle de navigateur de l’attribut hidden. `#linkFallback` est affiché, vide, readonly, avec rectangle 255 × 22 px au desktop, et présent dans l’arbre AX « Lien de la vue ».
- **Impact :** un champ sans valeur ni explication introduit un arrêt de focus inutile et ressemble à une fonction inachevée.
- **Correction :** préserver `[hidden]` dans les règles des lignes, en conservant l’apparition du champ seulement lors du véritable fallback de copie.
- **Commande suggérée :** `$impeccable harden`.

### [P2] Les valeurs de plusieurs réglages scientifiques restent invisibles

- **Localisation :** `index.html:206`, `index.html:229`, `index.html:230`, `index.html:231`, `index.html:240`, `index.html:241`, `index.html:242`.
- **Catégorie :** Intégrité / lisibilité des contrôles.
- **Preuve :** les valeurs numériques sont exposées par les sliders natifs à l’AX, mais seul « Exposition » possède un `<output>` visible et un `aria-valuetext` en EV. Le spin, l’échelle, le nombre de pas et le champ de vision sont présentés visuellement par une position de curseur.
- **Impact :** une personne qui explore puis reproduit une configuration doit estimer la valeur au lieu de pouvoir la lire.
- **Correction :** ajouter des sorties de valeur compactes et les unités utiles ; conserver les sliders natifs.
- **Commande suggérée :** `$impeccable clarify`.

### [P2] La palette répétée n’a pas de source de vérité

- **Localisation :** bloc CSS `index.html:9`, notamment `index.html:15`, `index.html:22`, `index.html:34`, `index.html:51`, `index.html:56`, `index.html:71`, `index.html:83`, `index.html:99`, `index.html:120`, `index.html:135`, `index.html:141`.
- **Catégorie :** Theming.
- **Preuve :** répétition de `#cfc8b8`, `rgba(207,200,184,...)`, fonds sombres et couleur d’accent ; pas de variables CSS pour ces rôles.
- **Impact :** corriger les contrastes et faire évoluer la palette exige des modifications dispersées, favorisant la dérive entre surfaces.
- **Correction :** centraliser texte, fond de panneau, contrôle, bordure, accent et focus. Ne pas introduire un thème clair sans besoin produit.
- **Commande suggérée :** `$impeccable document`, puis extraction ciblée lors d’un travail d’implémentation.

## Points positifs et faux positifs écartés

- Canevas nommé ; boutons natifs ; selects et sliders correctement labellisés ; région Options nommée ; états ARIA d’ouverture et de pause ; status live pour les notifications.
- L’ouverture Options transfère le focus et Escape le restitue. Les raccourcis globaux évitent les inputs, selects et boutons (`index.html:5118`).
- Le mode réduit ne repose pas uniquement sur la suppression des transitions CSS : le JS initialise la pause depuis la préférence (`index.html:3190`) et supprime l’introduction (`index.html:3370`). Ce comportement n’a pas été rejoué avec une préférence système forcée.
- Les dimensions étroites n’introduisent aucun débordement horizontal de panneau dans les états mesurés.
- La taille des cases seules (13 × 13 px) n’est pas la taille de la cible effective : leurs labels sont cliquables, et atteignent 44 px sur écran étroit. Ne pas signaler un faux échec de cible sur cette seule mesure.
- La scène possède une branche de récupération dédiée et un focus vers Réessayer (`index.html:4820`). Aucune perte de contexte GPU n’a été forcée ; cette branche est vérifiée dans le code seulement.
- `index.html` 220 360 octets et `stars.js` 331 334 octets, soit 551 694 octets source au total. Aucun framework ni images distantes à chargement différé ne sont présents dans cette cible. Ce poids ne prouve pas un temps de chargement ni un nombre de FPS.
- Le rendu continue à calculer des images en pause pour son accumulation temporelle : ce constat de code n’est pas présenté comme un défaut de performance sans profilage.

## Actions recommandées

1. `$impeccable harden` : focus intérieur du canevas et respect de l’attribut hidden.
2. `$impeccable adapt` : une seule composition de panneau utile sur écran étroit.
3. `$impeccable clarify` : instructions contrastées, valeurs et unités des sliders.
4. `$impeccable document` : rôles de couleur communs à formaliser.
5. `$impeccable polish` : contrôle final des détails après les corrections.

## Notes d’exécution

- Aucun fichier de l’application modifié par B ; seuls les artefacts d’audit sont écrits.
- `.impeccable/critique/ignore.md` absent ; aucune exclusion appliquée. Le parent a déjà exécuté context.mjs ; B ne le répète pas.
- Le détecteur n’a pas été relancé malgré son mode dégradé.
- Premier appel Portly dans le sandbox : `kLSNoExecutableErr`. L’appel avec l’escalade autorisée `portly` fonctionne. Aucun contournement hors Portly.
- Serveur 4187 créé et maintenu par le parent ; B ne l’arrête pas. Job détecteur terminé, aucun processus B supplémentaire.
- Browser visibility inchangée, travail en arrière-plan ; aucun onglet « Human » ni overlay revendiqué.
- Viewport rétabli après la passe 320 px. Repères désactivés après reproduction. L’orbite testée modifie seulement l’URL de l’onglet indépendant ; pas de modification de code.
- Validation couverte : desktop 1280×720, narrow 390×844 et 320×640, clavier, DOM/AX, console initiale, sources. Non couverts : matériel tactile, zoom texte 200 %, autres moteurs, HDR/WebGPU, mesures GPU/réseau, perte de contexte forcée.
