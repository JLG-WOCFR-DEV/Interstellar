# U2.a / U2.b — URLs et bornes de caméra

Lot / sous-lot : U2.a (BUG-01), U2.b (BUG-03), U2.c (BUG-02) validés localement
Branche / base / SHA testé : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty
Hash index.html (fin U2.c, avant U3) : voir commits de travail ; U3 a ensuite modifié le même fichier
Défauts : lien `metric`/`kerr` contradictoire ; borne caméra d’arrivée ; curseurs qualité ≠ valeurs effectives
Hypothèse retenue : émission/lecture d’URL ; `_qs` n’est pas l’autorité de frame ; curseurs affichaient le Perso dormant
Fichiers : `index.html`, `tools/view-link.js`, `tools/quality-profiles.js`, tests view-link et quality
Commandes : CPU `tmp_2b93c219` exit 0 ; `API=webgl2 npm run test:view-link-app` `tmp_bfec34d2` ; `test:quality-controls-app` `tmp_8152855b` exit 0
Statut : U2 validé localement
Limites : pas de `test:v1` ni `test:v1-render` ; WebGPU non rejoué ; `reproduce-state-bugs.cjs` historique
Prochaine action unique : U3 (exécuté ensuite dans la même session)
Temps : tokens non mesurés
Nettoyage : jobs temporaires terminés

## Contrat U2.a

- Émission : `kerr=0|1` **et** `metric=schwarzschild|kerr` toujours d’accord.
- Lecture : si `kerr` est présent, il gagne ; sinon `metric`. Les anciens liens `kerr+yaw` sans `metric` restent valides.
- Un `metric` d’arrivée contradictoire n’est plus recopié tel quel.

| Requête | Métrique lue |
|---|---|
| `metric=kerr&kerr=0` | schwarzschild |
| `metric=schwarzschild&kerr=1` | kerr |
| `metric=kerr&kerr=1` | kerr |
| `metric=schwarzschild&kerr=0` | schwarzschild |
| `metric=kerr` seul | kerr |
| `kerr=0` seul | schwarzschild |

Le lien ne sérialise toujours pas toutes les intensités photographiques.

## Contrat U2.b

`_qs` reste la photographie d’arrivée. `clampOrbitDist` utilise `settings.cam` courant. Le clamp de boot a lieu **après** `applyUrlCamera`.

- Orbitale Schwarzschild : min 4 Rs
- Orbitale Kerr : min 2,55 Rs
- Géodésique : `geoRmin()`, inchangé

## Contrat U2.c

Détail : `QUALITY.md`. Preset nommé → curseurs = preset (low 0,45/80, medium 0,70/130). Auto → output = effectif, curseurs immobiles. Passage à Perso : l’autre axe copie l’effectif, pas un Perso caché. Auto 260 pas → 220 au manuel. Libellés sans resize.

## Preuves

- CPU : `docs/validation/ux/U2/view-link.log`, `check.log`
- Navigateur : `docs/validation/ux/U2/view-link-app.log` (`metricRoundtrip: true`, bornes orbit après URL géodésique)
