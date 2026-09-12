# Passation à Grok — Gargantua

**Reprise active du 12 septembre 2026 :** [roadmap UX/UI détaillée pour Grok](docs/roadmap/UX-UI-HANDOFF-GROK.md).
Elle contient neuf lots U0–U8, les reproductions des bugs, les contrats à préserver,
les fichiers concernés, les critères de validation et un
[prompt prêt à transmettre](docs/roadmap/UX-UI-HANDOFF-GROK.md#prompt-grok).

Commencer par U0, puis la reproduction minimale U1 et les corrections U2/U3.
La [table U0–U8](ROADMAP.md#sequence-uxui-issue-de-laudit-du-12-septembre-2026)
est la source unique des statuts. Le [bilan Impeccable](docs/audits/2026-09-12/BILAN.md)
contient les preuves et la comparaison concurrentielle.

À la rédaction, la branche est `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`,
avec des mises à jour npm, du harnais et des preuves **non commitées à préserver**.
Les huit bugs applicatifs restent ouverts ; la validation globale des images
reste incomplète. Le setup courant utilise Playwright local et Portly ; les
exports Linux de l'archive ci-dessous ne sont pas des prérequis actuels.

## Archive de la reprise du 5–6 septembre 2026

Les sections suivantes conservent les faits historiques. Les mentions de suite
ou de configuration y décrivent cette ancienne étape ; pour exécuter le nouveau
travail, suivre le handoff UX/UI et les statuts de ROADMAP.

État du 5 septembre 2026. Cette passation décrit les corrections livrées au
commit `24d1e5b`. La [roadmap active](ROADMAP.md) est désormais découpée en lots
avec dépendances, budgets IA indicatifs et critères de livraison. Pour une
nouvelle tâche, lire son index et sa fiche ciblée, sans recharger tout l'historique.

## V1 contemplative

Le jalon J1 est livré : [notes V1](RELEASE_V1.md), [preuve](docs/validation/V1.md).
R4 SDR et S0/S1/S2 complètent la reprise. Les sections ci-dessous conservent
l’historique ; R5 clôt le [modèle P4](docs/physics/P4.md). C0 fige le
[contrat de comparaison](docs/physics/COMPARE.md). C1 rend deux images
complètes. C2 isole le post-traitement. C3 ajoute des repères horizon / ISCO.
C4 explique la région photonique. C5 partage presets et liens. M3 identifie
WebGPU Apple Metal 3. S1 revalide la comparaison (petit écran, clavier).
S0 revalide pannes et ressources en paire. S2 livre J3 (`v1.1.0`).
X0 abandonne vgpu. Complément M3 : cas Metal isolés, seuils inchangés.
Suite : aucune obligatoire ; pas de fusion `main` ni de tag.

## Suite livrée : M0 → M1 → M2 → K0 → K1

La première tranche de roadmap et K1 sont validés. K1 modifie l’application :
pas radial près de l’horizon, Q régulier, événements au dernier pas, séparation
de l’absorption et des effets Cinéma, correction de l’anneau dans l’ombre.
Les non résolus de la grille passent de 39,5 % à 33,6 % à haut spin ; ceux des
vues Kerr loin/près passent à zéro. Aucun gain global de fluidité n’est établi.
R0 livre ensuite le [contrat radiométrique cible](docs/physics/RADIOMETRY.md)
et neuf cas CPU. R1 est désormais livré dans `826664e` : dalle Physique commune,
opacité indépendante de la température et de la caméra, dédoublement WebGPU
corrigé. R2 remplace ensuite palette et intensité par un polynôme thermique ;
[preuve](docs/validation/R2.md). Le volet exposition de R4 ajoute −8 à +1 EV, défaut −2 EV, persistance
et liens compatibles. [Preuves R1](docs/validation/R1.md).
Les mesures ci-dessous
de reprise sont historiques ; les [preuves actuelles](docs/validation/README.md)
font autorité pour la nouvelle instrumentation.

## Dépôt et état réel

- Dépôt : <https://github.com/JLG-WOCFR-DEV/Interstellar>.
- À la reprise : branche `handoff/grok`, version `v51-dev` ; la V1 est maintenant décrite en tête de document.
- Dernier commit de Grok au début de la reprise : `8b9e9d6`.
- `main` / `origin/main` : `441ada4` au début de la reprise ; les travaux
  suivants restent sur `handoff/grok`.
- Ancienne référence visuelle v50 : `1f0f12a` (ce n'est plus la tête de `main`).

Grok avait commité P0–P3 et le profil de disque P4. Son dernier travail local
retirait le bornage de l'opacité Schwarzschild et ajoutait des tests CPU, sans
réintégrer les shaders dans `index.html`. P4 était coché trop largement :
le chemin Kerr, les rayons parallèles et les extrémités partagées n'étaient pas
couverts. P5 (C0–C5) est livré ; WebGPU matériel = [M3](docs/validation/M3.md).

## Corrections de reprise

- Flux de surface Page–Thorne : préfacteur corrigé, limite continue vers le
  spin nul, décroissance `R^-3`, petite racine calculée sans soustraction
  trigonométrique instable. Une intégrale CPU indépendante contrôle la formule.
- Raffinement des racines dans GLSL/WGSL : les approximations trigonométriques
  WebGPU produisaient une erreur mesurable près de l'ISCO.
- Opacité proportionnelle à la longueur réellement traversée, sans minimum ou
  maximum par segment, dans `hitPlane`, `hitKerrDisk` et les impacts par tables.
- Intersection avec la dalle correcte pour les segments parallèles ou presque
  parallèles ; les contacts sans pénétration n'ajoutent pas d'opacité.
- Disque mince : une extrémité partagée compte à l'arrivée seulement. Kerr :
  les segments coplanaires ne sont plus comptés comme des images successives.
- Shaders réintégrés dans la page autonome ; tests GPU du disque ajoutés à
  `npm run test:gpu`. Le test navigateur couvre aussi spin nul, haut spin,
  style Physique, vues équatoriales et entrée/sortie du tour cinématique.

Les couleurs Cinéma, le beaming artistique et les jets restent des choix de
look. R2 a remplacé la palette Physique par le polynôme log degré 7. R3 a
démontré la quadrature du disque texturé. R5 documente le modèle. C0–C5 et M3 sont livrés.

## Contraintes à conserver

Application autonome HTML/CSS/JavaScript, sans framework ni bundler.
`stars.js` fournit le catalogue stellaire ; les tables Schwarzschild sont
générées au démarrage. WebGL2 par défaut, WebGPU avec `?api=webgpu`.
Réglages persistants dans `localStorage` et paramètres d'URL.

- Unités : `G=c=1`, `Rs=2M=1`, `M=0.5`, `a=a★/2`.
- Spin autour de `+Y`, disque dans `y=0`, photons tracés vers le passé.
- Ne pas modifier isolément les signes de `pt`, `Lz`, Kerr-Schild ou Doppler.
- Modifier les sources dans `shaders/`, puis lancer `npm run embed`.
- Préserver les deux API, les caméras et la distribution autonome.
- Style Cinéma/Physique, format 2,39:1 et tour cinématique sont trois réglages
  différents. `?table=0` sélectionne l'intégrateur Schwarzschild de référence.

Le cas Kerr 12 historique est classé par potentiel radial uniquement lorsque
l'émission est désactivée. Le rendu émissif continue d'intégrer le trajet.
Un budget épuisé ne doit jamais être transformé arbitrairement en capture ou
échappement. Statuts : 0 non résolu, 1 capturé, 2 échappé, 3 absorbé, 4 invalide.
Le cas haut spin près reste coûteux et limité par le budget de l'intégrateur.

## Validation

```bash
npm run embed
npm test
npm run check
npm run lint
git diff --check
```

Tests GPU et navigateur sur cette machine :

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
export GPU_ARGS='--ignore-gpu-blocklist --use-gl=angle --use-angle=gl'
npm run test:gpu
WIDTH=640 HEIGHT=360 npm run test:browser
npm run test:table
```

Les commandes GPU exécutent les API successivement. `API=webgl2` ou
`API=webgpu` en sélectionne une. `test:table` et `test:stats` supportent les deux API depuis M1/M2.
Les outils Playwright sont des dépendances de développement externes,
sans effet sur les fichiers distribués. Les serveurs utilisent des ports locaux
éphémères. Ne pas lancer plusieurs benchmarks simultanément.

Validation numérique de reprise : 52 trajectoires et 127 cas de disque par
API. Erreur angulaire de sortie `< 0,003 rad`, aucune trajectoire inattendue
non résolue dans la grille sans émission. Flux GPU contrôlé à `0,1 %` avec
plancher absolu `1e-9`, transfert uniforme à `3e-5` en intensité/transmission.

Comparaison d'images WebGL2 640×360, 24 échantillons : RMSE table/numérique
`2,04 / 255` (loin), `0,40` (près), `0,56` (Physique), `0,42` (contrôle Kerr).
Rapports et captures de reprise : `/tmp/interstellar-resume-*` ; ces fichiers
locaux ne sont pas distribués par Git.

Les anciennes notes signalaient une perte de device WebGPU après une image.
Elle n'est pas reproduite : les six vues et le tour cinématique passent à
640×360, scène 448×252. WebGL2 utilise la GTX 1070 ; WebGPU utilise **SwiftShader**
(logiciel) et demande jusqu'à plusieurs dizaines de secondes à haut spin.
Le test navigateur identifie maintenant cet adaptateur. Le drapeau
`software: false` historique concernait WebGL2 et ne certifiait pas WebGPU.

Benchmarks WebGL2 avant/après exécutés séparément : Kerr loin `6,6 → 6,0 ms`,
près `12,0 → 12,3 ms`, haut spin près `10,6 → 10,7 ms` (médianes).
Les p95 sont très dispersés (`15–25 ms`) ; aucune accélération n'est revendiquée.

Pour mesurer des latences synchrones, et non des FPS interactifs :

```bash
API=webgl2 BASELINE=8b9e9d6 REPORT=/tmp/interstellar-resume-before.json npm run benchmark
API=webgl2 REPORT=/tmp/interstellar-resume-after.json npm run benchmark
```

Si Git utilise un chemin périmé vers `gh`, le binaire courant reste connecté.
On peut utiliser ponctuellement son gestionnaire sans modifier la configuration
globale ni afficher de secret :

```bash
git -c credential.https://github.com.helper= \
  -c 'credential.https://github.com.helper=!gh auth git-credential' fetch origin
```
