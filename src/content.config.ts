import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { glob } from "astro/loaders";

// Un fichier .md par entrée et par langue : src/content/<collection>/{fr,en}/<slug>.md
// Les versions d'une même entrée partagent `translationKey`.
const news = defineCollection({
  loader: glob({ pattern: "{fr,en}/**/*.md", base: "./src/content/news" }),
  schema: z.object({
    translationKey: z.string(),
    title: z.string(),
    date: z.coerce.date(),
    source: z.object({ name: z.string(), url: z.url() }),
    tags: z.array(z.string()).default([]),
    /** Une phrase d'accroche sous le titre (cartes et article). */
    dek: z.string().optional(),
    /** « L'essentiel » : 3 points courts au maximum. */
    points: z.array(z.string()).max(3).default([]),
    /** « Pourquoi ça compte » : une phrase d'analyse. */
    why: z.string().optional(),
    /** Illustration générée (voir src/components/NewsCover.astro). */
    cover: z.enum(["cold", "patch", "containers", "transfer", "chart", "cloud", "dots"]).default("dots"),
    /** Affichée en « Une » en haut de la liste (sinon : la plus récente). */
    featured: z.boolean().default(false),
    /** Scénario du configurateur que la brève illustre (id de src/data/configurateur/attacks.ts). */
    scenario: z.enum(["ransomware", "aitm", "exposed", "supplier", "laptop", "insider", "ddos", "password"]).optional(),
    draft: z.boolean().default(false),
  }),
});

// Fiche outil : le nom de fichier (sans langue) doit être l'`id` de l'outil dans
// src/data/architecture.ts, et `layer` l'id de sa couche (vérifié au build).
const tools = defineCollection({
  loader: glob({ pattern: "{fr,en}/**/*.md", base: "./src/content/tools" }),
  schema: z.object({
    translationKey: z.string(),
    name: z.string(),
    layer: z.string(),
    draft: z.boolean().default(false),
  }),
});

// Texte d'une couche, affiché à côté du schéma au défilement. Nom de fichier = id de la couche
// (src/data/architecture.ts), translationKey identique. Corps vide = pas de panneau.
const layers = defineCollection({
  loader: glob({ pattern: "{fr,en}/**/*.md", base: "./src/content/layers" }),
  schema: z.object({
    translationKey: z.string(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { news, tools, layers };
