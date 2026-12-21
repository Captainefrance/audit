/**
 * API de l'audit passif de surface (audit-hq.dev/outils/).
 *
 * Elle fait à la place du navigateur ce que le CORS lui interdit : lire les en-têtes HTTP d'un site
 * tiers, quelques fichiers publics bien connus, les journaux de transparence des certificats et le RDAP.
 * Garde-fous :
 *  - GET uniquement, chemins fixes (aucune URL libre), domaine validé et résolu vers des IP publiques ;
 *  - au plus 5 redirections, corps tronqués, délais courts ;
 *  - limite de débit par IP (binding LIMITER) et cache d'une heure par domaine ;
 *  - CORS limité à ALLOWED_ORIGINS ; aucun journal du domaine analysé.
 */
import { normalizeDomain } from "../../../src/lib/surface/parse";
import { ctLookup } from "./ct";
import { rdapLookup } from "./rdap";
import { webLookup } from "./web";

export interface Env {
  ALLOWED_ORIGINS: string;
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

const VERSION = "1";
type Handler = (domain: string) => Promise<unknown>;
const ROUTES: Record<string, Handler> = {
  "/v1/ct": ctLookup,
  "/v1/web": webLookup,
  "/v1/rdap": rdapLookup,
};

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  return allowed.includes(origin) ? { "access-control-allow-origin": origin, vary: "origin" } : { vary: "origin" };
}

function json(body: unknown, status: number, headers: Record<string, string>, cacheSeconds = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...h, "access-control-allow-methods": "GET", "access-control-max-age": "86400" } });
    if (req.method !== "GET") return json({ error: "method" }, 405, h);

    const url = new URL(req.url);
    const handler = ROUTES[url.pathname];
    if (!handler) return json({ error: "not_found", version: VERSION }, 404, h);

    const n = normalizeDomain(url.searchParams.get("domain") ?? "");
    if (!n) return json({ error: "invalid_domain" }, 400, h);
    const domain = n.domain;

    // Cache d'abord : une réponse en cache ne consomme pas le quota.
    const cacheKey = new Request(`https://cache.local${url.pathname}?domain=${encodeURIComponent(domain)}`);
    const cache = (caches as unknown as { default: Cache }).default;
    const hit = await cache.match(cacheKey);
    if (hit) {
      const body = await hit.text();
      return new Response(body, { status: hit.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-cache": "hit", ...h } });
    }

    if (env.LIMITER) {
      const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ error: "rate_limited" }, 429, { ...h, "retry-after": "60" });
    }

    try {
      const body = await handler(domain);
      const res = json(body, 200, {}, 3600);
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return new Response(res.body, { status: 200, headers: { ...Object.fromEntries(res.headers), "cache-control": "no-store", ...h } });
    } catch {
      return json({ error: "upstream" }, 502, h);
    }
  },
};
