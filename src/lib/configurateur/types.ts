/**
 * Types du configurateur d'infrastructure.
 * Les données (briques, profils, règles) sont dans src/data/configurateur/ ; les calculs dans
 * src/lib/configurateur/model.ts. Voir docs/CONFIGURATEUR.md.
 */
import type { Lang } from "../../i18n";
export type { Lang };

import { EN } from "../../data/configurateur/en";

/** Texte bilingue. Sans champ `en`, l'anglais vient du dictionnaire EN (indexé par le français). */
export type Txt = { fr: string; en?: string };
export const tx = (t: Txt, lang: Lang): string => (lang === "fr" ? t.fr : t.en ?? EN[t.fr] ?? t.fr);

/** 0 = absent, 1 = basique, 2 = standard, 3 = avancé. */
export type Level = 0 | 1 | 2 | 3;
export type Redundancy = "single" | "ha" | "multi";
export type Hosting = "onprem" | "cloud" | "managed";
export type Range = readonly [min: number, max: number];

export type CategoryId =
  | "perimeter"
  | "network"
  | "access"
  | "endpoint"
  | "servers"
  | "data"
  | "cloud"
  | "ot"
  | "monitoring"
  | "resilience"
  | "governance";

export interface CategoryDef {
  id: CategoryId;
  name: Txt;
  /** Une phrase : ce que protège la couche. */
  summary: Txt;
  /** Couche transverse : dessinée en colonne à droite du schéma, pas dans la pile. */
  transverse?: boolean;
  /** Poids de base dans le score global (avant profil de risque). */
  weight: number;
  /** Couche présente seulement si l'entreprise a des ateliers industriels (`risk.ot`). */
  onlyOt?: boolean;
}

/** Coûts d'une brique à un niveau donné. Montants en euros, fourchette [min, max]. */
export interface CostSpec {
  /** Investissement ponctuel, amorti sur la durée des hypothèses. */
  capex?: Scaling;
  /** Coût récurrent annuel (licences, abonnements, maintenance). */
  opex?: Scaling;
  /** Temps humain en ETP pour une entreprise de référence de 100 utilisateurs. */
  fte?: number;
}
export interface Scaling {
  fixed?: Range;
  perUser?: Range;
  perSite?: Range;
}

export interface LevelDef {
  name: Txt;
  desc: Txt;
  cost: CostSpec;
}

export interface BrickDef {
  id: string;
  category: CategoryId;
  name: Txt;
  /** Nom court affiché sur le schéma. */
  short: Txt;
  /** À quoi ça sert, en une ou deux phrases. */
  role: Txt;
  /** Importance dans sa couche : 1 utile, 2 importante, 3 essentielle. */
  weight: 1 | 2 | 3;
  /** Niveaux 1, 2, 3 (le niveau 0 « absent » est implicite). */
  levels: readonly [LevelDef, LevelDef, LevelDef];
  /** La brique peut être doublée (haute disponibilité, multi-site). */
  redundancy?: boolean;
  /** Hébergements possibles. Le premier est celui des coûts déclarés. */
  hosting?: readonly Hosting[];
  /** Exemples d'éditeurs (lot 2). */
  examples?: readonly string[];
}

export type Sector = "services" | "commerce" | "industry" | "health" | "finance" | "public";
export type Grade = "low" | "medium" | "high";
export type Nis2 = "none" | "important" | "essential";

export interface RiskProfile {
  sector: Sector;
  sensitivity: Grade;
  exposure: Grade;
  nis2: Nis2;
  /** Part du cloud et du SaaS dans le système d'information. */
  cloud: Grade;
  /** Ateliers ou équipements industriels (automates, supervision) reliés au réseau. */
  ot: boolean;
  /** Exploitation confiée à un prestataire (infogérance). */
  outsourced: boolean;
}

export interface BrickState {
  level: Level;
  red?: Redundancy;
  host?: Hosting;
}

export interface Assumptions {
  /** Coût annuel chargé d'un ETP, en euros. */
  fteCost: number;
  /** Durée d'amortissement des investissements, en années. */
  amortYears: number;
}

export interface Config {
  v: 1;
  users: number;
  sites: number;
  risk: RiskProfile;
  bricks: Record<string, BrickState>;
  assumptions: Assumptions;
}

export interface Preset {
  id: string;
  name: Txt;
  desc: Txt;
  users: number;
  sites: number;
  risk: RiskProfile;
  levels: Record<string, Level>;
  /** Briques doublées : id → redondance. */
  red?: Record<string, Redundancy>;
  host?: Record<string, Hosting>;
}

/** Prérequis : si `brick` atteint `from`, alors `needs` doit être au moins à `min`. */
export interface Prereq {
  brick: string;
  from: Level;
  needs: string;
  min: Level;
  why: Txt;
}
