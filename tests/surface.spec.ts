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

async function mockDoh(page: Page) {
  const foreign: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (!["localhost", "cloudflare-dns.com", "dns.google"].includes(u.hostname)) foreign.push(u.hostname);
  });
  for (const host of ["https://cloudflare-dns.com/**", "https://dns.google/**"]) {
    await page.route(host, (route) => {
      const u = new URL(route.request().url());
      const name = (u.searchParams.get("name") ?? "").toLowerCase().replace(/\.$/, "");
      const type = u.searchParams.get("type") ?? "A";
      const data = ZONE[`${name}|${type}`];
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
  const score = Number(await page.locator(".srf-score b").innerText());
  expect(score).toBeGreaterThan(0);
  expect(score).toBeLessThan(75);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

test("SPF +all est critique et plafonne la note, lien partagé rejoué", async ({ page }) => {
  const { errors } = await open(page, "/en/outils/#d=ouvert.fr");
  await expect(page.locator(".srf-summary h2")).toHaveText("ouvert.fr");
  await expect(page.locator(".srf-badge[data-sev='C']").first()).toBeVisible();
  await expect(page.locator(".srf-capped")).toBeVisible();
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
