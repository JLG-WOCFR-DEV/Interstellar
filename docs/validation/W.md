# W1 + W2 — WebGPU seul, secours V1 figé

15 octobre 2026. Base testée : `fb7c64435fd84441d9f49a70dd53d8be23d62e35`
+ diff de la copie de travail, sans commit. Implémentation terminée ; validation
matérielle et visuelle à effectuer par le relecteur avant acceptation GPU.

## Changements (fichiers, symboles)

- `legacy/index.html` extrait de `git show 2d7f1f7:index.html`, avec **une seule
  modification** : `<script src="../stars.js">`. Comparaison binaire exacte
  effectuée avec cette transformation. SHA-256 :
  `90bcc5380459c0cda87c98cf2e4886411c0bbd241a2807babea7e594a78dbd24`.
  `tools/check.js` protège désormais cette empreinte.
- `index.html` : `createGPURenderer` est le seul moteur. `api` n’est plus lu
  pour sélectionner le rendu ; il est retiré de l’URL. `legacyUrl` conserve
  la requête (y compris les paramètres répétés) sans `api`, et le fragment.
  L’absence de WebGPU/adaptateur ou un échec initial de device/pipeline redirige
  vers `legacy/`. `failRendering` conserve l’écran de reprise en session avec
  un lien vers la V1 portant la vue courante. Mention « expérimental » retirée
  de l’API affichée. `isSoftwareGPU` utilise `adapter.info.isFallbackAdapter`.
- Suppression du moteur WebGL2, de son cache, des helpers et constantes GLSL,
  de `shaders/glsl/` et des entrées correspondantes de `tools/shaders.json`.
  Les six sources WGSL restent identiques, hors deux commentaires de scène ;
  réintégration par `npm run embed`. `check.js` contrôle chaque source embarquée
  à l’identique ; suppression de glslang et des contrôles inter-langages.
- Cache WebGPU, `reuseScene`, F2 et API `renderer.*` préservés : `draw`,
  `cacheInfo`, `assetsReady`, `sceneSize`, `resize`, `setSky`, `setTables`,
  `destroy`, `contextLost`. Comparaison du bloc moteur avec la base : identité
  après retrait de la détection logiciel ajoutée et des commentaires modifiés.
- `fixtures.js` : WebGPU seul par défaut, refus explicite de toute autre API.
  Harnais navigateur, traceur/instrumentation, tests GPU, cache, contrats de
  rendu et cycle de vie : chemins WebGL2 et comparaisons inter-API retirés.
  Capture canvas WebGPU et mesure `timestamp-query` conservées. Les références
  `BASELINE` continuent à utiliser leurs sources WGSL et `api=webgpu`.
  Les tests GPU directs respectent maintenant `HEADFUL=1` ; Vulkan par défaut.
- Tests de cycle de vie : reprise WebGPU, lien et affichage du secours V1,
  pannes d’initialisation, démarrage par défaut et anciens sélecteurs d’URL.
  `test-webgpu-startup.js` teste les pannes et les URLs sans navigateur ;
  `test-startup.js` est adapté à WebGPU. Tous deux font partie de `npm test`.
- `tools/package-v1.js` devient `tools/package.js` (`npm run package`) et livre
  `index.html`, `stars.js`, `legacy/index.html`, instructions et manifeste.
  README, CONTEXTE et EXECUTION-IA mis à jour. ROADMAP, HANDOFF_CODEX et
  RELEASE_V1 inchangés. Aucun seuil existant assoupli ; seules les comparaisons
  inter-API et vérifications propres à WebGL2/GLSL ont été supprimées.

## Tests lancés et résultats

| Commande / contrôle | Résultat |
| --- | --- |
| `npm run embed` | Passant, six shaders WGSL embarqués |
| `npm test` | Passant : W, F2 (vrai Worker Node, transferts/cache/repli), temporel, physique, invariants Kerr, pas Kerr, tables, disque, radiométrie |
| `npm run check` | Passant : syntaxe, intégrité V1, identité des six WGSL, smoothstep, dérivées et lint |
| `npm run lint` | Passant |
| `node tools/test-startup.js` | Passant, aussi exécuté dans `npm test` |
| `node tools/i2-tone-curve.js` | Passant, seuils conservés en WGSL |
| `OUTPUT_DIR=/tmp/gargantua-w-package npm run package` | Passant ; trois fichiers identiques aux sources, SHA-256 du manifeste et chemin du catalogue depuis legacy vérifiés |
| Instrumentation WGSL avant/après | Identité octet à octet sur `HEAD`, `b58b9e4`, `24d1e5b`, pour cinq variantes (défaut, budgets 0/1024, invalidité, précision ×2) |
| `git diff --check` | Passant |

## Non vérifié, mesures et prochaine action

Aucun test GPU matériel ni capture navigateur lancé : ces essais demandent un
affichage (`HEADFUL=1`), réservé au relecteur dans cette session. Temps GPU et
mémoire avant/après : **non mesurés**. Captures inspectées : **aucune**.
L’affichage effectif de la V1 après redirection est couvert dans `test:v1`,
mais reste à exécuter dans un navigateur réel.

Le relecteur doit lancer, un test GPU à la fois : `test:gpu`, `test:cache`,
`test:render`, `test:v1`, `test:v1-render`, `test:repeat`, `test:browser`,
`test:table`, puis `benchmark` si une mesure est souhaitée. Vérifier aussi le
secours sur un navigateur sans WebGPU et le paquet via `DISTRIBUTION_DIR`.

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
export HEADFUL=1
export GPU_ARGS='--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan'
```

Le protocole matériel déjà validé dans [W0](W0.md) utilise, avec affichage,
`GPU_ARGS='--ignore-gpu-blocklist --use-gl=angle --use-angle=gl'` si Vulkan
échoue dans Chromium. Ne pas confondre une réussite CPU avec la validation du
rendu, de la compilation WGSL, du cache ou des horodatages GPU.

## Validation du relecteur (GPU matériel)

Chromium Linux avec fenêtre (`HEADFUL=1`), GTX 1070 : 20 sessions, toutes sur
l’adaptateur `nvidia / pascal`, `software: false`. Passants : `npm test`,
`check`, `lint`, `test:gpu`, `test-ray-cache.js`, `test:render`,
`test:repeat`, `test:browser` (640×360), `test:table`, `test:v1`,
`test:v1-render`, `test-startup.js`, `tools/package.js`.

Secours réel : navigateur avec `navigator.gpu` masqué, ouverture de
`/?nointro=1&kerr=1&yaw=0.5&pitch=0.1&dist=12&expo=0.0625&api=webgpu` →
redirection vers `/legacy/?nointro=1&kerr=1&yaw=0.5&pitch=0.1&dist=12&expo=0.0625`,
V1 démarrée en `WebGL2 · RGBA16F`, vue conservée, aucune erreur de page.
`legacy/index.html` ne diffère de `2d7f1f7:index.html` que par
`<script src="../stars.js">`.
