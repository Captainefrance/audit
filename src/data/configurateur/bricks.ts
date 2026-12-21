/**
 * Catégories et briques du configurateur.
 *
 * Coûts : ordres de grandeur indicatifs (prix publics constatés en France, 2026, hors remises),
 * pour une lecture pédagogique. `perUser` et `perSite` sont multipliés par la taille de
 * l'entreprise ; `fte` est donné pour 100 utilisateurs et mis à l'échelle (voir model.ts).
 * Ajouter une brique : un objet dans BRICKS, puis son niveau dans chaque profil (presets.ts).
 */
import type { BrickDef, CategoryDef, CostSpec, LevelDef } from "../../lib/configurateur/types";

const L = (name: string, desc: string, cost: CostSpec = {}): LevelDef => ({
  name: { fr: name },
  desc: { fr: desc },
  cost,
});

export const CATEGORIES: readonly CategoryDef[] = [
  { id: "perimeter", name: { fr: "Périmètre" }, summary: { fr: "Ce qui filtre les échanges avec Internet." }, weight: 1 },
  { id: "network", name: { fr: "Réseau" }, summary: { fr: "Le transport interne et son découpage en zones." }, weight: 1 },
  { id: "access", name: { fr: "Accès et identités" }, summary: { fr: "Qui se connecte, comment, avec quels droits." }, weight: 1.2 },
  { id: "endpoint", name: { fr: "Postes" }, summary: { fr: "Les ordinateurs et téléphones des utilisateurs." }, weight: 1.2 },
  { id: "servers", name: { fr: "Serveurs" }, summary: { fr: "Où tournent les applications." }, weight: 0.8 },
  { id: "data", name: { fr: "Données" }, summary: { fr: "Ce qu'on protège en dernier ressort." }, weight: 1.2 },
  { id: "cloud", name: { fr: "Cloud et SaaS" }, summary: { fr: "La messagerie, les fichiers et les applications hébergés hors des murs." }, weight: 0.8 },
  { id: "ot", name: { fr: "Industriel (OT)" }, summary: { fr: "Les automates et la supervision des ateliers." }, weight: 1.2, onlyOt: true },
  { id: "monitoring", name: { fr: "Supervision" }, summary: { fr: "Voir ce qui se passe et réagir." }, weight: 1, transverse: true },
  { id: "resilience", name: { fr: "Résilience" }, summary: { fr: "Tenir et redémarrer après un incident." }, weight: 1, transverse: true },
  { id: "governance", name: { fr: "Organisation" }, summary: { fr: "Les personnes, les règles et les habitudes : sans elles, les outils ne servent qu'à moitié." }, weight: 1.2, transverse: true },
];

export const BRICKS: readonly BrickDef[] = [
  // ------------------------------------------------------------------ périmètre
  {
    id: "firewall",
    category: "perimeter",
    name: { fr: "Pare-feu" },
    short: { fr: "Pare-feu" },
    role: { fr: "Filtre les flux entre Internet et le réseau interne, et entre zones internes." },
    weight: 3,
    redundancy: true,
    hosting: ["onprem", "managed"],
    examples: ["Stormshield", "Fortinet", "Palo Alto Networks", "pfSense"],
    levels: [
      L("UTM d'entrée de gamme", "Filtrage de base, règles larges, peu de visibilité. Une box opérateur seule ne compte pas : elle traduit les adresses, elle ne filtre pas.", { capex: { perSite: [800, 2500] }, opex: { perSite: [200, 600] }, fte: 0.05 }),
      L("Pare-feu nouvelle génération", "Filtrage par application et par utilisateur, mises à jour de signatures.", { capex: { perSite: [5000, 15000] }, opex: { perSite: [1500, 5000] }, fte: 0.15 }),
      L("NGFW + IPS + inspection TLS", "Détecte et bloque les intrusions, y compris dans le trafic chiffré.", { capex: { perSite: [20000, 60000] }, opex: { perSite: [6000, 18000] }, fte: 0.3 }),
    ],
  },
  {
    id: "mailsec",
    category: "perimeter",
    name: { fr: "Filtrage de la messagerie" },
    short: { fr: "Filtrage mail" },
    role: { fr: "Arrête l'hameçonnage et les pièces jointes piégées, premier vecteur d'attaque." },
    weight: 3,
    hosting: ["cloud"],
    examples: ["Vade", "Proofpoint", "Microsoft Defender for Office 365"],
    levels: [
      L("Antispam inclus, domaine authentifié", "Le filtrage fourni avec la messagerie ; SPF, DKIM et DMARC publiés dans le DNS (gratuit) pour qu'on ne puisse pas usurper votre domaine.", { opex: { perUser: [0, 3] } }),
      L("Passerelle avancée", "Analyse des liens au clic et des pièces jointes en bac à sable.", { opex: { perUser: [10, 25] }, fte: 0.05 }),
      L("Anti-hameçonnage avancé", "Détection de l'usurpation d'identité et des domaines sosies, signalement en un clic.", { opex: { perUser: [25, 45] }, fte: 0.1 }),
    ],
  },
  {
    id: "webfilter",
    category: "perimeter",
    name: { fr: "Filtrage web" },
    short: { fr: "Filtrage web" },
    role: { fr: "Empêche les postes de joindre des sites malveillants." },
    weight: 1,
    hosting: ["cloud", "onprem"],
    examples: ["Cisco Umbrella", "Olfeo", "Zscaler"],
    levels: [
      L("Filtrage DNS", "Bloque les domaines malveillants connus.", { opex: { perUser: [1, 4] } }),
      L("Proxy web", "Filtre par catégorie, analyse les téléchargements.", { opex: { perUser: [10, 25] }, fte: 0.05 }),
      L("SSE (proxy + contrôle du cloud)", "Même protection au bureau et en télétravail, contrôle des applications cloud.", { opex: { perUser: [30, 60] }, fte: 0.1 }),
    ],
  },
  {
    id: "waf",
    category: "perimeter",
    name: { fr: "Pare-feu applicatif (WAF)" },
    short: { fr: "WAF" },
    role: { fr: "Protège les sites et applications exposés sur Internet." },
    weight: 2,
    hosting: ["cloud", "onprem"],
    examples: ["Cloudflare", "F5", "OVHcloud"],
    levels: [
      L("Règles de base", "Règles génériques contre les attaques web courantes.", { opex: { fixed: [600, 2400] } }),
      L("WAF réglé et suivi", "Règles adaptées à l'application, alertes analysées.", { opex: { fixed: [5000, 20000] }, fte: 0.05 }),
      L("WAF + protection des API et anti-robots", "Couvre les API et les attaques automatisées.", { opex: { fixed: [20000, 80000] }, fte: 0.15 }),
    ],
  },
  {
    id: "ddos",
    category: "perimeter",
    name: { fr: "Protection anti-DDoS" },
    short: { fr: "Anti-DDoS" },
    role: { fr: "Garde les services en ligne face à une saturation volontaire." },
    weight: 1,
    hosting: ["cloud"],
    levels: [
      L("Protection de l'opérateur", "Absorbe les attaques simples, sans engagement.", { opex: { fixed: [0, 1200] } }),
      L("Service anti-DDoS", "Atténuation à la demande, avec engagement de service.", { opex: { fixed: [3000, 12000] }, fte: 0.02 }),
      L("Protection permanente + CDN", "Trafic toujours filtré, contenus distribués.", { opex: { fixed: [15000, 60000] }, fte: 0.05 }),
    ],
  },

  // ------------------------------------------------------------------ réseau
  {
    id: "wan",
    category: "network",
    name: { fr: "Accès Internet et liens entre sites" },
    short: { fr: "Accès WAN" },
    role: { fr: "Relie chaque site à Internet et aux autres sites." },
    weight: 1,
    redundancy: true,
    levels: [
      L("Une box par site", "Lien unique grand public. Entre sites, au mieux un VPN monté sur la box.", { opex: { perSite: [600, 1500] } }),
      L("Fibre pro + secours 4G/5G, VPN entre sites", "Engagement de rétablissement, bascule automatique, sites reliés par des tunnels chiffrés (IPsec) montés sur les pare-feu.", { opex: { perSite: [3000, 8000] }, fte: 0.03 }),
      L("SD-WAN multi-opérateur", "Plusieurs liens pilotés, trafic chiffré entre sites.", { capex: { perSite: [2000, 6000] }, opex: { perSite: [8000, 20000] }, fte: 0.1 }),
    ],
  },
  {
    id: "switch",
    category: "network",
    name: { fr: "Commutateurs (switchs)" },
    short: { fr: "Switchs" },
    role: { fr: "Raccordent les postes et serveurs ; conditionnent le découpage du réseau." },
    weight: 2,
    redundancy: true,
    levels: [
      L("Switchs non administrables", "Branchés tels quels : impossible de séparer des zones.", { capex: { perUser: [15, 30] } }),
      L("Switchs administrables", "VLAN, supervision des ports.", { capex: { perUser: [60, 120] }, opex: { perUser: [5, 12] }, fte: 0.1 }),
      L("Cœur de réseau + contrôle des ports", "Architecture hiérarchique, ports authentifiés.", { capex: { perUser: [150, 280] }, opex: { perUser: [15, 30] }, fte: 0.25 }),
    ],
  },
  {
    id: "segmentation",
    category: "network",
    name: { fr: "Segmentation du réseau" },
    short: { fr: "Segmentation" },
    role: { fr: "Cloisonne le réseau pour qu'une intrusion ne se propage pas partout." },
    weight: 3,
    levels: [
      L("Invités séparés", "Seul le réseau invités est isolé.", { capex: { fixed: [0, 1000] }, fte: 0.02 }),
      L("Zones métier + DMZ + réseau d'admin", "Serveurs, postes, administration et services exposés séparés.", { capex: { fixed: [2000, 8000] }, fte: 0.1 }),
      L("Microsegmentation", "Chaque application n'échange qu'avec ce qui lui est nécessaire.", { opex: { perUser: [20, 50] }, fte: 0.3 }),
    ],
  },
  {
    id: "wifi",
    category: "network",
    name: { fr: "Wi-Fi" },
    short: { fr: "Wi-Fi" },
    role: { fr: "Accès sans fil des collaborateurs et des visiteurs." },
    weight: 1,
    levels: [
      L("Bornes grand public, clé partagée", "Un mot de passe commun, rarement changé.", { capex: { perSite: [150, 500] } }),
      L("Wi-Fi pro, invités séparés", "Bornes gérées, réseau invités isolé.", { capex: { perSite: [1500, 5000] }, opex: { perSite: [300, 900] }, fte: 0.05 }),
      L("Wi-Fi d'entreprise authentifié", "Connexion par identité, détection des bornes pirates.", { capex: { perSite: [5000, 15000] }, opex: { perSite: [1000, 3000] }, fte: 0.1 }),
    ],
  },
  {
    id: "nac",
    category: "network",
    name: { fr: "Contrôle d'accès au réseau (NAC)" },
    short: { fr: "NAC" },
    role: { fr: "Décide quel équipement a le droit de se brancher, et où." },
    weight: 1,
    levels: [
      L("Ports inutilisés coupés", "Prises réseau désactivées par défaut, équipements connus listés. De la configuration, sans licence.", { fte: 0.05 }),
      L("Authentification 802.1X", "Seuls les équipements connus accèdent au réseau.", { capex: { fixed: [5000, 15000] }, opex: { perUser: [8, 20] }, fte: 0.1 }),
      L("NAC + conformité du poste", "Un poste non à jour est mis en quarantaine.", { opex: { perUser: [15, 35] }, fte: 0.2 }),
    ],
  },

  // ------------------------------------------------------------------ accès et identités
  {
    id: "idp",
    category: "access",
    name: { fr: "Annuaire et identités" },
    short: { fr: "Annuaire" },
    role: { fr: "Source des comptes et des droits. Sa compromission donne les clés de tout le SI." },
    weight: 3,
    hosting: ["onprem", "cloud"],
    examples: ["Active Directory", "Microsoft Entra ID", "Okta"],
    levels: [
      L("Annuaire par défaut", "Comptes et droits jamais revus, administrateurs nombreux.", { opex: { perUser: [0, 5] }, fte: 0.05 }),
      L("Annuaire durci", "Comptes d'administration séparés, politique de mots de passe appliquée.", { opex: { perUser: [5, 15] }, fte: 0.15 }),
      L("Gestion des identités (IAM) en tiers", "Cycle de vie automatisé, administration cloisonnée par niveaux.", { opex: { perUser: [20, 45] }, fte: 0.4 }),
    ],
  },
  {
    id: "mfa",
    category: "access",
    name: { fr: "Authentification multifacteur (MFA)" },
    short: { fr: "MFA" },
    role: { fr: "Un mot de passe volé ne suffit plus pour se connecter." },
    weight: 3,
    hosting: ["cloud"],
    levels: [
      L("Code par SMS ou application", "Sur la messagerie et l'accès distant.", { opex: { perUser: [0, 4] } }),
      L("MFA sur toutes les applications", "Notification avec code de correspondance, accès conditionnel.", { opex: { perUser: [3, 8] }, fte: 0.03 }),
      L("Clés FIDO2", "Résiste à l'hameçonnage, même aux attaques par relais (AiTM).", { capex: { perUser: [40, 70] }, opex: { perUser: [3, 8] }, fte: 0.08 }),
    ],
  },
  {
    id: "remote",
    category: "access",
    name: { fr: "Accès distant" },
    short: { fr: "Accès distant" },
    role: { fr: "Permet le télétravail sans exposer le réseau interne." },
    weight: 2,
    hosting: ["onprem", "cloud"],
    levels: [
      L("VPN par mot de passe", "Tout le réseau est accessible une fois connecté.", { opex: { perUser: [0, 5] } }),
      L("VPN + MFA + contrôle du poste", "Seuls les postes de l'entreprise se connectent.", { opex: { perUser: [8, 20] }, fte: 0.05 }),
      L("ZTNA (accès par application)", "Chaque application est ouverte individuellement, selon l'identité et l'état du poste.", { opex: { perUser: [40, 90] }, fte: 0.1 }),
    ],
  },
  {
    id: "bastion",
    category: "access",
    name: { fr: "Accès à privilèges (bastion, PAM)" },
    short: { fr: "Bastion / PAM" },
    role: { fr: "Fait passer toute l'administration par un point unique, contrôlé et enregistré." },
    weight: 2,
    hosting: ["onprem", "cloud"],
    examples: ["Wallix", "CyberArk", "Teleport"],
    levels: [
      L("Comptes admin nominatifs + coffre-fort", "Pas encore de bastion : chaque administrateur a son compte, les secrets sont rangés.", { opex: { fixed: [500, 3000] }, fte: 0.03 }),
      L("Bastion d'administration", "Sessions tracées et enregistrées.", { capex: { fixed: [8000, 25000] }, opex: { fixed: [3000, 10000] }, fte: 0.15 }),
      L("PAM complet", "Droits accordés à la demande, mots de passe changés automatiquement.", { opex: { fixed: [25000, 80000], perUser: [2, 6] }, fte: 0.3 }),
    ],
  },

  // ------------------------------------------------------------------ postes
  {
    id: "edr",
    category: "endpoint",
    name: { fr: "Protection des postes (EDR)" },
    short: { fr: "EDR" },
    role: { fr: "Détecte et stoppe un logiciel malveillant ou un attaquant sur un poste." },
    weight: 3,
    hosting: ["cloud"],
    examples: ["HarfangLab", "CrowdStrike", "Microsoft Defender for Endpoint"],
    levels: [
      L("Antivirus classique", "Signatures de logiciels connus.", { opex: { perUser: [15, 30] } }),
      L("EDR", "Analyse des comportements, isolement du poste à distance.", { opex: { perUser: [45, 80] }, fte: 0.1 }),
      L("XDR, réponse automatisée", "Corrèle postes, messagerie et identités, réagit seul aux cas connus.", { opex: { perUser: [80, 140] }, fte: 0.2 }),
    ],
  },
  {
    id: "patch",
    category: "endpoint",
    name: { fr: "Correctifs et vulnérabilités" },
    short: { fr: "Correctifs" },
    role: { fr: "Ferme les failles connues avant qu'elles ne soient exploitées." },
    weight: 3,
    levels: [
      L("Mises à jour laissées aux utilisateurs", "Pas de suivi, retards fréquents.", { fte: 0.05 }),
      L("Correctifs centralisés", "Déploiement piloté, suivi du taux de mise à jour.", { opex: { perUser: [10, 25] }, fte: 0.1 }),
      L("Correctifs + scan de vulnérabilités continu", "Délais de correction tenus selon la gravité.", { opex: { perUser: [25, 50] }, fte: 0.2 }),
    ],
  },
  {
    id: "mdm",
    category: "endpoint",
    name: { fr: "Gestion des postes et mobiles" },
    short: { fr: "Gestion des postes" },
    role: { fr: "Impose une configuration sûre et identique à tous les appareils." },
    weight: 1,
    hosting: ["cloud"],
    levels: [
      L("Gestion manuelle", "Chaque poste est installé à la main.", { fte: 0.15 }),
      L("Gestion centralisée (MDM)", "Configuration poussée à distance, effacement en cas de perte.", { opex: { perUser: [40, 80] }, fte: 0.1 }),
      L("MDM + durcissement imposé", "Droits d'administration retirés, disque chiffré, applications contrôlées.", { opex: { perUser: [60, 110] }, fte: 0.15 }),
    ],
  },

  // ------------------------------------------------------------------ serveurs
  {
    id: "compute",
    category: "servers",
    name: { fr: "Hébergement des serveurs" },
    short: { fr: "Serveurs" },
    role: { fr: "Fait tourner les applications métier." },
    weight: 2,
    redundancy: true,
    hosting: ["onprem", "cloud", "managed"],
    levels: [
      L("Quelques serveurs physiques", "Un service par machine, peu de marge.", { capex: { fixed: [3000, 8000], perUser: [20, 40] }, fte: 0.2 }),
      L("Virtualisation", "Machines virtuelles, ressources partagées.", { capex: { fixed: [15000, 40000], perUser: [40, 80] }, opex: { perUser: [15, 30] }, fte: 0.3 }),
      L("Cluster ou cloud géré", "Bascule automatique en cas de panne d'un serveur.", { capex: { perUser: [80, 150] }, opex: { perUser: [40, 80] }, fte: 0.5 }),
    ],
  },
  {
    id: "hardening",
    category: "servers",
    name: { fr: "Durcissement des serveurs" },
    short: { fr: "Durcissement" },
    role: { fr: "Retire ce qui est inutile et ferme les configurations par défaut." },
    weight: 2,
    levels: [
      L("Configuration par défaut", "Installation standard, services inutiles actifs.", { fte: 0.02 }),
      L("Guides de durcissement appliqués", "Référentiels ANSSI ou CIS appliqués à l'installation.", { fte: 0.15 }),
      L("Conformité vérifiée en continu", "Les écarts sont détectés et corrigés automatiquement.", { opex: { perUser: [5, 12] }, fte: 0.2 }),
    ],
  },

  // ------------------------------------------------------------------ données
  {
    id: "backup",
    category: "data",
    name: { fr: "Sauvegardes" },
    short: { fr: "Sauvegardes" },
    role: { fr: "La dernière ligne de défense face à un rançongiciel." },
    weight: 3,
    hosting: ["onprem", "cloud", "managed"],
    examples: ["Veeam", "Atempo", "Rubrik"],
    levels: [
      L("Disque ou NAS local", "Une copie sur place, souvent chiffrée avec le reste en cas d'attaque.", { capex: { fixed: [500, 2500] }, fte: 0.05 }),
      L("Règle 3-2-1", "Trois copies, deux supports, une hors site.", { capex: { fixed: [3000, 12000] }, opex: { perUser: [8, 20] }, fte: 0.1 }),
      L("Copie immuable hors ligne, restaurations testées", "Impossible à effacer par un attaquant, reprise vérifiée.", { capex: { fixed: [10000, 40000] }, opex: { perUser: [15, 35] }, fte: 0.2 }),
    ],
  },
  {
    id: "encryption",
    category: "data",
    name: { fr: "Chiffrement" },
    short: { fr: "Chiffrement" },
    role: { fr: "Rend les données illisibles en cas de vol de matériel ou de copie." },
    weight: 2,
    levels: [
      L("Portables chiffrés", "Le disque des ordinateurs portables est chiffré.", { fte: 0.02 }),
      L("Postes, serveurs et sauvegardes", "Chiffrement généralisé, clés de secours rangées.", { opex: { perUser: [2, 6] }, fte: 0.05 }),
      L("Gestion des clés dédiée (KMS/HSM)", "Clés maîtrisées, séparées des données.", { capex: { fixed: [15000, 50000] }, opex: { fixed: [5000, 15000] }, fte: 0.1 }),
    ],
  },
  {
    id: "dlp",
    category: "data",
    name: { fr: "Prévention des fuites (DLP)" },
    short: { fr: "DLP" },
    role: { fr: "Repère et bloque la sortie de données sensibles." },
    weight: 1,
    levels: [
      L("Partages cloisonnés", "Partages de fichiers séparés par service, accès par groupe.", { fte: 0.05 }),
      L("Classification + règles sur la messagerie", "Les documents sensibles sont marqués, leur envoi contrôlé.", { opex: { perUser: [15, 35] }, fte: 0.1 }),
      L("DLP complet", "Postes, cloud et messagerie couverts.", { opex: { perUser: [40, 80] }, fte: 0.25 }),
    ],
  },

  // ------------------------------------------------------------------ supervision
  {
    id: "logs",
    category: "monitoring",
    name: { fr: "Journalisation" },
    short: { fr: "Journaux" },
    role: { fr: "Garde la trace de ce qui s'est passé, pour détecter et enquêter." },
    weight: 2,
    levels: [
      L("Journaux locaux", "Conservés quelques jours sur chaque machine.", { fte: 0.02 }),
      L("Journaux centralisés", "Collectés en un point, horodatés.", { capex: { fixed: [2000, 8000] }, opex: { perUser: [3, 8] }, fte: 0.1 }),
      L("Centralisés, conservés un an, protégés", "Intégrité garantie, durée adaptée aux enquêtes.", { opex: { perUser: [8, 18] }, fte: 0.15 }),
    ],
  },
  {
    id: "siem",
    category: "monitoring",
    name: { fr: "SIEM" },
    short: { fr: "SIEM" },
    role: { fr: "Corrèle les journaux pour faire émerger les attaques." },
    weight: 2,
    hosting: ["cloud", "onprem"],
    examples: ["Sekoia.io", "Splunk", "Microsoft Sentinel", "Wazuh"],
    levels: [
      L("Alertes simples", "Quelques règles sur les journaux.", { opex: { fixed: [1000, 4000] }, fte: 0.05 }),
      L("SIEM avec règles de détection", "Scénarios d'attaque connus couverts.", { opex: { fixed: [10000, 25000], perUser: [10, 25] }, fte: 0.3 }),
      L("SIEM + SOAR", "Réponses automatisées aux alertes courantes.", { opex: { fixed: [40000, 100000], perUser: [20, 45] }, fte: 0.6 }),
    ],
  },
  {
    id: "soc",
    category: "monitoring",
    name: { fr: "Centre de surveillance (SOC)" },
    short: { fr: "SOC" },
    role: { fr: "Des personnes qui lisent les alertes et réagissent." },
    weight: 3,
    hosting: ["managed"],
    levels: [
      L("Alertes suivies par l'équipe informatique", "Pas d'analystes dédiés : les alertes sont vues en heures ouvrées, quand quelqu'un a le temps.", { fte: 0.2 }),
      L("SOC externalisé, heures ouvrées", "Analystes dédiés en journée.", { opex: { fixed: [20000, 50000], perUser: [10, 25] }, fte: 0.1 }),
      L("SOC 24/7", "Surveillance et réponse jour et nuit.", { opex: { fixed: [60000, 150000], perUser: [25, 60] }, fte: 0.3 }),
    ],
  },
  {
    id: "ndr",
    category: "monitoring",
    name: { fr: "Détection réseau (NDR)" },
    short: { fr: "NDR" },
    role: { fr: "Repère les déplacements d'un attaquant dans le réseau." },
    weight: 1,
    levels: [
      L("Analyse des flux (NetFlow)", "Volumes et destinations du trafic interne suivis, balayages visibles.", { opex: { fixed: [0, 2000] }, fte: 0.03 }),
      L("Sonde de détection (IDS)", "Signatures d'attaques sur le trafic interne.", { capex: { fixed: [5000, 15000] }, opex: { fixed: [2000, 6000] }, fte: 0.1 }),
      L("NDR comportemental", "Détecte les anomalies sans signature.", { opex: { fixed: [20000, 60000], perUser: [5, 12] }, fte: 0.2 }),
    ],
  },

  // ------------------------------------------------------------------ résilience
  {
    id: "pra",
    category: "resilience",
    name: { fr: "Plan de reprise (PRA/PCA)" },
    short: { fr: "Plan de reprise" },
    role: { fr: "Savoir quoi redémarrer, dans quel ordre, et en combien de temps." },
    weight: 3,
    levels: [
      L("Procédures écrites", "Un document existe, jamais testé.", { fte: 0.03 }),
      L("PRA testé chaque année", "Objectifs de reprise définis, test annuel.", { opex: { fixed: [3000, 12000] }, fte: 0.1 }),
      L("Reprise orchestrée, testée deux fois par an", "Bascule et restauration automatisées, durées mesurées.", { opex: { fixed: [15000, 40000] }, fte: 0.2 }),
    ],
  },
  {
    id: "drsite",
    category: "resilience",
    name: { fr: "Site de secours" },
    short: { fr: "Site de secours" },
    role: { fr: "Un second lieu pour faire tourner le SI si le premier est perdu." },
    weight: 2,
    hosting: ["managed", "cloud"],
    levels: [
      L("Reprise à froid", "Les sauvegardes peuvent être restaurées ailleurs, en jours.", { opex: { perUser: [5, 15] } }),
      L("Site de secours tiède", "Infrastructure prête, reprise en quelques heures.", { opex: { fixed: [15000, 40000], perUser: [20, 40] }, fte: 0.1 }),
      L("Actif-actif", "Les deux sites tournent en permanence, bascule immédiate.", { capex: { perUser: [80, 150] }, opex: { perUser: [40, 80] }, fte: 0.3 }),
    ],
  },

  // ------------------------------------------------------------------ cloud et SaaS
  {
    id: "saas",
    category: "cloud",
    name: { fr: "Sécurité du tenant SaaS (Microsoft 365, Google)" },
    short: { fr: "Tenant SaaS" },
    role: { fr: "La messagerie et les fichiers en ligne sont la première cible : leurs réglages décident de qui entre et de ce qui sort." },
    weight: 3,
    hosting: ["cloud"],
    examples: ["Microsoft Entra ID", "Microsoft Defender for Cloud Apps", "Google Workspace"],
    levels: [
      L("Réglages par défaut", "MFA des administrateurs, partage externe ouvert, journaux d'audit non suivis.", { fte: 0.02 }),
      L("Tenant durci", "Accès conditionnel, partage externe limité, protocoles anciens coupés, audit activé.", { opex: { perUser: [3, 8] }, fte: 0.08 }),
      L("Posture surveillée (SSPM)", "Écarts de configuration et règles de messagerie suspectes détectés en continu.", { opex: { perUser: [8, 20] }, fte: 0.15 }),
    ],
  },
  {
    id: "saasBackup",
    category: "cloud",
    name: { fr: "Sauvegarde du SaaS" },
    short: { fr: "Sauvegarde SaaS" },
    role: { fr: "L'éditeur garantit sa disponibilité, pas vos données : une suppression ou un chiffrement se répliquent." },
    weight: 2,
    hosting: ["cloud"],
    examples: ["Veeam", "Acronis", "Afi"],
    levels: [
      L("Corbeille et rétention natives", "Quelques semaines de rattrapage, sans copie indépendante.", { fte: 0.01 }),
      L("Sauvegarde tierce", "Messagerie, fichiers et équipes copiés chez un autre fournisseur.", { opex: { perUser: [2, 5] }, fte: 0.03 }),
      L("Sauvegarde tierce immuable, restaurations testées", "Copies impossibles à effacer, restauration vérifiée.", { opex: { perUser: [4, 9] }, fte: 0.05 }),
    ],
  },
  {
    id: "cloudSec",
    category: "cloud",
    name: { fr: "Sécurité de l'hébergement cloud (IaaS)" },
    short: { fr: "Cloud IaaS" },
    role: { fr: "Rôles, stockages et réseaux du cloud : une erreur de réglage suffit à exposer des données." },
    weight: 2,
    hosting: ["cloud"],
    examples: ["Wiz", "Microsoft Defender for Cloud", "Prisma Cloud"],
    levels: [
      L("Comptes et rôles de base", "Accès root protégé, rôles larges, peu de contrôle.", { fte: 0.03 }),
      L("Bonnes pratiques appliquées (CIS)", "Rôles au plus juste, stockages privés par défaut, journaux centralisés.", { opex: { fixed: [3000, 12000] }, fte: 0.1 }),
      L("CSPM / CNAPP", "Dérives de configuration et chemins d'attaque détectés en continu.", { opex: { fixed: [15000, 60000], perUser: [2, 6] }, fte: 0.2 }),
    ],
  },

  // ------------------------------------------------------------------ industriel
  {
    id: "otSeg",
    category: "ot",
    name: { fr: "Cloisonnement IT / OT" },
    short: { fr: "Passerelle IT/OT" },
    role: { fr: "Empêche une attaque du réseau de bureau d'atteindre les automates." },
    weight: 3,
    redundancy: true,
    examples: ["Stormshield SNi", "Fortinet Rugged", "Seclab"],
    levels: [
      L("VLAN séparé", "Les ateliers ont leur réseau, mais les flux restent largement ouverts.", { capex: { perSite: [500, 2000] }, fte: 0.03 }),
      L("Pare-feu industriel + zone tampon", "Seuls les flux utiles passent, par une zone d'échange entre IT et OT.", { capex: { perSite: [6000, 18000] }, opex: { perSite: [800, 2500] }, fte: 0.1 }),
      L("Flux unidirectionnels, télémaintenance via bastion", "Diode pour la remontée des données, intervenants externes encadrés.", { capex: { perSite: [20000, 60000] }, opex: { perSite: [2000, 6000] }, fte: 0.2 }),
    ],
  },
  {
    id: "otMon",
    category: "ot",
    name: { fr: "Détection industrielle" },
    short: { fr: "Détection OT" },
    role: { fr: "Voir ce qui se passe sur les automates, sans perturber la production." },
    weight: 2,
    examples: ["Nozomi Networks", "Claroty", "Cisco Cyber Vision"],
    levels: [
      L("Inventaire des automates", "On sait quels équipements tournent et dans quelle version.", { fte: 0.05 }),
      L("Sonde passive des protocoles industriels", "Commandes anormales et nouveaux équipements repérés.", { capex: { perSite: [15000, 40000] }, opex: { perSite: [3000, 8000] }, fte: 0.15 }),
      L("Sonde + SOC formé à l'OT", "Alertes industrielles traitées par des analystes qui les comprennent.", { capex: { perSite: [15000, 40000] }, opex: { perSite: [8000, 20000] }, fte: 0.3 }),
    ],
  },

  // ------------------------------------------------------------------ organisation
  {
    id: "governance",
    category: "governance",
    name: { fr: "Pilotage de la sécurité" },
    short: { fr: "Pilotage" },
    role: { fr: "Quelqu'un décide, priorise et vérifie : sans pilote, les outils s'accumulent sans cohérence." },
    weight: 3,
    levels: [
      L("Référent sécurité à temps partiel", "Une personne en charge, sans politique écrite.", { fte: 0.1 }),
      L("RSSI, politique et analyse de risques", "Politique de sécurité validée par la direction, risques identifiés et suivis.", { fte: 0.5 }),
      L("Audits et tests d'intrusion réguliers", "Mesures vérifiées par des tiers, indicateurs suivis en comité.", { opex: { fixed: [15000, 60000] }, fte: 0.8 }),
    ],
  },
  {
    id: "awareness",
    category: "governance",
    name: { fr: "Sensibilisation des utilisateurs" },
    short: { fr: "Sensibilisation" },
    role: { fr: "Un utilisateur qui reconnaît un piège et le signale vaut une alerte de plus." },
    weight: 3,
    examples: ["Mantra", "Conscio", "KnowBe4"],
    levels: [
      L("Charte et rappel annuel", "Les règles sont écrites, rarement relues.", { fte: 0.02 }),
      L("Formations et faux hameçonnages réguliers", "Campagnes de test, signalement en un clic.", { opex: { perUser: [8, 20] }, fte: 0.05 }),
      L("Programme continu et mesuré", "Contenus adaptés aux métiers, taux de signalement suivi, réflexe acquis.", { opex: { perUser: [15, 35] }, fte: 0.1 }),
    ],
  },
  {
    id: "accessReview",
    category: "governance",
    name: { fr: "Gestion des accès (arrivées, départs, revues)" },
    short: { fr: "Revue des droits" },
    role: { fr: "Les droits suivent les personnes : un compte de partant ou de prestataire oublié est une porte ouverte." },
    weight: 2,
    levels: [
      L("Départs traités à la main", "Les comptes sont fermés quand on y pense.", { fte: 0.02 }),
      L("Procédure et revue annuelle", "Départs fermés sous 24 h, droits revus une fois par an.", { fte: 0.08 }),
      L("Revues trimestrielles, accès temporaires", "Droits revus par les responsables, accès prestataires ouverts à la demande et clos ensuite.", { opex: { perUser: [3, 10] }, fte: 0.15 }),
    ],
  },
  {
    id: "inventory",
    category: "governance",
    name: { fr: "Inventaire et cartographie" },
    short: { fr: "Inventaire" },
    role: { fr: "On ne protège pas ce qu'on ignore : services exposés oubliés, serveurs fantômes, flux inconnus." },
    weight: 2,
    levels: [
      L("Liste tenue à la main", "Un tableur, souvent en retard.", { fte: 0.03 }),
      L("Inventaire automatique + cartographie", "Équipements découverts automatiquement, flux et dépendances dessinés.", { opex: { perUser: [2, 6] }, fte: 0.08 }),
      L("Surface d'attaque suivie en continu", "Actifs exposés sur Internet découverts et rapprochés de l'inventaire.", { opex: { fixed: [8000, 30000] }, fte: 0.12 }),
    ],
  },
  {
    id: "crisis",
    category: "governance",
    name: { fr: "Gestion de crise et réponse à incident" },
    short: { fr: "Gestion de crise" },
    role: { fr: "Le jour de l'attaque, savoir qui décide, qui appeler et quoi couper fait gagner des jours." },
    weight: 2,
    levels: [
      L("Contacts d'urgence connus", "Numéros de l'assureur, du prestataire et de l'ANSSI notés quelque part.", { fte: 0.01 }),
      L("Plan de crise et exercice annuel", "Cellule de crise désignée, rôles et communication préparés.", { opex: { fixed: [3000, 12000] }, fte: 0.05 }),
      L("Contrat de réponse à incident, exercices réguliers", "Équipe d'intervention mobilisable en quelques heures, crises simulées plusieurs fois par an.", { opex: { fixed: [15000, 50000] }, fte: 0.1 }),
    ],
  },
];

export const BRICK_BY_ID = new Map(BRICKS.map((b) => [b.id, b]));
export const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
export const bricksOf = (cat: string) => BRICKS.filter((b) => b.category === cat);
