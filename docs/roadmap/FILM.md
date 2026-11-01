# Gargantua — séquence Film F0–F6

Cette séquence applique les cinq améliorations autorisées au rendu Cinéma
habituel. Le mode Physique conserve son image. Les statuts courants sont dans
[ROADMAP.md](../../ROADMAP.md) ; ce document décrit les contrats des lots.
Le [bilan de validation](../validation/FILM-2026-10-11.md) relie les mesures,
les empreintes et les critères encore en échec.
La [poursuite de fluidité](../validation/FILM-FLUIDITY-2026-10-11.md) conserve
le look, simplifie sa normalisation et fiabilise le chronométrage ; F6 reste ouvert.

## Ordre et budget IA

| Lot | Livrable | Effort | Estimation |
| --- | --- | --- | --- |
| F0 | Snapshot et diagnostic de parité | S | 2–4k tokens |
| F1 | Palette ivoire/ambre à luminance conservée | M | 5–8k |
| F2 | Halo IMAX diffus, quatre flous existants | M | 4–7k |
| F3 | Anneau émissif ajouté plus discret | S | 3–5k |
| F4 | Preset Film, menu, stockage, URL et capture | M | 4–6k |
| F5 | Étude de filtrage du disque et du ciel | L | 10–18k |
| F6 | Validation, galerie et bilan | M | 5–8k |

Total nominal : 33–56k ; enveloppe indicative avec 25 % de réserve : 41–70k.
Ces valeurs ne sont ni une consommation mesurée ni un plafond automatique.
Agent unique, mesures GPU séquentielles, jobs bornés gérés par Portly.

## Contrats d'implémentation

- F0 : copier le candidat de surface actuel avant les changements ; conserver
  séparément la référence publiée `aaf56ab`. Isoler l'émission alpha pour
  expliquer l'écart de parité sans changer les trajectoires ou les seuils.
- F1 : faire évoluer les températures artistiques élevées vers l'ivoire
  (1,00 ; 0,96 ; 0,84), normalisé à la luminance de l'ancienne couleur.
  Saturation finale Cinéma 1,00 ; Physique 1,18. Porter le style au shader final.
  Révisé par [AG1](../validation/AGX-2026-10-31.md) : transition ivoire à
  partir de `t = 0,66` (0,52 en F1) et tone mapping AgX en Cinéma.
- F2 : quatre passes comme auparavant ; rayon du halo large 14 pixels de scène,
  composition étroite/large 0,32/0,24. Exposition inchangée ; calcul Physique
  et options anamorphiques conservés.
- F3 : amplitude de l'anneau artistique 0,25 en Schwarzschild et Kerr.
  Les images secondaires calculées et les équations des trajectoires restent
  ceux du candidat préalable.
- F4 : `preset=film`, libellé « Film — Gargantua » ; Kerr, spin 0,6,
  Doppler désactivé, caméra orbitale, yaw 0,28, pitch 0,060, distance 17,5,
  FOV 46, Cinéma, étoiles et bloom actifs, jets/comparaison désactivés.
  La sélection conserve qualité et API. Les paramètres explicites d'une URL
  priment sur les valeurs du preset. Format de lien v1 conservé.
- F5 : tester une empreinte polaire tenant compte du cisaillement radial et
  un raccord de filtrage du ciel dépendant de la région photonique Kerr.
  Même texture, même nombre d'échantillons. Retenir uniquement une baisse
  d'au moins 10 % de l'erreur temporelle sur les quatre séquences/API, sans
  perte visuelle excessive ni dépassement du budget de fluidité. Un résultat
  négatif documenté clôt l'étude sans livrer le filtre.

## Validation et livraison locale

Comparer les poses Schwarzschild, Kerr, Film, inclinée, haut spin,
comparaison et portrait, puis confirmer les corrections éventuelles une fois.
Le contrôle strict de parité reste `RMSE_après <= max(2, RMSE_référence)` ;
la galerie doit être produite même s'il échoue.

Le mode Physique et les captures figées répétées respectent les assertions
existantes. Vérifier compilation, matériau, exposition, comparaison,
sélection/stockage/liens, gestes, pause/reprise et redimensionnement sur
WebGL2 et WebGPU. Le diagnostic général Kerr Metal préexistant reste hors
de cette passe qui ne modifie pas l'intégrateur.

Le benchmark alterne 63 paires par pose après huit images de chauffe par
version, sans capture chronométrée. Qualité medium, DPR 1, mêmes pixels,
130 pas et mêmes rayons. Cibles : médiane <= référence ×1,05,
p95 <= référence +1 ms ; p95 WebGPU pendant un geste <16,7 ms.

La mesure F5 compare 24 images à une référence du même look à deux fois
la résolution. L'erreur temporelle mesure la variation de l'erreur par
rapport à cette référence, avec un rayon et sans historique temporel.

Livrables : sources cohérentes sur les deux API, galerie locale, rapports
avec empreintes, bilan et passation actualisée. La consommation IA est
enregistrée uniquement si un compteur réel est disponible ; sinon « non mesurée ».
