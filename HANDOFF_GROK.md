# Reprise d'Interstellar par Grok

Passation demandée par l'utilisateur le 5 septembre 2026, pendant une tranche
d'amélioration. Cette tranche est conservée comme travail en cours. Commencer
par stabiliser et mesurer les modifications présentes, puis suivre [ROADMAP.md](ROADMAP.md).

## Dépôt et branche

- GitHub privé : <https://github.com/JLG-WOCFR-DEV/Interstellar>.
- Branche de reprise : `handoff/grok`.
- Point de comparaison livré : `main`, commit `1f0f12a34424732beed867773cf2b31b30ca6ece`.
- Version de travail : `v51-dev`, affichée dans la ligne API du menu.
- Dossier local : `/home/legoussejerome/dev/clones/singularity`.

Le commit de passation contient le code expérimental et la documentation.
Son existence ne signifie pas que cette version est prête à fusionner dans `main`.
Ne pas perdre les modifications en revenant au point de comparaison.

Sur une autre machine, après accès au dépôt privé :

```bash
git clone --branch handoff/grok https://github.com/JLG-WOCFR-DEV/Interstellar.git
cd Interstellar
git diff main...HEAD -- shaders tools index.html
```

Selon les branches locales créées par le clone, utiliser `origin/main...HEAD`
pour la comparaison. Sur cette machine, la branche de reprise est déjà active.

## Intention du produit et contraintes

L'application montre les trajectoires lumineuses autour d'un trou noir de
Schwarzschild (sans rotation) ou de Kerr (en rotation). L'utilisateur cherche
une image cinématographique agréable, un mode de caméra automatique et une
meilleure fluidité, particulièrement en Kerr, tout en souhaitant comprendre
la physique et le stack.

L'application est autonome : HTML/CSS/JavaScript natifs, sans framework ni
bundler requis. Les étoiles sont dans `stars.js`. Le rendu se fait en WebGL2
par défaut, WebGPU avec `?api=webgpu`. Les réglages utilisent `localStorage`
et des paramètres d'URL.

- Unités : `G=c=1`, `Rs=2M=1`, donc `M=0.5` ; `a=a★/2`.
- Convention du code : spin autour de `+Y`, plan du disque `y=0`.
- Les photons sont tracés vers le passé depuis l'observateur ; ne pas changer
  isolément les signes de `pt`, de `Lz`, du champ Kerr-Schild ou de Doppler.
- Modifier les shaders dans `shaders/glsl/` et `shaders/wgsl/`, puis exécuter
  `npm run embed`. `index.html` doit contenir exactement ces mêmes sources.
- Conserver la parité des deux API et les modes de caméra existants.
- La comparaison actuelle juxtapose les moitiés de deux métriques ; elle ne
  montre pas encore deux vues complètes comparables.
- Le disque et l'anneau lumineux contiennent des choix esthétiques. Les images
  actuelles ne sont pas des sorties d'un transfert radiatif complet.

## Ce qui a été commencé depuis `1f0f12a`

| Fichier | Modification en cours | Vérification restante |
| --- | --- | --- |
| `shaders/glsl/scene.glsl`, `shaders/wgsl/scene.wgsl` | Réutilisation de la première dérivée de Kerr dans Cash–Karp ; une évaluation du flot en moins par tentative | Mesurer le gain réel, pas seulement le nombre d'appels |
| mêmes shaders | Tolérance Kerr passée de `2e-5` à `2e-7`, multipliée par `(130/steps)²` | Conservée : elle tient le seuil de `0,003 rad` à spin nul |
| mêmes shaders | `kerrCarterQ` / `kerrDoomed` : capture par potentiel radial si l'émission est désactivée | Ne pas l'appliquer au rendu émissif ; les rayons proches de la courbe critique restent intégrés |
| mêmes shaders | Nouveau `orbitTrial` Cash–Karp angulaire et `traceSchwarzschildSky` avec statuts et localisation de l'échappement à `r=80` | Transfert du disque, comparaison visuelle hardware et coût |
| `tools/physics-reference.js` | `trace()` classe les captures nettes par `doomed()` ; arrête si `\|H\|>1e-3` | Convergence des échappements près de la courbe critique, constante de Carter indépendante |
| `tools/test-gpu-physics.js` | 49 cas, trajectoires CPU complètes, les deux API | Passant le 5 septembre 2026 |
| `tools/benchmark.js` | Benchmark à vues fixes, synchronisé avec la fin du travail GPU, captures et rapport JSON facultatifs | Rendu WebGPU de référence en timeout ; rapport avant/après non terminé |
| `index.html`, `package.json` | Shaders synchronisés, label `v51-dev`, commandes de test GPU/navigateur/benchmark | WebGL2 navigateur passant ; WebGPU plein écran instable sur cette machine |

Le nouveau traitement Schwarzschild évite de prélever le ciel lorsqu'une
trajectoire a seulement épuisé son budget. L'intégration utilise les grands pas
loin du disque et des segments courts dans sa couche émissive. L'impact visuel
de ce découpage reste à vérifier.

## Cas 12 — diagnostic et correction (5 septembre 2026)

Paramètres (index commençant à zéro) :

```text
spin a★ = 0.998   (a = 0.499)
position = [0, 1, 8]
beta = [0, 0, 0]
direction = normalize([0.4, -0.08, -1])
steps = 130
émission du disque désactivée dans le test
```

Ce n'était pas un simple resserrement de tolérance. Le rayon est une capture
proche de la courbe critique : ~4,7 tours, `r` qui descend lentement vers
l'orbite des photons prograde (`r_ph≈0,537`, `r_+≈0,532`). Le budget GPU est
`min(640, max(96, 2×steps)) = 260`. Cash–Karp double, même illimité, n'atteint
`r < r_+ + 0,008` que vers 2400 pas, avec `H≈0,04`. Le RK4 CPU de `trace()`
déclarait la capture après ~9000 pas, aussi avec `H` détruit. Ce n'était pas un
oracle utilisable.

Le potentiel radial de Kerr `R(r)` (à partir de `E=pt`, `Lz` et la constante de
Carter) n'a pas de racine entre l'horizon et `r` initial, et `dr<0` : la capture
est réelle. GPU (`kerrDoomed`, seulement si `emission=false`) et CPU (`doomed()`)
classent donc le cas au lancement. Les rayons dont `min R` est trop proche de
zéro (`|min R|≤0,02`) restent intégrés : c'est la politique pour le voisinage
de la courbe critique, pas une conversion de budget épuisé.

Les shaders Kerr renvoient `TraceResult.stats = (statut, tentatives, acceptées,
résidu nul normalisé)`. Les statuts sont `0` non résolu, `1` capturé, `2` échappé,
`3` absorbé, `4` invalide. Pour Schwarzschild, la quatrième composante est la
dérive de l'invariant orbital, pas le même résidu que Kerr.

Dans les sorties du harnais, les indices `[28..31]` contiennent les statistiques
Kerr, `[40..43]` celles de Schwarzschild. Les tableaux sont lus en flottants
32 bits sur le GPU et comparés aux doubles du CPU.

## Résultats acquis et limites

| Contrôle | Dernier résultat |
| --- | --- |
| `npm test` | Passant, y compris classement radial et capture haut spin sans crawl d'horizon |
| `npm run check` | Passant : JS, HTML, synchronisation shaders, compilation GLSL, parité des fonctions |
| `npm run lint` | Passant |
| `git diff --check` | Passant |
| Ancien test GPU du commit livré | 42 cas passants sur les deux API ; il vérifiait surtout lancement, courts segments et capture à spin nul |
| Test GPU complet, 49 cas | Passant WebGL2 et WebGPU ; angles `< 0,003 rad`, dérive `Lz < 3e-4` |
| Test navigateur WebGL2 | Passant, moteur logiciel ANGLE, 224×126, Schwarzschild et Kerr `a★=0,6` |
| Test navigateur WebGPU | Perte de device après 1 échantillon ; **identique sur `1f0f12a`** |
| Test visuel de `v51-dev` | Captures logicielles WebGL2 cohérentes (disque, ombre, anneau) ; revue hardware et haut spin à l'écran encore à faire |
| Benchmark avant/après | Incomplet ; aucun chiffre de gain publié |

Observation ayant motivé le resserrement de la tolérance : pour le paramètre
d'impact `b=2.599 Rs`, caméra à `r=17 Rs`, `steps=80`, Kerr à spin nul et le
nouveau Schwarzschild différaient de `0.015603 rad` (environ `0.894°`) sur la
direction de sortie. Un RK4 CPU angulaire fin plaçait l'essentiel de cet écart
côté Kerr. Avec la tolérance resserrée, la grille intermédiaire de spin nul
respectait le seuil de `0.003 rad`. Cela ne certifie pas tout Kerr : le test
des trajectoires complètes introduit ensuite a révélé le cas haut spin ci-dessus.

La référence CPU complète est elle aussi récente : diviser son pas par deux
et contrôler ses invariants avant d'en faire un oracle absolu. Le seuil angulaire
doit ensuite être traduit en pixels au FOV et à la résolution utilisés.

## Commandes de reprise

Sans dépendance de développement supplémentaire :

```bash
npm run embed
npm test
npm run check
npm run lint
git diff --check
```

Pour les tests navigateur, installer/rendre disponible Playwright dans
l'environnement de développement et un Chromium compatible. Il n'est pas
nécessaire au fonctionnement de l'application. Sur **cette machine** il est déjà
disponible à l'emplacement suivant :

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
API=webgl2 npm run test:gpu
API=webgpu npm run test:gpu
npm run test:browser
```

Ces tests lancent un Chromium isolé et un serveur HTTP sur un port local
éphémère. Dans le bac à sable Codex, l'ouverture du port et l'accès GPU demandent
l'exécution autorisée hors sandbox. Ne pas conclure à un défaut de l'application
si le serveur échoue avec `listen EPERM`.

Les scripts acceptent `GPU_ARGS` pour les options du navigateur. Vérifier le
moteur effectivement utilisé : la présence d'une GTX 1070 détectée sur la machine
ne prouve pas que Chromium l'utilise plutôt qu'un moteur logiciel.

Benchmark, **un processus à la fois**, après résolution de P0 :

```bash
API=webgl2 BASELINE=1f0f12a REPORT=/tmp/interstellar-before-gl.json npm run benchmark
API=webgl2 REPORT=/tmp/interstellar-after-gl.json npm run benchmark
API=webgpu BASELINE=1f0f12a REPORT=/tmp/interstellar-before-gpu.json npm run benchmark
API=webgpu REPORT=/tmp/interstellar-after-gpu.json npm run benchmark
```

Le harnais utilise une fenêtre 640×360, qualité moyenne, scène 448×252 à DPR 1,
130 pas demandés, temps figé, bloom actif, jets/faisceaux désactivés. Il mesure
31 images après 8 images de chauffe, attend `gl.finish()` ou
`queue.onSubmittedWorkDone()` et calcule médiane/p95 du temps complet.
Ce sont des latences synchrones, pas une mesure des FPS interactifs.

`OUTPUT_DIR=/tmp/interstellar-captures` ajoute des PNG facultatifs. La tentative
précédente a produit cinq captures WebGL2 de référence dans
`/tmp/interstellar-before/`, puis s'est terminée par un timeout WebGPU avant
l'écriture du rapport complet. Le processus de test est terminé. Ces fichiers
temporaires ne sont pas transmis via Git et ne sont pas des preuves du WIP.

Pour voir l'application, choisir un port local libre et servir ce dossier :

```bash
python3 -m http.server 4174 --bind 127.0.0.1
```

Puis ouvrir `http://127.0.0.1:4174/?metric=kerr&quality=medium&nointro=1`.
Le port 4173 était utilisé par le projet Ocean dans la session précédente :
vérifier les processus avant de réutiliser un port, sans arrêter cet autre projet.

## Ordre recommandé pour la suite

1. Revue visuelle hardware : Schwarzschild, Kerr spin nul, `a★=0,998`, tour
   cinématique. Comparer le disque à `1f0f12a`, pas seulement le ciel.
2. Mesurer avant/après (`tools/benchmark.js`), un processus à la fois, et
   conserver un rapport versionné. Ne pas traiter la latence synchrone comme
   des FPS interactifs.
3. Confirmer la constante de Carter par une formule indépendante du gradient
   numérique, et la convergence des échappements près de la courbe critique.
4. Fusion vers `main` seulement après la revue visuelle. Puis P2 (styles
   Cinéma / Physique) ou P3 (tables Schwarzschild) selon [ROADMAP.md](ROADMAP.md).

## Message prêt à transmettre à Grok

> Reprends le dépôt privé JLG-WOCFR-DEV/Interstellar sur la branche
> handoff/grok. Lis HANDOFF_GROK.md puis ROADMAP.md. Le cas 12 Kerr est classé
> par le potentiel radial ; test, check, lint et test:gpu (49 cas, les deux API)
> passent. Reste : revue visuelle hardware, benchmark avant/après, et le test
> navigateur WebGPU (perte de device déjà présente sur main). Ne pas fusionner
> vers main avant la revue visuelle. Préserve le HTML autonome et la parité
> GLSL/WGSL.
