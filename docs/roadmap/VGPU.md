# vgpu : intérêt pour Gargantua et essai optionnel

Évaluation documentaire effectuée le 5 septembre 2026. Aucune dépendance
installée et aucun moteur migré. Dépôt étudié :
[`vercel-labs/vgpu`, commit `993d6db`](https://github.com/vercel-labs/vgpu/tree/993d6db71aa8261705fd18a90fa2ab2ba99f0c51),
branche par défaut `canary` lors de l'examen. Cette révision de développement
ne prouve pas la disponibilité de chaque API dans le package npm publié.

## Avis pour ce projet

**Intérêt réel pour les outils et la maintenance WGSL ; migration du moteur
non prioritaire.** La trajectoire de Kerr et la quadrature du disque restent
les mêmes calculs tant que les shaders ne changent pas. Il n'existe pas ici de
mesure démontrant que l'adoption de vgpu accélérerait ce calcul.

Le README décrit les imports WGSL typés, la réflexion des bindings, les passes
explicites et l'exécution navigateur/Node. C'est pertinent pour réduire les
erreurs de plomberie WebGPU, mais notre application possède déjà ses cibles,
uniforms et caches. Il faut mesurer le coût de conversion et le bénéfice réel.
Source : [README épinglé](https://github.com/vercel-labs/vgpu/blob/993d6db71aa8261705fd18a90fa2ab2ba99f0c51/README.md).

## Ce que les sources permettent de conclure

| Capacité | Application possible | Limite pour Gargantua |
| --- | --- | --- |
| Imports/reflection WGSL typés | Éviter les erreurs de layout et de binding | Ne couvre pas la parité GLSL/WGSL ; adaptation/build à étudier |
| `vgpu/node`, backend Dawn | Exécuter des shaders et lire des résultats sans lancer Chromium | Backend/pilote différent du navigateur ; GPU matériel non garanti |
| `vgpu/mock` | Tester commandes, ressources et durée de vie sans GPU | Ne valide ni radiance ni géodésiques ; garder les tests GPU réels |
| Passes et cibles explicites | Simplifier une partie du pipeline WebGPU | L'app dispose déjà d'un pipeline ; portage à amortir |
| Documentation CLI | Recherche locale ciblée, utile aux sessions IA | Épingler la version et lire seulement la page utile |
| Recettes de performance | Inspiration pour préchauffe, mesures et ressources | Plusieurs recettes concernent des scènes à nombreux objets, pas notre passe plein écran |

La séparation mock/rendu est explicitée par le
[README de l'adaptateur mock](https://github.com/vercel-labs/vgpu/blob/993d6db71aa8261705fd18a90fa2ab2ba99f0c51/packages/adapter-mock/README.md).
L'[adaptateur Node](https://github.com/vercel-labs/vgpu/blob/993d6db71aa8261705fd18a90fa2ab2ba99f0c51/packages/adapter-node/src/create-node-adapter.docs.md)
dépend de Dawn et du système graphique ; il documente aussi le cas d'un backend
Vulkan CPU. Node ne donne donc pas accès magiquement à la GTX 1070.

Les conseils de
[performance](https://github.com/vercel-labs/vgpu/blob/993d6db71aa8261705fd18a90fa2ab2ba99f0c51/docs/topics/performance-playbook.docs.md)
peuvent être examinés après M2 : appliquer seulement ceux dont la mesure montre
qu'ils visent un coût réel. Ni instancing ni culling d'objets ne remplacent une
amélioration de l'intégration géodésique dans une passe plein écran.

## X0

**Essai borné livré le 8 septembre 2026 : abandonner vgpu.**
Preuve : [X0.md](../validation/X0.md), [x0.json](../validation/x0.json).

Package mesuré : `vgpu@0.4.0` (npm latest). La révision étudiée `993d6db`
décrivait déjà Node/Dawn et le mock ; l’écart utile est que le prebuild Dawn
de vgpu cible **Linux arm64** seulement. Sur ce Mac, le device matériel vient
du paquet `webgpu@0.4.0`, pas du prebuild vgpu. `vgpu/node` n’est alors qu’un
amorçage autour de `GPUDevice`.

Cinq cas de production (`ntFlux`, dalle parallèle, traversée) passent les
seuils disque sur Dawn, sur `gpu.gpu` vgpu, et dans Chromium, sans mock.
Le gain de temps est le lancement du navigateur (~2,3 s → ~0,09 s à froid
pour cinq cas) ; à chaud les dispatches sont comparables. L’API `compute()`
n’a pas remplacé le readback existant. Playwright reste nécessaire pour
WebGL2 et la page. Aucune dépendance vgpu dans `index.html`.

Décision : ne pas retenir vgpu, ne pas ajouter Dawn Node aux tests par défaut,
ne pas migrer le moteur.

Travail prévu (conservé comme protocole exécuté) :

1. Fixer la version publiée installable et ses versions liées, comparer sa
   documentation à la révision étudiée et consigner les écarts éventuels.
2. Créer un répertoire d'expérience de développement avec manifest/lockfile
   propres, sans modifier les fichiers distribués de l'app.
3. Exécuter un cas scalaire `ntFlux` puis un cas de dalle avec le **même code
   WGSL de production**, sans recopier les équations dans un autre langage.
4. Ajouter 3–5 cas comprenant spin nul, haut spin et rayon parallèle.
5. Identifier l'adaptateur obtenu et vérifier les readbacks contre les oracles
   indépendants actuels ; les fixtures mock ne peuvent pas servir à cette preuve.
6. Comparer avec le harnais Playwright existant : lancement froid, exécution
   chaude, stabilité, temps de diagnostic, code de test et dépendances.
7. Comparer aussi l'usage direct de Dawn déjà sous-jacent si la surcouche apporte
   peu au test. Ne pas multiplier les intégrations concurrentes.
8. Rédiger une décision courte : garder pour tests, différer, ou abandonner.

Critères pour retenir l'outil :

- Résultats conformes aux seuils existants sur les cas portés.
- Gain concret de maintenance ou de délai de test ; cible indicative ≥25 %
  de réduction de la durée totale du scénario répété, **ou** suppression
  démontrée d'une source d'erreurs avec coût d'entretien inférieur.
- Installation reproductible sur l'environnement retenu, dépendances natives
  comprises ; aucune prétention à la compatibilité universelle.
- Aucune dépendance vgpu imposée à l'utilisateur de la page autonome.
- Tests navigateur et WebGL2 conservés ; le test Node est complémentaire.

Arrêt : au maximum deux tentatives d'adaptation/environnement dans l'enveloppe.
Si la charge se déplace vers la maintenance des binaires ou du build, conserver
la note de résultat et revenir à l'outillage existant. Ne pas migrer toute
l'application pour justifier un prototype coûteux.

## Migration du moteur : décision ultérieure, pas incluse dans X0

Un port complet devrait reprendre scene/accum/bright/blur/final, allocation des
cibles, uniforms, perte de device, HDR, capture et deux vues. Il devrait préserver
WebGL2 et la page autonome ou faire explicitement évoluer ce contrat.
L'effort est d'une autre taille que le prototype ; aucune économie nette de
tokens ou de FPS n'est démontrée avant ce comparatif.

Conditions pour rouvrir cette piste : X0 concluant, maintenance WebGPU devenue
un coût dominant, package/API stabilisés pour l'usage retenu et plan de build
compatible avec la distribution. Préparer alors un devis séparé fondé sur une
passe réellement portée, sans mélanger migration et correction de la physique.
