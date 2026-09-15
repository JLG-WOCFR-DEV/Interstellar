# Contrat U2.c — qualité affichée et Perso

Écrit avant de modifier les curseurs. Les regroupements de menu U4 ne sont pas concernés.

## Trois stocks

| Stock | Où | Quand il change |
|---|---|---|
| Preset nommé | `PRESETS.ultralow` … `extreme` | Jamais à l’usage ; ultralow = 0,30 / 48, low = 0,45 / 80, medium = 0,70 / 130, high = 1,00 / 150, ultra = 1,00 / 190, extreme = 1,00 / 220 |
| Effectif | `_q`, `_steps` | Preset, Perso, Auto, repli logiciel |
| Perso mémorisé | `settings.scale`, `settings.steps` | Uniquement en passant à Perso ou en y restant |

## Affichage

- **Preset nommé :** curseurs et `<output>` = valeurs du preset (pas l’ancien Perso caché).
- **Perso :** curseurs et `<output>` = `settings.scale` / `settings.steps` = effectif.
- **Auto :** `<output>` = effectif courant. Les curseurs **ne chassent pas** Auto (pas de déplacement sous la main). Un geste sur un curseur prend la main.

Rafraîchir un libellé ne déclenche pas `resizeRenderer`.

## Passage à Perso

Clavier et pointeur : le même `input` sur le curseur.

1. L’axe édité prend la nouvelle valeur du contrôle.
2. L’autre axe est copié depuis l’effectif (`_q` / `_steps`), pas depuis un Perso dormant.
3. Les pas mémorisés sont bornés à 48–220 (plage du curseur). Auto Kerr peut monter à 260 : l’output Auto peut afficher 260 ; au passage manuel, 220.

Modifier les pas ne doit pas rétablir une ancienne échelle, et inversement.

## Retour et persistance

Choisir de nouveau Très basse / Basse / Moyenne / … réapplique le preset et l’affiche. `settings.quality` est persisté. Un preset URL `quality=ultralow|low|medium|…|auto` gagne sur le stockage pour ce champ.
