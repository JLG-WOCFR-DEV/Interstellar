<!-- readme-explicatif-fr -->

# Interstellar · Suivre la lumière autour d’un trou noir

Visualiser Gargantua, déplacer la caméra et comparer des solutions relativistes depuis le navigateur.

![Vues rapprochées : dans le gaz, survol, planète océan, vue large.](docs/validation/matiere.webp)

*Images du moteur, sans retouche : le gaz du disque de près, le survol, la planète océan et la vue large.*

## Ce qu’on peut visiter

- **Gargantua**, de la vue large jusque dans le gaz du disque, avec un survol filmé, une chute jusqu’à l’horizon et des éruptions.
- **Une planète océan**, au ras de vagues géantes, **une planète de glace**, entre ses canyons, et **une planète de sable**, entre dunes et tables de roche.
- **Le Soleil**, sa surface, ses boucles et sa couronne.
- **Les Piliers de la Création**, trois colonnes de poussière et leurs étoiles naissantes, en volume, en lumière visible ou en infrarouge.

Trois éditions partagent les mêmes shaders : la page autonome `index.html`, une version Rust/WebAssembly et une application native. `npm run film` calcule aussi le survol en 4K, hors ligne.

## L’idée centrale

L’image est construite en suivant la lumière depuis chaque pixel. La courbure de l’espace-temps dévie les rayons, de sorte que le disque peut apparaître aussi au-dessus et au-dessous de l’ombre.

## Suivre le code

- [`index.html`](index.html)
- [`shaders/wgsl/scene.wgsl`](shaders/wgsl/scene.wgsl)
- [`crates/`](crates/) : caméra, moteur `wgpu`, éditions web et native
- [`tools/physics-reference.js`](tools/physics-reference.js)
- [`RELEASE_V2_1.md`](RELEASE_V2_1.md)

## Stack technique

HTML et JavaScript, Rust, WebGPU/WGSL (la V1 en WebGL2 reste livrée en secours), référence numérique JavaScript, scripts de comparaison et de tests Playwright.

## De chaque pixel à son point d’origine

1. La caméra associe un rayon au pixel. Le calcul propage sa trajectoire dans la métrique sélectionnée.
2. Le shader détermine quelles contributions la trajectoire rencontre, dont le disque et le fond. Une trajectoire capturée alimente la silhouette noire.
3. Le décalage de fréquence et l’éclairage du disque modifient la lecture des portions en mouvement. Une vue de diagnostic aide à séparer les effets d’optique et les réglages de composition.

Schwarzschild représente le cas sphérique sans rotation. Kerr introduit le moment cinétique et le sens de rotation relatif du rayon. Comparer les modes avec la même position de caméra permet d’observer ces différences à cadrage comparable. La référence numérique dans `tools/physics-reference.js` sert à contrôler les trajectoires indépendamment du dessin final.

## Essayer

Ouvrir le préréglage Interstellar, puis activer une comparaison. Garder la caméra fixe en changeant le spin pour isoler l’effet du modèle.

Servir le dossier de l’application et ouvrir la racine sur localhost.

```sh
python -m http.server 8000
```

## Pour aller plus loin

- [Guide complet](README-GUIDE.md) : commandes, destinations, réglages, tests et limites
- [Roadmap](ROADMAP.md)
- [Tutoriel Nodevember de yapitw, modèle éditorial](https://github.com/yapitw/nodevember/blob/main/2026/day02-furniture-v3-corner/tutorial/README.md)
