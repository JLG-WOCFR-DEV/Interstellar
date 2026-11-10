# AM0 — Regroupement de l'arbre de travail en commits (10 novembre 2026)

Proposition du lot [AM0](AMELIORATION-2026-11.md#am0), à approuver groupe par
groupe (décision D4). **Mise à jour du 10 novembre, 20 h : les six groupes sont commités dans l'ordre proposé, sans fusion de G4 et G5, et non poussés** — G1 `2f0dd60`, G2 `b673663`, G3 `ce9a88c`, G4 `d72a475`, G5 `cacfc65`, G6 `22d34b7`. Le reste du document décrit l'état d'avant ces commits. **Au moment de la proposition, rien n'était commité ni poussé.** L'index git réel n'a pas
été touché : chaque groupe a été construit dans un index temporaire, appliqué
par `git apply --cached` dans l'ordre ci-dessous, extrait, puis contrôlé dans
son extrait.

Base : `HEAD` = `661d857` (branche `m3-metal-gpu-diag`, une avance sur
`origin`). Six groupes, à commiter **dans cet ordre** :

| Ordre | Groupe | Fichiers | `check.js` | `npm test` | Message proposé |
| --- | --- | ---: | --- | --- | --- |
| 1 | G1 — dépendances | 7 | passe | passe | `Update Playwright to 1.64.1 and move the X0 probe to vgpu 0.6.0` |
| 2 | G2 — protocole et outils KC1b | 22 | passe | passe | `Add the KC1b timing protocol v4 and its measurement tools` |
| 3 | G3 — vgpu et étoiles | 20 | passe | passe | `Draw catalogue stars as points and renew the disk flow (vgpu, AG3)` |
| 4 | G4 — AM1 et stabilisation désactivée (D6) | 5 | passe | passe | `Turn gesture stabilisation off by default after the 60-cell proof` |
| 5 | G5 — plan d'amélioration | 3 | passe | passe | `Add the November improvement plan and the AM0 commit grouping` |
| 6 | G6 — rangement | 1 | passe | passe | `Ignore macOS .DS_Store files` |

Les résultats `check.js` et `npm test` sont ceux de l'extrait **cumulé** de
chaque groupe (HEAD + groupes précédents + ce groupe), lancés par
`portly temp … --path <extrait>` puis `portly wait`, avec un lien symbolique
vers le `node_modules` du dépôt (Playwright 1.64.1, soit l'état de G1 ; les
extraits G2 à G6 en héritent, les tests CPU n'en dépendent pas).

## Pourquoi cet ordre

- **G2 avant G3 et G4.** `tools/browser-harness.js` (G2) ajoute le second
  argument de `start()` (navigateur partagé) qu'utilise
  `tools/benchmark-disk-surface.js` (G3), et les modes de fixture
  `accumulationMode`, `cameraYawRate`, `cameraSegments`, `forcedBundleSamples`,
  `diskAnimated` qu'utilise `tools/gesture-stability.js` (G4). Constat : la
  version de `gesture-stability.js` déjà commitée dans `661d857` utilise ces
  modes alors que le harnais de `HEAD` ne les a pas ; G2 répare donc aussi
  `HEAD`. Aucun de ces outils n'est exécuté par `npm test` : l'ordre est imposé
  par les dépendances de code, pas par un contrôle qui échouerait.
- **G3 avant G4.** Les deux touchent `index.html` ; G4 n'y change qu'une ligne
  (l'interrupteur `temporalStabilization`), indépendante des blocs de G3.
- **G4 avant G5.** Le plan (G5) cite les résultats d'AM1 et la décision D6
  portés par G4. En sens inverse, `VISUEL-2026-11.md` (G4) renvoie déjà au plan :
  ce lien reste mort pendant un seul commit. Si l'utilisateur préfère aucun lien
  mort, G4 et G5 peuvent être fusionnés en un commit.
- **G1 en premier.** Indépendant ; il fixe la version de Playwright sous
  laquelle tous les autres groupes ont été contrôlés.

## G1 — Dépendances

**But.** Passer Playwright de 1.63.0 à 1.64.1 et migrer l'expérience X0 vers
vgpu 0.6.0, avec sa validation du 23 octobre.

Fichiers :

- `package.json` — **lignes de** : bloc `devDependencies` (`playwright`
  1.63.0 → 1.64.1) seulement ;
- `package-lock.json` (entier) ;
- `README.md` (entier : seul bloc, lien vers la validation des dépendances) ;
- `experiments/x0-vgpu/package.json`, `experiments/x0-vgpu/package-lock.json`,
  `experiments/x0-vgpu/probe.js` (entiers ; la sonde lie les bindings 2 et 7
  que le shader de `HEAD` exige déjà, et passe `GPU_ARGS` à Chromium) ;
- `docs/validation/DEPENDENCIES-2026-10-23.md` (nouveau).

Contrôles mesurés (job `tmp_2dc19c58`) : `check.js` « all checks passed »
(`glslangValidator` absent, contrôle sauté comme partout), `npm test` code 0.

Non validé : `npm ci` n'a pas été rejoué dans l'extrait ; la sonde X0 et
`test:browser` n'ont pas été relancés ici (preuves du 23 octobre dans le
document de validation).

## G2 — Protocole et outils KC1b

**But.** Ajouter la séquence fluidité après revue Claude (KC0, KC2a, KC1a) et
le protocole de mesure KC1b jusqu'à sa version 4, avec ses outils et leurs
tests.

Fichiers :

- `tools/browser-harness.js` (entier ; fichier figé par KC1b, commité tel quel) ;
- nouveaux : `tools/gpu-usage.js`, `tools/paired-performance-stats.js`,
  `tools/kerr-aa-analysis.js`, `tools/kerr-cache-diagnostic.js`,
  `tools/kerr-cache-reference.js`, `tools/kerr-page-replicates.js`,
  `tools/kerr-quiet-gate.js`, `tools/kerr-replicated-timing.js`,
  `tools/kerr-timing-contract.js`, `tools/kerr-timing-pilot.js`,
  `tools/summarize-kerr-cache.js`, `tools/test-fixture-regimes.js`,
  `tools/test-runtime-regimes.js`, `tools/test-kerr-timing-contract.js`,
  `tools/test-paired-performance-stats.js` ;
- nouveaux : `docs/roadmap/KERR-CACHE-IA.md`, `docs/roadmap/KERR-CACHE-PLAN.md`,
  `docs/roadmap/KERR-CACHE-REVIEW-CLAUDE.txt`,
  `docs/validation/KERR-CACHE-2026-10-17.md`,
  `docs/validation/KERR-PERFORMANCE-PROTOCOL.md` ;
- `ROADMAP.md` — **lignes de** : puce « Roadmap IA du 17 octobre après revue
  Claude » (17 premières lignes du bloc inséré après la puce AG1–AG10) ; puce
  « Film F6 : conformité de fluidité toujours ouverte » (remplace « Prochaine
  action : F6 ») ; ligne KC1b du tableau des statuts.

Contrôles mesurés (job `tmp_d09d8da3`) : `check.js` passe, `npm test` code 0.
En plus, tests CPU du groupe : `tools/test-kerr-timing-contract.js` code 0,
`tools/test-paired-performance-stats.js` code 0.

Non validé : aucun outil de rendu du groupe n'a été lancé (campagne KC1b en
cours, job `tmp_29edb614`). Les empreintes de la campagne portent sur les
fichiers de l'arbre de travail ; le commit ne les modifie pas, mais il doit
attendre la fin de la campagne ou la décision D1 si l'on veut que le pilote
cite un commit.

## G3 — vgpu et étoiles

**But.** Livrer les adaptations vgpu V1 à V3 (étoiles du catalogue en points
filtrés à l'écran, renouvellement borné du matériau du disque, bord externe
irrégulier), le champ d'étoiles faibles AG3 et le grain du ciel d'AG2, avec
leurs outils et leurs preuves.

**Coût non validé.** Ce groupe attend toujours sa validation de fluidité :
contrôle A/A de 511 paires en échec, dernier écart mesuré en geste WebGL
+8,8 % de médiane ([VGPU-IDEAS](VGPU-IDEAS.md)). Le lot [AM8](AMELIORATION-2026-11.md#am8)
part de ce prototype ; il reste isolable dans ce commit unique.

Fichiers :

- `index.html` — **lignes de** : 53 des 54 blocs du diff (copie embarquée des
  shaders, `bakeStarPoints`, `deepStars`, couche faible, `makeSkyTexture`,
  liaisons `uStarPoints`/`uFaintSky` et `uStarScale` des deux moteurs), **tous
  sauf** le bloc `let temporalStabilization` (G4) ;
- `shaders/glsl/scene.glsl`, `shaders/wgsl/scene.wgsl` (entiers) ;
- `tools/check.js` (entier : les dérivées WGSL sont admises dans l'entrée
  `fs` de la scène, ce qu'exige le ciel différé) ;
- `tools/test-gpu-disk.js` (entier : continuité du flux aux remises de phase) ;
- `tools/benchmark-disk-surface.js` (entier) ;
- `package.json` — **lignes de** : scripts `test:star-footprint` et
  `test:star-points` ;
- nouveaux : `tools/starfield-proof.js`, `tools/starfield-stability.js`,
  `tools/test-star-footprint.js`, `tools/test-star-points.js`,
  `tools/test-star-screen.js`, `tools/test-vgpu-equivalence.js`,
  `tools/vgpu-benchmark-calibrate.js`, `tools/vgpu-gallery.js`,
  `tools/vgpu-perf-diagnose.js`, `tools/vgpu-validate-performance.js`,
  `docs/roadmap/VGPU-IDEAS.md`, `docs/validation/STARS-2026-10-16.md` ;
- `ROADMAP.md` — **lignes de** : en-tête (5 lignes « Roadmap révisée le
  17 octobre… Adaptations locales de vgpu… », bloc unique qui mentionne aussi
  la revue KC, laissé entier ici plutôt que réécrit) ; puces « Objectif bloqué
  sur la validation de fluidité : reprendre les idées utiles de vgpu » et
  « Étoiles, 16 octobre » (14 dernières lignes du bloc inséré).

Contrôles mesurés (job `tmp_9d405938`) : `check.js` passe (dont « HTML shaders
match shaders/ (12) » et « WGSL derivatives confined to fragment entry »),
`npm test` code 0.

**Échecs mesurés hors `npm test`**, sur ce groupe comme sur l'arbre complet :

- `npm run test:star-points` : `all catalogue points through magnitude 6`,
  24728 au lieu de 5044 ;
- `npm run test:star-footprint` : `catalogue stars must remain compact:
  angular sigma <= 0.30 reference texel` (sigma mesuré environ 227 texels à 1024).

Lecture (déduction, non mesurée séparément) : ces deux tests datent du
prototype V1 et n'ont pas suivi AG3. 24 728 = 5 044 points du catalogue +
19 684 étoiles de `deepStars()`, exactement l'atlas documenté pour AG3 dans
[VISUEL-2026-11](../validation/VISUEL-2026-11.md#ag3--champ-détoiles-faibles) ;
`test-star-footprint` mesure l'énergie de tout le ciel cuit, champ AG3
compris, au lieu d'une étoile isolée. Les tests ne sont pas adaptés ici
(consigne). AM8 les exige passants : c'est son premier reste ouvert.

Non validé : coût (voir plus haut) ; aucune capture ni test GPU relancé dans ce
lot ; l'état intermédiaire « vgpu sans AG3 » n'existe pas et n'est pas proposé,
car il n'a jamais été rendu.

## G4 — AM1 et stabilisation désactivée par défaut (D6)

**But.** Étendre `tools/gesture-stability.js` à 60 cellules (sept vues, six
gestes, contrôle des traînées), consigner la preuve élargie, et désactiver la
stabilisation par défaut (`?stabilize=1` l'active).

Fichiers :

- `index.html` — **lignes de** : le seul bloc `let temporalStabilization`
  (commentaire et expression `/[?&]stabilize=1(?:&|$)/`) ;
- `tools/test-temporal.js` (entier : six assertions sur l'interrupteur) ;
- `tools/gesture-stability.js` (entier) ;
- `docs/validation/VISUEL-2026-11.md` (entier : sous-section « Preuve élargie
  (10 novembre, lot AM1) », décision D6, précision sur `test-gpu-kerr`) ;
- `ROADMAP.md` — **lignes de** : puce « Stabilisation des gestes, 9 novembre :
  gain limité à deux vues » (remplace l'ancienne puce du 9 novembre).

Contrôles mesurés (job `tmp_2f529ebf`) : `check.js` passe, `npm test` code 0,
avec la ligne « gesture stabilisation: off by default, time-based weight… ».

Non validé : la matrice de `gesture-stability.js` n'a pas été relancée (sa
mesure est celle d'AM1) ; la puce ROADMAP de ce groupe dit encore « Non
commité », à corriger au moment du commit si l'utilisateur le souhaite.

## G5 — Plan d'amélioration

**But.** Ajouter le plan de novembre (lots AM0 à AM8, décisions D1 à D7) et
cette proposition de regroupement.

Fichiers :

- `docs/roadmap/AMELIORATION-2026-11.md` (nouveau, avec la phrase « État au
  10 novembre » mise à jour par AM0) ;
- `docs/roadmap/AM0-GROUPES-2026-11.md` (nouveau, ce fichier) ;
- `ROADMAP.md` — **lignes de** : puce « Plan d'amélioration du 10 novembre :
  AM1 exécuté, résultat négatif » (6 lignes en tête de « Reprise en une minute »).

Contrôles mesurés : voir la section [contrôles de G5 et G6](#contrôles-de-g5-et-g6).

Non validé : rien d'exécutable dans ce groupe.

## G6 — Rangement

**But.** Ignorer les fichiers `.DS_Store` de macOS.

Fichiers : `.gitignore` — ajout d'une ligne `.DS_Store` en fin de fichier.
Cette ligne n'existe que dans le correctif de G6 : le `.gitignore` de l'arbre
de travail n'a pas été modifié (lot en lecture seule). Aucun `.DS_Store` n'est
supprimé ; après ce commit, les quatre (`.DS_Store`, `docs/.DS_Store`,
`docs/validation/.DS_Store`, `shaders/.DS_Store`) disparaissent de
`git status`.

Contrôles mesurés : voir la section [contrôles de G5 et G6](#contrôles-de-g5-et-g6).

### Captures `docs/validation/ux/U1` (à classer, hors commit)

Neuf fichiers non suivis, du lot U1.c (12–13 septembre), à côté de leurs
équivalents suivis :

| Fichier | Nature | Équivalent suivi |
| --- | --- | --- |
| `parity-fx-webgl2.ppm`, `parity-fx-webgpu.ppm`, `parity-scene-webgl2.ppm`, `parity-scene-webgpu.ppm` | images brutes 320×180 de l'isolateur scène/FX | `.png` de même nom |
| `resize-native-320.ppm`, `resize-after-640.ppm` | images brutes de `tools/u1-resize-parity.js` (casque du premier contexte ANGLE Metal) | `.png` de même nom |
| `parity-scene-vs-fx.log` | deux lignes RMSE (scène 9,05 ; FX 0,68) | `parity-scene-vs-fx.json` |
| `c-parity-oneview.log` | run raté : `unknown API: webgl2,webgpu` dans `tools/fixtures.js` | aucun |
| `c-parity-oneview.json` | rapport de harnais d'un essai à une vue, `index.html` d'alors | aucun |

`U1c-parity.md` note déjà « PPM d'artefacts non commitées ». Recommandation :
**déplacer** ces neuf fichiers vers `artifacts/ux-u1c/` (dossier déjà ignoré),
plutôt que les suivre (environ 1 Mo de doublons bruts et un journal d'échec) ou
ajouter un motif d'ignorance propre à `docs/`. Rien n'est déplacé tant que
l'utilisateur n'a pas choisi.

## Tableau fichier → groupe

Chaque ligne de `git status --short` au début du lot (64 lignes), sans orphelin.

| Statut | Fichier | Groupe |
| --- | --- | --- |
| M | `README.md` | G1 |
| M | `ROADMAP.md` | lignes : G2, G3, G4, G5 (voir chaque groupe) |
| M | `docs/validation/VISUEL-2026-11.md` | G4 |
| M | `experiments/x0-vgpu/package-lock.json` | G1 |
| M | `experiments/x0-vgpu/package.json` | G1 |
| M | `experiments/x0-vgpu/probe.js` | G1 |
| M | `index.html` | lignes : G3 (53 blocs), G4 (1 bloc) |
| M | `package-lock.json` | G1 |
| M | `package.json` | lignes : G1 (Playwright), G3 (scripts `test:star-*`) |
| M | `shaders/glsl/scene.glsl` | G3 |
| M | `shaders/wgsl/scene.wgsl` | G3 |
| M | `tools/benchmark-disk-surface.js` | G3 |
| M | `tools/browser-harness.js` | G2 |
| M | `tools/check.js` | G3 |
| M | `tools/gesture-stability.js` | G4 |
| M | `tools/test-gpu-disk.js` | G3 |
| M | `tools/test-temporal.js` | G4 |
| ?? | `.DS_Store` | ignoré par G6 |
| ?? | `docs/.DS_Store` | ignoré par G6 |
| ?? | `docs/roadmap/AMELIORATION-2026-11.md` | G5 |
| ?? | `docs/roadmap/KERR-CACHE-IA.md` | G2 |
| ?? | `docs/roadmap/KERR-CACHE-PLAN.md` | G2 |
| ?? | `docs/roadmap/KERR-CACHE-REVIEW-CLAUDE.txt` | G2 |
| ?? | `docs/roadmap/VGPU-IDEAS.md` | G3 |
| ?? | `docs/validation/.DS_Store` | ignoré par G6 |
| ?? | `docs/validation/DEPENDENCIES-2026-10-23.md` | G1 |
| ?? | `docs/validation/KERR-CACHE-2026-10-17.md` | G2 |
| ?? | `docs/validation/KERR-PERFORMANCE-PROTOCOL.md` | G2 |
| ?? | `docs/validation/STARS-2026-10-16.md` | G3 |
| ?? | `docs/validation/ux/U1/c-parity-oneview.json` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/c-parity-oneview.log` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/parity-fx-webgl2.ppm` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/parity-fx-webgpu.ppm` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/parity-scene-vs-fx.log` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/parity-scene-webgl2.ppm` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/parity-scene-webgpu.ppm` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/resize-after-640.ppm` | à classer (question 2) |
| ?? | `docs/validation/ux/U1/resize-native-320.ppm` | à classer (question 2) |
| ?? | `shaders/.DS_Store` | ignoré par G6 |
| ?? | `tools/gpu-usage.js` | G2 |
| ?? | `tools/kerr-aa-analysis.js` | G2 |
| ?? | `tools/kerr-cache-diagnostic.js` | G2 |
| ?? | `tools/kerr-cache-reference.js` | G2 |
| ?? | `tools/kerr-page-replicates.js` | G2 |
| ?? | `tools/kerr-quiet-gate.js` | G2 |
| ?? | `tools/kerr-replicated-timing.js` | G2 |
| ?? | `tools/kerr-timing-contract.js` | G2 |
| ?? | `tools/kerr-timing-pilot.js` | G2 |
| ?? | `tools/paired-performance-stats.js` | G2 |
| ?? | `tools/starfield-proof.js` | G3 |
| ?? | `tools/starfield-stability.js` | G3 |
| ?? | `tools/summarize-kerr-cache.js` | G2 |
| ?? | `tools/test-fixture-regimes.js` | G2 |
| ?? | `tools/test-kerr-timing-contract.js` | G2 |
| ?? | `tools/test-paired-performance-stats.js` | G2 |
| ?? | `tools/test-runtime-regimes.js` | G2 |
| ?? | `tools/test-star-footprint.js` | G3 |
| ?? | `tools/test-star-points.js` | G3 |
| ?? | `tools/test-star-screen.js` | G3 |
| ?? | `tools/test-vgpu-equivalence.js` | G3 |
| ?? | `tools/vgpu-benchmark-calibrate.js` | G3 |
| ?? | `tools/vgpu-gallery.js` | G3 |
| ?? | `tools/vgpu-perf-diagnose.js` | G3 |
| ?? | `tools/vgpu-validate-performance.js` | G3 |
| (nouveau) | `docs/roadmap/AM0-GROUPES-2026-11.md` | G5 |
| (correctif seul) | `.gitignore` | G6 |

## Preuve de reconstruction

**Mesuré : réussie.** Les six correctifs, appliqués dans l'ordre par
`git apply --cached` sur un index temporaire initialisé à `HEAD`, redonnent à
chaque étape l'arbre attendu (même identifiant d'arbre que la construction),
puis l'extrait final est comparé octet par octet (`cmp`) à l'arbre de travail :

- 387 fichiers dans l'arbre final : 386 identiques, 1 différent, `.gitignore`,
  dont la seule différence est la ligne `.DS_Store` ajoutée par G6 ;
- fichiers de l'arbre de travail absents de l'arbre final : exactement les
  quatre `.DS_Store` et les neuf fichiers de `docs/validation/ux/U1` à classer ;
  aucun fichier de l'arbre final n'est absent de l'arbre de travail ;
- fichiers partagés reconstruits bloc par bloc et identiques à l'arbre de
  travail : `index.html` (SHA-256 `101bba06…`), `ROADMAP.md`, `package.json`.

Découpage des blocs (`git diff -U0`) : `index.html` 54 blocs (G3 : 53, G4 : 1) ;
`ROADMAP.md` 5 blocs, dont deux partagés (puces G5 puis G4 dans « Reprise en
une minute » ; puces G2 puis G3 dans le bloc inséré) ; `package.json` 2 blocs
(G1, G3). Le détail est dans `hunk-assignment.json` du dossier des correctifs.

## Contrôles de G5 et G6

**Mesuré.** G5 (job `tmp_07a0487c`) et G6 (job `tmp_309326ef`) :
`check.js` « all checks passed », `npm test` code 0. Sur les deux extraits,
`test:star-footprint` et `test:star-points` échouent comme sur G3 (code 1) :
l'extrait G6 est l'arbre de travail complet, plus la ligne `.gitignore`.

## Verdict sur l'échec `test-gpu-kerr`

**Mesuré.** `GPU_ARGS=--use-angle=metal npm run test:gpu-metal-cases`, une
fois, sur l'extrait de l'arbre complet (campagne KC1b à la porte :
`v4-pilot-20261110b/` ne contenait que `availability.json` avant chaque
lancement). Job `tmp_e3245d4f`, code 0. Une première tentative (`tmp_5864f9dc`)
s'est arrêtée au démarrage du harnais, faute de dépôt git dans l'extrait ; la
seconde pointe `GIT_DIR` sur le dépôt avec un index temporaire.

- Partie « dernier pas », adaptateurs Apple M4 (ANGLE Metal) et `apple / metal-3` :
  **identique à M3**. Mêmes cinq écarts (`high-spin-deep-plunge` et
  `near-budget-boundary` exact 0 contre 1 sur les deux API,
  `far-critical-escape` exact 0 contre 2 en WebGL2), mêmes budgets (48, 51 ;
  94 au lieu de 95 pour `far-critical-escape` WebGL2), WebGPU
  `far-critical-escape` toujours correct.
- Partie « angle d'échappement » : **non comparable à M3**. Ce jour, la page
  de cette partie a obtenu l'adaptateur WebGPU `google / swiftshader` (M3 :
  `apple / metal-3`) ; l'outil lance ce premier Chromium sans `GPU_ARGS`. La
  valeur 0,002597 rad (sous le seuil) ne dit donc rien de l'écart Metal du
  cas 30. Le rapport réécrit par l'outil est resté dans l'extrait ;
  `docs/validation/m3-metal-cases.json` du dépôt n'a pas changé.

**Déduit (lecture du code, sans rendu).** L'échec actuel de
`tools/test-gpu-kerr.js`, « captured ray must not paint the high-spin shadow »,
**n'est pas celui que M3 a classé** :

- c'est une autre assertion (ligne 46 : un rayon de statut 1 doit avoir
  `art = [0,0,0]`), placée dans la première boucle du test, avant celle du
  dernier pas (« terminal event on last allowed step », ligne 61) que M3 a
  classée ; l'échec actuel arrête donc le test avant d'atteindre le cas M3 ;
- cette assertion existe depuis `b65a511`, antérieur au commit de M3
  (`822019b`) ; à l'époque de M3 elle passait, puisque M3 rapporte l'échec
  au dernier pas ;
- `test:gpu-metal-cases` ne contrôle pas `art` et ne peut ni confirmer ni
  infirmer ce nouvel échec.

**Reste ouvert, à inscrire à l'index** : régression de `test-gpu-kerr` entre
`822019b` et `661d857` (le plan note qu'elle est présente sur `661d857`) ; un
rayon capturé à haut spin peint une couleur non nulle. Commit fautif et cas
non identifiés (il faudrait des rendus GPU, exclus de ce lot). Ni corrigé, ni
seuil relâché. Deuxième reste ouvert : `test-gpu-metal-cases` lance sa partie
physique sans `GPU_ARGS` et peut tomber sur SwiftShader ; ce n'est plus une
mesure Metal de l'écart du cas 30.

## Questions à l'utilisateur

1. **D4.** Approuvez-vous les six groupes, dans l'ordre G1 à G6 ? Pour chacun :
   commiter tel quel, modifier, ou laisser dans l'arbre. Deux variantes
   possibles : fusionner G4 et G5 (pas de lien mort d'un commit), et retirer
   « Non commité » de la puce ROADMAP de G4 au moment du commit. Faut-il
   attendre la fin de la campagne KC1b (`tmp_29edb614`) avant de commiter G2 ?
2. **`docs/validation/ux/U1`.** Déplacer les neuf fichiers vers
   `artifacts/ux-u1c/` (recommandé), les suivre dans G6, ou les ignorer par un
   motif ?
3. **Restes ouverts à l'index.** Inscrire dans `ROADMAP.md` la régression
   `test-gpu-kerr` et les deux tests d'étoiles périmés par AG3 ?

## Correctifs isolés

Conservés hors dépôt, un sous-dossier par groupe (`<G>.patch`, `<G>.stat`,
`tree`, `checks.log`, `extract/`), dans
`/private/tmp/claude-501/-Volumes-Dev-Code-Interstellar/ffce3236-d091-405a-a459-7ce075df1da8/scratchpad/am0/`.
Pour commiter un groupe après accord : `git apply --cached <G>.patch` sur un
index propre, dans l'ordre G1 à G6, puis `git commit`. Les scripts
`split.py` (découpage des blocs), `make-patches.sh` et `extract.sh` y sont
aussi. Ce dossier est temporaire : à utiliser avant le nettoyage de la session.
