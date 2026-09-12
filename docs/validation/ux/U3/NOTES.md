# U3 — accès, masquage, aide

Lot / sous-lot : U3 (BUG-04, BUG-05, BUG-08)
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html : `ae5c24cd69fdd6fdc3d93f2c04360127f494d9e9b235854265c5e80325ea5c64`
Défauts : `#linkRow[hidden]` restait en flex ; contour canvas hors viewport ; hint 2,61:1 puis disparu
Hypothèse retenue : spécificité CSS `#menu .row` ; `outline-offset: 3px` hors 100vw ; texte pâle sans plaque, opacity 0 à 8 s
Fichiers : `index.html` (CSS `#linkRow[hidden]`, `canvas:focus-visible`, `#ui`, `showLinkFallback`, `syncCanvasDescription`) ; `tools/test-u3-access.js`
Commandes : `tmp_5b9d1376` check+test ; `tmp_623252d7` captures exit 0
Navigateur : Chromium Playwright, WebGL2, 1280×720 puis 390×844, DPR 1
Statut : validé localement
Limites : pas de `test:v1` complet ; pas de téléphone réel ni lecteur d’écran ; détecteur Impeccable toujours dégradé ; aide Options encore en 10 px (U4)
Prochaine action unique : U4 — hiérarchie des réglages sur l’identité actuelle ; les groupes Vues/Caméra/Lumière/Comprendre restent une direction à éprouver
Temps : ~4 s par job ; tokens non mesurés
Nettoyage : jobs temporaires terminés

## Comportement

- **BUG-04 :** `#menu #linkRow[hidden] { display: none }`. Tab ne voit pas le champ. Un refus clipboard ouvre Options, affiche le lien, focus dans le champ.
- **BUG-05 :** `canvas:focus-visible { outline-offset: -3px }`. Première Tab → canvas ; contour intérieur à 1280 et 390.
- **BUG-08 :** hint sur plaque `#141318` / `#e8e2d4` (contraste mesuré 14,3:1). Zoom molette ou pincer selon `pointer`. Après 8 s, texte compact durable (O options · R recentrer · zoom). `aria-label` du canvas décrit métrique, caméra et commandes, pas à chaque frame. Comparaison : `#splitLab` n’est plus `aria-hidden`.

Mouvement réduit, pause JS et absence d’intro forcée inchangés.

## Preuves

- `u3-access.log` : hiddenDisplay none, contrast 14,31, offset -3px
- `focus-canvas-1280.png` : contour intérieur + hint lisible
- `focus-canvas-390.png` : contour intérieur + aide durable
- `check.log` : exit 0
