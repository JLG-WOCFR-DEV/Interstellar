# Kerr : précision, budget et fluidité

Objectif : réduire le travail inutile et les contributions manquantes à haute
rotation, avec un coût de frame mesuré. Aucun gain chiffré n'est acquis à ce
stade. Budgets et dépendances : [index](../../ROADMAP.md).

## K0

**Diagnostiquer les rayons émissifs inachevés.**

Livré : [résultats, huit cas et décision pour K1](../validation/K0.md).
La tolérance et le budget de production restent inchangés.

Entrées : M2 et `traceKerrSky`, `kerrTrial`, `kerrFlow`, `kerrDoomed`.

1. Recalculer les taux actuels sur `24d1e5b` ou sa référence successeur ; le
   taux historique de 49 % ne doit pas être réutilisé comme mesure courante.
2. Extraire un petit groupe reproductible de rayons : capture longue, orbite
   proche de la courbe critique, échappement, traversées répétées du disque.
3. Pour chaque cas : tentatives/acceptations/rejets, rayon et transmission
   finaux, erreur nulle, Q, émission restante possible, évolution du pas.
4. Classer la cause : budget, coordonnées près de l'horizon, localisation
   d'événement, rejet excessif, échantillonnage du disque ou référence invalide.
5. Comparer une précision supérieure et une référence convergente, sans
   assimiler un calcul plus long à un oracle correct.

Acceptation : chaque classe a un cas réduit et une hypothèse testable ; montrer
si les inachevés ont encore une contribution visible importante. Un diagnostic
peut conclure que le principal coût se trouve ailleurs, avec preuve.
Sortie : 5–12 fixtures utiles et une courte décision sur K1/K2/K3.
Arrêt : pas de changement global de tolérance, budget ou couleur dans ce lot.

## K1

**Améliorer localement intégration et événements.**

Livré : [politique retenue, preuves GPU et compromis](../validation/K1.md).
Le budget global reste inchangé ; les rayons restants et K3–K5 restent ouverts.

Entrées : cas K0, référence CPU et tests GPU des trajectoires.

1. Traiter d'abord les sorties et franchissements localisables sans changer
   les équations : événement au dernier pas, rayon sortant et pas très petit.
2. Mesurer les grandeurs de l'estimateur d'erreur : position et impulsion ne
   doivent pas se masquer mutuellement par leurs échelles.
3. Tester une politique de pas sur CPU avant le portage GPU ; comparer
   classification, direction et invariants sur le même domaine.
4. Préserver les références indépendantes. Éviter la projection arbitraire de
   l'impulsion sur la contrainte nulle si elle déplace la trajectoire.
5. Porter le changement retenu dans GLSL et WGSL, puis comparer le rendu émissif.

Acceptation : seuils actuels de classification/invariants/direction conservés ;
cause K0 ciblée améliorée sans augmentation des statuts invalides. Cible :
réduction mesurable des tentatives ou de l'erreur sur la classe concernée,
sans régression visible sur les sentinelles. Pas de gain global exigé à ce lot.

Découpage : événement → estimateur → politique de pas, avec un essai à la fois.
Si un changement de coordonnées ou d'intégrateur complet devient nécessaire,
produire une note et transférer l'étude vers X1 au lieu de gonfler K1.
Retour arrière : garder la stratégie précédente disponible dans le harnais
jusqu'à fermeture de K5 ; retirer les variantes mortes de la production.

## K2

**Étudier une terminaison anticipée sûre pour les rayons émissifs.**

Livré : [variante B, contre-exemples et preuves](../validation/K2.md).
Le budget global reste inchangé. Ce n'est pas une preuve Kerr générale.

Nature : faisabilité conditionnelle, pas promesse d'une accélération.
Le potentiel radial peut prouver une capture et laisser encore du disque à
observer. La dalle a une épaisseur finie et le rayon peut la retraverser.

1. Définir le domaine où une terminaison est candidate : capture démontrée,
   progression radiale pertinente, support d'émission futur exclu ou borné.
2. Examiner séparément disque, ciel, anneau Cinéma et jets : ignorer une source
   optionnelle invaliderait une preuve faite uniquement pour le disque.
3. Pour un arrêt par transmission, borner la contribution restante à partir
   d'une émission maximale documentée ; tenir compte de l'exposition affichée.
4. Garder l'intégration normale quand la preuve est ambiguë, proche d'une
   racine ou hors des hypothèses. Un compteur de tentatives n'est pas une preuve.
5. Comparer les contributions à une référence prolongée et convergente.
6. Mesurer le coût de la preuve elle-même et combien de rayons elle élimine.

Acceptation d'une implémentation : borne et domaine documentés, aucune fausse
capture sur l'oracle, erreur radiométrique sous le seuil fixé avant l'essai,
économie nette de coût sur les cas applicables. Tests émission on/off,
styles, jets on/off, quasi-équateur et haut spin dans chaque API.

Alternative acceptable pour cette étude : décision « non retenu » avec
contre-exemple et coût. Cela clôt l'étude, pas le problème des rayons inachevés.
Limiter à une famille de preuves et deux variantes ; étendre seulement avec une
nouvelle hypothèse justifiée. Ne pas entreprendre une preuve générale de Kerr.

## K3

**Définir des profils de qualité avec une erreur explicite.**

Livré : [axes, compromis haut spin et pas gelés](../validation/K3.md).
La cible « moitié des inachevés visibles à coût fixé » est **hors d'atteinte**
après K2 ; le compromis est publié. K4 reste ouvert pour l'auto en mouvement.

Lire `PRESETS`, `_steps`, `effSteps`, `stepBudget` et la boucle automatique.

1. Distinguer précision de trajectoire, budget maximal, résolution interne et
   nombre d'échantillons ; un seul curseur ne décrit pas toutes les erreurs.
2. Définir une petite grille : mouvement, stationnaire et référence de test.
   Conserver les liens et préférences existants ou les migrer explicitement.
3. Choisir les budgets à partir de K0/K1 et de la décision K2, par région utile.
4. Préserver un indicateur technique de non-résolution dans les outils ; décider
   si un message discret est nécessaire pour les configurations extrêmes.
5. Définir le comportement si la cible de qualité n'est pas atteignable :
   résolution réduite, calcul prolongé à l'arrêt ou limite documentée.

Acceptation : résultats reproductibles pour chaque profil ; aucun rayon de
statut 0 recoloré comme capture/ciel ; transition de qualité sans mélange
d'historiques incompatibles. Cible provisoire : réduire au moins de moitié les
inachevés **visuellement significatifs** du cas haut spin de référence, à coût
fixé, ou publier le compromis mesuré si la cible est hors d'atteinte.

Ce seuil est un objectif à geler après K0, pas une autorisation à absorber plus
de rayons artificiellement. Modifier la densité du disque pour masquer le
problème ne compte pas comme amélioration numérique.

## K4

**Stabiliser qualité automatique et caméra en mouvement.**

Livré : [hystérésis, inertie temporelle et limites](../validation/K4.md).
La cible 30 FPS n'est pas promise sur SwiftShader. X2 (reprojection) reste hors lot.

Lire `frame`, `setInterval` de qualité, `resetAccum`, `historyWeight`, les
entrées clavier/pointeur et `updateCinematic`.

1. Mesurer les oscillations de qualité et les ruptures de netteté pendant
   rotation, zoom, tour automatique et caméra géodésique.
2. Ajouter hystérésis et délai minimum entre changements, fondés sur une fenêtre
   de mesure stable ; séparer un démarrage lent d'une charge durable.
3. Vérifier que l'inertie et les vitesses de caméra ne dépendent pas du nombre
   de frames ; la boucle actuelle applique certaines valeurs par frame.
4. À l'arrêt, augmenter progressivement la qualité et invalider l'historique
   lorsque la radiance attendue change réellement.
5. Préserver les contrôles manuels et la sortie immédiate du tour cinématique.

Acceptation : trajectoire temporelle cohérente sur deux cadences simulées ;
pas de va-et-vient permanent entre deux niveaux sur une scène fixe ; reset
correct et aucune traînée persistante à l'arrêt. Cible : interaction ≥30 FPS
sur le profil matériel choisi lorsque celui-ci le permet, jamais promise à
SwiftShader. Limites et qualité utilisée accompagnent le résultat.

Tests : unitaires temporels utiles, parcours navigateur, courtes séquences
fixées par M1. Ne pas intégrer une reprojection temporelle complète ici (X2).

## K5

**Fermer le chantier Kerr par une preuve avant/après.**

Livré : [bilan à qualité comparable](../validation/K5.md). WebGPU matériel
reste non couvert. Les 48 inachevés Physique à haut spin restent documentés.

Entrées : décisions K1–K4, profil radiatif courant et fixtures M1.

1. Exécuter les mêmes sentinelles, résolution, émission, exposition et temps.
2. Publier coût médian/p95, rayons inachevés, erreurs de direction/radiance,
   erreur temporelle et identité de l'adaptateur.
3. Séparer les gains dus à une meilleure terminaison de ceux dus à une baisse
   de résolution ; fournir aussi une comparaison à qualité équivalente.
4. Inspecter plusieurs frames critiques, pas seulement une image statique.
5. Retirer les drapeaux expérimentaux inutilisés après la décision finale.

Acceptation : non-régressions numériques passantes et bilan sincère par vue.
Cible performance : gain médian ≥15 % à qualité comparable sur les cas lourds,
ou qualité significativement meilleure à coût comparable ; p95 sans régression
établie >10 % sur les vues ordinaires. Ces objectifs restent à calibrer après
M2 si le bruit rend cette précision impossible ; aucune promesse de gain acquis.

Si la performance ne progresse pas, conserver uniquement les corrections
justifiées par la qualité et documenter la décision. Ne pas refaire des séries
jusqu'à obtenir un chiffre favorable. WebGPU matériel non disponible reste un
manque de couverture ; le bilan WebGL2 peut être livré indépendamment.
