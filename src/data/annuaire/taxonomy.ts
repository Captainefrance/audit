/**
 * Annuaire : besoins (rubriques), facettes et textes d'interface, FR/EN.
 * Les textes restent ici plutôt que dans src/i18n/{fr,en}.ts : l'annuaire est autonome.
 */
import type { Lang } from "../../i18n";
import type { CategoryId, Interface, L10n, Level, License, Platform, Posture, TacticId } from "./types";

export interface Category {
  id: CategoryId;
  /** Libellé court, un verbe : ce que l'on veut faire. */
  label: L10n;
  /** Une phrase sous le titre de la rubrique. */
  blurb: L10n;
  /** Icône originale, tracés SVG 24×24 (trait, sans remplissage). */
  icon: string;
}

export const CATEGORIES: Category[] = [
  {
    id: "recon",
    label: { fr: "Cartographier une cible", en: "Map a target" },
    blurb: { fr: "OSINT, sous-domaines, ports ouverts : tout ce qui est visible avant d'attaquer.", en: "OSINT, subdomains, open ports: everything visible before an attack." },
    icon: "M12 3v4M12 17v4M3 12h4M17 12h4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z",
  },
  {
    id: "scan",
    label: { fr: "Trouver des vulnérabilités", en: "Find vulnerabilities" },
    blurb: { fr: "Scanners qui comparent ce qu'ils voient aux failles connues.", en: "Scanners that match what they see against known flaws." },
    icon: "M12 12 19 5M21 12a9 9 0 1 1-9-9M16.5 12a4.5 4.5 0 1 1-4.5-4.5",
  },
  {
    id: "web",
    label: { fr: "Tester une appli web", en: "Test a web app" },
    blurb: { fr: "Proxys d'interception, fuzzers et scanners pour applications et API.", en: "Intercepting proxies, fuzzers and scanners for apps and APIs." },
    icon: "M3 5h18v14H3zM3 9h18M6.5 7h.01M9 7h.01M9 13l-2 2 2 2M15 13l2 2-2 2",
  },
  {
    id: "passwords",
    label: { fr: "Casser des mots de passe", en: "Crack passwords" },
    blurb: { fr: "Attaques hors ligne sur des empreintes et en ligne sur des services.", en: "Offline attacks on hashes and online attacks on services." },
    icon: "M14.5 9.5a4 4 0 1 0-3.9 4.9L9 16v2H7v2H4v-3l5.6-5.6M15.5 8.5h.01",
  },
  {
    id: "ad",
    label: { fr: "Attaquer Active Directory", en: "Attack Active Directory" },
    blurb: { fr: "Énumérer le domaine, abuser de Kerberos et des délégations, rebondir.", en: "Enumerate the domain, abuse Kerberos and delegations, move laterally." },
    icon: "M12 3v5M12 8H6v4M12 8h6v4M4 12h4v4H4zM16 12h4v4h-4zM10 3h4v5h-4zM6 16v3h12v-3",
  },
  {
    id: "exploit",
    label: { fr: "Exploiter et garder l'accès", en: "Exploit and keep access" },
    blurb: { fr: "Frameworks d'exploitation, C2 et post-exploitation.", en: "Exploitation frameworks, C2 and post-exploitation." },
    icon: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  },
  {
    id: "network",
    label: { fr: "Écouter le réseau", en: "Inspect the network" },
    blurb: { fr: "Capturer, analyser, intercepter et rejouer le trafic.", en: "Capture, analyse, intercept and replay traffic." },
    icon: "M5 6a2 2 0 1 0 0-.01M19 6a2 2 0 1 0 0-.01M12 19a2 2 0 1 0 0-.01M7 6h10M6 8l5 9M18 8l-5 9",
  },
  {
    id: "wireless",
    label: { fr: "Attaquer le sans-fil", en: "Attack wireless" },
    blurb: { fr: "Wi-Fi, Bluetooth, radio logicielle et RFID.", en: "Wi-Fi, Bluetooth, software-defined radio and RFID." },
    icon: "M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5h.01",
  },
  {
    id: "reverse",
    label: { fr: "Disséquer un binaire", en: "Take a binary apart" },
    blurb: { fr: "Désassembler, déboguer et analyser des logiciels malveillants.", en: "Disassemble, debug and analyse malware." },
    icon: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  },
  {
    id: "mobile",
    label: { fr: "Tester le mobile", en: "Test mobile apps" },
    blurb: { fr: "Instrumenter et auditer des applications Android et iOS.", en: "Instrument and audit Android and iOS apps." },
    icon: "M7 2h10v20H7zM11 18h2",
  },
  {
    id: "cloud",
    label: { fr: "Auditer le cloud", en: "Audit the cloud" },
    blurb: { fr: "Configurations AWS, Azure, GCP, Kubernetes et conteneurs.", en: "AWS, Azure, GCP, Kubernetes and container configurations." },
    icon: "M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9Z",
  },
  {
    id: "code",
    label: { fr: "Sécuriser le code", en: "Secure the code" },
    blurb: { fr: "Analyse statique, dépendances vulnérables et secrets oubliés.", en: "Static analysis, vulnerable dependencies and leaked secrets." },
    icon: "M8 7 3 12l5 5M16 7l5 5-5 5M14 4l-4 16",
  },
  {
    id: "detect",
    label: { fr: "Détecter les attaques", en: "Detect attacks" },
    blurb: { fr: "SIEM, sondes réseau, EDR et règles de détection.", en: "SIEM, network sensors, EDR and detection rules." },
    icon: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  },
  {
    id: "forensics",
    label: { fr: "Investiguer un incident", en: "Investigate an incident" },
    blurb: { fr: "Collecter les preuves, analyser mémoire et disques, reconstituer la chronologie.", en: "Collect evidence, analyse memory and disks, rebuild the timeline." },
    icon: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 21 21M7.5 10.5h6M10.5 7.5v6",
  },
  {
    id: "harden",
    label: { fr: "Durcir un système", en: "Harden a system" },
    blurb: { fr: "Audits de configuration, référentiels CIS et pare-feu.", en: "Configuration audits, CIS benchmarks and firewalls." },
    icon: "M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3ZM9 12l2 2 4-4",
  },
  {
    id: "access",
    label: { fr: "Contrôler les accès", en: "Control access" },
    blurb: { fr: "Identités, MFA, coffres à secrets, VPN et accès privilégiés.", en: "Identity, MFA, secret vaults, VPN and privileged access." },
    icon: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 15v2",
  },
  {
    id: "cti",
    label: { fr: "Suivre la menace", en: "Track threats" },
    blurb: { fr: "Renseignement sur la menace, indicateurs et partage.", en: "Threat intelligence, indicators and sharing." },
    icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9M12 3c-2.5 2.5-3.5 5.5-3.5 9s1 6.5 3.5 9",
  },
  {
    id: "social",
    label: { fr: "Tester l'humain", en: "Test the human layer" },
    blurb: { fr: "Simulation d'hameçonnage et sensibilisation.", en: "Phishing simulation and awareness." },
    icon: "M12 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM5 20c.8-3.5 3.6-6 7-6s6.2 2.5 7 6",
  },
];

export const POSTURES: Record<Posture, L10n> = {
  offense: { fr: "Offensif", en: "Offensive" },
  defense: { fr: "Défensif", en: "Defensive" },
  both: { fr: "Les deux", en: "Both" },
};

export const LICENSES: Record<License, L10n> = {
  oss: { fr: "Open source", en: "Open source" },
  free: { fr: "Gratuit", en: "Free" },
  freemium: { fr: "Gratuit + payant", en: "Free + paid" },
  commercial: { fr: "Commercial", en: "Commercial" },
};

export const INTERFACES: Record<Interface, L10n> = {
  cli: { fr: "Ligne de commande", en: "Command line" },
  gui: { fr: "Interface graphique", en: "Desktop app" },
  web: { fr: "Interface web", en: "Web interface" },
  lib: { fr: "Bibliothèque", en: "Library" },
  saas: { fr: "Service en ligne", en: "Online service" },
  hw: { fr: "Matériel", en: "Hardware" },
};

export const PLATFORMS: Record<Platform, L10n> = {
  linux: { fr: "Linux", en: "Linux" },
  windows: { fr: "Windows", en: "Windows" },
  macos: { fr: "macOS", en: "macOS" },
  android: { fr: "Android", en: "Android" },
  ios: { fr: "iOS", en: "iOS" },
  web: { fr: "Navigateur", en: "Browser" },
};

export const LEVELS: Record<Level, L10n> = {
  1: { fr: "Accessible", en: "Approachable" },
  2: { fr: "Intermédiaire", en: "Intermediate" },
  3: { fr: "Expert", en: "Expert" },
};

/** Ordre de la chaîne d'attaque ATT&CK. */
export const TACTICS: Record<TacticId, L10n> = {
  reconnaissance: { fr: "Reconnaissance", en: "Reconnaissance" },
  "resource-development": { fr: "Préparation", en: "Resource development" },
  "initial-access": { fr: "Accès initial", en: "Initial access" },
  execution: { fr: "Exécution", en: "Execution" },
  persistence: { fr: "Persistance", en: "Persistence" },
  "privilege-escalation": { fr: "Élévation de privilèges", en: "Privilege escalation" },
  "defense-evasion": { fr: "Contournement des défenses", en: "Defense evasion" },
  "credential-access": { fr: "Vol d'identifiants", en: "Credential access" },
  discovery: { fr: "Découverte", en: "Discovery" },
  "lateral-movement": { fr: "Mouvement latéral", en: "Lateral movement" },
  collection: { fr: "Collecte", en: "Collection" },
  "command-and-control": { fr: "Commande et contrôle", en: "Command and control" },
  exfiltration: { fr: "Exfiltration", en: "Exfiltration" },
  impact: { fr: "Impact", en: "Impact" },
};

/**
 * Synonymes de recherche : un terme tapé élargit la recherche aux termes associés.
 * Clés et valeurs sans accents, en minuscules.
 */
export const SYNONYMS: Record<string, string[]> = {
  bruteforce: ["password", "crack", "mot de passe"],
  "brute-force": ["password", "crack"],
  mdp: ["password", "mot de passe"],
  hash: ["password", "crack"],
  sniffer: ["capture", "pcap", "trafic"],
  sniff: ["capture", "pcap"],
  mitm: ["interception", "proxy", "relay"],
  phishing: ["hameconnage", "social"],
  hameconnage: ["phishing"],
  osint: ["reconnaissance", "recon"],
  pentest: ["exploitation", "test"],
  siem: ["journaux", "logs"],
  logs: ["siem", "journaux"],
  edr: ["endpoint", "poste"],
  malware: ["reverse", "analyse", "sandbox"],
  ad: ["active directory", "kerberos", "ldap"],
  wifi: ["wireless", "wpa", "sans-fil"],
  k8s: ["kubernetes"],
  sast: ["analyse statique", "code"],
  sca: ["dependances", "dependencies"],
  c2: ["command and control", "beacon", "implant"],
  dfir: ["forensics", "incident", "investigation"],
  forensic: ["forensics", "investigation"],
  "reverse engineering": ["reverse", "desassembleur", "disassembler"],
  vpn: ["tunnel", "wireguard"],
  mfa: ["2fa", "authentification"],
  "2fa": ["mfa", "authentification"],
};

/** Textes d'interface de la page. */
export const UI = {
  nav: { fr: "Annuaire", en: "Directory" },
  title: { fr: "Annuaire des outils de sécurité", en: "Security tools directory" },
  eyebrow: { fr: "Outils · annuaire", en: "Tools · directory" },
  lead: {
    fr: "Les outils d'attaque et de défense qui comptent, rangés par besoin. Cherchez par nom, par usage ou par technique, puis affinez avec les filtres.",
    en: "The attack and defence tools that matter, sorted by need. Search by name, use or technique, then narrow down with filters.",
  },
  searchLabel: { fr: "Rechercher un outil", en: "Search for a tool" },
  searchPlaceholder: { fr: "nmap, phishing, kerberos, mémoire…", en: "nmap, phishing, kerberos, memory…" },
  searchHint: { fr: "Raccourci : /", en: "Shortcut: /" },
  allNeeds: { fr: "Tous les besoins", en: "All needs" },
  needs: { fr: "Besoins", en: "Needs" },
  filters: { fr: "Filtres", en: "Filters" },
  posture: { fr: "Posture", en: "Posture" },
  license: { fr: "Licence", en: "License" },
  ui: { fr: "Interface", en: "Interface" },
  os: { fr: "Plateforme", en: "Platform" },
  level: { fr: "Niveau", en: "Level" },
  tactics: { fr: "Tactique ATT&CK", en: "ATT&CK tactic" },
  reset: { fr: "Tout effacer", en: "Clear all" },
  count: { fr: "{n} outil{s}", en: "{n} tool{s}" },
  countQuery: { fr: "{n} résultat{s} pour « {q} »", en: "{n} result{s} for “{q}”" },
  empty: { fr: "Aucun outil ne correspond. Retirez un filtre ou essayez un autre mot.", en: "No tool matches. Remove a filter or try another word." },
  official: { fr: "Site officiel", en: "Official site" },
  alternatives: { fr: "Outils comparables", en: "Similar tools" },
  close: { fr: "Fermer", en: "Close" },
  open: { fr: "Voir la fiche de {name}", en: "Open the {name} card" },
  disclaimer: {
    fr: "Les outils offensifs ne s'utilisent que sur des systèmes que vous possédez ou avec une autorisation écrite. Liens vers les sites officiels uniquement.",
    en: "Offensive tools are only for systems you own or are authorised in writing to test. Links go to official sites only.",
  },
  attack: { fr: "Tactiques ATT&CK", en: "ATT&CK tactics" },
  essential: { fr: "Incontournable", en: "Essential" },
  updated: { fr: "Inventaire sélectionné et décrit à la main.", en: "Hand-picked and hand-described inventory." },
} satisfies Record<string, L10n>;

export const ui = (lang: Lang, key: keyof typeof UI) => UI[key][lang];
