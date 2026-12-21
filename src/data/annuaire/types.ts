/**
 * Annuaire d'outils de sécurité : modèle de données.
 *
 * Une entrée = un outil, rangé sous UN besoin principal (`cat`) et décrit par des facettes
 * indépendantes (posture, licence, interface, plateforme, niveau, tactiques ATT&CK).
 * Les données vivent dans src/data/annuaire/outils/<besoin>.ts ; l'index et les contrôles
 * de cohérence (identifiants uniques, alternatives existantes) sont dans ./index.ts.
 */
import type { Lang } from "../../i18n";

export type CategoryId =
  | "recon" | "scan" | "web" | "passwords" | "ad" | "exploit" | "network" | "wireless" | "reverse"
  | "mobile" | "cloud" | "code" | "detect" | "forensics" | "harden" | "access" | "cti" | "social";

/** Tactiques MITRE ATT&CK Enterprise (identifiants courts). */
export type TacticId =
  | "reconnaissance" | "resource-development" | "initial-access" | "execution" | "persistence"
  | "privilege-escalation" | "defense-evasion" | "credential-access" | "discovery"
  | "lateral-movement" | "collection" | "command-and-control" | "exfiltration" | "impact";

export type Posture = "offense" | "defense" | "both";
/**
 * oss = open source ; free = gratuit mais non libre ; freemium = édition gratuite + édition payante ;
 * commercial = payant uniquement.
 */
export type License = "oss" | "free" | "freemium" | "commercial";
export type Interface = "cli" | "gui" | "web" | "lib" | "saas" | "hw";
export type Platform = "linux" | "windows" | "macos" | "android" | "ios" | "web";
/** 1 = accessible, 2 = intermédiaire, 3 = expert. */
export type Level = 1 | 2 | 3;

export interface DirTool {
  /** Identifiant stable en kebab-case (sert dans l'URL : ?t=<id>). */
  id: string;
  name: string;
  /** Besoin principal : la rubrique où l'outil est rangé. */
  cat: CategoryId;
  /** Autres besoins couverts (l'outil apparaît aussi sous ces filtres). */
  also?: CategoryId[];
  posture: Posture;
  /** Pour les outils offensifs : tactiques ATT&CK servies. */
  tactics?: TacticId[];
  level: Level;
  ui: Interface[];
  license: License;
  os: Platform[];
  /** Site officiel ou dépôt de référence. */
  url: string;
  /** "propriétaire/dépôt" GitHub, pour l'enrichissement mensuel (dernière version, archivage). */
  repo?: string;
  /** Synonymes et termes de recherche supplémentaires, en minuscules. */
  keywords?: string;
  /** Identifiants d'outils comparables. */
  alt?: string[];
  fr: string;
  en: string;
}

export type L10n = Record<Lang, string>;
