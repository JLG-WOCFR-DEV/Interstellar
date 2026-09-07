# C0 — contrat d'une paire de vues

Décision du 6 septembre 2026. Ce n'est **pas** encore deux images complètes :
`compare=1` reste aujourd'hui deux moitiés d'un même frustum (`kerrOn` selon
`vUv.x`). C1 changera le rendu ; ce fichier fige l'état commun et la
sémantique. Aucun framework UI ni moteur physique supplémentaire.

Équations du disque : [P4.md](P4.md). Preuve : [C0.md](../validation/C0.md).
Objet machine : `tools/compare-contract.js`.

## État commun d'une frame

Calculé **une fois** dans `frame`, avant tout `draw` de panneau. Les deux vues
lisent la même copie ; on ne recalcule pas la caméra entre Schwarzschild et
Kerr.

| Champ | Source | Partagé |
| --- | --- | --- |
| Pose `camPos`, `camRot` | orbite / libre / cinématique / snapshot géodésique | oui |
| Instant `t`, `diskTime`, pause | horloge applicative | oui |
| FOV vertical `settings.fov`, focale | Options | oui |
| Exposition `settings.expo` | Options ; adaptation **gelée** en comparaison | oui |
| Style, bloom, étoiles, jets, bundles, HDR, lensing, Doppler, FX | Options | oui |
| Qualité `_steps`, `_q`, DPR, jitter, `sampleCount` | presets / auto | oui |
| Métrique et `a★` | gauche Sch `a★=0` ; droite Kerr `settings.spin` | non |

`expoEff = settings.expo` dès que `compare` est vrai (déjà le cas : pas
d'`expoAdapt`). Un preset, y compris Gargantua (`I`), **n'écrit pas**
`settings.expo`.

## Même caméra

Espace de pose : cartésien Kerr–Schild, spin `+Y`, disque `y=0`. Les deux
panneaux reçoivent le **même** `camPos` / `camRot`. Ce n'est pas « le même
événement » dans deux espaces-temps ; à `a★=0` les plongements coïncident.

Modes par défaut : orbite, libre, tour cinématique — verrouillage strict.

Géodésique : **hors verrouillage strict**. En comparaison, l'orbite est
**référencée à Kerr** (`settings.spin`). Le panneau Schwarzschild affiche le
même snapshot cartésien de cette pose, sans intégrer une seconde géodésique
Sch. L'UI (C1) l'annonce. Hors comparaison, la géodésique suit
`settings.metric` comme aujourd'hui.

## Cadre et FOV

Le FOV des Options est l'angle **vertical de chaque image complète**, identique
aux deux panneaux. L'aspect suit la tuile, pas le canvas entier.

- Paysage et largeur CSS ≥ 720 px : côte à côte, chaque tuile `(W/2)×H`.
- Portrait ou largeur < 720 px : **empilées**, chaque tuile `W×(H/2)`.

Les moitiés actuelles (`vUv.x ≥ 0.5`) ne respectent pas ce contrat : chaque
côté n'a que la moitié du champ horizontal. C1 rend deux projections
complètes. Qualité : budget de pas = celui du panneau Kerr (comme
`kerrVisual()` aujourd'hui). Mode simple : pas de second rendu si `compare`
est faux.

## `compare=1`, capture, liens

| Cas | Comportement retenu |
| --- | --- |
| `?compare=1` | entre en comparaison ; pose, FOV, expo, style inchangés |
| Lien de vue (`kerr`+`yaw`) **sans** `compare` | comparaison **off** (déjà `applyUrlPhysics`) |
| B / case Options | bascule ; `resetAccum` ; n'écrit pas l'expo |
| Capture (S) | le couple affiché, sans bouger la caméra ; libellés C2 |
| Migration visuelle | un ancien lien `compare=1` garde le mode ; C1 remplace les demi-frustums par deux images complètes |

Gauche = Schwarzschild, droite (ou bas si empilé) = Kerr. Le menu métrique
reste la vue **hors** comparaison.
