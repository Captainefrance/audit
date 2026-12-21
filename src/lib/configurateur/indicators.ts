/**
 * Les quatre indicateurs du configurateur, chacun répond à une question :
 * - Protection : suis-je bien équipé ? (score, model.ts) — détaillé ici par fonction NIST CSF ;
 * - Résistance : que se passe-t-il si on m'attaque ? (tous les scénarios joués en arrière-plan) ;
 * - Reprise : en combien de temps je repars après un rançongiciel ?
 * - Coût : model.ts.
 * Fonctions pures. Règles décrites dans docs/CONFIGURATEUR.md.
 */
import { BRICKS, BRICK_BY_ID } from "../../data/configurateur/bricks";
import { scenariosFor } from "../../data/configurateur/attacks";
import { evaluate, type Attacker, type Run } from "./attack";
import { FRAMEWORKS, type Framework, type Requirement } from "../../data/configurateur/frameworks";
import { brickOn, effectiveCoverage, issues as computeIssues, redundancyShare, score as scoreFull, totals, type Issue } from "./model";
import type { Config, Level, Range } from "./types";

// ------------------------------------------------------------------ fonctions NIST CSF

/** Les six fonctions du NIST CSF 2.0. */
export type Fn = "govern" | "identify" | "protect" | "detect" | "respond" | "recover";
export const FNS: readonly Fn[] = ["govern", "identify", "protect", "detect", "respond", "recover"];

/** Part de chaque brique dans chaque fonction (le reste de son poids va aux autres fonctions). */
export const FN_SHARE: Record<string, Partial<Record<Fn, number>>> = {
  firewall: { protect: 1 }, mailsec: { protect: 0.7, detect: 0.3 }, webfilter: { protect: 1 }, waf: { protect: 1 }, ddos: { protect: 1 },
  wan: { protect: 0.5, recover: 0.5 }, switch: { protect: 1 }, segmentation: { protect: 0.8, respond: 0.2 }, wifi: { protect: 1 }, nac: { identify: 0.3, protect: 0.5, detect: 0.2 },
  idp: { protect: 1 }, mfa: { protect: 1 }, remote: { protect: 1 }, bastion: { protect: 0.7, detect: 0.3 },
  edr: { protect: 0.3, detect: 0.4, respond: 0.3 }, patch: { identify: 0.3, protect: 0.7 }, mdm: { identify: 0.2, protect: 0.6, respond: 0.2 },
  compute: { protect: 0.5, recover: 0.5 }, hardening: { protect: 1 },
  backup: { recover: 1 }, encryption: { protect: 1 }, dlp: { protect: 0.6, detect: 0.4 },
  logs: { detect: 0.8, respond: 0.2 }, siem: { detect: 0.7, respond: 0.3 }, soc: { detect: 0.4, respond: 0.6 }, ndr: { detect: 0.8, respond: 0.2 },
  pra: { respond: 0.3, recover: 0.7 }, drsite: { recover: 1 },
  saas: { protect: 0.7, detect: 0.3 }, saasBackup: { recover: 1 }, cloudSec: { identify: 0.3, protect: 0.5, detect: 0.2 },
  otSeg: { protect: 1 }, otMon: { identify: 0.4, detect: 0.6 },
  governance: { govern: 1 }, awareness: { protect: 0.6, detect: 0.4 }, accessReview: { govern: 0.3, protect: 0.7 },
  inventory: { identify: 1 }, crisis: { respond: 0.7, recover: 0.3 },
};

export function functions(c: Config, list: Issue[] = computeIssues(c)): Record<Fn, number> {
  const out = {} as Record<Fn, number>;
  for (const f of FNS) {
    let num = 0;
    let den = 0;
    for (const b of BRICKS) {
      if (!brickOn(c, b.id)) continue;
      const w = b.weight * (FN_SHARE[b.id]?.[f] ?? 0);
      if (!w) continue;
      num += w * effectiveCoverage(c, list, b.id);
      den += w;
    }
    let v = den ? num / den : 0;
    if (f === "recover") v = 0.75 * v + 0.25 * redundancyShare(c);
    out[f] = Math.round(v * 100);
  }
  return out;
}

// ------------------------------------------------------------------ résistance

export interface Resistance {
  runs: { id: string; run: Run }[];
  /** Attaques bloquées. */
  blocked: number;
  /** Attaques contenues : l'attaquant a agi avant d'être expulsé. */
  contained: number;
  /** Valeur comparée à l'objectif : une attaque contenue compte pour moitié. */
  value: number;
  total: number;
  /** Attaques à arrêter pour atteindre la cible. */
  goal: number;
}

export function resistance(c: Config, attacker: Attacker, target: number): Resistance {
  const runs = scenariosFor(c).map((sc) => ({ id: sc.id, run: evaluate(c, sc, attacker) }));
  const blocked = runs.filter((r) => r.run.outcome === "blocked").length;
  const contained = runs.filter((r) => r.run.outcome === "contained").length;
  return { runs, blocked, contained, value: blocked + contained / 2, total: runs.length, goal: Math.max(1, Math.round((runs.length * target) / 100)) };
}

// ------------------------------------------------------------------ reprise

/** Délai de base selon les sauvegardes, en jours [min, max]. */
export const RECOVERY_BASE: Record<Level, Range> = { 0: [30, 60], 1: [21, 28], 2: [7, 14], 3: [3, 5] };
/** Plan de reprise : multiplicateur du délai. */
export const RECOVERY_PRA: Record<Level, number> = { 0: 1, 1: 0.85, 2: 0.6, 3: 0.4 };
/** Site de secours (si sauvegardes au moins 3-2-1) : délai plafonné, en jours. */
export const RECOVERY_DR: Partial<Record<Level, Range>> = { 2: [1, 2], 3: [0.08, 0.17] };
/**
 * Reconstruction de l'annuaire, en jours ajoutés : après un rançongiciel, c'est souvent le goulet.
 * Un annuaire cloisonné par niveaux se reconstruit vite ; un annuaire par défaut doit être refait.
 * Le site de secours ne l'évite pas : il réplique aussi l'annuaire compromis.
 */
export const RECOVERY_IDENTITY: Record<Level, Range> = { 0: [5, 10], 1: [3, 7], 2: [1, 3], 3: [0.25, 0.5] };
/** Gestion de crise : décisions plus rapides, intervenants mobilisés. */
export const RECOVERY_CRISIS: Record<Level, number> = { 0: 1, 1: 0.95, 2: 0.85, 3: 0.7 };
/** Perte de données maximale (RPO), en jours, selon les sauvegardes ; un site de secours la réduit. */
export const RPO_BACKUP: Record<Level, Range | null> = { 0: null, 1: [1, 7], 2: [0.5, 1], 3: [0.25, 1] };
export const RPO_DR: Partial<Record<Level, Range>> = { 2: [0.04, 0.25], 3: [0.003, 0.02] };

export interface Recovery {
  /** Durée d'arrêt (RTO), en jours. */
  days: Range;
  /** Perte de données maximale (RPO), en jours ; null : rien n'est récupérable. */
  rpo: Range | null;
  /** Délai visé pour ce profil, en jours. */
  goal: number;
  ok: boolean;
  /** Étapes du calcul, pour « Comment c'est calculé ». */
  trace: { key: "base" | "identity" | "pra" | "crisis" | "dr"; level: Level; days: Range }[];
}

export function recoveryGoal(c: Pick<Config, "risk">): number {
  const bySector = { services: 14, commerce: 7, industry: 7, health: 3, finance: 2, public: 7 } as const;
  let g: number = bySector[c.risk.sector];
  if (c.risk.nis2 === "important") g = Math.min(g, 5);
  if (c.risk.nis2 === "essential") g = Math.min(g, 3);
  if (c.risk.sensitivity === "high") g = Math.min(g, 5);
  return g;
}

export function recovery(c: Config): Recovery {
  const bk = c.bricks.backup.level;
  const pra = c.bricks.pra.level;
  const dr = c.bricks.drsite.level;
  const idp = c.bricks.idp.level;
  const cr = c.bricks.crisis.level;
  let days: Range = RECOVERY_BASE[bk];
  const trace: Recovery["trace"] = [{ key: "base", level: bk, days }];
  const id = RECOVERY_IDENTITY[idp];
  days = [days[0] + id[0], days[1] + id[1]];
  trace.push({ key: "identity", level: idp, days });
  if (pra) {
    const k = RECOVERY_PRA[pra];
    days = [days[0] * k, days[1] * k];
    trace.push({ key: "pra", level: pra, days });
  }
  if (cr) {
    const k = RECOVERY_CRISIS[cr];
    days = [days[0] * k, days[1] * k];
    trace.push({ key: "crisis", level: cr, days });
  }
  const cap = RECOVERY_DR[dr];
  if (cap && bk >= 2) {
    const k = RECOVERY_CRISIS[cr];
    // La bascule ne dispense pas de nettoyer l'annuaire répliqué.
    days = [Math.min(days[0], Math.max(cap[0], id[0] * k)), Math.min(days[1], Math.max(cap[1], id[1] * k))];
    trace.push({ key: "dr", level: dr, days });
  }
  const base = RPO_BACKUP[bk];
  const drRpo = bk >= 2 ? RPO_DR[dr] : undefined;
  const rpo = drRpo ?? base;
  const goal = recoveryGoal(c);
  return { days, rpo, goal, ok: days[1] <= goal, trace };
}

/** Écriture d'un délai : heures, jours, semaines ou mois. */
export function formatDays(d: Range, lang: "fr" | "en" = "fr"): string {
  const [a, b] = d;
  const fr = lang === "fr";
  if (b < 1) return fr ? `< ${Math.max(1, Math.round(b * 24))} h` : `< ${Math.max(1, Math.round(b * 24))} h`;
  if (a >= 28) return fr ? "> 1 mois" : "> 1 month";
  const span = (x: number, y: number, unit: string) => (x === y ? `≈ ${x} ${unit}` : `${x}–${y} ${unit}`);
  if (b <= 7) return span(Math.max(1, Math.round(a)), Math.round(b), fr ? "j" : "d");
  return span(Math.max(1, Math.round(a / 7)), Math.round(b / 7), fr ? "sem." : "wk");
}

// ------------------------------------------------------------------ point faible

export interface Weakness {
  fn: Fn;
  value: number;
  /** Relèvement le plus efficace pour cette fonction (gain par euro). */
  fix?: { brick: string; level: Level; gain: number; cost: number; next: Config };
}

export function weakness(c: Config, list: Issue[] = computeIssues(c)): Weakness {
  const fns = functions(c, list);
  const fn = FNS.reduce((a, b) => (fns[b] < fns[a] ? b : a));
  const base = (totals(c).annual[0] + totals(c).annual[1]) / 2;
  let best: Weakness["fix"];
  let bestRatio = 0;
  for (const b of BRICKS) {
    if (!brickOn(c, b.id)) continue;
    if ((FN_SHARE[b.id]?.[fn] ?? 0) < 0.5) continue; // une brique dont c'est le rôle principal
    const lvl = c.bricks[b.id].level;
    if (lvl >= 3) continue;
    const next = structuredClone(c);
    next.bricks[b.id] = { ...next.bricks[b.id], level: (lvl + 1) as Level };
    // Relever une brique sans son prérequis ne sert à rien : on relève aussi le prérequis.
    for (const i of computeIssues(next)) if (i.rule.brick === b.id) next.bricks[i.rule.needs] = { ...next.bricks[i.rule.needs], level: i.rule.min };
    const gain = functions(next)[fn] - fns[fn];
    if (gain <= 0) continue;
    const t = totals(next).annual;
    const cost = (t[0] + t[1]) / 2 - base;
    const ratio = gain / Math.max(1000, cost);
    if (ratio > bestRatio) { bestRatio = ratio; best = { brick: b.id, level: (lvl + 1) as Level, gain, cost, next }; }
  }
  return { fn, value: fns[fn], fix: best };
}

export { BRICK_BY_ID };

// ------------------------------------------------------------------ référentiels


export type ReqStatus = "met" | "partial" | "missing" | "org";
export function reqStatus(c: Config, r: Requirement): ReqStatus {
  if (!r.needs) return "org";
  const ok = r.needs.filter((n) => c.bricks[n.brick].level >= n.min).length;
  return ok === r.needs.length ? "met" : ok ? "partial" : "missing";
}
/** Mesures techniques couvertes / total des mesures techniques. */
export function coverage(c: Config, f: Framework): { met: number; total: number } {
  const tech = f.items.filter((r) => r.needs);
  return { met: tech.filter((r) => reqStatus(c, r) === "met").length, total: tech.length };
}
/** Configuration qui satisfait l'exigence (prérequis compris). */
export function satisfy(c: Config, r: Requirement): Config {
  const next = structuredClone(c);
  for (const n of r.needs ?? []) if (next.bricks[n.brick].level < n.min) next.bricks[n.brick] = { ...next.bricks[n.brick], level: n.min };
  return withPrereqs(next);
}
function withPrereqs(c: Config): Config {
  for (let k = 0; k < 4; k++) {
    const list = computeIssues(c);
    if (!list.length) break;
    for (const i of list) c.bricks[i.rule.needs] = { ...c.bricks[i.rule.needs], level: Math.max(c.bricks[i.rule.needs].level, i.rule.min) as Level };
  }
  return c;
}
export { FRAMEWORKS };

// ------------------------------------------------------------------ budget

export interface Plan {
  next: Config;
  changes: { brick: string; from: Level; to: Level }[];
  annual: number;
}

const annualMid = (c: Config) => { const t = totals(c).annual; return (t[0] + t[1]) / 2; };

/**
 * Meilleure protection pour un budget annuel (heuristique gloutonne) :
 * au-dessus du budget, on retire d'abord ce qui protège le moins par euro économisé ;
 * en dessous, on ajoute ce qui protège le plus par euro dépensé, tant que ça rentre.
 * Valeur d'une configuration : score de protection + 4 points par attaque arrêtée.
 */
export function optimize(c: Config, budget: number, attacker: Attacker): Plan {
  const value = (x: Config) => {
    const iss = computeIssues(x);
    const s = scoreOf(x, iss);
    return s + 4 * resistance(x, attacker, 0).value;
  };
  let cur = structuredClone(c);
  let cost = annualMid(cur);
  let val = value(cur);
  const step = (dir: -1 | 1) => {
    let best: { cfg: Config; cost: number; val: number; ratio: number } | null = null;
    for (const b of BRICKS) {
      if (!brickOn(cur, b.id)) continue;
      const lvl = cur.bricks[b.id].level;
      const to = lvl + dir;
      if (to < 0 || to > 3) continue;
      let next = structuredClone(cur);
      next.bricks[b.id] = { ...next.bricks[b.id], level: to as Level };
      if (dir > 0) next = withPrereqs(next);
      const nc = annualMid(next);
      const nv = value(next);
      if (dir > 0) {
        if (nc > budget || nv <= val) continue;
        const ratio = (nv - val) / Math.max(500, nc - cost);
        if (!best || ratio > best.ratio) best = { cfg: next, cost: nc, val: nv, ratio };
      } else {
        const saved = cost - nc;
        if (saved <= 0) continue;
        const ratio = Math.max(0, val - nv) / saved;
        if (!best || ratio < best.ratio) best = { cfg: next, cost: nc, val: nv, ratio };
      }
    }
    if (best) { cur = best.cfg; cost = best.cost; val = best.val; }
    return !!best;
  };
  for (let i = 0; i < 90 && cost > budget; i++) if (!step(-1)) break;
  for (let i = 0; i < 90; i++) if (!step(1)) break;
  const changes = BRICKS.filter((b) => cur.bricks[b.id].level !== c.bricks[b.id].level)
    .map((b) => ({ brick: b.id, from: c.bricks[b.id].level, to: cur.bricks[b.id].level }));
  return { next: cur, changes, annual: cost };
}
const scoreOf = (c: Config, iss: Issue[]) => scoreFull(c, iss).global;

// ------------------------------------------------------------------ feuille de route

export interface RoadStep {
  brick: string;
  from: Level;
  to: Level;
  /** Prérequis montés en même temps. */
  with: { brick: string; to: Level }[];
  /** Effet de l'étape seule. */
  dScore: number;
  dBlocked: number;
  dAnnual: number;
  /** 1 : objectif de protection à mi-chemin, 2 : objectif atteint, 3 : résistance et reprise. */
  phase: 1 | 2 | 3;
}

/**
 * Feuille de route vers les objectifs du profil : à chaque pas, la montée de niveau qui rapporte le
 * plus (protection + résistance + reprise) par euro annuel, prérequis compris. On s'arrête quand
 * les trois objectifs sont atteints ou qu'aucune montée n'apporte plus rien.
 */
export function roadmap(c: Config, attacker: Attacker, target: number, maxSteps = 14): RoadStep[] {
  const state = (x: Config) => {
    const s = scoreFull(x, computeIssues(x)).global;
    const r = resistance(x, attacker, target);
    const rec = recovery(x);
    return { s, r, rec, value: s + 4 * r.value + (rec.ok ? 6 : 0) - Math.min(30, rec.days[1]) / 3 };
  };
  const start = state(c);
  const mid = start.s + (target - start.s) / 2;
  const steps: RoadStep[] = [];
  let cur = structuredClone(c);
  let st = start;
  let cost = annualMid(cur);
  for (let i = 0; i < maxSteps; i++) {
    if (st.s >= target && st.r.value >= st.r.goal && st.rec.ok) break;
    let best: { cfg: Config; st: typeof st; cost: number; ratio: number; brick: string } | null = null;
    for (const b of BRICKS) {
      if (!brickOn(cur, b.id)) continue;
      const lvl = cur.bricks[b.id].level;
      if (lvl >= 3) continue;
      const next = structuredClone(cur);
      next.bricks[b.id] = { ...next.bricks[b.id], level: (lvl + 1) as Level };
      withPrereqs(next);
      const ns = state(next);
      if (ns.value <= st.value + 0.05) continue;
      const nc = annualMid(next);
      const ratio = (ns.value - st.value) / Math.max(1500, nc - cost);
      if (!best || ratio > best.ratio) best = { cfg: next, st: ns, cost: nc, ratio, brick: b.id };
    }
    if (!best) break;
    const others = BRICKS.filter((b) => b.id !== best!.brick && best!.cfg.bricks[b.id].level !== cur.bricks[b.id].level)
      .map((b) => ({ brick: b.id, to: best!.cfg.bricks[b.id].level }));
    steps.push({
      brick: best.brick, from: cur.bricks[best.brick].level, to: best.cfg.bricks[best.brick].level, with: others,
      dScore: best.st.s - st.s, dBlocked: best.st.r.blocked - st.r.blocked, dAnnual: best.cost - cost,
      phase: st.s < mid ? 1 : st.s < target ? 2 : 3,
    });
    cur = best.cfg; st = best.st; cost = best.cost;
  }
  return steps;
}
