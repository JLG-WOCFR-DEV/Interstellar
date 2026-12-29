# Audit du vaisseau et du son · 26 décembre 2026

Base locale `0036e5a`, Linux, GTX 1070, Vulkan. Les contrôles portent sur le
vaisseau et ses transitions vers la comparaison et les planètes. Les temps de
rendu des planètes cités plus bas viennent du bilan PL14. Le HDR sur écran et
les autres familles de GPU restent à vérifier.

## Défauts corrigés

| Symptôme et reproduction | Cause | Correction et vérification |
| --- | --- | --- |
| Dans le cockpit, approcher le pupitre de gauche. Deux cases actives sur l’anneau pour quatre blocs moteurs. | Le schéma utilisait deux indices fixes décalés d’un demi-module. | Le dessin reprend la classification de la coque. Les blocs 2, 4, 8 et 10 s’allument en ambre. |
| Le régime s’entendait à bord, mais aucune jauge ne le montrait et la longueur des jets restait fixe. | La jauge d’ergols oscillait indépendamment du moteur. | Le premier cadre affiche la poussée. Jauge, jets, chaleur et mixage suivent la même phase. Le second cadre conserve les ergols simulés. |
| Le roulis était exagéré dans l’espace et l’horizon pouvait s’incliner à tort au-dessus d’une planète. | Le calcul doublait une composante de l’axe droit et prenait toujours le nord du monde comme verticale. | Angle obtenu à partir des axes haut et droit, avec la verticale du lieu sur les planètes. Vérification du calcul et du rendu des deux cockpits, sans lecture automatique des chiffres. |
| Édition JS, cockpit avec son, activer la comparaison. Le cockpit disparaissait mais restait audible. | La condition audio ignorait la comparaison. | Même condition de visibilité pour le son et la géométrie. Vérification du signal avant, pendant et après sur les deux éditions web. |
| Passer directement entre une croisière planétaire et une forte poussée dans l’espace pouvait déclencher une vanne. | Le mixeur comparait deux régimes de plans différents. | Réinitialisation de la détection et fondu des bruits de propulsion en cours. Le test Rust traverse les deux coupes. |
| Pause avec le grave ou l’orgue actif. Leurs fondus prolongés restaient audibles. | Chaque piste s’éteignait à son rythme. | Fondu général de constante 30 ms. Test web à 850 ms, avec une fenêtre de mesure d’environ un tiers de seconde. |
| La vérification locale s’arrêtait à la création des textures ou au dessin de l’anneau. | Le double de test WebGPU ignorait la qualité et la méthode `setViewport`. | Le test fournit la qualité et vérifie que le rectangle tient dans la texture. La suite GPU inclut aussi la météo. |

## Rendu MA21

Sur Chromium headless-shell, adaptateur NVIDIA Pascal matériel, 768 × 432 en
Ultra, caméra et temps figés. Lecture des pixels du rendu, sans capture du bureau.
Le tableau compte les pixels dont la luminance s’écarte de plus de 32/255 entre
la première image et douze échantillons accumulés. Les seuils existants restent
inchangés.

| Vue | Base | MA21 | Limite du test |
| --- | ---: | ---: | ---: |
| Cockpit à 2,6 m | 132 | 132 | < 160 |
| Pupitre à 1,9 m | 31 | 31 | < 80 |
| Vaisseau, plan extérieur | 155 | 156 | observation |

Les vues de contrôle sans vaisseau (orbite, gaz, bord) sont identiques pixel
par pixel aux trois poses testées. Cette comparaison statique ne mesure pas
le scintillement en mouvement. L’écart d’un pixel à l’extérieur ne permet pas
de conclure à un gain global d’anticrénelage.

Le test natif `exhaust_follows_the_sound_of_the_engines` fige la pose et coupe
le halo et la déformation de l’air à 640 × 360. Il compte les pixels dont le
bleu dépasse le rouge de 25 et le fond sans vaisseau de 16. On en mesure 871
au ralenti et 2 455 à pleine charge. Les cellules lumineuses se déplacent le
long des jets et s’effacent quand leur période projetée devient trop fine.
Le test vérifie l’effet visible de la poussée et ne mesure pas une puissance
physique.

## Écoute SON4

Les images de [l’extrait](https://youtu.be/OA3Txp94pjs) ont servi de repères
visuels pour le contraste entre métal éclairé, habitacle sombre et instruments.
La piste du film n’a pas été écoutée ni intégrée. Les trois bruitages originaux
créés avec Sound ont été écoutés, filtrés, raccourcis et encodés en G.711 μ-law
mono à 12 kHz, soit 144 000 octets au total avant encodage dans les pages.

| Franchissement | Événement à bord |
| --- | --- |
| Montée à 56 % | Vanne à gauche et pompe près du centre |
| Montée à 82 % | Vibrations des panneaux |
| Montée à 93 % | Contraintes dans la structure, côté gauche |
| Descente à 45 % | Décharge de pression, côté droit |

La poussée suit un cycle artistique lié à l’horloge du disque. En vol planétaire,
le régime reste à 30 %. Le mixage laisse la pluie, le vent ou la glace passer
à travers la verrière. L’orgue reste facultatif et inchangé.

L’extrait de contrôle dure 40 s au volume par défaut. Il passe du cockpit à
l’extérieur à 24 s et revient à bord à 28 s. Niveau moyen mesuré par FFmpeg
−25,6 dBFS, crête −10,2 dBFS. Pour le reproduire, lancer la commande suivante
puis appliquer un fondu sur les deux dernières secondes.

```sh
cargo run --release -q -p gargantua-core --example sound -- visite.wav cabin:24 ship:4 cabin:12
```

## Points ouverts

- **Fluidité au moment de l’audit**. Depuis, [PL15](PLANETES.md#la-fluidité-au-pilotage-pl15)
  a amélioré les deux arrivées en rotation. Les chiffres suivants restent ceux de PL14.
  À 720p, [PL14](PLANETES.md#le-budget-des-arrivées-pl14) mesure
  15,4 ms à l’arrivée sur l’océan, puis 25,5 ms en rotation. Le ras de la mer
  prend 19,5 ms et les cockpits 18,4 et 16,9 ms. Le cache ajoute 33 Mo en 1080p.
  Au ras des nuages, le coût est passé de 8,1 à 9,0 ms.
- **Stabilité en mouvement**. Le [damier du gaz rasant](MATIERE.md#pavés-dans-le-gaz-rasant)
  a déjà été signalé. Sa persistance reste à mesurer sur une séquence. La mesure
  fixe du cockpit ne couvre ni le damier ni les reflets en rotation.
- **Continuité (VA1 — validé sur branche)**. Depuis le suivi extérieur (`Vaisseau`,
  6,2 Rs), la commande « Monter à bord / Sortir (C) » (bouton dans le dock, dans les
  options Caméra et raccourci `C` dans les trois éditions) place la caméra dans le
  cockpit **du même vaisseau** sur l’orbite `over_gas` à 6,2 Rs, avec position, cap et
  poussée (`engineLoad`) identiques au bit près à temps égal, puis ramène exactement à
  la caméra extérieure précédente (`ship_yaw`, `ship_pitch`, `ship_dist`) sans qu’elle
  soit modifiée pendant le séjour en cabine. À la coupe vers la pleine poussée, `Score::step`
  et `soundBurn` réinitialisent le seuil sans déclencher la vanne. L’URL conserve
  `cam=ship&aboard=1` avec les deux poses (`hyaw/hpitch/hdist` et `cyaw/cpitch/cdist`) et
  recharge exactement la vue dans les deux éditions web (Rust/WASM et JavaScript). Les deux
  plans existants (`ship` à 6,2 Rs et `cabin` à 12,5 Rs) et les anciens favoris restent
  inchangés. Tests : `ship::tests::boarding_the_tracked_ship_keeps_its_orbit_and_chase_camera`,
  `sound::tests::burn_stages_only_on_threshold_crossings`, `testBoarding` dans
  [`tools/test-navigator.js`](../../tools/test-navigator.js) (éditions Rust et JS).

## Cadres, verre et lumière (DET1 à DET4)

Les cadres des vitres ne se coupent plus aux angles. [Résultats, mesures et suite](../roadmap/VAISSEAU-DETAIL.md#résultats-det1-à-det4).

## Gros plan du pupitre (QA1)

Sur un téléphone, l’écran des moteurs sortait du cadre et se lisait de biais.
Dans le plan **Cockpit** et à bord du vaisseau suivi, la touche `P` ou le bouton
**Pupitre** du dock amène maintenant l’œil juste devant cet écran, en 0,9 s
(aussitôt si le système demande moins d’animations). `P`, `Échap` ou **Revenir**
ramène la vue d’avant.

- **Un vrai déplacement.** La tête quitte sa place et les objets proches défilent.
  La distance finale dépend de la forme de l’image : l’écran occupe 84 % de la
  largeur d’un téléphone ou 60 % de la hauteur d’un écran large.
- **Une vue rendue intacte.** Le cadrage de départ n’est pas modifié pendant
  le gros plan. Glisser et zoomer y agissent sur un regard séparé.
- **La poussée sans couleur ni son.** L’écran porte un triangle vers le haut et
  « MONTE », un trait et « TIENT », ou un triangle vers le bas et « BAISSE ».
  La page répète la valeur en texte, lisible par un lecteur d’écran. « Maintien »
  désigne les 2,5 s environ autour de chaque extrême, où elle varie peu.
- **Reprise.** L’adresse garde `console=1` dans les deux éditions web.

| Contrôle | Résultat |
| --- | --- |
| 60 vues témoins, 640 × 360 | 57 identiques au bit près. Dans les 3 vues de cockpit, seuls 34 pixels changent, à l’endroit du nouveau mot |
| Coût GPU au repos, GTX 1070 | 14,8 ms en gros plan contre 19,0 ms pour le cockpit à 720p, 27,5 contre 35,9 ms à 1080p |
| 390 × 844 et 768 × 1 024 au toucher, 390 × 844 et 1 280 × 720 au clavier | Ouverture, valeur et mot aux trois phases, son coupé et remis, retour au cadrage exact, focus conservé, aucun contrôle couvert |

Tests : `the_console_is_read_from_close_by_and_left_as_it_was` et
`the_thrust_says_which_way_it_goes` dans [`ship.rs`](../../crates/gargantua-core/src/ship.rs),
`testConsole` dans [`test-navigator.js`](../../tools/test-navigator.js)
(`node tools/test-navigator.js js console` pour une seule édition).

Deux défauts plus anciens ont été corrigés au passage. Dans l’édition web Rust, le
dock ne prenait que la moitié de la largeur d’un petit écran et s’empilait sur
quatre rangées. Dans la page JS, `C` ne répondait plus tant que le bouton de
montée à bord gardait le focus.

**Limites.** Pas de gros plan dans les cockpits au-dessus des planètes : la caméra
y est le pilote, et le régime reste à 30 %. Essais faits dans un navigateur sans
écran avec toucher simulé, pas sur un vrai téléphone ni avec un lecteur d’écran.

## Films sonorisés (SON5)

L’[outil de film](../../crates/gargantua-wgpu/examples/film.rs) accepte `--son`.
Le mixeur stéréo de la version native suit le même plan depuis son origine.
Il avance par blocs de 200 échantillons, soit 240 mises à jour par seconde
à 48 kHz. Pour un extrait, on laisse les boucles et les fondus évoluer avant
le point d’entrée. Chaque borne est arrondie à l’échantillon le plus proche
à partir du numéro absolu de l’image, y compris à 59 images/s.

Les tronçons intermédiaires contiennent uniquement la vidéo. FFmpeg copie
celle-ci sans la réencoder et reçoit un seul flux audio à l’assemblage final.
Le MP4 utilise AAC, le MKV utilise FLAC. La commande sans `--son` et les PNG
conservent leur comportement initial.

### Validation locale

Le survol de l’océan reste devant la crête. Le repère choisi est donc la
première montée du niveau de grondement au-dessus de 0,25 dans `Score`.
Le mixeur franchit ce seuil à 37,7542 s. La première image qui le franchit
commence à 37,7917 s à 24 images/s et 37,7667 s à 60 images/s. Les écarts
de 37,5 et 12,5 ms sont inférieurs à la durée d’une image. Ce test porte
sur la commande du mixeur. La vérification suivante contrôle le fichier décodé.

- Sur GTX 1070, les quatre rendus de 70 s du même plan océan à 128 × 72
  et 48 pas ont donné des pistes AAC identiques après décodage, à 24 et
  60 images/s avec 1 et 16 instants par image. Sur une seconde centrée sur
  le seuil de 37,7542 s, la corrélation avec le témoin FLAC atteint son
  maximum (0,997) à zéro échantillon de décalage.
- Le test d’intégration compare aussi les secondes 37 à 40 à un extrait MKV
  sans perte. Sur les quatre exports courts, le rapport entre l’énergie
  de l’erreur et celle de la référence vaut 0,0113. Le seuil du test est 0,1.
- Un extrait de 42 à 52 s en 960 × 540 à 24 images/s et 4 instants a été
  interrompu après le premier tronçon, puis repris. Les deux pistes durent
  10 s. Sur les fenêtres d’une seconde centrées sur les quatre raccords, la
  corrélation avec la référence FLAC culmine à zéro échantillon de décalage.
- Contrôles complémentaires sur une chute muette, un PNG avec `--son`, un
  MKV HEVC/FLAC et un extrait sur la glace à 59 images/s.

### Reproduire

Les tests vidéo requièrent un GPU, FFmpeg et ffprobe. Le test court rend
trois secondes par variante. L’option `--full` parcourt les 70 secondes du plan.

```sh
cargo test --release -p gargantua-wgpu --example film
node tools/test-film-sound.js
node tools/test-film-sound.js --full
```

Les [lots proposés](../../ROADMAP.md#priorités-après-laudit) précisent les critères
de validation. Les contrôles locaux se relancent avec les commandes suivantes.

```sh
npm run verify
npm run build:web
npm run test:web
node tools/test-cockpit-aa.js
node tools/test-weather.js
cargo test --release -p gargantua-core
cargo test --release -p gargantua-wgpu --lib -- --test-threads=1
```
