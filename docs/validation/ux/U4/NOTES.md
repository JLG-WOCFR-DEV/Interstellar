# U4 — réglages hiérarchisés

Lot / sous-lot : U4
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html : `d81662e0483459728565529fa38e15cc65c7689154c9292f8cbf324a4ea90894`
Défaut : Options = inventaire moteur, aide 10 px, tout au même niveau
Hypothèse retenue : un panneau linéaire + `<details>` natifs, pas quatre onglets. Premier niveau = Vue, Image, Garder, Physique.
Fichiers : `index.html` (menu, tokens, focus `oPreset`, toasts de vue) ; tests v1/s1/view-link/u4
Commandes : check `tmp_9eb88b54` ; app `tmp_70feac78` (u4/u3/qualité OK, view-link corrigé) ; view-link `tmp_3e3963d8` ; confirmation `tmp_16cc649d`
Navigateur : Chromium Playwright WebGL2, 1280×720 et 390×844
Statut : validé localement
Limites : `test:v1` et `test:s1-compare` non relancés en entier ; observation 5 personnes **non réalisée** ; détecteur Impeccable `[]` en mode **dégradé** ; U1 masque toujours ouvert
Prochaine action unique : U5 — comparaison et panneaux mobile (BUG-06/07)
Temps : tokens non mesurés
Nettoyage : jobs temporaires terminés

## Comportement

Sans ouvrir Caméra / Modèle / Graphismes / Aide : choisir une vue, régler l’exposition, capturer ou copier le lien. Échelle et pas n’apparaissent qu’en qualité Perso. Tous les anciens contrôles restent dans un details. Focus d’ouverture : `#oPreset`. « Vue Gargantua » remplace « Preset Gargantua ».

## Preuves

- `BRIEF.md` inventaire
- `menu-1280.png`, `menu-390.png`, `menu-200pct.png`
- `u4-menu.log`, `check.log`, `detector.json` (dégradé, pas une preuve de propreté)
