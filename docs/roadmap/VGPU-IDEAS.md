# Adaptations des exemples vgpu — 16 octobre 2026

Objectif bloqué sur la validation de fluidité : prendre les bonnes idées de l'application vgpu pour
améliorer Gargantua, avec priorité au ciel jugé trop grossier. Les sources
étudiées sont les exemples [black-hole](https://vgpu.sh/examples/black-hole)
et [optimized-black-hole](https://vgpu.sh/examples/optimized-black-hole),
notamment `stars.wgsl`, `disk.wgsl`, le bake des géodésiques et son raffinement.
Les adaptations sont écrites pour nos deux moteurs et notre modèle Kerr.

## Lots et critères

| Lot | Idée à adapter | Preuve attendue | État |
| --- | --- | --- | --- |
| V1 | Étoiles filtrées selon leur empreinte à l'écran, avec points compacts et transition vers le ciel moyen | Catalogue conservé ; captures avant/après, stabilité 24 images contre référence 2×, parité et coût | Cinéma : catalogue entier (41 411 étoiles, V ≤ 8) en points depuis AM8.c ; Physique aussi en points depuis le second essai d'AM8.b (12 novembre : énergie de scène de la tache cuite, compensation de l'agrandissement bilinéaire ; largeur 1,18–1,19 px, sous-pixel 9,2–9,4 % sur la vue de mesure) ; `deepStars()` reste cuit en Physique ; coût sans grand effet, hausse fine non validée (WebGL2 Physique 1,048 [1,032 ; 1,065]) |
| V2 | Cisaillement du disque borné dans le temps, renouvellement continu des filaments | Continuité aux transitions et détail conservé après plusieurs minutes ; Physique inchangée | Implémenté ; continuité et inspection passantes ; coût global non validé |
| V3 | Bord externe moins régulier, fondé sur les champs déjà précalculés | Comparaison des silhouettes et coût ; pas de nouveau bruit par pas de rayon | Implémenté et inspecté ; coût global non validé |
| V4 | Réutiliser les calculs géométriques à caméra fixe | Étudier l'équivalence avec notre dalle, Kerr, jets, jitter et invalidations ; retenir seulement un gain mesuré sans image périmée | Non retenu dans cette séquence : représentation incompatible, voir étude |
| V5 | Raffinement limité aux pixels difficiles | Évaluer les bénéfices et le coût par rapport aux faisceaux existants, pendant le mouvement et au repos | Non retenu dans cette séquence : dépend du cache, voir étude |
| V6 | Confirmation et passation | Galerie, empreintes, tests et mesures ; chaque idée retenue ou rejetée avec preuve | Galerie et passation produites ; livraison globale non validée à cause de la fluidité |

La référence locale est sauvegardée dans `artifacts/vgpu-2026-10-16/before/`.
Elle inclut le premier essai de petites étoiles, encore non validé et trop
assombri. Le site publié reste une seconde référence (`797a916`). Un gain
obtenu uniquement en assombrissant le ciel ne suffit pas à clore V1.

Les techniques propres à une caméra fixe Schwarzschild ne seront pas
présentées comme directement équivalentes à notre caméra libre Kerr. Le mode
Physique, les trajectoires, liens, captures, comparaison et gestes restent
à contrôler. Les seuils de parité et de fluidité existants sont conservés.
Tous les jobs passent par Portly, séquentiellement pour les mesures GPU.

## V1 — prototype de points du catalogue

La première adaptation utilise un atlas des 5 044 étoiles de magnitude ≤ 6,
avec positions et couleurs B−V du catalogue. Les étoiles plus faibles et le
fond galactique restent texturés. L'atlas initial occupait 8 421 376 octets,
réduits ensuite à 1 417 216 octets par compactage (voir complément) ; une texture
1024 de ciel faible et ses mipmaps ajoutent environ 5,3 Mio. Les textures sont
précalculées et partagées par les images, avec destruction liée au renderer.
Il n'y a pas de rayon supplémentaire. Le coût des lectures doit être mesuré.

Le rendu de ces points est différé jusqu'à la réunion des branches de tracé
afin de calculer les dérivées dans un flux fragment uniforme. La projection
sphérique fournit l'empreinte et la matrice inverse vers les pixels. Le
rayon lumineux est borné à l'écran ; les pixels non résolus rejoignent le
ciel filtré. Cette limitation est un choix Cinéma, pas une nouvelle solution
physique pour les arcs gravitationnels. Le chemin Physique reste antérieur.

- Catalogue : couverture des 5 044 points passante, aucun point supprimé.
  Neuf cellules ont plus de huit voisins : les points propres à la cellule
  sont prioritaires ; les copies voisines les moins brillantes sont limitées.
- Compilation et navigation : six vues, deux API, caméra cinématique puis
  sortie par geste passantes (`tmp_8986591e`).
- Première galerie : `artifacts/vgpu-2026-10-16/points-proof/preview.html`.
  Parité non régressive face au candidat local précédent ; les deux écarts
  face à la version publiée ne sont pas clos par ce changement de référence.
  Le disque Physique seul reste identique, RMSE 0 sur les deux moteurs.
- `check`, `lint`, `npm test` passants (`tmp_942bcbe0`).
- Le profil compact initial, échantillonné au centre du pixel, est rejeté :
  variation d'éclat de 44 % sur huit positions d'une étoile isolée. Une
  intégration du profil sur le pixel abaisse cette variation à 8,6–9,1 %
  (signal SDR, donc après tone mapping), avec une largeur RMS inférieure à
  0,87 pixel de sortie. Test passant dans `integrated-point/report.json`.
  Les sources du premier prototype sont conservées dans `point-sampled/`.
- Le premier test complet à double taille CSS échoue : erreur temporelle
  ~3,68 contre 1,94/2,88. Rapport conservé dans `integrated-stability/`.
  La largeur optique des points est désormais définie en pixels CSS, et
  convertie vers les pixels de scène : changer la qualité ou le DPR ne doit
  pas changer arbitrairement le diamètre apparent. Le test complémentaire
  `REFERENCE_DPR=2` double la résolution du buffer en gardant le même viewport
  CSS ; il conserve les mêmes 24 images, masque, référence et seuil +5 %.
  Il mesure ainsi le même modèle optique à deux résolutions. L'ancien
  protocole et son échec restent disponibles, sans réécriture du rapport.
- Le premier coût de l'intégration (`point-costs.json`) reste rouge : WebGL
  +8,8 % de médiane pendant le geste et hausse p95 ; WebGPU respecte les
  marges relatives, mais dépasse 16,7 ms en absolu. Ce prototype n'est donc
  pas encore retenu comme une livraison validée. Les instantanés se trouvent
  dans `point-integrated/`.
- Le test à viewport constant passe ensuite sur les deux API
  (`css-stability/report.json`, job `tmp_2686df84`) : à 1024, RMSE temporelle
  1,93977 → 1,99943 (WebGL, +3,08 %) et 1,93978 → 1,99491 (WebGPU, +2,84 %) ;
  à 4096, 2,88044 → 1,99870 et 2,88053 → 1,99428, environ −31 %.
  Le seuil de non-régression +5 % est respecté ; ce n'est pas une baisse
  universelle du scintillement. Instantané `stars-css/` avant les lots disque.
- **AM8.c, 12 novembre** : l'atlas porte les 41 411 étoiles du catalogue
  (V ≤ 8) au lieu des 5 044 de V ≤ 6 et du champ `deepStars()` ; 4 034 560
  octets, capacité de cellule 25, aucune entrée coupée ; la couche faible ne
  garde que le fond diffus. Critères d'AM8.c passants, cible temporelle du lot
  en échec ([mesures](../validation/STARS-2026-11.md#am8c--étoiles-jusquà-la-magnitude-7-ou-8-12-novembre)).

## V2 / V3 — renouvellement du disque et bord externe

Le matériau Cinéma utilise deux phases de douze secondes décalées d'une
demi-période. La rotation rigide continue ; le cisaillement différentiel
reste borné à ±6 secondes. Chaque réinitialisation arrive lorsque le poids
de la phase est nul. Une correction de variance limite la perte de contraste
lors du mélange. Deux lectures de la texture remplacent l'ancienne lecture,
sans nouvelle texture ni nouveau bruit procédural dans le shader.

Le champ nuageux existant module le début de la décroissance externe de
l'opacité, sur une amplitude maximale de 0,4 Rs. Les limites du disque et le
profil Physique restent inchangés. Il s'agit d'une irrégularité du bord
visible, pas d'un déplacement de la géométrie des géodésiques.

Le premier contrôle GPU passe : 385 cas par API, dont 24 transitions de
phase aux temps 6, 12, 120 et 600 secondes. Saut relatif maximal 0,002321,
sous le seuil 0,005 ; parité locale de matériau inférieure à 0,000655.
Job `tmp_a0f3d473`. Le coefficient de vitesse de référence a ensuite été
arrondi correctement à 0,16292725 et l'expression de phase harmonisée entre
GLSL et WGSL ; les captures combinées doivent confirmer cette version.

## Compatibilité du cache géométrique (V4)

L'exemple optimisé vgpu stocke deux intersections de disque dans un bake
géométrique fixe. Notre `traceKerrSky` appelle `hitKerrDisk` sur chaque
segment accepté, avec une dalle et une quadrature adaptative ; l'opacité
animée peut arrêter le rayon. Jets, images secondaires et géométrie rasante
ne sont donc pas entièrement décrits par deux intersections. Le jitter au
repos utilise huit positions et les faisceaux jusqu'à quatre rayons : une
réutilisation brute du centre du pixel changerait également l'anticrénelage.

Une représentation adaptée serait un chantier distinct. Le transfert direct
est donc écarté dans cette séquence ; aucun gain de cache n'est revendiqué.
Le rendu figé après convergence est déjà réutilisé lorsque
l'application est en pause (`frame`, seuil 256 échantillons). Cette
fonctionnalité existante n'est pas comptée comme un nouveau gain vgpu.

## Raffinement sélectif (V5) — non retenu dans cette séquence

Le `refine.wgsl` de vgpu lit un voisinage 5×5 de deux textures géométriques,
puis lance 4×4 sous-rayons uniquement sur une frontière détectée. Le masque
inclut la bande `abs(b − 2.59807621) < 0.06`, propre à Schwarzschild. Le
résultat synthétise une couverture et une intersection manquante ; il est
réutilisé avec le bake. Ce n'est pas un filtre temporel du champ d'étoiles.

Notre scène ne produit pas ces textures d'intersection. En mouvement, le
contrat utilise déjà un rayon par pixel ; ajouter 16 sous-rayons aux pixels
critiques ne peut donc pas être présenté comme une économie de rayons dans
ce cas. Au repos, un masque pourrait remplacer une partie des faisceaux
2/4 rayons, mais exige d'abord une classification Kerr et une conservation
de la dalle et des images secondaires. Cette adaptation est différée avec
V4. Conclusion issue de l'analyse de compatibilité, pas d'un benchmark d'un
prototype inexistant. Les points analytiques V1 traitent déjà l'empreinte
des étoiles sans ajouter de rayon ni d'historique temporel.

## Confirmation combinée — avant optimisation

`combined-proof/report.json` (`tmp_eb57787d`) compare 24 captures au code
publié `797a916`, avec le seuil original `RMSE_après ≤ max(2, RMSE_avant)`.
Les six vues passent : vue signalée 2,29645 → 2,12741 ; vue habituelle
2,07743 → 1,55781 ; portrait 1,84621 → 1,41066 ; sans lentille
0,17281 → 0,17074 ; haut spin 1,63756 → 1,21614 ; contrôle Physique du disque
0,21340 → 0,21340. Ce contrôle sans ciel reste exactement identique avant/
après sur chaque API, RMSE 0. Il ne prouve pas l'identité du ciel Physique,
dont le bake compact avait été modifié dans la séquence précédente.

Inspection groupée puis confirmation terminées : points fins conservant
leur éclat, filaments moins comprimés après 98,57 secondes, bord externe
irrégulier. Galerie exacte de ces captures : `artifacts/vgpu-2026-10-16/preview.html`.
Les sources sont figées dans `combined-source/`.

`combined-costs.json` (`tmp_9cc50688`) reste rouge, sur M4 medium,
896×504 pixels de scène, 130 pas, un rayon, ciel 4096. Aperçu publié mis
en pause pour cette mesure puis rétabli. WebGL : médiane +6,93 % en vue
Film et +14,49 % pendant le geste, p95 +3,97/+1,67 ms. WebGPU respecte
les deux marges relatives, mais son p95 de geste 28,255 ms dépasse
16,7 ms (référence 28,425 ms). Charge système consignée, seuils inchangés.
La parité rouge historique est close pour ces vues ; la fluidité ne l'est pas.

## Coût : trois hypothèses testées

1. **Données de quatre rayons gardées pour un seul rayon.** Variante compilée
   avec un seul emplacement de ciel et pipeline spécialisé. Compilation M4
   et vues Cinéma/Physique passantes après correction du partage de layout
   WebGPU. Pas de gain convaincant : médiane WebGL −1,2 % en Film mais
   +1,5 % en geste ; WebGPU +0,9/+2 %. Variante retirée, sources conservées
   dans `single-ray-source/`, mesure `single-costs.json` (`tmp_b0b026c3`).
2. **Lectures de ciel dont le poids est nul.** Le ciel moyen n'est désormais
   lu que pour une empreinte non résolue ; le ciel faible seulement lorsqu'il
   contribue. `sky-fetch-equivalence.json` confirme RMSE 0/max 0 dans 14
   contrôles (deux API, 1/2/4 rayons, Physique, étoiles désactivées, comparaison
   avec jets et portrait). Diagnostic horodaté `sky-fetch-gpu.json` : médiane
   GPU WebGL environ −2,6/−4,2 %, WebGPU sans gain convaincant. Cette simple
   suppression de lectures inutiles est conservée ; elle ne valide pas à elle
   seule le contrat global de fluidité.
3. **Deux lectures pour le renouvellement du disque.** Comparaison isolée
   `stars-css/` contre `combined-source/`, donc mêmes étoiles. Diagnostic
   `disk-cost-isolation.json` : médiane GPU WebGL 20,157 → 19,814 ms en Film,
   19,260 → 18,938 ms en geste. Ces mesures ne désignent pas le disque comme
   cause dominante. Le p95 mural reste variable ; aucun gain garanti n'est
   déduit de ces seules médianes. V2/V3 sont conservés pour leur rendu.

Les mesures avec `GPU_PROFILE=1` sont explicitement diagnostiques : elles
activent les horodatages matériels et ne peuvent pas valider le contrat de
temps mural sans instrumentation. Les essais initiaux de variante n'ayant
pas activé Metal sont exclus des mesures matérielles. Tous les jobs de coût
retenus imposent `GPU_ARGS=--use-angle=metal` et vérifient un GPU matériel.

## Contrôles avant compactage de l'atlas

Job `tmp_034f6e9e` : `check`, `lint`, suite CPU complète, couverture du
catalogue, gestes réels/pause/reprise/redimensionnement sur les deux API,
385 cas de matériau par API et build passants. Les 24 transitions du disque
passent après correction du coefficient : saut relatif maximal 0,001752
(seuil 0,005) ; erreur locale de texture entre API inférieure à 5,1e−7.

Le dernier benchmark, sans horodatages, est conservé dans `final-costs.json`.
Même référence publiée, 63 paires AB/BA, pixels/pas/rayons inchangés. Aperçu
publié temporairement en pause, puis lecture rétablie. Les autres projets
ne sont pas arrêtés. Charge système moyenne à une minute entre 42,6 et 79,8 ;
cela limite l'interprétation absolue mais n'annule aucun seuil en échec.

| API / vue | Médiane avant → après | p95 avant → après | Verdict |
| --- | --- | --- | --- |
| WebGL Film | 34,605 → 32,640 ms | 45,140 → 45,475 ms | Marges relatives passantes |
| WebGL geste | 36,140 → 40,865 ms | 46,225 → 47,625 ms | +13,1 % / +1,400 ms : échec |
| WebGPU Film | 29,330 → 29,080 ms | 38,455 → 37,395 ms | Marges relatives passantes |
| WebGPU geste | 28,945 → 29,390 ms | 38,460 → 36,975 ms | Marges relatives passantes ; seuil absolu 16,7 ms en échec |

Conclusion à ce stade : V1–V3 sont des améliorations visuelles implémentées dans un
**prototype local**, pas une livraison validée. Aucun push ni déploiement
n'a été effectué dans cette séquence. L'objectif reste actif : établir le
coût attribuable aux modifications et résoudre le critère de fluidité, sans
diminuer les pixels, les pas ou les rayons. Les variantes rejetées
restent sous `artifacts/`, pas dans le moteur actif.

## Complément — atlas compact

L'atlas réservait huit emplacements pour 131 072 cellules, dont beaucoup
étaient vides. Il contient désormais un en-tête par cellule puis les seuls
points présents, sans modifier leur ordre, leurs positions ou leur profil.
La taille passe de 8 421 376 à 1 417 216 octets (−83,17 %). Les adresses
utilisent deux coordonnées entières exactement représentables en demi-float.
Le test CPU vérifie les en-têtes, les adresses, les intensités et la portée
de tous les enregistrements, en plus de la couverture du catalogue.

`packed-equivalence.json` confirme RMSE 0/max 0 sur les 14 vues et modes,
par rapport à `final-source/`. `packed-costs.json` (`tmp_a82f8547`) compare
uniquement cette représentation : médiane WebGL pendant le geste
25,940 → 23,725 ms (−8,54 %), p95 34,335 → 33,390 ms. Le p95 WebGPU
augmente de 3,020 ms dans cette mesure : ce résultat ne constitue pas une
validation globale. Le compactage est conservé pour sa réduction de mémoire
à image inchangée ; `packed-published-costs.json` mesure ensuite le candidat
complet face à la version publiée, avec les mêmes seuils.

Cette dernière mesure (`tmp_194e2afe`) reste rouge :

| API / vue | Médiane avant → après | p95 avant → après | Verdict |
| --- | --- | --- | --- |
| WebGL Film | 27,260 → 24,940 ms | 35,085 → 35,975 ms | Marges passantes |
| WebGL geste | 24,845 → 27,235 ms | 37,705 → 37,675 ms | Médiane +9,62 % : échec |
| WebGPU Film | 19,485 → 20,545 ms | 26,440 → 26,380 ms | Médiane +5,44 % : échec |
| WebGPU geste | 23,445 → 21,775 ms | 35,105 → 33,195 ms | Marges relatives passantes ; seuil absolu 16,7 ms en échec |

Le build et le test CPU du format compact passent ; les deux API ont des
images identiques au candidat déjà inspecté. La réduction de mémoire est
acquise, mais ne suffit pas à clore le coût. L'aperçu publié a été remis en
lecture après la mesure. Aucun job Gargantua ne reste en cours, hormis son
serveur Portly réutilisable sur le port 3007.

Action prévue à ce stade, effectuée dans la reprise suivante : isoler le coût du tracé et de la résolution analytique du
ciel dans la passe de scène, à partir de `packed-source/`. La spécialisation
mono-rayon n'a pas aidé ; ne pas la réintroduire. Si une séparation en passes
est étudiée, vérifier d'abord qu'elle préserve les directions à pleine
précision, les faisceaux et le filtrage, avant tout changement du moteur.

Ne pas relancer une mesure identique uniquement dans l'espoir de la voir passer.

## Reprise suivante — fiabilité du chronométrage

La reprise précédente est classée **progrès** : format compact, équivalence
d'images et mesures supplémentaires. La reprise présente commence par un
diagnostic du coût, sans modifier le rendu de production.

`sky-diagnostic/same-code.json` compare deux copies de `packed-source/`.
Malgré un code identique, la médiane WebGPU passe de 17,385 à 19,110 ms
(+9,92 %). Ce contrôle échoue au même seuil +5 % que les comparaisons A/B.
L'interprétation des +9,62 % WebGL et +5,44 % WebGPU antérieurs comme un
surcoût précisément attribuable aux changements est donc trop forte : ce
sont des mesures rouges, pas une causalité isolée.

Les ablations `sky-diagnostic-fixed/` retirent les points puis tout le ciel
uniquement dans des fixtures. Le coût médian GPU varie peu et parfois dans
le mauvais sens ; elles ne désignent pas un coût assez net pour justifier
une nouvelle architecture de rendu. Le premier essai d'ablation avait
supprimé les usages de textures sans adapter le bind group automatique
WebGPU ; il est rejeté. Les fixtures corrigées et leurs erreurs antérieures
restent séparées des sources actives.

Un mode de mesure avec deux origines/contexte dans le **même navigateur**
(`SHARED_GPU_PROCESS=1`) a ensuite été ajouté au harness, sans changer les
pixels, rayons, pas, 63 paires, huit images de chauffe ou seuils. Le
propriétaire ferme le navigateur partagé ; chaque fixture ferme son serveur.
Les contrôles A/A vérifient l'identité des empreintes applicatives.

`shared-calibration/report.json` (`tmp_483dea4d`) échoue encore dans deux
essais sur trois : WebGL essai 2, médiane 20,315 → 22,655 ms (+11,52 %), p95
27,365 → 31,070 ms (+3,705 ms) ; WebGPU essai 3, p95 22,470 → 24,830 ms
(+2,360 ms). Les relevés montrent notamment compilation/lint d'autres
projets, analyse système de médias et virtualisation concurrentes. Aucun
de ces processus étrangers n'est arrêté. Le contrôle ne prouve pas que le
prototype est sans coût ; il empêche de conclure proprement dans ces conditions.

**Blocage de mesure constaté pour la première fois dans cette reprise** :
il faut un créneau M4 plus calme, puis une calibration passante avant
l'acceptation. La question de disponibilité a été envoyée à l'utilisateur.
L'objectif reste actif, sans statut `blocked` prématuré et sans fermeture
de V1–V3. Le rendu local, les images validées et le build restent ceux de
`packed-source/`.

Commande prête, à lancer dans un job Portly borné lorsque le créneau existe :

```sh
GPU_ARGS=--use-angle=metal node tools/vgpu-validate-performance.js
```

Cet outil fige d'abord les sources actuelles, exécute jusqu'à trois contrôles
A/A (arrêt au premier échec) puis, **seulement s'ils passent tous**, compare les cinq vues au code
publié avec les seuils inchangés. `timing-control-failed` signifie qu'aucun
verdict applicatif n'a été tenté ; `acceptance-failed` conserve les critères
rouges. Ni gain de fluidité ni conformité globale ne sont revendiqués avant
un résultat complet passant.

## Confirmation sur les sources finales et précision des mesures

La reprise suivante apporte de nouvelles preuves sur le code final ; aucun
shader de production n'est modifié. `final-proof/report.json`
(`tmp_5662a7ec`) reprend les six vues et les deux API : les huit assertions
de parité et d'identité du disque Physique passent. Les douze captures
« après » sont identiques octet pour octet à celles de `combined-proof/`,
déjà inspectées. La galerie principale utilise désormais ces captures dont
les empreintes correspondent exactement aux sources actives.

`final-point/report.json` et `final-stability/report.json`
(`tmp_bfc45071`) confirment aussi les dernières sources, avec la fixture
d'étoile isolée explicitement distincte du catalogue réel :

- Profil isolé : variation SDR d'énergie de 9,11 % en WebGL et 8,77 % en
  WebGPU, sous le seuil 15 % ; largeur RMS entre 0,832 et 0,866 pixel.
- Rotation de 24 images, viewport CSS constant et référence à DPR double :
  ciel 4096, erreur temporelle WebGL 2,88044 → 1,99867 (−30,61 %) et WebGPU
  2,88053 → 1,99431 (−30,77 %).
- Ciel 1024 : 1,93977 → 1,99950 (+3,08 %) et 1,93978 → 1,99504 (+2,85 %).
  Le seuil de non-régression de 5 % passe ; aucun gain universel n'est annoncé.

Les contrôles fonctionnels, CPU, matériau, lint, check et build antérieurs
sont conservés dans `final-controls.log`. Ce journal contient ensuite le
benchmark historique en échec : il ne constitue pas un job intégralement vert.

Un relevé de disponibilité montre une charge moyenne à une minute passée
d'environ 15–25 à 9,8–10,2. Cela justifie un nouveau contrôle, sans arrêter
les travaux étrangers. La calibration de 63 paires échoue encore
(`performance-validation-1525/`, `tmp_33ef4a95`) ; l'acceptation applicative
n'est pas lancée. Le p95 reposant sur environ quatre observations de queue,
le protocole est porté à **511 paires**, soit environ vingt-six, avec les
mêmes pixels, pas, rayons et seuils. Une assertion vérifie que les fixtures
ne sont pas en pause, pour ne pas atteindre l'arrêt après convergence.

`performance-validation-511/` (`tmp_cf677d70`) s'arrête au premier contrôle :

| Contrôle identique A/A | Médiane A → A | p95 A → A | Verdict relatif |
| --- | --- | --- | --- |
| WebGL geste | 31,960 → 31,940 ms | 47,675 → 46,190 ms | Passant |
| WebGPU geste | 24,055 → 24,180 ms | 34,035 → 35,120 ms | Échec p95 : +1,085 ms, seuil +1 ms |

Les copies ont les mêmes empreintes applicatives et partagent le processus
GPU du navigateur. L'aperçu public est resté en lecture pendant ce dernier
contrôle ; les autres projets sont restés actifs. Il ne s'agit donc pas
d'une mesure isolée. Le résultat `timing-control-failed`, `acceptance: null`
reste rouge. Le seuil absolu WebGPU de 16,7 ms reste lui aussi à satisfaire
par la future acceptation ; la calibration ne le remplace pas.

**Deuxième reprise consécutive avec le même obstacle de mesure**, mais avec
progrès sur la couverture des sources finales et la précision du protocole.
La demande d'un créneau M4 calme reste sans réponse. Les travaux indépendants
sont terminés ; ne pas relancer le même benchmark tant que les conditions
n'ont pas changé. À la reprise, vérifier la disponibilité puis exécuter une
seule validation bornée avec `tools/vgpu-validate-performance.js` (511 paires,
trois contrôles A/A requis, cinq vues d'acceptation). Aucune conformité de
fluidité n'est revendiquée et aucun déploiement n'a été effectué.

## Troisième audit — blocage confirmé

La reprise précédente est classée **progrès** : confirmation des sources
finales, meilleure précision du chronométrage et mise à jour des preuves.
L'audit courant vérifie de nouveau les empreintes : les rapports
`final-proof/` et `final-stability/` correspondent aux fichiers actifs,
ainsi que le candidat de `performance-validation-511/`. Le dernier résultat
reste `timing-control-failed`, sans acceptation applicative exécutée.

Le relevé borné `tmp_3b34301d`, terminé avec succès, observe le M4 à
15:44:10 et 15:44:26 UTC : charge moyenne à une minute 67,65 puis 63,28,
avec navigateurs, rendu GPU et tests Chromium concurrents. Preuve :
`artifacts/vgpu-2026-10-16/blocked-audit-load.json`. Ce constat ne mesure pas
le coût de Gargantua ; il confirme que le créneau calme attendu n'est pas
disponible. Aucun benchmark applicatif supplémentaire n'est lancé, aucun
travail étranger n'est interrompu.

Le même obstacle est donc présent sur trois reprises consécutives et tous
les travaux indépendants sont terminés. L'objectif passe à **bloqué**, sans
être déclaré achevé. Reprise nécessaire après disponibilité du M4 : une
validation bornée via `tools/vgpu-validate-performance.js`, puis correction
éventuelle selon les mesures fiables. Le serveur local et la galerie restent
disponibles ; ni commit, ni push, ni publication dans cette séquence.

### Sources et reproduction

Instantané courant : `artifacts/vgpu-2026-10-16/packed-source/`.
`final-source/` conserve la version avant compactage.

| Fichier | SHA-256 |
| --- | --- |
| `index.html` | `b11f1b980ccc315fab24ee91de34918a072943b2e4d19d2a172d505ebbd45f28` |
| `shaders/glsl/scene.glsl` | `04686e9ce690d9974ebbe77f8be5f87a146e13831b38a887026a4422e1814ee2` |
| `shaders/wgsl/scene.wgsl` | `410e51e6e874ed040ecf91a35eace533c9ba3ab260f89ddcb7c3c6d303cc42df` |

Chaque commande ci-dessous doit être enveloppée dans un job borné Portly :

```sh
GPU_ARGS=--use-angle=metal node tools/test-vgpu-equivalence.js
GPU_ARGS=--use-angle=metal REFERENCE_DPR=2 BEFORE_DIR=artifacts/stars-2026-10-16/before OUTPUT_DIR=artifacts/vgpu-2026-10-16/final-stability node tools/starfield-stability.js
GPU_ARGS=--use-angle=metal OUTPUT_DIR=artifacts/vgpu-2026-10-16/performance-validation-recheck node tools/vgpu-validate-performance.js
node tools/vgpu-gallery.js
```

La galerie principale pointe vers les preuves des sources finales, le dernier
contrôle de chronométrage et la comparaison de coût antérieure. Les rapports de chaque
étape antérieure sont conservés, y compris les essais rouges.
