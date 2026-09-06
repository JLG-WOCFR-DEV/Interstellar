# P4 : disque, couleur et transfert

But : donner au style Physique un contrat vérifiable et conserver une image
Cinéma agréable. Cette étape ne crée pas une simulation du plasma.
Budgets/dépendances : [index](../../ROADMAP.md).

## R0

**Fixer le contrat radiométrique avant d'écrire un nouveau shader.**

Livré : [contrat, unités et neuf cas scalaires](../physics/RADIOMETRY.md),
[preuve R0](../validation/R0.md). R1 porte maintenant la dalle grise dans les shaders ;
R2 a porté le modèle spectral ; R3 la quadrature texturée.

Lire `diskAt`, `ntFlux`, `bbColor`, calcul de `g`, `launchPhoton` et les tests
CPU du disque. Consulter les sections ciblées de DNGR indiquées dans CONTEXTE.

Décisions à consigner :

1. Grandeur émise : intensité spectrale d'un émetteur thermique idéalisé,
   intensité intégrée, ou approximation RGB explicitement définie.
2. Normalisation du flux : relative au profil de référence ; ne pas inventer
   une température absolue sans masse et taux d'accrétion définis.
3. Signification de `g=ν_obs/ν_em`, avec énergie de l'observateur et du gaz,
   y compris pour une caméra mobile. Tester la normalisation au lancement.
4. Relation entre flux, température et opacité : ne pas utiliser le même
   facteur de température à plusieurs endroits sans justification.
5. Séparation entre calcul linéaire, exposition et effets photographiques.
6. Domaine de validité : disque mince idéalisé, épaisseur de rendu, rayons
   accessibles et plage de température/fréquence supportée.

Acceptation : note courte d'équations, unités, hypothèses et 6–10 cas scalaires.
Les cas fixent notamment l'identité à `g=1`, le décalage sans mouvement et
l'observateur mobile. Aucune modification du style Cinéma dans ce lot.

Point à empêcher : pour un modèle thermique, décaler la température peut déjà
porter le changement d'intensité spectrale. Ne pas appliquer ensuite un facteur
de beaming supplémentaire sans dérivation. La loi spectrale et son intégrale
bolométrique sont distinctes ; dériver et tester la convention retenue.

## R1

**Rendre comparables les transferts Schwarzschild et Kerr sans rotation.**

Livré dans `826664e` : [preuve R1](../validation/R1.md), 299 cas GPU/API,
matériau local identique à spin nul et images comparées sans bloom. La palette
et ses multiplicateurs sont conservés ensemble jusqu’au remplacement R2.

Lire `hitPlane`, `hitKerrDisk`, `tableApplyHit`, `diskNoise`, `diskAt` et
les branches `cinemaLook`. Le profil Page–Thorne est déjà livré.

1. Lister les différences actuelles : demi-épaisseur, facteurs d'opacité,
   atténuation près de la caméra, lissage du bruit, température et couleurs.
2. En style Physique, choisir des paramètres de disque communs et indépendants
   de la distance caméra, ou documenter toute exception physiquement motivée.
3. Isoler les choix artistiques dans Cinéma sans recopier toute la fonction.
4. Supprimer uniquement les bornages physiques incompatibles avec R0 ; garder
   des protections numériques documentées contre non-finis et divisions nulles.
5. Contrôler les branches tables/numérique et les observateurs mobiles.

Acceptation : à `a★=0`, densité et émission locales coïncident aux mêmes points ;
les intersections planes partagent leur convention. Images Physique comparées
avec tolérance attribuable aux trajectoires/quadratures, pas aux paramètres de
disque. Les tests uniformes actuels restent verts.

Tests : valeurs locales CPU/GPU, dalle et frontières, quelques images sans
bloom ni exposition variable, puis régression Cinéma. Retour arrière : préserver
les réglages Cinéma et les liens ; ne pas masquer un écart avec l'exposition.

## R2

**Remplacer la palette Physique par une approximation thermique contrôlée.**

Livré : référence CPU `tools/thermal-color.js`, polynôme degré 7 retenu pour
les shaders, [preuve](../validation/R2.md). Une table 64 passait les seuils
mais régressait la dalle WebGPU. Cinéma est inchangé.

Lire `bbColor` et les branches Physique de `diskAt`. À créer si retenu : une
petite référence spectrale CPU et son générateur de données, sans dépendance
runtime externe obligatoire.

1. Construire une référence CPU à partir du contrat R0 ; les fonctions de
   sensibilité/colorimétrie éventuelles doivent avoir une provenance documentée.
2. Comparer une table 1D déterministe et une approximation analytique courte
   sur la plage de température utile. Limiter l'étude à ces deux stratégies.
3. Évaluer erreur de luminance, couleur et comportement hors domaine ; définir
   les seuils avant de choisir la variante. La normalisation RGB ne doit pas
   effacer l'asymétrie d'intensité que l'on veut représenter.
4. Implémenter la variante retenue en GLSL/WGSL ; si table, mesurer mémoire,
   initialisation et autonomie des fichiers distribués.
5. Vérifier l'absence de double application de `g`, la continuité des valeurs
   et l'absence de NaN/Inf sur les spins et observateurs supportés.
6. Conserver la palette Cinéma ; les options physiques ne doivent pas faire
   passer une convention de visualisation pour une température mesurée.

Acceptation : référence indépendante, erreur quantifiée et domaine écrit.
Cibles initiales : erreur de luminance ≤2 % sur le domaine utile ; erreur
colorimétrique perceptuelle faible si une métrique correctement implémentée est
disponible. Sinon publier une erreur RGB définie, sans inventer un ΔE.
Tests de variation de fréquence et d'intensité issus de R0, avec cas `g=1`.

Découpage conseillé : oracle → approximation → GLSL → WGSL → images.
Arrêt : ne pas ajouter spectrométrie interactive, matériaux MHD ou nouvelles
mesures astrophysiques absolues dans ce lot.

## R3

**Démontrer la convergence du disque texturé.**

Livré : [preuve](../validation/R3.md). `hitPlane` subdivise les cordes > 0,08 Rs
(pas 0,05, 0,015 aux bords, max 64) ; les tables réutilisent cette dalle.
Cinéma Kerr est inchangé.

Lire les trois fonctions d'intersection disque et leurs appelants. Utiliser
les fixtures M1 et les readbacks linéaires M2, sans nouvelle pipeline de tests.

1. Sur un trajet fixé, séparer l'erreur de quadrature du disque de celle du
   trajet lui-même ; subdiviser les segments sans modifier le photon initial.
2. Sur le rendu complet, comparer plusieurs précisions et une référence plus
   fine dont la convergence est elle-même vérifiée.
3. Échantillonner dalle entière, entrée partielle, quasi-équateur, bord interne,
   bord externe et plusieurs intersections ; temps du bruit figé.
4. Mesurer transmission, radiance du disque et erreur par région avant
   tonemapping. Garder séparée la bande critique et publier sa largeur.
5. Si nécessaire, corriger le point d'évaluation ou subdiviser près des gradients
   de densité/température ; l'intégrateur loin du disque reste inchangé.
6. Comparer les impacts par table à la même dalle et aux mêmes champs d'émission.

Acceptation : diminution de l'erreur avec raffinement et seuils fixés avant
correction ; pas de double comptage, bandes de pas ou énergie ajoutée par des
segments nuls. Cible à calibrer : erreur L1 relative du disque ≤2 % entre les
deux niveaux les plus fins hors bande critique ; bande critique publiée à part,
aucun pixel retiré silencieusement. Cas noirs et faibles flux utilisent aussi
un seuil absolu pour éviter une division par zéro.

Une image plus semblable après tonemapping ne suffit pas : l'écrêtage peut
masquer une grande erreur énergétique. Si le GPU ne converge pas faute de
budget Kerr, fournir les cas à K1/K3 ; ne pas diminuer leur contribution.

## R4

**Améliorer exposition, lisibilité et stabilité des effets.**

Validé pour la V1 SDR : [preuve](../validation/V1.md). La plage d’exposition
livrée en R1 est complétée par l’adaptation désactivable, la pause, la correction
du bloom en portrait et les comparaisons multi-résolutions. Revalider les images
après R2/R3 ; la qualification HDR étendue reste X3.

Lire `frame`/`expoAdapt`, `createGL2Renderer`, `createGPURenderer` et les shaders
bright/blur/final. Les passes de flou utilisent actuellement des échelles
numériques fixes : vérifier leur dépendance à la résolution, sans conclure
avant les comparaisons.

1. Établir 4–6 vues Cinéma à conserver et quelques vues Physique extrêmes.
2. Mesurer la proportion de pixels saturés du disque et les détails perdus,
   à côté de la radiance brute. Une baisse globale de lumière n'est pas une
   amélioration si elle efface l'asymétrie relativiste.
3. Séparer exposition manuelle de l'adaptation éventuelle ; en comparaison
   quantitative, permettre une exposition commune figée.
4. Calibrer bloom/anamorphique selon les dimensions réelles des textures,
   sans allocations ou compilations supplémentaires par frame.
5. Contrôler le grain, les reflets et l'aberration : les tests doivent pouvoir
   les figer et le style Physique doit expliciter leur rôle photographique.
6. Garder une transition temporelle douce lors d'un zoom ou changement de style.

Acceptation : détails du disque plus lisibles sur les vues ciblées, exposition
commune testable, effets stables entre deux résolutions et pas de saut à
l'arrêt de caméra. Cibles visuelles définies à partir des captures M0, jamais
« plus joli » comme unique critère. Comparaison écran à exposition documentée.

Pour la livraison contemplative, ce lot peut préserver le modèle radiatif
actuel ; s'il précède R2, refaire sa validation ciblée après R2/R3, sans reprendre
le chantier artistique entier. HDR/PQ étendu reste dans X3.

## R5

**Clore P4 avec un modèle clairement décrit.**

Livré : [modèle versionné](../physics/P4.md). WebGPU matériel reste M3.
Pas une simulation astrophysique complète.

Entrées : R0–R4 et conclusions Kerr pertinentes.

1. Rassembler équations retenues, paramètres de normalisation, opacité,
   épaisseur, domaine de couleur et limites des trajectoires.
2. Exécuter références CPU, GPU deux API, cas spin nul, haut spin,
   caméra mobile et convergence texturée.
3. Inspecter les captures Physique/Cinéma et leur comportement temporel.
4. Réviser l'aide et README : effets calculés, approximations, choix artistiques.
5. Faire apparaître les éventuelles restrictions matérielles dans les preuves,
   sans prétendre qu'un test logiciel couvre un pilote physique.

Acceptation : les cases P4 ne sont cochées que pour leurs critères précis ;
les écarts restants ont un domaine et une ampleur documentés. Pas de mention
« simulation astrophysique complète ». Le changement spectral possède ses
propres tests et ne repose pas sur le seul seuil des 127 cas déjà livrés.

Livrable : modèle de rendu versionné, preuves résumées et série de captures
nommées. Le nombre de nouveaux tests doit venir des propriétés à vérifier,
jamais d'un objectif arbitraire de couverture ou de quantité.
