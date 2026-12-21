/**
 * Scénarios d'attaque du configurateur (mode Simuler).
 *
 * Chaque étape se déroule sur un nœud de la vue réseau (`at`, voir topology.ts) et confronte
 * l'attaque à la configuration :
 * - `blockers` : si l'une des défenses est en place (toutes ses conditions), l'attaque s'arrête là ;
 * - `detectors` : si l'une est en place, l'attaque est repérée ; le SOC la contient ensuite
 *   d'autant plus vite que son niveau est élevé (voir lib/configurateur/attack.ts).
 * Déterministe à dessein : on voit exactement quelle brique change l'issue.
 */
import type { Config, Level, Txt } from "../../lib/configurateur/types";

export interface Defense {
  /** Toutes ces briques au niveau indiqué au minimum. */
  all: readonly { brick: string; min: Level }[];
  why: Txt;
}

export interface AttackStep {
  id: string;
  /** Nœud de la vue réseau où se joue l'étape. */
  at: string;
  title: Txt;
  /** Ce que fait l'attaquant si rien ne l'arrête. */
  passed: Txt;
  blockers?: readonly Defense[];
  detectors?: readonly Defense[];
  /** Second recours si l'étape est bloquée : l'attaquant change d'angle (une fois par scénario). */
  alt?: AttackStep;
}

export interface Scenario {
  id: string;
  title: Txt;
  summary: Txt;
  basedOn: Txt;
  steps: readonly AttackStep[];
  /** Conséquence si l'attaque va au bout. */
  impact: Txt;
  /** Ce qui limite les dégâts une fois l'attaque réussie. */
  aftermath?: readonly Defense[];
  /** Scénario pertinent seulement pour ce profil (atelier industriel, cloud…). */
  when?: (c: Config) => boolean;
}

/** Scénarios qui s'appliquent à cette configuration. */
export const scenariosFor = (c: Config) => SCENARIOS.filter((s) => !s.when || s.when(c));

const D = (why: string, ...all: [string, Level][]): Defense => ({ all: all.map(([brick, min]) => ({ brick, min })), why: { fr: why } });

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "ransomware",
    title: { fr: "Rançongiciel par e-mail piégé" },
    summary: { fr: "Une pièce jointe ouvre la porte, l'attaquant prend l'annuaire, détruit les sauvegardes puis chiffre tout." },
    basedOn: { fr: "le déroulé type des rançongiciels documenté par l'ANSSI" },
    steps: [
      {
        id: "mail", at: "mailsec",
        title: { fr: "E-mail piégé" },
        passed: { fr: "Une fausse facture avec pièce jointe arrive dans les boîtes de réception." },
        blockers: [D("La passerelle détecte la pièce jointe malveillante dans son bac à sable.", ["mailsec", 3])],
        detectors: [D("Un destinataire formé reconnaît la fausse facture et la signale.", ["awareness", 2])],
        alt: {
          id: "drive-by", at: "webfilter",
          title: { fr: "Plan B : site piégé" },
          passed: { fr: "L'e-mail est bloqué ; l'attaquant pousse un lien vers un site compromis par SMS, et le poste télécharge la charge." },
          blockers: [D("Le filtrage web bloque le site compromis.", ["webfilter", 2])],
        },
      },
      {
        id: "exec", at: "postes",
        title: { fr: "Ouverture de la pièce jointe" },
        passed: { fr: "Un utilisateur ouvre le document : un logiciel malveillant s'installe sur son poste." },
        blockers: [
          D("L'EDR reconnaît le comportement malveillant et isole le poste.", ["edr", 3]),
          D("Les postes durcis interdisent les macros et les exécutables non approuvés.", ["mdm", 3]),
        ],
        detectors: [D("L'EDR lève une alerte sur un comportement suspect.", ["edr", 2])],
      },
      {
        id: "privesc", at: "idp",
        title: { fr: "Vol d'identifiants, prise de l'annuaire" },
        passed: { fr: "L'attaquant récupère un compte d'administration et prend le contrôle de l'annuaire." },
        blockers: [D("L'administration cloisonnée par niveaux : aucun compte à privilèges ne traîne sur les postes.", ["idp", 3])],
        detectors: [D("Le SIEM repère l'usage anormal d'un compte d'administration.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "lateral", at: "compute",
        title: { fr: "Déplacement vers les serveurs" },
        passed: { fr: "Depuis le poste, l'attaquant atteint tous les serveurs : le réseau est à plat." },
        blockers: [
          D("Microsegmentation : le poste ne peut joindre aucun serveur directement.", ["segmentation", 3]),
          D("Zones séparées et administration uniquement via le bastion.", ["segmentation", 2], ["bastion", 2]),
        ],
        detectors: [D("La détection réseau repère des connexions inhabituelles entre zones.", ["ndr", 2])],
      },
      {
        id: "backup", at: "backup",
        title: { fr: "Destruction des sauvegardes" },
        passed: { fr: "Les sauvegardes, joignables depuis le réseau, sont effacées." },
        blockers: [D("Copie immuable hors ligne : impossible à effacer.", ["backup", 3])],
        detectors: [D("Le SIEM alerte sur la suppression massive de sauvegardes.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "encrypt", at: "compute",
        title: { fr: "Chiffrement" },
        passed: { fr: "Serveurs et postes sont chiffrés, une rançon est demandée." },
        detectors: [D("L'EDR détecte le chiffrement massif de fichiers.", ["edr", 2])],
      },
    ],
    impact: { fr: "Activité arrêtée. Sans sauvegarde exploitable, la reconstruction prend des semaines." },
    aftermath: [
      D("Sauvegardes intactes : restauration possible.", ["backup", 3]),
      D("Plan de reprise testé : l'ordre de redémarrage est connu.", ["pra", 2]),
      D("Site de secours : l'activité repart en quelques heures.", ["drsite", 2], ["backup", 3]),
      D("Cellule de crise et équipe d'intervention prêtes : décisions prises dans l'heure.", ["crisis", 2]),
    ],
  },
  {
    id: "aitm",
    title: { fr: "Session volée, virement détourné" },
    summary: { fr: "Une fausse page de connexion relaie le MFA, l'attaquant s'installe dans la messagerie et détourne un paiement." },
    basedOn: { fr: "les campagnes d'hameçonnage par relais (AiTM) suivies d'une fraude au virement" },
    steps: [
      {
        id: "mail", at: "mailsec",
        title: { fr: "Lien de connexion piégé" },
        passed: { fr: "Un e-mail « document partagé » mène vers une fausse page de connexion." },
        blockers: [D("La protection anti-hameçonnage reconnaît la page piégée au clic.", ["mailsec", 3])],
        detectors: [D("Un destinataire formé signale l'e-mail ; il est retiré des autres boîtes.", ["awareness", 2])],
      },
      {
        id: "click", at: "postes",
        title: { fr: "Visite de la fausse page" },
        passed: { fr: "L'utilisateur clique et saisit son mot de passe sur la page relais." },
        blockers: [D("Le filtrage web bloque le domaine, créé la veille.", ["webfilter", 2])],
      },
      {
        id: "relay", at: "idp",
        title: { fr: "Relais du MFA, vol de la session" },
        passed: { fr: "La page relaie aussi le code MFA : l'attaquant récupère le jeton de session." },
        blockers: [
          D("Clé FIDO2 : elle refuse de s'authentifier sur un faux domaine.", ["mfa", 3]),
          D("Accès conditionnel : seuls les appareils gérés de l'entreprise peuvent se connecter.", ["idp", 3], ["mdm", 2]),
          D("Tenant durci : accès conditionnel sur l'appareil, jeton de session lié au poste.", ["saas", 2], ["mdm", 2]),
        ],
        detectors: [
          D("Le SIEM repère une connexion depuis un pays inhabituel.", ["logs", 2], ["siem", 2]),
          D("La surveillance du tenant signale une connexion à risque.", ["saas", 3]),
        ],
      },
      {
        id: "mailbox", at: "cloudApps",
        title: { fr: "Installation dans la messagerie" },
        passed: { fr: "L'attaquant lit les échanges et crée une règle qui masque les réponses." },
        detectors: [
          D("Le SIEM alerte sur la création d'une règle de transfert suspecte.", ["siem", 2]),
          D("La surveillance du tenant détecte la règle de messagerie suspecte.", ["saas", 3]),
        ],
      },
      {
        id: "fraud", at: "postes",
        title: { fr: "Faux changement de RIB" },
        passed: { fr: "Il connaît les échanges avec un fournisseur : depuis un domaine sosie, il envoie à la comptabilité un « nouveau RIB » pour la prochaine facture." },
        blockers: [D("La comptabilité applique la procédure : tout changement de RIB est confirmé par un appel au numéro déjà connu du fournisseur.", ["awareness", 2])],
      },
    ],
    impact: { fr: "Un paiement fournisseur part sur le compte de l'attaquant. Rarement récupérable après 48 heures." },
  },
  {
    id: "exposed",
    title: { fr: "Faille sur un service exposé" },
    summary: { fr: "Une vulnérabilité connue sur un service en ligne sert de porte d'entrée, puis les données sortent." },
    basedOn: { fr: "l'exploitation de vulnérabilités publiées sur des équipements et applications exposés" },
    steps: [
      {
        id: "exploit", at: "dmz",
        title: { fr: "Exploitation d'une faille connue" },
        passed: { fr: "Un robot exploite une vulnérabilité publiée il y a trois semaines." },
        blockers: [
          D("Le WAF bloque la tentative d'exploitation.", ["waf", 2]),
          D("Le correctif était déjà appliqué, dans les délais.", ["patch", 3]),
          D("Service exposé connu de l'inventaire et corrigé dans le mois.", ["inventory", 3], ["patch", 2]),
        ],
        alt: {
          id: "vpn-flaw", at: "remote",
          title: { fr: "Plan B : faille de l'accès distant" },
          passed: { fr: "Le site est protégé ; l'attaquant vise l'équipement VPN, lui aussi exposé et pas à jour." },
          blockers: [D("Accès par application (ZTNA) : aucun équipement VPN exposé à attaquer.", ["remote", 3])],
        },
      },
      {
        id: "persist", at: "dmz",
        title: { fr: "Accès persistant" },
        passed: { fr: "L'attaquant dépose une porte dérobée sur le serveur." },
        blockers: [D("Serveur durci : rien ne peut s'y installer ni s'y exécuter hors de la liste prévue.", ["hardening", 3])],
        detectors: [D("Le SIEM repère un processus inconnu sur un serveur exposé.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "pivot", at: "compute",
        title: { fr: "Rebond vers le réseau interne" },
        passed: { fr: "Le serveur exposé peut joindre les serveurs internes : l'attaquant s'y propage." },
        blockers: [D("Le pare-feu isole la DMZ : le serveur exposé ne joint pas le réseau interne.", ["firewall", 2], ["segmentation", 2])],
        detectors: [D("La détection réseau repère le balayage interne.", ["ndr", 2])],
      },
      {
        id: "collect", at: "compute",
        title: { fr: "Collecte des données" },
        passed: { fr: "Fichiers clients et contrats sont rassemblés et compressés." },
        detectors: [D("Les règles de fuite repèrent l'accès massif à des documents sensibles.", ["dlp", 2])],
      },
      {
        id: "exfil", at: "internet",
        title: { fr: "Exfiltration" },
        passed: { fr: "Plusieurs gigaoctets partent vers un stockage en ligne." },
        blockers: [
          D("L'inspection du trafic sortant bloque l'envoi.", ["firewall", 3]),
          D("Le DLP bloque la sortie de données classées.", ["dlp", 3]),
        ],
        detectors: [D("La détection réseau alerte sur un volume sortant anormal.", ["ndr", 2])],
      },
    ],
    impact: { fr: "Données clients publiées ou revendues : notification à la CNIL, atteinte à la réputation." },
    aftermath: [D("Données chiffrées avec des clés séparées : la fuite est inexploitable.", ["encryption", 3])],
  },
  {
    id: "supplier",
    title: { fr: "Prestataire compromis" },
    summary: { fr: "Les accès d'un prestataire d'infogérance sont volés chez lui ; l'attaquant entre avec ses droits d'administration." },
    basedOn: { fr: "les compromissions d'infogérants pour atteindre leurs clients (campagne APT10 « Cloud Hopper ») et les alertes de l'ANSSI sur les prestataires" },
    steps: [
      {
        id: "steal", at: "remoteUsers",
        title: { fr: "Vol des accès du prestataire" },
        passed: { fr: "Le poste d'un technicien du prestataire est piraté : ses accès à vos systèmes sont dérobés." },
      },
      {
        id: "login", at: "remote",
        title: { fr: "Connexion avec le compte du prestataire" },
        passed: { fr: "L'attaquant se connecte à votre accès distant avec le compte du technicien." },
        blockers: [
          D("Le MFA demande un second facteur que l'attaquant n'a pas.", ["mfa", 2]),
          D("Accès par application (ZTNA) : le compte du prestataire n'ouvre qu'un seul outil.", ["remote", 3]),
          D("Accès prestataire ouvert à la demande : hors intervention, le compte est désactivé.", ["accessReview", 3]),
        ],
        detectors: [D("Le SIEM repère une connexion du prestataire hors de ses horaires habituels.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "admin", at: "compute",
        title: { fr: "Prise en main des serveurs" },
        passed: { fr: "Avec les droits d'administration du prestataire, il ouvre une session sur chaque serveur." },
        blockers: [D("Le prestataire ne passe que par le bastion, chaque session est validée et enregistrée.", ["bastion", 2])],
        detectors: [D("Le bastion enregistre la session et signale les commandes inhabituelles.", ["bastion", 1], ["logs", 2])],
      },
      {
        id: "wipe", at: "backup",
        title: { fr: "Suppression des sauvegardes" },
        passed: { fr: "L'outil d'administration du prestataire supprime aussi les sauvegardes." },
        blockers: [D("Copie immuable hors ligne : même un administrateur ne peut pas l'effacer.", ["backup", 3])],
      },
      {
        id: "deploy", at: "compute",
        title: { fr: "Déploiement du rançongiciel" },
        passed: { fr: "Le rançongiciel est poussé sur tous les serveurs en même temps par l'outil d'administration." },
        blockers: [D("L'EDR avancé reconnaît le chiffrement massif et isole les serveurs.", ["edr", 3])],
        detectors: [D("L'EDR détecte le chiffrement en cours.", ["edr", 2])],
      },
    ],
    impact: { fr: "Tous les serveurs gérés par le prestataire sont chiffrés d'un coup, sans alerte préalable." },
    aftermath: [
      D("Sauvegardes intactes : restauration possible.", ["backup", 3]),
      D("Plan de reprise testé : l'ordre de redémarrage est connu.", ["pra", 2]),
    ],
  },
  {
    id: "laptop",
    title: { fr: "Portable volé" },
    summary: { fr: "Un portable professionnel disparaît dans un train ; ses données et ses accès sont exploités." },
    basedOn: { fr: "les notifications de violation de données les plus fréquentes reçues par la CNIL" },
    steps: [
      {
        id: "theft", at: "postes",
        title: { fr: "Vol du portable" },
        passed: { fr: "Un portable est volé en veille, avec une session encore ouverte." },
      },
      {
        id: "disk", at: "postes",
        title: { fr: "Lecture du disque" },
        passed: { fr: "Le disque est retiré et lu sur une autre machine : documents, mots de passe enregistrés." },
        blockers: [D("Le disque est chiffré : son contenu est illisible.", ["encryption", 1])],
        alt: {
          id: "session", at: "remote",
          title: { fr: "Plan B : session encore ouverte" },
          passed: { fr: "Le disque est illisible, mais la session en veille donne accès au VPN de l'entreprise." },
          blockers: [D("Le poste déclaré volé est révoqué et effacé à distance.", ["mdm", 2])],
        },
      },
      {
        id: "access", at: "compute",
        title: { fr: "Accès aux partages de fichiers" },
        passed: { fr: "Les partages réseau de l'utilisateur sont parcourus et copiés." },
        blockers: [D("Accès conditionnel : un poste non conforme n'atteint plus les serveurs.", ["idp", 3], ["mdm", 2])],
        detectors: [D("Les règles de fuite repèrent un accès massif à des documents sensibles.", ["dlp", 2])],
      },
      {
        id: "leak", at: "internet",
        title: { fr: "Fuite des données" },
        passed: { fr: "Fichiers clients et données personnelles sont revendus." },
        blockers: [D("Le DLP bloque la sortie des documents classés.", ["dlp", 3])],
      },
    ],
    impact: { fr: "Fuite de données personnelles : notification à la CNIL sous 72 heures et information des personnes." },
    aftermath: [D("Données chiffrées avec des clés séparées : la fuite est inexploitable.", ["encryption", 3])],
  },
  {
    id: "insider",
    title: { fr: "Menace interne" },
    summary: { fr: "Un salarié sur le départ emporte le fichier clients chez un concurrent." },
    basedOn: { fr: "les cas de fuite par des salariés relevés par la CNIL et le Clusif" },
    steps: [
      {
        id: "intent", at: "postes",
        title: { fr: "Préparation du départ" },
        passed: { fr: "Un commercial qui part à la concurrence décide d'emporter des données." },
      },
      {
        id: "browse", at: "compute",
        title: { fr: "Accès hors de son périmètre" },
        passed: { fr: "Ses droits, jamais revus, lui ouvrent les dossiers de toute l'équipe commerciale." },
        blockers: [
          D("Droits revus chaque trimestre : il n'accède qu'à ses propres clients.", ["accessReview", 3]),
          D("Partages cloisonnés et rôles fins dans l'annuaire : il n'accède qu'à ses propres clients.", ["dlp", 1], ["idp", 3]),
          D("Microsegmentation : chaque application n'est ouverte qu'à ceux qui en ont besoin.", ["segmentation", 3]),
        ],
        detectors: [D("Le SIEM repère un volume d'accès anormal pour ce compte.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "usb", at: "postes",
        title: { fr: "Copie sur clé USB" },
        passed: { fr: "Les fichiers sont copiés sur une clé personnelle." },
        blockers: [
          D("Les ports USB sont bloqués par la gestion des postes.", ["mdm", 3]),
          D("Le DLP bloque la copie de documents classés.", ["dlp", 2]),
        ],
        detectors: [D("L'EDR trace la copie massive vers un support amovible.", ["edr", 2])],
        alt: {
          id: "webmail", at: "webfilter",
          title: { fr: "Plan B : envoi vers une messagerie personnelle" },
          passed: { fr: "La clé est bloquée ; il envoie les fichiers vers sa messagerie personnelle." },
          blockers: [
            D("Le filtrage web bloque les messageries et partages personnels.", ["webfilter", 3]),
            D("Le DLP bloque l'envoi de documents classés.", ["dlp", 3]),
          ],
        },
      },
      {
        id: "gone", at: "internet",
        title: { fr: "Départ avec les données" },
        passed: { fr: "Le fichier clients est utilisé par le concurrent dès le mois suivant." },
      },
    ],
    impact: { fr: "Clients démarchés par un concurrent ; recours juridique long et incertain." },
  },
  {
    id: "ddos",
    title: { fr: "Déni de service" },
    summary: { fr: "Un botnet loué sature le site et l'extranet ; souvent une diversion ou le prélude à une demande de rançon." },
    basedOn: { fr: "les vagues d'attaques DDoS revendiquées contre des sites français en 2023 et 2024" },
    steps: [
      {
        id: "botnet", at: "internet",
        title: { fr: "Location d'un botnet" },
        passed: { fr: "Quelques centaines d'euros suffisent pour louer des dizaines de milliers de machines." },
      },
      {
        id: "flood", at: "ddos",
        title: { fr: "Saturation des liens" },
        passed: { fr: "Le volume de trafic dépasse la capacité de la connexion Internet." },
        blockers: [D("Le service anti-DDoS absorbe le volume en amont.", ["ddos", 2])],
        detectors: [D("L'opérateur signale l'attaque et filtre une partie du trafic.", ["ddos", 1])],
      },
      {
        id: "app", at: "waf",
        title: { fr: "Saturation de l'application" },
        passed: { fr: "Des requêtes coûteuses (recherche, connexion) épuisent les serveurs web." },
        blockers: [
          D("Le WAF limite le débit et filtre les robots.", ["waf", 3]),
          D("Protection permanente et CDN : les pages sont servies depuis le réseau de distribution.", ["ddos", 3]),
        ],
        detectors: [D("Le WAF signale le pic de requêtes.", ["waf", 2])],
      },
      {
        id: "down", at: "dmz",
        title: { fr: "Site indisponible" },
        passed: { fr: "Site et extranet sont hors ligne : commandes et rendez-vous perdus." },
      },
    ],
    impact: { fr: "Plusieurs heures d'indisponibilité ; le chiffre d'affaires en ligne s'arrête pendant l'attaque." },
    aftermath: [D("Site de secours actif : le trafic bascule ailleurs.", ["drsite", 3])],
  },
  {
    id: "password",
    title: { fr: "Mot de passe réutilisé" },
    summary: { fr: "Le mot de passe d'un salarié, fuité sur un autre site, ouvre le VPN ; données volées puis serveurs chiffrés." },
    basedOn: { fr: "les intrusions par accès distant sans MFA décrites dans les panoramas annuels de l'ANSSI" },
    steps: [
      {
        id: "list", at: "internet",
        title: { fr: "Mot de passe dans une fuite" },
        passed: { fr: "Le mot de passe, réutilisé sur un site piraté, circule dans une liste en vente." },
      },
      {
        id: "vpn", at: "remote",
        title: { fr: "Connexion au VPN" },
        passed: { fr: "L'attaquant se connecte au VPN avec l'identifiant et le mot de passe." },
        blockers: [D("Le MFA demande un second facteur.", ["mfa", 1])],
        detectors: [D("Le SIEM repère une connexion depuis un pays inhabituel.", ["logs", 2], ["siem", 2])],
        alt: {
          id: "portal", at: "idp",
          title: { fr: "Plan B : portail web sans MFA" },
          passed: { fr: "Le VPN demande un code ; le portail de messagerie en ligne, lui, n'en demande pas." },
          blockers: [D("MFA sur toutes les applications, portails web compris.", ["mfa", 2])],
        },
      },
      {
        id: "recon", at: "switch",
        title: { fr: "Reconnaissance du réseau" },
        passed: { fr: "Depuis l'accès obtenu, il cartographie le réseau à la recherche de serveurs." },
        blockers: [D("L'utilisateur distant ne voit que les applications autorisées.", ["segmentation", 2], ["remote", 2])],
        detectors: [D("La détection réseau repère le balayage.", ["ndr", 1])],
      },
      {
        id: "steal", at: "compute",
        title: { fr: "Vol de données puis chiffrement" },
        passed: { fr: "Les données sont copiées, puis les serveurs chiffrés : double extorsion." },
        blockers: [D("L'EDR avancé isole les serveurs au premier signe de chiffrement.", ["edr", 3])],
        detectors: [D("L'EDR détecte le chiffrement en cours.", ["edr", 2])],
      },
    ],
    impact: { fr: "Données publiées si la rançon n'est pas payée, et serveurs à reconstruire." },
    aftermath: [
      D("Sauvegardes intactes : restauration possible.", ["backup", 3]),
      D("Données chiffrées avec des clés séparées : la fuite est inexploitable.", ["encryption", 3]),
    ],
  },
  {
    id: "ot",
    title: { fr: "Arrêt de la production" },
    summary: { fr: "Entré par le réseau de bureau, l'attaquant rejoint l'atelier et arrête les automates." },
    basedOn: { fr: "les attaques contre des sites industriels documentées par l'ANSSI et le CERT-FR (rançongiciels débordant sur l'OT, sabotage d'automates)" },
    when: (c) => c.risk.ot,
    steps: [
      {
        id: "mail", at: "mailsec",
        title: { fr: "E-mail piégé au bureau" },
        passed: { fr: "Un poste du service méthodes est compromis par une pièce jointe." },
        blockers: [D("La passerelle détecte la pièce jointe malveillante dans son bac à sable.", ["mailsec", 3])],
        detectors: [D("Un destinataire formé reconnaît le piège et le signale.", ["awareness", 2])],
      },
      {
        id: "foothold", at: "postes",
        title: { fr: "Prise de contrôle du poste" },
        passed: { fr: "Le logiciel malveillant s'installe ; ce poste sert aussi à superviser l'atelier." },
        blockers: [D("L'EDR reconnaît le comportement malveillant et isole le poste.", ["edr", 3])],
        detectors: [D("L'EDR lève une alerte sur un comportement suspect.", ["edr", 2])],
      },
      {
        id: "cross", at: "otgw",
        title: { fr: "Passage vers l'atelier" },
        passed: { fr: "Le réseau de bureau et celui de l'atelier communiquent librement : l'attaquant traverse." },
        blockers: [D("Pare-feu industriel et zone tampon : un poste de bureau ne joint aucun automate.", ["otSeg", 2])],
        detectors: [
          D("La sonde industrielle voit un poste inconnu parler aux automates.", ["otMon", 2]),
          D("La détection réseau repère des flux inhabituels vers l'atelier.", ["ndr", 2]),
        ],
        alt: {
          id: "vendor", at: "remote",
          title: { fr: "Plan B : télémaintenance du fournisseur" },
          passed: { fr: "La passerelle tient ; l'attaquant passe par l'accès de télémaintenance du fabricant des machines." },
          blockers: [
            D("Télémaintenance uniquement via le bastion, ouverte à la demande.", ["otSeg", 3]),
            D("Accès prestataire ouvert à la demande et clos ensuite.", ["accessReview", 3], ["mfa", 2]),
          ],
        },
      },
      {
        id: "recon", at: "plc",
        title: { fr: "Repérage des automates" },
        passed: { fr: "Il liste les automates, leurs programmes et les postes de conduite." },
        detectors: [D("La sonde industrielle détecte un balayage des automates.", ["otMon", 2])],
      },
      {
        id: "stop", at: "plc",
        title: { fr: "Arrêt des automates" },
        passed: { fr: "Il envoie des ordres d'arrêt et chiffre les postes de supervision : les lignes s'arrêtent." },
        detectors: [D("La sonde voit passer des commandes d'arrêt anormales.", ["otMon", 1])],
      },
    ],
    impact: { fr: "Production arrêtée, parfois des jours, le temps de vérifier chaque automate avant de redémarrer en sécurité." },
    aftermath: [
      D("Programmes des automates sauvegardés hors ligne : on recharge au lieu de reprogrammer.", ["backup", 3], ["otMon", 1]),
      D("Plan de reprise de l'atelier testé : l'ordre de redémarrage est connu.", ["pra", 2]),
      D("Cellule de crise prête : arrêt contrôlé et décisions rapides.", ["crisis", 2]),
    ],
  },
  {
    id: "cloudleak",
    title: { fr: "Fuite depuis le cloud" },
    summary: { fr: "Un stockage cloud mal réglé et une clé d'accès oubliée suffisent à vider des données, sans toucher au réseau." },
    basedOn: { fr: "les fuites récurrentes de compartiments de stockage publics et de clés d'accès publiées par erreur" },
    when: (c) => c.risk.cloud !== "low",
    steps: [
      {
        id: "scan", at: "internet",
        title: { fr: "Recherche de stockages ouverts" },
        passed: { fr: "Des robots parcourent Internet à la recherche de stockages et de clés exposés." },
      },
      {
        id: "key", at: "iaas",
        title: { fr: "Clé d'accès récupérée" },
        passed: { fr: "Une clé d'accès traîne dans un dépôt de code public : elle ouvre le compte cloud." },
        blockers: [
          D("Rôles au plus juste et clés à durée de vie courte : la clé ne donne presque rien.", ["cloudSec", 2]),
          D("Surface exposée suivie en continu : la clé publiée est repérée et révoquée.", ["inventory", 3]),
        ],
        detectors: [D("Le SIEM repère une utilisation de la clé depuis une adresse inconnue.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "bucket", at: "iaas",
        title: { fr: "Lecture des stockages" },
        passed: { fr: "Il liste les stockages du compte : sauvegardes de bases et exports clients s'y trouvent." },
        blockers: [D("Gestion de posture : un stockage lisible largement est bloqué avant d'être exploité.", ["cloudSec", 3])],
        detectors: [D("Les journaux du cloud alertent sur une lecture massive.", ["cloudSec", 2], ["siem", 2])],
      },
      {
        id: "exfil", at: "internet",
        title: { fr: "Copie vers un compte de l'attaquant" },
        passed: { fr: "Les données sont copiées vers un compte cloud qu'il contrôle." },
        detectors: [D("Le SOC voit un transfert sortant inhabituel et coupe la clé.", ["soc", 2], ["siem", 2])],
      },
    ],
    impact: { fr: "Données clients publiées ou revendues, notification à la CNIL et aux personnes concernées." },
    aftermath: [D("Données chiffrées avec des clés séparées : la fuite est inexploitable.", ["encryption", 3])],
  },
];

/**
 * Techniques MITRE ATT&CK (Enterprise) par étape, clé « scénario:étape ».
 * Une étape sans technique (vol physique, intention) n'a pas d'entrée.
 */
export const TECHNIQUES: Record<string, readonly string[]> = {
  "ransomware:mail": ["T1566.001"],
  "ransomware:drive-by": ["T1189"],
  "ransomware:exec": ["T1204.002"],
  "ransomware:privesc": ["T1003", "T1078.002"],
  "ransomware:lateral": ["T1021"],
  "ransomware:backup": ["T1490"],
  "ransomware:encrypt": ["T1486"],
  "aitm:mail": ["T1566.002"],
  "aitm:click": ["T1204.001"],
  "aitm:relay": ["T1557", "T1539"],
  "aitm:mailbox": ["T1564.008", "T1114.003"],
  "aitm:fraud": ["T1657"],
  "exposed:exploit": ["T1190"],
  "exposed:vpn-flaw": ["T1190", "T1133"],
  "exposed:persist": ["T1505.003"],
  "exposed:pivot": ["T1021"],
  "exposed:collect": ["T1005"],
  "exposed:exfil": ["T1041"],
  "supplier:steal": ["T1199"],
  "supplier:login": ["T1133", "T1078"],
  "supplier:admin": ["T1078"],
  "supplier:wipe": ["T1490"],
  "supplier:deploy": ["T1486"],
  "laptop:disk": ["T1005"],
  "laptop:session": ["T1133"],
  "laptop:access": ["T1039"],
  "laptop:leak": ["T1048"],
  "insider:browse": ["T1039"],
  "insider:usb": ["T1052.001"],
  "insider:webmail": ["T1567"],
  "ddos:botnet": ["T1583.005"],
  "ddos:flood": ["T1498"],
  "ddos:app": ["T1499"],
  "password:list": ["T1589.001"],
  "password:vpn": ["T1133", "T1078"],
  "password:portal": ["T1078"],
  "password:recon": ["T1046"],
  "password:steal": ["T1486"],
  "ot:mail": ["T1566.001"],
  "ot:foothold": ["T1204.002"],
  "ot:cross": ["T0886", "T0866"],
  "ot:vendor": ["T0822"],
  "ot:recon": ["T0846", "T0888"],
  "ot:stop": ["T0881", "T0813"],
  "cloudleak:scan": ["T1595"],
  "cloudleak:key": ["T1552.001", "T1078.004"],
  "cloudleak:bucket": ["T1530", "T1619"],
  "cloudleak:exfil": ["T1537"],
};

/** Noms des techniques (infobulles). */
export const TECHNIQUE_NAMES: Record<string, string> = {
  T1566: "Phishing", "T1566.001": "Spearphishing Attachment", "T1566.002": "Spearphishing Link",
  T1189: "Drive-by Compromise", "T1204.001": "User Execution: Malicious Link", "T1204.002": "User Execution: Malicious File",
  T1003: "OS Credential Dumping", "T1078": "Valid Accounts", "T1078.002": "Valid Accounts: Domain Accounts",
  T1021: "Remote Services", T1490: "Inhibit System Recovery", T1486: "Data Encrypted for Impact",
  T1557: "Adversary-in-the-Middle", T1539: "Steal Web Session Cookie", "T1564.008": "Hide Artifacts: Email Hiding Rules",
  "T1114.003": "Email Collection: Email Forwarding Rule", T1657: "Financial Theft", T1190: "Exploit Public-Facing Application",
  T1133: "External Remote Services", "T1505.003": "Server Software Component: Web Shell", T1005: "Data from Local System",
  T1041: "Exfiltration Over C2 Channel", T1199: "Trusted Relationship", T1039: "Data from Network Shared Drive",
  T1048: "Exfiltration Over Alternative Protocol", "T1052.001": "Exfiltration over USB", T1567: "Exfiltration Over Web Service",
  "T1583.005": "Acquire Infrastructure: Botnet", T1498: "Network Denial of Service", T1499: "Endpoint Denial of Service",
  "T1589.001": "Gather Victim Identity Information: Credentials", T1046: "Network Service Discovery",
  T0886: "ICS: Remote Services", T0866: "ICS: Exploitation of Remote Services", T0822: "ICS: External Remote Services",
  T0846: "ICS: Remote System Discovery", T0888: "ICS: Remote System Information Discovery", T0881: "ICS: Service Stop",
  T0813: "ICS: Denial of Control", T1595: "Active Scanning", "T1552.001": "Unsecured Credentials: Credentials In Files",
  "T1078.004": "Valid Accounts: Cloud Accounts", T1530: "Data from Cloud Storage", T1619: "Cloud Storage Object Discovery",
  T1537: "Transfer Data to Cloud Account",
};

export const techniqueUrl = (id: string) => `https://attack.mitre.org/techniques/${id.replace(".", "/")}/`;
