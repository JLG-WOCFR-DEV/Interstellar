# Gargantua v2.1.0

## Ciel et disque

- Les étoiles brillantes restent ponctuelles sous l’effet de la lentille
  gravitationnelle. La carte du ciel à six faces préserve leur flux en
  fonction de l’angle solide.
  [Lentillage des étoiles](docs/validation/E1.md) · [Carte du ciel](docs/validation/E2.md)
- Le décalage Doppler de l’observateur modifie la couleur et la luminosité
  du ciel lorsque le réglage Doppler est actif.
  [Validation Doppler](docs/validation/E3.md)
- Le disque est calculé à l’instant d’émission de la lumière. Ses images
  multiples peuvent ainsi montrer le plasma à des instants différents.
  [Validation du retard lumineux](docs/validation/E4.md)
- Le catalogue HYG v4.0 embarque 83 479 étoiles jusqu’à la magnitude
  apparente 9. Les étoiles faibles sont intégrées à la texture du ciel.
  L’extrait est utilisable hors ligne sous CC BY-SA 4.0.
  [Catalogue et mesures](docs/validation/E5.md)

## Commandes

- L’option « Sonde en orbite » (`?probe=1`) affiche une sphère lumineuse
  dont la lentille peut former plusieurs images. La sonde augmente le coût
  du rendu, en particulier en Schwarzschild.
  [Validation et mesures de la sonde](docs/validation/E6.md)
- La vue unique est le réglage de démarrage. La touche `B`, le menu et les
  liens contenant `compare=1` permettent d’afficher les deux métriques
  côte à côte.

`npm run package` génère le paquet hors ligne dans `artifacts/gargantua/`
avec le catalogue, le manifeste SHA-256 et la V1 WebGL2 de secours.
[Instructions de lancement](README-GUIDE.md#lancer-lapplication)
