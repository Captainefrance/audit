import { expect, test, type Page } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";

/**
 * Audit de surface : les résolveurs DoH sont simulés (zone fictive), aucun appel réseau réel.
 * Vérifie aussi qu'aucune requête ne part ailleurs que vers les deux résolveurs autorisés.
 */
const TYPES: Record<string, number> = { A: 1, NS: 2, CNAME: 5, SOA: 6, MX: 15, TXT: 16, AAAA: 28, DS: 43, CAA: 257 };
const key1024 = generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ type: "spki", format: "der" }).toString("base64");

const ZONE: Record<string, string[]> = {
  "pme-demo.fr|NS": ["ns1.hebergeur-dns.net.", "ns2.hebergeur-dns.net."],
  "pme-demo.fr|SOA": ["ns1.hebergeur-dns.net. hostmaster.pme-demo.fr. 2026122101 10800 3600 1209600 3600"],
  "pme-demo.fr|A": ["203.0.113.10"],
  "www.pme-demo.fr|A": ["10.0.0.5"],
  "pme-demo.fr|TXT": ['"v=spf1 include:_spf.envoi.example ip4:198.51.100.0/12 ~all"', '"google-site-verification=abc"', '"MS=ms123456"'],
  "_spf.envoi.example|TXT": ['"v=spf1 ip4:192.0.2.0/24 -all"'],
  "pme-demo.fr|MX": ["10 mx1.messagerie.example."],
  "mx1.messagerie.example|A": ["192.0.2.25"],
  "ns1.hebergeur-dns.net|A": ["192.0.2.53"],
  "ns2.hebergeur-dns.net|A": ["192.0.2.54"],
  "_dmarc.pme-demo.fr|TXT": ['"v=DMARC1; p=none"'],
  "selector1._domainkey.pme-demo.fr|TXT": [`"v=DKIM1; k=rsa; p=${key1024}"`],
  "vpn.pme-demo.fr|A": ["203.0.113.30"],
  "boutique.pme-demo.fr|CNAME": ["pme-demo-shop.azurewebsites.net."],
  // Second domaine : SPF +all (alerte critique).
  "ouvert.fr|NS": ["ns1.hebergeur-dns.net.", "ns2.autre-dns.org."],
  "ouvert.fr|A": ["203.0.113.20"],
  "ouvert.fr|TXT": ['"v=spf1 +all"'],
  "ouvert.fr|MX": ["0 ."],
  "_dmarc.ouvert.fr|TXT": ['"v=DMARC1; p=reject; rua=mailto:dmarc@ouvert.fr"'],
  "ouvert.fr|DS": ["12345 13 2 ABCDEF"],
  "ouvert.fr|CAA": ['0 issue "letsencrypt.org"'],
  "ns2.autre-dns.org|A": ["192.0.2.55"],
};

/** Réponses simulées de l'API (workers/surface-api) pour pme-demo.fr ; tout autre domaine : 503. */
const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19);
const API: Record<string, unknown> = {
  "/v1/ct": {
    source: "crt.sh", certs: 4, truncated: false,
    names: ["*.pme-demo.fr", "boutique.pme-demo.fr", "pme-demo.fr", "vpn.pme-demo.fr", "www.pme-demo.fr"],
    issuers: [{ name: "Let's Encrypt", count: 3, last: soon(-20) }, { name: "Sectigo Limited", count: 1, last: soon(-10) }],
    latest: { notBefore: soon(-20), notAfter: soon(70), issuer: "Let's Encrypt", names: ["pme-demo.fr", "www.pme-demo.fr"] },
  },
  "/v1/rdap": { found: true, registrar: "Registrar Exemple", created: "2012-05-01T00:00:00Z", expires: soon(20), updated: null, status: ["active"], dnssec: false },
  "/v1/web": {
    http: { chain: [{ url: "http://pme-demo.fr/", status: 200 }], finalUrl: "http://pme-demo.fr/", status: 200 },
    https: {
      chain: [{ url: "https://pme-demo.fr/", status: 200 }], finalUrl: "https://pme-demo.fr/", status: 200,
      headers: { server: "Apache/2.4.29 (Ubuntu)", "x-powered-by": "PHP/7.4.3", "content-type": "text/html" },
      cookies: [{ name: "PHPSESSID", secure: false, httpOnly: false, sameSite: null, domain: null }],
      html: { generator: "WordPress 6.1.1", scripts: [{ host: "cdn.tiers.example", sri: false }], mixed: [], insecureForms: 0 },
    },
    www: { chain: [{ url: "https://www.pme-demo.fr/", status: 200 }], status: 200 },
    securityTxt: { chain: [], status: 404, body: null, contentType: null },
    robots: { chain: [], status: 200, body: "User-agent: *\nDisallow: /backup/\n", contentType: "text/plain" },
    mtaSts: { chain: [], error: "not_public", body: null, contentType: null },
  },
};

async function mockDoh(page: Page) {
  const foreign: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (!["localhost", "cloudflare-dns.com", "dns.google", "api.audit-hq.dev"].includes(u.hostname)) foreign.push(u.hostname);
  });
  await page.route("https://api.audit-hq.dev/**", (route) => {
    const u = new URL(route.request().url());
    const body = u.searchParams.get("domain") === "pme-demo.fr" ? API[u.pathname] : undefined;
    route.fulfill(body ? { status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) } : { status: 503, headers: { "access-control-allow-origin": "*" }, body: "{}" });
  });
  for (const host of ["https://cloudflare-dns.com/**", "https://dns.google/**"]) {
    await page.route(host, (route) => {
      const u = new URL(route.request().url());
      const name = (u.searchParams.get("name") ?? "").toLowerCase().replace(/\.$/, "");
      const type = u.searchParams.get("type") ?? "A";
      const data = ZONE[`${name}|${type}`];
      const cname = ZONE[`${name}|CNAME`];
      if (!data && cname && type !== "CNAME") {
        // CNAME orphelin : la cible n'existe pas (NXDOMAIN), la réponse contient la chaîne CNAME.
        return route.fulfill({ status: 200, contentType: "application/dns-json", body: JSON.stringify({ Status: 3, Answer: cname.map((d) => ({ name: `${name}.`, type: 5, TTL: 300, data: d })) }) });
      }
      const exists = Object.keys(ZONE).some((k) => k.startsWith(`${name}|`) || k.split("|")[0].endsWith(`.${name}`));
      const body = {
        Status: data || exists ? 0 : 3,
        AD: name === "ouvert.fr",
        Answer: (data ?? []).map((d) => ({ name: `${name}.`, type: TYPES[type], TTL: 300, data: d })),
      };
      route.fulfill({ status: 200, contentType: "application/dns-json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    });
  }
  return foreign;
}

async function open(page: Page, path = "/fr/outils/") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const foreign = await mockDoh(page);
  await page.goto(path);
  return { errors, foreign };
}

test("un domaine mal configuré obtient une note et des corrections priorisées", async ({ page }) => {
  const { errors, foreign } = await open(page);
  await page.fill("#srf-domain", "https://www.PME-demo.fr/contact");
  await page.click("[data-run]");
  await expect(page.locator(".srf-summary h2")).toHaveText("pme-demo.fr");
  expect(page.url()).toContain("#d=pme-demo.fr");
  const list = page.locator(".srf-list").first();
  await expect(list).toContainText("DMARC en observation seulement");
  await expect(list).toContainText("DNSSEC non activé");
  await expect(list).toContainText("plages d'adresses trop larges");
  await expect(list).toContainText("Adresses internes publiées");
  await expect(list).toContainText("Clé DKIM de 1024 bits");
  await expect(page.locator(".srf-inv")).toContainText("Microsoft 365");
  // Étapes 2 et 3 (API simulée)
  await expect(list).toContainText("prise de contrôle");
  await expect(list).toContainText("service(s) sensible(s) exposé(s)");
  await expect(list).toContainText("Le domaine expire dans");
  await expect(list).toContainText("Le HTTP n'est pas redirigé vers HTTPS");
  await expect(list).toContainText("Versions logicielles affichées");
  await expect(list).toContainText("Cookies sans attributs de sécurité");
  await expect(list).toContainText("Pas de security.txt");
  await expect(page.locator(".srf-badge[data-sev='C']").first()).toBeVisible();
  await expect(page.locator("[data-api-down]")).toHaveCount(0);
  const score = Number(await page.locator(".srf-score b").innerText());
  expect(score).toBeGreaterThan(0);
  expect(score).toBeLessThanOrEqual(59);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

test("SPF +all est critique et plafonne la note, lien partagé rejoué", async ({ page }) => {
  const { errors } = await open(page, "/en/outils/#d=ouvert.fr");
  await expect(page.locator(".srf-summary h2")).toHaveText("ouvert.fr");
  await expect(page.locator(".srf-badge[data-sev='C']").first()).toBeVisible();
  await expect(page.locator(".srf-capped").first()).toBeVisible();
  // API injoignable pour ce domaine : catégories marquées indisponibles, pas notées.
  await expect(page.locator("[data-api-down]")).toBeVisible();
  expect(Number(await page.locator(".srf-score b").innerText())).toBeLessThanOrEqual(59);
  expect(errors).toEqual([]);
});

test("saisie invalide et domaine inexistant sont signalés", async ({ page }) => {
  await open(page);
  await page.fill("#srf-domain", "pas un domaine");
  await page.click("[data-run]");
  await expect(page.locator("[data-msg]")).toContainText("pas un nom de domaine valide");
  await page.fill("#srf-domain", "inexistant-xyz.fr");
  await page.click("[data-run]");
  await expect(page.locator("[data-msg]")).toContainText("n'existe pas");
});
