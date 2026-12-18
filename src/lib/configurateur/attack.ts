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
  /** Étape bloquée après laquelle l'attaquant change d'angle (l'attaque continue). */
  pivot?: boolean;
  /** Étape jouée en second recours, après un blocage. */
  alt?: boolean;
}

export interface Fix {
  /** Indice dans `results`. */
  step: number;
  title: AttackStep["title"];
  defense: Defense;
  /** Briques à relever (celles déjà au niveau sont omises). */
  changes: { brick: string; min: Level }[];
}

export interface Run {
  results: StepResult[];
  outcome: "blocked" | "contained" | "compromised";
  /** Indice (dans `results`) de la première détection, -1 si aucune. */
  detectedAt: number;
  aftermath: { defense: Defense; met: boolean }[];
  fixes: Fix[];
}

/**
 * Délai de réaction après une détection, en étapes, selon le niveau du SOC.
 * Sans SOC, une alerte n'est traitée par personne.
 */
export const SOC_DELAY: Record<Level, number> = { 0: Infinity, 1: 3, 2: 2, 3: 1 };

/**
 * Profil de l'attaquant : plus il est organisé, plus il faut un niveau élevé pour l'arrêter.
 * - opportuniste : niveaux du scénario ;
 * - ciblé : un niveau de plus pour bloquer ;
 * - très organisé : seul le niveau avancé bloque, un niveau de plus pour détecter, le SOC a une étape de retard.
 */
export type Attacker = "opportunist" | "targeted" | "advanced";
export const ATTACKERS: readonly Attacker[] = ["opportunist", "targeted", "advanced"];

const raise = (d: Defense, f: (min: Level) => Level): Defense => ({ ...d, all: d.all.map((r) => ({ brick: r.brick, min: f(r.min) })) });
const up = (l: Level) => Math.min(3, l + 1) as Level;
export function adjust(d: Defense, kind: "block" | "detect", a: Attacker): Defense {
  if (a === "opportunist") return d;
  if (kind === "block") return raise(d, a === "targeted" ? up : () => 3);
  return a === "advanced" ? raise(d, up) : d;
}

export const isMet = (c: Config, d: Defense) => d.all.every((r) => c.bricks[r.brick].level >= r.min);

export function evaluate(c: Config, sc: Scenario, attacker: Attacker = "opportunist"): Run {
  const results: StepResult[] = [];
  const lag = attacker === "advanced" ? 1 : 0;
  const delay = SOC_DELAY[c.bricks.soc.level] + lag;
  let detectedAt = -1;
  let outcome: Run["outcome"] = "compromised";

  /** Joue une étape ; renvoie faux si l'attaque s'arrête là. */
  const play = (step: AttackStep, alt: boolean): "go" | "blocked" | "stop" => {
    if (detectedAt >= 0 && results.length >= detectedAt + delay) {
      results.push({ step, status: "contained", alt });
      outcome = "contained";
      return "stop";
    }
    const blocker = step.blockers?.map((d) => adjust(d, "block", attacker)).find((d) => isMet(c, d));
    if (blocker) {
      results.push({ step, status: "blocked", defense: blocker, alt });
      return "blocked";
    }
    const detector = step.detectors?.map((d) => adjust(d, "detect", attacker)).find((d) => isMet(c, d));
    if (detector) {
      if (detectedAt < 0) detectedAt = results.length;
      results.push({ step, status: "detected", defense: detector, alt });
    } else results.push({ step, status: "passed", alt });
    return "go";
  };

  let altUsed = false;
  for (const step of sc.steps) {
    let r = play(step, false);
    // Bloqué : l'attaquant tente une fois un autre chemin, s'il en existe un.
    if (r === "blocked" && step.alt && !altUsed) {
      altUsed = true;
      results[results.length - 1].pivot = true;
      r = play(step.alt, true);
    }
    if (r === "blocked") { outcome = "blocked"; break; }
    if (r === "stop") break;
  }

  // Ce qui aurait arrêté l'attaque plus tôt : le premier blocage manquant à chaque étape franchie.
  const fixes: Fix[] = [];
  results.forEach((r, i) => {
    if (r.status !== "passed" && r.status !== "detected") return;
    for (const d of (r.step.blockers ?? []).map((x) => adjust(x, "block", attacker))) {
      const changes = d.all.filter((x) => c.bricks[x.brick].level < x.min);
      if (changes.length) { fixes.push({ step: i, title: r.step.title, defense: d, changes }); break; }
    }
  });
  if (outcome === "compromised" && c.bricks.soc.level < 3 && detectedAt >= 0 && detectedAt + SOC_DELAY[3] + lag < results.length) {
    // Détecté mais pas contenu à temps : un SOC plus réactif aurait suffi.
    fixes.push({ step: detectedAt, title: results[detectedAt].step.title, defense: { all: [{ brick: "soc", min: 3 }], why: { fr: "Un SOC 24/7 aurait contenu l'attaque après la première alerte." } }, changes: [{ brick: "soc", min: 3 }] });
  }

  return {
    results,
    outcome,
    detectedAt,
    aftermath: outcome === "compromised" ? (sc.aftermath ?? []).map((d) => ({ defense: d, met: isMet(c, d) })) : [],
    fixes: fixes.slice(0, 3),
  };
}
