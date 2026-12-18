# Configurateur d'infrastructure

Page `/fr/configurateur/`, dans le menu principal et le sitemap. Disponible en français ; `/en/configurateur/` affiche la version française avec un bandeau.

Trois modes : **Configurer**, **Analyser** et **Simuler**.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/data/configurateur/bricks.ts` | Catégories (couches) et briques, avec leurs 3 niveaux et leurs coûts |
| `src/data/configurateur/presets.ts` | Profils prêts à l'emploi, options du profil de risque, prérequis |
| `src/data/configurateur/topology.ts` | Nœuds, zones et flux de la vue réseau |
| `src/data/configurateur/attacks.ts` | Scénarios d'attaque |
| `src/data/configurateur/frameworks.ts` | Référentiels (NIS2, hygiène ANSSI) |
| `src/lib/configurateur/types.ts` | Types |
| `src/lib/configurateur/model.ts` | Coût, score, cible, prérequis (fonctions pures) |
| `src/lib/configurateur/layout.ts` | Placement adaptatif de la vue réseau |
| `src/lib/configurateur/attack.ts` | Moteur de simulation |
| `src/lib/configurateur/indicators.ts` | Résistance, reprise, point faible, référentiels, budget |
| `src/lib/configurateur/i18n.ts` | Textes d'interface |
| `src/scripts/configurateur/app.ts` | Interface |
| `src/scripts/configurateur/topology.ts` | Rendu SVG de la vue réseau |
| `src/scripts/configurateur/pan.ts` | Zoom et déplacement au doigt |
| `src/scripts/configurateur/tour.ts` | Visite guidée |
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

Le bouton **Couches / Réseau**, en haut à droite du schéma, bascule entre les deux vues. Le choix est mémorisé dans le navigateur. Les briques glissent d'une vue à l'autre (animation FLIP). Le bouton plein écran agrandit le schéma et le panneau.

La vue réseau est une topologie SVG. Tout est déclaré dans `src/data/configurateur/topology.ts`, et le placement est calculé dans `src/lib/configurateur/layout.ts`.

**Placement adaptatif.** Seul ce qui est en place est dessiné :

- un nœud de brique apparaît si son niveau est supérieur à 0 ;
- « Télétravailleurs » apparaît s'il y a des utilisateurs distants ;
- « Autres sites » apparaît à partir de 2 sites ;
- « Services exposés » apparaît si l'exposition n'est pas faible, ou s'il y a un WAF ou un anti-DDoS.

Les nœuds déclarent un emplacement (`slot`) et non une position fixe :

| Emplacement | Contenu |
|---|---|
| Bande `top` | Internet, sites distants, télétravailleurs, attaquant |
| Bande `edge` | Messagerie, accès WAN, anti-DDoS |
| Bande `perim` | Accès distant, filtrage web, pare-feu, WAF |
| Bande `core` | NDR, commutateurs |
| Zones | Utilisateurs, serveurs, DMZ, administration, données |
| Colonne `side` | Journaux, SIEM, SOC, site de secours |

À chaque changement, les positions sont recalculées :

- une bande vide se replie ;
- une zone prend la taille de son contenu ;
- la colonne latérale se cale à droite du contenu.

Le cadre (`viewBox`) suit en 600 ms. Il ne descend pas sous 940 × 420.

**Zones.** Elles n'apparaissent séparément qu'à partir de la segmentation « standard ». En dessous, toutes se fondent en un seul « réseau interne, non cloisonné ».

**Flux** (`FLOWS`). Un flux est une suite de nœuds traversés, avec le même type de lien que la page Architecture : flux, authentification, administration, supervision, sauvegarde.

- Un nœud intermédiaire absent est contourné, et le tracé se raccorde en s'animant.
- `unless` sert aux chemins de repli : sans bastion, l'administration part directement des postes et s'affiche en rouge.

**Lecture.**

- Au survol d'un nœud, ses flux ressortent et une infobulle donne son niveau, son coût et l'éventuel prérequis manquant.
- La légende est repliée derrière le bouton « ? ».
- Les postes et les sites distants s'empilent selon leur nombre.

**Petit écran.** Le schéma tient entier dans le cadre. On pince ou on touche deux fois pour zoomer, puis on glisse pour se déplacer (`src/scripts/configurateur/pan.ts`). Sans zoom, le défilement de la page reste libre.

## Indicateurs

Le bandeau sous le schéma affiche quatre indicateurs, calculés dans `src/lib/configurateur/indicators.ts`. Leur règle de couleur :

- vert quand l'objectif est atteint ;
- ambre en dessous, jamais rouge ;
- le texte dit toujours l'état, la couleur ne le porte jamais seule.

| Indicateur | Ce qu'il mesure | Objectif |
|---|---|---|
| **Protection** | Score sur 100, avec les repères TPE, PME, ETI et Groupe | La cible du profil de risque |
| **Résistance** | Scénarios d'attaque arrêtés (bloqués ou contenus), contre le profil d'attaquant choisi | La cible appliquée au nombre de scénarios (au moins 1) |
| **Reprise** | Temps de reprise estimé, tiré de la sauvegarde, du plan de reprise et du site de secours | Selon le secteur, plafonné par NIS2 et la sensibilité |
| **Coût** | Coût annuel complet, par utilisateur et en ETP | Le budget, s'il est fixé (mode Analyser) |

Cliquer un indicateur ouvre « Comment c'est calculé » :

- fonctions NIST pour la protection ;
- liste des scénarios pour la résistance ;
- détail du calcul pour la reprise ;
- répartition du coût par couche, en barres triées, plus lisibles qu'un anneau à 8 parts.

**Temps de reprise.**

| Sauvegarde | Base | Plan de reprise (coefficient) | Site de secours (si sauvegarde ≥ standard) |
|---|---|---|---|
| Absente | 30 – 60 j | basique × 0,85 | — |
| Basique | 21 – 28 j | standard × 0,6 | standard : 1 – 2 j |
| Standard | 7 – 14 j | avancé × 0,4 | avancé : 2 – 4 h |
| Avancée | 3 – 5 j | | |

| Secteur | Objectif |
|---|---|
| Services | 14 j |
| Commerce, industrie, public | 7 j |
| Santé | 3 j |
| Finance | 2 j |

Les plafonds s'appliquent en plus : 5 j pour une entité NIS2 importante, 3 j pour une entité essentielle, 5 j pour des données très sensibles.

**Aides.**

- *Point faible* : la fonction NIST la plus faible, et la brique qui la relève au meilleur rapport gain / coût. Au survol, l'effet est prévisualisé ; au clic, la brique s'ouvre.
- *Référence* : épingle la configuration actuelle. Les écarts restent ensuite affichés à côté de chaque indicateur.
- *Survol d'un niveau ou d'une correction* : les indicateurs montrent l'écart avant d'appliquer.

## Mode Analyser

Il propose deux vues.

**Référentiels** (`src/data/configurateur/frameworks.ts`). On y trouve les mesures de NIS2 (article 21, § 2, points a à j) et du guide d'hygiène de l'ANSSI (chapitres I à IX).

- Chaque mesure déclare les niveaux de briques qui la couvrent (`needs`).
- Les mesures purement organisationnelles sont signalées comme hors du configurateur.
- Pour une mesure partielle ou manquante, « Mettre au niveau » ajoute le minimum, prérequis compris, avec son surcoût. L'effet est prévisualisé au survol.
- Au survol d'une mesure, les briques concernées ressortent sur le schéma.

C'est une lecture simplifiée de la part technique, pas un audit de conformité.

**Budget.** On fixe un budget annuel (mémorisé dans le navigateur). `optimize()` propose une configuration pas à pas :

1. au-dessus du budget, il retire d'abord ce qui protège le moins par euro ;
2. une fois sous le budget, il ajoute ce qui protège le plus par euro et tient dans la marge.

La valeur est le score de protection + 4 × le nombre de scénarios arrêtés. Le calcul prend environ 10 à 20 ms. La proposition s'applique en un clic (annulable) ; ce n'est pas un optimum garanti. Une fois le budget fixé, l'indicateur Coût passe en vert ou en ambre.

## Mode Simuler

L'onglet **Simuler** passe le schéma en vue réseau et réduit les indicateurs. Les scénarios sont décrits dans `src/data/configurateur/attacks.ts`. Le moteur, une fonction pure, est dans `src/lib/configurateur/attack.ts`.

Chaque étape se joue sur un nœud de la vue réseau et confronte l'attaque à la configuration :

1. **Bloquée** : une défense de `blockers` est en place (toutes ses conditions). L'attaque s'arrête là, sauf si l'étape a un plan B.
2. **Détectée** : une défense de `detectors` est en place. L'attaque continue, mais le SOC la contient au bout d'un délai qui dépend de son niveau :

   | Niveau du SOC | Délai avant que l'attaque soit contenue |
   |---|---|
   | 24/7 | 1 étape |
   | Externalisé, heures ouvrées | 2 étapes |
   | Équipe informatique | 3 étapes |
   | Absent | Jamais |

3. **Franchie** dans les autres cas.

**Plan B** (`alt`). Une étape bloquée peut être retentée une fois par scénario, par un autre chemin. Par exemple, un e-mail piégé arrêté devient un site piégé. Le pivot s'affiche en gris sur le schéma et est marqué « ↳ » dans la liste.

**Profil d'attaquant.** Il est mémorisé et s'applique aussi à l'indicateur Résistance.

| Profil | Effet |
|---|---|
| Opportuniste | Niveaux tels qu'écrits dans le scénario |
| Ciblé | Il faut un niveau de plus pour bloquer |
| Très organisé | Seul le niveau avancé bloque, les détecteurs demandent un niveau de plus, le SOC réagit une étape plus tard |

**Déroulé.**

- Vitesse ×1, ×2 ou ×4 (mémorisée).
- Les nœuds d'un scénario sont affichés en pointillé s'ils sont absents.
- Le récapitulatif liste le chemin parcouru, et chaque étape survolée s'allume sur le schéma.
- Le verdict propose « ce qui l'aurait arrêtée plus tôt » : la défense manquante, avec son surcoût. Un clic l'applique (annulable) et relance la simulation.

La simulation est volontairement déterministe : on voit exactement quelle brique change l'issue.

**Scénarios.** Ils sont huit :

- rançongiciel ;
- session volée avec virement détourné (AiTM) ;
- faille sur un service exposé ;
- compromission d'un prestataire ;
- portable volé ;
- malveillance interne ;
- déni de service ;
- mots de passe réutilisés.

Résultats avec un attaquant opportuniste (B = bloquée, C = contenue, R = réussie) :

| Profil | Rançon. | AiTM | Exposé | Presta. | Portable | Interne | DDoS | Mots de passe |
|---|---|---|---|---|---|---|---|---|
| TPE | R | R | R | R | R | R | R | R |
| PME | C | R | R | B | B | R | R | B |
| ETI | C | B | B | B | B | C | B | B |
| Grand groupe | B | B | B | B | B | B | B | B |
| Hôpital | C | B | B | B | R | C | C | B |
| Collectivité | C | R | R | R | R | R | R | R |
| Industriel | B | R | B | B | R | R | R | B |
| Cabinet libéral | R | R | R | R | R | R | R | R |
| Start-up 100 % cloud | B | B | B | B | B | R | R | B |

**Liens d'entrée.** `/fr/configurateur/?sim=<id>` ouvre directement la simulation d'un scénario. Ce lien est utilisé à deux endroits :

- à la fin du scénario AiTM du Labo (`configurator` dans `src/data/labo/aitm-bec.ts`) ;
- dans les brèves de la Veille qui déclarent `scenario: <id>` dans leur en-tête.

## Repères (profils par défaut)

| Profil | Score | Cible | Résistance (opportuniste / très organisé) | Reprise | Coût annuel | ETP | NIS2 · Hygiène |
|---|---|---|---|---|---|---|---|
| TPE | 25 | 35 | 0/8 · 0/8 | ≈ 3 sem. | 14 – 18 k€ | 0,2 | 0/7 · 0/8 |
| PME | 50 | 40 | 4/8 · 0/8 | 1 – 2 sem. | 99 – 156 k€ | 0,9 | 2/7 · 4/8 |
| ETI | 68 | 55 | 8/8 · 0/8 | 1 – 2 j | 0,8 – 1,2 M€ | 5,9 | 7/7 · 8/8 |
| Grand groupe | 100 | 76 | 8/8 · 8/8 | < 4 h | 13 – 24 M€ | 61 | 7/7 · 8/8 |
| Hôpital | 59 | 69 | 7/8 · 0/8 | 1 – 2 j | 1,3 – 2,0 M€ | 10,4 | 4/7 · 5/8 |
| Collectivité | 40 | 59 | 1/8 · 0/8 | 1 – 2 sem. | 230 – 376 k€ | 1,9 | 0/7 · 0/8 |
| Industriel | 50 | 50 | 4/8 · 0/8 | ≈ 1 sem. | 273 – 411 k€ | 2,5 | 2/7 · 2/8 |
| Cabinet libéral | 21 | 46 | 0/8 · 0/8 | 1 – 2 sem. | 9 – 15 k€ | 0,1 | 0/7 · 0/8 |
| Start-up 100 % cloud | 50 | 45 | 6/8 · 4/8 | 1 – 2 sem. | 85 – 132 k€ | 0,8 | 3/7 · 5/8 |

Les coûts incluent le personnel et l'infrastructure de base (réseau, serveurs), pas seulement la sécurité.

## Intégration au site

- **Accueil** : le bouton secondaire et l'une des trois portes mènent au configurateur.
- **Menu et pied de page** : le configurateur y figure. Architecture n'y figure que si la page a du contenu (`architectureLive()` dans `src/lib/architecture.ts`).
- **Architecture** : sans contenu publié, `/architecture/` redirige vers le configurateur, et sort du sitemap.
- **Visite guidée** : à la première visite, trois bulles (`src/scripts/configurateur/tour.ts`) montrent le profil, une brique et l'onglet Simuler. Chaque bulle avance quand on fait l'action. Elle n'est montrée qu'une fois (`cfg:tour:v1`).
- **Chargement** : la vue Couches est rendue au build avec le profil par défaut, et le script la reprend telle quelle. Le panneau et les indicateurs arrivent avec le script.

## Ajouter une brique

1. Ajouter un objet dans `BRICKS` (`bricks.ts`) avec ses 3 niveaux.
2. Ajouter son niveau dans chaque profil de `PRESETS`. Une brique absente d'un profil y est au niveau 0.
3. Ajouter ses prérequis éventuels dans `PREREQS`.
4. Pour la vue réseau : un nœud dans `NODES` (avec son `slot`), ou une pastille sur un nœud existant.
5. Pour les indicateurs : sa part dans les fonctions NIST (`FN_SHARE`, `indicators.ts`), et éventuellement une place dans `blockers` ou `detectors` d'un scénario, ou dans `needs` d'un référentiel.

## Pistes non retenues pour l'instant

- Version anglaise (prévue après la version française).
- Comparaison de deux configurations côte à côte, feuille de route, coût sur 3 et 5 ans.
- Partage par URL, export, mode présentation.
