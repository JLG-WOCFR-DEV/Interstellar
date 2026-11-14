# Gargantua — roadmap détaillée et exécution par IA

Roadmap révisée le 17 octobre 2026 après revue Claude ; état des validations
applicatives au 16 octobre. Adaptations locales de vgpu : étoiles plus fines,
filaments renouvelés, bord de disque irrégulier. Stabilité et parité passantes.
Fluidité non validée : objectif bloqué sur les mesures, la calibration échoue
aussi avec du code identique sous la charge mesurée du M4. Séquence Film F0–F6 exécutée, budget de
fluidité non validé, après les passes de ciel,
fluidité et surface du disque. Séquence UX/UI U0–U8 antérieure conservée.
Socle historique : V1 contemplative (J1), référence initiale `24d1e5b`.
M0 → M1 → M2 → K0–K5 et R0–R5 sont livrés ; [contrat R0](docs/physics/RADIOMETRY.md),
[modèle P4](docs/physics/P4.md), [preuve applicative V1](docs/validation/V1.md).
La reprise a corrigé le profil et l'opacité
P4, sans achever toute la physique ni la comparaison P5.

## Reprise en une minute

- **Plan d'amélioration du 10 novembre : AM1 exécuté, résultat négatif.** Neuf lots
  AM0–AM8 et sept décisions utilisateur. AM8 (étoiles ponctuelles) ajouté le
  10 novembre après un retour sur la qualité des étoiles. AM0 exécuté :
  arbre de travail commité en six groupes (`2f0dd60` à `22d34b7`), non poussés ;
  KC1b mis en pause le 11 novembre (D1) ;
  [détail et restes ouverts](docs/roadmap/AM0-GROUPES-2026-11.md). La preuve élargie d'AM1 montre que la
  stabilisation des gestes ne passe que 12 cellules sur 60 ; AM5 (la faire
  passer partout, ou l'abandonner) précède désormais la résolution dynamique AM3.
  AM2 exécuté le 11 novembre : mesure de coût à grand effet (`tools/large-effect-timing.js`), contrôle A/A valide, stabilisation « non concluant » sur les deux API ; ne remplace pas KC1b ([protocole](docs/validation/KERR-PERFORMANCE-PROTOCOL.md#grand-effet)).
  AM8.a exécuté le 11 novembre : tests d'étoiles réalignés sur le catalogue (passants), `tools/star-quality.js` ; étoiles texturées 2,35 px et allongées, HEAD 1,20–1,38 px non allongées, erreur temporelle Cinéma ×2,85 surtout due au grain ([mesures](docs/validation/STARS-2026-11.md)).
  Grain du ciel (AM8, 11 novembre) : résultat négatif, trois grains limités en fréquence échouent la stabilité (au mieux ×1,33 de « sans grain »), grain supprimé le 12 novembre sur décision de l'utilisateur ; l'erreur reste ×1,44 de `661d857`, cible d'AM8.c ([mesures](docs/validation/STARS-2026-11.md#grain-du-ciel-am8-11-novembre)).
  AM8.c exécuté le 12 novembre : catalogue jusqu'à la magnitude 8 en points (41 411), `deepStars()` retiré de l'atlas ; erreur temporelle ×0,94 de l'arbre d'avant mais encore ×1,35 de `661d857`, largeur 1,15–1,20 px, Physique et disque inchangés, coût non concluant ([mesures](docs/validation/STARS-2026-11.md#am8c--étoiles-jusquà-la-magnitude-7-ou-8-12-novembre)). AM8.a, grain et AM8.c commités (`2a76fe3`, `83b6805`, `b5cceb4`).
  AM8.b exécuté le 12 novembre : résultat négatif, les points en look Physique échouent largeur (1,24–1,25 px), sous-pixel, erreur temporelle (× 3,44) et éclat du bord en Moyenne, bien que nets en Haute (1,06 px) ; rendu inchangé, points gardés au seul Cinéma ([mesures](docs/validation/STARS-2026-11.md#am8b--points-en-look-physique-12-novembre)).
  AM8.d exécuté le 12 novembre : éclat de P0 déjà physique sur les magnitudes du cadre mais niveau 4 à 8 fois sous `661d857`, bloom presque jamais atteint, teintes B−V justes (`test:star-colours`) ; candidats A, B, C au-delà du garde-fou d'erreur temporelle (× 1,13 à × 1,78) ; **C retenu par l'utilisateur** après essai en rotation (niveau des points × 2,17, 325 étoiles visibles hors disque contre 122) ([mesures](docs/validation/STARS-2026-11.md#am8d--profil-optique--candidats-12-novembre)).
  AM8.b, second essai, 12 novembre : **Q2 porté**, points du catalogue aussi en look Physique, chacun avec l'énergie de scène de la tache cuite (× 0,8432, énergie du bord à 0,15 % près) et une compensation de l'agrandissement bilinéaire ; vue de mesure 1,18–1,19 px, sous-pixel 9,2–9,4 %, stabilité × 1,017 du Cinéma, disque et Cinéma inchangés (sauf `sch` WebGL2, RMSE 0,0068), coût non concluant (WebGL2 1,048), tests passants, non commité ([mesures](docs/validation/STARS-2026-11.md#am8b-second-essai--points-en-look-physique-12-novembre)).
  D7, 13 novembre : Voie lactée tirée de la carte NASA SVS « Milky Way background » (2048×1024, `milkyway.js`, 795 Ko), bande procédurale en repli exact ; critères tenus sauf les étoiles (largeur 1,48–1,68 px, fond texturé sous la mesure), à arbitrer ; non commité ([mesures](docs/validation/MILKYWAY-2026-11.md)).
  [Plan, règles et prompt de reprise](docs/roadmap/AMELIORATION-2026-11.md).
- **Stabilisation des gestes, 9 novembre : gain limité à deux vues.** Commit `661d857`.
  Sur la vue film et la vue de près, en rotation : scintillement −19 à −38 %,
  erreur −2 à −12 %. Sur les autres vues et gestes, l'image se dégrade (erreur
  jusqu'à 2,4×). Désactivée par défaut depuis le 10 novembre (D6) ;
  `?stabilize=1` l'active. Commit `d72a475`.
  [Mesures](docs/validation/VISUEL-2026-11.md#stabilisation-des-gestes).
- **Suite visuelle AG1–AG10 du bilan du 31 octobre : exécutée.**
  Sept lots livrés (AG1, AG2, AG6–AG10), AG3 et le grain d'AG2 dans l'arbre
  de travail avec les adaptations vgpu, AG4 non retenu, AG5 sans changement.
  Parité WebGL2/WebGPU mesurée sur GPU Metal : passante, inchangée par la
  suite (RMSE ≤ 0,82, seuil 2). Coût à mesurer sur un GPU calme. Le démarrage
  WebGPU sans image signalé ensuite venait du panneau de test masqué.
  [Lots et statuts](#tone-mapping-agx), [bilan](docs/validation/VISUEL-2026-11.md#bilan-de-la-suite), [enquête](docs/validation/VISUEL-2026-11.md#enquête--démarrage-webgpu-sans-image-3-novembre), [parité](docs/validation/VISUEL-2026-11.md#parité-webgl2webgpu-3-novembre).
- **Roadmap IA du 17 octobre après revue Claude : gestes, Auto, puis cache conditionnel.**
  [Lots et effort](docs/roadmap/KERR-CACHE-IA.md),
  [contrats corrigés](docs/roadmap/KERR-CACHE-PLAN.md) et
  [revue originale](docs/roadmap/KERR-CACHE-REVIEW-CLAUDE.txt).
  Estimation initiale 68–115k tokens, 89–150k avec réserve, désormais dépassée :
  compteur de l'objectif à 190 530 tokens au point de contrôle avant préparation
  KC1b ; [suivi d'effort révisé](docs/roadmap/KERR-CACHE-IA.md#effort-estime).
  KC0 figé ; diagnostic KC2a terminé sur 31,4 millions de
  rayons ; harnais et protocole KC1a vérifiés. [Preuves du 17 octobre](docs/validation/KERR-CACHE-2026-10-17.md).
  La sélection B est candidate, sans gain prouvé. Prochaine étape : pilote
  chronométré KC1b sur un créneau M4 calme (en pause depuis le 11 novembre,
  décision D1 : sept tentatives sans créneau suffisant). Vérification déléguée par l'utilisateur
  le 17 octobre : saturation à 16 h 03, puis CPU occupé à 94–100 % et GPU variable
  à 12–80 % vers 19 h 13, même après pause temporaire de Gargantua. À 19 h 15,
  GPU encore à 71 %, avec compilation et Blender actifs en parallèle.
  L'exécution est bloquée par cette charge mesurée ; l'exécutable
  passe une répétition fonctionnelle sur huit cellules, sans verdict de performance.
  Cache complet et migration vgpu non engagés ; les gains restent à prouver.
- **Objectif bloqué sur la validation de fluidité : reprendre les idées utiles de vgpu.** Points du catalogue
  filtrés à l'écran, renouvellement borné du disque et bord externe irrégulier
  implémentés et inspectés localement ; comparaison aux images publiées
  passante sur six vues du code final. Erreur temporelle du ciel 4096 réduite
  d'environ 31 % ; à 1024, hausse de 2,8–3,1 % dans la tolérance de 5 %.
  Atlas compacté de 8,4 à 1,4 Mo à image identique.
  Le coût reste ouvert : contrôle A/A de 511 paires en échec, validation prête pour un
  créneau M4 calme. Cache géométrique et
  raffinement vgpu non retenus dans cette séquence pour des raisons de
  compatibilité. [Lots, preuves et reprise](docs/roadmap/VGPU-IDEAS.md).
- **Étoiles, 16 octobre : premier essai dépassé par V1/vgpu.** Le bake compact
  initial était trop assombri. Les points analytiques suivants conservent
  davantage d'éclat et ferment les deux seuils de parité rouges de cet essai.
  [Historique des essais](docs/validation/STARS-2026-10-16.md).
- **V1 : jalon J1 livré** ; [notes et limites](RELEASE_V1.md), [preuve](docs/validation/V1.md).
- R4 validé en SDR ; S0/S1/S2 validés pour le parcours contemplatif.
- R3 livre la quadrature adaptative du disque texturé. K2 retient un arrêt
  émissif dans la cavité interne. K3 gèle les pas des presets nommés.
  K4 stabilise l'auto et l'inertie. K5 clôt Kerr à qualité comparable.
  R5 clôt le [modèle P4](docs/physics/P4.md). C0 fige le
  [contrat de comparaison](docs/physics/COMPARE.md). C1 rend deux images
  complètes. C2 isole post-traitement et capture. C3 ajoute des repères
  horizon / ISCO. C4 explique la région photonique. C5 partage presets et
  liens. C5 clôt P5. M3 identifie WebGPU Apple Metal 3. S1 revalide la
  comparaison. S0 revalide pannes et ressources en paire. S2 livre J3
  (`v1.1.0`, dossier autonome). X0 abandonne vgpu. Complément M3 : les deux
  échecs GPU Metal sont classés, seuils inchangés. X3 bloqué (1080p SDR).
  Ces travaux constituent le socle historique ; leurs validations ne ferment
  pas les défauts UX/UI observés le 12 septembre.
- **Film F6 : conformité de fluidité toujours ouverte.** Quatre améliorations Film
  sont implémentées et inspectées ; F5 est non retenu. Parité et contrôles
  fonctionnels passent ; le budget global de fluidité reste rouge. La poursuite
  conserve le look avec une palette moins coûteuse et un chronométrage corrigé ;
  [dernier bilan](docs/validation/FILM-FLUIDITY-2026-10-11.md).
  [Contrats et effort IA](docs/roadmap/FILM.md), [preuves](docs/validation/FILM-2026-10-11.md).
  U0–U8 validés localement. U7 mesuré, optimisation
  **non retenue**. Huit bugs d’audit clos localement. Pas de fusion `main`,
  pas de tag.
- Source de statut : la table de cet index. Fiches techniques liées par ID.
- Conventions et carte du code : [CONTEXTE](docs/roadmap/CONTEXTE.md).
- Travail économe en tokens : [EXECUTION-IA](docs/roadmap/EXECUTION-IA.md).
- `vgpu` : [essai X0 abandonné](docs/roadmap/VGPU.md), sans migration.
- Historique P0–P4 : [archive](docs/roadmap/HISTORIQUE-2026-09-05.md), à ouvrir seulement si nécessaire.

Ne pas charger toutes les fiches dans une session : lire l'ID actif et les
résultats de ses dépendances. La roadmap entière sert à planifier, pas de prompt
à recopier à chaque changement.

<a id="tone-mapping-agx"></a>

## Suite visuelle du bilan du 31 octobre 2026

Lots issus du bilan visuel du 31 octobre. Un lot = un commit isolé, avec
captures avant/après WebGL2 et contrôles `check`, `lint`, `npm test`.
Preuves : [AG1](docs/validation/AGX-2026-10-31.md), puis
[AG2–AG10](docs/validation/VISUEL-2026-11.md). Parité WebGL2/WebGPU
passante sur toute la suite ; le coût reste à mesurer sur un créneau GPU calme.

| Lot | Résultat attendu | Effort IA | Statut |
| --- | --- | --- | --- |
| AG1 | AgX en Cinéma, ivoire réservé au plus chaud, Physique inchangée | S | Implémenté ; WebGL2, parité WebGPU et contrôles passants ; coût à mesurer |
| AG2 | Voie lactée plus nette, moins beige, précalcul non dupliqué | S/M | Implémenté ; WebGL2 et contrôles passants |
| AG3 | Champ d'étoiles faibles plus dense et coloré | S/M | Commité le 10 novembre avec les adaptations vgpu (`ce9a88c`) ; coût non validé, `test:star-points` et `test:star-footprint` en échec |
| AG4 | Anneau de photons modulé, moins « tracé » | M | Étudié, non retenu : le trait est l'image secondaire physique du disque |
| AG5 | Bord externe du disque fondu, sans traînées | M | Réexaminé, sans changement : bord V3 déjà fondu en qualité medium |
| AG6 | Agrandissement bicubique des rendus sous-résolus | M | Implémenté en Cinéma ; WebGL2 et contrôles passants ; gain modeste |
| AG7 | Ouverture en fondu, sans image provisoire floue | S | Implémenté ; banc navigateur et contrôles passants |
| AG8 | Détail du disque en gros plan | M | Implémenté ; WebGL2 et contrôles passants ; gain modeste |
| AG9 | Cadrage adapté au portrait | S | Implémenté ; WebGL2 et contrôles passants ; paysage identique |
| AG10 | Exposition initiale propre au style Physique | S | Implémenté par l'adaptation automatique (jusqu'à ~−1 EV de près) ; contrôles passants |

<a id="sequence-fluidite-apres-revue-claude"></a>

## Séquence fluidité après revue Claude — 17 octobre 2026

Cette table est la source des statuts. [La fiche IA](docs/roadmap/KERR-CACHE-IA.md)
contient les efforts, dépendances, décisions de poursuite et preuves attendues.
La référence et les diagnostics sont exécutés ; le rendu applicatif reste
celui du candidat précédent. [Bilan et reprise](docs/validation/KERR-CACHE-2026-10-17.md).

| Lot | Résultat attendu | Statut |
| --- | --- | --- |
| [KC0](docs/roadmap/KERR-CACHE-IA.md#kc0) | Référence locale et manifeste | Validé localement |
| [KC2a](docs/roadmap/KERR-CACHE-IA.md#kc2a) | Diagnostic des événements et de la mémoire | Diagnostic terminé ; B candidate, allocations et coût à valider au prototype |
| [KC1a](docs/roadmap/KERR-CACHE-IA.md#kc1a) | Protocole statistique et fixtures séparées | Contrôles locaux passants ; protocole prêt pour le pilote |
| [KC1b](docs/roadmap/KERR-CACHE-IA.md#kc1b) | Coût réel 1/4 rayons et calibration | Pilote v2 contaminé par le simulateur iOS (environ 75 % du GPU) ; [protocole v3](docs/validation/KERR-PERFORMANCE-PROTOCOL.md#version-3) avec charge GPU attribuée par processus et k par cellule ; trois pilotes v3 du 8 novembre arrêtés (11 tirages perturbés sur 14, 15 puis 18) : sous notre charge, la mesure par processus crédite tout petit client GPU étranger de 5 à 28 % ; [protocole v4](docs/validation/KERR-PERFORMANCE-PROTOCOL.md#version-4) préparé (GPU étranger jugé navigateur fermé, avant et après chaque tirage) ; limite de GPU étranger fixée à 10 % avant son pilote ; pilote v4 du 9 novembre arrêté au 79e tirage : fenêtres GPU propres, 11 tirages perturbés par le CPU étranger (analyses de fond de macOS, Piano Lab) au-delà de 150 % ; deux relances du 10 novembre sans aucun tirage (redémarrage de Portly, puis [aucun créneau calme en 14 heures](docs/validation/KERR-CACHE-2026-10-17.md)) ; **en pause depuis le 11 novembre (décision D1)**, fichiers d'outils libérés ; reprise sur machine calme par un nouveau pilote v4 |
| [KG1](docs/roadmap/KERR-CACHE-IA.md#kg1) | Fluidité pendant les gestes | Attend la reprise de KC1b, en pause |
| [KA1](docs/roadmap/KERR-CACHE-IA.md#ka1) | Auto fondé sur le coût par régime | À faire après diagnostic et décision KG1 |
| [KC2b](docs/roadmap/KERR-CACHE-IA.md#kc2b) | Expérience de coût du cache | B candidate ; attend la reprise de KC1b, en pause, et le contrat KA1 |
| [KC3](docs/roadmap/KERR-CACHE-IA.md#kc3) | Prototype fidèle sur les rayons sélectionnés | Conditionnel à KC2b |
| [KC4](docs/roadmap/KERR-CACHE-IA.md#kc4) | Intégration cache et Auto | Conditionnel à KC3 et KA1 |
| [KV1](docs/roadmap/KERR-CACHE-IA.md#kv1) | Validation et passation du candidat retenu | À faire après décisions des lots précédents |

L'objectif antérieur de fluidité reste bloqué sur ses preuves ; cette roadmap
ne le clôt pas. KG1 vise les gestes, KC2b–KC4 le repos animé. Un cache rejeté
ne devient pas une fonctionnalité livrée. La variante A à échantillonnage fixe
reste une option hors budget à décider explicitement.

## Séquence Film du 11 octobre 2026

| Lot | Livrable | Effort IA | Tokens estimés | Statut |
| --- | --- | --- | --- | --- |
| F0 | Référence et diagnostic de parité | S | 2–4k | Validé localement |
| F1 | Palette ivoire et ambre | M | 5–8k | Implémenté ; budget global non validé |
| F2 | Halo IMAX diffus | M | 4–7k | Implémenté ; budget global non validé |
| F3 | Bord de l'ombre plus discret | S | 3–5k | Implémenté ; budget global non validé |
| F4 | Vue Film partageable | M | 4–6k | Contrôles applicatifs passants ; validation globale non close |
| F5 | Étude du scintillement | L | 10–18k | Étude terminée, filtre non retenu |
| F6 | Validation et galerie locale | M | 5–8k | Images/parité passantes ; chronométrage corrigé ; confirmation de fluidité en échec |

Contrats : [FILM](docs/roadmap/FILM.md). Budget nominal 33–56k tokens,
enveloppe indicative avec réserve 41–70k ; consommation réelle non mesurée.
Le candidat de surface précédent est conservé dans le snapshot F0.

<a id="sequence-uxui-issue-de-laudit-du-12-septembre-2026"></a>

## Séquence UX/UI issue de l'audit du 12 septembre 2026

Cette table est la **source unique des statuts U0–U8**. Les contrats, fichiers,
reproductions, critères d'acceptation, commandes et prompt de reprise sont dans
le [handoff Grok](docs/roadmap/UX-UI-HANDOFF-GROK.md). Les constats sont étayés
dans le [bilan Impeccable et concurrence](docs/audits/2026-09-12/BILAN.md).
La préparation de cette roadmap n'exécute pas les lots applicatifs.

| ID | Résultat attendu | Effort indicatif | Dépendances | Statut |
| --- | --- | --- | --- | --- |
| [U0](docs/roadmap/UX-UI-HANDOFF-GROK.md#u0) | Reprise exacte, changements locaux et preuves conservés | S | — | Validé localement |
| [U1](docs/roadmap/UX-UI-HANDOFF-GROK.md#u1) | Masque noir expliqué/corrigé ; contrôle d'images terminé | M, à réestimer selon cause | U0 | Validé localement |
| [U2](docs/roadmap/UX-UI-HANDOFF-GROK.md#u2) | URLs, caméra et qualité cohérentes ; BUG-01/02/03 | M | U0 | Validé localement |
| [U3](docs/roadmap/UX-UI-HANDOFF-GROK.md#u3) | Focus, aide et secours de copie accessibles ; BUG-04/05/08 | S/M | U0 | Validé localement |
| [U4](docs/roadmap/UX-UI-HANDOFF-GROK.md#u4) | Réglages hiérarchisés et parcours essentiels simples | M | U2, U3 ; diagnostic initial U1 documenté | Validé localement |
| [U5](docs/roadmap/UX-UI-HANDOFF-GROK.md#u5) | Comparaison et panneaux utilisables sur mobile ; BUG-06/07 | M | U4 | Validé localement |
| [U6](docs/roadmap/UX-UI-HANDOFF-GROK.md#u6) | Trois explorations physiques courtes et réversibles | M | U5 | Validé localement |
| [U7](docs/roadmap/UX-UI-HANDOFF-GROK.md#u7) | Coût au repos et fluidité mesurés, optimisation si justifiée | M/L | U1 clos, U2 stable | Validé localement (non retenu) |
| [U8](docs/roadmap/UX-UI-HANDOFF-GROK.md#u8) | Candidat local UX1, distribution vérifiée et manifeste des preuves | M | U1–U6 ; U7 si inclus | Validé localement |

Commencer par U0 puis une passe U1 bornée. Une enquête de rendu plus longue
ne bloque pas les corrections indépendantes U2/U3 ; elle reste une condition
de clôture visuelle d'UX1. Les dépendances n'autorisent pas des tests GPU simultanés.
UX1 est un jalon interne, sans changement automatique de version ni publication.
Les efforts sont qualitatifs ; aucune durée ni consommation de tokens n'a été mesurée.

## Ce qui est déjà fait et ce qui reste dans le socle historique

| Ancienne priorité | État à `24d1e5b` | Suite précise |
| --- | --- | --- |
| P0 — stabilisation | Livrée, cas Kerr historique classé sans émission | S0 pour robustesse de fonctionnement |
| P1 — références/mesures | Livrées sur un domaine défini | M0–M3 pour répétabilité, radiance et couverture matérielle |
| P2 — styles | Réglage livré ; séparation des effets encore partielle | R0/R1 pour les conventions Physique |
| P3 — tables Schwarzschild | Livrées avec comparaisons | R3 pour leur cohérence avec le disque amélioré |
| P4 — disque/transfert | Modèle versionné ; spectre Physique et quadrature R3 | X1–X4 différés |
| P5 — comparaison/pédagogie | C0–C5 : paire, repères, photons, presets | X0 abandonné ; X1–X4 différés |
| Fluidité Kerr | Limitations reconnues, gain global non établi | K0–K5 |
| WebGPU matériel | Apple Metal 3 identifié (M3) ; deux suites GPU hors seuil | X0 abandonné ; WebGL2 reste le défaut |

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

M0–M3, K0–K5, R0–R5, C0–C5 et S0–S2 (J3) sont **validés** ([preuve](docs/validation/README.md)). Les dépendances
indiquent quand commencer l'implémentation ; préparer une fixture ou consulter
une référence ciblée peut précéder leur fermeture. K2 s'est fermé par une
décision étayée (variante B retenue, A rejetée), sans gain de fluidité global.
K3 publie le compromis des inachevés visibles à coût fixé. K4 retire le
coasting par frame et l'auto sans hystérésis. K5 compare `b58b9e4` à `19754a9`
à medium identique : près/haut spin ~53–68 % GPU en moins, 0 non résolu Cinéma,
48 Physique restants.

| ID | Livrable | Effort | Tokens estimés | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [M0](docs/roadmap/MESURES.md#m0) | Référence et preuves | S | 3–5k | — | Très élevé | Validé |
| [M1](docs/roadmap/MESURES.md#m1) | Fixtures et temps déterministes | M | 6–10k | M0 | Très élevé | Validé |
| [M2](docs/roadmap/MESURES.md#m2) | Mesures radiance, coût et statuts | M | 5–9k | M1 | Très élevé | Validé |
| [M3](docs/roadmap/MESURES.md#m3) | Validation WebGPU matérielle | S | 3–6k | M0 ; matériel | Conditionnel | Validé |
| [K0](docs/roadmap/KERR.md#k0) | Diagnostic Kerr émissif | M | 6–10k | M2 | Très élevé | Validé |
| [K1](docs/roadmap/KERR.md#k1) | Intégration et événements ciblés | L | 10–18k | K0 | Élevé | Validé |
| [K2](docs/roadmap/KERR.md#k2) | Étude de terminaison émissive sûre | L | 12–22k | K0, R2 | Conditionnel | Validé |
| [K3](docs/roadmap/KERR.md#k3) | Profils précision/budget | M | 6–10k | K1 ; décision K2 | Élevé | Validé |
| [K4](docs/roadmap/KERR.md#k4) | Qualité automatique et mouvement | M | 6–10k | K3 | Élevé | Validé |
| [K5](docs/roadmap/KERR.md#k5) | Bilan Kerr à qualité comparable | M | 4–7k | K4, R3, R4 | Élevé | Validé |
| [R0](docs/roadmap/RADIATIF.md#r0) | Contrat radiométrique | M | 4–7k | M0 | Très élevé | Validé |
| [R1](docs/roadmap/RADIATIF.md#r1) | Transfert Physique commun à spin nul | M | 6–10k | R0, M1 | Élevé | Validé |
| [R2](docs/roadmap/RADIATIF.md#r2) | Couleur thermique contrôlée | L | 12–20k | R1 | Élevé | Validé |
| [R3](docs/roadmap/RADIATIF.md#r3) | Convergence du disque texturé | L | 8–14k | R2, M2 | Très élevé | Validé |
| [R4](docs/roadmap/RADIATIF.md#r4) | Exposition, détails et effets | M | 8–14k | M2 | Élevé | Validé SDR / V1 |
| [R5](docs/roadmap/RADIATIF.md#r5) | Validation et documentation P4 | M | 6–10k | R3, R4, K5 | Élevé | Validé |
| [C0](docs/roadmap/COMPARAISON.md#c0) | Contrat de comparaison | M | 4–7k | M1, R0 | Très élevé | Validé |
| [C1](docs/roadmap/COMPARAISON.md#c1) | Deux images complètes | L | 10–18k | C0, R1 | Élevé | Validé |
| [C2](docs/roadmap/COMPARAISON.md#c2) | Post-traitement et navigation isolés | M | 6–10k | C1, R4 | Élevé | Validé |
| [C3](docs/roadmap/COMPARAISON.md#c3) | Repères horizon et ISCO | M | 6–10k | C2 | Moyen | Validé |
| [C4](docs/roadmap/COMPARAISON.md#c4) | Région photonique et explications | M | 5–9k | C3, R5 | Élevé | Validé |
| [C5](docs/roadmap/COMPARAISON.md#c5) | Presets, liens et captures | M | 8–12k | C2, C4 | Élevé | Validé |
| [S0](docs/roadmap/LIVRAISON.md#s0) | Pannes et ressources GPU | M | 6–10k | M1 | Élevé | Validé comparaison |
| [S1](docs/roadmap/LIVRAISON.md#s1) | Contrôles, tactile et accessibilité | M | 6–10k | M1 ; C2 si comparaison | Élevé | Validé comparaison |
| [S2](docs/roadmap/LIVRAISON.md#s2) | Intégration et livraison | M | 4–7k | S0, S1 ; critères du jalon | Élevé | Validé J3 |

## Expériences optionnelles

X0 est **abandonné** (essai Node/Dawn fait). X3 est **bloqué** sur cet écran
1080p SDR. X1, X2 et X4 restent **différés**.
Leur budget concerne l’essai décrit, pas une intégration complète en production.

| ID | Étude | Effort | Tokens estimés | Déclencheur/dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| [X0](docs/roadmap/VGPU.md#x0) | Prototype de tests vgpu/Node | M | 4–8k | M1, M2 | Faible | Abandonné |
| [X1](docs/roadmap/EXPERIENCES.md#x1) | Autre chemin de calcul Kerr | XL | 25–45k | K5 ; limite démontrée | Incertain | Différé |
| [X2](docs/roadmap/EXPERIENCES.md#x2) | Échantillonnage/reprojection temporelle | XL | 20–35k | K4, M2 | Incertain | Différé |
| [X3](docs/roadmap/EXPERIENCES.md#x3) | Validation HDR/PQ | M | 6–12k | R4 ; écran adapté | Conditionnel | Bloqué (1080p SDR) |
| [X4](docs/roadmap/EXPERIENCES.md#x4) | CI minimale | M | 4–7k | M1, M2 | Selon fréquence | Différé |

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
   le blocage sans suspendre les autres chantiers. **X0** a été exécuté après
   M1/M2 et abandonne vgpu.

Cet ordre est une dépendance de travail, pas une demande de lancer plusieurs
agents. Les expériences X1/X2 attendent une limite démontrée par le socle.

## Trois définitions explicites de « fini »

| Jalon | Travail requis | Ce que l'on peut annoncer | Ce qui reste ouvert |
| --- | --- | --- | --- |
| J1 — contemplation consolidée | M0/M1/M2/K0, R4, S0/S1/S2 en mode simple | Version autonome stable sur la plateforme testée, image et contrôles vérifiés | Modèle Physique partiel, deux vues complètes, optimisations Kerr non prouvées |
| J2 — P4 et Kerr documentés | J1 + R0–R5 et K1–K5 ; décision M3 explicite | Modèle du disque défini et convergent dans son domaine ; compromis Kerr quantifié | P5 ; WebGPU matériel si indisponible ; expériences avancées |
| J3 — pédagogique complète | J2 + C0–C5, S0/S1/S2 revalidés sur la comparaison | Deux vues comparables, repères corrects, liens/presets reproductibles | Limites scientifiques déclarées et éventuelles plateformes non testées |

Choix utilisateur : livrer J1 comme V1, sans attendre J2/J3. J1 est terminé ;
J2 est documenté (R/K/M3) ; J3 est livré sur `s2-j3-delivery` (pas fusionné
dans `main`, pas de tag).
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

```text
Lot à reprendre : F6, conformité du budget de fluidité
Fiche : docs/roadmap/FILM.md ; preuves : docs/validation/FILM-FLUIDITY-2026-10-11.md
Base réelle : m3-metal-gpu-diag, aaf56ab + surface locale + Film + normalisation simplifiée
État : quatre retouches implémentées ; F5 non retenu ; look Film conservé à 1/255 max
Parité finale : dix vues passantes ; comparaison RMSE 2,3287 → 2,3002
Physique et portrait figé : avant/après identiques sur les deux API
Contrôles : compilation, CPU, GPU disque, liens, gestes, exposition, comparaison passants
Chronométrage : enveloppe GPU (passes chevauchantes), horloge isolée 0,005 ms, test réel passant
Dernier benchmark : paired-costs-confirmation.json, échec sur quatre scénarios / cinq critères
Geste WebGPU dernière série : 14,855 → 14,940 ms médiane ; p95 17,605 → 18,210 ms
Poste : forte charge concurrente enregistrée ; aucune tâche extérieure interrompue
Livraison locale : galerie optimized-proof/preview.html ; commit/push et GPT Sites autorisés le 12/10
Suite : vérifier les performances en conditions maîtrisées puis optimiser si nécessaire
Historique : U0–U8 clos, U7 non retenu ; écarts Metal M3 conservés ; X3 bloqué
Consommation IA : non mesurée
```

À chaque reprise, actualiser ce bloc avec les résultats du lot actif.
Les fiches détaillées servent de spécification ; conserver un seul état courant
ici évite que trois documents annoncent des statuts contradictoires.
