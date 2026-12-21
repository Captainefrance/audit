/**
 * Contrôle de la version anglaise du configurateur : tout texte français des données ({ fr }) sans
 * champ `en` doit avoir sa traduction dans src/data/configurateur/en.ts ; une entrée du
 * dictionnaire qui ne correspond plus à aucun texte est signalée (texte français modifié).
 *
 *   npm run check:en
 */
import { EN } from "../src/data/configurateur/en";
import * as attacks from "../src/data/configurateur/attacks";
import * as bricks from "../src/data/configurateur/bricks";
import * as frameworks from "../src/data/configurateur/frameworks";
import * as presets from "../src/data/configurateur/presets";
import * as topology from "../src/data/configurateur/topology";
import * as indicators from "../src/lib/configurateur/indicators";
import { readFileSync } from "node:fs";

const seen = new Set<string>();
const missing = new Set<string>();
const visited = new WeakSet<object>();

function walk(v: unknown) {
  if (!v || typeof v !== "object") return;
  if (visited.has(v)) return;
  visited.add(v);
  if (v instanceof Map) { for (const x of v.values()) walk(x); return; }
  const o = v as Record<string, unknown>;
  if (typeof o.fr === "string") {
    seen.add(o.fr);
    if (typeof o.en !== "string" && !(o.fr in EN)) missing.add(o.fr);
  }
  for (const x of Object.values(o)) walk(x);
}

for (const mod of [attacks, bricks, frameworks, presets, topology, indicators]) walk(mod);
// Textes écrits en dur dans le code (moteur d'attaque, indicateurs) : { fr: "…" }.
for (const f of ["src/lib/configurateur/attack.ts", "src/lib/configurateur/indicators.ts"]) {
  for (const m of readFileSync(new URL(`../${f}`, import.meta.url), "utf8").matchAll(/\{ fr: "((?:[^"\\]|\\.)*)" \}/g)) {
    const fr = JSON.parse(`"${m[1]}"`) as string;
    seen.add(fr);
    if (!(fr in EN)) missing.add(fr);
  }
}

const unused = Object.keys(EN).filter((k) => !seen.has(k));
console.log(`${seen.size} textes français, ${Object.keys(EN).length} entrées anglaises.`);
if (unused.length) {
  console.log(`\n${unused.length} entrée(s) du dictionnaire sans texte correspondant (à supprimer ou à réaligner) :`);
  for (const k of unused) console.log(`  - ${JSON.stringify(k)}`);
}
if (missing.size) {
  console.error(`\n${missing.size} texte(s) sans traduction (ajouter à src/data/configurateur/en.ts) :`);
  for (const k of missing) console.error(`  - ${JSON.stringify(k)}`);
  process.exit(1);
}
console.log("Traduction complète.");
