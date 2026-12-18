/**
 * Moteur de simulation : confronte un scénario (src/data/configurateur/attacks.ts) à une configuration.
 * Fonction pure et déterministe ; l'interface rejoue ensuite le résultat étape par étape.
 */
import type { AttackStep, Defense, Scenario } from "../../data/configurateur/attacks";
import type { Config, Level } from "./types";

export type StepStatus = "passed" | "detected" | "blocked" | "contained";

export interface StepResult {
  step: AttackStep;
  status: StepStatus;
  /** Défense qui bloque ou détecte. */
  defense?: Defense;
}

export interface Fix {
  step: number;
  defense: Defense;
  /** Briques à relever (celles déjà au niveau sont omises). */
  changes: { brick: string; min: Level }[];
}

export interface Run {
  results: StepResult[];
  outcome: "blocked" | "contained" | "compromised";
  /** Étape de la première détection, -1 si aucune. */
  detectedAt: number;
  aftermath: { defense: Defense; met: boolean }[];
  fixes: Fix[];
}

/**
 * Délai de réaction après une détection, en étapes, selon le niveau du SOC.
 * Sans SOC, une alerte n'est traitée par personne.
 */
export const SOC_DELAY: Record<Level, number> = { 0: Infinity, 1: 3, 2: 2, 3: 1 };

export const isMet = (c: Config, d: Defense) => d.all.every((r) => c.bricks[r.brick].level >= r.min);

export function evaluate(c: Config, sc: Scenario): Run {
  const results: StepResult[] = [];
  const delay = SOC_DELAY[c.bricks.soc.level];
  let detectedAt = -1;
  let outcome: Run["outcome"] = "compromised";

  for (let i = 0; i < sc.steps.length; i++) {
    const step = sc.steps[i];
    if (detectedAt >= 0 && i >= detectedAt + delay) {
      results.push({ step, status: "contained" });
      outcome = "contained";
      break;
    }
    const blocker = step.blockers?.find((d) => isMet(c, d));
    if (blocker) {
      results.push({ step, status: "blocked", defense: blocker });
      outcome = "blocked";
      break;
    }
    const detector = step.detectors?.find((d) => isMet(c, d));
    if (detector) {
      if (detectedAt < 0) detectedAt = i;
      results.push({ step, status: "detected", defense: detector });
    } else results.push({ step, status: "passed" });
  }

  // Ce qui aurait arrêté l'attaque plus tôt : le premier blocage manquant à chaque étape franchie.
  const fixes: Fix[] = [];
  results.forEach((r, i) => {
    if (r.status !== "passed" && r.status !== "detected") return;
    for (const d of r.step.blockers ?? []) {
      const changes = d.all.filter((x) => c.bricks[x.brick].level < x.min);
      if (changes.length) { fixes.push({ step: i, defense: d, changes }); break; }
    }
  });
  if (outcome === "compromised" && c.bricks.soc.level < 3 && detectedAt >= 0 && detectedAt + SOC_DELAY[3] < sc.steps.length) {
    // Détecté mais pas contenu à temps : un SOC plus réactif aurait suffi.
    fixes.push({ step: detectedAt, defense: { all: [{ brick: "soc", min: 3 }], why: { fr: "Un SOC 24/7 aurait contenu l'attaque après la première alerte." } }, changes: [{ brick: "soc", min: 3 }] });
  }

  return {
    results,
    outcome,
    detectedAt,
    aftermath: outcome === "compromised" ? (sc.aftermath ?? []).map((d) => ({ defense: d, met: isMet(c, d) })) : [],
    fixes: fixes.slice(0, 3),
  };
}
