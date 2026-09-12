# U1.a — masque noir rendu comparable

Lot / sous-lot : U1.a (reproduction) ; U1.b clos localement — voir U1b.md
Branche / base / SHA testé / diff local : `m3-metal-gpu-diag`, HEAD `822019b5bce1236bd6be7490946328a8e7251603`, dirty ; `index.html` inchangé
Hash index.html : `5de919f73aa4fe02e8d449b45b3277c21f4aa6145c5967d5597b6235ac41c986`
Défaut : masque noir rectiligne observé dans l’audit A à 1280×720 ; PNG V1 640×360 non comparable
Hypothèse retenue : le défaut se reproduit sur Chromium 153 / ANGLE Metal Apple M4 à 1280×720, dans le PNG applicatif autant que dans le screenshot. Il ne se reproduit pas sur SwiftShader ni à 640×360 Metal, même fixture.
Hypothèses éliminées : overlay CSS `#bars` ; simple mismatch d’échelle 0,7 (qualité high, scène 1280×720, trou identique) ; capture navigateur seule (export `capturePairCanvas` montre le même trou) ; qualité Auto (medium et high pinés)
Fichiers et fonctions modifiés : `tools/u1-mask-repro.js` (protocole) ; pas de shader ni de moteur
Commandes :
- SwiftShader (défaut headless) `tmp_dec0a306` exit 0
- Sonde adaptateur `tmp_8d43a667` : `--use-angle=metal` → Apple M4
- Metal medium `tmp_17ac121a` exit 0
- Metal high 1280 `tmp_48f87646` exit 0
Navigateur : Chromium 153.0.8010.12, WebGL2/SDR, DPR 1, paused=1, snap=1, quality medium puis high, expo 0,25, bloom on
Statut : reproduction validée localement ; cause non démontrée ; U1 ouvert
Limites : `test:v1-render` non relancé (reste INCOMPLET) ; WebGPU non exercé ; bloom off / sampleCount=1 / RGBA8 non testés ; le headless sans `--use-angle=metal` tombe sur SwiftShader dans cette session
Prochaine action unique côté U1 : U1.b, un facteur (bloom off ou lecture du FBO scène au centre) — reporté après U2/U3 indépendants
Temps : Metal medium 6 s ; high 3 s ; tokens non mesurés
Nettoyage : jobs temporaires terminés ; aucun serveur Interstellar laissé

## Fixture

```
/?nointro=1&api=webgl2&hdr=0&metric=schwarzschild&kerr=0&cam=orbit&style=cinema
&compare=0&guides=0&adapt=0&expo=0.25&bloom=1&stars=1&doppler=1&lensing=1
&paused=1&snap=1&quality=medium|high
```

Contexte neuf, localStorage vidé, RAF live, 8 échantillons, screenshot + PNG `shotArmed`.

## Tableau

| Cas | Adaptateur | Trou | Centre mean | Preuve |
|---|---|---|---:|---|
| Audit A 1280×720 | CUA intégré, GPU non nommé | oui | — | `docs/audits/2026-09-12/a-initial.png` |
| medium 1280×720 | SwiftShader | non | 83,9 | `medium-1280x720-dpr1-*.png` |
| medium 640×360 | SwiftShader | non | 84,9 | `medium-640x360-dpr1-*.png` |
| medium 1280×720 | ANGLE Metal M4 | **oui** | **0** | `metal-medium-1280x720-dpr1-*.png` |
| medium 640×360 | ANGLE Metal M4 | non | 84,8 | `metal-medium-640x360-dpr1-*.png` |
| high 1280×720 | ANGLE Metal M4 | **oui** | **0** | `metal-high-1280x720-dpr1-*.png` |

Le PNG applicatif et le screenshot Metal 1280×720 montrent les mêmes pointes de disque à bords en marches. Ce n’est pas un artefact de composition CSS.

`test:v1-render` ne couvre que 320×180 et 640×360 : même s’il allait au bout, il ne certifierait pas 1280×720.

## Hypothèses U1.b (non testées)

1. Overflow / NaN RGBA16F au centre du disque sur Metal à cette taille ; le bloom des bords resterait visible et pixélisé.
2. Bug de passe finale / viewport Metal spécifique à ~1280×720.
3. Accumulation ou sampleCount ≥ N (non isolé : tous les cas Metal ont 8 samples).

Changer un seul facteur à la reprise. Ne pas peindre une correction visuelle. Ne pas alléger `test:v1-render`.
