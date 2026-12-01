<!-- readme-explicatif-fr -->

# Interstellar · Suivre la lumière autour d’un trou noir

Visualiser Gargantua, déplacer la caméra et comparer des solutions relativistes depuis le navigateur.

*Version documentée sur la branche `main`, révision `e93f17c8`.*

![Vue de Gargantua obtenue dans Chrome à partir de la page autonome.](docs/readme/01-apercu.webp)

*Vue de Gargantua obtenue dans Chrome à partir de la page autonome.* [Source](https://github.com/JLG-WOCFR-DEV/Interstellar/blob/e93f17c81c28273702e5d9372f6b54ad9bef48b9/index.html)

## L’idée centrale

L’image est construite en suivant la lumière depuis chaque pixel. La courbure de l’espace-temps dévie les rayons, de sorte que le disque peut apparaître aussi au-dessus et au-dessous de l’ombre.

## Suivre le code

- [`index.html`](https://github.com/JLG-WOCFR-DEV/Interstellar/blob/e93f17c81c28273702e5d9372f6b54ad9bef48b9/index.html)
- [`shaders/wgsl/scene.wgsl`](https://github.com/JLG-WOCFR-DEV/Interstellar/blob/e93f17c81c28273702e5d9372f6b54ad9bef48b9/shaders/wgsl/scene.wgsl)
- [`tools/physics-reference.js`](https://github.com/JLG-WOCFR-DEV/Interstellar/blob/e93f17c81c28273702e5d9372f6b54ad9bef48b9/tools/physics-reference.js)
- [`RELEASE_V2_1.md`](https://github.com/JLG-WOCFR-DEV/Interstellar/blob/e93f17c81c28273702e5d9372f6b54ad9bef48b9/RELEASE_V2_1.md)

## Stack technique

HTML et JavaScript, WebGL2/GLSL et WebGPU/WGSL, référence numérique JavaScript, scripts de comparaison et de tests Playwright.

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

- [Guide d’origine](README-GUIDE.md)
- [Tutoriel Nodevember de yapitw, modèle éditorial](https://github.com/yapitw/nodevember/blob/main/2026/day02-furniture-v3-corner/tutorial/README.md)
