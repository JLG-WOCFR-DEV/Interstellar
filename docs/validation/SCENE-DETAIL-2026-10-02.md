# Ciel et matière du disque — 2 octobre 2026

Base de comparaison : `04422dc`, travail local. Cette passe affine le rendu
contemplatif après la comparaison avec `jeantimex/black-hole`.

## Changements

- Catalogue existant de 41 411 étoiles exploité jusqu'à la magnitude 8,1 ;
  profils stellaires positionnés au sous-pixel et normalisés en flux angulaire.
- Voie lactée procédurale avec halo, nuages, poussière et bulbe. Correction du
  signe de la transformation galactique et traitement périodique de la longitude.
  Le centre J2000 et le pôle sont vérifiés à partir des conventions
  [Astropy](https://docs.astropy.org/en/stable/api/astropy.coordinates.Galactic.html).
- Ciel de secours déterministe ; mipmaps finis, interpolation polaire bornée.
- Matériau Cinéma advecté par rotation différentielle, avec variations
  d'émission aussi bien que d'opacité et filtrage des détails à petite échelle.
  L'accent émissif artificiel au bord interne et l'intensité générale sont réduits.
- Profil Page–Thorne, émission thermique et transfert Physique conservés.
  Les structures du ciel et du disque Cinéma restent des choix de rendu.

Les shaders sont modifiés dans `shaders/` puis réintégrés avec `npm run embed`.
La page conserve son fonctionnement autonome et son pipeline existant.

## Preuves

| Contrôle | Résultat |
| --- | --- |
| `check`, `lint`, `npm test` | Passants |
| `test:sky` | Orientation, couture de longitude, étoiles faibles, mipmaps et répétabilité passants |
| GPU disque WebGL2 / WebGPU | 337 cas par API ; 96 cas de matériaux ; erreur absolue maximale 1,20e-5 |
| Nouveau matériau Cinéma | Animation, couture azimutale et limite spin nul passantes ; écart relatif entre API au plus 1,54e-7 |
| Captures WebGL2 | Schwarzschild et Kerr 1280×720, portrait 390×844, haut spin proche, vue Physique |
| Image figée portrait | RMSE 0, écart maximal 0 |
| Physique Schwarzschild, ciel coupé | Image avant/après identique : RMSE 0, écart maximal 0 |
| `API=webgl2 SAMPLES=12 npm run test:render` | Exposition, conservation du réglage, liens, récupération des hautes lumières et limite spin nul passants |
| Prévisualisation WebGPU | Vue Schwarzschild Cinéma affichée dans le navigateur intégré |

Captures et comparaison : `artifacts/scene-detail/preview.html`. Données de
capture : `artifacts/scene-detail/report.json`. Reproduction :

```bash
node tools/scene-detail-proof.js
npm run test:sky
node tools/test-gpu-disk.js
API=webgl2 SAMPLES=12 npm run test:render
```

L'ancienne assertion d'image Cinéma inchangée de `test:render` devient une
comparaison explicite `CINEMA_BASELINE=<commit>` : une modification artistique
invalide sa référence historique d'exposition. La comparaison avant/après de
cette passe contrôle séparément le maintien du disque Physique.

## Limites de la preuve

Chromium automatisé utilise SwiftShader. Son rendu WebGPU complet échoue dès
la référence inchangée avec « A valid external Instance reference no longer
exists », même avec un navigateur séparé par API. Les matériaux GPU passent
sur les deux API et la prévisualisation WebGPU fonctionne dans le navigateur
intégré ; une comparaison chiffrée de toutes les images WebGPU reste ouverte.

Les temps de capture SwiftShader augmentent sur les vues Cinéma : environ
223→264 ms pour Schwarzschild et 750→886 ms pour Kerr en paysage. Ces mesures
ponctuelles incluent la synchronisation et la relecture ; elles ne constituent
pas un benchmark GPU matériel. Le coût matériel et le téléphone réel restent
à mesurer.

Détecteur Impeccable exécuté une fois : deux avertissements sur des éléments
préexistants hors de cette retouche (hiérarchie des titres, barres d'animation
du bouton Pause). La page d'interface n'a pas été restylée pour les supprimer.

## Empreintes du rendu vérifié

```text
index.html               de357d8c8c0b5b9b8447ddca5a4bdb33cc0a35394c922d652fd256b6ad757751
shaders/glsl/scene.glsl   7895117955c67a257f56dcf931fa1dc4595592d04a6aed66bf961d1cf54c0e81
shaders/wgsl/scene.wgsl   c515f7ee12380ae25a447fbd453b66d097d00252ca600eba49c5d75a3a9ee811
```
