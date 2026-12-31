# Gargantua — bilan des versions et des chantiers

[Feuille de route active](../../ROADMAP.md) · [Mesures](../validation/README.md)

Les dates et ordres de travail ci-dessous décrivent les chantiers à leur époque.
Les fiches de validation donnent le périmètre exact des résultats. Les anciennes
passations sont conservées en fin de page pour retrouver les décisions techniques.

## Versions publiées

La V2 utilise WebGPU et les shaders WGSL. Les lots W0–W2 couvrent la migration
et la validation matérielle. La V1 contemplative (J1) reste disponible dans
`legacy/` comme secours WebGL2. Le cache géodésique WebGPU, le chargement du
ciel et des tables en arrière-plan, et le bloom allégé sont livrés (F1, F2, F5).
L’image Cinéma intègre le disque filamentaire, le tone mapping filmique et le
preset Interstellar (I1–I3). La [V2.0.0](../../RELEASE_V2.md) ajoute la qualité
pilotée au temps GPU, le tracé de mouvement à résolution réduite, la nouvelle
interface et le cache compact Schwarzschild.
[Preuve matérielle V2](../validation/V2.md).
La [V2.1.0](../../RELEASE_V2_1.md) livre le chantier « Ciel physique » (E1–E6) :
étoiles ponctuelles lentillées, ciel en cubemap, Doppler du ciel, retard de
propagation sur le disque, catalogue HYG à V ≤ 9 et sonde optionnelle.

- **V2.1.0 : livrée** (tag `v2.1.0`, fusionnée dans `main`) ; [notes](../../RELEASE_V2_1.md).
- **V2.0.0 : livrée** (tag `v2.0.0`) ; [notes](../../RELEASE_V2.md), [preuve](../validation/V2.md).
- **V1 : jalon J1 livré** ; [notes et limites](../../RELEASE_V1.md), [preuve](../validation/V1.md).

## Fluidité et look Interstellar (octobre 2026)

Bilan, liste priorisée et fiches : [FLUIDITE-LOOK](FLUIDITE-LOOK.md).
Cahier des charges de la suite : [HANDOFF_CODEX.md](../../HANDOFF_CODEX.md).
Décision du 15 octobre 2026 : **WebGPU seul**, V1 WebGL2 figée en secours ([chantier W](FLUIDITE-LOOK.md#4-chantier-w--webgpu-seul-décision-du-15-octobre-2026)).
La section suivante donne le bilan de la finalisation V2.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| [F0](FLUIDITE-LOOK.md#f0--cache-géodésique--livré-webgl2) | Cache géodésique WebGL2, image figée | L | V1 | Très élevé | Validé WebGL2 ([preuve](../validation/F0.md)) |
| F1 | Port WGSL/WebGPU du cache | M | F0 | Élevé | Validé ([preuve](../validation/F1.md)) |
| F2 | Démarrage sans gel (Worker, IndexedDB) | M | — | Très élevé | Validé ([preuve](../validation/F2.md)) |
| F3 | Pilote de qualité au temps GPU | M | F0 | Très élevé | Validé avec limite SwiftShader ([preuve](../validation/F3.md)) |
| F4 | Résolution de mouvement et mise à l’échelle | M | F3 | Élevé | Validé ([preuve](../validation/F4.md)) |
| F5 | Bloom allégé | S | — | Moyen | Validé ([preuve](../validation/F5.md)) |
| F6 | Cache petite mémoire | S | F0 | Moyen | Validé pour Schwarzschild ([preuve](../validation/F6.md)) |
| F7 | Anticrénelage progressif en mode cache | M | F0 | Moyen | Prototype non retenu ([preuve](../validation/F7.md)) |
| I1 | Disque filamentaire cisaillé | M | F1 | Très élevé | Validé ([preuve](../validation/I1.md)) |
| I2 | Tone mapping filmique, exposition recalée | S | — | Très élevé | Validé ([preuve](../validation/I2.md)) |
| I3 | Preset Interstellar | S | I2 | Élevé | Validé ([preuve](../validation/I3.md)) |
| I4 | Épaisseur et bords doux | M | I1 | Moyen | Validé ([preuve](../validation/I4.md)) |
| I5 | Étoiles nettes | M | F2 | Élevé | Validé ([preuve](../validation/I5.md)) |
| I6 | Tour cinématique v2 | S | — | Moyen | Validé ([preuve](../validation/I6.md)) |
| U1 | Menu à deux niveaux, HUD performance | S | F3 | Élevé | Validé ([preuve](../validation/U1.md)) |
| W0 | Tests sur WebGPU matériel (ferme M3) | S | — | Très élevé | Validé ([preuve](../validation/W0.md)) |
| W1 | WebGPU par défaut, secours V1 figée | S | W0 | Très élevé | Validé ([preuve](../validation/W.md)) |
| W2 | Retrait de WebGL2 (moteur, GLSL, outils) | M | W1 | Élevé | Validé ([preuve](../validation/W.md)) |
| F8 | Cache réutilisé en rotation de lacet | M | W2 | Très élevé | Prototype non retenu ([preuve](../validation/F8.md)) |
| Q1–Q3 | Outillage, extraction de `frame()`, CI | S–M | — | Élevé | Q1 validé ; Q2 → N2 ; Q3 remplacé par N3 (pas de CI hébergée) |

## Finalisation V2 (16 octobre 2026)

But : terminer l’application — code nettoyé, défauts visibles corrigés, image
embellie, fluidité et interface finies, puis livraison V2. Cahier des charges
détaillé, lot par lot : [HANDOFF_CODEX.md](../../HANDOFF_CODEX.md).
Ordre : **N1 → N3 → I5 → I7 → N2 → F8 → F3 → F4 → I4 → I8 → I9 → I6 → U1 → U2 → (F6, F7) → L1**.
Lots shader et lots JavaScript parallélisables ; I4, I8, I9 l’un après l’autre.

| ID | Livrable | Phase | Effort | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| N1 | Code mort WGSL/JS/outils, documentation à jour | Nettoyage | S | Élevé | Validé ([preuve](../validation/N1.md)) |
| N3 | Tests indépendants de l’ordre, `npm run verify` / `verify:gpu`, hook local | Nettoyage | S | Élevé | Validé ([preuve](../validation/N3.md)) |
| N2 | Découpage de `createGPURenderer` et `frame()` (ex-Q2), image identique | Nettoyage | M | Moyen | Validé ([preuve](../validation/N2.md)) |
| I5 | Étoiles nettes (traits en arcs visibles partout), ciel 2048 | Image | M | Très élevé | Validé ([preuve](../validation/I5.md)) |
| I7 | Anneau photonique visible à travers le disque avant | Image | S | Élevé | Validé ([preuve](../validation/I7.md)) |
| F8 | Cache réutilisé en rotation de lacet | Fluidité | M–L | Très élevé | Prototype non retenu ([preuve](../validation/F8.md)) |
| F3 | Pilote de qualité au temps GPU | Fluidité | M | Très élevé | Validé avec limite SwiftShader ([preuve](../validation/F3.md)) |
| F4 | Résolution réduite en mouvement | Fluidité | M | Élevé | Validé ([preuve](../validation/F4.md)) |
| I4 | Épaisseur et bords doux du disque | Image | M | Moyen | Validé ([preuve](../validation/I4.md)) |
| I8 | Dégradé de couleur chaud du disque (Cinéma) | Image | S | Élevé | Validé ([preuve](../validation/I8.md)) |
| I9 | Détail du disque en vue rapprochée | Image | S–M | Élevé | Validé ([preuve](../validation/I9.md)) |
| I6 | Tour cinématique v2 | Image | S | Moyen | Validé ([preuve](../validation/I6.md)) |
| U1 | Menu Essentiel / Avancé, HUD performance | Interface | S–M | Élevé | Validé ([preuve](../validation/U1.md)) |
| U2 | Premier lancement sur le preset Interstellar, finitions UI, mobile | Interface | S | Élevé | Validé ([preuve](../validation/U2.md)) |
| F6 | Cache petite mémoire | Fluidité | S | Moyen | Validé pour Schwarzschild ([preuve](../validation/F6.md)) |
| F7 | Anticrénelage des bords | Fluidité | M | Moyen | Prototype non retenu ([preuve](../validation/F7.md)) |
| L1 | Livraison V2 (version, notes, paquet, preuve) — sans fusion ni tag implicites | Livraison | S | Très élevé | V2.0.0 livrée, validée sur GTX 1070 ([preuve](../validation/V2.md)) |

## Ciel physique (29 novembre 2026)

But : étoiles ponctuelles amplifiées par la lentille, ciel sans artefact,
Doppler du ciel et retard de propagation. Fiches : [CIEL](CIEL.md).
Décision : **pas de chemin WebGL2** pour ce chantier.
Ordre : **E1 → E2 → E3 → E4 → E5**, E6 optionnel ; E7 après la V2.1.0.

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| [E1](CIEL.md#e1) | Étoiles ponctuelles amplifiées par la lentille | M–L | — | Très élevé | Actif par défaut, repli par `?pstars=0` ([mesures](../validation/E1.md)) |
| [E2](CIEL.md#e2) | Fond diffus sans artefact polaire, flux corrigé | M | E1 | Élevé | Fait : ciel en cubemap, flux constant à 0,02 % ([preuve](../validation/E2.md)) |
| [E3](CIEL.md#e3) | Doppler et intensité du ciel pour l'observateur | S–M | E1 | Élevé | Validé ([mesures](../validation/E3.md)) |
| [E4](CIEL.md#e4) | Retard de propagation sur le disque | M | — | Moyen | Validé ([mesures](../validation/E4.md)) |
| [E5](CIEL.md#e5) | Catalogue plus dense | M | E1 | Moyen | HYG à V ≤ 9, embarqué ([mesures](../validation/E5.md)) |
| [E6](CIEL.md#e6-optionnel) | Sonde en orbite lentillée | M | E1 | Faible | Fait, optionnel (`?probe=1`, [mesures](../validation/E6.md)) |
| [E7](CIEL.md#e7) | Étoiles ponctuelles en Kerr 2 × 2 | S | E1 | Moyen | Fait ([mesures](../validation/E7.md)) |

## Soleil (16 décembre 2026)

But : une quatrième destination, réaliste de loin comme au ras du limbe, dans
les trois éditions. Plan détaillé : [SOLEIL](SOLEIL.md) ; recettes
et temps GPU validés par un [prototype](soleil/prototype.wgsl).
Ordre : **SOL0 → SOL8**.

| ID | Livrable | Effort | Dépendances | Statut |
| --- | --- | --- | --- | --- |
| SOL0 | Destination, caméra, pipeline, trois éditions | L | — | Fait ([mesures](../validation/SOL.md)) |
| SOL1 | Photosphère : granules, taches, centre-bord | M | SOL0 | Fait ([mesures](../validation/SOL.md)) |
| SOL2 | Chromosphère : fibrilles, plages, réseau | M | SOL1 | Fait ([mesures](../validation/SOL.md)) |
| SOL3 | Boucles coronales analytiques | L | SOL2 | Fait ([mesures](../validation/SOL.md)) |
| SOL4 | Protubérances, filaments, spicules | L | SOL3 | Fait ([mesures](../validation/SOL.md)) |
| SOL5 | Couronne, exposition, bloom | M | SOL4 | Fait ([mesures](../validation/SOL.md)) |
| SOL6 | Éruptions et pluie coronale | M | SOL5 | Fait ([mesures](../validation/SOL.md)) |
| SOL7 | Fluidité : 60 i/s dans toutes les vues | M | SOL6 | Fait ([mesures](../validation/SOL.md)) |
| SOL8 | Image du menu, options, tests, documentation | S | SOL7 | Fait ([mesures](../validation/SOL.md)) |

## Matière et son (22–26 décembre 2026)

But : que chaque endroit où la caméra peut aller ait de la matière, comme dans
les plans rapprochés d'*Interstellar*. Fiches et critères :
[MATIERE](MATIERE.md) ; [mesures](../validation/MATIERE.md).
Les lots MA1 à MA20 et SON1 à SON3 précèdent MA21 et SON4 (`8682b54`).

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| MA1 | Gaz en volume dans le disque proche | L | — | Très élevé | Fait |
| MA2 | Filaments continus, mêmes avec et sans cache | M | MA1 | Élevé | Fait |
| MA3 | Planète océan jusqu'au ras des vagues | L | — | Très élevé | Fait |
| MA4 | Plans à choisir et survol filmé | M | MA1, MA3 | Élevé | Fait |
| MA5 | Première image à froid en 3,3 s | M | — | Très élevé | Fait |
| MA6 | Audit : 16 défauts d'état corrigés, tests au hasard | M | — | Élevé | Fait |
| MA7 | 60 i/s dans le gaz et au ras de l'eau | L | — | Très élevé | Fait ([mesures](../validation/MATIERE.md#ma7--60-is-dans-le-gaz-et-au-ras-de-leau)) |
| MA8 | Gaz qui s'éclaire et se porte ombre | M | MA7 | Très élevé | Fait ([mesures](../validation/MATIERE.md#ombres-du-gaz-ma8)) |
| MA9 | Planète de glace | L | MA7 | Très élevé | Fait ([mesures](../validation/MATIERE.md#planète-de-glace-ma9)) |
| MA10 | Vaisseau à l'échelle | M | — | Très élevé | Fait ([mesures](../validation/MATIERE.md#vaisseau-à-léchelle-ma10)) |
| MA11 | Vague qui déferle, embruns | M | MA7 | Élevé | Fait ([mesures](../validation/MATIERE.md#vague-qui-déferle-ma11)) |
| MA12 | Plongée jusqu'à l'horizon, dans la matière | L | MA8 | Élevé | Fait ([mesures](../validation/MATIERE.md#plongée-jusquà-lhorizon-ma12)) |
| MA13 | Éruptions du disque | M | MA8 | Élevé | Fait ([mesures](../validation/MATIERE.md#éruptions-du-disque-ma13)) |
| MA14 | Volume en Schwarzschild | S–M | MA7 | Moyen | Fait ([mesures](../validation/MATIERE.md#gaz-sans-rotation-ma14)) |
| MA15 | Anneau photonique sans pointillés | S–M | — | Élevé | Fait ([mesures](../validation/MATIERE.md#anneau-photonique-ma15)) |
| MA16 | Film hors ligne en 4K | M | — | Moyen | Fait ([mesures](../validation/MATIERE.md#film-hors-ligne-ma16)) |
| MA17 | Air et particules autour du vaisseau | S | MA10 | Élevé | Fait ([mesures](../validation/MATIERE.md#air-autour-du-vaisseau-ma17)) |
| MA18 | Lumière volumétrique dans l'anneau, en option | M | MA9 | Élevé | Fait ([mesures](../validation/MATIERE.md#lumière-volumétrique-ma18)) |
| MA19 | Vue depuis le cockpit du vaisseau | M | MA10 | Élevé | Fait ([mesures](../validation/MATIERE.md#cockpit-ma19)) |
| MA20 | Cockpit d'après le film : pénombre, écrans, console, baies | M | MA19 | Élevé | Fait ([mesures](../validation/MATIERE.md#cockpit-daprès-le-film-ma20)) |
| SON1 | Sons du vaisseau, silence dehors | M | MA19 | Élevé | Fait ([mesures](../validation/MATIERE.md#sons-du-vaisseau-son1)) |
| SON2 | Sons des planètes : vent, vagues, glace | M | SON1 | Moyen | Fait ([mesures](../validation/MATIERE.md#sons-des-planètes-son2)) |
| OPT1 | Mode « PC léger » : la même image, moins de travail par pixel | M | MA20 | Élevé | Fait ([mesures](../validation/MATIERE.md#mode--pc-léger--opt1)) |
| SON3 | Orgue en option, composition originale | S | SON1 | Moyen | Fait ([mesures](../validation/MATIERE.md#orgue-son3)) |
| MA21 | Quatre blocs moteurs, poussée affichée et visible, horizon local | S | MA20 | Élevé | Fait ([mesures](../validation/VAISSEAU.md)) |
| SON4 | Montée en régime, structure sous charge et décharge pneumatique, transitions et pause | S | SON1 | Élevé | Fait ([écoute et tests](../validation/VAISSEAU.md)) |
| MA22 | Stabilité en mouvement : arcs du disque, gaz rasant et vaisseau (harnais 300 images) | M | PL15, MA21 | Élevé | Validé sur branche `feat/light-mode-and-organ` ([mesures](../validation/MATIERE.md#stabilité-en-mouvement-ma22)) |
| MA23 | Gaz sans ridules ni pointillés, ligne de lumière lisse autour de l’ombre, éruption sans coupure | M | MA22 | Élevé | Validé sur branche `feat/light-mode-and-organ` ([mesures](../validation/MATIERE.md#gaz-sans-ridules-ma23)) |
| MA24 | Décor du plan Vaisseau allégé, gaz sans couture | M | MA23 | Élevé | Validé sur branche `feat/light-mode-and-organ` ([mesures](../validation/MATIERE.md#décor-allégé-sans-couture-ma24)) |
| VA1 | Passage à bord du vaisseau suivi (6,2 Rs), retour caméra extérieure, rechargement URL 2 éditions web et natif | M | MA21, SON4 | Élevé | Validé sur branche `feat/light-mode-and-organ` ([tests](../validation/VAISSEAU.md#points-ouverts)) |
| SON5 | Ambiance et bruitages synchronisés des films MP4 et MKV | M | MA16, SON1, SON2 | Élevé | [Tests locaux](../validation/VAISSEAU.md#films-sonorisés-son5) |

## Nébuleuse (26 décembre 2026)

NEB0 a permis de retenir le volume 256³ simple pour NEB1
([mesures sur GTX 1070](NEBULEUSE.md#résultats-neb0)). NEB1 et NEB2 remplacent les
piliers dessinés par une érosion simulée et une peau de gaz lumineuse
([contrôles](NEBULEUSE.md#résultats-neb1-et-neb2)). NEB3 ajoute 9 000 étoiles qui
rougissent et s’éteignent derrière la poussière ([contrôles](NEBULEUSE.md#résultats-neb3)). NEB4 en fait la
cinquième destination des trois éditions, avec caméra libre, survol guidé et ambiance
([contrôles](NEBULEUSE.md#résultats-neb4)). NEB5 les place, en option, dans le ciel de
Gargantua ([contrôles](NEBULEUSE.md#résultats-neb5)). NEB6 les montre en infrarouge, au bouton ou à la touche `X`
([contrôles](NEBULEUSE.md#résultats-neb6)).

## Planètes (25 décembre 2026)

But : que les planètes tiennent la comparaison avec le film et avec le disque, de
l'orbite jusqu'au sol. Mesures : [PLANETES](../validation/PLANETES.md).

**Acquis.** De près, la matière y est : vague haute comme une montagne, mer avec de
vraies vagues et le reflet de l'anneau, nuages en volume qui se portent ombre, glace en
strates et en cassures. De l'orbite aussi : cyclones en relief, banquise fracturée. Et l'air vit : averses à l'horizon, neige qui
passe, eau et givre sur la vitre du vaisseau. Un survol guidé raconte la descente, de
l'orbite au sol et retour. Le constat du départ (coton, plastique,
écume de plage) est levé.

**Limites après PL15**

- **Quelques vues encore sous les 60 i/s** : face à la mer (près de 20 ms), les deux
  cockpits et le sol gelé (17 à 18 ms), et certaines images en rotation à l’arrivée sur l’océan
  (médiane 13,5 ms, 95ᵉ centile 19,6 ms).

| ID | Livrable | Effort | Dépendances | Rendement | Statut |
| --- | --- | --- | --- | --- | --- |
| PL0 | Profil des vues, temps rendu près du sol | M | — | Élevé | Fait ([mesures](../validation/PLANETES.md#temps-rendu-pl0)) |
| PL1 | Matière et lumière : bruits à cellules et à cassures précalculés ; lumière ambrée du disque contre ciel froid ; brume d'échelle | M | PL0 | Très élevé | Fait : cellules et brume ([mesures](../validation/PLANETES.md#vague-pl1-pl2)) ; lumière plus ambrée essayée, écartée |
| PL2 | Vague à l'échelle d'une montagne : face lisse et sombre, reflet noir sur la mer plate devant elle, écume fine en crête et en filets, lèvre translucide, embruns en volume éclairés par le disque | L | PL1 | Très élevé | Fait ([mesures](../validation/PLANETES.md#vague-pl1-pl2)) |
| PL3 | Eau : houle sur tout l'horizon, du large à la ride, sans scintiller ; traînée du disque sur la mer ; eau peu profonde qui laisse voir le fond | L | PL1 | Très élevé | Fait, sauf le fond visible, essayé et retiré ([mesures](../validation/PLANETES.md#eau-pl3)) |
| PL4 | Nuages de l'océan : volumes rongés sur les bords, ombres propres, liserés, tours d'orage, dessous sombres | L | PL1 | Très élevé | Fait ([mesures](../validation/PLANETES.md#nuages-pl4)) |
| PL5 | Glace : nuages gelés en strates, arêtes, cassures et stalactites ; glace vive et neige mate bien distinctes ; lumière qui traverse les bords | L | PL1 | Très élevé | Fait ([mesures](../validation/PLANETES.md#glace-pl5-pl6)) |
| PL6 | Sol gelé : vagues de neige sculptées par le vent, crevasses bleues, séracs | M | PL5 | Élevé | Fait ([mesures](../validation/PLANETES.md#glace-pl5-pl6)) |
| PL12 | Corrections : couture au méridien 180° du sol gelé, horizon entre deux calculs, touche M en AZERTY, flèches et +/− dans toutes les vues | S | — | Élevé | Fait ([mesures](../validation/PLANETES.md#corrections-pl12)) |
| PL7 | Les deux globes. Océan : mur de l'œil en entonnoir, avec ses étages et son ombre, bords irréguliers ; voiles étirés par les vents ; eau sombre où se reflète le disque ; aube orangée. Glace : plaques qui portent leur ombre, failles bleu nuit, longs plis | M | PL3, PL4, PL5 | Très élevé | Fait ([mesures](../validation/PLANETES.md#les-deux-globes-pl7)) |
| PL11 | Garder d'une image à l'autre le trou vu depuis une planète, par direction : un rayon sur quatre retracé, les autres repris ; étoiles exactes | L | PL0 | Élevé | Fait : 2 à 5,5 ms de moins dans les vues avec du ciel ([mesures](../validation/PLANETES.md#le-trou-gardé-dune-image-à-lautre-pl11)) |
| PL8 | Temps qu'il fait : pluie au loin, rayons entre les nuages (avec l'ombre déjà calculée pour eux), neige qui passe, paillettes ; gouttes et givre sur la vitre du vaisseau | M | PL4, PL6 | Élevé | Fait, avec un plan « Cockpit » par planète ([mesures](../validation/PLANETES.md#le-temps-quil-fait-pl8)) |
| PL13 | Survol guidé, une vue de plus par planète : orbite, trouée dans les nuages, vague ou falaises au ras du sol, remontée face au trou. Même chemin dans les trois éditions et pour le film hors ligne | M | PL7, PL8 | Élevé | Fait : 70 secondes par planète ([mesures](../validation/PLANETES.md#survol-guidé-pl13)) |
| PL9 | Finition : comparaison au film, « PC léger », sons accordés, pôles (les vagues s'y étiraient), tests | M | PL2 à PL8, PL13 | Élevé | Fait ([mesures](../validation/PLANETES.md#finition-pl9)) |
| PL14 | Le budget des arrivées : trou gardé en pleine définition, planète gardée quand la caméra reste en place, pixels lents et rapides triés | M | PL11 | Élevé | Fait : 28 → 15 ms sur l'océan, 25 → 12 ms sur la glace ([mesures](../validation/PLANETES.md#le-budget-des-arrivées-pl14)) |
| PL15 | Fluidité au pilotage : planète, trou et ciel suivis pendant que la caméra tourne | M | PL14 | Élevé | Fait : 95ᵉ centile sur 30 s de rotation, 26 → 20 ms sur l'océan, 26 → 17 ms sur la glace ([mesures](../validation/PLANETES.md#la-fluidité-au-pilotage-pl15)) |
| PL16 | Mer de Miller au ras des vagues : contours de nuages et passages doubles | S | PL15, MA25 | Moyen | Fait : 20,2 → 16,2 ms ([mesures](../validation/PLANETES.md#la-mer-de-miller-au-ras-des-vagues-pl16)) |
| PL10 | Une troisième planète : le désert d'Edmunds, dunes, roche et poussière | L | PL1, PL8 | Moyen | Fait ([mesures](../validation/PLANETES.md#le-désert-dedmunds-pl10)) |
| PL17 | Tourner vite au ras de la glace : pas selon l'angle, un rayon large par carré de pixels | M | PL16 | Faible | Fait : 15,9 → 14,0 ms au ras du sol ([mesures](../validation/PLANETES.md#tourner-vite-au-ras-de-la-glace-pl17)) |
| PL18 | Un sol qui ne tremble plus : la place de la caméra calculée en double précision | S | PL17 | Faible | Fait : au ras de la glace après une heure, 29,5 → 1,7 d'écart entre images voisines ([mesures](../validation/PLANETES.md#un-sol-qui-ne-tremble-plus-pl18)) |

Critères de chaque lot : même image à l'arrêt et en mouvement, aucun grain ; **aucune
couture en descendant de l'orbite au sol**, vérifiée lot par lot et non à la fin, y
compris côté nuit (méridien 180°) ; vues du trou identiques au bit près ; pas de vue près
du sol plus lente qu'avant PL0 ; comparaison côte à côte avec les images du film ; trois
éditions à jour.

Écarté après mesure ou lecture du code (détails dans PLANETES) : table précalculée de
l'atmosphère (l'air coûte moins de 0,6 ms), aurore coupée de jour (0,1 ms), planète lue
avant le trou (déjà fait près du sol), demi-résolution (déjà faite). Reliefs Gaea 3 en
texture : écartés aussi pour PL10, dont le relief est calculé, pour ne pas alourdir les pages.

Signalé, vérifié, laissé tel quel : la « fuite » des nœuds audio (la norme les libère
quand leur source finit), le double fil du son natif (sans effet), la case de l'orgue
décochée quand le son est coupé (voulu), le seuil de couleur du remplissage en demi-
résolution sur la mer (remesuré en PL9, gardé).

## Point de départ de septembre 2026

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

Ce relevé précède la validation du WebGPU matériel par W0. Voir aussi la [passation de septembre](HISTORIQUE-2026-09-05.md).

## Anciennes passations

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
  en mouvement seulement ([mesures](../validation/MATIERE.md#pavés-dans-le-gaz-rasant)) ;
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
