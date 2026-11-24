# Gargantua v2.0.0

Gargantua utilise désormais WebGPU. La première visite s’ouvre sur le preset
Interstellar avec un trou noir de Kerr (spin 0,6) et Doppler désactivé.
Les réglages enregistrés et les paramètres d’un lien partagé gardent la priorité.

## Nouveautés

- Le ciel et les tables Schwarzschild se préparent en arrière-plan et sont
  conservés dans IndexedDB. Le rendu démarre pendant leur préparation.
- En mouvement, une résolution réduite et un upscale Catmull–Rom allègent
  le tracé. La qualité Auto s’ajuste au temps GPU mesuré.
- À caméra fixe, le disque animé est ré-ombré depuis un cache géodésique.
  Schwarzschild dispose d’un format de 48 octets par pixel en basse qualité ou
  lorsque le format complet dépasserait 48 Mio. Les textures sont libérées
  après dix secondes de mouvement continu.
- Le style Cinéma ajoute un disque filamentaire aux bords adoucis, une palette
  qui va du blanc doré à l’orange et un détail mieux résolu en vue proche.
  Le ciel gagne en définition et le tour cinématique enchaîne quatre plans.
- Les options sont réparties entre Essentiel et Avancé. `H` affiche les
  mesures de rendu et `?` ouvre l’aide clavier. L’exposition initiale est −4 EV.

## Matériel testé et limites

Validation sur NVIDIA GeForce GTX 1070, Linux, Chromium 155 et WebGPU Vulkan.
Le parcours Kerr Auto à 640 × 360 sur SwiftShader atteint 17,38 i/s dans le
test F4, sous la cible de 30 i/s. La charge varie avec la vue et la résolution.
[Mesures Auto](docs/validation/F4.md) · [Validation V2](docs/validation/V2.md).

Le prototype de réutilisation du cache pendant une rotation de lacet (F8)
dépassait les seuils d’image. Le prototype d’anticrénelage sélectif en cache
(F7) dépassait le budget GPU. Les deux prototypes ont été retirés. Kerr et
la comparaison conservent le cache à 64 octets par pixel. Le HDR reste
expérimental et les trajectoires Kerr extrêmes gardent des cas non résolus.
[Preuve F7](docs/validation/F7.md) · [Preuve F8](docs/validation/F8.md).

## Démarrer et utiliser le secours

`npm run package` prépare `artifacts/gargantua/`. Servir ce dossier sur
localhost en suivant `DEMARRER.txt`. La distribution fonctionne hors ligne.
Voir le [README](README.md).

Si WebGPU échoue au démarrage, Gargantua ouvre la V1 WebGL2 figée dans
`legacy/` et conserve les paramètres de vue. Après une perte du périphérique
en cours de session, l’écran de reprise propose la V1 ou un nouvel essai.
On peut aussi ouvrir directement `/legacy/`. [Notes V1](RELEASE_V1.md).
