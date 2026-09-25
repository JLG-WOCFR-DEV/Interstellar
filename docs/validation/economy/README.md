# Économie et calibration préalable — 25 septembre 2026

## Correction du plafond Auto sur les GPU puissants

Le 23 septembre, Auto ne testait jamais plus que Moyenne, limitait toutes les sorties à 921 600 pixels et 30 images/s, et rejetait un palier si une seule des trois mesures avait un pic. Une GeForce RTX 4080 était donc classée « moyenne » avant même sa mesure. Ces plafonds expliquent la qualité affichée trop faible ; le comportement réel sur la 4080 de l'utilisateur n'a pas été instrumenté.

Auto reconnaît maintenant les GeForce RTX 4070/4080/4090 et 5070/5080/5090 ainsi que certaines Radeon RX récentes comme candidates puissantes. Sur ces cartes, il essaie Haute d'abord, puis descend si la mesure réelle l'exige. Sur un adaptateur dont le nom est masqué, il part d'Économie et peut monter jusqu'à Haute après mesure. Un seul pic isolé ne disqualifie plus le palier : la médiane des trois images doit rester à 28 ms ou moins. En cas de test incomplet ou de rendu réellement lent, Auto conserve un profil modeste et continue à s'adapter pendant l'utilisation.

La sortie Auto peut atteindre 2 millions de pixels en Moyenne et 3 millions en Haute, contre 921 600 pour Économie et les paliers faibles. Le profil Haute retrouve son DPR 1,25 et vise 60 images/s lorsque l'achèvement mesuré reste sous 14 ms ; il revient à une cadence cible de 30 quand le rendu est plus lourd. Économie reste à 30 images/s et à 921 600 pixels. Les options manuelles gardent leur comportement.

Une régression automatisée utilise un nom « RTX 4080 » simulé avec le GPU Metal de ce Mac : l'ancien code rendait `medium`, le nouveau affiche `Auto · Haute` et dépasse le plafond de pixels d'Économie. Le même essai avec un nom d'adaptateur masqué atteint Haute par mesure. Un délai GPU synthétique de 120 ms conserve Économie sur WebGL2 et WebGPU. Ces scénarios vérifient les décisions du navigateur ; ils ne remplacent pas une mesure sur la GeForce 4080 réelle.

## Comportement livré

- Auto commence sa mesure avec le palier le plus adapté aux indices matériels. Le mode Économie utilise 0,25 / 48 pas / DPR 1 et au maximum 921 600 pixels de sortie. Sur un écran 16:9 de 1280 px de large ou plus, le trou noir est calculé en 320 × 180, puis agrandi. L'interface HTML garde sa résolution native.
- Avant de révéler la scène, Auto mesure le rendu complet : une image de chauffe puis trois mesures par palier, en attendant réellement le GPU sans bloquer le thread principal. Les candidats peuvent atteindre Haute ; les indices matériels déterminent leur ordre, et la mesure décide du palier retenu. Le rendu logiciel reste en Économie avec adaptation active.
- Promotion si médiane ≤ 28 ms. Essai limité à 3,5 s entre images, avec attente GPU limitée à 2 s par image. Une compilation ou un appel navigateur synchrone ne peut pas être interrompu par cette limite. Une mesure interrompue ou invalide conserve un réglage prudent. Aucun résultat matériel n'est envoyé ni conservé dans le stockage local.
- Économie vise au maximum 30 images/s ; Auto vise 30 ou 60 selon son coût mesuré, avec une seule image en cours de calcul. Auto diminue rapidement sous 24 images/s, immédiatement sous 12, et peut descendre jusqu'à une échelle de 0,10. La baisse de résolution précède la réduction des pas, dont le minimum reste 48. Les remontées restent progressives si le GPU retrouve de la marge.
- Les choix manuels et les liens `quality=...` restent prioritaires. Le passage manuel vers Auto lance la mesure si elle n'a pas encore eu lieu. Les profils existants gardent leurs échelles et pas ; le nouveau profil est `quality=economy`.
- Aucun rendu lorsque l'onglet est masqué. En pause, arrêt des soumissions après 256 échantillons ; une modification de caméra, d'exposition, de réglage ou un export réveille le rendu.
- Quatre passes de flou anamorphique sont omises quand l'effet est désactivé, dans WebGL2 et WebGPU. Bloom, couleurs, lentille gravitationnelle et modèles physiques sont conservés. Le contournement du premier contexte Metal reste limité aux plateformes Mac.

Économie accepte une image plus douce et moins détaillée que Moyenne. Les ordinateurs sans WebGL2/WebGPU fonctionnel restent soumis aux exigences du moteur existant. Le mode ne garantit pas 30 images/s sur tout matériel, notamment dans les scènes Kerr proches ou à spin élevé.

## Recherche et choix

- [MDN — WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) : réduire le backbuffer, établir un budget mémoire par pixel, éviter les appels bloquants. Application : plafonds de pixels et de DPR, absence de `gl.finish()` / lecture de pixels dans la calibration en production.
- [MDN — fenceSync](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/fenceSync) et [clientWaitSync](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/clientWaitSync) : synchronisation GPU. Application : fence WebGL2 interrogée avec un timeout nul et une attente asynchrone entre interrogations.
- [MDN — GPUQueue.onSubmittedWorkDone](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/onSubmittedWorkDone) : attente d'achèvement WebGPU, également utilisée pour limiter le travail en vol.
- [MDN — Page Visibility](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) : suspension du travail graphique lorsque la page est cachée, réinitialisation des fenêtres de mesure au retour.
- [web.dev — Towards an animation smoothness metric](https://web.dev/articles/smoothness) : les intervalles `requestAnimationFrame` ne sont pas un chronomètre GPU. La calibration mesure l'achèvement, puis l'adaptation observe la cadence effectivement soumise ; la cadence volontaire de 30 images/s n'est pas interprétée comme une surcharge.

Les mesures de démarrage incluent le coût CPU, les soumissions et l'attente du GPU. Elles ne sont pas des timestamps GPU purs. La réduction de fréquence et la suspension évitent du travail ; aucune économie électrique en watts n'a été mesurée. Les substitutions approximatives de la physique, le passage en demi-précision et la désactivation automatique du bloom n'ont pas été retenus.

## Validation

- `npm run check` et `npm test` : contrôles de source, physique, trajectoires, accumulation et politiques de qualité.
- `test-quality-controls-app.js` : valeurs affichées, profils manuels, passage Perso/Auto, calibration ; WebGL2 logiciel, puis WebGPU Metal.
- `test-economy-app.js` : WebGL2 et WebGPU Metal, téléphone 390 × 844 à DPR 3, achèvement GPU artificiellement retardé de 120 ms, sélection Économie avant lecture puis baisse sous 0,20. Cadences constatées : environ 29,9 et 28,6 images/s. Passage à un écran 3840 × 2160 : sortie 1280 × 720, scène 320 × 180. Pause convergée, réveil après exposition et suspension/reprise de visibilité vérifiés. Ce délai synthétique ne simule pas tout le comportement d'un vrai téléphone ancien.
- `benchmark-economy.js` : comparaison au commit `ba163ea90a5aafbae32d4cc1ac595e19e78cdf2e`. À Moyenne, 640 × 360, huit échantillons, vues Schwarzschild et Kerr lointaines : **RMSE 0 et écart maximal 0**, dans les deux moteurs. Cela vérifie la suppression des passes inutiles à qualité identique, pas l'égalité d'Économie avec Moyenne.

Mesures sur Apple M4 / Metal, Chromium 153, headless, 1280 × 720, DPR 1, médiane de 11 images après chauffe. Temps d'achèvement brut par image, cadence volontaire désactivée dans le harnais :

| Vue | Moteur | Moyenne | Économie | Rapport |
|---|---|---:|---:|---:|
| Schwarzschild loin | WebGL2 | 2,7 ms | 1,4 ms | 1,9× |
| Kerr loin | WebGL2 | 14,1 ms | 2,7 ms | 5,2× |
| Schwarzschild loin | WebGPU | 1,8 ms | 1,5 ms | 1,2× |
| Kerr loin | WebGPU | 10,4 ms | 2,6 ms | 4,0× |

Une série courte sur un Mac puissant ne garantit pas ces rapports ailleurs. À qualité identique, les temps avant/après sont bruités (dont une hausse pour Kerr WebGL2) : aucun gain universel n'est revendiqué pour la seule suppression des passes. Rapport complet : [benchmark.json](benchmark.json).

Reproduction via Portly sur Mac :

```sh
job_id="$(portly temp 'GPU_ARGS=--use-angle=metal npm run test:economy' --path /Volumes/Dev/Code/Interstellar --timeout 15m)"
portly wait "$job_id"
job_id="$(portly temp 'GPU_ARGS=--use-angle=metal REPORT=artifacts/economy-benchmark.json npm run benchmark:economy' --path /Volumes/Dev/Code/Interstellar --timeout 20m)"
portly wait "$job_id"
```
