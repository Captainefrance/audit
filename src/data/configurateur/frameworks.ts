/**
 * Référentiels (mode Analyser) : lecture simplifiée.
 * Chaque exigence est traduite en niveaux minimaux de briques, avec la raison de ce choix (`why`).
 * Les mesures que le configurateur ne représente pas (sécurité physique, produits qualifiés) sont
 * listées sans critère. Ce n'est pas un audit de conformité ; voir docs/CONFIGURATEUR.md.
 */
import type { Level, Txt } from "../../lib/configurateur/types";

export interface Requirement {
  id: string;
  /** Repère dans le texte d'origine (article, numéro de mesure). */
  ref: string;
  title: Txt;
  /** Briques et niveaux minimaux ; absent = mesure hors du configurateur. */
  needs?: readonly { brick: string; min: Level }[];
  /** Pourquoi ces briques et ces niveaux traduisent l'exigence. */
  why?: Txt;
  /** Chapitre du référentiel (voir Framework.groups). */
  group?: string;
}

export interface Framework {
  id: string;
  name: Txt;
  source: Txt;
  url: string;
  /** Chapitres, dans l'ordre du texte. */
  groups?: readonly { id: string; title: Txt }[];
  items: readonly Requirement[];
}

const N = (...l: [string, Level][]) => l.map(([brick, min]) => ({ brick, min }));
type Row = [ref: string, title: string, needs: [string, Level][] | null, why?: string];
const rows = (group: string, list: Row[]): Requirement[] =>
  list.map(([ref, title, needs, why]) => ({
    id: ref, ref, group, title: { fr: title },
    ...(needs ? { needs: N(...needs) } : {}),
    ...(why ? { why: { fr: why } } : {}),
  }));

export const FRAMEWORKS: readonly Framework[] = [
  {
    id: "nis2",
    name: { fr: "NIS2" },
    source: { fr: "Directive (UE) 2022/2555, article 21, paragraphe 2 : mesures de gestion des risques." },
    url: "https://eur-lex.europa.eu/eli/dir/2022/2555/oj",
    items: rows("", [
      ["a", "Analyse des risques et politiques de sécurité", [["governance", 2]], "La directive attend une analyse de risques et une politique approuvée par la direction : c'est le niveau « RSSI, politique et analyse de risques » du pilotage."],
      ["b", "Gestion des incidents", [["logs", 2], ["siem", 2], ["soc", 1], ["crisis", 2]], "Traiter un incident suppose de le voir (journaux centralisés, corrélation), que quelqu'un suive les alertes, et un plan pour réagir et notifier dans les délais (24 h, 72 h)."],
      ["c", "Continuité d'activité, sauvegardes, reprise", [["backup", 2], ["pra", 2], ["crisis", 2]], "Sauvegardes externalisées, plan de reprise documenté et testé, cellule de crise : les trois volets cités par le texte."],
      ["d", "Sécurité de la chaîne d'approvisionnement", [["bastion", 2], ["remote", 2], ["accessReview", 2]], "Le risque fournisseur se joue surtout sur leurs accès : passage par un bastion, accès distant authentifié, comptes prestataires fermés à la fin du besoin."],
      ["e", "Sécurité de l'acquisition, du développement et de la maintenance, gestion des vulnérabilités", [["patch", 2], ["hardening", 1], ["inventory", 2]], "Corriger dans des délais tenus, partir d'installations durcies, et savoir ce qu'on possède pour ne pas oublier d'équipement."],
      ["f", "Évaluation de l'efficacité des mesures", [["governance", 3]], "Vérifier l'efficacité, c'est des audits et des tests réguliers par des tiers : le niveau le plus élevé du pilotage."],
      ["g", "Cyberhygiène et formation", [["awareness", 2], ["patch", 1]], "Formation régulière et exercices d'hameçonnage pour les personnes, mises à jour de base pour les machines."],
      ["h", "Cryptographie et chiffrement", [["encryption", 2]], "Chiffrement généralisé des postes, serveurs et sauvegardes, clés de secours gérées."],
      ["i", "Sécurité des ressources humaines, contrôle d'accès et gestion des actifs", [["idp", 2], ["accessReview", 2], ["inventory", 2], ["nac", 1]], "Arrivées et départs suivis, droits revus, annuaire durci, inventaire à jour et équipements inconnus tenus hors du réseau."],
      ["j", "Authentification multifacteur, communications sécurisées", [["mfa", 2], ["remote", 2]], "MFA généralisé (pas seulement les administrateurs) et accès distant chiffré et authentifié."],
    ]),
  },
  {
    id: "hygiene",
    name: { fr: "Hygiène ANSSI" },
    source: { fr: "Guide d'hygiène informatique de l'ANSSI : les 42 mesures, regroupées par chapitre." },
    url: "https://cyber.gouv.fr/publications/guide-dhygiene-informatique",
    groups: [
      { id: "I", title: { fr: "Sensibiliser et former" } },
      { id: "II", title: { fr: "Connaître le système d'information" } },
      { id: "III", title: { fr: "Authentifier et contrôler les accès" } },
      { id: "IV", title: { fr: "Sécuriser les postes" } },
      { id: "V", title: { fr: "Sécuriser le réseau" } },
      { id: "VI", title: { fr: "Sécuriser l'administration" } },
      { id: "VII", title: { fr: "Gérer le nomadisme" } },
      { id: "VIII", title: { fr: "Maintenir le système d'information à jour" } },
      { id: "IX", title: { fr: "Superviser, auditer, réagir" } },
      { id: "X", title: { fr: "Pour aller plus loin" } },
    ],
    items: [
      ...rows("I", [
        ["1", "Former les équipes opérationnelles à la sécurité", [["awareness", 2], ["governance", 1]], "Un référent qui porte le sujet et des formations régulières, au-delà de la charte."],
        ["2", "Sensibiliser les utilisateurs aux bonnes pratiques", [["awareness", 1]], "La charte et un rappel annuel suffisent au minimum demandé."],
        ["3", "Maîtriser les risques de l'infogérance", [["accessReview", 2], ["bastion", 1]], "Comptes du prestataire nominatifs, connus et fermés à la fin du contrat."],
      ]),
      ...rows("II", [
        ["4", "Identifier les informations et serveurs sensibles, tenir un schéma du réseau", [["inventory", 2]], "Inventaire automatique et cartographie des flux."],
        ["5", "Inventorier les comptes privilégiés", [["bastion", 1], ["idp", 2]], "Comptes d'administration séparés et nominatifs, secrets rangés dans un coffre."],
        ["6", "Organiser les arrivées, départs et changements de fonction", [["accessReview", 2]], "Procédure écrite, départs fermés sous 24 heures."],
        ["7", "N'autoriser sur le réseau que les équipements maîtrisés", [["nac", 2]], "Authentification 802.1X : un équipement inconnu n'obtient pas d'accès."],
      ]),
      ...rows("III", [
        ["8", "Identifier chaque personne, distinguer utilisateur et administrateur", [["idp", 2]], "Annuaire durci : comptes nominatifs, administration sur des comptes séparés."],
        ["9", "Attribuer les bons droits sur les ressources sensibles", [["accessReview", 2], ["dlp", 1]], "Partages cloisonnés par service et droits revus au moins une fois par an."],
        ["10", "Définir et vérifier des règles de mots de passe", [["idp", 2]], "Politique de mots de passe appliquée par l'annuaire."],
        ["11", "Protéger les mots de passe stockés", [["idp", 2], ["hardening", 1]], "Annuaire durci et serveurs configurés selon les guides (pas de secrets en clair)."],
        ["12", "Changer les identifiants par défaut", [["hardening", 1]], "Fait partie de tout guide de durcissement appliqué à l'installation."],
        ["13", "Privilégier l'authentification forte", [["mfa", 2]], "MFA pour tous, pas seulement pour les administrateurs."],
      ]),
      ...rows("IV", [
        ["14", "Appliquer un niveau de sécurité minimal à tout le parc", [["mdm", 2], ["edr", 1]], "Configuration poussée à tous les postes et antivirus partout."],
        ["15", "Se protéger des supports amovibles", [["mdm", 2]], "Le contrôle des périphériques passe par la gestion centralisée des postes."],
        ["16", "Gérer les politiques de sécurité de façon centralisée", [["mdm", 2]], "C'est la définition même du MDM."],
        ["17", "Activer le pare-feu local des postes", [["mdm", 2]], "Pare-feu local imposé par la configuration centrale."],
        ["18", "Chiffrer les données sensibles transmises par Internet", [["wan", 2], ["remote", 1]], "Liens entre sites chiffrés (IPsec) et accès distant par tunnel. Le chiffrement des disques ne protège pas ce qui circule."],
      ]),
      ...rows("V", [
        ["19", "Segmenter le réseau en zones cloisonnées", [["segmentation", 2]], "Zones séparées et filtrées entre elles."],
        ["20", "Sécuriser le Wi-Fi et séparer les usages", [["wifi", 2]], "Wi-Fi d'entreprise authentifié, réseau invités séparé."],
        ["21", "Utiliser des protocoles réseau sécurisés", [["hardening", 2]], "Les guides de durcissement coupent les protocoles en clair."],
        ["22", "Mettre en place une passerelle sécurisée d'accès à Internet", [["firewall", 2], ["webfilter", 1]], "Sortie unique filtrée par le pare-feu et un proxy."],
        ["23", "Cloisonner les services visibles depuis Internet", [["firewall", 2], ["segmentation", 2]], "Une DMZ isolée du réseau interne."],
        ["24", "Protéger la messagerie professionnelle", [["mailsec", 2]], "Filtrage antispam et antivirus, authentification des expéditeurs."],
        ["25", "Sécuriser les interconnexions avec les partenaires", [["firewall", 2], ["segmentation", 2]], "Interconnexions filtrées par le pare-feu et aboutissant dans une zone dédiée, pas sur le réseau interne."],
        ["26", "Contrôler l'accès aux salles serveurs et locaux techniques", null],
      ]),
      ...rows("VI", [
        ["27", "Interdire Internet depuis les postes d'administration", [["bastion", 2]], "Administration depuis le bastion, sans navigation."],
        ["28", "Administrer depuis un réseau dédié et cloisonné", [["bastion", 2], ["segmentation", 2]], "Zone d'administration séparée, accessible uniquement par le bastion."],
        ["29", "Limiter les droits d'administration sur les postes", [["mdm", 3]], "Droits d'administration retirés aux utilisateurs."],
      ]),
      ...rows("VII", [
        ["30", "Sécuriser physiquement les terminaux nomades", null],
        ["31", "Chiffrer les données des matériels perdables", [["encryption", 1]], "Disque des portables chiffré."],
        ["32", "Sécuriser la connexion des postes nomades", [["remote", 2]], "VPN avec authentification forte pour revenir au réseau."],
        ["33", "Adopter une politique pour les terminaux mobiles", [["mdm", 2]], "Téléphones et tablettes gérés, effaçables à distance."],
      ]),
      ...rows("VIII", [
        ["34", "Définir une politique de mise à jour", [["patch", 2]], "Correctifs déployés automatiquement, dans des délais suivis."],
        ["35", "Anticiper la fin de maintenance des logiciels", [["inventory", 2], ["patch", 2]], "Savoir quelles versions tournent pour remplacer avant la fin du support."],
      ]),
      ...rows("IX", [
        ["36", "Activer et configurer les journaux importants", [["logs", 2]], "Journaux centralisés et conservés."],
        ["37", "Définir et appliquer une politique de sauvegarde", [["backup", 2]], "Sauvegardes régulières avec copie externalisée."],
        ["38", "Procéder à des contrôles et audits réguliers", [["governance", 3]], "Audits et tests d'intrusion suivis d'actions correctives."],
        ["39", "Désigner un référent sécurité connu de tous", [["governance", 1]], "Une personne en charge, identifiée."],
        ["40", "Définir une procédure de gestion des incidents", [["crisis", 2]], "Rôles, contacts et communication préparés et exercés."],
      ]),
      ...rows("X", [
        ["41", "Mener une analyse de risques formelle", [["governance", 2]], "Risques identifiés et suivis, politique validée par la direction."],
        ["42", "Privilégier les produits et services qualifiés par l'ANSSI", null],
      ]),
    ],
  },
];
