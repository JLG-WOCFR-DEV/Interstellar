# U0 — reprise testable

Lot / sous-lot : U0
Branche / base / SHA testé / diff local : `m3-metal-gpu-diag` suivant `origin/m3-metal-gpu-diag` ; HEAD `822019b5bce1236bd6be7490946328a8e7251603` (`docs: drop vgpu after the Node disk trial and classify the Metal GPU misses`) ; working tree dirty, identique au point de départ observé du handoff.
Hash index.html et harnais : voir `inventory.json`.
Défaut et reproduction : aucun défaut applicatif traité dans ce lot.
Hypothèse retenue / éliminée : l’état local d’audit (npm, harnais, preuves) est présent et n’a pas été réinitialisé.
Fichiers et fonctions modifiés : aucun fichier applicatif ; création de `docs/validation/ux/U0/` uniquement.
Commandes exactes / codes de sortie : `portly status --json` (0) ; `git status --short --branch` ; `npm run check` via `portly temp` `tmp_69e2952d` exit 0 (2,0 s). Journal : `check.log`.
Navigateur / API / adaptateur / dimensions / DPR / qualité effective : non exercés (U0 n’ouvre pas de GPU).
Résultats avant / après et captures comparables : preuves d’audit intactes dans `docs/audits/2026-09-12/` ; pas de capture nouvelle.
Statut : validé localement
Limites et tests non exécutés : `test:v1-render` reste INCOMPLET (timeout historique 600 s) ; pas de batterie GPU ; `glslangValidator` absent ; détecteur Impeccable toujours en mode dégradé (modules manquants, non réparés ici).
Prochaine action unique : U1.a — fixture minimale 1280×720 WebGL2/SDR qualité medium, screenshot + PNG applicatif, puis 640×360.
Temps calcul / attente ; tokens si mesurés, sinon non mesurés : check 2,0 s ; tokens non mesurés.
Serveurs / navigateurs / fichiers temporaires nettoyés : job `tmp_69e2952d` terminé ; aucun serveur Interstellar créé ; aucun projet Portly permanent ; serveurs étrangers non touchés.

## État Git réel au démarrage

Le checkout de HEAD seul **ne contient pas** le travail local. Rien n’a été reset, restauré ou nettoyé.

Fichiers suivis modifiés (hérités) :

- `HANDOFF_GROK.md`, `README.md`, `ROADMAP.md`, `docs/roadmap/EXECUTION-IA.md`
- `package.json` (Playwright 1.63.0 déclaré)
- `experiments/x0-vgpu/package.json`, `package-lock.json`, `probe.js` (vgpu 0.4.1)
- `tools/browser-harness.js`, `tools/test-gpu-disk.js`, `tools/test-gpu-physics.js`, `tools/test-gpu-metal-cases.js` (Chromium Playwright par défaut)

Non suivis à préserver :

- `package-lock.json` racine
- `AGENTS.md` (règle Portly)
- `docs/roadmap/UX-UI-HANDOFF-GROK.md`
- `docs/audits/2026-09-12/` (bilan, captures, logs, `validation-summary.json`)
- `.impeccable/critique/2026-09-12T09-22-41Z__index-html.md`
- `.DS_Store` locaux (non nécessaires aux preuves)

`index.html` et les shaders **n’apparaissent pas** dans le diff : SHA-256 `index.html` = `5de919f73aa4fe02e8d449b45b3277c21f4aa6145c5967d5597b6235ac41c986`, identique à l’audit.

## Poste

| Élément | Valeur réelle |
|---|---|
| Machine | Mac16,10 / Apple M4 |
| Node | v26.5.1 (`~/.nvm/versions/node/v26.5.1`) |
| npm | 12.0.2 |
| Playwright | 1.63.0 |
| Chromium de test | 153.0.8010.12 (`chromium-1243`, cache ms-playwright) |
| `CHROMIUM_PATH` | non imposé |
| `node_modules` racine / X0 | présents ; `npm ci` non relancé |
| Portly | 0.1.12 ; pas de projet Interstellar ; jobs temporaires |
| Port 4187 | libre |
| Preview persistante | non créée (inutile pour U0) |

## Preuves d’audit retrouvées

Dossier historique conservé en lecture : `docs/audits/2026-09-12/`.

- `a-initial.png` SHA-256 `09f10c280f12f325a65c11bd6b555c6ddc3b6eed3cd76882134eb2dbb6d56982` — masque noir rectiligne à 1280×720
- `render-reference.png` SHA-256 `04a9070ae4450fbb33a98995a22f70c7272550fd71d041c382244a68ec447f6d` — disque complet à 640×360, **état non identique** à A
- `validation-summary.json` : CPU/check passants ; `test:v1-render` incomplet ; détecteur dégradé ; masque inexpliqué
- Huit bugs d’interface non corrigés

## Commandes adaptées à ce poste

```bash
portly status
git status --short --branch
git log -1 --format='%H %s'

# Contrôle ciblé déjà exécuté (ne pas relancer sans besoin)
job_id="$(portly temp 'npm run check > docs/validation/ux/U0/check.log 2>&1' --name gargantua-ux-u0-check --path /Volumes/Dev/Code/Interstellar --timeout 5m)"
portly wait "$job_id"

# Preview si un lot UI/navigateur la demande (port d’abord)
portly port 4187 --json
preview_job="$(portly temp 'python3 -m http.server 4187 --bind 127.0.0.1' --name gargantua-ux-preview --path /Volumes/Dev/Code/Interstellar --port 4187 --timeout 30m)"
```

Un seul travail GPU à la fois. Ne pas relancer `test:v1-render` ni une batterie globale depuis U0.
