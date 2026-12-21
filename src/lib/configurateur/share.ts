/**
 * Lien de partage : la configuration voyage dans le fragment de l'URL (#cfg=…), jamais envoyée
 * au serveur. Format compact : niveaux non nuls et options non par défaut seulement, en JSON puis
 * base64url. Le décodage repasse par normalize() : un lien modifié à la main ne peut rien injecter.
 */
import { BRICKS } from "../../data/configurateur/bricks";
import { normalize } from "./model";
import type { Config } from "./types";

const PREFIX = "cfg=";

export function encodeConfig(c: Config): string {
  const b: Record<string, string> = {};
  for (const d of BRICKS) {
    const s = c.bricks[d.id];
    let v = s.level ? String(s.level) : "";
    if (s.red && s.red !== "single") v += s.red === "ha" ? "h" : "x";
    if (s.host && d.hosting && s.host !== d.hosting[0]) v += s.host[0].toUpperCase();
    if (v) b[d.id] = v;
  }
  const json = JSON.stringify({ v: 1, u: c.users, s: c.sites, r: c.risk, a: [c.assumptions.fteCost, c.assumptions.amortYears], b });
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const x of bytes) bin += String.fromCharCode(x);
  return PREFIX + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeConfig(hash: string): Config | null {
  const h = hash.replace(/^#/, "");
  if (!h.startsWith(PREFIX) || h.length > 8000) return null;
  try {
    const b64 = h.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    if (!raw || raw.v !== 1 || typeof raw.b !== "object" || !raw.b) return null;
    const bricks: Record<string, unknown> = {};
    for (const d of BRICKS) {
      const v = typeof raw.b[d.id] === "string" ? (raw.b[d.id] as string) : "";
      const level = /^[0-3]/.test(v) ? +v[0] : 0;
      const red = v.includes("h") ? "ha" : v.includes("x") ? "multi" : "single";
      const host = d.hosting?.find((x) => x !== d.hosting![0] && v.includes(x[0].toUpperCase()));
      bricks[d.id] = { level, red, host };
    }
    const a = Array.isArray(raw.a) ? raw.a : [];
    return normalize({ v: 1, users: raw.u, sites: raw.s, risk: raw.r, bricks, assumptions: { fteCost: a[0], amortYears: a[1] } });
  } catch {
    return null;
  }
}
