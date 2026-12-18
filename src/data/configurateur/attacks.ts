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
import type { Level, Txt } from "../../lib/configurateur/types";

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
}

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
        ],
        detectors: [D("Le SIEM repère une connexion depuis un pays inhabituel.", ["logs", 2], ["siem", 2])],
      },
      {
        id: "mailbox", at: "compute",
        title: { fr: "Installation dans la messagerie" },
        passed: { fr: "L'attaquant lit les échanges et crée une règle qui masque les réponses." },
        detectors: [D("Le SIEM alerte sur la création d'une règle de transfert suspecte.", ["siem", 2])],
      },
      {
        id: "fraud", at: "postes",
        title: { fr: "Faux changement de RIB" },
        passed: { fr: "Depuis la vraie boîte, il envoie au fournisseur un « nouveau RIB »." },
        blockers: [D("Les règles de fuite de données bloquent l'envoi de coordonnées bancaires modifiées.", ["dlp", 3])],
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
        ],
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
        blockers: [D("La DMZ est isolée : le serveur exposé ne joint pas le réseau interne.", ["segmentation", 2])],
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
];
