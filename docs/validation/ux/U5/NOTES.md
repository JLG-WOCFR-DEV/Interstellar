# U5 — comparaison et panneaux mobile

Lot / sous-lot : U5 (BUG-06, BUG-07)
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html : `5e0718762c46ac45f39fcbc6bbee8ba7c61b6da6d387c5d27a68985769aa5d92`
Défauts : note opaque sur Kerr en pile ; « Gauche/Droite » alors que les vues sont haut/bas ; pas de fermeture
Hypothèse retenue : un panneau principal à la fois ; texte d’explication distinct des repères dessinés ; noms Schwarzschild/Kerr, plus haut/bas en pile
Fichiers : `index.html` (`syncGuideNote`, `setGuideTextOpen`, `setMenuOpen`, `#guideClose`, `#guideChip`) ; `tools/test-u5-panels.js` ; `tools/test-s1-compare.js`
Commandes : check `tmp_035e6d15` ; panels `tmp_1e128cf3` ; s1-compare `tmp_c6dd9517` exit 0
Navigateur : Chromium 1280×720, 390×844 (DPR 2 tactile), 320×640, 844×390
Statut : validé localement
Limites : pas de téléphone réel ni Safari mobile ; `test:horizon-overlay` non relancé ; `test:v1` non relancé ; masque U1 ouvert
Prochaine action unique : U6 — trois explorations physiques réversibles
Temps : tokens non mesurés
Nettoyage : jobs temporaires terminés

## Comportement

- Ouvrir Options ferme le texte d’explication ; les repères (H) restent si cochés. Chip **Explication** le rouvre.
- **Fermer** masque le texte, pas les calques. Focus rendu au chip.
- En pile : « Schwarzschild (haut) » / « Kerr (bas) ». En côte à côte : les noms seuls. Plus de gauche/droite. Export déjà nommé Schwarzschild/Kerr.
- Note plus basse en pile (`max-height` 20vh) pour laisser le centre de Kerr visible.

## Preuves

- `guides-390x844.png`, `guides-1280x720.png`
- `u5-panels.log`, `u5-report.json`, `s1-compare.log`
