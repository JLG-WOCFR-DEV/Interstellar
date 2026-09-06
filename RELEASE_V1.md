# Gargantua 1.0.0 — V1 contemplative

La V1 correspond au jalon J1 de la roadmap : une application autonome de
visualisation, avec WebGL2 et sortie SDR comme périmètre de validation.
Le mode Physique reste une approximation documentée.

## Démarrer

Dans le dossier de l’application :

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Ouvrir http://127.0.0.1:4173/. Aucun paquet à installer pour utiliser l’app.
Pour préparer un dossier de distribution : `npm run package:v1` ; les fichiers
sont copiés dans `artifacts/gargantua-v1`, avec instructions et empreintes SHA-256.

## Comportement livré

- Navigation autour de Schwarzschild et Kerr, tour cinématique, caméra libre
  et géodésique ; styles Cinéma et Physique.
- Exposition de −8 à +1 EV, défaut −2 EV ; adaptation désactivable et exposition
  commune figée dans la comparaison par demi-images. Essayer −4 EV si nécessaire.
- Bloom et anamorphique proportionnés à la hauteur de l’image, y compris en portrait.
- Pause visible : caméra automatique, disque et grain figés ; reprise sans saut
  du tour. Mouvement réduit : pause au premier démarrage, sauf choix enregistré
  ou lien explicitement contraire.
- Options utilisables au clavier, recentrage visible, pincement tactile,
  menu défilant adapté aux petits écrans et retour du focus après fermeture.
- En cas de panne graphique : arrêt du rendu, libération des ressources et
  lien pour réessayer la vue ; repli WebGPU vers WebGL2/SDR par rechargement.
- Réglages enregistrés et liens conservés ; nouveaux paramètres `adapt` et
  `paused`. L’exposition `expo` reste un multiplicateur linéaire dans les liens.

## Limites connues

- WebGPU a été testé via SwiftShader ; sa validation sur GPU matériel reste ouverte.
- HDR étendu et PQ sont expérimentaux. La V1 démarre en SDR sans réglage antérieur.
- Le rendu Physique ne fournit pas une température astrophysique mesurée ;
  la couleur thermique contrôlée et la convergence du disque texturé restent à faire.
- Dans les vues Kerr extrêmes, certains rayons n’atteignent pas leur état final
  au budget courant. Aucun gain global de fluidité n’est revendiqué.
- La comparaison affiche deux demi-images. Deux vues complètes synchronisées
  et les repères pédagogiques appartiennent à la suite du développement.
- Tactile et DPR élevé sont contrôlés par émulation Chromium, sans certification
  sur téléphone matériel. Les mouvements libres restent principalement destinés
  au clavier ; le parcours contemplatif utilise l’orbite et le tour.

La [preuve V1](docs/validation/V1.md) précise le candidat, les conditions de test
et les résultats. La référence précédente est `3da1c81` ; on peut la relancer
séparément sans réécrire l’historique partagé.
