# Socle scientifique et comparaison

[Feuille de route active](../../ROADMAP.md) · [Conventions](CONTEXTE.md) · [Méthode](EXECUTION-IA.md)

## Chemin vers les prochains jalons

- **J1 est livré.** La V1 WebGL2 reste figée. Les développements en cours visent WebGPU.
  W0 a validé le fonctionnement sur matériel et clôt M3 pour le périmètre testé.
- **J2 commence par [R2](RADIATIF.md#r2)**. Comparer le modèle thermique à l’oracle
  sur des valeurs fixes avant de modifier le style Physique. Garder des témoins en Cinéma.
  R2 permet de lancer R3 (convergence) et de décider K2 (terminaison des rayons).
  Après K3 et K4, confronter coût et précision dans K5, puis consigner les limites dans R5.
- **J3 vise deux vues comparables.** C0 peut définir les invariants dès maintenant.
  C1 et C2 isolent les deux images et leurs réglages. C4 attend C3 et R5 avant
  d’afficher des explications physiques. C5 et la revalidation des contrôles clôturent J3.
- **PS0** prépare une comparaison externe indépendante des changements de couleur.
  Identifier les différences de caméra, de géométrie et d’unités avant d’attribuer
  un écart au solveur. Les lots PS restent distincts des tests locaux du moteur.

## Lots du socle

M0 à M3, K0, K1, R0 et R1 sont **validés** ([preuve](../validation/README.md)). R4 (SDR) et S0/S1/S2 (V1) sont également validés ; les autres lots restent ouverts pour la suite. Les dépendances
indiquent quand commencer l'implémentation ; préparer une fixture ou consulter
une référence ciblée peut précéder leur fermeture. K2 se ferme par une décision
étayée, y compris « non retenu », sans faire passer cette décision pour un gain.

| ID | Livrable | Effort | Tokens estimés | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [M0](MESURES.md#m0) | Référence et preuves | S | 3–5k | — | Très élevé | Validé |
| [M1](MESURES.md#m1) | Fixtures et temps déterministes | M | 6–10k | M0 | Très élevé | Validé |
| [M2](MESURES.md#m2) | Mesures radiance, coût et statuts | M | 5–9k | M1 | Très élevé | Validé |
| [M3](MESURES.md#m3) | Validation WebGPU matérielle | S | 3–6k | M0 ; matériel | Conditionnel | Validé par W0 ([preuve](../validation/W0.md)) |
| [K0](KERR.md#k0) | Diagnostic Kerr émissif | M | 6–10k | M2 | Très élevé | Validé |
| [K1](KERR.md#k1) | Intégration et événements ciblés | L | 10–18k | K0 | Élevé | Validé |
| [K2](KERR.md#k2) | Étude de terminaison émissive sûre | L | 12–22k | K0, R2 | Conditionnel | À faire |
| [K3](KERR.md#k3) | Profils précision/budget | M | 6–10k | K1 ; décision K2 | Élevé | À faire |
| [K4](KERR.md#k4) | Qualité automatique et mouvement | M | 6–10k | K3 | Élevé | À faire |
| [K5](KERR.md#k5) | Bilan Kerr à qualité comparable | M | 4–7k | K4, R3, R4 | Élevé | À faire |
| [R0](RADIATIF.md#r0) | Contrat radiométrique | M | 4–7k | M0 | Très élevé | Validé |
| [R1](RADIATIF.md#r1) | Transfert Physique commun à spin nul | M | 6–10k | R0, M1 | Élevé | Validé |
| [R2](RADIATIF.md#r2) | Couleur thermique contrôlée | L | 12–20k | R1 | Élevé | À faire |
| [R3](RADIATIF.md#r3) | Convergence du disque texturé | L | 8–14k | R2, M2 | Très élevé | À faire |
| [R4](RADIATIF.md#r4) | Exposition, détails et effets | M | 8–14k | M2 | Élevé | Validé SDR / V1 |
| [R5](RADIATIF.md#r5) | Validation et documentation P4 | M | 6–10k | R3, R4, K5 | Élevé | À faire |
| [C0](COMPARAISON.md#c0) | Contrat de comparaison | M | 4–7k | M1, R0 | Très élevé | À faire |
| [C1](COMPARAISON.md#c1) | Deux images complètes | L | 10–18k | C0, R1 | Élevé | À faire |
| [C2](COMPARAISON.md#c2) | Post-traitement et navigation isolés | M | 6–10k | C1, R4 | Élevé | À faire |
| [C3](COMPARAISON.md#c3) | Repères horizon et ISCO | M | 6–10k | C2 | Moyen | À faire |
| [C4](COMPARAISON.md#c4) | Région photonique et explications | M | 5–9k | C3, R5 | Élevé | À faire |
| [C5](COMPARAISON.md#c5) | Presets, liens et captures | M | 8–12k | C2, C4 | Élevé | À faire |
| [S0](LIVRAISON.md#s0) | Pannes et ressources GPU | M | 6–10k | M1 | Élevé | Validé V1 |
| [S1](LIVRAISON.md#s1) | Contrôles, tactile et accessibilité | M | 6–10k | M1 ; C2 si comparaison | Élevé | Validé mode simple |
| [S2](LIVRAISON.md#s2) | Intégration et livraison | M | 4–7k | S0, S1 ; critères du jalon | Élevé | Validé J1 |

## Trois définitions explicites de « fini »

| Jalon | Travail requis | Ce que l'on peut annoncer | Ce qui reste ouvert |
| --- | --- | --- | --- |
| J1 — contemplation consolidée | M0/M1/M2/K0, R4, S0/S1/S2 en mode simple | Version autonome stable sur la plateforme testée, image et contrôles vérifiés | Modèle Physique partiel, deux vues complètes, optimisations Kerr non prouvées |
| J2 — P4 et Kerr documentés | J1 + R0–R5 et K1–K5 ; décision M3 explicite | Modèle du disque défini et convergent dans son domaine ; compromis Kerr quantifié | P5 ; portabilité sur les GPU non testés et expériences avancées |
| J3 — pédagogique complète | J2 + C0–C5, S0/S1/S2 revalidés sur la comparaison | Deux vues comparables, repères corrects, liens/presets reproductibles | Limites scientifiques déclarées et éventuelles plateformes non testées |

Choix utilisateur : livrer J1 comme V1, sans attendre J2/J3. J1 est terminé ;
J2 et J3 restent des évolutions possibles, sans nouveau lancement implicite.
La [validation matérielle W0](../validation/W0.md) précise les configurations couvertes.

## Étalonner les solveurs contre PhysStudio

[PhysStudio](https://github.com/zju3dv/PhysStudio) (Apache-2.0, révision `70338d9`) sert d’**étalon hors ligne**, jamais de dépendance : aucun code ni aucune image de PhysStudio n’entre dans ce dépôt.
Son module `black_holes` intègre les géodésiques de Kerr dans `geodesic.cu`. Il tourne sur le PC Windows (RTX 4080, WSL2, environnement `physstudio-bh`), vérifié le 16 décembre 2026.
Commande : `python -m black_holes.harness --output outputs/lensing --gpu 0` (corona 9 s, caustic 8 s, binary 12 s, 1920 × 1080 à 24 i/s, 0,03 à 0,06 s par image).

Côté Gargantua, les grandeurs comparées viennent de `shaders/wgsl/scene.wgsl` : intégration Kerr (`kerrFlow`, `kerrRK4`, `launchPhoton`, `kerrCarterQ`), rayons caractéristiques (`rHorizon`, `rPhoton`, `diskIn`) et décalage spectral du disque (`diskG`). La vue scientifique d’ordre d’image (`scienceView`, `u.fx.x = 2`, `?view=order`) n’existe que sur la branche `perf/ray-cache` (commit `f3fb0c2`) : la porter sur `main` avant PS2. L’oracle double précision `tools/physics-reference.js` tranche quand les deux rendus divergent. Les scènes passent par `tools/fixtures.js` et `tools/browser-harness.js`.

**Alignement des paramètres.** Gargantua travaille en `Rs = 2M = 1` (`a = a★/2`, voir [CONTEXTE](CONTEXTE.md)), avec y pour axe de spin et un bord externe à 9 Rs. Relever le bord interne via `diskIn()`. Il vaut 3 Rs à spin nul et dépend du spin en Kerr. Relever dans la configuration du harness PhysStudio le spin a★, l’inclinaison, les rayons du disque, la distance et le champ de la caméra de la scène `corona`, puis convertir les longueurs (`r[Rs] = r[M] / 2` si PhysStudio travaille en unités de M, à vérifier). Rendre Gargantua en style Physique. Pour PS3, relever séparément le décalage brut et la valeur affichée, car `diskG` borne le décalage entre 0,18 et 2,15 lorsque le Doppler est activé. Couper bloom, tone mapping filmique et post-traitements, et fixer l’exposition linéaire, comme pour `tools/compare-table-image.js`.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| PS0 | Fiche d’alignement `corona` : paramètres PhysStudio, conversion d’unités, fixture Gargantua équivalente | S | — | Très élevé | À faire |
| PS1 | Ombre : diamètre horizontal et vertical, décalage du centre (asymétrie Kerr) | M | PS0 | Très élevé | À faire |
| PS2 | Anneau de photons secondaire : rayon et épaisseur de l’image d’ordre 1, isolée par la vue ordre d’image, une fois portée sur `main` | M | PS1 | Élevé | À faire |
| PS3 | Disque : rapport de luminance côtés approchant/fuyant (beaming) et g extrêmes, en style Physique | M | PS0 | Élevé | À faire |
| PS4 | Lentille du fond : déviation des étoiles repérées sur un anneau de rayons d’impact | M | PS0 | Moyen | À faire |
| PS5 | Extension à `caustic` et `binary` si `corona` passe | S–M | PS1–PS4 | Moyen | Conditionnel |

**Protocole.**

1. PC : lancer le harness à la révision `70338d9`, extraire une image fixe de `corona` (instant noté), relever la somme SHA-256 de la séquence. Les images restent dans `outputs/lensing` sur le PC.
2. Mac ou Linux, en mode sans fenêtre, rendre la fixture alignée en 1920 × 1080 par `tools/browser-harness.js`, au temps et au nombre de pas fixés, style Physique, exposition linéaire.
3. Mesures, des deux côtés avec le même script : profils radiaux depuis le centre de l’ombre, bord de l’ombre au seuil de 50 % du plateau, rayon de l’anneau d’ordre 1, rapport des flux intégrés dans deux secteurs symétriques du disque, position des étoiles repérées. Différence d’images normalisée en complément visuel, jamais comme seul critère.
4. Contrôle analytique à a★ = 0 : rayon apparent de l’ombre `3√3 M` (≈ 2,598 Rs) pour un observateur lointain. Si les deux rendus divergent de la référence, vérifier la distance de l’observateur, la projection et les unités avant de conclure.

**Critère de sortie (tolérances proposées, à calibrer en PS0).** Sur `corona` : diamètre de l’ombre à 1 % ou 2 px près, décalage du centre à 2 px près, rayon de l’anneau secondaire à 2 px près, rapport de beaming à 10 % près, médiane de déviation des étoiles ≤ 2 px. Un écart hors tolérance se ferme par une cause identifiée et documentée, par exemple un modèle d’émission ou une convention de caméra différents. On ne relâche pas un seuil pour faire passer la mesure.

**Résultats.** `docs/validation/PS.md` (une ligne par mesure : valeur PhysStudio, valeur Gargantua, écart, tolérance, verdict) et `docs/validation/ps.json`. Y noter la révision PhysStudio, le commit Gargantua, le matériel des deux côtés et les sommes SHA-256 des images de référence, sans les images elles-mêmes.

## Expériences optionnelles

X0 a fait l’objet d’une étude documentaire. X1 à X3 sont différés. X4 est abandonné au profit de N3, en local.
Leur budget concerne l’essai décrit, pas une intégration complète en production.

| ID | Étude | Effort | Tokens estimés | Déclencheur/dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [X0](VGPU.md#x0) | Prototype de tests vgpu/Node | M | 4–8k | M1, M2 | À mesurer | Essai à faire |
| [X1](EXPERIENCES.md#x1) | Autre chemin de calcul Kerr | XL | 25–45k | K5 ; limite démontrée | Incertain | Différé |
| [X2](EXPERIENCES.md#x2) | Échantillonnage/reprojection temporelle | XL | 20–35k | K4, M2 | Incertain | Différé |
| [X3](EXPERIENCES.md#x3) | Validation HDR/PQ | M | 6–12k | R4 ; écran adapté | Conditionnel | Différé |
| [X4](EXPERIENCES.md#x4) | CI minimale | M | 4–7k | M1, M2 | Selon fréquence | Abandonné : pas de CI hébergée (payante) ; vérification locale N3 |

## Budget IA : comment lire les chiffres

Les fourchettes sont des **estimations de planification**, pas des consommations
mesurées ni des garanties. `k = 1 000 tokens`. Elles couvrent lectures ciblées,
raisonnement, changements, une correction normale et compte rendu ; les coûts
réels dépendent notamment du contexte retransmis et de l'outil utilisé.

Effort S : correction/diagnostic limité ; M : plusieurs composants avec contrat ;
L : invariants, convergence ou pipeline ; XL : recherche/architecture.
Raisonnement courant pour S/M, approfondi pour les décisions physiques et L/XL.
La colonne rendement est qualitative : bénéfice attendu par rapport à l'effort,
à réviser sur les mesures ; ce n'est pas un score calculé.

## Enveloppes cumulées du plan initial

Ces chiffres incluent des lots déjà terminés. Ils ne mesurent ni le travail restant,
ni les ajouts de décembre. Ils excluent les lots PS et la nébuleuse.

| Périmètre | Budget nominal | Commentaire |
| --- | --- | --- |
| Première tranche | 20–34k | Mesurer puis réestimer avant les travaux coûteux |
| Jalon contemplatif minimal | 44–75k | Consolidation de l’existant, sans promettre P4/P5 achevés |
| Socle entier | 160–275k | Comprend les études/décisions prévues ; aucune expérience X incluse |
| Expériences X0–X4 | 59–107k | Somme indicative si toutes sont étudiées ; pas une recommandation |

Avec une réserve de 25–40 %, prévoir **200–385k** pour le socle complet.
Les périmètres ci-dessus se recouvrent : ne pas additionner première tranche,
jalon contemplatif et socle. Attente matérielle et nouvelles architectures
après X1/X2 sont exclues. Recalibrer avec le coût réellement observé sur M0–K0 ;
aucune estimation actuelle ne justifie un changement sans validation.
