# Gargantua — feuille de route

**30 décembre 2026 · Prochaine étape — à choisir parmi les options.** Les Piliers de la
Création se regardent aussi en infrarouge : la poussière s’efface et dévoile les étoiles
([NEB6](docs/roadmap/NEBULEUSE.md#résultats-neb6)). Ils peuvent se dresser derrière Gargantua, dont la lentille les étire en arcs : une fiction, en
option ([NEB5](docs/roadmap/NEBULEUSE.md#résultats-neb5)). La mer de Miller
au ras des vagues passe de 20 à 16 ms par image : toutes les vues de planète tiennent dans le
budget à caméra fixe ([PL16](docs/validation/PLANETES.md#la-mer-de-miller-au-ras-des-vagues-pl16)).
L’horizon rasant passe de 22 à 16 ms et tient lui aussi dans le budget, sans les faux remous sous le disque
([MA25](docs/validation/MATIERE.md#gaz-rasant-allégé-sans-faux-remous-ma25), [MA26](docs/validation/MATIERE.md#horizon-rasant-dans-le-budget-ma26)). La navette quitte
l’anneau, qu’on voit s’éloigner par le hublot du toit puis devant Gargantua
([DET9](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det9)). Le plan Vaisseau tient dans le
budget, et les vues plus proches aussi, jusqu’au ras de la coque, avec des arêtes plus calmes en mouvement
([DET11](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det11), [DET12](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det12), [DET13](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det13)). Une fine traînée bleue
traverse l’image quand Gargantua éblouit la caméra ([DET10](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det10)). On peut s’approcher de la
navette jusqu’à en lire les tuiles, et son nez se voit depuis le poste de pilotage
([DET8](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det8)). Le décor du plan Vaisseau est
plus léger de 4 ms et le gaz n’a plus de couture ([MA24](docs/validation/MATIERE.md#décor-allégé-sans-couture-ma24)).
Le moyeu a sa
couronne de verrous et ses projecteurs, et la coque se calcule plus vite
([DET7](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det7)). Le gaz a perdu ses ridules et
ses pointillés ([MA23](docs/validation/MATIERE.md#gaz-sans-ridules-ma23)). Le pupitre a pris
ses trois zones : interrupteurs, grands écrans, radio et poussée
([DET6](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det6)). Le cockpit se calcule
presque deux fois plus vite, sans un pixel de différence au repos
([DET5](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det5)). Ses vitres ont retrouvé des
cadres nets, bordés de lampes, et la lumière du disque rase la cabine
([DET1 à DET4](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det1-à-det4)).
Les instruments se lisent en [gros plan](docs/validation/VAISSEAU.md#gros-plan-du-pupitre-qa1)
sur petit écran (QA1). Les Piliers de la Création sont la
[une des six destinations](docs/roadmap/NEBULEUSE.md#résultats-neb4) des trois éditions (NEB4).

[Priorités](#priorités-après-laudit) · [Dernières mesures](#dernières-mesures) ·
[Détails du vaisseau](docs/roadmap/VAISSEAU-DETAIL.md) ·
[Piliers de la Création](docs/roadmap/NEBULEUSE.md) · [Science](docs/roadmap/SOCLE.md) ·
[Bilan des versions](docs/roadmap/BILAN-V2.md)

## Priorités après l’audit

Aucune date de livraison n’est fixée. Les lots restants sont des options
indépendantes.

| Ordre | Ce que l’on pourra faire | Lot | Effort | Point de départ |
| --- | --- | --- | --- | --- |
| Option | Mode Physique : la couleur du disque calculée d’après sa température | [R2](docs/roadmap/RADIATIF.md#r2) | L | Méthode et critères déjà écrits ; le mode Cinéma ne change pas |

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

## VA1 · Passage à bord (validé sur branche)

Validé sur `feat/light-mode-and-organ` ([détails et tests](docs/validation/VAISSEAU.md#points-ouverts)).
Depuis le suivi extérieur (`Vaisseau`, 6,2 Rs), le bouton « Monter à bord / Sortir (C) »
(dock, options Caméra et touche `C` dans les trois éditions) fait entrer dans le cockpit
du même vaisseau (même orbite `over_gas`, même cap, même poussée) et revient exactement à
la caméra extérieure précédente, sans déclencher la vanne à la coupe. Rechargement complet
par URL validé dans les deux éditions web (`tools/test-navigator.js`), tests unitaires
Rust (`ship::tests`, `sound::tests`) et compilation `gargantua-gpui` au vert. Les plans
`ship` et `cabin` existants ainsi que les anciens favoris restent inchangés.

## SON5 · Films sonorisés

L’option `--son` de [l’export hors ligne](README-GUIDE.md#film-hors-ligne)
ajoute l’ambiance et les bruitages du plan à 48 kHz. Le mixage est continu,
même après reprise, et indépendant du nombre d’instants par image. L’export
reste muet par défaut. [Mesures et protocole](docs/validation/VAISSEAU.md#films-sonorisés-son5).

## QA1 · Lisibilité du pupitre (validé sur branche)

**Lire la poussée sans dépendre de la couleur ou de l’audio.** Dans le cockpit au
bord du disque, la touche `P` ou le bouton **Pupitre** penche le pilote vers
l’écran des moteurs, puis lui rend son cadrage exact. La valeur s’affiche en
clair avec une forme et un mot : en montée, maintien ou décharge.
[Mesures et contrôles](docs/validation/VAISSEAU.md#gros-plan-du-pupitre-qa1)
à 390, 768 et 1 280 px, au clavier et au toucher.

## Dernières mesures

### Planètes en rotation

[PL14](docs/validation/PLANETES.md#le-budget-des-arrivées-pl14) a accéléré les
arrivées à caméra fixe. [PL15](docs/validation/PLANETES.md#la-fluidité-au-pilotage-pl15)
a ensuite amélioré la rotation. Les temps ci-dessous ont été relevés après
[MA22](docs/validation/MATIERE.md#stabilité-en-mouvement-ma22) (`d432ae1`), sur GTX 1070 à 1280 × 720, pendant 30 s à 0,3 rad/s.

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
les douze jets et les bruitages. À 768 × 432, le [test du cockpit](tools/test-cockpit-aa.js)
compte 148 pixels à fort écart dans la vue normale et 69 au pupitre (seuils : 160 et
80 pixels). À 1280 × 720, le cockpit prend 12,0 ms devant Gargantua et au ras des vagues,
11,5 ms sur la glace. Depuis [MA23](docs/validation/MATIERE.md#gaz-sans-ridules-ma23), le
cockpit prend 11,9 ms et le vaisseau vu de l’extérieur 21,6 ms, contre 11,7 et 20,5 juste
avant, mesurés le même jour. [MA24](docs/validation/MATIERE.md#décor-allégé-sans-couture-ma24)
ramène le vaisseau de 22,2 à 18,1 ms et le cockpit de 12,3 à 11,2. Le plan Vaisseau dépassait
encore le budget de 16,7 ms, où [DET11](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det11) l’a ramené.

## Décisions à venir

- **Temps de calcul.** À caméra fixe et à 1280 × 720, les vues du trou et des planètes tiennent toutes sous
  16,7 ms ; les plus lentes sont l’horizon rasant (16,3 ms), la mer de Miller et le ras de la glace (16,2 ms).
  En tournant vite au ras de la glace, le calcul est passé de 15,9 à 14,0 ms ; sous les plaques
  de nuages il reste à 17,6 ms, au-dessus du budget ([PL17](docs/validation/PLANETES.md#tourner-vite-au-ras-de-la-glace-pl17)).
  Au ras de la coque du vaisseau, l’image prend 14 à 16 ms, et à mi-distance
  (0,04 à 0,10) 15,5 à 16,5 ms depuis [DET13](docs/roadmap/VAISSEAU-DETAIL.md#résultats-det13).
- **Nébuleuse.** La [visite](docs/roadmap/NEBULEUSE.md#résultats-neb4) est en place, et le ciel
  déformé par Gargantua aussi (NEB5), comme la vue infrarouge (NEB6). Aucun lot ne reste ouvert.
- **Planètes.** Le désert d’Edmunds est en place
  ([PL10](docs/validation/PLANETES.md#le-désert-dedmunds-pl10)). Aucun lot ne reste ouvert.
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
| SON5 | `cargo test --release -p gargantua-wgpu --example film` et `node tools/test-film-sound.js` | Comparaison du son décodé à 24 et 60 images/s avec `--full` |
| NEB0 à NEB3 | `node tools/bench-nebula.js --quick` | Rejouer sans `--quick` et comparer les cinq poses, le coût en vol et la mémoire |
| NEB4 | `node tools/test-physics.js`, `node tools/test-sound.js`, `npm run test:web`, `cargo test --release -p gargantua-wgpu nebula` | Vues des autres destinations identiques au bit près |
| NEB5 | `cargo test --release -p gargantua-wgpu pillars`, `node tools/test-v1.js` | Option coupée : vues témoins identiques au bit près |
| NEB6 | `node tools/test-navigator.js`, `cargo test --release -p gargantua-core infrared` | Lumière visible identique au bit près |

## Passation active

Sur `feat/light-mode-and-organ`, [VA1](docs/validation/VAISSEAU.md#points-ouverts)
correspond à `03db0b2` et [SON5](#son5--films-sonorisés) à `ba31b0b`. NEB4
correspond à `9509612`, QA1 le suit ; la [maquette](tools/nebula/index.html) reste une étude figée.
Pour la reprise, utiliser [les conventions](docs/roadmap/CONTEXTE.md) et
[la méthode de validation](docs/roadmap/EXECUTION-IA.md). Les décisions et essais
écartés sont conservés dans le [bilan détaillé](docs/roadmap/BILAN-V2.md).

Pour clôturer un lot, relier la révision aux résultats avant/après, noter le
matériel, les réglages, les limites et la prochaine action. Tester localement
les éditions concernées et la cohérence des shaders embarqués. Déplacer le lot
validé vers le bilan avec sa preuve. Distinguer une validation sur la branche
d’une [version publiée](RELEASE_V2_1.md).
