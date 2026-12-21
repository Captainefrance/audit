import { defineConfig, devices } from "@playwright/test";

/**
 * Tests de fumée du configurateur, sur le site construit (astro build + preview).
 *   npm run build && npm run test:e2e   (un serveur preview déjà lancé est réutilisé : reconstruire avant)
 * PW_CHROMIUM : chemin d'un Chromium déjà installé, si on ne veut pas `npx playwright install`.
 */
const executablePath = process.env.PW_CHROMIUM || undefined;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: "http://localhost:4321", trace: "off", launchOptions: { executablePath } },
  webServer: { command: "npm run build && npx astro preview", url: "http://localhost:4321/fr/configurateur/", reuseExistingServer: true, timeout: 180_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
