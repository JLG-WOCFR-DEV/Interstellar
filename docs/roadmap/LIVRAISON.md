# Robustesse, finition et livraison

Ces tâches préparent une version dont le périmètre et les limites sont
compréhensibles. Elles ne rendent pas automatiquement P4/P5 terminés.
Budgets et dépendances : [index](../../ROADMAP.md).

## S0

Validé V1 : [preuve](../validation/V1.md), erreurs, pertes GPU, reprise et ressources.
Revalidé sur la comparaison C1 : [preuve](../validation/S0.md).

**Gérer proprement initialisation, perte de contexte et ressources.**

Lire démarrage de `index.html`, `createGL2Renderer`, `createGPURenderer`,
`device.lost`, événements WebGL et allocations/destroy des cibles.

1. Cartographier les états : chargement, prêt, indisponible, perdu, restauration.
2. Vérifier l'absence d'adaptateur, échec de compilation, format HDR indisponible
   et textures non créées ; afficher une action utile au lieu d'une image figée.
3. Définir un repli WebGPU → WebGL2 qui respecte les contraintes du canvas ;
   rechargement contrôlé ou nouveau canvas si nécessaire, avec état conservé.
4. Arrêter les soumissions et libérer les ressources lors de la destruction.
5. Contrôler que resize, changement de ciel, comparaison et relance ne créent
   pas de croissance continue de textures, buffers ou écouteurs.
6. Empêcher les boucles de reconnexion et les messages répétés à chaque frame.

Acceptation : scénarios de panne reproductibles dans un navigateur isolé,
message/action cohérents, état restaurable et aucune soumission sur un device
perdu. Un mock peut vérifier les appels ; il ne suffit pas pour certifier le
comportement réel du navigateur.
Tests : perte de contexte WebGL simulée, device détruit dans le harnais WebGPU,
initialisation refusée et séquence de resize. Ne pas modifier le poste global
ou installer de pilote pour satisfaire un test d'application.

## S1

Validé pour le parcours contemplatif V1 : [preuve](../validation/V1.md).
Revalidé sur la comparaison C1/C2 : [preuve](../validation/S1.md).

**Vérifier les contrôles, petits écrans et accessibilité utile.**

Lire HTML/CSS, `wireMenu`, raccourcis et handlers pointeur/clavier.

1. Parcourir options au clavier : focus visible, labels associés, fermeture,
   restauration du focus et absence de raccourci capturé dans un champ actif.
2. Tester souris/tactile : glisser, pinch/zoom, relâchement hors canvas,
   annulation du geste et retour du tour cinématique au contrôle manuel.
3. Adapter le menu et la comparaison aux petits écrans sans cacher les contrôles.
4. Respecter une préférence de mouvement réduit ou proposer une pause visible ;
   ne pas lancer un mouvement imposé que l'utilisateur ne peut pas arrêter.
5. Vérifier reset, persistance et messages ; distinguer style, format et caméra.
6. Relire les unités et libellés, notamment les limites du mode Physique.

Acceptation : parcours essentiel utilisable au clavier et au tactile,
aucun débordement bloquant aux formats retenus, contraste/focus lisibles.
Couvrir desktop paysage, téléphone portrait et DPR élevé dans le harnais ;
une émulation ne constitue pas une validation matérielle mobile.
Ne pas refondre toutes les options : corriger les obstacles observés.

## S2

J1 livré : [notes V1](../../RELEASE_V1.md), [preuve](../validation/V1.md).
J3 livré : [notes J3](../../RELEASE_J3.md), [preuve](../validation/S2.md).
Distribution autonome ; pas de déploiement externe ni de tag dans ce lot.

**Préparer, vérifier et publier la version correspondant au jalon choisi.**

Dépendances : tous les lots exigés par le jalon, plus S0/S1. Le socle complet
exige les lots M/K/R/C ; le jalon contemplatif utilise le sous-ensemble de l'index.

1. Vérifier les branches et commits réellement présents ; intégrer vers `main`
   selon le périmètre autorisé, sans force push ni suppression de travail local.
2. Sortir du label `v51-dev` seulement lorsque les critères du jalon sont acquis.
3. Préparer des notes de version brèves : comportement livré, conditions testées,
   limites, paramètres partagés et compatibilité des liens.
4. Vérifier la distribution depuis un dossier propre : HTML, étoiles, tables
   générées, absence de dépendance au cache local ou au dépôt de développement.
5. Exécuter la matrice finale pertinente une fois sur le code candidat.
6. Conserver le manifeste des résultats, les captures retenues et le moyen de
   revenir au commit précédent. Commit/push puis vérifier le SHA distant.
7. Tag, release ou déploiement uniquement dans le périmètre effectivement
   demandé ; une roadmap ne constitue pas à elle seule un ordre de publication.

Acceptation : arbre propre, sources et shaders embarqués identiques, preuves
liées au candidat, liens partagés testés, aucun contrôle requis présenté comme
passant s'il a été ignoré. WebGPU matériel absent peut rester une limitation
d'une version WebGL2 stable ; il ne permet pas l'étiquette « WebGPU certifié ».

Terminer par une liste courte des limites connues. Aucun besoin de développer
les expériences X1/X2 pour publier la version contemplative ou pédagogique.
