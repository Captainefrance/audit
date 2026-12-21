/** Note de 0 à 100 et lettre, selon le barème de docs/SURFACE.md. */
import type { Category, Finding, Severity } from "./types";

const PENALTY: Record<Severity, number> = { C: 40, H: 20, M: 10, L: 3, I: 0 };
export const WEIGHTS: Record<Category, number> = { dns: 25, mail: 30, web: 25, exposure: 20 };
export const SEV_ORDER: Severity[] = ["C", "H", "M", "L", "I"];

export function penalty(f: Finding): number {
  if (f.status === "fail") return PENALTY[f.sev];
  if (f.status === "warn") return PENALTY[f.sev] / 2;
  return 0;
}

export function categoryScore(findings: Finding[], cat: Category): number | null {
  const own = findings.filter((f) => f.cat === cat);
  if (!own.length) return null;
  return Math.max(0, Math.round(100 - own.reduce((s, f) => s + penalty(f), 0)));
}

export function grade(score: number): string {
  return score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : score >= 20 ? "E" : "F";
}

export function globalScore(findings: Finding[]): { score: number; byCat: Partial<Record<Category, number>>; capped: boolean } {
  const byCat: Partial<Record<Category, number>> = {};
  let sum = 0;
  let w = 0;
  for (const cat of Object.keys(WEIGHTS) as Category[]) {
    const s = categoryScore(findings, cat);
    if (s === null) continue;
    byCat[cat] = s;
    sum += s * WEIGHTS[cat];
    w += WEIGHTS[cat];
  }
  let score = w ? Math.round(sum / w) : 0;
  const critical = findings.some((f) => f.status === "fail" && f.sev === "C");
  const capped = critical && score > 59;
  if (capped) score = 59;
  return { score, byCat, capped };
}

/** Constats à corriger, du plus grave au moins grave (échec avant avertissement à gravité égale). */
export function priorities(findings: Finding[]): Finding[] {
  return findings
    .filter((f) => f.status === "fail" || f.status === "warn")
    .sort((a, b) => penalty(b) - penalty(a) || SEV_ORDER.indexOf(a.sev) - SEV_ORDER.indexOf(b.sev));
}
