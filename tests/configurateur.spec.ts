import { expect, test, type Page } from "@playwright/test";
import { defaultConfig } from "../src/lib/configurateur/model";
import { encodeConfig } from "../src/lib/configurateur/share";

/** Page prête, visite guidée déjà vue ; collecte les erreurs JS. */
async function open(page: Page, path = "/fr/configurateur/", init: Record<string, string> = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript((kv) => {
    localStorage.setItem("cfg:tour:v1", "true");
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
  }, init);
  await page.goto(path);
  await expect(page.locator(".cfg.is-ready")).toBeVisible();
  return errors;
}

const score = (page: Page) => page.locator('[data-ind="protection"] .cfg-ind-v b').innerText();

test("la page se charge sans erreur et sans débordement horizontal", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator(".cfg-layer").first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("toutes les couches tiennent dans le cadre sur grand écran", async ({ page, isMobile }) => {
  test.skip(isMobile, "sur mobile, la page défile");
  await open(page);
  const { client, scroll } = await page.locator(".cfg-canvas").evaluate((c) => ({ client: c.clientHeight, scroll: c.scrollHeight }));
  expect(scroll).toBeLessThanOrEqual(client + 2);
});

test("changer le niveau d'une brique met à jour la protection", async ({ page }) => {
  await open(page);
  const before = await score(page);
  await page.locator('.cfg-node[data-brick="edr"]').first().click();
  await expect(page.locator(".cfg-levels")).toBeVisible();
  await page.locator('.cfg-level[data-level="3"]').click();
  await expect.poll(() => score(page)).not.toBe(before);
  await expect(page.locator(".cfg-node[data-brick=\"edr\"]").first()).toHaveAttribute("data-level", "3");
});

test("la vue réseau dessine le schéma", async ({ page }) => {
  await open(page);
  await page.click('[data-pane-btn="network"]');
  await expect(page.locator(".topo")).toBeVisible();
  expect(await page.locator(".topo-node:not([data-hidden])").count()).toBeGreaterThan(10);
});

test("une simulation va jusqu'au verdict", async ({ page }) => {
  const errors = await open(page, "/fr/configurateur/", { "cfg:speed:v1": "4" });
  await page.click('[data-mode="simulate"]');
  await page.click('[data-key="run:ransomware"]');
  await expect(page.locator(".cfg-verdict")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".cfg-verdict")).toHaveAttribute("data-outcome", /.+/);
  expect(errors).toEqual([]);
});

test("le lien de partage restaure la configuration", async ({ page }) => {
  const c = defaultConfig();
  c.bricks.siem = { ...c.bricks.siem, level: 3 };
  c.users = 640;
  await open(page, `/fr/configurateur/#${encodeConfig(c)}`);
  await expect(page.locator('.cfg-node[data-brick="siem"]').first()).toHaveAttribute("data-level", "3");
  // Le lien disparaît de l'adresse une fois chargé.
  expect(page.url()).not.toContain("cfg=");
});

test("la version anglaise est traduite", async ({ page }) => {
  const errors = await open(page, "/en/configurateur/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator('.cfg-node[data-brick="firewall"]').first()).toContainText("Firewall");
  await expect(page.locator(".cfg-panel")).not.toContainText("en place");
  expect(errors).toEqual([]);
});

test("sur petit écran, le détail d'une brique s'ouvre en tiroir et se referme", async ({ page, isMobile }) => {
  test.skip(!isMobile, "tiroir réservé aux écrans de moins de 1 200 px");
  await open(page);
  const brick = page.locator('.cfg-node[data-brick="firewall"]').first();
  await brick.click();
  const panel = page.locator("[data-panel]");
  await expect(panel).toHaveAttribute("data-sheet", "");
  await expect(panel.locator(".cfg-levels")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(panel).not.toHaveAttribute("data-sheet", "");
  await expect(brick).toBeFocused();
});
