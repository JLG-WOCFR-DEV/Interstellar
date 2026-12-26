# Gargantua — feuille de route

**26 décembre 2026 · Prochaine étape proposée — VA1 ou SON5.** MA22 est validé sur la
branche `feat/light-mode-and-organ` ([mesures](docs/validation/MATIERE.md#stabilité-en-mouvement-ma22)).
La suite porte sur le passage à bord du vaisseau (VA1) ou l'export de films sonorisés (SON5).

[Priorités](#priorités-après-laudit) · [Dernières mesures](#dernières-mesures) ·
[Piliers de la Création](docs/roadmap/NEBULEUSE.md) · [Science](docs/roadmap/SOCLE.md) ·
[Bilan des versions](docs/roadmap/BILAN-V2.md)

## Priorités après l’audit

L’ordre proposé privilégie d’abord la qualité en mouvement, puis la continuité
du vol et des films. La maquette de la nébuleuse peut avancer indépendamment.
Aucune date de livraison n’est fixée.

| Ordre | Ce que l’on pourra faire | Lot | Effort | Point de départ |
| --- | --- | --- | --- | --- |
| 1 | Entrer dans le vaisseau que l’on suit, puis en ressortir | [VA1](#va1--passage-à-bord) | M | Conserver la trajectoire de la vue extérieure |
| 1 | Exporter un film avec ses sons synchronisés | [SON5](#son5--films-sonorisés) | M | Raccorder le mixeur à l’horloge du film |
| 2 | Traverser les Piliers de la Création dans une maquette | [NEB0](docs/roadmap/NEBULEUSE.md#neb0) | M | Vérifier le relief et le coût de la traversée |
| 2 | Lire les instruments sur petit écran, son coupé | [QA1](#qa1--lisibilité-du-pupitre) | S | Tester une vue rapprochée au clavier et au toucher |

À priorité égale, les lots peuvent être menés séparément. S désigne une intervention
ciblée, M un changement qui touche plusieurs composants et L un chantier de fond.

## MA22 · Stabilité en mouvement (validé sur branche)

Validé sur `feat/light-mode-and-organ` ([mesures complètes](docs/validation/MATIERE.md#stabilité-en-mouvement-ma22),
harnais rejouable [`crates/gargantua-wgpu/examples/ma22.rs`](crates/gargantua-wgpu/examples/ma22.rs)).
Sur 300 images (5 s à 60 img/s, 1280 × 720, GTX 1070 Vulkan) :

- **Arcs du disque derrière la planète** : `ocean` (`hold=1`) `d_p95` −31,9 % (`mean_err` −36,8 %),
  `ice` (`hold=1`) −26,4 % sur 5 s à 0,6 rad/s (−37,5 % en `hold=0`, `mean_err` −32,5 %).
- **Gaz rasant et bord du gaz** : `graze` `gas-horizon` −44,4 % (`scale=1.0`) à −47,9 % (`scale=0.7`),
  `edge` `gas-limb` −41,1 % (`scale=0.7`) et −52,2 % (`1pass`), `mean_err` réduite de 37 à 42 %.
- **Vaisseau en rotation** : `ship-idle` −38,1 %, `ship-thrust` −41,3 % (`mean_err` −40 %),
  étoiles inchangées (`5,39 px²`).

Le parcours PL15 de 30 s reste sous le plafond (`13,70 / 19,71 ms` océan, `11,44 / 17,03 ms` glace)
et le cockpit AA passe à `131` (< 160) et `22` (< 80) pixels.

## VA1 · Passage à bord

**Passer à bord du même vaisseau.** Le [suivi extérieur et le cockpit](crates/gargantua-core/src/ship.rs)
utilisent aujourd’hui deux orbites, à 6,2 et 12,5 rayons de Schwarzschild.
Ajouter une commande « Monter à bord » depuis le suivi, avec retour à la caméra
précédente. Garder les deux plans existants et les anciens favoris.

**Essai de réception** — faire l’aller-retour en pause, puis en pleine poussée.
À temps égal, vérifier la même position du vaisseau, le même cap et la même
charge. En marche, vérifier que l’orbite continue et que la vanne ne se déclenche
pas à la coupe. Recharger la vue depuis son URL dans les deux éditions web et
rejouer la manœuvre en natif.

## SON5 · Films sonorisés

**Retrouver le son du vol dans le fichier exporté.** Utiliser le [mixeur existant](crates/gargantua-core/src/sound.rs)
sur la chronologie du [film](crates/gargantua-wgpu/examples/film.rs). Chaque intervalle
audio est produit une seule fois, quel que soit le nombre d’instants qui composent
une image. Garder l’export muet et l’export d’une image fixe.

**Essai de réception** — sur le survol de l’océan de 70 s, repérer un événement
de vague et comparer son instant dans le mixage et dans le fichier décodé.
Tester à 24 et 60 images/s, avec 1 puis 16 instants par image. Viser moins d’une
image de décalage. Interrompre puis reprendre l’export à une jonction de deux
tronçons et vérifier qu’aucun événement ne manque ou ne se répète.

## QA1 · Lisibilité du pupitre

**Lire la poussée sans dépendre de la couleur ou de l’audio.** Proposer un
gros plan réversible du pupitre, avec valeur et indication de montée, maintien
ou décharge. Vérifier à 390 et 768 px de large que le clavier et le toucher
permettent de l’ouvrir, de couper le son et de revenir au cadrage initial.
Tester aussi le retour du focus et l’absence de chevauchement avec le menu.

## Dernières mesures

### Planètes en rotation

[PL14](docs/validation/PLANETES.md#le-budget-des-arrivées-pl14) a accéléré les
arrivées à caméra fixe. [PL15](docs/validation/PLANETES.md#la-fluidité-au-pilotage-pl15)
a ensuite amélioré la rotation. Les temps ci-dessous viennent de PL15
(`8a96b7e`), sur GTX 1070 à 1280 × 720, pendant 30 s à 0,3 rad/s.

| Arrivée | Médiane GPU | 95ᵉ centile GPU | Budget de rotation |
| --- | ---: | ---: | --- |
| Océan (après MA22) | 13,7 ms | 19,7 ms | Atteint |
| Glace (après MA22) | 11,4 ms | 17,0 ms | Atteint |
| Plafond retenu | 16,7 ms | 20,0 ms | À conserver |

Certaines images dépassent encore 16,7 ms. À 1080p, les médianes de rotation
restent à 34 et 28 ms. Sur l’océan, l’écart moyen de fidélité publié en rotation
atteint déjà la limite de 0,50 sur 255. Sur la glace à 0,6 rad/s, il vaut 0,62
pour une limite de 0,70. Ces tests de fidélité restent distincts de la mesure MA22.

### Vaisseau et son

[MA21 et SON4](docs/validation/VAISSEAU.md) (`8682b54`) synchronisent le pupitre,
les douze jets et les bruitages. Après [MA22](docs/validation/MATIERE.md#stabilité-en-mouvement-ma22),
à 768 × 432, le [test du cockpit](tools/test-cockpit-aa.js) compte 131 pixels à fort écart
dans la vue normale et 22 au pupitre (seuils : 160 et 80 pixels).

## Décisions à venir

- **Nébuleuse.** [NEB0 et NEB1](docs/roadmap/NEBULEUSE.md) doivent montrer qu’on
  peut traverser les piliers sans révéler les limites du volume. La cinquième
  destination, le ciel déformé par Gargantua et la vue infrarouge se décident séparément.
- **Planètes.** Le désert d’Edmunds (PL10) reste une option. Avant d’ajouter un
  terrain, mesurer le coût des vues proches de la mer et des cockpits déjà disponibles.
- **Science.** Commencer par [R2, couleur thermique](docs/roadmap/RADIATIF.md#r2).
  Les étapes vers J2 et J3, l’[étalonnage PhysStudio](docs/roadmap/SOCLE.md#étalonner-les-solveurs-contre-physstudio)
  et les [estimations du socle](docs/roadmap/SOCLE.md#budget-ia--comment-lire-les-chiffres)
  sont détaillés à part. La validation [HDR](docs/roadmap/EXPERIENCES.md#x3) reste ouverte
  jusqu’à un contrôle sur écran adapté.

## Contrôles locaux par lot

| Lot | Contrôles existants à conserver | Preuve à ajouter |
| --- | --- | --- |
| MA22 | `npm run test:held`, `npm run test:render` et `npm run test:weather` | Séquences rejouables, mesures par zone et temps GPU sur le parcours PL15 |
| VA1 et QA1 | `npm run build:web` puis `npm run test:web`, tests de caméra Rust | Aller-retour, restauration par URL et parcours clavier et tactile |
| SON5 | `node tools/test-sound.js` et `cargo test --release -p gargantua-core sound::` | Chronologie du fichier décodé, y compris après reprise |
| NEB0 | Témoins fixes des quatre destinations | Coût à froid, en vol et après sortie, avec la même trajectoire pour chaque variante |

## Passation active

La prochaine étape est [VA1](#va1--passage-à-bord) ou [SON5](#son5--films-sonorisés) sur la branche `feat/light-mode-and-organ` (MA22 validé sur branche).
Pour la reprise, utiliser [les conventions](docs/roadmap/CONTEXTE.md) et
[la méthode de validation](docs/roadmap/EXECUTION-IA.md). Les décisions et essais
écartés sont conservés dans le [bilan détaillé](docs/roadmap/BILAN-V2.md).

Pour clôturer un lot, relier la révision aux résultats avant/après, noter le
matériel, les réglages, les limites et la prochaine action. Tester localement
les éditions concernées et la cohérence des shaders embarqués. Déplacer le lot
validé vers le bilan avec sa preuve. Distinguer une validation sur la branche
d’une [version publiée](RELEASE_V2_1.md).
