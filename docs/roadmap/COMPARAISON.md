# P5 : deux vues complètes et pédagogie

But : comparer ce que les métriques produisent avec des conditions observateur,
disque et affichage explicites. Budgets et dépendances : [index](../../ROADMAP.md).

## C0

**Définir le contrat d'une paire de vues.**

Livré : [contrat](../physics/COMPARE.md), `tools/compare-contract.js`.
C1 rend deux images complètes.

Entrées : `frame`, `viewUrl`, `kerrVisual`, `syncSplitUi` et `kerrOn`.

1. Décrire un état commun immutable pour une frame : pose, orientation,
   convention de repère local, instant, vitesse du disque, FOV, exposition,
   style, options et qualité. Ne pas recalculer la caméra entre les deux vues.
2. Définir ce que « même caméra » signifie entre deux métriques : coordonnées
   appariées et repères locaux documentés ; une orbite géodésique ne suit pas
   spontanément la même histoire dans les deux espaces-temps.
3. Choisir une largeur de panneau et un FOV cohérents pour voir deux images
   complètes. À défaut d'une politique mobile satisfaisante, empiler les vues.
4. Définir la sémantique de l'observateur en comparaison : caméra contrôlée
   commune par défaut ; géodésique exclue du verrouillage strict ou référencée
   à une métrique clairement annoncée.
5. Spécifier migration de `compare=1`, capture et conservation des anciens liens.

Acceptation : une description d'une page et 5 scénarios d'état, y compris spin
nul, resize, pause, restauration d'URL et caméra géodésique. Aucun framework UI
ou moteur physique supplémentaire. Un preset ne change pas l'exposition en cachette.

## C1

**Rendre deux images entières avec historiques séparés.**

Livré : [preuve](../validation/C1.md). Deux paires scene/accum, pose unique,
WebGPU à deux `sceneUB`.

Lire les renderers, leurs allocations `targets`, bind groups, uniform buffers
et passes d'accumulation.

1. Choisir deux jeux de cibles ou une composition dont chaque panneau dispose
   d'une projection complète et d'un historique propre. Ne pas garder deux
   moitiés d'un même plan image en changeant seulement la métrique au milieu.
2. Calculer l'état partagé une seule fois et envoyer les variantes métriques.
3. Allouer les buffers/uniforms par vue ou utiliser une méthode équivalente
   correcte : deux écritures successives du même buffer avant une soumission
   WebGPU peuvent faire lire le dernier état aux deux passes.
4. Réutiliser ciel/tables quand possible, mais jamais l'historique radiométrique
   d'une autre vue. Gérer des tailles impaires et les dimensions minimales.
5. Implémenter et tester une API, puis porter le contrat sur l'autre.
6. Conserver le mode simple sans surcoût de rendu de la deuxième vue.

Acceptation : avec mêmes métrique et spin, les deux panneaux donnent la même
image dans les tolérances déterministes ; avec Kerr à spin nul et modèle
Physique aligné, convergence vers Schwarzschild. Aucun échange d'historiques au
resize/changement de style. État observateur/temps identique capturé dans le test.

Livrable : comparaison complète dans les deux API, coût et mémoire rapportés.
Cible : travail proportionnel au total de pixels demandé, sans doubler
silencieusement la résolution interne. Interdire une déclaration d'accélération
fondée sur des panneaux de résolution inférieure non signalée.

## C2

**Isoler post-traitement et interaction des panneaux.**

Livré : [preuve](../validation/C2.md). Sentinelles, capture libellée,
politique métrique, DPR et 2,39:1.

Lire passes final/blur/bright, composition, gestion pointeur et capture.

1. Appliquer bloom, vignette, aberration et exposition selon le contrat C0.
2. Empêcher le flou, les reflets et le filtrage d'échantillonner l'autre panneau
   au niveau de la jointure ; tests de couleurs sentinelles très différentes.
3. Synchroniser navigation, pause et temps ; un changement de métrique local ne
   doit pas réinitialiser une vue sans politique explicite.
4. Tester paysage/portrait, DPR, redimensionnement et format 2,39:1.
5. Capturer la paire et ses libellés sans couper une image ni déplacer la caméra.

Acceptation : jointure étanche au post-traitement, cadrages cohérents,
exposition verrouillée quand demandée et contrôles utilisables sur petit écran.
Tests de séparation avec texture synthétique, puis images de disque et caméra
cinématique. Pas de design system ou refonte générale des options dans ce lot.

## C3

**Ajouter des repères horizon et ISCO sans confusion visuelle.**

Livré : [preuve](../validation/C3.md). Coupe équatoriale illustrative,
légende en Rs, option H, absente par défaut.

Lire `rHorizon`, `iscoR`, `kerrBLRjs`, caméras et composition des vues.

1. Choisir et expliquer la représentation : rayon numérique dans une légende,
   coupe géométrique illustrative ou repère projeté. Un cercle écran ne devient
   pas automatiquement la frontière visible de l'horizon.
2. Distinguer horizon, ombre apparente et bord intérieur du disque.
3. Respecter les coordonnées utilisées, notamment rayon de Boyer–Lindquist en
   Kerr et son rapport aux coordonnées de rendu.
4. Rendre les repères optionnels, lisibles par panneau et absents par défaut
   de la vue contemplative. Les exclure de la mesure de radiance physique.
5. Relier les libellés au spin réellement affiché et au système d'unités Rs.

Acceptation : valeurs spin nul/haut spin contrôlées par les fonctions CPU ;
repères et légende n'affirment pas une projection physique inexistante. Resize,
clavier et capture cohérents. Si seule une coupe illustrative est implémentée,
la nommer comme telle et garder l'overlay relativiste avancé hors périmètre.

## C4

**Expliquer la région photonique et les effets observables.**

Livré : [preuve](../validation/C4.md). Orbites prograde/rétrograde, ombre
Schwarzschild distincte de `r_ph`, encadré et trois vues associées.

Entrée : C3 et les fonctions `rPhoton`/géométrie déjà utilisées.

1. Expliquer en textes courts pourquoi le disque apparaît plusieurs fois,
   l'asymétrie Doppler, l'entraînement des référentiels et les limites du calcul.
2. Pour Schwarzschild, distinguer rayon orbital des photons et taille de
   l'ombre sur l'écran. Pour Kerr, présenter une famille d'orbites ; le rayon
   prograde équatorial actuel ne représente pas toute la région photonique.
3. Choisir une représentation pédagogique limitée : plage/valeurs caractéristiques
   ou coupe documentée ; une véritable région projetée demanderait son propre lot.
4. Associer chaque explication à un preset concret et à un repère affiché.
5. Ajouter les références ciblées et faire relire les termes scientifiques.

Acceptation : textes compréhensibles sans équations, conventions exactes,
aucune assimilation anneau peint/orbite photonique/ombre. Vérification scientifique
et visuelle, sans batterie de tests créée pour des paragraphes statiques.

## C5

**Partager des presets reproductibles et des captures utiles.**

Livré : [preuve](../validation/C5.md). Schéma `v=1`, six vues, `snap=1` vs
tour cinématique, repli presse-papiers, capture PNG nommée (SDR).

Entrée : `viewUrl`, `applyUrlPhysics`, `applyUrlCamera`, `copyViewLink`,
stockage local et capture PNG.

1. Définir un petit schéma versionné ou une politique de compatibilité explicite.
2. Sérialiser les paramètres nécessaires à l'intention du lien : métriques,
   spin, pose, style, comparaison, exposition, animation et options majeures.
3. Distinguer lien vers une expérience animée et lien vers un instant figé.
   Un même `cam=cinematic` ne garantit pas le même instant après rechargement.
4. Ajouter 4–6 presets utiles : sans rotation, spin nul comparé, Doppler,
   haut spin, vue équatoriale et tour contemplatif.
5. Valider les entrées, conserver les anciens liens, arbitrer URL/localStorage
   de manière déterministe et fournir une copie de secours si le presse-papiers
   n'est pas disponible.
6. Capture : nom explicite et options de légende/repères cohérentes ; pas de
   promesse d'export HDR fidèle via PNG standard sans le travail X3.

Acceptation : lien rouvert dans un contexte vierge restitue l'état partagé ;
temps figé et exposition stables ; valeurs invalides bornées ; anciens liens
encore utilisables. Tests round-trip des données et quelques parcours navigateur.
Ne pas ajouter gestion de comptes, galerie en ligne ou base de données.
