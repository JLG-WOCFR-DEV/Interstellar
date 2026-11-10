# Dépendances — 23 octobre 2026

## Versions

Versions stables vérifiées au registre npm, versions exactes conservées dans les
manifestes et les deux fichiers de verrouillage.

| Périmètre | Paquet | Avant | Après |
| --- | --- | --- | --- |
| Outils racine | `playwright`, `playwright-core` | 1.63.0 | 1.64.1 |
| Expérience X0 | `vgpu`, groupe `@vgpu/*` | 0.4.1 | 0.6.0 |
| Expérience X0, transitif | `@modelcontextprotocol/server`, `@modelcontextprotocol/core` | 2.0.0 | 2.3.1 |
| Expérience X0, transitif | `@webgpu/types` | 0.1.72 | 0.1.74 |
| Expérience X0, transitif | `zod` | 4.5.4 | 4.6.7 |

Chromium correspondant à Playwright : 156.0.8078.4. Le navigateur précédent a
été conservé avec `playwright install chromium --no-remove` pour la comparaison.

Le dépôt ne contient ni sources TypeScript, ni `tsconfig`, ni dépendance au
compilateur TypeScript. La demande conditionnelle de migration vers TypeScript
7.1 ne s'applique donc pas. Les déclarations de types fournies par les paquets
npm ne constituent pas un projet TypeScript à migrer.

## Adaptations X0

`compute()` exige maintenant un shader préparé : la sonde utilise
`prepareShader()` depuis `@vgpu/wgsl/prepare`, déclaré comme dépendance directe
en version 0.6.0. L'entrée est sélectionnée avec `{ entry: 'test' }`, puis la
compilation asynchrone est attendue. Le pipeline et le contexte GPU sont libérés
dans des blocs `finally`.

Avant toute mise à jour, les chemins Dawn et vgpu échouaient : le shader de
production actuel exige les bindings 2 et 7 (sampler et texture de matière),
absents de la sonde. Des ressources minimales sont désormais liées sur les
chemins Node et Chromium. Les cinq cas de flux/dalle ne les échantillonnent pas ;
leurs références et tolérances sont conservées. Le chemin Chromium accepte
aussi `GPU_ARGS`, comme les autres outils du dépôt.

`vgpu` verrouille encore `@modelcontextprotocol/server` en 2.0.0. Un override
limité à `vgpu` sélectionne 2.3.1, supprimant les alertes npm associées. Les
commandes `vgpu docs ls /migrations` et `vgpu mcp --help` vérifient le chargement
du CLI avec cette version. Réévaluer cet override lorsque l'amont actualisera sa
dépendance. L'expérience reste isolée de la page publiée.

## Vérifications

Environnement : Node 26.12.1, npm 11.20.0, macOS arm64, Apple M4. Les commandes
ont été exécutées avec `portly temp`, puis leurs résultats récupérés avec
`portly wait`.

- `npm run check`, `npm run lint`, `npm test`, `npm run build` : passent avant
  et après mise à jour. `glslangValidator` absent du PATH : sa compilation
  statique est ignorée par le contrôle existant.
- `GPU_ARGS=--use-angle=metal npm run test:browser` : passe les six vues sur
  chacun des deux moteurs, puis les contrôles de caméra cinématique.
- Sonde X0 : les cinq cas passent avec vgpu, Dawn et Chromium sur Metal ; erreur
  maximale 1,8543 × 10⁻⁵. Le pipeline `compute()` préparé compile également.
- `tools/test-gpu-orientation.js` : passe sur Metal ; aucune erreur de canal
  sur les six accumulations.
- `npm audit` : aucune vulnérabilité signalée à la racine ni dans X0 après
  l'override MCP. `npm outdated --json` : aucune dépendance directe obsolète.
- `npm ci --omit=peer --ignore-scripts` dans X0 : installation depuis le
  verrouillage ; les scripts natifs ne sont pas nécessaires aux binaires testés.

Le test complet `test:gpu` reste en échec dans `tools/test-gpu-physics.js`, cas
WebGPU 30 : angle Kerr/référence CPU de **0,0030970411319747302 rad**, pour une
limite de 0,003 rad. Une installation isolée de Playwright **1.63.0**, utilisant
son ancien Chromium et les mêmes sources avec ANGLE Metal, reproduit exactement
la même valeur. Cet échec numérique préexiste à la mise à jour ; sa tolérance
n'a pas été modifiée. Les 52 cas WebGL2 passent.

Le contrôle disque complémentaire (`tools/test-gpu-disk.js`) a été arrêté après
cinq minutes sans résultat, pendant sa préparation CPU, avant le lancement
de Chromium. Il ne constitue donc pas une validation du disque pour cette mise
à jour.

Le contrôle Kerr complémentaire (`tools/test-gpu-kerr.js`) a atteint son délai
Portly de trois minutes sans résultat complet. La suite GPU complète n'est donc
pas validée ; ces limites sont distinctes des contrôles navigateur et X0 réussis.

Les journaux et le rapport navigateur sont conservés localement dans
`artifacts/dependencies-2026-10-23/` (dossier ignoré par Git).

## Sources

- [Notes Playwright 1.64](https://playwright.dev/docs/release-notes#version-164)
- [Version vgpu 0.6.0](https://github.com/vercel-labs/vgpu/releases/tag/v0.6.0)
- [Migration vgpu 0.6.0](https://github.com/vercel-labs/vgpu/blob/v0.6.0/docs/migrations/0.6.0.docs.md)
- [Avis MCP : limites de validation](https://github.com/advisories/GHSA-46jr-4wx8-v453)
- [Avis MCP : audience des jetons](https://github.com/advisories/GHSA-rvq5-wwqv-78pq)
