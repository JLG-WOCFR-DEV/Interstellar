# Brief U4 — réglages au service de l’exploration

Surface : panneau Options. Mode Impeccable : **Operate** (commandes), scène **Experience**, notes **Read**.
Identité : plein écran noir, Georgia, encres `#cfc8b8` / `#e8e2d4`, accent `#edc879`, pas de cartes ni de verre décoratif.

## Choix retenu (hypothèse éprouvée, pas une maquette à 4 onglets)

Quatre intentions en lecture, un seul panneau linéaire :

1. **Vue** — presets, Vue Gargantua, Recentrer
2. **Image** — exposition, style, qualité (+ échelle/pas pour Perso)
3. **Garder** — capture, lien
4. **Physique** — comparaison, repères

Secondaires en `<details>` natifs : Caméra, Modèle, Graphismes, Aide.
Pas d’onglets, pas de carrousel. Tous les contrôles existants restent nommés.

Premier focus à l’ouverture : `#oPreset` (trouver une vue). Les tests qui attendaient `#oCam` suivent ce contrat.

## Inventaire

| Contrôle | Avant | Après |
|---|---|---|
| oPreset, oGargantua, oReset | Caméra, milieu | Vue, premier niveau |
| oExpo, oStyle, oQuality, oScale, oSteps | Graphismes, bas | Image, premier niveau |
| oShot, oLink, linkRow | Caméra | Garder, premier niveau |
| oCompare, oGuides | Physique | Physique, premier niveau |
| oCam, geoRow, oFov, oSpeed | Caméra, premier | details Caméra |
| oMetric, oSpin, oJets, oBundles, oLens, oDoppler | Physique, premier | details Modèle |
| oSkyRes, oSky, oBloom*, oStars, oAna, oGhost, oCA, oVig, oCinema, oHdr, oExpoAuto, oApi | Graphismes | details Graphismes |
| .help | fond, 10 px | details Aide, 12 px |

## Parcours sans ouvrir un details

- Retrouver une vue : Vues / Vue Gargantua
- Régler l’exposition : curseur Exposition
- Conserver : Capture PNG, Lien

Observation utilisateur (5 personnes) : **non réalisée**.
