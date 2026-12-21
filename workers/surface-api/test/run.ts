/**
 * Tests du Worker dans Miniflare (runtime workerd réel), sans réseau : toutes les requêtes sortantes
 * passent par un faux Internet (outboundService). Lancer : npm test (construit d'abord le Worker).
 */
import { execSync } from "node:child_process";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import assert from "node:assert/strict";

execSync("npx wrangler deploy --dry-run --outdir .test-build", { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });

const DNS: Record<string, string[]> = {
  "site.example.fr|A": ["203.0.113.10"],
  "www.site.example.fr|A": ["203.0.113.10"],
  "mta-sts.site.example.fr|A": ["203.0.113.11"],
  "interne.example.fr|A": ["10.1.2.3"],
};
const HTML = `<!doctype html><html><head><meta name="generator" content="WordPress 6.1.1">
<script src="https://cdn.tiers.example/lib.js"></script><script src="https://cdn.tiers.example/ok.js" integrity="sha384-x"></script>
<script src="/local.js"></script><link rel="stylesheet" href="http://vieux.example/style.css"></head>
<body><form action="http://site.example.fr/login"></form></body></html>`;

const calls: string[] = [];
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  scriptPath: ".test-build/index.js",
  compatibilityDate: "2026-09-29",
  compatibilityFlags: ["nodejs_compat"],
  bindings: { ALLOWED_ORIGINS: "https://audit-hq.dev" },
  outboundService: async (req: Request) => {
    const u = new URL(req.url);
    calls.push(`${u.host}${u.pathname}`);
    if (u.host === "cloudflare-dns.com") {
      const key = `${u.searchParams.get("name")}|${u.searchParams.get("type")}`;
      const t = u.searchParams.get("type") === "A" ? 1 : 28;
      return Response.json({ Status: 0, Answer: (DNS[key] ?? []).map((data) => ({ type: t, data })) });
    }
    if (u.href === "http://site.example.fr/") return new Response(null, { status: 301, headers: { location: "https://site.example.fr/" } });
    if (u.href === "https://site.example.fr/") {
      const h = new Headers({ "content-type": "text/html; charset=utf-8", server: "Apache/2.4.29 (Ubuntu)", "x-powered-by": "PHP/7.2.24", "x-frame-options": "SAMEORIGIN" });
      h.append("set-cookie", "PHPSESSID=secret-value; path=/");
      h.append("set-cookie", "pref=1; Secure; HttpOnly; SameSite=Lax");
      return new Response(HTML, { headers: h });
    }
    if (u.href === "https://www.site.example.fr/") return new Response(null, { status: 301, headers: { location: "https://site.example.fr/" } });
    if (u.pathname === "/.well-known/security.txt") return new Response("Contact: mailto:secu@site.example.fr\nExpires: 2025-01-01T00:00:00Z\n", { headers: { "content-type": "text/plain" } });
    if (u.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /wp-admin/\nDisallow: /backup/\n", { headers: { "content-type": "text/plain" } });
    if (u.host === "mta-sts.site.example.fr") return new Response("version: STSv1\nmode: testing\nmx: mx.site.example.fr\nmax_age: 86400\n", { headers: { "content-type": "text/plain" } });
    if (u.host === "crt.sh") {
      return Response.json([
        { issuer_name: "C=US, O=Let's Encrypt, CN=R11", name_value: "site.example.fr\nwww.site.example.fr", not_before: "2026-11-01T00:00:00", not_after: "2027-01-30T00:00:00" },
        { issuer_name: "C=GB, O=Sectigo Limited, CN=Sectigo RSA DV", name_value: "vpn.site.example.fr", not_before: "2026-06-01T00:00:00", not_after: "2027-06-01T00:00:00" },
        { issuer_name: "C=US, O=Let's Encrypt, CN=R10", name_value: "*.site.example.fr\nstaging.site.example.fr\nautre.example.org", not_before: "2025-01-01T00:00:00", not_after: "2025-04-01T00:00:00" },
      ]);
    }
    if (u.host === "rdap.org") {
      return Response.json({
        events: [{ eventAction: "registration", eventDate: "2010-03-01T00:00:00Z" }, { eventAction: "expiration", eventDate: "2027-01-05T00:00:00Z" }],
        status: ["active"],
        secureDNS: { delegationSigned: false },
        entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "Registrar Exemple"]]] }],
      });
    }
    return new Response("not found", { status: 404 });
  },
}));

const get = async (path: string, origin = "https://audit-hq.dev") => {
  const r = await mf.dispatchFetch(`https://api.audit-hq.dev${path}`, { headers: { origin } });
  return { status: r.status, acao: r.headers.get("access-control-allow-origin"), body: (await r.json()) as any };
};

try {
  // Web
  const w = await get("/v1/web?domain=https://www.Site.Example.fr/page");
  assert.equal(w.status, 200);
  assert.equal(w.acao, "https://audit-hq.dev");
  assert.deepEqual(w.body.http.chain.map((h: any) => h.status), [301, 200]);
  assert.equal(w.body.https.headers.server, "Apache/2.4.29 (Ubuntu)");
  assert.equal(w.body.https.headers["x-powered-by"], "PHP/7.2.24");
  assert.deepEqual(w.body.https.cookies[0], { name: "PHPSESSID", secure: false, httpOnly: false, sameSite: null, domain: null });
  assert.ok(!JSON.stringify(w.body).includes("secret-value"), "la valeur d'un cookie ne doit jamais sortir");
  assert.equal(w.body.https.html.generator, "WordPress 6.1.1");
  assert.deepEqual(w.body.https.html.scripts, [{ host: "cdn.tiers.example", sri: false }, { host: "cdn.tiers.example", sri: true }]);
  assert.deepEqual(w.body.https.html.mixed, ["http://vieux.example/style.css"]);
  assert.equal(w.body.https.html.insecureForms, 1);
  assert.match(w.body.securityTxt.body, /Expires: 2025/);
  assert.match(w.body.mtaSts.body, /mode: testing/);
  // CORS : origine inconnue → pas d'en-tête
  const other = await get("/v1/rdap?domain=site.example.fr", "https://evil.example");
  assert.equal(other.acao, null);
  // RDAP
  const r = await get("/v1/rdap?domain=site.example.fr");
  assert.equal(r.body.registrar, "Registrar Exemple");
  assert.equal(r.body.expires, "2027-01-05T00:00:00Z");
  // CT
  const c = await get("/v1/ct?domain=site.example.fr");
  assert.equal(c.body.certs, 3);
  assert.deepEqual(c.body.names, ["*.site.example.fr", "site.example.fr", "staging.site.example.fr", "vpn.site.example.fr", "www.site.example.fr"]);
  assert.equal(c.body.latest.issuer, "Let's Encrypt");
  assert.equal(c.body.issuers[0].name, "Let's Encrypt");
  // Garde-fous
  const priv = await get("/v1/web?domain=interne.example.fr");
  assert.equal(priv.body.https.error, "not_public");
  assert.ok(!calls.some((x) => x.startsWith("interne.example.fr")), "aucune requête vers une IP privée");
  assert.equal((await get("/v1/web?domain=pas un domaine")).status, 400);
  assert.equal((await get("/v1/autre?domain=site.example.fr")).status, 404);
  const post = await mf.dispatchFetch("https://api.audit-hq.dev/v1/web?domain=site.example.fr", { method: "POST" });
  assert.equal(post.status, 405);
  console.log("Worker : tous les tests passent.");
} finally {
  await mf.dispose();
}
