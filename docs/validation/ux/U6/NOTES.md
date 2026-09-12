# U6 — trois explorations réversibles

Lot / sous-lot : U6
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html : `b8182614dff779488d64c2f02e794625aa096d634244de5c26f2e2dacfcf201d`
Défaut : les boutons de leçon changeaient la métrique sans question, sans bascule, sans retour
Hypothèse retenue : instantané à la première entrée ; Revenir restaure cet instantané même si le visiteur a bougé ; exposition et effets hors pose d’exploration inchangés
Fichiers : `index.html` (`EXPLORE`, `startExplore`, `toggleExplore`, `exitExplore`) ; `tools/test-u6-explore.js`
Commandes : `tmp_0ac7440a` check + test exit 0
Statut : validé localement
Limites : pas d’onboarding ; pas d’élargissement d’URL U2.a ; image de preuve avec RAF stubbé (pas une certif visuelle du disque) ; U1 masque ouvert
Prochaine action unique : U1.b — un facteur Metal du masque (U7 optionnel, U8 exige U1)
Temps : tokens non mesurés
Nettoyage : jobs temporaires terminés

## Contrat

Champs de pose : métrique, spin, comparaison, repères, Doppler, lentillage, style, caméra, yaw/pitch/dist, fov. Pas l’exposition, ni bloom, ni qualité.

Si le visiteur change la vue pendant l’exploration, **Revenir à ma vue** ignore ces changements et restitue l’instantané d’entrée.

| Exploration | Pose | Bascule |
|---|---|---|
| Disque au-dessus | Schwarzschild, Cinéma, pitch 0,35 | lentillage on/off |
| Côté plus lumineux | Kerr équatorial, Physique | Doppler on/off |
| Rotation | comparaison, spin 0 puis 0,6, Physique | rotation on/off |

## Preuves

- `explore-disk.png` : question, texte, Sans lentillage, Revenir
- `u6-explore.log` : dist restauré 17,5 ; Doppler off ; spin 0,6
