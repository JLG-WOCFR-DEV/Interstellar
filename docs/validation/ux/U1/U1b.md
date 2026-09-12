# U1.b — cause du masque et correction bornée

Lot / sous-lot : U1.b
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html : `de8fa95f8e227cc2b679cc0c123fe2fb9a18da682e7f55acb4eae3a0ecfcf6bc`
Défaut : masque rectiligne Metal 1280×720, bloom allumé
Hypothèse retenue : lucioles Inf dans l’extracteur de bloom (RGBA16F) → NaN dans ACES → noir au centre. La scène sans bloom est saine.
Hypothèse éliminée : masquer le défaut en éteignant le bloom
Fichiers : `shaders/glsl/bright.glsl`, `shaders/wgsl/bright.wgsl`, copies embarquées dans `index.html`
Commandes : bloom off `tmp_62b12d93` ; clamp + 1280 `tmp_9c648748` ; 1280+640 `tmp_0201d52e`
Navigateur : Chromium 153, ANGLE Metal M4, WebGL2/SDR, DPR 1, quality medium, bloom on après correction
Statut : cause démontrée et fixture 1280 Metal passante ; U1.c (batterie d’images) toujours INCOMPLET
Limites : `test:v1-render` non relancé ; WebGPU non recapturé visuellement ; 7 vues / 2 résolutions non rejouées
Prochaine action unique : U1.c — contrôle d’images avec statut final explicite, sans alléger les seuils
Temps : tokens non mesurés
Nettoyage : jobs temporaires terminés

## Facteur unique

Même fixture U1.a, 1280×720 Metal, **seul** `bloom=0`.

| Cas | Bloom | Trou | Centre mean | Preuve |
|---|---|---|---:|---|
| Avant (U1.a) | on | **oui** | **0** | `metal-medium-1280x720-dpr1-app.png` |
| Facteur | off | non | 78,6 | `metal-bloomoff-1280x720-dpr1-app.png` |
| Après clamp | on | non | 79,0 | `clamp-medium-1280x720-dpr1-app.png` |
| 640×360 clamp | on | non | — | `clamp-medium-640x360-dpr1-*.png` |

Correction : `clamp(col, 0, 32)` dans l’extracteur Karis, GLSL et WGSL. Ce n’est pas une extinction du bloom.

Le contrôle global d’images reste **INCOMPLET** (timeout historique 600 s). UX1 n’est pas validé visuellement tant que U1.c n’a pas un statut final.
