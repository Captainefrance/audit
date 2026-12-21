/**
 * Calculs du configurateur : coûts, ETP, score, cible, prérequis.
 * Fonctions pures, sans DOM : la même source sert à l'affichage et au détail des hypothèses.
 * Les règles sont décrites dans docs/CONFIGURATEUR.md ; toute modification ici doit y être reportée.
 */
import { BRICKS, BRICK_BY_ID, CATEGORIES, bricksOf } from "../../data/configurateur/bricks";
import { DEFAULT_PRESET, PREREQS, PRESETS } from "../../data/configurateur/presets";
import type {
  Assumptions,
  BrickDef,
  BrickState,
  CategoryId,
  Config,
  Hosting,
  Level,
  Preset,
  Prereq,
  Range,
  Redundancy,
  RiskProfile,
  Scaling,
} from "./types";

export const DEFAULT_ASSUMPTIONS: Assumptions = { fteCost: 75000, amortYears: 5 };

/** Part de la protection apportée par chaque niveau. */
export const COVERAGE: Record<Level, number> = { 0: 0, 1: 0.35, 2: 0.7, 3: 1 };
/** Une brique dont un prérequis manque ne compte que pour cette fraction. */
export const PREREQ_PENALTY = 0.5;

/** Multiplicateurs de coût de la redondance (matériel doublé, contrats, exploitation). */
export const REDUNDANCY: Record<Redundancy, { capex: number; opex: number; fte: number }> = {
  single: { capex: 1, opex: 1, fte: 1 },
  ha: { capex: 1.9, opex: 1.4, fte: 1.1 },
  multi: { capex: 2.7, opex: 1.9, fte: 1.3 },
};

/**
 * Passage de l'hébergement de référence (le premier déclaré par la brique) à un autre.
 * `capexToOpex` : part de l'investissement évité qui revient en abonnement annuel.
 */
const HOSTING_SHIFT: Record<Hosting, Partial<Record<Hosting, { capex: number; opex: number; capexToOpex: number; fte: number }>>> = {
  onprem: {
    cloud: { capex: 0.1, opex: 1.2, capexToOpex: 0.3, fte: 0.7 },
    managed: { capex: 0.2, opex: 1.5, capexToOpex: 0.3, fte: 0.35 },
  },
  cloud: {
    onprem: { capex: 1, opex: 0.6, capexToOpex: 0, fte: 1.5 },
    managed: { capex: 1, opex: 1.3, capexToOpex: 0, fte: 0.5 },
  },
  managed: {
    cloud: { capex: 1, opex: 0.75, capexToOpex: 0, fte: 2 },
  },
};

/**
 * ETP : les `fte` des briques valent pour 100 utilisateurs ; mise à l'échelle sous-linéaire
 * (une équipe se mutualise) et facteur 0,6 (une même personne couvre plusieurs briques).
 */
export const fteScale = (users: number) => Math.max(0.2, 0.6 * Math.pow(users / 100, 0.6));

// ------------------------------------------------------------------ état

export const blankRisk = (): RiskProfile => ({ sector: "services", sensitivity: "medium", exposure: "medium", nis2: "none", cloud: "medium", ot: false, outsourced: false });

/** Une couche (ou une brique) s'applique-t-elle à cette entreprise ? La couche industrielle n'existe qu'avec des ateliers. */
export const catOn = (c: Pick<Config, "risk">, id: CategoryId) => !CATEGORIES.find((x) => x.id === id)?.onlyOt || c.risk.ot;
export const brickOn = (c: Pick<Config, "risk">, id: string) => catOn(c, BRICK_BY_ID.get(id)!.category);

/** Score maximal : aucune organisation n'est protégée à 100 %. */
export const SCORE_CAP = 95;

export function configFromPreset(p: Preset, assumptions: Assumptions = DEFAULT_ASSUMPTIONS): Config {
  const bricks: Record<string, BrickState> = {};
  for (const b of BRICKS) {
    const s: BrickState = { level: p.levels[b.id] ?? 0 };
    if (b.redundancy) s.red = p.red?.[b.id] ?? "single";
    if (b.hosting) s.host = p.host?.[b.id] ?? b.hosting[0];
    bricks[b.id] = s;
  }
  return { v: 1, users: p.users, sites: p.sites, risk: { ...p.risk }, bricks, assumptions: { ...assumptions } };
}

export const defaultConfig = () => configFromPreset(PRESETS.find((p) => p.id === DEFAULT_PRESET)!);

/** Complète un état lu (stockage local) : briques ajoutées depuis, valeurs invalides. */
export function normalize(raw: unknown): Config | null {
  if (!raw || typeof raw !== "object" || (raw as Config).v !== 1) return null;
  const c = raw as Config;
  const base = defaultConfig();
  const risk = cleanRisk(c.risk);
  const bricks: Record<string, BrickState> = {};
  for (const b of BRICKS) {
    const s = c.bricks?.[b.id];
    const level = s && [0, 1, 2, 3].includes(s.level) ? s.level : 0;
    const out: BrickState = { level };
    if (b.redundancy) out.red = s?.red && Object.hasOwn(REDUNDANCY, s.red) ? s.red : "single";
    if (b.hosting) out.host = s?.host && b.hosting.includes(s.host) ? s.host : b.hosting[0];
    bricks[b.id] = out;
  }
  return {
    v: 1,
    users: clampInt(c.users, 1, 200000, base.users),
    sites: clampInt(c.sites, 1, 500, base.sites),
    risk,
    bricks: Object.fromEntries(Object.entries(bricks).map(([id, s]) => [id, brickOn({ risk }, id) ? s : { ...s, level: 0 as Level }])),
    assumptions: {
      fteCost: clampInt(c.assumptions?.fteCost, 20000, 300000, DEFAULT_ASSUMPTIONS.fteCost),
      amortYears: clampInt(c.assumptions?.amortYears, 1, 10, DEFAULT_ASSUMPTIONS.amortYears),
    },
  };
}
/** Profil de risque validé champ par champ (stockage local ou lien partagé : données non sûres). */
function cleanRisk(raw: unknown): RiskProfile {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = blankRisk();
  const pick = <T extends string>(v: unknown, ok: readonly T[], dflt: T): T => (ok.includes(v as T) ? (v as T) : dflt);
  const grades = ["low", "medium", "high"] as const;
  return {
    sector: pick(r.sector, ["services", "commerce", "industry", "health", "finance", "public"] as const, d.sector),
    sensitivity: pick(r.sensitivity, grades, d.sensitivity),
    exposure: pick(r.exposure, grades, d.exposure),
    nis2: pick(r.nis2, ["none", "important", "essential"] as const, d.nis2),
    cloud: pick(r.cloud, grades, d.cloud),
    ot: r.ot === true,
    outsourced: r.outsourced === true,
  };
}
const clampInt = (v: unknown, min: number, max: number, dflt: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : dflt;

/** Profil dont la configuration est identique (pour afficher le profil actif). */
export function matchingPreset(c: Config): Preset | undefined {
  return PRESETS.find((p) => {
    const ref = configFromPreset(p, c.assumptions);
    return ref.users === c.users && ref.sites === c.sites &&
      JSON.stringify(ref.risk) === JSON.stringify(c.risk) &&
      BRICKS.every((b) => JSON.stringify(ref.bricks[b.id]) === JSON.stringify(c.bricks[b.id]));
  });
}

// ------------------------------------------------------------------ coûts

export interface Money {
  /** Annuel, en euros, fourchette. */
  capex: Range;
  opex: Range;
  fte: number;
}
export interface BrickCost extends Money {
  /** Coût annuel total : opex + capex amorti + ETP × coût d'un ETP. */
  annual: Range;
  /** Dont outils (hors personnel). */
  tools: Range;
}

const zero: Range = [0, 0];
const add = (a: Range, b: Range): Range => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Range, k: number): Range => [a[0] * k, a[1] * k];
const scaled = (s: Scaling | undefined, users: number, sites: number): Range => {
  if (!s) return zero;
  let r = zero;
  if (s.fixed) r = add(r, s.fixed);
  if (s.perUser) r = add(r, mul(s.perUser, users));
  if (s.perSite) r = add(r, mul(s.perSite, sites));
  return r;
};

export function brickCost(b: BrickDef, s: BrickState, c: Pick<Config, "users" | "sites" | "assumptions">): BrickCost {
  if (s.level === 0) return { capex: zero, opex: zero, fte: 0, annual: zero, tools: zero };
  const spec = b.levels[s.level - 1].cost;
  let capex = scaled(spec.capex, c.users, c.sites);
  let opex = scaled(spec.opex, c.users, c.sites);
  let fte = (spec.fte ?? 0) * fteScale(c.users);

  const base = b.hosting?.[0];
  const shift = base && s.host && s.host !== base ? HOSTING_SHIFT[base][s.host] : undefined;
  if (shift) {
    opex = add(mul(opex, shift.opex), mul(capex, shift.capexToOpex));
    capex = mul(capex, shift.capex);
    fte *= shift.fte;
  }
  const red = REDUNDANCY[s.red ?? "single"];
  capex = mul(capex, red.capex);
  opex = mul(opex, red.opex);
  fte *= red.fte;

  const tools = add(opex, mul(capex, 1 / c.assumptions.amortYears));
  const people = fte * c.assumptions.fteCost;
  return { capex, opex, fte, tools, annual: add(tools, [people, people]) };
}

export interface Totals {
  annual: Range;
  tools: Range;
  capex: Range;
  fte: number;
  byCategory: Record<CategoryId, BrickCost>;
}

export function totals(c: Config): Totals {
  const byCategory = {} as Record<CategoryId, BrickCost>;
  for (const cat of CATEGORIES) byCategory[cat.id] = { capex: zero, opex: zero, fte: 0, annual: zero, tools: zero };
  for (const b of BRICKS) {
    if (!brickOn(c, b.id)) continue;
    const k = brickCost(b, c.bricks[b.id], c);
    const t = byCategory[b.category];
    byCategory[b.category] = {
      capex: add(t.capex, k.capex),
      opex: add(t.opex, k.opex),
      fte: t.fte + k.fte,
      annual: add(t.annual, k.annual),
      tools: add(t.tools, k.tools),
    };
  }
  const all = Object.values(byCategory);
  return {
    annual: all.reduce((r, k) => add(r, k.annual), zero),
    tools: all.reduce((r, k) => add(r, k.tools), zero),
    capex: all.reduce((r, k) => add(r, k.capex), zero),
    fte: all.reduce((n, k) => n + k.fte, 0),
    byCategory,
  };
}

// ------------------------------------------------------------------ prérequis

export interface Issue {
  rule: Prereq;
  /** Niveau actuel de la brique requise. */
  has: Level;
}

export function issues(c: Config): Issue[] {
  return PREREQS.filter((r) => c.bricks[r.brick].level >= r.from && c.bricks[r.needs].level < r.min).map((rule) => ({
    rule,
    has: c.bricks[rule.needs].level,
  }));
}

export const issuesOf = (list: Issue[], brick: string) => list.filter((i) => i.rule.brick === brick);

// ------------------------------------------------------------------ score

/** Ajustement des poids de couche selon le profil de risque. */
export function categoryWeights(r: RiskProfile): Record<CategoryId, number> {
  const w = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.weight])) as Record<CategoryId, number>;
  const g = { low: 0, medium: 0.5, high: 1 } as const;
  w.perimeter += 0.4 * g[r.exposure];
  w.servers += 0.2 * g[r.exposure];
  w.data += 0.5 * g[r.sensitivity];
  w.access += 0.3 * g[r.sensitivity];
  if (r.sector === "health" || r.sector === "public") w.resilience += 0.4;
  if (r.sector === "finance") { w.access += 0.3; w.monitoring += 0.3; }
  if (r.sector === "industry") { w.network += 0.4; w.resilience += 0.3; }
  if (r.sector === "commerce") w.perimeter += 0.2;
  if (r.nis2 !== "none") { w.monitoring += r.nis2 === "essential" ? 0.4 : 0.2; w.resilience += r.nis2 === "essential" ? 0.3 : 0.15; w.governance += r.nis2 === "essential" ? 0.4 : 0.2; }
  // Plus le SI est dans le cloud, plus ses réglages comptent, et moins le réseau des bureaux.
  w.cloud += 0.8 * g[r.cloud];
  w.perimeter -= 0.2 * g[r.cloud];
  w.network -= 0.2 * g[r.cloud];
  if (r.sector === "industry") w.ot += 0.3;
  // Exploitation confiée à un prestataire : ses accès et leur contrôle deviennent centraux.
  if (r.outsourced) { w.access += 0.2; w.governance += 0.2; }
  return w;
}

/**
 * Redondance déjà comprise dans le niveau : le WAN 2 a un secours 4G/5G, le WAN 3 est multi-opérateur.
 * Elle compte une fois, que la case « doublé » soit cochée ou non.
 */
const builtIn = (id: string, level: Level) => (id === "wan" ? ({ 0: 0, 1: 0, 2: 0.75, 3: 1 } as const)[level] : 0);

/** Part des briques « doublables » présentes qui sont effectivement doublées. */
export function redundancyShare(c: Config): number {
  const eligible = BRICKS.filter((b) => b.redundancy && c.bricks[b.id].level > 0);
  if (!eligible.length) return 0;
  const v = { single: 0, ha: 0.75, multi: 1 } as const;
  return eligible.reduce((s, b) => s + Math.max(v[c.bricks[b.id].red ?? "single"], builtIn(b.id, c.bricks[b.id].level)), 0) / eligible.length;
}

/** Contribution effective d'une brique, 0 à 1 (prérequis compris). */
export function effectiveCoverage(c: Config, list: Issue[], id: string): number {
  return COVERAGE[c.bricks[id].level] * (issuesOf(list, id).length ? PREREQ_PENALTY : 1);
}

export interface Score {
  global: number;
  target: number;
  byCategory: Record<CategoryId, number>;
  weights: Record<CategoryId, number>;
}

export function score(c: Config, list = issues(c)): Score {
  const byCategory = {} as Record<CategoryId, number>;
  for (const cat of CATEGORIES) {
    if (!catOn(c, cat.id)) { byCategory[cat.id] = 0; continue; }
    const bs = bricksOf(cat.id);
    const wsum = bs.reduce((s, b) => s + b.weight, 0);
    let v = bs.reduce((s, b) => s + b.weight * effectiveCoverage(c, list, b.id), 0) / wsum;
    if (cat.id === "resilience") v = 0.8 * v + 0.2 * redundancyShare(c);
    byCategory[cat.id] = Math.round(v * 100);
  }
  const weights = categoryWeights(c.risk);
  for (const cat of CATEGORIES) if (!catOn(c, cat.id)) weights[cat.id] = 0;
  const wsum = Object.values(weights).reduce((a, b) => a + b, 0);
  const global = Math.min(SCORE_CAP, Math.round(CATEGORIES.reduce((s, cat) => s + weights[cat.id] * byCategory[cat.id], 0) / wsum));
  return { global, target: target(c), byCategory, weights };
}

/** Score attendu pour ce profil : repère pédagogique, pas une norme. */
export function targetParts(c: Pick<Config, "risk" | "users">): { label: string; value: number }[] {
  const g = { low: 0, medium: 5, high: 10 } as const;
  const sector = { services: 0, commerce: 2, industry: 4, health: 6, finance: 8, public: 3 } as const;
  const nis2 = { none: 0, important: 8, essential: 12 } as const;
  return [
    { label: "base", value: 30 },
    { label: "exposure", value: g[c.risk.exposure] },
    { label: "sensitivity", value: g[c.risk.sensitivity] },
    { label: "sector", value: sector[c.risk.sector] },
    { label: "nis2", value: nis2[c.risk.nis2] },
    { label: "size", value: c.users > 1000 ? 6 : c.users > 250 ? 3 : 0 },
  ];
}
export const target = (c: Pick<Config, "risk" | "users">) =>
  Math.min(85, targetParts(c).reduce((s, p) => s + p.value, 0));

export { BRICK_BY_ID };
