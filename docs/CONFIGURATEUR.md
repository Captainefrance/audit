# Configurateur d'infrastructure

Page `/fr/configurateur/`, dans le menu principal et le sitemap. Disponible en français ; `/en/configurateur/` affiche la version française avec un bandeau.

Modes en ligne : **Configurer** et **Simuler**. Analyser et Comparer seront ajoutés à `modes` dans `src/pages/[lang]/configurateur.astro` quand ils seront prêts.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/data/configurateur/bricks.ts` | Catégories (couches) et briques, avec leurs 3 niveaux et leurs coûts |
| `src/data/configurateur/presets.ts` | Profils prêts à l'emploi, options du profil de risque, prérequis |
| `src/lib/configurateur/types.ts` | Types |
| `src/lib/configurateur/model.ts` | Tous les calculs (fonctions pures) |
| `src/lib/configurateur/i18n.ts` | Textes d'interface |
| `src/scripts/configurateur/app.ts` | Interface |
| `src/styles/configurateur.css` | Styles et animations |

## Modèle

**8 couches** : 6 empilées (Périmètre, Réseau, Accès et identités, Postes, Serveurs, Données) et 2 transverses (Supervision, Résilience).

**28 briques**. Chacune a :

- un **niveau** : 0 absent, 1 basique, 2 standard, 3 avancé ;
- une **importance** dans sa couche : 1 utile, 2 importante, 3 essentielle ;
- des options selon la brique :
  - **redondance** : simple, doublé, doublé sur 2 sites ;
  - **hébergement** : sur site, cloud, service managé.

**Configuration** = taille (utilisateurs, sites), profil de risque (secteur, sensibilité des données, exposition à Internet, NIS2), état de chaque brique, hypothèses (coût d'un ETP, durée d'amortissement).

## Règles de calcul

### Coût annuel

Pour chaque brique, au niveau choisi :

```
investissement  = fixe + par_utilisateur × utilisateurs + par_site × sites
abonnements     = idem
ETP             = fte × 0,6 × (utilisateurs / 100)^0,6      (minimum 0,2 × fte)
coût annuel     = abonnements + investissement / amortissement + ETP × coût d'un ETP
```

Les montants sont des fourchettes [min, max]. Le chiffre affiché est le milieu de la fourchette.

**Redondance** (multiplicateurs appliqués à investissement / abonnements / ETP) :

- doublé : × 1,9 / × 1,4 / × 1,1 ;
- 2 sites : × 2,7 / × 1,9 / × 1,3.

**Hébergement** : les coûts sont déclarés pour le premier hébergement de la liste. Passer en cloud ou en service managé réduit l'investissement, en reporte une partie (30 %) en abonnement et réduit le temps humain. Le détail est dans `HOSTING_SHIFT` (`model.ts`).

**Hypothèses par défaut** : 75 000 € par ETP, amortissement sur 5 ans. Les deux sont modifiables dans l'interface.

### Score (0 à 100)

1. **Contribution d'une brique** :
   - absent 0 %, basique 35 %, standard 70 %, avancé 100 % ;
   - divisée par 2 si un prérequis manque.
2. **Score de couche** : moyenne des contributions, pondérée par l'importance des briques. Pour la Résilience : 60 % ses briques + 40 % la part des équipements critiques doublés (doublé compte 0,75, 2 sites compte 1).
3. **Score global** : moyenne des couches, pondérée par le profil de risque.

**Poids de base des couches** : 1, sauf Accès, Postes et Données à 1,2, et Serveurs à 0,8.

**Ajouts selon le profil de risque :**

| Facteur | Ajout aux poids |
|---|---|
| Exposition | Périmètre + 0,4 × e, Serveurs + 0,2 × e |
| Sensibilité | Données + 0,5 × s, Accès + 0,3 × s |
| Santé, secteur public | Résilience + 0,4 |
| Finance | Accès + 0,3, Supervision + 0,3 |
| Industrie | Réseau + 0,4, Résilience + 0,3 |
| Commerce | Périmètre + 0,2 |
| NIS2 entité importante | Supervision + 0,2, Résilience + 0,15 |
| NIS2 entité essentielle | Supervision + 0,4, Résilience + 0,3 |

`e` et `s` valent 0 si le niveau est faible, 0,5 s'il est moyen, 1 s'il est fort.

### Cible

C'est un repère pédagogique, pas une norme.

```
cible = 30
      + exposition (0 / 5 / 10)
      + sensibilité (0 / 5 / 10)
      + secteur (services 0, commerce 2, industrie 4, santé 6, finance 8, public 3)
      + NIS2 (0 / 8 / 12)
      + taille (> 250 utilisateurs : 3, > 1 000 : 6)
```

La cible est plafonnée à 85.

### Prérequis

Une règle se lit ainsi : « si la brique A atteint le niveau N, la brique B doit être au moins au niveau M ». La liste est `PREREQS` dans `presets.ts`. Exemples :

- SIEM standard → journaux centralisés et SOC ;
- ZTNA → annuaire durci ;
- segmentation en zones → switchs administrables.

Quand un prérequis manque :

- la brique concernée ne compte que pour moitié dans le score ;
- elle porte un badge d'avertissement ;
- le panneau propose de corriger en un clic.

## Vue réseau

Le bouton **Couches / Réseau** en haut à droite du schéma bascule entre les deux vues. Le choix est mémorisé dans le navigateur.

La vue réseau est une topologie SVG. Tout est déclaré dans `src/data/configurateur/topology.ts` :

- **Nœuds** (`NODES`) : position, brique représentée, et briques affichées en pastilles sur le nœud (EDR, correctifs et MDM sur les postes, MFA sur l'annuaire…).
- **Zones** (`ZONES`) : elles n'apparaissent séparément qu'à partir de la segmentation « standard ».
  - En dessous, toutes se fondent en un seul « réseau interne, non cloisonné ».
  - En microsegmentation, une cellule entoure chaque nœud.
- **Flux** (`FLOWS`) : une suite de nœuds traversés, avec le même type de lien que la page Architecture (flux, authentification, administration, supervision, sauvegarde).
  - Un nœud intermédiaire absent est contourné, et le tracé se raccorde en s'animant.
  - Un flux ne s'affiche que si ses extrémités existent.
  - `unless` sert aux chemins de repli : sans bastion, l'administration part directement des postes et s'affiche en rouge.

Au survol d'un nœud, ses flux ressortent. La légende permet de masquer un type de flux.

Cette vue servira de support à la simulation d'attaque.

## Mode Simuler

L'onglet **Simuler** passe le schéma en vue réseau et masque les indicateurs. Les scénarios sont décrits dans `src/data/configurateur/attacks.ts`, et le moteur, une fonction pure, est dans `src/lib/configurateur/attack.ts`.

Chaque étape se joue sur un nœud de la vue réseau et confronte l'attaque à la configuration :

1. **Bloquée** : une défense de `blockers` est en place (toutes ses conditions). L'attaque s'arrête là.
2. **Détectée** : une défense de `detectors` est en place. L'attaque continue, mais le SOC la contient au bout d'un délai qui dépend de son niveau :

   | Niveau du SOC | Délai avant que l'attaque soit contenue |
   |---|---|
   | 24/7 | 1 étape |
   | Externalisé, heures ouvrées | 2 étapes |
   | Équipe informatique | 3 étapes |
   | Absent | Jamais |

3. **Franchie** dans les autres cas.

La simulation est volontairement déterministe : on voit exactement quelle brique change l'issue.

**Verdict.** Il est de trois types : bloquée, contenue, ou réussie. Une attaque réussie s'accompagne de son impact et de ce qui limite les dégâts (`aftermath`). Le verdict propose aussi « ce qui l'aurait arrêtée plus tôt » : pour les 3 premières étapes franchies, la défense manquante, avec son surcoût. Un clic l'applique (annulable) et relance la simulation.

**Scénarios.** Trois pour l'instant : rançongiciel par e-mail piégé, session volée avec virement détourné (AiTM), faille sur un service exposé.

| Profil | Rançongiciel | AiTM | Service exposé |
|---|---|---|---|
| TPE | réussie | réussie | réussie |
| PME | contenue (étape 5) | réussie | réussie |
| ETI | contenue (étape 4) | bloquée (étape 2) | bloquée (étape 1) |
| Hôpital | contenue (étape 4) | bloquée (étape 2) | bloquée (étape 3) |
| Collectivité | contenue (étape 5) | réussie | réussie |
| Grand groupe | bloquée (étape 1) | bloquée (étape 1) | bloquée (étape 1) |

## Repères (profils par défaut)

| Profil | Score | Cible | Coût annuel | ETP |
|---|---|---|---|---|
| TPE | 25 | 35 | 14 – 18 k€ | 0,2 |
| PME | 50 | 40 | 99 – 156 k€ | 0,9 |
| ETI | 68 | 55 | 0,8 – 1,2 M€ | 5,9 |
| Hôpital | 59 | 69 | 1,3 – 2,0 M€ | 10,4 |
| Collectivité | 40 | 59 | 230 – 376 k€ | 1,9 |
| Grand groupe | 100 | 76 | 13 – 24 M€ | 61 |

Les coûts incluent le personnel et l'infrastructure de base (réseau, serveurs), pas seulement la sécurité.

## Ajouter une brique

1. Ajouter un objet dans `BRICKS` (`bricks.ts`) avec ses 3 niveaux.
2. Ajouter son niveau dans chaque profil de `PRESETS`. Une brique absente d'un profil y est au niveau 0.
3. Ajouter ses prérequis éventuels dans `PREREQS`.

## Lots suivants

| Lot | Contenu |
|---|---|
| 2. Analyse | Recommandations, points de défaillance uniques (SPOF), couverture des référentiels, indice de dépendance hors UE, éditeurs donnés en exemples |
| 3. Projection | Comparaison avant / après, contrainte de budget, feuille de route, coût sur 3 et 5 ans, ROI |
| 4. Simulation et diffusion | Simulation d'attaque, lien avec la veille, partage par URL, export, bulles explicatives, deux vues, mode présentation |
