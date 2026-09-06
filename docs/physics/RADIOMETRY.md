# R0 — contrat radiométrique du style Physique

Décision du 6 septembre 2026, audit de `b65a511` (application K1).
**Contrat radiométrique du style Physique.**
R0 fixe les équations ; R1 a porté la dalle grise ; **R2 remplace palette et intensité**
par une table thermique déterministe. Les 6500 K restent une calibration de
couleur, pas une température astrophysique mesurée.

## Grandeurs et normalisation

- Géométrie : `G=c=1`, `Rs=2M=1`, `M=0.5`, `a=a★/2`, axe `+Y`.
- `F(R,a★)` est le profil Page–Thorne existant, en unités relatives ; conserver
  sa normalisation commune `F*=NT_PEAK=0.00091671575` (pic Schwarzschild).
  Ne pas renormaliser chaque spin par son propre maximum.
- Température réduite émise : `θ=(F/F*)^(1/4)`, sans plancher lumineux.
  `F=0` donne une source nulle. Le flux intervient ici une seule fois.
- Choix de visualisation pour R2 : `T_vis=6500 K × θ`. Les 6500 K sont une
  calibration fixe de couleur, pas la température mesurée d'un disque ni une
  valeur déduite d'une masse ou d'un taux d'accrétion absents de l'application.
  Cette échelle commune aux spins ne définit pas une luminosité absolue.
- Source cible : intensité **spectrale** isotrope de corps noir idéalisé dans
  le référentiel du gaz, `Iν,em=Bν(T_vis)`. Une opacité grise atténue cette source.
  `Disk.emis` représentera la fonction source RGB linéaire ; ce n'est ni une
  température, ni le flux surfacique, ni un coefficient d'émission par longueur.

## Fréquence et observateurs

Le photon suivi vers le passé possède le covecteur `pμ`. Pour une quadrivitesse
future unitaire `u`, l'énergie positive est **`ε=pμ uμ`**. Avec un photon futur,
le signe serait opposé. Les tableaux du code stockent `xyz`, puis le temps.

```text
g = ν_obs/ν_em = (pμ u_obs^μ)_obs / (pμ u_gaz^μ)_em
E = p_t ; Lz = −cross(x,p).y
ψ = (z,0,−x) ; u_gaz = uᵗ (∂t + Ω ψ)
Ω = √M / (R^(3/2) + a√M)
uᵗ = (R^(3/2) + a√M) / √(R³ − 3MR² + 2a√M R^(3/2))
ε_em = uᵗ (E − Ω Lz)
```

`launchPhoton` normalise `ε_obs=1` dans le référentiel mobile de la caméra :
la forme `g=1/[uᵗ(E−ΩLz)]` est donc justifiée. La vitesse `beta` est exprimée
dans la tétrade orthonormée locale construite au lancement. Ne pas ajouter
un second Doppler caméra. Pour un covecteur multiplié par un facteur affine,
le numérateur doit être multiplié aussi. Les contractions aux deux extrémités
utilisent leurs états locaux ; seules `E` et `Lz` sont conservées ici.

Sans mouvement, pour deux observateurs statiques Schwarzschild,
`g=√[(1−1/R_em)/(1−1/R_obs)]`. Ce cas n'est pas celui du gaz en orbite :
à spin nul le gaz garde sa vitesse orbitale et son Doppler transverse.
Le bouton « Doppler » actuel force aussi le décalage gravitationnel à `g=1` ;
c'est une comparaison pédagogique avec les décalages désactivés.

## Loi spectrale retenue

DNGR distingue décalage de fréquence, intensité et effets photographiques ;
son annexe A.6 décrit l'évaluation de spectres thermiques décalés puis leur
intégration contre une réponse de caméra. R0 retient ce principe, avec une
normalisation propre au projet et sans reprendre sa réponse de film.
[DNGR §4.1.2 et A.6](https://arxiv.org/html/1502.03808v2#A6).

Pour une intensité **par unité de fréquence**, le transport donne
`Iν,obs(ν)=g³ Iν,em(ν/g)`. En substituant la loi de Planck :

```text
Bν(T) = (2hν³/c²) / [exp(hν/kBT) − 1]
g³ Bν(ν/g,T) = Bν(ν,gT)
∫ Iν,obs dν = g⁴ ∫ Iν,em dν
```

La dernière puissance contient le Jacobien `dν_obs=g dν_em`. Elle est
bolométrique, pas un multiplicateur RGB supplémentaire. Après évaluation
à `gT`, ne multiplier ni par `g³`, ni par `g⁴`, ni une nouvelle fois par `F`.
Ne pas normaliser la couleur indépendamment à luminance unitaire par pixel.
Si R2 intègre en longueurs d'onde, employer `Iλ,obs(λ)=g⁵ Iλ,em(gλ)` et la
mesure `dλ`, ou convertir correctement depuis `Iν` ; ne pas mélanger les lois.

La référence CPU utilise `ν*=kBT*/h`, `x=ν/ν*`, `I*=2hν*³/c²` :
`b(x,θ)=x³/expm1(x/θ)`, puis `b_obs(x,θ,g)=b(x,gθ)`.
Son intégrale vaut `(π⁴/15)θ⁴`. Les constantes physiques ne sont pas nécessaires
aux tests réduits. Le flux de surface opaque vaut `π∫Bν dν` ; le facteur π
est commun et ne change pas la normalisation relative du profil.

## Opacité et accumulation

L'épaisseur est une **épaisseur de rendu**, pas une structure verticale du gaz
calculée par hydrostatique. Pour R1, retenir le modèle commun Schwarzschild :

```text
demi-épaisseur = 0.020 Rs ; longueur de référence = 0.030 Rs
d = enveloppe(R) × bruit(R,φ,temps), indépendamment de θ et de g
κ_render = d × mix(0.55,1.15,clamp(d,0,1)) / 0.030
τ = ∫ κ_render dℓ_render
C ← C + transmission × source_RGB_obs × (1−exp(−τ))
transmission ← transmission × exp(−τ)
```

L'enveloppe et le bruit modulent l'opacité uniquement. Le mélange non linéaire
ci-dessus est un coefficient empirique choisi pour la continuité avec le
transfert existant, pas une absorption microscopique dérivée de la température.
`ℓ_render` désigne la longueur des segments cartésiens dans la dalle, déjà
employée par le moteur ; ce n'est pas une longueur propre du gaz. Le modèle
reste une régularisation grise géométrique et ne prétend pas résoudre le
transfert volumique covariant complet. Une telle extension demanderait une
prescription d'absorption dans le gaz et sa transformation avec le trajet.

Le flux Page–Thorne règle la source locale opaque. Après fenêtre radiale et
transmission finie, le flux émergent n'est pas exactement celui d'un disque
opaque auto-cohérent : cette limitation fait partie du modèle. Un segment nul
n'ajoute rien ; subdiviser une source et une opacité uniformes ne change rien.
La convention des impacts plans partagés et les tests de dalle acquis restent
applicables. Les tables doivent reproduire ce même modèle, avec leur erreur
de quadrature propre ; elles n'ont pas le droit de changer la source ou τ.

## Domaine et sortie

Disque prograde équatorial : `0≤a★≤0.998`, `ISCO(a★)≤R≤9 Rs`, géodésiques
extérieures accessibles, observateurs futurs de norme −1. La formule du gaz
circulaire ne s'étend ni sous l'ISCO ni à un gaz plongeant. Pas de diffusion,
polarisation, raies spectrales, réchauffement par retour du rayonnement ou MHD.

Loi réduite : `x>0`, `θ≥0`, `g>0`, données finies ; énergie émise non positive
ou observateur invalide = diagnostic d'échec, pas un clamp fabriquant de la
lumière. Domaine de qualification proposé pour R2 : `0.05≤gθ≤16`, bande
380–780 nm, avec `θ=0` traité exactement. La grille spectrale, la réponse colorimétrique et l'erreur d'approximation sont
qualifiées en R2 : polynôme de degré 7 sur `log(RGB)` en `log(gθ)`, luminance
≤ 2 % et RGB ≤ 3 % sur le domaine utile `Y≥10⁻³`. Une table 64 log-RGB
atteint les mêmes seuils mais casse les tests de dalle WebGPU. Hors domaine,
l'extrapolation est proportionnelle à `gθ`. θ=0 reste une source nulle. Ce domaine n'est pas une borne globale de g utilisable comme
preuve de terminaison K2.

Source spectrale → réponse colorimétrique linéaire commune → transfert →
accumulation → exposition commune → effets photographiques → tonemapping →
encodage de sortie. La réponse RGB est CIE 1931 2° via l'ajustement
multi-lobes de [Wyman, Sloan, Shirley 2013](https://jcgt.org/published/0002/02/01/),
puis la matrice linéaire sRGB D65 d'IEC 61966-2-1. L'échelle globale fixe
`Y(T*)=1` à 6500 K. Bloom, grain, anneau Cinéma, jets et adaptation
d'exposition ne participent pas aux équations ci-dessus. Les comparaisons
quantitatives utilisent la sortie linéaire sans ces effets, à temps fixé.
Les statuts physiques restent ceux de K1, indépendants de la présentation.

En Physique, `Disk.emis = thermalRgb(θ, g)` sans multiplicateur `g³` ni
amplitude affine. Cinéma conserve `bbColor` et ses facteurs. Un émetteur
d'énergie non positive n'ajoute pas de lumière.

## Audit du shader actuel et séquence de migration

| Constat à `b65a511`, mêmes familles GLSL/WGSL | Suite |
| --- | --- |
| `ntFlux` et constante `NT_PEAK` déjà corrigés | Conserver les oracles existants |
| `diskAt` : g borné à `[0.18,2.15]`, palette `bbColor`, θ décalée puis `g³` et amplitude affine | R1 prépare les paramètres ; R2 remplace ensemble palette et loi d'intensité |
| Densité proportionnelle à `0.32+0.95(F/F*)^0.38` | R1 : retirer ce couplage dans Physique, employer d ci-dessus |
| Kerr : lissage du bruit, épaisseur et atténuation `nearFade` liés à la caméra | R1 : paramètres indépendants de la caméra en Physique |
| Kerr : coefficients τ `0.50..1.05`, longueur `0.028` ; Sch : `0.55..1.15`, `0.030` | R1 : unifier à spin nul avec la dalle de `0.020` |
| Tables : longueur `0.040/abs(dir.y)` avec protections | R3 : même corde que `hitPlane`, subdivision identique |
| Dédoublement des captures WebGPU déjà présent avant K1 | Isoler pipeline/harnais avant de conclure à une parité d'images R1 |

La palette actuelle n'étant pas une loi de Planck, on ne peut pas lui attribuer
une erreur thermique chiffrée ni corriger son énergie en retirant juste `g³`.
R1 garde cette approximation explicitement transitoire ; la substitution
spectrale et l'abandon de ses multiplicateurs se font ensemble en R2.
**Les choix Cinéma et les liens existants sont conservés.**

## Neuf cas exécutables

`node tools/test-radiometry.js` ou `npm run test:radiometry` ; référence dans
`tools/radiometry-reference.js`. Les nombres sont réduits, sans kelvins mesurés.

| Cas | Valeur ou propriété attendue |
| --- | --- |
| R0-01 | F=0/F*/16F* → θ=0/1/2 ; source nulle à θ=0 |
| R0-02 | g=1, x=ln2, θ=1 → b=(ln2)³ |
| R0-03 | g=0.5/2 : g³b(x/g,θ)=b(x,gθ) ; loi par longueur d'onde en g⁵ |
| R0-04 | Quadrature indépendante : ∫b_obs dx=(π⁴/15)g⁴ pour θ=1 |
| R0-05 | Observateurs statiques R_em=4, R_obs=16 → g=√0.8 |
| R0-06 | Observateur β=+0.6/−0.6/transverse, photon passé vers +x → g=2/0.5/1.25 |
| R0-07 | Lancement fixe/mobile, spins 0/0.6/0.998 : ε_obs=1 ; invariance de g sous p→7p |
| R0-08 | Gaz circulaire : u·u=−1 ; formule E/Lz égale à la contraction covariante |
| R0-09 | τ=0.7 : transmission=e^−0.7, partition en 16, τ indépendant de g |

Seuil CPU : `1e−11 × max(1,|attendu|)` ; quadrature bolométrique `1e−9`.
Ces contrôles constituent un contrat scalaire ; ils ne ferment ni R1 ni R2.
