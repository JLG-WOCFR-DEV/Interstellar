# MATIERE — MA1 à MA6

Fiches et suite : [MATIERE](../roadmap/MATIERE.md). GTX 1070, Linux, Vulkan ;
Chromium headless-shell pour le web, sway headless isolé pour gpui.
22 décembre 2026.

![Vues rapprochées](matiere.webp)

De gauche à droite : dans le gaz, survol (13 s), au bord, survol (21 s),
arrivée à la planète, ras des vagues, mer de nuages, vue large. Images du
moteur Rust, 16 images accumulées, sans retouche.

## Coût

Temps GPU à 1280 × 720, `scene_views` (`BENCH=1 FRAMES=16`), pilote de qualité
arrêté :

| Vue | Temps |
| --- | ---: |
| Vue large, au repos (cache) | 1,0 ms |
| Planète, globe entier | 8 ms |
| Au bord | 27 ms |
| Dans le gaz | 31 ms |
| Survol, trois instants | 31 à 45 ms |
| Mer de nuages | 41 ms |
| Arrivée à la planète | 43 ms |
| Ras des vagues | 47 ms |

**Les vues rapprochées coûtent plus cher qu'avant** : la vue « dans le gaz »
prenait environ 20 ms avec l'ancienne nappe. Le tracé de Kerr seul est passé de
16,7 à 12,5 ms, ce qui n'absorbe pas le volume. Le pilote baisse donc la
résolution en mouvement ; l'application native tient 39 à 61 i/s dans ces plans.
C'est l'objet de MA7.

Première image, cache de shaders du pilote vide : JS 9,5 → 3,3 s ;
Rust/WASM 33,5 → 3,3 s. Les autres scènes se compilent ensuite en arrière-plan
(jusqu'à 25 s pour la variante générale) ; l'image précédente reste affichée si
on y va avant.

## Défauts d'image trouvés et corrigés

| Défaut | Cause | Correction |
| --- | --- | --- |
| Filaments déchirés à l'arrêt | Le cache échantillonnait la nappe autrement que le tracé direct | Mêmes runs dans le cache : écart 5,4 → 0,30 (RMSE sur 255) |
| Plumes, coutures dans la bande avant | Points de lecture liés aux pas d'intégration | Runs bornés au bord du disque et aux strates |
| Trame sur les volutes | Décalage tiré par pixel | Premier échantillon sur des sphères autour de la caméra |
| Briques vues d'en haut | Première sphère plus loin que l'épaisseur du gaz | Échantillons à hauteurs fixes quand le rayon plonge |
| Disque absent sur certains rayons | `break` quand la traversée tombe à mi-pas | `continue` |
| Rayure sur l'océan vu d'orbite | Mur de vague plus fin que le pixel | Relief et écume pondérés par l'empreinte du pixel |

## Défauts d'état corrigés (audit)

1. Image noire après un redimensionnement en pause.
2. Caméra géodésique sous l'horizon après un changement de spin.
3. Caméra de la planète à travers l'horizon, orbite à travers la planète.
4. Anciennes étoiles gardées par le cache de rayons.
5. Ciel et tables non rechargés après une perte du GPU (gpui).
6. Inertie d'une caméra inactive qui empêchait la convergence.
7. Preset « Plongée » qui ne plongeait jamais.
8. Temps propre nul dans l'ergosphère.
9. HDR annoncé mais absent (Rust/WASM). Le canvas passe maintenant en
   `rgba16float` étendu ; rendu non jugé sur un écran HDR.
10. Films qui sautaient au retour d'un onglet caché.
11. Deux cuissons du ciel en concurrence : la plus lente gagnait.
12. Saut de la caméra à deux doigts, pas de pincement (Rust/WASM).
13. Molette en caméra libre qui changeait une distance cachée.
14. Liens partagés et réglages du Soleil perdus (JS).
15. Raccourcis actifs avec Ctrl ou derrière l'aide (Rust/WASM).
16. Glisser en pause : vitesse jamais amortie. Trouvé par les tests au hasard.

## Contrôles

| Contrôle | Résultat |
| --- | --- |
| `npm run verify` | ok |
| `cargo test -p gargantua-core` | 19/19, dont les parcours tirés au hasard |
| `cargo test -p gargantua-wgpu --release` | 11/11 |
| Tests GPU JS (17 scripts), `test-web-wasm`, `test-navigator` | tous ok |
| Référence Kerr | écart maximal 0,00297 rad, limite 0,003 inchangée |
| Style Physique | aucune matière en volume, nappe grise |

Tests adaptés, sans changement de seuil : `test-ray-cache` (une vue proche ne
doit pas construire le cache) ; `test-gpu-kerr` (cible du rayon témoin et place
de la sonde, le gaz proche étant opaque plus tôt) ; `test-webgpu-startup`
(pipelines compilés à la demande).
