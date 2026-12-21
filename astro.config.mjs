// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  site: 'https://audit-hq.dev',
  i18n: {
    locales: ['fr', 'en'],
    defaultLocale: 'fr',
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  redirects: {
    '/a-propos': '/fr/',
    '/architecture': '/fr/architecture/',
    '/configurateur': '/fr/configurateur/',
    '/outils': '/fr/outils/',
  },
  vite: {
    plugins: [tailwindcss()],
    // Pas de script inline (CSP sans 'unsafe-inline' pour les scripts) : toujours un fichier externe.
    build: { assetsInlineLimit: 0 },
  },
});
