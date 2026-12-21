# Configurateur d'infrastructure

Pages `/fr/configurateur/` et `/en/configurateur/`, dans le menu principal et le sitemap.

Trois modes : **Configurer**, **Analyser** et **Simuler**.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/data/configurateur/bricks.ts` | Catégories (couches) et briques, avec leurs 3 niveaux et leurs coûts |
| `src/data/configurateur/presets.ts` | Profils prêts à l'emploi, options du profil de risque, prérequis |
| `src/data/configurateur/topology.ts` | Nœuds, zones et flux de la vue réseau |
| `src/data/configurateur/attacks.ts` | Scénarios d'attaque |
| `src/data/configurateur/frameworks.ts` | Référentiels (NIS2, hygiène ANSSI en 42 mesures), avec la justification de chaque correspondance |
| `src/data/configurateur/en.ts` | Traduction anglaise des données, indexée par le texte français |
| `src/lib/configurateur/types.ts` | Types |
| `src/lib/configurateur/model.ts` | Coût, score, cible, prérequis (fonctions pures) |
| `src/lib/configurateur/layout.ts` | Placement adaptatif de la vue réseau |
| `src/lib/configurateur/route.ts` | Routage orthogonal des liens de la vue réseau |
| `src/lib/configurateur/attack.ts` | Moteur de simulation |
| `src/lib/configurateur/indicators.ts` | Résistance, reprise, point faible, référentiels, budget, feuille de route |
| `src/lib/configurateur/share.ts` | Lien de partage (encodage dans le fragment d'URL) |
| `src/lib/configurateur/i18n.ts` | Textes d'interface (français et anglais) |
| `src/scripts/configurateur/app.ts` | Interface |
| `src/scripts/configurateur/topology.ts` | Rendu SVG de la vue réseau |
| `src/scripts/configurateur/icons.ts` | Icônes des équipements de la vue réseau |
| `src/scripts/configurateur/pan.ts` | Zoom et déplacement au doigt |
| `src/scripts/configurateur/tour.ts` | Visite guidée |
| `src/styles/configurateur.css` | Styles et animations |
| `scripts/check-en.ts` | Contrôle de la traduction anglaise des données (`npm run check:en`) |
| `tests/configurateur.spec.ts` | Tests de fumée Playwright (`npm run test:e2e`) |

## Modèle

**11 couches** :

- 8 empilées : Périmètre, Réseau, Accès et identités, Postes, Serveurs, Données, Cloud et SaaS, Industriel (OT) ;
- 3 transverses : Supervision, Résilience, Organisation.

La couche Industriel n'existe que pour un profil avec ateliers : sinon elle est masquée, ses briques sont à 0 et ne comptent ni dans le score ni dans le coût.

**38 briques**, dont :

- Cloud et SaaS : tenant SaaS, sauvegarde SaaS, hébergement IaaS ;
- Industriel : passerelle IT/OT, détection OT ;
- Organisation : pilotage, sensibilisation, revue des droits, inventaire, gestion de crise.

Chacune a :

- un **niveau** : 0 absent, 1 basique, 2 standard, 3 avancé ;
- une **importance** dans sa couche : 1 utile, 2 importante, 3 essentielle ;
- des options selon la brique :
  - **redondance** : simple, doublé, doublé sur 2 sites ;
  - **hébergement** : sur site, cloud, service managé.

**Configuration** = taille (utilisateurs, sites), profil de risque (secteur, sensibilité des données, exposition à Internet, NIS2, part du cloud, ateliers industriels, exploitation infogérée), état de chaque brique, hypothèses (coût d'un ETP, durée d'amortissement).

Une configuration relue (stockage local ou lien de partage) passe par `normalize()`, qui valide chaque champ du profil et chaque niveau.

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
2. **Score de couche** : moyenne des contributions, pondérée par l'importance des briques. Pour la Résilience : 80 % ses briques + 20 % la part des équipements critiques doublés (doublé compte 0,75, 2 sites compte 1). Le WAN porte sa redondance dans son niveau (2 : secours 4G/5G = doublé, 3 : multi-opérateur = 2 sites) ; elle compte une fois, case cochée ou non. Poids volontairement faible : doubler protège d'une panne, pas d'un rançongiciel, qui se réplique. La fonction Rétablir compte 10 % de cette part.
3. **Score global** : moyenne des couches, pondérée par le profil de risque, **plafonnée à 95** (`SCORE_CAP`) : aucune configuration n'est invulnérable.

**Poids de base des couches** : 1, sauf Accès, Postes, Données, Industriel et Organisation à 1,2, et Serveurs et Cloud à 0,8.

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
| NIS2 (importante / essentielle) | Organisation + 0,2 / + 0,4 |
| Part du cloud | Cloud + 0,8 × c, Périmètre − 0,2 × c, Réseau − 0,2 × c |
| Industrie | Industriel + 0,3 |
| Exploitation infogérée | Accès + 0,2, Organisation + 0,2 |

`e`, `s` et `c` valent 0 si le niveau est faible, 0,5 s'il est moyen, 1 s'il est fort.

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
- segmentation en zones → switchs administrables **et** pare-feu nouvelle génération (des VLAN sans filtrage entre eux ne cloisonnent rien) ;
- bastion → zone d'administration cloisonnée ; inspection TLS → postes gérés ; VPN avec contrôle du poste → postes gérés ; site de secours tiède → WAN pro.

Les profils par défaut n'ont aucun prérequis manquant : une règle ajoutée doit être vérifiée sur chacun.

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
| Bande `top` | Internet, cloud, sites distants, télétravailleurs, attaquant |
| Bande `up` | En amont du lien d'accès : anti-DDoS de l'opérateur, passerelle de messagerie ; briques hébergées dans le cloud |
| Bande `edge` | Accès WAN |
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

**Style schéma réseau.** Chaque nœud est une icône d'équipement (`icons.ts`, dessins originaux, sans logo d'éditeur ; `NODE_ICON` associe un nœud à une icône), son nom dessous et son niveau en trois traits. La couleur de l'icône donne le niveau : contour pointillé au niveau 0, bleu de plus en plus soutenu du niveau 1 au niveau 3, gris pour les éléments fixes. La redondance dédouble l'icône. Les pastilles (EDR, MFA…) s'empilent à droite. Les zones ont un bandeau de titre ; un réseau non cloisonné est un seul cadre orange en pointillé.

**Liens.** Les tracés sont orthogonaux à coins arrondis (`route.ts`) : ils sortent sous un nœud et entrent par le haut, passent dans les couloirs entre bandes et rejoignent la colonne latérale par un tronc vertical. Chaque segment a toujours 6 points, pour que le tracé s'anime quand un nœud apparaît ou disparaît. Les flux applicatifs sont en trait plein, les autres types gardent leur pointillé.

**Flux** (`FLOWS`). Un flux est une suite de nœuds traversés, avec le même type de lien que la page Architecture : flux, authentification, administration, supervision, sauvegarde.

- Un nœud intermédiaire absent est contourné, et le tracé se raccorde en s'animant.
- `unless` sert aux chemins de repli : sans bastion, l'administration part directement des postes et s'affiche en rouge.
- `minLevel` conditionne un flux au niveau d'une brique : le Wi-Fi invités (sortie directe vers Internet) n'apparaît qu'à partir du Wi-Fi pro.
- Tout ce qui entre depuis Internet passe par l'anti-DDoS puis le lien d'accès ; les services exposés passent par le pare-feu avant le WAF et la DMZ.
- La messagerie entrante va vers le cloud quand il y en a (filtrage, puis boîte en ligne), sinon vers le serveur interne.

**Hébergement.** L'annuaire, les serveurs et les sauvegardes hébergés « cloud » quittent leur zone pour la bande `up`, à droite (`cloudX`). Une zone vidée se replie.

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
| **Résistance** | Scénarios bloqués, et en plus les contenus, contre le profil d'attaquant choisi | La cible appliquée au nombre de scénarios (au moins 1) ; une attaque contenue compte pour moitié |
| **Reprise** | Temps de reprise estimé, tiré de la sauvegarde, du plan de reprise et du site de secours | Selon le secteur, plafonné par NIS2 et la sensibilité |
| **Coût** | Coût annuel complet, par utilisateur et en ETP | Le budget, s'il est fixé (mode Analyser) |

Cliquer un indicateur ouvre « Comment c'est calculé » :

- les six fonctions du NIST CSF 2.0 pour la protection (Gouverner, Identifier, Protéger, Détecter, Réagir, Rétablir) ;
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

Deux étapes s'ajoutent entre le plan de reprise et le site de secours :

| Étape | Absent | Basique | Standard | Avancé |
|---|---|---|---|---|
| Reconstruction de l'annuaire (ajoutée, selon le niveau de l'annuaire) | + 5 – 10 j | + 3 – 7 j | + 1 – 3 j | + 6 – 12 h |
| Gestion de crise (coefficient) | — | × 0,95 | × 0,85 | × 0,7 |

Avec un site de secours, la durée ne descend pas sous la reconstruction de l'annuaire, réduite par la gestion de crise.

**Perte de données (RPO)**, affichée dans le détail : sans sauvegarde rien n'est récupérable ; basique 1 – 7 j ; standard 12 h – 1 j ; avancée 6 h – 1 j ; un site de secours tiède ramène à 1 – 6 h, actif-actif à quelques minutes.

Les plafonds s'appliquent en plus : 5 j pour une entité NIS2 importante, 3 j pour une entité essentielle, 5 j pour des données très sensibles.

**Aides.**

- *Point faible* : la fonction NIST CSF la plus faible, nommée en clair (Organisation, Connaissance du parc, Protection, Détection, Réaction aux incidents, Reprise après incident ; le nom NIST est en info-bulle), et la brique qui la relève au meilleur rapport gain / coût. Au survol, l'effet est prévisualisé ; au clic, la brique s'ouvre.
- *Référence* : épingle la configuration actuelle. Les écarts restent ensuite affichés à côté de chaque indicateur.
- *Survol d'un niveau ou d'une correction* : les indicateurs montrent l'écart avant d'appliquer.

## Mode Analyser

Il propose trois vues.

**Référentiels** (`src/data/configurateur/frameworks.ts`). On y trouve les mesures de NIS2 (article 21, § 2, points a à j) et les 42 mesures du guide d'hygiène de l'ANSSI, regroupées par chapitre (I à X).

- Chaque mesure déclare les niveaux de briques qui la couvrent (`needs`) et pourquoi (`why`), affiché sous la mesure.
- Les mesures organisationnelles sont mesurées par la couche Organisation (pilotage, sensibilisation, revue des droits, inventaire, crise).
- Trois mesures restent hors du configurateur : salles serveurs (26), sécurité physique des nomades (30), produits qualifiés (42).
- Un chapitre entièrement couvert est replié ; son compteur reste visible.
- Pour une mesure partielle ou manquante, « Mettre au niveau » ajoute le minimum, prérequis compris, avec son surcoût. L'effet est prévisualisé au survol.
- Au survol d'une mesure, les briques concernées ressortent sur le schéma.

C'est une lecture simplifiée de la part technique, pas un audit de conformité.

**Budget.** On fixe un budget annuel (mémorisé dans le navigateur). `optimize()` propose une configuration pas à pas :

1. au-dessus du budget, il retire d'abord ce qui protège le moins par euro ;
2. une fois sous le budget, il ajoute ce qui protège le plus par euro et tient dans la marge.

La valeur est le score de protection + 4 × la résistance (bloqués + moitié des contenus). Le calcul prend environ 10 à 20 ms. La proposition s'applique en un clic (annulable) ; ce n'est pas un optimum garanti. Une fois le budget fixé, l'indicateur Coût passe en vert ou en ambre.

**Feuille de route** (`roadmap()`). À chaque pas, la montée d'un niveau (prérequis compris) qui fait le plus progresser la valeur par euro annuel ; la valeur ajoute à la précédente la reprise (objectif atteint, durée). On s'arrête quand protection, résistance et reprise atteignent leur objectif, ou après 14 étapes. Les étapes sont rangées en trois phases :

1. *Rattraper* : tant que le score est sous la moitié du chemin vers la cible ;
2. *Atteindre la cible* : jusqu'à la cible ;
3. *Consolider* : résistance et reprise.

Chaque étape donne son gain (points, attaques arrêtées) et son surcoût ; le survol prévisualise l'effet cumulé ; « Appliquer jusqu'ici » applique les étapes jusqu'à la fin de la phase.

## Partage, export, comparaison

Depuis « Mes configurations » :

- **Lien de partage** : la configuration est encodée dans le fragment de l'URL (`#cfg=…`, JSON compact en base64url, `share.ts`). Rien n'est envoyé au serveur. À l'ouverture, elle remplace la configuration en cours (annulable) et le fragment disparaît de l'URL. Un lien collé dans une page déjà ouverte est pris en compte aussi.
- **Export PDF** : une synthèse imprimable (profil, indicateurs, couches et niveaux, scénarios, référentiels, feuille de route, lien de partage) est ajoutée à la page le temps de l'impression ; le navigateur en fait un PDF.
- **Comparer** : une version enregistrée face à la configuration en cours : les quatre indicateurs avec leur écart, et les briques dont le niveau diffère.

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

**Scénarios conditionnels** (`when`). Un scénario peut ne valoir que pour certains profils : il n'apparaît alors ni dans la liste ni dans l'indicateur Résistance. `scenariosFor(config)` donne la liste applicable.

**Techniques ATT&CK.** Chaque étape porte ses identifiants MITRE ATT&CK (`TECHNIQUES`, Enterprise, et ATT&CK for ICS pour l'atelier), cliquables dans le déroulé.

**Scénarios.** Ils sont dix :

- rançongiciel ;
- session volée avec virement détourné (AiTM) ;
- faille sur un service exposé ;
- compromission d'un prestataire ;
- portable volé ;
- malveillance interne ;
- déni de service ;
- mots de passe réutilisés ;
- arrêt de la production (profil avec ateliers) ;
- fuite depuis le cloud (part du cloud moyenne ou forte).

Résultats avec un attaquant opportuniste (B = bloquée, C = contenue, R = réussie) :

| Profil | Rançon. | AiTM | Exposé | Presta. | Portable | Interne | DDoS | Mots de passe | Production | Cloud |
|---|---|---|---|---|---|---|---|---|---|---|
| TPE | R | R | R | R | R | R | R | R | — | R |
| PME | C | B | R | B | B | R | R | B | — | R |
| ETI | C | B | B | B | B | C | B | B | C | C |
| Grand groupe | B | B | B | B | B | B | B | B | — | B |
| Hôpital | C | B | B | B | R | C | C | B | — | C |
| Collectivité | C | R | R | R | R | R | R | R | — | R |
| Industriel | B | R | B | B | R | R | R | B | C | — |
| Cabinet libéral | R | R | R | R | R | R | R | R | — | R |
| Start-up 100 % cloud | B | B | B | B | B | R | R | B | — | B |

« — » : scénario sans objet pour ce profil.

**Liens d'entrée.** `/fr/configurateur/?sim=<id>` ouvre directement la simulation d'un scénario. Ce lien est utilisé à deux endroits :

- à la fin du scénario AiTM du Labo (`configurator` dans `src/data/labo/aitm-bec.ts`) ;
- dans les brèves de la Veille qui déclarent `scenario: <id>` dans leur en-tête.

## Repères (profils par défaut)

| Profil | Score | Cible | Résistance (bloqués + contenus, opportuniste · très organisé) | Reprise | Perte de données | Coût annuel | ETP | NIS2 · Hygiène |
|---|---|---|---|---|---|---|---|---|
| TPE | 25 | 35 | 0+0/9 · 0+0/9 | 3 – 4 sem. | 1 – 7 j | 16 – 21 k€ | 0,2 | 0/10 · 3/39 |
| PME | 49 | 40 | 4+1/9 · 0+0/9 | 1 – 2 sem. | ≈ 1 j | 112 – 170 k€ | 1,1 | 2/10 · 18/39 |
| ETI | 66 | 55 | 6+4/10 · 0+0/10 | 1 – 3 j | < 6 h | 0,9 – 1,5 M€ | 8,1 | 9/10 · 37/39 |
| Grand groupe | 95 | 76 | 9+0/9 · 9+0/9 | < 8 h | < 1 h | 15 – 26 M€ | 76,5 | 10/10 · 39/39 |
| Hôpital | 58 | 69 | 5+4/9 · 0+0/9 | 1 – 3 j | < 6 h | 1,6 – 2,5 M€ | 13,2 | 4/10 · 28/39 |
| Collectivité | 39 | 59 | 0+1/9 · 0+0/9 | 1 – 2 sem. | ≈ 1 j | 251 – 397 k€ | 2,2 | 0/10 · 8/39 |
| Industriel | 46 | 50 | 5+1/9 · 0+0/9 | 1 – 2 sem. | ≈ 1 j | 349 – 500 k€ | 3,3 | 1/10 · 20/39 |
| Cabinet libéral | 20 | 46 | 0+0/9 · 0+0/9 | 1 – 3 sem. | ≈ 1 j | 10 – 16 k€ | 0,1 | 0/10 · 3/39 |
| Start-up 100 % cloud | 56 | 45 | 7+0/9 · 4+0/9 | 1 – 2 sem. | ≈ 1 j | 105 – 164 k€ | 1,0 | 3/10 · 23/39 |

Les coûts incluent le personnel et l'infrastructure de base (réseau, serveurs), pas seulement la sécurité.

## Intégration au site

- **Accueil** : le bouton secondaire et l'une des trois portes mènent au configurateur.
- **Menu et pied de page** : le configurateur y figure. Architecture n'y figure que si la page a du contenu (`architectureLive()` dans `src/lib/architecture.ts`).
- **Architecture** : sans contenu publié, `/architecture/` redirige vers le configurateur, et sort du sitemap.
- **Visite guidée** : à la première visite, trois bulles (`src/scripts/configurateur/tour.ts`) montrent le profil, une brique et l'onglet Simuler. Chaque bulle avance quand on fait l'action. Elle n'est montrée qu'une fois (`cfg:tour:v1`).
- **Mise en page** : deux colonnes (schéma, panneau de 380 px, 340 px sous 1280 px) ; une colonne sous 1200 px ; sous 700 px, les couches s'empilent et la page défile (le cadre ne garde une hauteur fixe que pour la vue réseau). Quand le cadre déborde, un fondu en bas le signale. En simulation sur téléphone, le schéma reste collé en haut et se recadre sur l'étape en cours.
- **Panneau d'une brique** : ses niveaux, ses options, puis « Rôle dans les attaques » : chaque étape de scénario où elle arrête ou repère l'attaque (face à l'attaquant choisi), à partir de quel niveau, avec quelles autres briques, et si c'est en place.
- **Chargement** : la vue Couches est rendue au build avec le profil par défaut, et le script la reprend telle quelle. Le panneau et les indicateurs arrivent avec le script.

## Ajouter une brique

1. Ajouter un objet dans `BRICKS` (`bricks.ts`) avec ses 3 niveaux.
2. Ajouter son niveau dans chaque profil de `PRESETS`. Une brique absente d'un profil y est au niveau 0.
3. Ajouter ses prérequis éventuels dans `PREREQS`.
4. Pour la vue réseau : un nœud dans `NODES` (avec son `slot`), ou une pastille sur un nœud existant.
5. Pour les indicateurs : sa part dans les fonctions NIST CSF (`FN_SHARE`, `indicators.ts`), et éventuellement une place dans `blockers` ou `detectors` d'un scénario, ou dans `needs` d'un référentiel.
6. Pour l'anglais : ses textes dans `EN` (`src/data/configurateur/en.ts`).

## Version anglaise

- **Interface** : le dictionnaire `en` de `i18n.ts` est typé comme le français ; une clé manquante ne compile pas.
- **Données** : `tx()` prend le champ `en` d'un texte s'il existe, sinon la traduction indexée par le texte français dans `EN`, sinon le français. Modifier un texte français sans mettre `EN` à jour le fait donc retomber en français dans la version anglaise : à vérifier à chaque modification de données.
- **Formats** : montants « €145k » en anglais, « 145 k€ » en français.
- **Pluriels** : dans les gabarits, `{n|singulier|pluriel}` accorde selon la valeur de `n` (1 : singulier), par exemple `{n} étape{n||s}`.
- **Contrôle** : `npm run check:en` liste les textes français sans traduction (échec) et les entrées de `EN` qui ne correspondent plus à rien (texte français modifié). Les termes identiques dans les deux langues (EDR, SIEM…) sont déclarés tels quels dans `EN`.

## Tests

`npm run build && npm run test:e2e` : chargement sans erreur ni débordement, couches qui tiennent dans le cadre à 1440×900, changement de niveau, vue réseau, simulation jusqu'au verdict, lien de partage, version anglaise ; sur bureau et sur mobile. Un serveur `astro preview` déjà lancé est réutilisé (d'où la reconstruction avant). Pour utiliser un Chromium déjà installé : `PW_CHROMIUM=/chemin/vers/chrome`.

## Pistes non retenues pour l'instant

- Coût sur 3 et 5 ans.
- Mode présentation.
- Comparaison de deux versions enregistrées entre elles (aujourd'hui : une version face à la configuration en cours).
