# Expériences différées

Ces pistes ne sont pas nécessaires pour déclarer les jalons du socle livrés.
Leurs enveloppes couvrent une étude ou un prototype limité, pas une intégration
complète. Les coûts d'industrialisation devront être réestimés sur preuve.

## X1

**Étudier un autre chemin Kerr si les améliorations locales plafonnent.**

Déclencheur : K5 démontre une limite qui empêche l'objectif produit.
Pistes à comparer au maximum : intégration dans des variables mieux adaptées
ou méthode semi-analytique inspirée des références Kerr existantes.

1. Définir exactement le sous-domaine : ciel seul ou disque, observateur fixe
   ou mobile, haut spin et voisinage critique ; ne pas prétendre résoudre tous
   les cas avec un prototype de déviation asymptotique.
2. Consulter une référence primaire et vérifier conventions, hypothèses et
   licence avant de réutiliser du code. AART est une piste, pas une intégration acquise.
3. Produire un prototype CPU avec classifications, directions et invariants.
4. Comparer à l'oracle existant sur les cas K0 et sur les contre-exemples.
5. Estimer complexité GPU, précision simple, mémoire et capacité à conserver
   les deux API ; ne pas porter avant que le résultat CPU soit convaincant.

Acceptation de l'étude : résultat et coût mesurés, ou contre-exemple convaincant.
Décision explicite pour le port de production, avec budget séparé. Abandon si
la généralisation détruit le bénéfice ou requiert un moteur parallèle difficile
à maintenir. Une table Schwarzschild n'est jamais appliquée directement à Kerr.

## X2

**Explorer une amélioration temporelle si l'aliasing en mouvement domine.**

Déclencheur : K4 stabilisé, séquences M1 montrant encore un défaut net.

1. Commencer par un meilleur échantillonnage et une accumulation contrôlée.
2. N'étudier la reprojection qu'avec une correspondance définie entre frames ;
   la déviation relativiste et les images multiples compliquent cette relation.
3. Tester désocclusion, disque animé, changement de métrique, spin et exposition.
4. Comparer une courte séquence de référence et des mesures d'erreur temporelle,
   pas uniquement une image lissée.
5. Mesurer mémoire, coût GPU et délais de convergence après mouvement.

Acceptation : défaut ciblé réduit sans traînées ni mélange de vues, et avantage
à qualité/coût comparables. Limiter à une technique principale et une variante.
Abandon si les vecteurs de reprojection fiables coûtent plus que les rayons
économisés. L'intégration complète fait l'objet d'un lot ultérieur.

## X3

**Auditer HDR/PQ et export uniquement sur une chaîne d'affichage adaptée.**

Bloqué sur la machine M3/X0 : écran 1920×1080 @ 60 Hz, aucun HDR/PQ annoncé
par le système. La V1 SDR n'en dépend pas. Reprendre seulement avec un écran
dont la chaîne d'affichage HDR est identifiée.

Entrées : R4 et pipeline final. La présence d'une option HDR n'atteste pas la
luminance réellement affichée.

1. Identifier écran, OS, navigateur, format canvas et chemin de couleur réel.
2. Distinguer radiance linéaire, tonemapping, encodage de transfert et primaires.
3. Tester des mires simples avant les images astrophysiques et comparer SDR/HDR.
4. Vérifier les replis annoncés et la capture : un PNG ordinaire ne certifie
   pas à lui seul le résultat HDR visible à l'écran.
5. Corriger uniquement les écarts reproduits et documenter l'environnement.

Acceptation : rapport matériel et colorimétrique explicite, ou blocage matériel.
Pas de calibration inventée à partir d'une capture logicielle. L'absence d'écran
HDR ne bloque pas la version SDR du socle.

## X4

**Ajouter une CI minimale si la fréquence des changements le justifie.**

Entrées : M1/M2, suite locale stable et méthode de distribution S2.

1. Commencer par `npm test`, `npm run check` et vérification de génération.
2. Installer explicitement les outils requis ; un compilateur GLSL manquant
   ne doit pas produire une validation complète silencieuse.
3. Ajouter un petit smoke navigateur logiciel si le coût est acceptable.
4. Marquer les tests matériels non couverts, garder leurs rapports séparés.
5. Cache de dépendances déterministe, logs courts et résultats persistants.

Acceptation : un changement invalide de shader ou un défaut numérique choisi
fait réellement échouer le contrôle. Aucune grande matrice de navigateurs/GPU
émulés présentée comme certification matérielle.

Pour un projet modifié occasionnellement, rester avec les commandes locales
peut être la décision la plus économique. X0 n'est pas un prérequis de CI.
