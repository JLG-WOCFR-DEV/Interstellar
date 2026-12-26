# Exécution par IA et économie de tokens

Cette méthode optimise le coût pour obtenir un changement accepté. Elle ne
cherche pas à produire le moins de texte au prix d'une mauvaise validation.
La création de cette roadmap ne lance aucun des lots applicatifs.

## 1. Interpréter les budgets

`k` signifie mille tokens. Les fourchettes du [socle](SOCLE.md#lots-du-socle) sont
des **enveloppes de planification**, établies à partir du périmètre et de
l'incertitude ; elles ne viennent pas d'un benchmark de consommation IA.
Elles incluent une reprise courte, les lectures ciblées, l'implémentation,
une itération normale de correction et le compte rendu.

La consommation réelle dépend du modèle, des appels, du contexte retransmis,
du cache et du raisonnement. Enregistrer les compteurs fournis par l'outil quand
ils existent ; sinon indiquer « non mesuré ». Ne pas convertir des mots ou des
lignes en une consommation prétendument exacte. Les fourchettes ne constituent
ni un plafond automatique, ni une promesse de coût monétaire.

Séparer dans les comptes rendus : tokens connus, temps de calcul CPU/GPU,
attente matérielle et travail humain. Ne pas confondre un test lent avec une
tâche demandant beaucoup de raisonnement. Réserver 25–40 % au-delà du budget
nominal global pour les inconnues scientifiques ; réestimer après M2 et K0.
Cette réserve n'est pas une autorisation à explorer indéfiniment.

| Effort | Forme du travail | Mode de raisonnement conseillé | Stratégie |
| --- | --- | --- | --- |
| S | État, documentation, diagnostic matériel borné | Courant | Sources précises, un petit changement, vérification locale |
| M | Deux composants et leurs tests | Courant, puis approfondi sur une décision | Isoler le contrat WebGPU avant de modifier le rendu |
| L | Invariants, convergence ou pipeline multipasse | Approfondi sur conception et revue | Oracle d'abord ; développement ensuite en sous-étapes |
| XL | Recherche algorithmique ou nouvelle architecture | Approfondi, essais limités | Note de faisabilité avant tout portage de production |

Choisir selon la difficulté, pas selon la longueur du fichier. Aucune marque,
version de modèle ou grille tarifaire n'est nécessaire pour appliquer ce plan.
Le budget porte sur l'ensemble du lot, y compris les sessions de reprise.

## 2. Ordre de lecture

1. `git status --short --branch` et dernier commit : identifier le travail réel.
2. Lire l'index de la roadmap et sa ligne de reprise, environ une page utile.
3. Lire `CONTEXTE.md` une fois si la session ne connaît pas le projet.
4. Lire la seule fiche du lot actif et le résultat de ses dépendances directes.
5. Rechercher les symboles listés dans la fiche ; lire leurs blocs et appelants.
6. Charger d'autres fichiers seulement si une hypothèse précise le demande.

À éviter : afficher tout `index.html`, relire les shaders embarqués après les
sources, charger `stars.js`, les catalogues stellaires ou tous les rapports
JSON, reconsulter l'historique entier à chaque reprise. Les chemins et symboles
résistent mieux aux changements que des plages de lignes mémorisées.

## 3. Taille d'une session

Viser un contrat, une famille de fichiers et un résultat vérifiable. Un lot L
peut prendre plusieurs sessions ; son identifiant reste le même et chaque
session documente le sous-résultat atteint.

Exemple de découpage de R2 :

- R2.a : référence thermique CPU et quelques valeurs de contrôle ;
- R2.b : implémentation WGSL et tests ciblés ;
- R2.c : génération embarquée et contrôles de rendu ;
- R2.d : images et conclusion avec le modèle choisi.

Ne pas clore R2 à R2.a. Ne pas lancer K2, R2 et C1 dans la même session.
Une expérience et son résultat négatif documenté peuvent terminer une tâche
de faisabilité ; ils ne terminent pas une fonctionnalité promise.

## 4. Boucle de développement

1. Écrire en cinq lignes le défaut, le cas qui le montre et l'amélioration visée.
2. Vérifier le cas actuel avec le test le moins coûteux qui le reproduit.
3. Faire une modification correspondant à une seule hypothèse.
4. Exécuter le test ciblé ; ne lire que le résultat et les erreurs pertinentes.
5. Vérifier le chemin direct et le cache WebGPU lorsque l’algorithme est stabilisé ;
   la V1 figée ne reçoit aucune évolution.
6. Exécuter `embed` et les vérifications imposées par les fichiers modifiés.
7. Comparer l'image si le résultat change visuellement ; sauvegarder l'état.
8. Mettre à jour le statut, les preuves et la prochaine action, puis commit.

Un diagnostic de shader ne commence pas par un benchmark complet. Une retouche
de documentation ne déclenche pas les tests GPU. Un changement de pipeline ne
se contente pas de `node --check`.

## 5. Matrice de validation minimale

Les commandes suivantes existent ; les filtres de vues et le harnais unifié
de M1/M2 sont livrés. Les commandes exactes sont détaillées plus bas.

| Changement | Boucle courte | Avant de clore le lot |
| --- | --- | --- |
| Documentation uniquement | Liens locaux, IDs et cohérence des budgets | `git diff --check` ; pas de rendu GPU |
| Flux/thermique CPU | `node tools/test-disk-profile.js` | `npm test`, puis tests GPU si shaders modifiés |
| Transfert disque WGSL | `node tools/test-gpu-disk.js` | `embed`, `check`, images ciblées, `npm test` |
| Trajectoires | `node tools/test-physics.js` et un cas GPU si filtre disponible | `npm test`, `npm run test:gpu`, stats, images ; benchmark si coût modifié |
| Tables Schwarzschild | `node tools/test-schwarzschild-table.js` | `test:gpu`, `test:table`, vues équatoriales, comparaison numérique |
| Caméra/état/URL | `node tools/test-temporal.js`, navigateur ciblé | `check`, `lint`, navigateur WebGPU, restauration d'état |
| Pipeline/post-traitement | Compilation et vue déterministe, `test:cache` | Images WebGPU, `test:cache`, resize, accumulation ; benchmark ciblé |
| Livraison | Tests utiles déjà acquis au même code | Batterie finale une seule fois ; manifeste des résultats |

`npm run check` inclut déjà le lint du JavaScript embarqué et le contrôle
d’identité de chaque source WGSL avec sa constante embarquée. La compilation
des shaders se vérifie dans les tests GPU. `npm run lint` sert à la boucle rapide ;
le répéter après `check` ne constitue pas une preuve indépendante.
Un contrôle « skip » faute d'outil doit rester marqué comme tel.

## 6. Commandes disponibles

WebGPU est la seule API maintenue et la valeur par défaut des harnais.
`API=webgl2` est refusé ; `BASELINE` exécute aussi les anciens commits en WebGPU.
Les tests s’exécutent sans fenêtre (headless). Le GPU réel (WebGL ANGLE/Vulkan
et WebGPU `nvidia / pascal`, `isFallbackAdapter: false`) passe par le
`chromium-headless-shell` de Playwright, binaire par défaut quand
`CHROMIUM_PATH` n’est pas défini (`npx playwright install chromium-headless-shell`
pour la version de Playwright du projet). Ne pas pointer `CHROMIUM_PATH` vers
`/usr/bin/chromium` : Chromium 158 sans fenêtre fait planter son processus GPU
avec Vulkan ; les harnais passent alors à `--use-angle=gl-egl` (WebGL matériel,
WebGPU sur SwiftShader). `HEADFUL=1` uniquement si l’utilisateur demande
explicitement à voir la fenêtre. Configuration :

```bash
export NODE_PATH=/home/legoussejerome/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules
unset CHROMIUM_PATH GPU_ARGS HEADFUL   # chromium-headless-shell + ANGLE/Vulkan par défaut
export API=webgpu
```

Les harnais utilisent ANGLE/Vulkan par défaut avec le headless shell. Vérifier
l’adaptateur dans le rapport (`nvidia / pascal`, pas SwiftShader).
Lancer un seul test GPU à la fois. `npm run verify` exécute `npm test`,
`npm run check` et `npm run lint`. `npm run verify:gpu` exécute
séquentiellement `test:gpu`, `test:cache`, `test:render`, `test:v1-render`,
`test:repeat`, `test:bloom`, `test:browser` et `test:table`.
Le hook local est facultatif. `npm run hooks` configure `core.hooksPath`
sur `tools/hooks` pour exécuter `verify` avant un push.
Si le bac à sable empêche Chromium/GPU de démarrer, noter la limite et laisser
le relecteur exécuter les tests matériels.

Alternative au `NODE_PATH` propre à cette machine : installer les dépendances
de développement locales avec `npm ci` lorsqu'un `package-lock.json` est
disponible, puis omettre `NODE_PATH`. Playwright est épinglé dans `package.json`.
Cette copie ne contient pas encore de lockfile : sa génération initiale
(`npm install --package-lock-only`) exige un environnement autorisant
l'installation ; `npm ci` seul ne peut pas le créer. Q1 n'installe rien.
`CHROMIUM_PATH` et `GPU_ARGS` restent nécessaires pour utiliser le Chromium
et le GPU locaux sans téléchargement de navigateur.

Boucle shaders et référence :

```bash
npm run embed
npm test
npm run check
npm run lint
node tools/test-startup.js
API=webgpu npm run test:gpu
API=webgpu npm run test:cache
```

Rendu et mesures :

```bash
WIDTH=640 HEIGHT=360 npm run test:browser
API=webgpu REPORT=/tmp/gargantua-table.json npm run test:table
API=webgpu REPORT=/tmp/gargantua-stats.json npm run test:stats
API=webgpu BASELINE=24d1e5b REPORT=/tmp/gargantua-before.json npm run benchmark
API=webgpu REPORT=/tmp/gargantua-after.json npm run benchmark
```

M1/M2 sont livrés : `test:stats` et `test:table` utilisent WebGPU ;
`VIEW`, `QUALITY`, `STEPS`, `BASELINE` sont validés. Voir le
[protocole de validation](../validation/README.md) pour les options et les
preuves conservées. Ne pas dépendre de `/tmp` pour une reprise distante.

## 7. Réduire la sortie des outils

- Regrouper les lectures indépendantes ; garder mutations, mesures GPU et
  décisions dépendantes séquentielles.
- Afficher un résumé JSON de 10–30 champs utiles par expérience, pas chaque pixel.
- Première erreur : message et cas minimaux. Log complet dans un fichier local.
- Captures : une planche ou quelques vues nommées ; toutes les images seulement
  pour la validation de livraison.
- Benchmark : un seul processus à la fois. Conserver médiane, p95, conditions
  et dispersion entre exécutions, sans coller toutes les durées dans le contexte.
- Recherche scientifique : commencer par les références ciblées de CONTEXTE,
  noter équation/conventions, puis ne rouvrir qu'en cas d'ambiguïté nouvelle.
- Dépendance externe : version épinglée et petite documentation utile ; éviter
  de charger le monorepo ou son export documentaire intégral.

## 8. Arrêter une piste au bon moment

Définir le résultat utile avant l'expérience. Après deux essais qui n'améliorent
ni compréhension ni résultat, revenir au cas minimal et à l'oracle. Après trois
variantes infructueuses sur la même hypothèse, écrire une décision de poursuite,
de découpage ou d'abandon ; ne pas continuer à modifier les tolérances au hasard.

À environ 70 % de l'enveloppe, vérifier ce qu'il reste à prouver. À la borne
haute, conserver le travail utile et réestimer explicitement la suite. Un test
rouge ou une propriété non vérifiée ne devient jamais vert par contrainte de
budget. Si le seul obstacle est l'absence de GPU matériel, enregistrer l'obstacle
et avancer les lots indépendants au lieu de relancer le même environnement.

L'usage de plusieurs agents n'est pas le mode par défaut de cette roadmap.
Il requiert une demande explicite ou une instruction applicable. S'il est
retenu plus tard : scopes disjoints, contrats partagés courts, aucun test GPU
concurrent et coût des relectures/revues inclus dans le budget total.

## 9. Statuts et preuves

La table de ROADMAP est la source du statut courant. Les fiches décrivent le
travail et les critères ; elles ne recopient pas des statuts évolutifs partout.

- **À faire** : périmètre écrit, aucune implémentation validée.
- **Prêt** : dépendances closes, cas et données disponibles.
- **En cours** : travail local ; indiquer fichiers et prochain test.
- **Bloqué matériel** : preuve manquante et environnement requis explicités.
- **Validé** : critères passants et résultats attachés au commit testé.
- **Livré** : validé, commité et poussé sur la branche annoncée.
- **Différé / non retenu** : décision justifiée ; ne pas compter comme fonctionnalité livrée.

Preuve minimale par lot : commit testé ; commande ; environnement/API/adaptateur ;
résultat résumé ; fichiers de rapport ; limites. Les seuils conservés proviennent
des tests actuels. Les objectifs nouveaux marqués « cible » sont à calibrer avant
implémentation avec une référence, puis à geler pour éviter de suivre le résultat.

## 10. Passation courte et prompt réutilisable

Mettre à jour cette fiche de reprise dans ROADMAP, sans réécrire tout l'historique :

```text
Lot / sous-étape :
Branche / commit de départ / commit testé :
État local : propre ou fichiers modifiés
Décision retenue et hypothèse éliminée :
Dernier test : commande + résultat
Preuve / rapport : chemin
Prochaine action unique :
Blocage réel ou limite :
Tokens : mesurés avec source, ou non mesurés
```

Prompt pour une prochaine session :

```text
Reprends Gargantua sur la branche indiquée dans ROADMAP.md.
Exécute uniquement le lot <ID>, jusqu'à ses critères d'acceptation.
Lis l'index, la passation courte et la section <ID> du fichier indiqué.
Utilise CONTEXTE.md si les conventions ne sont pas déjà connues.
Commence par l'état Git et le dernier échec documenté.
Préserve WebGPU/WGSL, son API renderer.*, et la distribution autonome avec legacy/ figé.
Suis la matrice de tests d'EXECUTION-IA.md ; évite les relectures globales.
À la fin, indique preuves, limites, coût connu et prochaine action.
Mets à jour le statut puis commit/push dans le périmètre autorisé.
```

Ne pas annoncer « app finie » à la clôture d'un seul lot. Appliquer les jalons
et conditions de livraison de l'index.
