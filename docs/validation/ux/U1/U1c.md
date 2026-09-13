# U1.c — contrôle d'images, statut final

Lot / sous-lot : U1.c
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603` au lancement, working tree dirty
Commande : `GPU_ARGS=--use-angle=metal REPORT=docs/validation/ux/U1/c-v1-render.json OUTPUT_DIR=artifacts/ux-u1c npm run test:v1-render`
Job Portly : `tmp_c4b68e80`, 26 s, exit 1
Seuils : inchangés (résolution RMSE < 12 et hotFrac < 0,06 ; répétition RMSE ≤ 0,1 et max ≤ 1 ; parité API RMSE < 2)
Filtrage `VIEW=` : ajouté, non utilisé pour cette batterie (7 vues par défaut)
Statut final (premier passage) : **FAILED** — parité WebGL2/WebGPU `schwarzschild-far` RMSE 9,25 (seuil 2)

Retest après `warmGL2()` : **passed**. Voir [U1c-parity.md](U1c-parity.md). Seuils inchangés. `c-v1-render.json` `status` = `passed`. `schwarzschild-far` cross-API RMSE 0,68 (max 2).

## Ce qui a passé

Les sept vues, aux deux API, ont passé accord 320↔640 et répétition exacte. Portraits mean > 1. Pas de masque rectiligne gauche/droite dans ces 320/640.

Le rapport partiel est dans `c-v1-render.json` (`status` / `failed` / `current`). Les PPM restent dans `artifacts/ux-u1c/` (non versionnés).

## Échec

`effects API parity schwarzschild-far` RMSE 9,25, max 216, hotFrac 0,011.

Captures inspectées :

- `c-webgl2-sch-far-320.png` / `640.png` — disque complet, cavité Cinéma sombre, anneau en tirets
- `c-webgpu-sch-far-320.png` / `640.png` — disque complet, enroulement plus lisible, anneau fin

Ce n’est pas le masque Metal 1280 de U1.a. Les deux API montrent un disque entier à 320/640 ; elles ne sont pas identiques. Le seuil de parité n’a pas été assoupli.

## Limites

- Batterie limitée à 320/180 et 640/360, comme le script (le 1280 Metal est U1.b)
- PPM d’artefacts non commitées
- Cause du écart Cinéma WebGL2/WebGPU : corrigée au retest, voir [U1c-parity.md](U1c-parity.md)
