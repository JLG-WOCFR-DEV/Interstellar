# Mesures reproductibles et environnement

Rôle : éviter d'optimiser une scène différente ou de confondre une erreur
physique, un artefact d'image et une limitation de la machine. Budgets,
dépendances et statut : [index](../../ROADMAP.md). Méthode : [exécution IA](EXECUTION-IA.md).

## M0

**Figer la référence et le format des preuves.**

Entrée : `24d1e5b`, rapports historiques et scripts déjà disponibles.
Lire `HANDOFF_GROK.md`, `package.json` et les objets `views` des harnais.

Travail :

1. Créer un petit manifeste versionné : SHA, navigateur, OS, GPU, API,
   résolution CSS/interne, DPR, qualité, pas effectifs, style et options.
2. Définir un dossier de résultats retenus, par exemple `docs/validation/`
   (à créer), et exclure les captures/logs volumineux du dépôt par défaut.
3. Distinguer résultat conservé, mesure à refaire et test non exécuté.
4. Vérifier une fois que la référence se relance ; ne pas reconstituer les
   anciens fichiers `/tmp` absents ni appeler cela une nouvelle preuve.
5. Lister les seuils existants sans les modifier.

Acceptation : une autre session peut reproduire les conditions avec le SHA et
les commandes ; toute valeur de performance est reliée à un environnement.
Livrable : manifeste compact et décision sur l'archivage des images.
Risque/arrêt : environnement absent → noter le manque ; pas de réparation
système sans rapport avec le projet. Aucun changement de rendu dans ce lot.

## M1

**Unifier les scènes de test et rendre le temps explicite.**

Lire `views` dans les quatre harnais, `frame`, `diskTime`, `expoAdapt`,
`HALTON`, `effSteps`, `viewUrl` et les appels `renderer.draw`.

Travail :

1. Extraire un catalogue de fixtures partagé par les outils seulement.
2. Décrire séparément caméra, observateur, disque, exposition, post-traitement,
   dimensions et nombre exact d'échantillons.
3. Piloter les images de comparaison avec une horloge et des pas effectifs
   fixes : `_steps=130` ne suffit pas si `frame` ajoute des pas à l'arrêt.
4. Fixer le temps du grain final ou le désactiver dans le harnais ; figer aussi
   la progression de la caméra et l'adaptation d'exposition.
5. Ajouter des sélecteurs explicites de vue, API, qualité et référence, avec
   rejet des noms inconnus. Documenter les nouvelles options après livraison.
6. Garder le comportement interactif normal hors du harnais.

Acceptation : deux captures consécutives du même état ont une différence
quantifiée compatible avec le backend ; temps, jitter et exposition identiques.
Modifier une fixture modifie les outils concernés sans quatre copies divergentes.
Tests : deux scènes fixes, une animée pilotée, puis contrôle de l'app ordinaire.
Découpage : catalogue → capture déterministe → sélecteurs. Aucun benchmark global
avant que le contrôle de répétabilité passe.

## M2

**Mesurer le coût et les erreurs dans le bon espace.**

Lire `summarize` dans `trace-stats.js`, `benchmark.js`, `compare-table-image.js`
et les stats des `TraceResult`. Outils existants à étendre, pas de second
framework de test complet.

Travail :

1. Porter les statistiques d'émission à WebGPU avec les mêmes fixtures.
2. Ajouter aux cas diagnostiques rayon final, invariant, transmission résiduelle,
   contribution du disque et nombre de passages ; éviter un readback par pixel
   dans la boucle interactive.
3. Classer les erreurs d'image : radiance linéaire avant exposition, disque,
   ciel, bord critique et résultat affiché après tonemapping.
4. Séparer durée JS, achèvement de frame et intervalle des frames présentées.
   Ajouter les timestamps GPU seulement si les capacités sont disponibles.
5. Déclarer explicitement « non disponible » pour un compteur manquant ; jamais
   zéro milliseconde ou zéro rayon non résolu par défaut.
6. Produire un résumé court et garder les données complètes hors du contexte IA.

Acceptation : le même état donne des distributions comparables entre harnais ;
les statuts totalisent les pixels valides ; un cas forcé à budget insuffisant
apparaît comme non résolu ; un cas invalide est séparé. Mesure matérielle et
logicielle sont étiquetées. La mesure synchrone n'est pas renommée FPS.

Protocole performance proposé : chauffe hors mesure, au moins trois séries
séquentielles avant/après, médiane/p95 et dispersion inter-séries. Les seuils de
gain de K5 ne sont interprétables que si la dispersion est inférieure au gain.
Rejouer des séries uniquement si bruit ou modification nouvelle le justifie.

## M3

**Valider WebGPU sur matériel et déterminer le repli.**

Livré : [preuve](../validation/M3.md). Adaptateur `apple` / `metal-3`,
`isFallbackAdapter: false`, Apple M4. SwiftShader n'est pas substitué.

Lire `createGPURenderer`, le démarrage de `index.html`, `browser-check.js` et
les informations d'adaptateur effectivement exposées.

Travail :

1. Faire un inventaire court du navigateur, backend et adaptateur ; conserver
   des valeurs inconnues lorsque le navigateur masque l'information.
2. Essayer un environnement matériel identifié ; documenter les options
   réellement employées, pas une collection de flags copiée d'autres projets.
3. Exécuter suites GPU, six vues, spin haut, resize et tour cinématique.
4. Tester à résolution interne modérée puis à une résolution utilisateur.
5. Conserver le support WebGL2 comme solution livrable si le matériel WebGPU
   n'est pas disponible ; distinguer cette absence d'un défaut d'application.

Acceptation : rapport avec identité matérielle crédible et résultats réels,
ou blocage explicite. SwiftShader et lavapipe ne ferment pas la case matériel.
`isFallbackAdapter` est une information utile, pas une preuve suffisante qu'un
backend Vulkan fonctionne sur un GPU physique. Consulter le contrat actuel de
[GPUAdapterInfo](https://gpuweb.github.io/types/interfaces/GPUAdapterInfo.html).

Budget d'arrêt : une exploration bornée de l'environnement ; ensuite noter la
machine nécessaire et poursuivre les lots indépendants. Ne pas migrer vers
vgpu ni changer de pilote uniquement pour éviter ce statut. X0 a mesuré
Node/Dawn puis abandonné vgpu ; le test navigateur reste l’autorité.

## Scènes de référence à partager

| Famille | Variation principale | Propriété recherchée |
| --- | --- | --- |
| Schwarzschild loin/proche | distance et inclinaison | Tables, disque direct et images secondaires |
| Kerr spin nul | mêmes paramètres physiques que Schwarzschild | Limite sphérique sans artifices divergents |
| Kerr intermédiaire | `a★=0.6`, loin/proche | Régression quotidienne, coût raisonnable |
| Kerr haut spin | `a★=0.998`, proche/incliné | Budget épuisé, ISCO, émission près de l'horizon |
| Équatoriale/quasi équatoriale | hauteur nulle puis petite perturbation | Dalle, parallélisme, continuité de rendu |
| Critique | cas limites déjà dans les tests | Classification et direction du ciel |
| Observateur mobile | fixe puis vitesse non nulle | Normalisation de fréquence et aberration |
| Animation | même trajectoire à temps imposés | Réinitialisation d'historique et stabilité temporelle |

Ne pas multiplier toutes les dimensions en produit cartésien. Garder un petit
ensemble sentinelle par défaut ; étendre autour des régions qui échouent.
