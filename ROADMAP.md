# Interstellar — roadmap IA / effort

Objectif : améliorer Schwarzschild et Kerr sur la stabilité, la fidélité physique,
les performances et la compréhension des images. Exécution à partir du commit
`aa244c7`, le 5 septembre 2026. Les deux chemins WebGL2 / WebGPU restent couverts.

L'effort IA est relatif : S = correction localisée ; M = plusieurs composants
et tests ; L = algorithme et validation numérique ; XL = nouveau chemin de rendu.
Ce ne sont ni des heures promises, ni des gains de FPS annoncés.

| Ordre | Lot | Impact | Effort IA | Dépendances | État |
| --- | --- | --- | --- | --- | --- |
| 1 | Accumulation temporelle, mouvement, portabilité des shaders | Image stable, comportement GPU défini | M | — | Terminé |
| 2 | Repères d'observateur, lancement des photons, référence numérique | Cohérence physique et limite Kerr → Schwarzschild | L | 1 | Terminé |
| 3 | Intégration adaptative Kerr, convergence, rayons inachevés | Précision contrôlée et budget utile | L | 2 | En validation |
| 4 | Tables de trajectoires Schwarzschild, intégrateur de référence conservé | Accélération propre à la symétrie sphérique | XL | 2 | À faire |
| 5 | Styles Cinéma / Physique, émission du disque et couleurs | Effets physiques distinguables des choix esthétiques | L | 2–4 | À faire |
| 6 | Comparaison contrôlée, repères pédagogiques, benchmarks et documentation | Résultats vérifiables et compréhensibles | M | 1–5 | À faire |

## Critères d'acceptation

### 1 — Stabilité et portabilité

- [x] Poids temporels testés sur une séquence dont la moyenne est connue.
- [x] Historique remis à zéro quand la caméra change ; durée d'historique bornée
  pour le disque animé ; accumulation progressive quand le temps est figé.
- [x] Échantillonnage décalé actif lorsque la caméra est stable.
- [x] Réglages qui changent la radiance invalident l'historique.
- [x] Aucun `smoothstep` avec bornes inversées ; contrôle anti-régression.
- [x] Compilation et rendu effectif dans les deux API (Chromium, 5 septembre 2026).

### 2 — Caméra et référence physique

- [x] Rayon initial nul dans la métrique, y compris près du trou noir et hors axe.
- [x] Direction locale convertie en quantité de mouvement canonique ; énergie et
  moment cinétique utilisés par le disque issus du même photon.
- [x] Mouvement de l'observateur et décalage de fréquence cohérents.
- [x] Tests numériques indépendants : rayon critique Schwarzschild,
  conservation des invariants, limite Kerr à rotation nulle et convergence.

### 3 — Kerr adaptatif

- [x] Pas acceptés / rejetés suivant une estimation d'erreur, avec limites explicites.
- [x] Précision qui couvre aussi les trajectoires rétrogrades et inclinées.
- [x] Distinguer capture, échappement, absorption et budget épuisé.
- [x] Aucun rayon inachevé présenté comme une direction céleste résolue.
- [ ] Mesures du coût et de l'erreur sur vues lointaines, rapprochées et spins élevés.

### 4 — Schwarzschild précalculé

- [ ] Tables générées de façon reproductible et chargées par les deux API.
- [ ] Déviation et intersections disque calculées par consultation des tables.
- [ ] Chemin numérique de référence sélectionnable pour comparaison.
- [ ] Erreur contrôlée près de la courbe critique et aux frontières des tables.
- [ ] Mesure comparative sur la même machine et les mêmes vues.

### 5 — Cinéma / Physique

- [ ] Styles sélectionnables, persistés et présents dans les liens partageables.
- [ ] En Physique : aucun anneau émissif ni amplification d'image secondaire ajoutés.
- [ ] Profil de disque mince relativiste dépendant du spin, température et
  décalage spectral cohérents ; limites du transfert radiatif explicites.
- [ ] En Cinéma : esthétique chaude et effets optiques disponibles.

### 6 — Comparaison, pédagogie, livraison

- [ ] Comparaison de vues complètes avec même cadrage, exposition et instant.
- [ ] Test visuel et numérique Kerr a★ = 0 / Schwarzschild, hors artifices cinéma.
- [ ] Repères activables distinguant horizon, région des photons et ISCO.
- [ ] Rapport reproductible des performances et des limites observées.
- [ ] README à jour, roadmap cochée uniquement sur preuves, vérifications finales.

## Références de travail

- [Bruneton, rendu temps réel Schwarzschild](https://ebruneton.github.io/black_hole_shader/)
- [James et al., DNGR et Interstellar](https://arxiv.org/html/1502.03808v2)
- [Page et Thorne, disque mince relativiste](https://ui.adsabs.harvard.edu/abs/1974ApJ...191..499P/abstract)
- [AART, tracé analytique Kerr](https://arxiv.org/abs/2211.07469)
- [GLSL ES 3.0](https://registry.khronos.org/OpenGL/specs/es/3.0/GLSL_ES_Specification_3.00.pdf)

## Journal de validation

- Départ : `npm run check` et `npm run lint` passent. Ces contrôles existants
  n'établissent pas la justesse physique des trajectoires.
- Audit initial : l'historique est pondéré à 6 % après stabilisation ; le lancement
  Kerr ne satisfait pas généralement H = 0 avant le premier pas ; le budget Kerr
  est fixé à 380 pas à courte distance. Aucun gain de performance mesuré à ce stade.
- Livraison intermédiaire : `npm test`, `npm run check` et `npm run lint` passent ;
  les chemins WebGL2 et WebGPU rendent Schwarzschild et Kerr dans Chromium sans
  erreur console. Kerr a maintenant un lancement nul dans la métrique, un flot
  Cash–Karp adaptatif borné à 640 tentatives et un marquage interne des statuts.
- Mesure à compléter : comparer FPS et erreur d'image sur la même machine pour
  les presets, les vues proches et les spins élevés avant d'attaquer les tables
  Schwarzschild précalculées.
