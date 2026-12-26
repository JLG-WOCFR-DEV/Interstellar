# Gargantua — roadmap détaillée et exécution par IA

La V2 utilise WebGPU et les shaders WGSL. Les lots W0–W2 couvrent la migration
et la validation matérielle. La V1 contemplative (J1) reste disponible dans
`legacy/` comme secours WebGL2. Le cache géodésique WebGPU, le chargement du
ciel et des tables en arrière-plan, et le bloom allégé sont livrés (F1, F2, F5).
L’image Cinéma intègre le disque filamentaire, le tone mapping filmique et le
preset Interstellar (I1–I3). La [V2.0.0](RELEASE_V2.md) ajoute la qualité
pilotée au temps GPU, le tracé de mouvement à résolution réduite, la nouvelle
interface et le cache compact Schwarzschild.
[Preuve matérielle V2](docs/validation/V2.md).
La [V2.1.0](RELEASE_V2_1.md) livre le chantier « Ciel physique » (E1–E6) :
étoiles ponctuelles lentillées, ciel en cubemap, Doppler du ciel, retard de
propagation sur le disque, catalogue HYG à V ≤ 9 et sonde optionnelle.

## Reprise en une minute

- **26 décembre 2026** — [Audit du vaisseau et du son](docs/validation/VAISSEAU.md).
  La poussée pilote les tuyères, le pupitre et les bruitages. Les arrivées à caméra
  fixe passent sous 16,7 ms à 720p sur GTX 1070. En rotation à 0,3 rad/s, elles dépassent encore ce budget.
  [Priorités proposées](#priorités-après-laudit) pour la prochaine itération.

- **V2.1.0 : livrée** (tag `v2.1.0`, fusionnée dans `main`) ; [notes](RELEASE_V2_1.md).
- **V2.0.0 : livrée** (tag `v2.0.0`) ; [notes](RELEASE_V2.md), [preuve](docs/validation/V2.md).
- **V1 : jalon J1 livré** ; [notes et limites](RELEASE_V1.md), [preuve](docs/validation/V1.md).
- R4 validé en SDR ; S0/S1/S2 validés pour le parcours contemplatif.
- Le développement nécessaire à la V1 est terminé. La suite scientifique commence
  par R2 ; les lots C et les expériences restent des évolutions ultérieures.
- Source de statut : la table de cet index. Fiches techniques liées par ID.
- Conventions et carte du code : [CONTEXTE](docs/roadmap/CONTEXTE.md).
- Travail économe en tokens : [EXECUTION-IA](docs/roadmap/EXECUTION-IA.md).
- `vgpu` : [avis et protocole X0](docs/roadmap/VGPU.md), optionnel, sans migration décidée.
- Historique P0–P4 : [archive](docs/roadmap/HISTORIQUE-2026-09-05.md), à ouvrir seulement si nécessaire.

Ne pas charger toutes les fiches dans une session : lire l'ID actif et les
résultats de ses dépendances. La roadmap entière sert à planifier, pas de prompt
à recopier à chaque changement.

## Ce qui est déjà fait et ce qui reste

| Ancienne priorité | État à `24d1e5b` | Suite précise |
| --- | --- | --- |
| P0 — stabilisation | Livrée, cas Kerr historique classé sans émission | S0 pour robustesse de fonctionnement |
| P1 — références/mesures | Livrées sur un domaine défini | M0–M3 pour répétabilité, radiance et couverture matérielle |
| P2 — styles | Réglage livré ; séparation des effets encore partielle | R0/R1 pour les conventions Physique |
| P3 — tables Schwarzschild | Livrées avec comparaisons | R3 pour leur cohérence avec le disque amélioré |
| P4 — disque/transfert | Flux et dalle corrigés ; spectre et convergence incomplets | R0–R5, avec dépendances Kerr |
| P5 — comparaison/pédagogie | Demi-images seulement | C0–C5 |
| Fluidité Kerr | Limitations reconnues, gain global non établi | K0–K5 |
| WebGPU matériel | Non validé ; SwiftShader passe les tests actuels | M3 ; ne pas bloquer tous les autres lots |

Les corrections existantes ne sont pas à refaire. Le détail des seuils acquis
et des preuves est dans CONTEXTE et la passation historique.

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

## Lots du socle

M0, M1, M2, K0, K1, R0 et R1 sont **validés** ([preuve](docs/validation/README.md)). R4 (SDR) et S0/S1/S2 (V1) sont également validés ; les autres lots restent ouverts pour la suite. Les dépendances
indiquent quand commencer l'implémentation ; préparer une fixture ou consulter
une référence ciblée peut précéder leur fermeture. K2 se ferme par une décision
étayée, y compris « non retenu », sans faire passer cette décision pour un gain.

| ID | Livrable | Effort | Tokens estimés | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [M0](docs/roadmap/MESURES.md#m0) | Référence et preuves | S | 3–5k | — | Très élevé | Validé |
| [M1](docs/roadmap/MESURES.md#m1) | Fixtures et temps déterministes | M | 6–10k | M0 | Très élevé | Validé |
| [M2](docs/roadmap/MESURES.md#m2) | Mesures radiance, coût et statuts | M | 5–9k | M1 | Très élevé | Validé |
| [M3](docs/roadmap/MESURES.md#m3) | Validation WebGPU matérielle | S | 3–6k | M0 ; matériel | Conditionnel | Validé par W0 ([preuve](docs/validation/W0.md)) |
| [K0](docs/roadmap/KERR.md#k0) | Diagnostic Kerr émissif | M | 6–10k | M2 | Très élevé | Validé |
| [K1](docs/roadmap/KERR.md#k1) | Intégration et événements ciblés | L | 10–18k | K0 | Élevé | Validé |
| [K2](docs/roadmap/KERR.md#k2) | Étude de terminaison émissive sûre | L | 12–22k | K0, R2 | Conditionnel | À faire |
| [K3](docs/roadmap/KERR.md#k3) | Profils précision/budget | M | 6–10k | K1 ; décision K2 | Élevé | À faire |
| [K4](docs/roadmap/KERR.md#k4) | Qualité automatique et mouvement | M | 6–10k | K3 | Élevé | À faire |
| [K5](docs/roadmap/KERR.md#k5) | Bilan Kerr à qualité comparable | M | 4–7k | K4, R3, R4 | Élevé | À faire |
| [R0](docs/roadmap/RADIATIF.md#r0) | Contrat radiométrique | M | 4–7k | M0 | Très élevé | Validé |
| [R1](docs/roadmap/RADIATIF.md#r1) | Transfert Physique commun à spin nul | M | 6–10k | R0, M1 | Élevé | Validé |
| [R2](docs/roadmap/RADIATIF.md#r2) | Couleur thermique contrôlée | L | 12–20k | R1 | Élevé | À faire |
| [R3](docs/roadmap/RADIATIF.md#r3) | Convergence du disque texturé | L | 8–14k | R2, M2 | Très élevé | À faire |
| [R4](docs/roadmap/RADIATIF.md#r4) | Exposition, détails et effets | M | 8–14k | M2 | Élevé | Validé SDR / V1 |
| [R5](docs/roadmap/RADIATIF.md#r5) | Validation et documentation P4 | M | 6–10k | R3, R4, K5 | Élevé | À faire |
| [C0](docs/roadmap/COMPARAISON.md#c0) | Contrat de comparaison | M | 4–7k | M1, R0 | Très élevé | À faire |
| [C1](docs/roadmap/COMPARAISON.md#c1) | Deux images complètes | L | 10–18k | C0, R1 | Élevé | À faire |
| [C2](docs/roadmap/COMPARAISON.md#c2) | Post-traitement et navigation isolés | M | 6–10k | C1, R4 | Élevé | À faire |
| [C3](docs/roadmap/COMPARAISON.md#c3) | Repères horizon et ISCO | M | 6–10k | C2 | Moyen | À faire |
| [C4](docs/roadmap/COMPARAISON.md#c4) | Région photonique et explications | M | 5–9k | C3, R5 | Élevé | À faire |
| [C5](docs/roadmap/COMPARAISON.md#c5) | Presets, liens et captures | M | 8–12k | C2, C4 | Élevé | À faire |
| [S0](docs/roadmap/LIVRAISON.md#s0) | Pannes et ressources GPU | M | 6–10k | M1 | Élevé | Validé V1 |
| [S1](docs/roadmap/LIVRAISON.md#s1) | Contrôles, tactile et accessibilité | M | 6–10k | M1 ; C2 si comparaison | Élevé | Validé mode simple |
| [S2](docs/roadmap/LIVRAISON.md#s2) | Intégration et livraison | M | 4–7k | S0, S1 ; critères du jalon | Élevé | Validé J1 |

## Fluidité et look Interstellar (octobre 2026)

Bilan, liste priorisée et fiches : [FLUIDITE-LOOK](docs/roadmap/FLUIDITE-LOOK.md).
Cahier des charges de la suite : [HANDOFF_CODEX.md](HANDOFF_CODEX.md).
Décision du 15 octobre 2026 : **WebGPU seul**, V1 WebGL2 figée en secours ([chantier W](docs/roadmap/FLUIDITE-LOOK.md#4-chantier-w--webgpu-seul-décision-du-15-octobre-2026)).
Ordre initial (W0 → W2, I1, F5 livrés) ; la suite est planifiée dans **Finalisation V2** ci-dessous.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| [F0](docs/roadmap/FLUIDITE-LOOK.md#f0--cache-géodésique--livré-webgl2) | Cache géodésique WebGL2, image figée | L | V1 | Très élevé | Validé WebGL2 ([preuve](docs/validation/F0.md)) |
| F1 | Port WGSL/WebGPU du cache | M | F0 | Élevé | Validé ([preuve](docs/validation/F1.md)) |
| F2 | Démarrage sans gel (Worker, IndexedDB) | M | — | Très élevé | Validé ([preuve](docs/validation/F2.md)) |
| F3 | Pilote de qualité au temps GPU | M | F0 | Très élevé | Validé avec limite SwiftShader ([preuve](docs/validation/F3.md)) |
| F4 | Résolution de mouvement et mise à l’échelle | M | F3 | Élevé | Validé ([preuve](docs/validation/F4.md)) |
| F5 | Bloom allégé | S | — | Moyen | Validé ([preuve](docs/validation/F5.md)) |
| F6 | Cache petite mémoire | S | F0 | Moyen | Validé pour Schwarzschild ([preuve](docs/validation/F6.md)) |
| F7 | Anticrénelage progressif en mode cache | M | F0 | Moyen | Prototype non retenu ([preuve](docs/validation/F7.md)) |
| I1 | Disque filamentaire cisaillé | M | F1 | Très élevé | Validé ([preuve](docs/validation/I1.md)) |
| I2 | Tone mapping filmique, exposition recalée | S | — | Très élevé | Validé ([preuve](docs/validation/I2.md)) |
| I3 | Preset Interstellar | S | I2 | Élevé | Validé ([preuve](docs/validation/I3.md)) |
| I4 | Épaisseur et bords doux | M | I1 | Moyen | Validé ([preuve](docs/validation/I4.md)) |
| I5 | Étoiles nettes | M | F2 | Élevé | Validé ([preuve](docs/validation/I5.md)) |
| I6 | Tour cinématique v2 | S | — | Moyen | Validé ([preuve](docs/validation/I6.md)) |
| U1 | Menu à deux niveaux, HUD performance | S | F3 | Élevé | Validé ([preuve](docs/validation/U1.md)) |
| W0 | Tests sur WebGPU matériel (ferme M3) | S | — | Très élevé | Validé ([preuve](docs/validation/W0.md)) |
| W1 | WebGPU par défaut, secours V1 figée | S | W0 | Très élevé | Validé ([preuve](docs/validation/W.md)) |
| W2 | Retrait de WebGL2 (moteur, GLSL, outils) | M | W1 | Élevé | Validé ([preuve](docs/validation/W.md)) |
| F8 | Cache réutilisé en rotation de lacet | M | W2 | Très élevé | Prototype non retenu ([preuve](docs/validation/F8.md)) |
| Q1–Q3 | Outillage, extraction de `frame()`, CI | S–M | — | Élevé | Q1 validé ; Q2 → N2 ; Q3 remplacé par N3 (pas de CI hébergée) |

## Finalisation V2 (16 octobre 2026)

But : terminer l’application — code nettoyé, défauts visibles corrigés, image
embellie, fluidité et interface finies, puis livraison V2. Cahier des charges
détaillé, lot par lot : [HANDOFF_CODEX.md](HANDOFF_CODEX.md).
Ordre : **N1 → N3 → I5 → I7 → N2 → F8 → F3 → F4 → I4 → I8 → I9 → I6 → U1 → U2 → (F6, F7) → L1**.
Lots shader et lots JavaScript parallélisables ; I4, I8, I9 l’un après l’autre.

| ID | Livrable | Phase | Effort | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| N1 | Code mort WGSL/JS/outils, documentation à jour | Nettoyage | S | Élevé | Validé ([preuve](docs/validation/N1.md)) |
| N3 | Tests indépendants de l’ordre, `npm run verify` / `verify:gpu`, hook local | Nettoyage | S | Élevé | Validé ([preuve](docs/validation/N3.md)) |
| N2 | Découpage de `createGPURenderer` et `frame()` (ex-Q2), image identique | Nettoyage | M | Moyen | Validé ([preuve](docs/validation/N2.md)) |
| I5 | Étoiles nettes (traits en arcs visibles partout), ciel 2048 | Image | M | Très élevé | Validé ([preuve](docs/validation/I5.md)) |
| I7 | Anneau photonique visible à travers le disque avant | Image | S | Élevé | Validé ([preuve](docs/validation/I7.md)) |
| F8 | Cache réutilisé en rotation de lacet | Fluidité | M–L | Très élevé | Prototype non retenu ([preuve](docs/validation/F8.md)) |
| F3 | Pilote de qualité au temps GPU | Fluidité | M | Très élevé | Validé avec limite SwiftShader ([preuve](docs/validation/F3.md)) |
| F4 | Résolution réduite en mouvement | Fluidité | M | Élevé | Validé ([preuve](docs/validation/F4.md)) |
| I4 | Épaisseur et bords doux du disque | Image | M | Moyen | Validé ([preuve](docs/validation/I4.md)) |
| I8 | Dégradé de couleur chaud du disque (Cinéma) | Image | S | Élevé | Validé ([preuve](docs/validation/I8.md)) |
| I9 | Détail du disque en vue rapprochée | Image | S–M | Élevé | Validé ([preuve](docs/validation/I9.md)) |
| I6 | Tour cinématique v2 | Image | S | Moyen | Validé ([preuve](docs/validation/I6.md)) |
| U1 | Menu Essentiel / Avancé, HUD performance | Interface | S–M | Élevé | Validé ([preuve](docs/validation/U1.md)) |
| U2 | Premier lancement sur le preset Interstellar, finitions UI, mobile | Interface | S | Élevé | Validé ([preuve](docs/validation/U2.md)) |
| F6 | Cache petite mémoire | Fluidité | S | Moyen | Validé pour Schwarzschild ([preuve](docs/validation/F6.md)) |
| F7 | Anticrénelage des bords | Fluidité | M | Moyen | Prototype non retenu ([preuve](docs/validation/F7.md)) |
| L1 | Livraison V2 (version, notes, paquet, preuve) — sans fusion ni tag implicites | Livraison | S | Très élevé | Candidat local validé sur GTX 1070 ([preuve](docs/validation/V2.md)) |

## Ciel physique (29 novembre 2026)

But : étoiles ponctuelles amplifiées par la lentille, ciel sans artefact,
Doppler du ciel et retard de propagation. Fiches : [CIEL](docs/roadmap/CIEL.md).
Décision : **pas de chemin WebGL2** pour ce chantier.
Ordre : **E1 → E2 → E3 → E4 → E5**, E6 optionnel ; E7 après la V2.1.0.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| [E1](docs/roadmap/CIEL.md#e1) | Étoiles ponctuelles amplifiées par la lentille | M–L | — | Très élevé | Actif par défaut, repli par `?pstars=0` ([mesures](docs/validation/E1.md)) |
| [E2](docs/roadmap/CIEL.md#e2) | Fond diffus sans artefact polaire, flux corrigé | M | E1 | Élevé | Fait : ciel en cubemap, flux constant à 0,02 % ([preuve](docs/validation/E2.md)) |
| [E3](docs/roadmap/CIEL.md#e3) | Doppler et intensité du ciel pour l'observateur | S–M | E1 | Élevé | Validé ([mesures](docs/validation/E3.md)) |
| [E4](docs/roadmap/CIEL.md#e4) | Retard de propagation sur le disque | M | — | Moyen | Validé ([mesures](docs/validation/E4.md)) |
| [E5](docs/roadmap/CIEL.md#e5) | Catalogue plus dense | M | E1 | Moyen | HYG à V ≤ 9, embarqué ([mesures](docs/validation/E5.md)) |
| [E6](docs/roadmap/CIEL.md#e6-optionnel) | Sonde en orbite lentillée | M | E1 | Faible | Fait, optionnel (`?probe=1`, [mesures](docs/validation/E6.md)) |
| [E7](docs/roadmap/CIEL.md#e7) | Étoiles ponctuelles en Kerr 2 × 2 | S | E1 | Moyen | Fait ([mesures](docs/validation/E7.md)) |

## Soleil (16 décembre 2026)

But : une quatrième destination, réaliste de loin comme au ras du limbe, dans
les trois éditions. Plan détaillé : [SOLEIL](docs/roadmap/SOLEIL.md) ; recettes
et temps GPU validés par un [prototype](docs/roadmap/soleil/prototype.wgsl).
Ordre : **SOL0 → SOL8**.

| ID | Livrable | Effort | Dépendances | Statut |
| --- | --- | --- | --- | --- |
| SOL0 | Destination, caméra, pipeline, trois éditions | L | — | Fait ([mesures](docs/validation/SOL.md)) |
| SOL1 | Photosphère : granules, taches, centre-bord | M | SOL0 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL2 | Chromosphère : fibrilles, plages, réseau | M | SOL1 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL3 | Boucles coronales analytiques | L | SOL2 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL4 | Protubérances, filaments, spicules | L | SOL3 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL5 | Couronne, exposition, bloom | M | SOL4 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL6 | Éruptions et pluie coronale | M | SOL5 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL7 | Fluidité : 60 i/s dans toutes les vues | M | SOL6 | Fait ([mesures](docs/validation/SOL.md)) |
| SOL8 | Image du menu, options, tests, documentation | S | SOL7 | Fait ([mesures](docs/validation/SOL.md)) |

## Matière et son (22–26 décembre 2026)

But : que chaque endroit où la caméra peut aller ait de la matière, comme dans
les plans rapprochés d'*Interstellar*. Fiches et critères :
[MATIERE](docs/roadmap/MATIERE.md) ; [mesures](docs/validation/MATIERE.md).
Les lots MA1 à MA20 et SON1 à SON3 précèdent la passe locale MA21 et SON4.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| MA1 | Gaz en volume dans le disque proche | L | — | Très élevé | Fait |
| MA2 | Filaments continus, mêmes avec et sans cache | M | MA1 | Élevé | Fait |
| MA3 | Planète océan jusqu'au ras des vagues | L | — | Très élevé | Fait |
| MA4 | Plans à choisir et survol filmé | M | MA1, MA3 | Élevé | Fait |
| MA5 | Première image à froid en 3,3 s | M | — | Très élevé | Fait |
| MA6 | Audit : 16 défauts d'état corrigés, tests au hasard | M | — | Élevé | Fait |
| MA7 | 60 i/s dans le gaz et au ras de l'eau | L | — | Très élevé | Fait ([mesures](docs/validation/MATIERE.md#ma7--60-is-dans-le-gaz-et-au-ras-de-leau)) |
| MA8 | Gaz qui s'éclaire et se porte ombre | M | MA7 | Très élevé | Fait ([mesures](docs/validation/MATIERE.md#ombres-du-gaz-ma8)) |
| MA9 | Planète de glace | L | MA7 | Très élevé | Fait ([mesures](docs/validation/MATIERE.md#planète-de-glace-ma9)) |
| MA10 | Vaisseau à l'échelle | M | — | Très élevé | Fait ([mesures](docs/validation/MATIERE.md#vaisseau-à-léchelle-ma10)) |
| MA11 | Vague qui déferle, embruns | M | MA7 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#vague-qui-déferle-ma11)) |
| MA12 | Plongée jusqu'à l'horizon, dans la matière | L | MA8 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#plongée-jusquà-lhorizon-ma12)) |
| MA13 | Éruptions du disque | M | MA8 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#éruptions-du-disque-ma13)) |
| MA14 | Volume en Schwarzschild | S–M | MA7 | Moyen | Fait ([mesures](docs/validation/MATIERE.md#gaz-sans-rotation-ma14)) |
| MA15 | Anneau photonique sans pointillés | S–M | — | Élevé | Fait ([mesures](docs/validation/MATIERE.md#anneau-photonique-ma15)) |
| MA16 | Film hors ligne en 4K | M | — | Moyen | Fait ([mesures](docs/validation/MATIERE.md#film-hors-ligne-ma16)) |
| MA17 | Air et particules autour du vaisseau | S | MA10 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#air-autour-du-vaisseau-ma17)) |
| MA18 | Lumière volumétrique dans l'anneau, en option | M | MA9 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#lumière-volumétrique-ma18)) |
| MA19 | Vue depuis le cockpit du vaisseau | M | MA10 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#cockpit-ma19)) |
| MA20 | Cockpit d'après le film : pénombre, écrans, console, baies | M | MA19 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#cockpit-daprès-le-film-ma20)) |
| SON1 | Sons du vaisseau, silence dehors | M | MA19 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#sons-du-vaisseau-son1)) |
| SON2 | Sons des planètes : vent, vagues, glace | M | SON1 | Moyen | Fait ([mesures](docs/validation/MATIERE.md#sons-des-planètes-son2)) |
| OPT1 | Mode « PC léger » : la même image, moins de travail par pixel | M | MA20 | Élevé | Fait ([mesures](docs/validation/MATIERE.md#mode--pc-léger--opt1)) |
| SON3 | Orgue en option, composition originale | S | SON1 | Moyen | Fait ([mesures](docs/validation/MATIERE.md#orgue-son3)) |
| MA21 | Quatre blocs moteurs, poussée affichée et visible, horizon local | S | MA20 | Élevé | Fait en local ([mesures](docs/validation/VAISSEAU.md)) |
| SON4 | Montée en régime, structure sous charge et décharge pneumatique, transitions et pause | S | SON1 | Élevé | Fait en local ([écoute et tests](docs/validation/VAISSEAU.md)) |

## Planètes (25 décembre 2026)

But : que les planètes tiennent la comparaison avec le film et avec le disque, de
l'orbite jusqu'au sol. Mesures : [PLANETES](docs/validation/PLANETES.md).

**Acquis.** De près, la matière y est : vague haute comme une montagne, mer avec de
vraies vagues et le reflet de l'anneau, nuages en volume qui se portent ombre, glace en
strates et en cassures. De l'orbite aussi : cyclones en relief, banquise fracturée. Et l'air vit : averses à l'horizon, neige qui
passe, eau et givre sur la vitre du vaisseau. Un survol guidé raconte la descente, de
l'orbite au sol et retour. Le constat du départ (coton, plastique,
écume de plage) est levé.

**Ce qui manque encore**, du plus visible au moins visible :

- **Quelques vues encore sous les 60 i/s** : face à la mer (près de 20 ms), les deux
  cockpits et le sol gelé (17 à 18 ms), et par moments l'arrivée sur l'océan pendant
  que la caméra tourne (jusqu'à 22 ms ; médiane 13,5 ms).

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| PL0 | Profil des vues, temps rendu près du sol | M | — | Élevé | Fait ([mesures](docs/validation/PLANETES.md#temps-rendu-pl0)) |
| PL1 | Matière et lumière : bruits à cellules et à cassures précalculés ; lumière ambrée du disque contre ciel froid ; brume d'échelle | M | PL0 | Très élevé | Fait : cellules et brume ([mesures](docs/validation/PLANETES.md#vague-pl1-pl2)) ; lumière plus ambrée essayée, écartée |
| PL2 | Vague à l'échelle d'une montagne : face lisse et sombre, reflet noir sur la mer plate devant elle, écume fine en crête et en filets, lèvre translucide, embruns en volume éclairés par le disque | L | PL1 | Très élevé | Fait ([mesures](docs/validation/PLANETES.md#vague-pl1-pl2)) |
| PL3 | Eau : houle sur tout l'horizon, du large à la ride, sans scintiller ; traînée du disque sur la mer ; eau peu profonde qui laisse voir le fond | L | PL1 | Très élevé | Fait, sauf le fond visible, essayé et retiré ([mesures](docs/validation/PLANETES.md#eau-pl3)) |
| PL4 | Nuages de l'océan : volumes rongés sur les bords, ombres propres, liserés, tours d'orage, dessous sombres | L | PL1 | Très élevé | Fait ([mesures](docs/validation/PLANETES.md#nuages-pl4)) |
| PL5 | Glace : nuages gelés en strates, arêtes, cassures et stalactites ; glace vive et neige mate bien distinctes ; lumière qui traverse les bords | L | PL1 | Très élevé | Fait ([mesures](docs/validation/PLANETES.md#glace-pl5-pl6)) |
| PL6 | Sol gelé : vagues de neige sculptées par le vent, crevasses bleues, séracs | M | PL5 | Élevé | Fait ([mesures](docs/validation/PLANETES.md#glace-pl5-pl6)) |
| PL12 | Corrections : couture au méridien 180° du sol gelé, horizon entre deux calculs, touche M en AZERTY, flèches et +/− dans toutes les vues | S | — | Élevé | Fait ([mesures](docs/validation/PLANETES.md#corrections-pl12)) |
| PL7 | Les deux globes. Océan : mur de l'œil en entonnoir, avec ses étages et son ombre, bords irréguliers ; voiles étirés par les vents ; eau sombre où se reflète le disque ; aube orangée. Glace : plaques qui portent leur ombre, failles bleu nuit, longs plis | M | PL3, PL4, PL5 | Très élevé | Fait ([mesures](docs/validation/PLANETES.md#les-deux-globes-pl7)) |
| PL11 | Garder d'une image à l'autre le trou vu depuis une planète, par direction : un rayon sur quatre retracé, les autres repris ; étoiles exactes | L | PL0 | Élevé | Fait : 2 à 5,5 ms de moins dans les vues avec du ciel ([mesures](docs/validation/PLANETES.md#le-trou-gardé-dune-image-à-lautre-pl11)) |
| PL8 | Temps qu'il fait : pluie au loin, rayons entre les nuages (avec l'ombre déjà calculée pour eux), neige qui passe, paillettes ; gouttes et givre sur la vitre du vaisseau | M | PL4, PL6 | Élevé | Fait, avec un plan « Cockpit » par planète ([mesures](docs/validation/PLANETES.md#le-temps-quil-fait-pl8)) |
| PL13 | Survol guidé, une vue de plus par planète : orbite, trouée dans les nuages, vague ou falaises au ras du sol, remontée face au trou. Même chemin dans les trois éditions et pour le film hors ligne | M | PL7, PL8 | Élevé | Fait : 70 secondes par planète ([mesures](docs/validation/PLANETES.md#survol-guidé-pl13)) |
| PL9 | Finition : comparaison au film, « PC léger », sons accordés, pôles (les vagues s'y étiraient), tests | M | PL2 à PL8, PL13 | Élevé | Fait ([mesures](docs/validation/PLANETES.md#finition-pl9)) |
| PL14 | Le budget des arrivées : trou gardé en pleine définition, planète gardée quand la caméra reste en place, pixels lents et rapides triés | M | PL11 | Élevé | Fait : 28 → 15 ms sur l'océan, 25 → 12 ms sur la glace ([mesures](docs/validation/PLANETES.md#le-budget-des-arrivées-pl14)) |
| PL15 | Fluidité au pilotage : planète, trou et ciel suivis pendant que la caméra tourne | M | PL14 | Élevé | Fait : 95ᵉ centile sur 30 s de rotation, 26 → 20 ms sur l'océan, 26 → 17 ms sur la glace ([mesures](docs/validation/PLANETES.md#la-fluidité-au-pilotage-pl15)) |
| PL10 | En option, une troisième planète : le désert d'Edmunds, dunes, roche et poussière | L | PL1, PL8 | Moyen | À décider |

PL10 reste optionnel.

Critères de chaque lot : même image à l'arrêt et en mouvement, aucun grain ; **aucune
couture en descendant de l'orbite au sol**, vérifiée lot par lot et non à la fin, y
compris côté nuit (méridien 180°) ; vues du trou identiques au bit près ; pas de vue près
du sol plus lente qu'avant PL0 ; comparaison côte à côte avec les images du film ; trois
éditions à jour.

Écarté après mesure ou lecture du code (détails dans PLANETES) : table précalculée de
l'atmosphère (l'air coûte moins de 0,6 ms), aurore coupée de jour (0,1 ms), planète lue
avant le trou (déjà fait près du sol), demi-résolution (déjà faite). Reliefs Gaea 3 en
texture : réservés à PL10, pour ne pas alourdir les pages ni figer le sol de la glace.

Signalé, vérifié, laissé tel quel : la « fuite » des nœuds audio (la norme les libère
quand leur source finit), le double fil du son natif (sans effet), la case de l'orgue
décochée quand le son est coupé (voulu), le seuil de couleur du remplissage en demi-
résolution sur la mer (remesuré en PL9, gardé).

## Nébuleuse (proposé le 26 décembre 2026)

But : une cinquième destination, **les Piliers de la Création** (nébuleuse de l'Aigle,
M16). Ce n'est pas dans *Interstellar*, et c'est assumé : le sujet est de la matière
éclairée de près, ce que le moteur sait déjà faire. Des colonnes de poussière brune,
presque noires au cœur, un liseré crème qui brûle du côté des étoiles, un gaz bleu
derrière. L'opposé du disque : froid, immobile, immense.

Point de départ : [une animation de Denys Bondartsov](https://x.com/ZimOby/status/2136320995426189518),
un volume en boîte vu de tous les côtés. Sa licence n'est pas connue : inspiration
seulement, aucun code ni image repris. Ce que nous ferions de plus : entrer dedans, sans
boîte ni bord visible, et voir la nébuleuse courbée par Gargantua.

**Repères réels.** Piliers d'environ 5 années-lumière, à 6 500–7 000 années-lumière
([NASA](https://science.nasa.gov/universe/nasas-webb-takes-star-filled-portrait-of-pillars-of-creation/)).
Les étoiles de l'amas NGC 6611 les éclairent et les rongent ; le pilier de gauche est
derrière l'amas, les autres devant ([ESO](https://eso.org/public/news/eso1518/)). Les
couleurs sont celles de Hubble, donc fausses : bleu pour l'oxygène, vert pour l'hydrogène
et l'azote, rouge pour le soufre. La page le dira.

**Ce qui sert déjà.** Lumière du gaz calculée une fois dans un volume (`bakeGasLight`),
bruits à cellules et à cassures (PL1), liserés et ombres propres des nuages (PL4),
étoiles ponctuelles (E1), destination à part avec son propre shader (SOL0), survol guidé
(PL13), film en 4K (MA16). Rien n'y bouge à l'œil : forme et lumière se calculent une
fois, et une image à l'arrêt peut se garder entière.

Ordre : **NEB0 → NEB6**. S'arrêter après NEB1 si l'image ne convainc pas.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| NEB0 | Maquette : trois piliers et leur socle dans un volume (densité, puis lumière reçue de l'amas). Une vue fixe, une rotation. Temps de calcul au départ, temps par image et mémoire relevés | M | — | Très élevé | À faire |
| NEB1 | Forme : têtes en bulbe, corps creusés, filets arrachés dans l'axe de la lumière, petits globules détachés. Le détail fin s'ajoute de près, sans changer la silhouette | L | NEB0 | Très élevé | À faire |
| NEB2 | Lumière : liseré ionisé côté étoiles seulement, cœur brun presque noir, gaz bleu derrière, poussière qui rougit ce qu'elle voile, voile lumineux au-dessus des têtes. Exposition et bloom propres | M | NEB1 | Très élevé | À faire |
| NEB3 | Étoiles : l'amas, celles qui naissent dans les têtes et percent la poussière, un jet fin ; toutes ponctuelles, voilées par ce qui est devant | M | NEB2 | Élevé | À faire |
| NEB4 | Destination dans les trois éditions : image du menu, caméra libre, survol guidé (vue d'ensemble, passage entre les piliers, remontée le long d'une tête jusqu'à l'amas), nappe sonore originale | M | NEB3 | Élevé | À faire |
| NEB5 | En option, **la nébuleuse derrière Gargantua** : la même matière rendue une fois dans le ciel du trou noir, que la lentille étire en arcs. Fiction, dite comme telle | M | NEB2, E2 | Très élevé | À faire |
| NEB6 | En option, regard infrarouge façon Webb : la poussière devient translucide, les étoiles cachées apparaissent, en fondu | S | NEB3 | Moyen | À décider |

Critères de chaque lot : à 720p sur GTX 1070, médiane ≤ 16,7 ms en vol libre, y compris
dans la poussière ; aucun grain, aucune bande, aucun bord de volume visible ; même image
à l'arrêt et en mouvement ; vues du trou, des planètes et du Soleil identiques au bit
près tant que l'option NEB5 est éteinte ; premier démarrage pas plus lent, le volume
n'étant calculé qu'à la première visite ; aucune image ajoutée aux pages hors vignette
du menu ; comparaison côte à côte avec les images de Hubble.

Risque principal : la netteté de près. Un volume assez fin partout pèserait trop lourd ;
il faut une forme grossière gardée et un détail calculé à la volée. NEB0 doit trancher.

## Priorités après l’audit

Ces lots sont des propositions. Les chiffres de départ viennent de
[PL14](docs/validation/PLANETES.md#le-budget-des-arrivées-pl14) et de
[l’audit du 26 décembre](docs/validation/VAISSEAU.md). Les cibles restent à valider
sur le même parcours, en conservant la résolution et les réglages.

| Priorité | Lot et effort | Première action | Critère de sortie proposé |
| --- | --- | --- | --- |
| Fait | PL15 · Fluidité au pilotage (M) | Chronométrer séparément fond, planète et cockpit sur 30 s à 0,3 rad/s, puis réutiliser seulement les pixels dont la reprojection reste valide. | À 720p sur GTX 1070, médiane ≤ 16,7 ms et 95ᵉ percentile ≤ 20 ms. Vérifier les silhouettes, le coût au ras des nuages et la mémoire à 1080p. |
| 1 | MA22 · Scintillement en mouvement (M) | Rejouer le même trajet rasant et une rotation autour des tuyères. Comparer à une référence suréchantillonnée au même instant, par zone. | Réduire d’au moins 30 % le 95ᵉ percentile de l’erreur temporelle sur les bords. Garder les seuils fixes du cockpit et vérifier que les étoiles restent ponctuelles. |
| 2 | VA1 · Passer à bord sans saut (M) | Ajouter une commande pour entrer dans le vaisseau suivi en conservant sa position, son cap et sa phase de poussée. Garder les deux plans actuels pour les favoris. | Aller-retour sans déplacement orbital, sans nouvelle vanne à la coupe, avec URL reproductible sur les deux éditions web. |
| 2 | SON5 · Son des films exportés (M) | Alimenter le mixeur à partir de l’horloge du film, une fois par intervalle audio. Ignorer les sous-images du flou de mouvement. | Sur 70 s à 24 et 60 i/s, écart image-son inférieur à une image, mêmes événements et option d’export muet. |
| 3 | NEB0 · Maquette des Piliers de la Création (M) | Calculer densité et lumière une fois dans un volume, puis le traverser depuis une vue fixe et une rotation ([lots](#nébuleuse-proposé-le-26-décembre-2026)). | Image comparée à celle de Hubble et chiffres relevés (départ, image, mémoire), pour décider de la suite. |
| 3 | QA1 · Lisibilité et accessibilité (S) | Vérifier les instruments à 390 et 768 px, proposer un gros plan clavier et une indication de poussée indépendante de la couleur et du son. | Lire la valeur et distinguer montée, maintien et décharge sans audio. Conserver le bouton Son et le retour au plan initial accessibles au clavier. |

En parallèle du travail visuel, R2 reste le prochain lot scientifique. Avant de
déclarer le HDR validé, mesurer les hautes lumières des tuyères et les noirs du
cockpit sur un écran HDR. La lecture SDR de pixels ne couvre pas ce cas.

## Étalonner les solveurs contre PhysStudio

[PhysStudio](https://github.com/zju3dv/PhysStudio) (Apache-2.0, révision `70338d9`) sert d’**étalon hors ligne**, jamais de dépendance : aucun code ni aucune image de PhysStudio n’entre dans ce dépôt.
Son module `black_holes` intègre les géodésiques de Kerr dans `geodesic.cu`. Il tourne sur le PC Windows (RTX 4080, WSL2, environnement `physstudio-bh`), vérifié le 16 décembre 2026.
Commande : `python -m black_holes.harness --output outputs/lensing --gpu 0` (corona 9 s, caustic 8 s, binary 12 s, 1920 × 1080 à 24 i/s, 0,03 à 0,06 s par image).

Côté Gargantua, les grandeurs comparées viennent de `shaders/wgsl/scene.wgsl` : intégration Kerr (`kerrFlow`, `kerrRK4`, `kerrTrial`, `launchPhoton`, `kerrCarterQ`), rayons analytiques (`rHorizon`, `rPhoton`, `iscoR`) et décalage spectral du disque (`diskG`). La vue scientifique d’ordre d’image (`scienceView`, `u.fx.x = 2`, `?view=order`) n’existe que sur la branche `perf/ray-cache` (commit `f3fb0c2`) : la porter sur `main` avant PS2. L’oracle double précision `tools/physics-reference.js` tranche quand les deux rendus divergent. Les scènes passent par `tools/fixtures.js` et `tools/browser-harness.js`.

**Alignement des paramètres.** Gargantua travaille en `Rs = 2M = 1` (`a = a★/2`, voir [CONTEXTE](docs/roadmap/CONTEXTE.md)), avec y pour axe de spin et `DISK_IN = 3`, `DISK_OUT = 9` en Rs. Relever dans la configuration du harness PhysStudio le spin a★, l’inclinaison, les rayons du disque, la distance et le champ de la caméra de la scène `corona`, puis convertir les longueurs (`r[Rs] = r[M] / 2` si PhysStudio travaille en unités de M, à vérifier). Rendre Gargantua en style Physique : le style Cinéma borne g à [0,18 ; 2,15] dans `diskG`. Couper bloom, tone mapping filmique et post-traitements, et fixer l’exposition linéaire, comme pour `tools/compare-table-image.js`.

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
2. Mac : rendre la fixture alignée en 1920 × 1080 par `tools/browser-harness.js`, au temps et au nombre de pas fixés, style Physique, exposition linéaire.
3. Mesures, des deux côtés avec le même script : profils radiaux depuis le centre de l’ombre, bord de l’ombre au seuil de 50 % du plateau, rayon de l’anneau d’ordre 1, rapport des flux intégrés dans deux secteurs symétriques du disque, position des étoiles repérées. Différence d’images normalisée en complément visuel, jamais comme seul critère.
4. Contrôle analytique à a★ = 0 : rayon apparent de l’ombre `3√3 M` (≈ 2,598 Rs) pour un observateur lointain. Un écart des deux rendus à cette valeur désigne le fautif.

**Critère de sortie (tolérances proposées, à calibrer en PS0).** Sur `corona` : diamètre de l’ombre à 1 % ou 2 px près, décalage du centre à 2 px près, rayon de l’anneau secondaire à 2 px près, rapport de beaming à 10 % près, médiane de déviation des étoiles ≤ 2 px. Un écart hors tolérance se ferme par une cause identifiée et documentée, par exemple un modèle d’émission ou une convention de caméra différents. On ne relâche pas un seuil pour faire passer la mesure.

**Résultats.** `docs/validation/PS.md` (une ligne par mesure : valeur PhysStudio, valeur Gargantua, écart, tolérance, verdict) et `docs/validation/ps.json`. Y noter la révision PhysStudio, le commit Gargantua, le matériel des deux côtés et les sommes SHA-256 des images de référence, sans les images elles-mêmes.

## Expériences optionnelles

X0 est **évalué documentairement ; prototype à faire**. X1–X4 sont **différés**.
Leur budget concerne l’essai décrit, pas une intégration complète en production.

| ID | Étude | Effort | Tokens estimés | Déclencheur/dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [X0](docs/roadmap/VGPU.md#x0) | Prototype de tests vgpu/Node | M | 4–8k | M1, M2 | À mesurer | Essai à faire |
| [X1](docs/roadmap/EXPERIENCES.md#x1) | Autre chemin de calcul Kerr | XL | 25–45k | K5 ; limite démontrée | Incertain | Différé |
| [X2](docs/roadmap/EXPERIENCES.md#x2) | Échantillonnage/reprojection temporelle | XL | 20–35k | K4, M2 | Incertain | Différé |
| [X3](docs/roadmap/EXPERIENCES.md#x3) | Validation HDR/PQ | M | 6–12k | R4 ; écran adapté | Conditionnel | Différé |
| [X4](docs/roadmap/EXPERIENCES.md#x4) | CI minimale | M | 4–7k | M1, M2 | Selon fréquence | Abandonné : pas de CI hébergée (payante) ; vérification locale N3 |

## Enveloppes cumulées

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

## Ordre recommandé et points de décision

1. **M0 → M1 → M2 → K0** : contexte court, état déterministe, coût mesuré,
   classement des difficultés Kerr. Premier bilan ; pas de réécriture.
2. **R0 → R1 → R2** : contrat radiométrique, modèle commun, couleur thermique.
   K1 peut suivre K0 sans attendre toutes les couleurs. K2 attend un modèle
   d'émission défini ; ne pas prouver une borne sur un modèle qui change ensuite.
3. **K1 → décision K2 → K3 → K4**, puis **R3/R4 → K5 → R5** : fixer le
   compromis qualité/coût et fermer P4 avec des preuves utiles.
4. **C0 → C1 → C2 → C3 → C4 → C5** : deux images entières, isolation des
   effets, repères et partage. C0 peut être préparé plus tôt après M1/R0.
5. **S0/S1 → S2** : robustesse, parcours puis livraison du jalon choisi.
   S0 et la partie mode simple de S1 peuvent être traités dès M1.
6. **M3** : essai matériel borné dès M0 ; si le matériel manque, conserver
   le blocage sans suspendre les autres chantiers. **X0** après M1/M2 seulement
   si les coûts de l'outillage justifient le test.

Cet ordre est une dépendance de travail, pas une demande de lancer plusieurs
agents. Les expériences X1/X2 attendent une limite démontrée par le socle.

## Trois définitions explicites de « fini »

| Jalon | Travail requis | Ce que l'on peut annoncer | Ce qui reste ouvert |
| --- | --- | --- | --- |
| J1 — contemplation consolidée | M0/M1/M2/K0, R4, S0/S1/S2 en mode simple | Version autonome stable sur la plateforme testée, image et contrôles vérifiés | Modèle Physique partiel, deux vues complètes, optimisations Kerr non prouvées |
| J2 — P4 et Kerr documentés | J1 + R0–R5 et K1–K5 ; décision M3 explicite | Modèle du disque défini et convergent dans son domaine ; compromis Kerr quantifié | P5 ; WebGPU matériel si indisponible ; expériences avancées |
| J3 — pédagogique complète | J2 + C0–C5, S0/S1/S2 revalidés sur la comparaison | Deux vues comparables, repères corrects, liens/presets reproductibles | Limites scientifiques déclarées et éventuelles plateformes non testées |

Choix utilisateur : livrer J1 comme V1, sans attendre J2/J3. J1 est terminé ;
J2 et J3 restent des évolutions possibles, sans nouveau lancement implicite.
« WebGPU matériel validé » exige M3 effectivement réussi, quel que soit le jalon.
Un résultat « bloqué matériel » permet une livraison WebGL2 annoncée comme telle.

## Critères transversaux de fin de lot

- Contrat du lot satisfait ; un prototype ou un test CPU ne clôt pas une
  fonctionnalité GPU complète.
- Source, shader embarqué, état partagé et variantes d'API cohérents.
- Validation minimale correspondant aux fichiers modifiés, puis pas de répétition
  sans changement, échec ou incertitude nouvelle.
- Valeurs avant/après reliées au même environnement et à des commits précis.
- Résultat visuel inspecté quand la sortie change ; limites explicitement gardées.
- Mise à jour du statut, preuve courte et prochaine action ; commit/push dans
  le périmètre autorisé. Tag/déploiement ne sont pas implicites dans cette roadmap.

Les critères numériques existants restent des garde-fous. Les nouvelles cibles
(15 % de coût, 2 % de radiance, etc.) sont des objectifs proposés à calibrer
avant implémentation, jamais des résultats déjà obtenus ou des seuils à assouplir
pour faire passer une variante.

## Passation active

Au 26 décembre, sur `feat/light-mode-and-organ`, PL15 suit MA21 et SON4 (`8682b54`).
[PL15](docs/validation/PLANETES.md#la-fluidité-au-pilotage-pl15) est fait ; la suite est
MA22, le scintillement en mouvement. Commencer par enregistrer ses trajectoires
déterministes : le scénario au repos ne suffit pas pour conclure en virage.

### Archive du chantier Matière

```text
Lot : chantier Matière terminé (MA1–MA16) ; branche feat/rust-gpui
Prochaine action : à choisir
Fiches : docs/roadmap/MATIERE.md ; preuves : docs/validation/MATIERE.md
Matériel testé : GTX 1070, Vulkan ; Chromium headless-shell, sway headless
Limites : gaz en volume en Cinéma seulement ; 17 à 26 ms par image à
  1280 × 720 en vue rasante, à l'arrivée à la planète, près de la mer et des
  nuages, 23 à 37 près du disque pendant une éruption (le pilote baisse la
  résolution) ;
  vitesse de la matière jamais comparée au film ;
  damier de 2 à 3 pixels de haut là où le gaz passe derrière son propre horizon,
  en mouvement seulement ([mesures](docs/validation/MATIERE.md#pavés-dans-le-gaz-rasant)) ;
  HDR du web actif, mais jamais vu sur un écran HDR
Pièges : le grain par pixel dessine une trame dans le gaz ; un point de lecture
  attaché au bout d'un pas d'intégration dessine des plumes ou des briques ;
  du code en plus dans la boucle d'intégration ralentit tous les rayons, même
  s'il ne sert pas : à mettre dans un pipeline à part ;
  près de la planète, ce qui bouge avec elle se vise dans son repère
  (planetLocate), sinon l'aberration le décale d'un quart de radian ;
  de très près, la carte lit une texture par marches de 1/256 de texel : lire sur
  une marche et finir avec la pente (noiseF)
```

Passation précédente (V2.1.0) :

```text
Version : v2.1.0 (tag), fusionnée dans main (PR #3) ; chantier E1–E6 livré
Avant : V2.0.0 — N1–N3, I4–I9, U1–U2, F3, F4, F6 validés ; F7, F8 non retenus
Preuves : docs/validation/E1.md … E6.md, V2.md ; paquet : npm run package
Matériel testé : GTX 1070, Chromium headless-shell, WebGPU Vulkan
Limites : SwiftShader sous 30 i/s à 640 × 360 ; cache compact réservé à
  Schwarzschild ; surcoût des étoiles ponctuelles en Schwarzschild au-dessus
  de 15 % ; sonde hors cache
Livré sur main (PR #4) : étoiles ponctuelles en Kerr 2 × 2 (E7),
  recherche sans doublons aux coins du cube (E1)
E2.3 : LOD du fond diffus par empreinte des rayons, sur feat/diffuse-sky-lod
Branches de septembre (r2-…, k2-…, k5-…, c0-… à c5-…, s1-compare-revalidate,
  m3-webgpu-hardware) : non fusionnées, antérieures au passage WebGPU seul ;
  à porter ou archiver, aucune décision prise
```

Passation précédente :

```text
Lot : V1 / J1 terminé
Périmètre : contemplation WebGL2/SDR ; R4, S0, S1 mode simple et S2
Candidat applicatif : 2d7f1f7 (code 907ba9b)
Livraison : main, avance rapide ; branche handoff/grok conservée
Preuves : docs/validation/V1.md et v1.json ; notes RELEASE_V1.md
Distribution : npm run package:v1 ; artifacts/gargantua-v1
Validation : CPU/check/lint, GPU, pannes/reprise, exports, clavier/tactile,
  effets multi-résolutions, exposition/persistance, tables et navigateur
Limites : WebGPU logiciel uniquement, HDR expérimental ; couleur Physique
  approximative, convergence texturée et cas Kerr extrêmes ouverts
Suite possible : R2 → R3, travaux Kerr ; puis comparaison pédagogique C0–C5
Aucun lot supplémentaire requis pour déclarer J1 livré
vgpu : optionnel, aucun package installé
Consommation IA : non mesurée ; budgets de la suite indicatifs
```

À chaque reprise, actualiser ce bloc avec les résultats du lot actif.
Les fiches détaillées servent de spécification ; conserver un seul état courant
ici évite que trois documents annoncent des statuts contradictoires.
